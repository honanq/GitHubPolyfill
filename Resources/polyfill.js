/*DSH-WKPF*/
/*!
 * DSH WebKit Polyfill v1.0.0
 * ------------------------------------------------------------------
 * 这个文件在 WKWebView 的 document-start 阶段、页面任何一个脚本执行之前
 * 被注入（原生层用 WKUserScript，不是 <script> 标签），给老 WebKit 补上
 * 新版网站探测 / 依赖的现代 Web API。
 *
 * 与用户脚本版的核心差别：
 *   1. 原生注入，不受页面 CSP 限制（script-src 里没有 unsafe-inline 也照样生效）；
 *   2. 时间点更早 —— 页面自己的脚本、模块、内联 handler 都还没跑；
 *   3. 覆盖所有 frame（iframe）、所有 WKWebView 内核浏览器，而不只是 github.com。
 *
 * 约定：只补“缺失”的 API，任何已经存在的实现一律不覆盖；每个补丁独立
 * try/catch，任何一个失败都不影响其它补丁，更不会打断页面。
 * 代码保持 ES5 + ES2015（iOS 10+ 都能解析），不用可选链 / 空值合并。
 */
(function () {
  'use strict';

  var VERSION = '1.0.0';

  // 每个 frame 只装一次；如果页面自身或另一个插件已经装过就退出
  try {
    if (window.__DSH_WKPF_VERSION__) { return; }
    Object.defineProperty(window, '__DSH_WKPF_VERSION__', {
      value: VERSION,
      writable: false,
      enumerable: false,
      configurable: true
    });
  } catch (e) {
    return;
  }

  var g = window;
  var patched = [];

  /* ------------------------------------------------------------------
   * 工具
   * ------------------------------------------------------------------ */

  function has(target, name) {
    try {
      return target != null && typeof target[name] === 'function';
    } catch (e) {
      return false;
    }
  }

  function define(target, name, value) {
    if (target == null || value === undefined) { return false; }
    try {
      Object.defineProperty(target, name, {
        value: value,
        writable: true,
        enumerable: false,
        configurable: true
      });
    } catch (e) {
      try {
        target[name] = value;
        if (target[name] !== value) { return false; }
      } catch (e2) {
        return false;
      }
    }
    if (patched.indexOf(name) === -1) { patched.push(name); }
    return true;
  }

  // 补一个“规范里的错误对象”，DOMException 缺失时退回 Error
  function domError(name, message) {
    try {
      return new DOMException(message || name, name);
    } catch (e) {
      var err = new Error(message || name);
      err.name = name;
      return err;
    }
  }

  function reportError(e) {
    try {
      if (window.console && window.console.debug) {
        window.console.debug('[DSH-WKPF] ' + ((e && (e.stack || e.message)) || e));
      }
    } catch (e2) { /* 什么都不做 */ }
  }

  // 每一组补丁都在自己的 try/catch 里，互不牵连
  function step(fn) {
    try {
      fn();
    } catch (e) {
      reportError(e);
    }
  }

  var now = (g.performance && typeof g.performance.now === 'function')
    ? function () { return g.performance.now(); }
    : function () { return Date.now(); };

  /* ==================================================================
   * 1. AbortSignal / AbortController
   *    AbortSignal.any        —— Safari 17.4
   *    AbortSignal.timeout    —— Safari 16
   *    AbortSignal.abort      —— Safari 15.4
   *    throwIfAborted         —— Safari 15.4
   * ================================================================== */
  step(function () {
    if (typeof g.AbortController !== 'function' || typeof g.AbortSignal !== 'function') { return; }
    var AS = g.AbortSignal;

    function abortWith(ctrl, signal) {
      var reason;
      try { reason = signal.reason; } catch (e) { reason = undefined; }
      if (reason !== undefined && reason !== null) {
        try { ctrl.abort(reason); return; } catch (e) { /* 老 WebKit 不认参数 */ }
      }
      ctrl.abort();
    }

    if (!has(AS, 'abort')) {
      define(AS, 'abort', function abort(reason) {
        var ctrl = new g.AbortController();
        if (reason !== undefined) {
          try { ctrl.abort(reason); } catch (e) { ctrl.abort(); }
        } else {
          ctrl.abort();
        }
        return ctrl.signal;
      });
    }

    if (!has(AS, 'any')) {
      define(AS, 'any', function any(signals) {
        if (signals === null || signals === undefined || typeof signals[Symbol.iterator] !== 'function') {
          throw new TypeError("Failed to execute 'any' on 'AbortSignal': The provided value cannot be converted to a sequence.");
        }
        var ctrl = new g.AbortController();
        var list = [];
        var it = signals[Symbol.iterator]();
        var r;
        while (!(r = it.next()).done) {
          var s = r.value;
          // 跨 realm（页面里的 iframe）拿到的 AbortSignal 通不过 instanceof，
          // 所以这里只做鸭子类型校验，事件监听照样挂在它上面。
          if (!s || typeof s.aborted !== 'boolean' || typeof s.addEventListener !== 'function') {
            throw new TypeError("Failed to execute 'any' on 'AbortSignal': Failed to convert value to 'AbortSignal'.");
          }
          if (s.aborted) {
            abortWith(ctrl, s);
            return ctrl.signal;
          }
          list.push(s);
        }
        for (var i = 0; i < list.length; i++) {
          (function (sig) {
            sig.addEventListener('abort', function () {
              if (!ctrl.signal.aborted) { abortWith(ctrl, sig); }
            }, { once: true });
          })(list[i]);
        }
        return ctrl.signal;
      });
    }

    if (!has(AS, 'timeout')) {
      define(AS, 'timeout', function timeout(ms) {
        ms = Number(ms);
        if (ms !== ms || ms < 0) {
          throw new TypeError("Failed to execute 'timeout' on 'AbortSignal': The provided value is not of type 'unsigned long long'.");
        }
        var ctrl = new g.AbortController();
        var timer = setTimeout(function () {
          try { ctrl.abort(domError('TimeoutError', 'The operation timed out.')); }
          catch (e) { ctrl.abort(); }
        }, Math.min(ms, 2147483647));
        try {
          ctrl.signal.addEventListener('abort', function () { clearTimeout(timer); }, { once: true });
        } catch (e) { /* ignore */ }
        return ctrl.signal;
      });
    }

    if (AS.prototype && !has(AS.prototype, 'throwIfAborted')) {
      define(AS.prototype, 'throwIfAborted', function throwIfAborted() {
        if (!this.aborted) { return; }
        var reason = this.reason;
        if (reason !== undefined && reason !== null) { throw reason; }
        throw domError('AbortError', 'Aborted');
      });
    }
  });

  /* ==================================================================
   * 2. URL.canParse / URL.parse
   *    URL.canParse —— Safari 17.0
   *    URL.parse    —— Safari 18.0
   * ================================================================== */
  step(function () {
    if (typeof g.URL !== 'function') { return; }

    function tryUrl(url, base) {
      try { return new g.URL(url, base); } catch (e) { return null; }
    }

    function guardBase(name, base) {
      if (base === undefined) { return; }
      if (tryUrl(base, undefined) === null) {
        throw new TypeError("Failed to execute '" + name + "' on 'URL': Invalid base URL");
      }
    }

    if (!has(g.URL, 'canParse')) {
      define(g.URL, 'canParse', function canParse(url, base) {
        var withBase = arguments.length > 1 && base !== undefined;
        if (withBase) { guardBase('canParse', base); }
        return tryUrl(url, withBase ? base : undefined) !== null;
      });
    }

    if (!has(g.URL, 'parse')) {
      define(g.URL, 'parse', function parse(url, base) {
        var withBase = arguments.length > 1 && base !== undefined;
        if (withBase) { guardBase('parse', base); }
        return tryUrl(url, withBase ? base : undefined);
      });
    }
  });

  /* ==================================================================
   * 3. Request / Response / Blob 的 .bytes()、Blob.text()、Blob.arrayBuffer()
   *    Response.bytes —— Safari 18.0
   *    Blob.bytes     —— Safari 16.4
   *    Blob.text      —— Safari 14
   * ================================================================== */
  step(function () {
    function bytes() {
      return this.arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
    }

    if (typeof g.Request === 'function' && !has(g.Request.prototype, 'bytes')) {
      define(g.Request.prototype, 'bytes', bytes);
    }
    if (typeof g.Response === 'function' && !has(g.Response.prototype, 'bytes')) {
      define(g.Response.prototype, 'bytes', bytes);
    }

    if (typeof g.Blob === 'function') {
      var BP = g.Blob.prototype;

      // 老 WebKit 的 Blob 没有 arrayBuffer()，用 FileReader 兜一下
      if (!has(BP, 'arrayBuffer')) {
        define(BP, 'arrayBuffer', function arrayBuffer() {
          var blob = this;
          return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = function () { reject(reader.error || new Error('Blob read error')); };
            reader.readAsArrayBuffer(blob);
          });
        });
      }
      if (!has(BP, 'bytes')) {
        define(BP, 'bytes', bytes);
      }
      if (!has(BP, 'text')) {
        define(BP, 'text', function text() {
          var blob = this;
          return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(String(reader.result)); };
            reader.onerror = function () { reject(reader.error || new Error('Blob read error')); };
            reader.readAsText(blob);
          });
        });
      }
    }
  });

  /* ==================================================================
   * 4. Promise.try / withResolvers / any / allSettled
   *    Promise.withResolvers —— Safari 17.4
   *    Promise.try           —— Safari 18.2（GitHub 等站点大量使用）
   * ================================================================== */
  step(function () {
    var P = g.Promise;
    if (typeof P !== 'function') { return; }

    if (!has(P, 'try')) {
      define(P, 'try', function tryFn(callback) {
        var C = (typeof this === 'function') ? this : P;
        var args = Array.prototype.slice.call(arguments, 1);
        return new C(function (resolve) {
          resolve(callback.apply(undefined, args));
        });
      });
    }

    if (!has(P, 'withResolvers')) {
      define(P, 'withResolvers', function withResolvers() {
        var resolveFn;
        var rejectFn;
        var promise = new Promise(function (resolve, reject) {
          resolveFn = resolve;
          rejectFn = reject;
        });
        return { promise: promise, resolve: resolveFn, reject: rejectFn };
      });
    }

    if (!has(P, 'allSettled')) {
      define(P, 'allSettled', function allSettled(iterable) {
        var list = [];
        try {
          var it = iterable[Symbol.iterator]();
          var r;
          while (!(r = it.next()).done) { list.push(r.value); }
        } catch (e) {
          return Promise.reject(e);
        }
        return Promise.all(list.map(function (item) {
          return Promise.resolve(item).then(
            function (value) { return { status: 'fulfilled', value: value }; },
            function (reason) { return { status: 'rejected', reason: reason }; }
          );
        }));
      });
    }

    if (!has(P, 'any')) {
      define(P, 'any', function any(iterable) {
        return new Promise(function (resolve, reject) {
          var list = [];
          try {
            var it = iterable[Symbol.iterator]();
            var r;
            while (!(r = it.next()).done) { list.push(r.value); }
          } catch (e) {
            reject(e);
            return;
          }
          if (list.length === 0) {
            reject(new AggregateError([], 'All promises were rejected'));
            return;
          }
          var errors = new Array(list.length);
          var rejected = 0;
          list.forEach(function (item, index) {
            Promise.resolve(item).then(resolve, function (reason) {
              errors[index] = reason;
              rejected++;
              if (rejected === list.length) {
                reject(new AggregateError(errors, 'All promises were rejected'));
              }
            });
          });
        });
      });
    }
  });

  /* ==================================================================
   * 5. Object.groupBy / Map.groupBy（Safari 17.4）
   *    —— GitHub 的列表渲染直接用这两个，缺了会整块组件白掉
   * ================================================================== */
  step(function () {
    function toKey(key) {
      return (typeof key === 'symbol') ? key : String(key);
    }

    if (!has(g.Object, 'groupBy')) {
      define(g.Object, 'groupBy', function groupBy(items, callback) {
        if (items === null || items === undefined) {
          throw new TypeError("Failed to execute 'groupBy' on 'Object': The provided value cannot be converted to an object.");
        }
        if (typeof callback !== 'function') {
          throw new TypeError("Failed to execute 'groupBy' on 'Object': The callback provided is not callable.");
        }
        var out = Object.create(null);
        var index = 0;
        var it = items[Symbol.iterator]();
        var r;
        while (!(r = it.next()).done) {
          var item = r.value;
          var key = toKey(callback(item, index++));
          if (!(key in out)) { out[key] = []; }
          out[key].push(item);
        }
        return out;
      });
    }

    if (typeof g.Map === 'function' && !has(g.Map, 'groupBy')) {
      define(g.Map, 'groupBy', function groupBy(items, callback) {
        if (items === null || items === undefined) {
          throw new TypeError("Failed to execute 'groupBy' on 'Map': The provided value cannot be converted to an object.");
        }
        if (typeof callback !== 'function') {
          throw new TypeError("Failed to execute 'groupBy' on 'Map': The callback provided is not callable.");
        }
        var out = new Map();
        var index = 0;
        var it = items[Symbol.iterator]();
        var r;
        while (!(r = it.next()).done) {
          var item = r.value;
          var key = callback(item, index++);
          var group = out.get(key);
          if (group === undefined) {
            group = [];
            out.set(key, group);
          }
          group.push(item);
        }
        return out;
      });
    }
  });

  /* ==================================================================
   * 6. 数组 / 字符串 / Object / Set / Map 的小工具
   *    Array.at、findLast、toSorted、with ...       —— Safari 15.4 ~ 16
   *    Object.hasOwn、fromEntries                   —— Safari 15.4
   *    String.replaceAll、isWellFormed、toWellFormed —— Safari 13.1 ~ 16.4
   *    Set / Map 的集合运算                          —— Safari 17
   * ================================================================== */
  step(function () {
    var AP = g.Array && g.Array.prototype;
    var SP = g.String && g.String.prototype;

    function toIntegerOrInfinity(value) {
      var n = Number(value);
      if (n !== n || n === 0) { return 0; }
      if (n === Infinity || n === -Infinity) { return n; }
      return (n > 0 ? Math.floor(n) : Math.ceil(n));
    }

    function relativeIndex(index, length) {
      var rel = toIntegerOrInfinity(index);
      if (rel === -Infinity) { return 0; }
      if (rel < 0) { return Math.max(length + rel, 0); }
      return Math.min(rel, length);
    }

    if (AP) {
      if (!has(AP, 'at')) {
        define(AP, 'at', function at(index) {
          var len = this.length >>> 0;
          var k = toIntegerOrInfinity(index);
          if (k < 0) { k += len; }
          if (k < 0 || k >= len) { return undefined; }
          return this[k];
        });
      }
      if (!has(AP, 'findLast')) {
        define(AP, 'findLast', function findLast(callback, thisArg) {
          if (typeof callback !== 'function') { throw new TypeError('callback is not a function'); }
          for (var i = (this.length >>> 0) - 1; i >= 0; i--) {
            if (callback.call(thisArg, this[i], i, this)) { return this[i]; }
          }
          return undefined;
        });
      }
      if (!has(AP, 'findLastIndex')) {
        define(AP, 'findLastIndex', function findLastIndex(callback, thisArg) {
          if (typeof callback !== 'function') { throw new TypeError('callback is not a function'); }
          for (var i = (this.length >>> 0) - 1; i >= 0; i--) {
            if (callback.call(thisArg, this[i], i, this)) { return i; }
          }
          return -1;
        });
      }
      if (!has(AP, 'toSorted')) {
        define(AP, 'toSorted', function toSorted(compareFn) {
          var copy = Array.prototype.slice.call(this);
          copy.sort(compareFn);
          return copy;
        });
      }
      if (!has(AP, 'toReversed')) {
        define(AP, 'toReversed', function toReversed() {
          var copy = Array.prototype.slice.call(this);
          copy.reverse();
          return copy;
        });
      }
      if (!has(AP, 'toSpliced')) {
        define(AP, 'toSpliced', function toSpliced(start, deleteCount) {
          var copy = Array.prototype.slice.call(this);
          var args = Array.prototype.slice.call(arguments);
          copy.splice.apply(copy, args);
          return copy;
        });
      }
      if (!has(AP, 'with')) {
        define(AP, 'with', function withIndex(index, value) {
          var len = this.length >>> 0;
          var k = toIntegerOrInfinity(index);
          if (k < 0) { k += len; }
          if (k < 0 || k >= len) { throw new RangeError('Invalid index'); }
          var copy = Array.prototype.slice.call(this);
          copy[k] = value;
          return copy;
        });
      }
    }

    if (SP) {
      if (!has(SP, 'at')) {
        define(SP, 'at', function at(index) {
          var str = String(this);
          var k = toIntegerOrInfinity(index);
          if (k < 0) { k += str.length; }
          if (k < 0 || k >= str.length) { return undefined; }
          return str.charAt(k);
        });
      }
      if (!has(SP, 'replaceAll')) {
        define(SP, 'replaceAll', function replaceAll(searchValue, replaceValue) {
          // 非全局正则：规范要求抛 TypeError
          if (searchValue instanceof RegExp && (searchValue.flags || '').indexOf('g') === -1) {
            throw new TypeError('replaceAll must be called with a global RegExp');
          }
          var str = String(this);
          if (searchValue instanceof RegExp) {
            return str.replace(searchValue, replaceValue);
          }
          var needle = String(searchValue);
          if (needle === '') {
            // 空串：在每两个字符之间（含首尾）各插一次
            var built = '';
            for (var p = 0; p <= str.length; p++) {
              built += (typeof replaceValue === 'function')
                ? String(replaceValue('', p, str))
                : String(replaceValue);
              if (p < str.length) { built += str.charAt(p); }
            }
            return built;
          }
          var out = '';
          var from = 0;
          var at2;
          while ((at2 = str.indexOf(needle, from)) !== -1) {
            out += str.slice(from, at2);
            out += (typeof replaceValue === 'function')
              ? String(replaceValue(needle, at2, str))
              : String(replaceValue).replace(/\$&/g, needle);
            from = at2 + needle.length;
          }
          return out + str.slice(from);
        });
      }
      if (!has(SP, 'isWellFormed')) {
        define(SP, 'isWellFormed', function isWellFormed() {
          var str = String(this);
          for (var i = 0; i < str.length; i++) {
            var c = str.charCodeAt(i);
            if (c >= 0xD800 && c <= 0xDBFF) {
              var next = str.charCodeAt(i + 1);
              if (!(next >= 0xDC00 && next <= 0xDFFF)) { return false; }
              i++;
            } else if (c >= 0xDC00 && c <= 0xDFFF) {
              return false;
            }
          }
          return true;
        });
      }
      if (!has(SP, 'toWellFormed')) {
        define(SP, 'toWellFormed', function toWellFormed() {
          var str = String(this);
          var out = '';
          for (var i = 0; i < str.length; i++) {
            var c = str.charCodeAt(i);
            if (c >= 0xD800 && c <= 0xDBFF) {
              var next = str.charCodeAt(i + 1);
              if (next >= 0xDC00 && next <= 0xDFFF) {
                out += str.charAt(i) + str.charAt(i + 1);
                i++;
              } else {
                out += '\uFFFD';
              }
            } else if (c >= 0xDC00 && c <= 0xDFFF) {
              out += '\uFFFD';
            } else {
              out += str.charAt(i);
            }
          }
          return out;
        });
      }
    }

    if (g.Object) {
      if (!has(g.Object, 'hasOwn')) {
        define(g.Object, 'hasOwn', function hasOwn(object, key) {
          if (object === null || object === undefined) {
            throw new TypeError('Cannot convert undefined or null to object');
          }
          return Object.prototype.hasOwnProperty.call(object, key);
        });
      }
      if (!has(g.Object, 'fromEntries')) {
        define(g.Object, 'fromEntries', function fromEntries(iterable) {
          var out = {};
          var it = iterable[Symbol.iterator]();
          var r;
          while (!(r = it.next()).done) {
            var entry = r.value;
            var key = entry[0];
            var value = entry[1];
            if (typeof key === 'symbol') {
              out[key] = value;
            } else {
              Object.defineProperty(out, String(key), {
                value: value, writable: true, enumerable: true, configurable: true
              });
            }
          }
          return out;
        });
      }
    }

    // Set / Map 集合运算（Safari 17）
    function setOp(name, fn) {
      if (!g.Set || !g.Set.prototype) { return; }
      if (has(g.Set.prototype, name)) { return; }
      define(g.Set.prototype, name, function (other) {
        return fn(this, other);
      });
    }
    function toSetLike(other) {
      var values = (other && typeof other.keys === 'function')
        ? Array.from(other.keys())
        : Array.from(other);
      return { has: function (v) { return values.indexOf(v) !== -1; }, values: values };
    }
    setOp('union', function (self, other) {
      var out = new Set(Array.from(self));
      Array.from(other.keys ? other.keys() : other).forEach(function (v) { out.add(v); });
      return out;
    });
    setOp('intersection', function (self, other) {
      var like = toSetLike(other);
      var out = new Set();
      self.forEach(function (v) { if (like.has(v)) { out.add(v); } });
      return out;
    });
    setOp('difference', function (self, other) {
      var like = toSetLike(other);
      var out = new Set();
      self.forEach(function (v) { if (!like.has(v)) { out.add(v); } });
      return out;
    });
    setOp('symmetricDifference', function (self, other) {
      var like = toSetLike(other);
      var out = new Set();
      self.forEach(function (v) { if (!like.has(v)) { out.add(v); } });
      like.values.forEach(function (v) { if (!self.has(v)) { out.add(v); } });
      return out;
    });
    setOp('isSubsetOf', function (self, other) {
      var like = toSetLike(other);
      var ok = true;
      self.forEach(function (v) { if (!like.has(v)) { ok = false; } });
      return ok;
    });
    setOp('isSupersetOf', function (self, other) {
      var ok = true;
      toSetLike(other).values.forEach(function (v) { if (!self.has(v)) { ok = false; } });
      return ok;
    });
    setOp('isDisjointFrom', function (self, other) {
      var like = toSetLike(other);
      var ok = true;
      self.forEach(function (v) { if (like.has(v)) { ok = false; } });
      return ok;
    });
  });

  /* ==================================================================
   * 7. structuredClone（Safari 15.4）
   *    注意：transfer 只能做“拷贝”语义（WebKit 不给我们 detach 的能力）
   * ================================================================== */
  step(function () {
    if (has(g, 'structuredClone')) { return; }

    function cloneError(what) {
      return domError('DataCloneError', what + ' could not be cloned.');
    }

    function tagOf(v) {
      return Object.prototype.toString.call(v);
    }

    function isDomNode(v) {
      return typeof g.Node === 'function' && v instanceof g.Node;
    }

    function cloneBuffer(buf) {
      try { return buf.slice(0); } catch (e) { /* 老实现 */ }
      var out = new ArrayBuffer(buf.byteLength);
      new Uint8Array(out).set(new Uint8Array(buf));
      return out;
    }

    function cloneValue(value, seen) {
      if (value === null) { return null; }
      var type = typeof value;
      if (type === 'undefined' || type === 'boolean' || type === 'number' ||
          type === 'string' || type === 'bigint') {
        return value;
      }
      if (type === 'function' || type === 'symbol') {
        throw cloneError(type === 'function' ? 'function' : 'symbol');
      }
      if (isDomNode(value)) { throw cloneError('Node'); }
      if (value === g) { throw cloneError('Window'); }

      if (seen.has(value)) { return seen.get(value); }

      var tag = tagOf(value);
      var out;
      var i;

      switch (tag) {
        case '[object Date]':
          return new Date(value.getTime());
        case '[object RegExp]':
          out = new RegExp(value.source, value.flags || '');
          out.lastIndex = value.lastIndex;
          return out;
        case '[object ArrayBuffer]':
        case '[object SharedArrayBuffer]':
          return cloneBuffer(value);
        case '[object DataView]': {
          var dvBuf = cloneBuffer(value.buffer);
          return new DataView(dvBuf, value.byteOffset, value.byteLength);
        }
        case '[object Boolean]':
          return new Boolean(value.valueOf());
        case '[object Number]':
          return new Number(value.valueOf());
        case '[object String]':
          return new String(value.valueOf());
        case '[object Map]':
          out = new Map();
          seen.set(value, out);
          value.forEach(function (v, k) { out.set(cloneValue(k, seen), cloneValue(v, seen)); });
          return out;
        case '[object Set]':
          out = new Set();
          seen.set(value, out);
          value.forEach(function (v) { out.add(cloneValue(v, seen)); });
          return out;
        case '[object Blob]':
        case '[object File]': {
          var blobType = value.type || '';
          var sliced = value.slice(0, value.size, blobType);
          if (tag === '[object File]' && typeof g.File === 'function') {
            try {
              return new g.File([sliced], value.name || 'blob', {
                type: blobType, lastModified: value.lastModified
              });
            } catch (e) { return sliced; }
          }
          return sliced;
        }
        case '[object Error]':
        case '[object DOMException]': {
          out = (tag === '[object DOMException]')
            ? domError(value.name || 'Error', value.message)
            : new Error(value.message);
          try { out.name = value.name; out.stack = value.stack; } catch (e) { /* ignore */ }
          return out;
        }
        case '[object Array]': {
          out = new Array(value.length);
          seen.set(value, out);
          for (i = 0; i < value.length; i++) {
            if (i in value) { out[i] = cloneValue(value[i], seen); }
          }
          return out;
        }
        default: {
          // 定型数组：Uint8Array 等
          if (typeof ArrayBuffer === 'function' && ArrayBuffer.isView && ArrayBuffer.isView(value)) {
            var ctor = value.constructor;
            var buffer = cloneBuffer(value.buffer);
            return new ctor(buffer, value.byteOffset, value.length);
          }
          if (tag === '[object Object]' || Object.getPrototypeOf(value) === null) {
            out = Object.create(Object.getPrototypeOf(value) === null ? null : Object.prototype);
            seen.set(value, out);
            var keys = Object.keys(value);
            for (i = 0; i < keys.length; i++) {
              out[keys[i]] = cloneValue(value[keys[i]], seen);
            }
            if (typeof Object.getOwnPropertySymbols === 'function') {
              var syms = Object.getOwnPropertySymbols(value);
              for (i = 0; i < syms.length; i++) {
                out[syms[i]] = cloneValue(value[syms[i]], seen);
              }
            }
            return out;
          }
          throw cloneError(tag.replace('[object ', '').replace(']', ''));
        }
      }
    }

    define(g, 'structuredClone', function structuredClone(value, options) {
      var seen = new Map();
      // transfer 里的 ArrayBuffer 先登记，避免克隆出两份
      if (options && options.transfer) {
        var transfer = Array.from(options.transfer);
        for (var i = 0; i < transfer.length; i++) {
          var item = transfer[i];
          if (tagOf(item) === '[object ArrayBuffer]') {
            seen.set(item, cloneBuffer(item));
          }
        }
      }
      return cloneValue(value, seen);
    });
  });

  /* ==================================================================
   * 8. Uint8Array.fromBase64 / toBase64 / fromHex / toHex（Safari 18.2+）
   * ================================================================== */
  step(function () {
    if (typeof Uint8Array !== 'function') { return; }
    var U8 = Uint8Array;
    var UP = U8.prototype;

    if (!has(U8, 'fromBase64')) {
      define(U8, 'fromBase64', function fromBase64(input) {
        var s = String(input).replace(/[\r\n\t ]/g, '');
        var bin = g.atob(s);
        var out = new U8(bin.length);
        for (var i = 0; i < bin.length; i++) { out[i] = bin.charCodeAt(i); }
        return out;
      });
    }
    if (!has(UP, 'toBase64')) {
      define(UP, 'toBase64', function toBase64() {
        var chunks = [];
        var size = 0x8000;
        for (var i = 0; i < this.length; i += size) {
          chunks.push(String.fromCharCode.apply(null, this.subarray(i, i + size)));
        }
        return g.btoa(chunks.join(''));
      });
    }
    if (!has(U8, 'fromHex')) {
      define(U8, 'fromHex', function fromHex(input) {
        var s = String(input);
        if (s.length % 2 !== 0) { throw new SyntaxError('Invalid hex string'); }
        var out = new U8(s.length / 2);
        for (var i = 0; i < out.length; i++) {
          var v = parseInt(s.substr(i * 2, 2), 16);
          if (v !== v) { throw new SyntaxError('Invalid hex string'); }
          out[i] = v;
        }
        return out;
      });
    }
    if (!has(UP, 'toHex')) {
      define(UP, 'toHex', function toHex() {
        var out = '';
        for (var i = 0; i < this.length; i++) {
          var h = this[i].toString(16);
          out += h.length === 1 ? '0' + h : h;
        }
        return out;
      });
    }
  });

  /* ==================================================================
   * 9. crypto.randomUUID（Safari 15.4）
   * ================================================================== */
  step(function () {
    if (!g.crypto || has(g.crypto, 'randomUUID')) { return; }
    define(g.crypto, 'randomUUID', function randomUUID() {
      var bytes = new Uint8Array(16);
      if (typeof g.crypto.getRandomValues === 'function') {
        g.crypto.getRandomValues(bytes);
      } else {
        for (var j = 0; j < 16; j++) { bytes[j] = Math.floor(Math.random() * 256); }
      }
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      var hex = [];
      for (var i = 0; i < 16; i++) {
        var h = bytes[i].toString(16);
        hex.push(h.length === 1 ? '0' + h : h);
      }
      return hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' +
        hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' +
        hex.slice(10, 16).join('');
    });
  });

  /* ==================================================================
   * 10. requestIdleCallback / cancelIdleCallback（Safari 至今没有）
   * ================================================================== */
  step(function () {
    if (has(g, 'requestIdleCallback') && has(g, 'cancelIdleCallback')) { return; }

    var BUDGET = 50;
    var nextId = 1;
    var tasks = Object.create(null);
    var order = [];
    var scheduled = false;
    var channel = null;

    function schedule() {
      if (scheduled) { return; }
      scheduled = true;
      if (!channel && typeof g.MessageChannel === 'function') {
        try {
          channel = new g.MessageChannel();
          channel.port1.onmessage = function () { drain(); };
        } catch (e) {
          channel = null;
        }
      }
      if (channel) {
        channel.port2.postMessage(0);
      } else {
        setTimeout(drain, 1);
      }
    }

    function drain() {
      scheduled = false;
      var start = now();
      while (order.length) {
        var id = order.shift();
        var task = tasks[id];
        if (!task) { continue; }
        delete tasks[id];
        var didTimeout = (task.forced === true) ||
          (task.timeout >= 0 && now() >= task.deadline);
        try {
          task.callback({
            didTimeout: didTimeout,
            timeRemaining: function () {
              var left = BUDGET - (now() - start);
              return left > 0 ? left : 0;
            }
          });
        } catch (e) {
          (function (err) { setTimeout(function () { throw err; }, 0); })(e);
        }
        if (now() - start >= BUDGET) { break; }
      }
      if (order.length) { schedule(); }
    }

    if (!has(g, 'requestIdleCallback')) {
      define(g, 'requestIdleCallback', function requestIdleCallback(callback, options) {
        if (typeof callback !== 'function') {
          throw new TypeError('requestIdleCallback: callback is not a function');
        }
        var timeout = -1;
        if (options && typeof options.timeout === 'number' && isFinite(options.timeout) && options.timeout > 0) {
          timeout = options.timeout;
        }
        var id = nextId++;
        tasks[id] = {
          callback: callback,
          timeout: timeout,
          deadline: timeout >= 0 ? now() + timeout : Infinity,
          forced: false
        };
        order.push(id);
        if (timeout >= 0) {
          setTimeout(function () {
            var t = tasks[id];
            if (t) { t.forced = true; schedule(); }
          }, timeout);
        }
        schedule();
        return id;
      });
    }

    if (!has(g, 'cancelIdleCallback')) {
      define(g, 'cancelIdleCallback', function cancelIdleCallback(id) {
        delete tasks[id];
      });
    }
  });

  /* ==================================================================
   * 11. scheduler.postTask / scheduler.yield / scheduler.wait（Safari 18.4）
   *     React 19、Next.js、Vue 3.5 都在用它做任务优先级调度
   * ================================================================== */
  step(function () {
    if (!g.scheduler || typeof g.scheduler !== 'object') {
      define(g, 'scheduler', {});
    }
    var S = g.scheduler;
    if (!S) { return; }

    function priorityDelay(priority) {
      if (priority === 'user-blocking') { return 0; }
      if (priority === 'background') { return 4; }
      return 1;
    }

    if (!has(S, 'postTask')) {
      define(S, 'postTask', function postTask(callback, options) {
        return new Promise(function (resolve, reject) {
          if (typeof callback !== 'function') {
            reject(new TypeError('postTask: callback is not a function'));
            return;
          }
          var opts = options || {};
          var signal = opts.signal;
          if (signal && signal.aborted) {
            reject(signal.reason !== undefined ? signal.reason : domError('AbortError', 'Aborted'));
            return;
          }
          var timer = setTimeout(function () {
            try { resolve(callback()); } catch (e) { reject(e); }
          }, priorityDelay(opts.priority));
          if (signal && typeof signal.addEventListener === 'function') {
            signal.addEventListener('abort', function () {
              clearTimeout(timer);
              reject(signal.reason !== undefined ? signal.reason : domError('AbortError', 'Aborted'));
            }, { once: true });
          }
        });
      });
    }

    if (!has(S, 'yield')) {
      define(S, 'yield', function yieldTask() {
        return new Promise(function (resolve) { setTimeout(resolve, 0); });
      });
    }

    if (!has(S, 'wait')) {
      define(S, 'wait', function wait(delay, options) {
        return new Promise(function (resolve, reject) {
          var opts = options || {};
          var ms = Number(delay);
          if (ms !== ms || ms < 0) { ms = 0; }
          var signal = opts.signal;
          if (signal && signal.aborted) {
            reject(signal.reason !== undefined ? signal.reason : domError('AbortError', 'Aborted'));
            return;
          }
          var timer = setTimeout(resolve, ms);
          if (signal && typeof signal.addEventListener === 'function') {
            signal.addEventListener('abort', function () {
              clearTimeout(timer);
              reject(signal.reason !== undefined ? signal.reason : domError('AbortError', 'Aborted'));
            }, { once: true });
          }
        });
      });
    }
  });

  /* ==================================================================
   * 12. Element.checkVisibility（Safari 17.4）
   * ================================================================== */
  step(function () {
    if (!g.Element || !g.Element.prototype || has(g.Element.prototype, 'checkVisibility')) { return; }
    define(g.Element.prototype, 'checkVisibility', function checkVisibility(options) {
      var el = this;
      if (!el || typeof el.getClientRects !== 'function') { return false; }
      var opts = options || {};
      var style = null;
      try { style = g.getComputedStyle ? g.getComputedStyle(el) : null; } catch (e) { style = null; }

      if (style && style.display === 'none') { return false; }
      if (opts.visibilityProperty !== false && style && style.visibility === 'hidden') { return false; }
      if (opts.opacityProperty === true && style) {
        var op = parseFloat(style.opacity);
        if (op === 0) { return false; }
      }
      if (opts.contentVisibilityAuto === true && style && style.contentVisibility === 'hidden') {
        return false;
      }
      // 不在文档里、或者被 display:none 的祖先裁掉 —— 没有任何盒子
      if (el.getClientRects().length === 0) { return false; }
      return true;
    });
  });

  /* ==================================================================
   * 13. Iterator helpers（Safari 18.4）
   *     只在浏览器完全没有 Iterator 时补，补的时候挂到已有的迭代器原型上，
   *     跟规范做法一致。
   * ================================================================== */
  step(function () {
    if (typeof g.Iterator !== 'undefined') { return; }
    if (typeof Symbol !== 'function' || !Symbol.iterator) { return; }

    var proto;
    try {
      // %IteratorPrototype%：所有内建迭代器（数组、字符串、Map、Set……）的共同原型。
      // 注意 V8/JSC 里 next() 在各自的具体迭代器原型上，%IteratorPrototype% 本身
      // 没有 next，所以这里只校验它是个对象。
      proto = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
    } catch (e) {
      return;
    }
    if (!proto || typeof proto !== 'object') { return; }

    define(proto, 'map', function* (callback, thisArg) {
      var i = 0;
      for (var v of this) { yield callback.call(thisArg, v, i++); }
    });
    define(proto, 'filter', function* (callback, thisArg) {
      var i = 0;
      for (var v of this) { if (callback.call(thisArg, v, i++)) { yield v; } }
    });
    define(proto, 'take', function* (limit) {
      var n = Number(limit);
      if (n !== n || n <= 0) { return; }
      var i = 0;
      for (var v of this) {
        if (i++ >= n) { return; }
        yield v;
      }
    });
    define(proto, 'drop', function* (limit) {
      var n = Number(limit);
      if (n !== n || n < 0) { n = 0; }
      var i = 0;
      for (var v of this) {
        if (i++ >= n) { yield v; }
      }
    });
    define(proto, 'flatMap', function* (callback, thisArg) {
      var i = 0;
      for (var v of this) {
        var mapped = callback.call(thisArg, v, i++);
        if (mapped && typeof mapped[Symbol.iterator] === 'function') {
          for (var inner of mapped) { yield inner; }
        } else {
          yield mapped;
        }
      }
    });
    define(proto, 'toArray', function toArray() {
      var out = [];
      for (var v of this) { out.push(v); }
      return out;
    });
    define(proto, 'forEach', function forEach(callback, thisArg) {
      var i = 0;
      for (var v of this) { callback.call(thisArg, v, i++); }
    });
    define(proto, 'some', function some(callback, thisArg) {
      var i = 0;
      for (var v of this) { if (callback.call(thisArg, v, i++)) { return true; } }
      return false;
    });
    define(proto, 'every', function every(callback, thisArg) {
      var i = 0;
      for (var v of this) { if (!callback.call(thisArg, v, i++)) { return false; } }
      return true;
    });
    define(proto, 'find', function find(callback, thisArg) {
      var i = 0;
      for (var v of this) { if (callback.call(thisArg, v, i++)) { return v; } }
      return undefined;
    });
    define(proto, 'reduce', function reduce(callback, initialValue) {
      var acc = initialValue;
      var hasAcc = arguments.length > 1;
      var i = 0;
      for (var v of this) {
        if (!hasAcc) { acc = v; hasAcc = true; }
        else { acc = callback(acc, v, i); }
        i++;
      }
      if (!hasAcc) { throw new TypeError('Reduce of empty iterator with no initial value'); }
      return acc;
    });

    var IteratorCtor = function Iterator() {
      throw new TypeError('Illegal constructor');
    };
    IteratorCtor.prototype = proto;
    if (!has(IteratorCtor, 'from')) {
      define(IteratorCtor, 'from', function from(obj) {
        if (obj && typeof obj[Symbol.iterator] === 'function') { return obj[Symbol.iterator](); }
        throw new TypeError('Iterator.from: value is not iterable');
      });
    }
    define(g, 'Iterator', IteratorCtor);
  });

  /* ==================================================================
   * 14. Array.fromAsync（Safari 18.4）
   * ================================================================== */
  step(function () {
    if (!g.Array || has(g.Array, 'fromAsync')) { return; }
    define(g.Array, 'fromAsync', function fromAsync(items, mapFn, thisArg) {
      if (mapFn !== undefined && typeof mapFn !== 'function') {
        return Promise.reject(new TypeError('mapFn is not a function'));
      }
      return new Promise(function (resolve, reject) {
        var out = [];
        var index = 0;

        function run() {
          try {
            return Promise.resolve(drain());
          } catch (e) {
            return Promise.reject(e);
          }
        }

        function emit(value) {
          if (mapFn) {
            return Promise.resolve(mapFn.call(thisArg, value, index++)).then(function (mapped) {
              out.push(mapped);
            });
          }
          out.push(value);
          index++;
          return Promise.resolve();
        }

        function drain() {
          if (items && typeof items[Symbol.asyncIterator] === 'function') {
            var ait = items[Symbol.asyncIterator]();
            return new Promise(function (res, rej) {
              function stepNext() {
                ait.next().then(function (r) {
                  if (r.done) { res(); return; }
                  emit(r.value).then(stepNext, rej);
                }, rej);
              }
              stepNext();
            });
          }
          if (items && typeof items[Symbol.iterator] === 'function') {
            var it = items[Symbol.iterator]();
            var r;
            var chain = Promise.resolve();
            while (!(r = it.next()).done) {
              chain = chain.then((function (value) {
                return function () { return emit(value); };
              })(r.value));
            }
            return chain;
          }
          if (items && typeof items.length === 'number') {
            var chain2 = Promise.resolve();
            for (var i = 0; i < items.length; i++) {
              chain2 = chain2.then((function (value) {
                return function () { return emit(value); };
              })(items[i]));
            }
            return chain2;
          }
          throw new TypeError('Array.fromAsync: items is not iterable');
        }

        run().then(function () { resolve(out); }, reject);
      });
    });
  });

  /* ==================================================================
   * 15. 收尾：暴露诊断信息
   * ================================================================== */
  try {
    Object.defineProperty(window, '__DSH_WKPF_PATCHED__', {
      value: patched.slice(0),
      writable: false,
      enumerable: false,
      configurable: true
    });
  } catch (e) {
    window.__DSH_WKPF_PATCHED__ = patched.slice(0);
  }

  try {
    if (document && document.documentElement) {
      document.documentElement.setAttribute('data-dsh-wkpf', patched.length + '');
    }
  } catch (e) { /* document-start 时通常还没有 documentElement */ }
})();

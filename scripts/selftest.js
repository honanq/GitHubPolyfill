// 仅开发期使用：在 Node 的独立 realm 里模拟“老 WebKit”，验证 polyfill.js 的语法与语义。
// 用法：node scripts/selftest.js
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'Resources', 'polyfill.js'), 'utf8');

const results = [];
function host_ok(name, cond, detail) {
  results.push({ n: name, ok: !!cond, d: detail === undefined ? '' : String(detail) });
}

// ---------------------------------------------------------------- 1. 语法层
try {
  new vm.Script(src, { filename: 'polyfill.js' });
  host_ok('源码可解析', true);
} catch (e) {
  console.error('[FATAL] 语法错误：' + e.message);
  process.exit(1);
}
host_ok('不含可选链 ?.（老 WebKit 会整文件语法错误）', src.indexOf('?.') === -1);
host_ok('不含空值合并 ??', src.indexOf('??') === -1);
host_ok('不含 ES2020+ 的 # 私有字段', src.indexOf(' #') === -1);

// ---------------------------------------------------------------- 2. 建沙箱
// vm 的 realm 只有 ECMAScript 内建对象，没有 Web 平台 API，这里手工补上宿主实现
const sandbox = {
  console: { debug() {}, log() {}, warn() {}, error() {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
  performance: { now: () => Date.now() },
  MessageChannel,
  DOMException,
  FileReader: function FileReader() {},
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  AbortController,
  AbortSignal,
  URL,
  Request,
  Response,
  Blob,
  structuredClone,
};
const ctx = vm.createContext(sandbox);

const bootstrap = `
  var g = globalThis;
  window = g;
  self = g;
  navigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1' };
  location = { href: 'https://example.com/', hostname: 'example.com' };
  document = { documentElement: null };
  crypto = { getRandomValues: function (a) { for (var i = 0; i < a.length; i++) a[i] = (i * 37 + 11) & 0xff; return a; } };

  // —— 模拟 iOS 17.1 的 WebKit：把这些现代 API 全部拆掉
  delete AbortSignal.any; delete AbortSignal.timeout; delete AbortSignal.abort;
  delete AbortSignal.prototype.throwIfAborted;
  delete URL.canParse; delete URL.parse;
  delete Promise.try; delete Promise.withResolvers; delete Promise.any; delete Promise.allSettled;
  delete Object.groupBy; delete Object.hasOwn; delete Object.fromEntries;
  delete Map.groupBy;
  delete Array.prototype.at; delete Array.prototype.findLast; delete Array.prototype.findLastIndex;
  delete Array.prototype.toSorted; delete Array.prototype.toReversed; delete Array.prototype.toSpliced;
  delete Array.prototype.with; delete Array.fromAsync;
  delete String.prototype.at; delete String.prototype.replaceAll;
  delete String.prototype.isWellFormed; delete String.prototype.toWellFormed;
  delete Set.prototype.union; delete Set.prototype.intersection; delete Set.prototype.difference;
  delete Set.prototype.symmetricDifference; delete Set.prototype.isSubsetOf;
  delete Set.prototype.isSupersetOf; delete Set.prototype.isDisjointFrom;
  delete Uint8Array.fromBase64; delete Uint8Array.fromHex;
  delete Uint8Array.prototype.toBase64; delete Uint8Array.prototype.toHex;
  delete globalThis.structuredClone;
  delete globalThis.requestIdleCallback; delete globalThis.cancelIdleCallback;
  delete globalThis.scheduler;
  delete globalThis.Iterator;
  delete crypto.randomUUID;

  globalThis.__MISSING_BEFORE__ = [
    typeof AbortSignal.any, typeof URL.canParse, typeof Promise.try,
    typeof Object.groupBy, typeof structuredClone, typeof requestIdleCallback,
    typeof Array.prototype.at, typeof String.prototype.replaceAll
  ].join(',');
`;
vm.runInContext(bootstrap, ctx, { filename: 'bootstrap.js' });

host_ok('沙箱初始状态：目标 API 全部缺失', /undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined/.test(ctx.__MISSING_BEFORE__), ctx.__MISSING_BEFORE__);

// ---------------------------------------------------------------- 3. 注入
let injectError = null;
try {
  vm.runInContext(src, ctx, { filename: 'polyfill.js' });
} catch (e) {
  injectError = e;
}
host_ok('注入过程不抛异常', injectError === null, injectError && injectError.stack);
host_ok('写入版本标记', typeof ctx.__DSH_WKPF_VERSION__ === 'string', ctx.__DSH_WKPF_VERSION__);

// ---------------------------------------------------------------- 4. 行为验证（在沙箱 realm 内执行）
const tests = String.raw`
(function () {
  var R = [];
  function ok(n, cond, d) { R.push({ n: n, ok: !!cond, d: d === undefined ? '' : String(d) }); }
  function eq(n, a, b) { ok(n, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) + ' != ' + JSON.stringify(b)); }

  // ---- AbortSignal
  var c1 = new AbortController(), c2 = new AbortController();
  var anySig = AbortSignal.any([c1.signal, c2.signal]);
  ok('AbortSignal.any 初始未触发', anySig.aborted === false);
  c2.abort('boom');
  ok('AbortSignal.any 跟随任一信号', anySig.aborted === true);
  ok('AbortSignal.any 透传 reason', anySig.reason === 'boom', anySig.reason);
  var pre = new AbortController(); pre.abort('early');
  ok('AbortSignal.any 已取消信号立即取消', AbortSignal.any([pre.signal]).aborted === true);
  ok('AbortSignal.any 已取消信号保留 reason', AbortSignal.any([pre.signal]).reason === 'early');
  var threw = false;
  try { AbortSignal.any([1]); } catch (e) { threw = (e instanceof TypeError); }
  ok('AbortSignal.any 非信号抛 TypeError', threw);
  var c3 = new AbortController();
  var anySig2 = AbortSignal.any([c3.signal]);
  c1.abort('other');
  ok('AbortSignal.any 不受无关信号影响', anySig2.aborted === false);
  ok('AbortSignal.timeout 可用', typeof AbortSignal.timeout === 'function');
  ok('AbortSignal.abort 立即取消', AbortSignal.abort('r').aborted === true);
  ok('AbortSignal.abort 保留 reason', AbortSignal.abort('r').reason === 'r');
  var notThrow = true;
  try { new AbortController().signal.throwIfAborted(); } catch (e) { notThrow = false; }
  ok('throwIfAborted 未取消不抛', notThrow);

  // ---- URL
  ok('URL.canParse 合法', URL.canParse('https://a.com/x') === true);
  ok('URL.canParse 非法', URL.canParse('not a url') === false);
  ok('URL.canParse 带 base', URL.canParse('/x', 'https://a.com') === true);
  ok('URL.parse 正常', String(URL.parse('/x', 'https://a.com')) === 'https://a.com/x');
  ok('URL.parse 失败为 null', URL.parse('nope') === null);
  var urlerr = false;
  try { URL.canParse('/x', 'not-a-url'); } catch (e) { urlerr = (e instanceof TypeError); }
  ok('URL.canParse 非法 base 抛 TypeError', urlerr);

  // ---- Promise
  var sync = false;
  Promise.try(function () { sync = true; });
  ok('Promise.try 同步调用', sync === true);
  var threwSync = false;
  Promise.try(function () { throw new Error('x'); }).catch(function () { threwSync = true; });
  var wr = Promise.withResolvers();
  ok('withResolvers 结构完整',
    typeof wr.resolve === 'function' && typeof wr.reject === 'function' && typeof wr.promise.then === 'function');
  wr.resolve(7);
  var resolvedValue = null;
  wr.promise.then(function (v) { resolvedValue = v; });
  ok('Promise.any 可用', typeof Promise.any === 'function');
  ok('Promise.allSettled 可用', typeof Promise.allSettled === 'function');

  // ---- groupBy
  var grouped = Object.groupBy([1, 2, 3, 4], function (n) { return n % 2 ? 'odd' : 'even'; });
  eq('Object.groupBy 分组', grouped, { odd: [1, 3], even: [2, 4] });
  ok('Object.groupBy 返回 null 原型对象', Object.getPrototypeOf(grouped) === null);
  var mg = Map.groupBy([1, 2, 3], function (n) { return n % 2; });
  ok('Map.groupBy 分组', mg.get(1).length === 2 && mg.get(0).length === 1);

  // ---- 数组 / 字符串 / 对象
  eq('Array.at(-1)', [1, 2, 3].at(-1), 3);
  eq('Array.at(0)', [1, 2, 3].at(0), 1);
  eq('Array.findLast', [1, 2, 3].findLast(function (n) { return n < 3; }), 2);
  eq('Array.findLastIndex', [1, 2, 3].findLastIndex(function (n) { return n < 3; }), 1);
  eq('Array.toSorted', [3, 1, 2].toSorted(), [1, 2, 3]);
  eq('Array.toReversed', [1, 2, 3].toReversed(), [3, 2, 1]);
  eq('Array.toSpliced', [1, 2, 3].toSpliced(0, 1), [2, 3]);
  eq('Array.with', [1, 2, 3].with(1, 9), [1, 9, 3]);
  ok('Array.with 越界抛 RangeError', (function () { try { [1].with(5, 1); return false; } catch (e) { return e instanceof RangeError; } })());
  eq('String.at', 'abc'.at(-1), 'c');
  eq('replaceAll 文本', 'a-b-c'.replaceAll('-', '+'), 'a+b+c');
  eq('replaceAll 正则', 'a1b2'.replaceAll(/\d/g, function (m) { return '[' + m + ']'; }), 'a[1]b[2]');
  eq('replaceAll 空串插入', 'ab'.replaceAll('', '-'), '-a-b-');
  ok('isWellFormed 正常串', 'abc'.isWellFormed() === true);
  ok('isWellFormed 孤立代理项', '\uD800'.isWellFormed() === false);
  eq('toWellFormed', '\uD800'.toWellFormed(), '\uFFFD');
  ok('Object.hasOwn', Object.hasOwn({ a: 1 }, 'a') === true && Object.hasOwn({ a: 1 }, 'b') === false);
  eq('Object.fromEntries', Object.fromEntries([['a', 1], ['b', 2]]), { a: 1, b: 2 });

  // ---- Set 运算
  ok('Set.union', new Set([1, 2]).union(new Set([2, 3])).size === 3);
  ok('Set.intersection', new Set([1, 2]).intersection(new Set([2, 3])).size === 1);
  ok('Set.difference', new Set([1, 2]).difference(new Set([2, 3])).size === 1);
  ok('Set.symmetricDifference', new Set([1, 2]).symmetricDifference(new Set([2, 3])).size === 2);
  ok('Set.isSubsetOf', new Set([1]).isSubsetOf(new Set([1, 2])) === true);
  ok('Set.isSupersetOf', new Set([1, 2]).isSupersetOf(new Set([1])) === true);
  ok('Set.isDisjointFrom', new Set([1]).isDisjointFrom(new Set([2])) === true);

  // ---- structuredClone
  var src0 = { a: 1, b: [new Date(0), { c: 'x' }], d: new Map([['k', { deep: true }]]), e: /re/gi };
  var copy = structuredClone(src0);
  ok('structuredClone 生成新对象', copy !== src0 && copy.b !== src0.b && copy.b[1] !== src0.b[1]);
  ok('structuredClone 保留值', copy.a === 1 && copy.b[0].getTime() === 0 && copy.b[1].c === 'x');
  ok('structuredClone 复制 Map', copy.d.get('k').deep === true && copy.d.get('k') !== src0.d.get('k'));
  ok('structuredClone 复制 RegExp', copy.e.source === 're' && copy.e.flags === 'gi');
  var cloneErr = null;
  try { structuredClone({ fn: function () {} }); } catch (e) { cloneErr = e.name; }
  ok('structuredClone 拒绝函数（DataCloneError）', cloneErr === 'DataCloneError', cloneErr);
  ok('structuredClone 复制定型数组',
    (function () { var t = structuredClone(new Uint8Array([1, 2])); return t instanceof Uint8Array && t[1] === 2 && t.buffer !== undefined; })());

  // ---- Uint8Array base64 / hex
  var u8 = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
  ok('toHex', u8.toHex() === 'deadbeef', u8.toHex());
  ok('fromHex', Uint8Array.fromHex('deadbeef').join(',') === '222,173,190,239');
  ok('toBase64', u8.toBase64() === '3q2+7w==', u8.toBase64());
  ok('fromBase64', Uint8Array.fromBase64('3q2+7w==').join(',') === '222,173,190,239');

  // ---- crypto.randomUUID
  var uuid = crypto.randomUUID();
  ok('randomUUID 格式正确', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uuid), uuid);

  // ---- scheduler
  ok('scheduler.postTask 存在', typeof scheduler.postTask === 'function');
  ok('scheduler.yield 存在', typeof scheduler.yield === 'function');
  ok('scheduler.wait 存在', typeof scheduler.wait === 'function');
  var taskRan = false;
  scheduler.postTask(function () { taskRan = true; return 42; });

  // ---- Iterator helpers
  ok('Iterator 已定义', typeof Iterator === 'function');
  ok('迭代器有 map', typeof [][Symbol.iterator]().map === 'function');
  var pipeline = [].concat.apply([], [[1, 2, 3, 4][Symbol.iterator]().map(function (n) { return n * 2; }).filter(function (n) { return n > 2; }).toArray()]);
  eq('Iterator 管道 map→filter→toArray', pipeline, [4, 6, 8]);
  eq('Iterator.take', [1, 2, 3, 4][Symbol.iterator]().take(2).toArray(), [1, 2]);
  eq('Iterator.drop', [1, 2, 3, 4][Symbol.iterator]().drop(2).toArray(), [3, 4]);
  ok('Iterator 不破坏 for...of', (function () { var s = 0; for (var v of [1, 2, 3]) { s += v; } return s === 6; })());

  // ---- requestIdleCallback
  ok('requestIdleCallback 存在', typeof requestIdleCallback === 'function');
  var idleId = requestIdleCallback(function (deadline) {
    ok('idle 回调拿到 deadline', typeof deadline.timeRemaining === 'function' && typeof deadline.didTimeout === 'boolean');
  });
  ok('requestIdleCallback 返回句柄', typeof idleId === 'number');
  cancelIdleCallback(idleId + 1000);

  // ---- 幂等
  return R;
})();
`;

let inCtx = null;
try {
  inCtx = vm.runInContext(tests, ctx, { filename: 'tests.js' });
} catch (e) {
  console.error('[FATAL] 测试脚本本身出错：' + (e && e.stack));
  process.exit(1);
}
for (const r of inCtx) { host_ok(r.n, r.ok, r.d); }

// ---------------------------------------------------------------- 5. 二次注入
const before = ctx.__DSH_WKPF_PATCHED__.length;
try {
  vm.runInContext(src, ctx, { filename: 'polyfill.js#2' });
  host_ok('二次注入不抛异常', true);
} catch (e) {
  host_ok('二次注入不抛异常', false, e.message);
}
host_ok('二次注入被幂等拦截', ctx.__DSH_WKPF_PATCHED__.length === before, before + ' → ' + ctx.__DSH_WKPF_PATCHED__.length);

// ---------------------------------------------------------------- 6. 汇总
const failed = results.filter((r) => !r.ok);
const lines = [];
for (const r of failed) {
  lines.push('  ✗ ' + r.n + (r.d ? '\n      ' + r.d : ''));
}
lines.push('');
lines.push('─'.repeat(46));
lines.push('通过 ' + (results.length - failed.length) + ' / ' + results.length + ' 项');
lines.push('本次补齐的补丁项（' + ctx.__DSH_WKPF_PATCHED__.length + ' 个）：');
lines.push('  ' + ctx.__DSH_WKPF_PATCHED__.join(', '));
lines.push(failed.length ? '有失败项' : '全部通过');

process.stdout.write(lines.join('\n') + '\n');
// MessageChannel 的端口会让事件循环常驻，这里显式退出
process.exit(failed.length ? 1 : 0);

(function () {
  'use strict';

  var host = window.location.hostname;
  if (host !== 'github.com' && !host.endsWith('.github.com')) return;

  if (typeof AbortSignal === 'function' && typeof AbortSignal.any !== 'function') {
    Object.defineProperty(AbortSignal, 'any', {
      configurable: true,
      writable: true,
      value: function (signals) {
        var controller = new AbortController();
        var listeners = [];
        var signalList = Array.from(signals);
        var cleanup = function () {
          listeners.forEach(function (entry) {
            entry.signal.removeEventListener('abort', entry.listener);
          });
          listeners = [];
        };

        for (var i = 0; i < signalList.length; i++) {
          var signal = signalList[i];
          if (signal.aborted) {
            controller.abort(signal.reason);
            cleanup();
            break;
          }
          var listener = function () {
            if (!controller.signal.aborted) controller.abort(this.reason);
            cleanup();
          };
          signal.addEventListener('abort', listener, { once: true });
          listeners.push({ signal: signal, listener: listener });
        }
        return controller.signal;
      }
    });
  }

  if (typeof URL === 'function') {
    if (typeof URL.canParse !== 'function') {
      Object.defineProperty(URL, 'canParse', {
        configurable: true,
        writable: true,
        value: function (url, base) {
          try {
            new URL(url, base);
            return true;
          } catch (error) {
            return false;
          }
        }
      });
    }
    if (typeof URL.parse !== 'function') {
      Object.defineProperty(URL, 'parse', {
        configurable: true,
        writable: true,
        value: function (url, base) {
          try {
            return new URL(url, base);
          } catch (error) {
            return null;
          }
        }
      });
    }
  }

  if (typeof Request === 'function' && typeof Request.prototype.bytes !== 'function') {
    Object.defineProperty(Request.prototype, 'bytes', {
      configurable: true,
      writable: true,
      value: function () {
        return this.arrayBuffer().then(function (buffer) {
          return new Uint8Array(buffer);
        });
      }
    });
  }

  if (typeof Promise.try !== 'function') {
    Object.defineProperty(Promise, 'try', {
      configurable: true,
      writable: true,
      value: function (callback) {
        var args = Array.prototype.slice.call(arguments, 1);
        return new Promise(function (resolve) {
          resolve(callback.apply(undefined, args));
        });
      }
    });
  }
  if (typeof Promise.withResolvers !== 'function') {
    Object.defineProperty(Promise, 'withResolvers', {
      configurable: true,
      writable: true,
      value: function () {
        var resolvePromise;
        var rejectPromise;
        var promise = new Promise(function (resolve, reject) {
          resolvePromise = resolve;
          rejectPromise = reject;
        });
        return { promise: promise, resolve: resolvePromise, reject: rejectPromise };
      }
    });
  }

  if (typeof Object.groupBy !== 'function') {
    Object.defineProperty(Object, 'groupBy', {
      configurable: true,
      writable: true,
      value: function (items, keyFunction) {
        var groups = Object.create(null);
        var index = 0;
        for (var item of items) {
          var key = keyFunction(item, index++);
          var propertyKey = Reflect.ownKeys({ [key]: true })[0];
          if (!Object.prototype.hasOwnProperty.call(groups, propertyKey)) groups[propertyKey] = [];
          groups[propertyKey].push(item);
        }
        return groups;
      }
    });
  }
  if (typeof Map.groupBy !== 'function') {
    Object.defineProperty(Map, 'groupBy', {
      configurable: true,
      writable: true,
      value: function (items, keyFunction) {
        var groups = new Map();
        var index = 0;
        for (var item of items) {
          var key = keyFunction(item, index++);
          var group = groups.get(key);
          if (group === undefined) {
            group = [];
            groups.set(key, group);
          }
          group.push(item);
        }
        return groups;
      }
    });
  }

  if (typeof window.requestIdleCallback !== 'function') {
    window.requestIdleCallback = function (callback) {
      return setTimeout(function () {
        callback({ didTimeout: false, timeRemaining: function () { return 0; } });
      }, 1);
    };
  }
  if (typeof window.cancelIdleCallback !== 'function') {
    window.cancelIdleCallback = function (identifier) {
      clearTimeout(identifier);
    };
  }
})();

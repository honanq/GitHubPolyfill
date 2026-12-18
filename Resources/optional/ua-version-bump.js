/*DSH-WKPF-OPTIONAL*/
/*!
 * ua-version-bump.js —— 可选脚本，默认**不加载**。
 *
 * 什么时候需要它：
 *   极少数站点不看功能检测，直接读 navigator.userAgent 里的
 *   "Version/17.1" 来拒绝老 Safari。polyfill 补得了 API，补不了 UA 字符串，
 *   这种情况就把本文件复制到：
 *     <越狱根>/Library/Application Support/DSHWebKitPolyfill/extra/
 *   然后重启浏览器。不需要重编译插件。
 *
 * 风险（务必知道）：
 *   UA 抬高之后，站点会给你下发“给 iOS 18 用”的现代代码，
 *   而 iOS 17 的 WebKit 缺的东西不止 polyfill 能补的那些（比如 :has()、
 *   Intl 数据、部分 CSS 特性），可能出现新的样式错乱。
 *   所以：只在确认“就是 UA 判定”时才开，出问题就把这个文件删掉。
 *
 * 想改报告出来的版本，改下面两个常量即可。
 */
(function () {
  'use strict';

  var REPORT_SAFARI = '18.6';      // 想被当成哪个 Safari 版本
  var REPORT_IOS = '18_6';         // 想被当成哪个 iOS 版本（OS 18_6）
  var ALSO_TOUCH_OS = true;        // false = 只抬高 Safari 版本，不动 iOS 版本号

  if (!navigator) { return; }

  function bump(ua) {
    if (typeof ua !== 'string' || ua.length === 0) { return ua; }
    var out = ua;
    if (/Version\/\d+(\.\d+)*/.test(out)) {
      out = out.replace(/Version\/\d+(\.\d+)*/g, 'Version/' + REPORT_SAFARI);
    } else if (/Safari\/[\d.]+/.test(out)) {
      // 没有 Version/x，但是 Safari —— 补一个
      out = out.replace(/Safari\/([\d.]+)/, 'Version/' + REPORT_SAFARI + ' Safari/$1');
    }
    if (ALSO_TOUCH_OS) {
      out = out.replace(/OS \d+_\d+(_\d+)?/g, 'OS ' + REPORT_IOS);
    }
    return out;
  }

  var proto = Object.getPrototypeOf(navigator);
  if (!proto) { return; }

  function overrideGetter(name, transform) {
    var descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (!descriptor || typeof descriptor.get !== 'function') { return; }
    try {
      Object.defineProperty(navigator, name, {
        configurable: true,
        enumerable: descriptor.enumerable,
        get: function () { return transform(descriptor.get.call(this)); }
      });
    } catch (e) { /* 改不动就算了 */ }
  }

  overrideGetter('userAgent', bump);
  overrideGetter('appVersion', function (v) {
    // appVersion 一般是 "5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) ..."
    return typeof v === 'string' ? bump(v) : v;
  });

  try {
    console.debug('[DSH-WKPF] UA 已改写为', navigator.userAgent);
  } catch (e) { /* ignore */ }
})();

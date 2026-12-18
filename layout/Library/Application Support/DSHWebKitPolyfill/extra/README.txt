这个目录里的 .js 会在每次页面 document-start 时，追加在核心 polyfill 之后注入。

规则：
  · 只认 .js 结尾的文件，按文件名排序（建议加 10-、20- 前缀控制顺序）；
  · 每个文件单独包一层 IIFE + try/catch，写错了不会连累核心 polyfill，
    出错信息在 Console.app 里搜 [DSH-WKPF]；
  · 不需要重新编译、不需要重启 SpringBoard —— 关掉网页重新打开即可生效
    （脚本内容在进程启动后会被缓存，换 App 或用 `killall MobileSafari` 彻底刷新）。

放什么用：
  · 站点特定的临时修补（比如某站点的 feature-detect 漏了某个 API）；
  · 页面级别的 UA 伪装（见插件包里的 Resources/optional/ua-version-bump.js，
    把它拷到本目录才会启用）。

不要放：
  · 大体积框架（会拖慢每个页面的首帧解析）；
  · 需要 DOM 的内容 —— document-start 阶段 DOM 还不存在，要用
    DOMContentLoaded / MutationObserver 自己等。

路径提示：
  rootless 越狱：/var/jb/Library/Application Support/DSHWebKitPolyfill/extra/
  隐根 roothide：<jbroot>/Library/Application Support/DSHWebKitPolyfill/extra/
                 （jbroot 形如 /private/var/containers/Bundle/Application/.jbroot-XXXXXXXXXXXX）
  另外也会读 /var/mobile/Library/DSHWebKitPolyfill/extra/ 作为备用位置。

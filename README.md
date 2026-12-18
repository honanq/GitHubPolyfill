# DSHWebKitPolyfill

把“篡改猴脚本补 Safari 缺的 Web API”这件事，从**页面层**搬到**浏览器内核层**。
一个 Theos 插件（隐根 roothide 构建），作用于这台 iPhone 上所有 WKWebView 浏览器 ——
Safari、Chrome、Edge、Firefox、Brave、Opera、夸克、UC，以及微信/QQ/支付宝的内嵌浏览器。

- 版本：1.0.0
- 包名：`com.simon.webkitpolyfill`（Maintainer / Author：simon）
- 支持：iOS 15.0+（arm64 / arm64e），隐根 roothide、无根 rootless 都能编
- 依赖：ElleKit（roothide bootstrap 自带）

---

## 1. 它解决的问题

原脚本 `github-polyfill.user.js` 做的事很简单：在页面加载最开始，把老 WebKit
缺的现代 API 补上：

```js
AbortSignal.any   URL.canParse   URL.parse   Request.prototype.bytes
Promise.try       Promise.withResolvers     Object.groupBy   Map.groupBy
requestIdleCallback
```

新版 GitHub 这类站点在 **document-start 阶段做功能检测**，一旦发现某个 API 不存在，
就直接判定“浏览器不受支持”：轻则功能块白掉、登录页卡死，重则整页降级到远古版本
或者干脆打不开。

用户脚本版有三个绕不过去的短板：

| 短板 | 后果 |
| --- | --- |
| 只对 `@match` 里的站点生效 | 换个网站又白屏，得一个站一个站写 |
| 靠注入 `<script>` 标签（或 `eval`）执行 | 页面 CSP 严格时直接被拦，脚本根本不跑 |
| 依赖第三方浏览器插件（Userscripts 等） | 只在那一个浏览器里生效，其它 App 内嵌浏览器照样废 |

这个插件换了一个层次：**不再碰页面 DOM，而是在 WebKit 内部注入 user script**。

---

## 2. 原理

iOS 上所有浏览器都是 WKWebView。给一个 WKWebView 的
`WKWebViewConfiguration.userContentController` 加一条：

```objc
[[WKUserScript alloc] initWithSource:js
                  injectionTime:WKUserScriptInjectionTimeAtDocumentStart
               forMainFrameOnly:NO];   // NO = 连 iframe 一起注入
```

WebKit 就会在**页面自己任何一个脚本执行之前**，把这段 JS 注入到页面主世界。
这么做的三个好处正好补上用户脚本的短板：

1. **不受 CSP 约束**。注入发生在 WebKit 内部，不经过 `<script>` 标签，也不走
   `eval`，`script-src` 写得多严都拦不住它。
2. **时间点最早**。`AtDocumentStart` 早于 `HTMLDocument` 的任何内联脚本、早于
   `<script type=module>`、早于站点自己的 polyfill 脚手架。站点 feature-detect
   读到的是“已经补齐”的世界。
3. **一次覆盖全部**。钩的是 WebKit 类，不是某一个 App：只要那个浏览器用
   WKWebView，就自动生效；iframe 也一起覆盖（`forMainFrameOnly:NO`）。

### 2.1 注入点为什么钩了这么多

不同 App 创建 web view 的姿势不一样，所以插件在链路的每个环节都布了一个点，
命中任意一个就把补丁挂上；重复命中靠控制器上的关联对象标记去重，注入脚本本身
以 `/*DSH-WKPF*/` 开头，方便在 Web Inspector 里认出来：

| # | 钩子 | 作用 |
| --- | --- | --- |
| 1 | `WKUserContentController -init` / `-initWithCoder:` | 控制器一诞生就挂 |
| 2 | `WKUserContentController -addUserScript:` | App 自己加脚本时顺手补挂 |
| 3 | `WKUserContentController -removeAllUserScripts` | 被 SDK 清空后补挂回来 |
| 4 | `WKWebViewConfiguration -init` / `-initWithCoder:` | 配置一诞生就挂 |
| 5 | `WKWebViewConfiguration -setUserContentController:` | 换控制器时补挂（先挂再交还 WebKit） |
| 6 | `WKWebView -initWithFrame:configuration:` | 创建视图前挂 |
| 7 | `WKWebView -loadRequest:` 等四个 load 方法 | 真加载前最后一道保险 |

Safari 自己会用模板配置批量建 web view、还会替换 userContentController，
只钩第 6 条在部分 iOS 版本上会漏，所以 1~7 全都要。去重不用扫 `userScripts`
（`WKUserScript.source` 不在公开头文件里），而是给控制器打一个关联对象标记。

### 2.2 进程隔离

WebKit 的页面渲染在独立的 `com.apple.WebKit.WebContent` 进程里，但
**user script 是由 UI 进程下发的** —— 所以只要插件注入到 `MobileSafari`
（或对应浏览器）进程就够了，不需要碰 WebContent 进程。

---

## 3. 目录结构

```
DSHWebKitPolyfill/
├── Makefile                        # Theos 构建（默认 roothide）
├── control                         # 包信息
├── DSHWebKitPolyfill.plist         # ElleKit 注入过滤器：作用于哪些 App
├── Tweak/
│   ├── Tweak.xm                    # 全部钩子（6 个注入点）+ 构造函数
│   ├── WKPFLoader.m                # 源码拼装、去重、挂载、越狱根定位
│   ├── WKPFLoader.h
│   ├── WKPFConfig.h                # ★ 所有可调开关都在这里
│   └── WKPFJSPayload.h             # 自动生成：JS 的字节数组（不要手改）
├── Resources/
│   ├── polyfill.js                 # ★ 核心补丁（55 项）
│   └── optional/
│       └── ua-version-bump.js      # 可选：UA 版本伪装（默认不加载）
├── layout/Library/Application Support/DSHWebKitPolyfill/extra/
│   └── README.txt                  # 运行期追加脚本的投放目录
└── scripts/
    ├── gen_header.js               # 把 polyfill.js 编进 WKPFJSPayload.h（node）
    ├── gen_header.sh               # 生成器入口（有 node 用 node，否则用 awk）
    ├── js2c.awk                    # 纯 awk 的 JS→C 转换
    └── selftest.js                 # 本地自测：在 Node 里模拟 iOS 17 WebKit
```

---

## 4. 编译

需要 [Theos](https://theos.dev)。隐根用户建议用 roothide 的分支：

```sh
git clone --recursive https://github.com/roothide/theos ~/theos
```

> 主干 Theos 也认 `THEOS_PACKAGE_SCHEME`，但只有 roothide 分支会按隐根的
> jbroot 布局出包（`Architecture: iphoneos-arm64`）。用主干构建隐根包时，
> 把 `Makefile` 里的 scheme 改成 `rootless` —— roothide bootstrap 带
> rootless 兼容层，装进去同样能用；想要原生隐根包就用 roothide 分支。

编译：

```sh
export THEOS=~/theos
cd DSHWebKitPolyfill

make package FINALPACKAGE=1      # 出 deb
# 产物：packages/com.simon.webkitpolyfill_1.0.0_iphoneos-arm64e.deb
```

直接装到手机（需要配好 ssh）：

```sh
make package install
# 或者快捷方式
make do
```

### 换构建模式

`Makefile` 里只有一行要动：

```make
export THEOS_PACKAGE_SCHEME := roothide   # 隐根
# export THEOS_PACKAGE_SCHEME := rootless # 无根（安装到 /var/jb）
# （整行去掉 = 有根，iOS 15+ 基本用不到）
```

`THEOS_PACKAGE_SCHEME` 会让 Theos 自动把 `Architecture` 改成
`iphoneos-arm64`，并把 `layout/` 下的文件按对应根打包，你**不需要**自己改路径。

### 改了 JS 之后

`Resources/polyfill.js` → `Tweak/WKPFJSPayload.h` 是构建时自动生成的
（`before-all` 调 `scripts/gen_header.sh`，靠文件时间戳判断要不要重算）。
生成器只要 `node` 或 `awk` 有其一即可，两个都没有时会用仓库里已生成的头文件继续编译。

手动重算：

```sh
sh scripts/gen_header.sh        # 增量
node scripts/gen_header.js      # 强制
```

自测（不需要越狱设备，也不需要 Xcode）：

```sh
node scripts/selftest.js
# 通过 80 / 80 项
# 本次补齐的补丁项（55 个）：abort, any, timeout, ...
```

它会开一个独立的 JS realm，把目标 API 全部删掉模拟 iOS 17 的 WebKit，注入后逐条
断言行为（不只看“函数存在”，还要看 `AbortSignal.any` 的 reason 透传、
`structuredClone` 的深拷贝、`Object.groupBy` 的 null 原型等等）。

---

## 5. 安装后怎么确认生效

1. **重启浏览器**。插件是 dylib，进程启动时才注入 —— 装完不清进程，Safari
   还是老状态。`make package install` 里已经带了
   `INSTALL_TARGET_PROCESSES := MobileSafari SafariViewService`，
   会自动重启这两个；手动装包的话：

   ```sh
   killall -9 MobileSafari SafariViewService
   ```

2. **看页面里有没有标记**。随便开个网页，Safari 地址栏输入
   `javascript:alert(window.__DSH_WKPF_VERSION__)`（或接 Mac 用 Web Inspector
   的 Console）：

   ```js
   window.__DSH_WKPF_VERSION__     // "1.0.0"
   window.__DSH_WKPF_PATCHED__     // ["abort","any","timeout", ...]
   document.documentElement.getAttribute('data-dsh-wkpf')   // "55"
   ```

3. **看日志**。Mac 上：

   ```sh
   log stream --predicate 'subsystem == "com.simon.webkitpolyfill"' --level debug
   ```

   手机上用 Console.app / NewTerm 的 `log` 同理。会看到：

   ```
   [DSH-WKPF] 已注入 com.apple.mobilesafari（MobileSafari）
   [DSH-WKPF] 越狱根 = /private/var/containers/Bundle/Application/.jbroot-XXXX
   [DSH-WKPF] 注入源码就绪：46455 字符
   [DSH-WKPF] 已挂载补丁到 WKUserContentController 0x... （46455 字符，含 iframe）
   ```

   只看到“已注入”没有“已挂载”，说明钩子没命中（见 §8 排错）。

---

## 6. 配置

### 6.1 编译期开关 → `Tweak/WKPFConfig.h`

| 宏 | 默认 | 说明 |
| --- | --- | --- |
| `WKPF_ENABLED` | `1` | 0 = 只验证注入链路，不塞脚本 |
| `WKPF_ALL_FRAMES` | `1` | 1 = 主框架 + iframe；0 = 仅主框架 |
| `WKPF_LOG` | `1` | 0 = 完全静默 |
| `WKPF_DATA_DIR_NAME` | `"DSHWebKitPolyfill"` | 运行期数据目录名 |

### 6.2 作用于哪些 App → `DSHWebKitPolyfill.plist`

ElleKit 的过滤器，`Bundles` 里列的就是注入目标。已经塞了 40 多个常见浏览器 /
内嵌浏览器的 bundle id（含微信、QQ、支付宝、微博）。

要加自己的 App：

1. 查 bundle id。手机上用 Filza 看 `/var/containers/Bundle/Application/*/*.app/Info.plist`，
   或者：

   ```sh
   (在越狱 shell 里)
   grep -o 'CFBundleIdentifier.*' -A1 /var/containers/Bundle/Application/*/*.app/Info.plist
   ```

2. 加进 `Bundles` 数组，重新编译安装。

**想对所有 App 生效**（包括各类小程序容器、内嵌 H5 的 App）：把 plist 里的
`Bundles` 数组整个删掉，只留：

```xml
<dict>
    <key>Filter</key>
    <dict/>
</dict>
```

此时插件会注入到**每一个**进程。功能上没问题（补丁只加 API，不改既有实现），
但每个 App 都会被多 dlopen 一点东西，SpringBoard 之类系统进程也会被注入，
**不建议日常这么用**，除非你就是想让所有 App 的内嵌网页都吃到补丁。

### 6.3 运行期追加脚本 → `extra/`

`<越狱根>/Library/Application Support/DSHWebKitPolyfill/extra/*.js`
会在每次 document-start 时追加注入，**不用重新编译**：

- 按文件名排序，建议用 `10-xxx.js`、`20-yyy.js` 控制顺序；
- 每个文件单独包 IIFE + try/catch，写错了不连累核心补丁；
- 《`Resources/optional/ua-version-bump.js`》要生效就复制一份到 `extra/`；
- 备用读取位置：`/var/mobile/Library/DSHWebKitPolyfill/extra/`。

> 注意：脚本内容在进程启动时读一次并缓存。丢进新文件后要重启对应 App
> （`killall -9 MobileSafari`）才生效。

---

## 7. 补齐的 API 一览（55 项）

| 分类 | API | 原生起始版本 |
| --- | --- | --- |
| Abort | `AbortSignal.any` | Safari 17.4 |
| Abort | `AbortSignal.timeout` | Safari 16 |
| Abort | `AbortSignal.abort` | Safari 15.4 |
| Abort | `AbortSignal.prototype.throwIfAborted` | Safari 15.4 |
| URL | `URL.canParse` | Safari 17.0 |
| URL | `URL.parse` | Safari 18.0 |
| Fetch | `Request.prototype.bytes` | Safari 18.0 |
| Fetch | `Response.prototype.bytes` | Safari 18.0 |
| Blob | `Blob.prototype.bytes` / `text` / `arrayBuffer` | Safari 16.4 / 14 |
| Promise | `Promise.try` | Safari 18.2 |
| Promise | `Promise.withResolvers` | Safari 17.4 |
| Promise | `Promise.any` / `allSettled` | Safari 14 |
| 集合 | `Object.groupBy` / `Map.groupBy` | Safari 17.4 |
| 集合 | `Object.hasOwn` / `fromEntries` | Safari 15.4 / 12.1 |
| 集合 | `Set` 的 `union` / `intersection` / `difference` / `symmetricDifference` / `isSubsetOf` / `isSupersetOf` / `isDisjointFrom` | Safari 17 |
| 数组 | `at` / `findLast` / `findLastIndex` | Safari 15.4 |
| 数组 | `toSorted` / `toReversed` / `toSpliced` / `with` | Safari 16 |
| 数组 | `Array.fromAsync` | Safari 18.4 |
| 字符串 | `at` / `replaceAll` | Safari 15.4 / 13.1 |
| 字符串 | `isWellFormed` / `toWellFormed` | Safari 16.4 |
| 结构化克隆 | `structuredClone` | Safari 15.4 |
| 编码 | `Uint8Array.fromBase64` / `toBase64` / `fromHex` / `toHex` | Safari 18.2 |
| 加密 | `crypto.randomUUID` | Safari 15.4 |
| 调度 | `requestIdleCallback` / `cancelIdleCallback` | Safari 至今没有 |
| 调度 | `scheduler.postTask` / `yield` / `wait` | Safari 18.4 |
| 迭代器 | `Iterator.prototype.map/filter/take/drop/flatMap/toArray/forEach/some/every/find/reduce` + `Iterator.from` | Safari 18.4 |
| DOM | `Element.prototype.checkVisibility` | Safari 17.4 |

三条设计红线：

1. **只补缺**：`typeof X === 'function'` 已经成立的一律不动，不会覆盖浏览器的原生实现，
   也不会和站点自带的 polyfill 打架（谁先来谁生效，原生永远优先）。
2. **各组独立 try/catch**：任何一项失败只影响它自己，不会让整段脚本中断，
   更不会影响页面本身。
3. **去重**：`window.__DSH_WKPF_VERSION__` 已存在就整段跳过，多个 frame、
   多次注入都只装一遍。

---

## 8. 排错

| 现象 | 原因 / 处理 |
| --- | --- |
| 页面里 `window.__DSH_WKPF_VERSION__` 是 `undefined` | 插件没注入到这个进程。先看 `log stream` 有没有 `已注入`；没有就是过滤器没匹配（bundle id 不对 / ElleKit 没加载到 dylib）；有但页面里没有 `已挂载`，就是钩子没命中，见下一行 |
| 日志有 `已注入`，没有 `已挂载` | 那个浏览器的 WebView 不是 `WKWebView`（极少见，比如某些自研内核），或者创建 web view 走了一条没钩到的私有路径。开 `WKPF_LOG`，把 `log` 结果贴出来加到 `-loadRequest:` 附近即可 |
| 部分页面还是报“浏览器不受支持” | 可能是 UA 判定而不是功能检测。用 §6.3 的 `ua-version-bump.js` 试；仍不行就是站点用了我们补不了的东西（CSS `:has()`、`Intl` 数据、编解码器 —— 见 §9） |
| 装了没反应，Safari 依旧 | 99% 是没重启进程。`killall -9 MobileSafari SafariViewService`，或重启手机 |
| 整个浏览器起不来 / 安全模式 | 先把 `WKPF_ENABLED` 改成 0 验证是不是插件的问题；再检查是不是和其它 WebKit 注入类插件（广告拦截、脚本管理器）打架 —— 两个都往 userContentController 塞脚本，正常情况能共存 |
| roothide 上 dylib 没被加载 | `ls <jbroot>/usr/lib/TweakInject/` 和 `<jbroot>/Library/MobileSubstrate/DynamicLibraries/` 都看一眼，ElleKit 两个目录都扫；确认 `dpkg -l \| grep ellekit` 还在 |

常用命令：

```sh
# 实时看日志
log stream --predicate 'subsystem == "com.simon.webkitpolyfill"' --level debug

# 确认 dylib 在不在
ls -l /usr/lib/TweakInject/DSHWebKitPolyfill.dylib
ls -l /Library/MobileSubstrate/DynamicLibraries/DSHWebKitPolyfill.dylib

# 确认过滤器有没有被打进包
dpkg -L com.simon.webkitpolyfill
```

---

## 9. 已知限制

1. **Worker / Service Worker 补不到**。WKUserScript 只注入 document，不注入
   Worker 上下文。用到 `Promise.withResolvers` 的 worker 脚本仍需站点自己兜底。
   （这类站点极少，而且多半已经有自己的降级。）
2. **纯 CSS 特性补不了**：`:has()`、容器查询、`@layer` 这些是解析器能力，
   polyfill 只能靠 JS 模拟且代价极高，本插件不做。
3. **`Intl` 数据、`TextDecoder` 支持的编码、编解码器（HEVC/AV1）**补不了，
   这些跟着系统 WebKit 走。
4. **`structuredClone` 的 transfer 语义**是“拷贝”而不是“移交”——
   WebKit 不提供从 JS 侧 detach `ArrayBuffer` 的能力，传过去的 buffer 原对象仍然可用。
   对绝大多数调用方来说行为一致，只有严格依赖“转移后源缓冲区变 detached”的代码会有差异。
5. **`requestIdleCallback` 是模拟的**：50ms 预算 + `MessageChannel` 宏任务，
   不是真的空闲期调度，但足以让依赖它的库（React 的某些调度路径）正常跑起来。
6. **iframe 注入**：`forMainFrameOnly:NO` 会注入到所有 frame，包括跨域 iframe。
   这是有意的（GitHub 的部分组件在 iframe 里），但也意味着每
   frame 多一次脚本执行 —— 实测开销可以忽略（纯 feature-detect + 缺啥补啥）。

---

## 10. 和原用户脚本的对照

| | 用户脚本 | 本插件 |
| --- | --- | --- |
| 生效范围 | `@match` 的站点 | 所有 WKWebView 页面 + 所有 iframe |
| 生效浏览器 | 装了脚本管理器的那个 | Safari、Chrome、Edge、Firefox、Brave、夸克、UC、微信内嵌…… |
| 注入方式 | `<script>` / `eval` | `WKUserScript`（WebKit 内部） |
| 被 CSP 拦 | 会 | 不会 |
| 注入时机 | document-start（脚本管理器尽力而为） | document-start（WebKit 保证早于页面脚本） |
| 维护成本 | 一个站一个脚本 | 一份 JS，全设备生效 |

JS 部分的实现是原脚本的超集：原脚本的 5 组补丁全部保留，并修正/加强了语义
（`AbortSignal.any` 的 reason 透传与已取消信号短路、`Object.groupBy` 的 null 原型、
`URL.canParse` 的非法 base 抛 TypeError 等），另外补到 55 项。

# GitHub 旧版网页兼容补丁

这是一个适用于 RootHide 越狱环境的 Theos 插件，用于修复旧版 iOS 浏览器无法正常打开 GitHub 网页的问题。插件在网页开始加载时注入兼容脚本，并且只在 `github.com` 及其子域名生效。

补齐的网页接口包括：`AbortSignal.any`、`URL.canParse`、`URL.parse`、`Request.prototype.bytes`、`Promise.try`、`Promise.withResolvers`、`Object.groupBy`、`Map.groupBy`、`requestIdleCallback` 和 `cancelIdleCallback`。

## 浏览器支持范围

插件目标包含 Safari、Chrome、Firefox、Edge、Brave、DuckDuckGo、Opera、Orion、Arc Search、Vivaldi、Aloha、Onion Browser、Yandex、iCab Mobile 和 SnowHaze。需在 RootHide 的应用列表中为相应第三方浏览器启用插件注入。

插件只作用于指定应用中使用 `WKWebView` 的网页。未列出的浏览器、使用非 WebKit 引擎的浏览器、`SFSafariViewController` 以及不使用 `WKWebView` 的应用不会受到影响。添加浏览器时，请将其 Bundle ID 写入 `GitHubPolyfill.plist`，并在 RootHide 应用列表中启用注入。Safari 的 Bundle ID 为 `com.apple.mobilesafari`。

## 构建

GitHub Actions 会使用 RootHide Theos 构建 `.deb` 安装包。最低部署版本为 iOS 15.0。

## 来源

网页兼容接口参考用户提供的 GitHub 旧版 WebKit 兼容脚本，并针对 WebKit 网页起始注入方式重新实现。

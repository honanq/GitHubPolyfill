# GitHub WebKit Polyfill

A RootHide Theos tweak that restores Web APIs used by GitHub on older iOS WebKit browsers. The JavaScript is injected at `document-start` through `WKUserScript` and exits immediately unless the page is `github.com` or a subdomain.

Polyfills included: `AbortSignal.any`, `URL.canParse`, `URL.parse`, `Request.prototype.bytes`, `Promise.try`, `Promise.withResolvers`, `Object.groupBy`, `Map.groupBy`, `requestIdleCallback`, and `cancelIdleCallback`.

## Browser targets

The tweak filter includes Safari, Chrome, Firefox, Edge, Brave, DuckDuckGo, Opera, Orion, Arc Search, Vivaldi, Aloha, Onion Browser, Yandex, iCab Mobile, and SnowHaze bundle identifiers. It affects WebKit views created through `WKWebView` in those processes. RootHide requires third-party app tweak injection to be enabled per app in its App List; the filter alone does not turn it on.

iOS tweaks are loaded by process/bundle identifier. This is not a system-wide JavaScript engine patch: an unlisted browser, `SFSafariViewController`, a browser using a non-WebKit engine, or an app that does not create a `WKWebView` will not be covered. Add that app's actual bundle identifier to `GitHubPolyfill.plist` and enable it in RootHide's App List. Safari itself is explicitly included as `com.apple.mobilesafari`.

## Build

GitHub Actions builds a RootHide `.deb` and attaches it to a CI GitHub Release on pushes to `main` or `master`, or when manually dispatched. To build locally, use a RootHide Theos toolchain and run `sh build.sh roothide`.

Minimum deployment target: iOS 15.0. No device installation or runtime test is performed by CI.

## Source note

The included API set follows the supplied `GitHub 旧 WebKit 兼容补丁` userscript (namespace `local.apelin`); this repository reimplements its behavior for WebKit user-script injection.

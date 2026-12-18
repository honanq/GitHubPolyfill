//
//  Tweak.xm
//  DSHWebKitPolyfill
//
//  钩子清单（越上面命中越早，下面几个是互相兜底的）：
//    1. WKUserContentController  -init / -initWithCoder:    → 控制器一诞生就挂补丁
//    2. WKUserContentController  -addUserScript:            → App 自己加脚本时顺手补挂
//    3. WKUserContentController  -removeAllUserScripts       → 被清空后补挂
//    4. WKWebViewConfiguration   -init / -initWithCoder:    → 配置一诞生就挂补丁
//    5. WKWebViewConfiguration   -setUserContentController: → 换控制器时补挂
//    6. WKWebView                -initWithFrame:configuration: → 创建视图前挂补丁
//    7. WKWebView                -loadRequest: 等           → 万一前面都没命中，加载前最后一挂
//
//  只要其中任意一条命中，页面就会在 document-start 拿到 polyfill。
//  去重靠控制器上的关联对象标记，多条路径重复命中也不会重复注入。
//

#import "WKPFConfig.h"
#import "WKPFLoader.h"

#import <Foundation/Foundation.h>
#import <WebKit/WebKit.h>
#import <dlfcn.h>
#import <objc/runtime.h>

#pragma mark - 确保 WebKit 已加载

// Logos 的构造函数会在 dylib 载入时解析类名。如果这时 WebKit 还没被 dlopen，
// %hook 会静默失效。浏览器进程本来就链接了 WebKit，这里只是兜底，
// 优先级取 101 是为了排在任何默认优先级构造函数之前。
__attribute__((constructor(101)))
static void WKPFEnsureWebKitLoaded(void) {
    if (objc_getClass("WKWebView") != Nil) {
        return;
    }
    void *handle = dlopen("/System/Library/Frameworks/WebKit.framework/WebKit", RTLD_LAZY | RTLD_GLOBAL);
    if (handle == NULL) {
        WKPFLog("WebKit 无法加载，本进程跳过注入");
    }
}

#pragma mark - 1. WKUserContentController

%hook WKUserContentController

- (instancetype)init {
    id result = %orig;
    if (result != nil) {
        WKPFAttachToUserContentController(result);
    }
    return result;
}

- (instancetype)initWithCoder:(NSCoder *)coder {
    id result = %orig;
    if (result != nil) {
        WKPFAttachToUserContentController(result);
    }
    return result;
}

- (void)addUserScript:(WKUserScript *)userScript {
    %orig;
    // App（或别的 tweak）自己往里加脚本时，确保我们的补丁在列表里。
    // 内部有 __thread 重入保护，不会因为我们自己 addUserScript: 而死循环。
    WKPFAttachToUserContentController(self);
}

- (void)removeAllUserScripts {
    %orig;
    // 有些内嵌浏览器 SDK 会“先清空再塞自己的脚本”，清空会把我们那条也删掉，
    // 所以这里补挂一次。
    WKPFReattachToUserContentController(self);
}

%end

#pragma mark - 2. WKWebViewConfiguration

%hook WKWebViewConfiguration

- (instancetype)init {
    id result = %orig;
    if (result != nil) {
        WKPFAttachToUserContentController([result userContentController]);
    }
    return result;
}

- (instancetype)initWithCoder:(NSCoder *)coder {
    id result = %orig;
    if (result != nil) {
        WKPFAttachToUserContentController([result userContentController]);
    }
    return result;
}

- (void)setUserContentController:(WKUserContentController *)userContentController {
    // 先补挂到新的控制器上，再交还给 WebKit —— 顺序不能反，
    // WKWebView 创建时会带走这个控制器里当时已有的脚本。
    WKPFAttachToUserContentController(userContentController);
    %orig;
}

%end

#pragma mark - 3. WKWebView

%hook WKWebView

- (instancetype)initWithFrame:(CGRect)frame configuration:(WKWebViewConfiguration *)configuration {
    WKPFAttachToUserContentController([configuration userContentController]);
    return %orig;
}

- (instancetype)initWithCoder:(NSCoder *)coder {
    id result = %orig;
    if (result != nil) {
        WKPFAttachToWebView(result);
    }
    return result;
}

// 最后一道保险：无论视图是怎么来的，真正加载页面前再补一次。
- (WKNavigation *)loadRequest:(NSURLRequest *)request {
    WKPFAttachToWebView(self);
    return %orig;
}

- (WKNavigation *)loadHTMLString:(NSString *)string baseURL:(NSURL *)baseURL {
    WKPFAttachToWebView(self);
    return %orig;
}

- (WKNavigation *)loadFileURL:(NSURL *)URL allowingReadAccessToURL:(NSURL *)readAccessURL {
    WKPFAttachToWebView(self);
    return %orig;
}

- (WKNavigation *)loadData:(NSData *)data
                  MIMEType:(NSString *)MIMEType
     characterEncodingName:(NSString *)characterEncodingName
                   baseURL:(NSURL *)baseURL {
    WKPFAttachToWebView(self);
    return %orig;
}

%end

#pragma mark - 构造函数

%ctor {
    @autoreleasepool {
        NSBundle *bundle = [NSBundle mainBundle];
        NSString *bundleID = [bundle bundleIdentifier];
        NSString *processName = [[bundle bundlePath] lastPathComponent];
        WKPFLog("已注入 %{public}@（%{public}@）",
                bundleID != nil ? bundleID : @"(未知进程)",
                processName != nil ? processName : @"?");
        // 提前把源码拼好，避免首次开页面时同步读磁盘
        WKPFPreload();
    }
}

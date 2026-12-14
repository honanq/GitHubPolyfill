#import <Foundation/Foundation.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>
#import "../Sources/GitHubPolyfillScript.h"

static char GitHubPolyfillInjectedControllerKey;

static void githubpolyfill_installUserScript(WKWebViewConfiguration *configuration) {
    WKUserContentController *controller = configuration.userContentController;
    if (controller == nil || objc_getAssociatedObject(controller, &GitHubPolyfillInjectedControllerKey) != nil) {
        return;
    }

    WKUserScript *script = [[WKUserScript alloc] initWithSource:GitHubPolyfillJavaScript
                                                 injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                                              forMainFrameOnly:NO];
    [controller addUserScript:script];
    objc_setAssociatedObject(controller, &GitHubPolyfillInjectedControllerKey, @YES,
                             OBJC_ASSOCIATION_RETAIN_NONATOMIC);
}

%hook WKWebView

- (instancetype)initWithFrame:(CGRect)frame configuration:(WKWebViewConfiguration *)configuration {
    githubpolyfill_installUserScript(configuration);
    return %orig(frame, configuration);
}

%end

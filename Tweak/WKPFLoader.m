//
//  WKPFLoader.m
//  DSHWebKitPolyfill
//
//  原理：
//    iOS 上所有浏览器（Safari、Chrome、Edge、Firefox、Brave、Opera、夸克……）
//    以及 App 内嵌浏览器，最终都是 WKWebView。给某个 WKWebView 的
//    WKWebViewConfiguration.userContentController 加一条
//    injectTime = WKUserScriptInjectionTimeAtDocumentStart 的 WKUserScript，
//    WebKit 就会在**页面任何一个脚本执行之前**把这段 JS 注进页面主世界。
//
//    这条路径比用户脚本强在三点：
//      1. 不受页面 CSP 约束（script-src 里没有 'unsafe-inline' 也照样注入，
//         因为注入发生在 WebKit 内部，不经过 <script> 标签）；
//      2. 时间点更早 —— 网站自己的 feature-detect 读到的是补完之后的结果；
//      3. 一台设备一次性覆盖所有内核相同的浏览器、所有 iframe。
//

#import "WKPFConfig.h"
#import "WKPFLoader.h"
#import "WKPFJSPayload.h"

#import <Foundation/Foundation.h>
#import <WebKit/WebKit.h>
#import <dlfcn.h>
#import <objc/runtime.h>
#import <os/log.h>

NSString *const WKPFMarker = @"/*DSH-WKPF*/";

#pragma mark - 日志

os_log_t WKPFLogHandle(void) {
    static os_log_t handle = NULL;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        handle = os_log_create("com.dsh.webkitpolyfill", "inject");
    });
    return handle;
}

#pragma mark - 越狱根定位

/// 从本 dylib 的实际加载路径反推越狱根。
/// rootless 是 /var/jb/usr/lib/TweakInject/X.dylib（或 /var/jb/Library/MobileSubstrate/DynamicLibraries/X.dylib）
/// 隐根(roothide) 是 /private/var/containers/Bundle/Application/.jbroot-XXXX/usr/lib/TweakInject/X.dylib
/// 两种布局从 dylib 往上数四级都正好是越狱根，所以不需要依赖 libroot 的 jbroot()，
/// 也就不需要为了隐根额外链接任何私有库。
static NSString *WKPFJailbreakRoot(void) {
    static NSString *root = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        NSString *resolved = nil;
        Dl_info info;
        if (dladdr((const void *)&WKPFJailbreakRoot, &info) != 0 && info.dli_fname != NULL) {
            NSString *selfPath = [NSString stringWithUTF8String:info.dli_fname];
            if (selfPath.length > 0) {
                NSString *dir = selfPath;
                for (int i = 0; i < 4; i++) {
                    dir = [dir stringByDeletingLastPathComponent];
                }
                if (dir.length > 1) {
                    resolved = dir;
                }
            }
        }

        NSFileManager *fm = [NSFileManager defaultManager];
        if (resolved.length == 0 || ![fm fileExistsAtPath:resolved]) {
            // 兜底：rootless 的固定前缀，再不行就用根（有根越狱）
            NSArray<NSString *> *candidates = @[ @"/var/jb", @"" ];
            for (NSString *candidate in candidates) {
                NSString *probe = [candidate stringByAppendingPathComponent:@"Library/MobileSubstrate/DynamicLibraries"];
                if ([fm fileExistsAtPath:probe]) {
                    resolved = candidate;
                    break;
                }
            }
        }

        root = resolved.length > 0 ? [resolved copy] : @"";
        WKPFLog("越狱根 = %{public}@", root.length > 0 ? root : @"(根目录)");
    });
    return root;
}

#pragma mark - 额外脚本目录

static NSArray<NSString *> *WKPFExtraDirectories(void) {
    NSMutableArray<NSString *> *dirs = [NSMutableArray arrayWithCapacity:2];

    NSString *root = WKPFJailbreakRoot();
    if (root != nil) {
        NSString *dataDir = [[[root stringByAppendingPathComponent:@"Library"]
                              stringByAppendingPathComponent:@"Application Support"]
                             stringByAppendingPathComponent:@WKPF_DATA_DIR_NAME];
        [dirs addObject:[dataDir stringByAppendingPathComponent:@"extra"]];
    }

    // 备用位置：越狱环境下 /var/mobile 一般可读，方便用 Filza 直接丢脚本
    NSString *altDataDir = [@"/var/mobile/Library" stringByAppendingPathComponent:@WKPF_DATA_DIR_NAME];
    [dirs addObject:[altDataDir stringByAppendingPathComponent:@"extra"]];

    return dirs;
}

/// 读 extra/*.js，按文件名排序拼起来。每个文件单独包一层 IIFE + try/catch，
/// 任何一个文件出错都不会影响其它文件和主 polyfill。
static NSString *WKPFExtraScripts(void) {
    NSMutableString *out = [NSMutableString string];
    NSFileManager *fm = [NSFileManager defaultManager];

    for (NSString *dir in WKPFExtraDirectories()) {
        NSArray<NSString *> *entries = [fm contentsOfDirectoryAtPath:dir error:NULL];
        if (entries.count == 0) {
            continue;
        }
        NSArray<NSString *> *sorted = [entries sortedArrayUsingSelector:@selector(compare:)];
        NSUInteger loaded = 0;
        for (NSString *name in sorted) {
            if ([name hasPrefix:@"."]) {
                continue;
            }
            if (![[name.pathExtension lowercaseString] isEqualToString:@"js"]) {
                continue;
            }
            NSString *fullPath = [dir stringByAppendingPathComponent:name];
            NSString *text = [NSString stringWithContentsOfFile:fullPath
                                                       encoding:NSUTF8StringEncoding
                                                          error:NULL];
            if (text.length == 0) {
                WKPFLog("额外脚本读取失败：%{public}@", fullPath);
                continue;
            }
            [out appendString:@"\n/* extra: "];
            [out appendString:name];
            [out appendString:@" */\n;(function(){try{\n"];
            [out appendString:text];
            [out appendString:@"\n}catch(e){try{console.debug('[DSH-WKPF] extra "];
            [out appendString:name];
            [out appendString:@" 出错', e);}catch(_){}}})();\n"];
            loaded++;
        }
        if (loaded > 0) {
            WKPFLog("已加载 %lu 个额外脚本：%{public}@", (unsigned long)loaded, dir);
        }
    }

    return out;
}

#pragma mark - 注入源码

NSString *WKPFInjectionSource(void) {
    static NSString *source = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        NSMutableString *builder = [NSMutableString string];
        [builder appendString:WKPFMarker];
        [builder appendString:@"\n"];

#if WKPF_ENABLED
        NSString *core = [[NSString alloc] initWithBytes:WKPF_JS_PAYLOAD
                                                  length:WKPF_JS_PAYLOAD_LENGTH
                                                encoding:NSUTF8StringEncoding];
        if (core.length == 0) {
            WKPFLog("内嵌 polyfill 解码失败，注入内容只有额外脚本");
        } else {
            [builder appendString:core];
        }

        NSString *extra = WKPFExtraScripts();
        if (extra.length > 0) {
            [builder appendString:extra];
        }
        WKPFLog("注入源码就绪：%lu 字符", (unsigned long)builder.length);
#else
        [builder appendString:@"/* WKPF_ENABLED = 0，补丁未启用 */\n"];
#endif

        source = [builder copy];
    });
    return source;
}

void WKPFPreload(void) {
    (void)WKPFInjectionSource();
}

#pragma mark - 挂载

// “这个控制器已经挂过”的标记。
// 用关联对象而不是去扫 userScripts —— WKUserScript 的 source 在公开头文件里
// 没有暴露，扫不了，硬取会编译不过。
static const void *WKPFAttachedKey = &WKPFAttachedKey;

static BOOL WKPFIsAttached(id controller) {
    return objc_getAssociatedObject(controller, WKPFAttachedKey) != nil;
}

void WKPFReattachToUserContentController(id _Nullable controller) {
    if (controller == nil) {
        return;
    }
    objc_setAssociatedObject(controller, WKPFAttachedKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    WKPFAttachToUserContentController(controller);
}

void WKPFAttachToUserContentController(id _Nullable controller) {
    if (controller == nil) {
        return;
    }

    Class controllerClass = objc_getClass("WKUserContentController");
    if (controllerClass == Nil || ![controller isKindOfClass:controllerClass]) {
        return;
    }

    // 防止 addUserScript: 的钩子把我们自己再带进来一次
    static __thread BOOL attaching = NO;
    if (attaching) {
        return;
    }

    if (WKPFIsAttached(controller)) {
        return;
    }

    Class scriptClass = objc_getClass("WKUserScript");
    if (scriptClass == Nil) {
        WKPFLog("WKUserScript 类不存在，本进程无法注入");
        return;
    }

    NSString *source = WKPFInjectionSource();
    if (source.length == 0) {
        return;
    }

    WKUserScript *script = [[scriptClass alloc] initWithSource:source
                                                  injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                                               forMainFrameOnly:(WKPF_ALL_FRAMES ? NO : YES)];
    if (script == nil) {
        WKPFLog("WKUserScript 构造失败");
        return;
    }

    attaching = YES;
    // 先打标记再 addUserScript:，递归进来的钩子看到标记就直接返回
    objc_setAssociatedObject(controller, WKPFAttachedKey, @YES, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    @try {
        [controller addUserScript:script];
        WKPFLog("已挂载补丁到 WKUserContentController %p（%lu 字符，%{public}@）",
                (__bridge void *)controller, (unsigned long)source.length,
                WKPF_ALL_FRAMES ? @"含 iframe" : @"仅主框架");
    } @catch (NSException *exception) {
        objc_setAssociatedObject(controller, WKPFAttachedKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        WKPFLog("挂载异常：%{public}@", exception.reason);
    } @finally {
        attaching = NO;
    }
}

void WKPFAttachToWebView(id _Nullable webView) {
    if (webView == nil) {
        return;
    }
    id configuration = nil;
    @try {
        configuration = [webView configuration];
    } @catch (NSException *exception) {
        (void)exception;
        return;
    }
    if (configuration == nil) {
        return;
    }
    id controller = nil;
    @try {
        controller = [configuration userContentController];
    } @catch (NSException *exception) {
        (void)exception;
        return;
    }
    WKPFAttachToUserContentController(controller);
}

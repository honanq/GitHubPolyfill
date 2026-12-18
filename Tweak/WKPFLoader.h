//
//  WKPFLoader.h
//  DSHWebKitPolyfill
//
//  对外接口：日志宏 + 拿到注入源码 + 往控制器/WebView 挂补丁。
//
//  注意：这里刻意不用 NS_ASSUME_NONNULL —— 头文件和 .m 里的签名保持
//  完全一致（可空的地方都显式写 _Nullable），避免 -Wnullability 在
//  Theos 的 -Werror 下变成编译错误。
//

#ifndef WKPF_LOADER_H
#define WKPF_LOADER_H

#import "WKPFConfig.h"

#import <Foundation/Foundation.h>
#import <os/log.h>

/// 日志句柄（os_log，subsystem = com.dsh.webkitpolyfill）
FOUNDATION_EXPORT os_log_t WKPFLogHandle(void);

#if WKPF_LOG
/// 用法和 os_log 一样：WKPFLog("挂了 %{public}@", obj);
/// 注意：格式串会被拼在 "[DSH-WKPF] " 后面，对象必须带 %{public} 修饰，
/// 否则 Release 包里对象内容会被隐去。
#define WKPFLog(fmt, ...) \
    os_log_with_type(WKPFLogHandle(), OS_LOG_TYPE_DEFAULT, "[DSH-WKPF] " fmt, ##__VA_ARGS__)
#else
#define WKPFLog(fmt, ...) \
    do { } while (0)
#endif

/// 注入源码的固定标记。注入源码以它开头，方便在 Web Inspector 里认出来。
FOUNDATION_EXPORT NSString *const WKPFMarker;

/// 拼好的注入源码（内嵌 polyfill + extra/*.js）。进程内只拼一次，以 WKPFMarker 开头。
NSString *WKPFInjectionSource(void);

/// 预热：在进程启动早期把源码拼好，避免第一次开网页时同步读磁盘。
void WKPFPreload(void);

/// 往一个 WKUserContentController 挂补丁（幂等；非该类型或已挂过则直接返回）。
void WKPFAttachToUserContentController(id _Nullable controller);

/// 忘掉“已挂过”的标记再挂一次。
/// 给 -removeAllUserScripts 用：有些内嵌浏览器 SDK 会先清空脚本再塞自己的，
/// 清空之后我们那一条也没了，必须重新挂。
void WKPFReattachToUserContentController(id _Nullable controller);

/// 从一个 WKWebView 反查它的配置和控制器再挂（幂等）。
void WKPFAttachToWebView(id _Nullable webView);

#endif /* WKPF_LOADER_H */

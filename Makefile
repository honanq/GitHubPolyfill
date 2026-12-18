# DSHWebKitPolyfill —— 隐根(roothide) Theos 插件
#
# 编译：
#   export THEOS=/path/to/theos
#   make package FINALPACKAGE=1        # 出 deb
#   make package install               # 直接装到手机（需 ssh 配置）
#
# 换环境只改下面 THEOS_PACKAGE_SCHEME 这一行：
#   roothide  → 隐根（roothide bootstrap / Dopamine-roothide）
#   rootless  → 无根（Dopamine / palera1n rootless，装到 /var/jb）
#   删掉整行  → 有根（iOS 15 以后基本用不到）

export TARGET := iphone:clang:latest:15.0
export ARCHS := arm64 arm64e

export THEOS_PACKAGE_SCHEME := roothide

TWEAK_NAME := DSHWebKitPolyfill

DSHWebKitPolyfill_FILES := Tweak/Tweak.xm Tweak/WKPFLoader.m
DSHWebKitPolyfill_CFLAGS := -fobjc-arc -Wall -Wno-unused-function
# WebKit 用弱链接：万一某个进程没加载 WebKit，也不会因为符号缺失起不来
DSHWebKitPolyfill_LDFLAGS := -Wl,-weak_framework,WebKit
DSHWebKitPolyfill_INSTALL_PATH := /Library/MobileSubstrate/DynamicLibraries

# 装完自动重启这两个进程，让 Safari 立刻用上新插件
INSTALL_TARGET_PROCESSES := MobileSafari SafariViewService

include $(THEOS)/makefiles/common.mk
include $(THEOS_MAKE_PATH)/tweak.mk

# 构建前把 Resources/polyfill.js 编进 Tweak/WKPFJSPayload.h。
# 脚本自带“已是最新就跳过”判断，失败也不会中断构建（会保留仓库里的版本）。
before-all::
	@sh "$(THEOS_PROJECT_DIR)/scripts/gen_header.sh" || true

# 想手动改 JS 后强制重算：make clean && make package
# 只改 Resources/polyfill.js 直接 make 也会自动重算（靠文件时间戳）。

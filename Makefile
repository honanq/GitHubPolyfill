DEBUG = 0
FINALPACKAGE = 1

ARCHS = arm64 arm64e

include GitHubPolyfillBuild.mk
include $(THEOS)/makefiles/common.mk

TWEAK_NAME = GitHubPolyfill
GitHubPolyfill_FILES = $(wildcard Hooks/*.xm)
GitHubPolyfill_CFLAGS = -fobjc-arc -I./Headers -I./Sources
GitHubPolyfill_FRAMEWORKS = Foundation WebKit
GitHubPolyfill_LIBRARIES = substrate

include $(THEOS_MAKE_PATH)/tweak.mk

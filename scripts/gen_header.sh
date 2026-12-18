#!/bin/sh
# gen_header.sh —— 把 Resources/polyfill.js 编进 Tweak/WKPFJSPayload.h
#
# 由 Makefile 的 before-all 调用，也可以手动跑：
#   sh scripts/gen_header.sh
#
# 有 node 就用 node（scripts/gen_header.js，最稳），没有就退回纯 awk
# （scripts/js2c.awk + POSIX sh，不依赖 xxd / python）。
# 已经是最新就什么都不做，所以平时 make 不会跑这两个生成器。

set -eu

DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(dirname -- "$DIR")
SRC="$ROOT/Resources/polyfill.js"
OUT="$ROOT/Tweak/WKPFJSPayload.h"

if [ ! -f "$SRC" ]; then
    echo "gen_header: 找不到 $SRC" >&2
    exit 1
fi

# 头文件比 JS 新 → 不用重算
if [ -f "$OUT" ] && [ "$OUT" -nt "$SRC" ]; then
    exit 0
fi

run_node() {
    command -v node >/dev/null 2>&1 || return 1
    node "$DIR/gen_header.js"
}

run_awk() {
    TMP="$OUT.tmp.$$"
    if ! LC_ALL=C awk -f "$DIR/js2c.awk" "$SRC" > "$TMP" 2>/dev/null; then
        rm -f "$TMP"
        return 1
    fi
    # 完整性校验：必须有长度宏，且长度与 JS 文件字节数一致
    if ! grep -q "WKPF_JS_PAYLOAD_LENGTH" "$TMP"; then
        rm -f "$TMP"
        return 1
    fi
    SRC_SIZE=$(wc -c < "$SRC" | tr -d ' ')
    if ! grep -q "WKPF_JS_PAYLOAD_LENGTH $SRC_SIZE\$" "$TMP"; then
        rm -f "$TMP"
        return 1
    fi
    mv "$TMP" "$OUT"
    echo "gen_header: 已用 awk 生成 Tweak/WKPFJSPayload.h（$SRC_SIZE 字节源码）"
}

if run_node; then
    exit 0
fi

if run_awk; then
    exit 0
fi

echo "gen_header: 生成失败（node 与 awk 都不可用），继续使用仓库里已生成的 WKPFJSPayload.h" >&2
exit 0

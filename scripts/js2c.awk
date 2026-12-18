# js2c.awk —— 把 JS 源文件转成 C 字节数组头文件
#
# 用法：
#   LC_ALL=C awk -f scripts/js2c.awk Resources/polyfill.js > Tweak/WKPFJSPayload.h
#
# 为什么不用 xxd -i / python / node：macOS 上 xxd 不一定装，python 版本还可能是 3，
# awk 是 POSIX 必备，LC_ALL=C 保证按字节处理（中文注释也不会被截断）。
#
# 生成的东西长这样：
#   static const unsigned char WKPF_JS_PAYLOAD[] = {
#       47,42,68,83,72,45,87,75,80,70,42,47,10, ...
#   };
#   #define WKPF_JS_PAYLOAD_LENGTH 12345

BEGIN {
    for (i = 1; i < 256; i++) {
        ORD[sprintf("%c", i)] = i;
    }
    count = 0;
    col = 0;
    printf "// @generated —— 由 scripts/gen_header.sh 从 Resources/polyfill.js 生成，请勿手改\n"
    printf "// 改了 Resources/polyfill.js 之后重新 make，这个文件会自动重算。\n\n"
    printf "#ifndef WKPF_JS_PAYLOAD_H\n"
    printf "#define WKPF_JS_PAYLOAD_H\n\n"
    printf "// UTF-8 原始字节，运行期用 initWithBytes:length:encoding: 还原成 NSString\n"
    printf "static const unsigned char WKPF_JS_PAYLOAD[] __attribute__((unused)) = {"
}

{
    line = $0;
    n = length(line);
    for (i = 1; i <= n; i++) {
        emit(ORD[substr(line, i, 1)]);
    }
    emit(10);
}

END {
    printf "\n};\n\n"
    printf "#define WKPF_JS_PAYLOAD_LENGTH %d\n\n", count
    printf "#endif /* WKPF_JS_PAYLOAD_H */\n"
}

function emit(v,   pad) {
    if (v == "") {
        v = 0;
    }
    if (col == 0) {
        printf "\n    ";
    }
    pad = (v < 10) ? "  " : ((v < 100) ? " " : "");
    printf "%s%d,", pad, v;
    col++;
    count++;
    if (col == 16) {
        col = 0;
    }
}

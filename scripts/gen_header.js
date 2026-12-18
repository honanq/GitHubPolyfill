#!/usr/bin/env node
// gen_header.js —— 把 Resources/polyfill.js 编进 Tweak/WKPFJSPayload.h
//
// 由 scripts/gen_header.sh 优先调用（有 node 就用它，没有才退回 awk）。
// 也可以手动跑： node scripts/gen_header.js
//
// 生成的是 UTF-8 原始字节数组，运行期由 WKPFLoader 用
// initWithBytes:length:encoding: 还原成 NSString —— 这样中文注释、
// 任何引号/反斜杠都不会有转义踩坑的问题。

'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const srcPath = path.join(root, 'Resources', 'polyfill.js');
const outPath = path.join(root, 'Tweak', 'WKPFJSPayload.h');

if (!fs.existsSync(srcPath)) {
  console.error('gen_header: 找不到 ' + srcPath);
  process.exit(1);
}

const bytes = fs.readFileSync(srcPath);
const out = [];

out.push('// @generated —— 由 scripts/gen_header.js 从 Resources/polyfill.js 生成，请勿手改。');
out.push('// 改了 Resources/polyfill.js 之后重新 make，这个文件会自动重算。');
out.push('');
out.push('#ifndef WKPF_JS_PAYLOAD_H');
out.push('#define WKPF_JS_PAYLOAD_H');
out.push('');
out.push('// UTF-8 原始字节，运行期用 initWithBytes:length:encoding: 还原成 NSString');
out.push('static const unsigned char WKPF_JS_PAYLOAD[] __attribute__((unused)) = {');

const COLS = 16;
for (let i = 0; i < bytes.length; i += COLS) {
  const row = [];
  for (let j = i; j < Math.min(i + COLS, bytes.length); j++) {
    row.push(String(bytes[j]).padStart(3, ' '));
  }
  out.push('    ' + row.join(',') + ',');
}

out.push('};');
out.push('');
out.push('#define WKPF_JS_PAYLOAD_LENGTH ' + bytes.length);
out.push('');
out.push('#endif /* WKPF_JS_PAYLOAD_H */');
out.push('');

fs.writeFileSync(outPath, out.join('\n'), 'utf8');
console.log('gen_header: 已生成 Tweak/WKPFJSPayload.h（' + bytes.length + ' 字节源码 → ' +
  Buffer.byteLength(out.join('\n')) + ' 字节头文件）');

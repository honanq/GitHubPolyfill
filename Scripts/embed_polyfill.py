#!/usr/bin/env python3
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
source = (root / "Resources" / "GitHubPolyfill.js").read_text(encoding="utf-8")
lines = source.splitlines(keepends=True)
header = "#pragma once\n\nstatic NSString * const GitHubPolyfillJavaScript =\n"
header += "\n".join("    @" + json.dumps(line, ensure_ascii=True) for line in lines)
header += ";\n"
(root / "Sources" / "GitHubPolyfillScript.h").write_text(header, encoding="ascii")

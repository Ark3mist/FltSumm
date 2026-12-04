#!/usr/bin/env python3
"""
FltSumm colour guardrail (flight-deck colour discipline).

Fails (exit 1) if a raw colour literal (#hex, rgb(), rgba(), hsl(), hsla()) appears
outside the semantic token block in styles.css, or as an inline style colour in
app.js / index.html. Components must use var(--color-*) tokens.

Exempt by design:
  * the token block at the top of styles.css (up to "Typography & Base Reset")
  * the header UTC clock (.utc-clock*, .flip-*, .flap-*)  - fixed palette by request
  * the Flight Reference card (.pa-card, .pa-*, .flap-cell) - fixed palette by request
  * the @media print sheet (paper output) and renderPrintSheet() in app.js
  * box-shadow / text-shadow lines (elevation, not semantic colour)

Usage:  python3 tools/check_colors.py
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COLOR_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)")
EXEMPT_SELECTOR = re.compile(r"utc-clock|flip-|flap-|\.pa-card|\.pa-|flap-cell")


def check_css(path):
    problems = []
    lines = path.read_text(encoding="utf-8").split("\n")
    try:
        tokens_end = next(i for i, l in enumerate(lines) if "Typography & Base Reset" in l)
    except StopIteration:
        tokens_end = 0
    selector = ""
    depth = 0
    in_print = False
    print_depth = 0
    for i, line in enumerate(lines):
        stripped = line.strip()
        if "@media print" in stripped:
            in_print = True
            print_depth = depth
        if "{" in stripped and not stripped.startswith("@"):
            selector = stripped
        depth += line.count("{") - line.count("}")
        if in_print and depth <= print_depth and "}" in stripped:
            in_print = False
        if i < tokens_end or in_print:
            continue
        if stripped.startswith("/*") or stripped.startswith("*"):
            continue
        if "shadow" in stripped:
            continue
        if EXEMPT_SELECTOR.search(selector):
            continue
        for m in COLOR_RE.findall(line):
            problems.append(f"{path.name}:{i + 1}: raw colour {m} in '{selector[:60]}' - use a var(--color-*) token")
    return problems


def check_markup(path):
    problems = []
    text = path.read_text(encoding="utf-8")
    skip = []
    if path.name == "app.js":
        start = text.find("function renderPrintSheet(")
        end = text.find("function triggerPrintFallback(")
        if start != -1 and end != -1:
            skip.append((start, end))
    for m in re.finditer(r"(?:color|background(?:-color)?)\s*:\s*(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\))", text):
        if any(a <= m.start() < b for a, b in skip):
            continue
        line_no = text.count("\n", 0, m.start()) + 1
        problems.append(f"{path.name}:{line_no}: inline colour {m.group(1)} - use a var(--color-*) token")
    return problems


def main():
    problems = check_css(ROOT / "styles.css")
    for name in ("app.js", "index.html"):
        problems += check_markup(ROOT / name)
    if problems:
        print("Colour guardrail FAILED:")
        print("\n".join(problems))
        return 1
    print("Colour guardrail OK: no raw colours outside tokens / exempt zones.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

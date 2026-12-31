#!/usr/bin/env python3
"""The engraved band is drawn once, under the page's top bar. theme.css gives it to every <header>, as wide as the screen;
the open conversation in Messages had a <header> of its own, so the band ran across the page over the room list
(2026-12-31, reported by the operator as "broken")."""
import glob, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _harness

T = _harness.Report()
read = lambda p: open(p, encoding="utf8").read()
pages = [p for d in ("static", "website") for p in sorted(glob.glob(os.path.join(_harness.ROOT, d, "*.html"))) if "theme.css" in read(p)]
T.check("the pages that wear the shared look are found", len(pages) > 30, len(pages))
for p in pages:
    html = re.sub(r"<!--.*?-->", "", read(p), flags=re.S)
    n = len(re.findall(r"<header\b", html))
    T.check(f"{os.path.basename(p)} has at most one <header>", n <= 1, n)
wallet = re.sub(r"<!--.*?-->", "", read(os.path.join(_harness.ROOT, "static", "interface.html")), flags=re.S)
T.check("the wallet's one header is its top bar", re.findall(r"<header\b[^>]*>", wallet) == ['<header class="app">'])
T.check("an open conversation still has its bar", bool(re.search(r'<div class="msg-head hidden" id="msgHead">', wallet)))
for p in sorted(glob.glob(os.path.join(_harness.ROOT, "static", "*.js"))):
    if os.path.basename(p) != "i18n.js":
        made = re.search(r"""createElement\(\s*["'`]header|["'`]<header\b""", read(p))
        T.check(f"{os.path.basename(p)} builds no second one", not made, made and made.group(0))
T.done()

#!/usr/bin/env python3
"""The engraved band under a header runs to both screen edges on every page, and no menu keeps links out of sight without
saying so. 2026-12-23, the operator's phone: the band ended at the column ("that ledge has a gap on sides"), and the
website's section menu scrolled sideways with nothing to show it ("the menu is scrolly and that's not very obvious")."""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _harness

T = _harness.Report()
css = re.sub(r"/\*.*?\*/", "", open(os.path.join(_harness.ROOT, "static", "theme.css"), encoding="utf8").read(), flags=re.S)
rule = lambda sel: " ".join(m.group(1) for m in re.finditer(r"(?:^|\}|\{)\s*" + re.escape(sel) + r"\s*\{([^}]*)\}", css))

band = rule("header::after")
T.check("the band is as wide as the screen and starts at its edge", "calc(50% - 50vw)" in band and "100vw" in band, band)
T.check("which never makes a page scroll sideways, nor unsticks a sticky header", "overflow-x: clip" in rule("body"), rule("body"))
links = rule(".site header .links")
T.check("the website's section links wrap: every one is in sight", "wrap" in links and "overflow" not in links, links)
scrollers = [s.strip() for s in re.findall(r"([^{}]+)\{[^}]*overflow-x: auto[^}]*scrollbar-width: none", css)]
faded = re.search(r"@supports \(animation-timeline[^{]*\)\s*\{\s*([^{]+)\{[^}]*mask", css)
T.check("a strip that scrolls without a scrollbar fades at the end that has more",
        bool(faded) and all(s in faded.group(1) for s in scrollers), scrollers)
T.check("the DEX's sections and figures and the inbox filters are such strips too",
        bool(faded) and all(x in faded.group(1) for x in ("#dexNav", ".mkt-figs", ".msg-filters")))
T.done()

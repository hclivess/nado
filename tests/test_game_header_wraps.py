"""A page's header fits a phone: one row, nothing past the screen edge (static/theme.css).

WHY (measured 2026-09-29, the post-reroll page walk at 412 px): every game puts a language picker and the wallet button
into one <header> beside the logo and title; eight pages were 7-66 px wider than the screen and scrolled sideways, worse
at 360. Since 2026-12-23 the phone header is ONE row: mark, title, wallet, language. Pins the rules that keep it there:
the title may shrink and break, the links leave the row (and stay reachable), the picker is a fixed small square.

Run: python3 tests/test_game_header_wraps.py
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness

T = _harness.Report()
read = lambda rel: open(os.path.join(ROOT, rel), encoding="utf-8").read()
css = re.sub(r"/\*.*?\*/", "", read("static/theme.css"), flags=re.S)
at = css.index("header a.hub")
phone = css[css.rindex("@media", 0, at):css.index("@media", at)]
T.check("the rules are the phone's", "max-width: 720px" in phone.split("{")[0], phone[:60])
T.check("the title may shrink below its natural width (it breaks onto a second line)", re.search(r"header h1 \{[^}]*min-width: 0", phone))
T.check("the All apps and API links leave the row", re.search(r"header a\.hub, header a\.apihub \{ display: none", phone))
T.check("...and stay reachable: Apps in the strip above every page, API · MCP in the footer",
        '"sitebar.apps"' in read("static/i18n/runtime.js.tmpl") and re.search(r"foot\.append\(", read("static/nadodapp.js")))
T.check("the language picker is a fixed square that cannot push the row", re.search(r"\.langsel[^{]*\{[^}]*flex: none; width: 34px", phone))
T.done()

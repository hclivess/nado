"""Every page — website, wallet, apps, forum — wears the one look of static/theme.css, and none keeps a copy of it.

The operator, 2026-12-23: "overhaul the website look and all the apps look and sdk", "make sure it is all uniform
please". Before that day each of 38 pages pasted its own palette, cards, buttons and header, so a change reached the
pages someone remembered. Pinned here:

  1. every page links theme.css exactly once, before any style of its own (a second link at the end of <head>, which
     the SDK used to add, undid the page's own rules);
  2. no page sets a palette colour or restyles a shared part, except the few declared below with the reason;
  3. a page's mark is a drawing in the theme's colour, never an emoji (each system draws those differently);
  4. the SDK and the i18n runtime inject no stylesheet text;
  5. what theme.css points at (typeface, line-work) exists, and the forum serves the same files.

Run: python3 tests/test_every_page_wears_the_one_shared_look.py
"""
import glob, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
import _harness

T = _harness.Report()
read = lambda rel: open(os.path.join(ROOT, rel), encoding="utf-8").read()
PAGES = sorted(os.path.relpath(p, ROOT) for d in ("static", "website", "forum/static") for p in glob.glob(os.path.join(ROOT, d, "*.html")))

SHARED = {"body", "header", "header h1", ".wrap", ".card", ".hub", ".sub", "footer", "h2", "h3", "button", ".btn", "input",
          "select", ".pill", ".row", ".kv", ".hint"}
PALETTE = re.compile(r"--(bg|bg-elev|bg-elev2|elev|elev2|border|txt|txt-dim|txt-faint|dim|faint|accent|accent-2|accent2|accent-rgb|gold)\s*:")
OWN = {   # page -> {shared part it adjusts: why}
    "static/autogame.html": {"header h1": "a fourth control (sound) shares the phone's one header row", "header": "same row, tighter gap"},
    "static/dex.html": {"header": "its views are a second row on a phone", ".wrap": "a trading screen is wider than a reading column",
                        ".sub": "no room for the lead line on a phone"},
    # its body never scrolls: without that a sideways drag on a panel left the game (2026-12-23)
    "static/land.html": {"header": "floats over a full-screen world", "body": "a full-screen world never scrolls or bounces"},
}


def own_rules(html):
    css = re.sub(r"/\*.*?\*/", "", "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", html, re.S)), flags=re.S)
    for sel, body in re.findall(r"([^{}@]+)\{([^{}]*)\}", css):
        for part in re.split(r",(?![^(]*\))", sel):
            yield part.strip(), body


# the floor only proves the search found pages; it leaves room for a page to be retired (Stormhold, 2026-12-27)
T.check("there are pages of all three kinds to look at", len(PAGES) > 20 and {p.split("/")[0] for p in PAGES} == {"static", "website", "forum"})
links = {p: [m.start() for m in re.finditer(r'<link[^>]*href="[^"]*/theme\.css[^"]*"', read(p))] for p in PAGES}
T.check("1. every page links theme.css exactly once", all(len(v) == 1 for v in links.values()), {p: len(v) for p, v in links.items() if len(v) != 1})
late = [p for p in PAGES if links[p] and "<style" in read(p) and read(p).index("<style") < links[p][0]]
T.check("1. ...before any style of its own", not late, late)
sdk = read("static/nadodapp.js")
T.check("1. the SDK adds the link only to a page that has none", re.search(r"querySelector\([^\n]*theme\.css[^\n]*\)", sdk) is not None)

palette = [(p, sel) for p in PAGES for sel, body in own_rules(read(p)) if PALETTE.search(body)]
T.check("2. no page sets a palette colour", not palette, palette)
restyled = {p: sorted({sel for sel, _ in own_rules(read(p)) if sel in SHARED}) for p in PAGES}
surprise = {p: [s for s in v if s not in OWN.get(p, {})] for p, v in restyled.items()}
T.check("2. no page restyles a shared part it has not declared here", not any(surprise.values()), {p: v for p, v in surprise.items() if v})
stale = {p: [s for s in v if s not in restyled[p]] for p, v in OWN.items()}
T.check("2. ...and every declared exception is still in use", not any(stale.values()), stale)

# The device's own typeface inside a rule is a word set in another face than the page around it (the DEX's "Launch a coin"
# title, until 2026-12-23). Text drawn inside an SVG picture keeps its own; the shared sheet names the fallback once.
other = {p: re.findall(r"font(?:-family)?:[^;}\"]*system-ui[^;}\"]*", re.sub(r"<svg.*?</svg>", "", read(p), flags=re.S)) for p in PAGES}
T.check("2. no page sets words in the device's typeface beside the shared one", not any(other.values()), {p: v for p, v in other.items() if v})

marks = {p: re.search(r'<(span|div) class="logo"[^>]*>(.*?)</\1>', read(p), re.S) for p in PAGES}
text = {p: m.group(2)[:20] for p, m in marks.items() if m and re.sub(r"<svg.*?</svg>|<img[^>]*>|\s", "", m.group(2), flags=re.S)}
T.check("3. a page's mark is a drawing, never an emoji", not text, text)

for f in ("static/nadodapp.js", "static/i18n/runtime.js.tmpl"):
    T.check(f"4. {f} injects no stylesheet text", not re.search(r'createElement\(\s*["\']style["\']', read(f)))

theme = read("static/theme.css")
files = {u.rsplit("/", 1)[-1] for u in re.findall(r'url\(\s*"?([^")]+)', theme) if not u.startswith("data:")}
T.check("5. the typeface and the line-work it names exist", files and all(os.path.isfile(os.path.join(ROOT, "static", f)) for f in files), files)
served = re.search(r"SHARED_LOOK = \(([^)]*)\)", read("forum/server.py")).group(1)
T.check("5. the forum serves every one of them, and theme.css", all(f'"{f}"' in served for f in files | {"theme.css"}), (files, served))
T.done()

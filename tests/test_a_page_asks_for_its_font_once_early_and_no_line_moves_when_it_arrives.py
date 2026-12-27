"""A PAGE ASKS FOR ITS TYPEFACE ONCE, EARLY, AND NO LINE MOVES WHEN IT ARRIVES.

2026-12-23, "are fonts well handled on the site?": the text showed at once in a system font and then switched, because the
browser met the font only inside the stylesheet; the file was served as application/octet-stream and re-fetched every four
hours. Pinned, on the bytes the node serves:
  1. every page wearing theme.css preloads the latin file, and names EXACTLY the URL the served stylesheet names (two URLs
     would download it twice), stamped with the file's content;
  2. the stamp is what cache_control calls immutable, and a changed font changes the stylesheet's own URL;
  3. the stand-in face carries Commissioner's measured width and line height;
  4. both servers answer a font as font/woff2, and the node answers a stamped stylesheet as text/css.
Run: python3 tests/test_a_page_asks_for_its_font_once_early_and_no_line_moves_when_it_arrives.py
"""
import _harness
HOME = _harness.isolate("nado-test-font-")
import glob
import os
import re
import shutil
from ops.static_versions import StaticVersions, cache_control

T = _harness.Report()
STATIC = os.path.join(_harness.ROOT, "static")
sv = StaticVersions(STATIC)
served = lambda name: sv.get(os.path.join(STATIC, name))[0].decode()
css = served("theme.css")
urls = re.findall(r'url\("(?!data:)([^"]+)"\)', css)
latin = next(u for u in urls if u.startswith("commissioner-latin.woff2"))
T.check("every file the stylesheet names is stamped", all("?v=" in u for u in urls), urls)
name, ver = latin.split("?v=")
T.check("the font's stamped URL may be kept for a year", "immutable" in cache_control(ver, sv.version(os.path.join(STATIC, name))))
pages = [os.path.basename(p) for p in glob.glob(STATIC + "/*.html") if '"/static/theme.css"' in open(p).read()]
off = [p for p in pages if served(p).count(f'<link rel="preload" href="/static/{latin}" as="font" type="font/woff2" crossorigin') != 1
       or served(p).index('as="font"') > served(p).index("/static/theme.css")]
# the floor only proves the search found pages; it leaves room for a page to be retired (Stormhold, 2026-12-27)
T.check(f"all {len(pages)} pages preload that very URL before the stylesheet", len(pages) > 20 and not off, off)

d = os.path.join(HOME, "s")
os.makedirs(d)
for f in ("theme.css", "rosette.svg", "flags.woff2", "commissioner-latin.woff2", "commissioner-cyrillic.woff2"):
    shutil.copy(os.path.join(STATIC, f), d)
v2 = StaticVersions(d)
v2.ttl = 0
before = v2.version(os.path.join(d, "theme.css"))
with open(os.path.join(d, "commissioner-latin.woff2"), "ab") as f:
    f.write(b"x")
T.check("a changed font gives the stylesheet a new URL", v2.version(os.path.join(d, "theme.css")) != before)

wait = re.search(r'@font-face \{ font-family: "Commissioner Wait";[^}]*\}', css).group(0)
pct = lambda k: float(re.search(k + r": ([\d.]+)%", wait).group(1))
T.check("the stand-in is a system font, with no download", "local(" in wait and "url(" not in wait)
T.check("it stands right behind the real one", '--sans: Commissioner, "Commissioner Wait",' in css)
w = pct("size-adjust") / 100
T.check("its line is Commissioner's line (2034 up, 412 down of 2000)",
        abs(pct("ascent-override") * w - 101.7) < 0.3 and abs(pct("descent-override") * w - 20.6) < 0.3 and pct("line-gap-override") == 0, wait)
node, forum = (open(os.path.join(_harness.ROOT, f)).read() for f in ("nado.py", "forum/server.py"))
handler = node[node.index("async def static_handler"):node.index("GET /protocol.js and")]
look = forum[forum.index("async def shared_look"):forum.index("def _stamped_index")]
T.check("both servers name a font a font", '"font/woff2"' in handler and '"font/woff2"' in look)
T.check("the node names a stylesheet a stylesheet", '"text/css" if full.endswith(".css")' in handler)
T.done()

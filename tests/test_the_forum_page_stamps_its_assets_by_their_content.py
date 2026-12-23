"""The forum page stamps its assets by their content (2026-12-15: forum/static/index.html carried a hand-kept ?v=9 that
never changed, Cloudflare keeps /static for 4 hours, and the live forum served the new app.js beside the OLD stylesheet —
an agent's draft lost its line breaks). Pinned, on a copy of forum/static:
  1. index.html carries no literal ?v= (the server stamps; a hand-kept stamp is how it went stale);
  2. GET / stamps every /static asset with a hash of its content, and is itself not cached;
  3. changing one file changes its stamp — and only its stamp.
Run: python3 tests/test_the_forum_page_stamps_its_assets_by_their_content.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-forum-stamp-")
os.environ["FORUM_DB"] = os.path.join(os.environ["HOME"], "forum.db")
os.environ["FORUM_SECRET_FILE"] = os.path.join(os.environ["HOME"], "forum.secret")
import sys, re, shutil, asyncio, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "forum"))
import server as F

fails = 0
def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  {detail}"))
    fails += 0 if ok else 1

src = open(os.path.join(ROOT, "forum", "static", "index.html")).read()
check("index.html carries no literal ?v= (the server stamps)", "?v=" not in src)

here = os.path.join(os.environ["HOME"], "forum"); shutil.copytree(os.path.join(ROOT, "forum", "static"), os.path.join(here, "static"))
F.HERE = here
def page():
    r = asyncio.run(F.index(None))
    return r.text, r.headers.get("Cache-Control")
html, cc = page()
stamps = dict(re.findall(r'/static/([\w.-]+)\?v=([0-9a-f]{10})"', html))
check("GET / stamps every asset it names: the shared look, its own stylesheet, the script, the logo", set(stamps) == {"theme.css", "style.css", "app.js", "logo.svg"}, stamps)
check("...and the page itself is not cached", cc == "no-cache", cc)
# the forum had no tab icon (2026-12-21): the page names the logo as its icon (stamped), and /favicon.ico leads to it
check("the page declares a tab icon: the stamped logo", re.search(r'<link rel="icon" type="image/svg\+xml" href="/static/logo\.svg\?v=[0-9a-f]{10}">', html), html[:900])
fav = [r for r in F.build_app().router.routes() if r.resource is not None and r.resource.canonical == "/favicon.ico" and r.method == "GET"]
check("/favicon.ico is routed (a browser that asks for it directly gets the logo)", len(fav) == 1)
try:
    asyncio.run(F.favicon(None)); loc = None
except F.web.HTTPMovedPermanently as e:
    loc = e.location
check("...redirecting to /static/logo.svg", str(loc) == "/static/logo.svg", loc)
time.sleep(0.01)
with open(os.path.join(here, "static", "style.css"), "a") as f: f.write("\n/* changed */\n")
s2 = dict(re.findall(r'/static/([\w.-]+)\?v=([0-9a-f]{10})"', page()[0]))
check("changing the stylesheet changes its stamp, and only its stamp", s2["style.css"] != stamps["style.css"]
      and s2["app.js"] == stamps["app.js"] and s2["logo.svg"] == stamps["logo.svg"], (stamps, s2))

# the forum wears the node's own theme.css: the file the apps get, never a copy that can fall behind
class Req: path = "/static/theme.css"
got = asyncio.run(F.shared_look(Req()))
check("/static/theme.css is the node's own file", os.path.samefile(got._path, os.path.join(ROOT, "static", "theme.css")), got)

print(f"{fails} FAILURES" if fails else "ALL PASS")
sys.exit(1 if fails else 0)

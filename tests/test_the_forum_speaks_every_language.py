import os
import _harness
_harness.isolate("nado-forum-languages-")   # BEFORE any nado import (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec-state")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec-da")
os.environ["FORUM_DB"] = os.path.join(os.environ["HOME"], "forum.db")
"""The forum speaks the wallet's 17 languages (nado#279, 2026-12-28; CLAUDE.md rule 7). The English text is the key, so a
sentence reworded in app.js, index.html or a refusal in server.py silently falls back to English in 16 languages. Pinned:
every text the page can show is in every table, no table keeps a dead one, placeholders and plural forms survive."""
import json, re, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "forum"))
import server as F
read = lambda *p: open(os.path.join(ROOT, *p), encoding="utf-8").read()
T = _harness.Report()

app, page, srv = read("forum", "static", "app.js"), read("forum", "static", "index.html"), read("forum", "server.py")
langs = json.loads(re.search(r"^LANGS = (\[.*?\])", read("tools", "build_i18n.py"), re.M).group(1))
block = re.search(r"const LANGS = \{(.*?)\};", app, re.S).group(1)
T.check("the picker offers exactly the wallet's languages", re.findall(r"\b([a-z]{2}):", block) == langs, block)

unq = lambda s: json.loads('"' + s + '"')
keys = {unq(m) for m in re.findall(r'\btr\(\s*"((?:[^"\\]|\\.)*)"', app)}
keys |= {unq(m) for m in re.findall(r'\|\| "((?:[^"\\]|\\.)*)"\)', app) if " " in m}                 # tr(res.error || "...")
keys |= set(re.findall(r'\["\w+", "[^"]*", "(\w+)"\]', re.search(r"const TOOLS = (.*?);\n", app, re.S).group(1)))
keys |= {re.sub(r"\s+", " ", m).strip() for m in re.findall(r"<[^>]*\bdata-t\b[^>]*>([^<]+)<", page)}
keys |= {"open", "passed", "executed"}                                                             # /treasury_status
# what only the page's own code or a bootstrap admin can meet
INTERNAL = re.compile(r"^bad |^unknown action$|bootstrap admin")
errs = {"".join(re.findall(r'"([^"]*)"', m)) for m in re.findall(r'_?err\(((?:"[^"]*"\s*)+)', srv)}
keys |= {e for e in errs if not INTERNAL.search(e)}
F.init_db()
con = F.db()
for r in con.execute("SELECT title, description FROM boards"):
    keys |= {r["title"], r["description"]}
con.close()
T.check("the texts were found", len(keys) > 140 and len(errs) > 20, (len(keys), len(errs)))

names = lambda s: sorted(set(re.findall(r"\{(\w+)[|}]", s)))
FORMS = {"cs": {"one", "few", "other"}, "pl": {"one", "few", "many", "other"}, "ru": {"one", "few", "many", "other"},
         "ar": {"one", "two", "few", "many", "other"}, **{c: {"other"} for c in ("zh", "ja", "ko", "id", "vi")}}
for code in langs[1:]:
    t = json.loads(read("forum", "static", "lang", code + ".json"))
    T.check(f"{code}: every text has its translation", keys <= set(t), sorted(keys - set(t))[:4])
    T.check(f"{code}: no text the page no longer shows", set(t) <= keys, sorted(set(t) - keys)[:4])
    T.check(f"{code}: every placeholder survives", all(names(k) == names(v) and v.strip() for k, v in t.items()),
            [k for k, v in t.items() if names(k) != names(v)][:3])
    counts = [set(re.findall(r"(\w+):", v.split("|", 1)[1])) for v in t.values() if re.search(r"\{\w+\|", v)]
    T.check(f"{code}: counts use the language's own plural forms",
            len(counts) == 3 and all(FORMS.get(code, {"one", "other"}) <= c for c in counts), counts)


async def served():
    from aiohttp.test_utils import TestClient, TestServer
    from aiohttp import web
    a = web.Application()
    a.router.add_static("/static", os.path.join(F.HERE, "static"))
    async with TestClient(TestServer(a)) as c:
        r = await c.get("/static/lang/cs.json")
        return r.status, (await r.json())["Forum"]
import asyncio
T.check("the folder is served", asyncio.run(served()) == (200, "Fórum"))
css = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "forum/static/style.css")).read()
T.check("on a phone the language picker stays in sight while the site bar scrolls",
        "#nadoSiteBar .langsel { position: sticky; inset-inline-end: 0" in css)
T.done()

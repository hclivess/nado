"""The MCP reads every page and doc of the domain, and nothing outside it (ops/mcp_content.py; the operator, 2026-12-14:
"is the content of the whole domain accessible through the mcp? it should be"). Before this the MCP answered every
number on the chain and not one word NADO says about itself. Pinned, on this checkout's own files (no network, no node):
  1. every nadochain.com page (website/*.html), every page in static/ and every doc (doc/**/*.md, doc/*.txt) is listed —
     counted against the folders, so a page added later is in it without anyone editing a list;
  2. each carries the address a person would open: the site's own paths, an app's subdomain, a doc on GitHub;
  3. a page reads as text: the wallet's words are there, its scripts and styles are not, and a long doc comes in parts
     that join back to the whole file;
  4. a search finds the doc that answers a question, with a snippet;
  5. only a listed id or url reads: a path out of the three folders (../private, /etc/passwd, a .py) is refused.
Run: python3 tests/test_the_mcp_reads_every_page_and_doc_of_the_domain_and_nothing_outside_it.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-mcp-content-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys, json, glob
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from ops import mcp_api as M, mcp_content as C
import _harness
_r = _harness.Report(); check = _r.check

ctx = {"get": None, "post": None, "ext": None, "games": None, "content": lambda: C.index(ROOT, M.APPS, ttl=0)}
call = lambda name, args: M.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}, ctx)["result"]
data = lambda name, args: json.loads(call(name, args)["content"][0]["text"])

# 1
ids = {p["id"] for p in data("nado_pages", {})["pages"]}
want = ({"site/" + os.path.basename(f)[:-5] for f in glob.glob(os.path.join(ROOT, "website", "*.html"))}
        | {"app/" + os.path.basename(f)[:-5] for f in glob.glob(os.path.join(ROOT, "static", "*.html"))}
        | {"doc/" + os.path.relpath(f, os.path.join(ROOT, "doc")).rsplit(".", 1)[0]
           for f in glob.glob(os.path.join(ROOT, "doc", "**", "*.md"), recursive=True) + glob.glob(os.path.join(ROOT, "doc", "*.txt"))})
check(f"every site page, app page and doc is listed ({len(want)})", ids == want and len(want) >= 150, sorted(ids ^ want)[:8])
check("a kind filter lists only that kind", {p["kind"] for p in data("nado_pages", {"kind": "doc"})["pages"]} == {"doc"})

# 2
url = {p["id"]: p["url"] for p in data("nado_pages", {})["pages"]}
check("the site's pages carry nadochain.com's own paths", url["site/index"] == "https://nadochain.com/" and url["site/apps"] == "https://nadochain.com/apps")
check("an app page carries its subdomain, the wallet get.nadochain.com", url["app/land"] == "https://land.nadochain.com/"
      and url["app/interface"] == "https://get.nadochain.com/" and url["app/api"] == "https://get.nadochain.com/static/api.html")
check("a doc carries its file on GitHub", url["doc/renewal"] == "https://github.com/hclivess/nado/blob/main/doc/renewal.md")

# 3
w = data("nado_read", {"page": "app/interface"})
check("the wallet reads as words, without its scripts or styles", "NADO Wallet" in w["title"] and "Your wallet is encrypted on this device" in w["text"]
      and "function" not in w["text"] and "{display" not in w["text"], w["text"][:200])
check("a page is also read by its url", data("nado_read", {"page": "https://land.nadochain.com/"})["id"] == "app/land")
big = max((p for p in data("nado_pages", {"kind": "doc"})["pages"]), key=lambda p: p["chars"])
parts, off = [], 0
while True:
    r = data("nado_read", {"page": big["id"], "offset": off})
    parts.append(r["text"])
    if "next_offset" not in r:
        break
    off = r["next_offset"]
src = open(os.path.join(ROOT, big["url"].split("/blob/main/", 1)[1]), encoding="utf-8", errors="replace").read()
check(f"a long doc comes in parts that join back to the whole file ({big['id']}, {len(parts)} parts)", len(parts) > 1 and "".join(parts) == src)
check("every part fits one answer", all(len(p) <= C.PAGE_CHARS for p in parts) and C.PAGE_CHARS < M.MAX_TEXT)

# 4
s = data("nado_search_content", {"query": "renewal lease", "kind": "doc"})
check("a search finds the doc that answers it, with a snippet", any(m["id"] == "doc/renewal" for m in s["matches"][:5])
      and all(m["snippets"] for m in s["matches"]), [m["id"] for m in s["matches"][:5]])
check("an empty query is a readable tool error", call("nado_search_content", {"query": "!!"}).get("isError") is True)

# 5
for bad in ("../private/keys", "doc/../nado", "/etc/passwd", "nado.py", "ops/mcp_api", "doc/../../root"):
    r = call("nado_read", {"page": bad})
    check(f"'{bad}' is not a page: refused", r.get("isError") is True and "no page" in r["content"][0]["text"])
srcs = {p["url"] for p in data("nado_pages", {})["pages"]}
check("nothing listed is outside the three folders (no .py, no private/, no config)",
      not any(x in u for u in srcs for x in (".py", "private/", "config", ".json")), [u for u in srcs if ".py" in u][:3])
check("the content tools read files only, never the network", not any(k in open(os.path.join(ROOT, "ops", "mcp_content.py")).read()
                                                                    for k in ("urlopen", "requests", "socket")))
print("ALL PASS" if not _r.fails else f"{_r.fails} FAILURES")
sys.exit(1 if _r.fails else 0)

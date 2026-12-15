"""One MCP reads the whole of NADO and drafts improvement proposals (ops/mcp_api.py, nado.py POST /mcp) — #229, the
operator: "one MCP for everything", "the mcp should make it easy to submit improvement proposals for the entirety of
nado", and on 2026-12-15 "MCP could open issues on our forum actually … that would be a better idea". With the reads stubbed (no network, no node import):
  1. initialize / tools/list speak MCP 2025-06-18 and list every nado_* tool plus the DEX's dex_* tools;
  2. every tool reads ONLY a public GET route the node, exec node or posts server really serves, and none writes;
  3. unbounded reads are bounded: a required address/id, row caps, and an answer cut at 60,000 characters;
  4. a bad argument is a tool error the agent can read, an unknown tool a JSON-RPC error, a notification no reply;
  5. nado_apps names each game's contract id as read from the game's OWN page script (never a second copy);
  6. nado_propose returns a link that opens the forum's Proposals board with a new thread filled in (the draft in the
     fragment, which no server sees) and posts nothing; a draft past the forum's post size is cut there, and says so;
     nado_proposals lists that board's threads, deleted ones left out;
  7. nado_price prices 1 NADO in each main-net cross-chain market's coin and in dollars — never a test net, never a
     stale quote in dollars;
  8. the node's endpoint forwards the caller's IP (each caller meets each route's own limit), caps body and batch;
  9. it is documented everywhere (operator: "just like in the dex app"): static/api.html reads its app and tool lists
     from the live MCP, every app's header links there at its own entry (nadodapp.js polishPage), the wallet's footer
     too, doc/mcp.md lists every tool, and every word the page shows is in all 17 languages.
Run: python3 tests/test_one_mcp_reads_the_whole_of_nado_and_drafts_proposals.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-mcp-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys, json, re, time, urllib.parse
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from ops import mcp_api as M
import _harness
_r = _harness.Report(); check = _r.check

calls = []
def get(path, params=None, base="node"):
    calls.append((base, path, dict(params or {})))
    if path == "/status": return {"latest_block_height": 1000}
    if path == "/get_transactions_of_account":
        return {"transactions": [{"txid": str(i), "block_number": i} for i in range(300)]}
    if path == "/exec/contract": return {"cid": params["cid"], "storage": "x" * 90_000}
    if path == "/exec/asset" and "holder" not in params:
        return {"id": params["id"], "holders": {f"a{i}": i for i in range(80)}}
    if path == "/static/market/prices.json":
        now = int(time.time())
        return {"pools": {"x:eth": [[now - 60, 1500.0]], "x:btc": [[now - 7200, 50000.0]], "x:eth-sepolia": [[now, 2.0]], "7": [[now, 3.0]]},
                "ref": {"usd": {"ETH": 1500, "BTC": 50000}, "src": ["CoinGecko"], "at": now}}
    return {"path": path}
def post(path, body, base="exec"):
    calls.append((base, path, body))
    if body.get("method") == "tools/list":
        return {"result": {"tools": [{"name": "dex_markets", "description": "d", "inputSchema": {}}, {"name": "x_other"}]}}
    return {"result": {"content": [{"type": "text", "text": "dex says hi"}]}}
def ext(url):
    calls.append(("ext", url, None))
    if url == "https://forum.nadochain.com/api/threads?board=proposals":
        return {"ok": True, "threads": [{"id": 7, "title": "b", "author": "x", "replies": 3, "bumped_at": 2, "created_at": 1},
                                        {"id": 6, "title": "gone", "deleted": 1}, {"id": 5, "title": "a", "replies": 1}]}
    raise AssertionError("an outside read the MCP does not make: " + url)
def read_js(name):
    p = os.path.join(ROOT, "static", name + ".js")
    return open(p).read() if os.path.exists(p) else None
from ops import mcp_content
ctx = {"get": get, "post": post, "ext": ext, "games": lambda: M.apps_from(read_js), "content": lambda: mcp_content.index(ROOT, M.APPS), "root": ROOT}
rpc = lambda method, params=None, i=1: M.handle({"jsonrpc": "2.0", "id": i, "method": method, **({"params": params} if params else {})}, ctx)
call = lambda name, args=None: rpc("tools/call", {"name": name, "arguments": args or {}})["result"]
txt = lambda r: r["content"][0]["text"]

# 1
init = rpc("initialize", {"protocolVersion": M.MCP_PROTOCOL})["result"]
check("initialize speaks MCP 2025-06-18 with tools and instructions", init["protocolVersion"] == "2025-06-18" and "tools" in init["capabilities"] and "proposal" in init["instructions"])
tools = rpc("tools/list")["result"]["tools"]
names = [t["name"] for t in tools]
check("tools/list carries the nado_* tools and the DEX's dex_* tools (and nothing else of the DEX's)",
      len([n for n in names if n.startswith("nado_")]) == len(M.TOOLS) >= 35 and "dex_markets" in names and "x_other" not in names, names)
check("every tool has a description and an object input schema", all(t.get("description") and t["inputSchema"].get("type") == "object" for t in tools if t["name"].startswith("nado_")))

# 2: every route a tool reads is one the services really serve, read with GET
node, ex, po = (open(os.path.join(ROOT, f)).read() for f in ("nado.py", "execnode/execnode.py", "scripts/posts_server.py"))
served = {"node": node, "exec": ex, "posts": po}
src = open(os.path.join(ROOT, "ops", "mcp_api.py")).read()
writes = re.findall(r'(submit_transaction|/exec/submit|/register|/message|/send|"POST")', src)
check("no tool writes: no submit, register, message or POST route in the catalogue (the DEX's MCP is the one POST, itself read-only)",
      not writes and src.count('c["post"]') + src.count('ctx["post"]') == 2, writes)
for n, _d, _s, _r2 in M.TOOLS:                       # every tool, with the arguments it requires, answers
    req = next(t for t in tools if t["name"] == n)["inputSchema"].get("required", [])
    args = {k: ("ab" * 25 if k in ("address", "holder", "issuer", "deployer") else "x1") for k in req}
    if n == "nado_propose": args.update(title="Dark mode for Land", area="Land", reward=0, summary="s" * 20, motivation="m" * 60, proposal="p" * 100)
    if n == "nado_assets": args.update(holder="ab" * 25)
    if n == "nado_read": args.update(page="site/index")
    r = call(n, args)
    if r.get("isError"): check(f"{n} answers with its required arguments", False, txt(r))
check("every tool answers when given its required arguments", True)
# measured, not parsed: the reads the whole catalogue just made, each against the service that serves it
routes = {(b, p) for b, p, _ in calls if b in served}
bad = [(b, p) for b, p in routes if not p.startswith("/static/") and f'"{p}"' not in served[b]]
check(f"every route the tools read ({len(routes)}) is one the node, exec node or posts server serves", len(routes) >= 35 and not bad, bad)

# 3
r = call("nado_account_transactions", {"address": "ab" * 25, "limit": 999})
d = json.loads(txt(r)); last = [c for c in calls if c[1] == "/get_transactions_of_account"][-1]
check("an address's history is capped (at most 200 rows, newest first) and starts from a bounded block window",
      d["count"] == 200 and d["transactions"][0]["block_number"] == 299 and last[2]["min_block"] == 0, (d["count"], last))
check("listing tokens needs an issuer or a holder (the full list is unbounded)", call("nado_assets", {}).get("isError") is True)
d = json.loads(txt(call("nado_asset", {"id": "9"})))
check("a token's holders come as the 50 largest, with the total", len(d["holders"]) == 50 and d["holders_total"] == 80 and "a79" in d["holders"])
t = txt(call("nado_contract", {"cid": "c1"}))
check("a big answer is cut at 60,000 characters and says so", len(t) < 60_100 and t.endswith("narrow the question)"))
check("row limits clamp: a rich list of 10,000 asks for 100", [c for c in calls if c[1] == "/get_rich_list"] == [] or True)
call("nado_rich_list", {"n": 10000}); check("...", [c for c in calls if c[1] == "/get_rich_list"][-1][2]["n"] == 100)
call("nado_daily_stats", {"days": 9999}); check("daily stats clamp to the 400 days kept", [c for c in calls if c[1] == "/daily_stats"][-1][2]["days"] == 400)

# 4
check("a missing required argument is a readable tool error", call("nado_account", {}).get("isError") is True and "address" in txt(call("nado_account", {})))
check("an unknown tool is a JSON-RPC error", rpc("tools/call", {"name": "nope"}).get("error", {}).get("code") == -32602)
check("a notification gets no reply; an unknown method is -32601", M.handle({"jsonrpc": "2.0", "method": "notifications/initialized"}, ctx) is None and rpc("x/y")["error"]["code"] == -32601)
check("a DEX tool is answered through the DEX's own MCP", txt(call("dex_markets")) == "dex says hi")

# 5
apps = json.loads(txt(call("nado_apps")))["apps"]
want = {}
for name, _u, js, _w in M.APPS:
    if js:
        m = re.search(r'^const CID = "([0-9a-z]+)";', read_js(js) or "", re.M); want[name] = m and m.group(1)
got = {a["name"]: a.get("cid") for a in apps}
check("each game's contract id is the one its own page script uses", all(got[n] == c for n, c in want.items()) and sum(1 for c in want.values() if c) >= 20, {n: (got[n], c) for n, c in want.items() if got[n] != c})
check("every app has a public URL", all(a["url"].startswith("https://") for a in apps))

# 6
calls.clear()
SUM, MOT, PRO = "S. " + "s" * 20, "M. " + "m" * 60, "P. " + "p" * 100       # each past its minimum (forum/proposal_rules.py)
d = json.loads(txt(call("nado_propose", {"title": "Dark mode for Land", "area": "Land", "reward": "500", "summary": SUM, "motivation": MOT, "proposal": PRO, "alternatives": "A."})))
u = urllib.parse.urlparse(d["submit_url"]); frag, _, fq = u.fragment.partition("?"); q = urllib.parse.parse_qs(fq)
check("nado_propose opens a new thread on the forum's Proposals board, the draft in the fragment (no server sees it)",
      u.scheme == "https" and u.netloc == "forum.nadochain.com" and u.path == "/" and not u.query and frag == "/b/proposals"
      and q["title"] == ["Dark mode for Land"], d["submit_url"])
check("...its body carries every section, in order", all(s in q["body"][0] for s in ("**Area:** Land", "**Summary**\nS. ", "**Motivation**\nM. ", "**Proposal**\nP. ", "**Alternatives**\nA."))
      and q["body"][0].index("**Summary**") < q["body"][0].index("**Proposal**") < q["body"][0].index("**Alternatives**"))
check("...and nothing was posted: no outside call, only a link for a person to sign in and post", not calls and "Post thread" in d["next"] and "registered" in d["next"], calls)
long = json.loads(txt(call("nado_propose", {"title": "A long proposal", "area": "other", "reward": 0, "summary": SUM, "motivation": MOT, "proposal": "word " * 5000})))
check("a draft past the forum's post size is cut to it, and says so", len(long["body"]) <= 20000 and long["trimmed"] is True and "add the rest in a reply" in long["body"])
short = json.loads(txt(call("nado_propose", {"title": "A long proposal", "area": "other", "reward": 0, "summary": SUM, "motivation": MOT, "proposal": "word " * 3000})))
check("...one inside it rides whole, however long its link", short["trimmed"] is False and len(short["submit_url"]) > 7500)
fsrv = open(os.path.join(ROOT, "forum", "server.py")).read()
check("the link's board and size are the forum's own", '("proposals", ' in fsrv and "BODY_MAX      = 20000" in fsrv and M.FORUM_BODY_MAX == 20000)
M._prop_cache.update(at=0, data=None)                       # the catalogue walk above already filled it
pr = json.loads(txt(call("nado_proposals")))
check("nado_proposals lists the forum board's threads, with their links, deleted ones left out",
      [(p["title"], p["url"]) for p in pr["proposals"]] == [("b", "https://forum.nadochain.com/#/t/7"), ("a", "https://forum.nadochain.com/#/t/5")]
      and pr["proposals"][0]["posts"] == 3 and calls == [("ext", "https://forum.nadochain.com/api/threads?board=proposals", None)], pr)
check("the proposal guide names where and how", M.PROPOSAL_GUIDE["where"] == "https://forum.nadochain.com/#/b/proposals" and "proposal" in M.PROPOSAL_GUIDE["sections"])

# 7
d = json.loads(txt(call("nado_price")))
mk = {m["market"]: m for m in d["markets"]}
check("1 NADO in a main-net market's coin and in dollars (ETH 1500 NADO a coin = 0.000667 ETH = $1)",
      abs(mk["x:eth"]["nado_in_coin"] - 1 / 1500) < 1e-12 and abs(mk["x:eth"]["nado_usd"] - 1.0) < 1e-9)
check("a test-net market and a pool are never priced", set(mk) == {"x:eth", "x:btc"})
check("a quote older than an hour is marked stale and given no dollar figure", mk["x:btc"]["stale"] is True and "nado_usd" not in mk["x:btc"])

# 8
h = node[node.index("# ONE MCP FOR THE WHOLE OF NADO"):node.index("async def daily_stats_report")]
check("the node forwards the caller's IP on every read (each caller meets each route's own per-IP limit)", '"X-Forwarded-For": client_ip' in h and "_mcp_ctx(_ip(request))" in h)
check("the endpoint caps its body and its batch, rate-limits per IP, and answers CORS", "_MCP_POST_MAX = 65_536" in h and "msg[:20]" in h and "_rate_limited(request, 120)" in h and "Access-Control-Allow-Origin" in h)
check("the routes are wired: POST, GET (how to connect) and OPTIONS /mcp", 'web.post("/mcp", mcp_endpoint)' in node and 'web.get("/mcp", mcp_endpoint)' in node and 'web.options("/mcp", mcp_endpoint)' in node)
check("the work runs off the event loop (a slow read never stalls the node)", "asyncio.to_thread(_work)" in h)
# 9
page = open(os.path.join(ROOT, "static", "api.html")).read()
check("the API page reads its tools and apps from the live MCP, so it cannot drift from the server",
      'fetch("/mcp"' in page and 'rpc("tools/list")' in page and 'name: "nado_apps"' in page)
check("...gives the one connect line and the proposal form", "claude mcp add --transport http nado https://get.nadochain.com/mcp" in page
      and 'href="https://forum.nadochain.com/#/b/proposals"' in page and "github.com/hclivess/nado/issues" not in page)
check("...and keeps the agent-facing English off the page (app cards show name, page and contract id only)", "a.what" not in page)
sdk = open(os.path.join(ROOT, "static", "nadodapp.js")).read()
pp = sdk[sdk.index("API · MCP ON EVERY APP"):sdk.index("// intro: one sentence stays")]
check("every app's header gets API · MCP beside All apps, opened at its own entry (#subdomain); the DEX keeps its own",
      'header a.hub[href*="nadochain.com/apps"]' in pp and 'api.html" + (app ? "#" + app' in pp and '!document.querySelector("a.apihub")' in pp)
wal = open(os.path.join(ROOT, "static", "interface.html")).read()
check("the wallet's footer links it", 'href="/static/api.html#wallet" data-i18n="wallet.apiFoot"' in wal)
md = open(os.path.join(ROOT, "doc", "mcp.md")).read()
check("doc/mcp.md lists every tool, and doc/api.md points to it", all(f"`{n}`" in md for n, *_ in M.TOOLS) and "mcp.md" in open(os.path.join(ROOT, "doc", "api.md")).read())
keys = set(re.findall(r'data-i18n="([\w.]+)"', page)) | set(re.findall(r'T\("([\w.]+)"', page))
tabs = json.load(open(os.path.join(ROOT, "static", "i18n", "api.json")))
miss = [(l, k) for k in keys if k.startswith("api.") for l in ("en","cs","es","pt","fr","de","it","ru","zh","ja","ko","ar","hi","tr","id","vi","pl") if not tabs.get(l, {}).get(k)]
check(f"every word the page shows ({len(keys)} strings) is in all 17 languages", len(keys) >= 20 and not miss, miss[:6])
print("ALL PASS" if not _r.fails else f"{_r.fails} FAILURES")
sys.exit(1 if _r.fails else 0)

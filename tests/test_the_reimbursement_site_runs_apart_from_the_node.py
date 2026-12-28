"""THE REIMBURSEMENT SITE RUNS APART FROM THE NODE (issue #215; scripts/reimburse_server.py, doc/reimburse.md).

Operator 2026-11-29: "why did you integrate it? it's just temporary" — the claim site is its own process on the operator
machine, behind nginx, so the node carries none of it and removing it changes nothing in the node. Pinned:
  1. nado.py has no reimbursement route; the site is a declared operator unit (deploy/units, the manifest) with its nginx
     site in website/;
  2. it serves the claim page at / and exactly the five files the page loads — nothing else of static/, no traversal;
  3. over HTTP, the whole claim: a lookup, a claim signed by the 2022 key accepted and recorded, a refusal with its code for
     each bad claim, the public list adding up;
  4. per-IP limits: the 11th claim in a minute is turned away;
  5. the payout at today's rate (a stand-in node's block reward), and none shown when the node cannot be reached.
Run: python3 tests/test_the_reimbursement_site_runs_apart_from_the_node.py
"""
import _harness
HOME = _harness.isolate("nado-test-reimburse-site-", exec_state=False)
import asyncio, json, os, sys

T = _harness.Report()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "scripts"))

# 1
nado_src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
T.check("1. the node carries none of it: no reimbursement route in nado.py", "reimburse" not in nado_src)
unit = open(os.path.join(ROOT, "deploy", "units", "nado-reimburse.service")).read()
man = json.load(open(os.path.join(ROOT, "deploy", "units", "manifest.json")))
entry = [j for j in man["jobs"] if j["unit"] == "nado-reimburse.service"]
T.check("…it is a declared operator unit running scripts/reimburse_server.py on 127.0.0.1:9177",
        entry == [{"unit": "nado-reimburse.service", "role": "operator", "source": "repo", "files": ["nado-reimburse.service"]}]
        and "scripts/reimburse_server.py --port 9177" in unit and "User=@USER@" in unit)
conf = open(os.path.join(ROOT, "website", "nginx-reimburse.nadochain.com.conf")).read()
T.check("…behind nginx: reimburse.nadochain.com proxied to it, the true client passed for the limits",
        "server_name reimburse.nadochain.com;" in conf and "proxy_pass http://127.0.0.1:9177;" in conf and "X-Real-IP $remote_addr" in conf)

index = open(os.path.join(ROOT, "website", "index.html"), encoding="utf-8").read()
lobby = open(os.path.join(ROOT, "website", "apps.html"), encoding="utf-8").read()
T.check("…and found from the site (operator: \"add a link on the main web page too\"): the front page's hero and footer, and the lobby",
        index.count('href="https://reimburse.nadochain.com/"') >= 2 and 'data-i18n="hero.reimb"' in index and 'slug:"reimburse"' in lobby)

# the front page carries its own translations inline (window.__NADO_I18N__), not static/i18n.js: the link strings went out in
# English only on 8ca78e1f and CI's tests/test_site_claims_match_code.py caught it
tag = "window.__NADO_I18N__="
inline, _ = json.JSONDecoder().raw_decode(index, index.index(tag) + len(tag))
T.check(f"…and the front page's link reads in every language it ships ({len(inline)} besides English)",
        len(inline) == 16 and all(inline[l].get("hero.reimb") and inline[l].get("foot.reimb") for l in inline))

import reimburse as R            # noqa: E402
import reimburse_server as S     # noqa: E402
from aiohttp.test_utils import TestClient, TestServer   # noqa: E402

V = json.load(open(os.path.join(ROOT, "tests", "fixtures", "nado2022_vectors.json")))["vectors"]
R._snap = dict(R.snapshot(), **{v["address"]: 777 * R.RAW for v in V})   # the vectors' addresses stand in the snapshot here
NEW = "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f"
S.NOW = lambda: V[0]["at"]          # the service judges freshness by this clock: the vectors' signing time
claims_path = os.path.join(HOME, "private", "reimburse_claims.json")


async def walk():
    # a stand-in node: its newest block's reward is 0.0194 NADO, as the chain's was that day
    from aiohttp import web as W
    node = W.Application()
    node.add_routes([W.get("/get_latest_block", lambda r: W.json_response({"block_number": 1, "block_reward": 194_000_000}))])
    node_srv = TestServer(node)
    await node_srv.start_server()
    client = TestClient(TestServer(S.make_app(claims_path, f"http://127.0.0.1:{node_srv.port}")))
    await client.start_server()
    try:
        # 2
        r = await client.get("/")
        page = await r.text()
        T.check("2. the claim page is served at /", r.status == 200 and 'id="key"' in page and "reimburse-page.mjs" in page)
        got = {}
        for f in ["reimburse-page.mjs", "reimburse.mjs", "i18n.js", "vendor/noble-ed25519.js", "vendor/nado-crypto.js"]:
            got[f] = (await client.get("/static/" + f)).status
        T.check(f"…and the five files it loads ({sum(v == 200 for v in got.values())} of 5)", all(v == 200 for v in got.values()), got)
        # the page's icons (operator 2026-12-04: "the reimburse webpage has no favicon"): named in its head and served
        icons = {p: (await client.get(p)) for p in ["/static/logo.svg", "/static/180_logo.png", "/favicon.ico"]}
        T.check("…and its icon: the NADO mark named in the page and served, with the .ico browsers ask for",
                all(x in page for x in ['rel="icon" type="image/svg+xml" href="/static/logo.svg"', 'href="/favicon.ico"', 'rel="apple-touch-icon"'])
                and all(r.status == 200 for r in icons.values()) and icons["/favicon.ico"].content_type == "image/x-icon"
                and icons["/static/logo.svg"].content_type == "image/svg+xml", {p: (r.status, r.content_type) for p, r in icons.items()})
        other = {p: (await client.get(p)).status for p in ["/static/interface.js", "/static/dex.html", "/static/../reimburse.py", "/static/%2e%2e/nado.py"]}
        T.check("…and nothing else of static/, nor a way out of it", all(v == 404 for v in other.values()), other)
        # 3
        v = V[0]
        r = await client.get("/reimburse/lookup", params={"old": v["address"]})
        j = await r.json()
        T.check("3. a lookup gives the 2022 address's balance, no claim yet, and the most it can be repaid at today's rate (x 0.388)",
                r.status == 200 and j["balance"] == "777" and j["claim"] is None and j["max_claimable"] == "301.476", j)
        good = {"old": v["address"], "new": NEW, "at": v["at"], "public_key": v["public_key"], "signature": v["signature"]}
        r = await client.post("/reimburse/claim", data=json.dumps(good))
        j = await r.json()
        T.check("…a claim signed by that address's key is accepted and recorded", r.status == 200 and j["result"] and j["claim"]["new"] == NEW and j["claim"]["balance"] == "777", j)
        bad = [("sig", dict(good, signature=V[1]["signature"])), ("key", dict(good, public_key=V[1]["public_key"])),
               ("notIn", dict(good, old="ndo18c3afa286439e7ebcb284710dbd4ae42bdaf21b80137b")), ("form", {"old": v["address"]})]
        codes = []
        for want, c in bad:
            r = await client.post("/reimburse/claim", data=json.dumps(c))
            codes.append((want, r.status, (await r.json()).get("code")))
        T.check(f"…each bad claim refused with its code ({', '.join(w for w, _, _ in codes)})", all(s == 403 or (w == "form" and s in (400, 403)) for w, s, _ in codes) and all(w == c for w, _, c in codes), codes)
        r = await client.get("/reimburse/claims")
        j = await r.json()
        T.check(f"…and the public list shows who claimed — 2022 address, NADO address — with the ratio and max claimable ({j['count']} claim, {j['claimed']} NADO, x {j['ratio']})",
                j["count"] == 1 and j["claimed"] == "777" and j["claims"][0]["old"] == v["address"] and j["claims"][0]["new"] == NEW
                and j["ratio"] == "0.3880" and j["claims"][0]["max_claimable"] == "301.476" and j["rate_today_per_min"] == "0.194")
        T.check("…kept on disk", json.load(open(claims_path))[v["address"]]["new"] == NEW)
        # 4
        S._hits.clear()
        statuses = []
        for _ in range(11):
            statuses.append((await client.post("/reimburse/claim", data=json.dumps(good), headers={"X-Real-IP": "203.0.113.9"})).status)
        T.check(f"4. the 11th claim in a minute from one IP is turned away ({statuses[-1]})", 429 not in statuses[:10] and statuses[10] == 429, statuses)
        # a published signature replayed over the address's claim is refused (reimburse.check, the replay rule)
        r = await client.post("/reimburse/claim", data=json.dumps(good), headers={"X-Real-IP": "198.51.100.7"})
        T.check("…and a published signature resubmitted over its own claim is refused as stale", r.status == 403 and (await r.json())["code"] == "stale")
        # 5. the node unreachable: no rate, and no made-up payout
        await node_srv.close()
        S._rate.update(at=0.0, raw=None)
        j = await (await client.get("/reimburse/claims")).json()
        T.check("5. with the node unreachable the list shows no ratio and no max claimable — never a guess", j["ratio"] is None and j["claims"][0]["max_claimable"] is None, j)
    finally:
        await client.close()

asyncio.run(walk())
T.done("ALL PASS — the reimbursement site runs apart from the node")

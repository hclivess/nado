"""reimburse_server.py — the NADO 2022 reimbursement claim site, reimburse.nadochain.com (issue #215; doc/reimburse.md).

TEMPORARY AND APART FROM THE NODE (operator 2026-11-29: "why did you integrate it? it's just temporary"): its own process
on the operator machine (deploy/units/nado-reimburse.service), behind nginx (website/nginx-reimburse.nadochain.com.conf),
so the node carries none of it and removing it is deleting the unit, its manifest entry and these files — no node release.

It serves the claim page and the five files the page loads, and three endpoints:
  POST /reimburse/claim     {old, new, public_key, signature} -> the claim recorded, or {code, reason}
  GET  /reimburse/lookup    ?old= -> the 2022 address's snapshot balance and its current claim
  GET  /reimburse/claims    every claim with its balance, and the totals — the treasury's payout list
The 2022 key is never sent here: the page signs in the browser (static/reimburse-page.mjs).

  python3 scripts/reimburse_server.py --port 9177 --claims ~/nado/private/reimburse_claims.json
"""
import argparse
import asyncio
import json
import os
import sys
import time

from aiohttp import web

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import reimburse  # noqa: E402
from ops.address_ops import validate_address  # noqa: E402
from protocol import BLOCK_TIME  # noqa: E402

STATIC = os.path.join(ROOT, "static")
# the page and exactly what it loads — nothing else of static/ is served from here
# (and its icons — operator 2026-12-04: "the reimburse webpage has no favicon": the NADO mark the wallet uses, and the
# .ico browsers ask /favicon.ico for)
FILES = {"reimburse.html", "reimburse-page.mjs", "reimburse.mjs", "i18n.js", "vendor/noble-ed25519.js", "vendor/nado-crypto.js",
         "logo.svg", "180_logo.png"}
TYPES = {".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png"}
FAVICON = os.path.join(ROOT, "graphics", "favicon.ico")
LIMITS = {"/reimburse/claim": 10, "/reimburse/lookup": 60, "/reimburse/claims": 30}   # requests a minute per IP
NOW = None                     # the clock a claim's freshness is judged by (None: the real one; a test sets its own)
_hits = {}


def _ip(request):
    # behind nginx on loopback: the client's address is the forwarded one (nginx sets X-Real-IP)
    return request.headers.get("X-Real-IP") or request.remote or "?"


def _limited(request):
    limit = LIMITS.get(request.path)
    if not limit:
        return False
    now, key = time.time(), (_ip(request), request.path)
    seen = [t for t in _hits.get(key, ()) if now - t < 60]
    seen.append(now)
    _hits[key] = seen
    if len(_hits) > 50000:
        _hits.clear()
    return len(seen) > limit


# TODAY'S RATE, from the node: its newest block's reward (the bond-elastic one, which moves with the bonded share), read at
# most every RATE_TTL seconds. Unreachable: no rate, and the page shows none rather than a guess.
RATE_TTL = 300
_rate = {"at": 0.0, "raw": None}


async def today_rate(node):
    if time.time() - _rate["at"] < RATE_TTL:
        return _rate["raw"]
    import aiohttp
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=5)) as s:
            async with s.get(node + "/get_latest_block") as r:
                reward = int((await r.json(content_type=None))["block_reward"])
        _rate.update(at=time.time(), raw=reimburse.rate_today_raw_per_min(reward, BLOCK_TIME))
    except Exception:
        _rate.update(at=time.time() - RATE_TTL + 30, raw=_rate["raw"])     # retry in 30 s, keep the last known rate
    return _rate["raw"]


def _json(obj, status=200):
    return web.json_response(obj, status=status, headers={"Cache-Control": "no-store"})


def make_app(claims_path, node="http://127.0.0.1:9173"):
    store = reimburse.Claims(claims_path)

    async def page(request):
        name = "reimburse.html" if request.path == "/" else request.match_info["name"]
        if name not in FILES:
            raise web.HTTPNotFound()
        path = os.path.join(STATIC, name)
        with open(path, "rb") as f:
            body = f.read()
        return web.Response(body=body, content_type=TYPES[os.path.splitext(name)[1]],
                            headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"})

    async def favicon(request):
        with open(FAVICON, "rb") as f:
            return web.Response(body=f.read(), content_type="image/x-icon", headers={"Cache-Control": "max-age=86400"})

    async def claim(request):
        if _limited(request):
            return _json({"result": False, "code": "form", "reason": "too many requests"}, 429)
        body = await request.read()
        if len(body) > 4096:
            return _json({"result": False, "code": "form", "reason": "claim too large"}, 413)
        try:
            data = json.loads(body)
        except ValueError:
            return _json({"result": False, "code": "form", "reason": "not JSON"}, 400)
        if not isinstance(data, dict):
            return _json({"result": False, "code": "form", "reason": "not a claim"}, 400)
        prev = store.get(str(data.get("old", "")).strip())
        err, row = await asyncio.to_thread(reimburse.check, data, lambda a: validate_address(a, allow_reserved=False), NOW() if NOW else None, prev)
        if err:
            return _json({"result": False, "code": err[0], "reason": err[1]}, 403)
        row = store.put(row)
        rate = await today_rate(node)
        return _json({"result": True, "claim": dict(row, balance=reimburse.nado(row["balance_raw"]),
                                                     max_claimable=None if rate is None else reimburse.nado(reimburse.max_claimable(row["balance_raw"], rate)))})

    async def lookup(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        old = request.query.get("old", "").strip()
        bal = reimburse.snapshot().get(old)
        if bal is None:
            return _json({"result": False, "reason": "that address is not in the 2022 snapshot"}, 404)
        rate = await today_rate(node)
        return _json({"result": True, "old": old, "balance": reimburse.nado(bal), "balance_raw": bal, "claim": store.get(old),
                      "max_claimable": None if rate is None else reimburse.nado(reimburse.max_claimable(bal, rate))})

    async def claims(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        return _json(store.summary(await today_rate(node)))

    app = web.Application(client_max_size=8192)
    app.add_routes([web.get("/", page), web.get("/static/{name:.+}", page), web.get("/favicon.ico", favicon), web.post("/reimburse/claim", claim),
                    web.get("/reimburse/lookup", lookup), web.get("/reimburse/claims", claims)])
    return app


def main():
    ap = argparse.ArgumentParser(description="NADO 2022 reimbursement claim site")
    ap.add_argument("--port", type=int, default=9177)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--claims", default=os.path.expanduser("~/nado/private/reimburse_claims.json"))
    ap.add_argument("--node", default="http://127.0.0.1:9173", help="the node whose newest block reward sets today's rate")
    a = ap.parse_args()
    reimburse.snapshot()                                  # read the snapshot at start: a broken one fails loudly here
    web.run_app(make_app(a.claims, a.node), host=a.host, port=a.port, print=None)


if __name__ == "__main__":
    main()

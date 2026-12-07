#!/usr/bin/env python3
"""posts_server.py — the pay-per-post judge (issue #218; posts.py, doc/pay-per-post.md): its own process beside the node,
the declared unit deploy/units/nado-posts.service on 127.0.0.1:9178, behind posts.nadochain.com.

  GET  /posts/info                  the pool address and balance, the rewards, the platforms on, the totals, this week
  GET  /posts/code?address=         the personal code a post must carry, and the message the wallet signs
  POST /posts/submit                {address, public_key, url, at, signature}: a post to judge; signed by the account's key
  GET  /posts/mine?address=         that address's submissions and what became of each
  GET  /posts/leaderboard[?week=]   the week's ranking, its bonus pool, and last week's bonus

and a loop that judges what was submitted, re-reads and pays verified posts after their hold, pays each closed week's bonus,
and pays referral bonuses. EVERY PAYOUT COMES FROM THE FAUCET (operator 2026-12-07: "replace it with faucet, one point of
management"): a faucet.post_reward(key, addr, amount) call signed by the faucet's OPERATOR key (--key: private/keys.dat,
the key that already signs the daily prize distributor's calls and pays their fees — never a user's key). The operator
funds posting by funding the faucet; nothing else needs funding.

Usage: posts_server.py --port 9178 --data <dir> [--node http://127.0.0.1:9173]
"""
import os
import sys
import tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-posts-")       # BEFORE any node import (CLAUDE.md rule 4): never the live DB
import atexit, shutil                                              # noqa: E401
atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)   # (one was left in /tmp per restart)
import argparse
import asyncio
import json
import logging
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from aiohttp import web                                            # noqa: E402
import posts                                                       # noqa: E402
from signatures import generate_keydict, verify_with_key, alg_of_key  # noqa: E402
from ops.address_ops import make_address                          # noqa: E402
from ops.transaction_ops import construct_blob_tx                  # noqa: E402
from protocol import MIN_TX_FEE                                    # noqa: E402

log = logging.getLogger("posts")
LIMITS = {"/posts/submit": 10, "/posts/info": 120, "/posts/code": 120, "/posts/mine": 120, "/posts/leaderboard": 120}
_hits = {}
NOW = None                                                         # the clock (None: the real one; a test sets its own)


def now():
    return int(NOW() if NOW else time.time())


def _limited(request):
    ip = request.headers.get("X-Real-IP") or (request.remote or "")
    k, t = (request.path, ip), time.time()
    q = [x for x in _hits.get(k, []) if t - x < 60]
    q.append(t)
    _hits[k] = q
    if len(_hits) > 50_000:                                        # forget idle callers (the map used to grow for ever)
        for kk in [kk for kk, v in _hits.items() if t - v[-1] >= 60]:
            del _hits[kk]
    return len(q) > LIMITS.get(request.path, 60)


def _json(obj, status=200):
    # (the wallet posts JSON from another origin, so the browser preflights: it needs the headers AND the methods allowed)
    return web.json_response(obj, status=status, headers={"Cache-Control": "no-store", "Access-Control-Allow-Origin": "*",
                                                          "Access-Control-Allow-Headers": "Content-Type",
                                                          "Access-Control-Allow-Methods": "GET, POST, OPTIONS"})


def http_get(url, headers=None, timeout=15):
    """(status, body) — the platforms' public interfaces and the node."""
    req = urllib.request.Request(url, headers=dict({"User-Agent": "nado-pay-per-post/1 (+https://nadochain.com)"}, **(headers or {})))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:  # nosec B310 # fixed https platform APIs and the local node
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except Exception:
        return 0, ""


def load_key(data, key_file=None):
    """The key the judge signs its faucet.post_reward calls with. On the operator's node: the OPERATOR key (`key_file` =
    private/keys.dat, read from that explicit path — this process runs under a throwaway HOME): the faucet takes
    post_reward from its operator, and that key already signs the daily prize distributor's calls and pays their fees, so
    posting needs no second address to fund (operator 2026-12-07: "judge doesnt have to be a separate contract
    address"). Without `key_file` (a testnet, a test): an identity generated here on first start (mode 600)."""
    if key_file:
        from ops.key_ops import load_keys
        return load_keys(file=key_file)
    p = os.path.join(data, "posts_key.json")
    if not os.path.exists(p):
        kd = generate_keydict()
        fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(kd, f)
    with open(p) as f:
        return json.load(f)


def load_cfg(data):
    """posts_config.json beside the state — the operator's knobs (posts.DEFAULTS), written with the defaults on first start."""
    p = os.path.join(data, "posts_config.json")
    if not os.path.exists(p):
        with open(p, "w") as f:
            json.dump(posts.DEFAULTS, f, indent=1, sort_keys=True)
    with open(p) as f:
        return json.load(f)


class Judge:
    def __init__(self, data, node, get=http_get, send=None, exec_url="http://127.0.0.1:9273", key_file=None):
        self.data, self.node, self.exec, self.get = data, node.rstrip("/"), exec_url.rstrip("/"), get
        self.key = load_key(data, key_file)
        self.book = posts.Book(os.path.join(data, "posts_state.json"), load_cfg(data))
        self.send = send or self._send

    # -- the node ----------------------------------------------------------------------------------------------------------
    def node_json(self, path):
        """The node's JSON answer, or None when it did not answer (a restart: every push restarts it for ~90 s)."""
        st, body = self.get(self.node + path)
        if st != 200:
            return None
        try:
            return json.loads(body)
        except ValueError:
            return None

    def account(self, address):
        """The account, or None when the node did not answer — never {} (a silent node used to read as "unregistered" and
        refuse an honest post for good; review 2026-12-07)."""
        return self.node_json("/get_account?address=" + urllib.parse.quote(address))

    def tip(self):
        b = self.node_json("/get_latest_block") or {}
        return int(b.get("block_number") or 0)

    def key_acts_for(self, public_key, address, acc):
        """The key signs for the address: it derives it under its own scheme, or the account's auth config names it."""
        alg = alg_of_key(public_key)
        if alg is None:
            return False
        if make_address(public_key, alg=None if alg == "mldsa44" else alg) == address:
            stored = acc.get("public_key")
            return not stored or stored == public_key
        keys = ((acc.get("auth") or {}).get("keys") or [])
        return any((k == public_key) or (isinstance(k, list) and len(k) == 2 and k[1] == public_key) for k in keys)

    # -- the faucet: the pool every payout comes from (operator 2026-12-07: "replace it with faucet, one point of management")
    def faucet_balance(self):
        st, body = self.get(self.exec + "/exec/bridge?ns=default")
        try:
            return int((json.loads(body).get("balances") or {}).get("faucet", 0)) if st == 200 else None
        except (ValueError, TypeError, AttributeError):
            return None

    def post_paid(self, key):
        """faucet.post_paid(key) — 1 once that payout landed; None when the exec node did not answer."""
        st, body = self.get(self.exec + "/exec/view?ns=default&cid=faucet&method=post_paid&args=" + urllib.parse.quote(json.dumps([int(key)])))
        if st != 200:
            return None
        try:
            return int(json.loads(body).get("result") or 0) == 1
        except (ValueError, TypeError, AttributeError):
            return None

    def _send(self, key, to, amount, tip):
        """One faucet.post_reward(key, to, amount) call signed by the operator key (which pays its MIN_TX_FEE); the blob's
        txid once the relay accepted it, else None."""
        tx = construct_blob_tx(self.key, {"op": "call", "contract": "faucet", "method": "post_reward", "args": [int(key), to, int(amount)]},
                               tip + 25, MIN_TX_FEE)
        req = urllib.request.Request(self.node + "/submit_transaction", data=json.dumps(tx).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=20) as r:  # nosec B310 # the local node
                j = json.loads(r.read().decode())
        except Exception as e:
            log.warning(f"faucet payout {key} to {to} not submitted: {e}")
            return None
        return tx["txid"] if j.get("result") else None

    def pay(self, kind, ident, to, raw, sub=None, **extra):
        """ONE faucet call for ONE thing paid — its key is payout_key(ident), fixed by what it pays, so a crash between the
        send and the record, or a resend, can never pay it twice (the contract pays a key once). Nothing is grouped:
        grouping made the key depend on which posts happened to be paid together (review 2026-12-07)."""
        t = self.tip()
        if not t:
            return False                                       # the node did not answer: pay next round
        txid = self.send(posts.payout_key(ident), to, raw, t)
        self.book.paid(kind, ident, to, raw, txid, now(), t, sub=sub, **extra)
        return True

    # -- one round of work --------------------------------------------------------------------------------------------------
    def read(self, rec):
        return posts.read_post(rec["platform"], rec["key"].split(":", 1)[1], self.get, self.book.cfg)

    def round(self):
        """Judge, pay, confirm, bonus. EACH ITEM ON ITS OWN: one bad answer from a platform or the node is logged and
        retried, never the end of the round for everyone else (review 2026-12-07: a malformed reply stopped every payout)."""
        b = self.book
        for rec in b.due():
            try:
                acc = self.account(rec["address"])
                if acc is None:
                    raise posts.Unknown("the node did not answer")
                b.judge(rec["key"], self.read(rec), now(), int(acc.get("registered") or 0) == 1)
            except posts.Unknown:
                b.give_up(rec["key"], now())                   # pending until someone answers — for a day at most
            except Exception as e:
                log.warning(f"judging {rec['key']}: {e!r}")
        bal = self.faucet_balance()
        for rec in b.payable(now()):
            try:
                if self.read(rec) is None:
                    b.gone(rec["key"])                         # deleted before payday
                    continue
            except posts.Unknown:
                continue
            except Exception as e:
                log.warning(f"re-reading {rec['key']}: {e!r}")
                continue
            if bal is None or rec["reward_raw"] > bal:
                break                                          # unfunded (or unknown): verified posts wait, nothing lost
            if self.pay("post", "post|" + rec["key"], rec["address"], rec["reward_raw"], sub=rec["key"]):
                bal -= rec["reward_raw"]
        # confirm each payout from the faucet itself; one that did not land goes again with the SAME key
        tip = self.tip()
        for p in b.unconfirmed(tip) if tip else []:
            landed = self.post_paid(p["key"])
            if landed is None:
                continue                                       # the exec node did not answer: ask again next round
            b.confirm(p["ident"], landed, tip, None if landed else self.send(p["key"], p["to"], p["raw"], tip))
        for week in b.weeks_to_bonus(now()):
            for addr, raw in b.week_bonus(week):
                self.pay("bonus", f"bonus|{week}|{addr}", addr, raw, week=week)
            b.week_done(week)
        for poster in list(b.s["first_paid"]):
            r = self.node_json("/referrals?address=" + urllib.parse.quote(poster))
            if not isinstance(r, dict):
                continue
            for referred in b.ref_bonuses(poster, r.get("referred") or [], now()):
                if self.pay("ref", "ref|" + referred, poster, b.cfg["ref_bonus_raw"], referred=referred):
                    b.ref_mark(referred)


def make_app(judge):
    b = judge.book

    async def info(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        bal = await asyncio.to_thread(judge.faucet_balance)
        acc = await asyncio.to_thread(judge.account, judge.key["address"]) or {}
        c = b.cfg
        # THE POOL IS THE FAUCET: fund it by sending NADO to the L1 address `faucet`. The operator key signs the payout calls
        # and pays their fee (MIN_TX_FEE each) — `judge_fee_raw` is what that address has left for it.
        return _json({"result": True, "pool_address": "faucet", "pool_balance_raw": int(bal or 0), "judge_address": judge.key["address"],
                      "judge_fee_raw": int(acc.get("balance") or 0),
                      "reward_raw": c["reward_raw"], "daily_cap": c["daily_cap"], "bonus_share_bps": c["bonus_share_bps"],
                      "bonus_top": c["bonus_top"], "ref_bonus_raw": c["ref_bonus_raw"], "hold_s": c["hold_s"],
                      "daily_budget_raw": c["daily_budget_raw"],
                      "platforms": sorted(p for p, on in c["platforms"].items() if on), "totals": b.totals(),
                      "week": posts.week_of(now()), "message": posts.MESSAGE})

    async def code(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        a = request.query.get("address", "")
        return _json({"result": True, "address": a, "code": posts.code_for(a), "message": posts.MESSAGE})

    async def submit(request):
        if _limited(request):
            return _json({"result": False, "code": "rate", "reason": "too many requests"}, 429)
        try:
            d = json.loads((await request.read())[:65536])
            addr, pk, url, at, sig = str(d["address"]), str(d["public_key"]), str(d["url"]), int(d["at"]), str(d["signature"])
        except Exception:
            return _json({"result": False, "code": "form", "reason": "address, public_key, url, at and signature are needed"}, 400)
        if abs(now() - at) > posts.FRESH_S:
            return _json({"result": False, "code": "stale", "reason": "signed too long ago (or the device clock is wrong)"}, 403)
        acc = await asyncio.to_thread(judge.account, addr)
        if acc is None:
            return _json({"result": False, "code": "busy", "reason": "the node is restarting — try again in a minute"}, 503)
        if not judge.key_acts_for(pk, addr, acc) or not verify_with_key(sig, pk, posts.message(addr, url, at)):
            return _json({"result": False, "code": "sig", "reason": "the signature is not this account's"}, 403)
        if int(acc.get("registered") or 0) != 1:
            return _json({"result": False, "code": "unregistered", "reason": "register this device first: only registered identities are paid"}, 403)
        why, rec = b.submit(addr, url, now())
        if why:
            return _json({"result": False, "code": why, "record": rec}, 403 if why != "dup" else 409)
        return _json({"result": True, "record": rec})

    async def mine(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        a = request.query.get("address", "")
        return _json({"result": True, "address": a, "code": posts.code_for(a), "posts": b.mine(a),
                      "today": b.paid_today(a, now()), "daily_cap": b.cfg["daily_cap"]})

    async def board(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        try:
            week = int(request.query.get("week", posts.week_of(now())))
        except ValueError:
            week = posts.week_of(now())
        rows = b.leaderboard(week)[:50]
        with b.lock:
            last = [p for p in b.s["payouts"] if p["kind"] == "bonus" and p.get("week") == week - 1]
        return _json({"result": True, "week": week, "ends": (week + 1) * posts.WEEK_S, "rows": rows, "bonus_pool_raw": b.bonus_pool(week),
                      "last_week_bonus": [{"address": p["to"], "raw": p["raw"]} for p in last]})

    async def preflight(request):
        return _json({})

    app = web.Application(client_max_size=65536)
    app.add_routes([web.get("/posts/info", info), web.get("/posts/code", code), web.post("/posts/submit", submit),
                    web.options("/posts/submit", preflight), web.get("/posts/mine", mine), web.get("/posts/leaderboard", board)])
    return app


async def _loop(judge, every):
    while True:
        try:
            await asyncio.to_thread(judge.round)
        except Exception as e:
            log.warning(f"pay-per-post round failed: {e}")
        await asyncio.sleep(every)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=9178)
    ap.add_argument("--data", required=True)
    ap.add_argument("--key", default=None, help="the operator key file (private/keys.dat) the faucet calls are signed with")
    ap.add_argument("--node", default="http://127.0.0.1:9173")
    ap.add_argument("--exec", default="http://127.0.0.1:9273", help="the exec node: the faucet's balance and post_paid")
    ap.add_argument("--every", type=int, default=60)
    a = ap.parse_args()
    os.makedirs(a.data, exist_ok=True)
    logging.basicConfig(level=logging.INFO)
    judge = Judge(a.data, a.node, exec_url=a.exec, key_file=a.key)
    log.info(f"pay-per-post judge {judge.key['address']} pays from the faucet; platforms {judge.book.cfg['platforms']}")
    app = make_app(judge)

    async def start(app_):
        app_["loop"] = asyncio.create_task(_loop(judge, a.every))
    app.on_startup.append(start)
    web.run_app(app, host="127.0.0.1", port=a.port)


if __name__ == "__main__":
    main()

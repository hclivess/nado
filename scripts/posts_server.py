#!/usr/bin/env python3
"""posts_server.py — INVITE & EARN (posts.py, doc/referrals.md): its own process beside the node, the declared unit
deploy/units/nado-posts.service on 127.0.0.1:9178, behind posts.nadochain.com.

  GET /r/<n>                        the referral link (nadochain.com/r/<n>, posts.Book.code): counts the click (once per
                                    visitor per day) and forwards to the wallet with ?ref=<address> — a sticker's gift
                                    rides in the #fragment, which never reaches this server and which the browser keeps
                                    across the redirect. /r/<address> is the first, long form: served until the next
                                    reroll (SCHEDULED_CLEANUPS.md)
  GET /posts/info                   the pool (the faucet) and its balance, the rewards, the totals, this week
  GET /posts/stats?address=         that address's link number (handed out here, to a registered device identity), clicks,
                                    newcomers and earnings
  GET /posts/leaderboard[?week=]    the week's ranking: newcomers, then clicks (?week=all: over all time)

and a loop that pays the referrer of every newcomer the chain records (GET /referral_links: a fresh device's first
attested registration naming its referrer). EVERY PAYOUT COMES FROM THE FAUCET (operator 2026-12-07: "replace it with faucet, one point of management"): a
faucet.post_reward(key, addr, amount) call signed by the faucet's OPERATOR key (--key: private/keys.dat, the key that
already signs the daily prize distributor's calls and pays their fees — never a user's key).

Usage: posts_server.py --port 9178 --data <dir> [--key <keys.dat>] [--node http://127.0.0.1:9173]
"""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from scripts.temp_home import temp_dir                             # noqa: E402
os.environ["HOME"] = temp_dir("nado-posts-")       # BEFORE any node import (CLAUDE.md rule 4): never the live DB
import argparse
import asyncio
import hashlib
import json
import html
import logging
import re
import secrets
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from aiohttp import web                                            # noqa: E402
import posts                                                       # noqa: E402
from signatures import generate_keydict                            # noqa: E402
from ops.address_ops import validate_address                       # noqa: E402
from ops.transaction_ops import construct_blob_tx                  # noqa: E402
from protocol import MIN_TX_FEE                                    # noqa: E402

log = logging.getLogger("posts")
LIMITS = {"/posts/info": 120, "/posts/stats": 120, "/posts/leaderboard": 120, "/r": 60, "/posts/airdrop_claim": 10}
WALLET_URL = "https://get.nadochain.com/"                          # where a referral link lands (with ?ref=<address>)
LINK_BASE = "https://nadochain.com/r/"                             # + the number: the link a card shows
# THE LINK PREVIEW (operator 2026-12-08: "bare links dont look great"): chat apps fetch a pasted link to draw its card; their
# crawlers get the card's tags — the image static/og-invite.png, drawn from the real sticker by
# tests/test_every_line_of_the_invite_card_fits_in_every_language.mjs (OG_OUT=) — and are NOT counted as clicks
PREVIEW_BOTS = re.compile(r"TelegramBot|WhatsApp|Twitterbot|facebookexternalhit|Facebot|Discordbot|Slackbot|LinkedInBot|"
                          r"redditbot|Bluesky|Cardyb|SkypeUriPreview|Iframely|Embedly|vkShare|Viber|Mastodon|Pinterest|"
                          r"Googlebot|bingbot|Applebot|Signal", re.I)
OG_IMAGE = WALLET_URL + "static/og-invite.png"
LINKS_PAGE = 1000                                                  # nado.py /referral_links answers at most this many rows
_hits = {}
NOW = None                                                         # the clock (None: the real one; a test sets its own)


def now():
    return int(NOW() if NOW else time.time())


def _ip(request):
    return request.headers.get("X-Real-IP") or (request.remote or "")


def _limited(request, bucket=None):
    k, t = (bucket or request.path, _ip(request)), time.time()
    q = [x for x in _hits.get(k, []) if t - x < 60]
    q.append(t)
    _hits[k] = q
    if len(_hits) > 50_000:                                        # forget idle callers (the map used to grow for ever)
        for kk in [kk for kk, v in _hits.items() if t - v[-1] >= 60]:
            del _hits[kk]
    return len(q) > LIMITS.get(bucket or request.path, 60)


def _json(obj, status=200):
    return web.json_response(obj, status=status, headers={"Cache-Control": "no-store", "Access-Control-Allow-Origin": "*"})


def http_get(url, headers=None, timeout=15):
    """(status, body) — the node and the exec node."""
    req = urllib.request.Request(url, headers=dict({"User-Agent": "nado-invite-earn/1 (+https://nadochain.com)"}, **(headers or {})))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:  # nosec B310 # the local node and exec node only
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except Exception:
        return 0, ""


def http_post_json(url, body, timeout=15):
    """A JSON-RPC POST to a public network endpoint (the airdrop verifier's activity reads); the decoded answer or raise."""
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "User-Agent": "nado-airdrop-verifier/1 (+https://nadochain.com)"})
    with urllib.request.urlopen(req, timeout=timeout) as r:  # nosec B310 # fixed public RPC URLs (ops/airdrop_verifier.RPC)
        return json.loads(r.read().decode())


def load_key(data, key_file=None):
    """The key the payer signs its faucet.post_reward calls with. On the operator's node: the OPERATOR key (`key_file` =
    private/keys.dat, read from that explicit path — this process runs under a throwaway HOME): the faucet takes
    post_reward from its operator only (operator 2026-12-07: "judge doesnt have to be a separate contract address").
    Without `key_file` (a testnet, a test): an identity generated here on first start (mode 600)."""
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


def load_salt(data):
    """The secret a visitor's IP is hashed with before a click is counted (the IP itself is never stored). Mode 600."""
    p = os.path.join(data, "click_salt")
    if not os.path.exists(p):
        fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(secrets.token_hex(32))
    with open(p) as f:
        return f.read().strip()


class Judge:
    def __init__(self, data, node, get=http_get, send=None, exec_url="http://127.0.0.1:9273", key_file=None):
        self.data, self.node, self.exec, self.get = data, node.rstrip("/"), exec_url.rstrip("/"), get
        self.key = load_key(data, key_file)
        self.book = posts.Book(os.path.join(data, "posts_state.json"), load_cfg(data))
        self.salt = load_salt(data)
        self.send = send or self._send
        # THE CROSS-NETWORK AIRDROP VERIFIER (#224, ops/airdrop_verifier.py): open campaigns name this key as their verifier
        from ops.airdrop_verifier import Verifier
        self.airdrop = Verifier(self.key, self.node, self.exec, get, http_post_json, self._submit_call, validate_address,
                                devices=os.path.join(data, "airdrop_devices.json"))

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

    def tip(self):
        b = self.node_json("/get_latest_block") or {}
        return int(b.get("block_number") or 0)

    def fee_balance(self):
        a = self.node_json("/get_account?address=" + urllib.parse.quote(self.key["address"])) or {}
        return int(a.get("balance") or 0)

    # -- the faucet: the pool every payout comes from ------------------------------------------------------------------------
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

    def _submit_call(self, payload):
        """One exec `call` blob signed by this key (it pays the MIN_TX_FEE); the txid once the relay accepted it, else None."""
        t = self.tip()
        if not t:
            return None
        tx = construct_blob_tx(self.key, payload, t + 25, MIN_TX_FEE)
        req = urllib.request.Request(self.node + "/submit_transaction", data=json.dumps(tx).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=20) as r:  # nosec B310 # the local node
                j = json.loads(r.read().decode())
        except Exception as e:
            log.warning(f"airdrop grant not submitted: {e}")
            return None
        return tx["txid"] if j.get("result") else None

    def pay(self, kind, newcomer, to, raw):
        """ONE faucet call for ONE half of a newcomer — its key is payout_key(kind + "|" + newcomer), fixed by the newcomer,
        so a crash between the send and the record, or a resend, can never pay it twice (the contract pays a key once).
        Nothing is grouped: grouping made the key depend on what happened to be paid together (review 2026-12-07)."""
        t = self.tip()
        if not t:
            return False                                       # the node did not answer: pay next round
        txid = self.send(posts.payout_key(kind + "|" + newcomer), to, raw, t)
        self.book.paid(kind, newcomer, to, raw, txid, now(), t)
        return True

    def links(self, since):
        """Every link row from `since` on. The node answers at most LINKS_PAGE rows, oldest first, so a full page is followed
        by the next: reading one page only would stop every payout after the first thousand newcomers."""
        rows = {}
        while True:
            d = self.node_json(f"/referral_links?since={since}")
            page = (d.get("links") if isinstance(d, dict) else None) or []
            fresh = [x for x in page if x.get("newcomer") not in rows]
            rows.update((x.get("newcomer"), x) for x in fresh)
            if len(page) < LINKS_PAGE or not fresh:
                return list(rows.values())
            since = max(int(x.get("height", since)) for x in page)

    # -- one round of work --------------------------------------------------------------------------------------------------
    def round(self):
        """Pay every newcomer's referrer, then confirm every payout. EACH ITEM ON ITS OWN: one bad answer is logged and
        retried, never the end of the round for everyone else."""
        b = self.book
        start = b.start_at(self.tip())
        if start is not None:
            links = self.links(int(start))
            bal = self.faucet_balance()
            for kind, newcomer, to, raw in b.to_pay(links, now()):
                if bal is None or raw > bal:
                    break                                      # unfunded (or unknown): they wait, nothing lost
                try:
                    if self.pay(kind, newcomer, to, raw):
                        bal -= raw
                except Exception as e:
                    log.warning(f"paying {kind} for newcomer {newcomer}: {e!r}")
        # confirm each payout from the faucet itself; one that did not land goes again with the SAME key
        tip = self.tip()
        for p in b.unconfirmed(tip) if tip else []:
            landed = self.post_paid(p["key"])
            if landed is None:
                continue                                       # the exec node did not answer: ask again next round
            b.confirm(p["ident"], landed, tip, None if landed else self.send(p["key"], p["to"], p["raw"], tip))

    def visitor(self, ip, day):
        return hashlib.blake2b(f"{self.salt}|{day}|{ip}".encode(), digest_size=12).hexdigest()


def make_app(judge):
    b = judge.book

    def preview(target):
        """The card a chat app draws for the link: title, line, image — and, for any human who lands here, a forward."""
        half = posts.nado(b.cfg["welcome_raw"])
        title = f"Get {half} NADO"
        line = f"Register your phone or computer through this link — and the friend who sent it gets {posts.nado(b.cfg['ref_bonus_raw'])} too. While stock lasts."
        e, t = html.escape, html.escape(target, quote=True)
        return web.Response(content_type="text/html", headers={"Cache-Control": "public, max-age=3600"}, text=(
            f'<!doctype html><html><head><meta charset="utf-8"><title>{e(title)}</title>'
            f'<meta property="og:type" content="website"><meta property="og:site_name" content="NADO">'
            f'<meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(line)}">'
            f'<meta property="og:image" content="{OG_IMAGE}"><meta property="og:image:width" content="1200">'
            f'<meta property="og:image:height" content="630"><meta property="og:url" content="{t}">'
            f'<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{e(title)}">'
            f'<meta name="twitter:description" content="{e(line)}"><meta name="twitter:image" content="{OG_IMAGE}">'
            f'<meta http-equiv="refresh" content="0;url={t}"></head><body><a href="{t}">{e(title)}</a></body></html>'))

    async def link(request):
        """The referral link: count the click, then forward to the wallet with the referrer. A malformed address still
        forwards (to the plain wallet) — a typo in a shared link must never strand the reader. A link-preview crawler gets
        the card's tags instead, uncounted."""
        code = request.match_info.get("code", "").strip().lower()
        if code.isdigit() and len(code) <= 9:
            addr = b.address_of(int(code)) or ""
        else:
            addr = code                                        # the long form /r/<address> — until the next reroll
        ok = bool(addr) and validate_address(addr, allow_reserved=False)
        if PREVIEW_BOTS.search(request.headers.get("User-Agent", "")):
            return preview(WALLET_URL + ("?ref=" + urllib.parse.quote(addr) if ok else ""))
        if ok and not _limited(request, "/r"):
            await asyncio.to_thread(b.click, addr, judge.visitor(_ip(request), posts.day_of(now())), now())
        raise web.HTTPFound(WALLET_URL + ("?ref=" + urllib.parse.quote(addr) if ok else ""),
                            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})

    async def info(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        bal = await asyncio.to_thread(judge.faucet_balance)
        fee = await asyncio.to_thread(judge.fee_balance)
        c = b.cfg
        # THE POOL IS THE FAUCET: fund it by sending NADO to the L1 address `faucet`. The operator key signs the payout calls
        # and pays their fee (MIN_TX_FEE each) — `judge_fee_raw` is what that address has left for it.
        return _json({"result": True, "pool_address": "faucet", "pool_balance_raw": int(bal or 0), "judge_address": judge.key["address"],
                      "judge_fee_raw": fee, "ref_bonus_raw": c["ref_bonus_raw"], "welcome_raw": c["welcome_raw"],
                      "ref_bonus_weekly_cap": c["ref_bonus_weekly_cap"],
                      "daily_budget_raw": c["daily_budget_raw"], "link_base": LINK_BASE, "totals": b.totals()})

    async def stats(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        a = request.query.get("address", "").strip().lower()
        if not validate_address(a, allow_reserved=False):
            return _json({"result": False, "reason": "address required"}, 400)
        code = b.code(a)
        if code is None:                                       # a number only for a registered device identity: one a
            acc = await asyncio.to_thread(judge.node_json, "/get_account?address=" + a)   # device, so numbers cannot be farmed
            code = b.code(a, assign=bool(acc and acc.get("registered") == 1))
        return _json(dict({"result": True, "address": a, "code": code}, **b.stats(a, now())))

    async def board(request):
        if _limited(request):
            return _json({"result": False, "reason": "too many requests"}, 429)
        if request.query.get("week") == "all":            # the all-time board: no week, nothing ends
            return _json({"result": True, "week": "all", "ends": 0, "rows": b.leaderboard(None)[:50]})
        try:
            week = int(request.query.get("week", posts.week_of(now())))
        except ValueError:
            week = posts.week_of(now())
        return _json({"result": True, "week": week, "ends": (week + 1) * posts.WEEK_S, "rows": b.leaderboard(week)[:50]})

    async def airdrop_claim(request):
        """POST {campaign, network, address, nado, signature} — a cross-network airdrop claim (ops/airdrop_verifier.py).
        The body is read as text, so a page can send it as text/plain: a simple request, no CORS preflight."""
        if _limited(request):
            return _json({"result": False, "reason": "too_many_requests"}, 429)
        try:
            d = json.loads(await request.text())
            assert isinstance(d, dict)
        except Exception:
            return _json({"result": False, "reason": "bad_request"}, 400)
        out = await asyncio.to_thread(judge.airdrop.claim, d.get("campaign"), d.get("network"), d.get("address"),
                                      d.get("nado"), d.get("signature"))
        return _json(dict(out, verifier=judge.key["address"]))

    app = web.Application(client_max_size=4096)
    app.add_routes([web.get("/r/{code}", link), web.get("/posts/info", info), web.get("/posts/stats", stats),
                    web.get("/posts/leaderboard", board), web.post("/posts/airdrop_claim", airdrop_claim)])
    return app


async def _loop(judge, every):
    while True:
        try:
            await asyncio.to_thread(judge.round)
        except Exception as e:
            log.warning(f"invite-and-earn round failed: {e}")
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
    log.info(f"invite & earn pays from the faucet, signed by {judge.key['address']}")
    app = make_app(judge)

    async def start(app_):
        app_["loop"] = asyncio.create_task(_loop(judge, a.every))
    app.on_startup.append(start)
    web.run_app(app, host="127.0.0.1", port=a.port)


if __name__ == "__main__":
    main()

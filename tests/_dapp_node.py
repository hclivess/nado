"""A node for the dapp walks: the page's REAL contract running in a throwaway ExecState, behind the same read endpoints the
exec node serves, so a click in a walk is EXECUTED and judged by the contract, not by a hand-written mock.

Why (2026-12-19, a player: "raising a farm does nothing in pets"; the operator: "i told you all dapps need e2e testing....
yet there is a hole like this"): the walks that existed mocked /exec/contract with storage typed by hand, so each one
covered the single action it was written for, and 29 of the 32 actions on the pets page were never clicked in a
browser. A walk against the real contract can click every action and read back what the contract did with it.

Used by tests/_dapp_walk.mjs. Not a test itself (the leading underscore keeps it out of scripts/run_tests.sh).

  python3 tests/_dapp_node.py --page pets --game pets --addr <the walker's address>
prints {"port": N} on its first line, then serves until killed. Besides the read endpoints:
  POST /__apply   {"who": addr, "blob": {...}}  applies one blob in its own block; replies {"result": "<apply_blob's>"}
  POST /__advance {"n": k, "secs": s}            advances k blocks (TIME moves 7 s a block), and TIME by s seconds more
  POST /__fund    {"who", "amount", "l1"?}        credits a second party's exec balance; "l1" (optional) sets its L1 balance
  --also game=CONST                              also deploys <game> under the cid this page's `const CONST` holds
  --also <page>:<game>                           also deploys <game> under static/<page>.js's CID (a second contract)
  GET  /exec/assets, /exec/asset                 the asset registry, as the exec node serves it
  GET  /__state                                  {cursor, storage} for assertions
  POST /__htlc    {"id": hid, "htlc": {...}}     an L1 HTLC as the counterparty left it, served at GET /get_htlc?id=
"""
import os
import sys
import tempfile
import shutil
import atexit
# NEVER THE LIVE NODE'S FILES (CLAUDE.md rule 4): HOME and both exec paths are assigned before any node import
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-dapp-node-")
atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
os.chdir(os.environ["HOME"])
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import argparse                                     # noqa: E402
import importlib                                    # noqa: E402
import json                                         # noqa: E402
import re                                           # noqa: E402
import threading                                    # noqa: E402
import time                                         # noqa: E402
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler   # noqa: E402
from urllib.parse import urlparse, parse_qs        # noqa: E402
from execnode.state import ExecState               # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--page", required=True)            # static/<page>.html and static/<page>.js
ap.add_argument("--game", required=True)            # execnode.games.<game>
ap.add_argument("--addr", required=True)
ap.add_argument("--exec-balance", type=int, default=1000 * 10**10)
ap.add_argument("--l1-balance", type=int, default=1000 * 10**10)
# a SECOND contract the page calls, filed under the cid a page hard-codes, exactly as the page's own contract is. Two forms,
# repeatable: game=CONST names a const in THIS page (dex.js: the OTC book at OTC_CID); page:game takes static/<page>.js's
# CID (land sells its titles on the NFT market: --also nft:nft deploys execnode.games.nft as static/nft.js's CID)
ap.add_argument("--also", action="append", default=[])
a = ap.parse_args()

GAME = importlib.import_module("execnode.games." + a.game)
PAGE_JS = open(os.path.join(ROOT, "static", a.page + ".js"), encoding="utf-8").read()
# the cid the PAGE hard-codes: the real contract is filed under it, so the page needs no change to be walked
# (or a FIXED-NAME contract such as "sovereign", code_codec.FIXED_CIDS)
CID = re.search(r'\bconst CID\s*=\s*"([0-9a-f]{32}|[a-z][a-z0-9_]{1,31})"', PAGE_JS).group(1)
DEPLOYER = "ndoDEPLOYERdappwalk"
LOCK = threading.Lock()

st = ExecState(os.environ["NADO_EXEC_STATE"])
st.cursor = 1000
st.block_ts = int(time.time())
st.block_hashes = {h: (h * 1_000_003 + 7) for h in range(0, 400000)}
st.beacons = {e: (e * 7_919_993 + 11) for e in range(0, 400000 // 60 + 10)}
code = GAME.build()
st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": getattr(GAME, "ABI", None) or {}, "nonce": "walk"},
              DEPLOYER, "deploy")
st.contracts[CID] = st.contracts.pop(st.contract_id(DEPLOYER, code, "walk"))
CIDS = {a.game: CID}
for _i, _spec in enumerate(a.also):
    if "=" in _spec:
        _g, _const = _spec.split("=", 1)
        _src = PAGE_JS
    else:
        _pg, _g = _spec.split(":", 1)
        _const = "CID"
        _src = open(os.path.join(ROOT, "static", _pg + ".js"), encoding="utf-8").read()
    _cid = re.search(r'\bconst ' + re.escape(_const) + r'\s*=\s*"([0-9a-f]{32})"', _src).group(1)
    _mod = importlib.import_module("execnode.games." + _g)
    _code = _mod.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": _code, "abi": getattr(_mod, "ABI", None) or {},
                   "nonce": "walk%d" % _i}, DEPLOYER, "deploy%d" % _i)
    st.contracts[_cid] = st.contracts.pop(st.contract_id(DEPLOYER, _code, "walk%d" % _i))
    CIDS[_g] = _cid
st.bridge[a.addr] = a.exec_balance
L1 = {a.addr: a.l1_balance}
_txn = [0]


def _big(v):
    """The wallet's encoding of a BigInt ({$big: "…"}) and plain numbers, as the integer the chain carries."""
    if isinstance(v, dict) and "$big" in v:
        return int(v["$big"])
    if isinstance(v, list):
        return [_big(x) for x in v]
    return v


def apply(who, blob):
    blob = {k: _big(v) for k, v in blob.items()}
    with LOCK:
        _txn[0] += 1
        st.cursor += 1                               # one block per action, as on the chain
        st.block_ts += 7
        return str(st.apply_blob(blob, who, "walk%08d" % _txn[0]))


PROTO = None


def protocol_js():
    global PROTO
    if PROTO is None:
        from ops import client_protocol
        r = client_protocol.render_js()
        PROTO = r if isinstance(r, bytes) else r.encode()
    return PROTO


CT = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
      ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
      ".woff2": "font/woff2", ".html": "text/html; charset=utf-8"}


class H(BaseHTTPRequestHandler):
    def log_message(self, *x):
        pass

    def _send(self, code, body, ctype="application/json"):
        if not isinstance(body, (bytes, bytearray)):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):   # the browser moved on mid-response (a navigation): not a failure
            pass

    def do_POST(self):
        u = urlparse(self.path)
        body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
        if u.path == "/__apply":
            return self._send(200, {"result": apply(body.get("who") or a.addr, body["blob"]), "cursor": st.cursor})
        if u.path == "/__fund":                        # setup: credit a (second) player's exchange balance
            with LOCK:
                who = body.get("who") or body.get("addr")
                st.bridge[who] = st.bridge.get(who, 0) + int(body.get("amount", body.get("exec", a.exec_balance)))
                if "l1" in body:                       # a seller or borrower who also acts on L1
                    L1[who] = int(body["l1"])
            return self._send(200, {"balance": str(st.bridge[who])})
        # setup: an L1 HTLC as another user left it (claimed, refunded, ...): the L1 is not this node, and a swap page
        # reads its NADO leg back through /get_htlc — this is the counterparty's L1 action, never a walked click
        if u.path == "/__htlc":
            with LOCK:
                HTLC[str(body["id"])] = body["htlc"]
            return self._send(200, {"ok": 1})
        if u.path == "/__advance":
            with LOCK:
                st.cursor += int(body.get("n", 1))
                st.block_ts += 7 * int(body.get("n", 1)) + int(body.get("secs", 0))
            return self._send(200, {"cursor": st.cursor, "block_ts": st.block_ts})
        return self._send(404, {})

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        p = u.path
        if p in ("/", "/index.html"):
            return self._send(200, open(os.path.join(ROOT, "static", a.page + ".html"), "rb").read(), CT[".html"])
        if p == "/protocol.js":
            return self._send(200, protocol_js(), CT[".js"])
        if p.startswith("/static/"):
            f = os.path.normpath(os.path.join(ROOT, p.lstrip("/")))
            if f.startswith(os.path.join(ROOT, "static")) and os.path.isfile(f):
                return self._send(200, open(f, "rb").read(), CT.get(os.path.splitext(f)[1], "application/octet-stream"))
            return self._send(404, b"", "text/plain")
        with LOCK:
            if p == "/__state":
                c = st.contracts.get(q.get("cid") or CID)
                return self._send(200, {"cursor": st.cursor, "storage": st.decode_view(c) if c else None,
                                        "bridge": {k: str(v) for k, v in st.bridge.items()},
                                        "abal": {k: {h: str(b) for h, b in v.items()} for k, v in st.abal.items()}})
            # the asset registry, in execnode.h_assets / h_asset's EXACT shapes (one asset comes WRAPPED in "asset")
            if p == "/exec/assets":
                out = []
                for aid, meta in sorted(st.assets.items()):
                    row = dict(meta, id=aid, supply=str(meta["supply"]), holders=len(st.abal.get(aid, {})))
                    if q.get("holder"):
                        bal = st.asset_balance(aid, q["holder"])
                        if not bal:
                            continue
                        row["balance"] = str(bal)
                    out.append(row)
                return self._send(200, {"assets": out, "cursor": st.cursor})
            if p == "/exec/asset":
                meta = st.assets.get(str(q.get("id") or ""))
                if meta is None:
                    return self._send(404, {"error": "no such asset"})
                row = dict(meta, id=str(q["id"]), supply=str(meta["supply"]))
                if q.get("holder"):
                    return self._send(200, {"asset": row, "holder": q["holder"],
                                            "balance": str(st.asset_balance(q["id"], q["holder"])), "cursor": st.cursor})
                return self._send(200, {"asset": row, "holders": {h: str(v) for h, v in st.abal.get(q["id"], {}).items()},
                                        "cursor": st.cursor})
            if p == "/exec/contract":
                c = st.contracts.get(q.get("cid", ""))
                if not c:
                    return self._send(404, {"error": "not found"})
                return self._send(200, {"cid": q["cid"], "deployer": c["deployer"], "methods": list(c["code"].keys()),
                                        "storage": st.decode_view(c), "runtime": "zkvm"})
            if p == "/exec/view":
                try:
                    args = json.loads(q.get("args", "[]"))
                except Exception:
                    args = []
                r = st.view(q.get("cid", ""), q.get("method", ""), args)
                return self._send(200, {"result": None if r is None else str(r)})
            # the asset registry (execnode.h_assets / h_asset), same shapes: a page that sells or shows assets (nft, land)
            if p == "/exec/assets":
                out = []
                for aid, meta in sorted(st.assets.items()):
                    if q.get("issuer") and meta["issuer"] != q["issuer"]:
                        continue
                    row = dict(meta, id=aid, supply=str(meta["supply"]), holders=len(st.abal.get(aid, {})))
                    if q.get("holder"):
                        bal = st.asset_balance(aid, q["holder"])
                        if not bal:
                            continue
                        row["balance"] = str(bal)
                    out.append(row)
                return self._send(200, {"assets": out, "cursor": st.cursor})
            if p == "/exec/asset":
                meta = st.assets.get(q.get("id", ""))
                if meta is None:
                    return self._send(404, {"error": "no such asset"})
                return self._send(200, {"asset": dict(meta, id=q["id"], supply=str(meta["supply"])),
                                        "holders": {h: str(v) for h, v in st.abal.get(q["id"], {}).items()}, "cursor": st.cursor})
            if p == "/exec/asset_history":           # the node-local index is not run here: answered as a node without it
                return self._send(200, {"asset": q.get("id"), "events": [], "indexed_from": None, "next_before": None,
                                        "cursor": st.cursor, "enabled": False})
            if p == "/exec/root":
                return self._send(200, {"cursor": st.cursor, "root": "00" * 32, "block_ts": st.block_ts})   # the SDK's chainNow()
            if p == "/exec/bridge":
                return self._send(200, {"balances": {k: str(v) for k, v in st.bridge.items()}, "withdrawals": {},
                                        "cursor": st.cursor})
            if p == "/exec/blockhash":
                hs = (q.get("heights") or q.get("height") or "").split(",")
                out = {}
                for h in hs:
                    if h.strip().lstrip("-").isdigit():
                        v = st.block_hashes.get(int(h)) if int(h) <= st.cursor else None
                        out[str(int(h))] = format(v, "x") if v is not None else None
                return self._send(200, {"cursor": st.cursor, "hashes": out})
            if p == "/exec/beacon":
                out = {}
                for e in (q.get("epochs") or "").split(",")[:64]:
                    if e.strip().isdigit():
                        v = st.beacons.get(int(e)) if (int(e) + 1) * 60 <= st.cursor else None
                        out[e] = format(v, "x") if v is not None else None
                return self._send(200, {"cursor": st.cursor, "beacons": out})
            if p == "/get_account":
                ad = q.get("address", a.addr)
                return self._send(200, {"address": ad, "balance": str(L1.get(ad, 0))})
            if p == "/get_htlc":                       # only what /__htlc set; an unknown lock is "not found", as on L1
                h = HTLC.get(q.get("id", ""))
                return self._send(200, {"htlc": h} if h else {"error": "not found"})
            if p == "/status":
                return self._send(200, {"latest_block_height": st.cursor})
        return self._send(200, {})


class Srv(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        pass                                         # the browser dropping a socket at teardown is not a finding


HTLC = {}
srv = Srv(("127.0.0.1", 0), H)
print(json.dumps({"port": srv.server_address[1], "cid": CID, "cids": CIDS}), flush=True)
srv.serve_forever()

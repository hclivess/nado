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
  POST /__advance {"n": k, "secs": s}            advances k blocks, and the TIME clock by s seconds more (deadlines)
  POST /__fund    {"who": addr, "amount": raw}    credits a second party's exec balance (a counterparty, an oracle)
  GET  /__state                                  {cursor, storage} for assertions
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
        self.wfile.write(body)

    def do_POST(self):
        u = urlparse(self.path)
        body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
        if u.path == "/__apply":
            return self._send(200, {"result": apply(body.get("who") or a.addr, body["blob"]), "cursor": st.cursor})
        if u.path == "/__advance":
            with LOCK:
                st.cursor += int(body.get("n", 1))
                st.block_ts += 7 * int(body.get("n", 1)) + int(body.get("secs", 0))
            return self._send(200, {"cursor": st.cursor, "block_ts": st.block_ts})
        if u.path == "/__fund":
            with LOCK:
                st.bridge[body["who"]] = st.bridge.get(body["who"], 0) + int(body.get("amount", 0))
            return self._send(200, {"balance": st.bridge[body["who"]]})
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
                return self._send(200, {"cursor": st.cursor, "storage": st.decode_view(st.contracts[CID])})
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
            if p == "/status":
                return self._send(200, {"latest_block_height": st.cursor})
        return self._send(200, {})


class Srv(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        pass                                         # the browser dropping a socket at teardown is not a finding


srv = Srv(("127.0.0.1", 0), H)
print(json.dumps({"port": srv.server_address[1], "cid": CID}), flush=True)
srv.serve_forever()

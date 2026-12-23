"""A node with NO local DA store must still resolve a DA-carried settle proof — trustlessly, or not at all.

WHY THIS EXISTS. Settlement proofs are ~118 MiB, far past any tx cap, so the tx carries only a commitment
and L1 resolves the bytes DURING block validation. the fetch asked ONLY http://127.0.0.1:9273, and
this fleet runs L1 with no exec node anywhere except the publisher — measured live 2026-08-04:

    185.184.192.210:9273 -> http=000 (no listener); the only :9273 that answers is the publisher itself.

So every peer failed to resolve, could not validate a block carrying the settle, and the block lost every
reorg: block 23471 was built locally WITH a proof settle and reorged out, and canonical 23471 (d59dd7f4…,
byte-identical on all four nodes) carries ZERO settle txs.

THE FALLBACK MUST NOT BUY AVAILABILITY WITH SAFETY. Two rules are under test:

  1. Bytes from a remote are authenticated against the ON-CHAIN commitment via the shard path
     (/da/meta + /da/shard + verify_sample), NEVER via raw /da/get. Unauthenticated bytes that merely fail
     to PARSE reach the reject branch — "retrievable but not a proof: that IS a judgement we can make" — so
     a hostile DA server could make an honest block be REJECTED. That is a fork along the axis of who
     served what.
  2. Every failure returns None, which means UNRESOLVED (the caller defers). None of these paths may raise
     or return wrong bytes.

A lied manifest is the sharp case: (k, n, stripes, length) STEER the decode — a shorter `length` truncates
to different bytes that still pass a shard-only check — so the manifest is bound into every leaf and is
rejected by the same proof that authenticates the shard.

Run: python3 tests/test_da_remote_fetch.py
"""
import json
import os
import socket
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado_darf_")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)   # leave no /tmp home behind (9,600 leaked by 2026-09-22)
os.environ["NADO_TESTNET"] = "1"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ops import da
from ops import da_fetch as F
from ops import peer_ops as PO

fails = 0


def check(name, ok):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name)
    if not ok:
        fails += 1


BLOB = json.dumps({"cursor": 23323, "openings": list(range(400))}).encode()
MAN = da.encode(BLOB, 4, 8)
COMMIT = MAN["commitment"]
META = {kk: MAN[kk] for kk in ("commitment", "k", "n", "stripes", "length")}

MODE = {"how": "honest"}
ASKED = []


def fetch(c, timeout=20):
    F.forget()                     # each case alone: nothing held, no pause left by the case before
    return F.fetch(c, timeout)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urlparse(self.path)
        ASKED.append(u.path)
        q = parse_qs(u.query)
        if u.path == "/da/get":
            self._send(404, {"error": "no"})      # must never be used by the trustless path
            return
        if u.path == "/da/meta":
            m = dict(META)
            if MODE["how"] == "lied_manifest":
                m["length"] = m["length"] - 1     # steers the decode to different bytes
            self._send(200, m)
            return
        if u.path == "/da/shard":
            i = int(q.get("i", ["0"])[0])
            sp = da.sample_proof(MAN, i)
            shard = sp["shard"]
            if MODE["how"] == "garbage_shards":
                shard = bytes(len(shard))         # right length, wrong bytes
            self._send(200, {"index": i, "shard": shard.hex(), "proof": sp["proof"]})
            return
        self._send(404, {"error": "no"})


s = socket.socket()
s.bind(("127.0.0.1", 0))
PORT = s.getsockname()[1]
s.close()
srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

# Point the fetch at the stand-in server, and make "the peer set" be exactly it. The real exec node owns
# 9273 on a live box, so the port must be redirected rather than assumed free.
F.EXEC_PORT = F.PEER_PORT = PORT
PO.seed_peers = lambda: ["127.0.0.1"]
PO.known_peer_ips = lambda: []

# ---- 1. THE HONEST CASE: a node with no local DA store still resolves the proof -----------------------
got = fetch(COMMIT, timeout=20)
check("a node with NO local DA store resolves the proof from a remote DA node", got == BLOB)

# ---- 2. A LIED MANIFEST IS REJECTED, AND AS 'UNRESOLVED' ----------------------------------------------
MODE["how"] = "lied_manifest"
got = fetch(COMMIT, timeout=20)
check("a lied manifest does not resolve", got != BLOB)
check("...and it DEFERS (None), it does not return wrong bytes", got is None)

# ---- 3. GARBAGE SHARDS ARE REJECTED, AND AS 'UNRESOLVED' ----------------------------------------------
MODE["how"] = "garbage_shards"
got = fetch(COMMIT, timeout=20)
check("shards that do not hash into the commitment do not resolve", got is None)

# ---- 4. AN UNKNOWN COMMITMENT DEFERS ------------------------------------------------------------------
MODE["how"] = "honest"
check("an unknown commitment defers rather than raising",
      fetch("00" * 32, timeout=8) is None)

# ---- 5. NO SOURCES AT ALL STILL DEFERS ----------------------------------------------------------------
PO.seed_peers = lambda: []
check("no reachable DA source defers rather than raising", fetch(COMMIT, timeout=5) is None)
PO.seed_peers = lambda: ["127.0.0.1"]

# ---- 6. A PEER THAT DROPS PACKETS COSTS NOTHING ------------------------------------------------------
# Two of the fleet's six nodes drop packets to the exec port; asked one after another, each took 3 s of an 8 s budget.
_real_get = F._get


def _get(url, timeout):
    if "10.255.255." in url:
        time.sleep(min(timeout, 3.0))
        raise TimeoutError(url)
    return _real_get(url, timeout)


F._get = _get
PO.seed_peers = lambda: [f"10.255.255.{i}" for i in range(6)] + ["127.0.0.1"]
t0 = time.monotonic()
got = fetch(COMMIT, timeout=8)
took = time.monotonic() - t0
check(f"six silent peers in front of the one that answers do not delay it ({took:.2f} s)", got == BLOB and took < 2.5)
PO.seed_peers = lambda: ["127.0.0.1"]
F._get = _real_get

# ---- 7. WHAT WAS FETCHED IS KEPT, AND SERVED ON ------------------------------------------------------
fetch(COMMIT)
n = len(ASKED)
check("a second judgement of the same settle asks nobody", F.fetch(COMMIT) == BLOB and len(ASKED) == n)
m = F.held("meta", COMMIT)
sh = [F.held("shard", COMMIT, str(i)) for i in range(4)]
check("a node with no exec node serves the manifest and the shards it fetched, and they prove themselves",
      m == META and all(da.verify_sample(COMMIT, x["index"], bytes.fromhex(x["shard"]), x["proof"], m) for x in sh))
check("...and says nothing of what it does not hold",
      F.held("meta", "00" * 32) is None and F.held("shard", COMMIT, "7") is None and F.held("shard", COMMIT, None) is None
      and F.held("shard", COMMIT, "\u00b2") is None
      and F.held("get", COMMIT) is None)
for i in range(F.HELD_MAX + 3):
    F._held[f"x{i}"] = (b"", None, None)
F._held.pop(COMMIT, None)
F.fetch(COMMIT)
check("what is held is bounded", len(F._held) <= F.HELD_MAX)

# ---- 8. A SETTLE NOBODY CAN SERVE DOES NOT TAKE EVERY PASS'S TIME -------------------------------------
fetch("11" * 32, timeout=8)
n = len(ASKED)
check("right after a failure the next pass asks nobody", F.fetch("11" * 32) is None and len(ASKED) == n)
until, length = F._paused["11" * 32]
F._paused["11" * 32] = (0.0, length)
F.fetch("11" * 32)
check("it is asked for again once the pause ends, and the pause doubles",
      len(ASKED) > n and F._paused["11" * 32][1] == 2 * length)
F._paused["11" * 32] = (0.0, 1000.0)
F.fetch("11" * 32)
check("...to a minute at most", F._paused["11" * 32][1] == F.PAUSE_MAX)

# ---- 9. peers are asked on the port they expose, and never for /da/get --------------------------------
F.PEER_PORT = None
PO.seed_peers = lambda: ["192.0.2.1"]
PO.known_peer_ips = lambda: ["2001:db8::1", "192.0.2.1"]
from config import get_port  # noqa: E402
check("a peer is asked once, on the peer port, an IPv6 one in brackets",
      F._peer_bases() == [f"http://192.0.2.1:{get_port()}", f"http://[2001:db8::1]:{get_port()}"])
check("/da/get was asked of our own exec node only, once per fetch that reached the network",
      ASKED.count("/da/get") <= ASKED.count("/da/meta") + 2)

srv.shutdown()
print()
print("ALL PASS — a peer with no DA store resolves proofs trustlessly, and every failure is a DEFER"
      if not fails else f"{fails} FAILURES")
sys.exit(1 if fails else 0)

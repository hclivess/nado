"""
The bytes behind a DA commitment, for L1's own judgement of a settlement proof (ops/transaction_ops._stwo_verdict).

fetch(commitment) returns the blob or None. None means "not here yet", never "invalid": the caller defers the block. That
is the whole design. A node that could not fetch has learned nothing about the block, so judging it would fork the fleet
along the axis of who happened to hold the data.

Order: what this node already fetched, its own exec node, then its peers.

INVARIANTS
- PEERS ARE ASKED ON THE PEER PORT. nado.da_proxy serves /da there on every node. The exec port (9273) is not open between
  nodes: this module's predecessor asked it, and two of the fleet's six nodes drop such packets, at three seconds each of
  an eight second budget.
- PEER BYTES COME AS SHARDS, NEVER AS /da/get. Each shard is checked against the commitment, and the manifest (k, n,
  stripes, length) is bound into every leaf, so the same check authenticates what steers the decode. Bytes from a peer's
  /da/get would arrive unproven, and bytes that merely fail to parse ARE a verdict, so a hostile peer could make this node
  refuse an honest block.
- WHAT WAS FETCHED IS KEPT AND SERVED ON (held). A node that accepted a block can then show its proof to the node it hands
  the block to, exec node or not; the proof is available wherever the block is. It also means a second judgement of one
  pooled settle (the verdict memo's key moves with the row sweeps) needs no network.
- ONE DEADLINE, AND A PAUSE AFTER A FAILURE. This runs inside validation, on the thread that merges the pool: a settle
  whose bytes nobody serves costs one attempt, then nothing until the pause ends (5 s, doubling to 60 s).
"""
import json
import os
import queue
import threading
import time
import urllib.request
from collections import OrderedDict
from urllib.parse import quote

from config import get_port, hostport
from ops import da, peer_ops
from ops.da_store import reconstruct_from

EXEC_PORT = int(os.environ.get("NADO_EXEC_PORT", "9273"))
PEER_PORT = None                  # None = this node's own port (every node of a network shares it); a test names one
HEAD_START = 1.5                  # seconds our own exec node has before peers are asked: it usually holds the bytes
HEDGE = 2.0                       # seconds a peer has before a second one is asked for the same shards
MAX_SOURCES = 16
MAX_N = 64                        # a manifest's n: bounds the shards a peer's claim can make us ask for
MAX_BODY = 64 * 1024 * 1024
HELD_MAX = 6
PAUSE_FIRST, PAUSE_MAX = 5.0, 60.0

_lock = threading.Lock()
_held = OrderedDict()             # commitment -> (blob, meta, {index: (shard, proof)}); bounded, newest last
_paused = {}                      # commitment -> (until, length)


def forget():
    """Drop everything held and every pause (tests)."""
    with _lock:
        _held.clear()
        _paused.clear()


def _get(url, timeout):
    with urllib.request.urlopen(url, timeout=max(0.2, timeout)) as r:  # nosec B310 # literal http:// to a peer/loopback host; redirects guarded process-wide (ops/outbound_guard.py)
        body = r.read(MAX_BODY + 1)
        if r.status != 200 or len(body) > MAX_BODY:
            raise ValueError("no such object here")
        return body


def _peer_bases():
    port = PEER_PORT or get_port()
    ips = [ip for ip in dict.fromkeys(list(peer_ops.seed_peers()) + list(peer_ops.known_peer_ips())) if ip]
    return [f"http://{hostport(ip, port)}" for ip in ips[:MAX_SOURCES]]


def _shards(base, c, meta, deadline):
    """{index: (shard, proof)} of k shards from one peer, each proven against the commitment, asked for in parallel: the
    first k (the systematic ones, whose decode is byte movement), then the rest for any that failed."""
    k, n = meta["k"], meta["n"]
    got, order, lock = {}, iter(range(n)), threading.Lock()

    def one():
        while time.monotonic() < deadline:
            with lock:
                i = next(order, None) if len(got) < k else None
            if i is None:
                return
            try:
                j = json.loads(_get(f"{base}/da/shard?c={quote(c, safe='')}&i={i}", deadline - time.monotonic()))
                shard = bytes.fromhex(j["shard"])
                if da.verify_sample(c, i, shard, j["proof"], meta):
                    with lock:
                        got[i] = (shard, j["proof"])
            except Exception:
                continue

    ts = [threading.Thread(target=one, daemon=True) for _ in range(k)]
    for t in ts:
        t.start()
    for t in ts:
        t.join(max(0.0, deadline - time.monotonic()))
    with lock:
        return dict(sorted(got.items())[:k])


def _pull(base, c, meta, deadline):
    pairs = _shards(base, c, meta, deadline)
    if len(pairs) < meta["k"]:
        return None
    return reconstruct_from(meta, [(i, s, p) for i, (s, p) in pairs.items()]), meta, pairs


def _meta(base, c, deadline):
    m = json.loads(_get(f"{base}/da/meta?c={quote(c, safe='')}", min(3.0, deadline - time.monotonic())))
    meta = {key: int(m[key]) for key in ("k", "n", "stripes", "length")}
    if not 1 <= meta["k"] <= meta["n"] <= MAX_N:
        raise ValueError("implausible manifest")
    return dict(meta, commitment=c)              # the commitment WE asked for, never the peer's claim


def _resolve(c, deadline):
    """(blob, meta, pairs) from whichever source delivers first, or None. meta and pairs are None from our own exec node,
    which serves its shards itself."""
    out = queue.Queue()

    def run(kind, base, fn, *args):
        def body():
            try:
                r = fn(*args)
            except Exception:
                r = None
            out.put((kind, base, r))
        threading.Thread(target=body, daemon=True).start()

    run("blob", None, lambda: (_get(f"http://127.0.0.1:{EXEC_PORT}/da/get?c={quote(c, safe='')}",
                                    deadline - time.monotonic()), None, None))
    waiting, ready, asked, next_pull = 1, [], False, 0.0
    ask_at = time.monotonic() + HEAD_START
    while True:
        now = time.monotonic()
        if now >= deadline:
            return None
        if not asked and (now >= ask_at or not waiting):
            asked = True
            for base in _peer_bases():
                run("meta", base, _meta, base, c, deadline)
                waiting += 1
        if ready and now >= next_pull:
            base, meta = ready.pop(0)
            run("blob", base, _pull, base, c, meta, deadline)
            waiting, next_pull = waiting + 1, now + HEDGE
        if asked and not waiting and not ready:
            return None
        wake = min([deadline] + ([] if asked else [ask_at]) + ([next_pull] if ready else []))
        try:
            kind, base, r = out.get(timeout=max(0.01, wake - time.monotonic()))
        except queue.Empty:
            continue
        waiting -= 1
        if kind == "meta" and r:
            ready.append((base, r))
        elif kind == "blob" and r:
            return r
        elif kind == "blob" and base:
            next_pull = 0.0                      # that peer could not deliver: the next one now


def fetch(commitment, timeout=8):
    """The blob behind `commitment`, or None when this node cannot get it yet. Never raises."""
    c = str(commitment)
    now = time.monotonic()
    with _lock:
        hit = _held.get(c)
        until, length = _paused.get(c, (0.0, 0.0))
    if hit:
        return hit[0]
    if now < until:
        return None
    try:
        r = _resolve(c, now + timeout)
    except Exception:
        r = None
    with _lock:
        if r is None:
            if len(_paused) >= 256:
                _paused.clear()
            length = min(PAUSE_MAX, length * 2 or PAUSE_FIRST)
            _paused[c] = (time.monotonic() + length, length)
            return None
        _paused.pop(c, None)
        _held[c] = r
        while len(_held) > HELD_MAX:
            _held.popitem(last=False)
    return r[0]


def held(what, commitment, index=None):
    """The JSON object nado.da_proxy answers /da/meta or /da/shard with from what this node fetched itself, or None."""
    with _lock:
        hit = _held.get(str(commitment))
    if not hit or not hit[1]:
        return None
    if what == "meta":
        return dict(hit[1])
    if what == "shard":
        for i, (shard, proof) in hit[2].items():
            if str(i) == str(index):             # the index is a stranger's query string: compared, never parsed
                return {"index": i, "shard": shard.hex(), "proof": proof}
    return None

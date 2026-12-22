"""The small pure decisions under fork choice and sync, each on its own: which heights two nodes can compare, which peer
may serve us, which tip is heaviest, when a differing majority is only lag."""
import _harness
HOME = _harness.isolate("nado-test-forkchoice-")
import io
import json
import logging
import os
import types
import urllib.request

from loops import consensus_loop as CL
from ops import fork_resolution as FR, peer_ops as PO

os.environ.pop("NADO_TESTNET", None)
T = _harness.Report()


# ---- the comparable window ------------------------------------------------------------------------------------------
def window(lo, hi):
    calls = []

    def agrees(h, attempts=8):
        calls.append(h)
        return True if lo <= h <= hi else None
    agrees.calls = calls
    return agrees


bad = []
for lo, hi in ((0, 1000), (600, 1000), (999, 1000), (0, 10), (300, 420), (1000, 1000)):
    a = window(lo, hi)
    h = FR._find_answerable(0, 1000, a)
    if h is None or not lo <= h <= hi:
        bad.append(("find", lo, hi, h)); continue
    if FR._lowest_answerable(0, h, a) != lo:
        bad.append(("lowest", lo, hi))
    if len(a.calls) > 100:
        bad.append(("cost", lo, hi, len(a.calls)))
T.check("a comparable height is found wherever the peers' window lies, and its lowest height exactly", not bad, bad)
T.check("no comparable height at all is None, never a guess", FR._find_answerable(0, 1000, window(5000, 6000)) is None)
T.check("a node ahead of everyone gets the highest height the peers hold",
        FR._highest_answerable(1000, 0, window(0, 777)) == 777)
T.check("peers silent at the floor too are no majority", FR._highest_answerable(1000, 0, window(5, 777)) is None)

# ---- who may serve us -----------------------------------------------------------------------------------------------
ok = lambda **k: PO.qualifies_to_sync(**{**dict(peer="p", peer_protocol=3, memserver_protocol=3, unreachable_list=[],
                                                peer_hash="h", required_hash="h"), **k})["result"]
T.check("a donor advertises exactly the chosen tip, is reachable, and speaks our protocol or a newer one",
        ok() and ok(peer_protocol=4) and not ok(peer_hash="x") and not ok(unreachable_list=["p"]) and not ok(peer_protocol=2))
near = ["10.1.0.%d" % i for i in range(PO.MAX_PEERS_PER_SUBNET)]
T.check("one IPv4 /16 fills up, its neighbour does not",
        not PO.subnet_diversity_ok("10.1.9.9", near) and PO.subnet_diversity_ok("10.1.9.9", near[1:])
        and PO.subnet_diversity_ok("10.2.0.1", near))
six = ["2001:db8:1:1::%x" % i for i in range(1, PO.MAX_PEERS_PER_SUBNET + 1)]
T.check("one IPv6 /64 fills up, the next /64 does not",
        not PO.subnet_diversity_ok("2001:db8:1:1:ffff::1", six) and PO.subnet_diversity_ok("2001:db8:1:2::1", six))
T.check("a malformed address is never admitted", not PO.subnet_diversity_ok("not-an-ip", []))

T.check("a majority waits for every answer", PO.get_majority({"a": "x", "b": None}) is None)
T.check("a tie has one winner whatever order the peers answered in",
        PO.get_majority({"a": "y", "b": "x"}) == PO.get_majority({"a": "x", "b": "y"}))
T.check("an empty or half-filled pool has no majority and reads as full agreement",
        CL.get_pool_majority({}) is None and CL.get_pool_majority({"a": "x", "b": None}) is None
        and CL.get_pool_percentage({}, "x") == 100 and CL.get_pool_percentage({"a": None}, "x") == 100)
T.check("a full pool is graded against its majority", CL.get_pool_percentage({"a": "x", "b": "y"}, "x") == 50)

# ---- what one peer tells us directly ----------------------------------------------------------------------------------
real = urllib.request.urlopen


def answer(body):
    def fake(url, timeout=None):
        if isinstance(body, Exception):
            raise body
        return io.BytesIO(body if isinstance(body, bytes) else json.dumps(body).encode())
    urllib.request.urlopen = fake


try:
    want, other = "a" * 64, "b" * 64
    answer({"block_hash": want}); good = PO.fetch_block_by_hash("1.2.3.4", want)
    answer({"block_hash": other}); wrong = PO.fetch_block_by_hash("1.2.3.4", want)
    answer(b"<html>"); junk = PO.fetch_block_by_hash("1.2.3.4", want)
    T.check("a block body counts only when it carries the hash we asked for",
            good == {"block_hash": want} and wrong is None and junk is None and PO.fetch_block_by_hash("1.2.3.4", "x") is None)
    got = []
    for body in ({"latest_block_weight": 7}, {"latest_block_weight": -1}, {"latest_block_weight": "9"}, {}, [], OSError("down")):
        answer(body); got.append(PO.peer_tip_weight("1.2.3.4"))
    T.check("a missing, negative or malformed weight is None, so it never reads as heavier", got == [7] + [None] * 5, got)
finally:
    urllib.request.urlopen = real


# ---- the heaviest tip -------------------------------------------------------------------------------------------------
def consensus(peers, our=("ours", 100)):
    """peers = {ip: (tip hash, advertised weight)}"""
    c = CL.ConsensusClient.__new__(CL.ConsensusClient)
    c.logger = logging.getLogger("t")
    c.memserver = types.SimpleNamespace(finalized_height=0, terminate=False, latest_block={
        "block_hash": our[0], "cumulative_weight": our[1], "block_timestamp": 0, "block_number": 9})
    c.status_pool = {p: {"latest_block_hash": h, "latest_block_weight": w, "transaction_pool_hash": "t",
                         "upcoming_block_hash": "next-" + h} for p, (h, w) in peers.items()}
    c.block_hash_pool = {}; c.transaction_hash_pool = {}; c.upcoming_block_hash_pool = {}
    c.rejected_tips = set(); c._tip_strikes = {}; c._tip_until = {}; c._peer_strikes = {}; c._peer_until = {}
    c._heavy_holders = {}; c._snap_pool_logged = set()
    return c


def heaviest(c):
    c.refresh_hashes()
    return c.heaviest_block_hash


T.check("weight decides, not the number of peers",
        heaviest(consensus({"a": ("light", 90), "b": ("light", 90), "c": ("heavy", 110)})) == "heavy")
T.check("our own tip competes, so a lighter fleet never moves us", heaviest(consensus({"a": ("light", 90)})) == "ours")
c = consensus({"a": ("heavy", 110), "b": ("next", 105)})
heaviest(c); c.reject_tip("heavy", donor_ip="a")
T.check("a tip nobody could serve is benched and the next heaviest is chosen", heaviest(c) == "next", c.heaviest_block_hash)
c._tip_until["heavy"] = 0
T.check("its bench ends, and the tip is considered again", heaviest(c) == "heavy")
c = consensus({"a": ("heavy", 110), "b": ("next", 105)})
c._peer_until["a"] = CL.time.monotonic() + 60
T.check("a benched peer's tip stays out whatever its hash is now", heaviest(c) == "next")
c._peer_until["b"] = CL.time.monotonic() + 60
T.check("with every peer benched and one of them heavier, the benches are released",
        heaviest(c) == "heavy" and not c._peer_until, c._peer_until)
c = consensus({"a": ("ours", 100), "b": ("other", 90), "c": ("ours", 100)})
c.refresh_hashes()
T.check("only peers on our own tip vote on the next block", c.upcoming_block_hash_pool == {"a": "next-ours", "c": "next-ours"}
        and c.majority_upcoming_block_hash == "next-ours", c.upcoming_block_hash_pool)
c.status_pool["d"] = {"latest_block_hash": "x"}           # mid-restart: no weight yet
T.check("a peer that advertises no weight is ignored, not an error", heaviest(c) == "ours" and "x" not in c.tip_weights)

# ---- lag or fork ------------------------------------------------------------------------------------------------------
from loops.message_loop import MessageClient
from ops import block_ops, kv_ops
chain = {n: "h%d" % n for n in range(1, 101)}
heights = {**{h: n for n, h in chain.items()}, "orphan": 99}
kv_ops.number_by_hash = lambda h: heights.get(h)
block_ops.get_block_hash_by_number = lambda n: chain.get(n)
block_ops.get_block = lambda h: {"block_number": heights[h]} if h in heights else None
m = MessageClient.__new__(MessageClient)
m.memserver = types.SimpleNamespace(latest_block={"block_number": 100})
lag = {h: m._tip_is_lag_not_fork(h) for h in ("h100", "h98", "h97", "orphan", "unknown", None)}
T.check("a majority tip on our chain and at most two back is lag; an orphan, an unknown or an older tip is not",
        lag == {"h100": True, "h98": True, "h97": False, "orphan": False, "unknown": False, None: False}, lag)

T.done("ALL PASS — fork choice compares only what both sides hold, and weight alone picks the tip")

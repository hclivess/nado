"""THREE MEASURED REORG DRIVERS, ONE CHECK EACH.

2026-09-13, from /root/nado/fork_diffs.jsonl (356 splits in three days) and the two stragglers:

  * 115 of 141 different-tx-set splits were a `tpm_ready` WE held and the peer did not — our own
    announcement, born in the same pass that built the block. A transaction that entered the pool through
    this node waits one slot before it is eligible for this node's own block (_held_back), whatever route it came by,
    and from 2026-12-19 a tx enters our block only when most of the same-tip view lists it (memserver.deferred).
  * 185.238.249.208 carried ITSELF in its peer list with no config ip, answered its own fork question,
    and sat BEHIND on an orphaned branch. A signed probe answer from our own key is not an answer
    (probe_block_hash_signed self_address).
  * 89.143.197.26/.28 refused the canonical 69056 as "already-mined" for months: tx-index rows left by an
    orphaned branch. A row naming a block that is not on our chain is residue and is dropped
    (_purge_index_residue).

Run: python3 tests/test_reorg_drivers.py
"""
import os, sys, tempfile, json, io

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado_rd_")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)   # leave no /tmp home behind (9,600 leaked by 2026-09-22)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import loops.core_loop as CL                  # noqa: E402
from loops.core_loop import CoreClient        # noqa: E402
import ops.peer_ops as PO                     # noqa: E402
import ops.block_ops as BO                    # noqa: E402

fails = []


def check(cond, label):
    print(("PASS  " if cond else "FAIL  ") + label)
    if not cond:
        fails.append(label)


class _Quiet:
    def __getattr__(self, _):
        return lambda *a, **k: None


class Stub:
    def __init__(self, tip):
        from memserver import MemServer
        self.memserver = MemServer.__new__(MemServer)
        self.memserver.latest_block = {"block_number": tip, "block_hash": "t%d" % tip}
        self.memserver.arrived = {}
        self.logger = _Quiet()
        self._held_back = CoreClient._held_back.__get__(self)
        self._purge_index_residue = CoreClient._purge_index_residue.__get__(self)


# ---------------------------------------------------------------- 1. arrived here, this slot -> wait
# 2026-12-17: EVERY arrival waits its slot, not only a tx born through us: 113 of ~130 differing txs in a week of splits
# were one outside validator's duty/tpm_ready reaching the mesh by gossip after their window had opened
s = Stub(tip=100)
from ops.address_ops import make_address
_R = make_address("00" * 32)
def tx(i, max_block=200): return {"txid": i, "recipient": _R, "min_block": 1, "max_block": max_block}

s.memserver.arrived = {"fresh": 100, "old": 98, "gossip": 100}
check(s._held_back(tx("fresh"), 101), "a tx that arrived at the current tip is held out of our block for this slot")
check(not s._held_back(tx("old"), 101), "one that arrived two tips ago is eligible")
check(s._held_back(tx("gossip"), 101), "a tx that arrived by gossip this slot waits too — the first node to hear it must not build it alone")
check(not s._held_back(tx("unknown"), 101), "a tx with no arrival record (restored pool) is not held")
# 2026-12-19: MOST OF THE SAME-TIP VIEW DECIDES, NOT ANY ONE PEER. ~11 of 15 relay rollbacks after the one-slot hold were
# one flexible duty tx straddling two heights: whichever reconcile saw ONE early listing built it (the union).
# _listed = (tip, {txid: same-tip peers listing it}, same-tip peers that answered); voters = us + those peers.
s.memserver._listed = ("t100", {"gossip": 4}, 5)
check(not s._held_back(tx("gossip"), 101), "a tx most same-tip peers list is built now, even if it reached us this slot")
s.memserver._listed = ("t100", {"gossip": 1}, 5)
check(s._held_back(tx("gossip"), 101), "a fresh tx ONE same-tip peer lists waits: one early listing no longer decides the block")
s.memserver._listed = ("t100", {"old": 1}, 5)
check(s._held_back(tx("old"), 101), "a tx WE list but most same-tip peers do not waits a slot too: the straddle is cut on both sides")
s.memserver._listed = ("t100", {"old": 2}, 5)
check(s._held_back(tx("old"), 101), "a tie defers (3 of 6 voters): deferring costs a block, including early costs a fork")
s.memserver._listed = ("t100", {"old": 3}, 5)
check(not s._held_back(tx("old"), 101), "a strict majority (4 of 6 voters) builds it")
s.memserver._listed = ("t100", {}, 0)
check(not s._held_back(tx("old"), 101) and s._held_back(tx("fresh"), 101),
      "with no same-tip answer we build exactly our own advertised set")
s.memserver._listed = ("t99", {"fresh": 5}, 5)
check(not s._held_back(tx("fresh", max_block=101), 101), "a tx at its last block is never held — the hold costs a block, never a life")
check(not s._held_back({"txid": "fresh", "recipient": "register", "max_block": 101}, 101), "nor an exact-landing tx: its one slot is the next block")
check(s._held_back(tx("fresh"), 101), "listings from peers on another tip count for nothing")
s.memserver._listed = ("t100", {}, 5)
check(not s._held_back({"txid": "old", "recipient": "register", "max_block": 101}, 101),
      "an exact-landing tx is built even when no peer lists it — the majority rule never kills a tx")
s.memserver.latest_block = {"block_number": 101, "block_hash": "t101"}
check(not s._held_back(tx("fresh"), 102), "...and the fresh one is eligible from the very next tip")
# the advertised set never echoes peers: a peer's listing must not make US advertise a tx, or the majority count
# would count one node's early listing again at every node that heard of it (the union by another road)
s.memserver.latest_block = {"block_number": 100, "block_hash": "t100"}
s.memserver._listed = ("t100", {"gossip": 5}, 5)
check(s.memserver.held_back(tx("gossip"), 101), "what we ADVERTISE depends on our own arrival record only, never on peers")

# ---------------------------------------------------------------- 2. our own signed answer is not an answer
class _Resp(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *a): return False
import urllib.request as _ur
saved_open = _ur.urlopen
def fake_open(url, timeout=0):
    return _Resp(json.dumps({"block_hash": "a" * 64, "address": "ME", "public_key": "pk", "signature": "sig", "as_of": 500}).encode())
_ur.urlopen = fake_open          # the probe's local alias resolves urlopen through this module at call time
try:
    r_self = PO.probe_block_hash_signed("1.2.3.4", 500, tip_hint=500, self_address="ME")
    check(r_self is None, "a claim signed by OUR OWN address is discarded, whatever IP served it")
    r_other = PO.probe_block_hash_signed("1.2.3.4", 500, tip_hint=500, self_address="SOMEONE_ELSE")
    check(isinstance(r_other, tuple) and r_other[0] == "a" * 64, "another node's claim still counts")
    r_none = PO.probe_block_hash_signed("1.2.3.4", 500, tip_hint=500)
    check(isinstance(r_none, tuple), "with no self_address the probe behaves exactly as before")
finally:
    _ur.urlopen = saved_open

# ---------------------------------------------------------------- 3. orphaned index rows are residue
rows = {
    "t_canon":   {"block_number": 90, "sender": "s", "recipient": "r"},   # in our block 90 -> keep
    "t_orphan":  {"block_number": 95, "sender": "s", "recipient": "r"},   # our block 95 does not carry it -> drop
    "t_future":  {"block_number": 120, "sender": "s", "recipient": "r"},  # above our tip -> drop
}
chain = {90: {"block_transactions": [{"txid": "t_canon"}]}, 95: {"block_transactions": [{"txid": "other"}]}}
deleted = []
class FakeKV:
    @staticmethod
    def tx_get(txid): return rows.get(txid)
    @staticmethod
    def tx_index_del(txid, block_number, sender, recipient): deleted.append((txid, block_number)); rows.pop(txid, None)
saved_kv, saved_gbn = CL.kv_ops, BO.get_block_number
CL.kv_ops = FakeKV
BO.get_block_number = lambda n: chain.get(n)
try:
    s = Stub(tip=100)
    dropped = s._purge_index_residue(["t_canon", "t_orphan", "t_future", "t_missing"])
    check(sorted(dropped) == ["t_future", "t_orphan"], f"rows naming a block not on our chain are dropped ({dropped})")
    check("t_canon" in rows, "a row whose block really carries the tx is kept — that IS a replay")
    check(sorted(x[0] for x in deleted) == ["t_future", "t_orphan"], "...and only those rows were deleted")
finally:
    CL.kv_ops, BO.get_block_number = saved_kv, saved_gbn

# ---------------------------------------------------------------- 4. blind index -> build nothing, judge nothing
import threading
s = Stub(tip=100)
s._tx_index_incomplete = CoreClient._tx_index_incomplete.__get__(s)
check(not s._tx_index_incomplete(), "no rebuild running and no marker -> the index is complete")
ev = threading.Event()
s._tx_reindex_thread = threading.Thread(target=ev.wait, daemon=True); s._tx_reindex_thread.start()
check(s._tx_index_incomplete(), "a running rebuild thread -> incomplete (build nothing, judge nothing)")
ev.set(); s._tx_reindex_thread.join(2)
from config import get_home                       # the node reads get_home()/index/, not $HOME/index/
marker = os.path.join(get_home(), "index"); os.makedirs(marker, exist_ok=True)
mfile = os.path.join(marker, "tx_reindex.json")
open(mfile, "w").write('{"next": 5}')
s._start_tx_reindex = CoreClient._start_tx_reindex.__get__(s)
check(s._tx_index_incomplete(), "a resumable rebuild marker on disk -> incomplete, even with no thread")
t = getattr(s, "_tx_reindex_thread", None)
check(t is not None, "...and the orphaned marker RESUMES the rebuild instead of freezing the node (185.100.232.5, 12 min)")
t.join(10)
check(not os.path.exists(mfile), "the resumed walk finishes and removes the marker (empty chain: nothing above next)")
check(not s._tx_index_incomplete(), "...and the index is complete again")

# ---------------------------------------------------------------- 4b. the walk commits per batch, not per row
# 185.100.232.5 (2026-09-13): one durable commit per tx row starved the core loop of the writer lock for 15+ min.
import ops.kv_ops as KV
from ops import account_ops as AO
fake_chain = {h: {"block_transactions": [{"txid": f"t{h}_{i}", "sender": "s", "recipient": "r"} for i in range(5)]}
              for h in range(0, 1000)}
saved_gbn2, saved_fin = BO.get_block_number, CL.get_finalized_height
BO.get_block_number = lambda n: fake_chain.get(n, False)
CL.get_finalized_height = lambda: 999
try:
    s = Stub(tip=999)
    s._start_tx_reindex = CoreClient._start_tx_reindex.__get__(s)
    open(mfile, "w").write('{"next": 0}')
    g0 = KV.write_generation()
    s._start_tx_reindex(); s._tx_reindex_thread.join(60)
    commits = KV.write_generation() - g0
    check(not s._tx_reindex_thread.is_alive(), "a 1,000-block walk (5,000 rows) finishes")
    check(commits <= 6, f"...in at most ceil(1000/{CL.TX_REINDEX_BATCH}) write txns, not one per row ({commits} commits)")
    check((KV.tx_get("t999_4") or {}).get("block_number") == 999, "...and the last row is readable")
    check(not os.path.exists(mfile), "...and the marker is gone")
finally:
    BO.get_block_number, CL.get_finalized_height = saved_gbn2, saved_fin

# ---------------------------------------------------------------- 5. at-most-once is strict at every height
# Gen 25 tolerated the replays its fleet had applied below TX_AT_MOST_ONCE_STRICT_HEIGHT (69056, 78078). From gen 26 that
# gate was block 1 — the tolerance could only ever fire for block 0, and a remote block is rebuilt at tip + 1 — so it
# was deleted with the gate after the betanet-8 reroll.
import protocol as _P
check(not hasattr(CoreClient, "_replay_tolerated") and not hasattr(_P, "TX_AT_MOST_ONCE_STRICT_HEIGHT"),
      "no replay tolerance and no strict-height gate are left")
_src = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "loops", "core_loop.py")).read()
check('if already_mined:\n            if remote:' in _src, "an already-mined tx in a remote block is refused, at any height")

print(("\nFAILED: " + "; ".join(fails)) if fails else "\nall checks passed")
sys.exit(1 if fails else 0)

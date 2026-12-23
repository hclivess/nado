"""
Registry snapshots (meta regsnap:<epoch>, ~10 kB an epoch) far behind finality leave the disk (#259). They travel in the
snapshot payload, so a node that merely deleted them would emit another snapshot_hash than its peers: the payload drops
them by a rule on the checkpoint height first (protocol.regsnap_floor, SNAPSHOT_REGSNAP_WINDOW_HEIGHT).

Pinned: below the gate nothing changes; from it a node that deleted and a node that kept emit the same payload; the
state root, full and incremental, does not move; the sweep is bounded, reads epochs as numbers, touches no other row, and
runs on an archive node; nothing within the root window or a rollback's reach goes.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tests import _harness

os.environ["HOME"] = _harness.isolate("nado-test-regsnap-prune-")
T = _harness.Report()

import protocol as P
from genesis import create_indexers

create_indexers()
from loops import history_duties as H
from ops import kv_ops
from ops import snapshot_ops as S

GATE, L, KEEP = P.SNAPSHOT_REGSNAP_WINDOW_HEIGHT, P.EPOCH_LENGTH, P.REGSNAP_RETENTION_EPOCHS

T.check("the gate is a checkpoint height", GATE % 1000 == 0 or GATE == 1, GATE)
T.check("below the gate every row is carried", P.regsnap_floor(GATE - 1) == 0)
T.check("from it the last 400 epochs are", P.regsnap_floor(GATE) == max(0, GATE // L - KEEP))
T.check("the kept rows reach far past the root window and any rollback",
        KEEP > S.ROOT_RETENTION_EPOCHS and KEEP * L > P.FINALITY_DEPTH * 100)

C = GATE + 2000
tip_epoch = C // L + 1
floor = P.regsnap_floor(C)
old = [1, 9, 10, 99, 999, floor - 1]                 # decimal keys: "999" sorts after "13000"
kept = [floor, floor + 1, tip_epoch - 70, tip_epoch - 1, tip_epoch]
reg = {"nado" + "a" * 45: {"bonded": 5}}
for e in old + kept:
    kv_ops.regsnap_put(e, reg)


def neighbours(txn):
    meta = kv_ops._dbs()["meta"]
    txn.put(b"epochw:%d" % (tip_epoch - 1), b"1", db=meta)       # the root window's reference epoch
    txn.put(b"epochw:1", b"1", db=meta)
    txn.put(b"regsnaq:1", b"x", db=meta)
    txn.put(b"regsnap:zz", b"x", db=meta)


kv_ops._write(neighbours)

before = S.read_state(os.environ["HOME"])
root = S.l1_state_root()
full_root = S.merkle_root(S._root_triples(before))
have = lambda: sorted(e for e in old + kept if kv_ops.regsnap_get(e) is not None)


class Node:
    archive = True
    memserver = property(lambda self: self)
    logger = type("Log", (), {"info": lambda *a: None, "error": lambda s, m: T.check("no error", False, m)})()
    _prune_registry_snapshots = next(c for c in vars(H).values()
                                     if isinstance(c, type) and "maybe_prune_history" in vars(c))._prune_registry_snapshots
    maybe_prune_history = next(c for c in vars(H).values()
                               if isinstance(c, type) and "maybe_prune_history" in vars(c)).maybe_prune_history


node, finalized = Node(), [GATE - 1]
H.get_finalized_height = lambda: finalized[0]
node.maybe_prune_history()
T.check("a node whose finalized height is below the gate deletes nothing", have() == sorted(old + kept))

T.check("a call deletes at most the rows it was given", kv_ops.prune_regsnap(floor, max_rows=2) == 2)
T.check("a floor of 0 deletes nothing", kv_ops.prune_regsnap(0) == 0)
finalized[0] = C
node.maybe_prune_history()
T.check("an archive node deletes the old rows and only those", have() == sorted(kept), have())
node.maybe_prune_history()
T.check("and looks no more until the next epoch", node._regsnap_pruned_to == floor)

after = S.read_state(os.environ["HOME"])
keys = {bytes(k) for n, k, _ in after if n == "meta"}
T.check("rows of other families stay", {b"epochw:1", b"regsnaq:1", b"regsnap:zz"} <= keys)
T.check("the state root does not move, incremental and from a full walk",
        S.l1_state_root() == root and S.merkle_root(S._root_triples(after)) == full_root)

T.check("a node that deleted and one that kept emit the same payload from the gate on",
        S._payload_triples(before, C) == S._payload_triples(after, C)
        and S.state_digest(before, C) == S.state_digest(after, C))
T.check("below the gate the payload still carries every row, as the chain's older snapshots do",
        len(S._payload_triples(before, GATE - 1000)) == len(S._payload_triples(before, None))
        and S.state_digest(before, GATE - 1000) != S.state_digest(after, GATE - 1000))
T.check("the last epochs' rows are in the payload",
        {b"regsnap:%d" % e for e in kept} <= {bytes(k) for n, k, _ in S._payload_triples(after, C) if n == "meta"})

T.done()

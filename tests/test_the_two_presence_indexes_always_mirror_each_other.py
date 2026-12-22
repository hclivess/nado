"""Presence is stored from both sides (recerts: address -> epoch, recert_by_epoch: epoch -> address) and every write
touches both. Until 2026-12-22 every boot re-copied one into the other, twice, in a write transaction, for chains older
than the second index; that is gone, so the writers alone must keep the two equal: a recert, its rollback, the retention
sweep and the sweep's rollback. A row in one only would make a leased miner absent, or keep a swept one present."""
import _harness
HOME = _harness.isolate("nado-test-presence-")
from genesis import create_indexers, make_folders  # noqa: E402
make_folders(); create_indexers()
from ops import kv_ops  # noqa: E402

T = _harness.Report()
A, B, C = ("ndo" + ch * 46 for ch in "abc")


def sides():
    def _do(txn):
        dbs = kv_ops._dbs()
        with txn.cursor(db=dbs["recerts"]) as c:
            one = {(bytes(k).decode(), kv_ops.un_be8(v)) for k, v in c}
        with txn.cursor(db=dbs["recert_by_epoch"]) as c:
            two = {(bytes(v).decode(), kv_ops.un_be8(k)) for k, v in c}
        return one, two
    return kv_ops._read(_do)


def same(name, want):
    one, two = sides()
    T.check(name, one == two == set(want), (one ^ two, one ^ set(want)))


rows = [(A, 1), (B, 1), (A, 5), (C, 7)]
for r in rows:
    kv_ops.recert_put(*r)
same("a recert lands in both", rows)
kv_ops.recert_put(A, 5)
same("a replayed recert adds nothing", rows)
T.check("both readers agree on who is present", kv_ops.recert_addresses_after(4) == {A, C}
        and [kv_ops.recert_latest(x) for x in (A, B, C)] == [5, 1, 7])
kv_ops.recert_del(C, 7)
same("a rolled back recert leaves both", rows[:3])
gone = kv_ops.recert_bucket_del(1)
T.check("the sweep names what it removed", sorted(gone) == [(A, 1), (B, 1)], gone)
same("a swept epoch leaves both", [(A, 5)])
for r in gone:
    kv_ops.recert_put(*r)
same("a rolled back sweep returns both", rows[:3])
create_indexers()
same("a restart changes no presence row", rows[:3])
T.check("a restart copies no presence index", not hasattr(kv_ops, "backfill_recert_by_epoch"))
T.done("ALL PASS — the two presence indexes always mirror each other")

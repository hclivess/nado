"""ONE READER DECIDES WHEN AN IDENTITY STOPS BEING PRESENT (kv_ops.live_until, #252).

The registry, the two rules that keep a device with its live identity and the wallet's preview of them each wrote the
rule out: newest recert plus its lease, unless an eviction voided that recert. Pinned on real rows:
  1. live through the last epoch of the lease, absent from the next one; an identity that never renewed is never live;
  2. an eviction ends it at once, and only a recert NEWER than the voided one brings it back;
  3. for every epoch around those edges, get_open_registry holds the identity exactly while live_until says it is live;
  4. nothing else reads the eviction floor on its own, so a sixth copy cannot appear unnoticed.
Run: python3 tests/test_one_reader_decides_when_an_identity_stops_being_present.py
"""
import _harness
HOME = _harness.isolate("nado-test-live-until-")
import os
import re
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import account_ops, kv_ops
from ops.account_ops import create_account

T = _harness.Report()
A = "ndo" + "a" * 43
B = "ndo" + "b" * 43
for a in (A, B):
    create_account(a, balance=0)
    kv_ops.account_set(a, "registered", 1)


def present(epoch):
    account_ops._open_reg_cache[0] = None
    return A in account_ops.get_open_registry(epoch)


def agree(name, lo, hi):
    wrong = [e for e in range(lo, hi) if present(e) != (e < kv_ops.live_until(A, e))]
    T.check(name, not wrong, wrong[:5])


T.check("an identity that never renewed is never live", kv_ops.live_until(A, 100) == -1 and not present(100))
R = 100
kv_ops.recert_put(A, R)
END = R + kv_ops.lease_of(A, R)
T.check("live until its newest recert plus that recert's lease", kv_ops.live_until(A, R) == END, (kv_ops.live_until(A, R), END))
T.check("present on the last epoch of the lease, absent on the next", present(END - 1) and not present(END))
agree("the registry and the reader agree on every epoch of the lease", R, END + 3)

EV = R + 3
kv_ops.devevict_set(A, [(EV, R)])
T.check("an eviction ends it at once", kv_ops.live_until(A, EV) == -1 and not present(EV))
T.check("...and not before the epoch it happened in", kv_ops.live_until(A, EV - 1) == END and present(EV - 1))
agree("the registry and the reader agree across an eviction", R, END + 3)
kv_ops.recert_put(A, EV + 1)
T.check("a recert newer than the voided one brings it back", kv_ops.live_until(A, EV + 1) > EV + 1 and present(EV + 1))
T.check("another identity is untouched", kv_ops.live_until(B, R) == -1)

readers = {}
for rel in ["nado.py"] + [os.path.join(d, f) for d in ("ops", "loops", "execnode") for f in os.listdir(os.path.join(_harness.ROOT, d)) if f.endswith(".py")]:
    n = len(re.findall(r"(?<!def )devevict_voided\(", open(os.path.join(_harness.ROOT, rel), encoding="utf-8").read()))
    if n:
        readers[rel] = n
T.check("only the reader and the dividend's past-epoch rebuild read the eviction floor",
        readers == {"ops/kv_ops.py": 1, "ops/dividend_ops.py": 1}, readers)
T.done("ALL PASS — one reader decides when an identity stops being present")

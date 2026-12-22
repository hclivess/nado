"""Finding the settled root costs the same on a chain with ten settlements and on one with ten thousand.

The walk runs inside every block's write transaction, once per claim it validates. It used to list every cursor ever
attested and recount the active settlers for each root it met; on 2026-12-22 that was a third of the relay's core
thread. Pinned here: the answers equal the plain definition (every cursor, every total recounted) on random histories,
two namespaces side by side; one walk counts the electorate once; and history below the answer is never read.

Run: python3 tests/test_the_settled_tip_walk_counts_the_electorate_once_and_reads_only_the_cursors_it_needs.py
"""
import os, tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): never the live node's HOME or exec files
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from ops import kv_ops, settlement_ops as SO
from protocol import B_MIN

FAILS = []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        FAILS.append(name)


def plain(ns, k, reg):
    """The definition: every attested cursor from the top, each root judged with its totals counted afresh."""
    out = []
    for cursor in reversed(kv_ops.settlement_cursors(ns)):
        roots = list(dict.fromkeys(r for _v, r in kv_ops.settlements_for_cursor(ns, cursor)))
        good = [r for r in roots if SO.settlement_justified(ns, cursor, r, reg)]
        if good:
            out.append((cursor, good[0]))
        if len(out) >= k:
            break
    return out


os.makedirs(kv_ops.env_path(), exist_ok=True)
rng = random.Random(20261222)
REG = {f"v{i}": {"bonded": B_MIN * (1 + i % 4), "bond_since": 0} for i in range(7)}
SO.get_bonded_registry = lambda: REG

# "aa" sorts before "ab": each namespace's first and last key has a neighbour that belongs to the other one
for ns in ("aa", "ab", "b"):
    for cursor in sorted(rng.sample(range(0, 5000), 60)) + [0]:
        for v in rng.sample(sorted(REG), rng.randint(1, 7)):
            root = rng.choice(["11", "11", "11", "22"]) * 32
            if not any(w == v for w, _r in kv_ops.settlements_for_cursor(ns, cursor)):
                kv_ops.settlement_put(ns, cursor, v, root)

for ns in ("aa", "ab", "b", "none"):
    down, c = [], kv_ops.settlement_cursor_below(ns)
    while c >= 0:
        down.append(c)
        c = kv_ops.settlement_cursor_below(ns, c)
    check(f"stepping down visits every cursor of {ns!r} once, highest first",
          down == kv_ops.settlement_cursors(ns)[::-1], down[:5])
    for k in (1, 3, 1000):
        check(f"the {k} highest justified roots of {ns!r} equal the plain definition",
              SO._justified_descending(ns, k) == plain(ns, k, REG))
    want = (plain(ns, 1, REG) or [(-1, None)])[0]
    check(f"latest_settled of {ns!r} is the first of them", SO.latest_settled(ns) == want)
check("some histories really had roots to refuse",
      len(SO._justified_descending("aa", 1000)) < len(kv_ops.settlement_cursors("aa")))

# an attestation inside the open write transaction is seen by the walk (the block's own settle)
with kv_ops.write_txn():
    for v in REG:
        kv_ops.settlement_put("aa", 6000, v, "33" * 32)
    check("a block's own settlement is seen inside its write transaction", SO.latest_settled("aa") == (6000, "33" * 32))

counted, read = [], []
_active, _rows = SO.active_settler_shares, kv_ops.settlements_for_cursor
SO.active_settler_shares = lambda ns, reg: counted.append(ns) or _active(ns, reg)
kv_ops.settlements_for_cursor = lambda ns, c: read.append(c) or _rows(ns, c)
kv_ops.settlement_cursors = lambda ns: (_ for _ in ()).throw(AssertionError("the walk listed every cursor in history"))
found = SO._justified_descending("aa", 3)
check("one walk counts the active settlers once", len(counted) == 1, counted)
check("nothing below the last root it returns is read", len(found) == 3 and min(read) == found[-1][0], (found, read))

print("ALL PASS" if not FAILS else f"{len(FAILS)} FAILED: {FAILS}")
sys.exit(1 if FAILS else 0)

"""Every game contract's view schema (ABI["_view"]) uses only keys ExecState.decode_view reads, so the storage a page
reads from /exec/contract is never silently empty.

Why (2026-12-19, found by the lend browser walk): lend's abi named its maps "fields" while decode_view read only "maps".
/exec/contract served lend's storage as {} on the live node, so the lend page showed no offers, no loans and no Collect
button to anyone, while the contract held the escrow. Nothing failed: an unknown schema key is simply not read.
Run: python3 tests/test_every_contract_view_schema_is_one_the_exec_node_decodes.py
"""
import os
import tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-view-schema-")   # assigned, never setdefault (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
os.chdir(os.environ["HOME"])
import glob                                                                  # noqa: E402
import importlib                                                             # noqa: E402
import sys                                                                   # noqa: E402
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from execnode.state import ExecState                                         # noqa: E402

# what decode_view reads; "fields" is the alias lend's deployed abi uses
READ = {"maps", "fields", "index", "indexes", "addr", "board", "board2", "board3", "board4"}
fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else "  [" + str(detail) + "]"))
    if not ok:
        fails += 1


seen = 0
for f in sorted(glob.glob(os.path.join(ROOT, "execnode", "games", "*.py"))):
    n = os.path.basename(f)[:-3]
    if n.startswith("_") or n in ("deploy", "redeploy"):
        continue
    v = (getattr(importlib.import_module("execnode.games." + n), "ABI", None) or {}).get("_view")
    if not v:
        continue
    seen += 1
    check(f"{n}: every _view key is one decode_view reads", set(v) <= READ, sorted(set(v) - READ))
    check(f"{n}: the schema names its maps (else every page read is empty)", bool(v.get("maps") or v.get("fields")))
check("the scan found the game contracts", seen >= 20, seen)

# the case itself: a lend offer, applied by the real contract, reads back through decode_view
from execnode.games import lend                                              # noqa: E402
st = ExecState(os.environ["NADO_EXEC_STATE"])
st.cursor, st.block_ts = 1000, 1_800_000_000
code = lend.build()
st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": lend.ABI, "nonce": "t"}, "ndoDEPLOYER", "d")
cid = st.contract_id("ndoDEPLOYER", code, "t")
LENDER = "ndoLENDERxx"
st.bridge[LENDER] = 10**15
r = st.apply_blob({"op": "call", "contract": cid, "method": "offer", "args": [42, 100 * 10**6, 20 * 10**6, 150 * 10**6, 86400],
                   "value": 100 * 10**10}, LENDER, "t1")
check("(setup) the lend contract accepts an offer", str(r).endswith("ok"), r)
view = st.decode_view(st.contracts[cid])
check("a lend offer is visible in the storage the page reads", view.get("ln", {}).get("42") and view.get("pr", {}).get("42") == 100 * 10**6,
      view)
check("...with its lender resolved back to the address", view.get("lr", {}).get("42") == LENDER, view.get("lr"))

print("\nALL PASS" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)

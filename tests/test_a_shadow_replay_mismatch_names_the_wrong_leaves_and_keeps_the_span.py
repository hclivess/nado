import os, sys, tempfile  # noqa: E401
_T = tempfile.mkdtemp(prefix="nado-test-replay-mismatch-")
os.environ["HOME"] = _T                                               # BEFORE any nado import (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(_T, "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(_T, "exec_da")
"""The settlement shadow's "the witness replay's root is not the transition's" fired on 3 of 12,142 live spans (#247,
2026-12-18) with nothing more than that sentence, and every time the span's stash had rotated out before anyone read it.
Pinned here: (1) the error names the half and the leaves the replay got wrong, and is silent about a half that agrees;
(2) the shadow keeps a failing span's two stashes, bounded to the newest KEEP_SPANS spans."""
import time  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tools"))

from execnode import exec_root_b2 as B2  # noqa: E402
from execnode import settle_b2 as SB  # noqa: E402
from execnode.state import ExecState  # noqa: E402
import settle_b2_shadow as SH  # noqa: E402

fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


A, B = "ab" * 25, "cd" * 25
pre = ExecState(os.path.join(_T, "st.json"))
pre.dividend[A] = 100
real = pre.clone()
real.dividend[A] = 40                                   # the transition moved two dividend balances
real.dividend[B] = 60
ka = B2.record_key(B2.T_DIV_BAL, A)
kb = B2.record_key(B2.T_DIV_BAL, B)

# the honest replay: exactly the transition's changes -> nothing to report
honest = {"kv": {}, "rec": {ka: B2.int_value(40), kb: B2.int_value(60)}}
check(SB._replay_mismatch(pre, real, honest).startswith("every changed leaf agrees"), "an agreeing replay reports no leaf")

# a replay that missed B's credit and wrote A wrong
bad = {"kv": {}, "rec": {ka: B2.int_value(41)}}
msg = SB._replay_mismatch(pre, real, bad)
check(msg.startswith("rec:") and "kv:" not in msg, "only the half that disagrees is named")
check(ka.hex()[:16] in msg and kb.hex()[:16] in msg, "the mis-valued and the missed leaf are both named")
check("missed or mis-valued 2" in msg, "the count of wrong leaves is right")

# a replay that changed a leaf the transition never touched
extra_k = B2.record_key(B2.T_DIV_BAL, "ef" * 25)
msg = SB._replay_mismatch(pre, real, {"kv": {}, "rec": {**honest["rec"], extra_k: B2.int_value(1)}})
check(extra_k.hex()[:16] in msg and "changed 1 it did not" in msg, "a leaf the replay invented is named")

# the shadow keeps a failing span's stashes, newest KEEP_SPANS spans only
src = os.path.join(_T, "state")
os.makedirs(src)
kept = os.path.join(_T, "kept")
for c in range(SH.KEEP_SPANS + 3):
    a, b = (os.path.join(src, f"exec_state.json~stash~default~{120 * c + 60 * i}.json") for i in (0, 1))  # disjoint spans: c -> (120c, 120c+60)
    for p in (a, b):
        with open(p, "w") as f:
            f.write("{}")
    SH.keep_failed(kept, a, b)
                                                        # the bound keeps the highest cursors
left = sorted(os.listdir(kept))
check(len(left) <= 2 * SH.KEEP_SPANS, f"at most {2 * SH.KEEP_SPANS} stashes are kept ({len(left)})")
newest = f"exec_state.json~stash~default~{120 * (SH.KEEP_SPANS + 2) + 60}.json"
check(newest in left, "the newest failing span's post stash is kept")
check("exec_state.json~stash~default~0.json" not in left, "the oldest is dropped")

print("FAILED: " + "; ".join(fails) if fails else "ALL OK")
sys.exit(1 if fails else 0)

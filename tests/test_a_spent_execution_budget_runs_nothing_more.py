"""A SPENT EXECUTION BUDGET RUNS NOTHING MORE (execnode/state.py; protocol.BLOCK_LEDGER_HEIGHT; 2026-12-24).

A block's VM steps are budgeted (EXEC_BLOCK_STEP_BUDGET, and EXEC_SENDER_STEP_SHARE of it per sender). Pinned here by
counting the runs the VM really makes, one block below the gate (every call ran, and only then was refused) and at it:
  1. once a sender's share is used up its further calls are refused without running, its value untouched;
  2. another sender still runs in the same block, until the block's budget is used up, and then nobody does;
  3. a call refused after its run counts, so refusals cannot be repeated for free;
  4. a deployment's constructor counts and is refused like a call;
  5. the next block starts afresh.
Run: python3 tests/test_a_spent_execution_budget_runs_nothing_more.py
"""
import _harness
HOME = _harness.isolate("nado-test-spent-budget-")
import os
os.environ["NADO_ALLOW_PYTHON_KERNELS"] = "1"
import tempfile
import protocol as P
from execnode import block_apply, zkvmasm, zkvm2
from execnode.state import ExecState

T = _harness.Report()
GATE = 4000
P.BLOCK_LEDGER_HEIGHT = GATE
LOOP = "movi r1 300\n movi r2 1\n loop:\n sub r1 r2\n jnz r1 @loop\n ret r0"
CODE = {"burn": zkvmasm.assemble(LOOP)}
CTOR = {"constructor": zkvmasm.assemble(LOOP), "m": zkvmasm.assemble("ret r0")}
m = {}
zkvm2.run(CODE, "burn", 1, [], {}, meter=m)
PER = m["gas"]
P.EXEC_SENDER_STEP_SHARE = 2 * PER + 1            # two calls fit a share, a third crosses it
P.EXEC_BLOCK_STEP_BUDGET = 8 * PER
WHO = ["mldsa44" + c * 42 for c in "abcdef"]


def fresh(h):
    st = ExecState(os.path.join(tempfile.mkdtemp(dir=HOME), "s.json"))
    st.cursor = h - 1
    for w in WHO:
        st.bridge[w] = 10 ** 6
    st.apply_blob({"op": "deploy", "code": CODE, "nonce": 1}, WHO[0], "d")
    st._block_steps, st._block_steps_by, st.runs = 0, {}, 0
    real = st._rt_run

    def counted(*a, **k):
        st.runs += 1
        return real(*a, **k)
    st._rt_run = counted
    return st, next(iter(st.contracts))


def calls(st, cid, who, n):
    return [st.apply_blob({"op": "call", "contract": cid, "method": "burn", "args": [], "value": 1}, who, f"{who[-1]}{st.runs}{i}")
            for i in range(n)]


st, cid = fresh(GATE - 1)
r = calls(st, cid, WHO[0], 10)
T.check("below the gate every call runs, and is refused after it", st.runs == 10 and "share" in r[-1], (st.runs, r[-1]))

st, cid = fresh(GATE)
r = calls(st, cid, WHO[0], 10)
T.check("at the gate the call that crosses the share is the last that runs", st.runs == 3, st.runs)
T.check("...the first two applied, the rest name the share", [x.endswith("-> ok") for x in r] == [True] * 2 + [False] * 8
        and all("share" in x for x in r[2:]), r)
T.check("...and the refused calls moved nothing", st.bridge[WHO[0]] == 10 ** 6 - 2, st.bridge[WHO[0]])
r = calls(st, cid, WHO[1], 1)
T.check("another sender still runs in the same block", r[0].endswith("-> ok") and st.runs == 4, r)
for w in WHO[2:]:
    calls(st, cid, w, 5)
T.check("the block runs at most its budget and the call that crossed it", st._block_steps <= 9 * PER and st.runs <= 9,
        (st._block_steps, st.runs))
n = st.runs
r = calls(st, cid, WHO[5], 3) + calls(st, cid, WHO[1], 1)
T.check("...then nobody runs", st.runs == n and all("budget exhausted" in x for x in r), r)

for h, ran in ((GATE - 1, 6), (GATE, 3)):
    st, cid = fresh(h)
    r = [st.apply_blob({"op": "deploy", "code": CTOR, "nonce": 10 + i}, WHO[0], f"c{i}") for i in range(6)]
    T.check(f"{'below' if h < GATE else 'at'} the gate {ran} of 6 constructors run", st.runs == ran, (st.runs, r[-1]))
T.check("...the refused deployment left no contract", len(st.contracts) == 1 + 3, len(st.contracts))

block_apply.begin({"": st}, GATE + 1)
r = calls(st, cid, WHO[0], 1)
T.check("the next block starts afresh", r[0].endswith("-> ok"), r)
T.done("ALL PASS — a spent execution budget runs nothing more")

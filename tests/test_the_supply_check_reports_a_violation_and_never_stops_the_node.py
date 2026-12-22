"""The conservation check (loops/validator_duties.maybe_check_invariants) runs on its interval, serves its verdict to
/invariants, says loudly what is violated, and cannot take the node down. The FFG refresh keeps the last finalized
checkpoint when it cannot compute a new one."""
import _harness
HOME = _harness.isolate("nado-test-supplycheck-")
from types import SimpleNamespace

import loops.validator_duties as VD
from ops import invariants, kv_ops
from protocol import EPOCH_LENGTH, INVARIANT_CHECK_BLOCKS

t = _harness.Report()
lines, seen, answer = {"error": [], "warning": []}, [], [None]


def check_all(accounts, totals, get_account, exec_state):
    seen.append(exec_state)
    if isinstance(answer[0], Exception):
        raise answer[0]
    return answer[0]


invariants.check_all = check_all
kv_ops.totals_get = lambda: {}


def node(height, accounting=None):
    n = VD.ValidatorDuties.__new__(VD.ValidatorDuties)
    n.logger = SimpleNamespace(error=lines["error"].append, warning=lines["warning"].append, info=lambda *_: None)
    n.memserver = SimpleNamespace(latest_block={"block_number": height}, invariant_report=None, ffg_finalized=60)
    n._exec_get = lambda path: accounting
    return n


H = INVARIANT_CHECK_BLOCKS * 3
answer[0] = (True, [{"name": "supply", "ok": True}])
n = node(H + 1)
n.maybe_check_invariants()
t.check("between two intervals nothing is scanned", not seen and n.memserver.invariant_report is None)
n = node(H, {"bridge_credited": 5, "pool_value": "7", "div_carry": None})
n.maybe_check_invariants()
t.check("the verdict is kept with its height", n.memserver.invariant_report == {"height": H, "ok": True, "checks": answer[0][1]} and not lines["error"])
t.check("the exec layer's totals reach the escrow checks", seen[-1].bridge == {"_total": 5} and seen[-1].pool_value == 7 and seen[-1].div_carry == 0)
node(H).maybe_check_invariants()
t.check("without an exec node the check is told so, not given zeros", seen[-1] is None)
answer[0] = (False, [{"name": "supply", "ok": True}, {"name": "bridge", "ok": False}])
n = node(H)
n.maybe_check_invariants()
t.check("a violation is an error naming the check that failed, and only that one",
        n.memserver.invariant_report["ok"] is False and len(lines["error"]) == 1 and "bridge" in lines["error"][0], lines["error"])
answer[0] = RuntimeError("disk")
n = node(H)
n.maybe_check_invariants()
t.check("a check that breaks is a warning and leaves no verdict", n.memserver.invariant_report is None and len(lines["warning"]) == 1)

asked = []
VD.ffg_finalized_checkpoint = lambda epoch: asked.append(epoch) or 120
n = node(EPOCH_LENGTH * 4 + 3)
n.update_ffg_and_attest()
t.check("the finalized checkpoint is refreshed for the tip's epoch", n.memserver.ffg_finalized == 120 and asked == [4], asked)


def broken(epoch):
    raise RuntimeError("no snapshot")


VD.ffg_finalized_checkpoint = broken
n = node(EPOCH_LENGTH * 4)
n.update_ffg_and_attest()
t.check("a refresh that fails keeps the last one", n.memserver.ffg_finalized == 60)
t.done("ALL PASS — the supply check speaks up and stays out of the way")

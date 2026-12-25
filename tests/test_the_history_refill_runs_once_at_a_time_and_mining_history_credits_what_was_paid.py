"""THREE SMALL PROMISES NOTHING CHECKED (#252).

  * loops/history_duties._fill_window_gaps: one refill at a time, and the rules gate is asked again when it ends, ALSO when
    it ends in an error: a memo left behind would keep the node waiting for bodies it already has.
  * ops/mining_history._credit: a block's row shows the cut its lane pays, and a block whose lane cannot be read is a gap,
    never a guess.
  * signatures._fallback: a node without the native signature kernel refuses to start and says how to build it.

Run: python3 tests/test_the_history_refill_runs_once_at_a_time_and_mining_history_credits_what_was_paid.py
"""
import os
import threading
from types import SimpleNamespace

import _harness
_harness.isolate("nado-test-refillonce-")
os.environ.pop("NADO_ALLOW_PYTHON_KERNELS", None)
import protocol as P                                                          # noqa: E402
import signatures                                                             # noqa: E402
from loops.history_duties import HistoryDuties                                # noqa: E402
from ops import mining_history as MH, mining_ops                              # noqa: E402

T = _harness.Report()

# 1. the refill launcher
go, calls = threading.Event(), []


def fill(lo, hi):
    calls.append((lo, hi))
    go.wait(10)
    return {"fetched": 3, "gaps": 1, "unfilled": 0}


node = SimpleNamespace(_rules_eval_memo="stale", logger=SimpleNamespace(warning=lambda m: None), _fill_window_gaps_now=fill)
start = HistoryDuties._fill_window_gaps
start(node, 10, 20)
first = node._window_fill_thread
start(node, 30, 40)
T.check("a second request while one runs starts nothing", node._window_fill_thread is first and node._window_fill_progress["lo"] == 10)
T.check("progress reads as unfinished meanwhile", node._window_fill_progress["done"] is False)
go.set(); first.join(10)
T.check("one fill ran", calls == [(10, 20)], calls)
T.check("its result is reported", node._window_fill_progress == {"lo": 10, "hi": 20, "fetched": 3, "gaps": 1, "unfilled": 0, "done": True},
        node._window_fill_progress)
T.check("the rules gate is asked again afterwards", node._rules_eval_memo is None)


def broken(lo, hi):
    raise OSError("disk")


node._fill_window_gaps_now, node._rules_eval_memo = broken, "stale"
hook, threading.excepthook = threading.excepthook, lambda a: None
start(node, 30, 40); node._window_fill_thread.join(10)
threading.excepthook = hook
T.check("a finished fill lets the next one start", node._window_fill_progress["lo"] == 30)
T.check("after an error the gate is asked again too", node._rules_eval_memo is None)
T.check("and it is not reported as done", node._window_fill_progress["done"] is False)

# 2. what a block credited
MH._BEACONS.clear(); MH._BEACONS[5] = "ab" * 32
reward, seen = 1_000_000_007, {}
for n in range(5 * P.EPOCH_LENGTH, 6 * P.EPOCH_LENGTH):
    who, lane, cut = MH._credit({"block_number": n, "block_reward": reward, "block_creator": "ndo1"})
    seen.setdefault(lane, set()).add((who, cut))
T.check("open and bonded blocks each show the producer's own cut",
        seen == {"open": {("ndo1", P.split_open_block_reward(reward)[0])}, "bonded": {("ndo1", P.split_bonded_block_reward(reward)[0])}}, seen)
T.check("the lane is the one the draw used",
        all(MH._credit({"block_number": n, "block_reward": 100, "block_creator": "x"})[1] == mining_ops.lane_of(n, "ab" * 32) for n in (300, 317, 359)))
keep, MH.epoch_beacon = MH.epoch_beacon, broken.__get__(0)
T.check("a block whose beacon is unreadable is a gap", MH._credit({"block_number": 9 * P.EPOCH_LENGTH, "block_reward": 1, "block_creator": "x"}) is None)
MH.epoch_beacon = keep

# 3. no native kernel, no node
try:
    signatures._fallback("module missing"); said = ""
except RuntimeError as e:
    said = str(e)
T.check("without the native kernel the node refuses, with the reason and the build script",
        "module missing" in said and "scripts/build_pq_native.sh" in said, said[:120])
script = os.path.join(_harness.ROOT, "scripts", "build_pq_native.sh")
T.check("the script it names exists", os.path.exists(script))
os.environ["NADO_ALLOW_PYTHON_KERNELS"] = "1"
T.check("only the explicit build switch permits the slow one", type(signatures._fallback("x")).__name__ == "_PurePyBackend")
T.done()

"""/status `jobs` names a node loop whose passes stop finishing (#98): it hangs, its thread dies, or every pass raises.

A loop that only LOOKS alive is the failure: its outputs stay on /status until something else notices. Pins: all four threads run
through loops/pass_loop.PassLoop under their own names; a finished pass counts, a raising one does not and the loop goes on;
a pass that never returns is named after the loop's limit and not before; a long catch-up that keeps taking rounds is not named;
and the exec tail counts only when its cursor moves or stands at the finalized block, never because it answered.

Run: python3 tests/test_a_node_loop_that_stops_finishing_passes_is_named.py
"""
import _harness
HOME = _harness.isolate("nado-test-loops-")
import threading                                                # noqa: E402
import time                                                     # noqa: E402
from types import SimpleNamespace                               # noqa: E402

from loops import pass_loop                                     # noqa: E402
from loops.consensus_loop import ConsensusClient                # noqa: E402
from loops.core_loop import CoreClient                          # noqa: E402
from loops.message_loop import MessageClient                    # noqa: E402
from loops.peer_loop import PeerClient                          # noqa: E402
from ops import jobs                                            # noqa: E402

T = _harness.Report()
jobs._show = lambda unit: {"load": "loaded", "state": "active", "result": "success"}
jobs.roles = lambda config: {"node", "exec"}


def problems():
    jobs.refresh({})
    return jobs.report()["problems"]


def age(name, seconds):
    """As if `seconds` had gone by since the job was last seen."""
    v = jobs.inner[name]
    v["since"] -= seconds
    if v["last_ok"]:
        v["last_ok"] -= seconds


loops = (CoreClient, ConsensusClient, PeerClient, MessageClient)
T.check("the four threads share one run loop", all(issubclass(c, pass_loop.PassLoop) and "one_pass" in vars(c) for c in loops))
T.check("each under its own name", len({c.loop_name for c in loops}) == 4 and None not in {c.loop_name for c in loops})
T.check("and none replaces it", not [c.__name__ for c in loops if "run" in vars(c)])


class Loop(pass_loop.PassLoop):
    loop_name, run_interval = "test loop", 0

    def __init__(self, act):
        super().__init__()
        self.daemon = True
        self.memserver, self.errors, self.act, self.passes = SimpleNamespace(terminate=False), [], act, 0
        self.logger = SimpleNamespace(error=self.errors.append, info=lambda line: None)

    def one_pass(self):
        self.passes += 1
        self.act(self)


def stop_after(n):
    def act(loop):
        loop.memserver.terminate = loop.passes >= n
    return act


real_sleep, pauses = time.sleep, []
pass_loop.time = SimpleNamespace(sleep=pauses.append)

jobs.inner.clear()
a = Loop(stop_after(3))
a.run()
T.check("a finished pass is recorded", a.passes == 3 and jobs.inner["test loop"]["last_ok"] and not problems(), jobs.inner)


def raising(loop):
    stop_after(3)(loop)
    raise ValueError("boom")


b = Loop(raising)
b.run()
T.check("a raising pass is logged and the loop goes on", b.passes == 3 and len(b.errors) == 3 and "boom" in b.errors[0], b.errors)
T.check("after a pause, whatever the loop's own pace", pauses[-3:] == [1, 1, 1], pauses)
T.check("and is not a finished pass", jobs.inner["test loop"]["last_ok"] is None, jobs.inner)
age("test loop", jobs.STALE_S + 1)
T.check("a loop whose every pass raises is named", any(p.startswith("test loop has not succeeded") for p in problems()), problems())



class DiesAtStart(Loop):
    loop_name = "loop that dies at start"

    def prepare(self):
        raise RuntimeError("no database")


jobs.inner.clear()
try:
    DiesAtStart(stop_after(1)).run()
except RuntimeError:
    pass
age("loop that dies at start", jobs.STALE_S + 1)
T.check("a thread that died before its first pass is named", any("dies at start" in p for p in problems()), problems())

jobs.inner.clear()
held = threading.Event()
c = Loop(lambda loop: held.wait() if loop.passes == 2 else None)
c.start()
for _ in range(500):
    if c.passes == 2:
        break
    real_sleep(0.01)
age("test loop", jobs.STALE_S - 30)
T.check("a slow pass within the limit is not named", not problems(), problems())
age("test loop", 31)
T.check("a pass that never returns is named", len(problems()) == 1 and "test loop" in problems()[0], problems())
c.progress()
T.check("a long pass that reports its steps is not", not problems(), problems())
c.memserver.terminate = True
held.set()
c.join(5)

T.check("the core has a longer limit than the rest", CoreClient.stale_s > PeerClient.stale_s == jobs.STALE_S)
rounds = _harness.core_source()
rounds = rounds[rounds.index("while self.memserver.emergency_mode and not self.memserver.terminate:"):][:200]
T.check("a catch-up reports every round", "self.progress()" in rounds, rounds)

jobs.inner.clear()
jobs.succeeded("nobody watches this")
T.check("a method called outside its thread adds no job", not jobs.inner, jobs.inner)

jobs.watch("exec tail", role="exec", stale_s=600)
jobs.exec_tail_seen(100, 200)
age("exec tail", 601)
jobs.exec_tail_seen(100, 201)
T.check("an exec node that answers with the same cursor is named", any("exec tail" in p for p in problems()), problems())
jobs.exec_tail_seen(101, 260)
T.check("one that is behind and moving is not", not problems(), problems())
age("exec tail", 601)
jobs.exec_tail_seen(101, 101)
T.check("nor one waiting at the finalized block", not problems(), problems())

T.done("ALL PASS: a loop that stops finishing passes is named")

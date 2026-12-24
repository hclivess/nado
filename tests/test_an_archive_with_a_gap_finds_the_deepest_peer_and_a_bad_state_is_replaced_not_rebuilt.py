"""Two repairs a node makes on its own. An archive node whose history does not reach genesis fills it from the peer that
reaches deepest (loops/history_duties._maybe_refill_archive); a state that reverting could not repair is replaced by a
snapshot of the heaviest chain, above the floor only (loops/chain_recovery._reanchor_after_failed_heal)."""
import _harness
HOME = _harness.isolate("nado-test-repair-")
import logging
from types import SimpleNamespace

import loops.chain_recovery as CR
import loops.history_duties as HD
from protocol import CHAIN_ID

t = _harness.Report()
log = logging.getLogger("t")
log.disabled = True

peers = {}


async def status(ip, logger=None):
    if isinstance(peers[ip], Exception):
        raise peers[ip]
    return peers[ip]


HD.get_remote_status = status
clock = [10_000.0]
HD.time = SimpleNamespace(time=lambda: clock[0])


def history(earliest, answers, archive=True):
    peers.clear()
    peers.update(answers)
    n = HD.HistoryDuties.__new__(HD.HistoryDuties)
    n.logger = log
    n.memserver = SimpleNamespace(earliest_block={"block_number": earliest, "block_hash": "aa"}, archive=archive, peers=list(answers))
    n.fills = []
    n._start_deep_fill = lambda source, *rest: n.fills.append((source, *rest))
    return n


here = lambda h: {"chain_id": CHAIN_ID, "earliest_block_height": h}
MESH = {"near": here(400), "deep": here(3), "same": here(500), "foreign": {"chain_id": "another chain", "earliest_block_height": 0},
        "silent": OSError("down"), "odd": {"chain_id": CHAIN_ID, "earliest_block_height": "?"}, "none": None}
n = history(500, MESH)
n._maybe_refill_archive()
t.check("the peer whose history reaches deepest on OUR chain is the source, from our earliest block down",
        n.fills == [("deep", [], 500, "aa")], n.fills)
n._maybe_refill_archive()
t.check("one attempt per interval", len(n.fills) == 1)
clock[0] += HD.ARCHIVE_REFILL_EVERY
n._deep_fill_thread = SimpleNamespace(is_alive=lambda: True)
n._maybe_refill_archive()
t.check("never two fills at once", len(n.fills) == 1)
n._deep_fill_thread = SimpleNamespace(is_alive=lambda: False)
n._maybe_refill_archive()
t.check("a gap that is still there is tried again", len(n.fills) == 2)
for name, node in (("a full history", history(0, MESH)), ("a rolling node", history(500, MESH, archive=False)),
                   ("no peer that reaches deeper", history(500, {"same": here(500)}))):
    node._maybe_refill_archive()
    t.check(f"{name} fills nothing", node.fills == [])
n = history(500, {})
n._maybe_refill_archive()
n.memserver.peers = ["deep"]
peers.update(MESH)
n._maybe_refill_archive()
t.check("an empty peer list at boot does not use up the interval", [f[0] for f in n.fills] == ["deep"], n.fills)

n = history(500, dict(MESH, claims=here(-5)))
for _ in range(5):
    clock[0] += HD.ARCHIVE_REFILL_EVERY
    n._maybe_refill_archive()
t.check("a peer that claims the deepest history and delivers nothing is asked last, not for ever",
        [f[0] for f in n.fills] == ["claims", "deep", "near", "claims", "deep"], [f[0] for f in n.fills])
n.memserver.earliest_block = {"block_number": 450, "block_hash": "bb"}
clock[0] += HD.ARCHIVE_REFILL_EVERY
n._maybe_refill_archive()
t.check("progress starts the choice afresh", n.fills[-1][0] == "claims", n.fills[-1])

now = [1000]
CR.get_timestamp_seconds = lambda: now[0]
r = CR.ChainRecovery.__new__(CR.ChainRecovery)
r.logger, r.memserver = log, SimpleNamespace(rollbacks=9)
r._last_reanchor_ts, r._fork_state_cache, r._state_heal = 0, "old verdict", {"depth": 4}
asked, donor, failed = [], [False], []
r.snapshot_bootstrap = lambda **kw: asked.append(kw) or donor[0]
r._rec_fail = lambda why, **kw: failed.append(why)
t.check("without a donor nothing about us changes, and the reason is kept for /status",
        r._reanchor_after_failed_heal() is False and r._state_heal and r._fork_state_cache and r.memserver.rollbacks == 9 and len(failed) == 1)
t.check("the import may not cross the finality floor", asked == [{"force_reanchor": True, "allow_below_floor": False}], asked)
donor[0] = True
t.check("peers are not asked again within the cooldown", r._reanchor_after_failed_heal() is False and len(asked) == 1)
now[0] += CR.REANCHOR_COOLDOWN
t.check("a new state starts with a clean verdict, heal window and rollback count",
        r._reanchor_after_failed_heal() is True and r._state_heal is None and r._fork_state_cache is None and r.memserver.rollbacks == 0)
t.done("ALL PASS — gaps are filled from the deepest peer, a bad state is replaced above the floor")

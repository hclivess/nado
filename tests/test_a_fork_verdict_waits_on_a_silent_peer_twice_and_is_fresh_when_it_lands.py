"""A FORK VERDICT WAITS ON A SILENT PEER TWICE, AND IS FRESH WHEN IT LANDS (2026-12-16).

After the 56e323c2 wave the relay held its own blocks 706291-706294 on a 4-deep split. It measured the fork
correctly (reorg, ancestor 706290) and still sat 17 minutes before rolling back:
  * every verdict took ~4 min: majority_hash waits for the slowest probe of each round, and one unreachable
    seed cost its full timeout (twice: hash_attest, then the get_block fallback) on each of ~57 rounds;
  * the verdict was cached under the time the measurement BEGAN, so a verdict slower than FORK_STATE_TTL_S was
    born expired and the emergency loop measured the same fork all over again (10:04:08, then 10:08:10).

Bound from the real CoreClient._fork_state and the real fork_resolution.resolve, with the network faked:
  1. a peer that never answers is dialled at most twice in one verdict, and the verdict is unchanged;
  2. a peer that answers is asked every round (only silence is skipped);
  3. the next verdict dials the silent peer afresh (the skip lives for one verdict, nowhere else);
  4. the cache is stamped when the verdict exists, so a slow verdict is reused within FORK_STATE_TTL_S.
Run: python3 tests/test_a_fork_verdict_waits_on_a_silent_peer_twice_and_is_fresh_when_it_lands.py
"""
import os, sys, tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado_fvsp_")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import loops.core_loop as CL                                       # noqa: E402
from loops.core_loop import CoreClient                             # noqa: E402
from ops import fork_resolution as FR                              # noqa: E402
from protocol import FORK_STATE_TTL_S                              # noqa: E402

fails = []


def check(cond, label):
    print(("PASS  " if cond else "FAIL  ") + label)
    if not cond:
        fails.append(label)


class _Quiet:
    def __getattr__(self, _):
        return lambda *a, **k: None


TIP, ANC = 706294, 706290
clock = [1_000_000]
calls = {}


def peer_hash(h):                     # the majority's chain: ours up to ANC, theirs above it
    return f"h{h}" if h <= ANC else f"x{h}"


class Stub:
    def __init__(self):
        self.memserver = type("M", (), {})()
        self.memserver.latest_block = {"block_number": TIP, "block_hash": f"h{TIP}"}
        self.memserver.peers = []
        self.memserver.ip = None
        self.logger = _Quiet()
        self._fork_state = CoreClient._fork_state.__get__(self)

    def _memo_probe(self, peer, h, tip):
        calls[peer] = calls.get(peer, 0) + 1
        clock[0] += 2                                   # every dial costs wall time, as it does live
        return (None, 0) if peer == "dead" else (peer_hash(h), 0)


import ops.peer_ops as PO, ops.block_ops as BO, ops.account_ops as AO   # noqa: E402
saved = (CL.get_config, CL.own_ips, CL.get_timestamp_seconds, PO.seed_peers, BO.get_block_hash_by_number,
         AO.get_hard_finality)
CL.get_config = lambda: {"ip": None}
CL.own_ips = lambda: set()
CL.get_timestamp_seconds = lambda: clock[0]
PO.seed_peers = lambda: ["dead", "a", "b", "c"]
BO.get_block_hash_by_number = lambda n: f"h{n}" if 0 <= n <= TIP else None
AO.get_hard_finality = lambda: TIP - 40
try:
    s = Stub()
    t0 = clock[0]
    state = s._fork_state()
    v = s._fork_state_cache[1]
    check(state == FR.REORG and v["ancestor"] == ANC, f"the verdict is the fork as it is: reorg, ancestor {ANC} ({v})")
    check(calls.get("dead", 0) <= 2, f"a peer that never answers is dialled at most twice in one verdict ({calls.get('dead')})")
    check(calls["a"] == calls["b"] == calls["c"] and calls["a"] > 2,
          f"every peer that answers is asked every round ({calls})")
    check(clock[0] - t0 > FORK_STATE_TTL_S, "(the faked verdict took longer than FORK_STATE_TTL_S, as the live one did)")
    check(s._fork_state_cache[0] == clock[0], "the cache is stamped when the verdict exists, not when it began")
    n = dict(calls)
    s._fork_state()
    check(calls == n, "...so the next ask inside FORK_STATE_TTL_S is served from it — no second measurement")

    clock[0] += FORK_STATE_TTL_S + 1
    calls.clear()
    s._fork_state()
    check(calls.get("dead", 0) >= 1, "the next verdict dials the silent peer afresh (the skip lives one verdict)")
finally:
    (CL.get_config, CL.own_ips, CL.get_timestamp_seconds, PO.seed_peers, BO.get_block_hash_by_number,
     AO.get_hard_finality) = saved

print(("\nFAILED: " + "; ".join(fails)) if fails else "\nall checks passed")
sys.exit(1 if fails else 0)

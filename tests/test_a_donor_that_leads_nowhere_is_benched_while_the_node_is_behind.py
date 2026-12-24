"""A node that is behind is never held by one donor whose tip leads nowhere.

BEHIND never rolls back and never benched a heavier tip, so a peer that advertised a huge weight, refused our tip and had
nothing usable below it stayed "the heaviest" for ever: the node dialled it every pass and asked nobody else. Naming a new
tip each pass also kept the refusal count at one.

Run: python3 tests/test_a_donor_that_leads_nowhere_is_benched_while_the_node_is_behind.py
"""
import os
import sys
import logging
from types import SimpleNamespace

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-behind-")
sys.path.insert(0, _harness.ROOT)

from loops import core_loop as CL                                        # noqa: E402

T = _harness.Report()
log = logging.getLogger("t")
log.disabled = True


def node(tip="ours"):
    n = CL.CoreClient.__new__(CL.CoreClient)
    n.logger = log
    n.memserver = SimpleNamespace(latest_block={"block_hash": tip, "block_number": 9})
    return n


n = node()
said = [n._behind_contradicted_by("a") for _ in range(5)]
T.check("one donor refusing our tip five times contradicts the verdict", said[:4] == [None] * 4 and "a" in said[4], str(said))
T.check("and the count then starts over", n._behind_contradicted_by("a") is None)
n = node()
T.check("three distinct donors do so at once",
        [bool(n._behind_contradicted_by(p)) for p in "abc"] == [False, False, True])
n = node()
for _ in range(4):
    n._behind_contradicted_by("a")
n.memserver.latest_block = {"block_hash": "moved", "block_number": 10}
T.check("a tip that moved is progress: nothing is held against the donors", n._behind_contradicted_by("a") is None)

# The branch itself, driven: the donor names a new tip every pass and nothing can be adopted from it.
src = _harness.core_source()
b = src[src.index("elif vstate == fork_resolution.BEHIND:"):]
b = b[:b.index("leaving the heavier tips unbenched")]
T.check("the count does not depend on what the donor advertises", "heaviest_block_hash" not in b[:b.index("_behind_contradicted_by(peer)")])
adopt, bench = b.index("self._adopt_heaviest_pairwise()"), b.index("self._reject_heaviest_tip()")
T.check("a tip nothing could be adopted from is benched, after adoption was tried", adopt < b.index("if adopted:\n") < bench)
T.check("the strike lands on the donor that refused us", "self._last_sync_donor_ip = peer" in b[adopt:bench])
T.check("a tip adoption already benched is not struck twice", "not in self.consensus.rejected_tips" in b[adopt:bench])
T.done()

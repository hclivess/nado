"""A REFUSED ROLL LEAVES THE NODE ON ITS OWN BRANCH, AND A FORK'S SEED IS RECORDED BEFORE THE ROLL (#252).

2026-08-23: a roll refused halfway left a node's tip on a height nobody chose, with production suppressed. The adoption of
a held branch learned to restore our own branch then; the deep catch-up (a majority branch longer than the staging cap)
kept its own copy of the roll without the restore until 2026-12-23. Both use CoreClient._roll_to. Driven for real:
  1. a roll lands exactly on the ancestor, with the measured span as its budget, capped by the hard backstop;
  2. refused at the first or at a later block, it ends on the tip it started from, and says so;
  3. the deep catch-up's roll does the same through _adopt_branch: escalates, on our own tip;
  4. the first divergent block of a held branch is recorded with both sides' transactions; an unusable one never raises.
Run: python3 tests/test_a_refused_roll_leaves_the_node_on_its_own_branch.py
"""
import _harness
HOME = _harness.isolate("nado-test-roll-")
import json
import os

os.makedirs(os.path.join(HOME, "nado"), exist_ok=True)
import protocol as P
import loops.core_loop as CL
from loops.core_loop import CoreClient

T = _harness.Report()


class Quiet:
    def __getattr__(self, _):
        return lambda *a, **k: None


def block(n, side="a", txs=()):
    return {"block_number": n, "block_hash": f"{side}{n}", "parent_hash": f"{side}{n - 1}", "block_transactions": list(txs)}


class Node:
    """The real roll, restore and forensics over a store of numbered blocks; `floor` refuses like a finality floor."""
    def __init__(self, tip, floor=0, cap=40):
        self.memserver = type("M", (), {})()
        self.memserver.latest_block = block(tip)
        self.memserver.max_rollbacks, self.memserver.rollbacks = cap, 7
        self.logger, self.floor, self.budgets, self.lowest, self.failed = Quiet(), floor, [], tip, []
        for name in ("_roll_to", "_reapply_local_branch", "_record_fork_seed", "_adopt_branch"):
            setattr(self, name, getattr(CoreClient, name).__get__(self))

    def _rollback_one_for_reorg(self, ancestor=None, budget=None):
        n = self.memserver.latest_block["block_number"]
        self.budgets.append((ancestor, budget))
        if n <= self.floor or self.memserver.rollbacks >= budget:
            return True
        self.memserver.latest_block = block(n - 1)
        self.memserver.rollbacks += 1
        self.lowest = min(self.lowest, n - 1)
        return False

    def produce_block(self, block, remote, remote_peer):
        self.memserver.latest_block = block
        return True

    def _rec_fail(self, why, **d):
        self.failed.append(why)

    def _rec(self, *a, **k):
        pass

    def _reject_heaviest_tip(self):
        self.failed.append("benched")

    @property
    def tip(self):
        return self.memserver.latest_block["block_hash"]


CL.get_block = lambda h: block(int(h[1:]), h[0]) if h else None

n = Node(120)
T.check("a roll lands exactly on the ancestor", n._roll_to(100) is True and n.tip == "a100", n.tip)
T.check("...one ancestor and one budget for every step", set(n.budgets) == {(100, 40)}, set(n.budgets))
n = Node(200)
T.check("a longer span gets the budget it needs", n._roll_to(120) is True and n.tip == "a120" and n.budgets[0][1] == 80, n.budgets[:1])
far = P.FINALITY_HARD_BACKSTOP + 50
n = Node(far)
T.check("the hard backstop caps the budget, and a roll that needs more is refused and undone",
        n._roll_to(0) is False and n.budgets[0][1] == P.FINALITY_HARD_BACKSTOP and n.tip == f"a{far}", (n.budgets[0], n.tip))
n = Node(120, floor=120)
T.check("refused at the first block: still on our tip", n._roll_to(100) is False and n.tip == "a120", n.tip)
n = Node(120, floor=110)
T.check("refused halfway: back on our tip", n._roll_to(100) is False and n.lowest == 110 and n.tip == "a120", (n.lowest, n.tip))

# the deep catch-up, through the real _adopt_branch: we share the donor's chain up to 100, its tip is further above that
# than the staging cap, so the walk ends without meeting a block of ours
HEAVY = 100 + P.FINALITY_HARD_BACKSTOP + P.EPOCH_LENGTH + 100
CL.get_block_hash_by_number = lambda h: f"a{h}"
from ops import peer_ops
peer_ops.probe_block_hash = lambda ip, h, port=None, timeout=None: f"a{h}" if h <= 100 else f"b{h}"


def deep(floor):
    node = Node(120, floor=floor)
    node.memserver.port = 9173
    node.consensus = type("C", (), {})()
    node.consensus.heaviest_block_hash = f"b{HEAVY}"
    node.consensus.status_pool = {"p1": {"latest_block_hash": f"b{HEAVY}", "latest_block_weight": 10 ** 9}}
    node._fork_state_cache = "verdict"
    node._fresh_ancestor_for_adoption = lambda anc: anc       # its own test: test_adopt_escalation_and_stale_verdict
    return node, node._adopt_branch(98)


n, r = deep(floor=0)
T.check("a deep catch-up rolls to the block both chains share, not to the stale verdict's, and hands over to forward sync",
        r is False and n.tip == "a100" and n.lowest == 100 and n._fork_state_cache is None, (r, n.tip, n.failed))
n, r = deep(floor=110)
T.check("a deep catch-up refused halfway escalates from our own tip, never from the middle",
        r is None and n.lowest == 110 and n.tip == "a120", (r, n.lowest, n.tip))

ours = [{"txid": "x" * 64, "recipient": "duty", "sender": "ndo_one", "max_block": 130, "min_block": 5}]
theirs = [{"txid": "y" * 64, "recipient": "transfer", "sender": "ndo_two", "max_block": 121}]
CL.get_block = lambda h: block(int(h[1:]), h[0], ours if h == "a102" else ())
n = Node(103)
n._record_fork_seed([block(101, "a"), block(102, "b", theirs), block(103, "b")], 100, "p9")
d = n.memserver.last_fork_diff
T.check("the seed is the first divergent block, not a later one", d["h"] == 102 and d["anc"] == 100 and d["src"] == "p9", d)
T.check("...with what each side had alone", d["only_ours"] == [["duty", None, "x" * 16, "ndo_one", "w", 28]]
        and d["only_theirs"] == [["transfer", None, "y" * 16, "ndo_two", "x", 19]], d)
rows = [json.loads(line) for line in open(os.path.join(HOME, "nado", "fork_diffs.jsonl"))]
T.check("...and on disk", rows == [d], rows)
n._record_fork_seed([None, {"block_number": "?"}], 100, "p9")
T.check("a branch that cannot be read never stops the recovery", True)
T.done("ALL PASS — a refused roll leaves the node on its own branch")

"""THREE STEPS THE CORE LOOP TAKES ON ITS OWN, DRIVEN FOR REAL (#252). Their tests pinned a copy of the rule or its source
text; these run the methods themselves.
  1. auto-vote: votes yes on a listed recipient's open proposals and nothing else, once an epoch, within its fee budget, and
     reports only a vote the pool took (until 2026-12-25 a refused vote was logged as cast);
  2. state checkpoints: at every interval; while the node offers none, far more often; a failed one never costs the block;
  3. the reconcile before a build: once per tip, silent when the mesh agrees, never in the way of the build."""
import _harness
HOME = _harness.isolate("nado-test-steps-")
from types import SimpleNamespace

import genesis
genesis.make_folders()
genesis.create_indexers()
import ops.account_ops as AO
import loops.block_pipeline as BP
import loops.validator_duties as VD
from loops.core_loop import CoreClient
from ops import kv_ops
from protocol import AUTO_COLLECT_MIN_RAW, AUTO_MIN_FEE_MULTIPLE, EPOCH_LENGTH, MIN_TX_FEE
from signatures import generate_keydict

T = _harness.Report()


class Log(list):
    def __getattr__(self, level):
        return lambda msg, *a, **k: self.append((level, str(msg)))

    def said(self, text):
        return [m for _lv, m in self if text in m]


# ---- 1. auto-vote ---------------------------------------------------------------------------------------------------
KEY, OTHER, LISTED = generate_keydict(), "ab" * 25, "cd" * 25
ME, TIP = KEY["address"], EPOCH_LENGTH * 10
bonded, balance = {ME: 5}, [10 ** 14]
AO.get_bonded_registry = lambda: bonded
VD.get_account = lambda a: {"balance": balance[0]}


def propose(pid, recipient, expiry=TIP + 5000):
    kv_ops.treasury_proposal_put(pid, {"recipient": recipient, "amount": 10 ** 10, "memo": "m", "nonce": pid, "expiry": expiry})


class Voter:
    def __init__(self, tip=TIP, takes=lambda tx: True, allow=("faucet", LISTED), on=True):
        self.sent, self.logger = [], Log()

        def merge(tx, user_origin=False):
            self.sent.append(tx)
            return {"result": True} if takes(tx) else {"result": False, "message": "pool said no"}
        self.memserver = SimpleNamespace(auto_vote=on, auto_vote_allow=list(allow), latest_block={"block_number": tip},
                                         address=ME, keydict=KEY, merge_transaction=merge)

    def run(self):
        VD.ValidatorDuties.maybe_auto_vote(self)
        return sorted(tx["data"]["spend"]["nonce"] for tx in self.sent)


propose("a-faucet", "faucet")
propose("b-listed", LISTED.upper())
propose("c-stranger", OTHER)
propose("d-lookalike", "faucet2")
propose("e-expired", "faucet", expiry=TIP - 1)
propose("f-paid", "faucet")
kv_ops.treasury_executed_put("f-paid")
propose("g-voted", "faucet")
kv_ops.treasury_vote_put("g-voted", ME, 5)
propose("h-others-vote", "faucet")
kv_ops.treasury_vote_put("h-others-vote", OTHER, 5)

want = ["a-faucet", "b-listed", "h-others-vote"]
v = Voter()
T.check("it votes on the listed recipients' open proposals and on nothing else", v.run() == want, str(v.sent)[:150])
T.check("each is a signed yes from the node's own account",
        all(t["recipient"] == "treasury_vote" and t["sender"] == ME and t["data"]["choice"] == "yes" and t.get("signature")
            for t in v.sent))
T.check("and reported once each", len(v.logger.said("Auto-vote: YES")) == 3, str(v.logger))
T.check("the same epoch is not voted twice", v.run() == want)
v.memserver.latest_block["block_number"] += EPOCH_LENGTH
T.check("the next epoch looks again", len(v.run()) == 6)

v = Voter(takes=lambda tx: tx["data"]["spend"]["nonce"] != "a-faucet")
v.run()
T.check("a vote the pool refused is reported as refused, with the reason, and not as cast",
        len(v.logger.said("Auto-vote: YES")) == 2 and len(v.logger.said("pool said no")) == 1, str(v.logger))

T.check("an empty list approves nothing", Voter(allow=()).run() == [])
T.check("switched off it does nothing", Voter(on=False).run() == [])
bonded.clear()
T.check("a node without bonded shares spends no fee on a weightless vote", Voter().run() == [])
bonded[ME] = 5
balance[0] = AUTO_COLLECT_MIN_RAW - 1
T.check("a node with dust keeps it", Voter().run() == [])
balance[0] = AUTO_COLLECT_MIN_RAW
budget = max(1, balance[0] // (MIN_TX_FEE * AUTO_MIN_FEE_MULTIPLE))
for i in range(budget + 3):
    propose(f"z{i:04d}", "faucet")
T.check(f"a burst of proposals costs at most the pass's budget ({budget})", len(Voter().run()) == budget)

# ---- 2. checkpoints ---------------------------------------------------------------------------------------------------
taken, have, fail = [], [], [False]
BP.snapshot_ops = SimpleNamespace(CHECKPOINT_INTERVAL=1000, list_checkpoint_heights=lambda: list(have))


def capture(height, block_hash, **k):
    if fail[0]:
        raise OSError("no space left")
    taken.append((height, block_hash))


BP.checkpoint_capture = SimpleNamespace(capture=capture)


def heights(rng):
    taken.clear()
    n = SimpleNamespace(memserver=SimpleNamespace(protocol=1, version="v"), logger=Log())
    for h in rng:
        BP.BlockPipeline.maybe_checkpoint_state(n, {"block_number": h, "block_hash": f"h{h}"})
    return [h for h, bh in taken if bh == f"h{h}"], n.logger


have[:] = [1000]
T.check("a node that offers a checkpoint takes one at each interval only", heights(range(1001, 3001))[0] == [2000, 3000])
have.clear()
T.check("a node that offers none takes one far sooner",
        heights(range(1001, 1001 + 2 * BP.CHECKPOINT_CATCHUP_EVERY))[0] == [1025, 1050])
T.check("never at genesis", heights([0])[0] == [])
fail[0] = True
got, log = heights([2000])
T.check("a failed checkpoint is reported and the block stands", got == [] and len(log.said("no space left")) == 1, str(log))

# ---- 3. the reconcile before a build ------------------------------------------------------------------------------------
asked, answer = [], [{}]


def reconcile(peers):
    asked.append(list(peers))
    if isinstance(answer[0], Exception):
        raise answer[0]
    return answer[0]


def built(tip, reply, node=None):
    node = node or SimpleNamespace(memserver=SimpleNamespace(reconcile_next_block_set=reconcile), logger=Log())
    node.memserver.latest_block, answer[0] = {"block_hash": tip}, reply
    CoreClient._reconcile_before_build(node, ["p1", "p2"])
    return node


n = built("t1", {"same_tip": 2, "agreed": 2, "fetched": 0})
T.check("a mesh that agrees is asked and stays quiet", asked == [["p1", "p2"]] and not n.logger)
built("t1", {"same_tip": 2, "agreed": 0}, n)
T.check("one tip is reconciled once", len(asked) == 1)
built("t2", {"same_tip": 2, "agreed": 1}, n)
T.check("the next tip again, and a disagreement is said", len(asked) == 2 and len(n.logger) == 1)
built("t3", {"fetched": 3, "same_tip": 1, "agreed": 1}, n)
T.check("so is a body it fetched", len(n.logger) == 2)
built("t4", TimeoutError("slow peer"), n)
T.check("a failing round never stops the build", len(n.logger.said("slow peer")) == 1)
T.done()

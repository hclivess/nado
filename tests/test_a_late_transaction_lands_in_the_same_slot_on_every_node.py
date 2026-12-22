"""A LATE TRANSACTION LANDS IN THE SAME SLOT ON EVERY NODE.

Measured 2026-12-22 on the relay's fork_diffs.jsonl: 97 of 128 split seeds in nine days differed by ONE transaction, nearly
always a duty that reached the fleet after its window had opened. It was eligible at every height, so the boundary it
arrived on decided the block, and the two rules that tried to settle it (hold an arrival one slot; follow most same-tip
peers) read what each node had SEEN, which differs per node. block_ops.lands_in_slot reads the tx and the height only.

Run: python3 tests/test_a_late_transaction_lands_in_the_same_slot_on_every_node.py
"""
import atexit, inspect, logging, os, random, shutil, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-late-slot-")
atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from ops import kv_ops                                                           # noqa: E402
kv_ops.init_env()
from ops.address_ops import make_address                                         # noqa: E402
from ops.block_ops import check_target_match, lands_in_slot, match_transactions_target   # noqa: E402
from protocol import LATE_TX_SLOT as K                                           # noqa: E402

log = logging.getLogger("t")
fails = []


def check(cond, label):
    print(("PASS  " if cond else "FAIL  ") + label)
    if not cond:
        fails.append(label)


def tx(i, lo, hi, to=make_address("00" * 32)):
    t = {"txid": f"{i:064x}", "sender": "s", "recipient": to, "max_block": hi, "fee": 1, "amount": 1, "timestamp": 1}
    if lo is not None:
        t["min_block"] = lo
    return t


built = lambda t, h: bool(match_transactions_target([t], h, log))
slots = lambda t, a, b: [h for h in range(a, b) if built(t, h)]

# ---- the slots
t = tx(1, 100, 400)
check(slots(t, 95, 100 + 3 * K + 1) == [100, 100 + K, 100 + 2 * K, 100 + 3 * K],
      "a flexible tx is built at min_block, then every LATE_TX_SLOT blocks")
check(slots(tx(2, 103, 400), 100, 110 + K)[0:2] == [103, 103 + K], "the slots are counted from the tx's own min_block")
short = tx(3, 100, 103)
check(slots(short, 95, 110) == [100, 101, 102, 103], "a tx with no later slot in its window may land at any height of it")
tail = tx(4, 100, 100 + 2 * K + 3)
check(slots(tail, 100 + K + 1, 100 + 3 * K) == [100 + 2 * K + i for i in range(4)],
      "...and after its last slot it lands at any height left, so waiting never expires it")
check(slots(tx(5, None, 4 * K), 1, 2 * K + 1) == [K, 2 * K], "a tx that signed no min_block has slots too")
check(slots(tx(6, None, 250, "register"), 200, 300) == [250], "an exact-landing tx keeps its one height")

# ---- builder policy, never validity
check(all(check_target_match([t], h, log) for h in range(100, 401)) and not check_target_match([t], 99, log),
      "a block carrying it at ANY height of its window stays valid (old blocks and older nodes)")

# ---- the property: a late tx splits the fleet only when it arrives around one of its own slots
rng = random.Random(7)
def splits(eligible, n=4000):
    """Six nodes hear a late tx within one second of each other; do they build it into the same block?"""
    bad = 0
    for _ in range(n):
        first = 100 + rng.random() * 200                      # in blocks, any phase
        heard = [first + rng.random() / 6.8 for _ in range(6)]
        lands = set()
        for at in heard:
            h = int(at) + 1                                   # the first block this node builds after hearing it
            while not eligible(h):
                h += 1
            lands.add(h)
        bad += len(lands) > 1
    return bad / n
late = tx(7, 100, 900)
every, slotted = splits(lambda h: True), splits(lambda h: lands_in_slot(late, h))
check(every > 0.08 and slotted < every / 5, f"late arrivals split {every:.1%} of the time at every height, {slotted:.1%} with slots")

# ---- nothing local may decide it again
src = inspect.getsource(lands_in_slot).split('"""')[2]
check(not any(w in src for w in ("time", "peer", "arriv", "self")), "the rule reads the tx and the height only")
ms = open(os.path.join(ROOT, "memserver.py")).read() + open(os.path.join(ROOT, "loops", "core_loop.py")).read()
check(not any(w in ms for w in ("def held_back", "def deferred", "self.arrived", "_listed")),
      "the arrival record and the peer vote are gone, not kept beside it")

print("\nFAILED: " + "; ".join(fails) if fails else "\nall checks passed")
sys.exit(1 if fails else 0)

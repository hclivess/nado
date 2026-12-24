"""A deposit, a swap and a block reward move exact amounts, and undoing them restores every byte.

The bridge deposit and the faucet donation are one branch of reflect_transaction, the two ways a swap ends are one
branch, both lanes of the block reward share one tail, and indexing one transaction is a batch of one (#252). Each is a
merge of code that was written twice, so what must stay true is stated here in amounts: who pays, who receives, what is
burned — and that the revert leaves the database byte for byte as it was. INVARIANT: a merge that changes an amount, an
escrow account or a stored field changes the state root, which is a fork.

Run: python3 tests/test_a_deposit_a_swap_and_a_block_reward_move_exact_amounts_and_undo_to_the_byte.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _harness
HOME = _harness.isolate("nado-test-moves-")
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{HOME}/nado/{d}", exist_ok=True)
import logging
logger = logging.getLogger("moves")
from genesis import create_indexers
create_indexers()

import protocol as P
from ops import kv_ops, reward_ops
from ops.account_ops import create_account, get_account, reflect_transaction

T = _harness.Report()
A, B, C = ("ndo" + c * 46 for c in "abc")
for a, n in ((A, 1_000_000), (B, 5), (C, 0)):
    create_account(a, balance=n)
WATCH = {"payer": A, "other": B, "producer": C, "bridge": P.BRIDGE_ESCROW, "swap": P.HTLC_ESCROW,
         "dividend": P.DIVIDEND_POOL, "treasury": P.TREASURY_ADDRESS}
if hasattr(P, "FAUCET_ESCROW"):
    WATCH["old faucet"] = P.FAUCET_ESCROW
for a in WATCH.values():
    get_account(a) or create_account(a, balance=0)


def dump():
    """Every row of every table, less the all-zero account rows: the state root skips those too, since an absent account
    reads the same (kv_ops.account_value_is_default)."""
    dbs = kv_ops._dbs()

    def _do(txn):
        return {(name, bytes(k), bytes(v)) for name, db in dbs.items() for k, v in txn.cursor(db=db)
                if not (name == "accounts" and kv_ops.account_value_is_default(bytes(v)))}
    return kv_ops._read(_do)


def balances():
    return {n: (get_account(a) or {}).get("balance", 0) for n, a in WATCH.items()}


def moved(name, do, want, extra=lambda: True):
    """`do(revert)` moves exactly `want` when applied; run backwards it restores the database. Leaves it applied."""
    rows, before = dump(), balances()
    do(False)
    after = balances()
    got = {n: after[n] - before[n] for n in after if after[n] != before[n]}
    T.check(f"{name}: moves exactly {want}", got == want and extra(), got)
    applied = dump()
    do(True)
    left = dump() ^ rows
    T.check(f"{name}: undone, every row is as it was", not left, [str(r)[:120] for r in list(left)[:4]])
    do(False)
    T.check(f"{name}: applied again, the same rows", dump() == applied)


def tx(kind, sender, amount=0, fee=0, data=None, txid=None):
    t = {"sender": sender, "recipient": kind, "amount": amount, "fee": fee, "txid": txid or kind * 3, "max_block": 10,
         "data": data or {}}
    return lambda revert: reflect_transaction(t, logger=logger, block_height=10, revert=revert)


ns = lambda: kv_ops.bridge_escrow_ns(P.DEFAULT_NS)
base = ns()
moved("bridge deposit", tx("bridge", A, 700, 3), {"payer": -703, "bridge": 700}, lambda: ns() == base + 700)
moved("faucet donation", tx("faucet", A, 90, 2), {"payer": -92, "bridge": 90}, lambda: ns() == base + 790)

for hid in ("h1", "h2"):
    moved(f"swap lock {hid}", tx("htlc_lock", A, 400, 1, {"claimant": B, "hashlock": "ab" * 32, "expiry": 100}, hid),
          {"payer": -401, "swap": 400}, lambda: kv_ops.htlc_get(hid)["status"] == "open")
moved("swap claimed", tx("htlc_claim", B, data={"htlc_id": "h1", "preimage": "cd" * 32}), {"other": 400, "swap": -400},
      lambda: (kv_ops.htlc_get("h1")["status"], kv_ops.htlc_get("h1")["preimage"]) == ("claimed", "cd" * 32))
moved("swap refunded", tx("htlc_refund", A, data={"htlc_id": "h2"}), {"payer": 400, "swap": -400},
      lambda: kv_ops.htlc_get("h2")["status"] == "refunded" and "preimage" not in kv_ops.htlc_get("h2"))

REWARD, H = 1_000_003, 5 * P.EPOCH_LENGTH + 7                # not divisible: the remainder has to land somewhere
produced = lambda: get_account(C).get("produced", 0)
inflow = lambda: kv_ops.dividend_inflow_get(5)
for lane, split in (("open", P.split_open_block_reward), ("bonded", P.split_bonded_block_reward)):
    own, dividend, treasury = split(REWARD)
    reward_ops.block_lane = lambda block, lane=lane: lane
    p0, i0 = produced(), inflow()
    moved(f"{lane} block reward",
          lambda revert: reward_ops.credit_block_reward({"block_number": H, "block_reward": REWARD, "block_creator": C},
                                                        logger, revert=revert),
          {"producer": own, "dividend": dividend, "treasury": treasury},
          lambda: own + dividend + treasury == REWARD and produced() == p0 + own and inflow() == i0 + dividend)

# --- one transaction indexed alone and in a batch write the same rows; indexing it again writes nothing
rows = dump()
kv_ops.tx_index_put("aa" * 32, 7, A, B)
alone = dump() - rows
kv_ops.tx_index_put("aa" * 32, 7, A, B)
T.check("a transaction indexed twice is stored once, under itself, its sender and its recipient",
        dump() - rows == alone and {r[0] for r in alone} == {"tx", "tx_by_sender", "tx_by_recipient"}, len(alone))
kv_ops.tx_index_del("aa" * 32, 7, A, B)
T.check("and removed without a trace", dump() == rows)
kv_ops.tx_index_put_many([("aa" * 32, 7, A, B)])
T.check("a batch of one writes the same rows", dump() - rows == alone)

T.done("ALL PASS — deposits, swaps and rewards move exact amounts and undo to the byte")

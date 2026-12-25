"""A payout out of escrow that is rolled back leaves no trace, and the same claim can then be paid once more.

A bridge exit, an unshield, a dividend collection and a cross-rollup delivery each burn a nullifier on L1. A reorg undoes
the block that burned it: a nullifier left behind would refuse the owner's claim on the winning branch for ever, and one
row more or less forks the state root. No test had ever run the four un-burning halves (measured 2026-12-25, #252).

Run: python3 tests/test_every_payout_out_of_escrow_is_undone_exactly_by_a_rollback.py
"""
import logging
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-payout-revert-")
sys.path.insert(0, _harness.ROOT)

import genesis                                                                       # noqa: E402
genesis.make_folders()
genesis.create_indexers()
from ops import kv_ops                                                               # noqa: E402
from ops.account_ops import create_account, get_account, reflect_transaction         # noqa: E402
from ops.snapshot_ops import read_state, state_fingerprint                           # noqa: E402
from protocol import BRIDGE_ESCROW, DEFAULT_NS, DIVIDEND_POOL, SHIELD_ESCROW         # noqa: E402

T = _harness.Report()
log = logging.getLogger("t")
log.disabled = True
OWNER, FRESH, FEE = "ndo_owner", "ndo_never_seen_before", 1000
for a, b in ((OWNER, 10_000), (BRIDGE_ESCROW, 700), (SHIELD_ESCROW, 700), (DIVIDEND_POOL, 700)):
    create_account(a, balance=b)
with kv_ops.write_txn():
    kv_ops.bridge_escrow_ns_add(DEFAULT_NS, 700)


def step(tx, revert):
    with kv_ops.write_txn():
        reflect_transaction(tx, log, block_height=9, revert=revert)


def state():
    return state_fingerprint()[0], sorted(map(repr, read_state()))


def claim(kind, addr, amount):
    return {"txid": "ab" * 32, "sender": OWNER, "recipient": kind, "amount": 0, "fee": 0,
            "data": {"addr": addr, "amount": amount, "nonce": "7"}}


CASES = [
    ("bridge_withdraw", BRIDGE_ESCROW, lambda a: kv_ops.bridge_nullifier_exists(DEFAULT_NS, a, "7")),
    ("unshield", SHIELD_ESCROW, lambda a: kv_ops.shield_nullifier_exists(a, "7")),
    ("dividend_withdraw", DIVIDEND_POOL, lambda a: kv_ops.dividend_nullifier_exists(a, "7")),
]
for kind, escrow, burned in CASES:
    # a part of the escrow, and ALL of it: a ledger that reaches zero is where a "0" row and an absent row part ways
    for amount, addr in ((300, OWNER), (700, OWNER), (700, FRESH)):
        what = f"{kind} of {amount} to {'a new account' if addr == FRESH else 'an account'}"
        tx = claim(kind, addr, amount)
        before, had = state(), (get_account(addr, create_on_error=False) or {}).get("balance", 0)
        step(tx, False)
        paid = state()
        T.check(f"{what}: pays the claimant out of the escrow and burns the claim",
                get_account(addr)["balance"] == had + amount and get_account(escrow)["balance"] == 700 - amount
                and burned(addr) and paid != before)
        step(tx, True)
        after = state()
        T.check(f"{what}: undone, the state is byte for byte what it was", after == before,
                str(sorted(set(after[1]) ^ set(before[1])))[:300])
        T.check(f"{what}: undone, the claim is open again", not burned(addr))
        step(tx, False)
        T.check(f"{what}: paid on the other branch, the state is the same as the first time", state() == paid)
        step(tx, True)

msg = {"txid": "cd" * 32, "sender": OWNER, "recipient": "xmsg", "amount": 0, "fee": FEE,
       "data": {"from_ns": "other", "message": {"seq": 3}}}
before = state()
step(msg, False)
T.check("a delivered message is marked, and its fee leaves the sender",
        kv_ops.xmsg_nullifier_exists("other", 3) and get_account(OWNER)["balance"] == 10_000 - FEE)
T.check("only that message of that rollup is marked",
        not kv_ops.xmsg_nullifier_exists("other", 4) and not kv_ops.xmsg_nullifier_exists(DEFAULT_NS, 3))
step(msg, True)
T.check("undone, the message can be delivered again and the state is what it was",
        not kv_ops.xmsg_nullifier_exists("other", 3) and state() == before)
T.done()

"""ONE BLOCK'S DRAWS ARE COUNTED OVER THE WHOLE BLOCK (protocol.BLOCK_LEDGER_HEIGHT; 2026-12-24).

Each transaction is validated against the parent state, so what the OTHER transactions of the block take is invisible to
it. Pinned here, one block below the gate (the old rule, so history replays) and at it:
  1. a withdraw and a slash that together exceed an account's stake are not one block, in either order; one that fits is;
  2. an unbond request beside them moves nothing and is never what refuses them;
  3. a name is paid or changes hands in one block, never both, in either order; the refused one fits the next block;
  4. several treasury payouts of one block are covered by the treasury's balance;
  5. a treasury approval counts at most the stake its voter holds now, and none once the voter is no longer staking;
  6. a refused transaction changes nothing in the running totals.
Run: python3 tests/test_one_blocks_draws_are_counted_over_the_whole_block.py
"""
import os
import _harness
HOME = _harness.isolate("nado-test-block-ledger-")
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{HOME}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()

import protocol as P
from ops import kv_ops, transaction_ops as TX
from ops.account_ops import create_account
from ops.settlement_ops import treasury_approving, treasury_justified

T = _harness.Report()
GATE = 5000
P.BLOCK_LEDGER_HEIGHT = GATE
B = P.B_MIN
PEN = P.SLASH_BOND_PENALTY

create_account("staker", balance=10 * B, bonded=2 * PEN)
create_account("payer", balance=10 * B)
create_account(P.TREASURY_ADDRESS, balance=1000)
kv_ops.alias_put("somename", "owner")
create_account("owner", balance=10 * B)
TX.resolve_slash = lambda data, h=None: ("staker", 1) if data.get("evidence") else None   # the proof itself is not under test

SLASH = {"sender": "payer", "recipient": "slash", "amount": 0, "fee": 0, "data": {"evidence": 1}}
UNBOND = {"sender": "staker", "recipient": "unbond", "amount": 2 * PEN, "fee": 0}


def withdraw(n):
    return {"sender": "staker", "recipient": "withdraw", "amount": 0, "fee": 0, "data": {"amount": n}}


def fits(txs, h):
    try:
        TX.validate_all_spending(txs, h)
        return True
    except AssertionError:
        return False


for name, order in (("", lambda x: x), (" (other order)", lambda x: x[::-1])):
    over = order([withdraw(2 * PEN), SLASH])
    T.check("below the gate a withdraw of all stake and a slash are one block" + name, fits(over, GATE - 1))
    T.check("at the gate they are not" + name, not fits(over, GATE))
    T.check("a withdraw that leaves room for the slash is" + name, fits(order([withdraw(PEN), SLASH]), GATE))
    T.check("...an unbond request beside them changes nothing" + name, fits(order([withdraw(PEN), SLASH, UNBOND]), GATE))
    pay = {"sender": "payer", "recipient": "somename", "amount": 5, "fee": 1}
    for op in ("transfer", "unregister", "buy"):
        chg = {"sender": "owner", "recipient": "alias", "amount": 0, "fee": 1, "data": {"op": op, "name": "somename", "to": "x"}}
        T.check(f"below the gate a name is paid and changes hands ({op}) in one block" + name, fits(order([pay, chg]), GATE - 1))
        T.check(f"at the gate it is one or the other ({op})" + name, not fits(order([pay, chg]), GATE))
        T.check(f"...and each alone is a block ({op})" + name, fits([pay], GATE) and fits([chg], GATE))
lst = {"sender": "owner", "recipient": "alias", "amount": 0, "fee": 1, "data": {"op": "list", "name": "somename", "price": 9}}
T.check("a name put up for sale is still paid in the same block", fits([pay, lst], GATE) and fits([lst, pay], GATE))
T.check("two payments to one name are one block", fits([pay, dict(pay)], GATE))


def payout(n):
    return {"sender": "payer", "recipient": "treasury_execute", "amount": 0, "fee": 1, "data": {"spend": {"amount": n}}}


T.check("below the gate payouts are not summed", fits([payout(600), payout(600)], GATE - 1))
T.check("at the gate payouts beyond the treasury are not one block", not fits([payout(600), payout(600)], GATE))
T.check("...payouts it covers are", fits([payout(600), payout(400)], GATE))

L = TX.SpendingLedger(GATE)
L.add(SLASH)
for bad in (withdraw(2 * PEN), withdraw(PEN + 1)):
    try:
        L.add(bad)
        T.check("a refused transaction is refused", False)
    except AssertionError:
        pass
L.add(withdraw(PEN))
T.check("a refused transaction leaves the running totals as they were", True)

# 5. the treasury vote: three stakers of four approved, then two of them moved their stake to new accounts
EPOCH = 1000
AGED = 1                                                  # bond_since: long ago
reg = {f"v{i}": {"bonded": 3 * B, "bond_since": AGED} for i in range(4)}
PID = "ab" * 32
for i in range(3):
    kv_ops.treasury_vote_put(PID, f"v{i}", 3)
T.check("three approvals of four pass", treasury_justified(PID, reg, EPOCH, GATE))
kept = {"v0": {"bonded": B, "bond_since": AGED}, "v1": {"bonded": B, "bond_since": AGED}, "v2": {"bonded": B, "bond_since": AGED},
        "v3": {"bonded": 9 * B, "bond_since": AGED}}
T.check("below the gate stake that left its voter still approves", treasury_approving(PID, kept, EPOCH, GATE - 1) == 9
        and treasury_justified(PID, kept, EPOCH, GATE - 1))
T.check("at the gate an approval counts the stake its voter holds now", treasury_approving(PID, kept, EPOCH, GATE) == 3
        and not treasury_justified(PID, kept, EPOCH, GATE))
more = {k: {"bonded": 50 * B, "bond_since": AGED} for k in reg}
T.check("...and a voter who added stake after voting still counts only what it voted with",
        treasury_approving(PID, more, EPOCH, GATE) == 9)
T.check("a voter no longer staking counts nothing", treasury_approving(PID, {"v3": reg["v3"]}, EPOCH, GATE) == 0)
fresh = {**reg, "v0": {"bonded": 3 * B, "bond_since": EPOCH}}
T.check("a voter whose stake has not aged counts nothing", treasury_approving(PID, fresh, EPOCH, GATE) == 6)
T.done("ALL PASS — one block's draws are counted over the whole block")

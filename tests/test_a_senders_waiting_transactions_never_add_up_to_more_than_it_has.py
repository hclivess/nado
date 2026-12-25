"""What one sender has waiting in the pool, together with the transaction it adds, stays within what it owns.

Each transaction alone may be affordable while the set is not; the pool must refuse the one that tips it over, or the node
keeps assembling blocks from transactions that cannot all apply. An unbond asks for staked coins and pays only its fee
from the balance. No test had run the pool's own check (2026-12-25, #252).

Run: python3 tests/test_a_senders_waiting_transactions_never_add_up_to_more_than_it_has.py
"""
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-spend-")
sys.path.insert(0, _harness.ROOT)

import genesis                                                          # noqa: E402
genesis.make_folders()
genesis.create_indexers()
from ops.account_ops import create_account                             # noqa: E402
from ops.transaction_ops import validate_single_spending               # noqa: E402

T = _harness.Report()
create_account("ndo_a", balance=1000, bonded=500)
create_account("ndo_b", balance=10)


def tx(amount, fee=0, to="ndo_c", sender="ndo_a"):
    return {"sender": sender, "recipient": to, "amount": amount, "fee": fee}


def fits(pool, new):
    try:
        return validate_single_spending(pool, new)
    except AssertionError as e:
        return str(e)


OVER, OVER_STAKE = "Overspending balance", "Overspending bonded stake"
T.check("everything it has, fee included, may be spent", fits([], tx(990, 10)) is True)
T.check("one unit more may not", fits([], tx(990, 11)) == OVER)
T.check("two that fit alone do not fit together", [fits([], tx(600)), fits([tx(600)], tx(600))] == [True, OVER])
T.check("two that add up exactly do", fits([tx(600, 5)], tx(390, 5)) is True)
T.check("what others have waiting is not counted against it", fits([tx(10, 0, sender="ndo_b")] * 500, tx(1000)) is True)
T.check("a bond is paid from the balance", fits([tx(600)], tx(600, to="bond")) == OVER)
T.check("an unbond takes its amount from the stake and only its fee from the balance",
        fits([tx(990)], tx(500, 10, "unbond")) is True)
T.check("the fee of an unbond counts", fits([tx(990)], tx(500, 11, "unbond")) == OVER)
T.check("unbonds add up as well", fits([tx(300, 0, "unbond")], tx(300, 0, "unbond")) == OVER_STAKE)
T.check("stake cannot be spent as balance", fits([], tx(1001)) == OVER)
T.done()

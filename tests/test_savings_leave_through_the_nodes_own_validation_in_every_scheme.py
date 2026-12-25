"""Leaving savings works end to end in every offered signature scheme: ask (unbond), wait, collect (withdraw).

The builder every client mirrors (construct_unbond_tx / construct_withdraw_tx) signs with a real key of the scheme, the
node's own validate_transaction judges it at the block it lands in, and the real apply/revert moves the coins. The wallet
here holds NO spendable coin: a fully bonded owner must always be able to get out (both steps are free).

  A. a withdraw is refused one block before the release block and accepted AT it;
  B. it is refused with another amount, another release block, or signed by another key of the same scheme;
  C. it pays exactly the requested amount, once: the same withdraw a second time is refused;
  D. rolling both blocks back restores the state byte for byte;
  E. unbond was never an ML-DSA-44-only kind: below SIG_EVERYWHERE_HEIGHT each scheme already switched on is accepted
     and one that was not yet (slhdsa128f, SLHDSA128F_HEIGHT) is refused, so history replays.

Run: python3 tests/test_savings_leave_through_the_nodes_own_validation_in_every_scheme.py
"""
import _harness
_harness.isolate("nado-test-withdraw-schemes-")
import logging
from genesis import make_folders, create_indexers
make_folders()
create_indexers()
import protocol as P
from ops import kv_ops, snapshot_ops, transaction_ops as T
from ops.account_ops import create_account, get_account, reflect_transaction
from signatures import generate_keydict

log = logging.getLogger("withdrawschemes")
log.addHandler(logging.NullHandler())
R = _harness.Report()
AMT = 3 * P.B_MIN + 7
H = max(P.SIG_EVERYWHERE_HEIGHT, P.UNBOND_STOPS_EARNING_HEIGHT) + 120


def refused(tx, height):
    """The reason validation gives, or None when it accepts."""
    try:
        return None if T.validate_transaction(tx, log, block_height=height) else "refused"
    except Exception as e:  # noqa: BLE001 - the reason is the result
        return str(e) or type(e).__name__


def move(tx, height, revert=False):
    with kv_ops.write_txn():
        reflect_transaction(tx, logger=log, block_height=height, revert=revert)


def journey(alg):
    key, stranger = generate_keydict(alg), generate_keydict(alg)
    me = key["address"]
    create_account(me, bonded=5 * P.B_MIN)
    create_account(stranger["address"], bonded=5 * P.B_MIN)
    start = snapshot_ops.state_fingerprint()

    ask = T.construct_unbond_tx(key, AMT, H)
    R.check(f"{alg}: a wallet with no spendable coin may ask for its savings", refused(ask, H) is None, refused(ask, H))
    move(ask, H)
    due = kv_ops.unbond_get(me)["release_block"]
    asked = snapshot_ops.state_fingerprint()

    def take(k=key, amount=AMT, release=due, at=due):
        return T.construct_withdraw_tx(k, amount, release, at)

    why = refused(take(at=due - 1), due - 1)
    R.check(f"A. {alg}: refused one block before the release block", why and "matured" in why, why)
    why = refused(take(amount=AMT + 1), due)
    R.check(f"B. {alg}: refused with another amount", why and "does not match" in why, why)
    why = refused(take(release=due - 1), due)
    R.check(f"B. {alg}: refused with another release block", why and "does not match" in why, why)
    forged = take(k={**stranger, "address": me})
    R.check(f"B. {alg}: refused when another key of the scheme signs it", refused(forged, due) is not None)
    why = refused(take(k=stranger), due)
    R.check(f"B. {alg}: a stranger with no request of its own has nothing to take", why and "no pending" in why, why)

    out = take()
    R.check(f"A. {alg}: accepted at the release block", refused(out, due) is None, refused(out, due))
    move(out, due)
    acc = get_account(me)
    R.check(f"C. {alg}: exactly the requested amount becomes spendable",
            (acc["balance"], acc["bonded"]) == (AMT, 5 * P.B_MIN - AMT) and kv_ops.unbond_get(me) is None, acc)
    why = refused(take(at=due + 1), due + 1)
    R.check(f"C. {alg}: the same savings are not paid twice", why and "no pending" in why, why)

    move(out, due, revert=True)
    R.check(f"D. {alg}: rolling the withdraw back restores the waiting request", snapshot_ops.state_fingerprint() == asked)
    move(ask, H, revert=True)
    R.check(f"D. {alg}: rolling the request back restores the start", snapshot_ops.state_fingerprint() == start)

    if P.SIG_EVERYWHERE_HEIGHT > 1:
        old = P.SIG_EVERYWHERE_HEIGHT - 1
        why = refused(T.construct_unbond_tx(key, AMT, old), old)
        live = alg == P.SIG_DEFAULT or P.sig_scheme_live(alg, old)
        R.check(f"E. {alg}: below the gate " + ("accepted, as history has it" if live else "refused, not switched on yet"),
                (why is None) == live, why)


for scheme in P.SIG_SCHEMES_OFFERED:
    journey(scheme)
R.done()

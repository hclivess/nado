"""
TX LANDING WINDOW (max_block is an EXPIRY DEADLINE, not a target). Guards the "Target block too low" flood
fix: a FLEXIBLY-landing tx (value transfer / blob / bridge / dividend_withdraw) may be mined in ANY block in
[min_block, max_block], so wallets/CLI/auto-txs aim max_block generously (TX_TARGET_MARGIN) and it no longer
expires + re-gossip-floods before inclusion; a TIMING-CRITICAL tx (bond/register/attest/settle/governance)
still lands at exactly max_block. Also pins the mempool gate to TX_LANDING_WINDOW and confirms dividend_withdraw
was moved into the flexibly-landing class (proof-gated, at-most-once, no landing-timing invariant).

(Run: python3 tests/test_tx_landing_window.py — pure logic, no node, fast.)
"""
import os as _os, tempfile as _tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): never the live node's HOME or exec files
_os.environ["HOME"] = _tempfile.mkdtemp(prefix="nado-test-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from protocol import TX_TARGET_MARGIN, TX_LANDING_WINDOW, LATE_TX_SLOT
from signatures import generate_keydict
from ops.block_ops import _lands_flexibly, check_target_match, match_transactions_target
import logging
_LOG = logging.getLogger("t"); _LOG.addHandler(logging.NullHandler())

import _harness
_report = _harness.Report()
check = _report.run


def _tx(recipient, max_block, min_block=0, txid=None):
    # a LEGACY tx carries no min_block key at all — a windowed duty is recognised by the key's PRESENCE
    # (block_ops._lands_flexibly), so min_block=0 must mean "absent", not "present and zero"
    tx = {"recipient": recipient, "max_block": max_block, "txid": txid or f"{recipient}:{max_block}:{min_block}"}
    if min_block:
        tx["min_block"] = min_block
    return tx


# A plain-transfer recipient must be a REAL address. _lands_flexibly() no longer routes on a prefix
# check — it calls is_address(), which validates the CHECKSUM — so a made-up literal like "abc123" is
# classified as neither a reserved recipient nor an address and takes the exact-landing branch, exactly
# as a typo'd address would. Derive one instead of pinning a string.
# gen-28 rehearsal, ADDRESS FORMAT 2: make_address(<42-hex body>) now HASHES the body into an address nobody holds,
# so the payee is a GENERATED KEY's address — valid on whatever format is live.
PAYEE = generate_keydict()["address"]
FLEX = [PAYEE, "blob", "bridge", "bridge_withdraw", "dividend_withdraw", "faucet", "auth"]
EXACT = ["bond", "unbond", "withdraw", "register", "msgkey", "attest", "commit", "reveal", "duty",
         "settle", "alias", "htlc_lock"]


def t_classification():
    for r in FLEX:
        assert _lands_flexibly(_tx(r, 100)), f"{r} must be flexibly-landing"
    for r in EXACT:
        assert not _lands_flexibly(_tx(r, 100)), f"{r} must be exact-landing"


def t_dividend_withdraw_now_flexible():
    """The fix moved dividend_withdraw (proof-gated, at-most-once) out of exact-landing."""
    assert _lands_flexibly(_tx("dividend_withdraw", 100))


def t_flex_lands_anywhere_in_window():
    """A flexibly-landing tx is built at min_block and then every LATE_TX_SLOT blocks (block_ops.lands_in_slot), never
    only at max_block; the verifier accepts it at EVERY height in the window."""
    tip = 1000
    mx = tip + TX_TARGET_MARGIN
    tx = _tx(PAYEE, mx, min_block=tip + 2)
    included = [n for n in range(tip, mx + 3)
                if match_transactions_target([tx], n, _LOG) == [tx]]
    assert included[0] == tip + 2 and included[-1] == mx, included
    assert included[:4] == [tip + 2 + i * LATE_TX_SLOT for i in range(4)], included[:4]
    assert all(check_target_match([tx], n, _LOG) for n in range(tip + 2, mx + 1)), "valid at every height in the window"
    # verifier agrees at an interior height (not just the deadline)
    assert check_target_match([tx], tip + 50, _LOG)
    assert not check_target_match([tx], mx + 1, _LOG), "past the deadline is invalid"
    assert not check_target_match([tx], tip + 1, _LOG), "before min_block is invalid"


def t_exact_lands_only_at_max_block():
    """A timing-critical tx must still land at EXACTLY max_block (widening its margin would only move the
    single target, so those keep small margins)."""
    tip, mx = 1000, 1006
    tx = _tx("bond", mx)
    assert match_transactions_target([tx], mx, _LOG) == [tx]
    for n in (mx - 1, mx + 1, tip):
        assert match_transactions_target([tx], n, _LOG) == [], f"bond must not land at {n}"
    assert check_target_match([tx], mx, _LOG)
    assert not check_target_match([tx], mx - 1, _LOG)


def t_window_is_generous():
    """The generous margin must give a real multi-block window yet stay safely inside the mempool cap."""
    assert TX_TARGET_MARGIN >= 60, "margin should be generous (>= ~6 min at 6s blocks)"
    assert TX_TARGET_MARGIN < TX_LANDING_WINDOW, "margin must fit under the admission window with headroom"
    assert TX_LANDING_WINDOW - TX_TARGET_MARGIN >= 30, "leave headroom for peers slightly ahead at admission"


if __name__ == "__main__":
    check("flexibly-landing vs exact-landing classification", t_classification)
    check("dividend_withdraw is now flexibly-landing", t_dividend_withdraw_now_flexible)
    check("flexibly-landing tx built at min_block and each later slot, valid in [min,max]", t_flex_lands_anywhere_in_window)
    check("timing-critical tx lands only at exactly max_block", t_exact_lands_only_at_max_block)
    check("margin is generous and fits under the landing window", t_window_is_generous)
    print("ALL PASS" if _report.fails == 0 else f"{_report.fails} FAILURES")
    sys.exit(1 if _report.fails else 0)

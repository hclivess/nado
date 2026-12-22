"""
Fund-lock regression test — a permanent-lock scenario found in the game contracts, driven on a
fresh ExecState through the same apply_blob path the live exec node runs.

It is a "the one address allowed to unlock this walked away" bug:

  hexholm.cancel(g) is gated on `caller == creator`, and it is the only exit from a lobby that never
      fills: leave(g) pops the LAST joiner only, abort(g) is _FULL-gated. Creator + last joiner both go
      dark => the middle seats' stakes are unrecoverable forever.

Run: python3 tests/test_game_funds_never_lock.py
"""
import os, tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): a throwaway HOME and exec files, never the live node's
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-game-funds-never-lock-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import os, sys, tempfile, traceback

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from execnode.state import ExecState
from execnode.games import hexholm as hx

import _harness
_report = _harness.Report()
check = _report.run


A = "ndoAAAA" + "A" * 41          # host / creator — walks away
B = "ndoBBBB" + "B" * 41          # the victim: seated, funded, no way out
C = "ndoCCCC" + "C" * 41
D = "ndoDDDD" + "D" * 41
START_BAL = 1_000_000


def _deploy(mod, cursor):
    st = ExecState(os.path.join(tempfile.mkdtemp(), "s.json")); st.cursor = cursor
    code = mod.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": mod.ABI, "nonce": "n"}, A, "d")
    cid = st.contract_id(A, code, "n")
    for who in (A, B, C, D):
        st.credit_deposit(who, START_BAL)
    rd = lambda f, k: int((st.contracts[cid]["storage"].get("slots") or {}).get(str(f * (1 << 32) + k), 0))
    n = [0]

    def call(who, method, args, value=0):
        n[0] += 1
        return st.apply_blob(
            {"op": "call", "contract": cid, "method": method, "args": args,
             **({"value": value} if value else {})}, who, f"n{n[0]}")
    return st, cid, rd, call


# ---------------------------------------------------------------------------------------------------
# hexholm: a lobby that never fills, creator and last joiner both gone.
# ---------------------------------------------------------------------------------------------------
def t_hexholm_stuck_lobby():
    st, cid, rd, call = _deploy(hx, 100)
    G, STAKE = 777, 500
    call(A, "open", [G, 4, 111], STAKE)            # cap 4
    call(B, "join", [G, 222], STAKE)
    call(C, "join", [G, 333], STAKE)
    assert rd(hx.NN, G) == 3 and rd(hx.CAP, G) == 4, "3 of 4 seated"
    assert st.bridge[cid] == 3 * STAKE

    # B is trapped: not the last joiner, not the creator, table never filled.
    call(B, "leave", [G])
    assert rd(hx.NN, G) == 3, "leave only pops the last joiner"
    call(B, "abort", [G])
    assert rd(hx.SD, G) == 0, "abort is FULL-gated"

    # the lobby deadline must exist even while the table is unfilled (F2)
    dl = rd(hx.DL, G)
    assert dl == 100 + hx.MOVE_CLOCK, f"join must stamp the lobby deadline, got {dl} (F2)"

    call(B, "cancel", [G])
    assert rd(hx.SD, G) == 0, "before the deadline only the creator may cancel"
    assert st.bridge[cid] == 3 * STAKE

    st.cursor = dl + 1
    call(B, "cancel", [G])
    assert rd(hx.SD, G) == 1, "after the deadline any caller may dissolve the dead lobby (F2)"
    assert st.bridge.get(cid, 0) == 0, f"contract must be drained, {st.bridge.get(cid, 0)} left (F2)"
    for who in (A, B, C):
        assert st.bridge[who] == START_BAL, f"{who[:7]} refunded in full, got {st.bridge[who]}"
    assert st.bridge[D] == START_BAL


def t_hexholm_creator_cancel_still_immediate():
    """The creator keeps the immediate exit — the deadline only ADDS a permissionless path."""
    st, cid, rd, call = _deploy(hx, 100)
    G, STAKE = 778, 500
    call(A, "open", [G, 3, 111], STAKE)
    call(B, "join", [G, 222], STAKE)
    call(A, "cancel", [G])                         # well before the deadline
    assert rd(hx.SD, G) == 1 and rd(hx.WR, G) == 5
    assert st.bridge.get(cid, 0) == 0
    assert st.bridge[A] == START_BAL and st.bridge[B] == START_BAL


def t_hexholm_cancel_still_blocked_on_full_table():
    """A FULL table must never be cancellable — the move clock / abort path owns it."""
    st, cid, rd, call = _deploy(hx, 100)
    G, STAKE = 779, 500
    call(A, "open", [G, 2, 111], STAKE)
    call(B, "join", [G, 222], STAKE)
    assert rd(hx.NN, G) == 2 and rd(hx.KH, G) == 102, "table full, kh pinned"
    assert rd(hx.DL, G) == 100 + hx.MOVE_CLOCK, "the filling join sets the move clock"
    st.cursor = 100 + hx.MOVE_CLOCK + 1
    call(A, "cancel", [G])
    assert rd(hx.SD, G) == 0, "creator cancel is nn < cap only"
    call(C, "cancel", [G])
    assert rd(hx.SD, G) == 0, "and so is the deadline path"
    assert st.bridge[cid] == 2 * STAKE
    call(B, "abort", [G])                          # the correct exit for a full, stalled table
    assert rd(hx.SD, G) == 1 and st.bridge.get(cid, 0) == 0


def t_hexholm_move_clock_unaffected():
    """DL on an unfilled lobby must not shorten or lengthen the in-game move clock."""
    st, cid, rd, call = _deploy(hx, 100)
    G, STAKE = 780, 500
    call(A, "open", [G, 2, 111], STAKE)
    st.cursor = 500
    call(B, "join", [G, 222], STAKE)
    assert rd(hx.DL, G) == 500 + hx.MOVE_CLOCK, "clock starts at the filling join, not at open"
    st.cursor = 600
    call(A, "move", [G, 5, 0])
    assert rd(hx.DL, G) == 600 + hx.MOVE_CLOCK, "each move refreshes the clock"


if __name__ == "__main__":
    check("hexholm: stuck lobby is escapable", t_hexholm_stuck_lobby)
    check("hexholm: creator cancel still immediate", t_hexholm_creator_cancel_still_immediate)
    check("hexholm: cancel still blocked on a full table", t_hexholm_cancel_still_blocked_on_full_table)
    check("hexholm: move clock unaffected", t_hexholm_move_clock_unaffected)
    # not "FAILURES: 0": the runner counts lines starting FAIL, so a green run must not print one
    print("ALL PASS" if not _report.fails else f"{_report.fails} FAILURES")
    sys.exit(1 if _report.fails else 0)

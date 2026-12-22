"""Bet (#249): a pick on a match is free, final and public, and the contract never holds NADO.

What the page's ranking rests on: ONE pick per address and event, none after the lock, none on an event that is settled
or called off; every pick readable as (event, player, outcome) from the contract's own view; the result standing whether
or not anybody picked it; and no path that takes or pays NADO.
Run: python3 tests/test_bet_picks_score_points_and_take_no_nado.py
"""
import os, tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): a throwaway HOME and exec files, never the live node's
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-bet-picks-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from execnode.state import ExecState
from execnode.games import bet as B
import _harness

T = _harness.Report()
A, C, D, R1, R2, R3 = "ndoAAA", "ndoCCC", "ndoDDD", "ndoRES1", "ndoRES2", "ndoRES3"
NADO = 10 ** 10


def fresh():
    st = ExecState(os.path.join(tempfile.mkdtemp(dir=os.environ["HOME"]), "s.json"))
    st.cursor, st.block_ts = 100, int(time.time())
    code = B.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": B.ABI, "nonce": "n"}, A, "d")
    return st, st.contract_id(A, code, "n")


_n = [0]


def call(st, cid, who, method, args, value=None):
    _n[0] += 1
    p = {"op": "call", "contract": cid, "method": method, "args": args}
    if value:
        p["value"] = value
    return str(st.apply_blob(p, who, f"t{_n[0]}")).endswith("-> ok")


def slot(st, cid, field, key):
    return int((st.contracts[cid]["storage"].get("slots") or {}).get(str((field << 32) + key), 0))


def market(st, cid, m, outcomes=3, thr=1, res=(R1, 0, 0), desc="Final?\nHome\nAway\nDraw"):
    lock = st.block_ts + 3600
    ok = call(st, cid, A, "create_market", [m, outcomes, lock, lock + 7200, desc, "src", "ev", thr, *res])
    return lock, ok


# ---- one final pick ---------------------------------------------------------------------------------------------------
st, cid = fresh()
lock, ok = market(st, cid, 7)
T.check("an event is listed", ok)
T.check("a pick lands without any NADO in the account", st.bridge.get(C, 0) == 0 and call(st, cid, C, "pick", [7, 1]))
T.check("the pick reads back", st.view(cid, "pick_of", [7, C]) == 2 and st.view(cid, "pick_of", [7, D]) == 0)
T.check("a second pick on the same event is refused, for the same outcome and for another",
        not call(st, cid, C, "pick", [7, 1]) and not call(st, cid, C, "pick", [7, 0]))
T.check("and leaves the first as it was", st.view(cid, "pick_of", [7, C]) == 2 and slot(st, cid, B.TOT, 7) == 1)
T.check("an outcome the event does not have is refused", not call(st, cid, D, "pick", [7, 3]))
T.check("an event nobody listed takes no pick", not call(st, cid, D, "pick", [8, 0]))
T.check("another player picks the same event", call(st, cid, D, "pick", [7, 0]))
_, ok = market(st, cid, 9)
T.check("the same player picks a second event", ok and call(st, cid, C, "pick", [9, 2]))

# ---- no NADO in, none out ---------------------------------------------------------------------------------------------
st.credit_deposit(R3, 5 * NADO)
call(st, cid, R3, "pick", [9, 0], value=2 * NADO)
T.check("NADO sent along with a pick is back with its sender", st.bridge.get(R3, 0) == 5 * NADO
        and st.bridge.get(cid, 0) == 0, (st.bridge.get(R3), st.bridge.get(cid)))
T.check("the contract has no instruction that pays, and none of the retired methods",
        not any("pay" in str(op).lower() for m in B.SRC.values() for op in m.split("\n"))
        and not set(B.SRC) & {"bet", "claim", "book", "quote", "back", "bclaim", "bsweep"})

# ---- what the page reads ----------------------------------------------------------------------------------------------
v = st.decode_view(st.contracts[cid])
picks = [(int(v["pm"][k]), v["pp"][k], int(v["po"][k]) - 1) for k in sorted(v["pm"], key=int)]
T.check("the public view lists every pick as event, player and outcome, in order",
        picks[:3] == [(7, C, 1), (7, D, 0), (9, C, 2)], picks)
T.check("the counts per outcome match the picks", int(v["pl"][str(7 * B.MAX_OUT + 1)]) == 1
        and int(v["pl"][str(7 * B.MAX_OUT)]) == 1 and int(v["tot"]["7"]) == 2)

# ---- the lock and the result ------------------------------------------------------------------------------------------
T.check("a result before the lock is refused", not call(st, cid, R1, "resolve", [7, 1]))
st.block_ts = lock
T.check("no pick at the lock second or after", not call(st, cid, A, "pick", [7, 1]))
T.check("only a named resolver posts the result", not call(st, cid, C, "resolve", [7, 1]))
T.check("a result nobody picked stands: the event is settled, not called off",
        call(st, cid, R1, "resolve", [7, 2]) and slot(st, cid, B.RS, 7) == 3 and slot(st, cid, B.DN, 7) == 1
        and slot(st, cid, B.VD, 7) == 0)
T.check("a settled event cannot be settled again or called off",
        not call(st, cid, R1, "resolve", [7, 1]) and not call(st, cid, R1, "void", [7]))

# ---- two of three -----------------------------------------------------------------------------------------------------
st, cid = fresh()
lock, ok = market(st, cid, 5, thr=2, res=(R1, R2, R3))
st.block_ts = lock + 1
T.check("two of three: one vote does not settle", ok and call(st, cid, R1, "resolve", [5, 0]) and slot(st, cid, B.DN, 5) == 0
        and slot(st, cid, B.RS, 5) == 0)
T.check("a resolver votes once", not call(st, cid, R1, "resolve", [5, 0]))
T.check("a vote for another outcome does not settle either", call(st, cid, R2, "resolve", [5, 1]) and slot(st, cid, B.DN, 5) == 0)
T.check("the second equal vote settles", call(st, cid, R3, "resolve", [5, 0]) and slot(st, cid, B.RS, 5) == 1)
T.check("votes read back", [st.view(cid, "vote_of", [5, r]) for r in (R1, R2, R3)] == [1, 2, 1])
T.check("resolvers read back", st.view(cid, "resolver_of", [5, R2]) == 1 and st.view(cid, "resolver_of", [5, C]) == 0)

# ---- calling an event off ---------------------------------------------------------------------------------------------
st, cid = fresh()
lock, _ = market(st, cid, 3)
call(st, cid, C, "pick", [3, 0])
T.check("a stranger cannot call an event off before its deadline", not call(st, cid, D, "void", [3]))
st.block_ts = lock + 7200
T.check("from the deadline on anyone may", call(st, cid, D, "void", [3]) and slot(st, cid, B.VD, 3) == 1)
T.check("an event that was called off takes no pick and no result", not call(st, cid, D, "pick", [3, 1])
        and not call(st, cid, R1, "resolve", [3, 0]))
lock, _ = market(st, cid, 4)
T.check("its resolver may call an event off at any time", call(st, cid, R1, "void", [4]) and not call(st, cid, C, "pick", [4, 0]))

T.done()

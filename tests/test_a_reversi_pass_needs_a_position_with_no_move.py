"""A Reversi pass is accepted only from a player with no legal placement (review 2026-12-30).

Two passes in a row end the game and pay the pot on the discs that lie there. While any pass was accepted, a player who
was ahead could answer the other's forced pass with a pass of their own and be paid for an unfinished board.

  1. a pass with a legal move left is refused and changes nothing, on the first move and right after a forced pass;
  2. a pass with no legal move is accepted; two of them end the game and the pot goes to the majority;
  3. over random games the contract's verdict on a pass equals the reference (flips_for) at EVERY position;
  4. the dearest scan stays under half of one call's step limit.

Run: python3 tests/test_a_reversi_pass_needs_a_position_with_no_move.py
"""
import _harness
HOME = _harness.isolate("nado-test-reversi-pass-")
import copy
import os
import random
os.environ["NADO_EXEC_STATE"] = os.path.join(HOME, "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(HOME, "exec_da")

from execnode import zkvm2
from execnode.state import ExecState
from execnode.games import reversi as rv

T = _harness.Report()
A, B = "ndoAAAA" + "A" * 41, "ndoBBBB" + "B" * 41
G, STAKE = 7, 100_000
S32 = 1 << 32


def bi(cell):
    return (cell // 8 + 1) * 16 + (cell % 8 + 1)


def legal(board, k):
    return [c for c in range(64) if not board.get(bi(c)) and rv.flips_for(board, c, k)]


st = ExecState(os.environ["NADO_EXEC_STATE"]); st.cursor = 100
code = rv.build()
st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": rv.ABI, "nonce": "n"}, A, "d")
CID = st.contract_id(A, code, "n")
for who in (A, B):
    st.credit_deposit(who, 10_000_000)
N = [0]


def call(who, method, args, value=0):
    N[0] += 1
    st._block_steps = 0
    st.__dict__["_block_steps_by"] = {}
    r = st.apply_blob({"op": "call", "contract": CID, "method": method, "args": args,
                       **({"value": value} if value else {})}, who, f"t{N[0]}")
    call.steps = st._block_steps
    return r


def slots():
    return st.contracts[CID]["storage"]["slots"]


def rd(f):
    return int(slots().get(str(f * S32 + G), 0))


assert call(A, "open", [G], STAKE).endswith("-> ok") and call(B, "join", [G], STAKE).endswith("-> ok")
FRESH = copy.deepcopy(slots())


def put(board, mc=0, lp=0):
    """Lay out a position directly; mark 1 (A) moves on an even ply."""
    st.contracts[CID]["storage"]["slots"] = s = copy.deepcopy(FRESH)
    for b in range(160):
        s.pop(str((rv.BD_BASE + b) * S32 + G), None)
    for b, v in board.items():
        if v:
            s[str((rv.BD_BASE + b) * S32 + G)] = v
    for f, v in ((rv.MC, mc), (rv.LP, lp)):
        s.pop(str(f * S32 + G), None)
        if v:
            s[str(f * S32 + G)] = v


# 1 — the reported shape: B has just been forced to pass, A is ahead and still has a move
BOARD = {bi(0): 1, bi(1): 2, bi(16): 1, bi(17): 1, bi(18): 1}      # A can take c=0,r=2; B has nothing to flip
T.check("the position is the one described", legal(BOARD, 1) == [2] and legal(BOARD, 2) == [], (legal(BOARD, 1), legal(BOARD, 2)))
put(dict(rv.SEED))
r = call(A, "move", [G, rv.PASS, 0])
T.check("a pass on the opening position is refused", not r.endswith("-> ok") and rd(rv.MC) == 0 and rd(rv.LP) == 0, r)
put(BOARD, mc=1)
r = call(B, "move", [G, rv.PASS, 1])
T.check("a player with no move may pass", r.endswith("-> ok") and rd(rv.LP) == 1 and rd(rv.MC) == 2, r)
r = call(A, "move", [G, rv.PASS, 2])
T.check("the leader cannot end the game by passing over a move", not r.endswith("-> ok") and rd(rv.SD) == 0 and rd(rv.PT) == 2 * STAKE, r)
r = call(A, "move", [G, 2, 2])
T.check("the leader plays the move instead", r.endswith("-> ok") and rd(rv.MC) == 3, r)

# 2 — nobody can move: two passes pay the majority
END = {bi(c): 1 for c in range(40)}
put(END, mc=4)
before = st.bridge.get(A, 0)
r1 = call(A, "move", [G, rv.PASS, 4]); r2 = call(B, "move", [G, rv.PASS, 5])
T.check("two forced passes end the game and pay the majority",
        r1.endswith("-> ok") and r2.endswith("-> ok") and rd(rv.WR) == 1 and st.bridge.get(A, 0) - before == 2 * STAKE, (r1, r2))

# 3 — every position of random games, both colours; edges and corners included
rng, wrong, seen, none, dearest = random.Random(5), [], 0, 0, 0
for game in range(6):
    board, k, idle = dict(rv.SEED), 1, 0
    while idle < 2:
        for who in (1, 2):
            put(board, mc=who - 1)
            ok = call(A if who == 1 else B, "move", [G, rv.PASS, who - 1]).endswith("-> ok")
            want = not legal(board, who)
            seen += 1; none += want
            if ok != want:
                wrong.append((game, who, sorted(board.items())))
            if ok:
                dearest = max(dearest, call.steps)
        moves = legal(board, k)
        if moves:
            c = rng.choice(moves)
            for p in rv.flips_for(board, c, k):
                board[p] = k
            board[bi(c)] = k
            idle = 0
        else:
            idle += 1
        k = 3 - k
T.check("the contract agrees with the reference at every position", not wrong, wrong[:1])
T.check("both verdicts were met", none > 10 and seen - none > 100, (seen, none))

# 4 — the longest walks: every row runs through the other's discs to the far border, so nothing ends a walk early
LONG = {bi(c): 2 for c in range(64) if 0 < c // 8 < 7 and 0 < c % 8 < 7}
put(LONG)
r = call(A, "move", [G, rv.PASS, 0])
T.check("the longest scan is accepted", r.endswith("-> ok"), r)
dearest = max(dearest, call.steps)
T.check("the dearest scan is under half of one call's limit", 0 < dearest < zkvm2.GAS_LIMIT // 2, dearest)
T.done(f"a Reversi pass needs a position with no move ({seen} verdicts, dearest scan {dearest} steps)")

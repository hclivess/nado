"""A draw offer lapses when the game moves on, and the opener's first move has the game's full clock (chess, stormhold,
pool, scrapline: the games settled by both players naming the same result).

`agree` stores each player's claim and pays when they match, and nothing cleared a claim: a draw offered at move 10 could
be accepted at move 40, once its offerer was winning, and gave the loser their stake back. A move now declines the
opponent's offer (chess, where the mover's own stands until it is answered) or withdraws both (the others, whose turns are
many moves long). Chess also gave the opener tictactoe's 300-block clock for the first move only.

Run: python3 tests/test_a_draw_offer_lapses_when_the_game_moves_on.py
"""
import _harness
HOME = _harness.isolate("nado-test-draw-offer-")
import os
os.environ["NADO_ALLOW_PYTHON_KERNELS"] = "1"
import tempfile
from execnode.state import ExecState
from execnode.games import chess, stormhold, pool, scrapline

T = _harness.Report()
A, B = "ndoAAAA" + "A" * 41, "ndoBBBB" + "B" * 41
STAKE, G, DRAW = 50_000, 7, 3


def fresh(mod):
    st = ExecState(os.path.join(tempfile.mkdtemp(dir=HOME), "s.json")); st.cursor = 100
    code = mod.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": mod.ABI, "nonce": "n"}, A, "d")
    cid = st.contract_id(A, code, "n")
    for who in (A, B): st.credit_deposit(who, 1_000_000)
    rd = lambda f: int((st.contracts[cid]["storage"].get("slots") or {}).get(str(f * (1 << 32) + G), 0))
    n = [0]
    def call(who, method, *args, value=0):
        n[0] += 1
        r = st.apply_blob({"op": "call", "contract": cid, "method": method, "args": [G, *args],
                           **({"value": value} if value else {})}, who, str(n[0]))
        assert r.endswith("-> ok"), (mod.__name__, method, args, r)
    call(A, "open", value=STAKE); call(B, "join", value=STAKE)
    return st, rd, call


for mod in (chess, stormhold, pool, scrapline):
    name = mod.__name__.rsplit(".", 1)[-1]
    st, rd, call = fresh(mod)
    T.check(f"{name}: the first move has the whole move clock", rd(chess.DL) == 100 + 14400, rd(chess.DL))
    call(A, "move", 77, 0)
    call(A, "agree", DRAW)
    call(B, "move", 78, 1)                                      # B plays on instead of accepting
    a0, b0 = st.bridge[A], st.bridge[B]
    call(B, "agree", DRAW)                                      # ...and later reaches for the old offer
    T.check(f"{name}: an offer the opponent played past cannot be accepted later",
            rd(chess.SD) == 0 and rd(chess.PT) == 2 * STAKE and (st.bridge[A], st.bridge[B]) == (a0, b0))
    call(A, "agree", DRAW)
    T.check(f"{name}: two offers standing in one position still split the pot", rd(chess.SD) == 1 and rd(chess.WR) == DRAW
            and (st.bridge[A], st.bridge[B]) == (a0 + STAKE, b0 + STAKE))
    # the same with the seats swapped: B offers, A plays past it
    st, rd, call = fresh(mod)
    call(A, "move", 77, 0); call(B, "agree", DRAW); call(B, "move", 78, 1); call(A, "move", 79, 2)
    call(A, "agree", DRAW)
    T.check(f"{name}: ...whichever seat offered", rd(chess.SD) == 0 and rd(chess.PT) == 2 * STAKE)

# Offering with the move, as at a chess board: the offer reaches the opponent.
st, rd, call = fresh(chess)
call(A, "agree", DRAW); call(A, "move", 77, 0); call(B, "agree", DRAW)
T.check("chess: an offer made with the move stands until the opponent answers", rd(chess.SD) == 1 and rd(chess.WR) == DRAW)
st, rd, call = fresh(stormhold)
call(A, "agree", DRAW); call(A, "move", 77, 0); call(B, "agree", DRAW)
T.check("stormhold: an offer does not outlive its position, even by its maker's own move", rd(chess.SD) == 0)
st, rd, call = fresh(chess)
b0 = st.bridge[B]
call(A, "agree", 2); call(B, "agree", 2)
T.check("chess: an agreed winner still takes the pot", rd(chess.WR) == 2 and st.bridge[B] == b0 + 2 * STAKE)
T.done()

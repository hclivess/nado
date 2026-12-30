"""Settling a chess game leaves every logged move as it was played (review 2026-12-30).

The settlement's scratch words sat in storage field 30, and the move log is field 20 + ply keyed by the game id: scratch
word 1 was move 10 of game number 1, so agreeing on that game's result overwrote one of its moves.

Run: python3 tests/test_a_chess_games_move_log_survives_its_settlement.py
"""
import _harness
HOME = _harness.isolate("nado-test-chess-log-")
import os
os.environ["NADO_EXEC_STATE"] = os.path.join(HOME, "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(HOME, "exec_da")

from execnode.state import ExecState
from execnode.games import chess

T = _harness.Report()
A, B = "ndo" + "A" * 46, "ndo" + "B" * 46
for g in range(1, 5):
    st = ExecState(os.path.join(HOME, f"s{g}.json")); st.cursor = 100
    code = chess.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": chess.ABI, "nonce": "n"}, A, "d")
    cid = st.contract_id(A, code, "n")
    n = [0]

    def call(who, method, args, value=0):
        n[0] += 1
        st._block_steps = 0
        st.__dict__["_block_steps_by"] = {}
        return st.apply_blob({"op": "call", "contract": cid, "method": method, "args": args,
                              **({"value": value} if value else {})}, who, f"t{n[0]}")

    for who in (A, B):
        st.credit_deposit(who, 1_000_000)
    r = [call(A, "open", [g], 5000), call(B, "join", [g], 5000)]
    r += [call((A, B)[k % 2], "move", [g, 1000 + k, k]) for k in range(20)]
    r += [call(A, "agree", [g, 1]), call(B, "agree", [g, 1])]
    slots = st.contracts[cid]["storage"]["slots"]
    log = [int(slots.get(str((chess.MV_BASE + k) * (1 << 32) + g), 0)) for k in range(20)]
    T.check(f"game {g}: twenty moves and the settlement go through", all(x.endswith("-> ok") for x in r) and st.bridge[A] == 1_005_000, r)
    T.check(f"game {g}: the log still reads as played", log == [1000 + k for k in range(20)], log)
T.check("the scratch field lies outside the move log", not chess.MV_BASE <= chess.SC < chess.MV_BASE + chess.MAXMOVES, chess.SC)
T.done("ALL PASS — a settled chess game keeps its move log")

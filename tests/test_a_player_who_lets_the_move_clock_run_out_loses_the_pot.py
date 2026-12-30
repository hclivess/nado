"""A player who lets the move clock run out loses the pot to the one who was waiting (tictactoe, connect4, reversi —
the shared abort in execnode/games/tictactoe.py; audit 2026-09-24 #26, confirmed 2026-10-18).

abort used to refund BOTH stakes once the clock ran out, so a player about to lose simply stopped moving and got their
stake back. Now the pot goes to whoever was waiting — the player whose turn it was NOT, by the move count's parity, the
same rule move enforces (a reversi pass counts as a move, where one is legal) — and wr names them, exactly as a resign would. Pinned on the
real ExecState with the deployed contracts, for each game: p2 stalls after p1's move -> p1 takes the pot; nobody has
moved -> both stakes go back (2026-12-30: the clock starts at the join, and an opener who was away lost the pot); the clock not yet run out -> abort refused; anyone may settle, the payout never moves.

Run: python3 tests/test_a_player_who_lets_the_move_clock_run_out_loses_the_pot.py
"""
import _harness
HOME = _harness.isolate("nado-test-move-clock-")
import os
os.environ["NADO_ALLOW_PYTHON_KERNELS"] = "1"
import tempfile
from execnode.state import ExecState
from execnode.games import tictactoe, connect4, reversi

T = _harness.Report()
A, B, C = "ndoAAAA" + "A" * 41, "ndoBBBB" + "B" * 41, "ndoCCCC" + "C" * 41
STAKE = 50_000
FIRST = {"tictactoe": 4, "connect4": 3, "reversi": 2 * 8 + 3}     # a legal first move for p1 in each game


def fresh(mod):
    st = ExecState(os.path.join(tempfile.mkdtemp(dir=HOME), "s.json")); st.cursor = 100
    code = mod.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": mod.ABI, "nonce": "n"}, A, "d")
    cid = st.contract_id(A, code, "n")
    for who in (A, B, C): st.credit_deposit(who, 1_000_000)
    rd = lambda f, k: int((st.contracts[cid]["storage"].get("slots") or {}).get(str(f * (1 << 32) + k), 0))
    call = lambda who, n, method, args, value=0: st.apply_blob(
        {"op": "call", "contract": cid, "method": method, "args": args, **({"value": value} if value else {})}, who, n)
    return st, rd, call


for name, mod in (("tictactoe", tictactoe), ("connect4", connect4), ("reversi", reversi)):
    # p1 moves, then p2 stalls -> p1 takes the pot
    st, rd, call = fresh(mod)
    call(A, "1", "open", [7], STAKE); call(B, "2", "join", [7], STAKE)
    r = call(A, "3", "move", [7, FIRST[name], 0])
    T.check(f"{name}: setup — p1's first move applies", r.endswith("-> ok"), r)
    early = call(C, "4", "abort", [7])
    T.check(f"{name}: abort is refused while the clock still runs", "revert" in early and rd(tictactoe.SD, 7) == 0, early)
    st.cursor = 100 + tictactoe.MOVE_CLOCK + 5
    a0, b0 = st.bridge[A], st.bridge[B]
    r = call(C, "5", "abort", [7])                       # a third party settles the dead game
    T.check(f"{name}: p2 stalled -> p1 (who was waiting) takes the whole pot", r.endswith("-> ok")
            and st.bridge[A] == a0 + 2 * STAKE and st.bridge[B] == b0, (r, st.bridge[A] - a0, st.bridge[B] - b0))
    T.check(f"{name}: ...the game is settled with p1 the winner", rd(tictactoe.SD, 7) == 1 and rd(tictactoe.WR, 7) == 1,
            (rd(tictactoe.SD, 7), rd(tictactoe.WR, 7)))
    # nobody ever moved -> both stakes go home, whoever settles; p2 cannot join, wait and collect
    st, rd, call = fresh(mod)
    call(A, "1", "open", [8], STAKE); call(B, "2", "join", [8], STAKE)
    st.cursor = 100 + tictactoe.MOVE_CLOCK + 5
    a0, b0 = st.bridge[A], st.bridge[B]
    r = call(A, "3", "abort", [8])                       # the opener settles it
    T.check(f"{name}: nobody moved -> both stakes go back and the game is a draw",
            r.endswith("-> ok") and st.bridge[B] == b0 + STAKE and st.bridge[A] == a0 + STAKE and rd(tictactoe.WR, 8) == 3,
            (r, st.bridge[A] - a0, st.bridge[B] - b0, rd(tictactoe.WR, 8)))
    r = call(B, "4", "abort", [8])
    T.check(f"{name}: ...and it is closed: a second abort is refused", "revert" in r and rd(tictactoe.SD, 8) == 1, r)
# The agreement games (chess, stormhold, pool) do NOT check moves on chain: a stall there may be the honest player
# refusing a corrupt log, so their abort must stay the both-stakes refund — a timeout win would pay the cheater.
from execnode.games import chess, stormhold, pool
for name, mod in (("chess", chess), ("stormhold", stormhold), ("pool", pool)):
    T.check(f"{name}: abort is the refund abort, not the timeout win",
            mod.SRC["abort"] == tictactoe.ABORT_REFUND and mod.SRC["abort"] != tictactoe.SRC["abort"])
# THE PAGES SAY WHAT THE CONTRACT DOES (found 2026-12-25): for two months after abort became a timeout win, the three
# pages, the lobby and the shared badge still promised a refund ("stalling only ever voids"), in all 17 languages — a
# player who believed it left the table and lost the stake. Whoever changes `abort` changes these texts with it.
import json, re
def table(n):
    return json.load(open(os.path.join(_harness.ROOT, "static", "i18n_games", n + ".json"), encoding="utf-8"))
MIN = re.compile(r"30(&nbsp;|\u00a0| )")
RULE = "When a player runs out of time, the pot goes to the one who was waiting. If nobody has moved yet, both stakes go back."
lobby, sdk = table("gameslobby"), table("sdk")
T.check("the move clock is still the ~30 minutes the pages name", 25 <= tictactoe.MOVE_CLOCK * 6.5 / 60 <= 35, tictactoe.MOVE_CLOCK)
for name, p in (("tictactoe", "ttt"), ("connect4", "c4"), ("reversi", "rv")):
    d = table(name)
    page = open(os.path.join(_harness.ROOT, "static", name + ".html"), encoding="utf-8").read()
    T.check(f"{name}: all 17 languages are there", len(d) == 17, len(d))
    for k in ("sub", "fairBody"):
        T.check(f"{name}: {k} says the waiting player takes the pot, on the page too",
                d["en"][f"{p}.{k}"].endswith(RULE) and d["en"][f"{p}.{k}"] in page)
        tails = {l: re.split(MIN, d[l][f"{p}.{k}"])[-1] for l in d}
        other = {l: re.split(MIN, d[l][f"{p}.{'fairBody' if k == 'sub' else 'sub'}"])[-1] for l in d}
        T.check(f"{name}: {k} ends on that rule in every language", tails == other
                and all(MIN.search(d[l][f"{p}.{k}"]) for l in d), [l for l in d if tails[l] != other[l]])
    T.check(f"{name}: whoever opens a table is told, before staking, that the clock starts at the join",
            all(MIN.search(d[l][p + ".startBlurb"]) for l in d) and "starts when your opponent joins" in d["en"][p + ".startBlurb"]
            and d["en"][p + ".startBlurb"] in page)
for k in ("games.ttt.blurb", "games.connect4.blurb"):
    T.check(f"the lobby's {k} says the same", lobby["en"][k].endswith(RULE) and all(MIN.search(lobby[l][k]) for l in lobby))
# the badge belongs to the games that pay on time, and to no refund game
badged = sorted(f[:-5] for f in os.listdir(os.path.join(_harness.ROOT, "static")) if f.endswith(".html") and re.search(
    r'data-fair="[^"]*\bstall\b', open(os.path.join(_harness.ROOT, "static", f), encoding="utf-8").read()))
T.check("the 'out of time loses the pot' badge stands on exactly the four games whose clock pays",
        badged == ["battleship", "connect4", "reversi", "tictactoe"], badged)
js = open(os.path.join(_harness.ROOT, "static", "nadodapp.js"), encoding="utf-8").read()
T.check("the badge says so, in the SDK and its table", '"fairStall", "Out of time loses the pot"' in js
        and sdk["en"]["sdk.fairStall"] == "Out of time loses the pot" and len({sdk[l]["sdk.fairStall"] for l in sdk}) == 17)
T.done("ALL PASS — a player who lets the move clock run out loses the pot")

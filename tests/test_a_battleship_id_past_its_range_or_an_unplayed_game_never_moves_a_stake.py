"""A Battleship game id past 2^32 is refused by every method, a game nobody fired in sends both stakes home, and the
winner has about a day to collect (contract audit 2026-12-30).

A storage slot is field * 2^32 + id, so an unbounded id writes another field of a smaller game. Only open() checked it:
join(g + 3 * 2^32) put the seat count of a RUNNING game back to one, and cancel(g) then paid the opener both stakes.

Run: python3 tests/test_a_battleship_id_past_its_range_or_an_unplayed_game_never_moves_a_stake.py
"""
import _harness
HOME = _harness.isolate("nado-test-battleship-ids-")
import os
os.environ["NADO_ALLOW_PYTHON_KERNELS"] = "1"
os.environ["NADO_EXEC_STATE"] = os.path.join(HOME, "exec.json")
os.environ["NADO_EXEC_DA"] = os.path.join(HOME, "da")
import tempfile
from execnode.state import ExecState
from execnode.games import battleship as bs

T = _harness.Report()
A, B, C = "ndoAAAA" + "A" * 41, "ndoBBBB" + "B" * 41, "ndoCCCC" + "C" * 41
STAKE, BIG = 50_000, 1 << 32


def fresh():
    st = ExecState(os.path.join(tempfile.mkdtemp(dir=HOME), "s.json")); st.cursor = 100
    code = bs.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": bs.ABI, "nonce": "n"}, A, "d")
    cid = st.contract_id(A, code, "n")
    for who in (A, B, C): st.credit_deposit(who, 1_000_000)
    n = [0]
    rd = lambda f, k: int((st.contracts[cid]["storage"].get("slots") or {}).get(str(f * BIG + k), 0))

    def call(who, method, args, value=0):
        n[0] += 1
        return st.apply_blob({"op": "call", "contract": cid, "method": method, "args": args,
                              **({"value": value} if value else {})}, who, str(n[0]))
    return st, rd, call


ok = lambda r: r.endswith("-> ok")

# every method that names a game refuses an id past the range, whatever field it would have reached
st, rd, call = fresh()
T.check("setup: a game with both stakes in", ok(call(A, "open", [5, 11], STAKE)) and ok(call(B, "join", [5, 12], STAKE)))
slots = lambda: dict(st.contracts[next(iter(st.contracts))]["storage"].get("slots") or {})
before = slots()
SHAPES = {"open": [1], "join": [1], "fire": [1], "answer": [0] * 16, "resign": [], "timeout": [], "claim": [0] * 11,
          "forfeit": [], "cancel": []}
T.check("the list covers every method that takes a game id",
        set(SHAPES) == {m for m, a in bs.ABI.items() if (a.get("args") or [""])[0] in ("g", "gameId")}, sorted(bs.ABI))
for m, rest in SHAPES.items():
    # a join that pays nothing is the one that hurt: it needs only a zero where the game's stake would be
    bad = [(k, who[3], v) for k in range(1, 24) for who in (A, B, C) for v in ((0, STAKE) if m in ("open", "join") else (0,))
           if "revert" not in call(who, m, [5 + k * BIG] + rest, v)]
    T.check(f"{m} refuses an id past 2^32", not bad, bad[:4])
T.check("...and the running game is untouched", slots() == before)
T.check("the opener of a running game cannot cancel it", "revert" in call(A, "cancel", [5]))

# nobody fired: the clock running out refunds both
a0, b0 = st.bridge[A], st.bridge[B]
T.check("no refund while the clock runs", "revert" in call(B, "timeout", [5]))
st.cursor += bs.WINDOW + 5
r = call(B, "timeout", [5])
T.check("a game without a shot sends both stakes home", ok(r) and st.bridge[A] == a0 + STAKE and st.bridge[B] == b0 + STAKE,
        (r, st.bridge[A] - a0, st.bridge[B] - b0))
T.check("...and is settled with nothing left inside", rd(bs.SD, 5) == 1 and rd(bs.PT, 5) == 0)
T.check("...once", "revert" in call(B, "timeout", [5]) and "revert" in call(B, "forfeit", [5]))

# a shot was fired and never answered: the one who fired wins, and has a day to collect
call(A, "open", [6, 11], STAKE); call(B, "join", [6, 12], STAKE)
T.check("setup: the opener fires", ok(call(A, "fire", [6, 0])))
st.cursor += bs.WINDOW + 5
a0, b0 = st.bridge[A], st.bridge[B]
T.check("an unanswered shot wins the game for the one who fired", ok(call(A, "timeout", [6])) and rd(bs.WR, 6) == 1
        and st.bridge[A] == a0 and st.bridge[B] == b0)
st.cursor += 14_000
T.check("the winner's pot is still theirs most of a day later", "revert" in call(B, "forfeit", [6]))
st.cursor += 1_000
T.check("after that the other player may take the unclaimed pot", ok(call(B, "forfeit", [6])) and st.bridge[B] == b0 + 2 * STAKE)

# an untaken table still cancels
call(A, "open", [7, 11], STAKE); a0 = st.bridge[A]
T.check("an untaken table still gives its stake back", ok(call(A, "cancel", [7])) and st.bridge[A] == a0 + STAKE)
T.done("ALL PASS — ids are bounded, unplayed games refund, winners have a day")

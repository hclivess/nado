"""One seat's own moves never extend its move clock (Hexholm, Stormhold, Pool, Scrapline; review 2026-12-30).

The contract logs moves and the engine judges them, so an invented move is logged like a real one. While every logged
move re-armed the clock, a losing seat could post one a day and keep the other stakes locked for years (the log holds
999 moves). Now the clock restarts only when a DIFFERENT seat moves:

  1. the first move and every change of seat re-arm it; a second move by the same seat is logged and leaves it alone;
  2. a seat that posts alone runs into the deadline, and the other seat gets its stake back through abort.

Run: python3 tests/test_one_seat_cannot_keep_a_games_move_clock_running.py
"""
import _harness
HOME = _harness.isolate("nado-test-seat-clock-")
import os
os.environ["NADO_EXEC_STATE"] = os.path.join(HOME, "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(HOME, "exec_da")

from execnode.state import ExecState
from execnode.games import hexholm, pool, scrapline, stormhold

T = _harness.Report()
A, B, C = ("ndo" + x * 46 for x in "ABC")
G, STAKE = 7, 50_000

for name, mod, seats, opening in (("hexholm", hexholm, (A, B, C), [G, 3, 111]), ("stormhold", stormhold, (A, B), [G, 1, 111]),
                                  ("pool", pool, (A, B), [G]), ("scrapline", scrapline, (A, B), [G, 1, 111])):
    st = ExecState(os.path.join(HOME, name + ".json")); st.cursor = 100
    code = mod.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "abi": mod.ABI, "nonce": "n"}, A, "d")
    cid = st.contract_id(A, code, "n")
    for who in seats:
        st.credit_deposit(who, 1_000_000)
    n = [0]

    def call(who, method, args, value=0):
        n[0] += 1
        st._block_steps = 0
        st.__dict__["_block_steps_by"] = {}
        return st.apply_blob({"op": "call", "contract": cid, "method": method, "args": args,
                              **({"value": value} if value else {})}, who, f"{name}{n[0]}")

    rd = lambda f: int(st.contracts[cid]["storage"]["slots"].get(str(f * (1 << 32) + G), 0))
    ok = [call(A, "open", opening, STAKE)] + [call(w, "join", [G, 222 + i][:len(mod.ABI["join"]["args"])], STAKE) for i, w in enumerate(seats[1:])]
    T.check(f"{name}: the table fills", all(r.endswith("-> ok") for r in ok), ok)

    log = []
    for at, who, rearms in ((1000, A, True), (2000, A, False), (3000, seats[-1], True), (4000, seats[-1], False),
                            (5000, A, True), (6000, B, True)):
        st.cursor = at
        was, ply = rd(mod.DL), rd(mod.MC)
        r = call(who, "move", [G, 5, ply])
        want = at + mod.MOVE_CLOCK if rearms else was
        if not (r.endswith("-> ok") and rd(mod.MC) == ply + 1 and rd(mod.DL) == want):
            log.append((at, r, rd(mod.MC), rd(mod.DL), want))
    T.check(f"{name}: only a change of seat restarts the clock; every move is logged", not log, log)

    dl = rd(mod.DL)
    for k in range(1, 6):                                   # B stalls: a move of its own every fifth of a day
        st.cursor = 6000 + k * (mod.MOVE_CLOCK // 5) - 10
        call(B, "move", [G, 5, rd(mod.MC)])
    T.check(f"{name}: posting alone does not move the deadline", rd(mod.DL) == dl, (rd(mod.DL), dl))
    st.cursor = dl + 1
    before = {w: st.bridge.get(w, 0) for w in seats}
    r = call(A, "abort", [G])
    T.check(f"{name}: past it everyone's stake comes back", r.endswith("-> ok")
            and all(st.bridge.get(w, 0) - before[w] == STAKE for w in seats), (r, before, dict(st.bridge)))
T.done("ALL PASS — one seat cannot keep the move clock running")

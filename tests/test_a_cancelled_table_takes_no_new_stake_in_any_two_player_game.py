"""A join that lands after the table was cancelled is refused and the joiner keeps the stake, in every game with both.

The two transactions race for real: the page shows the table as open until the cancel is applied, so a player can sign a
join for a table that is already gone. Battleship accepted it until 2026-12-25 (cancel leaves its seat count at 1 and join
read only that), and the stake went into a settled game that nothing pays out of.

The games are found by their methods, so a new one is covered the day it is added.

Run: python3 tests/test_a_cancelled_table_takes_no_new_stake_in_any_two_player_game.py
"""
import _harness
HOME = _harness.isolate("nado-test-cancelled-table-")
import importlib                                                       # noqa: E402
import os                                                              # noqa: E402
import pkgutil                                                         # noqa: E402

os.environ["NADO_ALLOW_PYTHON_KERNELS"] = "1"
from execnode import games                                             # noqa: E402
from execnode.games import _sealed                                       # noqa: E402
from execnode.state import ExecState                                   # noqa: E402

T = _harness.Report()
A, B, HAVE, STAKE, GAME = "ndoALICE", "ndoBOB", 10 ** 9, 10 ** 6, 5


def argument(mod, name):
    """a value the game's own rules accept: a refusal must come from the cancel, never from an argument"""
    if name == "run":                                                   # the sealed games score the challenger's run on the spot
        return next(r for r in range(1 << 16) if mod.score(GAME, r) is not None)
    return {"cap": 2, "picks": mod.picks_word([0]) if name == "picks" else 0}.get(name, 7)


def play(name, mod, steps):
    st = ExecState(os.path.join(HOME, name + "-" + str(len(steps)) + ".json"))
    st.cursor = 1000
    for who in (A, B):
        st.credit_deposit(who, HAVE)
    code = mod.build()
    st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": code, "nonce": "n"}, A, "d")
    cid, out = st.contract_id(A, code, "n"), []
    for i, (who, method, value) in enumerate(steps):
        if method == "wait":            # value blocks go by
            st.cursor += value
            out.append("")
            continue
        args = [GAME] + [argument(mod, a) for a in mod.ABI[method]["args"][1:]]
        out.append(str(st.apply_blob({"op": "call", "contract": cid, "method": method, "args": args,
                                      **({"value": value} if value else {})}, who, "t%d" % i)))
    return st, out


covered, two_step = [], []
for info in pkgutil.iter_modules(games.__path__):
    if info.name.startswith("_") or info.name in ("deploy", "redeploy"):
        continue
    mod = importlib.import_module("execnode.games." + info.name)
    abi = getattr(mod, "ABI", None) or {}
    if not {"open", "join", "cancel"} <= set(abi):
        continue
    covered.append(info.name)
    st, out = play(info.name, mod, [(A, "open", STAKE), (B, "join", STAKE)])
    T.check(f"{info.name}: an open table takes the second stake", out[1].endswith("-> ok") and st.bridge[B] == HAVE - STAKE, out)
    # A sealed duel's opener takes the table back in two calls, CLOSE_CLOCK blocks apart (_sealed.py). INVARIANT: which
    # games do so is read from what the first call did, and a first call that moves no stake must be one of those.
    st, out = play(info.name, mod, [(A, "open", STAKE), (A, "cancel", 0)])
    steps = [(A, "cancel", 0)]
    if out[1].endswith("-> ok") and st.bridge[A] != HAVE:
        two_step.append(info.name)
        steps = [(A, "cancel", 0), (A, "wait", _sealed.CLOSE_CLOCK + 1), (A, "cancel", 0)]
    st, out = play(info.name, mod, [(A, "open", STAKE)] + steps + [(B, "join", STAKE)])
    T.check(f"{info.name}: cancelling returns the opener's stake", out[-2].endswith("-> ok") and st.bridge[A] == HAVE, out)
    T.check(f"{info.name}: a join after the cancel is refused and costs nothing", "revert" in out[-1] and st.bridge[B] == HAVE, out)
T.check("only the sealed duels close in two calls", two_step == sorted(
    ["crossweave", "eightbox", "flipside", "reelwork", "sixfold", "trailpaws", "twentyfold", "wheelwright"]), two_step)
T.check("every game with a seat to take was found", len(covered) >= 10 and "battleship" in covered, covered)
T.done()

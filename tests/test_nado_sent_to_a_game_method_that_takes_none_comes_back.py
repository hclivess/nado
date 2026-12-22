"""NADO sent to a game method that takes no payment comes back to the sender (#249, execnode/games/_lib.value_free).

Before this, a call to e.g. `move` or `settle` carrying value was accepted: the VM never read `value`, the escrow kept
it, and no method could ever pay it out — the NADO sat in the contract for good. Every game contract now prefixes each
method its ABI does not mark `"value": True` with `ctx r7 value ; nez ; notb ; require`, so the call reverts and the
exec layer's revert path refunds the escrow (execnode/state.py apply_blob, _refund).

  1. every game: each value-free method refuses value=1, and each payable method is left exactly as it was;
  2. with value 0, every value-free method behaves exactly as the unguarded code did (random args, empty storage);
  3. a method with eight or more arguments still sees its eighth argument in r7 (the guard puts it back);
  4. end to end on an ExecState: NADO sent with a value-free call leaves the sender's balance where it was.

Run: python3 tests/test_nado_sent_to_a_game_method_that_takes_none_comes_back.py
"""
import os
import sys
import random
import tempfile
import shutil

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-value-free-")   # never the live database (assign, not setdefault)
import atexit; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import importlib                                                        # noqa: E402
from execnode import zkvm2, runtimes                                    # noqa: E402
from execnode.state import ExecState                                    # noqa: E402
from execnode.games import _lib                                         # noqa: E402

GAMES = ["battleship", "bet", "chess", "flipside", "connect4", "crossweave", "eightbox", "trailpaws", "hexholm",
         "lend", "minelayer", "pets", "pool", "reversi", "wheelwright", "scrapline", "sixfold", "reelwork", "stormhold", "twentyfold",
         "tictactoe"]

FAILED = []


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f"   {detail}"))
    if not cond:
        FAILED.append(name)


A = "ndoA" + "a" * 44
AW = runtimes.zkvm_addr_digest(A)          # the VM sees the caller as its address digest


def builds(mod):
    """(guarded, unguarded) code of one game: the unguarded one with value_free switched off for this build."""
    guarded = mod.build()
    real = _lib.value_free
    _lib.value_free = lambda src, abi: dict(src)
    try:
        plain = mod.build()
    finally:
        _lib.value_free = real
    return guarded, plain


def norm(r):
    ok, ret, st = r[0], r[1], r[2]
    return (ok, ret, repr(st) if ok else None)


rng = random.Random(249)
for g in GAMES:
    mod = importlib.import_module("execnode.games." + g)
    guarded, plain = builds(mod)
    abi = mod.ABI
    free = sorted(m for m in guarded if not (isinstance(abi.get(m), dict) and abi[m].get("value")))
    paid = sorted(set(guarded) - set(free))
    check(f"{g}: every method has the guard exactly when the ABI says it takes no value",
          all(guarded[m] != plain[m] for m in free) and all(guarded[m] == plain[m] for m in paid),
          [m for m in free if guarded[m] == plain[m]] + [m for m in paid if guarded[m] != plain[m]])
    refused = [m for m in free if zkvm2.run(guarded, m, AW, [], {}, value=1)[0]]
    check(f"{g}: all {len(free)} value-free methods refuse a call carrying NADO", not refused, refused)
    differs = []
    for m in free:
        n = len(abi.get(m, {}).get("args", []))
        for _ in range(6):
            args = [rng.choice((0, 1, 2, 3, 7, rng.randrange(1 << 32), rng.randrange(1 << 64))) for _ in range(n)]
            a = norm(zkvm2.run(plain, m, AW, args, {}, value=0, cursor=1000, timestamp=10 ** 9))
            b = norm(zkvm2.run(guarded, m, AW, args, {}, value=0, cursor=1000, timestamp=10 ** 9))
            if a != b:
                differs.append((m, args[:9], a[:2], b[:2]))
    check(f"{g}: with no NADO attached, every value-free method does exactly what it did before", not differs,
          differs[:3])

# 3. the r7 restore, on a toy contract that returns its eighth argument
toy = _lib.value_free({"eight": "ret r7"}, {"eight": {"args": ["a%d" % i for i in range(9)]}})
from execnode import zkvmasm                                            # noqa: E402
code = zkvmasm.assemble_contract(toy)
r = zkvm2.run(code, "eight", AW, [0, 1, 2, 3, 4, 5, 6, 777, 8], {}, value=0)
check("a method with 8+ arguments still reads its eighth argument from r7", r[0] and r[1] == 777, r[:2])

# 4. end to end: the sender keeps the NADO
from execnode.games import tictactoe as TT                             # noqa: E402
st = ExecState(os.path.join(tempfile.mkdtemp(dir=os.environ["HOME"]), "s.json"))
st.cursor = 1000
st.bridge[A] = 10 ** 12
tcode = TT.build()
st.apply_blob({"op": "deploy", "runtime": "zkvm", "code": tcode, "abi": TT.ABI, "nonce": "n"}, A, "d")
cid = st.contract_id(A, tcode, "n")
free_m = next(m for m in tcode if not (TT.ABI.get(m) or {}).get("value"))
bal0 = st.bridge[A]
r = st.apply_blob({"op": "call", "contract": cid, "method": free_m, "args": [5], "value": 10 ** 9}, A, "stray")
check(f"tictactoe.{free_m} with 10 NADO attached reverts", "revert" in r, r)
check("...and the sender's balance is exactly what it was", st.bridge[A] == bal0, (bal0, st.bridge[A]))

print("ALL PASS" if not FAILED else f"{len(FAILED)} FAILURES")
sys.exit(1 if FAILED else 0)

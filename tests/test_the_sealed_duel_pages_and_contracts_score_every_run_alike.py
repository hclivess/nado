"""#249: every sealed duel (the successors of blackjack, hold'em, dice, the hamster races, coinflip, roulette and slots). An opener who seals a run
the contract refuses can never open it and loses the pot, so three things score every run alike: the Python reference,
the contract (joined through its own `join`, leaving no scratch behind) and the page's rules (the .mjs leg)."""
import json
import os
import random
import subprocess
import sys
import tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-three-")      # assign, never setdefault (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "state")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "da")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from execnode import zkvm2                                                       # noqa: E402
from execnode.games import _sealed as S, twentyfold, crossweave, eightbox, trailpaws, flipside, wheelwright, reelwork  # noqa: E402

rng = random.Random(249)
A, B, C = 0xA11CE << 80, 0xB0B << 90, 0xCAFE << 70
PAY = zkvm2.IO_PAY if hasattr(zkvm2, "IO_PAY") else 3
checks = []


def ck(name, ok, detail=""):
    checks.append([name, bool(ok), str(detail)])


def a_run(n, X):
    """mostly legal runs, a quarter with one bit off (the reference says whether those still stand)"""
    if n == "twentyfold":
        r = sum(rng.randrange(6) << (3 * i) for i in range(20))
    elif n == "crossweave":
        p = rng.sample(range(1, 21), 16)
        r = sum((c if rng.random() < .95 else 0) << (5 * i) for i, c in enumerate(p))
    elif n == "trailpaws":
        # few runners, so that a leg is often kept and a hamster often tired below 0
        who = rng.sample(range(1, 7), rng.randrange(1, 7)) + [0] * (rng.random() < .3)
        r = sum(rng.randrange(5) << (3 * h) for h in range(6)) + sum(rng.choice(who) << (3 * i) for i in range(6, 18))
    elif n == "flipside":
        r = sum((c if rng.random() < .9 else 0) << (5 * i) for i, c in enumerate(rng.sample(range(1, 26), 8)))
    elif n == "wheelwright":
        r = sum((2 * j + rng.randrange(2) + 1 if rng.random() < .95 else 0) << (5 * i) for i, j in enumerate(rng.sample(range(12), 12)))
    elif n == "reelwork":
        r = sum(rng.randrange(6) << (3 * i) for i in range(10))
    else:
        p = list(range(1, 11))
        if rng.random() < .6:
            rng.shuffle(p)
        r = sum((c if rng.random() < .93 else 0) << (4 * i) for i, c in enumerate(p[:8]))
    return r ^ (1 << rng.randrange(X.RUN_BITS)) if rng.random() < .25 else r


def run(code, st, who, method, *args, value=0, cursor=100, meter=None):
    ok, _, st2, io = zkvm2.run(code, method, who, list(args), st, value=value, cursor=cursor, meter={} if meter is None else meter)
    paid = {}
    for kind, to, amt in (io if ok else []):
        if kind == PAY and amt:
            paid[to] = paid.get(to, 0) + amt
    return ok, (st2 if ok else st), paid


vec = {}
for n, X in (("twentyfold", twentyfold), ("crossweave", crossweave), ("eightbox", eightbox), ("trailpaws", trailpaws),
             ("flipside", flipside), ("wheelwright", wheelwright), ("reelwork", reelwork)):
    code = X.build()
    games = [1, 2, 77, 2 ** 31 - 1] + [rng.randrange(1, 2 ** 31) for _ in range(12)]
    runs = [[g, str(r), X.score(g, r)] for g in games for r in [a_run(n, X) for _ in range(40)] + [0]]
    wrong = dirty = gas = 0
    for g, r, want in runs:
        m = {}
        ok, st, _ = run(code, {}, A, "open", g, 7)
        joined, st, _ = run(code, st, B, "join", g, int(r), meter=m)
        gas = max(gas, m["gas"])
        wrong += joined != (want is not None) or (joined and st.get((S.S2 << 32) + g, 0) != want)
        dirty += any(k >> 32 == S.SCRATCH and v for k, v in st.items())
    refused = sum(x[2] is None for x in runs)
    ck(f"{n}: contract and reference agree on {len(runs) - refused} legal and {refused} refused runs", not wrong and refused > 20 and len(runs) - refused > 300, f"{wrong} wrong")
    ck(f"{n}: a scored run leaves no scratch behind, and the costliest join is a small part of the limit", not dirty and gas < zkvm2.GAS_LIMIT // 3, gas)
    # one staked table to its end: the better run takes both stakes, nothing stays behind
    g = 4242
    ranked = sorted((X.score(g, r), r) for r in (a_run(n, X) for _ in range(200)) if X.score(g, r) is not None)
    (lo, r_lo), (hi, r_hi) = ranked[0], ranked[-1]
    for who, mine, theirs, pay in (("opener", r_hi, r_lo, {A: 200}), ("challenger", r_lo, r_hi, {B: 200}), ("both, a tie", r_hi, r_hi, {A: 100, B: 100})):
        x = mine + (0x1234567890ABCDEF << X.RUN_BITS)
        o1, st, _ = run(code, {}, A, "open", g, S.commit(X.TAG, g, x), value=100)
        o2, st, _ = run(code, st, B, "join", g, theirs, value=100)
        o3, st, paid = run(code, st, A, "reveal", g, x)
        ck(f"{n}: the pot goes to the better run ({who})", lo < hi and o1 and o2 and o3 and paid == pay, paid)
    vec[n] = {"tag": str(X.TAG), "bits": X.RUN_BITS, "runs": runs, "seals": [[g, str(r), str(S.commit(X.TAG, g, int(r)))] for g, r, _ in runs[:20]]}

# ---- the coins banked tables left in the contracts these duels replace; fields 1 banker, 2 bankroll, 3 pot ----
T = 587750730                                               # a live dice table's number
for n, X in (("eightbox", eightbox), ("wheelwright", wheelwright), ("reelwork", reelwork)):
  new = X.build()
  st = {(1 << 32) + T: A, (2 << 32) + T: 1500, (3 << 32) + T: 1500}
  ok, st2, paid = run(new, st, C, "returnBank", T)
  ck(f"{n}: after the upgrade anyone can send an old table's pot home, all of it, to its banker", ok and paid == {A: 1500}, paid)
  ck(f"{n}: ... once", not run(new, st2, C, "returnBank", T)[0])
  ck(f"{n}: ... and a table with an open bet is refused", not run(new, {**st, (4 << 32) + T: 1}, C, "returnBank", T)[0])
  _, duel, _ = run(new, st, A, "open", 99, 7, value=100)
  _, duel, _ = run(new, duel, B, "join", 99, 0, value=100)
  ck(f"{n}: a duel's pot cannot be taken that way, whoever asks", not any(run(new, duel, who, "returnBank", 99)[0] for who in (A, B, C)))
  ck(f"{n}: an old table's number cannot be opened as a duel", not run(new, st, B, "open", T, 7)[0])
  ck(f"{n}: NADO sent to returnBank comes back", not run(new, st, C, "returnBank", T, value=1)[0])

p = subprocess.run(["node", os.path.join(ROOT, "tests", "the_sealed_duel_pages_and_contracts_score_every_run_alike.mjs")],
                   input=json.dumps(vec), capture_output=True, text=True, cwd=ROOT)
if p.returncode or not p.stdout.strip():
    print("FAIL the pages' rules did not run:", p.stderr[-800:])
    sys.exit(1)
res = json.loads(p.stdout.strip().splitlines()[-1])
checks += res["out"]
GAMES = {"twentyfold": twentyfold, "crossweave": crossweave, "eightbox": eightbox, "trailpaws": trailpaws, "flipside": flipside, "wheelwright": wheelwright,
         "reelwork": reelwork}
ck("the reference gives the computer's runs the page's score", all(GAMES[n].score(g, int(r)) == s for n, g, r, s in res["bests"]), len(res["bests"]))
for name, ok, detail in checks:
    print(("ok   " if ok else "FAIL ") + name + (f" ({detail})" if detail else ""))
sys.exit(0 if all(c[1] for c in checks) else 1)

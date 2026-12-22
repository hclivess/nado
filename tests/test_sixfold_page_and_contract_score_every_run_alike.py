"""#249: Sixfold's page scores a run before it seals it, so its rules must be the contract's to the last die — an opener
who seals a run the contract refuses can never open it and loses the pot. The Python reference is compared with the
contract in test_a_sealed_duel_scores_both_runs_by_the_rules_and_pays_every_ending.py; here the page is compared with it."""
import json
import os
import random
import subprocess
import sys
import tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-sixfold-page-")      # assign, never setdefault (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "state")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "da")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from execnode.games import _sealed as S, sixfold as X     # noqa: E402

rng = random.Random(249)


def a_run(g):
    """mostly legal runs, some broken in each way a page could break one"""
    run, n = 0, 6
    for i in range(X.THROWS):
        dice = X.throw(g, i)[:n]
        legal = [m for m in range(1, 1 << n) if X.keep_points([d for j, d in enumerate(dice) if m >> j & 1]) is not None]
        m = rng.choice(legal) if legal and rng.random() < .85 else 0
        bank = 1 if m and rng.random() < .3 else 0
        if rng.random() < .02:
            m, bank = rng.randrange(64), rng.randrange(2)
        run |= (m + 64 * bank) << (7 * i)
        n = 6 if not m or bank else (n - bin(m).count("1")) or 6
        if n < 1:
            n = 6
    return run


def ref(g, run):
    try:
        return X.score(g, run)
    except Exception:
        return None


games = [1, 2, 77, 2 ** 31 - 1] + [rng.randrange(1, 2 ** 31) for _ in range(26)]
runs = [[g, str(r), ref(g, r)] for g in games for r in [a_run(g) for _ in range(40)] + [0]]
xs = [(g, rng.getrandbits(200)) for g in games]
vec = {"tag": str(X.TAG), "run_bits": X.RUN_BITS, "throws": X.THROWS, "runs": runs,
       "deals": [[g, [list(X.throw(g, i)) for i in range(X.THROWS)]] for g in games],
       "seals": [[g, str(x), str(S.commit(X.TAG, g, x))] for g, x in xs]}
refused = sum(r[2] is None for r in runs)
p = subprocess.run(["node", os.path.join(ROOT, "tests", "sixfold_page_and_contract_score_every_run_alike.mjs")],
                   input=json.dumps(vec), capture_output=True, text=True, cwd=ROOT)
if p.returncode or not p.stdout.strip():
    print("FAIL the page's rules did not run:", p.stderr[-800:])
    sys.exit(1)
res = json.loads(p.stdout.strip().splitlines()[-1])
checks = res["out"] + [
    ["both kinds of run were compared", refused > 50 and len(runs) - refused > 500, f"{len(runs) - refused} legal, {refused} refused"],
    ["the reference accepts the page's best runs at the page's score", all(ref(g, int(r)) == s for g, r, s in res["bests"]), ""]]
for name, ok, detail in checks:
    print(("ok   " if ok else "FAIL ") + name + (f" ({detail})" if detail else ""))
sys.exit(0 if all(c[1] for c in checks) else 1)

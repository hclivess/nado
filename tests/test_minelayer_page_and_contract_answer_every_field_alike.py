"""#249: Minelayer's page answers the opponent's picks from the sealed field, and the contract opens a field only when every
answer it gave was true. A page that counts one mine differently costs its owner the pot, so the page's rules are compared
here with the contract's Python reference (itself compared with the contract in
test_a_minelayer_field_is_answered_truly_or_loses_the_pot.py)."""
import json
import os
import random
import subprocess
import sys
import tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-minelayer-page-")      # assign, never setdefault (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "state")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "da")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from execnode.games import minelayer as X     # noqa: E402

rng = random.Random(2491)
fields = [list(range(7)), [0, 5, 30, 35, 14, 15, 20], [7, 8, 9, 13, 15, 19, 20]] + [rng.sample(range(X.CELLS), X.MINES) for _ in range(300)]
rows = []
for cells in fields:
    lay = sum(1 << c for c in cells)
    picks = X.picks_word(rng.sample(range(X.CELLS), rng.randrange(1, X.MAX_PICKS + 1)))
    ans = X.answers_word(lay, picks)
    whole = X.answers_word(lay, X.picks_word(range(X.CELLS)))
    rows.append([cells, str(lay), str(picks), list(X.truths(lay)), str(ans), X.score(ans), str(whole), X.score(whole)])
seals = [(rng.randrange(1, 2 ** 31), int(rows[i][1]) + (rng.getrandbits(128) << X.CELLS)) for i in range(40)]
vec = {"tag": str(X.TAG), "consts": [X.SIZE, X.CELLS, X.MINES, X.TURNS, X.MAX_PICKS, X.LAST, X.SAFE, X.MINE_COST, X.MINE],
       "rows": rows, "seals": [[g, str(x), str(X.seal(g, x))] for g, x in seals]}
p = subprocess.run(["node", os.path.join(ROOT, "tests", "minelayer_page_and_contract_answer_every_field_alike.mjs")],
                   input=json.dumps(vec), capture_output=True, text=True, cwd=ROOT)
if p.returncode or not p.stdout.strip():
    print("FAIL the page's rules did not run:", p.stderr[-800:])
    sys.exit(1)
checks = json.loads(p.stdout.strip().splitlines()[-1])
for name, ok, detail in checks:
    print(("ok   " if ok else "FAIL ") + name + (f" ({detail})" if detail else ""))
sys.exit(0 if checks and all(c[1] for c in checks) else 1)

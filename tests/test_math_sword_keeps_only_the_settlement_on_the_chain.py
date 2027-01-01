"""Math Sword's contract takes one finished battle in one call and nothing else: no coins, no rules of the game, no second
method. The page goes by the calendar while the chain's clock may run days ahead of it, and the entry is taken all the same.
Run: python3 tests/test_math_sword_keeps_only_the_settlement_on_the_chain.py
"""
import _harness
HOME = _harness.isolate("nado-test-mathsword-")
import json

from execnode import zkvm2
from execnode.games import mathsword as m

T = _harness.Report()
code = json.loads(json.dumps(m.build()))
T.check("the entry is the only method", sorted(code) == ["constructor", "post"], sorted(code))
TODAY = 20819
words = [(1 << 255) - 1 - k for k in range(m.WORDS)]


def post(day, score=289, n=12, st=None, value=0, lead=0):
    return zkvm2.run(code, "post", 7, [day, score, n, *words], st or {}, cursor=900000, timestamp=(TODAY + lead) * 86400 + 5,
                     value=value)


ok, _, st, *_ = r = post(TODAY)
T.check("a finished battle is taken", ok, str(r)[:200])
slots = {int(k): v for k, v in (st.get("slots", st) if isinstance(st, dict) else {}).items()}
at = lambda f, i=0: slots.get((f << 32) + i)
T.check("day, player, result, number of moves", (at(m.E_DAY), at(m.E_ADDR), at(m.E_SCORE), at(m.E_N)) == (TODAY, 7, 289, 12), str(slots)[:300])
T.check("every word of the moves is kept whole", [at(m.EW_BASE + k) for k in range(m.WORDS)] == words)
T.check("the chain's clock 82 hours ahead of the calendar", post(TODAY, lead=3)[0])
T.check("...and still a day long over is refused", not post(TODAY, lead=m.LATE + 1)[0])
T.check("a day that has not come is refused", not post(TODAY + 2)[0])
T.check("no moves, too many moves", not post(TODAY, n=0)[0] and not post(TODAY, n=m.MAX_MOVES + 1)[0])
T.check("a result out of all measure is refused", not post(TODAY, score=m.MAX_SCORE)[0])
T.check("coins sent along are refused, so they go back", not post(TODAY, value=5)[0])
T.done()

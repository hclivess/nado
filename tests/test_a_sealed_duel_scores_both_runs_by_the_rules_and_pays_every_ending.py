"""#249: the sealed duel (execnode/games/_sealed.py) on Sixfold. The contract scores a run exactly as the rules do, for
legal runs and refused ones; the deal is known before a stake; and every way a table can end pays all of its pot out."""
import os
import random
import sys

import _harness
_h = _harness.isolate("nado-sealed-")                                   # assign, never setdefault (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(_h, "state")
os.environ["NADO_EXEC_DA"] = os.path.join(_h, "da")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from execnode import zkvm2                                # noqa: E402
from execnode.games import _sealed as S, sixfold as X     # noqa: E402

CODE = X.build()
A, B, C = 0xA11CE << 80, 0xB0B << 90, 0xCAFE << 70
PAY = zkvm2.IO_PAY if hasattr(zkvm2, "IO_PAY") else 3
fails = []


def ck(name, ok):
    print(("ok   " if ok else "FAIL ") + name)
    if not ok:
        fails.append(name)


class Table:
    def __init__(self):
        self.st, self.held, self.got, self.gas = {}, 0, {}, 0

    def call(self, who, method, *args, value=0, cursor=100):
        m = {}
        ok, _, st, io = zkvm2.run(CODE, method, who, list(args), self.st, value=value, cursor=cursor, meter=m)
        self.gas = max(self.gas, m["gas"])
        if ok:
            self.st, self.held = st, self.held + value
            for kind, to, amt in io:
                if kind == PAY:
                    self.held -= amt
                    self.got[to] = self.got.get(to, 0) + amt
        return ok

    def f(self, field, g):
        return self.st.get((field << 32) + g, 0)

    def scratch(self):
        return [k for k in self.st if k >> 32 == S.SCRATCH]


def legal_run(g, rnd):
    n, run = 6, 0
    for i in range(X.THROWS):
        t = X.throw(g, i)[:n]
        opts = [m for m in range(1, 1 << n) if X.keep_points([d for j, d in enumerate(t) if m >> j & 1])]
        if not opts or rnd.random() < .05:
            n = 6
            continue
        m, b = rnd.choice(opts), rnd.random() < .3
        run |= (m | (64 if b else 0)) << (7 * i)
        n = 6 if b else (n - bin(m).count("1")) or 6
    return run


rnd = random.Random(249)
straights = [g for g in range(1, 3000) if any(sorted(X.throw(g, i)) == [1, 2, 3, 4, 5, 6] for i in range(12))][:3]
sixes = [g for g in range(1, 3000) if any(max(X.throw(g, i).count(f) for f in range(1, 7)) >= 5 for i in range(12))][:3]
ok = refused = wrong = dirty = 0
worst = 0
for trial in range(700):
    g = rnd.choice(straights + sixes) if trial % 5 == 0 else rnd.randrange(1, 1 << 32)
    run = legal_run(g, rnd)
    if trial % 3 == 0:
        run ^= 1 << rnd.randrange(X.RUN_BITS)             # one bit off: the reference says whether it still stands
    if trial % 5 == 0 and g in straights:
        i = next(i for i in range(12) if sorted(X.throw(g, i)) == [1, 2, 3, 4, 5, 6])
        run = (63 | 64) << (7 * i)
    want = X.score(g, run)
    t = Table()
    assert t.call(A, "open", g, 7)
    got = t.call(B, "join", g, run)
    worst = max(worst, t.gas)
    if want is None:
        refused += 1
        wrong += got or t.f(S.NN, g) != 1                  # a refused run leaves the seat open
    else:
        ok += 1
        wrong += (not got) or t.f(S.S2, g) != want
    dirty += bool(t.scratch())
ck(f"the contract and the rules agree on {ok} legal and {refused} refused runs", not wrong and ok > 300 and refused > 60)
ck("a scored run leaves no scratch behind", not dirty)
ck(f"the costliest join uses {worst} of {zkvm2.GAS_LIMIT} steps", worst < zkvm2.GAS_LIMIT // 3)
ck("a run wider than its bits is refused", not (lambda t: t.call(A, "open", 9, 7) and t.call(B, "join", 9, 1 << X.RUN_BITS))(Table()))


def runs(g, n=60):
    s = sorted({(X.score(g, r), r) for r in (legal_run(g, rnd) for _ in range(n))})
    return s[0], s[-1]


def seal(g, run, salt=0x1234567890ABCDEF):
    x = run + (salt << X.RUN_BITS)
    return x, S.commit(X.TAG, g, x)


for stake in (0, 5_000_000_000):
    g = 4242
    (lo, lo_run), (hi, hi_run) = runs(g)
    assert lo < hi
    for name, r1, r2, wr, pay in (("the opener's better run takes the pot", hi_run, lo_run, 1, {A: 2 * stake}),
                                  ("the challenger's better run takes the pot", lo_run, hi_run, 2, {B: 2 * stake}),
                                  ("equal scores return both stakes", hi_run, hi_run, 3, {A: stake, B: stake})):
        t = Table()
        x, c = seal(g, r1)
        good = t.call(A, "open", g, c, value=stake) and t.call(B, "join", g, r2, value=stake)
        good = good and not t.call(B, "reveal", g, x) and not t.call(A, "reveal", g, x + 1) and not t.call(A, "cancel", g)
        good = good and t.call(A, "reveal", g, x)
        good = good and {k: v for k, v in t.got.items() if v} == {k: v for k, v in pay.items() if v}
        good = good and t.held == 0 and t.f(S.WR, g) == wr and t.f(S.SD, g) == 1 and t.f(S.PT, g) == 0
        good = good and (t.f(S.X1, g), t.f(S.X2, g)) == (r1, r2) and not t.scratch()
        good = good and not t.call(A, "reveal", g, x) and not t.call(C, "timeout", g, cursor=10**9)
        good = good and S.carry_in_flight({"slots": {str(k): v for k, v in t.st.items()}}) == []
        ck(f"{name} (stake {stake})", good)

    t = Table()
    x, c = seal(g, hi_run)
    t.call(A, "open", g, c, value=stake)
    t.call(B, "join", g, lo_run, value=stake, cursor=100)
    early = t.call(C, "timeout", g, cursor=100 + S.REVEAL_CLOCK)
    open_ = S.carry_in_flight({"slots": {str(k): v for k, v in t.st.items()}})
    late = t.call(C, "timeout", g, cursor=101 + S.REVEAL_CLOCK)
    ck(f"an opener who never opens the seal loses the pot after the clock, not before (stake {stake})",
       not early and open_ and late and t.held == 0 and t.got.get(B, 0) == 2 * stake and t.f(S.WR, g) == 2)

    t = Table()
    bad = 63 << 7 | 127                                    # throw 1 names six dice; almost no deal allows it
    assert X.score(g, bad) is None
    x, c = seal(g, bad)
    t.call(A, "open", g, c, value=stake)
    t.call(B, "join", g, lo_run, value=stake)
    ck(f"a sealed run the rules refuse cannot win: only the timeout is left (stake {stake})",
       not t.call(A, "reveal", g, x) and t.call(B, "timeout", g, cursor=10**6) and t.held == 0)

    # a challenger's run is readable before it lands: an opener who could take the stake back at once would stay only
    # for the runs their seal beats
    N = S.CLOSE_CLOCK
    t = Table()
    t.call(A, "open", g, 5, value=stake)
    ck(f"before anyone joins the opener, nobody else, takes the stake back in two calls (stake {stake})",
       not t.call(B, "cancel", g) and t.call(A, "cancel", g) and t.held == stake and not t.f(S.SD, g)
       and not t.call(B, "cancel", g, cursor=101 + N) and not t.call(A, "cancel", g, cursor=100 + N)
       and t.call(A, "cancel", g, cursor=101 + N) and t.held == 0 and t.got.get(A, 0) == stake
       and not t.call(A, "cancel", g, cursor=200 + N) and not t.call(B, "join", g, lo_run, value=stake))

    t = Table()
    x, c = seal(g, lo_run)
    t.call(A, "open", g, c, value=stake)
    ck(f"an opener who closes the table on seeing a better run still meets it (stake {stake})",
       t.call(A, "cancel", g) and t.call(B, "join", g, hi_run, value=stake, cursor=100 + N)
       and not t.call(A, "cancel", g, cursor=10**6) and t.call(A, "reveal", g, x, cursor=101 + N)
       and t.held == 0 and t.got.get(B, 0) == 2 * stake)

    t = Table()
    t.call(A, "open", g, 5, value=stake)
    t.call(A, "cancel", g)
    ck(f"a run that lands after a table closed is refused, so its stake never leaves (stake {stake})",
       not t.call(B, "join", g, hi_run, value=stake, cursor=101 + N) and t.held == stake)

t = Table()
t.call(A, "open", 8, 5, value=10)
r8 = legal_run(8, rnd)
ck("a different stake, the opener's own seat, a second challenger, a taken number and an empty seal are refused",
   not t.call(B, "join", 8, r8, value=9) and not t.call(A, "join", 8, r8, value=10) and t.call(B, "join", 8, r8, value=10)
   and not t.call(C, "join", 8, r8, value=10) and not t.call(C, "open", 8, 5, value=10) and not t.call(C, "open", 9, 0))
ck("NADO sent to reveal, timeout or cancel comes back (the call reverts)",
   not t.call(A, "reveal", 8, 1, value=1) and not t.call(A, "timeout", 8, value=1, cursor=10**6)
   and not t.call(A, "cancel", 8, value=1))
print("ALL PASS" if not fails else f"{len(fails)} FAILED")
sys.exit(bool(fails))

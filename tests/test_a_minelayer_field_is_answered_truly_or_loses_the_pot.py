"""#249: Minelayer (execnode/games/minelayer.py). Each player clears the field the other laid. The contract accepts the
true answers only, scores exactly as the rules say, moves for the right player at the right ply, and every way a table
can end pays all of its pot out."""
import os
import random
import sys
import tempfile

_h = tempfile.mkdtemp(prefix="nado-minelayer-")
os.environ["HOME"] = _h                                   # assign, never setdefault (CLAUDE.md rule 4)
os.environ["NADO_EXEC_STATE"] = os.path.join(_h, "state")
os.environ["NADO_EXEC_DA"] = os.path.join(_h, "da")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from execnode import zkvm2                                # noqa: E402
from execnode.games import minelayer as M                 # noqa: E402

CODE = M.build()
A, B, C = 0xA11CE << 80, 0xB0B << 90, 0xCAFE << 70
PAY = zkvm2.IO_PAY if hasattr(zkvm2, "IO_PAY") else 3
SALT = 0x5A17 << 100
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


def stored(t):
    return {"slots": {str(k): str(v) for k, v in t.st.items()}}


def lay(rnd, n=M.MINES):
    return sum(1 << i for i in rnd.sample(range(M.CELLS), n))


class Game:
    """two scripted players on one table; steps are methods so a test can stop anywhere"""
    def __init__(self, g, rnd, stake=0, la=None, lb=None):
        self.t, self.g, self.rnd, self.stake = Table(), g, rnd, stake
        self.lay = {A: lay(rnd) if la is None else la, B: lay(rnd) if lb is None else lb}
        self.x = {p: self.lay[p] + (SALT + i << M.CELLS) for i, p in enumerate((A, B))}
        self.asked = {A: 0, B: 0}                         # by the owner of the field
        self.pending, self.ply = 0, 0

    def picks(self, field, n=None):
        free = [i for i in range(M.CELLS) if not (self.asked[field] >> 4 * i) & 1]
        return M.picks_word(self.rnd.sample(free, n or self.rnd.randint(1, M.MAX_PICKS)))

    def start(self):
        ok = self.t.call(A, "open", self.g, M.seal(self.g, self.x[A]), value=self.stake)
        w = self.picks(A)
        ok &= self.t.call(B, "join", self.g, M.seal(self.g, self.x[B]), w, value=self.stake)
        self.asked[A], self.pending, self.ply = w, w, 1
        return ok

    def due(self):
        return A if self.ply % 2 else B

    def answers(self):
        return M.answers_word(self.lay[self.due()], self.pending)

    def move(self, ans=None, n=None):
        me = self.due()
        foe = B if me == A else A
        w = self.picks(foe, n)
        ok = self.t.call(me, "move", self.g, self.answers() if ans is None else ans, w, self.ply)
        self.asked[foe] |= w
        self.pending, self.ply = w, self.ply + 1
        return ok

    def play(self):
        ok = True
        while self.ply < M.LAST:
            ok &= self.move()
        return ok

    def reveal(self, ans=None):
        me = self.due()
        ok = self.t.call(me, "reveal", self.g, self.x[me], self.answers() if ans is None else ans)
        if ok:
            self.pending, self.ply = 0, self.ply + 1
        return ok

    def points(self, field):
        return M.score(M.answers_word(self.lay[field], self.asked[field]))


rnd = random.Random(249)

# whole games, scored as the rules say, paid to the better score
bad, seen, worst = 0, set(), 0
corner = sum(1 << i for i in (0, 1, 2, 6, 8, 12, 13))     # eight-neighbour cells, corners and both edges
edge = sum(1 << i for i in (35, 34, 29, 5, 30, 24, 17))
for n in range(60):
    st = 0 if n % 5 == 0 else 700 + n
    G = Game(n + 1, rnd, st, *((corner, edge) if n % 3 == 0 else (None, None)))
    good = G.start() and G.play() and G.reveal() and G.t.f(M.SD, G.g) == 0 and G.reveal()
    a, b = G.points(B), G.points(A)
    wr = 1 if a > b else 2 if b > a else 3
    seen.add(wr)
    pay = {1: {A: 2 * st}, 2: {B: 2 * st}, 3: {A: st, B: st}}[wr]
    good &= G.t.f(M.WR, G.g) == wr and G.t.f(M.B2, G.g) == 100 + a and G.t.f(M.B1, G.g) == 100 + b
    good &= G.t.held == 0 and {k: v for k, v in G.t.got.items() if v} == {k: v for k, v in pay.items() if v}
    good &= G.t.f(M.X1, G.g) == G.lay[A] and G.t.f(M.X2, G.g) == G.lay[B] and G.t.f(M.PT, G.g) == 0
    good &= not G.t.call(A, "resign", G.g) and not G.t.call(C, "timeout", G.g, cursor=10**6)
    bad += not good
    worst = max(worst, G.t.gas)
ck("60 whole games score and pay exactly by the rules, with every outcome seen", bad == 0 and {1, 2} <= seen)
ck(f"the dearest call stays far under the gas limit ({worst} of 131070)", worst < 13000)

# a tie returns both stakes
G = Game(9, rnd, 500, corner, corner)
w = M.picks_word([3, 4])
G.t.call(A, "open", 9, M.seal(9, G.x[A]), value=500)
G.t.call(B, "join", 9, M.seal(9, G.x[B]), w, value=500)
a = M.answers_word(corner, w)
ok = G.t.call(A, "move", 9, a, w, 1)
for ply in range(2, 8):
    w2 = M.picks_word([[9, 10], [14, 15], [20, 21]][(ply - 2) // 2])
    ok &= G.t.call(A if ply % 2 else B, "move", 9, a, w2, ply)
    a = M.answers_word(corner, w2)
ok &= G.t.call(B, "reveal", 9, G.x[B], a) and G.t.call(A, "reveal", 9, G.x[A], 0)
ck("equal scores return both stakes", ok and G.t.f(M.WR, 9) == 3 and G.t.got == {A: 500, B: 500} and G.t.held == 0)

# a false answer anywhere: the field can never be opened, and the clock pays the opponent
stuck = paid = 0
for n in range(40):
    G = Game(100 + n, rnd, 300)
    G.start()
    liar_ply = rnd.randrange(1, 8)
    while G.ply < M.LAST:
        if G.ply == liar_ply:
            i = rnd.choice([i for i in range(M.CELLS) if (G.pending >> 4 * i) & 1])
            true = (G.answers() >> 4 * i) & 15
            false = rnd.choice([v for v in range(1, 11) if v != true])
            G.move(G.answers() + ((false - true) << 4 * i))
        else:
            G.move()
    liar = A if liar_ply % 2 else B
    while G.due() != liar:
        assert G.reveal()
    stuck += not G.reveal()
    paid += G.t.call(C, "timeout", G.g, cursor=10**6) and G.t.got == {(B if liar == A else A): 600} and G.t.held == 0
ck("a false answer can never be opened, and the opponent takes the pot at the clock", stuck == 40 and paid == 40)

for name, la in (("6 mines", lay(rnd, 6)), ("8 mines", lay(rnd, 8)), ("no mines", 0)):
    G = Game(200, rnd, 10, lay(rnd), la)
    G.start(), G.play()
    ck(f"a field of {name} can never be opened", not G.reveal())

# the wrong player, a stale ply, picks and answers the rules refuse
G = Game(300, rnd, 50)
G.start()
g, good = 300, G.answers()
free = G.picks(B, 2)
one = next(4 * i for i in range(36) if (G.pending >> 4 * i) & 1)
other = next(4 * i for i in range(36) if not (G.pending >> 4 * i) & 1)
T = G.t
ck("only the player whose step it is moves", not T.call(B, "move", g, good, free, 1) and not T.call(C, "move", g, good, free, 1))
ck("a move for another ply is refused", not T.call(A, "move", g, good, free, 2) and not T.call(A, "move", g, good, free, 0))
ck("an unanswered cell is refused", not T.call(A, "move", g, good - (((good >> one) & 15) << one), free, 1))
ck("an answer nobody asked for is refused", not T.call(A, "move", g, good + (1 << other), free, 1))
ck("an answer past the scale is refused", not T.call(A, "move", g, good | (15 << one), free, 1))
ck("no pick, eight picks, a pick of 2 and a cell off the board are refused",
   not any(T.call(A, "move", g, good, p, 1) for p in (0, M.picks_word(range(8)), 2, 1 << 144, 1 << 255)))
ck("an answer off the board is refused", not T.call(A, "move", g, good + (1 << 144), free, 1))
ck("no opening before the picks are done", not T.call(A, "reveal", g, G.x[A], good) and not T.call(B, "reveal", g, G.x[B], 0))
ck("stray NADO on a move is refused", not T.call(A, "move", g, good, free, 1, value=5))
G.move()
G.move(n=1)
again = G.asked[B] & -G.asked[B]
ck("a cell already asked for is refused", not T.call(A, "move", g, G.answers(), again, 3))
G.play()
ck("the opening must match the seal, the player and the last answers",
   not T.call(B, "reveal", g, G.x[B] + 1, G.answers()) and not T.call(A, "reveal", g, G.x[A], 0)
   and not T.call(B, "reveal", g, G.x[B], 0) and not T.call(B, "move", g, G.answers(), G.picks(A, 1), 8))
ck("the challenger opens", G.reveal())
ck("the opener's opening takes no answers", not T.call(A, "reveal", g, G.x[A], 1) and not T.call(B, "reveal", g, G.x[B], 0))
ck("then the opener settles, once", G.reveal() and T.held == 0 and not T.call(A, "reveal", g, G.x[A], 0))

# joining
T = Table()
T.call(A, "open", 7, M.seal(7, 5), value=40)
j = lambda who, **k: T.call(who, "join", k.get("g", 7), k.get("c", 11), k.get("w", 1), value=k.get("v", 40))  # noqa: E731
ck("a join with the wrong stake, no seal, no pick, eight picks, by the opener or on no table is refused",
   not any((j(B, v=39), j(B, c=0), j(B, w=0), j(B, w=M.picks_word(range(8))), j(A), j(B, g=8))))
ck("an id past 32 bits is refused", not T.call(A, "open", 7 + (1 << 32), 5) and not T.call(A, "cancel", 7 + (1 << 32)))
ck("opening a table twice or with no seal is refused", not T.call(C, "open", 7, 5) and not T.call(C, "open", 8, 0))
ck("the opener takes the stake back before a join", not T.call(B, "cancel", 7) and T.call(A, "cancel", 7)
   and T.got == {A: 40} and T.held == 0 and not j(B))

# the clock and resigning, at every ply
ok = True
for ply in range(1, 10):
    for how in ("timeout", "resign A", "resign B"):
        G = Game(400, rnd, 25)
        G.start()
        while G.ply < min(ply, M.LAST):
            G.move()
        if ply == 9:
            G.reveal()
        late = G.due()
        win = {"timeout": B if late == A else A, "resign A": B, "resign B": A}[how]
        ok &= not G.t.call(C, "timeout", 400, cursor=100 + M.CLOCK) and not G.t.call(C, "resign", 400)
        ok &= G.t.call(C, "timeout", 400, cursor=101 + M.CLOCK) if how == "timeout" else G.t.call(A if how[-1] == "A" else B, "resign", 400)
        ok &= G.t.got == {win: 50} and G.t.held == 0 and G.t.f(M.WR, 400) == (1 if win == A else 2)
        ok &= not M.carry_in_flight(stored(G.t))
ck("the late player or the one who resigns loses the whole pot at every ply", ok)
G = Game(401, rnd, 25)
G.start()
ck("an open game is named before a reroll", M.carry_in_flight(stored(G.t)) == ["game 401 is open"])

src = "".join(M.SRC.values())
ck("no block hash, beacon or time enters the contract", not any(w in src for w in ("bhash", "beacon", "ctx r5 time", "ctx r6 time")))

print("\n%s" % ("ALL OK" if not fails else f"FAILED: {fails}"))
sys.exit(bool(fails))

"""
Minelayer (#249): Mines reworked into a duel with no draw in it. Each player LAYS the field the other one clears, so
every mine on the board was put there by the opponent and every number read from it is a fact about their choice.

The board is 6 x 6 and a field holds exactly 7 mines. Both fields are sealed before the first cell is asked for, each
player takes 4 turns, and a turn names 1 to 7 cells of the opponent's field together. A cell comes back as the number
of mines around it (+1 point) or as a mine (-4 points). The higher score takes the pot, equal scores return both stakes.

    open(g, c1)[stake]              c1 = H(TAG, g, x), x = layout + salt * 2^36: the opener's field, sealed
    join(g, c2, picks)[stake]       the challenger seals their own field and asks for their first cells
    move(g, answers, picks, ply)    answer what was asked on your field, ask for cells on theirs (one call)
    reveal(g, x, answers)           after the last picks: open the seal. Challenger first (with the last answers), then
                                    the opener, whose call pays the pot
    timeout(g)                      the player whose step it is stayed away CLOCK blocks: the other takes the pot
    resign(g) · cancel(g)           give the pot to the other player · the opener, before a join: the stake comes back

WHAT KEEPS THE ANSWERS HONEST: an answer is only a claim until the field is opened. reveal() counts the neighbours of
every cell itself and reverts unless EVERY answer given during the game is the true one and the field holds exactly
MINES mines. INVARIANT: a player who answered falsely, or sealed a field that is no field, can therefore never open it,
and the clock hands the pot to the opponent. So the page must compute answers from the sealed layout and never let one
be typed.
INVARIANT: both seals exist before the first pick and no block hash, beacon or clock value enters a score. The only
unknowns are the opponent's decisions.
INVARIANT: `ply` must equal the half-move count, so a retried or re-ordered move can only land once, where it was meant.
INVARIANT: every ending pays the whole pot: reveal the better score (a tie both stakes), timeout and resign the other
player, cancel the opener. A stake of zero is a friendly game.

Words: a layout is 36 bits, cell i = row*6+col. Picks and answers are 36 NIBBLES (cell i = nibble i): a pick is 0/1, an
answer 0 = not asked, 1..9 = a safe cell with that many minus one mines around it, 10 = a mine.
Whose step it is (mc): odd = the opener, even = the challenger. mc 1..7 a move, 8 and 9 the two openings.

Game fields (the duel schema static/duelgame.js reads): 1 nn 2 st 3 pt 4 p1 5 p2 6 sd 7 wr(1/2/3) 8 mc 9 dl 10 list ·
30 c1 31 c2 (seals) · 32 b1 33 b2 (100 + the score made ON field 1 / 2) · 34 x1 35 x2 (opened layouts) · 36 rv ·
37 a1 38 a2 (answers given on field 1 / 2) · 39 q (the cells asked for and not answered yet).  Slot 0 = count.
"""
from execnode.games import _lib
from execnode.games import _sealed as _s
from execnode.games import tictactoe as _t

NN, ST, PT, P1, P2, SD, WR, MC, DL, LIST = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
C1, C2, B1, B2, X1, X2 = 30, 31, 32, 33, 34, 35       # INVARIANT: each pair is adjacent, a side is an offset of 2^32
RV, RULES_OPEN = _s.RV, _s.RULES_OPEN
A1, A2, Q = 37, 38, 39
CLOCK = 14400                 # about a day for each step
SIZE, CELLS, MINES, TURNS, MAX_PICKS = 6, 36, 7, 4, 7
LAST = 2 * TURNS              # mc once every pick is made
SAFE, MINE_COST, BASE = 1, 4, 100
MINE = 10                     # the answer nibble of a mine
TAG = int.from_bytes(b"nado.minelayer.1", "big")
SIDE = 1 << 32
AROUND = (0, 1, 2, 8, 10, 16, 17, 18)                 # the eight neighbours, in nibbles, on a board 8 wide


# ---- the rules in Python: the reference the contract and static/minelayerrules.js are tested against ----
def seal(g, x):
    return _lib.vm_hash([TAG, g, x])


def truths(layout):
    """the true answer nibble of every cell"""
    def mine(r, c):
        return 0 <= r < SIZE and 0 <= c < SIZE and (layout >> (r * SIZE + c)) & 1
    out = []
    for i in range(CELLS):
        r, c = divmod(i, SIZE)
        near = sum(mine(r + dr, c + dc) for dr in (-1, 0, 1) for dc in (-1, 0, 1) if dr or dc)
        out.append(MINE if mine(r, c) else near + 1)
    return out


def picks_word(cells):
    return sum(1 << (4 * i) for i in cells)


def answers_word(layout, picks):
    return sum(t << (4 * i) for i, t in enumerate(truths(layout)) if (picks >> (4 * i)) & 15)


def score(answers):
    cells = [(answers >> (4 * i)) & 15 for i in range(CELLS)]
    return sum(SAFE for a in cells if 0 < a < MINE) - MINE_COST * cells.count(MINE)


# ---- the contract ----
_RUNNING = f"""
        slot r4 {NN} r0
        sload r5 r4
        movi r6 2
        eq r5 r6
        require r5
        slot r4 {SD} r0
        sload r5 r4
        nez r5
        notb r5
        require r5                  ; two players, not settled"""

_CLOCK = f"""
        slot r4 {DL} r0
        ctx r5 cursor
        movi r7 {CLOCK}
        add r5 r7
        sstore r4 r5"""


def _walk(label):
    """r1 = answers, r2 = picks, r3 = the cells asked for, r4 = answers the picked field already gave -> r5 = CELLS*64 +
    the number of picks. Every asked cell is answered and no other, every pick is a cell not asked before. Uses all."""
    return f"""
        movi r5 0
    {label}:
        movi r6 16
        divmod r1 r6
        mov r0 r7                   ; the answer to this cell
        movi r7 {MINE + 1}
        mov r6 r0
        lt r6 r7
        require r6
        movi r6 16
        divmod r3 r6
        nez r0
        eq r0 r7
        require r0                  ; answered exactly when asked
        divmod r2 r6
        mov r0 r7                   ; picked?
        notb r7                     ; reverts on anything but 0 / 1
        add r5 r0
        movi r7 64
        add r5 r7
        divmod r4 r6
        mul r7 r0
        nez r7
        notb r7
        require r7                  ; never asked before
        mov r0 r5
        movi r7 {CELLS * 64}
        lt r0 r7
        jnz r0 @{label}
        add r1 r2
        nez r1
        notb r1
        require r1                  ; nothing past the last cell"""


_COUNT = f"""
        movi r6 {CELLS * 64}
        sub r5 r6
        mov r6 r5
        nez r6
        require r6
        movi r6 {MAX_PICKS + 1}
        lt r5 r6
        require r5                  ; 1 to {MAX_PICKS} cells
        movi r7 0
        arg r0 r7"""

_JOIN = f"""
        mov r5 r1
        nez r5
        require r5                  ; a zero commit reads as "no seal"
        slot r4 {NN} r0
        sload r5 r4
        movi r6 1
        eq r5 r6
        require r5
        slot r4 {SD} r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        ctx r3 value
        slot r4 {ST} r0
        sload r5 r4
        eq r5 r3
        require r5                  ; the stake matches
        ctx r6 caller
        slot r4 {P1} r0
        sload r5 r4
        eq r5 r6
        notb r5
        require r5                  ; two different players
        slot r4 {P2} r0
        sstore r4 r6
        slot r4 {PT} r0
        sload r5 r4
        add r5 r3
        sstore r4 r5
        slot r4 {NN} r0
        movi r5 2
        sstore r4 r5
        slot r4 {MC} r0
        movi r5 1
        sstore r4 r5
        slot r4 {C2} r0
        sstore r4 r1
        slot r4 {Q} r0
        sstore r4 r2{_CLOCK}
        movi r1 0
        movi r3 0
        movi r4 0{_walk("jw")}{_COUNT}
        ret r0"""

# the mover's side offset (0 the opener, 2^32 the challenger) from mc in r5 -> r6; uses r7, r4
_SIDE = f"""
        mov r4 r5
        movi r7 2
        divmod r4 r7
        notb r7
        movi r6 {SIDE}
        mul r6 r7"""

_MOVE = f"""{_RUNNING}
        slot r4 {MC} r0
        sload r5 r4
        eq r3 r5
        require r3                  ; the ply this move was made for
        mov r3 r5
        movi r4 {LAST}
        lt r3 r4
        require r3{_SIDE}
        slot r4 {P1} r0
        add r4 r6
        sload r5 r4
        ctx r7 caller
        eq r5 r7
        require r5                  ; the player whose step it is
        slot r4 {Q} r0
        sload r3 r4
        slot r5 {A2} r0
        sub r5 r6
        sload r4 r5                 ; what the opponent's field has answered so far{_walk("mw")}{_COUNT}
        slot r4 {MC} r0
        sload r5 r4
        mov r3 r5
        movi r7 1
        add r3 r7
        sstore r4 r3{_SIDE}
        movi r7 1
        arg r1 r7
        slot r4 {A1} r0
        add r4 r6
        sload r5 r4
        add r5 r1
        sstore r4 r5                ; my field's answers, joined to the earlier ones
        movi r7 2
        arg r2 r7
        slot r4 {Q} r0
        sstore r4 r2{_CLOCK}
        ret r0"""


def _expand_row():
    """six cells: r1 = layout, r3 += mine << r4's nibble, r5 += mine; r6 = 2, r0 = 16"""
    return """
        divmod r1 r6
        add r5 r7
        mul r7 r4
        add r3 r7
        mul r4 r0""" * SIZE


def _score_row():
    """six cells: r1 = layout, r2 = answers, r3 = neighbour counts, r5 = score so far"""
    return "".join(f"""
        movi r6 16
        divmod r3 r6
        mov r0 r7
        movi r6 1
        add r0 r6
        movi r6 2
        divmod r1 r6
        movi r6 {MINE}
        sub r6 r0
        mul r6 r7
        add r0 r6                   ; the true answer: mines around + 1, or {MINE} on a mine
        movi r6 16
        divmod r2 r6
        mov r6 r7
        nez r6
        notb r6
        jnz r6 @skip{c}
        eq r0 r7
        require r0                  ; the answer given was true
        movi r6 {MINE}
        eq r7 r6
        movi r6 {SAFE + MINE_COST}
        mul r7 r6
        sub r5 r7
        movi r6 {SAFE}
        add r5 r6
    skip{c}:""" for c in range(SIZE))


_REVEAL = f"""{_RUNNING}
        slot r4 {MC} r0
        sload r5 r4
        movi r6 {LAST}
        sub r5 r6
        notb r5                     ; {LAST}: the challenger opens. {LAST + 1}: the opener. Anything else reverts
        movi r6 {SIDE}
        mul r6 r5
        slot r4 {P1} r0
        add r4 r6
        sload r5 r4
        ctx r7 caller
        eq r5 r7
        require r5
        movi r3 {TAG}
        hash r5 <- r3 r0 r1
        slot r4 {C1} r0
        add r4 r6
        sload r7 r4
        eq r5 r7
        require r5                  ; this is what was sealed
        mov r1 r2
        movi r2 0
        slot r4 {Q} r0
        sload r3 r4
        movi r4 0{_walk("rw")}
        movi r7 0
        arg r0 r7
        movi r7 2
        arg r2 r7
        slot r4 {Q} r0
        movi r5 0
        sstore r4 r5
        slot r4 {MC} r0
        sload r5 r4
        mov r3 r5
        movi r7 1
        add r3 r7
        sstore r4 r3{_SIDE}{_CLOCK}
        slot r4 {A1} r0
        add r4 r6
        sload r5 r4
        add r2 r5
        sstore r4 r2                ; every answer this field gave
        movi r7 1
        arg r1 r7
        movi r5 {1 << CELLS}
        divmod r1 r5
        mov r1 r7                   ; the layout, without its salt
        slot r4 {X1} r0
        add r4 r6
        sstore r4 r1
        movi r3 0
        movi r4 1
        movi r5 0
        movi r6 2
        movi r0 16
    grow:{_expand_row()}
        mul r4 r0
        mul r4 r0                   ; two empty columns, so a sum never leaks into the next row
        mov r7 r4
        movi r6 {16 ** (8 * SIZE)}
        lt r7 r6
        movi r6 2
        jnz r7 @grow
        movi r6 {MINES}
        eq r5 r6
        require r5                  ; a field holds exactly {MINES} mines
        movi r6 {sum(16 ** k for k in AROUND)}
        mul r3 r6                   ; the mines around every cell, all at once
        movi r6 {16 ** 9}
        divmod r3 r6
        movi r7 1
        arg r1 r7
        movi r6 {1 << CELLS}
        divmod r1 r6
        mov r1 r7
        movi r5 {BASE}
        movi r4 0
    rows:{_score_row()}
        movi r6 256
        divmod r3 r6
        movi r6 1
        add r4 r6
        mov r7 r4
        movi r6 {SIZE}
        lt r7 r6
        jnz r7 @rows
        movi r7 0
        arg r0 r7
        slot r4 {MC} r0
        sload r3 r4                 ; {LAST + 1} after the challenger's opening, {LAST + 2} after the opener's
        movi r6 {LAST + 1}
        eq r3 r6
        jnz r3 @first
        slot r4 {B1} r0
        sstore r4 r5
        slot r4 {B2} r0
        sload r1 r4                 ; the opener scored on field 2
        mov r2 r5                   ; the challenger on field 1
        slot r4 {SD} r0
        movi r5 1
        sstore r4 r5
        slot r4 {PT} r0
        sload r3 r4
        movi r5 0
        sstore r4 r5
        mov r5 r1
        eq r5 r2
        jnz r5 @tie
        lt r2 r1
        jnz r2 @one
        slot r4 {P2} r0
        sload r6 r4
        pay r6 r3
        movi r5 2
        jmp @out
    one:
        slot r4 {P1} r0
        sload r6 r4
        pay r6 r3
        movi r5 1
        jmp @out
    tie:
        slot r4 {ST} r0
        sload r3 r4
        slot r4 {P1} r0
        sload r6 r4
        pay r6 r3
        slot r4 {P2} r0
        sload r6 r4
        pay r6 r3
        movi r5 3
    out:
        slot r4 {WR} r0
        sstore r4 r5
        ret r0
    first:
        slot r4 {B2} r0
        sstore r4 r5
        ret r0"""

_TIMEOUT = f"""{_RUNNING}
        slot r4 {DL} r0
        sload r5 r4
        ctx r6 cursor
        lt r5 r6
        require r5
        slot r4 {SD} r0
        movi r5 1
        sstore r4 r5
        slot r4 {PT} r0
        sload r3 r4
        movi r5 0
        sstore r4 r5
        slot r4 {MC} r0
        sload r5 r4{_SIDE}
        slot r4 {P2} r0
        sub r4 r6
        sload r1 r4
        pay r1 r3                   ; the player who was NOT due
        slot r4 {WR} r0
        movi r5 2
        sub r5 r7
        sstore r4 r5                ; the opener was late -> 2, the challenger -> 1
        ret r0"""

SRC = {"open": _s.src(TAG, CELLS, "")["open"], "join": _JOIN, "move": _MOVE, "reveal": _REVEAL, "timeout": _TIMEOUT,
       "resign": _t.SRC["resign"], "cancel": _t.SRC["cancel"]}

ABI = {
    "open": {"args": ["gameId", "commit"], "value": True},
    "join": {"args": ["gameId", "commit", "picks"], "value": True},
    "move": {"args": ["gameId", "answers", "picks", "ply"]},
    "reveal": {"args": ["gameId", "x", "answers"]},
    "timeout": {"args": ["gameId"]},
    "resign": {"args": ["gameId"]},
    "cancel": {"args": ["gameId"]},
    "_view": {
        "maps": {"nn": NN, "st": ST, "pt": PT, "p1": P1, "p2": P2, "sd": SD, "wr": WR, "mc": MC, "dl": DL,
                 "c1": C1, "c2": C2, "b1": B1, "b2": B2, "x1": X1, "x2": X2, "rv": RV, "a1": A1, "a2": A2, "q": Q},
        "index": {"cnt": 0, "list": LIST},
        "addr": ["p1", "p2"],
    },
}
def build():
    from execnode import zkvmasm
    # _lib.id_guard: ids stay under 2^32. Kept inside build(): tests/test_contract_id_bounds.py reads the plan here.
    ID_GUARDS = {m: ["r0"] for m in ("open", "join", "move", "reveal", "timeout", "resign", "cancel")}
    return zkvmasm.assemble_contract(_lib.value_free(_lib.guard_ids(SRC, ID_GUARDS), ABI))


def carry_in_flight(storage):
    """Why this contract cannot cross a reroll yet ([] = it can): an open game. Its deadline is an old-chain height; it
    is played out, resigned, cancelled or timed out first."""
    return [f"game {g} is open" for g in _lib.pvp_games_in_flight(storage, NN, SD, LIST)]

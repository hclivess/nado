"""
Flipside — a duel of turning discs (#249; coinflip's successor, upgraded in place at the same contract id). The table's
number fixes a 5 x 5 board of two-sided discs, each with an arrow, all of it visible before anyone stakes. Both players
plan their turns on the same board; the better board wins (_sealed.py is the seal, the escrow and every payout). Nothing
is tossed after a stake.

THE RULES (static/flipsiderules.js and score() below are the same ones; tests/test_the_sealed_duel_pages_* compares them):
  * A disc shows its gold or its blue side and carries an arrow that never changes: up, right, down or left.
  * A turn picks a disc: it and every disc from it to the edge, along its arrow, turn over.
  * At most eight turns, each disc picked at most once. Their order changes nothing.
  * Each group of n gold discs that touch by their sides scores n x n.

RUN: eight slots of 5 bits: 0 = unused, 1..25 = the disc, row by row.
"""
from execnode.games import _lib, _sealed

TAG = int.from_bytes(b"nado.flipside.1", "big")      # domain-separates the deal and the seal from every other hash
SIDE, TURNS = 5, 8
DISCS = SIDE * SIDE
RUN_BITS = 5 * TURNS


# ---- the reference (the tests' oracle; the page's copy is static/flipsiderules.js) -------------------------------
def deal(g):
    """(gold, arrows): one entry a disc, row by row. Arrows: 0 up, 1 right, 2 down, 3 left."""
    lo = lambda i: _lib.vm_hash([TAG, g, i]) & 0xffffffff
    face = lo(0)
    return [face >> i & 1 for i in range(DISCS)], [lo(i + 1) % 4 for i in range(DISCS)]


def swept(disc, arrow):
    """the discs a turn of `disc` turns over"""
    r, c = divmod(disc, SIDE)
    dr, dc = ((-1, 0), (0, 1), (1, 0), (0, -1))[arrow]
    out = []
    while 0 <= r < SIDE and 0 <= c < SIDE:
        out.append(r * SIDE + c)
        r, c = r + dr, c + dc
    return out


def score(g, run):
    """the score of a run at table g, or None when the rules refuse it"""
    gold, arrows = deal(g)
    used = set()
    for _ in range(TURNS):
        run, d = run >> 5, run & 31
        if d:
            if d > DISCS or d in used:
                return None
            used.add(d)
            for i in swept(d - 1, arrows[d - 1]):
                gold[i] ^= 1
    if run:
        return None
    total = 0
    for i in range(DISCS):
        if not gold[i]:
            continue
        gold[i], stack, n = 0, [i], 0
        while stack:
            r, c = divmod(stack.pop(), SIDE)
            n += 1
            for a, b in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
                if 0 <= a < SIDE and 0 <= b < SIDE and gold[a * SIDE + b]:
                    gold[a * SIDE + b] = 0
                    stack.append(a * SIDE + b)
        total += n * n
    return total


# ---- the contract's score fragment -------------------------------------------------------------------------------
# Boards are 7 wide here: a ring of cells that are never gold ends every group at the edge.
W = SIDE + 2
_USED = _sealed.var(0)                                   # + disc 1..25
_ODD = _sealed.var(DISCS + 1)                            # + cell: turned over an odd number of times
_GOLD = _ODD + W * W                                     # + cell: gold side up after the turns
_STACK = _GOLD + W * W                                   # the flood's stack, zeroed as it is popped
_RUN = _STACK + DISCS + 1

SCORE = f"""
    movi r6 {TURNS}
s_slot:
    movi r2 32
    divmod r1 r2
    movi r2 {_RUN}
    sstore r2 r1
    mov r2 r7
    nez r2
    notb r2
    jnz r2 @s_next
    mov r4 r7                   ; r4 = the disc, 1..25
    mov r2 r4
    movi r3 {DISCS + 1}
    lt r2 r3
    require r2
    movi r2 {_USED}
    add r2 r4
    sload r3 r2
    notb r3
    require r3                  ; each disc once
    movi r3 1
    sstore r2 r3
    mov r3 r4
    movi r2 1
    sub r3 r2
    movi r2 {SIDE}
    divmod r3 r2
    mov r5 r7                   ; r3 = row, r5 = column
    movi r2 {TAG}
    hash r1 <- r2 r0 r4
    lo32 r1
    movi r2 4
    divmod r1 r2                ; r7 = the arrow
    mov r4 r3
    movi r2 {W}
    mul r4 r2
    add r4 r5
    movi r2 {_ODD + W + 1}
    add r4 r2                   ; r4 = the disc's cell
    mov r2 r7
    nez r2
    jnz r2 @s_right
    movi r2 1                   ; up: row + 1 cells
    add r3 r2
    mov r5 r3
    movi r2 {W}
    movi r3 0
    sub r3 r2
    jmp @s_turn
s_right:
    movi r2 1
    sub r7 r2
    mov r2 r7
    nez r2
    jnz r2 @s_down
    movi r2 {SIDE}              ; right: 5 - column cells
    sub r2 r5
    mov r5 r2
    movi r3 1
    jmp @s_turn
s_down:
    movi r2 1
    sub r7 r2
    jnz r7 @s_left
    movi r5 {SIDE}              ; down: 5 - row cells
    sub r5 r3
    movi r3 {W}
    jmp @s_turn
s_left:
    movi r2 1                   ; left: column + 1 cells
    add r5 r2
    movi r3 0
    sub r3 r2
s_turn:
    sload r2 r4
    notb r2
    sstore r4 r2
    add r4 r3
    movi r2 1
    sub r5 r2
    mov r2 r5
    nez r2
    jnz r2 @s_turn
s_next:
    movi r2 {_RUN}
    sload r1 r2
    movi r2 1
    sub r6 r2
    mov r2 r6
    nez r2
    jnz r2 @s_slot
    movi r2 {TAG}
    movi r4 0
    hash r1 <- r2 r0 r4
    lo32 r1                     ; r1 = the faces, a bit a disc
    movi r6 0
s_face:
    movi r2 2
    divmod r1 r2
    mov r5 r7
    mov r3 r6
    movi r2 {SIDE}
    divmod r3 r2
    movi r2 {W}
    mul r3 r2
    add r3 r7
    movi r2 {_ODD + W + 1}
    add r3 r2
    sload r4 r3
    eq r5 r4
    notb r5                     ; gold after the turns
    movi r2 {W * W}
    add r3 r2
    sstore r3 r5
    movi r2 1
    add r6 r2
    mov r2 r6
    movi r3 {DISCS}
    lt r2 r3
    jnz r2 @s_face
    movi r1 0                   ; r1 = the score
    movi r7 1
    movi r3 {_STACK}
    movi r6 {_GOLD + W + 1}
s_scan:
    sload r2 r6
    notb r2
    jnz r2 @s_dark
    movi r2 0
    sstore r6 r2
    sstore r3 r6
    add r3 r7
    movi r5 0                   ; r5 = the group's size
s_pop:
    sub r3 r7
    sload r4 r3
    movi r2 0
    sstore r3 r2
    add r5 r7
""" + "".join(f"""
    {step}
    sload r2 r4
    notb r2
    jnz r2 @s_n{k}
    movi r2 0
    sstore r4 r2
    sstore r3 r4
    add r3 r7
s_n{k}:""" for k, step in enumerate(("add r4 r7", "movi r2 2\n sub r4 r2", f"movi r2 {W - 1}\n sub r4 r2", f"movi r2 {2 * W}\n add r4 r2"))) + f"""
    movi r2 {_STACK}
    lt r2 r3
    jnz r2 @s_pop
    mul r5 r5
    add r1 r5
s_dark:
    add r6 r7
    mov r2 r6
    movi r4 {_GOLD + W * (W - 1)}
    lt r2 r4
    jnz r2 @s_scan
    movi r2 {_RUN}
    movi r3 0
    sstore r2 r3
    movi r5 {_USED + 1}
    movi r4 {_GOLD}
s_zero:
    sstore r5 r3
    add r5 r7
    mov r2 r5
    lt r2 r4
    jnz r2 @s_zero
"""

ABI, carry_in_flight = _sealed.ABI, _sealed.carry_in_flight


def build():
    return _sealed.build(TAG, RUN_BITS, SCORE)

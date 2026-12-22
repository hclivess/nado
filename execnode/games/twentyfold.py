"""
Twentyfold — a stacking duel (#249; the successor of the banked blackjack tables, upgraded in place at the same contract
id). The table's number fixes twenty tiles, all of them visible before anyone stakes. Both players stack the same twenty
tiles; the better score wins (_sealed.py is the seal, the escrow and every payout). There is no dealer and no draw.

THE RULES (static/twentyfoldrules.js and score() below are the same ones; tests/test_twentyfold_crossweave_eightbox_* compares them):
  * Twenty tiles in a fixed order, each a number 1..9 and one of four marks. Every tile goes on one of five stacks, in
    that order, or stays out.
  * A stack scores the sum of its numbers, 5 more for each tile that lies on one with the same mark, and 20 more when the
    sum is exactly 20. A stack over 20 scores nothing.

RUN: 3 bits per tile, tile 0 lowest: 0 = left out, 1..5 = the stack.
"""
from execnode.games import _lib, _sealed

TAG = int.from_bytes(b"nado.twentyfold.1", "big")    # domain-separates the deal and the seal from every other hash
TILES, STACKS, NUMBERS, MARKS = 20, 5, 9, 4
FULL, FULL_BONUS, MATCH = 20, 20, 5
RUN_BITS = 3 * TILES


# ---- the reference (the tests' oracle; the page's copy is static/twentyfoldrules.js) -----------------------------
def tile(g, i):
    """(number 1..9, mark 0..3) of tile i at table g"""
    v = (_lib.vm_hash([TAG, g, i]) & 0xffffffff) % (NUMBERS * MARKS)
    return v % NUMBERS + 1, v // NUMBERS


def score(g, run):
    """the score of a run at table g, or None when the rules refuse it"""
    total, last, extra = [0] * 6, [None] * 6, [0] * 6
    for i in range(TILES):
        run, s = run >> 3, run & 7
        if s > STACKS:
            return None
        if s:
            n, m = tile(g, i)
            total[s] += n
            extra[s] += MATCH * (last[s] == m)
            last[s] = m
    if run:
        return None
    return sum(t + e + FULL_BONUS * (t == FULL) for t, e in zip(total, extra) if t <= FULL)


# ---- the contract's score fragment -------------------------------------------------------------------------------
_SUM, _LAST, _EXTRA = _sealed.var(0), _sealed.var(8), _sealed.var(16)      # each + stack 1..5; _LAST holds mark + 1

SCORE = f"""
    mov r6 r1                   ; r6 = the run, r5 = the tile
    movi r5 0
s_tile:
    movi r2 8
    divmod r6 r2
    mov r4 r7                   ; r4 = its stack
    mov r2 r4
    nez r2
    notb r2
    jnz r2 @s_next
    mov r2 r4
    movi r3 {STACKS + 1}
    lt r2 r3
    require r2                  ; there are five stacks
    movi r2 {TAG}
    hash r1 <- r2 r0 r5
    lo32 r1
    movi r2 {NUMBERS * MARKS}
    divmod r1 r2
    mov r1 r7
    movi r2 {NUMBERS}
    divmod r1 r2                ; r1 = mark, r7 = number - 1
    movi r2 {_SUM}
    add r2 r4
    sload r3 r2
    add r3 r7
    movi r7 1
    add r3 r7
    sstore r2 r3
    add r1 r7
    movi r2 {_LAST}
    add r2 r4
    sload r3 r2
    sstore r2 r1
    eq r3 r1
    movi r2 {MATCH}
    mul r3 r2
    movi r2 {_EXTRA}
    add r2 r4
    sload r1 r2
    add r1 r3
    sstore r2 r1
s_next:
    movi r2 1
    add r5 r2
    mov r2 r5
    movi r3 {TILES}
    lt r2 r3
    jnz r2 @s_tile
    movi r1 0                   ; r1 = the score, r5 = the stack
    movi r5 1
s_stack:
    movi r7 0
    movi r2 {_SUM}
    add r2 r5
    sload r3 r2
    sstore r2 r7
    movi r2 {_LAST}
    add r2 r5
    sstore r2 r7
    movi r2 {_EXTRA}
    add r2 r5
    sload r4 r2
    sstore r2 r7
    add r4 r3
    mov r2 r3
    movi r7 {FULL}
    eq r2 r7
    movi r7 {FULL_BONUS}
    mul r2 r7
    add r4 r2
    movi r7 {FULL + 1}
    lt r3 r7
    mul r4 r3                   ; over twenty: nothing
    add r1 r4
    movi r2 1
    add r5 r2
    mov r2 r5
    movi r3 {STACKS + 1}
    lt r2 r3
    jnz r2 @s_stack
"""

ABI = _sealed.ABI
carry_in_flight = _sealed.carry_in_flight


def build():
    return _sealed.build(TAG, RUN_BITS, SCORE)

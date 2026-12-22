"""
Reelwork — a duel of pulled reels (#249; the slot machines' successor, upgraded in place at the same contract id). The
table's number fixes five reels of twelve pictures, every one of them visible before anyone stakes. Both players plan ten
pulls on the same reels; the better plan wins (_sealed.py is the seal, the escrow and every payout). Nothing spins: a
pull moves one reel by exactly one picture.

THE RULES (static/reelworkrules.js and score() below are the same ones; tests/test_the_sealed_duel_pages_* compares them):
  * The window shows three rows of each reel. A pull moves the chosen reel down by one: the next picture comes in on top.
  * After a pull, each row of the window looks at the pulled reel's picture and its equal neighbours, side by side. Two
    or more in line score their count times itself: 4, 9, 16 or 25.
  * At most ten pulls. The order matters.

RUN: ten slots of 3 bits: 0 = no pull, 1..5 = the reel.
"""
from execnode.games import _lib, _sealed

TAG = int.from_bytes(b"nado.reelwork.1", "big")      # domain-separates the deal and the seal from every other hash
REELS, LENGTH, KINDS, ROWS, PULLS = 5, 12, 5, 3, 10
RUN_BITS = 3 * PULLS


# ---- the reference (the tests' oracle; the page's copy is static/reelworkrules.js) -------------------------------
def deal(g):
    """five reels of twelve pictures 0..4; the window starts on pictures 0, 1 and 2, counted from its bottom row"""
    out = []
    for k in range(REELS):
        v = _lib.vm_hash([TAG, g, k]) & 0xffffffff
        out.append([v // KINDS ** i % KINDS for i in range(LENGTH)])
    return out


def score(g, run):
    """the score of a run at table g, or None when the rules refuse it"""
    reels = deal(g)
    at, total = [0] * REELS, 0
    for _ in range(PULLS):
        run, k = run >> 3, (run & 7) - 1
        if k < 0:
            continue
        if k >= REELS:
            return None
        at[k] += 1
        for row in range(ROWS):
            line = [reels[j][(at[j] + row) % LENGTH] for j in range(REELS)]
            a = b = k
            while a > 0 and line[a - 1] == line[k]:
                a -= 1
            while b < REELS - 1 and line[b + 1] == line[k]:
                b += 1
            n = b - a + 1
            total += n * n if n > 1 else 0
    return None if run else total


# ---- the contract's score fragment -------------------------------------------------------------------------------
# Reels 1..5 lie between two empty ones, so a line ends by itself. A reel is 13 cells: ten pulls plus three rows reach
# picture 12, which is picture 0 again, so nothing has to wrap.
S = LENGTH + 1
_PIC = _sealed.var(0)                                    # + reel * 13 + i: the picture + 1
_AT = _PIC + S * (REELS + 2)                             # + reel 0..6: the address of its lowest visible picture
_RUN, _PULL, _TOTAL, _SLOT = (_AT + REELS + 2 + j for j in range(4))
_END = _SLOT + 1

SCORE = f"""
    movi r2 {_RUN}
    sstore r2 r1
    movi r6 0                   ; the reels, the empty ones included
s_reel:
    mov r3 r6
    movi r2 {S}
    mul r3 r2
    movi r2 {_PIC}
    add r3 r2                   ; r3 = the reel's first cell
    movi r2 {_AT}
    add r2 r6
    sstore r2 r3
    mov r4 r6
    movi r2 1
    sub r4 r2
    mov r2 r4
    movi r5 {REELS}
    lt r2 r5                    ; reel 0 wraps to a huge number: empty like reel 6
    notb r2
    jnz r2 @s_reeled
    movi r2 {TAG}
    hash r1 <- r2 r0 r4
    lo32 r1
    mov r5 r3
    movi r4 {LENGTH}
s_pic:
    movi r2 {KINDS}
    divmod r1 r2
    movi r2 1
    add r7 r2
    sstore r5 r7
    add r5 r2
    sub r4 r2
    mov r7 r4
    nez r7
    jnz r7 @s_pic
    sload r7 r3
    sstore r5 r7                ; picture 12 = picture 0
s_reeled:
    movi r2 1
    add r6 r2
    mov r2 r6
    movi r3 {REELS + 2}
    lt r2 r3
    jnz r2 @s_reel
s_slot:
    movi r2 {_RUN}
    sload r1 r2
    movi r3 8
    divmod r1 r3
    sstore r2 r1
    mov r2 r7
    nez r2
    notb r2
    jnz r2 @s_next
    mov r2 r7
    movi r3 {REELS + 1}
    lt r2 r3
    require r2                  ; there are five reels
    movi r5 {_AT}
    add r5 r7
    movi r2 {_PULL}
    sstore r2 r5
    sload r3 r5
    movi r2 1
    add r3 r2
    sstore r5 r3
    movi r7 1
    movi r6 0                   ; r6 = the row
s_row:
    movi r2 {_PULL}
    sload r5 r2
    sload r3 r5
    add r3 r6
    sload r3 r3                 ; r3 = the pulled reel's picture in this row
    mov r4 r7                   ; r4 = pictures in line
s_lo:
    sub r5 r7
    sload r2 r5
    add r2 r6
    sload r2 r2
    eq r2 r3
    notb r2
    jnz r2 @s_turn
    add r4 r7
    jmp @s_lo
s_turn:
    movi r2 {_PULL}
    sload r5 r2
s_hi:
    add r5 r7
    sload r2 r5
    add r2 r6
    sload r2 r2
    eq r2 r3
    notb r2
    jnz r2 @s_line
    add r4 r7
    jmp @s_hi
s_line:
    mov r2 r4
    eq r2 r7
    jnz r2 @s_rowed
    mul r4 r4
    movi r2 {_TOTAL}
    sload r3 r2
    add r3 r4
    sstore r2 r3
s_rowed:
    add r6 r7
    mov r2 r6
    movi r3 {ROWS}
    lt r2 r3
    jnz r2 @s_row
s_next:
    movi r2 {_SLOT}
    sload r6 r2
    movi r3 1
    add r6 r3
    sstore r2 r6
    movi r3 {PULLS}
    lt r6 r3
    jnz r6 @s_slot
    movi r2 {_TOTAL}
    sload r1 r2
    movi r3 0
    movi r5 {_PIC + S}
    movi r4 {_END}
    movi r7 1
s_zero:
    sstore r5 r3
    add r5 r7
    mov r2 r5
    lt r2 r4
    jnz r2 @s_zero
"""

# the slot machines this contract banked before the duel: their pots go home (see _lib.return_bank)
ABI = {**_sealed.ABI, "returnBank": {"args": ["tableId"]}}
carry_in_flight = _sealed.carry_in_flight


def build():
    return _sealed.build(TAG, RUN_BITS, SCORE, {"returnBank": _lib.return_bank()}, ABI)

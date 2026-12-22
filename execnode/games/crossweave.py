"""
Crossweave — a grid duel (#249; the successor of the hold'em tables, upgraded in place at the same contract id). The
table's number fixes twenty tiles, all of them visible before anyone stakes. Both players lay the same tiles into their
own 4x4 grid; the better score wins (_sealed.py is the seal, the escrow and every payout). No hidden cards, no draw.

THE RULES (static/crossweaverules.js and score() below are the same ones; tests/test_twentyfold_crossweave_eightbox_* compares them):
  * Twenty tiles, each a number 1..9 and one of four marks. Lay up to sixteen into the 4x4 grid, any tile in any cell.
  * Each of the four rows and four columns scores once all its four cells are filled:
      equal numbers — with p equal pairs among the four, 5 x p x (p + 1): a pair 10, two pairs 30, three alike 60, four
      alike 210;  four numbers in a row, in any order: 80;  one mark throughout: 70, on top of the rest.

RUN: 5 bits per cell, cell 0 (top left, row by row) lowest: 0 = empty, 1..20 = the tile.
"""
from execnode.games import _lib, _sealed

TAG = int.from_bytes(b"nado.crossweave.1", "big")    # domain-separates the deal and the seal from every other hash
TILES, SIDE, NUMBERS, MARKS = 20, 4, 9, 4
CELLS = SIDE * SIDE
ROW_OF_NUMBERS, ONE_MARK = 80, 70
RUN_BITS = 5 * CELLS
LINES = [[SIDE * k + j for j in range(SIDE)] for k in range(SIDE)] + [[SIDE * j + k for j in range(SIDE)] for k in range(SIDE)]


# ---- the reference (the tests' oracle; the page's copy is static/crossweaverules.js) -----------------------------
def tile(g, i):
    """(number 1..9, mark 0..3) of tile i (0..19) at table g"""
    v = (_lib.vm_hash([TAG, g, i]) & 0xffffffff) % (NUMBERS * MARKS)
    return v % NUMBERS + 1, v // NUMBERS


def line_points(tiles):
    """the points of four tiles in one line"""
    ns = sorted(n for n, _ in tiles)
    p = sum(a == b for i, a in enumerate(ns) for b in ns[i + 1:])
    pts = 5 * p * (p + 1)
    if ns == list(range(ns[0], ns[0] + SIDE)):
        pts += ROW_OF_NUMBERS
    if len({m for _, m in tiles}) == 1:
        pts += ONE_MARK
    return pts


def score(g, run):
    """the score of a run at table g, or None when the rules refuse it"""
    cells = []
    for _ in range(CELLS):
        cells.append(run & 31)
        run >>= 5
    laid = [c for c in cells if c]
    if run or any(c > TILES for c in laid) or len(set(laid)) != len(laid):
        return None
    return sum(line_points([tile(g, cells[c] - 1) for c in ln]) for ln in LINES if all(cells[c] for c in ln))


# ---- the contract's score fragment -------------------------------------------------------------------------------
# A laid tile becomes one word of 3-bit counters: digit n-1 for its number, digit 9+m for its mark, digit 13 for "laid".
# The sum of a line's four words then holds every count the rules ask for.
_USED, _CELL = _sealed.var(0), _sealed.var(32)           # _USED + tile 1..20, _CELL + cell 0..15
_TOTAL = _sealed.var(60)
_LAID = 8 ** (NUMBERS + MARKS)
_IN_A_ROW = 1 + 8 + 64 + 512

SCORE = f"""
    mov r6 r1                   ; r6 = the run, r5 = the cell
    movi r5 0
s_cell:
    movi r2 32
    divmod r6 r2
    mov r4 r7                   ; r4 = its tile
    mov r2 r4
    nez r2
    notb r2
    jnz r2 @s_next
    mov r2 r4
    movi r3 {TILES + 1}
    lt r2 r3
    require r2                  ; there are twenty tiles
    movi r2 {_USED}
    add r2 r4
    sload r3 r2
    notb r3
    require r3                  ; each tile once
    movi r3 1
    sstore r2 r3
    sub r4 r3
    movi r2 {TAG}
    hash r1 <- r2 r0 r4
    lo32 r1
    movi r2 {NUMBERS * MARKS}
    divmod r1 r2
    mov r1 r7
    movi r2 {NUMBERS}
    divmod r1 r2                ; r1 = mark, r7 = number - 1
    mov r3 r7
    movi r4 1
    movi r2 8
s_pown:
    mov r7 r3
    nez r7
    notb r7
    jnz r7 @s_mark
    mul r4 r2
    movi r7 1
    sub r3 r7
    jmp @s_pown
s_mark:
    movi r3 {8 ** NUMBERS}
s_powm:
    mov r7 r1
    nez r7
    notb r7
    jnz r7 @s_lay
    mul r3 r2
    movi r7 1
    sub r1 r7
    jmp @s_powm
s_lay:
    add r4 r3
    movi r3 {_LAID}
    add r4 r3
    movi r2 {_CELL}
    add r2 r5
    sstore r2 r4
s_next:
    movi r2 1
    add r5 r2
    mov r2 r5
    movi r3 {CELLS}
    lt r2 r3
    jnz r2 @s_cell
    movi r6 0                   ; r6 = the line: 0..3 the rows, 4..7 the columns
s_line:
    mov r1 r6
    movi r2 {SIDE}
    divmod r1 r2                ; r1 = a column?, r7 = which
    movi r3 3
    mul r3 r1
    movi r2 1
    add r3 r2                   ; r3 = step: 1 along a row, 4 down a column
    movi r4 4
    sub r4 r1
    sub r4 r1
    sub r4 r1                   ; r4 = 4 between rows, 1 between columns
    mul r4 r7
    movi r2 {_CELL}
    add r4 r2                   ; r4 = the first cell's key
    sload r1 r4
    add r4 r3
    sload r5 r4
    add r1 r5
    add r4 r3
    sload r5 r4
    add r1 r5
    add r4 r3
    sload r5 r4
    add r1 r5                   ; r1 = the line's counters
    movi r2 {_LAID}
    divmod r1 r2
    movi r2 {SIDE}
    eq r1 r2
    notb r1
    jnz r1 @s_lnext             ; a cell is empty
    mov r1 r7
    movi r2 {8 ** NUMBERS}
    divmod r1 r2                ; r1 = the marks' counters, r7 = the numbers'
    mov r4 r7
    movi r3 0                   ; r3 = the line's points
s_mdig:
    movi r2 8
    divmod r1 r2
    mov r2 r7
    movi r5 {SIDE}
    eq r2 r5
    movi r5 {ONE_MARK}
    mul r2 r5
    add r3 r2
    mov r2 r1
    nez r2
    jnz r2 @s_mdig
    movi r5 0                   ; r5 = equal pairs, times two
s_ndig:
    mov r2 r4
    movi r1 {_IN_A_ROW}
    eq r2 r1
    movi r1 {ROW_OF_NUMBERS}
    mul r2 r1
    add r3 r2                   ; the counters left are 1 1 1 1: four in a row
    movi r2 8
    divmod r4 r2
    mov r2 r7
    mov r1 r7
    nez r1
    notb r1
    jnz r1 @s_nskip
    movi r1 1
    sub r7 r1
    mul r2 r7
    add r5 r2                   ; k(k-1)
s_nskip:
    mov r2 r4
    nez r2
    jnz r2 @s_ndig
    movi r2 2
    divmod r5 r2
    mov r2 r5
    movi r1 1
    add r2 r1
    mul r5 r2
    movi r2 5
    mul r5 r2                   ; 5p(p+1)
    add r3 r5
    movi r2 {_TOTAL}
    sload r1 r2
    add r1 r3
    sstore r2 r1
s_lnext:
    movi r2 1
    add r6 r2
    mov r2 r6
    movi r3 {2 * SIDE}
    lt r2 r3
    jnz r2 @s_line
    movi r2 {_TOTAL}
    sload r1 r2
    movi r3 0
    sstore r2 r3
    movi r5 {_USED + 1}
    movi r4 {_USED + 1 + TILES}
    movi r7 1
s_zero:
    sstore r5 r3
    add r5 r7
    mov r2 r5
    lt r2 r4
    jnz r2 @s_zero
    movi r5 {_CELL}
    movi r4 {_CELL + CELLS}
s_zeroc:
    sstore r5 r3
    add r5 r7
    mov r2 r5
    lt r2 r4
    jnz r2 @s_zeroc
"""

ABI = _sealed.ABI
carry_in_flight = _sealed.carry_in_flight


def build():
    return _sealed.build(TAG, RUN_BITS, SCORE)

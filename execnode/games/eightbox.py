"""
Eightbox — a dice-sheet duel (#249; the successor of the banked dice tables, upgraded in place at the same contract id).
The table's number fixes ten throws of five dice, all of them visible before anyone stakes. Both players fill the same
sheet of eight boxes from the same ten throws; the better sheet wins (_sealed.py is the seal, the escrow and every
payout). Nothing is rolled after a stake.

THE RULES (static/eightboxrules.js and score() below are the same ones; tests/test_twentyfold_crossweave_eightbox_* compares them):
  * Each box takes one throw and each throw fills at most one box. Two throws stay over; a box may stay empty.
  * The boxes, top to bottom, score:
      0 all     the sum of the dice            1 evens   6 for each even die       2 odds    6 for each odd die
      3 low     8 for each 1 or 2              4 high    8 for each 5 or 6         5 twins   10 for each pair of equal dice
      6 stairs  12 for each step of the longest run of neighbouring faces          7 spread  8 for each different face
  * A box scores double when its throw comes right after the throw in the box above it.

RUN: 4 bits per box, box 0 lowest: 0 = empty, 1..10 = the throw.
"""
from execnode.games import _lib, _sealed

TAG = int.from_bytes(b"nado.eightbox.1", "big")      # domain-separates the deal and the seal from every other hash
THROWS, DICE, BOXES = 10, 5, 8
RUN_BITS = 4 * BOXES
# points per die by face 1..6, for the boxes that are a plain sum
WEIGHTS = ((1, 2, 3, 4, 5, 6), (0, 6, 0, 6, 0, 6), (6, 0, 6, 0, 6, 0), (8, 8, 0, 0, 0, 0), (0, 0, 0, 0, 8, 8))
TWIN, STEP, FACE = 10, 12, 8


# ---- the reference (the tests' oracle; the page's copy is static/eightboxrules.js) -------------------------------
def throw(g, i):
    """the five dice of throw i (0..9) at table g, 1..6"""
    v = (_lib.vm_hash([TAG, g, i]) & 0xffffffff) % 6 ** DICE
    out = []
    for _ in range(DICE):
        out.append(v % 6 + 1)
        v //= 6
    return out


def box_points(b, dice):
    """what box b scores for these dice, before any doubling"""
    if b < len(WEIGHTS):
        return sum(WEIGHTS[b][d - 1] for d in dice)
    count = [dice.count(f) for f in range(1, 7)]
    if b == 5:
        return TWIN * sum(k * (k - 1) // 2 for k in count)
    if b == 7:
        return FACE * sum(k > 0 for k in count)
    longest = run = 0
    for k in count:
        run = run + 1 if k else 0
        longest = max(longest, run)
    return STEP * longest


def score(g, run):
    """the score of a run at table g, or None when the rules refuse it"""
    used, above, total = set(), 0, 0
    for b in range(BOXES):
        run, t = run >> 4, run & 15
        if t:
            if t > THROWS or t in used:
                return None
            used.add(t)
            total += box_points(b, throw(g, t - 1)) * (2 if above and t == above + 1 else 1)
        above = t
    return None if run else total


# ---- the contract's score fragment -------------------------------------------------------------------------------
_USED = _sealed.var(0)                                   # + throw 1..10
_RUN, _BOX, _ABOVE, _TOTAL, _DOUBLE = (_sealed.var(20 + j) for j in range(5))
_COUNT = _sealed.var(30)                                 # + face 0..5
_WORDS = [sum(w << (4 * f) for f, w in enumerate(ws)) for ws in WEIGHTS]     # four bits a face


def _get(r, k):
    return f"movi {r} {k}\n sload {r} {r}"


def _put(k, r, tmp):
    return f"movi {tmp} {k}\n sstore {tmp} {r}"


SCORE = f"""
s_box:
    movi r2 16
    divmod r1 r2
    {_put(_RUN, "r1", "r2")}
    mov r4 r7                   ; r4 = the throw in this box
    {_get("r5", _ABOVE)}
    {_put(_ABOVE, "r4", "r2")}
    mov r2 r4
    nez r2
    notb r2
    jnz r2 @s_next
    mov r2 r5
    nez r2                      ; something lies above
    movi r3 1
    add r5 r3
    eq r5 r4
    mul r5 r2
    add r5 r3                   ; r5 = 2 when this throw comes right after the one above, else 1
    {_put(_DOUBLE, "r5", "r2")}
    mov r2 r4
    movi r3 {THROWS + 1}
    lt r2 r3
    require r2                  ; there are ten throws
    movi r2 {_USED}
    add r2 r4
    sload r3 r2
    notb r3
    require r3                  ; each throw once
    movi r3 1
    sstore r2 r3
    sub r4 r3
    movi r2 {TAG}
    hash r1 <- r2 r0 r4
    lo32 r1
    movi r2 {6 ** DICE}
    divmod r1 r2
    mov r1 r7                   ; r1 = the dice, base 6
    {_get("r6", _BOX)}
    mov r2 r6
    movi r3 {len(WEIGHTS)}
    lt r2 r3
    notb r2
    jnz r2 @s_shape
    movi r3 {_WORDS[0]}
""" + "".join(f"""
    mov r2 r6
    movi r4 {b}
    eq r2 r4
    notb r2
    jnz r2 @s_w{b}
    movi r3 {_WORDS[b]}
s_w{b}:""" for b in range(1, len(WEIGHTS))) + f"""
    mov r6 r3                   ; r6 = the box's points per face, packed
    movi r4 0                   ; r4 = points
    movi r5 {DICE}
s_die:
    movi r2 6
    divmod r1 r2
    mov r3 r7
    mov r2 r6
s_shift:
    mov r7 r3
    nez r7
    notb r7
    jnz r7 @s_weigh
    movi r7 16
    divmod r2 r7
    movi r7 1
    sub r3 r7
    jmp @s_shift
s_weigh:
    movi r7 16
    divmod r2 r7
    add r4 r7
    movi r2 1
    sub r5 r2
    mov r2 r5
    nez r2
    jnz r2 @s_die
    jmp @s_add
s_shape:
    movi r5 {DICE}
s_cnt:
    movi r2 6
    divmod r1 r2
    movi r2 {_COUNT}
    add r2 r7
    sload r3 r2
    movi r7 1
    add r3 r7
    sstore r2 r3
    sub r5 r7
    mov r2 r5
    nez r2
    jnz r2 @s_cnt
    movi r4 0                   ; r4 = twins x 2, or faces, or the longest run
    movi r1 0                   ; r1 = the run going on
    movi r5 0                   ; r5 = the face
s_face:
    movi r2 {_COUNT}
    add r2 r5
    sload r3 r2
    movi r7 0
    sstore r2 r7
    mov r2 r6
    movi r7 5
    eq r2 r7
    jnz r2 @s_twin
    mov r2 r3
    nez r2                      ; r2 = the face is there
    mov r7 r6
    movi r3 7
    eq r7 r3
    jnz r7 @s_spread
    movi r7 1
    add r1 r7
    mul r1 r2
    mov r2 r4
    lt r2 r1
    notb r2
    jnz r2 @s_fnext
    mov r4 r1
    jmp @s_fnext
s_spread:
    add r4 r2
    jmp @s_fnext
s_twin:
    mov r2 r3
    mul r2 r2
    sub r2 r3
    add r4 r2                   ; k(k-1)
s_fnext:
    movi r2 1
    add r5 r2
    mov r2 r5
    movi r3 6
    lt r2 r3
    jnz r2 @s_face
    movi r3 {TWIN // 2}
    mov r2 r6
    movi r5 5
    eq r2 r5
    jnz r2 @s_mul
    movi r3 {STEP}
    mov r2 r6
    movi r5 6
    eq r2 r5
    jnz r2 @s_mul
    movi r3 {FACE}
s_mul:
    mul r4 r3
s_add:
    {_get("r5", _DOUBLE)}
    mul r4 r5
    {_get("r5", _TOTAL)}
    add r5 r4
    {_put(_TOTAL, "r5", "r2")}
s_next:
    {_get("r6", _BOX)}
    movi r2 1
    add r6 r2
    {_put(_BOX, "r6", "r2")}
    {_get("r1", _RUN)}
    movi r2 {BOXES}
    lt r6 r2
    jnz r6 @s_box
    {_get("r1", _TOTAL)}
    movi r3 0
""" + "\n".join(f"    {_put(k, 'r3', 'r2')}" for k in (_RUN, _BOX, _ABOVE, _TOTAL, _DOUBLE)) + f"""
    movi r5 {_USED + 1}
    movi r4 {_USED + 1 + THROWS}
    movi r7 1
s_zero:
    sstore r5 r3
    add r5 r7
    mov r2 r5
    lt r2 r4
    jnz r2 @s_zero
"""

# the dice tables this contract banked before 2026-12-22: their pots go home (see _lib.return_bank)
ABI = {**_sealed.ABI, "returnBank": {"args": ["tableId"]}}
carry_in_flight = _sealed.carry_in_flight


def build():
    return _sealed.build(TAG, RUN_BITS, SCORE, {"returnBank": _lib.return_bank()}, ABI)

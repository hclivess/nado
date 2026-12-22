"""
Sixfold — a dice-planning duel (#249; the successor of the farkle push-your-luck tables, upgraded in place at the same
contract id). The table's number fixes twelve throws of six dice, all of them visible before anyone stakes. Both players
plan the same twelve throws; the better plan wins (_sealed.py is the seal, the escrow and every payout).

THE RULES (static/sixfold.js and score() below are the same ones; tests/test_sixfold_* runs all three on one deal):
  * You start with six dice. In each throw only the dice you still have in hand count: the first n of the row.
  * Set aside dice that score. The rest is in hand for the next throw; with all six set aside you get six new dice.
  * Then BANK, or carry on. A banked set is worth its points times the number of throws in it. That multiplier is the
    game: a longer set is worth more, on fewer dice, over throws you can already see.
  * Setting nothing aside drops the set (its points are lost) and gives six new dice. The twelfth throw banks by itself.
  Points: a 1 = 100, a 5 = 50; three of a face = 100 x the face (three 1s = 1000), each further one doubles it;
  1-2-3-4-5-6 in one throw = 1500. A die set aside that scores nothing is refused.

RUN: 7 bits per throw, throw 0 lowest: keep mask (bit j = die j) + 64 * bank.
"""
from execnode.games import _lib, _sealed

TAG = int.from_bytes(b"nado.sixfold.1", "big")       # domain-separates the deal and the seal from every other hash
THROWS, DICE = 12, 6
RUN_BITS = 7 * THROWS
_ROWMOD = 6 ** DICE
STRAIGHT = 1500


# ---- the reference (the tests' oracle; the page's copy is static/sixfold.js) -------------------------------------
def throw(g, i):
    """the six dice of throw i at table g, 1..6"""
    v = (_lib.vm_hash([TAG, g, i]) & 0xffffffff) % _ROWMOD
    out = []
    for _ in range(DICE):
        out.append(v % 6 + 1)
        v //= 6
    return out


def keep_points(dice):
    """points of the dice set aside in one throw, or None when one of them scores nothing"""
    if sorted(dice) == [1, 2, 3, 4, 5, 6]:
        return STRAIGHT
    pts = 0
    for f in range(1, 7):
        k = dice.count(f)
        if k >= 3:
            pts += (1000 if f == 1 else 100 * f) << (k - 3)
        elif k and f in (1, 5):
            pts += (100 if f == 1 else 50) * k
        elif k:
            return None
    return pts


def score(g, run):
    """the score of a run at table g, or None when the rules refuse it"""
    n, pts, length, total = DICE, 0, 0, 0
    for i in range(THROWS):
        run, step = run >> 7, run & 127
        mask, bank = step & 63, step >> 6
        if mask >> n or (bank and not mask):
            return None
        if not mask:
            n, pts, length = DICE, 0, 0
            continue
        kept = [d for j, d in enumerate(throw(g, i)) if mask >> j & 1]
        p = keep_points(kept)
        if p is None:
            return None
        pts, length, n = pts + p, length + 1, (n - len(kept)) or DICE
        if bank or i == THROWS - 1:
            total, n, pts, length = total + pts * length, DICE, 0, 0
    return None if run else total


# ---- the contract's score fragment -------------------------------------------------------------------------------
_V = {k: _sealed.var(j) for j, k in enumerate(("i", "n", "pts", "len", "total", "run", "bank", "kept"))}
_CNT = _sealed.var(16)        # _CNT + face-1: how many of that face were set aside this throw


def _get(r, v):
    return f"movi {r} {_V[v]}\n sload {r} {r}"


def _put(v, r, tmp):
    return f"movi {tmp} {_V[v]}\n sstore {tmp} {r}"


SCORE = f"""
    movi r2 {DICE}
    {_put("n", "r2", "r3")}
s_row:
    movi r2 128
    divmod r1 r2
    {_put("run", "r1", "r2")}
    mov r3 r7
    movi r2 64
    divmod r3 r2                ; r3 = bank, r7 = keep mask
    {_put("bank", "r3", "r2")}
    mov r4 r7                   ; r4 = mask
    mov r5 r4
    nez r5
    jnz r5 @s_keep
    notb r3
    require r3                  ; banking takes at least one die
    movi r2 0
    {_put("pts", "r2", "r3")}
    {_put("len", "r2", "r3")}
    movi r2 {DICE}
    {_put("n", "r2", "r3")}
    jmp @s_next
s_keep:
    movi r2 {TAG}
    {_get("r3", "i")}
    hash r1 <- r2 r0 r3
    lo32 r1
    movi r2 {_ROWMOD}
    divmod r1 r2
    mov r1 r7                   ; r1 = the throw, base 6, die 0 lowest
    {_get("r5", "n")}
s_die:
    movi r2 6
    divmod r1 r2
    mov r3 r7                   ; r3 = face - 1
    movi r2 2
    divmod r4 r2                ; r7 = set aside?
    movi r2 1
    sub r5 r2
    notb r7
    jnz r7 @s_skip
    movi r2 {_CNT}
    add r3 r2
    sload r6 r3
    movi r2 1
    add r6 r2
    sstore r3 r6
    {_get("r6", "kept")}
    add r6 r2
    {_put("kept", "r6", "r2")}
s_skip:
    mov r2 r5
    nez r2
    jnz r2 @s_die
    nez r4
    notb r4
    require r4                  ; a die that is not in hand was named
    movi r1 0                   ; r1 = points of this throw
    movi r2 1                   ; r2 = the face
    movi r3 1                   ; r3 = product of the counts: 1 only when each face is there once
    movi r4 0                   ; r4 = dice that score nothing
s_face:
    movi r5 {_CNT - 1}
    add r5 r2
    sload r6 r5                 ; r6 = k
    movi r7 0
    sstore r5 r7
    mul r3 r6
    mov r7 r6
    movi r5 3
    lt r7 r5
    jnz r7 @s_few
    movi r7 100
    mul r7 r2
    mov r5 r2
    movi r2 100
    sub r7 r2
    nez r7
    mov r2 r5
    movi r5 100
    mul r5 r2
    jnz r7 @s_dbl
    movi r5 1000
s_dbl:
    movi r7 3
    sub r6 r7
    mov r7 r6
    nez r7
    notb r7
    jnz r7 @s_add
    add r5 r5
    movi r7 2
    add r6 r7                   ; k - 3 more doublings: k goes down by one a turn
    jmp @s_dbl
s_add:
    add r1 r5
    jmp @s_fnext
s_few:
    movi r5 1
    eq r5 r2
    movi r7 100
    mul r5 r7
    mul r5 r6
    add r1 r5
    movi r5 5
    eq r5 r2
    movi r7 50
    mul r5 r7
    mul r5 r6
    add r1 r5
    movi r5 1
    eq r5 r2
    movi r7 5
    eq r7 r2
    add r5 r7
    notb r5
    mul r5 r6
    add r4 r5
s_fnext:
    movi r5 1
    add r2 r5
    mov r5 r2
    movi r7 7
    lt r5 r7
    jnz r5 @s_face
    movi r5 1
    eq r3 r5
    notb r3
    jnz r3 @s_plain
    movi r1 {STRAIGHT}
    movi r4 0
s_plain:
    nez r4
    notb r4
    require r4                  ; every die set aside scores
    {_get("r2", "pts")}
    add r1 r2                   ; r1 = the set's points
    {_get("r2", "len")}
    movi r3 1
    add r2 r3                   ; r2 = the set's throws
    {_get("r3", "n")}
    {_get("r4", "kept")}
    sub r3 r4
    movi r4 0
    {_put("kept", "r4", "r5")}
    mov r4 r3
    nez r4
    jnz r4 @s_hand
    movi r3 {DICE}
s_hand:
    {_get("r4", "i")}
    movi r5 {THROWS - 1}
    eq r4 r5
    {_get("r5", "bank")}
    add r4 r5
    nez r4                      ; the last throw may also carry its bank bit
    notb r4
    jnz r4 @s_store
    mul r1 r2
    {_get("r4", "total")}
    add r4 r1
    {_put("total", "r4", "r5")}
    movi r1 0
    movi r2 0
    movi r3 {DICE}
s_store:
    {_put("pts", "r1", "r5")}
    {_put("len", "r2", "r5")}
    {_put("n", "r3", "r5")}
s_next:
    {_get("r2", "i")}
    movi r3 1
    add r2 r3
    {_put("i", "r2", "r3")}
    {_get("r1", "run")}
    movi r3 {THROWS}
    lt r2 r3
    jnz r2 @s_row
    {_get("r1", "total")}
    movi r2 0
""" + "\n".join(f"    {_put(k, 'r2', 'r3')}" for k in _V) + "\n"

ABI = _sealed.ABI
carry_in_flight = _sealed.carry_in_flight


def build():
    return _sealed.build(TAG, RUN_BITS, SCORE)

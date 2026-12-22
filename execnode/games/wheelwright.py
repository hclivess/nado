"""
Wheelwright — a duel of planned steps around a wheel (#249; roulette's successor, upgraded in place at the same contract
id). The table's number fixes the 24 pockets and twelve steps, all of them visible before anyone stakes. Both players
plan their route over the same wheel; the better route wins (_sealed.py is the seal, the escrow and every payout). Nobody
spins anything: the wheel stops where the player's own step puts it.

THE RULES (static/wheelwrightrules.js and score() below are the same ones; tests/test_the_sealed_duel_pages_* compares them):
  * A pocket has a number, 1 to 9, and one of three colours. The marker starts on the first pocket.
  * Each of the twelve steps, 1 to 11 pockets long, is used at most once, in any order, forwards or backwards.
  * A pocket pays its number the first time the marker stops on it, and nothing after that.
  * It pays double when it has the colour of the pocket the marker came from.

RUN: twelve slots of 5 bits: 0 = unused, else 1 + 2 x step + (0 forwards, 1 backwards).
"""
from execnode.games import _lib, _sealed

TAG = int.from_bytes(b"nado.wheelwright.1", "big")   # domain-separates the deal and the seal from every other hash
POCKETS, STEPS, HIGH, COLOURS, LONGEST = 24, 12, 9, 3, 11
RUN_BITS = 5 * STEPS


# ---- the reference (the tests' oracle; the page's copy is static/wheelwrightrules.js) ----------------------------
def deal(g):
    """(pockets [(number, colour)], steps [length])"""
    lo = lambda i: _lib.vm_hash([TAG, g, i]) & 0xffffffff
    return [(lo(i) % HIGH + 1, lo(i) // HIGH % COLOURS) for i in range(POCKETS)], [lo(POCKETS + j) % LONGEST + 1 for j in range(STEPS)]


def score(g, run):
    """the score of a run at table g, or None when the rules refuse it"""
    pockets, steps = deal(g)
    used, seen, at, total = set(), set(), 0, 0
    for _ in range(STEPS):
        run, c = run >> 5, run & 31
        if not c:
            continue
        j, back = divmod(c - 1, 2)
        if j >= STEPS or j in used:
            return None
        used.add(j)
        to = (at - steps[j] if back else at + steps[j]) % POCKETS
        if to not in seen:
            seen.add(to)
            total += pockets[to][0] * (2 if pockets[to][1] == pockets[at][1] else 1)
        at = to
    return None if run else total


# ---- the contract's score fragment -------------------------------------------------------------------------------
_USED = _sealed.var(0)                                   # + step 0..11
_SEEN = _USED + STEPS                                    # + pocket 0..23
_RUN, _AT, _TOTAL = (_SEEN + POCKETS + j for j in range(3))
_END = _TOTAL + 1

SCORE = f"""
    movi r6 {STEPS}
s_slot:
    movi r2 32
    divmod r1 r2
    movi r2 {_RUN}
    sstore r2 r1
    mov r3 r7
    mov r2 r3
    nez r2
    notb r2
    jnz r2 @s_next
    movi r2 1
    sub r3 r2
    movi r2 2
    divmod r3 r2
    mov r5 r7                   ; r3 = the step, r5 = backwards
    mov r2 r3
    movi r4 {STEPS}
    lt r2 r4
    require r2                  ; there are twelve steps
    movi r2 {_USED}
    add r2 r3
    sload r4 r2
    notb r4
    require r4                  ; each step once
    movi r4 1
    sstore r2 r4
    movi r2 {POCKETS}
    add r3 r2
    movi r2 {TAG}
    hash r4 <- r2 r0 r3
    lo32 r4
    movi r2 {LONGEST}
    divmod r4 r2
    movi r2 1
    add r7 r2                   ; r7 = its length
    movi r2 {_AT}
    sload r3 r2                 ; r3 = the pocket the marker comes from
    mov r4 r3
    jnz r5 @s_back
    add r4 r7
    jmp @s_stop
s_back:
    movi r2 {POCKETS}
    add r4 r2
    sub r4 r7
s_stop:
    movi r2 {POCKETS}
    divmod r4 r2
    mov r4 r7                   ; r4 = the pocket it stops on
    movi r2 {_AT}
    sstore r2 r4
    movi r2 {_SEEN}
    add r2 r4
    sload r5 r2
    jnz r5 @s_next              ; it has paid already
    movi r5 1
    sstore r2 r5
    movi r2 {TAG}
    hash r5 <- r2 r0 r4
    lo32 r5
    hash r1 <- r2 r0 r3
    lo32 r1
    movi r2 {HIGH}
    divmod r1 r2
    movi r3 {COLOURS}
    divmod r1 r3
    mov r1 r7                   ; r1 = the colour it comes from
    divmod r5 r2
    movi r4 1
    add r4 r7                   ; r4 = the number
    divmod r5 r3                ; r7 = the colour
    eq r1 r7
    movi r2 1
    add r1 r2
    mul r4 r1
    movi r2 {_TOTAL}
    sload r3 r2
    add r3 r4
    sstore r2 r3
s_next:
    movi r2 {_RUN}
    sload r1 r2
    movi r2 1
    sub r6 r2
    mov r2 r6
    nez r2
    jnz r2 @s_slot
    movi r2 {_TOTAL}
    sload r1 r2
    movi r3 0
    movi r5 {_USED}
    movi r4 {_END}
    movi r7 1
s_zero:
    sstore r5 r3
    add r5 r7
    mov r2 r5
    lt r2 r4
    jnz r2 @s_zero
"""

# the roulette tables this contract banked before the duel: their pots go home (see _lib.return_bank)
ABI = {**_sealed.ABI, "returnBank": {"args": ["tableId"]}}
carry_in_flight = _sealed.carry_in_flight


def build():
    return _sealed.build(TAG, RUN_BITS, SCORE, {"returnBank": _lib.return_bank()}, ABI)

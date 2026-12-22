"""
Trailpaws — a relay duel with trained hamsters (#249; the successor of the hamster races, upgraded in place at the same
contract id). The table's number fixes six hamsters with four skills each and a trail of twelve legs, all of it visible
before anyone stakes. Both players get the same team and the same trail, train the team and choose who runs which leg;
the better relay wins (_sealed.py is the seal, the escrow and every payout). Nothing is drawn after a stake.

THE RULES (static/trailpawsrules.js and score() below are the same ones; tests/test_the_sealed_duel_pages_* compares them):
  * A hamster has a skill of 1..9 for each ground: run (meadow), climb (hill), dig (tunnel), swim (stream).
  * Training: every hamster may train ONE skill, for +3.
  * A leg has a ground and a length of 1..3. Its runner scores (skill for that ground - 2 for each leg they ran before,
    never below 0) x the length. A leg may stay empty and then scores 0.
  * A hamster who also ran the leg just before saves the handover: +5.

RUN: 3 bits per choice, the lowest first: 6 trainings (0 = none, 1..4 = the ground), then 12 legs (0 = empty, 1..6 = who).
"""
from execnode.games import _lib, _sealed

TAG = int.from_bytes(b"nado.trailpaws.1", "big")     # domain-separates the deal and the seal from every other hash
TEAM, GROUNDS, LEGS = 6, 4, 12
SKILL_MAX, LENGTH_MAX, TRAINED, TIRED, KEPT = 9, 3, 3, 2, 5
CHOICES = TEAM + LEGS
RUN_BITS = 3 * CHOICES


# ---- the reference (the tests' oracle; the page's copy is static/trailpawsrules.js) ------------------------------
def _draw(g, i):
    return _lib.vm_hash([TAG, g, i]) & 0xffffffff


def hamster(g, h):
    """the four skills (run, climb, dig, swim) of hamster h (0..5) at table g, 1..9"""
    v = _draw(g, h) % SKILL_MAX ** GROUNDS
    return [v // SKILL_MAX ** k % SKILL_MAX + 1 for k in range(GROUNDS)]


def leg(g, i):
    """(ground 0..3, length 1..3) of leg i (0..11)"""
    v = _draw(g, TEAM + i) % (GROUNDS * LENGTH_MAX)
    return v % GROUNDS, v // GROUNDS + 1


def score(g, run):
    """the score of a run at table g, or None when the rules refuse it"""
    c = [run >> 3 * i & 7 for i in range(CHOICES)]
    if run >> RUN_BITS or max(c[:TEAM]) > GROUNDS or max(c[TEAM:]) > TEAM:
        return None
    skill = [hamster(g, h) for h in range(TEAM)]
    for h in range(TEAM):
        if c[h]:
            skill[h][c[h] - 1] += TRAINED
    total, before, ran = 0, 0, [0] * TEAM
    for i, who in enumerate(c[TEAM:]):
        if who:
            ground, length = leg(g, i)
            total += max(0, skill[who - 1][ground] - TIRED * ran[who - 1]) * length + (KEPT if who == before else 0)
            ran[who - 1] += 1
        before = who
    return total


# ---- the contract's score fragment -------------------------------------------------------------------------------
_RUN, _I, _BEFORE, _TOTAL = (_sealed.var(j) for j in range(4))
_SKILLS, _RAN = _sealed.var(4), _sealed.var(4 + TEAM)    # + hamster: its four skills, 4 bits each · 2 x the legs it ran
_VARS = 4 + 2 * TEAM


def _get(r, k):
    return f"movi {r} {k}\n sload {r} {r}"


def _put(k, r, tmp):
    return f"movi {tmp} {k}\n sstore {tmp} {r}"


SCORE = f"""
s_choice:
    movi r2 8
    divmod r1 r2
    {_put(_RUN, "r1", "r2")}
    mov r4 r7                   ; r4 = this choice
    {_get("r6", _I)}
    mov r2 r6
    movi r3 {TEAM}
    lt r2 r3
    notb r2
    jnz r2 @s_leg
    mov r2 r4
    movi r3 {GROUNDS + 1}
    lt r2 r3
    require r2                  ; there are four skills to train
    movi r2 {TAG}
    hash r1 <- r2 r0 r6
    lo32 r1
    movi r2 {SKILL_MAX ** GROUNDS}
    divmod r1 r2
    mov r1 r7                   ; r1 = the skills, base 9
    movi r5 0                   ; r5 = the skills, 4 bits each
    movi r3 1
s_skill:
    movi r2 {SKILL_MAX}
    divmod r1 r2
    movi r2 1
    add r7 r2
    eq r2 r4                    ; the trained one
    add r7 r2
    add r7 r2
    add r7 r2
    mul r7 r3
    add r5 r7
    movi r2 1
    sub r4 r2
    movi r2 16
    mul r3 r2
    mov r2 r3
    movi r7 {16 ** GROUNDS}
    lt r2 r7
    jnz r2 @s_skill
    movi r2 {_SKILLS}
    add r2 r6
    sstore r2 r5
    jmp @s_next
s_leg:
    {_get("r5", _BEFORE)}
    {_put(_BEFORE, "r4", "r2")}
    mov r2 r4
    nez r2
    notb r2
    jnz r2 @s_next              ; nobody runs this leg
    mov r2 r4
    movi r3 {TEAM + 1}
    lt r2 r3
    require r2                  ; there are six hamsters
    eq r5 r4                    ; r5 = no handover
    movi r2 {TAG}
    hash r1 <- r2 r0 r6
    lo32 r1
    movi r2 {GROUNDS * LENGTH_MAX}
    divmod r1 r2
    mov r1 r7
    movi r2 {GROUNDS}
    divmod r1 r2                ; r1 = length - 1
    mov r3 r7                   ; r3 = the ground
    movi r2 {_SKILLS - 1}
    add r2 r4
    sload r2 r2
s_ground:
    movi r7 16
    divmod r2 r7                ; r7 = the skill for ground r3 once r3 has run out
    mov r6 r3
    nez r6
    notb r6
    jnz r6 @s_ran
    movi r6 1
    sub r3 r6
    jmp @s_ground
s_ran:
    movi r2 {_RAN - 1}
    add r2 r4
    sload r3 r2                 ; r3 = how tired they are
    mov r6 r3
    movi r4 {TIRED}
    add r6 r4
    sstore r2 r6
    movi r2 1
    add r1 r2                   ; r1 = the length
    mov r2 r3
    lt r2 r7
    sub r7 r3
    mul r7 r2                   ; never below 0
    mul r7 r1
    movi r2 {KEPT}
    mul r5 r2
    add r7 r5
    {_get("r5", _TOTAL)}
    add r5 r7
    {_put(_TOTAL, "r5", "r2")}
s_next:
    {_get("r6", _I)}
    movi r2 1
    add r6 r2
    {_put(_I, "r6", "r2")}
    {_get("r1", _RUN)}
    movi r2 {CHOICES}
    lt r6 r2
    jnz r6 @s_choice
    {_get("r1", _TOTAL)}
    movi r3 0
    movi r5 {_RUN}
    movi r4 {_RUN + _VARS}
    movi r7 1
s_zero:
    sstore r5 r3
    add r5 r7
    mov r2 r5
    lt r2 r4
    jnz r2 @s_zero
"""

ABI = _sealed.ABI
carry_in_flight = _sealed.carry_in_flight


def build():
    return _sealed.build(TAG, RUN_BITS, SCORE)

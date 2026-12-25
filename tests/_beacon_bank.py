"""A test-only bank that settles a bet from an epoch BEACON: the one thing the settlement-proof tests need from a contract
that no small live game does (pets reads the beacon too, but takes a whole battle to get there).

open(t) pays the stake into bank t. bet(g, t, mask) needs an open bank and adds the stake to it (INVARIANT:
the one read of a cell the PRE state already holds, which the forged-slot check edits), stores the stake, the player and the
mask, and binds bet g to an epoch beacon nobody can know yet: gb = cursor // EPOCH_LENGTH + 2. settle(g), open to anyone once, reads BEACON(gb) — it reverts
until that epoch is final — rolls HASH(beacon + g) % 37 and ALWAYS pays the player: twice the stake on an odd roll, the
stake back on an even one. So a proven span over it holds a chain read, a hash, a division and a payout every time.
Never deployed anywhere. It took over from the deleted roulette contract on 2026-12-25 (#260).
"""
from execnode.zkvmasm import assemble_contract
from protocol import EPOCH_LENGTH

BANK, STAKE, PLAYER, GB, DONE, ROLL, MASK = 3, 9, 10, 18, 14, 12, 15

SRC = {
    "open": f"""
        ctx r2 value
        require r2
        slot r4 {BANK} r0
        sload r5 r4
        add r5 r2
        sstore r4 r5
        ret r0
    """,
    "bet": f"""
        ctx r3 value
        require r3
        slot r5 {BANK} r1
        sload r6 r5
        require r6
        add r6 r3
        sstore r5 r6
        slot r4 {STAKE} r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        sstore r4 r3
        slot r4 {MASK} r0
        sstore r4 r2
        slot r4 {PLAYER} r0
        ctx r6 caller
        sstore r4 r6
        ctx r5 cursor
        movi r6 {EPOCH_LENGTH}
        divmod r5 r6
        movi r6 2
        add r5 r6
        slot r4 {GB} r0
        sstore r4 r5
        ret r0
    """,
    "settle": f"""
        slot r4 {STAKE} r0
        sload r2 r4
        require r2
        slot r4 {DONE} r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        movi r5 1
        sstore r4 r5
        slot r4 {GB} r0
        sload r5 r4
        beacon r3 r5
        add r3 r0
        hash r3 <- r3
        lo32 r3
        movi r6 37
        divmod r3 r6
        mov r3 r7
        slot r4 {ROLL} r0
        sstore r4 r3
        movi r6 2
        divmod r3 r6
        movi r5 1
        add r5 r7
        mul r5 r2
        slot r4 {PLAYER} r0
        sload r6 r4
        pay r6 r5
        ret r0
    """,
}


def build():
    return assemble_contract(SRC)

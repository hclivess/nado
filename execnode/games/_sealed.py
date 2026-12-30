"""
The sealed duel (#249, decided 2026-12-19): two players get the SAME fixed deal, each plays it once, and the better
score takes the pot. The deal is a hash of the table's number, so all of it is on the screen before anyone puts a stake
in. No draw happens after a stake: no future block, no beacon, no opponent's secret enters the score. Farkle's
successor (sixfold.py) is the first game on it; a new one supplies a score fragment and nothing else.

    open(g, commit)[stake]   the opener has played: commit = H(TAG, g, x), x = run + salt * 2^RUN_BITS
    join(g, run)[stake]      the challenger's run in the clear; the contract scores it on the spot
    reveal(g, x)             the opener opens the seal; the contract scores it and pays in the same call
    timeout(g)               no reveal REVEAL_CLOCK blocks after the join: the challenger takes the pot (anyone may call)
    cancel(g)                the opener, before a join, in two calls: the first closes the table to runs sent later than
                             CLOSE_CLOCK blocks from it, the second takes the stake back once those blocks are over

WHY ONE SEAL IS ENOUGH: the opener is bound before the challenger exists, so they learn nothing they could use, and the
challenger sees a hash, not a score. INVARIANT: nothing readable on chain before the join may say how good the sealed
run is — a "score to beat" field would let a challenger take only the seats they win.
INVARIANT: every run is scored by the contract. A run its rules refuse reverts: a challenger's stake is refunded with
the call, and an opener who sealed one can never reveal it and loses the pot at the timeout. So the page must score a
run with the same rules BEFORE it seals it (static/sealedduel.js does).
INVARIANT: a cancel never overtakes a run on its way. The challenger's run is readable in the transaction pool before it
lands, so an opener who could cancel at once would stay only for the runs their seal beats. A closing table still takes a
join for CLOSE_CLOCK blocks, which is longer than a sent join needs to land, and the stake moves only after them.
INVARIANT: every ending pays: reveal pays the better score (a tie returns both stakes), timeout pays the challenger,
cancel the opener. A stake of zero is allowed (a friendly game) and every payout is then zero.

Game fields (the duel schema static/duelgame.js reads): 1 nn 2 st 3 pt 4 p1 5 p2 6 sd 7 wr(1/2/3) 9 dl 10 list ·
30 c1 (the seal) · 31 s1 32 s2 (scores) · 33 x1 34 x2 (the runs, once known) · 36 rv.  Slot 0 = count.
"""
from execnode.games import _lib
from execnode.games import pool as _p
from execnode.games import tictactoe as _t

NN, ST, PT, P1, P2, SD, WR, DL, LIST = 1, 2, 3, 4, 5, 6, 7, 9, 10
C1, S1, S2, X1, X2 = 30, 31, 32, 33, 34
RV, RULES_OPEN = _p.RV, _p.RULES_OPEN
REVEAL_CLOCK = 14400          # about a day: the opener has to come back once
CLOSE_CLOCK = 60              # about six minutes from the first cancel to the stake: see the invariant above
SCRATCH = 90                  # one field, constant keys: a score fragment's variables. Left at zero by every success.


def var(k):
    """the storage key of scratch variable k"""
    return (SCRATCH << 32) + k


def commit(tag, g, x):
    return _lib.vm_hash([tag, g, x])


_OPEN = _p._OPEN_FREE.rsplit("ret r0", 1)[0]


def src(tag, run_bits, score):
    """{method: asm}. `score` is asm text: r0 = game, r1 = run (< 2^run_bits) -> r1 = score, r0 kept, everything else
    free; it reverts on a run the rules refuse and zeroes the scratch it used."""
    open_ = f"""
        mov r2 r1
        nez r2
        require r2                  ; a zero commit reads as "no seal"
        slot r4 {C1} r0
        sstore r4 r1
        slot r4 {RV} r0
        movi r5 {RULES_OPEN}
        sstore r4 r5
{_OPEN}
        ret r0"""
    join = f"""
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
        slot r4 {DL} r0             ; a closing table takes a run until its last block, never after
        sload r5 r4
        jnz r5 @closing
        jmp @seat
    closing:
        ctx r6 cursor
        lt r5 r6
        notb r5
        require r5
    seat:
        ctx r2 value
        slot r4 {ST} r0
        sload r5 r4
        eq r5 r2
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
        add r5 r2
        sstore r4 r5
        slot r4 {NN} r0
        movi r5 2
        sstore r4 r5
        slot r4 {DL} r0
        ctx r5 cursor
        movi r6 {REVEAL_CLOCK}
        add r5 r6
        sstore r4 r5
        mov r5 r1
        movi r6 {1 << run_bits}
        lt r5 r6
        require r5
        slot r4 {X2} r0
        sstore r4 r1
{score}
        slot r4 {S2} r0
        sstore r4 r1
        ret r0"""
    reveal = f"""
        slot r4 {NN} r0
        sload r5 r4
        movi r6 2
        eq r5 r6
        require r5
        slot r4 {SD} r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        ctx r6 caller
        slot r4 {P1} r0
        sload r5 r4
        eq r5 r6
        require r5                  ; only the opener: the pot moves on their word alone
        movi r3 {tag}
        hash r2 <- r3 r0 r1
        slot r4 {C1} r0
        sload r5 r4
        eq r5 r2
        require r5                  ; this is what was sealed
        movi r6 {1 << run_bits}
        divmod r1 r6
        mov r1 r7                   ; the run, without its salt
        slot r4 {X1} r0
        sstore r4 r1
{score}
        slot r4 {S1} r0
        sstore r4 r1
        slot r4 {S2} r0
        sload r2 r4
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
        ret r0"""
    timeout = f"""
        slot r4 {NN} r0
        sload r5 r4
        movi r6 2
        eq r5 r6
        require r5
        slot r4 {SD} r0
        sload r5 r4
        nez r5
        notb r5
        require r5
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
        slot r4 {P2} r0
        sload r6 r4
        pay r6 r3
        slot r4 {WR} r0
        movi r5 2
        sstore r4 r5
        ret r0"""
    cancel = f"""
        slot r4 {NN} r0
        sload r5 r4
        movi r6 1
        eq r5 r6
        require r5
        ctx r1 caller
        slot r4 {P1} r0
        sload r5 r4
        eq r5 r1
        require r5
        slot r4 {SD} r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 {DL} r0
        sload r5 r4
        ctx r6 cursor
        jnz r5 @second
        movi r5 {CLOSE_CLOCK}       ; the first call: the table closes, no coin moves
        add r5 r6
        sstore r4 r5
        ret r0
    second:
        lt r5 r6
        require r5                  ; a run on its way may still land
        slot r4 {PT} r0
        sload r5 r4
        pay r1 r5
        slot r4 {SD} r0
        movi r5 1
        sstore r4 r5
        slot r4 {PT} r0
        movi r5 0
        sstore r4 r5
        ret r0"""
    return {"open": open_, "join": join, "reveal": reveal, "timeout": timeout, "cancel": cancel}


ABI = {
    "open": {"args": ["gameId", "commit"], "value": True},
    "join": {"args": ["gameId", "run"], "value": True},
    "reveal": {"args": ["gameId", "x"]},
    "timeout": {"args": ["gameId"]},
    "cancel": {"args": ["gameId"]},
    "_view": {
        "maps": {"nn": NN, "st": ST, "pt": PT, "p1": P1, "p2": P2, "sd": SD, "wr": WR, "dl": DL,
                 "c1": C1, "s1": S1, "s2": S2, "x1": X1, "x2": X2, "rv": RV},
        "index": {"cnt": 0, "list": LIST},
        "addr": ["p1", "p2"],
    },
}


def build(tag, run_bits, score, more=None, abi=None):
    """`more` {method: asm} + `abi`: what one game adds to the shared five (eightbox's returnBank)."""
    from execnode import zkvmasm
    ID_GUARDS = {m: ["r0"] for m in ("open", "join", "reveal", "timeout", "cancel")}   # _lib.id_guard: ids stay under 2^32
    code = _lib.guard_ids(src(tag, run_bits, score), ID_GUARDS)
    return zkvmasm.assemble_contract(_lib.value_free({**code, **(more or {})}, abi or ABI))


def carry_in_flight(storage):
    """Why this contract cannot cross a reroll yet ([] = it can): an open game. Its deadline is an old-chain height; the
    opener cancels or reveals it, or anyone times it out. The deal is a pure hash of the table number, so nothing else
    is tied to the old chain."""
    return [f"game {g} is open" for g in _lib.pvp_games_in_flight(storage, NN, SD, LIST)]

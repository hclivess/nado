"""
Stormhold — zkVM port (doc/exec-instructions.md). A 2-player staked DECK-BUILDER in the classic
Dominion-style genre (mechanics only — every name, card title and rules text is original; game mechanics
are not copyrightable, names/text/art are, so none were copied). The FULL rules engine (26 kingdom cards +
base cards, pending-decision stack, attacks/reactions) lived in the browser (static/stormhold-engine.js, removed with the page on 2026-12-27, #274: nobody had played it); this CONTRACT stays because pool.py and scrapline.py are built from it. It is an escrow + ordered move recorder + a
mutual-agreement settle — the chess model.

No chance decides a game: the kingdom and every shuffle follow from the table id, the same for both players and
known before anyone stakes (rv = 2, see RV below). So any browser re-derives the whole game from the on-chain log.
A table opened before rv existed replays under the rules it was opened with: each move pins rh = cursor + GAP, join
pins kh, and the shuffles draw from HASH(bh(rh_k) + bh(rh_k+1) + salt + i), the shared cards.js convention.

Unlike the strictly-alternating chess `move`, Stormhold turns are many moves long and attacks interpose the
OPPONENT's decisions (Militia discards, Moat reveals) mid-turn — so the contract records WHO moved instead
of enforcing whose turn it is: mh[mc] = (cursor+GAP)*4 + side (1=p1, 2=p2). The ENGINE is the referee: a
move by the wrong actor (or any illegal move) marks the game corrupt in every honest client, play stops,
and the move-clock refund path settles it — exactly chess's illegal-move trust model. The wager settles by
resignation / mutual `agree` on the result (1=p1, 2=p2, 3=draw: chess's agree, verbatim) / refund-timeout.

Game fields: 1 nn 2 st 3 pt 4 p1 5 p2 6 sd 7 wr 8 mc 9 dl 10 list 11 a1 12 a2 13 kh 36 rv.
Move log: mv[mc] = enc at field MV_BASE+mc · seed/actor: mh[mc] = (cursor+GAP)*4+side at field MH_BASE+mc,
both keyed by gameId (frontend reads mv[g*10000+i] / mh[g*10000+i], view stride 10000). Scratch field 30.
Methods: open(g)[stake] · join(g)[stake] · move(g,enc,ply) · agree(g,result) · resign(g) · abort(g) · cancel(g).
"""
from execnode import zkvmasm
from execnode.games import _lib
from execnode.games import tictactoe as _t
from execnode.games import chess as _c

NN, ST, PT, P1, P2, SD, WR, MC, DL, LIST, A1, A2, KH = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13
CFG = 14               # creator's game configuration word: 26-bit kingdom-card mask (0 = random kingdom)
# rv (#249): the rules a table plays under. open() writes RULES_OPEN, so a table opened from this contract on plays the
# OPEN rules (static/stormhold-engine.js openSeed: the kingdom and every shuffle follow from the table id, the same for
# both players, known before anyone stakes; Scrapline inherits this open() and reads its offers the same way). A table
# opened earlier reads 0 and replays under the pinned-block rules it was opened with — the engines switch on this field,
# never on a height, so no game in progress re-deals.
RV, RULES_OPEN = 36, 2
C1, C2 = 15, 16        # hidden-hands commits H(secret) per seat (0 = classic open-hand game)
# revealed secrets, stored SPLIT into 32-bit halves (hi/lo): the JSON view coerces slot values to JS
# numbers, and a field-sized secret would lose precision past 2^53 — split halves survive exactly.
R1H, R2H, R1L, R2L = 17, 18, 19, 20
MV_BASE = 1000
MH_BASE = 2000
MAXMOVES = 768
GAP = 2                # seed height = cursor + GAP (a future block at signing time)
MOVE_CLOCK = 14400     # ~1 day at 6s blocks — correspondence pace, same as chess


# join = tictactoe's join (stake match, seat, pot, nn=2) + pin the kingdom seed height kh = cursor + GAP
# and give the opener a full move clock for the first turn.
JOIN = _t.SRC["join"].replace(
    """        slot r4 9 r0
        ctx r5 cursor
        movi r6 300
        add r5 r6
        sstore r4 r5
        ret r0""",
    f"""        slot r4 9 r0
        ctx r5 cursor
        movi r6 {MOVE_CLOCK}
        add r5 r6
        sstore r4 r5
        slot r4 {KH} r0
        ctx r5 cursor
        movi r6 {GAP}
        add r5 r6
        sstore r4 r5
        ret r0""")
assert JOIN != _t.SRC["join"], "tictactoe join changed shape — update dominion JOIN splice"
# join(g, commit): the joiner's hidden-hands commit rides as arg 2 (r1), stored before the base body
# (which clobbers r1 with `ctx value`). A hidden game needs BOTH commits nonzero; clients enforce the
# pairing (an opener who set c1 shows the game as hidden; an old client simply can't join it correctly —
# its join leaves c2 = 0 and every client then treats the game as OPEN-HAND, which both can still play).
JOIN = f"""
        slot r4 {C2} r0
        sstore r4 r1
""" + JOIN

# reveal(g, x): post the pre-committed secret once the game is decided — every client re-derives the whole
# hidden game and verifies every claim (engine verifyHidden). Requires: both seats filled, caller seated,
# caller committed (hidden game), and HASH(x) == commit (the VM's BLAKE2s word hash). Storing into R1/R2 by seat; idempotent
# re-reveals just overwrite with the same value (a DIFFERENT x can't hash to the same commit).
REVEAL = f"""
    slot r4 {NN} r0
    sload r5 r4
    movi r6 2
    eq r5 r6
    require r5              ; both seats filled
    ctx r6 caller
    slot r4 {P1} r0
    sload r5 r4
    eq r5 r6                ; r5 = caller==p1
    slot r4 {P2} r0
    sload r7 r4
    eq r7 r6                ; r7 = caller==p2
    mov r2 r5
    add r2 r7
    require r2              ; caller seated
    movi r2 {C1 << 32}
    mul r2 r5
    movi r4 {C2 << 32}
    mul r4 r7
    add r2 r4
    add r2 r0               ; r2 = my commit's storage key
    sload r3 r2
    mov r6 r3
    nez r6
    require r6              ; this seat committed (hidden game)
    hash r4 <- r1
    eq r4 r3
    require r4              ; HASH(x) == commit
    movi r2 {R1H << 32}
    mul r2 r5
    movi r4 {R2H << 32}
    mul r4 r7
    add r2 r4
    add r2 r0               ; r2 = my hi-half slot key
    movi r3 {R1L << 32}
    mul r3 r5
    movi r4 {R2L << 32}
    mul r4 r7
    add r3 r4
    add r3 r0               ; r3 = my lo-half slot key (r5/r7 free from here)
    mov r6 r1
    lo32 r6                 ; r6 = x & 0xffffffff (canonical low half)
    mov r5 r1
    sub r5 r6               ; r5 = hi·2^32 (an exact multiple)
    movi r7 4294967296
    divmod r5 r7            ; r5 = hi (exact: r5 is a multiple of 2^32); DIVMOD writes its 0 remainder to r7, read by nothing after
    sstore r2 r5            ; hi half
    sstore r3 r6            ; lo half
    ret r0
"""

# move(g, enc, ply): r0=g r1=enc r2=ply. Caller may be EITHER player (the engine referees whose decision
# it is); the record keeps (seed height, actor) so replay is deterministic and misattribution impossible.
MOVE = f"""
    slot r4 {NN} r0
    sload r5 r4
    movi r6 2
    eq r5 r6
    require r5              ; both seats filled
    slot r4 {SD} r0
    sload r5 r4
    nez r5
    notb r5
    require r5              ; not settled
    movi r5 0
    lt r5 r1
    require r5              ; enc > 0 (0 is the storage-empty sentinel)
    slot r4 {MC} r0
    sload r3 r4             ; r3 = mc
    mov r5 r3
    eq r5 r2
    require r5              ; ply binding: this move plays at exactly mc
    mov r5 r3
    movi r6 {MAXMOVES}
    lt r5 r6
    require r5              ; log bounded
    ctx r6 caller
    slot r4 {P1} r0
    sload r5 r4
    eq r5 r6                ; r5 = caller==p1
    slot r4 {P2} r0
    sload r7 r4
    eq r7 r6                ; r7 = caller==p2
    mov r6 r5
    add r6 r7
    require r6              ; caller seated
    movi r6 2
    mul r7 r6
    add r5 r7               ; r5 = side (1 or 2)
    ctx r6 cursor
    movi r4 {GAP}
    add r6 r4
    movi r4 4
    mul r6 r4
    add r6 r5               ; r6 = (cursor+GAP)*4 + side  (never 0)
    movi r4 {MH_BASE << 32}
    movi r5 4294967296
    mul r5 r3
    add r4 r5
    add r4 r0
    sstore r4 r6            ; mh[mc]
    movi r4 {MV_BASE << 32}
    movi r5 4294967296
    mul r5 r3
    add r4 r5
    add r4 r0
    sstore r4 r1            ; mv[mc]
    slot r4 {MC} r0
    movi r5 1
    add r5 r3
    sstore r4 r5            ; mc++
    slot r4 {DL} r0
    ctx r5 cursor
    movi r6 {MOVE_CLOCK}
    add r5 r6
    sstore r4 r5            ; move clock rearmed
    movi r5 0               ; a move withdraws BOTH standing claims (chess MOVE says why). Both, because a turn here is
    slot r4 {A1} r0         ; many moves: an offer must not outlive the position it was made in, whoever moved on
    sstore r4 r5
    slot r4 {A2} r0
    sstore r4 r5
    ret r0
"""

# open(g, cfg, commit): tictactoe's open (stake escrow, seat, lobby index) prefixed with stores of rv (the rules marker), the
# creator's cfg word (26-bit kingdom mask, 0 = random) and their hidden-hands commit H(secret) (0 = classic
# open-hand play). Stored FIRST because the base body clobbers r1 with `ctx value`; a failed require later
# reverts the whole call, so the early writes are safe. Missing args pad to 0 → fully back-compatible.
OPEN = f"""
        slot r4 {CFG} r0
        sstore r4 r1
        slot r4 {C1} r0
        sstore r4 r2
        slot r4 {RV} r0
        movi r5 {RULES_OPEN}
        sstore r4 r5
""" + _t.SRC["open"]

SRC = {"open": OPEN, "join": JOIN, "move": MOVE, "agree": _c.AGREE, "reveal": REVEAL,
       "resign": _t.SRC["resign"], "abort": _t.ABORT_REFUND, "cancel": _t.SRC["cancel"]}

ABI = {
    "open": {"args": ["gameId", "cfg", "commit"], "value": True},
    "join": {"args": ["gameId", "commit"], "value": True},
    "move": {"args": ["gameId", "enc", "ply"]},
    "agree": {"args": ["gameId", "result"]},
    "reveal": {"args": ["gameId", "x"]},
    "resign": {"args": ["gameId"]},
    "abort": {"args": ["gameId"]},
    "cancel": {"args": ["gameId"]},
    "_view": {
        "maps": {"nn": NN, "st": ST, "pt": PT, "p1": P1, "p2": P2, "sd": SD, "wr": WR, "mc": MC, "dl": DL,
                 "a1": A1, "a2": A2, "kh": KH, "rv": RV, "cfg": CFG, "c1": C1, "c2": C2,
                 "r1h": R1H, "r2h": R2H, "r1l": R1L, "r2l": R2L},
        "index": {"cnt": 0, "list": LIST},
        "board": {"name": "mv", "base": MV_BASE, "cells": MAXMOVES, "stride": 10000},
        "board2": {"name": "mh", "base": MH_BASE, "cells": MAXMOVES, "stride": 10000},
        "addr": ["p1", "p2"],
    },
}


def build():
    # C2 (security review 2026-09-23): every id-taking method refuses an id >= 2^32 before touching a slot;
    # see _lib.id_guard. The ABI, the field layout and every honest call are unchanged.
    ID_GUARDS = {m: ["r0"] for m in ("open", "join", "move", "agree", "reveal", "resign", "abort", "cancel")}
    return zkvmasm.assemble_contract(_lib.value_free(_lib.guard_ids(SRC, ID_GUARDS), ABI))  # #249: NADO sent to a method that takes none is refunded


def carry_in_flight(storage):
    """Why this contract cannot cross a reroll yet ([] = it can):
      * an open game (_lib.pvp_games_in_flight) — its move clock is an old-chain height and its shuffles pin old-chain
        block hashes: the opener's cancel(g) in the lobby; agree / resign, or abort(g) once the move clock lapses
        (permissionless, refunds both stakes) after the join;
    A SETTLED game's unrevealed hidden-hands commitment does NOT block (the rule hexholm and scrapline share): reveal()
    after settlement is a client-side audit and moves no value, and blocking on it would let anyone hold the reroll
    forever — open a hidden game between two of their own addresses, settle it, never reveal. The commitment carries
    verbatim; a reveal of it on gen 29 reverts (the new hash cannot match it), and that is all that is lost.
    Reached through the game index only (slot 0 count, field LIST)."""
    slots = (storage or {}).get("slots") or {}
    g = lambda f, k: int(slots.get(str((f << 32) + k), 0))
    out = []
    for gid in _lib.pvp_games_in_flight(storage, NN, SD, LIST):
        if g(NN, gid) == 1:
            out.append(f"game {gid} awaits a joiner - cancel({gid}) (opener)")
        else:
            out.append(f"game {gid} is in play - agree/resign, or abort({gid}) past block {g(DL, gid)} (permissionless)")
    return out

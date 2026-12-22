"""
Shared banked-table primitives for the zkVM game contracts (doc/zk-execution-proofs.md game model).

Every banked game (roulette, slots) runs the SAME table lifecycle: a banker
`open`s a table with a bankroll, `fund`s it, and `close`s it to withdraw the pot; players commit an
at-risk "cover" against the bankroll and settle from L1 BLOCKHASH randomness. Before this module each game
re-emitted that skeleton in raw asm — five near-identical copies that drifted and had to be re-audited one by
one. They are byte-identical except for a single parameter (the table-list index field), so they live here
once. A future VM/opcode change now touches ONE place instead of every banked contract.

Table field convention (shared by all banked games; keep these fixed):
    1 ta(banker)  2 tk(bankroll)  3 tp(pot = banker-withdrawable)  4 tc(committed/at-risk)  6 tz(closed)
Index convention: slot 0 = table count, <tlist> field = table-id list. (Game index is game-specific.)

Each helper returns asm TEXT (assembled by zkvmasm). Register/scratch usage matches the hand-written originals.
`id` (the table/game id) is always the method's first arg in r0.

ID BOUNDS (security review 2026-09-23, C2). A slot is `field * 2^32 + key` with no mask, so an id >= 2^32
addresses ANOTHER field's storage: `fund(9*2^32 + 88)` moved a player's own settle height, a stranger's
`bet(7*2^32 + 88, ...)` locked a table forever, `open(5*2^32 + 42)` locked a live tic-tac-toe game — reproduced
on an isolated ExecState. Only `open_table` bounded its id. `id_guard`/`guard_ids` below put the same bound
at the top of EVERY id-taking method (fund_table/close_table carry it inline), so `fund`/`close` are no longer
byte-identical to the originals: they are the originals plus the guard.
"""

# The banked-table field ids — the fixed convention every banked game shares.
TA, TK, TP, TC, TZ = 1, 2, 3, 4, 6


# ---- the reference models' arithmetic --------------------------------------------------------------------------------
# Every game's Python reference model (what tests and the browser mirrors check the contract against) hashes and reduces
# the way the contract's VM does: zkvm2.hash_words and mod 2^256 (the wrapping word). The gen-28 field VM's branch
# (alghash.hashn, mod the Goldilocks prime) and the `isa=` switch went with that VM in G9 slice 3b; BLAKE_EXEC_HEIGHT was 1
# from gen 29, so the v2 branch is the only one generation 29 ever took. INVARIANT: a model never hashes or reduces any
# other way.
def vm_hash(words):
    from execnode import zkvm2
    return zkvm2.hash_words([int(w) for w in words])


def vm_mod():
    """the modulus a model reduces by: 2^256, the wrapping word"""
    return 1 << 256


def id_guard(reg="r0", limit=1 << 32, scratch=("r4", "r5")):
    """asm TEXT that REVERTS unless `reg` < `limit` (default 2^32: the key half of a slot). The same four
    instructions `open_table` has always carried, so the produced code stays inside the audited opcode set:
        movi r4 <limit> ; mov r5 <reg> ; lt r5 r4 ; require r5
    (`lt` is one LT, exact over the whole 256-bit word on zkvm2 — the field VM's RANGE ; RANGE ; LT expansion went
    in G9 slice 3b — so the bound holds for any operand.) `scratch` (r4/r5 by default) must be registers the body
    WRITES before reading and that hold no declared argument; a method with four or more arguments passes a higher pair. The guard
    WRITES both before reading either — a caller may preload up to eight registers through extra args (the
    ABI arg count is UX metadata, never enforced), so a guard must not assume a register is zero."""
    a, b = scratch
    if reg in (a, b) or a == b:
        raise ValueError(f"id_guard: scratch {scratch} overlaps the guarded register {reg}")
    return f"""
        movi {a} {int(limit)}
        mov {b} {reg}
        lt {b} {a}
        require {b}"""


def value_free(src, abi):
    """#249: prefix every method the ABI does not mark `"value": True` with a guard that REVERTS when NADO came with
    the call. A revert refunds the escrow (state.apply_blob _refund), so NADO sent to a method that never reads
    `value` goes back to the sender instead of sitting in the contract with no method that can ever pay it out.
        ctx r7 value ; nez r7 ; notb r7 ; require r7          (r7 = 1 afterwards)
    INVARIANT: the scratch register holds no argument the body reads. A method with fewer than eight arguments does
    not read r7 before writing it (a caller may preload any register — id_guard's note — so no body trusts one). A
    method with eight or more has r7 = argument 7, which the guard puts back with `movi r7 7 ; arg r7 r7`.
    Payable methods are left untouched, so every honest call runs exactly as before."""
    out = dict(src)
    for m in out:
        spec = abi.get(m) if isinstance(abi.get(m), dict) else {}
        if spec.get("value"):
            continue
        pre = """
        ctx r7 value
        nez r7
        notb r7
        require r7"""
        if len(spec.get("args", [])) >= 8:
            pre += """
        movi r7 7
        arg r7 r7"""
        out[m] = pre + "\n" + out[m]
    return out


def guard_ids(src, plan):
    """Prefix the id guard onto each method named in `plan` ({method: [reg, ...]} or {method: [(reg, limit)]}).
    `src` is a game's {method: asm text}; methods absent from `plan` are returned untouched. Applied in each
    game's build(), after any generated methods are spliced in, so inherited strings (connect4/chess/stormhold
    reuse tictactoe's open/join/...) are guarded once, in the module that ships them."""
    out = dict(src)
    for m, regs in plan.items():
        if m not in out:
            raise KeyError(f"guard_ids: method {m!r} is not in this contract")
        pre = ""
        for r in regs:
            # an entry is "r0", ("r1", limit), or ("r1", limit, ("r6", "r7")) for a method whose arguments
            # occupy r4/r5 (the default scratch); the scratch pair must be written-before-read by the body.
            if isinstance(r, tuple):
                reg, limit = r[0], r[1]
                scratch = r[2] if len(r) > 2 else ("r4", "r5")
            else:
                reg, limit, scratch = r, 1 << 32, ("r4", "r5")
            pre += id_guard(reg, limit, scratch)
        out[m] = pre + "\n" + out[m]
    return out


CARRY_PIN_FLOOR = 2          # the first new-chain block (or beacon epoch) a re-pinned roll may read


def carry_ids(slots: dict, cnt_slot: int, lst: int) -> list:
    """The ids a contract's own index lists (count at raw slot `cnt_slot`, ids at field `lst`, 0-indexed) — the only safe
    way for a reroll hook to reach (field, id) slots: hashed keys are 256-bit hash words whose high bits can fall in any
    field's range, so decoding a key's field from its value is never trusted."""
    return [int(slots.get(str((lst << 32) + i), 0)) for i in range(int(slots.get(str(cnt_slot), 0)))]


# (Owner, BANKED_CARRY_WORDS, daily_carry_words and carry_tote_preimages — the gen-28 -> gen-29 carry's re-encoding
# hooks, which re-derived hash keys and owner digests from the field VM's formats — went with that carry in G9 slice 3b.
# A carry between two generations of the same VM re-encodes nothing: tools/carry.py.)


def rebase_daily_anchors(slots: dict, tip: int, a_h: int, a_v: int, dcnt_slot: int, dlist: int) -> dict:
    """The daily-board anchors (daily_anchor) on a new chain whose block 0 stands where `tip` stood: a day whose anchor
    is PINNED but not yet resolved (a_v == 0) re-pins to a new-chain block >= CARRY_PIN_FLOOR, unknown when the carry
    is built, so no caller can have steered it. A resolved day keeps its stored hash VALUE — clients and verifiers
    read the value, never the old chain. Mutates and returns `slots` (str keys).
    INVARIANT: the pin is written as an INT — exec_root.kv_projection commits only int-valued slots at their slot
    positions, while the settle proof's sparse_projection int()s every slot, so a string made the carried genesis root
    unprovable (review 2026-10-11)."""
    for day in carry_ids(slots, dcnt_slot, dlist):
        h = int(slots.get(str((a_h << 32) + day), 0))
        if h and not int(slots.get(str((a_v << 32) + day), 0)):
            slots[str((a_h << 32) + day)] = int(max(CARRY_PIN_FLOOR, h - int(tip)))
    return slots


def pvp_games_in_flight(storage: dict, nn: int = 1, sd: int = 6, lst: int = 10) -> list:
    """Game ids of a PvP board game (the tictactoe skeleton: connect4, reversi, chess) that are OPEN — created and not
    settled. Their moves race an old-chain deadline, so the reroll carry refuses them; finish, resign or abort them on
    the old chain first. Index: slot 0 count, field `lst` ids."""
    slots = (storage or {}).get("slots") or {}
    return [g for g in carry_ids(slots, 0, lst)
            if int(slots.get(str((nn << 32) + g), 0)) and not int(slots.get(str((sd << 32) + g), 0))]


def banked_tables_in_flight(storage: dict, tlist: int) -> list:
    """Table ids of a banked game (slots, roulette) that still carry OPEN BETS — a non-zero
    committed liability `tc`, the same test close_table() uses to refuse. Read through the game's own table index
    (slot 0 = count, field `tlist` = ids; open_table caps an id below 2^32, so field*2^32 + id is exact).
    The reroll carry keeps a banked game's storage only when this is empty (tools/alphanet6_carryforward.carry_policy):
    INVARIANT: with tc == 0 on every table no seat is in flight, so nothing left in storage refers to the old chain's
    heights or beacons in a way any method still reads — settled seats are history and every method refuses them."""
    slots = (storage or {}).get("slots") or {}
    n = int(slots.get("0", 0))
    out = []
    for i in range(n):
        t = int(slots.get(str((tlist << 32) + i), 0))
        if t and int(slots.get(str((TC << 32) + t), 0)) != 0:
            out.append(t)
    return out


def open_table(tlist):
    """open(tableId)[bankroll]: require value>0 and a fresh id, set ta=caller, tk=tp=bankroll, append id to
    the table index (slot 0 count + <tlist> field). `tlist` is the game's table-list field id."""
    return f"""
        ctx r1 value
        movi r2 0
        lt r2 r1
        require r2
        movi r2 0
        lt r2 r0
        require r2
        movi r2 4294967296
        mov r5 r0
        lt r5 r2
        require r5
        slot r4 1 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        ctx r6 caller
        slot r4 1 r0
        sstore r4 r6
        slot r4 2 r0
        sstore r4 r1
        slot r4 3 r0
        sstore r4 r1
        movi r4 0
        sload r5 r4
        slot r6 {tlist} r5
        sstore r6 r0
        movi r3 1
        add r5 r3
        sstore r4 r5
        ret r0
    """


def fund_table():
    """fund(tableId)[value]: banker-only, table open — add value to bankroll (tk) and pot (tp)."""
    return id_guard("r0") + """
        ctx r1 value
        ctx r2 caller
        slot r4 1 r0
        sload r5 r4
        eq r5 r2
        require r5
        slot r4 6 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        movi r5 0
        lt r5 r1
        require r5
        slot r4 2 r0
        sload r6 r4
        add r6 r1
        sstore r4 r6
        slot r4 3 r0
        sload r6 r4
        add r6 r1
        sstore r4 r6
        ret r0
    """


def return_bank():
    """returnBank(tableId): a banked game replaced in place (#249) leaves its old tables behind in storage, and `close`
    goes with the old code. ANYONE may call this; the bank's whole withdrawable pot goes to the banker on record, once.
    INVARIANT: every replacement of a contract that ever banked tables carries this method, or the bankers' coins stay in
    it for good. Field 1 is the banker of an old table and the player count (0..2) of a duel, so a duel number is refused:
    an address is at least 2^32. Open bets (tc) refuse it too: settle them BEFORE the upgrade."""
    return id_guard("r0") + """
        slot r4 1 r0
        sload r1 r4
        movi r5 4294967296
        mov r6 r1
        lt r6 r5
        notb r6
        require r6
        slot r4 4 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 3 r0
        sload r6 r4
        mov r5 r6
        nez r5
        require r5
        movi r5 0
        sstore r4 r5
        pay r1 r6
        slot r4 6 r0
        movi r5 1
        sstore r4 r5
        ret r0"""


def close_table():
    """close(tableId): banker-only, not already closed, and NO OPEN BETS (tc==0) — pay out the pot (tp) and
    mark the table closed (tz). The tc==0 guard is a solvency invariant: without it a banker could close over
    unsettled bets, pay themselves the pot (which still holds those bets' committed cover) and strand the
    players — see the escrow-accounting fix (every banked game shares this close)."""
    return id_guard("r0") + """
        ctx r1 caller
        slot r4 1 r0
        sload r5 r4
        eq r5 r1
        require r5
        slot r4 6 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 4 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 3 r0
        sload r6 r4
        pay r1 r6
        slot r4 6 r0
        movi r5 1
        sstore r4 r5
        slot r4 3 r0
        movi r5 0
        sstore r4 r5
        ret r0
    """


def view_table_maps(index="tables"):
    """The five banked-table _view map entries (ta/tk/tp/tc/tz), all keyed by the given index name."""
    return {"ta": {"field": TA, "index": index}, "tk": {"field": TK, "index": index},
            "tp": {"field": TP, "index": index}, "tc": {"field": TC, "index": index},
            "tz": {"field": TZ, "index": index}}


# =====================================================================================================
# PROVABLE DAILY BOARDS (static/provable.js model): the on-chain half of the free-practice leaderboard —
# a `post(day, score, n, w0..w{W-1})` method that records a claim (the packed move list) which every
# verifier replays through the game's real engine. The CONTRACT only gates the DAY against chain time
# (±1 UTC day) and the bounds; VERIFICATION IS REPLAY-SIDE (browsers + the faucet distributor drop
# entries whose replay doesn't reproduce the score — the chess-model trust shape; the tx fee caps spam).
# Parameterized by word count so any game gets a provable board from one audited source (scrapline
# predates this generator and keeps its historical two-range word layout — do not migrate a LIVE
# contract's storage layout).
# =====================================================================================================

def daily_post(ecnt_slot, e_day, e_addr, e_score, e_n, elist, ew_base, words, max_n, max_score=4096,
               e_ts=None):
    """post(day, score, n, w0..w{words-1}): r0..r2 preload day/score/n; the claim words ride the ARG
    bus (indices 3..words+2). Entry fields keyed by the append-log entry id; word k at ew_base+k
    (serve them client-side as a _view board: base=ew_base, cells=words, index=entries).

    e_ts (optional): a slot that records the L1 block time (ctx time, UTC seconds) the claim was posted
    at, so a board can show WHEN each score was set. Nothing on-chain depends on it — it is a display
    stamp only, minted by the chain (unforgeable) rather than trusted from the client. Older entries
    posted before a contract carried this field read back 0, which the client renders as day-only."""
    body = f"""
    movi r5 0
    lt r5 r0
    require r5              ; day > 0
    movi r5 {max_score}
    mov r6 r1
    lt r6 r5
    require r6              ; claimed score sane (the real check is the verifier's replay)
    movi r5 0
    lt r5 r2
    require r5              ; n > 0
    movi r5 {max_n + 1}
    mov r6 r2
    lt r6 r5
    require r6              ; n <= {max_n}
    ctx r5 time
    movi r6 86400
    divmodw r5 r6           ; r5 = today (UTC day index)
    mov r6 r5
    movi r7 1
    add r6 r7
    mov r7 r0
    lt r6 r7
    notb r6
    require r6              ; !(today+1 < day)
    mov r6 r0
    movi r7 1
    add r6 r7
    mov r7 r5
    lt r6 r7
    notb r6
    require r6              ; !(day+1 < today)
    movi r4 {ecnt_slot}
    sload r3 r4             ; r3 = e (entry id)
    slot r4 {e_day} r3
    sstore r4 r0
    ctx r5 caller
    slot r4 {e_addr} r3
    sstore r4 r5
    slot r4 {e_score} r3
    sstore r4 r1
    slot r4 {e_n} r3
    sstore r4 r2
"""
    if e_ts is not None:
        body += f"""    ctx r5 time
    slot r4 {e_ts} r3
    sstore r4 r5           ; entry post-time (UTC seconds) — display stamp only
"""
    for k in range(words):
        body += f"""    movi r5 {3 + k}
    arg r6 r5
    slot r4 {ew_base + k} r3
    sstore r4 r6
"""
    body += f"""    slot r4 {elist} r3
    sstore r4 r3            ; elist[e] = e (enum key)
    movi r4 {ecnt_slot}
    mov r5 r3
    movi r6 1
    add r5 r6
    sstore r4 r5            ; cnt++
    ret r3
"""
    return body


def daily_post_abi(words):
    """The matching ABI arg list for daily_post."""
    return ["day", "score", "n"] + [f"w{k}" for k in range(words)]


def daily_anchor(a_h, a_v, dcnt_slot, dlist, gap=2, repin_after=18000):
    """anchor(day): the PROVABLE-DAILY anchor, two-phase and grind-proof, stored ON-CHAIN FOREVER.

    Why: daily seeds need a per-day randomness anchor every verifier can re-read at any later time.
    Deriving it from historical L1 blocks breaks the moment a node bootstraps from a snapshot (no
    pruned-block fetch), so the anchor lives in contract storage instead:
      phase 1 (first call of the day)  — pin height h = cursor + gap. h is in the FUTURE: its hash
               exists for nobody yet, so no caller can steer the day's seed by timing the call.
      phase 2 (any call once h exists) — read blockhash(h) in-VM (BHASH) and store the VALUE at
               a_v[day]. From then on clients/verifiers just read the map — no L1 history, ever.
    A pin nobody resolved within `repin_after` blocks (hash-retention safety) is re-pinned. The call
    is permissionless and value-free; a revert (already anchored / pin still in the future) is the
    caller's cue to stop or retry. Day keys append to the dlist index so the standard _view map
    reader can enumerate them ({"cnt": dcnt_slot, "list": dlist})."""
    return f"""
    ctx r5 time
    movi r6 86400
    divmodw r5 r6           ; r5 = today (UTC day index)
    mov r6 r5
    eq r6 r0
    require r6              ; day must be TODAY (an anchor pins at play time, never retroactively)
    slot r4 {a_v} r0
    sload r3 r4
    nez r3
    notb r3
    require r3              ; already anchored -> nothing to do
    slot r4 {a_h} r0
    sload r3 r4             ; r3 = pinned height (0 = none yet)
    mov r6 r3
    nez r6
    jnz r6 @pinned
    ctx r5 cursor
    movi r6 {gap}
    add r5 r6
    slot r4 {a_h} r0
    sstore r4 r5            ; phase 1: pin the future block
    movi r4 {dcnt_slot}
    sload r6 r4
    slot r4 {dlist} r6
    sstore r4 r0            ; append day to the day index
    movi r4 {dcnt_slot}
    movi r5 1
    add r6 r5
    sstore r4 r6
    movi r5 1
    ret r5
pinned:
    ctx r5 cursor
    mov r6 r3
    movi r7 {repin_after}
    add r6 r7
    lt r6 r5
    jnz r6 @repin           ; pin went stale unresolved -> pin afresh
    bhash r5 r3             ; phase 2 (reverts while the pinned block is still in the future)
    mov r6 r5
    nez r6
    notb r6
    add r5 r6               ; hash value 0 would read as "unset": nudge to 1
    slot r4 {a_v} r0
    sstore r4 r5
    ret r5
repin:
    ctx r5 cursor
    movi r6 {gap}
    add r5 r6
    slot r4 {a_h} r0
    sstore r4 r5
    movi r5 1
    ret r5
"""


# --- EPOCH-BEACON OUTCOMES (banked games) --------------------------------------------------------------------------
# A seat placed from the beacon rule settles from BEACON(gb), gb = epoch(landing cursor) + 2: that epoch's reveals
# land during the NEXT epoch, after the seat is on chain. gh = gb * EPOCH_LENGTH - 1 keeps every "settle at gh + 1"
# gate, horizon and client readiness rule unchanged. A seat with gb == 0 was placed under the block-hash rule and
# keeps settling from BHASH(gh) + BHASH(gh + 1).
# INVARIANT: the beacon seed is the block-hash seed with (BHASH(gh) + BHASH(gh+1)) replaced by BEACON(gb) — the
# client derives it as chainResultAlg(bc(gb), "0", salt, mod).
EPOCH_LENGTH = 60          # protocol.EPOCH_LENGTH (tests/test_banked_games_settle_from_the_epoch_beacon.py pins it)


def beacon_bind(gh_field, gb_field, key="r0"):
    """Bind the seat `key` to its beacon epoch: gb = cursor // EPOCH_LENGTH + 2, gh = gb * EPOCH_LENGTH - 1.
    Clobbers r4, r5, r6, r7 (DIVMOD's remainder)."""
    return f"""
        ctx r5 cursor
        movi r6 {EPOCH_LENGTH}
        divmod r5 r6
        movi r6 2
        add r5 r6
        slot r4 {gb_field} {key}
        sstore r4 r5
        movi r6 {EPOCH_LENGTH}
        mul r5 r6
        movi r6 1
        sub r5 r6
        slot r4 {gh_field} {key}
        sstore r4 r5
    """


def seed_q(gh_field, gb_field, out="r3", key="r0", tag="sq"):
    """out = the seat's randomness base: BEACON(gb) for a beacon seat, BHASH(gh) + BHASH(gh + 1) for a seat placed
    before the beacon rule (gb == 0). Callers add their salt exactly as before. Clobbers r4, r5, r6 (and `out`);
    `tag` keeps the labels unique when a method expands this more than once."""
    return f"""
        slot r4 {gb_field} {key}
        sload r5 r4
        mov r6 r5
        nez r6
        jnz r6 @{tag}_beacon
        slot r4 {gh_field} {key}
        sload r5 r4
        bhash {out} r5
        movi r6 1
        add r5 r6
        bhash r6 r5
        add {out} r6
        jmp @{tag}_done
        {tag}_beacon:
        beacon {out} r5
        {tag}_done:
    """

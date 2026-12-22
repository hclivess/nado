"""
Bet — call the result of a match and score points. No NADO goes in and none comes out.

Until 2026-12-22 this contract ran a stake pool and a fixed-odds book. Issue #249 replaced both with free picks: a match
result is not a skill contest between two players, so it carries no NADO. No stake was ever placed under the old rules
(measured on the live contract: 151 markets, no pool, no book, zero balance), so nothing had to be paid out, and every
market listed before the change keeps its record and simply takes picks from now on.

HOW IT PLAYS: anyone lists an event with 2 to 8 outcomes. Until the lock time anyone may pick one outcome, once per
event. When the result is posted every right pick is worth 10 points on the page's ranking. The points are only ever
counted by readers from the public list of picks: the contract holds no score, pays no prize and has nothing to collect.

The one thing a chain cannot know is the real-world result, so each market names its own RESOLVER set at creation (up to
3 addresses, M-of-N threshold; default = the creator, 1-of-1). A resolver may call an event off at any time before the
result, and past the market's deadline ANYONE may, so an event nobody settles does not stay open for ever. An event that
was called off scores nothing for anyone.

zkVM data model: market ids are ints < 2^32. Metadata (title + outcome labels, source name, event id) are STRING args,
digested to words at the call boundary and resolved back to text by decode_view through the exec node's digest registry.

Market fields (key = market id): 1 mk 2 no(outcomes) 3 lk(lock, epoch secs) 4 dl(deadline) 5 ds(desc digest:
  "title\nlabel0\n...\nlabelN-1") 6 so(source digest) 7 ev(event digest) 8 rs(winner+1) 9 dn 10 vd
  11 tot(picks) 12 mrc(resolver count) 13 mth(threshold) 14 mcr(creator digest)
Per-outcome boards (i < 8), keyed by market: picks 16+i, votes 24+i. Market index: slot 0 count, field 40 list.
Pick records (key = pick number, slot 1 counts them): 42 market 43 player digest 44 outcome+1.
Hash slots: pk HASH(101,m,addr) = outcome+1 · vt HASH(104,m,addr) · mres HASH(105,m,addr).
INVARIANT: fields 15, 32-39, 50-52 and 60-67 belonged to the retired book. Leave them unused: a market of the old rules
must never read as anything here.
Methods: create_market(m,nout,lock,deadline,desc,source,ev,thr,r0,r1,r2) · pick(m,i) · resolve(m,i) · void(m) ·
  views: pick_of(m,addr) · vote_of(m,addr) · resolver_of(m,addr).
"""
from execnode import zkvmasm
from execnode.games import _lib

MK, NO, LK, DL, DS, SO, EV, RS, DN, VD, TOT, MRC, MTH, MCR = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14
PL_BASE, VC_BASE = 16, 24
MLIST = 40
TG_PICK, TG_VT, TG_RES = 101, 104, 105
PCNT_SLOT = 1                     # how many picks were ever made; pick numbers are 0..count-1
PKM, PKP, PKO = 42, 43, 44        # a pick's market, player and outcome+1
MAX_OUT = 8

_2_32 = 1 << 32

# CARRY_STORAGE (tools/alphanet6_carryforward.carry_policy): markets and picks cross a reroll as they are.
# INVARIANT: nothing this contract reads is a height, a block hash or a beacon — lock and deadline are TIME (chain_clock,
# wall-clock seconds), and a reroll starts the new chain's clock at the reroll moment, so every open market keeps its
# real-world lock and deadline. Re-check before adding any method that reads `cursor`, BHASH or BEACON.
CARRY_STORAGE = True


def _sl(field):
    """asm: r4 = slot(field, m) with m in r0 (composite-int addressing)."""
    return [f"slot r4 {field} r0"]


def _mopen():
    """Market exists, not resolved, not void (uses r4/r5)."""
    return (_sl(MK) + ["sload r5 r4", "require r5"]
            + _sl(DN) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
            + _sl(VD) + ["sload r5 r4", "nez r5", "notb r5", "require r5"])


def _hash_slot(out, tag, *vals):
    """asm: out = HASH(tag, *vals) — the per-user slot derivation. Clobbers r4."""
    return [f"movi r4 {tag}", f"hash {out} <- r4 " + " ".join(vals)]


# create_market(m, nout, lock, deadline, desc, source, ev, thr, r0, r1, r2)
# ARG-on-demand register discipline: r0 = m throughout; every other arg is pulled by index when needed,
# so registers r1..r7 stay free scratch (the pattern the ARG opcode exists for).
CREATE = "\n".join(
    # m > 0 and m < 2^32 (keys must fit the composite-slot model)
    ["movi r1 0", "lt r1 r0", "require r1",
     f"movi r1 {_2_32}", "mov r2 r0", "lt r2 r1", "require r2"]
    # fresh id
    + _sl(MK) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
    # nout in [2, MAX_OUT]
    + ["movi r1 1", "arg r2 r1",                                     # r2 = nout
       "movi r3 2", "lt r2 r3", "notb r2", "require r2",             # hmm: lt clobbers r2 — see below
       ]
) + "\n" + "\n".join(
    # NOTE: the block above consumed r2 in the comparison; re-load args cleanly here.
    # lock > TIME, deadline > lock
    ["movi r1 2", "arg r2 r1",                                       # lock
     "ctx r3 time", "lt r3 r2", "require r3",                        # TIME < lock
     "movi r1 3", "arg r3 r1",                                       # deadline
     "movi r1 2", "arg r5 r1",                                       # lock again
     "lt r5 r3", "require r5"]                                       # lock < deadline
    # store nout/lk/dl/ds/so/ev (each: arg -> slot store)
    + sum(([f"movi r1 {idx}", "arg r5 r1"] + _sl(f) + ["sstore r4 r5"]
           for idx, f in ((1, NO), (2, LK), (3, DL), (4, DS), (5, SO), (6, EV))), [])
    # nout <= MAX_OUT (checked after store; revert discards)
    + ["movi r1 1", "arg r2 r1", f"movi r3 {MAX_OUT + 1}", "lt r2 r3", "require r2",
       "movi r1 1", "arg r2 r1", "movi r3 1", "lt r3 r2", "require r3"]                 # nout >= 2
    # creator
    + ["ctx r6 caller"] + _sl(MCR) + ["sstore r4 r6"]
    # resolver membership: r3 = count; for k in 8..10: v = arg k; if v != 0: mres[HASH]=1, count++
    + ["movi r3 0"]
    + sum((["movi r1 " + str(k), "arg r5 r1", "mov r2 r5", "nez r2", "jnz r2 @res" + str(k),
            "jmp @skip" + str(k), "res" + str(k) + ":"]
           + _hash_slot("r6", TG_RES, "r0", "r5")
           + ["movi r5 1", "sstore r6 r5", "movi r5 1", "add r3 r5", "skip" + str(k) + ":"]
           for k in (8, 9, 10)), [])
    # no resolver named -> the creator resolves it (count 0 -> 1)
    + ["mov r2 r3", "nez r2", "jnz r2 @have_res",
       "ctx r6 caller"] + _hash_slot("r5", TG_RES, "r0", "r6")
    + ["movi r6 1", "sstore r5 r6", "movi r3 1", "have_res:"]
    # threshold: thr==0 -> 1; require thr <= count
    + ["movi r1 7", "arg r2 r1", "mov r5 r2", "nez r5", "notb r5", "add r2 r5",         # thr += (thr==0)
       "mov r5 r2", "mov r6 r3", "movi r7 1", "add r6 r7", "lt r5 r6", "require r5"]    # thr < count+1
    + _sl(MTH) + ["sstore r4 r2"] + _sl(MRC) + ["sstore r4 r3"]
    # mark live + append to the market index
    + _sl(MK) + ["movi r5 1", "sstore r4 r5"]
    + ["movi r4 0", "sload r5 r4", f"slot r6 {MLIST} r5", "sstore r6 r0",
       "movi r3 1", "add r5 r3", "sstore r4 r5", "ret r0"])

# pick(m, outcome): one final pick per address per market, before the lock.
# INVARIANT: ONE. A pick costs its caller no NADO, so a pick that could be changed or repeated would be a free write that
# grows the public list without end.
PICK = "\n".join(
    _mopen()
    + ["ctx r5 time"] + _sl(LK) + ["sload r6 r4", "lt r5 r6", "require r5"]      # TIME < lock
    + ["mov r5 r1"] + _sl(NO) + ["sload r6 r4", "lt r5 r6", "require r5"]        # i < nout
    + ["ctx r6 caller"] + _hash_slot("r2", TG_PICK, "r0", "r6")
    + ["sload r5 r2", "nez r5", "notb r5", "require r5",                         # no pick yet
       "mov r3 r1", "movi r5 1", "add r3 r5", "sstore r2 r3"]                    # r3 = outcome + 1
    # picks[i]++ (slot = (PL_BASE+i)*2^32 + m, i is runtime -> MUL by 2^32) and tot++
    + [f"movi r4 {PL_BASE}", "add r4 r1", f"movi r5 {_2_32}", "mul r4 r5", "add r4 r0",
       "sload r5 r4", "movi r2 1", "add r5 r2", "sstore r4 r5"]
    + _sl(TOT) + ["sload r5 r4", "add r5 r2", "sstore r4 r5"]
    # the public record the page's ranking is counted from
    + [f"movi r4 {PCNT_SLOT}", "sload r7 r4", "mov r5 r7", "add r5 r2", "sstore r4 r5",
       f"slot r4 {PKM} r7", "sstore r4 r0", f"slot r4 {PKP} r7", "sstore r4 r6",
       f"slot r4 {PKO} r7", "sstore r4 r3", "ret r0"])

# resolve(m, outcome): one vote per named resolver; the first outcome to reach the market's threshold
# finalizes, whether or not anybody picked it.
RESOLVE = "\n".join(
    ["ctx r6 caller"]
    + _hash_slot("r5", TG_RES, "r0", "r6")
    + ["sload r5 r5", "require r5"]                                  # caller is a resolver of THIS market
    + _mopen()
    + ["ctx r5 time"] + _sl(LK) + ["sload r6 r4", "lt r5 r6", "notb r5", "require r5"]   # TIME >= lock
    + ["mov r5 r1"] + _sl(NO) + ["sload r6 r4", "lt r5 r6", "require r5"]                # i < nout
    # one vote per resolver: vt[HASH(TG_VT,m,caller)] must be 0, then = i+1
    + ["ctx r6 caller"] + _hash_slot("r2", TG_VT, "r0", "r6")
    + ["sload r5 r2", "nez r5", "notb r5", "require r5",
       "mov r5 r1", "movi r6 1", "add r5 r6", "sstore r2 r5"]
    # vc[i]++ -> r3
    + [f"movi r4 {VC_BASE}", "add r4 r1", f"movi r5 {_2_32}", "mul r4 r5", "add r4 r0",
       "sload r3 r4", "movi r5 1", "add r3 r5", "sstore r4 r3"]
    + _sl(MTH) + ["sload r5 r4", "mov r2 r3", "lt r2 r5", "notb r2"]                     # r2 = reached = vc >= mth
    + _sl(DN) + ["sstore r4 r2",                                                         # dn = reached
                 "mov r5 r1", "movi r6 1", "add r5 r6", "mul r5 r2"]
    + _sl(RS) + ["sstore r4 r5", "ret r0"])                                              # rs = reached · (i+1)

# void(m): a resolver anytime before resolution; ANYONE once the deadline passes.
VOID = "\n".join(
    _mopen()
    + ["ctx r6 caller"] + _hash_slot("r5", TG_RES, "r0", "r6")
    + ["sload r2 r5",                                                # r2 = is-resolver
       "ctx r5 time"] + _sl(DL) + ["sload r6 r4", "lt r5 r6", "notb r5",   # r5 = TIME >= deadline
       "add r2 r5", "nez r2", "require r2"]
    + _sl(VD) + ["movi r5 1", "sstore r4 r5", "ret r0"])

# ---- read-only views (the frontend's window into hash-keyed slots, via /exec/view) ----------------
PICK_OF = "\n".join(_hash_slot("r3", TG_PICK, "r0", "r1") + ["sload r3 r3", "ret r3"])
VOTE_OF = "\n".join(_hash_slot("r3", TG_VT, "r0", "r1") + ["sload r3 r3", "ret r3"])
RESOLVER_OF = "\n".join(_hash_slot("r3", TG_RES, "r0", "r1") + ["sload r3 r3", "ret r3"])


SRC = {"create_market": CREATE, "pick": PICK, "resolve": RESOLVE, "void": VOID,
       "pick_of": PICK_OF, "vote_of": VOTE_OF, "resolver_of": RESOLVER_OF}

ABI = {
    "create_market": {"args": ["marketId", "outcomes", "lock", "deadline", "desc", "source", "event",
                               "threshold", "resolver1", "resolver2", "resolver3"]},
    "pick": {"args": ["marketId", "outcome"]},
    "resolve": {"args": ["marketId", "outcome"]},
    "void": {"args": ["marketId"]},
    "pick_of": {"args": ["marketId", "addr"]},
    "vote_of": {"args": ["marketId", "addr"]},
    "resolver_of": {"args": ["marketId", "addr"]},
    "_view": {
        "maps": {"mk": {"field": MK, "index": "markets"}, "no": {"field": NO, "index": "markets"},
                 "lk": {"field": LK, "index": "markets"}, "dl": {"field": DL, "index": "markets"},
                 "ds": {"field": DS, "index": "markets"}, "so": {"field": SO, "index": "markets"},
                 "ev": {"field": EV, "index": "markets"}, "rs": {"field": RS, "index": "markets"},
                 "dn": {"field": DN, "index": "markets"}, "vd": {"field": VD, "index": "markets"},
                 "tot": {"field": TOT, "index": "markets"}, "mrc": {"field": MRC, "index": "markets"},
                 "mth": {"field": MTH, "index": "markets"}, "mcr": {"field": MCR, "index": "markets"},
                 "pm": {"field": PKM, "index": "picks"}, "pp": {"field": PKP, "index": "picks"},
                 "po": {"field": PKO, "index": "picks"}},
        "indexes": {"markets": {"cnt": 0, "list": MLIST}, "picks": {"cnt": PCNT_SLOT, "range": True}},
        "addr": ["ds", "so", "ev", "mcr", "pp"],
        "board": {"name": "pl", "base": PL_BASE, "cells": MAX_OUT, "stride": MAX_OUT, "index": "markets"},
    },
}
ABI["_view"]["board2"] = {"name": "vc", "base": VC_BASE, "cells": MAX_OUT, "stride": MAX_OUT,
                          "index": "markets"}

def build():
    # C2 (security review 2026-09-23): every id-taking method refuses an id >= 2^32 before touching a slot;
    # see _lib.id_guard. The ABI, the field layout and every honest call are unchanged.
    ID_GUARDS = {m: ["r0"] for m in ("pick", "resolve", "void")}
    return zkvmasm.assemble_contract(_lib.value_free(_lib.guard_ids(SRC, ID_GUARDS), ABI))  # #249: NADO sent to a method that takes none is refunded

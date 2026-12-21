"""
Farkle — zkVM port (doc/zk-execution-proofs.md). Multi-seat staked Farkle: each seat rolls 6 dice from L1
BLOCKHASH randomness, sets aside scoring dice (the keep), and banks or pushes; a scoreless roll (a FARKLE)
loses the turn. First seat to bank 4000 finishes the table; the highest banked total takes the pot at
`settle`. Ported from the deleted stackvm contract with identical scoring:
  straight (6 kept, all faces once) = 1500; else per face BASE[f]·2^(k-3) for k≥3 kept, plus single 1s(×100)
  and 5s(×50); BASE = {1:1000,2:200,3:300,4:400,5:600? no}: {1:1000,2:200,3:300,4:400,5:500,6:600}.
The 6 rolled dice re-derive in-VM as die_p = LO32(H([bh(rh)+bh(rh+1)+seat*1000+rolln*10+p])) % 6 + 1
(p<diceLeft; H = the VM's BLAKE2s word hash, the sum wrapping at 2^256) — matching farkle.js rollDice — so no keep
can claim a die that wasn't rolled.

Table: 1 ta 2 t0 3 ts 4 tp 5 tn 6 tx 7 tz 8 tb 9 tw 10 tfr 11 ti.  Seat: 12 gg 13 ga 14 gdl 15 grh 16 grn
17 gfin 18 gsc 19 gts 20 ggs 23 gla.  Scratch field 30.  Index: slot0/field21 tables, slot1/22 seats.
Methods: open(t,g)[ante] · join(t,g)[ante] · roll(g) · hold(g,k1..k6,cont) · settle(t) · reclaim(g) · cancel(t).
reclaim(g) refunds ONE seat's ante once that seat has been idle 18000 blocks (gla+18000<cursor) and no seat
has won yet (tb==0); it consumes the seat id rather than freeing it, so a score can never be carried into a
new table. join() refuses a decided table (tb!=0) — that ante had no way home.
"""
from execnode import zkvmasm
from execnode.games import _lib

TA, T0, TS, TP, TN, TX, TZ, TB, TW, TFR, TI = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
GG, GA, GDL, GRH, GRN, GFIN, GSC, GTS, GGS = 12, 13, 14, 15, 16, 17, 18, 19, 20
GLA = 23                 # last-action cursor for THIS seat (open/join/roll/hold stamp it). reclaim() gates on
                         # seat IDLENESS, not table age: a table's t0 never moves, so a t0 gate let every seat
                         # at a long-running table walk out mid-game with its ante.
SC = 30
TLIST, GLIST = 21, 22
BASE = {1: 1000, 2: 200, 3: 300, 4: 400, 5: 500, 6: 600}
WIN = 4000


def roll_dice(rh_hash0, rh_hash1, seat, rolln, dice_left):
    """In-clear 6 dice (0 past dice_left) — matches the in-VM derivation + farkle.js."""
    seed = (rh_hash0 % _lib.vm_mod() + rh_hash1 % _lib.vm_mod() + seat * 1000 + rolln * 10) % _lib.vm_mod()
    return [((_lib.vm_hash([(seed + p) % _lib.vm_mod()]) & 0xFFFFFFFF) % 6 + 1) if p < dice_left else 0 for p in range(6)]


def score_counts(counts, straight):
    """Farkle score of per-face counts (counts[1..6]); `straight` forces 1500."""
    if straight:
        return 1500
    s = 0
    for f in range(1, 7):
        k = counts[f]
        if k >= 3:
            s += BASE[f] * (2 ** (k - 3))
        elif f == 1:
            s += k * 100
        elif f == 5:
            s += k * 50
    return s


# ------- asm generators -------
def _sc(i):
    return (SC << 32) | i


def _mult_asm(cnt_reg, out):
    """out = (k==3) + (k==4)*2 + (k==5)*4 + (k==6)*8 for k in cnt_reg (uses r4/r5)."""
    L = [f"movi {out} 0"]
    for (val, mul) in [(3, 1), (4, 2), (5, 4), (6, 8)]:
        L += [f"mov r5 {cnt_reg}", f"movi r4 {val}", "eq r5 r4"]
        if mul != 1:
            L += [f"movi r4 {mul}", "mul r5 r4"]
        L += [f"add {out} r5"]
    return L


def _face_score(cnt_reg, face, acc):
    """acc += BASE[face]*mult(cnt) + (single 1s/5s). cnt in cnt_reg; uses r4/r5/r6."""
    L = _mult_asm(cnt_reg, "r6")                       # r6 = 2^(k-3) multiplier (0 if k<3)
    L += [f"movi r4 {BASE[face]}", "mul r6 r4", f"add {acc} r6"]   # + BASE*mult
    if face in (1, 5):                                 # + singles (only when k<3)
        single = 100 if face == 1 else 50
        L += [f"mov r5 {cnt_reg}", "movi r4 3", "lt r5 r4",        # k<3
              f"mov r6 {cnt_reg}", "mul r6 r5", f"movi r4 {single}", "mul r6 r4", f"add {acc} r6"]
    return L


def _score_from_scratch(cnt_slots, straight_slot, out_slot):
    """Compute the farkle score of counts in scratch slots cnt_slots[1..6] into out_slot; straight_slot gates
    the 1500. Accumulates into r3 then folds the straight."""
    L = ["movi r3 0"]
    for f in range(1, 7):
        L += [f"movi r4 {_sc(cnt_slots[f])}", "sload r2 r4"]      # cnt -> r2
        L += _face_score("r2", f, "r3")
    # score = straight*1500 + (1-straight)*r3
    L += [f"movi r4 {_sc(straight_slot)}", "sload r5 r4",         # straight
          "mov r6 r5", "movi r4 1500", "mul r6 r4",               # straight*1500
          "movi r4 1", "sub r4 r5", "mul r3 r4", "add r3 r6",     # + (1-straight)*r3
          f"movi r4 {_sc(out_slot)}", "sstore r4 r3"]
    return L


# scratch map: e0..5=0..5, c1..6=6..11, k1..6=12..17, straightRoll=18, straightKeep=19, gm=20, ks=21,
# isF=22, ok=23, ksum=24, te=25, gtsN=26, nd=27, dep=28, ng=29
def _derive_dice():
    """Re-derive the 6 rolled dice into scratch e0..e5 (0 past gdl). seed = bh(grh)+bh(grh+1)+g*1000+grn*10.
    Assumes g in r0, and computes into scratch. Leaves gdl in scratch slot 35 for reuse."""
    L = [
        "slot r4 15 r0", "sload r5 r4", "bhash r3 r5", "movi r6 1", "add r5 r6", "bhash r6 r5", "add r3 r6",  # bh(rh)+bh(rh+1)
        "mov r5 r0", "movi r6 1000", "mul r5 r6", "add r3 r5",                       # + g*1000
        "slot r4 16 r0", "sload r5 r4", "movi r6 10", "mul r5 r6", "add r3 r5",      # + grn*10  -> seed in r3
        f"movi r4 {_sc(34)}", "sstore r4 r3",                                        # SC34 = seed
        "slot r4 14 r0", "sload r5 r4", f"movi r4 {_sc(35)}", "sstore r4 r5",        # SC35 = gdl
    ]
    for p in range(6):
        L += [f"movi r4 {_sc(34)}", "sload r3 r4", f"movi r5 {p}", "add r3 r5",       # seed+p
              "hash r3 <- r3", "lo32 r3", "movi r5 6", "divmod r3 r5", "movi r5 1", "add r7 r5",  # r7 = die (1..6)
              # gate: p < gdl ? die : 0
              f"movi r4 {_sc(35)}", "sload r5 r4", f"movi r6 {p}", "lt r6 r5",        # p < gdl
              "mul r7 r6",                                                            # die * (p<gdl)
              f"movi r4 {_sc(p)}", "sstore r4 r7"]                                    # SC[p] = die
    return L


def _count_faces():
    """c_f (scratch 6+f-1) = number of e0..e5 equal to f, for f in 1..6."""
    L = []
    for f in range(1, 7):
        L += ["movi r6 0"]
        for p in range(6):
            L += [f"movi r4 {_sc(p)}", "sload r5 r4", f"movi r4 {f}", "eq r5 r4", "add r6 r5"]
        L += [f"movi r4 {_sc(6 + f - 1)}", "sstore r4 r6"]
    return L


def _hold():
    # hold(g, packedKeep, cont): the 6 keep counts (each 0..6, 3 bits) are PACKED into one arg
    # (k1 | k2<<3 | ... | k6<<15) so all 8 registers aren't consumed by args (which made saving them
    # clobber a keep). Unpack into scratch SC12..17 via 6 divmods-by-8; cont -> SC33.
    L = [f"movi r4 {_sc(33)}", "sstore r4 r2",       # cont
         "mov r3 r1"]                                 # r3 = packed keep (working copy)
    for i in range(6):
        L += ["movi r5 8", "mov r6 r3", "divmod r6 r5",        # r6 = kp//8, r7 = kp%8 = keep[i]
              f"movi r4 {_sc(12 + i)}", "sstore r4 r7",         # SC[12+i] = keep count
              "mov r3 r6"]                                      # kp //= 8
    L += [
        "slot r4 12 r0", "sload r5 r4", "require r5",                                # gg!=0
        "ctx r6 caller", "slot r4 13 r0", "sload r5 r4", "eq r5 r6", "require r5",   # caller==ga
        "slot r4 17 r0", "sload r5 r4", "nez r5", "notb r5", "require r5",           # not gfin
        "slot r4 15 r0", "sload r5 r4", "nez r5", "require r5",                      # grh set
        "movi r6 1", "add r5 r6", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6",  # cursor>=grh+1
    ]
    L += _derive_dice()
    L += _count_faces()
    # straightRoll (SC18) = (all c1..c6==1) AND gdl==6
    L += ["movi r6 1"]
    for f in range(1, 7):
        L += [f"movi r4 {_sc(6 + f - 1)}", "sload r5 r4", "movi r7 1", "eq r5 r7", "mul r6 r5"]
    L += [f"movi r4 {_sc(35)}", "sload r5 r4", "movi r7 6", "eq r5 r7", "mul r6 r5",
          f"movi r4 {_sc(18)}", "sstore r4 r6"]
    # straightKeep (SC19) = (all k1..k6==1) AND gdl==6
    L += ["movi r6 1"]
    for f in range(1, 7):
        L += [f"movi r4 {_sc(12 + f - 1)}", "sload r5 r4", "movi r7 1", "eq r5 r7", "mul r6 r5"]
    L += [f"movi r4 {_sc(35)}", "sload r5 r4", "movi r7 6", "eq r5 r7", "mul r6 r5",
          f"movi r4 {_sc(19)}", "sstore r4 r6"]
    # gm = score of rolled counts (c slots 6..11) with straightRoll(18); ks = score of keep (12..17) w/ straightKeep(19)
    L += _score_from_scratch({f: 6 + f - 1 for f in range(1, 7)}, 18, 20)          # gm -> SC20
    L += _score_from_scratch({f: 12 + f - 1 for f in range(1, 7)}, 19, 21)         # ks -> SC21
    # isF = (gm==0)
    L += [f"movi r4 {_sc(20)}", "sload r5 r4", "nez r5", "notb r5", f"movi r4 {_sc(22)}", "sstore r4 r5"]
    # ksum (SC24) = sum k
    L += ["movi r6 0"]
    for f in range(1, 7):
        L += [f"movi r4 {_sc(12 + f - 1)}", "sload r5 r4", "add r6 r5"]
    L += [f"movi r4 {_sc(24)}", "sstore r4 r6"]
    # ok (SC23): faces 2,3,4,6 keep 0 or >=3 ; all k<=c ; ksum>=1 ; ks>0
    L += ["movi r6 1"]
    for f in (2, 3, 4, 6):
        # (k==0) OR (k>=3): k==0 -> nez notb ; k>=3 -> not(k<3)
        L += [f"movi r4 {_sc(12 + f - 1)}", "sload r5 r4", "mov r7 r5", "nez r7", "notb r7",   # k==0
              "mov r3 r5", "movi r4 3", "lt r3 r4", "notb r3",                                 # k>=3
              "add r7 r3", "nez r7",                                                           # (k==0)||(k>=3)
              "mul r6 r7"]
    for f in range(1, 7):
        L += [f"movi r4 {_sc(12 + f - 1)}", "sload r5 r4", f"movi r4 {_sc(6 + f - 1)}", "sload r7 r4",
              "mov r3 r7", "lt r3 r5", "notb r3", "mul r6 r3"]                                 # k<=c
    L += [f"movi r4 {_sc(24)}", "sload r5 r4", "nez r5", "mul r6 r5",                          # ksum>=1
          f"movi r4 {_sc(21)}", "sload r5 r4", "nez r5", "mul r6 r5",                          # ks>0
          f"movi r4 {_sc(23)}", "sstore r4 r6"]
    # require isF || ok
    L += [f"movi r4 {_sc(22)}", "sload r5 r4", f"movi r4 {_sc(23)}", "sload r6 r4", "add r5 r6", "require r5"]
    # te = isF || (cont==0)
    L += [f"movi r4 {_sc(33)}", "sload r5 r4", "nez r5", "notb r5",                            # cont==0
          f"movi r4 {_sc(22)}", "sload r6 r4", "add r5 r6", "nez r5", f"movi r4 {_sc(25)}", "sstore r4 r5"]
    # gtsN = gts + (!isF)*ks
    L += ["slot r4 19 r0", "sload r3 r4",                                                      # gts
          f"movi r4 {_sc(22)}", "sload r5 r4", "movi r6 1", "sub r6 r5",                        # !isF
          f"movi r4 {_sc(21)}", "sload r5 r4", "mul r5 r6", "add r3 r5",                        # + (!isF)*ks
          f"movi r4 {_sc(26)}", "sstore r4 r3"]
    # nd = gdl - (!isF)*ksum ; if nd==0 -> 6 (hot dice)
    L += [f"movi r4 {_sc(35)}", "sload r3 r4",
          f"movi r4 {_sc(22)}", "sload r5 r4", "movi r6 1", "sub r6 r5",
          f"movi r4 {_sc(24)}", "sload r5 r4", "mul r5 r6", "sub r3 r5",                        # nd
          "mov r5 r3", "nez r5", "notb r5", "movi r6 6", "mul r5 r6", "add r3 r5",              # + (nd==0)*6
          f"movi r4 {_sc(27)}", "sstore r4 r3"]
    L += ["slot r4 15 r0", "movi r5 0", "sstore r4 r5",                                        # grh = 0
          "slot r4 23 r0", "ctx r5 cursor", "sstore r4 r5"]     # gla: this seat just acted (reclaim gates on idleness)
    # dep = te*(!isF)*gtsN
    L += [f"movi r4 {_sc(25)}", "sload r3 r4",
          f"movi r4 {_sc(22)}", "sload r5 r4", "movi r6 1", "sub r6 r5", "mul r3 r6",           # te*(!isF)
          f"movi r4 {_sc(26)}", "sload r5 r4", "mul r3 r5", f"movi r4 {_sc(28)}", "sstore r4 r3"]  # *gtsN -> dep
    # ng = ggs + dep
    L += ["slot r4 20 r0", "sload r3 r4", f"movi r4 {_sc(28)}", "sload r5 r4", "add r3 r5",
          f"movi r4 {_sc(29)}", "sstore r4 r3"]
    # gts = (!te)*gtsN
    L += [f"movi r4 {_sc(25)}", "sload r5 r4", "movi r6 1", "sub r6 r5",
          f"movi r4 {_sc(26)}", "sload r5 r4", "mul r5 r6", "slot r4 19 r0", "sstore r4 r5"]
    # gdl = te*6 + (!te)*nd
    L += [f"movi r4 {_sc(25)}", "sload r5 r4", "mov r6 r5", "movi r7 6", "mul r6 r7",
          "movi r7 1", "sub r7 r5", f"movi r4 {_sc(27)}", "sload r3 r4", "mul r3 r7", "add r6 r3",
          "slot r4 14 r0", "sstore r4 r6"]
    # ggs = ng
    L += [f"movi r4 {_sc(29)}", "sload r5 r4", "slot r4 20 r0", "sstore r4 r5"]
    # fin = te AND (ng >= 4000)  (simplified: a seat finishes when it banks to the win threshold on a turn end)
    L += [f"movi r4 {_sc(25)}", "sload r5 r4",
          f"movi r4 {_sc(29)}", "sload r6 r4", "movi r7 4000", "lt r6 r7", "notb r6",           # ng>=4000
          "mul r5 r6",                                                                          # te && ng>=4000
          "slot r4 17 r0", "sload r7 r4", "add r7 r5", "nez r7", "slot r4 17 r0", "sstore r4 r7"]  # gfin |= fin
    # gsc = fin ? ng : gsc   (banked grand total for the board)
    L += [f"movi r4 {_sc(25)}", "sload r5 r4",
          f"movi r4 {_sc(29)}", "sload r6 r4", "movi r7 4000", "lt r6 r7", "notb r6", "mul r5 r6",  # fin (recompute)
          f"movi r4 {_sc(29)}", "sload r6 r4", "mul r6 r5",                                     # fin*ng
          "movi r7 1", "sub r7 r5", "slot r4 18 r0", "sload r3 r4", "mul r3 r7", "add r6 r3",   # + (1-fin)*gsc
          "slot r4 18 r0", "sstore r4 r6",
          # RUNNING MAX — writes the table winner tb (fixes the permanently-stranded pot: settle(t) requires
          # tb!=0 but NOTHING wrote it). Promote this seat to tb if its banked score gsc now strictly exceeds
          # the table best tw. gsc is only set on a finishing turn, so only finished seats can win; the strict
          # compare keeps the first winner on a tie. Conditional-select via the compare bit (the sub wraps only
          # when better==0, and is then masked to 0), so no branch.
          "slot r4 12 r0", "sload r1 r4",                                                       # r1 = table (seat.gg)
          "slot r4 18 r0", "sload r2 r4",                                                       # r2 = gsc
          "slot r4 9 r1", "sload r3 r4",                                                        # r3 = tw (best so far)
          "mov r5 r3", "lt r5 r2",                                                              # r5 = (tw < gsc) = better
          "mov r6 r2", "sub r6 r3", "mul r6 r5", "add r3 r6", "slot r4 9 r1", "sstore r4 r3",   # tw = better ? gsc : tw
          "slot r4 8 r1", "sload r6 r4", "mov r7 r0", "sub r7 r6", "mul r7 r5", "add r6 r7",    # tb = better ? seat : tb
          "slot r4 8 r1", "sstore r4 r6",
          "ret r0"]
    return L


SRC = {
    "open": """
        ctx r2 value
        movi r4 0
        lt r4 r2
        require r4
        movi r4 0
        lt r4 r0
        require r4
        movi r4 0
        lt r4 r1
        require r4
        movi r4 4294967296
        mov r5 r0
        lt r5 r4
        require r5
        mov r5 r1
        lt r5 r4
        require r5
        slot r4 1 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 12 r1
        sload r5 r4
        nez r5
        notb r5
        require r5
        ctx r6 caller
        slot r4 1 r0
        sstore r4 r6
        slot r4 2 r0
        ctx r5 cursor
        sstore r4 r5
        slot r4 3 r0
        sstore r4 r2
        slot r4 4 r0
        sstore r4 r2
        slot r4 5 r0
        movi r5 1
        sstore r4 r5
        slot r4 12 r1
        sstore r4 r0
        slot r4 13 r1
        sstore r4 r6
        slot r4 14 r1
        movi r5 6
        sstore r4 r5
        slot r4 23 r1
        ctx r5 cursor
        sstore r4 r5
        movi r4 0
        sload r5 r4
        slot r6 21 r5
        sstore r6 r0
        movi r3 1
        add r5 r3
        sstore r4 r5
        movi r4 1
        sload r5 r4
        slot r6 22 r5
        sstore r6 r1
        movi r3 1
        add r5 r3
        sstore r4 r5
        ret r0
    """,
    "join": """
        ctx r2 value
        movi r4 0
        lt r4 r2
        require r4
        movi r4 0
        lt r4 r1
        require r4
        slot r4 12 r1
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 1 r0
        sload r5 r4
        nez r5
        require r5
        slot r4 7 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 8 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 3 r0
        sload r5 r4
        eq r5 r2
        require r5
        slot r4 4 r0
        sload r5 r4
        add r5 r2
        sstore r4 r5
        slot r4 5 r0
        sload r5 r4
        movi r6 1
        add r5 r6
        sstore r4 r5
        ctx r6 caller
        slot r4 12 r1
        sstore r4 r0
        slot r4 13 r1
        sstore r4 r6
        slot r4 14 r1
        movi r5 6
        sstore r4 r5
        slot r4 23 r1
        ctx r5 cursor
        sstore r4 r5
        movi r4 1
        sload r5 r4
        slot r6 22 r5
        sstore r6 r1
        movi r3 1
        add r5 r3
        sstore r4 r5
        ret r0
    """,
    "roll": """
        slot r4 12 r0
        sload r5 r4
        require r5
        ctx r6 caller
        slot r4 13 r0
        sload r5 r4
        eq r5 r6
        require r5
        slot r4 17 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 15 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 14 r0
        sload r5 r4
        nez r5
        require r5
        slot r4 15 r0
        ctx r5 cursor
        movi r6 2
        add r5 r6
        sstore r4 r5
        slot r4 16 r0
        sload r5 r4
        movi r6 1
        add r5 r6
        sstore r4 r5
        slot r4 23 r0
        ctx r5 cursor
        sstore r4 r5
        ret r0
    """,
    "hold": None,
    # settle(t): once the table's round is over, pay the best seat (tb) the pot.
    #
    # `mov r3 r5` BEFORE the nez, and index the seat off r3. NEZ writes its 0/1 result into its own operand
    # (execnode/zkvm.py), so `sload r5 <- tb; nez r5` left r5 == 1 and `slot r4 13 r5` then read GA[1] — every
    # table's pot was paid to whoever owned global seat id 1, not to the winner. (Reproduced: a 2,000,000 pot
    # went entirely to a stranger holding seat 1.) No test covered settle, so it shipped. GG[tb] == t is
    # required too: without it a seat that won at ANOTHER table could be named tb here and drain this pot.
    "settle": """
        slot r4 1 r0
        sload r5 r4
        require r5
        slot r4 7 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 8 r0
        sload r5 r4
        mov r3 r5
        nez r5
        require r5
        slot r4 12 r3
        sload r6 r4
        eq r6 r0
        require r6
        slot r4 13 r3
        sload r6 r4
        slot r4 4 r0
        sload r3 r4
        pay r6 r3
        slot r4 7 r0
        movi r5 1
        sstore r4 r5
        slot r4 4 r0
        movi r5 0
        sstore r4 r5
        ret r0
    """,
    # reclaim(g): rescue ONE SEAT's ante from an abandoned table. Two ways a table strands its pot forever:
    # (1) the active seat rolled and can never hold — bhash(grh) reverts once grh leaves state's ~20000-height
    # ring; (2) players simply stop before anyone banks to 4000. Either way tb stays 0, so settle(t) reverts
    # (it requires tb!=0) AND cancel(t) reverts (it requires the solo state tn==1) — the docstring promised
    # timeout/reclaim but neither existed. Refunds this seat's ante (ts), bhash-free and permissionless.
    #
    # GATED ON THE SEAT'S OWN IDLENESS (gla, refreshed by open/join/roll/hold), NOT the table's age. Gating on
    # t0 meant every seat at a table older than 18000 blocks could walk out mid-game with its ante — on a long
    # async table the wager simply stopped being at risk, and a third party could dissolve a game someone was
    # about to win. Idleness is the honest condition: only a seat that has not acted for 18000 blocks is
    # abandoned. tb==0 keeps it from ever racing a genuine winner (settle then pays the remaining pot; funds
    # are conserved because tp is decremented on every payout).
    #
    # THE SEAT ID IS NOT RECYCLED. An earlier cut cleared gg, which returned the id to the free pool with its
    # SCORE INTACT (open/join only write gg/ga/gdl) — so you could prime a seat to 3900 on a throwaway
    # 1-raw table, reclaim it, then rejoin a real table and bank the pot on your first turn. Every other game
    # here consumes its id permanently (gd/sd stay set); this now does the same, marking gfin and zeroing the
    # score fields, so a voided seat can neither be re-joined nor reclaimed twice.
    "reclaim": """
        slot r4 12 r0
        sload r1 r4
        require r1
        slot r4 17 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 7 r1
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 8 r1
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 23 r0
        sload r5 r4
        movi r6 18000
        add r5 r6
        ctx r6 cursor
        lt r5 r6
        require r5
        slot r4 3 r1
        sload r3 r4
        slot r4 13 r0
        sload r6 r4
        pay r6 r3
        slot r4 4 r1
        sload r5 r4
        sub r5 r3
        sstore r4 r5
        slot r4 17 r0
        movi r5 1
        sstore r4 r5
        slot r4 20 r0
        movi r5 0
        sstore r4 r5
        slot r4 19 r0
        movi r5 0
        sstore r4 r5
        slot r4 18 r0
        movi r5 0
        sstore r4 r5
        ret r0
    """,
    "cancel": """
        ctx r1 caller
        slot r4 1 r0
        sload r5 r4
        eq r5 r1
        require r5
        slot r4 5 r0
        sload r5 r4
        movi r6 1
        eq r5 r6
        require r5
        slot r4 7 r0
        sload r5 r4
        nez r5
        notb r5
        require r5
        slot r4 4 r0
        sload r5 r4
        pay r1 r5
        slot r4 7 r0
        movi r5 1
        sstore r4 r5
        slot r4 4 r0
        movi r5 0
        sstore r4 r5
        ret r0
    """,
}

ABI = {
    "open": {"args": ["tableId", "seatId"], "value": True},
    "join": {"args": ["tableId", "seatId"], "value": True},
    "roll": {"args": ["seatId"]},
    "hold": {"args": ["seatId", "packedKeep", "cont"]},   # packedKeep = k1 | k2<<3 | … | k6<<15
    "settle": {"args": ["tableId"]},
    "reclaim": {"args": ["seatId"]},
    "cancel": {"args": ["tableId"]},
    "_view": {
        "maps": {"ta": {"field": TA, "index": "tables"}, "ts": {"field": TS, "index": "tables"},
                 "tp": {"field": TP, "index": "tables"}, "tn": {"field": TN, "index": "tables"},
                 "tx": {"field": TX, "index": "tables"}, "tz": {"field": TZ, "index": "tables"},
                 "tb": {"field": TB, "index": "tables"}, "tw": {"field": TW, "index": "tables"},
                 "gg": {"field": GG, "index": "seats"}, "ga": {"field": GA, "index": "seats"},
                 "gdl": {"field": GDL, "index": "seats"}, "grh": {"field": GRH, "index": "seats"},
                 # INVARIANT: grn stays in the view. Every roll is seeded with the seat's roll count (rollDice in
                 # static/farkle.js); without it the page re-derived every roll after the first with grn = 0, showed
                 # dice the contract never rolled, and an honest keep was refused (2026-12-20).
                 "grn": {"field": GRN, "index": "seats"},
                 "gfin": {"field": GFIN, "index": "seats"}, "gsc": {"field": GSC, "index": "seats"},
                 "gts": {"field": GTS, "index": "seats"}, "ggs": {"field": GGS, "index": "seats"},
                 "gla": {"field": GLA, "index": "seats"}},
        "indexes": {"tables": {"cnt": 0, "list": TLIST}, "seats": {"cnt": 1, "list": GLIST}},
        "addr": ["ta", "ga"],
    },
}


def build():
    src = dict(SRC)
    src["hold"] = "\n".join(_hold())
    # C2 (security review 2026-09-23): every id-taking method refuses an id >= 2^32 before touching a slot;
    # see _lib.id_guard. The ABI, the field layout and every honest call are unchanged.
    ID_GUARDS = {**{m: ["r0"] for m in ("roll", "hold", "settle", "reclaim", "cancel")}, "join": ["r0", "r1"]}
    return zkvmasm.assemble_contract(_lib.value_free(_lib.guard_ids(src, ID_GUARDS), ABI))  # #249: NADO sent to a method that takes none is refunded


# ---- the gen-29 carry (tools/carry.py, doc/stwo/g5-carry.md) ----------------------------------------------------------
CARRY_PIN_FLOOR = _lib.CARRY_PIN_FLOOR


def _carry_view(storage):
    slots = (storage or {}).get("slots") or {}
    return slots, (lambda f, k: int(slots.get(str((f << 32) + k), 0)))


def carry_in_flight(storage):
    """Why this contract cannot cross a reroll yet ([] = it can): an open table (ta set, tz not) that still holds an
    ante (tp != 0) or a seat still playing (gfin == 0). Its antes ride rolls pinned to old-chain block hashes, and
    reclaim's idleness gate is an old-chain height. Resolved on the old chain: settle(t) once a seat has banked 4000
    (permissionless), the host's cancel(t) at a solo table, or reclaim(g) of each seat idle 18000 blocks
    (permissionless) — a table every seat has reclaimed holds tp == 0 and is at rest (a later join plays it on the new
    chain from scratch). Reached through the contract's own indexes only (tables: slot 0 / TLIST, seats: slot 1 /
    GLIST)."""
    slots, g = _carry_view(storage)
    live = {}
    for s in _lib.carry_ids(slots, 1, GLIST):
        if g(GG, s) and not g(GFIN, s):
            live.setdefault(g(GG, s), []).append(s)
    out = []
    for t in _lib.carry_ids(slots, 0, TLIST):
        if not g(TA, t) or g(TZ, t) or not (g(TP, t) or live.get(t)):
            continue
        if g(TB, t):
            out.append(f"table {t} has a winner - settle({t}) (permissionless)")
        elif g(TN, t) == 1:
            out.append(f"table {t} is a solo table in play - cancel({t}) (host), or reclaim(seat) once idle 18000 blocks")
        else:
            out.append(f"table {t} is in play - bank to {WIN} and settle({t}), or reclaim(seat) for each seat idle "
                       "18000 blocks (permissionless)")
    return out


def carry_rebase(storage, tip):
    """This contract's storage on a new chain whose block 0 stands where the old chain's `tip` stood. Once
    carry_in_flight is [], the one height a method still reads is a seat's pending roll grh: roll() never checks the
    table, so a seat at a SETTLED or cancelled table keeps rolling for nothing (hold() then reads bhash(grh)). Such a
    pin is re-pinned to a new-chain block >= CARRY_PIN_FLOOR — unknown when the carry is built. That can re-roll an
    outcome the owner saw, deliberately: nothing rides on it (the table's pot is paid out), and blocking on it instead
    would let anyone hold the carry hostage with one free roll that only they can hold().
    Not moved: gla (reclaim's idleness clock) — reclaim refuses every seat at rest (gfin set, or the table closed) —
    and t0, which no method reads.
    INVARIANT: every value written is an INT (exec_root.kv_projection commits only int-valued slots; a string made the
    carried genesis root unprovable, review 2026-10-11), and only (field, seat) slots reached through the seat index
    are touched."""
    tip = int(tip)
    blocked = carry_in_flight(storage)
    if blocked:
        # carry_contract never rebases a blocked contract; refusing here keeps a direct caller from re-rolling them
        raise ValueError("farkle carry_rebase: resolve these on the old chain first: " + "; ".join(blocked))
    slots = {str(k): v for k, v in ((storage or {}).get("slots") or {}).items()}
    for s in _lib.carry_ids(slots, 1, GLIST):
        key = str((GRH << 32) + s)
        if int(slots.get(key, 0)):
            slots[key] = int(max(CARRY_PIN_FLOOR, int(slots[key]) - tip))
    out = dict(storage or {})
    out["slots"] = slots
    return out

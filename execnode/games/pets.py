"""
Pets — zkVM port (doc/exec-instructions.md). Tamagotchi NFTs on the execution layer: every pet is a
non-fungible on-chain asset whose ANIMAL, RARITY TIER and 10 BASE STATS are decided by chain randomness the
moment it hatches; it eats real NADO to stay alive, trains with an ever-diminishing success chance, trades
on a built-in marketplace (list/buy + escrowed offers), and fights consent-based turn-battles where the
winner's owner CLAIMS the loser. Fees (mint/food/train) are BURNED — accumulated on the contract's own
balance with no code path that can ever pay them out, publicly tallied in slot 1.

NO CHANCE DECIDES ANYTHING OF VALUE (issue #249, 2026-12-21). Every outcome below is a fixed function of public
data, so a player can see it BEFORE paying or accepting: an egg is a purchase of a known animal, training is a
progress meter, a battle's result is on the page before the defender accepts, and the next gear find and reroll
are visible in advance. Gambling law in most jurisdictions turns on chance deciding a result that money rides on;
here nothing hidden is drawn. (H = the VM's BLAKE2s word hash; the browser mirrors every formula in
static/pets-genes.js.)
    gene    = H(pid)                                          (eggs minted before #249: same rule at hatch)
    roll(x) = LO32(H(x))                                      (the 32-bit window every derived roll uses)
    tier sp = 1 + Σ(roll(gene+555) % 100000 >= T)  T ∈ {78000,95000,98900,99750,99960}
    price   = EGG_PRICE[sp]  — mint(pid) charges the price of the tier the egg WILL hatch into
    species si = TIER_BASE[sp] + roll(gene+777) % TIER_COUNT[sp]
    stat_i  = roll(gene+1000+i) % 60 + 1 + (sp-1)*6           i = 0..9, locked at hatch
    train   = progress[pid,i] += TRAIN_STEP·K // (K+cur), K = 10+30·sp; the stat gains +1 each time progress
              reaches TRAIN_STEP (the same average rate the old K/(K+cur) chance gave, with no draw)
    battle  = the turn-based v2 duel (see _resolve_battle) over q = H(bid) + bid·8 (wm == 2, every battle
              issued since #249: public the moment it is issued, so both sides see the result and the loser's
              fate before any stake is accepted). wm == 1 battles issued before keep their committed secrets,
              wm == 0 the block-hash pair. Every stat fights: str damage · agi dodge · vit HP · int accuracy ·
              wis mitigation · cha intimidation · loy regen · luck crit · spd turn-share · app bulk+bite.
              Winner = higher remaining HP FRACTION (tie -> defender); the loser dies iff roll(q+999999) % 100 < 10.
    find    = roll(n·2^32 + bid), n = the building's count of resolved finds (BDN) — see _item_drop
    reroll  = affixes salted n·2^32 + itemId, n = the item's count of rerolls (IRN) — see REROLL

Pet fields (key = pid < 2^32): 1(slot: global burn tally) · 2 ow 3 bh 4 gn 5 gl 6 gh (gene + its lo/hi
  32-bit halves — JS floats can't hold a 256-bit word) 7 sp 8 si 9 ap 10 pw 11 fu 12 tf 13 ex 14 nm
  15 th 16 ti 17 tr 18 mp 19 wins 20 loss. Trained bonus per stat: field 30+i (i 0..9) keyed pid.
Offers (key = offerId): 40 ob 41 op 42 ov 43 os. Battles (key = bid): 50 wa 51 wb 52 ws 53 wp 54 wh
  55 wn 56 ww 57 wd 44 wx1 45 wx2 46 wr1 47 wr2 48 wm 49 wrd 58 wc1 59 wc2 (commit-reveal)
  65 wo (the challenger's account) 66 wk (the building a pet works at). Indexes: pets (cnt slot 0, list field 60) · offers (cnt slot 2, list field 61) ·
  battles (cnt slot 3, list field 62). Battle scratch: 950+i keyed bid (scrubbed on success; a failed
  call reverts to a no-op).
Methods: mint(pid)[EGG_PRICE[tier]] · hatch(pid) · rebirth(pid)[0.1 NADO] · feed(pid)[meal] · transfer(pid,to) ·
  name(pid,name) · list(pid,price) · unlist(pid) · buy(pid)[price] · offer(oid,pid)[bid] ·
  accept_offer(oid) · cancel_offer(oid) · train(pid,stat)[0.5 NADO] · train_resolve(pid) ·
  challenge(bid,myPet,theirPet,commit)[stake] · accept(bid,commit)[stake] · reveal_battle(bid,secret) ·
  resolve_battle(bid) · cancel_battle(bid) · refund_battle(bid).
"""
from execnode import zkvmasm
from execnode.games import _lib

# economic + game constants (mirrored by static/pets-genes.js and the reference functions below)
MINT_FEE = 10**10
TRAIN_FEE = 5 * 10**9
HATCH_DELAY = 2
START_BELLY = 432000
BELLY_CAP = 432000
FEED_DIV = 1400
STALE = 18000
EXHAUST = 3600
DIE_PCT = 10
CAP_BATTLE = 12
HP_OFF = 1024                 # HP values ride shifted by +1024 so a one-hit overshoot below zero stays
                              # field-positive (max damage < 1024) — branchless signed math in a prime field
TIER_CUM = [78000, 95000, 98900, 99750, 99960]                                     # tier odds (fixed forever)
TIER_BASE = {1: 1, 2: 205, 3: 571, 4: 840, 5: 965, 6: 1002}                        # first si of each tier band
TIER_COUNT = {1: 204, 2: 366, 3: 269, 4: 125, 5: 37, 6: 7}                         # species per tier (sum 1008)
STAT_TIER_BONUS = 6
# EGG_PRICE (#249): an egg's tier is public before it is bought (gene = H(pid)), so the egg is priced by what it is.
# Each price is ~0.78/P(tier) NADO — the NADO the old 1-NADO draw spent on average per pet of that tier — so a rare
# animal costs what it cost before, paid knowingly instead of drawn.
EGG_PRICE = {1: 10**10, 2: 5 * 10**10, 3: 20 * 10**10, 4: 100 * 10**10, 5: 400 * 10**10, 6: 2000 * 10**10}
TRAIN_STEP = 10000            # training progress that makes one stat point (#249: a meter, not a roll)
TP_BASE = 120                 # 120..129: training progress per stat index, keyed pid (parallel to TB_BASE)

BURN_SLOT = 1
OW, BH, GN, GL, GH, SP, SI, AP, PW, FU, TF, EX, NM = 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14
TH, TI, TR, MP, WINS, LOSS = 15, 16, 17, 18, 19, 20
TB_BASE = 30
OB, OP_, OV, OS = 40, 41, 42, 43
WA, WB, WS, WP, WH, WN, WW, WD = 50, 51, 52, 53, 54, 55, 56, 57
# Commit-reveal battles (Release B, game fairness). A battle stored with wm == 1 settles from the two owners'
# secrets; wm == 0 (every battle issued before the upgrade) keeps the block-hash rule. Fields keyed by bid:
#   44 wx1 / 45 wx2 — the revealed secrets · 46 wr1 / 47 wr2 — revealed flags (a secret may be 0)
#   48 wm — mode (1 = commit-reveal) · 49 wrd — reveal deadline (accept cursor + REVEAL_WINDOW)
#   58 wc1 / 59 wc2 — the challenger's / accepter's commitment HASH(secret)
WX1, WX2, WR1, WR2, WM, WRD = 44, 45, 46, 47, 48, 49
# INVARIANT (2026-12-30): GC counts the gear ever taken OFF a pet, OGC is that count + 1 as the bidder saw it. A sale goes
# through only at the count the buyer named: worn gear goes with the pet, so a seller who strips it first sells nothing.
GC, OGC = 67, 68
WC1, WC2 = 58, 59
WO = 65                        # the account that issued the challenge and paid its stake (0 = issued before 2026-12-25)
WK = 66                       # the building a pet works at (2026-12-27; 0 = staffed before that, see _one_job; IDLE = none)
IDLE = 1 << 32                # no building can have this id (ids are < 2^32)
REVEAL_WINDOW = 1200          # blocks after acceptance in which BOTH sides reveal (~2 h at 6 s); a side that
                              # misses it forfeits, and when neither reveals the battle is void (stakes back)
REBIRTH_FEE = 10**9           # 0.1 NADO per rebirth, burned into the slot-1 tally like every other pets fee
PLIST, OLIST, WLIST = 60, 61, 62
# THE GENE'S ROLLS ARE STATE (gen 29; doc/stwo/g5-carry.md). Every trait of a pet is a roll of its gene, roll32(gn + c):
# tier 555, species 777, base stats 1000+i, and the browser's coat 7000 and shiny 9000. The gen-28 field VM recomputed
# them from the gene on every read — through the VM hash, which a generation may change, so a carried pet would have
# silently become another pet (new stats, new species, new look, new building yield). hatch writes each roll into the
# ROLL TABLE, field RT_BASE + j keyed pid for c = ROLL_OFFSETS[j], and every method reads the table instead of
# re-hashing the gene; the gen-29 carry filled the table of every carried pet with its gen-28 rolls. INVARIANT: no
# method hashes GN + c for a c in ROLL_OFFSETS — a new trait roll is added here.
ROLL_OFFSETS = (555, 777) + tuple(1000 + i for i in range(10)) + (7000, 9000)
RT_BASE = 100                 # 100..113


def _rt(c):
    """the roll-table field holding roll32(gn + c)"""
    return RT_BASE + ROLL_OFFSETS.index(c)
OCNT_SLOT, WCNT_SLOT = 2, 3
SC = 950
COMBINE_SALT = 888888         # fixed salt for combine()'s random stat pick (distinct from the 555/777/1000 rolls)
DEBUG_PROBE = False           # test-only: resolve_battle persists its combat scratch to field 990 slots
_2_32 = 1 << 32


# ---- python reference (the single source of truth; pets-genes.js and the E2E mirror THESE) ----------
def roll32(x):
    return _lib.vm_hash([x % _lib.vm_mod()]) & 0xFFFFFFFF


def ref_gene(bh0, bh1, pid):
    return _lib.vm_hash([(bh0 % _lib.vm_mod() + bh1 % _lib.vm_mod() + pid) % _lib.vm_mod()])


def ref_gene_open(pid):
    """#249: the gene of every egg hatched from now on — H(pid), known the moment the egg id is picked."""
    return _lib.vm_hash([pid % _lib.vm_mod()])


def ref_egg_price(pid):
    """What mint(pid) charges: the price of the tier the egg will hatch into."""
    return EGG_PRICE[ref_tier(ref_gene_open(pid))]


def ref_train_step(cur, sp):
    """Progress one training session adds to a stat at effective value `cur` (TRAIN_STEP = one point)."""
    k = 10 + 30 * sp
    return TRAIN_STEP * k // (k + cur)


def ref_tier(gene):
    rt = roll32(gene + 555) % 100000
    return 1 + sum(1 for t in TIER_CUM if rt >= t)


def ref_si(gene, sp):
    return TIER_BASE[sp] + roll32(gene + 777) % TIER_COUNT[sp]


def ref_stat(gene, sp, i):
    return roll32(gene + 1000 + i) % 60 + 1 + (sp - 1) * STAT_TIER_BONUS


def ref_power(gene, sp):
    return sum(ref_stat(gene, sp, i) for i in range(10))


def ref_train_roll(bh0, bh1, pid, i):
    return roll32((bh0 % _lib.vm_mod() + bh1 % _lib.vm_mod() + pid * 16 + i) % _lib.vm_mod()) % 100


def ref_train_ok(roll, cur, sp):
    k = 10 + 30 * sp
    return roll * (k + cur) < 100 * k


def ref_battle_turns(bh0, bh1, bid, eff_a, eff_b):
    """The 12-turn duel, byte-matching the contract. eff = the 10 EFFECTIVE stats (base + trained bonus).
    Returns (a_wins, dies, h0, h1, log)."""
    q = (bh0 % _lib.vm_mod() + bh1 % _lib.vm_mod() + bid * 8) % _lib.vm_mod()
    ha = 20 + eff_a[2] * 3 + eff_a[9]
    hb = 20 + eff_b[2] * 3 + eff_b[9]
    h0, h1 = ha, hb
    span = eff_a[8] + eff_b[8] + 120
    log = []
    for t in range(CAP_BATTLE):
        alive = 1 if (h0 > 0 and h1 > 0) else 0
        cur = 0 if roll32(q + t + 8192) % span < eff_a[8] + 60 else 1
        A, B = (eff_a, eff_b) if cur == 0 else (eff_b, eff_a)
        acc = 15 + 2 * A[3]
        hit = 1 if roll32(q + t) % 100 * (acc + B[1]) < 100 * acc else 0
        dmg = (50 + A[0] + A[9] // 4) * (60 + roll32(q + t + 4096) % 61) // 100 + 1
        crit = 1 if roll32(q + t + 12288) % 100 < A[7] else 0
        dmg = dmg + crit * dmg
        dmg = dmg * 90 // (90 + B[4])
        dmg = max(1, dmg - B[5] // 2)
        dmg = min(HP_OFF, dmg)        # cap at the +HP_OFF shift so a lethal hit can't underflow the shifted HP
        dmg = dmg * hit * alive
        if cur == 0:
            h1 -= dmg
        else:
            h0 -= dmg
        h0 = min(ha, h0 + alive * (eff_a[6] // 4))
        h1 = min(hb, h1 + alive * (eff_b[6] // 4))
        log.append({"t": t, "atk": cur, "hit": hit and alive, "crit": crit and hit and alive,
                    "dmg": dmg, "h0": h0, "h1": h1})
    a_wins = max(h0, 0) * hb > max(h1, 0) * ha
    dies = roll32(q + 999999) % 100 < DIE_PCT
    return a_wins, dies, h0, h1, log


def ref_battle_seed(s1, s2, bid):
    """The commit-reveal battle seed HASH(s1 + s2 + bid). It takes the place of the block-hash pair:
    ref_battle_turns(ref_battle_seed(s1, s2, bid), 0, bid, ...) is the duel of a wm == 1 battle.
    INVARIANT: neither owner can steer it alone, because each secret is committed (HASH(secret)) before the
    other side's commitment exists on chain, and a withheld reveal forfeits rather than voids."""
    return _lib.vm_hash([(s1 % _lib.vm_mod() + s2 % _lib.vm_mod() + bid) % _lib.vm_mod()])


def ref_find_roll_open(n, bid):
    """#249: the find roll of a building's (n+1)-th resolved find: LO32(H(n * 2^32 + bid)), n = BDN before it."""
    return roll32(n * _2_32 + bid)


def ref_reroll_salt(n, iid):
    """#249: the affix salt of an item's (n+1)-th reroll: n * 2^32 + iid, n = IRN before it."""
    return n * _2_32 + iid


def ref_battle_open(bid, eff_a, eff_b):
    """#249: the duel of an open (wm == 2) battle — public the moment it is issued:
    ref_battle_turns(H(bid), 0, bid, ...) (cr_both with both secrets 0)."""
    return ref_battle_turns(ref_battle_seed(0, 0, bid), 0, bid, eff_a, eff_b)


def ref_battle_expect(a_wins, dies):
    """What an accepter passes for an open battle: the result it previewed, 1 + a_wins + 2*dies (never 0)."""
    return 1 + int(bool(a_wins)) + 2 * int(bool(dies))


def ref_affixes(salt, rarity):
    """The three packed affixes _roll_affixes writes for (salt, rarity): stat * AFFIX_MUL + points."""
    out = []
    for k in range(3):
        r = roll32((salt + 5000 + k) % _lib.vm_mod())
        out.append((r % 10) * AFFIX_MUL + r % (AFFIX_CAP * rarity) + 1)
    return out


# ---- asm helpers -------------------------------------------------------------------------------------
def _sl(field, key="r0"):
    return [f"slot r4 {field} {key}"]


def _sc(i):
    return (SC << 32) | i


def _roll32(src_reg, out):
    """out = LO32(H(src_reg)) — the shared 32-bit roll window. Clobbers r4."""
    return [f"hash {out} <- {src_reg}", f"lo32 {out}"]


def _gene_roll(c, out, pid_reg="r0"):
    """out = roll32(gn + c) during hatch, read back from the roll table hatch has just written. Clobbers r4."""
    return [f"slot r4 {_rt(c)} {pid_reg}", f"sload {out} r4"]


def _alive_pid(pid_reg):
    """require pet alive: cursor <= fu[pid]. Clobbers r4/r5/r6."""
    return [f"slot r4 {FU} {pid_reg}", "sload r5 r4", "ctx r6 cursor",
            "lt r5 r6", "notb r5", "require r5"]


def _egg_tier(gene_reg, out):
    """out = the tier of `gene_reg`: 1 + Σ(roll(gene+555) % 100000 >= T). Clobbers r4, r5, r6, r7."""
    L = ["mov r5 " + gene_reg, "movi r6 555", "add r5 r6"] + _roll32("r5", "r5")
    L += ["movi r6 100000", "divmodw r5 r6", "mov r5 r7", f"movi {out} 1"]
    for t in TIER_CUM:
        L += ["mov r6 r5", f"movi r4 {t}", "lt r6 r4", "notb r6", f"add {out} r6"]
    return L


# mint(pid)[EGG_PRICE[tier]] (#249): the egg's gene is H(pid), so its tier — and its animal and stats — are public
# before the call; the price is the price of that tier. INVARIANT: the egg is a purchase of a known pet, never a
# draw, because hatch derives the gene from pid alone (no block hash, no beacon) and mint charges the tier's price.
MINT = "\n".join(
    ["hash r3 <- r0"] + _egg_tier("r3", "r2")                                      # r2 = tier
    + ["movi r1 0"]
    + [op for t, price in sorted(EGG_PRICE.items()) for op in
       ["mov r5 r2", f"movi r6 {t}", "eq r5 r6", f"movi r6 {price}", "mul r5 r6", "add r1 r5"]]   # r1 = price
    + ["ctx r3 value", "eq r3 r1", "require r3",
     "movi r2 0", "lt r2 r0", "require r2",
     f"movi r2 {_2_32}", "mov r5 r0", "lt r5 r2", "require r5"]
    + _sl(OW) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
    # INVARIANT: an id is adopted ONCE. A released or merged pet has no owner but keeps its gene, training and gear, and a
    # second egg under its id could never hatch.
    + _sl(BH) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
    + _sl(GN) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
    # burn tally += fee (the NADO stays on the contract with no spend path — burned, publicly tallied)
    + [f"movi r4 {BURN_SLOT}", "sload r5 r4", "add r5 r1", "sstore r4 r5"]          # the tier's price
    + ["ctx r5 caller"] + _sl(OW) + ["sstore r4 r5"]
    + _sl(BH) + ["ctx r5 cursor", f"movi r6 {HATCH_DELAY}", "add r5 r6", "sstore r4 r5"]
    + _sl(FU) + ["ctx r5 cursor", f"movi r6 {HATCH_DELAY + START_BELLY}", "add r5 r6", "sstore r4 r5"]
    + _sl(TF) + [f"movi r5 {MINT_FEE}", "sstore r4 r5"]
    + ["movi r4 0", "sload r5 r4", f"slot r6 {PLIST} r5", "sstore r6 r0",
       "movi r3 1", "add r5 r3", "sstore r4 r5", "ret r0"])


def _hatch():
    L = _sl(OW) + ["sload r5 r4", "require r5"]                                  # exists
    L += _sl(GN) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]            # not hatched
    L += _sl(BH) + ["sload r5 r4", "movi r6 1", "add r5 r6",
                    "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]        # incubated (HATCH_DELAY)
    L += _alive_pid("r0")
    # gene = H(pid) (#249). It was H(bh0 + bh1 + pid), a draw from block hashes nobody knew when paying.
    # INVARIANT: no block hash or beacon reaches the gene — the egg the buyer saw priced is the pet that hatches.
    L += ["hash r3 <- r0"]
    L += _sl(GN) + ["sstore r4 r3"]
    # gl/gh: exact 32-bit halves for the browser (JS floats can't carry a 256-bit word)
    L += ["mov r5 r3", "lo32 r5"] + _sl(GL) + ["sstore r4 r5"]
    # the 256-bit word has no inverse of 2^32 (it is not odd): gh = the gene's NEXT 32 bits by a full-width divide, kept
    # 32-bit so the browser can still carry it; the whole gene is in GN for clients reading 256-bit values
    L += ["mov r6 r3", "movi r4 4294967296", "divmod r6 r4", "lo32 r6"] + _sl(GH) + ["sstore r4 r6"]
    # the roll table (RT_BASE): every trait roll of the gene, written once — the traits below read it back
    for c in ROLL_OFFSETS:
        L += ["mov r5 r3", f"movi r6 {c}", "add r5 r6"] + _roll32("r5", "r5") + _sl(_rt(c)) + ["sstore r4 r5"]
    # tier: rt = roll32(gn+555) % 100000 ; sp = 1 + Σ(rt >= T)
    L += _gene_roll(555, "r5")
    L += ["movi r6 100000", "divmodw r5 r6", "mov r5 r7"]                        # rt
    L += ["movi r2 1"]
    for t in TIER_CUM:
        L += ["mov r6 r5", f"movi r4 {t}", "lt r6 r4", "notb r6", "add r2 r6"]
    L += _sl(SP) + ["sstore r4 r2"]
    # species band (values-driven, so ANY TIER_COUNT works — the counts need not decrease monotonically):
    #   count = Σ_{t=1..6} (sp==t)·COUNT[t]  ;  base = 1 + Σ_{t=2..6} (sp>=t)·COUNT[t-1]  (= TIER_BASE[sp])
    L += ["movi r1 0"]                                                           # r1 = count accumulator
    for t in range(1, 7):
        L += ["mov r5 r2", f"movi r6 {t}", "eq r5 r6",                           # sp == t
              f"movi r6 {TIER_COUNT[t]}", "mul r5 r6", "add r1 r5"]
    L += ["movi r6 1", f"movi r4 {_sc(0)}", "sstore r4 r6"]                      # SC0 = base = 1
    for t in range(2, 7):
        L += ["mov r5 r2", f"movi r6 {t}", "lt r5 r6", "notb r5",               # sp >= t
              f"movi r6 {TIER_COUNT[t - 1]}", "mul r5 r6",
              f"movi r4 {_sc(0)}", "sload r6 r4", "add r6 r5", "sstore r4 r6"]   # base += COUNT[t-1]·flag
    L += _gene_roll(777, "r5")
    L += ["divmod r5 r1", f"movi r4 {_sc(0)}", "sload r6 r4", "add r6 r7"]       # si = base + roll%count
    L += _sl(SI) + ["sstore r4 r6"]
    # stats: ap = stat9 ; pw = Σ stats. stat_i = roll32(gn+1000+i)%60 + 1 + (sp-1)*6
    L += ["movi r1 0"]                                                           # r1 = power accumulator
    for i in range(10):
        L += _gene_roll(1000 + i, "r5")
        L += ["movi r6 60", "rem r5 r6", "movi r6 1", "add r5 r6",
              "mov r6 r2", "movi r4 1", "sub r6 r4", f"movi r4 {STAT_TIER_BONUS}", "mul r6 r4",
              "add r5 r6", "add r1 r5"]
        if i == 9:
            L += _sl(AP) + ["sstore r4 r5"]
    L += _sl(PW) + ["sstore r4 r1"]
    L += [f"movi r4 {_sc(0)}", "movi r5 0", "sstore r4 r5", "ret r0"]            # scrub scratch
    return L


# rebirth(pid)[REBIRTH_FEE]: re-pin an egg whose gene blocks were pruned. It costs REBIRTH_FEE, burned into the
# slot-1 tally exactly like mint/train/build fees.
# INVARIANT: a rebirth is never free, because the call reverts unless value == REBIRTH_FEE — an egg can no longer
# be re-pinned at no cost again and again until a pleasing gene block comes up.
REBIRTH = "\n".join(
    ["ctx r3 value", f"movi r5 {REBIRTH_FEE}", "eq r3 r5", "require r3"]
    + ["ctx r5 caller"] + _sl(OW) + ["sload r6 r4", "eq r6 r5", "require r6"]
    + _sl(GN) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
    + _alive_pid("r0")
    + _sl(BH) + ["sload r5 r4", f"movi r6 {STALE}", "add r5 r6",
                 "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]           # gene block pruned
    + [f"movi r4 {BURN_SLOT}", "sload r5 r4", f"movi r6 {REBIRTH_FEE}", "add r5 r6", "sstore r4 r5"]   # burn
    + _sl(TF) + ["sload r5 r4", f"movi r6 {REBIRTH_FEE}", "add r5 r6", "sstore r4 r5"]
    + _sl(BH) + ["ctx r5 cursor", f"movi r6 {HATCH_DELAY}", "add r5 r6", "sstore r4 r5", "ret r0"])

FEED = "\n".join(
    ["ctx r3 value", "movi r2 0", "lt r2 r3", "require r2"]
    + _sl(GN) + ["sload r5 r4", "require r5"]                                    # hatched
    + _alive_pid("r0")
    + [f"movi r4 {BURN_SLOT}", "sload r5 r4", "add r5 r3", "sstore r4 r5"]       # burn the meal
    # gained blocks = value // (appetite * FEED_DIV) — a data-sized divisor: DIVMODW
    + _sl(AP) + ["sload r5 r4", f"movi r6 {FEED_DIV}", "mul r5 r6",
                 "mov r2 r3", "divmodw r2 r5",
                 "movi r6 0", "lt r6 r2", "require r6"]                          # gained > 0
    + _sl(FU) + ["sload r5 r4", "add r5 r2",
                 "ctx r6 cursor", f"movi r1 {BELLY_CAP}", "add r6 r1",
                 "mov r1 r6", "lt r1 r5", "notb r1", "require r1",               # belly cap
                 "sstore r4 r5"]
    + _sl(TF) + ["sload r5 r4", "add r5 r3", "sstore r4 r5", "ret r0"])

TRANSFER = "\n".join(
    ["ctx r5 caller"] + _sl(OW) + ["sload r6 r4", "eq r6 r5", "require r6"]
    + _alive_pid("r0")
    # C4 (security review 2026-09-23): a pet in a live battle (EX not yet lapsed) is not transferable — the
    # same check release/combine make. Without it a two-account seller listed the losing pet mid-battle and
    # resolve_battle reassigned the buyer's pet to the winner.
    + _sl(EX) + ["sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]
    + ["mov r5 r1", "nez r5", "require r5",                                      # a real recipient digest
       "ctx r5 caller", "mov r6 r1", "eq r6 r5", "notb r6", "require r6"]
    + _sl(OW) + ["sstore r4 r1"]
    + _sl(MP) + ["movi r5 0", "sstore r4 r5", "ret r0"])                         # hand-off clears the listing

NAME = "\n".join(
    ["ctx r5 caller"] + _sl(OW) + ["sload r6 r4", "eq r6 r5", "require r6"]
    + _sl(NM) + ["sload r5 r4", "nez r5", "notb r5", "require r5",               # named ONCE, for life
                 "mov r5 r1", "nez r5", "require r5", "sstore r4 r1", "ret r0"])

LIST_ = "\n".join(
    ["ctx r5 caller"] + _sl(OW) + ["sload r6 r4", "eq r6 r5", "require r6"]
    + _alive_pid("r0")
    + _sl(EX) + ["sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]                                                                       # C4: not mid-battle
    + ["movi r5 0", "lt r5 r1", "require r5"]
    + _sl(MP) + ["sstore r4 r1", "ret r0"])

UNLIST = "\n".join(
    ["ctx r5 caller"] + _sl(OW) + ["sload r6 r4", "eq r6 r5", "require r6"]
    + _sl(MP) + ["sload r5 r4", "require r5", "movi r5 0", "sstore r4 r5", "ret r0"])

BUY = "\n".join(
    _sl(MP) + ["sload r3 r4", "require r3"]                                      # it IS for sale
    + ["ctx r5 value", "eq r5 r3", "require r5"]                                 # exact ask
    + _sl(GC) + ["sload r5 r4", "eq r5 r1", "require r5"]                        # the gear the buyer saw (see GC)
    + _alive_pid("r0")
    + _sl(EX) + ["sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]                                                                       # C4: not mid-battle
    + ["ctx r5 caller"] + _sl(OW) + ["sload r6 r4", "eq r6 r5", "notb r6", "require r6"]
    + _sl(OW) + ["sload r5 r4", "pay r5 r3",                                     # price -> seller
                 "ctx r6 caller", "sstore r4 r6"]                                # pet -> buyer
    + _sl(MP) + ["movi r5 0", "sstore r4 r5", "ret r0"])

OFFER = "\n".join(
    ["movi r7 0", "lt r7 r0", "require r7",
     f"movi r7 {_2_32}", "mov r5 r0", "lt r5 r7", "require r5"]
    + _sl(OS) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]               # fresh offer id
    + ["ctx r3 value", "movi r7 0", "lt r7 r3", "require r7"]
    + [f"slot r4 {OW} r1", "sload r5 r4", "require r5"]                          # the pet exists
    + _alive_pid("r1")
    + ["ctx r5 caller", f"slot r4 {OW} r1", "sload r6 r4", "eq r6 r5", "notb r6", "require r6"]
    + [f"slot r4 {GC} r1", "sload r5 r4", "eq r5 r2", "require r5"]              # r2 = the gear count the bidder saw
    + ["ctx r5 caller"] + _sl(OB) + ["sstore r4 r5"]
    + _sl(OP_) + ["sstore r4 r1"] + _sl(OV) + ["sstore r4 r3"]
    + [f"slot r4 {GC} r1", "sload r5 r4", "movi r3 1", "add r5 r3"] + _sl(OGC) + ["sstore r4 r5"]
    + _sl(OS) + ["movi r5 1", "sstore r4 r5"]
    + [f"movi r4 {OCNT_SLOT}", "sload r5 r4", f"slot r6 {OLIST} r5", "sstore r6 r0",
       "movi r3 1", "add r5 r3", "sstore r4 r5", "ret r0"])

ACCEPT_OFFER = "\n".join(
    _sl(OS) + ["sload r5 r4", "movi r6 1", "eq r5 r6", "require r5"]
    + _sl(OP_) + ["sload r1 r4"]                                                 # r1 = the offered pet
    + [f"slot r4 {GC} r1", "sload r5 r4", "movi r6 1", "add r5 r6"]              # no gear came off since the offer (see GC);
    + _sl(OGC) + ["sload r6 r4", "eq r5 r6", "require r5"]                       # an offer without a count can be withdrawn
    + ["ctx r5 caller", f"slot r4 {OW} r1", "sload r6 r4", "eq r6 r5", "require r6"]
    + _alive_pid("r1")
    + [f"slot r4 {EX} r1", "sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]   # C4: keyed r1, the pet
    + ["ctx r5 caller"] + _sl(OV) + ["sload r3 r4", "pay r5 r3"]                 # escrow -> owner
    + _sl(OB) + ["sload r5 r4", f"slot r4 {OW} r1", "sstore r4 r5"]              # pet -> buyer
    + [f"slot r4 {MP} r1", "movi r5 0", "sstore r4 r5"]
    + _sl(OS) + ["movi r5 2", "sstore r4 r5", "ret r0"])

CANCEL_OFFER = "\n".join(
    ["ctx r5 caller"] + _sl(OB) + ["sload r6 r4", "eq r6 r5", "require r6"]
    + _sl(OS) + ["sload r5 r4", "movi r6 1", "eq r5 r6", "require r5"]
    + ["ctx r5 caller"] + _sl(OV) + ["sload r3 r4", "pay r5 r3"]
    + _sl(OS) + ["movi r5 2", "sstore r4 r5", "ret r0"])

TRAIN = "\n".join(
    ["ctx r3 value", f"movi r5 {TRAIN_FEE}", "eq r3 r5", "require r3",
     "mov r5 r1", "movi r6 10", "lt r5 r6", "require r5"]                        # stat 0..9
    + ["ctx r5 caller"] + _sl(OW) + ["sload r6 r4", "eq r6 r5", "require r6"]
    + _sl(GN) + ["sload r5 r4", "require r5"]
    + _alive_pid("r0")
    # no pending session, or the pending one's hash is pruned (its fee is forfeit)
    + _sl(TH) + ["sload r5 r4", "nez r5", "notb r5",
                 "mov r6 r5"]                                                    # r6 = none-pending
    + _sl(TH) + ["sload r5 r4", f"movi r2 {STALE}", "add r5 r2", "ctx r2 cursor", "lt r5 r2",
                 "add r6 r5", "nez r6", "require r6"]
    + [f"movi r4 {BURN_SLOT}", "sload r5 r4", f"movi r6 {TRAIN_FEE}", "add r5 r6", "sstore r4 r5"]
    + _sl(TH) + ["ctx r5 cursor", f"movi r6 {HATCH_DELAY}", "add r5 r6", "sstore r4 r5"]
    + _sl(TI) + ["mov r5 r1", "movi r6 1", "add r5 r6", "sstore r4 r5"]          # 1-based
    + _sl(TF) + ["sload r5 r4", f"movi r6 {TRAIN_FEE}", "add r5 r6", "sstore r4 r5", "ret r0"])


def _eff_stat(pid_reg, i_sc, out):
    """out = effective stat: roll32(gn+1000+i)%60 + 1 + (sp-1)*6 + tb[pid,i]. The stat index comes from
    scratch slot i_sc (runtime). Clobbers r4/r5/r6/r7 (+ out). The roll is read from the roll table (RT_BASE)."""
    roll = [f"movi r4 {_rt(1000)}", f"movi r5 {i_sc}", "sload r5 r5", "add r4 r5",
            f"movi r5 {_2_32}", "mul r4 r5", f"add r4 {pid_reg}", f"sload {out} r4"]
    return (roll
            + ["movi r5 60", f"divmod {out} r5", f"mov {out} r7", "movi r5 1", f"add {out} r5",
               f"slot r4 {SP} {pid_reg}", "sload r5 r4", "movi r6 1", "sub r5 r6",
               f"movi r6 {STAT_TIER_BONUS}", "mul r5 r6", f"add {out} r5",
               # + trained bonus: field (TB_BASE + i) keyed pid
               f"movi r4 {TB_BASE}", f"movi r5 {i_sc}", "sload r5 r5", "add r4 r5",
               f"movi r5 {_2_32}", "mul r4 r5", f"add r4 {pid_reg}", "sload r5 r4", f"add {out} r5",
               # + GEAR: field (GB_BASE + i) keyed pid. Adding it HERE is the whole integration — every
               # place a stat is read (the arena's 20 effective stats, the card, the training preview)
               # picks equipment up for free, so a found sword actually makes the pet better rather than
               # being a number in a bag the combat code never sees.
               f"movi r4 {GB_BASE}", f"movi r5 {i_sc}", "sload r5 r5", "add r4 r5",
               f"movi r5 {_2_32}", "mul r4 r5", f"add r4 {pid_reg}", "sload r5 r4", f"add {out} r5"])


def _train_resolve():
    L = _sl(TH) + ["sload r5 r4", "require r5"]
    L += _sl(TH) + ["sload r5 r4", "movi r6 1", "add r5 r6",
                    "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]
    # i -> SC1 ; cur = eff stat -> r1
    L += _sl(TI) + ["sload r5 r4", "movi r6 1", "sub r5 r6", f"movi r4 {_sc(1)}", "sstore r4 r5"]
    L += _eff_stat("r0", _sc(1), "r1")
    # PROGRESS, not a roll (#249): step = TRAIN_STEP*K // (K+cur), K = 10 + 30*sp. It replaced
    # roll32(bh(th)+bh(th+1)+pid*16+i) % 100 against K/(K+cur) — the same average rate, with no draw.
    # INVARIANT: no block hash reaches a training result; a session's outcome is known before its fee is paid.
    L += _sl(SP) + ["sload r5 r4", "movi r6 30", "mul r5 r6", "movi r6 10", "add r5 r6"]   # K
    L += ["mov r6 r5", "add r6 r1", f"movi r3 {TRAIN_STEP}", "mul r5 r3", "divmod r5 r6", "mov r3 r5"]   # r3 = step
    L += [f"movi r4 {TP_BASE}", f"movi r5 {_sc(1)}", "sload r5 r5", "add r4 r5",
          f"movi r5 {_2_32}", "mul r4 r5", "add r4 r0", "sload r6 r4", "add r6 r3"]   # r6 = progress + step
    L += [f"movi r5 {TRAIN_STEP}", "mov r2 r6", "lt r2 r5", "notb r2",               # r2 = success (a full point)
          "mov r3 r2", "mul r3 r5", "sub r6 r3", "sstore r4 r6"]                    # keep the remainder
    # tb[pid,i] += success ; pw += success ; tr = 2 - success ; session closed
    L += [f"movi r4 {TB_BASE}", f"movi r5 {_sc(1)}", "sload r5 r5", "add r4 r5",
          f"movi r5 {_2_32}", "mul r4 r5", "add r4 r0", "sload r5 r4", "add r5 r2", "sstore r4 r5"]
    L += _sl(PW) + ["sload r5 r4", "add r5 r2", "sstore r4 r5"]
    L += _sl(TR) + ["movi r5 2", "sub r5 r2", "sstore r4 r5"]
    L += _sl(TH) + ["movi r5 0", "sstore r4 r5"] + _sl(TI) + ["movi r5 0", "sstore r4 r5"]
    L += [f"movi r4 {_sc(1)}", "movi r5 0", "sstore r4 r5", "ret r0"]
    return L


def _combine():
    """combine(keep=r0, consume=r1): merge two SAME-SPECIES pets you own — BURN consume and grant keep +1
    to a random trained stat (index from both genes). Species match = same tier AND same species-roll
    within that tier's band, both recomputed from the immutable gene (robust to any roster remap). A pure
    sink: no NADO minted or paid, the burned pet is the whole cost. (Modelled on FEH 'merge allies'.)"""
    L = ["movi r2 0", "lt r2 r0", "require r2", f"movi r2 {_2_32}", "mov r5 r0", "lt r5 r2", "require r5",
         "movi r2 0", "lt r2 r1", "require r2", f"movi r2 {_2_32}", "mov r5 r1", "lt r5 r2", "require r5"]
    L += ["mov r5 r0", "eq r5 r1", "notb r5", "require r5"]                       # keep != consume
    L += ["ctx r5 caller"]
    L += [f"slot r4 {OW} r0", "sload r6 r4", "mov r3 r5", "eq r6 r3", "require r6"]   # own keep
    L += [f"slot r4 {OW} r1", "sload r6 r4", "mov r3 r5", "eq r6 r3", "require r6"]   # own consume
    L += [f"slot r4 {GN} r0", "sload r5 r4", "require r5"]                        # keep hatched
    L += [f"slot r4 {GN} r1", "sload r5 r4", "nez r5", "require r5"]                        # consume hatched
    L += _alive_pid("r0")                                                        # keep alive
    L += [f"slot r4 {EX} r0", "sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]   # keep rested
    L += [f"slot r4 {EX} r1", "sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]   # consume rested
    # same tier (sp -> r2) then same species-roll within the band
    L += [f"slot r4 {SP} r0", "sload r2 r4", f"slot r4 {SP} r1", "sload r5 r4", "mov r6 r2", "eq r6 r5", "require r6"]
    L += ["movi r3 0"]                                                           # count = Σ (sp==t)·COUNT[t]
    for t in range(1, 7):
        L += ["mov r5 r2", f"movi r6 {t}", "eq r5 r6", f"movi r6 {TIER_COUNT[t]}", "mul r5 r6", "add r3 r5"]
    for pid in ("r0", "r1"):
        L += [f"slot r4 {_rt(777)} {pid}", "sload r5 r4"]                         # the species roll, from the table
        if pid == "r0":
            L += ["divmod r5 r3", f"movi r4 {_sc(2)}", "sstore r4 r7"]            # rA = roll%count -> SC2
    L += ["divmod r5 r3", "mov r6 r7", f"movi r4 {_sc(2)}", "sload r5 r4", "eq r5 r6", "require r5"]   # rA == rB
    # reward: i = roll32(gn_keep + gn_consume + SALT) % 10 -> r2 ; tb[keep,i] += 1 ; pw[keep] += 1
    L += [f"slot r4 {GN} r0", "sload r5 r4", f"slot r4 {GN} r1", "sload r6 r4", "add r5 r6",
          f"movi r6 {COMBINE_SALT}", "add r5 r6"] + _roll32("r5", "r5") + ["movi r6 10", "divmod r5 r6", "mov r2 r7"]
    L += [f"movi r4 {TB_BASE}", "add r4 r2", f"movi r5 {_2_32}", "mul r4 r5", "add r4 r0",
          "sload r5 r4", "movi r6 1", "add r5 r6", "sstore r4 r5"]
    L += _sl(PW, "r0") + ["sload r5 r4", "movi r6 1", "add r5 r6", "sstore r4 r5"]
    # burn consume: no owner, clear its listing
    L += [f"slot r4 {OW} r1", "movi r5 0", "sstore r4 r5"]
    L += [f"slot r4 {MP} r1", "movi r5 0", "sstore r4 r5"]
    L += [f"movi r4 {_sc(2)}", "movi r5 0", "sstore r4 r5", "ret r0"]             # scrub scratch
    return L


# release(pid): give up ANY pet or egg you own — a pure inventory-clear, no reward. Owner-only; blocked
# while the pet is in/just-out of a battle (EX) so a wagered pet can't be burned out from under its stake.
RELEASE = "\n".join(
    ["movi r2 0", "lt r2 r0", "require r2", f"movi r2 {_2_32}", "mov r5 r0", "lt r5 r2", "require r5"]
    + ["ctx r5 caller"] + _sl(OW) + ["sload r6 r4", "eq r6 r5", "require r6"]
    + _sl(EX) + ["sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]
    + _sl(OW) + ["movi r5 0", "sstore r4 r5"]
    + _sl(MP) + ["movi r5 0", "sstore r4 r5", "ret r0"])

# challenge(bid, myPet, theirPet, commit)[stake]: issue an OPEN battle (wm == 2, #249). The seed is H(bid): the
# duel, the winner and the loser's fate are public the moment the challenge lands, so the defender accepts (or not)
# knowing the result. `commit` is the
# result the challenger was shown; accept must name the same one (a challenge without it can only be withdrawn).
# INVARIANT: every battle issued from this code is wm == 2 with both sides marked revealed (secrets 0), because
# resolve_battle then reads q = H(0 + 0 + bid) + bid*8 — no hidden secret and no block hash decides a new battle.
# (wm == 1 commit-reveal battles issued before #249 settle under their own rules below.)
CHALLENGE = "\n".join(
    # r3 = the result the challenger saw (1 + they win + 2 * the loser dies). INVARIANT: accept settles only that result, so
    # a standing challenge is never a free bet for whoever can train a pet until the fight turns.
    ["mov r5 r3", "nez r5", "require r5"] + _sl(WC1) + ["sstore r4 r3"]
    + _sl(WM) + ["movi r5 2", "sstore r4 r5"]                                    # (reverted with the call)
    + _sl(WR1) + ["movi r5 1", "sstore r4 r5"] + _sl(WR2) + ["movi r5 1", "sstore r4 r5"]
    + ["movi r3 0", "lt r3 r0", "require r3",
       f"movi r3 {_2_32}", "mov r5 r0", "lt r5 r3", "require r5"]
    + _sl(WN) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
    + [f"slot r4 {GN} r1", "sload r5 r4", "require r5",                          # both hatched
       f"slot r4 {GN} r2", "sload r5 r4", "require r5"]
    + ["ctx r5 caller", f"slot r4 {OW} r1", "sload r6 r4", "eq r6 r5", "require r6"]   # mine
    + _alive_pid("r1") + _alive_pid("r2")
    + [f"slot r4 {EX} r1", "sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6",  # rested
       f"slot r4 {EX} r2", "sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]
    + ["mov r5 r1", "eq r5 r2", "notb r5", "require r5"]
    # INVARIANT: a challenge records WHO issued it, because the pet is not locked while the challenge stands: it can be
    # sold, given away or released, and neither the fight nor the stake may pass to whoever holds it then.
    + ["ctx r5 caller"] + _sl(WO) + ["sstore r4 r5"]
    + _sl(WA) + ["sstore r4 r1"] + _sl(WB) + ["sstore r4 r2"]
    + ["ctx r3 value"] + _sl(WS) + ["sstore r4 r3"] + _sl(WP) + ["sstore r4 r3"]
    + _sl(WN) + ["movi r5 1", "sstore r4 r5"]
    + [f"movi r4 {WCNT_SLOT}", "sload r5 r4", f"slot r6 {WLIST} r5", "sstore r6 r0",
       "movi r3 1", "add r5 r3", "sstore r4 r5", "ret r0"])


# reveal_battle(bid, secret): open one side's commitment. Permissionless (whoever holds the secret may reveal),
# accepted battles only, and only up to the deadline wrd. The side is the commitment the secret hashes to.
# INVARIANT: a side's secret is written once, because a revealed side (wrN == 1) is never matched again — a later
# reveal cannot replace a secret the other side has already seen.
REVEAL_BATTLE = "\n".join(
    _sl(WN) + ["sload r5 r4", "movi r6 2", "eq r5 r6", "require r5"]
    + _sl(WM) + ["sload r5 r4", "require r5"]
    + _sl(WRD) + ["sload r5 r4", "ctx r6 cursor", "lt r5 r6", "notb r5", "require r5"]   # cursor <= wrd
    + ["hash r3 <- r1"]
    + _sl(WC1) + ["sload r5 r4", "mov r6 r3", "eq r6 r5"]
    + _sl(WR1) + ["sload r5 r4", "notb r5", "mul r6 r5", "jnz r6 @rv_a"]
    + _sl(WC2) + ["sload r5 r4", "mov r6 r3", "eq r6 r5", "require r6"]
    + _sl(WR2) + ["sload r5 r4", "notb r5", "require r5"]
    + _sl(WX2) + ["sstore r4 r1"] + _sl(WR2) + ["movi r5 1", "sstore r4 r5", "movi r5 2", "ret r5"]
    + ["rv_a:"]
    + _sl(WX1) + ["sstore r4 r1"] + _sl(WR1) + ["movi r5 1", "sstore r4 r5", "ret r5"])


# battle scratch slots (keyed by bid): 0..9 effA · 10..19 effB · then the combat registers
_Q, _M0, _M1, _H0, _H1, _SA, _SPAN, _IDX, _T1 = 20, 21, 22, 23, 24, 25, 26, 27, 28


def _bsl(i):
    return (SC << 32) | i


def _award(death):
    """Settle a decided battle: r2 = a_wins (1 -> the challenger's pet won). Writes ww, the win/loss records,
    hands the loser pet to the winner's owner, pays the pot to the winner's owner, closes the battle (wn = 3).
    `death` adds the loser's death roll off the scratch q (a fought duel); a forfeit carries no roll (wd = 0).
    Clobbers r1..r6."""
    # ww = wa·a + wb·(1-a) ; lo = wa+wb-ww
    L = _sl(WA) + ["sload r5 r4", "mul r5 r2", "mov r3 r5"]
    L += ["mov r5 r2", "notb r5"] + _sl(WB) + ["sload r6 r4", "mul r6 r5", "add r3 r6"]
    L += _sl(WW) + ["sstore r4 r3"]
    L += _sl(WA) + ["sload r1 r4"] + _sl(WB) + ["sload r5 r4", "add r1 r5", "sub r1 r3"]   # r1 = loser
    # records
    L += [f"slot r4 {WINS} r3", "sload r5 r4", "movi r6 1", "add r5 r6", "sstore r4 r5",
          f"slot r4 {LOSS} r1", "sload r5 r4", "movi r6 1", "add r5 r6", "sstore r4 r5"]
    # CLAIM: loser pet -> the winner's owner; clears its listing
    L += [f"slot r4 {OW} r3", "sload r5 r4", f"slot r4 {OW} r1", "sstore r4 r5",
          f"slot r4 {MP} r1", "movi r5 0", "sstore r4 r5"]
    if death:
        # death: dies = roll32(q+999999)%100 < DIE_PCT ; fu[loser] = dies ? 1 : fu
        L += [f"movi r4 {_bsl(_Q)}", "sload r5 r4", "movi r6 999999", "add r5 r6"]
        L += _roll32("r5", "r5") + ["movi r6 100", "rem r5 r6",
                                    f"movi r6 {DIE_PCT}", "lt r5 r6"]                 # r5 = dies
        L += [f"slot r4 {FU} r1", "sload r6 r4", "mov r2 r5", "notb r2", "mul r6 r2", "add r6 r5",
              "sstore r4 r6"]
        L += ["mul r5 r1"] + _sl(WD) + ["sstore r4 r5"]                               # wd = dies·loser
    # pot -> the winner pet's owner
    L += [f"slot r4 {OW} r3", "sload r5 r4"] + _sl(WP) + ["sload r6 r4", "pay r5 r6"]
    L += _sl(WN) + ["movi r5 3", "sstore r4 r5"] + _sl(WP) + ["movi r5 0", "sstore r4 r5"]
    return L


def _refund_stakes():
    """Void an accepted battle: each side's stake back to its pet's owner (challenger ws, accepter wp - ws),
    wn = 3, pot cleared. Shared by refund_battle and the no-reveal path of resolve_battle. Clobbers r1, r3..r6."""
    return (_sl(WA) + ["sload r1 r4", f"slot r4 {OW} r1", "sload r5 r4"]
            + _sl(WS) + ["sload r6 r4", "pay r5 r6"]                                 # stake back to challenger
            + _sl(WB) + ["sload r1 r4", f"slot r4 {OW} r1", "sload r5 r4"]
            + _sl(WP) + ["sload r6 r4"] + _sl(WS) + ["sload r3 r4", "sub r6 r3", "pay r5 r6"]
            + _sl(WN) + ["movi r5 3", "sstore r4 r5"] + _sl(WP) + ["movi r5 0", "sstore r4 r5"])


def _resolve_battle():
    """resolve_battle(bid): permissionless. Replays the whole 12-turn duel from the battle seed, mirroring
    ref_battle_turns exactly (HP shifted +1024 for field-positive math).
      wm == 0 (issued before the commit-reveal upgrade): seed pair bh(wh), bh(wh+1), once wh+1 is final.
      wm == 1, both revealed: q = HASH(wx1 + wx2 + bid) + bid*8 — at any time, no deadline wait.
      wm == 1, one revealed, cursor > wrd: the revealer's pet wins by forfeit (claim + pot; no death roll).
      wm == 1, none revealed, cursor > wrd: void — each side's own stake back (the refund_battle accounting).
    INVARIANT: withholding a reveal never improves a side's result, because a missing reveal past wrd LOSES the
    battle to the side that revealed; only a battle neither side revealed is void."""
    L = _sl(WN) + ["sload r5 r4", "movi r6 2", "eq r5 r6", "require r5"]
    L += _sl(WM) + ["sload r5 r4", "jnz r5 @cr"]
    L += _sl(WH) + ["sload r5 r4", "movi r6 1", "add r5 r6",
                    "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]
    # q = bh(wh)+bh(wh+1)+bid*8 -> scratch
    L += _sl(WH) + ["sload r5 r4", "bhash r3 r5", "movi r6 1", "add r5 r6", "bhash r6 r5", "add r3 r6",
                    "mov r5 r0", "movi r6 8", "mul r5 r6", "add r3 r5",
                    f"movi r4 {_bsl(_Q)}", "sstore r4 r3", "jmp @duel"]
    L += ["cr:"]
    L += _sl(WR1) + ["sload r1 r4"] + _sl(WR2) + ["sload r2 r4", "mov r3 r1", "mul r3 r2", "jnz r3 @cr_both"]
    L += _sl(WRD) + ["sload r5 r4", "ctx r6 cursor", "lt r5 r6", "require r5"]      # past the deadline
    L += ["mov r3 r1", "add r3 r2", "nez r3", "notb r3", "jnz r3 @cr_void"]
    L += ["mov r2 r1"] + _award(death=False) + ["ret r0"]                            # forfeit: revealer wins
    L += ["cr_void:"] + _refund_stakes() + ["ret r0"]
    L += ["cr_both:"]
    # q = HASH(wx1 + wx2 + bid) + 0 + bid*8 — the block-hash pair replaced by the combined secret seed
    L += _sl(WX1) + ["sload r3 r4"] + _sl(WX2) + ["sload r5 r4", "add r3 r5", "add r3 r0", "hash r3 <- r3",
                                                  "mov r5 r0", "movi r6 8", "mul r5 r6", "add r3 r5",
                                                  f"movi r4 {_bsl(_Q)}", "sstore r4 r3"]
    L += ["duel:"]
    # the 20 effective stats -> scratch 0..19 (loop i over a scratch index)
    for side, (pid_field, base) in enumerate(((WA, 0), (WB, 10))):
        L += [f"slot r4 {pid_field} r0", "sload r1 r4"]                          # r1 = pid
        for i in range(10):
            L += [f"movi r4 {_bsl(_IDX)}", f"movi r5 {i}", "sstore r4 r5"]
            L += _eff_stat("r1", _bsl(_IDX), "r2")
            L += [f"movi r4 {_bsl(base + i)}", "sstore r4 r2"]
    # maxes + shifted HP + turn-share span
    def eff(side, i):
        return _bsl((0 if side == 0 else 10) + i)
    L += [f"movi r4 {eff(0, 2)}", "sload r5 r4", "movi r6 3", "mul r5 r6", "movi r6 20", "add r5 r6",
          f"movi r4 {eff(0, 9)}", "sload r6 r4", "add r5 r6",
          f"movi r4 {_bsl(_M0)}", "sstore r4 r5",
          f"movi r6 {HP_OFF}", "add r5 r6", f"movi r4 {_bsl(_H0)}", "sstore r4 r5"]
    L += [f"movi r4 {eff(1, 2)}", "sload r5 r4", "movi r6 3", "mul r5 r6", "movi r6 20", "add r5 r6",
          f"movi r4 {eff(1, 9)}", "sload r6 r4", "add r5 r6",
          f"movi r4 {_bsl(_M1)}", "sstore r4 r5",
          f"movi r6 {HP_OFF}", "add r5 r6", f"movi r4 {_bsl(_H1)}", "sstore r4 r5"]
    L += [f"movi r4 {eff(0, 8)}", "sload r5 r4", "movi r6 60", "add r5 r6",
          f"movi r4 {_bsl(_SA)}", "sstore r4 r5",
          f"movi r4 {eff(1, 8)}", "sload r6 r4", "add r5 r6", "movi r6 60", "add r5 r6",
          f"movi r4 {_bsl(_SPAN)}", "sstore r4 r5"]
    # ---- the 12 unrolled turns ----
    for t in range(CAP_BATTLE):
        # alive = (h0 > OFF) & (h1 > OFF)  -> r1
        L += [f"movi r4 {_bsl(_H0)}", "sload r5 r4", f"movi r6 {HP_OFF}", "lt r6 r5", "mov r1 r6",
              f"movi r4 {_bsl(_H1)}", "sload r5 r4", f"movi r6 {HP_OFF}", "lt r6 r5", "mul r1 r6"]
        # cu = !(roll32(q+t+8192) % span < sA)  -> r2
        L += [f"movi r4 {_bsl(_Q)}", "sload r5 r4", f"movi r6 {t + 8192}", "add r5 r6"]
        L += _roll32("r5", "r5")
        L += [f"movi r4 {_bsl(_SPAN)}", "sload r6 r4", "divmodw r5 r6", "mov r5 r7",
              f"movi r4 {_bsl(_SA)}", "sload r6 r4", "lt r5 r6", "notb r5", "mov r2 r5"]
        # attacker/defender stat s: att(i) = effA_i*(1-cu) + effB_i*cu ; def(i) = the other side
        def att(i, out):
            return [f"movi r4 {eff(0, i)}", f"sload {out} r4", "mov r5 r2", "notb r5", f"mul {out} r5",
                    f"movi r4 {eff(1, i)}", "sload r5 r4", "mul r5 r2", f"add {out} r5"]
        def dfn(i, out):
            return [f"movi r4 {eff(1, i)}", f"sload {out} r4", "mov r5 r2", "notb r5", f"mul {out} r5",
                    f"movi r4 {eff(0, i)}", "sload r5 r4", "mul r5 r2", f"add {out} r5"]
        # acc = 15 + 2*att(3) -> r3
        L += att(3, "r3") + ["movi r5 2", "mul r3 r5", "movi r5 15", "add r3 r5"]
        # hit: roll32(q+t)%100 * (acc + def(1)) < 100*acc  -> SC(_IDX) (temporary)
        # (att/dfn use r5 internally, so the roll is PARKED in scratch across the stat select)
        L += [f"movi r4 {_bsl(_Q)}", "sload r5 r4", f"movi r6 {t}", "add r5 r6"]
        L += _roll32("r5", "r5") + ["movi r6 100", "divmod r5 r6",
                                    f"movi r4 {_bsl(_T1)}", "sstore r4 r7"]      # park roll%100
        L += dfn(1, "r6") + ["add r6 r3",
                             f"movi r4 {_bsl(_T1)}", "sload r5 r4", "mul r5 r6",
                             "mov r6 r3", "movi r4 100", "mul r6 r4", "lt r5 r6",
                             f"movi r4 {_bsl(_IDX)}", "sstore r4 r5"]            # hit flag parked
        # dmg = (50 + att(0) + att(9)//4) * (60 + roll32(q+t+4096)%61) // 100 + 1  -> r3
        L += att(0, "r3") + ["movi r5 50", "add r3 r5"]
        L += att(9, "r6") + ["movi r5 4", "divmod r6 r5", "add r3 r6"]
        L += [f"movi r4 {_bsl(_Q)}", "sload r5 r4", f"movi r6 {t + 4096}", "add r5 r6"]
        L += _roll32("r5", "r5") + ["movi r6 61", "rem r5 r6", "movi r6 60", "add r5 r6",
                                    "mul r3 r5", "movi r5 100", "divmod r3 r5", "movi r5 1", "add r3 r5"]
        # crit: roll32(q+t+12288)%100 < att(7)  ->  dmg += crit*dmg   (roll parked across the stat select)
        L += [f"movi r4 {_bsl(_Q)}", "sload r5 r4", f"movi r6 {t + 12288}", "add r5 r6"]
        L += _roll32("r5", "r5") + ["movi r6 100", "divmod r5 r6",
                                    f"movi r4 {_bsl(_T1)}", "sstore r4 r7"]
        L += att(7, "r6") + [f"movi r4 {_bsl(_T1)}", "sload r5 r4",
                             "lt r5 r6", "mul r5 r3", "add r3 r5"]
        # wisdom mitigation: dmg = dmg*90 // (90 + def(4))
        L += ["movi r5 90", "mul r3 r5"] + dfn(4, "r6") + ["movi r5 90", "add r6 r5", "divmod r3 r6"]
        # charisma: dmg = max(1, dmg - def(5)//2) — compute (dmg-cha2)·(dmg>=cha2) (the 2^256 wrap of a
        # negative difference is killed by the ×0 gate), then bump an exact 0 to 1
        L += dfn(5, "r6") + ["movi r5 2", "divmod r6 r5",
                             "mov r5 r3", "lt r5 r6", "notb r5",                 # ge = dmg >= cha2
                             "sub r3 r6", "mul r3 r5",                           # (dmg-cha2)·ge
                             "mov r5 r3", "movi r6 1", "lt r5 r6",               # became 0 -> force 1
                             "add r3 r5"]
        # cap dmg at HP_OFF so a lethal hit can't underflow the +HP_OFF-shifted HP (trained str/app can push
        # raw dmg past 1024 -> the shifted HP wraps to ~2^256 and every later LT reverts, bricking resolve_battle).
        # dmg -= (dmg - OFF)·(OFF < dmg); the 2^256 wrap of a negative diff is killed by the ×0 gate.
        L += ["mov r5 r3", f"movi r6 {HP_OFF}", "lt r6 r5", f"movi r4 {HP_OFF}", "sub r5 r4", "mul r5 r6", "sub r3 r5"]
        # dmg *= hit * alive ; apply to the defender's shifted HP
        L += [f"movi r4 {_bsl(_IDX)}", "sload r5 r4", "mul r3 r5", "mul r3 r1"]
        L += ["mov r5 r2", "mul r5 r3",                                          # B attacking -> A loses
              f"movi r4 {_bsl(_H0)}", "sload r6 r4", "sub r6 r5", "sstore r4 r6"]
        L += ["mov r5 r2", "notb r5", "mul r5 r3",
              f"movi r4 {_bsl(_H1)}", "sload r6 r4", "sub r6 r5", "sstore r4 r6"]
        # regen (alive-gated, capped at max): h += al*(loy//4) ; h -= (h - cap)·(h > cap)
        for side, (hs, ms) in enumerate(((_H0, _M0), (_H1, _M1))):
            L += [f"movi r4 {eff(side, 6)}", "sload r5 r4", "movi r6 4", "divmod r5 r6", "mul r5 r1",
                  f"movi r4 {_bsl(hs)}", "sload r6 r4", "add r6 r5",
                  f"movi r4 {_bsl(ms)}", "sload r5 r4", f"movi r3 {HP_OFF}", "add r5 r3",   # cap' = m + OFF
                  "mov r3 r5", "lt r3 r6",                                       # over = cap < h
                  "mov r5 r6", f"movi r4 {_bsl(ms)}", "sload r2 r4", f"movi r4 {HP_OFF}", "add r2 r4",
                  "sub r5 r2", "mul r5 r3",                                      # (h-cap)·over
                  "sub r6 r5", f"movi r4 {_bsl(hs)}", "sstore r4 r6"]
            if side == 0:
                # r2 (cu) was clobbered by the cap math — recompute is impossible; park/restore via scratch
                pass
        # NOTE: r2/cu is dead after the damage application; regen doesn't need it.
        pass
    # winner: clamp negatives (ha = (h0'-OFF)·(h0' > OFF)), a_wins = ha·m1 > hb·m0 (tie -> defender)
    L += [f"movi r4 {_bsl(_H0)}", "sload r5 r4", f"movi r6 {HP_OFF}", "lt r6 r5",     # pos0
          "mov r1 r5", f"movi r2 {HP_OFF}", "sub r1 r2", "mul r1 r6"]                 # ha
    L += [f"movi r4 {_bsl(_H1)}", "sload r5 r4", f"movi r6 {HP_OFF}", "lt r6 r5",
          "mov r2 r5", f"movi r3 {HP_OFF}", "sub r2 r3", "mul r2 r6"]                 # hb
    L += [f"movi r4 {_bsl(_M1)}", "sload r5 r4", "mul r1 r5",
          f"movi r4 {_bsl(_M0)}", "sload r5 r4", "mul r2 r5",
          "lt r2 r1"]                                                                 # r2 = a_wins
    # wm == 2 (open, #249): settle only the result the accepter previewed (wc2 = 1 + a_wins + 2*dies); anything
    # else means a pet changed before the accept landed -> void, both stakes back. See ACCEPT.
    L += _sl(WM) + ["sload r5 r4", "movi r6 2", "eq r5 r6", "notb r5", "jnz r5 @aw"]
    L += [f"movi r4 {_bsl(_Q)}", "sload r5 r4", "movi r6 999999", "add r5 r6"] + _roll32("r5", "r5")
    L += ["movi r6 100", "rem r5 r6", f"movi r6 {DIE_PCT}", "lt r5 r6",                 # r5 = dies
          "mov r3 r5", "movi r6 2", "mul r3 r6", "add r3 r2", "movi r6 1", "add r3 r6"]  # r3 = 1 + a + 2*dies
    L += _sl(WC2) + ["sload r5 r4", "eq r5 r3", "jnz r5 @aw"]
    L += _refund_stakes() + _scrub_battle() + ["ret r0"]
    L += ["aw:"]
    L += _award(death=True)
    if DEBUG_PROBE:                                   # test-only: persist the combat scratch for inspection
        for i in list(range(20)) + [_Q, _M0, _M1, _H0, _H1, _SA, _SPAN]:
            L += [f"movi r4 {_bsl(i)}", "sload r5 r4", f"movi r4 {(990 << 32) + i}", "sstore r4 r5"]
    L += _scrub_battle() + ["ret r0"]
    return L


def _scrub_battle():
    """zero the battle scratch (every exit of a fought duel must leave none behind)"""
    L = []
    for i in list(range(20)) + [_Q, _M0, _M1, _H0, _H1, _SA, _SPAN, _IDX, _T1]:
        L += [f"movi r4 {_bsl(i)}", "movi r5 0", "sstore r4 r5"]
    return L


# accept(bid, commit)[stake]. A wm == 1 battle takes the accepter's commitment (nonzero, and not a copy of the
# challenger's) and opens the reveal window: wrd = cursor + REVEAL_WINDOW. A challenge issued before the
# upgrade (wm == 0) is accepted exactly as before and settles from the block-hash pair; its commit arg is ignored.
# The fighters' rest lock (EX) also covers the reveal window, so neither pet can be sold or transferred while
# its battle is still undecided.
# wm == 2 (open, #249): `commit` is the result the accepter SAW — 1 + a_wins + 2*dies (pets-genes.js battleExpect) —
# stored in wc2, and the duel is FOUGHT INSIDE THIS CALL (the resolve_battle code is appended below), so no gear,
# training or sale can land between the accept and the settlement. If a pet's stats changed between the preview
# and this call, the duel no longer gives wc2 and the battle is void, both stakes back.
# INVARIANT: an accepted open battle settles in the accept, exactly as the accepter previewed it, or not at all —
# never later, where the side that sees it is losing could move a stat first.
def _accept():
    return (
    _sl(WM) + ["sload r5 r4", "movi r6 2", "eq r5 r6", "jnz r5 @acc_open"]
    + _sl(WM) + ["sload r5 r4", "nez r5", "notb r5", "jnz r5 @acc_legacy"]
    + ["mov r5 r1", "nez r5", "require r5"]                                      # a real commitment
    + _sl(WC1) + ["sload r5 r4", "mov r6 r1", "eq r6 r5", "notb r6", "require r6"]   # not the challenger's copy
    + _sl(WC2) + ["sstore r4 r1"]
    + _sl(WRD) + ["ctx r5 cursor", f"movi r6 {REVEAL_WINDOW}", "add r5 r6", "sstore r4 r5"]
    + ["jmp @acc_legacy"]
    + ["acc_open:", "mov r5 r1", "nez r5", "require r5"] + _sl(WC2) + ["sstore r4 r1"]   # the previewed result
    + _sl(WC1) + ["sload r5 r4", "eq r5 r1", "require r5"]                       # ... is the one the challenger staked on
    + ["acc_legacy:"]
    + _sl(WN) + ["sload r5 r4", "movi r6 1", "eq r5 r6", "require r5"]
    + _sl(WB) + ["sload r1 r4"] + _sl(WA) + ["sload r2 r4"]
    + ["ctx r5 caller", f"slot r4 {OW} r1", "sload r6 r4", "eq r6 r5", "require r6"]   # defender consents
    # INVARIANT: the challenging pet is still its challenger's, because its owner now stakes the animal's life on this
    # duel: a buyer never agreed to it, and the winner's pot goes to the pet's owner. (_refund_stakes and _award pay the
    # current owners, which is right only while this holds — it does, the fight is settled in this same call.)
    # A challenge from before wo was recorded (wo == 0) keeps the rule it was issued under.
    + _sl(WO) + ["sload r5 r4", f"slot r4 {OW} r2", "sload r6 r4", "eq r6 r5",
                  "nez r5", "notb r5", "add r6 r5", "require r6"]
    + ["ctx r3 value"] + _sl(WS) + ["sload r5 r4", "eq r5 r3", "require r5"]
    + _alive_pid("r1") + _alive_pid("r2")
    + [f"slot r4 {EX} r1", "sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6",
       f"slot r4 {EX} r2", "sload r5 r4", "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]
    + _sl(WP) + ["sload r5 r4", "add r5 r3", "sstore r4 r5"]
    + _sl(WH) + ["ctx r5 cursor", f"movi r6 {HATCH_DELAY}", "add r5 r6", "sstore r4 r5"]
    # rest lock = cursor + HATCH_DELAY + EXHAUST (+ REVEAL_WINDOW for a commit-reveal battle: (wm == 1) * window;
    # an open wm == 2 battle has no reveal window — multiplying by wm would have locked it twice as long)
    + [op for pr in ("r1", "r2") for op in
       [f"slot r4 {EX} {pr}", "ctx r5 cursor", f"movi r6 {HATCH_DELAY + EXHAUST}", "add r5 r6",
        f"slot r6 {WM} r0", "sload r6 r6", "movi r7 1", "eq r6 r7",
        f"movi r7 {REVEAL_WINDOW}", "mul r6 r7", "add r5 r6", "sstore r4 r5"]]
    + _sl(WN) + ["movi r5 2", "sstore r4 r5"]
    + _sl(WM) + ["sload r5 r4", "movi r6 2", "eq r5 r6", "jnz r5 @acc_fight", "ret r0", "acc_fight:"]
    + _resolve_battle())   # GB_BASE etc. are defined below; built at build() time


# INVARIANT: the stake returns to the account that paid it (wo), never to whoever owns the pet now: the pet may have been
# sold or released since. Only a challenge from before wo was recorded falls back to the pet's owner.
CANCEL_BATTLE = "\n".join(
    _sl(WN) + ["sload r5 r4", "movi r6 1", "eq r5 r6", "require r5"]
    + _sl(WO) + ["sload r1 r4", "jnz r1 @cb_who"]
    + _sl(WA) + ["sload r1 r4", f"slot r4 {OW} r1", "sload r1 r4"]
    + ["cb_who:", "ctx r5 caller", "eq r5 r1", "require r5"]
    + _sl(WP) + ["sload r6 r4", "pay r1 r6"]
    + _sl(WN) + ["movi r5 3", "sstore r4 r5"] + _sl(WP) + ["movi r5 0", "sstore r4 r5", "ret r0"])

# refund_battle(bid): void an accepted battle nobody settled. wm == 0: past wh + STALE (its seed blocks are
# gone). wm == 1: past the reveal deadline with NEITHER side revealed — a battle with one reveal is a forfeit
# and settles through resolve_battle instead, so the revealer can never be refunded out of a win.
REFUND_BATTLE = "\n".join(
    _sl(WN) + ["sload r5 r4", "movi r6 2", "eq r5 r6", "require r5"]
    + _sl(WM) + ["sload r5 r4", "jnz r5 @rf_cr"]
    + _sl(WH) + ["sload r5 r4", f"movi r6 {STALE}", "add r5 r6",
                 "ctx r6 cursor", "lt r5 r6", "require r5", "jmp @rf_pay"]       # cursor > wh + STALE
    + ["rf_cr:"]
    + _sl(WRD) + ["sload r5 r4", "ctx r6 cursor", "lt r5 r6", "require r5"]      # cursor > wrd
    + _sl(WR1) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
    + _sl(WR2) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]
    + ["rf_pay:"] + _refund_stakes() + ["ret r0"])

# ==== HOMESTEAD: trades, base building, resources and gear =========================================
# The tamagotchi loop only ever ran DOWN: every pet costs NADO to feed and dies without it. Homestead is
# the other half — pets that WORK. A pet has a TRADE it was born to (derived from its species, so it is a
# fact about the animal, not a choice), a building of that trade can be staffed with it, and the building
# produces a resource for as long as it is staffed. Fodder feeds the whole barn for free, which closes the
# upkeep loop; the other four resources build and upgrade the base. Work also turns up GEAR, which is where
# the Diablo part lives: items roll random affixes on real stats, scaled by the finder's rarity, and
# equipping one adds those points to the pet — so a found sword makes that pet measurably better in the
# arena rather than being a trophy in a bag.
#
# Everything accrues LAZILY: a building stores only WHEN it was last collected, and collect() pays out
# elapsed_blocks x rate. Nothing runs on a timer, nothing needs a keeper, and an idle base costs nothing to
# hold — the same shape the rest of these games use for anything time-based.
NJOBS = 5                     # trade / resource ids: 0 fodder · 1 timber · 2 stone · 3 ore · 4 essence
GB_BASE = 70                  # 70..79: GEAR bonus per stat index, keyed pid (parallel to TB_BASE)
BO, BT, BL, BP, BSI = 80, 81, 82, 83, 84    # building: owner · trade · level · operator pid · since-block
IO, IT, IR, IE = 90, 91, 92, 93             # item: owner · gear slot · rarity · equipped pid (0 = in the bag)
IA_BASE = 94                                # 94..96: three affixes, each = stat_index * AFFIX_MUL + points
BDP, BDR = 85, 86             # building: pending find — pinned epoch (pacing, #249) · the operator's rarity at pin time
IRP = 97                      # item: pending reroll — pinned epoch (pacing, #249; 0 = none pending)
BDN = 87                      # building: finds resolved so far — the public counter its next find rolls from (#249)
IRN = 98                      # item: rerolls resolved so far — the public counter its next reroll rolls from (#249)
BLIST, ILIST = 63, 64                       # index lists (mirrors PLIST/OLIST/WLIST)
BCNT_SLOT, ICNT_SLOT = 4, 5                 # their counters (field 0, like OCNT_SLOT/WCNT_SLOT)
TG_RES = 700                  # per-owner resource balance: HASH(TG_RES, owner, kind)
TG_GEAR = 701                 # pet's equipped item per gear slot: HASH(TG_GEAR, pid, slot)
BUILD_FEE = 5 * 10**9         # 0.5 NADO per level, paid on build/upgrade — burned, like the mint fee
MAX_LEVEL = 5
GEAR_SLOTS = 4                # 0 tool · 1 barding · 2 charm · 3 relic — one item per slot per pet
AFFIX_MUL = 256               # affix packing: stat_index * AFFIX_MUL + points (points < AFFIX_MUL)
AFFIX_CAP = 12                # max points one affix can roll at tier 1 (scales with the finder's rarity)
ACCRUE_CAP = 20000            # blocks of production a building banks unattended (~33h at 6s) — an idle
                              # base keeps earning, but not forever, so nobody farms a year in one call
RARITY_RATE = 6               # production points a worker's rarity adds (ADDITIVE — see _accrue)
RATE_DIV = 9000               # production divisor: units = elapsed x level x (10 + trade stat) x sp / this
FODDER_BLOCKS = 200           # blocks of life one unit of fodder buys. Deliberately NOT enough to retire the
                              # NADO food sink: a level-1 farm roughly feeds the pet working it, and only a
                              # heavily upgraded base with a rare worker feeds a barn. Unlike bought food it
                              # ignores appetite, which is the actual reward for farming.
UPG_TIMBER, UPG_STONE, UPG_ORE = 40, 30, 25   # per level of the NEW level; ore only from level 4 up
DROP_ONE_IN = 6               # roughly one collect in this many turns up an item
SCRAP_ESSENCE = 3             # essence returned for scrapping an item, x its rarity
REROLL_ESSENCE = 10           # essence to re-roll an item's affixes, x its rarity — SYMMETRIC with
                              # the three materials on purpose: every trade produces at the same
                              # rate, so the sinks have to drain at the same rate or whichever
                              # resource is under-demanded piles into the hundreds of thousands. — the sink that makes
                              # essence (and therefore Shrines and scrapping junk) worth anything
REROLL_TIMBER, REROLL_STONE, REROLL_ORE = 10, 10, 10   # ...and materials, x rarity. Upgrades alone are a FINITE sink
                              # (a building consumes 560 timber over its whole life and then never again), so
                              # without a repeatable one, timber and stone pile up worthless the moment every
                              # base is maxed — the dead-end that kills a resource economy.
FUSE_MAX_TIER = 4             # fuse lifts an item at most to here. The top two tiers stay gated behind
                              # FINDING them with a rare pet, which is what keeps the best gear scarce.
FUSE_TIMBER, FUSE_STONE, FUSE_ORE, FUSE_ESSENCE = 20, 20, 20, 25   # per tier to fuse, paid in flooded junk.
                              # Essence is the one resource with TWO faucets (Shrines produce it AND scrapping
                              # yields it), so it needs a second sink or it is the only thing that runs away —
                              # simulation had a whale sitting on 279k of it after a year. Fusing consuming it
                              # closes the junk loop: scrap the unwearable, spend the essence fusing the rest. Every endgame
                              # sink pulls on ALL the materials on purpose: simulation showed that when one
                              # resource was the only thing rerolling consumed, it became the binding
                              # constraint while ore, stone and essence piled into the millions unused.
# NADO burned by the endgame loop. Homestead REMOVES a sink — farmed fodder replaces bought food — and
# simulating a year showed a mid-size player burning 0.48x what they would have without it, a whale 0.31x.
# The fix is not to weaken farming but to MOVE the sink: feeding stops costing NADO, so the gear chase
# starts. At these values the same simulated players land at 1.07x and 1.08x — the currency is no worse off,
# and a casual with one base still gets a real subsidy (0.72x) because they cannot afford to chase rolls.
REROLL_FEE = 5 * 10**8        # 0.05 NADO, burned
REROLL_STALE_EPOCHS = 3900    # a reroll pin this many epochs old may be re-pinned by a paid reroll. Inside
                              # the exec state's 4000-epoch beacon retention (state._BEACON_RETENTION_EPOCHS),
                              # so the item can always be freed before its pinned beacon is pruned.
FUSE_FEE = 10 * 10**8         # 0.10 NADO, burned


def _trade(pid_reg, out):
    """out = the pet's trade (0..NJOBS-1), derived from its SPECIES: si % NJOBS. Deriving it means every
    pet of a species shares a trade — "you need a miner for a mine" is a fact players can learn and trade
    on — and it costs no storage and no migration for the pets that already exist. Clobbers r4/r6/r7.

    `out` must not be r4/r6/r7. The divisor deliberately lives in r6 rather than r5: an earlier version
    took it in r5 while callers passed out="r5", so `divmod r5 r5` divided the species by itself and every
    pet read as trade 0 — which silently opened every building to every animal."""
    assert out not in ("r4", "r6", "r7"), f"_trade: {out} collides with its own scratch"
    return [f"slot r4 {SI} {pid_reg}", f"sload {out} r4",
            f"movi r6 {NJOBS}", f"divmod {out} r6", f"mov {out} r7"]


def _owned_alive(pid_reg):
    """require: caller owns this pet AND it is alive. The pair guards every job/gear action. Clobbers r4-r6."""
    return ([f"slot r4 {OW} {pid_reg}", "sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
            + _alive_pid(pid_reg))


def _res_slot(out, owner_reg, kind_reg):
    """out = the resource-balance slot for (owner, kind). Hash-keyed like every other per-user balance in
    these contracts, read back through the res_of view. Clobbers r4."""
    return [f"movi r4 {TG_RES}", f"hash {out} <- r4 {owner_reg} {kind_reg}"]


def _res_add(owner_reg, kind_reg, amt_reg):
    """credit `amt` of resource `kind` to `owner`. Clobbers r2/r4."""
    return _res_slot("r2", owner_reg, kind_reg) + ["sload r4 r2", f"add r4 {amt_reg}", "sstore r2 r4"]


def _res_take(kind, amt_reg):
    """REQUIRE the caller holds `amt` of resource `kind`, and spend it. Reverts the whole call when short —
    so a half-paid upgrade is impossible. Clobbers r2/r4/r5/r6."""
    return (["ctx r5 caller", f"movi r6 {kind}"] + _res_slot("r2", "r5", "r6")
            + ["sload r4 r2", "mov r5 r4", f"lt r5 {amt_reg}", "notb r5", "require r5",
               f"sub r4 {amt_reg}", "sstore r2 r4"])


# ---- production ----------------------------------------------------------------------------------
# _accrue banks everything a building earned since it was last touched, and is shared by collect(), staff()
# and upgrade() — every path that changes what a building produces must first pay out what it already
# produced at the OLD terms, or the change would silently rewrite history.
def _one_job(tag):
    """INVARIANT: ONE PET, ONE WORKPLACE. A building names its worker (BP) and a pet names its building (WK); the pet
    works only where both agree. Until 2026-12-27 only BP existed, so one pet could be staffed in every building of its
    trade and each paid in full (live: one pet earned at two farms). Runs at the head of _accrue, so every payout and
    every _worker_tier after it reads a BP that is already true.
      WK[pet] == 0 (staffed before the rule) - the first building of the pet's own owner to be touched keeps it;
      WK[pet] names another building        - this building has no worker: BP is cleared.
    Clobbers r3..r6. `tag` keeps labels unique when a method accrues twice."""
    return (_sl(BP) + ["sload r3 r4", "mov r5 r3", "nez r5", "notb r5", f"jnz r5 @{tag}_ok",
                       f"slot r4 {WK} r3", "sload r5 r4", "mov r6 r5", "nez r6", f"jnz r6 @{tag}_named",
                       f"slot r4 {OW} r3", "sload r5 r4"] + _sl(BO) + ["sload r6 r4", "eq r5 r6", "notb r5",
                       f"jnz r5 @{tag}_ok", f"slot r4 {WK} r3", "sstore r4 r0", "movi r5 1", f"jnz r5 @{tag}_ok",
                       f"{tag}_named:", "eq r5 r0", f"jnz r5 @{tag}_ok"]
            + _sl(BP) + ["movi r5 0", "sstore r4 r5", f"{tag}_ok:"])


def _leave(tag):
    """Building r0's worker walks away: BP = 0, and a find still being worked on is dropped back to "not started" (the
    public counter does not move, so the same find waits for the next worker). A find already due stays: the work was
    done. INVARIANT: without this a rare pet walked from base to base pins its rarity at each and finds everywhere at
    once. Clobbers r4..r6."""
    return (_sl(BP) + ["movi r5 0", "sstore r4 r5"]
            + _sl(BDP) + ["sload r5 r4", f"movi r6 {_lib.EPOCH_LENGTH}", "mul r5 r6", "ctx r6 cursor", "lt r6 r5",
                          "notb r6", f"jnz r6 @{tag}_due", "movi r5 0", "sstore r4 r5"]
            + _sl(BDR) + ["sstore r4 r5", f"{tag}_due:"])


def _accrue(tag="ac"):
    """Pay out building r0's production and reset its clock. Produces nothing (and still resets the clock)
    when the building is unstaffed. Emits NO ret — the caller continues. Clobbers r1..r7.
    INVARIANT: only a LIVING pet of the building's OWNER works. The clock stops at the block its belly ran out (fu; a
    pet killed in battle has fu = 1), and a pet sold, given away or released earns nothing for its old owner. Staffing
    is checked when the pet is assigned, but the pet can die or change hands later, so it is judged again here.
    pets.js basesFrom mirrors this."""
    L = _one_job(tag) + _sl(BSI) + ["sload r1 r4"]                          # r1 = since
    L += _sl(BP) + ["sload r3 r4", f"slot r4 {FU} r3", "sload r5 r4",       # r5 = the worker's last living block
                    "ctx r2 cursor", "mov r6 r5", "lt r6 r2",
                    "mul r5 r6", "notb r6", "mul r2 r6", "add r2 r5"]       # r2 = min(cursor, fu)
    L += ["mov r6 r1", "lt r6 r2", "mov r3 r2", "sub r3 r1", "mul r3 r6"]   # r3 = elapsed (0 if it died before since)
    # cap the banked window, then re-anchor the clock to now
    L += [f"movi r5 {ACCRUE_CAP}", "mov r6 r3", "lt r6 r5", "notb r6",      # r6 = elapsed >= CAP
          "mul r5 r6", "notb r6", "mul r6 r3", "add r5 r6", "mov r3 r5"]    # r3 = min(elapsed, CAP)
    L += _sl(BSI) + ["ctx r5 cursor", "sstore r4 r5"]
    L += _sl(BP) + ["sload r1 r4", f"slot r4 {OW} r1", "sload r1 r4"]       # r1 = the worker's owner (0 = no worker)
    L += _sl(BO) + ["sload r5 r4", "eq r1 r5", "mul r3 r1"]                 # not the building's owner -> nothing accrues
    # INVARIANT: an egg earns nothing. Its tier is 0, and the rarity bonus below (tier - 1) would wrap to a huge number.
    L += _sl(BP) + ["sload r1 r4", f"slot r4 {GN} r1", "sload r1 r4", "nez r1", "mul r3 r1"]
    # rate = level * (10 + operator's trade stat) * rarity
    L += _sl(BP) + ["sload r1 r4"]                                          # r1 = operator pid
    L += _sl(BT) + ["sload r5 r4", f"movi r4 {_sc(0)}", "sstore r4 r5"]     # scratch0 = trade index
    L += _eff_stat("r1", _sc(0), "r2") + ["movi r5 10", "add r2 r5"]   # r2 = 10 + trade stat
    # rarity is ADDITIVE, not another multiplier. Multiplying level x stat x rarity compounded to a 57x
    # spread: a maxed base with a top-tier worker fed FIFTY pets forever, which permanently destroys the
    # NADO food-burn sink for that whole herd in exchange for a one-time 7.5 NADO build. Additive keeps
    # rarity worth chasing (a top pet still roughly triples a base) without letting one player opt an
    # entire stable out of the economy.
    L += [f"slot r4 {SP} r1", "sload r5 r4", "movi r6 1", "sub r5 r6",
          f"movi r6 {RARITY_RATE}", "mul r5 r6", "add r2 r5"]               # + rarity bonus
    L += _sl(BL) + ["sload r5 r4", "mul r2 r5"]                             # x level
    L += ["mul r3 r2", f"movi r5 {RATE_DIV}", "divmod r3 r5"]               # r3 = units produced
    # credit the OWNER (not the caller — collect is permissionless, the yield is never the caller's)
    L += _sl(BO) + ["sload r6 r4"] + _sl(BT) + ["sload r5 r4"]
    L += _res_add("r6", "r5", "r3")
    return L


def _roll_affixes(iid_reg, rarity_reg, salt_reg):
    """Write item `iid`'s three affixes: a stat index (0..9) and points 1..AFFIX_CAP*rarity, each rolled off
    a distinct salt. Shared by the find and the reroll so a rerolled item is drawn from exactly the same
    distribution as a found one. Clobbers r3/r4/r6."""
    L = []
    for k in range(3):
        L += [f"mov r6 {salt_reg}", f"movi r4 {5000 + k}", "add r6 r4"] + _roll32("r6", "r6")
        L += ["mov r3 r6", "movi r4 10", "divmod r3 r4", "mov r3 r7"]       # r3 = stat index 0..9
        # points scale with rarity — that is what makes a legendary pet worth working a base
        L += [f"movi r4 {AFFIX_CAP}", f"mul r4 {rarity_reg}", "divmod r6 r4", "mov r6 r7",
              "movi r4 1", "add r6 r4"]                                     # r6 = 1..AFFIX_CAP*rarity
        L += [f"movi r4 {AFFIX_MUL}", "mul r3 r4", "add r3 r6",
              f"slot r4 {IA_BASE + k} {iid_reg}", "sstore r4 r3"]
    return L


def _pin_epoch(field, key="r0"):
    """Phase 1 of a paced roll: field[key] = epoch(cursor) + 2, the epoch from which phase 2 may run. Since #249 it
    only paces (the roll reads a public counter, not that epoch's beacon). Clobbers r4, r5, r6, r7. Leaves the pin
    in r5."""
    return ["ctx r5 cursor", f"movi r6 {_lib.EPOCH_LENGTH}", "divmod r5 r6", "movi r6 2", "add r5 r6",
            f"slot r4 {field} {key}", "sstore r4 r5"]


def _worker_tier():
    """r5 = the tier of building r0's worker, or 0 when nobody works there: no pet assigned, the pet is dead, or it no
    longer belongs to the building's owner. INVARIANT: the same test _accrue pays by. Clobbers r3..r7."""
    return (_sl(BP) + ["sload r6 r4", f"slot r4 {SP} r6", "sload r5 r4", f"slot r4 {OW} r6", "sload r3 r4"]
            + _sl(BO) + ["sload r7 r4", "eq r3 r7", "mul r5 r3",
                         f"slot r4 {FU} r6", "sload r3 r4", "ctx r7 cursor", "lt r3 r7", "notb r3", "mul r5 r3"])


def _item_drop():
    """The find of collect(bid), TWO-PHASE for PACING, decided by a PUBLIC COUNTER (#249):
      phase 1 (no pin): bdp = epoch(cursor) + 2 and bdr = the operator's tier now; nothing is found yet.
      phase 2 (any collect once cursor >= bdp * EPOCH_LENGTH): roll = LO32(H(n * 2^32 + bid)), n = BDN, then
               n += 1; a find iff roll % DROP_ONE_IN == 0 and bdr > 0, minted to the base's owner at rarity bdr with
               gear slot roll % GEAR_SLOTS and affixes salted by roll. The same call then pins the next find.
    The pin only spaces finds out (one per ~2 epochs); it no longer names a beacon. A pin left unresolved past STALE
    blocks is re-pinned without resolving (that find waits; the counter does not move).
    INVARIANT: no find is chance — the page shows every building's next find (pets-genes.js findOf) before the collect,
    and the rarity is the tier recorded at pin time. Emits the ret. Clobbers r1..r7."""
    L = _sl(BDP) + ["sload r3 r4", "mov r6 r3", "nez r6", "jnz r6 @dp_pinned"]
    L += ["dp_pin:"] + _pin_epoch(BDP)
    L += _worker_tier() + _sl(BDR) + ["sstore r4 r5", "ret r0"]
    L += ["dp_pinned:"]
    L += ["mov r5 r3", f"movi r6 {_lib.EPOCH_LENGTH}", "mul r5 r6",
          "ctx r6 cursor", "lt r6 r5", "jnz r6 @dp_wait"]                            # pinned epoch not reached
    L += ["mov r5 r3", f"movi r6 {_lib.EPOCH_LENGTH}", "mul r5 r6", f"movi r6 {STALE}", "add r5 r6",
          "ctx r6 cursor", "lt r5 r6", "jnz r5 @dp_pin"]                             # stale -> re-pin
    # phase 2: r2 = the roll, r1 = the rarity recorded at pin time; then pin the next find.
    # roll = LO32(H(n * 2^32 + bid)), n = this building's resolved-find count (BDN), then n += 1 (#249). It was
    # LO32(H(BEACON(bdp) + bdp + bid)), unknown until the beacon existed. INVARIANT: a find follows a public
    # counter, never a beacon or block hash, so the page shows the next find before the collect (pets-genes.js findOf).
    L += _sl(BDN) + ["sload r2 r4", "mov r5 r2", "movi r6 1", "add r5 r6", "sstore r4 r5",
                     f"movi r6 {_2_32}", "mul r2 r6", "add r2 r0"] + _roll32("r2", "r2")
    L += _sl(BDR) + ["sload r1 r4"]
    L += _pin_epoch(BDP)
    L += _worker_tier() + _sl(BDR) + ["sstore r4 r5"]
    L += ["mov r3 r2", f"movi r5 {DROP_ONE_IN}", "divmod r3 r5", "mov r3 r7", "nez r3", "notb r3",
          "mov r5 r1", "nez r5", "mul r3 r5"]                                        # hit AND a staffed pin
    L += ["jnz r3 @drop", "ret r0", "drop:", "mov r3 r1"]                           # r3 = rarity
    # item id = the next counter value, appended 0-INDEXED like every other list here (offers/battles) —
    # the storage view enumerates list[0..cnt-1], so an off-by-one hides the newest item from the client.
    # Ids themselves start at 1, because 0 is "no item" everywhere else in this contract.
    L += [f"movi r4 {ICNT_SLOT}", "sload r5 r4",                            # r5 = old count = the new index
          "mov r1 r5", "movi r6 1", "add r1 r6", "sstore r4 r1"]            # r1 = iid = old + 1
    L += [f"slot r4 {ILIST} r5", "sstore r4 r1"]
    L += _sl(BO) + ["sload r5 r4", f"slot r4 {IO} r1", "sstore r4 r5"]      # owner = the base's owner
    # gear slot = roll % GEAR_SLOTS ; rarity = the operator's tier recorded at pin time (a rare pet finds rare things)
    L += ["mov r5 r2", f"movi r6 {GEAR_SLOTS}", "divmod r5 r6", f"slot r4 {IT} r1", "sstore r4 r7"]
    L += ["mov r5 r3", f"slot r4 {IR} r1", "sstore r4 r5"]                  # r5 = rarity
    L += [f"slot r4 {IE} r1", "movi r6 0", "sstore r4 r6"]                  # not equipped
    L += _roll_affixes("r1", "r5", "r2")
    # RET the new item id. Without this the drop path ran off the end of the program, which the VM treats
    # as a revert — so every collect that actually FOUND something silently failed and paid nothing, while
    # the (far more common) no-drop path returned fine and looked healthy.
    L += ["ret r1"]
    L += ["dp_wait:", "ret r0"]
    return L
# ---- methods -------------------------------------------------------------------------------------
# build(bid, trade, builderPid)[value]: raise a building of `trade`. It costs NADO (burned, like minting)
# AND a pet born to that trade to raise it — a base is something you commit to, not something you spam.
BUILD = "\n".join(
    ["movi r5 0", "lt r5 r0", "require r5",
     f"movi r5 {_2_32}", "mov r6 r0", "lt r6 r5", "require r6"]
    + _sl(BO) + ["sload r5 r4", "nez r5", "notb r5", "require r5"]              # fresh building id
    + [f"movi r5 {NJOBS}", "mov r6 r1", "lt r6 r5", "require r6"]               # a real trade
    + ["ctx r5 value", f"movi r6 {BUILD_FEE}", "eq r5 r6", "require r5"]
    + _owned_alive("r2") + [f"slot r4 {GN} r2", "sload r5 r4", "nez r5", "require r5"]             # hatched: an egg does no work
    + _trade("r2", "r5") + ["mov r6 r1", "eq r5 r6", "require r5"]              # the builder's trade matches
    + [f"movi r4 {BURN_SLOT}", "sload r5 r4", f"movi r6 {BUILD_FEE}", "add r5 r6", "sstore r4 r5"]
    + ["ctx r5 caller"] + _sl(BO) + ["sstore r4 r5"]
    + _sl(BT) + ["sstore r4 r1"]
    + _sl(BL) + ["movi r5 1", "sstore r4 r5"]
    + _sl(BP) + ["movi r5 0", "sstore r4 r5"]
    + _sl(BSI) + ["ctx r5 cursor", "sstore r4 r5"]
    + [f"movi r4 {BCNT_SLOT}", "sload r5 r4", f"slot r6 {BLIST} r5", "sstore r6 r0",
       "movi r3 1", "add r5 r3", "sstore r4 r5", "ret r0"])

# upgrade(bid, builderPid)[value]: +1 level, which multiplies output. Banks the old level's production
# FIRST — changing the rate without settling what the building already earned would rewrite history.
def _upgrade_b():
    return "\n".join(
    _sl(BO) + ["sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
    + _sl(BL) + ["sload r5 r4", f"movi r6 {MAX_LEVEL}", "lt r5 r6", "require r5"]
    + _owned_alive("r1") + [f"slot r4 {GN} r1", "sload r5 r4", "nez r5", "require r5"]             # hatched: an egg does no work
    + _trade("r1", "r5") + _sl(BT) + ["sload r6 r4", "eq r5 r6", "require r5"]
    # price is BUILD_FEE per level of the NEW level, so each step up costs more than the last
    + _sl(BL) + ["sload r5 r4", "movi r6 1", "add r5 r6", f"movi r6 {BUILD_FEE}", "mul r5 r6",
                 "ctx r6 value", "eq r5 r6", "require r5"]
    + [f"movi r4 {BURN_SLOT}", "sload r5 r4", "ctx r6 value", "add r5 r6", "sstore r4 r5"]
    # MATERIALS, scaled by the new level. Without this, timber/stone/ore are numbers nobody ever spends and
    # every base is an island; with it a Farm needs a Sawmill and a Quarry, which is the whole base game.
    + _sl(BL) + ["sload r3 r4", "movi r5 1", "add r3 r5"]                       # r3 = the new level
    + ["mov r1 r3", f"movi r5 {UPG_TIMBER}", "mul r1 r5"] + _res_take(1, "r1")
    + ["mov r1 r3", f"movi r5 {UPG_STONE}", "mul r1 r5"] + _res_take(2, "r1")
    # ore only from level 4 up: (new_level >= 4) x UPG_ORE x new_level
    + ["mov r1 r3", "movi r5 4", "lt r1 r5", "notb r1", "mul r1 r3",
       f"movi r5 {UPG_ORE}", "mul r1 r5"] + _res_take(3, "r1")
    + _accrue()
    + _sl(BL) + ["sload r5 r4", "movi r6 1", "add r5 r6", "sstore r4 r5", "ret r5"])


UPGRADE_B = _upgrade_b()

# staff(bid, pid): put a pet to work (pid 0 clocks the current one off). Banks first, for the same reason.
# INVARIANT: one pet, one workplace (_one_job). A pet that already works elsewhere MOVES: the building it leaves is paid
# up to this block and stands empty from here on.
def _staff():
    return "\n".join(
    _sl(BO) + ["sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
    + ["mov r5 r1", "nez r5", "notb r5", "jnz r5 @st_checked"]                  # pid 0 -> nothing to check
    + _owned_alive("r1") + [f"slot r4 {GN} r1", "sload r5 r4", "nez r5", "require r5"]             # hatched: an egg does no work
    + _trade("r1", "r5") + _sl(BT) + ["sload r6 r4", "eq r5 r6", "require r5"]  # trade must match
    # _accrue needs r1 for its own bookkeeping and works on r0, so both ids are parked in scratch across the payouts
    + ["st_checked:", f"movi r4 {_sc(1)}", "sstore r4 r1", f"movi r4 {_sc(2)}", "sstore r4 r0"]
    + _accrue("st_new")
    + [f"movi r4 {_sc(1)}", "sload r1 r4"]
    + _sl(BP) + ["sload r3 r4", "mov r5 r3", "eq r5 r1", "jnz r5 @st_done"]     # already the worker: only banked
    # the building's present worker goes home
    + ["mov r5 r3", "nez r5", "notb r5", "jnz r5 @st_empty",
       f"slot r4 {WK} r3", "sload r5 r4", "eq r5 r0", "notb r5", "jnz r5 @st_gone",
       f"movi r5 {IDLE}", "sstore r4 r5", "st_gone:"]
    + _leave("st_l1")
    + ["st_empty:", "mov r5 r1", "nez r5", "notb r5", "jnz r5 @st_done"]        # clocked off: nobody comes in
    # the pet's old building, when it really is that building's worker, is paid up and left empty
    + [f"slot r4 {WK} r1", "sload r0 r4"] + _sl(BP) + ["sload r5 r4", "eq r5 r1", "notb r5", "jnz r5 @st_free"]
    + _accrue("st_old") + _leave("st_l2")
    + ["st_free:", f"movi r4 {_sc(1)}", "sload r1 r4", f"movi r4 {_sc(2)}", "sload r0 r4"]
    + _sl(BP) + ["sstore r4 r1", f"slot r4 {WK} r1", "sstore r4 r0"]
    + ["st_done:", "ret r1"])


STAFF = _staff()

# collect(bid): permissionless — anyone may settle a base, the yield always goes to its OWNER. That keeps
# a shared "collect all" possible without handing anyone else's harvest to the caller.
COLLECT = "\n".join(_accrue() + _item_drop())

# provision(pid, units): feed from the barn's own stores instead of from the wallet. This is the point of
# farming — fodder a farm produced costs nothing to use, so a working base feeds itself.
# INVARIANT: a living pet only, as in FEED. Without the check stored fodder brought back a pet that had starved or had
# been killed in a battle, after the page told its owner it was dead (2026-12-25).
PROVISION = "\n".join(
    ["movi r5 0", "lt r5 r1", "require r5"]
    + [f"slot r4 {OW} r0", "sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
    + [f"slot r4 {GN} r0", "sload r5 r4", "nez r5", "require r5"]               # hatched pets only
    + _alive_pid("r0")
    + ["ctx r5 caller", "movi r6 0"] + _res_slot("r2", "r5", "r6")              # kind 0 = fodder
    + ["sload r5 r2", "mov r6 r1", "lt r5 r6", "notb r5", "require r5"]         # enough in store
    + ["sload r5 r2", "sub r5 r1", "sstore r2 r5"]
    + [f"movi r5 {FODDER_BLOCKS}", "mul r1 r5"]                                 # units -> belly blocks
    + [f"slot r4 {FU} r0", "sload r5 r4", "add r5 r1",
       "ctx r6 cursor", f"movi r2 {BELLY_CAP}", "add r6 r2",                    # cap at cursor + BELLY_CAP
       "mov r2 r5", "lt r2 r6", "notb r2",                                      # r2 = over the cap
       "mul r6 r2", "notb r2", "mul r2 r5", "add r6 r2",
       "sstore r4 r6", "ret r6"])

# equip(itemId, pid): the Diablo half. An item's affixes are POINTS ON REAL STATS, so equipping it adds
# them to the pet's gear board and _eff_stat picks them up everywhere — the arena, the card, the previews.
# One item per gear slot per pet; the item remembers its own rolls, so unequip is exact.
EQUIP = "\n".join(
    [f"slot r4 {IO} r0", "sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
    + [f"slot r4 {IE} r0", "sload r5 r4", "nez r5", "notb r5", "require r5"]    # not already worn
    + [f"slot r4 {IRP} r0", "sload r5 r4", "nez r5", "notb r5", "require r5"]   # no reroll pending (see REROLL)
    + _owned_alive("r1")
    + [f"slot r4 {IT} r0", "sload r2 r4"]                                       # r2 = gear slot
    + [f"movi r4 {TG_GEAR}", "hash r3 <- r4 r1 r2", "sload r5 r3", "nez r5", "notb r5", "require r5"]
    + ["sstore r3 r0"]                                                          # slot -> this item
    + [f"slot r4 {IE} r0", "sstore r4 r1"]
    + [op for k in range(3) for op in
       ([f"slot r4 {IA_BASE + k} r0", "sload r5 r4", f"movi r6 {AFFIX_MUL}", "divmod r5 r6",
         "mov r6 r7",                                                           # r5 = stat idx, r6 = points
         f"movi r4 {GB_BASE}", "add r4 r5", f"movi r5 {_2_32}", "mul r4 r5", "add r4 r1",
         "sload r5 r4", "add r5 r6", "sstore r4 r5"])]
    + ["ret r0"])

# unequip(itemId): exact reverse — the item still holds the rolls that were added, so nothing drifts.
# INVARIANT: worn gear GOES WITH THE PET. Whoever owns the wearer takes the item off and keeps it, so a buyer gets the
# stats they were shown; the seller could otherwise strip the pet after the sale. Only when the wearer has no owner
# (released, or merged away) does the item go back to its recorded owner. pets.js itemsFrom mirrors this.
UNEQUIP = "\n".join(
    [f"slot r4 {IE} r0", "sload r1 r4", "nez r1", "require r1"]
    + [f"slot r4 {IE} r0", "sload r1 r4"]                                       # r1 = the wearer
    + [f"slot r4 {OW} r1", "sload r5 r4", "ctx r6 caller", "mov r3 r5", "eq r3 r6",       # r3 = the wearer is mine
       "nez r5", "notb r5", f"slot r4 {IO} r0", "sload r2 r4", "eq r2 r6", "mul r5 r2",   # ownerless and the item mine
       "add r3 r5", "require r3", "sstore r4 r6"]                               # r4 is still IO: the item is the caller's
    + [f"slot r4 {IT} r0", "sload r2 r4",
       f"movi r4 {TG_GEAR}", "hash r3 <- r4 r1 r2", "movi r5 0", "sstore r3 r5"]
    + [f"slot r4 {IE} r0", "movi r5 0", "sstore r4 r5"]
    + [op for k in range(3) for op in
       ([f"slot r4 {IA_BASE + k} r0", "sload r5 r4", f"movi r6 {AFFIX_MUL}", "divmod r5 r6",
         "mov r6 r7",
         f"movi r4 {GB_BASE}", "add r4 r5", f"movi r5 {_2_32}", "mul r4 r5", "add r4 r1",
         "sload r5 r4", "sub r5 r6", "sstore r4 r5"])]
    # INVARIANT: gear coming off ends the pet's listing and every open bid on it (see GC).
    + [f"slot r4 {GC} r1", "sload r5 r4", "movi r6 1", "add r5 r6", "sstore r4 r5",
       f"slot r4 {MP} r1", "movi r5 0", "sstore r4 r5"]
    + ["ret r0"])

# scrap(itemId): inventory management with a floor — a bag full of junk converts to essence rather than
# needing a delete button. Must be off the pet first, so scrapping can never strip a pet mid-battle.
SCRAP = "\n".join(
    [f"slot r4 {IO} r0", "sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
    + [f"slot r4 {IE} r0", "sload r5 r4", "nez r5", "notb r5", "require r5"]
    + [f"slot r4 {IR} r0", "sload r1 r4", f"movi r5 {SCRAP_ESSENCE}", "mul r1 r5"]
    + ["ctx r5 caller", "movi r6 4"] + _res_add("r5", "r6", "r1")               # kind 4 = essence
    + [f"slot r4 {IO} r0", "movi r5 0", "sstore r4 r5", "ret r1"])              # owner 0 = gone

# reroll(itemId): spend essence to re-roll an item's affixes. The Diablo half needs a way to CHASE a roll,
# or a bag of near-misses is just clutter; this is also the only sink essence has, which is what gives
# Shrines and scrapping a point. The item keeps its slot and rarity — you are re-rolling the affixes, not
# gambling for a better item — and it must be off the pet, so the gear board can never drift.
# TWO-PHASE for pacing:
#   phase 1 (irp == 0, owner, unworn, costs paid): irp = epoch(cursor) + 2. The affixes are NOT touched.
#   phase 2 (irp != 0, any caller, value 0, once cursor >= irp * EPOCH_LENGTH): the affixes are rolled from
#            salt n * 2^32 + itemId (n = IRN, then n += 1) and irp is cleared.
# A reroll call while the pin is still in the future reverts, so it neither moves the pin nor charges twice;
# equip and fuse refuse an item with a pending reroll, so the rolled points can never land on a worn item.
# #249: phase 2 rolls from the item's PUBLIC reroll counter (IRN), so the page shows what a reroll will give before
#   the fee is paid — the fee buys a known result, never a draw. The pin only paces rerolls.
# STALE PIN: once cursor >= (irp + REROLL_STALE_EPOCHS) * EPOCH_LENGTH a PAID call (value = REROLL_FEE) runs phase 1
#   again — owner, unworn, full essence + materials + fee, new irp = epoch(cursor) + 2 — exactly as a fresh reroll
#   (kept from the beacon era, when an aged-out beacon could strand the item). A value-0 call still resolves it from
#   the counter, and a paid call on a younger pin still reverts.
# INVARIANT: a re-pin costs exactly a fresh reroll and does not move the counter, so it never yields a cheaper or
# different result than resolving.
REROLL = "\n".join(
    [f"slot r4 {IRP} r0", "sload r3 r4", "mov r6 r3", "nez r6", "jnz r6 @rr_pending"]
    + ["rr_pin:"]
    + [f"slot r4 {IO} r0", "sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
    + [f"slot r4 {IE} r0", "sload r5 r4", "nez r5", "notb r5", "require r5"]
    + [f"slot r4 {IR} r0", "sload r5 r4"]                                       # r5 = rarity (kept)
    + ["mov r1 r5", f"movi r6 {REROLL_ESSENCE}", "mul r1 r6"] + _res_take(4, "r1")
    + [f"slot r4 {IR} r0", "sload r5 r4", "mov r1 r5", f"movi r6 {REROLL_TIMBER}", "mul r1 r6"] + _res_take(1, "r1")
    + [f"slot r4 {IR} r0", "sload r5 r4", "mov r1 r5", f"movi r6 {REROLL_STONE}", "mul r1 r6"] + _res_take(2, "r1")
    + [f"slot r4 {IR} r0", "sload r5 r4", "mov r1 r5", f"movi r6 {REROLL_ORE}", "mul r1 r6"] + _res_take(3, "r1")
    + ["ctx r5 value", f"movi r6 {REROLL_FEE}", "eq r5 r6", "require r5"]
    + [f"movi r4 {BURN_SLOT}", "sload r5 r4", f"movi r6 {REROLL_FEE}", "add r5 r6", "sstore r4 r5"]
    + _pin_epoch(IRP) + ["ret r5"]                                              # phase 1 returns the pin
    + ["rr_pending:"]                                                           # r3 = irp (non-zero)
    + ["ctx r5 value", "nez r5", "notb r5", "jnz r5 @rr_resolve"]               # value 0 -> phase 2
    + ["mov r5 r3", f"movi r6 {REROLL_STALE_EPOCHS}", "add r5 r6", f"movi r6 {_lib.EPOCH_LENGTH}", "mul r5 r6",
       "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]                   # paid: only a STALE pin re-pins
    + ["movi r6 1", "jnz r6 @rr_pin"]                                           # ... at full phase-1 cost
    + ["rr_resolve:"]
    + ["ctx r5 value", "nez r5", "notb r5", "require r5"]                       # phase 2 carries no value
    + [f"slot r4 {IO} r0", "sload r5 r4", "require r5"]                         # the item still exists
    + ["mov r5 r3", f"movi r6 {_lib.EPOCH_LENGTH}", "mul r5 r6",
       "ctx r6 cursor", "lt r6 r5", "notb r6", "require r6"]                   # cursor >= irp * EPOCH_LENGTH
    # salt = n * 2^32 + item, n = this item's resolved-reroll count (IRN), then n += 1 (#249). It was
    # BEACON(irp) + irp + item. INVARIANT: the paid reroll buys a result the page showed before the fee — a
    # public counter, never a beacon (pets-genes.js rerollOf).
    + [f"slot r4 {IRN} r0", "sload r2 r4", "mov r5 r2", "movi r6 1", "add r5 r6", "sstore r4 r5",
       f"movi r6 {_2_32}", "mul r2 r6", "add r2 r0"]
    + [f"slot r4 {IR} r0", "sload r5 r4"]
    + _roll_affixes("r0", "r5", "r2")
    + [f"slot r4 {IRP} r0", "movi r5 0", "sstore r4 r5", "ret r0"])

# fuse(targetId, foodId): destroy one item to lift another's rarity by a tier. This is what the flood of
# common gear is FOR. An item economy with unbounded supply and bounded demand (four slots per pet) ends
# with everything worthless and the chase over — the Diablo 3 failure. Fusing gives junk a permanent use,
# gives ore a permanent sink, and keeps a goal after a pet is fully kitted. It stops at FUSE_MAX_TIER, so
# the best gear still has to be FOUND by a rare pet: the scarcity anchor is never craftable.
FUSE = "\n".join(
    ["mov r5 r0", "eq r5 r1", "notb r5", "require r5"]                          # not the same item
    + [f"slot r4 {IO} r0", "sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
    + [f"slot r4 {IO} r1", "sload r5 r4", "ctx r6 caller", "eq r5 r6", "require r5"]
    + [f"slot r4 {IE} r0", "sload r5 r4", "nez r5", "notb r5", "require r5"]    # neither is being worn
    + [f"slot r4 {IE} r1", "sload r5 r4", "nez r5", "notb r5", "require r5"]
    # neither has a reroll pending: its cost was priced at the current tier, so a fuse must not lift it first
    + [f"slot r4 {IRP} r0", "sload r5 r4", "nez r5", "notb r5", "require r5"]
    + [f"slot r4 {IRP} r1", "sload r5 r4", "nez r5", "notb r5", "require r5"]
    + [f"slot r4 {IT} r0", "sload r5 r4", f"slot r4 {IT} r1", "sload r6 r4",
       "eq r5 r6", "require r5"]                                                # same gear slot
    + [f"slot r4 {IR} r0", "sload r3 r4", f"movi r5 {FUSE_MAX_TIER}",
       "mov r6 r3", "lt r6 r5", "require r6"]                                   # r3 = target rarity < cap
    + [f"slot r4 {IR} r1", "sload r5 r4", "mov r6 r3", "lt r5 r6", "notb r5", "require r5"]  # food >= target
    + ["ctx r5 value", f"movi r6 {FUSE_FEE}", "eq r5 r6", "require r5"]
    + [f"movi r4 {BURN_SLOT}", "sload r5 r4", f"movi r6 {FUSE_FEE}", "add r5 r6", "sstore r4 r5"]
    # Price each material into r3, re-deriving the tier from storage every time. r0/r1 hold the two items
    # and _res_take clobbers r2/r4/r5/r6 — including r2, so caching the tier there silently priced the
    # second and third materials off garbage (the whole fuse then failed).
    # INVARIANT: ESSENCE IS CHARGED HERE TOO (kind 4). It was priced (FUSE_ESSENCE, the page's "Fusing costs")
    # but left out of this loop, so the essence sink the comment above FUSE_TIMBER exists for never ran and the
    # page asked a player for essence the contract did not take (2026-12-20).
    + [op for kind, per in ((1, FUSE_TIMBER), (2, FUSE_STONE), (3, FUSE_ORE), (4, FUSE_ESSENCE)) for op in
       ([f"slot r4 {IR} r0", "sload r3 r4", "movi r5 1", "add r3 r5",
         f"movi r5 {per}", "mul r3 r5"] + _res_take(kind, "r3"))]
    + [f"slot r4 {IO} r1", "movi r5 0", "sstore r4 r5"]                         # the food item is destroyed
    + [f"slot r4 {IR} r0", "sload r5 r4", "movi r6 1", "add r5 r6", "sstore r4 r5", "ret r5"])

# ---- views ---------------------------------------------------------------------------------------
RES_OF = "\n".join(_res_slot("r3", "r0", "r1") + ["sload r3 r3", "ret r3"])
GEAR_OF = "\n".join([f"movi r4 {TG_GEAR}", "hash r3 <- r4 r0 r1", "sload r3 r3", "ret r3"])
TRADE_OF = "\n".join(_trade("r0", "r3") + ["ret r3"])
# ==== end HOMESTEAD ================================================================================

SRC = {"mint": MINT, "rebirth": REBIRTH, "feed": FEED, "transfer": TRANSFER, "name": NAME,
       "list": LIST_, "unlist": UNLIST, "buy": BUY, "offer": OFFER, "accept_offer": ACCEPT_OFFER,
       "cancel_offer": CANCEL_OFFER, "train": TRAIN, "challenge": CHALLENGE,
       "cancel_battle": CANCEL_BATTLE, "refund_battle": REFUND_BATTLE, "release": RELEASE,
       "reveal_battle": REVEAL_BATTLE,
       # homestead
       "build": BUILD, "upgrade": UPGRADE_B, "staff": STAFF, "collect": COLLECT, "provision": PROVISION,
       "equip": EQUIP, "unequip": UNEQUIP, "scrap": SCRAP, "reroll": REROLL, "fuse": FUSE,
       "res_of": RES_OF, "gear_of": GEAR_OF, "trade_of": TRADE_OF}

ABI = {
    "mint": {"args": ["petId"], "value": True},
    "hatch": {"args": ["petId"]},
    "rebirth": {"args": ["petId"], "value": True},
    "feed": {"args": ["petId"], "value": True},
    "transfer": {"args": ["petId", "to"]},
    "name": {"args": ["petId", "name"]},
    "list": {"args": ["petId", "price"]},
    "unlist": {"args": ["petId"]},
    "buy": {"args": ["petId", "gearOff"], "value": True},
    "offer": {"args": ["offerId", "petId", "gearOff"], "value": True},
    "accept_offer": {"args": ["offerId"]},
    "cancel_offer": {"args": ["offerId"]},
    "train": {"args": ["petId", "statIdx"], "value": True},
    "train_resolve": {"args": ["petId"]},
    "challenge": {"args": ["battleId", "myPet", "theirPet", "commit"], "value": True},
    "accept": {"args": ["battleId", "commit"], "value": True},
    "reveal_battle": {"args": ["battleId", "secret"]},
    "resolve_battle": {"args": ["battleId"]},
    "cancel_battle": {"args": ["battleId"]},
    "refund_battle": {"args": ["battleId"]},
    "combine": {"args": ["keepPet", "consumePet"]},
    "release": {"args": ["petId"]},
    # ---- homestead ----
    "build": {"args": ["buildingId", "trade", "builderPetId"], "value": True},
    "upgrade": {"args": ["buildingId", "builderPetId"], "value": True},
    "staff": {"args": ["buildingId", "petId"]},
    "collect": {"args": ["buildingId"]},
    "provision": {"args": ["petId", "units"]},
    "equip": {"args": ["itemId", "petId"]},
    "unequip": {"args": ["itemId"]},
    "scrap": {"args": ["itemId"]},
    "reroll": {"args": ["itemId"], "value": True},
    "fuse": {"args": ["targetItemId", "foodItemId"], "value": True},
    "res_of": {"args": ["addr", "kind"]},
    "gear_of": {"args": ["petId", "slot"]},
    "trade_of": {"args": ["petId"]},
    "_view": {
        # gn (G6): the WHOLE gene. On gen 28 it is below the field prime, so gl|gh already held all of it; on gen 29 it
        # is a 256-bit word and gl/gh are its low 64 bits only — combine's roll reads all 256 (lo32(H(gn_a + gn_b +
        # 888888))), so a page previewing it needs gn. Exposure only: the gene was always public (hash of block hashes).
        "maps": {"ow": {"field": OW, "index": "pets"}, "bh": {"field": BH, "index": "pets"},
                 "gl": {"field": GL, "index": "pets"}, "gh": {"field": GH, "index": "pets"},
                 "gn": {"field": GN, "index": "pets"},
                 "sp": {"field": SP, "index": "pets"}, "si": {"field": SI, "index": "pets"},
                 "ap": {"field": AP, "index": "pets"}, "pw": {"field": PW, "index": "pets"},
                 "fu": {"field": FU, "index": "pets"}, "tf": {"field": TF, "index": "pets"},
                 "ex": {"field": EX, "index": "pets"}, "nm": {"field": NM, "index": "pets"},
                 "th": {"field": TH, "index": "pets"}, "ti": {"field": TI, "index": "pets"},
                 "tr": {"field": TR, "index": "pets"}, "gc": {"field": GC, "index": "pets"}, "mp": {"field": MP, "index": "pets"},
                 "wins": {"field": WINS, "index": "pets"}, "loss": {"field": LOSS, "index": "pets"},
                 "ob": {"field": OB, "index": "offers"}, "op": {"field": OP_, "index": "offers"},
                 "ov": {"field": OV, "index": "offers"}, "os": {"field": OS, "index": "offers"}, "ogc": {"field": OGC, "index": "offers"},
                 "bo": {"field": BO, "index": "bases"}, "bt": {"field": BT, "index": "bases"},
                 "bl": {"field": BL, "index": "bases"}, "bp": {"field": BP, "index": "bases"},
                 "wk": {"field": WK, "index": "pets"},   # the building the pet works at (see _one_job)
                 "bsi": {"field": BSI, "index": "bases"},
                 "bdp": {"field": BDP, "index": "bases"}, "bdr": {"field": BDR, "index": "bases"},
                 # #249: the public counters the next find / reroll roll from, so the page previews both before a call
                 "bdn": {"field": BDN, "index": "bases"}, "irn": {"field": IRN, "index": "items"},
                 "io": {"field": IO, "index": "items"}, "it": {"field": IT, "index": "items"},
                 "ir": {"field": IR, "index": "items"}, "ie": {"field": IE, "index": "items"},
                 "irp": {"field": IRP, "index": "items"},
                 "wa": {"field": WA, "index": "battles"}, "wb": {"field": WB, "index": "battles"},
                 "wo": {"field": WO, "index": "battles"},
                 "ws": {"field": WS, "index": "battles"}, "wp": {"field": WP, "index": "battles"},
                 "wh": {"field": WH, "index": "battles"}, "wn": {"field": WN, "index": "battles"},
                 "ww": {"field": WW, "index": "battles"}, "wd": {"field": WD, "index": "battles"},
                 # commit-reveal battles (wm == 1): commitments, revealed secrets + flags, deadline
                 "wm": {"field": WM, "index": "battles"}, "wrd": {"field": WRD, "index": "battles"},
                 "wc1": {"field": WC1, "index": "battles"}, "wc2": {"field": WC2, "index": "battles"},
                 "wx1": {"field": WX1, "index": "battles"}, "wx2": {"field": WX2, "index": "battles"},
                 "wr1": {"field": WR1, "index": "battles"}, "wr2": {"field": WR2, "index": "battles"}},
        "indexes": {"pets": {"cnt": 0, "list": PLIST}, "offers": {"cnt": OCNT_SLOT, "list": OLIST},
                    "bases": {"cnt": BCNT_SLOT, "list": BLIST}, "items": {"cnt": ICNT_SLOT, "list": ILIST},
                    "battles": {"cnt": WCNT_SLOT, "list": WLIST}},
        "addr": ["ow", "nm", "ob", "bo", "io", "wo"],
        "board": {"name": "tb", "base": TB_BASE, "cells": 10, "stride": 10, "index": "pets"},
        # gear points per stat (parallel to tb) and each item's three rolled affixes
        "board2": {"name": "gb", "base": GB_BASE, "cells": 10, "stride": 10, "index": "pets"},
        "board3": {"name": "ia", "base": IA_BASE, "cells": 3, "stride": 3, "index": "items"},
        # #249: training progress per stat (parallel to tb) — the bar the page fills toward TRAIN_STEP
        "board4": {"name": "tp", "base": TP_BASE, "cells": 10, "stride": 10, "index": "pets"},
    },
}

# the ROLL TABLE (RT_BASE) to the page: r555 (tier), r777 (species), r1000..r1009 (base stats), r7000 (coat), r9000
# (shiny). On gen 29 the page reads a pet's traits from here, never from its gene — the gene's rolls are the contract's
# state there (and the browser could not re-derive them: the contract exposes only 64 of the gene's 256 bits as gl/gh).
ABI["_view"]["maps"].update({f"r{c}": {"field": _rt(c), "index": "pets"} for c in ROLL_OFFSETS})


def build():
    src = dict(SRC)
    src["hatch"] = "\n".join(_hatch())
    src["train_resolve"] = "\n".join(_train_resolve())
    src["resolve_battle"] = "\n".join(_resolve_battle())
    src["accept"] = "\n".join(_accept())
    src["combine"] = "\n".join(_combine())
    # C2 (security review 2026-09-23): every id-taking method refuses an id >= 2^32 before touching a slot;
    # see _lib.id_guard. The ABI, the field layout and every honest call are unchanged.
    ID_GUARDS = {**{m: ["r0"] for m in ("hatch", "rebirth", "feed", "transfer", "name", "list", "unlist", "buy", "accept_offer", "cancel_offer", "train", "train_resolve", "accept", "resolve_battle", "cancel_battle", "refund_battle", "reveal_battle", "collect", "provision", "unequip", "scrap", "reroll", "trade_of")}, "offer": ["r1"], "challenge": ["r1", "r2"], "build": ["r2"], "upgrade": ["r0", "r1"], "staff": ["r0", "r1"], "equip": ["r0", "r1"], "fuse": ["r0", "r1"]}
    return zkvmasm.assemble_contract(_lib.value_free(_lib.guard_ids(src, ID_GUARDS), ABI))  # #249: NADO sent to a method that takes none is refunded


# ---- reroll carry (tools/alphanet6_carryforward.carry_policy, doc/stwo-migration.md §6.2) ------------------------
CARRY_PIN_FLOOR = 2           # the first new-chain block (and beacon epoch) a re-pinned roll may read


def _carry_view(storage):
    slots = {str(k): v for k, v in ((storage or {}).get("slots") or {}).items()}

    def get(f, k):
        return int(slots.get(str((f << 32) + k), 0))

    def ids(cnt_slot, lst):
        return [int(slots.get(str((lst << 32) + i), 0)) for i in range(int(slots.get(str(cnt_slot), 0)))]
    return slots, get, ids


def _bank_at_tip(storage, tip):
    """The slots with every building's unbanked production paid to its owner at the old chain's `tip`, by the
    contract's OWN _accrue run in the VM at cursor = tip — exactly what a permissionless collect() at the tip pays,
    without its find roll (that pin is carried by carry_rebase: running it here would resolve a find against a beacon
    that is already visible). Afterwards every since-block is `tip`, so carry_rebase's shift to 0 drops nothing.
    WHY (2026-10-28, the v2 -> v2 carry tests): carry_rebase shifted the since-block to max(0, since - tip) = 0 with
    nothing banked, so the (tip - since) blocks a staffed building had earned before the tip — up to ACCRUE_CAP — were
    lost to its owner. The carry carries everything.
    INVARIANT: the yield is never re-derived in Python here; a change to _accrue is the change the carry applies."""
    from execnode import zkvm2, zkvmasm
    slots, _, ids = _carry_view(storage)
    st = {int(k): int(v) for k, v in slots.items()}
    code = zkvmasm.assemble_contract({"accrue": "\n".join(_accrue() + ["ret r0"])})
    for bid in ids(BCNT_SLOT, BLIST):
        ok, _, st, _ = zkvm2.run(code, "accrue", 0, [bid], st, cursor=tip)
        if not ok:
            raise ValueError(f"pets carry_rebase: building {bid}'s production could not be banked at the tip")
    return {str(k): int(v) for k, v in st.items()}


def _carry_pins(storage, tip):
    """Classify every pending roll against the old chain's `tip`: (blockers, visible_unresolvable).

    A pin whose randomness is NOT YET MINED at the tip (a block pair h, h+1 with h + 1 > tip; a beacon epoch above the
    tip's epoch) is re-pinned onto the new chain — nobody has seen its outcome. A pin whose outcome IS visible at the
    tip must not be re-pinned: that hands its owner a free re-roll of a result they already saw and chose not to
    resolve (review 2026-10-11 — an unhatched egg with a bad gene, a failed training session). Such a pin is:
      * a BLOCKER while ANY caller can resolve it on the old chain — hatch, train_resolve, resolve_battle /
        refund_battle, collect and a value-0 reroll are all permissionless, so the operator clears them and runs the
        carry again; nobody can hold the carry hostage with a pin only its owner could move;
      * otherwise (its hashes or beacon have left retention, so no third party can resolve it) it takes the
        contract's own stale outcome where one exists — a training session lapses (TH = 0: train() forfeits a stale
        session's fee) — and the rest (an egg whose gene blocks aged out, an item pin whose beacon aged out) re-pin,
        a gain bounded by the fee the owner could have paid for the same re-roll (REBIRTH_FEE / a paid reroll).
    `tip` None: the visibility rules cannot be applied, so no pin is reported (exec_genesis_doc always passes it).
    #249: a gene is H(pid), training fills a counter, finds and rerolls read public counters, so no pin made after the
    upgrade reads the chain's randomness and re-pinning cannot change its outcome; these rules stay because they are
    conservative and still right for a pin written before it."""
    if tip is None:
        return [], set()
    from protocol import EPOCH_LENGTH
    from execnode.state import _BLOCKHASH_RING, _BEACON_RETENTION_EPOCHS
    tip = int(tip)
    etip = tip // EPOCH_LENGTH
    _slots, get, ids = _carry_view(storage)
    kept_hashes = lambda h: h > tip - _BLOCKHASH_RING          # the exec block-hash ring still holds h (and h + 1)
    blockers, lapse = [], set()
    for pid in ids(0, PLIST):
        bh, th = get(BH, pid), get(TH, pid)
        alive = get(FU, pid) >= tip
        if get(OW, pid) and not get(GN, pid) and bh and bh + 1 <= tip and alive and kept_hashes(bh):
            blockers.append(f"egg {pid}: its gene blocks are mined - hatch({pid}) (permissionless)")
        if th and th + 1 <= tip:
            if kept_hashes(th):
                blockers.append(f"pet {pid}: its training roll is mined - train_resolve({pid}) (permissionless)")
            else:
                lapse.add((TH, pid))
    for bid in ids(WCNT_SLOT, WLIST):
        wh = get(WH, bid)
        if get(WN, bid) == 2 and not get(WM, bid) and wh and wh + 1 <= tip:
            blockers.append(f"battle {bid}: its seed blocks are mined - resolve_battle({bid}) or refund_battle({bid})")
    for bid in ids(BCNT_SLOT, BLIST):
        dp = get(BDP, bid)
        if dp and dp <= etip:
            blockers.append(f"building {bid}: its find beacon is final - collect({bid}) (permissionless)")
    for iid in ids(ICNT_SLOT, ILIST):
        rp = get(IRP, iid)
        if rp and rp <= etip and get(IO, iid) and rp >= etip - _BEACON_RETENTION_EPOCHS:
            blockers.append(f"item {iid}: its reroll beacon is final - reroll({iid}) with value 0 (permissionless)")
    return blockers, lapse


def carry_in_flight(storage, tip=None):
    """Why this contract cannot cross a reroll yet ([] = it can): a pending roll whose outcome is already visible at
    the old chain's `tip` and that any caller can still resolve there (see _carry_pins)."""
    return _carry_pins(storage, tip)[0]


def carry_rebase(storage, tip):
    """This contract's storage, moved onto a new chain whose block 0 stands where the old chain's `tip` stood.

    Every stored HEIGHT shifts by `tip` so what is left of it is left on the new chain: fed-until, exhausted-until, a
    building's since-block and a battle's reveal deadline (a value already passed becomes 0, or 1 for a deadline that
    must stay set). A pending roll whose randomness is not yet mined at the tip — a hatch (bhash(bh)), a training
    session (bhash(th)), a legacy battle (bhash(wh)), a building's find (BEACON(bdp)), a paid item reroll
    (BEACON(irp)) — is re-pinned to the new chain's block / beacon epoch CARRY_PIN_FLOOR at the earliest: that value
    does not exist when the carry is built, so nobody can know or choose an outcome. A pin whose outcome is already
    visible is NOT re-pinned (_carry_pins): it blocks the carry, or takes the contract's stale outcome.

    INVARIANT: every value written is an INT, because exec_root.kv_projection commits only int-valued slots at their
    slot positions (anything else becomes a KVX record) while settlement_sparse.sparse_projection int()s every slot —
    a string here made the carried genesis root unprovable (review 2026-10-11).
    INVARIANT: only (field, id) slots found through the contract's own indexes are touched — pets (cnt 0, PLIST),
    battles (cnt WCNT_SLOT, WLIST), buildings (cnt BCNT_SLOT, BLIST), items (cnt ICNT_SLOT, ILIST) — because hashed
    keys (resource balances, gear) are 256-bit hash words whose high bits could fall in a height field's range."""
    from protocol import EPOCH_LENGTH
    tip = int(tip)
    etip = tip // EPOCH_LENGTH
    blockers, lapse = _carry_pins(storage, tip)
    if blockers:
        # carry_policy never rebases a blocked contract; refusing here keeps a direct caller from re-rolling them
        raise ValueError("pets carry_rebase: visible pins must be resolved first: " + "; ".join(blockers))
    slots, get, ids = _carry_view({"slots": _bank_at_tip(storage, tip)})

    def put(f, k, v):
        key = str((f << 32) + k)
        if key in slots or v:
            slots[key] = int(v)

    shift = lambda v: max(0, v - tip)
    pin_h = lambda v: max(CARRY_PIN_FLOOR, v - tip) if v else 0
    pin_e = lambda v: max(CARRY_PIN_FLOOR, v - etip) if v else 0
    for pid in ids(0, PLIST):
        put(BH, pid, pin_h(get(BH, pid)))
        put(FU, pid, shift(get(FU, pid)))
        put(EX, pid, shift(get(EX, pid)))
        put(TH, pid, 0 if (TH, pid) in lapse else pin_h(get(TH, pid)))
    for bid in ids(WCNT_SLOT, WLIST):
        put(WH, bid, pin_h(get(WH, bid)))
        if get(WRD, bid):
            put(WRD, bid, max(1, get(WRD, bid) - tip))
    for bid in ids(BCNT_SLOT, BLIST):
        put(BSI, bid, shift(get(BSI, bid)))
        put(BDP, bid, pin_e(get(BDP, bid)))
    for iid in ids(ICNT_SLOT, ILIST):
        put(IRP, iid, pin_e(get(IRP, iid)))
    out = dict(storage or {})
    out["slots"] = slots
    return out

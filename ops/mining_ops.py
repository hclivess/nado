"""
mining_ops.py — producer selection for both lanes + the commit-reveal RANDAO beacon.

Pure, deterministic, integer-only functions, so a browser can reproduce them. The callers that feed
them from chain state are block_ops (registries, beacon, header) and transaction_ops (duty txs).

Design:
  - Sybil cost = locked refundable BOND, not a public IP. Selection weight is SPLIT-NEUTRAL:
    shares = bonded // B_MIN, linear in stake — sharding capital across many addresses gives
    exactly zero advantage and merging it gives none either (no per-identity cap since 2026-08-25:
    the old one was per KEY and only ever bound honest single-key miners).
  - Randomness = a commit-reveal RANDAO beacon contributed by always-on bonded participants and
    CHAINED with the previous beacon, so it cannot be ground by the previous producer (the
    grindable parent_block_hash seed — audit M6 — is abandoned) and a single withholder gets at
    most one bit of influence. Entry (bond) must be
    committed BEFORE the epoch beacon is revealed, which also kills just-in-time bond grinding.
  - A signature is NEVER used as the randomness: a signer can produce many valid ones for the same
    message and would grind them. Signing only authenticates the reveal.
"""
from hashing import blake2b_hash
from protocol import DOMAIN_RANDAO_COMMIT, DOMAIN_RANDAO_BEACON
from protocol import (B_MIN, EPOCH_LENGTH, FIDELITY_CAP, BOND_RAMP_EPOCHS,
                      K_OPEN, OPEN_BASE_FLOOR, OPEN_FID_BONUS, KIND_SHARE_NUM, KIND_SHARE_DEN, KIND_FULL_OTHERS,
                      KIND_WEIGHT_SCALE, GROUP_SHARE_NUM, GROUP_SHARE_DEN, kind_cap_live)


def epoch_of(block_number: int) -> int:
    """epoch index of a block height (heights are grouped into EPOCH_LENGTH-slot epochs)"""
    return block_number // EPOCH_LENGTH


def selection_shares(bonded: int, fidelity=None) -> int:
    """Split-neutral, linear selection weight for a bonded identity.

    shares = bonded // B_MIN  (0 if under the minimum bond).
    Optional fidelity ramp (anti-whale time dimension): a newcomer's weight ramps linearly to
    full over FIDELITY_CAP epochs of continuous presence, so an instant whale cannot buy its
    full proportional share on day one. fidelity=None disables the ramp (full weight)."""
    if bonded < B_MIN:
        return 0
    shares = bonded // B_MIN
    if fidelity is not None and fidelity < FIDELITY_CAP:
        shares = shares * fidelity // FIDELITY_CAP
    return shares


def total_shares(registry: dict) -> int:
    """Total selection weight of a registry WITH the fidelity ramp applied — the size of the
    draw space select_producer partitions. Contrast total_bonded_shares, which deliberately
    EXCLUDES the ramp because fork weight must not drift with presence."""
    return sum(selection_shares(info["bonded"], info.get("fidelity")) for info in registry.values())


def total_bonded_shares(bonded_registry: dict) -> int:
    """Fork-choice CHAIN-WEIGHT contribution of one block (#16/#17 step 2): the TOTAL bonded selection
    capacity of the registry as-of-the-block's-PARENT, summed as pure committed stake (NO fidelity
    ramp) so it is a stable, grind-proof, integer measure. Per identity: bonded//B_MIN (linear, no
    per-identity cap). Deliberately the TOTAL registry weight, NOT the slot winner's share —
    that makes cumulative_weight BEACON-INDEPENDENT (a proposer cannot grind the beacon to inflate
    fork weight) and removes any self-bond-on-a-private-fork leverage. Browser-reproducible (integer
    only). fidelity is intentionally excluded so the weight does not drift with presence ramps."""
    return sum(selection_shares(info.get("bonded", 0)) for info in bonded_registry.values())


def block_fork_weight(bonded_registry: dict, block_number: int) -> int:
    """The per-block cumulative_weight increment: total_bonded_shares as-of-parent PLUS 1. The +1
    height term keeps cumulative_weight STRICTLY increasing even with an EMPTY bonded registry —
    the shares-only rule froze the weight network-wide when the B_MIN raise de-qualified every
    bond, fork-choice collapsed to the lowest-hash tie-break, and a stalled node whose tip hash
    sorted low considered ITSELF canonical forever (live wedge, 2026-07-05; fixed by the
    relaunch-3 reset). Pure longest-chain while nothing is bonded, stake-dominated once bonding
    is live (shares >> 1). CONSENSUS: the result is committed inside the block-hash preimage and
    re-verified as-of-parent — every construction/rebuild/verify site must use THIS function,
    never total_bonded_shares directly. block_number is kept for call-site stability."""
    return total_bonded_shares(bonded_registry) + 1


def select_producer(registry: dict, beacon: str, slot: int):
    """Deterministic split-neutral weighted draw of the producer for `slot`.

    registry: {address: {"bonded": int, "fidelity": int|absent}}
    beacon:   the epoch RANDAO beacon (hex string)
    Returns the winning address, or None if no eligible bonded identity exists.
    Integer-only and canonical (addresses walked in sorted order) so every node and a browser
    client compute the identical winner."""
    weighted = []
    total = 0
    for address in sorted(registry):
        shares = selection_shares(registry[address]["bonded"], registry[address].get("fidelity"))
        if shares > 0:
            weighted.append((address, shares))
            total += shares
    if total == 0:
        return None

    draw = int(blake2b_hash([beacon, slot]), 16) % total
    cumulative = 0
    for address, shares in weighted:
        cumulative += shares
        if draw < cumulative:
            return address
    return weighted[-1][0]  # unreachable (draw < total), defensive


# --- commit-reveal RANDAO beacon ---------------------------------------------------------

def beacon_commitment(reveal_secret: str) -> str:
    """commitment published in the commit phase; binds the secret without revealing it"""
    return blake2b_hash([DOMAIN_RANDAO_COMMIT, reveal_secret])


def verify_reveal(commitment: str, reveal_secret: str) -> bool:
    """Reveal-phase check: the secret hashes back to the commitment published in the commit
    phase. Because the commitment was fixed BEFORE the epoch beacon existed, a revealer's only
    remaining freedom is to withhold (one bit) — it cannot substitute a new secret."""
    return beacon_commitment(reveal_secret) == commitment


def compute_beacon(prev_beacon: str, revealed_secrets: list) -> str:
    """Combine the revealed secrets for an epoch into the next beacon, CHAINED with the previous
    beacon so a single party cannot dictate the outcome. Secrets are sorted for determinism;
    withheld (committed-but-not-revealed) secrets are simply absent here. With zero reveals the beacon still advances deterministically off
    prev_beacon (liveness), at the cost of that one epoch being lower-entropy."""
    return blake2b_hash([DOMAIN_RANDAO_BEACON, prev_beacon, sorted(revealed_secrets)])


# --- two-lane selection: OPEN (free) lane + BONDED (stake) lane -------------------------------

def lane_of(slot: int, beacon: str) -> str:
    """Which lane owns this slot: "open" or "bonded".

    The EPOCH_LENGTH slots of an epoch are split by a beacon-keyed permutation: the K_OPEN slots
    whose blake2b([beacon,"lane",j]) rank lowest are OPEN, the rest are BONDED. Because the split
    is a permutation of slot INDICES — not a per-identity weight — the open lane is EXACTLY K_OPEN
    slots/epoch no matter how many identities register, so a zero-capital Sybil/botnet can never
    win more than OPEN_BPS of blocks. Integer-only and canonical (browser-reproducible)."""
    i = slot % EPOCH_LENGTH
    order = sorted(range(EPOCH_LENGTH), key=lambda j: (int(blake2b_hash([beacon, "lane", j]), 16), j))
    return "open" if i in order[:K_OPEN] else "bonded"


def open_shares(fidelity, epoch=None) -> int:
    """OPEN-lane selection weight for a registered, present identity: a flat floor every newcomer
    gets (so a zero-coin miner is ALWAYS winnable, never scaled to 0) plus a diligence bonus that
    ramps to full over FIDELITY_CAP epochs of continuous presence. Range OPEN_BASE_FLOOR ..
    OPEN_BASE_FLOOR+OPEN_FID_BONUS (2..10). NOT money-weighted — this lane is capital-FREE, so no
    whale can buy advantage in it. `epoch` is accepted (and ignored) so every caller keeps one signature:
    gen 24 used it for probation (weight 1 until the first renewal), retired at gen 25 — an identity is an
    attested device now, so the curve is the same clean line at every fidelity level from the first lease."""
    f = 0 if fidelity is None or fidelity < 0 else fidelity
    return OPEN_BASE_FLOOR + min(f, FIDELITY_CAP) * OPEN_FID_BONUS // FIDELITY_CAP


def _bonded_shares(info: dict) -> int:
    """bonded-lane weight of one registry entry: split-neutral linear shares incl. fidelity ramp"""
    return selection_shares(info["bonded"], info.get("fidelity"))


def bond_ramp_weight(base_shares: int, bond_since, epoch: int) -> int:
    """Ramp a bonded identity's PRODUCER-selection weight from 0 -> full `base_shares` over BOND_RAMP_EPOCHS,
    by stake-weighted bond age: tenure = epoch - bond_since (bond_since 0/None = fully aged). Integer,
    deterministic, monotonic. This is applied ONLY in the producer draw (select_producer_two_lane) — never in
    total_bonded_shares — so a sudden whale cannot control the very next epoch, yet fork-choice weight and the
    FFG/settlement quorum stay ramp-free (finality is never made tenure-dependent). See doc/takeover-resistance.md."""
    if base_shares <= 0:
        return 0
    if bond_since is None:                       # unset => genesis-seeded / pre-existing stake => fully aged
        return base_shares
    tenure = epoch - bond_since
    if tenure >= BOND_RAMP_EPOCHS:
        return base_shares
    if tenure <= 0:
        return 0
    return base_shares * tenure // BOND_RAMP_EPOCHS


def open_lane_draw_registry(open_registry: dict, slot: int) -> dict:
    """The registry the OPEN-lane draw runs over: the whole attested registry, staked or not — one device, one slot.
    (Gen 25 excluded stakers between OPEN_LANE_EXCLUDE_BONDED_HEIGHT and OPEN_LANE_EXCLUDE_RETIRE_HEIGHT; both gates
    were 0 / 1 from generation 26 on, so the filter never ran and was deleted — protocol.py "THE SAVINGS LANE IS
    PLAIN STAKE".) Returns its argument itself, never a copy.
    INVARIANT: this is the ONE place the open draw would filter; /mining_status mirrors it through the same function,
    so `open_excluded_bonded` follows automatically and must never be recomputed at a call site."""
    return open_registry


def bonded_producer_registry(bonded_registry: dict, open_registry: dict, slot: int) -> dict:
    """The registry the bonded PRODUCER draw runs over: the raw bonded registry, weight = stake — no device filter, no
    pools, no cap, no curve. (Gen 25 shaped it with BOND_DEVICE_CAP_HEIGHT, BOND_WEIGHT_CURVE_HEIGHT, POOL_HEIGHT and
    their retire gates; from generation 26 on every one of them resolved to "plain stake" for every slot, so the
    shaping was deleted — protocol.py "THE SAVINGS LANE IS PLAIN STAKE".) Returns its argument itself, never a copy.
    INVARIANT: the draw, the wallet's /mining_status and the tests all call this one function — never re-filter the
    bonded registry at a call site."""
    return bonded_registry


def _bonded_ramped_weight(epoch: int):
    """Weight function (closure over the draw's epoch) for the ramped bonded producer draw."""
    return lambda info: bond_ramp_weight(_bonded_shares(info), info.get("bond_since"), epoch)


def open_weight(info: dict, epoch=None) -> int:
    """THE open-lane weight of one registry entry: open_shares of its fidelity, or 0 while it is SEASONING a new phone key
    (protocol.PHONE_KEY_SEASON_HEIGHT; account_ops.get_open_registry marks it). ONE function for the consensus draw and
    every display of it (block_ops.mining_status) — a wallet estimate that ignored seasoning would promise blocks the
    draw never gives."""
    if info.get("seasoning"):
        return 0
    return open_shares(info.get("fidelity"), epoch)


def kind_limit(weights: dict, kinds: dict):
    """The kind that holds more than its share of `weights` ({address: weight}, {address: kind}), as
    (kind, num, den): its members' weights are to be multiplied by num / den. None when no kind is over the limit.

    protocol.py "NO KIND OF DEVICE TAKES MORE THAN TWO THIRDS". One formula for every kind: with O the weight of all the
    OTHER kinds, n how many identities they have and m = min(n, KIND_FULL_OTHERS), the others are kept m / (3 *
    KIND_FULL_OTHERS) of the whole. At most one kind can hold over two thirds, so one pass settles it. Integers only."""
    by_kind, count = {}, {}
    for address, w in weights.items():
        if w > 0:
            k = kinds.get(address) or "other"
            by_kind[k] = by_kind.get(k, 0) + w
            count[k] = count.get(k, 0) + 1
    if len(by_kind) < 2:
        return None                 # LIVENESS: one kind alone has nobody to share with
    # a tie at the top cannot be over the limit, so which of two equals `max` returns never matters; sorted all the same
    top = max(sorted(by_kind), key=by_kind.get)
    others = sum(by_kind.values()) - by_kind[top]
    m = min(sum(count.values()) - count[top], KIND_FULL_OTHERS)
    full = KIND_SHARE_DEN * KIND_FULL_OTHERS
    kept = m * (KIND_SHARE_DEN - KIND_SHARE_NUM)          # the others' part, out of `full`
    num, den = others * (full - kept), kept * by_kind[top]
    return (top, num, den) if num < den else None


def group_limited(weights: dict, groups: dict):
    """`weights` in units of 1 / KIND_WEIGHT_SCALE with no certificate group over a third of them, or None when none is.

    protocol.py "NO CERTIFICATE GROUP TAKES MORE THAN A THIRD". An address without a group is one of its own and never
    cut. At most two groups can hold over a third each. With R the weight outside the heaviest k groups, m = min(how many
    identities that is, KIND_FULL_OTHERS) and F = KIND_FULL_OTHERS, the limit is
        k = 1: R * (3F - 2m) / 2m       when the second group is within it, else
        k = 2: R * (3F - m) / 2m        when the second group is over it, else
        the second group's own weight   (the heaviest is never cut below a group that is not cut)
    which at m = F is a third of what is then the whole. Integers only; equal groups get equal limits."""
    held, count = {}, {}
    for address, w in weights.items():
        g = groups.get(address) or (address,)          # a tuple can never equal a group's name
        if w > 0:
            held[g] = held.get(g, 0) + w
            count[g] = count.get(g, 0) + 1
    named = sorted((g for g in held if isinstance(g, str)), key=lambda g: (-held[g], -count[g], g))
    if not named or len(held) < 2:
        return None                 # LIVENESS: one group alone has nobody to share with
    total, n = sum(held.values()), sum(count.values())
    full = GROUP_SHARE_DEN * KIND_FULL_OTHERS

    def limit(k):
        """The k-group limit as (num, den), or None when nobody is outside the k groups."""
        m = min(n - sum(count[g] for g in named[:k]), KIND_FULL_OTHERS)
        rest = total - sum(held[g] for g in named[:k])
        return (rest * (full - (GROUP_SHARE_DEN - k * GROUP_SHARE_NUM) * m), 2 * m) if m else None

    num, den = limit(1)
    second = held[named[1]] if len(named) > 1 else 0
    if second * den > num:
        two = limit(2)
        num, den = two if two and second * two[1] > two[0] else (second, 1)
    over = {g for g in named[:2] if held[g] * den > num}
    if not over:
        return None
    return {a: (max(1, w * KIND_WEIGHT_SCALE * num // (den * held[groups[a]])) if w > 0 and groups.get(a) in over
                else w * KIND_WEIGHT_SCALE) for a, w in weights.items()}


def share_limited(weights: dict, kinds: dict, groups: dict = None) -> dict:
    """`weights` with no certificate group over its share (group_limited; `groups` = {address: group}, given only from
    protocol.DEVICE_GROUP_CAP_HEIGHT) and then no kind of device over its share (kind_limit). Unchanged when none is. When
    one is, every weight is in units of 1 / KIND_WEIGHT_SCALE and the limited ones are cut, at least 1 each: the rule
    refuses nobody. The unit is applied ONCE, by whichever limit cuts first. The kind limit runs last on purpose: it
    shrinks one kind, which can only lower its own groups' part, while the other kinds together stay within a third.
    INVARIANT: the open draw, the dividend's weights, the live /get_open_weights and mining_status all call THIS; a
    second reading of the rule anywhere would show a wallet a share the chain does not pay."""
    cut = group_limited(weights, groups) if groups else None
    unit = KIND_WEIGHT_SCALE if cut is None else 1
    weights = weights if cut is None else cut
    limit = kind_limit(weights, kinds)
    if limit is None:
        return weights
    kind, num, den = limit
    return {a: (max(1, w * unit * num // den) if w > 0 and (kinds.get(a) or "other") == kind
                else w * unit) for a, w in weights.items()}


def open_lane_weights(registry: dict, epoch: int, seasoned: bool = True) -> dict:
    """{address: weight} of the open lane's draw at `epoch`: open_weight per identity, then the share limits per kind of
    device and per certificate group (share_limited) from their gates. `seasoned=False` is the liveness fallback that counts identities still
    seasoning a phone key."""
    weights = {a: (open_weight(i, epoch) if seasoned else open_shares(i.get("fidelity"), epoch))
               for a, i in registry.items()}
    if not kind_cap_live(epoch):
        return weights
    return share_limited(weights, *registry_labels(registry))


def registry_labels(registry: dict) -> tuple:
    """({address: kind}, {address: certificate group}) of an open registry, for share_limited. INVARIANT: an entry
    carries `group` only from protocol.DEVICE_GROUP_CAP_HEIGHT (account_ops.get_open_registry), so below it the second is
    empty and only the kind limit applies."""
    return ({a: i.get("kind") for a, i in registry.items()},
            {a: i["group"] for a, i in registry.items() if i.get("group")})


def _weighted_draw(registry: dict, weight_fn, beacon: str, slot: int):
    """Deterministic weighted draw shared by both lanes: walk addresses in canonical SORTED order,
    accumulate integer weights, pick the band the beacon/slot hash lands in. Returns the winning
    address, or None if no positive-weight identity exists. Identical on every node + browser."""
    weighted = []
    total = 0
    for address in sorted(registry):
        w = weight_fn(registry[address])
        if w > 0:
            weighted.append((address, w))
            total += w
    if total == 0:
        return None
    draw = int(blake2b_hash([beacon, slot]), 16) % total
    cumulative = 0
    for address, w in weighted:
        cumulative += w
        if draw < cumulative:
            return address
    return weighted[-1][0]  # unreachable (draw < total), defensive


def duty_committee(bonded_registry: dict, beacon: str, epoch: int) -> dict:
    """DUTY COMMITTEE (doc/consensus-aggregation.md): {address: seats} for epoch `epoch` —
    DUTY_COMMITTEE_SEATS independent stake-weighted draws (with replacement) keyed
    (beacon, "duty:<epoch>:<seat>"), the same deterministic weighted-draw discipline as producer
    selection (sorted addresses, integer cumulative bands), so every node derives the identical
    committee from committed parent state. Expected seats are proportional to selection shares;
    FFG quorum counts SEATS, so the committee quorum converges on the stake quorum. Empty
    registry -> {} (no committee, nothing justifies — same fail-closed shape as selection)."""
    from protocol import DUTY_COMMITTEE_SEATS
    cumulative, total = [], 0
    for address in sorted(bonded_registry):
        w = selection_shares(bonded_registry[address]["bonded"])
        if w > 0:
            total += w
            cumulative.append((total, address))
    if total == 0:
        return {}
    seats = {}
    for i in range(DUTY_COMMITTEE_SEATS):
        draw = int(blake2b_hash([beacon, f"duty:{int(epoch)}:{i}"]), 16) % total
        lo, hi = 0, len(cumulative) - 1
        while lo < hi:                                   # first band with cumulative > draw
            mid = (lo + hi) // 2
            if draw < cumulative[mid][0]:
                hi = mid
            else:
                lo = mid + 1
        addr = cumulative[lo][1]
        seats[addr] = seats.get(addr, 0) + 1
    return seats


def select_producer_two_lane(open_registry: dict, bonded_registry: dict, beacon: str, slot: int):
    """The live two-lane producer selector. Returns the winning address, or None if the slot is
    skipped (no eligible producer).

    lane_of(slot) decides which registry is drawn. Empty-lane policy for Sybil safety + bootstrap liveness:
      - OPEN slot, open lane empty     -> fall back to the BONDED lane (only ever lets the safe
        capital lane over-produce; never a Sybil risk).
      - BONDED slot, bonded lane NON-empty but draw fails -> SKIP (never leak a bonded slot to the free
        lane while stake exists — that would break the OPEN_BPS Sybil ceiling).
      - BONDED slot, bonded lane TOTALLY EMPTY -> fall back to OPEN. There is no capital lane to protect
        (zero stake), so the ceiling is moot; without this a no-premine chain (empty bonded at genesis) —
        or one where every validator unbonded — HALTS at the first bonded slot (a height can't be skipped).
        The instant ANY stake bonds, bonded slots return to the bonded lane and the ceiling re-applies.
    The winner is credited by ADDRESS, so it need not be online (a relay builds the block for it)."""
    bonded_weight = _bonded_ramped_weight(slot // EPOCH_LENGTH)   # tenure ramp for the sudden-whale brake
    # the draw registry (mining_ops.bonded_producer_registry: plain stake); the `bonded_registry` argument keeps its
    # meaning for the empty-lane policy below and for fork weight.
    draw_registry = bonded_producer_registry(bonded_registry, open_registry, slot)
    def _bonded_draw():
        """Bonded-lane draw with the tenure ramp applied, plus a deterministic un-ramped
        fallback: if EVERY bonded identity is still ramping (total ramped weight 0) the
        ramp has no established set to protect, so redraw un-ramped rather than stall —
        the whale brake must never cost liveness. Same result on every node."""
        w = _weighted_draw(draw_registry, bonded_weight, beacon, slot)
        # LIVENESS: the ramp must never STALL the chain. If every bonded identity is still ramping (total
        # ramped weight 0) but the registry is NON-empty, fall back to the un-ramped draw so a block is still
        # produced. Deterministic (same on every node). This only fires when NO aged validator has weight —
        # i.e. all stake is fresh — where there is no established set for the ramp to protect anyway.
        # (Over the same capped/attested registry: the fallback must never re-admit unattested stake.)
        if w is None and draw_registry:
            w = _weighted_draw(draw_registry, _bonded_shares, beacon, slot)
        return w
    # the open draw registry (open_lane_draw_registry: every attested identity, staked or not)
    open_draw = open_lane_draw_registry(open_registry, slot)
    def _open_draw_live():
        # INVARIANT: weights come from open_lane_weights (seasoning, then the share limit per kind of device)
        w = _weighted_draw(open_lane_weights(open_draw, slot // EPOCH_LENGTH), int, beacon, slot)
        # LIVENESS: seasoning must never STALL the chain. If every open identity is seasoning (a fresh chain whose only
        # identities just signed up) the registry is non-empty but weighs 0; draw it unseasoned rather than skip, exactly
        # as the bonded ramp falls back. Below PHONE_KEY_SEASON_HEIGHT nobody seasons, so this never fires there.
        # INVARIANT: BOTH open draws (the open slot and the bootstrap bonded slot) go through here.
        if w is None and open_draw:
            w = _weighted_draw(open_lane_weights(open_draw, slot // EPOCH_LENGTH, seasoned=False), int, beacon, slot)
        return w
    if lane_of(slot, beacon) == "open":
        winner = _open_draw_live()
        if winner is not None:
            return winner
        return _bonded_draw()                                     # one-directional open->bonded fallback
    # BONDED slot:
    winner = _bonded_draw()
    if winner is not None:
        return winner
    if not bonded_registry:
        # BOOTSTRAP LIVENESS: zero stake exists -> no capital lane to protect -> let open produce this
        # bonded slot so the chain still advances (halts otherwise). Reverts the moment any stake bonds.
        # Through the same _open_draw_live as the open slot: a second, hand-written draw here once raised — the very
        # halt this branch exists to prevent, on a no-premine chain's first bonded slot or an all-withheld RANDAO epoch.
        return _open_draw_live()
    return None                                                  # stake exists but draw failed -> skip (no leak)

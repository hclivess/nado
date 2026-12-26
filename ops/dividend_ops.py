"""
Deterministic, historically-reconstructible inputs for the presence-dividend fraud proof
(doc/dividend-fraud-proof.md, Phase-2b).

The dividend's per-address split must be a PURE FUNCTION of finalized L1 state so every honest node computes
the identical root and a dishonest settlement is provably wrong. The tricky input is each present miner's
fidelity-weight AS OF a past epoch `e`: `get_open_registry` returns historical MEMBERSHIP but reads each
account's CURRENT fidelity, not fidelity at `e`. Fidelity, however, is a deterministic function of the
immutable, revert-safe recert history — so we replay the exact ramp `apply_register` applies:

  each continuous recert (gap <= POSW_LEASE_EPOCHS) adds FIDELITY_GAIN; a lapse (or the first recert) RESETS
  the streak to FIDELITY_GAIN.

`fidelity_at_epoch` MUST stay byte-identical to that ramp (ops/account_ops.apply_register) — a fraud proof
that miscomputes it would false-slash honest settlers. test_dividend_fidelity.py pins the two together.
"""
from protocol import LEASE_EPOCHS_MAX, fidelity_step, dividend_weight, key_seasoning, device_kind, kind_cap_live, \
    device_group_of, group_cap_live
from ops import kv_ops
from ops.mining_ops import registry_labels, share_limited

_CARRIED = [None]
_CARRIED_ABSENT = [None]


def carried_identities() -> dict:
    """{address: carried fidelity} for the identities THIS generation's carry named as present — read once from the
    REPOSITORY's genesis_data/genesis_carry.dat ("present", only when it names this generation) and
    genesis_data/genesis_alloc.dat. Static for the life of a chain. {} on a chain without a carry (no carry file, or
    one for another generation).

    The result reaches committed epoch weights (epochw, in the state root), so it must be the same on every node:
    INVARIANT: only tracked repository files are read — never a node-local private/ copy — and a carry file that cannot
    be parsed RAISES instead of being remembered as "no carry" (which would split this node's roots from the fleet's).
    tests/test_dividend_carried_identities.py pins both files' sha256 for the live generation, so an edit mid-generation
    fails before it ships. NADO_GENESIS_CARRY / NADO_GENESIS_ALLOC override the paths for tests only."""
    if _CARRIED[0] is not None:
        return _CARRIED[0]
    _load_carry()
    return _CARRIED[0]


def carried_absent_fidelity() -> dict:
    """{address: carried fidelity > 0} for the identities THIS generation's carry wrote a fidelity for but did NOT name
    as present (no epoch-0 recert). Same files and the same invariants as carried_identities()."""
    if _CARRIED_ABSENT[0] is None:
        _load_carry()
    return _CARRIED_ABSENT[0]


def _load_carry():
    import json, os
    from protocol import CHAIN_GENERATION
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    carry_path = os.environ.get("NADO_GENESIS_CARRY") or os.path.join(here, "genesis_data", "genesis_carry.dat")
    if not os.path.exists(carry_path):
        _CARRIED[0], _CARRIED_ABSENT[0] = {}, {}
        return
    with open(carry_path) as f:
        carry = json.load(f)
    out, absent = {}, {}
    if int(carry.get("generation", -1)) == int(CHAIN_GENERATION):
        present = set(carry.get("present") or [])
        alloc_path = os.environ.get("NADO_GENESIS_ALLOC") or os.path.join(here, "genesis_data", "genesis_alloc.dat")
        fid = {}
        if os.path.exists(alloc_path):
            with open(alloc_path) as f:
                fid = {e["address"]: int(e.get("fidelity") or 0) for e in json.load(f) if isinstance(e, dict)}
        out = {a: fid.get(a, 0) for a in present}
        absent = {a: f for a, f in fid.items() if f > 0 and a not in present}
    _CARRIED_ABSENT[0] = absent
    _CARRIED[0] = out


def fidelity_at_epoch(address: str, epoch: int) -> int:
    """Reconstruct `address`'s raw fidelity AS OF `epoch`, from its recert history (recerts <= epoch), by
    replaying the exact apply_register ramp (protocol.fidelity_step). Returns 0 if it had no recert at/behind
    `epoch` (uncapped — dividend_weight() applies the FIDELITY_CAP saturation, matching the live path)."""
    fid = 0
    prev = -1
    # INVARIANT: an identity the carry wrote a fidelity for but did NOT name present (no epoch-0 recert) starts from that
    # carried value with no previous recert, so its first recert here is a lapse through fidelity_step — exactly what
    # account_ops.apply_register did live from the account field the carry wrote. Exact while the identity's first
    # recert row is retained (RECERT_HISTORY_EPOCHS_V2 = 55,000 epochs); past that horizon a run is capped either way.
    # CARRY_FIDELITY_ALL_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9) judged `epoch >= 1 // EPOCH_LENGTH`, i.e.
    # every epoch >= 0: kept, so a negative epoch still reads 0 rather than the carried value.
    if epoch >= 0:
        fid = int(carried_absent_fidelity().get(address, 0))
    # Every epoch: gen 27's DIVIDEND_CARRY_EPOCH was 0 from gen 28 (deleted). A negative epoch holds no recert, so the
    # loop below never reads the carry there.
    carried = carried_identities()
    for r in kv_ops.recert_epochs(address, upto_epoch=epoch):    # ascending, only recerts <= epoch
        if r == 0 and address in carried:
            # THE CARRY'S LEASE (our reroll commit 302215f2): the epoch-0 recert of a carried identity continues its
            # previous generation — its fidelity starts at the carried value, exactly as the live apply continued from
            # the carried account field. Replaying it as a fresh first recert reset every carried veteran to a newcomer.
            fid, prev = int(carried[address]), 0
            continue
        # continuity by the PREVIOUS recert's own grant (kv_ops.lease_of; pre-gate recerts read POSW_LEASE_EPOCHS) —
        # the same reader and the same rule as the live apply
        continuous = prev >= 0 and (r - prev) <= kv_ops.lease_of(address, prev)
        # THE SAME FUNCTION the live apply uses (protocol.fidelity_step) — not a mirror of it. This replay is
        # what a dividend fraud proof checks against, so the two cannot be allowed to drift.
        fid = fidelity_step(fid, continuous, r - prev, r)
        prev = r
    return fid if prev >= 0 else 0        # no recert at/behind `epoch`: 0, never the bare carried seed


def present_at_epoch(epoch: int) -> set:
    """The OPEN-lane present set AT `epoch`: addresses whose lease was valid then — a recert in
    (epoch - POSW_LEASE_EPOCHS, epoch]. Reconstructed from the recert history (not the live `registered`
    flag), so it is well-defined for any past epoch, identically on every node."""
    floor = epoch - LEASE_EPOCHS_MAX                          # the widest candidate net any class's grant can reach
    present = set()
    for addr in kv_ops.recert_addresses_after(floor):           # a recert in some epoch > floor (may be > epoch)
        recs = kv_ops.recert_epochs(addr, upto_epoch=epoch)
        # PER-CLASS LEASES: valid at `epoch` iff the latest recert's OWN grant still covers it (kv_ops.lease_of; a pre-gate
        # recert reads POSW_LEASE_EPOCHS, so every historical epoch reconstructs exactly as before)
        if recs and epoch - recs[-1] < kv_ops.lease_of(addr, recs[-1]):
            # EVICTED (an instant device move): a device move at or before `epoch` voided this lease — only a recert
            # newer than the voided one counts. Eviction rows are epoch-stamped consensus state, so this reconstructs
            # identically for any past epoch (the same rule get_open_registry applies live).
            if recs[-1] <= kv_ops.devevict_voided(addr, epoch):
                continue
            present.add(addr)
    return present


def weights_at_epoch(epoch: int) -> dict:
    """{address: dividend_weight(fidelity_at_epoch(address, epoch))} for the present set at `epoch` — the
    fidelity-weighted weights the dividend distributes by, as of that epoch (protocol.dividend_weight, one
    clean line min(fidelity, DIVIDEND_WEIGHT_CAP_V2 = 15) over every level — fidelity 1 pays from the first lease since gen 25).
    Deterministic and reconstructible: this is what the exec node accrues against and what an L1 challenge
    re-derives."""
    # A 0 weight (no fidelity at all) means ABSENT from the set — the exec accrual floors listed weights to 1, so
    # listing is the grant. Gen 24 used this omission for probation; gen 25 has none, so only fidelity 0 is absent.
    out, kinds, groups = {}, {}, {}
    for addr in present_at_epoch(epoch):
        # DIVIDENDS REQUIRE ATTESTATION: a genesis-seeded identity (only recert at epoch 0, never attested) produces
        # blocks but takes no dividend. Same recert history the present set is derived from, so every node and the
        # fraud-proof replay agree. Unconditional: gen 25's DIVIDEND_ATTESTED_EPOCH was 0 from gen 26 (deleted), and a
        # present address has a recert <= epoch, so `epoch >= 0` always held here.
        recs = kv_ops.recert_epochs(addr, upto_epoch=epoch)
        if not recs or recs[-1] <= 0:
            # ...EXCEPT AN IDENTITY THE CARRY NAMED AS PRESENT (our reroll commit 302215f2): it attested on the previous
            # chain and was leased at epoch 0 for exactly that reason; the exclusion is for genesis seeds that never did.
            # Every epoch: gen 27's DIVIDEND_CARRY_EPOCH was 0 from gen 28 (deleted), and `recs[-1] == 0` means epoch >= 0.
            if not (recs and recs[-1] == 0 and addr in carried_identities()):
                continue
        # A NEW PHONE KEY EARNS AFTER IT HAS LASTED (protocol.PHONE_KEY_SEASON_HEIGHT): an identity seasoning its
        # phone key at this epoch is absent from the weights. The account's `keystarts` only ever gains epochs at or
        # above the one being applied (a revert restores it exactly), so reading today's list and keeping the starts
        # <= epoch IS the list as of epoch — the replay of any past epoch agrees with what was live then.
        # INVARIANT: the same protocol.key_seasoning get_open_registry applies live; never a second reading of it.
        account = kv_ops.get_account(addr) or {}
        ks = account.get("keystarts")
        if ks and key_seasoning(ks, recs[-1], epoch):
            continue
        w = dividend_weight(fidelity_at_epoch(addr, epoch), epoch)
        if w > 0:
            out[addr] = w
            kinds[addr] = device_kind(account.get("devkey"))
            if group_cap_live(epoch):                # NO CERTIFICATE GROUP TAKES MORE THAN A THIRD (protocol.py)
                groups[addr] = device_group_of(account.get("devkey"), account.get("devgrp"))
    # NO KIND OF DEVICE TAKES MORE THAN TWO THIRDS (protocol.DEVICE_KIND_CAP_HEIGHT), the open draw's own function. The
    # kind is the account's CURRENT device, so this is only right at the block that ends `epoch`, where the weights are
    # committed (block_pipeline, epoch_weights_commit). INVARIANT: from the gate a finished epoch is read from its
    # committed row and never rebuilt (nado.get_open_weights, settle_chain.l1_weights_at refuse).
    if kind_cap_live(epoch):
        out = share_limited(out, kinds, groups)
    return referral_split(out, epoch)


def live_weights(registry: dict, epoch: int) -> dict:
    """The dividend weights of the epoch still running, from account_ops.get_open_registry: what weights_at_epoch(epoch)
    will commit if nobody comes or goes, before the referral slice."""
    weights = {}
    for addr, info in registry.items():
        # seasoning a new phone key = absent, as weights_at_epoch pays it (protocol.PHONE_KEY_SEASON_HEIGHT)
        if info.get("seasoning"):
            continue
        w = dividend_weight(info.get("fidelity", 0), epoch)
        if w > 0:                                   # fidelity 0 = absent (protocol.dividend_weight)
            weights[addr] = w
    if kind_cap_live(epoch):
        weights = share_limited(weights, *registry_labels(registry))
    return weights


def kind_shares(registry: dict, epoch: int) -> dict:
    """{kind: {"earning": identities, "share_bps": its part of the dividend as paid now}}, for /device_stats and the
    wallet's chart. The parts are the ones paid, share limit included. Display only."""
    kinds = {a: device_kind((kv_ops.get_account(a) or {}).get("devkey")) for a in registry}
    return dict(sorted(_paid_by(kinds, live_weights(registry, epoch)).items()))


def group_shares(registry: dict, epoch: int) -> dict:
    """The same per certificate group (protocol.DEVICE_GROUP_CAP_HEIGHT), largest first, for the identities whose group is
    known; empty before the rule. Display only."""
    groups = registry_labels(registry)[1]
    paid = _paid_by(groups, live_weights(registry, epoch)) if groups else {}
    return dict(sorted(paid.items(), key=lambda kv: (-kv[1]["share_bps"], kv[0])))


def _paid_by(labels: dict, weights: dict) -> dict:
    """{label: {"earning", "share_bps"}} over `weights`; an address without a label counts only in the whole."""
    total = sum(weights.values())
    out = {}
    for a, w in weights.items():
        if labels.get(a):
            k = out.setdefault(labels[a], {"earning": 0, "weight": 0})
            k["earning"] += 1
            k["weight"] += w
    return {k: {"earning": v["earning"], "share_bps": v["weight"] * 10_000 // total} for k, v in out.items()}


def referral_split(weights: dict, epoch: int) -> dict:
    """The dividend weights of `epoch` with the referral slice applied (protocol.py "REFERRALS") — ONE function for the
    committed epoch weights, the exec accrual (both via weights_at_epoch) and the live /get_open_weights.

    From epoch 0 every weight is scaled by REFERRAL_SCALE; a newcomer inside its REFERRAL_EPOCHS window whose
    referrer is itself in this epoch's set pays REFERRAL_SHARE * w of its scaled weight to that referrer. Integer, and
    the total is exactly REFERRAL_SCALE * the unscaled total, so every identity outside a referral keeps its share.
    The slice is cut from the newcomer's OWN base weight `w`, never from what another referral moved, so a chain
    A <- B <- C pays one level each and a ring of identities that all refer each other nets exactly zero.
    The link is read from state but judged by the epoch it was made in, so a link written after `epoch` never touches
    it: a past epoch reconstructs identically whenever it is recomputed. A negative epoch: `weights` unchanged."""
    from protocol import REFERRAL_EPOCHS, REFERRAL_SCALE, REFERRAL_SHARE, EPOCH_LENGTH, REFERRAL_TREE_HEIGHT
    # THE REFERRAL TREE (protocol.py): from its gate epoch the slice goes up the chain, halving. INVARIANT: an epoch below
    # the gate takes the one-level branch below, byte for byte — a past epoch's weights are recomputed whenever the exec
    # node or the settle replay asks for them, and a different answer for an accrued epoch is a different exec root.
    if int(epoch) >= REFERRAL_TREE_HEIGHT // EPOCH_LENGTH:
        return _referral_tree_split(weights, int(epoch))
    # REFERRAL_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): the gate's epoch was 1 // EPOCH_LENGTH = 0, so every
    # epoch is scaled; `< 0` keeps the old answer for any caller that asks about an epoch before genesis.
    if int(epoch) < 0:
        return weights
    out = {a: REFERRAL_SCALE * int(w) for a, w in weights.items()}
    for newcomer in sorted(weights):
        link = kv_ops.referral_get(newcomer)
        if link is None:
            continue
        referrer, height = link
        start = int(height) // EPOCH_LENGTH
        if not (start <= int(epoch) < start + REFERRAL_EPOCHS) or referrer == newcomer or referrer not in weights:
            continue                                  # outside the window, or the referrer is not present to earn it
        cut = REFERRAL_SHARE * int(weights[newcomer])
        out[newcomer] -= cut
        out[referrer] += cut
    return out


def _referral_tree_split(weights: dict, epoch: int) -> dict:
    """referral_split from REFERRAL_TREE_HEIGHT's epoch: every weight scaled by REFERRAL_TREE_SCALE; a newcomer inside
    its REFERRAL_EPOCHS window pays REFERRAL_TREE_FIRST >> (level - 1) units of its OWN base weight to the ancestor at
    each level up to REFERRAL_TREE_DEPTH, walking referral links (each judged by the epoch it was made in, as above).

    A level is skipped — its cut stays with the newcomer — when that ancestor is not in this epoch's set; the walk goes
    on past it, so one idle referrer does not cut off the rest of the chain. The walk stops at the first address it has
    already visited (a cycle: links are immutable, but A <- B <- A can be made by two first registrations naming each
    other), and at a link made after `epoch`. Every cut is from the newcomer's base, so the total is exactly
    REFERRAL_TREE_SCALE * the unscaled total and every identity outside a chain keeps its exact share; a ring nets
    zero. The newcomer keeps at least SCALE - (2 * FIRST - 1) units (80 %) of its own weight."""
    from protocol import (REFERRAL_EPOCHS, EPOCH_LENGTH, REFERRAL_TREE_SCALE, REFERRAL_TREE_FIRST, REFERRAL_TREE_DEPTH)

    def live_link(addr):
        link = kv_ops.referral_get(addr)
        if link is None:
            return None
        start = int(link[1]) // EPOCH_LENGTH
        return link[0] if start <= epoch else None          # a link made after `epoch` never reaches back into it

    out = {a: REFERRAL_TREE_SCALE * int(w) for a, w in weights.items()}
    for newcomer in sorted(weights):
        link = kv_ops.referral_get(newcomer)
        if link is None:
            continue
        start = int(link[1]) // EPOCH_LENGTH
        if not (start <= epoch < start + REFERRAL_EPOCHS):
            continue                                        # the newcomer's own window decides whether its tree earns
        base, seen, ancestor = int(weights[newcomer]), {newcomer}, link[0]
        for level in range(1, REFERRAL_TREE_DEPTH + 1):
            if ancestor is None or ancestor in seen:
                break
            seen.add(ancestor)
            if ancestor in weights:
                cut = (REFERRAL_TREE_FIRST >> (level - 1)) * base
                out[newcomer] -= cut
                out[ancestor] += cut
            ancestor = live_link(ancestor)
    return out

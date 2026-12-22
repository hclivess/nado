"""
FFG-lite objective finality (#6): justify/finalize epoch CHECKPOINTS from bonded attestations.

A checkpoint is the first block of an epoch, block E*EPOCH_LENGTH. Bonded validators ATTEST the current
epoch's checkpoint (one attestation per validator per epoch — uniqueness enforced by the attestation
index, so no on-chain double-vote). A checkpoint JUSTIFIES when the attesting bonded shares exceed
FFG_NUM/FFG_DEN of the total bonded shares, and FINALIZES with slashable-stake backing once it AND its
child checkpoint are both justified (two-consecutive).

SAFETY NOTE: this is an ADDITIONAL, observable, *accountable* finality signal. It does NOT replace the
time-based finality floor (#17 step 1), which is usually deeper and guarantees liveness (finalized_height
keeps advancing even if attestations stall). So FFG can never stall the chain — it only records the
stronger, stake-attested finality point that becomes the un-crossable floor (block_pipeline.incorporate_block:
hard_finality = max(previous, ffg_finalized, backstop)), plus exposed in /status. Its one reader is that node-local floor.

Pure, deterministic, integer-only over committed state.
"""
from ops import kv_ops
from ops.account_ops import get_bonded_registry
from ops.mining_ops import total_bonded_shares
from protocol import FFG_NUM, FFG_DEN, EPOCH_LENGTH, INACTIVITY_WINDOW

# how many epochs back to scan for a finalizable checkpoint (finality is fresh; a small window suffices)
_FFG_LOOKBACK_EPOCHS = 8


def checkpoint_justified(epoch: int, checkpoint_hash: str, bonded_registry: dict) -> bool:
    """True when the DUTY-COMMITTEE SEATS attesting (epoch, checkpoint_hash) STRICTLY EXCEED
    FFG_NUM/FFG_DEN of the seats held by RECENTLY-ACTIVE committee members (doc/consensus-aggregation.md).

    The committee (mining_ops.duty_committee over beacon(epoch)) bounds the per-epoch consensus load
    to O(seats) at ANY validator count, and seats are stake-weighted so the seat quorum converges on
    the stake quorum. The DENOMINATOR applies the FFG inactivity leak in seat form: only committee
    members that attested SOME checkpoint within the last INACTIVITY_WINDOW epochs count, so seats of
    members dark for the whole window leak out (their bond stays — this leaks the finality VOTE, not
    the stake) and a live attesting supermajority always finalizes rather than being blocked forever
    by bonded-but-absent stake. Members active recently but idle THIS epoch still count (they dilute),
    keeping the bar a real 2/3 of participating stake. In a network split the same window is how long each half
    WAITS before it may finalize without the other (protocol.INACTIVITY_WINDOW). Deterministic (committee + on-chain
    attestations from committed state); integer comparison, no floats."""
    from ops.block_ops import duty_committee_for_epoch
    try:
        committee = duty_committee_for_epoch(epoch)
    except Exception:
        return False                        # beacon anchor unavailable -> cannot justify (fail closed)
    if not committee:
        return False
    # cheapest question first: with no vote for this hash the window below (30 epoch reads) cannot change the answer
    attested = {v for v, h in kv_ops.attestations_for_epoch(epoch) if h == checkpoint_hash and v in committee}
    if not attested:
        return False
    # RECENTLY-ACTIVE set: committee members with any attestation in the last INACTIVITY_WINDOW epochs.
    active = set()
    for e in range(max(0, epoch - INACTIVITY_WINDOW + 1), epoch + 1):
        for v, _h in kv_ops.attestations_for_epoch(e):
            if v in committee:
                active.add(v)
    total = sum(seats for v, seats in committee.items() if v in active)   # leaked denominator
    # THE EPOCH'S OWN REGISTRY, not the live one: from epoch 2 the committee is drawn from the registry
    # frozen at the epoch's anchor, and filtering by the LIVE registry let a later unbond retroactively un-justify an old
    # checkpoint — two nodes refreshing at different moments derived different finality floors.
    # INVARIANT: justification of epoch E reads only data fixed for E (bonded_registry_for_epoch falls back to the
    # live registry for epochs before the snapshot gate, so their verdicts are unchanged).
    from ops.block_ops import bonded_registry_for_epoch
    try:
        reg_e = bonded_registry_for_epoch(epoch)
    except Exception:
        return False                        # the epoch's frozen registry is not held here -> cannot justify (fail closed)
    attesting = sum(committee[v] for v in attested if v in reg_e)
    return attesting * FFG_DEN > total * FFG_NUM


def ffg_finalized_checkpoint(current_epoch: int) -> int:
    """Highest epoch E (< current_epoch) whose checkpoint AND its child (E+1) are BOTH justified — its
    checkpoint block E*EPOCH_LENGTH is FINALIZED with stake backing. Returns that block height, or 0.
    Uses the current committed bonded registry (deterministic; v1 bonds are stable across the chain)."""
    from ops.block_ops import get_block_hash_by_number
    reg = get_bonded_registry()
    if total_bonded_shares(reg) == 0:
        return 0
    floor = max(0, current_epoch - _FFG_LOOKBACK_EPOCHS)
    e = current_epoch
    while e > floor:
        h_e = get_block_hash_by_number(e * EPOCH_LENGTH)
        h_child = get_block_hash_by_number((e + 1) * EPOCH_LENGTH)
        if (h_e and h_child
                and checkpoint_justified(e, h_e, reg)
                and checkpoint_justified(e + 1, h_child, reg)):
            return e * EPOCH_LENGTH
        e -= 1
    return 0

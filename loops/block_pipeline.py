"""One block, from the mempool or from a peer to the state: assemble, verify, apply.

A mixin of loops.core_loop.CoreClient, always on the core thread. EVERYTHING HERE IS CONSENSUS: a block's validity and its
effects are a pure function of the block and the parent state. The inverse of incorporate_block is rollback.rollback_one_block.
doc/leaderless-assembly.md."""
import time

from config import get_timestamp_seconds
from ops import kv_ops, snapshot_ops
from ops.account_ops import (
    get_totals, index_totals, get_bonded_registry, set_finalized_height,
    get_finalized_height, get_hard_finality, set_hard_finality)
from ops.block_ops import (
    save_block, set_latest_block_info, construct_block, check_target_match,
    valid_block_timestamp, block_already_indexed, block_content_hash, index_block_number,
    sign_block, verify_block_signature, get_block_hash_by_number, builds_into)
from ops.data_ops import sort_list_dict, get_byte_size
from ops.reward_ops import credit_block_reward, apply_treasury_burn
from ops.transaction_ops import (
    to_readable_amount, validate_transaction, validate_all_spending, index_transactions,
    assert_unique_reserved, assert_block_blob_cap, assert_block_budget, SpendingLedger,
    ProofUnavailable, WindowUnavailable)
from protocol import CHAIN_ID, BASE_SUBSIDY, EPOCH_LENGTH, FINALITY_DEPTH, FINALITY_HARD_BACKSTOP

# How often (seconds) to emit the per-sub-DB STATE DIVERGENCE fingerprint + count a reject. The fingerprint
# is a FULL extra state walk and the counter rewrites a JSON file; a diverged node retries ~1/s against every
# peer, so unthrottled this amplifies the wedge it is meant to diagnose.
_DIVERGENCE_LOG_EVERY = 20

CHECKPOINT_CATCHUP_EVERY = 25   # while advertising NO checkpoint, capture this often (not 1000)


def old_block(block):
    """True when the block's committed timestamp is more than a day in the past. Reporting only
    (flags a sync-replayed historical block in produce_block's log) — NOT a validity rule; the
    consensus timestamp check is valid_block_timestamp."""
    if block["block_timestamp"] < get_timestamp_seconds() - 86400:
        return True
    else:
        return False


def _dividend_epoch_for(height):
    """The dividend epoch this block accrues, or None. Thin wrapper so the hook reads clearly and the
    boundary arithmetic lives in ONE place (records_effects.epoch_accrual_due), next to the accrual it mirrors."""
    from execnode.records_effects import epoch_accrual_due
    from protocol import EPOCH_LENGTH
    return epoch_accrual_due(height, EPOCH_LENGTH)


def settle_depth_reference(known_tip, mesh_median, height=None) -> int:
    """The chain height the settle-proof depth gate (protocol.SETTLE_PROOF_DEPTH_GATED) measures a block against.
    known_tip is the highest block number of a FETCHED sync batch — one donor's claim, recorded before any of those
    blocks is verified; mesh_median is the upper median of the admitted statuses. The gate RELAXES verification, so
    neither single source may open it: with both known, the reference is the LOWER of the two (a block is deep only
    when the donor's batch and the mesh both say so); with no batch height, the median alone, as before.
    INVARIANT: no single peer's claim makes a block deep (the max() here let one donor skip STARK checks).
    A batch height at or below `height` (the block being judged) is STALE, not evidence: _known_tip_height only ever
    rises and the inline tip-swap adoption never sets it, so min() against a stale one dropped the reference below the
    block and sent every settle proof of a long catch-up through a 5-18 min STARK verify (the 2026-08-29 stall shape,
    review 2026-10-11). A stale batch height counts as no batch height."""
    k, m = int(known_tip or 0), int(mesh_median or 0)
    if height is not None and k <= int(height):
        k = 0
    return min(k, m) if k > 0 else m


def settle_proof_relaxed(reference, height, held_high_water) -> bool:
    """True iff the settle-proof depth gate (protocol.SETTLE_PROOF_DEPTH_GATED) may skip verifying block `height`'s Stwo
    settle: the block lies more than FINALITY_DEPTH below `reference` (settle_depth_reference) AND above every height this
    node has ever held (`held_high_water`, the tallest block it applied since start-up, which a rollback never lowers).
    WHY THE SECOND CONDITION (zk audit 2026-11-02): the relaxation exists so a node CATCHING UP need not fetch and replay
    every historic span; a height this node already held was judged by this node, and a block replacing it arrives by a
    REORG. Relaxed there, a heavier fork — or the peers of a node they eclipse — could bury a settle with an unverifiable
    `stwo` commitment under FINALITY_DEPTH of blocks and have it marked proven (account_ops writes the marker either way,
    and the marker lets settlement_justified accept the root with no quorum). Strict there, such a block is refused, or
    deferred while its bundle is withheld, which is what a fork that cannot show its proof deserves.
    INVARIANT: the relaxation is for NEW territory only; never pass a high-water mark a rollback lowered."""
    h = int(height)
    return h > int(held_high_water or 0) and int(reference or 0) - h > FINALITY_DEPTH


class BlockPipeline:
    """See the module docstring. Uses self.memserver, self.logger and self.consensus of the CoreClient it is mixed into."""

    def _accrual_effects(self, epoch, height, base_effects):
        """Append epoch `epoch`'s presence-dividend accrual to a block's derived records effects.

        Returns (effects, derivable, carry_out). Any missing or refused input yields (None, False, None) —
        the block then rides the bonded quorum, which is always correct, just slower. This must never raise
        into incorporate_block: a settlement optimisation may not be able to stop a block from applying.
        """
        try:
            from execnode.records_effects import dividend_accrual_effects
            from protocol import EPOCH_LENGTH
            if int(epoch) == 0:
                carry_in = 0                      # the first accrual starts from an empty carry
            else:
                prev = kv_ops.exec_summary_get(int(height) - int(EPOCH_LENGTH))
                if not prev or prev.get("dc") is None:
                    return None, False, None      # no chain to continue -> quorum
                carry_in = int(prev["dc"])
            inflow = int(kv_ops.dividend_inflow_get(int(epoch)) or 0)
            from ops.dividend_ops import weights_at_epoch
            weights = weights_at_epoch(int(epoch)) or {}
            eff, carry_out = dividend_accrual_effects(inflow, weights, carry_in, int(epoch))
            return list(base_effects or []) + list(eff), True, int(carry_out)
        except Exception as e:
            self.logger.info(f"dividend accrual not derivable at height {height} (epoch {epoch}): {e} "
                             f"— this block rides the bonded quorum")
            return None, False, None

    def _candidate_pool(self):
        """Pre-validate pool txs against the NEXT height before they enter OUR OWN block candidate.
        construct_block hashes the tx set immediately, and save_block refuses any block whose content
        no longer matches its hash (the anti-fork invariant) — so an invalid pool tx (e.g. a stale
        duplicate attest/reveal) dropped later in verify_block mutates the block AFTER hashing and
        costs us the whole production slot (observed 120-230s block gaps of consecutive refused
        candidates). Excluded txs stay in the pool: one that turns valid later still gets its chance,
        the rest age out via remove_outdated_transactions. The incremental validate_all_spending pass
        keeps the aggregate per-account spend of the SELECTED set within balance, so verify_block's
        whole-block spending check cannot abort our own candidate either.

        ONLY WHAT CAN LAND AT next_height IS VALIDATED (2026-12-22, builds_into). The pass used to validate the whole pool,
        signatures included, on every assembly: a bond waiting ten blocks for its height was verified ten times for
        nothing, and a tx that could not land still used up its sender's balance in the ledger, pushing out one that could.
        INVARIANT: walk in txid order, never pool order. The pool is in arrival order, so when a sender's txs together
        overspend, two nodes holding the same txs kept different ones and built different blocks."""
        next_height = self.memserver.latest_block["block_number"] + 1
        pool = self.memserver.transaction_pool.copy()
        selected = []
        # ONE ledger for the whole pass. This used to be validate_all_spending(selected + [tx]) per tx,
        # which re-derived the entire accepted prefix every time and made the loop O(P^3) — 20.6 s at
        # P=800, once a second, on this thread. ledger.add() only commits a tx that passes, so a
        # rejected one leaves the running totals exactly as re-deriving from `selected` did.
        ledger = SpendingLedger()
        for tx in sorted(pool, key=lambda t: str(t.get("txid"))):
            try:
                if not builds_into(tx, next_height):
                    continue
                # AT-MOST-ONCE (halt fix 2026-07-11): an ALREADY-MINED txid must never enter our own
                # candidate. verify_block would drop it — but only AFTER construct_block hashed the set,
                # mutating the block post-hash so save_block refuses it and we wedge on this height
                # forever (a sync donor re-injecting the mined tx via "Replacing transaction_pool" made
                # the node stall on one block number indefinitely). Skip it here so the candidate hash is
                # correct from the start. Same tx-index oracle verify_block/the pool-cull already use.
                if kv_ops.tx_get(tx.get("txid")) is not None:
                    continue
                validate_transaction(transaction=tx, logger=self.logger, block_height=next_height)
                ledger.add(tx)
            except Exception as e:
                # LOG-ONCE per txid: these exclusions recur on every ~1s candidate pass (a lingering
                # duplicate/stale tx is re-validated and re-excluded each time), so logging one line per
                # tx per block buries the log. Surface each excluded txid once; the prune below re-arms
                # it if the same id ever leaves the pool and returns.
                txid = tx.get("txid")
                if txid not in self._excluded_logged:
                    self.logger.info(f"Candidate excludes pool tx {str(txid)[:16]}: {e}")
                    self._excluded_logged.add(txid)
                continue
            selected.append(tx)
        # keep the log-once set bounded and self-healing: drop ids no longer in the pool (mined or aged
        # out) so a genuinely fresh occurrence of the same id logs again.
        self._excluded_logged &= {tx.get("txid") for tx in pool}
        return selected

    def rebuild_block(self, block):
        """Deterministically reconstruct a block from OUR local tip + the incoming block's tx set and
        its OWN committed timestamp: winner, reward, cumulative fees and fork weight are all
        RE-DERIVED from parent state, so only a block matching the canonical reconstruction can be
        incorporated — a peer cannot misattribute the producer, inflate the reward, or forge weight
        (produce_block then enforces rebuilt hash == claimed hash). Also reused for our OWN candidate
        after verification drops an invalid tx. NEVER stamp wall-clock time here — see the inline
        timestamp note: doing so forked every catching-up node onto a private chain."""
        # Reconstruct the block deterministically from the LOCAL tip + the block's tx set: the winner
        # (block_creator) and reward/cumulative_fees are RECOMPUTED from local parent state, so a
        # peer cannot misattribute the producer or inject an inflated reward — only a block matching
        # the canonical reconstruction is incorporated. (Producer-signature AUTHENTICATION is
        # deferred to the coordinated security milestone: winner-only signing both fights the
        # peer-majority fork-choice AND would break 'win while asleep', so it needs stake-weighted
        # fork-choice + finality + an offline-win/relay-delegation decision. See #15/#16/#17.)
        parent = self.memserver.latest_block
        block_number = parent["block_number"] + 1
        from ops.block_ops import derive_header
        hdr = derive_header(parent, block_number)   # the ONE derivation production and verification share
        winner = hdr["creator"]
        return construct_block(
            # CRITICAL: use the INCOMING block's OWN timestamp, NOT our wall-clock. rebuild_block
            # deterministically reconstructs a REMOTE block to re-derive the winner/reward/weight (anti-forgery),
            # but the timestamp is the producer's committed field and is validated separately
            # (valid_block_timestamp, must be <= now). Stamping wall-clock here made the rebuilt hash diverge
            # from the canonical block for any HISTORICAL block (rebuilt long after it was minted), so a
            # catching-up node forked into a parallel chain and wedged ("out of consensus" / "Rollback refused
            # (finality)"). Using the block's own timestamp makes the rebuild byte-identical -> hashes agree.
            block_timestamp=block["block_timestamp"],
            block_number=block_number,
            parent_hash=parent["block_hash"],
            creator=winner,
            transaction_pool=block["block_transactions"],
            block_reward=hdr["reward"],
            parent_cumulative_fees=parent.get("cumulative_fees", 0),
            parent_cumulative_weight=parent.get("cumulative_weight", 0),
            block_weight=hdr["block_weight"],
            # preserve the REMOTE block's own chain_id label (informational, not hashed) so the rebuilt
            # block stays byte-identical to what the peer sent; the hash is chain_id-invariant either way.
            chain_id=block.get("chain_id", CHAIN_ID),
            # PASS THE COMMITTED STATE + EXEC ROOTS THROUGH (do NOT recompute them here). The deterministic
            # rebuild re-derives winner/reward/weight to catch forgery, but state_root / exec_root /
            # exec_cursor are the producer's committed claims and must survive the rebuild UNCHANGED so an
            # honest block's reconstructed hash still equals its claimed hash. Whether those claims match OUR
            # state is a SEPARATE question, enforced explicitly in verify_block — conflating it with the hash
            # check would mislabel a state divergence as a "forged/corrupt block".
            state_root=block.get("state_root"),
            exec_root=block.get("exec_root"),
            exec_cursor=block.get("exec_cursor"))

    def incorporate_block(self, block: dict, sorted_transactions: list):
        """successful execution mandatory, must not raise a failure"""
        # M4 idempotency: if this exact block was already incorporated (its hash is in
        # block_index), don't re-apply its balances/reward. Protects against the same
        # block being re-fetched during sync or replayed after a restart that had
        # already advanced the tip (which would otherwise double-credit the reward).
        if block_already_indexed(block["block_hash"]):
            self.logger.warning(f"Block {block['block_hash']} already incorporated; skipping (idempotent)")
            return

        # Body write FIRST (idempotent, safe to redo on replay): the fsynced segment record +
        # locator must exist before block_index references it. The parent's child pointer is no
        # longer persisted — child_hash is DERIVED from the number->hash index at read time
        # (block_ops._stamp_child), which the append-only segment store requires and which stays
        # correct across reorgs by construction.
        save_block(block, self.logger)

        # ATOMIC state mutation: tx index + balances + treasury + produced + totals + the
        # block_index 'applied' marker all commit together or not at all, so a crash mid-apply
        # leaves the block UNapplied (and block_already_indexed lets the replay re-apply it
        # cleanly) instead of double-crediting the reward (audit LO-1/CO-4).
        with kv_ops.write_txn():
            # UNDO LOG (shadow mode, kv_ops): record the prior bytes of every consensus key this block writes; stored
            # with this txn's commit, checked by rollback_one_block against the hand-written reverts.
            kv_ops.undo_begin(block["block_number"])
            index_transactions(block=block,
                               sorted_transactions=sorted_transactions,
                               logger=self.logger)

            # EXEC SUMMARY (settle-with-proof binding, kv_ops.exec_summary_put): derive the call leaves +
            # the records-inertness bit from the body HERE, where the body is present by definition, so the
            # settle branch never has to re-read a prunable body (a snapshot re-anchor wipes bodies
            # wholesale, so no depth fence can make that read fleet-safe). Commits atomically with the
            # block; reverted in rollback_one_block. Not in any block hash preimage.
            try:
                from execnode.calls_commit import block_summary
                from protocol import EXEC_SUMMARY_RETENTION, SETTLE_PROOF_RECORDS
                _inert, _calls = block_summary(block)
                _h = block["block_number"]
                # RECORDS-HALF EFFECTS (SETTLE_PROOF_RECORDS): derived HERE, for the same reason the call
                # leaves are — this is the one place the body is present by definition. Without it the
                # settle branch has no prune-safe way to know WHICH records a span moved, only the `inert`
                # boolean saying THAT some did, and a boolean cannot be bound against. Gated because it
                # changes what is written into `meta`, which feeds the L1 state root; see protocol.py.
                _rec, _derivable, _dcarry = (None, None, None)
                if SETTLE_PROOF_RECORDS:
                    from execnode.records_effects import block_records_effects
                    _rec, _derivable = block_records_effects(block)
                    # PRESENCE-DIVIDEND ACCRUAL — the LAST records movement that was not derivable, and the
                    # single largest reason a span was refused: measured over one day on betanet-15, "span
                    # crosses a dividend epoch boundary" was 55 of 146 refusals. It moves records on a
                    # boundary block with NO transaction at all, so the tx scan above can never see it.
                    #
                    # It IS derivable, because the accrual is a pure function of COMMITTED L1 state:
                    # dividend_inflow_get(E) and weights_at_epoch(E), which is exactly what the exec node
                    # reads over HTTP before calling state.accrue_dividend_epoch. The one input that is not
                    # on L1 is the exec node's carried sub-unit remainder, so we chain it ourselves: each
                    # boundary stores its own carry-out in its exec summary and reads the previous
                    # boundary's as carry-in.
                    #
                    # STORED IN THE SUMMARY ITSELF, deliberately — not in a new meta row. exec_summary_put
                    # already commits inside this atomic write txn and rollback_one_block already reverts
                    # it, so the carry chain inherits an EXACT rollback inverse. A separate accumulator
                    # would have needed its own, and "rollback_one_block is not the inverse of
                    # incorporate_block for a meta row" is precisely what corrupted the L1 root at h4260.
                    #
                    # FAILS CLOSED at every edge: a missing previous summary (fresh snapshot anchor, GC),
                    # a weights_at_epoch that refuses because idle-GC pruned the recert rows it replays, or
                    # any other error marks the block non-derivable and it rides the bonded quorum.
                    _E = _dividend_epoch_for(_h)
                    if _derivable and _E is not None:
                        _rec, _derivable, _dcarry = self._accrual_effects(_E, _h, _rec)
                kv_ops.exec_summary_put(_h, _inert, _calls, records=_rec, derivable=_derivable,
                                        div_carry=_dcarry)
                # O(1) rolling GC: drop the one height falling out of the retention window. These live in
                # the `meta` sub-DB, which IS snapshot-carried, so an unbounded set would grow with chain
                # length and bloat every snapshot. Nothing a proof could use is lost — a span reaching
                # further back than SETTLE_PROOF_MAX_SPAN is refused by the cap anyway. The dropped height
                # is far below the reorg window, so rollback never needs to restore it.
                if _h > EXEC_SUMMARY_RETENTION:
                    # JOURNAL then prune, so rollback_one_block can restore it. Without this the pair
                    # put(h)+del(h-RETENTION) here vs a lone del(h) on rollback punched a PERMANENT hole in
                    # the summary window on every reorg — which makes settle-with-proof validation reject a
                    # block this node's peers accept, and makes two honest nodes hold different execsum sets.
                    _old_h = _h - EXEC_SUMMARY_RETENTION
                    kv_ops.execsum_revert_put(_h, _old_h, kv_ops.exec_summary_get(_old_h))
                    kv_ops.exec_summary_del(_old_h)
            except Exception as e:
                # HONEST CAVEAT: swallowing is only safe because block_summary is a PURE function of the
                # body, so a genuine (deterministic) failure hits every node identically and the DA binding
                # fails-closed identically — no fork. A NON-deterministic failure (OOM) would leave one node
                # refusing a settle-with-proof its peers accept -> fork.
                #
                # Precise gate: only a NON-DETERMINISTIC (resource) failure can fork, and only once trustless
                # settlement is ON. A DETERMINISTIC failure (a pure-function bug in block_summary) hits every
                # node identically -> all lack the summary -> a proof over that span fails-CLOSED on every
                # node -> the settle-with-proof is uniformly rejected and the bonded quorum settles that span
                # -> safe. Swallowing it is correct (never halt the chain on a uniform bug). A MemoryError is
                # the one failure that differs between nodes (one OOMs, a peer does not), which would leave
                # the OOM node lacking a summary its peers hold -> it rejects a proof they accept -> fork. So
                # ONLY that case, and ONLY under the flag, is FAIL-STOP: re-raise, abort the block, and let
                # the node re-sync (getting the summary on replay) instead of silently diverging. See
                # settlement_justified's docstring.
                from protocol import SETTLE_PROOF_TRUSTLESS
                self.logger.error(f"exec summary for block {block.get('block_number')} failed: {e}")
                if SETTLE_PROOF_TRUSTLESS and isinstance(e, MemoryError):
                    raise

            # LANE-AWARE reward (doc/presence-dividend.md): bonded block = 90/10 winner-take-all; open block =
            # producer tip + DIVIDEND_POOL (redistributed off-L1) + treasury. Single source (ops.reward_ops)
            # shared with rollback_one_block + reindex, so the three paths subtract identical integers.
            credit_block_reward(block, logger=self.logger)
            # Anti-hoard self-burn (doc/treasury.md §3.2): at period boundaries, destroy a slice of the idle
            # treasury. Runs in this same write txn, so it's atomic with the reward + reverts with the block.
            apply_treasury_burn(block, logger=self.logger)
            # COMMITTED EPOCH WEIGHTS (ungated since gen 22): the FIRST block of every
            # epoch freezes the JUST-COMPLETED epoch's open-lane weights into L1 state. Computed here —
            # after this block's registers/recerts applied — from the recert rows <= E, i.e. a pure
            # function of applied blocks at ONE code version, identically on every node at this height.
            # rollback_one_block holds the exact inverse (row DELETED; re-apply recomputes it identically).
            _bn = block["block_number"]
            if _bn % EPOCH_LENGTH == 0:   # ungated since gen 22 — committed from epoch 0
                from ops.dividend_ops import weights_at_epoch
                _E = _bn // EPOCH_LENGTH - 1
                kv_ops.epoch_weights_commit(_E, weights_at_epoch(_E))
                # REGISTRY SNAPSHOT: this block anchors the NEXT epoch's beacon,
                # so it also freezes the bonded registry that epoch's draw and committee read — after this block's
                # own bonds applied (in-txn read). rollback_one_block deletes it; re-apply rewrites the same bytes.
                # REGISTRY_SNAPSHOT_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `>= 1` stays because block 0
                # is an epoch boundary too and never wrote regsnap:1 — rollback.py tests the same expression.
                if _bn >= 1:
                    _reg = get_bonded_registry()
                    # AN UNBOND STOPS EARNING AT ONCE (protocol.py): from the gate the snapshot counts each validator's
                    # bonded stake LESS its pending unbond, so the leaving stake is out of the next epoch's draw, committee
                    # and FFG weight. INVARIANT: frozen here at the anchor and nowhere else — reading pending unbonds live
                    # in the draw would let a request or a cancel be timed into an epoch to move the draw it lands in.
                    # Keyed on the anchor's own height; rollback.py deletes the row whichever form it took.
                    import protocol as _P
                    if _bn >= _P.UNBOND_STOPS_EARNING_HEIGHT:
                        from ops.account_ops import registry_less_unbonding
                        _reg = registry_less_unbonding(_reg)
                    kv_ops.regsnap_put(_bn // EPOCH_LENGTH + 1, _reg)

            totals = get_totals(block=block)  # produced = full reward = total emission
            index_totals(produced=totals["produced"],
                         fees=totals["fees"])

            # IDLE-ACCOUNT GC (consensus, doc in ops/gc_ops.py): at epoch boundaries, sweep
            # long-lapsed empty account docs + ancient recert rows — fixed position in the txn so
            # every node mutates identically; revert-safe via the node-local gc_revert record.
            from ops.gc_ops import apply_idle_gc
            gc_stats = apply_idle_gc(block["block_number"], self.logger)
            if gc_stats["accounts"] or gc_stats["rows"]:
                self.logger.info(f"Idle GC at block {block['block_number']}: "
                                 f"{gc_stats['accounts']} empty account(s), {gc_stats['rows']} recert row(s)")

            index_block_number(block)  # the applied marker, atomic with the state above

        # Advance the tip pointer file only AFTER the atomic state commit. A crash before this
        # just leaves a stale tip that re-syncs forward; block_already_indexed prevents re-apply.
        set_latest_block_info(latest_block=block, logger=self.logger)
        # the settle-proof depth gate's high-water mark (settle_proof_relaxed): raised here, never lowered by a rollback
        self._held_hw = max(self._held_high_water(), int(block["block_number"]))

        # ENFORCED FINALITY (#17 step 1, two-floor model since 2026-08-17): advance BOTH persisted floors.
        # `finalized_height` (depth) keeps its cadence for everything latency-sensitive; `hard_finality`
        # (FFG quorum + wide backstop) is what rollback refuses to cross. Crash-conservative as before: a
        # crash between the block commit above and these writes leaves the floors one behind (never
        # ahead) and they re-advance on the next block.
        # The floor is the DEEPER (higher) of two guarantees: the CORROBORATED time/depth floor
        # (tip - finality_depth, advanced only while the peer-majority tip lies on OUR canonical chain —
        # see _depth_floor_corroborated: a node producing alone on a minority fork must never self-finalize
        # it, which is how a partition wedged a node permanently below its own floor), and the FFG
        # checkpoint (block E*EPOCH_LENGTH that a >2/3 bonded-seat quorum attested, it AND its child —
        # OBJECTIVE, accountable, slashable).
        #
        # HISTORY: an earlier formula folded ffg into finalized_height itself, where — as its own comment
        # eventually measured — ffg_final <= tip - 60 < depth_final = tip - [45..59] meant the FFG term
        # could NEVER win the max() and quorum finality was purely observational. The enforced floor was a
        # 45-block local observation, and treating THAT as un-crossable is what turned every deeper fork
        # into a floor-crossing wedge recovery (2026-08-17: eight in one day, two archive truncations).
        # Now FFG is the un-crossable floor and depth is cadence, which is what each actually is. The old
        # warning stands and is honoured: FFG enforcement is gated on _depth_floor_corroborated (a real
        # liveness/partition signal), never on heaviest_block_hash.
        # TWO-FLOOR ADVANCE (protocol.FINALITY_HARD_BACKSTOP doc). finalized_height keeps its depth cadence
        # — it feeds the exec layer, pruning, snapshots and status, and its latency must not move — but it
        # is no longer what rollback refuses to cross. The UN-CROSSABLE floor is hard_finality: the
        # FFG-finalized checkpoint (>2/3 bonded seats attested it AND its child — reverting it means
        # slashable equivocation) folded with the wide liveness backstop (tip - FINALITY_HARD_BACKSTOP), so
        # a stalled committee bounds reorg exposure at an hour instead of unbinding it entirely. The old
        # formula folded ffg into finalized_height where, as its own comment measured, it could NEVER win
        # the max() — quorum finality was observational. Now it is the thing rollback enforces.
        depth_final = block["block_number"] - self.memserver.finality_depth
        ffg_final = int(getattr(self.memserver, "ffg_finalized", 0) or 0)
        # EXTERNAL CORROBORATION CLAMP ON THE BACKSTOP (L1-1, 2026-08-23). _depth_floor_corroborated
        # passes when the heaviest advertised tip is OUR OWN — always true for the node on the strictly-
        # heaviest branch, including a lone forker producing alone (observed: .28 alone on its fork for
        # ~90 blocks during the fleet freeze). Left unchecked, tip - FINALITY_HARD_BACKSTOP eventually
        # crosses the fork ancestor and hard-locks the fork: un-crossable by definition, and the only
        # exit from there is the DESTRUCTIVE dead-fork purge (an archive node loses history). The FFG
        # term needs no clamp — a lone branch can never hold a 2/3-seat quorum — but the backstop is a
        # pure local clock, so it must not outrun the last height any OTHER node verifiably vouched for
        # on our chain: a peer advertising a tip that IS a block of ours (their height <= ours and our
        # index holds their hash) corroborates our prefix up to that height, checked against the LOCAL
        # index — free, no probes. Sybil-soft in the safe direction: false corroboration merely restores
        # today's behaviour, while withheld corroboration only slows the backstop (never the FFG floor).
        # In-memory only — a restart starts at 0 and the term re-arms on the first external match.
        _ours_n = int(block["block_number"])
        _ext = int(getattr(self, "_ext_corrob_height", 0) or 0)
        # NO solo exemption, deliberately: an empty peer pool means NOBODY vouches — a network-isolated
        # node that kept producing past the backstop would otherwise hard-lock its own branch and, on
        # heal, could only recover by the destructive purge (the 2026-08-17 archive-truncation class).
        # A deliberately solo chain merely keeps hard_finality at its FFG value; rollback stays bounded
        # by the verdict machinery, and the moment ANY peer vouches, the backstop re-arms.
        try:
            for _ip, _st in self.consensus.status_pool.copy().items():
                if not isinstance(_st, dict):
                    continue
                _ph, _phash = _st.get("latest_block_height"), _st.get("latest_block_hash")
                if (isinstance(_ph, int) and 0 < _ph <= _ours_n and _phash and _ph > _ext
                        and get_block_hash_by_number(_ph) == _phash):
                    _ext = _ph
        except Exception:
            pass                                   # corroboration is an enabler; failing to find it is safe
        self._ext_corrob_height = _ext
        backstop_final = min(block["block_number"] - FINALITY_HARD_BACKSTOP, _ext)
        if not self._depth_floor_corroborated():
            # UNCORROBORATED TIP (minority side of a partition, or solo on a fork): NO floor may advance.
            # FFG's justification denominator applies an INACTIVITY LEAK (INACTIVITY_WINDOW = 3 epochs), so
            # on the minority side of a partition lasting >3 epochs the absent majority validators leak OUT
            # of the denominator, the minority's own committee becomes >2/3 of the "active" stake, and it
            # FFG-finalizes its OWN fork. hard_finality is the enforced, un-crossable floor, so on heal that
            # node could never roll back to rejoin the canonical chain — a self-inflicted permanent wedge.
            # The gate matters MORE now that the ffg term is load-bearing, not less.
            depth_final = 0
            ffg_final = 0
            backstop_final = 0
        # READ THE PERSISTED FLOOR, not the memserver mirror: rollback_one_block now legally LOWERS
        # finalized_height when a reorg crosses the depth floor, and max()ing against a stale high mirror
        # here would resurrect the old branch's floor one block later, silently re-raising what the
        # rollback just lowered. The mirror is refreshed below either way.
        prev_depth = get_finalized_height()
        new_final = max(prev_depth, depth_final)
        if new_final > prev_depth:
            set_finalized_height(new_final)
        self.memserver.finalized_height = new_final
        prev_hard = get_hard_finality()
        new_hard = max(prev_hard, ffg_final, backstop_final)
        if new_hard > prev_hard:
            set_hard_finality(new_hard)

        # lazy NODE-LOCAL cleanup of the rollback journals. Epoch boundaries only — negligible either way.
        # INVARIANT: a journal is prunable only below HARD finality. Rollback crosses the depth floor
        # (finalized_height) and stops only at hard_finality (rollback.py, two-floor model); the prunes
        # here used finalized_height from before that model, so a legal reorg between the floors (86 blocks
        # measured 2026-10-11) found its idle-GC record gone, restored nothing, and left a different
        # state root: a wedge only a purge clears. Every journal a revert pops is pruned at the hard floor.
        if block["block_number"] % EPOCH_LENGTH == 0:
            from ops.gc_ops import prune_local_revert_records
            prune_local_revert_records(new_hard)
            try:
                kv_ops.execsum_revert_prune(new_hard)
            except Exception:
                pass
            try:                                         # one store's trouble must not skip the others
                kv_ops.undo_prune(new_hard)
            except Exception:
                pass
            try:
                kv_ops.attest_memo_prune(self.memserver.finalized_height // EPOCH_LENGTH - 2)
            except Exception:
                pass

        # ROLLING-NODE SYNC: at each checkpoint interval, persist a verified snapshot of state@N.
        # The write txn above has committed and no later block is applied yet, so accounts.db == state@N
        # here — the checkpoint is correct by construction (no historical-state derivation). /status
        # advertises it only once finalized (reorg-safe); rollback_one_block drops checkpoints above tip.
        self.maybe_checkpoint_state(block)

    def maybe_checkpoint_state(self, block):
        """At each CHECKPOINT_INTERVAL boundary, persist a verified snapshot of state@N for
        rolling-node sync. Correct by construction ONLY at its call site (end of incorporate_block:
        the write txn for block N has committed and no later block is applied, so accounts.db IS
        state@N). Best-effort and non-fatal — a failed checkpoint costs future donors a snapshot,
        never the block."""
        n = block["block_number"]
        if n <= 0:
            return
        # A node with NO checkpoint cannot be re-anchored to, which is how the heaviest chain ends up
        # unreachable and the network fails to converge on it. So the interval is the NORMAL cadence, not
        # the only trigger: if we are currently advertising nothing, take one as soon as a height is
        # safely final, rather than waiting up to a full interval.
        if n % snapshot_ops.CHECKPOINT_INTERVAL != 0:
            # A node advertising NO checkpoint cannot be re-anchored to, which is how the heaviest chain
            # becomes unreachable and the network stops converging on it. So the interval is the normal
            # cadence, not the only trigger: while we have nothing to offer, capture far more often.
            # (A capture is only ADVERTISED once its height is final — latest_final_checkpoint_height —
            # so taking one at the tip is safe; a reorged-away capture is simply never published.)
            try:
                if snapshot_ops.list_checkpoint_heights():
                    return
            except Exception:
                return
            if n % CHECKPOINT_CATCHUP_EVERY != 0:
                return
        try:
            snapshot_ops.persist_checkpoint(height=n, block_hash=block["block_hash"],
                                            protocol=self.memserver.protocol,
                                            version=self.memserver.version)
            self.logger.warning(f"State checkpoint captured at height {n} (rolling-node sync)")
        except Exception as e:
            self.logger.error(f"State checkpoint at height {n} failed (non-fatal): {e}")

    def validate_transactions_in_block(self, block, logger, remote_peer, remote):
        """CONSENSUS validation of the block's tx set against PARENT state at the block's own height:
        target-block match, per-block blob DA cap, whole-block aggregate spending, reserved-tx rules,
        then per-tx validity — all fail-closed for a peer's block. The critical remote/own asymmetry
        on a bad tx: a REMOTE block containing ANY invalid tx is rejected WHOLESALE (a peer never gets
        partial acceptance of a forged set), while OUR OWN candidate silently DROPS the offender and
        keeps building — one stale mempool tx must never cost the whole production slot, and removal
        only REDUCES spending so the survivors stay valid (produce_block then rebuilds + re-hashes).
        Side effect: the block's txs are evicted from the local pools/buffers so they aren't re-mined.
        Runs inside verify_block, strictly BEFORE incorporation, so all account reads are as-of-parent."""
        transactions = sort_list_dict(block["block_transactions"])

        # target-block matching enforced from block 1
        if not check_target_match(transactions, block["block_number"], logger=logger):
            self.logger.error("Transactions mismatch target block")
            raise ValueError("Transactions mismatch target block")

        # AT-MOST-ONCE INCLUSION (2026-07, consensus): a txid may be mined in AT MOST ONE block, ever.
        # (1) no duplicate txid WITHIN this block; (2) no txid already recorded in the on-chain tx-index
        # by an ANCESTOR block (index is written on incorporate, which is strictly AFTER this check, so
        # tx_get can only see ancestors — never this block itself). A txid hashes the tx content, so this
        # makes re-including an IDENTICAL transaction impossible. Fail-closed for a REMOTE block (a peer's
        # block replaying a mined tx is rejected wholesale); for OUR OWN candidate the offender is dropped
        # below. This is the fix for the bridge-deposit double-credit (a flexibly-landing tx was otherwise
        # re-included in every block up to its max_block). Deterministic: the tx-index is a pure function
        # of committed ancestor state, identical on every node — same class as validate_all_spending.
        seen_txids = set()
        already_mined = []
        for t in transactions:
            txid = t.get("txid")
            if txid in seen_txids:
                self.logger.error(f"Duplicate txid {str(txid)[:16]} within block {block['block_number']}")
                raise ValueError("Duplicate transaction within block")
            seen_txids.add(txid)
            if kv_ops.tx_get(txid) is not None:
                already_mined.append(t)
        if remote and self._tx_index_incomplete():
            # NOT VALID, NOT INVALID — NOT YET. With the index rebuilding, "not mined" is not knowledge and
            # "mined" may be a stale row: this node cannot judge at-most-once at all. Defer the block (the
            # caller retries later, nobody is struck) rather than answer blind — answering blind is how
            # 13 replays reached the canonical chain on gen 25 (its TX_AT_MOST_ONCE_STRICT_HEIGHT history).
            raise ProofUnavailable("tx index is rebuilding — cannot judge at-most-once yet")
        if already_mined and remote:
            # RESIDUE IS NOT A REPLAY (2026-09-13). "Already mined" can mean a row left behind by a branch
            # we no longer hold — see _purge_index_residue. Drop rows whose block is not on our chain, re-ask.
            self._purge_index_residue([t.get("txid") for t in already_mined])
            already_mined = [t for t in already_mined if kv_ops.tx_get(t.get("txid")) is not None]
        # AT-MOST-ONCE IS STRICT AT EVERY HEIGHT. Gen 25 tolerated the replays its fleet had applied below
        # TX_AT_MOST_ONCE_STRICT_HEIGHT; that gate was 1 from gen 26 and is deleted with the tolerance, which could
        # only ever apply to block 0 — and a remote block is rebuilt at our tip + 1 (rebuild_block), never 0.
        if already_mined:
            if remote:
                self.logger.error(f"Block {block['block_number']} replays {len(already_mined)} already-mined tx(s)")
                raise ValueError("Block contains an already-mined transaction")
            # OWN candidate: drop the already-mined stragglers (they linger in the pool until evicted
            # below) and keep building; produce_block rebuilds + re-hashes the reduced set.
            # by txid, not by deep dict comparison: the txid IS the content hash, so it identifies the
            # tx exactly, and `list.remove(dict)` was an O(n) full-body compare per straggler.
            _mined_ids = {t.get("txid") for t in already_mined}
            transactions[:] = [t for t in transactions if t.get("txid") not in _mined_ids]
            block["block_transactions"] = [t for t in block["block_transactions"]
                                           if t.get("txid") not in _mined_ids]

        # DATA-AVAILABILITY cap (doc/execution-layer.md §3.3): reject a block carrying more blob bytes
        # than phones can be expected to download/relay. Fail-closed like the other block-set checks.
        try:
            assert_block_blob_cap(transactions)
        except Exception as e:
            self.logger.error(f"Block exceeds per-block blob cap: {e}")
            raise
        # BLOCK-WIDE BUDGET (from block 1): the bound the assembler applies (cap_block_budget), enforced on
        # EVERY block validated — a limit checked only when building is no limit (aleo snarkVM#3443).
        try:
            assert_block_budget(transactions, block["block_number"])
        except Exception as e:
            self.logger.error(f"Block exceeds the per-block budget: {e}")
            raise

        try:
            validate_all_spending(transaction_pool=transactions)
        except Exception as e:
            self.logger.error(f"Failed to validate spending during block preparation: {e}")
            raise

        else:
            # Evict every included tx from the pool in ONE pass so a just-included tx is never
            # re-selected next round. This was `if transaction in pool: pool.remove(transaction)` per
            # tx — O(B x P) FULL-DICT comparisons on the block thread (at B=150, P=600 that is 90,000
            # deep dict __eq__ calls per block), and worse, an IN-PLACE mutation that never bumped
            # pool_gen. memserver documents that every in-place mutation site must bump it by hand;
            # this one didn't, so _txid_set_cache and _pool_hash_cache went stale and
            # get_transaction_pool_hash() kept advertising a pool hash that still contained the txs we
            # had just mined — polluting transaction_hash_pool_percentage, a consensus VOLATILITY
            # signal, for up to a second after every block. Rebuilding and reassigning goes through the
            # property setter, which bumps pool_gen, so both caches invalidate correctly.
            included_txids = {t.get("txid") for t in transactions}
            with self.memserver.mempool_lock:
                pool = self.memserver.transaction_pool
                kept = [t for t in pool if t.get("txid") not in included_txids]
                if len(kept) != len(pool):
                    self.memserver.transaction_pool = kept

            for transaction in transactions:
                try:
                    # block_height = the block being validated (N) so a register tx's epoch check
                    # epoch_of(N) matches how apply_register records it (index_transactions applies
                    # with block["block_number"]); account STATE for spending/producer checks is
                    # still parent state (this block is not yet incorporated).
                    # DEEP = this block is already buried under FINALITY_DEPTH of chain we KNOW exists
                    # (learned from a sync batch's tail — see _fetch_sync_batch). Only the expensive
                    # settle-proof verification consults it; every structural check runs regardless.
                    # Our OWN candidate block is never deep: `remote` is False there and we are at the tip.
                    # The mesh tip is whichever is freshest: the sync batch's tail OR the status pool's best
                    # advertised height. 2026-08-29: blocks adopted through the inline tip swap never set
                    # _known_tip_height, so a node 240 blocks behind verified EVERY settle proof in full
                    # (5-18 min each, one per ~6 min of chain) and could never catch up — the depth gate
                    # written for exactly that case was dead on that path.
                    # UPPER MEDIAN of the advertised heights, not the max: the depth gate RELAXES
                    # verification, so its input must not be one peer's claim. With max(), a single
                    # admitted status advertising a tall-but-plausible height (the plausibility gate
                    # allows ~2x wallclock) made every remote block "deep" on every node at once, and
                    # SETTLE_PROOF_DEPTH_GATED then skipped the STARK check fleet-wide. The median needs
                    # a majority of the pool to lie; honest peers sit within a few blocks of each other,
                    # so a node catching up still sees the mesh tip. A lone peer is still its own median.
                    # NEVER FOR A HEIGHT THIS NODE ALREADY HELD (settle_proof_relaxed): a block at or below the
                    # high-water mark replaces chain this node judged itself, so it arrives by a reorg and is verified
                    # in full — the relaxation is for catch-up only.
                    _best_peer = self._mesh_height_median()
                    _deep = bool(remote) and settle_proof_relaxed(
                        settle_depth_reference(getattr(self, "_known_tip_height", 0), _best_peer,
                                               int(block["block_number"])),
                        int(block["block_number"]), self._held_high_water())
                    validate_transaction(transaction=transaction,
                                         logger=logger,
                                         block_height=block["block_number"],
                                         deep=_deep)
                except ProofUnavailable:
                    # THE THIRD OUTCOME: not valid, not invalid — NOT YET. A DA-published settle proof we do
                    # not hold says nothing about whether this block is good, so we must neither accept it
                    # nor reject it, and above all must not punish the peer that sent it. Propagate so the
                    # whole block is deferred and retried on a later pass, by which time the shards will
                    # normally have spread (da_fetch pulls k+1 from across the network).
                    #
                    # Every node applies this identically, so deferral cannot fork the fleet — a DA outage
                    # costs liveness, never safety. And the wait is bounded: past FINALITY_DEPTH the depth
                    # gate stops consulting the proof at all, so a proof that never arrives degrades to the
                    # accumulated-weight path instead of stalling this node forever.
                    raise
                except Exception as e:
                    self.logger.error(f"Failed to validate transaction during block preparation: {e}")
                    if remote:
                        # a peer's block with an invalid tx is rejected wholesale.
                        raise
                    # OWN block assembly: DROP the invalid tx and keep building. One bad mempool tx (e.g. a
                    # lingering duplicate `attest`/`reveal`, or a tx that turned invalid since it entered the
                    # pool) must NEVER abort our whole block — that stalls production until the tx clears
                    # (observed ~70-135s freezes). Removed from the pools above; drop it from the block set
                    # too. Safe in the account model: removing a tx only REDUCES spending, never invalidates
                    # the remaining txs.
                    _bad = transaction.get("txid")
                    block["block_transactions"] = [t for t in block["block_transactions"]
                                                   if t.get("txid") != _bad]

    def validate_block_producer(self, block):
        """FAIL-CLOSED authorship: recompute this slot's deterministic winner (either lane, from the epoch's
        frozen registry and its beacon) and refuse the block unless block_creator is that address, the one
        incorporate_block credits. No winner = no valid block; an unknown producer set never admits one.

        Runs inside verify_block, strictly BEFORE incorporate_block: the tip must be the block's PARENT."""
        block_number = block["block_number"]
        # the same derivation production used (block_ops.derive_header: draw from the frozen registry, RANDAO-gated)
        from ops.block_ops import derive_header
        winner = derive_header(self.memserver.latest_block, block_number)["creator"]
        if winner is None:
            raise ValueError("No eligible producer for this block (fail-closed)")
        if block.get("block_creator") != winner:
            raise ValueError(
                f"Block creator {block.get('block_creator')} is not the selected winner {winner}")

    def _record_reject(self, block, ours, theirs, layer="L1"):
        """Log a state-root divergence with OUR per-sub-DB fingerprint and count it in the daily telemetry.
        Purely diagnostic and fully best-effort — it must NEVER affect the refusal that follows. Throttled
        (see _DIVERGENCE_LOG_EVERY): the fingerprint is a full extra state walk and record_reject rewrites
        the stats file, while a diverged node retries ~1/s against every peer."""
        now = time.time()
        if (now - getattr(self, "_last_divergence_log", 0.0)) < _DIVERGENCE_LOG_EVERY:
            return
        self._last_divergence_log = now
        try:
            from ops.snapshot_ops import per_db_roots
            fp = " ".join(f"{n}={r[:8]}({c})" for n, (r, c) in sorted(per_db_roots().items()))
            self.logger.error(f"STATE DIVERGENCE ({layer}) @block {block['block_number']} "
                              f"(ours {str(ours)[:16]} vs producer {str(theirs)[:16]}) — our per-DB roots: {fp}")
        except Exception:
            pass
        try:
            from ops import rollback_stats
            rollback_stats.record_reject()
        except Exception:
            pass

    def verify_block(self, block, remote, remote_peer=None):
        """this function has critical checks and must raise a failure/halt if there is one"""
        # todo move exceptions lower (as in rollback) and avoid rising here directly
        try:

            if not valid_block_timestamp(new_block=block):
                raise ValueError(f"Invalid block timestamp {block['block_timestamp']}")

            # chain_id is INFORMATIONAL only (no longer in block_hash / signature / weight): a block is bound
            # to THIS chain by its parent-hash linkage back to our unique genesis, so a foreign or pre-reboot
            # block can never link in regardless of its chain_id label. We therefore do NOT gate consensus on
            # it — gating on the live CHAIN_ID constant is exactly what used to break sync-from-genesis after
            # a rename. (Cross-CHAIN transaction replay is still prevented by the per-tx chain_id check.)

            # The reward is RECOMPUTED from the block's parent ancestry and enforced for
            # equality (not merely range-checked): a synced block whose reward != the
            # deterministic value is rejected, closing the old "claim any reward <= cap" mint.
            # Cheap range pre-check first (also stops a negative reward wedging change_balance).
            reward = block.get("block_reward")
            # max legit reward is BASE_SUBSIDY (emission is BASE_SUBSIDY * m(r), m<=1). Cheap range guard
            # before change_balance; the exact-match check below is the real validation.
            if not isinstance(reward, int) or isinstance(reward, bool) or reward < 0 or reward > BASE_SUBSIDY:
                raise ValueError(f"Invalid block reward {reward!r}")
            from ops.block_ops import derive_header
            _hdr = derive_header(self.memserver.latest_block, block["block_number"])   # the shared derivation
            expected_reward = _hdr["reward"]
            if reward != expected_reward:
                raise ValueError(f"Block reward {reward} != deterministic {expected_reward}")

            self.validate_block_producer(block)

            # FORK-CHOICE WEIGHT (#16/#17 step 2): recompute cumulative_weight from the LOCAL parent +
            # the as-of-parent bonded registry and enforce equality (like block_reward). A relay cannot
            # forge a heavier chain: a block whose committed cumulative_weight != the deterministic
            # value is rejected. (get_bonded_registry() here is parent state — the block is not yet
            # incorporated — the same as-of-parent assumption validate_block_producer documents; once
            # in-block bond txs land, the rollback/snapshot re-verify path must reset the tip to the
            # block's parent before this runs.)
            parent_weight = self.memserver.latest_block.get("cumulative_weight", 0)
            expected_weight = parent_weight + _hdr["block_weight"]
            if block.get("cumulative_weight") != expected_weight:
                raise ValueError(
                    f"Block cumulative_weight {block.get('cumulative_weight')} != deterministic "
                    f"{expected_weight} (parent {parent_weight} + as-of-parent bonded shares)")

            # STATE-ROOT BINDING (L1): re-derive OUR as-of-parent L1 state root (tip == parent here, the same
            # committed state the producer hashed over) and ENFORCE equality with the block's committed root.
            # This is what binds L1 STATE to consensus: a node whose account/producer state diverged from the
            # producer's — a non-deterministic apply, a rollback-path bug, silent corruption — rejects the
            # block HERE instead of extending it and carrying a different state that only surfaces, with no
            # tiebreak, at snapshot sync (the betanet-7 h76000 split). A rejected block just forks off and
            # loses fork-choice; it can never become a silent state fork. DIVERGENCE IS FATAL BY DESIGN — a
            # halted node is recoverable, a node that climbs on diverged state is silent poison.
            from ops.snapshot_ops import l1_state_root
            our_state_root = l1_state_root()   # consensus subset only — block storage excluded (determinism)
            # (betanet-3's h10047-16000 repair window was deleted at the gen-22 reroll: equality is
            # enforced at every height of this generation.)
            # EVALUATED FOR ITS REFUSAL (the value was once the repair-window bound, deleted at gen 22): in verify_block a
            # block_number int() cannot parse raises and rejects the block, as it always has. Keep the evaluation.
            int(block.get("block_number") or 0)
            if block.get("state_root") != our_state_root:
                # CONFIRM BEFORE REFUSING (2026-10-19): our root came from the incremental structure (NADO_ROOT_INC=trust,
                # the default), which is checked against the full walk only periodically. A refusal must rest on the
                # walk, so a wrong incremental root can never make this node reject a valid block — it re-derives
                # the root here and only a mismatch that survives the walk refuses. INVARIANT: keep this before the reject.
                from ops.snapshot_ops import confirm_l1_state_root
                our_state_root = confirm_l1_state_root()
            if block.get("state_root") != our_state_root:
                # DIAGNOSTIC (no consensus effect): dump OUR per-sub-DB root fingerprint + count the reject.
                # Comparing this one line against another node's at the same height localizes the divergence
                # to the exact sub-DB immediately (the betanet-8 wedge needed a replay harness for this).
                # THROTTLED: a diverged node re-enters emergency ~1/s and retries every peer, and the
                # fingerprint costs a FULL extra state walk + a stats file rewrite — unthrottled it amplifies
                # the very wedge it reports. One report per _DIVERGENCE_LOG_EVERY seconds is plenty to diagnose.
                self._record_reject(block, our_state_root, str(block.get("state_root")))
                raise ValueError(
                    f"Block {block['block_number']} state_root {str(block.get('state_root'))[:16]} != our "
                    f"as-of-parent L1 state {our_state_root[:16]} — our state diverged from the producer; "
                    f"refusing to extend (would fork state while agreeing on the block body)")

            # STATE-ROOT BINDING (L2): enforce the committed L1-JUSTIFIED settled exec (cursor, root) equals
            # ours as-of-parent. Pure read of on-chain settlement attestations (⊂ state_root), so it agrees
            # whenever state_root does — it makes the L2 settled root a FIRST-CLASS, reorg-consistent header
            # value (a relay cannot ship a block claiming a settled root that isn't justified as-of-parent),
            # and gives L2 divergence its own named error rather than only surfacing at an exit claim.
            from ops.settlement_ops import settled_header_commitment
            our_exec_cursor, our_exec_root = settled_header_commitment()
            if block.get("exec_root") != our_exec_root or block.get("exec_cursor") != our_exec_cursor:
                # count/report L2 divergence too — the rejects series documents "L1/L2 root" mismatches
                self._record_reject(block, f"{our_exec_cursor}/{our_exec_root}",
                                    f"{block.get('exec_cursor')}/{block.get('exec_root')}", layer="L2")
                raise ValueError(
                    f"Block {block['block_number']} L2 settled (cursor={block.get('exec_cursor')}, "
                    f"root={str(block.get('exec_root'))[:16]}) != our as-of-parent "
                    f"(cursor={our_exec_cursor}, root={our_exec_root[:16]}) — L2 settlement view diverged; "
                    f"refusing to extend")

            # AUDIT FIX: reject a block containing duplicate reserved txs (in-block uniqueness) —
            # closes the K-withdraw bond drain / slash-escape / chain-halt, duplicate-slash over-burn,
            # and heartbeat/reveal DUPSORT desync forks.
            assert_unique_reserved(block["block_transactions"])

            # AUTHORIZATION COMMITMENT (signature aggregation). Recompute (auth_root, auth_count) from the
            # block's OWN transactions and enforce equality with what it committed inside its hash preimage.
            # This is the statement an aggregate validity proof attests, so it must be DERIVED and never
            # accepted: a prover free to choose the root would choose one covering fewer checks than the
            # block demands, and "these zero authorizations are valid" is a proof of nothing.
            #
            # BE HONEST ABOUT WHAT THIS ADDS. Because the commitment lives inside the hash preimage and
            # rebuild_block recomputes it from the block's own tx list, a block claiming the wrong root
            # already fails the rebuilt-hash check — so on the ordinary path this is redundant. It is kept
            # for two reasons: it gives the failure its own name instead of an opaque hash mismatch, and it
            # holds on any path that reaches verify_block without a full rebuild. It is a pure function of
            # committed block data, so unlike state_root a mismatch here means the BLOCK is malformed or
            # forged — never that our state drifted.
            from ops import mldsa_block_auth as _auth
            _r, _c = _auth.auth_commitments(block)
            if int(block.get("auth_count", -1)) != _c or int(block.get("auth_root", -1)) != int(_r):
                raise ValueError(
                    f"Block {block['block_number']} authorization commitment "
                    f"(root={str(block.get('auth_root'))[:16]}, count={block.get('auth_count')}) != "
                    f"recomputed (root={str(_r)[:16]}, count={_c}) — the block's committed signature "
                    f"workload does not match its own transactions")

            # DETACHED EVIDENCE, when the producer shipped an envelope. Absent -> the per-tx signatures
            # below ARE the evidence (what every block ships today). Present -> it is checked against the
            # commitment we just recomputed, with the key coming from OUR PUBKEY-ONCE resolution and never
            # from the envelope. A present-but-invalid envelope is a forgery signal and rejects the block;
            # it can never CHANGE block identity, because it lives outside the hash preimage.
            if block.get("block_auth_evidence") is not None:
                from ops.block_ops import check_block_auth_evidence
                _ok, _why = check_block_auth_evidence(block)
                if not _ok:
                    raise ValueError(f"Block {block['block_number']} authorization evidence rejected: {_why}")

            # ALWAYS validate signatures + spending (never skipped for synced/old blocks) — else a
            # malicious sync peer could feed forged, unsigned transfers that reflect would still apply.
            # Fast bootstrap = snapshot sync instead.
            self.validate_transactions_in_block(block=block,
                                                logger=self.logger,
                                                remote_peer=remote_peer,
                                                remote=remote)

            sorted_transactions = sort_list_dict(block["block_transactions"])
            return sorted_transactions

        except Exception as e:
            self.logger.error(f"Block preparation failed due to: {e}")
            raise

    def produce_block(self, block, remote, remote_peer) -> bool:
        """This function returns boolean so node can decide whether to continue with sync"""
        try:
            gen_start = get_timestamp_seconds()
            is_old = old_block(block=block)

            # #15 step 5: verify a present detached winner signature on the ORIGINAL block BEFORE the
            # deterministic rebuild drops it. Absent -> accepted (win-offline). Present-but-invalid
            # (wrong signer or bad sig) -> rejected as a forgery. The sig is off the consensus path
            # (not in the hash/weight), so this never affects which block is canonical — it only
            # refuses a tampered authorship claim and underpins equivocation slashing.
            if not verify_block_signature(block):
                raise ValueError("Invalid detached winner block signature")

            if remote:
                claimed_hash = block.get("block_hash")
                try:
                    block = self.rebuild_block(block)
                except Exception as e:
                    raise ValueError(f"Failed to reconstruct block {e}")
                # HASH-CONSISTENCY INVARIANT (anti-fork): the deterministic reconstruction must reproduce the
                # peer's CLAIMED block_hash exactly. If it doesn't, the block LIES about its hash — either a
                # forgery or a corrupted/half-reorged block (e.g. a body whose parent_hash was rewritten
                # without re-hashing). REJECT it loudly instead of silently rebuilding it to a different hash,
                # which would fork this node onto a private chain and wedge it out of consensus. Every honest
                # node computes the same hash from the same content, so a legitimate block always passes.
                if block["block_hash"] != claimed_hash:
                    raise ValueError(
                        f"Block {block['block_number']} hash mismatch: content hashes to "
                        f"{block['block_hash'][:16]} but peer claims {str(claimed_hash)[:16]} — refusing "
                        f"(forged or corrupt block; would fork us)")

            verified_block = self.verify_block(block, remote=remote, remote_peer=remote_peer)

            # BELT (own blocks only): if verify_block still dropped a tx from OUR candidate after
            # construct_block hashed it, the stored hash no longer matches the content and save_block
            # would refuse the block (anti-fork invariant), wasting the slot. Rebuild deterministically
            # from the surviving tx set — same parent + timestamp -> same winner/reward/weight, only
            # the tx set + cumulative_fees + hash change — and re-sign. Re-signing the same height is
            # safe: the abandoned candidate never left this process (nothing is broadcast before
            # incorporation), so no equivocation proof can exist against us.
            if not remote and block_content_hash(block) != block["block_hash"]:
                self.logger.warning("Own candidate mutated during verification "
                                    "(invalid tx dropped); rebuilding + re-hashing")
                block = self.rebuild_block(block)
                if self.memserver.address == block["block_creator"]:
                    sign_block(block, self.memserver.private_key, self.memserver.public_key, alg=self.memserver.keydict.get("alg"))
                verified_block = sort_list_dict(block["block_transactions"])

            self.incorporate_block(block=block, sorted_transactions=verified_block)
            self.memserver.latest_block = block

            gen_elapsed = get_timestamp_seconds() - gen_start

            # the producer is identified by the winner ADDRESS (block_creator) alone
            if self.memserver.address == block['block_creator'] and block['block_reward'] > 0:
                self.logger.warning("$$$ Congratulations! You won! $$$")

            # ONE line per block, at INFO: eight WARNING lines each (128,000 a day) buried the warnings that matter
            self.logger.info(
                f"Block {block['block_number']} {block['block_hash'][:16]} · {'from ' + str(remote_peer) if remote else 'built here'}"
                f" · {len(block['block_transactions'])} tx · {get_byte_size(block)} bytes"
                f" · winner {block['block_creator'][:16]} · reward {to_readable_amount(block['block_reward'])}"
                f" · {gen_elapsed}s{' · old' if is_old else ''}")
            return True

        except Exception as e:
            self.logger.warning(f"Block production skipped due to: {e}")
            # THE BLOCK WE CANNOT EVALUATE NAMES WHAT TO FETCH (2026-09-13). A WindowUnavailable is a
            # deferral that carries the window it needs; starting the fill HERE — where validation trips
            # over the hole — is what lets a node stuck in recovery repair itself. The production gate
            # (_rules_evaluable_at_tip) also starts it, but a node in an adoption loop never reaches that
            # gate: 185.238.249.208 sat there for an hour with its hole untouched. One fill runs at a time.
            if isinstance(e, WindowUnavailable):
                self._rec_fail("cannot evaluate the challenger draw for this block — filling the window",
                               height=block.get("block_number") if isinstance(block, dict) else None,
                               window=[e.lo, e.hi])
                self._fill_window_gaps(e.lo, e.hi)
            # remote diagnosis (/status "last_block_reject"): WHY this node refused a block its peers
            # accepted — the .26/.28 pair rejected the majority's 64916 through six opaque False returns
            # before this field existed.
            try:
                self.memserver.last_block_reject = {
                    "height": block.get("block_number") if isinstance(block, dict) else None,
                    "hash": str(block.get("block_hash"))[:16] if isinstance(block, dict) else None,
                    "error": str(e)[:200], "at": get_timestamp_seconds()}
            except Exception:
                pass
            time.sleep(1)
            return False

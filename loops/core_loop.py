"""The core thread: which chain to follow, which block to apply, and when to build one.

CoreClient runs one pass a second (run -> check_mode -> normal_mode or emergency_mode). This file holds the mode loop,
sync and fork choice. The rest of the thread's work is mixed in, one file per job: loops/block_pipeline.py (assemble,
validate, apply and produce a block), loops/chain_recovery.py (snapshot bootstrap, re-anchor, state heal, dead-fork
escape), loops/tpm_duties.py (chip enrolments), loops/history_duties.py (what history is kept and refilled) and
loops/validator_duties.py (the epoch duty, auto-bond, auto-collect, auto-vote). A part never imports this file back.
doc/leaderless-assembly.md, doc/finality.md."""
import asyncio
import threading
import time

from config import get_timestamp_seconds, get_config
from loops.block_pipeline import BlockPipeline
from loops.chain_recovery import ChainRecovery, _same_network
from loops.history_duties import HistoryDuties
from loops.pass_loop import PassLoop
from loops.tpm_duties import TpmDuties
from loops.validator_duties import ValidatorDuties
from ops import faults, fork_resolution, kv_ops, ruleset, snapshot_ops
from ops.block_ops import (
    knows_block, get_blocks_after, SYNC_BATCH_MAX, get_block_candidate, save_block, get_block, sign_block,
    get_block_hash_by_number)
from ops.data_ops import shuffle_dict
from ops.peer_ops import check_ip, qualifies_to_sync, own_ips, behind_network
from ops.pool_ops import cull_buffer
from ops.transaction_ops import remove_outdated_transactions
from protocol import EPOCH_LENGTH, FINALITY_DEPTH
from rollback import rollback_one_block, MissingParentError, FinalityViolation

# Consecutive failures to APPLY the measured majority's branch at one tip before adoption stops arguing
# and hands the node to the re-anchor ladder. LOCAL pacing: one refusal may be a bad donor, three at the
# same tip is our own state refusing the chain everyone else holds. Reset the moment the tip moves.
ADOPT_FAIL_ESCALATE_AFTER = 3

# CATCH-UP HOLD for the soft depth floor (see _depth_floor_corroborated): while the mesh's median advertised
# height is more than this many blocks above ours, the floor waits instead of probing peers per block.
SYNC_FLOOR_HOLD_GAP = 2 * FINALITY_DEPTH + EPOCH_LENGTH
# While fast-forwarding (emergency mode) BELOW the hold gap, the corroboration verdict is reused for this
# many seconds instead of re-probed per applied block: _extends_us memoizes per (peer, OUR height), and our
# height moves every block during a catch-up, so every block paid up to four blocking 3 s probes — 61 %
# of the core loop's wall time, ~4 s/block against a 6.8 s cadence, a 25-block gap that never closed
# (2026-09-06 py-spy --idle on the relay). The depth floor is the soft floor; a 20 s old "yes" advances it
# by at most a few blocks of the donor chain we are applying anyway, and a 20 s old "no" only holds it.
SYNC_CORROB_TTL_S = 20


# How often (seconds) emergency mode logs "Could not find a syncable peer". The loop still retries every
# ~1s, but a lone/bootstrap node with no reachable donor would otherwise flood the log once/sec.
NO_SYNCABLE_LOG_INTERVAL = 30
# Seconds a strictly-better-but-unheld tip must PERSIST before we call it a fork and enter emergency
# mode. Below this it is ordinary propagation lag (see minority_block_consensus). ~half a block.
MINORITY_GRACE_S = 5

# How often (seconds) to log + telemetry-count an emergency-mode entry. emergency_mode() is re-entered
# ~1/s while behind; without this throttle "Entering/Looping emergency mode" spammed the journal and a
# single continuous episode inflated the emergency counter by hundreds. A periodic heartbeat is enough.
_EMERGENCY_LOG_EVERY = 20


def majority_on_our_canonical(majority_hash, get_block_fn, canonical_hash_at_fn, number_by_hash_fn=None):
    """CORROBORATED DEPTH FINALITY predicate, extracted for direct testing. True when the peer-majority tip
    hash lies ON OUR CANONICAL CHAIN (it is our tip or one of its ancestors — peers lagging a healthy
    producer by a block still corroborate it). False when we don't have that block (we are behind another
    chain) or when we have it only as an orphan (it is on a different fork). The depth-based finality floor
    must only advance under this corroboration: a node producing alone on a minority fork otherwise
    self-finalizes it (max(prev, tip - FINALITY_DEPTH)) and becomes permanently unable to reorg back — the
    partition wedge. Two KV reads; no network.

    Pass `number_by_hash_fn` (kv_ops.number_by_hash) on every live path: only the HEIGHT of the majority
    block is needed, and get_block_fn loads the whole body (zstd + JSON, 10 MiB for a settle block) —
    the health report and the corroboration probe paid that per call (8 % of relay GIL, 2026-09-06).
    get_block_fn stays as the fallback and for the tests that drive this with fake block dicts."""
    if number_by_hash_fn is not None:
        try:
            n = number_by_hash_fn(majority_hash)
        except Exception:
            n = None
        if n is not None:
            return canonical_hash_at_fn(n) == majority_hash
        # index miss: fall through to the body lookup (a block we hold but have not indexed, and the
        # test harnesses that drive this with a fake block store) — the slow path only when it matters
    blk = get_block_fn(majority_hash)
    if not blk:
        return False
    return canonical_hash_at_fn(blk["block_number"]) == majority_hash


def root_probe_candidates(latest_block, finalized_block, earliest_block):
    """The blocks _root_known_to offers a candidate donor, in dial order. PURE, so the ORDER and the
    MEMBERSHIP can be tested without a fleet — see tests/test_root_probe_candidates.py.

    tip       -> the fast-forward precondition (donor can extend us from our latest hash)
    finalized -> the REORG precondition (donor shares our immutable prefix). Without this a forked node
                 can never select a donor at all: its tip is unknown to the majority BY DEFINITION of
                 being forked, so the reorg leg it needs is unreachable.
    earliest  -> full-sync-from-root, kept last because it is unsatisfiable on a snapshot-bootstrapped
                 network (every peer's history starts above it).

    Falsy entries are dropped, and duplicates are collapsed so a node whose tip IS its finalized block
    costs one dial, not two."""
    out, seen = [], set()
    for block in (latest_block, finalized_block, earliest_block):
        if not block:
            continue
        try:
            key = (block["block_hash"], block["block_number"])
        except (KeyError, TypeError):
            continue
        if key in seen:
            continue
        seen.add(key)
        out.append(block)
    return out


def peer_claims_heavier_tip(statuses, our_weight, have_peers, rejected_tips, min_protocol=None,
                            benched=None):
    """The caught-up production gate's predicate, extracted for direct testing (Sybil-stall guard).
    True (= do NOT mint, we may be behind) when we have peers but no statuses yet, or when any peer
    advertises a strictly heavier tip that is NOT in rejected_tips. A rejected tip is one we already
    tried and failed to sync a valid heavier chain for — counting it would let a Sybil's bogus
    weight advertisement suppress production indefinitely.

    `benched` is the set of TIP HASHES belonging to peers whose whole chain is currently out of fork
    choice (consensus_loop.reject_tip). A long-forked peer still mining publishes a new hash every
    block, so rejected_tips alone — keyed by hash — never catches up with it."""
    if have_peers and not statuses:
        return True
    if benched:
        statuses = [s for s in statuses if s.get("latest_block_hash") not in benched]
    if min_protocol is None:
        from config import get_protocol
        min_protocol = get_protocol()
    return any(s.get("latest_block_weight", 0) > our_weight
               and s.get("latest_block_hash") not in rejected_tips
               and _same_network(s, min_protocol)
               for s in statuses)


FORCE_SYNC_MAX_S = 900   # a pinned sync donor is a RECOVERY tool, never a permanent mode


class CoreClient(BlockPipeline, ChainRecovery, TpmDuties, HistoryDuties, ValidatorDuties, PassLoop):
    """thread which takes control of basic mode switching, block creation and transaction pools operations"""
    loop_name = "core loop"
    _stale_rules_logged = float("-inf")
    stale_s = 600                   # an honest pass took up to 190 s in three days on the relay (2026-12-22)

    def __init__(self, memserver, consensus, logger):
        """Wire the loop to the shared memserver/consensus state and zero the per-node guards and
        throttles the inline comments document (last-signed height, auto-* per-epoch baselines,
        log backoffs, reconcile timer)."""
        super().__init__()
        self.logger = logger
        self.logger.info("Starting Core")
        self.memserver = memserver
        self.consensus = consensus
        # AUDIT FIX (honest-signer guard): the highest block height we've attached our detached winner
        # signature to. We only ever sign a STRICTLY-higher height, so after a reorg + re-produce we
        # never sign a second, different block at a height we already signed (which a connected
        # adversary could otherwise harvest into a self-equivocation slashing proof against us).
        self.last_signed_height = -1
        # AUTO-BOND (non-consensus, opt-in via memserver.auto_bond_percent): bond a % of newly-mined
        # spendable earnings each epoch. baseline = last balance we've accounted for; throttled to one
        # auto-bond per epoch (bond isn't per-block unique-keyed, so we self-limit).
        self.last_auto_bond_epoch = -1
        self.auto_bond_baseline = None
        # A DIVIDEND IS EARNINGS TOO (2026-09-19): dividend that has been CLAIMED (a dividend_withdraw this
        # node submitted) and not yet swept into savings. The baseline above counts `produced`, which a
        # dividend never touches — so without this, auto-bond at ANY percentage swept none of it. See
        # maybe_auto_bond. Mirrored by the wallet (static/interface.js state.autoBondDividend).
        self.auto_bond_dividend = 0
        # AUTO-COLLECT (default on): sweep the presence dividend, at most once per epoch (maybe_auto_collect).
        self.last_auto_collect_epoch = -1
        self.last_auto_vote_epoch = -1
        # anti-spam backoff for the emergency-mode "Could not find a syncable peer" retry (fires every ~1s
        # while no donor is reachable — a persistent normal state on a lone/bootstrap node).
        self._last_no_syncable_log = 0
        # cooldown for the seed-anchored RE-ANCHOR (wedge recovery): re-importing a seed's snapshot is
        # expensive, so a wedged node attempts it at most once per this interval rather than every ~1s pass.
        self._last_reanchor_ts = 0
        # once-per-new-block throttle for the periodic duties in normal_mode (FFG/RANDAO/auto-*).
        self._last_duty_height = -1
        # DONOR CACHE for get_peer_to_sync_from: (peer, required_hash) of the last selected sync donor.
        # While the donor still advertises the current heaviest hash, it is re-verified with one
        # knows_block dial instead of a full pool re-scan every ~1s emergency pass.
        self._sync_donor = (None, None)
        # The donor most recently SELECTED by get_peer_to_sync_from. It is NOT cleared when a later pass finds no
        # donor (a _clear_sync_donor helper written for that, 3dcd6be2, was never called and was deleted): a
        # no-donor _reject_heaviest_tip() then passes this ip, and reject_tip strikes it only if it still
        # advertises the failed tip — a stale ip that does not is filtered out, so nobody is struck either way.
        self._last_sync_donor_ip = None
        self._minority_since = None       # first pass we saw a better-but-unheld tip (grace window)
        # LOG-ONCE guard for _candidate_pool: txids already surfaced as "Candidate excludes…" so the
        # same lingering pool tx (chiefly stale/duplicate RANDAO commit-reveal + attest txs that sit in
        # the mempool until they age out of their epoch window) is not re-logged every candidate pass.
        self._excluded_logged = set()

    def _mode(self):
        """Local production pacing (block_time is NOT consensus — verify only checks timestamp <= now, and
        there is no min-inter-block rule). Replaces the old [0,1,2,3] "period" state machine, whose
        hard-coded 10/20/40s gates assumed ~60s blocks and, at a low block_time, both mispaced production
        AND time-sliced the mempool merges (a tx arriving late in the interval could age out — tx loss).
        Now: mempool draining is CONTINUOUS (see normal_mode), and this only decides WHEN to mint:
            init     -> first block_time of uptime, don't mint yet
            produce  -> block_time elapsed since the last block -> mint
            building -> waiting out the current interval"""
        bt = self.memserver.block_time
        self.memserver.since_last_block = get_timestamp_seconds() - self.memserver.latest_block["block_timestamp"]
        if self.memserver.reported_uptime < bt:
            return "init"
        return "produce" if self.memserver.since_last_block >= bt else "building"

    def normal_mode(self):
        """The caught-up per-second pass. Keeps the single mempool within its byte budget (submitted
        txs already enter transaction_pool directly in merge_transaction — no staged buffer cascade),
        reconciles the pool with the peer majority at most once per block interval, and
        runs the best-effort periodic duties (FFG attest, RANDAO, auto-bond/collect,
        rolling-mode prune). Minting happens ONLY in the 'produce' pacing slot (block_time pacing
        is NOT consensus) and only past three gates: enough peers (min_peers == 0 permits solo
        production), no operator-forced sync, and the CAUGHT-UP gate (peer_claims_heavier_tip) —
        never mint while any peer advertises an unrejected heavier tip, or we build a divergent
        chain whose finalized tip can no longer be rolled back to reconcile."""
        try:
            self.memserver.reported_uptime = self.memserver.get_uptime()
            mode = self._mode()
            self.memserver.mode = mode

            # SINGLE MEMPOOL (2026-07): submitted txs enter transaction_pool DIRECTLY in merge_transaction,
            # so the old per-second user_tx_buffer -> tx_buffer -> transaction_pool cascade is gone. Each
            # pass: (1) EVICT any tx already MINED (its txid is in the on-chain tx-index) — at-most-once means
            # it can never be re-included, so keeping it only bloats the pool and empties block candidates
            # (the zombie cleanup for a tx that mined but reverted at the exec layer, or that a lagging peer
            # re-gossiped); (2) keep the pool within its byte budget for the peer-transferable fetch.
            # ASSIGN ONLY ON CHANGE. The property setter bumps pool_gen, which is the cache key for
            # get_transaction_pool_hash() and get_upcoming_block_hash(). Reassigning unconditionally
            # (twice) on every pass invalidated both caches ~2x/second even when nothing had changed,
            # so neither cache ever hit under load — the exact opposite of their purpose.
            with self.memserver.mempool_lock:
                pool = self.memserver.transaction_pool
                if pool:
                    # ... and (3) EVICT EXPIRED txs (max_block behind the tip) HERE, every pass — not
                    # only after producing a block ourselves. Eviction lived solely on the own-production
                    # path, so a node that rarely wins slots NEVER evicted: measured 2026-08-18 as one
                    # node re-serving an hour-dead claim to the whole fleet every reconcile (and hoarding
                    # 54 expired bonds), a permanent pool-divergence pump.
                    _tip_now = self.memserver.latest_block["block_number"]
                    kept = [t for t in pool if kv_ops.tx_get(t.get("txid")) is None
                            and t.get("max_block", 0) > _tip_now]
                    culled = cull_buffer(buffer=kept, limit=self.memserver.transaction_pool_max_bytes)
                    if len(culled) != len(pool):
                        self.memserver.transaction_pool = culled

            # MEMPOOL CONVERGENCE is handled entirely off this loop now: PUSH gossip delivers a new tx
            # to peers the instant it is accepted (ops/gossip.py, nado._gossip_worker), and the
            # txid-diff pull reconcile (peer_loop -> memserver.merge_remote_transactions) is the ~1s
            # backstop for anything a push missed. The old once-per-block full-pool UNION here
            # (replace_transaction_pool) re-downloaded a divergent peer's whole pool and is retired.

            # PERIODIC DUTIES, throttled to once per NEW BLOCK (audit): they depend only on chain
            # state (epoch windows, registries, balances), which changes exactly when the tip
            # advances — yet they ran every ~1s pass, costing 3+ full account-table scans per second
            # (ffg_finalized + two bonded-registry membership probes) on every node, forever.
            _tip_h = self.memserver.latest_block["block_number"]
            if _tip_h != self._last_duty_height:
                self._last_duty_height = _tip_h
                # FFG (#6): refresh the committee-attested finalized checkpoint.
                self.update_ffg_and_attest()
                # NO SYSTEM TX WHILE CATCHING UP (2026-09-22). Each call below builds a tx whose SIGNED
                # min_block is OUR tip + TX_INCLUSION_DELAY. After a restart this slot fires on every block
                # we re-apply, so with a tip eight blocks stale the guard is already in the past for the rest
                # of the network: the tx is eligible on arrival wherever it lands first and the mesh splits on
                # it (h193750). Once we are at the network's tip they resume; nothing here is time-critical
                # at the scale of a catch-up (ops.peer_ops.behind_network). Housekeeping below stays ungated.
                if behind_network(self.consensus.status_pool.copy(), _tip_h):
                    if not getattr(self, "_behind_noted", False):
                        self._behind_noted = True
                        self.logger.info(f"Catching up at {_tip_h}: system txs (duty, bond, collect, announce) wait for the tip")
                else:
                    self._behind_noted = False
                    # MERGED EPOCH DUTY (doc/consensus-aggregation.md): if we hold a committee seat,
                    # one tx carries FFG attest + RANDAO commit/reveal for this epoch.
                    self.maybe_epoch_duty()
                    # AUTO-BOND (opt-in): unattended-compound a % of newly-mined earnings into bonded stake.
                    self.maybe_auto_bond()
                    self.maybe_auto_collect()
                    self.maybe_auto_vote()
                    # VENDOR-ENDORSED TPM ENROLMENT (doc/tpm-attestation-without-a-ca.md): answer the enrolments
                    # this node was DRAWN to challenge. Without this every enrolment expires unanswered.
                    self.maybe_tpm_challenge()
                    # ...and enrol THIS machine's own chip, so a headless node attests itself and mines.
                    self.maybe_tpm_self_enrol()
                    # ...and tell the chain this node is willing to be drawn as a challenger.
                    self.maybe_tpm_ready()
                # ROLLING MODE (opt-in): on a pruned node, drop block bodies older than the retention window.
                self.maybe_prune_history()
                # ARCHIVE REFILL: advance earliest_block as the background canonical-chain fill (after a
                # re-anchor) lands deeper bodies. The fill thread never writes block_ends itself — that
                # file is core-thread-only — so it reports and this tick commits.
                self._maybe_advance_earliest()
                # ARCHIVE SELF-REPAIR: an archive whose history stops short of genesis fills the gap from a
                # peer that reaches deeper, without waiting for a re-anchor to trigger it.
                self._maybe_refill_archive()
                # CONSERVATION INVARIANTS (ops/invariants.py): supply is a closed system, so any "coins from
                # thin air" bug — the class this codebase has hit ~10 times — must break one of them. Runs
                # in the node so it needs no external step, throttled hard because it scans the account
                # table. LOGS, never halts: a false positive must not stop the chain.
                self.maybe_check_invariants()

            if mode == "produce":
                peers = self.memserver.peers.copy()
                """make copies to avoid errors in case content changes"""

                # CAUGHT-UP GATE (fork-while-syncing fix): never MINT while ANY peer advertises a HEAVIER tip
                # than ours — we are behind and must SYNC (fetch the canonical blocks), not build our own.
                # Minting here (win-offline relay production for the slot's winner) forks: our locally-built
                # block takes a wall-clock timestamp that differs from the canonical block's, so its hash
                # diverges; once our divergent tip finalizes we can no longer roll back to reconcile ("Rollback
                # refused (finality)"), wedging the node oscillating between two tips. This is checked FRESH
                # from status_pool (each peer's advertised latest_block_weight) rather than the lagging
                # emergency_mode/heaviest_block_hash, which are None until the weight pool fills — the window
                # that let a behind node mint 100+ divergent blocks.
                # PRODUCTIVE-FORK SELF-CHECK. Everything below reasons about being BEHIND; nothing here ever
                # asked "is the chain I am happily EXTENDING the one everyone else is on?". A node that forks
                # and keeps MINING is invisible to all three recovery routes at once: it is the heaviest tip
                # so minority_block_consensus never reports out-of-consensus, it therefore never enters the
                # emergency loop where _maybe_escape_dead_fork lives, and its tip is never frozen so the
                # escape's stall gate would refuse anyway. Observed live 2026-07-28: 208.87.242.141 forked at
                # h5627 and mined 600+ blocks alone, FFG frozen, for hours — no local route could heal it and
                # an operator had to purge the box by hand. Needing a human IS the defect.
                #
                # The check itself is the existing AUTHORITATIVE one (stranded_below_finality via
                # _maybe_escape_dead_fork): it asks peers DIRECTLY over HTTP for their hash at OUR finalized
                # height — no status pool, no advertised weights, no ffg, none of which a forked or hostile
                # peer can be trusted on. It acts only when a QUORUM disagrees and NOBODY agrees with us, and
                # it is rate-limited to one probe per DEAD_FORK_COOLDOWN_S, so a healthy node pays one cheap
                # probe round per 30 min and exits immediately.
                # DISABLED 2026-07-28, RE-ENABLED the same day once the symmetry was broken. Firing the
                # escape from normal_mode makes every node evaluate it continuously, and DEAD_FORK_QUORUM=2
                # is only half of a 4-node fleet's 3 non-self peers: in a 2-2 split BOTH pairs saw "2
                # disagree, none agree", so BOTH purged, resynced from whichever peer answered first — often
                # each other — and built PARALLEL chains. Observed live: the fleet went from one chain to two
                # sharing only genesis.
                #
                # The escape now requires a THIRD confirmation that the disagreeing majority is strictly
                # HEAVIER than us (see _maybe_escape_dead_fork), so exactly one side of a split can ever
                # purge and a mutual wipe is impossible. That is the precondition this comment used to ask
                # for, and it is a stronger one than a quorum tweak: no quorum value can distinguish the two
                # sides of a symmetric split, because both sides genuinely hold a majority against the other.
                #
                # Without this caller a productive fork is invisible to every recovery route at once — which
                # is exactly what happened next: local and .141 sat on two dead branches for hours on
                # 2026-07-28 with a perfectly correct probe (stranded, 2 disagree, 0 agree) that nothing was
                # allowed to act on. Needing a human IS the defect.
                try:
                    if self._maybe_escape_dead_fork():
                        return
                except Exception as _e:
                    # the self-check must never cost the production pass (tests/test_productive_fork_escape)
                    self.logger.warning(f"dead-fork self-check skipped: {_e}")
                # A GATE THIS CODE DOES NOT KNOW HAS FIRED (#97, ops/ruleset.py): the blocks it would build belong to a
                # branch of its own. Keep syncing and recovering; the update brings production back.
                _stale = ruleset.stale(self.memserver.latest_block["block_number"])
                if _stale:
                    if time.monotonic() - self._stale_rules_logged >= _EMERGENCY_LOG_EVERY:
                        self._stale_rules_logged = time.monotonic()
                        self.logger.warning(_stale)
                    return
                _our_w = self.memserver.latest_block.get("cumulative_weight", 0)
                # .copy(): the peer loop admits/pops status_pool entries concurrently — iterating the
                # live dict raises "dictionary changed size during iteration" and costs the whole
                # production pass (every OTHER status_pool iteration in the codebase already copies).
                _statuses = [v for v in self.consensus.status_pool.copy().values() if isinstance(v, dict)]
                # BEHIND if any peer advertises a heavier tip — OR we have peers but haven't learned their
                # tips yet (status_pool still empty right after startup/snapshot import). The latter closes
                # the window that let a just-synced node mint 100+ divergent blocks before it knew it was
                # behind. A solo node (no peers) has no statuses and mints normally.
                # SYBIL-STALL GUARD: a tip in rejected_tips (advertised heavier but we FAILED to obtain a
                # valid heavier chain for it) must not count — otherwise 2 forked-away clients advertising
                # a bogus weight keep this gate closed FOREVER (emergency sync fails, excludes the tip,
                # returns here, and the raw status still says "heavier" -> the whole network stops minting).
                # rejected_tips auto-clears every ~30s (consensus_loop), so a REAL heavier tip that merely
                # blipped is re-honoured on the next advertisement.
                _peer_ahead = peer_claims_heavier_tip(
                    statuses=_statuses, our_weight=_our_w, have_peers=len(peers) > 0,
                    rejected_tips=self.consensus.rejected_tips,
                    benched=self._benched_tip_hashes())

                # MINORITY-FORK PRODUCTION GATE. The heavier-tip gate above cannot see the fork case that
                # actually persists: production is DETERMINISTIC (same winner both sides, different tx set),
                # so after a mempool split BOTH branches advance every slot at near-equal weight — neither
                # side ever sees "heavier", and both extend their forks for hours (observed 2026-08-17/18,
                # splits at 62655 and 62895). The measured verdict CAN see it, so never extend a branch it
                # says is not the majority's.
                #
                # Cost discipline: the verdict walk is ~40 hash probes, so it must never run on the healthy
                # path. Trigger only when the peer majority's tip hash differs from OURS (gossip, free) and
                # that mismatch has PERSISTED (same 5 s hysteresis as minority_block_consensus — every block
                # boundary mismatches for the propagation second). Then consult the cached verdict:
                # POSITIVE evidence only — REORG/DEAD_FORK suppresses this slot; UNKNOWN/BEHIND never block
                # production (ignorance must not halt a partitioned node, and the probe's seeds-first
                # headcount resolves an even split toward the seeded side). Per-node suppression cannot
                # stall the network: production is replicated — any node on the majority branch builds the
                # identical canonical block.
                _maj_hash = self.consensus.majority_block_hash
                _on_minority = False
                # A majority tip that is OUR OWN ANCESTOR is not a competing branch — those peers are merely
                # behind us (a fleet booting together: two nodes still on genesis while two produce). The
                # verdict below reads that as REORG (ancestor < our tip) and suppressed the only producers,
                # freezing a 4-node testnet at block 4 with the other two stuck at genesis (2026-09-02).
                if (_maj_hash and _maj_hash != self.memserver.latest_block["block_hash"]
                        and majority_on_our_canonical(_maj_hash, get_block, get_block_hash_by_number, number_by_hash_fn=kv_ops.number_by_hash)):
                    self._prod_minority_since = None
                elif _maj_hash and _maj_hash != self.memserver.latest_block["block_hash"]:
                    _now_g = get_timestamp_seconds()
                    if getattr(self, "_prod_minority_since", None) is None:
                        self._prod_minority_since = _now_g
                    elif _now_g - self._prod_minority_since >= MINORITY_GRACE_S:
                        _vs = self._fork_state()
                        _our_w = int(self.memserver.latest_block.get("cumulative_weight", 0))
                        _hv_w = int(self.consensus.heaviest_block_weight or 0)
                        _tie_ours = (_hv_w == _our_w and self._tie_break_ours(_maj_hash) is True)
                        # NEVER suppress the strictly-heaviest branch (2026-08-23 fleet deadlock): weight
                        # is the fork-choice rule, so when no peer advertises anything heavier than OUR
                        # chain, ours IS the canonical branch regardless of headcount — the lone heaviest
                        # producer suppressed itself ("minority") while every lighter group was parked
                        # unable to reorg, and the whole network stopped minting for 20+ minutes. The
                        # docstring's "any node on the majority branch builds the identical block" only
                        # holds when the majority branch is the heaviest; when it is not, suppressing the
                        # heaviest halts the one branch everyone must converge to.
                        # STRICTLY greater: an exact tie stays with _tie_ours (the stable first-divergent
                        # tie-break) — a >= here would bypass it and revive the see-saw it fixed.
                        _ours_heaviest = _our_w > 0 and _our_w > _hv_w
                        if (_vs in (fork_resolution.REORG, fork_resolution.DEAD_FORK)
                                and not _tie_ours and not _ours_heaviest):
                            _on_minority = True
                            if _now_g - getattr(self, "_last_minority_suppress_log", 0.0) >= _EMERGENCY_LOG_EVERY:
                                self._last_minority_suppress_log = _now_g
                                self.logger.warning(f"Production suppressed: measured fork state is {_vs} — "
                                                    f"refusing to extend a minority branch")
                else:
                    self._prod_minority_since = None

                # min_peers == 0 enables SOLO production (a single node mints without a peer mesh) —
                # used for a stable single-node relay/demo where multi-node fork-choice churn is undesirable.
                #
                # POOL WARM-UP GATE: a freshly restarted node's pool is EMPTY, and deterministic
                # production turns "my pool differs" straight into a same-height fork — every deploy
                # wave seeded forks this way (blob h67007, bond h68376, duty h68345, all restart-window).
                # Don't mint until the pool has reconciled once with an ELDER peer (peer_loop sets
                # pool_warmed after a merge pass that included a peer up >= POOL_WARM_ELDER_S — a young
                # peer's pool is as empty as ours in a wave; see ops.peer_ops.pool_warm_ready). Liveness-safe: warmed is
                # forced True when there are no peers to reconcile with (solo mode) or 60 s after start
                # (a mute mesh must not stall a producer forever).
                if (not self.memserver.pool_warmed
                        and (not peers or self.memserver.get_uptime() > 60)):
                    self.memserver.pool_warmed = True
                    if peers:
                        self.logger.warning("Pool warm-up window expired unreconciled — producing anyway")
                # ISOLATION GUARD (2026-09-02): min_peers 0 means "may mint alone" — alone as in NO reachable
                # fleet, not "my peer loop is empty". If we hold no peers but a seed serves its genesis, we
                # are cut off by our own fault and must not extend a private chain (the 14-purge night).
                _isolated = (not peers) and self._seeds_answering()
                if _isolated and get_timestamp_seconds() - getattr(self, "_isolated_log", 0) >= 300:
                    self._isolated_log = get_timestamp_seconds()
                    self.logger.error("Not producing: zero peers linked while an operator seed answers directly — "
                                      "this node is isolated by its own peer path, not alone on the network")
                if (len(peers) >= self.memserver.min_peers
                        and not self._genesis_cold_start_blocked(peers)
                        and not self.memserver.force_sync_ip
                        and self.memserver.pool_warmed
                        and not _on_minority
                        and not _isolated
                        and self._rules_evaluable_at_tip()
                        and not self._tx_index_incomplete()        # blind to at-most-once -> build nothing
                        and not getattr(self.memserver, "purge_breaker", False)):
                    # PRE-ASSEMBLY TX-SET RECONCILE (leaderless assembly touch-up, doc/leaderless-assembly.md):
                    # before building, learn what our same-tip peers would build and fetch what we lack
                    # (memserver.reconcile_next_block_set). Once per tip, bounded, best-effort.
                    self._reconcile_before_build(peers)
                    block_candidate = get_block_candidate(logger=self.logger,
                                                          transaction_pool=self._candidate_pool(),
                                                          latest_block=self.memserver.latest_block
                                                          )

                    # S4.3: get_block_candidate returns None when no bonded identity is eligible
                    # (empty registry / total_shares == 0). Skip this round rather than crash.
                    #
                    # DETERMINISTIC FAST-FORWARD (fixes block gaps >> block_time on a healthy multi-producer
                    # mesh): production is byte-identical across nodes — same parent + same mempool -> same
                    # block_hash (the timestamp is OUTSIDE the hashed preimage). So being one block behind a
                    # peer does NOT require fetching that block: we can rebuild it. The old gate refused to
                    # mint whenever ANY peer advertised a heavier tip (_peer_ahead), so nodes serialised on
                    # each other's tips and the network crawled at propagation speed instead of the block_time
                    # pacing. Now: when a peer is ahead we still build the next block, and if its hash matches
                    # a tip a peer already advertises it IS the canonical next block — incorporate our own
                    # identical copy (no fetch). Only when our build matches NO advertised tip (genuine
                    # mempool divergence, or we are >1 block behind) do we hold off and let emergency sync
                    # fetch the canonical chain — so fork-safety is unchanged.
                    if block_candidate is not None:
                        behind = _peer_ahead and block_candidate["block_hash"] not in \
                            set(self.consensus.block_hash_pool.copy().values())
                        if behind:
                            # can't reconstruct the canonical tip from our own mempool -> defer to sync
                            self.logger.debug("Behind on an un-reconstructable tip; deferring to sync")
                        else:
                            # #15 step 5: sign only when LEADING (not _peer_ahead). If WE are the selected
                            # winner, attach the detached authorship signature; a relay (or a fast-forward
                            # catch-up copy) leaves it unsigned — still valid (win-offline). Not signing a
                            # fast-forward copy avoids any same-height authorship edge case while behind.
                            # INVARIANT (audit 2026-09-25 cross-generation slash replay): sign ONLY through
                            # sign_block — its message names this chain (generation + genesis), and a
                            # hand-built message here would be refused by every peer (and be slashable elsewhere).
                            if (not _peer_ahead
                                    and self.memserver.address == block_candidate["block_creator"]
                                    and block_candidate["block_number"] > self.last_signed_height):
                                sign_block(block_candidate, self.memserver.private_key, self.memserver.public_key, alg=self.memserver.keydict.get("alg"))
                                self.last_signed_height = block_candidate["block_number"]
                            self.produce_block(block=block_candidate,
                                               remote=False,
                                               remote_peer=None)

                            # same lost-update race as the drain above: snapshot-filter-reassign must be
                            # atomic vs concurrent merge_transaction appends (mempool lock). Drops txs whose
                            # max_block deadline has passed — an expired tx is NOT re-injected; the wallet
                            # re-submits a fresh one on the user's action (Re-open), never silently.
                            with self.memserver.mempool_lock:
                                self.memserver.transaction_pool = remove_outdated_transactions(
                                    self.memserver.transaction_pool.copy(),
                                    self.memserver.latest_block["block_number"])
                    else:
                        self.logger.warning("No eligible bonded producer this round; skipping production")

                # (no log for the "below min_peers / forced-sync in progress" case: it's a persistent normal
                # WAITING state that fires every ~1s loop, and the node's status is already in the periodic
                # message-loop line — logging it per iteration is pure spam.)

        except Exception as e:
            self.logger.info(f"Error: {e}")
            raise

    def _finalized_block_ref(self):
        """{block_hash, block_number} at our finality floor, or None. Our immutable prefix — the one part
        of our chain that ANY peer we could legitimately reorg toward must also carry."""
        try:
            from ops.block_ops import get_block_hash_by_number
            h = int(self.memserver.finalized_height)
            if h <= 0:
                return None
            bh = get_block_hash_by_number(h)
            return {"block_hash": bh, "block_number": h} if bh else None
        except Exception:
            faults.note()
            return None

    def _root_known_to(self, peer) -> bool:
        """the ONE network check of donor selection: can this peer actually serve us blocks?

        It asks first about the block the sync leg will ask FROM — our TIP — because that is the
        precondition _fast_forward_from documents ("the donor knows our tip, so pull the gap from it"):
        get_blocks_after is keyed off our latest hash, so a donor carrying our tip on ITS canonical chain
        can extend us.

        It used to probe our EARLIEST block instead, which is unsatisfiable on a snapshot-bootstrapped
        network and wedged this node in a re-anchor loop: after a re-anchor our earliest is whatever the
        body backfill reached (a couple of hundred blocks behind the snapshot), and the other peers are
        snapshot-bootstrapped too, so none of them has a body that deep. Every donor failed the gate ->
        "ran out of options" -> "wedged behind a heavier chain" -> re-anchor to the same snapshot ->
        repeat, parked at one height while the chain moved on.

        OUR FINALIZED BLOCK IS THE MIDDLE FALLBACK, and it is what makes a REORG donor selectable at all.
        The tip probe is a FAST-FORWARD precondition, but the reorg leg is DEFINED by the donor not knowing
        our tip (_rollback_one_for_reorg: "the donor does NOT know our tip, so our chain has diverged").
        So on a genuine fork the tip probe must fail, and if earliest is also unsatisfiable the gate
        excludes precisely the donors the reorg needs — donor selection returns None, and the node never
        rolls back even one block. Measured on betanet-15 2026-08-03: 185.100.232.131 forked at h=7143 and
        sat 431 blocks behind for over an hour with its height rising monotonically and never once dropping.
        Its tip was unknown to the majority (it was forked) and its earliest block (2735) was below the
        majority's snapshot-bootstrapped history, so every donor failed and no rollback was ever attempted.

        Accepting a donor that holds our FINALIZED block is the right criterion for that leg: the finality
        floor is immutable on our side, so any chain we may legitimately reorg onto contains it, and
        knows_block checks CANONICALITY (height -> hash on the peer's own chain) — a donor whose chain does
        NOT contain our immutable prefix still answers False. So this accepts strictly more donors than
        before, never fewer, and the "donor knows a tip it cannot extend" bait the gate exists to stop
        remains closed. Ordering is cost discipline: a healthy node matches on the tip and never dials
        the rest."""
        def _knows(block):
            if not block:
                return False
            try:
                return asyncio.run(knows_block(
                    target_peer=peer, port=self.memserver.port,
                    hash=block["block_hash"], number=block["block_number"], logger=self.logger))
            except (KeyError, TypeError):
                return False
        for block in root_probe_candidates(self.memserver.latest_block,
                                           self._finalized_block_ref(),
                                           self.memserver.earliest_block):
            if _knows(block):
                return True
        return False

    def _fetch_sync_batch(self, peer, from_hash):
        """pull one forward-sync batch (up to SYNC_BATCH_MAX blocks after from_hash) from the donor.
        Falsy on ANY failure — never raises, so it is safe to run in the emergency loop's prefetch
        thread (asyncio.run spins a private event loop per call, thread-safe)."""
        try:
            batch = asyncio.run(get_blocks_after(
                target_peer=peer,
                from_hash=from_hash,
                count=SYNC_BATCH_MAX,
                logger=self.logger))
            # RECORD HOW FAR THE CHAIN IS KNOWN TO REACH. This is the only honest source of "is the block
            # I am about to apply DEEP?": every measure derived from local state is ~0 during a sequential
            # sync, because the node's own tip IS the block it is applying. A fetched batch proves chain
            # exists above its own tail, so its tail height is a lower bound on the real tip — which is
            # exactly what the depth gate on settle-proof verification needs (protocol.SETTLE_PROOF_DEPTH_GATED).
            try:
                if batch:
                    top = max(int(b["block_number"]) for b in batch)
                    if top > getattr(self, "_known_tip_height", 0):
                        self._known_tip_height = top
            except Exception:
                pass                                   # a malformed batch is the caller's problem, not ours
            return batch
        except Exception as e:
            self.logger.error(f"Failed to fetch sync batch after {from_hash} from {peer}: {e}")
            return None

    def _donor_gate_passes(self, peer, required_hash, source_pool) -> bool:
        """The full IN-MEMORY donor gate (no network I/O), shared by the cache-revalidation and
        full-scan paths of get_peer_to_sync_from: not queued for purge, a routable non-self IP,
        and qualifies_to_sync (advertises required_hash, reachable, protocol high enough). A peer
        whose status hasn't been fetched yet is simply not qualified (protocol -1) — the old
        KeyError path BANNED it."""
        if peer in self.memserver.purge_peers_list:  # queued for purge; peer_loop flushes ~1/s
            return False
        if not check_ip(peer):
            return False
        peer_protocol = self.consensus.status_pool.get(peer, {}).get("protocol", -1)
        return qualifies_to_sync(peer=peer,
                                 peer_protocol=peer_protocol,
                                 memserver_protocol=self.memserver.protocol,
                                 unreachable_list=self.memserver.unreachable.keys(),
                                 peer_hash=source_pool.get(peer),
                                 required_hash=required_hash)["result"]

    def get_peer_to_sync_from(self, source_pool):
        """peer to synchronize pool when out of sync, critical part
        candidate tips are ordered by OBJECTIVE cumulative_weight (heaviest first); we return the first
        reachable peer advertising the heaviest tip that qualifies_to_sync.
        hash_pool argument is the pool to sort and sync from (block, tx, block producer pools).

        Cost discipline (this runs every ~1s in emergency mode): the in-memory gate
        (_donor_gate_passes) runs FIRST, and the single network round-trip (knows_block on our
        root) is dialed only for peers that passed it — the old code dialed EVERY pool peer per
        candidate hash, 5s timeout each. The last selected donor is cached: while it still
        advertises the current heaviest hash, we re-verify it with that one dial and return,
        instead of re-scanning (and re-logging) the whole pool each pass."""

        if self.memserver.force_sync_ip:
            """force sync"""
            return self.memserver.force_sync_ip

        source_pool_copy = source_pool.copy()
        source_pool_copy.pop(self.memserver.ip, None)
        """do not sync from self"""

        try:
            # #16 step 3: sync toward the OBJECTIVELY heaviest advertised tip (by cumulative_weight,
            # lowest-hash tie-break), NOT the most-advertised one (which a Sybil peer-set could
            # dominate). tip_weights includes our own tip. We only ever target the single canonical
            # (heaviest) tip — syncing toward a lighter, non-canonical tip would contradict fork-choice.
            distinct_hashes = [h for h in set(source_pool_copy.values()) if h is not None]

            # (no "No hashes to sync from" log here: it fires every ~1s core-loop pass whenever no peer has
            # advertised a tip — a persistent normal WAITING state on a lone/bootstrap node, already visible
            # in the periodic status line. When empty we just fall through and return None.)
            if not distinct_hashes:
                return None
            heaviest_hash = min(distinct_hashes,
                                key=lambda h: (-self.consensus.tip_weights.get(h, -1), h))

            # DONOR CACHE: reuse the previously selected donor while it still advertises the current
            # heaviest hash and passes the in-memory gate. Liveness is NOT assumed — the root-knowledge
            # dial re-runs (one round-trip), so a died-since donor falls through to a fresh scan instead
            # of being handed to emergency_mode, where a false knows_block(tip) would suggest a reorg.
            cached_peer, cached_hash = self._sync_donor
            if cached_peer is not None and cached_hash == heaviest_hash:
                if (self._donor_gate_passes(cached_peer, heaviest_hash, source_pool_copy)
                        and self._root_known_to(cached_peer)):
                    return cached_peer
                self._sync_donor = (None, None)

            for peer in shuffle_dict(source_pool_copy):
                if not self._donor_gate_passes(peer, heaviest_hash, source_pool_copy):
                    continue

                # in-memory gate passed -> the single network check (can this donor serve our root?)
                try:
                    if self._root_known_to(peer):
                        if peer != cached_peer:
                            self.logger.info(f"Selected sync donor {peer} for tip {heaviest_hash[:12]}")
                        self._sync_donor = (peer, heaviest_hash)
                        self._last_sync_donor_ip = peer   # attribute a later fetch failure to THIS peer
                        return peer
                    self.logger.debug(f"{peer} not qualified for sync: our root hash is unknown to them")
                except Exception as e:
                    self.logger.info(f"Peer {peer} error: {e}")
                    self.memserver.ban_peer(peer)

            self.logger.debug("Ran out of options when picking a sync donor")
            return None

        except Exception as e:
            self.logger.info(f"Failed to get a peer to sync from: hash_pool: {source_pool_copy} error: {e}")
            return None

    def minority_block_consensus(self):
        """OBJECTIVE fork-choice (#16/#17 step 3): we are out of sync ONLY when some peer advertises a
        tip whose cumulative_weight is STRICTLY GREATER than ours and we don't already hold that block.
        Equal or lower weight -> keep our tip (first-seen on ties). Peer IPs carry NO weight, so
        a Sybil peer-set cannot trigger a reorg; and even a heavier advertisement is only acted on by
        fetching the blocks, which verify_block re-derives + enforces (a lie is rejected) and the
        finality floor refuses to reorg below. Replaces the Sybil-swingable plurality majority_block_hash."""
        hh = self.consensus.heaviest_block_hash
        if hh is None:
            """not ready (no tip weights collected yet)"""
            return False
        # AUDIT FIX (same-length fork wedge): heaviest_block_hash is the GLOBAL best tip by
        # (cumulative_weight DESC, block_hash ASC) over all advertised tips INCLUDING our own. The old
        # code switched only on strictly-GREATER weight, so two honest tips at the same height (equal
        # content-independent weight, different hash) wedged forever. Switch whenever the canonical tip
        # is not ours — i.e. it is heavier, OR equal-weight with a lower hash (the deterministic
        # tie-break every node computes identically, so they all converge on the lowest-hash tip).
        if hh == self.memserver.latest_block["block_hash"]:
            """our tip IS the canonical (heaviest weight, lowest-hash tie-break) -> do not switch"""
            self._minority_since = None
            return False
        if get_block(hh):
            """we already hold the canonical tip locally; normal incorporation adopts it"""
            self._minority_since = None
            return False
        # STABLE TIE-BREAK (equal weight). Weight increments are content-independent, so a same-height
        # split is a PERMANENT exact tie — and the lowest-TIP-hash rule below the grace window re-rolled
        # every block, flipping which side should switch faster than any reorg could finish (the
        # hours-long see-saws at 62655/62895). Resolve ties at the FIRST DIVERGENT block instead
        # (_tie_break_ours): permanent, computed identically by both sides, so exactly one side switches.
        # True -> our branch is canonical: never switch. None (no evidence) -> don't switch either, but
        # keep the grace timer running so evidence arriving later acts immediately. False -> fall through
        # to the grace window and switch.
        if int(self.consensus.heaviest_block_weight or 0) == int(
                self.memserver.latest_block.get("cumulative_weight", 0)):
            _tb = self._tie_break_ours(hh)
            if _tb is True:
                self._minority_since = None
                return False
            if _tb is None:
                if self._minority_since is None:
                    self._minority_since = get_timestamp_seconds()
                return False
        # GRACE WINDOW — the fork-choice above is right, but "a better tip exists that we do not hold yet"
        # is ALSO what every normal block looks like for the second between a peer advertising it and the
        # gossip delivering it. Without hysteresis that transient reads as a fork: measured 51 emergency
        # entries an hour on a healthy 2-node fleet, each one "We are out of consensus" -> "Entering
        # emergency mode" -> "No heavier valid tip remains" ~1s later, with ZERO actual rollbacks and the
        # chain advancing at block time the whole time. Pure noise that buried real events and, per the
        # h4260 post-mortem, rollback storms are the one thing that has actually corrupted state here.
        #
        # A genuine fork persists, so a few seconds of patience costs nothing; propagation lag resolves
        # itself. Safe to defer because returning False does NOT make us mint: normal_mode's caught-up
        # gate independently refuses to produce while any peer advertises an unrejected heavier tip, so
        # during the grace we simply wait for the block instead of tearing down into sync/reorg.
        now = get_timestamp_seconds()
        if self._minority_since is None:
            self._minority_since = now
            return False
        if (now - self._minority_since) < MINORITY_GRACE_S:
            return False
        """a strictly-better tip (heavier, or equal-weight + lower hash) has PERSISTED -> sync toward it"""
        return True

    def _held_high_water(self) -> int:
        """The tallest block this node has held since start-up (settle_proof_relaxed). Seeded from the tip it started
        on; incorporate_block raises it and nothing lowers it, so after a rollback it still names the old tip."""
        hw = getattr(self, "_held_hw", None)
        if hw is None:
            hw = int((self.memserver.latest_block or {}).get("block_number", 0) or 0)
            self._held_hw = hw
        return hw

    def _mesh_height_median(self) -> int:
        """UPPER MEDIAN of the admitted statuses' advertised heights (0 with an empty pool). ONE reading for
        every consumer that must not be steerable by a single peer's claim: the settle-proof depth gate and
        the catch-up hold below. A lone peer is still its own median."""
        try:
            hs = sorted(int(v.get("latest_block_height") or 0)
                        for v in self.consensus.status_pool.copy().values()
                        if isinstance(v, dict) and isinstance(v.get("latest_block_height"), int))
            return hs[len(hs) // 2] if hs else 0
        except Exception:
            faults.note()
            return 0

    def _depth_floor_corroborated(self) -> bool:
        """_depth_floor_corroborated_probe, with its verdict reused for SYNC_CORROB_TTL_S while the node is
        fast-forwarding in emergency mode (see the constant); every other mode probes as before."""
        if not getattr(self.memserver, "emergency_mode", False):
            return self._depth_floor_corroborated_probe()
        now = time.monotonic()
        memo = getattr(self, "_sync_corrob_memo", None)
        if memo and now - memo[0] < SYNC_CORROB_TTL_S:
            return memo[1]
        verdict = self._depth_floor_corroborated_probe()
        self._sync_corrob_memo = (now, verdict)
        return verdict

    def _depth_floor_corroborated_probe(self) -> bool:
        """Whether the depth-based finality floor may advance right now: the visible network's majority tip
        must lie ON OUR CANONICAL CHAIN (majority_on_our_canonical — our tip or a recent ancestor of it,
        so peers lagging a healthy producer by a block still corroborate). No peers reporting = solo /
        bootstrap: nothing to disagree with, advance as before. A Sybil can only WITHHOLD corroboration
        (delaying our floor — the safe direction, it merely widens the honest-reorg window); it can never
        use this to force a floor onto a fork."""
        pool = self.consensus.block_hash_pool
        if not pool:
            return True
        # CATCH-UP HOLD (2026-09-02). Far behind the mesh every cheap check below fails by construction —
        # we hold nobody's advertised tip — so only the signed prefix probe can answer, and incorporate_block
        # asks this per block: up to four BLOCKING 3 s probes per applied block, memo-keyed on OUR height so
        # the memo never hits while the height moves. Measured on this node's 10k-block resync: ~4 s per
        # block, 14 blocks/min against a chain producing 10/min (a 35 h catch-up). The depth floor is the
        # SOFT floor of the two-floor model; holding it is the documented safe direction, the sync needs
        # nothing from it, and it resumes normally once we are within SYNC_FLOOR_HOLD_GAP of the tip.
        _our = int((self.memserver.latest_block or {}).get("block_number", 0) or 0)
        if self._mesh_height_median() - _our > SYNC_FLOOR_HOLD_GAP:
            return False
        # THE OBJECTIVE TIP, NOT THE PLURALITY. This used to consult `majority_block_hash`, which
        # consensus_loop.py itself documents as "the Sybil-swingable plurality … replaced [for] the BLOCK
        # chain [by] OBJECTIVE heaviest-cumulative_weight fork-choice … (Plurality is kept for the tx-pool /
        # block-producer pools, WHICH ARE NOT THE CHAIN FORK-CHOICE)". Whether our chain may finalize is a
        # chain decision, so it had no business reading the one signal peer IPs can swing.
        #
        # What that cost, observed live on 2026-07-20: seven peers advertising seven DISTINCT tips, six of
        # them on chains we do not even hold blocks for. "Majority" was therefore a ONE-VOTE plurality (14%)
        # belonging to a peer on a foreign chain, so corroboration failed and this node's finality floor sat
        # frozen for hours while its tip advanced normally — and any single peer could have done that to any
        # node, deliberately, by advertising a tip nobody shares.
        #
        # `heaviest_block_hash` is the right input and needs no new machinery: it is argmax over
        # cumulative_weight, it already EXCLUDES rejected tips and benched peers, and it always includes our
        # own tip. The guard's purpose survives intact — a node alone on a minority fork still sees a
        # strictly heavier foreign chain as heaviest and still refuses to self-finalize — while a lone forker
        # advertising an unobtainable heavier tip is benched out of the computation, exactly as fork choice
        # already treats it.
        heaviest = self.consensus.heaviest_block_hash
        if not heaviest:
            return True
        _budget = [4]      # shared prefix-probe budget for this pass (see LAGGING-PREFIX below)
        if not majority_on_our_canonical(heaviest, get_block, get_block_hash_by_number, number_by_hash_fn=kv_ops.number_by_hash):
            # LAGGING-PREFIX ESCAPE (2026-08-19, second landing of the same fix): this early return was
            # the gate the first landing never reached — a lagging node NEVER holds the heaviest
            # advertised tip (everyone is ahead of it), so this returned False before the veto-loop and
            # fallback probes below ever ran, and the floor stayed frozen (measured: still frozen at
            # 81242 after the first fix shipped; external probes confirmed every peer's signed hash at
            # our height MATCHED ours). Same principle as below: if a heaviest-class peer's signed hash
            # at OUR height equals OUR tip hash, the heavier chain CONTAINS us — we are behind it, not
            # forked from it.
            for _peer, _w in sorted(((p, w) for p, w in (self.consensus.weight_pool or {}).copy().items()
                                     if isinstance(w, int)), key=lambda kv: -kv[1])[:4]:
                if self._extends_us(_peer, _budget):
                    break
            else:
                return False
        # SOMEONE ELSE HAS TO SAY IT. The check above asks "is the heaviest tip on our chain", and for a node
        # ALONE ON A FORK the answer is trivially yes — it mines every slot unopposed, so its own tip IS the
        # heaviest and it corroborates itself. That is precisely the wedge this predicate exists to prevent,
        # and it failed open in exactly that case.
        #
        # Observed live, betanet-13 h5924 (2026-07-29): .131 built a block for the same winner, same parent,
        # same state_root, 4s earlier and without a blob tx whose min_block was that very height. It then
        # mined alone, stayed heaviest, corroborated its own depth floor up to 5974 — 50 blocks PAST the fork
        # — and became unable to roll back and rejoin. The other three had the same fork point below their
        # floor too, so nothing could reorg and the only exit left was the data-destroying dead-fork purge.
        # Had the floor stayed below 5924 on the isolated side, that node could simply have rolled back and
        # resynced the 3-node chain: a plain reorg, no purge, no lost chain data.
        #
        # So corroboration now means what the word means — an INDEPENDENT peer advertising a tip on our
        # canonical chain. Our own tip is not evidence about our own tip.
        #
        # Failing this only FREEZES the floor, which is the safe direction (it widens the honest-reorg
        # window and nothing else), and a Sybil could already achieve that by withholding corroboration.
        # HEAVIER-FOREIGN-CLAIM VETO (2026-07-30, restored + hardened; complements the independence rule
        # below, it does not replace it). Independent corroboration stops a LONE forker self-finalizing,
        # but a minority CLIQUE corroborates itself: two nodes on the same lighter branch each advertise
        # an on-chain tip for the other, so both floors advance — observed live on betanet-14 while the
        # strictly-heavier solo chain sat plainly advertised in their status pools (~92k vs ~65k weight),
        # cementing 60+ blocks of a branch fork choice says must lose. Any peer claiming strictly MORE
        # cumulative weight on a tip that is not on our canonical chain — or whose tip we cannot even
        # locate this pass (the pools refresh on different cadences; an unanswerable heavier claim is the
        # LEAST corroborated case, not a pass) — freezes the floor. Freezing is the safe direction; a
        # liar merely delays our finality and its tip re-benches on the next failed fetch.
        # LAGGING-PREFIX CORROBORATION (2026-08-19). Both checks below share a blind spot that froze this
        # node's floor for 2.5 hours ON THE CANONICAL CHAIN: majority_on_our_canonical requires us to HOLD
        # the peer's advertised tip block, but a node that is merely SLOW (overloaded host, ~30 blocks
        # behind) never holds anyone's current tip — every peer is ahead of it. Every heavier peer claim
        # was then "unanswerable" (the veto), no advertised hash was a block we hold (the corroboration
        # loop), and the floor sat frozen at 81242 across restarts while the tip followed the fleet
        # normally — starving the exec layer, which caps at finalized. "Behind on the SAME chain" is not
        # "on a different chain", and it IS corroborable: a SIGNED peer claim that its hash at OUR height
        # equals OUR tip hash proves our chain is a strict prefix of the peer's heavier one. A forker's
        # hash at our height differs (that is what forking means), so a lone forker gains nothing; the
        # betanet-14 minority clique still fails (the heavier foreign peer's hash at their height is not
        # theirs); and a liar could already grant corroboration by advertising our tip in the hash pool,
        # so no new trust is extended. Probes are memoized (_memo_probe, 90 s) and budgeted per pass —
        # unmemoized serial probing is what caused the 2026-08-18 09:00 fleet freeze. (_budget is
        # created above, before the heaviest-tip gate — ONE budget per pass, never reset mid-pass.)
        _our_w = int((self.memserver.latest_block or {}).get("cumulative_weight", 0) or 0)
        for _peer, _w in (self.consensus.weight_pool or {}).copy().items():
            if not isinstance(_w, int) or _w <= _our_w:
                continue
            _t = self.consensus.block_hash_pool.get(_peer)
            if _t is None or not majority_on_our_canonical(_t, get_block, get_block_hash_by_number, number_by_hash_fn=kv_ops.number_by_hash):
                # FOREIGN-GENERATION EXEMPTION (2026-08-20, the betanet-4 cutover): a heavier claim can
                # only veto if the claimant shares OUR genesis. Three un-purged reroll stragglers kept
                # advertising the PREVIOUS chain's ~9M cumulative weight under the new CHAIN_ID and froze
                # the fresh chain's depth floor at 0 from block 1 — but fork choice can NEVER adopt a
                # chain whose blocks cannot link to our block 0, so vetoing on its weight honors a chain
                # that is impossible to reorg onto. A probe failure keeps the veto (unknown != foreign —
                # never widen the exemption on silence).
                if not self._same_genesis(_peer):
                    continue
                if not self._extends_us(_peer, _budget):
                    return False
        # own_ips(): self-identity is a SET (dual-stack host that is also a seed) — see peer_ops.own_ips
        _me = own_ips() | {self.memserver.ip, get_config().get("ip")} - {None}
        for _peer, _hash in self.consensus.block_hash_pool.copy().items():
            if _peer in _me or not _hash:
                continue
            if majority_on_our_canonical(_hash, get_block, get_block_hash_by_number, number_by_hash_fn=kv_ops.number_by_hash):
                return True
        # nobody advertises a tip we hold — the lagging case. Ask the heaviest few directly whether
        # their chain contains our tip (see the header comment).
        for _peer, _w in sorted(((p, w) for p, w in (self.consensus.weight_pool or {}).copy().items()
                                 if isinstance(w, int) and p not in _me),
                                key=lambda kv: -kv[1])[:4]:
            if self._extends_us(_peer, _budget):
                return True
        return False

    def _same_genesis(self, peer) -> bool:
        """False when `peer`'s block 0 differs from OUR genesis — a FOREIGN-GENERATION chain (a reroll
        straggler still mining the previous chain). Its weight claims are void for finality decisions:
        fork choice can never adopt blocks that cannot link to our block 0. Memoized 600s per peer, so
        a straggler that finally purges regains standing within one TTL. A failed probe reports True
        (same genesis assumed): unknown must KEEP its veto power — freezing is the safe direction."""
        _now = time.time()
        _cache = getattr(self, "_genesis_id_cache", None)
        if _cache is None:
            _cache = self._genesis_id_cache = {}
        _hit = _cache.get(peer)
        if _hit is not None and _now - _hit[1] < 600.0:
            return _hit[0]
        try:
            from ops.peer_ops import probe_block_hash
            _ours = get_block_hash_by_number(0)
            _theirs = probe_block_hash(peer, 0, port=self.memserver.port)
            same = (not _ours) or (_theirs is None) or (_theirs == _ours)
            if not same:
                self.logger.warning(f"{peer} is on a FOREIGN-GENERATION chain (their block 0 "
                                    f"{str(_theirs)[:16]}… != ours) — its weight claims carry no veto")
        except Exception:
            same = True
        _cache[peer] = (same, _now)
        for _p in [p for p, (_s, _t) in _cache.items() if _now - _t >= 600.0]:
            _cache.pop(_p, None)                  # bounded: a churned-through peer set does not accumulate
        return same

    def _extends_us(self, peer, budget):
        """True when `peer`'s SIGNED hash claim at OUR tip height equals our tip hash — proof our chain
        is a strict prefix of the peer's (we are behind the same chain, not on a fork). Uses the same
        90 s (peer, height) memo as the fork verdict; `budget` (single-element list) caps NEW probes per
        corroboration pass so a large peer set can never serialize into a loop-freezing probe storm —
        an exhausted budget just answers False, which only delays the floor one pass (the safe
        direction)."""
        lb = self.memserver.latest_block or {}
        our_h = int(lb.get("block_number", 0) or 0)
        our_hash = lb.get("block_hash")
        if not our_h or not our_hash:
            return False
        memo = getattr(self, "_probe_memo", None)
        cached = memo is not None and memo[1].get((peer, our_h))
        # a memoized FAILURE (None-hash) must not stand for 90 s — under host load a single 3 s probe
        # timeout would otherwise pin this peer un-corroborating for the whole memo window while the
        # floor stays frozen. Successes are immutable facts and ride the memo; failures re-probe
        # whenever the budget allows.
        if not (cached and cached[0]):
            if budget[0] <= 0:
                return False
            budget[0] -= 1
            if memo is not None:
                memo[1].pop((peer, our_h), None)       # drop the cached failure so _memo_probe re-asks
        try:
            h, _seats = self._memo_probe(peer, our_h, our_h)
        except Exception:
            return False
        return h == our_hash

    def _fork_state(self):
        """Measured fork state (ops/fork_resolution.resolve), cached for FORK_STATE_TTL_S.

        Costs ~log2(depth) direct peer probes, so it is NOT run every pass — but it is the only input here
        that cannot be blinded the way consensus.status_pool can (a collapsed peer set or a wrong bench).
        Returns UNKNOWN on any failure, which every caller must treat as "change nothing"."""
        from protocol import FORK_STATE_TTL_S
        try:
            now = get_timestamp_seconds()
            cached = getattr(self, "_fork_state_cache", None)
            # TIME-KEYED ON PURPOSE. Keying this cache on the tip as well was tried (2026-09-13) and it
            # made the verdict FLAP: a healthy chain moves its tip every block, so every pass re-measured,
            # the reorg leg saw a different ancestor each time, and no adoption ever ran to completion —
            # a 4-node loopback mesh sat on 3-4 distinct tips for a whole run. The cheap status read
            # keeps its TTL; the one consumer that ROLLS BACK checks freshness itself, at the moment it
            # matters (_fresh_ancestor_for_adoption).
            if cached and now - cached[0] < FORK_STATE_TTL_S:
                return cached[1]["state"]
            from ops.peer_ops import seed_peers
            from ops.block_ops import get_block_hash_by_number
            # SEEDS FIRST. The verdict here is a per-IP headcount (fork_resolution.majority_hash), and it
            # gates the re-anchor path — so if attacker-held slots crowd the operator seeds out of the [:8]
            # window they dictate the verdict. memserver.peers came first, so on a node with >=8 peers the
            # seeds were sliced off entirely. _maybe_escape_dead_fork already orders seeds first; match it.
            # NEVER PROBE OURSELVES. This node's config ip can BE a seed (it is: 38.242.201.206 is
            # DEFAULT_SEED_PEERS[0]), so seeds-first would otherwise guarantee our own IP in slot 0 — we
            # would answer our own fork-state question with our own hash and count it in the tally.
            # ops/peer_ops.py:285 already applies exactly this carve-out to the dial set; mirror it here.
            # own_ips(): self-identity is a SET (dual-stack host that is also a seed) — see peer_ops.own_ips.
            # This site kept probing OURSELVES after the other three were fixed: our own /hash_attest answered
            # in 3.7 s from the loaded relay, and majority_hash waits for the slowest probe of the round.
            _me = own_ips() | {self.memserver.ip, get_config().get("ip")} - {None}
            peers = [p for p in dict.fromkeys(list(seed_peers()) + list(self.memserver.peers))
                     if p not in _me][:8]
            if not peers:
                return fork_resolution.UNKNOWN
            tip = self.memserver.latest_block["block_number"]
            # HARD floor, not depth (two-floor model): classify() calls a fork DEAD (unrecoverable by
            # rollback) only below what rollback actually refuses to cross. Using the depth floor here is
            # what turned every >45-block fork into a floor-crossing "wedge recovery"; above the hard floor
            # the verdict is now REORG and the ordinary rollback leg handles it.
            from ops.account_ops import get_hard_finality as _ghf
            # A SILENT PEER IS DIALLED TWICE PER VERDICT, NOT ONCE PER ROUND (2026-12-16). majority_hash waits
            # for the slowest probe of every round, and an unreachable seed costs its full timeout twice
            # (hash_attest, then the get_block fallback) — ~6 s on each of the ~57 rounds of a 4-deep split.
            # The relay sat 17 min on a fork it had already measured: every verdict took ~4 min, nearly all of
            # it waiting on one dead seed. A peer that has not answered twice in THIS verdict adds nothing to a
            # later round (only answers count), so it is skipped for the rest of the verdict — and only here:
            # _extends_us re-asks failures on purpose, and the next verdict dials every peer afresh.
            _silent = {}

            def _probe(peer, h):
                if _silent.get(peer, 0) >= 2:
                    return None, 0
                r = self._memo_probe(peer, h, tip)
                if not (r[0] if isinstance(r, tuple) else r):
                    _silent[peer] = _silent.get(peer, 0) + 1
                return r
            verdict = fork_resolution.resolve(
                our_hash_at=get_block_hash_by_number,
                tip=tip, finalized=_ghf(), peers=peers, probe=_probe)
            # STAMPED WHEN THE VERDICT EXISTS, not when the measurement began: stamped with the pre-resolve
            # `now`, a verdict that took longer than FORK_STATE_TTL_S was born expired, so the emergency loop
            # threw away the reorg verdict check_mode had just paid for and measured it again (2026-12-16:
            # 10:04:08 and 10:08:10, both reorg ancestor=706290, before the rollback began).
            self._fork_state_cache = (get_timestamp_seconds(), verdict)   # FULL verdict: the reorg leg needs the ancestor too
            self.logger.info(f"Fork state: {verdict['state']} (ancestor={verdict['ancestor']}, "
                             f"tip={tip}, probes={verdict['probes']})")
            return verdict["state"]
        except Exception as e:
            self.logger.warning(f"fork-state probe failed: {e}")
            return fork_resolution.UNKNOWN

    def _fork_verdict(self):
        """The full measured verdict {state, ancestor, ...} behind _fork_state(), same cache. The reorg
        leg is gated on this rather than on one donor's word — see emergency_mode."""
        state = self._fork_state()
        cached = getattr(self, "_fork_state_cache", None)
        if cached and isinstance(cached[1], dict):
            return cached[1]
        return {"state": state, "ancestor": None}

    def _rec_fail(self, why, **detail):
        """Like _rec but PERSISTENT: failures land in their own /status field ("recovery_fail") that the
        phase stream does not overwrite — a failure frame lived ~3 s before the next phase clobbered it,
        unpollable from outside."""
        try:
            self.memserver.recovery_fail = {"why": why, "at": get_timestamp_seconds(),
                                            "tip": self.memserver.latest_block.get("block_number"), **detail}
        except Exception:
            faults.note()

    def _rec(self, phase, **detail):
        """Publish the recovery state machine's current step to /status ("recovery" field). Two nodes
        (.26/.28, 2026-08-18) sat wedged behind opaque restarts with no shell access — the only readable
        surface was their status page, so the recovery path now narrates itself there: verdicts, adoption
        steps, refusals, and the last swallowed exception. Costs a dict assignment."""
        try:
            self.memserver.recovery_debug = {"phase": phase, "at": get_timestamp_seconds(),
                                             "tip": self.memserver.latest_block.get("block_number"),
                                             **detail}
        except Exception:
            faults.note()

    def _memo_probe(self, peer, h, tip):
        """probe_block_hash_signed with a 90 s (peer, height) memo. A verdict round is ~46 probes and the
        binary search re-asks the same heights every FORK_STATE_TTL_S — unmemoized, each emergency pass
        burned ~65 s of serial probing, the core loop hit 140 s/pass, and the whole fleet starved each
        other's event loops into timeouts (the 2026-08-18 09:00 freeze). Answers are immutable facts about
        committed heights, so a short memo is safe; it dies with the verdict cache."""
        from ops.peer_ops import probe_block_hash_signed
        now = time.monotonic()
        memo = getattr(self, "_probe_memo", None)
        if memo is None or now - memo[0] > 90:
            memo = (now, {})
            self._probe_memo = memo
        key = (peer, int(h))
        if key in memo[1]:
            return memo[1][key]
        r = probe_block_hash_signed(peer, h, port=self.memserver.port, timeout=3, tip_hint=tip,
                                    self_address=self.memserver.address)   # never our own answer
        memo[1][key] = r
        return r

    def _inline_tip_swap(self):
        """ONE-BLOCK TIE FAST PATH (2026-08-19). Every organic fork this week was a single divergent
        block that self-heals — but healing went through full emergency recovery (verdict probing,
        donor selection, mode churn), freezing finality for minutes over a paper cut (30 min at 14:20,
        which is also what pushed the exec layer visibly behind L1). When the measured verdict already
        says REORG with the ancestor exactly ONE below our tip, the entire fix is: fetch the sibling
        branch, verify it, roll back one block, apply — which is precisely _adopt_branch(tip-1), the
        tested possession-before-rollback path. Run it INLINE from check_mode and skip emergency mode
        entirely; production and duty flow continue on the very next pass, so finality never freezes.
        Anything deeper (ancestor < tip-1, UNKNOWN/BEHIND verdicts, refused rollbacks) falls through
        to the existing machinery unchanged. Fork-choice is untouched: minority_block_consensus has
        already decided WE are the yielding side before this runs — this only changes how cheaply the
        yield happens."""
        try:
            v = self._fork_verdict()
            tip = int(self.memserver.latest_block["block_number"])
            if v.get("state") != fork_resolution.REORG or v.get("ancestor") != tip - 1:
                return False
            adopted = self._adopt_branch(tip - 1)
            if adopted is True:
                self._fork_state_cache = None      # the tip this verdict described no longer exists
                self._rec("inline_tip_swap", h=tip)
                self.logger.warning(f"One-block split at {tip} resolved inline — emergency skipped")
                return True
            return False
        except Exception as e:
            self.logger.info(f"Inline tip swap declined: {e}")
            return False

    def _adopt_heaviest_pairwise(self):
        """THE NO-MAJORITY ESCAPE (fork_resolution.pairwise_ancestor doc): a multi-way scatter gives every
        node an UNKNOWN verdict, UNKNOWN correctly never reverts, and the fleet deadlocks — each branch
        producing alone. Weight still exists without a majority: find the common ancestor with the ONE
        peer advertising the strictly-heaviest tip and possession-adopt its branch. Returns the same
        tri-state as _adopt_branch (True adopted / False nothing usable / None escalate)."""
        try:
            hh = self.consensus.heaviest_block_hash
            hw = int(self.consensus.heaviest_block_weight or 0)
            our_w = int(self.memserver.latest_block.get("cumulative_weight", 0))
            if not hh or hw <= our_w:
                return False
            src = next((ip for ip, st in self.consensus.status_pool.copy().items()
                        if isinstance(st, dict) and st.get("latest_block_hash") == hh), None)
            if not src:
                # stale-hash race (see _adopt_branch): take the strictly-heaviest advertiser instead
                best_w, src = our_w, None
                for ip, st in self.consensus.status_pool.copy().items():
                    if isinstance(st, dict):
                        try:
                            w = int(st.get("latest_block_weight") or 0)
                        except (TypeError, ValueError):
                            continue
                        if w > best_w and st.get("latest_block_hash"):
                            best_w, src = w, ip
                if not src:
                    return False
            from ops.account_ops import get_hard_finality
            from ops.block_ops import get_block_hash_by_number
            tip = int(self.memserver.latest_block["block_number"])
            anc = fork_resolution.pairwise_ancestor(
                get_block_hash_by_number, tip,
                lambda h: (lambda r: r[0] if isinstance(r, tuple) else r)(self._memo_probe(src, h, tip)),
                floor=get_hard_finality())
            if anc is None or anc >= tip:
                return False
            self.logger.warning(f"No probe majority but {src} advertises a strictly-heavier branch "
                                f"(w {hw} > {our_w}); pairwise ancestor {anc} — attempting adoption")
            return self._adopt_branch(anc)
        except Exception as e:
            self.logger.warning(f"pairwise adoption failed: {e}")
            return False

    def _reconcile_before_build(self, peers):
        """Run memserver.reconcile_next_block_set ONCE per tip, right before we assemble (the production
        pacing slot fires once per block_time, so this is once per block). Logs only when it changed
        something or found disagreement — a quiet mesh stays quiet."""
        tip = self.memserver.latest_block.get("block_hash")
        if getattr(self, "_reconciled_tip", None) == tip:
            return
        self._reconciled_tip = tip
        try:
            t0 = time.monotonic()
            r = self.memserver.reconcile_next_block_set(peers)
            if r.get("fetched") or (r.get("same_tip") and r.get("agreed", 0) < r.get("same_tip", 0)):
                self.logger.info(f"Pre-build reconcile: {r} in {time.monotonic() - t0:.2f}s")
        except Exception as e:
            self.logger.info(f"Pre-build reconcile skipped: {e}")

    def _tie_break_ours(self, hh):
        """STABLE equal-weight fork choice, wired to the measured verdict: True = our branch is canonical,
        False = theirs is, None = no evidence either way (which never switches or suppresses anything).

        Weight increments are content-independent, so a same-height split is a PERMANENT exact tie — and
        the old lowest-TIP-hash tie-break re-rolled every block, flipping the verdict faster than any
        reorg could complete (the hours-long see-saws at 62655/62895). The FIRST DIVERGENT block
        (ancestor+1) never changes as branches grow: both sides compute one permanent winner
        (fork_resolution.tie_winner) and exactly one side reorgs, once. Ours is a local index read;
        theirs is one probe of a peer advertising `hh`, cached per-ancestor for FORK_STATE_TTL_S."""
        from protocol import FORK_STATE_TTL_S
        try:
            v = self._fork_verdict()
            anc = v.get("ancestor")
            if v.get("state") != fork_resolution.REORG or anc is None:
                return None
            ours = get_block_hash_by_number(anc + 1)
            if not ours:
                return None
            now = time.monotonic()
            cached = getattr(self, "_tie_theirs_cache", None)
            if cached and cached[0] == anc and now - cached[2] < FORK_STATE_TTL_S:
                theirs, theirs_blk = cached[1], cached[3]
            else:
                from ops.peer_ops import probe_block_hash, fetch_block_by_hash
                theirs, theirs_blk = None, None
                for ip, st in self.consensus.status_pool.copy().items():
                    if isinstance(st, dict) and st.get("latest_block_hash") == hh:
                        theirs = probe_block_hash(ip, anc + 1, port=self.memserver.port)
                        if theirs:
                            # the BODY too: the tie-break prefers the more complete tx set
                            # (fork_resolution.tie_winner) — a missing body degrades to the hash rule
                            theirs_blk = fetch_block_by_hash(ip, theirs, port=self.memserver.port)
                            break
                self._tie_theirs_cache = (anc, theirs, now, theirs_blk)
            if not theirs or theirs == ours:
                return None
            ours_blk = get_block(ours)
            o_ids = ([t.get("txid") for t in ours_blk.get("block_transactions", [])]
                     if isinstance(ours_blk, dict) else None)
            t_ids = ([t.get("txid") for t in theirs_blk.get("block_transactions", [])]
                     if isinstance(theirs_blk, dict) else None)
            if o_ids is None or t_ids is None:
                o_ids = t_ids = None                     # one side unknown -> hash rule on both sides
            return fork_resolution.tie_winner(ours, theirs, o_ids, t_ids) == "ours"
        except Exception as e:
            self.logger.warning(f"tie-break probe failed: {e}")
            return None

    def _reapply_local_branch(self, old_tip):
        """Restore OUR branch from the local store after a failed adoption: the bodies were never deleted
        (they are content-addressed), so walk old_tip's parent chain down to the current (rolled-back) tip
        and re-apply forward through the one canonical apply path. Best-effort — a partial restore leaves
        the node lower but consistent, and ordinary sync continues from there."""
        try:
            chain = []
            b = old_tip
            while isinstance(b, dict) and b.get("block_number", 0) > self.memserver.latest_block["block_number"]:
                chain.append(b)
                b = get_block(b.get("parent_hash")) or None
            for blk in reversed(chain):
                if not self.produce_block(block=blk, remote=True, remote_peer=None):
                    break
            self.logger.warning(f"Re-applied our own branch back to {self.memserver.latest_block['block_number']} "
                                f"after a failed adoption")
        except Exception as e:
            self.logger.error(f"local branch re-apply failed: {e}")

    def _roll_to(self, anc) -> bool:
        """Roll our chain back to the measured ancestor `anc`. True when the tip stands there; False when the rollback
        budget or a finality floor refused, and then our own branch is back in place.

        The span is MEASURED, so the budget is exactly what the roll needs, hard-capped by the backstop (the finality
        floor still refuses per block; see _rollback_one_for_reorg).

        INVARIANT: a refused roll never abandons the node mid-branch (2026-08-23: a refused burst left the tip at 43549,
        neither our old tip nor the ancestor, a state nobody chose, with production suppressed). Our bodies are
        content-addressed and still in the store, so restore the branch we came from, THEN let the caller escalate. The
        deep catch-up path had its own copy of this loop without the restore until 2026-12-23: keep ONE roll."""
        from protocol import FINALITY_HARD_BACKSTOP
        old_tip = self.memserver.latest_block
        self.memserver.rollbacks = 0
        span = int(old_tip["block_number"]) - int(anc)
        budget = min(max(span, self.memserver.max_rollbacks), FINALITY_HARD_BACKSTOP)
        while self.memserver.latest_block["block_number"] > anc:
            if self._rollback_one_for_reorg(ancestor=anc, budget=budget):
                self._reapply_local_branch(old_tip)
                return False
        return True

    def _record_fork_seed(self, staged, anc, src):
        """FORK FORENSICS: the one moment both branches are in hand, ours still referenced, theirs staged. Record the
        FIRST divergent block's difference (the fork's seed) before the roll deletes our side's locators. Answers "what
        actually forks this chain" with data instead of theory: divergent tx sets point at propagation (which tx, which
        kind), identical tx sets point at ordering/creator/timestamp. Appended to ~/nado/fork_diffs.jsonl + the latest on
        /status. Never raises: a record is not worth a recovery."""
        try:
            import json as _json
            from ops.data_ops import get_home as _gh
            for _blk in staged:
                _n = int(_blk.get("block_number", -1))
                _oh = get_block_hash_by_number(_n)
                _ob = get_block(_oh) if _oh else None
                if not isinstance(_ob, dict) or _ob.get("block_hash") == _blk.get("block_hash"):
                    continue
                # WHO SENT IT, IN WHICH FORM, WITH HOW MUCH WINDOW LEFT (2026-09-22): the duty diagnosis that
                # day took two hours because a record held a short txid and nothing else — every split tx
                # had to be found again in a block, and the ones that were LOST (never landed) could not be
                # found at all. Fields 4-6: sender prefix, "w" windowed / "x" exact-landing, blocks of
                # window remaining at the split height. Append-only: readers of [0..2] are unchanged.
                _sig = lambda b: sorted((t.get("recipient"),
                                         (t.get("data") or {}).get("op") if isinstance(t.get("data"), dict) else None,
                                         str(t.get("txid"))[:16],
                                         str(t.get("sender"))[:10],
                                         "w" if t.get("min_block") else "x",
                                         int(t.get("max_block") or 0) - _n)
                                        for t in (b.get("block_transactions") or []))
                _so, _st = _sig(_ob), _sig(_blk)
                _d = {"at": get_timestamp_seconds(), "h": _n, "anc": int(anc), "src": src}
                if _so != _st:
                    _d["only_ours"] = [list(t) for t in _so if t not in _st][:6]
                    _d["only_theirs"] = [list(t) for t in _st if t not in _so][:6]
                else:
                    _d.update({"same_txs": len(_so), "creator_ours": str(_ob.get("block_creator"))[:12],
                               "creator_theirs": str(_blk.get("block_creator"))[:12],
                               "ts_ours": _ob.get("block_timestamp"), "ts_theirs": _blk.get("block_timestamp")})
                self.memserver.last_fork_diff = _d
                with open(f"{_gh()}/fork_diffs.jsonl", "a") as _f:
                    _f.write(_json.dumps(_d) + "\n")
                break                                    # the first divergent block is the seed
        except Exception:
            faults.note()
            pass

    def _adopt_branch(self, anc):
        """POSSESSION-BEFORE-ROLLBACK: never revert a real block until the competing branch is HELD and
        pre-verified. The old order (roll toward the ancestor, then hope a donor serves the better chain)
        made disruption free: any advertisement that survived the verdict probes cost us real rollbacks
        and churn even when nothing valid was ever served. Now the branch is fetched FIRST — walked by
        parent_hash from the advertised tip down to the measured ancestor, each block checked for content
        hash and linkage, the claimed weight checked against ours — and only then do we roll to the
        ancestor and apply it through the one canonical apply path (produce_block -> verify_block, which
        re-derives and ENFORCES everything the pre-check cannot know without state). A branch that fails
        mid-apply costs the attacker a benched tip and us seconds: our own bodies are still in the store
        and _reapply_local_branch restores them.

        Returns True (adopted), False (nothing usable — caller waits/strikes), or None (rollback refused:
        budget/floor — caller escalates to the re-anchor ladder, exactly as before)."""
        anc = self._fresh_ancestor_for_adoption(anc)
        if anc is None:
            return False                                   # the fresh verdict is not a reorg: nothing to adopt
        hh = self.consensus.heaviest_block_hash
        our_w = self.memserver.latest_block.get("cumulative_weight", 0)
        src = next((ip for ip, st in self.consensus.status_pool.copy().items()
                    if isinstance(st, dict) and st.get("latest_block_hash") == hh), None)
        if not src:
            # THE STALE-HASH RACE. heaviest_block_hash is derived from gossip, and on a 6 s chain every
            # peer has advertised a NEWER tip by the time this scan runs — so the exact-hash lookup missed,
            # adoption returned False, and the next pass raced the same way. Observed live 2026-08-18: the
            # .26/.28 pair sat ONE BLOCK off the majority chain for 15+ minutes, failing this lookup every
            # pass. The branch matters, not the momentary tip: fall back to the strictly-heaviest
            # advertising peer and walk from ITS current tip — possession + full validation vet whatever
            # branch it actually serves.
            best_w, best_ip, best_tip = int(our_w), None, None
            for ip, st in self.consensus.status_pool.copy().items():
                if not isinstance(st, dict):
                    continue
                try:
                    w = int(st.get("latest_block_weight") or 0)
                except (TypeError, ValueError):
                    continue
                if w > best_w and st.get("latest_block_hash"):
                    best_w, best_ip, best_tip = w, ip, st["latest_block_hash"]
            if best_ip is None:
                return False
            src, hh = best_ip, best_tip
        if not hh:
            return False
        anc_hash = get_block_hash_by_number(anc)
        if not anc_hash:
            return False
        from ops.block_ops import block_content_hash
        from protocol import FINALITY_HARD_BACKSTOP
        self._rec("adopt_fetching", src=src, start=str(hh)[:12])
        staged, cur = [], hh
        for _ in range(FINALITY_HARD_BACKSTOP + EPOCH_LENGTH):
            # RESTART-PROOF RATCHET: bodies are content-addressed, so persist every fetched block
            # immediately and check the LOCAL store first on the next attempt. The .26/.28 pair was
            # restart-looping (cause on their boxes, not reachable from here), and every restart threw
            # away a half-finished 300-block staged walk — the fetch could never outlive the process.
            # Now each short life fetches what is still missing and the walk completes across lives.
            b = get_block(cur) or None
            if not isinstance(b, dict):
                b = asyncio.run(snapshot_ops.fetch_block(src, self.memserver.port, cur))
                if not isinstance(b, dict) or b.get("block_hash") != cur:
                    self._rec_fail("donor stopped serving", at_hash=str(cur)[:12], src=src)
                    self.logger.info(f"Branch adoption: {src} stopped serving its own branch at {cur[:12]}")
                    self._reject_heaviest_tip()
                    return False
                try:
                    if b.get("block_number", 0) != 0 and block_content_hash(b) != b["block_hash"]:
                        raise ValueError("content hash mismatch")
                except Exception as e:
                    self._rec_fail(f"forged/corrupt: {e}", src=src)
                    self.logger.warning(f"Branch adoption: {src} served a forged/corrupt block ({e}) — benching")
                    self._reject_heaviest_tip()
                    return False
                save_block(b, logger=self.logger)          # the ratchet: survives our next restart
            staged.append(b)
            ph = b.get("parent_hash")
            # GRAFT-POINT DISCOVERY (2026-08-23). `anc` was measured against the MAJORITY's chain, but the
            # branch being walked comes from the heaviest ADVERTISER — a different branch whenever majority
            # and weight disagree, and possibly an EXTENSION OF OUR OWN chain (we adopt the branch we are
            # already on after it out-runs us). Walking blindly down to `anc` then rolled back every shared
            # block just to re-apply it — observed live at 43589: an 84-block rollback (exhausting the
            # 40-block budget mid-burst, abandoning the node at 43549) where the correct action was a
            # 7-block fast-forward. The walk itself knows better: the FIRST staged block whose parent we
            # already hold at parent height IS the true graft point — everything below it is shared by
            # parent-linkage, so roll exactly to there and no further.
            _bn = int(b.get("block_number", 0))
            if ph and get_block_hash_by_number(_bn - 1) == ph:
                anc, anc_hash = _bn - 1, ph
                break
            if not ph or _bn <= int(anc):
                self._rec_fail("walk missed the ancestor", ancestor=int(anc), src=src)
                self._reject_heaviest_tip()
                return False                       # walk missed the measured ancestor — inconsistent branch
            cur = ph
        else:
            # DEEP CATCH-UP: the branch from the advertised tip to our ancestor is longer than the staging
            # cap — not an illegal reorg, just a long absence (OUR side of the fork is still bounded by the
            # hard floor; THEIR side is however far the majority ran while we were away). Possession of the
            # whole branch is impractical here, and unnecessary: the ROLL part is still small
            # (ancestor-bounded, verdict-backed by the multi-peer hash probes — the substantiation the
            # free-rollback fix actually requires), and everything after it is ordinary forward sync with
            # full per-block validation. Roll to the ancestor, drop the spent verdict, and let the next
            # pass's donor flow fast-forward from the common chain (knows_block at the ancestor is True on
            # every majority donor).
            # RE-MEASURE THE GRAFT BEFORE ROLLING (2026-09-13). The staging walk above discovers the true
            # graft point and rolls no further; this path never did — it rolled straight to `anc`, a
            # verdict that may be minutes and a hundred blocks stale on a node that kept syncing. The
            # walk's own reasoning applies here unchanged: every block below the first one we share with
            # the donor is ours already, and reverting it is pure loss plus a re-apply that can fail.
            # One peer, ~log2(depth) probes, the same pairwise search the no-majority escape uses.
            from ops.peer_ops import probe_block_hash as _pbh
            try:
                _graft = fork_resolution.pairwise_ancestor(
                    get_block_hash_by_number, int(self.memserver.latest_block["block_number"]),
                    lambda h: _pbh(src, h, port=self.memserver.port, timeout=5), floor=int(anc))
            except Exception:
                _graft = None
            if _graft is not None and int(_graft) > int(anc):
                self.logger.warning(f"Branch adoption: measured ancestor {anc} is stale — we share the donor's "
                                    f"chain through {_graft}; rolling only to there")
                anc = int(_graft)
            self.logger.warning(f"Branch adoption: majority branch longer than the staging cap — rolling to "
                                f"the ancestor {anc} and continuing by forward sync")
            if not self._roll_to(anc):
                return None                        # budget/floor refused: escalate (re-anchor)
            self._fork_state_cache = None
            return False                           # not adopted here — the donor flow finishes the job
        staged.reverse()
        if int(staged[-1].get("cumulative_weight", 0)) <= int(our_w):
            self._rec_fail("possession disproved the weight claim", src=src)
            self._reject_heaviest_tip()
            return False                           # possession disproved the advertisement
        self._record_fork_seed(staged, anc, src)
        old_tip = self.memserver.latest_block
        self._rec("adopt_rolling", src=src, staged=len(staged), to=int(anc))
        if not self._roll_to(anc):
            self._rec("adopt_roll_refused", to=int(anc))
            return None                            # budget/floor refused mid-burst: escalate (re-anchor)
        self._rec("adopt_applying", src=src, staged=len(staged))
        for blk in staged:
            if not self.produce_block(block=blk, remote=True, remote_peer=src):
                rej = getattr(self.memserver, "last_block_reject", None) or {}
                if "our state diverged from the producer" in str(rej.get("error", "")):
                    # NOT the donor's fault — OUR committed state is corrupt at a parent whose HASH we
                    # agree on (the h4260 rollback-asymmetry class: hours of roll-and-remine cycles left
                    # residue no rollback can fix, observed on .26/.28 with three different state roots at
                    # one agreed block). No branch will ever validate on top of a wrong state DB, so
                    # striking donors is self-harm: ESCALATE to the re-anchor ladder — a snapshot import
                    # replaces the state wholesale (quorum-vouched), and canonical restore keeps our
                    # bodies. Restore our branch first so we stay self-consistent until it lands.
                    self.logger.error(f"Branch adoption: our L1 state is CORRUPT at agreed parent "
                                      f"{int(anc)} ({rej.get('error', '')[:120]})")
                    self._reapply_local_branch(old_tip)
                    # A BRANCH WE CANNOT APPLY DOES NOT GET TO PIN US. Same reasoning as the sync leg: the
                    # message is identical whether our state is wrong or theirs, and leaving the advertiser
                    # unbenched is what let two gap-ridden nodes freeze nine correct ones. Bounded and
                    # auto-clearing, so being wrong about it costs one retry, not a stall.
                    self._reject_heaviest_tip()
                    # TRY THE REPAIR THAT NEEDS NOBODY, FIRST (2026-09-13). This escalated straight to the
                    # re-anchor ladder, which requires a peer advertising a strictly-heavier chain WITH a
                    # snapshot above our finality floor. When the divergence is recent that donor does not
                    # exist — snapshots are periodic and the fleet is only a few blocks ahead — so the node
                    # looped: adopt, state corrupt, re-anchor, "no peer advertises ... staying put", adopt.
                    # Measured on the relay at 77902 with the fleet 34 blocks ahead: the ladder could never
                    # fire and the cheap fix was never reached.
                    #
                    # Reverting our own tip needs no donor at all, and the divergence entered while APPLYING
                    # it — so undo that block from the journal and let the ordinary path re-apply it. Bounded
                    # by STATE_HEAL_MAX_DEPTH; when the window is spent it falls through to the ladder
                    # exactly as before, which is the right remedy for corruption older than we may revert.
                    if self._heal_state_divergence():
                        return None
                    self._rec_fail("own state corrupt at agreed parent — escalating to re-anchor",
                                   height=blk.get("block_number"))
                    self.logger.error("Rollback did not clear it — re-anchoring to a quorum snapshot")
                    return None
                self._rec_fail("block failed full validation",
                          height=blk.get("block_number"), src=src)
                self.logger.warning(f"Branch adoption: block {blk.get('block_number')} from {src} failed "
                                    f"full validation — restoring our own branch")
                self._reapply_local_branch(old_tip)
                self._reject_heaviest_tip()
                # A BRANCH THE MEASURED MAJORITY HOLDS AND WE CANNOT APPLY IS OUR PROBLEM (2026-09-13). One
                # refusal can be a bad donor; the same refusal on every pass at the same tip cannot — the
                # verdict says the majority is on that branch, so the state that refuses it is ours. This
                # returned False every time ("the donor flow finishes the job"), and nothing ever
                # escalated: 185.238.249.208 looped for an hour, 350 blocks behind, striking honest donors.
                # After ADOPT_FAIL_ESCALATE_AFTER consecutive failures at one tip, hand it to the re-anchor
                # ladder exactly as a refused rollback does — the state gets replaced, not re-argued.
                if self._note_adopt_validation_failure(blk.get("block_hash")):
                    self._rec_fail("majority branch refused repeatedly at this tip — escalating to re-anchor",
                                   height=blk.get("block_number"), src=src)
                    return None
                return False
        self._fork_state_cache = None              # the tip this verdict described no longer exists
        self.logger.warning(f"Adopted the measured majority branch: rolled to {anc}, applied "
                            f"{len(staged)} block(s) from {src}, tip now "
                            f"{self.memserver.latest_block['block_number']}")
        return True

    def _remeasure_on_competing_tip(self) -> bool:
        """EVENT-DRIVEN VERDICT REFRESH, at most once per local tip. True when the cached verdict was dropped.

        THE MINUTE ON THE SIDE BRANCH (2026-09-15, 76 episodes in one day on the relay). A same-height split is an
        exact weight tie and only the measured majority verdict (_fork_state) breaks it — but that verdict is
        cached for FORK_STATE_TTL_S, so a split that lands right after a measurement is invisible until the next
        one, and every second of that is a solo block this node builds on its own branch and must later roll
        back: measured 18:03:24 split -> 18:04:30 verdict -> 18:04:58 adopted, ten majority blocks re-applied.
        Keying the cache on the tip was tried and made the verdict flap (see _fork_state), so this is not that:
        it fires only on EVIDENCE of a split. When a heavier tip is advertised, ONE memoized probe asks the peer
        advertising it for its hash at OUR height. Different hash -> a competing block exists -> the verdict is
        stale in the direction that matters, drop it and re-measure now. Same hash -> the advertised tip descends
        from ours, plain lag, nothing to do. Once per local tip hash, so a forward sync never re-probes per block,
        and a verdict that already says minority is left alone (it is what the reorg leg is acting on)."""
        try:
            lb = self.memserver.latest_block
            our_h, our_hash = int(lb["block_number"]), lb.get("block_hash")
            if getattr(self, "_competing_checked_at", None) == our_hash:
                return False
            self._competing_checked_at = our_hash
            cached = getattr(self, "_fork_state_cache", None)
            if cached and cached[1].get("state") in (fork_resolution.REORG, fork_resolution.DEAD_FORK):
                return False
            hh = self.consensus.heaviest_block_hash
            pool = self.consensus.status_pool or {}
            _me = own_ips() | {self.memserver.ip, get_config().get("ip")} - {None}
            peer = next((ip for ip, st in pool.items()
                         if isinstance(st, dict) and st.get("latest_block_hash") == hh and ip not in _me), None)
            if not peer:
                return False
            theirs = self._memo_probe(peer, our_h, our_h)
            theirs_hash = theirs[0] if isinstance(theirs, (tuple, list)) else theirs
            if not theirs_hash or theirs_hash == our_hash:
                return False
            self._fork_state_cache = None
            self.logger.warning(f"Competing block at our height {our_h} on {peer} "
                                f"({str(theirs_hash)[:12]} vs ours {str(our_hash)[:12]}) — re-measuring the fork state now")
            return True
        except Exception as e:
            self.logger.debug(f"competing-tip check skipped: {e}")
            return False

    def emergency_mode(self):
        """BEHIND-mode loop (entered when fork-choice says a strictly-better tip exists, or under
        operator force_sync_ip): pick a donor advertising the heaviest tip, then either FAST-FORWARD
        (donor knows our tip -> fetch the gap and produce_block each block) or REORG (donor doesn't
        -> roll back one block and retry, REINSERTING the reverted txs into the mempool — revert
        symmetry: a reorg must re-mine user transactions, never drop them). Being-behind is
        RE-EVALUATED every pass, because check_mode only runs BETWEEN emergency entries — a heavier
        tip that vanishes or gets rejected mid-loop must exit here, not spin forever. Every failure
        path calls _reject_heaviest_tip() (Sybil-stall/weight-DoS guard: a bogus advertised weight
        must not re-enter us indefinitely). Rollback depth is rate-limited per burst (max_rollbacks)
        and hard-capped by the finality floor (FinalityViolation -> refuse, resync forward only).
        A still-at-genesis node that no donor can full-serve retries snapshot bootstrap from here."""
        # THROTTLE the entry/loop logs + the telemetry: emergency_mode() is RE-ENTERED every ~1s while
        # behind, so logging "Entering/Looping emergency mode" per entry spammed the journal once/second
        # and made a genuine event impossible to spot. Emit (and count) at most once per _EMERGENCY_LOG_EVERY
        # seconds — a continuous episode leaves a periodic heartbeat, distinct episodes each get their own.
        now = time.time()
        # An EPISODE is a run of entries not separated by more than _EMERGENCY_LOG_EVERY of calm. Count and
        # log once per episode: counting every re-entry would score one continuous hour as ~3600 "entries",
        # while counting only throttled heartbeats would score three distinct 5s-apart episodes as one.
        _prev = getattr(self, "_last_emergency_log", 0.0)
        self._last_emergency_log = now
        if (now - _prev) >= _EMERGENCY_LOG_EVERY:
            # NOT a warning, and NOT "rolling back": entering this loop only means a better tip was
            # advertised that we do not hold. The overwhelmingly common outcome is that the block arrives
            # a pass later and we leave without touching a thing — measured today: 75 entries, 0
            # rollbacks, 0 state-root rejects. Claiming "rolling back / resyncing" on every entry made a
            # healthy node look like it was in a rollback storm and buried the days when it really was
            # (2026-07-26: 3113 rollbacks, 29 root rejects). Actual rollbacks log at WARNING where they
            # happen; this is the evaluation, so it is INFO and says only what it knows.
            self.logger.info("Behind an advertised tip we do not hold — evaluating sync/reorg")
            try:
                from ops import rollback_stats
                rollback_stats.record_emergency()
            except Exception:
                faults.note()
                pass
        self.memserver.rollbacks = 0            # fresh burst: per-burst rollback rate limit (see docstring)
        if self.snapshot_bootstrap():
            self.logger.warning("State bootstrapped from snapshot; continuing with tail sync")
        try:
            while self.memserver.emergency_mode and not self.memserver.terminate:
                self.progress()          # one emergency pass is a whole catch-up; each round is the step that must not hang
                # RE-EVALUATE being-behind every pass (the consensus thread refreshes tips concurrently;
                # check_mode only runs BETWEEN emergency entries). Without this, a heavier-advertised tip
                # that vanishes or gets rejected mid-loop (Sybil disconnects, tip excluded) left the node
                # spinning in "Could not find a syncable peer" FOREVER — emergency_mode is only ever
                # cleared by check_mode, which this loop never reaches. force_sync is operator-driven
                # and exempt (it syncs regardless of the weight comparison).
                if not self.minority_block_consensus() and not self.memserver.force_sync_ip:
                    self.logger.info("No heavier valid tip remains; leaving emergency mode")
                    break
                # VERDICT FIRST, DONOR SECOND. When the measured verdict is REORG with a known ancestor,
                # roll toward the ancestor WITHOUT consulting any donor. Observed live (2026-08-17 23:06,
                # a real two-sided split at 62655): donor selection keys off the heaviest ADVERTISED tip,
                # which flip-flops between the split's sides as both advance — a same-fork donor "knows"
                # our tip, fast-forward re-inflates the very fork we just rolled back, and each pass burns
                # a 5 s knows_block round-trip, throttling recovery to ~1 rollback a minute on a 12-block
                # fork. The verdict already IS the decision; the donor only matters once we are at the
                # ancestor and need the majority chain fetched.
                verdict = self._fork_verdict()
                vstate = verdict.get("state")
                _anc = verdict.get("ancestor")
                self._rec("verdict", state=str(vstate), ancestor=_anc)
                if (vstate == fork_resolution.REORG and _anc is not None
                        and int(self.memserver.latest_block["block_number"]) > int(_anc)):
                    # POSSESSION BEFORE ROLLBACK: fetch + pre-verify the competing branch, and only then
                    # revert anything (see _adopt_branch — the free-rollback vector dies here: an
                    # advertisement that cannot be substantiated with a held, hash-consistent, heavier
                    # branch costs us NOTHING but the fetch, and the tip gets benched).
                    adopted = self._adopt_branch(_anc)
                    self._rec("adopt_reorg_result", result=repr(adopted), ancestor=_anc)
                    if adopted is None:
                        # rollback refused mid-adoption (budget/floor): the fork is deeper than the leg
                        # can serve — escalate exactly as the old give-up path did.
                        if self._maybe_reanchor():
                            self.logger.warning("Re-anchored from seed snapshot; continuing with tail sync")
                            continue
                        break
                    if adopted:
                        continue
                    time.sleep(1)
                    continue
                if vstate == fork_resolution.DEAD_FORK:
                    if self._maybe_reanchor() or self._maybe_escape_dead_fork():
                        self.logger.warning("Re-anchored from seed snapshot; continuing with tail sync")
                        continue
                    time.sleep(1)
                    continue
                if vstate == fork_resolution.UNKNOWN:
                    # NO PROBE MAJORITY (multi-way scatter): the pairwise weight escape — see
                    # _adopt_heaviest_pairwise. Without this, UNKNOWN + no donor froze the node for as
                    # long as the scatter lasted (35 min observed), while it benched the very tips it
                    # needed. Possession + full validation keep the safety story identical.
                    adopted = self._adopt_heaviest_pairwise()
                    self._rec("adopt_pairwise_result", result=repr(adopted))
                    if adopted is None:
                        if self._maybe_reanchor():
                            self.logger.warning("Re-anchored from seed snapshot; continuing with tail sync")
                            continue
                        break
                    if adopted:
                        continue
                peer = self.get_peer_to_sync_from(source_pool=self.consensus.block_hash_pool)
                if not peer:
                    now = get_timestamp_seconds()
                    if now - self._last_no_syncable_log >= NO_SYNCABLE_LOG_INTERVAL:
                        self._last_no_syncable_log = now
                        self.logger.info("Could not find a syncable peer")
                    # A fresh node whose root (genesis) no peer can serve — because every donor is a
                    # rolling/pruned node — can never full-sync forward. Retry snapshot bootstrap until a
                    # donor advertises a finalized checkpoint, then tail-sync from there.
                    if self.memserver.latest_block["block_number"] == 0 and self.snapshot_bootstrap():
                        self.logger.warning("State bootstrapped from snapshot; continuing with tail sync")
                    # ESTABLISHED node, no donor can serve our root: we are on a minority fork whose root no
                    # honest canonical peer holds. If a strictly-heavier chain exists, re-anchor onto it (the
                    # only exit — normal fast-forward/reorg both require a donor that knows our root).
                    elif self._maybe_reanchor() or self._maybe_escape_dead_fork():
                        self.logger.warning("Re-anchored from seed snapshot; continuing with tail sync")
                    elif vstate == fork_resolution.UNKNOWN:
                        # NO evidence + no donor: benching the heaviest tip here starves the recovery of
                        # the very branch it needs (observed: one honest leader tip excluded per pass for
                        # 35 minutes). The pairwise escape above is the exit; just wait.
                        time.sleep(1)
                    else:
                        # STRIKE THE HEAVIEST TIP even though we never got as far as fetching from it.
                        # Donor selection only considers peers advertising the HEAVIEST tip, so a lone
                        # forker with an inflated weight owns the donor pool: it cannot serve us, no fetch
                        # is ever attempted, no failure is ever recorded, and the tip therefore stays
                        # heaviest forever while the healthy peers — perfectly good donors for the chain we
                        # are actually on — are never even considered. Observed live: our tip 17000 was on
                        # the majority's canonical chain and they were 76 blocks ahead, yet the node sat
                        # still because the only "qualified" donor was the 3500-block-stale fork. Failing
                        # to find any donor for a tip IS a failure to obtain it, and must count as one.
                        self._reject_heaviest_tip()
                    time.sleep(1)
                else:
                    block_hash = self.memserver.latest_block["block_hash"]
                    known_block = asyncio.run(knows_block(
                        target_peer=peer,
                        port=self.memserver.port,
                        hash=block_hash,
                        number=self.memserver.latest_block["block_number"],
                        logger=self.logger))

                    if known_block:
                        self._donor_unanswered = 0
                        self.logger.info(f"{peer} knows block {block_hash}")
                        ended = self._fast_forward_from(peer=peer, from_hash=block_hash)
                        ended = ended or self.memserver.latest_block["block_hash"] != block_hash
                        # blocks may have been adopted either way — the cached verdict describes a tip
                        # that no longer exists; a stale REORG must never drive a rollback of the chain
                        # we just fetched.
                        self._fork_state_cache = None
                        # INVARIANT: a pass that moved our tip LEAVES this loop. Staying until we hold the exact
                        # heaviest advertised tip never ends on a chain that keeps producing: 7 h 20 m measured
                        # (2026-08-20), applying blocks the whole time with no duty votes and no production.
                        # check_mode takes the rest of the tail (_extend_our_tip) and normal_mode runs in between.
                        if ended:
                            break
                    elif known_block is None:
                        # THE DONOR COULD NOT ANSWER — timeout, momentarily behind us (404), malformed.
                        # This used to be indistinguishable from "our tip is not on its chain" and went
                        # straight to the ROLLBACK leg, converting every donor blip into a reverted real
                        # block (2026-08-17: 2,609 rollbacks, 20 exhausted 40-block bursts, on a healthy
                        # chain). A peer that cannot attest either way is evidence of NOTHING; retry, and
                        # only after several consecutive non-answers strike the tip so a permanently mute
                        # donor pool cannot pin us here.
                        self._donor_unanswered = getattr(self, "_donor_unanswered", 0) + 1
                        if self._donor_unanswered >= 3:
                            self._donor_unanswered = 0
                            self.logger.info(f"Donors cannot attest our tip either way ({peer} et al.) — "
                                             f"striking the advertised tip, not our chain")
                            self._reject_heaviest_tip()
                        time.sleep(1)
                    else:
                        # POSITIVE mismatch on one donor's word, with a non-REORG verdict. Two honest
                        # explanations, and striking was wrong for both (observed live on .28, 2026-08-18:
                        # striking the LEADER tips emptied the peer-ahead production gate, the node won the
                        # next slot, re-mined a one-block fork from its divergent mempool, and looped —
                        # rolling to the ancestor and re-forking every few slots, forever):
                        #   * a stale BEHIND verdict + blocks we SELF-MINED above its ancestor since it was
                        #     cached — our tip is a fresh fork block; adopt the majority branch from the
                        #     ancestor exactly like a REORG (possession + full validation as always);
                        #   * genuinely BEHIND with this one donor lagging/forked — rotate donors, and
                        #     leave the heavier tips alone so the caught-up gate keeps us from minting.
                        self._donor_unanswered = 0
                        _anc2 = verdict.get("ancestor")
                        if (vstate == fork_resolution.BEHIND and _anc2 is not None
                                and int(self.memserver.latest_block["block_number"]) > int(_anc2)):
                            adopted = self._adopt_branch(_anc2)
                            self._rec("adopt_selffork_result", result=repr(adopted), ancestor=_anc2)
                            if adopted is None:
                                if self._maybe_reanchor():
                                    self.logger.warning("Re-anchored from seed snapshot; continuing with tail sync")
                                    continue
                                break
                            if adopted:
                                continue
                            time.sleep(1)
                        elif vstate == fork_resolution.BEHIND:
                            # ONE donor refusing our tip while BEHIND is a lagging/forked donor — rotate.
                            # But REPEATED positive refusals from DISTINCT donors contradict the verdict:
                            # a stake-weighted majority_hash can be won at our own tip height by our own
                            # partisans in a same-height split (4v5, h67961, 2026-08-18 — the seat-heavy
                            # side outvoted the headcount side, classified BEHIND with ancestor == tip,
                            # and parked forever while the other branch ran away: the "heavier branch"
                            # never EXTENDS a tip it does not contain, so forward sync can never link).
                            # Measurement beats the verdict: resolve pairwise against the heaviest
                            # advertiser exactly like the no-majority escape.
                            _why = self._behind_contradicted_by(peer)
                            if _why:
                                self.logger.warning(f"BEHIND verdict contradicted by {_why} "
                                                    "positively refusing our tip — resolving pairwise "
                                                    "against the heaviest advertiser")
                                self._rec("behind_contradicted", why=_why)
                                adopted = self._adopt_heaviest_pairwise()
                                self._fork_state_cache = None
                                if adopted is None:
                                    if self._maybe_reanchor():
                                        self.logger.warning("Re-anchored from seed snapshot; continuing "
                                                            "with tail sync")
                                        continue
                                    break
                                if adopted:
                                    continue
                                # NOTHING USABLE BEHIND THAT TIP: bench it, or its advertiser stays the heaviest for ever and
                                # nobody else is ever asked (review 2026-12-24). A bench is seconds, doubling, and reject_tip
                                # never strikes a seed or the holders of a majority tip, so a real chain comes back by itself.
                                if self.consensus.heaviest_block_hash not in self.consensus.rejected_tips:
                                    self._last_sync_donor_ip = peer
                                    self._reject_heaviest_tip()
                            self.logger.info(f"Tip mismatch from {peer} while BEHIND — rotating donors, "
                                             f"leaving the heavier tips unbenched")
                            time.sleep(1)
                        else:
                            self.logger.info(f"Tip mismatch from {peer} but measured fork state disagrees — "
                                             f"not rolling back; striking the tip instead")
                            self._reject_heaviest_tip()
                            time.sleep(1)

        except Exception as e:
            self.logger.info(f"Error: {e}")
            self._rec("emergency_exception", error=str(e)[:160])
            raise

    def _behind_contradicted_by(self, peer):
        """Note that `peer` refused our tip while the verdict is BEHIND; return the evidence once it contradicts the verdict.

        Three DISTINCT donors, or ONE donor five times: a thin pool never yields three (2026-08-23: a lone heaviest
        advertiser refused 651 times while the node sat parked). INVARIANT: the count belongs to OUR tip and starts over only
        when that moves. It used to belong to the advertised tip, so a donor that named a new one every pass never reached
        five, and the node waited on it for ever (review 2026-12-24)."""
        ours = self.memserver.latest_block["block_hash"]
        at, refusals = getattr(self, "_behind_refusals", (None, {}))
        if at != ours:
            refusals = {}
        refusals[peer] = refusals.get(peer, 0) + 1
        self._behind_refusals = (ours, refusals)
        if len(refusals) < 3 and refusals[peer] < 5:
            return None
        self._behind_refusals = (None, {})
        return (f"{len(refusals)} distinct donors" if len(refusals) >= 3
                else f"donor {peer} refusing our tip x{refusals[peer]}")

    def _extend_our_tip(self) -> bool:
        """PLAIN FORWARD SYNC, tried before anything treats a better tip as a fork. True when our tip advanced.

        Being a block behind is not a fork, and it needs no verdict: a peer on the better tip either serves blocks
        whose first parent IS our tip, or it does not. Only the second case is worth probing. Until 2026-12-22 every
        missed block went through emergency mode instead: 1,390 episodes in one day on the relay against 15 real
        splits, each waiting out the grace window twice and probing for a common ancestor before fetching one block.

        Costs one request per (our tip, their tip) pair. A donor that serves nothing is NOT struck here: "it does not
        extend our tip" is what a split looks like from this side, and the split legs that run next need that tip."""
        ours = self.memserver.latest_block
        want = self.consensus.heaviest_block_hash
        key = (ours["block_hash"], want)
        # genesis belongs to emergency_mode (snapshot bootstrap first); a forced donor is the operator's choice
        if (not want or self.memserver.force_sync_ip or int(ours["block_number"]) == 0
                or getattr(self, "_extend_tried", None) == key
                or int(self.consensus.heaviest_block_weight or 0) <= int(ours.get("cumulative_weight", 0))):
            return False
        self._extend_tried = key
        pool = self.consensus.block_hash_pool.copy()
        pool.pop(self.memserver.ip, None)
        donor = next((ip for ip in shuffle_dict(pool) if self._donor_gate_passes(ip, want, pool)), None)
        if donor is None:
            return False
        blocks = self._fetch_sync_batch(peer=donor, from_hash=ours["block_hash"])
        if not blocks or blocks[0].get("parent_hash") != ours["block_hash"]:
            return False
        self._last_sync_donor_ip = donor               # a block that fails to verify is attributed to THIS peer
        self._fast_forward_from(peer=donor, from_hash=ours["block_hash"], first_batch=blocks)
        if self.memserver.latest_block["block_hash"] == ours["block_hash"]:
            return False
        self._fork_state_cache = None                  # it described a tip that is no longer ours
        self._minority_since = None
        self._rec("extended", h=int(self.memserver.latest_block["block_number"]))
        return True

    def _fast_forward_from(self, peer, from_hash, first_batch=None) -> bool:
        """FAST-FORWARD leg of emergency sync: the donor knows our tip, so pull the gap from it in
        pipelined batches — the NEXT batch (keyed off the current batch's tail hash) downloads in a
        background thread while the CPU verifies the current one. Sync is verify-bound, so the
        download rides for free. Returns True when the emergency pass should END (the tip was
        rejected: a block failed verification, the donor served nothing, or the fetch errored) and
        False when this donor's chain was consumed cleanly — the outer loop then re-evaluates
        being-behind and re-picks a donor."""
        try:
            new_blocks = first_batch or self._fetch_sync_batch(peer=peer, from_hash=from_hash)
            if not new_blocks:
                # peer advertised heavier + claims to know our tip, then serves NOTHING —
                # a lying/broken peer. Reject the tip or we loop on it forever. If a strictly-heavier
                # chain exists this can also mean OUR tip is a dead end no donor extends (a fork all
                # honest peers abandoned) — try the re-anchor jump (cooldown-limited internally)
                # instead of only excluding tips one by one until the pool runs dry.
                self.logger.info(f"No newer blocks found from {peer}")
                self._reject_heaviest_tip()
                if self._maybe_reanchor():
                    self.logger.warning("Re-anchored from seed snapshot; continuing with tail sync")
                    return False
                return True

            while new_blocks and not self.memserver.terminate:
                prefetch = {}
                prefetch_thread = threading.Thread(
                    target=lambda tail=new_blocks[-1]["block_hash"]: prefetch.update(
                        batch=self._fetch_sync_batch(peer=peer, from_hash=tail)),
                    daemon=True)
                prefetch_thread.start()

                rejected = False
                for block in new_blocks:
                    if self.memserver.terminate:
                        break
                    if not self.produce_block(block=block, remote=True, remote_peer=peer):
                        # OUR STATE, NOT THEIR BLOCK (2026-09-13). Sort the two refusals before blaming
                        # anyone: "our state diverged from the producer" means we agree on every block
                        # HASH and disagree about the state those blocks commit to — which no donor
                        # caused and no donor can fix. Striking peers for it is self-harm: the node works
                        # through every honest peer in turn, benches them all, and never escalates,
                        # because a BEHIND verdict never reaches the one handler that understands this
                        # error (_adopt_branch, on the REORG leg). That is a permanent wedge reachable
                        # from a completely healthy fleet — measured here for 11 hours at block 69285,
                        # 5,100 blocks behind, oscillating build-refuse-rollback while this node is
                        # get.nadochain.com, the wallet's default relay.
                        if not self.memserver.terminate and self._state_diverged_reject():
                            # BENCH THE TIP *AND* HEAL. The refusal cannot tell "my state is wrong" from
                            # "their state is wrong" — it is the same sentence either way. Routing it away
                            # from the bench, as the first version of this did, removed the only escape the
                            # honest side had: a majority holding the CORRECT state stopped producing,
                            # because a forked minority kept advertising a heavier tip that majority could
                            # never adopt. Measured live 2026-09-13: nine nodes frozen at 77902 while two
                            # nodes with GAPS in their own block store raced to 77970 on a state root
                            # derived from blocks they do not have.
                            #
                            # Benching is bounded and auto-clearing, so it is correct in both directions.
                            # If OUR state is wrong, the heal or the re-anchor repairs it and the bench
                            # expires on its own. If THEIRS is, we resume producing and weight settles it.
                            # A chain we cannot apply must never hold our own production hostage.
                            self._reject_heaviest_tip()
                            if self._heal_state_divergence():
                                return True          # pass ends; the next one re-applies cleanly
                            # THE CHEAP REPAIR IS SPENT — escalate, never freeze. Returning here regardless
                            # made the exhausted case its own wedge: the donor is never struck (correctly)
                            # and nothing else runs either, so the node sits still forever. A corruption
                            # deeper than the heal window wants the state REPLACED, which is what
                            # force_reanchor does: non-destructive (our blocks are orphaned, not deleted)
                            # and it selects by strictly-heaviest weight, so only the wrong side can act.
                            if self._reanchor_after_failed_heal():
                                return True
                        # INVALID/FORGED sync block (verify failed): the advertised heavier tip is
                        # not backed by a valid chain — exclude it, or this loop re-enters forever
                        # on the same bad advertisement (Sybil-stall). Auto-cleared, so a transient
                        # failure on a REAL heavier chain is retried in ~30s. (produce_block also
                        # returns False when interrupted by shutdown — don't reject the tip then.)
                        if not self.memserver.terminate:
                            self._reject_heaviest_tip()
                        rejected = True
                        break

                prefetch_thread.join()
                if rejected:
                    return True
                # A batch from this donor VERIFIED AND APPLIED — the only honest healing signal there
                # is. A peer struck while briefly down (update-wave restart) is rehabilitated on first
                # service instead of sitting out an escalated bench; for a lone seed bridge that bench
                # meant coasting adrift on our own fork for its whole lifetime (observed live: 70+
                # blocks within the hour of shipping the 2h bench).
                self.consensus.peer_fetch_succeeded(peer)
                new_blocks = prefetch.get("batch")
            return False

        except Exception as e:
            self.logger.error(f"Failed to get blocks after {from_hash} from {peer}: {e}")
            self._reject_heaviest_tip()
            return True

    def _note_adopt_validation_failure(self, block_hash) -> bool:
        """Count a failed application of THE SAME block at the CURRENT tip; True when the count reaches
        ADOPT_FAIL_ESCALATE_AFTER and adoption should escalate instead of retrying.

        Keyed on (tip, block): a node that moves starts over — a fresh tip is a fresh question — and a
        DIFFERENT block failing is a moving branch, not our state refusing. Only the identical block, at
        the identical tip, refused again and again, says the state doing the refusing is ours. Not keyed
        on the donor, so a bad one that is benched and replaced still counts toward the same answer."""
        key = (int(self.memserver.latest_block["block_number"]), str(block_hash or ""))
        prev = getattr(self, "_adopt_fail", None)                    # ((tip, hash), count)
        count = (prev[1] + 1) if (prev and prev[0] == key) else 1
        self._adopt_fail = (key, count)
        if count >= ADOPT_FAIL_ESCALATE_AFTER:
            self._adopt_fail = None                                  # the ladder gets a clean slate
            return True
        return False

    def _fresh_ancestor_for_adoption(self, anc):
        """The ancestor to roll to, re-measured if the verdict that produced `anc` is about another tip.

        A VERDICT IS ABOUT A TIP (2026-09-13). _fork_state caches by time — it must, or it flaps — so a node
        that kept syncing after the measurement can arrive here holding an ancestor that no longer
        describes it: 185.238.249.208 was identical to the fleet through 78077 and rolled back to a cached
        77979 — 99 shared, correct blocks reverted — then could not re-apply what it had just thrown away.
        Rolling back is the one act that must never run on a stale answer, so this is where freshness is
        checked. Returns the ancestor to use, or None when a fresh measurement no longer says REORG."""
        tip = int(self.memserver.latest_block["block_number"])
        cached = getattr(self, "_fork_state_cache", None)
        v = cached[1] if (cached and isinstance(cached[1], dict)) else None
        if v is not None and v.get("tip") == tip:
            return anc
        self._fork_state_cache = None
        self.logger.info(f"Branch adoption: the verdict was measured at tip {v.get('tip') if v else None}, "
                         f"we are at {tip} — re-measuring before any rollback")
        fresh = self._fork_verdict()
        if fresh.get("state") != fork_resolution.REORG or fresh.get("ancestor") is None:
            self._rec_fail("verdict changed on re-measure — not rolling back",
                           state=fresh.get("state"), tip=tip)
            return None
        return int(fresh["ancestor"])

    def _rollback_one_for_reorg(self, ancestor=None, budget=None) -> bool:
        """REORG leg of emergency sync: the MEASURED verdict says our chain diverged (see emergency_mode
        — one donor's word no longer reaches here) — revert ONE block (reinserting its txs into the
        mempool; revert symmetry: a reorg must re-mine user transactions, never drop them) and let the
        next pass retry the donor one block deeper. Returns True when the emergency pass should END: the
        per-burst rollback budget is exhausted, no local parent remains (snapshot-bootstrapped node), the
        finality floor refused the reorg — each rejects the tip so we don't spin on it — or the tip has
        reached the verdict's common ANCESTOR and the donor still disagrees, which means the verdict is
        stale or the donor is lying, and rolling PAST the proven ancestor is pure loss either way (the old
        leg probed blindly one block at a time and could burn the whole 40-block budget on a bad donor)."""
        if ancestor is not None and int(self.memserver.latest_block["block_number"]) <= int(ancestor):
            self.logger.warning(f"Reorg leg reached the measured common ancestor {ancestor} and the donor "
                                f"still disagrees — refusing to roll deeper; striking the tip")
            self.memserver.rollbacks = 0
            self._reject_heaviest_tip()
            return True
        # `budget` widens the per-burst cap for a MEASURED, POSSESSION-BACKED reorg: the span to the
        # ancestor is known, the competing branch is fully staged, hash-linked and strictly heavier, so
        # the blind-rollback risk max_rollbacks guards against does not exist — while a split runs,
        # finality freezes and both sides legally outgrow any fixed cap (observed 2026-08-23: span 84 vs
        # cap 40 — the reorg could NEVER complete and the node parked mid-branch). The finality floor
        # (FinalityViolation below) and the hard backstop cap in the caller still bound the depth.
        _cap = int(budget) if budget else self.memserver.max_rollbacks
        if self.memserver.rollbacks >= _cap:
            self.logger.error(
                f"Rollbacks exhausted ({self.memserver.rollbacks}/{_cap})")
            self.memserver.rollbacks = 0
            self._reject_heaviest_tip()
            return True

        # capture the tip's txs BEFORE reverting so a reorg re-mines them instead of dropping them.
        reverted_txs = self.memserver.latest_block.get("block_transactions", []) or []
        try:
            # depth = this block's 1-based position in the current burst (rollbacks done so far + 1),
            # so the reorg telemetry records the deepest single reorg run of the day, not just totals.
            self.memserver.latest_block = rollback_one_block(logger=self.logger,
                                                             block=self.memserver.latest_block,
                                                             depth=self.memserver.rollbacks + 1)
        except MissingParentError as e:
            # we have run out of local history to roll back through (e.g. a snapshot-bootstrapped
            # node). Abort the cascade and let the next emergency cycle resync (snapshot/full)
            # instead of spinning.
            self.logger.error(f"Rollback aborted, resync required: {e}")
            self.memserver.rollbacks = 0
            self._reject_heaviest_tip()
            return True
        except FinalityViolation as e:
            # the reorg would cross the finalized-height floor (a deep / long-range rollback).
            # REFUSE it — the finalized prefix is immutable — and resync forward only. This is
            # the hard 51%/rollback cap (#17).
            self.logger.error(f"Rollback refused (finality): {e}")
            self.memserver.rollbacks = 0
            # DO NOT BENCH THE TIP HERE. _reject_heaviest_tip() is the Sybil-stall / weight-DoS guard: it
            # exists for a peer that ADVERTISES a heavier chain it cannot actually serve. A FinalityViolation
            # is the opposite situation — the chain is real and genuinely heavier, and the failure is OURS
            # (we may not legally roll back across our own finalized prefix). Benching it conflates the two
            # and is actively harmful: rejected_tips feeds fork-choice, so the heavier chain goes INVISIBLE,
            # _fork_state() degrades from DEAD_FORK to UNKNOWN ("ancestor=None"), and every recovery route
            # keyed on knowing a heavier chain exists — including the floor-crossing re-anchor above — is
            # disarmed. The node then blinds itself to the exact chain it needs.
            #
            # Observed live 2026-08-04: after the 2-2 split at h20352 the finality refusal repeated until
            # "Excluding unreachable heavier-advertised tip e43691b2b7a1 (weight-DoS guard, failure #4)",
            # after which fork state read `unknown (ancestor=None, probes=159)` and the node sat wedged with
            # every remedy silently unreachable. This is the "a wrong bench makes the true chain invisible"
            # failure the snapshot_bootstrap docstring warns about, reached from the other direction.
            #
            # Leaving it visible costs a re-entry into emergency_mode per pass, which is already rate-limited
            # and is exactly what lets the DEAD_FORK verdict form and the escalation fire.
            return True

        # REINSERT the reverted block's txs into the mempool. Blind reinsertion is safe:
        # remove_outdated_transactions (at production) drops any whose target block is now in the
        # past, validate_transaction (candidate build) drops any now-invalid, and merge_transaction
        # dedups so live copies aren't doubled.
        for _tx in reverted_txs:
            try:
                self.memserver.merge_transaction(_tx, user_origin=True)
            except Exception:
                faults.note()
                pass

        # ALWAYS count the rollback (even under force_sync_ip): the finalized floor is the hard
        # safety cap; this counter only rate-limits a single burst, so a forced sync can no longer
        # roll back unboundedly (closes the force_sync leak).
        self.memserver.rollbacks += 1
        return False

    def _benched_tip_hashes(self):
        """Tip hashes currently advertised by peers whose chain is benched (see consensus.reject_tip).
        Resolved fresh each call from the live status pool, because the whole point is that a benched
        peer's hash CHANGES every block — a cached set would go stale immediately."""
        try:
            return {h for p, h in self.consensus.block_hash_pool.copy().items()
                    if h and self.consensus.tip_source_benched(p)}
        except Exception:
            faults.note()
            return set()

    def _reject_heaviest_tip(self):
        """AUDIT FIX (weight-DoS): exclude the advertised-heaviest tip we just FAILED to obtain a valid
        heavier chain for, so a peer advertising a bogus huge cumulative_weight cannot keep looping us
        into emergency-mode/rollback. The exclusion is bounded + auto-cleared (consensus_loop), so a
        transiently-unreachable REAL heavier tip is retried later."""
        hh = self.consensus.heaviest_block_hash
        if hh and hh != self.memserver.latest_block["block_hash"]:
            # Pass the donor we actually dialled (when known) so the strike lands on the peer that failed
            # to serve, not on every honest peer advertising the same tip — see consensus_loop.reject_tip.
            n = self.consensus.reject_tip(hh, donor_ip=self._last_sync_donor_ip)
            self.logger.warning(f"Excluding unreachable heavier-advertised tip {hh[:12]} "
                                f"(weight-DoS guard, failure #{n})")
        # the donor that fed us this tip just failed — drop it from the donor cache so the next
        # get_peer_to_sync_from pass re-scans instead of re-serving it (sorted_hashes does not
        # consult rejected_tips, so the cache key alone would not miss).
        self._sync_donor = (None, None)

    def init_hashes(self):
        """Seed the shared transaction-pool hash before the first pass so the pool-minority reconcile
        (and peers polling our status) compare against a real value, never a stale/unset one."""
        self.memserver.transaction_pool_hash = (
            self.memserver.get_transaction_pool_hash()
        )
        self.memserver.upcoming_block_hash = self.memserver.get_upcoming_block_hash()

    def check_mode(self):
        """Decide the next pass's mode: emergency (sync/reorg) when the objective fork-choice says a
        strictly-better tip exists (minority_block_consensus) OR an operator forced a sync; normal
        otherwise. Also releases force_sync_ip once we agree with >80% of peers on a fresh tip —
        the forced donor has served its purpose and normal fork-choice takes back over."""
        if self.minority_block_consensus():
            # CHEAPEST EXPLANATION FIRST, and the order is the point:
            #   1. we are behind        -> fetch what extends our tip (_extend_our_tip), one request
            #   2. a one-block split    -> swap that block inline (_inline_tip_swap); the competing-tip check first,
            #      because a split is an event, not a schedule, and the cached verdict may predate it
            #   3. anything deeper      -> emergency mode, which stops production and duties while it runs
            if self._extend_our_tip():
                self.memserver.emergency_mode = False
            else:
                self._remeasure_on_competing_tip()
                self.memserver.emergency_mode = not self._inline_tip_swap()
                if self.memserver.emergency_mode:
                    self.logger.warning("We are out of consensus")
        elif self.memserver.force_sync_ip:
            self.memserver.emergency_mode = True
            self.logger.warning("Forced sync switched to emergency mode")
        else:
            self.memserver.emergency_mode = False

        # RELEASE the forced donor once it has done its job. The old condition also required a FRESH block
        # (since_last_block < block_time), which is unreachable in the very situation force-sync is used
        # for: a pinned donor keeps us in emergency mode, emergency mode does not produce, and with the
        # chain stalled no fresh block ever arrives — so the pin never lifts and our own producer stays
        # switched off. Agreement with >80% of peers is the real signal that fork-choice can take over;
        # and a pin is dropped after FORCE_SYNC_MAX_S regardless, so a recovery tool can never become a
        # permanent handbrake on production.
        if self.memserver.force_sync_ip:
            if self.consensus.block_hash_pool_percentage > 80:
                self.logger.info("Forced sync released — back in agreement with the peer majority")
                self.memserver.force_sync_ip = None
                self._force_sync_since = None
            else:
                if not getattr(self, "_force_sync_since", None):
                    self._force_sync_since = get_timestamp_seconds()
                elif get_timestamp_seconds() - self._force_sync_since > FORCE_SYNC_MAX_S:
                    self.logger.warning("Forced sync expired after %ds — releasing so this node can produce again"
                                        % FORCE_SYNC_MAX_S)
                    self.memserver.force_sync_ip = None
                    self._force_sync_since = None

    def one_pass(self) -> None:
        """Once per run_interval, re-evaluate our consensus position (check_mode) and
        dispatch to normal_mode (caught up: drain mempool + maybe mint) or emergency_mode (behind:
        sync/reorg). Exceptions are contained per pass — the core loop must outlive any single
        failure until terminate is set."""
        self.check_mode()

        if not self.memserver.emergency_mode:
            self.normal_mode()
        else:
            self.emergency_mode()

        self.consensus.refresh_hashes()

    def prepare(self) -> None:
        self.init_hashes()

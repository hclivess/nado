"""The core loop's last resorts: replacing or repairing this node's state when ordinary sync cannot.

A mixin of loops.core_loop.CoreClient, always on the core thread. In order of cost: heal a diverged state by reverting our
own tip, re-anchor on a seed's snapshot, purge a dead fork. Each one discards data, so each is gated on independent
measurements of several peers. ops/fork_resolution.py holds the verdict; doc/finality.md, doc/consensus-mechanics-lessons.md."""
import asyncio
import os
import threading
import time

from config import get_timestamp_seconds, get_config
from ops import faults, fork_resolution, kv_ops, snapshot_ops
from ops.account_ops import get_finalized_height, get_hard_finality
from ops.block_ops import get_blocks_after, save_block, set_latest_block_info, set_earliest_block_info
from ops.data_ops import get_home
from ops.peer_ops import get_remote_status, own_ips
from protocol import CHAIN_ID
from rollback import rollback_one_block, MissingParentError, FinalityViolation

# How long one direct seed-genesis probe answers for (_seeds_answering); the healthy path pays nothing.
SEED_PROBE_MEMO_S = 30

# How many of our own tip blocks _heal_state_divergence may revert at one height before handing the
# problem to the re-anchor ladder. LOCAL pacing, not consensus — it decides how long we try a cheap
# repair, never whether a block is valid. Small on purpose: one block is the overwhelmingly common case
# (the divergence entered applying our tip), and a deeper corruption wants the state replaced wholesale,
# not walked down to the finality floor one rollback at a time while calling that a repair.
STATE_HEAL_MAX_DEPTH = 3

# Minimum seconds between seed-anchored RE-ANCHOR attempts. A wedged node (stuck on a minority fork below
# its snapshot/finality floor) re-imports a seed's snapshot to recover; bound the retry so a persistently
# failing import can't hammer the seed every pass.
REANCHOR_COOLDOWN = 30

# Consecutive DEAD_FORK verdicts before the floor-crossing re-anchor is allowed. _fork_state() is cached
# for FORK_STATE_TTL_S and costs direct peer probes, so this is several independent measurements, not a
# tight spin: a transient misreading cannot reach the escalation, while a genuine wedge (which persists for
# as long as nobody intervenes) reaches it in well under a minute instead of never.
DEAD_FORK_ESCALATE_AFTER = 3


def _same_network(st, min_protocol):
    """A status only counts toward weight comparisons if the peer speaks OUR protocol. A foreign-protocol
    peer is a DIFFERENT NETWORK (no backward compat on this chain): its chain weight is meaningless here,
    yet before this gate a protocol-2 straggler's heavier dead fork could both steal a re-anchor (observed
    live 2026-07-18: donor 103.236.77.164, protocol 2, snapshot 49000) and suppress our block production.
    Peer ADMISSION already enforces this; these fork-choice inputs must enforce it identically."""
    return st.get("protocol", 0) >= min_protocol


def reanchor_candidates(peers, statuses, our_weight, floor, min_protocol=None):
    """Weight-selected RE-ANCHOR candidates, extracted for direct testing: (weight, snapshot_height,
    snapshot_hash, ip) for every SAME-PROTOCOL peer advertising a chain STRICTLY heavier than ours whose
    snapshot sits above `floor`. Normal wedge recovery passes the local finality floor; ESCALATED recovery
    (an escalated wedge recovery) passes 0 — any snapshot on the heavier chain
    qualifies, because a floor that keeps pinning us to a lighter chain is itself the fault being
    recovered from."""
    if min_protocol is None:
        from config import get_protocol
        min_protocol = get_protocol()
    cands = [(st["latest_block_weight"], st["snapshot_height"], st["snapshot_hash"], ip)
             for ip, st in zip(peers, statuses)
             if st and st.get("latest_block_weight") is not None
             and st.get("snapshot_hash") and st.get("snapshot_height") is not None
             and _same_network(st, min_protocol)
             and st["latest_block_weight"] > our_weight
             and st["snapshot_height"] > floor]
    # QUORUM, NOT THE BIGGEST INTEGER. latest_block_weight is peer-ASSERTED and unverifiable at this point,
    # so taking max() let ONE responder dictate the checkpoint we adopt wholesale — and the tail we then
    # "re-verify" is verified against the state we just imported from that peer, so balances, the bonded
    # registry and the finality floor all become attacker-defined. Require the same agreement the
    # fresh-joiner path requires: at least SNAPSHOT_MIN_PEERS distinct peers advertising the IDENTICAL
    # (height, hash). Weight only ranks candidates that already have corroboration.
    from ops.snapshot_ops import SNAPSHOT_MIN_PEERS
    try:
        from ops.peer_ops import seed_peers
        seeds = set(seed_peers() or ())
    except Exception:
        seeds = set()
    agree = {}
    for w, h, sh, ip in cands:
        agree.setdefault((h, sh), set()).add(ip)
    # A LONE corroborator is accepted only when it is an operator SEED — the same weak-subjectivity
    # exception snapshot_bootstrap already makes for a lone donor. Without it this deadlocks recovery on a
    # SMALL fleet: with N nodes each node has N-1 peers, so on a 2-node network no (height, hash) can ever
    # reach two distinct advertisers and re-anchor could never fire again — removing the wedge-recovery path
    # entirely and leaving only the drastic purge+resync escape. Requiring 2 ANONYMOUS peers is also weak on
    # its own (an attacker just runs two), so the seed anchor is what actually carries the security here.
    def _ok(key):
        ips = agree[key]
        return len(ips) >= SNAPSHOT_MIN_PEERS or bool(ips & seeds)
    return [c for c in cands if _ok((c[1], c[2]))]


def isolation_holds(agree, disagree, quorum):
    """True when this node is ALONE among everyone who answered: a real quorum disagrees and NOT ONE peer
    agrees. Deliberately counts only answers — a peer that stayed silent is not evidence of agreement, and
    treating it as such is what let one unreachable peer veto a lone forker's recovery indefinitely."""
    return (not agree) and len(disagree or ()) >= int(quorum)


def isolation_since(prev_since, alone_now, now):
    """Start/keep/clear the continuous-isolation clock. Any single probe that finds an agreeing peer RESETS
    it — the override is meant to fire only on isolation that has held unbroken, so a transient partition
    (which clears within a probe or two) can never accumulate toward it."""
    if not alone_now:
        return None
    return prev_since if prev_since is not None else now


def lighter_than_disagreeing(our_weight, disagree_peers, status_pool):
    """(we_are_strictly_lighter, heaviest_disagreeing_weight) — the dead-fork escape's SYMMETRY BREAKER.

    A purge is only safe if at most ONE side of a split can ever perform it. Quorum cannot decide that: on
    both sides of a 2-2 split a node truthfully sees a majority of its non-self peers disagreeing, so a
    quorum rule tuned to fire on one side fires on both, both wipe, and the fleet ends up on parallel chains
    (observed live 2026-07-28). Weight decides it, exactly as fork choice does everywhere else — the lighter
    side yields and the heavier side stays put.

    STRICTLY lighter, and an unknown peer weight counts as 0 (i.e. not heavier): ties and missing data must
    resolve to "nobody purges". Staying wedged is recoverable on the next probe; a mutual purge is not.
    Pure, so the symmetric case is testable without a node — see tests/test_dead_fork_tiebreak.py."""
    heaviest = 0
    for peer in (disagree_peers or []):
        status = (status_pool or {}).get(peer)
        if not isinstance(status, dict):
            continue
        try:
            heaviest = max(heaviest, int(status.get("latest_block_weight", 0) or 0))
        except (TypeError, ValueError):
            continue                                  # a peer advertising garbage weight is simply unknown
    try:
        ours = int(our_weight or 0)
    except (TypeError, ValueError):
        ours = 0
    return heaviest > ours, heaviest


class ChainRecovery:
    """See the module docstring. Uses self.memserver, self.logger and self.consensus of the CoreClient it is mixed into."""

    def _seeds_answering(self) -> bool:
        """Does at least one operator seed (seed_peers(), never ourselves) serve its genesis block right
        now? A DIRECT probe, deliberately independent of the peer loop and the status pool: on 2026-09-01
        the peer loop crashed, memserver.peers stayed empty all night, and every production gate read
        "solo node, mint normally" while the dead-fork escape (which probes the seeds directly) saw three
        reachable seeds disagreeing — the node re-forked from a REACHABLE fleet fourteen times. Memoised
        SEED_PROBE_MEMO_S so the healthy path pays nothing."""
        now = time.monotonic()
        memo = getattr(self, "_seeds_answering_memo", None)
        if memo and now - memo[0] < SEED_PROBE_MEMO_S:
            return memo[1]
        answering = False
        try:
            from ops.peer_ops import seed_peers, probe_block_hash
            # own_ips(): self-identity is a SET (dual-stack host that is also a seed) — see peer_ops.own_ips
            _me = own_ips() | {getattr(self.memserver, "ip", None), get_config().get("ip")} - {None}
            for _s in seed_peers():
                if _s and _s not in _me and probe_block_hash(_s, 0, port=self.memserver.port, timeout=3):
                    answering = True
                    break
        except Exception:
            answering = False
        self._seeds_answering_memo = (now, answering)
        return answering

    def _genesis_cold_start_blocked(self, peers) -> bool:
        """Refuse to mint THE FIRST BLOCK of a chain while we are merely early rather than actually alone.

        This closes the race that split betanet-13 (see protocol.GENESIS_QUIET_S). At a reroll every node
        purges and restarts, but not simultaneously; the first one back finds an empty peer table and, if the
        operator set min_peers = 0, happily mines a solo chain from the shared genesis. Four minutes of head
        start was enough to carry it past the finality depth, after which the split was permanent.

        Every other production gate is blind here BY CONSTRUCTION, which is why this needs its own check:
        peer_claims_heavier_tip cannot find a heavier tip when the whole fleet is at height 0, and the
        min_peers gate is exactly the one an operator turns off to allow solo production.

        The distinction that matters is between "no peers configured" (genuinely standalone — produce) and
        "peers configured, none reached yet" (early — wait). Only height 0 is gated: once a single block
        exists, fork choice and the caught-up gate govern normally and this returns False forever after.

        Bounded by GENESIS_QUIET_S so a truly isolated node is never bricked, only delayed once."""
        try:
            if int((self.memserver.latest_block or {}).get("block_number", 0) or 0) != 0:
                return False                      # the chain has started; this gate is over for good
            from protocol import GENESIS_QUIET_S, GENESIS_QUIET_MIN_PEERS
            from ops.peer_ops import seed_peers
            if len(peers) >= GENESIS_QUIET_MIN_PEERS:
                return False                      # the mesh is up — start together, which is the whole point
            # own_ips(): self-identity is a SET (dual-stack host that is also a seed) — see peer_ops.own_ips
            _me = own_ips() | {self.memserver.ip, get_config().get("ip")} - {None}
            if not [p for p in seed_peers() if p not in _me]:
                return False                      # no seeds configured: a standalone node, not an early one
            waited = get_timestamp_seconds() - self.memserver.start_time
            if waited >= GENESIS_QUIET_S and not peers and getattr(self, "_seeds_answering", lambda: False)():
                # the quiet period may expire for a node that is GENUINELY alone; a node with zero peers
                # while a seed answers its genesis is not alone, it is broken — never mint block 1 there
                if get_timestamp_seconds() - getattr(self, "_seed_block_log", 0) >= 300:
                    self._seed_block_log = get_timestamp_seconds()
                    self.logger.error(f"genesis quiet period expired after {int(waited)}s with NO peers, but an "
                                      f"operator seed answers directly — not minting block 1 (our peer path is "
                                      f"the fault, not the fleet)")
                return True
            if waited >= GENESIS_QUIET_S:
                self.logger.warning(
                    f"GENESIS QUIET PERIOD expired after {int(waited)}s with {len(peers)} peer(s) — producing "
                    f"the first block anyway. If other nodes are merely slow to restart, this is how a reroll "
                    f"splits; if we really are alone, this is correct.")
                return False                      # never brick a node that is genuinely by itself
            self.logger.info(
                f"genesis quiet period: {len(peers)}/{GENESIS_QUIET_MIN_PEERS} peers after {int(waited)}s of "
                f"{GENESIS_QUIET_S}s — not minting block 1 yet (a reroll restarts nodes minutes apart; the "
                f"node that starts alone builds the fork).")
            return True
        except Exception as e:
            # A gate that throws must not stop block production on a healthy chain.
            self.logger.warning(f"genesis cold-start check failed, allowing production: {e}")
            return False

    def snapshot_bootstrap(self, force_reanchor: bool = False, allow_below_floor: bool = False) -> bool:
        """For a fresh node (still at genesis), bulk-download verified account state from peers instead of
        replaying the entire chain. Strictly additive and fully guarded: it runs ONLY while latest_block is
        genesis and ANY failure returns False so the normal block-by-block replay proceeds — it can never
        disrupt an established node or a re-org. It is RETRIED from the emergency loop until a donor advertises
        a finalized checkpoint. Anti-Sybil: a >=2-responder super-majority must agree the (height,hash); a
        LONE donor is accepted only when it is an operator seed (weak subjectivity). Peer downloads are
        size-capped (ops/net_ops) and the manifest is self-hash-validated before allocation (fetch_snapshot).

        force_reanchor=True — WEDGE RECOVERY for an ESTABLISHED node. A node whose snapshot/finality floor
        sits on a minority fork can NEVER reach the divergence point by rollback (it is below the floor), and
        no honest canonical donor can serve its forked root — so normal fast-forward AND reorg are both dead
        ends. In that state we re-import the heaviest chain's snapshot over our forked state and tail-sync.
        The checkpoint is chosen by OBJECTIVE cumulative WEIGHT (not by identity/plurality): the snapshot of
        the peer on the strictly-heaviest chain, above our finality floor. A lighter fork majority can never
        win a weight comparison regardless of headcount, so it can no longer pin us — which is what the old
        count-based agree_snapshot allowed. Everything below the new earliest block (our dead fork's blocks)
        is simply orphaned in the block store — never referenced.

        allow_below_floor=True (reserved for operator recovery; the fork-state machine never sets it,
        consecutive failed attempts): the heavier chain's advertised snapshots all sit BELOW our finality
        floor — the exact geometry that used to wedge a node for as long as the donors' snapshot cadence
        lagged (observed live: a self-finalized minority fork pinned until a peer crossed the floor ~25 min
        later). A wedge that persists across multiple weight-selected attempts proves the floor itself is on
        a minority fork, so the floor restriction is dropped: weight is the only objective ordering left
        (under partition even FFG is subjective — the inactivity leak lets each side quorum its own branch).
        Every tail block after the import is still fully re-verified, so a fabricated weight hint cannot be
        extended into an accepted chain."""
        if self.memserver.latest_block["block_number"] != 0 and not force_reanchor:
            return False   # genesis-only for normal bootstrap; force_reanchor re-anchors an established node
        try:
            # AN ARCHIVE NODE MUST NOT SHORTCUT ITS WAY PAST THE HISTORY IT EXISTS TO KEEP.
            #
            # A fresh bootstrap backfills only REWARD_WINDOW + 2*EPOCH_LENGTH + FINALITY_DEPTH bodies behind
            # the anchor and nothing older, ever. Taking it with archive=true produces a node that keeps
            # everything from its snapshot FORWARD, holds nothing before it, and advertises node_type
            # "archive" to peers that read that as "can serve history". Convenient, and a lie — and the
            # operator has no reason to suspect it, because the node syncs fast and looks healthy.
            #
            # `archive: true` is an explicit, deliberate setting. Honour it: refuse the shortcut and say
            # what a real archive costs. This is deliberately NOT the default posture — rolling nodes take
            # the snapshot path as before, which is the whole point of having it.
            if getattr(self.memserver, "archive", False) and not force_reanchor:
                self.logger.error("=" * 78)
                self.logger.error("ARCHIVE NODE: REFUSING SNAPSHOT BOOTSTRAP.")
                self.logger.error("  A snapshot carries STATE, not history — this node would start with a")
                self.logger.error("  few hundred blocks of bodies and never obtain the chain before them,")
                self.logger.error("  while telling peers it is an archive. That is not an archive.")
                self.logger.error("  For a true archive, either:")
                self.logger.error("    * sync from genesis (leave it running; it needs a peer that still")
                self.logger.error("      serves deep bodies — rolling nodes do not), or")
                self.logger.error("    * copy an existing archive node's data directory, or")
                self.logger.error("    * set \"archive\": false to run as a rolling node instead.")
                self.logger.error("=" * 78)
                return False

            peers = list(self.memserver.peers)
            if len(peers) < 1:
                return False

            # 1) collect peers' advertised snapshots; require a super-majority (Sybil gate)
            async def _statuses(ips):
                """Poll every candidate donor's status concurrently; exceptions are returned in-line
                (return_exceptions) so one dead peer can't sink the whole quorum sample."""
                return await asyncio.gather(*[get_remote_status(ip, logger=self.logger) for ip in ips],
                                            return_exceptions=True)
            raw = asyncio.run(_statuses(peers))
            # CHAIN-ID GATE: a peer on a DIFFERENT chain must NEVER be a snapshot / re-anchor donor. A node
            # stranded on a prior generation (after a reroll) advertises a valid-looking, much-heavier
            # snapshot from its OLD chain; without this a fresh node adopts that cross-chain snapshot
            # (mislabelled as ours) and ends up with a broken store — tip set, zero block bodies. chain_id is
            # informational for block LINKAGE, but it IS the network's identity, so a donor whose chain_id
            # isn't ours is dropped BEFORE any quorum / weight selection — the same gate the sync-donor path
            # already applies ("Chain of X is not <ours>"). Observed live during the betanet-11 reroll: a
            # stranded seed on betanet-10 poisoned a fresh node's bootstrap to a phantom 6000-block tip.
            statuses = [s if (isinstance(s, dict) and s.get("chain_id") == CHAIN_ID) else None for s in raw]
            responders = [ip for ip, s in zip(peers, statuses) if s]

            from ops.peer_ops import seed_peers
            _seeds = set(seed_peers())

            if force_reanchor:
                # RE-ANCHOR: pick the checkpoint by OBJECTIVE cumulative WEIGHT, not by identity. Re-anchor
                # onto the snapshot advertised by the peer on the heaviest chain that is strictly heavier than
                # ours AND above our finality floor. This is what fixes the minority-fork wedge WITHOUT giving
                # any peer a privileged vote: a lighter fork majority can never win a weight comparison no
                # matter how many nodes it has, so plurality (the old agree_snapshot count) can no longer pin
                # us — while a genuinely heavier honest chain always does. Advertised weight is a HINT (a
                # Sybil can inflate it); the wipe is bounded by the wedged-precondition + REANCHOR_COOLDOWN,
                # and every tail block after the import is re-verified by verify_block, so a bogus checkpoint
                # cannot be extended and the real heaviest chain re-triggers.
                our_weight = self.memserver.latest_block.get("cumulative_weight", 0)
                # TWO-FLOOR: the re-anchor floor is the HARD floor, escalated or not. A snapshot below the
                # depth floor but above the quorum floor is a legal landing point — that geometry used to
                # force escalation, which then passed 0 and could cross ANY floor, which is how archives got
                # truncated and the exec layer stranded. Crossing the hard floor is never recovery: it would
                # adopt a chain conflicting with a checkpoint a >2/3 bonded quorum signed — joining an
                # equivocation. When FFG has not finalized yet, hard is 0 and this degenerates to the old
                # escalated behaviour; `allow_below_floor` survives only as the escalation LABEL.
                floor = get_hard_finality()
                cand = reanchor_candidates(peers, statuses, our_weight, floor)
                if not cand:
                    self.logger.info("Re-anchor: no peer advertises a strictly-heavier chain with a snapshot "
                                     f"above {'the HARD floor (ESCALATED)' if allow_below_floor else 'our finality floor'};"
                                     " staying put")
                    return False
                # RANK BY CORROBORATION, NOT BY THE UNVERIFIED NUMBER. latest_block_weight is peer-asserted
                # and unverifiable here, so max() let an attacker echo a seed's real (height, hash) with a
                # fabricated 10**30 weight and thereby choose BOTH when we re-anchor and whom we fetch from.
                # Prefer a seed as the source, then the most-corroborated (height, hash), then weight.
                try:
                    from ops.peer_ops import seed_peers as _sp
                    _seeds = set(_sp() or ())
                except Exception:
                    _seeds = set()
                _support = {}
                for _w, _h, _sh, _ip in cand:
                    _support.setdefault((_h, _sh), set()).add(_ip)
                _, target_height, target_hash, source = max(
                    cand, key=lambda c: (c[3] in _seeds, len(_support[(c[1], c[2])]), c[0]))
                if allow_below_floor and target_height <= self.memserver.finalized_height:
                    self.logger.warning(f"ESCALATED re-anchor: crossing the local finality floor "
                                        f"{self.memserver.finalized_height} down to snapshot height "
                                        f"{target_height} — local floors were on a minority fork")
                self.logger.warning(f"Re-anchoring to heaviest-chain peer {source} snapshot at height "
                                    f"{target_height} (weight-selected)")
            else:
                # WEAK SUBJECTIVITY / anti-Sybil. import_snapshot only proves the donor's manifest is INTERNALLY
                # consistent (per-chunk sha256 + a locally re-derived state_root == manifest) — it does NOT prove
                # the state matches the real PoW chain. So a single unauthenticated donor must not be able to
                # dictate a fresh node's initial state. Require a >=2-responder super-majority in general; permit a
                # LONE donor only when it is a baked-in operator seed (DEFAULT_SEED_PEERS) — the weak-subjectivity
                # anchor a fresh node already relies on to bootstrap at all (classic weak-subjectivity checkpoint).
                lone_donor = len(responders) < 2
                if lone_donor and not any(ip in _seeds for ip in responders):
                    self.logger.info("Single snapshot donor is not an operator seed; using full sync")
                    return False
                agreed = snapshot_ops.agree_snapshot(
                    statuses, min_peers=(1 if lone_donor else snapshot_ops.SNAPSHOT_MIN_PEERS), threshold=0.8,
                    seed_ips=peers)   # aligned with `statuses`; lets the quorum require seed corroboration
                if not agreed:
                    self.logger.info("No snapshot quorum among peers; using full sync")
                    return False

                target_hash = agreed["snapshot_hash"]
                target_height = agreed["snapshot_height"]
                self.logger.warning(
                    f"Snapshot quorum at height {target_height} ({agreed['votes']}/{agreed['responders']} peers)")

                source = next((ip for ip, st in zip(peers, statuses)
                               if st and st.get("snapshot_hash") == target_hash), None)
                if not source:
                    return False
                # for a lone donor, the fetch source itself MUST be an operator seed (not just any responder
                # that happened to echo the hash) — otherwise a non-seed peer could serve the payload.
                if lone_donor and source not in _seeds:
                    self.logger.info("Single-donor snapshot source is not an operator seed; using full sync")
                    return False

            # 2) fetch, then verify against the quorum hash and re-derive the state root locally
            manifest, chunks = asyncio.run(
                snapshot_ops.fetch_snapshot(source, self.memserver.port, logger=self.logger))
            if not manifest or manifest.get("snapshot_hash") != target_hash:
                self.logger.warning("Fetched snapshot does not match the agreed hash")
                return False

            # 3) PROBE BEFORE COMMIT: the donor must prove it can EXTEND its own snapshot before we
            # touch ANY local state — serve the anchor block AND at least one block after it. A donor
            # advertising a checkpoint it cannot extend (a dead fork's snapshot — the live wedge that
            # pinned a fresh joiner at 13000) is refused while our current identity is fully intact,
            # so a poisoned or inconsistent donor can never trade our working state for a dead end.
            anchor = asyncio.run(
                snapshot_ops.fetch_block(source, self.memserver.port, manifest["block_hash"]))
            if (not anchor or anchor.get("block_hash") != manifest["block_hash"]
                    or anchor.get("block_number") != target_height):
                self.logger.warning("Snapshot donor cannot serve its own checkpoint block; refusing pre-import")
                return False
            if not asyncio.run(get_blocks_after(target_peer=source, from_hash=anchor["block_hash"],
                                                count=1, logger=self.logger)):
                self.logger.warning("Snapshot donor cannot extend its own checkpoint (no block after the "
                                    "anchor) — dead-end snapshot refused pre-import")
                return False

            # CAPTURE OUR OWN CHAIN'S INDEX BEFORE IT IS REPLACED. import_snapshot drops block_by_num /
            # block_by_hash and repopulates them from the donor's payload, and that payload is WINDOWED
            # ([C-INDEX_RETENTION_NUM, C]) — so an archive's deep index would be gone after this line, from
            # any donor. It is also how the canonical restore below finds the fork point (where old and
            # new agree) and re-derives every deep row the import throws away. Cheap: 144 B/height.
            _old_index = dict(kv_ops.block_by_num_items())

            # 4) COMMIT: replace the carried consensus state. import_snapshot verifies every chunk
            # sha256 + the re-derived state_root BEFORE its write txn, so a failure here still leaves
            # the old identity fully intact.
            if not snapshot_ops.import_snapshot(manifest, chunks, logger=self.logger):
                return False

            # ...and retire the abandoned identity: every artifact NOT carried by the snapshot dies
            # with the chain it described (tx history, GC reverts, our own checkpoints) — EXCEPT block
            # bodies, which are reconciled against the adopted chain just below rather than wiped, because
            # most of them are the canonical chain itself. See adopt_new_identity and ops/canonical_restore.
            snapshot_ops.adopt_new_identity(logger=self.logger)

            save_block(anchor, logger=self.logger)
            set_latest_block_info(latest_block=anchor, logger=self.logger)
            self.memserver.latest_block = anchor

            # import_snapshot overwrote the persisted finality floor with the donor's, but the in-memory copy
            # was left at its genesis-time value (0). Refresh it so incorporate_block computes the next floor
            # from the real base and /status stops advertising finalized_height=0 until the first tail block.
            self.memserver.finalized_height = get_finalized_height()

            # (The old HISTORY-INDEX PURGE (2026-07-16 wedge fix) and pre-reanchor CHECKPOINT drop that
            # lived here are both subsumed by adopt_new_identity above: nothing of the abandoned chain
            # survives the identity change, so there is nothing left to purge case by case.)

            # CANONICAL-CHAIN RESTORE (ops/canonical_restore). The fork that forced this was above the
            # finality floor, so every block below the fork point is COMMON to both chains — the majority
            # chain's own history, which we were serving a minute ago. It is kept, not re-fetched: a body's
            # hash covers its bytes, so a body on the adopted chain IS vouched for by the new identity. Fork
            # bodies are unreferenced. Deep index rows the windowed import dropped are re-put. What is
            # canonical and absent is fetched from the donor: ALL of it on an archive node (an archive must
            # come out of recovery with every canonical block it went in with — and, if it was truncated
            # before, this is where it gets its history back), the rollback window on a rolling one.
            try:
                oldest = self._restore_canonical_chain(
                    _old_index, anchor, source, fresh_bootstrap=not force_reanchor)
            except Exception as e:
                # The identity has already changed above; a fault here must not leave the node without an
                # earliest pointer or wedge the recovery. Fall back to "history from the anchor" — no worse
                # than the old behaviour, and the retained bodies are still there for the periodic archive
                # refill (_maybe_refill_archive) to reconcile on its next pass.
                self.logger.error(f"Canonical restore failed ({e}); history pointer set to the anchor and the "
                                  f"archive refill will retry")
                oldest = anchor
            set_earliest_block_info(earliest_block=oldest, logger=self.logger)
            self.memserver.earliest_block = oldest

            # RE-PUBLISH the snapshot we just adopted as OUR OWN checkpoint, immediately.
            #
            # adopt_new_identity() drops every checkpoint (they described the abandoned chain), and new
            # ones are only written at CHECKPOINT_INTERVAL boundaries — so a node that re-anchors
            # advertises NO snapshot for up to a full interval. If that node is on the heaviest chain,
            # nobody can re-anchor ONTO it, and the network cannot converge on the chain fork-choice
            # actually wants: observed live with the heaviest peer sitting at snapshot_height=None while
            # every other node bounced between the lighter forks that did publish one.
            #
            # We just fetched, verified and materialised exactly this state, so we can serve it onward
            # at zero cost. Best-effort: failing to re-publish costs future donors a target, never this
            # node's own sync.
            try:
                snapshot_ops.persist_checkpoint(height=target_height, block_hash=anchor["block_hash"],
                                                protocol=self.memserver.protocol,
                                                version=self.memserver.version)
                self.logger.warning(f"Re-published the adopted snapshot as our own checkpoint at "
                                    f"{target_height} — this node can now be re-anchored to")
            except Exception as e:
                self.logger.error(f"Could not re-publish the adopted checkpoint (non-fatal): {e}")
            # (NameError regression 2026-08-18: this line referenced a variable deleted in a refactor,
            # so the except below treated every SUCCESSFUL bootstrap as failed and full-synced instead.)
            self.logger.warning(f"Snapshot bootstrap complete at height {target_height}; "
                                f"history floor {oldest}; replaying tail")
            return True

        except Exception as e:
            self.logger.error(f"Snapshot bootstrap failed, falling back to full sync: {e}")
            return False

    def _maybe_escape_dead_fork(self) -> bool:
        """LAST-RESORT AUTORECOVERY: purge + resync when the node is provably stranded on a minority fork
        AT OR BELOW its own finality floor.

        Every other recovery path assumes the finalized prefix is sound. When it is not, they all fail
        together: rollback refuses to cross the floor, re-anchor needs a snapshot ABOVE a floor that is on
        the wrong chain, and _heavier_chain_exists() — which gates re-anchor — reads the status pool and
        skips benched peers, so a collapsed peer set or a wrong bench makes the true chain invisible.
        Observed live 2026-07-20: our finalized 19988 hashed 7c7a7c08 while the network had eb9d6de8; the
        node sat wedged 40+ minutes through a restart AND a force_sync, and only scripts/purge_resync.sh
        moved it. A human had to notice. That is the gap this closes.

        ALSO CALLED FROM normal_mode (the productive-fork case): a node that forks and keeps MINING never
        stalls, is always the heaviest tip, and so never reaches the emergency loop where this used to be the
        only caller. It was invisible to every recovery route at once (.141, 2026-07-28).

        DELIBERATELY PARANOID, because the remedy destroys chain-derived data:
          * only if peers we ask DIRECTLY (seed set + known peers — not the status pool, not benching)
            report a different hash at OUR finalized height,
          * only if NOBODY agrees with us: one agreeing peer means we are merely poorly connected, and
            wiping then would be far worse than staying wedged,
          * only if those disagreeing peers are strictly HEAVIER than us. Weight is NOT used to decide that
            a fork exists — the direct probe above does that, and weight is exactly the signal that misled
            every earlier recovery ladder. It is used only to decide WHICH SIDE of an already-proven fork
            yields, because without a tie-break both sides of a symmetric split purge each other into
            parallel chains. Asked directly too (peer_tip_weight), never via the status pool.
          * only every DEAD_FORK_COOLDOWN_S, and never when the operator has opted out.
        private/ (keys, config) is never touched — purge_chain_data drops chain-derived data only."""
        from protocol import (DEAD_FORK_STALL_S, DEAD_FORK_COOLDOWN_S, DEAD_FORK_QUORUM,
                              DEAD_FORK_ALONE_S)
        try:
            if self.memserver.config.get("auto_escape_dead_fork", True) is False:
                return False
            now = get_timestamp_seconds()
            if now - getattr(self, "_last_dead_fork_check", 0) < DEAD_FORK_COOLDOWN_S:
                return False
            # NOT gated on a frozen tip any more. "Still moving" was taken to mean "healthy", but a node
            # alone on a fork MOVES FASTEST of all — it mines every slot unopposed. That reading is exactly
            # what let .141 mine 600+ blocks on a dead branch while this check declined to even ask
            # (2026-07-28). A stalled tip is one symptom of a dead fork, never its definition; the honest
            # definition is the probe below (a quorum of peers serving a different block at OUR finalized
            # height, and nobody agreeing with us), which is just as true of a node that is producing.
            # DEAD_FORK_COOLDOWN_S already bounds this to one probe per 30 min, so dropping the stall
            # precondition costs a healthy node one cheap probe round per cooldown and nothing else.
            _stalled = self.memserver.since_last_block >= DEAD_FORK_STALL_S

            from ops.peer_ops import seed_peers, stranded_below_finality, peer_tip_weight
            from ops.account_ops import get_hard_finality
            from ops.block_ops import get_block_hash_by_number
            # TWO-FLOOR: probe at the HARD floor — the deepest point this node refuses to move. The depth
            # floor is crossable now, so disagreement there is an ordinary REORG for the rollback leg, not
            # grounds for the destructive purge. hard == 0 means no immutable prefix exists yet: every
            # divergence is reachable by rollback or re-anchor, so there is nothing to escape from.
            height = get_hard_finality()
            if height <= 0:
                return False
            ours = get_block_hash_by_number(height)
            if not ours:
                return False
            # Ask the operator seed set FIRST (the weak-subjectivity anchor) plus whatever peers we know.
            # NEVER PROBE OURSELVES — _fork_state() already carves this out and it is even more critical here.
            # This node's own IP can BE a seed (208.87.242.141 is in DEFAULT_SEED_PEERS), so seeds-first puts
            # us in the probe set, we answer our own question with our own hash, that lands in `agree`, and
            # "ANY peer agreeing means our prefix is not provably abandoned" vetoes the purge FOREVER. That is
            # precisely why .141 — a seed — could not self-heal even once every other blind spot was fixed
            # (2026-07-28): it was the one node whose peer list contained itself.
            # own_ips(): self-identity is a SET (dual-stack host that is also a seed) — see peer_ops.own_ips
            _me = own_ips() | {self.memserver.ip, get_config().get("ip")} - {None}
            peers = [p for p in dict.fromkeys(list(seed_peers()) + list(self.memserver.peers))
                     if p not in _me][:12]
            stranded, detail = stranded_below_finality(ours, height, peers, quorum=DEAD_FORK_QUORUM,
                                                       port=self.memserver.port)
            # ONLY a probe that actually HEARD from peers consumes the full cooldown. An inconclusive round
            # — nobody answered, which is the normal state for the first pass after boot, before the peer
            # table is warm — must not lock this out for 30 minutes. That is exactly what happened to .141:
            # it finally received the fix, ran one check at startup with no peers yet, and would have stayed
            # forked for another half hour on a cooldown it never really used. Retry inconclusive rounds in
            # a minute; a round that got real answers keeps the full rate limit.
            _answered = bool(detail.get("agree") or detail.get("disagree"))
            self._last_dead_fork_check = now if _answered else (now - DEAD_FORK_COOLDOWN_S + 60)
            # PUBLISH THE VERDICT. A node that declines to heal itself must be able to SAY WHY from the
            # outside — /log is authenticated and journalctl needs a shell, so a remote operator was left
            # guessing which of the six preconditions vetoed (that guessing is what stretched the .141
            # incident). This is diagnostics only; nothing reads it back.
            self.memserver.dead_fork_probe = {
                "at": now, "height": height, "ours": str(ours)[:16], "stranded": bool(stranded),
                "agree": list(detail.get("agree") or []), "disagree": list(detail.get("disagree") or []),
                "unknown": list(detail.get("unknown") or []), "answered": _answered,
                "peers_asked": len(peers), "stalled": bool(_stalled),
            }
            if not stranded:
                return False
            # SECOND, INDEPENDENT CONFIRMATION before destroying chain data: the measured fork state must
            # ALSO say DEAD_FORK. Two different probes have to agree that the divergence is below the
            # finality floor, so a single bad answer can never trigger a purge.
            _fs = self._fork_state()
            try:
                self.memserver.dead_fork_probe["fork_state"] = str(_fs)
            except Exception:
                faults.note()
                pass
            if _fs != fork_resolution.DEAD_FORK:
                self.logger.warning(f"dead-fork suspected but the measured fork state says {_fs} — not purging")
                return False
            # THIRD CONFIRMATION — ONLY THE LIGHTER SIDE YIELDS. This is what made the check unsafe to run
            # continuously: in a SYMMETRIC split both sides see "a quorum disagrees and nobody agrees", so
            # BOTH purge, both resync from whoever answers first (often each other), and the fleet ends up on
            # parallel chains sharing only genesis. That is the purge storm that forced the normal_mode
            # caller to be disabled on 2026-07-28, and no amount of quorum tuning fixes it — 2 of 3 non-self
            # peers IS a majority on both sides of a 2-2 split.
            #
            # Weight breaks the symmetry the way fork choice already does everywhere else: the lighter side
            # yields, the heavier side stays put, so EXACTLY ONE side of any split purges. Equal weight, or a
            # peer whose weight we do not know, means nobody moves — the safe direction, because staying
            # wedged is recoverable by the next probe while a mutual purge is not.
            #
            # Not a trust hole: a peer that lies about its weight only induces a purge if a QUORUM of peers
            # tells the same lie AND serves a different block at our finalized height, and the resync that
            # follows validates every block it accepts — a liar with no real heavier chain cannot be synced
            # from. This reads the same advertised cumulative_weight fork choice already acts on.
            _ours_w = int((self.memserver.latest_block or {}).get("cumulative_weight", 0) or 0)
            _we_are_lighter, _their_w = lighter_than_disagreeing(
                _ours_w, detail.get("disagree"),
                {p: {"latest_block_weight": peer_tip_weight(p, port=self.memserver.port)}
                 for p in (detail.get("disagree") or [])})
            try:
                self.memserver.dead_fork_probe["our_weight"] = _ours_w
                self.memserver.dead_fork_probe["their_weight"] = _their_w
            except Exception:
                faults.note()
                pass
            # UNANIMOUS ISOLATION OVERRIDES WEIGHT. The weight tie-break exists to stop BOTH halves of an
            # even split purging each other; it is not a claim that the heavier chain is the right one. When
            # EVERY peer we know disagrees and not one agrees, there is no symmetry left to break — we are
            # simply alone, and being alone is decisive however much work our branch carries. A lone miner on
            # a fork is the FASTEST chain there is (it wins every slot unopposed), so "heavier" is exactly
            # what a stranded node looks like.
            #
            # Observed live 2026-07-28 on betanet-13: 185.100.232.5 rerolled ~4 minutes ahead of the others,
            # built its own chain from the shared genesis, and sat at tip 273 / weight 88725 against three
            # agreeing nodes at ~217 / 70525. Its probe correctly said stranded, 3 disagree, 0 agree — and the
            # weight rule I had just added vetoed the purge because the isolated node was the heavy one. The
            # three-node side is the one that can reach an attestation quorum and finalize; the lone heavy
            # branch never can.
            #
            # The storm case this still guards is a SILENT partner: 2 of 3 peers disagreeing while our own
            # partner fails to answer is not unanimity, so weight still decides there and only one side moves.
            _known_peers = [p for p in peers]
            _dis = list(detail.get("disagree") or [])
            _unanimous = bool(_known_peers) and len(_dis) >= len(_known_peers) and not detail.get("agree")
            try:
                self.memserver.dead_fork_probe["unanimous"] = _unanimous
            except Exception:
                faults.note()
                pass
            # SUSTAINED ISOLATION IS DECISIVE, even when we are heavier and one peer stayed silent.
            #
            # `_unanimous` demands that EVERY peer we asked disagrees, so a single peer that fails to answer
            # makes it permanently False — and a lone forker is always the heavy side, because it wins every
            # slot unopposed. Both escape hatches then shut at once and the node forks forever. Measured live
            # on betanet-15 (2026-08-03): node .131 sat at stranded=True, fork_state=dead_fork, agree=[],
            # disagree=2, peers_asked=3 -> unanimous False -> vetoed on weight, for hours, lead widening.
            #
            # Time breaks that deadlock without weakening the storm guard. In a symmetric split each side
            # still has partners that AGREE with it, so `agree == []` is never true there; a transient
            # partition clears within a probe or two; only a genuine strand persists. Requiring the SAME
            # isolated verdict continuously for DEAD_FORK_ALONE_S turns "I might be alone" into "I have been
            # alone for an hour", which is decisive however much work our branch carries.
            _alone_now = isolation_holds(detail.get("agree"), _dis, DEAD_FORK_QUORUM)
            self._dead_fork_alone_since = isolation_since(
                getattr(self, "_dead_fork_alone_since", None), _alone_now, now)
            _alone_for = (now - self._dead_fork_alone_since) if self._dead_fork_alone_since else 0
            try:
                self.memserver.dead_fork_probe["alone_for_s"] = int(_alone_for)
            except Exception:
                faults.note()
                pass
            _sustained = bool(self._dead_fork_alone_since) and _alone_for >= DEAD_FORK_ALONE_S

            if not _we_are_lighter and not _unanimous and not _sustained:
                self.logger.warning(
                    f"DEAD FORK confirmed at {height}, but our chain is NOT the lighter one "
                    f"(ours={_ours_w} theirs={_their_w}) and the disagreement is not unanimous "
                    f"({len(_dis)}/{len(_known_peers)} peers) — not purging. The lighter side of an even "
                    f"split is the side that yields. Alone for {int(_alone_for)}s of "
                    f"{DEAD_FORK_ALONE_S}s needed to override on isolation alone.")
                return False
            if _sustained and not _we_are_lighter and not _unanimous:
                self.logger.error(
                    f"DEAD FORK at {height}: continuously ISOLATED for {int(_alone_for)}s — "
                    f"{len(_dis)} peer(s) disagree, NONE agree, across every probe in that window. Our branch "
                    f"is heavier (ours={_ours_w} theirs={_their_w}), which is exactly what a lone forker "
                    f"looks like. A peer that never answers must not veto recovery forever. Purging.")
            if _unanimous and not _we_are_lighter:
                self.logger.error(
                    f"DEAD FORK at {height}: every one of the {len(_known_peers)} peers we know disagrees and "
                    f"none agree. Our branch is HEAVIER (ours={_ours_w} theirs={_their_w}) — which is what a "
                    f"lone forker always looks like, since it mines every slot unopposed. Purging anyway: "
                    f"weight measures work, agreement measures consensus.")
            self.logger.error("=" * 78)
            self.logger.error(f"DEAD FORK ({'tip frozen' if _stalled else 'STILL MINING — productive fork'}): "
                              f"our FINALIZED block {height} is {str(ours)[:16]}… but "
                              f"{len(detail['disagree'])} peers have a different block there and NONE agree.")
            self.logger.error("Finality refuses to roll back across it, so no local recovery can work. "
                              "Purging chain-derived data and resyncing. private/ (keys) is untouched.")
            self.logger.error("=" * 78)
            from ops.data_ops import purge_chain_data, stamp_chain_generation, purge_storm, record_purge
            _now_p = get_timestamp_seconds()
            if purge_storm(_now_p):
                # CIRCUIT BREAKER (2026-09-02): 14 correct verdicts in 12 h, each followed by a resync that
                # re-forked from block 7 because THIS node's peer loop was broken. The verdict cannot tell
                # "the chain is dead" from "I cannot sync"; the count can. Stop producing, keep serving,
                # and say so — a human or the next update fixes the sync path, a 15th purge would not.
                self.memserver.purge_breaker = True
                self.logger.error("PURGE STORM: this node already purged twice in the last 24 h — REFUSING a "
                                  "third dead-fork purge. Production is OFF until restart; the sync path, not "
                                  "the chain, is the likely fault (see private/purge_log.json).")
                self._last_dead_fork_check = _now_p
                return False
            record_purge(_now_p)
            purge_chain_data(logger=self.logger, dead_fork=True)
            stamp_chain_generation()
            self.memserver.terminate = True       # ask every loop to drain
            # ...and then ACTUALLY GO. The flag alone is not enough: the aiohttp server keeps serving on the
            # main thread, so the process stayed alive with its chain PURGED FROM DISK but still resident in
            # memory, cheerfully answering /status with a tip it could no longer serve a single block of
            # (observed live 2026-07-28 — it even ran its periodic update check eight seconds after logging
            # "bye"). That zombie is worse than either running or stopped: peers fork-choose against a chain
            # nobody can hand them, and the purge that was supposed to heal the node instead poisoned them.
            # /terminate already hard-exits for precisely this reason; match it. The delay lets these log
            # lines flush before the process disappears.
            self.logger.error("Purge complete — exiting so systemd restarts us into a clean resync.")
            threading.Timer(1.0, lambda: os._exit(0)).start()
            return True
        except Exception as e:
            self.logger.warning(f"dead-fork escape check failed: {e}")
            return False

    def _maybe_reanchor(self) -> bool:
        """WEDGE RECOVERY, driven by the MEASURED fork state (ops/fork_resolution) — not inferred.

        This replaces the old ladder (_heavier_chain_exists -> weight comparison -> escalation counter ->
        _rejoin_by_rollback -> _common_ancestor), all of which is DELETED. That ladder inferred the fork
        state from weights, donor behaviour and bench state, and on 2026-07-20 every rung mis-fired at once:
        the node was ~500 blocks BEHIND on the CORRECT chain, weights truthfully said "they are heavier",
        the inference concluded "we are forked", it rolled back into a snapshot with no history beneath it
        ("Parent None ... is not on disk"), aborted, re-anchored, and looped for 40+ minutes across a
        restart. _heavier_chain_exists() was additionally gated on consensus.status_pool minus BENCHED
        peers, so a collapsed peer set (it fell to ONE) left nothing to act on at all.

        Now there is one input — the highest height where our hash equals the majority's — and one action
        per state. Hash equality at a height is a fact; weight comparison is a heuristic that cannot tell
        "behind" from "forked", which is the exact distinction that mattered.

            BEHIND / UNKNOWN  do nothing here. Ordinary forward sync handles being short, and an
                              unestablished majority must never move a node.
            REORG             forked ABOVE the finality floor -> re-anchor by weight. The rollback this
                              implies is legal, so no floor override is needed and none is passed.
            DEAD_FORK         forked AT/BELOW the floor -> finality forbids the rollback, so no local
                              remedy exists; hand to the purge+resync escape.

        Returns True iff the chain identity changed (caller resumes on the new chain)."""
        state = self._fork_state()
        if state in (fork_resolution.BEHIND, fork_resolution.UNKNOWN, fork_resolution.SYNCED):
            # UNKNOWN MUST NOT CLEAR THE DEAD-FORK STREAK. _fork_state() returns UNKNOWN on any measurement
            # FAILURE — "we could not determine it", not "we are healthy". A wedged node flaps between
            # DEAD_FORK and UNKNOWN as probes succeed or fail, so clearing on UNKNOWN would mean the streak
            # never reaches the escalation threshold and the remedy never fires. Only a positive healthy
            # verdict clears it.
            if state != fork_resolution.UNKNOWN:
                self._dead_fork_streak = 0
            return False
        if state == fork_resolution.DEAD_FORK:
            # ESCALATE TO A FLOOR-CROSSING RE-ANCHOR BEFORE THE DESTRUCTIVE ESCAPE.
            #
            # snapshot_bootstrap already implements allow_below_floor for precisely this geometry, and its
            # docstring reserves it for "operator recovery ... consecutive failed attempts" — but NOTHING
            # ever passed True, so the escalation was dead code and the only route out of DEAD_FORK was the
            # purge escape. That escape deliberately requires that NOBODY agrees with us, to stop both
            # halves of a symmetric split from wiping each other (observed: the fleet went from one chain to
            # two sharing only genesis). Correct, and it leaves this case wedged forever:
            #
            #   observed live 2026-08-04 — a 2-2 split at h20352. Branch A (this node + 185.100.232.131)
            #   stalled at 20371 with weight 6,791,252; branch B (.141 + .210) advancing at 20447 with
            #   weight 6,817,624. Rollbacks exhausted 40/40; rollback refused because the fork ancestor
            #   (20352) sits below our own sticky finality floor (20371, persisted and monotonic, so a
            #   restart does not lower it); and the purge escape was vetoed because .131 AGREED with us —
            #   both nodes on the same dead branch, each vetoing the other's recovery indefinitely.
            #
            # WEIGHT ALREADY BREAKS THE SYMMETRY, which is what makes this safe without the "nobody agrees"
            # precondition: snapshot_bootstrap(force_reanchor=True) selects by STRICTLY-heaviest cumulative
            # weight, so only the lighter side can ever find a donor and act. A mutual wipe is impossible by
            # construction, and unlike the purge escape this is NON-DESTRUCTIVE: the heavier chain's
            # snapshot is imported over our forked state, our fork's blocks are simply orphaned in the
            # store, and every tail block after the import is fully re-verified.
            #
            # Gated on CONSECUTIVE dead-fork verdicts (what the docstring asks for) so a transient
            # misreading can never trigger it, and on the same cooldown as an ordinary re-anchor.
            self._dead_fork_streak = getattr(self, "_dead_fork_streak", 0) + 1
            if self._dead_fork_streak >= DEAD_FORK_ESCALATE_AFTER:
                _now = get_timestamp_seconds()
                if _now - self._last_reanchor_ts >= REANCHOR_COOLDOWN:
                    self._last_reanchor_ts = _now
                    self.logger.warning(
                        f"DEAD FORK persisted {self._dead_fork_streak} consecutive checks — the finality "
                        f"floor itself is on a minority fork; re-anchoring onto the strictly-heaviest "
                        f"chain BELOW the floor (non-destructive: our fork's blocks are orphaned, every "
                        f"imported tail block is re-verified)")
                    if self.snapshot_bootstrap(force_reanchor=True, allow_below_floor=True):
                        self.memserver.rollbacks = 0
                        self._fork_state_cache = None     # identity changed; the cached verdict is stale
                        self._dead_fork_streak = 0
                        return True
            return self._maybe_escape_dead_fork()
        self._dead_fork_streak = 0                        # not dead-forked: the streak must not persist
        now = get_timestamp_seconds()
        if now - self._last_reanchor_ts < REANCHOR_COOLDOWN:
            return False                                  # a failing import must not hammer peers
        self._last_reanchor_ts = now
        self.logger.warning("Forked above the finality floor — re-anchoring by weight onto the majority chain")
        if self.snapshot_bootstrap(force_reanchor=True, allow_below_floor=False):
            # Chain identity changed under us: reset the rollback burst counter so the fresh tail sync
            # starts clean. rejected_tips is deliberately NOT cleared — it is rebuilt from per-tip
            # deadlines each consensus pass, so a chain we repeatedly failed to obtain stays benched.
            self.memserver.rollbacks = 0
            self._fork_state_cache = None                 # identity changed; the cached verdict is stale
            return True
        return False

    def _tx_index_incomplete(self) -> bool:
        """True while the tx-history index is being rebuilt, or a rebuild is pending resumption.

        THE REPLAYS OF 09-12 AND 09-13 (13 txids included twice, at 69056/69057 and 78078). A node that
        has just imported a snapshot holds the STATE but an incomplete tx index — the rebuild walks
        0..tip in the background — so kv_ops.tx_get answers None for everything not yet re-walked and the
        at-most-once gate is BLIND. Meanwhile the rollback had re-inserted the reverted blocks' txs into
        the mempool. The node built them into a block, and a fleet that was mid-reindex itself accepted.
        A node that cannot answer "was this mined?" must not build a block and must not judge one."""
        t = getattr(self, "_tx_reindex_thread", None)
        if t is not None and t.is_alive():
            return True
        try:
            pending = os.path.exists(f"{get_home()}/index/tx_reindex.json")
        except Exception:
            faults.note()
            return False
        if pending:
            # A marker with no thread behind it is a rebuild the last restart KILLED mid-walk (the thread is
            # a daemon; the marker is its last checkpoint). Nothing at startup resumed it, so this predicate
            # answered "rebuilding" forever and 185.100.232.5 sat frozen at 81467 for 12 minutes after the
            # 4f5d6ab6 wave, building nothing and deferring every block. A pending rebuild is RESUMED here,
            # not merely reported: _start_tx_reindex is idempotent and picks up at the marker's "next".
            self._start_tx_reindex()
        return pending

    def _purge_index_residue(self, txids) -> list:
        """Drop tx-index rows that name a block which is NOT on our chain; return the txids dropped.

        THE .26/.28 WEDGE, MEASURED (2026-09-13). The fleet's canonical 69056 carries two transactions
        those nodes' tx index already calls mined — in a block that is not on their chain. Rows written
        while applying a branch that was later orphaned survived the branch, so every canonical block that
        legitimately includes those transactions is refused as "already-mined", forever. The reindex that
        would clear it (drop-and-rebuild from canonical bodies) is only ever started by a re-anchor.

        The primary row names its block. A row is canonical iff that height is at or below our tip and the
        body we hold at that height actually contains the txid; anything else is residue — local
        corruption, not consensus state — and removing it restores the state a correct node has. Pure
        function of our own chain, so every node with the same chain reaches the same answer."""
        from ops.block_ops import get_block_number as _gbn
        tip = int(self.memserver.latest_block["block_number"])
        dropped = []
        for txid in txids:
            row = kv_ops.tx_get(txid)
            if not row:
                continue
            try:
                h = int(row.get("block_number"))
            except (TypeError, ValueError):
                h = -1
            canonical = False
            if 0 <= h <= tip:
                blk = _gbn(h)
                canonical = bool(blk) and any(t.get("txid") == txid for t in (blk.get("block_transactions") or []))
            if canonical:
                continue
            try:
                kv_ops.tx_index_del(txid=txid, block_number=h, sender=row.get("sender"), recipient=row.get("recipient"))
                dropped.append(txid)
            except Exception as e:
                self.logger.warning(f"index residue: could not drop {str(txid)[:12]} (block {h}): {e}")
        if dropped:
            self.logger.warning(f"Dropped {len(dropped)} orphaned tx-index row(s) that named a block not on our "
                                f"chain: {[d[:12] for d in dropped[:6]]}")
        return dropped

    def _state_diverged_reject(self) -> bool:
        """Did the last refusal say OUR committed state is wrong, rather than their block?

        state_root is inside the block-hash preimage, so agreeing on a block hash IS agreeing on the state
        it commits. A node refusing block N for a state-root mismatch therefore agrees with the producer
        about every block through N-1 and disagrees about what APPLYING them produced — the h4260
        rollback-asymmetry class. No peer can serve a fix for that, so it must never read as a bad donor."""
        rej = getattr(self.memserver, "last_block_reject", None) or {}
        return "our state diverged from the producer" in str(rej.get("error", ""))

    def _heal_state_divergence(self) -> bool:
        """Undo the block whose APPLICATION diverged, so the ordinary sync path can re-apply it.

        The refused block is N, and N's state_root is the state after N-1 — which is OUR TIP. So the
        divergence entered while applying our own tip, and reverting exactly that block is the whole
        remedy: rollback_one_block restores from the JOURNAL (the exact inverse, never a re-derivation —
        re-deriving is a second implementation of the rules and is what produced the h4260 wedge), the
        next pass re-applies the same body through the one canonical apply path, and a node whose code has
        since been corrected computes the right root the second time.

        Bounded on purpose. If the corruption is DEEPER than the heal window the answer is not to keep
        rolling — it is the re-anchor ladder, which replaces the state wholesale from a quorum snapshot.
        Rolling indefinitely would walk the node down to its own finality floor one block at a time and
        call that a repair. Returns True when a block was reverted."""
        height = int(self.memserver.latest_block["block_number"])
        # COUNT THE BURST, NOT THE HEIGHT (2026-09-13, same day, second bug). Keying the counter on the
        # CURRENT height reset it after every successful rollback: each revert lands on a new height, so
        # every attempt logged "1/3" and the bound never bit once. Live, that walked this node DOWN 16
        # blocks in 70 seconds toward its finality floor, one block per pass, announcing a fresh attempt
        # each time — the exact "walked down to the floor one rollback at a time while calling it a repair"
        # failure the docstring above claims to prevent.
        #
        # The burst is anchored at the height where it STARTED and ends only when the tip climbs back
        # ABOVE that — which is the only evidence the heal actually worked. Rolling further down is never
        # progress, so it never resets the count.
        tracker = getattr(self, "_state_heal", None)
        if not tracker or height > tracker[0]:
            tracker = (height, 0)
        if tracker[1] >= STATE_HEAL_MAX_DEPTH:
            self._rec_fail("state divergence deeper than the heal window — escalating to re-anchor",
                           height=height, tried=tracker[1])
            self.logger.error(f"State divergence at {height} survived {tracker[1]} rollback(s) — the "
                              f"corruption is deeper than one block; leaving it to the re-anchor ladder")
            # KEEP THE TRACKER. Clearing it here reset the counter, so the very next pass started again
            # from zero and the "bound" became a 3-block burst repeated forever — the node would walk
            # itself down to the finality floor while every log line claimed it was escalating. The
            # tracker is keyed on HEIGHT, so a re-anchor (which moves the tip) resets it on its own; that
            # is the only thing that should.
            self._state_heal = (height, tracker[1])
            return False
        # REVERT SYMMETRY: a rollback re-mines the block's transactions, it never drops them (the rule
        # _rollback_one_for_reorg follows). A user's tx must survive our repair. Captured BEFORE the revert.
        reverted_txs = self.memserver.latest_block.get("block_transactions", []) or []
        try:
            self.memserver.latest_block = rollback_one_block(
                logger=self.logger, block=self.memserver.latest_block, depth=tracker[1] + 1)
        except FinalityViolation as e:
            # The poisoned application is at/below the immutable prefix. Rollback cannot reach it, by
            # design. Say so and stop — WITHOUT benching anyone: the chain we need is real and must stay
            # visible, or every recovery route keyed on knowing it exists is disarmed (see the long note
            # in _rollback_one_for_reorg's FinalityViolation arm for the night that cost).
            self._rec_fail("state divergence below the hard floor — rollback refused", height=height)
            self.logger.error(f"State divergence at {height} is at/below hard finality: {e}")
            # Mark the window SPENT, not empty: rollback can never succeed here, so retrying it every
            # pass is wasted work that also keeps the escalation from ever firing.
            self._state_heal = (height, STATE_HEAL_MAX_DEPTH)
            return False
        except MissingParentError as e:
            self._rec_fail("state divergence with no local parent — resync required", height=height)
            self.logger.error(f"State divergence at {height}, no parent on disk: {e}")
            self._state_heal = (height, STATE_HEAL_MAX_DEPTH)
            return False
        # Blind reinsertion is safe and is what the reorg leg does: remove_outdated_transactions drops
        # any whose target block has passed, validate_transaction drops any now-invalid, merge_transaction
        # dedups so live copies are not doubled.
        for _tx in reverted_txs:
            try:
                self.memserver.merge_transaction(_tx, user_origin=True)
            except Exception:
                faults.note()
                pass
        self._state_heal = (height, tracker[1] + 1)
        self._rec_fail("our state diverged at the agreed parent — reverted it to re-apply",
                       height=height, attempt=tracker[1] + 1)
        self.logger.warning(f"State divergence at {height}: reverted our own tip so it can be re-applied "
                            f"(attempt {tracker[1] + 1}/{STATE_HEAL_MAX_DEPTH}) — NOT striking the donor, "
                            f"this failure is ours")
        return True

    def _reanchor_after_failed_heal(self) -> bool:
        """Replace the state wholesale when reverting our own tip could not repair it.

        Reached only once _heal_state_divergence has spent its window (or the floor refused it), which
        means the corruption is older than the blocks we may legally revert. Re-deriving it is not an
        option — that is the h4260 lesson — so the remedy is the one that does not depend on our state
        being right: import a quorum-vouched snapshot of the heaviest chain.

        NON-DESTRUCTIVE, unlike the purge escape: our blocks are orphaned in the store rather than
        deleted, and every imported tail block is fully re-verified. Weight breaks the symmetry, so only
        the side that is actually wrong can find a donor and act. Rate-limited by the ordinary re-anchor
        cooldown so a node that cannot import does not hammer its peers once per pass."""
        now = get_timestamp_seconds()
        if now - self._last_reanchor_ts < REANCHOR_COOLDOWN:
            return False
        self._last_reanchor_ts = now
        self.logger.warning("State divergence survived the rollback window — re-anchoring onto the "
                            "strictly-heaviest chain (our blocks are orphaned, not deleted)")
        if self.snapshot_bootstrap(force_reanchor=True, allow_below_floor=False):
            self.memserver.rollbacks = 0
            self._fork_state_cache = None          # identity changed; the cached verdict is stale
            self._state_heal = None                # a new state deserves a fresh heal window
            return True
        self._rec_fail("re-anchor after failed state heal found no donor")
        return False

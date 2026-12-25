"""What this node KEEPS: refilling history below its tip, reindexing it, and pruning it in rolling mode.

A mixin of loops.core_loop.CoreClient. The core thread decides and starts the work; the long fills and the reindex run on
their own background thread. Nothing here changes which chain is followed. doc/rolling-mode-and-da.md, doc/index-pruning.md."""
import asyncio
import threading
import time

from config import get_config
from ops import faults, kv_ops, snapshot_ops
from ops.account_ops import get_finalized_height
from ops.block_ops import save_block, set_earliest_block_info, get_block, prune_block_bodies, prune_tx_history_window
from ops.peer_ops import get_remote_status, own_ips
from ops.transaction_ops import ProofUnavailable
from protocol import CHAIN_ID, EPOCH_LENGTH, FINALITY_DEPTH, REWARD_WINDOW, regsnap_floor

TX_REINDEX_BATCH = 200        # blocks per reindex write txn (one fsync per batch; see _start_tx_reindex)

# How often a node that CANNOT evaluate the rules at its tip re-asks whether it can now. LOCAL pacing:
# the positive answer is memoised for the epoch, this only bounds how long a finished refill waits to lift
# the production gate. A minute is nothing against the minutes a fill takes and the hours a split costs.
RULES_EVAL_RECHECK_S = 60

# ARCHIVE SELF-REPAIR cadence (seconds): how often an archive node whose history does not reach genesis
# looks for a peer that reaches deeper and starts a background fill (_maybe_refill_archive). Only while a
# gap exists; a whole archive costs nothing here.
ARCHIVE_REFILL_EVERY = 600


class HistoryDuties:
    """See the module docstring. Uses self.memserver, self.logger and self.consensus of the CoreClient it is mixed into."""

    def _restore_canonical_chain(self, old_index, anchor, source, fresh_bootstrap=False):
        """Reconcile our retained block bodies against the chain we just adopted, and refill what is
        canonical and missing. Returns the block that history is now contiguous from (the new earliest).

        Thin executor over ops/canonical_restore.plan — the decision is pure and tested there; this walks
        its answer against LMDB, the segment store and the donor. Ordering is chosen so an interruption at
        any point leaves a strictly-better state than before it ran:
          1. re-put the deep index rows the windowed import dropped (restores get_block_number depth);
          2. resolve any UNDETERMINED range (fork deeper than the donor's index window) by parent-hash
             walk from the lowest named block, fetching from the donor as needed;
          3. fetch the missing canonical bodies within the ROLLBACK WINDOW synchronously — the core loop
             needs those before it validates another block;
          4. unreference fork bodies: only a body at a height whose canonical hash we can NAME, and which
             differs, is ever removed. A body we cannot place is kept — deleting history on the strength
             of "I can't prove it" is the failure this exists to end;
          5. on an ARCHIVE node, hand the deep remainder (everything else canonical-and-missing, then the
             unnamed chain below our lowest index row, walked by parent_hash down to genesis) to a
             background thread. Tens of thousands of fetches must not stall block production, and the
             result is the same: the archive comes back whole, or as whole as any donor can make it —
             and whatever is still missing is re-requested at the next re-anchor, because the plan is
             recomputed from what is actually on disk every time."""
        from ops import canonical_restore as CR
        from ops.block_ops import get_block_number as _gbn
        archive = bool(getattr(self.memserver, "archive", False))
        C = int(anchor.get("block_number", 0))
        new_index = {h: bh for h, bh in kv_ops.block_by_num_items() if h <= C}
        has_body = lambda bh: kv_ops.block_loc_get(bh) is not None
        p = CR.plan(old_index, new_index, C, has_body)
        for n in p.notes:
            self.logger.warning(f"Canonical restore: {n}")
        self.logger.warning(f"Canonical restore: anchor {C}, fork point {p.fork_point}, imported index floor "
                            f"{p.new_floor}; {p.kept} local bodies canonical, {len(p.missing)} missing, "
                            f"{len(p.reput)} deep index rows to re-put"
                            + (f", undetermined {p.undetermined}" if p.undetermined else ""))

        # 1. deep index rows
        if p.reput:
            n = kv_ops.block_index_put_many(p.reput)
            self.logger.warning(f"Canonical restore: re-put {n} deep number<->hash rows the import dropped")

        # 2. undetermined range: walk parent_hash down from the lowest NAMED block. Each step names one
        #    more height; a local body serves the walk, otherwise the donor does. Stops at the first
        #    height whose hash equals our old index (that IS the fork point — everything below is ours),
        #    or when neither we nor the donor have the body.
        #
        #    FRESH SNAPSHOT BOOTSTRAP HAS NO OLD CHAIN TO RECONCILE. Its pre-import index contains only
        #    genesis while the checkpoint carries a window near C, so there is deliberately no overlap.
        #    Treating that as a deep reorg walked parent hashes from the imported index floor toward genesis
        #    one HTTP request at a time before tail sync could start. Measured 2026-10-12: a fresh rolling
        #    node sat at the valid h178000 checkpoint for >75 min while the fleet moved 700+ blocks ahead; /status
        #    still showed earliest=0 and recovery=null because the core thread was trapped right here. A
        #    rolling joiner needs only the rollback window below C, which step 3 fetches. Established-node
        #    reanchors still take this walk: they have history to preserve and a fork point to find.
        canonical = dict(p.canonical)
        missing = list(p.missing)
        if p.undetermined and fresh_bootstrap:
            self.logger.warning(f"Canonical restore: fresh snapshot bootstrap — not walking undetermined "
                                f"pre-checkpoint range {p.undetermined}; fetching only the rollback window")
        elif p.undetermined:
            lo, hi = p.undetermined
            cur_h = hi + 1
            cur_hash = canonical.get(cur_h)
            walked = 0
            while cur_hash and cur_h > lo:
                body = get_block(cur_hash) or None
                if not body:
                    body = asyncio.run(snapshot_ops.fetch_block(source, self.memserver.port, cur_hash))
                    if body and body.get("block_hash") == cur_hash:
                        save_block(body, logger=self.logger)
                    else:
                        self.logger.warning(f"Canonical restore: cannot resolve block {cur_h - 1} — neither we "
                                            f"nor the donor hold block {cur_h}; deeper chain stays as it was")
                        break
                ph = body.get("parent_hash")
                if not ph:
                    break
                cur_h -= 1
                canonical[cur_h] = ph
                walked += 1
                if not has_body(ph):
                    missing.append((cur_h, ph))
                if old_index.get(cur_h) == ph:
                    for h, bh in old_index.items():          # the fork point: our own index is authoritative below
                        if h < cur_h:
                            canonical[h] = bh
                            if not has_body(bh):
                                missing.append((h, bh))
                    p.fork_point = cur_h
                    self.logger.warning(f"Canonical restore: fork point {cur_h} found by parent-hash walk after "
                                        f"{walked} steps; old index adopted below it")
                    break
                cur_hash = ph
            deep = sorted((h, bh) for h, bh in canonical.items() if p.new_floor is not None and h < p.new_floor)
            if deep:
                kv_ops.block_index_put_many(deep)

        # 3. the rollback window, synchronously
        tail_depth = REWARD_WINDOW + 2 * EPOCH_LENGTH + FINALITY_DEPTH
        missing = sorted(set(missing), reverse=True)
        near = [(h, bh) for h, bh in missing if h >= C - tail_depth]
        deep_missing = [(h, bh) for h, bh in missing if h < C - tail_depth]
        fetched = 0
        for h, bh in near:
            body = asyncio.run(snapshot_ops.fetch_block(source, self.memserver.port, bh))
            if body and body.get("block_hash") == bh:
                save_block(body, logger=self.logger)
                fetched += 1
            else:
                self.logger.warning(f"Canonical restore: donor {source} lacks block {h} inside the rollback "
                                    f"window; deeper lookbacks may skip until tail sync")
                break

        # 4. unreference fork bodies — precisely: a body is removed iff we can NAME the canonical block at
        #    its height and it is a different one. Anything we cannot place stays.
        canon_hashes = set(canonical.values())
        purged = 0
        for bh in kv_ops.block_loc_hashes():
            if bh in canon_hashes or bh == anchor.get("block_hash"):
                continue
            body = get_block(bh) or None
            bn = int(body.get("block_number", -1)) if body else -1
            if bn in canonical:
                kv_ops.block_loc_del(bh)
                purged += 1
        self.logger.warning(f"Canonical restore: {fetched}/{len(near)} rollback-window bodies fetched, "
                            f"{purged} fork bodies unreferenced, {len(deep_missing)} deep canonical bodies "
                            f"still missing" + (" — refilling in the background" if archive else
                                                " (rolling node: below retention, not fetched)"))

        # 5. archive: the deep remainder, in the background
        floor = CR.contiguous_floor(canonical, has_body, C)
        lowest_named = min(canonical) if canonical else C
        if archive:
            self._start_deep_fill(source, deep_missing, lowest_named, canonical.get(lowest_named))
        else:
            self._start_tx_reindex()
        return _gbn(floor) or anchor

    def _start_deep_fill(self, source, deep_missing, lowest_named, lowest_named_hash):
        """ARCHIVE: fetch every deep canonical body we can name, then EXTEND the chain downward past our
        lowest index row by parent_hash — that is how a previously-truncated archive gets heights back that
        no index we hold can name any more (this box: 0..6999 after today's imports). Every learned
        (height, hash) is index-put so get_block_number resolves it. Runs in a thread: it is tens of
        thousands of fetches on a truncated archive and must not stall the core loop. Reports progress via
        self._deep_fill_progress; the core loop tick commits earliest_block from it. Ends by starting the
        tx-history reindex, which needs the bodies to exist first."""
        if getattr(self, "_deep_fill_thread", None) and self._deep_fill_thread.is_alive():
            self.logger.warning("Canonical restore: a deep fill is already running; the new plan will be "
                                "picked up at the next re-anchor")
            return
        self._deep_fill_progress = {"fetched": 0, "extended": 0, "done": False, "lowest": lowest_named}

        def _run():
            fetched = failed = 0
            for h, bh in deep_missing:                                # highest first, as planned
                try:
                    body = asyncio.run(snapshot_ops.fetch_block(source, self.memserver.port, bh))
                except Exception:
                    body = None
                if body and body.get("block_hash") == bh:
                    save_block(body, logger=self.logger)
                    fetched += 1
                    self._deep_fill_progress["fetched"] = fetched
                    if fetched % 1000 == 0:
                        self.logger.warning(f"Archive refill: {fetched}/{len(deep_missing)} deep bodies fetched "
                                            f"(at block {h})")
                else:
                    failed += 1
                time.sleep(0.01)
            # extend below the lowest height any index can name, by parent_hash, to genesis
            extended = 0
            cur_h, cur_hash = lowest_named, lowest_named_hash
            while cur_hash and cur_h > 0:
                body = get_block(cur_hash) or None
                if not body:
                    break                                             # the chain of custody is broken here
                ph = body.get("parent_hash")
                if not ph:
                    break
                cur_h -= 1
                if kv_ops.block_loc_get(ph) is None:
                    try:
                        nb = asyncio.run(snapshot_ops.fetch_block(source, self.memserver.port, ph))
                    except Exception:
                        nb = None
                    if not nb or nb.get("block_hash") != ph:
                        self.logger.warning(f"Archive refill: donor {source} lacks block {cur_h}; the archive "
                                            f"is contiguous from {cur_h + 1} — re-requested at the next re-anchor")
                        cur_h += 1
                        break
                    save_block(nb, logger=self.logger)
                kv_ops.block_index_put_many([(cur_h, ph)])
                extended += 1
                self._deep_fill_progress["extended"] = extended
                self._deep_fill_progress["lowest"] = cur_h
                if extended % 1000 == 0:
                    self.logger.warning(f"Archive refill: extended {extended} blocks below the index floor "
                                        f"(at block {cur_h})")
                cur_hash = ph
                time.sleep(0.01)
            self._deep_fill_progress["done"] = True
            self.logger.warning(f"Archive refill finished: {fetched} deep bodies fetched ({failed} unavailable "
                                f"from {source}), chain extended {extended} blocks down to {cur_h}")
            self._start_tx_reindex()

        self._deep_fill_thread = threading.Thread(target=_run, name="archive-refill", daemon=True)
        self._deep_fill_thread.start()

    def _rules_evaluable_at_tip(self) -> bool:
        """Can this node evaluate every consensus rule at its NEXT block? If not, it must not build one.

        THE SPLIT OF 2026-09-13. The challenger draw scans DEVICE_ATTEST_EK_PROVEN_WINDOW blocks, and two
        rolling nodes re-anchored from a snapshot were left with a hole inside that window — the restore
        path skips deep bodies on rolling nodes ("below retention, not fetched"), and retention was never the
        problem. They kept producing. When an enrolment landed they drew from the blocks they had, wrote a
        state root nine complete nodes could not reproduce, and then raced ahead unopposed because a minority
        alone on a fork mines every slot — while the correct majority sat frozen behind their heavier tip.

        A node that cannot evaluate the rule at its tip has no way to know its next block is valid, so it
        does not produce one. Production stops, weight stops accruing on the bad branch, the majority
        overtakes, and the ordinary heavier-donor reorg brings the node back — no operator, no purge. The
        same check starts the repair (_fill_window_gaps), so the condition clears itself.

        Cheap: a positive answer is memoised for the epoch (the draw caches its own scan on success); a
        negative one is re-asked every RULES_EVAL_RECHECK_S so a finished fill lifts the gate promptly."""
        from ops.transaction_ops import _proven_challengers, proven_window
        from protocol import EPOCH_LENGTH
        # (next_h >= 1, where the proven-challenger draw always applies: gen 25's DEVICE_ATTEST_EK_PROVEN_HEIGHT is deleted)
        next_h = int(self.memserver.latest_block["block_number"]) + 1
        epoch = next_h // EPOCH_LENGTH
        now = time.monotonic()
        memo = getattr(self, "_rules_eval_memo", None)            # (epoch, ok, checked_at)
        if memo and memo[0] == epoch and (memo[1] or now - memo[2] < RULES_EVAL_RECHECK_S):
            return memo[1]
        try:
            _proven_challengers(next_h)
            ok = True
        except ProofUnavailable as e:
            ok = False
            lo, hi = proven_window(next_h)
            self._rec_fail("cannot evaluate the challenger draw at the tip — not producing until the "
                           "window is filled", height=next_h, window=[lo, hi], missing=str(e)[:160])
            if not (memo and memo[0] == epoch):                    # say it once per window, not per pass
                self.logger.error(f"Not producing: {e}")
            self._fill_window_gaps(lo, hi)
        self._rules_eval_memo = (epoch, ok, now)
        return ok

    def _fill_window_gaps(self, lo: int, hi: int):
        """Start filling every missing body in [lo, hi) from peers, in the background, once at a time."""
        t = getattr(self, "_window_fill_thread", None)
        if t is not None and t.is_alive():
            return
        self._window_fill_progress = {"lo": lo, "hi": hi, "fetched": 0, "gaps": 0, "done": False}

        def _run():
            try:
                res = self._fill_window_gaps_now(lo, hi)
                self._window_fill_progress.update(res, done=True)
                self.logger.warning(f"Window refill [{lo},{hi}): {res['fetched']} bodies fetched across "
                                    f"{res['gaps']} gap(s), {res['unfilled']} still missing")
            finally:
                self._rules_eval_memo = None                       # re-ask the gate on the next pass
        self._window_fill_thread = threading.Thread(target=_run, name="window-refill", daemon=True)
        self._window_fill_thread.start()

    def _fill_window_gaps_now(self, lo: int, hi: int) -> dict:
        """Fill the holes in [lo, hi) by walking parent_hash DOWN from the first block above each hole.

        Why by parent hash and not by number: a hole is exactly where the number->hash index may name
        nothing, but the block just above it always names its parent. Each fetched body names the next.
        That is the deep-fill's own technique, applied to a hole in the middle instead of below the floor.

        Synchronous and returns counts, so the launcher above can thread it and a test can call it
        directly. Every body is fetched by HASH and checked against it before it is saved, so a donor
        cannot hand us a different block than the one our chain names."""
        from ops.block_ops import get_block_number as _gbn
        from ops.peer_ops import seed_peers
        _me = own_ips() | {getattr(self.memserver, "ip", None), get_config().get("ip")} - {None}
        donors = [p for p in dict.fromkeys(list(seed_peers()) + list(self.memserver.peers)) if p not in _me]
        gaps, run_start = [], None
        for h in range(lo, hi):
            present = bool(_gbn(h))
            if not present and run_start is None:
                run_start = h
            elif present and run_start is not None:
                gaps.append((run_start, h - 1)); run_start = None
        if run_start is not None:
            gaps.append((run_start, hi - 1))
        fetched = unfilled = 0
        for a, b in reversed(gaps):                                   # highest first: the anchor is above
            above = _gbn(b + 1)
            if not above or not above.get("parent_hash"):
                self.logger.warning(f"Window refill: nothing above the hole {a}..{b} to walk down from")
                unfilled += b - a + 1
                continue
            cur_hash = above["parent_hash"]
            for h in range(b, a - 1, -1):
                body = get_block(cur_hash) or None
                if not body:
                    for src in donors:
                        try:
                            nb = asyncio.run(snapshot_ops.fetch_block(src, self.memserver.port, cur_hash))
                        except Exception:
                            nb = None
                        if nb and nb.get("block_hash") == cur_hash:
                            body = nb
                            break
                    if not body:
                        self.logger.warning(f"Window refill: no peer served block {h} ({cur_hash[:12]}); "
                                            f"hole {a}..{h} stays until a later pass")
                        unfilled += h - a + 1
                        break
                    save_block(body, logger=self.logger)
                    fetched += 1
                    self._window_fill_progress["fetched"] = fetched
                kv_ops.block_index_put_many([(h, cur_hash)])
                cur_hash = body.get("parent_hash")
                if not cur_hash:
                    break
                time.sleep(0.01)
        return {"fetched": fetched, "gaps": len(gaps), "unfilled": unfilled}

    def _maybe_refill_archive(self):
        """ARCHIVE SELF-REPAIR, without waiting for a re-anchor. If this is an archive node and its history
        does not reach genesis, find a peer whose does — or reaches deeper than ours — and start the same
        background deep fill the re-anchor path uses, walking parent_hash down from our earliest block.

        This is how the archive this box lost on 2026-08-17 (0..56734) comes back: rolling peers still hold
        those bodies until their retention window passes block 0 (~2026-08-20), and after that only another
        archive would. It cannot be done from outside the process (two writers on the live LMDB), so the
        node does it itself. Throttled to one attempt per ARCHIVE_REFILL_EVERY seconds while a gap exists,
        nothing at all otherwise, and never two fills at once."""
        # STATE THE GATES, ONCE. The first deployment of this method produced no output for two full
        # throttle windows and there was no way to tell WHICH silent early-return was taken — the exact
        # "log line instead of a mechanism" failure, inverted: a mechanism with no evidence it runs.
        eb = self.memserver.earliest_block if isinstance(self.memserver.earliest_block, dict) else None
        cur = int((eb or {}).get("block_number") or 0)
        if not getattr(self, "_refill_gates_logged", False):
            self._refill_gates_logged = True
            self.logger.warning(f"Archive refill armed: archive={getattr(self.memserver, 'archive', False)} "
                                f"earliest={cur} peers={len(list(self.memserver.peers))} "
                                f"interval={ARCHIVE_REFILL_EVERY}s")
        if not getattr(self.memserver, "archive", False):
            return
        if cur <= 0:
            return
        if getattr(self, "_deep_fill_thread", None) and self._deep_fill_thread.is_alive():
            return
        now = time.time()
        if now - getattr(self, "_last_refill_try", 0.0) < ARCHIVE_REFILL_EVERY:
            return
        try:
            peers = list(self.memserver.peers)
            if not peers:
                # DO NOT consume the throttle slot on "nothing to try": at boot the peer list is empty for
                # the first seconds, and burning the slot here silently pushed the first real attempt 10
                # minutes out (observed 2026-08-17 20:45 — the refill logged nothing for its first window).
                return
            self._last_refill_try = now

            async def _statuses(ips):
                return await asyncio.gather(*[get_remote_status(ip, logger=self.logger) for ip in ips],
                                            return_exceptions=True)
            raw = asyncio.run(_statuses(peers))
            cands = []
            for ip, st in zip(peers, raw):
                if not isinstance(st, dict) or st.get("chain_id") != CHAIN_ID:
                    continue
                try:
                    pe = max(0, int(st.get("earliest_block_height", 10 ** 12)))   # nothing is deeper than genesis
                except (TypeError, ValueError):
                    continue
                if pe < cur:
                    cands.append((pe, ip))
            if not cands:
                self.logger.info(f"Archive refill: history starts at {cur} and no peer reaches deeper; will retry")
                return
            # A PEER THAT DID NOT DELIVER GOES LAST. "Deepest" is the peer's own claim, so taking the deepest every time
            # let one that serves nothing hold the refill for ever. Our floor moving clears the list.
            at, tried = getattr(self, "_refill_tried", (cur, ()))
            tried = tried if at == cur else ()
            if all(ip in tried for _pe, ip in cands):
                tried = ()
            depth, source = min(c for c in cands if c[1] not in tried)
            self._refill_tried = (cur, (*tried, source))
            self.logger.warning(f"Archive refill: history starts at {cur}; peer {source} reaches {depth} — "
                                f"filling {cur - max(depth, 0)} blocks in the background")
            self._start_deep_fill(source, [], cur, eb.get("block_hash"))
        except Exception as e:
            self.logger.error(f"Archive refill attempt failed: {e}")

    def _maybe_advance_earliest(self):
        """Core-loop tick: if the background refill has landed deeper bodies, move earliest_block down to
        the new contiguous floor. block_ends.dat is written by the core thread only, so the fill thread
        never touches it. Cheap: a few locator lookups per tick, nothing when no fill is running."""
        prog = getattr(self, "_deep_fill_progress", None)
        if not prog:
            return
        try:
            cur = int((self.memserver.earliest_block or {}).get("block_number") or 0) \
                if isinstance(self.memserver.earliest_block, dict) else 0
            if cur <= 0:
                if prog.get("done"):
                    self._deep_fill_progress = None
                return
            from ops.block_ops import get_block_number as _gbn
            h = cur
            # walk down through what is now present, contiguously
            while h > 0:
                nh = kv_ops.hash_by_number(h - 1)
                if not nh or kv_ops.block_loc_get(nh) is None:
                    break
                h -= 1
            if h < cur:
                blk = _gbn(h)
                if blk:
                    set_earliest_block_info(earliest_block=blk, logger=self.logger)
                    self.memserver.earliest_block = blk
                    self.logger.warning(f"Archive refill: history now contiguous from block {h} (was {cur})")
            if prog.get("done"):
                self._deep_fill_progress = None
        except Exception as e:
            self.logger.error(f"advance-earliest failed: {e}")

    def _start_tx_reindex(self):
        """Rebuild the tx-history index from the canonical bodies on disk, in a background thread,
        resumably. adopt_new_identity wipes tx history because rows for FORK blocks would make the
        at-most-once replay gate reject a legitimate tx that was in both a fork block and its canonical
        replacement — but rows for canonical blocks are correct, and they are what
        /get_transactions_of_account (the thing a user's "where is my money" is answered from) reads.
        Idempotent (tx_index_put is insert-or-ignore) and bounded per step; a marker file makes it resume
        after a restart. Recipient is resolved against the CURRENT alias table, as incorporate does."""
        import json as _json
        from ops.data_ops import get_home
        from ops.block_ops import get_block_number as _gbn
        marker = f"{get_home()}/index/tx_reindex.json"
        if getattr(self, "_tx_reindex_thread", None) and self._tx_reindex_thread.is_alive():
            return
        try:
            start = int(_json.load(open(marker)).get("next", 0))
        except Exception:
            start = 0
        top = int(get_finalized_height() or 0)

        def _run():
            from ops import alias_ops
            h = start
            done = 0
            # ONE COMMIT PER BATCH, THEN YIELD. The walk used to commit per transaction row — one fsync each
            # (the env opens sync=True), tens of thousands back to back. While the walk runs
            # _tx_index_incomplete() is true, so the node builds nothing and defers every block: the walk's
            # length IS the node's blind window, and 185.100.232.5 spent ~15 min in it after the d9af6549
            # restart. The core loop also needs the same single LMDB writer lock every pass and the lock is not
            # fair, so the sleep after each batch is what lets it take the lock. The marker is checkpointed
            # AFTER the batch commits, so a restart loses at most one batch and never skips a row.
            while h <= top and not getattr(self, "_stop_reindex", False):
                rows = []
                stop_h = min(h + TX_REINDEX_BATCH, top + 1)
                while h < stop_h:
                    blk = _gbn(h)
                    if blk:
                        for tx in blk.get("block_transactions") or []:
                            try:
                                from ops.transaction_ops import _alias_buy_seller   # a name's sale: the seller's history
                                recip = _alias_buy_seller(tx) or alias_ops.resolve_alias(tx["recipient"]) or tx["recipient"]
                                rows.append((tx["txid"], h, tx["sender"], recip))
                            except Exception:
                                faults.note()
                                pass
                    h += 1
                    done += 1
                if rows:
                    try:
                        kv_ops.tx_index_put_many(rows)
                    except Exception as e:
                        self.logger.warning(f"tx-history reindex: batch ending at {h - 1} failed ({e}); continuing")
                try:
                    _json.dump({"next": h}, open(marker, "w"))
                except Exception:
                    faults.note()
                    pass
                time.sleep(0.02)          # release the writer lock long enough for the core loop to take it
            try:
                import os as _os
                if h > top:
                    if _os.path.exists(marker):
                        _os.remove(marker)
                else:
                    _json.dump({"next": h}, open(marker, "w"))
            except Exception:
                faults.note()
                pass
            self.logger.warning(f"tx-history reindex: {done} blocks indexed ({start}..{h - 1})")

        self._tx_reindex_thread = threading.Thread(target=_run, name="tx-reindex", daemon=True)
        self._tx_reindex_thread.start()

    def _prune_registry_snapshots(self):
        """Every node, an archive too (#259): registry snapshots far behind finality are derived rows no reader asks
        for, and a replay of the bodies writes them again. One bounded batch a tick until the epoch has none left."""
        try:
            floor = regsnap_floor(get_finalized_height())
            if floor <= getattr(self, "_regsnap_pruned_to", 0):
                return
            dropped = kv_ops.prune_regsnap(floor)
            if dropped:
                self.logger.info(f"Registry snapshots: dropped {dropped} older than epoch {floor}")
            else:
                self._regsnap_pruned_to = floor
        except Exception as e:
            self.logger.error(f"Registry snapshot prune failed: {e}")

    def maybe_prune_history(self):
        """ROLLING MODE (non-consensus, opt-in): on a pruned node (memserver.archive == False), delete
        block BODIES and TX-HISTORY rows finalized below their retention windows. STATE + the
        number<->hash indexes are kept,
        so the node keeps validating and serving the beacon/FFG lookbacks. Rolling is now the DEFAULT
        (config.py "archive": False); ARCHIVE nodes skip this entirely. Best-effort + incremental (a meta watermark bounds per-call work); never raises
        into the core loop. See doc/rolling-mode-and-da.md and block_ops.prune_block_bodies."""
        self._prune_registry_snapshots()
        if getattr(self.memserver, "archive", False):     # default matches config.py / memserver
            return
        try:
            finalized = get_finalized_height()
            retention = getattr(self.memserver, "history_retention_blocks", 0)
            prune_block_bodies(finalized, retention, self.logger)
            # TX HISTORY, the other half of rolling mode. Bodies plateau once pruned, but the tx index
            # never did — at 20 tx/block it is ~97% of a ten-year footprint. Its own retention knob
            # (tx_history_retention_blocks) is floored in prune_tx_history_window so a small setting
            # cannot open a replay hole. 0 keeps the floor; archive nodes never reach this code.
            prune_tx_history_window(
                finalized, getattr(self.memserver, "tx_history_retention_blocks", 0), self.logger)
            # THE NUMBER<->HASH INDEX, the last store that grew forever in every mode (144 B/block,
            # ~7 GiB/decade — the dominant term once bodies and tx history are pruned). Its depth is a
            # PROTOCOL rule, not this node's choice: the snapshot payload carries [C-N, C] by the same
            # constants, so rows below the window are outside the snapshot identity and dropping them here
            # cannot move snapshot_hash. Archive nodes never reach this code and keep the full index.
            from protocol import INDEX_RETENTION_NUM, INDEX_RETENTION_HASH
            dropped = kv_ops.prune_index_window(finalized, INDEX_RETENTION_NUM, INDEX_RETENTION_HASH)
            if dropped["num"] or dropped["hash"]:
                self.logger.info(f"Index prune: dropped {dropped['num']} height->hash and "
                                 f"{dropped['hash']} hash->height rows below the retention window")
        except Exception as e:
            self.logger.error(f"Rolling-mode prune failed: {e}")

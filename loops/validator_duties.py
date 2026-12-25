"""What this node SENDS and watches by itself: the epoch duty, auto-bond, auto-collect, relay claims, auto-vote, and the
conservation check.

A mixin of loops.core_loop.CoreClient, called once per new block by normal_mode, always on the core thread. Every
transaction built here enters by the ordinary mempool door, like anybody else's."""
import secrets as _secrets

from ops import kv_ops
from ops.account_ops import get_bonded_registry, get_account
from ops.attestation_ops import ffg_finalized_checkpoint
from ops.block_ops import get_block_hash_by_number
from ops.data_ops import get_home
from ops.files import write_json
from ops.mining_ops import epoch_of, beacon_commitment
from ops.transaction_ops import (
    construct_duty_tx, construct_bond_tx, construct_blob_tx, construct_dividend_withdraw_tx,
    construct_unshield_tx)
from protocol import (
    MIN_TX_FEE, AUTO_BOND_MIN_RAW, AUTO_COLLECT_MIN_RAW, AUTO_MIN_FEE_MULTIPLE,
    TX_INCLUSION_DELAY, TX_TARGET_MARGIN, RESERVED_TX_MARGIN, FLEX_TX_MIN_MARGIN,
    EPOCH_LENGTH, FINALITY_DEPTH)

# NO AUTOMATED OPERATION MAY SPEND MORE THAN HALF THE SPENDABLE BALANCE IN ONE ACTION.
#
# Operator rule, and a hard ceiling rather than a heuristic: an unattended path may never put more than 50%
# of what the node can spend behind a single transaction. Not for today's numbers (every automated tx here
# is a rounding error against any node's balance) but because these paths size themselves from EARNINGS,
# and an earnings model that is wrong — or a balance that collapsed while a loop kept running — must not be
# able to empty an account with nobody watching.
#
# SPEND MEANS OUTFLOW, AND AUTO-BOND IS NOT ONE. An earlier revision applied this to auto-bond's
# amount+fee, which was a scoping error with a real consequence: auto-bond takes a percentage of NEWLY
# MINED coins, and for a fresh node new earnings ARE most of the balance — so at a high auto-bond percent
# the ceiling would have silently refused the bond on exactly the nodes trying to compound their bond, quietly
# turning a 99% setting into ~50%. Bonding moves coins between the owner's own columns and returns after
# the unbond timelock; a fee is gone. So the ceiling governs fees, and auto-bond is governed instead by a
# LIQUIDITY RESERVE: it must leave enough behind to keep paying for things.
AUTO_SPEND_MAX_FRACTION = 2          # 1/2 of the spendable balance


def auto_spend_allowed(balance, committed):
    """True if an unattended path may commit `committed` raw (amount + fee) against `balance` raw."""
    return committed > 0 and balance > 0 and committed <= balance // AUTO_SPEND_MAX_FRACTION


class ValidatorDuties:
    """See the module docstring. Uses self.memserver, self.logger and self.consensus of the CoreClient it is mixed into."""

    def _reserved_tx_pending(self, recipient, target_epoch):
        """True if our own reserved tx for this epoch is already waiting in the pool. Without this
        check the ~1s core loop mints a fresh duplicate (new nonce -> new txid) every iteration
        until the first copy is mined; the stragglers then fail validation in later candidates and
        poison block production. A `duty` tx has no top-level target_epoch — it is keyed by the
        epoch its max_block lands in."""
        # .copy(): other threads append to the live lists; iterating a snapshot avoids skipped
        # elements (a false negative here mints the duplicate this guard exists to prevent).
        for tx in self.memserver.transaction_pool.copy():
            if tx.get("recipient") != recipient or tx.get("sender") != self.memserver.address:
                continue
            if recipient == "duty":
                if epoch_of(tx.get("max_block", 0)) == target_epoch:
                    return True
            elif isinstance(tx.get("data"), dict) and tx["data"].get("target_epoch") == target_epoch:
                return True
        return False

    def update_ffg_and_attest(self):
        """FFG (#6): refresh the committee-attested finalized checkpoint (folded into the enforced
        finality floor by incorporate_block). Attestation EMISSION lives in maybe_epoch_duty — the
        merged per-epoch duty tx (doc/consensus-aggregation.md). Best-effort; never raises."""
        try:
            epoch = epoch_of(self.memserver.latest_block["block_number"])
            self.memserver.ffg_finalized = ffg_finalized_checkpoint(epoch)
        except Exception as e:
            self.logger.error(f"FFG refresh failed: {e}")

    def maybe_epoch_duty(self):
        """MERGED EPOCH DUTY (doc/consensus-aggregation.md): if this validator holds a seat in the
        current epoch's duty committee, broadcast ONE fee-exempt `duty` tx carrying every section
        still due — FFG attest (this epoch X), RANDAO commit (X+2), RANDAO reveal (X+1) — under a
        single ML-DSA signature (replaces the three separate attest/commit/reveal txs: 3N -> N,
        and the committee bounds N to O(DUTY_COMMITTEE_SEATS) at any validator count). RETRIED
        while windows last: an on-chain section stops being offered, so a raced duplicate section
        just fails validation harmlessly. Secrets live in memserver.randao_secrets (in-memory: an
        unrevealed secret after a restart is a wasted commit, harmless). Best-effort; never raises."""
        try:
            me = self.memserver.address
            if me not in get_bonded_registry():
                return  # only bonded validators carry duties
            latest = self.memserver.latest_block
            X = epoch_of(latest["block_number"])
            from ops.block_ops import duty_committee_for_epoch
            # REVEAL_SEATLESS_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9; a duty lands at tip + 8 >= 1, so it
            # always held): without a seat this epoch, a commitment made while seated is still revealed by a
            # reveal-only duty. INVARIANT: the seatless tx carries no attest/commit section (validation refuses one).
            seated = me in duty_committee_for_epoch(X)
            if self._reserved_tx_pending("duty", X):
                return  # our duty tx is already in flight — don't mint a duplicate every loop
            kd = self.memserver.keydict

            # the merged tx lands exactly at max_block; every section's window must admit it.
            reveal_hi = (X + 1) * EPOCH_LENGTH - FINALITY_DEPTH - 1
            epoch_hi = (X + 1) * EPOCH_LENGTH - 1
            # PROPAGATION HEADROOM (see RESERVED_TX_MARGIN): tip+5 gave the duty tx ~30s to reach every
            # producer, and a producer that has it builds a different block than one that does not — this
            # forked betanet-12 at h12605. Aim further ahead, but never past a deadline a due section
            # needs: the epoch always, and the RANDAO reveal window when a reveal is actually pending.
            # The reveal clamp applies ONLY while that deadline is still ahead of us — otherwise a
            # long-passed reveal_hi would drag max_block below the tip and suppress the whole duty tx
            # (attest and commit included), which tip+5 never did.
            _e_reveal = X + 1
            _secret_due = self.memserver.randao_secrets.get(_e_reveal)
            _reveal_due = bool(_secret_due and kv_ops.commit_get(me, _e_reveal) is not None
                               and _secret_due not in kv_ops.reveals_for_epoch(_e_reveal))
            _hi = epoch_hi
            if _reveal_due and reveal_hi > latest["block_number"]:
                _hi = min(epoch_hi, reveal_hi)
            # WINDOWED DUTY (unconditional since the 81000 activation passed — gate deleted 2026-08-20
            # per operator directive "delete gates after the blocks are passed"): land anywhere in
            # [tip+8, deadline] instead of exactly at one height. The exact landing was the last organic
            # fork class — a producer one gossip-hop ahead included its own duty and split the fleet
            # (every 2026-08-19 seed). min_block gives the tx a full inclusion delay to reach every
            # producer; max_block keeps every deadline clamp, so the section semantics (all bound to
            # max_block) are unchanged. Deleting the gate was SAFE because it steered the BUILDER only:
            # validation is content-keyed (a duty WITH min_block lands windowed, one without lands
            # exact), so historical pre-81000 duties replay byte-identically without any constant.
            min_block = latest["block_number"] + TX_INCLUSION_DELAY
            max_block = _hi
            if min_block > max_block:
                return  # epoch tail — duties resume next epoch

            attest = commit = reveal = None
            if seated and X >= 1 and not kv_ops.attestation_exists(X, me):
                checkpoint_hash = get_block_hash_by_number(X * EPOCH_LENGTH)
                if checkpoint_hash:
                    # EQUIVOCATION SELF-PROTECTION. target_hash is re-read from the local tip on every
                    # pass while our attestation has not landed, so a reorg that rewrites this epoch's
                    # checkpoint would make us sign a SECOND attestation for the SAME epoch with a
                    # DIFFERENT hash. Both are gossiped; together they are a valid, unforgeable
                    # equivocation proof and anyone can slash our bond for a reorg we did not cause. The
                    # mempool guard below cannot prevent it (the first tx leaves the pool when max_block
                    # passes, and a restart forgets it entirely), so consult a PERSISTED memo instead.
                    _prev = kv_ops.attest_memo_get(X)
                    if _prev is not None and _prev != checkpoint_hash:
                        # Already signed a different hash for this epoch: attesting again is slashable.
                        # Skip the attest section — the commit/reveal sections below are unaffected, and
                        # we simply sit out this epoch's vote rather than sign a self-slashing pair.
                        self.logger.warning(
                            f"Epoch {X}: NOT re-attesting — already signed checkpoint {_prev[:12]}… and the "
                            f"local checkpoint is now {checkpoint_hash[:12]}… (a reorg rewrote it). Signing "
                            f"both would be a slashable equivocation against ourselves.")
                    else:
                        if _prev is None:
                            # WRITE BEFORE SIGN: a crash after this costs at most a skipped attestation;
                            # a crash after signing but before the write would let us re-sign a different
                            # hash — the exact slashable event this guards.
                            kv_ops.attest_memo_put(X, checkpoint_hash)
                        attest = {"target_epoch": X, "target_hash": checkpoint_hash}
            e_commit = X + 2
            if seated and kv_ops.commit_get(me, e_commit) is None:
                secret = self.memserver.randao_secrets.get(e_commit) or _secrets.token_hex(32)
                self.memserver.randao_secrets[e_commit] = secret
                commit = {"target_epoch": e_commit, "commitment": beacon_commitment(secret)}
                # PERSIST (atomic replace) + prune to epochs that can still be revealed (>= X+1). A
                # restart between commit and reveal used to waste the commit — routine now that update
                # waves restart the whole fleet; see memserver.randao_secrets for the load side.
                try:
                    self.memserver.randao_secrets = {e: s for e, s in self.memserver.randao_secrets.items()
                                                     if e >= X + 1}
                    write_json(f"{get_home()}/private/randao_secrets.json",
                               {str(k): v for k, v in self.memserver.randao_secrets.items()})
                except Exception as _e:
                    self.logger.warning(f"could not persist RANDAO secrets: {_e}")
            e_reveal = X + 1
            secret = self.memserver.randao_secrets.get(e_reveal)
            if (secret and kv_ops.commit_get(me, e_reveal) is not None
                    and max_block <= reveal_hi
                    and secret not in kv_ops.reveals_for_epoch(e_reveal)):
                reveal = {"target_epoch": e_reveal, "secret": secret}

            if not (attest or commit or reveal):
                return  # every duty already on-chain
            tx = construct_duty_tx(kd, max_block, attest=attest, commit=commit, reveal=reveal,
                                   min_block=min_block)
            result = self.memserver.merge_transaction(tx, user_origin=True)
            if result and result.get("result"):
                self.logger.info(f"Epoch duty {X}: attest={bool(attest)} commit={bool(commit)} "
                                 f"reveal={bool(reveal)} (ffg_finalized={self.memserver.ffg_finalized})")
        except Exception as e:
            self.logger.error(f"Epoch duty failed: {e}")

    def maybe_auto_bond(self):
        """AUTO-BOND (non-consensus, opt-in): if the operator set memserver.auto_bond_percent > 0, route
        that percentage of this node's NEWLY-MINED spendable earnings straight into bonded stake — fully
        unattended auto-compounding of the bonded lane. Best-effort; never raises into the core loop.

        EARNINGS ARE MINED COINS, NOT INCOMING COINS. This measured the rise in our spendable BALANCE,
        which is not the same thing and silently swept up every other credit the account received: a
        transfer someone sent us, a faucet payout, a bridge deposit — and, worst of all, a matured
        `withdraw`, i.e. the coins the operator had just deliberately taken OUT of savings. Unbond half
        your stake and 24h later the withdraw lands, reads as a balance gain, and 99% of it goes straight
        back into savings behind another 24h timelock. The operator's own instruction to leave the lane
        was undone by the compounder, once per unbond, forever.

        `produced` is the consensus counter of what this address actually MINED (open + bonded block
        rewards; increase_produced_count is revert-symmetric, so it tracks reorgs). It moves only when we
        win a slot, which is exactly the "newly-mined earnings" this feature claims to compound. Received
        coins do not touch it, so they can no longer be locked up by a background loop that was never
        asked to touch them.

        We throttle to at most one auto-bond per epoch (a bond isn't per-block unique-keyed, so we self-
        limit to avoid spamming the mempool), accumulate below the AUTO_BOND_MIN_RAW dust floor instead
        of emitting fee-dominated dust txs. There is no upper stop: bonded weight is linear in stake
        (the per-identity cap was removed 2026-08-25), so every mined coin bonded is weight."""
        pct = getattr(self.memserver, "auto_bond_percent", 0)
        if not pct or pct <= 0:
            return
        try:
            epoch = epoch_of(self.memserver.latest_block["block_number"])
            if self.last_auto_bond_epoch == epoch:
                return                                  # already auto-bonded this epoch
            acc = get_account(self.memserver.address)
            balance = int(acc.get("balance", 0)) if acc else 0
            mined = int(acc.get("produced", 0)) if acc else 0
            if self.auto_bond_baseline is None:
                self.auto_bond_baseline = mined         # first observation: only FUTURE mining bonds
                return
            mined_gain = mined - self.auto_bond_baseline
            if mined_gain < 0:
                self.auto_bond_baseline = mined         # a reorg took some back
                mined_gain = 0
            # EARNINGS = MINED + DIVIDEND CLAIMED. Two counters because they are denominated differently: the
            # mined side is a delta of the chain's `produced`, the dividend side a tally of claims we
            # submitted (a dividend credits `balance` and never moves `produced` — see __init__).
            gain = mined_gain + self.auto_bond_dividend
            if gain <= 0:
                return                                  # nothing earned since
            to_bond = (gain * int(pct)) // 100
            # never bond what we can't pay the fee for
            if to_bond < AUTO_BOND_MIN_RAW or balance < to_bond + MIN_TX_FEE:
                return                                  # accrue (don't rebaseline) until it's worth a tx
            # LIQUIDITY RESERVE, not the half-ceiling (see the module note): bonding is not an outflow,
            # but a node still has to be able to pay fees afterwards — collect_dividend, a treasury
            # vote — and bonded coins are behind a 24h timelock. Never bond the node broke.
            if balance - (to_bond + MIN_TX_FEE) < AUTO_COLLECT_MIN_RAW:
                to_bond = balance - MIN_TX_FEE - AUTO_COLLECT_MIN_RAW      # bond what we can, keep the reserve
                if to_bond < AUTO_BOND_MIN_RAW:
                    return
            # tip+2 gave this tx ~12s to reach every producer before its landing block was built. Blocks are
            # deterministic, so producers that had not seen it yet assembled a DIFFERENT block — an auto-bond
            # minted right after a node restart forked betanet-12 at h12506. See RESERVED_TX_MARGIN.
            max_block = self.memserver.latest_block["block_number"] + RESERVED_TX_MARGIN
            tx = construct_bond_tx(self.memserver.keydict, to_bond, MIN_TX_FEE, max_block)
            self.memserver.merge_transaction(tx, user_origin=True)
            self.last_auto_bond_epoch = epoch
            # Consume only the slice of the mined gain this bond actually covers. When nothing clamped,
            # that is the whole gain; when the cap or the liquidity reserve cut `to_bond` down, the
            # remainder stays claimable on a later pass instead of being written off. The baseline can
            # only ever move FORWARD over mined coins, so a received or withdrawn credit never enters it.
            # SPEND THE DIVIDEND TALLY FIRST, the mined baseline with what is left: the baseline may only
            # ever move forward over coins `produced` actually counted, so a dividend must never enter it.
            covered = min(gain, (to_bond * 100) // int(pct))
            from_div = min(covered, self.auto_bond_dividend)
            self.auto_bond_dividend -= from_div
            self.auto_bond_baseline += (covered - from_div)
            self.logger.info(
                f"Auto-bond: bonding {to_bond} raw ({pct}% of {gain} newly EARNED: {mined_gain} mined + "
                f"{from_div + self.auto_bond_dividend} dividend) into the bonded lane (max_block {max_block})")
        except Exception as e:
            self.logger.warning(f"Auto-bond skipped: {e}")

    def _exec_get(self, path):
        """GET a JSON view from THIS BOX's exec node (localhost:NADO_EXEC_PORT) — the accrual oracle for
        auto-collect. None on any failure (no exec node running here is a normal configuration)."""
        import json as _json
        import os as _os
        import urllib.request as _rq
        try:
            port = int(_os.environ.get("NADO_EXEC_PORT", "9273"))
            with _rq.urlopen(f"http://127.0.0.1:{port}{path}", timeout=3) as r:  # nosec B310 # literal http:// to a peer/loopback host; redirects guarded process-wide (ops/outbound_guard.py)
                return _json.loads(r.read(1_000_000))
        except Exception:
            return None

    class _ExecView:
        """Duck-typed stand-in for ExecState built from /exec/accounting's aggregate totals — the shape
        ops/invariants.py reads. The exec node serves only TOTALS (no per-address detail, nothing private),
        so the L1 node reconciles escrows against it without holding exec state or seeing into the pool."""
        def __init__(self, d):
            g = lambda k: int(d.get(k, 0) or 0)
            self.bridge = {"_total": g("bridge_credited")}
            self.withdrawals = {"_total": {"amount": g("bridge_pending")}}
            self.pool_value = g("pool_value")
            self.pool_fees = g("pool_fees")
            self.unshield_withdrawals = {"_total": {"amount": g("unshield_pending")}}
            self.dividend = {"_total": g("dividend_accrued")}
            self.dividend_withdrawals = {"_total": {"amount": g("dividend_pending")}}
            self.div_carry = g("div_carry")

    def maybe_check_invariants(self):
        """CONSERVATION INVARIANTS (ops/invariants.py) — reconcile supply against emission and every escrow
        against what the exec layer says it owes. Roughly ten separate mint/drain bugs have shipped here,
        all of the same shape: a value that was proven or validated but never authorised against a
        conservation rule. These make the CLASS self-announcing rather than the instance findable.

        Runs inside the node (no external step — everything ships with the node) once per
        INVARIANT_CHECK_BLOCKS, because it scans the whole account table. The result is cached on the
        memserver so `/invariants` can serve it without rescanning.

        NEVER raises and NEVER halts. An invariant is a detector, not a consensus rule: a false positive
        that stopped block production would be a worse bug than the one it was hunting. A violation is a
        loud ERROR log — the operator's signal to stop trusting balances until it is explained."""
        from protocol import INVARIANT_CHECK_BLOCKS
        try:
            height = self.memserver.latest_block["block_number"]
            if height % INVARIANT_CHECK_BLOCKS:
                return
            from ops import invariants, kv_ops
            from ops.account_ops import get_account
            # Pull the exec layer's AGGREGATE owed-value figures from this box's exec node. Without it only
            # the L1 supply invariant can run — and the escrow checks (including the shielded one, the
            # whole point) would silently not execute. check_all reports those as skipped rather than
            # letting a bare ok=true imply they passed.
            acct = self._exec_get("/exec/accounting")
            exec_state = self._ExecView(acct) if acct else None
            ok, results = invariants.check_all(kv_ops.iter_accounts, kv_ops.totals_get(),
                                               get_account, exec_state)
            self.memserver.invariant_report = {"height": height, "ok": ok, "checks": results}
            if not ok:
                for r in results:
                    if not r.get("ok"):
                        self.logger.error(f"CONSERVATION INVARIANT VIOLATED at height {height}: {r}")
        except Exception as e:
            # A detector that takes the node down defeats its own purpose.
            self.logger.warning(f"invariant check skipped: {e}")

    def maybe_auto_collect(self):
        """AUTO-COLLECT (default on, memserver.auto_collect_dividend): once per epoch, sweep this node's
        accrued presence dividend — but only when the sweep is worth its fee. The LOCAL exec node is the
        accrual oracle: we read our exact accrued balance and only send the fee-burning `collect_dividend`
        blob once it reaches AUTO_COLLECT_MIN_RAW (10,000x the fee). The old path swept BLIND whenever
        `registered` was set — a fresh registrant (or an already-swept epoch) burned MIN_TX_FEE for the
        exec node to answer "skip: no accrued dividend". No local exec node -> never spend blind.

        Also AUTO-CLAIMS: `collect_dividend` only moves the accrual into a provable withdrawal — the coins
        land on L1 via a fee-exempt `dividend_withdraw` Merkle proof once the exec root SETTLES. The browser
        wallet auto-claims for its user (interface.js claimPendingDividends); a headless node previously
        never did, stranding every auto-collected sweep in pending forever. Claim first, then sweep, so one
        epoch's duty pass drains both sides. Keyed on the exec view, not the `registered` flag — a lapsed
        member with leftover accrual still gets swept. Best-effort; never raises into the core loop."""
        if not getattr(self.memserver, "auto_collect_dividend", True):
            return
        # NEVER while our consensus view is suspect: the min_block propagation guard below is computed
        # from OUR tip, and in emergency/recovery that tip is stale — min_block = stale_tip + 8 can
        # already be in the past network-wide, which is zero protection. A collect blob emitted mid
        # catch-up seeded fork h67088 (fork_diffs.jsonl #6, 2026-08-18) exactly this way. The sweep is
        # discretionary; it can always wait for the next healthy epoch.
        if self.memserver.emergency_mode:
            return
        try:
            epoch = epoch_of(self.memserver.latest_block["block_number"])
            if self.last_auto_collect_epoch == epoch:
                return
            self.last_auto_collect_epoch = epoch        # one probe per epoch, reachable or not
            d = self._exec_get(f"/exec/dividend?address={self.memserver.address}")
            if d is None:
                return                                  # no accrual oracle -> unknown amount -> don't burn a fee blind
            # dividend_withdraw lands FLEXIBLY (proof-gated, at-most-once) — a generous window so it doesn't
            # expire before inclusion and re-gossip-flood the network with "Target block too low".
            max_block = self.memserver.latest_block["block_number"] + TX_TARGET_MARGIN
            # (1) CLAIM collected-but-unclaimed withdrawals whose proof matches the SETTLED root (fee-exempt,
            # so always worth sending; an unsettled one just waits for a later epoch).
            pending = d.get("pending") or []
            if pending:
                from ops.settlement_ops import latest_settled
                _cur, settled_root = latest_settled()
                for w in pending:
                    pr = self._exec_get(f"/exec/dividend_proof?nonce={w['nonce']}")
                    if not pr or not settled_root or pr.get("state_root") != settled_root:
                        continue                        # proof must be against the SETTLED root; retry next epoch
                    tx = construct_dividend_withdraw_tx(
                        self.memserver.keydict, int(w["amount"]), str(w["nonce"]), pr["proof"], max_block,
                        min_block=self.memserver.latest_block["block_number"] + FLEX_TX_MIN_MARGIN)
                    _r = self.memserver.merge_transaction(tx, user_origin=True)
                    if isinstance(_r, dict) and _r.get("result"):
                        # the claim is what credits `balance`, so this is where auto-bond learns these coins
                        # are EARNINGS; a claim that never lands is caught by its balance guard and re-accrues
                        self.auto_bond_dividend += int(w["amount"])
                    self.logger.info(
                        f"Auto-collect: claimed settled dividend withdrawal of {w['amount']} raw "
                        f"(nonce {w['nonce']}, max_block {max_block})")
            # (1b) CLAIM the Stwo spend relay's fees (ops/stwo_relay.py): every relayed spend pays this node by an
            # unshield exit to its address, which only an `unshield` claim against the SETTLED root brings to L1.
            # Without this the relay pays MIN_TX_FEE per spend and never recovers it. Fee-exempt, so always worth
            # sending; capped per pass so a busy relay's backlog drains over epochs instead of flooding one block.
            # ITS OWN try: a relay-claim failure (an exec view in an odd shape, a KV read) must never cost the node its
            # dividend sweep below — the shared try used to skip the sweep on any error here (suite, 2026-10-12)
            try:
                self._claim_relay_unshields()
            except Exception as e:
                self.logger.info(f"Auto-collect: relay-fee claims skipped: {e}")
            # (2) SWEEP the accrued balance once it dwarfs the fee; below the floor it keeps accruing fee-free.
            accrued = int(d.get("accrued", 0))
            if accrued < AUTO_COLLECT_MIN_RAW:
                return
            # blob lands FLEXIBLY: min_block (tip + TX_INCLUSION_DELAY) guarantees it has gossiped to
            # every producer before any may include it (identical mempools -> identical blocks — the
            # fork/reorg guard), and the wider max gives it a real landing window past the delay.
            _tip = self.memserver.latest_block["block_number"]
            tx = construct_blob_tx(self.memserver.keydict, {"op": "collect_dividend"},
                                   _tip + TX_TARGET_MARGIN, MIN_TX_FEE,
                                   min_block=_tip + FLEX_TX_MIN_MARGIN)
            self.memserver.merge_transaction(tx, user_origin=True)
            self.logger.info(
                f"Auto-collect: swept presence dividend of {accrued} raw (fee {MIN_TX_FEE}, "
                f"window [{_tip + FLEX_TX_MIN_MARGIN}, {_tip + TX_TARGET_MARGIN}])")
        except Exception as e:
            self.logger.info(f"Auto-collect skipped: {e}")

    _RELAY_CLAIMS_PER_PASS = 8

    def _claim_relay_unshields(self):
        """Claim up to _RELAY_CLAIMS_PER_PASS of this node's settled unshield exits (the Stwo relay's fees). Called
        from maybe_auto_collect, inside its emergency-mode guard and its try. An exit whose proof is not against the
        settled root waits for a later epoch, exactly as the dividend claims above."""
        u = self._exec_get(f"/exec/unshields?addr={self.memserver.address}")
        # ONLY EXITS L1 HAS NOT RELEASED (loopback walk 2026-10-12): the exec node lists every exit it ever recorded — it
        # never learns that L1 claimed one — so taking the first 8 as-is re-sent eight refused claims forever once the
        # first eight were claimed, and the relay never recovered another fee. L1's own record decides: the burned
        # (addr, nonce) unshield nullifier the claim's validation checks (kv_ops.shield_nullifier_exists).
        me = self.memserver.address
        pending = [w for w in ((u or {}).get("unshields") or [])
                   if not kv_ops.shield_nullifier_exists(me, str(w.get("nonce")))]
        if not pending:
            return 0
        from ops.settlement_ops import latest_settled
        _cur, settled_root = latest_settled()
        if not settled_root:
            return 0
        tip = self.memserver.latest_block["block_number"]
        sent = 0
        for w in pending[:self._RELAY_CLAIMS_PER_PASS]:
            pr = self._exec_get(f"/exec/unshield_proof?nonce={w['nonce']}&root={settled_root}")
            if not pr or not pr.get("proof") or pr.get("addr") != self.memserver.address:
                continue
            # EXACT landing (unshield is not flexible): TX_INCLUSION_DELAY ahead, so it has gossiped to every
            # producer before its one block — the wallet's claimUnshields lands at tip + 8 the same way
            tx = construct_unshield_tx(self.memserver.keydict, int(pr["amount"]), str(pr["nonce"]), pr["proof"],
                                       tip + TX_INCLUSION_DELAY)
            if self.memserver.merge_transaction(tx, user_origin=True).get("result"):
                sent += 1
        if sent:
            self.logger.info(f"Auto-collect: claimed {sent} settled relay-fee unshield exit(s)")
        return sent

    def maybe_auto_vote(self):
        """AUTO-VOTE 'yes' on open treasury proposals paying a WHITELISTED recipient (memserver.auto_vote,
        allow-list memserver.auto_vote_allow, default config.CONFIG_DEFAULTS["auto_vote_allow"]: the operator's address and
        "faucet", the wallet's own shipped list — operator 2026-11-21). Throttled to once per epoch.

        WHY THE NODE AND NOT JUST THE WALLET: treasury quorum is counted in BONDED SHARES. The browser
        wallet has auto-voted since the feature shipped, but measured on betanet-2, 108 of 117 open miners
        hold ZERO shares — their votes count for nothing — while all 42 shares sit with 9 bonded node
        operators whose software never voted at all. Quorum is 28 of 42, so it was unreachable by
        construction: the treasury accumulated 109 NADO and paid out nothing, ever, because the only
        parties with weight had no way to say yes. Whitelisting is meaningless unless that side votes.

        SAFETY IS THE WHITELIST, NOT THE FLAG. A listed recipient is the only thing this will ever approve.
        The shipped default names the reserved `faucet` escrow and the operator's own address (the operator's
        decision, 2026-11-21); every other recipient is left to a human. A vote carries a
        small anti-spam fee, so this refuses to guess: it votes only on proposals it can see it has NOT
        already voted on, mirroring the wallet's `voted` rule (which is 'has cast a vote, yes OR no', so a
        deliberate `no` is never flipped to yes)."""
        if not getattr(self.memserver, "auto_vote", False):
            return
        allow = [a for a in (getattr(self.memserver, "auto_vote_allow", None) or [])]
        if not allow:
            return                                   # an empty list means "approve anything" — never here
        try:
            from ops import kv_ops
            from ops.transaction_ops import construct_treasury_vote_tx
            from ops.account_ops import get_bonded_registry
            epoch = epoch_of(self.memserver.latest_block["block_number"])
            if getattr(self, "last_auto_vote_epoch", None) == epoch:
                return
            self.last_auto_vote_epoch = epoch
            me = self.memserver.address
            if me not in get_bonded_registry():       # no shares -> our vote carries no weight; skip the fee
                return
            # NEVER SPEND MORE THAN THE NODE CAN AFFORD. A treasury vote carries MIN_TX_FEE, and this is the
            # only automated path that pays a fee without a value it is unlocking to compare against
            # (auto_bond and auto_collect each guard on AUTO_MIN_FEE_MULTIPLE x their own fee). Governance
            # participation has no per-tx payout, so the guard is the same dust floor applied to the
            # BALANCE: a node whose spendable balance is not worth many thousands of fees has no business
            # burning them on votes. Today every voter is far above this; it matters the day one is not.
            _bal = int((get_account(me) or {}).get("balance", 0))
            if _bal < AUTO_COLLECT_MIN_RAW or not auto_spend_allowed(_bal, MIN_TX_FEE):
                return
            # And bound a single pass: a burst of proposals must not drain a node in one epoch. Whatever is
            # left is picked up next epoch — votes are only refused, never lost.
            _budget = max(1, _bal // (MIN_TX_FEE * AUTO_MIN_FEE_MULTIPLE))
            _cast = 0
            h = self.memserver.latest_block["block_number"]
            for pid, spend in kv_ops.treasury_proposals_all():
                expiry = int(spend.get("expiry", 0))
                if h > expiry or kv_ops.treasury_executed_exists(pid):
                    continue                          # expired or already paid
                if str(spend.get("recipient", "")).lower() not in allow:
                    continue                          # not whitelisted -> a human decides
                if any(v.lower() == me.lower() for v in kv_ops.treasury_voters(pid)):
                    continue                          # already voted (yes OR no) -> never re-cast
                tx = construct_treasury_vote_tx(self.memserver.keydict, spend.get("recipient"),
                                                int(spend.get("amount", 0)), spend.get("memo", ""),
                                                spend.get("nonce"), h + RESERVED_TX_MARGIN,
                                                expiry, choice="yes")
                # INVARIANT: only a vote the pool TOOK is reported and counted; a refused one says why (until 2026-12-25
                # the log claimed YES for both, and the owner had no way to see that a vote never left the node).
                _r = self.memserver.merge_transaction(tx, user_origin=True)
                if not _r.get("result"):
                    self.logger.warning(f"Auto-vote: {pid[:12]}… not accepted by the pool: {_r.get('message')}")
                    continue
                self.logger.info(f"Auto-vote: YES on {pid[:12]}… → {spend.get('recipient')} "
                                 f"({int(spend.get('amount', 0)) / 1e10:.4f} NADO, whitelisted)")
                _cast += 1
                if _cast >= _budget:
                    self.logger.info(f"Auto-vote: fee budget reached ({_cast} this epoch); the rest wait "
                                     f"for the next one")
                    break
        except Exception as e:
            self.logger.info(f"Auto-vote skipped: {e}")

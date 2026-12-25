"""The TPM duties of the core loop: this node's own chip enrolment, and the challenges it answers for other machines.

A mixin of loops.core_loop.CoreClient, called once per new block by normal_mode, always on the core thread. Nothing here
decides whether a block is valid; the rules are ops/tpm_enrol.py and ops/transaction_ops.py. doc/device-attestation.md."""
import json
import secrets as _secrets
import time

from ops import faults, kv_ops
from ops.block_ops import get_block_hash_by_number
from ops.data_ops import get_home
from ops.files import write_json
from ops.tpm_enrol import enrol_window as _te_window
from ops.transaction_ops import construct_register_tx
from protocol import TX_INCLUSION_DELAY, RESERVED_TX_MARGIN, EPOCH_LENGTH, TX_LANDING_WINDOW


class TpmDuties:
    """See the module docstring. Uses self.memserver, self.logger and self.consensus of the CoreClient it is mixed into."""

    def _tpm_tx_pending(self, recipient, enrol_id=None):
        """True if our own message of this kind is already waiting in the pool. Without it the per-block
        pass mints a fresh duplicate (new nonce -> new txid) until the first copy is mined; the stragglers
        then fail validation inside later candidates and poison block production — the same failure
        _reserved_tx_pending exists to prevent, in a path that runs once per enrolment per block.

        enrol_id is None for `tpm_enrol`, and that is not laziness. An enrolment's id is DERIVED from its
        content (chain id, endorsement identity, key name) and is therefore not carried in the message, so
        there is no field to match on. Matching on recipient and sender alone is exact anyway: a node
        derives one endorsement identity and one attestation key from fixed templates, so it can only ever
        have one enrolment of its own in flight."""
        for tx in self.memserver.transaction_pool.copy():
            if tx.get("recipient") != recipient or tx.get("sender") != self.memserver.address:
                continue
            if enrol_id is None:
                return True
            if isinstance(tx.get("data"), dict) and tx["data"].get("id") == enrol_id:
                return True
        return False

    def _tpm_secrets_path(self):
        return f"{get_home()}/private/tpm_challenges.json"

    def _tpm_secrets_load(self):
        try:
            with open(self._tpm_secrets_path()) as f:
                return json.load(f)
        except (FileNotFoundError, ValueError):
            return {}                    # none stored yet, or not JSON: nothing in it could ever be revealed
        # INVARIANT: any other read error (no free descriptor, an I/O fault) RAISES. Read as "no secrets", the next
        # save would overwrite every secret this node still owes a reveal for; raising costs one pass.

    def _tpm_secrets_save(self, store):
        """Atomic replace. THE WRITE HAPPENS BEFORE THE CHALLENGE IS BROADCAST, never after: a challenger
        that publishes a blob and then loses its (secret, seed) can never reveal, and the enrolment it was
        drawn for is dead until it expires — the prover's chip did nothing wrong and has to start over with
        a new attestation key. Update waves restart the whole fleet routinely, so this is the ordinary case
        rather than a crash-only one (see memserver.randao_secrets for the same lesson)."""
        write_json(self._tpm_secrets_path(), store)

    # Cached chip identity: (ek_identity, ek_chain, aik_pub). Deriving an RSA-2048 primary takes SECONDS
    # on a real firmware TPM, and the self-enrolment check runs once per block — recomputing it every time
    # would spend more wall clock inside the chip than the node spends producing. Both primaries are
    # DERIVED from fixed templates, so the values never change for a given machine and a restart simply
    # pays for one recomputation.
    # INVARIANT: False ("this machine cannot enrol") is cached only for an ANSWER: no TPM, no certificate, no pinned
    # root. An error (the chip busy with another program, a kernel library mid-rebuild) is not one: cached as False it
    # kept the node from ever using its chip until a restart. It is retried, spaced, because each try can take seconds.
    _tpm_identity_cache = None

    def _tpm_open(self):
        """This machine's TPM, or None if it has none. The node has exactly ONE place that decides both
        questions, so there is exactly one thing for a test to substitute — tests/test_tpm_self_enrol.py
        drives a simulator through this and every other line of the self-enrolment path runs unchanged.

        Presence lives here rather than at the call sites because a check that consults the filesystem
        while the open goes through a hook is a seam that tests pass and production fails, or the
        reverse."""
        from ops.tpm_linux import LinuxTpm
        return LinuxTpm() if LinuxTpm.present() else None

    def _tpm_identity(self):
        """(endorsement identity, endorsement chain, attestation public area) for THIS machine, or None.

        None means this node cannot use the vendor-endorsed path, and the reasons are all legitimate: no
        TPM device, no endorsement certificate in NV, or a certificate that does not chain to a pinned
        silicon-vendor root. A machine whose chip no vendor vouched for MUST NOT enrol — without the
        vendor signature the whole design degrades to "some TPM somewhere said yes", which a software TPM
        says just as convincingly.
        """
        if self._tpm_identity_cache is not None:
            return self._tpm_identity_cache or None
        if time.monotonic() < getattr(self, "_tpm_identity_retry_at", 0):
            return None
        from ops.tpm_linux import ek_template, aik_template, RH_ENDORSEMENT
        from ops import attest_native
        tpm = handles = None
        try:
            tpm = self._tpm_open()
            if tpm is None:
                self._tpm_identity_cache = False        # no TPM: the overwhelmingly common case
                return None
            cert = tpm.ek_certificate()
            if not cert:
                self.logger.info("TPM present but holds no endorsement certificate — "
                                 "the vendor-endorsed path needs one and this node will not enrol")
                self._tpm_identity_cache = False
                return None
            # Client-supplied intermediates are only a routing hint (every link is verified and only
            # pinned roots are trust input), so offering whatever the chip also stores costs nothing and
            # rescues the common case where the leaf does not chain straight to the root.
            chain = [cert]
            for extra in (0x01C00100, 0x01C00101, 0x01C00102):
                nv = tpm.nv_read_public(extra)
                if nv and nv[1]:
                    try:
                        chain.append(tpm.nv_read(extra, nv[1]))
                    except Exception:
                        pass
            now = int(self.memserver.latest_block.get("block_timestamp") or time.time())
            verdict = attest_native.verify_ek(chain, now)
            # the roots consensus will judge this node's enrolment by (ek_roots_at the next block) — the base set
            # alone refused Intel V2-root chips here too (protocol.py "ENROLMENT TRUSTS THE ROOTS IN FORCE")
            from protocol import ek_roots_at
            _nxt = int(self.memserver.latest_block.get("block_number") or 0) + 1
            if not (verdict.get("ok") and verdict.get("root_sha256") in ek_roots_at(_nxt)):
                self.logger.warning(
                    f"endorsement certificate does not chain to a pinned vendor root "
                    f"({verdict.get('reason') or verdict.get('root_sha256')}) — this node will not enrol")
                self._tpm_identity_cache = False
                return None
            handles = []
            _h, _pub, _ = tpm.create_primary(RH_ENDORSEMENT, ek_template())
            handles.append(_h)
            aik_h, aik_pub, _ = tpm.create_primary(RH_ENDORSEMENT, aik_template())
            handles.append(aik_h)
            self._tpm_identity_cache = (str(verdict["identity"]), chain, aik_pub)
            self.logger.info(f"TPM ready: endorsement identity {verdict['identity'][:16]}… "
                             f"({verdict.get('manufacturer')})")
            return self._tpm_identity_cache
        except Exception as e:
            self.logger.warning(f"could not read this machine's TPM identity: {e}")
            wait = self._tpm_identity_wait = min(2 * getattr(self, "_tpm_identity_wait", 300), 6 * 3600)   # 10 min to 6 h
            self._tpm_identity_retry_at = time.monotonic() + wait
            return None
        finally:
            if tpm is not None:
                for h in (handles or []):
                    tpm.flush(h)
                tpm.close()

    def maybe_tpm_self_enrol(self):
        """ENROL THIS MACHINE'S OWN CHIP, AND KEEP ITS REGISTRATION ALIVE
        (doc/tpm-attestation-without-a-ca.md).

        A node with a vendor-certified TPM attests ITSELF: no operator, no browser, no human tap. That is
        the point of the whole path — a headless Linux machine has never had a way to attest, and the
        WebAuthn ceremony it would otherwise need cannot be automated by design.

        One step per block, driven entirely by chain state and the chip. Nothing is persisted locally,
        because both primaries are DERIVED from fixed templates: the same machine recomputes the same
        endorsement identity and the same attestation key after any restart, so its enrolment id is
        recoverable from public data alone.

            no record          -> publish the endorsement chain and the attestation public area
            open, all answered -> activate every challenge in the chip, publish the commitment
            proven             -> register with a fresh certify, and renew before the lease lapses

        Best-effort; never raises."""
        try:
            from protocol import CHAIN_ID, POSW_ANCHOR_OFFSET
            from ops import tpm_enrol as _te, tpm_aik
            from ops.transaction_ops import construct_tpm_tx, register_device_challenge
            tip = self.memserver.latest_block["block_number"]
            if tip < 1:                     # the enrolment rule holds from block 1 (gen 25's DEVICE_ATTEST_EK_HEIGHT)
                return
            ident = self._tpm_identity()
            if not ident:
                return
            ek_id, chain, aik_pub = ident
            me = self.memserver.address
            min_block = tip + TX_INCLUSION_DELAY
            # OUR RECORD MAY SIT UNDER EITHER FORM OF ITS ID across TPM_ENROL_OPENER_HEIGHT: one opened below the height
            # keeps the id without its opener, one opened from it carries ours (ops/tpm_enrol.enrol_id_for). Read the form
            # the next block would derive first, then the other; a record found under either is ours to answer only if we
            # opened it (the owner check below the opener form is the chain's own).
            _name = _te.aik_name_hex(aik_pub)
            eid, rec = None, None
            for _cand in dict.fromkeys((_te.enrol_id_for(CHAIN_ID, ek_id, _name, me, min_block),
                                        _te.enrol_id(CHAIN_ID, ek_id, _name))):
                _r = kv_ops.tpm_enrol_get(_cand)
                if eid is None or (rec is None and _r is not None and str(_r.get("owner")) == str(me)):
                    eid, rec = _cand, _r

            if rec is None:
                if self._tpm_tx_pending("tpm_enrol"):
                    return
                data = {"ek": [c.hex() for c in chain], "pub": aik_pub.hex()}
                tx = construct_tpm_tx(self.memserver.keydict, "tpm_enrol", data,
                                      min_block + 4, min_block=min_block)
                if self.memserver.merge_transaction(tx, user_origin=True).get("result"):
                    self.logger.info(f"TPM self-enrolment {eid[:12]}…: published our endorsement chain")
                return

            if rec["state"] == "open":
                blobs = {b[0]: b for b in (rec.get("blobs") or [])}
                # A DELAYED DRAW HAS NO CHALLENGERS YET (ops/tpm_enrol "COMMIT, THEN DRAW"), and no blobs equals no
                # challengers — without this the node would commit to nothing before anyone was drawn.
                # INVARIANT: never commit against an empty set; consensus refuses it (tpm_enrol.apply_commit).
                if not rec.get("challengers"):
                    return                      # the set is drawn, and written, by the first challenge
                if set(blobs) != set(rec["challengers"]):
                    return                      # still waiting for the drawn challengers
                if self._tpm_tx_pending("tpm_commit", eid):
                    return
                secrets = self._tpm_activate_all(rec, blobs)
                if secrets is None:
                    return
                data = {"id": eid, "commit": tpm_aik.credential_commitment(secrets)}
                # SAME CLAMP AS THE CHALLENGER PATH. The enrolment deadline can be hundreds of blocks
                # past the tip and the mempool refuses anything beyond tip + TX_LANDING_WINDOW, so an
                # unclamped commitment is rejected with "Target block too high" — stalling the node's
                # own enrolment at exactly the step after it has already done the hard part.
                _expiry = int(rec["h"]) + _te_window(rec["h"]) - 1
                tx = construct_tpm_tx(self.memserver.keydict, "tpm_commit", data,
                                      min(_expiry, tip + TX_LANDING_WINDOW - RESERVED_TX_MARGIN),
                                      min_block=min_block)
                if self.memserver.merge_transaction(tx, user_origin=True).get("result"):
                    self.logger.info(f"TPM self-enrolment {eid[:12]}…: our chip opened every challenge")
                return

            if rec["state"] != "proven":
                return                          # committed; the challengers reveal next

            # PROVEN: register, and renew one epoch before the lease lapses rather than after. A lapsed
            # lease drops this identity out of the registry until the next register lands, and the
            # renewal costs one fee-exempt transaction.
            epoch_now = tip // EPOCH_LENGTH
            last = kv_ops.recert_latest(me)
            if last >= 0 and epoch_now < last + kv_ops.lease_of(me, last) - 1:      # this identity's own grant
                return
            if last >= epoch_now:
                return                          # one register per epoch
            for t in self.memserver.transaction_pool.copy():
                if t.get("recipient") == "register" and t.get("sender") == me:
                    return
            max_block = min_block + 4
            anchor = get_block_hash_by_number(max(0, max_block - POSW_ANCHOR_OFFSET))
            if not anchor:
                return
            challenge = register_device_challenge(me, anchor, max_block)
            certified = self._tpm_certify(challenge)
            if certified is None:
                return
            cert_info, sig = certified
            device = {"ek": ek_id, "id": eid, "certinfo": cert_info.hex(), "sig": sig.hex()}
            tx = construct_register_tx(self.memserver.keydict, max_block, device=device)
            if self.memserver.merge_transaction(tx, user_origin=True).get("result"):
                self.logger.info(f"TPM registration: certified by our own chip for epoch {epoch_now}")
        except Exception as e:
            self.logger.error(f"TPM self-enrolment failed: {e}")

    def _tpm_activate_all(self, rec, blobs):
        """Open every drawn challenger's credential inside the chip and return the concatenated secrets in
        challenger order, or None if any of them will not open.

        THE CONCATENATION ORDER IS CONSENSUS, not a local choice: apply_reveal checks the commitment
        against the secrets sorted by challenger, so committing to any other order fails at the last
        reveal and wastes the whole enrolment."""
        from ops.tpm_linux import ek_template, aik_template, RH_ENDORSEMENT
        tpm = handles = None
        try:
            tpm = self._tpm_open()
            if tpm is None:
                return None
            handles = []
            ek_h, _p, _ = tpm.create_primary(RH_ENDORSEMENT, ek_template())
            handles.append(ek_h)
            aik_h, _p2, _ = tpm.create_primary(RH_ENDORSEMENT, aik_template())
            handles.append(aik_h)
            out = b""
            for challenger in sorted(blobs):
                blob = bytes.fromhex(blobs[challenger][1])
                enc = bytes.fromhex(blobs[challenger][2])
                sess = tpm.start_policy_session()
                try:
                    tpm.policy_secret_endorsement(sess)
                    out += tpm.activate_credential(aik_h, ek_h, sess, blob, enc)
                finally:
                    tpm.flush(sess)
            return out
        except Exception as e:
            self.logger.warning(f"the chip could not open a challenge: {e}")
            return None
        finally:
            if tpm is not None:
                for h in (handles or []):
                    tpm.flush(h)
                tpm.close()

    def _tpm_certify(self, challenge):
        """A fresh TPM2_Certify over this block's challenge, under the enrolled attestation key."""
        from ops.tpm_linux import aik_template, RH_ENDORSEMENT
        tpm = handles = None
        try:
            tpm = self._tpm_open()
            if tpm is None:
                return None
            handles = []
            aik_h, _p, _ = tpm.create_primary(RH_ENDORSEMENT, aik_template())
            handles.append(aik_h)
            return tpm.certify(aik_h, aik_h, challenge)
        except Exception as e:
            self.logger.warning(f"the chip could not certify: {e}")
            return None
        finally:
            if tpm is not None:
                for h in (handles or []):
                    tpm.flush(h)
                tpm.close()

    def maybe_tpm_ready(self):
        """ANNOUNCE THAT THIS NODE WILL ANSWER CHALLENGES (the tpm_ready transaction).

        The draw has to choose challengers from somewhere, and every on-chain signal it used before was a
        proxy for the wrong thing: bonded stake measures capital, block production measures winning a
        draw, and an FFG duty measures being a bonded participant — which a WALLET that mines is, while
        running no daemon and no challenger loop. A mining wallet was drawn for a stranger's enrolment
        and could never answer.

        So a node says so itself. One zero-amount message, re-sent while it keeps running, and the draw
        prefers addresses that have volunteered. Opt out with `"challenger": false` in config.json: the
        node stops announcing and drops out of the pool when the window lapses."""
        from protocol import DEVICE_ATTEST_EK_READY_EVERY, TX_LANDING_WINDOW, RESERVED_TX_MARGIN
        from ops.transaction_ops import construct_tpm_tx
        try:
            if not self.memserver.config.get("challenger", True):
                return
            tip = int((self.memserver.latest_block or {}).get("block_number") or 0)
            if tip < 1:                     # tpm_ready is valid from block 1 (gen 25's DEVICE_ATTEST_EK_READY_HEIGHT)
                return
            if tip - getattr(self, "_tpm_ready_at", -10 ** 9) < DEVICE_ATTEST_EK_READY_EVERY:
                return
            # no enrol id: an announcement carries none (its data is ""), and asked for one this never matched, so every
            # restart sent a second announcement while the first still waited in the pool
            if self._tpm_tx_pending("tpm_ready"):
                return
            # A VOLUNTEER HAS STAKE (protocol.py "NO FREE REPEATABLE TRANSACTIONS"): only a bonded account may announce,
            # so an unbonded node stays quiet instead of logging a refusal every interval. It rejoins by bonding B_MIN.
            # (tip >= 1 here, so the next block is >= 2: the rule always applies.)
            from protocol import B_MIN
            from ops.account_ops import get_account
            # (not `_me`: that name is reserved for own-ip SETS, which tests/test_own_ips_and_sync_corrob.py audits)
            _my_acct = get_account(self.memserver.keydict["address"], create_on_error=False) or {}
            if int(_my_acct.get("bonded") or 0) < B_MIN:
                return
            # AN INCLUSION DELAY, SIGNED (2026-09-17). tpm_ready lands FLEXIBLY (block_ops._lands_flexibly: it is
            # not in the exact-landing set), so without min_block it was eligible the instant it existed: the
            # canonical block at the split height carried an announcement created 1-3 s before the block —
            # whoever had it built it in, whoever had not built without, and every node assembles every block.
            # 63 of the relay's 86 split differences in one day were exactly this. min_block is in the signed
            # body, so every node holds the announcement out until the same height (TX_INCLUSION_DELAY, the
            # duty's own delay: ~55 s of gossip for a message nobody is waiting for). One that is late anyway waits
            # for its next slot at every node (block_ops.lands_in_slot).
            from protocol import TX_INCLUSION_DELAY
            tx = construct_tpm_tx(self.memserver.keydict, "tpm_ready", "",
                                  tip + TX_LANDING_WINDOW - RESERVED_TX_MARGIN,
                                  min_block=tip + TX_INCLUSION_DELAY)
            result = self.memserver.merge_transaction(tx, user_origin=True)
            if result and result.get("result"):
                # Only mark it sent when it was ACCEPTED, or a refusal silences this node for the whole
                # interval and it quietly drops out of the pool it thinks it is in.
                self._tpm_ready_at = tip
                self.logger.info("announced this node as a TPM enrolment challenger")
            else:
                self.logger.warning(f"challenger announcement refused: {(result or {}).get('message')}")
        except Exception as e:
            self.logger.error(f"challenger announcement failed: {type(e).__name__}: {e}")

    def maybe_tpm_challenge(self):
        """CHALLENGE THE ENROLMENTS THIS NODE WAS DRAWN FOR (doc/tpm-attestation-without-a-ca.md).

        A machine proves it holds a vendor-certified TPM by opening a credential this node seals to its
        endorsement key. We are one of DEVICE_ATTEST_EK_CHALLENGERS drawn for that enrolment — drawn, never
        chosen by the prover, because a prover that picks its own challengers picks parties that will leak
        the secret to it. Forgery needs ALL of us to collude.

        WITHOUT THIS LOOP THE WHOLE PATH IS DEAD. The consensus rule accepts a completed enrolment, but an
        enrolment only completes if the drawn challengers answer it; an unanswered one sits until
        DEVICE_ATTEST_EK_ENROL_SHORT passes and expires. Every bonded node runs this, which is what makes
        the challenger set something the network supplies rather than a service someone operates.

        ORDERING IS ENFORCED BY CONSENSUS, NOT BY US: apply_challenge/apply_reveal refuse anything that does
        not land strictly after the message it answers, so a badly-timed broadcast is rejected rather than
        silently weakening the proof. What we must get right locally is never revealing before the prover's
        commitment is ON CHAIN — which is why the reveal branch keys on the record's own state.

        Best-effort; never raises."""
        try:
            tip = self.memserver.latest_block["block_number"]
            if tip < 1:                     # the enrolment rule holds from block 1 (gen 25's DEVICE_ATTEST_EK_HEIGHT)
                return
            me = self.memserver.address
            # NO ELIGIBILITY TEST HERE. The draw decides who may answer, and the only membership question
            # is whether THIS enrolment drew us — which is checked per record below. There used to be a
            # bonded-registry gate, left over from when the draw was stake-weighted, and it silently
            # skipped every enrolment on a node that had been drawn as a PRODUCER without being bonded.
            # The first real enrolment on this chain sat with zero challenges for 107 blocks because of
            # it: the draw named three producers and the loop asked a different question.
            # tip=: EXPIRED incomplete rows are never collected, and counted against the scan's limit they hid
            # fresh enrolments from every challenger (kv_ops.tpm_enrols_live). Keep the tip here.
            # limit=None: ANY cap hides the records past it from every challenger (see tpm_enrols_live)
            live = kv_ops.tpm_enrols_live(limit=None, tip=tip)
            # WHAT THIS DUTY LAST DID, READABLE FROM OUTSIDE. A duty that catches its own exceptions so it
            # cannot stop block production is a duty that fails invisibly, and the only place the reason
            # lands is a log file on a machine somebody else operates. The first real enrolment on this
            # chain sat unanswered while three nodes were, as far as anyone could tell from the network,
            # simply choosing not to answer.
            self.memserver.tpm_duty = f"live={len(live)}"
            if not live:
                # No enrolment is in progress, so every secret we are still holding belongs to one that
                # finished or expired. This is the only moment that fact is knowable for free.
                self.maybe_tpm_prune_secrets(tip)
                return
            store = self._tpm_secrets_load()
            # THE SET A RECORD NAMES MAY NOT BE WRITTEN YET. An enrolment is stored
            # with no challengers and its set is drawn from its draw epoch on — by the very challenge we are about to
            # send. So membership is asked of the draw (tpm_drawn_challengers: the stored set, or the pure draw once
            # the epoch has come), never of the stored field alone, or nobody would ever answer a delayed enrolment.
            # INVARIANT: ask at the TIP, the height the mempool admits at; the challenge then lands after draw_opens.
            from ops.transaction_ops import tpm_drawn_challengers

            def _drawn(r):
                try:
                    return tpm_drawn_challengers(r, tip) or []
                except Exception:
                    faults.note()
                    return []               # a window this node cannot read yet: skip, the next pass retries
            drawn_of = {e: _drawn(r) for e, r in live}
            mine_count = sum(1 for e, _r in live if me in drawn_of[e])
            self.memserver.tpm_duty = f"live={len(live)} drawn_for={mine_count}"
            for eid, rec in live:
                if me not in drawn_of[eid]:
                    continue
                # INVARIANT: one record's failure is that record's own. With a single handler around the whole loop, one
                # record that raised here kept every later one unanswered, on every pass, until it expired.
                try:
                    self._tpm_answer(eid, rec, tip, store)
                except Exception as e:
                    self._tpm_duty_failed(e, eid)
        except Exception as e:
            self._tpm_duty_failed(e)

    def _tpm_duty_failed(self, e, eid=""):
        import traceback
        self.memserver.tpm_duty = f"FAILED {eid[:8]} {type(e).__name__}: {str(e)[:120]}"
        self.logger.error(f"TPM challenge duty failed {eid[:12]}: {type(e).__name__}: {e}\n" + traceback.format_exc())

    def _tpm_answer(self, eid, rec, tip, store):
        """Send the one message this node owes enrolment `eid` now, if any. The caller has checked that it was drawn."""
        from ops.tpm_aik import make_credential
        from ops.transaction_ops import construct_tpm_tx, tpm_duty_bounds
        me = self.memserver.address
        # THE DEADLINE IS THE ENROLMENT'S, THE WINDOW IS THE MEMPOOL'S, AND max_block MUST RESPECT
        # BOTH. Setting it to the enrolment's expiry alone put it up to 719 blocks ahead of the
        # tip, and the mempool refuses anything beyond tip + TX_LANDING_WINDOW — so every drawn
        # challenger's answer was rejected with "Target block too high" and the enrolment sat at
        # 0/3 looking exactly like nobody had been drawn. Clamp to the window, keeping a margin
        # so the tx does not expire while it waits for inclusion.
        # ONE DEFINITION (transaction_ops.tpm_duty_bounds): /tpm_duty tells a wallet challenger the same
        # window. INVARIANT: never re-inline this arithmetic here — two copies drift.
        min_block, max_block = tpm_duty_bounds(rec, tip)
        if min_block > max_block:
            return                # this enrolment expires before anything we send could land
        mine = store.get(eid)
        if rec["state"] == "open":
            if any(b[0] == me for b in (rec.get("blobs") or [])):
                return            # our challenge is already on chain
            if self._tpm_tx_pending("tpm_challenge", eid):
                return
            if mine is None:
                secret, seed = _secrets.token_bytes(32), _secrets.token_bytes(32)
                store[eid] = mine = {"secret": secret.hex(), "seed": seed.hex()}
                self._tpm_secrets_save(store)      # BEFORE the broadcast, see _tpm_secrets_save
            blob, enc = make_credential(bytes.fromhex(rec["ekpub"]),
                                        bytes.fromhex(rec["name"]),
                                        bytes.fromhex(mine["secret"]),
                                        seed=bytes.fromhex(mine["seed"]))
            data = {"id": eid, "blob": blob.hex(), "enc": enc.hex()}
            tx = construct_tpm_tx(self.memserver.keydict, "tpm_challenge", data,
                                  max_block, min_block=min_block)
        elif rec["state"] == "commit":
            if any(r[0] == me for r in (rec.get("reveals") or [])):
                return            # already revealed
            if mine is None:
                return            # we never challenged this one, or lost the secret
            if self._tpm_tx_pending("tpm_reveal", eid):
                return
            data = {"id": eid, "secret": mine["secret"], "seed": mine["seed"]}
            tx = construct_tpm_tx(self.memserver.keydict, "tpm_reveal", data,
                                  max_block, min_block=min_block)
        else:
            return
        result = self.memserver.merge_transaction(tx, user_origin=True)
        ok = bool(result and result.get("result"))
        self.memserver.tpm_duty = (f"sent {tx['recipient']} for {eid[:8]}" if ok
                                   else f"REFUSED {tx['recipient']}: "
                                        f"{(result or {}).get('message')}")
        if ok:
            self.logger.info(f"TPM enrolment {eid[:12]}…: sent {tx['recipient']}")
        else:
            self.logger.warning(f"TPM enrolment {eid[:12]}…: {tx['recipient']} refused: "
                                f"{(result or {}).get('message')}")
        # ONE MESSAGE PER ENROLMENT PER PASS — not one message per pass in total. This was a bare
        # `return`, which meant a node drawn for two live enrolments advanced only the FIRST one
        # each block and starved the other: measured on the live chain, two challengers answered
        # at +9 blocks while the third took +91, because that node was busy walking the other
        # enrolment. The record then ran out of window with its last reveal still in flight, at
        # +164 of 180, after the chip had already opened all three credentials.
        #
        # Continuing is safe because the pacing that matters is PER RECORD: consensus refuses any
        # message that does not land strictly after the one it answers, so a record still advances
        # at most one step per block. Two different records share no ordering constraint, and
        # sending both in one pass costs one transaction each.

    def maybe_tpm_prune_secrets(self, tip=None):
        """Forget the secrets of enrolments that are finished or gone. A challenger's secret is worthless
        once revealed, but keeping every one forever turns a small private file into an unbounded one.
        EXPIRED counts as gone: an incomplete row is never collected from the chain, so "still open/commit"
        alone kept an expired enrolment's secret forever. With `tip`, an open/commit record past its window
        (tip >= h + enrol_window(h), as tpm_enrols_live) is pruned too."""
        def _wanted(rec):
            if (rec or {}).get("state") not in ("open", "commit"):
                return False
            return tip is None or int(tip) < int(rec["h"]) + _te_window(int(rec["h"]))
        try:
            store = self._tpm_secrets_load()
            if not store:
                return
            keep = {eid: v for eid, v in store.items() if _wanted(kv_ops.tpm_enrol_get(eid))}
            if len(keep) != len(store):
                self._tpm_secrets_save(keep)
        except Exception as e:
            self.logger.warning(f"could not prune TPM challenge secrets: {e}")

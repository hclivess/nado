import json
import threading

from ops import kv_ops
from protocol import B_MIN, EPOCH_LENGTH, DEVICE_GROUP_CAP_HEIGHT, device_group_of, group_cap_live, device_kind, fidelity_step, key_seasoning, kind_cap_live, lease_epochs_for, LEASE_EPOCHS_MAX, SLASH_BOND_PENALTY, BOND_UNLOCK_DELAY, BRIDGE_ESCROW, FAUCET_ESCROW, DIVIDEND_POOL, HTLC_ESCROW, SHIELD_ESCROW, HOLD_ESCROW

# Account state lives in the schemaless `accounts` sub-DB as a msgpack document keyed by address
# (see ops/kv_ops.py). Missing fields default to 0 on read, so adding a field (as we did with
# registered/fidelity) needs NO migration. All key-encoding + (de)serialization is in kv_ops; this
# module keeps the SAME public signatures the old SQLite version exposed, so core_loop / handlers
# are untouched.


def get_account(address, create_on_error=True):
    """Return all account information if the account exists, else (create_on_error) a zero doc.

    Reading no longer PERSISTS an empty row: auto-creating zero rows on a read made the persisted
    account set depend on read traffic (non-deterministic across nodes). Write paths
    (change_balance/change_bonded/...) create the doc as needed, so a zero doc reads identically to
    an absent one (every field defaults to 0)."""
    account = kv_ops.get_account(address)
    if account is not None:
        return account
    if create_on_error:
        return {"address": address, "balance": 0, "produced": 0,
                "bonded": 0, "registered": 0, "fidelity": 0}
    return None


def reflect_transaction(transaction, logger, block_height=None, revert=False):
    """Apply — or with revert=True EXACTLY undo — one transaction's state effects. This is the
    single state-transition dispatcher, keyed on the reserved recipient name (bond/unbond/withdraw,
    register, msgkey, slash, attest, commit/reveal, alias, blob, settle, bridge*, shield/unshield,
    htlc_*, dividend_withdraw, treasury_*), defaulting to an ordinary alias-resolved transfer.

    Runs INSIDE the incorporate/rollback write txn with all semantic checks already done by
    validate_transaction — reflect only mutates. Every branch must hold two invariants:
    DETERMINISM (same committed parent state -> same mutations on every node) and REVERT SYMMETRY
    (rollback must restore byte-identical state — which is why overwriting ops like msgkey,
    bond_since and treasury_vote stash the PRIOR value keyed by txid instead of naively deleting).
    Fees are ALWAYS debited from the sender and DESTROYED — credited to no one, counted into
    totals.fees (shrinking supply) and into the header cumulative_fees counter."""
    # Fee is ALWAYS debited from the sender.
    # The fee is destroyed (credited to no one); it is counted into totals.fees and subtracted
    # from supply, and it drives the elastic block reward via the header cumulative_fees counter.
    sender = transaction["sender"]
    recipient = transaction["recipient"]
    amount = transaction["amount"]
    fee = transaction["fee"]

    # --- mining stake transactions (S4): move coins between spendable balance and `bonded` ---
    if recipient == "bond":
        # lock `amount` of spendable balance into bonded stake; fee is burned (destroyed)
        change_balance(address=sender, amount=-(amount + fee), logger=logger, revert=revert)
        change_bonded(address=sender, amount=amount, logger=logger, revert=revert)
        # stake-weighted bond age for the producer-selection ramp (anti-sudden-whale); revert-exact by txid
        apply_bond_since(sender, amount, block_height, transaction["txid"], revert=revert)
        return
    if recipient == "unbond" and is_unbond_cancel(transaction, block_height):
        # TAKE AN UNBOND BACK (protocol.py "AN UNBOND STOPS EARNING AT ONCE"): the pending request is deleted and the
        # stake simply stays bonded — `bonded` and the bond age were never touched by the request, so nothing else
        # moves. The fee is burned like any fee. Revert re-puts the record from the tx's own data, which validation
        # required to equal the pending record byte for byte (the withdraw pattern), so a rollback is exact.
        # INVARIANT: this branch must stay keyed on the HEIGHT as well as the data (is_unbond_cancel): below
        # UNBOND_STOPS_EARNING_HEIGHT an unbond whose data said "cancel" was an ordinary unbond and must replay as one.
        data = transaction["data"]
        change_balance(address=sender, amount=-fee, logger=logger, revert=revert)
        if revert:
            kv_ops.unbond_put(sender, int(data["amount"]), int(data["release_block"]))
        else:
            kv_ops.unbond_del(sender)
        return
    if recipient == "unbond":
        # UNBOND DELAY: unbond is now a REQUEST, not an instant release. The `amount` STAYS in `bonded`
        # (still slashable AND still selection-weighted) and a release_block = block_height +
        # BOND_UNLOCK_DELAY is recorded; only a matured `withdraw` moves it to spendable balance. This
        # stops a caught equivocator from yanking stake out in the same block to dodge the slash.
        # Fee-exempt (validation enforces fee==0); one pending unbond per address.
        if revert:
            kv_ops.unbond_del(sender)
        else:
            kv_ops.unbond_put(sender, amount, block_height + BOND_UNLOCK_DELAY)
        return
    if recipient == "withdraw":
        # claim a MATURED unbond: move `amount` from bonded -> spendable balance. The tx data carries
        # {amount, release_block} (self-describing), so revert exactly restores the pending entry.
        data = transaction.get("data") or {}
        amt = int(data["amount"])
        change_bonded(address=sender, amount=-amt, logger=logger, revert=revert)
        change_balance(address=sender, amount=amt, logger=logger, revert=revert)
        if revert:
            kv_ops.unbond_put(sender, amt, int(data["release_block"]))
        else:
            kv_ops.unbond_del(sender)
        return

    # --- OPEN-lane mining transactions (S4 two-lane): fee-EXEMPT, no coin movement ---
    # These let a zero-coin identity mine: `register` (one-time, PoW-gated in validation) flips the
    # registered flag; `heartbeat` (one per epoch) records presence + bumps fidelity. Neither moves
    # balance or charges a fee (a 0-balance address could not pay one) — validation enforces fee==0.
    if recipient == "register":
        # ONE DEVICE, ONE IDENTITY: the register's device certificate is bound to the sender. Derived HERE from the tx
        # bytes (validation already accepted them), so apply and revert see the same key. The device gates of gen 25
        # (DEVICE_BIND_HEIGHT, _STRICT_, _PERMANENT_, DEVICE_REBIND_INSTANT_HEIGHT) were all 1 from gen 26 and are
        # deleted: apply runs only for a block's own transactions and genesis carries none, so block_height >= 1 here
        # and every one of them held — and so did gen 27's DEVICE_BIND_CANONICAL_HEIGHT (1 from gen 28, deleted after the
        # betanet-9 reroll). (block_height None raises at apply_register's epoch below, as it always did.)
        from protocol import DEVICE_BIND_MAX_CERT_SECS, permanent_classes_at
        device_key, permanent, legacy_key, cert_key = None, False, None, None
        # BINDING MODES (doc/device-attestation.md §"Binding modes"): a register with NO statement is a hardware
        # identity's statement-free presence renewal (validation admitted it only because devbind[devkey] points back at
        # the sender) — it writes nothing to devbind. A statement from a permanent class binds for life. Same parse as
        # validation (strict), at the block's own height.
        has_device = isinstance(transaction.get("device"), dict)
        # a SIGNATURE RENEWAL (transaction_ops.is_assert_device) carries no certificate: it binds nothing and stamps
        # nothing, like a statement-free renewal — the lease grant it writes is by the class already on the account
        from ops.transaction_ops import is_assert_device as _is_assert
        if _is_assert(transaction.get("device")):
            has_device = False
        elif has_device:
            from ops.device_attest import device_binding_key
            # canonical: keyed on the certificate's SIGNED part (protocol.py "ONE DEVICE, ONE IDENTITY — FOR REAL")
            # same parse as validation, at the block's own height: from ANDROID_APP_DEVICE_HEIGHT a NADO-app statement
            # binds on the phone id it attests (protocol.py "ONE PHONE, ONE IDENTITY, IN EVERY PROFILE")
            from protocol import android_device_apps_at
            device_key = device_binding_key(transaction.get("device") or {}, DEVICE_BIND_MAX_CERT_SECS,
                                            strict=True, canonical=True, device_apps=android_device_apps_at(block_height))
            # THE SAME DEVICE UNDER ITS OLD RAW-BYTES KEY: a device bound on betanet-8 below block 19800 sits in devbind
            # under sha256(raw certificate), and the reroll carried those rows into betanet-9 verbatim. Its canonical key
            # is new to the table, so without this lookup the switch would let every such device back one more identity.
            # apply_register evicts what the legacy row backs. INVARIANT: keep this lookup while any carried raw-bytes
            # row can exist — deleting it hands each such device a second identity.
            _lk = device_binding_key(transaction.get("device") or {}, DEVICE_BIND_MAX_CERT_SECS, strict=True)
            legacy_key = _lk if _lk != device_key else None
            # permanent_classes_at(height), the same call as validation
            permanent = device_key.split(":", 1)[0] in permanent_classes_at(block_height)
            # THE SAME PHONE UNDER ITS CERTIFICATE KEY (protocol.PHONE_KEY_SEASON_HEIGHT): a NADO-app statement keyed
            # on its phone id also names the certificate key it bound under before ANDROID_APP_DEVICE_HEIGHT; when that
            # is the identity's current device, the move to the phone-id key is the same phone and starts no season.
            from protocol import PHONE_KEY_SEASON_HEIGHT
            if int(block_height) >= PHONE_KEY_SEASON_HEIGHT and device_key.startswith("android-key:"):
                _ck = device_binding_key(transaction.get("device") or {}, DEVICE_BIND_MAX_CERT_SECS, strict=True,
                                         canonical=True, device_apps=())
                cert_key = _ck if _ck != device_key else None
        # THE CREDENTIAL, from the tx bytes: the COSE public key inside the statement's authenticator data becomes the
        # account's `devcred`, which a later signature renewal is verified against. Pure in the bytes every node holds, so
        # apply stamps the identical value everywhere; None for shapes with no WebAuthn credential.
        cred_pub = None
        if device_key and not revert:
            from ops.device_attest import credential_public_key
            cred_pub = credential_public_key(transaction.get("device") or {})
        # THE CERTIFICATE GROUP (protocol.DEVICE_GROUP_CAP_HEIGHT), from the same bytes; a chip's register names its
        # enrolment, whose record holds the manufacturer validation read from the vendor's certificate.
        group = None
        if device_key and not revert and int(block_height) >= DEVICE_GROUP_CAP_HEIGHT:
            from ops.device_attest import device_group
            _dev = transaction.get("device") or {}
            _enrolled = kv_ops.tpm_enrol_get(str(_dev["id"])) if "att" not in _dev and _dev.get("id") else None
            group = device_group(_dev, (_enrolled or {}).get("mfr"))
        # REFERRAL LINK (protocol.py "REFERRALS"): judged BEFORE apply_register writes the recert and stamps the device,
        # because "first" is a statement about the state this tx found. Revert deletes the row only when it was written
        # by THIS block (the stored height names it), so a rollback is the exact inverse.
        if revert:
            _link = kv_ops.referral_get(sender)
            if _link is not None and _link[1] == int(block_height):
                kv_ops.referral_del(sender)
        else:
            _ref = referral_to_write(transaction, block_height, device_key, legacy_key)
        apply_register(address=sender, epoch=(block_height // EPOCH_LENGTH), logger=logger, revert=revert,
                       device_key=device_key, permanent=permanent, cred_pub=cred_pub, legacy_key=legacy_key,
                       height=block_height, cert_key=cert_key, group=group)
        if not revert and _ref:
            kv_ops.referral_set(sender, _ref, int(block_height))
        return

    # --- ON-CHAIN MESSAGING KEY (msgkey): bind/rotate the sender's ML-KEM-768 pubkey onto their account so
    #     anyone can DM them by address/alias with NO off-chain prekey publish (which was ephemeral + wiped on
    #     restart). Fee-EXEMPT, no coin movement (like register). kem_pub (hex) rides top-level in the SIGNED
    #     body -> committed by create_txid (only public_key is excluded). Revert-symmetric (see apply_msgkey).
    if recipient == "msgkey":
        apply_msgkey(address=sender, kem_pub=transaction["kem_pub"], txid=transaction["txid"],
                     logger=logger, revert=revert)
        if fee:        # a key ROTATION pays MIN_TX_FEE (burned); a first bind carries 0
            change_balance(address=sender, amount=-fee, logger=logger, revert=revert)
        return

    # --- CHALLENGER ANNOUNCEMENT (tpm_ready). It used to have no branch here (betanet-8 below block 24000) and fell
    #     through to the ordinary transfer below, which wrote a zero account for a never-funded sender and a junk row
    #     named "tpm_ready" — free account creation, which is what made msgkey's "the account must exist" bound void.
    #     It writes nothing (validation holds its fee at 0 and requires a bonded sender, who already has an account).
    #     Unconditional: apply runs only for a block's own transactions, so block_height >= 1 here.
    #     INVARIANT: never let a fee-exempt kind reach the transfer path — it creates accounts for free.
    if recipient == "tpm_ready":
        return

    # --- LEGACY CLAIM (gen 28, transaction_ops.validate_transaction): move the old address's whole balance, as stated in the claim and
    #     checked by validation, to the claimant. Revert moves exactly that amount back (change_balance flips the sign).
    if recipient == "legacy_claim":
        amt = int((transaction.get("data") or {}).get("amount") or 0)
        change_balance(address=str(transaction["data"]["legacy"]), amount=-amt, logger=logger, revert=revert)
        change_balance(address=sender, amount=amt, logger=logger, revert=revert)
        return

    # --- VENDOR-ENDORSED TPM ENROLMENT (gen 25's DEVICE_ATTEST_EK_HEIGHT, doc/tpm-attestation-without-a-ca.md):
    #     the four-message proof that an attestation key lives inside a vendor-certified chip. Fee-exempt, no
    #     coin movement, one consensus row per enrolment. Revert-symmetric: apply journals the WHOLE previous
    #     record (or None when it created the row), so a rollback restores the exact prior state — the state
    #     machine is not invertible step by step, and re-deriving "what it was before" would be a second
    #     implementation of the rules with its own bugs.
    if recipient in ("tpm_enrol", "tpm_challenge", "tpm_commit", "tpm_reveal"):
        apply_tpm_enrol_tx(transaction, block_height, revert=revert)
        apply_tpm_enrol_bond(transaction, block_height, logger, revert=revert)
        return

    # --- ACCOUNT AUTHENTICATION (doc/key-rotation.md): install / rotate / cancel the sender's auth config.
    #     Fee-paying (debited + destroyed like every fee), zero amount. Revert-symmetric via auth_revert.
    if recipient == "auth":
        from ops.auth_ops import apply_auth_tx
        change_balance(address=sender, amount=-fee, logger=logger, revert=revert)
        apply_auth_tx(transaction, block_height, logger, revert=revert)
        return

    # --- SLASHING (#15 step 5C): a fee-exempt tx carrying a proven equivocation proof in `data`.
    # validate_transaction already verified the proof + that the offender holds enough bond + is not
    # already slashed at this height, so reflect just extracts (offender, height) and burns the bond.
    if recipient == "slash":
        from ops.transaction_ops import resolve_slash   # lazy: transaction_ops imports account_ops
        result = resolve_slash(transaction.get("data") or {}, block_height)   # same judging height as validation
        if result:
            offender, height = result
            apply_slash(address=offender, height=height, logger=logger, revert=revert)
        return

    # --- FFG attestation (#6): record/revert a bonded validator's checkpoint attestation. Validation
    # already enforced bonded + one-per-(validator,epoch) + correct checkpoint hash. Revert-symmetric.
    if recipient == "attest":
        data = transaction.get("data") or {}
        epoch, target_hash = data["target_epoch"], data["target_hash"]
        if revert:
            kv_ops.attestation_del(epoch, sender, target_hash)
        else:
            kv_ops.attestation_put(epoch, sender, target_hash)
        return

    # --- COMMIT-REVEAL RANDAO (#7): record/revert a bonded validator's commit or reveal. Validation
    # enforced bonded + windows + commitment-opening + one-per-(sender,epoch). Revert-symmetric.
    if recipient == "commit":
        data = transaction.get("data") or {}
        if revert:
            kv_ops.commit_del(sender, data["target_epoch"])
        else:
            kv_ops.commit_put(sender, data["target_epoch"], data["commitment"])
        return
    if recipient == "reveal":
        data = transaction.get("data") or {}
        if revert:
            kv_ops.reveal_del(data["target_epoch"], data["secret"])
        else:
            kv_ops.reveal_put(data["target_epoch"], data["secret"])
        return

    # --- MERGED EPOCH DUTY (doc/consensus-aggregation.md): apply/revert each carried section with
    # EXACTLY the same kv mutations as its historical single-duty form, in fixed order (attest,
    # commit, reveal) — reverted in reverse. Runs inside the block's write txn like everything here.
    if recipient == "duty":
        data = transaction.get("data") or {}
        a, c, r = data.get("attest"), data.get("commit"), data.get("reveal")
        if revert:
            if r:
                kv_ops.reveal_del(r["target_epoch"], r["secret"])
            if c:
                kv_ops.commit_del(sender, c["target_epoch"])
            if a:
                kv_ops.attestation_del(a["target_epoch"], sender, a["target_hash"])
        else:
            if a:
                kv_ops.attestation_put(a["target_epoch"], sender, a["target_hash"])
            if c:
                kv_ops.commit_put(sender, c["target_epoch"], c["commitment"])
            if r:
                kv_ops.reveal_put(r["target_epoch"], r["secret"])
        return

    # --- ALIAS op (register / transfer / unregister / list / delist): change the registry, destroy the fee. A BUY
    # (ALIAS_MARKET_HEIGHT) also pays its amount — exactly the listing's price, checked at validation — to the seller
    # apply_alias names, in the same tx that hands over the name (its revert returns the seller from the journal). ---
    if recipient == "alias":
        from ops import alias_ops
        seller = alias_ops.apply_alias(transaction, sender=sender, logger=logger, revert=revert)
        change_balance(address=sender, amount=-(fee + amount), logger=logger, revert=revert)
        if seller is not None:
            change_balance(address=seller, amount=amount, logger=logger, revert=revert)
        return

    # --- DATA-AVAILABILITY blob (execution-layer Phase 1): L1 orders + stores the opaque payload and
    # BURNS the DA fee; it never decodes the payload and changes no other state. Revert just un-burns. ---
    if recipient == "blob":
        change_balance(address=sender, amount=-fee, logger=logger, revert=revert)
        return

    # --- EXECUTION-LAYER SETTLEMENT (Phase 2): record/revert a bonded validator's settlement attestation
    # of (exec_cursor, state_root). Fee-exempt; the SETTLED root is a derived quorum read, so nothing else
    # to persist here. Revert-symmetric via settlement_del. ---
    if recipient == "settle":
        from protocol import DEFAULT_NS
        data = transaction.get("data") or {}
        cursor, root = data["exec_cursor"], data["state_root"]
        ns = data.get("ns", DEFAULT_NS)
        # A settle-with-proof also records the on-chain VALIDITY marker (validation already verified the proof
        # deterministically, so a settle tx that reached apply with a `proof` is proven). settlement_justified
        # then reads this committed marker — the trustless, fork-free replacement for the old node-local cache.
        # S4: a DA-carried proof (`proof_da`) was fully verified at validation but never recorded the proven marker, so
        # the settle it justified fell back to the quorum path. `>= 1` is gen 25's REVIEW_R2_HEIGHT from gen 26 (deleted).
        proven = "proof" in data or (block_height is not None and int(block_height) >= 1 and "proof_da" in data)
        # INVARIANT (protocol.SETTLE_FIELDS_HEIGHT): from the gate only `stwo` (below) marks a root proven. The retired
        # names are refused by key at validation from the same height; this keeps apply from honouring them even so.
        from protocol import SETTLE_FIELDS_HEIGHT
        # (keyed on the block's own height only: apply and revert of one block see the same height, so the marker
        # put and the marker deleted stay one decision — an absent height keeps the old reading, as before the gate)
        if block_height is not None and int(block_height) >= SETTLE_FIELDS_HEIGHT:
            proven = False
        # G8: A STWO SETTLEMENT (`stwo`, the DA commitment of an execnode/settle_b2 bundle) is proven the same way —
        # transaction_ops._stwo_settle_check verified it before it could reach apply, and refuses the field below
        # protocol.STWO_SETTLE_HEIGHT. INVARIANT: the same field and the same gate as that validation, and revert deletes
        # exactly the marker apply put (settlement_proof_put / _del are a refcount, so the inverse is exact).
        if "stwo" in data and block_height is not None:
            from protocol import STWO_SETTLE_HEIGHT
            proven = proven or int(block_height) >= STWO_SETTLE_HEIGHT
        if revert:
            kv_ops.settlement_del(ns, cursor, sender, root)
            if proven:
                kv_ops.settlement_proof_del(ns, cursor, root)
        else:
            kv_ops.settlement_put(ns, cursor, sender, root)
            if proven:
                kv_ops.settlement_proof_put(ns, cursor, root)
        if fee:        # outside the default namespace a settle pays MIN_TX_FEE (burned)
            change_balance(address=sender, amount=-fee, logger=logger, revert=revert)
        return

    # --- BRIDGE DEPOSIT (Phase 2) and FAUCET DONATION (doc/faucet.md): move amount+fee from sender, LOCK `amount` in
    # the bridge escrow, burn the fee. The execution node reads both from the ordered stream and credits the sender, or
    # the faucet CONTRACT, exec-side. ---
    if recipient in ("bridge", "faucet"):
        # ESCROW MUST MATCH THE REDEMPTION PATH. The exec layer credits a faucet donation into the BRIDGE
        # ledger (execnode._apply_block -> default_state.credit_deposit("faucet", …) -> state.bridge), and a
        # prize winner exits it with bridge_withdraw, which debits BRIDGE_ESCROW + bridgeescrow:DEFAULT_NS.
        # Locking the donation in FAUCET_ESCROW therefore created a spendable claim against BRIDGE_ESCROW
        # while the donated coin sat in an account with NO release path anywhere in the tree — every faucet
        # payout was silently funded by the bridge depositors. INVARIANT: both kinds lock HERE, where they are redeemed.
        #
        # Credit the per-namespace escrow ledger under DEFAULT_NS — the namespace the exec node actually
        # credits the depositor in (execnode._apply_block always calls default_state.credit_deposit). This is
        # the exit cap: only the default rollup's settled root can release these coins, so a lone validator's
        # fabricated root in any OTHER namespace releases 0 (revert un-credits). Multi-rollup deposits await
        # ns-aware exec crediting + a settlement quorum floor.
        from protocol import DEFAULT_NS
        change_balance(address=sender, amount=-(amount + fee), logger=logger, revert=revert)
        change_balance(address=BRIDGE_ESCROW, amount=amount, logger=logger, revert=revert)
        if revert:
            kv_ops.bridge_escrow_ns_sub(DEFAULT_NS, amount)
        else:
            kv_ops.bridge_escrow_ns_add(DEFAULT_NS, amount)
        return

    # --- BRIDGE EXIT (Phase 2): release `amount` from escrow to the proven addr and burn the nullifier.
    # Validation already verified the Merkle proof against the settled root + escrow funding. Fee-exempt. ---
    if recipient == "bridge_withdraw":
        from protocol import DEFAULT_NS
        data = transaction.get("data") or {}
        addr, amt, nonce = data["addr"], int(data["amount"]), data["nonce"]
        ns = data.get("ns", DEFAULT_NS)
        change_balance(address=BRIDGE_ESCROW, amount=-amt, logger=logger, revert=revert)
        change_balance(address=addr, amount=amt, logger=logger, revert=revert)
        if revert:
            kv_ops.bridge_nullifier_del(ns, addr, nonce)
            kv_ops.bridge_escrow_ns_add(ns, amt)      # revert re-credits the namespace escrow
        else:
            kv_ops.bridge_nullifier_put(ns, addr, nonce)
            kv_ops.bridge_escrow_ns_sub(ns, amt)      # debit the namespace escrow (capped at validation)
        return

    # --- CROSS-ROLLUP MESSAGE DELIVERY (xmsg): validation already verified the message against from_ns's
    # SETTLED root + that it is not-yet-delivered. L1's only state change is the (from_ns, seq) nullifier;
    # the delivery is applied off-L1 by the receiver rollup's exec node reading this verified tx. Revert-safe. ---
    if recipient == "xmsg":
        from protocol import DEFAULT_NS
        data = transaction.get("data") or {}
        from_ns = data.get("from_ns", DEFAULT_NS)
        seq = (data.get("message") or {}).get("seq")
        if revert:
            kv_ops.xmsg_nullifier_del(from_ns, seq)
        else:
            kv_ops.xmsg_nullifier_put(from_ns, seq)
        if fee:        # xmsg pays MIN_TX_FEE (burned)
            change_balance(address=sender, amount=-fee, logger=logger, revert=revert)
        return

    # --- SHIELD DEPOSIT (doc/privacy.md): lock `amount` in the shielded-pool escrow, burn the fee. The output
    # note commitments ride in tx.data (opaque to L1); the exec node reads this deposit and adds them. ---
    if recipient == "shield":
        change_balance(address=sender, amount=-(amount + fee), logger=logger, revert=revert)
        change_balance(address=SHIELD_ESCROW, amount=amount, logger=logger, revert=revert)
        return

    # --- UNSHIELD EXIT (doc/privacy.md): release `amount` from the shielded escrow to the proven addr and burn
    # the nullifier. Validation already verified the Merkle proof against the settled exec root + escrow. ---
    if recipient == "unshield":
        data = transaction.get("data") or {}
        addr, amt, nonce = data["addr"], int(data["amount"]), data["nonce"]
        change_balance(address=SHIELD_ESCROW, amount=-amt, logger=logger, revert=revert)
        change_balance(address=addr, amount=amt, logger=logger, revert=revert)
        if revert:
            kv_ops.shield_nullifier_del(addr, nonce)
        else:
            kv_ops.shield_nullifier_put(addr, nonce)
        return

    # --- HTLC LOCK (cross-chain atomic swap): move amount+fee from sender, LOCK `amount` in HTLC_ESCROW,
    # burn the fee, and record the swap keyed by THIS tx's txid. Validation checked hashlock/expiry/funds. ---
    if recipient == "htlc_lock":
        data = transaction.get("data") or {}
        change_balance(address=sender, amount=-(amount + fee), logger=logger, revert=revert)
        change_balance(address=HTLC_ESCROW, amount=amount, logger=logger, revert=revert)
        if revert:
            kv_ops.htlc_del(transaction["txid"])
        else:
            kv_ops.htlc_put(transaction["txid"], {
                "sender": sender, "claimant": data["claimant"], "amount": int(amount),
                "hashlock": data["hashlock"], "expiry": int(data["expiry"]), "status": "open"})
        return

    # --- HTLC CLAIM (fee-exempt): the claimant revealed the preimage (validation verified sha256==hashlock,
    # status open, not expired, sender==claimant). Release escrow -> claimant and record the preimage
    # (publishing it is what lets the counterparty claim the mirrored lock on the other chain).
    # --- HTLC REFUND (fee-exempt): after `expiry`, the original sender reclaims an UNCLAIMED lock.
    # Validation verified status open, height >= expiry, and sender == the lock's sender. ---
    if recipient in ("htlc_claim", "htlc_refund"):
        claim = recipient == "htlc_claim"
        data = transaction.get("data") or {}
        doc = kv_ops.htlc_get(data["htlc_id"])
        amt = int(doc["amount"])
        change_balance(address=HTLC_ESCROW, amount=-amt, logger=logger, revert=revert)
        change_balance(address=doc["claimant" if claim else "sender"], amount=amt, logger=logger, revert=revert)
        if revert:
            doc["status"] = "open"; doc.pop("preimage", None)
        elif claim:
            doc["status"] = "claimed"; doc["preimage"] = data["preimage"]
        else:
            doc["status"] = "refunded"
        kv_ops.htlc_put(data["htlc_id"], doc)
        return

    # --- FUNDED INVITES (protocol.py "FUNDED INVITE LINKS"). Validation checked the gate, the key, the window and,
    # for a claim, the attested claimant and the link key's signature naming it. The record is a list, mutated in
    # place and restored exactly on revert (kv_ops.invite_put). ---
    if recipient == "invite_lock" and "id" in (transaction.get("data") or {}):
        # A REFILL (invite_lock {id, claims}, REFERRAL_TREE_HEIGHT): more claims for a reusable invite; the owner escrows
        # gift * claims and a spent invite opens again. Revert takes the claims back off and restores the status the
        # record had (open, or spent when nothing was left).
        from protocol import INVITE_ESCROW
        data = transaction.get("data") or {}
        iid, add = data["id"], int(data["claims"])
        rec = kv_ops.invite_get(iid)
        change_balance(address=sender, amount=-(amount + fee), logger=logger, revert=revert)
        change_balance(address=INVITE_ESCROW, amount=amount, logger=logger, revert=revert)
        remaining = int(rec[4]) - add if revert else int(rec[4]) + add
        kv_ops.invite_put(iid, [rec[0], int(rec[1]), int(rec[2]), "open" if remaining > 0 else "spent", remaining, int(rec[5])])
        return
    if recipient == "invite_lock":
        from protocol import INVITE_ESCROW
        from ops.transaction_ops import invite_id_of
        data = transaction.get("data") or {}
        iid = invite_id_of(data["key"])
        change_balance(address=sender, amount=-(amount + fee), logger=logger, revert=revert)
        change_balance(address=INVITE_ESCROW, amount=amount, logger=logger, revert=revert)
        if revert:
            kv_ops.invite_del(iid)
        elif "claims" in data:
            # a reusable invite (REFERRAL_TREE_HEIGHT): [sender, gift, 0 = no expiry, status, remaining, claimed]
            kv_ops.invite_put(iid, [sender, int(data["gift"]), 0, "open", int(data["claims"]), 0])
        else:
            kv_ops.invite_put(iid, [sender, int(amount), int(data["expiry"]), "open", ""])
        return
    if recipient in ("invite_claim", "invite_refund"):
        from protocol import INVITE_ESCROW, REFERRAL_TREE_HEIGHT
        iid = (transaction.get("data") or {})["id"]
        rec = kv_ops.invite_get(iid)
        tree = int(transaction["max_block"]) >= REFERRAL_TREE_HEIGHT
        if len(rec) == 6:
            # A REUSABLE INVITE. A claim pays one gift and takes one claim off; a withdrawal returns gift * remaining
            # to the owner and ends it. Every field is restored exactly on revert: a claim's claim back on (and the
            # record open again), a withdrawal's remaining claims back (rec keeps `claimed` either way).
            owner, gift, expiry, remaining, claimed = rec[0], int(rec[1]), int(rec[2]), int(rec[4]), int(rec[5])
            if recipient == "invite_claim":
                change_balance(address=INVITE_ESCROW, amount=-gift, logger=logger, revert=revert)
                change_balance(address=sender, amount=gift, logger=logger, revert=revert)
                if revert:
                    kv_ops.invite_put(iid, [owner, gift, expiry, "open", remaining + 1, claimed - 1])
                    kv_ops.invite_claimed_del(sender)
                else:
                    kv_ops.invite_put(iid, [owner, gift, expiry, "open" if remaining - 1 > 0 else "spent", remaining - 1, claimed + 1])
                    kv_ops.invite_claimed_put(sender, iid)
            else:
                # A WITHDRAWAL keeps `remaining` as the number of claims it returned, so the record says how much went
                # back AND a revert has exactly what it needs: status "withdrawn" <-> "open", gift * remaining moved
                # between the escrow and the owner, nothing re-derived (CLAUDE.md "Rollback must be the exact inverse")
                change_balance(address=INVITE_ESCROW, amount=-(gift * remaining), logger=logger, revert=revert)
                change_balance(address=owner, amount=gift * remaining, logger=logger, revert=revert)
                kv_ops.invite_put(iid, [owner, gift, expiry, "open" if revert else "withdrawn", remaining, claimed])
            return
        referrer, amt, expiry = rec[0], int(rec[1]), int(rec[2])
        payee = sender if recipient == "invite_claim" else referrer
        change_balance(address=INVITE_ESCROW, amount=-amt, logger=logger, revert=revert)
        change_balance(address=payee, amount=amt, logger=logger, revert=revert)
        if revert:
            kv_ops.invite_put(iid, [referrer, amt, expiry, "open", ""])
            if recipient == "invite_claim" and tree:
                kv_ops.invite_claimed_del(sender)
        else:
            kv_ops.invite_put(iid, [referrer, amt, expiry, "claimed" if recipient == "invite_claim" else "refunded",
                                    sender if recipient == "invite_claim" else ""])
            if recipient == "invite_claim" and tree:
                kv_ops.invite_claimed_put(sender, iid)                 # one gift an identity, from the gate
        return

    # --- DIVIDEND COLLECTION (doc/presence-dividend.md): release `amount` from the DIVIDEND_POOL to the proven
    # claimant and burn the nullifier. Validation already verified the Merkle proof against the settled root
    # + pool funding. Fee-exempt. ---
    if recipient == "dividend_withdraw":
        data = transaction.get("data") or {}
        addr, amt, nonce = data["addr"], int(data["amount"]), data["nonce"]
        change_balance(address=DIVIDEND_POOL, amount=-amt, logger=logger, revert=revert)
        change_balance(address=addr, amount=amt, logger=logger, revert=revert)
        if revert:
            kv_ops.dividend_nullifier_del(addr, nonce)
        else:
            kv_ops.dividend_nullifier_put(addr, nonce)
        return

    # --- TREASURY GOVERNANCE (doc/treasury.md §3.3): record/revert a bonded validator's APPROVAL vote for a
    # treasury_spend proposal. The quorum is a derived read (treasury_justified), so nothing else to persist.
    # Revert-symmetric via treasury_vote_del. ---
    if recipient == "treasury_vote":
        change_balance(address=sender, amount=-fee, logger=logger, revert=revert)   # burn the anti-spam vote fee
        data = transaction.get("data") or {}
        pid = data["pid"]; txid = transaction["txid"]
        if revert:
            # a vote OVERWRITES any prior vote by the same validator, so restore exactly what was there before
            existed, prior_w = kv_ops.treasury_vote_prev_get(txid)
            if existed:
                kv_ops.treasury_vote_put(pid, sender, prior_w)     # re-vote -> restore the prior weight
            else:
                kv_ops.treasury_vote_del(pid, sender)              # first vote -> remove it
            kv_ops.treasury_vote_prev_del(txid)
        else:
            # SNAPSHOT the voter's activated weight NOW (at vote time) so a later top-up can't inflate this
            # approval. Activated = bond aged past TREASURY_VOTE_ACTIVATION_EPOCHS at this block's epoch.
            from ops.settlement_ops import _vote_activated
            from ops.mining_ops import selection_shares, epoch_of
            acc = get_account(sender, create_on_error=False)
            info = {"bonded": int(acc.get("bonded", 0)) if acc else 0, "bond_since": kv_ops.bond_since_get(sender)}
            vote_epoch = epoch_of(block_height) if block_height is not None else 0
            w = selection_shares(info["bonded"]) if _vote_activated(info, vote_epoch) else 0
            # CHANGE/WITHDRAW: "yes" approves at weight w; "no" (or a withdrawal) stores weight 0. Re-voting
            # overwrites, so stash the prior (existed?, weight) under this txid to make the overwrite revertible.
            choice = data.get("choice", "yes")
            eff = w if choice == "yes" else 0
            kv_ops.treasury_vote_prev_put(txid, kv_ops.treasury_vote_exists(pid, sender), kv_ops.treasury_vote_weight(pid, sender))
            kv_ops.treasury_vote_put(pid, sender, eff)
            if data.get("spend"):
                kv_ops.treasury_proposal_put(pid, data["spend"])   # non-consensus display index (idempotent)
        return

    # --- TREASURY PAYOUT: move `amount` from the treasury to the proposal's recipient and burn the one-shot
    # nullifier. Validation already checked the 2/3 bonded quorum + the per-proposal cap + funding. ---
    if recipient == "treasury_execute":
        from protocol import TREASURY_ADDRESS
        data = transaction.get("data") or {}
        spend, pid = data["spend"], data["pid"]
        amt, rcpt = int(spend["amount"]), spend["recipient"]
        change_balance(address=sender, amount=-fee, logger=logger, revert=revert)   # burn the executor's fee
        change_balance(address=TREASURY_ADDRESS, amount=-amt, logger=logger, revert=revert)
        # A treasury payout to the FAUCET is the same deposit as a user donation: the exec layer
        # mirrors it with credit_deposit("faucet", …) into the BRIDGE ledger, and a prize winner
        # exits it via bridge_withdraw against BRIDGE_ESCROW. Crediting the bare "faucet" account
        # would recreate exactly the hole the donation branch just closed — a spendable exec-side
        # claim funded by bridge depositors, while the coin sits somewhere with no release path.
        if rcpt == FAUCET_ESCROW:
            from protocol import DEFAULT_NS as _DNS
            change_balance(address=BRIDGE_ESCROW, amount=amt, logger=logger, revert=revert)
            if revert:
                kv_ops.bridge_escrow_ns_sub(_DNS, amt)
            else:
                kv_ops.bridge_escrow_ns_add(_DNS, amt)
        else:
            change_balance(address=rcpt, amount=amt, logger=logger, revert=revert)
        if revert:
            kv_ops.treasury_executed_del(pid)
        else:
            kv_ops.treasury_executed_put(pid)
        return

    # --- ordinary transfer (recipient may be a registered ALIAS -> credit its CURRENT owner) ---
    from ops import alias_ops
    resolved = alias_ops.resolve_alias(recipient) or recipient
    amount_sender = amount + fee
    change_balance(address=sender, amount=-amount_sender, logger=logger, revert=revert)
    # A HELD TRANSFER (protocol.py "DELAYED, CANCELLABLE TRANSFERS"): the coins wait in HOLD_ESCROW as hold:<release>:<txid>
    # until release_holds pays them at `release`, or an `auth` unhold returns them. held_release reads the same state on
    # apply and on revert (unindex reverts the block's later txs first), so both find the same row.
    release = None
    if block_height is not None:
        from ops.auth_ops import held_release
        release = held_release(transaction, block_height)
    if release is not None:
        change_balance(address=HOLD_ESCROW, amount=amount, logger=logger, revert=revert)
        if revert:
            kv_ops.hold_del(release, transaction["txid"])
        else:
            kv_ops.hold_put(release, transaction["txid"], sender, resolved, amount)
        return
    change_balance(address=resolved, amount=amount, logger=logger, revert=revert)


def release_holds(block_height: int, logger, revert=False):
    """Pay every transfer held until `block_height` (escrow -> its recipient), FIRST in the block's apply, before its own
    transactions; revert LAST in rollback, after them, restoring exactly the journaled rows (never re-derived). A block
    with nothing due writes nothing — not even a journal row."""
    from protocol import transfer_hold_live
    if not transfer_hold_live(block_height):
        return
    rows = kv_ops.hold_release_journal(block_height, pop=True) if revert else kv_ops.hold_rows(block_height)
    for h, txid, (sender, recipient, amount) in rows:
        change_balance(address=HOLD_ESCROW, amount=-int(amount), logger=logger, revert=revert)
        change_balance(address=recipient, amount=int(amount), logger=logger, revert=revert)
        if revert:
            kv_ops.hold_put(h, txid, sender, recipient, int(amount))
        else:
            kv_ops.hold_del(h, txid)
    if rows and not revert:
        kv_ops.hold_release_journal(block_height, rows)


def change_balance(address: str, amount: int, logger, revert=False):
    """Signed spendable-balance mutation; revert flips the sign, so apply/rollback are EXACT
    mirrors. One read-modify-write inside the active write txn (two debits in one block compose).
    Floors at zero and fails CLOSED (raise) — an underflow must abort the whole block, never
    silently mint or truncate."""
    # Compute the signed delta ONCE (revert flips the sign), then a single read-modify-write of the
    # account doc inside the active write txn (so two debits in one block compose correctly). The
    # floor_zero guard enforces the non-negative invariant: if it would go negative the write is
    # refused and we fail closed (raise) rather than silently mint or wedge the core thread.
    delta = -amount if revert else amount
    if not kv_ops.account_adjust(address, "balance", delta, floor_zero=True):
        logger.error(f"Refusing to drive {address} balance negative (amount={amount}, revert={revert})")
        raise AssertionError(f"Balance underflow for {address}")
    return True


def get_totals(block, revert=False):
    """One block's supply deltas {produced: reward, fees: burned}; revert=True returns them NEGATED
    so index_totals applies an exact mirror on rollback (supply = TREASURY_GENESIS + produced -
    fees feeds the bond-elastic emission, so these must track reorgs precisely)."""
    fees = 0
    produced = block["block_reward"]

    for transaction in block["block_transactions"]:
        fees += transaction["fee"]

    if not revert:
        result = {"produced": produced, "fees": fees}
    else:
        result = {"produced": -produced, "fees": -fees}
    return result


def index_totals(produced, fees):
    """signed add of a block's (produced, fees) deltas into the cumulative totals — the NEGATIVE
    deltas from get_totals(revert=True) MUST apply on rollback, or supply-derived consensus reads
    (the elastic emission multiplier) drift after a reorg."""
    # signed add (on rollback get_totals(revert=True) returns NEGATIVE deltas, which must be applied
    # so totals shrink on a reorg — the old `> 0` guard wrongly skipped them and only ever grew).
    kv_ops.totals_add(produced, fees)


def fetch_totals():
    """cumulative {produced, fees} totals from the KV store (falsy before anything is indexed)."""
    return kv_ops.totals_get()


def get_finalized_height() -> int:
    """Highest block height consensus has FINALIZED. rollback_one_block refuses to revert any block
    at/below this floor (FinalityViolation). Monotonic, persisted in the KV meta sub-DB; defaults to
    0 (genesis is trivially final). Advanced by incorporate_block as max(prev, tip - FINALITY_DEPTH)
    (#17 security step 1)."""
    return kv_ops.meta_get_int("finalized_height", 0)


def get_hard_finality() -> int:
    """The UN-CROSSABLE floor (two-floor model, protocol.FINALITY_HARD_BACKSTOP doc): the highest of the
    FFG-finalized checkpoint (quorum-attested, slashable to revert) and the wide liveness backstop.
    rollback_one_block refuses to cross THIS, not finalized_height; fork classification and re-anchor
    candidate floors use it too. Monotonic, meta-persisted, ROOT-EXCLUDED (it is derived through the
    node-LOCAL corroboration gate, so it must never enter the consensus root). Defaults to 0."""
    return kv_ops.meta_get_int("hard_finality", 0)


def set_hard_finality(height: int):
    """Persist the hard-finality floor. Strictly monotonic — a quorum-signed checkpoint never un-happens,
    and unlike finalized_height there is NO recovery exception: a chain view where this floor is wrong
    is a chain view where >1/3 of bonded seats equivocated, which is slashing's problem, not rollback's."""
    kv_ops.meta_set_int("hard_finality", int(height))


def set_finalized_height(height: int):
    """Persist the finalized-height floor. Callers MUST keep it monotonic (only ever increase it).

    ONE deliberate exception: rollback.rollback_one_block lowers it to the block it rolled back to (never below
    hard_finality) when a reorg crosses the depth floor. The depth floor is ordinary reorg protection and a measured
    majority may cross it; do not "restore monotonicity" there without replacing the recovery path it implements."""
    kv_ops.meta_set_int("finalized_height", int(height))


def increase_produced_count(address, amount, logger, revert=False):
    """signed mutation of a producer's `produced` counter, mirroring change_balance: revert flips
    the sign (exact rollback mirror), floors at zero and fails CLOSED so a mismatched rollback
    cannot skew the penalty metric negative."""
    # single read-modify-write of the produced counter; floor keeps it non-negative so a mismatched
    # rollback fails closed instead of going negative and skewing the penalty metric.
    delta = -amount if revert else amount
    if not kv_ops.account_adjust(address, "produced", delta, floor_zero=True):
        logger.error(f"Refusing to drive produced count negative for {address} "
                     f"(amount={amount}, revert={revert})")
        raise AssertionError(f"Produced-count underflow for {address}")
    return True


def create_account(address, balance=0, produced=0, bonded=0, registered=0, fidelity=0):
    """insert-or-ignore seed of an account doc (idempotent — an existing row is left untouched);
    always returns the REQUESTED values, matching the old SQLite behavior callers expect."""
    # INSERT-OR-IGNORE: seed the doc only if the address has no row yet (idempotent), but always
    # return the requested values (matches the old behavior).
    kv_ops.create_account_if_absent(address, balance=balance, produced=produced, bonded=bonded,
                                    registered=registered, fidelity=fidelity)
    return {"address": address,
            "balance": balance,
            "produced": produced,
            "bonded": bonded,
            "registered": registered,
            "fidelity": fidelity,
            }


def change_bonded(address: str, amount: int, logger, revert=False):
    """Move stake into (amount>0) or out of (amount<0) the `bonded` field, mirroring change_balance.
    The floor keeps bonded non-negative so a bad unbond fails closed. Bonded is NOT spendable
    balance."""
    delta = -amount if revert else amount
    if not kv_ops.account_adjust(address, "bonded", delta, floor_zero=True):
        logger.error(f"Refusing to drive bonded negative for {address} (amount={amount}, revert={revert})")
        raise AssertionError(f"Bonded underflow for {address}")
    return True


# bonded-registry cache: one ((env_path, write_generation), registry) tuple — a SINGLE reference so
# a reader can never pair a stale key with a newer registry under concurrent replacement (GIL-atomic
# load/store). The registry is a pure function of committed state, so an unchanged write generation
# returns the identical result WITHOUT re-scanning the whole accounts sub-DB (the scan is O(total
# accounts) and this is called ~5x per block across produce/verify/reward plus per /mining_status
# poll — the dominant per-block cost at scale). env_path is in the key so tests that switch HOME can
# never serve another home's registry.
_bonded_reg_cache = [None]          # [(key, registry)] or [None]
# THUNDERING-HERD LOCKS (the latest_settled pattern, e2396baf). These caches are keyed on the write
# generation, which every 6-second block bumps — and /mining_status polls from hundreds of wallets land on
# HTTP worker threads all at once. Without a lock every worker that misses the fresh key recomputes the
# registry in PARALLEL, serialising on the GIL against the core thread's block apply: py-spy on
# 2026-09-01 (515 wallets polling, block applies at 3 s) put 38% of ALL process CPU in parallel copies of
# the open-registry compute. One compute per generation; the herd reads the result. The in-write-txn
# bypass stays AHEAD of the lock so the core thread never blocks mid-transaction.
_bonded_reg_lock = threading.Lock()
_open_reg_lock = threading.Lock()


def _compute_bonded_registry():
    bm = kv_ops.bonded_map(B_MIN)              # {address: bonded}, address order (LMDB key sort)
    since = kv_ops.bond_since_many(list(bm))
    # No `pool_to` / `pooled` any more: staking pools never ran from generation 26 on (protocol.py "THE SAVINGS LANE
    # IS PLAIN STAKE") and nothing reads delegation. Same address set, order and `bonded` as the old pool-aware scan.
    return {addr: {"bonded": b, "fidelity": None, "bond_since": since.get(addr)} for addr, b in bm.items()}


def is_unbond_cancel(transaction, block_height) -> bool:
    """Is this `unbond` a CANCEL of the pending request (protocol.py "AN UNBOND STOPS EARNING AT ONCE")? Read from the
    data AND the height: below UNBOND_STOPS_EARNING_HEIGHT there is no cancel, and an unbond whose data happened to say
    "cancel" is an ordinary unbond. Shared by validation, apply and revert so the three can never read it differently."""
    import protocol as _P
    d = transaction.get("data")
    return (isinstance(d, dict) and d.get("op") == "cancel"
            and block_height is not None and int(block_height) >= _P.UNBOND_STOPS_EARNING_HEIGHT)


def registry_less_unbonding(reg: dict) -> dict:
    """The bonded registry as it EARNS (protocol.py "AN UNBOND STOPS EARNING AT ONCE"): each validator's `bonded` less its
    pending unbond, and a validator left below B_MIN dropped. Written into each anchor's registry snapshot from
    UNBOND_STOPS_EARNING_HEIGHT, so stake on its way out is out of the next frozen epoch's draw, duty committee and FFG
    weight. Same address order as `reg` (the snapshot is canonical bytes in the state root); the rows are read in the
    anchor block's own write txn, after its unbonds and cancels applied. Entries are copied, never mutated: `reg` may be
    the cached live registry, which fork choice and the settlement quorum still read whole."""
    out = {}
    for addr, entry in reg.items():
        pend = kv_ops.unbond_get(addr)
        if pend:
            left = int(entry["bonded"]) - int(pend["amount"])
            if left < B_MIN:
                continue
            entry = dict(entry, bonded=left)
        out[addr] = entry
    return out


def get_bonded_registry():
    """Producer registry from committed account state (S4.3):
    {address: {"bonded": int, "fidelity": None, "bond_since": int}} for every account with bonded >= B_MIN.

    Together with the epoch beacon this is the SOLE input to mining_ops.select_producer, so it
    must be read against PARENT state (it is, on both the production and verification paths,
    which run before incorporate_block). Deterministic: the same committed accounts sub-DB yields
    the same dict on every node (LMDB iterates by sorted address). `fidelity` stays None (the
    selection_shares fidelity ramp is off on the bonded lane). `bond_since` is the stake-weighted bond age
    epoch (0 = unset = fully aged): it drives the PRODUCER-selection ramp ONLY (mining_ops.bond_ramp_weight),
    NOT total_bonded_shares — so fork-choice weight + the FFG/settlement quorum stay ramp-free.

    Cached per committed-write generation (any commit invalidates); INSIDE an open write txn the
    cache is bypassed entirely, because in-txn reads must see the block's own uncommitted bond
    mutations. Returns a fresh copy each call (outer dict + per-address dicts) so no caller can
    mutate the cached master."""
    if kv_ops.in_write_txn():
        return _compute_bonded_registry()
    key = (kv_ops.env_path(), kv_ops.write_generation())
    entry = _bonded_reg_cache[0]
    if entry is None or entry[0] != key:
        with _bonded_reg_lock:
            entry = _bonded_reg_cache[0]          # re-check: the herd resolves to ONE compute
            if entry is None or entry[0] != key:
                # key captured BEFORE the scan: a concurrent commit mid-scan bumps the generation, so a
                # torn read can be stored only under the OLD key and gets recomputed on the next call.
                entry = (key, _compute_bonded_registry())
                _bonded_reg_cache[0] = entry
    return {addr: dict(info) for addr, info in entry[1].items()}


def apply_bond_since(address, delta, block_height, txid, revert=False):
    """Maintain the STAKE-WEIGHTED bond age used by the producer-selection ramp. Called from the `bond`
    reflect AFTER change_bonded has applied `delta` (>0). new_since = weighted average of the existing
    stake's age and the freshly-added stake's age (this epoch), so a top-up re-ramps the new portion (closes
    the "age a cheap address then dump" loophole) while auto-bond's tiny top-ups barely move it. A first bond
    from zero starts the age at this epoch. Revert-exact: the prior value (or 'was unset') is stored by txid
    and restored on rollback."""
    epoch = block_height // EPOCH_LENGTH
    if revert:
        prev = kv_ops.bond_since_revert_pop(txid)          # None => there was no bond_since before this tx
        if prev is None:
            kv_ops.bond_since_del(address)
        else:
            kv_ops.bond_since_put(address, prev)
        return
    prev_raw = kv_ops.bond_since_get_raw(address)          # None if unset
    kv_ops.bond_since_revert_put(txid, prev_raw)
    new_bonded = int(kv_ops.get_account(address).get("bonded", 0))   # AFTER change_bonded
    old_bonded = new_bonded - int(delta)
    if old_bonded <= 0:
        # A genuine first bond ages from now. Never record exactly 0 (that's the genesis/unset sentinel meaning
        # "fully aged" for the treasury-vote activation gate) — an epoch-0 bonder must still age normally.
        new_since = max(1, epoch)
    else:
        # TOP-UP of an existing stake — blend ages, stake-weighted. A genesis/pre-existing stake has an unset
        # age (None) which means FULLY AGED, so treat its age as epoch 0 here (do NOT mistake it for a first
        # bond, or an aged validator that auto-bonds would reset its whole stake to now and could stall).
        prev_age = 0 if prev_raw is None else int(prev_raw)
        new_since = (old_bonded * prev_age + int(delta) * epoch) // new_bonded
    kv_ops.bond_since_put(address, new_since)


# open-registry cache, mirroring _bonded_reg_cache: keyed by (env, committed-write generation, epoch)
# so the recert-index scan + per-member account reads run once per committed state per epoch instead
# of ~4x per block (produce + verify + mining_status polls).
_open_reg_cache = [None]            # [(key, registry)] or [None] — single GIL-atomic slot, like above


def get_open_registry(current_epoch: int):
    """OPEN-lane producer registry (S4 two-lane): {address: {"fidelity": int}} for every account with a
    VALID LEASE — a recert within the last POSW_LEASE_EPOCHS. Presence IS the lease: there is no
    separate heartbeat mechanism (doc/presence-dividend.md §2.4) — the recert is the single presence +
    anti-Sybil signal. Membership is DERIVED from the revert-safe recert_by_epoch index (incorporate
    inserts, rollback deletes), so a lapsed identity drops out automatically. Deterministic, and read
    against PARENT state on the production/verification paths (as-of-parent guard, task #17).
    Cached per committed-write generation (bypassed inside a write txn), like get_bonded_registry."""
    def _compute():
        # ONE txn for every member doc (get_accounts_many) — the same docs get_account returns, without an
        # env.begin() per address. Iteration order is irrelevant to the result (a dict keyed by address).
        registry = {}
        # PER-CLASS LEASES (gen 25's LEASE_V2_EPOCH): the candidate set is every address with a recert inside the LONGEST
        # lease; each is present iff its latest recert's own GRANT still covers this epoch (kv_ops.lease_of — the same
        # reader dividend_ops.present_at_epoch uses; pre-gate recerts read as POSW_LEASE_EPOCHS, so history is unchanged).
        members = kv_ops.recert_addresses_after(current_epoch - LEASE_EPOCHS_MAX)
        for address, account in kv_ops.get_accounts_many(members).items():
            if account and account.get("registered", 0) == 1:
                # inside its lease, and not EVICTED: when the device that vouched for this lease moved on, only a recert
                # NEWER than the voided one counts (same rule as dividend_ops.present_at_epoch — one truth, two readers)
                if current_epoch >= kv_ops.live_until(address, current_epoch):
                    continue
                # `bonded` rides along: it fed gen 25's open-lane exclusion of stakers (deleted after the betanet-8 reroll,
                # protocol.py "THE SAVINGS LANE IS PLAIN STAKE"); the entry shape is left as it was. The registry itself
                # is the ATTESTED set (statement-free renewals, the open draw)
                registry[address] = {"fidelity": account.get("fidelity", 0), "bonded": int(account.get("bonded", 0) or 0)}
                # A NEW PHONE KEY EARNS AFTER IT HAS LASTED (protocol.PHONE_KEY_SEASON_HEIGHT): an identity still
                # seasoning its phone key is present and counted but weighs 0 in the open draw and the dividend
                # (mining_ops.open_weight, /get_open_weights). The SAME protocol.key_seasoning that
                # dividend_ops.weights_at_epoch replays for any past epoch. Only set when true, so the entry shape every
                # other reader sees is unchanged.
                if key_seasoning(account.get("keystarts"), kv_ops.recert_latest(address), current_epoch):
                    registry[address]["seasoning"] = True
                # the kind of device, for the share limit (protocol.DEVICE_KIND_CAP_HEIGHT). Only once the rule is in
                # force, so the entry shape before it is unchanged.
                if kind_cap_live(current_epoch):
                    registry[address]["kind"] = device_kind(account.get("devkey"))
                # and its certificate group (protocol.DEVICE_GROUP_CAP_HEIGHT), only when one is known, by the same rule
                if group_cap_live(current_epoch):
                    group = device_group_of(account.get("devkey"), account.get("devgrp"))
                    if group:
                        registry[address]["group"] = group
        return registry
    if kv_ops.in_write_txn():
        return _compute()
    key = (kv_ops.env_path(), kv_ops.write_generation(), current_epoch)
    entry = _open_reg_cache[0]
    if entry is None or entry[0] != key:
        with _open_reg_lock:
            entry = _open_reg_cache[0]            # re-check: the herd resolves to ONE compute
            if entry is None or entry[0] != key:
                entry = (key, _compute())
                _open_reg_cache[0] = entry
    return {addr: dict(info) for addr, info in entry[1].items()}


def referral_to_write(transaction: dict, block_height: int, device_key, legacy_key):
    """The referrer to link for this register, or None — only on the identity's FIRST attested registration
    (protocol.py "REFERRALS"). First means all of: height at least 1; the tx names a referrer; it carries a real
    device statement (device_key set — not a signature or statement-free renewal); the sender never recerted; its
    account carries no device stamp; no link exists yet; and the DEVICE is fresh — bound to no identity under its
    canonical or its carried raw-bytes key. A device moving to a new address is a move, not a newcomer: counting it
    would let one phone mint a new "newcomer" (and a new slice for someone) every time it re-registered elsewhere.
    Read against the state before this tx applies — call it BEFORE apply_register."""
    from ops.transaction_ops import register_referrer
    # REFERRAL_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `< 1` kept so a height-0 register writes no link.
    if int(block_height) < 1 or not device_key:
        return None
    ref = register_referrer(transaction)
    if not ref:
        return None
    sender = transaction["sender"]
    if kv_ops.recert_latest(sender) >= 0 or kv_ops.referral_get(sender) is not None:
        return None
    acc = kv_ops.get_account(sender) or {}
    if isinstance(acc.get("devkey"), str) and acc.get("devkey"):
        return None
    if kv_ops.devbind_get(device_key) is not None or (legacy_key and kv_ops.devbind_get(legacy_key) is not None):
        return None
    return ref


def _evict_voids(evicted: str, epoch: int, height) -> int:
    """The recert epoch an eviction voids: EVERY recert of the evicted identity up to and including this epoch. Voiding
    only its latest recert as the parent block left it let a renewal of the evicted identity applied later in the SAME
    block (renewals bind no device, so they share a block with the move) slip past, keeping it present for a whole lease
    while another identity held the device.
    INVARIANT: an identity a device left counts again only with a register in a LATER epoch."""
    # EVICT_VOIDS_EPOCH_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `>= 1` and the None case kept, so a call
    # without a block height (height=None, apply_register's default) still voids only the latest recert, as it did.
    if height is not None and int(height) >= 1:
        return int(epoch)
    return kv_ops.recert_latest(evicted)


def apply_register(address: str, epoch: int, logger, revert=False, device_key=None, permanent=False, cred_pub=None,
                   legacy_key=None, height=None, cert_key=None, group=None):
    """Renewable presence LEASE + continuity FIDELITY. A valid register/recert (its attestation checked in tx
    validation) records a recert at `epoch`, marks the address registered, and updates fidelity: +GAIN if
    this recert is CONTINUOUS with the previous one (gap <= POSW_LEASE_EPOCHS), else it RESETS to GAIN (a
    lapse loses the streak). fidelity ramps over ~FIDELITY_CAP recerts (≈ days). Revert-symmetric: the
    exact fidelity net is stored (hb_revert store reused) and restored, the recert rows removed, and
    `registered` cleared only if no recert remains.

    `device_key`: the register's device certificate is bound to `address` at
    `epoch` in the consensus devbind table; the value it overwrote is journaled (devbind_revert) and restored on
    rollback — rollback_one_block must be the EXACT inverse of incorporate_block (the h4260 lesson)."""
    if revert:
        rec = kv_ops.hb_revert_pop(epoch, address)
        fields = None
        if rec is not None:
            _prev, net, fields = rec
            if not kv_ops.account_adjust(address, "fidelity", -net, floor_zero=True):
                raise AssertionError(f"Fidelity revert underflow for {address}")
        kv_ops.recert_del(address, epoch)
        kv_ops.lease_grant_del(address, epoch)                  # the grant this recert wrote (no-op before the gate)
        if kv_ops.recert_latest(address) < 0:
            kv_ops.account_set(address, "registered", 0)
        # the LEGACY-ROW record (a carried raw-bytes binding, see reflect_transaction's register branch) first: it was
        # written after the main one
        lrec = kv_ops.devbind_revert_pop(epoch, address + "|legacy")
        if lrec is not None:
            lkey, l_addr, l_epoch, l_mode, _ldk, _lperm, l_evicted, l_prev_evict = lrec
            if l_addr is not None:
                kv_ops.devbind_set(lkey, l_addr, l_epoch, l_mode)
            if l_evicted is not None:
                kv_ops.devevict_set(l_evicted, l_prev_evict)
        brec = kv_ops.devbind_revert_pop(epoch, address)
        if brec is not None:
            key, prev_addr, prev_epoch, prev_mode, prev_devkey, was_perm, evicted, prev_evict = brec
            if prev_addr is None:
                kv_ops.devbind_del(key)
            else:
                kv_ops.devbind_set(key, prev_addr, prev_epoch, prev_mode)
            if was_perm:
                # the sender's `devkey` field is restored to what it was (or removed) — the exact inverse
                if prev_devkey is None:
                    kv_ops.account_del_field(address, "devkey")
                else:
                    kv_ops.account_set_field(address, "devkey", prev_devkey)
            if evicted is not None:
                kv_ops.devevict_set(evicted, prev_evict)      # the evicted identity's eviction list, exactly as before
        # THE CERTIFICATE GROUP it overwrote (protocol.DEVICE_GROUP_CAP_HEIGHT) is the LAST element and says so itself:
        # "g:" + the previous group, "g:" alone = the field did not exist. INVARIANT: take it off before reading the rest,
        # where a third element's mere presence means a `keystarts` list (JSON or None, never "g:").
        if fields and isinstance(fields[-1], str) and len(fields) > 2 and fields[-1].startswith("g:"):
            prev_group = fields.pop()[2:]
            if prev_group:
                kv_ops.account_set_field(address, "devgrp", prev_group)
            else:
                kv_ops.account_del_field(address, "devgrp")
        if fields is not None:
            # The statement stamped `devkey` (every class) and `devcred`; put back exactly what it overwrote.
            # The permanent-binding journal above restored `devkey` to the same value — the two records were cut from the
            # same account state, so this is idempotent, and it is the ONLY restore path for a leased class.
            for name, prev_val in zip(("devkey", "devcred"), fields):
                if prev_val is None:
                    kv_ops.account_del_field(address, name)
                else:
                    kv_ops.account_set_field(address, name, prev_val)
            # A NEW PHONE KEY EARNS AFTER IT HAS LASTED (protocol.PHONE_KEY_SEASON_HEIGHT): a third element is the
            # `keystarts` list this recert replaced (JSON, or None = the field did not exist), present only when it wrote
            # a start. INVARIANT: restore it from the journal, never by popping the last start — two registers of one
            # identity can share an epoch, and only the journal knows which of them wrote it.
            if len(fields) > 2:
                if fields[2] is None:
                    kv_ops.account_del_field(address, "keystarts")
                else:
                    kv_ops.account_set_field(address, "keystarts", [int(x) for x in json.loads(fields[2])])
    else:
        acc_before = kv_ops.get_account(address) or {}
        fields = None
        if device_key:
            # BINDING MODES: a permanent-class statement writes the "perm" row (a rebind from another sender supersedes the
            # old row in this very write — the old identity's statement-free renewals fail from the next block because the
            # row no longer points back at it) and stamps the sender's account with `devkey`, the reverse index a
            # statement-free renewal is validated against. The journal carries the previous row AND the previous devkey.
            prev_bind = kv_ops.devbind_get(device_key)
            # INSTANT MOVE: the device leaves another identity -> that identity is EVICTED in this block: its current lease
            # is voided (an eviction row names the recert epoch it voids), so it drops out of the open registry and the
            # epoch weights at once and comes back only with a NEWER register of its own. (Unconditional: the only caller
            # passes a block's own height, where gen 25's DEVICE_REBIND_INSTANT_HEIGHT — 1 from gen 26 — always held.)
            evicted, prev_evict = None, None
            if prev_bind and prev_bind[0] != address:
                evicted = prev_bind[0]
                prev_evict = kv_ops.devevict_get(evicted)
                kv_ops.devevict_set(evicted, prev_evict + [(epoch, _evict_voids(evicted, epoch, height))])
            acc0 = kv_ops.get_account(address) or {}
            prev_devkey = acc0.get("devkey") if isinstance(acc0.get("devkey"), str) else None
            if permanent:
                kv_ops.devbind_revert_put(epoch, address, device_key, prev_bind, prev_devkey, perm=True, evicted=evicted, prev_evict=prev_evict)
                kv_ops.devbind_set(device_key, address, epoch, "perm")
                kv_ops.account_set_field(address, "devkey", device_key)
            else:
                kv_ops.devbind_revert_put(epoch, address, device_key, prev_bind, prev_devkey, perm=False, evicted=evicted, prev_evict=prev_evict)
                kv_ops.devbind_set(device_key, address, epoch)
            # THE RAW-BYTES ROW OF THIS SAME DEVICE (carried from betanet-8, where it was written below block 19800;
            # reflect_transaction passes it whenever it differs from the canonical key). If it backs ANOTHER identity, that identity loses the device exactly as an instant move would: it is
            # evicted and the legacy row removed, so neither its signature nor its statement-free renewals find a row that
            # points back at it. Journaled under "<address>|legacy" and restored first on rollback.
            if legacy_key:
                lb = kv_ops.devbind_get(legacy_key)
                if lb and lb[0] != address:
                    l_ev, l_prev_ev = None, None
                    if lb[0] != evicted:
                        l_ev = lb[0]
                        l_prev_ev = kv_ops.devevict_get(l_ev)
                        kv_ops.devevict_set(l_ev, l_prev_ev + [(epoch, _evict_voids(l_ev, epoch, height))])
                    # perm=True keeps the row's MODE in the record whatever it was ("perm" or "lease"): rollback restores
                    # the row exactly (the short record would restore a permanent binding as a lease)
                    kv_ops.devbind_revert_put(epoch, address + "|legacy", legacy_key, lb, None, perm=True,
                                              evicted=l_ev, prev_evict=l_prev_ev)
                    kv_ops.devbind_del(legacy_key)
            # STAMP THE HANDLE FOR EVERY CLASS, AND THE CREDENTIAL (every epoch; gen 25's LEASE_V2_EPOCH). `devkey` is the reverse
            # index — account -> the device that vouches for it — that a statement-free or signature renewal is
            # validated against, and what lets /get_account name the class; `devcred` is the COSE public key of the
            # WebAuthn credential the statement created, the key a signature renewal (LEASE_ASSERT_CLASSES) verifies.
            # The exact previous values go into the recert journal (hb_revert `fields`) so a rollback restores or
            # deletes both — the earlier attempt at this stamp (DEVICE_BIND_DEVKEY_ALL_EPOCH) forked one node because
            # its HEIGHT was wrong, not the rule; and it had no restore path for a leased class, which this has.
            prev_dk = acc_before.get("devkey") if isinstance(acc_before.get("devkey"), str) else None
            prev_dc = acc_before.get("devcred") if isinstance(acc_before.get("devcred"), str) else None
            fields = [prev_dk, prev_dc]
            # A NEW PHONE KEY EARNS AFTER IT HAS LASTED (protocol.PHONE_KEY_SEASON_HEIGHT): a phone key new to this
            # identity starts a season — its epoch is appended to `keystarts`, and the identity weighs nothing in the open
            # draw or the dividend until this key renews it FIDELITY_MIN_GAP_EPOCHS later (protocol.key_seasoning). A
            # statement whose certificate key or carried raw-bytes key IS the bound device proves the same phone (the NADO
            # app's first statement under its phone-id key) and starts nothing. The replaced list is journaled as the
            # third `fields` element. INVARIANT: compare against prev_dk, the device stamped BEFORE this statement — the
            # stamp below overwrites it.
            # A KEY COMING BACK HAS ALREADY LASTED (protocol.PHONE_KEY_RETURN_HEIGHT): from the height, a key whose own row
            # (prev_bind, read before this statement rewrote it) already names THIS identity, bound at least
            # FIDELITY_MIN_GAP_EPOCHS ago, starts nothing either — one phone signing with Google's passkey in the browser
            # and with the NADO app attests under two keys, and each switch between them restarted ~22 h at zero (a
            # tester, 2026-12-20: starts 12387, 12423, 12639 on one phone). A factory reset's key has no row and a key
            # moved from another identity has a row naming THAT identity, so both still season. INVARIANT: read
            # prev_bind, never the row as rewritten above (its epoch is now this one).
            from protocol import PHONE_KEY_SEASON_HEIGHT, PHONE_KEY_RETURN_HEIGHT, FIDELITY_MIN_GAP_EPOCHS
            _returning = (height is not None and int(height) >= PHONE_KEY_RETURN_HEIGHT
                          and isinstance(prev_bind, (list, tuple)) and len(prev_bind) >= 2 and prev_bind[0] == address
                          and int(epoch) - int(prev_bind[1]) >= FIDELITY_MIN_GAP_EPOCHS)
            if (height is not None and int(height) >= PHONE_KEY_SEASON_HEIGHT
                    and device_key.split(":", 1)[0] == "android-key" and device_key != prev_dk
                    and (prev_dk is None or prev_dk not in (cert_key, legacy_key)) and not _returning):
                prev_ks = acc_before.get("keystarts")
                prev_ks = [int(x) for x in prev_ks] if isinstance(prev_ks, list) else None
                fields.append(None if prev_ks is None else json.dumps(prev_ks))
                kv_ops.account_set_field(address, "keystarts", (prev_ks or []) + [int(epoch)])
            kv_ops.account_set_field(address, "devkey", device_key)
            if cred_pub:
                kv_ops.account_set_field(address, "devcred", str(cred_pub))
            else:
                kv_ops.account_del_field(address, "devcred")    # a hardware wallet / chip statement has no WebAuthn credential
            if height is not None and int(height) >= DEVICE_GROUP_CAP_HEIGHT:
                # the group is this DEVICE's: a statement that proves none clears the one a previous device left.
                # INVARIANT: journaled last, tagged "g:" (see the revert branch).
                fields.append("g:" + str(acc_before.get("devgrp") or ""))
                if group:
                    kv_ops.account_set_field(address, "devgrp", str(group))
                else:
                    kv_ops.account_del_field(address, "devgrp")
        prev = kv_ops.recert_latest(address)                    # previous recert epoch (before this one)
        acc = kv_ops.get_account(address)
        cur_fid = int(acc.get("fidelity", 0)) if acc else 0
        # CONTINUITY IS JUDGED BY THE PREVIOUS RECERT'S OWN GRANT (kv_ops.lease_of): a 7-day lease is continuous across a
        # 6-day gap, a 36-hour one is not — and a pre-gate recert reads as POSW_LEASE_EPOCHS, exactly the old rule.
        continuous = prev >= 0 and (epoch - prev) <= kv_ops.lease_of(address, prev)
        # THE RAMP LIVES IN protocol.fidelity_step — one function for this live apply and for the fraud-proof
        # replay (dividend_ops.fidelity_at_epoch). They used to be two hand-mirrored copies with a comment
        # begging them to stay in lockstep; a divergence false-slashes an honest settler. It carries the
        # anti-farm spacing (a recert closer than FIDELITY_MIN_GAP_EPOCHS renews the lease, earns nothing)
        # and the softened lapse (halve, not reset).
        net = fidelity_step(cur_fid, continuous, epoch - prev, epoch) - cur_fid
        kv_ops.recert_put(address, epoch)
        # THE GRANT (every epoch; gen 25's LEASE_V2_EPOCH was 0 from gen 26): this recert keeps the identity present for
        # its class's lease. The class is the statement's device when there is one, else the device already stamped on
        # the account (a statement-free or signature renewal); an identity with neither is on the historical lease until
        # its next statement.
        dk_now = device_key or (acc.get("devkey") if acc and isinstance(acc.get("devkey"), str) else None)
        cls = dk_now.split(":", 1)[0] if dk_now else None
        kv_ops.lease_grant_put(address, epoch, lease_epochs_for(cls, epoch))
        kv_ops.account_set(address, "registered", 1)
        if not kv_ops.account_adjust(address, "fidelity", net, floor_zero=True):
            raise AssertionError(f"Fidelity underflow for {address}")
        kv_ops.hb_revert_put(epoch, address, prev, net, fields)   # exact inverse for rollback
    return True


TPM_BOND_HOLDER = "tpm_enrol"    # the hold row's sender: a reserved name no account signs as, so no `auth` unhold reaches it


def apply_tpm_enrol_bond(transaction, block_height, logger, revert=False):
    """Escrow / exactly un-escrow a bonded tpm_enrol's bond (protocol.py "A COPIED CERTIFICATE BLOCKS NOBODY WHO BONDS").

    The bond is a HOLD ROW, paid back by release_holds like any held transfer: sender -> HOLD_ESCROW now, a row
    hold:<release>:<txid> naming TPM_BOND_HOLDER -> the refund address, released at the new record's expiry
    (h + enrol_window(h), the same pure function tpm_enrol.expiry reads), whether the record was proven or not.
    A pure function of the tx and its height, so apply and revert compute the same row; the release is always after h,
    so a rollback of the bond's own block finds the row still unpaid (release_holds of a later block is reverted first).
    INVARIANT: the amount escrowed here is exactly the amount validation admitted (transaction_ops.tpm_enrol_bonded).
    INVARIANT: the row's sender is TPM_BOND_HOLDER, never the tx's sender — auth_ops' unhold matches row[0] against
    the signing account, and a bond an attacker could unhold the next block would lock nothing."""
    from ops.transaction_ops import tpm_enrol_bonded, tpm_enrol_refund_to
    if not tpm_enrol_bonded(transaction, block_height):
        return
    from ops import kv_ops
    from ops.tpm_enrol import enrol_window
    h, amount = int(block_height), int(transaction["amount"])
    release = h + enrol_window(h)
    change_balance(address=transaction["sender"], amount=-amount, logger=logger, revert=revert)
    change_balance(address=HOLD_ESCROW, amount=amount, logger=logger, revert=revert)
    if revert:
        kv_ops.hold_del(release, transaction["txid"])
    else:
        kv_ops.hold_put(release, transaction["txid"], TPM_BOND_HOLDER, tpm_enrol_refund_to(transaction), amount)


def apply_tpm_enrol_tx(transaction, block_height, revert=False):
    """Apply / revert one of the four enrolment messages (ops/tpm_enrol).

    APPLY RE-RUNS THE STATE MACHINE rather than trusting validation. Validation ran the same transition as a
    dry run against the record as it stood then; between then and now another transaction in this very block
    may have changed it (two challengers landing together is the ordinary case). Only the transition applied
    HERE, against the record as it actually is, decides the state — the same discipline every other
    order-sensitive apply follows.
    """
    from ops import kv_ops, tpm_enrol as _te
    from protocol import CHAIN_ID
    recipient, sender = transaction["recipient"], transaction["sender"]
    data = transaction.get("data") or {}
    h = int(block_height)

    if recipient == "tpm_enrol":
        from ops import attest_native
        chain = [bytes.fromhex(x) for x in data["ek"]]
        pub = bytes.fromhex(data["pub"])
        # the SAME check validation ran, grace included (transaction_ops.cert_verdict) — or a record validated there
        # would fail to apply here
        from ops.transaction_ops import cert_verdict
        ek = cert_verdict(lambda t: attest_native.verify_ek(chain, t, height=h), _tpm_anchor_time(h))
        # THE SAME id validation derived (transaction_ops): the opener is in it from TPM_ENROL_OPENER_HEIGHT
        eid = _te.enrol_id_for(CHAIN_ID, str(ek["identity"]), _te.aik_name_hex(pub), sender, h)
    else:
        eid = str(data["id"])

    if revert:
        # The journal holds the record as it stood BEFORE this block (kv_ops.tpm_enrol_revert_put: first write wins),
        # and rollback reverts a block's messages last-to-first, so the FIRST revert for (h, eid) restores the whole
        # block's effect on this enrolment and every later one finds the journal gone. "Not found" therefore means
        # "already undone by a later message of this block" — or a block from before the gate.
        found, prev = kv_ops.tpm_enrol_revert_pop(h, eid)
        if not found:
            return
        # The chip is read from the record (the row before or after this block — the id binds the chip, so both
        # name the same one), since the message being reverted first need not be the tpm_enrol itself.
        cur = kv_ops.tpm_enrol_get(eid)
        ek_id = str((prev or cur or {}).get("ek") or "") or None
        if prev is None:
            kv_ops.tpm_enrol_del(eid)        # the row was CREATED in this block
        else:
            kv_ops.tpm_enrol_set(eid, prev)  # e.g. an expired record this block's tpm_enrol superseded
        if ek_id is None:
            return
        # RESTORE THE CHIP'S MARKER FROM ITS JOURNAL, NEVER BY DELETING IT (audit 2026-09-25, HIGH). This used to
        # set the marker to None whenever the row was created here — the prior value only for a chip's FIRST
        # enrolment. After an earlier attempt expired, rolling back the second left the chip with no marker where
        # every node that never applied the block still named the first; superseding an expired record under the
        # same id left the marker on that id instead of the one it replaced. The marker is in devbind, so in the
        # L1 root: a state-root split from a one-block reorg. INVARIANT: revert restores what apply journaled
        # (kv_ops.tpm_enrol_open_revert_put); it never re-derives a prior value.
        # INVARIANT: the retry count (retry spacing) is restored from its own journal, popped by the first
        # revert of this block to reach the chip, because apply journaled the value before the block changed it.
        rfound, rprev, rkey = kv_ops.tpm_retry_revert_pop(h, ek_id)
        if rfound:
            kv_ops.tpm_retry_set(rkey, rprev)
        mfound, mprev = kv_ops.tpm_enrol_open_revert_pop(h, ek_id)
        if mfound:
            # popped by the FIRST revert of this block to reach the chip (first-write-wins journal), so it restores
            # the marker as it stood before the block even when two enrolments of the chip landed in it
            kv_ops.tpm_enrol_open_set(ek_id, mprev)
        elif prev is None and kv_ops.tpm_enrol_open_for_ek(ek_id) == eid:
            # A block applied before the marker journal existed: the old behaviour is the best information there
            # is. Guarded on the marker still naming THIS enrolment so that, when the journal was already popped by
            # a later message of the same block, the value it restored is never clobbered.
            kv_ops.tpm_enrol_open_set(ek_id, None)
        return

    prev = kv_ops.tpm_enrol_get(eid)
    kv_ops.tpm_enrol_revert_put(h, eid, prev)
    if recipient == "tpm_enrol":
        # COMMIT, THEN DRAW (ops/tpm_enrol, audit 2026-09-27): the record is written with NO challengers — its dice
        # are two epochs away — and the first tpm_challenge materialises them.
        # INVARIANT: never draw here; a draw at the enrol is a draw the client could predict.
        from protocol import DEVICE_ATTEST_EK_CHALLENGERS_V2
        # TPM POOL v2: the POOL is frozen here (the dice are still two epochs away) and stored in the record with
        # its k, so the draw reads this snapshot and nothing later can move it; and the misses of the expired
        # record this one supersedes (same chip, same key, same id) are carried, or a retry would erase them.
        # TPM_POOL_V2_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): unconditional, since a block applying a
        # tx is never block 0 (genesis carries none). INVARIANT: every record written by apply is a v2 record.
        # INVARIANT: tpm_pool_v2 is the function validation checked pool_can_seat against; the journal above
        # holds `prev` whole, so a rollback restores the superseded record and its fields exactly.
        from ops.transaction_ops import tpm_pool_v2, tpm_carry_misses
        rec = _te.new_record(str(ek["identity"]), attest_native.ek_public_der(chain[0]),
                             _te.aik_name_hex(pub), pub, sender, h, [],
                             pool=sorted(tpm_pool_v2(h).items()), k=DEVICE_ATTEST_EK_CHALLENGERS_V2,
                             missed=tpm_carry_misses(prev, h),
                             # the certificate group of every register this enrolment proves (kv_ops row of 17 fields)
                             mfr=str(ek.get("manufacturer") or "") if h >= DEVICE_GROUP_CAP_HEIGHT else None)
    elif recipient == "tpm_challenge":
        # The journal above holds `prev` as it was — for a delayed record, with its set still empty — so a rollback
        # of the materialising challenge restores the undrawn record exactly (Rollback must be the exact inverse).
        # INVARIANT: materialise here AND in validation (transaction_ops), from the same pure function.
        from ops.transaction_ops import tpm_materialise_draw
        rec = _te.apply_challenge(tpm_materialise_draw(prev, h), sender, bytes.fromhex(data["blob"]),
                                  bytes.fromhex(data["enc"]), h)
    elif recipient == "tpm_commit":
        rec = _te.apply_commit(prev, sender, str(data["commit"]), h)
    else:
        # TPM_ENROL_V3_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): a wrong commitment FAILS the record at
        # every applied block (h >= 1). INVARIANT: validation passes the same flag for every block_height >= 1.
        rec = _te.apply_reveal(prev, sender, bytes.fromhex(data["secret"]), bytes.fromhex(data["seed"]), h,
                               fail_on_mismatch=True)
    kv_ops.tpm_enrol_set(eid, rec)
    if recipient == "tpm_enrol":
        # INVARIANT: journal the marker this overwrites BEFORE overwriting it — revert restores exactly that value
        # (audit 2026-09-25, HIGH: the revert used to delete the marker, splitting the root after a reorg of a
        # chip's second enrolment). Node-local journal; the devbind write below is unchanged.
        _ek_id = str(ek["identity"])
        _old = kv_ops.tpm_enrol_open_for_ek(_ek_id)
        # RETRY SPACING: a chip enrolling again after its CLIENT failed the last enrolment counts one more failure
        # (validation already held it to retry_ready_at). The prior count is journaled; revert restores it.
        # TPM_ENROL_V3_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): unconditional, an applied block is h >= 1.
        if _old:
            _old_rec = prev if str(_old) == eid else kv_ops.tpm_enrol_get(str(_old))
            if _te.client_failed(_old_rec, h):
                # charged to retry_key: (chip, the failed record's opener) — TPM_RETRY_OWNER_HEIGHT, inlined in G9.
                # The journal names the row it saved, so revert restores that row and never re-derives which one it was.
                _key = _te.retry_key(_old_rec, h)
                _n = kv_ops.tpm_retry_get(_key)
                kv_ops.tpm_retry_revert_put(h, _ek_id, _n, count_key=_key)
                kv_ops.tpm_retry_set(_key, _n + 1)
        kv_ops.tpm_enrol_open_revert_put(h, _ek_id, _old)
        kv_ops.tpm_enrol_open_set(_ek_id, eid)   # this chip's slot is taken until it expires


def _tpm_anchor_time(block_height):
    # INVARIANT: apply re-verifies the endorsement chain, so it must read the SAME clock validation read — delegate to
    # transaction_ops._anchor_time, never a block_timestamp of its own (protocol.py "CERTIFICATE VALIDITY READS AGREED
    # TIME": that field differs between honest nodes for one block, and apply here indexes ek["identity"] without
    # re-checking ek["ok"]).
    from ops.transaction_ops import _anchor_time
    return _anchor_time({}, block_height)


def apply_msgkey(address, kem_pub, txid, logger, revert=False):
    """Bind/rotate the sender's ML-KEM-768 messaging pubkey on their account (schemaless `kem_pub` field), so
    peers can DM them by address/alias with no off-chain prekey publish. Revert-symmetric: apply stashes the
    PRIOR kem_pub (or None) keyed by txid; revert restores it — or deletes the field if the account had none —
    so the account doc returns byte-identical. (Overwrites on key rotation, so a naive delete-on-revert would
    lose the earlier key; the txid-keyed revert record is what makes it exact.)"""
    if revert:
        found, prev = kv_ops.msgkey_revert_pop(txid)
        if (not found) or prev is None:
            kv_ops.account_del_field(address, "kem_pub")
        else:
            kv_ops.account_set_field(address, "kem_pub", prev)
    else:
        acc = kv_ops.get_account(address)
        prev = acc.get("kem_pub") if acc else None
        kv_ops.msgkey_revert_put(txid, prev)
        kv_ops.account_set_field(address, "kem_pub", kem_pub)
    return True


def apply_slash(address, height, logger, revert=False):
    """SLASHING core (#15 step 5C / #6): burn SLASH_BOND_PENALTY of `address`'s bonded stake for a
    proven offence at `height`, and record (address, height) so the same offence can't be slashed
    twice. Revert-symmetric: validate_transaction guarantees the offender held >= SLASH_BOND_PENALTY
    bonded BEFORE applying, so the dock never floors; rollback restores the bond (change_bonded with
    revert) and clears the slash record. The bonded coins are DESTROYED (the deterrent is the loss)."""
    change_bonded(address=address, amount=-SLASH_BOND_PENALTY, logger=logger, revert=revert)
    # BOOK THE DESTRUCTION into the burned-supply counter, exactly as apply_treasury_burn does for the
    # anti-hoard burn — slashing was the only remaining path that destroyed coin without recording it.
    # Unbooked, total_supply (TREASURY_GENESIS + produced - fees) over-reports by SLASH_BOND_PENALTY per
    # slash forever, which (a) feeds bond_elastic_mult_bps a too-large supply, so the bonded RATIO reads
    # low and the emission multiplier is lifted — a small permanent over-emission, deterministic on every
    # node so no state-root gate trips — and (b) pins invariants.check_l1_supply to ok=False from the first
    # slash onward, turning the leak detector into a permanently-red check nobody reads.
    index_totals(produced=0, fees=-SLASH_BOND_PENALTY if revert else SLASH_BOND_PENALTY)
    if revert:
        kv_ops.slash_clear(address, height)
    else:
        kv_ops.slash_record(address, height)

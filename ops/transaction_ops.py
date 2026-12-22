import json


from signatures import sign, verify, unhex
from ops.account_ops import get_account, reflect_transaction
from ops.address_ops import proof_sender, make_address, is_address
from ops.address_ops import validate_address
from ops.block_ops import get_block_number
from config import get_timestamp_seconds
from hashing import create_nonce, blake2b_hash, canonical_bytes
from ops import kv_ops
import protocol as _P
from protocol import (CHAIN_ID, MIN_TX_FEE, EPOCH_LENGTH, SLASH_BOND_PENALTY, B_MIN, FINALITY_DEPTH,

                      BLOB_MAX_BYTES, MAX_BLOB_BYTES_PER_BLOCK, BRIDGE_ESCROW, DIVIDEND_POOL,
                      POSW_ANCHOR_OFFSET, HTLC_MIN_TIMELOCK, TX_LANDING_WINDOW,
                      HTLC_MAX_TIMELOCK, SHIELD_ESCROW, RESERVED_RECIPIENTS, DEFAULT_NS, valid_namespace)


def _is_hex(s) -> bool:
    """non-empty, even-length (byte-aligned) hex string check"""
    return isinstance(s, str) and len(s) % 2 == 0 and len(s) > 0 and all(c in "0123456789abcdefABCDEF" for c in s)


def remove_outdated_transactions(transaction_list, block_number):
    """Mempool hygiene: keep only txs whose max_block is still ahead of the chain tip and within
    the TX_LANDING_WINDOW — anything outside can never be included, so holding it only bloats the pool."""
    cleaned = []
    for transaction in transaction_list:
        if block_number < transaction["max_block"] < block_number + TX_LANDING_WINDOW:
            cleaned.append(transaction)

    return cleaned


def get_transaction(txid, logger):
    """return transaction based on txid via a single indexed lookup"""
    try:
        entry = kv_ops.tx_get(txid)
        if not entry:
            return None

        block = get_block_number(number=entry["block_number"])
        if not block:
            return None

        for transaction in block["block_transactions"]:
            if transaction["txid"] == txid:
                return transaction

        return None

    except Exception as e:
        logger.error(f"Failed to get transaction {txid}: {e}")
        return None


def _seal(tx, keydict):
    """Finish a built transaction for `keydict`: name its signature scheme, lift a PAYING fee to that scheme's floor,
    then hash and sign (protocol.py "USER-SELECTABLE SIGNATURE SCHEMES"). An ML-DSA-44 keydict (no "alg") gets exactly
    the transaction it always got — no `alg`, the fee as built. `alg` and the fee ride in the txid, so both are set
    first. INVARIANT: every builder that signs with a user's keydict ends here, or an account of another scheme gets an
    untagged transaction its address cannot verify."""
    alg = keydict.get("alg")
    if alg and alg != _P.SIG_DEFAULT:
        tx["alg"] = alg
        if tx.get("fee"):
            tx["fee"] = max(int(tx["fee"]), MIN_TX_FEE * _P.SIG_SCHEME_SIZES[alg][2])
    tx["txid"] = create_txid(tx)
    tx["signature"] = sign(private_key=keydict["private_key"], message=unhex(tx["txid"]), alg=alg)
    return tx


def construct_attestation_tx(keydict, target_epoch, target_hash, max_block):
    """Build a SIGNED FFG attestation tx (#6) from a bonded validator's keydict: attests checkpoint
    (target_epoch, target_hash). Fee-exempt, zero-amount; pubkey-once carries public_key (the node
    relays its own attestations so its pubkey is established). max_block must be inside target_epoch."""
    tx = {"sender": keydict["address"], "recipient": "attest", "amount": 0,
          "timestamp": get_timestamp_seconds(),
          "data": {"target_epoch": int(target_epoch), "target_hash": target_hash},
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": 0}
    _seal(tx, keydict)
    return tx


# Attestation-equivocation slash heights are namespaced ABOVE any real block height so an FFG double-vote
# slash for epoch E can never collide with a block-authorship slash at block height E.
_ATTEST_SLASH_BASE = 1 << 40


def _validate_attest_fields(data: dict, tb: int, sender: str):
    """FFG attest field rules, shared by the historical `attest` recipient and the `duty` attest
    section — byte-identical semantics (historical replay must never drift)."""
    from ops.block_ops import get_block_hash_by_number
    epoch = data.get("target_epoch")
    target_hash = data.get("target_hash")
    assert isinstance(epoch, int) and not isinstance(epoch, bool), "Attest target_epoch must be an int"
    assert epoch == tb // EPOCH_LENGTH, "Attest target_epoch != max_block's epoch"
    acc = get_account(sender, create_on_error=False)
    assert acc and acc.get("bonded", 0) >= B_MIN, "Attester is not a bonded validator"
    assert not kv_ops.attestation_exists(epoch, sender), "Validator already attested this epoch"
    assert target_hash and get_block_hash_by_number(epoch * EPOCH_LENGTH) == target_hash, \
        "Attest target_hash is not the epoch checkpoint"


def _validate_commit_fields(data: dict, tb: int, sender: str):
    """RANDAO commit field rules (shared historical/duty): lands in the target's E-2, one per (sender, E)."""
    from ops.mining_ops import epoch_of
    E = data.get("target_epoch")
    assert isinstance(E, int) and not isinstance(E, bool) and E >= 2, "target_epoch must be an int >= 2"
    acc = get_account(sender, create_on_error=False)
    assert acc and acc.get("bonded", 0) >= B_MIN, "Commit/reveal sender is not a bonded validator"
    assert epoch_of(tb) == E - 2, "Commit must target a block in epoch E-2"
    # MUST be a str: commit_put does commitment.encode() at apply-time — a non-string (int/list/dict) passes
    # this truthiness gate but raises AttributeError inside incorporate_block on every node = network halt
    # (same poison class as the min_block/settle fixes).
    assert isinstance(data.get("commitment"), str) and data.get("commitment"), "Commit commitment must be a non-empty string"
    assert kv_ops.commit_get(sender, E) is None, "Already committed for this epoch"


def _validate_reveal_fields(data: dict, tb: int, sender: str):
    """RANDAO reveal field rules (shared historical/duty): lands in the target's E-1 FINALIZED window,
    opens the sender's own commitment, and each secret seeds the beacon at most once (audit fix)."""
    from ops.mining_ops import beacon_commitment
    E = data.get("target_epoch")
    assert isinstance(E, int) and not isinstance(E, bool) and E >= 2, "target_epoch must be an int >= 2"
    acc = get_account(sender, create_on_error=False)
    assert acc and acc.get("bonded", 0) >= B_MIN, "Commit/reveal sender is not a bonded validator"
    lo = (E - 1) * EPOCH_LENGTH
    hi = E * EPOCH_LENGTH - FINALITY_DEPTH - 1
    assert lo <= tb <= hi, "Reveal must land in epoch E-1's finalized window"
    secret = data.get("secret")
    # MUST be a str: reveal_put does secret.encode() at apply-time (halt-class poison if non-string), and
    # beacon_commitment hashes a list so it tolerates non-strings — so the type check has to be explicit here.
    assert isinstance(secret, str) and secret, "Reveal secret must be a non-empty string"
    commitment = kv_ops.commit_get(sender, E)
    assert commitment, "No matching commit for this reveal"
    assert beacon_commitment(secret) == commitment, "Reveal does not open the commitment"
    assert secret not in kv_ops.reveals_for_epoch(E), "This secret is already revealed for the epoch"


def construct_duty_tx(keydict, max_block, attest=None, commit=None, reveal=None, min_block=0):
    """Build the SIGNED merged per-epoch DUTY tx (doc/consensus-aggregation.md): the validator's FFG
    attest (landing epoch X), RANDAO commit (X+2) and reveal (X+1) sections — whichever are due —
    under ONE ML-DSA signature instead of three full txs. Fee-exempt committee duty.

    min_block > 0 (DUTY_WINDOW_ACTIVATION): the tx lands FLEXIBLY in [min_block, max_block] — the
    signed min_block is the propagation guard (no producer can front-run it), max_block carries every
    timing deadline (epoch / RANDAO-reveal clamps). min_block=0 builds the LEGACY exact-landing form."""
    data = {}
    if attest is not None:
        data["attest"] = attest
    if commit is not None:
        data["commit"] = commit
    if reveal is not None:
        data["reveal"] = reveal
    assert data, "duty tx needs at least one section"
    tx = {"sender": keydict["address"], "recipient": "duty", "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": data, "nonce": create_nonce(),
          "max_block": max_block, "chain_id": CHAIN_ID, "fee": 0,
          "public_key": keydict["public_key"]}
    if min_block and int(min_block) > 0:
        tx["min_block"] = int(min_block)   # inside the signed body: create_txid below binds it
    _seal(tx, keydict)
    return tx


def construct_tpm_tx(keydict, recipient, data, max_block, min_block=0):
    """Build a SIGNED enrolment message (doc/tpm-attestation-without-a-ca.md): `tpm_enrol`,
    `tpm_challenge`, `tpm_commit` or `tpm_reveal`. Fee-exempt, zero-amount, `data` carried in the signed
    body like every other proof-bearing tx.

    THE WINDOW MATTERS MORE HERE THAN ANYWHERE ELSE. Every message must land STRICTLY after the one it
    answers, and a flexible window is what makes that reachable: an exact landing height is one block that
    the tx must reach every producer in time for, and missing it kills an enrolment that then has to start
    over with a new attestation key. min_block gives the message a full inclusion delay to propagate;
    max_block is the deadline.
    """
    assert recipient in ("tpm_enrol", "tpm_challenge", "tpm_commit", "tpm_reveal", "tpm_ready"), recipient
    tx = {"sender": keydict["address"], "recipient": recipient, "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": data, "nonce": create_nonce(),
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": 0,
          "public_key": keydict["public_key"]}
    if min_block and int(min_block) > 0:
        tx["min_block"] = int(min_block)
    _seal(tx, keydict)
    return tx


def construct_slash_tx(keydict, proof, max_block):
    """Build the SIGNED fee-exempt slash tx from an equivocation proof (block-authorship or FFG
    attestation double-vote). Anyone may report — the unforgeable proof is the anti-spam — and the
    WATCHTOWER (memserver.maybe_watchtower_slash) is the automatic reporter: punishment must land
    because the protocol saw the offence, not because a human happened to."""
    tx = {"sender": keydict["address"], "recipient": "slash", "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": proof, "nonce": create_nonce(),
          "max_block": max_block, "chain_id": CHAIN_ID, "fee": 0,
          "public_key": keydict["public_key"]}
    _seal(tx, keydict)
    return tx


def verify_attestation_equivocation_proof(proof, judge_height=None):
    """Verify an FFG ATTESTATION double-vote: the SAME bonded validator SIGNED two attestations for the SAME
    target_epoch but DIFFERENT target_hash. proof = {"attest_a": <signed attest tx>, "attest_b": <signed
    attest tx>}. Returns (offender_address, target_epoch) when valid, else None. Unforgeable: only the
    key-holder can sign either attestation, and there is NO honest reason to attest two checkpoints for one
    epoch — so a valid proof is irrefutable evidence of a finality double-vote."""
    try:
        def _open(tx):
            if not isinstance(tx, dict) or tx.get("recipient") not in ("attest", "duty"):
                return None
            # CHAIN BINDING (critical): the attested content is {target_epoch, target_hash} — both
            # chain-INDEPENDENT (epoch numbering restarts at 0 at every genesis). Without this check an
            # attacker could pair a validator's attestation from a PREVIOUS chain generation with its
            # attestation for the same epoch number on THIS chain: both signatures verify, both bind to the
            # sender, the epochs match, and the target_hashes differ (different lineage) — a valid-looking
            # equivocation proof that burns an honest validator's bond, repeatable once per overlapping
            # epoch until the stake is gone. Old-generation bodies survive rerolls on disk and in backups,
            # so this is reachable in practice (it went live the moment betanet-8 was rerolled to
            # betanet-9). The block-authorship proof is implicitly chain-bound via parent_hash; this one
            # is not, so bind it explicitly. chain_id is inside the signed txid preimage, so it cannot be
            # forged onto a foreign-chain attestation.
            if tx.get("chain_id") != CHAIN_ID:
                return None
            pk, sig, txid, sender = tx.get("public_key"), tx.get("signature"), tx.get("txid"), tx.get("sender")
            if not (pk and sig and txid and sender) or not isinstance(sig, str):
                return None
            _d0 = tx.get("data") or {}
            if tx.get("recipient") == "duty":
                _d0 = _d0.get("attest") or {}
            from ops.auth_ops import key_valid_at
            _h = int(_d0.get("target_epoch", 0)) * EPOCH_LENGTH if isinstance(_d0.get("target_epoch"), int) else 0
            if not key_valid_at(pk, sender, _h, judge_height):         # the key must have authorized the sender THEN
                return None
            body = {k: v for k, v in tx.items() if k not in ("txid", "signature")}
            if create_txid(body) != txid:                              # txid binds the full attestation body
                return None
            # the attestation's own scheme: its `alg` rides in its txid (a tagged attestation is valid from
            # SIG_EVERYWHERE_HEIGHT; key_valid_at above already bound this key to the sender under its scheme)
            _alg = tx.get("alg")
            if _alg is not None and (not _P.sig_scheme_live(_alg, judge_height) or _alg == _P.SIG_DEFAULT):
                return None
            if not verify(signed=sig, public_key=pk, message=unhex(txid), alg=_alg):
                return None
            d = tx.get("data") or {}
            if tx.get("recipient") == "duty":                          # attest section inside a merged duty tx
                d = d.get("attest") or {}
            return sender, d.get("target_epoch"), d.get("target_hash")
        ra = _open((proof or {}).get("attest_a")); rb = _open((proof or {}).get("attest_b"))
        if not ra or not rb:
            return None
        (sa, ea, ha), (sb, eb, hb) = ra, rb
        if sa != sb or ea != eb or not isinstance(ea, int) or isinstance(ea, bool) or ea < 0:
            return None
        if not ha or not hb or ha == hb:                               # must be two DIFFERENT checkpoints
            return None
        return sa, int(ea)
    except Exception:
        return None


def resolve_slash(data, judge_height=None):
    """Resolve a slash proof — block-authorship OR FFG-attestation equivocation — to (offender, dedup_height).
    Attestation slashes are namespaced at _ATTEST_SLASH_BASE+epoch so they never collide with a block-height
    slash. Returns None if neither proof verifies. Shared by validate_transaction + reflect_transaction."""
    if isinstance(data, dict) and ("attest_a" in data or "attest_b" in data):
        r = verify_attestation_equivocation_proof(data, judge_height)
        return (r[0], _ATTEST_SLASH_BASE + r[1]) if r else None
    from ops.block_ops import verify_equivocation_proof
    r = verify_equivocation_proof(data, judge_height)
    return (r[0], r[1]) if r else None


def _signature_entry(kd, msg):
    """One signature entry by keydict `kd` over `msg`; a key of another scheme names it in `alg` (SIG_SCHEME_KEYS_HEIGHT),
    an ML-DSA-44 key carries none — absence is its only spelling."""
    alg = kd.get("alg")
    e = {"public_key": kd["public_key"], "signature": sign(private_key=kd["private_key"], message=msg, alg=alg)}
    if alg and alg != _P.SIG_DEFAULT:
        e["alg"] = alg
    return e


def sign_entries(body, signer_keydicts):
    """Finalize a drafted tx body for a CONFIGURED account: set the txid and a LIST of signature entries
    (one per keydict) over it. The body must not carry a top-level public_key (each entry carries its own)."""
    tx = {k: v for k, v in body.items() if k not in ("txid", "signature", "public_key")}
    tx["txid"] = create_txid(tx)
    msg = unhex(tx["txid"])
    tx["signature"] = [_signature_entry(kd, msg) for kd in signer_keydicts]
    return tx


def auth_pop(sender, cfg, keydict):
    """A new authenticator's proof of possession for `cfg` on `sender` (ops/auth_ops.pop_message)."""
    from ops.auth_ops import pop_message
    return sign(private_key=keydict["private_key"], message=pop_message(sender, cfg), alg=keydict.get("alg"))


def renew_pop(sender, keydict):
    """A renew-only key's proof of possession on `sender` (ops/auth_ops.renew_pop_message) — bound to the account, not to a
    config, so the app holding the key can make it before the wallet builds the config (protocol.py "A RENEW-ONLY KEY")."""
    from ops.auth_ops import renew_pop_message
    return sign(private_key=keydict["private_key"], message=renew_pop_message(sender), alg=keydict.get("alg"))


def construct_auth_tx(sender, signer_keydicts, data, fee, max_block, min_block=0):
    """Build a SIGNED `auth` tx (doc/key-rotation.md): data = {"op": "set", "cfg", "pop"} | {"op": "cancel"},
    authenticated by a LIST of signature entries — one per signer keydict, each a signature over the txid in
    the keydict's own scheme — the multisig wire shape. Fee-paying (never exempt), zero amount. The `sender` is the account being
    reconfigured; the signers are whichever of its authenticators are acting."""
    tx = {"sender": sender, "recipient": "auth", "amount": 0, "timestamp": get_timestamp_seconds(),
          "data": data, "nonce": create_nonce(), "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": int(fee)}
    if min_block:
        tx["min_block"] = int(min_block)
    tx["txid"] = create_txid(tx)
    msg = unhex(tx["txid"])
    tx["signature"] = [_signature_entry(kd, msg) for kd in signer_keydicts]
    return tx


def construct_bond_tx(keydict, amount, fee, max_block):
    """Build a SIGNED bond tx (used by the node's unattended AUTO-BOND loop): moves `amount` raw from
    the sender's spendable balance into bonded stake. A bond is an ordinary transfer whose recipient is
    the reserved name "bond" (account_ops.reflect_transaction handles the balance->bonded move), so the
    normal fee applies. Pubkey-once carries public_key (always safe; the node's pubkey is established)."""
    tx = {"sender": keydict["address"], "recipient": "bond", "amount": int(amount),
          "timestamp": get_timestamp_seconds(), "data": "",
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": int(fee)}
    _seal(tx, keydict)
    return tx


def construct_unbond_tx(keydict, amount, max_block):
    """Build a SIGNED unbond tx: moves `amount` raw from bonded stake back to spendable (after the unlock
    delay). FEE-EXEMPT — the node rejects a non-zero fee on an unbond, so a fully-bonded wallet can always
    exit. Mirror of construct_bond_tx; shared by the wallet, the CLI, and the headless agent."""
    tx = {"sender": keydict["address"], "recipient": "unbond", "amount": int(amount),
          "timestamp": get_timestamp_seconds(), "data": "",
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": 0}
    _seal(tx, keydict)
    return tx


def construct_withdraw_tx(keydict, amount, release_block, max_block):
    """Build a SIGNED withdraw tx — the SECOND half of leaving savings, which actually moves the coins.

    `unbond` only RECORDS a request: the amount stays bonded (still slashable, still selection-weighted)
    until a matured `withdraw` claims it. Consensus has always validated this recipient, but nothing in
    the tree could BUILD one — no wallet path, no CLI command, not even a constructor — so a user who
    unbonded watched their coins sit in limbo with no way to complete the exit. That is what this is.

    The data is SELF-DESCRIBING ({amount, release_block}) because apply/revert both read it: validation
    requires it to match the pending record exactly, and `max_block` must be >= release_block, since
    max_block IS the deterministic landing block the maturity check is made against. Fee-exempt, like
    unbond — a fully-bonded wallet with no spendable balance must always be able to get out.
    """
    tx = {"sender": keydict["address"], "recipient": "withdraw", "amount": 0,
          "timestamp": get_timestamp_seconds(),
          "data": {"amount": int(amount), "release_block": int(release_block)},
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": 0}
    _seal(tx, keydict)
    return tx


def construct_unbond_cancel_tx(keydict, amount, release_block, max_block, fee=MIN_TX_FEE):
    """Build a SIGNED unbond CANCEL (protocol.py "AN UNBOND STOPS EARNING AT ONCE"): the pending request
    {amount, release_block} is taken back and the stake stays bonded, earning again. The data must equal the pending
    record exactly (read it from /get_unbond); it pays the network fee, lifted to the key's scheme floor by _seal."""
    tx = {"sender": keydict["address"], "recipient": "unbond", "amount": 0,
          "timestamp": get_timestamp_seconds(),
          "data": {"op": "cancel", "amount": int(amount), "release_block": int(release_block)},
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": max(int(fee), MIN_TX_FEE)}
    _seal(tx, keydict)
    return tx


def _is_hex_str(s) -> bool:
    return isinstance(s, str) and len(s) % 2 == 0 and all(c in "0123456789abcdef" for c in s)


def _hex_bytes(v, cap: int, what: str) -> bytes:
    """A hex field from a transaction, size-capped. Lowercase-only and even-length so ONE encoding of a value
    exists: the txid commits `data` verbatim, so accepting "AB" and "ab" would make two distinct transactions
    carry the identical proof."""
    assert _is_hex_str(v) and 0 < len(v) <= cap * 2, f"{what} must be at most {cap} bytes of lowercase hex"
    return bytes.fromhex(v)


def _hex_list(v, max_items: int, cap: int, what: str) -> list:
    assert isinstance(v, list) and 0 < len(v) <= max_items, f"{what} must be 1..{max_items} entries"
    return [_hex_bytes(x, cap, what) for x in v]


def _anchor_time(transaction: dict, block_height: int) -> int:
    """The clock a certificate's validity is judged against at `block_height` — the ONE function every consensus
    certificate check reads (tpm_enrol validation, its apply in account_ops, verify_register_device).

    Never wall time: that makes validity node-local, and a certificate expiring mid-block would be valid on one node
    and expired on the next. Nor the anchor block's block_timestamp, the clock betanet-8 used below block 29000, which
    turned out to be node-local too — it is outside the block hash and every node stamps its own copy (protocol.py
    "CERTIFICATE VALIDITY READS AGREED TIME" carries the measurement). It is agreed_time(anchor height): the median of
    the bonded validators' own duty-transaction clocks in committed blocks, so a pruned node, an archive node and a
    node fed a re-stamped block by a lying peer reach the same verdict.
    INVARIANT: nothing here may read block_timestamp, time.time() or any stored block field other than committed
    transaction bodies; a certificate verdict must be a function of agreed data alone."""
    from protocol import POSW_ANCHOR_OFFSET
    return agreed_time(max(0, int(block_height) - POSW_ANCHOR_OFFSET))


_agreed_time_cache = {}                # {(lo, hi, hash of block hi-1): seconds}; bounded below


def agreed_time_window(height: int) -> tuple:
    """[lo, hi) of committed blocks agreed_time(height) reads: the CERT_CLOCK_WINDOW blocks before the start of
    `height`'s epoch — every one an ancestor of `height`, quantised so the answer is cached per epoch."""
    from protocol import CERT_CLOCK_WINDOW, EPOCH_LENGTH
    hi = (max(0, int(height)) // EPOCH_LENGTH) * EPOCH_LENGTH
    return max(1, hi - CERT_CLOCK_WINDOW), hi


def agreed_time(height: int) -> int:
    """AGREED TIME at `height` (protocol.py "CERTIFICATE VALIDITY READS AGREED TIME"): the median, over distinct senders, of the timestamps the
    bonded committee signed into its own duty transactions in agreed_time_window(height) — weighted by each sender's
    duty-committee SEATS (see the body); a window ending at block 0 keeps one sample per sender.

    WHY THIS AND NOT THE OTHERS. block_timestamp is outside the block hash and differs node to node for one block
    (measured 12 s apart) and a syncing peer can serve any value. chain_clock(height) is agreed but only assumes a
    cadence: on betanet-8 it ran 11.8 h behind after 2.3 days, which would refuse every freshly issued certificate.
    A duty tx's `timestamp` is inside its txid (so inside the block), written by the validator's own clock when it
    signs, and every node reads the same committed bodies — agreed data that tracks real time. One sample per sender
    (its latest in the window) and the MEDIAN: a minority of the committee cannot move it outside the honest range,
    the same trust the committee's FFG votes already carry. Lags real time by roughly the window plus the anchor
    offset (~30 min at 8 s blocks); CERT_NOT_BEFORE_GRACE absorbs that for freshly issued certificates.
    Fewer than CERT_CLOCK_MIN_SAMPLES senders (a newborn chain) falls back to chain_clock(hi), agreed as well.
    A block of the window this node does not hold DEFERS (WindowUnavailable), never guesses — the challenger draw's
    rule (2026-09-13: guessing from a partial window forked two nodes)."""
    from protocol import CERT_CLOCK_MIN_SAMPLES, chain_clock
    lo, hi = agreed_time_window(height)
    from ops.block_ops import get_block_hash_by_number
    # SEAT-WEIGHTED (2026-10-27 incident survey; cometbft CSA-2026-001 "Tachyon" is the same
    # class: a time median taken over a different set or weight than the votes it borrows its trust from). One sample
    # per DISTINCT SENDER let one holder split its stake into many B_MIN accounts and buy that many clock samples — the
    # per-key rules are linear (memory: per-key-rules-are-void) — and a seatless reveal-only duty counted too. Each
    # sender's latest SEATED sample weighs its seats in that tx's landing-epoch duty committee (the same
    # stake-weighted seats FFG and the committee use), a sender with no seat there weighs 0, and the answer is the
    # weighted median.
    # AGREED_TIME_SEATS_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): keyed on the WINDOW END hi, which is 0
    # for every height of epoch 0 — keep `>= 1` so that window keeps the per-sender rule it was judged under (it is
    # empty there anyway, but `seated` is also in the cache key). INVARIANT: same window, same rule.
    seated = int(hi) >= 1
    if seated:
        from ops.block_ops import duty_committee_for_epoch
        from ops.mining_ops import epoch_of
        committees = {}

        def seats_of(who, tb):
            e = epoch_of(int(tb))
            if e not in committees:
                try:
                    committees[e] = duty_committee_for_epoch(e)
                except Exception as exc:          # the anchor is missing here: defer, never guess (as a missing block)
                    raise WindowUnavailable(f"the certificate clock needs epoch {e}'s duty committee and this node "
                                            f"cannot derive it ({exc})", lo, hi) from None
            return int(committees[e].get(who, 0))
    # keyed on the window's LAST block hash too: a reorg reaching into the window must never be answered from memory
    key = (lo, hi, get_block_hash_by_number(hi - 1) if hi > lo else None, seated)
    if key in _agreed_time_cache:
        return _agreed_time_cache[key]
    latest = {}
    for h in range(lo, hi):
        block = get_block_number(h)
        if not block:
            raise WindowUnavailable(
                f"the certificate clock needs block {h} of the window [{lo},{hi}) and this node does not have it "
                f"— cannot judge certificate validity without it (sync the gap, do not guess)", lo, hi)
        for t in (block.get("block_transactions") or []):
            if t.get("recipient") not in _DUTY_RECIPIENTS:
                continue
            ts, who = t.get("timestamp"), t.get("sender")
            # an unvalidated field: only a sane integer counts (no bool, no float, no pre-2020 or far-future value)
            if who and isinstance(ts, int) and not isinstance(ts, bool) and 1_577_836_800 <= ts < (1 << 40):
                if seated:
                    w = seats_of(who, t.get("max_block", h))
                    if w > 0 and ts > latest.get(who, (0, 0))[0]:
                        latest[who] = (ts, w)
                elif ts > latest.get(who, 0):
                    latest[who] = ts
    if seated:
        pts = sorted((ts, who, w) for who, (ts, w) in latest.items())      # (time, sender): a total, agreed order
        total = sum(w for _ts, _who, w in pts)
        t = chain_clock(hi)
        if len(pts) >= CERT_CLOCK_MIN_SAMPLES:
            acc = 0
            for ts, _who, w in pts:                                          # the lower weighted median
                acc += w
                if 2 * acc >= total:
                    t = ts
                    break
    else:
        samples = sorted(latest.values())
        t = samples[(len(samples) - 1) // 2] if len(samples) >= CERT_CLOCK_MIN_SAMPLES else chain_clock(hi)
    if len(_agreed_time_cache) >= 64:
        _agreed_time_cache.clear()
    _agreed_time_cache[key] = t
    return t


def cert_verdict(verify_at, now: int) -> dict:
    """Run a certificate-chain check `verify_at(seconds) -> verdict` at the agreed clock, with the notBefore grace.

    The kernel checks notBefore <= now <= notAfter for every certificate at ONE instant. Agreed time lags real time
    (agreed_time), so a certificate issued minutes ago looks not-yet-valid. So a chain that fails
    at `now` is checked once more at now + CERT_NOT_BEFORE_GRACE and accepted if that passes: acceptance then means
    every notBefore <= now + grace and every notAfter >= now, so an EXPIRED certificate is never accepted by the
    grace (expiry is still judged at `now`). The one chain this can refuse that the ideal rule accepts is one whose
    certificates are valid together only strictly inside (now, now + grace) — a fresh certificate beside one expiring
    within the grace. Deterministic: both instants are agreed. (Betanet-8 ran one check at `now` below block 29000;
    every certificate check on betanet-9 runs at a height >= 1, where the grace always applied — protocol.py, the
    CERT_CLOCK_HEIGHT deletion note.)"""
    from protocol import CERT_NOT_BEFORE_GRACE
    v = verify_at(int(now))
    if v.get("ok"):
        return v
    v2 = verify_at(int(now) + CERT_NOT_BEFORE_GRACE)
    return v2 if v2.get("ok") else v


# Recent-producer weights, memoised on the window they cover. The window only moves when the tip does, and
# an enrolment message is validated by every node, so recomputing a 120-block scan per validation would be
# paid over and over for an answer that cannot have changed.
def _window_key(lo: int, hi: int) -> tuple:
    """Cache key for a scan over blocks [lo, hi): the bounds AND the hash of block hi-1. Block hashes chain, so that hash
    names every block of the window — a reorg reaching into the window (up to FINALITY_DEPTH blocks, inside one epoch)
    gives a new key instead of an answer computed from the replaced blocks. "" when the block is not held (the scan
    itself then defers).
    INVARIANT: every window cache whose answer can reach the state root keys on this, as _agreed_time does."""
    from ops.block_ops import get_block_hash_by_number
    return (int(lo), int(hi), (get_block_hash_by_number(hi - 1) or "") if hi > lo else "")


_tpm_producer_cache = [None]


# The duty transactions that prove a node runs the core loop. `duty` is the merged modern form; the
# three legacy singles are still accepted by consensus, so a node emitting either kind counts.
_DUTY_RECIPIENTS = ("duty", "attest", "commit", "reveal")


def _recent_producers(block_height: int) -> dict:
    """{address: duty transactions landed} over the window ending just before `block_height`.

    THE SIGNAL HAS TO MEAN "THIS NODE RUNS THE LOOP THAT ANSWERS CHALLENGES", and two earlier answers did
    not. Bonded stake measures capital: 22% of it sat behind a running node. Block production measures
    winning a draw: an open-lane miner produces from a browser wallet and runs no duty loop, so of 53
    producers measured over 240 blocks only 7 ran the software and the chance all three drawn challengers
    could answer was 0.2%.

    An FFG duty transaction — attest, commit or reveal — requires being a bonded validator running the
    core loop, and the challenger duty lives in that same loop. So this is not a proxy for the property
    we need; it is the property. A browser wallet cannot produce one.

    Reads committed blocks and nothing else, so a node replaying this in a year derives the same set.
    """
    from protocol import DEVICE_ATTEST_EK_PRODUCER_WINDOW as _W
    hi = int(block_height)
    lo = max(1, hi - _W)
    wkey = _window_key(lo, hi)
    entry = _tpm_producer_cache[0]
    if entry is not None and entry[0] == wkey:
        return dict(entry[1])
    weights = {}
    for h in range(lo, hi):
        block = get_block_number(h)
        if not block:
            continue
        for t in (block.get("block_transactions") or []):
            if t.get("recipient") in _DUTY_RECIPIENTS:
                who = t.get("sender")
                if who:
                    weights[who] = weights.get(who, 0) + 1
    _tpm_producer_cache[0] = (wkey, dict(weights))
    return weights


_tpm_proven_cache = [None]              # [{(lo, hi, hash of block hi-1): {address: weight}}], or [None] when cleared
_TPM_PROVEN_CACHE_WINDOWS = 8          # a delayed draw reads a window at most ~5 epochs behind the tip's


def proven_window(block_height: int) -> tuple:
    """[lo, hi) of blocks the challenger draw for `block_height` reads — quantised to the epoch.

    ONE DEFINITION. The production gate (history_duties._rules_evaluable_at_tip) has to name the same window
    the draw scans, so it can fill exactly the blocks the draw will need; two hand-mirrored copies of this
    arithmetic would be a fork waiting for someone to edit one of them."""
    from protocol import DEVICE_ATTEST_EK_PROVEN_WINDOW as _W, EPOCH_LENGTH
    hi = (int(block_height) // EPOCH_LENGTH) * EPOCH_LENGTH
    return max(1, hi - _W), hi


def _proven_challengers(block_height: int) -> dict:
    """{address: duty transactions landed} restricted to addresses that have ACTED as a challenger.

    A tpm_challenge, tpm_commit or tpm_reveal on chain is the only thing that distinguishes a node
    running the challenger loop from a WALLET that mines. A mining wallet bonds, registers, attests with
    its own TPM and lands the same FFG duties — on chain it is indistinguishable from a node — but it
    runs no daemon, so drawing it wastes a slot that can never be filled. Measured on this chain: the
    owner's own mining wallet drawn for a stranger's enrolment, one of three slots dead on arrival.

    QUANTISED TO THE EPOCH so the scan is cached rather than repeated per block: the window ends at the
    start of `block_height`'s epoch, which every node computes identically from committed blocks, and a
    node replaying this in a year derives the same set."""
    from protocol import DEVICE_ATTEST_EK_READY_WINDOW as _R
    lo, hi = proven_window(block_height)
    # SEVERAL WINDOWS AT ONCE (COMMIT, THEN DRAW, ops/tpm_enrol): a delayed enrolment is drawn
    # from the pool as of its ENROL block, read up to a few epochs after the tip's own window moved on, so a single
    # slot would thrash — two pending enrolments from different epochs meant two 6000-block rescans per block in the
    # challenger loop alone. INVARIANT: keep more than one window cached; `[0] = None` still clears it (tests do).
    wkey = _window_key(lo, hi)
    entry = _tpm_proven_cache[0] or {}
    if wkey in entry:
        return dict(entry[wkey])
    acted, duties = set(), {}
    # ONLY A CHALLENGER'S OWN ACTS (TPM_POOL_CHALLENGER_ACTS_HEIGHT, gen 28's gate, 1 from gen 29, inlined in G9):
    # tpm_commit is the ENROLLEE's message, so counting it let anyone buy a free seat by opening an enrolment and
    # committing garbage. The gate was keyed on `hi`, and a window with hi = 0 scans no block, so the rule is
    # unconditional. INVARIANT: never count an enrollee's tx here.
    for h in range(lo, hi):
        block = get_block_number(h)
        if not block:
            # A BLOCK WE CANNOT READ IS NOT AN EMPTY BLOCK (2026-09-13). This skipped it and carried on,
            # so the answer depended on which blocks happened to be on THIS node's disk — and the answer
            # picks the challengers, which enter the state root. Two nodes with gaps in this window
            # computed a smaller pool, drew different challengers, wrote a different state root, and
            # forked the chain away from nine nodes with complete history; the gap-ridden pair then raced
            # ahead unopposed while the correct majority sat frozen.
            #
            # THE THIRD OUTCOME, not a rejection. ProofUnavailable is this exact category and says so in
            # its own docstring: "rejecting it would fork the fleet along the axis of who happened to have
            # the data." A plain error would be worse than the bug — on OWN assembly the caller DROPS the
            # offending transaction and keeps building, so a gap-ridden node would quietly omit the
            # enrolment and diverge a second way. Deferring makes the node stall and backfill, which every
            # node applies identically, so a gap costs liveness on that node and never safety on the chain.
            raise WindowUnavailable(
                f"challenger draw needs block {h} of the window [{lo},{hi}) and this node does not have "
                f"it — cannot evaluate the enrolment rule without it (sync the gap, do not guess)", lo, hi)
        for t in (block.get("block_transactions") or []):
            r, who = t.get("recipient"), t.get("sender")
            if not who:
                continue
            if r in ("tpm_challenge", "tpm_reveal"):
                # ACTED. Having answered a challenge proves the loop was running, and it counts for the
                # full window because a challenger only acts when it is drawn — a node willing for hours
                # may simply not have been picked.
                acted.add(who)
            elif r == "tpm_ready" and h >= hi - _R:
                # SAID IT WILL. An announcement is a claim about RIGHT NOW, so it expires faster than
                # evidence of having acted: a node that stopped running must drop out of the pool
                # without anyone having to notice. Without it, a node that has never been drawn could
                # never become eligible at all.
                acted.add(who)
            elif r in _DUTY_RECIPIENTS:
                duties[who] = duties.get(who, 0) + 1
    out = {a: max(1, duties.get(a, 0)) for a in acted}
    kept = dict(_tpm_proven_cache[0] or {})
    kept[wkey] = dict(out)
    _tpm_proven_cache[0] = dict(sorted(kept.items())[-_TPM_PROVEN_CACHE_WINDOWS:])   # the newest windows
    return out


def _tpm_pool(block_height: int) -> dict:
    """{address: weight} the challenger draw for an enrolment opened at `block_height` samples from: identities that
    landed an FFG DUTY transaction in the recent window, weighted by how many (see _recent_producers for why duty and
    not stake or production) — restricted to the PROVEN challengers when at least k exist.

    PROVEN CHALLENGERS FIRST, duty senders only as a fallback. Eligibility earned by acting, where acting requires
    being drawn, would exclude everyone on a fresh chain and after any long quiet period — so when fewer than k have
    proven themselves the wider pool still runs the draw. Worse, but live, and it self-heals the moment k nodes have
    answered once.

    ONE DEFINITION, shared by the enrol-time check (pool_can_seat) and the materialisation of the draw, so the pool an
    enrolment was admitted against is exactly the pool it is later drawn from."""
    from protocol import DEVICE_ATTEST_EK_CHALLENGERS
    weights = _recent_producers(block_height)
    proven = _proven_challengers(block_height)
    if len(proven) >= DEVICE_ATTEST_EK_CHALLENGERS:
        weights = proven
    return weights


_tpm_presence_cache = [None]           # [{(lo, hi, hash of block hi-1): {address: distinct epochs}}], or [None] when cleared


def _duty_presence(block_height: int) -> dict:
    """{address: DISTINCT EPOCHS with a landed FFG duty tx} over proven_window(block_height) — the presence half of
    the v2 challenger pool (protocol.py "TPM CHALLENGER POOL v2").

    EPOCHS, NOT TRANSACTIONS. A count of duty txs rewards whoever lands the most of them; a distinct-epoch count asks
    the only question the pool needs — was this validator's loop running, epoch after epoch — and a burst cannot buy
    what steady presence earns. The epoch of a duty is the epoch of the block it landed in.

    THE SAME WINDOW AS _proven_challengers (proven_window: quantised to the epoch, ending at the start of the enrol
    block's epoch), so the production gate that fills that window (history_duties._rules_evaluable_at_tip) covers this
    scan too. A block of the window this node does not hold DEFERS (WindowUnavailable), never guesses: the pool
    enters the record, so a guess is a state-root split (the 2026-09-13 lesson). Cached per window, several at once,
    for the reason _proven_challengers gives."""
    from protocol import EPOCH_LENGTH
    lo, hi = proven_window(block_height)
    wkey = _window_key(lo, hi)
    entry = _tpm_presence_cache[0] or {}
    if wkey in entry:
        return dict(entry[wkey])
    seen = {}
    for h in range(lo, hi):
        block = get_block_number(h)
        if not block:
            # INVARIANT: a block we cannot read is not an empty block — see _proven_challengers
            raise WindowUnavailable(
                f"challenger pool needs block {h} of the window [{lo},{hi}) and this node does not have "
                f"it — cannot evaluate the enrolment rule without it (sync the gap, do not guess)", lo, hi)
        for t in (block.get("block_transactions") or []):
            if t.get("recipient") in _DUTY_RECIPIENTS:
                who = t.get("sender")
                if who:
                    seen.setdefault(who, set()).add(h // EPOCH_LENGTH)
    out = {a: len(e) for a, e in seen.items()}
    kept = dict(_tpm_presence_cache[0] or {})
    kept[wkey] = dict(out)
    _tpm_presence_cache[0] = dict(sorted(kept.items())[-_TPM_PROVEN_CACHE_WINDOWS:])
    return out


def tpm_record_faults(rec: dict) -> list:
    """The challengers at fault for v2 record `rec` once expired (ops/tpm_enrol.faults), its drawn set read from the
    record — the stored set, or the pure draw from its OWN snapshot when no challenge ever materialised it."""
    from ops import tpm_enrol as _te
    if not _te.is_v2(rec) or rec.get("state") == _te.STATE_PROVEN:
        return []
    drawn = None
    if rec.get("state") == _te.STATE_OPEN:
        try:
            drawn = tpm_drawn_challengers(rec, _te.expiry(rec))
        except ValueError as e:
            # epoch_beacon raises ValueError when its anchor block is missing locally: DEFER like a window gap, never
            # treat it as "nobody was drawn" (that would let a missing block decide who is excluded)
            a = (_te.draw_epoch(rec["h"]) - 1) * _P.EPOCH_LENGTH
            raise WindowUnavailable(f"challenger exclusion needs the beacon anchor block {a}: {e}", a, a + 1)
    return _te.faults(rec, drawn)


def _tpm_excluded(block_height: int) -> set:
    """Addresses left out of a v2 pool built at `block_height`: every challenger at fault (tpm_record_faults) for a v2
    record whose expiry lies in (block_height - TPM_MISS_EXCLUDE_BLOCKS, block_height], plus the misses a record carried
    over from the expired record it superseded ("missed", same window).

    THE CARRY IS WHAT MAKES THIS HOLD. A chip retries with the same attestation key, so its retry derives the same
    enrolment id and SUPERSEDES the expired record in place — the record that names the miss is overwritten exactly
    when the miss matters. apply_tpm_enrol_tx therefore copies the faults into the new record (tpm_carry_misses), and
    the scan reads them there. It also keeps validation (parent state) and apply (mid-block) in agreement when a
    supersede lands earlier in the same block. Reads state only; an expired record never changes again except by
    that supersede, so the answer is a pure function of the chain."""
    from protocol import TPM_MISS_EXCLUDE_BLOCKS
    from ops import tpm_enrol as _te
    h = int(block_height)
    out = set()
    # ONE DAY OF RECORDS, NOT THE WHOLE HISTORY (TPM_EXPIRY_INDEX_HEIGHT, 2026-12-19 review F2). A record can add to
    # `out` only while its reach (kv_ops.tpm_index_reach: its expiry, or a carried miss if later — a miss is carried
    # from a record that had already expired, so it never is) is above h - TPM_MISS_EXCLUDE_BLOCKS. Records written
    # below the gate are not indexed, so the index alone is used only once none of them can reach that far.
    # INVARIANT: the excluded set is identical either way; tests/test_the_enrolment_exclusion_reads_one_day_of_records
    # _from_its_gate.py compares the two scans record for record.
    rows = (kv_ops.tpm_enrols_reaching(h - TPM_MISS_EXCLUDE_BLOCKS) if tpm_index_covers(h)
            else kv_ops.tpm_enrols_all())
    for _eid, rec in rows:
        if not _te.is_v2(rec):
            continue                                  # legacy records fault nobody (rule 6: old records unchanged)
        for e, a in (rec.get("missed") or []):
            if h - TPM_MISS_EXCLUDE_BLOCKS < int(e) <= h:
                out.add(str(a))
        exp = _te.expiry(rec)
        if h - TPM_MISS_EXCLUDE_BLOCKS < exp <= h:
            out.update(tpm_record_faults(rec))
    return out


def tpm_index_covers(block_height: int) -> bool:
    """True when every enrolment that can still exclude a challenger at `block_height` is in the expiry index: no record
    written below TPM_EXPIRY_INDEX_HEIGHT reaches past its own expiry, and that expiry is below the gate plus the longest
    enrolment window (TPM_DRAW_DELAY_EPOCHS epochs of waiting for the draw, plus DEVICE_ATTEST_EK_ENROL_SHORT)."""
    from protocol import (TPM_EXPIRY_INDEX_HEIGHT, TPM_MISS_EXCLUDE_BLOCKS, TPM_DRAW_DELAY_EPOCHS, EPOCH_LENGTH,
                          DEVICE_ATTEST_EK_ENROL_SHORT)
    last_unindexed_reach = TPM_EXPIRY_INDEX_HEIGHT + TPM_DRAW_DELAY_EPOCHS * EPOCH_LENGTH + DEVICE_ATTEST_EK_ENROL_SHORT
    return int(block_height) - TPM_MISS_EXCLUDE_BLOCKS >= last_unindexed_reach


def tpm_carry_misses(prev, block_height: int) -> list:
    """The [expiry, address] misses a v2 record superseding `prev` at `block_height` must carry: prev's own faults
    and the misses prev itself carried, kept only while they can still exclude someone (expiry > block_height -
    TPM_MISS_EXCLUDE_BLOCKS), so the list is bounded by one exclusion period of retries."""
    from protocol import TPM_MISS_EXCLUDE_BLOCKS
    from ops import tpm_enrol as _te
    if not prev or not _te.is_v2(prev):
        return []
    floor = int(block_height) - TPM_MISS_EXCLUDE_BLOCKS
    out = {(int(e), str(a)) for e, a in (prev.get("missed") or []) if int(e) > floor}
    exp = _te.expiry(prev)
    if exp > floor:
        out.update((exp, a) for a in tpm_record_faults(prev))
    return [[e, a] for e, a in sorted(out)]


_epoch_duty_cache = [None]              # [(window key, frozenset of duty senders)]


def _duty_senders_in_epoch(e: int) -> frozenset:
    """Addresses that landed any FFG duty tx in a block of epoch `e`. A block of the epoch this node does not hold DEFERS
    (WindowUnavailable), never guesses — the answer reaches the state root through the pool. Cached on _window_key."""
    lo, hi = int(e) * EPOCH_LENGTH, (int(e) + 1) * EPOCH_LENGTH
    wkey = _window_key(lo, hi)
    entry = _epoch_duty_cache[0]
    if entry is not None and entry[0] == wkey:
        return entry[1]
    who = set()
    for h in range(lo, hi):
        block = get_block_number(h)
        if not block:
            raise WindowUnavailable(
                f"the reveal-miss rule needs block {h} of epoch {e} [{lo},{hi}) and this node does not have it "
                f"— cannot evaluate the challenger pool without it (sync the gap, do not guess)", lo, hi)
        for t in (block.get("block_transactions") or []):
            if t.get("recipient") in _DUTY_RECIPIENTS and t.get("sender"):
                who.add(t["sender"])
    out = frozenset(who)
    _epoch_duty_cache[0] = (wkey, out)
    return out


def _randao_unrevealed(block_height: int, candidates) -> set:
    """The `candidates` that committed a RANDAO secret for the epoch of `block_height` and were ABSENT from the reveal
    epoch — no duty tx of theirs landed in epoch E-1 — so the secret went unrevealed (empty for epochs 0-1). A validator present in E-1 whose reveal
    still missed is NOT excluded: the reveal window
    (E-1)*L .. E*L-FINALITY_DEPTH-1 is 14 blocks and TX_INCLUSION_DELAY leaves ~6 to start a duty that carries it,
    so a present validator's miss is a timing casualty, not absence (measured 2026-10-10: 122 of 173 misses).
    The window cannot widen: commits for E land in E-2, so a reveal before E-1 would let a late committer see secrets,
    and L1's epoch_beacon(E) reads E's reveals at block E*L, so they must be final by then.
    INVARIANT: a pure function of committed rows and blocks of epochs E-2..E-1, identical at every block of epoch E."""
    from ops.mining_ops import beacon_commitment
    # RANDAO_MISS_POOL_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): its `block_height < 1` test only ever
    # caught epoch 0, which `E < 2` below already returns empty for.
    E = int(block_height) // EPOCH_LENGTH
    if E < 2:
        return set()
    revealed = {beacon_commitment(sec) for sec in kv_ops.reveals_for_epoch(E)}
    missed = []
    for a in sorted(candidates):                      # point reads: commits is keyed sender|epoch
        c = kv_ops.commit_get(a, E)
        if c is not None and c not in revealed:
            missed.append(a)
    if not missed:
        return set()
    present = _duty_senders_in_epoch(E - 1)
    return {a for a in missed if a not in present}


def tpm_pool_v2(block_height: int) -> dict:
    """{address: weight} a v2 enrolment opened at `block_height` is drawn from (protocol.py "TPM CHALLENGER POOL
    v2"): ONLINE STAKE — bonded >= B_MIN now, an FFG duty landed in >= TPM_POOL_PRESENCE_MIN distinct epochs of the proven window,
    not excluded for a recent miss — weighted bonded // B_MIN.

    STAKE PRICES THE SEAT. Weighting by duty count let thin accounts earn seats cheaply; weighting by bonded stake
    makes a seat cost the capital it represents, and the presence floor keeps that stake to validators whose loop is
    actually running. Computed ONCE per enrolment, at its enrol block, and STORED in the record (ops/tpm_enrol
    new_record): the draw reads that snapshot, never this function at another height.
    INVARIANT: validation (pool_can_seat) and apply (the stored snapshot) call this one function."""
    from protocol import TPM_POOL_PRESENCE_MIN
    presence = _duty_presence(block_height)
    excluded = _tpm_excluded(block_height) | _randao_unrevealed(block_height, presence)
    out = {}
    for a in sorted(presence):
        if presence[a] < TPM_POOL_PRESENCE_MIN or a in excluded:
            continue
        acc = get_account(a, create_on_error=False)
        bonded = int((acc or {}).get("bonded", 0) or 0)
        if bonded >= B_MIN:
            out[a] = bonded // B_MIN
    return out


def tpm_drawn_challengers(rec: dict, block_height: int):
    """The challenger set of enrolment `rec` as a block at `block_height` sees it, or None when it is not drawn yet.

    A record whose first challenge landed answers with the stored set. A record with an empty set is drawn here — COMMIT, THEN DRAW (ops/tpm_enrol):
    keyed on the endorsement identity only, weighted by the pool as of the ENROL block, with the beacon of the draw
    epoch, and only from that epoch's first block on. A pure function of committed chain data, so the challenger
    loop, the relay's /tpm_enrolment and consensus all name the same set without it having been written yet.

    INVARIANT: the three inputs stay (rec["ek"], _tpm_pool(rec["h"]), epoch_beacon(draw_epoch(rec["h"]))). Keying on
    anything the client writes, or reading the pool or the beacon at `block_height`, re-opens the grind: the pool
    could be joined after the dice are known, and a beacon the client knew at the enrol is the original hole."""
    from protocol import DEVICE_ATTEST_EK_CHALLENGERS
    from ops.block_ops import epoch_beacon
    from ops import tpm_enrol as _te
    stored = list(rec.get("challengers") or [])
    if stored:
        return stored
    if int(block_height) < _te.draw_opens(rec["h"]):
        return None
    if _te.is_v2(rec):
        # TPM POOL v2: the pool and k are the record's own SNAPSHOT, taken at the enrol block before the dice existed.
        # INVARIANT: never recompute the pool here — a recomputation at any other height is a pool that can be joined
        # (or bonded into) after the beacon is known.
        return _te.challenger_set_exact(_te.draw_key(rec["ek"]), _te.pool_weights(rec),
                                        epoch_beacon(_te.draw_epoch(rec["h"])), _te.record_k(rec))
    return _te.challenger_set_exact(_te.draw_key(rec["ek"]), _tpm_pool(int(rec["h"])),
                                    epoch_beacon(_te.draw_epoch(rec["h"])), DEVICE_ATTEST_EK_CHALLENGERS)


def tpm_retry_view(rec: dict, tip: int) -> dict:
    """The retry fields /tpm_enrolment serves (retry spacing, TPM ENROLMENT v3): {"client_failed", "retry_ready_at"} —
    the first block a new enrolment of this chip validates at, by the SAME rule validate_transaction enforces (the
    record's expiry, plus the spacing when its client failed it).
    INVARIANT: a client told retry_ready_at = N is accepted at N and refused at N - 1."""
    from ops import tpm_enrol as _te
    # TPM_ENROL_V3_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): h = tip + 1 >= 1, so the spacing always applies
    h = int(tip) + 1
    failed = bool(_te.client_failed(rec, h))
    # the OPENER's view (it is the one a retry spacing can hold back; anyone else waits for the expiry alone)
    return {"client_failed": failed,
            "retry_ready_at": int(_te.retry_ready_at(rec, kv_ops.tpm_retry_get(_te.retry_key(rec, h)), h))}


def tpm_challengers_view(rec: dict, tip: int) -> dict:
    """The challenger fields /tpm_enrolment serves for `rec` at `tip`: {} for a record whose set is written, else
    {"challengers": the pure draw once its epoch has come, or k placeholders before, "draw_at", "draw_pending"}.

    NEVER AN EMPTY SET FOR AN OPEN RECORD. The shipped helper (apps/nado-tpm-attest enrol.rs) reads only
    len(challengers) and compares it with len(blobs): an empty list reads as "every drawn challenger answered", so
    it would activate nothing, commit to nothing, be refused, and exit — a client that cannot be rebuilt by us
    breaking on the delayed draw. k placeholders keep it printing "0/3 answered" and waiting, exactly as a slow draw does."""
    from ops import tpm_enrol as _te
    if rec.get("state") != "open" or rec.get("challengers"):
        return {}
    at = _te.draw_opens(int(rec.get("h") or 0))
    try:
        drawn = tpm_drawn_challengers(rec, tip)
    except Exception:
        drawn = None                         # this node cannot evaluate the draw yet; the placeholders still say "wait"
    k = _te.record_k(rec)                    # 5 for a v2 record: the helper then waits for "0/5 answered"
    full = bool(drawn) and len(drawn) == k
    return {"challengers": sorted(drawn) if full else [f"(drawn at block {at})"] * k,
            "draw_at": at, "draw_pending": not full}


def tpm_materialise_draw(rec: dict, block_height: int) -> dict:
    """`rec` with its challenger set filled in, for the tpm_challenge that is about to land at `block_height`.
    Validation and apply both call this before apply_challenge, so the dry run and the real transition see the same
    set; apply then STORES it, and every later message (commit, reveal, register) reads a written set exactly as it
    read the enrol-time draw's records on betanet-8. The record it was materialised from is what the rollback journal holds, so a revert puts
    the empty set back byte for byte. Raises AssertionError before the draw epoch or on a short set."""
    from ops import tpm_enrol as _te
    if rec.get("challengers"):
        return rec
    drawn = tpm_drawn_challengers(rec, block_height)
    assert drawn is not None, \
        f"this enrolment's challengers are drawn at block {_te.draw_opens(rec['h'])} — a challenge cannot land before"
    # Cannot be short for a record the enrol check admitted (same pool, exact sampling), but a short set is a weaker
    # proof, so it is never written: the record then simply expires and the chip re-enrols.
    assert len(drawn) == _te.record_k(rec), \
        "not enough independent challengers were in the pool this enrolment was opened against"
    out = dict(rec)
    out["challengers"] = sorted(str(a) for a in drawn)
    return out


def tpm_duty_bounds(rec: dict, tip: int) -> tuple:
    """(min_block, max_block) for a challenger's next message on `rec` sent at `tip` — ONE DEFINITION for the node's
    own challenger loop (tpm_duties.maybe_tpm_challenge) and the wallets' /tpm_duty, so a wallet is told exactly the
    window a node would use. THE DEADLINE IS THE ENROLMENT'S, THE WINDOW IS THE MEMPOOL'S: the last block the record
    accepts a message (expiry - 1), clamped to what the mempool admits with a margin to wait for inclusion. When
    min_block > max_block nothing sent now could land: the caller skips the duty."""
    from protocol import TX_INCLUSION_DELAY, TX_LANDING_WINDOW, RESERVED_TX_MARGIN
    from ops import tpm_enrol as _te
    tip = int(tip)
    return tip + TX_INCLUSION_DELAY, min(_te.expiry(rec) - 1, tip + TX_LANDING_WINDOW - RESERVED_TX_MARGIN)


def tpm_pending_duties(tip: int, live) -> dict:
    """{address: [duty, ...]} for every LIVE enrolment (`live`: kv_ops.tpm_enrols_live(tip=tip)) whose drawn
    challenger still owes a message — the index /tpm_duty serves, so a challenger that is a WALLET rather than a node
    learns it was drawn (v2 draws from online stake, and a wallet can hold that stake).

      "challenge"  the record is open and the address is drawn and has published no challenge;
      "reveal"     the record is in commit and the address has a challenge on chain and no reveal.
    Each duty is {"id", "action", "ekpub", "name", "min_block", "max_block", "expires_at"} (+ "blob", the address's own
    published challenge, on a reveal), the bounds from tpm_duty_bounds; a duty
    whose window cannot fit is omitted, as the node's loop skips it. Membership is asked of the draw at the tip
    (tpm_drawn_challengers), exactly as the loop asks it — a record whose draw epoch has not come names nobody yet.
    Read-only; a record this node cannot evaluate yet is skipped, never guessed."""
    from ops import tpm_enrol as _te
    out = {}
    for eid, rec in live:
        state = rec.get("state")
        if state not in (_te.STATE_OPEN, _te.STATE_COMMITTED):
            continue
        try:
            drawn = tpm_drawn_challengers(rec, tip) or []
        except Exception:
            continue                                 # a window or beacon this node does not hold yet
        lo, hi = tpm_duty_bounds(rec, tip)
        if lo > hi:
            continue
        blob_of = {b[0]: b[1] for b in (rec.get("blobs") or [])}
        reveals = {r[0] for r in (rec.get("reveals") or [])}
        if state == _te.STATE_OPEN:
            owed = [(a, "challenge") for a in drawn if a not in blob_of]
        else:
            owed = [(a, "reveal") for a in drawn if a in blob_of and a not in reveals]
        expires_at = int(rec["h"]) + _te.enrol_window(int(rec["h"]))
        for a, action in owed:
            duty = {"id": str(eid), "action": action, "ekpub": rec["ekpub"], "name": rec["name"],
                    "min_block": int(lo), "max_block": int(hi), "expires_at": expires_at}
            if action == "reveal":
                # THE CHALLENGE THIS ADDRESS PUBLISHED, so a wallet open on two devices reveals only from the device whose
                # secret reproduces it (the other device's challenge was refused as a duplicate and its secret is wrong).
                duty["blob"] = blob_of[a]
            out.setdefault(str(a), []).append(duty)
    for duties in out.values():
        duties.sort(key=lambda d: d["id"])
    return out


def register_device_challenge(sender: str, anchor_hash: str, max_block: int) -> bytes:
    """The 32-byte challenge a device must attest over: bound to the chain, the identity, the anchor block
    (fresh, unpredictable) and the landing block — an attestation can never be replayed for another identity
    or another lease. The wallet computes the same bytes (blake2bHash of the same list)."""
    from hashing import blake2b_hash
    return bytes.fromhex(blake2b_hash([CHAIN_ID, sender, anchor_hash, int(max_block)]))


def is_assert_device(dev) -> bool:
    """True when a register's `device` is a SIGNATURE RENEWAL (protocol.LEASE_ASSERT_CLASSES): a WebAuthn assertion
    {ad, cdj, sig, rp} by the credential a statement already bound — no attestation object, no enrolment id."""
    return (isinstance(dev, dict) and isinstance(dev.get("sig"), str) and isinstance(dev.get("ad"), str)
            and "att" not in dev and "id" not in dev)


def verify_register_assertion(transaction, anchor_hash):
    """SIGNATURE RENEWAL (gen 25's LEASE_V2_EPOCH, LEASE_ASSERT_CLASSES; doc/device-attestation.md §"Leases per class").
    The sender's account carries `devkey` (the device its statement bound) and `devcred` (that statement's WebAuthn
    credential, COSE); the devbind row must still point at the sender; the class must be one whose device key does not
    rotate; and the kernel verifies the assertion over THIS block's own challenge. Renews the lease exactly like a
    statement renewal and binds nothing. Raises AssertionError with the reason."""
    import base64 as _b64
    from protocol import DEVICE_ATTEST_RP_IDS, POSW_ANCHOR_OFFSET, LEASE_ASSERT_CLASSES, TPM_HELLO_RETIRED_HEIGHT
    from ops import attest_native
    dev = transaction["device"]
    height = int(transaction.get("max_block") or 0)                 # `register` lands EXACTLY at max_block
    # (the LEASE_V2_EPOCH "not enabled yet" assert is gone: that gate was epoch 0 from gen 26, true for every epoch)
    acc = get_account(transaction["sender"], create_on_error=False) or {}
    dk, dc = acc.get("devkey"), acc.get("devcred")
    assert isinstance(dk, str) and dk and isinstance(dc, str) and dc, \
        "signature renewal: this identity has no credential on chain — renew with a statement first"
    cls = dk.split(":", 1)[0]
    assert cls in LEASE_ASSERT_CLASSES, f"signature renewal is not available for a {cls} binding — renew with a statement"
    # WINDOWS HELLO IS RETIRED (protocol.py): the only assertion class is `tpm`, and the next chain accepts none of it.
    assert not (cls == "tpm" and height >= TPM_HELLO_RETIRED_HEIGHT), \
        "signature renewal: Windows Hello is retired — enrol this PC's chip with the NADO app (get.nadochain.com)"
    bound = kv_ops.devbind_get(dk)
    assert bound and bound[0] == transaction["sender"], \
        "signature renewal: the device that vouched for this identity now vouches for another — attest again"
    try:
        ad = _b64.b64decode(str(dev.get("ad", "")), validate=True)
        cdj = _b64.b64decode(str(dev.get("cdj", "")), validate=True)
        sig = _b64.b64decode(str(dev.get("sig", "")), validate=True)
        cose = bytes.fromhex(dc)
    except Exception:
        raise AssertionError("signature renewal is not valid base64")
    assert 37 <= len(ad) <= 4_000 and 0 < len(cdj) <= 4_000 and 0 < len(sig) <= 1_024, "signature renewal size out of bounds"
    rp = str(dev.get("rp", "") or "")
    assert 0 < len(rp) <= 253 and all(c.isalnum() or c in ".-" for c in rp), "device rp id malformed"
    anchor_block = get_block_number(max(0, height - POSW_ANCHOR_OFFSET))
    assert anchor_block and anchor_block.get("block_hash") == anchor_hash, "attestation anchor block unavailable"
    challenge = register_device_challenge(transaction["sender"], anchor_hash, height)
    verdict = attest_native.verify_assertion(cose, ad, cdj, sig, challenge, rp_ids=list(DEVICE_ATTEST_RP_IDS) + [rp])
    assert verdict.get("ok"), f"signature renewal rejected: {verdict.get('reason')}"
    return verdict


def is_ek_device(dev) -> bool:
    """True when a register's `device` is a VENDOR-ENDORSED TPM proof rather than a WebAuthn statement.
    Keyed on the presence of an enrolment id, which no WebAuthn statement carries — the two shapes share no
    field, so a statement can never be read as the other kind by accident."""
    return isinstance(dev, dict) and isinstance(dev.get("id"), str) and "att" not in dev


def verify_register_device_ek(transaction: dict, anchor_hash: str) -> dict:
    """Consensus check of a VENDOR-ENDORSED TPM register (doc/tpm-attestation-without-a-ca.md).

        device = {"ek": <64-hex endorsement identity>, "id": <32-hex enrolment id>,
                  "certinfo": <hex TPMS_ATTEST>, "sig": <hex signature>}

    WHAT MAKES THIS A REGISTRATION AND NOT A REPLAY. The enrolment proved, once, that an attestation key
    lives inside a chip a silicon vendor certified. It says nothing about WHEN, and a proof from last year is
    not evidence the machine still exists. So the register carries a FRESH TPM2_Certify under that key whose
    extraData is this block's own challenge — bound to this sender, this anchor and this landing height, so
    it can be replayed for no other identity and no other lease.

    THE SENDER NEED NOT BE THE ACCOUNT THAT OPENED THE ENROLMENT, and that is deliberate rather than an
    oversight. Whoever can make the chip sign this block's challenge holds the chip; an enrolment is public
    data and grants its opener nothing. What stops one chip becoming many identities is that the binding key
    below is the ENDORSEMENT identity, which is one per chip by manufacture — so a machine that enrols ten
    attestation keys, or whose owner changes, still holds exactly one identity at a time.
    """
    from ops import tpm_aik
    from ops.tpm_enrol import record_k
    dev = transaction.get("device") or {}
    height = int(transaction.get("max_block") or 0)      # `register` lands EXACTLY at max_block
    # DEVICE_ATTEST_EK_HEIGHT was 1 from gen 26 (deleted): only a max_block of 0 — block 0 is genesis, which carries
    # no transactions — still falls below it. Kept so the verdict for such a tx is unchanged.
    assert height >= 1, "vendor-endorsed TPM attestation is not enabled yet"
    eid = dev.get("id")
    assert isinstance(eid, str) and len(eid) == 32 and _is_hex_str(eid), "malformed enrolment id"
    rec = kv_ops.tpm_enrol_get(eid)
    assert rec, "no such enrolment"
    assert rec.get("state") == "proven", "this enrolment has not completed its challenges"
    # The endorsement identity rides in the tx so the BINDING KEY is a pure function of the transaction's own
    # bytes, exactly like every other device class: apply and revert then derive the same key with no DB read,
    # and a record that changed underneath could never move a binding.
    assert dev.get("ek") == rec["ek"], "the declared endorsement identity is not this enrolment's"
    # the record's OWN k: 3 for a legacy record (unchanged), 5 for a v2 one (protocol.py "TPM CHALLENGER POOL v2")
    assert len(rec["challengers"]) == record_k(rec), \
        "this enrolment was proved against the wrong number of challengers"
    cert_info = _hex_bytes(dev.get("certinfo"), 2048, "certInfo")
    sig = _hex_bytes(dev.get("sig"), 1024, "certify signature")
    challenge = register_device_challenge(transaction["sender"], anchor_hash, height)
    try:
        detail = tpm_aik.verify_certify(bytes.fromhex(rec["pub"]), cert_info, sig, challenge)
    except ValueError as e:
        raise AssertionError(f"vendor-endorsed attestation rejected: {e}")
    return {"ok": True, "fmt": "ek", "ek": rec["ek"], "enrol": eid, "detail": detail,
            "root_sha256": "", "aaguid": ""}


def verify_register_device(transaction: dict, anchor_hash: str) -> dict:
    """Consensus check of transaction["device"] = {"att": b64, "cdj": b64, "rp": str}. Deterministic: the
    certificate validity clock is the ANCHOR block's timestamp (never wall time), the roots are the pinned
    set, the accepted rp ids are protocol.DEVICE_ATTEST_RP_IDS plus the tx's own declared rp (the rp id is a
    phishing control, not the Sybil control — the secure-element chain is). Raises AssertionError on any
    failure; returns the kernel's verdict dict on success."""
    import base64 as _b64
    from protocol import DEVICE_ATTEST_FORMATS, DEVICE_ATTEST_RP_IDS, POSW_ANCHOR_OFFSET
    from ops import attest_native
    dev = transaction.get("device")
    assert isinstance(dev, dict), "Missing device attestation (a registered identity must be a real phone)"
    if is_ek_device(dev):                       # vendor-endorsed TPM: a certify, not a WebAuthn statement
        return verify_register_device_ek(transaction, anchor_hash)
    try:
        att = _b64.b64decode(str(dev.get("att", "")), validate=True)
        cdj = _b64.b64decode(str(dev.get("cdj", "")), validate=True)
    except Exception:
        raise AssertionError("device attestation is not valid base64")
    assert 0 < len(att) <= 64_000 and 0 < len(cdj) <= 4_000, "device attestation size out of bounds"
    rp = str(dev.get("rp", "") or "")
    assert 0 < len(rp) <= 253 and all(c.isalnum() or c in ".-" for c in rp), "device rp id malformed"
    anchor_block = get_block_number(max(0, int(transaction["max_block"]) - POSW_ANCHOR_OFFSET))
    assert anchor_block and anchor_block.get("block_hash") == anchor_hash, "attestation anchor block unavailable"
    # THE CERTIFICATE CLOCK IS _anchor_time, never this block's own block_timestamp read inline: that field is outside
    # the block hash and differs node to node for the same block (protocol.py "CERTIFICATE VALIDITY READS AGREED
    # TIME"). `register` lands exactly at max_block, so max_block is the height the clock is read at. The anchor block
    # is still read above — the challenge binds its HASH, which is committed — but its timestamp must never decide
    # validity. INVARIANT: never pass the anchor block's timestamp (or the block) into the clock.
    now = _anchor_time(transaction, int(transaction["max_block"]))
    challenge = register_device_challenge(transaction["sender"], anchor_hash, int(transaction["max_block"]))
    # the notBefore grace (cert_verdict): agreed time lags, a phone's certificate may be minutes old
    # THE CHAIN RULE IS THE ONE IN FORCE AT max_block (protocol ATTEST_CHAIN_STRICT_HEIGHT), passed as `height`: leaving
    # it out means "the newest rule" (advisory), and a replay of an older register would then be judged by a rule that
    # did not exist when it landed. INVARIANT: every consensus call of attest_native.verify/verify_ek passes height.
    verdict = cert_verdict(lambda t: attest_native.verify(att, cdj, challenge, t, rp_ids=list(DEVICE_ATTEST_RP_IDS) + [rp],
                                                          height=int(transaction["max_block"])),
                           now)
    assert verdict.get("ok"), f"device attestation rejected: {verdict.get('reason')}"
    fmt = verdict.get("fmt")
    assert fmt in DEVICE_ATTEST_FORMATS, f"device attestation format not accepted: {fmt}"
    # PER-DEVICE-CLASS CONSTRAINTS (doc/device-attestation.md — none of these may be spoofable):
    #   apple / android-key: the vendor root reached is the whole proof (chain verified by the kernel).
    #   tpm: the chain must end at Microsoft's TPM root and the AIK certificate's TPM manufacturer must be a physical
    #        maker (Microsoft's own id is a virtual TPM). On gen 25 below 41200 it ALSO had to carry the Windows Hello
    #        hardware AAGUID — see the regression note below.
    #   packed: the AAGUID must be a FIDO2 authenticator with full attestation in the pinned metadata snapshot AND
    #        the chain must end at one of THAT authenticator's own roots.
    from protocol import (DEVICE_ATTEST_TPM_AAGUIDS, DEVICE_ATTEST_TPM_MANUFACTURERS, DEVICE_ATTEST_FIDO_AAGUID_ROOTS,
                          DEVICE_ATTEST_ROOT_FINGERPRINTS)
    aaguid, root = str(verdict.get("aaguid") or ""), str(verdict.get("root_sha256") or "")
    if fmt == "tpm":
        # NEVER JUDGE A TPM STATEMENT BY ITS AAGUID AGAIN (2026-09-10). The AAGUID names the Windows Hello FLAVOUR
        # (hardware / "VBS" / "software"), not where the key lives: a real Intel-PTT PC produced four statements under
        # the "VBS" AAGUID 9ddd1817 that the kernel verified end to end — Microsoft TPM root, manufacturer INTC, a
        # TPM_ST_ATTEST_CERTIFY over the credential's own pubArea — and this line threw every one of them away, while
        # the wallet told the owner to disable Credential Guard. A key that is genuinely NOT in a TPM cannot produce a
        # certify at all: Windows returns fmt "none" and the format assert above already refuses it. The three asserts
        # that remain ARE the proof (pinned Microsoft root + physical manufacturer + the kernel's certify check), and
        # the binding is the AIK certificate either way (one per physical TPM per Windows account), so widening this
        # cannot buy an attacker an extra identity. Height-gated because it is a consensus rule: `register` lands
        # EXACTLY at max_block (block_ops._lands_flexibly), so max_block IS this tx's landing height. The gate
        # (DEVICE_ATTEST_TPM_ANY_AAGUID_HEIGHT) was 1 from gen 26 and is deleted; only a max_block below 1 — a tx that
        # can never land, block 0 being genesis — still met the old rule, and keeps it so its verdict is unchanged.
        if int(transaction.get("max_block") or 0) < 1:
            assert aaguid in DEVICE_ATTEST_TPM_AAGUIDS, "tpm attestation: not the Windows Hello hardware authenticator"
        assert root in DEVICE_ATTEST_ROOT_FINGERPRINTS, "tpm attestation: chain does not end at the pinned Microsoft TPM root"
        assert str(verdict.get("tpm_manufacturer") or "").upper() in DEVICE_ATTEST_TPM_MANUFACTURERS, \
            f"tpm attestation: TPM manufacturer {verdict.get('tpm_manufacturer')} is not a physical TPM maker"
    elif fmt == "packed":
        roots_for = DEVICE_ATTEST_FIDO_AAGUID_ROOTS.get(aaguid)
        assert roots_for, "packed attestation: AAGUID is not a FIDO2 authenticator with full attestation"
        assert root in roots_for, "packed attestation: chain does not end at this authenticator's own root"
    elif fmt == "trezor":
        # the kernel reports the model (T2B1/T3B1/T3T1/T3W1) from the device certificate's CN and the sha256 of the
        # bare root KEY that signed the CA certificate; that key must be one of THAT model's pinned roots
        from protocol import DEVICE_ATTEST_TREZOR_ROOTS
        import hashlib as _h
        keys = DEVICE_ATTEST_TREZOR_ROOTS.get(aaguid)
        assert keys, f"trezor attestation: model {aaguid} is not accepted"
        assert root in {_h.sha256(bytes.fromhex(k)).hexdigest() for k in keys}, \
            "trezor attestation: CA certificate is not signed by this model's pinned Trezor root"
        # THE REAL DEVICE CERTIFICATE HAS NO serialNumber (2026-09-14). The kernel used to refuse on that alone; the
        # first real Trezor Safe statement to reach the fleet (the operator's tap for the LA node) failed exactly there
        # with every cryptographic check passed. trezorlib tolerates its absence and nothing consumes it (binding key
        # = sha256 of the certificate, model = CN), so the serial is not required. `register` lands exactly at max_block;
        # the gate (DEVICE_ATTEST_TREZOR_SERIAL_OPTIONAL_HEIGHT) was 1 from gen 26 and is deleted — only a max_block
        # below 1 (a tx that can never land) still met the historical refusal, and keeps it so its verdict is unchanged.
        if int(transaction.get("max_block") or 0) < 1:
            from ops.device_attest import cbor_decode, cert_subject_has_serial
            _x5c = ((cbor_decode(att) or {}).get("attStmt") or {}).get("x5c") or []
            assert _x5c and cert_subject_has_serial(_x5c[0]), \
                "device attestation rejected: trezor: device certificate has no serialNumber"
    elif fmt == "ledger":
        from protocol import DEVICE_ATTEST_LEDGER_ISSUER_KEYS
        import hashlib as _h
        assert root in {_h.sha256(bytes.fromhex(k)).hexdigest() for k in DEVICE_ATTEST_LEDGER_ISSUER_KEYS}, \
            "ledger attestation: device certificate is not signed by the pinned Ledger issuer key"
    else:
        assert root in DEVICE_ATTEST_ROOT_FINGERPRINTS, "attestation chain does not end at a pinned vendor root"
    return verdict


def construct_register_tx(keydict, max_block, posw_proof=None, device=None):
    """Build a SIGNED open-lane registration/renewal tx. FEE-EXEMPT + zero-amount; carries the sequential
    PoSW proof (ops.posw.prove of posw.challenge_bytes(sender, anchor-block-hash)) that gates open-lane entry.
    posw rides in the signed body (create_txid commits it — only public_key is excluded), exactly like the
    browser's buildRegisterTx, so the node validates a CLI/agent registration identically to a wallet one."""
    tx = {"sender": keydict["address"], "recipient": "register", "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": "",
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": 0}
    if posw_proof is not None:
        tx["posw"] = posw_proof          # retired at gen 25: ignored by validation, kept for old callers
    if device is not None:
        tx["device"] = device            # {"att", "cdj", "rp"} — committed by the txid like posw
    _seal(tx, keydict)
    return tx


def construct_msgkey_tx(keydict, kem_pub, max_block, fee=0):
    """Build a SIGNED on-chain messaging-key tx. FEE-EXEMPT + zero-amount identity tx (recipient 'msgkey')
    that BINDS the sender's ML-KEM-768 encryption pubkey (`kem_pub`, 2368 hex chars) to their on-chain
    account, so anyone can DM them by address/alias with no off-chain prekey publish. kem_pub rides top-level
    in the SIGNED body (create_txid commits it — only public_key is excluded), exactly like register's `posw`,
    so the browser's buildMsgkeyTx and the node agree byte-for-byte. Key rotation is allowed (a later msgkey
    overwrites; apply_msgkey is revert-symmetric)."""
    tx = {"sender": keydict["address"], "recipient": "msgkey", "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": "",
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": int(fee), "kem_pub": kem_pub}   # fee: a ROTATION pays MIN_TX_FEE
    _seal(tx, keydict)
    return tx


def blob_payload_size(payload) -> int:
    """True canonical byte length of a blob payload (for the DA size cap) — deterministic across nodes."""
    return len(canonical_bytes(payload))


def block_blob_bytes(transactions) -> int:
    """Total opaque blob bytes carried by a block's transactions (data-availability weight)."""
    return sum(blob_payload_size(t.get("data")) for t in transactions if t.get("recipient") == "blob")


def assert_block_blob_cap(transactions):
    """CONSENSUS check (doc/execution-layer.md §3.3): a single block may not carry more than
    MAX_BLOB_BYTES_PER_BLOCK of blob data, so DA growth stays within what phones download/relay."""
    total = block_blob_bytes(transactions)
    assert total <= MAX_BLOB_BYTES_PER_BLOCK, \
        f"Block blob bytes {total} exceed per-block cap {MAX_BLOB_BYTES_PER_BLOCK}"
    return True


def block_budget(transactions):
    """(transaction count, canonical bytes) of a block's set: the two quantities the block budget bounds."""
    return len(transactions), sum(len(canonical_bytes(t)) for t in transactions)


def _budget_order(transactions):
    """Duty transactions first (consensus participation: bounded by the committee, and timing-critical), then the rest,
    each in txid order — the order every honest producer fills a block in, so all of them drop the same excess."""
    return sorted(transactions, key=lambda t: (t.get("recipient") != "duty", t.get("txid", "")))


def assert_block_budget(transactions, block_number):
    """CONSENSUS (the block budget; 2026-10-27 incident survey: aleo snarkVM#3443 enforced a block-wide limit only
    when BUILDING, so a malicious producer's block was accepted by every validator; Namada #5050 measured a 42 s
    CheckTx). Every per-tx cap existed, but nothing bounded the WORK one block can demand of every node that validates it.
    From block 1 a block carries at most MAX_BLOCK_TXS transactions and MAX_BLOCK_TX_BYTES canonical bytes. The SAME
    bound is applied when assembling (cap_block_budget), so an honest block always passes."""
    from protocol import MAX_BLOCK_TXS, MAX_BLOCK_TX_BYTES
    # BLOCK_BUDGET_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `< 1` kept so genesis answers as before, and
    # it must match cap_block_budget's test below — the assembler and the validator apply one bound or none.
    if int(block_number) < 1:
        return True
    n, b = block_budget(transactions)
    assert n <= MAX_BLOCK_TXS, f"Block carries {n} transactions, over the per-block budget of {MAX_BLOCK_TXS}"
    assert b <= MAX_BLOCK_TX_BYTES, f"Block carries {b} transaction bytes, over the per-block budget of {MAX_BLOCK_TX_BYTES}"
    return True


def cap_block_budget(transactions, block_number, logger=None):
    """Assembly helper: from block 1 keep transactions, in _budget_order, while the block stays within
    MAX_BLOCK_TXS and MAX_BLOCK_TX_BYTES, so an assembled block always passes assert_block_budget. Every honest producer
    keeps the same prefix; a dropped transaction waits for a later block (its own max_block permitting)."""
    from protocol import MAX_BLOCK_TXS, MAX_BLOCK_TX_BYTES
    if int(block_number) < 1:                  # BLOCK_BUDGET_HEIGHT, inlined in G9: the same test as assert_block_budget
        return transactions
    out, used = [], 0
    for t in _budget_order(transactions):
        sz = len(canonical_bytes(t))
        if len(out) >= MAX_BLOCK_TXS or used + sz > MAX_BLOCK_TX_BYTES:
            if logger:
                logger.warning(f"block budget: leaving {t.get('txid', '')[:12]}… for a later block")
            continue
        used += sz
        out.append(t)
    return out


def cap_block_blobs(transactions, logger=None):
    """Assembly helper: keep every non-blob tx, but admit blob txs (deterministically, in txid order)
    only while their cumulative payload stays within MAX_BLOB_BYTES_PER_BLOCK — so an assembled block
    always passes assert_block_blob_cap. Every honest producer drops the SAME excess blobs (txid order),
    so the built block is identical across nodes. A dropped blob must be resubmitted at a later target."""
    out, used = [], 0
    for t in sorted(transactions, key=lambda x: x.get("txid", "")):
        if t.get("recipient") == "blob":
            sz = blob_payload_size(t.get("data"))
            if used + sz > MAX_BLOB_BYTES_PER_BLOCK:
                if logger:
                    logger.warning(f"DA cap: dropping blob {t.get('txid', '')[:12]}… ({sz}B) from block")
                continue
            used += sz
        out.append(t)
    return out


def construct_blob_tx(keydict, payload, max_block, fee, min_block=0):
    """Build a SIGNED data-availability blob tx: recipient is the reserved name "blob"; the OPAQUE
    execution-layer payload rides in `data`. L1 orders + stores it and burns the fee, never decoding it.
    min_block (submit_tip + TX_INCLUSION_DELAY) is the earliest height a producer may include it — see
    protocol.TX_INCLUSION_DELAY; 0 = immediate."""
    tx = {"sender": keydict["address"], "recipient": "blob", "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": payload,
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": int(fee)}
    if int(min_block) > 0:
        tx["min_block"] = int(min_block)
    _seal(tx, keydict)
    return tx


def construct_dividend_withdraw_tx(keydict, amount, nonce, proof, max_block, min_block=0):
    """Build a SIGNED presence-dividend claim: recipient 'dividend_withdraw', fee-exempt, self-claimed
    (data.addr == sender). Releases a COLLECTED {addr, amount, nonce} from the DIVIDEND_POOL once its
    Merkle proof verifies against the settled execution-layer root (validate_transaction checks that)."""
    tx = {"sender": keydict["address"], "recipient": "dividend_withdraw", "amount": 0,
          "timestamp": get_timestamp_seconds(),
          "data": {"addr": keydict["address"], "amount": int(amount), "nonce": str(nonce), "proof": proof},
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": 0}
    if int(min_block) > 0:
        # dividend_withdraw lands FLEXIBLY, so min_block is its propagation guard — without it the
        # claiming node includes its own claim the second it exists, before gossip delivers it anywhere,
        # and forks the chain (fork seed h66894). Same rule every flexibly-landing tx already follows.
        tx["min_block"] = int(min_block)
    _seal(tx, keydict)
    return tx


def construct_unshield_tx(keydict, amount, nonce, proof, max_block):
    """Build a SIGNED unshield claim: recipient 'unshield', fee-exempt, self-claimed (data.addr == sender), releasing a
    recorded {addr, amount, nonce} exit from SHIELD_ESCROW once its Merkle proof verifies against the settled exec root
    — what the wallet's claimUnshields builds. The node claims with it the fees its Stwo spend relay earned
    (ops/stwo_relay.py: each relayed spend pays the relay by an unshield exit to the node's address). EXACT landing
    (unshield is not a flexibly-landing recipient, block_ops._lands_flexibly): max_block is the block it lands in."""
    tx = {"sender": keydict["address"], "recipient": "unshield", "amount": 0,
          "timestamp": get_timestamp_seconds(),
          "data": {"addr": keydict["address"], "amount": int(amount), "nonce": str(nonce), "proof": proof},
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": 0}
    _seal(tx, keydict)
    return tx


def construct_settle_tx(keydict, exec_cursor, state_root, max_block, ns=DEFAULT_NS, proof=None,
                        proof_da=None, stwo=None):
    """Build a SIGNED execution-layer settlement attestation: recipient 'settle', data
    {exec_cursor, state_root[, ns][, proof]}, fee-exempt (fee 0) in the default namespace and MIN_TX_FEE in any other
    (from max_block 1). Posted by a bonded validator running an
    exec node. `ns` names the rollup namespace; the default namespace is omitted from `data` so default-layer
    settle txs stay byte-identical to the pre-namespace format.

    `proof` (optional) is the succinct SPARSE settlement proof (doc/zk-recursion.md §5c):
    {cursor, kv_pre, kv_post, rec, segments} — segments chain bound epochs over the KV half of the settled
    root (execnode/exec_root.py); `rec` is the (unchanged) records half. When present, EVERY node verifies it
    deterministically at block-validation and, on success, the root is settled TRUSTLESSLY (no bonded quorum
    needed) — see validate_transaction's `settle` branch: rnode(kv_pre, rec) must equal the committed settled
    tip (EXEC_GENESIS_ROOT for the first settlement) and rnode(kv_post, rec) must equal state_root."""
    d = {"exec_cursor": int(exec_cursor), "state_root": state_root}
    if ns != DEFAULT_NS:
        d["ns"] = ns
    if proof is not None:
        d["proof"] = proof
    if proof_da is not None:
        # DA-CARRIED PROOF. The inline `proof` above is ~97 MiB at protocol strength against a ~256 KiB
        # block and an 8 MiB submit cap, so it can never ride on chain — measured, doc/settle-proof-
        # transport.md §1. `proof_da` is the DA commitment for exactly those proof bytes, so the proof is
        # PUBLISHED and reconstructible by any node (da_fetch collects k-of-n verified shards and checks
        # the commitment round-trip) instead of existing only on the prover's disk.
        #
        # It does NOT yet settle the root trustlessly: that needs L1 to fetch and verify during block
        # validation inside the depth gate, which is a consensus change (§4 option 0/1). Until then the
        # root still rides the bonded quorum and this field makes the proof AVAILABLE and independently
        # checkable, which is the difference between a claim and evidence.
        d["proof_da"] = proof_da
    if stwo is not None:
        # G8: the DA commitment of an execnode/settle_b2 bundle proving the span from the justified settled tip to
        # (exec_cursor, state_root); L1 verifies it from protocol.STWO_SETTLE_HEIGHT (_stwo_settle_check) and refuses
        # the field below it.
        d["stwo"] = stwo
    # A NAMESPACE SETTLE PAYS (protocol.py "NO FREE REPEATABLE TRANSACTIONS"): outside the default namespace validation requires
    # fee >= MIN_TX_FEE, and this builder signed fee 0 for every namespace — so every settle an exec node posted for a
    # NADO_EXEC_NAMESPACES namespace was refused (found 2026-09-28 by the gen-28 rehearsal). The default namespace stays
    # fee 0, byte-identical. INVARIANT: this must charge exactly what the settle branch of validate_transaction demands
    # (`>= 1` there, gen 27's SPAM_HARDEN_HEIGHT at its gen-28 value; a max_block of 0 can never land anyway).
    from protocol import MIN_TX_FEE
    fee = MIN_TX_FEE if (ns != DEFAULT_NS and int(max_block) >= 1) else 0
    tx = {"sender": keydict["address"], "recipient": "settle", "amount": 0,
          "timestamp": get_timestamp_seconds(),
          "data": d,
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": fee}
    _seal(tx, keydict)
    return tx


def _treasury_spend_body(recipient, amount, memo, nonce, expiry):
    """Canonical {pid, spend} payload shared by treasury vote AND execute txs, so both derive the
    proposal id from the SAME normalized fields (memo None -> "") and a vote can only ever authorize
    exactly the payout that gets executed."""
    from hashing import treasury_proposal_id
    memo = memo or ""
    return {"pid": treasury_proposal_id(recipient, amount, memo, nonce, expiry),
            "spend": {"recipient": recipient, "amount": int(amount), "memo": memo, "nonce": nonce, "expiry": int(expiry)}}


def construct_treasury_vote_tx(keydict, recipient, amount, memo, nonce, max_block, expiry, choice="yes", fee=None):
    """Build a SIGNED treasury vote (doc/treasury.md §3.3): recipient 'treasury_vote', cast by a bonded validator.
    Carries a small anti-spam FEE + the full spend + its id, so the vote binds to EXACTLY that payout (recipient,
    amount, AND expiry block). `choice` is 'yes' (approve) or 'no' (oppose/withdraw); re-voting overwrites."""
    body = _treasury_spend_body(recipient, amount, memo, nonce, expiry); body["choice"] = choice
    tx = {"sender": keydict["address"], "recipient": "treasury_vote", "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": body,
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": int(MIN_TX_FEE if fee is None else fee)}
    _seal(tx, keydict)
    return tx


def construct_treasury_execute_tx(keydict, recipient, amount, memo, nonce, max_block, expiry, fee=None):
    """Build a SIGNED treasury PAYOUT trigger (doc/treasury.md §3.3): recipient 'treasury_execute'. Carries a small
    anti-spam FEE. Pays the proposal out once the bonded quorum has approved it (and only at/before its expiry)."""
    tx = {"sender": keydict["address"], "recipient": "treasury_execute", "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": _treasury_spend_body(recipient, amount, memo, nonce, expiry),
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": int(MIN_TX_FEE if fee is None else fee)}
    _seal(tx, keydict)
    return tx


def construct_bridge_deposit_tx(keydict, amount, max_block, fee):
    """Build a SIGNED bridge DEPOSIT: recipient 'bridge', amount locked into escrow; exec node credits it."""
    tx = {"sender": keydict["address"], "recipient": "bridge", "amount": int(amount),
          "timestamp": get_timestamp_seconds(), "data": "", "nonce": create_nonce(),
          "public_key": keydict["public_key"], "max_block": int(max_block),
          "chain_id": CHAIN_ID, "fee": int(fee)}
    _seal(tx, keydict)
    return tx


def construct_bridge_withdraw_tx(keydict, addr, amount, nonce, proof, max_block, ns=DEFAULT_NS):
    """Build a SIGNED bridge EXIT: recipient 'bridge_withdraw', fee-exempt, data carries the Merkle proof
    that {addr, amount, nonce} is in namespace `ns`'s settled execution-layer root (default ns omitted)."""
    d = {"addr": addr, "amount": int(amount), "nonce": nonce, "proof": proof}
    if ns != DEFAULT_NS:
        d["ns"] = ns
    tx = {"sender": keydict["address"], "recipient": "bridge_withdraw", "amount": 0,
          "timestamp": get_timestamp_seconds(),
          "data": d,
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": 0}
    _seal(tx, keydict)
    return tx


def construct_xmsg_tx(keydict, from_ns, to_ns, message, proof, max_block):
    """Build a SIGNED cross-rollup message DELIVERY: recipient 'xmsg' (MIN_TX_FEE from max_block 1), data carries the outbox
    `message` {seq, from, to_ns, data} + the Merkle `proof` that it is committed in from_ns's SETTLED root.
    L1 verifies that ONE proof against latest_settled(from_ns) and burns the (from_ns, seq) nullifier; the
    receiver rollup's exec node then delivers it to its inbox. Relayer-submittable — anyone can carry a
    genuinely-settled message, and the proof makes forgery impossible."""
    d = {"from_ns": from_ns, "to_ns": to_ns, "message": message, "proof": proof}
    # PAID, exactly as validation demands (fee >= MIN_TX_FEE from height 1, == 0 at height 0 — gen 27's
    # SPAM_HARDEN_HEIGHT at its gen-28 value, deleted). This builder signed fee 0 at every height, so each delivery it
    # built was refused (gen-28 rehearsal, tests/test_namespace_settle_pays.py — the settle builder had the same defect).
    from protocol import MIN_TX_FEE
    tx = {"sender": keydict["address"], "recipient": "xmsg", "amount": 0,
          "timestamp": get_timestamp_seconds(), "data": d, "nonce": create_nonce(),
          "public_key": keydict["public_key"], "max_block": int(max_block),
          "chain_id": CHAIN_ID, "fee": MIN_TX_FEE if int(max_block) >= 1 else 0}
    _seal(tx, keydict)
    return tx


def construct_alias_tx(keydict, op, name, max_block, fee, to=None, price=None):
    """Build a SIGNED alias op tx (op in {"register","transfer","unregister","list","delist","buy"}); recipient is the
    reserved name "alias" and the operation rides in `data`. `to` is the new owner for a transfer; `price` (raw) the
    asking price for a list or the agreed price for a buy, whose amount IS that price (every other op's amount is 0)."""
    data = {"op": op, "name": name}
    if op == "transfer":
        data["to"] = to
    if op in ("list", "buy"):
        data["price"] = int(price)
    tx = {"sender": keydict["address"], "recipient": "alias", "amount": int(price) if op == "buy" else 0,
          "timestamp": get_timestamp_seconds(), "data": data,
          "nonce": create_nonce(), "public_key": keydict["public_key"],
          "max_block": int(max_block), "chain_id": CHAIN_ID, "fee": int(fee)}
    _seal(tx, keydict)
    return tx


def reserved_uniqueness_key(tx):
    """AUDIT FIX (in-block uniqueness): the key under which a reserved-recipient tx may appear AT MOST
    ONCE in a block — None for ordinary transfers (deduped by spending/txid). Used by BOTH block
    assembly (drop duplicates) and verify_block (reject duplicates), keeping them consistent. Without
    it, duplicate reserved txs in one block all validate against parent state and all apply, enabling:
    K `withdraw`s draining one unbond (slash-escape / chain-halt), duplicate `slash` over-burn/halt,
    and heartbeat/reveal DUPSORT desync forks. Returns a hashable tuple."""
    r = tx.get("recipient")
    try:
        if r in ("withdraw", "unbond", "register", "msgkey", "auth", "pool", "delegate", "undelegate"):
            return (r, tx["sender"])                                  # one per sender per block
            # pool / delegate / undelegate are always refused by validate_transaction (pools never ran from gen 26);
            # their keys stay so assembly drops and verify_block rejects exactly what they did before the cleanup.
            # `msgkey` is fee-exempt and (unlike register) not epoch-gated, so without a per-block
            # uniqueness key an account could flood unlimited distinct-txid ~2.4 KB msgkey txs for free.
        if r in ("attest", "commit"):
            return (r, tx["sender"], (tx.get("data") or {}).get("target_epoch"))
        if r == "reveal":
            return ("reveal", (tx.get("data") or {}).get("secret"))   # dedup by secret (cross-validator too)
        if r == "duty":
            # handled by reserved_uniqueness_keys (a duty tx emits one key PER SECTION, matching the
            # historical single-duty keys, plus one per (sender, epoch)); return a sentinel here so
            # single-key callers still dedupe whole-duty duplicates.
            return ("duty", tx["sender"], tx["max_block"] // EPOCH_LENGTH)
        if r == "slash":
            d = tx.get("data") or {}
            # ONE SLASH PER OFFENCE (the SLASH_DEDUP_HEIGHT gate, 1 from gen 26, deleted): key by the RESOLVED
            # offence for both proof shapes. `>= 1` is that gate's value, kept because a tx's max_block is its own
            # field and 0 (never landable) must keep its per-proof key exactly as before.
            if int(tx.get("max_block") or 0) >= 1:
                res = resolve_slash(d)
                if res is not None:
                    return ("slash", res[0], res[1])
            return ("slash", make_address(d["public_key"]), d["block_number"])
        if r == "alias":
            return ("alias", (tx.get("data") or {}).get("name"))     # one op per name per block
        if r == "settle":
            _d = tx.get("data") or {}
            return ("settle", _d.get("ns", DEFAULT_NS), tx["sender"], _d.get("exec_cursor"))  # one per (ns, validator, cursor)
        if r == "bridge_withdraw":
            d = tx.get("data") or {}
            return ("bridge_withdraw", d.get("addr"), d.get("nonce"))                    # one claim per (addr, nonce)
        if r == "xmsg":
            d = tx.get("data") or {}
            return ("xmsg", d.get("from_ns", DEFAULT_NS), (d.get("message") or {}).get("seq"))  # one delivery per (from_ns, seq)
        if r == "dividend_withdraw":
            d = tx.get("data") or {}
            return ("dividend_withdraw", d.get("addr"), d.get("nonce"))                  # one dividend claim per (addr, nonce)
        if r in ("htlc_claim", "htlc_refund"):
            return ("htlc_settle", (tx.get("data") or {}).get("htlc_id"))               # one claim OR refund per HTLC per block
        if r in ("invite_claim", "invite_refund"):
            # one claim OR refund OR refill per invite per block: each reads the record from the PARENT state, so two in one
            # block would both pass against it (two claims overspending a sticker's last gift)
            return ("invite_settle", (tx.get("data") or {}).get("id"))
        if r == "invite_lock" and isinstance(tx.get("data"), dict) and "id" in tx["data"]:
            # A REFILL (invite_lock {id, claims}, REFERRAL_TREE_HEIGHT) shares the settle key: against a withdrawal in the
            # same block it would add claims to an invite the withdrawal ends. Below the gate this form is refused by
            # validation, so the key it occupied there never mattered to a valid block.
            return ("invite_settle", tx["data"].get("id"))
        if r == "invite_lock":
            # two locks under ONE key in one block would both pass validation against the parent state (no row yet) and
            # the second would overwrite the first's escrow record — one lock per key per block
            return ("invite_lock", (tx.get("data") or {}).get("key"))
        if r == "unshield":
            d = tx.get("data") or {}
            return ("unshield", d.get("addr"), d.get("nonce"))                          # one unshield exit per (addr, nonce)
        if r == "treasury_vote":
            return ("treasury_vote", tx["sender"], (tx.get("data") or {}).get("pid"))    # one vote per (validator, pid) per block
        if r == "treasury_execute":
            return ("treasury_execute", (tx.get("data") or {}).get("pid"))               # one payout per pid per block
        # ONE ENROLMENT MESSAGE PER (sender, enrolment) PER BLOCK. Each validates against the parent record, so a
        # challenger loop's retry could put two in one candidate; the second always raised at apply ("already
        # challenged" / "not awaiting a commitment" / "already revealed") and the node built a block it could not
        # apply. The key refuses NO block that apply did not already refuse, so it needs no height gate — only the
        # builder changes (dedupe_reserved drops the copy). tpm_enrol was deliberately absent: a second enrolment of
        # the same chip applied (it overwrote the row), so keying it changes which blocks are valid — it is keyed below,
        # behind `max_block >= 1`.
        if r in ("tpm_challenge", "tpm_commit", "tpm_reveal"):
            return (r, tx["sender"], str((tx.get("data") or {}).get("id")))
        # NO FREE REPEATS (protocol.py "NO FREE REPEATABLE TRANSACTIONS", audit 2026-09-27; betanet-8 from block 24000),
        # keyed on the tx's own max_block like `slash`. `>= 1` is gen 27's SPAM_HARDEN_HEIGHT at its gen-28 value (the
        # constant is deleted), kept because max_block is the tx's own field: a zero or missing one keeps yielding no key.
        #  * tpm_ready — one per sender per block. It had no key at all and lands flexibly, so copies with fresh nonces
        #    all landed together (five blocks on betanet-8 carried two from one sender before the rule).
        #  * tpm_enrol — one per CHIP per block. The one-open-enrolment-per-chip rule reads the parent record, so several
        #    enrolments of one chip (distinct attestation keys) all passed inside a single block; the key is the chip's
        #    endorsement identity, sha256 of its SubjectPublicKeyInfo, the same handle the kernel's verdict names.
        if r == "legacy_claim":
            return ("legacy_claim", str((tx.get("data") or {}).get("legacy")))     # one claim per old address per block
        if r in ("tpm_ready", "tpm_enrol") and int(tx.get("max_block") or 0) >= 1:
            if r == "tpm_ready":
                return ("tpm_ready", tx["sender"])
            # A BOND IS NEVER OUTBID BY A TXID (protocol.py, TPM_ENROL_BOND_KEY_HEIGHT on the tx's own max_block): a
            # bonded enrolment is keyed on (chip, sender), so dedupe_reserved's lowest-txid rule can never pick a
            # copier's ground txid over it. INVARIANT: the unbonded form also takes this key (reserved_uniqueness_keys)
            # — keep the two spellings identical, or one opener lands both forms of a chip in one block.
            if _P.tpm_enrol_bond_key_live(tx.get("max_block")) and tpm_enrol_bonded(tx, int(tx["max_block"])):
                return ("tpm_enrol_by", ek_identity_of(tx), tx["sender"])
            return ("tpm_enrol", ek_identity_of(tx))
    except Exception:
        return ("malformed", tx.get("txid"))   # unique-ish; the tx is rejected by validate_transaction
    return None


P_TPM_ENROL_BOND_TEXT = "10 NADO"     # display only; the rule is protocol.TPM_ENROL_BOND


def tpm_enrol_bonded(tx, block_height) -> bool:
    """Does this tx carry the enrolment bond (protocol.py "A COPIED CERTIFICATE BLOCKS NOBODY WHO BONDS")? A tpm_enrol
    whose amount is exactly TPM_ENROL_BOND, judged at a height the rule holds. A pure read of the tx and the height —
    validation, apply and revert ask the same question and get the same answer."""
    from protocol import TPM_ENROL_BOND, tpm_enrol_bond_live
    return (tx.get("recipient") == "tpm_enrol" and tpm_enrol_bond_live(block_height)
            and isinstance(tx.get("amount"), int) and not isinstance(tx.get("amount"), bool)
            and int(tx["amount"]) == TPM_ENROL_BOND)


def tpm_enrol_refund_to(tx) -> str:
    """Where a bonded tpm_enrol's bond is paid back: `data.refund` when the tx names one (the app signs with its own
    throwaway identity and names the wallet it vouches for), else the sender."""
    r = (tx.get("data") or {}).get("refund") if isinstance(tx.get("data"), dict) else None
    return r if r is not None else tx["sender"]


def ek_identity_of(tx) -> str:
    """The endorsement identity a tpm_enrol names: sha256 of the leaf certificate's SubjectPublicKeyInfo, lifted by the
    kernel's lenient parser — the handle attest_native.verify_ek reports as `identity`. A leaf that does not parse gets a
    per-tx key (no dedupe), and validation refuses the tx anyway."""
    import hashlib
    from ops import attest_native
    try:
        leaf = bytes.fromhex(str(((tx.get("data") or {}).get("ek") or [""])[0]))
        return hashlib.sha256(attest_native.ek_public_der(leaf)).hexdigest()
    except Exception:
        return "unparsed:" + str(tx.get("txid"))


def reserved_uniqueness_keys(tx) -> list:
    """ALL uniqueness keys a reserved tx occupies in a block. Single-duty txs emit their one
    historical key (byte-identical to before — historical block validity must never drift); a
    merged `duty` tx emits its own key PLUS one key per section, MATCHING the historical
    single-duty keys — so a duty-carried attest and a bare `attest` for the same (sender, epoch)
    (or two reveals of one secret) can never share a block, in either combination."""
    base = reserved_uniqueness_key(tx)
    if base is None:
        return []
    keys = [base]
    # ONE GIFT AN IDENTITY (REFERRAL_TREE_HEIGHT): the once-ever rule reads the claimant's marker from the PARENT state, so
    # two claims by one identity on two invites in one block would both pass it — one claim per claimant per block. Keyed
    # on the tx's own max_block (claims land exactly there), so every block below the gate keeps its keys byte for byte.
    if tx.get("recipient") == "invite_claim":
        from protocol import REFERRAL_TREE_HEIGHT
        try:
            if int(tx.get("max_block", 0)) >= REFERRAL_TREE_HEIGHT:
                keys.append(("invite_claimant", tx.get("sender")))
        except (TypeError, ValueError):
            pass
    # A BOND IS NEVER OUTBID BY A TXID (protocol.py): from TPM_ENROL_BOND_KEY_HEIGHT an UNBONDED tpm_enrol keeps its
    # chip-wide key and also takes its opener's (chip, sender) key — the one a bonded enrolment holds alone — so one
    # opener never lands a free and a bonded enrolment of one chip in the same block (both would derive one id).
    if (tx.get("recipient") == "tpm_enrol" and base and base[0] == "tpm_enrol"
            and _P.tpm_enrol_bond_key_live(tx.get("max_block"))):
        keys.append(("tpm_enrol_by", base[1], tx.get("sender")))
    # ONE DEVICE PER BLOCK (the strict binding rule, gen 25's DEVICE_BIND_STRICT_HEIGHT): the devbind rule reads PARENT
    # state, so without this key N senders could bind one device inside a single block. `register` lands exactly at
    # max_block, so max_block is the block height. `>= 1` is the deleted gate's gen-26+ value, kept because max_block is
    # the tx's own field (a malformed or zero one must keep yielding no key). A malformed statement yields no key here;
    # validation rejects it anyway.
    if tx.get("recipient") == "register":
        from protocol import DEVICE_BIND_MAX_CERT_SECS
        try:
            # a statement-free renewal (the permanent binding mode) binds nothing, so it occupies no device key
            if (int(tx.get("max_block", 0)) >= 1
                    and isinstance(tx.get("device"), dict) and not is_assert_device(tx.get("device"))):   # an assertion binds nothing
                from ops.device_attest import device_binding_key
                # the SAME key validation and apply use (canonical: the signed part of the certificate — gen 27's
                # DEVICE_BIND_CANONICAL_HEIGHT, 1 from gen 28 and deleted; the `>= 1` above already covers it), so two
                # statements of one device with different trailing junk collide here too
                # ...and at the tx's own height (max_block, where a register lands): a NADO-app statement binds on its
                # attested phone id from ANDROID_APP_DEVICE_HEIGHT, so two profiles of one phone collide here as well
                from protocol import android_device_apps_at
                keys.append(("devbind", device_binding_key(
                    tx.get("device") or {}, DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True,
                    device_apps=android_device_apps_at(int(tx.get("max_block", 0))))))
        except Exception:
            pass
    if tx.get("recipient") == "duty":
        d = tx.get("data") or {}
        if isinstance(d.get("attest"), dict):
            keys.append(("attest", tx.get("sender"), d["attest"].get("target_epoch")))
        if isinstance(d.get("commit"), dict):
            keys.append(("commit", tx.get("sender"), d["commit"].get("target_epoch")))
        if isinstance(d.get("reveal"), dict):
            keys.append(("reveal", d["reveal"].get("secret")))
    return keys


def _has_float(o):
    """True if a float appears anywhere in `o` (recursively). bool is an int subclass, not a float, so
    True/False pass. Used to keep floats out of tx `data` — see the validate_transaction data gate."""
    if isinstance(o, float):
        return True
    if isinstance(o, dict):
        return any(_has_float(v) for v in o.values())
    if isinstance(o, (list, tuple)):
        return any(_has_float(v) for v in o)
    return False


def dedupe_reserved(transactions):
    """Drop duplicate reserved txs (any shared uniqueness key), keeping the CANONICAL survivor — the
    lowest txid — NOT the first by mempool arrival. Two DISTINCT txids can share one reserved uniqueness
    key: a validator restart re-mints a duty/register tx with a fresh timestamp+nonce (new txid, same
    (sender, epoch) key), so both circulate. Resolving the collision by arrival order made two honest nodes
    build DIFFERENT blocks at the same height — recoverable (lowest-hash fork-choice converges, and the
    tx-index is out of the state root so H+1 roots still match) but a needless reorg that also desynced the
    upcoming_block_hash agreement signal. Iterating in txid order makes the survivor arrival-independent;
    the block's final order is re-sorted by txid downstream (cap_block_blobs + construct_block CO-8), so
    this ONLY pins WHICH of a colliding pair is kept. Used by block assembly so an honest producer never
    builds a block verify_block would reject for duplicates.

    WIDEST FORM FIRST, then lowest txid. Ordering by txid ALONE is deterministic but semantically wrong
    when the colliding pair are different FORMS of the same duty: a merged `duty` tx occupies its own key
    plus one per carried section, while a historical bare `attest` occupies exactly one. Whichever is
    processed first claims its keys and evicts the other, so a bare attest that happened to sort lower
    would evict the duty tx — silently dropping that validator's commit AND reveal for the epoch, not
    just the redundant attest. Sorting by descending key count keeps the form that carries strictly more
    duty, and txid still breaks every remaining tie, so the result stays arrival-independent."""
    seen, out = set(), []
    for t in sorted(transactions, key=lambda x: (-len(reserved_uniqueness_keys(x)), x.get("txid") or "")):
        keys = reserved_uniqueness_keys(t)
        if keys:
            if any(k in seen for k in keys):
                continue
            seen.update(keys)
        out.append(t)
    return out


def assert_unique_reserved(transactions):
    """Raise if a block contains two reserved txs sharing ANY uniqueness key (verify side)."""
    seen = set()
    for t in transactions:
        for k in reserved_uniqueness_keys(t):
            if k in seen:
                raise ValueError(f"Duplicate reserved transaction in block: {k}")
            seen.add(k)


def create_txid(transaction):
    """The tx identity: blake2b over the CANONICAL (sorted-keys) encoding of the whole body, with
    `public_key` EXCLUDED (PUBKEY-ONCE #19 — the key is a recoverable authentication witness, not
    identity, so a later tx may omit it and hash the same). MUST be byte-exact and deterministic:
    the signature covers this hash, and every implementation (incl. the browser light-miner)
    recomputes it — any encoding divergence forks txids across nodes."""
    # canonical encoding (sorted keys) commits the whole body — incl. chain_id — so the signature
    # (over the txid) binds every field and cannot be replayed cross-chain. PUBKEY-ONCE (#19): the
    # `public_key` is EXCLUDED from the preimage — it is a recoverable authentication witness (bound
    # to the sender address by proof_sender, stored on-chain on first use), not part of the tx
    # identity — so a later tx may OMIT the 1312-byte ML-DSA key and still produce the same txid.
    # The browser light-miner computes the identical txid (canonical_bytes, public_key excluded).
    # INVARIANT (audit 2026-09-25 "sig/pubkey hex re-encoding"): whatever this hash leaves out (public_key here, the
    # signature via validate_txid) still enters the block hash, so it must have exactly ONE valid spelling —
    # excluded_witness_check pins it. Excluding a new field without adding it there reopens tx re-encoding.
    body = {k: v for k, v in transaction.items() if k != "public_key"}
    return blake2b_hash(body)


# Port every DA node serves on. A module constant so tests can point the trustless fetch at a stand-in
# server instead of the real exec node (which owns 9273 on a live box).
DA_PORT = 9273

def _fetch_da_proof(commitment, timeout=8):
    """Reconstruct a DA-published settle proof by commitment, or None if this node cannot get it yet.

    Asks the LOCAL exec node first (it owns the DA store and can pull missing shards from peers itself),
    then falls back to REMOTE DA nodes over the trustless shard path. The fallback is the point: most of
    this fleet runs L1 only, with no :9273 listener anywhere except the publisher, so a DA-carried settle
    was unresolvable by every peer — and a block carrying one therefore lost every reorg.

    Returning None means "not yet", NEVER "invalid" — the caller defers the block rather than judging it.
    That distinction is the whole design: unavailability must cost liveness, never safety, or nodes fork
    along the axis of who happened to hold the data.

    Deliberately NOT cached and deliberately bounded by one overall deadline: a slow, missing or hostile
    source must degrade to a defer, not hang block validation. The bound is why this cannot become a
    liveness weapon — the worst a withholder achieves is that we wait, and the depth gate ends the wait.
    """
    import time as _t
    import urllib.request as _rq
    from urllib.parse import quote as _q
    _c = _q(str(commitment), safe="")
    _deadline = _t.time() + timeout
    # 1) THE LOCAL EXEC NODE, which owns the DA store and can itself pull missing shards from peers. Cheap
    #    when it has the blob; on a node that runs no exec layer this fails immediately (connection refused)
    #    and costs nothing.
    try:
        with _rq.urlopen(f"http://127.0.0.1:{DA_PORT}/da/get?c={_c}", timeout=timeout) as r:  # nosec B310 # literal http:// to a peer/loopback host; redirects guarded process-wide (ops/outbound_guard.py)
            if r.status == 200:
                return r.read()
    except Exception:
        pass
    # 2) REMOTE DA NODES, TRUSTLESSLY. Most of this fleet runs L1 ONLY — no :9273 listener anywhere but the
    #    publisher — so step 1 can never succeed there and a DA-carried settle was unresolvable by every
    #    peer, which is why such a block loses every reorg (observed live: block 23471 was built locally
    #    with a proof settle and reorged out; canonical 23471 carries zero settle txs on all four nodes).
    #
    #    NOT via /da/get: those bytes arrive unauthenticated, and bytes that merely fail to PARSE hit the
    #    reject branch ("retrievable but not a proof: that IS a judgement we can make"), so a hostile DA
    #    server could make us reject an HONEST block. The shard path is bound: every shard is checked
    #    against the on-chain commitment, and since the manifest is bound into each leaf that same check
    #    authenticates k/n/stripes/length, which STEER the decode.
    #
    #    ANY failure here means UNRESOLVED, never invalid — the caller defers the block.
    try:
        from ops import peer_ops as _po
        from ops.da_store import reconstruct_from as _rf
        _srcs, _seen = [], set()
        for _ip in list(_po.seed_peers()) + list(_po.known_peer_ips()):
            if _ip and _ip not in _seen:
                _seen.add(_ip); _srcs.append(_ip)
    except Exception:
        return None
    for _ip in _srcs:
        if _t.time() >= _deadline:
            break
        _left = max(0.5, _deadline - _t.time())
        try:
            with _rq.urlopen(f"http://{_ip}:{DA_PORT}/da/meta?c={_c}", timeout=min(3.0, _left)) as r:  # nosec B310 # literal http:// to a peer/loopback host; redirects guarded process-wide (ops/outbound_guard.py)
                if r.status != 200:
                    continue
                _meta = json.loads(r.read().decode())
            _k, _n = int(_meta["k"]), int(_meta["n"])
            # Bound k/n before iterating so a lied manifest cannot drive an unbounded fetch loop; the
            # binding check below is what actually decides whether the manifest is honest.
            if not (1 <= _k <= _n <= 64):
                continue
            _meta = dict(_meta, commitment=str(commitment))
            _pairs = []
            for _i in range(_n):                     # 0..k-1 first: the SYSTEMATIC shards, whose
                if len(_pairs) >= _k:                # reconstruction is pure byte movement
                    break
                if _t.time() >= _deadline:
                    break
                _left = max(0.5, _deadline - _t.time())
                try:
                    with _rq.urlopen(f"http://{_ip}:{DA_PORT}/da/shard?c={_c}&i={_i}", timeout=_left) as r:  # nosec B310 # literal http:// to a peer/loopback host; redirects guarded process-wide (ops/outbound_guard.py)
                        if r.status != 200:
                            continue
                        _j = json.loads(r.read().decode())
                    _pairs.append((_i, bytes.fromhex(_j["shard"]), _j["proof"]))
                except Exception:
                    continue
            if len(_pairs) < _k:
                continue
            return _rf(_meta, _pairs)                # verifies every shard AND the manifest, then decodes
        except Exception:
            continue
    return None


class ProofUnavailable(Exception):
    """The block carries a DA-published settle proof we do not hold yet.

    NOT "invalid" — the third outcome. A node that cannot fetch the proof has learned NOTHING about whether
    the block is good, so rejecting it would fork the fleet along the axis of who happened to have the data.
    Deferring cannot: every node applies the same rule, so all converge on the same chain and a DA outage
    costs LIVENESS, never safety. This is the 4844/Celestia blob rule, and the exec layer already implements
    it one level down (_apply_block returns False and "the block STALLS in L1 order" when a field_transfer
    proof is unavailable).

    The stall is BOUNDED by the depth gate: once the block ages past FINALITY_DEPTH below the known tip,
    deep=True and the proof is no longer required, so a permanently unavailable proof degrades to the
    accumulated-weight path instead of halting the node forever. That bound is for CATCH-UP only: a block at a height
    this node already held (a reorg) is never relaxed (loops/block_pipeline.settle_proof_relaxed), so a fork whose proof is
    withheld stays deferred and the node keeps its own chain.
    """


class WindowUnavailable(ProofUnavailable):
    """The challenger draw needs a block in [lo, hi) that this node does not hold.

    A ProofUnavailable — defer, never reject — that also NAMES the window, so the node can start filling it
    the moment validation trips over the hole instead of waiting to reach the production gate. A node stuck
    in recovery never reaches that gate (185.238.249.208 sat in an adoption loop for an hour with its hole
    untouched), and the block it cannot evaluate is exactly the one telling it what to fetch."""

    def __init__(self, msg, lo, hi):
        super().__init__(msg)
        self.lo, self.hi = int(lo), int(hi)



def exit_amount_check(amount, block_height):
    """An exit claim's amount must be a real coin amount, not a field residue (review 2026-09-24). exec_root.verify_record
    folds `amount % P`, so a claim of amount + k*P verified against a record of `amount`; escrow balances and the per-block
    release cap happened to stop it, but the proof check itself must not depend on that. An exit is below 2^61 —
    MAX_EXIT_VALUE, the bound every exec record is created under — at every height from 1 (gen 25's
    PROOF_QUERY_FULL_HEIGHT, 1 from gen 26 and deleted; height 0 keeps its old verdict). Raises AssertionError like the
    branches that call it."""
    if int(block_height) >= 1:
        assert int(amount) < (1 << 61), "exit amount exceeds MAX_EXIT_VALUE"


def exit_root_module(cursor):
    """The verifier module for a settled exec root AT `cursor`: execnode/exec_root_b2.py, the only exec root format since G9
    deleted the Goldilocks one (generation 29 is BLAKE2s from genesis; BLAKE_EXEC_HEIGHT inlined in G9). `cursor` stays in
    the signature so a future format change keys on the ROOT's cursor again, not this block's height. INVARIANT: every
    exit verifier call goes through here."""
    from execnode import exec_root_b2 as R2
    return R2


def field_shield_check(data, block_height):
    """Admission rules for a field-native `shield` deposit, judged at `block_height` (the block being validated).
    A pure function so tests can drive it directly — the inline form read an unbound `h` for a day and nothing
    caught it (tests/test_privacy_pause.py). Raises AssertionError on refusal, like the branch it came from."""
    # C-2: the exec node BINDS the note value to this escrowed amount by recomputing
    # commit(amount, owner, rho) itself, so the deposit must carry (owner, rho), not a free-choice cm.
    assert data.get("owner") is not None and data.get("rho") is not None, "field shield needs owner + rho"
    # THE HEIGHT IS `block_height`, the block being judged. This branch read `h`, which only the HTLC
    # branches above ever assign, so from a8a720f1 (2026-09-23) every field-shield deposit raised
    # UnboundLocalError and was refused — the wide pool's own deposits included, i.e. on the reroll chain
    # nobody could have entered it. Found 2026-09-24 while adding the privacy pause.
    _sh = int(block_height)
    # THE LEGACY FIELD POOL TAKES NO DEPOSITS: gen 25 closed it between REVIEW_R2_HEIGHT and SHIELD_WIDE_HEIGHT, and
    # from gen 26 both gates were 1, so that window is empty and every deposit from block 1 is a WIDE one. Height 0
    # (mempool admission on a genesis tip) was below both gates and keeps its old verdict: no shape check.
    # STWO_POOL_HEIGHT and WIDE_DEPOSIT_CLOSE_HEIGHT (gen 28's gates, 1 from gen 29, inlined in G9): from block 1 every
    # deposit is a Stwo one and the wide pool takes none. `>= 1`, not unconditional: height 0 (mempool admission on a
    # genesis tip) was below both gates — the wide close (`_sh < 1`) passed and the wide shape check (`_sh >= 1`) did
    # not run — so it keeps its old verdict: no shape check. INVARIANT: never a wide-note branch again; the wide pool is
    # closed for good and a reroll starts with it closed.
    if _sh >= 1:
        # THE STWO POOL: the deposit must SAY it is for the Stwo pool (`pool: "stwo"`), the owner is any
        # 64-hex BLAKE2s digest (no field restriction — the wide check refused ~1 in 2^30 of them) and rho a u64, EXACTLY
        # what state._apply_stwo_shield computes the note from. INVARIANT: an untagged deposit is refused, because a
        # wallet tab built for the wide pool builds a WIDE owner, and L1 cannot tell the two owners apart — the
        # exec layer would put its coins under an owner nobody can spend.
        assert data.get("pool") == "stwo", "from STWO_POOL_HEIGHT a shield deposit must name pool \"stwo\""
        _ow = data.get("owner")
        assert isinstance(_ow, str) and len(_ow) == 64 and _ow == _ow.lower() and all(c in "0123456789abcdef" for c in _ow), \
            "stwo shield owner must be a 64-hex digest"
        _rh = data.get("rho")
        assert isinstance(_rh, (str, int)) and not isinstance(_rh, bool) and str(_rh).isdigit() \
            and 0 <= int(_rh) < (1 << 64), "stwo shield rho must be a decimal u64"
        return

def tx_shape_check(transaction, block_height):
    """Only the known top-level keys, and a body no bigger than its kind needs (protocol.py "NO FREE REPEATABLE
    TRANSACTIONS"). Pure shape — no state — so it is identical in the mempool and in block verification. Every size below
    is canonical bytes (the txid's own encoding), measured on the tx as signed. INVARIANT: a new top-level field on any
    client needs its name here (protocol.TX_TOP_KEYS / TX_TOP_KEYS_BY_RECIPIENT) before that client ships, or the node
    refuses its transactions.
    Height None or 0: no rule. `>= 1` is gen 27's SPAM_HARDEN_HEIGHT at its gen-28 value (the constant is deleted), kept
    because validate_transaction also runs at mempool admission with the tip's height, which is 0 on a genesis tip."""
    from protocol import (TX_TOP_KEYS, TX_TOP_KEYS_BY_RECIPIENT, TX_MAX_BYTES,
                          TX_MAX_BYTES_PER_EXTRA_SIG, TPM_ENROL_MAX_BYTES, BLOB_MAX_BYTES)
    if block_height is None or int(block_height) < 1:
        return
    recipient = transaction.get("recipient")
    allowed = TX_TOP_KEYS | TX_TOP_KEYS_BY_RECIPIENT.get(recipient, frozenset())
    extra = sorted(k for k in transaction if k not in allowed)
    assert not extra, f"unknown transaction field(s): {', '.join(str(k)[:32] for k in extra[:4])}"
    body = transaction
    if recipient == "settle":
        # the settle proof is verified (inline, or fetched from DA by its commitment) and priced by its own rules; what
        # is capped here is everything else, where nothing checks the bytes
        data = transaction.get("data")
        if isinstance(data, dict) and "proof" in data:
            body = dict(transaction, data={k: v for k, v in data.items() if k != "proof"})
    sigs = transaction.get("signature")
    cap = TX_MAX_BYTES + TX_MAX_BYTES_PER_EXTRA_SIG * max(0, len(sigs) - 1 if isinstance(sigs, list) else 0)
    if recipient == "tpm_enrol":
        cap = max(cap, TPM_ENROL_MAX_BYTES)
    elif recipient in ("blob", "xmsg"):
        cap = max(cap, BLOB_MAX_BYTES + TX_MAX_BYTES)
    if _P.slh_everywhere(block_height):
        cap += _scheme_extra_bytes(transaction)       # SLH_EVERYWHERE_HEIGHT: each signature's size beyond ML-DSA-44's
    size = len(canonical_bytes(body))
    assert size <= cap, f"transaction is {size} bytes, over the {cap}-byte limit for a {recipient if recipient in RESERVED_RECIPIENTS else 'transfer'}"


def _scheme_extra_bytes(transaction) -> int:
    """What a transaction's signatures carry beyond ML-DSA-44 ones, in hex characters (protocol.py "SLH-DSA WHERE ML-DSA-44
    WAS HARD-WIRED"): its own (top-level `alg`), each entry's, and an invite claim's inner one under a 128f key. The cap
    allowed one ML-DSA-44-sized signature and 8 KB per extra entry, so two 128f signatures (34,176 hex each) never fit.
    Malformed shapes count nothing here: excluded_witness_check and validate_invite refuse them."""
    base = _P.SIG_SCHEME_SIZES["mldsa44"][1]
    beyond = lambda a: max(0, _P.SIG_SCHEME_SIZES[a][1] - base) if a in _P.SIG_SCHEME_SIZES else 0   # noqa: E731
    sigs = transaction.get("signature")
    n = sum(beyond(e.get("alg")) for e in sigs if isinstance(e, dict)) if isinstance(sigs, list) else beyond(transaction.get("alg"))
    d = transaction.get("data")
    if transaction.get("recipient") == "invite_claim" and isinstance(d, dict) and isinstance(d.get("key"), str) \
            and len(d["key"]) == _P.INVITE_KEY_HEX_SLH:
        n += beyond("slhdsa128f")
    return n


def _entry_units(entries) -> list:
    """The fee-floor multiplier of each signature entry, by its `alg` (absent = ML-DSA-44 = 1). Shapes are
    excluded_witness_check's, which ran first; anything malformed counts 1 and is refused there or by validate_origin."""
    out = []
    for e in entries:
        a = e.get("alg") if isinstance(e, dict) else None
        out.append(_P.SIG_SCHEME_SIZES[a][2] if a in _P.SIG_SCHEME_SIZES else 1)
    return out


def tx_alg(transaction) -> str:
    """The signature scheme a transaction signs with: its `alg`, or ML-DSA-44 when absent (protocol.py "USER-SELECTABLE
    SIGNATURE SCHEMES"). Only meaningful after sig_scheme_check accepted the transaction."""
    return transaction.get("alg") or _P.SIG_DEFAULT


def sig_scheme_check(transaction, block_height):
    """A transaction's `alg` (protocol.py "USER-SELECTABLE SIGNATURE SCHEMES", doc/signature-schemes.md). Pure shape —
    no state — so the mempool and block verification agree. Absent: ML-DSA-44, every one that does not choose.
    Present: the height is at least 1, the scheme is offered and is NOT the default (absence is
    the only spelling of ML-DSA-44 — one transaction, one byte string), the tx is signed by its one key (an entry list names
    each entry's scheme in the entry, from SIG_SCHEME_KEYS_HEIGHT), and it is not a kind whose key the chain verifies off
    the transaction with ML-DSA-44 only (SIG_ML44_ONLY_RECIPIENTS) — nor, for those kinds, an entry of another scheme.
    INVARIANT: runs before excluded_witness_check, which sizes the witnesses by this scheme."""
    recipient = transaction.get("recipient")
    # EVERY SCHEME FOR EVERY SURFACE (protocol.SIG_EVERYWHERE_HEIGHT): from the height only legacy_claim is ML-DSA-44 only
    ml44_only = _P.sig_ml44_only_recipients(block_height)
    if isinstance(transaction.get("signature"), list) and recipient in ml44_only:
        # a kind whose key the chain later checks as ML-DSA-44 takes no entry of another scheme either
        # (SIG_SCHEME_KEYS_HEIGHT; below it no entry can carry `alg` at all — excluded_witness_check)
        assert all(not (isinstance(e, dict) and "alg" in e) for e in transaction["signature"]), \
            f"a {recipient} transaction is ML-DSA-44 only"
    if "alg" not in transaction:
        return
    alg = transaction["alg"]
    # SIG_SCHEMES_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `>= 1` kept — mempool admission against a
    # genesis tip and a None height still refuse a tagged tx, as the gate did.
    assert block_height is not None and int(block_height) >= 1, \
        "signature schemes other than ML-DSA-44 are not active"
    # (SLHDSA128F_HEIGHT: a scheme the chain knows but has not switched on yet is refused like an unknown one)
    assert isinstance(alg, str) and _P.sig_scheme_live(alg, block_height) and alg != _P.SIG_DEFAULT, \
        f"alg must be one of {', '.join(a for a in _P.SIG_SCHEMES_OFFERED if a != _P.SIG_DEFAULT and _P.sig_scheme_live(a, block_height))} (absent = {_P.SIG_DEFAULT})"
    assert not isinstance(transaction.get("signature"), list) and transaction.get("multisig") is None, \
        "an entry-list or multisig signature is ML-DSA-44 only"
    assert recipient not in ml44_only, f"a {recipient} transaction is ML-DSA-44 only"
    # an account of another scheme configures its own keys from SIG_SCHEME_KEYS_HEIGHT (auth was ML-DSA-44 only before)
    assert recipient != "auth" or int(block_height) >= _P.SIG_SCHEME_KEYS_HEIGHT, "an auth transaction is ML-DSA-44 only"


_LOWER_HEX = frozenset("0123456789abcdef")


def _canonical_hex(s, n: int) -> bool:
    """Exactly `n` lowercase hex characters — the ONE spelling of a byte string. bytes.fromhex also takes uppercase,
    mixed case and whitespace, which is precisely the freedom excluded_witness_check removes."""
    return isinstance(s, str) and len(s) == n and all(c in _LOWER_HEX for c in s)


def excluded_witness_check(transaction, block_height):
    """Every witness the txid does NOT hash has exactly one byte-string spelling (protocol.py "ONE TRANSACTION, ONE BYTE
    STRING"; betanet-9 from block 1, never live on betanet-8).

    create_txid excludes `public_key` and validate_txid strips `signature` (a string, or the auth/multisig entry list
    with each entry's own key), but the block hash and the upcoming-block hash commit the full body. Without this a
    relayer could re-encode those fields (case, whitespace, an entry's extra keys or a null key) into a different body
    with the SAME txid that still validated — two nodes then held "the same" tx and built different blocks from one
    mempool, and a mixed-case key on an account's first tx became its stored PUBKEY-ONCE key, locking the owner's own
    transactions out (audit 2026-09-25, MED "sig/pubkey hex re-encoding"; tests/test_excluded_hex_fields_are_canonical.py).

    INVARIANT: a new txid-excluded field on a transaction, or a new key inside a signature entry, must be added HERE with
    its exact canonical form, or it reopens the re-encoding hole. Pure shape — no state read — so the mempool and
    verify_block agree. Height None or 0: no rule. `>= 1` is gen 27's TX_HEX_CANONICAL_HEIGHT at its gen-28 value (the
    constant is deleted), kept because validate_transaction also runs at mempool admission with the tip's height, which
    is 0 on a genesis tip."""
    if block_height is None or int(block_height) < 1:
        return
    # SIZED BY THE TX'S SCHEME (sig_scheme_check ran first); an entry list is sized per entry by its own `alg` below
    pk_n, sig_n, _ = _P.SIG_SCHEME_SIZES[tx_alg(transaction)]
    # PRESENT means canonical: an honest client that relies on the key it already published OMITS the field, it never
    # sends null or "" (validate_origin reads both as "omitted", so either was a free re-encoding of an absent key)
    if "public_key" in transaction:
        assert _canonical_hex(transaction["public_key"], pk_n), \
            f"public_key must be exactly {pk_n} lowercase hex characters"
    sig = transaction.get("signature")
    if isinstance(sig, list):
        # NO TOP-LEVEL KEY BESIDE AN ENTRY LIST (found while fixing the above, reproduced): with a list, every key rides
        # in its entry and verification never reads the top-level public_key — yet index_transactions stored it as the
        # sender's PUBKEY-ONCE key when none was stored, and the implicit config then authorizes exactly that key. So a
        # relayer adding ITS key to an account's list-signed FIRST tx (same txid, still valid) took the account over.
        # sign_entries, the wallet's auth/multisig builders and draft_multisig_spend never send one.
        assert "public_key" not in transaction, "a transaction signed with an entry list carries no top-level public_key"
        # SIG_SCHEME_KEYS_HEIGHT: an entry may name its scheme in `alg` — an offered one and never the default, absence
        # being ML-DSA-44's only spelling — and is then sized by it. Below the height an entry is ML-DSA-44 only.
        keys_live = int(block_height) >= _P.SIG_SCHEME_KEYS_HEIGHT
        shapes = ({"signature"}, {"signature", "public_key"}) + (
            ({"signature", "alg"}, {"signature", "public_key", "alg"}) if keys_live else ())
        # MSIG_MEMBER_AUTH_HEIGHT: a MULTISIG entry may also name its `member` (a protected member's rotated key derives
        # another address); always beside its public_key, which the member check needs, and only on a multisig spend
        member_live = transaction.get("multisig") is not None and int(block_height) >= _P.MSIG_MEMBER_AUTH_HEIGHT
        if member_live:
            shapes = shapes + tuple(sh | {"member"} for sh in shapes if "public_key" in sh)
        for entry in sig:
            assert isinstance(entry, dict) and set(entry) in shapes, \
                "a signature entry carries exactly signature and, optionally, public_key" + (" and alg" if keys_live else "") \
                + (" and member" if member_live else "")
            if "member" in entry:
                # one spelling: an address string exactly as it validates (lowercase hex, its own checksum)
                assert isinstance(entry["member"], str) and validate_address(entry["member"], allow_reserved=False), \
                    "a signature entry's member must be a valid address"
            if "alg" in entry:
                assert isinstance(entry["alg"], str) and _P.sig_scheme_live(entry["alg"], block_height) and entry["alg"] != _P.SIG_DEFAULT, \
                    f"a signature entry's alg must be one of {', '.join(a for a in _P.SIG_SCHEMES_OFFERED if a != _P.SIG_DEFAULT and _P.sig_scheme_live(a, block_height))} (absent = {_P.SIG_DEFAULT})"
            e_pk, e_sig, _ = _P.SIG_SCHEME_SIZES[entry.get("alg") or _P.SIG_DEFAULT]
            assert _canonical_hex(entry["signature"], e_sig), \
                f"a signature entry's signature must be exactly {e_sig} lowercase hex characters"
            if "public_key" in entry:
                assert _canonical_hex(entry["public_key"], e_pk), \
                    f"a signature entry's public_key must be exactly {e_pk} lowercase hex characters"
    else:
        assert _canonical_hex(sig, sig_n), f"signature must be exactly {sig_n} lowercase hex characters"


def validate_transaction(transaction, logger, block_height, deep=False):
    """CONSENSUS admission gate for one tx — raises AssertionError on the first violation. Checks:
    chain_id (no cross-chain replay), signature over the txid (validate_origin, PUBKEY-ONCE aware),
    sender is a real KEYED address (a keyless reserved name can never originate a tx), recipient is a
    checksum-valid address / reserved protocol recipient / registered alias, amount+fee are real
    non-negative ints (a float or bool would corrupt the integer ledger), then the per-reserved-
    recipient rules (slash proof, attest/commit/reveal duties, unbond maturity, PoSW register, Merkle
    +nullifier exits, treasury quorum, HTLC windows, fee floors, ...), and finally validate_txid so
    the signature binds the FULL body. Runs in both the mempool and block verification and reads only
    committed state, so it MUST be deterministic — nodes that disagree here fork on block validity.
    Rejection is what stands between the ledger and forged, replayed, underpaid or double-claimed txs."""
    assert isinstance(transaction, dict), "Data structure incomplete"
    assert transaction.get("chain_id") == CHAIN_ID, "Wrong or missing chain id"
    # NO UNBOUNDED BODIES (protocol.py "NO FREE REPEATABLE TRANSACTIONS"): any tx used to be able to carry unlimited extra
    # top-level keys, because the txid hashes every key and nothing listed the allowed ones — a fee-exempt message was free AND
    # unbounded in size. Checked first, before any signature or state read, so an oversized body costs one encode.
    tx_shape_check(transaction, block_height)
    # USER-SELECTABLE SIGNATURE SCHEMES: the `alg` is judged before anything sizes or verifies a witness by it
    sig_scheme_check(transaction, block_height)
    # ONE TX, ONE BYTE STRING (protocol.py, audit 2026-09-25 "sig/pubkey hex re-encoding"): the
    # witnesses the txid does not hash must have exactly one spelling, BEFORE validate_origin decodes them leniently.
    # INVARIANT: never move this after validate_origin or behind a branch — every tx kind, multisig and auth included.
    excluded_witness_check(transaction, block_height)
    # HALT-CLASS (codec safety, audit 2026-07): `data` must survive the STORAGE codec, which
    # incorporate_block -> save_block packs with ensure_ascii=False. A lone UTF-16 surrogate ("\ud800")
    # passes the txid/signature (canonical_bytes is ensure_ascii=True) yet makes that pack raise
    # UnicodeEncodeError inside a path that must never raise — ~30s of blocked production and a lost slot per
    # MIN_TX_FEE tx, network-wide. Reject it here (this gate runs at mempool admission AND in verify_block)
    # so it can never reach block storage on any node. Cheap: the encode is work save_block does anyway.
    if "data" in transaction:
        from ops import codec as _codec
        try:
            _codec.pack(transaction["data"])
        except Exception:
            raise AssertionError("transaction data is not storage-encodable")
        # BROWSER-REPRODUCIBILITY + determinism: reject any float anywhere in `data`. `data` rides into the
        # txid AND the block-hash preimage (canonical_bytes), and arbitrary-key `data` is stored verbatim by
        # some handlers. Python json renders 1.0 as "1.0" but JS JSON.stringify renders it "1", so a float
        # makes a browser light-miner's txid disagree with the node's — and it breaks the integer-only
        # consensus invariant. amount/fee/min_block are int-gated separately; this closes the free-form hole.
        assert not _has_float(transaction["data"]), "transaction data must be integer/string-shaped (no floats)"
        # SIZE CAP for ORDINARY transfers. A non-reserved recipient is a plain value send and never carries
        # a proof, so its `data` must not become free unbounded storage: without this an ordinary transfer
        # could carry ~MAX_INLINE_TX_BYTES (192 MiB) of `data` for a flat MIN_TX_FEE, bypassing the DA-blob
        # pricing (BLOB_MAX_BYTES + a burned fee) the blob path exists to enforce. Reserved recipients keep
        # their own per-branch validation (settle/unshield/bridge_withdraw/xmsg legitimately carry large
        # proofs; blob is capped at BLOB_MAX_BYTES below). Deterministic (canonical-bytes), runs in verify.
        from protocol import RESERVED_RECIPIENTS as _RESERVED
        if transaction.get("recipient") not in _RESERVED:
            assert blob_payload_size(transaction["data"]) <= BLOB_MAX_BYTES, \
                f"transaction data exceeds {BLOB_MAX_BYTES} bytes (use a DA blob for large payloads)"
    if transaction.get("multisig") is not None:
        # OPT-IN MULTISIG (ops/multisig_ops.py). Cheap consensus gates BEFORE the M signature
        # verifications in validate_origin:
        #  * PAYMENT accounts only — a multisig sender can never bond/register/vote/lock (reserved
        #    recipients all assume one-key-one-identity validator semantics);
        #  * per-signature fee floor — each ~2.4KB ML-DSA entry is stripped from the byte-size base
        #    fee (like the single signature), so charge MIN_TX_FEE per entry to price the block bytes
        #    + verification work an entry adds.
        assert transaction["recipient"] not in RESERVED_RECIPIENTS, \
            "a multisig account can only make plain transfers"
        assert isinstance(transaction.get("signature"), list), "multisig tx needs a signature list"
        # each entry at its scheme's multiplier (SIG_SCHEME_KEYS_HEIGHT; an ML-DSA-44 entry is 1, so below it = len)
        assert transaction.get("fee", 0) >= MIN_TX_FEE * sum(_entry_units(transaction["signature"])), \
            "multisig fee below the per-signature floor"
    if isinstance(transaction.get("signature"), list) and transaction.get("multisig") is None:
        # a configured account pays the fee floor for every signature entry BEYOND the first (bounded by
        # AUTH_MAX_KEYS in verify_entries) — the first is what a single-key tx already carries, so a
        # fee-exempt duty signed by one authenticator stays exempt. Each entry counts at its scheme's multiplier, and a
        # PAYING list with an entry of another scheme pays at least the whole sum — what its keys pay one at a time.
        _units = _entry_units(transaction["signature"])
        assert transaction.get("fee", 0) >= MIN_TX_FEE * (sum(_units) - (_units[0] if _units else 0)), \
            "fee below the per-signature floor"
        if any(u != 1 for u in _units) and transaction.get("fee") != 0:
            assert transaction.get("fee", 0) >= MIN_TX_FEE * sum(_units), "fee below the per-signature floor"
    _fee = transaction.get("fee")
    if "alg" in transaction and isinstance(_fee, int) and not isinstance(_fee, bool) and _fee != 0:   # type: checked below
        # a larger witness costs every node more bytes to carry and keep, and the fee is otherwise flat: a PAYING tx pays
        # its scheme's multiple of the floor. A fee-exempt kind stays exempt (each recipient branch decides whether 0 is
        # allowed — they are once-only claims from escrow, bounded by their own state, never a repeatable free tx).
        assert transaction["fee"] >= MIN_TX_FEE * _P.SIG_SCHEME_SIZES[tx_alg(transaction)][2], \
            f"fee below the {tx_alg(transaction)} floor of {MIN_TX_FEE * _P.SIG_SCHEME_SIZES[tx_alg(transaction)][2]}"
    assert validate_origin(transaction, block_height), "Invalid origin"
    # SENDER must be a real keyed address — never a reserved protocol pseudo-recipient.
    assert validate_address(transaction["sender"], allow_reserved=False), f"Invalid sender {transaction['sender']}"
    # RECIPIENT (the target) must be a checksum-valid address OR a reserved protocol recipient
    # (bond/unbond/register/heartbeat/alias/…) OR a REGISTERED ALIAS name (send-to-alias). A malformed/
    # typo target with a bad checksum, or an unregistered alias, is rejected.
    _recip = transaction["recipient"]
    if not validate_address(_recip):
        from ops import alias_ops
        assert alias_ops.resolve_alias(_recip) is not None, f"Invalid recipient {_recip}"
    assert isinstance(transaction["fee"], int) and not isinstance(transaction["fee"], bool), "Transaction fee is not an integer"
    # fee >= 0 as a TOP-LEVEL backstop (not only per-recipient): reflect_transaction debits balance-amount-fee,
    # so a negative fee MINTS coins to the sender. Non-negativity was enforced only by the scattered per-branch
    # `fee == 0 or fee >= MIN_TX_FEE` asserts; a future recipient branch that forgets one would be an inflation
    # bug. Pin it here beside the amount>=0 check, exactly as this function's own docstring already promises.
    assert transaction["fee"] >= 0, "Transaction fee lower than zero"
    # amount must be a non-negative integer (not a bool, not a float): a float would
    # satisfy the old check_balance comparison and corrupt the integer-satoshi ledger
    assert isinstance(transaction["amount"], int) and not isinstance(transaction["amount"], bool), "Transaction amount is not an integer"
    assert transaction["amount"] >= 0, "Transaction amount lower than zero"
    # min_block (optional, flexibly-landing inclusion delay) must be a sane int. Without this gate a
    # crafted non-int min_block passed admission and then raised inside match_transactions_target on
    # EVERY node's candidate assembly -> match returns False -> production halts network-wide, and the
    # poison tx can never age out because blocks stop advancing (max_block never passes). Deterministic
    # (pure shape check); no historical block can carry a malformed min_block — check_target_match
    # would have failed that block at verification.
    _mb = transaction.get("min_block", 0)
    assert isinstance(_mb, int) and not isinstance(_mb, bool) and 0 <= _mb <= transaction["max_block"], \
        "Invalid min_block"
    assert len(transaction["txid"]) >= 64

    recipient = transaction["recipient"]
    if recipient == "slash":
        _validate_slash(transaction, block_height)
    elif recipient == "attest":
        _validate_attest(transaction)
    elif recipient in ("commit", "reveal"):
        _validate_commit_reveal(transaction, recipient)
    elif recipient == "duty":
        _validate_duty(transaction)
    elif recipient in ("unbond", "withdraw"):
        _validate_unbond_withdraw(transaction, recipient, block_height)
    elif recipient == "register":
        _validate_register(transaction, block_height)
    elif recipient == "legacy_claim":
        _validate_legacy_claim(transaction, block_height)
    elif recipient == "tpm_ready":
        _validate_tpm_ready(transaction, block_height)

    elif recipient in ("tpm_enrol", "tpm_challenge", "tpm_commit", "tpm_reveal"):
        _validate_tpm_ceremony(transaction, block_height, recipient)
    elif recipient in ("pool", "delegate", "undelegate"):
        _validate_pool_delegation()
    elif recipient == "msgkey":
        _validate_msgkey(transaction, block_height)
    elif recipient == "auth":
        _validate_auth(transaction, block_height)
    elif recipient == "alias":
        _validate_alias(transaction, block_height)
    elif recipient == "blob":
        _validate_blob(transaction, block_height)
    elif recipient == "settle":
        _validate_settle(transaction, block_height, deep)
    elif recipient == "bridge":
        _validate_bridge(transaction)
        # Deposits credit the DEFAULT-namespace escrow ledger (where the exec node credits the depositor);
        # only that rollup's settled root can release them (per-namespace cap in bridge_withdraw), which is
        # what closes the lone-quorum drain via any fresh/attacker namespace.
    elif recipient == "faucet":
        _validate_faucet(transaction)
    elif recipient == "bridge_withdraw":
        _validate_bridge_withdraw(transaction, block_height)
    elif recipient == "xmsg":
        _validate_xmsg(transaction, block_height)
    elif recipient == "dividend_withdraw":
        _validate_dividend_withdraw(transaction, block_height)
    elif recipient == "treasury_vote":
        _validate_treasury_vote(transaction)
    elif recipient == "treasury_execute":
        _validate_treasury_execute(transaction)
    elif recipient == "htlc_lock":
        _validate_htlc_lock(transaction)
    elif recipient == "htlc_claim":
        _validate_htlc_claim(transaction)
    elif recipient == "htlc_refund":
        _validate_htlc_refund(transaction)
    elif recipient in ("invite", "invite_lock", "invite_claim", "invite_refund"):
        _validate_invite(transaction, block_height)
    elif recipient == "shield":
        _validate_shield(transaction, block_height)
    elif recipient == "unshield":
        _validate_unshield(transaction, block_height)
    else:
        # ordinary transfer / bond / send-to-alias: deterministic minimum-fee floor (anti-spam), block 1
        assert transaction["fee"] >= MIN_TX_FEE, f"Transaction fee below minimum {MIN_TX_FEE}"

    # bind the signature to the FULL body: the signature only covers the txid, so without
    # recomputing the txid from the body an attacker could keep a valid (sender, public_key,
    # txid, signature) and swap recipient/amount. The block path previously skipped this.
    assert validate_txid(transaction, logger=logger), "Transaction id does not match its contents"
    return True


# THE PER-RECIPIENT RULES OF validate_transaction (consolidation stage 3, 2026-10-19): each one is the body of a
# branch of its `if recipient == ...` chain, MOVED VERBATIM — nothing rewritten, so consensus is byte-identical
# (proven by the replay harness and an AST comparison of every body against the pre-move tree). Each raises
# AssertionError on the first violation, exactly as the inline branch did; validate_transaction still owns the
# shared checks before the dispatch and validate_txid after it, and the chain's order is unchanged.


def _validate_slash(transaction, block_height):
    # SLASHING (#15 step 5C): a FEE-EXEMPT tx whose `data` carries an equivocation proof — the
    # same identity validly signed two blocks at one slot. Anyone may report it (the proof is
    # the anti-spam: it can't be forged, and one-per-(offender,height) blocks replay). The
    # offender must currently hold >= SLASH_BOND_PENALTY so apply_slash never floors (revert-safe).
    assert transaction["amount"] == 0, "Slash tx must have zero amount"
    assert transaction["fee"] == 0, "Slash tx is fee-exempt (fee must be 0)"
    result = resolve_slash(transaction.get("data"), block_height)   # judged at THIS block (ADDRESS_KEY_BIND)
    assert result, "Invalid or missing equivocation proof"
    offender, height = result
    assert not kv_ops.slash_exists(offender, height), "This offence is already slashed (replay)"
    offender_acc = get_account(offender, create_on_error=False)
    assert offender_acc and offender_acc.get("bonded", 0) >= SLASH_BOND_PENALTY, \
        "Offender holds insufficient bonded stake to slash"


def _validate_attest(transaction):
    # FFG attestation (#6) — HISTORICAL single-duty form: kept consensus-valid forever (genesis
    # sync replays the pre-`duty` blocks that carry these), but the mempool refuses NEW ones —
    # honest emission is the merged `duty` tx (doc/consensus-aggregation.md).
    assert transaction["amount"] == 0, "Attest tx must have zero amount"
    assert transaction["fee"] == 0, "Attest tx is fee-exempt (fee must be 0)"
    _validate_attest_fields(transaction.get("data") or {}, transaction["max_block"], transaction["sender"])


def _validate_commit_reveal(transaction, recipient):
    # COMMIT-REVEAL RANDAO (#7) — HISTORICAL single-duty forms (see the `attest` note): valid for
    # replay, refused at the mempool; honest emission is the merged `duty` tx.
    assert transaction["amount"] == 0, "Commit/reveal tx must have zero amount"
    assert transaction["fee"] == 0, "Commit/reveal tx is fee-exempt (fee must be 0)"
    if recipient == "commit":
        _validate_commit_fields(transaction.get("data") or {}, transaction["max_block"], transaction["sender"])
    else:
        _validate_reveal_fields(transaction.get("data") or {}, transaction["max_block"], transaction["sender"])


def _validate_duty(transaction):
    # MERGED EPOCH DUTY (doc/consensus-aggregation.md): a bonded validator's whole per-epoch
    # consensus participation in ONE fee-exempt tx — sections `attest` (epoch X = the landing
    # epoch), `commit` (X+2) and `reveal` (X+1), each optional, each validated by EXACTLY the
    # same field rules as the historical single-duty forms (shared helpers). The sender must
    # hold a seat in epoch X's DUTY COMMITTEE (beacon-sampled, stake-weighted — the O(seats)
    # consensus-load bound); a reveal needs no committee check beyond its own commitment, which
    # already proves committee membership at commit time.
    from ops.block_ops import duty_committee_for_epoch
    from ops.mining_ops import epoch_of
    assert transaction["amount"] == 0, "Duty tx must have zero amount"
    assert transaction["fee"] == 0, "Duty tx is fee-exempt (fee must be 0)"
    data = transaction.get("data") or {}
    sections = {k: data.get(k) for k in ("attest", "commit", "reveal") if data.get(k) is not None}
    assert sections, "Duty tx carries no sections"
    assert set(data.keys()) <= {"attest", "commit", "reveal"}, "Duty tx carries unknown sections"
    tb = transaction["max_block"]
    X = epoch_of(tb)
    acc = get_account(transaction["sender"], create_on_error=False)
    assert acc and acc.get("bonded", 0) >= B_MIN, "Duty sender is not a bonded validator"
    # A reveal-only duty opens a commitment the sender made while seated, so it needs no seat of its own.
    # INVARIANT: every other section still requires the landing epoch's seat. REVEAL_SEATLESS_HEIGHT (gen 28's gate,
    # 1 from gen 29, inlined in G9): `tb >= 1` stays — max_block is sender-chosen, and a max_block of 0 kept the seat.
    if not (set(sections) == {"reveal"} and tb >= 1):
        committee = duty_committee_for_epoch(X)
        assert transaction["sender"] in committee, "Duty sender holds no seat in this epoch's committee"
    if "attest" in sections:
        a = sections["attest"]
        assert isinstance(a, dict) and a.get("target_epoch") == X, "Duty attest must target the landing epoch"
        _validate_attest_fields(a, tb, transaction["sender"])
    if "commit" in sections:
        c = sections["commit"]
        assert isinstance(c, dict) and c.get("target_epoch") == X + 2, "Duty commit must target epoch X+2"
        _validate_commit_fields(c, tb, transaction["sender"])
    if "reveal" in sections:
        r = sections["reveal"]
        assert isinstance(r, dict) and r.get("target_epoch") == X + 1, "Duty reveal must target epoch X+1"
        _validate_reveal_fields(r, tb, transaction["sender"])


def _validate_unbond_withdraw(transaction, recipient, block_height=None):
    # UNBOND DELAY: fee-exempt actions on the sender's OWN stake. `unbond` requests a release (coins
    # stay bonded + slashable); `withdraw` claims it only at/after the matured release_block. Bound
    # to max_block (the deterministic landing block) so the mempool gate and block validation agree.
    from ops.account_ops import is_unbond_cancel
    if recipient == "unbond" and is_unbond_cancel(transaction, block_height):
        _validate_unbond_cancel(transaction)
        return
    assert transaction["fee"] == 0, "unbond/withdraw is fee-exempt (fee must be 0)"
    acc = get_account(transaction["sender"], create_on_error=False)
    assert acc, "unbond/withdraw from an account with no stake"
    pending = kv_ops.unbond_get(transaction["sender"])
    if recipient == "unbond":
        assert transaction["amount"] > 0, "unbond amount must be positive"
        assert acc.get("bonded", 0) >= transaction["amount"], "unbond amount exceeds bonded stake"
        assert pending is None, "an unbond is already pending (one withdrawal at a time)"
    else:  # withdraw
        assert pending, "no pending unbond to withdraw"
        assert transaction["max_block"] >= pending["release_block"], \
            "unbond has not matured yet (BOND_UNLOCK_DELAY)"
        data = transaction.get("data") or {}
        assert data.get("amount") == pending["amount"] and data.get("release_block") == pending["release_block"], \
            "withdraw data does not match the pending unbond"
        assert acc.get("bonded", 0) >= pending["amount"], "bonded stake is below the pending unbond"


def _validate_unbond_cancel(transaction):
    """`unbond` {op: cancel, amount, release_block}: take back the sender's pending unbond (protocol.py "AN UNBOND STOPS
    EARNING AT ONCE"). The data must be EXACTLY the pending record — apply deletes it and revert re-puts it from these
    fields, so a mismatch would make rollback write a different record than the one it removed. INVARIANT: the fee
    floor stays (an unbond is free, so a free cancel would make request+cancel a free repeatable pair — protocol.py "NO
    FREE REPEATABLE TRANSACTIONS"), and it is the scheme's floor, like every paying transaction (rule 12)."""
    from protocol import MIN_TX_FEE
    data = transaction.get("data")
    assert set(data) == {"op", "amount", "release_block"}, "an unbond cancel carries exactly op, amount and release_block"
    assert transaction["amount"] == 0, "an unbond cancel moves no coins (amount must be 0)"
    floor = MIN_TX_FEE * _P.SIG_SCHEME_SIZES[tx_alg(transaction)][2]
    assert transaction["fee"] >= floor, f"an unbond cancel pays the network fee (at least {floor})"
    acc = get_account(transaction["sender"], create_on_error=False)
    assert acc, "unbond cancel from an account with no stake"
    assert int(acc.get("balance", 0)) >= transaction["fee"], "spendable balance does not cover the fee"
    pending = kv_ops.unbond_get(transaction["sender"])
    assert pending, "no pending unbond to cancel"
    for k in ("amount", "release_block"):
        v = data.get(k)
        assert isinstance(v, int) and not isinstance(v, bool) and v == pending[k], \
            "cancel data does not match the pending unbond"


def renew_scope(transaction, acc):
    """What a renewal signed by a RENEW-ONLY key may be (protocol.py "A RENEW-ONLY KEY"): no referrer, and the device the
    account is ALREADY bound to — the same binding key (`devkey`) whose row still points back at the account, a signature
    renewal of its bound credential, or a permanent hardware wallet's statement-free renewal (_validate_register checks
    the perm row). It can never bind a new device or move this identity elsewhere. Raises AssertionError."""
    assert transaction.get("data") in ("", None), "a renewal signed by the renew key names no referrer"
    acc = acc or {}
    dk = acc.get("devkey")
    assert isinstance(dk, str) and dk, "the renew key renews a bound identity; this account has no device yet"
    bound = kv_ops.devbind_get(dk)
    assert bound and bound[0] == transaction["sender"], "the renew key renews a bound identity; its device has moved"
    dev = transaction.get("device")
    if not isinstance(dev, dict) or is_assert_device(dev):
        return                                    # statement-free (perm, checked in _validate_register) or an assertion
    from protocol import DEVICE_BIND_MAX_CERT_SECS, android_device_apps_at
    from ops.device_attest import device_binding_key
    # at the tx's own height: a register lands exactly at max_block (the same key _validate_register and apply derive)
    apps = android_device_apps_at(int(transaction.get("max_block", 0)))
    try:
        dkey = device_binding_key(dev, DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True, device_apps=apps)
        cert = device_binding_key(dev, DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True) if apps else dkey
    except (ValueError, IndexError) as e:
        raise AssertionError(f"register: {e}")
    # ONE PHONE, ONE IDENTITY, IN EVERY PROFILE (protocol.py): the first statement keyed on the app's phone id is taken
    # while its certificate is still the one this identity is bound to — the same app instance, proven by the key the
    # phone's hardware assigned it — so a renewing phone changes keys without its owner's tap. INVARIANT: the renew key
    # never binds a key whose statement shows neither the bound key nor the bound certificate.
    assert dkey == dk or cert == dk, "the renew key renews only the device this identity is bound to"


def _validate_register(transaction, block_height):
    assert transaction["amount"] == 0, "register tx must have zero amount"
    assert transaction["fee"] == 0, "register tx is fee-exempt (fee must be 0)"
    validate_register_referrer(transaction, block_height)
    from ops.block_ops import get_block_hash_by_number
    anchor = get_block_hash_by_number(max(0, transaction["max_block"] - POSW_ANCHOR_OFFSET))
    assert anchor, "registration anchor block not found"
    assert kv_ops.recert_latest(transaction["sender"]) < (block_height // EPOCH_LENGTH), \
        "sender already recerted this epoch (one register per epoch)"
    # REAL DEVICE (gen 25, doc/device-attestation.md): every register tx — entry or renewal — carries a hardware
    # attestation over the anchor-bound challenge, verified by the native kernel against the PINNED vendor
    # roots. This replaced the sequential-work proof (PoSW) and its difficulty machinery at the betanet-7
    # reroll: a VM, a desktop without hardware, an emulator, a virtual TPM or a rooted phone cannot attest;
    # a genuine device needs a human tap per identity per lease.
    from protocol import DEVICE_BIND_MAX_CERT_SECS, permanent_classes_at, TPM_HELLO_SIGNUP_CLOSED_HEIGHT, \
        TPM_HELLO_RETIRED_HEIGHT, ANDROID_KEY_ORIGIN_HEIGHT, ANDROID_KEY_APPS, ANDROID_KEY_RENEW_ONLY_APPS, \
        ANDROID_RKP_CHAIN_HEIGHT, ANDROID_RKP_ROOT, ANDROID_RKP_CA2, ANDROID_KEY_EXT_UNIQUE_HEIGHT, \
        ANDROID_ROT_DER_HEIGHT, \
        TPM_EK_GUARD_HEIGHT, DEVICE_SUPERSEDED_GUARD_HEIGHT, ANDROID_APP_SIGNUP_HEIGHT, ANDROID_KEY_PASSKEY_APPS, \
        android_device_apps_at
    epoch_now = block_height // EPOCH_LENGTH
    # THE DEVICE GATES ARE GONE (gen 25's DEVICE_BIND_HEIGHT, DEVICE_BIND_STRICT_HEIGHT, DEVICE_BIND_PERMANENT_HEIGHT and
    # DEVICE_REBIND_INSTANT_HEIGHT were all 1 from gen 26). `block_height >= 1` below is that value, kept only because
    # this function also runs at mempool admission on a genesis tip (block_height 0), where every one of them was off.
    # BINDING MODES (doc/device-attestation.md §"Binding modes"): a register WITHOUT a statement is the statement-free
    # presence renewal of an identity permanently bound to a hardware wallet — valid only while the sender's `devkey`
    # row still points back at the sender in "perm" mode (a rebind elsewhere ends it from the next block). For anyone
    # else it is the historical "Missing device attestation".
    stmt_free = bool(block_height >= 1 and not isinstance(transaction.get("device"), dict))
    if is_assert_device(transaction.get("device")):
        # SIGNATURE RENEWAL (LEASE_V2_EPOCH): the credential a statement bound signs this block's challenge; nothing is
        # bound and no device key is derived (the shape has no certificate). Validated in full here.
        verify_register_assertion(transaction, anchor)
    elif stmt_free:
        acc_r = get_account(transaction["sender"], create_on_error=False) or {}
        dk = acc_r.get("devkey")
        bound = kv_ops.devbind_get(dk) if isinstance(dk, str) and dk else None
        assert bound and bound[0] == transaction["sender"] and bound[2] == "perm", \
            "Missing device attestation (a registered identity must be a real device; only an identity bound for life " \
            "to a hardware wallet renews without one)"
    else:
        verify_register_device(transaction, anchor)
        # ONE DEVICE, ONE IDENTITY (doc/device-attestation.md §"One device, one identity"):
        # the device certificate behind this statement may vouch for ONE sender per lease. A class with no per-device
        # certificate (FIDO2 batch key, Apple, batch-attested Android) cannot be bound and is refused outright —
        # "using one device to attest 100,000 wallets must be impossible". Reads the same consensus table
        # apply_register writes, at the block's own height.
        if block_height >= 1:
            from ops.device_attest import device_binding_key
            try:
                # strict: duplicate CBOR keys are refused, so the chain the kernel verified IS the certificate that
                # gets bound (IndexError/ValueError alike = malformed = invalid)
                # canonical: keyed on the certificate's SIGNED part, trailing bytes refused — the raw-bytes key let
                # one device back unlimited identities (protocol.py "ONE DEVICE, ONE IDENTITY — FOR REAL"; gen 27's
                # DEVICE_BIND_CANONICAL_HEIGHT, 1 from gen 28 and deleted — this block already requires height >= 1)
                # device_apps: ONE PHONE, ONE IDENTITY, IN EVERY PROFILE (protocol.py) — from its height a NADO-app
                # statement binds on the phone id it attests, and one without it (an older app, another profile) is refused
                dkey = device_binding_key(transaction.get("device") or {}, DEVICE_BIND_MAX_CERT_SECS, strict=True,
                                          canonical=True, device_apps=android_device_apps_at(block_height))
            except (ValueError, IndexError) as e:
                raise AssertionError(f"register: {e}")
            # NO COOLDOWN (gen 25's DEVICE_REBIND_INSTANT_HEIGHT, 1 from gen 26, deleted with the pre-gate cooldown it
            # replaced): a device may move to another sender in any block, because apply EVICTS the identity it leaves
            # (its lease is voided at once), so one device backs one identity at every instant.
            # ...BUT NOT TO A NEW SENDER EVERY BLOCK (protocol.py "NO FREE REPEATABLE TRANSACTIONS", audit 2026-09-27).
            # A register needs no funds and creates its sender's account, so one device hopping to a fresh address
            # each block was a free ~13 KB tx and a new account row per block, forever. A device moves to a DIFFERENT
            # sender at most once per epoch (60 blocks): the first move — a lost key, a sold device, a wallet
            # migration — is still instant, and renewals by the bound sender are unaffected.
            # INVARIANT: keep the first move instant; bound the rest.
            _cur = kv_ops.devbind_get(dkey)
            assert not (_cur and _cur[0] != transaction["sender"] and int(_cur[1]) == epoch_now), \
                "register: this device already moved to another account this epoch — try again next epoch"
            if dkey.startswith("ek:") and block_height >= TPM_EK_GUARD_HEIGHT and _cur and _cur[0] != transaction["sender"]:
                # A CHIP STAYS WITH ITS LIVE IDENTITY (protocol.py). The certificate is public, so a move is only as
                # strong as the k challengers who proved the mover's record; a live identity is never the price of a
                # collusion. INVARIANT: an `ek` binding never leaves an identity that is live at this epoch.
                _h = str(_cur[0])
                _lat = kv_ops.recert_latest(_h)
                _live = _lat >= 0 and epoch_now - _lat < kv_ops.lease_of(_h, _lat) \
                    and _lat > kv_ops.devevict_voided(_h, epoch_now)
                assert not _live, \
                    "register: this chip backs another identity that is still live — it can move once that identity " \
                    "stops renewing and its lease ends (at most 7 days)"
            if block_height >= DEVICE_SUPERSEDED_GUARD_HEIGHT and _cur and _cur[0] != transaction["sender"]:
                # A REPLACED DEVICE KEY BACKS NO SECOND IDENTITY (protocol.py). The row still names an identity whose own
                # device is now ANOTHER key (the NADO app took over a passkey binding — both keys stay on one phone).
                # Moving it evicts that identity, but the eviction never bites: it renews with the key it holds now, so
                # one phone would back two. INVARIANT: a key an identity replaced never backs another sender while that
                # identity is live (renewed inside its lease, not evicted); /devbind_lookup reads the same.
                _h = str(_cur[0])
                _dk_h = (get_account(_h, create_on_error=False) or {}).get("devkey")
                if isinstance(_dk_h, str) and _dk_h and _dk_h != dkey:
                    _lat = kv_ops.recert_latest(_h)
                    _live = _lat >= 0 and epoch_now - _lat < kv_ops.lease_of(_h, _lat) \
                        and _lat > kv_ops.devevict_voided(_h, epoch_now)
                    assert not _live, \
                        "register: this device key was replaced by another one for a live identity — it backs no " \
                        "second identity while that one renews (a phone's key renews itself within about two weeks)"
            if dkey.startswith("tpm:") and block_height >= TPM_HELLO_SIGNUP_CLOSED_HEIGHT:
                # WINDOWS HELLO IS RETIRED (protocol.py): the AIK is per Windows ACCOUNT, so one PC held an identity per
                # account. A Hello statement may only keep an identity that is already one — the same AIK, or a
                # re-issued AIK replacing the sender's own Hello binding — and from TPM_HELLO_RETIRED_HEIGHT not even
                # that. INVARIANT: no `tpm` statement ever makes a sender an identity it was not already.
                assert block_height < TPM_HELLO_RETIRED_HEIGHT, \
                    "register: Windows Hello is retired — enrol this PC's chip with the NADO app (get.nadochain.com)"
                acc_h = get_account(transaction["sender"], create_on_error=False) or {}
                dk_h = acc_h.get("devkey")
                own = kv_ops.devbind_get(dk_h) if isinstance(dk_h, str) and dk_h.startswith("tpm:") else None
                assert (_cur and _cur[0] == transaction["sender"]) or (own and own[0] == transaction["sender"]), \
                    "register: new Windows Hello sign-ups are closed — enrol this PC's chip with the NADO app (get.nadochain.com)"
            if dkey.startswith("android-key:") and block_height >= ANDROID_KEY_ORIGIN_HEIGHT:
                # ANDROID: THE PASSKEY SERVICE OR THE NADO APP, ON A LOCKED PHONE (protocol.py). The phone's hardware signs
                # who asked for the key and whether the phone is locked; before this height nothing read either, so any
                # app (and any rooted phone) could vouch. INVARIANT: an android-key binding needs a locked, verified-boot
                # phone and a pinned app, and the NADO app never makes or moves an identity — it renews the one it holds.
                from ops.device_attest import android_statement_origin, android_key_app
                try:
                    _o = android_statement_origin(transaction.get("device") or {})
                except (ValueError, IndexError) as e:
                    raise AssertionError(f"register: {e}")
                if block_height >= ANDROID_KEY_EXT_UNIQUE_HEIGHT:
                    # ONE READING OF A PHONE'S KEY DESCRIPTION (protocol.py). The kernel reads the first copy of an
                    # extension and android_key_origin the last. INVARIANT: a leaf naming an extension twice is refused,
                    # so both always read the same one.
                    assert not _o.get("dup_ext"), \
                        "register: this phone's key certificate repeats an extension — no genuine phone writes one"
                if block_height >= ANDROID_RKP_CHAIN_HEIGHT:
                    # THE REMOTE-PROVISIONING CHAIN, PINNED (protocol.py "A PHONE KEY IS A REMOTELY PROVISIONED ONE").
                    # INVARIANT: an android-key binding is a certificate Google's provisioning service issued — root and
                    # Droid CA2 by hash, exactly five certificates — so no other CA can mint the key the binding reads.
                    from ops.device_attest import android_rkp_chain
                    assert android_rkp_chain(transaction.get("device") or {}, ANDROID_RKP_ROOT, ANDROID_RKP_CA2), \
                        "register: this phone's key was not issued by Google's remote key provisioning — a phone from " \
                        "Android 12 on, with Google services, provisions one"
                if block_height >= ANDROID_ROT_DER_HEIGHT:
                    # A PHONE'S BOOT STATE IS READ FROM ONE BYTE (protocol.py). INVARIANT: the lock and boot fields the
                    # check below reads are each exactly one byte — an empty or zero-padded field read as locked/verified.
                    assert _o.get("rot_der"), \
                        "register: this phone's key certificate states its lock and boot state in a malformed form — " \
                        "no genuine phone writes one"
                assert _o["locked"] and _o["boot"] == 0, \
                    "register: a phone vouches for an identity only with a locked bootloader and verified boot " \
                    "(this one is unlocked or runs a modified system)"
                _app = android_key_app(_o, ANDROID_KEY_APPS)
                assert _app, "register: this phone's statement was not made by its passkey service or the NADO app"
                if block_height >= ANDROID_APP_SIGNUP_HEIGHT:
                    # A PHONE SIGNS UP WITH THE NADO APP (protocol.py). INVARIANT: from the height the passkey service only
                    # renews the very key whose row already names the sender — it never makes, moves or re-keys an
                    # identity. The app is the one path, under every device rule above and below (the replaced-key guard
                    # included). NOT "one identity per phone" for a passkey identity bound BEFORE this height: the two
                    # keys are unlinkable, so it renews alongside an app identity on the same phone until its provisioned
                    # certificate rotates (at most DEVICE_BIND_MAX_CERT_SECS); closing that sooner is a gated deadline on
                    # passkey renewals, the operator's decision (2026-12-18 audit).
                    assert _app not in ANDROID_KEY_PASSKEY_APPS or (_cur and _cur[0] == transaction["sender"]), \
                        "register: phones sign up with the NADO app (get.nadochain.com) — it also keeps this identity " \
                        "renewed once the passkey's certificate changes"
                elif _app in ANDROID_KEY_RENEW_ONLY_APPS and not (_cur and _cur[0] == transaction["sender"]):
                    # THE APP'S KEY IS ITS OWN (measured 2026-12-16: on one phone the passkey service and the NADO app
                    # attest under DIFFERENT certificates, 147 blocks apart — remote provisioning assigns a key per
                    # app), so its first statement can never carry the key the sign-up bound. It may take over the
                    # sender's OWN live phone binding, which makes no identity; a sender that is not already a phone
                    # identity is refused. INVARIANT: the NADO app never makes an identity.
                    acc_a = get_account(transaction["sender"], create_on_error=False) or {}
                    dk_a = acc_a.get("devkey")
                    own_a = kv_ops.devbind_get(dk_a) if isinstance(dk_a, str) and dk_a.startswith("android-key:") else None
                    assert own_a and own_a[0] == transaction["sender"], \
                        "register: the NADO app renews the identity this phone already holds — sign up in the wallet"
            if dkey.split(":", 1)[0] in permanent_classes_at(block_height):
                # ONE HARDWARE WALLET PER IDENTITY: an identity whose live permanent device is a DIFFERENT one is refused a
                # second (a replaced or lost hardware wallet means a new account, or that device rebinding here later).
                acc_r = get_account(transaction["sender"], create_on_error=False) or {}
                dk_prev = acc_r.get("devkey")
                if isinstance(dk_prev, str) and dk_prev and dk_prev != dkey:
                    pb = kv_ops.devbind_get(dk_prev)
                    assert not (pb and pb[0] == transaction["sender"] and pb[2] == "perm"), \
                        "register: this identity is already bound for life to another hardware wallet — use that device, " \
                        "or bind this one to a new account"


def _validate_legacy_claim(transaction, block_height):
    # LEGACY CLAIM (gen 28; operator: "sign with your old key and get the coins"). An account whose key no chain
    # ever saw was carried at its OLD 46-character format-1 address, which format 2 refuses as a sender; its owner's
    # key K claims it from K's format-2 address (validate_origin has bound the sender to K). The claim names the
    # old address and its EXACT balance, so apply moves a stated amount and a rollback moves exactly that back, and
    # a second claim fails because the balance is then zero. ACCEPTED RISK (operator's decision, 332 accounts /
    # 142 NADO measured 2026-09-28): a key sharing the old address's 21 bytes can claim first — the exposure those
    # accounts already carried on gen 27. INVARIANT: only ever the whole balance, only an address with no key.
    # `>= 1` IS THE DELETED GATE'S OWN VALUE (LEGACY_CLAIM_HEIGHT was 1 from gen 28, deleted after the betanet-9
    # reroll): mempool admission validates at the tip's height, which is 0 on a genesis tip, and a claim was
    # refused there. Keep it; it changes no verdict on a chain with a block.
    from protocol import ADDRESS_BODY, ADDRESS_PREFIX
    from ops.address_ops import legacy_address
    assert block_height is not None and int(block_height) >= 1, "legacy claims are not enabled on this chain"
    assert transaction["amount"] == 0 and transaction["fee"] == 0, "legacy_claim carries no amount and no fee"
    data = transaction.get("data")
    assert isinstance(data, dict) and set(data) == {"legacy", "amount"}, "legacy_claim data is {legacy, amount}"
    legacy, amt = data["legacy"], data["amount"]
    assert isinstance(legacy, str) and len(legacy) == len(ADDRESS_PREFIX) + ADDRESS_BODY + 4, "not an old-format address"
    assert legacy != transaction["sender"], "a legacy claim cannot name its own sender"
    pk = transaction.get("public_key") or (get_account(transaction["sender"], create_on_error=False) or {}).get("public_key")
    assert isinstance(pk, str) and pk, "legacy_claim needs the claimant's public key"
    assert legacy_address(pk) == legacy, "this key's old address is not the one claimed"
    old = get_account(legacy, create_on_error=False)
    assert old and not old.get("public_key"), "only an old address whose key no chain ever saw can be claimed"
    assert int(old.get("bonded", 0) or 0) == 0, "a bonded old address cannot be claimed"
    assert isinstance(amt, int) and not isinstance(amt, bool) and amt > 0 and amt == int(old.get("balance", 0) or 0), \
        "legacy_claim amount must be the old address's whole balance"


def _validate_tpm_ready(transaction, block_height):
    # VOLUNTEERING TO BE DRAWN. Carries nothing and proves nothing: it is an operator declaring that
    # this node runs the challenger loop, so the draw can prefer addresses that have said so over
    # addresses that merely look like validators on chain. Zero amount, no data, and the signature
    # (checked for every transaction) is the whole of what makes it the sender's own statement.
    # gen 25's DEVICE_ATTEST_EK_READY_HEIGHT was 1 from gen 26 (deleted); only block_height 0 (mempool admission on
    # a genesis tip) fell below it, and keeps its verdict.
    assert block_height >= 1, "challenger announcements are not enabled yet"
    assert int(transaction.get("amount") or 0) == 0, "tpm_ready carries no amount"
    assert not transaction.get("data"), "tpm_ready carries no data"
    # A VOLUNTEER HAS STAKE (protocol.py "NO FREE REPEATABLE TRANSACTIONS", audit 2026-09-27). This used to be the
    # cheapest message on the chain: any fee, no uniqueness key, sendable from a never-funded address (it skips the
    # empty-account check), and it wrote the sender's account row — free, unlimited, every block — and every sender
    # joined the challenger pool at weight 1, so a thousand free addresses outweighed the fleet in the TPM challenger
    # draw. It is fee-free only from a bonded sender, once per sender per block (reserved_uniqueness_key), and writes
    # nothing. Unconditional: the `>= 1` assert above already holds (gen 27's SPAM_HARDEN_HEIGHT, deleted).
    # INVARIANT: an announcement must cost the announcer stake; never let it through from an unbonded account.
    assert transaction["fee"] == 0, "tpm_ready is fee-exempt (fee must be 0)"
    _acc = get_account(transaction["sender"], create_on_error=False)
    assert _acc and _acc.get("bonded", 0) >= B_MIN, "only a bonded validator can volunteer as a challenger"


def _validate_tpm_ceremony(transaction, block_height, recipient):
    # VENDOR-ENDORSED TPM ENROLMENT (doc/tpm-attestation-without-a-ca.md).
    # Four fee-exempt, zero-amount messages that prove an attestation key lives inside a chip whose
    # ENDORSEMENT key a silicon vendor certified — the path for the 26.8 % of attempts Windows Hello
    # refuses, and the only path a headless Linux node has ever had.
    #
    # NOTHING HERE CONFERS STANDING. A completed enrolment records that one attestation key is inside one
    # certified chip. It is `register` that consumes it, with a FRESH TPM2_Certify over that block's own
    # challenge, and the identity binds to the ENDORSEMENT key — so enrolling ten attestation keys in one
    # chip yields one identity, not ten. Anyone may spend blocks on enrolments that buy them nothing.
    from protocol import DEVICE_ATTEST_EK_CHALLENGERS
    from ops import tpm_enrol as _te
    # gen 25's DEVICE_ATTEST_EK_HEIGHT was 1 from gen 26 (deleted); only block_height 0 (mempool admission on a
    # genesis tip) fell below it, and keeps its verdict.
    assert block_height >= 1, "vendor-endorsed TPM enrolment is not enabled yet"
    data = transaction.get("data") or {}
    assert isinstance(data, dict), f"{recipient} data must be an object"
    sender = transaction["sender"]
    # A COPIED CERTIFICATE BLOCKS NOBODY WHO BONDS (protocol.py, F1): from TPM_ENROL_BOND_HEIGHT a tpm_enrol may carry
    # exactly TPM_ENROL_BOND, which lets it open beside a live enrolment of its chip. Every other message, and every
    # tpm_enrol below the gate, stays fee-exempt and zero-value. INVARIANT: apply (account_ops.apply_tpm_enrol_bond)
    # escrows exactly the amount this admits, and the spend ledgers (_spend_costs) count it against the balance.
    _bonded = tpm_enrol_bonded(transaction, block_height)
    assert transaction["fee"] == 0 and (transaction["amount"] == 0 or _bonded), \
        f"{recipient} tx is fee-exempt and carries no amount" + (
            f" (or exactly the {P_TPM_ENROL_BOND_TEXT} enrolment bond)" if recipient == "tpm_enrol"
            and _P.tpm_enrol_bond_live(block_height) else "")
    if _bonded:
        assert validate_address(tpm_enrol_refund_to(transaction), allow_reserved=False), \
            "the enrolment bond's refund address is not a valid address"
        assert int((get_account(sender, create_on_error=False) or {}).get("balance", 0)) >= int(transaction["amount"]), \
            f"this identity holds less than the {P_TPM_ENROL_BOND_TEXT} enrolment bond — send it the bond first"
    if recipient == "tpm_enrol":
        # STEP 1. The chip's endorsement chain and the public area of the key it will vouch for. The
        # chain is verified by the native kernel against the PINNED vendor roots — real vendor
        # certificates are not strictly DER and no Python parser in the node's runtime reads them.
        from ops import attest_native
        chain = _hex_list(data.get("ek"), 8, 8192, "ek chain")
        pub = _hex_bytes(data.get("pub"), 2048, "attestation public area")
        # the clock is _anchor_time, and apply_tpm_enrol_tx re-runs this same call through it — validation and
        # apply must judge the chain at the SAME agreed time or a record validated here fails to apply there
        _now = _anchor_time(transaction, block_height)
        ek = cert_verdict(lambda t: attest_native.verify_ek(chain, t, height=block_height), _now)
        assert ek.get("ok"), f"endorsement certificate rejected: {ek.get('reason')}"
        from protocol import ek_roots_at
        # the set the kernel just verified against (ek_roots_at), not the base set: the base set refused Intel
        # V2-root chips the kernel had accepted (betanet-8 below block 1400; protocol.py "ENROLMENT TRUSTS THE
        # ROOTS IN FORCE"). INVARIANT: the kernel's set and this one are the same call at the same height.
        assert ek.get("root_sha256") in ek_roots_at(block_height), \
            "endorsement certificate does not chain to a pinned silicon-vendor root"
        _te.validate_publication(str(ek["identity"]), pub)
        from protocol import TPM_EK_GUARD_HEIGHT
        if block_height >= TPM_EK_GUARD_HEIGHT:
            # ITS KEY IS RSA (protocol.py "A CHIP STAYS WITH ITS LIVE IDENTITY, AND ITS KEY IS RSA"): the challengers
            # seal with RSA-OAEP, and any other key read as a modulus is a number anyone may factor. INVARIANT: no
            # record opens for an endorsement key the credential cannot be sealed to.
            from ops.tpm_aik import ek_rsa_ok
            assert ek_rsa_ok(attest_native.ek_public_der(chain[0])), \
                "endorsement key is not RSA-2048 or larger — enrol the chip's RSA endorsement key"
        from protocol import TPM_AIK_FLOOR_HEIGHT
        if block_height >= TPM_AIK_FLOOR_HEIGHT:
            # AN ATTESTATION KEY IS RSA-2048 OR LARGER (protocol.py): its certify signatures are the chip's renewal
            # evidence for the life of the enrolment. INVARIANT: tests/test_an_attestation_key_is_rsa_2048_or_larger_from_its_gate.py
            from ops.tpm_aik import aik_rsa_ok
            assert aik_rsa_ok(pub), "attestation key is not RSA-2048 or larger — let the app create its key again"
        # the opener is in the id from TPM_ENROL_OPENER_HEIGHT; apply derives it the same way (account_ops)
        eid = _te.enrol_id_for(CHAIN_ID, str(ek["identity"]), _te.aik_name_hex(pub), sender, block_height)
        # AN EXPIRED ATTEMPT MUST BE RETRYABLE, and making it so is not optional: the enrolment id is
        # DERIVED from (chain id, endorsement identity, attestation key name) with no nonce, so the
        # same chip with the same key template derives the same id forever. That is what makes a
        # proven enrolment stable and resumable, and it is also what made a FAILED one permanent —
        # refusing every duplicate meant a chip whose first attempt stalled could never open another,
        # because every future attempt derived the same id and hit the same dead record. Observed on
        # real hardware: an enrolment drew three challengers under an older rule, one answered, it
        # expired, and the chip could not try again under the corrected rule because no new draw could
        # ever happen. An expired, unproven record is therefore SUPERSEDED — apply overwrites it with
        # a fresh draw, and journals the old one so a rollback restores it exactly.
        _existing = kv_ops.tpm_enrol_get(eid)
        if _existing:
            assert _existing.get("state") != "proven", \
                "this chip has already proved this attestation key — use the existing enrolment"
            assert block_height >= int(_existing["h"]) + _te.enrol_window(_existing["h"]), \
                "this attestation key already has an enrolment in progress"
        # ONE OPEN ENROLMENT PER CHIP. An endorsement certificate is PUBLIC — anyone who has seen a
        # machine's certificate can copy it — so without this bound a single stolen certificate could
        # open unlimited enrolments by varying the attestation key, and tpm_enrol is in the
        # empty-account bypass. With it, an attacker's ceiling is the number of genuine vendor-signed
        # certificates they hold, once per expiry window. Copying a certificate still proves nothing:
        # the challengers seal to its public key and only the real chip can open them.
        _open = kv_ops.tpm_enrol_open_for_ek(str(ek["identity"]))
        if _open:
            _prev = kv_ops.tpm_enrol_get(str(_open))
            _live = bool(_prev and _prev.get("state") != "proven"
                         and block_height < int(_prev["h"]) + _te.enrol_window(_prev["h"]))
            # A BOND OPENS BESIDE A LIVE ENROLMENT (TPM_ENROL_BOND_HEIGHT, F1): a copied certificate's squat on the free
            # slot no longer holds the owner out. Only the LIVE wait is lifted — an expired record's retry spacing below
            # still holds its own opener back, bonded or not.
            assert not _live or _bonded, \
                "this chip already has an enrolment in progress — finish it or wait for it to expire" + (
                    f", or open yours beside it with the {P_TPM_ENROL_BOND_TEXT} enrolment bond"
                    if _P.tpm_enrol_bond_live(block_height) else "")
            _prev = None if _live else _prev
            # TPM_ENROL_V3_HEIGHT / TPM_RETRY_OWNER_HEIGHT (gen 28's gates, 1 from gen 29, inlined in G9): `>= 1` kept,
            # since mempool admission on a genesis tip judges at block_height 0, where neither rule held.
            if _prev and block_height >= 1:
                # RETRY PER OPENER: the cooldown is the OPENER's, so it holds back only the identity that failed;
                # anyone else waits for the record's expiry alone (one open enrolment per chip still holds).
                if str(_prev.get("owner")) != str(sender):
                    _ready = _te.expiry(_prev)
                else:
                    _ready = _te.retry_ready_at(
                        _prev, kv_ops.tpm_retry_get(_te.retry_key(_prev, block_height)), block_height)
                assert block_height >= _ready, \
                    f"this chip's last enrolment was not completed by its client — it can enrol again from block {_ready}"
        # A SHORT CHALLENGER SET IS A WEAKER PROOF, so it is not a proof. An attacker who can shrink the
        # bonded registry must not thereby cut the number of parties it takes to collude.
        # COMMIT, THEN DRAW (ops/tpm_enrol; audit 2026-09-27). The set does not exist yet — its dice are two epochs
        # away — so what is checked here is that the pool it WILL be drawn from, frozen at this block, can seat k
        # (exact sampling always does when it has k weighted members).
        # INVARIANT: never draw here from anything the client chose (eid hashes its public area) or from a beacon
        # it already knows (this epoch's) — that is the grind the delayed draw closes.
        from protocol import DEVICE_ATTEST_EK_CHALLENGERS_V2
        # TPM_POOL_V2_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `>= 1` kept, because admission on a genesis
        # tip judges at block_height 0 against the legacy pool. INVARIANT: apply builds the v2 record at every block.
        if block_height >= 1:
            # TPM POOL v2: the pool this enrolment will be drawn from is the snapshot apply stores (tpm_pool_v2,
            # the same function), and it must seat k = 5. INVARIANT: the same call here and in apply.
            assert _te.pool_can_seat(tpm_pool_v2(block_height), DEVICE_ATTEST_EK_CHALLENGERS_V2), \
                "not enough independent challengers are bonded and online to open an enrolment"
        else:
            assert _te.pool_can_seat(_tpm_pool(block_height), DEVICE_ATTEST_EK_CHALLENGERS), \
                "not enough independent challengers are bonded to open an enrolment"
    else:
        eid = data.get("id")
        assert isinstance(eid, str) and len(eid) == 32 and _is_hex_str(eid), "malformed enrolment id"
        rec = kv_ops.tpm_enrol_get(eid)
        assert rec, "no such enrolment"
        assert block_height < int(rec["h"]) + _te.enrol_window(rec["h"]), \
            "this enrolment has expired — open a new one"
        # Each branch below is a DRY RUN of the exact state transition apply will perform, on the record
        # as it stands at this block. The state machine raises AssertionError on every rule it enforces,
        # which is what validation wants, and apply re-runs it rather than trusting this.
        if recipient == "tpm_challenge":
            # a delayed draw's set is materialised by its first challenge; apply does the same (account_ops)
            # INVARIANT: validation and apply must both materialise, or they judge against different sets
            _te.apply_challenge(tpm_materialise_draw(rec, block_height), sender,
                                _hex_bytes(data.get("blob"), 1024, "credential blob"),
                                _hex_bytes(data.get("enc"), 1024, "wrapped seed"), block_height)
        elif recipient == "tpm_commit":
            _te.apply_commit(rec, sender, str(data.get("commit") or ""), block_height)
        else:
            # TPM_ENROL_V3_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `>= 1` kept for admission on a genesis
            # tip. INVARIANT: apply (account_ops.apply_tpm_enrol_tx) fails the record on a mismatch exactly as this does.
            _te.apply_reveal(rec, sender, _hex_bytes(data.get("secret"), 64, "secret"),
                             _hex_bytes(data.get("seed"), 64, "seed"), block_height,
                             fail_on_mismatch=int(block_height) >= 1)


def _validate_pool_delegation():
    # STAKING POOLS NEVER RAN FROM GENERATION 26 ON (protocol.py "THE SAVINGS LANE IS PLAIN STAKE"): the gen-25 branch
    # opened with `assert POOL_HEIGHT and block_height >= POOL_HEIGHT, "staking pools are not enabled yet"` and
    # POOL_HEIGHT was 0, so every pool / delegate / undelegate tx was refused here, first, with this message. The
    # rest of the branch and the apply path were deleted with the gate. INVARIANT: these three recipients stay in
    # RESERVED_RECIPIENTS and stay REFUSED — letting one fall through to the generic path would turn a refused tx
    # into an accepted one and fork every node still running the refusal.
    raise AssertionError("staking pools are not enabled yet")


def _validate_msgkey(transaction, block_height):
    # ON-CHAIN MESSAGING KEY: FEE-EXEMPT, zero-amount identity tx binding the sender's ML-KEM-768
    # encryption pubkey to their account so senders can DM by address with no off-chain prekey. It is
    # sender-scoped (writes only the sender's own kem_pub) and anti-spam-gated by the empty-account rule
    # (msgkey is NOT in the onboarding bypass, so the sender must already have an on-chain account).
    # THAT WAS NOT A BOUND (audit 2026-09-27): the empty-account check is mempool policy that consensus never runs,
    # an emptied account still "exists", and accounts were free to create (tpm_ready wrote one) — so msgkey was a
    # free ~10 KB message every block, forever, from any number of accounts. So only the FIRST bind is free (bounded
    # by the paid transfer that created the account); a rotation pays MIN_TX_FEE, re-binding the key already bound is
    # refused, and the tx carries no data. INVARIANT: never make a repeatable msgkey free.
    # `>= 1` below is gen 27's SPAM_HARDEN_HEIGHT at its gen-28 value (deleted), kept because this also runs at
    # mempool admission with the tip's height, 0 on a genesis tip, where the old fee-exempt rule held.
    assert transaction["amount"] == 0, "msgkey tx must have zero amount"
    kp = transaction.get("kem_pub")
    # ML-KEM-768 public key = 1184 bytes = 2368 lowercase-hex chars (fixed length). HYBRID from SIG_EVERYWHERE_HEIGHT
    # (issue #219, the structured-lattice hedge): the ML-KEM-768 key followed by a 32-byte X25519 key (2432 hex) — a
    # message is then readable only by breaking BOTH (static/messaging.js v3). Below the height the ML-KEM key alone.
    _lens = (2368, 2368 + 64) if _P.sig_everywhere(block_height) and block_height is not None else (2368,)
    assert isinstance(kp, str) and len(kp) in _lens and all(c in "0123456789abcdef" for c in kp), \
        "msgkey kem_pub must be a 2368-hex-char ML-KEM-768 public key" + (", or that followed by a 64-hex X25519 key" if len(_lens) > 1 else "")
    if block_height is not None and int(block_height) >= 1:
        assert not transaction.get("data"), "msgkey carries no data"
        _acc = get_account(transaction["sender"], create_on_error=False)
        assert _acc, "msgkey needs an account on chain"
        if _acc.get("kem_pub"):
            assert _acc["kem_pub"] != kp, "this messaging key is already bound to the account"
            # THE HYBRID UPGRADE IS FREE ONCE (issue #219): the account's own ML-KEM key with an X25519 key appended — every
            # wallet adds it at the gate, and a fee there would charge every user for an upgrade they never chose. Bounded:
            # a 2368-hex key can be extended exactly once (the result is 2432 hex and extends nothing), so the free tx is
            # once per account, as the first bind is. INVARIANT: never make a repeatable msgkey free.
            upgrade = (len(kp) == 2368 + 64 and len(_acc["kem_pub"]) == 2368 and kp.startswith(_acc["kem_pub"])
                       and _P.sig_everywhere(block_height))
            if upgrade:
                assert transaction["fee"] == 0, "the hybrid messaging-key upgrade is fee-exempt (fee must be 0)"
            else:
                assert transaction["fee"] >= MIN_TX_FEE, f"rotating a messaging key pays the minimum fee {MIN_TX_FEE}"
                assert _acc.get("balance", 0) >= transaction["fee"], "msgkey sender cannot afford the fee"
        else:
            assert transaction["fee"] == 0, "the first messaging key is fee-exempt (fee must be 0)"
    else:
        assert transaction["fee"] == 0, "msgkey tx is fee-exempt (fee must be 0)"


def _validate_auth(transaction, block_height):
    # ACCOUNT AUTHENTICATION (doc/key-rotation.md): install / rotate / cancel the sender's auth config.
    # validate_origin verified every signature entry; here the SIGNER SET decides the effect (full
    # reconfig policy -> immediate; signing policy alone -> pending; a reconfig-only key -> cancel).
    from ops import auth_ops
    _acc = get_account(transaction["sender"], create_on_error=False)
    _cfg = auth_ops.effective_config(transaction["sender"], _acc, block_height)
    auth_ops.validate_auth_tx(transaction, block_height, auth_ops.verify_entries(transaction, transaction["sender"], _cfg))


def _validate_alias(transaction, block_height):
    # ALIAS op (register / transfer / unregister; list / delist / buy from ALIAS_MARKET_HEIGHT): the op, name, ownership,
    # price and fee floor — at the block's own height, so history replays under the rules it was made under.
    from ops import alias_ops
    alias_ops.validate_alias_op(transaction, block_height)


def _validate_blob(transaction, block_height):
    # DATA-AVAILABILITY blob (execution-layer Phase 1): envelope-only checks. L1 orders + stores the
    # opaque payload and never decodes it. Zero amount, a non-empty payload within the size cap, and
    # a paid DA fee (>= MIN_TX_FEE, burned). The sender must afford the fee (enforced at reflect).
    assert transaction["amount"] == 0, "Blob tx must have zero amount"
    assert transaction["fee"] >= MIN_TX_FEE, f"Blob DA fee below minimum {MIN_TX_FEE}"
    payload = transaction.get("data")
    assert payload not in (None, "", {}, []), "Blob tx must carry a data payload"
    assert blob_payload_size(payload) <= BLOB_MAX_BYTES, f"Blob payload exceeds {BLOB_MAX_BYTES} bytes"
    # HALT-CLASS field typing (audit 2026-07): the exec node replays these payloads and uses some fields
    # as DICT KEYS or coerces them. A wrong TYPE there raises INSIDE the exec tail loop, which has no
    # per-tx guard, so the cursor never advances — one MIN_TX_FEE blob permanently wedges every exec node
    # (every game + every asset frozen; assets have no L1 exit). L1 orders the blob and never decodes it,
    # but it must still REFUSE a payload that would halt the layer downstream — the same discipline the
    # `settle` op below already applies to exec_cursor. Only dict payloads carry ops.
    if isinstance(payload, dict):
        _op = payload.get("op")
        assert _op is None or isinstance(_op, str), "Blob op must be a string"
        # F2 (2026-09-23): `method` is looked up in the contract's code dict; a list raised TypeError past the
        # exec layer's escrow. The exec layer refuses it before debiting and L1 refuses to order it at all.
        # `>= 1` is gen 25's EXEC_RULES_V2_HEIGHT from gen 26 (deleted): height 0 / None keep their old verdict.
        if "method" in payload and block_height is not None \
                and int(block_height) >= 1:
            assert isinstance(payload["method"], str), "Blob method must be a string"
        # ns/to_ns/from_ns index the per-namespace state map: a list/dict there is unhashable -> TypeError.
        assert valid_namespace(payload.get("ns", DEFAULT_NS)), "Blob ns must be a valid namespace id"
        for _k in ("to_ns", "from_ns"):
            if _k in payload:
                assert valid_namespace(payload[_k]), f"Blob {_k} must be a valid namespace id"
        if "value" in payload:                         # int()'d in the exec summary AND the ledger
            _v = payload["value"]
            assert isinstance(_v, int) and not isinstance(_v, bool) and _v >= 0, \
                "Blob value must be a non-negative int"
        if "asset" in payload:                         # a str/int id; anything else breaks ledger keys
            _a = payload["asset"]
            assert (isinstance(_a, int) and not isinstance(_a, bool)) or isinstance(_a, str), \
                "Blob asset must be an int or string id"
        if "proof_da" in payload:                      # a DA commitment; path chars reach DaStore._dir
            _pda = payload["proof_da"]
            assert isinstance(_pda, str) and _pda and "/" not in _pda and "\\" not in _pda \
                and _pda not in (".", ".."), "Blob proof_da must be a safe commitment string"


def _validate_settle(transaction, block_height, deep):
    # EXECUTION-LAYER SETTLEMENT (Phase 2): a BONDED validator attests an exec-layer checkpoint
    # {exec_cursor, state_root}. Fee-exempt validator duty; one attestation per (validator, cursor).
    from protocol import SETTLE_MAX_LAG
    assert transaction["amount"] == 0, "Settle tx must have zero amount"
    data = transaction.get("data") or {}
    cursor = data.get("exec_cursor")
    root = data.get("state_root")
    ns = data.get("ns", DEFAULT_NS)
    # FREE ONLY WHERE IT IS A DUTY (protocol.py "NO FREE REPEATABLE TRANSACTIONS", audit 2026-09-27). One 10-NADO bond
    # used to be able to land a
    # permanent settle row for every (namespace, cursor) pair — any namespace name, any past cursor — for free. The
    # duty is the default namespace near the tip (honest settles trailed their block by 12..380 blocks); another
    # namespace pays MIN_TX_FEE, and a cursor more than SETTLE_MAX_LAG behind is refused.
    # INVARIANT: never make a settle free that the settle loop does not need — and construct_settle_tx must charge
    # exactly this (it signed fee 0 for every namespace until 2026-09-28: tests/test_namespace_settle_pays.py).
    # `>= 1` is gen 27's SPAM_HARDEN_HEIGHT at its gen-28 value (deleted), kept because this also runs at mempool
    # admission with the tip's height, 0 on a genesis tip, where the old free-settle rule held.
    _spam = block_height is not None and int(block_height) >= 1
    if _spam and ns != DEFAULT_NS:
        assert transaction["fee"] >= MIN_TX_FEE, f"a settle outside the default namespace pays the minimum fee {MIN_TX_FEE}"
        _sa = get_account(transaction["sender"], create_on_error=False)
        assert _sa and _sa.get("balance", 0) >= transaction["fee"], "settle sender cannot afford the fee"
    else:
        assert transaction["fee"] == 0, "Settle tx is fee-exempt (fee must be 0)"
    if _spam and isinstance(cursor, int) and not isinstance(cursor, bool):     # (the type is refused just below)
        assert int(block_height) - cursor <= SETTLE_MAX_LAG, \
            f"Settle exec_cursor is more than {SETTLE_MAX_LAG} blocks behind this block"
    assert valid_namespace(ns), "Settle ns must be a valid namespace id ([a-z0-9._-], <=32)"
    assert ns != DEFAULT_NS or "ns" not in data, "default namespace must be omitted from settle data (canonical form)"
    # Upper bound is CONSENSUS-CRITICAL, not cosmetic: exec_cursor is packed be8 (struct '>Q') into the
    # LMDB settlement key at apply-time (kv_ops._settle_key), which raises struct.error for cursor >= 2**64
    # INSIDE incorporate_block — a path that must never raise, or one cheap tx halts production+verify on
    # every node (same class as the old min_block poison). The 2**64-1 ceiling also keeps a real cursor from
    # ever equaling the b'\xff'*8 end-of-namespace sentinel that settlement_max_cursor range-seeks past.
    # NOTE: exec_cursor is an EXEC-LAYER position, NOT the L1 block height (it is not bounded by
    # block_height — see the settlement tests). The upper bound below is purely the be8-pack safety bound.
    assert isinstance(cursor, int) and not isinstance(cursor, bool) and 0 <= cursor < (1 << 64) - 1, "Settle exec_cursor must be an int in [0, 2**64-1)"
    # OPTION R (doc/stwo-migration.md 9.3): a BLAKE2s exec root settles by the bonded quorum only. The Goldilocks settle
    # proof (`proof` / `proof_da`) proved an alghash2 root and its verifier was deleted in G9; generation 29 refused both
    # fields at every cursor from genesis, so this is the same rule with its gen-28 branch gone. INVARIANT: the Stwo
    # settlement (G8) arrives as its OWN field behind its own gate; never revive these two names, or a settle that every
    # gen-29 node refused would validate on a node that kept them.
    assert data.get("proof") is None and data.get("proof_da") is None, \
        "a BLAKE2s exec root settles by quorum attestation only (no Goldilocks settle proof)"
    # INVARIANT (protocol.SETTLE_FIELDS_HEIGHT): refused by KEY, not by value — `"proof": null` passed the line above, and
    # apply (account_ops) read the key's presence. Mempool admission (block_height None) applies it at once.
    from protocol import SETTLE_FIELDS_HEIGHT
    if block_height is None or int(block_height) >= SETTLE_FIELDS_HEIGHT:
        assert "proof" not in data and "proof_da" not in data, "a settle carries no retired proof field"
    # SETTLEMENT-ORACLE CAPTURE (critical). active_settler_shares anchors the quorum DENOMINATOR on
    # settlement_max_cursor(ns) and leaks out anyone who has not attested within SETTLE_ACTIVITY_CURSORS
    # of it. With the cursor unbounded, ONE fee-exempt settle at cursor ~2**64 pushes that activity floor
    # above every honest settler's real cursor, so they all leak from the denominator and the poster
    # becomes the SOLE quorum member — permanently, since no honest exec node will ever reach that
    # cursor to re-enter. latest_settled() then returns the attacker's fabricated root, and
    # bridge_withdraw / unshield / dividend_withdraw prove against it to drain BRIDGE_ESCROW,
    # SHIELD_ESCROW and DIVIDEND_POOL. Total cost: B_MIN bonded (10 NADO) and no fee. The per-namespace
    # escrow cap does not help — all bridge deposits and every unshield/dividend exit use DEFAULT_NS.
    # The exec cursor IS an L1 block height in practice (execnode sets state.cursor = h while applying
    # FINALIZED blocks), so it can never legitimately exceed the height of the block carrying the settle.
    # Bounding it here is deterministic (block_height is consensus input) and cannot reject an honest
    # settle, which is always well behind the tip.
    assert block_height is None or cursor <= int(block_height), (
        f"Settle exec_cursor {cursor} exceeds the current block height {block_height} — the exec layer "
        f"applies FINALIZED blocks and can never be ahead of L1 (settlement-oracle capture guard)")
    assert isinstance(root, str) and len(root) == 64 and all(c in "0123456789abcdef" for c in root), "Settle state_root must be 64-hex"
    acc = get_account(transaction["sender"], create_on_error=False)
    assert acc and acc.get("bonded", 0) >= B_MIN, "Settle sender is not a bonded validator"
    assert not kv_ops.settlement_exists(ns, cursor, transaction["sender"]), "Validator already settled this (ns, exec_cursor)"
    # THE STWO SETTLEMENT (G8, protocol.STWO_SETTLE_HEIGHT). Its own field, never `proof` / `proof_da` (refused above).
    # INVARIANT: account_ops marks the root proven only for a settle that reached apply carrying `stwo` from the gate, and
    # this is the only place that lets one through — keep the two keyed on the same field and the same constant.
    # BELOW THE GATE THE KEY IS IGNORED, NOT REFUSED (2026-10-28): settle `data` keys were never constrained, so a settle
    # carrying `stwo` validated before G8 existed. Refusing it on shipping would tighten validation at no agreed height —
    # old and new nodes would split over one such tx during the update wave (CLAUDE.md rule 3). Ignored, it validates and
    # applies exactly as before (bare: account_ops marks nothing proven below the gate). Mempool admission (no height) too.
    from protocol import STWO_SETTLE_HEIGHT as _SSH
    if "stwo" in data and block_height is not None and int(block_height) >= _SSH:
        _stwo_settle_check(data, ns, cursor, root, block_height, deep)


# ---- G8: THE STWO SETTLEMENT OF A SPAN (doc/stwo/g4-settlement-statement.md section 5) -------------------------------------
# The verdict memo. A pooled settle is re-validated on EVERY block-candidate build (the 2026-08-04 outage: one pooled proof
# made the core loop 91 s per pass), so the verdict is computed once per (bundle, chain context, rules). THE KEY BINDS THE
# BYTES, NEVER THE CLAIMS (memory: verdict-cache-must-bind-bytes; the claims-only key once cached ok=True for a corrupted
# proof): the DA commitment is a Merkle root over the exact shards, which different bytes cannot present. It also binds
# everything else the verdict is a function of: the span (the justified tip it extends and the cursor it reaches), the
# claimed root, the L1 block hash at the cursor (which fixes every block of the span and every chain input — reveals,
# accrual inputs and the boundary carry all come from blocks at or below the cursor), and the rules. Node-local outcomes
# (DA not here yet, a block body or hash not held, the native verifier missing, out of memory) are NEVER memoised: they
# say nothing about the proof.
_STWO_RULES = ("stwo-settle", 1)
_STWO_VERIFY_MEMO = {}
_STWO_VERIFY_MEMO_MAX = 64
_STWO_VERIFY_LOCKS = {}
_STWO_VERIFY_LOCKS_GUARD = __import__("threading").Lock()
_STWO_VERIFY_GATE = __import__("threading").BoundedSemaphore(1)    # one span replay at a time, process-wide (GIL-bound)


def _stwo_verify_lock(key):
    import threading
    with _STWO_VERIFY_LOCKS_GUARD:
        if len(_STWO_VERIFY_LOCKS) > 256:
            _STWO_VERIFY_LOCKS.clear()
        return _STWO_VERIFY_LOCKS.setdefault(key, threading.Lock())


def stwo_verify_key(commitment, sc, sroot, cursor, root, cursor_hash, gc_rows_below, gc_accts_below, fold=False):
    """The verdict memo key of a Stwo settle (see above): commitment, span, claimed root, chain context, rules.
    The two GC watermarks are chain context the cursor's hash does NOT fix, and both rise with the TIP, not with the span
    (zk audit 2026-11-02): ops/settle_chain.l1_weights_at refuses a span whose epoch weights must be rebuilt from recert
    rows the row sweep has since pruned (gc_rows_below), and the rebuild (dividend_ops.weights_at_epoch) reads recert rows
    of idle identities the account sweep deletes (gc_accts_below). Unbound, a verdict computed before a sweep answered
    after it: accept on the node that had cached it, refuse on one judging fresh, a split over one pooled settle.
    INVARIANT: every committed-state read the verdict makes that a later block can change belongs in this key.
    `fold` is a RULE (protocol.STWO_FOLD_HEIGHT): the same folded bundle is refused one block below the gate and
    accepted at it, so a verdict memoised under one must never answer under the other."""
    return ("stwo", str(commitment), int(sc), str(sroot), int(cursor), str(root), str(cursor_hash), int(gc_rows_below),
            int(gc_accts_below), _STWO_RULES, bool(fold))


def _stwo_verdict(commitment, sc, sroot, cursor, root, fold=False):
    """(ok, why) for the bundle behind `commitment` proving the span (sc, cursor] from `sroot` to `root`, judged on THIS
    node's L1 state. Raises ProofUnavailable for anything that is not a judgement (never memoised)."""
    from ops import settle_chain as SC
    from execnode import settle_b2
    from execnode.native_guard import NODE_LOCAL_ERRORS
    blob = _fetch_da_proof(commitment)
    if blob is None:
        raise ProofUnavailable(f"settle Stwo bundle {str(commitment)[:16]}… for cursor {cursor} is not available via DA "
                               f"yet — deferring this block rather than judging it")
    try:
        bundle = json.loads(blob.decode())
    except Exception as e:
        # the commitment binds these bytes: they are the prover's, so failing to parse them IS a verdict
        return False, f"the DA blob is not a settlement bundle ({type(e).__name__})"
    try:
        chain = SC.l1_chain(sc)
        blocks = SC.l1_span_blocks(sc, cursor)
        ok, why, post = settle_b2.verify_span(int(sc), str(sroot), blocks, chain, bundle, fold=fold)
    except SC.ChainUnavailable as e:
        raise ProofUnavailable(f"this node cannot judge the Stwo settle yet: {e}")
    except NODE_LOCAL_ERRORS as e:
        # a missing or stale native verifier, or this node's memory limit, is a fact about the machine, not the proof
        raise ProofUnavailable(f"this node cannot verify Stwo settle proofs yet: {type(e).__name__}: {e}")
    except SC.SpanRefused as e:
        return False, str(e)
    if not ok:
        return False, why
    if post != root:
        return False, f"the proven post root {str(post)[:16]}… is not the settle's state_root {root[:16]}…"
    return True, "ok"


def _stwo_settle_check(data, ns, cursor, root, block_height, deep):
    """A settle carrying `stwo` (G8): the DA commitment of an execnode/settle_b2 bundle proving that L1's own blocks
    (justified tip, cursor] take the justified root to `root`. On success apply marks the root proven
    (kv_ops.settlement_proof_put) and settlement_justified accepts it with no quorum.

    What is checked, and why each check exists (kept from the deleted Goldilocks branch, ba21488f^, where not specific
    to that proof):
      * the gate: below protocol.STWO_SETTLE_HEIGHT the field is refused, so the live chain moves nothing;
      * the commitment is a safe string: it reaches DaStore paths (the proof_da rule);
      * the default namespace only: the bundle replays THE exec node's transition, whose state is the default
        namespace's, and every exit L1 releases proves against the default namespace;
      * it EXTENDS the justified settled tip exactly: the replay starts from latest_settled's (cursor, root), never from
        a pre-state the prover names, and there must be one (the first settlement of a namespace is by quorum);
      * the span starts at or above protocol.EXEC_CARRY_ROOT_HEIGHT, where its pre root commits the dividend carry (L1
        has no carry of its own to replay a span with; settle_chain.carry_refusal);
      * the span is non-empty, at most SETTLE_PROOF_MAX_SPAN blocks (the replay is linear in it: an unbounded span is a
        free validation-cost amplifier), and wholly below the block judging it (its blocks are L1's own committed ones);
      * DEPTH-GATED (protocol.SETTLE_PROOF_DEPTH_GATED): a block buried more than FINALITY_DEPTH below the known tip is
        not judged on its proof, only on these structural checks — the nodes that saw it at the tip judged it, and the
        gate only relaxes (strict-rejects / relaxed-accepts diverge only on an invalid proof, which cannot reach depth);
      * the proof itself, verified by settle_b2.verify_span on L1's blocks (ops/settle_chain.l1_span_blocks) and L1's
        chain inputs (ops/settle_chain.l1_chain), and its proven post root must be `root`."""
    from protocol import STWO_SETTLE_HEIGHT, SETTLE_PROOF_MAX_SPAN, SETTLE_PROOF_DEPTH_GATED
    assert block_height is not None and int(block_height) >= STWO_SETTLE_HEIGHT, \
        "a settle carries no Stwo proof below STWO_SETTLE_HEIGHT"
    c = data.get("stwo")
    assert isinstance(c, str) and c and len(c) <= 128 and "/" not in c and "\\" not in c and c not in (".", ".."), \
        "Settle stwo must be a safe DA commitment string"
    assert ns == DEFAULT_NS, "a Stwo settlement proves the default namespace only"
    from ops.settlement_ops import latest_settled
    sc, sroot = latest_settled(ns)
    assert sroot is not None, "the first settlement in a namespace must be by bonded quorum, not by proof"
    assert int(sc) < cursor, "a Stwo settlement must extend the justified settled tip (its cursor is at or below it)"
    assert cursor - int(sc) <= SETTLE_PROOF_MAX_SPAN, \
        f"a Stwo settlement span is at most SETTLE_PROOF_MAX_SPAN={SETTLE_PROOF_MAX_SPAN} blocks"
    assert cursor < int(block_height), "a Stwo settlement's span must lie wholly below the block that carries it"
    # the span's start must commit the dividend carry (protocol.EXEC_CARRY_ROOT_HEIGHT): STRUCTURAL, a function of sc alone,
    # so it binds at every depth — a deep block is never accepted for a span no node could verify (ops/settle_chain THE CARRY)
    from ops.settle_chain import carry_refusal
    _why = carry_refusal(sc)
    assert _why is None, _why
    if deep and SETTLE_PROOF_DEPTH_GATED:
        return
    # #247: a folded VM proof is a rule of the block being judged, never of the node's tip (pure function of height)
    from protocol import STWO_FOLD_HEIGHT
    fold = int(block_height) >= STWO_FOLD_HEIGHT
    key = stwo_verify_key(c, sc, sroot, cursor, root, kv_ops.hash_by_number(cursor),
                          kv_ops.meta_get_int("gc_rows_below", 0), kv_ops.meta_get_int("gc_accts_below", 0), fold)
    hit = _STWO_VERIFY_MEMO.get(key)
    if hit is None:
        with _stwo_verify_lock(key):                        # single flight per bundle
            hit = _STWO_VERIFY_MEMO.get(key)
            if hit is None:
                with _STWO_VERIFY_GATE:
                    hit = _stwo_verdict(c, sc, sroot, cursor, root, fold)   # raises ProofUnavailable: not memoised
                if len(_STWO_VERIFY_MEMO) >= _STWO_VERIFY_MEMO_MAX:
                    _STWO_VERIFY_MEMO.clear()
                _STWO_VERIFY_MEMO[key] = hit
    assert hit[0], f"Settle Stwo proof invalid: {hit[1]}"


def _validate_bridge(transaction):
    # BRIDGE DEPOSIT (Phase 2): lock L1 coins into escrow; an exec node credits the sender exec-side.
    assert transaction["amount"] > 0, "Bridge deposit amount must be positive"
    assert transaction["fee"] >= MIN_TX_FEE, f"Bridge deposit fee below minimum {MIN_TX_FEE}"


def _validate_faucet(transaction):
    # FAUCET DONATION (doc/faucet.md): lock L1 coins into the faucet escrow; the exec layer credits
    # the faucet contract's balance. Same shape as a bridge deposit — anyone can fund it from any wallet.
    assert transaction["amount"] > 0, "Faucet donation amount must be positive"
    assert transaction["fee"] >= MIN_TX_FEE, f"Faucet donation fee below minimum {MIN_TX_FEE}"


def _validate_bridge_withdraw(transaction, block_height):
    # BRIDGE EXIT (Phase 2): prove the withdrawal {addr, amount, nonce} is a record of the bonded-quorum
    # SETTLED execution-layer root (the frozen sparse scheme, execnode/exec_root.py): L1 recomputes the
    # record's 256-bit position from the tx's public fields, folds ONE packed sparse path, composes with
    # the claimed kv half and compares to the settled root — then checks the nullifier + escrow, releases.
    assert transaction["amount"] == 0, "bridge_withdraw carries no L1 amount (amount is in data)"
    assert transaction["fee"] == 0, "bridge_withdraw is fee-exempt"
    data = transaction.get("data") or {}
    addr, amount, nonce, proof = data.get("addr"), data.get("amount"), data.get("nonce"), data.get("proof")
    ns = data.get("ns", DEFAULT_NS)
    assert valid_namespace(ns), "bridge_withdraw ns must be a valid namespace id"
    assert addr == transaction["sender"], "bridge_withdraw must be self-claimed (sender == addr)"
    assert isinstance(amount, int) and not isinstance(amount, bool) and amount > 0, "bad withdraw amount"
    exit_amount_check(amount, block_height)       # no amount + k*P aliasing (review 2026-09-24)
    assert isinstance(nonce, str) and isinstance(proof, dict), "bad withdraw nonce/proof"
    # WINDOWED like dividend_withdraw (same bug class): an exit proven against the newest root died
    # at the next settle; the (ns, addr, nonce) nullifier still guarantees at-most-once release.
    # LONE-SETTLER DRAIN (audit 2026-09-25 HIGH): the window is only as strong as settlement_justified, whose stake
    # floor (protocol.SETTLE_FLOOR_NUM/DEN of all bonded) is what stops one fresh 10-NADO bond settling a made-up root and
    # proving this exit against it. INVARIANT: read the settled roots through recent_settled_roots only.
    from ops.settlement_ops import recent_settled_roots
    _window = recent_settled_roots(ns, k=3)
    assert _window, "no settled execution-layer root yet for this namespace"
    assert any(exit_root_module(_c).verify_withdrawal(_root, addr, amount, nonce, proof) for _c, _root in _window), \
        "withdrawal is not proven against the settled execution-layer root window"
    assert not kv_ops.bridge_nullifier_exists(ns, addr, nonce), "this withdrawal was already claimed"
    escrow = get_account(BRIDGE_ESCROW, create_on_error=False)
    assert escrow and escrow.get("balance", 0) >= amount, "bridge escrow underfunded"
    # PER-NAMESPACE ESCROW CAP (SECURITY): a namespace can only ever release what was DEPOSITED targeting
    # it. This is the L1 conservation boundary that closes the lone-quorum drain — a lone bonded validator
    # can self-settle a fabricated root in a fresh namespace, but that namespace holds 0 escrow, so the
    # exit releases nothing. Even a captured namespace can only reclaim its own deposits. Independent of
    # the (attacker-influenced) settled root, so it holds regardless of quorum capture. It does NOT cover the
    # DEFAULT namespace, which holds every deposit (and which dividend_withdraw / unshield always read): there
    # the stake floor in settlement_justified (SETTLE_FLOOR_NUM/DEN, lone-settler drain) is the guard.
    assert kv_ops.bridge_escrow_ns(ns) >= amount, "namespace bridge escrow underfunded"


def _validate_xmsg(transaction, block_height):
    # CROSS-ROLLUP MESSAGE DELIVERY: verify the outbox message is committed in from_ns's SETTLED root,
    # then let the receiver rollup's exec node deliver it. L1 is the verifier (it holds the settled roots),
    # exactly like bridge_withdraw — so delivery is deterministic for every receiver node. Fee-exempt; one
    # delivery per (from_ns, seq) via the nullifier.
    assert transaction["amount"] == 0, "xmsg carries no L1 amount"
    # PAID (protocol.py "NO FREE REPEATABLE TRANSACTIONS", audit 2026-09-27): a lone bonded settler is quorum in a
    # namespace nobody else settles, so it could settle a made-up root there and deliver unlimited free xmsgs against
    # it, each a permanent nullifier row. No zero-balance claimant needs this path (unlike the exits), so it pays like
    # any message. `>= 1` is gen 27's SPAM_HARDEN_HEIGHT at its gen-28 value (deleted), kept because this also runs at
    # mempool admission with the tip's height, 0 on a genesis tip, where xmsg was still fee-exempt.
    if block_height is not None and int(block_height) >= 1:
        assert transaction["fee"] >= MIN_TX_FEE, f"xmsg pays the minimum fee {MIN_TX_FEE}"
        _xa = get_account(transaction["sender"], create_on_error=False)
        assert _xa and _xa.get("balance", 0) >= transaction["fee"], "xmsg sender cannot afford the fee"
    else:
        assert transaction["fee"] == 0, "xmsg is fee-exempt"
    data = transaction.get("data") or {}
    from_ns, to_ns = data.get("from_ns", DEFAULT_NS), data.get("to_ns")
    msg, proof = data.get("message"), data.get("proof")
    assert valid_namespace(from_ns) and valid_namespace(to_ns), "xmsg from_ns/to_ns must be valid namespaces"
    assert isinstance(msg, dict) and isinstance(proof, dict), "bad xmsg message/proof"
    seq = msg.get("seq")
    assert isinstance(seq, int) and not isinstance(seq, bool) and seq >= 0, "xmsg message seq must be a non-negative int"
    assert msg.get("to_ns") == to_ns, "xmsg message.to_ns must match the delivery to_ns"
    # WINDOWED like dividend/bridge claims (same bug class); the (from_ns, seq) nullifier still
    # guarantees at-most-once delivery.
    # LONE-SETTLER DRAIN (audit 2026-09-25 HIGH): the window is only as strong as settlement_justified, whose stake
    # floor (protocol.SETTLE_FLOOR_NUM/DEN of all bonded) is what stops one fresh 10-NADO bond settling a made-up root and
    # proving this exit against it. INVARIANT: read the settled roots through recent_settled_roots only.
    from ops.settlement_ops import recent_settled_roots
    _window = recent_settled_roots(from_ns, k=3)
    assert _window, "sending namespace has no settled root yet"
    assert any(exit_root_module(_c).verify_outbox_msg(_root, seq, msg.get("from"), msg.get("to_ns"), msg.get("data"), proof)
               for _c, _root in _window), \
        "message is not proven against from_ns's settled root window"
    assert not kv_ops.xmsg_nullifier_exists(from_ns, seq), "this cross-domain message was already delivered"


def _validate_dividend_withdraw(transaction, block_height):
    # DIVIDEND COLLECTION (doc/presence-dividend.md): prove {addr, amount, nonce} is in the bonded-quorum
    # SETTLED execution-layer root; L1 verifies that ONE Merkle proof, checks the nullifier + pool funding,
    # then releases `amount` from the DIVIDEND_POOL to the claimant. Fee-exempt, self-claimed.
    assert transaction["amount"] == 0, "dividend_withdraw carries no L1 amount (amount is in data)"
    assert transaction["fee"] == 0, "dividend_withdraw is fee-exempt"
    data = transaction.get("data") or {}
    addr, amount, nonce, proof = data.get("addr"), data.get("amount"), data.get("nonce"), data.get("proof")
    assert addr == transaction["sender"], "dividend_withdraw must be self-claimed (sender == addr)"
    assert isinstance(amount, int) and not isinstance(amount, bool) and amount > 0, "bad dividend amount"
    exit_amount_check(amount, block_height)       # no amount + k*P aliasing (review 2026-09-24)
    assert isinstance(nonce, str) and isinstance(proof, dict), "bad dividend nonce/proof"
    # WINDOWED settlement validity (2026-08-18): a claim proven against ONLY the newest settled
    # root died the moment the next settle landed — permanently unminable, rebuilt each epoch, a
    # growing pool graveyard some peers held and others refused (the dominant residual fork/slow-
    # block driver). Any of the last K justified roots now proves the claim; the (addr, nonce)
    # NULLIFIER below still guarantees at-most-once payout. Deterministic: the window is a pure
    # read of on-chain attestations (see settlement_ops.recent_settled_roots).
    # LONE-SETTLER DRAIN (audit 2026-09-25 HIGH): the window is only as strong as settlement_justified, whose stake
    # floor (protocol.SETTLE_FLOOR_NUM/DEN of all bonded) is what stops one fresh 10-NADO bond settling a made-up root and
    # proving this exit against it. INVARIANT: read the settled roots through recent_settled_roots only.
    from ops.settlement_ops import recent_settled_roots
    _window = recent_settled_roots(k=3)
    assert _window, "no settled execution-layer root yet"
    assert any(exit_root_module(_c).verify_dividend(_root, addr, amount, nonce, proof) for _c, _root in _window), \
        "dividend collection is not proven against the settled execution-layer root window"
    assert not kv_ops.dividend_nullifier_exists(addr, nonce), "this dividend was already collected"
    pool = get_account(DIVIDEND_POOL, create_on_error=False)
    assert pool and pool.get("balance", 0) >= amount, "dividend pool underfunded"


def _validate_treasury_vote(transaction):
    # TREASURY GOVERNANCE (doc/treasury.md §3.3): a BONDED validator votes to APPROVE a treasury_spend
    # proposal. Fee-exempt duty (like `settle`); one vote per (validator, pid). ELIGIBILITY = real bonded
    # stake (bonded >= B_MIN) — the open, capital-free lane never votes on money (that would reopen the
    # Sybil faucet). The vote carries the full spend so its id is verifiable + displayable; the id binds
    # the approval to EXACTLY that payout, so a passing vote can never be redirected.
    from hashing import treasury_proposal_id
    from protocol import TREASURY_PROPOSAL_MAX_TTL
    assert transaction["amount"] == 0, "treasury_vote must have zero amount"
    assert transaction["fee"] >= MIN_TX_FEE, f"treasury_vote fee below minimum {MIN_TX_FEE}"   # not free -> no spam faucet
    data = transaction.get("data") or {}
    spend, pid = data.get("spend") or {}, data.get("pid")
    sr, sa, memo, snonce, sexpiry = spend.get("recipient"), spend.get("amount"), spend.get("memo", ""), spend.get("nonce"), spend.get("expiry")
    # recipient: a normal address — or the reserved FAUCET escrow, the one treasury->reserved payout that
    # makes sense (governance tops up the prize bank; the exec layer mirrors it like a donation).
    from protocol import FAUCET_ESCROW
    assert isinstance(sr, str) and (sr == FAUCET_ESCROW or (is_address(sr)
        and sr not in RESERVED_RECIPIENTS)), "treasury spend recipient must be a normal address or 'faucet'"
    assert isinstance(sa, int) and not isinstance(sa, bool) and sa > 0, "treasury spend amount must be a positive int"
    assert isinstance(snonce, str) and 0 < len(snonce) <= 64, "treasury spend nonce must be 1..64 chars"
    assert isinstance(memo, str) and len(memo) <= 256, "treasury spend memo must be a string (<= 256 chars)"
    assert isinstance(sexpiry, int) and not isinstance(sexpiry, bool) and sexpiry > 0, "treasury spend needs a positive int expiry block"
    assert pid == treasury_proposal_id(sr, sa, memo, snonce, sexpiry), "pid does not match the spend content"
    acc = get_account(transaction["sender"], create_on_error=False)
    assert acc and acc.get("bonded", 0) >= B_MIN, "treasury_vote sender is not a bonded validator"
    assert acc.get("balance", 0) >= transaction["fee"], "treasury_vote sender cannot afford the fee"
    # the proposal's expiry must be in the future (you can't vote on an already-expired proposal) and no more
    # than TREASURY_PROPOSAL_MAX_TTL out — bounds stale execution + the size of the live proposal set.
    assert transaction["max_block"] <= sexpiry <= transaction["max_block"] + TREASURY_PROPOSAL_MAX_TTL, \
        "proposal expiry must be >= this block and <= this block + TREASURY_PROPOSAL_MAX_TTL"
    # CHANGE/WITHDRAW: re-voting is allowed and OVERWRITES the prior vote (revert-symmetric in reflect).
    # "yes" approves at the snapshot weight; "no" withdraws/opposes (counts as 0). Choice is outside the pid
    # (it's per-vote, not per-proposal), so it never affects which payout the id authorizes.
    choice = data.get("choice", "yes")
    assert choice in ("yes", "no"), "treasury_vote choice must be 'yes' or 'no'"


def _validate_treasury_execute(transaction):
    # TREASURY PAYOUT (doc/treasury.md §3.3): pay out a proposal the bonded quorum APPROVED. Anyone may
    # trigger it. Carries a FEE (so an execute-flood — each forces an O(accounts) registry scan — isn't free).
    # Gated on: the 2/3 bonded quorum, a per-proposal cap vs the CURRENT treasury balance, funding, and a
    # one-shot nullifier. CHEAP checks run FIRST; the registry-scanning quorum check runs LAST.
    from hashing import treasury_proposal_id
    from ops.settlement_ops import treasury_justified
    from ops.account_ops import get_bonded_registry
    from ops.mining_ops import epoch_of
    from protocol import TREASURY_ADDRESS, TREASURY_MAX_SPEND_BPS, BPS_DENOM
    assert transaction["amount"] == 0, "treasury_execute carries no L1 amount (amount is in data)"
    assert transaction["fee"] >= MIN_TX_FEE, f"treasury_execute fee below minimum {MIN_TX_FEE}"
    data = transaction.get("data") or {}
    spend, pid = data.get("spend") or {}, data.get("pid")
    sr, sa, memo, snonce, sexpiry = spend.get("recipient"), spend.get("amount"), spend.get("memo", ""), spend.get("nonce"), spend.get("expiry")
    # same recipient rule as treasury_vote: normal address, or the FAUCET escrow (prize-bank top-up).
    from protocol import FAUCET_ESCROW
    assert isinstance(sr, str) and (sr == FAUCET_ESCROW or (is_address(sr)
        and sr not in RESERVED_RECIPIENTS)), "treasury spend recipient must be a normal address or 'faucet'"
    assert isinstance(sa, int) and not isinstance(sa, bool) and sa > 0, "bad treasury spend amount"
    assert isinstance(snonce, str) and 0 < len(snonce) <= 64 and isinstance(memo, str) and len(memo) <= 256, "bad treasury spend nonce/memo"
    assert isinstance(sexpiry, int) and not isinstance(sexpiry, bool) and sexpiry > 0, "treasury spend needs a positive int expiry block"
    assert pid == treasury_proposal_id(sr, sa, memo, snonce, sexpiry), "pid does not match the spend content"
    assert not kv_ops.treasury_executed_exists(pid), "this proposal was already executed"
    assert transaction["max_block"] <= sexpiry, "this proposal has expired (past its bound expiry block)"
    sender_acc = get_account(transaction["sender"], create_on_error=False)
    assert sender_acc and sender_acc.get("balance", 0) >= transaction["fee"], "treasury_execute sender cannot afford the fee"
    assert kv_ops.treasury_voters(pid), "no votes recorded for this proposal"          # cheap gate BEFORE the O(N) scan
    treasury = get_account(TREASURY_ADDRESS, create_on_error=False)
    bal = treasury.get("balance", 0) if treasury else 0
    assert bal >= sa, "treasury underfunded for this payout"
    assert sa * BPS_DENOM <= bal * TREASURY_MAX_SPEND_BPS, "treasury spend exceeds the per-proposal cap (% of balance)"
    assert treasury_justified(pid, get_bonded_registry(), epoch_of(transaction["max_block"])), \
        "treasury proposal has not reached the bonded quorum"


def _validate_htlc_lock(transaction):
    # HTLC LOCK (cross-chain atomic swap): escrow `amount` under a SHA-256 hashlock + block-height timelock.
    data = transaction.get("data") or {}
    h = transaction["max_block"]                          # deterministic landing height (mempool == build)
    assert transaction["amount"] > 0, "HTLC lock amount must be positive"
    assert transaction["fee"] >= MIN_TX_FEE, f"HTLC lock fee below minimum {MIN_TX_FEE}"
    claimant, hashlock, expiry = data.get("claimant"), data.get("hashlock"), data.get("expiry")
    assert isinstance(claimant, str) and is_address(claimant), "bad HTLC claimant address"
    assert claimant != transaction["sender"], "HTLC claimant must differ from the sender"
    assert isinstance(hashlock, str) and len(hashlock) == 64 and _is_hex(hashlock), "HTLC hashlock must be 32-byte SHA-256 hex"
    assert isinstance(expiry, int) and not isinstance(expiry, bool), "HTLC expiry must be an int block height"
    assert h + HTLC_MIN_TIMELOCK <= expiry <= h + HTLC_MAX_TIMELOCK, "HTLC expiry outside the allowed timelock window"


def _validate_htlc_claim(transaction):
    # HTLC CLAIM: reveal the preimage before expiry. Fee-EXEMPT so a zero-balance claimant can still claim.
    import hashlib
    data = transaction.get("data") or {}
    h = transaction["max_block"]
    assert transaction["amount"] == 0, "htlc_claim carries no amount"
    assert transaction["fee"] == 0, "htlc_claim is fee-exempt"
    hid, preimage = data.get("htlc_id"), data.get("preimage")
    assert isinstance(hid, str) and hid, "bad HTLC id"
    assert _is_hex(preimage) and len(preimage) <= 128, "HTLC preimage must be hex (<= 64 bytes)"
    doc = kv_ops.htlc_get(hid)
    assert doc and doc.get("status") == "open", "no OPEN HTLC with that id"
    assert transaction["sender"] == doc["claimant"], "only the claimant may claim this HTLC"
    assert h < int(doc["expiry"]), "HTLC has expired — the claim window is closed"
    assert hashlib.sha256(bytes.fromhex(preimage)).hexdigest() == doc["hashlock"], "preimage does not match the hashlock"


def _validate_htlc_refund(transaction):
    # HTLC REFUND: the original sender reclaims an unclaimed lock after expiry. Fee-EXEMPT.
    data = transaction.get("data") or {}
    h = transaction["max_block"]
    assert transaction["amount"] == 0, "htlc_refund carries no amount"
    assert transaction["fee"] == 0, "htlc_refund is fee-exempt"
    hid = data.get("htlc_id")
    assert isinstance(hid, str) and hid, "bad HTLC id"
    doc = kv_ops.htlc_get(hid)
    assert doc and doc.get("status") == "open", "no OPEN HTLC with that id"
    assert transaction["sender"] == doc["sender"], "only the original sender may refund this HTLC"
    assert h >= int(doc["expiry"]), "HTLC has not expired yet — refund is not available"


def _validate_invite(transaction, block_height):
    validate_invite(transaction, block_height)


def _validate_shield(transaction, block_height):
    # SHIELD DEPOSIT into the shielded pool: lock coins in escrow; the exec node adds the note commitment(s).
    assert transaction["amount"] > 0, "shield amount must be positive"
    assert transaction["fee"] >= MIN_TX_FEE, f"shield fee below minimum {MIN_TX_FEE}"
    data = transaction.get("data") or {}
    if data.get("field"):                                        # Phase-2 field-native note (single commitment)
        field_shield_check(data, block_height)
    else:                                                        # transparent-phase note openings (the legacy pool)
        # A LEGACY SHIELD IS REFUSED AT EVERY HEIGHT, mempool admission (None / 0) included (G9 slice 5c). From
        # LEGACY_SHIELD_CLOSE_HEIGHT (10000 on gen 29) this was the refusal; below it a shield with `out_commitments` was
        # accepted, but the gen-29 chain carries NO legacy shield below the gate (measured: none in 0..12411), so
        # refusing it everywhere is the same verdict on every block the chain holds, and the pool it fed is deleted.
        # INVARIANT: refused here AND skipped by the exec layer (execnode/block_apply.py) — never accept one again.
        raise AssertionError(
            "the legacy shielded pool takes no new deposits (LEGACY_SHIELD_CLOSE_HEIGHT): shield into the Stwo pool")


def _validate_unshield(transaction, block_height):
    # UNSHIELD EXIT: prove {addr, amount, nonce} is in the bonded-quorum SETTLED exec root; release escrow.
    assert transaction["amount"] == 0, "unshield carries no L1 amount (amount is in data)"
    assert transaction["fee"] == 0, "unshield is fee-exempt"
    data = transaction.get("data") or {}
    addr, amount, nonce, proof = data.get("addr"), data.get("amount"), data.get("nonce"), data.get("proof")
    assert addr == transaction["sender"], "unshield must be self-claimed (sender == addr)"
    assert isinstance(amount, int) and not isinstance(amount, bool) and amount > 0, "bad unshield amount"
    exit_amount_check(amount, block_height)       # no amount + k*P aliasing (review 2026-09-24)
    assert isinstance(nonce, str) and isinstance(proof, dict), "bad unshield nonce/proof"
    # WINDOWED like the other settlement-proven claims (same bug class); the (addr, nonce)
    # nullifier still guarantees at-most-once release.
    # LONE-SETTLER DRAIN (audit 2026-09-25 HIGH): the window is only as strong as settlement_justified, whose stake
    # floor (protocol.SETTLE_FLOOR_NUM/DEN of all bonded) is what stops one fresh 10-NADO bond settling a made-up root and
    # proving this exit against it. INVARIANT: read the settled roots through recent_settled_roots only.
    from ops.settlement_ops import recent_settled_roots
    _window = recent_settled_roots(k=3)
    assert _window, "no settled execution-layer root yet"
    assert any(exit_root_module(_c).verify_unshield(_root, addr, amount, nonce, proof) for _c, _root in _window), \
        "unshield is not proven against the settled execution-layer root window"
    assert not kv_ops.shield_nullifier_exists(addr, nonce), "this unshield was already claimed"
    escrow = get_account(SHIELD_ESCROW, create_on_error=False)
    assert escrow and escrow.get("balance", 0) >= amount, "shield escrow underfunded"




def register_referrer(transaction: dict):
    """The referrer a register tx names (data {"referrer": address}), or None. Shape is validated separately."""
    d = transaction.get("data")
    return d.get("referrer") if isinstance(d, dict) else None


def validate_register_referrer(transaction: dict, block_height: int):
    """REFERRALS: from block 1 a register's `data` is "" or exactly {"referrer": <keyed address other than the
    sender>}. At height 0 `data` is left as it always was (nothing read it). Whether the link is WRITTEN is apply's call (first attested registration only);
    a renewal naming a referrer is accepted and simply writes nothing, so a wallet that retries is never stuck."""
    if int(block_height) < 1:                  # REFERRAL_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9)
        return
    d = transaction.get("data")
    if d in ("", None):
        return
    assert isinstance(d, dict) and set(d) == {"referrer"}, 'register data must be "" or {"referrer": <address>}'
    ref = d["referrer"]
    assert isinstance(ref, str) and is_address(ref), "register referrer must be a keyed address"
    assert ref != transaction["sender"], "an identity cannot name itself as its referrer"


def invite_id_of(key_hex: str) -> str:
    """An invite's id: a domain-tagged hash of its throwaway public key (the wallet computes the same)."""
    from protocol import CHAIN_ID
    return blake2b_hash(["invite-id-v1", CHAIN_ID, key_hex])


def invite_held(rec) -> int:
    """What INVITE_ESCROW holds for one invite record: a single-use one its amount while open; a reusable one (six
    fields, protocol.py "THE REFERRAL TREE") gift * remaining while open — a spent one holds nothing, a withdrawn one
    keeps `remaining` only as the count it returned. The reroll carry and genesis both balance the escrow with this."""
    if rec is None or rec[3] != "open":
        return 0
    return int(rec[1]) * int(rec[4]) if len(rec) == 6 else int(rec[1])


def invite_claim_message(invite_id: str, claimant: str) -> bytes:
    """What the link key signs: (chain, invite, CLAIMANT). Naming the claimant is the point — a copied claim cannot be
    re-pointed at another address, which a revealed hashlock secret could."""
    from protocol import CHAIN_ID
    return bytes.fromhex(blake2b_hash(["invite-claim-v1", CHAIN_ID, invite_id, claimant]))


def validate_invite(transaction: dict, block_height: int):
    """invite_lock (or its refill form) / invite_claim / invite_refund (protocol.py "FUNDED INVITE LINKS", "THE REFERRAL TREE").
    Raises AssertionError.

    AT HEIGHT 0 EVERY ONE IS REFUSED, and "invite" (the escrow) always is: these names became reserved with
    REFERRAL_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9), and a reserved name with no branch falls through to the ordinary-transfer path — which would ACCEPT a
    send to "invite" that an older node refuses as an unknown alias. INVARIANT: keep the refusal first.
    REFERRAL_TREE_HEIGHT (keyed on the tx's own max_block, its landing height): reusable invites, the refill
    (invite_lock {id, claims}) and the one-gift-an-identity rule; below it every verdict is exactly the old one, so history replays."""
    from protocol import (INVITE_MIN_TIMELOCK, INVITE_MAX_TIMELOCK, INVITE_KEY_HEX, INVITE_KEY_HEX_SLH, REFERRAL_TREE_HEIGHT,
                          INVITE_MAX_CLAIMS, slh_everywhere)
    from signatures import verify
    recipient = transaction["recipient"]
    assert recipient != "invite", "the invite escrow cannot be paid directly — use invite_lock"
    assert int(block_height) >= 1, "invites are not enabled yet"      # `>= 1` kept: admission on a genesis tip
    data = transaction.get("data") or {}
    assert isinstance(data, dict), "invite data must be an object"
    h = transaction["max_block"]                          # deterministic landing height (mempool == build)
    tree = int(h) >= REFERRAL_TREE_HEIGHT
    # SLH_EVERYWHERE_HEIGHT (operator 2026-12-09: "ML-DSA-44 by design - change it"): a link key may be SLH-DSA-128f
    # (INVITE_KEY_HEX_SLH hex), its claim verified under 128f; below the height ML-DSA-44 only, as before
    slh = slh_everywhere(h)
    key_ok = lambda k: _is_hex(k) and (len(k) == INVITE_KEY_HEX or (slh and len(k) == INVITE_KEY_HEX_SLH))   # noqa: E731
    key_what = "an ML-DSA-44" + (" or SLH-DSA-128f" if slh else "") + " public key (hex)"
    _int = lambda x: isinstance(x, int) and not isinstance(x, bool)   # noqa: E731
    if recipient == "invite_lock" and tree and "id" in data:
        # A REFILL (protocol.py "THE REFERRAL TREE": an invite_lock {id, claims}, never a new recipient name). Below the
        # gate this form falls to the single-use shape check and is refused there, exactly as before.
        assert set(data) == {"id", "claims"}, "a refill's data must be {id, claims}"
        assert transaction["fee"] >= MIN_TX_FEE, f"invite_lock fee below minimum {MIN_TX_FEE}"
        iid, add = data["id"], data["claims"]
        assert isinstance(iid, str) and len(iid) == 64 and _is_hex(iid), "bad invite id"
        assert _int(add) and 1 <= add <= INVITE_MAX_CLAIMS, f"refill 1..{INVITE_MAX_CLAIMS} claims"
        rec = kv_ops.invite_get(iid)
        assert rec is not None and len(rec) == 6, "only a reusable invite can be refilled"
        assert rec[3] in ("open", "spent"), "a withdrawn invite cannot be refilled"
        assert transaction["sender"] == rec[0], "only the invite's owner may refill it"
        assert int(rec[4]) + add <= INVITE_MAX_CLAIMS, f"an invite holds at most {INVITE_MAX_CLAIMS} claims"
        assert transaction["amount"] == int(rec[1]) * add, "a refill escrows the gift for each claim it adds"
        return
    if recipient == "invite_lock":
        assert transaction["fee"] >= MIN_TX_FEE, f"invite_lock fee below minimum {MIN_TX_FEE}"
        if tree and set(data) == {"key", "gift", "claims"}:
            # A REUSABLE INVITE: a gift for each of `claims` claimants, no expiry — the owner withdraws instead
            key, gift, claims = data["key"], data["gift"], data["claims"]
            assert key_ok(key), "invite key must be " + key_what
            assert _int(gift) and gift > 0, "an invite's gift must be a positive amount"
            assert _int(claims) and 1 <= claims <= INVITE_MAX_CLAIMS, f"an invite takes 1..{INVITE_MAX_CLAIMS} claims"
            assert transaction["amount"] == gift * claims, "a reusable invite escrows its gift for every claim"
            assert kv_ops.invite_get(invite_id_of(key)) is None, "an invite with this key already exists"
            return
        assert set(data) == {"key", "expiry"}, "invite_lock data must be {key, expiry}" + (" or {key, gift, claims}" if tree else "")
        assert transaction["amount"] > 0, "an invite must carry a positive amount"
        key, expiry = data["key"], data["expiry"]
        assert key_ok(key), "invite key must be " + key_what
        assert _int(expiry), "invite expiry must be an int block height"
        assert h + INVITE_MIN_TIMELOCK <= expiry <= h + INVITE_MAX_TIMELOCK, "invite expiry outside the allowed window"
        assert kv_ops.invite_get(invite_id_of(key)) is None, "an invite with this key already exists"
        return
    assert transaction["amount"] == 0, f"{recipient} carries no amount"
    assert transaction["fee"] == 0, f"{recipient} is fee-exempt"
    iid = data.get("id")
    assert isinstance(iid, str) and len(iid) == 64 and _is_hex(iid), "bad invite id"
    rec = kv_ops.invite_get(iid)
    assert rec is not None and rec[3] == "open", "no OPEN invite with that id"
    reusable = len(rec) == 6
    sender, expiry = rec[0], int(rec[2])
    if recipient == "invite_claim":
        assert set(data) == {"id", "key", "sig"}, "invite_claim data must be {id, key, sig}"
        if reusable:
            assert int(rec[4]) > 0, "this invite has no claims left"
        else:
            assert h < expiry, "this invite has expired"
        claimant = transaction["sender"]
        assert claimant != sender, "the referrer cannot claim their own invite"
        # ONE GIFT AN IDENTITY (REFERRAL_TREE_HEIGHT; operator 2026-11-30): a public sticker must not be drained by one
        # identity scanning every sticker it finds
        assert not tree or kv_ops.invite_claimed_get(claimant) is None, "this identity has already claimed an invite gift"
        # AN ATTESTED IDENTITY: a device statement landed for it (every statement stamps `devkey`) and it holds a
        # recert. The gift is for onboarding a person with a device, not for any address that holds the link.
        acc = get_account(claimant, create_on_error=False) or {}
        assert isinstance(acc.get("devkey"), str) and acc.get("devkey") and kv_ops.recert_latest(claimant) >= 0, \
            "only a registered device identity can claim an invite — register this wallet first"
        key, sig = data["key"], data["sig"]
        assert key_ok(key) and invite_id_of(key) == iid, "invite key does not match the invite"
        # the key's length names its scheme: INVITE_KEY_HEX_SLH is SLH-DSA-128f, the only hash-based set an invite takes
        alg = "slhdsa128f" if len(key) == INVITE_KEY_HEX_SLH else None
        assert _is_hex(sig) and verify(sig, key, invite_claim_message(iid, claimant), alg=alg), \
            "the invite link's signature does not name this claimant"
        return
    assert recipient == "invite_refund"
    assert set(data) == {"id"}, "invite_refund data must be {id}"
    assert transaction["sender"] == sender, "only the referrer may refund this invite"
    if reusable:
        assert int(rec[4]) > 0, "nothing is left to withdraw"     # withdrawn at any time: a sticker has no expiry
    else:
        assert h >= expiry, "this invite has not expired yet"


def sort_transaction_pool(transactions: list, key="txid") -> list:
    """dedup + sort a tx list by `key` (txid). Dedup is BY TXID, not by deep content — every pooled tx
    passed validate_txid (the txid is the content hash), so txid-equality IS content-equality EXCEPT for the witnesses
    the txid excludes (signature, public_key): those are pinned to one spelling by excluded_witness_check, and
    even then a signer's re-signature or a stripped already-published key is a second valid body for one txid (audit
    2026-09-25; tests/test_excluded_hex_fields_are_canonical.py "KNOWN OPEN") — first-seen wins here; the old
    sort_list_dict deep-froze the full posw payloads (~36 KiB/tx) on a per-second consensus path, which
    starved the event loop at mempool scale. Output is identical for validated inputs."""
    seen = set()
    unique = []
    for transaction in transactions:
        k = transaction[key]
        if k in seen:
            continue
        seen.add(k)
        unique.append(transaction)
    return sorted(unique, key=lambda transaction: transaction[key])


def get_transactions_of_account(account, min_block: int, limit: int = 1000):
    """history for an account, from the consolidated KV index.

    A UNION of the two DUPSORT secondary indexes (tx_by_sender, tx_by_recipient) — each ordered by
    block — replaces the old OR-over-an-unusable-index full scan, deduped and ordered by block, then
    txids are grouped by block so each block file is read at most once instead of once per tx."""
    fetched = kv_ops.tx_of_account(account, min_block, limit)  # [(block_number, txid)], block-ordered

    txids_by_block = {}
    block_order = []
    for block_number, txid in fetched:
        if block_number not in txids_by_block:
            txids_by_block[block_number] = set()
            block_order.append(block_number)
        txids_by_block[block_number].add(txid)

    all_txs = []
    for block_number in block_order:
        block = get_block_number(number=block_number)
        if not block:
            continue
        wanted = txids_by_block[block_number]
        for transaction in block["block_transactions"]:
            if transaction["txid"] in wanted:
                all_txs.append(transaction)

    # PAGING (2026-10-12): a full page (`limit` index entries) may stop inside a block, so the reply says where — the
    # wallet's deposit restore reads every page from `last_block` again, deduped by txid (interface.js
    # stwoOwnTransactions). Transactions carry no block number of their own, so without this a caller cannot page.
    out = {"transactions": all_txs}
    if fetched and len(fetched) >= limit:
        out["more"] = True
        out["last_block"] = int(block_order[-1])
    return out


def to_readable_amount(raw_amount: int) -> str:
    """integer raw units -> fixed 10-decimal display string (1 coin = 10^10 raw); display only,
    the ledger itself never leaves integers.

    INTEGER-EXACT (divmod, not float division): raw balances can exceed 2**53, at which point
    `raw / 1e10` rounds in float64 and the displayed balance silently loses its low digits. divmod
    on the Python int is exact for any width."""
    raw = int(raw_amount)
    sign = "-" if raw < 0 else ""
    whole, frac = divmod(abs(raw), 10000000000)
    return f"{sign}{whole}.{frac:010d}"


def _spend_costs(tx):
    """(spendable-balance cost, bonded-stake cost) of a tx for overspend checks.
    An `unbond` draws its `amount` from bonded stake (only the fee leaves balance); every
    other tx — including `bond` — consumes amount+fee from spendable balance."""
    if tx["recipient"] == "unbond":
        return tx["fee"], tx["amount"]
    return tx["amount"] + tx["fee"], 0


def validate_single_spending(transaction_pool: list, transaction):
    """Validate that `sender`'s TOTAL spend across their pooled txs plus this incoming one stays within
    balance/bonded. Called per admission from merge_transaction.

    Sums the sender's existing pooled txs then adds the incoming tx, instead of copying the whole pool
    (`transaction_pool + [transaction]`) every call — that copy was pure allocation churn on the submit
    hot path (a single-sender flood re-copied a growing list on every submit; measured as GC noise
    under load). Same accept/reject: costs are non-negative, so checking the final totals is equivalent
    to the old incremental asserts — an overspend in any prefix implies an overspend in the total."""
    sender = transaction["sender"]
    acc = get_account(sender)
    balance, bonded = acc["balance"], acc["bonded"]

    balance_spent = 0
    bonded_spent = 0
    for pool_tx in transaction_pool:
        if pool_tx["sender"] == sender:
            b_cost, bond_cost = _spend_costs(pool_tx)
            balance_spent += b_cost
            bonded_spent += bond_cost
    b_cost, bond_cost = _spend_costs(transaction)     # the incoming tx (was the appended last element)
    balance_spent += b_cost
    bonded_spent += bond_cost
    assert balance_spent <= balance, "Overspending balance"
    assert bonded_spent <= bonded, "Overspending bonded stake"
    return True


def _escrow_release(tx):
    """(escrow_account, amount, bridge_ns_or_None) that `tx` releases from a SHARED escrow, else None. Reads
    only committed state (deterministic). Used to bound CUMULATIVE per-block releases — every escrow exit is
    validated individually against the SAME parent escrow balance, so N valid exits summing above it all pass
    validation yet over-draw at apply (change_balance floor_zero then either MINTS the unbacked credit or
    RAISES inside incorporate_block = halt). The nullifiers stop double-claims of ONE record; this stops
    distinct records collectively draining one pool."""
    from protocol import BRIDGE_ESCROW, SHIELD_ESCROW, HTLC_ESCROW, DIVIDEND_POOL, DEFAULT_NS
    r, d = tx.get("recipient"), (tx.get("data") or {})
    if r == "bridge_withdraw":
        return (BRIDGE_ESCROW, int(d.get("amount", 0) or 0), d.get("ns", DEFAULT_NS))
    if r == "unshield":
        return (SHIELD_ESCROW, int(d.get("amount", 0) or 0), None)
    if r == "dividend_withdraw":
        return (DIVIDEND_POOL, int(d.get("amount", 0) or 0), None)
    if r in ("htlc_claim", "htlc_refund"):
        doc = kv_ops.htlc_get(d.get("htlc_id")) or {}
        return (HTLC_ESCROW, int(doc.get("amount", 0) or 0), None)
    if r in ("invite_claim", "invite_refund"):
        from protocol import INVITE_ESCROW
        rec = kv_ops.invite_get(d.get("id")) if isinstance(d.get("id"), str) else None
        if rec and len(rec) == 6:                      # a reusable invite: a claim takes one gift, a withdrawal what is left
            return (INVITE_ESCROW, int(rec[1]) * (1 if r == "invite_claim" else int(rec[4])), None)
        return (INVITE_ESCROW, int(rec[1]) if rec else 0, None)
    return None


class SpendingLedger:
    """Running per-sender and per-escrow spend totals for ONE candidate set or block.

    WHY THIS EXISTS. `validate_all_spending(prefix + [tx])` was called once per pool tx from
    _candidate_pool, and each call re-walked the whole prefix once per unique sender on top of an
    O(n^2) get_senders — so building a candidate was O(P^3). Measured on this box: 45 ms at P=100,
    660 ms at P=200, 20.6 s at P=800, plus ~P^2/2 get_account reads. That loop runs about once a
    second on the block thread holding the GIL, with no rate limit, and the 4 MiB pool cap puts a
    full mempool of ordinary ML-DSA txs (~7 KB each) right in the worst range — an unauthenticated
    party could stop this node producing blocks just by filling the mempool with distinct senders.
    It cost ~0 ms in practice only because the pool is usually empty.

    The accumulation is prefix-monotone, so the prefix never has to be re-examined: keep the running
    totals and add each tx once. add() checks BEFORE it commits, so a rejected tx contributes
    nothing — exactly as re-deriving from `prefix + [tx]` did.

    IDENTICAL ACCEPT/REJECT. Same costs, same per-sender and per-escrow prefix sums, compared against
    the same balances, in the same pool order — only the number of times each sum is recomputed
    changes. What does differ is WHICH assertion fires first when several would: the old form ran all
    sender checks and then all escrow checks, this interleaves them per tx. That is not observable at
    either call site. _candidate_pool feeds an already-valid prefix, so any new violation is caused by
    the tx being added and that tx is the one excluded either way; validate_transactions_in_block
    rejects the whole block on any raise. Nothing parses the message.

    Balances are read once per account and cached for the ledger's life. Both callers run outside a
    write txn against committed state that no one mutates mid-loop, which is the same assumption the
    per-call get_account already relied on."""

    __slots__ = ("_acct", "_spent", "_esc_drawn", "_esc_bal", "_ns_drawn")

    def __init__(self):
        self._acct = {}        # sender -> (balance, bonded)
        self._spent = {}       # sender -> [balance_spent, bonded_spent]
        self._esc_drawn = {}   # escrow account -> total drawn so far
        self._esc_bal = {}     # escrow account -> its balance (None if the account does not exist)
        self._ns_drawn = {}    # bridge namespace -> total drawn so far

    def add(self, transaction):
        """Fold one tx in. Raises (AssertionError) and mutates NOTHING if it would overspend."""
        sender = transaction["sender"]
        spent = self._spent.get(sender)
        if spent is None:
            acc = get_account(sender)
            self._acct[sender] = (acc["balance"], acc["bonded"])
            spent = self._spent[sender] = [0, 0]
        balance, bonded = self._acct[sender]
        b_cost, bond_cost = _spend_costs(transaction)
        new_balance_spent = spent[0] + b_cost
        new_bonded_spent = spent[1] + bond_cost
        assert new_balance_spent <= balance, "Overspending balance"
        assert new_bonded_spent <= bonded, "Overspending bonded stake"

        # CUMULATIVE ESCROW RELEASES: cap the total drawn from each shared escrow (bridge/shield/htlc/
        # dividend) this block at its parent balance, and per-namespace for the bridge — so multiple
        # distinct valid exits can't collectively over-draw one pool (mint or halt at apply).
        rel = _escrow_release(transaction)
        new_esc = new_ns = None
        if rel is not None:
            acct, amt, bns = rel
            if acct not in self._esc_bal:
                eacc = get_account(acct, create_on_error=False)
                self._esc_bal[acct] = eacc.get("balance", 0) if eacc else None
            esc_bal = self._esc_bal[acct]
            new_esc = (acct, self._esc_drawn.get(acct, 0) + amt)
            assert esc_bal is not None and new_esc[1] <= esc_bal, f"escrow {acct} over-drawn in one block"
            if bns is not None:
                new_ns = (bns, self._ns_drawn.get(bns, 0) + amt)
                assert new_ns[1] <= kv_ops.bridge_escrow_ns(bns), "namespace bridge escrow over-drawn in one block"

        # every check passed — commit
        spent[0], spent[1] = new_balance_spent, new_bonded_spent
        if new_esc is not None:
            self._esc_drawn[new_esc[0]] = new_esc[1]
        if new_ns is not None:
            self._ns_drawn[new_ns[0]] = new_ns[1]
        return True


def validate_all_spending(transaction_pool: list):
    """validate spending of all spenders in a transaction pool against their balance AND
    their bonded stake (unbond draws from bonded, not from spendable balance), plus the cumulative
    draw on each shared escrow. O(pool) — see SpendingLedger for why that matters."""
    ledger = SpendingLedger()
    for pool_tx in transaction_pool:
        ledger.add(pool_tx)
    return True


def validate_origin(transaction: dict, block_height=None):
    """signature is verified over the txid (which canonically commits the whole body,
    including chain_id); it is not itself part of the signed message."""

    # MULTISIG spend (ops/multisig_ops.py): the sender is a descriptor-derived account, "signature"
    # is a LIST of member signatures over the txid, and there is no top-level public_key. The whole
    # origin question (descriptor -> sender binding, M distinct valid member sigs) lives there.
    if transaction.get("multisig") is not None:
        from ops.multisig_ops import verify_multisig_origin
        return verify_multisig_origin(transaction, block_height)

    # ACCOUNT AUTHENTICATION AS STATE (ops/auth_ops.py, doc/key-rotation.md): a CONFIGURED account — or any
    # tx that signs with a LIST of entries — is judged by its effective config at `block_height`: every
    # entry must be a valid signature by one of the account's authenticators, and the signer set must
    # satisfy the SIGNING policy (an `auth` tx only needs a non-empty verified set here; which policy it
    # satisfies decides its effect in validate_transaction). A legacy account with a string signature
    # takes the unchanged path below, so today's transactions cost exactly what they cost.
    if _P.AUTH_ACTIVE:
        from ops import auth_ops
        _acc = get_account(transaction["sender"], create_on_error=False)
        if auth_ops.is_configured(_acc) or isinstance(transaction.get("signature"), list):
            _cfg = auth_ops.effective_config(transaction["sender"], _acc, block_height)
            _signers = auth_ops.verify_entries(transaction, transaction["sender"], _cfg)
            if transaction.get("recipient") != "auth" and not auth_ops.policy_satisfied(_cfg["sign"], _signers):
                # A RENEW-ONLY KEY (protocol.py) signs this account's renewal and nothing else. INVARIANT: every other
                # recipient still needs the signing policy here, and renew_scope keeps the renewal to the bound device.
                assert transaction.get("recipient") == "register" and auth_ops.renew_satisfied(_cfg, _signers), \
                    "signers do not satisfy the account's signing policy"
                renew_scope(transaction, _acc)
            # A TRANSFER HOLD (protocol.py "DELAYED, CANCELLABLE TRANSFERS"): below the reconfig policy, value leaves only as a
            # held plain transfer. INVARIANT: every path that moves an account's L1 value must be refused or held here — a
            # new value-moving recipient is automatically refused while it sits in RESERVED_RECIPIENTS.
            auth_ops.check_hold_limits(transaction, _cfg, _signers, block_height)
            return True
    else:
        assert not isinstance(transaction.get("signature"), list), "signature lists need account authentication (not active)"

    transaction = transaction.copy()
    signature = transaction["signature"]
    del transaction["signature"]

    # PUBKEY-ONCE (#19): the tx MAY omit public_key. If omitted, recover the sender's pubkey
    # established on-chain by an earlier tx (every address's pubkey is fixed, bound by proof_sender).
    # The very FIRST tx from an address MUST carry it (nothing to recover yet).
    public_key = transaction.get("public_key")
    if not public_key:
        account = get_account(transaction["sender"], create_on_error=False)
        public_key = account.get("public_key") if account else None
        assert public_key, "Missing public_key and no on-chain pubkey for sender (first tx must carry it)"

    # THE ADDRESS COMMITS TO THE SCHEME (protocol.py "USER-SELECTABLE SIGNATURE SCHEMES"): a key presented under any other
    # `alg` than the one its address was made with derives another address, so this one check binds address, scheme and
    # key — including a later key-less tx, whose `alg` must still be the account's (its stored key derives nothing else)
    alg = tx_alg(transaction)
    assert proof_sender(
        sender=transaction["sender"],
        public_key=public_key,
        alg=alg,
    ), "Invalid sender"
    # ADDRESS_KEY_BIND_HEIGHT (review 2026-09-25): the address binds only a CHOOSABLE prefix of the key, so a carried
    # key must also equal the one this account already published. Without it, anyone could spend from any address.
    from ops.address_ops import key_bound
    assert key_bound(transaction["sender"], public_key, block_height), \
        "public_key is not the key this account has on chain"

    assert verify(
        signed=signature,
        message=unhex(transaction["txid"]),
        public_key=public_key,
        alg=alg,
    ), "Invalid signature"

    return True


def validate_txid(transaction, logger):
    """CONSENSUS: recompute the canonical txid from the body (txid + signature stripped) and require
    an EXACT match. The signature covers only the txid, so this is what binds it to the full body —
    without it an attacker could keep a valid (txid, signature) pair and swap recipient/amount.
    Returns False (never raises) on mismatch or malformed input."""
    try:
        tx_copy = transaction.copy()
        txid_to_check = tx_copy["txid"]
        tx_copy.pop("txid")
        # the signature (string or entry list, each entry's key with it) is outside the txid, so its spelling is pinned
        # by excluded_witness_check, not here (audit 2026-09-25 "sig/pubkey hex re-encoding")
        tx_copy.pop("signature")
        txid_genuine = create_txid(tx_copy)
        if txid_genuine == txid_to_check:
            return True
        else:
            return False
    except Exception as e:
        logger.info(f'Failed to match transaction to its id: {e}')
        return False


def create_transaction(draft, private_key, fee, alg=None):
    """construct transaction, then add txid, then add signature as last. `alg`: the key's signature scheme (None =
    ML-DSA-44, the transaction exactly as before); another scheme is named in the tx and lifts a paying fee to its floor."""
    transaction_message = draft.copy()
    transaction_message.update(fee=fee)
    if alg and alg != _P.SIG_DEFAULT:
        transaction_message["alg"] = alg
        if fee:
            transaction_message["fee"] = max(int(fee), MIN_TX_FEE * _P.SIG_SCHEME_SIZES[alg][2])

    txid = create_txid(transaction_message)
    transaction_message.update(txid=txid)

    signature = sign(private_key=private_key, message=unhex(txid), alg=alg)
    transaction_message.update(signature=signature)

    # from ops.log_ops import get_logger
    # print(validate_txid(transaction=transaction_message, logger=get_logger()))
    # time.sleep(10000)

    return transaction_message


def draft_transaction(sender, recipient, amount, public_key, timestamp, data, max_block):
    """construct to be able to calculate base fee, signature and txid are not present here"""
    transaction_message = {
        "sender": sender,
        "recipient": recipient,
        "amount": amount,
        "timestamp": timestamp,
        "data": data,
        "nonce": create_nonce(),
        "public_key": public_key,
        "max_block": max_block,
        "chain_id": CHAIN_ID,
    }

    return transaction_message


def unindex_transactions(block, logger, block_height):
    """Revert a block's txs: undo the balance/state changes AND delete the exact primary + DUPSORT
    secondary index entries written on apply (the block||txid dup encoding makes each delete
    unambiguous). Runs inside the rollback write txn (kv_ops uses the active txn), so it is atomic
    with the rest of the rollback — no per-statement retry loop is needed or possible under LMDB.

    REVERSE-APPLICATION ORDER (consensus-critical): index_transactions APPLIES `sorted_transactions`
    (sort_transaction_pool == sort by txid), so a correct undo must reverse EXACTLY that order. Balances
    commute (addition), but the overwrite-then-restore-prior journals do NOT: apply_bond_since (and the
    hb/msgkey reverts) stash the prior value keyed by txid and restore it on revert, so for two
    non-commutative ops on one address in one block — e.g. two `bond`s from the same sender — reverting in
    any order but reverse-application restores the WRONG intermediate prior value (the earlier tx's revert
    runs last and wins, leaving bond_since at the middle value instead of the original). That is
    path-dependent state, which forks the snapshot root. We re-derive the applied order here (the stored
    body is already txid-sorted, so this is a no-op reorder in practice, but re-sorting makes the symmetry
    exact and robust to any body that was persisted unsorted) and walk it backwards."""
    for transaction in reversed(sort_transaction_pool(block["block_transactions"])):
        _seller = _alias_buy_seller(transaction)          # BEFORE the revert consumes the journal row it reads
        reflect_transaction(transaction=transaction,
                            revert=True,
                            logger=logger,
                            block_height=block_height)
        from ops import alias_ops
        _recip = _seller or alias_ops.resolve_alias(transaction["recipient"]) or transaction["recipient"]
        kv_ops.tx_index_del(txid=transaction["txid"],
                            block_number=block_height,
                            sender=transaction["sender"],
                            recipient=_recip)
        # PUBKEY-ONCE revert: clear the established pubkey ONLY when the apply-side journal proves THIS
        # tx is the one that set it (pubkey_revert, keyed by txid). The old inference — "carried a key
        # and tx_of_account shows no earlier tx" — is NOT a pure function of consensus state: on a
        # snapshot-bootstrapped or pruned node tx_of_account reads pruned history and returns empty for
        # a long-established sender, so reverting ANY later key-carrying tx deleted a pubkey that a
        # full-history node kept — divergent accounts roots from identical block sequences (observed
        # 2026-07-30 h15076: two accounts culled, node wedged 18h on the resulting state-root mismatch).
        # A missing journal row (legacy apply, or a tx that carried the key redundantly) now correctly
        # deletes nothing, because such an apply set nothing. (Re-applies reverted-at-reroll 942f41f1.)
        if transaction.get("public_key") and kv_ops.pubkey_revert_pop(transaction["txid"]):
            kv_ops.account_del_field(transaction["sender"], "public_key")
    # the exact inverse of index_transactions' first step: the transfers this height paid go back into escrow
    from ops.account_ops import release_holds
    release_holds(block_height, logger, revert=True)


def _alias_buy_seller(transaction):
    """The seller an alias BUY paid (its journaled listing), so the sale is filed in the SELLER's history as the coins
    are — or None for anything else. Read while the journal row exists: after the apply, before the revert."""
    if transaction.get("recipient") != "alias" or (transaction.get("data") or {}).get("op") != "buy":
        return None
    prior = kv_ops.alias_list_revert_get(transaction["txid"])
    return prior[0] if prior else None


def index_transactions(block, sorted_transactions, logger):
    """Apply every tx's balance/state effect AND write its index rows (primary + DUPSORT
    sender/recipient secondaries) inside the incorporate write txn, so ledger state and index commit
    ATOMICALLY with the block. Files each tx under the RESOLVED recipient (alias -> owner) and
    establishes the sender's pubkey on its first carrying tx (PUBKEY-ONCE #19). MUST stay exactly
    symmetric with unindex_transactions or a reorg leaves state and index diverged."""
    block_height = block["block_number"]
    # HELD TRANSFERS due at this height are paid FIRST, before the block's own txs (unindex_transactions reverts them LAST)
    from ops.account_ops import release_holds
    release_holds(block_height, logger)

    # Apply balance/state changes AND write the tx index (primary + DUPSORT secondaries) for every
    # tx. Runs inside the incorporate write txn (kv_ops uses the active txn), so the balances and the
    # index commit atomically with the rest of the block.
    for transaction in sorted_transactions:
        reflect_transaction(transaction=transaction,
                            logger=logger,
                            block_height=block_height)
        # Index under the RESOLVED recipient (an alias -> its owner address), matching where
        # reflect_transaction actually credited the coins — otherwise a send-to-alias is filed under the
        # alias STRING and never appears in the recipient's own transaction history.
        from ops import alias_ops
        _recip = _alias_buy_seller(transaction) or alias_ops.resolve_alias(transaction["recipient"]) or transaction["recipient"]
        kv_ops.tx_index_put(txid=transaction["txid"],
                            block_number=block_height,
                            sender=transaction["sender"],
                            recipient=_recip)
        # PUBKEY-ONCE (#19): record the sender's pubkey on its FIRST indexed tx (the one carrying it),
        # so later txs from this sender (e.g. every-epoch heartbeats) may omit the 1312-byte key.
        # Idempotent (skip if already stored); revert is handled symmetrically in unindex_transactions.
        # STORED VERBATIM, SO ITS SPELLING IS CONSENSUS: key_bound later compares this string exactly, and
        # without excluded_witness_check (all of betanet-8) a relayer could re-case a first tx's key (same txid, still valid) and lock the owner's
        # own lowercase-key transactions out (audit 2026-09-25). INVARIANT: never normalise here instead — rewriting
        # the stored spelling changes the accounts root of blocks already applied; excluded_witness_check refuses it
        # upstream.
        # AND ONLY AN AUTHENTICATED KEY MAY LAND HERE: with an entry-list signature nothing verifies the top-level key,
        # so storing it let a relayer install its own key as a never-sent account's authenticator (reproduced; refused
        # by excluded_witness_check from block 1). A new path that stores a key must store a VERIFIED one.
        pk = transaction.get("public_key")
        if pk:
            sender_acc = get_account(transaction["sender"], create_on_error=False)
            if sender_acc is not None and not sender_acc.get("public_key"):
                kv_ops.account_set_field(transaction["sender"], "public_key", pk)
                # JOURNAL the establishment (node-local, txid-keyed) so the revert deletes the field
                # exactly when THIS apply set it — never by inference from pruned history. See the
                # matching pop in unindex_transactions. (Re-applies reverted-at-reroll 942f41f1.)
                kv_ops.pubkey_revert_put(transaction["txid"])

"""THE FOUR-MESSAGE TPM ENROLMENT, AS CONSENSUS SEES IT (doc/tpm-attestation-without-a-ca.md).

A machine proves it holds a vendor-certified TPM without Microsoft and without anyone holding a key that
could mint identities. ops/tpm_aik.verify_enrolment does the arithmetic; this module does the part the
arithmetic cannot do — the ORDERING — because that is where the security actually lives.

WHY FOUR MESSAGES, AND WHY NONE OF THEM CAN BE MERGED:

  1. `tpm_enrol`     client      publishes the endorsement chain + the attestation key's public area.
                                 The challengers cannot act before this: MakeCredential seals to a
                                 SPECIFIC key's name, and the name is a digest of that public area.
  2. `tpm_challenge` challenger  publishes blob = MakeCredential(EKpub, aikName, S) and the wrapped seed.
                                 Only the chip can open it. One tx per drawn challenger.
  3. `tpm_commit`    client      publishes H(S_1 || ... || S_k), having run TPM2_ActivateCredential.
                                 MUST land strictly after every challenge: otherwise the client is
                                 committing to nothing and can pick its answer once the reveals arrive.
  4. `tpm_reveal`    challenger  publishes (S_i, R_i). Every node recomputes the blob from them and checks
                                 it equals the one published at step 2, then checks the commitment.
                                 MUST land strictly after the commit, or the client reads S off the chain
                                 and never touches a TPM.

Collapse any adjacent pair and the proof evaporates. That is why this is on-chain at all rather than a
handshake against a relay: block height is the only ordering every node agrees on.

WHO CHALLENGES. Not whoever the client asks — a client that picks its own challengers picks parties that
will leak S to it. The set is DRAWN from the challenger pool by an epoch beacon (below: COMMIT, THEN DRAW),
and the client must recover EVERY drawn challenger's secret. Forging then requires all DEVICE_ATTEST_EK_CHALLENGERS of them to collude, which is a
property consensus can observe, rather than a key someone promises to guard.

COMMIT, THEN DRAW (audit 2026-09-27; betanet-8 from block 28500, betanet-9 from block 1). The draw used to be
made AT the enrol, keyed on the enrolment id, and that was the hole: the id hashes the attestation key's public
area, which the CLIENT writes, and the beacon of the enrol's own epoch is public before the enrol is built. So a
client could compute the draw offline and grind public areas until every seat fell on a pool member it controls
— and with every seat colluding the challengers hand it the secrets and no chip is involved at all. An
enrolment opened at h (epoch E) is therefore drawn from:

    key      the ENDORSEMENT identity             one per chip, fixed by manufacture — nothing the client writes
    weights  the challenger pool as of block h    frozen before the dice exist, so nobody can join it to aim
    dice     epoch_beacon(E + DELAY)              anchored on block (E+1)*EPOCH_LENGTH > h: unknown at commit

and the record is written with NO challengers; the first tpm_challenge from the draw epoch on materialises the
set into it (transaction_ops.tpm_materialise_draw). Retrying still works exactly as before: an expired record is
superseded at a later height, whose own draw epoch has different dice and whose pool is re-read.

WHAT AN ENROLMENT CONFERS. Nothing by itself. It records that a specific attestation key lives in a
specific vendor-certified chip. A `register` still has to produce a fresh TPM2_Certify over that block's
own challenge under that key, and the identity binds to the ENDORSEMENT key — so enrolling ten attestation
keys in one chip yields one identity, not ten.
"""

from hashing import blake2b_hash
from ops.tpm_aik import aik_name, credential_commitment, make_credential, validate_aik_pub_area

STATE_OPEN = "open"          # published, waiting for its challengers
STATE_COMMITTED = "commit"   # the client answered; waiting for the reveals
STATE_PROVEN = "proven"      # every secret reproduced its blob and the commitment holds
STATE_FAILED = "failed"      # every secret reproduced its blob but the commitment did not match (TPM ENROLMENT v3)


def enrol_id(chain_id: str, ek_identity: str, aik_name_hex: str) -> str:
    """The enrolment's key. Derived from its own public content, so it is the same on every node, cannot
    be chosen by the client, and re-publishing the identical (chip, key) pair collides instead of opening
    a second enrolment. chain_id is in the digest for the same reason every other proof carries it: an
    enrolment from another generation of this chain must not replay onto this one."""
    return blake2b_hash([str(chain_id), str(ek_identity), str(aik_name_hex)])[:32]


def enrol_id_for(chain_id: str, ek_identity: str, aik_name_hex: str, opener: str, height) -> str:
    """The id of an enrolment `opener` opens at `height`: from TPM_ENROL_OPENER_HEIGHT it also binds the opener, so a
    copy of a pending tpm_enrol is the copier's own enrolment and never holds the owner's id (protocol.py "A COPIED
    ENROLMENT IS ITS COPIER'S OWN"); below it, enrol_id exactly. Only the OPENING derives an id — every later message
    names the record's id — so validation, apply, the relay's /tpm_enrol_id and the node's self-enrolment call this
    one function. INVARIANT: never derive an opening id with enrol_id directly."""
    from protocol import tpm_enrol_opener_live
    if not tpm_enrol_opener_live(height):
        return enrol_id(chain_id, ek_identity, aik_name_hex)
    return blake2b_hash([str(chain_id), str(ek_identity), str(aik_name_hex), "opener", str(opener)])[:32]


def draw_epoch(created_height: int) -> int:
    """The epoch whose beacon draws a delayed enrolment's challengers. INVARIANT: its anchor block
    ((draw_epoch - 1) * EPOCH_LENGTH) must lie STRICTLY AFTER created_height, or the client knows the dice when it
    commits and the grind is back; TPM_DRAW_DELAY_EPOCHS >= 2 is what guarantees it for every height in the epoch."""
    from protocol import EPOCH_LENGTH, TPM_DRAW_DELAY_EPOCHS
    return int(created_height) // EPOCH_LENGTH + TPM_DRAW_DELAY_EPOCHS


def draw_opens(created_height: int) -> int:
    """The first block at which a delayed enrolment's challengers exist (the first block of its draw epoch).
    By then the beacon's anchor is EPOCH_LENGTH blocks deep and its RANDAO reveal window has closed, so the value
    every node reads is final."""
    from protocol import EPOCH_LENGTH
    return draw_epoch(created_height) * EPOCH_LENGTH


def draw_key(ek_identity: str) -> str:
    """What a delayed draw is keyed on: the endorsement identity and NOTHING the client writes.
    INVARIANT: never mix the enrolment id, the attestation key's public area or name, the owner or any tx field in
    here — each is a free choice of the client, and a free choice in the key is a grind (the 2026-09-27 finding).
    Two attestation keys of one chip therefore draw the same set in the same draw epoch, which is the point."""
    return "ek:" + str(ek_identity)


def challenger_set_exact(key: str, weights: dict, beacon: str, k: int) -> list:
    """The delayed draw: `k` distinct challengers by weighted sampling WITHOUT replacement — each pick removes its
    band and the next draw runs over what is left, so a pool with >= k positively weighted members ALWAYS seats k.
    (The enrol-time draw it replaced redrew on duplicates under an attempt cap and could come up short; that was
    tolerable only while a short set could be refused at the enrol.) Here the enrol is checked against the pool up
    front, and the set only exists two epochs later, so a short set could not be refused any more — it would silently
    waste the whole window.
    Without replacement because the whole point is INDEPENDENT parties: seating one validator twice would let it hold
    two of the k secrets and cut the collusion it takes to forge. Weighted because an unweighted draw is a Sybil target.
    Deterministic: sorted addresses, integer weights, the draw hashed from (beacon, key, round)."""
    pool = []
    for address in sorted(weights):
        raw = weights[address]
        # A SHAPE ERROR MUST BE A REJECTION, NOT A TypeError. validate_transaction's contract is to raise AssertionError
        # on the first violation, and it runs in block verification as well as the mempool — an unexpected exception
        # type there is the difference between a cleanly rejected block and nodes disagreeing on block validity (the
        # enrol-time draw once took registry dicts as weights and died with "'int' object is not subscriptable").
        assert isinstance(raw, int) and not isinstance(raw, bool), \
            f"challenger weight for {address} must be an integer, got {type(raw).__name__}"
        if raw > 0:
            pool.append((address, int(raw)))
    picked = []
    for i in range(int(k)):
        total = sum(w for _a, w in pool)
        if total == 0:
            break
        draw = int(blake2b_hash([str(beacon), f"tpmdraw:{key}:{i}"]), 16) % total
        acc = 0
        for j, (address, w) in enumerate(pool):
            acc += w
            if draw < acc:
                picked.append(address)
                del pool[j]
                break
    return picked


def pool_can_seat(weights: dict, k: int) -> bool:
    """Whether challenger_set_exact over `weights` will seat k — the enrol-time check for a delayed draw."""
    return sum(1 for w in weights.values() if isinstance(w, int) and not isinstance(w, bool) and w > 0) >= int(k)


def new_record(ek_identity: str, ek_spki: bytes, aik_name_hex: str, aik_pub: bytes, owner: str,
               height: int, challengers: list, pool=None, k=None, missed=None, mfr=None) -> dict:
    """The endorsement PUBLIC KEY is stored, not just its digest: every node has to re-derive the credential
    blob from the revealed (secret, seed) at step 4, and MakeCredential needs the key itself. Keeping it in
    the record also means the reveal check never re-parses a certificate — the kernel read it once, when the
    vendor signature was verified, and consensus reads the same bytes forever after.

    A v2 RECORD (protocol.py "TPM CHALLENGER POOL v2"; every record apply writes) also carries its frozen pool, its k
    and the misses it inherited (`pool` / `k` / `missed`, all given together). Without them the record is the legacy
    13-field one, byte for byte — INVARIANT: a legacy record never carries "k" (kv_ops packs it in the short form by
    that test).

    `mfr`: the chip's manufacturer as its vendor certificate names it, given from protocol.DEVICE_GROUP_CAP_HEIGHT and
    absent (not empty) before it, so an earlier record keeps its bytes."""
    rec = {"state": STATE_OPEN, "ek": str(ek_identity), "ekpub": ek_spki.hex(),
           "name": str(aik_name_hex),
           "pub": aik_pub.hex(), "owner": str(owner), "h": int(height),
           "challengers": sorted(str(a) for a in challengers),
           "blobs": [], "commit": "", "hc": -1, "reveals": [], "hp": -1}
    if k is not None:
        # sorted pairs, never a dict: msgpack/JSON keep insertion order, and a dict built in another order on another
        # node is other bytes for the same state (a root split). Lists, not tuples, so the record compares equal to
        # its own decoded row (the rollback check is record == record).
        rec["pool"] = [[str(a), int(w)] for a, w in sorted((str(a), int(w)) for a, w in (pool or []))]
        rec["k"] = int(k)
        rec["missed"] = [[int(e), str(a)] for e, a in sorted({(int(e), str(a)) for e, a in (missed or [])})]
        if mfr is not None:
            rec["mfr"] = str(mfr)
    return rec


def is_v2(rec: dict) -> bool:
    """Whether `rec` is drawn from its own stored pool (TPM challenger pool v2). The record says so itself — a v2
    record carries "k" — so no caller has to know the height of the gate it was opened under."""
    return isinstance(rec, dict) and "k" in rec


def record_k(rec: dict) -> int:
    """How many challengers `rec` needs: its own k for a v2 record, DEVICE_ATTEST_EK_CHALLENGERS for a legacy one."""
    from protocol import DEVICE_ATTEST_EK_CHALLENGERS
    return int(rec["k"]) if is_v2(rec) else DEVICE_ATTEST_EK_CHALLENGERS


def pool_weights(rec: dict) -> dict:
    """A v2 record's frozen pool as challenger_set_exact's {address: weight}."""
    return {str(p[0]): int(p[1]) for p in (rec.get("pool") or [])}


def expiry(rec: dict) -> int:
    """The first block at which `rec` is expired (no message may land at or after it)."""
    return int(rec["h"]) + enrol_window(int(rec["h"]))


def faults(rec: dict, drawn) -> list:
    """The challengers at fault for a v2 record that EXPIRED unproven, given its drawn set (stored, or recomputed from
    its own snapshot when no challenge ever materialised it). Sorted addresses.

      open at expiry     every drawn challenger that published no challenge (it was the one holding the record up);
      commit at expiry   every challenger with a challenge on chain but no reveal (the client did its part) —
                         provided the commit left them TPM_REVEAL_GRACE blocks to reveal in;
      proven / legacy    nobody.
    A record whose challengers ALL challenged and whose client never committed is open with no missing blob: nobody.
    A pool that could never seat k (validation and apply read state at different points of the block) faults nobody:
    a set that could not be drawn was never anyone's duty.
    INVARIANT: only a party who could have acted and did not is at fault — never the client's abandonment."""
    if not is_v2(rec) or rec.get("state") in (STATE_PROVEN, STATE_FAILED):
        return []
    if rec.get("state") == STATE_COMMITTED:
        # A COMMIT THAT LEFT NO TIME TO REVEAL FAULTS NOBODY. The commit is the CLIENT's message and lands whenever the
        # client sends it; a reveal must land strictly after it and before expiry. Without this a client holding a
        # copied certificate could collect five honest challenges, commit in the record's last block, and have five
        # honest validators excluded for a day — for free, once per chip per window, until the pool was its own.
        # INVARIANT: a challenger is at fault only for a window it actually had (protocol.TPM_REVEAL_GRACE).
        from protocol import TPM_REVEAL_GRACE
        if expiry(rec) - int(rec.get("hc", -1)) <= TPM_REVEAL_GRACE:
            return []
        revealed = set(_pairs(rec, "reveals"))
        return sorted(a for a in _pairs(rec, "blobs") if a not in revealed)
    if rec.get("state") != STATE_OPEN or not drawn or len(drawn) != record_k(rec):
        return []
    answered = set(_pairs(rec, "blobs"))
    return sorted(str(a) for a in drawn if a not in answered)


def _pairs(rec: dict, field: str) -> dict:
    """The sorted-pair lists are stored, not dicts: msgpack preserves insertion order and a dict built in
    a different order on two nodes is two different bytes for the same state — a root split."""
    return {p[0]: p[1:] for p in rec.get(field) or []}


def apply_challenge(rec: dict, challenger: str, blob: bytes, enc_secret: bytes, height: int) -> dict:
    """Step 2. Refuses anyone not drawn, a second challenge from the same challenger, and any challenge
    that does not land strictly after the enrolment (the challenger must have SEEN the key's name to seal
    to it; same-block is not "after" — transactions inside a block have no ordering consensus relies on)."""
    assert rec.get("state") == STATE_OPEN, "enrolment is no longer accepting challenges"
    assert challenger in rec["challengers"], "not a drawn challenger for this enrolment"
    assert int(height) > int(rec["h"]), "a challenge must land in a later block than the enrolment"
    have = _pairs(rec, "blobs")
    assert challenger not in have, "this challenger already challenged this enrolment"
    assert 0 < len(blob) <= 1024 and 0 < len(enc_secret) <= 1024, "credential sizes out of bounds"
    rec = dict(rec)
    rec["blobs"] = sorted(rec["blobs"] + [[challenger, blob.hex(), enc_secret.hex(), int(height)]])
    return rec


def apply_commit(rec: dict, sender: str, commitment: str, height: int) -> dict:
    """Step 3. The client answers. EVERY drawn challenger must already have challenged, and this must land
    strictly after the last of them — a commit that races a challenge is a commit to a secret the client
    has not been asked for yet, which is worth nothing."""
    assert rec.get("state") == STATE_OPEN, "enrolment is not awaiting a commitment"
    assert sender == rec["owner"], "only the identity that opened an enrolment may answer it"
    # A DELAYED DRAW STARTS WITH NO CHALLENGERS (COMMIT, THEN DRAW), and an empty set equals an empty set of blobs:
    # without this a commitment to nothing would pass the check below and then die on max() of nothing — a
    # ValueError, not a rejection. INVARIANT: a commitment needs a drawn, non-empty set; the enrol-time draw of
    # betanet-8 wrote its records with k challengers, so this moved no verdict for them.
    assert rec.get("challengers"), "the challengers for this enrolment have not been drawn yet"
    blobs = _pairs(rec, "blobs")
    assert set(blobs) == set(rec["challengers"]), "not every drawn challenger has issued its challenge"
    assert int(height) > max(int(v[2]) for v in blobs.values()), \
        "the commitment must land in a later block than every challenge"
    assert isinstance(commitment, str) and len(commitment) == 64 and _is_hex(commitment), "malformed commitment"
    rec = dict(rec)
    rec["state"], rec["commit"], rec["hc"] = STATE_COMMITTED, commitment.lower(), int(height)
    return rec


def apply_reveal(rec: dict, challenger: str, secret: bytes, seed: bytes, height: int, fail_on_mismatch=False) -> dict:
    """Step 4. A challenger opens its own challenge and every node re-derives the blob from (S, R). This is
    where the challenger is held to what it published: it cannot reveal a different secret than the one it
    sealed, because MakeCredential is deterministic in (seed, name, secret) and the blob is already on
    chain. When the last one lands, the commitment is checked and the enrolment is proven."""
    assert rec.get("state") == STATE_COMMITTED, "enrolment is not awaiting reveals"
    assert int(height) > int(rec["hc"]), \
        "a reveal must land in a later block than the commitment — otherwise the client reads the secret"
    blobs = _pairs(rec, "blobs")
    assert challenger in blobs, "this challenger has nothing to reveal for this enrolment"
    assert challenger not in _pairs(rec, "reveals"), "this challenger already revealed"
    published = bytes.fromhex(blobs[challenger][0])
    name = bytes.fromhex(rec["name"])
    derived, _ = make_credential(bytes.fromhex(rec["ekpub"]), name, secret, seed=seed)
    assert derived == published, "the revealed secret and seed do not reproduce the published challenge"
    rec = dict(rec)
    rec["reveals"] = sorted(rec["reveals"] + [[challenger, secret.hex(), seed.hex(), int(height)]])
    if len(rec["reveals"]) == len(rec["challengers"]):
        # THE COMMITMENT IS OVER ALL THE SECRETS AT ONCE, in challenger order. One commitment per secret
        # would let the client answer the challengers it managed to open and abandon the rest, which is
        # exactly the k-of-k requirement dissolving into 1-of-k.
        joined = b"".join(bytes.fromhex(r[1]) for r in rec["reveals"])
        if credential_commitment(joined) != rec["commit"] and fail_on_mismatch:
            # TPM ENROLMENT v3: the last reveal is accepted like every other one and the RECORD fails — the
            # commitment is the client's message, so the mismatch is the client's, never the last challenger's.
            # INVARIANT: validation and apply take this same branch, so a reveal never passes one and raises in the other.
            rec["state"], rec["hp"] = STATE_FAILED, int(height)
            return rec
        assert credential_commitment(joined) == rec["commit"], \
            "the client's commitment is not to the secrets its challengers sealed"
        rec["state"], rec["hp"] = STATE_PROVEN, int(height)
    return rec


def proven_key(rec: dict) -> str:
    """The attestation key this enrolment proved, as `<ek identity>:<aik name>`. Callers key on the EK half
    for identity (one chip, one identity) and on the name half to find the public area to verify under."""
    assert rec.get("state") == STATE_PROVEN, "enrolment is not proven"
    return f"{rec['ek']}:{rec['name']}"


def enrol_window(created_height: int) -> int:
    """How long an enrolment opened at `created_height` stays alive.

    A FUNCTION OF THE RECORD, NOT OF NOW. Deriving it from the height a record is evaluated at would move
    its deadline under it — a record could be live to one caller and expired to another at the same
    moment, and a supersede valid on one node and invalid on the next, which is a fork over block
    validity rather than a disagreement about a timer.

    Every record is created by a tpm_enrol in a block >= 1 (genesis carries no transactions, and the reroll carries
    no enrolment), so every record takes the short window (gen 25's DEVICE_ATTEST_EK_SHORT_HEIGHT, deleted) and is
    drawn commit-then-draw (gen 27's TPM_DRAW_UNGRINDABLE_HEIGHT, deleted).

    A DELAYED DRAW GETS THE SAME WORKING TIME, counted from when its challengers exist: the wait for the draw epoch
    (61..120 blocks) plus the short window. Counting from the enrol instead would leave 60..119 blocks for three
    challenges, a commit and three reveals. Still a pure function of created_height, so a supersede is decided
    identically everywhere; and a superseding enrol lands after draw_opens(h) + SHORT, in a later draw epoch, so
    the retry is always drawn from fresh dice (AN EXPIRED ATTEMPT MUST BE RETRYABLE, transaction_ops)."""
    from protocol import DEVICE_ATTEST_EK_ENROL_SHORT
    return draw_opens(created_height) - int(created_height) + DEVICE_ATTEST_EK_ENROL_SHORT


def _is_hex(s: str) -> bool:
    try:
        bytes.fromhex(s)
        return True
    except ValueError:
        return False


def validate_publication(ek_identity: str, aik_pub: bytes) -> str:
    """Step 1's content check. The endorsement chain itself is verified by the kernel (native/attest ek.rs)
    before this is called; what is left is the public area we are about to let a chip vouch for.

    CERTIFYING AN UNRESTRICTED KEY WOULD END THE WHOLE SCHEME: such a key signs whatever the host hands it,
    including a forged TPMS_ATTEST for a key that never existed in any chip, and our own certify check
    would then accept that forgery under a genuinely enrolled name."""
    assert isinstance(ek_identity, str) and len(ek_identity) == 64 and _is_hex(ek_identity), \
        "malformed endorsement identity"
    assert 0 < len(aik_pub) <= 2048, "attestation public area out of bounds"
    return validate_aik_pub_area(aik_pub)


def aik_name_hex(aik_pub: bytes) -> str:
    return aik_name(aik_pub).hex()


def client_failed(rec: dict, height=None) -> bool:
    """True when an enrolment ended without proof through its CLIENT (TPM ENROLMENT v3 retry cooldown): its commitment
    did not match, or every drawn challenger answered and the client never committed. An enrolment held up by a
    challenger is not the client's failure and retries at no cost. `height` is the block judging it: from block 1
    (TPM RETRY PER OPENER) only a WRONG COMMITMENT is the client's failure. An all-answered record the client
    never committed is ambiguous — a challenger can post a valid blob with a sealed secret no chip can open (the
    RSA-OAEP `enc` is randomised and cannot be checked), or post it in the record's last block — so it is charged to
    nobody; a stranger with a copied certificate rotates addresses anyway, so counting it bound only honest clients."""
    if not rec:
        return False
    if rec.get("state") == STATE_FAILED:
        return True
    answered = (rec.get("state") == STATE_OPEN and is_v2(rec) and bool(rec.get("challengers"))
                and len(_pairs(rec, "blobs")) == len(rec.get("challengers") or []))
    if not answered:
        return False
    # INVARIANT: a party is charged only for what it could have done and verifiably did not (faults() is the
    # challengers' half of the same rule).
    # TPM_RETRY_OWNER_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `< 1` and None kept — admission on a genesis
    # tip and a caller with no height still judge by the chip-wide rule, as they did.
    return height is None or int(height) < 1


def retry_key(rec: dict, height) -> str:
    """The retry-count identity a failure of `rec` is charged to: from block 1 the chip AND the identity that opened
    it, "<ek>:<owner>" — a certificate is public, so a stranger's failed enrolments must not cool the owner's chip
    down. At height 0 it is the chip alone, as before the rule."""
    ek = str(rec.get("ek") or "")
    # TPM_RETRY_OWNER_HEIGHT (gen 28's gate, 1 from gen 29, inlined in G9): `< 1` kept for admission on a genesis tip
    return ek if int(height) < 1 else f"{ek}:{rec.get('owner')}"


def retry_ready_at(rec: dict, failures: int, height=None) -> int:
    """The first height a chip may enrol again after `rec` (TPM ENROLMENT v3): the record's expiry, plus
    TPM_RETRY_COOLDOWN_BASE * 2^failures (capped) when the client failed it (judged at `height`, see client_failed)."""
    from protocol import TPM_RETRY_COOLDOWN_BASE, TPM_RETRY_COOLDOWN_MAX_EXP
    end = expiry(rec)
    if not client_failed(rec, height):
        return end
    return end + TPM_RETRY_COOLDOWN_BASE * (1 << min(int(failures), TPM_RETRY_COOLDOWN_MAX_EXP))

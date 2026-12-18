"""TPM 2.0 credential protection — how a chip Microsoft will not certify attests anyway, with NO certificate
authority anywhere in the design (doc/tpm-attestation-without-a-ca.md).

WHAT THIS MODULE DOES AND DOES NOT DO. It seals a secret to an endorsement key, bound to an attestation key's
Name, and a chip returns that secret only if both keys live inside it. That is the PROOF. It issues nothing:
there is no CA key here, no X.509, no certificate, and deliberately so — a long-lived key able to assert any
endorsement identity is a key able to mint identities, guarded forever. What replaces it is commit-reveal,
below, and consensus ordering (ops/tpm_enrol).

WHY THIS EXISTS. 26.8% of all device-attestation attempts on this chain are a Windows PC whose TPM is healthy
and whose Windows Hello refuses to produce a statement, overwhelmingly because Microsoft's AIK service has no
certificate authority registered for that chip's KeyId and answers 404. Microsoft has confirmed that as
service-side with no client-side fix. On Linux there has never been a path at all. Those machines carry a
perfectly good, vendor-signed ENDORSEMENT KEY certificate — AMD's chains to CN=AMDTPM, Intel's through the
CSME EICAs kept in the TPM's own NV — so the hardware evidence exists and is verifiable without Microsoft.
What is missing is the one statement that says "this attestation key lives in that certified chip".

THE PROTOCOL (TPM 2.0 part 1 §24, "Credential Protection"). It is necessarily INTERACTIVE, and that is not an
implementation choice: the verifier must know a secret the client does not.

    1. client -> chain    : EK certificate (+ its chain), and the AIK's public area
    2. challenger         : the kernel verifies the chain to a PINNED VENDOR ROOT; the AIK's Name comes from
                            its pubArea; a random secret is sealed to the EK bound to that Name
    3. challenger -> chain: credentialBlob + the wrapped seed
    4. client             : TPM2_ActivateCredential — the TPM returns the secret ONLY if the EK and the AIK
                            are objects in the same chip
    5. client -> chain    : a COMMITMENT to what it recovered
    6. challenger -> chain: the secret and the seed, so every node replays step 2 and checks both halves

Deriving the secret from chain data instead, to avoid the round trip, does not work and must not be attempted:
anything every node can recompute, the client can recompute too, so the "proof" would prove nothing.

WHAT BINDS AN IDENTITY IS THE EK, NEVER AN ATTESTATION KEY. A chip can hold unlimited AIKs, so binding to one
would let one machine claim an identity per enrolment. The handle is the endorsement key's own
SubjectPublicKeyInfo digest, which native/attest/src/ek.rs returns from the certificate it verified.

This runs INSIDE consensus (ops/tpm_enrol, ops/transaction_ops), which is why it has no dependencies: the
node's runtime has no crypto library, and every primitive below is written out for that reason.
"""
import hashlib
import hmac
import os

# Labels are NUL-terminated in the TPM's KDF and OAEP usage (part 1 §24.4, §B.10.3).
_LABEL_IDENTITY = b"IDENTITY\x00"
_LABEL_STORAGE = b"STORAGE\x00"
_LABEL_INTEGRITY = b"INTEGRITY\x00"

TPM_ALG_SHA256 = 0x000B


def kdfa(hash_alg, key: bytes, label: bytes, context_u: bytes, context_v: bytes, bits: int) -> bytes:
    """TPM 2.0 KDFa (part 1 §11.4.10.2): counter-mode HMAC. `label` arrives already NUL-terminated.

    KDFa(key, label, u, v, bits) = HMAC(key, UINT32(i) || label || u || v || UINT32(bits)) for i = 1, 2, ...
    truncated to `bits`. Getting the counter width or the trailing bit count wrong yields a key that is wrong
    in a way no test but a real TPM would catch, so this is written straight from the spec's formula.
    """
    out = b""
    n = (bits + 7) // 8
    i = 1
    while len(out) < n:
        out += hmac.new(key, i.to_bytes(4, "big") + label + context_u + context_v + bits.to_bytes(4, "big"),
                        hash_alg).digest()
        i += 1
    return out[:n]


def tpm2b(data: bytes) -> bytes:
    """A TPM2B_* — a 16-bit big-endian size followed by that many bytes."""
    return len(data).to_bytes(2, "big") + data


def aik_name(pub_area: bytes, name_alg: int = TPM_ALG_SHA256) -> bytes:
    """The TPM Name of an object: its nameAlg followed by the digest of its public area. This is what the
    credential is cryptographically bound to, which is what makes the activation prove the AIK's identity and
    not merely the chip's."""
    if name_alg != TPM_ALG_SHA256:
        raise ValueError(f"unsupported nameAlg 0x{name_alg:04x}")
    return name_alg.to_bytes(2, "big") + hashlib.sha256(pub_area).digest()


def make_credential(ek_spki_der: bytes, name: bytes, secret: bytes, seed: bytes = None) -> tuple:
    """TPM2_MakeCredential: seal `secret` so that only a TPM holding BOTH the endorsement key and the object
    named `name` can recover it.

    Takes the endorsement key's SubjectPublicKeyInfo, which is what the kernel hands back — deliberately NOT a
    parsed certificate object, because real vendor certificates are not strictly DER and the node's runtime has
    no certificate library at all.

    Returns (credential_blob, encrypted_seed), each already TPM2B-wrapped, which is the form
    TPM2_ActivateCredential expects.
    """
    # SHA-256 / AES-128 ONLY, AND THAT IS A SECURITY PROPERTY. The chip unwraps this with its EK's OWN nameAlg and
    # symmetric scheme, so only an EK on a SHA-256/AES-128 template (TCG L-1, H-1) can activate it; a high-range
    # RSA-3072/4096 EK (SHA-384/AES-256) never can, and so cannot become an extra identity for a chip. Measured on a
    # TPM 2.0 (swtpm) 2026-12-18. INVARIANT: tests/test_only_a_sha256_endorsement_template_activates_the_relays_credential.py
    if seed is None:
        seed = os.urandom(32)                      # size of the EK's nameAlg digest

    # The seed travels to the chip under the EK, with the spec's IDENTITY label.
    n, e = rsa_public_numbers_from_spki(ek_spki_der)
    enc_seed = rsa_oaep_encrypt(n, e, seed, _LABEL_IDENTITY)

    # Symmetric protection of the credential, keyed from the seed and BOUND TO THE NAME: a credential made for
    # one attestation key cannot be activated by another, which is the property the handshake rests on.
    sym_key = kdfa(hashlib.sha256, seed, _LABEL_STORAGE, name, b"", 128)
    enc_identity = aes_cfb_encrypt(sym_key, b"\x00" * 16, tpm2b(secret))

    hmac_key = kdfa(hashlib.sha256, seed, _LABEL_INTEGRITY, b"", b"", 256)
    outer_hmac = hmac.new(hmac_key, enc_identity + name, hashlib.sha256).digest()

    return tpm2b(tpm2b(outer_hmac) + enc_identity), tpm2b(enc_seed)


def activate_credential(ek_decrypt, credential_blob: bytes, encrypted_seed: bytes, name: bytes) -> bytes:
    """The chip's side, in software. NOT used in production — a real client does this inside the TPM, which is
    the entire point. It exists so make_credential() can be tested end to end, because a KDFa or CFB layout
    error is otherwise invisible until it fails on a stranger's machine for no stated reason.

    `ek_decrypt` is a callable taking the ciphertext and returning the seed.
    """
    seed = ek_decrypt(encrypted_seed[2:])
    body = credential_blob[2:]
    hmac_len = int.from_bytes(body[:2], "big")
    outer_hmac, enc_identity = body[2:2 + hmac_len], body[2 + hmac_len:]

    hmac_key = kdfa(hashlib.sha256, seed, _LABEL_INTEGRITY, b"", b"", 256)
    if not hmac.compare_digest(outer_hmac, hmac.new(hmac_key, enc_identity + name, hashlib.sha256).digest()):
        raise ValueError("credential integrity check failed")

    sym_key = kdfa(hashlib.sha256, seed, _LABEL_STORAGE, name, b"", 128)
    plain = aes_cfb_decrypt(sym_key, b"\x00" * 16, enc_identity)
    return plain[2:2 + int.from_bytes(plain[:2], "big")]


# ek_identity() and verify_ek_chain() were here and are gone on purpose. Both needed a certificate parser,
# and the node's runtime has none — worse, real vendor certificates are not strictly DER, so the obvious
# library refuses half the roots we pin. native/attest/src/ek.rs does the chain walk and returns the
# endorsement identity, and nado.py calls it through attest_native.verify_ek(). One implementation, in the
# place that must be deterministic anyway.


# TPMA_OBJECT bits (TCG part 2 §8.3) — the attributes that decide what a key is allowed to do.
_FIXED_TPM = 0x0000_0002            # cannot be duplicated to another chip
_FIXED_PARENT = 0x0000_0010
_SENSITIVE_DATA_ORIGIN = 0x0000_0020  # the TPM made the private key, it was not imported
_RESTRICTED = 0x0001_0000
_DECRYPT = 0x0002_0000
_SIGN = 0x0004_0000


def validate_aik_pub_area(pub_area: bytes) -> str:
    """Refuse to certify anything but a genuine attestation key. Raises ValueError with the reason.

    THIS IS A SECURITY CHECK, NOT A SANITY CHECK. The client hands us this public area and we are about to
    vouch for it. Certify an UNRESTRICTED signing key and that chip can afterwards sign anything the host asks
    it to — including a forged TPMS_ATTEST claiming to certify a key that never existed inside the TPM. The
    identity count stays capped either way, because the binding is on the endorsement key, but the guarantee
    that "this credential key lives in hardware" would be worth nothing. A restricted key signs only structures
    the TPM itself generated, which is precisely what makes TPM2_Certify evidence rather than a signature.

    Likewise sensitiveDataOrigin: without it the private half could have been generated outside and imported,
    and fixedTPM/fixedParent: without them it could be duplicated to another chip, so one enrolment would
    licence every machine the key is copied to.
    """
    be16 = lambda o: int.from_bytes(pub_area[o:o + 2], "big")
    if len(pub_area) < 12:
        raise ValueError("public area is too short to be a TPMT_PUBLIC")
    if be16(0) != 0x0001:
        raise ValueError(f"attestation key must be RSA, got algorithm 0x{be16(0):04x}")
    if be16(2) != TPM_ALG_SHA256:
        raise ValueError(f"attestation key nameAlg must be SHA-256, got 0x{be16(2):04x}")

    attrs = int.from_bytes(pub_area[4:8], "big")
    required = {
        "restricted": _RESTRICTED,
        "sign": _SIGN,
        "fixedTPM": _FIXED_TPM,
        "fixedParent": _FIXED_PARENT,
        "sensitiveDataOrigin": _SENSITIVE_DATA_ORIGIN,
    }
    missing = [n for n, bit in required.items() if not attrs & bit]
    if missing:
        raise ValueError(f"attestation key is missing required attributes: {', '.join(missing)}")
    if attrs & _DECRYPT:
        raise ValueError("attestation key must not be a decryption key")

    # The scheme must be a real signing scheme: a NULL scheme lets the caller choose one per signature, which
    # reopens exactly the freedom `restricted` is there to remove.
    policy = be16(8)
    o = 10 + policy
    sym = be16(o)
    o += 2
    if sym != 0x0010:
        o += 4
    scheme = be16(o)
    if scheme == 0x0010:
        raise ValueError("attestation key must declare a signing scheme, not TPM_ALG_NULL")
    return f"RSA-{be16(o + 4)} restricted signing key, scheme 0x{scheme:04x}"


# --- CA-FREE ENROLMENT: commit-reveal instead of a signing key ------------------------------------------
#
# A signed AIK certificate is one way to turn the interactive proof into something consensus can check later.
# It is not the only way, and it is the expensive one: a long-lived key that can assert any endorsement
# identity is a key that can mint identities, so it has to be guarded like a mint forever.
#
# The cheaper construction uses what this chain already runs for RANDAO. MakeCredential's credentialBlob is
# DETERMINISTIC in (seed, name, secret) — only the OAEP-wrapped seed is randomised, and no verifier needs that
# half. So a challenge can be REPLAYED by everyone afterwards:
#
#     1. challenger seals secret S under seed R:  blob = make_credential(EKpub, name, S, seed=R)
#     2. client activates in its TPM, recovers S, and publishes H(S)          <- commitment
#     3. challenger reveals (S, R)
#     4. every node recomputes the blob from (S, R) and checks the commitment
#
# The client can only learn S by holding the chip, and must commit BEFORE the reveal, so it cannot read the
# answer off the chain. Nothing is signed and no key persists: there is nothing to steal, rotate or guard.
#
# The residual attack is a challenger privately leaking S so a client can commit without a TPM. That is why
# there must be SEVERAL independent challengers and the client must recover every one of their secrets:
# forgery then needs all of them to collude, which is a property consensus can see rather than a key someone
# promises to protect.


def credential_commitment(secret: bytes) -> str:
    """What the client publishes before any reveal. Binding it to the secret alone is deliberate: the client
    must prove it learned S, and S is exactly what only the chip could produce."""
    return hashlib.sha256(secret).hexdigest()


def verify_credential_reveal(ek_spki_der: bytes, name: bytes, secret: bytes, seed: bytes,
                             published_blob: bytes, commitment: str) -> bool:
    """Replay a challenge that someone else issued. Every node can run this, offline, forever.

    Returns True only if the revealed (secret, seed) genuinely produce the blob that was published, AND the
    client's earlier commitment is to that secret. Either half alone proves nothing: a blob without a
    commitment says the challenger sealed something, and a commitment without the blob says the client knew
    something.
    """
    if not hmac.compare_digest(credential_commitment(secret), commitment):
        return False
    replayed, _ = make_credential(ek_spki_der, name, secret, seed=seed)
    return hmac.compare_digest(replayed, published_blob)


# --- dependency-free primitives ------------------------------------------------------------------------
#
# The node's venv has no `cryptography`, and adding a dependency to every machine in the fleet to run an
# enrolment is the wrong trade — the rest of this codebase keeps its crypto either in the Rust kernel or in
# the standard library. AES-128-CFB and RSA-OAEP are both fully specified and small, so they live here and are
# tested BOTH against `cryptography` as an oracle (where it happens to be installed) and end to end against a
# real TPM, which is the only judge that matters.

_SBOX = None


def _aes_tables():
    """AES S-box and round constants, generated rather than pasted: a mistyped byte in a 256-entry table is
    invisible to review and produces ciphertext that is wrong only for some inputs."""
    global _SBOX
    if _SBOX is not None:
        return _SBOX
    p = q = 1
    sbox = [0] * 256
    while True:
        p = p ^ ((p << 1) & 0xFF) ^ (0x1B if p & 0x80 else 0)
        q ^= q << 1
        q ^= q << 2
        q ^= q << 4
        q &= 0xFF
        if q & 0x80:
            q ^= 0x09
        x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4))
        sbox[p] = (x ^ 0x63) & 0xFF
        if p == 1:
            break
    sbox[0] = 0x63
    _SBOX = sbox
    return sbox


def _xtime(a):
    a <<= 1
    return (a ^ 0x1B) & 0xFF if a & 0x100 else a


def _aes128_expand(key: bytes):
    s = _aes_tables()
    w = [list(key[i * 4:i * 4 + 4]) for i in range(4)]
    rcon = 1
    for i in range(4, 44):
        t = list(w[i - 1])
        if i % 4 == 0:
            t = t[1:] + t[:1]
            t = [s[b] for b in t]
            t[0] ^= rcon
            rcon = _xtime(rcon)
        w.append([w[i - 4][j] ^ t[j] for j in range(4)])
    return w


def _aes128_encrypt_block(w, block: bytes) -> bytes:
    s = _aes_tables()
    st = [list(block[i::4]) for i in range(4)]          # column-major state
    st = [[block[r + 4 * c] for c in range(4)] for r in range(4)]

    def add_round_key(st, rnd):
        for c in range(4):
            for r in range(4):
                st[r][c] ^= w[rnd * 4 + c][r]

    add_round_key(st, 0)
    for rnd in range(1, 11):
        for r in range(4):
            for c in range(4):
                st[r][c] = s[st[r][c]]
        for r in range(1, 4):
            st[r] = st[r][r:] + st[r][:r]
        if rnd != 10:
            for c in range(4):
                a = [st[r][c] for r in range(4)]
                st[0][c] = _xtime(a[0]) ^ (_xtime(a[1]) ^ a[1]) ^ a[2] ^ a[3]
                st[1][c] = a[0] ^ _xtime(a[1]) ^ (_xtime(a[2]) ^ a[2]) ^ a[3]
                st[2][c] = a[0] ^ a[1] ^ _xtime(a[2]) ^ (_xtime(a[3]) ^ a[3])
                st[3][c] = (_xtime(a[0]) ^ a[0]) ^ a[1] ^ a[2] ^ _xtime(a[3])
        add_round_key(st, rnd)
    return bytes(st[r][c] for c in range(4) for r in range(4))


def aes_cfb_encrypt(key: bytes, iv: bytes, data: bytes) -> bytes:
    """AES-CFB128. The TPM uses full-block feedback with a zero IV for credential protection."""
    w = _aes128_expand(key)
    out = bytearray()
    prev = iv
    for i in range(0, len(data), 16):
        ks = _aes128_encrypt_block(w, prev)
        chunk = data[i:i + 16]
        c = bytes(a ^ b for a, b in zip(chunk, ks))
        out += c
        prev = c + ks[len(c):]                          # a short final block still feeds a full block
    return bytes(out)


def aes_cfb_decrypt(key: bytes, iv: bytes, data: bytes) -> bytes:
    w = _aes128_expand(key)
    out = bytearray()
    prev = iv
    for i in range(0, len(data), 16):
        ks = _aes128_encrypt_block(w, prev)
        chunk = data[i:i + 16]
        out += bytes(a ^ b for a, b in zip(chunk, ks))
        prev = chunk + ks[len(chunk):]
    return bytes(out)


def _mgf1(seed: bytes, length: int, hash_alg=hashlib.sha256) -> bytes:
    out = b""
    i = 0
    while len(out) < length:
        out += hash_alg(seed + i.to_bytes(4, "big")).digest()
        i += 1
    return out[:length]


def rsa_oaep_encrypt(n: int, e: int, message: bytes, label: bytes, rand=None) -> bytes:
    """RSA-OAEP with SHA-256, per RFC 8017 §7.1.1. `label` arrives already NUL-terminated for TPM use."""
    k = (n.bit_length() + 7) // 8
    h_len = 32
    l_hash = hashlib.sha256(label).digest()
    ps = b"\x00" * (k - len(message) - 2 * h_len - 2)
    db = l_hash + ps + b"\x01" + message
    seed = rand if rand is not None else os.urandom(h_len)
    db_mask = _mgf1(seed, k - h_len - 1)
    masked_db = bytes(a ^ b for a, b in zip(db, db_mask))
    seed_mask = _mgf1(masked_db, h_len)
    masked_seed = bytes(a ^ b for a, b in zip(seed, seed_mask))
    em = b"\x00" + masked_seed + masked_db
    c = pow(int.from_bytes(em, "big"), e, n)
    return c.to_bytes(k, "big")


def rsa_public_numbers_from_spki(spki_der: bytes):
    """(n, e) out of a SubjectPublicKeyInfo, by a minimal DER walk. Real vendor certificates are not strictly
    DER, so this deliberately does not go through a strict parser."""
    def tlv(b, i):
        tag = b[i]
        ln = b[i + 1]
        if ln < 0x80:
            return tag, i + 2, ln
        k = ln & 0x7F
        return tag, i + 2 + k, int.from_bytes(b[i + 2:i + 2 + k], "big")
    _t, h, _n = tlv(spki_der, 0)                       # SEQUENCE
    t, h2, n2 = tlv(spki_der, h)                       # AlgorithmIdentifier
    i = h + n2 + (h2 - h)
    t, h3, n3 = tlv(spki_der, i)                       # BIT STRING
    inner = spki_der[h3 + 1:h3 + n3]                   # skip the unused-bits byte
    _t, ih, _n = tlv(inner, 0)
    t, nh, nn = tlv(inner, ih)
    n = int.from_bytes(inner[nh:nh + nn], "big")
    t, eh, en = tlv(inner, nh + nn)
    e = int.from_bytes(inner[eh:eh + en], "big")
    return n, e


_RSA_ENCRYPTION_OID = bytes.fromhex("06092a864886f70d010101")


def ek_rsa_ok(spki_der: bytes) -> bool:
    """True iff the SubjectPublicKeyInfo is rsaEncryption with a modulus of at least 2048 bits and an odd exponent >= 3.
    rsa_public_numbers_from_spki reads ANY key's bytes as (n, e), so an ECC point became a small "modulus" — the
    enrolment refuses such a key from TPM_EK_GUARD_HEIGHT rather than seal a credential to it."""
    try:
        if len(spki_der) < 4 or spki_der[0] != 0x30:
            return False
        h = 2 + (spki_der[1] & 0x7F if spki_der[1] & 0x80 else 0)
        if spki_der[h] != 0x30 or not spki_der[h + 2:].startswith(_RSA_ENCRYPTION_OID):
            return False
        n, e = rsa_public_numbers_from_spki(spki_der)
        return n.bit_length() >= 2048 and e >= 3 and e % 2 == 1
    except (IndexError, ValueError):
        return False


def verify_enrolment(ek_spki_der: bytes, aik_pub_area: bytes, secret: bytes, seed: bytes,
                     published_blob: bytes, commitment: str) -> str:
    """The whole enrolment, checked from public data. Returns a short description; raises ValueError with the
    reason. Every node runs this, offline, forever — there is nothing to sign and no key to hold.

    WHAT THIS FUNCTION CANNOT CHECK, and what therefore must be enforced by the transaction ordering around it:
    that the client committed to `secret` BEFORE the challenger revealed `(secret, seed)`. Given all five
    values at once, a client with no chip at all can pick a secret and a seed, compute the blob itself, and
    hand over a self-consistent fabrication that passes every line below. The ordering IS the proof; this only
    checks the arithmetic. A caller that collapses the three messages into one has removed the security and
    kept the ceremony.
    """
    detail = validate_aik_pub_area(aik_pub_area)          # restricted, signing, non-duplicable, TPM-originated
    name = aik_name(aik_pub_area)
    if not verify_credential_reveal(ek_spki_der, name, secret, seed, published_blob, commitment):
        raise ValueError("the revealed secret and seed do not reproduce the published credential")
    return detail


# --- WHAT AN ENROLLED KEY SIGNS: TPM2_Certify --------------------------------------------------------------
#
# An enrolment proves an attestation key is inside a certified chip. It says nothing about WHEN, and a proof
# from last year is not evidence that the machine still exists. So every register presents a FRESH certify:
# the enrolled key signs a TPMS_ATTEST whose extraData is that block's own challenge.
#
# This works only because the key is `restricted`. Such a key signs nothing but structures the TPM itself
# generated, so a signature over a TPMS_ATTEST cannot be the host handing the chip a message it composed. An
# unrestricted key would make the same signature meaningless — which is why validate_aik_pub_area refuses to
# enrol one, and why that check is the load-bearing one in the whole design.

TPM_GENERATED = 0xFF544347          # "\xffTCG" — present only in structures the TPM built itself
ST_ATTEST_CERTIFY = 0x8017
_SHA256_DIGEST_INFO = bytes.fromhex("3031300d060960864801650304020105000420")


def pub_area_rsa(pub_area: bytes, require_scheme: bool = True) -> tuple:
    """(modulus, exponent) of the RSA key a TPMT_PUBLIC describes. A zero exponent means 65537 — the TPM
    encodes the default as 0, and reading it literally yields a key that verifies nothing.

    require_scheme is False for an ENDORSEMENT key, which is a decryption key and correctly declares
    TPM_ALG_NULL. For a signing key a NULL scheme is a refusal, not a shrug: it would let the caller pick a
    scheme per signature, which is the freedom `restricted` exists to remove.
    """
    be16 = lambda o: int.from_bytes(pub_area[o:o + 2], "big")
    o = 10 + be16(8)                                  # skip authPolicy
    sym = be16(o)
    o += 2 if sym == 0x0010 else 6                    # TPMT_SYM_DEF_OBJECT: NULL, or alg+keyBits+mode
    if be16(o) == 0x0010:
        if require_scheme:
            raise ValueError("attestation key declares no signing scheme")
        o += 2                                        # TPMT_RSA_SCHEME: NULL carries no hashAlg
    else:
        o += 4                                        # scheme + hashAlg
    o += 2                                            # keyBits
    exponent = int.from_bytes(pub_area[o:o + 4], "big") or 65537   # 0 IS the encoding of 65537
    o += 4
    n = int.from_bytes(pub_area[o + 2:o + 2 + be16(o)], "big")
    if n == 0:
        raise ValueError("attestation key has no modulus")
    return n, exponent


def aik_rsa_ok(pub_area: bytes) -> bool:
    """True iff the attestation key is RSA with a modulus of at least 2048 bits and an odd exponent >= 3.
    validate_aik_pub_area checks the key's attributes but not its size, and an attestation key's signature is the
    chip's renewal evidence for as long as the enrolment lasts; a 1024-bit one is within reach of factoring. Every
    enrolment on chain at 2026-12-18 (45) is RSA-2048 / 65537. INVARIANT: transaction_ops refuses a tpm_enrol whose
    key fails this from TPM_AIK_FLOOR_HEIGHT; tests/test_an_attestation_key_is_rsa_2048_or_larger_from_its_gate.py"""
    try:
        n, e = pub_area_rsa(pub_area)
        return n.bit_length() >= 2048 and e >= 3 and e % 2 == 1
    except (IndexError, ValueError):
        return False


def verify_rsassa_sha256(n: int, e: int, message: bytes, signature: bytes) -> bool:
    """RSASSA-PKCS1-v1_5 over SHA-256, by hand. The node's runtime has no crypto library — that absence is
    what this whole module is written around — and this is twenty lines of integer arithmetic.

    The comparison is over the WHOLE re-encoded block, not a search for the digest inside it. Accepting a
    digest found anywhere in the padding is the classic Bleichenbacher'06 forgery, which is trivial against
    exponent 3 and has been shipped by real libraries more than once.
    """
    k = (n.bit_length() + 7) // 8
    if len(signature) != k or k < 11 + len(_SHA256_DIGEST_INFO) + 32:
        return False
    m = pow(int.from_bytes(signature, "big"), e, n)
    em = m.to_bytes(k, "big")
    expect = (b"\x00\x01" + b"\xff" * (k - 3 - len(_SHA256_DIGEST_INFO) - 32) + b"\x00"
              + _SHA256_DIGEST_INFO + hashlib.sha256(message).digest())
    return hmac.compare_digest(em, expect)


def verify_certify(pub_area: bytes, cert_info: bytes, signature: bytes, qualifying: bytes) -> str:
    """The chip is here, now, holding this key. Raises ValueError with the reason.

    Checks, and why each one is load-bearing:
      TPM_GENERATED       the structure came from a TPM rather than from the host's imagination;
      TPM_ST_ATTEST_CERTIFY  it is a certification of a key, not a quote or a time attestation whose fields
                          sit at different offsets and would let a different structure be read as this one;
      extraData           it answers OUR challenge — the one bound to this sender, this anchor and this
                          landing block — so no earlier certify from this machine can be replayed;
      attested name       the key certified is the enrolled key itself, not some other object in the chip
                          that we know nothing about and never validated the attributes of;
      signature           it was made by the enrolled key.
    """
    if len(cert_info) < 21:
        raise ValueError("certInfo is too short to be a TPMS_ATTEST")
    if int.from_bytes(cert_info[0:4], "big") != TPM_GENERATED:
        raise ValueError("certInfo does not carry the TPM_GENERATED magic")
    if int.from_bytes(cert_info[4:6], "big") != ST_ATTEST_CERTIFY:
        raise ValueError("certInfo is not a TPM_ST_ATTEST_CERTIFY")
    o = 6
    signer_len = int.from_bytes(cert_info[o:o + 2], "big")
    o += 2 + signer_len                                    # qualifiedSigner
    extra_len = int.from_bytes(cert_info[o:o + 2], "big")
    extra = cert_info[o + 2:o + 2 + extra_len]
    o += 2 + extra_len
    if not hmac.compare_digest(extra, qualifying):
        raise ValueError("certInfo does not answer this block's challenge")
    o += 17 + 8                                            # clockInfo + firmwareVersion
    name_len = int.from_bytes(cert_info[o:o + 2], "big")
    certified = cert_info[o + 2:o + 2 + name_len]
    if not hmac.compare_digest(certified, aik_name(pub_area)):
        raise ValueError("the certified object is not the enrolled attestation key")
    n, e = pub_area_rsa(pub_area)
    if not verify_rsassa_sha256(n, e, cert_info, signature):
        raise ValueError("certInfo signature does not verify under the enrolled attestation key")
    return f"certify by RSA-{n.bit_length()} enrolled key"


def _der(tag: int, body: bytes) -> bytes:
    if len(body) < 0x80:
        return bytes([tag, len(body)]) + body
    n = len(body).to_bytes((len(body).bit_length() + 7) // 8, "big")
    return bytes([tag, 0x80 | len(n)]) + n + body


def _der_int(v: int) -> bytes:
    b = v.to_bytes((v.bit_length() + 8) // 8, "big")        # the extra byte keeps it positive
    return _der(0x02, b)


def pub_area_spki(pub_area: bytes) -> bytes:
    """A TPMT_PUBLIC's RSA key as a SubjectPublicKeyInfo. make_credential takes SPKI because that is the form
    the kernel returns from an endorsement CERTIFICATE; when the key comes straight out of a chip instead
    there is no certificate to lift it from, so it is assembled here. Thirty lines of DER rather than a
    dependency the node's runtime does not have."""
    n, e = pub_area_rsa(pub_area, require_scheme=False)
    rsa_pub = _der(0x30, _der_int(n) + _der_int(e))
    alg = _der(0x30, _der(0x06, bytes.fromhex("2a864886f70d010101")) + _der(0x05, b""))
    return _der(0x30, alg + _der(0x03, b"\x00" + rsa_pub))

"""Device attestation — phase 0: parse a WebAuthn attestation statement and keep the sample.

doc/device-attestation.md. The consensus verifier (certificate chain to the pinned roots, signatures, the
vendor extensions) is the native kernel of phase 1; this module only needs to READ the statement: a minimal
CBOR decoder (RFC 8949 subset: unsigned/negative ints, byte/text strings, arrays, maps, false/true/null) and
the authenticator-data layout, so the relay can log what real phones send and the wallet can show it.
No third-party parser: the node has none installed and consensus code must not grow a dependency here.
"""
import base64
import binascii
import hashlib
import json
import os
import re
import time


def _b64d(s):
    s = str(s).strip()
    s = s.replace("-", "+").replace("_", "/")
    return base64.b64decode(s + "=" * (-len(s) % 4))


def cbor_decode(data: bytes, strict: bool = False):
    """Decode ONE CBOR item (subset, see module doc). Raises ValueError on anything else. `strict` refuses DUPLICATE map
    keys: the kernel (ciborium) keeps the FIRST duplicate and this decoder kept the LAST, so one statement could verify as
    chain A and bind as chain B (review 2026-09-07). Consensus paths pass strict from DEVICE_BIND_STRICT_HEIGHT."""
    pos = [0]

    def take(n):
        if pos[0] + n > len(data):
            raise ValueError("cbor: truncated")
        b = data[pos[0]:pos[0] + n]
        pos[0] += n
        return b

    def arg(ai):
        if ai < 24:
            return ai
        if ai == 24:
            return take(1)[0]
        if ai == 25:
            return int.from_bytes(take(2), "big")
        if ai == 26:
            return int.from_bytes(take(4), "big")
        if ai == 27:
            return int.from_bytes(take(8), "big")
        raise ValueError("cbor: indefinite/reserved length unsupported")

    def item():
        ib = take(1)[0]
        mt, ai = ib >> 5, ib & 0x1F
        if mt == 0:
            return arg(ai)
        if mt == 1:
            return -1 - arg(ai)
        if mt == 2:
            return bytes(take(arg(ai)))
        if mt == 3:
            return take(arg(ai)).decode("utf-8")
        if mt == 4:
            return [item() for _ in range(arg(ai))]
        if mt == 5:
            out = {}
            for _ in range(arg(ai)):
                k = item()
                if strict and k in out:
                    raise ValueError("cbor: duplicate map key")
                out[k] = item()
            return out
        if mt == 7:
            if ai == 20:
                return False
            if ai == 21:
                return True
            if ai == 22:
                return None
        raise ValueError(f"cbor: unsupported major type {mt}/{ai}")

    v = item()
    if pos[0] != len(data):
        raise ValueError("cbor: trailing bytes")
    return v


def parse_auth_data(ad: bytes) -> dict:
    """rpIdHash(32) | flags(1) | signCount(4) | [aaguid(16) | credIdLen(2) | credId | credPubKey(CBOR)]"""
    if len(ad) < 37:
        raise ValueError("authData too short")
    flags = ad[32]
    out = {"rp_id_hash": ad[:32].hex(), "flags": flags, "user_present": bool(flags & 0x01),
           "user_verified": bool(flags & 0x04), "attested_cred": bool(flags & 0x40),
           "sign_count": int.from_bytes(ad[33:37], "big")}
    if flags & 0x40:
        aaguid = ad[37:53]
        n = int.from_bytes(ad[53:55], "big")
        out["aaguid"] = aaguid.hex()
        out["credential_id"] = ad[55:55 + n].hex()
        out["cred_pubkey_len"] = len(ad) - (55 + n)
    return out


def credential_public_key(device) -> str | None:
    """Hex of the COSE public key the WebAuthn statement's authenticator data carries (credentialPublicKey), or None for
    a shape with no WebAuthn credential (a hardware-wallet statement has authData b"", a helper proof has none). Pure in
    the tx bytes: apply derives the account's `devcred` from this, so every node stamps the identical value
    (gen 25's LEASE_V2_EPOCH); a signature renewal is later verified against exactly these bytes."""
    try:
        att = cbor_decode(_b64d(str(device.get("att", ""))))
        ad = att.get("authData") if isinstance(att, dict) else None
        if not isinstance(ad, (bytes, bytearray)) or len(ad) < 55 or not (ad[32] & 0x40):
            return None
        n = int.from_bytes(ad[53:55], "big")
        cose = bytes(ad[55 + n:])
        return cose.hex() if cose else None
    except Exception:
        return None


def _auth_data_or_none(ad):
    try:
        return parse_auth_data(ad) if isinstance(ad, (bytes, bytearray)) and len(ad) >= 37 else None
    except Exception:
        return None


def ledger_device_pubkey(att: dict) -> bytes:
    """The device public key of a `ledger` statement: cert0 = [hdrLen][hdr][pubLen][pub][sigLen][sig]."""
    c0 = (att.get("attStmt") or {}).get("cert0")
    if not isinstance(c0, (bytes, bytearray)):
        raise ValueError("ledger statement has no cert0")
    c0 = bytes(c0)
    o = 1 + c0[0]
    n = c0[o]
    pub = c0[o + 1:o + 1 + n]
    if len(pub) != 65 or pub[0] != 0x04:
        raise ValueError("ledger cert0 public key is not an uncompressed secp256k1 point")
    return pub


def parse_attestation(att_b64: str, cdj_b64: str) -> dict:
    """Summary of an attestationObject + clientDataJSON pair: format, chain shape, authenticator data,
    client data. Pure parsing — NOTHING here is a verdict."""
    att = cbor_decode(_b64d(att_b64))
    if not isinstance(att, dict):
        raise ValueError("attestationObject is not a map")
    fmt = att.get("fmt")
    st = att.get("attStmt") or {}
    ad = att.get("authData") or b""
    x5c = st.get("x5c") or []
    cdj_raw = _b64d(cdj_b64)
    try:
        cd = json.loads(cdj_raw.decode("utf-8"))
    except Exception:
        cd = {}
    return {
        "fmt": fmt,
        "alg": st.get("alg"),
        "x5c_count": len(x5c),
        "x5c_lengths": [len(c) for c in x5c if isinstance(c, (bytes, bytearray))],
        # per-certificate validity (unix seconds) so the wallet's pre-flight can say "expired" or "batch certificate"
        # BEFORE a submit that the kernel would refuse with a bare "x5c[1] outside validity" (2026-09-08)
        "x5c_validity": [list(_validity_or_none(c)) for c in x5c if isinstance(c, (bytes, bytearray))],
        "leaf_sha256": hashlib.sha256(x5c[0]).hexdigest() if x5c and isinstance(x5c[0], (bytes, bytearray)) else None,
        "root_sha256": hashlib.sha256(x5c[-1]).hexdigest() if x5c and isinstance(x5c[-1], (bytes, bytearray)) else None,
        "sig_len": len(st.get("sig") or b""),
        "auth_data": _auth_data_or_none(ad),      # hardware-wallet statements carry no authenticator data
        "client_data": {k: cd.get(k) for k in ("type", "challenge", "origin", "crossOrigin") if k in cd},
        "cdj_sha256": hashlib.sha256(cdj_raw).hexdigest(),
        # the hardware-signed boot state and attesting app, so the wallet says "this phone is unlocked" before a
        # submit every node refuses from ANDROID_KEY_ORIGIN_HEIGHT (2026-12-16)
        "android_origin": _android_origin_or_none(fmt, x5c),
    }


def _android_origin_or_none(fmt, x5c):
    if fmt != "android-key" or not x5c or not isinstance(x5c[0], (bytes, bytearray)):
        return None
    try:
        return android_key_origin(bytes(x5c[0]))
    except (ValueError, IndexError):
        return None


def _der_tlv(buf: bytes, pos: int):
    """One DER TLV at `pos` -> (tag, header_len, length). Long-form lengths up to 4 bytes."""
    tag = buf[pos]
    l = buf[pos + 1]
    if l < 0x80:
        return tag, 2, l
    n = l & 0x7F
    if n == 0 or n > 4 or pos + 2 + n > len(buf):
        raise ValueError("bad DER length")
    return tag, 2 + n, int.from_bytes(buf[pos + 2:pos + 2 + n], "big")


def cert_subject_has_serial(der: bytes) -> bool:
    """True when the certificate's SUBJECT Name carries an X.509 serialNumber attribute (OID 2.5.4.5). A pure DER walk:
    Certificate -> TBSCertificate -> [version] serialNumber signature issuer validity SUBJECT, then a search for the
    attribute's OID encoding inside the subject's own bytes. Used by the height-gated Trezor serial rule
    (DEVICE_ATTEST_TREZOR_SERIAL_OPTIONAL_HEIGHT); malformed DER reads as "no serial" and the kernel has already
    refused such a certificate anyway."""
    try:
        _, h, _ = _der_tlv(der, 0)                      # Certificate SEQUENCE
        pos = h
        _, h, _ = _der_tlv(der, pos)                    # TBSCertificate SEQUENCE
        pos += h
        tag, h, l = _der_tlv(der, pos)
        if tag == 0xA0:                                 # [0] EXPLICIT version
            pos += h + l
        for _ in range(4):                              # serialNumber, signature, issuer, validity
            _, h, l = _der_tlv(der, pos)
            pos += h + l
        tag, h, l = _der_tlv(der, pos)                  # subject Name
        if tag != 0x30:
            return False
        subject = der[pos:pos + h + l]
        return b"\x06\x03\x55\x04\x05" in subject
    except Exception:
        return False


def _der_time(tag: int, body: bytes) -> int:
    """UTCTime (0x17, YYMMDDHHMMSSZ) or GeneralizedTime (0x18, YYYYMMDDHHMMSSZ) -> unix seconds."""
    import calendar
    s = body.decode("ascii")
    if tag == 0x17:
        yy = int(s[0:2]); year = 1900 + yy if yy >= 50 else 2000 + yy; rest = s[2:]
    elif tag == 0x18:
        year = int(s[0:4]); rest = s[4:]
    else:
        raise ValueError("not a DER time")
    return calendar.timegm((year, int(rest[0:2]), int(rest[2:4]), int(rest[4:6]), int(rest[6:8]), int(rest[8:10]) if len(rest) >= 10 and rest[8:10].isdigit() else 0))


def _validity_or_none(der) -> tuple:
    try:
        return cert_validity(bytes(der))
    except Exception:
        return (None, None)


def cert_validity(der: bytes) -> tuple:
    """(not_before, not_after) unix seconds of a DER X.509 certificate, from a minimal, dependency-free walk:
    Certificate SEQ { tbsCertificate SEQ { [0] version?, serialNumber, signature, issuer, validity SEQ {Time, Time} ... } }.
    Deterministic and tiny on purpose — this is consensus input (device_binding_key), so it must never depend on
    a library version; the full chain is verified by the native kernel, this only READS the two dates."""
    der = bytes(der)
    tag, h, _ = _der_tlv(der, 0)
    if tag != 0x30:
        raise ValueError("certificate is not a SEQUENCE")
    p = h
    tag, h, n = _der_tlv(der, p)                     # tbsCertificate
    if tag != 0x30:
        raise ValueError("tbsCertificate is not a SEQUENCE")
    p += h
    tag, h, n = _der_tlv(der, p)
    if tag == 0xA0:                                  # [0] EXPLICIT version
        p += h + n
        tag, h, n = _der_tlv(der, p)
    if tag != 0x02:
        raise ValueError("serialNumber missing")
    p += h + n                                       # serialNumber
    for _ in range(2):                               # signature AlgorithmIdentifier, issuer Name
        tag, h, n = _der_tlv(der, p)
        if tag != 0x30:
            raise ValueError("tbs field is not a SEQUENCE")
        p += h + n
    tag, h, n = _der_tlv(der, p)                     # validity
    if tag != 0x30:
        raise ValueError("validity is not a SEQUENCE")
    p += h
    t1, h1, n1 = _der_tlv(der, p)
    nb = _der_time(t1, der[p + h1:p + h1 + n1])
    p += h1 + n1
    t2, h2, n2 = _der_tlv(der, p)
    na = _der_time(t2, der[p + h2:p + h2 + n2])
    return nb, na


def cert_signed_part(der: bytes) -> bytes:
    """The TBSCertificate of a DER X.509 certificate — its exact bytes as the issuer signed them. Raises ValueError on
    malformed DER or on ANY byte after the certificate.

    WHY THE BINDING KEY IS THIS, NOT THE RAW BYTES (protocol.py "ONE DEVICE, ONE IDENTITY — FOR REAL"). The raw-bytes key let one device back
    unlimited identities: the native kernel parses the DER and ignores bytes after it, so the same chip's certificate
    with different junk appended verified every time and hashed to a new key each time (audit 2026-09-25). The signed
    part cannot vary without breaking the issuer's signature, and nothing outside it — junk, a re-encoded outer length,
    the signature's own encoding — changes it. Trailing bytes are refused outright as well."""
    der = bytes(der)
    tag, h, n = _der_tlv(der, 0)
    if tag != 0x30:
        raise ValueError("certificate is not a SEQUENCE")
    if h + n != len(der):
        raise ValueError("certificate carries bytes outside its DER structure")
    t2, h2, n2 = _der_tlv(der, h)
    if t2 != 0x30 or h + h2 + n2 > len(der):
        raise ValueError("tbsCertificate is not a SEQUENCE")
    return der[h:h + h2 + n2]


_ANDROID_KEY_DESC_OID = bytes.fromhex("060a2b06010401d679020111")   # 1.3.6.1.4.1.11129.2.1.17 (KeyDescription)


def _der_node(buf: bytes, pos: int, end: int):
    """One DER element at `pos` -> (tag, content_start, content_end), the tag as (class|constructed byte, number) with
    the high-tag-number form read (KeyMint's AuthorizationList tags are [704], [709], ...). Raises ValueError on any
    element that overruns `end`."""
    if pos + 2 > end:
        raise ValueError("truncated DER")
    first, pos = buf[pos], pos + 1
    num = first & 0x1F
    if num == 0x1F:
        num = 0
        for _ in range(4):
            b, pos = buf[pos], pos + 1
            num = (num << 7) | (b & 0x7F)
            if not b & 0x80:
                break
        else:
            raise ValueError("DER tag too long")
    l, pos = buf[pos], pos + 1
    if l >= 0x80:
        n = l & 0x7F
        if n == 0 or n > 4 or pos + n > end:
            raise ValueError("bad DER length")
        l, pos = int.from_bytes(buf[pos:pos + n], "big"), pos + n
    if pos + l > end:
        raise ValueError("DER element overruns its parent")
    return (first & 0xE0, num), pos, pos + l


def _der_children(buf: bytes, start: int, end: int) -> list:
    out, pos = [], start
    while pos < end:
        tag, s, e = _der_node(buf, pos, end)
        out.append((tag, s, e))
        pos = e
    return out


def android_key_origin(leaf: bytes) -> dict:
    """WHO MADE AN ANDROID KEY, AND ON WHAT PHONE — read from the KeyDescription extension of the credential's own
    certificate (x5c[0]), which the phone's secure hardware signs (doc/device-attestation.md §"Android: the passkey
    service, on a locked phone"):
      packages / digests : attestationApplicationId [709] — the app(s) that asked for the key and their signing
                           certificates' SHA-256, filled in by the system;
      locked / boot      : RootOfTrust [704] from the HARDWARE-enforced list — deviceLocked and verifiedBootState
                           (0 Verified, 1 SelfSigned, 2 Unverified, 3 Failed).
    Pure DER over bytes the native kernel has already verified up to a pinned Google root; deterministic (consensus
    input). Raises ValueError when the extension or either field is missing."""
    der = bytes(leaf)
    _, s, e = _der_node(der, 0, len(der))
    _, s, e = _der_node(der, s, e)                                     # tbsCertificate
    ext = None
    oids = []
    for (cls, num), cs, ce in _der_children(der, s, e):
        if cls == 0xA0 and num == 3:                                   # [3] extensions
            _, xs, xe = _der_node(der, cs, ce)
            for _t, es, ee in _der_children(der, xs, xe):
                parts = _der_children(der, es, ee)
                oids.append(der[parts[0][1]:parts[0][2]])
                if der[parts[0][1] - 2:parts[0][2]] == _ANDROID_KEY_DESC_OID:
                    _, vs, ve = parts[-1]
                    ext = der[vs:ve]
    if ext is None:
        raise ValueError("android-key certificate carries no key description")
    _, s, e = _der_node(ext, 0, len(ext))
    kd = _der_children(ext, s, e)
    if len(kd) < 8:
        raise ValueError("android-key key description is short")

    def auth_list(i):
        return {num: (cs, ce) for (cls, num), cs, ce in _der_children(ext, kd[i][1], kd[i][2]) if cls == 0xA0}
    sw, hw = auth_list(6), auth_list(7)
    if 704 not in hw:
        raise ValueError("android-key statement has no hardware root of trust")
    _, rs, re_ = _der_node(ext, hw[704][0], hw[704][1])
    rot = _der_children(ext, rs, re_)
    if len(rot) < 3 or rot[1][0][1] != 1 or rot[2][0][1] != 10:
        raise ValueError("android-key root of trust is malformed")
    _lk, _bt = ext[rot[1][1]:rot[1][2]], ext[rot[2][1]:rot[2][2]]
    locked = _lk != b"\x00"
    boot = int.from_bytes(_bt, "big")
    # rot_der: deviceLocked is exactly one byte (DER BOOLEAN) and verifiedBootState exactly one (DER ENUMERATED, values
    # 0-3). The two lines above read an EMPTY or a multi-byte zero boolean (b"", b"\x00\x00") as LOCKED and an empty
    # or zero-padded enumerated as VERIFIED (2026-12-19 attestation review). The kernel never reads the root of trust,
    # so this reader is the only check. INVARIANT: refused from protocol.ANDROID_ROT_DER_HEIGHT
    # (transaction_ops._validate_register); every stored phone statement measured one byte each before the gate.
    rot_der = len(_lk) == 1 and len(_bt) == 1
    app = sw.get(709) or hw.get(709)
    if not app:
        raise ValueError("android-key statement names no application")
    _, os_, oe = _der_node(ext, app[0], app[1])                        # OCTET STRING wrapping
    _, as_, ae = _der_node(ext, os_, oe)                               # AttestationApplicationId SEQUENCE
    sets = _der_children(ext, as_, ae)
    if len(sets) < 2:
        raise ValueError("android-key application id is malformed")
    packages = []
    for _t, ps, pe in _der_children(ext, sets[0][1], sets[0][2]):
        info = _der_children(ext, ps, pe)
        packages.append(ext[info[0][1]:info[0][2]].decode("utf-8", "replace"))
    digests = [ext[ds:de].hex() for _t, ds, de in _der_children(ext, sets[1][1], sets[1][2])]
    # dup_ext: an extension OID appears twice. This parser keeps the LAST KeyDescription and the kernel's
    # (native/attest/src/chain.rs ext_value) the FIRST, so a leaf carrying two could pass the challenge on one and the
    # boot and app checks on the other (2026-12-18 audit). INVARIANT: refused from protocol.ANDROID_KEY_EXT_UNIQUE_HEIGHT
    # (transaction_ops._validate_register) — RFC 5280 already forbids a repeated extension.
    return {"packages": packages, "digests": digests, "locked": locked, "boot": boot,
            "dup_ext": len(set(oids)) != len(oids), "rot_der": rot_der,
            "boot_key": ext[rot[0][1]:rot[0][2]]}


def android_statement_origin(device: dict) -> dict:
    """android_key_origin of an `android-key` register statement's credential certificate (x5c[0]); ValueError when the
    statement is not one. Strict CBOR, like device_binding_key, so the certificate read is the one the kernel verified."""
    att = cbor_decode(_b64d(str((device or {}).get("att", ""))), strict=True)
    if not isinstance(att, dict) or att.get("fmt") != "android-key":
        raise ValueError("not an android-key statement")
    x5c = [bytes(c) for c in ((att.get("attStmt") or {}).get("x5c") or []) if isinstance(c, (bytes, bytearray))]
    if not x5c:
        raise ValueError("android-key statement has no credential certificate")
    return android_key_origin(x5c[0])


def android_rkp_chain(device: dict, root: str, ca2s) -> bool:
    """True when an `android-key` statement's chain is exactly Google's remote-provisioning one: five certificates, the
    root `root` and the fourth one of `ca2s` (sha256 of the DER, protocol.ANDROID_RKP_*). The kernel has verified every
    link up to the root, so the third (Droid CA3, which rotates) was signed by a pinned Droid CA2 and the certificate the
    binding reads (x5c[1]) by that CA3 — never by a CA anyone else holds. Strict CBOR, as everywhere a binding is read."""
    try:
        att = cbor_decode(_b64d(str((device or {}).get("att", ""))), strict=True)
    except (ValueError, IndexError, TypeError):
        return False
    if not isinstance(att, dict) or att.get("fmt") != "android-key":
        return False
    x5c = [bytes(c) for c in ((att.get("attStmt") or {}).get("x5c") or []) if isinstance(c, (bytes, bytearray))]
    return (len(x5c) == 5 and len((att.get("attStmt") or {}).get("x5c") or []) == 5
            and hashlib.sha256(x5c[4]).hexdigest() == root and hashlib.sha256(x5c[3]).hexdigest() in ca2s)


def android_key_app(origin: dict, apps) -> str:
    """The pinned app (protocol.ANDROID_KEY_APPS: (package, signing-certificate sha256) pairs) that made an Android key, or
    "" for any other. EVERY signing digest the system listed must be that app's: a shared-UID group (gms + gsf) is one
    signer, and an app signed by anyone else cannot name the package without that signer's key on a locked phone."""
    ds = origin.get("digests") or []
    for pkg, dig in apps:
        if pkg in (origin.get("packages") or []) and ds and all(d == dig for d in ds):
            return pkg
    return ""


# ONE PHONE, ONE IDENTITY, IN EVERY PROFILE (protocol.py): the phone id a NADO-app statement attests is hashed under this
# domain, so a binding on it can never equal one on a certificate. INVARIANT: never change it — every such row is keyed on it.
ANDROID_DEVICE_DOMAIN = b"nado/android-device/v1\x00"


def android_app_device(device: dict) -> str:
    """The `dev` of a NADO-app statement's client data (protocol.py "ONE PHONE, ONE IDENTITY, IN EVERY PROFILE"): 64
    lowercase hex, written by the pinned app beside `user` 0. Raises ValueError with the reason the owner reads when the
    client data has no such field (an older app), names another phone user, or is not one JSON object. Deterministic:
    the bytes are the ones whose sha256 the phone's hardware signed, parsed with duplicate keys refused."""
    def _obj(pairs):
        o = {}
        for k, v in pairs:
            if k in o:
                raise ValueError("client data repeats a field")
            o[k] = v
        return o
    if not (device or {}).get("cdj"):
        raise ValueError("this NADO app is older than the chain's phone rule — update it from get.nadochain.com")
    try:
        cdj = base64.b64decode(str(device["cdj"]), validate=True)
        if not 0 < len(cdj) <= 4_000:
            raise ValueError("client data size out of bounds")
        c = json.loads(cdj.decode("ascii"), object_pairs_hook=_obj)
    except RecursionError:
        raise ValueError("client data is not one JSON object")
    except (UnicodeDecodeError, json.JSONDecodeError, binascii.Error) as e:
        raise ValueError(f"client data is not one JSON object ({type(e).__name__})")
    if not isinstance(c, dict):
        raise ValueError("client data is not one JSON object")
    user, dev = c.get("user"), c.get("dev")
    if "user" in c and not (isinstance(user, int) and not isinstance(user, bool) and user == 0):
        raise ValueError("the NADO app vouches from the phone's main profile — open it there to renew (not in a work "
                         "profile, a secure folder or a second space)")
    if not (isinstance(dev, str) and len(dev) == 64 and all(ch in "0123456789abcdef" for ch in dev)) or "user" not in c:
        raise ValueError("this NADO app is older than the chain's phone rule — update it from get.nadochain.com")
    return dev


_TCG_MANUFACTURER = bytes.fromhex("060567810502" "01")   # OID 2.23.133.2.1, tpmManufacturer, as DER


def _aik_manufacturer(cert: bytes) -> str:
    """The chip maker an attestation-key certificate names (2.23.133.2.1 = "id:XXXXXXXX", eight hex digits), read from
    the part its issuer signed; "" when it names none in that form."""
    body = cert_signed_part(cert)
    at = body.find(_TCG_MANUFACTURER)
    if at < 0:
        return ""
    at += len(_TCG_MANUFACTURER)
    _tag, h, n = _der_tlv(body, at)
    return tpm_manufacturer_id(body[at + h:at + h + n].decode("latin-1"))


def tpm_manufacturer_id(text) -> str:
    """"id:494E5443" or "494e5443" as "494E5443"; "" for anything that is not eight hex digits."""
    t = str(text or "").strip().upper()
    t = t[3:] if t.startswith("ID:") else t
    return t if len(t) == 8 and all(c in "0123456789ABCDEF" for c in t) else ""


def device_group(device: dict, enrolled_mfr=None):
    """The certificate group a VERIFIED device statement proves (protocol.py "NO CERTIFICATE GROUP TAKES MORE THAN A
    THIRD"), or None when it proves none:
      android-key : "boot:" + sha256 of the verified boot key, the maker's software signing key
      tpm         : "tpm:" + the manufacturer in the attestation-key certificate
      ek          : "tpm:" + `enrolled_mfr`, the manufacturer its enrolment recorded; one namespace with `tpm`, since
                    both routes prove the same chips
    Never raises: a statement whose group cannot be read is still a valid one and simply has no group."""
    try:
        if "att" not in device:
            mfr = tpm_manufacturer_id(enrolled_mfr)
            return "tpm:" + mfr if mfr else None
        att = cbor_decode(_b64d(str(device["att"])))
        leaf = bytes(att["attStmt"]["x5c"][0])
        if att.get("fmt") == "android-key":
            key = android_key_origin(leaf)["boot_key"]
            return "boot:" + hashlib.sha256(key).hexdigest() if key else None
        if att.get("fmt") == "tpm":
            mfr = _aik_manufacturer(leaf)
            return "tpm:" + mfr if mfr else None
    except (ValueError, TypeError, KeyError, IndexError, AttributeError):
        return None                                                    # an unreadable group is no group
    return None


def device_binding_key(device: dict, max_cert_secs: int, strict: bool = False, canonical: bool = False,
                       device_apps=()) -> str:
    """The ONE-IDENTITY-PER-DEVICE handle of an attestation (doc/device-attestation.md §"One device, one identity"):
      android-key : "android-key:" + sha256(x5c[1]) — the device's remotely-provisioned attestation-key certificate
                    (subject O=TEE, CN=<device id>, issued by a Droid CA), reused for every credential the device
                    creates until it rotates (~2 weeks). A batch-attested (pre-RKP) device carries a multi-year
                    intermediate shared by up to 100k units, so it is REFUSED: its validity exceeds `max_cert_secs`.
      tpm         : "tpm:" + sha256(x5c[0]) — the AIK certificate, one per (physical TPM, Windows account).
      packed / apple / anything else: REFUSED — a FIDO2 batch certificate or an Apple statement carries nothing
                    that identifies the device, so "no double attestation" cannot be enforced for them.
      ek          : "ek:" + the endorsement identity (doc/tpm-attestation-without-a-ca.md) — a VENDOR-ENDORSED
                    TPM register, which carries a certify rather than a WebAuthn statement. The handle is the
                    ENDORSEMENT key, one per chip by manufacture and impossible to re-mint: a chip that enrols
                    ten attestation keys still holds one identity, and regenerating the endorsement seed to
                    fake a new chip invalidates the vendor certificate that made it admissible.
    `canonical`: certificate-backed classes key on the certificate's SIGNED part (cert_signed_part), not its raw bytes —
    see there for why. Every consensus binding passes canonical=True (betanet-8 from block 19800, betanet-9 from block
    1). The raw-bytes form (canonical=False) survives for ONE caller: apply looks up the row a device bound under it on
    betanet-8, carried into betanet-9 by the reroll (account_ops, the register branch's legacy key). INVARIANT: keep the
    raw-bytes form exactly as it was while such a row can exist.
    `device_apps`: protocol.android_device_apps_at(height) — an android-key statement made by one of these pinned apps
    binds on the phone id its client data attests (android_app_device), not on x5c[1], because x5c[1] is per phone USER
    and profile (protocol.py "ONE PHONE, ONE IDENTITY, IN EVERY PROFILE"). () keeps the certificate key: the rule below
    the gate, and the raw-bytes legacy lookup. INVARIANT: every consensus caller passes the value at the tx's own height.
    Raises ValueError with the reason (the validation turns it into the tx's rejection message). Pure parsing over
    bytes the native kernel has already verified; deterministic by construction (consensus input)."""
    _h = (lambda c: hashlib.sha256(cert_signed_part(c)).hexdigest()) if canonical \
        else (lambda c: hashlib.sha256(c).hexdigest())
    # The endorsement identity rides in the transaction, so this stays a PURE function of the tx bytes like
    # every other class: apply and revert derive the same key with no database read, and validation is what
    # checks the declared identity against the enrolment record.
    if isinstance(device, dict) and isinstance(device.get("id"), str) and "att" not in device:
        ek = device.get("ek")
        if not (isinstance(ek, str) and len(ek) == 64 and all(c in "0123456789abcdef" for c in ek)):
            raise ValueError("vendor-endorsed register carries no endorsement identity")
        return "ek:" + ek
    att = cbor_decode(_b64d(str(device.get("att", ""))), strict=strict)
    if not isinstance(att, dict):
        raise ValueError("attestationObject is not a map")
    fmt = att.get("fmt")
    x5c = (att.get("attStmt") or {}).get("x5c") or []
    x5c = [bytes(c) for c in x5c if isinstance(c, (bytes, bytearray))]
    if fmt == "android-key":
        if len(x5c) < 3:
            raise ValueError("android-key chain has no device attestation certificate")
        nb, na = cert_validity(x5c[1])
        if na - nb > int(max_cert_secs):
            raise ValueError("batch-attested Android device (long-lived attestation certificate) cannot be bound to one "
                             "identity — a device with remote key provisioning (Android 12+) is required")
        if device_apps:
            # ONE PHONE, ONE IDENTITY, IN EVERY PROFILE (protocol.py). A statement whose origin cannot be read is not the
            # app's: it keeps the certificate key, and the validation's own origin rule refuses it with its own reason.
            try:
                _app = android_key_app(android_key_origin(x5c[0]), device_apps)
            except (ValueError, IndexError):
                _app = ""
            if _app:
                return "android-key:" + hashlib.sha256(ANDROID_DEVICE_DOMAIN + bytes.fromhex(android_app_device(device))).hexdigest()
        return "android-key:" + _h(x5c[1])
    if fmt == "tpm":
        if not x5c:
            raise ValueError("tpm statement has no AIK certificate")
        return "tpm:" + _h(x5c[0])
    if fmt == "trezor":
        # the device certificate (CN "<model> <serial>", per-device key from the secure element)
        if not x5c:
            raise ValueError("trezor statement has no device certificate")
        return "trezor:" + _h(x5c[0])
    if fmt == "ledger":
        # the factory-certified device public key — permanent for the life of the device
        return "ledger:" + hashlib.sha256(ledger_device_pubkey(att)).hexdigest()
    raise ValueError(f"device class '{fmt}' carries no per-device certificate and cannot be bound to one identity "
                     "(accepted: Android with remote key provisioning, Windows Hello on a physical TPM)")


# THE SAMPLE STORE IS BOUNDED. /device_attest_probe is public, and every probe wrote one file with no cap on count or
# size: 10 a minute per address, each up to the 200 KB a statement may be, on the disk that once failed to save a block on
# Errno 28. Real statements measured ≤ 7.3 KB (2,493 kept, 2026-12-17), so a larger one is not a phone's and is not kept,
# and the store stops at a count (the earliest samples are kept, as refused_ek does) instead of evicting per request.
# Worst case: SAMPLE_MAX_FILES × SAMPLE_MAX_BYTES = 160 MB. INVARIANT: nothing writes here without both checks.
SAMPLE_MAX_BYTES = 16_384
SAMPLE_MAX_FILES = 10_000


def store_sample(summary: dict, raw: dict, ip: str = "") -> str:
    """Keep the full statement under <home>/index/device_attest/ for the phase-1 kernel's test vectors. Returns the file
    name, or "" when the sample is not kept (too large to be a real statement, or the store is full)."""
    from ops.data_ops import get_home
    d = os.path.join(get_home(), "index", "device_attest")
    os.makedirs(d, exist_ok=True)
    body = json.dumps({"summary": summary, "raw": raw, "ip": ip, "at": time.time()})
    if len(body) > SAMPLE_MAX_BYTES:
        return ""
    with os.scandir(d) as it:
        if sum(1 for _ in it) >= SAMPLE_MAX_FILES:
            return ""
    # fmt and aaguid are the sender's own bytes: only [A-Za-z0-9-] reaches the file name, so none can name a path
    safe = lambda s, n: re.sub(r"[^A-Za-z0-9-]", "", str(s))[:n] or "unknown"
    name = f"{int(time.time())}_{safe(summary.get('fmt'), 24)}_{safe((summary.get('auth_data') or {}).get('aaguid', 'noaaguid'), 8)}.json"
    with open(os.path.join(d, name), "w") as f:
        f.write(body)
    return name

"""What a node's refused_ek/ holds, in a form safe to hand to anyone (GET /refused_ek).

Every node keeps the endorsement chains its tpm_enrol pre-flight refused ($HOME/nado/refused_ek/<leaf sha256>/,
nado._keep_refused_ek), and those directories are how a missing vendor root is found (#223: the Nuvoton 2210 and ST
roots of 2026-12-17 were read off the relay's). A gap one node saw is invisible from another, so this serves them —
"if you cant read another node's chain, you should add an endpoint to do it" (operator, 2026-12-17).

PRIVACY, the invariant: the LEAF never leaves the node, nor anything derived from it that names the chip. An
endorsement certificate (and its hash, which the directory is named after) identifies one machine for life. Served:
the verdict, the leaf's ISSUER and its AIA/CRL URLs (as `urls`) (vendor CA facts, the same for every chip of that CA), and the
vendor CA certificates the chain carried at positions >= 1 that at least two refusals carry, never an on-die one.
Entries are numbered, never named by the leaf hash.
"""
import json
import os

MAX_ENTRIES = 200          # = nado._REFUSED_EK_MAX: the directory never holds more
MAX_CA_BYTES = 8192        # a vendor CA certificate is ~1-2 KiB; anything larger is not one, and is not served
# UNVERIFIED, AND SAID SO (2026-12-18 audit): a "CA certificate" here is whatever a stranger sent. It is a lead to the
# vendor's own publication, never a root to pin from this copy.
NOTE = ("as the callers sent them: every certificate here is unverified unless its ca_pinned entry is true (it chains to "
        "a root this node already pins). A false entry is a stranger's copy: fetch the vendor's own published root and "
        "compare it before pinning anything.")


def label_pinned(rows, reaches):
    """Set row["ca_pinned"], parallel to row["ca"]: whether each served CA reaches a root this node already pins.

    LABELLED, NOT TRUSTED BY RECURRENCE ALONE (2026-12-19 review): two networks are two /24s, which one party can hold, so
    a made-up "vendor CA" could be served beside the real ones with nothing to tell them apart. Dropping unpinned CAs
    would end the endpoint's purpose (a missing vendor root is by definition unpinned), so each is labelled instead.
    INVARIANT: ca_pinned is computed by the kernel (`reaches`), never read from anything a caller sent."""
    memo = {}
    for r in rows:
        out = []
        for c in r["ca"]:
            if c not in memo:
                try:
                    memo[c] = bool(reaches(bytes.fromhex(c)))
                except Exception:
                    memo[c] = False                      # fail closed: unknown is "not pinned"
            out.append(memo[c])
        r["ca_pinned"] = out
    return rows


_ATTR = {b"\x55\x04\x03": "CN", b"\x55\x04\x0a": "O", b"\x55\x04\x0b": "OU", b"\x55\x04\x06": "C",
         b"\x55\x04\x08": "ST", b"\x55\x04\x07": "L"}


def _tlv(der, o):
    """(tag, value start, value end) of the DER element at o. Raises on a truncated or indefinite length."""
    tag, ln = der[o], der[o + 1]
    o += 2
    if ln & 0x80:
        n = ln & 0x7F
        if not 1 <= n <= 4:
            raise ValueError("length")
        ln = int.from_bytes(der[o:o + n], "big")
        o += n
    if o + ln > len(der):
        raise ValueError("truncated")
    return tag, o, o + ln


def _children(der, start, end):
    o = start
    while o < end:
        t, vs, ve = _tlv(der, o)
        yield t, vs, ve
        o = ve


def _issuer(der):
    """The issuer Name as "CN=...,O=...", read by a DER walk of the certificate's own bytes. A self-contained reader on
    purpose: the node's venv carries no x509 library, and Nuvoton's certificates carry an RDN order strict parsers
    refuse — a name nobody can read is None, never a guess."""
    _, cs, ce = _tlv(der, 0)                             # Certificate
    _, ts, te = _tlv(der, cs)                            # tbsCertificate
    kids = list(_children(der, ts, te))
    if kids and kids[0][0] == 0xA0:                      # [0] version
        kids = kids[1:]
    _, ns, ne = kids[2][:3]                              # serial, signature alg, ISSUER
    parts = []
    for _, ss, se in _children(der, ns, ne):             # SET
        for _, as_, ae in _children(der, ss, se):        # SEQUENCE { OID, value }
            (_, os_, oe), (_, vs, ve) = list(_children(der, as_, ae))[:2]
            key = _ATTR.get(bytes(der[os_:oe]))
            if key:
                parts.append(f"{key}={bytes(der[vs:ve]).decode('utf-8', 'replace').strip()}")
    return ",".join(parts) or None


def _urls(der):
    """Every URI GeneralName (tag 0x86) in the certificate: its AIA and CRL locations, the vendor's published URLs."""
    out, i = [], 0
    while True:
        j = der.find(b"\x86", i)
        if j < 0 or j + 2 > len(der):
            return out
        i = j + 1
        ln = der[j + 1]
        u = der[j + 2:j + 2 + ln]
        if ln < 0x80 and len(u) == ln and (u.startswith(b"http://") or u.startswith(b"https://")) \
                and all(0x21 <= c <= 0x7E for c in u):
            s = u.decode("ascii")
            if s not in out:
                out.append(s)


_BC_OID = b"\x55\x1d\x13"                           # basicConstraints


def _is_vendor_ca(der):
    """True only for a certificate whose basicConstraints says cA=TRUE (an endorsement certificate never does; a vendor
    CA may itself carry the EK purpose OID, so that OID is not the test).
    SECOND ENDORSEMENT CERTIFICATES ARE NOT CAs (audit 2026-12-18): the Windows helper sends every EKCertStore entry, so
    a chip's RSA and ECC endorsement certificates arrive in one bag, and the one the chain does not start with was
    appended at position >= 1 and served as a "CA" — a certificate that names one machine for life, and links its two
    keys. INVARIANT: a certificate this cannot read is NOT served (fail closed)."""
    try:
        der = bytes(der)
        _, cs, ce = _tlv(der, 0)
        _, ts, te = _tlv(der, cs)
        for t, xs, xe in _children(der, ts, te):
            if t != 0xA3:                                # [3] extensions
                continue
            _, ls, le = _tlv(der, xs)
            for _, es, ee in _children(der, ls, le):     # Extension
                kids = list(_children(der, es, ee))
                if bytes(der[kids[0][1]:kids[0][2]]) != _BC_OID:
                    continue
                _, os_, oe = kids[-1]                    # extnValue OCTET STRING -> BasicConstraints SEQUENCE
                _, bs, be = _tlv(der, os_)
                first = next(_children(der, bs, be), None)
                return bool(first and first[0] == 0x01 and first[2] - first[1] == 1 and der[first[1]] != 0)
        return False
    except Exception:
        return False


def _subject(der):
    """The subject Name, read like _issuer (the field two after the issuer: validity, then subject)."""
    _, cs, ce = _tlv(der, 0)
    _, ts, te = _tlv(der, cs)
    kids = list(_children(der, ts, te))
    if kids and kids[0][0] == 0xA0:
        kids = kids[1:]
    _, ns, ne = kids[4][:3]
    parts = []
    for _, ss, se in _children(der, ns, ne):
        for _, as_, ae in _children(der, ss, se):
            (_, os_, oe), (_, vs, ve) = list(_children(der, as_, ae))[:2]
            key = _ATTR.get(bytes(der[os_:oe]))
            if key:
                parts.append(f"{key}={bytes(der[vs:ve]).decode('utf-8', 'replace').strip()}")
    return ",".join(parts)


def _on_die(der):
    """True for a certificate of a firmware TPM's ON-DIE chain (Intel PTT: "CSME ... PTT", "ODCA ..."), by subject or
    issuer. An on-die CA is made inside the part, so it may name one machine as surely as the leaf does. A certificate
    whose names cannot be read counts as on-die (fail closed)."""
    try:
        names = (_subject(bytes(der)) + "," + (_issuer(bytes(der)) or "")).upper()
    except Exception:
        return True
    return any(w in names for w in ("CSME", "ODCA", "ON DIE", "ON-DIE", "ONDIE"))


def _leaf_facts(der):
    """The leaf's issuer and the vendor URLs printed in it: facts about the CA, the same for every chip it issued."""
    out = {"issuer": None, "urls": []}
    try:
        out["issuer"] = _issuer(bytes(der))
    except Exception:
        pass
    try:
        out["urls"] = _urls(bytes(der))
    except Exception:
        pass
    return out


def summary(base):
    """Every kept refusal under `base`, oldest first, leaf withheld. A missing directory is an empty list."""
    try:
        names = sorted(n for n in os.listdir(base) if os.path.isdir(os.path.join(base, n)))
    except OSError:
        return []
    rows = []
    for n in names[:MAX_ENTRIES]:
        d = os.path.join(base, n)
        try:
            with open(os.path.join(d, "verdict.json")) as f:
                v = json.load(f)
        except Exception:
            v = {}
        row = {"reason": v.get("reason"), "root_reached": v.get("root_reached") or "",
               "chain_len": v.get("chain_len"), "at": v.get("at"), "leaf": {"issuer": None, "urls": []},
               "ca": []}
        # INVARIANT: the caller tag is the network the refusal came from; it decides recurrence below and is never served
        caller = v.get("caller")
        i = 0
        while os.path.isfile(os.path.join(d, f"{i}.der")):
            p = os.path.join(d, f"{i}.der")
            if i == 0:                                   # INVARIANT: the leaf itself is never served
                with open(p, "rb") as f:
                    row["leaf"] = _leaf_facts(f.read(MAX_CA_BYTES))
            elif os.path.getsize(p) <= MAX_CA_BYTES:
                with open(p, "rb") as f:
                    c = f.read()
                if _is_vendor_ca(c) and not _on_die(c):  # INVARIANT: never a second endorsement certificate (above),
                    row["ca"].append(c.hex())            # never an on-die CA (_on_die)
            i += 1
        rows.append((row, caller))
    # A CA IS SERVED ONLY WHEN TWO REFUSALS CARRY IT (2026-12-18): a vendor CA is shared by every chip it issued, so a
    # real one recurs; a certificate seen once may belong to one machine whatever its basicConstraints says, and the
    # vendor's published copy is found from the issuer and urls served beside it.
    # INVARIANT: tests/test_refused_ek_serves_vendor_cas_and_never_the_chip.py (pins 1, 2)
    # TWO REFUSALS MEANS TWO NETWORKS (2026-12-19 review): counting directories let one caller post two refused chains with
    # made-up leaves under one made-up "CA" and have it served as a vendor's. Recurrence is now counted over DISTINCT caller
    # tags (the /24 or /48 nado.py's _refused_ek_caller names), and a sample without a tag (kept before tags existed, or
    # written by hand) vouches for nothing: its origin is unknown, so it may be the same caller as any other.
    # INVARIANT: never count rows here, only distinct non-empty caller tags.
    seen = {}
    for r, who in rows:
        for c in set(r["ca"]):
            seen.setdefault(c, set())
            if isinstance(who, str) and who:
                seen[c].add(who)
    rows = [r for r, _ in rows]
    for r in rows:
        r["ca"] = [c for c in r["ca"] if len(seen[c]) >= 2]
    rows.sort(key=lambda r: (r["at"] or 0))
    return rows

"""What a node's refused_ek/ holds, in a form safe to hand to anyone (GET /refused_ek).

Every node keeps the endorsement chains its tpm_enrol pre-flight refused ($HOME/nado/refused_ek/<leaf sha256>/,
nado._keep_refused_ek), and those directories are how a missing vendor root is found (#223: the Nuvoton 2210 and ST
roots of 2026-12-17 were read off the relay's). A gap one node saw is invisible from another, so this serves them —
"if you cant read another node's chain, you should add an endpoint to do it" (operator, 2026-12-17).

PRIVACY, the invariant: the LEAF never leaves the node, nor anything derived from it that names the chip. An
endorsement certificate (and its hash, which the directory is named after) identifies one machine for life. Served:
the verdict, the leaf's ISSUER and its AIA/CRL URLs (as `urls`) (vendor CA facts, the same for every chip of that CA), and the
vendor CA certificates the chain carried at positions >= 1 — the published certificates a missing root is found from.
Entries are numbered, never named by the leaf hash.
"""
import json
import os

MAX_ENTRIES = 200          # = nado._REFUSED_EK_MAX: the directory never holds more
MAX_CA_BYTES = 8192        # a vendor CA certificate is ~1-2 KiB; anything larger is not one, and is not served
# UNVERIFIED, AND SAID SO (2026-12-18 audit): a "CA certificate" here is whatever a stranger sent. It is a lead to the
# vendor's own publication, never a root to pin from this copy.
NOTE = ("as the callers sent them: every certificate here is unverified. Fetch the vendor's own published root and "
        "compare it before pinning anything.")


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
        i = 0
        while os.path.isfile(os.path.join(d, f"{i}.der")):
            p = os.path.join(d, f"{i}.der")
            if i == 0:                                   # INVARIANT: the leaf itself is never served
                with open(p, "rb") as f:
                    row["leaf"] = _leaf_facts(f.read(MAX_CA_BYTES))
            elif os.path.getsize(p) <= MAX_CA_BYTES:
                with open(p, "rb") as f:
                    row["ca"].append(f.read().hex())
            i += 1
        rows.append(row)
    rows.sort(key=lambda r: (r["at"] or 0))
    return rows

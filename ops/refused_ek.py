"""What a node's refused_ek/ holds, in a form safe to hand to anyone (GET /refused_ek).

Every node keeps the endorsement chains its tpm_enrol pre-flight refused ($HOME/nado/refused_ek/<leaf sha256>/,
nado._keep_refused_ek), and those directories are how a missing vendor root is found (#223: the Nuvoton 2210 and ST
roots of 2026-12-17 were read off the relay's). A gap one node saw is invisible from another, so this serves them —
"if you cant read another node's chain, you should add an endpoint to do it" (operator, 2026-12-17).

PRIVACY, the invariant: the LEAF never leaves the node, nor anything derived from it that names the chip. An
endorsement certificate (and its hash, which the directory is named after) identifies one machine for life. Served:
the verdict, the leaf's ISSUER and its AIA/CRL URLs (vendor CA facts, the same for every chip of that CA), and the
vendor CA certificates the chain carried at positions >= 1 — the published certificates a missing root is found from.
Entries are numbered, never named by the leaf hash.
"""
import json
import os

MAX_ENTRIES = 200          # = nado._REFUSED_EK_MAX: the directory never holds more
MAX_CA_BYTES = 8192        # a vendor CA certificate is ~1-2 KiB; anything larger is not one, and is not served


def _leaf_facts(der):
    """The leaf's issuer and the vendor URLs printed in it. None where the certificate does not parse (Nuvoton's
    roots carry an RDN the strict parser refuses) — a fact we cannot read is omitted, never guessed."""
    out = {"issuer": None, "aia": [], "crl": []}
    try:
        from cryptography import x509
        from cryptography.x509.oid import AuthorityInformationAccessOID, ExtensionOID
        c = x509.load_der_x509_certificate(bytes(der))
        out["issuer"] = c.issuer.rfc4514_string()
        try:
            for d in c.extensions.get_extension_for_oid(ExtensionOID.AUTHORITY_INFORMATION_ACCESS).value:
                if d.access_method == AuthorityInformationAccessOID.CA_ISSUERS:
                    out["aia"].append(str(d.access_location.value))
        except Exception:
            pass
        try:
            for p in c.extensions.get_extension_for_oid(ExtensionOID.CRL_DISTRIBUTION_POINTS).value:
                out["crl"].extend(str(n.value) for n in (p.full_name or []))
        except Exception:
            pass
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
               "chain_len": v.get("chain_len"), "at": v.get("at"), "leaf": {"issuer": None, "aia": [], "crl": []},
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

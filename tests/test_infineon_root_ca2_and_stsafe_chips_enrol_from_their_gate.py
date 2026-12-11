"""Infineon's OPTIGA RSA Root CA 2 and ST's STSAFE RSA Root CA 02 are trusted from their gate, and only from it
(protocol.py "INFINEON'S SECOND ROOT AND ST'S OWN"; DEVICE_ATTEST_EK_ROOTS_V3, DEVICE_ATTEST_EK_ROOTS_V3_HEIGHT).

2026-12-11: an Infineon SLB 9672 on Linux Mint was refused "x5c[2] signature does not verify against its issuer" with
an empty root_reached — its chain EK -> TPM 2.0 RSA CA 064 -> RSA Root CA 2 ends at a root that was not pinned — and the
relay's refused_ek/ held an ST33KTPM2X refused the same way at STSAFE RSA Root CA 02. Pins:
  1. each pinned file IS the root named (subject, self-signed, CA:TRUE, the fingerprint the protocol lists), and the
     vendor's PUBLISHED intermediate those chips issue from is signed by it (fixtures: the vendors' public CA
     certificates only — a chip's own endorsement certificate identifies its owner's machine and is not committed);
  2. the root set is a pure function of height: below the gate exactly the old set, from it the old set plus these two;
  3. a tpm_enrol whose chain reaches one of them gets past the root check from the gate, and is refused one block below
     (history replays); an unpinned root is refused on both sides;
  4. the advisory set (the wallet's pre-flight) carries them, and Infineon's ECC Root CA 2 is NOT pinned (P-521, which
     the kernel cannot verify — pinning it would admit nothing).
The kernel's verdict is stubbed for (3), as in tests/test_ek_enrol_roots_at.py: the transaction around it is real and
signed, and the test reads which assertion validation stops at.
Run: python3 tests/test_infineon_root_ca2_and_stsafe_chips_enrol_from_their_gate.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-roots-v3-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import sys, logging, hashlib
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.makedirs(os.path.join(os.environ["HOME"], "nado", "index"), exist_ok=True)

from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import padding
from ops import kv_ops
kv_ops.init_env(); kv_ops.totals_seed()
import protocol as P
from signatures import generate_keydict, sign, unhex
from ops import transaction_ops as T, attest_native

import _harness
_report = _harness.Report()
check = _report.check

IFX = "b413c71580af3ec5efe83fad31db2d4af4612355e3b01e50903b10763d738894"
ST = "c8f179943356e13d9d84b100201cefabbf408880241e5329e60d950ce1dea623"
IFX_ECC_ROOT2 = "ee0c827555c4e9012037df4257bb8aaa26084a17b13ede41cd7895c8d6c11190"
G = P.DEVICE_ATTEST_EK_ROOTS_V3_HEIGHT
ROOT_MSG = "does not chain to a pinned silicon-vendor root"


def pem_der(name):
    pem = open(os.path.join(ROOT, "protocol_roots", "ek", name)).read()
    return x509.load_pem_x509_certificate(pem.encode()).public_bytes(encoding=__import__(
        "cryptography.hazmat.primitives.serialization", fromlist=["Encoding"]).Encoding.DER)


def signed_by(child, parent):
    try:
        parent.public_key().verify(child.signature, child.tbs_certificate_bytes, padding.PKCS1v15(),
                                   child.signature_hash_algorithm)
        return True
    except Exception:
        return False


# 1. the files are the roots, and the vendors' published intermediates issue from them
for name, fp, cn, inter in (("infineon_optiga_rsa_root_ca2.pem", IFX, "Infineon OPTIGA(TM) RSA Root CA 2",
                             "infineon_optiga_tpm20_rsa_ca064.der"),
                            ("stsafe_rsa_root_ca02.pem", ST, "STSAFE RSA Root CA 02",
                             "stsafe_tpm_rsa_intermediate_ca10.der")):
    der = pem_der(name)
    root = x509.load_der_x509_certificate(der)
    bc = root.extensions.get_extension_for_class(x509.BasicConstraints).value
    check(f"{name}: the root named ({cn}), self-signed, CA:TRUE, the fingerprint the protocol pins",
          hashlib.sha256(der).hexdigest() == fp and cn in root.subject.rfc4514_string() and root.subject == root.issuer
          and signed_by(root, root) and bc.ca, root.subject.rfc4514_string())
    ca = x509.load_der_x509_certificate(open(os.path.join(ROOT, "tests", "fixtures", "ek", inter), "rb").read())
    check(f"...and the vendor's published {ca.subject.rfc4514_string().split('CN=')[1].split(',')[0]} is signed by it",
          ca.issuer == root.subject and signed_by(ca, root))

# 2. a pure function of height
below, at = P.ek_roots_at(G - 1), P.ek_roots_at(G)
check("below the gate the root set is exactly the old one", below == P.DEVICE_ATTEST_EK_ROOTS | P.DEVICE_ATTEST_EK_ROOTS_V2
      and IFX not in below and ST not in below, sorted(below))
check("from the gate it is the old set plus Infineon RSA Root CA 2 and STSAFE RSA Root CA 02",
      at == below | {IFX, ST}, f"{len(below)} -> {len(at)}")
print(f"      roots below the gate: {len(below)}   at the gate: {len(at)}")
check("the gate is keyed on the generation (1 on a fresh chain)", "DEVICE_ATTEST_EK_ROOTS_V3_HEIGHT = " in
      open(os.path.join(ROOT, "protocol.py")).read() and G > 1)

# 3. validation across the gate
K = generate_keydict()


def enrol_tx(h):
    tx = {"sender": K["address"], "recipient": "tpm_enrol", "amount": 0, "fee": 0, "timestamp": 1,
          "data": {"ek": ["30" * 40], "pub": "00" * 40}, "nonce": f"n{h}", "public_key": K["public_key"],
          "max_block": h, "chain_id": P.CHAIN_ID}
    tx["txid"] = T.create_txid(tx)
    tx["signature"] = sign(private_key=K["private_key"], message=unhex(tx["txid"]))
    return tx


T._anchor_time = lambda tx, h: 1_790_000_000


def stop_reason(root, h):
    attest_native.verify_ek = lambda chain, now, roots=None, height=None: {
        "ok": True, "root_sha256": root, "identity": "ab" * 32, "ek_identity": "ab" * 32}
    try:
        T.validate_transaction(enrol_tx(h), logging.getLogger("t"), block_height=h)
        return "accepted"
    except Exception as e:                   # later checks fail on the stub's fake key: only WHICH one matters
        return f"{type(e).__name__}: {e}"


for name, fp in (("Infineon RSA Root CA 2", IFX), ("STSAFE RSA Root CA 02", ST)):
    check(f"a chip reaching {name} is refused one block below the gate (history replays)", ROOT_MSG in stop_reason(fp, G - 1))
    r = stop_reason(fp, G)
    check(f"...and gets past the root check from the gate", ROOT_MSG not in r, r)
check("an unpinned root is refused on both sides of the gate", ROOT_MSG in stop_reason("00" * 32, G - 1)
      and ROOT_MSG in stop_reason("00" * 32, G))

# 4. the advisory pre-flight, and what is deliberately not pinned
adv = {hashlib.sha256(d).hexdigest() for d in attest_native._ek_roots_blob(None)}
check("the wallet's pre-flight trusts both (every pinned root, by file)", {IFX, ST} <= adv, sorted(adv))
check("Infineon's ECC Root CA 2 is not pinned (P-521: the kernel cannot verify it)",
      IFX_ECC_ROOT2 not in P.ek_roots_at(1 << 62) and IFX_ECC_ROOT2 not in adv)

print("ALL PASS" if not _report.fails else f"{_report.fails} FAILURES")
sys.exit(1 if _report.fails else 0)

"""A tpm_enrol attestation key is RSA-2048 or larger, with an odd exponent >= 3, from TPM_AIK_FLOOR_HEIGHT and only from it
(protocol.py "AN ATTESTATION KEY IS RSA-2048 OR LARGER"; 2026-12-18 re-audit F9).

validate_aik_pub_area checks the key's attributes, not its size, and the attestation key's certify signatures are the
chip's renewal evidence for the life of the enrolment. Pins:
  1. aik_rsa_ok accepts RSA-2048/3072 (exponent 65537, encoded as 0 or literally) and refuses RSA-1024, a 2047-bit
     modulus, an even exponent, exponent 1, a key with no modulus and garbage;
  2. validation: a 1024-bit attestation key gets PAST the check one block below the gate (history replays) and is
     refused at it; a 2048-bit one passes on both sides;
  3. the gate is keyed on the generation, registered, and sits on an epoch boundary.

Run: python3 tests/test_an_attestation_key_is_rsa_2048_or_larger_from_its_gate.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-aik-floor-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import sys, logging, struct
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.makedirs(os.path.join(os.environ["HOME"], "nado", "index"), exist_ok=True)

from ops import kv_ops
kv_ops.init_env(); kv_ops.totals_seed()
import protocol as P
from signatures import generate_keydict, sign, unhex
from ops import transaction_ops as T, attest_native, tpm_aik
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import serialization

import _harness
_report = _harness.Report()
check = _report.check

ATTRS = (tpm_aik._FIXED_TPM | tpm_aik._FIXED_PARENT | tpm_aik._SENSITIVE_DATA_ORIGIN | tpm_aik._RESTRICTED
         | tpm_aik._SIGN | 0x40)                                   # + userWithAuth, as the app creates it


def pub_area(n: int, bits: int, exponent: int = 0) -> bytes:
    """A TPMT_PUBLIC for an RSA restricted signing key: RSASSA-SHA256, no symmetric, the shape the TPM returns."""
    nb = n.to_bytes((n.bit_length() + 7) // 8, "big") if n else b""
    return (struct.pack(">HHI", 0x0001, 0x000B, ATTRS) + struct.pack(">H", 0)          # type, nameAlg, attrs, policy
            + struct.pack(">H", 0x0010) + struct.pack(">HH", 0x0014, 0x000B)           # sym NULL, RSASSA-SHA256
            + struct.pack(">HI", bits, exponent) + struct.pack(">H", len(nb)) + nb)


def modulus(bits):
    return rsa.generate_private_key(65537, bits).public_key().public_numbers().n


N1024, N2048, N3072 = modulus(1024), modulus(2048), modulus(3072)

# 1. the predicate
check("RSA-2048 with the default exponent (encoded 0) is accepted", tpm_aik.aik_rsa_ok(pub_area(N2048, 2048)))
check("RSA-2048 with 65537 written out is accepted", tpm_aik.aik_rsa_ok(pub_area(N2048, 2048, 65537)))
check("RSA-3072 is accepted", tpm_aik.aik_rsa_ok(pub_area(N3072, 3072)))
check("RSA-1024 is refused", not tpm_aik.aik_rsa_ok(pub_area(N1024, 1024)))
check("a 2047-bit modulus is refused", not tpm_aik.aik_rsa_ok(pub_area(N2048 >> 1, 2048)))
check("an even exponent is refused", not tpm_aik.aik_rsa_ok(pub_area(N2048, 2048, 65536)))
check("exponent 1 is refused", not tpm_aik.aik_rsa_ok(pub_area(N2048, 2048, 1)))
check("a key with no modulus is refused", not tpm_aik.aik_rsa_ok(pub_area(0, 2048)))
check("garbage and truncation are refused",
      not tpm_aik.aik_rsa_ok(b"") and not tpm_aik.aik_rsa_ok(b"\x00\x01") and not tpm_aik.aik_rsa_ok(pub_area(N2048, 2048)[:14]))
check("both test keys pass the attribute check, so only the size tells them apart",
      "RSA-1024" in tpm_aik.validate_aik_pub_area(pub_area(N1024, 1024))
      and "RSA-2048" in tpm_aik.validate_aik_pub_area(pub_area(N2048, 2048)))

# 2. validation across the gate
G = P.TPM_AIK_FLOOR_HEIGHT
MSG = "attestation key is not RSA-2048 or larger"
K = generate_keydict()
EK_SPKI = rsa.generate_private_key(65537, 2048).public_key().public_bytes(
    serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
ROOT_FP = sorted(P.ek_roots_at(G))[0]
attest_native.verify_ek = lambda chain, now, roots=None, height=None: {
    "ok": True, "root_sha256": ROOT_FP, "identity": "ab" * 32, "ek_identity": "ab" * 32}
attest_native.ek_public_der = lambda der: EK_SPKI                 # an RSA-2048 EK, so TPM_EK_GUARD passes
T._anchor_time = lambda tx, h: 1_790_000_000


def verdict(pub: bytes, h: int) -> str:
    tx = {"sender": K["address"], "recipient": "tpm_enrol", "amount": 0, "fee": 0, "timestamp": 1,
          "data": {"ek": ["30" * 40], "pub": pub.hex()}, "nonce": f"n{h}{len(pub)}", "public_key": K["public_key"],
          "max_block": h, "chain_id": P.CHAIN_ID}
    tx["txid"] = T.create_txid(tx)
    tx["signature"] = sign(private_key=K["private_key"], message=unhex(tx["txid"]))
    try:
        T.validate_transaction(tx, logging.getLogger("t"), block_height=h)
        return "accepted"
    except Exception as e:                    # later checks may fail on the stubbed chain: only WHICH one matters
        return f"{type(e).__name__}: {e}"


r = verdict(pub_area(N1024, 1024), G - 1)
check("a 1024-bit attestation key gets past the check one block below the gate (history replays)", MSG not in r, r)
r = verdict(pub_area(N1024, 1024), G)
check("...and is refused at the gate", MSG in r, r)
for h in (G - 1, G, G + 10_000):
    r = verdict(pub_area(N2048, 2048), h)
    check(f"a 2048-bit attestation key is never refused for its size (height {h})", MSG not in r, r)

# 3. registration
src = open(os.path.join(ROOT, "protocol.py")).read()
check("the gate is keyed on the generation (1 on a fresh chain)",
      f"TPM_AIK_FLOOR_HEIGHT = {G} if CHAIN_GENERATION == 29 else 1" in src)
check("the gate is on an epoch boundary and after the EK guard", G % 60 == 0 and G > P.TPM_EK_GUARD_HEIGHT, G)
check("it is in the GATE LEDGER and doc/reroll.md",
      src.count("TPM_AIK_FLOOR_HEIGHT") >= 3 and "`TPM_AIK_FLOOR_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md")).read())

_report.done()

"""ST's older chips, Nuvoton's 2210 chips and Infineon's RSA Root CA 3 chips are trusted from their gate, and only from it
(protocol.py "ST'S OLDER CHIPS, NUVOTON 2210, INFINEON RSA ROOT CA 3"; DEVICE_ATTEST_EK_ROOTS_V4, _V4_HEIGHT; #223).

2026-12-17: the relay's refused_ek/ held a Nuvoton chip whose EK issues straight from "NuvotonTPMRootCA2210" and an ST
chip whose chain EK -> "STM TPM EK Intermediate CA 06" -> "STM TPM EK Root CA" ends at a certificate GlobalSign signed.
Pins:
  1. each pinned file IS the certificate named, with the fingerprint the protocol lists; the self-signed roots verify
     under their own key; the vendor's PUBLISHED intermediate verifies under the pinned key (fixtures: vendor CA
     certificates only — a chip's own endorsement certificate identifies its owner's machine and is not committed);
  2. ST's certificate is ST's key, cross-signed: its issuer is GlobalSign, and GlobalSign is in NO root set at any
     height, so trust stops at ST's key;
  3. the root set is a pure function of height: below the gate exactly the old set, from it the old set plus these three;
  4. a tpm_enrol whose chain reaches one of them gets past the root check from the gate, and is refused one block below
     (history replays); the ECC-only roots are in no set (tpm_enrol takes RSA endorsement keys only);
  5. the advisory set (the wallet's pre-flight) carries them.
The kernel's verdict is stubbed for (4), as in tests/test_infineon_root_ca2_and_stsafe_chips_enrol_from_their_gate.py.
Run: python3 tests/test_st_nuvoton_and_infineon_ca3_chips_enrol_from_their_gate.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-roots-v4-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import sys, logging, hashlib, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.makedirs(os.path.join(os.environ["HOME"], "nado", "index"), exist_ok=True)

from ops import kv_ops
kv_ops.init_env(); kv_ops.totals_seed()
import protocol as P
from signatures import generate_keydict, sign, unhex
from ops import transaction_ops as T, attest_native

import _harness
_report = _harness.Report()
check = _report.check

NUV = "fc61abbc18100f460205ebe09d8c3e6995ac2be2234344a7facb62e15f9a7584"
STM = "f8e37a86b689a20a6cc0c40cc3f81fb130fa9f44ce7ffa60d62590aaf87273a9"
IFX3 = "976b0579c016741b0003bf8055e920ab08f72abc819547b3480b0c141e956b70"
ECC_ONLY = {"ee0c827555c4e9012037df4257bb8aaa26084a17b13ede41cd7895c8d6c11190",   # Infineon ECC Root CA 2
            "5a84cc3476221cce5be81af8d755d175fea03d208b3412a231710c56774542fd",   # Infineon ECC Root CA 3
            "fd1e7b68accd825636b27b3177c67402d463a7f04c97b6c47ab705fcdc1a04f6",   # STSAFE ECC Root CA 02
            "c541d7e5b9e3f935621acbd403896225ec641036c9ae3b5f7ac793a606ff9b79"}   # STM TPM ECC Root CA 01
G = P.DEVICE_ATTEST_EK_ROOTS_V4_HEIGHT
ROOT_MSG = "does not chain to a pinned silicon-vendor root"
EK = os.path.join(ROOT, "protocol_roots", "ek")
FIX = os.path.join(ROOT, "tests", "fixtures", "ek")


# openssl, not python cryptography: Nuvoton's roots carry an InvalidSetOrder RDN the strict parser refuses
# (tests/test_tpm_aik.py), and these checks must read the same bytes the kernel does
def ossl(*args):
    r = subprocess.run(["openssl", *args], capture_output=True, text=True)
    return r.returncode, (r.stdout + r.stderr).strip()


def fp_of(pem):
    _, out = ossl("x509", "-in", pem, "-noout", "-fingerprint", "-sha256")
    return out.split("=", 1)[1].replace(":", "").lower()


def field(pem, which, form="PEM"):
    _, out = ossl("x509", "-inform", form, "-in", pem, "-noout", f"-{which}", "-nameopt", "RFC2253")
    return out.split("=", 1)[1].strip()


def verifies(child, child_form, parent_pem):
    """child's signature verifies under parent's key (partial chain: the parent is the anchor, whoever signed it)."""
    tmp = os.path.join(os.environ["HOME"], "child.pem")
    ossl("x509", "-inform", child_form, "-in", child, "-out", tmp)
    rc, out = ossl("verify", "-partial_chain", "-no_check_time", "-CAfile", parent_pem, tmp)
    return rc == 0 and out.endswith("OK")


# 1. the files, their fingerprints, and what each one signs
for name, fp, cn in (("nuvoton_tpm_root_2210.pem", NUV, "NuvotonTPMRootCA2210"),
                     ("stm_tpm_ek_root.pem", STM, "STM TPM EK Root CA"),
                     ("infineon_optiga_rsa_root_ca3.pem", IFX3, "Infineon OPTIGA(TM) RSA Root CA 3")):
    f = os.path.join(EK, name)
    check(f"{name}: the certificate named ({cn}), with the fingerprint the protocol pins",
          fp_of(f) == fp and cn in field(f, "subject") and fp in P.DEVICE_ATTEST_EK_ROOTS_V4, field(f, "subject"))
_, bc = ossl("x509", "-in", os.path.join(EK, "nuvoton_tpm_root_2210.pem"), "-noout", "-ext", "basicConstraints")
check("Nuvoton 2210 and Infineon RSA Root CA 3 are self-signed CA roots",
      all(verifies(os.path.join(EK, n), "PEM", os.path.join(EK, n))
          and field(os.path.join(EK, n), "subject") == field(os.path.join(EK, n), "issuer")
          for n in ("nuvoton_tpm_root_2210.pem", "infineon_optiga_rsa_root_ca3.pem")) and "CA:TRUE" in bc)
check("ST's published intermediate CA 06 verifies under the pinned ST key",
      verifies(os.path.join(FIX, "stm_tpm_ek_intermediate_ca06.der"), "DER", os.path.join(EK, "stm_tpm_ek_root.pem")))
check("Infineon's published TPM 2.0 RSA CA 067 verifies under RSA Root CA 3",
      verifies(os.path.join(FIX, "infineon_optiga_tpm20_rsa_ca067.der"), "DER",
               os.path.join(EK, "infineon_optiga_rsa_root_ca3.pem")))
check("...and neither verifies under a root that did not sign it (the check can say no)",
      not verifies(os.path.join(FIX, "stm_tpm_ek_intermediate_ca06.der"), "DER",
                   os.path.join(EK, "infineon_optiga_rsa_root_ca3.pem")))

# 2. ST's certificate is ST's key; GlobalSign is trusted for nothing
st_issuer = field(os.path.join(EK, "stm_tpm_ek_root.pem"), "issuer")
pinned_subjects = set()
for name in os.listdir(EK):
    f = os.path.join(EK, name)
    if name.endswith(".pem") and fp_of(f) in P.ek_roots_at(1 << 62):
        pinned_subjects.add(field(f, "subject"))
check("ST's certificate names ST as subject and GlobalSign as issuer",
      "STMicroelectronics" in field(os.path.join(EK, "stm_tpm_ek_root.pem"), "subject") and "GlobalSign" in st_issuer,
      st_issuer)
check("...and no pinned certificate at any height is GlobalSign's (trust stops at ST's key)",
      st_issuer not in pinned_subjects and not any("GlobalSign" in s for s in pinned_subjects), sorted(pinned_subjects))

# 3. a pure function of height
below, at = P.ek_roots_at(G - 1), P.ek_roots_at(G)
check("below the gate the root set is exactly the old one",
      below == P.DEVICE_ATTEST_EK_ROOTS | P.DEVICE_ATTEST_EK_ROOTS_V2 | P.DEVICE_ATTEST_EK_ROOTS_V3
      and not ({NUV, STM, IFX3} & below), sorted(below))
check("from the gate it is the old set plus the three", at == below | {NUV, STM, IFX3}, f"{len(below)} -> {len(at)}")
print(f"      roots below the gate: {len(below)}   at the gate: {len(at)}")
check("the gate comes after V3 and is keyed on the generation (1 on a fresh chain)",
      G > P.DEVICE_ATTEST_EK_ROOTS_V3_HEIGHT and "DEVICE_ATTEST_EK_ROOTS_V4_HEIGHT = 725400 if CHAIN_GENERATION == 29 else 1"
      in open(os.path.join(ROOT, "protocol.py")).read())

# 4. validation across the gate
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


for name, fp in (("Nuvoton 2210", NUV), ("ST's EK root key", STM), ("Infineon RSA Root CA 3", IFX3)):
    check(f"a chip reaching {name} is refused one block below the gate (history replays)",
          ROOT_MSG in stop_reason(fp, G - 1))
    r = stop_reason(fp, G)
    check(f"...and gets past the root check from the gate", ROOT_MSG not in r, r)
check("an ECC-only root is in no set at any height (tpm_enrol takes RSA endorsement keys only)",
      not (ECC_ONLY & P.ek_roots_at(1 << 62)) and all(ROOT_MSG in stop_reason(fp, 1 << 40) for fp in ECC_ONLY))

# 5. the advisory pre-flight
adv = {hashlib.sha256(d).hexdigest() for d in attest_native._ek_roots_blob(None)}
check("the wallet's pre-flight trusts all three (every pinned root, by file)", {NUV, STM, IFX3} <= adv, sorted(adv))
check("...and the kernel's set at the gate carries them, one block below it does not",
      {NUV, STM, IFX3} <= {hashlib.sha256(d).hexdigest() for d in attest_native._ek_roots_blob(G)}
      and not ({NUV, STM, IFX3} & {hashlib.sha256(d).hexdigest() for d in attest_native._ek_roots_blob(G - 1)}))

print("ALL PASS" if not _report.fails else f"{_report.fails} FAILURES")
sys.exit(1 if _report.fails else 0)

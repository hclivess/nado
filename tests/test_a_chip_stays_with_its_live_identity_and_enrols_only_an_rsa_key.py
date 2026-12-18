"""A CHIP STAYS WITH ITS LIVE IDENTITY, AND ENROLS ONLY AN RSA KEY (protocol.py "A CHIP STAYS WITH ITS LIVE IDENTITY, AND
ITS KEY IS RSA", 2026-12-16 audit of the NADO app's chip enrolment).

An endorsement certificate is public and an `ek` binding moves to whoever registers with a proven record for it, so a
record proven for a copied certificate could take a live identity's chip and evict it. Pinned under BOTH rule sets:
  1. below TPM_EK_GUARD_HEIGHT a chip binding moves to another sender as before (history replays);
  2. from it a chip never leaves an identity that is live: renewed inside its lease and not evicted;
  3. it moves once that identity's lease has ended, or once it was evicted — a chip that changed hands waits at most
     one lease; the bound sender's own renewals and the other classes are untouched;
  4. ek_rsa_ok accepts real vendor RSA keys and refuses an EC key, RSA-1024, an even exponent and garbage — and the
     enrolment validation calls it from the gate;
  5. /devbind_lookup keys a statement as consensus does (canonical) and tells the wallet when a chip can move;
  6. the gate takes the generation-keyed shape and is in the gate ledger and doc/reroll.md.
Run: python3 tests/test_a_chip_stays_with_its_live_identity_and_enrols_only_an_rsa_key.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-guard-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import transaction_ops as T, kv_ops, device_attest as DA, block_ops, attest_native
from ops.tpm_aik import ek_rsa_ok

import _harness
_report = _harness.Report()
check = _report.check

ME, HOLDER = "ndo_me", "ndo_holder"
CHIP = "ek:" + "e" * 64
GATE = 800_000
EPOCH = GATE // P.EPOCH_LENGTH
LEASE = P.LEASE_EPOCHS_BY_CLASS["ek"]

# the world: devbind rows, the holder's latest recert epoch and its eviction floor. Signature and chain checks are the
# kernel's (their own tests); this pins the rule around them.
world = {"rows": {}, "recert": {}, "voided": {}, "key": CHIP}
kv_ops.devbind_get = lambda k: world["rows"].get(k)
kv_ops.recert_latest = lambda a: world["recert"].get(a, -1)
kv_ops.lease_of = lambda a, e: LEASE
kv_ops.devevict_voided = lambda a, e: world["voided"].get(a, -1)
T.get_account = lambda a, create_on_error=False: {"devkey": world["key"]} if a in world["recert"] else None
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}
block_ops.get_block_hash_by_number = lambda n: "00" * 32
DA.device_binding_key = lambda dev, maxs, strict=False, canonical=False, **kw: world["key"]  # **kw: device_apps and any later keyword
P.TPM_EK_GUARD_HEIGHT, was = GATE, P.TPM_EK_GUARD_HEIGHT


def register(height, holder_recert=None, voided=-1, key=CHIP, sender=ME, bound_epoch=0):
    """The chip `key` is bound to HOLDER (bound at `bound_epoch`), whose latest recert is `holder_recert`."""
    world.update(rows={key: (HOLDER, bound_epoch, "perm")}, key=key,
                 recert={HOLDER: holder_recert} if holder_recert is not None else {}, voided={HOLDER: voided})
    if sender == HOLDER:
        world["recert"][HOLDER] = holder_recert if holder_recert is not None else -1
    tx = {"sender": sender, "amount": 0, "fee": 0, "max_block": height, "device": {"att": "x"}}
    try:
        T._validate_register(tx, height)
        return "ok"
    except AssertionError as e:
        return str(e)


live = EPOCH - 1                                    # renewed last epoch: live
# 1. below the gate
r = register(GATE - P.EPOCH_LENGTH, holder_recert=live - 1)
check("below the gate a chip moves from a live identity to another sender, as before", r == "ok", r)
# 2. from the gate
r = register(GATE, holder_recert=live)
check("from the gate a chip never leaves an identity that is live", "still live" in r, r)
check("...and the refusal says when it can move", "lease ends" in r, r)
r = register(GATE, holder_recert=EPOCH - LEASE + 1)
check("...even on the last epoch of that identity's lease", "still live" in r, r)
# 3. when it does move
r = register(GATE, holder_recert=EPOCH - LEASE)
check("once the lease has ended the chip moves (a sold or reinstalled PC waits at most one lease)", r == "ok", r)
r = register(GATE, holder_recert=-1)
check("a chip whose identity never renewed moves", r == "ok", r)
r = register(GATE, holder_recert=live, voided=live)
check("a chip whose identity was evicted (its latest recert voided) moves", r == "ok", r)
r = register(GATE, holder_recert=live, voided=live - 1)
check("...but a recert NEWER than the eviction keeps it live", "still live" in r, r)
r = register(GATE, holder_recert=live, sender=HOLDER)
check("the identity the chip backs renews with it, untouched", r == "ok", r)
r = register(GATE, holder_recert=live, key="android-key:" + "c" * 64)
check("other classes keep their own move rules", "still live" not in r, r)
P.TPM_EK_GUARD_HEIGHT = was

# 4. the endorsement key is RSA, >= 2048 bits
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.hazmat.primitives import serialization
spki = lambda k: k.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
for f in ("infineon_optiga_tpm20_rsa_ca064.der", "stsafe_tpm_rsa_intermediate_ca10.der"):
    der = open(os.path.join(ROOT, "tests", "fixtures", "ek", f), "rb").read()
    check(f"a real vendor RSA key is accepted ({f})", ek_rsa_ok(attest_native.ek_public_der(der)))
check("an RSA-2048 key is accepted", ek_rsa_ok(spki(rsa.generate_private_key(65537, 2048))))
check("an EC P-256 key is refused (read as a modulus it is a small number anyone may factor)",
      not ek_rsa_ok(spki(ec.generate_private_key(ec.SECP256R1()))))
check("an RSA-1024 key is refused", not ek_rsa_ok(spki(rsa.generate_private_key(65537, 1024))))
good = spki(rsa.generate_private_key(65537, 2048))
check("an even exponent is refused", not ek_rsa_ok(good[:-3] + b"\x01\x00\x00"))
check("garbage and truncation are refused", not ek_rsa_ok(b"") and not ek_rsa_ok(b"\x30\x03\x02\x01\x00") and not ek_rsa_ok(good[:40]))
src_t = open(os.path.join(ROOT, "ops", "transaction_ops.py")).read()
i = src_t.index("_te.validate_publication(str(ek[\"identity\"]), pub)")
check("the enrolment validation refuses a non-RSA key from the gate",
      "block_height >= TPM_EK_GUARD_HEIGHT" in src_t[i:i + 600] and "ek_rsa_ok(attest_native.ek_public_der(chain[0]))" in src_t[i:i + 900])

# 5. the wallet's lookup
src_n = open(os.path.join(ROOT, "nado.py")).read()
j = src_n.index("async def devbind_lookup(")
look = src_n[j:src_n.index("\nasync def ", j + 10)]
check("/devbind_lookup keys a statement as validation and apply do (canonical)",
      "strict=True, canonical=True," in look and "device_apps=_p.android_device_apps_at(" in look)
check("...and a chip backing a live identity reads as movable only when its lease ends",
      "_p.TPM_EK_GUARD_HEIGHT" in look and "lat + _kv.lease_of(row[0], lat)" in look and "_kv.devevict_voided(row[0], movable)" in look)

# 6. the gate
src = open(os.path.join(ROOT, "protocol.py")).read()
check("TPM_EK_GUARD_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^TPM_EK_GUARD_HEIGHT = (\d+|\(1 << 62\)) if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None)
check("the gate is in the gate ledger and doc/reroll.md",
      "TPM_EK_GUARD_HEIGHT (" in src and "`TPM_EK_GUARD_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md")).read())
_report.done()

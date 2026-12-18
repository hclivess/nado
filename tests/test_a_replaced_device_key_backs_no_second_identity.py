"""A REPLACED DEVICE KEY BACKS NO SECOND IDENTITY (protocol.py, 2026-12-17 audit of the attestation apps).

When an identity registers with a new device key, the old key's devbind row still names it. The NADO app takes over a
passkey binding under its OWN per-app certificate, so both keys stay on one phone: the old one moved to a new sender
evicted the identity's current recert only, and the identity renewed with the app's key — one phone, two identities.
Pinned under BOTH rule sets:
  1. below DEVICE_SUPERSEDED_GUARD_HEIGHT the replaced key moves as before (history replays);
  2. from it a replaced key never backs another sender while its identity is live — the passkey-then-app path and its
     reverse (the app's key left behind when the identity went back to the passkey);
  3. it moves once that identity's lease has ended, or it was evicted; the identity itself renews with it; a key that is
     still its identity's own device moves exactly as before (the move evicts, and that eviction bites);
  4. /devbind_lookup reads the same rule; the gate takes the generation-keyed shape and is in the ledger and reroll.md.
Run: python3 tests/test_a_replaced_device_key_backs_no_second_identity.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-replaced-key-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import transaction_ops as T, kv_ops, device_attest as DA, block_ops

import _harness
_report = _harness.Report()
check = _report.check

A, B = "ndo_a", "ndo_b"
PASSKEY, APP = "android-key:" + "1" * 64, "android-key:" + "2" * 64
GATE = 800_000
EPOCH = GATE // P.EPOCH_LENGTH
LEASE = P.LEASE_EPOCHS_BY_CLASS["android-key"]

# the world: devbind rows, each identity's own device (devkey), latest recert and eviction floor. Signature, chain and
# origin checks are the kernel's and the origin rule's (their own tests); this pins the rule around them.
world = {"rows": {}, "devkey": {}, "recert": {}, "voided": {}, "key": PASSKEY}
kv_ops.devbind_get = lambda k: world["rows"].get(k)
kv_ops.recert_latest = lambda a: world["recert"].get(a, -1)
kv_ops.lease_of = lambda a, e: LEASE
kv_ops.devevict_voided = lambda a, e: world["voided"].get(a, -1)
T.get_account = lambda a, create_on_error=False: {"devkey": world["devkey"][a]} if a in world["devkey"] else None
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}
block_ops.get_block_hash_by_number = lambda n: "00" * 32
DA.device_binding_key = lambda dev, maxs, strict=False, canonical=False, device_apps=(): world["key"]
was = P.DEVICE_SUPERSEDED_GUARD_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT
P.DEVICE_SUPERSEDED_GUARD_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT = GATE, 1 << 62


def register(height, key, sender, a_devkey, a_recert, voided=-1):
    """`key`'s row names A; A's own device is `a_devkey`, last renewed at `a_recert`. `sender` registers with `key`."""
    world.update(rows={key: (A, 0, "lease")}, key=key, devkey={A: a_devkey}, recert={A: a_recert}, voided={A: voided})
    tx = {"sender": sender, "amount": 0, "fee": 0, "max_block": height, "device": {"att": "x"}}
    try:
        T._validate_register(tx, height)
        return "ok"
    except AssertionError as e:
        return str(e)


live = EPOCH - 1
# 1. below the gate: A's passkey key, replaced by the app's, moves to B (and A renews with the app — two identities)
r = register(GATE - P.EPOCH_LENGTH, PASSKEY, B, APP, live - 1)
check("below the gate a replaced key moves to another sender, as before", r == "ok", r)
# 2. from the gate
r = register(GATE, PASSKEY, B, APP, live)
check("from the gate the passkey key A's app key replaced backs no second identity while A is live", "replaced" in r, r)
r = register(GATE, APP, B, PASSKEY, live)
check("...nor the app key A left when it went back to the passkey", "replaced" in r, r)
r = register(GATE, PASSKEY, B, APP, EPOCH - LEASE + 1)
check("...even on the last epoch of A's lease", "replaced" in r, r)
# 3. when it does move
r = register(GATE, PASSKEY, B, APP, EPOCH - LEASE)
check("once A's lease has ended the key moves", r == "ok", r)
r = register(GATE, PASSKEY, B, APP, -1)
check("a key whose identity never renewed moves", r == "ok", r)
r = register(GATE, PASSKEY, B, APP, live, voided=live)
check("a key whose identity was evicted moves", r == "ok", r)
r = register(GATE, PASSKEY, A, APP, live)
check("the identity itself registers with its old key, untouched", r == "ok", r)
r = register(GATE, PASSKEY, B, PASSKEY, live)
check("a key that is still its identity's own device moves as before (the move evicts it, and it holds no other key)",
      r == "ok", r)
P.DEVICE_SUPERSEDED_GUARD_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT = was

# 4. the wallet's lookup and the gate
src_n = open(os.path.join(ROOT, "nado.py")).read()
j = src_n.index("async def devbind_lookup(")
look = src_n[j:src_n.index("\nasync def ", j + 10)]
check("/devbind_lookup reads a replaced key as movable only when its identity's lease ends",
      "_p.DEVICE_SUPERSEDED_GUARD_HEIGHT" in look and "dk_h != key" in look and 'out["replaced"] = True' in look)
src = open(os.path.join(ROOT, "protocol.py")).read()
check("DEVICE_SUPERSEDED_GUARD_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^DEVICE_SUPERSEDED_GUARD_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None)
check("the gate is in the gate ledger and doc/reroll.md",
      "DEVICE_SUPERSEDED_GUARD_HEIGHT (" in src
      and "`DEVICE_SUPERSEDED_GUARD_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md")).read())
_report.done()

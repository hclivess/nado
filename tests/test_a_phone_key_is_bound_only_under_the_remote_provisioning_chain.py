"""A PHONE KEY IS BOUND ONLY UNDER THE REMOTE-PROVISIONING CHAIN (protocol.py "A PHONE KEY IS A REMOTELY PROVISIONED
ONE", 2026-12-17 review of the attestation apps).

Binding reads x5c[1] of an `android-key` statement as the phone's provisioned attestation key; the kernel checks that
the chain reaches a pinned Android root, and nothing checked which CA issued x5c[1]. Measured over the relay's 2,374
stored statements: every bindable one is exactly five certificates — key, Droid CA3 (rotating), one of three Droid CA2,
Key Attestation CA1. Pinned under BOTH rule sets, with the two real statements from the chain:
  1. both real statements (the passkey service's and the NADO app's) have that shape and pass from the gate;
  2. from the gate a chain one certificate short or long, one whose fourth certificate is not a pinned Droid CA2, and one
     ending at another root are all refused, and the reason names remote key provisioning;
  3. below the gate every one of them gets the old verdict, so history replays;
  4. the gate is generation-keyed, in the gate ledger and doc/reroll.md, and the pins are full sha256 hex.
Run: python3 tests/test_a_phone_key_is_bound_only_under_the_remote_provisioning_chain.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-rkp-chain-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import base64, json, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import transaction_ops as T, kv_ops, block_ops, device_attest as DA
import _attest_fixtures as F

import _harness
_report = _harness.Report()
check = _report.check

FIX = os.path.join(ROOT, "tests", "fixtures", "android")
real = {n: json.load(open(os.path.join(FIX, f"{n}_statement.json")))["att"] for n in ("passkey_service", "nado_app")}
att = DA.cbor_decode(DA._b64d(real["nado_app"]), strict=True)
x5c = [bytes(c) for c in att["attStmt"]["x5c"]]


def with_chain(chain):
    a = dict(att, attStmt=dict(att["attStmt"], x5c=chain))
    return {"att": base64.b64encode(F.cbor(a)).decode()}


forged = {
    "a chain one certificate short": with_chain(x5c[:2] + x5c[3:]),
    "a chain one certificate long": with_chain(x5c[:2] + [x5c[2]] + x5c[2:]),
    "a fourth certificate that is no pinned Droid CA2": with_chain(x5c[:3] + [x5c[2], x5c[4]]),
    "a chain ending at another root": with_chain(x5c[:4] + [x5c[3]]),
}

# 1. the real statements
for n in real:
    check(f"the real {n} statement is the remote-provisioning chain",
          DA.android_rkp_chain({"att": real[n]}, P.ANDROID_RKP_ROOT, P.ANDROID_RKP_CA2))
for name, dev in forged.items():
    check(f"the shape check refuses {name}", not DA.android_rkp_chain(dev, P.ANDROID_RKP_ROOT, P.ANDROID_RKP_CA2))
check("a statement that is not android-key, or not CBOR at all, is no such chain",
      not DA.android_rkp_chain({"att": "eA=="}, P.ANDROID_RKP_ROOT, P.ANDROID_RKP_CA2)
      and not DA.android_rkp_chain({}, P.ANDROID_RKP_ROOT, P.ANDROID_RKP_CA2))

# 2-3. through the register rule, under both rule sets. The kernel's signature and chain checks and the origin parse are
# their own tests'; the device is the one the sender already holds, so only this rule decides.
ME = "ndo_me"
K = "android-key:" + "1" * 64
kv_ops.devbind_get = lambda k: (ME, 0, "lease") if k == K else None
kv_ops.recert_latest = lambda a: -1
kv_ops.lease_of = lambda a, e: P.LEASE_EPOCHS_BY_CLASS["android-key"]
kv_ops.devevict_voided = lambda a, e: -1
T.get_account = lambda a, create_on_error=False: {"devkey": K} if a == ME else None
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}
block_ops.get_block_hash_by_number = lambda n: "00" * 32
DA.device_binding_key = lambda dev, maxs, strict=False, canonical=False, device_apps=(): K
DA.android_statement_origin = lambda dev: {"locked": True, "boot": 0, "rot_der": True, "app": "com.nadochain.lease"}   # a genuine phone (one-byte root-of-trust fields, ANDROID_ROT_DER_HEIGHT)
DA.android_key_app = lambda origin, apps: origin["app"]
GATE = 800_040
was = P.ANDROID_RKP_CHAIN_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT, P.ANDROID_APP_SIGNUP_HEIGHT
P.ANDROID_RKP_CHAIN_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT, P.ANDROID_APP_SIGNUP_HEIGHT = GATE, 1, 1


def register(height, device):
    try:
        T._validate_register({"sender": ME, "amount": 0, "fee": 0, "max_block": height, "device": device}, height)
        return "ok"
    except AssertionError as e:
        return str(e)


for n in real:
    r = register(GATE, {"att": real[n]})
    check(f"from the gate the real {n} statement renews its identity", r == "ok", r)
for name, dev in forged.items():
    r = register(GATE, dev)
    check(f"from the gate {name} is refused, naming remote key provisioning", "remote key provisioning" in r, r)
    r = register(GATE - 1, dev)
    check(f"below the gate {name} gets the old verdict", r == "ok", r)
P.ANDROID_RKP_CHAIN_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT, P.ANDROID_APP_SIGNUP_HEIGHT = was

# 4. the gate and the pins
pro = open(os.path.join(ROOT, "protocol.py"), encoding="utf-8").read()
check("ANDROID_RKP_CHAIN_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^ANDROID_RKP_CHAIN_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", pro, re.M) is not None)
check("the gate is in the gate ledger and doc/reroll.md",
      "ANDROID_RKP_CHAIN_HEIGHT (" in pro
      and "`ANDROID_RKP_CHAIN_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md"), encoding="utf-8").read())
hexes = [P.ANDROID_RKP_ROOT, *P.ANDROID_RKP_CA2]
check("the root and the three Droid CA2 pins are full sha256 hex",
      len(P.ANDROID_RKP_CA2) == 3 and all(re.fullmatch(r"[0-9a-f]{64}", h) for h in hexes))
check("the root pin is a root consensus already trusts", P.ANDROID_RKP_ROOT in {
    (r.hex() if isinstance(r, bytes) else r) for r in P.DEVICE_ATTEST_ROOT_FINGERPRINTS})
_report.done()

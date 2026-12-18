"""AN ANDROID IDENTITY NEEDS A LOCKED PHONE AND A PINNED APP (protocol.py "ANDROID: THE PASSKEY SERVICE OR THE NADO APP,
ON A LOCKED PHONE", 2026-12-16).

Before the gate consensus read only the phone's attestation certificate (x5c[1]) from an `android-key` statement, so ANY
app on a phone could mint statements (no tap, any rp) and a phone with an unlocked bootloader attested like a locked one.
Pinned under BOTH rule sets, with real statements from the chain and synthetic chains carrying a hand-built key
description:
  1. the parser reads the hardware-signed key description of real statements: Google's passkey service (block 680108)
     and the NADO app (block 681237), both on locked, verified-boot phones, each naming its pinned signer;
  2. below ANDROID_KEY_ORIGIN_HEIGHT every statement binds as before (history replays) — even an unlocked phone's;
  3. from it a sign-up needs a locked phone, verified boot, and Google's passkey service signed by Google: an unlocked
     or self-signed/unverified phone, an unknown app, an app CALLING ITSELF com.google.android.gms under another signer,
     a mix of signers, and a statement without a key description are all refused;
  4. the NADO app only renews: its key already the sender's, or taking over the sender's OWN live phone binding (the app
     attests under its own per-app key, so its first statement never carries the sign-up's) — no new identity, no move;
  5. the gate takes the generation-keyed shape and is in the gate ledger;
  6. the relay's probe reports the phone's boot state and the wallet tells an unlocked phone why, before any submit, in
     all 17 languages, with the step that makes it eligible (re-lock with the original system).
Run: python3 tests/test_an_android_identity_needs_a_locked_phone_and_a_pinned_app.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-android-origin-")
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
# Synthetic chains here are not the five-certificate remote-provisioning chain; that rule has its own test
# (test_a_phone_key_is_bound_only_under_the_remote_provisioning_chain.py), so it is held off for this one.
P.ANDROID_RKP_CHAIN_HEIGHT = 1 << 62
# ...and so is the phone-id key (test_one_phone_backs_one_identity_in_every_profile.py): these statements carry no client data
P.ANDROID_APP_DEVICE_HEIGHT = 1 << 62
from ops import transaction_ops as T, kv_ops, block_ops
from ops.device_attest import android_statement_origin, android_key_app, device_binding_key
import _attest_fixtures as F

import _harness
_report = _harness.Report()
check = _report.check

GMS, NADO = P.ANDROID_KEY_APPS[0], P.ANDROID_KEY_APPS[1]
FIX = os.path.join(ROOT, "tests", "fixtures", "android")
real = {n: json.load(open(os.path.join(FIX, f"{n}_statement.json")))["att"] for n in ("passkey_service", "nado_app")}

# 1. real statements from the chain
o = android_statement_origin({"att": real["passkey_service"]})
check("a real passkey-service statement reads as Google Play services on a locked, verified-boot phone",
      "com.google.android.gms" in o["packages"] and o["locked"] and o["boot"] == 0, o)
check("...and its signer is the pinned Google certificate", android_key_app(o, P.ANDROID_KEY_APPS) == GMS[0], o["digests"])
o = android_statement_origin({"att": real["nado_app"]})
check("a real NADO-app statement names com.nadochain.lease, signed by the pinned NADO certificate",
      android_key_app(o, P.ANDROID_KEY_APPS) == NADO[0] and o["locked"] and o["boot"] == 0, o)


# synthetic chains: root -> attestation certificate (short-lived, as remote key provisioning issues) -> credential leaf
def tlv(tag: bytes, body: bytes) -> bytes:
    n = len(body)
    ln = bytes([n]) if n < 128 else (bytes([0x81, n]) if n < 256 else bytes([0x82]) + n.to_bytes(2, "big"))
    return tag + ln + body


def ctx(n: int, body: bytes) -> bytes:                  # [n] EXPLICIT, high-tag-number form as KeyMint writes it
    return tlv(bytes([0xBF, 0x80 | (n >> 7), n & 0x7F]), body)


SEQ, SET, OCT, INT, ENUM, BOOL = (lambda b, t=t: tlv(bytes([t]), b) for t in (0x30, 0x31, 0x04, 0x02, 0x0A, 0x01))


def key_description(packages, digests, locked=True, boot=0, with_rot=True):
    app = SEQ(SET(b"".join(SEQ(OCT(p.encode()) + INT(b"\x01")) for p in packages)) +
              SET(b"".join(OCT(bytes.fromhex(d)) for d in digests)))
    sw = ctx(709, OCT(app))
    hw = ctx(704, SEQ(OCT(b"\x11" * 32) + BOOL(b"\xff" if locked else b"\x00") + ENUM(bytes([boot])) + OCT(b"\x22" * 32))) \
        if with_rot else b""
    return SEQ(INT(b"\x04") + ENUM(b"\x01") + INT(b"\x04") + ENUM(b"\x01") + OCT(b"\x33" * 32) + OCT(b"") + SEQ(sw) + SEQ(hw))


F.self_signed("aroot", "/CN=test android root")
n_chain = [0]


def statement(packages, digests, phone="p1", ext=True, **kw):
    """A statement whose binding key is the phone's (x5c[1] made once per `phone`), its leaf carrying the description."""
    if not os.path.exists(os.path.join(F.D, f"{phone}.pem")):
        F.signed(phone, f"/O=TEE/CN={phone}", "aroot", ca_flag=True, days="30")
    n_chain[0] += 1
    leaf = f"leaf{n_chain[0]}"
    conf = f"1.3.6.1.4.1.11129.2.1.17=DER:{key_description(packages, digests, **kw).hex()}\n" if ext else None
    F.signed(leaf, "/CN=Android Keystore Key", phone, ext_conf=conf)
    att = F.cbor({"fmt": "android-key", "attStmt": {"alg": -7, "sig": b"\x00", "x5c": [F.der(leaf), F.der(phone), F.der("aroot")]},
                  "authData": b"\x00" * 37})
    return {"att": base64.b64encode(att).decode()}


passkey = lambda **kw: statement(["com.google.android.gsf", GMS[0]], [GMS[1]], **kw)
nado_app = lambda **kw: statement([NADO[0]], [NADO[1]], **kw)

ME, OTHER = "ndo_me", "ndo_other"
world = {"rows": {}, "accts": {}}
kv_ops.devbind_get = lambda k: world["rows"].get(k)
kv_ops.recert_latest = lambda a: -1
T.get_account = lambda a, create_on_error=False: world["accts"].get(a)
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}        # the kernel's own (signature, chain to a pinned root)
block_ops.get_block_hash_by_number = lambda n: "00" * 32
GATE = 800_000
P.ANDROID_KEY_ORIGIN_HEIGHT, was = GATE, P.ANDROID_KEY_ORIGIN_HEIGHT
# these are the origin gate's own rules, the ones that held until ANDROID_APP_SIGNUP_HEIGHT (from it the NADO app signs
# phones up and the passkey only renews — tests/test_a_phone_signs_up_with_the_nado_app_and_the_passkey_only_renews.py)
P.ANDROID_APP_SIGNUP_HEIGHT, was_signup = 1 << 62, P.ANDROID_APP_SIGNUP_HEIGHT


def register(height, device, bound_to=None, sender=ME, own=None):
    """bound_to: who the statement's own key is bound to. own: (devkey, bound sender) of the sender's account."""
    key = device_binding_key(device, P.DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True)
    world.update(rows={key: (bound_to, 0, "lease")} if bound_to else {}, accts={bound_to: {"devkey": key}} if bound_to else {})
    if own:
        world["rows"][own[0]] = (own[1], 0, "lease")
        world["accts"][sender] = {"devkey": own[0]}
    try:
        T._validate_register({"sender": sender, "amount": 0, "fee": 0, "max_block": height, "device": device}, height)
        return "ok"
    except AssertionError as e:
        return str(e)


unlocked, unverified = passkey(locked=False, boot=2), passkey(boot=1)
stranger = statement(["com.example.farm"], ["ab" * 32])
impostor = statement([GMS[0]], ["ab" * 32])
mixed = statement([GMS[0], "com.example.farm"], [GMS[1], "ab" * 32])
bare = statement([GMS[0]], [GMS[1]], ext=False)

# 2. below the gate: the old verdicts
for name, dev in (("an unlocked phone", unlocked), ("an unknown app", stranger), ("the NADO app on a fresh account", nado_app())):
    r = register(GATE - 1, dev)
    check(f"below the gate {name} binds as before", r == "ok", r)

# 3. from the gate
r = register(GATE, passkey())
check("from the gate a locked, verified-boot phone signs up through the passkey service", r == "ok", r)
r = register(GATE, unlocked)
check("an unlocked phone is refused, and the reason says so", "locked bootloader" in r, r)
r = register(GATE, unverified)
check("a phone booting a self-signed system is refused", "locked bootloader" in r, r)
r = register(GATE, stranger)
check("a statement minted by any other app is refused", "passkey service or the NADO app" in r, r)
r = register(GATE, impostor)
check("an app calling itself com.google.android.gms under another signer is refused", "passkey service or the NADO app" in r, r)
r = register(GATE, mixed)
check("a statement listing a second signer beside Google's is refused", "passkey service or the NADO app" in r, r)
r = register(GATE, bare)
check("a statement without a key description is refused", "key description" in r, r)
r = register(GATE, passkey(phone="p2"), bound_to=ME)
check("the passkey service renews its own phone's identity", r == "ok", r)

# 4. the NADO app renews and does nothing else
r = register(GATE, nado_app(phone="p3"), bound_to=ME)
check("the NADO app renews the identity its phone already holds", r == "ok", r)
r = register(GATE, nado_app(phone="p4"))
check("the NADO app makes no new identity", "renews the identity this phone already holds" in r, r)
r = register(GATE, nado_app(phone="p5"), bound_to=OTHER)
check("the NADO app moves no phone from another identity", "renews the identity this phone already holds" in r, r)
PHONE = "android-key:" + "c" * 64
r = register(GATE, nado_app(phone="p7"), own=(PHONE, ME))
check("the NADO app's first statement takes over the sender's own phone binding (its key is per app)", r == "ok", r)
r = register(GATE, nado_app(phone="p8"), own=(PHONE, OTHER))
check("...but not a binding that has since moved to another identity", "renews the identity this phone already holds" in r, r)
r = register(GATE, nado_app(phone="p9"), own=("ek:" + "e" * 64, ME))
check("...and a PC chip identity is not a phone identity", "renews the identity this phone already holds" in r, r)
r = register(GATE, nado_app(phone="p6", locked=False, boot=2), bound_to=ME)
check("...and on an unlocked phone it renews nothing", "locked bootloader" in r, r)

# 4b. from ANDROID_APP_SIGNUP_HEIGHT the NADO app is the sign-up path, so the operator's warning lands here: "people can
# recompile our app and have 100 of them". A rebuild is signed by someone else's key, and a locked phone reports the
# signer the OS verified — the pin is (package, signer), never the package name alone.
P.ANDROID_APP_SIGNUP_HEIGHT = GATE
r = register(GATE, nado_app(phone="q1"))
check("from the sign-up height the genuine NADO app signs a newcomer up", r == "ok", r)
r = register(GATE, statement([NADO[0]], ["ab" * 32], phone="q2"))
check("a recompiled NADO app (its package name, another signer) is refused", "passkey service or the NADO app" in r, r)
r = register(GATE, statement([NADO[0], "com.example.farm"], [NADO[1], "ab" * 32], phone="q3"))
check("...and so is one sharing a signer group with another app", "passkey service or the NADO app" in r, r)
r = register(GATE, nado_app(phone="q4", locked=False, boot=2))
check("...and the genuine app on an unlocked phone (where the OS could lie about the signer) signs nobody up",
      "locked bootloader" in r, r)
r = register(GATE, nado_app(phone="q5", boot=1))
check("...nor on a phone booting a self-signed system", "locked bootloader" in r, r)
P.ANDROID_KEY_ORIGIN_HEIGHT, P.ANDROID_APP_SIGNUP_HEIGHT = was, was_signup

# 5. the gate
src = open(os.path.join(ROOT, "protocol.py")).read()
check("ANDROID_KEY_ORIGIN_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^ANDROID_KEY_ORIGIN_HEIGHT = (\d+|\(1 << 62\)) if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None)
check("the gate is in the gate ledger and doc/reroll.md",
      "ANDROID_KEY_ORIGIN_HEIGHT (" in src and "`ANDROID_KEY_ORIGIN_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md")).read())

# 6. the probe and the wallet
from ops.device_attest import parse_attestation
cdj = base64.b64encode(b"{}").decode()
check("the probe reports an unlocked phone's boot state", parse_attestation(unlocked["att"], cdj)["android_origin"]["locked"] is False)
check("...and a locked phone's, from a real statement", parse_attestation(real["passkey_service"], cdj)["android_origin"]["locked"] is True)
js = open(os.path.join(ROOT, "static", "interface.js"), encoding="utf-8").read()
check("the wallet stops an unlocked phone at the pre-flight with its own hint",
      'st.reason = "unlocked"' in js and 's.android_origin.locked && s.android_origin.boot === 0' in js and '"device.hint.unlocked"' in js)
L = json.load(open(os.path.join(ROOT, "static", "i18n", "device.json"), encoding="utf-8"))
check("the hint is in all 17 languages", len(L) == 17 and all(L[l].get("device.hint.unlocked") for l in L))
_report.done()

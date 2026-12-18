"""ONE PHONE BACKS ONE IDENTITY, IN EVERY PROFILE (protocol.py "ONE PHONE, ONE IDENTITY, IN EVERY PROFILE").

A phone's attestation certificate (x5c[1]) is assigned per calling app UID, so before the gate a work profile, a secure
folder, a dual-app space, a second user or a reinstall each held a certificate of its own, and the NADO app in each could
back an identity of its own. From ANDROID_APP_DEVICE_HEIGHT a NADO-app statement binds on the phone id its client data
carries — the app's Android ID, hashed (Device.dev), which is one per phone in the main user and survives a reinstall —
from the main user only. The client data is what the phone's hardware signed (its sha256 is the attestation challenge)
and the app is pinned on a locked, verified-boot phone, so the fields are the app's own word. Pinned under BOTH rule sets:
  1. below the gate every statement keeps its certificate key (history replays), and the rule set is empty;
  2. from it two statements of one phone — two profiles, two certificates — share ONE key, and it is the key the app's
     shipped Java computes (Phone.deviceKey, run on this JVM by apps/nado-android/test/RenewTool.java);
  3. so the second profile backs no second identity: refused at validation, and in one block by the uniqueness keys;
  4. a statement from another phone user, from an app older than the rule, with a repeated field or a malformed id is
     refused with the reason its owner reads; Google's passkey service is untouched (it signs nobody up);
  5. a renewing phone moves onto its phone key with no tap — the renew key accepts the first such statement while its
     certificate is still the bound one — and moves nothing else;
  6. the app tells an owner in a work profile where to open it, in all 17 languages;
  7. the gate is generation-keyed and in the ledger.
Run: python3 tests/test_one_phone_backs_one_identity_in_every_profile.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-one-phone-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import base64, hashlib, json, pwd, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
P.ANDROID_RKP_CHAIN_HEIGHT = 1 << 62        # synthetic chains are not the five-certificate RKP chain (its own test)
from ops import transaction_ops as T, kv_ops, block_ops
from ops.device_attest import device_binding_key, android_app_device, ANDROID_DEVICE_DOMAIN
import _attest_fixtures as F

import _harness
_report = _harness.Report()
check = _report.check

GMS, NADO = P.ANDROID_KEY_APPS[0], P.ANDROID_KEY_APPS[1]
GATE = 800_000
was = P.ANDROID_APP_DEVICE_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT, P.ANDROID_APP_SIGNUP_HEIGHT
P.ANDROID_APP_DEVICE_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT, P.ANDROID_APP_SIGNUP_HEIGHT = GATE, 1, 1


# ---- the Keystore's part: a key description in a leaf under a per-profile attestation certificate ------------------
def tlv(tag: bytes, body: bytes) -> bytes:
    n = len(body)
    ln = bytes([n]) if n < 128 else (bytes([0x81, n]) if n < 256 else bytes([0x82]) + n.to_bytes(2, "big"))
    return tag + ln + body


def ctx(n: int, body: bytes) -> bytes:
    return tlv(bytes([0xBF, 0x80 | (n >> 7), n & 0x7F]), body)


SEQ, SET, OCT, INT, ENUM, BOOL = (lambda b, t=t: tlv(bytes([t]), b) for t in (0x30, 0x31, 0x04, 0x02, 0x0A, 0x01))


def key_description(packages, digests):
    app = SEQ(SET(b"".join(SEQ(OCT(p.encode()) + INT(b"\x01")) for p in packages)) +
              SET(b"".join(OCT(bytes.fromhex(d)) for d in digests)))
    hw = ctx(704, SEQ(OCT(b"\x11" * 32) + BOOL(b"\xff") + ENUM(b"\x00") + OCT(b"\x22" * 32)))
    return SEQ(INT(b"\x04") + ENUM(b"\x01") + INT(b"\x04") + ENUM(b"\x01") + OCT(b"\x33" * 32) + OCT(b"") +
               SEQ(ctx(709, OCT(app))) + SEQ(hw))


F.self_signed("aroot", "/CN=test android root")
n_leaf = [0]


def statement(app, profile, cdj=None):
    """One statement of `app` (a pinned (package, signer)) from the phone profile `profile` (its own x5c[1])."""
    if not os.path.exists(os.path.join(F.D, f"{profile}.pem")):
        F.signed(profile, f"/O=TEE/CN={profile}", "aroot", ca_flag=True, days="30")
    n_leaf[0] += 1
    leaf = f"leaf{n_leaf[0]}"
    F.signed(leaf, "/CN=Android Keystore Key", profile,
             ext_conf=f"1.3.6.1.4.1.11129.2.1.17=DER:{key_description([app[0]], [app[1]]).hex()}\n")
    att = F.cbor({"fmt": "android-key", "attStmt": {"alg": -7, "sig": b"\x00", "x5c": [F.der(leaf), F.der(profile), F.der("aroot")]},
                  "authData": b"\x00" * 37})
    d = {"att": base64.b64encode(att).decode()}
    if cdj is not None:
        d["cdj"] = base64.b64encode(cdj if isinstance(cdj, bytes) else cdj.encode()).decode()
    return d


# ---- the app's part, from its shipped Java -----------------------------------------------------------------------
APP = os.path.join(ROOT, "apps", "nado-android")
JARS = os.environ.get("NADO_ANDROID_JARS") or os.path.join(pwd.getpwuid(os.getuid()).pw_dir, ".nado-android")
CP = [os.path.join(JARS, "json.jar"), os.path.join(JARS, "bcprov-jdk18on-1.80.jar")]
HOME = os.environ["HOME"]


def java(*ops):
    cls = os.path.join(HOME, "cls")
    if not os.path.isdir(cls):
        srcs = [os.path.join(APP, "src", "com", "nadochain", "lease", f + ".java") for f in ("Sig", "Tx", "Phone", "Renew")]
        r = subprocess.run(["javac", "--release", "8", "-nowarn", "-cp", ":".join(CP), "-d", cls, *srcs,
                            os.path.join(APP, "test", "RenewTool.java")], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr[-1500:]
    inp, out = os.path.join(HOME, "in.json"), os.path.join(HOME, "out.json")
    json.dump({"ops": list(ops)}, open(inp, "w"))
    r = subprocess.run(["java", "-cp", ":".join([cls] + CP), "RenewTool", inp, out], capture_output=True, text=True, timeout=300)
    assert r.returncode == 0, r.stderr[-1500:]
    res = json.load(open(out))
    assert all("error" not in x for x in res), res
    return [x["ok"] for x in res]


def client_data(android_id, user=0):
    return {"op": "client_data", "chain_id": "betanet", "sender": "ndo_me", "anchor": "00" * 32, "max_block": GATE,
            "android_id": android_id, "user": user}


A, B, B10 = java(client_data("a1b2c3d4e5f60718"), client_data("0f1e2d3c4b5a6978"), client_data("a1b2c3d4e5f60718", user=10))
cdj_a, cdj_b, cdj_work = (base64.b64decode(x["cdj"]).decode() for x in (A, B, B10))
cert = lambda dev: device_binding_key(dev, P.DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True)
at = lambda dev, h: device_binding_key(dev, P.DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True,
                                       device_apps=P.android_device_apps_at(h))

main_a = statement(NADO, "phoneA-main", cdj_a)
work_a = statement(NADO, "phoneA-work", cdj_a)        # another profile's certificate, the same phone id
reinst_a = statement(NADO, "phoneA-again", cdj_a)     # a reinstall: a new certificate, the Android ID kept
main_b = statement(NADO, "phoneB-main", cdj_b)

# 1. below the gate
check("below the gate the rule set is empty", P.android_device_apps_at(GATE - 1) == ())
check("...and every statement keeps its certificate key (history replays)",
      at(main_a, GATE - 1) == cert(main_a) and at(work_a, GATE - 1) == cert(work_a) != cert(main_a))
check("from the gate the rule names the NADO app only (the passkey service keeps its certificate key)",
      P.android_device_apps_at(GATE) == (NADO,) and P.android_device_apps_at(None) == (NADO,))

# 2. one phone, one key
k = at(main_a, GATE)
check("from the gate a NADO-app statement binds on its phone id", k == "android-key:" + hashlib.sha256(
      ANDROID_DEVICE_DOMAIN + bytes.fromhex(A["dev"])).hexdigest() and k != cert(main_a), (k, A["dev"]))
check("two profiles of one phone, and a reinstall, share that one key", at(work_a, GATE) == k == at(reinst_a, GATE))
check("another phone has another key", at(main_b, GATE) != k)
check("the key is the one the app's own Java computes (Phone.deviceKey)", k == A["device_key"], (k, A["device_key"]))
check("...from the id the app writes (Phone.deviceId over the Android ID)",
      android_app_device(main_a) == A["dev"] == hashlib.sha256(b"nado-android-id:a1b2c3d4e5f60718").hexdigest())
check("the app's client data names the main user and the id",
      json.loads(cdj_a)["user"] == 0 and json.loads(cdj_a)["dev"] == A["dev"] and json.loads(cdj_work)["user"] == 10)

# 3. the second profile backs no second identity
ME, OTHER = "ndo_me", "ndo_other"
world = {"rows": {}, "accts": {}}
kv_ops.devbind_get = lambda key: world["rows"].get(key)
kv_ops.recert_latest = lambda a: -1
T.get_account = lambda a, create_on_error=False: world["accts"].get(a)
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}        # the kernel's own (signature, challenge, root)
block_ops.get_block_hash_by_number = lambda n: "00" * 32


def register(height, device, rows=(), sender=ME, devkey=None):
    world["rows"] = {key: (who, 0, "lease") for key, who in rows}
    world["accts"] = {who: {"devkey": key} for key, who in rows}
    if devkey:
        world["accts"][sender] = {"devkey": devkey}
    try:
        T._validate_register({"sender": sender, "amount": 0, "fee": 0, "max_block": height, "device": device}, height)
        return "ok"
    except AssertionError as e:
        return str(e)


r = register(GATE - 1, work_a, rows=[(cert(main_a), OTHER)])
check("below the gate a work profile signs a second identity up (the hole, kept for replay)", r == "ok", r)
r = register(GATE, main_a)
check("from the gate the NADO app signs a phone up from its main profile", r == "ok", r)
# a phone that binds again MOVES its one row (the earlier identity is evicted in that block: test_one_device_one_identity),
# so what a second profile can do is take the phone's identity slot, never add one: it presents the SAME key
r = register(GATE, work_a, rows=[(k, OTHER)])
check("a second profile of a bound phone presents the phone's one key, so its bind is a move, not a second identity",
      r == "ok" and at(work_a, GATE) == k and k in world["rows"], r)
r = register(GATE, reinst_a, rows=[(k, OTHER)])
check("...and so does a reinstall", r == "ok" and at(reinst_a, GATE) == k, r)
r = register(GATE, reinst_a, rows=[(k, ME)])
check("the phone's own identity renews from a reinstall", r == "ok", r)
tx = lambda s, d: {"sender": s, "recipient": "register", "amount": 0, "fee": 0, "max_block": GATE, "device": d}
try:
    T.assert_unique_reserved([tx(ME, main_a), tx(OTHER, work_a)])
    check("two profiles of one phone, two senders, one block -> refused", False)
except ValueError as e:
    check("two profiles of one phone, two senders, one block -> refused", "devbind" in str(e), e)
try:
    T.assert_unique_reserved([tx(ME, main_a), tx(OTHER, main_b)])
    check("two phones in one block are two devices", True)
except ValueError as e:
    check("two phones in one block are two devices", False, e)

# 4. what is refused, and why
r = register(GATE, statement(NADO, "phoneA-work", cdj_work))
check("a statement from another phone user (a work profile, a secure folder) is refused, saying where to open the app",
      "main profile" in r, r)
old = json.dumps({"type": "webauthn.create", "challenge": "x", "origin": "android:apk-key-hash:x"})
for name, dev in (("no client data", statement(NADO, "o1")), ("client data without the id", statement(NADO, "o2", old)),
                  ("client data without the user", statement(NADO, "o3", json.dumps({"dev": A["dev"]})))):
    r = register(GATE, dev)
    check(f"an older app's statement ({name}) is refused, saying to update", "older than the chain's phone rule" in r, r)
for name, body in (("a repeated field", cdj_a[:-1] + ',"dev":"' + B["dev"] + '"}'),
                   ("an id in capitals", cdj_a.replace(A["dev"], A["dev"].upper())),
                   ("a short id", cdj_a.replace(A["dev"], A["dev"][:62])),
                   ("user true", cdj_a.replace('"user":0', '"user":true')),
                   ("user 0.0", cdj_a.replace('"user":0', '"user":0.0')),
                   ("not JSON", b"\xff\xfe"), ("a list", "[1]"), ("nested deep", "[" * 5000 + "]" * 5000)):
    r = register(GATE, statement(NADO, "bad", body))
    check(f"client data with {name} is refused", r != "ok" and r.startswith("register:"), r)
gms = statement(GMS, "phoneA-gms")
check("Google's passkey service keeps its certificate key", at(gms, GATE) == cert(gms))

# 5. the renew key moves a phone onto its phone key, and nothing else
TX = lambda d: {"sender": ME, "data": "", "max_block": GATE, "device": d}


def scope(devkey, owner, d):
    world["rows"] = {devkey: (owner, 0, "lease")}
    try:
        T.renew_scope(TX(d), {"devkey": devkey})
        return "ok"
    except AssertionError as e:
        return str(e)


r = scope(cert(main_a), ME, main_a)
check("an identity bound to this profile's certificate renews onto the phone key with no tap", r == "ok", r)
r = scope(k, ME, reinst_a)
check("...and once there renews from any certificate of the same phone", r == "ok", r)
# the renew key never moves a phone: its statement is the bound one or nothing
r = scope(cert(main_b), ME, main_a)
check("the renew key moves no identity onto another phone", "renews only the device" in r, r)
r = scope(cert(work_a), ME, main_a)
check("...nor onto this phone from another profile's binding", "renews only the device" in r, r)
r = scope(at(main_b, GATE), ME, main_a)
check("...nor from another phone's key", "renews only the device" in r, r)
s = java({"op": "is_bound", "devkey": k, "cert_key": cert(main_a), "dev": A["dev"]},
         {"op": "is_bound", "devkey": cert(main_a), "cert_key": cert(main_a), "dev": A["dev"]},
         {"op": "is_bound", "devkey": at(main_b, GATE), "cert_key": cert(main_a), "dev": A["dev"]})
check("the app reads itself as bound under either key, and not under another phone's (Auto.bound)",
      [x["bound"] for x in s] == [True, True, False], s)

P.ANDROID_APP_DEVICE_HEIGHT, P.ANDROID_KEY_ORIGIN_HEIGHT, P.ANDROID_APP_SIGNUP_HEIGHT = was

# 6. the app, in a profile
src = {f: open(os.path.join(APP, "src", "com", "nadochain", "lease", f + ".java"), encoding="utf-8").read()
       for f in ("Auto", "Device", "MainActivity", "Phone")}
check("the app builds no statement outside the main user", "if (!Device.mainUser(c)) return null" in src["Auto"]
      and "isSystemUser()" in src["Device"] and "Process.myUid() / 100000" in src["Device"], src["Device"][:200])
check("...and tells its owner where to open it", "R.string.mainProfile" in src["Auto"] and "R.string.mainProfile" in src["MainActivity"])
tables = json.load(open(os.path.join(ROOT, "apps", "nado-tray", "i18n.json"), encoding="utf-8"))
check("in all 17 languages", len(tables) == 17 and all(t.get("mainProfile") for t in tables.values()),
      [l for l, t in tables.items() if not t.get("mainProfile")])
check("each its own translation", len({t["mainProfile"] for t in tables.values()}) == 17)
# a rule the served app does not follow does not exist for its users: the build that writes the fields has its own version,
# and an older app is told by the node's refusal (shown in its notification) to update
man = open(os.path.join(APP, "AndroidManifest.xml"), encoding="utf-8").read()
vc = re.search(r'android:versionCode="(\d+)" android:versionName="([\d.]+)"', man)
check("the phone rule ships as phone app 1.3.7 (versionCode 16) or later", vc and int(vc.group(1)) >= 16, vc and vc.groups())

# 7. the gate
pro = open(os.path.join(ROOT, "protocol.py"), encoding="utf-8").read()
check("ANDROID_APP_DEVICE_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^ANDROID_APP_DEVICE_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", pro, re.M) is not None)
check("...an epoch start", P.ANDROID_APP_DEVICE_HEIGHT % P.EPOCH_LENGTH == 0, P.ANDROID_APP_DEVICE_HEIGHT)
check("...in the gate ledger and doc/reroll.md", "ANDROID_APP_DEVICE_HEIGHT (" in pro
      and "`ANDROID_APP_DEVICE_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md"), encoding="utf-8").read())
nd = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
look = nd[nd.index("async def devbind_lookup("):nd.index("# --- TPM ENROLMENT")]
check("the relay's lookup reads the key the chain binds (client data included, at the next height)",
      '"cdj": cdj' in look and "android_device_apps_at(" in look)

kv_ops.close_all()
_report.done("ALL PASS — one phone backs one identity, in every profile")

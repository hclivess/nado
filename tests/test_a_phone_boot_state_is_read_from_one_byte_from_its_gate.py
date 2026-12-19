"""A PHONE'S BOOT STATE IS READ FROM ONE BYTE (protocol.py, ANDROID_ROT_DER_HEIGHT).

ops/device_attest.android_key_origin read the hardware root of trust's deviceLocked as "not b'\\x00'" and its
verifiedBootState as a big-endian integer of any length, so an EMPTY boolean or a zero-padded one (00 00) counted as a
LOCKED phone and an empty boot state as VERIFIED (2026-12-19 attestation review). The kernel never reads the root of
trust, so that reader is the only check. Pinned under BOTH rule sets:
  1. android_key_origin flags (rot_der False) an empty or two-byte lock field and an empty or two-byte boot field, and
     still reads them as before (locked, verified) — the flag, not a changed reading, is what the gate refuses;
  2. a one-byte locked/verified leaf is rot_der True;
  3. below ANDROID_ROT_DER_HEIGHT each malformed statement keeps its old verdict (history replays);
  4. from the height each is refused with a reason naming the cause, while an ordinary locked phone still signs up,
     and an honestly UNLOCKED one is still refused for being unlocked;
  5. the gate is generation-keyed, 1 on the next chain, in the ledger, doc/reroll.md, and the regression site names it.
Run: python3 tests/test_a_phone_boot_state_is_read_from_one_byte_from_its_gate.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-android-rot-der-")
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import base64, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
P.ANDROID_RKP_CHAIN_HEIGHT = 1 << 62        # synthetic chains are not the five-certificate RKP chain (its own test)
P.ANDROID_APP_DEVICE_HEIGHT = 1 << 62       # ...and carry no client data (test_one_phone_backs_one_identity_in_every_profile.py)
P.ANDROID_APP_SIGNUP_HEIGHT = 1 << 62       # the passkey service signs up here, as before the app-only rule
from ops import transaction_ops as T, kv_ops, block_ops
from ops.device_attest import android_statement_origin, device_binding_key
import _attest_fixtures as F

import _harness
_report = _harness.Report()
check = _report.check


def tlv(tag: bytes, body: bytes) -> bytes:
    n = len(body)
    ln = bytes([n]) if n < 128 else (bytes([0x81, n]) if n < 256 else bytes([0x82]) + n.to_bytes(2, "big"))
    return tag + ln + body


def ctx(n: int, body: bytes) -> bytes:
    return tlv(bytes([0xBF, 0x80 | (n >> 7), n & 0x7F]), body)


SEQ, SET, OCT, INT, ENUM, BOOL = (lambda b, t=t: tlv(bytes([t]), b) for t in (0x30, 0x31, 0x04, 0x02, 0x0A, 0x01))
KD_OID = bytes.fromhex("060a2b06010401d679020111")      # 1.3.6.1.4.1.11129.2.1.17


def key_description(packages, digests, locked=True, boot=0, lock_raw=None, boot_raw=None):
    app = SEQ(SET(b"".join(SEQ(OCT(p.encode()) + INT(b"\x01")) for p in packages)) +
              SET(b"".join(OCT(bytes.fromhex(d)) for d in digests)))
    hw = ctx(704, SEQ(OCT(b"\x11" * 32) + BOOL(lock_raw if lock_raw is not None else (b"\xff" if locked else b"\x00")) +
                       ENUM(boot_raw if boot_raw is not None else bytes([boot])) + OCT(b"\x22" * 32)))
    return SEQ(INT(b"\x04") + ENUM(b"\x01") + INT(b"\x04") + ENUM(b"\x01") + OCT(b"\x33" * 32) + OCT(b"") +
               SEQ(ctx(709, OCT(app))) + SEQ(hw))


GMS = P.ANDROID_KEY_APPS[0]
F.self_signed("aroot", "/CN=test android root")
n_leaf = [0]


def statement(**kd):
    n_leaf[0] += 1
    phone, leaf = f"p{n_leaf[0]}", f"leaf{n_leaf[0]}"
    F.signed(phone, f"/O=TEE/CN={phone}", "aroot", ca_flag=True, days="30")
    desc = key_description(["com.google.android.gsf", GMS[0]], [GMS[1]], **kd)
    F.signed(leaf, "/CN=Android Keystore Key", phone, ext_conf=f"1.3.6.1.4.1.11129.2.1.17=DER:{desc.hex()}\n")
    att = F.cbor({"fmt": "android-key", "attStmt": {"alg": -7, "sig": b"\x00",
                                                    "x5c": [F.der(leaf), F.der(phone), F.der("aroot")]},
                  "authData": b"\x00" * 37})
    return {"att": base64.b64encode(att).decode()}


plain = statement()
unlocked = statement(locked=False, boot=2)
bad = {"an empty lock field": statement(lock_raw=b""),
       "a zero-padded lock field (00 00)": statement(lock_raw=b"\x00\x00"),
       "an empty boot state": statement(boot_raw=b""),
       "a zero-padded boot state (00 00)": statement(boot_raw=b"\x00\x00")}

# 1-2. the reader
o = android_statement_origin(plain)
check("a one-byte locked, verified-boot leaf is rot_der", o.get("rot_der") is True and o["locked"] and o["boot"] == 0, o)
for name, st in bad.items():
    o = android_statement_origin(st)
    check(f"{name} is flagged (rot_der False) and still reads locked + verified as before",
          o.get("rot_der") is False and o["locked"] is True and o["boot"] == 0, o)

world = {"rows": {}, "accts": {}}
kv_ops.devbind_get = lambda k: world["rows"].get(k)
kv_ops.recert_latest = lambda a: -1
T.get_account = lambda a, create_on_error=False: world["accts"].get(a)
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}
block_ops.get_block_hash_by_number = lambda n: "00" * 32
GATE = 900_000
P.ANDROID_KEY_ORIGIN_HEIGHT = 1
P.ANDROID_ROT_DER_HEIGHT, live = GATE, P.ANDROID_ROT_DER_HEIGHT


def register(height, device):
    device_binding_key(device, P.DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True)
    world.update(rows={}, accts={})
    try:
        T._validate_register({"sender": "ndo_me", "amount": 0, "fee": 0, "max_block": height, "device": device}, height)
        return "ok"
    except AssertionError as e:
        return str(e)


# 3. below the gate: the old verdict — each malformed field read as locked + verified, so it binds
for name, st in bad.items():
    r = register(GATE - 1, st)
    check(f"below the gate {name} keeps its old verdict", r == "ok", r)
# 4. from the gate
for name, st in bad.items():
    r = register(GATE, st)
    check(f"from the gate {name} is refused, and the reason says so", "malformed form" in r, r)
r = register(GATE, plain)
check("...while an ordinary locked phone still signs up", r == "ok", r)
r = register(GATE, unlocked)
check("...and an honestly unlocked phone is still refused for being unlocked", "unlocked" in r and "malformed" not in r, r)
P.ANDROID_ROT_DER_HEIGHT = live

# 5. the gate's shape, ledger and regression sites
src = open(os.path.join(ROOT, "protocol.py"), encoding="utf-8").read()
check("ANDROID_ROT_DER_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^ANDROID_ROT_DER_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None)
check("...in the gate ledger and doc/reroll.md", "ANDROID_ROT_DER_HEIGHT (" in src and
      "`ANDROID_ROT_DER_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md"), encoding="utf-8").read())
da = open(os.path.join(ROOT, "ops", "device_attest.py"), encoding="utf-8").read()
check("android_key_origin names the invariant at the reading", "ANDROID_ROT_DER_HEIGHT" in da)

_report.done()

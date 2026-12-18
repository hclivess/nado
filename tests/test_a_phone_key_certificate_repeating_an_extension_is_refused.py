"""A PHONE KEY CERTIFICATE REPEATING AN EXTENSION IS REFUSED (protocol.py "ONE READING OF A PHONE'S KEY DESCRIPTION").

The kernel (native/attest/src/chain.rs ext_value) reads the FIRST KeyDescription extension of an android-key leaf, and
ops/device_attest.android_key_origin the LAST. x509-parser parses a repeated extension without complaint, so a leaf
carrying two descriptions — one with the challenge, one claiming a locked phone and the pinned app — would be judged on
two different readings (2026-12-18 audit). Pinned under BOTH rule sets:
  1. android_key_origin flags a leaf whose extension OIDs repeat (`dup_ext`), and not an ordinary one;
  2. below ANDROID_KEY_EXT_UNIQUE_HEIGHT such a statement keeps its old verdict (history replays);
  3. from the height it is refused with a reason naming the cause, while an ordinary locked phone still signs up;
  4. the gate is generation-keyed, 1 on the next chain, and in the ledger and doc/reroll.md;
  5. the kernel's ext_value carries the regression invariant.
Run: python3 tests/test_a_phone_key_certificate_repeating_an_extension_is_refused.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-android-dup-ext-")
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


def key_description(packages, digests, locked=True, boot=0):
    app = SEQ(SET(b"".join(SEQ(OCT(p.encode()) + INT(b"\x01")) for p in packages)) +
              SET(b"".join(OCT(bytes.fromhex(d)) for d in digests)))
    hw = ctx(704, SEQ(OCT(b"\x11" * 32) + BOOL(b"\xff" if locked else b"\x00") + ENUM(bytes([boot])) + OCT(b"\x22" * 32)))
    return SEQ(INT(b"\x04") + ENUM(b"\x01") + INT(b"\x04") + ENUM(b"\x01") + OCT(b"\x33" * 32) + OCT(b"") +
               SEQ(ctx(709, OCT(app))) + SEQ(hw))


def nodes(buf, pos, end):
    """[(full TLV bytes, tag byte)] of the DER children in buf[pos:end] (definite lengths, single-byte tags here)."""
    out = []
    while pos < end:
        tag, ln, h = buf[pos], buf[pos + 1], 2
        if ln & 0x80:
            k = ln & 0x7F
            ln, h = int.from_bytes(buf[pos + 2:pos + 2 + k], "big"), 2 + k
        out.append((buf[pos:pos + h + ln], tag, pos + h, pos + h + ln))
        pos += h + ln
    return out


def with_extra_extension(cert: bytes, ext_tlv: bytes) -> bytes:
    """The certificate with one more extension appended to its [3] extensions (lengths rebuilt; the signature is not
    re-made — the kernel's own check is stubbed here, as in the other android tests; this tests the consensus rule)."""
    (c, _t, cs, ce), = nodes(cert, 0, len(cert))
    tbs, alg, sig = nodes(cert, cs, ce)
    parts = []
    for raw, tag, s, e in nodes(cert, tbs[2], tbs[3]):
        if tag == 0xA3:
            (exts, _t2, xs, xe), = nodes(cert, s, e)
            raw = tlv(b"\xa3", SEQ(cert[xs:xe] + ext_tlv))
        parts.append(raw)
    return SEQ(SEQ(b"".join(parts)) + alg[0] + sig[0])


GMS = P.ANDROID_KEY_APPS[0]
F.self_signed("aroot", "/CN=test android root")
n_leaf = [0]


def statement(extra=None, phone="p1"):
    if not os.path.exists(os.path.join(F.D, f"{phone}.pem")):
        F.signed(phone, f"/O=TEE/CN={phone}", "aroot", ca_flag=True, days="30")
    n_leaf[0] += 1
    leaf = f"leaf{n_leaf[0]}"
    honest = key_description(["com.google.android.gsf", GMS[0]], [GMS[1]])
    F.signed(leaf, "/CN=Android Keystore Key", phone, ext_conf=f"1.3.6.1.4.1.11129.2.1.17=DER:{honest.hex()}\n")
    der = F.der(leaf)
    if extra is not None:
        der = with_extra_extension(der, extra)
    att = F.cbor({"fmt": "android-key", "attStmt": {"alg": -7, "sig": b"\x00", "x5c": [der, F.der(phone), F.der("aroot")]},
                  "authData": b"\x00" * 37})
    return {"att": base64.b64encode(att).decode()}


# a second KeyDescription: the same app pin but an UNLOCKED phone — whichever copy a parser reads changes the verdict
second_kd = SEQ(KD_OID + OCT(key_description(["com.google.android.gsf", GMS[0]], [GMS[1]], locked=False, boot=2)))
dup = statement(second_kd, phone="p2")
plain = statement(phone="p3")

# 1. the parser sees the repeat
o = android_statement_origin(dup)
check("a leaf carrying the key description twice is flagged dup_ext", o.get("dup_ext") is True, o)
o = android_statement_origin(plain)
check("an ordinary leaf is not", o.get("dup_ext") is False, o)

world = {"rows": {}, "accts": {}}
kv_ops.devbind_get = lambda k: world["rows"].get(k)
kv_ops.recert_latest = lambda a: -1
T.get_account = lambda a, create_on_error=False: world["accts"].get(a)
T.validate_register_referrer = lambda tx, h: None
T.verify_register_device = lambda tx, anchor: {"ok": True}
block_ops.get_block_hash_by_number = lambda n: "00" * 32
GATE = 900_000
P.ANDROID_KEY_ORIGIN_HEIGHT = 1
P.ANDROID_KEY_EXT_UNIQUE_HEIGHT, live = GATE, P.ANDROID_KEY_EXT_UNIQUE_HEIGHT


def register(height, device):
    device_binding_key(device, P.DEVICE_BIND_MAX_CERT_SECS, strict=True, canonical=True)
    world.update(rows={}, accts={})
    try:
        T._validate_register({"sender": "ndo_me", "amount": 0, "fee": 0, "max_block": height, "device": device}, height)
        return "ok"
    except AssertionError as e:
        return str(e)


# 2. below the gate: the old verdict (this parser reads the last copy — the unlocked one)
r = register(GATE - 1, dup)
check("below the gate a repeated extension keeps its old verdict", "repeats an extension" not in r, r)
# 3. from the gate
r = register(GATE, dup)
check("from the gate a leaf repeating an extension is refused, and the reason says so", "repeats an extension" in r, r)
r = register(GATE, plain)
check("...while an ordinary locked phone still signs up", r == "ok", r)
P.ANDROID_KEY_EXT_UNIQUE_HEIGHT = live

# 4. the gate's shape and ledger
src = open(os.path.join(ROOT, "protocol.py"), encoding="utf-8").read()
check("ANDROID_KEY_EXT_UNIQUE_HEIGHT is generation-keyed and 1 on the next chain",
      re.search(r"^ANDROID_KEY_EXT_UNIQUE_HEIGHT = \d+ if CHAIN_GENERATION == 29 else 1\b", src, re.M) is not None)
check("...in the gate ledger and doc/reroll.md", "ANDROID_KEY_EXT_UNIQUE_HEIGHT (" in src and
      "`ANDROID_KEY_EXT_UNIQUE_HEIGHT`" in open(os.path.join(ROOT, "doc", "reroll.md"), encoding="utf-8").read())
# 5. the kernel's regression site
rs = open(os.path.join(ROOT, "native", "attest", "src", "chain.rs"), encoding="utf-8").read()
check("chain.rs ext_value names the invariant", "ANDROID_KEY_EXT_UNIQUE_HEIGHT" in rs)

_report.done()

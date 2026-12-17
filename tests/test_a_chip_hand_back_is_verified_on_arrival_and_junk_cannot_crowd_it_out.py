"""A CHIP'S HAND-BACK IS VERIFIED ON ARRIVAL, AND JUNK CANNOT CROWD IT OUT.

The drop store (ops/node_attest) holds a finished proof until the wallet it vouches for collects it. It was
shape-checked only, with four statements per sender, so four junk statements for an address refused that address's
real chip hand-back for its whole window (2026-12-16 review). Pinned here:
  1. a chip-shaped statement goes through the CONSENSUS verifier (verify_register_device_ek) at drop time, against this
     node's anchor block, and one the chain would refuse is never stored;
  2. a statement with no anchor block on this node is refused, not stored unverified;
  3. junk WebAuthn statements filling a sender's slots, the sender table and the byte budget do not refuse a verified
     chip statement for that sender, and chip statements are still bounded per sender;
  4. the endpoints both reach this one store.
Run: python3 tests/test_a_chip_hand_back_is_verified_on_arrival_and_junk_cannot_crowd_it_out.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-handback-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

passed = failed = 0


def ok(c, m, detail=""):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m + ("" if c else f": {detail}"))


from ops import node_attest as NA, block_ops, transaction_ops
from ops.key_ops import generate_keys
from protocol import POSW_ANCHOR_OFFSET


def addr():
    kd = generate_keys()
    return (kd[0] if isinstance(kd, tuple) else kd)["address"]


A = addr()
TIP, MB = 1000, 1100
JUNK_EK = {"ek": "ab" * 32, "id": "cd" * 16, "certinfo": "00" * 40, "sig": "11" * 40}
REAL_EK = {"ek": "ef" * 32, "id": "01" * 16, "certinfo": "22" * 40, "sig": "33" * 40}
WA = lambda i: {"att": "QUJD" + "A" * (i % 50) + "=" * 0, "cdj": "eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIn0=", "rp": f"r{i}.example"}

anchors = {MB - POSW_ANCHOR_OFFSET: "aa" * 32}
real_hash = block_ops.get_block_hash_by_number
block_ops.get_block_hash_by_number = lambda n: anchors.get(n)

# 1. the real consensus verifier refuses junk (there is no such enrolment on this scratch chain)
NA._drops.clear()
r = NA.drop(A, MB, JUNK_EK, TIP)
ok(not r["ok"] and "chip statement refused" in r["reason"], "a chip statement the chain would refuse is refused at drop", r)
ok(not NA._drops.get(A), "and nothing is stored for it")

# the verifier is the consensus one, called with the register's own sender, height and anchor
seen = []
real_verify = transaction_ops.verify_register_device_ek


def chip_verify(tx, anchor):
    seen.append((tx["sender"], tx["max_block"], anchor))
    assert tx["device"] == REAL_EK and tx["sender"] == A, "certify is not for this sender"
    return {"ok": True}


transaction_ops.verify_register_device_ek = chip_verify
try:
    # 2. no anchor on this node
    r = NA.drop(A, MB - 5, REAL_EK, TIP)
    ok(not r["ok"] and "anchor" in r["reason"], "with no anchor block here, the chip statement is refused, not kept unverified", r)

    # 3. junk WebAuthn is refused outright now (the kernel runs at drop); and even statements the kernel accepted, filling
    # every slot, never crowd a chip out
    NA._drops.clear(); NA._bytes[0] = 0
    ok(not any(NA.drop(A, MB, WA(i), TIP)["ok"] for i in range(3)), "junk WebAuthn is refused on arrival")
    real_wa, NA._webauthn_refusal = NA._webauthn_refusal, lambda *a: ""
    junk = [NA.drop(A, MB, WA(i), TIP)["ok"] for i in range(NA.MAX_PER_SENDER + 2)]
    ok(junk.count(True) == NA.MAX_PER_SENDER, f"accepted WebAuthn fills this sender's {NA.MAX_PER_SENDER} slots", junk)
    saved = NA.MAX_DROPS, NA.MAX_BYTES
    try:
        NA.MAX_DROPS, NA.MAX_BYTES = len(NA._drops), NA._bytes[0]          # the table and the budget are full too
        B = addr()
        ok(not NA.drop(B, MB, WA(99), TIP)["ok"], "a full store refuses more WebAuthn statements")
        r = NA.drop(A, MB, REAL_EK, TIP)
        ok(r["ok"] and not r.get("dup"), "the chip's verified statement is still stored for that sender", r)
        ok(seen and seen[-1] == (A, MB, "aa" * 32), "verified as the register: this sender, this height, this anchor", seen)
        C = addr()
        anchors_ok = NA.drop(C, MB, REAL_EK, TIP)
        ok(not anchors_ok["ok"], "a certify for one sender is refused for another", anchors_ok)
        got = NA.pickup_all(A, TIP)
        ok(any(d["device"] == REAL_EK for d in got), "and the wallet's pickup returns it", [d["device"] for d in got])
        many = []
        for i in range(NA.MAX_PER_SENDER + 2):
            dev = dict(REAL_EK, sig="%02x" % i * 40)
            transaction_ops.verify_register_device_ek = lambda tx, anchor: {"ok": True}
            many.append(NA.drop(A, MB, dev, TIP)["ok"])
        ok(sum(NA._is_ek_shape(b["device"]) for b in NA._drops[A]) == NA.MAX_PER_SENDER,
           f"chip statements are still bounded per sender ({NA.MAX_PER_SENDER})", many)
    finally:
        NA.MAX_DROPS, NA.MAX_BYTES = saved
        NA._webauthn_refusal = real_wa
finally:
    transaction_ops.verify_register_device_ek = real_verify
    block_ops.get_block_hash_by_number = real_hash

# 4. both endpoints reach this store
src = open(os.path.join(ROOT, "nado.py"), encoding="utf-8").read()
ok(src.count("_na.drop(") + src.count("(_na.drop,") >= 2, "the wallet's /node_attest_drop and the helper's /tpm_proof_drop both drop through node_attest.drop")
print(f"{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)

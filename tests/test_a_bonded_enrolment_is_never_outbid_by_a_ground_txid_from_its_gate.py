"""A bonded enrolment is never outbid by a ground txid, from its gate (protocol.py "A BOND IS NEVER OUTBID BY A TXID",
TPM_ENROL_BOND_KEY_HEIGHT; 2026-12-19 attestation audit of the per-chip block slot).

One tpm_enrol per CHIP per block, and when two collide block assembly keeps the LOWEST txid (dedupe_reserved). A txid is
the hash of a body the sender picks, so a copier could grind its nonce until its txid sorted below the owner's and push
the owner's BONDED enrolment out of any block — the slot the bond exists to open. From the gate (on the tx's own
max_block):

  * below it the copier's ground txid wins the slot and the owner's bonded enrolment is dropped (the hole, shown);
  * at it the owner's bonded enrolment survives every ordering, and the block with both passes the verify-side check;
  * two FREE enrolments of one chip still never share a block, and neither do two of one chip by one opener (free+bonded
    or bonded+bonded — both would derive one id);
  * both bonded enrolments apply in one block and revert exactly: records, the chip's marker, both bonds and balances;
  * a missing or malformed max_block yields the old key, never a raise.

Real validate_transaction, dedupe_reserved, assert_unique_reserved and the apply path over a throwaway state DB; the
endorsement-chain kernel is stubbed, as in test_a_copied_pending_enrolment_is_its_copiers_own_from_its_gate.
Run: python3 tests/test_a_bonded_enrolment_is_never_outbid_by_a_ground_txid_from_its_gate.py
"""
import logging
import os
import struct
import sys

import _harness
_harness.isolate("nado-enrol-bondkey-")   # never the live database (assign)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers", "private"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)

import protocol as P                                                   # noqa: E402
import ops.account_ops as A                                            # noqa: E402
import ops.transaction_ops as T                                        # noqa: E402
from ops import tpm_enrol as E, kv_ops, attest_native, tpm_aik         # noqa: E402
from signatures import generate_keydict, sign, unhex                   # noqa: E402

FAILED = []
LOG = logging.getLogger("t")
G = P.TPM_ENROL_BOND_KEY_HEIGHT
BOND = P.TPM_ENROL_BOND


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f"   {detail}"))
    if not cond:
        FAILED.append(name)


EK = "e1" * 32
EK_SPKI = b"\x30\x82spki-for-the-test"
kv_ops.init_env()
attest_native.ek_public_der = lambda der: EK_SPKI
tpm_aik.ek_rsa_ok = lambda der: True                  # the stub SPKI is no RSA key; the EK guard is not what is tested
tpm_aik.aik_rsa_ok = lambda pub: True                 # nor is the AIK floor: the synthetic public area carries no modulus
attest_native.verify_ek = lambda chain, t, height=None, roots=None: {"ok": True, "identity": EK, "ek_identity": EK,
                                                                     "root_sha256": sorted(P.DEVICE_ATTEST_EK_ROOTS)[0]}
A._tpm_anchor_time = lambda h: 1_800_000_000
T._anchor_time = lambda tx, h: 1_800_000_000
T.tpm_pool_v2 = lambda h: {f"pool{i:02d}" + "q" * 44: 5 for i in range(12)}
CHIP = T.ek_identity_of({"data": {"ek": ["30" * 40]}})


def aik_area(policy):
    b = struct.pack(">HHI", 0x0001, 0x000B, 0x00050472) + struct.pack(">H", len(policy)) + policy
    b += struct.pack(">H", 0x0010) + struct.pack(">HH", 0x0014, 0x000B) + struct.pack(">H", 2048) + struct.pack(">I", 0)
    return b + b"\x00\x00"


def enrol_tx(kd, mb, pub, nonce, amount=0):
    t = {"sender": kd["address"], "recipient": "tpm_enrol", "amount": amount, "fee": 0, "timestamp": 1,
         "data": {"ek": ["30" * 40], "pub": pub.hex()}, "nonce": nonce, "public_key": kd["public_key"],
         "max_block": mb, "chain_id": P.CHAIN_ID}
    t["txid"] = T.create_txid(t)
    t["signature"] = sign(private_key=kd["private_key"], message=unhex(t["txid"]))
    return t


def owners_tx(kd, mb, pub, nonce, amount=0):
    """The owner's enrolment with a txid that leaves room below it: a random one is within 1/400 of zero once in 400
    runs, and then no copier's grind ends (CI, 2026-12-27)."""
    return next(t for t in (enrol_tx(kd, mb, pub, f"{nonce}.{i}", amount) for i in range(400)) if t["txid"][0] >= "4")


def ground_below(kd, mb, pub, amount, target):
    """The copier's grind: nonces until its txid sorts below `target` (at least one try in four, see owners_tx)."""
    for i in range(400):
        t = enrol_tx(kd, mb, pub, f"g{i}", amount)
        if t["txid"] < target:
            return t
    raise AssertionError("no ground txid in 400 tries")


def block_ok(txs):
    try:
        T.assert_unique_reserved(txs)
        return True
    except ValueError:
        return False


owner, copier = generate_keydict(), generate_keydict()
for k in (owner, copier):
    A.change_balance(k["address"], 25 * 10 ** 10, LOG)
PUB_O, PUB_C = aik_area(b"the-owners-key"), aik_area(b"the-copiers-key")

# --- below the gate: the hole ----------------------------------------------------------------------------------------
if G > 1:
    lo = G - 1
    own = owners_tx(owner, lo, PUB_O, "o1", BOND)
    cop = ground_below(copier, lo, PUB_C, BOND, own["txid"])
    kept = T.dedupe_reserved([own, cop])
    check("below the gate a copier's ground txid takes the chip's slot and drops the owner's bonded enrolment",
          [t["txid"] for t in kept] == [cop["txid"]], [t["txid"][:8] for t in kept])
    check("below the gate a block holding both is refused as a duplicate", not block_ok([own, cop]))
    cop0 = ground_below(copier, lo, PUB_C, 0, own["txid"])
    check("below the gate a FREE ground copy displaces the owner's bond too",
          [t["txid"] for t in T.dedupe_reserved([own, cop0])] == [cop0["txid"]])

# --- from the gate: the bond survives every ordering -----------------------------------------------------------------
H = G + 5
own = owners_tx(owner, H, PUB_O, "o2", BOND)
for amount, what in ((BOND, "bonded"), (0, "free")):
    cop = ground_below(copier, H, PUB_C, amount, own["txid"])
    kept = {t["txid"] for t in T.dedupe_reserved([own, cop])}
    check(f"from the gate the owner's bonded enrolment survives a {what} copy with a lower txid", own["txid"] in kept, kept)
    check(f"and the block holding both passes the verify-side duplicate check ({what} copy)", block_ok([own, cop]))

f1 = enrol_tx(owner, H, PUB_O, "f1")
f2 = enrol_tx(copier, H, PUB_C, "f2")
check("two FREE enrolments of one chip still never share a block", not block_ok([f1, f2])
      and len(T.dedupe_reserved([f1, f2])) == 1)
check("one opener never lands a free and a bonded enrolment of one chip together", not block_ok([own, f1])
      and len(T.dedupe_reserved([own, f1])) == 1)
own_b = enrol_tx(owner, H, PUB_O, "o3", BOND)
check("nor two bonded ones", not block_ok([own, own_b]) and len(T.dedupe_reserved([own, own_b])) == 1)
check("the bonded key names the chip and the opener",
      T.reserved_uniqueness_keys(own) == [("tpm_enrol_by", CHIP, owner["address"])], T.reserved_uniqueness_keys(own))
check("the free key keeps the chip-wide key first, as before",
      T.reserved_uniqueness_keys(f1) == [("tpm_enrol", CHIP), ("tpm_enrol_by", CHIP, owner["address"])])
for bad in (None, "x", True, -1, G - 1):
    t = dict(own, max_block=bad)
    try:
        ks = T.reserved_uniqueness_keys(t)
        # the keys this tx had before the gate existed: none for a zero/missing/negative max_block, the per-tx
        # "malformed" key for one int() refuses (validation refuses such a tx anyway), the chip-wide key otherwise
        want = ([] if bad in (None, -1) else [("malformed", t.get("txid"))] if bad == "x" else [("tpm_enrol", CHIP)])
        check(f"max_block={bad!r} keeps the key it had before the gate, without raising", ks == want, ks)
    except Exception as e:                                             # noqa: BLE001
        check(f"max_block={bad!r} keeps the key it had before the gate, without raising", False, repr(e))

# --- both bonded enrolments validate on the parent, apply in one block, and revert exactly ----------------------------
cop = ground_below(copier, H, PUB_C, BOND, own["txid"])
before = {k["address"]: int(A.get_account(k["address"], create_on_error=False)["balance"]) for k in (owner, copier)}
esc0 = int((A.get_account(P.HOLD_ESCROW, create_on_error=False) or {}).get("balance", 0))
for t in (cop, own):
    try:
        T.validate_transaction(t, LOG, block_height=H)
        v = "accepted"
    except Exception as e:                                             # noqa: BLE001
        v = repr(e)
    check(f"the {'copier' if t is cop else 'owner'}'s bonded enrolment validates on the parent", v == "accepted", v)
block = sorted([cop, own], key=lambda t: t["txid"])
for t in block:
    A.reflect_transaction(t, LOG, block_height=H)
io = E.enrol_id_for(P.CHAIN_ID, EK, E.aik_name_hex(PUB_O), owner["address"], H)
ic = E.enrol_id_for(P.CHAIN_ID, EK, E.aik_name_hex(PUB_C), copier["address"], H)
check("both records stand, each its opener's",
      str((kv_ops.tpm_enrol_get(io) or {}).get("owner")) == owner["address"]
      and str((kv_ops.tpm_enrol_get(ic) or {}).get("owner")) == copier["address"])
check("both bonds are held", int(A.get_account(P.HOLD_ESCROW, create_on_error=False)["balance"]) == esc0 + 2 * BOND)
check("the chip's marker names the later-applied one", kv_ops.tpm_enrol_open_for_ek(EK) == (io if block[-1] is own else ic))
for t in reversed(block):
    A.reflect_transaction(t, LOG, block_height=H, revert=True)
check("revert removes both records", kv_ops.tpm_enrol_get(io) is None and kv_ops.tpm_enrol_get(ic) is None)
check("and gives the chip's marker back exactly (none)", not kv_ops.tpm_enrol_open_for_ek(EK))
check("and both bonds back to their senders", before == {k["address"]: int(A.get_account(k["address"],
      create_on_error=False)["balance"]) for k in (owner, copier)}
      and int((A.get_account(P.HOLD_ESCROW, create_on_error=False) or {}).get("balance", 0)) == esc0)
rel = H + E.enrol_window(H)
check("and no hold row is left", not any(r for r in kv_ops.hold_rows(rel)), kv_ops.hold_rows(rel))

print("\n" + ("ALL PASS" if not FAILED else f"{len(FAILED)} FAILED: {FAILED}"))
sys.exit(1 if FAILED else 0)

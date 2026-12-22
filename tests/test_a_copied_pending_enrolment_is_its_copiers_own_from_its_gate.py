"""A copied pending enrolment is its copier's own, from its gate (protocol.py "A COPIED ENROLMENT IS ITS COPIER'S OWN",
TPM_ENROL_OPENER_HEIGHT; 2026-12-19 review of the enrolment bond, H1).

A pending tpm_enrol carries the chip's endorsement chain and the app's attestation key in the clear, and the enrolment's
id was derived from those two alone. Anyone watching the mempool could copy them into a tx of their own and land it
first; the owner's tx then met "this attestation key already has an enrolment in progress", which the bond does not
lift, and every fresh key the app took was copied the same way. From the gate:

  * the id of an enrolment opened at or after the height binds its opener (two openers, two ids); below it, the old id;
  * the copier's copy lands under ITS id; the owner's free tx meets only the chip-busy refusal with the bond offered,
    and the owner's bonded tx opens under the owner's own id, beside the copy;
  * apply stores the record where validation looked, and revert removes it exactly and gives the chip's marker back;
  * the relay's /tpm_enrol_id takes the opener and answers both forms, the app sends its signer as the opener and
    continues a record under the other form only if it opened it, and the node's self-enrolment reads both forms.
Below the gate (generation 29 only) the copy holds the owner's id and the owner is refused exactly as before.

Real validate_transaction and the real apply path over a throwaway state DB; the endorsement-chain kernel is stubbed,
as in test_a_bonded_enrolment_opens_beside_a_copied_one_and_its_bond_returns.
Run: python3 tests/test_a_copied_pending_enrolment_is_its_copiers_own_from_its_gate.py
"""
import _harness
import logging
import os
import struct
import sys
import tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-enrol-opener-")     # never the live database (assign)
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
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
OG = P.TPM_ENROL_OPENER_HEIGHT
BOND = P.TPM_ENROL_BOND


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f"   {detail}"))
    if not cond:
        FAILED.append(name)


EK_SPKI = b"\x30\x82spki-for-the-test"
CUR = {"ek": None}
kv_ops.init_env()
attest_native.ek_public_der = lambda der: EK_SPKI
tpm_aik.ek_rsa_ok = lambda der: True                  # the stub SPKI is no RSA key; the EK guard is not what is tested
tpm_aik.aik_rsa_ok = lambda pub: True                 # nor is the AIK floor: the synthetic public area carries no modulus
attest_native.verify_ek = lambda chain, t, height=None, roots=None: {"ok": True, "identity": CUR["ek"],
                                                                     "ek_identity": CUR["ek"],
                                                                     "root_sha256": sorted(P.DEVICE_ATTEST_EK_ROOTS)[0]}
A._tpm_anchor_time = lambda h: 1_800_000_000
T._anchor_time = lambda tx, h: 1_800_000_000
T.tpm_pool_v2 = lambda h: {f"pool{i:02d}" + "q" * 44: 5 for i in range(12)}


def aik_area(policy):
    b = struct.pack(">HHI", 0x0001, 0x000B, 0x00050472) + struct.pack(">H", len(policy)) + policy
    b += struct.pack(">H", 0x0010) + struct.pack(">HH", 0x0014, 0x000B) + struct.pack(">H", 2048) + struct.pack(">I", 0)
    return b + b"\x00\x00"


def enrol_tx(kd, h, pub, nonce, amount=0):
    t = {"sender": kd["address"], "recipient": "tpm_enrol", "amount": amount, "fee": 0, "timestamp": 1,
         "data": {"ek": ["30" * 40], "pub": pub.hex()}, "nonce": nonce, "public_key": kd["public_key"],
         "max_block": h, "chain_id": P.CHAIN_ID}
    t["txid"] = T.create_txid(t)
    t["signature"] = sign(private_key=kd["private_key"], message=unhex(t["txid"]))
    return t


def verdict(t, h):
    try:
        T.validate_transaction(t, LOG, block_height=h)
        return "accepted"
    except Exception as e:                                             # noqa: BLE001
        return f"{type(e).__name__}: {e}"


owner, copier = generate_keydict(), generate_keydict()
A.change_balance(owner["address"], 25 * 10 ** 10, LOG)
A.change_balance(copier["address"], 25 * 10 ** 10, LOG)
PUB = aik_area(b"the-owners-key")
NAME = E.aik_name_hex(PUB)

# --- the id binds its opener from the gate ----------------------------------------------------------------------------
H = OG + 10
legacy = E.enrol_id(P.CHAIN_ID, "e1" * 32, NAME)
io, ic = (E.enrol_id_for(P.CHAIN_ID, "e1" * 32, NAME, k["address"], H) for k in (owner, copier))
check("from the gate two openers of one (chip, key) derive two ids, neither the old one",
      io != ic and legacy not in (io, ic), (io, ic, legacy))
check("an id is 32 hex like every enrolment id", len(io) == 32 and all(c in "0123456789abcdef" for c in io))
if OG > 1:
    check("below the gate the id is the old one whoever opens it",
          E.enrol_id_for(P.CHAIN_ID, "e1" * 32, NAME, owner["address"], OG - 1) == legacy
          == E.enrol_id_for(P.CHAIN_ID, "e1" * 32, NAME, copier["address"], OG - 1))

# --- the copier lands the owner's pending enrolment first -------------------------------------------------------------
EK = "e1" * 32
CUR["ek"] = EK
t_copy = enrol_tx(copier, H, PUB, "c1")
v = verdict(t_copy, H)
check("(the copy is admitted while the chip's slot is empty)", v == "accepted", v)
A.reflect_transaction(t_copy, LOG, block_height=H)
check("apply stores the copy under the COPIER's id", kv_ops.tpm_enrol_get(ic) is not None
      and kv_ops.tpm_enrol_get(io) is None and kv_ops.tpm_enrol_get(legacy) is None)
check("and it owns the chip's open marker", kv_ops.tpm_enrol_open_for_ek(EK) == ic)

v = verdict(enrol_tx(owner, H + 1, PUB, "o1"), H + 1)
check("the owner's free enrolment is no longer refused as its key's enrolment in progress",
      "this attestation key already has an enrolment in progress" not in v, v)
check("only as the chip's, with the bond offered", "this chip already has an enrolment in progress" in v
      and "enrolment bond" in v, v)
t_own = enrol_tx(owner, H + 1, PUB, "o2", amount=BOND)
v = verdict(t_own, H + 1)
check("the owner's bonded enrolment of the very same key opens beside the copy", v == "accepted", v)
A.reflect_transaction(t_own, LOG, block_height=H + 1)
rec = kv_ops.tpm_enrol_get(io)
check("apply stores it under the OWNER's id, opened by the owner",
      rec is not None and str(rec.get("owner")) == owner["address"], rec and rec.get("owner"))
check("the copy is untouched beside it", str((kv_ops.tpm_enrol_get(ic) or {}).get("owner")) == copier["address"])
check("and the chip's marker names the owner's", kv_ops.tpm_enrol_open_for_ek(EK) == io)
v = verdict(enrol_tx(copier, H + 2, PUB, "c2", amount=BOND), H + 2)
check("re-sending the copy finds the copier's own live record, never the owner's",
      "this attestation key already has an enrolment in progress" in v, v)

A.reflect_transaction(t_own, LOG, block_height=H + 1, revert=True)
check("revert removes the owner's record exactly", kv_ops.tpm_enrol_get(io) is None)
check("and gives the marker back to the copy", kv_ops.tpm_enrol_open_for_ek(EK) == ic)
A.reflect_transaction(t_copy, LOG, block_height=H, revert=True)
check("and the copy's own revert leaves nothing", kv_ops.tpm_enrol_get(ic) is None
      and not kv_ops.tpm_enrol_open_for_ek(EK))

# --- below the gate: the copy holds the owner's id, exactly as before -------------------------------------------------
if OG > 1:
    lo = OG - 50
    EK2 = "e2" * 32
    CUR["ek"] = EK2
    t_copy2 = enrol_tx(copier, lo, PUB, "c3")
    A.reflect_transaction(t_copy2, LOG, block_height=lo)
    old = E.enrol_id(P.CHAIN_ID, EK2, NAME)
    check("below the gate the copy is stored under the old id", kv_ops.tpm_enrol_get(old) is not None)
    v = verdict(enrol_tx(owner, lo + 1, PUB, "o3", amount=BOND if P.tpm_enrol_bond_live(lo + 1) else 0), lo + 1)
    check("and the owner is refused as that key's enrolment in progress, bond or not",
          "this attestation key already has an enrolment in progress" in v, v)
else:
    print("SKIP  below-gate checks: the rule holds from block 1 on this generation")

# --- every caller derives an OPENING id through enrol_id_for -----------------------------------------------------------
src = lambda p: open(os.path.join(ROOT, p)).read()
tx_src, ac_src, core, relay = (src("ops/transaction_ops.py"), src("ops/account_ops.py"), _harness.core_source(),
                               src("nado.py"))
check("validation derives the id with the sender as opener",
      '_te.enrol_id_for(CHAIN_ID, str(ek["identity"]), _te.aik_name_hex(pub), sender, block_height)' in tx_src
      and "_te.enrol_id(CHAIN_ID" not in tx_src)
check("apply derives the same id",
      '_te.enrol_id_for(CHAIN_ID, str(ek["identity"]), _te.aik_name_hex(pub), sender, h)' in ac_src
      and "_te.enrol_id(CHAIN_ID" not in ac_src)
check("the node's self-enrolment reads its record under both forms, preferring the next block's",
      "_te.enrol_id_for(CHAIN_ID, ek_id, _name, me, min_block)" in core and "_te.enrol_id(CHAIN_ID, ek_id, _name)" in core)
fn = relay[relay.index("async def tpm_enrol_id(request):"):relay.index("async def ek_h1_seen(")]
check("the relay takes the opener, answers both forms, and tells an app without one to update",
      'body.get("opener")' in fn and '"alt_id"' in fn and "_te.enrol_id_for(_cid" in fn
      and "download the current" in fn)
rs = src("apps/nado-tpm-attest/src/enrol.rs")
check("the app sends its signer as the opener and adopts the other form only for a record it opened",
      '"opener": signer' in rs and "fn adopt_alt" in rs and 'v.get("alt_id")' in rs)

print("ALL PASS" if not FAILED else f"{len(FAILED)} FAILED: {FAILED}")
sys.exit(1 if FAILED else 0)

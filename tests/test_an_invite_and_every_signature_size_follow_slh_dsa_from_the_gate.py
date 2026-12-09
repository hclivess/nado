"""AN INVITE AND EVERY SIGNATURE SIZE FOLLOW SLH-DSA FROM THE GATE (protocol.py "SLH-DSA WHERE ML-DSA-44 WAS HARD-WIRED",
SLH_EVERYWHERE_HEIGHT; ops/transaction_ops.validate_invite, tx_shape_check / _scheme_extra_bytes).

Operator 2026-12-09, of the invite key the wallet still made with ML-DSA-44: "ML-DSA-44 by design - change it". Pinned under
BOTH rule sets (PRE = the gate - 1, POST = the gate), every landing height its tx's own max_block:

  1. an invite whose link key is SLH-DSA-128f (64 hex) is refused PRE and locked POST; an ML-DSA-44 one at both;
  2. a 128f invite is claimed POST with a 128f signature naming the claimant; an ML-DSA-44 signature, one naming another
     claimant, or one over another invite is refused; an ML-DSA-44 invite is still claimed as before;
  3. the byte cap grows by each signature's size beyond ML-DSA-44's: a 128f account claiming a 128f invite (two 17,088-byte
     signatures, ~70 KB) is refused PRE for its size and admitted POST; three 128f multisig entries fit POST, not PRE;
     an ML-DSA-44 transaction's cap is unchanged.

Run: python3 tests/test_an_invite_and_every_signature_size_follow_slh_dsa_from_the_gate.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-slhinvite-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import logging
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
logger = logging.getLogger("slhinvite"); logger.addHandler(logging.NullHandler())
from genesis import create_indexers
create_indexers()

import protocol as P
from protocol import MIN_TX_FEE, CHAIN_ID
from ops import kv_ops
from ops.account_ops import create_account
from ops import transaction_ops as T
from ops.transaction_ops import validate_transaction, create_txid, invite_id_of, invite_claim_message
from signatures import generate_keydict, sign, unhex

fails = 0
# the live gate once set; while it is still the dormant placeholder, a height above the 128f gate stands in
if P.SLH_EVERYWHERE_HEIGHT >= 1 << 60:
    P.SLH_EVERYWHERE_HEIGHT = P.SLHDSA128F_HEIGHT + 1000
POST = P.SLH_EVERYWHERE_HEIGHT
PRE = POST - 1
F = "slhdsa128f"


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  {detail}"))
    fails += 0 if ok else 1


def keyed(alg=None, balance=10 ** 12, attested=False):
    kd = generate_keydict(alg)
    create_account(kd["address"], balance=balance)
    if attested:
        kv_ops.account_set_field(kd["address"], "devkey", "webauthn:" + kd["address"][:16])
        kv_ops.recert_put(kd["address"], 1)
    return kd


_n = [0]


def signed(kd, recipient, data, amount=0, fee=0, target=POST):
    _n[0] += 1
    tx = {"sender": kd["address"], "recipient": recipient, "amount": amount, "fee": fee, "data": data, "timestamp": 1,
          "nonce": f"n{_n[0]}", "public_key": kd["public_key"], "max_block": target, "chain_id": CHAIN_ID}
    if kd.get("alg"):
        tx["alg"] = kd["alg"]
        tx["fee"] = max(fee, 0) if fee == 0 else MIN_TX_FEE * P.SIG_SCHEME_SIZES[kd["alg"]][2]
    tx["txid"] = create_txid(tx)
    tx["signature"] = sign(kd["private_key"], unhex(tx["txid"]), alg=kd.get("alg"))
    return tx


def verdict(tx):
    try:
        validate_transaction(tx, logger, block_height=tx["max_block"])
        return None
    except Exception as e:
        return str(e) or type(e).__name__


OWNER = keyed()
GIFT = 1_000_000


def lock(key, target):
    return signed(OWNER, "invite_lock", {"key": key["public_key"], "gift": GIFT, "claims": 3}, amount=GIFT * 3, fee=MIN_TX_FEE, target=target)


def claim(kd, key, iid=None, target=POST, sig_key=None, name=None):
    iid = iid or invite_id_of(key["public_key"])
    sk = sig_key or key
    sig = sign(sk["private_key"], invite_claim_message(iid, name or kd["address"]), alg=sk.get("alg"))
    return signed(kd, "invite_claim", {"id": iid, "key": key["public_key"], "sig": sig}, target=target)


# ---- 1. locking -------------------------------------------------------------------------------------------------------
KF, K44 = generate_keydict(F), generate_keydict()
check("1. a 128f link key is 64 hex, an ML-DSA-44 one 2624", len(KF["public_key"]) == P.INVITE_KEY_HEX_SLH == 64 and len(K44["public_key"]) == P.INVITE_KEY_HEX)
v_pre, v_post = verdict(lock(KF, PRE)), verdict(lock(KF, POST))
check("1. an invite with a 128f key is refused PRE, locked POST", v_pre is not None and "ML-DSA-44 public key" in v_pre and v_post is None, (v_pre, v_post))
check("1. an ML-DSA-44 invite locks at both heights", verdict(lock(K44, PRE)) is None and verdict(lock(K44, POST)) is None)

# ---- 2. claiming --------------------------------------------------------------------------------------------------------
for k in (KF, K44):
    kv_ops.invite_put(invite_id_of(k["public_key"]), [OWNER["address"], GIFT, 0, "open", 3, 0])
NEW, OTHER = keyed(attested=True), keyed(attested=True)
check("2. a 128f invite is claimed POST with a 128f signature naming the claimant", verdict(claim(NEW, KF)) is None, verdict(claim(NEW, KF)))
check("2. ...and refused PRE (no 128f link key before the gate)", verdict(claim(NEW, KF, target=PRE)) is not None)
v = verdict(claim(NEW, KF, name=OTHER["address"]))
check("2. a 128f signature naming another claimant is refused", v is not None and "does not name this claimant" in v, v)
wrong = generate_keydict(F)
check("2. a signature by another 128f key is refused", "does not name this claimant" in (verdict(claim(NEW, KF, sig_key=wrong)) or ""))
check("2. an ML-DSA-44 invite is still claimed at both heights",
      verdict(claim(NEW, K44)) is None and verdict(claim(NEW, K44, target=PRE)) is None)

# ---- 3. the byte cap ----------------------------------------------------------------------------------------------------
NEWF = keyed(F, attested=True)
big = claim(NEWF, KF)
size = len(T.canonical_bytes(big))
check("3. a 128f account claiming a 128f invite is over the old 64 KB cap", size > P.TX_MAX_BYTES, size)
v_pre = None
try:
    T.tx_shape_check(dict(big, max_block=PRE), PRE)
except AssertionError as e:
    v_pre = str(e)
check("3. ...so it is refused PRE for its size", v_pre is not None and "over the" in v_pre, v_pre)
check("3. ...and admitted POST (the cap grew by both signatures' extra size)", verdict(big) is None, verdict(big))
entries = [{"public_key": generate_keydict(F)["public_key"], "signature": "0" * P.SIG_SCHEME_SIZES[F][1], "alg": F} for _ in range(3)]
ms = {"sender": "x", "recipient": "y" * 50, "amount": 1, "fee": 0, "data": "", "timestamp": 1, "nonce": "n", "max_block": POST,
      "chain_id": CHAIN_ID, "txid": "00" * 32, "signature": entries}
def shape(tx, h):
    try:
        T.tx_shape_check(dict(tx, max_block=h), h)
        return None
    except AssertionError as e:
        return str(e)
check("3. three 128f multisig entries fit the cap POST, not PRE", shape(ms, POST) is None and shape(ms, PRE) is not None, (shape(ms, PRE), shape(ms, POST)))
plain = signed(keyed(), "z" * 50, "", amount=1, fee=MIN_TX_FEE)
check("3. an ML-DSA-44 transaction's cap is the same at both heights", T._scheme_extra_bytes(plain) == 0)

print("\nALL PASS — an invite and every signature size follow SLH-DSA from the gate" if not fails else f"\nFAILED: {fails}")
sys.exit(1 if fails else 0)

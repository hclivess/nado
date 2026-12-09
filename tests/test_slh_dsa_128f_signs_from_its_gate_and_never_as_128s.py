"""SLH-DSA-128f SIGNS FROM ITS GATE AND NEVER AS 128s (protocol.py "SLH-DSA-SHA2-128f", SLHDSA128F_HEIGHT; doc/signature-schemes.md).

Operator 2026-12-09, after Starknet's "secured *only* by hash-based cryptography": "Add SLH-DSA-128f first" — FIPS 205's fast
set (the wallet signs in ~0.3 s, 128s in ~8 s) as the step to hash-based signatures by default. Its public key is 32 bytes,
the SAME length as 128s's, so a bare key no longer names one scheme. Pinned here, under BOTH rule sets (PRE = the gate - 1):

  1. admission: a transaction, a multisig entry and an auth key naming slhdsa128f are refused PRE and admitted POST; 128s and
     ML-DSA-44 are unchanged at both heights;
  2. the key binds under the set its ADDRESS commits to (auth_ops._key_algs): a 128f account's key acts for it POST, not
     PRE; a 128s account's key acts at both; neither set's key acts for the other set's address;
  3. a signature is verified under the set its LENGTH names (signatures.alg_of_key): a 128f signature never verifies as
     128s against the other set's key, and the reverse — so choosing by length cannot let one set pass for the other;
  4. a block signed by a 128f winner verifies POST and is refused PRE; a 128f validator's double-signed slot convicts its
     own address POST (the offender derived under the set its signatures were made in, auth_ops.key_alg_signed);
  5. the messaging cap leaves room for 128f's larger signature for any 32-byte key; an account's implicit config names
     the set its address was made with.

Run: python3 tests/test_slh_dsa_128f_signs_from_its_gate_and_never_as_128s.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-slh128f-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
os.environ["NADO_AUTH_FORCE"] = "1"
import logging, secrets
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import kv_ops, auth_ops as A, transaction_ops as T, block_ops as B
from ops.account_ops import create_account
from ops.message_pool import witness_extra
from signatures import generate_keydict, from_private_key, sign, unhex, alg_of_key, verify_with_key

logger = logging.getLogger("slh128f"); logger.addHandler(logging.NullHandler())
fails = 0
# the live gate once set; while it is still the dormant placeholder, a height above SIG_EVERYWHERE_HEIGHT stands in
if P.SLHDSA128F_HEIGHT >= 1 << 60:
    P.SLHDSA128F_HEIGHT = P.SIG_EVERYWHERE_HEIGHT + 1000
POST = P.SLHDSA128F_HEIGHT
PRE = POST - 1
F, S_ = "slhdsa128f", "slhdsa128s"


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  {detail}"))
    fails += 0 if ok else 1


def raises(fn):
    try:
        fn()
        return None
    except Exception as e:
        return str(e) or type(e).__name__


check("0. the gate is above SIG_EVERYWHERE_HEIGHT (PRE still lets every other scheme sign everywhere)", PRE >= P.SIG_EVERYWHERE_HEIGHT)
SEED = secrets.token_hex(32)
KF, KS = from_private_key(SEED, F), from_private_key(SEED, S_)          # one seed, both sets
K44, OTHER_F = generate_keydict(), generate_keydict(F)
check("0. one seed makes two different keys and addresses (each set has its own keygen domain)",
      KF["public_key"] != KS["public_key"] and KF["address"] != KS["address"] and len(KF["public_key"]) == len(KS["public_key"]) == 64)

# ---- 1. admission ------------------------------------------------------------------------------------------------------
def tagged(alg):
    return {"recipient": "x" * 50, "alg": alg, "signature": "00", "sender": "x"}


check("1. a transaction naming slhdsa128f is refused PRE, admitted POST",
      "alg must be one of" in (raises(lambda: T.sig_scheme_check(tagged(F), PRE)) or "")
      and raises(lambda: T.sig_scheme_check(tagged(F), POST)) is None)
check("1. ...and the PRE refusal does not offer it", F not in (raises(lambda: T.sig_scheme_check(tagged(F), PRE)) or ""))
check("1. 128s is admitted at both heights", all(raises(lambda h=h: T.sig_scheme_check(tagged(S_), h)) is None for h in (PRE, POST)))
check("1. an auth key [slhdsa128f, pubkey] is invalid PRE, valid POST",
      not A.valid_key([F, KF["public_key"]], PRE) and A.valid_key([F, KF["public_key"]], POST))
check("1. an auth key [slhdsa128s, pubkey] is valid at both heights", A.valid_key([S_, KS["public_key"]], PRE) and A.valid_key([S_, KS["public_key"]], POST))
ent_tx = {"recipient": "x" * 50, "sender": "x", "multisig": None,
          "signature": [{"public_key": KF["public_key"], "signature": "0" * P.SIG_SCHEME_SIZES[F][1], "alg": F}]}
check("1. a signature entry naming slhdsa128f is refused PRE, admitted POST",
      raises(lambda: T.excluded_witness_check(dict(ent_tx), PRE)) is not None and raises(lambda: T.excluded_witness_check(dict(ent_tx), POST)) is None,
      (raises(lambda: T.excluded_witness_check(dict(ent_tx), PRE)), raises(lambda: T.excluded_witness_check(dict(ent_tx), POST))))
check("1. the fee floor is 7 x MIN_TX_FEE (17,088 bytes = 7.06 x ML-DSA-44's), the signature exactly 17,088 bytes",
      P.SIG_SCHEME_SIZES[F] == (64, 2 * 17088, 7))

# ---- 2. the key binds under the set its address commits to ------------------------------------------------------------
for kd in (KF, KS, K44):
    create_account(kd["address"], balance=10 ** 12)
    kv_ops.account_set_field(kd["address"], "public_key", kd["public_key"])
check("2. a 128f account's key acts for it POST, not PRE",
      A.key_authorized(KF["public_key"], KF["address"], POST) and not A.key_authorized(KF["public_key"], KF["address"], PRE))
check("2. a 128s account's key acts for it at both heights (nothing changed for 128s)",
      A.key_authorized(KS["public_key"], KS["address"], PRE) and A.key_authorized(KS["public_key"], KS["address"], POST))
check("2. neither set's key acts for the other set's address", not A.key_authorized(KF["public_key"], KS["address"], POST)
      and not A.key_authorized(KS["public_key"], KF["address"], POST))
check("2. another 128f key never acts for the account", not A.key_authorized(OTHER_F["public_key"], KF["address"], POST))
check("2. evidence keys follow the judging block too (key_valid_at)",
      A.key_valid_at(KF["public_key"], KF["address"], 100, POST) and not A.key_valid_at(KF["public_key"], KF["address"], 100, PRE))
check("2. an account's implicit config names the set its address was made with",
      A.implicit_config(KF["address"], {"public_key": KF["public_key"]})["keys"] == [[F, KF["public_key"]]]
      and A.implicit_config(KS["address"], {"public_key": KS["public_key"]})["keys"] == [[S_, KS["public_key"]]])

# ---- 3. a signature is verified under the set its length names -----------------------------------------------------------
msg = unhex("cd" * 32)
sf, ss = sign(KF["private_key"], msg, alg=F), sign(KS["private_key"], msg, alg=S_)
check("3. each set's signature has its own length, which names the set",
      len(sf) == 2 * 17088 and len(ss) == 2 * 7856 and alg_of_key(KF["public_key"], sf) == F and alg_of_key(KS["public_key"], ss) == S_)
check("3. a 128f message verifies under its key, a 128s one under its", verify_with_key(sf, KF["public_key"], msg) and verify_with_key(ss, KS["public_key"], msg))
check("3. neither set's signature verifies against the other set's key (same seed)",
      not verify_with_key(sf, KS["public_key"], msg) and not verify_with_key(ss, KF["public_key"], msg))
check("3. nor over another message", not verify_with_key(sf, KF["public_key"], unhex("ce" * 32)))
check("3. a 32-byte key with no signature to tell names no set", alg_of_key(KF["public_key"]) is None)


# ---- 4. blocks and slashing -----------------------------------------------------------------------------------------------
def signed_block(kd, h):
    b = {"block_number": h, "block_hash": secrets.token_hex(32), "parent_hash": secrets.token_hex(32), "block_creator": kd["address"],
         "block_timestamp": 1}
    return B.sign_block(b, kd["private_key"], kd["public_key"], alg=kd.get("alg"))


check("4. a block signed by a 128f winner verifies POST, is refused PRE",
      B.verify_block_signature(signed_block(KF, POST)) and not B.verify_block_signature(signed_block(KF, PRE)))
check("4. a 128s winner's block verifies at both heights",
      B.verify_block_signature(signed_block(KS, PRE)) and B.verify_block_signature(signed_block(KS, POST)))
bn, parent = POST - 10, secrets.token_hex(32)
ha, hb = secrets.token_hex(32), secrets.token_hex(32)
proof = {"block_number": bn, "parent_hash": parent, "public_key": KF["public_key"],
         "block_hash_a": ha, "signature_a": sign(KF["private_key"], B._block_sig_message_fields(bn, parent, ha), alg=F),
         "block_hash_b": hb, "signature_b": sign(KF["private_key"], B._block_sig_message_fields(bn, parent, hb), alg=F)}
check("4. a 128f validator's double-signed slot convicts its own address POST",
      B.verify_equivocation_proof(proof, POST) == (KF["address"], bn), B.verify_equivocation_proof(proof, POST))
check("4. ...and judged PRE it does not convict the 128f account", (B.verify_equivocation_proof(proof, PRE) or (None,))[0] != KF["address"])
check("4. the offender's set is the one its signatures were made in", A.key_alg_signed(KF["public_key"], proof["signature_a"], POST) == F
      and A.key_alg_signed(KS["public_key"], ss, POST) == S_ and A.key_alg_signed(KF["public_key"], proof["signature_a"], PRE) == S_)

# ---- 5. messaging room --------------------------------------------------------------------------------------------------
base = sum(P.SIG_SCHEME_SIZES["mldsa44"][:2])
check("5. a 32-byte key's message cap leaves room for 128f's signature",
      witness_extra(KF["public_key"]) == witness_extra(KS["public_key"]) == sum(P.SIG_SCHEME_SIZES[F][:2]) - base)

print("\nALL PASS — SLH-DSA-128f signs from its gate and never as 128s" if not fails else f"\nFAILED: {fails}")
sys.exit(1 if fails else 0)

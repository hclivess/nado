"""Every offered signature scheme signs for every surface (protocol.SIG_EVERYWHERE_HEIGHT, issue #219; operator
2026-12-06: "you added multiple schemes into the system and have not pulled them through the system?").

Driven on the real tables (throwaway HOME) with real signatures from native/pqsig, under BOTH rule sets: PRE = the block
before the gate (every identity surface is ML-DSA-44 only, exactly as before — history replays) and POST = the gate.

  A. a stored key names its scheme: every offered scheme's public key has its own length but the two SLH-DSA sets' (32
     bytes each, protocol.py "SLH-DSA-SHA2-128f"), and every scheme's signature has its own length, which names the set
     (signatures.alg_of_key);
  B. admission (sig_scheme_check): a tagged register, bond, attest, commit, reveal, duty, msgkey and TPM tx is refused
     PRE and admitted POST; legacy_claim stays ML-DSA-44 only (a format-1 address is a slice of an ML-DSA-44 key);
  C. key_authorized — an account made with an SLH-DSA or ML-DSA-65 key: its key acts for it POST, not PRE; another key
     of the same scheme never does, nor its key shown for another address;
  D. key_authorized — an account whose auth config holds [alg, pubkey] (a #216 scheme switch): that key acts POST;
  E. key_valid_at (slashing evidence) follows the JUDGING block for both kinds of account;
  F. a block signed by an SLH-DSA winner verifies POST and is refused PRE; a signature by another key is refused;
  G. a double-signed slot by an SLH-DSA validator is convicted POST — the offender derived under the key's own scheme
     (before the fix make_address(pk) named nobody, and the validator was unslashable);
  H. two conflicting attestations by an ML-DSA-65 validator are convicted POST, refused PRE;
  I. messaging: an envelope's size cap grows by exactly what the sender's scheme carries beyond ML-DSA-44, and a message
     signed with an SLH-DSA key verifies under that key (signatures.verify_with_key) — never under a scheme it is not;
  J. the hybrid messaging key (ML-KEM-768 + X25519, 2432 hex) is accepted POST and refused PRE; upgrading a bound key to
     its hybrid form is free exactly once (every wallet does it at the gate; a fee would charge users for it).

Run: python3 tests/test_every_offered_scheme_signs_for_every_surface.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-sigeverywhere-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
os.environ["NADO_AUTH_FORCE"] = "1"
import copy, logging, secrets
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import kv_ops, auth_ops as A, transaction_ops as T, block_ops as B
from ops.account_ops import create_account
from ops.address_ops import make_address
from ops.message_pool import witness_extra
from signatures import generate_keydict, sign, unhex, alg_of_key, verify_with_key, verify

logger = logging.getLogger("sigeverywhere"); logger.addHandler(logging.NullHandler())
fails = 0
POST = P.SIG_EVERYWHERE_HEIGHT
PRE = POST - 1
SLH, M65 = "slhdsa128s", "mldsa65"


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


K44, KSLH, K65 = generate_keydict(), generate_keydict(SLH), generate_keydict(M65)
OTHER_SLH = generate_keydict(SLH)

# ---- A. a stored key names its scheme ---------------------------------------------------------------------------
lens = {a: P.SIG_SCHEME_SIZES[a][0] for a in P.SIG_SCHEMES_OFFERED if a != "slhdsa128f"}
sigl = {a: P.SIG_SCHEME_SIZES[a][1] for a in P.SIG_SCHEMES_OFFERED}
check("A. every offered scheme's public key has its own length but the SLH-DSA sets', and every signature its own length",
      len(set(lens.values())) == len(lens) and P.SIG_SCHEME_SIZES["slhdsa128f"][0] == P.SIG_SCHEME_SIZES[SLH][0]
      and len(set(sigl.values())) == len(sigl), (lens, sigl))
check("A. alg_of_key names each key's scheme — an SLH-DSA key's set from its signature's length, none without one",
      alg_of_key(K44["public_key"]) == "mldsa44" and alg_of_key(K65["public_key"]) == M65
      and alg_of_key(KSLH["public_key"], "0" * P.SIG_SCHEME_SIZES[SLH][1]) == SLH
      and alg_of_key(KSLH["public_key"], "0" * P.SIG_SCHEME_SIZES["slhdsa128f"][1]) == "slhdsa128f"
      and alg_of_key(KSLH["public_key"]) is None)
check("A. a key of no offered scheme names none (FN-DSA is built but not offered; garbage; not a string)",
      alg_of_key("ab" * (P.SIG_SCHEME_SIZES["fndsa512"][0] // 2)) is None and alg_of_key("abc") is None and alg_of_key(None) is None)

# ---- B. admission ------------------------------------------------------------------------------------------------
def tagged(recipient, alg=SLH):
    return {"recipient": recipient, "alg": alg, "signature": "00", "sender": "x"}


kinds = [k for k in P.SIG_ML44_ONLY_RECIPIENTS if k != "legacy_claim"]
pre_refused = {k: raises(lambda k=k: T.sig_scheme_check(tagged(k), PRE)) for k in kinds}
post_ok = {k: raises(lambda k=k: T.sig_scheme_check(tagged(k), POST)) for k in kinds}
check(f"B. PRE: a tagged {', '.join(kinds)} is refused (ML-DSA-44 only, as before)",
      all(v and "ML-DSA-44 only" in v for v in pre_refused.values()), pre_refused)
check("B. POST: every one of them is admitted under any offered scheme", all(v is None for v in post_ok.values()), post_ok)
check("B. POST under ML-DSA-65 and ML-DSA-87 too", all(raises(lambda k=k, a=a: T.sig_scheme_check(tagged(k, a), POST)) is None
                                                     for k in kinds for a in ("mldsa65", "mldsa87")))
check("B. legacy_claim stays ML-DSA-44 only at both heights",
      all("ML-DSA-44 only" in (raises(lambda h=h: T.sig_scheme_check(tagged("legacy_claim"), h)) or "") for h in (PRE, POST)))
ent = {"recipient": "duty", "sender": "x", "signature": [{"public_key": KSLH["public_key"], "signature": "00", "alg": SLH}]}
check("B. an entry of another scheme in a duty tx: refused PRE, admitted POST",
      "ML-DSA-44 only" in (raises(lambda: T.sig_scheme_check(ent, PRE)) or "") and raises(lambda: T.sig_scheme_check(ent, POST)) is None)
check("B. an untagged ML-DSA-44 duty is admitted at both heights",
      all(raises(lambda h=h: T.sig_scheme_check({"recipient": "duty", "signature": "00"}, h)) is None for h in (PRE, POST)))

# ---- C. key_authorized: an account made with a key of another scheme --------------------------------------------
for kd, name in ((KSLH, "SLH-DSA"), (K65, "ML-DSA-65")):
    create_account(kd["address"], balance=10 ** 12)
    kv_ops.account_set_field(kd["address"], "public_key", kd["public_key"])
    check(f"C. an {name} account's own key acts for it POST, not PRE",
          A.key_authorized(kd["public_key"], kd["address"], POST) and not A.key_authorized(kd["public_key"], kd["address"], PRE))
check("C. another SLH-DSA key never acts for that account (its address is not the one this key derives)",
      not A.key_authorized(OTHER_SLH["public_key"], KSLH["address"], POST))
check("C. the SLH-DSA key does not act for an address it was never published for",
      not A.key_authorized(KSLH["public_key"], K65["address"], POST))
create_account(K44["address"], balance=10 ** 12)
kv_ops.account_set_field(K44["address"], "public_key", K44["public_key"])
check("C. an ML-DSA-44 account acts exactly as before at both heights",
      A.key_authorized(K44["public_key"], K44["address"], PRE) and A.key_authorized(K44["public_key"], K44["address"], POST))

# ---- D. key_authorized: an auth config holding [alg, pubkey] (a #216 scheme switch) ------------------------------
SW = generate_keydict(); SW_SIGNER = generate_keydict(SLH)
cfg = {"v": 1, "keys": [[SLH, SW_SIGNER["public_key"]]], "sign": ["ID", 0], "reconf": ["ID", 0]}
acc_doc = {"public_key": SW["public_key"], "auth": cfg}
check("D. a switched account's SLH-DSA signer acts for it POST, not PRE",
      A.key_authorized(SW_SIGNER["public_key"], SW["address"], POST, acc=acc_doc)
      and not A.key_authorized(SW_SIGNER["public_key"], SW["address"], PRE, acc=acc_doc))
check("D. its rotated-away ML-DSA-44 key no longer does", not A.key_authorized(SW["public_key"], SW["address"], POST, acc=acc_doc))

# ---- E. key_valid_at follows the JUDGING block ---------------------------------------------------------------------
check("E. legacy SLH-DSA key: valid evidence judged POST, not judged PRE",
      A.key_valid_at(KSLH["public_key"], KSLH["address"], 100, POST) and not A.key_valid_at(KSLH["public_key"], KSLH["address"], 100, PRE))
create_account(SW["address"], balance=10 ** 12)
kv_ops.auth_history_put(SW["address"], 50, 1, A.key_digests(cfg["keys"]))
check("E. switched account: its [alg, pubkey] signer is in the history POST, not PRE",
      A.key_valid_at(SW_SIGNER["public_key"], SW["address"], 60, POST) and not A.key_valid_at(SW_SIGNER["public_key"], SW["address"], 60, PRE))

# ---- F. block signature ----------------------------------------------------------------------------------------------
def signed_block(kd, h, signer=None):
    b = {"block_number": h, "block_hash": secrets.token_hex(32), "parent_hash": secrets.token_hex(32), "block_creator": kd["address"],
         "block_timestamp": 1}
    s = signer or kd
    return B.sign_block(b, s["private_key"], s["public_key"], alg=s.get("alg"))


check("F. a block signed by an SLH-DSA winner verifies POST", B.verify_block_signature(signed_block(KSLH, POST)))
check("F. ...and is refused PRE (no such winner key before the gate)", not B.verify_block_signature(signed_block(KSLH, PRE)))
check("F. a block signed by another SLH-DSA key is refused", not B.verify_block_signature(signed_block(KSLH, POST, OTHER_SLH)))
check("F. an ML-DSA-44 winner's block verifies at both heights",
      B.verify_block_signature(signed_block(K44, PRE)) and B.verify_block_signature(signed_block(K44, POST)))
fake = signed_block(KSLH, POST); fake["block_signature"]["signature"] = sign(KSLH["private_key"], b"other", alg=SLH)
check("F. a signature over another message is refused", not B.verify_block_signature(fake))

# ---- G. block equivocation by an SLH-DSA validator ------------------------------------------------------------------
bn, parent = POST - 10, secrets.token_hex(32)
ha, hb = secrets.token_hex(32), secrets.token_hex(32)
proof = {"block_number": bn, "parent_hash": parent, "public_key": KSLH["public_key"],
         "block_hash_a": ha, "signature_a": sign(KSLH["private_key"], B._block_sig_message_fields(bn, parent, ha), alg=SLH),
         "block_hash_b": hb, "signature_b": sign(KSLH["private_key"], B._block_sig_message_fields(bn, parent, hb), alg=SLH)}
check("G. an SLH-DSA validator's double-signed slot is convicted POST — the offender is its own address",
      B.verify_equivocation_proof(proof, POST) == (KSLH["address"], bn), B.verify_equivocation_proof(proof, POST))
# judged PRE the verdict is the old code's: the offender is the address the key derives as ML-DSA-44 — a phantom with no
# account and no stake — never the SLH-DSA account itself (history replays exactly)
_pre = B.verify_equivocation_proof(proof, PRE)
check("G. ...and judged PRE it does not convict the SLH-DSA account (the old verdict: a phantom ML-DSA-44 address)",
      _pre is None or (_pre[0] != KSLH["address"] and _pre[0] == make_address(KSLH["public_key"])), _pre)
bad = dict(proof, signature_b=sign(OTHER_SLH["private_key"], B._block_sig_message_fields(bn, parent, hb), alg=SLH))
check("G. a pair signed by two different keys is no evidence", B.verify_equivocation_proof(bad, POST) is None)

# ---- H. attestation equivocation by an ML-DSA-65 validator ----------------------------------------------------------
ep = 3
a1 = T.construct_attestation_tx(K65, ep, "aa" * 32, ep * P.EPOCH_LENGTH + 5)
a2 = T.construct_attestation_tx(K65, ep, "bb" * 32, ep * P.EPOCH_LENGTH + 5)
check("H. an attestation by an ML-DSA-65 key names its scheme (its alg rides in its txid)", a1.get("alg") == M65)
r_post = T.verify_attestation_equivocation_proof({"attest_a": a1, "attest_b": a2}, POST)
r_pre = T.verify_attestation_equivocation_proof({"attest_a": a1, "attest_b": a2}, PRE)
check("H. two conflicting ML-DSA-65 attestations convict their validator POST", bool(r_post) and r_post[0] == K65["address"], r_post)
check("H. ...and convict nobody judged PRE", r_pre is None, r_pre)
forged = dict(a2, alg="mldsa44")
check("H. an attestation re-labelled with another scheme is no evidence",
      T.verify_attestation_equivocation_proof({"attest_a": a1, "attest_b": forged}, POST) is None)

# ---- I. messaging -----------------------------------------------------------------------------------------------------
base = P.SIG_SCHEME_SIZES["mldsa44"][0] + P.SIG_SCHEME_SIZES["mldsa44"][1]
check("I. an envelope's cap grows by exactly what the sender's scheme carries beyond ML-DSA-44",
      witness_extra(K44["public_key"]) == 0
      # (an SLH-DSA key may be of either set: room for the larger, 128f's, signature)
      and witness_extra(KSLH["public_key"]) == max(sum(P.SIG_SCHEME_SIZES[a][:2]) for a in (SLH, "slhdsa128f")) - base
      and witness_extra(K65["public_key"]) == sum(P.SIG_SCHEME_SIZES[M65][:2]) - base and witness_extra("zz") == 0)
msg = unhex("cd" * 32)
s_slh = sign(KSLH["private_key"], msg, alg=SLH)
check("I. a message signed with an SLH-DSA key verifies under that key", verify_with_key(s_slh, KSLH["public_key"], msg))
check("I. ...not over another message, and never as another scheme's signature",
      not verify_with_key(s_slh, KSLH["public_key"], unhex("ce" * 32)) and not verify(s_slh, KSLH["public_key"], msg))
check("I. an ML-DSA-44 message verifies as before", verify_with_key(sign(K44["private_key"], msg), K44["public_key"], msg))

# ---- J. the hybrid messaging key ----------------------------------------------------------------------------------------
MK = generate_keydict()
create_account(MK["address"], balance=10 ** 12)
hyb = {"sender": MK["address"], "recipient": "msgkey", "amount": 0, "fee": 0, "kem_pub": "ab" * 1184 + "cd" * 32}
pre_v, post_v = raises(lambda: T._validate_msgkey(copy.deepcopy(hyb), PRE)), raises(lambda: T._validate_msgkey(copy.deepcopy(hyb), POST))
check("J. a hybrid ML-KEM-768 + X25519 key (2432 hex) is accepted POST", post_v is None, post_v)
check("J. ...and refused PRE (the ML-KEM key alone, as before)", pre_v is not None and "2368" in pre_v, pre_v)
check("J. any other length is refused POST", raises(lambda: T._validate_msgkey(dict(hyb, kem_pub="ab" * 1200), POST)) is not None)

OLD = "ef" * 1184
kv_ops.account_set_field(MK["address"], "kem_pub", OLD)
up = dict(hyb, kem_pub=OLD + "12" * 32)
check("J. upgrading a bound ML-KEM key to hybrid (the same key + X25519) is free once POST",
      raises(lambda: T._validate_msgkey(copy.deepcopy(up), POST)) is None, raises(lambda: T._validate_msgkey(copy.deepcopy(up), POST)))
check("J. ...a free change to a hybrid key that does NOT extend the bound one is refused (rotation pays)",
      "minimum fee" in (raises(lambda: T._validate_msgkey(dict(up, kem_pub="aa" * 1184 + "12" * 32), POST)) or ""))
kv_ops.account_set_field(MK["address"], "kem_pub", OLD + "12" * 32)
check("J. ...and once hybrid, a further free change is refused: the free upgrade happens once per account",
      "minimum fee" in (raises(lambda: T._validate_msgkey(dict(up, kem_pub=OLD + "34" * 32), POST)) or ""))

print(f"\n{'ALL PASS — every offered scheme signs for every surface' if not fails else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)

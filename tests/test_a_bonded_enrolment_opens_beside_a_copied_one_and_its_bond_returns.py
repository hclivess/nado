"""A bonded enrolment opens beside a copied one, and its bond comes back (protocol.py "A COPIED CERTIFICATE BLOCKS
NOBODY WHO BONDS", TPM_ENROL_BOND_HEIGHT; 2026-12-19 attestation review F1).

An endorsement chain is public and a chip's first enrolment is free, so a stranger holding a copy could keep an
enrolment of the chip open and its owner was refused for as long as they kept it up. From the gate:

  * the owner's free tpm_enrol is still refused while the stranger's record is live — the first slot stays one;
  * the same tpm_enrol carrying exactly TPM_ENROL_BOND opens beside it; any other amount, a bond the sender does not
    hold, a refund address that is not an address, or a bond on any other enrolment message is refused;
  * a bond does not lift an EXPIRED record's retry spacing for the opener that failed it;
  * apply moves the bond sender -> HOLD_ESCROW and writes one hold row naming the reserved "tpm_enrol" -> the refund
    address, released at the new record's expiry; revert restores every balance and removes the row exactly;
  * release_holds pays it back at that height (and its revert puts it back), and no account can `auth` unhold it,
    because no account can sign as "tpm_enrol";
  * the spend ledgers count the bond against the balance.
Below the gate (generation 29 only; from the next reroll the rule holds from block 1) a bond is refused and the live
record holds the owner out, exactly as before.

Real validate_transaction and the real apply paths over a throwaway state DB; the endorsement-chain kernel is stubbed,
as in test_a_copied_certificate_cannot_lock_a_chip_out_of_enrolment.
Run: python3 tests/test_a_bonded_enrolment_opens_beside_a_copied_one_and_its_bond_returns.py
"""
import logging
import os
import struct
import sys
import tempfile

os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-enrol-bond-")       # never the live database (assign)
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
from ops.address_ops import validate_address                           # noqa: E402
from signatures import generate_keydict, sign, unhex                   # noqa: E402

FAILED = []
LOG = logging.getLogger("t")
G = P.TPM_ENROL_BOND_HEIGHT
BOND = P.TPM_ENROL_BOND


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f"   {detail}"))
    if not cond:
        FAILED.append(name)


CH = ["chal-a" + "q" * 44, "chal-b" + "q" * 44]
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


def stranger_rec(ek, h, owner, tag, state=None):
    p = aik_area(tag.encode())
    rec = E.new_record(ek, EK_SPKI, E.aik_name_hex(p), p, owner, h, list(CH), pool=[[c, 1] for c in CH], k=2)
    if state:
        rec["state"] = state
    return rec, E.enrol_id(P.CHAIN_ID, ek, E.aik_name_hex(p))


def put_open(ek, rec, eid):
    kv_ops.tpm_enrol_set(eid, rec)
    kv_ops.tpm_enrol_open_set(ek, eid)


def enrol_tx(kd, h, nonce, amount=0, refund=None, recipient="tpm_enrol"):
    data = {"ek": ["30" * 40], "pub": aik_area(nonce.encode()).hex()}
    if recipient != "tpm_enrol":
        data = {"id": "ab" * 16, "commit": "cd" * 32}
    if refund is not None:
        data["refund"] = refund
    t = {"sender": kd["address"], "recipient": recipient, "amount": amount, "fee": 0, "timestamp": 1,
         "data": data, "nonce": nonce, "public_key": kd["public_key"], "max_block": h, "chain_id": P.CHAIN_ID}
    t["txid"] = T.create_txid(t)
    t["signature"] = sign(private_key=kd["private_key"], message=unhex(t["txid"]))
    return t


def verdict(t, h):
    try:
        T.validate_transaction(t, LOG, block_height=h)
        return "accepted"
    except Exception as e:                                             # noqa: BLE001
        return f"{type(e).__name__}: {e}"


def bal(a):
    return int((A.get_account(a, create_on_error=False) or {}).get("balance", 0))


owner, stranger, poor, wallet = generate_keydict(), generate_keydict(), generate_keydict(), generate_keydict()
A.change_balance(owner["address"], 25 * 10 ** 10, LOG)
A.change_balance(stranger["address"], 25 * 10 ** 10, LOG)
A.change_balance(poor["address"], BOND - 1, LOG)

# --- the stranger's copied-certificate record is live on the owner's chip ---------------------------------------------
EK = "e1" * 32
CUR["ek"] = EK
h = G + 400
srec, seid = stranger_rec(EK, h - 30, stranger["address"], "s0")
put_open(EK, srec, seid)
check("the stranger's record is live at the test height", h < E.expiry(srec))

v = verdict(enrol_tx(owner, h, "o1"), h)
check("the owner's FREE enrolment is still refused beside a live one (the first slot stays one)",
      "already has an enrolment in progress" in v and "enrolment bond" in v, v)
t_bond = enrol_tx(owner, h, "o2", amount=BOND, refund=wallet["address"])
v = verdict(t_bond, h)
check("the same enrolment carrying exactly the bond opens beside it", v == "accepted", v)
v = verdict(enrol_tx(owner, h, "o3", amount=BOND // 2), h)
check("any other amount is refused", "carries no amount" in v, v)
v = verdict(enrol_tx(owner, h, "o4", amount=BOND + 1), h)
check("a larger amount is refused too", "carries no amount" in v, v)
v = verdict(enrol_tx(poor, h, "p1", amount=BOND), h)
check("a bond the sender does not hold is refused", "send it the bond first" in v, v)
v = verdict(enrol_tx(owner, h, "o5", amount=BOND, refund="not-an-address"), h)
check("a refund address that is not an address is refused", "refund address" in v, v)
v = verdict(enrol_tx(owner, h, "o6", amount=BOND, refund="tpm_enrol"), h)
check("a reserved name as the refund address is refused", "refund address" in v, v)
v = verdict(enrol_tx(owner, h, "c1", amount=BOND, recipient="tpm_commit"), h)
check("no other enrolment message may carry a bond", "carries no amount" in v, v)
check("the spend ledgers count the bond against the balance", T._spend_costs(t_bond) == (BOND, 0))

# --- an expired record's retry spacing still holds its own opener, bonded or not -----------------------------------------
EK2 = "e2" * 32
CUR["ek"] = EK2
frec, feid = stranger_rec(EK2, h - 400, stranger["address"], "f0", state=E.STATE_FAILED)
put_open(EK2, frec, feid)
kv_ops.tpm_retry_set(E.retry_key(frec, h), 6)
at = max(h, E.expiry(frec))
ready = E.retry_ready_at(frec, 6, at)
check("(the failed record is expired and its opener's spacing runs past it)", at >= E.expiry(frec) and ready > at)
v = verdict(enrol_tx(stranger, at, "f1", amount=BOND), at)
check("a bond does not lift the failing opener's own retry spacing", f"can enrol again from block {ready}" in v, v)
v = verdict(enrol_tx(owner, at, "f2"), at)
check("while the owner enrols free once the record has expired", v == "accepted", v)

# --- apply escrows the bond as a hold row; revert is exact ----------------------------------------------------------
CUR["ek"] = EK
ob, eb, wb = bal(owner["address"]), bal(P.HOLD_ESCROW), bal(wallet["address"])
A.reflect_transaction(t_bond, LOG, block_height=h)
release = h + E.enrol_window(h)
row = kv_ops.hold_get(release, t_bond["txid"])
check("apply debits the bond from the sender", bal(owner["address"]) == ob - BOND, (ob, bal(owner["address"])))
check("and credits it to HOLD_ESCROW", bal(P.HOLD_ESCROW) == eb + BOND)
check("as one hold row: the reserved holder -> the refund address, the bond, released at the record's expiry",
      row is not None and row[0] == "tpm_enrol" and row[1] == wallet["address"] and int(row[2]) == BOND, row)
new_eid = E.enrol_id_for(P.CHAIN_ID, EK, E.aik_name_hex(aik_area(b"o2")), owner["address"], h)
check("the release is the new record's own expiry", E.expiry(kv_ops.tpm_enrol_get(new_eid)) == release)
check("the bonded record opened and took the chip's marker", kv_ops.tpm_enrol_open_for_ek(EK) == new_eid)
check("no account can sign as the row's holder, so no auth unhold can return it early",
      not validate_address("tpm_enrol", allow_reserved=False) and row[0] != owner["address"])
v = verdict(enrol_tx(stranger, h + 1, "s9"), h + 1)
check("the stranger's next FREE enrolment is now refused behind the owner's live one",
      "already has an enrolment in progress" in v, v)

A.reflect_transaction(t_bond, LOG, block_height=h, revert=True)
check("revert returns the bond to the sender and empties the escrow exactly",
      bal(owner["address"]) == ob and bal(P.HOLD_ESCROW) == eb, (bal(owner["address"]), bal(P.HOLD_ESCROW)))
check("and removes the hold row", kv_ops.hold_get(release, t_bond["txid"]) is None)
check("and restores the stranger's marker", kv_ops.tpm_enrol_open_for_ek(EK) == seid)

# --- the bond comes back at expiry ------------------------------------------------------------------------------------
A.reflect_transaction(t_bond, LOG, block_height=h)
A.release_holds(release - 1, LOG)
check("nothing is paid the block before expiry", kv_ops.hold_get(release, t_bond["txid"]) is not None
      and bal(wallet["address"]) == wb)
A.release_holds(release, LOG)
check("at the record's expiry the bond is paid to the refund address", bal(wallet["address"]) == wb + BOND
      and bal(P.HOLD_ESCROW) == eb and kv_ops.hold_get(release, t_bond["txid"]) is None)
A.release_holds(release, LOG, revert=True)
check("rolling the release back puts the bond back in escrow under its row",
      bal(wallet["address"]) == wb and bal(P.HOLD_ESCROW) == eb + BOND
      and kv_ops.hold_get(release, t_bond["txid"]) is not None)
A.reflect_transaction(t_bond, LOG, block_height=h, revert=True)
check("and the bond's own block then reverts cleanly", bal(owner["address"]) == ob and bal(P.HOLD_ESCROW) == eb)

t_self = enrol_tx(owner, h, "o7", amount=BOND)
check("with no refund address the bond goes back to the sender", T.tpm_enrol_refund_to(t_self) == owner["address"])

# --- the enrolment app asks for exactly this bond, and offers it on exactly this refusal ------------------------------
import re as _re
_rs = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "apps", "nado-tpm-attest", "src", "enrol.rs")).read()
_m = _re.search(r"pub const ENROL_BOND: u64 = ([0-9_]+);", _rs)
check("the app's ENROL_BOND is protocol.TPM_ENROL_BOND", _m and int(_m.group(1).replace("_", "")) == P.TPM_ENROL_BOND)
check("the app's ENROL_BOND_NADO is the same amount in NADO",
      f'pub const ENROL_BOND_NADO: &str = "{P.TPM_ENROL_BOND // 10 ** 10}";' in _rs)
check("the app keys its offer on the node's own refusal words",
      'const CHIP_BUSY: &str = "this chip already has an enrolment in progress";' in _rs
      and 'const BOND_CLAUSE: &str = "enrolment bond";' in _rs
      and f"enrolment bond" in (T.P_TPM_ENROL_BOND_TEXT + " enrolment bond"))
check("and its below-gate fallback on the node's own words (BOND_REFUSED)",
      'const BOND_REFUSED: &str = "carries no amount";' in _rs)

# --- a bond the run asked for and did not spend goes back at the transfer fee the node asks of its scheme ----------------
_fee = _re.search(r"fn transfer_fee\(alg: &str\) -> u64 \{(.*?)\n\}", _rs, _re.S).group(1)
_mult = {}
for _names, _m in _re.findall(r'((?:"[a-z0-9]+"\s*\|?\s*)+)=> (\d+)', _fee):
    for _n in _re.findall(r'"([a-z0-9]+)"', _names):
        _mult[_n] = int(_m)
_default = int(_re.search(r"_ => (\d+)", _fee).group(1))
check("the app's MIN_TX_FEE is protocol.MIN_TX_FEE", f"const MIN_TX_FEE: u64 = {P.MIN_TX_FEE};" in _rs)
check("its transfer fee multiple is the protocol's for every offered scheme",
      all(_mult.get(a, _default) == P.SIG_SCHEME_SIZES[a][2] for a in P.SIG_SCHEMES_OFFERED),
      {a: (_mult.get(a, _default), P.SIG_SCHEME_SIZES[a][2]) for a in P.SIG_SCHEMES_OFFERED})
check("and an unknown scheme pays the largest", _default == max(v[2] for v in P.SIG_SCHEME_SIZES.values()))
check("the finished run returns what it holds before it reports done",
      _rs.index("return_unneeded(relay, keys, signer, vouch_for, bond_told && !bond_spent);") < _rs.index('DONE: this chip is enrolled'))
_sb = _rs[_rs.index("fn send_back("):]
_sb = _sb[:_sb.index("\n}\n")]
check("the refund transfer names its earliest block (tip + TX_INCLUSION_DELAY) like every other tx the app sends",
      'json!(tip + 8)' in _sb and '"min_block"' in _sb and P.TX_INCLUSION_DELAY == 8)
check("a run whose bond was spent does not report it as never arrived",
      "return_unneeded(relay, keys, signer, vouch_for, bond_told && !bond_spent);" in _rs
      and "if amount > 0 { bond_spent = true; }" in _rs)
_ru = _rs[_rs.index("fn return_unneeded("):]
_ru = _ru[:_ru.index("\nfn send_back(")]
check("the refund says sent only when a block carried it — not on a balance a dead or lying relay answers with 0 (2.3.33)",
      "Ok(true) => println!" in _ru and "balance(relay, signer) < amount" not in _ru
      and "Ok(await_inclusion(relay, &txid, max_block))" in _rs)
_rt = _rs[_rs.index("fn returnable("):]
_rt = _rt[:_rt.index("\n}\n")]
check("a refund never moves more than the bond: coins the owner keeps in a self-enrolled identity stay there (2.3.33)",
      "balance.min(ENROL_BOND)" in _rt)
check("the app bonds only when the chain asked for a bond — an identity that merely holds 10 NADO opens free (2.3.35)",
      "let funded = need_bond && !bond_refused && balance(relay, signer) >= ENROL_BOND;" in _rs
      and "let funded = !bond_refused" not in _rs)
_ew = _rs[_rs.index("fn enrol_with("):_rs.index("fn enrol_once(")]
check("a run that ends in an error returns what its identity holds to this run's wallet",
      "if r.is_err() {" in _ew and "return_unneeded(relay, keys, signer, vouch_for, false);" in _ew)
check("the busy-chip corroboration compares machines, not host strings",
      ".filter(|r| machine(&r.host) != machine(&relay.host))" in _rs
      and '"get.nadochain.com" | "38.242.201.206"' in _rs)

# --- below the gate: exactly the old rule -----------------------------------------------------------------------------
if G > 1:
    lo = G - 1
    EK3 = "e3" * 32
    CUR["ek"] = EK3
    lrec, leid = stranger_rec(EK3, lo - 30, stranger["address"], "l0")
    put_open(EK3, lrec, leid)
    v = verdict(enrol_tx(owner, lo, "b1", amount=BOND), lo)
    check("below the gate a bond is refused (a tpm_enrol carries no amount)",
          "carries no amount" in v and "enrolment bond" not in v, v)
    v = verdict(enrol_tx(owner, lo, "b2"), lo)
    check("and the live record holds the owner out, with the old message",
          "already has an enrolment in progress" in v and "enrolment bond" not in v, v)
    tb = enrol_tx(owner, lo, "b3", amount=BOND)
    ob = bal(owner["address"])
    A.apply_tpm_enrol_bond(tb, lo, LOG)
    check("and apply below the gate escrows nothing", bal(owner["address"]) == ob
          and kv_ops.hold_get(lo + E.enrol_window(lo), tb["txid"]) is None)
else:
    print("SKIP  below-gate checks: the rule holds from block 1 on this generation")

print("ALL PASS" if not FAILED else f"{len(FAILED)} FAILURES")
sys.exit(1 if FAILED else 0)

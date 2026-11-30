"""The referral tree and reusable invites (protocol.py "THE REFERRAL TREE", REFERRAL_TREE_HEIGHT; issue #214) — tested
under BOTH rule sets: below the gate every verdict, record and epoch weight is exactly the old one, so history replays.

The operator's design (2026-11-29/30): a pyramid "dynamic so it can go deep smoothly" — 10 % to the referrer, halving
each level up, cut from the newcomer's own share; reusable invites for printed stickers ("they don't want it to expire"),
refillable, withdrawn by the owner at any time; "once per identity, ever"; "refs should have ids … part of the sticker";
"make sure that there is no way to abuse the system". Pins, through the real validate and apply paths:
  weights   scale 10 240 from the gate epoch, total exactly scale x the unscaled total; 10 %, 5 %, 2.5 % up a chain;
            an absent ancestor's level stays with the newcomer while deeper ones still pay; 11 levels and no 12th; a
            cycle stops; a ring of equal weights ends where it started; the window and a later link behave as before;
            every epoch below the gate is byte-identical to the one-level rule;
  sticker   {key, gift, claims} escrows gift x claims, never expires; each claim pays one gift; the last one spends it;
            refill (owner only, exact amount) reopens it; withdrawal (owner only, any time) returns gift x remaining and
            ends it; every one of these reverts exactly;
  one gift  an identity that took a gift (from either kind of invite) is refused a second, anywhere; two claims by one
            identity cannot share a block; the marker reverts exactly and is no swap (htlc_get);
  history   below the gate a reusable lock and a refill are refused, a single-use claim writes no marker, and the
            uniqueness keys are the old ones;
  carry     a sticker carries open and spent with its count; the escrow balances with invite_held.

Run: python3 tests/test_the_referral_tree_halves_up_the_chain_and_a_sticker_pays_once_per_identity.py
"""
import os, sys, tempfile, logging
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado_reftree_")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
logger = logging.getLogger("reftree"); logger.addHandler(logging.NullHandler())
from genesis import create_indexers
create_indexers()

import protocol as P
from protocol import INVITE_ESCROW, MIN_TX_FEE, CHAIN_ID
from ops import kv_ops
from ops.account_ops import create_account, get_account, reflect_transaction
from ops.transaction_ops import (validate_transaction, reserved_uniqueness_keys, create_txid, invite_id_of,
                                 invite_claim_message, invite_held, _escrow_release)
from ops.dividend_ops import referral_split
from signatures import generate_keydict, sign, unhex

GATE = P.REFERRAL_TREE_HEIGHT
TREE = GATE + 10                         # a landing height under the new rules
PRE = GATE - 5000                        # one under the old rules (generation 29 before the gate)
EG = GATE // P.EPOCH_LENGTH              # the gate epoch
assert P.CHAIN_GENERATION != 29 or GATE == 510000, "the live gate value moved"
assert GATE % P.EPOCH_LENGTH == 0, "the gate is an epoch boundary"

import _harness
_report = _harness.Report()
check = _report.run


def keyed(balance=0, attested=False):
    kd = generate_keydict()
    create_account(kd["address"], balance=balance)
    kv_ops.account_set_field(kd["address"], "public_key", kd["public_key"])
    if attested:
        kv_ops.account_set_field(kd["address"], "devkey", "webauthn:" + kd["address"][:16])
        kv_ops.recert_put(kd["address"], 1)
    return kd


def bal(a):
    return (get_account(a) or {}).get("balance", 0)


_n = [0]


def signed(kd, recipient, data, amount=0, fee=0, target=TREE):
    _n[0] += 1
    tx = {"sender": kd["address"], "recipient": recipient, "amount": amount, "fee": fee, "data": data,
          "timestamp": 1, "nonce": f"n{_n[0]}", "public_key": kd["public_key"], "max_block": target, "chain_id": CHAIN_ID}
    tx["txid"] = create_txid(tx); tx["signature"] = sign(kd["private_key"], unhex(tx["txid"]))
    return tx


def ok(tx):
    validate_transaction(tx, logger, block_height=tx["max_block"])


def refused(tx, substr):
    try:
        ok(tx)
    except AssertionError as e:
        assert substr in str(e), f"refused for the wrong reason: {e}"
        return
    raise RuntimeError(f"accepted {tx['recipient']} {tx['data'] if isinstance(tx['data'], dict) else ''}"[:200])


def apply(tx, revert=False):
    reflect_transaction(tx, logger, block_height=tx["max_block"], revert=revert)


OWNER = keyed(balance=100_000_000)
STICK = generate_keydict()               # the sticker's throwaway link key
SID = invite_id_of(STICK["public_key"])
GIFT = 1_000_000


def lock(kd=OWNER, key=STICK, gift=GIFT, claims=3, amount=None, target=TREE):
    return signed(kd, "invite_lock", {"key": key["public_key"], "gift": gift, "claims": claims},
                  amount=gift * claims if amount is None else amount, fee=MIN_TX_FEE, target=target)


def claim(kd, iid=SID, key=STICK, target=TREE):
    return signed(kd, "invite_claim", {"id": iid, "key": key["public_key"],
                                       "sig": sign(key["private_key"], invite_claim_message(iid, kd["address"]))},
                  target=target)


def refill(kd=OWNER, iid=SID, claims=2, amount=None, target=TREE):
    return signed(kd, "invite_lock", {"id": iid, "claims": claims}, amount=GIFT * claims if amount is None else amount,
                  fee=MIN_TX_FEE, target=target)


def withdraw(kd=OWNER, iid=SID, target=TREE):
    return signed(kd, "invite_refund", {"id": iid}, target=target)


# ------------------------------------------------------------------ weights

def link(newcomer, referrer, epoch):
    kv_ops.referral_set(newcomer, referrer, epoch * P.EPOCH_LENGTH + 5)


S, F = P.REFERRAL_TREE_SCALE, P.REFERRAL_TREE_FIRST


def t_tree_halves_up_the_chain():
    E = EG + 10
    a, b, c, d, x = "tA", "tB", "tC", "tD", "tX"           # d <- c <- b <- a: d is the newcomer, a the top
    link(b, a, EG); link(c, b, EG); link(d, c, E)
    w = {a: 100, b: 100, c: 100, d: 1000, x: 7}
    out = referral_split(dict(w), E)
    assert sum(out.values()) == S * sum(w.values()), "the total is exactly scale x the unscaled total"
    assert out[x] == S * 7, "an identity outside the chain keeps exactly its share"
    # d pays c 10 %, b 5 %, a 2.5 % of its base 1000 (c, b too are inside their own windows and pay up their chains)
    assert out[d] == S * 1000 - (F + F // 2 + F // 4) * 1000, out[d]
    assert F * 10 == S and (F // 2) * 20 == S, "level 1 is 10 % of the scale, level 2 5 %"
    c_gets = F * 1000                                       # from d
    b_gets = (F // 2) * 1000 + F * 100                      # from d (level 2) and c (level 1)
    assert out[c] == S * 100 + c_gets - (F + F // 2) * 100, "c receives from d and pays its own two levels"
    assert out[b] == S * 100 + b_gets - F * 100, "b receives from d and c and pays a"
    assert out[a] == S * 100 + (F // 4) * 1000 + (F // 2) * 100 + F * 100, "a receives one level from each below it"


def t_absent_level_stays_with_the_newcomer_and_deeper_ones_still_pay():
    E = EG + 20
    a, b, n = "uA", "uB", "uN"
    link(b, a, EG); link(n, b, EG)
    out = referral_split({a: 50, n: 400}, E)                # b is absent this epoch
    assert out[n] == S * 400 - (F // 2) * 400, "b's 10 % stays with the newcomer; a still takes its 5 %"
    assert out[a] == S * 50 + (F // 2) * 400


def t_eleven_levels_and_no_twelfth():
    E = EG + 30
    chain = [f"v{i:02d}" for i in range(14)]                 # v00 <- v01 <- ... <- v13 (v13 the newcomer)
    for i in range(1, 14):
        link(chain[i], chain[i - 1], EG)
    w = {chain[13]: 1000}
    w.update({c: 0 for c in chain[:13]})                     # ancestors present with no weight of their own
    out = referral_split(dict(w), E)
    for level in range(1, 12):
        anc = chain[13 - level]
        exp = (F >> (level - 1)) * 1000
        # each ancestor also pays up its own chain from a base of 0: nothing
        assert out[anc] == exp, (level, out[anc], exp)
    assert F >> (P.REFERRAL_TREE_DEPTH - 1) == 1, "the deepest level is one unit"
    assert out[chain[1]] == 0 and out[chain[0]] == 0, "the 12th and 13th ancestors receive nothing"
    assert out[chain[13]] == S * 1000 - sum(F >> k for k in range(11)) * 1000
    assert out[chain[13]] >= (S - (2 * F - 1)) * 1000, "a newcomer keeps at least 80 %"


def t_cycle_stops_and_a_ring_nets_zero():
    E = EG + 40
    ring = ["r1", "r2", "r3", "r4"]
    for i, r in enumerate(ring):
        link(r, ring[i - 1], EG)                             # r1 <- r4, r2 <- r1, ... a closed ring
    w = {r: 100 for r in ring}
    out = referral_split(dict(w), E)
    assert out == {r: S * 100 for r in ring}, "a ring of equal weights ends exactly where it started"
    kv_ops.referral_set("self1", "self1", EG * P.EPOCH_LENGTH)
    assert referral_split({"self1": 9}, E) == {"self1": S * 9}, "a self link pays nothing"


def t_window_and_later_links():
    a, n = "wA", "wN"
    link(n, a, EG + 100)
    assert referral_split({a: 1, n: 10}, EG + 99) == {a: S, n: S * 10}, "a link made after an epoch never reaches into it"
    assert referral_split({a: 1, n: 10}, EG + 100 + P.REFERRAL_EPOCHS - 1)[a] == S + F * 10, "last epoch of the window"
    assert referral_split({a: 1, n: 10}, EG + 100 + P.REFERRAL_EPOCHS) == {a: S, n: S * 10}, "the window closes"
    # an ancestor whose own link was made after the epoch ends the walk there
    top, mid, low = "wT", "wM", "wL"
    link(mid, top, EG + 300); link(low, mid, EG + 200)
    o = referral_split({top: 0, mid: 0, low: 100}, EG + 250)
    assert o[mid] == F * 100 and o[top] == 0, o


def t_epochs_below_the_gate_keep_the_one_level_rule():
    E = EG - 1
    a, b, n = "pA", "pB", "pN"
    link(b, a, E - 5); link(n, b, E - 5)
    out = referral_split({a: 10, b: 10, n: 10}, E)
    old = P.REFERRAL_SCALE
    assert out == {a: old * 10 + P.REFERRAL_SHARE * 10, b: old * 10, n: old * 10 - P.REFERRAL_SHARE * 10}, out


# ------------------------------------------------------------------ stickers

def t_old_rules_refuse_a_sticker_and_a_refill():
    refused(lock(target=PRE), "must be {key, expiry}")
    refused(refill(target=PRE), "must be {key, expiry}")
    assert "invite_refill" not in P.RESERVED_RECIPIENTS, "a refill is no new recipient name (invite_refill is a legal alias)"


def t_sticker_lock_shape():
    refused(lock(amount=GIFT * 3 - 1), "escrows its gift for every claim")
    refused(lock(claims=0), "1..")
    refused(lock(claims=P.INVITE_MAX_CLAIMS + 1), "1..")
    refused(lock(gift=0, amount=0), "positive amount")
    ok(lock())


def t_sticker_escrows_and_reverts():
    o0, e0 = bal(OWNER["address"]), bal(INVITE_ESCROW)
    tx = lock()
    apply(tx)
    assert bal(OWNER["address"]) == o0 - 3 * GIFT - MIN_TX_FEE and bal(INVITE_ESCROW) == e0 + 3 * GIFT
    assert kv_ops.invite_get(SID) == [OWNER["address"], GIFT, 0, "open", 3, 0], kv_ops.invite_get(SID)
    assert invite_held(kv_ops.invite_get(SID)) == 3 * GIFT
    refused(lock(), "already exists")
    apply(tx, revert=True)
    assert bal(OWNER["address"]) == o0 and bal(INVITE_ESCROW) == e0 and kv_ops.invite_get(SID) is None
    apply(tx)


N1, N2, N3, N4 = (keyed(attested=True) for _ in range(4))


def t_each_claim_pays_one_gift_and_marks_the_identity():
    e0 = bal(INVITE_ESCROW)
    tx = claim(N1)
    ok(tx); apply(tx)
    assert bal(N1["address"]) == GIFT and bal(INVITE_ESCROW) == e0 - GIFT
    assert kv_ops.invite_get(SID) == [OWNER["address"], GIFT, 0, "open", 2, 1]
    assert kv_ops.invite_claimed_get(N1["address"]) == SID
    assert _escrow_release(claim(N2)) == (INVITE_ESCROW, GIFT, None), "a claim's escrow outflow is one gift"
    refused(claim(N1), "already claimed an invite gift")
    apply(tx, revert=True)
    assert bal(N1["address"]) == 0 and bal(INVITE_ESCROW) == e0 and kv_ops.invite_claimed_get(N1["address"]) is None
    assert kv_ops.invite_get(SID) == [OWNER["address"], GIFT, 0, "open", 3, 0], "a claim reverts exactly"
    apply(tx)


def t_a_sticker_never_expires():
    ok(claim(N2, target=TREE + P.INVITE_MAX_TIMELOCK * 10))


def t_last_claim_spends_it_and_a_refill_reopens_it():
    for kd in (N2, N3):
        apply(claim(kd))
    assert kv_ops.invite_get(SID) == [OWNER["address"], GIFT, 0, "spent", 0, 3]
    refused(claim(N4), "no OPEN invite")
    refused(refill(kd=N4), "only the invite's owner")
    refused(refill(amount=GIFT * 2 - 1), "escrows the gift for each claim")
    refused(refill(claims=0), "refill 1..")
    o0, e0 = bal(OWNER["address"]), bal(INVITE_ESCROW)
    r = refill(claims=2)
    ok(r); apply(r)
    assert kv_ops.invite_get(SID) == [OWNER["address"], GIFT, 0, "open", 2, 3]
    assert bal(OWNER["address"]) == o0 - 2 * GIFT - MIN_TX_FEE and bal(INVITE_ESCROW) == e0 + 2 * GIFT
    apply(r, revert=True)
    assert kv_ops.invite_get(SID) == [OWNER["address"], GIFT, 0, "spent", 0, 3], "a refill reverts to spent"
    assert bal(OWNER["address"]) == o0 and bal(INVITE_ESCROW) == e0
    apply(r)


def t_owner_withdraws_at_any_time_and_it_ends():
    refused(withdraw(kd=N4), "only the referrer")
    o0, e0 = bal(OWNER["address"]), bal(INVITE_ESCROW)
    assert _escrow_release(withdraw()) == (INVITE_ESCROW, 2 * GIFT, None), "a withdrawal releases what is left"
    w = withdraw()
    ok(w); apply(w)
    assert bal(OWNER["address"]) == o0 + 2 * GIFT and bal(INVITE_ESCROW) == e0 - 2 * GIFT
    assert kv_ops.invite_get(SID) == [OWNER["address"], GIFT, 0, "withdrawn", 2, 3]
    assert invite_held(kv_ops.invite_get(SID)) == 0
    refused(claim(N4), "no OPEN invite"); refused(refill(), "withdrawn invite cannot be refilled"); refused(withdraw(), "no OPEN")
    apply(w, revert=True)
    assert kv_ops.invite_get(SID) == [OWNER["address"], GIFT, 0, "open", 2, 3] and bal(OWNER["address"]) == o0
    apply(w)


def t_one_gift_an_identity_across_both_kinds():
    single = generate_keydict(); iid = invite_id_of(single["public_key"])
    lk = signed(OWNER, "invite_lock", {"key": single["public_key"], "expiry": TREE + 5000}, amount=GIFT, fee=MIN_TX_FEE)
    ok(lk); apply(lk)
    refused(claim(N1, iid=iid, key=single), "already claimed an invite gift")
    c = claim(N4, iid=iid, key=single)
    ok(c); apply(c)
    assert kv_ops.invite_claimed_get(N4["address"]) == iid, "a single-use claim after the gate marks the identity too"
    apply(c, revert=True)
    assert kv_ops.invite_claimed_get(N4["address"]) is None


def t_old_rules_single_use_claim_marks_nothing_and_keys_are_old():
    single = generate_keydict(); iid = invite_id_of(single["public_key"])
    lk = signed(OWNER, "invite_lock", {"key": single["public_key"], "expiry": PRE + 5000}, amount=GIFT, fee=MIN_TX_FEE,
                target=PRE)
    ok(lk); apply(lk)
    old = claim(N1, iid=iid, key=single, target=PRE)
    ok(old)                                                 # N1 took a gift after the gate: the old rule does not know
    apply(old)
    assert kv_ops.invite_claimed_get(N1["address"]) == SID, "a pre-gate claim writes no marker (N1's stays its own)"
    fresh = keyed(attested=True)
    c = claim(fresh, iid=iid, key=single, target=PRE)
    assert reserved_uniqueness_keys(c) == [("invite_settle", iid)], "the old rules' keys, byte for byte"
    assert reserved_uniqueness_keys(refill()) == [("invite_settle", SID)], "a refill and a withdrawal cannot share a block"
    t = claim(fresh, target=TREE)
    assert ("invite_claimant", fresh["address"]) in reserved_uniqueness_keys(t), "one claim per identity per block"


def t_marker_is_no_swap():
    assert kv_ops.htlc_get("invclaim:" + N1["address"]) is None
    assert all(not k.startswith(("invite:", "invclaim:")) for k in kv_ops.htlc_all())


def t_carry_keeps_stickers():
    from tools.alphanet6_carryforward import carried_invites, carried_row_held
    spent_key = generate_keydict()
    rows = {SID: [OWNER["address"], GIFT, 0, "open", 2, 3],
            invite_id_of(spent_key["public_key"]): [OWNER["address"], 7, 0, "spent", 0, 9],
            "f" * 64: [OWNER["address"], 5, 0, "withdrawn", 4, 1]}
    txs = [{"recipient": "invite_lock", "data": {"key": STICK["public_key"]}},
           {"recipient": "invite_lock", "data": {"key": spent_key["public_key"]}}]
    out = carried_invites(rows, txs, [], TREE)
    assert sorted(out) == sorted([[STICK["public_key"], OWNER["address"], GIFT, 0, 2, 3],
                                  [spent_key["public_key"], OWNER["address"], 7, 0, 0, 9]]), out
    assert sum(carried_row_held(r) for r in out) == 2 * GIFT == sum(invite_held(r) for r in rows.values())


def t_the_wallet_reads_stickers_ids_and_the_one_gift_answer_from_the_node():
    # the REAL handlers lifted out of nado.py (importing nado would start a node), against this test's database
    import ast, asyncio, types
    src = open(os.path.join(ROOT, "nado.py")).read()
    keep = [n for n in ast.parse(src).body
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in ("_invite_doc", "get_invite", "invites", "referrals")]
    tip = TREE + 100
    ns = {"memserver": types.SimpleNamespace(latest_block={"block_number": tip}), "asyncio": asyncio,
          "_resp": lambda out, status=200: (status, out), "_rate_limited": lambda req, n: False, "_RL": lambda: (429, {}),
          "_q": lambda req, k, d=None: req.query.get(k, d)}
    exec(compile(ast.Module(body=keep, type_ignores=[]), "nado.py", "exec"), ns)   # noqa: S102 - our own source
    req = lambda **q: types.SimpleNamespace(query=q)   # noqa: E731
    _st, b = asyncio.run(ns["get_invite"](req(id=SID, me=N1["address"])))
    inv = b["invite"]
    assert inv["reusable"] and inv["gift"] == GIFT and inv["amount"] == GIFT and inv["remaining"] == 2 and inv["claimed"] == 3, inv
    assert inv["short_id"] == SID[:P.REFERRAL_TREE_SHORT_ID] and "claimant" not in inv, "a sticker names its fields, not the single-use ones"
    assert b["got_this"] is True and b["gift_used"] is True, b
    _st, b2 = asyncio.run(ns["get_invite"](req(id=SID, me=keyed(attested=True)["address"])))
    assert b2["got_this"] is False and b2["gift_used"] is False
    _st, b3 = asyncio.run(ns["get_invite"](req(id=SID)))
    assert "got_this" not in b3, "no `me`, no answer about anyone"
    _st, L = asyncio.run(ns["invites"](req(address=OWNER["address"])))
    assert L["invites"][SID]["reusable"] and all("short_id" in d for d in L["invites"].values())
    # the referrals view: the tree, the downline per level, and which sticker brought each referral
    import ops.account_ops as AO
    AO.get_open_registry = lambda epoch: []
    top, mid = OWNER["address"], N1["address"]
    kv_ops.referral_set(mid, top, TREE); kv_ops.referral_set(N2["address"], mid, TREE); kv_ops.referral_set(N3["address"], mid, TREE)
    _st, R = asyncio.run(ns["referrals"](req(address=top)))
    assert R["tree"] == {"active": True, "from_height": GATE, "depth": P.REFERRAL_TREE_DEPTH, "first": F, "scale": S}, R["tree"]
    assert R["share"] == [F, S] and R["downline"] == [1, 2], (R["share"], R["downline"])
    assert [r["invite"] for r in R["referred"]] == [SID[:P.REFERRAL_TREE_SHORT_ID]], R["referred"]
    assert "web.get(\"/invite\", get_invite)" in src and "web.get(\"/referrals\", referrals)" in src


for name, fn in list(globals().items()):
    if name.startswith("t_") and callable(fn):
        check(name[2:].replace("_", " "), fn)
print("ALL PASS — the referral tree halves up the chain and a sticker pays once per identity" if not _report.fails
      else f"{_report.fails} FAILURES")
sys.exit(1 if _report.fails else 0)

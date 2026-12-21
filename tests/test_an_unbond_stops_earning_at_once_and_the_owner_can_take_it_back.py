"""
AN UNBOND STOPS EARNING AT ONCE, AND CAN BE TAKEN BACK (protocol.py, UNBOND_STOPS_EARNING_HEIGHT).

Under both rule sets, one block either side of the gate:
- below it, a creator with a pending unbond is paid the whole producer cut, the anchor snapshot keeps the whole stake,
  and an `unbond` whose data says "cancel" is an ordinary unbond (history replays as it was);
- at it, the producer cut is paid only on the stake that is staying (nothing when all of it is leaving), the rest goes
  to the presence dividend and that epoch's inflow, and apply + revert return every balance exactly;
- at it, the anchor snapshot counts bonded less pending and drops a validator left below B_MIN, and a registry with
  everyone leaving is empty, which the draw answers from the open lane rather than stalling;
- at it, `unbond` {op: cancel} takes the pending request back (paid, scheme fee floor), keeps the stake and its bond
  age, and its revert restores the request byte for byte; every malformed cancel is refused;
- a cancel signs and validates under every offered signature scheme (CLAUDE.md rule 12).
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado_unbond_cancel_")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_TESTNET"] = "1"
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(os.path.expanduser(f"~/nado/{d}"), exist_ok=True)

import logging
logger = logging.getLogger("unbond_cancel"); logger.addHandler(logging.NullHandler())

from genesis import create_indexers
create_indexers()

import protocol as _P
from ops import kv_ops, reward_ops
from ops.account_ops import (create_account, get_account, reflect_transaction, registry_less_unbonding,
                             get_bonded_registry)
from ops.mining_ops import select_producer_two_lane, epoch_of
from ops.transaction_ops import create_txid, validate_transaction, construct_unbond_cancel_tx
from signatures import generate_keydict, sign, unhex
from protocol import (B_MIN, BOND_UNLOCK_DELAY, CHAIN_ID, MIN_TX_FEE, DIVIDEND_POOL, TREASURY_ADDRESS,
                      split_bonded_block_reward, EPOCH_LENGTH)

import _harness
_report = _harness.Report()
check = _report.run

G = 5000                                   # the gate under test (the live value is pinned by test_gate_reroll_transfer)
_P.UNBOND_STOPS_EARNING_HEIGHT = G
REWARD = 10 ** 10
reward_ops.block_lane = lambda block: "bonded"      # the lane draw is not under test; every block here is a bonded slot


def fresh(bonded, balance=0):
    k = generate_keydict()
    create_account(k["address"], bonded=bonded, balance=balance)
    return k


def signed(k, recipient, amount, data, max_block, fee=0):
    tx = {"sender": k["address"], "recipient": recipient, "amount": amount, "timestamp": 1, "data": data,
          "nonce": f"{recipient}{max_block}{fee}", "public_key": k["public_key"],
          "max_block": max_block, "chain_id": CHAIN_ID, "fee": fee}
    tx["txid"] = create_txid(tx); tx["signature"] = sign(k["private_key"], unhex(tx["txid"]))
    return tx


def apply(tx, h, revert=False):
    with kv_ops.write_txn():
        reflect_transaction(tx, logger=logger, block_height=h, revert=revert)


def unbond(k, amount, h):
    tx = signed(k, "unbond", amount, "", h)
    assert validate_transaction(tx, logger, block_height=h)
    apply(tx, h)
    return kv_ops.unbond_get(k["address"])


def refused(tx, h, needle):
    try:
        validate_transaction(tx, logger, block_height=h)
    except AssertionError as e:
        assert needle in str(e), f"refused for the wrong reason: {e!r} (wanted {needle!r})"
        return
    raise RuntimeError(f"accepted a cancel that should be refused ({needle})")


def balances(*addrs):
    return tuple(int((get_account(a, create_on_error=False) or {}).get("balance", 0)) for a in addrs)


def credit(creator, h, revert=False):
    with kv_ops.write_txn():
        reward_ops.credit_block_reward({"block_number": h, "block_reward": REWARD, "block_creator": creator["address"]},
                                       logger, revert=revert)


cut, div, tre = split_bonded_block_reward(REWARD)


def t_below_gate_pays_the_whole_cut():
    k = fresh(4 * B_MIN)
    unbond(k, 4 * B_MIN, G - 10)
    before = balances(k["address"], DIVIDEND_POOL)
    credit(k, G - 1)
    after = balances(k["address"], DIVIDEND_POOL)
    assert after[0] - before[0] == cut, "below the gate a pending unbond still earned the whole cut"
    assert after[1] - before[1] == div
    reg = get_bonded_registry()
    assert reg[k["address"]]["bonded"] == 4 * B_MIN     # the snapshot at an anchor below the gate is the live registry
check("below the gate a pending unbond is paid in full (history replays unchanged)", t_below_gate_pays_the_whole_cut)


def t_full_unbond_earns_nothing_at_the_gate():
    k = fresh(4 * B_MIN)
    unbond(k, 4 * B_MIN, G - 3)
    b0 = balances(k["address"], DIVIDEND_POOL, TREASURY_ADDRESS)
    inflow0 = kv_ops.dividend_inflow_get(epoch_of(G)) if hasattr(kv_ops, "dividend_inflow_get") else None
    credit(k, G)
    b1 = balances(k["address"], DIVIDEND_POOL, TREASURY_ADDRESS)
    assert b1[0] == b0[0], "a creator whose whole stake is leaving was paid"
    assert b1[1] - b0[1] == div + cut, "the withheld cut must go to the presence dividend"
    assert b1[2] - b0[2] == tre, "the treasury share is unchanged"
    if inflow0 is not None:
        assert kv_ops.dividend_inflow_get(epoch_of(G)) - inflow0 == div + cut, "the epoch inflow must carry it too"
    credit(k, G, revert=True)
    assert balances(k["address"], DIVIDEND_POOL, TREASURY_ADDRESS) == b0, "revert did not return every balance exactly"
    if inflow0 is not None:
        assert kv_ops.dividend_inflow_get(epoch_of(G)) == inflow0
check("at the gate a fully unbonding creator earns nothing; dividend gets it; revert exact", t_full_unbond_earns_nothing_at_the_gate)


def t_partial_unbond_is_pro_rata():
    k = fresh(4 * B_MIN)
    unbond(k, B_MIN, G - 3)
    b0 = balances(k["address"], DIVIDEND_POOL)
    credit(k, G + 1)
    b1 = balances(k["address"], DIVIDEND_POOL)
    held = cut * B_MIN // (4 * B_MIN)
    assert b1[0] - b0[0] == cut - held, f"paid {b1[0] - b0[0]}, want {cut - held}"
    assert b1[1] - b0[1] == div + held
    assert (b1[0] - b0[0]) + (b1[1] - b0[1]) == cut + div, "a unit was created or lost"
    credit(k, G + 1, revert=True)
    assert balances(k["address"], DIVIDEND_POOL) == b0
    k2 = fresh(4 * B_MIN)                                 # nothing pending: paid in full at the gate
    c0 = balances(k2["address"])[0]
    credit(k2, G + 2)
    assert balances(k2["address"])[0] - c0 == cut
check("at the gate a partial unbond is paid on the staying stake only, exactly", t_partial_unbond_is_pro_rata)


def t_snapshot_counts_only_the_staying_stake():
    stay = fresh(3 * B_MIN); part = fresh(3 * B_MIN); gone = fresh(2 * B_MIN)
    unbond(part, B_MIN, G + 3)
    unbond(gone, int(1.5 * B_MIN), G + 3)                 # leaves 0.5 B_MIN -> below the floor -> out
    reg = {a: e for a, e in get_bonded_registry().items() if a in (stay["address"], part["address"], gone["address"])}
    snap = registry_less_unbonding(reg)
    assert snap[stay["address"]]["bonded"] == 3 * B_MIN
    assert snap[part["address"]]["bonded"] == 2 * B_MIN, "the leaving part must be out of the next draw"
    assert gone["address"] not in snap, "a validator left below B_MIN must leave the snapshot"
    assert reg[part["address"]]["bonded"] == 3 * B_MIN, "the live registry must not be mutated"
    assert list(snap) == [a for a in reg if a in snap], "address order must be preserved"
    assert snap[part["address"]]["bond_since"] == reg[part["address"]]["bond_since"]
check("the anchor snapshot counts bonded less pending and drops a validator below B_MIN", t_snapshot_counts_only_the_staying_stake)


def t_everyone_leaving_falls_back_to_the_open_lane():
    k = fresh(2 * B_MIN)
    unbond(k, 2 * B_MIN, G + 4)
    snap = registry_less_unbonding({k["address"]: get_bonded_registry()[k["address"]]})
    assert snap == {}
    opener = generate_keydict()["address"]
    open_reg = {opener: {"fidelity": 1}}
    from ops.mining_ops import lane_of
    beacon = "ab" * 32
    slot = next(s for s in range(G, G + EPOCH_LENGTH) if lane_of(s, beacon) == "bonded")
    try:
        w = select_producer_two_lane(open_reg, snap, beacon, slot=slot)
    except Exception as e:
        raise AssertionError(f"an empty bonded snapshot must not stall the draw: {e!r}")
    assert w == opener, "a bonded slot with nobody bonded must fall back to the open lane"
check("everyone unbonding empties the snapshot and the draw falls back to the open lane", t_everyone_leaving_falls_back_to_the_open_lane)


def t_cancel_takes_it_back():
    k = fresh(4 * B_MIN, balance=10 * MIN_TX_FEE)
    since0 = kv_ops.bond_since_many([k["address"]]).get(k["address"])
    p = unbond(k, 3 * B_MIN, G - 2)
    assert p == {"amount": 3 * B_MIN, "release_block": G - 2 + BOND_UNLOCK_DELAY}
    tx = signed(k, "unbond", 0, {"op": "cancel", "amount": p["amount"], "release_block": p["release_block"]},
                G, fee=MIN_TX_FEE)
    assert validate_transaction(tx, logger, block_height=G)
    b0 = balances(k["address"])[0]
    apply(tx, G)
    acc = get_account(k["address"])
    assert kv_ops.unbond_get(k["address"]) is None, "the pending request must be gone"
    assert acc["bonded"] == 4 * B_MIN, "the stake must stay bonded"
    assert acc["balance"] == b0 - MIN_TX_FEE, "the cancel pays its fee"
    assert kv_ops.bond_since_many([k["address"]]).get(k["address"]) == since0, "the bond age must be untouched"
    c0 = balances(k["address"])[0]
    credit(k, G + 1)
    assert balances(k["address"])[0] - c0 == cut, "a taken-back stake earns again from the next block"
    credit(k, G + 1, revert=True)
    apply(tx, G, revert=True)
    assert kv_ops.unbond_get(k["address"]) == p, "revert must restore the pending request exactly"
    assert balances(k["address"])[0] == b0
    apply(tx, G)                                          # and forward again, as a re-sync would
    assert kv_ops.unbond_get(k["address"]) is None
    unbond(k, B_MIN, G + 5)                               # a new request afterwards is an ordinary one
check("a cancel keeps the stake bonded and earning, pays its fee, reverts exactly", t_cancel_takes_it_back)


def t_below_gate_cancel_data_is_an_ordinary_unbond():
    k = fresh(4 * B_MIN, balance=10 * MIN_TX_FEE)
    tx = signed(k, "unbond", B_MIN, {"op": "cancel", "amount": 0, "release_block": 0}, G - 1)
    assert validate_transaction(tx, logger, block_height=G - 1), "below the gate this is an ordinary unbond"
    apply(tx, G - 1)
    assert kv_ops.unbond_get(k["address"]) == {"amount": B_MIN, "release_block": G - 1 + BOND_UNLOCK_DELAY}
    p = kv_ops.unbond_get(k["address"])
    cancel = signed(k, "unbond", 0, {"op": "cancel", "amount": p["amount"], "release_block": p["release_block"]},
                    G - 1, fee=MIN_TX_FEE)
    try:
        validate_transaction(cancel, logger, block_height=G - 1)
    except AssertionError:
        return
    raise RuntimeError("a cancel was accepted below the gate")
check("below the gate there is no cancel; cancel-shaped data is an ordinary unbond", t_below_gate_cancel_data_is_an_ordinary_unbond)


def t_malformed_cancels_are_refused():
    k = fresh(4 * B_MIN, balance=10 * MIN_TX_FEE)
    nobody = fresh(4 * B_MIN, balance=10 * MIN_TX_FEE)
    poor = fresh(4 * B_MIN, balance=0)
    p = unbond(k, B_MIN, G + 6)
    pp = unbond(poor, B_MIN, G + 6)
    ok = {"op": "cancel", "amount": p["amount"], "release_block": p["release_block"]}
    h = G + 7
    refused(signed(k, "unbond", 0, ok, h, fee=0), h, "network fee")
    refused(signed(k, "unbond", 1, ok, h, fee=MIN_TX_FEE), h, "amount must be 0")
    refused(signed(k, "unbond", 0, dict(ok, amount=p["amount"] + 1), h, fee=MIN_TX_FEE), h, "does not match")
    refused(signed(k, "unbond", 0, dict(ok, release_block=p["release_block"] - 1), h, fee=MIN_TX_FEE), h, "does not match")
    refused(signed(k, "unbond", 0, dict(ok, amount=str(p["amount"])), h, fee=MIN_TX_FEE), h, "does not match")
    refused(signed(k, "unbond", 0, dict(ok, extra=1), h, fee=MIN_TX_FEE), h, "exactly op")
    refused(signed(nobody, "unbond", 0, ok, h, fee=MIN_TX_FEE), h, "no pending unbond")
    refused(signed(poor, "unbond", 0, {"op": "cancel", "amount": pp["amount"], "release_block": pp["release_block"]},
                   h, fee=MIN_TX_FEE), h, "does not cover the fee")
check("a cancel with no fee, coins, wrong or extra data, nothing pending, or no balance is refused", t_malformed_cancels_are_refused)


def t_every_scheme_cancels():
    H = 10 ** 7                         # past every scheme's own live height (SLH-DSA-128f went live at 609480)
    for alg in _P.SIG_SCHEMES_OFFERED:
        k = generate_keydict(alg=alg)
        create_account(k["address"], bonded=2 * B_MIN, balance=100 * MIN_TX_FEE)
        from ops.transaction_ops import construct_unbond_tx
        u = construct_unbond_tx(k, B_MIN, H)             # sealed for the key's scheme, like the cancel below
        assert validate_transaction(u, logger, block_height=H), alg
        apply(u, H)
        p = kv_ops.unbond_get(k["address"])
        tx = construct_unbond_cancel_tx(k, p["amount"], p["release_block"], H + 1)
        units = _P.SIG_SCHEME_SIZES[alg][2]
        assert tx["fee"] >= MIN_TX_FEE * units, f"{alg}: the constructor must meet the scheme's fee floor"
        assert validate_transaction(tx, logger, block_height=H + 1), alg
        apply(tx, H + 1)
        assert kv_ops.unbond_get(k["address"]) is None, alg
check("a cancel signs and validates under every offered scheme", t_every_scheme_cancels)


# ---- THE WALLET'S CANCEL, AS SHIPPED: static/interface.js's buildUnbondCancelTx and scheme layer run under node, for every
# scheme, and the node validates what they build. The withdraw shipped with a stringified amount that the node's == refused
# for months (tests/test_withdraw_amount_is_a_json_integer.mjs); this is the same hop for the cancel, read off the far side.
import json, shutil as _sh, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = open(os.path.join(ROOT, "static", "interface.js"), encoding="utf-8").read()


def fn_src(name, is_async=False):
    i = SRC.index(("async function " if is_async else "function ") + name + "(")
    j = SRC.index("{", SRC.index(")", i))
    depth = 0
    while True:
        c = SRC[j]
        depth += c == "{"
        depth -= c == "}"
        if c == "}" and depth == 0:
            return SRC[i:j + 1]
        j += 1


def const_line(prefix):
    i = SRC.index(prefix)
    return SRC[i:SRC.index("\n", i)]


def t_the_wallet_cancel_validates_in_the_node_for_every_scheme():
    node = _sh.which("node")
    if not node:
        print("SKIP  node is not installed"); return
    H = 10 ** 7
    seed = "37" * 32
    import signatures as S
    keys, pend = {}, {}
    for alg in _P.SIG_SCHEMES_OFFERED:
        kd = S.from_private_key(seed, None if alg == _P.SIG_DEFAULT else alg)
        keys[alg] = kd
        create_account(kd["address"], bonded=2 * B_MIN, balance=100 * MIN_TX_FEE)
        kv_ops.unbond_put(kd["address"], B_MIN + 7, H - 3)            # an odd amount: it must survive the wire exactly
        pend[alg] = {"amount": B_MIN + 7, "release_block": H - 3}
    helpers = "\n".join([
        fn_src("jsonEscapeAscii"), fn_src("canonicalize"), fn_src("canonicalBytes"), fn_src("blake2bHash"),
        fn_src("makeAddress"), const_line("const SIG_ML44 ="), const_line("const SIG_DST_SLH ="),
        const_line("const SIG_DST_SLH_F ="), const_line("const SIG_NAMES ="), const_line("const SIG_SLH ="),
        fn_src("schemeLib"), fn_src("schemeKeygenInput"), fn_src("schemeKeygen"), fn_src("schemeSign"), fn_src("schemeVerify"), fn_src("schemeFee"),
        fn_src("schemeOf"), fn_src("keypairFromPriv"), fn_src("createTxid"), fn_src("sigEverywhereLive"), fn_src("ml44OnlyKinds"),
        fn_src("randNonce"), "const _signOffThread = async () => null;", fn_src("finalizeTransaction", True),
        fn_src("buildUnbondCancelTx"),
    ])
    js = r"""
const C = await import(process.argv[2]);
const { blake2b, bytesToHex, hexToBytes, ml_dsa44, ml_dsa65, ml_dsa87, slh_dsa_sha2_128s, slh_dsa_sha2_128f, shake256 } = C;
const IN = JSON.parse(process.argv[3]);
const P = IN.P, CHAIN_ID = IN.chain_id, state = { latest: null };
const ADDR_PREFIX = P.ADDRESS_PREFIX, ADDR_BODY = P.ADDRESS_BODY, ADDR_CK = P.ADDRESS_CHECKSUM;
const DOMAIN_ADDRESS_V2 = P.DOMAIN_ADDRESS_V2, MIN_TX_FEE = P.MIN_TX_FEE;
const _enc = new TextEncoder();
const i18 = (k, d) => d;
""" + helpers + r"""
const out = {};
for (const a of IN.schemes) {
  const kp = keypairFromPriv(IN.seed, a === "mldsa44" ? undefined : a);
  const fee = schemeFee(kp.alg, MIN_TX_FEE);                         // what currentFeeRaw hands keepUnbondBonded
  // the wire form submit sends: the canonical encoder writes a BigInt amount as a bare JSON integer
  out[a] = canonicalize(await buildUnbondCancelTx(kp, IN.pend[a].amount, IN.pend[a].release_block, fee, IN.h, 1, true));
}
process.stdout.write(JSON.stringify(out) + "\n", () => process.exit(0));
"""
    script = os.path.join(os.environ["HOME"], "cancel.mjs")
    open(script, "w").write(js)
    pexp = {k: getattr(_P, k) for k in ("ADDRESS_PREFIX", "ADDRESS_BODY", "ADDRESS_CHECKSUM", "DOMAIN_ADDRESS_V2",
                                        "MIN_TX_FEE", "SIG_SCHEME_SIZES", "SIG_ML44_ONLY_RECIPIENTS")}
    inp = {"seed": seed, "schemes": list(_P.SIG_SCHEMES_OFFERED), "P": pexp, "chain_id": CHAIN_ID, "h": H, "pend": pend}
    r = subprocess.run([node, script, os.path.join(ROOT, "static", "vendor", "nado-crypto.js"), json.dumps(inp)],
                       capture_output=True, text=True, timeout=600, cwd=ROOT)
    assert r.returncode == 0 and r.stdout.strip(), r.stderr[-1500:]
    out = json.loads(r.stdout.strip().splitlines()[-1])
    for alg in _P.SIG_SCHEMES_OFFERED:
        tx = json.loads(out[alg])
        assert tx["data"] == {"op": "cancel", "amount": B_MIN + 7, "release_block": H - 3}, (alg, tx["data"])
        assert isinstance(tx["data"]["amount"], int), f"{alg}: the wallet's amount must reach the node as an integer"
        assert validate_transaction(dict(tx), logger, block_height=H), alg
        apply(tx, H)
        assert kv_ops.unbond_get(keys[alg]["address"]) is None, alg
check("the wallet's own cancel validates and applies in the node under every scheme",
      t_the_wallet_cancel_validates_in_the_node_for_every_scheme)


_report.done()

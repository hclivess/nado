"""A HELD TRANSFER WAITS AND THE OWNER CANCELS IT (protocol.py "DELAYED, CANCELLABLE TRANSFERS", TRANSFER_HOLD_HEIGHT;
ops/auth_ops hold_of / held_release / check_hold_limits / unhold; ops/account_ops release_holds; kv_ops hold rows).

Operator 2026-12-09, after Starknet L1's delayed transfers: "implement those two concepts". A protected account (hot key +
recovery key) may set a hold: a payment its hot key alone signs waits in escrow for `hold` blocks, the owner can cancel it
until then, and nothing else moves its coins without the recovery key. Every block below lands through validate_transaction
-> CoreClient.incorporate_block, is rolled back with rollback.rollback_one_block and re-applied, and the L1 state root must
return exactly (the land() helper of test_auth_consensus). Under BOTH rule sets:

  PRE  (below the gate): a config with `hold` is refused, `unhold` does not exist, a hot-key payment pays at once;
  POST 1. a hold needs a recovery key (signing keys alone must not satisfy reconfig) and 1..HOLD_MAX blocks;
       2. a hot-key payment waits in escrow, the release block pays the recipient, and both blocks roll back exactly;
       3. the owner cancels a held payment with the hot key (no freeze) or the recovery key alone (freeze), the coins
          come back; a paid, foreign or unknown one is refused;
       4. hot + recovery together pay at once;
       5. below reconfig nothing else moves value: a bond, an invite, a fee above the cap, giving a name away.

Run: python3 tests/test_a_held_transfer_waits_and_the_owner_cancels_it.py
"""
import os, sys, tempfile, traceback
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-hold-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

fails = 0


def check(name, fn):
    global fails
    try:
        fn(); print(f"PASS  {name}")
    except Exception as e:
        fails += 1; print(f"FAIL  {name}: {e}"); traceback.print_exc()


def refused(fn, frag=""):
    try:
        fn()
    except AssertionError as e:
        assert frag in str(e), f"wrong refusal: {e}"
        return str(e)
    raise AssertionError(f"expected a refusal containing {frag!r}")


class L:
    def __getattr__(self, n): return lambda *a, **k: None


def main():
    import genesis as _g
    _g.make_folders(); _g.create_indexers()
    from ops.key_ops import save_keys, generate_keys, keyfile_found, load_keys
    if not keyfile_found():
        save_keys(generate_keys())
    _g.make_genesis(address=load_keys()["address"], balance=0, ip="127.0.0.1", port=9173, timestamp=1786600000, logger=L())
    import protocol as P
    from ops import kv_ops
    from ops.account_ops import create_account, get_account
    from ops.data_ops import sort_list_dict
    from ops.snapshot_ops import state_fingerprint
    from ops.transaction_ops import (validate_transaction, construct_auth_tx, auth_pop, sign_entries, draft_transaction)
    from signatures import generate_keydict
    from loops.core_loop import CoreClient
    from protocol import TREASURY_ADDRESS, FINALITY_DEPTH, MIN_TX_FEE, CHAIN_ID
    import rollback
    log = L()
    core = CoreClient.__new__(CoreClient); core.logger = log
    class _Mem:
        address = "prod"; finality_depth = FINALITY_DEPTH; archive = True
        def __init__(self):
            self.latest_block = {"block_number": 0}; self.finalized_height = 0; self.ffg_finalized = 0
    core.memserver = _Mem()
    core._depth_floor_corroborated = lambda *a, **k: True
    core.maybe_checkpoint_state = lambda *a, **k: None
    core._accrual_effects = lambda *a, **k: (None, None, None)

    HOT, REC, EVE = [generate_keydict() for _ in range(3)]
    OWNER, PAYEE = HOT["address"], generate_keydict()["address"]
    for name, bal in ((OWNER, 100_000 * MIN_TX_FEE), (EVE["address"], 100_000 * MIN_TX_FEE), (PAYEE, 0), ("prod", 0),
                      (TREASURY_ADDRESS, 0)):
        create_account(name, balance=bal)
    from ops.block_ops import get_block_ends_info
    chain = [dict((get_block_ends_info(logger=log) or {}).get("latest_block") or {})]
    FEE, HOLD = MIN_TX_FEE, 3
    GATE = int(chain[-1]["block_number"]) + 6
    P.TRANSFER_HOLD_HEIGHT = GATE                      # the dormant placeholder (or 1 after a reroll) -> a reachable gate

    def height():
        return int(chain[-1]["block_number"]) + 1

    def bal(a):
        return int((get_account(a) or {}).get("balance", 0))

    def validate(tx):
        validate_transaction(tx, log, height())

    def land(txs, label):
        for tx in txs:
            validate(tx)
        parent = chain[-1]; n = int(parent["block_number"]) + 1
        block = {"block_number": n, "block_hash": f"{n:064x}", "parent_hash": parent["block_hash"], "block_creator": "prod",
                 "block_reward": 4000, "block_timestamp": 1786600000 + n * 6, "block_transactions": txs}
        before = state_fingerprint()[0]
        stxs = sort_list_dict(txs)
        core.memserver.latest_block = {"block_number": n - 1}
        CoreClient.incorporate_block(core, block, stxs)
        mid = state_fingerprint()[0]
        rollback.rollback_one_block(log, block)
        assert state_fingerprint()[0] == before, f"{label}: rollback did not restore the state root"
        core.memserver.latest_block = {"block_number": n - 1}
        CoreClient.incorporate_block(core, block, stxs)
        assert state_fingerprint()[0] == mid, f"{label}: re-apply is not deterministic"
        chain.append(block)
        return block

    def pay(signers, amount, recipient=PAYEE, fee=None):
        d = draft_transaction(OWNER, recipient, amount, None, 1786600000, "", height() + 20)
        d.pop("public_key", None); d["chain_id"] = CHAIN_ID; d["nonce"] = os.urandom(8).hex()
        d["fee"] = FEE * len(signers) if fee is None else fee
        return sign_entries(d, signers)

    def cfg(v, hold=None, keys=None, reconf=None):
        c = {"v": v, "keys": keys or [HOT["public_key"], REC["public_key"]], "sign": ["ID", 0],
             "reconf": reconf or ["THRESHOLD", 2, [["ID", 0], ["ID", 1]]]}
        if hold is not None:
            c["hold"] = hold
        return c

    def auth(signers, data):
        return construct_auth_tx(OWNER, signers, data, FEE * len(signers), height() + 20)

    def auth_set(signers, c, new_keys=()):
        return auth(signers, {"op": "set", "cfg": c, "pop": {k["public_key"]: auth_pop(OWNER, c, k) for k in new_keys}})

    def unhold(signers, at, txid):
        return auth(signers, {"op": "unhold", "at": at, "txid": txid})

    def held_of(txid):
        return [(h, r) for h, t, r in kv_ops.hold_rows() if t == txid]

    # ---- PRE ------------------------------------------------------------------------------------------------------------
    def pre():
        assert height() < GATE
        refused(lambda: validate(auth_set([HOT], cfg(1, hold=HOLD), [REC])), "exactly v, keys, sign, reconf")
        land([auth_set([HOT], cfg(1), [REC])], "protect, no hold")
        tx = pay([HOT], 500)
        land([tx], "hot-key payment below the gate")
        assert bal(PAYEE) == 500 and not kv_ops.hold_rows(), "a payment below the gate is paid at once"
        refused(lambda: validate(unhold([HOT], height() + 2, tx["txid"])), "below their gate")
    check("PRE: no hold in a config, no unhold, a hot-key payment pays at once", pre)

    while height() < GATE:
        land([], "to the gate")

    # ---- POST -----------------------------------------------------------------------------------------------------------
    def post1():
        one_key = cfg(2, hold=HOLD, keys=[HOT["public_key"]], reconf=["ID", 0])
        refused(lambda: validate(auth_set([HOT, REC], one_key)), "signing keys alone cannot satisfy")
        refused(lambda: validate(auth_set([HOT, REC], cfg(2, hold=0))), "hold must be")
        refused(lambda: validate(auth_set([HOT, REC], cfg(2, hold=P.HOLD_MAX + 1))), "hold must be")
        land([auth_set([HOT, REC], cfg(2, hold=HOLD))], "set the hold (hot + recovery: at once)")
        assert get_account(OWNER)["auth"]["hold"] == HOLD
    check("POST 1. a hold needs a recovery key and 1..HOLD_MAX blocks", post1)

    st = {}
    def post2():
        p0, o0, e0 = bal(PAYEE), bal(OWNER), bal(P.HOLD_ESCROW)
        tx = pay([HOT], 700)
        b = land([tx], "a held payment")
        at = b["block_number"] + HOLD
        assert held_of(tx["txid"]) == [(at, [OWNER, PAYEE, 700])], held_of(tx["txid"])
        assert bal(PAYEE) == p0 and bal(OWNER) == o0 - 700 - FEE and bal(P.HOLD_ESCROW) == e0 + 700
        while height() < at:
            land([], "waiting")
            assert bal(PAYEE) == p0
        land([], "the release block")            # rolled back and re-applied inside land(): the release is exact
        assert bal(PAYEE) == p0 + 700 and bal(P.HOLD_ESCROW) == e0 and not held_of(tx["txid"])
    check("POST 2. a hot-key payment waits in escrow; the release block pays it; both roll back exactly", post2)

    def post3():
        o0 = bal(OWNER)
        a = pay([HOT], 300); ba = land([a], "held a")
        b = pay([HOT], 200); bb = land([b], "held b")
        refused(lambda: validate(unhold([HOT], ba["block_number"] + HOLD + 1, a["txid"])), "no transfer of this account")
        land([unhold([HOT], ba["block_number"] + HOLD, a["txid"])], "the hot key cancels a")
        assert not held_of(a["txid"]) and bal(OWNER) == o0 - 300 - FEE - 200 - FEE + 300 - FEE
        assert not get_account(OWNER).get("auth_freeze"), "a hot-key cancel freezes nothing"
        land([unhold([REC], bb["block_number"] + HOLD, b["txid"])], "the recovery key alone cancels b")
        assert not held_of(b["txid"]) and get_account(OWNER).get("auth_freeze", 0) > height(), "a recovery cancel freezes"
        refused(lambda: validate(unhold([EVE], bb["block_number"] + HOLD, b["txid"])), "does not authorize")
        c = pay([HOT], 100); bc = land([c], "held c")
        while height() <= bc["block_number"] + HOLD:
            land([], "until c is paid")
        refused(lambda: validate(unhold([HOT], bc["block_number"] + HOLD, c["txid"])), "no transfer of this account")
        st["eve_tx"] = None
    check("POST 3. the owner cancels a held payment (hot: no freeze; recovery: freeze); paid/unknown/foreign refused", post3)

    def post4():
        p0 = bal(PAYEE)
        tx = pay([HOT, REC], 400)
        land([tx], "hot + recovery")
        assert bal(PAYEE) == p0 + 400 and not held_of(tx["txid"])
    check("POST 4. hot + recovery together pay at once", post4)

    def post5():
        def kind(recipient, amount, data="", fee=None):
            d = draft_transaction(OWNER, recipient, amount, None, 1786600000, data, height() + 20)
            d.pop("public_key", None); d["chain_id"] = CHAIN_ID; d["nonce"] = os.urandom(8).hex()
            d["fee"] = FEE if fee is None else fee
            return sign_entries(d, [HOT])
        refused(lambda: validate(kind("bond", 10 * FEE)), "only a plain payment")
        refused(lambda: validate(kind("invite_lock", 10 * FEE, {"key": EVE["public_key"], "gift": 10 * FEE, "claims": 1})),
                "only a plain payment")
        refused(lambda: validate(pay([HOT], 5, fee=P.HOLD_FEE_CAP + 1)), "a fee above")
        refused(lambda: validate(kind("alias", 0, {"op": "transfer", "name": "x", "to": PAYEE})), "giving a name away")
        validate(pay([HOT], 5, fee=P.HOLD_FEE_CAP))                       # at the cap is fine
        validate(pay([HOT, REC], 5, fee=P.HOLD_FEE_CAP + 1))              # with the recovery key there is no cap
    check("POST 5. below reconfig nothing else moves value: bond, invite, a fee above the cap, a name", post5)

    print("\nALL PASS — a held transfer waits and the owner cancels it" if not fails else f"\nFAILED: {fails}")
    return fails


if __name__ == "__main__":
    sys.exit(1 if main() else 0)

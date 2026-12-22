"""What a wallet may hand to its own node: one in-flight claim of a kind, and claims dated far enough ahead for the network to
have seen them. Each rule here answers a measured split or a pile of duplicate claims, and each applies ONLY to a transaction
arriving from its owner: gossip passes, because two nodes that refuse different gossip hold different pools and build
different blocks.

Also here: the small stores the block path reads (a batch of index rows equals the same rows one by one; which account row
counts as absent), the pool hash, and the block's evidence envelope."""
import _harness
HOME = _harness.isolate("nado-test-door-")
import threading
from unittest import mock

import memserver as MSM
from memserver import MemServer
from ops import block_ops as BO, kv_ops, mempool_door as DOOR

T = _harness.Report()
TIP = 1000


def node(pool=()):
    ms = object.__new__(MemServer)
    ms.pool_gen, ms._txid_set_cache, ms._pool_hash_cache = 0, None, None
    ms.transaction_pool, ms.arrived, ms.mempool_lock = list(pool), {}, threading.RLock()
    ms.transaction_pool_max_txs, ms.latest_block, ms.logger = 100, {"block_number": TIP}, mock.Mock()
    return ms


# The door stands before the account read, so with no account on the chain "Empty account" means: past every door rule.
MSM.get_account = lambda *a, **k: None
PAST = "Empty account"


def says(tx, user, pool=()):
    r = node(pool)._merge_transaction_validated({"max_block": TIP + 20, "sender": "alice", "txid": "new", **tx}, user, "new")
    assert r["result"] is False, r
    return r["message"]


claim = lambda nonce, **k: {"recipient": "dividend_withdraw", "data": {"nonce": nonce}, "min_block": TIP + 4, **k}
collect = lambda **k: {"recipient": "blob", "data": {"op": "collect_dividend"}, **k}
unbond = {"recipient": "withdraw", "sender": "alice", "txid": "old"}
pooled_claim = {**claim(7), "sender": "alice", "txid": "old"}

T.check("a claim needs four blocks for the network to see it: the fourth is accepted, the third refused",
        says(claim(1), True) == PAST and "min_block" in says(claim(1, min_block=TIP + 3), True))
T.check("a claim with no min_block at all is refused the same way", "min_block" in says(claim(1, min_block=0), True))
T.check("the blob that asks for the dividend follows the same rule",
        "min_block" in says(collect(), True) and says(collect(min_block=TIP + 4), True) == PAST)
T.check("any other blob is untouched by it", says({"recipient": "blob", "data": {"op": "call"}}, True) == PAST)
T.check("a second unbond withdrawal from one sender waits for the first",
        "already pending" in says({"recipient": "withdraw"}, True, [unbond]))
T.check("another sender's withdrawal is not held back by it",
        says({"recipient": "withdraw", "sender": "bob"}, True, [unbond]) == PAST)
T.check("the same dividend is claimed once, a different one passes",
        "already pending" in says(claim(7), True, [pooled_claim]) and says(claim(8), True, [pooled_claim]) == PAST)
T.check("gossip passes every one of these rules, so pools cannot differ by them",
        says(claim(1, min_block=0), False) == says(collect(), False) == says(claim(7), False, [pooled_claim])
        == says({"recipient": "withdraw"}, False, [unbond]) == PAST)
T.check("a transaction for the tip is too late, for the next block it is not",
        says({"recipient": "x", "max_block": TIP}, False) == "Target block too low"
        and says({"recipient": "x", "max_block": TIP + 1}, False) == PAST)
reg = {"recipient": "register"}
T.check("a second registration from one sender waits for the first",
        "already pending" in says(reg, True, [{**reg, "sender": "alice", "txid": "old"}]))
T.check("the single duty forms are refused from everyone, since every validator sends the merged one",
        all("Superseded" in says({"recipient": k}, u) for k in ("attest", "commit", "reveal") for u in (True, False)))
T.check("a claim whose min_block is not a number is refused, not raised",
        "min_block" in says(claim(1, min_block="soon"), True) and "min_block" in says(claim(1, min_block=None), True))
# The enrolment answers are judged where they can first land. A peer's malformed one raised here until 2026-12-22, outside
# every try, and the rest of that peer's batch was lost with it.
T.check("an enrolment answer is judged at the next block or its own first block, anything else at the tip",
        [DOOR.landing_height({"recipient": r, "min_block": m}, TIP) for r, m in
         (("tpm_commit", 0), ("tpm_reveal", TIP + 9), ("tpm_enrol", TIP + 9), ("alice", TIP + 9))] == [TIP + 1, TIP + 9, TIP, TIP])
with mock.patch.object(MSM, "validate_txid", lambda *a, **k: True):
    T.check("a peer's enrolment answer with a malformed min_block is refused, not raised",
            says({"recipient": "tpm_commit", "min_block": "x"}, False).startswith("Could not merge"))
    T.check("no kind that consensus leaves unbounded skips the account check",
            all(says({"recipient": k}, False) == PAST for k in ("tpm_ready", "blob", "heartbeat", "alias")))

# ---- the pool hash --------------------------------------------------------------------------------------------------
a, b = ({"txid": t, "sender": "s", "recipient": "r", "amount": 1, "fee": 1} for t in ("aa", "bb"))
T.check("two nodes holding the same transactions report the same pool hash, whatever order they came in",
        node([a, b]).get_transaction_pool_hash() == node([b, a]).get_transaction_pool_hash() is not None)
T.check("a different set hashes differently and an empty pool has none",
        node([a]).get_transaction_pool_hash() != node([a, b]).get_transaction_pool_hash()
        and node().get_transaction_pool_hash() is None)
ms = node([a])
before = ms.get_transaction_pool_hash()
ms.transaction_pool = [a, b]
T.check("the remembered hash is dropped when the pool changes", ms.get_transaction_pool_hash() != before)

# ---- the transaction index ------------------------------------------------------------------------------------------
rows = [(f"{i:064x}", 10 + i, f"s{i % 2}", "r") for i in range(6)]


def dump():
    with kv_ops.get_env().begin() as txn:
        return {n: [(bytes(k), bytes(v)) for k, v in txn.cursor(db=kv_ops._dbs()[n])]
                for n in ("tx", "tx_by_sender", "tx_by_recipient")}


kv_ops.tx_index_put_many(rows)
batch = dump()
for r in rows:
    kv_ops.tx_index_put(*r)
T.check("indexing the same rows again, one by one, changes nothing", dump() == batch and len(batch["tx"]) == len(rows))
kv_ops.tx_index_put_many([(rows[0][0], 999, "other", "r")])
T.check("a transaction already indexed keeps its first block", kv_ops.tx_get(rows[0][0])["block_number"] == 10)

# ---- which account row counts as no row -----------------------------------------------------------------------------
default = lambda **k: kv_ops.account_value_is_default(kv_ops._pack({**dict.fromkeys(kv_ops.ACCOUNT_FIELDS, 0), **k}))
T.check("an all-zero account row is the same as no row", default() and default(address="alice"))
T.check("any balance, any lane state and any extra field makes it a real row",
        not any(default(**{f: 1}) for f in kv_ops.ACCOUNT_FIELDS) and not default(public_key="ab"))

# ---- the evidence envelope and the child pointer --------------------------------------------------------------------
T.check("a block without an envelope relies on its transactions' own signatures", BO.check_block_auth_evidence({})[0] is True)
T.check("an envelope nothing here can read is refused", BO.check_block_auth_evidence(
    {"block_auth_evidence": {"kind": "stark"}, "block_transactions": [], "block_number": 5, "parent_hash": "00" * 32})[0] is False)
T.check("no aggregate proof is ever accepted", BO.verify_auth_proof("any", b"proof", {}) is False)
T.check("a sender with no published key resolves to none", BO.resolve_sender_pubkey("nobody") is None)
T.check("the tip has no child", BO._stamp_child({"block_number": 5})["child_hash"] is None)

T.done("ALL PASS — the mempool door, the pool hash, the transaction index and the evidence envelope")

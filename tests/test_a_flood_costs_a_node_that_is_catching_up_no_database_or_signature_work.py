"""A node far behind must not spend its catch-up on the mempool (#94; cometbft/cometbft#3398: peers flooded a node that had
just left block sync with transactions it could only re-check, and it never caught up).

A transaction made at the network's tip names a block beyond the landing window of a node more than TX_LANDING_WINDOW blocks
behind. That node must turn it away on integer compares alone, before any database read, hash or signature. Inside the
window each transaction is validated once, and every later copy (peers re-serve their pools every second) costs a set lookup.
Measured 2026-12-22 on a loaded machine: 1.2 us refused, 1.15 ms admitted, 0.9 us held already; a block carries 0.6
transactions on average.

INVARIANT: the door stays the first check of memserver._merge_transaction_validated, and it reads no database.

Run: python3 tests/test_a_flood_costs_a_node_that_is_catching_up_no_database_or_signature_work.py
"""
import _harness
HOME = _harness.isolate("nado-test-flood-behind-")
import logging
import threading

import memserver
import protocol as P

T = _harness.Report()
NETWORK_TIP, FLOOD = 800_000, 500
work = []


def spy(name, answer):
    def f(*a, **k):
        work.append(name)
        return answer
    return f


memserver.kv_ops.tx_get = spy("tx index read", None)
memserver.get_account = spy("account read", {"balance": 10 ** 12})
memserver.validate_txid = spy("hash", True)
memserver.validate_transaction = spy("signature", True)
memserver.validate_single_spending = spy("spending", True)


def node(tip):
    m = memserver.MemServer.__new__(memserver.MemServer)
    m.logger = logging.getLogger("flood")
    m._transaction_pool, m.pool_gen, m._txid_set_gen, m._txid_set_cache = [], 0, None, None
    m._inflight_lock, m._inflight_txids, m.mempool_lock = threading.Lock(), set(), threading.RLock()
    m.transaction_pool_max_txs, m.latest_block = 150_000, {"block_number": tip}
    m.maybe_watchtower_slash = lambda tx: None
    work.clear()
    return m


flood = [{"txid": f"{i:064x}", "sender": f"s{i}", "recipient": "someone", "amount": 1, "fee": 10 ** 6,
          "max_block": NETWORK_TIP + 100} for i in range(FLOOD)]

far = node(NETWORK_TIP - P.TX_LANDING_WINDOW - 101)
answers = {far.merge_transaction(t)["message"] for t in flood}
T.check("a node far behind turns the flood away", answers == {"Target block too high"} and not far.transaction_pool, answers)
T.check("and does no database, hash or signature work for it", not work, sorted(set(work)))

near = node(NETWORK_TIP - 5)
T.check("a node a few blocks behind accepts: a user's transaction is not refused for the node's own lag",
        all(near.merge_transaction(t)["result"] for t in flood) and len(near.transaction_pool) == FLOOD)
T.check("each transaction is validated once", work.count("signature") == FLOOD, work.count("signature"))
for _ in range(3):
    for t in flood:
        near.merge_transaction(t)
T.check("copies served again cost no validation", work.count("signature") == FLOOD and len(near.transaction_pool) == FLOOD,
        work.count("signature"))
T.done("ALL PASS — a flood costs a node that is catching up no database or signature work")

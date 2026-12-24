"""One peer serving a malformed transaction must cost that transaction, never the batch around it.

The peer pass merges what peers serve, then saves the pool and purges dead peers. An entry that is not a dict, or one whose
`recipient` is a list, used to raise out of the merge, so one peer could stop all three for as long as it served it.

Run: python3 tests/test_one_malformed_gossiped_transaction_costs_only_itself.py
"""
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-malformed-")
sys.path.insert(0, _harness.ROOT)

from memserver import MemServer                                          # noqa: E402

T = _harness.Report()


class _Log:
    def __getattr__(self, _n):
        return lambda *a, **k: None


GOOD = {"txid": "9" * 64, "sender": "ndo1", "recipient": "ndo2", "max_block": 5}
BAD = [None, 7, "tx", ["recipient"], {}, dict(GOOD, recipient=[]), dict(GOOD, recipient={}), dict(GOOD, sender=[]),
       dict(GOOD, recipient=None), dict(GOOD, max_block=True), dict(GOOD, max_block="5")]


class Host:
    """merge_remote_transactions on its own; admission past the shape check is stood in for."""
    peers, transaction_pool = ["1.2.3.4"], []
    logger = _Log()
    _is_proof_settle = staticmethod(MemServer._is_proof_settle)
    reject_cooldown_s = staticmethod(MemServer.reject_cooldown_s)
    merge_remote_transactions = MemServer.merge_remote_transactions

    def __init__(self, served):
        self.served, self._tx_reject_cache, self.admitted = served, {}, []

    async def _fetch_missing_remote_txs(self, _peers):
        return self.served

    def maybe_watchtower_slash(self, _tx):
        raise ZeroDivisionError("past the shape check")

    def merge_transaction(self, tx, user_origin=False):
        if isinstance(tx, dict) and tx.get("txid") == "raises":
            raise KeyError("anything admission did not foresee")
        if tx is GOOD:
            self.admitted.append(tx)
            return {"result": True}
        return MemServer.merge_transaction(self, tx, user_origin)


for bad in BAD:
    T.check(f"{str(bad)[:60]} is not taken for a proof settle", MemServer._is_proof_settle(bad) is False)
    try:
        r = MemServer.merge_transaction(Host([]), bad)
    except Exception as e:
        r = repr(e)
    T.check(f"{str(bad)[:60]} is refused at the door", r == {"result": False, "message": "Malformed transaction"}, str(r))

h = Host(BAD + [dict(GOOD, txid="raises"), GOOD])
try:
    h.merge_remote_transactions()
    err = None
except Exception as e:
    err = repr(e)
T.check("the honest transaction behind them is still merged", err is None and h.admitted == [GOOD], str(err))
T.check("a body admission raised on is not asked for again at once", "raises" in h._tx_reject_cache)

# The fetch itself: what a peer sends beside the bodies asked for is dropped, and a broken copy cools that peer's copy only.
import compounder                                                        # noqa: E402
import memserver                                                         # noqa: E402

memserver.kv_ops = type("K", (), {"tx_get": staticmethod(lambda _i: None)})
A, B = "1.1.1.1", "2.2.2.2"
bodies = {A: [None, dict(GOOD, txid="8" * 64), dict(GOOD, bad=1), dict(GOOD, bad=2)], B: [GOOD]}
asked = []


async def ids(peers, *_a):
    return {p: [GOOD["txid"]] for p in peers}


async def post(peer, _port, want, *_a):
    asked.append((peer, want))
    return bodies[peer]

compounder.compound_get_tx_ids, compounder.post_txs_by_id = ids, post


class Fetching(Host):
    peers, port, purge_peers_list, _RECONCILE_MAX_IDS = [A, B], 0, [], 100
    _fetch_missing_remote_txs = MemServer._fetch_missing_remote_txs

    def merge_transaction(self, tx, user_origin=False):
        self.admitted.append(tx)
        return {"result": tx is GOOD, "message": "Could not merge remote transaction: Invalid signature"}


h = Fetching([])
h.merge_remote_transactions()
T.check("only the body asked for is taken, once", h.admitted == [dict(GOOD, bad=1)], str(h.admitted)[:200])
h.merge_remote_transactions()
T.check("the next pass takes the good copy from the other peer", asked[-1][0] == B and h.admitted[-1] is GOOD, str(asked))
T.done()

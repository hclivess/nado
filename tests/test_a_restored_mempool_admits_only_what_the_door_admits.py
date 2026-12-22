"""After a restart the saved mempool goes through the same door as a new transaction (memserver.load_pool): the file is
never trusted, a missing or damaged one is an empty pool, one bad entry costs only itself, and a settle that carries a
proof waits for its own worker instead of being verified on the boot thread."""
import _harness
HOME = _harness.isolate("nado-test-loadpool-")
import json
import logging
import os

from memserver import MemServer

t = _harness.Report()
seen, queued = [], []


class Pool(MemServer):
    pool_path = os.path.join(HOME, "pool.json")

    def __init__(self):
        self.logger = logging.getLogger("t")
        self.logger.disabled = True

    def merge_transaction(self, tx, user_origin):
        seen.append((tx["txid"], user_origin))
        if tx["txid"] == "breaks":
            raise RuntimeError("a rule tripped over it")
        return {"result": tx["txid"].startswith("good")}

    def _queue_proof_merge(self, tx, user_origin):
        queued.append((tx["txid"], user_origin))


def restore(content):
    seen.clear(); queued.clear()
    if content is None:
        if os.path.exists(Pool.pool_path):
            os.remove(Pool.pool_path)
    else:
        with open(Pool.pool_path, "w") as f:
            f.write(content if isinstance(content, str) else json.dumps(content))
    return Pool().load_pool()


t.check("no file is an empty pool", restore(None) == 0 and not seen)
t.check("a file cut short is an empty pool", restore('[{"txid": "good') == 0 and not seen)
t.check("a file that holds something else is an empty pool", restore({"txid": "good"}) == 0 and not seen)
plain = {"recipient": "x", "data": {}}
kept = restore([{**plain, "txid": "good1"}, {**plain, "txid": "stale"}, {**plain, "txid": "breaks"}, "not a transaction",
                {**plain, "txid": "good2"}])
t.check("every entry meets the door, and what it refuses stays out", kept == 2 and [x for x, _ in seen] == ["good1", "stale", "breaks", "good2"], (kept, seen))
t.check("nothing restored counts as sent by this node's user", not any(u for _, u in seen))
proof = {"txid": "good3", "recipient": "settle", "data": {"proof": "00"}}
t.check("the fixture is what the node calls a settle with a proof", MemServer._is_proof_settle(proof))
restore([proof, {**plain, "txid": "good4"}])
t.check("a settle with a proof is queued for its worker, not verified here", queued == [("good3", False)] and [x for x, _ in seen] == ["good4"], (queued, seen))
t.done("ALL PASS — the restored mempool is judged like any other transaction")

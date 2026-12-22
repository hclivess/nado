"""A full mempool (ops/pool_ops.cull_buffer) lets the lowest fees go and never a fee-exempt transaction: the validators'
votes, a registration and an exit stay through a flood of paid ones, whatever kind they are and whatever is added later."""
import _harness
HOME = _harness.isolate("nado-test-cull-")
import random

from ops.data_ops import get_byte_size
from ops.pool_ops import cull_buffer

t = _harness.Report()


def tx(txid, fee, recipient="ndoRECIPIENT"):
    return {"txid": txid, "max_block": 5, "fee": fee, "recipient": recipient, "amount": 1}


FREE = [tx(f"free-{r}", 0, r) for r in ("register", "duty", "attest", "commit", "reveal", "settle", "unbond", "withdraw", "unshield",
                                        "bridge_withdraw", "dividend_withdraw", "htlc_claim", "htlc_refund", "invite_claim",
                                        "legacy_claim", "tpm_enrol", "tpm_reveal", "a kind added next year")]
paid = [tx(f"p{i:03}", 1 + i % 3) for i in range(300)]
limit = sum(map(get_byte_size, FREE + paid[:150]))
pool = FREE + paid
kept = cull_buffer(list(pool), limit)
ids = {x["txid"] for x in kept}
t.check("every fee-exempt transaction stays", all(x["txid"] in ids for x in FREE), [x["txid"] for x in FREE if x["txid"] not in ids])
t.check("the pool is under its limit and no smaller than it has to be", limit - 200 < sum(map(get_byte_size, kept)) <= limit)
gone = [x["fee"] for x in paid if x["txid"] not in ids]
t.check("the lowest fees went", max(gone) <= min(x["fee"] for x in kept if x["fee"]), (max(gone), len(gone)))
random.Random(7).shuffle(pool)
t.check("two nodes that received the same transactions in another order keep the same ones",
        {x["txid"] for x in cull_buffer(pool, limit)} == ids)
small = FREE + paid[:3]
t.check("a pool under its limit is left alone", cull_buffer(small, limit) is small)
t.check("a pool of nothing but fee-exempt transactions keeps them all", cull_buffer(list(FREE), 1) == FREE)
t.done("ALL PASS — a flood pushes out the cheapest paid transactions, never a vote or an exit")

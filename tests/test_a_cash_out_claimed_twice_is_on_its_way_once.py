"""A cash-out is shown as arriving once, however many claims of it the mempool holds, and not at all once it is paid.

User report 2026-12-31: 5 NADO withdrawn from a game read "10 on the way", also after the 5 had arrived."""
import _harness
HOME = _harness.isolate("nado-test-mempool-summary-")
from ops import kv_ops
from ops.mempool_summary import summarize
from protocol import DEFAULT_NS

T = _harness.Report()
ME, OTHER = "me" + "a" * 48, "ot" + "b" * 48


def claim(kind, nonce, txid, amount=5, addr=ME):
    return {"txid": txid, "sender": addr, "recipient": kind, "amount": 0, "fee": 0, "max_block": 1300,
            "data": {"addr": addr, "amount": amount, "nonce": nonce}}


def arriving(pool, **kw):
    return summarize(pool, ME, 1000, resolve_alias=lambda a: None, **kw)["free_in"]


kv_ops.unbond_put(ME, 7, 900)
for kind in ("bridge_withdraw", "unshield"):
    T.check(f"{kind}: one claim counts its amount", arriving([claim(kind, "1", "a")]) == 5)
    T.check(f"{kind}: three claims of one record count once", arriving([claim(kind, "1", t) for t in "abc"]) == 5)
    T.check(f"{kind}: two records count both", arriving([claim(kind, "1", "a"), claim(kind, "2", "b", 3)]) == 8)
withdraw = [dict(claim("withdraw", None, t, 7)) for t in "ab"]
T.check("an unbond claimed twice counts once", arriving(withdraw) == 7)

kv_ops.bridge_nullifier_put(DEFAULT_NS, ME, "1")
kv_ops.shield_nullifier_put(ME, "1")
kv_ops.unbond_del(ME)
T.check("a paid cash-out is no longer on its way", arriving([claim("bridge_withdraw", "1", "b")]) == 0)
T.check("... while the next one still is", arriving([claim("bridge_withdraw", "1", "b"), claim("bridge_withdraw", "2", "c", 3)]) == 3)
T.check("a paid unshield is no longer on its way", arriving([claim("unshield", "1", "b")]) == 0)
T.check("a paid unbond is no longer on its way", arriving(withdraw) == 0)

pay = lambda t: {"txid": t, "sender": OTHER, "recipient": ME, "amount": 4, "fee": 1, "max_block": 1300}
T.check("two ordinary payments of the same size both count", arriving([pay("x"), pay("y")]) == 8)
T.check("an expired payment does not", arriving([dict(pay("x"), max_block=1000)]) == 0)
sent = summarize([pay("x")], OTHER, 1000, resolve_alias=lambda a: None)
T.check("the sender sees amount and fee leaving", sent["free_out"] == 5 and sent["free_in"] == 0)
T.done("one cash-out, one amount on its way")

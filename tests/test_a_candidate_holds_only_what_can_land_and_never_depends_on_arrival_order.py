"""The assembler's candidate (BlockPipeline._candidate_pool) is a function of the tx SET and the height.

Measured 2026-12-22 on the relay: four bonds waiting up to 17 blocks for their height were fully validated, signatures
included, on every ~1 s pass; and an overspending sender's txs were kept in ARRIVAL order, so two nodes holding the same
txs built different blocks."""
import itertools
import _harness
HOME = _harness.isolate("nado-test-candidate-")
import logging
import types

from loops import block_pipeline as BP
from ops import block_ops, transaction_ops

T = _harness.Report()
HEIGHT = 5000                       # the block being built
BALANCE = 100
validated = []


def fake_validate(transaction, logger=None, block_height=None, **_):
    validated.append(transaction["txid"])
    assert not transaction.get("bad"), "refused"


BP.validate_transaction = fake_validate
BP.kv_ops = types.SimpleNamespace(tx_get=lambda txid: {"mined": 1} if txid == "mined" else None)
transaction_ops.get_account = lambda a, create_on_error=True: {"balance": BALANCE, "bonded": BALANCE}


def tx(txid, amount=1, max_block=HEIGHT, recipient="bond", **more):
    return {"txid": txid, "sender": "s", "recipient": recipient, "amount": amount, "fee": 0, "max_block": max_block, **more}


def pipeline():
    p = BP.BlockPipeline.__new__(BP.BlockPipeline)
    p.logger = logging.getLogger("t"); p._excluded_logged = set()
    p.memserver = types.SimpleNamespace(latest_block={"block_number": HEIGHT - 1}, transaction_pool=[])
    return p


def candidate(pool, p=None):
    p = p or pipeline()
    p.memserver.transaction_pool = list(pool)
    validated.clear()
    return [t["txid"] for t in p._candidate_pool()]


got = candidate([tx("late", max_block=HEIGHT + 10), tx("now"), tx("gone", max_block=HEIGHT - 1)])
T.check("only the tx that can land in this block is chosen", got == ["now"], got)
T.check("a tx that cannot land is never validated", validated == ["now"], validated)

got = candidate([tx("a-later", amount=BALANCE, max_block=HEIGHT + 1), tx("b-now", amount=BALANCE)])
T.check("a tx waiting for its height does not use up its sender's balance", got == ["b-now"], got)

pool = [tx("a", 60), tx("b", 60), tx("c", 40), tx("d", 1)]
seen = {tuple(candidate(p)) for p in itertools.permutations(pool)}
T.check("an overspending sender's txs give one candidate in every arrival order", seen == {("a", "c")}, seen)

p = pipeline()
got = candidate([{"txid": "no-window", "sender": "s"}, {}, tx("bad", bad=1), tx("mined"), tx("ok")], p)
T.check("a malformed, refused or already mined tx is left out and the rest still builds", got == ["ok"], got)
T.check("a tx left out is logged once, and forgotten when it leaves the pool",
        "bad" in p._excluded_logged and candidate([tx("ok")], p) == ["ok"] and not p._excluded_logged, p._excluded_logged)

# The set we build and the set we advertise ask ONE rule, for exact and for flexible landing.
pay = "ndo" + "0" * 46
block_ops._lands_flexibly = lambda t, h: t["recipient"] == pay
pool = [tx("e%d" % d, max_block=HEIGHT + d) for d in range(-1, 3)]
pool += [tx("f%d.%d" % (lo, hi), recipient=pay, min_block=HEIGHT + lo, max_block=HEIGHT + hi)
         for lo in range(-9, 2) for hi in range(-1, 6) if hi >= lo]
adv = sorted(t["txid"] for t in block_ops.match_transactions_target(pool, HEIGHT, logging.getLogger("t")))
got = candidate(pool)
T.check("the candidate equals the advertised next-block set", got == adv and "e0" in got and len(got) > 3, (got, adv))

T.done("ALL PASS — the candidate depends on the tx set and the height alone")

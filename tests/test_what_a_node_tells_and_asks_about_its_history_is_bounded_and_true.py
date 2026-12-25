"""Small rules a node leans on and nothing tested directly (#252): a peer of another chain has no say, one question is
asked of a peer once, a span is read from this node's own blocks or not at all, an epoch's dividend is shared out to the
last raw unit, and the reward chart shows every day, quiet ones included."""
import _harness
HOME = _harness.isolate("nado-test-history-")
import json
import os
import time
import types

from ops import block_ops, kv_ops, mining_history, peer_ops, rollback_stats, settle_chain, transaction_ops
from ops import dividend_ops
from loops import core_loop
from protocol import EPOCH_LENGTH, MIN_TX_FEE

T = _harness.Report()
Core = core_loop.CoreClient


class Log:
    def __init__(self): self.lines = []
    def _add(self, m): self.lines.append(m)
    info = warning = error = _add


def node():
    return types.SimpleNamespace(memserver=types.SimpleNamespace(port=9173, address="me"), logger=Log())


# --- a peer on another chain -----------------------------------------------------------------------------------------
asked, answers = [], {}


def block0(peer, h, port=None, **_kw):
    asked.append(peer)
    if isinstance(answers[peer], Exception):
        raise answers[peer]
    return answers[peer]


def foreign_chain():
    saved = core_loop.get_block_hash_by_number, peer_ops.probe_block_hash
    core_loop.get_block_hash_by_number, peer_ops.probe_block_hash = (lambda h: "ours"), block0
    try:
        answers.update({"same": "ours", "other": "theirs", "silent": None, "broken": OSError("reset")})
        n = node()
        got = {p: Core._same_genesis(n, p) for p in answers}
        T.check("a peer whose first block differs has no standing", got["other"] is False, got)
        T.check("a silent or failing peer keeps its standing: unknown never removes a veto",
                got["same"] and got["silent"] and got["broken"], got)
        before = len(asked)
        Core._same_genesis(n, "other")
        T.check("the answer is remembered, not asked again", len(asked) == before)
        n._genesis_id_cache["other"] = (False, time.time() - 601)
        n._genesis_id_cache["gone"] = (True, time.time() - 601)
        answers["other"] = "ours"
        T.check("a straggler that moved to our chain regains its standing after ten minutes",
                Core._same_genesis(n, "other") is True)
        T.check("peers that left are forgotten", "gone" not in n._genesis_id_cache, sorted(n._genesis_id_cache))
    finally:
        core_loop.get_block_hash_by_number, peer_ops.probe_block_hash = saved


T.run("a foreign chain", foreign_chain)


def one_question():
    calls, saved = [], peer_ops.probe_block_hash_signed
    peer_ops.probe_block_hash_signed = lambda peer, h, **kw: calls.append((peer, h, kw["self_address"])) or None
    try:
        n = node()
        for _ in range(3):
            Core._memo_probe(n, "a", 5, 9)
        T.check("a height is asked of a peer once, even when the answer was silence", calls == [("a", 5, "me")], calls)
        Core._memo_probe(n, "a", 6, 9); Core._memo_probe(n, "b", 5, 9)
        T.check("another height or another peer is another question", len(calls) == 3, calls)
        n._probe_memo = (n._probe_memo[0] - 91, n._probe_memo[1])
        Core._memo_probe(n, "a", 5, 9)
        T.check("after 90 seconds it is asked again", len(calls) == 4, calls)
    finally:
        peer_ops.probe_block_hash_signed = saved


T.run("one question once", one_question)


# --- a span of our own blocks ----------------------------------------------------------------------------------------
def span():
    held = {h: {"block_number": h, "block_transactions": []} for h in range(1, 8)}
    saved = block_ops.get_block_number
    block_ops.get_block_number = lambda h: held.get(h)

    def read(a, b):
        try:
            return [x["block_number"] for x in settle_chain.l1_span_blocks(a, b)]
        except settle_chain.ChainUnavailable:
            return "unavailable"
    try:
        T.check("a span is the blocks after its start, up to and with its end", read(2, 5) == [3, 4, 5], read(2, 5))
        T.check("an empty span has no blocks", read(5, 5) == [])
        for name, bad in (("missing", None), ("without its body", {"block_number": 4}),
                          ("another height's", {"block_number": 3, "block_transactions": []})):
            held[4] = bad
            T.check(f"a block that is {name} makes the span unavailable, never shorter", read(2, 5) == "unavailable")
    finally:
        block_ops.get_block_number = saved


T.run("a span", span)


# --- an epoch's dividend -----------------------------------------------------------------------------------------------
def dividend():
    saved = kv_ops.exec_summary_get, kv_ops.dividend_inflow_get, dividend_ops.weights_at_epoch
    prev, weights, inflow = {}, {"b": 2, "a": 1}, 1_000_000_000_007
    kv_ops.exec_summary_get = lambda h: prev.get(h)
    kv_ops.dividend_inflow_get = lambda e: inflow
    dividend_ops.weights_at_epoch = lambda e: weights
    try:
        n, h = node(), 7 * EPOCH_LENGTH
        T.check("with no earlier summary to continue from, nothing is derived",
                Core._accrual_effects(n, 7, h, ["x"]) == (None, False, None))
        prev[h - EPOCH_LENGTH] = {"dc": 5}
        eff, ok, carry = Core._accrual_effects(n, 7, h, ["x"])
        paid = {parts[0]: d for _tag, parts, d in eff[1:]}
        T.check("the block's own effects come first", ok and eff[0] == "x", eff[:1])
        T.check("shares follow the weights", paid["b"] // paid["a"] == 2 and list(paid) == ["a", "b"], paid)
        T.check("what is paid and what is carried is what came in, to the last unit",
                sum(paid.values()) + carry == inflow + 5, (paid, carry))
        T.check("the first epoch starts with nothing carried", Core._accrual_effects(n, 0, 0, None)[2] + sum(
            d for *_x, d in Core._accrual_effects(n, 0, 0, None)[0]) == inflow)
        weights.clear()
        T.check("with nobody present the whole pot is carried", Core._accrual_effects(n, 7, h, [])[::2] == ([], inflow + 5))
        dividend_ops.weights_at_epoch = lambda e: 1 / 0
        T.check("an input that cannot be read never stops the block, and is logged",
                Core._accrual_effects(n, 7, h, []) == (None, False, None) and "not derivable" in n.logger.lines[-1])
    finally:
        kv_ops.exec_summary_get, kv_ops.dividend_inflow_get, dividend_ops.weights_at_epoch = saved


T.run("a dividend", dividend)


# --- the reward chart -------------------------------------------------------------------------------------------------
def chart():
    now, D = 100 * mining_history.DAY + 5, mining_history._IDX["days"]
    D.clear()
    D["a"] = {100: [1, 2, 3], 98: [10, 0, 0], 93: [999, 0, 0]}
    D["b"] = {100: [4, 0, 0], 94: [0, 5, 0]}
    try:
        days, _since = mining_history.series("a", 7, now)
        T.check("seven days, oldest first, quiet days included", [d["day"] for d in days] == list(range(94, 101)))
        T.check("each day's total is its three streams", [d["total"] for d in days] == [0, 0, 0, 0, 10, 0, 6])
        T.check("an address with no rewards still gets every day", [d["total"] for d in mining_history.series("z", 7, now)[0]] == [0] * 7)
        net, both = mining_history.network_totals(7, now), [mining_history.series(x, 7, now)[0] for x in "ab"]
        T.check("the network's totals are the sum of everybody's charts over the same days",
                all(net[k] == sum(d[k] for s in both for d in s) for k in ("open", "bonded", "dividend", "total")), net)
    finally:
        D.clear()


T.run("the chart", chart)


# --- since when a quiet node's zero days count -----------------------------------------------------------------------
def observing():
    p, since = rollback_stats._stats_path(), rollback_stats._SINCE_KEY
    rollback_stats.note_observing()
    first = json.load(open(p))
    T.check("a clean node records since when it has been watching", first.get(since) == rollback_stats._day(), first)
    first["2020-01-02"], first["2020-01-05"] = {}, {}
    del first[since]
    json.dump(first, open(p, "w"))
    rollback_stats.note_observing()
    T.check("with older days on record it starts at the earliest", json.load(open(p))[since] == "2020-01-02")
    rollback_stats.note_observing()
    T.check("and is never moved later", json.load(open(p))[since] == "2020-01-02")
    with open(p, "w") as f:
        f.write("{broken")
    rollback_stats.note_observing()
    T.check("a file it cannot read is left as it is", open(p).read() == "{broken")
    os.remove(p)


T.run("since when", observing)


# --- two transactions -------------------------------------------------------------------------------------------------
def transactions():
    from signatures import generate_keydict
    kd = generate_keydict()
    tx = transaction_ops.construct_withdraw_tx(kd, 7, 900, 950)
    T.check("completing an unbond costs nothing and names the recorded request",
            (tx["fee"], tx["amount"], tx["recipient"], tx["data"]) == (0, 0, "withdraw", {"amount": 7, "release_block": 900}), tx)
    T.check("and it lands no earlier than the release", tx["max_block"] == 950 >= tx["data"]["release_block"])
    T.check("its signature covers what it says", transaction_ops.validate_txid(tx, Log()) and not transaction_ops.validate_txid(dict(tx, data={"amount": 8, "release_block": 900}), Log()))

    def refused(amount, fee):
        try:
            transaction_ops._validate_faucet({"amount": amount, "fee": fee})
        except AssertionError:
            return True
        return False
    T.check("a gift to the faucet has an amount and pays the fee", not refused(1, MIN_TX_FEE))
    T.check("an empty or negative gift is refused", refused(0, MIN_TX_FEE) and refused(-1, MIN_TX_FEE))
    T.check("a gift below the fee is refused", refused(1, MIN_TX_FEE - 1))


T.run("transactions", transactions)
T.done()

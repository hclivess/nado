"""LEADERLESS ASSEMBLY TOUCH-UPS (2026-09-01, doc/leaderless-assembly.md).

Every node assembles every block from its own pool — no proposer to censor or wait for — and the one
weakness of that model is a same-height split when two pools differ at the slot. Three touch-ups close
it without a leader; this file pins them:
  1. the MOST-COMPLETE-POOL tie-break: a strict-superset tx set wins the same-height tie, then the larger
     set, then the permanent lowest-hash rule; both sides compute one answer; missing sets degrade to hash;
  2. the PRE-ASSEMBLY RECONCILE: /next_block_txids serves exactly the set upcoming_block_hash hashes, and
     the core thread reconciles against peers ONCE per tip right before building;
  3. an aggregate-spend refusal no longer purges the sender's other pooled txs (that purge was itself a
     pool-divergence source)."""
import os as _os, tempfile as _tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): never the live node's HOME or exec files
_os.environ["HOME"] = _tempfile.mkdtemp(prefix="nado-test-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
_fails = []


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f": {detail}"))
    if not cond:
        _fails.append(name)


def t1_tie_winner_superset():
    from ops.fork_resolution import tie_winner
    lo, hi = "0" * 64, "f" * 64
    check("hash rule without sets (unchanged)", tie_winner(lo, hi) == "ours" and tie_winner(hi, lo) == "theirs")
    check("their strict superset wins even with the better hash",
          tie_winner(lo, hi, ["a"], ["a", "b"]) == "theirs")
    check("our strict superset wins even with the worse hash",
          tie_winner(hi, lo, ["a", "b"], ["a"]) == "ours")
    check("incomparable: larger set wins", tie_winner(hi, lo, ["a", "b", "c"], ["a", "d"]) == "ours"
          and tie_winner(lo, hi, ["a", "b"], ["c", "d", "e"]) == "theirs")
    check("incomparable + equal size: hash rule", tie_winner(lo, hi, ["a", "b"], ["c", "d"]) == "ours"
          and tie_winner(hi, lo, ["a", "b"], ["c", "d"]) == "theirs")
    check("equal sets: hash rule", tie_winner(hi, lo, ["a"], ["a"]) == "theirs")
    check("empty vs non-empty: the block with the tx wins", tie_winner(lo, hi, [], ["a"]) == "theirs")
    check("one side unknown -> hash rule", tie_winner(hi, lo, None, ["a"]) == "theirs")
    check("symmetric: swapping sides swaps the answer",
          all((tie_winner(a, b, x, y) == "ours") == (tie_winner(b, a, y, x) == "theirs")
              for a, b in ((lo, hi), (hi, lo))
              for x, y in ((["a"], ["a", "b"]), (["a", "b"], ["a"]), (["a", "b"], ["c", "d"]), (["a"], ["b", "c"]))))
    check("same hash never switches", tie_winner(lo, lo, ["a"], ["a", "b"]) == "ours")


def t2_next_block_set_matches_upcoming_hash():
    d = tempfile.mkdtemp(prefix="nado-nbs-")
    os.environ["HOME"] = d
    from ops import kv_ops
    kv_ops.close_all(); kv_ops.init_env()
    import logging
    from memserver import MemServer
    try:
        ms = MemServer.__new__(MemServer)
    except Exception as e:
        check("MemServer stub", False, str(e)); return
    ms.logger = logging.getLogger("t")
    ms.pool_gen = 0
    ms._transaction_pool = []
    ms._txid_set_cache = None
    ms._upcoming_hash_cache = None
    ms.arrived = {}
    ms.latest_block = {"block_hash": "ab" * 32, "block_number": 41}
    h0 = ms.get_upcoming_block_hash()
    tip, height, ids = ms.get_next_block_txids()
    check("empty pool: next set empty, height tip+1, tip echoed", ids == [] and height == 42 and tip == "ab" * 32)
    # a mature tx (no min_block / target inside window) enters the next set; an immature one does not
    mature = {"txid": "11" * 32, "sender": "s", "recipient": "r", "max_block": 300, "fee": 1, "amount": 1, "timestamp": 1}
    immature = dict(mature, txid="22" * 32, min_block=50)
    ms.transaction_pool = [immature, mature]
    from ops.block_ops import match_transactions_target
    expect = [t["txid"] for t in (match_transactions_target(transaction_list=[immature, mature], block_number=42,
                                                             logger=ms.logger) or [])]
    h1 = ms.get_upcoming_block_hash()
    _, _, ids = ms.get_next_block_txids()
    check("next set == the set the upcoming hash hashes", ids == expect, f"{ids} vs {expect}")
    check("upcoming hash moved with the pool, cache keyed on pool_gen", h1 != h0 or expect == [])
    ms.transaction_pool = [mature]
    check("cache invalidates on mutation", ms.get_next_block_txids()[2] == [mature["txid"]] or expect == [])
    # THE SET WE ADVERTISE IS THE SET WE BUILD (2026-12-17): a tx that arrived this slot is left out of the advertised
    # next set exactly as the candidate pass leaves it out, and comes back once a same-tip peer lists it
    # a flexibly-landing value transfer (a real address recipient, a window ahead) so the set is not vacuously empty
    from ops.address_ops import make_address
    flex = {"txid": "33" * 32, "sender": "s", "recipient": make_address("00" * 32), "min_block": 40, "max_block": 300,
            "fee": 1, "amount": 1, "timestamp": 1}
    ms.transaction_pool = [flex]
    check("a flexible tx with no arrival record is in the next set", ms.get_next_block_txids()[2] == [flex["txid"]])
    mature = flex
    ms.arrived = {mature["txid"]: 41}
    ms.transaction_pool = [mature]
    check("a tx that arrived this slot is not advertised for the next block", ms.get_next_block_txids()[2] == [])
    ms._listed = ("ab" * 32, {mature["txid"]: 3}, 3)
    check("...and a peer's listing never makes us advertise it (the advertised set does not echo peers)",
          ms.get_next_block_txids()[2] == [])
    check("...though it is BUILT once most same-tip peers list it", not ms.deferred(mature, 42))
    ms._listed = ("cd" * 32, {mature["txid"]: 3}, 3)
    check("...and peers on another tip decide nothing", ms.deferred(mature, 42))
    ms.latest_block = {"block_hash": "ef" * 32, "block_number": 42}
    check("...and from the next tip it is eligible anyway", ms.get_next_block_txids()[2] == [mature["txid"]])
    # an exact-landing tx has ONE slot: holding it would kill it, so it is never held (the hold costs a block, never a life)
    exact = {"txid": "44" * 32, "sender": "s", "recipient": "register", "max_block": 43, "fee": 1, "amount": 0, "timestamp": 1}
    last = dict(flex, txid="55" * 32, max_block=43)
    ms.arrived = {exact["txid"]: 42, last["txid"]: 42}
    check("an exact-landing tx that arrived this slot is not held (its only slot)", not ms.held_back(exact, 43))
    check("a window tx at its last block is not held either", not ms.held_back(last, 43))
    check("...but the same window tx with a later slot waits one", ms.held_back(dict(last, max_block=44), 43))
    kv_ops.close_all()


def t3_wiring_by_source():
    core = open(os.path.join(ROOT, "loops", "core_loop.py")).read()
    ms = open(os.path.join(ROOT, "memserver.py")).read()
    nado = open(os.path.join(ROOT, "nado.py")).read()
    i_rec = core.index("self._reconcile_before_build(peers)")
    i_build = core.index("block_candidate = get_block_candidate(logger=self.logger,")
    check("reconcile runs BEFORE the candidate is built", i_rec < i_build)
    check("reconcile is once per tip", "_reconciled_tip" in core)
    check("tie-break passes both tx sets", "fork_resolution.tie_winner(ours, theirs, o_ids, t_ids)" in core)
    check("no sender-wide purge on an aggregate-spend refusal",
          "self.purge_txs_of_sender(transaction[\"sender\"])" not in ms)
    check("/next_block_txids routed", 'web.get("/next_block_txids", next_block_txids)' in nado)
    seg = ms[ms.index("def reconcile_next_block_set"):ms.index("def get_uptime")]
    check("reconcile filters to SAME-TIP peers", 'd.get("tip") == tip' in seg)
    check("reconcile never re-fetches a MINED tx", "kv_ops.tx_get(i) is None" in seg)
    check("reconcile is time-bounded", "wait_for" in seg and "timeout" in seg)
    check("fetched txs go through ordinary admission", "self.merge_transaction(tx)" in seg)


def t4_a_tx_most_same_tip_peers_list_is_built_at_once_and_a_differing_peer_is_named():
    """2026-12-17: the arrival hold must never split the mesh the other way. A tx one node heard a slot earlier is in its
    next set; the node that heard it this slot must follow (the union), and a peer that still differs is named."""
    d = tempfile.mkdtemp(prefix="nado-touchups4-")
    os.environ["HOME"] = d
    from ops import kv_ops
    kv_ops.close_all(); kv_ops.init_env()
    import logging, compounder
    from memserver import MemServer
    from ops.address_ops import make_address
    ms = MemServer.__new__(MemServer)
    ms.logger = logging.getLogger("t4")
    ms.pool_gen = 0; ms._transaction_pool = []; ms._txid_set_cache = None; ms._upcoming_hash_cache = None
    ms.port = 9173
    tip = "ab" * 32
    ms.latest_block = {"block_hash": tip, "block_number": 41}
    flex = {"txid": "33" * 32, "sender": "s", "recipient": make_address("00" * 32), "min_block": 40, "max_block": 300,
            "fee": 1, "amount": 1, "timestamp": 1}
    ms.arrived = {flex["txid"]: 41}          # heard THIS slot: held, unless a same-tip peer already lists it
    ms.transaction_pool = [flex]
    check("held before the reconcile", ms.get_next_block_txids()[2] == [])
    answers = {"a": {"tip": tip, "txids": [flex["txid"]]},          # heard it a slot earlier: lists it
               "b": {"tip": "cd" * 32, "txids": ["77" * 32]},       # another tip: says nothing about ours
               "c": {"tip": tip, "txids": [flex["txid"], "99" * 32]}}  # lists one we cannot fetch
    asked = []
    async def fake_ids(peers, port, logger, sem, timeout):
        asked.append(list(peers))
        return {p: answers[p] for p in peers if p in answers}
    fetch_from = []
    async def fake_bodies(peer, port, ids, *a, **k):
        fetch_from.append(peer)
        return []
    orig = (compounder.compound_get_next_block_txids, compounder.post_txs_by_id)
    compounder.compound_get_next_block_txids, compounder.post_txs_by_id = fake_ids, fake_bodies
    try:
        r = ms.reconcile_next_block_set(["a", "b", "c"])
        check("most same-tip peers answered: asked once", len(asked) == 1, str(asked))
        check("a tx both same-tip peers list is built though it reached us this slot (2 of 3 voters)",
              not ms.deferred(flex, 42), str(ms._listed))
        check("...and a tx only one of three voters lists is not", ms._listed[1].get("99" * 32) == 1)
        check("the missing body is asked of EVERY same-tip peer listing it, not one",
              sorted(fetch_from) == ["c"] and r.get("missing") == 1, f"{fetch_from} {r}")
        check("the peer that still differs is NAMED, with the tx only it lists",
              "99999999" in r.get("diff", {}).get("c", {}).get("only_theirs", []), str(r.get("diff")))
        check("a peer on another tip is not counted", "77" * 32 not in ms._listed[1] and ms._listed[2] == 2)
        # 2 of 3 peers SHARE the missing tx -> both are sources
        answers["a"] = {"tip": tip, "txids": [flex["txid"], "99" * 32]}
        fetch_from.clear(); asked.clear()
        r = ms.reconcile_next_block_set(["a", "b", "c"])
        check("...both peers that list a missing tx are asked for its body", sorted(fetch_from) == ["a", "c"], str(fetch_from))
        # fewer than half on our tip -> one more ask of the rest, after a short wait
        answers["a"] = {"tip": "cd" * 32, "txids": []}
        late = {"a": {"tip": tip, "txids": [flex["txid"]]}}
        calls = {"n": 0}
        async def fake_ids2(peers, port, logger, sem, timeout):
            calls["n"] += 1
            asked.append(list(peers))
            src = answers if calls["n"] == 1 else dict(answers, **late)
            return {p: src[p] for p in peers if p in src}
        compounder.compound_get_next_block_txids = fake_ids2
        asked.clear()
        r = ms.reconcile_next_block_set(["a", "b", "c"])
        check("fewer than half of the peers on our tip: the rest are asked once more",
              len(asked) == 2 and sorted(asked[1]) == ["a", "b"] and r.get("retried"), f"{asked} {r}")
        check("...and the late answer counts", ms._listed[2] == 2 and r.get("same_tip") == 2, str(r))
    finally:
        compounder.compound_get_next_block_txids, compounder.post_txs_by_id = orig
    kv_ops.close_all()


if __name__ == "__main__":
    for name in ("t1_tie_winner_superset", "t2_next_block_set_matches_upcoming_hash", "t3_wiring_by_source",
                 "t4_a_tx_most_same_tip_peers_list_is_built_at_once_and_a_differing_peer_is_named"):
        try:
            globals()[name]()
        except Exception:
            import traceback; traceback.print_exc(); _fails.append(name)
    print("ALL PASS" if not _fails else f"{len(_fails)} FAILURE(S): {_fails}")
    raise SystemExit(1 if _fails else 0)

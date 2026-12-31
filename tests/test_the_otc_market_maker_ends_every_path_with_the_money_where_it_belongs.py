import os, sys, tempfile
import _harness
_harness.isolate("nado-test-otcmm-")   # BEFORE any nado import
"""Every path of scripts/otc_mm.py step() against a simulated chain: what it sends, and that each path ends with the money
where it belongs. No network, no keys: PRIV is a temp dir and every chain read/write is a stub.

Why: on 2026-11-03 the market maker was put on mainnet with real orders while its claim path had never run; the first
live e2e crashed on a fractional amount, and review found no refund of an unpaid lock, no retry of a reverted claim and
no close of an expired order. Each of those is a scenario here. Run: python3 tests/<this file>
"""
import json, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import otc_mm as M                                                                    # noqa: E402

fails = 0


def check(name, good, detail=""):
    global fails
    print(("PASS  " if good else "FAIL  ") + name + ("" if good else f": {detail}"))
    fails += 0 if good else 1


class Chain:
    def __init__(s):
        s.cur = 1000; s.od = {}; s.locks = {}; s.sent = []; s.eth_match = False; s.settled = True; s.receipt = None; s.n = 0

    def install(s):
        M.PRIV = tempfile.mkdtemp(prefix="otcmm-")
        json.dump([{"private_key": "0x" + "11" * 32}], open(os.path.join(M.PRIV, "eth_deployer.json"), "w"))
        # every key the real order() returns, absent ones as None (it reads the contract's maps, so a key is never
        # missing): a fake that dropped `expf` broke this whole test when step() began reading it (5e8a5bec)
        M.order = lambda o: {**{k: None for k in ("st", "namt", "hid", "taker", "tadr", "expn", "expf", "hsha", "hvm")}, **s.od}
        M.root = lambda: {"cursor": s.cur}
        M.htlc = lambda hid: dict(s.locks.get(hid, {}))
        s.receipts = {}                                       # per txid; s.receipt is the default for an unlisted one
        M.eth_receipt = lambda txid: s.receipts.get(txid, s.receipt)
        M.log = lambda *a: None

        s.lost = False                                        # the next lock is sent, and its reply (and it) is lost
        M.tip = lambda: s.cur

        def l1(kd, rcp, amount, data, label, fee=M.MIN_TX_FEE, before=None):
            s.n += 1; tid = f"l1tx{s.n}"; s.sent.append((rcp, amount, data, fee))
            if before:
                before({"txid": tid, "max_block": s.cur + 40})
            if s.lost:
                raise TimeoutError("no reply")
            if rcp == "htlc_lock":
                s.locks[tid] = {"status": "open", "expiry": data["expiry"], "amount": amount}
            return {"txid": tid}
        M.l1 = l1
        M.blob = lambda kd, p, label: s.sent.append((p["method"], p["args"]))

        def eth(cmd, *a):
            s.sent.append(("eth_" + cmd,))
            if cmd == "show":
                return {"matchesTerms": s.eth_match, "settled": s.eth_match and s.settled}
            s.n += 1; return {"txid": "0xclaim" if s.n == 1 else f"0xclaim{s.n}"}
        M.eth = eth


def rec(**k):
    r = {"oid": 5, "kind": "ask", "hashlock": "ab" * 32, "secret": "cd" * 32, "net": "eth", "nado": "0.1", "foreign": "0.00496",
         "addr": M.PAYOUT, "expn": 2000, "expf": 3000, "maker": "m", "mm": "otc_mm.py"}
    # expf 3000 at the default now=1, cur 1000, expn 2000: INSIDE the buyer's window (now + 1800 < expf < now + 1000 * 4.5),
    # so step() keeps an open order open — at 10**10 it read as unfillable and was cancelled (taker_fills, 2026-12-18)
    r.update(k); M.save(r, new=True); return r


def sent(c, kind):
    return [x for x in c.sent if x[0] == kind]


def run(c, r, n=1, now=1):
    for _ in range(n):
        M.step(None, r, now=now)
    return r


# 1. open, then the window passes: expire is sent (once per 5 min, not every pass); st 4 -> done, nothing to refund
c = Chain(); c.install(); r = rec()
c.od = {"st": 1, "expn": 2000, "namt": 10 ** 9}
run(c, r); check("open before expiry: nothing sent", c.sent == [], c.sent)
c.cur = 2000; run(c, r, 3)
check("open past expiry: expire sent once, not every pass", len(sent(c, "expire")) == 1, c.sent)
c.od["st"] = 4; run(c, r)
check("expired with no lock: done", r.get("done") == "expired")

# 2. filled, locked, bound, the buyer never pays: expire, then refund OUR lock, then done
c = Chain(); c.install(); r = rec()
c.od = {"st": 2, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xrefund", "hid": None}
run(c, r)
lk = sent(c, "htlc_lock")
check("a fill locks the order's own namt (0.1 NADO, fractional) to the taker until expn",
      len(lk) == 1 and lk[0][1] == 10 ** 9 and lk[0][2]["claimant"] == "T" and lk[0][2]["expiry"] == 2000, lk)
run(c, r); check("then binds that lock", sent(c, "bind") == [("bind", [5, r["l1_lock"]])], c.sent)
run(c, r); check("a bind is not resent within 5 min", len(sent(c, "bind")) == 1)
c.od["hid"] = r["l1_lock"]; c.eth_match = False; run(c, r, 3)
check("bound, no ETH yet: only looks", not sent(c, "eth_claim") and len(sent(c, "eth_show")) == 3)
c.cur = 2000; run(c, r); check("past expiry: expire sent", len(sent(c, "expire")) == 1)
c.od["st"] = 4; run(c, r)
rf = sent(c, "htlc_refund")
check("then OUR lock is refunded (fee-exempt)", len(rf) == 1 and rf[0][2] == {"htlc_id": r["l1_lock"]} and rf[0][3] == 0, rf)
check("not done while the lock is open", not r.get("done"))
c.locks[r["l1_lock"]]["status"] = "refunded"; run(c, r)
check("lock refunded: done", r.get("done") == "expired" and r.get("lock_end") == "refunded", r)

# 3. the happy path: ETH matches -> claim -> receipt ok -> settle ourselves -> done (the taker claimed the NADO)
c = Chain(); c.install(); r = rec(l1_lock="L", taker="T", refundee="0xrefund")
c.locks["L"] = {"status": "open", "expiry": 2000}
c.od = {"st": 2, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xrefund", "hid": "L"}
# the claim publishes the secret that takes our NADO: never on a lock Ethereum could still drop
c.eth_match = True; c.settled = False; run(c, r, 3)
check("matching ETH lock in a fresh block: our secret stays ours", not sent(c, "eth_claim") and not r.get("claim_tx"), c.sent)
c.settled = True; run(c, r)
check("matching ETH lock, settled: claimed", len(sent(c, "eth_claim")) == 1 and r.get("claim_tx") == "0xclaim")
c.receipt = None; run(c, r, 2, now=100)
check("claim pending: no second claim, no settle yet", len(sent(c, "eth_claim")) == 1 and not sent(c, "settle"))
c.receipt = 1; run(c, r, now=200)
st = sent(c, "settle")
check("claim confirmed: we settle the order ourselves with the secret's limbs",
      r.get("claim_ok") and len(st) == 1 and st[0][1] == [5, *M.O.preimage_limbs("cd" * 32)], st)
c.od["st"] = 3; c.locks["L"]["status"] = "claimed"; run(c, r)
check("settled, taker claimed the NADO: done", r.get("done") == "settled" and r.get("lock_end") == "claimed", r)

# 4. a claim that reverts (or never mines) is retried while there is time
c = Chain(); c.install(); r = rec(l1_lock="L", taker="T", refundee="0xr")
c.locks["L"] = {"status": "open", "expiry": 2000}
c.od = {"st": 2, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xr", "hid": "L"}
c.eth_match = True; run(c, r, now=10)
first = r["claim_tx"]; c.receipts[first] = 0; run(c, r, now=20); run(c, r, now=30)
check("a reverted claim is retried, once", len(sent(c, "eth_claim")) == 2 and r["claim_tx"] != first, c.sent)
run(c, r, now=40 + 901)
check("a claim not mined after 15 min is retried", len(sent(c, "eth_claim")) == 3, c.sent)
c.receipts[r["claim_tx"]] = 1; run(c, r, now=2000)
check("the retried claim confirmed: settle follows", r.get("claim_ok") and len(sent(c, "settle")) == 1)
r2 = rec(oid=6, l1_lock="L", taker="T", refundee="0xr", expf=5000)
c.sent = []; c.receipt = None; M.step(None, r2, now=5000 - 100)
check("no claim within 30 min of the ETH deadline", not sent(c, "eth_claim"), c.sent)

# 5. paid, but the taker never claims the NADO by its expiry: NOT refunded — flagged for the operator
c = Chain(); c.install(); r = rec(l1_lock="L", taker="T", refundee="0xr", claim_tx="0xclaim", claim_ok=True)
c.locks["L"] = {"status": "open", "expiry": 2000}
c.od = {"st": 3, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xr", "hid": "L"}
run(c, r); check("paid, settled, taker yet to claim: waits", not r.get("done") and not sent(c, "htlc_refund"))
c.cur = 2000; run(c, r)
check("paid and the taker never claimed: never refunded, flagged", not sent(c, "htlc_refund") and r.get("done") == "paid_taker_unclaimed", r)

# 5b. the settle call is one the contract takes: order id + the secret's five limbs, by its own ABI (it was sent the eight
# pieces of the hashlock until 2026-12-31, and this test pinned that)
check("settle's arguments are exactly those its ABI names",
      len([5, *M.O.preimage_limbs("cd" * 32)]) == len(M.O.ABI["settle"]["args"]))

# 5c. a lock whose reply is lost is not sent twice: its id was on disk first, and another goes out only once it cannot land
c = Chain(); c.install(); r = rec()
c.od = {"st": 2, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xr", "hid": None}
c.lost = True
try:
    run(c, r)
except TimeoutError:
    pass
c.lost = False
on_disk = json.load(open(M.rec_path(r["oid"])))
check("the lock's id is on disk although the reply was lost", on_disk.get("l1_lock") == "l1tx1", on_disk)
run(c, on_disk, 3); c.cur += 100; run(c, on_disk)
check("no second lock while the first can still land", len(sent(c, "htlc_lock")) == 1, c.sent)
c.cur += 1; run(c, on_disk, 2)
check("once it no longer can: one new lock", len(sent(c, "htlc_lock")) == 2 and on_disk["l1_lock"] == "l1tx2", c.sent)

# 5d. somebody else closes the order (the secret is public with our claim) before we read our claim's receipt
def closed_early(**k):
    c = Chain(); c.install(); r = rec(l1_lock="L", taker="T", refundee="0xr", claim_tx="0xclaim", claim_at=10, **k)
    c.locks["L"] = {"status": "open", "expiry": 2000}; c.cur = 2000
    c.od = {"st": 4, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xr", "hid": "L"}
    return c, r
c, r = closed_early(); run(c, r, now=20)
check("claim still pending: the NADO is not refunded", not sent(c, "htlc_refund") and not r.get("done"), c.sent)
c.receipt = 1; run(c, r, now=30)
check("the claim paid us: the NADO is never refunded", not sent(c, "htlc_refund") and r.get("done") == "paid_taker_unclaimed", (c.sent, r))
c, r = closed_early(); c.receipt = 0; c.eth_match = True; run(c, r, now=20)
check("the claim reverted and the ETH is still there: claimed again, nothing refunded",
      len(sent(c, "eth_claim")) == 1 and not sent(c, "htlc_refund"), c.sent)
c, r = closed_early(); c.receipt = 0; run(c, r, 2, now=20)
check("the ETH left the lock before its deadline: no refund on the first look", not sent(c, "htlc_refund") and not r.get("claim_ok"), c.sent)
run(c, r, 2, now=700)
check("... and then it counts as paid", r.get("claim_ok") and not sent(c, "htlc_refund"), (c.sent, r))
c, r = closed_early(); c.receipt = 0; run(c, r, now=3001)
check("never paid and the ETH deadline is over: our NADO comes home", len(sent(c, "htlc_refund")) == 1, c.sent)

# 6. filled too late to lock safely: no lock, logged once, then the expiry path
c = Chain(); c.install(); r = rec()
c.cur = 2000 - 20; c.od = {"st": 2, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xr", "hid": None}
run(c, r, 3); check("a fill too late to lock: nothing locked", not sent(c, "htlc_lock") and r.get("flag_late"))

# 7. the ETH amount is exact
c = Chain(); c.install(); r = rec(l1_lock="L", taker="T", refundee="0xr", foreign="0.00496")
c.locks["L"] = {"status": "open", "expiry": 2000}
c.od = {"st": 2, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xr", "hid": "L"}
seen = []
M.eth = lambda cmd, *a: seen.append(a) or {"matchesTerms": False}
run(c, r); check("ETH value is exact wei (4960000000000000)", seen and seen[0][seen[0].index("--value") + 1] == "4960000000000000", seen)

# 8. one ETH tx in flight at a time: a second order's claim waits for the first to mine (a load-balanced RPC handed two
#    txs sent 30 s apart the same nonce on 2026-11-04, and the second replaced the first)
c = Chain(); c.install()
ra = rec(oid=7, l1_lock="LA", taker="T", refundee="0xr"); rb = rec(oid=8, l1_lock="LB", taker="T", refundee="0xr")
for k in ("LA", "LB"):
    c.locks[k] = {"status": "open", "expiry": 2000}
c.od = {"st": 2, "expn": 2000, "namt": 10 ** 9, "taker": "T", "tadr": "0xr", "hid": "L"}
c.eth_match = True; c.receipt = None
M.step(None, ra, now=10); M.step(None, rb, now=10)
check("a second claim is not sent while ours is unmined", len(sent(c, "eth_claim")) == 1 and not rb.get("claim_tx"), c.sent)
c.receipts[ra["claim_tx"]] = 1; M.step(None, ra, now=20); M.step(None, rb, now=20)
check("once the first claim mined, the second goes out", len(sent(c, "eth_claim")) == 2 and rb.get("claim_tx"), c.sent)

# 9. KEEPING THE BOOK FILLED (operator 2026-11-21: "fill the order book" — 80 NADO of asks from 0.00067 ETH a NADO)
class Book:
    """The refill's world: the wallet's spendable balance and its orders on the book, beside the Chain stubs."""
    def __init__(b, c, spend_nado):
        b.c, b.spend, b.orders, b.posted = c, int(spend_nado * M.RAW), {}, []
        M.balance = lambda addr: b.spend
        M.book = lambda addr: [(o, st, n) for o, (st, n) in b.orders.items()]
        # the chain clock RELATIVE to the real one (72 h ahead, as measured 2026-12-19), never a fixed date: a fixed
        # 1_800_000_000 drifted past what one order window bridges as the real date approached it, and refill posted nothing
        M.root = lambda: {"cursor": c.cur, "block_ts": int(time.time()) + 72 * 3600}
        def blob(kd, p, label):
            c.sent.append((p["method"], p["args"]))
            if p["method"] == "post":
                on_disk = os.path.exists(M.rec_path(p["args"][0]))
                b.posted.append((p["args"][0], p["args"][2], p["args"][4], on_disk))
                b.orders[p["args"][0]] = (1, p["args"][2])       # the order lands open
        M.blob = blob

from decimal import Decimal as _D
KD = {"address": "ndoMAKER"}
_main = M.LADDER[:8]
check("the ladder (funded 2026-11-22): eight asks of 50 NADO from 0.00067 ETH a NADO, each 5 % over the last, exact to the wei, 400 in all",
      _main[0] == (50, "0.0335") and len(_main) == 8 and _main[-1][1] == "0.04713786"
      and abs(float(_main[-1][1]) / 50 - 0.00067 * 1.05 ** 7) < 1e-9, M.LADDER)
check("the test rungs (2026-12-19; fifty from 2026-12-20): asks of 1 NADO for 0.0001 ETH, APPENDED after the ladder so no open "
      "position's rung index moves — and RETIRED in place with the ladder's centre rung once the book went two-sided "
      "(2026-12-21), so no ask sits at or under the bids and the asks start one step over 0.00067",
      M.TEST_RUNGS == [(1, "0.0001")] * 50 and M.RETIRED_RUNGS == {0, 7} | set(range(8, 58)) | set(range(58, 67))
      and M.LADDER[8:58] == M.TEST_RUNGS and M.LADDER[:8] == _main
      and min(_D(e) / n for i, (n, e) in enumerate(M.LADDER) if i not in M.RETIRED_RUNGS) == _D("0.0007035")
      and max(_D(e) / n for n, e in M.BID_LADDER) == _D("0.0006"), (M.LADDER, M.BUDGET_NADO))
check("the node's own funding (2026-12-20, as much as the first dex funding): nine asks of 50 NADO APPENDED after the test rungs, "
      "carrying the ladder on 5 % a rung from the retired top rung's price — and REMOVED again (2026-12-21, the operator: "
      "\"remove\", the NADO back into the bond): retired in place, the budget back to the six live main asks' 300 NADO",
      M.LADDER[58:] == M.OWN_RUNGS and len(M.OWN_RUNGS) == 9 and all(n == 50 for n, _ in M.OWN_RUNGS)
      and M.OWN_RUNGS[0] == _main[-1] and all(abs(float(e) / 50 - 0.00067 * 1.05 ** (7 + i)) < 1e-9 for i, (_, e) in enumerate(M.OWN_RUNGS))
      and M.BUDGET_NADO == 300 == sum(n for i, (n, _) in enumerate(M.LADDER) if i not in M.RETIRED_RUNGS),
      (M.OWN_RUNGS, M.BUDGET_NADO))
_b = M.BUDGET_NADO; M.BUDGET_NADO = 0
check("a budget of 0 posts nothing (the switch it was on 2026-11-21, when the wallet's NADO went to staking)",
      (lambda c, b: (M.refill(KD), b.posted)[1] == [])(*(lambda c: (c, Book(c, 500)))((lambda c: (c.install(), c)[1])(Chain()))))
# the refill's own behaviour on a small ladder of its own (10 NADO rungs, an 80 budget) — the logic, not today's numbers
M.LADDER = [(10, format((10 * M._D("0.00067") * M._D("1.05") ** i).quantize(M._D("1e-8")).normalize(), "f")) for i in range(8)]
M.BUDGET_NADO = 80
M.RETIRED_RUNGS = frozenset()                      # the small ladder retires nothing; today's retirement is checked above
c = Chain(); c.install(); b = Book(c, 200)
r0 = M.refill(KD)
check("an empty book: the lowest rung is posted, its secret on disk BEFORE the order",
      r0 and r0["rung"] == 0 and b.posted[0][1] == 10 * M.RAW and b.posted[0][2] == "0.0067" and b.posted[0][3], b.posted)
M.refill(KD)
check("one rung a pass: the next pass posts rung 1", [p[2] for p in b.posted] == ["0.0067", "0.007035"], b.posted)
for _ in range(10): M.refill(KD)
check("…to the budget and no further: 80 NADO, all eight rungs, no ninth order",
      len(b.posted) == 8 and sorted(r["rung"] for r in M.mine()) == list(range(8)), [p[2] for p in b.posted])

# A RETIRED RUNG (2026-12-20: the top 50-NADO rung retired to fund fifty cheap ones) keeps its index, is never posted, and
# its open order is cancelled; a taken one runs its course
_ret = M.RETIRED_RUNGS; M.RETIRED_RUNGS = frozenset({1})
c = Chain(); c.install(); b = Book(c, 200)
M.refill(KD); M.refill(KD); M.refill(KD)
check("a retired rung is skipped: rungs 0, 2, 3 posted, never 1", sorted(r["rung"] for r in M.mine()) == [0, 2, 3], [r["rung"] for r in M.mine()])
c = Chain(); c.install(); c.od = {"st": 1, "expn": 2000, "expf": 3000}
rr = rec(oid=41, rung=1); M.step(None, rr, now=1)
check("a retired rung's open order is cancelled", sent(c, "cancel") == [("cancel", [41])], c.sent)
c = Chain(); c.install(); c.od = {"st": 1, "expn": 2000, "expf": 3000}
rk = rec(oid=42, rung=0); M.step(None, rk, now=1)
check("…and a live rung's open order is left on the book", sent(c, "cancel") == [], c.sent)
c = Chain(); c.install(); c.od = {"st": 2, "expn": 2000, "expf": 3000, "taker": "t", "tadr": "0x1|r", "namt": M.RAW}
rt = rec(oid=43, rung=1); M.step(None, rt, now=1)
check("…a taken order on a retired rung is not cancelled (the buyer's swap runs its course)", sent(c, "cancel") == [], c.sent)
M.RETIRED_RUNGS = frozenset()

c = Chain(); c.install(); b = Book(c, 25)
b.orders[999] = (1, 10 * M.RAW)                                # a BTC ask posted by hand, open: its 10 NADO are owed
M.refill(KD); M.refill(KD)
check("the wallet covers what it may yet lock: 25 NADO spendable, 10 owed to a hand-posted ask -> one rung, not two",
      len(b.posted) == 1, b.posted)
b.orders[999] = (2, 10 * M.RAW)
M.refill(KD)
check("…a taken order not yet locked is still owed", len(b.posted) == 1, b.posted)

c = Chain(); c.install(); b = Book(c, 40)
r0 = M.refill(KD); r1 = M.refill(KD)
oid1 = r1["oid"]; locked = M.rec_path(oid1); rr = json.load(open(locked)); rr["l1_lock"] = "L1"; M.save(rr)
b.orders[oid1] = (2, 10 * M.RAW); b.spend -= 10 * M.RAW        # taken and locked: its NADO left the balance into the lock
M.refill(KD)
check("a taken order whose NADO is already locked is not owed twice (40 spendable: three rungs fit)", len(b.posted) == 3, b.posted)

c = Chain(); c.install(); b = Book(c, 200)
r0 = M.refill(KD); M.refill(KD)
r0 = json.load(open(M.rec_path(r0["oid"]))); r0["done"] = "settled"; M.save(r0); del b.orders[r0["oid"]]
r2 = M.refill(KD)
check("a rung whose position ended is posted again", r2 and r2["rung"] == 0 and len(b.posted) == 3, b.posted)

c = Chain(); c.install(); b = Book(c, 200)
rn = M.refill(KD); del b.orders[rn["oid"]]                     # the post never landed
c.od = {"st": 0, "expn": None, "namt": None}
c.cur = rn["posted_cur"] + 100; M.step(None, rn)
check("a post not on the book yet keeps its rung (it may still land)", not rn.get("done") and M.refill(KD)["rung"] == 1, rn)
rn = json.load(open(M.rec_path(rn["oid"])))
c.cur = rn["posted_cur"] + M.NOT_POSTED_BLOCKS + 1; M.step(None, rn)
check("…never on the book 200 blocks after posting: done, its rung freed and posted again",
      rn.get("done") == "not_posted" and M.refill(KD)["rung"] == 0, rn)

# 10. a held ladder says why, once — not silently (the first live run held at one rung for an hour, its log empty)
c = Chain(); c.install(); b = Book(c, 15); said = []; M.log = lambda *a: said.append(" ".join(map(str, a))); M._held_why = None
M.refill(KD); M.refill(KD); M.refill(KD)
holds = [x for x in said if x.startswith("refill holds")]
check("a ladder the wallet cannot grow says why, once: " + (holds[0] if holds else "nothing said"),
      len(b.posted) == 1 and len(holds) == 1 and "15.00 NADO spendable" in holds[0] and "10.00 owed" in holds[0], said)
b.spend += 20 * M.RAW; M.refill(KD); b.spend -= 20 * M.RAW; M.refill(KD)
check("…and again when it holds anew after growing", len([x for x in said if x.startswith("refill holds")]) == 2 and len(b.posted) == 2, said)

# 11. cancel: every OPEN ask of ours off the book; a taken one is left to run its course
c = Chain(); c.install(); b = Book(c, 200); ra = M.refill(KD); rb = M.refill(KD)
st = {ra["oid"]: 1, rb["oid"]: 2}; M.order = lambda o: {"st": st[o]}
n = M.cancel(KD)
check("cancel takes the open ask off the book and leaves the taken one to finish",
      n == 1 and sent(c, "cancel") == [("cancel", [ra["oid"]])], c.sent)

# 12. AN ASK TAKEN IN PARTS (#236): each part of ours that pays the ask's price gets its own secret (on disk first), is
# armed before anything is locked, then runs as its own swap; a part under the price is never armed and is released
import importlib, hashlib; M = importlib.reload(M)
c = Chain(); c.install()
par = rec(oid=7, nado="50", foreign="0.0335", maker=KD["address"])
R = M.RAW
S = {"parent": {"11": 7, "12": 7, "13": 99}, "st": {"7": 1, "11": 2, "12": 2, "13": 2}, "hvm": {},
     "namt": {"7": 50 * R, "11": 10 * R, "12": 10 * R, "13": 10 * R}, "taken": {"7": 30 * R},
     "wamt": {"11": "0.0067", "12": "0.00669999", "13": "1"}, "fillh": {"11": 1000, "12": 1000, "13": 1000},
     "expn": {"11": 2000, "12": 2000}, "expf": {"11": 10 ** 10, "12": 10 ** 10},
     "mk": {"7": 1, "11": 1, "12": 1}, "maker": {"7": KD["address"], "11": KD["address"], "12": KD["address"]}}
M.contract = lambda: S
new_recs = M.parts(KD)
p11 = new_recs[0] if new_recs else {}
check("a part at exactly the ask's price gets a record of its own: a fresh secret on disk, its hashlock that secret's SHA-256",
      [r["oid"] for r in new_recs] == [11] and p11["part_of"] == 7 and p11["secret"] != par["secret"]
      and p11["hashlock"] == hashlib.sha256(bytes.fromhex(p11["secret"])).hexdigest() and p11["foreign"] == "0.0067"
      and p11["nado"] == "10" and json.load(open(M.rec_path(11)))["secret"] == p11["secret"] and c.sent == [], (new_recs, c.sent))
check("…a part 1e-8 ETH under the price gets none and is not armed; another maker's part is not ours",
      not os.path.exists(M.rec_path(12)) and not os.path.exists(M.rec_path(13)), os.listdir(M.PRIV))
check("…and the next pass makes no second record for a part it already holds", M.parts(KD) == [])
c.od = {"st": 2, "expn": 2000, "namt": 10 * R, "taker": "T", "tadr": "0xr", "hid": None, "hvm": None}
run(c, p11, 3)
arms = sent(c, "arm")
check("an unarmed part: arm is sent (once per 5 min) with the part's own hashlock and its VM image, and NOTHING is locked",
      len(arms) == 1 and arms[0][1] == [11, p11["hashlock"], *M.O.vm_hashlock_parts(p11["secret"])] and not sent(c, "htlc_lock"), c.sent)
c.od["hvm"] = 12345
run(c, p11)
lk = sent(c, "htlc_lock")
check("once armed, the part's own NADO is locked under the part's own hashlock",
      len(lk) == 1 and lk[0][1] == 10 * R and lk[0][2]["hashlock"] == p11["hashlock"], c.sent)
c.sent.clear(); c.cur = 1000 + M.O.FILL_WINDOW + 1; M.parts(KD); M.parts(KD)
check("the part under the price is released back to the ask once its taker's window has passed (once, not every pass)",
      sent(c, "release") == [("release", [12])], c.sent)
_book = M.book(KD["address"])
check("what the wallet still owes an ask taken in parts is its remainder: the parts are their own rows",
      sorted(_book) == [(7, 1, 20 * R), (11, 2, 10 * R), (12, 2, 10 * R)], _book)

# 13. THE BUY SIDE (operator 2026-12-21: "place buy orders too", centred on 0.00067, 0.05 ETH): a BID buys NADO with PAYOUT's
# ETH. We hold the secret and FUND the ETH first, so the paths that matter are the ones where the secret could leave us
# while our ETH is not where the seller can take it — or where we could keep both sides.
M = importlib.reload(M)
TK = "0x" + "ab" * 20                                            # the seller's ETH address (tadr's last "|" piece)
H0 = hashlib.sha256(bytes.fromhex("cd" * 32)).hexdigest()


class Eth:
    """The ETH leg: what `show` reads under the lock's exact terms, and every command sent."""
    def __init__(e): e.held = 0; e.calls = []; e.n = 0
    def __call__(e, cmd, *a):
        e.calls.append((cmd, *a))
        if cmd == "show":
            return {"held": str(e.held), "matchesTerms": e.held > 0}
        e.n += 1; return {"txid": f"0x{cmd}{e.n}"}
    def sent(e, cmd): return [c for c in e.calls if c[0] == cmd]
    def arg(e, call, k): return call[call.index("--" + k) + 1]


def bidc(wall=10 ** 6, cur=1000, eth_wei=10 ** 18):
    c = Chain(); c.install(); e = Eth(); M.eth = e
    M.eth_balance = lambda addr: eth_wei
    M.root = lambda: {"cursor": c.cur}                           # no block_ts: only the real-clock rule (dex.js) judges
    c.cur = cur; return c, e


def bid(**k):
    r = {"oid": 9, "kind": "bid", "hashlock": H0, "secret": "cd" * 32, "net": "eth", "nado": "10", "foreign": "0.006",
         "addr": M.PAYOUT, "expn": 2000, "expf": 10 ** 6 + 20 * 3600, "maker": "ndoMAKER", "mm": "otc_mm.py", "brung": 0}
    r.update(k); M.save(r, new=True); return r


W = 10 ** 6                                                      # the real clock in these scenarios
KDB = {"address": "ndoMAKER"}
FILLED = lambda **k: {"st": 2, "expn": 2000, "expf": W + 20 * 3600, "namt": 10 * M.RAW, "taker": "ndoSELLER",
                      "tadr": "ndoSELLER|" + TK, "hid": None, "hvm": 1, **k}
OPENL = lambda **k: {"status": "open", "claimant": "ndoMAKER", "hashlock": H0, "amount": 10 * M.RAW, "expiry": 2000, **k}

check("the bid ladder, sized to the ETH on hand (2026-12-21, \"use the available money\"): seven bids of 1 NADO, the top at "
      "0.00060 ETH and each 5 % under the one above, exact to 1e-8 ETH, ~0.0036 ETH in all; a 0.001 ETH gas reserve",
      M.BID_LADDER[0] == (1, "0.0006") and len(M.BID_LADDER) == 7 and M.BID_LADDER[-1] == (1, "0.00044106")
      and all(abs(float(e) - 0.0006 * 0.95 ** i) <= 5e-9 for i, (_, e) in enumerate(M.BID_LADDER))
      and sum(_D(e) for _, e in M.BID_LADDER) <= M.BID_BUDGET_ETH and M.GAS_RESERVE_ETH == _D("0.001"),
      M.BID_LADDER)

# the window: both clocks, at post and through the order's day (the chain clock 72 h ahead, as measured)
wall = int(time.time()); chain = wall + 72 * 3600
expn, expf = M.bid_window(1000, chain, wall)
ok_now = M.bid_fillable(expn, expf, 1000, chain, wall)
later = all(M.bid_fillable(expn, expf, 1000 + b, chain + int(b * 6.3), wall + int(b * 5.8)) for b in range(0, M.BID_BLOCKS - 100, 500))
check("a new bid is fillable by the contract's chain-clock rule AND the seller's page rule, and stays so through its window",
      ok_now and later and expf - wall < 29 * 24 * 3600, (expn, expf - wall))
check("…and a bid whose ETH deadline does not clear the NADO window on the seller's clock is not",
      not M.bid_fillable(expn, wall + (expn - 1000) * 8, 1000, chain, wall))

# open: left alone while fillable; cancelled once the seller's page would refuse it
c, e = bidc(); r = bid(); c.od = {"st": 1, "expn": 2000, "expf": W + 20 * 3600}
M.step(KDB, r, now=W)
check("an open fillable bid: nothing sent, nothing funded", c.sent == [] and e.calls == [], (c.sent, e.calls))
c.od["expf"] = W + 1000 * 8; M.step(KDB, r, now=W)
check("an open bid the seller's page would refuse is cancelled (a bid holds nothing while open)", sent(c, "cancel") == [("cancel", [9])], c.sent)

# filled: the ETH lock is funded to the seller's ETH address under OUR hashlock, exact wei, deadline = expf, refundee = us
c, e = bidc(); r = bid(); c.od = FILLED()
M.step(KDB, r, now=W)
f = e.sent("fund")
check("a filled bid funds the ETH lock: claimant the seller's ETH address, our hashlock, deadline expf, exact wei, "
      "after a show found none already there",
      len(f) == 1 and e.arg(f[0], "claimant") == TK and e.arg(f[0], "hash") == H0 and e.arg(f[0], "deadline") == str(W + 20 * 3600)
      and e.arg(f[0], "value") == "6000000000000000" and e.calls[0][0] == "show" and r.get("funding") and r["fund_tx"] == "0xfund1",
      e.calls)
c.receipt = None; M.step(KDB, r, now=W + 10)
check("a fund not yet mined: nothing re-sent", len(e.sent("fund")) == 1, e.calls)
c.receipts["0xfund1"] = 1; M.step(KDB, r, now=W + 20)
check("…mined: funded, then only waits for the seller's lock", r.get("fund_ok") and len(e.sent("fund")) == 1 and not sent(c, "release"))
c.cur = 1000 + M.O.FILL_WINDOW + 50; M.step(KDB, r, now=W + 30); M.step(KDB, r, now=W + 40)
check("a FUNDED bid is never released, however long the seller waits (a refill would reveal the secret under the first "
      "taker's live ETH lock)", not sent(c, "release"), c.sent)

# a fund that reverted is retried — after a show, so a lock that did land is never funded twice
c, e = bidc(); r = bid(fund_tx="0xold", funding=1, taker_eth=TK, fund_at=W); c.od = FILLED(); c.receipts["0xold"] = 0
M.step(KDB, r, now=W + 5); M.step(KDB, r, now=W + 6)
check("a reverted fund is retried after a show", len(e.sent("fund")) == 1 and e.sent("show") and r["fund_tx"] == "0xfund1", e.calls)
c, e = bidc(); r = bid(funding=1, taker_eth=TK); c.od = FILLED(); e.held = 6 * 10 ** 15
M.step(KDB, r, now=W)
check("a fund that landed while the service was down is found, not sent again", r.get("fund_ok") and not e.sent("fund"), e.calls)

# one ETH tx of ours in flight at a time (the load-balanced RPC's shared nonce, 2026-11-04)
c, e = bidc(); bid(oid=31, claim_tx="0xpending", kind="ask"); r = bid(oid=32); c.od = FILLED(); c.receipt = None
M.step(KDB, r, now=W)
check("a fund waits while another order's ETH tx is unmined", not e.sent("fund"), e.calls)

# no ETH to fund with: waits, says so, funds nothing
c, e = bidc(eth_wei=10 ** 15); r = bid(); c.od = FILLED(); said = []; M.log = lambda *a: said.append(" ".join(map(str, a)))
M.step(KDB, r, now=W); M.step(KDB, r, now=W + 1)
check("PAYOUT short of the bid's ETH: nothing funded, said once", not e.sent("fund") and len([x for x in said if "cannot fund" in x]) == 1, said)

# a fill we will not fund (a malformed ETH address): released once the taker's window passes — only while unfunded
c, e = bidc(); r = bid(); c.od = FILLED(tadr="ndoSELLER|not-an-address", fillh=1000)
M.step(KDB, r, now=W)
check("an unfundable fill inside the taker's window: nothing sent", not sent(c, "release") and not e.sent("fund"), (c.sent, e.calls))
c.cur = 1000 + M.O.FILL_WINDOW + 1; M.step(KDB, r, now=W); M.step(KDB, r, now=W)
check("…past it: released once (the bond pays for the lockout), never funded", sent(c, "release") == [("release", [9])] and not e.sent("fund"), c.sent)

# bound: the NADO is claimed only once the lock is verified AND our ETH is still there; then settled
c, e = bidc(); r = bid(fund_tx="0xf", fund_ok=True, funding=1, taker_eth=TK); c.od = FILLED(hid="LK"); c.locks["LK"] = OPENL()
e.held = 6 * 10 ** 15
M.step(KDB, r, now=W)
cl = sent(c, "htlc_claim")
check("a verified lock with our ETH in place: the NADO is claimed with the secret (fee-exempt, no amount)",
      len(cl) == 1 and cl[0][2] == {"htlc_id": "LK", "preimage": "cd" * 32} and cl[0][1] == 0 and cl[0][3] == 0, c.sent)
M.step(KDB, r, now=W + 1)
check("…not re-sent within 2 minutes", len(sent(c, "htlc_claim")) == 1)
c.locks["LK"]["status"] = "claimed"; M.step(KDB, r, now=W + 2)
st = sent(c, "settle")
check("the lock reads claimed: NADO bought, and we settle the order with the secret's limbs (the bond goes home)",
      r.get("nado_ok") and len(st) == 1 and st[0][1] == [9, *M.O.preimage_limbs("cd" * 32)], c.sent)
c.od["st"] = 3; M.step(KDB, r, now=W + 30 * 3600)
check("settled: done, and the ETH is never refunded — even past its deadline (it is the seller's, paid for)",
      r.get("done") == "settled" and not e.sent("refund"), (r, e.calls))

for name, lk, extra in (("claimable by someone else", OPENL(claimant="ndoOTHER"), {}),
                        ("under another hashlock", OPENL(hashlock="ee" * 32), {}),
                        ("short of the order's amount", OPENL(amount=10 * M.RAW - 1), {}),
                        ("expiring before our claim can land", OPENL(expiry=1050), {}),
                        ("already refunded", OPENL(status="refunded"), {}),
                        ("found when our ETH lock is gone", OPENL(), {"held": 0}),
                        ("found too close to the ETH deadline for the seller to claim", OPENL(), {"now": W + 20 * 3600 - 9000})):
    c, e = bidc(); r = bid(oid=50, fund_tx="0xf", fund_ok=True, funding=1, taker_eth=TK); c.od = FILLED(hid="LK")
    c.locks["LK"] = lk; e.held = extra.get("held", 6 * 10 ** 15)
    M.step(KDB, r, now=extra.get("now", W))
    check(f"a bound NADO lock {name}: NOT claimed, the secret stays ours", not sent(c, "htlc_claim"), c.sent)

# funded, never completed: expire, wait for the ETH deadline, refund, confirm, done
c, e = bidc(); r = bid(fund_tx="0xf", fund_ok=True, funding=1, taker_eth=TK); c.od = FILLED(); e.held = 6 * 10 ** 15
c.cur = 2000; M.step(KDB, r, now=W)
check("a funded bid nobody completed: expire sent at its window's end", sent(c, "expire") == [("expire", [9])], c.sent)
c.od["st"] = 4; M.step(KDB, r, now=W + 20 * 3600 - 1)
check("expired, our ETH locked: no refund before the deadline (the contract would refuse it)", not e.sent("refund") and not r.get("done"))
M.step(KDB, r, now=W + 20 * 3600)
rf = e.sent("refund")
check("…at the deadline the ETH is refunded, under the same exact terms",
      len(rf) == 1 and e.arg(rf[0], "refundee") == M.PAYOUT and e.arg(rf[0], "claimant") == TK and e.arg(rf[0], "value") == "6000000000000000", e.calls)
c.receipts[r["refund_tx"]] = 1; e.held = 0; M.step(KDB, r, now=W + 20 * 3600 + 60)
check("…refund mined and the lock empty: done", r.get("done") == "expired" and r.get("eth_end") == "refunded" and len(e.sent("refund")) == 1, r)

c, e = bidc(); r = bid(fund_tx="0xf", fund_ok=True, funding=1, taker_eth=TK, nado_ok=True); c.od = FILLED(st=4)
M.step(KDB, r, now=W + 40 * 3600)
check("expired AFTER we claimed the NADO: done, the ETH never refunded", r.get("done") == "expired" and not e.sent("refund"), e.calls)
c, e = bidc(); r = bid(fund_tx="0xf", fund_ok=True, funding=1, taker_eth=TK, t_lock="LK"); c.od = FILLED(st=4, hid="LK")
c.locks["LK"] = OPENL(status="claimed"); e.held = 6 * 10 ** 15
M.step(KDB, r, now=W + 40 * 3600)
check("…and so is one whose claim landed while the service was down (the lock reads claimed by us)",
      r.get("done") == "expired" and r.get("nado_ok") and not e.sent("refund"), e.calls)
c, e = bidc(); r = bid(); c.od = FILLED(st=5)
M.step(KDB, r, now=W)
check("a cancelled bid that was never funded: done, nothing to refund", r.get("done") == "cancelled" and e.calls == [], e.calls)

# the asks' refill never counts a bid as NADO owed
S = {"mk": {"1": 1, "2": 1}, "st": {"1": 1, "2": 1}, "maker": {"1": "ndoMAKER", "2": "ndoMAKER"},
     "namt": {"1": 50 * M.RAW, "2": 10 * M.RAW}, "kind": {"1": M.O.ASK, "2": M.O.BID}}
M.contract = lambda: S
check("the wallet's NADO owed counts its ASKS only — a bid owes ETH", M.book("ndoMAKER") == [(1, 1, 50 * M.RAW)], M.book("ndoMAKER"))

# refill_bids: posts while PAYOUT's ETH covers every unfunded bid, the new one and the gas reserve; holds and says why
M = importlib.reload(M)
c = Chain(); c.install(); b = Book(c, 0); said = []; M.log = lambda *a: said.append(" ".join(map(str, a)))
bal = [2864 * 10 ** 12]                                          # what PAYOUT held on 2026-12-21
M.eth_balance = lambda addr: bal[0]
for _ in range(6): M.refill_bids(KD)
holds = [x for x in said if x.startswith("bid refill holds")]
check("PAYOUT's 0.002864 ETH: three bids go up (0.0006 + 0.00057 + 0.0005415 + the 0.001 reserve = 0.0027115), the fourth "
      "waits, and it says why, once",
      [p[2] for p in b.posted] == ["0.0006", "0.00057", "0.0005415"] and len(holds) == 1 and "0.002864 ETH" in holds[0]
      and "bid rung 3" in holds[0], (b.posted, said))
posts = [x for x in c.sent if x[0] == "post"]
check("…each a BID of 1 NADO for its ETH, the ETH address PAYOUT (the refundee), secret on disk first",
      all(p[1][1] == M.O.BID and p[1][2] == 1 * M.RAW and p[1][5] == M.PAYOUT for p in posts) and all(x[3] for x in b.posted), posts)
check("…recorded by bid rung, never counted on the ask ladder",
      sorted(r.get("brung") for r in M.mine()) == [0, 1, 2] and all(r["kind"] == "bid" and r.get("rung") is None for r in M.mine()))
for r in M.mine():                                               # all three taken and funded: their ETH left the balance
    r["fund_tx"] = "0xf"; M.save(r); bal[0] -= int(_D(r["foreign"]) * 10 ** 18)
M.refill_bids(KD)
check("…a funded bid's ETH has left the balance and is not owed twice (0.0011525 left: under the next rung + reserve)",
      len(b.posted) == 3, b.posted)
bal[0] += 5 * 10 ** 15                                           # the asks sold: their ETH lands in PAYOUT
for _ in range(8): M.refill_bids(KD)
check("ETH the asks earn funds the rest of the bid ladder, top rung first, and no more than the ladder",
      [p[2] for p in b.posted] == [e for _, e in M.BID_LADDER], b.posted)

# bid parts: a seller may take part of a bid at THEIR price — at most ours, and big enough to be worth the gas
c = Chain(); c.install()
pb = bid(oid=70, maker=KD["address"])
R = M.RAW
S = {"parent": {"71": 70, "72": 70, "73": 70}, "st": {"70": 1, "71": 2, "72": 2, "73": 2}, "hvm": {},
     "namt": {"70": 10 * R, "71": 5 * R, "72": 5 * R, "73": 1 * R}, "taken": {"70": 7 * R},
     "wamt": {"71": "0.003", "72": "0.00300001", "73": "0.0005"}, "fillh": {"71": 1000, "72": 1000, "73": 1000},
     "expn": {"71": 2000, "72": 2000, "73": 2000}, "expf": {"71": W, "72": W, "73": W}}
M.contract = lambda: S
nr = M.parts(KD)
check("a bid part at exactly the bid's price gets its own secret and runs as a bid",
      [x["oid"] for x in nr] == [71] and nr[0]["kind"] == "bid" and nr[0]["secret"] != pb["secret"]
      and nr[0]["hashlock"] == hashlib.sha256(bytes.fromhex(nr[0]["secret"])).hexdigest(), nr)
check("…a part asking 1e-8 ETH more than the bid's price, or under 2 NADO, gets none",
      not os.path.exists(M.rec_path(72)) and not os.path.exists(M.rec_path(73)))

print("ALL PASS — every otc_mm path ends with the money where it belongs" if not fails else f"{fails} FAILED")
raise SystemExit(1 if fails else 0)

import os, sys, tempfile; os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-otcmm-")   # BEFORE any nado import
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
        s.cur = 1000; s.od = {}; s.locks = {}; s.sent = []; s.eth_match = False; s.receipt = None; s.n = 0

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

        def l1(kd, rcp, amount, data, label, fee=M.MIN_TX_FEE):
            s.n += 1; tid = f"l1tx{s.n}"; s.sent.append((rcp, amount, data, fee))
            if rcp == "htlc_lock":
                s.locks[tid] = {"status": "open", "expiry": data["expiry"], "amount": amount}
            return {"txid": tid}
        M.l1 = l1
        M.blob = lambda kd, p, label: s.sent.append((p["method"], p["args"]))

        def eth(cmd, *a):
            s.sent.append(("eth_" + cmd,))
            if cmd == "show":
                return {"matchesTerms": s.eth_match}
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
c.eth_match = True; run(c, r)
check("matching ETH lock: claimed", len(sent(c, "eth_claim")) == 1 and r.get("claim_tx") == "0xclaim")
c.receipt = None; run(c, r, 2, now=100)
check("claim pending: no second claim, no settle yet", len(sent(c, "eth_claim")) == 1 and not sent(c, "settle"))
c.receipt = 1; run(c, r, now=200)
st = sent(c, "settle")
check("claim confirmed: we settle the order ourselves with the secret's limbs",
      r.get("claim_ok") and len(st) == 1 and st[0][1] == [5, *M.O.vm_hashlock_parts("cd" * 32)], st)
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

KD = {"address": "ndoMAKER"}
_main = M.LADDER[:8]
check("the ladder (funded 2026-11-22): eight asks of 50 NADO from 0.00067 ETH a NADO, each 5 % over the last, exact to the wei, 400 in all",
      _main[0] == (50, "0.0335") and len(_main) == 8 and _main[-1][1] == "0.04713786"
      and abs(float(_main[-1][1]) / 50 - 0.00067 * 1.05 ** 7) < 1e-9, M.LADDER)
check("the test rungs (2026-12-19; fifty from 2026-12-20): asks of 1 NADO for 0.0001 ETH, APPENDED after the ladder so no open "
      "position's rung index moves; the top ladder rung RETIRED in place to pay for them, so the budget stays 400",
      M.TEST_RUNGS == [(1, "0.0001")] * 50 and M.RETIRED_RUNGS == {7}
      and M.LADDER[8:58] == M.TEST_RUNGS and M.LADDER[:8] == _main, (M.LADDER, M.BUDGET_NADO))
check("the node's own funding (2026-12-20, as much as the first dex funding): nine asks of 50 NADO APPENDED after the test rungs, "
      "carrying the ladder on 5 % a rung from the retired top rung's price, and the budget grown by exactly their 450 NADO",
      M.LADDER[58:] == M.OWN_RUNGS and len(M.OWN_RUNGS) == 9 and all(n == 50 for n, _ in M.OWN_RUNGS)
      and M.OWN_RUNGS[0] == _main[-1] and all(abs(float(e) / 50 - 0.00067 * 1.05 ** (7 + i)) < 1e-9 for i, (_, e) in enumerate(M.OWN_RUNGS))
      and M.BUDGET_NADO == 850, (M.OWN_RUNGS, M.BUDGET_NADO))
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

print("ALL PASS — every otc_mm path ends with the money where it belongs" if not fails else f"{fails} FAILED")
raise SystemExit(1 if fails else 0)

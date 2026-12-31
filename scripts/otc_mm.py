#!/usr/bin/env python3
"""Operator market-maker for the cross-chain book, BOTH sides: ASK orders (sell NADO for mainnet ETH) from the node
wallet, and BID orders (buy NADO with mainnet ETH) from PAYOUT's ETH — bought low (BID_LADDER, under the centre), sold
high (LADDER, over it), the spread between them the maker's margin.

  post   — post the ladder (each secret written to private/ BEFORE its order is posted)
  watch  — the daemon (deploy/units/nado-otc-mm.service, operator machine): on a fill, lock the NADO in an L1 HTLC
           to the taker + bind; when the taker's ETH lock matches the terms exactly, claim it (reveals the secret),
           confirm the receipt and settle the order; an order nobody pays is expired and our lock refunded (step()).
           A BID runs the mirror image (step_bid): fund the ETH lock to the taker, verify the NADO lock they bind,
           claim it, settle; a bid nobody completes expires and its ETH is refunded after the deadline.
Every path is pinned by tests/test_the_otc_market_maker_ends_every_path_with_the_money_where_it_belongs.py and was
run on mainnet by tests/test_otc_market_maker_live_e2e.py (pay + walk, 2026-11-04). Keys: private/keys.dat (the node
wallet) and private/eth_deployer.json (pays the claim gas); HOME is a temp dir, never the live DB.
"""
import os, sys
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, REPO)
from scripts.temp_home import temp_dir   # noqa: E402
os.environ["HOME"] = temp_dir("nado-otcmm-")      # BEFORE any node import (CLAUDE.md rule 4)
import hashlib, json, subprocess, time, urllib.request, glob

from ops.key_ops import load_keys                                                     # noqa: E402
from ops.transaction_ops import construct_blob_tx, draft_transaction, create_transaction  # noqa: E402
from protocol import MIN_TX_FEE, TX_INCLUSION_DELAY, CHAIN_ID                         # noqa: E402
from execnode.games import otc as O                                                   # noqa: E402

PRIV = os.path.join(REPO, "private")
L1, EX = "http://127.0.0.1:9173", "http://127.0.0.1:9273"
OTC = "83562ce0cf5ee023d98b366bfcbc6e57"                 # static/dex.js OTC_CID
ETH_RPC = "https://ethereum-rpc.publicnode.com"
HTLC = "0x16a2714026cf9ace31cf4fd9b20fcedc3721e71b"     # static/dex.js NETS.eth.htlc (mainnet)
PAYOUT = "0x406Ed37679f237EA099985D8C9CE96B538F916b0"    # operator-chosen proceeds address (also pays claim gas)
BLOCKS = 28330                                           # ≈ 48 h at 6.1 s
# THE LADDER (operator 2026-11-21: "fill the order book"; centred where the last real interest was — 1 NADO for 0.00067 ETH,
# the order then being taken — asks only, 80 NADO of the node wallet): eight asks of 10 NADO, each rung 5 % over the one
# below, so the price has room to find itself. ETH amounts exact to the wei (Decimal), never a float.
from decimal import Decimal as _D
# FUNDED (operator 2026-11-22: the treasury's "dex funding" — 452 NADO — sent to the node wallet: "please open orders in dex
# reasonably"): eight asks of 50 NADO, 400 in all, the rest kept for fees and a rung re-posted after a fill.
CENTRE, STEP_PCT, RUNG_NADO, RUNGS = _D("0.00067"), _D("1.05"), 50, 8
LADDER = [(RUNG_NADO, format((RUNG_NADO * CENTRE * STEP_PCT ** i).quantize(_D("1e-8")).normalize(), "f")) for i in range(RUNGS)]   # (NADO, ETH)
# THE BUDGET (operator 2026-11-22, the dex funding in the wallet): 400 NADO — the whole ladder. It was 0 from 2026-11-21
# ("put them into staking" — the wallet's own NADO off the book); `cancel` still takes the open asks off.
BUDGET_NADO = 400                   # the most the ladder's live positions may hold
# TEST RUNGS (operator 2026-12-19: "put some really cheap nado orders on the dex eth, we want to test it"): three asks of
# 1 NADO for 0.0001 ETH — a swap anyone can walk end to end for cents, the claim gas roughly covered. APPENDED after the
# ladder, never inserted: a live position records its rung by INDEX, so a rung put in front would re-label every open
# position and the refill would post the ladder a second time. Their 3 NADO ride on top of the ladder's budget.
# MORE (operator 2026-12-20: "put up more cheap orders" — two of the three were taken within a day): ten. Grown by APPENDING
# only, the same index rule as above; 457 NADO in the wallet against 400 + 10 of budget.
# FIFTY (operator 2026-12-20, "open more orders" -> "more cheap ones"): the wallet's free NADO was spoken for (412 free, 410
# on the book, the rest bonded), so the TOP ladder rung (50 NADO at 0.04713786 ETH) is RETIRED to pay for 40 more. A retired
# rung keeps its INDEX (so nothing after it is re-labelled): refill never posts it, step() cancels its open order (re-sent every 5 min until it is off), and
# its NADO leaves the budget. INVARIANT: retire, never delete, a rung while any position may still hold its index.
TEST_RUNGS = [(1, "0.0001")] * 50
# TWO-SIDED (operator 2026-12-21: "the mm bot should have some profitable strategy that includes both selling and buying",
# "place buy orders too" -> centred on 0.00067, the last real trade): the fifty test rungs are RETIRED (the test is done,
# and an ask at 0.0001 under a bid at 0.0006 would be bought back from us at a loss), and so is rung 0 AT the centre, so
# the asks start one step over it (0.000703) and the bids one step under (BID_LADDER, 0.00060) — the gap is the margin.
RETIRED_RUNGS = frozenset({0, 7} | set(range(8, 8 + len(TEST_RUNGS))))
LADDER = LADDER + TEST_RUNGS
BUDGET_NADO += sum(n for n, _ in TEST_RUNGS) - sum(LADDER[i][0] for i in RETIRED_RUNGS)
# THE NODE'S OWN (operator 2026-12-20: "can you use your own funds? i bonded the dex funds by mistake" -> "as much as was
# the first dex funding"): 452 NADO of the node's own, as nine more asks of 50 NADO carrying the ladder on upward, 5 % a
# rung from where the retired top rung stood (0.00094 ETH a NADO) to 0.00139, the last 2 NADO left for fees. APPENDED
# after the test rungs, the same index rule. The wallet guard in refill holds a rung until its NADO is spendable, so a rung
# waits rather than fails while the node's unbond (one day) frees the rest.
OWN_RUNGS = [(RUNG_NADO, format((RUNG_NADO * CENTRE * STEP_PCT ** i).quantize(_D("1e-8")).normalize(), "f")) for i in range(RUNGS - 1, RUNGS + 8)]
LADDER = LADDER + OWN_RUNGS
BUDGET_NADO += sum(n for n, _ in OWN_RUNGS)
# …and RETIRED again the same day (operator 2026-12-21: "remove" — the NADO they held goes back into the bond): rungs
# 58-66 cancelled in place, the budget back to the six main asks' 300. Indices stay, so no live record's rung moves.
_OWN0 = len(LADDER) - len(OWN_RUNGS)
RETIRED_RUNGS = RETIRED_RUNGS | frozenset(range(_OWN0, len(LADDER)))
BUDGET_NADO -= sum(n for n, _ in OWN_RUNGS)
# THE BID LADDER (operator 2026-12-21, "Centre 0.00067"): seven bids of 1 NADO, the top one at 0.00060 ETH
# a NADO and each 5 % under the one above — ~0.0036 ETH in all from PAYOUT. A bid's ETH is
# locked only when a seller TAKES it, so the refill posts a rung only while PAYOUT's balance covers every bid that may
# yet be funded, the new one, and GAS_RESERVE_ETH for the fund/refund gas. Rungs are found by INDEX ("brung"), the same
# append-only rule as the asks'.
# SIZED TO THE ETH ON HAND (operator 2026-12-21: "i dont have that use the available money"): PAYOUT held 0.002864 ETH,
# so a rung is 1 NADO (0.0006 ETH) and three go up at once; the ETH the asks earn lands in PAYOUT and funds the rest
# (refill_bids reads the balance every pass), so the book's buying grows out of its own selling.
BID_TOP, BID_STEP, BID_RUNG_NADO, BID_RUNGS = _D("0.00060"), _D("0.95"), 1, 7
BID_LADDER = [(BID_RUNG_NADO, format((BID_RUNG_NADO * BID_TOP * BID_STEP ** i).quantize(_D("1e-8")).normalize(), "f")) for i in range(BID_RUNGS)]
BID_BUDGET_ETH = _D("0.045")        # the most the bid ladder's live positions may hold
GAS_RESERVE_ETH = _D("0.001")       # kept back in PAYOUT for the fund, claim and refund gas: a fund measured ~0.00002 ETH at
                                    # 0.23 gwei (2026-12-21), so this covers dozens of txs, or a few at a 20x gas spike
BID_BLOCKS = 14400                  # ≈ 1 day: a bid's ETH deadline sits past BOTH clocks' reading of its NADO window,
                                    # so a shorter window keeps the ETH a walked-away taker strands to days, not a week
BID_PART_MIN_NADO = 2               # a part smaller than this is not worth the ETH gas of funding it: released
REFILL_S = 60                       # how often the watcher tops the ladder up — one rung a pass
NOT_POSTED_BLOCKS = 200             # a position whose order is still not on the book this long after posting never landed
LOCK_SETTLED_BLOCKS = 60                   # past the last block a lock could land in, plus the reorg depth (45): it is not coming
RAW = 10 ** 10


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def get(u):
    with urllib.request.urlopen(u, timeout=15) as r:  # nosec B310 # loopback node URLs only
        return json.loads(r.read().decode())


def post_json(u, body):
    rq = urllib.request.Request(u, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(rq, timeout=25) as r:  # nosec B310 # loopback node URL
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return {"result": False, "message": e.read().decode()[:200]}


def tip():
    return int(get(L1 + "/get_latest_block")["block_number"])


def root():
    return get(EX + "/exec/root?ns=default&provisional=1")


def contract():
    return get(EX + f"/exec/contract?ns=default&cid={OTC}&provisional=1").get("storage", {})


def order(o):
    s = contract()
    return {k: (s.get(k) or {}).get(str(o)) for k in ("st", "namt", "hid", "taker", "tadr", "expn", "expf", "hsha", "hvm")}


def blob(kd, payload, label):
    t = tip()
    tx = construct_blob_tx(kd, payload, max_block=t + 40, fee=MIN_TX_FEE, min_block=t + TX_INCLUSION_DELAY)
    r = post_json(L1 + "/submit_transaction", tx)
    if not r.get("result"):
        raise RuntimeError(f"{label} refused: {r.get('message')}")
    return tx


def l1(kd, recipient, amount, data, label, fee=MIN_TX_FEE, before=None):
    """`before(tx)` runs once the transaction has its id and has NOT been sent (see the NADO lock in step)."""
    t = tip()
    d = draft_transaction(kd["address"], recipient, amount, kd["public_key"], int(time.time()), data, t + 40)
    d["chain_id"] = CHAIN_ID
    tx = create_transaction(d, kd["private_key"], fee)
    if before:
        before(tx)
    r = post_json(L1 + "/submit_transaction", tx)
    if not r.get("result"):
        raise RuntimeError(f"{label} refused: {r.get('message')}")
    return tx


def eth(*args):
    r = subprocess.run(["node", os.path.join(REPO, "scripts", "otc_eth_leg.mjs"), *args], capture_output=True, text=True, timeout=300)
    if r.returncode != 0:
        raise RuntimeError(f"otc_eth_leg {args[0]}: {r.stderr.strip()[:300]}")
    return json.loads(r.stdout.strip().splitlines()[-1])


def rec_path(o):
    return os.path.join(PRIV, f"otc_position_{o}.json")


def save(rec, new=False):
    p = rec_path(rec["oid"])
    fd = os.open(p, os.O_WRONLY | os.O_CREAT | (os.O_EXCL if new else os.O_TRUNC), 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(rec, f)
    os.chown(p, *(lambda s: (s.st_uid, s.st_gid))(os.stat(PRIV)))


# AN ASK MUST BE FILLABLE BY THE PAGE THAT SHOWS IT (a tester, 2026-12-18: every ask on the book refused with "the foreign
# deadline does not line up with its NADO expiry"). The contract judges an order by the CHAIN clock (chain_clock, measured
# 71.8 h AHEAD of real time that day); the ETH lock's deadline and the buyer's page (static/dex.js fillask, okAsk) judge it
# by REAL time. expf was set from the chain clock alone, so it fell ~92 real hours out while the NADO side expired in ~50:
# the maker could reclaim the NADO and still claim the buyer's ETH, and the page rightly refused all eight. INVARIANT: an
# ask satisfies BOTH clocks when posted (ask_window) and is taken off the book once the buyer's rule would refuse it
# (step); tests/test_a_market_maker_ask_is_fillable_under_both_clocks.py pins both against dex.js's own rule.
TAKER_SLACK_S = 48 * 3600          # how long (the buyer's reading, blocks at their fastest) a new ask stays fillable


def taker_fills(expn, expf, cur, wall):
    """static/dex.js fillask's okAsk, verbatim: the ETH deadline sits safely INSIDE the NADO window, in real time, with the
    window counted at 6 s/block and a 0.75 factor (the earliest the NADO expiry can arrive)."""
    left = max(0, int(expn) - int(cur))
    return int(expf) > wall + 1800 and int(expf) < wall + left * 6 * 0.75


def ask_window(cur, chain_now, wall):
    """(expn, expf) for a new ASK that the contract accepts by the chain clock AND a buyer can fill by real time for
    TAKER_SLACK_S; None when the two clocks are too far apart for one window."""
    # fundable on both clocks, still > the buyer's now + 30 min after TAKER_SLACK_S has passed, plus posting slack
    expf = max(chain_now + O.FOREIGN_MIN_S, wall + 1800) + TAKER_SLACK_S + 2 * 3600
    by_chain = -(-(expf + O.FOREIGN_MARGIN_S - chain_now) // O.BLOCK_SECS)         # contract: expf + margin < expn's time
    by_taker = -(-(expf - wall + TAKER_SLACK_S) * 2 // 9)                         # page: expf < wall + left * 4.5
    blocks = max(BLOCKS, by_chain, by_taker) + 600                                  # the blob lands a few blocks later
    if blocks > O.HTLC_MAX_TIMELOCK // 2 or expf - wall > 29 * 24 * 3600:
        return None
    return cur + blocks, expf


def bid_fillable(expn, expf, cur, chain_now, wall):
    """A BID both the contract (CHAIN clock: otc.py post/fill, `time + (expn - cursor) * 6 + 7200 < expf`) and the seller's
    page (REAL clock: static/dex.js fillask okBid and the nadolock check, `expf > now + blocksLeft * 8 + 7200`) accept:
    the NADO leg the maker CLAIMS ends safely before the ETH leg the maker FUNDS, on both readings."""
    left = max(0, int(expn) - int(cur))
    by_chain = chain_now is None or int(chain_now) + left * O.BLOCK_SECS + O.FOREIGN_MARGIN_S < int(expf)
    return by_chain and int(expf) > wall + left * 8 + 7200


def bid_window(cur, chain_now, wall):
    """(expn, expf) for a new BID, fillable under bid_fillable with room to spare on both clocks (the chain-side reading
    drifts ~+1 s per 100 s as the chain clock runs fast, so a 3 h slack covers the order's whole day); None when the ETH
    deadline would fall past what the ETH contract accepts (HtlcEth.MAX_WINDOW, 30 days)."""
    expn = cur + BID_BLOCKS
    expf = max(chain_now + BID_BLOCKS * O.BLOCK_SECS + O.FOREIGN_MARGIN_S + 3 * 3600, wall + BID_BLOCKS * 8 + 7200 + 3600)
    if expf - wall > 29 * 24 * 3600:
        return None
    return expn, expf


def post_one(kd, nado, ethamt, rung=None, kind="ask"):
    """Post one order — an ASK, or a BID (kind="bid", buying `nado` for `ethamt` of PAYOUT's ETH): its record (with the
    secret) written to disk BEFORE the order exists, then the order."""
    r = root(); cur, now = int(r["cursor"]), int(r["block_ts"])     # CHAIN time: what the contract judges by
    w = (bid_window if kind == "bid" else ask_window)(cur, now, int(time.time()))
    if w is None:
        log(f"no {kind.upper()} posted: the chain clock is {(now - time.time()) / 3600:+.0f} h off real time, past what one order window can bridge")
        return None
    expn, expf = w
    s = os.urandom(32).hex(); H = hashlib.sha256(bytes.fromhex(s)).hexdigest()
    o = int.from_bytes(os.urandom(4), "big") or 7
    rec = {"oid": o, "kind": kind, "hashlock": H, "secret": s, "net": "eth", "nado": str(nado), "foreign": ethamt,
           "addr": PAYOUT, "expn": expn, "expf": expf, "maker": kd["address"], "posted": now, "posted_cur": cur, "mm": "otc_mm.py"}
    if rung is not None:
        rec["brung" if kind == "bid" else "rung"] = rung
    save(rec, new=True)                                   # the secret is on disk BEFORE the order exists
    # a BID's wadr is PAYOUT: the ETH lock's REFUNDEE, the address our ETH key funds from (HtlcEth makes the funder the
    # refundee, and the seller's page reads the lock under exactly that refundee)
    blob(kd, {"op": "call", "contract": OTC, "method": "post",
              "args": [o, O.BID if kind == "bid" else O.ASK, nado * RAW, "eth", ethamt, PAYOUT, H, *O.vm_hashlock_parts(s), expn, expf]}, "post")
    log(f"posted {kind.upper()} #{o}{'' if rung is None else f' (rung {rung})'}: {nado} NADO for {ethamt} ETH (1 NADO = {float(ethamt)/nado:.6g} ETH), expn {expn}")
    return rec


def _wei(eth_amount):
    return int(_D(str(eth_amount)) * 10 ** 18)          # exact: a float of "0.00496" is not 0.00496


def refill_bids(kd):
    """KEEP THE BUY SIDE FILLED (operator 2026-12-21): post the highest BID_LADDER rung no live bid of ours holds — one a
    pass — while the bid ladder's live positions stay within BID_BUDGET_ETH and PAYOUT's ETH balance covers every bid
    not yet funded, the new one, and GAS_RESERVE_ETH. Returns the record or None."""
    live = [r for r in mine() if r.get("kind") == "bid"]
    held = {r.get("brung") for r in live if r.get("brung") is not None}
    committed = sum(_D(r["foreign"]) for r in live if not r.get("part_of"))     # a part's ETH is inside its parent's
    unfunded = sum(_wei(r["foreign"]) for r in live if not r.get("part_of") and not r.get("fund_tx"))
    for i, (nado, ethamt) in enumerate(BID_LADDER):
        if i in held:
            continue
        if committed + _D(ethamt) > BID_BUDGET_ETH:
            return _hold_bid(f"budget: {committed} of {BID_BUDGET_ETH} ETH on the bid ladder")
        bal = eth_balance(PAYOUT)
        if bal - unfunded < _wei(ethamt) + _wei(GAS_RESERVE_ETH):
            return _hold_bid(f"ETH: {bal / 1e18:.6f} ETH at {PAYOUT}, {unfunded / 1e18:.6f} owed to bids that may yet be "
                             f"funded, {GAS_RESERVE_ETH} kept for gas — bid rung {i} ({nado} NADO for {ethamt} ETH) waits for more")
        _hold_bid(None)
        return post_one(kd, nado, ethamt, rung=i, kind="bid")
    return _hold_bid("the bid ladder is full")


def eth_rpc(method, params):
    rq = urllib.request.Request(ETH_RPC, data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                                headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(rq, timeout=20) as r:  # nosec B310 # the public ETH RPC above
        return json.loads(r.read().decode()).get("result")


def eth_balance(addr):
    """PAYOUT's ETH, in wei — what the bid ladder may lock."""
    return int(eth_rpc("eth_getBalance", [addr, "latest"]), 16)


def balance(addr):
    """The wallet's SPENDABLE NADO, raw (bonded stake is not spendable)."""
    a = get(L1 + "/get_account?address=" + addr)
    return int((a.get("account") or a).get("balance", 0))


def book(addr):
    """The wallet's orders on the book as the contract holds them: [(oid, st, namt raw)]."""
    s = contract()
    m = lambda k: dict(s[k]) if isinstance(s.get(k), list) else (s.get(k) or {})
    mk, st, maker, namt, taken, kind = m("mk"), m("st"), m("maker"), m("namt"), m("taken"), m("kind")
    # what is still OURS to lock: an ask taken in parts (#236) owes only its remainder here — each part is its own row.
    # ASKS ONLY: a BID (and a bid's part) owes ETH, never the wallet's NADO — counted as NADO owed it held the ask ladder
    # back by the whole bid ladder (2026-12-21, two-sided)
    return [(int(o), int(st.get(o) or 0), int(namt.get(o) or 0) - int(taken.get(o) or 0)) for o in mk
            if maker.get(o) == addr and int(kind.get(o) or O.ASK) != O.BID]


def refill(kd):
    """KEEP THE BOOK FILLED (operator 2026-11-21): post the lowest rung of LADDER that no live position of ours holds — one
    a pass — while BOTH hold after it:
      * the ladder's live positions carry at most BUDGET_NADO, and
      * the wallet's spendable balance covers every NADO it may yet have to lock: an ask's NADO is locked only when it
        is TAKEN, so every order of ours still open or taken-but-unlocked on the book (the ladder's, and any posted by
        hand — a BTC ask this service does not handle) is owed, plus the new rung and its fees.
    A rung frees when its position ends (step: settled, expired, cancelled, or never posted). Returns the record or None."""
    live = [r for r in mine() if r.get("kind", "ask") == "ask"]          # the bids are refill_bids' (ETH, not NADO)
    held = {r.get("rung") for r in live if r.get("rung") is not None}
    committed = sum(_D(r["nado"]) for r in live if r.get("rung") is not None)
    locked = {r["oid"] for r in live if r.get("l1_lock")}
    bk = book(kd["address"]); onbook = {o for o, _, _ in bk}
    owed = sum(n for o, st, n in bk if st == 1 or (st == 2 and o not in locked))
    owed += sum(int(_D(r["nado"]) * RAW) for r in live if r["oid"] not in onbook)   # posted, not on the book yet
    spend = balance(kd["address"])
    for i, (nado, ethamt) in enumerate(LADDER):
        if i in held or i in RETIRED_RUNGS:                # a retired rung is never re-posted (FIFTY above)
            continue
        if committed + nado > BUDGET_NADO:
            return _hold(f"budget: {committed} of {BUDGET_NADO} NADO on the ladder")
        if spend - owed < nado * RAW + 10 * MIN_TX_FEE:
            # SAID, NOT SILENT (2026-11-21: one rung went up and the rest never did, with nothing in the log — the wallet
            # had 15 NADO spendable, and an hour went to finding that out)
            return _hold(f"wallet: {spend / RAW:.2f} NADO spendable, {owed / RAW:.2f} owed to orders that may yet lock — "
                         f"rung {i} ({nado} NADO) waits for more")
        _hold(None)
        return post_one(kd, nado, ethamt, rung=i)
    return _hold("the ladder is full")


_held_bid_why = None
def _hold_bid(why):
    """_hold, for the bid ladder: its own reason, so the two ladders' holds do not reset each other's log line."""
    global _held_bid_why
    if why != _held_bid_why and why is not None:
        log("bid refill holds: " + why)
    _held_bid_why = why
    return None


_held_why = None
def _hold(why):
    """Log why the ladder is not growing — once per change of reason, not every pass."""
    global _held_why
    if why != _held_why and why is not None:
        log("refill holds: " + why)
    _held_why = why
    return None


def cancel(kd):
    """Take every OPEN ask of ours off the book (a cancel only works while nobody has taken it; a taken one runs its
    course in watch). Each position then ends as "cancelled" in step(). Returns how many were sent."""
    n = 0
    for rec in mine():
        o = rec["oid"]
        if int(order(o)["st"] or 0) == 1:
            blob(kd, {"op": "call", "contract": OTC, "method": "cancel", "args": [o]}, "cancel")
            log(f"#{o} cancel sent ({rec['nado']} NADO for {rec['foreign']} ETH)"); n += 1
    log(f"{n} open ask(s) cancelled")
    return n


def post(kd):
    for i, (nado, ethamt) in enumerate(LADDER):
        if i in RETIRED_RUNGS:                             # retired: never posted again (FIFTY above)
            continue
        post_one(kd, nado, ethamt)
        time.sleep(2)
    t0 = time.time()
    while time.time() - t0 < 600:
        sts = {r["oid"]: order(r["oid"])["st"] for r in mine()}
        if all(int(v or 0) == 1 for v in sts.values()):
            log("all open on the book:", sts); return 0
        time.sleep(10)
    log("NOT all open after 10 min:", sts); return 1


def mine():
    out = []
    for p in glob.glob(os.path.join(PRIV, "otc_position_*.json")):
        try:
            r = json.load(open(p))
        except Exception:
            continue
        if r.get("mm") == "otc_mm.py" and not r.get("done"):
            out.append(r)
    return out


def htlc(hid):
    return (get(L1 + f"/get_htlc?id={hid}") or {}).get("htlc") or {}


def eth_receipt(txid):
    """1 = mined and succeeded, 0 = mined and reverted, None = not mined (or unknown to the RPC)."""
    res = eth_rpc("eth_getTransactionReceipt", [txid])
    return None if not res else int(res["status"], 16)


def eth_busy(o):
    """ONE ETH tx of ours in flight at a time (see step's claim): any OTHER position's claim, fund or refund unmined."""
    return any(r["oid"] != o and any(r.get(t) and not r.get(ok) for t, ok in (("claim_tx", "claim_ok"), ("fund_tx", "fund_ok"),
                                                                             ("refund_tx", "refund_ok"))) for r in mine())


def eth_key():
    return json.load(open(os.path.join(PRIV, "eth_deployer.json")))[0]["private_key"].replace("0x", "")


def once(rec, key, msg):
    """Log a condition once per record, not every 20 s."""
    if not rec.get(key):
        rec[key] = True; save(rec); log(msg)


def due(rec, key, every=300):
    """True at most once per `every` seconds per record: a sent tx gets that long to land before it is sent again."""
    if time.time() - rec.get(key, 0) < every:
        return False
    rec[key] = time.time(); save(rec)
    return True


def parts(kd, now=None):
    """AN ASK TAKEN IN PARTS (#236): a part is a child order with its own id, taken FILLED with no hashlock, and nothing
    can be locked against it until its maker gives it a secret of its own (arm). Each part of one of our asks that pays
    at least the ask's own price gets a record — its fresh secret on disk BEFORE anything is sent, as post_one does —
    and step() then arms it and runs it like any order. A part under the price is never armed: once its taker's window
    has passed it is released, and its NADO goes back to the ask. Returns the new records."""
    now = int(time.time()) if now is None else now
    s = contract()
    m = lambda k: dict(s[k]) if isinstance(s.get(k), list) else (s.get(k) or {})
    ours = {str(r["oid"]): r for r in mine() if not r.get("part_of")}
    have = {os.path.basename(p)[13:-5] for p in glob.glob(os.path.join(PRIV, "otc_position_*.json"))}
    cur = int(root()["cursor"]); out = []
    for k, p in m("parent").items():
        par = ours.get(str(p))
        if not par or int(m("st").get(k) or 0) != 2 or int(m("hvm").get(k) or 0) or k in have:
            continue
        namt, wamt = int(m("namt").get(k) or 0), m("wamt").get(k) or "0"
        bid = par.get("kind") == "bid"
        try:
            # exact, in the maker's favour: an ASK part pays at least the ask's ETH per NADO (wamt/namt >= foreign/nado);
            # a BID part asks at most the bid's, and is big enough to be worth the ETH gas of funding it
            fair = (_D(wamt) * _D(par["nado"]) * RAW <= _D(par["foreign"]) * namt and namt >= BID_PART_MIN_NADO * RAW) if bid \
                else _D(wamt) * _D(par["nado"]) * RAW >= _D(par["foreign"]) * namt
        except Exception:
            fair = False
        if not fair:
            if cur >= int(m("fillh").get(k) or cur) + O.FILL_WINDOW + 1 and due(par, f"release_{k}"):
                blob(kd, {"op": "call", "contract": OTC, "method": "release", "args": [int(k)]}, "release")
                log(f"#{p} part #{k} ({namt / RAW} NADO for {wamt} ETH) is under the price — released back to the ask")
            else:
                once(par, f"unfair_{k}", f"#{p} part #{k} ({namt / RAW} NADO for {wamt} ETH) is under the price — not armed")
            continue
        sec = os.urandom(32).hex()
        rec = {"oid": int(k), "part_of": int(p), "kind": "bid" if bid else "ask", "hashlock": hashlib.sha256(bytes.fromhex(sec)).hexdigest(),
               "secret": sec, "net": par.get("net", "eth"), "nado": format(_D(namt) / RAW, "f"), "foreign": wamt,
               "addr": par["addr"], "expn": int(m("expn").get(k) or par["expn"]), "expf": int(m("expf").get(k) or par["expf"]),
               "maker": par["maker"], "posted": now, "posted_cur": cur, "mm": "otc_mm.py"}
        save(rec, new=True)                                   # the secret is on disk BEFORE the part is armed
        log(f"#{p} part #{k} taken: {rec['nado']} NADO for {wamt} ETH")
        out.append(rec)
    return out


def claim_eth(rec, o, refundee, now):
    """Take the buyer's ETH if it is locked on our terms. False: there is nothing there for us (any more)."""
    from decimal import Decimal
    wei = str(int(Decimal(rec["foreign"]) * 10 ** 18))      # exact: a float of "0.00496" is not 0.00496
    terms = ["--rpc", ETH_RPC, "--htlc", HTLC, "--hash", rec["hashlock"], "--claimant", PAYOUT,
             "--refundee", refundee, "--deadline", str(rec["expf"]), "--value", wei]
    try:
        sh = eth("show", *terms)
    except Exception as e:
        log(f"#{o} eth show: {e}"); return True             # unknown: nothing is decided on it
    if not sh.get("matchesTerms"):
        # INVARIANT: once our secret is out anyone may send the claim, and it always pays PAYOUT; the buyer's own refund
        # opens only at the deadline. ETH that left the lock before then was paid to us: never treat it as unpaid.
        if rec.get("claim_at") and now < rec["expf"] and int(sh.get("held") or 0) == 0:
            if now > rec["claim_at"] + 600:                   # not on one early look: an RPC backend can lag
                rec["claim_ok"] = True; save(rec); log(f"#{o} the ETH left the lock before its deadline: it was claimed to {PAYOUT}")
            return True
        return False
    if now > rec["expf"] - 1800:
        once(rec, "flag_close", f"#{o} ETH lock found but too close to its deadline to claim safely"); return False
    # INVARIANT: the claim publishes our secret, and the secret takes our NADO. Never send the first one on ETH that Ethereum
    # could still drop: only once the lock is settled. A repeat (claim_at) has nothing left to hide.
    if not rec.get("claim_at") and not sh.get("settled"):
        once(rec, "flag_settling", f"#{o} the buyer's ETH is locked; claimed once Ethereum has settled it"); return True
    # ONE ETH tx of ours in flight at a time: the public RPC is load-balanced, and a backend that has not seen our last
    # tx hands out the same "pending" nonce, so the second tx REPLACES the first (measured 2026-11-04: two refunds sent
    # 30 s apart shared nonce 12 and only the second mined). A claim waits for the other order's claim to mine.
    if eth_busy(o):                                           # a claim, fund or refund of another order unmined
        return True
    c = eth("claim", "--key", eth_key(), *terms, "--secret", rec["secret"])
    rec["claim_tx"] = c.get("txid") or str(c); rec["claim_at"] = now; save(rec)
    log(f"#{o} CLAIMED {rec['foreign']} ETH -> {PAYOUT} ({rec['claim_tx']})")
    return True


def step(kd, rec, now=None):
    """One pass over one of our orders. EVERY PATH ENDS WITH THE MONEY WHERE IT BELONGS (e2e 2026-11-04):
      open, then expired          -> expire the order (it leaves the book) -> done
      filled                      -> lock the order's own namt to the taker, bind it
      taker's ETH matches         -> claim it, verify the receipt (a reverted or vanished claim is retried while
                                     there is time), then settle the order ourselves (we hold the secret)
      expired with our lock open  -> expire the order, refund our NADO lock (the buyer never paid)
      paid, taker never claimed   -> NOT refunded: the NADO is theirs; flagged for the operator
    """
    if rec.get("kind") == "bid":
        return step_bid(kd, rec, now)
    now = int(time.time()) if now is None else now
    o = rec["oid"]; od = order(o); st = int(od["st"] or 0); cur = int(root()["cursor"])
    lock = htlc(rec["l1_lock"]) if rec.get("l1_lock") else {}
    paid = rec.get("claim_ok")
    # INVARIANT: the claim's receipt is read before anything is decided, whatever the order's state. A claim shows the
    # secret to everyone, so its order can be closed by somebody else first: read only on a filled order, a claim that had
    # paid us was then followed by a refund of the NADO it paid for, and a reverted one was never sent again (audit 2026-12-30).
    if rec.get("claim_tx") and not paid:                      # a claim is out: did it succeed?
        r = eth_receipt(rec["claim_tx"])
        if r == 1:
            rec["claim_ok"] = paid = True; save(rec); log(f"#{o} ETH claim confirmed ({rec['claim_tx'][:12]}…)")
        elif r == 0 or (r is None and now - rec.get("claim_at", now) > 900):
            log(f"#{o} ETH claim {'reverted' if r == 0 else 'not mined after 15 min'} — retrying")
            rec.pop("claim_tx"); save(rec)
        else:
            return
    if st in (3, 4, 5) and rec.get("claim_at") and not paid and now <= rec["expf"] - 1800 \
            and claim_eth(rec, o, rec.get("refundee") or (od["tadr"] or "").split("|")[-1], now):
        return                                                # the ETH is still there for us: taken before anything is closed
    if st in (3, 4, 5):                                       # the order is closed; our L1 lock must be too
        if lock.get("status") == "open":
            if paid:
                if cur >= int(lock["expiry"]):
                    once(rec, "flag_unclaimed", f"#{o} PAID but the taker never claimed the NADO by its expiry — "
                         f"lock {rec['l1_lock'][:12]}… left for the operator (refunding would take what they paid for)")
                    rec["done"] = "paid_taker_unclaimed"; save(rec)
                return                                        # the taker can still claim it before expiry
            if cur >= int(lock["expiry"]) and due(rec, "refund_sent"):
                l1(kd, "htlc_refund", 0, {"htlc_id": rec["l1_lock"]}, "htlc_refund", fee=0)
                log(f"#{o} refund of the NADO lock sent ({rec['l1_lock'][:12]}…)")
            return
        rec["done"] = {3: "settled", 4: "expired", 5: "cancelled"}[st]
        if lock.get("status"):
            rec["lock_end"] = lock["status"]
        save(rec); log(f"#{o} {rec['done']}" + (f", our lock {lock['status']}" if lock else ""))
        return
    if st not in (1, 2):
        # NEVER POSTED: the record is written before its order is sent, so a refused or dropped post leaves a record with
        # no order — it held its ladder rung (refill) for good. Not on the book NOT_POSTED_BLOCKS after posting: done.
        if st == 0 and not rec.get("l1_lock") and cur > int(rec.get("posted_cur", cur)) + NOT_POSTED_BLOCKS:
            rec["done"] = "not_posted"; save(rec); log(f"#{o} never reached the book — rung freed")
        return
    if cur >= int(od["expn"] or rec["expn"]):                 # past the order's window: close it (anyone may)
        if due(rec, "expire_sent"):
            blob(kd, {"op": "call", "contract": OTC, "method": "expire", "args": [o]}, "expire")
            log(f"#{o} expired — expire sent")
        return
    if st == 1:
        # a RETIRED rung's open order comes off the book (FIFTY above); its NADO funds the cheap rungs. A taken one runs
        # its course below like any other — retiring never strands a buyer.
        if rec.get("rung") in RETIRED_RUNGS and not rec.get("part_of"):
            if due(rec, "retire_sent"):
                blob(kd, {"op": "call", "contract": OTC, "method": "cancel", "args": [o]}, "cancel")
                log(f"#{o} rung {rec['rung']} is retired — cancel sent")
            return
        # an open ask the buyer's page would refuse is a dead rung: cancel it (an untaken order's escrow returns to us)
        # and the refill posts a fresh one under ask_window. Parts are left to run their course.
        if not rec.get("part_of") and not taker_fills(od["expn"] or rec["expn"], od["expf"] or rec["expf"], cur, now) \
                and due(rec, "retire_sent"):
            blob(kd, {"op": "call", "contract": OTC, "method": "cancel", "args": [o]}, "cancel")
            log(f"#{o} no longer fillable by a buyer's clock — cancel sent, the rung is re-posted")
        return
    if rec.get("part_of") and not int(od.get("hvm") or 0):    # a part: its own secret goes on chain before any lock
        if due(rec, "arm_sent"):
            blob(kd, {"op": "call", "contract": OTC, "method": "arm", "args": [o, rec["hashlock"], *O.vm_hashlock_parts(rec["secret"])]}, "arm")
            log(f"#{o} (a part of #{rec['part_of']}) arm sent")
        return
    taker = od["taker"]; refundee = (od["tadr"] or "").split("|")[-1]
    if not rec.get("l1_lock"):
        if cur + O.HTLC_MIN_TIMELOCK + 30 > rec["expn"]:
            once(rec, "flag_late", f"#{o} filled too late to lock safely; it will expire")
            return
        # the lock is the order's OWN amount (namt, raw) — int(rec["nado"]) crashed on a fractional order (e2e 2026-11-04)
        # INVARIANT: the lock's id is on disk BEFORE the lock is sent. Written after it, a lost reply or a restart in
        # between made the next pass lock the same order's NADO a second time (audit 2026-12-30).
        def remember(tx):
            rec.update(l1_lock=tx["txid"], lock_until=int(tx["max_block"]), taker=taker, refundee=refundee); save(rec)
        lk = l1(kd, "htlc_lock", int(od["namt"]), {"claimant": taker, "hashlock": rec["hashlock"], "expiry": rec["expn"]}, "htlc_lock",
                before=remember)
        log(f"#{o} filled by {taker[:12]}… — locked {int(od['namt']) / RAW} NADO ({lk['txid'][:12]}…)")
        return
    if not od["hid"]:
        if not lock.get("status") and rec.get("lock_until") and tip() > rec["lock_until"] + LOCK_SETTLED_BLOCKS:
            # it never landed and no longer can (its last block is buried): only now may another lock be sent
            for k in ("l1_lock", "lock_until"):
                rec.pop(k)
            save(rec); log(f"#{o} the NADO lock never landed — locking again")
            return
        if lock.get("status") and due(rec, "bind_sent"):
            blob(kd, {"op": "call", "contract": OTC, "method": "bind", "args": [o, rec["l1_lock"]]}, "bind")
            log(f"#{o} bind sent")
        return
    if paid:                                                  # we hold the secret: close the order ourselves
        if due(rec, "settle_sent"):
            # INVARIANT: settle takes the secret's five limbs (O.preimage_limbs), post and arm the hashlock's eight parts
            blob(kd, {"op": "call", "contract": OTC, "method": "settle", "args": [o, *O.preimage_limbs(rec["secret"])]}, "settle")
            log(f"#{o} settle sent")
        return
    claim_eth(rec, o, refundee, now)


ETH_ADDR = __import__("re").compile(r"0x[0-9a-fA-F]{40}")


def step_bid(kd, rec, now=None):
    """One pass over one of our BIDS (buying NADO with PAYOUT's ETH) — the mirror of step(). We hold the secret and FUND
    the ETH leg first; the seller then locks their NADO to us and binds it; we claim it (revealing the secret on L1) and
    settle; the seller claims the ETH with that secret. EVERY PATH ENDS WITH THE MONEY WHERE IT BELONGS:
      open, rules broken on either clock -> cancel (a bid holds nothing while open)
      filled, fundable                   -> fund the ETH lock to the taker's address (one ETH tx in flight at a time)
      filled, not fundable, unfunded     -> release after the taker's window (their bond is the lockout's price)
      funded, never bound                -> NEVER released (a refill's claim would reveal the secret under the first
                                            taker's live ETH lock — they would take the ETH and the new taker the NADO):
                                            it expires, and the ETH is refunded after its deadline
      bound                              -> claim the NADO only once the lock is verified (open, ours, this hashlock,
                                            the full amount, time to land) AND our ETH lock is still there; then settle
      closed, NADO claimed               -> done; the ETH is the seller's — NEVER refunded
      closed, NADO not claimed, funded   -> refund the ETH after its deadline, then done
    """
    now = int(time.time()) if now is None else now
    o = rec["oid"]; od = order(o); st = int(od["st"] or 0); r = root(); cur = int(r["cursor"]); chain_now = r.get("block_ts")
    if od.get("hid") and rec.get("t_lock") != od["hid"]:
        rec["t_lock"] = od["hid"]; save(rec)
    tl = htlc(rec["t_lock"]) if rec.get("t_lock") else {}
    if tl.get("status") == "claimed" and str(tl.get("claimant")) == kd["address"] and not rec.get("nado_ok"):
        rec["nado_ok"] = True; save(rec); log(f"#{o} NADO claimed ({rec['nado']} NADO bought for {rec['foreign']} ETH)")
    taker_eth = rec.get("taker_eth") or (od.get("tadr") or "").split("|")[-1]
    terms = ["--rpc", ETH_RPC, "--htlc", HTLC, "--hash", rec["hashlock"], "--claimant", taker_eth,
             "--refundee", PAYOUT, "--deadline", str(rec["expf"]), "--value", str(_wei(rec["foreign"]))]
    funded = rec.get("fund_tx") or rec.get("funding")         # an ETH lock MAY exist: never release, never reveal blindly

    def receipt(tx_key, ok_key, at_key):
        """A sent ETH tx: True once mined ok; None while pending; a reverted or vanished one is dropped for a retry."""
        if rec.get(ok_key):
            return True
        rc = eth_receipt(rec[tx_key])
        if rc == 1:
            rec[ok_key] = True; save(rec); log(f"#{o} ETH {tx_key[:-3]} confirmed ({rec[tx_key][:12]}…)"); return True
        if rc == 0 or (rc is None and now - rec.get(at_key, now) > 900):
            log(f"#{o} ETH {tx_key[:-3]} {'reverted' if rc == 0 else 'not mined after 15 min'} — will retry")
            rec.pop(tx_key); save(rec)
        return None

    if st in (3, 4, 5):                                       # the order is closed
        name = {3: "settled", 4: "expired", 5: "cancelled"}[st]
        if not funded or rec.get("nado_ok"):
            # nothing of ours locked, or the NADO is ours and the ETH the seller's — never refunded (it is paid for)
            rec["done"] = name; save(rec); log(f"#{o} {name}" + (" — NADO bought" if rec.get("nado_ok") else "")); return
        if now < int(rec["expf"]):                            # our ETH lock refunds only after its deadline
            once(rec, "flag_refund_wait", f"#{o} {name} with our ETH locked and no NADO — refunded after the deadline"); return
        if rec.get("refund_tx") and receipt("refund_tx", "refund_ok", "refund_at") is None:
            return
        try:
            sh = eth("show", *terms)
        except Exception as e:
            log(f"#{o} eth show: {e}"); return
        if int(sh.get("held") or 0) == 0:                     # refunded (or never funded, or the seller claimed in time)
            rec["done"] = name; rec["eth_end"] = "refunded" if rec.get("refund_ok") else "closed"; save(rec)
            log(f"#{o} {name} — our ETH lock is closed"); return
        if rec.get("refund_ok") or eth_busy(o):
            return
        c = eth("refund", "--key", eth_key(), *terms)
        rec["refund_tx"] = c.get("txid") or str(c); rec["refund_at"] = now; rec.pop("refund_ok", None); save(rec)
        log(f"#{o} ETH refund sent ({rec['refund_tx']})")
        return
    if st not in (1, 2):                                      # never posted: as step()
        if st == 0 and not funded and cur > int(rec.get("posted_cur", cur)) + NOT_POSTED_BLOCKS:
            rec["done"] = "not_posted"; save(rec); log(f"#{o} never reached the book — bid rung freed")
        return
    if cur >= int(od["expn"] or rec["expn"]):                 # past the order's window: close it (anyone may)
        if due(rec, "expire_sent"):
            blob(kd, {"op": "call", "contract": OTC, "method": "expire", "args": [o]}, "expire")
            log(f"#{o} expired — expire sent")
        return
    expn, expf = int(od["expn"] or rec["expn"]), int(od["expf"] or rec["expf"])
    if st == 1:
        # an open bid a seller (or the contract) would refuse is a dead rung: cancel it; refill_bids posts a fresh one
        if not rec.get("part_of") and not bid_fillable(expn, expf, cur, chain_now, now) and due(rec, "retire_sent"):
            blob(kd, {"op": "call", "contract": OTC, "method": "cancel", "args": [o]}, "cancel")
            log(f"#{o} bid no longer fillable — cancel sent, the rung is re-posted")
        return
    if rec.get("part_of") and not int(od.get("hvm") or 0):    # a part: its own secret goes on chain before any lock
        if due(rec, "arm_sent"):
            blob(kd, {"op": "call", "contract": OTC, "method": "arm", "args": [o, rec["hashlock"], *O.vm_hashlock_parts(rec["secret"])]}, "arm")
            log(f"#{o} (a part of #{rec['part_of']}) arm sent")
        return
    if rec.get("fund_tx") and receipt("fund_tx", "fund_ok", "fund_at") is None:
        return
    if not rec.get("fund_ok"):
        # FUND only while the seller can still lock safely by their page's rule (with 10 min to spare), there are blocks
        # left for their lock and our claim, and the ETH deadline is hours away
        fundable = bool(ETH_ADDR.fullmatch(taker_eth)) and expf > now + (expn - cur) * 8 + 7200 + 600 \
            and cur + 60 < expn and now < expf - 4 * 3600
        if not fundable:
            if not funded:
                fillh = int(od.get("fillh") or rec.setdefault("seen_filled", cur))
                if cur > fillh + O.FILL_WINDOW and due(rec, "release_sent"):
                    blob(kd, {"op": "call", "contract": OTC, "method": "release", "args": [o]}, "release")
                    log(f"#{o} filled but not fundable (taker ETH address {taker_eth[:14]!r}) — released after the taker's window")
                else:
                    once(rec, "flag_unfundable", f"#{o} filled but not fundable — released once the taker's window passes")
            return
        if eth_busy(o):
            return
        try:
            sh = eth("show", *terms)                          # a lock already there (a fund that mined after a crash)
        except Exception as e:
            log(f"#{o} eth show: {e}"); return
        if sh.get("matchesTerms"):
            rec.update(taker_eth=taker_eth, fund_ok=True, fund_tx=rec.get("fund_tx") or "found"); save(rec)
            log(f"#{o} our ETH lock is on chain"); return
        if eth_balance(PAYOUT) < _wei(rec["foreign"]) + _wei(GAS_RESERVE_ETH) // 4:
            once(rec, "flag_no_eth", f"#{o} filled, but PAYOUT cannot fund {rec['foreign']} ETH — waiting for ETH"); return
        rec["funding"] = now; rec["taker_eth"] = taker_eth; save(rec)   # BEFORE the tx: from here it is never released
        c = eth("fund", "--rpc", ETH_RPC, "--key", eth_key(), "--htlc", HTLC, "--claimant", taker_eth,
                "--hash", rec["hashlock"], "--deadline", str(expf), "--value", str(_wei(rec["foreign"])))
        rec["fund_tx"] = c.get("txid") or str(c); rec["fund_at"] = now; save(rec)
        log(f"#{o} filled by {str(od.get('taker'))[:12]}… — FUNDED {rec['foreign']} ETH to {taker_eth} ({rec['fund_tx']})")
        return
    if not od.get("hid"):
        once(rec, "flag_wait_bind", f"#{o} ETH funded — waiting for the seller's NADO lock"); return
    if rec.get("nado_ok"):                                    # the NADO is ours: close the order with the secret
        if due(rec, "settle_sent"):
            # INVARIANT: settle takes the secret's five limbs (O.preimage_limbs), post and arm the hashlock's eight parts
            blob(kd, {"op": "call", "contract": OTC, "method": "settle", "args": [o, *O.preimage_limbs(rec["secret"])]}, "settle")
            log(f"#{o} settle sent")
        return
    bad = [why for why, ok in (
        ("not open", tl.get("status") == "open"),
        ("not claimable by us", str(tl.get("claimant")) == kd["address"]),
        ("another hashlock", str(tl.get("hashlock") or "").lower() == rec["hashlock"]),
        ("short", int(tl.get("amount") or 0) >= int(od["namt"] or 0) > 0),
        ("expires too soon to claim", cur + 60 < int(tl.get("expiry") or 0)),   # the claim is valid only if max_block (tip + 40) < expiry
        ("too close to the ETH deadline for the seller to claim", now < expf - 7200 - 1800)) if not ok]
    if bad:
        once(rec, "flag_bad_lock", f"#{o} the bound NADO lock is {', '.join(bad)} — NOT claimed (the secret stays ours)"); return
    try:
        if not eth("show", *terms).get("matchesTerms"):       # we only take the NADO while our ETH is there for them
            once(rec, "flag_eth_gone", f"#{o} our ETH lock is not on chain — NADO NOT claimed"); return
    except Exception as e:
        log(f"#{o} eth show: {e}"); return
    if due(rec, "nado_claim_sent", 120):                      # re-sent until the lock reads claimed (an L1 tx can drop)
        tx = l1(kd, "htlc_claim", 0, {"htlc_id": rec["t_lock"], "preimage": rec["secret"]}, "htlc_claim", fee=0)
        rec["nado_claim_tx"] = tx["txid"]; save(rec)
        log(f"#{o} claiming {int(tl['amount']) / RAW} NADO from lock {rec['t_lock'][:12]}…")


def watch(kd):
    """Never exits: a service with no live order waits for the next one (an exit would be a restart loop). Every
    REFILL_S it tops each ladder up by one rung (refill: the asks, refill_bids: the bids)."""
    log("watching", [r["oid"] for r in mine()])
    last = 0.0
    while True:
        try:
            parts(kd)
        except Exception as e:
            log(f"parts error: {e}")
        for rec in mine():
            try:
                step(kd, rec)
            except Exception as e:
                log(f"#{rec['oid']} error: {e}")
        if time.time() - last >= REFILL_S:
            last = time.time()
            try:
                refill(kd)
            except Exception as e:
                log(f"refill error: {e}")
            try:
                refill_bids(kd)
            except Exception as e:
                log(f"bid refill error: {e}")
        time.sleep(20)


if __name__ == "__main__":
    # THE COMMANDS ARE NAMED, NOT "ANYTHING ELSE IS THE DAEMON" (2026-11-26, the actor manifest's check — actors/otc-market-maker):
    # any argv[1] but post/cancel started the money-handling daemon, so a typo did too; now it is refused before a key loads
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd not in ("post", "watch", "cancel"):
        sys.exit("usage: otc_mm.py post | watch | cancel")
    kd = load_keys(file=os.path.join(PRIV, "keys.dat"))
    sys.exit(post(kd) if cmd == "post" else (0 if cancel(kd) >= 0 else 1) if cmd == "cancel" else watch(kd))

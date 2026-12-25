"""Shared DEX price history (doc/dex-bridge.md), sampled INSIDE the node — served as static/market/prices.json.

The chart used to be per-browser (each visitor's localStorage), so a first-time visitor saw an empty chart. A sampler
now records the AMM's prices and the cross-chain book's mid, and every visitor reads the same history.

WHY THIS LIVES IN THE NODE (2026-09-26): it used to be scripts/dex_price_sampler.py, started by hand with `&`. The
reboot of 2026-09-24 17:34 killed it two minutes after its last write, nothing restarted it, and the chart froze for two
days — while it also still pasted betanet-7 contract ids, so it could not have sampled betanet-8 anyway. The node's
own loop (nado.py _dex_prices_loop) now runs it wherever the node runs. INVARIANTS kept here:
  * the contract ids are READ from static/dex.js (`const CID`, `const OTC_CID`), the constants the DEX page itself
    uses and the redeploy rewires — never pasted, so the chart and the page cannot point at different contracts;
  * the file carries the chain id it was sampled on; a reroll (a different CHAIN_ID) starts a fresh history instead of
    drawing the old chain's prices under the new one;
  * pull-only and failure-isolated: an unreachable exec node (fleet nodes run none) writes nothing and retries.

THE LONG HISTORY (#185, operator 2026-11-11: "can you add at least some market history? last 24 hours is kinda weak").
The samples are capped at KEEP a market — a day, for a market whose price moves at every sample — so the chart's 1W
and ALL ranges drew one day. Beside them the sampler now keeps HOURLY CANDLES [hour, open, high, low, close, NADO
volume] for the life of the chain, in static/market/history.json. INVARIANTS:
  * the history is its OWN file, written when an hour closes: prices.json is fetched by every open DEX page at every
    refresh and must not grow with the chain's age;
  * a candle is made of the samples (and the volume of the trades fold() booked) — the history adds no price the
    samples never held, and an hour with no quote has no candle (nothing is back-filled, as the page says);
  * a market the history has not met is first seeded from the samples already on disk, so the history reaches as far
    back as anything this node still holds;
  * it carries the chain id and restarts on a reroll, exactly like the samples.
"""
from ops import faults
import json
import os
import re
import statistics
import time
import urllib.request

from ops.files import write_json

_HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(_HERE, "static", "market", "prices.json")
DEX_JS = os.path.join(_HERE, "static", "dex.js")
EX = os.environ.get("NADO_EXEC_URL", "http://127.0.0.1:9273").rstrip("/")
EVERY = 30                      # seconds between samples
KEEP = 2880                     # ~24h at 30s
HIST = os.path.join(_HERE, "static", "market", "history.json")
HOUR = 3600                     # a history candle
HIST_KEEP = 10 * 366 * 24       # ten years of hours a market: a bound, so the file cannot grow without one


def contract_ids():
    """(amm_cid, otc_cid) as the DEX page uses them — or (None, None) if dex.js carries none."""
    try:
        src = open(DEX_JS, encoding="utf-8").read()
    except OSError:
        return None, None
    amm = re.search(r'^const CID = "([0-9a-z]+)";', src, re.M)
    otc = re.search(r'^const OTC_CID = "([0-9a-z]+)";', src, re.M)
    return (amm.group(1) if amm else None), (otc.group(1) if otc else None)


def _exec(path):
    with urllib.request.urlopen(f"{EX}/exec/{path}", timeout=10) as r:  # nosec B310 # literal http:// to a peer/loopback host; redirects guarded process-wide (ops/outbound_guard.py)
        return json.loads(r.read().decode())


def _sto(cid):
    return _exec(f"contract?ns=default&cid={cid}&provisional=1").get("storage") or {}


def exec_cursor():
    """The last L1 block this machine's exec node has applied."""
    return int(_exec("root")["cursor"])


def sample(amm, otc):
    """({seriesKey: price}, {pool: NADO reserve}, {settled oid: (key, NADO)}). AMM pools key on the pool id; a
    cross-chain market keys on 'x:<network>' and prices as NADO per 1 foreign coin, the mid of the live book (best
    bid/ask). A market with only one side quoted uses that side — an honest one-sided price beats no price."""
    out, res, fills = {}, {}, {}
    sto = _sto(amm)
    rn, rt = sto.get("rn") or {}, sto.get("rt") or {}
    for pid, n in rn.items():
        n, t = int(n or 0), int(rt.get(pid) or 0)
        if n > 0 and t > 0:
            out[pid] = t / n
            res[pid] = n / 100                        # the NADO reserve, in NADO (a pool unit is 0.01 NADO)
    if otc:
        try:
            o = _sto(otc)
            mk, kind, st, wch = o.get("mk") or {}, o.get("kind") or {}, o.get("st") or {}, o.get("wch") or {}
            namt, wamt = o.get("namt") or {}, o.get("wamt") or {}
            books = {}
            for oid in mk:
                net = wch.get(oid)
                if not isinstance(net, str):
                    continue
                try:
                    n = int(namt.get(oid) or 0) / 1e10    # NADO
                    f = float(wamt.get(oid) or 0)         # foreign coin
                except (TypeError, ValueError):
                    continue
                if n <= 0 or f <= 0:
                    continue
                if int(st.get(oid) or 0) == 3:            # SETTLED = a completed swap; the volume series counts these
                    fills[oid] = ("x:" + net, n)
                if int(st.get(oid) or 0) != 1:            # the book itself is OPEN orders only
                    continue
                b = books.setdefault(net, {"bid": [], "ask": []})
                # ASK_NADO (1) = maker pays NADO for the coin -> a BID for the coin; BID_NADO (2) = the ask.
                b["bid" if int(kind.get(oid) or 0) == 1 else "ask"].append(n / f)
            for net, b in books.items():
                bb = max(b["bid"]) if b["bid"] else None
                ba = min(b["ask"]) if b["ask"] else None
                mid = (bb + ba) / 2 if (bb and ba) else (bb or ba)
                if mid:
                    out["x:" + net] = mid
        except Exception:
            pass                                      # the book is optional — never lose the AMM samples
    return out, res, fills


def load(chain_id):
    """The history on disk — or a fresh one when it was sampled on another chain (a reroll) or cannot be read."""
    try:
        with open(OUT) as f:
            doc = json.load(f)
        if doc.get("chain_id") == chain_id and isinstance(doc.get("pools"), dict):
            return doc
    except Exception:
        faults.note(expected=(FileNotFoundError,))
        pass
    return {"chain_id": chain_id, "pools": {}}


def fold(doc, prices, res, fills, now):
    """Fold one sample into the history (pure: no I/O, so it is testable).
    VOLUME ("trades"): per market, [ts, NADO turned over]. An AMM pool's NADO reserve moves by exactly the NADO side of
    each swap, and a liquidity add/remove leaves the price unchanged — so a reserve move WITH a price move is trading.
    Sampled every EVERY seconds, so swaps that net out inside one interval are under-counted: an estimate, and the
    page says so. A cross-chain market counts each order the moment it reaches SETTLED, by its NADO amount."""
    trades, last = doc.setdefault("trades", {}), doc.setdefault("last", {})
    for pid, price in prices.items():
        arr = doc["pools"].setdefault(pid, [])
        moved = bool(arr) and abs(arr[-1][1] - price) > 1e-12
        # INVARIANT (#185): whether to STORE a sample is decided between ROUNDED prices — the stored one is rounded to
        # 10 places. Compared with the unrounded sample (`moved`, which the volume estimate below still reads), a price
        # like 11723.62024466781… differed at every sample, so a market that had not moved once filled its KEEP in a
        # day instead of ten (measured 2026-11-11: 2,879 of ETH's 2,880 samples were equal to the one before them).
        p = round(price, 10)
        if not arr or arr[-1][1] != p or now - arr[-1][0] >= 300:
            arr.append([now, p])
            del arr[:-KEEP]
        if pid in res:
            prev = last.get(pid)
            if moved and prev is not None and abs(res[pid] - prev) > 1e-9:
                trades.setdefault(pid, []).append([now, round(abs(res[pid] - prev), 4)])
            last[pid] = res[pid]
    first = "settled" not in doc                      # first run: everything already settled predates this series —
    seen = doc.setdefault("settled", [])              # remember it, do not book it as today's volume
    for oid, (key, n) in fills.items():
        if first:
            seen.append(oid)
            continue
        if oid in seen:
            continue
        seen.append(oid)
        trades.setdefault(key, []).append([now, round(n, 4)])
    del seen[:-5000]
    for k in list(trades):                            # a week of trade events is plenty for a 24h figure
        trades[k] = [t for t in trades[k] if t[0] >= now - 7 * 86400][-KEEP:]
    doc["ts"] = now
    return doc


def _candles(samples, trades, lo, hi):
    """Hourly candles [hour, open, high, low, close, volume] of the samples with lo <= ts < hi; a trade adds its NADO
    to the candle of its hour (an hour with trades but no sample has no price to draw, and no candle)."""
    out = {}
    for ts, p in samples:
        if not lo <= ts < hi:
            continue
        b = ts - ts % HOUR
        c = out.get(b)
        if c is None:
            out[b] = [b, p, p, p, p, 0]
        else:
            c[2], c[3], c[4] = max(c[2], p), min(c[3], p), p
    for ts, n in trades:
        b = ts - ts % HOUR
        if lo <= ts < hi and b in out:
            out[b][5] = round(out[b][5] + n, 4)
    return [out[b] for b in sorted(out)]


def roll(doc, prices, now):
    """Advance each market's OPEN hourly candle (doc["open"]) by this sample; return the candles that closed, as
    [(key, candle)]. Pure, and called right after fold() with the same `now`: the volume this sample booked is the
    trades fold() stamped with `now`."""
    opened, closed, hour = doc.setdefault("open", {}), [], now - now % HOUR
    booked = {}
    for key, arr in (doc.get("trades") or {}).items():
        v = sum(t[1] for t in arr if t[0] == now)
        if v:
            booked[key] = v
    for key in sorted(set(prices) | set(booked)):
        cur = opened.get(key)
        if cur and cur[0] != hour:
            closed.append((key, cur))
            cur = None
        p = prices.get(key)
        if p is None:                                 # a swap settled while nothing was quoted: at the last price known
            arr = doc["pools"].get(key) or []
            p = cur[4] if cur else (arr[-1][1] if arr else None)
            if p is None:
                continue
        p = round(p, 10)
        if cur is None:
            # the hour's first candle. At a first run the samples already hold part of this hour: it opens from them.
            seed = _candles(doc["pools"].get(key) or [], [t for t in (doc.get("trades") or {}).get(key, []) if t[0] < now], hour, now)
            cur = opened[key] = seed[0] if seed else [hour, p, p, p, p, 0]
        cur[2], cur[3], cur[4] = max(cur[2], p), min(cur[3], p), p
        if key in booked:
            cur[5] = round(cur[5] + booked[key], 4)
    for key in sorted(opened):                        # a market whose quote went away: its last hour still closes
        if opened[key][0] != hour:
            closed.append((key, opened.pop(key)))
    return closed


_hist = None                                          # the long history, read from disk once a process


def history(chain_id):
    """The long history — from memory, else from disk, else a fresh one (another chain's is not continued)."""
    global _hist
    if _hist is not None and _hist.get("chain_id") == chain_id:
        return _hist
    try:
        with open(HIST) as f:
            doc = json.load(f)
        if doc.get("chain_id") == chain_id and isinstance(doc.get("pools"), dict):
            _hist = doc
            return _hist
    except Exception:
        faults.note(expected=(FileNotFoundError,))
        pass
    _hist = {"chain_id": chain_id, "tf": HOUR, "pools": {}}
    return _hist


def extend(hist, doc, closed, now):
    """Fold the closed candles into the long history (pure); True when it changed. A market the history has not met
    is first seeded from the samples on disk — every whole hour they still hold."""
    changed, hour = False, now - now % HOUR
    for key in sorted(doc["pools"]):
        if key not in hist["pools"]:
            hist["pools"][key] = _candles(doc["pools"][key], (doc.get("trades") or {}).get(key, []), 0, hour)
            changed = True
    for key, c in closed:
        arr = hist["pools"].setdefault(key, [])
        # INVARIANT: hours only ever go forward. An hour the seed already covers (the history file was lost, or the
        # write below landed and prices.json's did not) is not appended a second time.
        if arr and arr[-1][0] >= c[0]:
            continue
        arr.append(c)
        del arr[:-HIST_KEEP]
        changed = True
    if changed:
        hist["ts"] = now
    return changed


# WHAT A NADO IS WORTH IN DOLLARS (#226, a user on Discord: "my brain looks at the DEX too and still can't figure out what
# NADO actually costs right now ... it would be cool if the DEX showed the price per NADO and the USD equivalent"). NADO
# trades against real BTC, ETH and SOL, so its dollar value is its price in one of those times that coin's dollar price.
# The coins' dollar prices come from public exchanges, fetched HERE (one request serves every visitor and no visitor's
# address reaches a third party) and published beside the samples as doc["ref"].
# INVARIANTS:
#   * display only — nothing on chain reads it (CLAUDE.md "no network reads" governs consensus; this is the page's label);
#   * each coin's figure is the MEDIAN of the sources that answered, never one source alone when two disagree;
#   * a failed refresh keeps the last good figure with its own timestamp, and the page shows its age — it never invents one;
#   * refreshed at most every REF_EVERY seconds, with a short timeout, so a slow exchange costs the sampler nothing.
REF_EVERY = 300
REF_SOURCES = (
    ("CoinGecko", "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd",
     lambda j: {"BTC": j["bitcoin"]["usd"], "ETH": j["ethereum"]["usd"], "SOL": j["solana"]["usd"]}),
    ("Coinbase", "https://api.coinbase.com/v2/exchange-rates?currency=USD",
     lambda j: {c: 1 / float(j["data"]["rates"][c]) for c in ("BTC", "ETH", "SOL")}),
    ("Kraken", "https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD,SOLUSD",
     lambda j: {"BTC": float(j["result"]["XXBTZUSD"]["c"][0]), "ETH": float(j["result"]["XETHZUSD"]["c"][0]),
                "SOL": float(j["result"]["SOLUSD"]["c"][0])}),
)


def _get_json(url, timeout=6):
    req = urllib.request.Request(url, headers={"User-Agent": "nado-node (dex price label)", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:  # nosec B310 # fixed https URLs; redirects guarded process-wide (ops/outbound_guard.py)
        return json.loads(r.read().decode())


def ref_prices(fetch=_get_json, sources=REF_SOURCES):
    """{"usd": {coin: median USD}, "src": [names that answered]} — or None when no source answered."""
    got, names = {}, []
    for name, url, pick in sources:
        try:
            vals = pick(fetch(url))
            ok = {c: float(v) for c, v in vals.items() if isinstance(v, (int, float, str)) and float(v) > 0}
        except Exception:
            continue
        if ok:
            names.append(name)
            for c, v in ok.items():
                got.setdefault(c, []).append(v)
    if not got:
        return None
    return {"usd": {c: round(statistics.median(v), 6) for c, v in sorted(got.items())}, "src": names}


def refresh_ref(doc, now, fetch=_get_json):
    """Keep doc["ref"] = {usd, src, at} current (pure but for `fetch`): refreshed every REF_EVERY s; on failure the last
    good figure stays, with its own `at`, so the page can say how old it is."""
    old = doc.get("ref") if isinstance(doc.get("ref"), dict) else None
    if old and now - int(old.get("at") or 0) < REF_EVERY:
        return doc
    tried = doc.get("_ref_try", 0)
    if not old and now - tried < 60:                  # nothing yet: retry within a minute, not at every 30 s sample
        return doc
    doc["_ref_try"] = now
    fresh = ref_prices(fetch)
    if fresh:
        fresh["at"] = now
        doc["ref"] = fresh
    return doc


def _write(path, doc):
    write_json(path, doc, separators=(",", ":"))


def sample_once(chain_id):
    """One pass: sample, fold, write atomically. Returns the number of series sampled, or None when the exec node or
    the DEX contracts are unavailable (nothing is written then)."""
    amm, otc = contract_ids()
    if not amm:
        return None
    try:
        prices, res, fills = sample(amm, otc)
    except Exception as e:
        # A refused connection is a machine that runs no exec node (two of the fleet's six), or one restarting: normal,
        # every pass. INVARIANT: only that one is quiet; an exec node that answers badly or never is a recorded fault.
        if not isinstance(getattr(e, "reason", e), ConnectionRefusedError):
            faults.note()
        return None
    now = int(time.time())
    doc = fold(load(chain_id), prices, res, fills, now)
    try:
        refresh_ref(doc, now)
    except Exception:
        faults.note()
        pass                                          # a label: never lose the samples for it
    closed = roll(doc, prices, now)
    hist = history(chain_id)
    # the history FIRST: if this process dies between the two writes, the hour that closed is in the history and still
    # open in prices.json — it closes again at the next sample and extend() refuses the repeat. The other order loses it.
    if extend(hist, doc, closed, now) or not os.path.exists(HIST):
        _write(HIST, hist)
    _write(OUT, doc)
    return len(prices)

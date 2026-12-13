"""The DEX price sampler publishes the coins' dollar prices beside the samples (ops/dex_prices.py "WHAT A NADO IS WORTH IN
DOLLARS", doc["ref"]) — #226, a user: "can't figure out what NADO actually costs ... show the price per NADO and the USD
equivalent". Pure, with the exchanges stubbed (no network in a test):
  1. each coin's figure is the MEDIAN of the sources that answered — one wild source cannot move it;
  2. a source that fails or answers nonsense is left out, and the names of those that answered are kept;
  3. refresh_ref refreshes at most every REF_EVERY seconds, and a failed refresh KEEPS the last good figure with its own
     time (the page shows its age), never a made-up one;
  4. nothing answered and nothing kept: no "ref" at all — the page then shows no dollar figure.
Run: python3 tests/test_the_dex_price_sampler_publishes_the_coins_dollar_prices.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-dexref-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from ops import dex_prices as D
import _harness
_r = _harness.Report(); check = _r.check

S = (("A", "a", lambda j: j), ("B", "b", lambda j: j), ("C", "c", lambda j: j))
def fetch_of(answers):
    def f(url, timeout=6):
        v = answers.get(url)
        if isinstance(v, Exception):
            raise v
        return v
    return f

r = D.ref_prices(fetch_of({"a": {"ETH": 1500, "BTC": 48000}, "b": {"ETH": 1490, "BTC": 47900}, "c": {"ETH": 9999, "BTC": 48100}}), S)
check("each coin's figure is the median of the sources — one wild source does not move it", r["usd"] == {"BTC": 48000.0, "ETH": 1500.0}, r)
r = D.ref_prices(fetch_of({"a": OSError("down"), "b": {"ETH": 1490}, "c": {"ETH": "nonsense"}}), S)
check("a failing or nonsense source is left out; the ones that answered are named", r == {"usd": {"ETH": 1490.0}, "src": ["B"]}, r)
check("nothing answered: no figure", D.ref_prices(fetch_of({"a": OSError(), "b": OSError(), "c": OSError()}), S) is None)

calls = []
def good(url, timeout=6):
    calls.append(url)
    return {"bitcoin": {"usd": 48000}, "ethereum": {"usd": 1500}, "solana": {"usd": 60}} if "coingecko" in url else (_ for _ in ()).throw(OSError("x"))
doc = D.refresh_ref({}, 1000, good)
check("a first refresh publishes {usd, src, at}", doc.get("ref", {}).get("usd", {}).get("ETH") == 1500 and doc["ref"]["at"] == 1000 and doc["ref"]["src"] == ["CoinGecko"], doc)
n = len(calls)
doc = D.refresh_ref(doc, 1000 + D.REF_EVERY - 1, good)
check("...and does not ask again before REF_EVERY", len(calls) == n)
bad = lambda url, timeout=6: (_ for _ in ()).throw(OSError("down"))
doc = D.refresh_ref(doc, 1000 + D.REF_EVERY + 5, bad)
check("a failed refresh keeps the last good figure with its own time (the page shows its age)", doc["ref"]["usd"]["ETH"] == 1500 and doc["ref"]["at"] == 1000, doc["ref"])
empty = D.refresh_ref({}, 5000, bad)
check("nothing ever answered: no ref at all", "ref" not in empty, empty)
print("ALL PASS" if not _r.fails else f"{_r.fails} FAILURES")
sys.exit(1 if _r.fails else 0)

"""Long-term stats record the network's size each day (ops/daily_stats.py _LEVELS, record_levels, daily_counts; nado.py
_long_term_levels and /daily_stats) — #227 "Long-term stats". In a throwaway HOME (CLAUDE.md rule 4):
  1. a level is the day's LAST reading (a level, not a peak), and a level missing from one pass keeps the earlier one;
  2. supply rides as an exact string (it can exceed 2^53); wallets and identities as ints;
  3. a day before levels were measured is served null for each — "not measured yet", never zero;
  4. /daily_stats serves the whole history the node keeps (400 days), not only 365;
  5. the node's loop records them on its slower cadence and reads each on its own (one failing leaves the others).
Run: python3 tests/test_long_term_stats_record_the_networks_size_each_day.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ltstats-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import sys, json, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.makedirs(os.path.join(os.environ["HOME"], "nado"), exist_ok=True)
from ops import daily_stats as D
import _harness
_r = _harness.Report(); check = _r.check

big = 2 ** 60 + 7
D.record_levels({"supply": 10, "accounts": 5, "identities": 3})
D.record_levels({"supply": big, "accounts": 6})            # identities unreadable this pass
today = D.daily_counts(1)[-1]
check("a level is the day's last reading; one missing from a pass keeps the earlier", today["supply"] == str(big) and today["accounts"] == 6 and today["identities"] == 3, today)
check("supply rides as an exact string beyond 2^53", isinstance(today["supply"], str) and int(today["supply"]) == big)
# an older observed day, before levels existed
data = json.load(open(D._stats_path()))
old = D._day(time.time() - 5 * 86400)
data["days"][old] = {"txs": 4, "blocks": 2}
json.dump(data, open(D._stats_path(), "w"))
rows = {r["date"]: r for r in D.daily_counts(10)}
check("a day measured before levels existed serves them as null, not zero",
      rows[old]["txs"] == 4 and rows[old]["supply"] is None and rows[old]["accounts"] is None and rows[old]["identities"] is None, rows[old])
check("an unobserved day serves every level as null", all(rows[d]["supply"] is None for d in rows if d not in (old, D._day())))
check("the history the node keeps is 400 days", D._RETENTION_DAYS == 400 and len(D.daily_counts(400)) == 400)
src = open(os.path.join(ROOT, "nado.py")).read()
h = src[src.index("async def daily_stats_report"):src.index("async def daily_stats_report") + 1400]
check("/daily_stats clamps to the 400 days kept, not 365", "_RETENTION_DAYS as _keep" in h and "min(_keep," in h and "min(365" not in h)
loop = src[src.index("def _daily_stats_loop"):src.index("def _daily_stats_loop") + 4000]
lt = src[src.index("def _long_term_levels"):src.index("def _daily_stats_loop")]
check("the node records them on the slower LEVELS_EVERY cadence", "daily_stats.LEVELS_EVERY" in loop and "record_levels(_long_term_levels(tip))" in loop)
check("...reading each level on its own (one try block per level: supply, wallets, identities, chain size)", lt.count("try:") == 4 and lt.count("except Exception:") == 4)
print("ALL PASS" if not _r.fails else f"{_r.fails} FAILURES")
sys.exit(1 if _r.fails else 0)

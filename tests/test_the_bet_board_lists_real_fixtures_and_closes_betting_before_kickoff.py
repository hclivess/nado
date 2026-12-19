"""The bet board is filled again, and a listed match closes to bets BEFORE its real kickoff (scripts/bet_oracle.py, static/bet.js).

MEASURED 2026-12-19: bet.nadochain.com had no open market since the gen-29 reroll (2026-10-27). Three causes, each silent:
  1. the contract's TIME is chain_clock(height), which runs as fast as blocks land — 6.16 s blocks against the 6.5 s
     cadence put it ~73 h ahead of real time — and the oracle wrote real kickoffs into lk, so every fixture looked
     already started and was skipped (the page's fixture picker filtered on the same clock and showed nothing);
  2. site.api.espn.com answers 403 to the node hosts, and a date RANGE on site.web.api.espn.com returns no events;
  3. TheSportsDB retired the free key "3".
Every fetch failed into `except: return []`, so the job logged "0 market(s) created" every 10 minutes for weeks.

Pins: a real instant maps into TIME so that TIME reaches lk no later than kickoff for the measured rate (and for a rate
up to CLOCK_MARGIN slower); deadline follows lock; ESPN is asked by month, on the web host, by both the oracle and the
page; the retired key is gone; one match on both feeds lists once; fixtures list soonest-first inside the lead cap;
the backstop voids only a market of ours that is still open after its real kickoff; the page never compares a feed
kickoff with chainNow().
Run: python3 tests/test_the_bet_board_lists_real_fixtures_and_closes_betting_before_kickoff.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-betclock-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts")); sys.path.insert(0, ROOT)
import bet_oracle as B
import calendar, re, time
import _harness
_report = _harness.Report()
check = _report.check

ORACLE = open(os.path.join(ROOT, "scripts", "bet_oracle.py")).read()
PAGE = open(os.path.join(ROOT, "static", "bet.js")).read()

# 1. the clock mapping: TIME at real instant t is chain_now + (t - wall_now) * true_rate. Betting is open while TIME < lk.
wall, chain = 1_797_700_000, 1_797_964_000            # TIME ~73 h ahead, as measured
for rate in (0.9, 1.0, 1.045, 1.2):
    for lead in (1800, 6 * 3600, 72 * 3600):
        ko = wall + lead
        lk = B.to_chain_time(ko, wall, chain, rate)
        closes_at = wall + (lk - chain) / rate         # the real instant TIME reaches lk, at the measured rate
        check(f"rate x{rate}, lead {lead}s: betting closes before kickoff, not before the margin", ko - lead * 0.03 <= closes_at <= ko,
              (closes_at - ko))
        slower = rate * B.CLOCK_MARGIN                 # blocks slow down by the whole margin after listing
        check(f"rate x{rate}, lead {lead}s: still closed by kickoff if the clock slows by the margin",
              wall + (lk - chain) / slower <= ko + 1, (wall + (lk - chain) / slower - ko))
check("a lock is in the contract's future (lock > TIME), so create_market is accepted",
      B.to_chain_time(wall + 1800, wall, chain, 1.045) > chain)
check("the oracle never writes a feed kickoff into lk directly", "lock = ko " not in ORACLE and "lock = to_chain_time(ko" in ORACLE)
check("the deadline follows the mapped lock, scaled by the rate", "deadline = lock + int(args.void_hours * 3600 * rate)" in ORACLE)
check("an unmeasurable clock rate lists nothing rather than guessing", "listing nothing rather than guess" in ORACLE)


class _Tip:
    def __init__(self, ts): self.ts = ts
    def __call__(self, url, timeout=15):
        if "get_latest_block" in url:
            return {"block_number": 5000, "block_timestamp": self.ts[1]}
        return {"block_number": 4000, "block_timestamp": self.ts[0]}


B._get = _Tip((1000, 1000 + 6150))                    # 1000 blocks in 6150 s, 6.5 s cadence -> TIME runs x1.057
r = B.chain_clock_rate("http://x")
check("the clock rate is TIME seconds per real second over the span", r is not None and abs(r - 6500 / 6150) < 1e-9, r)
B._get = _Tip((1000, 1000))
check("a span with no real time elapsed is unmeasurable (None)", B.chain_clock_rate("http://x") is None)

# 2. feeds
check("the oracle asks ESPN on the web host", 'ESPN_API = "https://site.web.api.espn.com/apis/site/v2/sports/soccer"' in ORACLE)
check("the page asks ESPN on the same host", 'const ESPN_API = "https://site.web.api.espn.com/apis/site/v2/sports/soccer"' in PAGE)
check("nothing reads the host that answers 403", "https://site.api.espn.com" not in ORACLE and "https://site.api.espn.com" not in PAGE)
check("ESPN is asked by month, never by a date range (a range returns zero events)",
      "?dates={month}" in ORACLE and '"/scoreboard?dates=" + m' in PAGE and not re.search(r"dates=.*\+ *\"-\"", PAGE))
now = calendar.timegm((2026, 12, 19, 18, 0, 0))
check("a 45-day window from 19 December covers December to February", B._espn_months(now, 45) == ["202612", "202701", "202702"], B._espn_months(now, 45))
check("TheSportsDB's retired key 3 is gone from the oracle and the page",
      'SPORTSDB_KEY", "123"' in ORACLE and "/json/3/" not in PAGE and PAGE.count("/json/123/") == 2)

# 3. one match on both feeds lists once; names differ between feeds
a, b = B._team_words("AS Roma", "Juventus"), B._team_words("Roma", "Juventus")
check("'AS Roma vs Juventus' and 'Roma vs Juventus' share a team word", bool(a & b), (a, b))
check("club prefixes (FC, AS, SC) are not team words", not (B._team_words("FC Utrecht", "x") & B._team_words("FC Twente", "y")))
check("fixtures are listed soonest-first across every feed, ESPN first on a tie",
      'cands.sort(key=lambda c: (c[0], c[1] != "espn", c[2]["ev"]))' in ORACLE and "--max-lead-hours" in ORACLE)

# 4. the backstop
me = "ndoabc"
mk = lambda **k: {**{"creator": me, "locked": False, "resolved": False, "void": False}, **k}
check("a market of ours still open after its real kickoff is voided", B.kicked_off_while_open(mk(), me, 2000, 1999))
check("not before kickoff", not B.kicked_off_while_open(mk(), me, 1998, 1999))
check("not a market someone else created (only its own resolvers may void it early)",
      not B.kicked_off_while_open(mk(creator="ndoother"), me, 2000, 1999))
check("not one already closed to bets, settled, or voided",
      not any(B.kicked_off_while_open(mk(**{k: True}), me, 2000, 1999) for k in ("locked", "resolved", "void")))
check("not when the source gives no kickoff", not B.kicked_off_while_open(mk(), me, 2000, None))
check("the resolve run applies the backstop", "kicked_off_while_open(m, keys[\"address\"], wall_now, ko)" in ORACLE)

# 5. the page
check("the page's fixture picker filters on real time, never on chainNow()",
      "const now = Math.floor(Date.now() / 1000);\n    _fixtures = (await SOURCES[src].fixtures(lg)).filter((f) => f.kickoff > now + 300);" in PAGE)
check("a picked fixture closes 2 % before its real kickoff", "(kickoff - Date.now() / 1000) * 0.98 / 60" in PAGE
      and "const mins = toLockMinutes(f.kickoff);" in PAGE)
check("no feed kickoff is compared with chainNow() anywhere on the page", not re.search(r"kickoff\s*-\s*dapp\.chainNow\(\)", PAGE))

_report.done()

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
import os, sys
import _harness
_harness.isolate("nado-test-betclock-")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts")); sys.path.insert(0, ROOT)
import bet_oracle as B
import calendar, re, time
_report = _harness.Report()
check = _report.check

ORACLE = open(os.path.join(ROOT, "scripts", "bet_oracle.py")).read()
PAGE = open(os.path.join(ROOT, "static", "bet.js")).read()

# 1. the clock mapping. Betting is open while TIME < lk. TIME's pace changes at CLOCK_SLEW_HEIGHT and again when the slew
#    ends (#267), so the leads here start before, inside, across and after both changes: the lock comes from the clock.
import protocol as P
END = P.CLOCK_SLEW_HEIGHT + P.CLOCK_SLEW_BLOCKS
wall = 1_797_700_000


def closes_after(lk, tip, pace):
    """Real seconds from `tip` until the first block whose TIME reaches lk, blocks landing every `pace` seconds."""
    lo, hi = tip, tip + 200_000
    while lo < hi:
        mid = (lo + hi) // 2
        lo, hi = (lo, mid) if P.chain_clock(mid) >= lk else (mid + 1, hi)
    return (lo - tip) * pace


late, early = [], []
for tip in (500_000, P.CLOCK_SLEW_HEIGHT - 20_000, P.CLOCK_SLEW_HEIGHT - 100, P.CLOCK_SLEW_HEIGHT + 5, END - 20_000, END - 7, END + 1000):
    for pace in (5.2, 6.05, 6.5, 8.0):
        for lead in (1800, 6 * 3600, 72 * 3600):
            after = closes_after(B.to_chain_time(wall + lead, wall, tip, pace), tip, pace)
            if after > lead or closes_after(B.to_chain_time(wall + lead, wall, tip, pace), tip, pace / B.CLOCK_MARGIN) > lead + 1:
                late.append((tip, pace, lead, after - lead))
            if after < lead * 0.97 - 2 * pace:
                early.append((tip, pace, lead, after - lead))
check("betting closes by kickoff wherever the clock's pace changes, also if blocks slow by the margin", not late, late[:4])
check("and no earlier than the margin", not early, early[:4])
check("a lock is in the contract's future (lock > TIME), so create_market is accepted",
      all(B.to_chain_time(wall + 1800, wall, t, 6.1) > P.chain_clock(t) for t in (500_000, P.CLOCK_SLEW_HEIGHT, END)))
check("the oracle never writes a feed kickoff into lk directly", "lock = ko " not in ORACLE and "lock = to_chain_time(ko" in ORACLE)
check("the deadline goes through the clock too", "deadline = to_chain_time(ko + int(args.void_hours * 3600), wall_now, tip, pace)" in ORACLE)
check("an unmeasurable block time lists nothing rather than guessing", "listing nothing rather than guess" in ORACLE)


class _Tip:
    def __init__(self, ts): self.ts = ts
    def __call__(self, url, timeout=15):
        if "get_latest_block" in url:
            return {"block_number": 5000, "block_timestamp": self.ts[1]}
        return {"block_number": 4000, "block_timestamp": self.ts[0]}


B._get = _Tip((1000, 1000 + 6150))                    # 1000 blocks in 6150 s
r = B.block_pace("http://x")
check("the block time is measured over the span, with the tip it was measured at", r == (5000, 6.15), r)
B._get = _Tip((1000, 1000))
check("a span with no real time elapsed is unmeasurable (None)", B.block_pace("http://x") is None)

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
check("the page stores its lock through the chain's clock", "const lock = now + dapp.chainSecs(closeMin * 60);" in PAGE)
check("no feed kickoff is compared with chainNow() anywhere on the page", not re.search(r"kickoff\s*-\s*dapp\.chainNow\(\)", PAGE))

_report.done()

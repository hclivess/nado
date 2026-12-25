"""A MARKET-MAKER ASK IS FILLABLE UNDER BOTH CLOCKS (a tester, 2026-12-18).

Every ask on the DEX book answered "the foreign deadline does not line up with its NADO expiry — not safe to fill". The
contract judges an order by the exec chain clock (protocol.chain_clock, measured 71.8 h AHEAD of real time that day,
/status chain_clock.lag_s); the buyer's page and the ETH lock judge it by real time. scripts/otc_mm.py set the ETH
deadline from the chain clock alone, ~92 real hours out, while the NADO side expired in ~50 — the page's refusal was
right, and the market maker had posted nothing anyone could take. Pinned:
  1. for every clock offset from -100 h to +200 h, an ask from ask_window passes the contract's post checks (otc.py's own
     constants, the inequalities at its post/take sites) AND dex.js's okAsk — the line itself, run in node;
  2. it stays fillable for TAKER_SLACK_S of real time while blocks land at any pace from the page's fastest assumption
     (4.5 s) to slower than ever measured (8 s), and the contract's take check holds throughout;
  3. taker_fills is dex.js's rule (same verdict on the same inputs), and step() cancels an untaken ask it refuses;
  4. the rule text in dex.js is the one this test runs — editing it fails here until the market maker is re-checked.
Run: python3 tests/test_a_market_maker_ask_is_fillable_under_both_clocks.py
"""
import os
import _harness
_harness.isolate("nado-test-mm-clocks-")
import importlib.util, json, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT); sys.path.insert(0, os.path.join(ROOT, "tests"))
_report = _harness.Report()
check = _report.check

spec = importlib.util.spec_from_file_location("otc_mm_under_test", os.path.join(ROOT, "scripts/otc_mm.py"))
MM = importlib.util.module_from_spec(spec); spec.loader.exec_module(MM)      # keys load only under __main__
from execnode.games import otc as O

DEX = open(os.path.join(ROOT, "static/dex.js"), encoding="utf-8").read()
RULE = ("const otcTimely = (ask, expf, left, wall) => ask ? expf > wall + 1800 && expf < wall + left * 4.5"
        " : expf > wall + left * 8 + OTC_MARGIN;")
check("dex.js's ask rule is the one this test runs", RULE in DEX
      and "if (!otcTimely(od.kind === OTC_ASK, fdl, blocksLeft, nowS)) {" in DEX)
otc_src = open(os.path.join(ROOT, "execnode/games/otc.py"), encoding="utf-8").read()
check("the contract's post and take checks are the inequalities modelled here",
      "m.require(m.time() + FOREIGN_MIN_S < m.arg(16))" in otc_src
      and "< m.time() + (m.arg(15) - m.cursor()) * BLOCK_SECS)     # ASK: foreign safely before expn" in otc_src
      and "m.require(m.slot(EXPF, o).get() + FOREIGN_MARGIN_S\n                  < m.time() + (m.slot(EXPN, o).get() - m.cursor()) * BLOCK_SECS)" in otc_src)


def contract_post_ok(expn, expf, cur, chain):
    return (cur + O.HTLC_MIN_TIMELOCK <= expn <= cur + O.HTLC_MAX_TIMELOCK and chain + O.FOREIGN_MIN_S < expf
            and expf + O.FOREIGN_MARGIN_S < chain + (expn - cur) * O.BLOCK_SECS)


def contract_take_ok(expn, expf, cur, chain):
    return expf + O.FOREIGN_MARGIN_S < chain + (expn - cur) * O.BLOCK_SECS


from protocol import CHAIN_CLOCK_PACE
W0, CUR0 = 1_797_586_311, 733_500
cases, posted, bad_post, bad_hold, take_bad = [], 0, [], [], []
for dh in range(-100, 201, 4):
    chain0 = W0 + dh * 3600
    w = MM.ask_window(CUR0, chain0, W0)
    if w is None:
        continue
    expn, expf = w; posted += 1
    if not contract_post_ok(expn, expf, CUR0, chain0):
        bad_post.append(dh)
    cases.append((expn, expf, CUR0, W0))
    # real seconds per block, and every pace TIME runs at (at half speed the offset above is an ahead clock closing in)
    for pace, ds in [(p, d) for p in (4.5, 6.0, 6.8, 8.0) for _, d in CHAIN_CLOCK_PACE if d > 30 or dh >= 41]:
        for t in range(0, MM.TAKER_SLACK_S + 1, 3600):
            cur = CUR0 + int(t / pace)
            chain = chain0 + ((cur - CUR0) * ds) // 10
            if not MM.taker_fills(expn, expf, cur, W0 + t):
                bad_hold.append((dh, pace, t // 3600)); break
            if not contract_take_ok(expn, expf, cur, chain):
                take_bad.append((dh, pace, t // 3600)); break
            cases.append((expn, expf, cur, W0 + t))
check("an ask is posted for every offset from -100 h to +200 h (the measured one is +72 h)", posted == len(range(-100, 201, 4)), posted)
check("...and the contract accepts every one by the chain clock", not bad_post, bad_post)
check("...a buyer's page can fill it for 48 real hours, at any block pace from 4.5 s to 8 s", not bad_hold, bad_hold[:5])
check("...and the contract's take check holds at every one of those moments", not take_bad, take_bad[:5])

# taker_fills against dex.js's own line, on the cases above and on refused ones
probe = cases[::211] + [(e, f + 10 ** 6, c, w) for e, f, c, w in cases[::401]] + [(e, w + 60, c, w) for e, f, c, w in cases[::397]]
js = ("const OTC_MARGIN=7200;const out=[];for(const [expn,fdl,cur,nowS] of JSON.parse(require('fs').readFileSync(0,'utf8'))){const blocksLeft=Math.max(0,expn-cur);%s out.push(otcTimely(true,fdl,blocksLeft,nowS));}"
      "console.log(JSON.stringify(out))") % RULE
got = json.loads(subprocess.run(["node", "-e", js], input=json.dumps(probe), capture_output=True, text=True, check=True).stdout)
mine = [MM.taker_fills(*p) for p in probe]
check("taker_fills gives dex.js's verdict on every input, fillable and not", got == mine and True in got and False in got)

# the old posting refused under the measured offset: the regression this pins
cur, chain = CUR0, W0 + 258_399
old_expn = cur + MM.BLOCKS
old_expf = min(chain + (O.FOREIGN_MIN_S + MM.BLOCKS * 6 - O.FOREIGN_MARGIN_S) // 2, chain + 29 * 24 * 3600)
check("the old chain-clock-only window was unfillable at the measured +71.8 h (what the tester saw)",
      contract_post_ok(old_expn, old_expf, cur, chain) and not MM.taker_fills(old_expn, old_expf, cur, W0))

src = open(os.path.join(ROOT, "scripts/otc_mm.py"), encoding="utf-8").read()
step = src[src.index("def step("):src.index("\ndef ", src.index("def step(") + 5)]
check("step() cancels an untaken open ask the buyer's rule refuses, then the rung re-posts",
      'if not rec.get("part_of") and not taker_fills(' in step and '"method": "cancel"' in step)
check("post_one takes an ASK's window from ask_window (a BID's from bid_window), never the chain clock alone",
      'w = (bid_window if kind == "bid" else ask_window)(cur, now, int(time.time()))' in src and "AN ASK MUST BE FILLABLE BY THE PAGE THAT SHOWS IT" in src)
_report.done()

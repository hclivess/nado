"""The day a page seeds and posts a daily challenge under is the day the game's contract accepts, whatever the clocks say.

A daily contract takes only its own day: anchor(day) wants exactly TIME // 86400, post(day) that day or its neighbour.
The pages sent the BROWSER's date. The chain's clock counts blocks and runs ahead (82 h on 2026-12-25), so from the day
its lead passed 24 h every anchor reverted, and no daily challenge in any of seven games could be started for about
43 days. Here the SDK reads the chain's clock the way a page does, and what the page's own todayIdx() returns goes to
every live daily contract.
Run: python3 tests/test_the_day_of_a_daily_challenge_is_the_day_its_contract_accepts.py
"""
import _harness
HOME = _harness.isolate("nado-test-daily-day-")
import importlib
import json
import os
import re
import subprocess

from execnode import zkvm2

T = _harness.Report()
STATIC = os.path.join(_harness.ROOT, "static")
WALL = 1798196400                                     # 2026-12-25 11:00 UTC
GAMES = ("autogame", "battleship", "connect4", "hexholm", "reversi", "scrapline", "tictactoe")

NODE = """
import "./protocol_hook.mjs";
globalThis.location = { origin: "http://x", search: "", hash: "", pathname: "/", hostname: "x" };
let wall = %d; const rows = [];
Date.now = () => wall * 1000;
const { NadoDapp, renderTopScores } = await import("../static/nadodapp.js");
const P = await import("../static/provable.js");
const before = P.todayIdx();
let calls = 0;
const none = { me: "ndoX", busy: () => false, call: () => { calls++; } };
await P.ensureAnchor(none, "", { av: {}, ah: {} }, (s, k) => s[k] || {}, before);
const early = calls;
for (const lead of %s) {
  const time = wall + lead;
  globalThis.fetch = async () => ({ json: async () => ({ cursor: 100, block_ts: time }) });
  const d = Object.create(NadoDapp.prototype); d.ns = "default";
  await d._cursor();
  const el = { innerHTML: "", querySelectorAll: () => [] };
  await renderTopScores(el, [{ addr: "", score: 7, ts: time - 60, day: P.todayIdx() }], "x");
  rows.push({ lead, day: P.todayIdx(), html: el.innerHTML });
}
console.log(JSON.stringify({ before, early, rows }));
"""
LEADS = [-7200, 0, 82 * 3600, 300 * 3600]
p = subprocess.run(["node", "--input-type=module", "-e", NODE % (WALL, json.dumps(LEADS))], capture_output=True, text=True,
                   timeout=120, cwd=os.path.join(_harness.ROOT, "tests"))
if p.returncode:
    raise SystemExit(p.stderr[-1500:])
out = json.loads(p.stdout.strip().splitlines()[-1])
T.check("before the chain's clock is read there is no day, and nothing is sent", out["before"] is None and out["early"] == 0, str(out)[:200])


def takes(code, method, args, time):
    return zkvm2.run(code, method, 7, args, {}, cursor=1000, timestamp=time)[0]


mods = {g: importlib.import_module(f"execnode.games.{g}") for g in GAMES}
codes = {g: m.build() for g, m in mods.items()}
for row in out["rows"]:
    time, lead = WALL + row["lead"], row["lead"] // 3600
    for g, code in codes.items():
        T.check(f"{g}, chain clock {lead:+d} h: the page's day can be seeded", takes(code, "anchor", [row["day"]], time), str(row["day"]))
        ok = takes(code, "post", [row["day"], 1, 1] + [0] * (len(mods[g].ABI["post"]["args"]) - 3), time)
        T.check(f"{g}, chain clock {lead:+d} h: a run can be posted under it", ok, str(row["day"]))
    T.check(f"chain clock {lead:+d} h: a score posted a minute ago is stamped with the real date", "Dec 25" in row["html"], row["html"][-160:])

wall_day = WALL // 86400
T.check("the browser's own date is refused once the chain's clock is 82 h ahead (what the pages used to send)",
        not any(takes(c, "anchor", [wall_day], WALL + 82 * 3600) for c in codes.values()))

# INVARIANT: one source of "today". A page that computes a day from Date.now() sends a day the contract refuses.
for g in GAMES + ("board-daily-ui", "board-daily", "autogame-dailyui", "autogame-daily", "battleship-daily", "provable"):
    f = os.path.join(STATIC, g + ".js")
    if os.path.exists(f):
        src = open(f, encoding="utf-8").read()
        T.check(f"{g}.js takes no day from the browser's clock", not re.search(r"Date\.now\(\)\s*/\s*(864e5|86400000|1000\s*/\s*86400)", src))
T.done()

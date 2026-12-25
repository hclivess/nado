"""CONTRACT TIME RETURNS TO REAL TIME, WITHOUT EVER RUNNING BACK (#267, protocol.CHAIN_CLOCK_PACE).

TIME counted 6.5 s a block while generation 29 makes one every ~6.12 s: 82 h ahead of real time on 2026-12-25. From
CLOCK_SLEW_HEIGHT it adds 3.0 s a block for CLOCK_SLEW_BLOCKS, then the measured 6.1 s. Pinned here:
  * below the gate every height reads exactly what it always read (history replays);
  * TIME never goes back, at the two changes or anywhere else (a contract's TIME difference would wrap to a huge number);
  * it meets real time within the tolerance for every block time the chain has shown, and stays there for weeks;
  * a fresh generation runs at the last pace from block 1;
  * the browser's conversion (static/nadodapp.js) equals the chain's across both changes, in both directions;
  * /status names a clock that drifts away again, and not on a node that is only catching up.

Run: python3 tests/test_contract_time_returns_to_real_time_and_never_runs_back.py
"""
import json
import os
import re
import subprocess

import _harness
_harness.isolate("nado-test-clockslew-")
import protocol as P                                                          # noqa: E402
from ops import jobs                                                          # noqa: E402

T = _harness.Report()
GATE, END = P.CLOCK_SLEW_HEIGHT, P.CLOCK_SLEW_HEIGHT + P.CLOCK_SLEW_BLOCKS
G = P.GENESIS_TIMESTAMP

T.check("below the gate, and at it, nothing changes",
        all(P.chain_clock(h) == G + h * 65 // 10 for h in [*range(0, 50), *range(1, GATE, 9973), GATE - 1, GATE]))
T.check("from the gate TIME adds 3.0 s a block", P.chain_clock(GATE + 1000) - P.chain_clock(GATE) == 3000)
T.check("after the slew it adds 6.1 s a block", P.chain_clock(END + 1000) - P.chain_clock(END) == 6100)
T.check("the reported pace follows", [P.chain_clock_pace(h) for h in (0, GATE - 1, GATE, END - 1, END)] == [65, 65, 30, 30, 61])
near = [h for c in (0, GATE, END) for h in range(max(0, c - 300), c + 300)]
T.check("TIME moves forward at every block", all(P.chain_clock(h + 1) > P.chain_clock(h) for h in near))

# Measured 2026-12-25: block 832,809 was made with TIME 295,158 s ahead of real time.
SEEN, LEAD = 832_809, 295_158


def ahead(h, block_s):
    return P.chain_clock(h) - (P.chain_clock(SEEN) - LEAD + (h - SEEN) * block_s)


worst = max((abs(ahead(END, s)), s) for s in (6.04, 6.08, 6.12, 6.16))
T.check("the slew ends within the tolerance of real time at any block time measured so far", worst[0] < P.CHAIN_CLOCK_TOLERANCE_S, worst)
T.check("and within two hours at the recent one", abs(ahead(END, 6.09)) < 7200, ahead(END, 6.09) / 3600)
T.check("a month later it is still close", abs(ahead(END + 420_000, 6.09)) < P.CHAIN_CLOCK_TOLERANCE_S, ahead(END + 420_000, 6.09) / 3600)

src = open(os.path.join(_harness.ROOT, "protocol.py")).read()
fresh = {"CHAIN_GENERATION": P.CHAIN_GENERATION + 1, "CHAIN_CLOCK_CADENCE_DS": 65}
for name in ("CLOCK_SLEW_HEIGHT", "CLOCK_SLEW_BLOCKS", "CHAIN_CLOCK_PACE"):
    fresh[name] = eval(re.search(r"^" + name + r" = ([^#\n]+)", src, re.M).group(1), fresh)  # noqa: S307
live, P.CHAIN_CLOCK_PACE = P.CHAIN_CLOCK_PACE, fresh["CHAIN_CLOCK_PACE"]
T.check("a fresh generation runs at the last pace from block 1", P.chain_clock(100_001) - P.chain_clock(1) == 610_000)
P.CHAIN_CLOCK_PACE = live

# The browser, block by block, against the chain. Blocks land every BLOCK_S from genesis, so a block is a known real time.
BLOCK_S = 6.25
want = []
for cur in (400_000, GATE - 5000, GATE, GATE + 40_000, END - 3000, END + 10):
    for blocks in (-9000, -1, 0, 300, 4000, 60_000, 150_000):
        want.append([cur, P.chain_clock(cur), blocks * BLOCK_S, P.chain_clock(cur + blocks) - P.chain_clock(cur)])
js = """
import { P } from "./protocol_hook.mjs";
const { NadoDapp } = await import("../static/nadodapp.js");
const bad = [];
for (const [cur, now, real, chain] of %s) {
  const d = Object.create(NadoDapp.prototype); d.cursor = cur; d.now = now; d._nowMs = () => (P.GENESIS_TIMESTAMP + cur * %s) * 1000;
  const c = d.chainSecs(real), r = d.realSecs(chain);
  if (Math.abs(c - chain) > 1 || Math.abs(r - real) > 3) bad.push([cur, real, chain, c, r]);
}
console.log(JSON.stringify(bad));
""" % (json.dumps(want), BLOCK_S)
r = subprocess.run(["node", "--input-type=module", "-e", js], cwd=os.path.join(_harness.ROOT, "tests"), capture_output=True, text=True, timeout=120)
T.check("the browser converts a length of time as the chain counts it, across both changes, both ways", r.stdout.strip() == "[]",
        (r.stdout + r.stderr)[-400:])

tip = END + 5000
T.check("a clock close to real time raises no alarm", jobs.clock_drifting(tip, P.chain_clock(tip) - 3600) is None)
T.check("one far ahead is named", "ahead of" in (jobs.clock_drifting(tip, P.chain_clock(tip) - 13 * 3600) or ""))
T.check("one far behind too", "behind" in (jobs.clock_drifting(tip, P.chain_clock(tip) + 13 * 3600) or ""))
T.check("the gap the slew is closing raises none", jobs.clock_drifting(GATE + 10, P.chain_clock(GATE + 10) - 90 * 3600) is None)
T.check("no tip or no stamp raises none", jobs.clock_drifting(0, 5) is None and jobs.clock_drifting(tip, 0) is None)
node = open(os.path.join(_harness.ROOT, "nado.py")).read()
T.check("the node judges it by the tip's own stamp, so catching up is not drift", 'jobs.clock_drifting(tip, int(lb.get("block_timestamp"' in node)
T.done()

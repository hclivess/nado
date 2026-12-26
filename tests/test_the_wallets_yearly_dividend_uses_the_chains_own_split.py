"""The dividend estimate on the Savings card takes each lane's slice from the chain's constants (2026-12-25: it said 20 % for
savings blocks where the chain pays 40 %), and is shown rounded."""
import _harness; HOME = _harness.isolate("nado-test-divshare-")
import json, os, re, subprocess
import protocol as P

T = _harness.Report()
with open(os.path.join(_harness.ROOT, "static/interface.js"), encoding="utf-8") as f:
    js = f.read()
fn = re.search(r"^function dividendShare\(.*?^}", js, re.S | re.M).group(0)
consts = "".join(f"const {n} = {getattr(P, n)};" for n in ("BONDED_DIVIDEND_BPS", "OPEN_TIP_BPS", "TREASURY_BPS"))
opn = P.OPEN_BPS / 10000
got = float(subprocess.run(["node", "-e", f"{consts}{fn};console.log(dividendShare({1 - opn},{opn}))"],
                           capture_output=True, text=True, check=True).stdout)
# 70 % of blocks at 40 % + 30 % of blocks at 70 % = 49 % of all rewards (doc/presence-dividend.md)
T.check("the dividend is 49 % of all rewards", abs(got - 0.49) < 1e-9, str(got))
T.check("the estimate uses that share and rounds it", "blocksYear * dividendShare(bondedFrac, openFrac)" in js
        and "const divNado = nadoShort(" in js)
sp = re.search(r"^function rewardSplit\(.*?^}", js, re.S | re.M).group(0)
out = subprocess.run(["node", "-e", f"{consts}{fn}{sp};console.log(JSON.stringify([rewardSplit({P.OPEN_BPS}), rewardSplit(undefined)]))"],
                     capture_output=True, text=True, check=True).stdout
split, unknown = json.loads(out)
# measured against the function the chain itself pays by, on one reward in each lane
R = 10 ** 10
(bp, bd, bt), (tip, od, ot) = P.split_bonded_block_reward(R), P.split_open_block_reward(R)
paid = {"producer": bp * (1 - opn), "dividend": bd * (1 - opn) + od * opn, "treasury": bt * (1 - opn) + ot * opn, "tip": tip * opn}
T.check("the Statistics chart draws the split the chain pays", all(abs(split[k] - v * 100 / R) < 1e-6 for k, v in paid.items()) and len(split) == 4, str(split))
T.check("the four parts are the whole reward", abs(sum(split.values()) - 100) < 1e-9)
T.check("an older /protocol.js without OPEN_BPS draws no numbers rather than wrong ones", unknown is None)
T.check("the chart has no typed-in share", not re.search(r'pipe(Producer|Dividend|Treasury|Tip)", "[^"]*"\), value: \d', js))
T.done()

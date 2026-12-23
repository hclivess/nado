"""
"Open a pool" offers a token only when its supply can reach the contract's minimum, or can still be minted.

Run: python3 tests/test_a_pool_is_offered_only_for_a_token_that_can_fill_one.py

2026-12-23: 114 of the 115 choices were single Land plots and artworks (supply 1); opening one made a pool that could
never hold liquidity. Runs the page's own rule against the contract's own constants.
"""
import json
import re
import subprocess

import _harness
from _harness import ROOT

T = _harness.Report()
js = open(f"{ROOT}/static/dex.js", encoding="utf-8").read()
con = open(f"{ROOT}/execnode/games/dex.py", encoding="utf-8").read()
seed = int(re.search(r"^MIN_SEED = ([\d_]+)", con, re.M).group(1))
unit = 10 ** int(re.search(r"^UNIT = 10 \*\* (\d+)", con, re.M).group(1))
need = seed * unit
parts = [re.search(p, js, re.M).group(0) for p in (r"^const UNIT = \d+n;", r"^const LQ_MIN = \d+n;", r"^const canPool = .*$")]
cases = [{"supply": "1"}, {"supply": "2"}, {"supply": str(need - 1)}, {"supply": str(need)}, {"supply": "0", "mint": True}]
out = json.loads(subprocess.run(["node", "-e", "\n".join(parts) + f"\nconsole.log(JSON.stringify({json.dumps(cases)}.map(canPool)))"],
                                capture_output=True, text=True, check=True).stdout)
T.check("a single plot, a pair of artworks and one unit too few are not offered", out[:3] == [False] * 3, out)
T.check("exactly the contract's minimum is offered", out[3] is True, out)
T.check("a token that can still be minted is offered", out[4] is True, out)
T.check("the picker uses the rule, and the registry carries what it reads",
        'fillAssetPicker($("newAsset"), { withNado: false, only: canPool })' in js and "mint: !!a.mintable" in js)
T.check("with nothing to offer the button waits", '$("btnOpen").disabled = !$("newAsset").value' in js)
T.done()

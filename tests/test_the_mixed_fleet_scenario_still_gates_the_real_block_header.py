"""The upgrade scenario (scripts/testnet/test_fork_resolution.py, #96) puts a consensus gate into its own copy of the code. If
derive_header is rewritten the gate must still land in the header every node hashes, or the scenario would pass while testing
nothing. The scenario itself takes an hour of loopback nodes; this checks its two building blocks in seconds.

Run: python3 tests/test_the_mixed_fleet_scenario_still_gates_the_real_block_header.py
"""
import _harness
HOME = _harness.isolate("nado-test-mixed-fleet-")
import os
import subprocess
import sys

T = _harness.Report()
sys.path.insert(0, _harness.ROOT)
from scripts.testnet import test_fork_resolution as F

tree = F.code_tree(os.path.join(HOME, "code"))
GATE = 500
F.add_gate(tree, GATE)
probe = f"""
import _harness; _harness.isolate("nado-test-mixed-fleet-tree-")
from ops import block_ops as B
for name in ("epoch_beacon", "get_open_registry", "bonded_registry_for_epoch", "randao_eligible_bonded", "get_bonded_registry"):
    setattr(B, name, lambda *a: {{}})
B.select_producer_two_lane = lambda *a, **k: "ndo"
B.block_fork_weight = lambda *a: 1
B.lane_of = lambda *a: "open"
B.get_block_reward = lambda: 1000
print(B.__file__, *(B.derive_header({{}}, h)["reward"] for h in ({GATE} - 1, {GATE}, {GATE} + 1)))
"""
out = subprocess.run([sys.executable, "-c", probe], cwd=tree, env=dict(os.environ, PYTHONPATH=os.path.join(tree, "tests")),
                     capture_output=True, text=True)
got = (out.stdout.strip().splitlines() or [""])[-1].split()
T.check("the copy runs its own code, not this tree's", got[:1] == [os.path.join(tree, "ops", "block_ops.py")], out.stdout + out.stderr[-600:])
T.check("the reward in the header changes at the gate and not a block earlier", got[1:] == ["1000", "1001", "1001"], got)
T.check("this tree was not touched", "block_number >= 500" not in open(os.path.join(_harness.ROOT, "ops", "block_ops.py")).read())
kernels = [f for d, _s, fs in os.walk(os.path.join(tree, "native")) for f in fs if f.endswith(".so")]
built = [f for d, _s, fs in os.walk(os.path.join(_harness.ROOT, "native")) for f in fs
         if f.endswith(".so") and (d.endswith(os.path.join("target", "release")) or os.path.dirname(d).endswith("native"))]
T.check("every kernel built here is linked into the copy", sorted(kernels) == sorted(built), (kernels, built))
stray = os.path.join(_harness.ROOT, f"_not_yet_added_{os.getpid()}.py")
try:
    open(stray, "w").close()
    copy = F.code_tree(os.path.join(HOME, "code-with-new-file"))
    T.check("a module not yet added to git is in the copy too", os.path.isfile(os.path.join(copy, os.path.basename(stray))))
finally:
    os.unlink(stray)
T.check("the scenario is runnable by name", F.SCENARIOS["upgrade"] is F.scenario_upgrade)
T.done("ALL PASS — the mixed-fleet scenario gates the real block header")

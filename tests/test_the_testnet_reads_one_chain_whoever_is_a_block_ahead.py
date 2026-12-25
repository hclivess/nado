"""THE LOOPBACK TESTNET CALLS TWO TIPS ONE CHAIN WHEN EITHER IS THE OTHER'S PARENT (scripts/testnet/run_testnet.py).

A run of 132 blocks identical on all three nodes ended INCOMPLETE (2026-12-25): the last poll met one node a block ahead,
and only a node BEHIND the rest was forgiven. A real split, two children of one parent, must still read as a split."""
import importlib.util
import os

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-tnread-")

T = _harness.Report()
spec = importlib.util.spec_from_file_location("run_testnet", os.path.join(_harness.ROOT, "scripts/testnet/run_testnet.py"))
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)
CHAIN = {"b": "a", "c": "b", "x": "a", "a": None}
parent = lambda _i, h: CHAIN.get(h)

T.check("a node one block behind", R.one_block_apart({"c": 0, "b": 1}, parent))
T.check("a node one block ahead", R.one_block_apart({"b": 0, "c": 1}, parent))
T.check("two children of one parent are a split", not R.one_block_apart({"b": 0, "x": 1}, parent))
T.check("two blocks apart is not agreement", not R.one_block_apart({"a": 0, "c": 1}, parent))
T.check("no answer is not agreement", not R.one_block_apart({"b": 0, "c": 1}, lambda _i, _h: None))
T.done()

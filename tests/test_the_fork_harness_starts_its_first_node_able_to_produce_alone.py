"""The fork harness gives every scenario but the genesis race one established chain to join: node 0 boots first and mints a few
blocks alone. Until 2026-12-22 it was configured to need a peer, so it never minted, the wait ran out in silence, and the
`wedge` scenario raced five nodes from genesis and failed before it tested anything."""
import _harness
HOME = _harness.isolate("nado-test-forkharness-")
import importlib.util
import json
import os
import types

spec = importlib.util.spec_from_file_location("forknet", os.path.join(_harness.ROOT, "scripts/testnet/test_fork_resolution.py"))
F = importlib.util.module_from_spec(spec)
spec.loader.exec_module(F)

T = _harness.Report()
clock = [0]
F.time = types.SimpleNamespace(time=lambda: clock[0], sleep=lambda s: clock.__setitem__(0, clock[0] + s))
started, stopped = [], []
F.subprocess = types.SimpleNamespace(Popen=lambda *a, **k: started.append(k["env"]["HOME"]) or "proc", STDOUT=None)
F.teardown = stopped.extend
F.tempfile = types.SimpleNamespace(mkdtemp=lambda prefix: HOME)
min_peers = lambda home: json.load(open(os.path.join(home, "nado", "private", "config.json")))["min_peers"]

F.status = lambda i: {"latest_block_height": 4}
_, homes, _, _ = F.launch(3, [[0, 1, 2]] * 3, stagger=True)
T.check("the node that boots alone may mint alone, the ones that join it need a peer", [min_peers(h) for h in homes] == [0, 1, 1])
_, homes, _, _ = F.launch(3, [[0, 1, 2]] * 3)
T.check("without the stagger every node needs a peer", [min_peers(h) for h in homes] == [1, 1, 1])

started.clear()
F.status = lambda i: {"latest_block_height": 0}
try:
    F.launch(3, [[0, 1, 2]] * 3, stagger=True)
    said = ""
except AssertionError as e:
    said = str(e)
T.check("a first node that does not mint stops the scenario and says so, with no other node started",
        "did not produce alone" in said and len(started) == 1 and stopped == ["proc"])
F._LIVE_PROCS.clear()
T.done("ALL PASS — the fork harness starts from an established chain")

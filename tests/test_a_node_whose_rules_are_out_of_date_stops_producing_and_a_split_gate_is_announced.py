"""A node whose code does not know a consensus gate that has fired stops producing, and a gate about to fire on a fleet with
mixed rules is announced (#97, ops/ruleset.py).

Pins: every live gate of protocol.py is read from its SOURCE exactly as the module defines it (the stale check compares the
fetched source with the running module, so a gate written another way would be invisible); production stops from the first
block a missing or moved gate judges, never before; nothing a peer advertises can stop it; another generation's table, a
renamed old gate and our own commit stop nothing; and the alarm names the peers with other rules only near a gate.

Run: python3 tests/test_a_node_whose_rules_are_out_of_date_stops_producing_and_a_split_gate_is_announced.py
"""
import _harness
HOME = _harness.isolate("nado-test-ruleset-")
import os                                                       # noqa: E402
import re                                                       # noqa: E402

import protocol                                                 # noqa: E402
from ops import ruleset, self_update                            # noqa: E402

T = _harness.Report()
with open(os.path.join(_harness.ROOT, "protocol.py"), encoding="utf8") as f:
    SRC = f.read()
GEN = protocol.CHAIN_GENERATION

T.check("a height written with a separator is read like any other",
        ruleset.parse(f"CHAIN_GENERATION = {GEN}\nNEW_HEIGHT = 809_400 if CHAIN_GENERATION == {GEN} else 1\n") == {"NEW_HEIGHT": 809400})
T.check("the source gives exactly the module's gates", ruleset.parse(SRC) == ruleset.OURS,
        set(ruleset.parse(SRC).items()) ^ set(ruleset.OURS.items()))
T.check("a dormant gate is not advertised", all(1 < h < 1 << 62 for h in ruleset.OURS.values()))
T.check("another generation's source gives none",
        ruleset.parse(re.sub(r"^CHAIN_GENERATION = \d+", f"CHAIN_GENERATION = {GEN + 1}", SRC, flags=re.M)) == {})

# a chain with one gate of its own, so the test does not move with protocol.py
ruleset.OURS = {"OLD_HEIGHT": 1000, "MINE_HEIGHT": 5000}
ruleset.HIGHEST = 5000
head = f"CHAIN_GENERATION = {GEN}\n"
running, fetched = ["aaaa"], ["bbbb"]
self_update.running_head = lambda: running[0]
self_update.latest_known = lambda: fetched[0]
reads = []


def origin(commit, *gates):
    """The updater has fetched `commit`, whose protocol.py defines these gates."""
    fetched[0] = commit
    source = head + "".join(f"{n} = {h} if CHAIN_GENERATION == {GEN} else 1   # why\n" for n, h in gates)
    self_update._git = lambda *a: reads.append(a) or source
    ruleset.refresh()


mine = (("OLD_HEIGHT", 1000), ("MINE_HEIGHT", 5000))
origin("c1", *mine)
T.check("an update that changes no gate stops nothing", ruleset.stale(9000) is None)
ruleset.refresh()
T.check("a commit is read once", reads == [("show", "c1:protocol.py")], reads)

origin("c2", *mine, ("NEW_HEIGHT", 6000))
T.check("a node without the new gate produces up to it", ruleset.stale(5998) is None, ruleset.stale(5998))
T.check("and stops at the first block it judges", "NEW_HEIGHT" in (ruleset.stale(5999) or ""), ruleset.stale(5999))
T.check("which /status names", any("NEW_HEIGHT" in p for p in ruleset.problems(5999, {})))
running[0] = "c2"
T.check("the updated process produces", ruleset.stale(5999) is None)
running[0] = "aaaa"

origin("c3", ("OLD_HEIGHT", 1000), ("MINE_HEIGHT", 7000))
T.check("a gate moved later stops the old code between the two heights",
        [bool(ruleset.stale(h)) for h in (4998, 4999, 6998, 6999)] == [False, True, True, False])
origin("c4", ("RENAMED_HEIGHT", 1000), ("MINE_HEIGHT", 5000))
T.check("an old gate under a new name stops nothing", ruleset.stale(9000) is None, ruleset.stale(9000))

origin("c5", *mine)
same, other = {"gates": ruleset.advertise()}, {"gates": {"digest": "ff", "highest": 1 << 40}}
T.check("no peer can stop production", ruleset.stale(9000) is None and ruleset.problems(9000, {"a": other, "b": other}) == [])
near = 5000 - ruleset.ALARM_BLOCKS
T.check("a gate far ahead raises nothing", ruleset.problems(near - 1, {"a": other}) == [])
said = ruleset.problems(near, {"a": same, "b": other, "c": {}, "d": None})
T.check("a near gate names the peers with other rules, and those too old to say",
        len(said) == 1 and "MINE_HEIGHT" in said[0] and "2 of 4" in said[0] and said[0].endswith("b, c"), said)
T.check("a uniform fleet raises nothing", ruleset.problems(near, {"a": same}) == [])

core = _harness.core_source()
at = core.index('if mode == "produce":')
T.check("the producer asks, after recovery and before it builds",
        at < core.index("self._maybe_escape_dead_fork()", at) < core.index("ruleset.stale(", at) < core.index("peer_claims_heavier_tip(", at))

T.done("ALL PASS: out-of-date rules stop production and a mixed fleet is announced")

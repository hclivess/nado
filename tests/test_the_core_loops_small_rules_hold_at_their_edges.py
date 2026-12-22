"""The one-line rules the core thread leans on every block, each at its boundary: when to mint, how far ahead a peer's clock
may be, how much a block mints for a given bonded share, which peer may be exiled, how often a divergence is written down."""
import _harness
HOME = _harness.isolate("nado-test-corerules-")
import io
import json
import logging
import os
import time
import types

from loops import block_pipeline as BP, core_loop as CORE
from memserver import MemServer
from ops import block_ops as BO, kv_ops, peer_ops, rollback_stats, snapshot_ops
from protocol import B_MIN, BLOCK_TIMESTAMP_DRIFT, BOND_ELASTIC_MULT_BPS

T = _harness.Report()
NOW = 1_800_000_000

# ---- when to mint ---------------------------------------------------------------------------------------------------
CORE.get_timestamp_seconds = lambda: NOW


def mode(uptime, age, block_time=6):
    ms = types.SimpleNamespace(block_time=block_time, reported_uptime=uptime, latest_block={"block_timestamp": NOW - age})
    return CORE.CoreClient._mode(types.SimpleNamespace(memserver=ms))


T.check("a node that has just started does not mint, however old the tip is", mode(uptime=5, age=9999) == "init")
T.check("it waits out the interval, and mints on the second the interval is over",
        mode(100, 5) == "building" and mode(100, 6) == "produce" and mode(100, 600) == "produce")
T.check("a tip stamped ahead of our clock is waited for, never minted over", mode(100, -20) == "building")

# ---- a peer's clock -------------------------------------------------------------------------------------------------
BO.get_timestamp_seconds = lambda: NOW
stamp = lambda s: BO.valid_block_timestamp({"block_timestamp": NOW + s})
T.check("a stamp exactly the allowed drift ahead is accepted, one second more is refused",
        stamp(BLOCK_TIMESTAMP_DRIFT) and not stamp(BLOCK_TIMESTAMP_DRIFT + 1))
T.check("the past is never refused on time: a synced block is as old as it is", stamp(-10 ** 8))

# ---- what a block mints ---------------------------------------------------------------------------------------------
table = BOND_ELASTIC_MULT_BPS
T.check("the emission table covers 0..100 % and never pays more for bonding more",
        len(table) == 101 and all(a >= b > 0 for a, b in zip(table, table[1:])) and all(type(x) is int for x in table))


def mult(bonded_units, produced, fees=0):
    BO.get_bonded_registry = lambda: {"v": {"bonded": bonded_units * B_MIN, "fidelity": None, "bond_since": 0}}
    BO.fetch_totals = lambda: {"produced": produced, "fees": fees}
    return BO.bond_elastic_mult_bps()


supply = 1000 * B_MIN
BO.get_bonded_registry, _reg = (lambda: {}), BO.get_bonded_registry
BO.fetch_totals = lambda: {"produced": supply, "fees": 0}
T.check("with nothing bonded, or no supply yet, a block mints the full subsidy",
        BO.bond_elastic_mult_bps() == table[0] and mult(10, 0) == table[0])
T.check("the bonded share is rounded down to a whole percent", mult(100, supply) == table[10]
        and mult(109, supply) == table[10] and mult(110, supply) == table[11])
T.check("destroyed fees leave the supply, so the same bond is a larger share of it",
        mult(100, supply, fees=supply // 2) == table[20])
T.check("a share above 100 % reads the last row, never past the table", mult(5000, supply) == table[100])

# ---- who may be exiled ----------------------------------------------------------------------------------------------
peer_ops.seed_peers = lambda: ["9.9.9.9"]
ms = types.SimpleNamespace(purge_peers_list=[], unreachable={"5.5.5.5": 1})
for p in ("9.9.9.9", "5.5.5.5", "1.1.1.1", "1.1.1.1"):
    MemServer.ban_peer(ms, p)
T.check("a failing peer is queued once, one already set aside is not queued, a seed never is", ms.purge_peers_list == ["1.1.1.1"])

# ---- whose tip is ignored -------------------------------------------------------------------------------------------
cons = types.SimpleNamespace(block_hash_pool={"a": "h1", "b": "h2", "c": None}, tip_source_benched=lambda p: p in ("b", "c"))
core = types.SimpleNamespace(consensus=cons)
T.check("a benched peer's tip is read fresh, and a peer without one adds nothing",
        CORE.CoreClient._benched_tip_hashes(core) == {"h2"})
cons.block_hash_pool["b"] = "h3"
T.check("when the benched peer moves to a new tip, that tip is the ignored one", CORE.CoreClient._benched_tip_hashes(core) == {"h3"})

# ---- a divergence is written down -----------------------------------------------------------------------------------
walks, counted = [], []
snapshot_ops.per_db_roots = lambda: walks.append(1) or {"accounts": ("ab" * 32, 7)}
rollback_stats.record_reject = lambda: counted.append(1)
buf = io.StringIO()
log = logging.Logger("t"); log.addHandler(logging.StreamHandler(buf))
pipe = types.SimpleNamespace(logger=log)
for _ in range(50):
    BP.BlockPipeline._record_reject(pipe, {"block_number": 77}, "a" * 64, "b" * 64)
T.check("a node retrying a refused block every second walks its state once, not every time", len(walks) == len(counted) == 1)
T.check("the line names the block and our own roots", "@block 77" in buf.getvalue() and "accounts=abababab(7)" in buf.getvalue(), buf.getvalue())
pipe._last_divergence_log = time.time() - BP._DIVERGENCE_LOG_EVERY - 1
snapshot_ops.per_db_roots = lambda: 1 / 0
BP.BlockPipeline._record_reject(pipe, {"block_number": 78}, "a", "b")
T.check("after the pause it is counted again, and a failing walk stops neither the count nor the refusal", len(counted) == 2)

# ---- the chain's two ends on disk -----------------------------------------------------------------------------------
os.makedirs(f"{BO.get_home()}/index", exist_ok=True)
path = f"{BO.get_home()}/index/block_ends.dat"
BO._update_block_ends({"earliest_block": "e"}, log)
BO._update_block_ends({"latest_block": "l1"}, log)
BO._update_block_ends({"latest_block": "l2"}, log)
T.check("moving the tip keeps the other end, and leaves no half-written file",
        json.load(open(path)) == {"earliest_block": "e", "latest_block": "l2"} and not os.path.exists(path + ".tmp"))

T.done("ALL PASS — the core loop's small rules hold at their edges")

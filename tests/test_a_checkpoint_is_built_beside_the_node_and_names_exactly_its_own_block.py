"""A state checkpoint is built by a separate process from the view of its own block. On the relay the in-process build
stopped the chain for 94-258 s at every 1,000th block (measured 2026-12-22 to 12-24).

  * the node may commit later blocks while it is built, and the checkpoint is still byte for byte the one of its block;
  * the caller gets control back long before the build ends;
  * a rollback, an identity change and a purge stop a running capture, which then publishes nothing;
  * a child that cannot start costs time, never the checkpoint;
  * an ended or killed child leaves no reader slot behind (a stale slot pins every freed page: the file grows forever).
"""
import logging
import os
import time

import _harness
_harness.isolate("nado_ckptchild_")
for d in ("index", "blocks", "logs", "peers", "snapshots"):
    os.makedirs(os.path.expanduser(f"~/nado/{d}"), exist_ok=True)

from genesis import create_indexers
create_indexers()
from ops import checkpoint_capture, data_ops, kv_ops, snapshot_ops
from ops.account_ops import change_balance, create_account

T = _harness.Report()
log = logging.getLogger("ckpt")
seen = []
handler = logging.Handler()
handler.emit = lambda r: seen.append(r.getMessage())
log.addHandler(handler)
log.propagate = False

ROWS = 40000
with kv_ops.write_txn():
    for i in range(ROWS):
        create_account(f"acct{i:06d}", balance=1000 + i)


def settle(limit=120):
    """Wait for the capture to end, its report included."""
    end = time.monotonic() + limit
    while checkpoint_capture._running is not None and time.monotonic() < end:
        time.sleep(0.02)
    time.sleep(0.2)


def slots():
    return [r for r in kv_ops.get_env().readers().splitlines()[1:] if r.strip() and str(os.getpid()) not in r.split()[:1]]


def start(h):
    return checkpoint_capture.capture(h, f"{h:064x}", 2, "v", log)


# --- the same bytes as the build inside the node ----------------------------------------------------------------------
want, want_chunks = snapshot_ops.build_snapshot(1000, f"{1000:064x}", 2, "v")
t0 = time.monotonic()
how = start(1000)
returned = time.monotonic() - t0
T.check("a separate process takes the capture over", how == "started", (how, seen))
building = checkpoint_capture.running_height() == 1000
with kv_ops.write_txn():                                          # the node's next blocks
    for i in range(500):
        change_balance(f"acct{i:06d}", 7, logger=log)
T.check("the node commits its next block while the checkpoint is still being built", building, seen)
settle()
took = time.monotonic() - t0
got = snapshot_ops.load_checkpoint_manifest(1000)
T.check("the checkpoint is exactly the state of its own block, not of the blocks after it",
        got == want and [snapshot_ops.load_checkpoint_chunk(1000, i) for i in range(want["chunk_count"])] == want_chunks,
        seen)
T.check("the state did move on meanwhile", snapshot_ops.build_snapshot(1000, "x", 2, "v")[0]["state_root"] != want["state_root"])
T.check("the caller waits for the view, not for the build", returned < took, (returned, took))
T.check("its end is reported", any("captured at height 1000" in m for m in seen), seen)
T.check("no reader slot stays behind", not slots(), slots())

# --- one at a time ----------------------------------------------------------------------------------------------------
start(2000)
T.check("a second capture never runs beside the first", start(2001) == "busy")
settle()

# --- what drops checkpoints stops the capture first --------------------------------------------------------------------
for name, act in (("a rollback below the block", lambda: snapshot_ops.drop_checkpoints_above(2999)),
                  ("a new chain identity", snapshot_ops.drop_all_checkpoints)):
    start(3000)
    act()
    settle()
    left = os.listdir(os.path.expanduser("~/nado/snapshots"))
    T.check(f"{name} stops the running capture, and nothing of it is published",
            not [n for n in left if n.startswith("3000")], left)
    T.check(f"{name}: the killed reader's slot is freed", not slots(), slots())
start(4000)
T.check("a rollback that stays above the block leaves the capture alone", checkpoint_capture.cancel_above(4000) is False)
settle()
T.check("and it is published", 4000 in snapshot_ops.list_checkpoint_heights(), seen[-3:])
T.check("a purge stops the running capture before it wipes",
        "checkpoint_capture.cancel_above(-1)" in open(data_ops.__file__).read().split("def purge_chain_data")[1].split("\ndef ")[0])

# --- a child that cannot start ----------------------------------------------------------------------------------------
real, checkpoint_capture.sys.executable = checkpoint_capture.sys.executable, "/bin/false"
how = start(5000)
checkpoint_capture.sys.executable = real
T.check("without a separate process the node builds the checkpoint itself",
        how == "built" and 5000 in snapshot_ops.list_checkpoint_heights(), (how, seen[-3:]))

# --- a restart in the middle ------------------------------------------------------------------------------------------
os.makedirs(os.path.expanduser("~/nado/snapshots/6000.tmp"))
snapshot_ops.sweep_noncanonical_checkpoints()
T.check("the half-written directory of an interrupted capture is removed at start",
        not os.path.exists(os.path.expanduser("~/nado/snapshots/6000.tmp")))

# --- the helper can only read -----------------------------------------------------------------------------------------
import subprocess, sys
r = subprocess.run([sys.executable, "-c", "from ops import kv_ops; kv_ops.open_read_only(); kv_ops.meta_set_int('x', 1)"],
                   cwd=_harness.ROOT, capture_output=True, text=True)
T.check("a process with the read-only view cannot write the node's database", r.returncode != 0 and "read" in r.stderr.lower(),
        r.stderr[-300:])
T.check("the block pipeline never builds a checkpoint on the core thread",
        "snapshot_ops.persist_checkpoint(" not in open(os.path.join(_harness.ROOT, "loops/block_pipeline.py")).read())
T.done()

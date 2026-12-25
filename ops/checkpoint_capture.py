"""
The state checkpoint, built beside the node instead of inside it.

A checkpoint is every row of the consensus state (about 950,000 rows, 252 MB at height 814,000), read, hashed and
written. It used to be built by the core thread at the end of block N, in Python, sharing the interpreter lock with
every other thread of the node: on the relay each capture stopped the chain for 94 to 258 s, once per 1,000 blocks
(measured 2026-12-22 to 12-24, 21 captures in a row), and the node came back 15 to 40 blocks behind its peers.

Only ONE instant of that work has to happen between block N and block N+1: opening the read transaction. LMDB readers
see the database exactly as it was at that instant for as long as they stay open, whatever is committed meanwhile. So a
child process opens the database READ-ONLY, starts its transaction, says so, and the node goes on to the next block.

INVARIANTS
  * the core thread returns from capture() only after the child holds its view (or the child is dead): a block applied
    before that would be inside a checkpoint that names the block before it, and its hash would match no other node's;
  * the child never writes the database (it opens it read-only) and publishes with one rename, like the in-process path;
  * whoever drops checkpoints (rollback, re-anchor, purge) stops the running capture FIRST, through cancel_above():
    otherwise the child would publish a checkpoint of a reverted block after the drop;
  * after a child ends for any reason, reader_check() frees its slot: a killed reader keeps its slot, and every page
    freed since its snapshot stays unusable, so the database file would grow without end.
"""
from ops import faults
import json
import os
import select
import shutil
import subprocess
import sys
import threading
import time

READY = b"READY\n"
READY_TIMEOUT_S = 20          # starting the child takes 0.2 s; past this the node builds the checkpoint itself
_lock = threading.Lock()
_running = None               # {"proc", "height", "home"} while a child builds


def running_height():
    """The height of the checkpoint being built now, or None."""
    cur = _running
    return cur["height"] if cur is not None and cur["proc"].poll() is None else None


def _wait_ready(proc, timeout):
    """True once the child holds its read view; False when it died or stayed silent."""
    fd, got, end = proc.stdout.fileno(), b"", time.monotonic() + timeout
    poll = select.poll()      # not select(): the node holds more than 1,024 descriptors
    poll.register(fd, select.POLLIN | select.POLLHUP)
    while READY not in got:
        left = end - time.monotonic()
        if left <= 0 or not poll.poll(left * 1000):
            return False
        chunk = os.read(fd, 64)
        if not chunk:
            return False
        got += chunk
    return True


def _finish(entry, logger, started):
    """Wait for the child, report how it ended, release its reader slot."""
    global _running
    proc = entry["proc"]
    _out, err = proc.communicate()
    with _lock:
        if _running is entry:
            _running = None
    _release_reader(entry["home"])
    if entry.get("cancelled"):
        logger.warning(f"State checkpoint at height {entry['height']} stopped: its block was rolled back")
    elif proc.returncode == 0:
        logger.warning(f"State checkpoint captured at height {entry['height']} (rolling-node sync) in "
                       f"{time.monotonic() - started:.0f}s beside the node")
    else:
        why = (err or b"").decode(errors="replace").strip().splitlines()[-1:] or [f"exit {proc.returncode}"]
        logger.error(f"State checkpoint at height {entry['height']} failed (non-fatal): {why[0][:300]}")


def _release_reader(home):
    from ops import kv_ops
    try:
        kv_ops.get_env(home).reader_check()
    except Exception:
        faults.note()
        pass                  # the next capture checks again


def capture(height, block_hash, protocol, version, logger, home=None):
    """Checkpoint the state as it is NOW (state@height, called right after block `height` committed). Returns "started"
    when a child took it over, "built" when this process had to do it itself, "busy" when one is still running."""
    global _running
    from ops import snapshot_ops
    from ops.data_ops import get_home
    home = home or get_home()
    if running_height() is not None:
        logger.warning(f"State checkpoint at height {height} skipped: the one at {running_height()} is still being built")
        return "busy"
    started = time.monotonic()
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    proc = None
    try:
        proc = subprocess.Popen(
            [sys.executable, "-m", "ops.checkpoint_capture", json.dumps([home, int(height), block_hash, protocol, version])],
            cwd=root, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        ready = _wait_ready(proc, READY_TIMEOUT_S)
    except OSError as e:
        logger.warning(f"State checkpoint: no separate process ({e}); building it in the node")
        ready = False
    if ready:
        entry = {"proc": proc, "height": int(height), "home": home}
        with _lock:
            _running = entry
        threading.Thread(target=_finish, args=(entry, logger, started), name="checkpoint", daemon=True).start()
        return "started"
    if proc is not None:
        proc.kill()
        _out, err = proc.communicate()
        _release_reader(home)
        logger.warning("State checkpoint: the separate process did not start ("
                       f"{(err or b'').decode(errors='replace').strip()[-300:] or 'no answer'}); building it in the node")
    # A node with no checkpoint cannot serve a joiner, so a slow capture is better than none.
    snapshot_ops.persist_checkpoint(height=height, block_hash=block_hash, protocol=protocol, version=version, home=home)
    logger.warning(f"State checkpoint captured at height {height} (rolling-node sync) in "
                   f"{time.monotonic() - started:.0f}s inside the node")
    return "built"


def cancel_above(height):
    """Stop the capture of any block above `height` (-1 = any capture) and return only when it can publish no more.
    INVARIANT: call this BEFORE deleting checkpoints, never after."""
    with _lock:
        entry = _running
        if entry is None or entry["height"] <= int(height):
            return False
        entry["cancelled"] = True
    entry["proc"].kill()
    entry["proc"].wait()
    from ops import snapshot_ops
    shutil.rmtree(snapshot_ops._ckpt_path(entry["height"], entry["home"]) + ".tmp", ignore_errors=True)
    return True


def _child(request):
    # JSON keeps the types: `protocol` is hashed into the manifest, and 2 and "2" are two different hashes.
    home, height, block_hash, protocol, version = json.loads(request)
    from ops import kv_ops, snapshot_ops
    parent = os.getppid()
    env = kv_ops.open_read_only(home)
    with env.begin() as txn:
        txn.stat()                                  # the view is taken; everything after this sees state@height
        os.write(1, READY)
        os.nice(5)                                  # the chain goes first
        manifest, chunks = snapshot_ops.build_snapshot(height, block_hash, protocol, version, home=home, txn=txn)
    if os.getppid() != parent:                      # the node is gone: nobody is left to drop this on a rollback
        return 1
    snapshot_ops.write_checkpoint(height, manifest, chunks, home=home)
    return 0


if __name__ == "__main__":
    sys.exit(_child(sys.argv[1]))

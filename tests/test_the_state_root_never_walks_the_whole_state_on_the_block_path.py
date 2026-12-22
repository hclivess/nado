"""Once built, the state root is never computed by a full walk while a block waits: not every Nth root, and not when the
retention window moves at an epoch edge. The walk still checks it, on a thread of its own, and a difference is settled by
one inline walk before the root is used again. (2026-12-22: those walks had grown to 1.5-3.8 s and were 63 % of the
relay's core thread.)"""
import os
import sys
import tempfile
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-root-walk-")
os.environ.pop("NADO_ROOT_INC", None)

from ops import kv_ops, snapshot_ops as so   # noqa: E402

fails = 0


def check(name, ok, got=""):
    global fails
    fails += not ok
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  got {got}"))


walks = []                                    # the name of the thread each full walk ran on
real = so._walk_root_rows


def spy(home=None, snapshot=None):
    walks.append(threading.current_thread().name)
    return real(home, snapshot)


def truth():
    so._walk_root_rows = real
    try:
        return so._root_from_walk()
    finally:
        so._walk_root_rows = spy


def settle():
    end = time.time() + 20
    while so._check["running"] and time.time() < end:
        time.sleep(0.01)


so._walk_root_rows = spy
E = so.ROOT_RETENTION_EPOCHS
kv_ops.init_env()
for i in range(200):
    kv_ops.put_account(f"a{i}", {"balance": i + 1})
so.l1_state_root()
check("the first root is built by one walk", len(walks) == 1, walks)

walks.clear()
ok = True
for e in range(E + 40):                       # every step is an epoch edge once the window is full
    with kv_ops.write_txn():
        kv_ops.meta_set_int(f"epochw:{e}", e)
        kv_ops.attestation_put(e, "v1", "h" * 64)
        kv_ops.recert_put(f"a{e % 7}", e)
        kv_ops.settlement_put("ns", e * 60, "v1", "r" * 64)
        kv_ops.put_account(f"n{e}", {"balance": 1})
    ok = ok and so.l1_state_root() == truth()
check("the root equals the walk across 40 moves of the retention window", ok)
check("and none of those roots walked the state", walks == [], walks)

walks.clear()
kv_ops.meta_del(f"epochw:{E + 39}")           # a rollback over an epoch edge: rows come back into the window
check("a window that moves BACK gives the walk's root", so.l1_state_root() == truth())
check("by rebuilding once", len(walks) == 1, walks)

# ---- the background check
walks.clear()
so._check["last"] = time.monotonic() - so.ROOT_CHECK_EVERY_S - 1
kv_ops.put_account("a1", {"balance": 77})
root = so.l1_state_root()
kv_ops.put_account("a2", {"balance": 78})     # a later block must not move the snapshot being checked
settle()
check("a due check runs on its own thread, not the caller's", walks == ["root-check"], walks)
check("and a correct root is not suspected", so._check["suspect"] is False)
so.l1_state_root()
check("the next check waits for its interval", walks == ["root-check"], walks)

walks.clear()
before = so._inc_stats["mismatch"]
k0 = so._inc["keys"]["accounts"][0]
so._inc["leaves"]["accounts"][k0] = [b"\0" * 32]
so._inc["flat"]["accounts"] = None
so._check["last"] = time.monotonic() - so.ROOT_CHECK_EVERY_S - 1
kv_ops.put_account("a3", {"balance": 79})
so.l1_state_root()
settle()
check("a corrupted structure is found by the background check", so._check["suspect"] is True)
kv_ops.put_account("a4", {"balance": 80})
check("the next root is the walk's", so.l1_state_root() == truth())
check("the mismatch is counted once", so._inc_stats["mismatch"] == before + 1, so._inc_stats["mismatch"])
kv_ops.put_account("a5", {"balance": 81})
check("and the rebuilt structure is right again", so.l1_state_root() == truth() and not so._check["suspect"])

# ---- a check that cannot start costs the block nothing, and is tried again
real_thread, real_env = threading.Thread, kv_ops.get_env


class NoThread:
    def __init__(self, *a, **kw):
        pass

    def start(self):
        raise RuntimeError("can't start new thread")


class NoReader:
    """The environment with every reader slot taken, for the check only (the root's own reads come first)."""
    def begin(self, *a, **kw):
        raise RuntimeError("MDB_READERS_FULL")


def no_thread():
    threading.Thread = NoThread


def no_reader():
    real_check = so._check_in_background

    def check_without_reader(home, root):
        kv_ops.get_env = lambda *a, **kw: NoReader()
        try:
            real_check(home, root)
        finally:
            kv_ops.get_env, so._check_in_background = real_env, real_check
    so._check_in_background = check_without_reader


for n, (what, block) in enumerate((("thread", no_thread), ("reader slot", no_reader))):
    so._check["last"] = time.monotonic() - so.ROOT_CHECK_EVERY_S - 1
    kv_ops.put_account("a1", {"balance": 90 + n})
    block()
    try:
        got = so.l1_state_root()
    except Exception as e:
        got = repr(e)
    finally:
        threading.Thread = real_thread
    check(f"no {what} for the check: the root is still answered", got == truth(), got)
    check(f"no {what} for the check: the next one may run", so._check["running"] is False)
walks.clear()
so._check["last"] = time.monotonic() - so.ROOT_CHECK_EVERY_S - 1
kv_ops.put_account("a1", {"balance": 95})
so.l1_state_root()
settle()
check("and it does", walks == ["root-check"], walks)

# ---- an error half way through an update never leaves a stale structure behind
real_leaves = so._inc_leaves_for
so._inc_leaves_for = lambda *a: 1 / 0
kv_ops.put_account("a6", {"balance": 82})
check("an error in the fast path still answers with the walk's root", so.l1_state_root() == truth())
so._inc_leaves_for = real_leaves
kv_ops.put_account("a7", {"balance": 83})
check("and the write it had already taken is not lost", so.l1_state_root() == truth())

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)

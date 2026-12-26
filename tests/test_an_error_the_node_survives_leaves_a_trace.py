"""A best-effort step that fails must not stop the node, and must not fail unseen: ops/faults.py records it, /status and
/exec/root show the record, and no new handler that swallows every exception in silence can be added unnoticed."""
import _harness
HOME = _harness.isolate("nado-test-faults-")
import ast
import os
import threading

from ops import faults, kv_ops

T = _harness.Report()
ROOT = str(_harness.ROOT)


class Log:
    def __init__(self): self.lines = []
    def warning(self, m): self.lines.append(m)


log = Log()
faults.use_logger(log)


def fail(msg="secret-address", kind=ValueError, expected=()):
    try:
        raise kind(msg)
    except Exception:
        faults.note(expected=expected)


for _ in range(5):
    fail()
row = faults.report()
T.check("five failures at one place are one row with the count", len(row) == 1 and row[0]["n"] == 5, str(row))
T.check("the row names file, function and type", row[0]["where"] == "tests/" + os.path.basename(__file__) + ":fail:ValueError", str(row))
T.check("the public row never carries the message", "secret" not in str(row))
T.check("the log has the message once, not five times", len(log.lines) == 1 and "secret-address" in log.lines[0], str(log.lines))
faults._places[row[0]["where"]]["logged"] -= faults.LOG_EVERY_S
fail()
T.check("an hour later the same place is logged again, with its count", len(log.lines) == 2 and "6x" in log.lines[1], str(log.lines))

faults.reset()
fail(kind=FileNotFoundError, expected=(FileNotFoundError,))
faults.note()
T.check("a type that is normal there, and a call outside a handler, record nothing", faults.report() == [])


class Broken:
    def warning(self, m): raise RuntimeError("disk full")


faults.use_logger(Broken())
try:
    fail(); ok = True
except Exception:
    ok = False
T.check("a logger that itself fails does not reach the caller", ok)
faults.use_logger(log)

faults.reset()
for i in range(faults.MAX_PLACES + 50):
    ns = {"faults": faults}
    exec(f"def f{i}():\n try: raise KeyError(1)\n except Exception: faults.note()\nf{i}()", ns)
T.check("the table is bounded", len(faults._places) <= faults.MAX_PLACES, str(len(faults._places)))
T.check("the report is short", len(faults.report()) == 20)

faults.reset()
ts = [threading.Thread(target=lambda: [fail() for _ in range(200)]) for _ in range(8)]
[t.start() for t in ts]; [t.join() for t in ts]
T.check("no count is lost between threads", faults.report()[0]["n"] == 1600, str(faults.report()))

# A real place: a listener that raises on every commit used to be invisible.
faults.reset()
heard = []
saved = list(kv_ops._root_listeners)
kv_ops._root_listeners[:] = [lambda *a: 1 / 0, lambda *a: heard.append(a)]
try:
    kv_ops._publish_commit(type("Txn", (), {"touched": {}, "dropped": set()})(), 1)
finally:
    kv_ops._root_listeners[:] = saved
r = faults.report()
T.check("a commit listener that raises is on record, and the next listener still hears the commit",
        len(heard) == 1 and r and r[0]["where"] == "ops/kv_ops.py:_publish_commit:ZeroDivisionError", str(r))

# A damaged peer table reads as empty: the node then knows only its seeds, and nothing said why.
from ops import peer_ops, self_update
os.makedirs(os.path.dirname(peer_ops._peers_path()), exist_ok=True)
faults.reset()
with open(peer_ops._peers_path(), "w") as f:
    f.write('{"cut off')
T.check("a damaged peer table is empty, and on record", peer_ops._load_peers() == {} and
        [x["where"] for x in faults.report()] == ["ops/peer_ops.py:_load_peers:JSONDecodeError"], str(faults.report()))
os.remove(peer_ops._peers_path())

# What git answers in the normal course of things is not a fault; our own mistake in the same place is.
real = self_update._git
try:
    def dirty(*a, **k): raise self_update.GitError("git diff: exit 1")
    def broken(*a, **k): raise TypeError("ours")
    faults.reset(); self_update._git = dirty
    T.check("a changed file is not a fault", self_update.working_tree_dirty() is True and faults.report() == [])
    self_update._git = broken
    T.check("an unexpected error still reads as changed, and is on record",
            self_update.working_tree_dirty() is True and len(faults.report()) == 1, str(faults.report()))
    # A peer naming a commit we have not fetched is the ordinary way news of an update arrives.
    started = []
    thread = self_update.threading.Thread
    self_update.threading.Thread = lambda **k: type("T", (), {"start": lambda self: started.append(k["name"])})()
    faults.reset(); self_update._git = dirty
    try:
        self_update.peer_hint("deadbeefcafe")
    finally:
        self_update.threading.Thread = thread
        self_update._wave_pending = False
    T.check("a hint of an unknown commit starts a check and is no fault",
            started == ["peer_hint_update"] and faults.report() == [], f"{started} {faults.report()}")
finally:
    self_update._git = real

# A block hash the exec node could not keep makes its contracts read BLOCKHASH differently from every other node's.
from execnode.state import ExecState
ring = type("S", (), {"blockhash_floor": None, "block_hashes": {}})()
faults.reset()
ExecState.record_block_hash(ring, 7, "ab")
T.check("a block hash that is kept is no fault", ring.block_hashes == {7: 0xab} and faults.report() == [])
ExecState.record_block_hash(ring, 8, "not hex")
T.check("a block hash that could not be kept is on record, and pins nothing", ring.block_hashes == {7: 0xab} and
        [x["where"] for x in faults.report()] == ["execnode/state.py:record_block_hash:ValueError"], str(faults.report()))

node, ex = open(f"{ROOT}/nado.py").read(), open(f"{ROOT}/execnode/execnode.py").read()
T.check("/status shows the record", '"faults": faults.report()' in node and "faults.use_logger(logger)" in node)
T.check("the exec node shows its own", '"faults": faults.report()' in ex)


def silent(path):
    """Handlers for every exception whose body only passes, continues or returns a value that does not name the error."""
    n = 0
    for t in ast.walk(ast.parse(open(path).read())):
        if not isinstance(t, ast.Try):
            continue
        for h in t.handlers:
            broad = h.type is None or getattr(h.type, "id", "") in ("Exception", "BaseException")
            only = all(isinstance(b, (ast.Pass, ast.Continue, ast.Return)) for b in h.body)
            named = h.name and any(isinstance(x, ast.Name) and x.id == h.name for b in h.body for x in ast.walk(b))
            n += bool(broad and only and not named)
    return n


# INVARIANT: these numbers only go DOWN. A new `except Exception: pass` in these files calls faults.note(), or catches the
# type it expects. (311 places in the core swallowed errors in silence when this was written, 2026-12-25.)
CEILING = {
    "nado.py": 10,
    "memserver.py": 0,
    "loops/__init__.py": 0,
    "loops/block_pipeline.py": 0,
    "loops/chain_recovery.py": 0,
    "loops/consensus_loop.py": 0,
    "loops/core_loop.py": 2,
    "loops/history_duties.py": 0,
    "loops/message_loop.py": 0,
    "loops/pass_loop.py": 0,
    "loops/peer_loop.py": 1,
    "loops/tpm_duties.py": 1,
    "loops/validator_duties.py": 1,
    "ops/block_ops.py": 2,
    "ops/checkpoint_capture.py": 0,
    "ops/dex_prices.py": 1,
    "ops/kv_ops.py": 1,
    "ops/node_attest.py": 3,
    "ops/peer_ops.py": 10,
    "ops/self_update.py": 4,
    "ops/snapshot_ops.py": 2,
    "ops/transaction_ops.py": 4,
    "execnode/execnode.py": 6,
    "execnode/state.py": 5,
}
for f, most in CEILING.items():
    n = silent(f"{ROOT}/{f}")
    T.check(f"{f}: no new handler swallows errors in silence", n <= most, f"{n} silent handlers, at most {most}")
    T.check(f"{f}: its ceiling is not left loose", n == most, f"now {n}: lower CEILING from {most}")
T.done()

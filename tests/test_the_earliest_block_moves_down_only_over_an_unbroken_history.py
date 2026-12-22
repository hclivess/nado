"""While an archive refills in the background, the core loop moves the earliest block down exactly as far as the bodies on
disk are unbroken, never past a hole, and stops looking when the fill is over (history_duties._maybe_advance_earliest)."""
import _harness
HOME = _harness.isolate("nado-test-earliest-")
import logging
from types import SimpleNamespace

import loops.history_duties as HD
from ops import block_ops

t = _harness.Report()
log = logging.getLogger("t")
log.disabled = True
bodies, saved, looked = set(), [], []


def by_number(h):
    looked.append(h)
    return f"h{h}" if h >= 0 else None


HD.kv_ops = SimpleNamespace(hash_by_number=by_number, block_loc_get=lambda bh: (0, 0) if int(bh[1:]) in bodies else None)
HD.set_earliest_block_info = lambda earliest_block, logger: saved.append(earliest_block["block_number"])
block_ops.get_block_number = lambda h: {"block_number": h, "block_hash": f"h{h}"}

cls = [c for c in vars(HD).values() if isinstance(c, type) and "_maybe_advance_earliest" in vars(c)][0]
n = cls.__new__(cls)
n.logger = log
n.memserver = SimpleNamespace(earliest_block={"block_number": 100, "block_hash": "h100"})
at = lambda: n.memserver.earliest_block["block_number"]

bodies.update(range(90, 101))
n._maybe_advance_earliest()
t.check("without a fill nothing is read", looked == [] and at() == 100)

n._deep_fill_progress = {"done": False}
n._maybe_advance_earliest()
t.check("it moves to the bottom of what is there, in memory and on disk", at() == 90 and saved == [90], (at(), saved))

bodies.update(range(80, 89))                       # 89 is missing
n._maybe_advance_earliest()
t.check("a hole stops it", at() == 90 and saved == [90], (at(), saved))

bodies.add(89)
n._deep_fill_progress["done"] = True
n._maybe_advance_earliest()
t.check("the last landing is taken before the fill is forgotten", at() == 80 and n._deep_fill_progress is None, at())

bodies.update(range(0, 80))
n._deep_fill_progress = {"done": False}
n._maybe_advance_earliest()
t.check("it reaches genesis and no further", at() == 0 and min(looked) == 0, (at(), min(looked)))
looked.clear()
n._deep_fill_progress = {"done": True}
n._maybe_advance_earliest()
t.check("at genesis a finished fill is forgotten without a read", looked == [] and n._deep_fill_progress is None)

n.memserver.earliest_block = {"block_number": 5, "block_hash": "h5"}
n._deep_fill_progress = {"done": False}
HD.kv_ops.hash_by_number = lambda h: 1 / 0
n._maybe_advance_earliest()
t.check("a failed lookup changes nothing and does not stop the core loop", at() == 5)
t.done("ALL PASS — the earliest block follows an unbroken history")

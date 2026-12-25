"""A STATE DATABASE THAT REACHES ITS CEILING GROWS, AND THE NEXT WRITE LANDS. LMDB reports a full map from the put that
needs a page, in the middle of a block. Until 2026-12-25 only `begin` and `commit` were watched, so a node whose file
filled its map would have refused every block from then on, on every node at about the same height."""
import _harness
HOME = _harness.isolate("nado-test-mapfull-")
import os

import lmdb

from ops import kv_ops

T = _harness.Report()
MB = 1 << 20
kv_ops.MAP_SIZE = MB
os.makedirs(kv_ops.env_path(), exist_ok=True)
kv_ops.init_env()


def size():
    return kv_ops.get_env().info()["map_size"]


def put(txn, tag, n):
    for i in range(n):
        txn.put(b"%s%d" % (tag, i), b"x" * 1000, db=kv_ops._dbs()["meta"])


def rows(tag):
    with kv_ops.get_env().begin(db=kv_ops._dbs()["meta"]) as t:
        return sum(1 for k, _ in t.cursor() if k.startswith(tag))


def attempts(write, limit=8):
    """How many tries `write` needs, every refusal being a full map; None when it never lands."""
    for i in range(1, limit + 1):
        try:
            write()
            return i
        except Exception as e:
            assert isinstance(e, lmdb.MapFullError) or isinstance(e.__cause__, lmdb.MapFullError), repr(e)
    return None


def a_block(tag, n, wrap=False):
    def write():
        with kv_ops.write_txn() as txn:
            try:
                put(txn, tag, n)
            except lmdb.MapFullError as e:
                if wrap:
                    raise ValueError("block refused") from e
                raise
    return write


with kv_ops.write_txn() as txn:
    put(txn, b"old", 100)
T.check("a small write leaves the ceiling alone", size() == MB, str(size()))

n = attempts(a_block(b"blk", 1500))
T.check("a block that fills the map lands after the map grew", n is not None and n > 1 and size() >= 2 * MB, f"{n} {size()}")
T.check("the refused attempts left nothing and the older rows are there", (rows(b"blk"), rows(b"old")) == (1500, 100))

n = attempts(a_block(b"wrp", 6000, wrap=True))
T.check("so does one whose caller re-raised the full map as its own error", n is not None and n > 1, str(n))

heard = []
kv_ops.register_root_listener(lambda touched, dropped, gen: heard.append(touched))
with kv_ops.write_txn() as txn:
    txn.put(b"m", b"1", db=kv_ops._dbs()["meta"])
    txn.put(b"a", b"1", db=kv_ops._dbs()["accounts"])
T.check("after a growth the state root still hears each write under its own table",
        heard == [{("meta", b"m"), ("accounts", b"a")}], str(heard)[:120])

before = size()
n = attempts(lambda: kv_ops._write(lambda txn: put(txn, b"one", 12000)))
T.check("and a write outside any block", n is not None and n > 1 and size() > before and rows(b"one") == 12000, str(n))

before = size()
try:
    with kv_ops.write_txn() as txn:
        put(txn, b"bad", 1)
        raise ValueError("an ordinary refusal")
except ValueError:
    pass
T.check("an ordinary refusal voids the write and grows nothing", rows(b"bad") == 0 and size() == before)

used = os.path.getsize(os.path.join(kv_ops.env_path(), "data.mdb"))
kv_ops.close_all()
kv_ops.init_env()
T.check("a restarted node opens with room above the file, not at the old ceiling", used > MB and size() >= 2 * used, f"{used} {size()}")
T.check("and writes at once", attempts(a_block(b"new", 1000)) == 1)
T.done()

"""The exec node gets a proof's bytes as long as ONE reachable source holds them, whatever the others answer.

A fetch that keeps failing past the exec DA deadline makes the node refuse an operation the others applied, and its state
parts from theirs. The first peer's manifest used to be kept for the whole search and shards were taken unchecked.

Run: python3 tests/test_no_peer_can_spoil_the_exec_nodes_da_fetch.py
"""
import asyncio
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
import json

import _harness
HOME = _harness.isolate("nado-test-exda-")
os.environ["HOME"] = HOME
os.environ["NADO_EXEC_STATE"] = os.path.join(HOME, "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(HOME, "exec_da")
sys.path.insert(0, _harness.ROOT)

import aiohttp                                                           # noqa: E402
from execnode import execnode as EN                                      # noqa: E402
from ops import da                                                       # noqa: E402

T = _harness.Report()
BLOB = json.dumps(list(range(3000))).encode()
MAN = da.encode(BLOB, 4, 8)
C = MAN["commitment"]
META = {f: MAN[f] for f in ("commitment", "k", "n", "stripes", "length")}
OTHER = da.encode(b"another blob entirely" * 200, 4, 8)


def shard(man, i):
    from ops.da_store import DaStore
    s = DaStore(os.path.join(HOME, "src_" + man["commitment"][:8]))
    if s.meta(man["commitment"]) is None:
        s.put(BLOB if man is MAN else b"another blob entirely" * 200, 4, 8)
    sh, proof = s.shard(man["commitment"], i)
    return {"index": i, "shard": sh.hex(), "proof": proof}


def server(meta, shard_of):
    asked = []

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            u = urlparse(self.path)
            asked.append(u.path)
            obj = meta if u.path == "/da/meta" else shard_of(int(parse_qs(u.query)["i"][0]))
            body = obj if isinstance(obj, bytes) else json.dumps(obj).encode()
            self.send_response(404 if obj is None else 200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
    s = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{s.server_port}", asked


def fetch(*sources):
    async def _sources(_session):
        return [u for u, _a in sources]

    async def go():
        async with aiohttp.ClientSession() as s:
            return await EN.da_fetch(s, C)
    EN._da_sources = _sources
    EN.DA.delete(C) if hasattr(EN.DA, "delete") else EN.DA.prune(C)
    return asyncio.run(go())


def honest(only=range(8)):
    return server(META, lambda i: shard(MAN, i) if i in only else None)


T.check("one honest source is enough", fetch(honest()) == BLOB)
T.check("and it is kept, to be served on", EN.DA.get(C) == BLOB)
T.check("k shards are enough", fetch(honest(range(4))) == BLOB)
T.check("parity shards are enough", fetch(honest(range(4, 8))) == BLOB)
T.check("two sources that hold half each are enough", fetch(honest((0, 1)), honest((5, 6))) == BLOB)

garbage = {"shard": "00" * 40, "proof": []}
liars = {
    "a manifest with a shorter length": server(dict(META, length=5), lambda i: shard(MAN, i)),
    "a manifest of another shape": server(dict(META, k=1, n=1), lambda i: garbage),
    "a manifest with an endless n": server(dict(META, n=10 ** 9), lambda i: garbage),
    "shards that are garbage": server(META, lambda i: garbage),
    "another blob's shards": server(META, lambda i: shard(OTHER, i)),
    "shards that are not JSON": server(META, lambda i: b"<html>"),
    "a manifest that is not JSON": server(b"<html>", lambda i: garbage),
    "a manifest that is a list": server([1], lambda i: garbage),
    "nothing at all": server(None, lambda i: None),
}
for name, src in liars.items():
    T.check(f"{name}, asked first, does not hide the honest one", fetch(src, honest()) == BLOB)
    T.check(f"{name}, alone, gives no bytes", fetch(src) is None)
T.check("all of them before the honest one", fetch(*liars.values(), honest()) == BLOB)
bad = server(META, lambda i: garbage)
fetch(bad)
T.check("a source with bad shards is left after a few", bad[1].count("/da/shard") == EN.DA_SOURCE_STRIKES, str(len(bad[1])))
T.done()

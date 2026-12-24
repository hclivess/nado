"""What a node takes from a peer it has no reason to trust: a status is read whole, small, well typed and from the address that
was dialled or not at all (ops/peer_ops.get_remote_status); a broken peer list costs that peer, never the pass
(get_list_of_peers); a purged peer leaves every pool that votes (loops/peer_loop.purge_peers); and our own interface
addresses are known, so none of them comes back as a peer (_local_global_ips)."""
import _harness
HOME = _harness.isolate("nado-test-peeranswer-")
import asyncio
import json
import logging
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import zstandard

import loops.peer_loop as PL
from ops import codec, peer_ops
from ops.net_ops import MAX_CONTROL_BODY

t = _harness.Report()
log = logging.getLogger("t")
log.disabled = True
answers, asked = {}, []


class Peer(BaseHTTPRequestHandler):
    def do_GET(self):
        asked.append(self.path)
        code, body, headers = answers.get(self.path.split("?")[0], (404, b"", {}))
        self.send_response(code)
        for k, v in headers.items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except OSError:
            pass                                   # the reader hung up at its cap

    def log_message(self, *_):
        pass


srv = ThreadingHTTPServer(("127.0.0.1", 0), Peer)
srv.daemon_threads = True
threading.Thread(target=srv.serve_forever, daemon=True).start()
port = srv.server_address[1]
peer_ops.get_port = lambda: port
pack = lambda o: zstandard.compress(codec.pack(o))


def status(obj=None, code=200, body=None, headers=None):
    answers["/status"] = (code, pack(obj) if body is None else body, headers or {})
    return asyncio.run(peer_ops.get_remote_status("127.0.0.1", log))


GOOD = {"latest_block_height": 7, "latest_block_hash": "ab" * 32, "latest_block_weight": 70}
t.check("an honest status arrives as sent", status(GOOD) == GOOD)
t.check("a weight that is not a number is refused", status({**GOOD, "latest_block_weight": "70"}) is False)
t.check("a hash that is not hex is refused", status({**GOOD, "latest_block_hash": "<b>"}) is False)
t.check("an answer that is no status at all is refused", status([1, 2]) is False and status(body=b"not zstd") is False)
t.check("an error page is refused", status(GOOD, code=500) is False)
t.check("a small body that unpacks past the cap is refused", status({"x": "a" * (MAX_CONTROL_BODY + 1)}) is False)
answers["/elsewhere"] = (200, pack(GOOD), {})
asked.clear()
t.check("a redirect is not followed", status(GOOD, code=302, headers={"Location": f"http://127.0.0.1:{port}/elsewhere"}) is False
        and not any("elsewhere" in a for a in asked), asked)

fails = []
answers["/peers"] = (200, pack(["1.2.3.4", "5.6.7.8"]), {})
t.check("peers of peers", sorted(peer_ops.get_list_of_peers(["127.0.0.1"], port, fails, log)) == ["1.2.3.4", "5.6.7.8"] and not fails)
answers["/peers"] = (200, pack(9), {})
t.check("a peer list that is a number adds nobody and stops nothing", peer_ops.get_list_of_peers(["127.0.0.1"], port, fails, log) == [])
answers["/peers"] = (200, b"junk", {})
t.check("a peer whose list cannot be read is queued for removal",
        peer_ops.get_list_of_peers(["127.0.0.1"], port, fails, log) == [] and fails == ["127.0.0.1"], fails)
srv.shutdown()

cls = [c for c in vars(PL).values() if isinstance(c, type) and "purge_peers" in vars(c)][0]
n = cls.__new__(cls)
POOLS = ("status_pool", "transaction_hash_pool", "block_hash_pool", "upcoming_block_hash_pool")
n.consensus = SimpleNamespace(**{p: {"a": 1, "b": 2, "c": 3} for p in POOLS})
n.memserver = SimpleNamespace(peers=[], purge_peers_list=["a", "b", "a"])
dropped = []


def disconnect(ip):
    dropped.append(ip)
    if len(dropped) == 1:
        n.memserver.purge_peers_list.append("late")     # another thread bans a peer meanwhile


n.disconnect_peer = disconnect
n.purge_peers()
t.check("every queued peer goes once, out of every pool that votes",
        sorted(dropped) == ["a", "b"] and all(getattr(n.consensus, p) == {"c": 3} for p in POOLS), dropped)
t.check("a peer queued meanwhile waits for the next pass", n.memserver.purge_peers_list == ["late"])

iface = [{"addr_info": [{"scope": "global", "local": "9.9.9.9"}, {"scope": "host", "local": "127.0.0.1"}, {"scope": "global"}]},
         {}, {"addr_info": [{"scope": "global", "local": "2001:db8::5"}, {"scope": "link", "local": "fe80::1"}]}]
runs, real = [], subprocess.run
subprocess.run = lambda *a, **kw: runs.append(a) or SimpleNamespace(stdout=json.dumps(iface))
try:
    peer_ops._local_ips_cache["v"] = None
    first = peer_ops._local_global_ips()
    t.check("our own public addresses, v4 and v6, read once",
            first == {"9.9.9.9", "2001:db8::5"} and peer_ops._local_global_ips() is first and len(runs) == 1, (first, len(runs)))

    def missing(*a, **kw):
        raise FileNotFoundError("ip")
    subprocess.run = missing
    peer_ops._local_ips_cache["v"] = None
    t.check("a machine without the `ip` tool knows none and carries on", peer_ops._local_global_ips() == frozenset())
finally:
    subprocess.run = real
t.done("ALL PASS — a peer's answer is bounded, checked and taken only from the peer")

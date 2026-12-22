"""The peer list (loops/peer_loop): peers of peers join within the limit and the subnet cap, our own addresses never do and
are taken out where they slipped in, a dropped peer keeps the time it was dropped at, and we announce ourselves once."""
import _harness
HOME = _harness.isolate("nado-test-peerlist-")
import logging
import os
from types import SimpleNamespace

os.environ.pop("NADO_TESTNET", None)          # the suite runner sets it, and a loopback testnet waives the subnet cap
import loops.peer_loop as PL
from ops import peer_http
from ops.peer_ops import MAX_PEERS_PER_SUBNET

t = _harness.Report()
ME, ME_TOO = "8.8.4.4", "2001:4860::1"
offered, now = [], [1000]
PL.get_list_of_peers = lambda **kw: list(offered)
PL.check_save_peers = lambda **kw: {"success": [], "fails": []}
PL.own_ips = lambda: {ME, ME_TOO}
PL.check_ip = lambda ip: ip != "not-an-address"
PL.get_timestamp_seconds = lambda: now[0]


def client(peers=(), limit=100, unreachable=None):
    c = PL.PeerClient.__new__(PL.PeerClient)
    c.logger = logging.getLogger("t")
    c.logger.disabled = True
    c.memserver = SimpleNamespace(ip=ME, port=9173, peers=list(peers), peer_limit=limit, unreachable=dict(unreachable or {}),
                                  purge_peers_list=[], peer_buffer=[])
    c.consensus = SimpleNamespace(status_pool={}, transaction_hash_pool={}, block_hash_pool={}, upcoming_block_hash_pool={})
    return c


c = client(["1.1.1.1"], unreachable={"4.4.4.4": 5})
offered[:] = ["1.1.1.1", "2.2.2.2", ME, ME_TOO, "not-an-address", "4.4.4.4", "2.2.2.2"]
c.sniff_peers_and_producers()
t.check("a new peer joins once; ours, malformed and benched addresses do not", c.memserver.peers == ["1.1.1.1", "2.2.2.2"], c.memserver.peers)

c = client([ME, "1.1.1.1", ME_TOO])
for pool in (c.consensus.status_pool, c.consensus.transaction_hash_pool, c.consensus.block_hash_pool):
    pool.update({ME_TOO: "x", "1.1.1.1": "y"})
offered[:] = []
c.sniff_peers_and_producers()
t.check("our own address leaves the dial set under every name it has", c.memserver.peers == ["1.1.1.1"], c.memserver.peers)
t.check("and every pool that fork choice reads",
        all(list(p) == ["1.1.1.1"] for p in (c.consensus.status_pool, c.consensus.transaction_hash_pool, c.consensus.block_hash_pool)))

c = client(limit=3)
offered[:] = [f"{n}.1.1.1" for n in range(11, 20)]
c.sniff_peers_and_producers()
t.check("the list stops at peer_limit", len(c.memserver.peers) == 3, c.memserver.peers)
c = client()
offered[:] = [f"77.7.{n}.1" for n in range(MAX_PEERS_PER_SUBNET + 5)] + ["78.7.0.1"]
c.sniff_peers_and_producers()
t.check("one network fills its share and no more, others still join",
        len(c.memserver.peers) == MAX_PEERS_PER_SUBNET + 1 and "78.7.0.1" in c.memserver.peers, c.memserver.peers)

c = client(["1.1.1.1", "2.2.2.2"])
c.disconnect_peer("1.1.1.1")
now[0] = 2000
c.disconnect_peer("1.1.1.1")
t.check("a dropped peer leaves the dial set and keeps the time it was first dropped",
        c.memserver.peers == ["2.2.2.2"] and c.memserver.unreachable == {"1.1.1.1": 1000}, c.memserver.unreachable)

asked = []


def opened(peer, port, path, **k):
    asked.append(f"//{peer}:{port}{path}")
    raise OSError("down")


real, peer_http.ask = peer_http.ask, opened
try:
    c = client([f"{n}.1.1.1" for n in range(11, 41)] + [ME])
    c.memserver.peers.insert(0, ME)
    c._announce_self_to_new_peers()
    first = list(asked)
    c._announce_self_to_new_peers()
    c.memserver.peers.insert(0, "99.1.1.1")
    c._announce_self_to_new_peers()
finally:
    peer_http.ask = real
t.check("we announce ourselves to linked peers, never to ourselves, at most 20 a pass",
        0 < len(first) <= 20 and all(f"announce_peer?ip={ME}" in u for u in first) and not any(f"//{ME}:" in u for u in first), len(first))
t.check("each peer hears it once, even one that did not answer; a new peer hears it next pass",
        len(asked) == len(first) + 1 and "//99.1.1.1:" in asked[-1], asked[len(first):])
t.done("ALL PASS — the peer list holds others only, within its limits")

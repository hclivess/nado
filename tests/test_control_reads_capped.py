"""Peer CONTROL messages are read under a control-sized cap, not the 200 MiB body cap (audit 2026-09-25, MEDIUM).

/status, /peers, /transaction_ids and /next_block_txids are kilobytes (measured 2026-09-27: 6.5 KB, 215 B, 252 B,
307 B) but were read — and zstd-decompressed — under MAX_PEER_BODY (~200 MiB), so any peer could make every status
pass buffer that much per request. Pins: MAX_CONTROL_BODY is small and below MAX_PEER_BODY; each control reader in
compounder.py and peer_ops' status fetch caps BOTH the read and the decompression at it; and the readers that carry
real payloads (tx bodies, blocks, snapshots) keep MAX_PEER_BODY, so nothing honest is clipped.
Each reader is run against a stand-in for the peer client that records the limit it asked for.

Run: python3 tests/test_control_reads_capped.py
"""
import asyncio

import _harness
HOME = _harness.isolate("nado-test-caps-")
T = _harness.Report()

import compounder
from ops import net_ops, peer_http, peer_ops

T.check("MAX_CONTROL_BODY is a small fixed size", 0 < net_ops.MAX_CONTROL_BODY <= 16 << 20 < net_ops.MAX_PEER_BODY)

READ, UNPACKED = [], []


async def recording_fetch(peer, port, path, *, cap, **kw):
    READ.append(cap)
    return 200, b"x"


def recording_unpack(body, cap=net_ops.MAX_PEER_BODY):
    UNPACKED.append(cap)
    return []


class Log:
    def error(self, *a): pass
    info = warning = debug = error


def limits(coro):
    READ.clear(), UNPACKED.clear()
    asyncio.run(coro)
    return READ + UNPACKED


peer_http.fetch = recording_fetch
compounder.unpack_zstd_peer = peer_ops.unpack_zstd_peer = recording_unpack
sem, a = asyncio.Semaphore(5), ("203.0.113.1", 9173)
CONTROL = net_ops.MAX_CONTROL_BODY
for name, coro, n in (
        ("the peer list", compounder.get_list_of("peers", *a, [], Log(), sem, "zstd"), 2),
        ("the tx-id list", compounder.get_tx_ids_of(*a, Log(), [], sem), 2),
        ("the next block's tx ids", compounder.get_next_block_txids_of(*a, Log(), sem), 1),
        ("the status of the pool", compounder.get_status(*a, Log(), [], sem, "zstd"), 2),
        ("one peer's status", peer_ops.get_remote_status(a[0], Log()), 2)):
    got = limits(coro)
    T.check(f"{name}: read and decompressed under the control limit", got == [CONTROL] * n, got)
got = limits(compounder.post_txs_by_id(*a, ["00"], Log(), [], sem))
T.check("transaction bodies keep the body limit", got == [net_ops.MAX_PEER_BODY] * 2, got)
ASKED = []
peer_http.ask = lambda peer, port, path, *, cap, timeout=5: ASKED.append(cap) or b"{}"
peer_ops.probe_block_hash(a[0], 7)
T.check("one block asked of a peer keeps the body limit (a block may carry an inline proof)",
        ASKED == [net_ops.MAX_PEER_BODY], ASKED)
T.done("ALL PASS — control messages are read under a control-sized cap")

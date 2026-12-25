"""A donor's manifest cannot raise the read cap of one chunk by cancelling it out with a negative size on another.

The per-chunk sizes are not covered by the manifest's own hash, so only the check before the download bounds them.

Run: python3 tests/test_a_snapshot_chunk_never_asks_for_more_than_the_whole_snapshot_may_weigh.py
"""
import asyncio
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-chunkcap-")
sys.path.insert(0, _harness.ROOT)

from ops import net_ops, peer_http, snapshot_ops as S       # noqa: E402

T = _harness.Report()
caps = []


def ask(sizes):
    """what fetch_snapshot returns for a donor declaring these chunk sizes; the caps it dialled with land in `caps`"""
    manifest = {"snapshot_height": 1000, "state_root": "r", "state_digest": "d", "block_hash": "b", "protocol": 1,
                "entry_count": len(sizes), "chunk_count": len(sizes),
                "chunks": [{"id": i, "rows": 1, "sha256": "", "bytes": n} for i, n in enumerate(sizes)]}
    manifest["snapshot_hash"] = S.manifest_hash(manifest)
    caps.clear()

    async def fetch(target, port, path, *, cap, timeout=5, **_):
        if "manifest" in path:
            return 200, b"manifest"
        caps.append(cap)
        return 200, b"x"
    real = peer_http.fetch, net_ops.unpack_zstd_peer
    peer_http.fetch, net_ops.unpack_zstd_peer = fetch, lambda _body: manifest
    try:
        return asyncio.run(S.fetch_snapshot("8.8.8.8", 9173))
    finally:
        peer_http.fetch, net_ops.unpack_zstd_peer = real


m, chunks = ask([10, 20])
T.check("an honest manifest is downloaded, each chunk capped at its own size", m is not None and chunks == [b"x"] * 2
        and sorted(caps) == [10, 20], f"{caps}")
m, _ = ask([1 << 50, 5 - (1 << 50)])
T.check("a huge size hidden behind a negative one is refused before any chunk is asked for", m is None and not caps, f"{caps}")
m, _ = ask([net_ops.MAX_SNAPSHOT_TOTAL, 1])
T.check("a total above the ceiling is refused before any chunk is asked for", m is None and not caps, f"{caps}")
T.done()

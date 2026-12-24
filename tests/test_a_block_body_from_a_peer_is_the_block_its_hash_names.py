"""A block body fetched by hash is that block, or nothing.

Every history path (window refill, deep fill, re-anchor, branch adoption) walks parent_hash down from what fetch_block
returns, and stores it. It used to return any dict, and the storage check skipped a body that left a hashed field out or
called itself block 0, so a peer could feed a made-up past.

Run: python3 tests/test_a_block_body_from_a_peer_is_the_block_its_hash_names.py
"""
import asyncio
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-bodyis-")
sys.path.insert(0, _harness.ROOT)

from hashing import blake2b_hash_link                                    # noqa: E402
from ops import net_ops, peer_http, snapshot_ops                         # noqa: E402
from ops.block_ops import block_content_hash                             # noqa: E402

T = _harness.Report()

BLOCK = {"block_number": 77, "parent_hash": "ab" * 32, "block_creator": "ndo1", "block_timestamp": 5, "block_transactions": [],
         "child_hash": None, "block_reward": 1, "cumulative_fees": 2, "cumulative_weight": 3, "state_root": "s", "exec_root": "e",
         "exec_cursor": 4, "auth_root": 0, "auth_count": 0, "chain_id": "x"}
BLOCK["block_hash"] = block_content_hash(BLOCK)
WANT = BLOCK["block_hash"]
GENESIS = {"block_number": 0, "parent_hash": None, "block_hash": blake2b_hash_link(link_from=1793077097, link_to=[]),
           "block_timestamp": 1793077097, "block_transactions": [], "block_creator": "ndo1"}
T.check("genesis hashes as the live chain's block 0 does",
        GENESIS["block_hash"] == "328a2f125b3315b8e8b26e3f59db3d7fe9500da47a296e2bb447fb5ba0f6e5e9")


def served(body, want):
    async def fetch(*_a, **_k):
        return 200, b""
    was = peer_http.fetch, net_ops.unpack_zstd_peer
    peer_http.fetch, net_ops.unpack_zstd_peer = fetch, lambda _b: body
    try:
        return asyncio.run(snapshot_ops.fetch_block("1.2.3.4", 9173, want))
    finally:
        peer_http.fetch, net_ops.unpack_zstd_peer = was


T.check("the real body is returned", served(BLOCK, WANT) == BLOCK)
T.check("its child link and its clock are not part of the hash",
        served(dict(BLOCK, child_hash="cd" * 32, block_timestamp=9), WANT) is not None)
T.check("genesis is returned", served(GENESIS, GENESIS["block_hash"]) == GENESIS)

without_root = {k: v for k, v in BLOCK.items() if k != "state_root"}
for name, body in {
    "another parent under the same hash": dict(BLOCK, parent_hash="cd" * 32),
    "a hashed field left out": without_root,
    "a body that calls itself block 0": dict(BLOCK, block_number=0, parent_hash="cd" * 32),
    "a bare forged genesis": {"block_number": 0, "block_hash": WANT, "parent_hash": None, "block_transactions": [], "block_timestamp": 1},
    "block 0 by the name of False": dict(BLOCK, block_number=False),
    "an honest body of another block": GENESIS,
    "a body that names no hash": {k: v for k, v in BLOCK.items() if k != "block_hash"},
    "no transactions field": {k: v for k, v in BLOCK.items() if k != "block_transactions"},
    "a list": [BLOCK], "nothing": None, "text": "block",
}.items():
    T.check(f"refused: {name}", served(body, WANT) is None)
T.check("refused: genesis with a transaction in it",
        served(dict(GENESIS, block_transactions=[{"txid": "1"}]), GENESIS["block_hash"]) is None)
T.done()

"""The names, sales, proposals, swaps, invites, claimed gifts and held transfers are each listed whole and alone. Swaps,
invites, claims and held transfers share one table under different key prefixes, and the reroll carry reads these lists:
a claim it missed would let one identity take its once-in-a-life gift again, and a swap or a hold it misread would move coins.

Run: python3 tests/test_each_listing_returns_exactly_its_own_rows.py
"""
import os
import sys

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-listing-")
sys.path.insert(0, _harness.ROOT)

import genesis                           # noqa: E402
genesis.make_folders()
genesis.create_indexers()
from ops import kv_ops                   # noqa: E402

T = _harness.Report()
A, B = "ndo" + "a" * 45, "ndo" + "b" * 45

T.check("empty tables list nothing", (kv_ops.alias_listings(), kv_ops.aliases_of(A), kv_ops.treasury_proposals_all(),
                                      kv_ops.invite_claimed_all(), kv_ops.htlc_all(), kv_ops.invite_all(), kv_ops.hold_rows())
        == ([], [], [], {}, {}, {}, []))

# Swap ids are hashes: these sort before, between and after every prefix in the shared table.
SWAPS = {k: {"status": "open", "amount": i} for i, k in enumerate(("0" * 64, "f" * 64, "invb", "invd", "invz", "z"))}
with kv_ops.write_txn():
    for name, owner in (("ada", A), ("bob", B), ("cyd", A), ("dee", A + "x")):
        kv_ops.alias_put(name, owner)
    for name, seller, price in (("cyd", A, 1 << 60), ("ada", A, 5), ("bob", B, 7)):
        kv_ops.alias_listing_put(name, seller, price)
    kv_ops.treasury_proposal_put("p2", {"to": B, "amount": 2})
    kv_ops.treasury_proposal_put("p1", {"to": A, "amount": 1})
    for k, doc in SWAPS.items():
        kv_ops.htlc_put(k, doc)
    kv_ops.invite_put("i1", [A, 10, 99, "open", ""])
    kv_ops.invite_put("i2", [A, 10, 0, "open", 3, 1])
    kv_ops.invite_claimed_put(A, "i1")
    kv_ops.invite_claimed_put(B, "i2")
    kv_ops.hold_put(700, "t1", A, B, 42)

T.check("an owner's names are theirs, by the whole address", kv_ops.aliases_of(A) == ["ada", "cyd"], kv_ops.aliases_of(A))
T.check("sales are listed by name with seller and price",
        kv_ops.alias_listings() == [("ada", A, 5), ("bob", B, 7), ("cyd", A, 1 << 60)], kv_ops.alias_listings())
T.check("the sales page is bounded", [r[0] for r in kv_ops.alias_listings(2)] == ["ada", "bob"] and kv_ops.alias_listings(0) == [])
T.check("proposals are listed in key order", kv_ops.treasury_proposals_all()
        == [("p1", {"to": A, "amount": 1}), ("p2", {"to": B, "amount": 2})], kv_ops.treasury_proposals_all())
T.check("every claimed gift, and nothing else", kv_ops.invite_claimed_all() == {A: "i1", B: "i2"}, kv_ops.invite_claimed_all())
T.check("every swap, and nothing else", kv_ops.htlc_all() == SWAPS, kv_ops.htlc_all())
T.check("every invite in its own form", kv_ops.invite_all()
        == {"i1": [A, 10, 99, "open", ""], "i2": [A, 10, 0, "open", 3, 1]}, kv_ops.invite_all())
T.check("every held transfer", kv_ops.hold_rows() == [(700, "t1", [A, B, 42])], kv_ops.hold_rows())

with kv_ops.write_txn():
    kv_ops.invite_claimed_del(A)
    kv_ops.alias_listing_del("bob")
T.check("a reverted claim and a withdrawn sale leave their lists",
        kv_ops.invite_claimed_all() == {B: "i2"} and [r[0] for r in kv_ops.alias_listings()] == ["ada", "cyd"])
T.done()

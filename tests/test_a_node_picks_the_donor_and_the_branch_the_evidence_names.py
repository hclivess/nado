"""Which peer a node syncs from, and which of two branches it keeps, follow from what peers can show.

These decisions were pinned only as source text until 2026-12-25 (#252): no test had ever run get_peer_to_sync_from,
_root_known_to, _tie_break_ours, _adopt_heaviest_pairwise, _inline_tip_swap or agree_snapshot. Here each one runs against
peers with chains of their own; only the network call at the edge is replaced.

Run: python3 tests/test_a_node_picks_the_donor_and_the_branch_the_evidence_names.py
"""
import logging
import os
import sys
from types import SimpleNamespace

import _harness
os.environ["HOME"] = _harness.isolate("nado-test-donor-")
sys.path.insert(0, _harness.ROOT)

from loops import core_loop as CL                                                    # noqa: E402
from ops import account_ops, block_ops, fork_resolution, peer_ops, snapshot_ops       # noqa: E402

T = _harness.Report()
log = logging.getLogger("t")
log.disabled = True
A, B, C, ME = "8.8.8.8", "9.9.9.9", "1.1.1.1", "4.4.4.4"
SHARED = [f"s{h}" for h in range(7)]                        # heights 0..6 are common to everybody
OURS = SHARED + ["o7", "o8", "o9"]
HEAVY = SHARED + ["h7", "h8", "h9", "h10"]
FOREIGN = [f"f{h}" for h in range(12)]                      # shares nothing with us, not even the finalized block
chains, bodies, dials = {}, {}, []


async def knows_block(target_peer, port, hash, number, logger):
    dials.append((target_peer, number))
    c = chains.get(target_peer, [])
    return number < len(c) and c[number] == hash


def at(peer, h):
    c = chains.get(peer, [])
    return c[h] if 0 <= h < len(c) else None


CL.knows_block = knows_block
peer_ops.probe_block_hash = lambda ip, h, **k: (dials.append((ip, h)), at(ip, h))[1]
peer_ops.probe_block_hash_signed = lambda ip, h, **k: (dials.append((ip, h)), at(ip, h))[1]
peer_ops.fetch_block_by_hash = lambda ip, bh, **k: bodies.get(bh)
CL.get_block_hash_by_number = block_ops.get_block_hash_by_number = lambda h: OURS[h] if 0 <= h < len(OURS) else None
CL.get_block = lambda bh: bodies.get(bh)
account_ops.get_hard_finality = lambda: 2


def node(peers, weights, ours=100):
    """A node on OURS at height 9; `peers` {ip: chain}, `weights` {ip: advertised weight}."""
    chains.clear(), bodies.clear(), dials.clear()
    chains.update(peers)
    n = CL.CoreClient.__new__(CL.CoreClient)
    n.logger = log
    n.memserver = SimpleNamespace(
        latest_block={"block_hash": OURS[-1], "block_number": 9, "cumulative_weight": ours},
        earliest_block={"block_hash": OURS[0], "block_number": 0}, force_sync_ip=None, ip=ME, port=9173, protocol=1,
        address="me", purge_peers_list=[], unreachable={}, ban_peer=lambda p: n.banned.append(p))
    n.banned, n.adopted = [], []
    n._sync_donor, n._last_sync_donor_ip = (None, None), None
    n._finalized_block_ref = lambda: {"block_hash": OURS[5], "block_number": 5}
    n._adopt_branch = lambda anc: (n.adopted.append(anc), n.answer)[1]
    n.answer = True
    pool = {p: c[-1] for p, c in peers.items()}
    n.consensus = SimpleNamespace(
        block_hash_pool=pool, tip_weights={pool[p]: w for p, w in weights.items()},
        status_pool={p: {"protocol": 1, "latest_block_hash": pool[p], "latest_block_weight": w} for p, w in weights.items()},
        heaviest_block_hash=pool[max(weights, key=weights.get)], heaviest_block_weight=max(weights.values()))
    return n


# ---- the donor
def donor(n):
    return n.get_peer_to_sync_from(source_pool=n.consensus.block_hash_pool)


n = node({A: OURS + ["o10"], B: OURS}, {A: 110, B: 100})
T.check("the donor is the peer with the heaviest tip", donor(n) == A and n._last_sync_donor_ip == A)
T.check("a donor that holds our tip costs one question", dials == [(A, 9)], str(dials))
dials.clear()
T.check("it is kept while it still leads, and asked again whether it can serve us", donor(n) == A and dials == [(A, 9)])
chains[A] = FOREIGN
T.check("a kept donor that can no longer serve us is let go", donor(n) is None and n._sync_donor == (None, None))

n = node({A: HEAVY}, {A: 120})
T.check("on a fork, a donor that shares our finalized block is taken although it does not know our tip",
        donor(n) == A and dials == [(A, 9), (A, 5)], str(dials))
n = node({A: FOREIGN, B: OURS}, {A: 999, B: 100})
T.check("a heavier tip on a chain that shares nothing with ours is no donor", donor(n) is None)
n = node({ME: OURS + ["x"]}, {ME: 999})
T.check("a node never syncs from itself", donor(n) is None and dials == [])
n = node({A: HEAVY}, {A: 120})
n.memserver.purge_peers_list = [A]
T.check("nor from a peer it is about to drop, which is not even asked", donor(n) is None and dials == [])
n = node({A: HEAVY}, {A: 120})
del n.consensus.status_pool[A]
T.check("a peer whose status has not arrived is passed over, not banned", donor(n) is None and n.banned == [])

# ---- two branches of equal weight
PEER, VERDICT = SHARED + ["p7", "p8", "p9"], {"state": fork_resolution.REORG, "ancestor": 6}


def tie(ours_txs, theirs_txs, verdict=VERDICT):
    n = node({A: PEER}, {A: 100})
    n._fork_verdict = lambda: verdict
    for bh, txs in (("o7", ours_txs), ("p7", theirs_txs)):
        if txs is not None:
            bodies[bh] = {"block_transactions": [{"txid": t} for t in txs]}
    return n, n._tie_break_ours("p9")


T.check("of two equal branches the one whose first own block carries more is kept",
        [tie(["a"], ["a", "b"])[1], tie(["a", "b"], ["a"])[1]] == [False, True])
T.check("with the same transactions the lower hash wins, on both sides", tie(["a"], ["a"])[1] is True)
T.check("a missing body falls back to the hash for both sides", tie(["a"], None)[1] is True)
T.check("without a measured fork there is no answer",
        [tie(["a"], ["b"], {"state": s, "ancestor": x})[1]
         for s, x in ((fork_resolution.UNKNOWN, None), (fork_resolution.BEHIND, 9), (fork_resolution.REORG, None))] == [None] * 3)
n, first = tie(["a"], ["a", "b"])
n.consensus.status_pool[A]["latest_block_hash"] = "p10"
asked = len(dials)
T.check("the answer stands while both branches grow, without asking again",
        first is False and n._tie_break_ours("p10") is False and len(dials) == asked)
n = node({A: PEER}, {A: 100})
n._fork_verdict = lambda: VERDICT
T.check("no peer on that tip, no answer", n._tie_break_ours("somebody else's tip") is None)

# ---- no majority to ask: one strictly heavier advertiser
n = node({A: HEAVY, B: PEER}, {A: 120, B: 100})
T.check("without a majority the strictly heaviest branch is adopted from the last block we share",
        n._adopt_heaviest_pairwise() is True and n.adopted == [6], str(n.adopted))
T.check("and only its own advertiser was asked", {p for p, _ in dials} == {A})
for answer in (False, None):
    n = node({A: HEAVY}, {A: 120})
    n.answer = answer
    T.check(f"an adoption that ends in {answer} is reported as {answer}", n._adopt_heaviest_pairwise() is answer)
n = node({A: PEER}, {A: 100})
T.check("an equal weight moves nobody", n._adopt_heaviest_pairwise() is False and not n.adopted and not dials)
n = node({A: FOREIGN}, {A: 999})
T.check("a heavier chain that shares nothing above the hard floor is not adopted",
        n._adopt_heaviest_pairwise() is False and not n.adopted)
n = node({A: OURS + ["o10"]}, {A: 110})
T.check("a branch that merely continues ours is no fork", n._adopt_heaviest_pairwise() is False and not n.adopted)
n = node({A: HEAVY, B: PEER}, {A: 120, B: 100})
n.consensus.heaviest_block_hash = "a tip nobody advertises any more"
T.check("when the heaviest tip has just moved on, the heaviest advertiser is used",
        n._adopt_heaviest_pairwise() is True and n.adopted == [6])

# ---- a split of one block
for name, state, anc, want in (("one block", fork_resolution.REORG, 8, [8]), ("two blocks", fork_resolution.REORG, 7, []),
                               ("no measured split", fork_resolution.UNKNOWN, None, []), ("being behind", fork_resolution.BEHIND, 9, [])):
    n = node({A: HEAVY}, {A: 120})
    n._fork_verdict = lambda: {"state": state, "ancestor": anc}
    T.check(f"{name}: {'swapped in place' if want else 'left to the full recovery'}",
            n._inline_tip_swap() is bool(want) and n.adopted == want)

# ---- the snapshot a new node starts from
SEEDS = set()
peer_ops.seed_peers = lambda *a, **k: SEEDS


def said(*rows):
    return [None if r is None else {"snapshot_height": r[0], "snapshot_hash": r[1]} for r in rows]


def pick(rows, ips=None):
    r = snapshot_ops.agree_snapshot(said(*rows), min_peers=2, seed_ips=ips)
    return r and (r["snapshot_height"], r["snapshot_hash"])


good, bad = (1000, "good"), (1000, "bad")
T.check("a snapshot four of five peers name is taken", pick([good] * 4 + [bad]) == good)
T.check("three of five are not enough", pick([good] * 3 + [bad] * 2) is None)
T.check("one peer alone is not enough, however sure", pick([good, None, None]) is None)
T.check("peers without a snapshot still count as peers who answered", pick([good, (None, None), (None, None)]) is None)
SEEDS.add(A)
T.check("a crowd cannot outvote the seed", pick([good, bad, bad, bad, bad], [A, B, C, "2.2.2.2", "3.3.3.3"]) == good)
T.check("a seed that has moved one checkpoint on does not block the start",
        pick([(2000, "next"), good, good, good, good], [A, B, C, "2.2.2.2", "3.3.3.3"]) == (2000, "next"))
T.check("a silent seed leaves the headcount in force", pick([None, good, good], [A, B, C]) == good)
T.done()

"""A NODE THAT IS MERELY BEHIND FETCHES THE NEXT BLOCK: no fork verdict, no emergency mode, no missed duty.

Measured 2026-12-22 on the relay: 1,390 emergency episodes in a day against 15 real splits. Nearly every one was a node
one block behind that waited, probed for a common ancestor, waited again, and then fetched a single block.

The second half guards the TREADMILL (2026-08-20): the emergency loop once stayed until it held the exact heaviest
advertised tip, which never happens on a chain that keeps producing (7 h 20 m, no duty votes, no production). Until
2026-12-22 a lag allowance ended it; now a pass that moved our tip leaves the loop.

Run: python3 tests/test_a_node_behind_fetches_the_next_block_without_emergency_mode.py
"""
import atexit, os, shutil, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-behind-")
atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import loops.core_loop as cl                                                     # noqa: E402
from ops import fork_resolution                                                  # noqa: E402

fails = []


def check(cond, label):
    print(("PASS  " if cond else "FAIL  ") + label)
    if not cond:
        fails.append(label)


class Log:
    def __getattr__(self, _): return lambda *a, **k: None


def block(n, side="a", parent=None):
    return {"block_number": n, "block_hash": f"{side}{n}", "parent_hash": parent or f"{side}{n - 1}", "cumulative_weight": n}


class NS:
    def __init__(self, **k): self.__dict__.update(k)


def node(our_tip, peers, chain, valid=lambda b: True, verdict=None):
    """A CoreClient over a fake network. peers = {ip: tip block}; chain = {ip: [blocks it serves]}."""
    c = cl.CoreClient.__new__(cl.CoreClient)
    best = min(peers.values(), key=lambda b: (-b["cumulative_weight"], b["block_hash"]))
    c.logger, c.asked, c.calls, c.rejected = Log(), [], [], []
    c.memserver = NS(latest_block=our_tip, force_sync_ip=None, ip="me", emergency_mode=False, terminate=False,
                     rollbacks=0, port=9173)
    c.consensus = NS(heaviest_block_hash=best["block_hash"], heaviest_block_weight=best["cumulative_weight"],
                     block_hash_pool={ip: b["block_hash"] for ip, b in peers.items()},
                     block_hash_pool_percentage=0, status_pool={}, peer_fetch_succeeded=lambda p: None)
    c._minority_since, c._last_emergency_log = 1, 0
    c.minority_block_consensus = lambda: c.memserver.latest_block["block_hash"] != c.consensus.heaviest_block_hash
    c._donor_gate_passes = lambda ip, want, pool: pool.get(ip) == want

    def fetch(peer, from_hash):
        c.asked.append((peer, from_hash))
        out, h = [], from_hash
        for b in chain.get(peer, []):
            if b["parent_hash"] == h:
                out.append(b)
                h = b["block_hash"]
        return out
    c._fetch_sync_batch = fetch

    def produce(block, remote, remote_peer):
        if not valid(block):
            return False
        c.memserver.latest_block = block
        return True
    c.produce_block = produce
    c._reject_heaviest_tip = lambda: c.rejected.append(1)
    c._state_diverged_reject = lambda: False
    c._maybe_reanchor = lambda: False
    c._remeasure_on_competing_tip = lambda: c.calls.append("remeasure")
    c._inline_tip_swap = lambda: bool(c.calls.append("swap"))
    c._rec = lambda *a, **k: None
    c.snapshot_bootstrap = lambda: False
    c._fork_verdict = lambda: verdict or {"state": fork_resolution.BEHIND, "ancestor": our_tip["block_number"]}
    c.get_peer_to_sync_from = lambda source_pool: next(iter(peers))
    return c


# --- merely behind
ahead = [block(n) for n in range(11, 14)]
c = node(block(10), {"p": ahead[0]}, {"p": ahead[:1]})
c.check_mode()
check(c.memserver.latest_block["block_hash"] == "a11" and not c.memserver.emergency_mode, "one block behind: fetched, still in normal mode")
check(c.calls == [] and c._minority_since is None, "...with no fork probe and no block swap")
c = node(block(10), {"p": ahead[2]}, {"p": ahead})
c.check_mode()
check(c.memserver.latest_block["block_hash"] == "a13" and not c.memserver.emergency_mode, "three blocks behind: the whole tail in one pass")

# --- a real split: the donor does not extend our tip
theirs = [block(10, "b", "a9"), block(11, "b")]
c = node(block(10), {"p": theirs[1]}, {"p": theirs})
c.check_mode()
check(c.memserver.emergency_mode and c.calls == ["remeasure", "swap"], "a split: fresh verdict, then the one-block swap, then emergency mode")
check(c.rejected == [], "...and the better tip is not benched: the split legs need it")
c.check_mode()
check(len(c.asked) == 1, "the same pair of tips is asked about once")

# --- who may be asked, and for what
c = node(block(10), {"p": block(10, "A")}, {"p": [block(11)]})
check(not c._extend_our_tip() and not c.asked, "a tie is a split, never a lag")
c = node(block(0), {"p": ahead[0]}, {"p": [block(1)]})
check(not c._extend_our_tip() and not c.asked, "a node at genesis still gets its snapshot first")
c = node(block(10), {"p": ahead[0]}, {"p": ahead})
c.memserver.force_sync_ip = "q"
check(not c._extend_our_tip() and not c.asked, "an operator's forced donor is honoured")
stray = dict(ahead[0], parent_hash="zz")
c = node(block(10), {"p": ahead[0]}, {})
c._fetch_sync_batch = lambda peer, from_hash: [stray]
check(not c._extend_our_tip() and c.memserver.latest_block["block_hash"] == "a10", "blocks that do not link to our tip are not applied")
c = node(block(10), {"p": ahead[0]}, {"p": ahead[:1]}, valid=lambda b: False)
c.check_mode()
check(c.memserver.latest_block["block_hash"] == "a10" and c.rejected, "a next block that fails verification is refused and its tip benched")

# --- the treadmill: the advertised tip keeps moving while the emergency loop works
c = node(block(10), {"p": ahead[2]}, {"p": ahead[:2]})
c.memserver.emergency_mode = True
real_knows = cl.knows_block


async def knows(**k):
    return True
cl.knows_block = knows
passes = []
verdict = c._fork_verdict


def counted():
    passes.append(1)
    if len(passes) > 5:
        c.memserver.terminate = True
    return verdict()


c._fork_verdict = counted
c.emergency_mode()
cl.knows_block = real_knows
check(len(passes) == 1 and c.memserver.latest_block["block_hash"] == "a12",
      "a pass that moved our tip leaves emergency mode, though the advertised tip is still ahead")

print("\nFAILED: " + "; ".join(fails) if fails else "\nall checks passed")
sys.exit(1 if fails else 0)

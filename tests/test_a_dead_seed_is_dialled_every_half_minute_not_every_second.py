"""A DEAD OPERATOR SEED IS DIALLED EVERY HALF MINUTE, NOT EVERY SECOND, and a live one is back within seconds.

Measured 2026-12-22 on the relay: one dead seed cost 42,800 failed dials and 128,000 log lines a day, because seeds were
exempt from every cooldown. loops/peer_loop.PeerClient._restore_benched_peers now backs off per seed.

Run: python3 tests/test_a_dead_seed_is_dialled_every_half_minute_not_every_second.py
"""
import atexit, os, shutil, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-seed-redial-")
atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import loops.peer_loop as pl                                                     # noqa: E402

fails = []


def check(cond, label):
    print(("PASS  " if cond else "FAIL  ") + label)
    if not cond:
        fails.append(label)


SEED, PLAIN, ME = "192.0.2.1", "192.0.2.2", "192.0.2.9"
clock = [1000]
pl.get_timestamp_seconds = lambda: clock[0]
pl.seed_peers = lambda: [SEED, ME]
pl.own_ips = lambda: {ME}


class Log:
    lines = []
    def info(self, m): self.lines.append(m)


class Mem:
    ip = ME
    peer_limit = 24
    def __init__(self): self.peers, self.unreachable = [SEED, PLAIN], {}
    def get_uptime(self): return 10_000


class Cons:
    status_pool = {}


c = pl.PeerClient.__new__(pl.PeerClient)
c.memserver, c.consensus, c.logger, c._seed_misses = Mem(), Cons(), Log(), {}
c._answered_before = set()


def run(seconds, dead):
    """One pass a second; a dialled dead peer is benched and dropped from the dial set, as purge_peers does."""
    dials = {p: [] for p in (SEED, PLAIN)}
    for _ in range(seconds):
        c._restore_benched_peers()
        for p in list(c.memserver.peers):
            dials[p].append(clock[0])
            if p in dead:
                c.memserver.peers.remove(p)
                c.memserver.unreachable[p] = clock[0]
                c.consensus.status_pool.pop(p, None)
            else:
                c.consensus.status_pool[p] = {}
        clock[0] += 1
    return dials


d = run(600, {SEED, PLAIN})
gaps = [b - a for a, b in zip(d[SEED], d[SEED][1:])]
check(gaps[0] <= 2, "a seed that just failed is dialled again at once")
check(max(gaps) == pl.SEED_REDIAL_MAX_S and gaps == sorted(gaps), f"then further apart, up to the cap ({gaps[:8]}…)")
check(len(d[SEED]) <= 600 / pl.SEED_REDIAL_MAX_S + 6, f"600 passes cost {len(d[SEED])} dials of a dead seed")
check(len([x for x in Log.lines if SEED in x]) <= 4, "one outage is a few log lines, not one per pass")
check(len(d[PLAIN]) <= 2, "an ordinary dead peer keeps its five-minute bench")
check(ME not in c.memserver.peers, "we never dial ourselves, though we are on the seed list")

d = run(60, {PLAIN})
check(d[SEED][0] - (clock[0] - 60) <= pl.SEED_REDIAL_MAX_S and SEED in c.memserver.peers, "a seed that comes back is linked within the cap")
d = run(3, {SEED})
check(len(d[SEED]) >= 2, "...and after an answer its next failure is retried at once again")

print("\nFAILED: " + "; ".join(fails) if fails else "\nall checks passed")
sys.exit(1 if fails else 0)

#!/usr/bin/env python3
"""
Fork-resolution scenario suite on the loopback testnet harness.

Scenarios (each on a fresh throwaway net; see run_testnet.py for the base mechanics):

  behind     One node is SIGSTOPped while the rest produce, then resumed. It must catch up by
             FORWARD SYNC ONLY: convergence to the fleet tip with zero rollbacks on the lagger.

  split      Two groups boot with DISJOINT peer meshes from one shared genesis, so each mines its
             own branch from block 1. After both branches outgrow max_rollbacks (the per-burst
             rollback cap — the 2026-08-23 live incident showed a measured span of 84 vs a cap of
             40 can otherwise never complete), the partition heals via /announce_peer. Every node
             must end on ONE common branch: the losing side performs a deeper-than-cap,
             possession-backed reorg (graft-point + span-budget fixes), the winning side keeps its
             chain. Convergence is the pass signal; a node parked mid-branch is the failure this
             suite exists to catch.

  halves     A common, voting chain splits into two groups that both build on past four epochs and then
             meet again: neither may have finalized past the split, and no node may purge (#95).

  upgrade    A voting fleet on the previous release takes this one node by node, as an update wave does, and a
             consensus gate then fires while one node is still on the old code (#96). The fleet must keep
             building and finalizing throughout, and the late node must rejoin by rollback once it updates.
             NADO_TESTNET_OLD names the old commit (default origin/main).

Usage:  python scripts/testnet/test_fork_resolution.py [scenario ...]
        (no args = all scenarios; exit 0 only if every scenario converges)

NADO_TESTNET only; never touches real node data.
"""
import glob
import json
import os
import re
import secrets
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, REPO)
from hashing import base64encode                    # noqa: E402
from signatures import generate_keydict             # noqa: E402
from scripts.temp_home import finish, temp_dir  # noqa: E402
from scripts.testnet.run_testnet import node_ip  # noqa: E402

# own port: the production node on this box holds 0.0.0.0:9173, which blocks every 127.0.0.x:9173 bind
PORT = int(os.environ.get("NADO_TESTNET_PORT", "19173"))
EPOCH = 60                                         # protocol.EPOCH_LENGTH; a node import here would open a database


def status(i, timeout=4):
    try:
        with urllib.request.urlopen(f"http://{node_ip(i)}:{PORT}/status", timeout=timeout) as r:  # nosec B310 # loopback testnet harness: literal http:// to its own 127.0.0.x nodes
            return json.loads(r.read().decode())
    except Exception as e:
        return {"error": str(e)}
from protocol import B_MIN                          # noqa: E402

BLOCK_TIME = int(os.environ.get("NADO_TESTNET_BLOCKTIME", "6"))   # 2s starves mempool gossip under load
NODES = int(os.environ.get("NADO_FORKNET_NODES", "0"))             # scenario-specific default when 0
MAX_ROLLBACKS = 10          # mirrors the per-node config below; the split must outgrow this


def seed(home, i, all_keys, bond_manifest, peer_indices, cfg_extra=None):
    """run_testnet.seed_node, but the peer mesh is only `peer_indices` (partition support) and
    `cfg_extra` merges per-node config overrides (e.g. min_peers=0 for a deliberately lone producer)."""
    base = os.path.join(home, "nado")
    os.makedirs(os.path.join(base, "private"), exist_ok=True)
    os.makedirs(os.path.join(base, "peers"), exist_ok=True)
    # auto_heal/auto_update off: a testnet child must never run the installer or fast-forward the tree it runs from
    cfg = {"port": PORT, "ip": node_ip(i), "protocol": 2, "auto_heal": False, "auto_update": False,
           "server_key": secrets.token_hex(32), "min_peers": 1,
           "max_rollbacks": MAX_ROLLBACKS, "block_time": BLOCK_TIME}
    cfg.update(cfg_extra or {})
    json.dump(cfg, open(os.path.join(base, "private", "config.json"), "w"))
    json.dump(all_keys[i], open(os.path.join(base, "private", "keys.dat"), "w"))
    json.dump(bond_manifest, open(os.path.join(base, "private", "genesis_bonds.dat"), "w"))
    for j in peer_indices:
        peer = {"peer_address": all_keys[j]["address"], "peer_ip": node_ip(j), "peer_port": PORT}
        json.dump(peer, open(os.path.join(base, "peers", f"{base64encode(node_ip(j))}.dat"), "w"))


_LIVE_PROCS = []
_LIVE_DIRS = []          # this scenario's node homes: main() removes them, keeping the logs of a failed one


def start(home, tree=REPO):
    """One node on `home`, running the code in `tree`; its output is appended to the home's node.log."""
    with open(os.path.join(home, "node.log"), "a") as log:
        return subprocess.Popen([sys.executable, os.path.join(tree, "nado.py")], cwd=tree,
                                env=dict(os.environ, HOME=home, NADO_TESTNET="1"), stdout=log, stderr=subprocess.STDOUT)


def launch(n, meshes, stagger=False, cfg_extra_by_node=None, shares=1, tree=REPO):
    """Start n nodes; node i's initial peer mesh is meshes[i] (list of node indices, incl. itself).
    With stagger=True, node 0 boots alone and the rest start only after it has produced a few blocks —
    fresh fully-meshed nodes otherwise RACE at genesis (deterministic production + divergent mempools =
    same-height forks; observed 2026-08-23: 4 fresh nodes -> 3 branches + one parked, no convergence in
    3 min). Real nodes join an established chain, so scenarios about anything OTHER than genesis racing
    should stagger. `shares` is each node's bond in units of B_MIN: the genesis also carries the live chain's bonded
    accounts, so with one share a node holds a duty seat about one epoch in twenty and hardly anybody votes.
    Returns (procs, homes, keys, tmp)."""
    tmp = temp_dir("nado-forknet-")
    _LIVE_DIRS.append(tmp)
    keys = [generate_keydict() for _ in range(n)]
    bond_manifest = sorted(({"address": kd["address"], "bonded": shares * B_MIN} for kd in keys),
                           key=lambda e: e["address"])
    procs, homes = [], []
    for i in range(n):
        home = os.path.join(tmp, f"n{i}")
        os.makedirs(home, exist_ok=True)
        # The node that boots alone must be allowed to mint alone. With min_peers 1 it never produced, the wait below ran out
        # in silence, and the others raced it from genesis: the race the stagger exists to avoid (2026-12-22).
        alone = {"min_peers": 0} if stagger and i == 0 else {}
        seed(home, i, keys, bond_manifest, meshes[i], {**alone, **(cfg_extra_by_node or {}).get(i, {})})
        procs.append(start(home, tree))
        homes.append(home)
        if stagger and i == 0:
            t0 = time.time()
            while time.time() - t0 < 60 + 20 * BLOCK_TIME:
                st = status(0)
                if st.get("latest_block_height", 0) >= 4:
                    break
                time.sleep(2)
            else:
                teardown(procs)
                raise AssertionError(f"the first node did not produce alone: {status(0)}")
    _LIVE_PROCS.extend(procs)
    return procs, homes, keys, tmp


def teardown(procs):
    for p in procs:
        try:
            p.send_signal(signal.SIGCONT)
        except Exception:
            pass
        try:
            p.terminate()
        except Exception:
            pass
    deadline = time.time() + 15
    for p in procs:
        try:
            p.wait(timeout=max(0.1, deadline - time.time()))
        except Exception:
            p.kill()


def heights(n):
    out = {}
    for i in range(n):
        st = status(i)
        if "error" not in st:
            out[i] = (st.get("latest_block_height", -1), st.get("latest_block_hash", ""))
    return out


def wait_all_up(n, deadline_s=180):     # genesis carries ~1,200 accounts; 90 s was overrun on a loaded box (2026-09-16)
    t0 = time.time()
    while time.time() - t0 < deadline_s:
        if len(heights(n)) == n:
            return True
        time.sleep(2)
    return False


def wait_height(indices, h, deadline_s):
    """Wait until every node in `indices` reports height >= h."""
    t0 = time.time()
    while time.time() - t0 < deadline_s:
        hs = heights(max(indices) + 1)
        if all(i in hs and hs[i][0] >= h for i in indices):
            return True
        time.sleep(2)
    return False


def wait_converged(n, deadline_s, tol=2):
    """All n nodes on one branch: highest common prefix — every pair's hash agrees at min height,
    and heights within tol of the max. Returns (ok, snapshot)."""
    t0 = time.time()
    snap = {}
    while time.time() - t0 < deadline_s:
        snap = heights(n)
        if len(snap) == n:
            hmin = min(h for h, _ in snap.values())
            hmax = max(h for h, _ in snap.values())
            if hmax - hmin <= tol and hmin > 0:
                # compare everyone's hash at hmin (query each node's own index)
                ref = None
                agree = True
                for i in snap:
                    try:
                        with urllib.request.urlopen(  # nosec B310 # loopback testnet harness: literal http:// to its own 127.0.0.x nodes
                                f"http://{node_ip(i)}:{PORT}/get_block?number={hmin}&hash_only=1",
                                timeout=4) as r:
                            bh = json.loads(r.read().decode()).get("block_hash")
                    except Exception:
                        agree = False
                        break
                    if ref is None:
                        ref = bh
                    elif bh != ref:
                        agree = False
                        break
                if agree and ref:
                    return True, snap
        time.sleep(3)
    return False, snap


_announce_replies = {}


def announce(to_i, ip):
    """One /announce_peer call; the node's REPLY is tallied (printed by the scenarios), because an announcement
    the node answers "known or invalid" links nothing — 2026-09-16: twelve such replies hid a broken heal."""
    try:
        body = urllib.request.urlopen(f"http://{node_ip(to_i)}:{PORT}/announce_peer?ip={ip}", timeout=4).read()  # nosec B310 # loopback testnet harness: literal http:// to its own 127.0.0.x nodes
        reply = body.decode(errors="replace")[:60]
        _announce_replies[reply] = _announce_replies.get(reply, 0) + 1
        return True
    except Exception as e:
        _announce_replies[f"ERR {str(e)[:40]}"] = _announce_replies.get(f"ERR {str(e)[:40]}", 0) + 1
        return False


def clean():
    """Kill every stray forknet node (children of any prior run, crashed or leaked) and remove their
    homes. Safe: matches only processes whose HOME is under a /tmp/nado-forknet-* dir."""
    import glob
    killed = 0
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            env = open(f"/proc/{pid}/environ", "rb").read().decode(errors="ignore")
        except Exception:
            continue
        if "/tmp/nado-forknet-" in env and "NADO_TESTNET=1" in env:  # nosec B108 # matches the harness's own directory prefix in /proc environ; creates no file
            try:
                os.kill(int(pid), signal.SIGKILL)
                killed += 1
            except Exception:
                pass
    time.sleep(1)
    removed = 0
    for d in glob.glob("/tmp/nado-forknet-*"):  # nosec B108 # harness cleanup of its OWN nado-forknet- dirs; rm -rf on a planted symlink removes the link, not its target
        subprocess.run(["rm", "-rf", d], check=False)
        removed += 1
    print(f"[clean] killed {killed} node(s), removed {removed} dir(s)")
    return True


def scenario_swarm():
    """SCALE: N fully-meshed nodes (default 50, NADO_FORKNET_NODES) from one genesis must converge and
    keep producing. Exercises fork-choice and gossip at a fleet size the real network has not reached;
    the pass signal is one common branch across all N within the deadline."""
    n = NODES or 50
    meshes = [list(range(n))] * n
    procs, homes, keys, tmp = launch(n, meshes)
    try:
        assert wait_all_up(n, deadline_s=60 + 4 * n), f"not all {n} nodes booted"
        ok, snap = wait_converged(n, 120 * BLOCK_TIME + 10 * n)
        hs = sorted((h for h, _ in snap.values()))
        assert ok, f"swarm failed to converge: heights {hs[:3]}..{hs[-3:]} over {len(snap)} nodes"
        print(f"[swarm] PASS — {n} nodes converged at height {hs[0]}..{hs[-1]}")
        return True
    finally:
        teardown(procs)


def scenario_behind():
    """One lagging node must rejoin by pure forward sync."""
    n = 4
    meshes = [list(range(n))] * n
    procs, homes, keys, tmp = launch(n, meshes, stagger=True)
    try:
        assert wait_all_up(n), "nodes failed to boot"
        ok, _ = wait_converged(n, 60 * BLOCK_TIME)
        assert ok, "initial convergence failed"
        base_h = max(h for h, _ in heights(n).values())
        procs[n - 1].send_signal(signal.SIGSTOP)
        print(f"[behind] node {n-1} frozen at ~{base_h}")
        assert wait_height(list(range(n - 1)), base_h + 15, 30 * BLOCK_TIME + 120), \
            "fleet did not produce while lagger frozen"
        procs[n - 1].send_signal(signal.SIGCONT)
        print(f"[behind] node {n-1} resumed")
        ok, snap = wait_converged(n, 300)
        assert ok, f"lagger failed to catch up: {snap}"
        # forward-sync purity, precisely: the lagger must never revert a block the FLEET holds. Rolling
        # its OWN post-resume blocks is legitimate — on wake it can mint 1-2 blocks on its stale view
        # before gossip tells it the fleet is ahead, and reorging those away is the healthy self-fork
        # exit (observed in every run; those hashes never appear on any other node).
        import re as _re
        log = open(os.path.join(homes[n - 1], "node.log")).read()
        rolled = _re.findall(r"Rolled back ([0-9a-f]{16})", log)
        fleet_log = "".join(open(os.path.join(homes[j], "node.log")).read() for j in range(n - 1))
        offenders = [h for h in set(rolled) if h in fleet_log]
        assert not offenders, f"lagger rolled back FLEET blocks while merely BEHIND: {offenders}"
        print(f"[behind] PASS — converged at {snap}")
        return True
    finally:
        teardown(procs)


def scenario_split(minority=2, majority=3, grow_past=None):
    """Two disjoint meshes mine competing branches from genesis; after both outgrow the rollback
    cap, the partition heals; everyone must converge on one branch."""
    n = minority + majority
    grow_past = grow_past or (MAX_ROLLBACKS + 8)
    ga = list(range(minority))                    # group A (minority)
    gb = list(range(minority, n))                 # group B (majority)
    meshes = [ga if i in ga else gb for i in range(n)]
    procs, homes, keys, tmp = launch(n, meshes)
    try:
        assert wait_all_up(n), "nodes failed to boot"
        # both branches must clear the rollback cap so the losing reorg is deeper than max_rollbacks
        assert wait_height(list(range(n)), grow_past, grow_past * BLOCK_TIME * 6 + 300), \
            f"branches failed to reach {grow_past}: {heights(n)}"
        hs = heights(n)
        print(f"[split] pre-heal: {hs}")
        # sanity: the two groups really are on different branches
        assert hs[ga[0]][1] != hs[gb[0]][1] or hs[ga[0]][0] != hs[gb[0]][0], \
            "groups converged before the heal — partition did not hold"
        # heal: cross-announce every pair
        healed = 0
        for i in ga:
            for j in gb:
                healed += announce(i, node_ip(j)) + announce(j, node_ip(i))
        print(f"[split] partition healed ({healed} announcements; replies {_announce_replies})")
        ok, snap = wait_converged(n, 600)
        assert ok, f"fleet failed to converge after heal: {snap}"
        print(f"[split] PASS — converged at {snap}")
        return True
    finally:
        teardown(procs)


def partition(procs, homes, keys, groups):
    """Split a running net into `groups` by restarting every node with only its own group as peers (the chain data
    persists in the homes). A group of one runs solo."""
    teardown(procs)
    _LIVE_PROCS.clear()
    for group in groups:
        for i in group:
            peers = os.path.join(homes[i], "nado", "peers")
            # peers.dat too: it remembers every address ever seen, and with it left behind the groups found each other
            # again within seconds and kept building ONE chain (2026-12-22)
            for f in glob.glob(os.path.join(peers, "*.dat")) + glob.glob(os.path.join(homes[i], "nado", "peers.dat")):
                os.remove(f)
            for j in group:
                peer = {"peer_address": keys[j]["address"], "peer_ip": node_ip(j), "peer_port": PORT}
                with open(os.path.join(peers, f"{base64encode(node_ip(j))}.dat"), "w") as f:
                    json.dump(peer, f)
            cfgp = os.path.join(homes[i], "nado", "private", "config.json")
            with open(cfgp) as f:
                cfg = json.load(f)
            cfg["min_peers"] = 0 if len(group) == 1 else 1
            with open(cfgp, "w") as f:
                json.dump(cfg, f)
            procs[i] = start(homes[i])
    _LIVE_PROCS.extend(procs)
    assert wait_all_up(len(procs)), "nodes failed to reboot into the partition"
    time.sleep(10 * BLOCK_TIME)                    # long enough for a leaked address to be dialled
    for group in groups:
        for i in group:
            with urllib.request.urlopen(f"http://{node_ip(i)}:{PORT}/status_pool", timeout=8) as r:  # nosec B310 # own loopback nodes
                seen = set(json.loads(r.read().decode()))
            strangers = seen - {node_ip(j) for j in group}
            assert not strangers, f"the partition leaks: node {i} still talks to {sorted(strangers)}"


def assert_no_purge(homes, nodes):
    for i in nodes:
        with open(os.path.join(homes[i], "node.log")) as f:
            log = f.read()
        for marker in ("DEAD FORK (", "Purge complete"):
            assert marker not in log, f"node {i} took the DESTRUCTIVE purge path ({marker!r})"


def epochs_voted(home, after):
    """The epochs past `after` in which this node sent a finality vote, read from its own log."""
    with open(os.path.join(home, "node.log"), errors="replace") as f:
        return sorted({int(e) for e in re.findall(r"Epoch duty (\d+): attest=True", f.read()) if int(e) > after})


def scenario_halves():
    """#95: two halves of a network split do not finalize against each other. A common chain with votes on it splits
    into two groups; both build on for more than four epochs (when the 3-epoch vote window had finalized both sides);
    then they meet again. Neither side may have moved its un-crossable floor past the split, and the lighter side
    must rejoin by ordinary rollback. The common part must reach epoch 4 first, or no votes exist to wait for.
    The nodes hold nearly all the stake, and both sides must be seen voting: with one share each nobody voted after the
    split, and the scenario passed under the 3-epoch window too (2026-12-22). With INACTIVITY_WINDOW = 3 it must fail."""
    n, groups = 5, [[0, 1], [2, 3, 4]]
    procs, homes, keys, _tmp = launch(n, [list(range(n))] * n, stagger=True, shares=100_000)
    try:
        assert wait_all_up(n), "nodes failed to boot"
        assert wait_height(list(range(n)), 4 * EPOCH + 10, 4 * EPOCH * BLOCK_TIME * 6 + 300), f"no common chain: {heights(n)}"
        ok, snap = wait_converged(n, 60 * BLOCK_TIME)
        assert ok, f"shared-prefix convergence failed: {snap}"
        base = min(h for h, _ in snap.values())
        final = {i: status(i)["ffg_finalized"] for i in range(n)}
        assert min(final.values()) > 0, f"the common chain has no final checkpoint, so nothing is tested: {final}"
        print(f"[halves] common chain to {base}, final checkpoints {final}; splitting {groups}")
        partition(procs, homes, keys, groups)
        target = base + 5 * EPOCH
        assert wait_height(list(range(n)), target, 5 * EPOCH * BLOCK_TIME * 6 + 300), f"split sides stopped: {heights(n)}"
        st = [status(i) for i in range(n)]
        floors = {i: st[i]["hard_finality"] for i in range(n)}
        print(f"[halves] before healing: heights {heights(n)}, floors {floors}")
        assert st[0]["latest_block_hash"] != st[2]["latest_block_hash"], "the split did not hold"
        votes = {i: epochs_voted(homes[i], after=base // EPOCH) for i in range(n)}
        assert all(any(len(votes[i]) >= 3 for i in side) for side in groups), f"a side did not vote, so nothing is tested: {votes}"
        assert max(floors.values()) <= base, f"a side finalized past the split at {base}: {floors}"
        for i in groups[0]:
            for j in groups[1]:
                announce(i, node_ip(j))
                announce(j, node_ip(i))
        ok, snap = wait_converged(n, 1200)
        assert ok, f"the sides did not rejoin: {snap}"
        assert_no_purge(homes, range(n))
        print(f"[halves] PASS — rejoined by ordinary rollback at {snap[0]}")
        return True
    finally:
        teardown(procs)


def _git(*args):
    return subprocess.run(["git", "-c", "safe.directory=*", "-C", REPO, *args], check=True, capture_output=True, text=True).stdout


def code_tree(dest, ref=None):
    """A throwaway copy of the code: commit `ref`, or this working tree as it stands. The kernels are this tree's built
    ones, linked in; the copied Rust sources are dated before them, or the node would call them stale and rebuild."""
    os.makedirs(dest)
    if ref:
        archive = subprocess.Popen(["git", "-c", "safe.directory=*", "-C", REPO, "archive", ref], stdout=subprocess.PIPE)
        subprocess.run(["tar", "-x", "-C", dest], stdin=archive.stdout, check=True)
        assert archive.wait() == 0, f"no such commit: {ref}"
    else:
        # -co: a file not yet added to git is part of the tree too; without it a new module was missing on every updated
        # node and all of them died at import (2026-12-23)
        names = [n for n in _git("ls-files", "-z", "-co", "--exclude-standard").split("\0")
                 if n and os.path.isfile(os.path.join(REPO, n))]
        subprocess.run(["cp", "-P", "--parents", "--", *names, dest], cwd=REPO, check=True)
    for root, _dirs, files in os.walk(os.path.join(dest, "native")):
        for f in files:
            os.utime(os.path.join(root, f), (0, 0), follow_symlinks=False)
    for so in glob.glob(os.path.join(REPO, "native", "*", "*.so")) + glob.glob(os.path.join(REPO, "native", "*", "target", "release", "*.so")):
        link = os.path.join(dest, os.path.relpath(so, REPO))
        os.makedirs(os.path.dirname(link), exist_ok=True)
        if not os.path.lexists(link):
            os.symlink(os.path.realpath(so), link)
    return dest


def add_gate(tree, height):
    """A consensus rule that starts at `height`: every block's reward is one unit higher. It is in the block hash, so old
    and new code part at exactly that block, with no transaction needed to show it."""
    path = os.path.join(tree, "ops", "block_ops.py")
    with open(path) as f:
        src = f.read()
    old = '"reward": get_block_reward(),'
    assert src.count(old) == 1, "derive_header changed: point add_gate at the header's reward again"
    with open(path, "w") as f:
        f.write(src.replace(old, f'"reward": get_block_reward() + (1 if block_number >= {height} else 0),'))


def block_hash(i, number):
    """Node i's block at that height, or None when it has none."""
    try:
        with urllib.request.urlopen(f"http://{node_ip(i)}:{PORT}/get_block?number={number}&hash_only=1", timeout=8) as r:  # nosec B310 # own loopback nodes
            return json.loads(r.read().decode()).get("block_hash")
    except urllib.error.HTTPError:
        return None


def finalized(nodes):
    return min(status(i).get("ffg_finalized", 0) for i in nodes)


def wait_finalized(nodes, height, deadline_s):
    t0 = time.time()
    while time.time() - t0 < deadline_s:
        if finalized(nodes) >= height:
            return True
        time.sleep(3)
    return False


def scenario_upgrade():
    """#96: an update wave is a mixed fleet for minutes, and a gate can fire while a node is still on the old code. Five
    voting nodes start on the old release; four take this one, one by one; two epochs of finality must follow while the
    fleet is mixed. At the gate the late node must part from the fleet (or the gate tested nothing), the four must go on
    building and finalizing, and the late node, once updated, must rejoin by ordinary rollback."""
    n, late, epoch_s = 5, 4, EPOCH * BLOCK_TIME * 6
    ref = os.environ.get("NADO_TESTNET_OLD", "origin/main")
    code = temp_dir("nado-forknet-code-")
    _LIVE_DIRS.append(code)
    procs, fleet = [], [i for i in range(n) if i != late]
    try:
        old, new = code_tree(os.path.join(code, "old"), ref), code_tree(os.path.join(code, "new"))
        print(f"[upgrade] from {ref} ({_git('rev-parse', '--short', ref).strip()}) to this tree", flush=True)
        procs, homes, _keys, _tmp = launch(n, [list(range(n))] * n, stagger=True, shares=100_000, tree=old)
        assert wait_all_up(n), "nodes failed to boot"
        assert wait_finalized(range(n), EPOCH, 5 * epoch_s), f"the old release alone does not finalize: {heights(n)}"
        ok, snap = wait_converged(n, 60 * BLOCK_TIME)
        assert ok, f"no common chain before the wave: {snap}"
        before, base = finalized(range(n)), max(h for h, _ in snap.values())
        gate = base + 5 * EPOCH
        add_gate(new, gate)
        print(f"[upgrade] common chain at {base}, final {before}; the wave starts, the gate is {gate}", flush=True)
        for i in fleet:
            teardown([procs[i]])
            procs[i] = start(homes[i], new)
            _LIVE_PROCS.append(procs[i])
            time.sleep(5 + secrets.randbelow(20))         # nodes update apart from each other, and some overlap in restarting
        assert wait_all_up(n), "a node did not come back on the new code"
        ok, snap = wait_converged(n, 60 * BLOCK_TIME)
        assert ok, f"the mixed fleet does not agree: {snap}"
        assert wait_finalized(range(n), before + 2 * EPOCH, 4 * epoch_s), f"the mixed fleet stopped finalizing at {finalized(range(n))}"
        at = max(h for h, _ in heights(n).values())
        assert at < gate, f"the gate fired at {gate} before the mixed fleet was judged (now {at})"
        print(f"[upgrade] mixed fleet at {at}, final {finalized(range(n))}", flush=True)

        assert wait_height(fleet, gate + 10, (gate + 10 - at) * BLOCK_TIME * 6 + 300), f"the fleet stopped at the gate: {heights(n)}"
        ref_hash = block_hash(fleet[0], gate)
        assert ref_hash and all(block_hash(i, gate) == ref_hash for i in fleet), "the updated nodes disagree on the gate's block"
        assert block_hash(late, gate) != ref_hash, "the late node accepted the gate's block, so nothing is tested"
        assert wait_finalized(fleet, gate, 5 * epoch_s), f"finality did not pass the gate: {finalized(fleet)}"
        print(f"[upgrade] past the gate: heights {heights(n)}, final {finalized(fleet)}; the late node updates", flush=True)

        teardown([procs[late]])
        procs[late] = start(homes[late], new)
        _LIVE_PROCS.append(procs[late])
        assert wait_all_up(n), "the late node did not come back"
        ok, snap = wait_converged(n, 900)
        assert ok, f"the late node did not rejoin: {snap}"
        assert block_hash(late, gate) == ref_hash, "the late node kept its own block at the gate"
        assert_no_purge(homes, range(n))
        print(f"[upgrade] PASS — one chain at {snap[late][0]}, no purge", flush=True)
        return True
    finally:
        teardown(procs)
        subprocess.run(["rm", "-rf", code], check=False)


def scenario_wedge():
    """L1-1 (backstop external-corroboration clamp). The wedge: a node producing ALONE past the backstop
    hard-locks its own branch — tip-minus-backstop crosses the (recent) fork ancestor — and when its
    branch then LOSES, only the destructive dead-fork purge can move it. The clamp freezes the backstop
    while nobody vouches, so the loser rejoins by an ordinary deep reorg.

    Shape (matters!): the fork ancestor must be RECENT — a genesis-partitioned net gives both sides hard
    floors above their only common ancestor and proves nothing. So: converge all 5 meshed (staggered),
    then PARTITION BY RESTART with rewritten peer meshes (lone node solo w/ min_peers=0, majority of 4),
    let the lone side outrun the shrunken backstop, freeze it while the majority pulls strictly heavier,
    heal via /announce_peer, and require the lone node to converge with NO purge in its log.
    Re-execs itself with NADO_TESTNET_BACKSTOP=30 if unset."""
    if os.environ.get("NADO_TESTNET_BACKSTOP") is None:
        env = dict(os.environ, NADO_TESTNET_BACKSTOP="30")
        r = subprocess.run([sys.executable, os.path.abspath(__file__), "wedge"], env=env)
        return r.returncode == 0
    backstop = int(os.environ["NADO_TESTNET_BACKSTOP"])
    n = 5
    meshes = [list(range(n))] * n
    procs, homes, keys, tmp = launch(n, meshes, stagger=True)
    try:
        assert wait_all_up(n), "nodes failed to boot"
        ok, snap = wait_converged(n, 60 * BLOCK_TIME)
        assert ok, f"shared-prefix convergence failed: {snap}"
        fork_base = min(h for h, _ in snap.values())
        print(f"[wedge] shared prefix to {fork_base}; partitioning by restart (backstop {backstop})")
        partition(procs, homes, keys, [[0], [1, 2, 3, 4]])
        # ---- lone side outruns the backstop past the shared prefix ----
        lone_target = fork_base + backstop + 12
        assert wait_height([0], lone_target, (backstop + 40) * BLOCK_TIME * 6 + 300), \
            f"lone node failed to outrun the backstop: {heights(n)}"
        # ---- freeze the lone side so the majority branch ends strictly heavier ----
        procs[0].send_signal(signal.SIGSTOP)
        lone_h = heights(1).get(0, (0, ""))[0] or lone_target
        assert wait_height([1, 2, 3, 4], lone_h + 8, 40 * BLOCK_TIME * 6 + 300), \
            f"majority failed to outweigh the lone branch: {heights(n)}"
        procs[0].send_signal(signal.SIGCONT)
        hs = heights(n)
        print(f"[wedge] pre-heal: {hs}")
        # ---- heal ----
        healed = 0
        for j in (1, 2, 3, 4):
            healed += announce(0, node_ip(j)) + announce(j, node_ip(0))
        print(f"[wedge] partition healed ({healed} announcements)")
        ok, snap = wait_converged(n, 600)
        assert ok, f"lone node failed to converge after heal: {snap}"
        assert_no_purge(homes, [0])                # a purge here means the backstop clamp failed
        print(f"[wedge] PASS — lone node rejoined by ordinary reorg at {snap[0]}")
        return True
    finally:
        teardown(procs)


SCENARIOS = {"behind": scenario_behind, "split": scenario_split, "halves": scenario_halves, "swarm": scenario_swarm,
             "wedge": scenario_wedge, "upgrade": scenario_upgrade, "clean": clean}


import atexit


@atexit.register
def _reap():
    for p in _LIVE_PROCS:
        try:
            p.send_signal(signal.SIGCONT)
            p.kill()
        except Exception:
            pass


def main():
    names = sys.argv[1:] or ["behind", "split", "wedge"]
    results = {}
    for name in names:
        print(f"===== scenario: {name} =====", flush=True)
        try:
            results[name] = bool(SCENARIOS[name]())
        except AssertionError as e:
            print(f"[{name}] FAIL — {e}", flush=True)
            results[name] = False
        except Exception as e:
            print(f"[{name}] ERROR — {type(e).__name__}: {e}", flush=True)
            results[name] = False
        while _LIVE_DIRS:
            kept = finish(_LIVE_DIRS.pop(0), results[name])
            if kept:
                print(f"[{name}] logs kept in {kept}", flush=True)
    print("===== results =====")
    for k, v in results.items():
        print(f"  {k}: {'PASS' if v else 'FAIL'}")
    sys.exit(0 if all(results.values()) else 1)


if __name__ == "__main__":
    main()

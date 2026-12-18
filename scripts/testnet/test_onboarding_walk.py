#!/usr/bin/env python3
"""A NEWCOMER'S FIRST VISIT, end to end: the REAL wallet page in a headless browser against a throwaway testnet.

Why it exists: every piece of onboarding had a fixture test and nothing walked it. The tester who found that the
renewer called a new address "Network unreachable", that a failed Start told its reason below the fold, and that the
airdrop refused every address the wallet shows, found it by walking it. This walks it (scripts/testnet/
wallet_onboarding.mjs, fresh browser profile, real clicks): arrive by a referral link, a wallet is made, the address
shown is one the node's own validate_address accepts, the referral is remembered, the backup opens, coins sent to the
shown address appear, a Send through the confirm dialog lands, a reload keeps the wallet, Start collecting reaches the
device step and the register names the referrer (or the reason it was refused is in view), the desktop apps say where
they live, every official site is one tap away. The payment is then confirmed on EVERY node through its HTTP API.

The one hop this cannot walk: a device statement the chain ACCEPTS. A browser's virtual authenticator is certified by no
vendor, and a test-only root in consensus would be a backdoor, so the accepting registration is covered offline by
tests/test_every_identity_class_can_renew.py over recorded real statements.

Usage: python3 scripts/testnet/test_onboarding_walk.py [n] [seconds]      (exit 0 iff every step passed)
"""
import os
import tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-onboarding-")   # BEFORE any nado import (CLAUDE.md rule 4)
import json                                                         # noqa: E402
import subprocess                                                   # noqa: E402
import sys                                                          # noqa: E402
import threading                                                    # noqa: E402
import time                                                         # noqa: E402
import urllib.request                                               # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, REPO)
sys.path.insert(0, HERE)
import run_testnet as RT                                            # noqa: E402
RT.PORT = int(os.environ.get("NADO_ONBOARDING_PORT", "9773"))      # a free port: prod 9173, the other scenarios 9373-9700
from signatures import generate_keydict                             # noqa: E402
from ops.transaction_ops import draft_transaction, create_transaction  # noqa: E402
from ops.address_ops import validate_address                        # noqa: E402
import protocol as P                                                # noqa: E402

PORT = RT.PORT
COIN = 10_000_000_000


def url(i, path):
    return f"http://{RT.node_ip(i)}:{PORT}{path}"


def get(i, path, timeout=6):
    with urllib.request.urlopen(url(i, path), timeout=timeout) as r:  # nosec B310 # loopback testnet harness: literal http:// to its own 127.0.0.x nodes
        return json.loads(r.read().decode())


def post(i, path, body):
    req = urllib.request.Request(url(i, path), data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=15) as r:  # nosec B310 # loopback testnet harness: literal http:// to its own 127.0.0.x nodes
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return {"result": False, "message": e.read().decode()[:300]}


def fresh_chain_tree(workdir):
    """The tree the nodes run from: THIS checkout with CHAIN_GENERATION bumped, i.e. the rules a fresh chain starts with
    (every gate `<h> if CHAIN_GENERATION == <live> else 1` live from block 1). On the live generation a loopback chain at
    height 300 is below gates mainnet passed long ago, so the walk measured the testnet, not the wallet: run 4 of
    2026-12-18 had every Send refused "alg must be one of mldsa65, mldsa87, slhdsa128s" because a new wallet signs with
    SLH-DSA-128f (SLHDSA128F_HEIGHT 609480). Top-level modules are COPIED (python resolves a symlinked script's own
    directory, so `import protocol` must find the copy), directories are symlinked; nothing in the checkout changes."""
    import re
    tree = os.path.join(workdir, "tree")
    os.makedirs(tree)
    for name in os.listdir(REPO):
        src, dst = os.path.join(REPO, name), os.path.join(tree, name)
        if name == "protocol.py":
            text, n = re.subn(r"^CHAIN_GENERATION = (\d+)", lambda m: f"CHAIN_GENERATION = {int(m.group(1)) + 1}", open(src).read(), count=1, flags=re.M)
            assert n == 1, "protocol.py names CHAIN_GENERATION on a line of its own"
            open(dst, "w").write(text)
        elif os.path.isfile(src) and name.endswith(".py"):
            open(dst, "w").write(open(src).read())
        else:
            os.symlink(src, dst)
    return tree


def main():
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    run_seconds = int(sys.argv[2]) if len(sys.argv) > 2 else 900
    workdir = tempfile.mkdtemp(prefix="nado_onboarding_")
    tree = fresh_chain_tree(workdir)
    print(f"[onboarding] nodes run the fresh-chain rules: generation {P.CHAIN_GENERATION + 1} ({tree})", flush=True)
    print(f"[onboarding] {n} nodes, budget {run_seconds}s, workdir {workdir}", flush=True)
    keys = [generate_keydict() for _ in range(n)]
    bond_manifest = sorted(({"address": k["address"], "bonded": P.B_MIN} for k in keys), key=lambda e: e["address"])
    homes = [os.path.join(workdir, f"node{i}") for i in range(n)]
    alloc = [{"address": keys[0]["address"], "balance": 100 * COIN, "bonded": P.B_MIN}]
    for i in range(n):
        RT.seed_node(homes[i], i, keys, bond_manifest)
        json.dump(alloc, open(os.path.join(homes[i], "nado", "private", "genesis_alloc.dat"), "w"))
    REFERRER = keys[n - 1]["address"]                # the friend whose /r/ link the newcomer followed
    PAYEE = generate_keydict()["address"]

    def launch(i):
        # this testnet's OWN genesis, not the real chain's carried state (test_scheme_wallet.py says why)
        env = dict(os.environ, HOME=homes[i], NADO_TESTNET="1", NADO_GENESIS_CARRY=os.path.join(homes[i], "no_genesis_carry.dat"),
                   NADO_EXEC_GENESIS=os.path.join(homes[i], "no_exec_genesis.json"))
        logf = open(os.path.join(homes[i], "node.log"), "a")
        return subprocess.Popen([sys.executable, "nado.py"], cwd=tree, env=env, stdout=logf, stderr=subprocess.STDOUT)

    procs = [launch(i) for i in range(n)]
    walk = None
    try:
        genesis, converged = None, False
        deadline = time.time() + run_seconds // 2
        while time.time() < deadline and not converged:
            sts = [RT.status(i) for i in range(n)]
            if all("error" not in s for s in sts):
                genesis = genesis or sts[0].get("latest_block_hash")
                tips = {s.get("latest_block_hash") for s in sts}
                converged = len(tips) == 1 and next(iter(tips)) != genesis
            if not converged:
                time.sleep(5)
        if not converged:
            print("[onboarding] RESULT: FAIL — the testnet never converged on a block past genesis", flush=True)
            print("".join(open(os.path.join(homes[0], "node.log")).readlines()[-20:]), flush=True)
            return 2
        print("[onboarding] fleet converged; a newcomer opens node1's wallet through a referral link", flush=True)
        walk = subprocess.Popen(["node", os.path.join(HERE, "wallet_onboarding.mjs"), url(1, "/wallet"), REFERRER, PAYEE],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        timer = threading.Timer(max(900, run_seconds), walk.kill)
        timer.start()
        steps, shown, funded = [], None, None
        for line in walk.stdout:
            print("[onboarding] " + line.rstrip(), flush=True)
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if "step" in msg:
                steps.append(msg)
            if "shown" in msg:
                shown = msg["shown"]
                ok = validate_address(shown, allow_reserved=False) is True
                steps.append({"step": "the node's own validate_address accepts the address the wallet shows", "ok": ok})
                print(f"[onboarding] validate_address({shown}) -> {ok}", flush=True)
            if "fund" in msg:
                # a friend pays the address the newcomer was shown — exactly what the page displayed, nothing derived
                funded = msg["fund"]
                t = int(get(0, "/get_latest_block")["block_number"])
                d = draft_transaction(keys[0]["address"], funded, 3 * COIN, keys[0]["public_key"], int(time.time()), "", t + 40)
                d["chain_id"] = P.CHAIN_ID
                print(f"[onboarding] paying the shown address: {post(0, '/submit_transaction', create_transaction(d, keys[0]['private_key'], P.MIN_TX_FEE))}", flush=True)
        walk.wait()
        timer.cancel()
        err = walk.stderr.read().strip()
        if err:
            print("[onboarding] stderr: " + err[-600:], flush=True)
        ok_all = walk.returncode == 0 and bool(steps) and all(s["ok"] for s in steps)
        steps_ok = sum(1 for s in steps if s["ok"])
        # independent confirmation on EVERY node: the newcomer's Send paid the payee, and the newcomer's account exists
        for i in range(n):
            try:
                a = int(get(i, f"/get_account?address={PAYEE}").get("balance", 0))
            except Exception:
                a = 0
            try:
                b = int(get(i, f"/get_account?address={funded}").get("balance", 0)) if funded else 0
            except Exception:
                b = 0
            good = a >= COIN and 0 < b < 3 * COIN
            print(f"[onboarding] node{i}: payee {a} raw, newcomer {b} raw -> {'ok' if good else 'WRONG'}", flush=True)
            ok_all = ok_all and good
        print(f"\n[onboarding] {steps_ok}/{len(steps)} steps; RESULT: {'PASS' if ok_all else 'FAIL'}", flush=True)
        if not ok_all:
            print("".join(open(os.path.join(homes[1], "node.log")).readlines()[-25:]), flush=True)
        return 0 if ok_all else 2
    finally:
        if walk and walk.poll() is None:
            walk.kill()
        for p in procs:
            try:
                p.terminate()
            except Exception:
                pass


if __name__ == "__main__":
    sys.exit(main())

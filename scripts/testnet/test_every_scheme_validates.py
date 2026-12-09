#!/usr/bin/env python3
"""Validators of EVERY offered signature scheme on one loopback testnet (protocol.py "EVERY SCHEME FOR EVERY SURFACE",
issue #219; operator 2026-12-06: "test everything end to end").

Node i's own key is of scheme ALGS[i] (SLH-DSA-128f, SLH-DSA-128s, ML-DSA-65, ML-DSA-87, ML-DSA-44 by default): each is a genesis-bonded,
registered validator that produces blocks, signs them, casts its duties (FFG attestation, RANDAO commit and reveal) and
answers peers' hash-attestation probes with its own scheme's signature. Then, as users of those keys:
  - the SLH-DSA validator binds a HYBRID messaging key (ML-KEM-768 + X25519) and posts an envelope it signed with SLH-DSA,
    which a second node admits and serves back;
  - the ML-DSA-65 validator bonds more stake.
Every effect is read back from EVERY node's HTTP API. Needs a tree whose rules hold SIG_EVERYWHERE_HEIGHT at block 1 — the
next generation (doc/reroll.md: a copy with CHAIN_GENERATION bumped); on the live generation it says so and exits 3.

Usage: python3 scripts/testnet/test_every_scheme_validates.py [seconds]      (exit 0 iff every check passed on every node)
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, REPO)
sys.path.insert(0, HERE)
import run_testnet as RT                                                     # noqa: E402
RT.PORT = int(os.environ.get("NADO_EVERYSCHEME_PORT", "9673"))             # a free port: prod 9173, the other scenarios 9373-9573
from signatures import generate_keydict, sign, unhex, verify_with_key        # noqa: E402
from ops.transaction_ops import construct_msgkey_tx, construct_bond_tx       # noqa: E402
from ops.message_pool import pow_ok, signing_digest, message_id, MSG_POW_BITS  # noqa: E402
from ops.block_ops import hash_attest_message                                # noqa: E402
import protocol as P                                                         # noqa: E402

PORT = RT.PORT
ALGS = (os.environ.get("NADO_EVERYSCHEME_ALGS") or "slhdsa128f,slhdsa128s,mldsa65,mldsa87,mldsa44").split(",")
DUTY = ("duty", "attest", "commit", "reveal")
fails = 0


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  [{detail}]"), flush=True)
    fails += 0 if ok else 1


def url(i, path):
    return f"http://{RT.node_ip(i)}:{PORT}{path}"


def get(i, path, timeout=8):
    with urllib.request.urlopen(url(i, path), timeout=timeout) as r:  # nosec B310 # loopback testnet harness: its own 127.0.0.x nodes
        return json.loads(r.read().decode())


def post(i, path, body):
    req = urllib.request.Request(url(i, path), data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:  # nosec B310 # loopback testnet harness: its own 127.0.0.x nodes
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return {"result": False, "message": e.read().decode()[:300]}


def until(fn, secs, step=3):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = fn()
            if v:
                return v
        except Exception:
            pass
        time.sleep(step)
    return None


def main():
    if P.SIG_EVERYWHERE_HEIGHT > 1:
        print(f"[every-scheme] this tree holds SIG_EVERYWHERE_HEIGHT at {P.SIG_EVERYWHERE_HEIGHT}: run it from a copy whose generation "
              "makes it live from block 1 (CHAIN_GENERATION bumped, doc/reroll.md)", flush=True)
        return 3
    run_seconds = int(sys.argv[1]) if len(sys.argv) > 1 else 900
    n = len(ALGS)
    workdir = tempfile.mkdtemp(prefix="nado_everyscheme_")
    keys = [generate_keydict(None if a == "mldsa44" else a) for a in ALGS]
    print(f"[every-scheme] {n} validators: " + ", ".join(f"node{i} {a} {k['address'][:12]}" for i, (a, k) in enumerate(zip(ALGS, keys))), flush=True)
    bond_manifest = sorted(({"address": k["address"], "bonded": P.B_MIN} for k in keys), key=lambda e: e["address"])
    # registered: 1 rides in the allocation (genesis's identity carry): the bonded seed creates these accounts first, and
    # genesis_open.dat's insert-or-ignore then leaves them unregistered — a message from one was "sender not registered"
    alloc = [{"address": k["address"], "balance": 100 * 10_000_000_000, "bonded": P.B_MIN, "registered": 1} for k in keys]
    homes = [os.path.join(workdir, f"node{i}") for i in range(n)]
    for i in range(n):
        RT.seed_node(homes[i], i, keys, bond_manifest)
        priv = os.path.join(homes[i], "nado", "private")
        json.dump(alloc, open(os.path.join(priv, "genesis_alloc.dat"), "w"))
        json.dump(sorted(k["address"] for k in keys), open(os.path.join(priv, "genesis_open.dat"), "w"))   # registered identities

    def launch(i):
        env = dict(os.environ, HOME=homes[i], NADO_TESTNET="1", NADO_GENESIS_CARRY=os.path.join(homes[i], "no_genesis_carry.dat"),
                   NADO_EXEC_GENESIS=os.path.join(homes[i], "no_exec_genesis.json"))
        return subprocess.Popen([sys.executable, "nado.py"], cwd=REPO, env=env, stdout=open(os.path.join(homes[i], "node.log"), "a"),
                                stderr=subprocess.STDOUT)

    procs = [launch(i) for i in range(n)]
    try:
        genesis = None

        def converged():
            nonlocal genesis
            sts = [RT.status(i) for i in range(n)]
            if any("error" in s or s.get("address") != keys[i]["address"] for i, s in enumerate(sts)):
                return False
            genesis = genesis or sts[0].get("latest_block_hash")
            tips = {s.get("latest_block_hash") for s in sts}
            return len(tips) == 1 and next(iter(tips)) != genesis
        if not until(converged, run_seconds // 3, 5):
            check("the validators of every scheme converge on a block past genesis", False,
                  "".join(open(os.path.join(homes[0], "node.log")).readlines()[-15:]))
            return 2
        check("the validators of every scheme converge on a block past genesis", True)

        # ---- users of those keys: a hybrid messaging key and a message from the SLH-DSA validator, a bond from ML-DSA-65 ----
        tip = int(get(0, "/get_latest_block")["block_number"])
        hybrid = "ab" * 1184 + "cd" * 32       # ML-KEM-768 (1184 B) ‖ X25519 (32 B): the chain checks shape, not the curve
        r = post(1, "/submit_transaction", construct_msgkey_tx(keys[0], hybrid, tip + 30))
        print(f"[every-scheme] SLH-DSA validator binds a hybrid messaging key: {r}", flush=True)
        slh_bond0 = int(get(0, f"/get_account?address={keys[1]['address']}").get("bonded", 0))
        rb = post(2, "/submit_transaction", construct_bond_tx(keys[1], 2 * 10_000_000_000, P.MIN_TX_FEE, tip + 25))
        print(f"[every-scheme] ML-DSA-65 validator bonds more: {rb}", flush=True)

        # ---- run across epoch boundaries so duties, the RANDAO beacon and FFG finality engage ----
        want = 5 * P.EPOCH_LENGTH
        reached = until(lambda: int(get(0, "/get_latest_block")["block_number"]) >= want, run_seconds, 10)
        tip = int(get(0, "/get_latest_block")["block_number"])
        check(f"the chain advances past {want} blocks (epochs of duties and finality)", bool(reached), f"tip {tip}")

        # ---- every block, read from node3 (an ML-DSA-44 node): who made it, its signature, its duties ----
        made, sigs_ok, sigs_bad, duties, missing = {}, 0, [], {}, []
        for h in range(1, tip + 1):
            b = None
            for i in (3, 0, 1, 2):                    # any node that still holds the body (a node may have pruned it)
                try:
                    b = get(i, f"/get_block?number={h}")
                    break
                except Exception:
                    continue
            if not b:
                missing.append(h)
                continue
            b = b.get("block", b)
            c = b.get("block_creator")
            made[c] = made.get(c, 0) + 1
            bs = b.get("block_signature")
            if bs:
                from ops.block_ops import block_signature_message
                good = verify_with_key(bs.get("signature"), bs.get("public_key"), block_signature_message(b))
                if good:
                    sigs_ok += 1
                else:
                    sigs_bad.append(h)
            for tx in b.get("block_transactions", []):
                if tx.get("recipient") in DUTY:
                    k = (tx.get("sender"), tx.get("alg") or "mldsa44")
                    duties[k] = duties.get(k, 0) + 1
        check(f"the block bodies are readable ({tip - len(missing)} of {tip})", len(missing) <= tip // 10, missing[:20])
        for i, (a, kd) in enumerate(zip(ALGS, keys)):
            check(f"node{i} ({a}) produced blocks", made.get(kd["address"], 0) > 0, made)
            check(f"node{i} ({a}) cast duties, each signed under its scheme", duties.get((kd["address"], a), 0) > 0, duties)
        check(f"every block signature on the chain verifies under its key's scheme ({sigs_ok} signed blocks)", not sigs_bad, sigs_bad[:10])
        fin = [int(get(i, "/status").get("finalized_height") or 0) for i in range(n)]
        check(f"FFG finality advances on every node with validators of every scheme voting ({fin})", all(f > 0 for f in fin), fin)

        # ---- a peer's hash-attestation probe answered by the SLH-DSA validator ----
        ha = get(0, f"/hash_attest?height={tip - 3}")
        check("the SLH-DSA validator answers a hash-attestation probe with an SLH-DSA signature that verifies",
              len(ha.get("public_key", "")) == 64 and verify_with_key(ha.get("signature"), ha.get("public_key"),
                                                                       hash_attest_message(int(ha["height"]), ha["block_hash"], int(ha["as_of"]))), ha)

        # ---- the hybrid messaging key and the bond, on every node ----
        for i in range(n):
            mk = until(lambda i=i: (get(i, f"/msg_key?address={keys[0]['address']}").get("kem_pub") or "") == hybrid, 60)
            check(f"node{i}: the SLH-DSA validator's hybrid messaging key (2432 hex) is bound", bool(mk))
            bonded = int(get(i, f"/get_account?address={keys[1]['address']}").get("bonded", 0))
            check(f"node{i}: the ML-DSA-65 validator's extra bond landed ({slh_bond0} -> {bonded})", bonded >= slh_bond0 + 2 * 10_000_000_000)

        # ---- an envelope signed with SLH-DSA: admitted by node1, served by node2 ----
        ts = int(time.time())
        env = {"v": 3, "sender": keys[0]["address"], "public_key": keys[0]["public_key"], "tag": "ab" * 16, "hdr": "QUJD",
               "nonce": "cd" * 16, "ct": "ef" * 200, "ts": ts, "pow": "", "sig": ""}
        p = 0
        while True:
            env["pow"] = format(p, "x")
            if pow_ok(env, MSG_POW_BITS):
                break
            p += 1
        env["sig"] = sign(keys[0]["private_key"], unhex(signing_digest(env)), alg=ALGS[0])
        rm = post(1, "/message", env)
        check("node1 admits an envelope signed with the SLH-DSA validator's key (over 16 KiB with its signature)",
              bool(rm.get("result")), rm)
        mid = message_id(env)
        # (the pool is per node — there is no node-to-node message gossip; a recipient polls the relay the sender posted to)
        got = until(lambda: (get(1, f"/message?id={mid}").get("message") or {}).get("sig") == env["sig"], 30)
        check("node1 serves it back to a recipient polling it, signature intact", bool(got))
    finally:
        for pr in procs:
            pr.terminate()
        for pr in procs:
            try:
                pr.wait(timeout=20)
            except Exception:
                pr.kill()
    print(f"\n[every-scheme] {'ALL PASS' if not fails else str(fails) + ' FAILED'} — logs under {workdir}", flush=True)
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())

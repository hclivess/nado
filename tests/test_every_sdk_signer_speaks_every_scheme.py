"""Every SDK signer speaks every signature scheme (CLAUDE.md rule 12; the operator, 2026-12-14: "all transaction types
should support all transaction schemes. thats a hard rule").

static/nadotx.js is the shared JS signer (the DEX bot SDK static/nadodex.mjs and its MCP server sign through it). Until
2026-12-14 it knew ML-DSA-44 only: a bot handed the seed of an SLH-DSA-128f account derived some OTHER, ML-DSA-44 address
from it and traded as that, with no error. Pinned here, for each of mldsa44 / mldsa65 / mldsa87 / slhdsa128s / slhdsa128f,
running the SHIPPED modules under node with the vendored bundle:
  1. keyFromSeed derives the node's key (signatures._keydict_from_seed) and the node's address for that scheme;
  2. a transfer finalizeTx signs names its scheme (none for ML-DSA-44), meets the scheme's fee floor, and the node's
     validate_transaction accepts it from SIG_EVERYWHERE_HEIGHT; the same tx with its `alg` stripped is refused;
  3. NadoDex({key, alg}) trades as that address: the tx it submits verifies under the node's rules;
  4. NadoDex.keygen() makes an SLH-DSA-128f key unless a scheme is named, and prints its seed as "<alg>:<hex>", so the
     seed alone is the account (before: a bare seed read as ML-DSA-44 — another address); a bare seed stays ML-DSA-44;
  5. nadotx.js's fee units and MIN_TX_FEE equal protocol.py's (they are pinned copies: the SDK runs with no relay);
  6. the node's load_keys gives a keyfile of every scheme its own address, and no operator script (scripts/) re-derives
     a signer's address as ML-DSA-44 over it (scripts/deploy_game.py did, until 2026-12-14).
Run: python3 tests/test_every_sdk_signer_speaks_every_scheme.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-sdk-schemes-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import copy, json, logging, re, shutil as _sh, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import transaction_ops as T
from ops.account_ops import create_account
from ops.address_ops import make_address
import signatures as S

logger = logging.getLogger("sdkschemes"); logger.addHandler(logging.NullHandler())
fails = 0
SCHEMES = ["mldsa44", "mldsa65", "mldsa87", "slhdsa128s", "slhdsa128f"]
H = max(P.SIG_EVERYWHERE_HEIGHT, P.SIG_SCHEME_KEYS_HEIGHT, P.SLHDSA128F_HEIGHT) + 100


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  {detail}"))
    fails += 0 if ok else 1


def verdict(tx, h=H):
    try:
        T.validate_transaction(copy.deepcopy(tx), logger, block_height=h)
        return None
    except Exception as e:
        return str(e) or type(e).__name__


seeds = {a: "%02x" % (0x41 + i) * 32 for i, a in enumerate(SCHEMES)}
payee = S.generate_keydict()["address"]
drafts = {}
for a in SCHEMES:
    kd = S._keydict_from_seed(S.unhex(seeds[a]), None if a == "mldsa44" else a)
    create_account(kd["address"], balance=10 ** 12)
    drafts[a] = T.draft_transaction(kd["address"], payee, 1000, kd["public_key"], 0, "", H + 10)

JS = r"""
import { keyFromSeed, finalizeTx, SIG_FEE_UNITS, MIN_TX_FEE } from "./static/nadotx.js";
import { NadoDex } from "./static/nadodex.mjs";
import { writeFileSync } from "node:fs";
const inp = JSON.parse(process.argv[2]), out = { keys: {}, txs: {}, dex: {}, units: SIG_FEE_UNITS, min: MIN_TX_FEE };
for (const a of inp.schemes) {
  out.keys[a] = keyFromSeed(inp.seeds[a], a);
  const d = { ...inp.drafts[a] };
  out.txs[a] = finalizeTx(d, inp.seeds[a], 1000, a);
  let sent = null;
  const fetch = async (url, o) => {
    const body = url.endsWith("/status") ? { chain_id: inp.chainId }
      : url.includes("/get_latest_block") ? { block_number: inp.h }
      : (sent = JSON.parse(o.body), { result: true });
    return { ok: true, status: 200, json: async () => body };
  };
  const dex = new NadoDex({ key: inp.seeds[a], alg: a, fetch });
  await dex._submit(inp.payee, 1000, "", 1000);
  out.dex[a] = { address: dex.address, tx: sent };
}
out.keygen = NadoDex.keygen(); out.keygen65 = NadoDex.keygen("mldsa65");
const kg = NadoDex.keygen();
out.prefixed = new NadoDex({ key: kg.seed }).address === kg.address;                       // the printed seed is the account
out.bare = new NadoDex({ key: inp.seeds.mldsa44 }).address;                                // a bare seed: ML-DSA-44, as before
try { new NadoDex({ key: kg.seed, alg: "mldsa65" }); out.mismatch = "accepted"; } catch (e) { out.mismatch = String(e.message); }
writeFileSync(process.argv[3], JSON.stringify(out));
"""
node = _sh.which("node")
script = os.path.join(os.environ["HOME"], "sdk_schemes.mjs")       # in the test's own HOME; the shipped modules by path
res = os.path.join(os.environ["HOME"], "sdk_schemes.json")
open(script, "w").write(JS.replace("./static/", "file://" + os.path.join(ROOT, "static") + "/"))
inp = {"schemes": SCHEMES, "seeds": seeds, "drafts": drafts, "payee": payee, "chainId": P.CHAIN_ID, "h": H}
r = subprocess.run([node, script, json.dumps(inp), res], capture_output=True, text=True, timeout=900, cwd=ROOT)
out = json.load(open(res)) if r.returncode == 0 and os.path.exists(res) else {}
check("the SDK signs under node with the vendored bundle", bool(out), r.stderr[-1500:])
if out:
    for a in SCHEMES:
        kd = S._keydict_from_seed(S.unhex(seeds[a]), None if a == "mldsa44" else a)
        k = out["keys"][a]
        check(f"{a}: keyFromSeed derives the node's key and the node's address for the scheme",
              k["publicKey"] == kd["public_key"] and k["address"] == kd["address"]
              == make_address(kd["public_key"], alg=None if a == "mldsa44" else a), (k["address"], kd["address"]))
        tx = out["txs"][a]
        check(f"{a}: the tx names its scheme (none for ML-DSA-44)", tx.get("alg") == (None if a == "mldsa44" else a), tx.get("alg"))
        check(f"{a}: the fee meets the scheme's floor", tx["fee"] == P.MIN_TX_FEE * P.SIG_SCHEME_SIZES[a][2], tx["fee"])
        v = verdict(tx)
        check(f"{a}: the node accepts the SDK's transfer", v is None, v)
        if a != "mldsa44":
            bad = dict(tx); bad.pop("alg")
            check(f"{a}: ...and refuses it with its scheme stripped", verdict(bad) is not None)
        d = out["dex"][a]
        check(f"{a}: NadoDex trades as the scheme's own address", d["address"] == kd["address"], d["address"])
        st = d["tx"] or {}
        ok = (st.get("alg") == (None if a == "mldsa44" else a) and st.get("txid") == T.create_txid({k: v for k, v in st.items() if k not in ("txid", "signature")})
              and S.verify(st["signature"], st["public_key"], S.unhex(st["txid"]), alg=st.get("alg")))
        check(f"{a}: the tx NadoDex submits carries its scheme and verifies under the node's rules", ok, st.get("alg"))
    check("NadoDex.keygen() makes an SLH-DSA-128f key", out["keygen"]["alg"] == "slhdsa128f"
          and re.fullmatch(r"slhdsa128f:[0-9a-f]{64}", out["keygen"]["seed"]) is not None, out["keygen"])
    check("NadoDex.keygen(scheme) makes that scheme's key", out["keygen65"]["alg"] == "mldsa65")
    check("keygen's seed names its scheme, and handed back alone it is the same account",
          out["keygen"]["seed"].startswith("slhdsa128f:") and out["prefixed"] is True, out["keygen"]["seed"][:12])
    check("a bare seed is the ML-DSA-44 account, as before", out["bare"] == out["keys"]["mldsa44"]["address"])
    check("a seed whose scheme and `alg` disagree is refused, never guessed", out["mismatch"] != "accepted", out["mismatch"])
    check("nadotx.js's fee units equal protocol.SIG_SCHEME_SIZES", out["units"] == {a: P.SIG_SCHEME_SIZES[a][2] for a in SCHEMES},
          out["units"])
    check("nadotx.js's MIN_TX_FEE equals protocol.MIN_TX_FEE", out["min"] == P.MIN_TX_FEE, out["min"])

# 6
from ops.key_ops import load_keys
for a in SCHEMES:
    kd = S._keydict_from_seed(S.unhex(seeds[a]), None if a == "mldsa44" else a)
    kf = os.path.join(os.environ["HOME"], f"keys-{a}.dat")
    json.dump({"private_key": seeds[a], "public_key": kd["public_key"], "address": "stale",
               **({"alg": a} if a != "mldsa44" else {})}, open(kf, "w"))
    check(f"{a}: load_keys gives a keyfile its own scheme's address", load_keys(kf)["address"] == kd["address"])
_bad = []
for f in sorted(os.listdir(os.path.join(ROOT, "scripts"))):
    if f.endswith(".py"):
        for n, line in enumerate(open(os.path.join(ROOT, "scripts", f), encoding="utf-8"), 1):
            if re.search(r"make_address\(\s*\w+(\[\s*[\"']public_key[\"']\s*\]|\.get\(\s*[\"']public_key[\"']\s*\))\s*\)", line):
                _bad.append(f"scripts/{f}:{n}")
check("no operator script re-derives a signer's address without its scheme", not _bad, _bad)
print("ALL PASS" if not fails else f"{fails} FAILURES")
sys.exit(1 if fails else 0)

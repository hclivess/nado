"""The wallet's safety hold and its Cancel are what the node accepts (static/interface.js authHoldGo, holdBlocks, heldCancelGo;
protocol.py "DELAYED, CANCELLABLE TRANSFERS"; ops/auth_ops validate_auth_tx / apply_auth_tx; ops/account_ops held transfers).

Operator 2026-12-09, after Starknet L1's delayed transfers: "implement those two concepts". The wallet's OWN code is run —
extracted from static/interface.js and evaluated under node with the vendored crypto bundle the browser loads, its network
stubbed — and every transaction it builds goes through the node's validate_transaction and is applied. Pins:
  1. authHoldGo, confirmed with the recovery phrase, builds the hot + recovery config change that adds the hold: the node
     refuses it below TRANSFER_HOLD_HEIGHT and accepts and installs it from the gate;
  2. holdBlocks reads the installed hold (what the send dialog and the Protect card show), and 0 below the gate;
  3. a payment the hot key then signs is held by the node; heldCancelGo, signed by the hot key alone, builds the unhold the
     node accepts, and applying it returns the coins to the sender.

Run: python3 tests/test_the_wallets_safety_hold_and_its_cancel_are_what_the_node_accepts.py
"""
import os, sys, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-wallethold-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
os.environ["NADO_EXEC_STATE"] = os.path.join(os.environ["HOME"], "exec_state.json")
os.environ["NADO_EXEC_DA"] = os.path.join(os.environ["HOME"], "exec_da")
import copy, json, logging, subprocess
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
for d in ("index", "blocks", "logs", "peers"):
    os.makedirs(f"{os.environ['HOME']}/nado/{d}", exist_ok=True)
from genesis import create_indexers
create_indexers()
import protocol as P
from ops import kv_ops, auth_ops as A, transaction_ops as T
from ops.account_ops import create_account, get_account, reflect_transaction
import signatures as S

logger = logging.getLogger("wallethold"); logger.addHandler(logging.NullHandler())
fails = 0
if P.TRANSFER_HOLD_HEIGHT >= 1 << 59:              # the dormant placeholder: a reachable gate stands in
    P.TRANSFER_HOLD_HEIGHT = 50_000
POST, PRE = P.TRANSFER_HOLD_HEIGHT, P.TRANSFER_HOLD_HEIGHT - 1
SEEDS = {"hot": "a7" * 32, "rec": "b8" * 32}
HOT, REC = S.from_private_key(SEEDS["hot"]), S.from_private_key(SEEDS["rec"])
OWNER, PAYEE = HOT["address"], S.generate_keydict()["address"]


def check(name, ok, detail=""):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  {detail}"))
    fails += 0 if ok else 1


def verdict(tx, h):
    try:
        T.validate_transaction(copy.deepcopy(tx), logger, block_height=h)
        return None
    except Exception as e:
        return str(e) or type(e).__name__


SRC = open(os.path.join(ROOT, "static", "interface.js"), encoding="utf-8").read()


def fn_src(name):
    i = SRC.index("function " + name + "(")
    if SRC[i - 6:i] == "async ":
        i -= 6
    j = SRC.index("{", SRC.index(")", i))
    depth = 0
    while True:
        c = SRC[j]
        depth += c == "{"
        depth -= c == "}"
        if c == "}" and depth == 0:
            return SRC[i:j + 1]
        j += 1


def const_line(prefix):
    i = SRC.index(prefix)
    return SRC[i:SRC.index("\n", i)]


# the node's side: a protected account (hot + recovery, reconfig = both), funded, with its key on chain
create_account(OWNER, balance=10 ** 9)
create_account(PAYEE, balance=0)
kv_ops.account_set_field(OWNER, "public_key", HOT["public_key"])
CFG1 = {"v": 1, "keys": [HOT["public_key"], REC["public_key"]], "sign": ["ID", 0], "reconf": ["THRESHOLD", 2, [["ID", 0], ["ID", 1]]]}
kv_ops.account_set_field(OWNER, "auth", CFG1)

helpers = "\n".join([
    fn_src("jsonEscapeAscii"), fn_src("canonicalize"), fn_src("canonicalBytes"), fn_src("blake2bHash"), fn_src("makeAddress"),
    const_line("const SIG_ML44 ="), const_line("const SIG_DST_SLH ="), const_line("const SIG_DST_SLH_F ="), const_line("const SIG_SLH ="),
    const_line("const SIG_NAMES ="), fn_src("schemeLib"), fn_src("schemeKeygenInput"), "// the page signs in static/sign-worker.js; under node there is no worker, so finalizeTransaction signs inline (its fallback)\nconst _signOffThread = async () => null;", fn_src("schemeKeygen"), fn_src("schemeSign"), fn_src("schemeVerify"),
    fn_src("schemeOf"), fn_src("keypairFromPriv"), fn_src("createTxid"), fn_src("authKey"), fn_src("authKeyIn"),
    fn_src("schemeSignEntry"), fn_src("authBuildTx"), fn_src("authEffective"), fn_src("policySatisfied"),
    # every config the wallet builds goes through authWithRenewers (doc/renewal.md), the hold's too
    fn_src("policyKeys"), fn_src("authRenewOnly"), fn_src("authRenewers"), fn_src("authRemap"), fn_src("authWithRenewers"),
    const_line("const HOLD_CHOICES_H ="), fn_src("holdLive"), fn_src("holdHoursToBlocks"), fn_src("holdBlocks"),
    fn_src("holdIsProtected"), "let _authHoldTo = null;", fn_src("authHoldGo"), fn_src("heldCancelGo"),
])
js = r"""
const C = await import(process.argv[2]);
const { blake2b, bytesToHex, hexToBytes, ml_dsa44, ml_dsa65, ml_dsa87, slh_dsa_sha2_128s, slh_dsa_sha2_128f, shake256 } = C;
const IN = JSON.parse(process.argv[3]);
const P = IN.P;
const ADDR_PREFIX = P.ADDRESS_PREFIX, ADDR_BODY = P.ADDRESS_BODY, ADDR_CK = P.ADDRESS_CHECKSUM, CHAIN_ID = P.CHAIN_ID;
const DOMAIN_ADDRESS_V2 = P.DOMAIN_ADDRESS_V2, MIN_TX_FEE = P.MIN_TX_FEE, AUTH_FEE_PER_ENTRY = MIN_TX_FEE;
const _enc = new TextEncoder();
const i18 = (k, d, v) => String(d).replace(/\{(\w+)\}/g, (_, n) => (v && n in v ? v[n] : ""));
const nowSeconds = () => 1, randNonce = () => "abcdefgh", guardFrom = (h) => h, log = () => {};
const blocksToEta = (b) => b + " blocks";
const state = { latest: IN.post, wallet: null };
let sent = null, ACC = { auth: IN.cfg1 }, HELD = [];
const getLatestBlock = async () => ({ block_number: state.latest }), getAccount = async () => ACC;
const submitTransaction = async (t) => { sent = t; return { data: { result: true } }; };
const authWaitLanded = async () => true, authReady = async () => {};
const rpcJSON = async () => ({ ok: true, data: { held: HELD } });
const refreshHeld = async () => {}, refreshDashboard = async () => {};
const setTimeout = (f) => f();                                    // the cancel's landing poll, made instant
""" + helpers + r"""
const out = {};
const hot = keypairFromPriv(IN.seeds.hot), rec = keypairFromPriv(IN.seeds.rec);
const authRecoveryKeypair = async () => rec;
state.wallet = hot; state.authAcct = { address: hot.address, cfg: IN.cfg1, pending: null };
// 1. the hold change, confirmed with the recovery phrase
_authHoldTo = holdHoursToBlocks(1);
await authHoldGo();
out.holdTx = sent; out.blocks = holdHoursToBlocks(1);
// 2. what the wallet reads back once it is installed, at the gate and below it
state.authAcct.cfg = sent.data.cfg;
out.readPost = holdBlocks();
state.latest = IN.pre - 1; out.readPre = holdBlocks(); state.latest = IN.post;
// 3. the Cancel of a held payment, signed by the hot key alone
sent = null;
await heldCancelGo(IN.held.at, IN.held.txid);
out.unholdTx = sent;
(await import("node:fs")).writeFileSync(process.argv[4], JSON.stringify(out));
process.exit(0);
"""


def run_js(extra):
    node = shutil.which("node")
    script = os.path.join(os.environ["HOME"], "wallethold.mjs")
    open(script, "w").write(js)
    pexp = {k: getattr(P, k) for k in ("ADDRESS_PREFIX", "ADDRESS_BODY", "ADDRESS_CHECKSUM", "DOMAIN_ADDRESS_V2", "MIN_TX_FEE",
                                       "SIG_SCHEME_SIZES", "CHAIN_ID", "TRANSFER_HOLD_HEIGHT", "HOLD_MAX", "AUTH_DELAY")}
    inp = {"P": pexp, "seeds": SEEDS, "cfg1": CFG1, "post": POST, "pre": PRE, **extra}
    res = os.path.join(os.environ["HOME"], "wallethold.json")
    r = subprocess.run([node, script, os.path.join(ROOT, "static", "vendor", "nado-crypto.js"), json.dumps(inp), res],
                       capture_output=True, text=True, timeout=300, cwd=ROOT)
    return (json.load(open(res)) if r.returncode == 0 and os.path.exists(res) else {}), r.stderr[-1500:]


if not shutil.which("node"):
    print("SKIP  node is not installed")
    sys.exit(0)

# the node holds a hot-key payment once the hold is installed — made first, so the wallet's Cancel has a real row to name
HOLD_BLOCKS = max(1, round(P.HOLD_MAX * 1 / 24))
held_cfg = dict(CFG1, v=2, hold=HOLD_BLOCKS)
pay = T.sign_entries({"sender": OWNER, "recipient": PAYEE, "amount": 5000, "fee": P.MIN_TX_FEE, "timestamp": 1, "data": "",
                      "nonce": "holdpay1", "max_block": POST + 20, "chain_id": P.CHAIN_ID}, [HOT])

out, err = run_js({"held": {"at": POST + HOLD_BLOCKS, "txid": pay["txid"]}})
check("the wallet's hold and cancel code runs under node with the vendored bundle", bool(out), err)
if out:
    h = out["holdTx"]
    check("1. authHoldGo builds a hot + recovery config change adding the 1 h hold, keys and policies untouched",
          h["recipient"] == "auth" and h["data"] == {"op": "set", "cfg": held_cfg, "pop": {}} and len(h["signature"]) == 2
          and out["blocks"] == HOLD_BLOCKS, json.dumps(h.get("data"))[:300])
    v_pre, v_post = verdict(h, PRE), verdict(h, POST)
    check("1. the node refuses it below the gate and accepts it from the gate", v_pre is not None and v_post is None, (v_pre, v_post))
    A.apply_auth_tx(h, POST, logger)
    check("1. applied, the account holds its payments", get_account(OWNER)["auth"].get("hold") == HOLD_BLOCKS)
    check("2. holdBlocks reads the installed hold, and 0 below the gate", out["readPost"] == HOLD_BLOCKS and out["readPre"] == 0,
          (out["readPost"], out["readPre"]))
    # the payment lands at POST and is held
    v = verdict(pay, POST)
    check("3. a hot-key payment validates", v is None, v)
    bal0 = get_account(OWNER)["balance"]
    reflect_transaction(pay, logger, block_height=POST)
    rows = kv_ops.hold_rows()
    check("3. the node holds it until the release block", rows == [(POST + HOLD_BLOCKS, pay["txid"], [OWNER, PAYEE, 5000])], rows)
    u = out["unholdTx"]
    check("3. heldCancelGo builds an unhold naming that row, signed by the hot key alone",
          u and u["data"] == {"op": "unhold", "at": POST + HOLD_BLOCKS, "txid": pay["txid"]} and len(u["signature"]) == 1, u and u.get("data"))
    v = verdict(u, POST + 1)
    check("3. the node accepts the wallet's cancel before the release", v is None, v)
    reflect_transaction(u, logger, block_height=POST + 1)
    check("3. applied, the coins are back with the sender (less the two fees) and nothing is held",
          get_account(OWNER)["balance"] == bal0 - 2 * P.MIN_TX_FEE and not kv_ops.hold_rows(), get_account(OWNER)["balance"] - bal0)

print("\nALL PASS — the wallet's safety hold and its cancel are what the node accepts" if not fails else f"\nFAILED: {fails}")
sys.exit(1 if fails else 0)

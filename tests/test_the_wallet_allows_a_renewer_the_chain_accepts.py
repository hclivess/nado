"""THE WALLET ALLOWS A RENEWER THE CHAIN ACCEPTS (#228, doc/renewal.md "The one-time Allow"; static/interface.js RENEWERS,
renewOfferTake / renewOfferValid / renewersSet / authWithRenewers).

A renewer (apps/nado-renew: the tray app, the headless command) opens the wallet with #renew=<account>.<its key>.<proof>.
This walks that journey with the wallet's REAL functions, lifted out of static/interface.js and run in node (only the
network and the clock stubbed), against the REAL node validation and apply:
  1. the wallet takes the offer from the fragment and scrubs it from the address bar; its proof checks out under the
     wallet's own hashing, a tampered proof does not;
  2. Allow builds an auth tx the node ACCEPTS — the account's own key adding the renewer's key in a `renew` policy — and
     once applied, the renewer's own statement-free renewal (apps/nado-renew's shape) is accepted too;
  3. the wallet's other key changes keep an installed renewer: protecting the account (authWithRenewers over the
     protected config) keeps it and its policy, and the account still reads as protected, not "custom";
  4. "Remove" builds an auth tx the node accepts, after which the renewer is refused.
Run: NADO_TESTNET=1 NADO_ALLOW_PYTHON_KERNELS=1 python3 tests/test_the_wallet_allows_a_renewer_the_chain_accepts.py
"""
import os as _os, tempfile as _tempfile  # ISOLATION FIRST (CLAUDE.md rule 4)
_os.environ["HOME"] = _tempfile.mkdtemp(prefix="nado-renewer-wallet-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, _os.environ["HOME"], ignore_errors=True)
import json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_every_identity_class_can_renew as RC        # noqa: E402  fixtures only (Ledger, the anchor, sealed/land)
P, TO = RC.P, RC.TO
from ops.account_ops import create_account, get_account, reflect_transaction   # noqa: E402
from signatures import generate_keydict                                          # noqa: E402

R = RC.R
check = R.check
L, E0, MARGIN = P.EPOCH_LENGTH, RC.E0, RC.WALLET_MARGIN

JS = r"""
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const input = JSON.parse(readFileSync(0, "utf8"));
const src = readFileSync(join(input.root, "static", "interface.js"), "utf8");
const NC = await import(pathToFileURL(join(input.root, "static", "vendor", "nado-crypto.js")).href);
function grab(name) {
  let at = src.indexOf("\nasync function " + name + "(");
  if (at < 0) at = src.indexOf("\nfunction " + name + "(");
  if (at < 0) throw new Error("interface.js has no function " + name);
  let i = src.indexOf("{", at), depth = 0;
  for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) return src.slice(at + 1, i + 1); }
  throw new Error("unbalanced " + name);
}
const constLine = (name) => { const m = src.match(new RegExp("\\nconst " + name + " = [^\\n]+")); if (!m) throw new Error("no const " + name); return m[0]; };
const sent = [], logs = [];
let replaced = null;
const env = {
  state: { wallet: input.wallet, latest: input.tip }, CHAIN_ID: input.chain_id,
  P: { RENEW_KEY_HEIGHT: 1, SIG_SCHEME_SIZES: input.sizes, SIG_SCHEME_KEYS_HEIGHT: 1, SLHDSA128F_HEIGHT: 1 }, MIN_TX_FEE: input.min_fee,
  SIG_ML44: "mldsa44", ml_dsa44: NC.ml_dsa44, hexToBytes: NC.hexToBytes, bytesToHex: NC.bytesToHex, blake2b: NC.blake2b,
  schemeKeygen: (alg, seed) => NC.ml_dsa44.keygen(seed), schemeSign: (alg, sk, m) => NC.ml_dsa44.sign(sk, m),
  // the page's own libraries, by scheme (schemeLib's table)
  schemeVerify: (alg, pk, m, s) => { try { return ({ mldsa44: NC.ml_dsa44, mldsa65: NC.ml_dsa65, mldsa87: NC.ml_dsa87,
    slhdsa128s: NC.slh_dsa_sha2_128s, slhdsa128f: NC.slh_dsa_sha2_128f })[alg || "mldsa44"].verify(pk, m, s) === true; } catch (e) { return false; } },
  nowSeconds: () => input.now, randNonce: () => "abcdefgh", guardFrom: (h) => h,
  log: (l, m) => logs.push([l, m]), i18: (k, en) => en, authReady: async () => {},
  getLatestBlock: async () => ({ block_number: input.tip }), getAccount: async () => input.acc,
  submitTransaction: async (tx) => { sent.push(tx); return { data: { result: true } }; },
  authWaitLanded: async () => true, _abShort: (a) => a,
  location: { hash: input.hash || "", pathname: "/", search: "" },
  history: { replaceState: (a, b, u) => { replaced = u; } },
};
const PRE = "const {state, CHAIN_ID, P, MIN_TX_FEE, SIG_ML44, ml_dsa44, hexToBytes, bytesToHex, blake2b, schemeKeygen, schemeSign, " +
  "schemeVerify, nowSeconds, randNonce, guardFrom, log, i18, authReady, getLatestBlock, getAccount, submitTransaction, " +
  "authWaitLanded, _abShort, location, history} = env;\nconst _enc = new TextEncoder();\n" +
  ["AUTH_FEE_PER_ENTRY", "AUTH_MAX_KEYS", "RENEW_OFFER_RE"].map(constLine).join("\n") + "\n";
const FNS = ["jsonEscapeAscii", "canonicalize", "canonicalBytes", "blake2bHash", "createTxid", "schemeSignEntry", "authKey",
  "policySatisfied", "policyKeys", "authEffective", "authBuildTx", "authProtectedCfg", "authRenewOnly", "authRenewers",
  "authRemap", "authWithRenewers", "authCore", "authCoreIsSingle", "renewKeyLive", "renewOfferTake", "renewOfferValid",
  "renewersSet", "renewKeyIn", "schemeLive", "schemeKeysLive"];
const W = new Function("env", PRE + FNS.map(grab).join("\n") + "\nreturn {" + FNS.join(", ") + "};")(env);
const out = {};
for (const op of input.ops) {
  if (op === "take") { W.renewOfferTake(); out.offer = env.state.renewOffer || null; out.replaced = replaced; }
  if (op === "valid") out.valid = W.renewOfferValid(env.state.renewOffer);
  if (op === "tampered") { const o = { ...env.state.renewOffer, pop: env.state.renewOffer.pop.slice(0, -2) + (env.state.renewOffer.pop.endsWith("00") ? "11" : "00") }; out.tampered = W.renewOfferValid(o); }
  if (op === "allow") { const o = env.state.renewOffer; out.allow = await W.renewersSet(o.key, o.pop); out.tx = sent.at(-1) || null; }
  if (op === "remove") { out.remove = await W.renewersSet(null); out.tx = sent.at(-1) || null; }
  if (op === "protect") {
    const cur = W.authEffective(input.acc, input.tip), rec = input.rec;
    const cfg = W.authWithRenewers(W.authProtectedCfg(cur.v + 1, input.wallet, rec), W.authRenewers(cur));
    out.protected = { cfg, single: W.authCoreIsSingle(cfg), core: W.authCore(cfg), renewers: W.authRenewers(cfg) };
  }
}
out.logs = logs;
process.stdout.write(JSON.stringify(out));
"""
JS_PATH = os.path.join(os.environ["HOME"], "renewer_wallet.mjs")
open(JS_PATH, "w").write(JS)


def wallet(ops, owner, acc, tip, hash_="", rec=None):
    inp = {"root": RC.ROOT, "ops": ops, "wallet": {"address": owner["address"], "publicKey": owner["public_key"],
           "privateKey": owner["private_key"]}, "acc": acc, "tip": tip, "hash": hash_, "chain_id": P.CHAIN_ID,
           "sizes": {k: list(v) for k, v in P.SIG_SCHEME_SIZES.items()}, "min_fee": P.MIN_TX_FEE, "now": 1_800_000_000,
           "rec": rec}
    p = subprocess.run(["node", JS_PATH], input=json.dumps(inp), capture_output=True, text=True, timeout=120)
    if p.returncode:
        raise RuntimeError("wallet harness failed: " + p.stderr[-2000:])
    return json.loads(p.stdout)


def relay_acc(addr):
    """What the wallet reads: the account doc as the relay serves it (JSON round trip)."""
    return json.loads(json.dumps(get_account(addr, create_on_error=False) or {}))


def main():
    RC.kv_ops.close_all(); RC.kv_ops.init_env()
    live_gate = P.RENEW_KEY_HEIGHT
    P.RENEW_KEY_HEIGHT = 1
    ledger = RC.Ledger()
    owner, app = generate_keydict(), generate_keydict()
    create_account(owner["address"], balance=100 * P.MIN_TX_FEE)
    h0 = E0 * L + MARGIN
    tx0 = RC.sealed(owner, h0, ledger.statement(RC.challenge(owner["address"], h0)))
    check("the owner's Ledger is bound (bound for life)", RC.verdict(tx0, h0) is None, RC.verdict(tx0, h0))
    RC.land(tx0)

    pop = TO.renew_pop(owner["address"], app)
    frag = f"#renew={owner['address']}.{app['public_key']}.{pop}"
    tip = E0 * L + 120
    # 1. the offer
    w = wallet(["take", "valid", "tampered"], owner, relay_acc(owner["address"]), tip, frag)
    check("the wallet takes the offer from the fragment", (w["offer"] or {}).get("pk") == app["public_key"] and w["offer"]["addr"] == owner["address"], w.get("offer"))
    check("...and scrubs it from the address bar at once", w["replaced"] == "/", w["replaced"])
    check("its proof checks out under the wallet's own hashing (the node's renew_pop_message)", w["valid"] is True)
    check("a tampered proof does not", w["tampered"] is False)

    # 2. Allow -> an auth tx the node accepts; then the renewer renews
    w = wallet(["take", "allow"], owner, relay_acc(owner["address"]), tip, frag)
    tx = w["tx"]
    check("Allow sends one auth tx: the account's own key, the renewer's key in a renew policy, its proof",
          tx and tx["recipient"] == "auth" and tx["data"]["cfg"]["renew"] == ["ID", 1]
          and tx["data"]["cfg"]["keys"] == [owner["public_key"], app["public_key"]] and tx["data"]["pop"] == {app["public_key"]: pop}, tx and tx["data"]["cfg"])
    v = RC.verdict(tx, tip)
    check("the node ACCEPTS the wallet's Allow", v is None, v)
    reflect_transaction(tx, RC.logger, block_height=tip)
    mb = (E0 + 1400) * L + MARGIN
    ren = TO.sign_entries(TO.construct_register_tx(owner, mb), [app])
    v = RC.verdict(ren, mb - MARGIN) or RC.verdict(ren, mb)
    check("the renewer's own statement-free renewal is then accepted", v is None, v)
    w = wallet(["take", "allow"], owner, relay_acc(owner["address"]), tip, frag)
    check("allowing the same renewer again sends nothing", w["allow"] is True and w["tx"] is None, w)

    # 3. protecting the account keeps the renewer
    rec = generate_keydict()
    w = wallet(["protect"], owner, relay_acc(owner["address"]), tip, rec={"publicKey": rec["public_key"], "privateKey": rec["private_key"]})
    pc = w["protected"]
    check("protecting the account keeps the renewer and its renew policy",
          pc["renewers"] == [app["public_key"]] and pc["cfg"]["keys"][:2] == [owner["public_key"], rec["public_key"]]
          and pc["cfg"]["renew"] == ["ID", 2], pc["cfg"])
    check("...and the account reads as protected, not as a custom single key", pc["single"] is False and len(pc["core"]["keys"]) == 2)
    pcfg = pc["cfg"]
    ptx = TO.construct_auth_tx(owner["address"], [owner], {"op": "set", "cfg": pcfg,
                               "pop": {rec["public_key"]: TO.auth_pop(owner["address"], pcfg, rec)}}, P.MIN_TX_FEE, tip + 1)
    check("...a config the node accepts", RC.verdict(ptx, tip + 1) is None, RC.verdict(ptx, tip + 1))

    # 4. Remove -> accepted; the renewer is refused after
    w = wallet(["remove"], owner, relay_acc(owner["address"]), tip + 2)
    rtx = w["tx"]
    check("Remove sends a config without the renewer", rtx and "renew" not in rtx["data"]["cfg"] and rtx["data"]["cfg"]["keys"] == [owner["public_key"]], rtx and rtx["data"])
    v = RC.verdict(rtx, tip + 2)
    check("the node accepts the wallet's Remove", v is None, v)
    reflect_transaction(rtx, RC.logger, block_height=tip + 2)
    v = RC.verdict(TO.sign_entries(TO.construct_register_tx(owner, mb), [app]), mb)
    check("after Remove the renewer is refused (its key no longer authorizes the account)", v and "does not authorize this account" in v, v)
    check("...and the owner's own key still renews", RC.verdict(TO.construct_register_tx(owner, mb), mb) is None)

    # 5. A RENEWER OF EVERY OFFERED SCHEME (the operator, 2026-12-14: "we need to support all schemes, and will be probably
    # stepping away from ML-DSA-44"; apps/nado-renew makes new keys SLH-DSA-128f): the offer names its scheme, the wallet
    # verifies the proof under it and installs [alg, pubkey], the node accepts both the Allow and the renewal, and the
    # account read back is "already allowed" — never asked twice. The fixture's heights sit below the live scheme gates.
    live_g = P.SIG_SCHEME_KEYS_HEIGHT, P.SIG_EVERYWHERE_HEIGHT, P.SLHDSA128F_HEIGHT
    P.SIG_SCHEME_KEYS_HEIGHT = P.SIG_EVERYWHERE_HEIGHT = P.SLHDSA128F_HEIGHT = 1
    t = tip + 3
    for alg in P.SIG_SCHEMES_OFFERED:
        a = generate_keydict(None if alg == P.SIG_DEFAULT else alg)
        pop_a = TO.renew_pop(owner["address"], a)
        frag_a = f"#renew={owner['address']}.{alg}.{a['public_key']}.{pop_a}"
        key = a["public_key"] if alg == P.SIG_DEFAULT else [alg, a["public_key"]]
        w = wallet(["take", "valid", "tampered", "allow"], owner, relay_acc(owner["address"]), t, frag_a)
        check(f"{alg}: the wallet takes an offer that names its scheme, as the config will name the key",
              (w["offer"] or {}).get("key") == key and w["replaced"] == "/", w.get("offer") and w["offer"].get("key"))
        check(f"{alg}: its proof checks out under that scheme, a tampered one does not", w["valid"] is True and w["tampered"] is False)
        tx = w["tx"]
        check(f"{alg}: Allow installs [alg, pubkey] (bare for ML-DSA-44) with the proof keyed by the pubkey",
              tx and tx["data"]["cfg"]["keys"] == [owner["public_key"], key] and tx["data"]["pop"] == {a["public_key"]: pop_a}, tx and tx["data"]["cfg"])
        v = RC.verdict(tx, t)
        check(f"{alg}: the node ACCEPTS the wallet's Allow", v is None, v)
        reflect_transaction(tx, RC.logger, block_height=t)
        v = RC.verdict(TO.sign_entries(TO.construct_register_tx(owner, mb), [a]), mb)
        check(f"{alg}: the renewer's own renewal is then accepted", v is None, v)
        w = wallet(["take", "allow"], owner, relay_acc(owner["address"]), t, frag_a)
        check(f"{alg}: offered again, it is already allowed and nothing is sent", w["allow"] is True and w["tx"] is None, w.get("tx"))
        w = wallet(["remove"], owner, relay_acc(owner["address"]), t + 1)
        check(f"{alg}: Remove is accepted", RC.verdict(w["tx"], t + 1) is None, RC.verdict(w["tx"], t + 1))
        reflect_transaction(w["tx"], RC.logger, block_height=t + 1)
        t += 2
    bad = f"#renew={owner['address']}.slhdsa128f.{app['public_key']}.{pop}"
    w = wallet(["take", "valid"], owner, relay_acc(owner["address"]), t, bad)
    check("an offer whose key is not of the scheme it names is refused", w["valid"] is False)
    P.SIG_SCHEME_KEYS_HEIGHT, P.SIG_EVERYWHERE_HEIGHT, P.SLHDSA128F_HEIGHT = live_g

    P.RENEW_KEY_HEIGHT = live_gate
    R.done("ALL PASS — the wallet allows a renewer the chain accepts, keeps it through protection and removes it")


if __name__ == "__main__":
    main()

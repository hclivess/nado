"""THE ANDROID APP RENEWS ITS PHONE BY ITSELF, IN EVERY SIGNATURE SCHEME (#228 on the phone; CLAUDE.md rule 12).

The operator approved it on 2026-12-14 ("my decision is yes"): the NADO app (apps/nado-android) makes its own Keystore
statement and its own renew-only key, and renews the identity with no tap. What the phone sends is built by the app's
SHIPPED Java (Sig, Tx, Phone, Renew — run on this JVM by apps/nado-android/test/RenewTool.java), and judged by the node's
own validation and attestation kernel. The Keystore is the one part replaced: openssl mints the chain under a pinned test
root — a remotely-provisioned intermediate (60 days, under DEVICE_BIND_MAX_CERT_SECS) and a leaf whose key description
carries sha256 of the client data the app's code made, as the Keystore's would. For each of ML-DSA-44/65/87 and
SLH-DSA-128s/128f:
  1. the app's key from its stored seed is the node's key from that seed, and a NEW key is SLH-DSA-128f;
  2. THE HAND-OFF: the app's link carries its statement (`&phone=`), the WALLET's own code (renewOfferTake, b64urlStd,
     renewPhoneBind, buildRegisterTx out of static/interface.js) reads it back byte for byte and builds the register,
     which the node accepts at the link's tip and at landing; the account's devkey is then the app's binding key;
  3. the account installs the app's key with the app's proof of possession; the app reads itself as allowed (Renew.allowed
     over the relay's /get_account) and its lease as due at 80 %;
  4. THE RENEWAL: the app's register — a fresh statement from the same phone, signed by its renew key alone — is accepted
     at its tip and at landing, the lease moves past the old expiry, and the revert restores the state exactly;
  5. and only that: a statement after the attestation certificate rotated is refused (the app sees a binding key that is
     no longer the account's and offers the link again), and so is a leaf whose challenge is not this register's;
  6. the wallet refuses a hand-off whose landing block has passed, and submits nothing.
Run: NADO_TESTNET=1 NADO_ALLOW_PYTHON_KERNELS=1 python3 tests/test_the_android_app_renews_its_phone_in_every_scheme.py
"""
import os as _os, tempfile as _tempfile  # ISOLATION FIRST (CLAUDE.md rule 4): the fixtures module isolates again on import
_os.environ["HOME"] = _tempfile.mkdtemp(prefix="nado-android-renew-")
_os.environ["NADO_EXEC_STATE"] = _os.path.join(_os.environ["HOME"], "exec_state.json")
_os.environ["NADO_EXEC_DA"] = _os.path.join(_os.environ["HOME"], "exec_da")
import atexit, shutil; atexit.register(shutil.rmtree, _os.environ["HOME"], ignore_errors=True)
import base64, json, os, pwd, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_every_identity_class_can_renew as RC        # noqa: E402  fixtures only: its walks run under __main__
import test_a_renew_key_renews_its_own_device_and_nothing_else as RK   # noqa: E402  its install(), under __main__ too
P, TO, FX = RC.P, RC.TO, RC.FX
from ops.account_ops import create_account, get_account                          # noqa: E402
from ops.snapshot_ops import state_fingerprint                                   # noqa: E402
from signatures import generate_keydict, _keydict_from_seed, unhex                # noqa: E402

R = RC.R
check = R.check
HOME = os.environ["HOME"]
APP = os.path.join(RC.ROOT, "apps", "nado-android")
L, E0 = P.EPOCH_LENGTH, RC.E0
# the jars build.sh fetches and checks once (org.json, BouncyCastle), beside the release key — only READ here
JARS = os.environ.get("NADO_ANDROID_JARS") or os.path.join(pwd.getpwuid(os.getuid()).pw_dir, ".nado-android")
CP = [os.path.join(JARS, "json.jar"), os.path.join(JARS, "bcprov-jdk18on-1.80.jar")]


def java_consts():
    src = open(os.path.join(APP, "src", "com", "nadochain", "lease", "Renew.java")).read()
    import re
    return {k: int(re.search(rf"int {k} = (\d+);", src).group(1)) for k in ("MARGIN", "HANDOFF_MARGIN", "ANCHOR_OFFSET")}


def build():
    # NADO_ANDROID_CLS: classes already built — R8's shrunk output, to prove the shrink kept everything the APK signs with
    if os.environ.get("NADO_ANDROID_CLS"):
        return os.environ["NADO_ANDROID_CLS"]
    cls = os.path.join(HOME, "cls")
    srcs = [os.path.join(APP, "src", "com", "nadochain", "lease", f + ".java") for f in ("Sig", "Tx", "Phone", "Renew")]
    r = subprocess.run(["javac", "--release", "8", "-nowarn", "-cp", ":".join(CP), "-d", cls, *srcs,
                        os.path.join(APP, "test", "RenewTool.java")], capture_output=True, text=True)
    return cls if r.returncode == 0 else (None, r.stderr[-1500:])


def app(cls, *ops):
    inp, out = os.path.join(HOME, "in.json"), os.path.join(HOME, "out.json")
    json.dump({"ops": list(ops)}, open(inp, "w"))
    r = subprocess.run(["java", "-cp", ":".join([cls] + CP), "RenewTool", inp, out], capture_output=True, text=True, timeout=600)
    assert r.returncode == 0, r.stderr[-1500:]
    res = json.load(open(out))
    for o, x in zip(ops, res):
        assert "error" not in x, (o["op"], x["error"])
    return [x["ok"] for x in res] if len(ops) > 1 else res[0]["ok"]


# ---- the Keystore's part, minted: a phone is one remotely-provisioned intermediate; each statement a new leaf ----------
class Phone:
    n = 0

    def __init__(self, days="60"):
        Phone.n += 1
        self.inter = f"rkp_{Phone.n}"
        FX.signed(self.inter, f"/CN=Droid RKP {Phone.n}", "renew_root", ca_flag=True, days=days)

    def rotate(self):                                   # the provisioning service hands the phone a new certificate
        Phone.n += 1
        self.inter = f"rkp_{Phone.n}"
        FX.signed(self.inter, f"/CN=Droid RKP {Phone.n}", "renew_root", ca_flag=True, days="60")

    def statement(self, cls, sender, mb, chal_override=None):
        cd = app(cls, {"op": "client_data", "chain_id": P.CHAIN_ID, "sender": sender,
                       "anchor": RC.anchor(mb - P.POSW_ANCHOR_OFFSET), "max_block": mb})
        Phone.n += 1
        leaf = f"leaf_{Phone.n}"
        FX.key(leaf)
        chal = chal_override or cd["cdj_sha256"]
        kd = (f"1.3.6.1.4.1.11129.2.1.17=ASN1:SEQUENCE:kd\n[kd]\nav=INTEGER:300\nasl=ENUMERATED:1\n"
              f"kv=INTEGER:300\nksl=ENUMERATED:1\nchal=FORMAT:HEX,OCTETSTRING:{chal}\n"
              f"uid=FORMAT:HEX,OCTETSTRING:00\nsw=SEQUENCE:empty\ntee=SEQUENCE:empty\n[empty]\n")
        FX.signed(leaf, "/CN=Android Keystore Key", self.inter, ext_conf=kd)
        FX.sh("openssl", "pkcs8", "-topk8", "-nocrypt", "-in", f"{leaf}.key", "-outform", "DER", "-out", f"{leaf}.pk8")
        ders = []
        for n in (leaf, self.inter, "renew_root"):
            p = os.path.join(FX.D, n + ".der")
            open(p, "wb").write(FX.der(n))
            ders.append(p)
        out = app(cls, {"op": "device", "cdj": cd["cdj"], "chain": ders, "key": os.path.join(FX.D, leaf + ".pk8")})
        return cd, out["device"], out["binding_key"]


# ---- the wallet's side: its own functions out of static/interface.js, run in node ---------------------------------------
JS = r"""
import { readFileSync } from "node:fs";
const input = JSON.parse(readFileSync(0, "utf8"));
const src = readFileSync(input.root + "/static/interface.js", "utf8");
function grab(name) {
  let at = src.indexOf("\nasync function " + name + "(");
  if (at < 0) at = src.indexOf("\nfunction " + name + "(");
  if (at < 0) throw new Error("interface.js has no function " + name);
  let i = src.indexOf("{", at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at + 1, i + 1);
  }
  throw new Error("unbalanced " + name);
}
const re = src.match(/\nconst RENEW_OFFER_RE = .*;\n/)[0];
const logs = [], sent = [];
let replaced = null;
const env = {
  state: { wallet: { address: input.sender, publicKey: input.public_key } }, SIG_ML44: "mldsa44", CHAIN_ID: input.chain_id,
  location: { hash: input.hash, pathname: "/", search: "" }, history: { replaceState: () => { replaced = true; } },
  log: (lvl, m) => logs.push([lvl, m]), i18: (k, en) => k,
  nowSeconds: () => 1_800_000_000, randNonce: () => "abcdefgh", registerData: () => "",
  finalizeTransaction: (body, _w, fee) => ({ ...body, fee }),
  getLatestBlock: async () => ({ block_number: input.tip }),
  submitTransaction: async (tx) => { sent.push(tx); return { data: { result: true } }; },
};
const W = new Function("env", "const {state, SIG_ML44, CHAIN_ID, location, history, log, i18, nowSeconds, randNonce, " +
  "registerData, finalizeTransaction, getLatestBlock, submitTransaction} = env;\n" + re +
  ["b64urlStd", "renewOfferTake", "buildRegisterTx", "renewPhoneBind"].map(grab).join("\n") +
  "\nreturn { renewOfferTake, renewPhoneBind };")(env);
W.renewOfferTake();
const o = env.state.renewOffer || null;
const bound = o && o.phone ? await W.renewPhoneBind(o.phone) : null;
process.stdout.write(JSON.stringify({ offer: o, bound, sent, logs, replaced }));
"""
JS_PATH = os.path.join(HOME, "phone_offer_harness.mjs")
open(JS_PATH, "w").write(JS)


def wallet(kd, url, tip):
    inp = {"root": RC.ROOT, "sender": kd["address"], "public_key": kd["public_key"], "chain_id": P.CHAIN_ID,
           "hash": url[url.index("#"):], "tip": tip}
    p = subprocess.run(["node", JS_PATH], input=json.dumps(inp), capture_output=True, text=True, timeout=120)
    assert p.returncode == 0, p.stderr[-2000:]
    return json.loads(p.stdout)


def both(tx, ahead):
    mb = int(tx["max_block"])
    return RC.verdict(tx, mb - ahead) or RC.verdict(tx, mb)


def main():
    missing = [x for x in CP if not os.path.exists(x)] + [t for t in ("javac", "java", "node", "openssl") if not shutil.which(t)]
    if missing:
        print(f"SKIP  the Android app's renewal needs a JDK and the jars apps/nado-android/build.sh fetches: missing {missing}")
        return
    cls = build()
    check("the app's renewal code compiles on this JVM (Sig, Tx, Phone, Renew + test/RenewTool)", isinstance(cls, str), cls)
    if not isinstance(cls, str):
        return R.done()
    C = java_consts()
    check("the app's own renewal lands 30 blocks out, the hand-off 100, both with their anchor already on chain and the "
          "hand-off's past the depth floor", C["MARGIN"] == 30 and C["ANCHOR_OFFSET"] == P.POSW_ANCHOR_OFFSET
          and C["MARGIN"] < C["HANDOFF_MARGIN"] < P.POSW_ANCHOR_OFFSET
          and P.POSW_ANCHOR_OFFSET - C["HANDOFF_MARGIN"] > P.FINALITY_DEPTH, C)

    src = open(os.path.join(APP, "src", "com", "nadochain", "lease", "Phone.java")).read()
    check("the app refuses the node's long-lived certificate at the node's bound (DEVICE_BIND_MAX_CERT_SECS)",
          f"MAX_CERT_SECS = {P.DEVICE_BIND_MAX_CERT_SECS // 86400}L * 86400;" in src)
    batch = Phone(days="400")                       # a factory batch key, shared by up to 100k phones
    _, _, bk = batch.statement(cls, generate_keydict()["address"], E0 * L + C["MARGIN"])
    check("a phone whose attestation certificate is a long-lived batch one reads as unable to vouch (no binding key)", bk is None, bk)

    RC.kv_ops.close_all(); RC.kv_ops.init_env()
    live = (P.RENEW_KEY_HEIGHT, P.SIG_SCHEME_KEYS_HEIGHT, P.SIG_EVERYWHERE_HEIGHT, P.SLHDSA128F_HEIGHT)
    # the fixture's heights sit below the live gates; they move to its binding epoch, as the renew-key test does
    P.RENEW_KEY_HEIGHT = P.SIG_SCHEME_KEYS_HEIGHT = P.SIG_EVERYWHERE_HEIGHT = P.SLHDSA128F_HEIGHT = RK.GATE

    new = app(cls, {"op": "key"})
    check("a new app key is SLH-DSA-128f (the scheme new wallets use)", new["alg"] == "slhdsa128f"
          and new["stored"].startswith("slhdsa128f:"), new["alg"])

    for i, alg in enumerate(P.SIG_SCHEMES_OFFERED):
        a = None if alg == P.SIG_DEFAULT else alg
        seed = "%02x" % (0x51 + i) * 32
        k = app(cls, {"op": "key", "stored": f"{alg}:{seed}"})
        check(f"{alg}: the app's key from its seed is the node's key from that seed",
              k["public_key"] == _keydict_from_seed(unhex(seed), a)["public_key"] and k["alg"] == alg)
        owner = generate_keydict()
        create_account(owner["address"], balance=100 * P.MIN_TX_FEE)
        phone = Phone()

        # ---- 2. the hand-off -----------------------------------------------------------------------------------------
        mb0 = E0 * L + C["HANDOFF_MARGIN"]
        tip0 = mb0 - C["HANDOFF_MARGIN"]
        cd, dev, bkey = phone.statement(cls, owner["address"], mb0)
        check(f"{alg}: the app's challenge is the node's for this account and landing block",
              cd["challenge"] == RC.challenge(owner["address"], mb0).hex())
        url = app(cls, {"op": "offer", "addr": owner["address"], "chain_id": P.CHAIN_ID, "stored": k["stored"],
                        "phone_block": mb0, "device": dev})
        w = wallet(owner, url, tip0)
        o = w["offer"] or {}
        check(f"{alg}: the wallet reads the app's link — account, key, proof, and the statement byte for byte",
              o.get("addr") == owner["address"] and o.get("alg") == alg and o.get("pk") == k["public_key"]
              and o.get("phone") == {"mb": mb0, "att": dev["att"], "cdj": dev["cdj"], "rp": dev["rp"]} and w["replaced"],
              {x: o.get(x) for x in ("addr", "alg")})
        check(f"{alg}: ...and the link stays inside the wallet's pattern (its length bounds)", bool(o) and len(url) < 200000, len(url))
        sent = w["sent"]
        check(f"{alg}: the wallet's Allow submits ONE register carrying the app's statement", w["bound"] is True
              and len(sent) == 1 and sent[0]["device"] == dev and sent[0]["max_block"] == mb0, w["logs"])
        bind = RC.sealed(owner, sent[0]) if sent else None
        v = both(bind, C["HANDOFF_MARGIN"]) if bind else "nothing sent"
        check(f"{alg}: the node accepts the wallet's bind at the link's tip and at landing", v is None, v)
        if v is not None:
            continue
        RC.land(bind)
        acc = get_account(owner["address"])
        check(f"{alg}: the identity is bound to the app's phone (devkey = the app's binding key)", acc.get("devkey") == bkey,
              (acc.get("devkey"), bkey))

        # ---- 3. the Allow --------------------------------------------------------------------------------------------
        h_auth = E0 * L + 120
        cfg = {"v": 1, "keys": [owner["public_key"], k["cfg_key"]], "sign": ["ID", 0], "reconf": ["ID", 0], "renew": ["ID", 1]}
        pop = o.get("pop")
        t = RK.install(owner, None, h_auth, pop={k["public_key"]: pop}, cfg=cfg)
        v = RC.verdict(t, h_auth)
        check(f"{alg}: the account installs the app's key with the app's own proof (as the config names it)", v is None, v)
        RC.reflect_transaction(t, RC.logger, block_height=h_auth)
        e1 = E0 + 300
        racc = RC.relay_account(owner["address"], e1 * L)
        allowed, due = app(cls, {"op": "allowed", "acc": racc, "tip": e1 * L, "stored": k["stored"]},
                           {"op": "due", "acc": racc, "ms": {"epoch": e1, "registered_present": True}})
        check(f"{alg}: the app reads itself allowed from the relay's account, and the lease due at 80 %", allowed and due,
              (allowed, due))
        stranger = app(cls, {"op": "allowed", "acc": racc, "tip": e1 * L, "stored": f"{alg}:{'77' * 32}"})
        check(f"{alg}: ...while a key the account never allowed reads as not allowed", stranger is False)

        # ---- 4. the renewal, by the app alone --------------------------------------------------------------------------
        mb1 = e1 * L + C["MARGIN"]
        _, dev1, bkey1 = phone.statement(cls, owner["address"], mb1)
        check(f"{alg}: the phone's next statement names the same device", bkey1 == bkey)
        rt = app(cls, {"op": "renewal", "addr": owner["address"], "chain_id": P.CHAIN_ID, "max_block": mb1,
                       "stored": k["stored"], "device": dev1})
        check(f"{alg}: the renewal is fee-exempt, names no referrer, and is signed by the app's key alone",
              rt["fee"] == 0 and rt["data"] == "" and "public_key" not in rt and len(rt["signature"]) == 1
              and rt["signature"][0].get("alg") == a and rt["signature"][0]["public_key"] == k["public_key"])
        v = both(rt, C["MARGIN"])
        check(f"{alg}: the node accepts the app's renewal at its tip and at landing", v is None, v)
        if v is None:
            fp0 = state_fingerprint()
            RC.land(rt)
            check(f"{alg}: the renewal moves the lease past the old expiry",
                  RC.present(owner["address"], E0 + P.LEASE_EPOCHS_BY_CLASS.get("android-key", 360) + 5))
            RC.land(rt, revert=True)
            check(f"{alg}: the revert restores the state exactly", state_fingerprint() == fp0)

        # ---- 5. and only that device --------------------------------------------------------------------------------------
        mb2 = (e1 + 2) * L + C["MARGIN"]
        phone.rotate()
        _, dev2, bkey2 = phone.statement(cls, owner["address"], mb2)
        check(f"{alg}: after the certificate rotates the app sees a binding key that is not the account's (it offers the link)",
              bkey2 != acc.get("devkey"))
        v = both(app(cls, {"op": "renewal", "addr": owner["address"], "chain_id": P.CHAIN_ID, "max_block": mb2,
                           "stored": k["stored"], "device": dev2}), C["MARGIN"])
        check(f"{alg}: ...and the node refuses the renew key's register for it", v and "only the device this identity is bound to" in v, v)
        if alg == P.SIG_DEFAULT:
            _, dev3, _ = phone.statement(cls, owner["address"], mb2, chal_override="00" * 32)
            v = both(app(cls, {"op": "renewal", "addr": owner["address"], "chain_id": P.CHAIN_ID, "max_block": mb2,
                               "stored": k["stored"], "device": dev3}), C["MARGIN"])
            check("a leaf whose challenge is not this register's is refused by the kernel", v is not None, v)

            # ---- 6. a hand-off opened too late -----------------------------------------------------------------------------
            w = wallet(owner, url, mb0)
            check("the wallet refuses a hand-off whose landing block has passed, and submits nothing",
                  w["bound"] is False and not w["sent"] and any("renew.phoneExpired" in m for _, m in w["logs"]), w["logs"])

    P.RENEW_KEY_HEIGHT, P.SIG_SCHEME_KEYS_HEIGHT, P.SIG_EVERYWHERE_HEIGHT, P.SLHDSA128F_HEIGHT = live
    R.done("ALL PASS — the Android app renews its phone by itself, in every scheme")


if __name__ == "__main__":
    main()

/* A new wallet is hash-based, and an old one restores as it was (static/interface.js MAIN_DEFAULT_ALG, mainAlg,
 * mainKeypairForSeed, mainKeypairNamed; doc/signature-schemes.md "Main is SLH-DSA-128f for a new wallet").
 *
 * Operator 2026-12-09: hash-based signatures by default ("Add SLH-DSA-128f first", then the default). A wallet made from
 * now on derives Main as SLH-DSA-128f from its master seed; one made before keeps ML-DSA-44 — the same seed is two
 * different addresses, so every path that re-derives Main must use the scheme it was made with. Pinned, with the real
 * crypto bundle and the wallet's own functions lifted from interface.js:
 *
 *   1. a new wallet's Main is SLH-DSA-128f, its address committing to the scheme;
 *   2. the stored wallet keeps it: loadWallet's address self-heal no longer rewrites it to the ML-DSA-44 address, and
 *      account index 0 (accountKeypair) derives the same Main;
 *   3. a wallet stored without `alg` (every wallet made before) stays ML-DSA-44 on every path;
 *   4. a recovery phrase restores the Main the chain knows — the 128f one, else the ML-DSA-44 one, else (never used)
 *      the default; a key file or an encrypted backup names it exactly (its alg, or the address it was saved with);
 *   5. an encrypted wallet keeps the scheme through enable -> unlock.
 *
 * Run: node tests/test_a_new_wallet_is_hash_based_and_an_old_one_restores_as_it_was.mjs
 */
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
const src = readFileSync(new URL("../static/interface.js", import.meta.url), "utf8");
const C = await import(new URL("../static/vendor/nado-crypto.js", import.meta.url));
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };

function fn(name) {
  const a = src.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (a < 0) throw new Error("no function " + name);
  let i = src.indexOf("{", src.indexOf(")", a)), d = 0;
  for (; i < src.length; i++) { if (src[i] === "{") d++; else if (src[i] === "}" && --d === 0) break; }
  return src.slice(a + 1, i + 1);
}
const line = (p) => { const i = src.indexOf(p); return src.slice(i, src.indexOf("\n", i)); };
const NAMES = ["jsonEscapeAscii", "canonicalize", "canonicalBytes", "blake2bHash", "makeAddress", "schemeLib", "schemeKeygenInput", "schemeKeygen",
  "keypairFromPriv", "newKeypair", "mainDefaultAlg", "mainAlg", "mainKeypairForSeed", "mainKeypairNamed", "hdAlgs", "hdAlg",
  "accountChildSeed", "accountKeypair", "masterSeedOf", "persistWallet", "loadWallet", "_hex", "_u8cat", "_prfKey", "_b2bKey", "_deriveKeyJS", "_ctrXorJS", "_ctEqJS",
  "encryptSeedJS", "decryptSeedJS", "_deriveAesKey", "encryptSeed", "decryptSeed", "enableEncryption",
  "unlockWallet"];
const body = [line("const SIG_ML44 ="), line("const SIG_DST_SLH ="), line("const SIG_DST_SLH_F ="), line("const SIG_NAMES ="),
  line("const SIG_SLH ="), line("const MAIN_DEFAULT_ALG ="), line("const LS_HD_ALGS ="), line("const _ENC_ITERS ="), ...NAMES.map(fn)].join("\n");

const P = JSON.parse(process.argv[2] || "null") || null;
function world({ onChain = [] } = {}) {
  const ls = new Map();
  const env = {
    blake2b: C.blake2b, bytesToHex: C.bytesToHex, hexToBytes: C.hexToBytes, ml_dsa44: C.ml_dsa44, ml_dsa65: C.ml_dsa65,
    ml_dsa87: C.ml_dsa87, slh_dsa_sha2_128s: C.slh_dsa_sha2_128s, slh_dsa_sha2_128f: C.slh_dsa_sha2_128f, shake256: C.shake256,
    _enc: new TextEncoder(), crypto: webcrypto, TextEncoder, TextDecoder,
    P: { SIG_SCHEMES_OFFERED: ["mldsa44", "mldsa65", "mldsa87", "slhdsa128s", "slhdsa128f"] },
    ADDR_PREFIX: "", ADDR_BODY: 46, ADDR_CK: 4, DOMAIN_ADDRESS_V2: "nado-address-v2", DOMAIN_HD_ACCOUNT: "hd-account-v1",
    LS_WALLET: "nado_miner_wallet",
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
    getAccount: async (a) => (onChain.includes(a) ? { address: a, balance: "1" } : { address: "Not found" }),
    i18: (k, d) => d, state: {}, armAutolock: () => {}, clearInterval: () => {}, show: () => {}, showWalletUI: () => {},
    refreshDashboard: async () => {}, startMining: () => {}, startPollLoop: () => {}, LS_MINING: "m", _unlockLeaseTimer: null,
  };
  const f = new Function(...Object.keys(env), body + "\nreturn {" + NAMES.join(",") + "};")(...Object.values(env));
  return { f, ls, env };
}

const SEED = "5a".repeat(32);
{
  const { f, ls, env: env1 } = world();
  // 1. a new wallet's Main is SLH-DSA-128f
  const w = f.newKeypair(f.mainDefaultAlg());
  check("1. a new wallet's Main is SLH-DSA-128f, its address committing to the scheme",
    w.alg === "slhdsa128f" && w.publicKey.length === 64 && w.address === f.makeAddress(w.publicKey, "", "slhdsa128f")
    && w.address !== f.makeAddress(w.publicKey), JSON.stringify({ alg: w.alg }));
  // 2. stored, it stays itself
  f.persistWallet(w); env1.state.wallet = w;
  check("2. the stored wallet keeps its scheme, and the address self-heal leaves its address alone",
    f.loadWallet().address === w.address && f.mainAlg() === "slhdsa128f", f.loadWallet().address);
  check("2. account index 0 derives that same Main (hdAlg(0) is the wallet's own scheme)",
    f.hdAlg(0) === "slhdsa128f" && f.accountKeypair(w.privateKey, 0).address === w.address);
  // 5. encryption keeps the scheme
  await f.enableEncryption("pw");
  const blob = JSON.parse(ls.get("nado_miner_wallet"));
  check("5. the encrypted wallet records Main's scheme and address", blob.enc && blob.alg === "slhdsa128f" && blob.address === w.address);
}
{
  // 3. a wallet made before (no alg) stays ML-DSA-44 everywhere
  const { f } = world();
  const old = f.keypairFromPriv(SEED);
  f.persistWallet(old);
  check("3. a wallet stored without alg is ML-DSA-44: mainAlg, account 0, and its address untouched",
    f.mainAlg() === undefined && f.hdAlg(0) === undefined && f.accountKeypair(SEED, 0).address === old.address
    && f.loadWallet().address === old.address && !old.alg);
}
{
  // 4. a phrase restores the Main the chain knows
  const m44 = world().f.keypairFromPriv(SEED), m128 = world().f.keypairFromPriv(SEED, "slhdsa128f");
  check("4. one seed, two Mains: the ML-DSA-44 and the SLH-DSA-128f address differ", m44.address !== m128.address);
  check("4. a phrase whose ML-DSA-44 Main is on chain restores it (every wallet made before)",
    (await world({ onChain: [m44.address] }).f.mainKeypairForSeed(SEED)).address === m44.address);
  check("4. a phrase whose 128f Main is on chain restores that one",
    (await world({ onChain: [m128.address] }).f.mainKeypairForSeed(SEED)).address === m128.address);
  check("4. a phrase never used restores the default (128f)", (await world().f.mainKeypairForSeed(SEED)).address === m128.address);
  const { f } = world();
  check("4. a key file or backup names it exactly: its alg, else the address it was saved with, else ML-DSA-44",
    f.mainKeypairNamed(SEED, "slhdsa128f").address === m128.address && f.mainKeypairNamed(SEED, undefined, m128.address).address === m128.address
    && f.mainKeypairNamed(SEED, undefined, m44.address).address === m44.address && f.mainKeypairNamed(SEED).address === m44.address);
}
{
  // 5. unlock comes back as the same Main
  const { f, env } = world();
  const w = f.newKeypair(f.mainDefaultAlg());
  f.persistWallet(w); env.state.wallet = w;
  await f.enableEncryption("pw");
  env.state.wallet = null;                                // locked
  await f.unlockWallet("pw");
  check("5. unlocking an encrypted 128f wallet comes back as the same Main", env.state.wallet && env.state.wallet.address === w.address
    && env.state.wallet.alg === "slhdsa128f", env.state.wallet && env.state.wallet.address);
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

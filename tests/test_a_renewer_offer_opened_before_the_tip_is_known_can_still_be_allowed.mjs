/* A renewer's offer opened before the wallet knows the tip can still be allowed, in every scheme
 * (static/interface.js renderRenewOffer, renewOfferValid, renewOfferLive).
 *
 * 2026-12-14, the operator: "i cant click allow in the browser now". The card first renders at showWalletUI, before the
 * tip is known; renewOfferValid cached its verdict WITH the scheme gate inside it, and schemeLive("slhdsa128f") reads
 * false while state.latest is null — so an SLH-DSA-128f renewer's offer (every new renewer key since dba25b67) stayed
 * "invalid" and Allow disabled for the life of the page. ML-DSA-44 offers skip that gate, which is why it showed only now.
 *
 * Pins, by RUNNING the real functions with the page stubbed:
 *   1. every offered scheme: rendered with no tip, Allow is disabled and says nothing wrong; after the tip arrives the
 *      next render enables it (the dashboard refresh re-renders);
 *   2. the signature is verified once per offer — the cache holds the proof, never a gate;
 *   3. a bad proof is still refused, before and after the tip;
 *   4. below the gate the button stays disabled with the "not yet" note, and renewOfferAllow does nothing.
 *
 * Run: node tests/test_a_renewer_offer_opened_before_the_tip_is_known_can_still_be_allowed.mjs
 */
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(HERE, "..", "static", "interface.js"), "utf8");
function fnSrc(name, isAsync = false) {
  const i = SRC.indexOf((isAsync ? "async function " : "function ") + name + "(");
  if (i === -1) throw new Error(name + " not found");
  let depth = 0, j = SRC.indexOf("{", SRC.indexOf(")", i));
  for (; j < SRC.length; j++) { if (SRC[j] === "{") depth++; else if (SRC[j] === "}" && --depth === 0) break; }
  return SRC.slice(i, j + 1);
}
let fails = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + detail)); if (!ok) fails++; };

const SCHEMES = { mldsa44: [2624], mldsa65: [3904], mldsa87: [5184], slhdsa128s: [64], slhdsa128f: [64] };
const fns = ["schemeLive", "schemeKeysLive", "renewKeyLive", "renewOfferValid", "renewKeyIn", "renderRenewOffer", "renewPairCode", "renewOfferBusy", "renewOfferIdle"]
  .map((n) => fnSrc(n)).concat([fnSrc("renewOfferAllow", true)]);
const live = SRC.includes("function renewOfferLive(") ? fnSrc("renewOfferLive") : "";

function page(alg, { goodProof = true } = {}) {
  const el = {};
  const $ = (id) => (el[id] = el[id] || { textContent: "", innerHTML: "", className: "", disabled: false, hidden: true });
  const ctx = {
    state: { wallet: { address: "ndoowner" }, latest: null, renewOffer: null },
    P: { SIG_SCHEME_SIZES: SCHEMES, SIG_SCHEME_KEYS_HEIGHT: 123000, SLHDSA128F_HEIGHT: 609480, RENEW_KEY_HEIGHT: 671040 },
    SIG_ML44: "mldsa44", CHAIN_ID: "betanet-10", verifies: 0, allowCalls: 0,
    $, show: (id, on) => { $(id).hidden = !on; },
    i18: (k, d) => k, escapeHtml: (x) => String(x), _abShort: (a) => a, log: () => {}, hexToBytes: () => new Uint8Array(1), blake2bHash: () => "00",
    getAccount: () => Promise.resolve({ auth: null }), authRenewers: () => [],
    renewersSet: async () => { ctx.allowCalls++; return true; },
  };
  ctx.schemeVerify = () => { ctx.verifies++; return goodProof; };
  vm.createContext(ctx);
  vm.runInContext(fns.concat([live]).join("\n"), ctx);
  ctx.state.renewOffer = { addr: "ndoowner", alg, pk: "ab".repeat(SCHEMES[alg][0] / 2), pop: "cd".repeat(60),
                           key: alg === "mldsa44" ? "k" : [alg, "k"] };
  return { ctx, $ };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

for (const alg of Object.keys(SCHEMES)) {
  const { ctx, $ } = page(alg);
  ctx.renderRenewOffer(); await settle();             // showWalletUI: the account read answers, the tip is still unknown
  check(`${alg}: with no tip yet, Allow waits without calling the offer wrong`,
        $("btnRenewAllow").disabled === true && $("renewOfferNote").textContent === "", JSON.stringify($("renewOfferNote")));
  ctx.state.latest = 681107;                          // the dashboard refresh: the tip is known
  ctx.renderRenewOffer();
  // an Allow that can be pressed shows the pairing code (test_a_renewer_offer_shows_a_pairing_code.py), and nothing else
  check(`${alg}: once the tip is known, the next render enables Allow`,
        $("btnRenewAllow").disabled === false && $("renewOfferNote").textContent === "renew.pairCode", JSON.stringify([$("btnRenewAllow"), $("renewOfferNote")]));
  ctx.renderRenewOffer();
  check(`${alg}: the proof is verified once — the cache holds the proof, never a gate`, ctx.verifies === 1, String(ctx.verifies));
  await ctx.renewOfferAllow();
  check(`${alg}: Allow allows`, ctx.allowCalls === 1, String(ctx.allowCalls));
}

{
  const { ctx, $ } = page("slhdsa128f", { goodProof: false });
  ctx.renderRenewOffer(); await settle();
  ctx.state.latest = 681107; ctx.renderRenewOffer();
  check("a bad proof is still refused once the tip is known",
        $("btnRenewAllow").disabled === true && $("renewOfferNote").textContent === "renew.badProof", $("renewOfferNote").textContent);
}
{
  const { ctx, $ } = page("slhdsa128f");
  ctx.renderRenewOffer(); await settle();
  ctx.state.latest = 600000; ctx.renderRenewOffer();   // below SLHDSA128F_HEIGHT and RENEW_KEY_HEIGHT
  check("below the gates Allow stays disabled and says not yet",
        $("btnRenewAllow").disabled === true && $("renewOfferNote").textContent === "renew.notYet", $("renewOfferNote").textContent);
  await ctx.renewOfferAllow();
  check("below the gates renewOfferAllow does nothing", ctx.allowCalls === 0, String(ctx.allowCalls));
  ctx.state.latest = 681107; ctx.renderRenewOffer();
  check("and the same page enables Allow when the chain passes them", $("btnRenewAllow").disabled === false);
}

if (fails) { console.log(`${fails} FAILURE(S)`); process.exit(1); }
console.log("ALL PASS — a renewer offer opened before the tip is known can still be allowed, in every scheme");

// A PHONE-BOUND IDENTITY WHOSE PASSKEY CERTIFICATE CHANGED IS HANDED TO THE NADO APP (sign-up reports 2026-12-23/24).
// Its binding still reads "android-key", so the wallet asked for the passkey, every node answered "phones sign up with the
// NADO app", and the owner saw a red rejection, again on every press. This pins, on the wallet's own code:
//   1. that refusal ends both submit paths (join and renewal) in NeedsApp("android"): no error line, no failure report;
//   2. the account is remembered: androidAppSignup() turns true for it, and for no other account;
//   3. any other refusal is still reported and shown.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const src = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "static", "interface.js"), "utf8");
function cut(head) {
  const i = src.indexOf(head);
  if (i < 0) throw new Error(`${head} not found in interface.js`);
  let d = 0, p = 0, k = src.indexOf("(", i);
  for (; k < src.length; k++) { if (src[k] === "(") p++; else if (src[k] === ")" && --p === 0) break; }
  if (head.startsWith("class")) k = i;
  for (k = src.indexOf("{", k); k < src.length; k++) {
    if (src[k] === "{") d++;
    else if (src[k] === "}" && --d === 0) return src.slice(i, k + 1);
  }
  throw new Error(`${head}: unbalanced`);
}
const REFUSED = "Could not merge remote transaction: register: phones sign up with the NADO app (get.nadochain.com) — it also "
  + "keeps this identity renewed once the passkey's certificate changes";

function world(answer) {
  const seen = { logs: [], reports: [], app: [] }, store = {};
  const ctx = {
    seen, store, console,
    navigator: { userAgent: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/159.0.0.0 Mobile Safari/537.36" },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
    P: { ANDROID_APP_SIGNUP_HEIGHT: 720000 }, REG_TARGET_MARGIN: 30, _renewingLease: false, _renewSubmitted: null,
    state: { latest: 740000, mining: true, devbind: { cls: "android-key" }, hwDevice: null, wallet: { address: "acct-one" } },
    getLatestBlock: async () => ({ block_number: 740000 }), computeRegisterTx: async () => ({ txid: "t" }),
    submitTransaction: async () => ({ ok: true, status: 200, data: { result: false, message: answer } }),
    log: (k, m) => seen.logs.push(k + ": " + m), i18: (k, d, v) => d.replace("{m}", (v && v.m) || ""),
    reportSignup: (s, m) => seen.reports.push(s + ": " + m), offerAppDownload: (s) => seen.app.push(s), POSW_TARGET_MARGIN: 90, REG_PENDING_RE: /registration already pending/i, REG_LANDED_RE: /already recerted/i, pendingLandsBy: () => 740090,
    renderMineFix: () => {}, setRegBanner: () => {}, REASSURE: "", relayBase: () => "relay", isTransient: () => false, healSignatureRenewal: () => false, setDeviceStatus: () => {},
    readDeviceStatus: () => ({ ok: true, fmt: "android-key" }), acceptedRegisterTx: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(["class NeedsApp", "function onAndroidPhone(", "function passkeyRefused(", "function passkeyRetired(",
    "function androidAppSignup(", "async function broadcastLeaseRenewal(", "async function submitRegisterTx("].map(cut).join("\n")
    + "\n;globalThis.api = { androidAppSignup, broadcastLeaseRenewal, submitRegisterTx };", ctx);
  return ctx;
}
let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? "ok  " : "FAIL"} ${name}`); };
const errs = (w) => w.seen.logs.filter((l) => l.startsWith("err")).length;

let w = world(REFUSED), thrown = null;
check("before the refusal a phone-bound account keeps its passkey", w.api.androidAppSignup() === false);
try { await w.api.submitRegisterTx({ txid: "t" }, 740030); } catch (e) { thrown = e; }
check("a refused join becomes the app step", !!thrown && thrown.name === "NeedsApp" && thrown.sys === "android");
check("... with no error line and no report", errs(w) === 0 && w.seen.reports.length === 0);
check("the account is remembered as the app's", w.api.androidAppSignup() === true);
w.state.wallet = { address: "acct-two" };
check("another account on this phone is not", w.api.androidAppSignup() === false);

w = world(REFUSED);
await w.api.broadcastLeaseRenewal(1);
check("a refused renewal starts the app download", w.seen.app.join() === "android");
check("... with no error line and no report", errs(w) === 0 && w.seen.reports.length === 0);

w = world("registration already pending — the earlier attempt is still waiting to land");
check("a renewal already on its way is an answer: no error, no report, no app", await w.api.broadcastLeaseRenewal(1) === true
  && errs(w) === 0 && w.seen.reports.length === 0 && w.seen.app.length === 0);

w = world("register: this phone's bootloader is unlocked");
check("another refusal is still an error, reported", await w.api.submitRegisterTx({ txid: "t" }, 740030) === false
  && errs(w) === 1 && w.seen.reports.length === 1 && w.api.androidAppSignup() === false);

const compute = cut("async function computeRegisterTx(");
check("a remembered account is not asked for the passkey again",
  compute.indexOf("passkeyRetired()") > 0 && compute.indexOf("passkeyRetired()") < compute.indexOf("await attestDevice("));
if (fails) { console.log(`${fails} failed`); process.exit(1); }
console.log("ALL PASS");

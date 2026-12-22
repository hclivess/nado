/* The renewer's Allow says what it is doing on the card itself, until the change lands (static/interface.js
 * renewOfferAllow, renewOfferBusy, renewOfferIdle, renewersSet's step, authWaitLanded's onTick).
 *
 * 2026-12-14, the operator: "there is no feedback when i click allow i just wait with the process going on in the
 * background and as a user idk whats going on". Every stage went to the activity log, below the fold; the card showed a
 * disabled button and nothing else for up to four minutes.
 *
 * Pins, by RUNNING the real card functions with the page stubbed and renewersSet as a controllable spy:
 *   1. a click shows a spinner on the button, the progress bar, and the stage text — at once, before any network answer;
 *   2. each stage renewersSet reports replaces the text, and the seconds waited are in it;
 *   3. the dashboard refresh re-rendering the card never wipes the progress;
 *   4. success turns the card into "Allowed ✓" with Done, and Done closes it;
 *   5. a refusal shows its reason ON the card with Try again enabled, and a second click while busy does nothing;
 *   6. the real renewersSet reports sending and the waited seconds, and throws (to the card) instead of only logging.
 *
 * Run: node tests/test_allow_says_what_it_is_doing_on_the_card_until_it_lands.mjs
 */
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(HERE, "..", "static", "interface.js"), "utf8");
const HTML = fs.readFileSync(path.join(HERE, "..", "static", "interface.html"), "utf8");
function fnSrc(name, isAsync = false) {
  const i = SRC.indexOf((isAsync ? "async function " : "function ") + name + "(");
  if (i === -1) throw new Error(name + " not found");
  let depth = 0, j = SRC.indexOf("{", SRC.indexOf(")", i));
  for (; j < SRC.length; j++) { if (SRC[j] === "{") depth++; else if (SRC[j] === "}" && --depth === 0) break; }
  return SRC.slice(i, j + 1);
}
let fails = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + detail)); if (!ok) fails++; };

for (const id of ["renewOfferProgress", "renewOfferStep", "renewOfferBtns", "renewOfferDoneRow", "btnRenewDone"])
  check(`the card has #${id}`, HTML.includes(`id="${id}"`));
check("the progress line is announced to screen readers", /id="renewOfferProgress"[^>]*aria-live="polite"/.test(HTML));

const fns = ["schemeLive", "schemeKeysLive", "renewPairCode", "renewKeyLive", "renewOfferValid", "renewOfferLive", "renewKeyIn",
             "renderRenewOffer", "renewOfferBusy", "renewOfferIdle", "renewOfferClose"].map((n) => fnSrc(n))
  .concat([fnSrc("renewOfferAllow", true)]);

function page() {
  const el = {};
  const $ = (id) => (el[id] = el[id] || { textContent: "", innerHTML: "", className: "", disabled: false, hidden: true });
  const ctx = {
    state: { wallet: { address: "ndoowner" }, latest: 681107, renewOffer: null },
    P: { SIG_SCHEME_SIZES: { slhdsa128f: [64] }, SIG_SCHEME_KEYS_HEIGHT: 123000, SLHDSA128F_HEIGHT: 609480, RENEW_KEY_HEIGHT: 671040 },
    SIG_ML44: "mldsa44", CHAIN_ID: "betanet-10", logs: [],
    $, show: (id, on) => { $(id).hidden = !on; },
    i18: (k, d, v) => k + (v ? JSON.stringify(v) : ""), _abShort: (a) => a, escapeHtml: (s) => String(s),
    log: (k, m) => ctx.logs.push([k, m]), hexToBytes: () => new Uint8Array(1), blake2bHash: () => "00", schemeVerify: () => true,
    getAccount: () => Promise.resolve({ auth: null }), authRenewers: () => [],
  };
  // renewersSet as a spy the test drives stage by stage
  ctx.gate = null;
  ctx.renewersSet = (key, pop, step) => new Promise((resolve, reject) => { ctx.gate = { step, resolve, reject }; });
  vm.createContext(ctx);
  vm.runInContext(fns.join("\n"), ctx);
  ctx.state.renewOffer = { addr: "ndoowner", alg: "slhdsa128f", pk: "ab".repeat(32), pop: "cd".repeat(60), key: ["slhdsa128f", "k"], checked: true };
  return { ctx, $ };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

{
  const { ctx, $ } = page();
  ctx.renderRenewOffer();
  check("the offer renders with Allow enabled", $("btnRenewAllow").disabled === false);
  const run = ctx.renewOfferAllow();
  check("a click shows the spinner, the bar and the first stage at once",
        $("btnRenewAllow").disabled === true && $("btnRenewAllow").innerHTML.includes('class="spin"')
        && $("btnRenewAllow").innerHTML.includes("renew.allowing") && $("renewOfferProgress").hidden === false
        && $("renewOfferStep").textContent === "renew.stepPrep", JSON.stringify([$("btnRenewAllow"), $("renewOfferStep")]));
  await tick();
  check("renewersSet is handed a step reporter", typeof (ctx.gate && ctx.gate.step) === "function");
  ctx.gate.step("renew.stepSend");
  check("each stage replaces the text", $("renewOfferStep").textContent === "renew.stepSend");
  ctx.gate.step('renew.stepWait{"s":18}');
  check("the seconds waited are on the card", $("renewOfferStep").textContent.includes('"s":18'));
  ctx.renderRenewOffer();                              // the dashboard refresh
  check("a refresh re-render never wipes the progress",
        $("renewOfferProgress").hidden === false && $("btnRenewAllow").disabled === true && $("renewOfferStep").textContent.includes('"s":18'));
  ctx.gate.resolve(true); await run;
  check("success turns the card into Allowed ✓ with Done",
        $("renewOfferTitle").textContent === "renew.doneTitle" && $("renewOfferDoneRow").hidden === false
        && $("renewOfferBtns").hidden === true && $("renewOfferProgress").hidden === true && $("renewOfferBody").textContent === "renew.allowed",
        JSON.stringify([$("renewOfferTitle"), $("renewOfferDoneRow"), $("renewOfferBody")]));
  ctx.renderRenewOffer();
  check("the success state stays through a refresh", $("renewOfferTitle").textContent === "renew.doneTitle");
  ctx.renewOfferClose();
  check("Done closes the card", ctx.state.renewOffer === null && $("renewOffer").hidden === true);
}
{
  const { ctx, $ } = page();
  ctx.renderRenewOffer();
  const run = ctx.renewOfferAllow(); await tick();
  const first = ctx.gate;
  await ctx.renewOfferAllow();
  check("a second click while busy does nothing", ctx.gate === first);
  first.reject(new Error("auth.refused: stale nonce")); await run;
  check("a refusal shows its reason on the card, with Try again enabled",
        $("renewOfferNote").textContent === "auth.refused: stale nonce" && $("renewOfferNote").className.includes("warn")
        && $("btnRenewAllow").disabled === false && $("btnRenewAllow").textContent === "renew.retry" && $("renewOfferProgress").hidden === true,
        JSON.stringify([$("renewOfferNote"), $("btnRenewAllow")]));
  const again = ctx.renewOfferAllow(); await tick();
  check("Try again runs Allow again", ctx.gate !== first && $("renewOfferNote").textContent === "");
  ctx.gate.resolve(true); await again;
}

// the real renewersSet and authWaitLanded feed the card
const rs = fnSrc("renewersSet", true), wl = fnSrc("authWaitLanded", true);
check("renewersSet reports sending, then the seconds waited through authWaitLanded",
      rs.includes('"renew.stepSend"') && rs.includes('"renew.stepWait"') && rs.includes("), wait);"));
check("authWaitLanded reports each wait", wl.includes("onTick((i + 1) * 6)"));
check("renewersSet throws a refusal or a timeout to the card instead of only logging",
      /if \(step\) throw new Error\(m\)/.test(rs) && rs.includes('if (!ok && step) throw new Error(i18("renew.notLanded"'));

if (fails) { console.log(`${fails} FAILURE(S)`); process.exit(1); }
console.log("ALL PASS — Allow says what it is doing on the card until it lands");

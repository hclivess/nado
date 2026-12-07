/* A treasury proposal short of two-thirds never reads as passed (static/interface.js renderQuorum).
 *
 * Operator 2026-12-07: "payout not working 300 NADO … 67% of stake · needs 2/3" — then "or the display is confusing". It was:
 * 1,568 approving shares of 2,357 is 66.5 %, short of the 1,572 that pass (approving * 3 > total * 2, strictly —
 * ops/settlement_ops.treasury_justified), and Math.round printed 67 % beside "needs 2/3". The card now floors the
 * percentage to a tenth, says how many shares an open proposal still needs, and marks the 2/3 line on its bar.
 *
 * Runs the wallet's real renderQuorum against the live numbers, with the page's helpers stubbed.
 * Run: node tests/test_a_proposal_short_of_two_thirds_never_reads_as_passed.mjs
 */
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../static/interface.js", import.meta.url), "utf8");
const a = src.indexOf("async function renderQuorum() {");
let i = src.indexOf("{", a), d = 0;
for (; i < src.length; i++) { if (src[i] === "{") d++; else if (src[i] === "}" && --d === 0) break; }
const fnSrc = src.slice(a, i + 1);

let fails = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  [" + detail + "]")); if (!ok) fails++; };

// i18: the English default with {x} filled and {n|one:…|other:…} chosen by English plural rules
function i18(key, def, vars = {}) {
  return def.replace(/\{(\w+)\|([^}]*)\}/g, (_, k, forms) => {
    const f = Object.fromEntries(forms.split("|").map((x) => x.split(":")));
    return Number(vars[k]) === 1 ? (f.one ?? f.other) : f.other;
  }).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}
async function render(treasury, proposals) {
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, innerHTML: "", textContent: "", disabled: false, querySelectorAll: () => [], querySelector: () => null });
  const env = {
    $: el, i18, state: { wallet: { address: "w".repeat(50) } }, B_MIN_RAW: 10n * 10_000_000_000n,
    relayBase: () => "http://relay", num: (x) => Number(x), rawToNado: (r) => (Number(r) / 1e10).toString(),
    escapeHtml: (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    exReservedOrAddr: (a) => a, getAccount: async () => ({ bonded: 20 * 1e10 }), wireAutoVoteToggle: () => {}, proposeSpend: () => {},
    autoVoteYes: async () => {}, _qAct: () => {}, location: { hash: "" },
    fetch: async () => ({ json: async () => Object.assign({ treasury: 0, max_spend: 0, next_burn_block: 0, proposals }, treasury) }),
  };
  const f = new Function(...Object.keys(env), fnSrc + "\nreturn renderQuorum;")(...Object.values(env));
  await f();
  return els.qProposals.innerHTML;
}
const prop = (approving, status = "open") => ({ pid: "7f8ba8ce268a9d00e25eb4a7bd72f689a64f6886efd4c72f1591b4f32a93ba28", recipient: "faucet",
  amount: 3000000000000, memo: "let's goo", approving_shares: approving, voters: 39, status, within_cap: true });
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

// the live case: 1,568 of 2,357
let t = text(await render({ total_activated_shares: 2357 }, [prop(1568)]));
check("1,568 of 2,357 reads 66.5 %, not 67 %", /66\.5% of stake/.test(t) && !/67% of stake/.test(t), t);
check("...and says it needs 4 more shares (1,572 pass: approving * 3 > total * 2)", /4 more shares to pass/.test(t), t);
const html = await render({ total_activated_shares: 2357 }, [prop(1568)]);
check("the bar marks the 2/3 line", /class="q-line"[^>]*left:66\.667%/.test(html), html.slice(0, 300));

// at the line: 1,571 is still short (1571 * 3 = 4713, not > 4714); 1,572 passes and asks for nothing more
t = text(await render({ total_activated_shares: 2357 }, [prop(1571)]));
check("1,571 (exactly the 2/3 the old card showed as met) still needs 1 more share", /66\.6% of stake/.test(t) && /1 more share to pass/.test(t), t);
t = text(await render({ total_activated_shares: 2357 }, [prop(1572)]));
check("1,572 is past the line: no shortfall is shown", !/more shares? to pass/.test(t) && /66\.6% of stake/.test(t), t);
// a passed / executed proposal never shows a shortfall
t = text(await render({ total_activated_shares: 2357 }, [prop(1700, "passed"), prop(1800, "executed")]));
check("a passed or paid proposal shows no shortfall", !/to pass/.test(t), t);
// never above 100 %, and no division by zero before anyone is activated
t = text(await render({ total_activated_shares: 0 }, [prop(10)]));
check("with no activated stake yet: 0 %, no shortfall arithmetic on nothing", /0% of stake/.test(t), t);

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

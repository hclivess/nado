/*
 * A treasury link fills the Quorum form and never proposes by itself. A forum proposal names the reward its author asks
 * (forum/proposal_rules.py); the thread links https://get.nadochain.com/quorum#treasury?to=<author>&amount=<NADO>&memo=…
 * so a person proposes that treasury spend without retyping it. The wallet's own code (static/interface.js) is run here.
 * Pinned:
 *   - with a wallet, the link opens the Quorum tab with recipient, amount and memo filled in, exactly as the link gave them;
 *   - it signs and sends NOTHING: the person presses the button themselves (no submit, no fetch);
 *   - the address bar is cleaned (a refresh does not fill it again);
 *   - a link naming no valid address fills nothing and says why; a bad amount is left empty for the person to type;
 *   - with no wallet yet, it is kept for the session and filled in once the wallet exists;
 *   - boot reads it, and a link opened in a tab already on the wallet (only the #fragment changes) is read too.
 * Run: node tests/test_a_treasury_link_fills_the_quorum_form_and_never_proposes_by_itself.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "interface.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };
const code = cut("const LS_PENDING_TREASURY", "// After a wallet becomes active");
const resume = cut("function resumePendingPay() {", "\n}\n") + "\n}\n";

function page(hash, wallet) {
  const els = {}, toasts = [], tabs = [], ss = page.ss || (page.ss = {});
  const el = (id) => (els[id] = els[id] || { id, value: "", focus() { this.focused = true; }, scrollIntoView() {}, click() { this.clicked = true; } });
  const loc = { hash, pathname: "/quorum" };
  const ctx = {
    $: el, location: loc, URLSearchParams, JSON, setTimeout: (f) => f(), BigInt,
    history: { replaceState: (_s, _t, url) => { loc.hash = ""; loc.pathname = url; } },
    sessionStorage: { getItem: (k) => (k in ss ? ss[k] : null), setItem: (k, v) => { ss[k] = String(v); }, removeItem: (k) => { delete ss[k]; } },
    state: { wallet },
    showTab: (t) => tabs.push(t), toast: (m, k) => toasts.push([m, k]), i18: (_k, d) => d, log: () => {},
    validateAddress: (a) => /^ndo[0-9a-f]{6,}$/.test(a),
    nadoToRaw: (s) => { if (!/^\d+(\.\d{1,10})?$/.test(s)) throw new Error("bad"); const [w, f = ""] = s.split("."); return BigInt(w) * 10000000000n + BigInt((f + "0000000000").slice(0, 10)); },
    pendingPay: null, applyPayRequest: () => {},
    fetch: () => { throw new Error("a treasury link must send nothing"); },
  };
  vm.createContext(ctx); vm.runInContext(code + resume, ctx);
  return { ctx, els, toasts, tabs, loc };
}

const memo = "forum proposal: https://forum.nadochain.com/#/t/7";
const link = "#treasury?" + new URLSearchParams({ to: "ndo00ab12cd", amount: "0.25", memo });

// 1. with a wallet
let p = page(link, { address: "ndome" }); p.ctx.consumeTreasuryRequest();
ok(p.tabs.at(-1) === "quorum", "the link opens the Quorum tab");
ok(p.els.qPropRecipient.value === "ndo00ab12cd" && p.els.qPropAmount.value === "0.25" && p.els.qPropMemo.value === memo,
  "recipient, amount and memo are filled in exactly as the link gave them");
ok(!p.els.qPropBtn || !p.els.qPropBtn.clicked, "nothing is proposed: the button is never pressed for the person");
ok(p.els.qPropBtn && p.els.qPropBtn.focused, "...the person is taken to it, to read the form and press it themselves");
ok(p.loc.hash === "" && p.loc.pathname === "/quorum", "the address bar is cleaned, so a refresh does not fill it again");
ok(/read it over/.test(p.toasts.at(-1)[0]), "a note says it was filled in from the link and is the person's to propose");

// 2. bad links
p = page("#treasury?" + new URLSearchParams({ to: "<b>x", amount: "5", memo: "m" }), { address: "ndome" }); p.ctx.consumeTreasuryRequest();
ok(!p.tabs.length && !p.els.qPropRecipient && p.toasts.at(-1)[1] === "err" && /no valid NADO address/.test(p.toasts.at(-1)[0]), "a link naming no valid address fills nothing and says why");
p = page("#treasury?" + new URLSearchParams({ to: "ndo00ab12cd", amount: "1e9", memo: "m" }), { address: "ndome" }); p.ctx.consumeTreasuryRequest();
ok(p.els.qPropAmount.value === "" && p.els.qPropAmount.focused, "an amount that is not NADO is left empty, the cursor in it");
p = page("#treasury?" + new URLSearchParams({ to: "ndo00ab12cd", amount: "1", memo: "x".repeat(400) }), { address: "ndome" }); p.ctx.consumeTreasuryRequest();
ok(p.els.qPropMemo.value.length === 256, "the memo is cut to the 256 characters a proposal holds");
p = page("#pay?to=ndo00ab12cd", { address: "ndome" }); p.ctx.consumeTreasuryRequest();
ok(!p.tabs.length && p.loc.hash === "#pay?to=ndo00ab12cd", "other links are left alone");

// 3. no wallet yet: kept for the session, filled in once it exists
p = page(link, null); p.ctx.consumeTreasuryRequest();
ok(!p.tabs.length && page.ss.nado_pending_treasury && /Set up your wallet/.test(p.toasts.at(-1)[0]), "with no wallet, the link is kept for the session and says what happens next");
p = page("", { address: "ndome" }); p.ctx.resumePendingPay();
ok(p.tabs.at(-1) === "quorum" && p.els.qPropRecipient.value === "ndo00ab12cd" && p.els.qPropMemo.value === memo && !page.ss.nado_pending_treasury,
  "once the wallet exists, the form is filled in, once");

// 4. wired: at boot and on a #fragment change
ok(/try \{ consumeTreasuryRequest\(\); \} catch/.test(js) && /addEventListener\("hashchange", \(\) => \{ try \{ consumeTreasuryRequest\(\); \} catch/.test(js),
  "the wallet reads the link at boot and when only the #fragment changes");
ok(/id="qPropRecipient"/.test(readFileSync(join(root, "static", "interface.html"), "utf8")), "the form it fills is the Quorum tab's own");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

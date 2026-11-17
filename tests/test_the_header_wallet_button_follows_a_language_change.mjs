/**
 * The header wallet button follows a language change made while the page is open (#202).
 *
 * Run: node tests/test_the_header_wallet_button_follows_a_language_change.mjs
 *
 * static/nadodapp.js draws the button itself ("Connect wallet" until sign-in), so i18n's rewrite of the tagged
 * nodes never reached it: switched Arabic → English → Czech, Land's header still read "ربط المحفظة" beside a
 * Czech page until a reload. This drives the REAL wireWallet with a stubbed DOM, fires "nado-lang" the way
 * static/i18n.js does, and reads the button back.
 */
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.location = { search: "", pathname: "/", hash: "", href: "http://x/", origin: "http://x" };
globalThis.history = { replaceState() {} };
const el = (tag) => ({ tagName: tag, style: {}, attrs: {}, children: [], innerHTML: "", title: "", id: "",
  classList: { add() {}, remove() {}, toggle() {} }, appendChild(c) { this.children.push(c); if (c.id) byId[c.id] = c; },
  remove() {}, setAttribute(k, v) { this.attrs[k] = v; }, querySelector: () => null });
const byId = {};
const header = el("header");
globalThis.document = {
  getElementById: (id) => byId[id] || null,
  createElement: (t) => el(t),
  querySelector: (q) => (q === "header" ? header : null),
  querySelectorAll: () => [],
  head: el("head"), body: el("body"), documentElement: el("html"),
  addEventListener() {},
};
const bus = new EventTarget();
globalThis.window = globalThis;
globalThis.addEventListener = bus.addEventListener.bind(bus);
globalThis.dispatchEvent = bus.dispatchEvent.bind(bus);
globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
const WORDS = { ar: "ربط المحفظة", en: "Connect wallet", cs: "Připojit peněženku" };
let LANG = "ar";
globalThis.t = (k, d) => (k === "sdk.connectWallet" ? WORDS[LANG] : d);

await import("./protocol_hook.mjs");
const { wireWallet, renderWallet } = await import(new URL("../static/nadodapp.js", import.meta.url).href);

let pass = 0, fail = 0;
const ck = (name, cond, extra = "") => { if (cond) { pass++; console.log("PASS  " + name); } else { fail++; console.log("FAIL  " + name + "  " + extra); } };

const dapp = { me: null, exec: 0n, l1: 0n, signIn() {}, deposit() {}, withdraw() {} };
wireWallet(dapp);
renderWallet(dapp);
const btn = byId.hdrWallet;
ck("the header wallet button is mounted", !!btn);
ck("it reads in the language the page loaded in", btn && btn.innerHTML === WORDS.ar, btn && btn.innerHTML);
for (const lang of ["en", "cs"]) {
  LANG = lang;
  dispatchEvent(new Event("nado-lang"));
  await new Promise((r) => setTimeout(r, 5));
  ck(`after a change to ${lang} it reads in ${lang}, not the language it loaded in`, btn.innerHTML === WORDS[lang], btn.innerHTML);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

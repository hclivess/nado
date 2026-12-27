/*
 * There is ONE place to sign in on every app: the header button (the operator, 2026-12-23: "shouldn't sign in be just
 * one point?"). Every page had two, the header's and one in its wallet card, which stood there signed out with nothing
 * else to say. The SDK mounts the header button when the page makes its NadoDapp, so it works before the chain answers;
 * the wallet card appears once signed in.
 * Run: node tests/test_there_is_one_place_to_sign_in.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ST = join(dirname(fileURLToPath(import.meta.url)), "..", "static");
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log("FAIL " + m); } else console.log("ok   " + m); };

const pages = readdirSync(ST).filter((f) => f.endsWith(".html")).map((f) => [f, readFileSync(join(ST, f), "utf8")]);
const cards = pages.filter(([, h]) => h.includes('id="walletcard"'));
// the floor only proves the search found pages; it leaves room for a page to be retired (Stormhold, 2026-12-27)
ok(cards.length >= 15, `${cards.length} pages carry the wallet card`);
ok(!pages.some(([, h]) => h.includes("btnSignIn")), "no page has a sign-in button of its own");
ok(cards.every(([, h]) => /<header\b/.test(h)), "every page with a wallet card has the header the button is mounted into");
ok(/#walletcard:not\(\.signed\) \{ display: none; \}/.test(readFileSync(join(ST, "theme.css"), "utf8")), "signed out, the wallet card is not shown");

// the real SDK: making the app mounts the button, and it signs in at once (no init, no network)
const store = new Map(), byId = {};
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.location = { search: "", pathname: "/", hash: "", href: "http://x/", origin: "http://x", hostname: "x" };
globalThis.history = { replaceState() {} };
const el = (t) => ({ tagName: t, style: {}, children: [], innerHTML: "", dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  appendChild(c) { this.children.push(c); if (c.id) byId[c.id] = c; }, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [], remove() {} });
const header = el("header");
globalThis.document = { getElementById: (id) => byId[id] || null, createElement: el, querySelector: (q) => (q === "header" ? header : null),
  querySelectorAll: () => [], head: el("head"), body: el("body"), documentElement: el("html"), addEventListener() {} };
globalThis.window = globalThis; globalThis.addEventListener = () => {};
await import("./protocol_hook.mjs");
const { NadoDapp } = await import(new URL("../static/nadodapp.js", import.meta.url).href);
const dapp = new NadoDapp({ cid: "0".repeat(64), app: "one sign-in test" });
let signed = 0; dapp.signIn = () => signed++;
ok(!!byId.hdrWallet && byId.hdrWallet.innerHTML.length > 0, "making the app mounts the labelled header button");
byId.hdrWallet?.onclick(); ok(signed === 1, "pressing it before the page has loaded anything signs in");
console.log(fails ? `${fails} FAILED` : "all passed"); process.exit(fails ? 1 : 0);

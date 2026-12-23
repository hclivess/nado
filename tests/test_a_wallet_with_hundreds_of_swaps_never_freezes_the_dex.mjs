/*
 * A wallet with hundreds of swaps never freezes the DEX (static/dex.js, 2026-12-23).
 *
 * Every order of the viewer, cancelled and refunded ones too, was asked about again after 8 s, and every answer redrew the
 * whole page, which asked again: a wallet with 201 orders took longer to redraw than those 8 s and the tab froze for good.
 * Pinned, on the page's own code:
 *   - only a running swap is asked about, and one that is complete is not asked again;
 *   - answers that say nothing new redraw nothing; many that arrive together redraw once;
 *   - an order already being asked about is not asked twice, and keeps its last answer meanwhile (never "none");
 *   - the order list is built once per read of the contract.
 * Run: node tests/test_a_wallet_with_hundreds_of_swaps_never_freezes_the_dex.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const js = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "static", "dex.js"), "utf8");
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return js.slice(i, j); };
let fails = 0;
const ok = (c, m, d = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : " " + JSON.stringify(d))); if (!c) fails++; };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

const kit = new Function("env", `let { render, nadoHtlc, foreignLockState, Clock } = env; const Date = Clock;
  const otcKnownSecret = async () => null, chainOf = () => "eth", btcFoundSecret = async () => null, solFoundSecret = btcFoundSecret;
  const swapPlan = (od, S) => ({ done: S.nado === "claimed" ? "complete" : "" });
  ${cut("const SWAP = {};", "const AUTO_LS")}
  ${cut("/** Is there anything to ask", "/** The one thing to do now")}
  return { SWAP, swapDue, swapRefresh, probeSwap };`);
let now = 1e12, draws = 0, asks = 0, status = "open", hold = null;
const K = kit({ Clock: { now: () => now }, render: () => { draws++; page(); },
  nadoHtlc: async () => { asks++; if (hold) await hold; return { status }; }, foreignLockState: async () => ({ state: "funded", html: "f" }) });
const st = [...Array(121).fill(4), ...Array(67).fill(5), ...Array(8).fill(1), ...Array(4).fill(3), 2];   // the wallet it froze on
const orders = st.map((s, i) => ({ o: i + 1, st: s, hid: "h" }));
const page = () => { now += 9000; for (const od of orders) if (K.swapDue(od)) K.swapRefresh(od); };       // a redraw slower than the 8 s

page(); await nap(1500);
ok(draws === 1, "201 orders, a redraw slower than the recheck: one redraw, then quiet", draws);
ok(asks <= 10, "only the five running swaps were asked about", asks);
status = "claimed"; page(); await nap(700);
ok(draws === 2, "a lock that was claimed redraws, once for all of them", draws);
asks = 0; page(); await nap(400);
ok(asks === 1, "a complete swap is not asked about again; the filled one still is", asks);

let go; hold = new Promise((r) => go = r); now += 9000; asks = 0;
const od = orders[orders.length - 1], a = K.probeSwap(od); now += 9000; const b = await K.probeSwap(od);
ok(asks === 1 && b.nado === "claimed" && !K.swapDue(od), "a swap being asked about is not asked twice and keeps its last answer", [asks, b]);
go(); await a;

const O = new Function(`let otcSto = null, reads = 0; const _m = (s, m) => { reads++; return s[m]; };
  ${cut("let _ordFor = null", "const otcLeft")}
  return { set: (s) => { otcSto = s; }, otcOrders, reads: () => reads };`)();
O.set({ mk: { 1: 1, 2: 1 }, kind: { 1: 1, 2: 2 }, st: { 1: 1, 2: 1 } });
const l1 = O.otcOrders(), n1 = O.reads(); l1.reverse();
ok(l1.length === 2 && O.otcOrders()[0].o === 1 && O.reads() === n1, "the order list is built once per read, and a caller's sort stays its own");
O.set({ mk: { 1: 1 }, kind: { 1: 1 }, st: { 1: 5 } });
ok(O.otcOrders().length === 1 && O.otcOrders()[0].st === 5, "a new read gives a new list");
ok(!/probeSwap\([^)]*\)\.then\(\(\) => render/.test(js), "no answer redraws the page unasked");
console.log(fails ? fails + " FAILED" : "ALL PASS"); process.exit(fails ? 1 : 0);

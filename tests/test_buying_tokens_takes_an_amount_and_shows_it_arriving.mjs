/* Buying tokens in an app takes an AMOUNT and shows the purchase until it arrives (static/nadodapp.js wireWallet,
 * renderWallet, _balances). 2026-12-18, a user: "buying tokens in nado pets is confusing, tokens are represented in
 * percentages" and "when user buys tokens (in any app), they see no feedback (nothing happens)". Before this:
 *   - buy-in and cash-out were two % sliders ("60% · 3.2 NADO");
 *   - after the wallet sent the player back, a toast faded in seconds, and the "✓ bought" toast fired only when the balance
 *     moved against the first read AFTER the return, which can already include the buy-in, so it waited 3 minutes and then
 *     announced "✓ Tokens bought" whether or not anything had arrived.
 * The REAL pets page (every app shares this SDK code) in headless Chromium at phone width, the node API mocked, the wallet
 * round-trip intercepted at get.nadochain.com and answered as the wallet answers (?ok=1 / ?ok=0):
 *   1. the bank controls are amounts in NADO with quick picks, and no percentage anywhere;
 *   2. the picks fill the amount (Max = the wallet less the fee reserve), and Buy in sends exactly the amount typed;
 *   3. back from the wallet, a line says what is on its way, and it survives a reload;
 *   4. when the playable balance grows by the amount, the line goes and a ✓ names the amount and the new balance;
 *   5. a buy-in closed in the wallet says it was cancelled; one never seen says so after 5 minutes, never "✓";
 *   6. a cash-out sends its amount and shows its own line until the playable balance drops by it.
 * SHOTS=<dir> saves the bank card at phone width.
 * Run: node tests/test_buying_tokens_takes_an_amount_and_shows_it_arriving.mjs
 */
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
const sdk = readFileSync(join(ROOT, "static", "nadodapp.js"), "utf8");
// the source: no slider is left on the bank surface, and the old timeout "✓" is gone
check("the bank surface has no % slider left in the SDK", !/buyinSlider|cashoutSlider|type = "range"[^\n]*buy/.test(sdk));
check("a watch that times out never raises the ✓ (it says the purchase has not arrived)",
  /Date\.now\(\) - \(w\.ts \|\| 0\) > BANK_WATCH_MS\) \{[\s\S]{0,300}bankSlow/.test(sdk) && !/> 180000\) \{\s*this\._balWatch = null;/.test(sdk));
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(fails ? 1 : 0); }

// /protocol.js and a real address, as THIS tree renders them, in a throwaway HOME (CLAUDE.md rule 4)
const py = (code) => { const home = mkdtempSync(join(tmpdir(), "nado-bank-"));
  try { return execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)})\n` + code], { env: { ...process.env, HOME: home }, cwd: home }).toString(); }
  finally { rmSync(home, { recursive: true, force: true }); } };
const PROTO = py(`from ops import client_protocol; r = client_protocol.render_js(); sys.stdout.write(r.decode() if isinstance(r, bytes) else r)`);
const ADDR = py(`from ops.address_ops import make_address; print(make_address("ab" * 1312))`).trim();   // a real 50-hex address, checksum and all
const RAW = 10n ** 10n;
const st = { exec: 2n * RAW, l1: 50n * RAW };
const json = (res, o) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/protocol.js") { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(PROTO); }
  if (u.startsWith("/static/")) {
    const f = join(ROOT, u);
    if (existsSync(f)) { res.writeHead(200, { "content-type": u.endsWith(".css") ? "text/css" : u.endsWith(".json") ? "application/json" : u.endsWith(".wasm") ? "application/wasm" : "text/javascript" }); return res.end(readFileSync(f)); }
    if (process.env.DEBUG_BANK) console.log("404", u); res.writeHead(404); return res.end("");
  }
  if (u === "/" || u === "/index.html") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(readFileSync(join(ROOT, "static", "pets.html"))); }
  if (u === "/exec/bridge") return json(res, { balances: { [ADDR]: st.exec.toString(), burn: "0" } });
  if (u === "/get_account") return json(res, { address: ADDR, balance: st.l1.toString() });
  if (u === "/status") return json(res, { latest_block_height: 1000 });
  return json(res, {});
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const PORT = 9447, PROFILE = "/tmp/cdp-bank-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const pageErrors = [];     // an exception in the page is a finding, printed with the failure
const signs = [];          // every request the page sent to the wallet, decoded
let walletAnswer = "ok=1"; // how the wallet answers the next request
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const until = async (what, expr, ms = 20000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await evl(expr).catch(() => null); if (v) return v; await sleep(250); } throw new Error("timed out: " + what); };
const bank = `(() => { const $ = (i) => document.getElementById(i); const p = $("bankPend");
  return { pend: p && !p.classList.contains("hidden") ? p.textContent.trim() : "", bar: ($("alertBar") || {}).textContent || "",
           bal: ($("bal") || {}).textContent || "", buyHint: ($("buyAmtM") || {}).textContent || "", cashHint: ($("cashAmtM") || {}).textContent || "",
           buy: ($("buyAmt") || {}).value, cash: ($("cashAmt") || {}).value, card: ($("bankroll") || {}).innerText || "" }; })()`;
const load = async () => {
  await send("Page.navigate", { url: ORIGIN + "/" });
  await until("the bank controls", `!!document.getElementById("buyAmt") && document.getElementById("buyAmtM").textContent.length > 0`, 30000).catch(async (e) => { console.log("DEBUG", pageErrors, await evl(`JSON.stringify({ href: location.href, who: (document.getElementById("who")||{}).textContent, bank: !!document.getElementById("bankroll"), buy: !!document.getElementById("buyAmt"), bar: (document.getElementById("alertBar")||{}).textContent, ls: Object.keys(localStorage), res: performance.getEntriesByType("resource").map((r) => r.name.replace(location.origin, "") + ":" + Math.round(r.duration)).slice(-40) })`).catch((x) => String(x))); throw e; });
};
try {
  let v; for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v || typeof WebSocket === "undefined") { console.log("SKIP  no browser served CDP, or no WebSocket in this node"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", async (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === "Runtime.exceptionThrown") { pageErrors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300)); return; }
    if (m.method !== "Fetch.requestPaused") return;
    const rq = m.params.request, url = new URL(rq.url);
    // THE WALLET: decode what the page asked it to sign and send the player back the way the wallet does
    if (url.host === "get.nadochain.com" && url.searchParams.get("exec_sign")) {
      const p = JSON.parse(decodeURIComponent(escape(atob(url.searchParams.get("exec_sign"))))); signs.push(p);
      const back = url.searchParams.get("ret") + (url.searchParams.get("ret").includes("?") ? "&" : "?") + walletAnswer + "&addr=" + ADDR;
      const body = Buffer.from(`<!doctype html><script>location.replace(${JSON.stringify(back)})</script>`).toString("base64");
      send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html" }], body }, m.sessionId);
    } else { if (process.env.DEBUG_BANK) console.log("blocked", rq.url.slice(0, 120)); } if (!(url.host === "get.nadochain.com" && url.searchParams.get("exec_sign"))) send("Fetch.failRequest", { requestId: m.params.requestId, errorReason: "BlockedByClient" }, m.sessionId);   // the background-sign frame, analytics
  });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url: ORIGIN + "/static/i18n.js" }); await sleep(300);
  await evl(`localStorage.clear(); localStorage.setItem("nado_pets_me_v2", ${JSON.stringify(ADDR)}); localStorage.setItem("nado_lang", "en"); true`);
  await load();

  // 1. amounts, not percentages
  let b = await evl(bank);
  check("the bank controls are amounts in NADO with quick picks", await evl(`(() => { const p = [...document.querySelectorAll("#bankroll [data-pick]")].map((c) => c.textContent);
    return document.getElementById("buyAmt").tagName === "INPUT" && document.getElementById("buyAmt").type !== "range" && p.join("|") === "1|5|10|Max|All"; })()`),
    JSON.stringify(b));
  check("...and no percentage anywhere on them", !/%/.test(b.card) && (await evl(`document.querySelectorAll("#bankroll input[type=range]").length`)) === 0, b.card);
  check("...each says what it draws from: the wallet, the tokens", /50 NADO in your wallet/.test(b.buyHint) && /2 NADO in tokens/.test(b.cashHint), b.buyHint + " | " + b.cashHint);
  if (process.env.SHOTS) { await evl(`document.getElementById("bankroll").scrollIntoView(); true`); await sleep(300); const s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(process.env.SHOTS, "bank.png"), Buffer.from(s.result.data, "base64")); }
  if (process.env.SHOTS) { const m = await send("Page.getLayoutMetrics", {}); const h = Math.ceil(m.result.cssContentSize.height);
    const s = await send("Page.captureScreenshot", { format: "jpeg", quality: 60, captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: Math.min(h, 6000), scale: 1 } });
    writeFileSync(join(process.env.SHOTS, "page.jpg"), Buffer.from(s.result.data, "base64")); }

  // 2. picks fill the amount; Buy in sends exactly it
  await evl(`[...document.querySelectorAll("#bankroll [data-pick]")].find((c) => c.textContent === "Max").click(); true`);
  b = await evl(bank);
  check("Max fills the wallet less the fee reserve", b.buy === "49.999", b.buy);
  await evl(`[...document.querySelectorAll("#bankroll [data-pick]")].find((c) => c.textContent === "5").click(); document.getElementById("btnDeposit").click(); true`);
  const waitSigns = async (n) => { const t0 = Date.now(); while (signs.length < n && Date.now() - t0 < 20000) await sleep(200); };
  await waitSigns(1);   // the page has gone to the wallet (checking the page first races the navigation)
  check("Buy in sends exactly the amount picked", signs.length === 1 && signs[0].deposit && signs[0].deposit.amount === (5n * RAW).toString(), JSON.stringify(signs[0]));

  // 3. a line says what is on its way, and it survives a reload
  b = JSON.parse(await until("the on-its-way line", `(() => { const b = ${bank}; return b.pend ? JSON.stringify(b) : null; })()`, 10000));
  check("back from the wallet, a line says what is on its way", /Buying 5 NADO of tokens/.test(b.pend), b.pend);
  await load();
  b = JSON.parse(await until("the line after a reload", `(() => { const b = ${bank}; return b.pend ? JSON.stringify(b) : null; })()`, 10000));
  check("...and it is still there after a reload", /Buying 5 NADO of tokens/.test(b.pend), b.pend);

  // 4. the tokens arrive: the line goes, a ✓ names the amount and the new balance
  st.exec = 7n * RAW; st.l1 = 45n * RAW - 1000n;
  b = JSON.parse(await until("the arrival", `(() => { const b = ${bank}; return !b.pend && /✓/.test(b.bar) ? JSON.stringify(b) : null; })()`, 15000));
  check("when the tokens arrive the line goes and a ✓ names the amount and the new balance", /5 NADO of tokens added/.test(b.bar) && /7 NADO/.test(b.bar) && /7 NADO/.test(b.bal), JSON.stringify(b));

  // 5a. closed in the wallet: cancelled, said so
  walletAnswer = "ok=0";
  await until("the controls", `!!document.getElementById("buyAmt")`);
  await evl(`document.getElementById("buyAmt").value = "3"; document.getElementById("btnDeposit").click(); true`);
  await waitSigns(2);
  b = JSON.parse(await until("the cancel", `(() => { const b = ${bank}; return /Cancelled/.test(b.bar) ? JSON.stringify(b) : null; })()`, 20000));
  check("a buy-in closed in the wallet says it was cancelled, and no line waits for it", /nothing was sent/.test(b.bar) && !b.pend, JSON.stringify(b));

  // 5b. never seen: after 5 minutes it says so — never "✓"
  walletAnswer = "ok=1";
  await until("the controls", `!!document.getElementById("buyAmt")`);
  await evl(`document.getElementById("buyAmt").value = "3"; document.getElementById("btnDeposit").click(); true`);
  await waitSigns(3);
  await until("the second line", `(() => { const b = ${bank}; return /Buying 3 NADO/.test(b.pend); })()`, 20000);
  await evl(`(() => { const d = Date.now.bind(Date); Date.now = () => d() + 6 * 60 * 1000; return true; })()`);
  b = JSON.parse(await until("the not-arrived note", `(() => { const b = ${bank}; return !b.pend && b.bar ? JSON.stringify(b) : null; })()`, 15000));
  check("one never seen says after 5 minutes that it has not arrived, never ✓", /Not here yet/.test(b.bar) && !/✓/.test(b.bar), JSON.stringify(b));

  // 6. a cash-out sends its amount and shows its own line until the tokens drop by it
  await load();
  await evl(`[...document.querySelectorAll("#bankroll [data-pick]")].find((c) => c.textContent === "All").click(); true`);
  b = await evl(bank);
  check("All fills the whole token balance", b.cash === "7", b.cash);
  await until("the controls", `!!document.getElementById("cashAmt")`);
  await evl(`document.getElementById("cashAmt").value = "4"; document.getElementById("btnWithdraw").click(); true`);
  const t0 = Date.now();
  while (signs.length < 4 && Date.now() - t0 < 30000) await sleep(250);
  const wsg = signs[signs.length - 1] || {};
  check("Cash out sends exactly the amount typed", JSON.stringify(wsg).includes("bridge_withdraw") && JSON.stringify(wsg).includes((4n * RAW).toString()), JSON.stringify(wsg).slice(0, 300));
  b = JSON.parse(await until("the cash-out line", `(() => { const b = ${bank}; return b.pend ? JSON.stringify(b) : null; })()`, 20000));
  check("...and a line says it is on its way", /Cashing out 4 NADO/.test(b.pend), b.pend);
  st.exec = 3n * RAW;
  b = JSON.parse(await until("the cash-out recorded", `(() => { const b = ${bank}; return !b.pend && b.bar ? JSON.stringify(b) : null; })()`, 15000));
  check("...until the tokens drop by it (then the settlement note, not a ✓ about the wallet)", /Cash-out recorded/.test(b.bar), JSON.stringify(b));
} catch (e) { if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); } }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

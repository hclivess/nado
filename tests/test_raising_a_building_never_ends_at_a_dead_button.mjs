/* Raising a building never ends at a dead button (static/pets.js buildBase / renderHomestead). 2026-12-19, a player:
 * "raising a farm does nothing in pets". Their first pet was a Mason; the homestead form opened on Farm whatever pets they
 * had and DISABLED the Raise button, and a disabled button swallows the click without a word (the nginx log shows no
 * build request ever reached the wallet from them). Now:
 *   1. the form opens on a building the player's own pets CAN raise, with the button live;
 *   2. Raise sends the build for that trade with the right builder;
 *   3. picking a building none of their pets can raise keeps the button live, and the click says which trade is missing
 *      and offers the building they can raise; taking the offer switches the form to it.
 * The REAL pets page in headless Chromium at phone width, the node mocked, the wallet round-trip intercepted.
 * Run: node tests/test_raising_a_building_never_ends_at_a_dead_button.mjs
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
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(fails ? 1 : 0); }

// /protocol.js and a real address, as THIS tree renders them, in a throwaway HOME (CLAUDE.md rule 4)
const py = (code) => { const home = mkdtempSync(join(tmpdir(), "nado-egg-"));
  try { return execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)})\n` + code], { env: { ...process.env, HOME: home }, cwd: home }).toString(); }
  finally { rmSync(home, { recursive: true, force: true }); } };
const PROTO = py(`from ops import client_protocol; r = client_protocol.render_js(); sys.stdout.write(r.decode() if isinstance(r, bytes) else r)`);
const ADDR = py(`from ops.address_ops import make_address; print(make_address("ab" * 1312))`).trim();   // a real 50-hex address, checksum and all
const RAW = 10n ** 10n;
const st = { exec: 2n * RAW, l1: 50n * RAW };
const chain = { cursor: 5000 };
const PID = "424242", MASON = 2;   // one hatched pet, born a Mason (si % 5 == 2): it can raise a Quarry, not a Farm
const json = (res, o) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/protocol.js") { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(PROTO); }
  if (u.startsWith("/static/")) {
    const f = join(ROOT, u);
    if (existsSync(f)) { res.writeHead(200, { "content-type": u.endsWith(".css") ? "text/css" : u.endsWith(".json") ? "application/json" : u.endsWith(".wasm") ? "application/wasm" : "text/javascript" }); return res.end(readFileSync(f)); }
    if (process.env.DEBUG_BUILD) console.log("404", u); res.writeHead(404); return res.end("");
  }
  if (u === "/" || u === "/index.html") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(readFileSync(join(ROOT, "static", "pets.html"))); }
  if (u === "/exec/bridge") return json(res, { balances: { [ADDR]: st.exec.toString(), burn: "0" } });
  if (u === "/get_account") return json(res, { address: ADDR, balance: st.l1.toString() });
  if (u === "/status") return json(res, { latest_block_height: chain.cursor });
  if (u === "/exec/root") return json(res, { cursor: chain.cursor, root: "00" });
  if (u === "/exec/contract") return json(res, { storage: { ow: { [PID]: ADDR }, bh: { [PID]: 100 }, gn: { [PID]: "123456789123456789" }, si: { [PID]: 5 * 7 + MASON }, sp: { [PID]: 1 }, fu: { [PID]: chain.cursor + 432000 } } });
  if (u === "/exec/blockhash") { const hs = {}; for (const h of new URL(req.url, "http://x").searchParams.get("heights").split(",")) if (+h <= chain.cursor) hs[h] = (+h * 7919).toString(16).padStart(64, "0"); return json(res, { cursor: chain.cursor, hashes: hs }); }
  return json(res, {});
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const PORT = 9451, PROFILE = "/tmp/cdp-build-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const pageErrors = [];     // an exception in the page is a finding, printed with the failure
const signs = [];          // every request the page sent to the wallet, decoded
let walletAnswer = "ok=1"; // how the wallet answers the next request
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const until = async (what, expr, ms = 20000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await evl(expr).catch(() => null); if (v) return v; await sleep(250); } throw new Error("timed out: " + what); };
const load = async () => {
  await send("Page.navigate", { url: ORIGIN + "/" });
  await until("the page", `!!document.getElementById("btnMint") && (document.getElementById("buyAmtM") || {}).textContent.length > 0`, 30000).catch(async (e) => { console.log("DEBUG", pageErrors, await evl(`JSON.stringify({ href: location.href, who: (document.getElementById("who")||{}).textContent, bank: !!document.getElementById("bankroll"), buy: !!document.getElementById("buyAmt"), bar: (document.getElementById("alertBar")||{}).textContent, ls: Object.keys(localStorage), res: performance.getEntriesByType("resource").map((r) => r.name.replace(location.origin, "") + ":" + Math.round(r.duration)).slice(-40) })`).catch((x) => String(x))); throw e; });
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



  const waitSigns = async (n) => { const t0 = Date.now(); while (signs.length < n && Date.now() - t0 < 20000) await sleep(200); };
  const form = `(() => { const t = document.getElementById("buildTrade"), p = document.getElementById("buildPet"), b = document.getElementById("btnBuild");
    return t && p && b && p.options.length ? JSON.stringify({ trade: t.value, pets: [...p.options].map((o) => o.value), dis: b.disabled, txt: b.textContent }) : null; })()`;
  // 1. the form opens on the Quarry, the button live
  let f = JSON.parse(await until("the homestead form with a builder", form, 30000));
  check("the form opens on a building the player's pets can raise (Quarry for a Mason), not on Farm", f.trade === String(MASON) && f.pets[0] === PID, JSON.stringify(f));
  check("...and the Raise button is live", f.dis === false && /Quarry/.test(f.txt), JSON.stringify(f));
  // 3. the player picks Farm: the button stays live and the click explains
  await evl(`(() => { const t = document.getElementById("buildTrade"); t.value = "0"; t.dispatchEvent(new Event("change")); return true; })()`);
  f = JSON.parse(await evl(`(() => { const t = document.getElementById("buildTrade"), b = document.getElementById("btnBuild"); return JSON.stringify({ trade: t.value, dis: b.disabled, txt: b.textContent }); })()`));
  check("picking Farm keeps the player's choice and the button live", f.trade === "0" && f.dis === false && /Farm/.test(f.txt), JSON.stringify(f));
  await evl(`document.getElementById("btnBuild").click(); true`);
  const bar = JSON.parse(await until("the explanation", `(() => { const a = document.getElementById("alertBar"); return a ? JSON.stringify({ txt: a.textContent, act: (a.querySelector("button") || {}).textContent || "" }) : null; })()`, 5000));
  check("a Raise no pet can do says which trade is missing", /None of your pets is a Farmhand/.test(bar.txt), bar.txt);
  check("...and offers the building the player's pets can raise", bar.act === "Raise a Quarry instead", bar.act);
  check("...and sends nothing to the wallet", signs.length === 0, signs.length);
  await evl(`document.querySelector("#alertBar button").click(); true`);
  f = JSON.parse(await evl(form));
  check("taking the offer switches the form to the Quarry", f.trade === String(MASON) && f.pets[0] === PID, JSON.stringify(f));
  // 2. Raise: one build request for the Quarry, by the Mason, with the building fee
  await evl(`document.getElementById("btnBuild").click(); true`);
  await waitSigns(1);
  const b = (signs[0] || {}).blob || {};
  const BUILD_FEE = py(`from execnode.games import pets as P; print(P.BUILD_FEE)`).trim();
  check("Raise sends the build for the Quarry by the Mason, with the building fee",
    b.method === "build" && b.args && b.args[1] === MASON && String(b.args[2]) === PID && String((b.value && b.value.$big) || b.value) === BUILD_FEE,
    JSON.stringify(signs[0] || {}).slice(0, 300));
  check("the button is disabled only while that build is in flight (source)",
    /\$\("btnBuild"\)\.disabled = dapp\.busy\("build"\);/.test(readFileSync(join(ROOT, "static", "pets.js"), "utf8")), "");
  if (pageErrors.length) check("the page threw nothing", false, pageErrors.join(" | "));
} catch (e) { if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); } }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

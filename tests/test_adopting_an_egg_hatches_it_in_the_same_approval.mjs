/* Adopting an egg hatches it in the SAME wallet approval (static/pets.js mint(), the SDK's opts.then/thenAfter, the
 * wallet's then_after). 2026-12-18, a user: "egg hatching takes too long". Measured on that user's own egg: mint in block
 * 735959, the hatch signed in a SECOND approval ~55 s later and landing at 735973. Each transaction waits
 * TX_INCLUSION_DELAY (8 blocks, ~50 s) before any producer may include it, so an egg paid that wait twice and needed a
 * second trip through the wallet. Now the hatch rides the mint's approval, landing HATCH_DELAY + 3 blocks after the mint's
 * earliest block (the gene blocks are mint + HATCH_DELAY and the next one; 2 blocks of slack for a late mint).
 * The REAL pets page in headless Chromium at phone width, the node mocked, the wallet round-trip intercepted:
 *   1. Adopt sends ONE request: the mint with its fee, and the hatch of the same egg as its follow-up, delayed
 *      HATCH_DELAY + 3 blocks (read from pets-genes.js and execnode/games/pets.py, so the two cannot drift);
 *   2. once the gene blocks are final, the egg does NOT ask for a second approval while its own hatch is due;
 *   3. if that hatch never lands, the Hatch button comes back after the grace window;
 *   4. a wallet that could not send the follow-up (err2) gets the Hatch button as soon as the egg is ready.
 * Run: node tests/test_adopting_an_egg_hatches_it_in_the_same_approval.mjs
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
// the card button says what the card is FOR (2026-12-18, the operator: "what in the seven hells is a 'divoký ksicht'?" —
// "fierce face" described the artwork, and every language translated the description instead of the purpose)
{ const tr = JSON.parse(readFileSync(join(ROOT, "static", "i18n_games", "pets.json"), "utf8"));
  const bad = Object.entries(tr).filter(([, t]) => !/QR|二维码/.test(t["pets.downloadCard"] || "") || /fierce|ksicht|grimmig|féroce|feroz|feroce|свирепая/i.test(t["pets.downloadCard"]));
  check("the card button names its purpose (share, QR to challenge) in all 17 languages, not the artwork", Object.keys(tr).length === 17 && !bad.length, bad.map(([l]) => l).join(",")); }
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
const chain = { cursor: 1000, pid: null, bh: 0 };   // the exec layer as the page reads it
const json = (res, o) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/protocol.js") { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(PROTO); }
  if (u.startsWith("/static/")) {
    const f = join(ROOT, u);
    if (existsSync(f)) { res.writeHead(200, { "content-type": u.endsWith(".css") ? "text/css" : u.endsWith(".json") ? "application/json" : u.endsWith(".wasm") ? "application/wasm" : "text/javascript" }); return res.end(readFileSync(f)); }
    if (process.env.DEBUG_EGG) console.log("404", u); res.writeHead(404); return res.end("");
  }
  if (u === "/" || u === "/index.html") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(readFileSync(join(ROOT, "static", "pets.html"))); }
  if (u === "/exec/bridge") return json(res, { balances: { [ADDR]: st.exec.toString(), burn: "0" } });
  if (u === "/get_account") return json(res, { address: ADDR, balance: st.l1.toString() });
  if (u === "/status") return json(res, { latest_block_height: chain.cursor });
  if (u === "/exec/root") return json(res, { cursor: chain.cursor, root: "00" });
  if (u === "/exec/contract") return json(res, { storage: chain.pid ? { ow: { [chain.pid]: ADDR }, bh: { [chain.pid]: chain.bh }, fu: { [chain.pid]: chain.bh + 432000 } } : {} });
  if (u === "/exec/blockhash") { const hs = {}; for (const h of new URL(req.url, "http://x").searchParams.get("heights").split(",")) if (+h <= chain.cursor) hs[h] = (+h * 7919).toString(16).padStart(64, "0"); return json(res, { cursor: chain.cursor, hashes: hs }); }
  return json(res, {});
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const PORT = 9449, PROFILE = "/tmp/cdp-egg-" + process.pid;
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


  const HD = Number(py(`from execnode.games import pets as P; print(P.HATCH_DELAY)`).trim());
  check("the page and the contract agree on HATCH_DELAY", /export const HATCH_DELAY = (\d+);/.exec(readFileSync(join(ROOT, "static", "pets-genes.js"), "utf8"))[1] === String(HD), HD);
  const waitSigns = async (n) => { const t0 = Date.now(); while (signs.length < n && Date.now() - t0 < 20000) await sleep(200); };
  const hatchBtn = `(() => { const b = document.getElementById("btnHatch"); return b ? JSON.stringify({ dis: b.disabled, txt: b.textContent, vis: !!b.offsetParent }) : null; })()`;

  // 1. Adopt: one request, the mint and its hatch
  await evl(`document.getElementById("btnMint").click(); true`);
  await waitSigns(1);
  const s0 = signs[0] || {};
  const blob = JSON.parse(JSON.stringify(s0.blob || {})), then = s0.then || {};
  check("Adopt sends the mint with its fee", blob.method === "mint" && String((blob.value && blob.value.$big) || blob.value) === String(10n ** 10n), JSON.stringify(s0).slice(0, 300));
  check("...and the hatch of the SAME egg as its follow-up, in the same approval",
    then.method === "hatch" && then.op === "call" && JSON.stringify(then.args) === JSON.stringify([Number(blob.args && blob.args[0])]), JSON.stringify(s0).slice(0, 400));
  // the wallet decides whether to ask: with auto-sign-all on, an adopt signs with no tap (2026-12-19, "the auto sign toggle
  // doesn't seem to do anything" — the SDK used to force the confirm on every two-step request)
  check("...and the SDK forces no confirm of its own (the wallet's auto-sign applies)", s0.confirm === undefined, JSON.stringify(s0).slice(0, 200));
  check("...landing HATCH_DELAY + 3 blocks after the mint's earliest block", s0.then_after === HD + 3, s0.then_after);
  check("...and the follow-up moves no value", ["value", "asset", "amount", "to", "spender"].every((k) => then[k] === undefined), JSON.stringify(then));

  // 2. the egg lands; its gene blocks become final; it does not ask for a second approval while its own hatch is due
  chain.pid = String(blob.args[0]); chain.cursor = 1001; chain.bh = 1001 + HD;
  await until("the egg", `!!document.getElementById("btnHatch") && document.getElementById("btnHatch").offsetParent !== null`, 20000);
  chain.cursor = chain.bh + 1;
  let h = JSON.parse(await until("the gene blocks read", `(() => { const s = document.getElementById("petStage"); return s && s.innerHTML.includes("egg-ready") ? ${hatchBtn} : null; })()`, 20000));
  check("with the gene blocks final, the egg's own hatch is awaited, not a second approval", h.dis === true && /Hatching/.test(h.txt), JSON.stringify(h));
  await sleep(3500);
  check("...and no second request went to the wallet", signs.length === 1, signs.length);

  // 3. that hatch never landed: after the grace window the Hatch button comes back
  chain.cursor = chain.bh + 1 + (HD + 3) + 6;
  h = JSON.parse(await until("the button back", `(() => { const b = document.getElementById("btnHatch"); return b && !b.disabled ? ${hatchBtn} : null; })()`, 20000));
  check("a hatch that never landed hands the egg back to the Hatch button", h.dis === false && /Hatch the egg/.test(h.txt), JSON.stringify(h));

  // 4. a wallet that could not send the follow-up: the Hatch button as soon as the egg is ready
  await evl(`localStorage.removeItem("nado_pets_mine"); true`);
  chain.pid = null; chain.cursor = 2000;
  walletAnswer = "ok=1&err2=relay%20unavailable";
  await load();
  await evl(`document.getElementById("btnMint").click(); true`);
  await waitSigns(2);
  const s1 = signs[1] || {};
  chain.pid = String(((s1.blob || {}).args || [])[0]); chain.cursor = 2001; chain.bh = 2001 + HD;
  await until("the second egg", `!!document.getElementById("btnHatch") && document.getElementById("btnHatch").offsetParent !== null`, 20000);
  chain.cursor = chain.bh + 1;
  h = JSON.parse(await until("the button", `(() => { const b = document.getElementById("btnHatch"); return b && !b.disabled ? ${hatchBtn} : null; })()`, 20000));
  check("a follow-up the wallet could not send leaves the Hatch button to the player at once", h.dis === false, JSON.stringify(h));
  if (pageErrors.length) check("the page threw nothing", false, pageErrors.join(" | "));
} catch (e) { if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); } }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

/* The safety hold is offered, and held payments show with their Cancel (static/interface.js renderAuth's hold line,
 * holdBlocks, refreshHeld; static/interface.html #authHold / #btnAuthHold / #heldPanel; protocol.py "DELAYED, CANCELLABLE
 * TRANSFERS").
 *
 * Operator 2026-12-09, after Starknet L1's delayed transfers: "implement those two concepts". The page's own markup, CSS
 * and functions, in headless Chromium at phone width, the network stubbed:
 *   - a protected account, once the chain takes holds, is offered one — said as the benefit ("Give yourself time to
 *     cancel"), with "Add a safety hold to payments"; with a hold it reads "Safety hold ✓ …" and offers to change it;
 *   - an unprotected account, or any account below the gate, is offered nothing (a hold needs the recovery key);
 *   - "Payments on the way" lists a sent payment with its Cancel and a received one without, fits a 390 px phone, and
 *     hides when nothing is held.
 * SHOTS=<dir> saves hold-offer.png / hold-on.png / held-panel.png.
 * Run: node tests/test_the_safety_hold_is_offered_and_held_payments_show_with_their_cancel.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
const html = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
function fn(name) {
  const a = js.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (a < 0) throw new Error("no function " + name);
  let i = js.indexOf("{", js.indexOf(")", a)), d = 0;
  for (; i < js.length; i++) { if (js[i] === "{") d++; else if (js[i] === "}" && --d === 0) break; }
  return js.slice(a + 1, i + 1);
}
const line = (p) => { const i = js.indexOf(p); return js.slice(i, js.indexOf("\n", i)); };
const between = (a, b) => { const i = html.indexOf(a); return html.slice(i, html.indexOf(b, i)); };
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => { try { return existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b); } catch { return false; } });
if (!BROWSER) { console.log("SKIP  no Chromium on this host"); process.exit(0); }

const ME = "n" + "1".repeat(45), OTHER = "n" + "2".repeat(45), HOT = "aa".repeat(1312), REC = "bb".repeat(1312);
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
<div class="card">${between('<!-- PAYMENTS ON THE WAY', '<div id="cashOutPanel"')}</div>
<div class="card">${between('<div id="authWrap"', '<!-- The "Real device"')}</div>
<script>
const $ = (id) => document.getElementById(id);
const show = (id, on) => { const e = $(id); if (e) e.classList.toggle("hidden", !on); };
const i18 = (k, d, v) => String(d).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const humanizeSeconds = (s) => s + "s", schemeOf = () => "mldsa44", hdAlg = () => undefined, schemeKeysLive = () => true;
const SIG_ML44 = "mldsa44", SIG_NAMES = { mldsa44: "ML-DSA-44" }, log = () => {}, DENOMINATION = 10000000000n;
const P = { TRANSFER_HOLD_HEIGHT: 1000, HOLD_MAX: 14400, AUTH_DELAY: 14400 };
const state = { latest: 2000, wallet: { address: "${ME}" }, activeIdx: 0, authAcct: null };
let HELD = [];
const rpcJSON = async () => ({ ok: true, data: { held: HELD } });
const heldCancelGo = async () => {};
${line("const HOLD_CHOICES_H =")}
${fn("bnum")}
${fn("rawToNado")}
${fn("blocksToEta")}
${fn("authEffective")}
${fn("holdLive")}
${fn("holdBlocks")}
${fn("holdIsProtected")}
// renderAuth judges "protected" with renewers set aside (doc/renewal.md)
${["policyKeys", "authRenewOnly", "authRenewers", "authRemap", "authWithRenewers", "authCore", "authCoreIsSingle"].map(fn).join("\n")}
${fn("renderAuth")}
${fn("refreshHeld")}
const PROT = { v: 1, keys: ["${HOT}", "${REC}"], sign: ["ID", 0], reconf: ["THRESHOLD", 2, [["ID", 0], ["ID", 1]]] };
window.setAcct = (cfg, latest) => { state.latest = latest; state.authAcct = { address: "${ME}", cfg, pending: null, active: true, signerIdx: 0 }; renderAuth(); };
window.setHeld = async (rows) => { HELD = rows; await refreshHeld(); };
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => {
  if (req.url === "/" || req.url.startsWith("/?")) { res.writeHead(200, { "content-type": "text/html" }); return res.end(PAGE); }
  const f = join(ROOT, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(join(ROOT, "static")) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL0 = `http://127.0.0.1:${server.address().port}/`;
const PORT = 9382, PROFILE = "/tmp/cdp-hold-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT,
  "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (method, params, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId: s })); });
async function evl(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result.exceptionDetails) throw new Error("page threw: " + JSON.stringify(r.result.exceptionDetails.exception).slice(0, 300));
  return r.result.result.value;
}
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
async function shot(name, sel) {
  if (!process.env.SHOTS) return;
  const box = await evl(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const r = await send("Page.captureScreenshot", { format: "png", clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 2 } });
  writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from(r.result.data, "base64"));
}
const visible = (id) => `(() => { const e = $(${JSON.stringify(id)}); return !!e && !e.classList.contains("hidden") && e.offsetParent !== null; })()`;

try {
  let v = null;
  for (let i = 0; i < 30 && !v; i++) { await sleep(1000); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) {
    try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
    server.close(); rmSync(PROFILE, { recursive: true, force: true });
    console.log("SKIP  no browser served CDP on this host"); process.exit(0);
  }
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url: URL0 });
  for (let i = 0; i < 40; i++) { await sleep(150); if (await evl(`window.ready === true && document.readyState === "complete"`).catch(() => false)) break; }

  // a protected account, the gate passed, no hold yet: the offer
  await evl(`setAcct(PROT, 2000)`);
  const offer = await evl(`({ line: $("authHold").textContent, btn: $("btnAuthHold").textContent, shown: ${visible("btnAuthHold")} })`);
  check("a protected account is offered a hold, said as the benefit", offer.shown && /Give yourself time to cancel/.test(offer.line)
    && offer.btn === "Add a safety hold to payments", JSON.stringify(offer));
  await shot("hold-offer", "#authWrap");
  // with a hold
  await evl(`setAcct(Object.assign({}, PROT, { v: 2, hold: 600 }), 2000)`);
  const on = await evl(`({ line: $("authHold").textContent, btn: $("btnAuthHold").textContent })`);
  check("with a hold it reads as a safety ✓ and offers to change it", /^Safety hold ✓ — payments arrive 60 min after you send them/.test(on.line)
    && on.btn === "Change the safety hold", JSON.stringify(on));
  await shot("hold-on", "#authWrap");
  // nothing for an unprotected account, nothing below the gate
  await evl(`setAcct({ v: 1, keys: ["${HOT}"], sign: ["ID", 0], reconf: ["ID", 0] }, 2000)`);
  check("an unprotected account is offered no hold (it needs the recovery key)", !(await evl(visible("btnAuthHold"))));
  await evl(`setAcct(PROT, 500)`);
  check("below the gate no account is offered one", !(await evl(visible("btnAuthHold"))));

  // payments on the way (back at the tip 2000: the sent one arrives at 2600 = 60 min, the received one at 2010 = 60 s)
  await evl(`setAcct(PROT, 2000)`);
  await evl(`setHeld([{ txid: "${"c".repeat(64)}", at: 2600, sender: "${ME}", recipient: "${OTHER}", amount: 250000000 },
                      { txid: "${"d".repeat(64)}", at: 2010, sender: "${OTHER}", recipient: "${ME}", amount: 100000000 }])`);
  const hp = await evl(`(() => { const p = $("heldPanel"); return { shown: !p.classList.contains("hidden"), text: p.textContent,
    cancels: p.querySelectorAll("button[data-unhold]").length, cancelFor: (p.querySelector("button[data-unhold]") || {}).dataset?.unhold,
    over: document.documentElement.scrollWidth > 390 || p.scrollWidth > p.clientWidth + 1 }; })()`);
  check("Payments on the way lists the sent payment with its arrival", hp.shown && /Payments on the way/.test(hp.text)
    && /NADO to n22222222222… — arrives in about 60 min/.test(hp.text), hp.text);
  check("...and the received one", /NADO from n22222222222… — arrives in about 60s/.test(hp.text), hp.text);
  check("only the sent payment has a Cancel, naming its txid", hp.cancels === 1 && hp.cancelFor === "c".repeat(64), JSON.stringify(hp));
  check("it fits a 390 px phone", !hp.over);
  await shot("held-panel", "#heldPanel");
  await evl(`setHeld([])`);
  check("with nothing held the panel is hidden", !(await evl(visible("heldPanel"))));
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

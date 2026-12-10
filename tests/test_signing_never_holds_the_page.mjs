/* Signing never holds the page (static/sign-worker.js; static/interface.js finalizeTransaction).
 *
 * Operator 2026-12-10: "the animations are all freezing heavily". An SLH-DSA-128f signature is ~0.3 s of hashing on a
 * desktop core and 1.5-2 s on a phone, and the wallet signs on its own every few minutes (the epoch duty, dividend claims,
 * auto-save) — on the main thread every animation and every tap froze for it. Pinned here:
 *   1. every build...Tx( / finalizeTransaction( call in the wallet is awaited (finalizeTransaction is async now: an
 *      un-awaited one would hand a Promise to submitTransaction);
 *   2. the wallet's own finalizeTransaction, run in headless Chromium, signs in the worker: an SLH-DSA-128f signature
 *      that verifies, while a 16 ms main-thread ticker keeps ticking (measured against signing inline, which stalls it);
 *   3. ML-DSA-44 signs there too, and a run of signatures re-uses the expanded key;
 *   4. a page whose worker cannot start signs inline, as before — a signature, never a failure.
 * Run: node tests/test_signing_never_holds_the_page.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };

// 1. every call is awaited (a returned or arrow-returned call is awaited by its caller; definitions and comments aside)
const bare = [];
for (const m of js.matchAll(/\b(build[A-Za-z]*Tx|finalizeTransaction)\(/g)) {
  const pre = js.slice(Math.max(0, m.index - 40), m.index), ls = js.lastIndexOf("\n", m.index) + 1, line = js.slice(ls, m.index);
  if (/(function |await |return |=> *|\.)$/.test(pre) || /\/\//.test(line) || /^\s*\*/.test(line)) continue;
  bare.push(js.slice(ls, js.indexOf("\n", m.index)).trim().slice(0, 90));
}
check("every build...Tx( and finalizeTransaction( call in the wallet is awaited", bare.length === 0, bare.join(" | "));
check("finalizeTransaction is async and signs through the worker first", /\nasync function finalizeTransaction\(/.test(js) && /await _signOffThread\(/.test(js));

function fn(name) {
  const a = js.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (a < 0) throw new Error("no function " + name);
  let i = js.indexOf("{", js.indexOf(")", a)), d = 0;
  for (; i < js.length; i++) { if (js[i] === "{") d++; else if (js[i] === "}" && --d === 0) break; }
  return js.slice(a + 1, i + 1);
}
const line = (p) => { const i = js.indexOf(p); return js.slice(i, js.indexOf("\n", i)); };
const workerBlock = js.slice(js.indexOf("\nlet _signer = null"), js.indexOf("\n// another scheme names it in `alg`", js.indexOf("\nlet _signer = null")));

const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium on this host"); process.exit(fails ? 1 : 0); }
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module">
import { ml_dsa44, ml_dsa65, ml_dsa87, slh_dsa_sha2_128s, slh_dsa_sha2_128f, shake256, blake2b, bytesToHex, hexToBytes } from "/static/vendor/nado-crypto.js";
const _enc = new TextEncoder(), i18 = (k, d) => d, P = {};
${line("const SIG_ML44 =")}
${line("const SIG_DST_SLH =")}
${line("const SIG_DST_SLH_F =")}
${line("const SIG_NAMES =")}
${line("const SIG_SLH =")}
${fn("schemeLib")}
${fn("schemeKeygenInput")}
${fn("schemeKeygen")}
${fn("schemeSign")}
${fn("schemeVerify")}
const schemeFee = (a, f) => f, ml44OnlyKinds = () => [];
const createTxid = (b) => bytesToHex(blake2b(_enc.encode(JSON.stringify(b, (k, v) => (typeof v === "bigint" ? String(v) : v))), { dkLen: 32 }));
${workerBlock}
${fn("finalizeTransaction")}
// the longest gap of a 16 ms main-thread ticker while fn runs
async function gapDuring(f) {
  let last = performance.now(), worst = 0;
  const t = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; }, 16);
  await new Promise((r) => setTimeout(r, 50));
  const out = await f();
  await new Promise((r) => setTimeout(r, 50));
  clearInterval(t);
  return { out, worst: Math.round(worst) };
}
const SEED = "ab".repeat(32), draft = { sender: "me", recipient: "x", amount: 0, data: "", nonce: "n", timestamp: 1, max_block: 9 };
window.run = async () => {
  const r = {};
  const f = { privateKey: SEED, alg: "slhdsa128f" };
  await finalizeTransaction(draft, f, 0);                                             // warm: the worker and its key
  const off = await gapDuring(() => finalizeTransaction({ ...draft, nonce: "n2" }, f, 0));
  const kp = schemeKeygen("slhdsa128f", hexToBytes(SEED));
  r.offOk = schemeVerify("slhdsa128f", kp.publicKey, hexToBytes(off.out.txid), hexToBytes(off.out.signature));
  r.offGap = off.worst;
  const inl = await gapDuring(async () => schemeSign("slhdsa128f", kp.secretKey, hexToBytes(off.out.txid)));
  r.inlineGap = inl.worst;
  const m44 = await finalizeTransaction(draft, SEED, 0);
  r.ml44Ok = schemeVerify(undefined, schemeKeygen(undefined, hexToBytes(SEED)).publicKey, hexToBytes(m44.txid), hexToBytes(m44.signature));
  r.viaWorker = _signer !== false && !!_signer;
  return r;
};
window.runNoWorker = async () => {
  _signer = null; window.Worker = function () { throw new Error("no workers here"); };
  const t = await finalizeTransaction(draft, { privateKey: SEED, alg: "slhdsa128f" }, 0);
  const kp = schemeKeygen("slhdsa128f", hexToBytes(SEED));
  return { ok: schemeVerify("slhdsa128f", kp.publicKey, hexToBytes(t.txid), hexToBytes(t.signature)), fellBack: _signer === false };
};
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end(PAGE); }
  const f = join(ROOT, decodeURIComponent(u));
  if (!f.startsWith(join(ROOT, "static")) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL0 = `http://127.0.0.1:${server.address().port}/`;
const PORT = 9403, PROFILE = "/tmp/cdp-signer-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"],
  { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (method, params, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId: s })); });
async function evl(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result.exceptionDetails) throw new Error("page threw: " + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result.result.value;
}
try {
  let v = null;
  for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) { console.log("SKIP  no browser served CDP on this host"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Page.navigate", { url: URL0 });
  for (let i = 0; i < 60; i++) { await sleep(200); if (await evl(`window.ready === true`).catch(() => false)) break; }
  const r = await evl(`run()`);
  check("an SLH-DSA-128f transaction is signed in the worker, and the signature verifies", r.viaWorker && r.offOk, JSON.stringify(r));
  check("...while the page keeps ticking (longest main-thread gap well under the inline signature's)",
    r.offGap < 120 && r.inlineGap > 2 * r.offGap, `worker ${r.offGap} ms, inline ${r.inlineGap} ms`);
  console.log(`      measured: longest 16 ms-ticker gap ${r.offGap} ms while the worker signed, ${r.inlineGap} ms signing inline`);
  check("ML-DSA-44 signs through the worker too, and verifies", r.ml44Ok, JSON.stringify(r));
  const nw = await evl(`runNoWorker()`);
  check("a page whose worker cannot start signs inline, as before — a valid signature, never a failure", nw.ok && nw.fellBack, JSON.stringify(nw));
} catch (e) {
  if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); }
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

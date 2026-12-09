/* The invite rewards are real vouchers, in every language (static/interface.html .ie-hero; static/interface.css "THE
 * REWARDS ARE VOUCHERS"; static/i18n/earn.json earn.voucher).
 *
 * Operator 2026-12-09, of "Invite & earn  +2.5 for you + +2.5 for your friend": "these should look like real vouchers".
 * In the invite cards' accepted manner (fine-line gold engraving on deep paper). The page's own markup and stylesheet in
 * headless Chromium at phone width:
 *   - each reward is a voucher: a VOUCHER head, notches cut into both sides at a dashed tear-off line, an engraved
 *     guilloché ground and inner frame, the amount struck in gold;
 *   - a slow shine passes over it — transform only, on its own layer — and none with reduced motion;
 *   - in all 17 languages the head and the line under the amount fit the voucher, and the pair fits a 390 px phone;
 *     in Arabic the amount still reads "+2.5 NADO".
 * SHOTS=<dir> saves vouchers-<lang>.png.
 * Run: node tests/test_the_invite_rewards_are_real_vouchers_in_every_language.mjs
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
const between = (a, b) => { const i = html.indexOf(a); return html.slice(i, html.indexOf(b, i)); };
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => { try { return existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b); } catch { return false; } });
if (!BROWSER) { console.log("SKIP  no Chromium on this host"); process.exit(0); }

const I18N = JSON.parse(readFileSync(join(ROOT, "static", "i18n", "earn.json"), "utf8"));
const PAGE = `<!doctype html><html data-theme="violet"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
<div class="card" id="card">${between('<div class="ie-hero">', '<p class="small dim ie-deal"')}</div>
<script>
const I18N = ${JSON.stringify(I18N)};
const $ = (id) => document.getElementById(id);
window.lang = (l) => { document.documentElement.lang = l; document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
  document.querySelectorAll("#card [data-i18n]").forEach((e) => { e.textContent = I18N[l][e.dataset.i18n] || e.textContent; }); };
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
const PORT = 9389, PROFILE = "/tmp/cdp-voucher-" + process.pid;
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
async function shot(name) {
  if (!process.env.SHOTS) return;
  const b = await evl(`(() => { const r = document.querySelector(".ie-hero").getBoundingClientRect(); return { x: r.x - 8, y: r.y - 8, w: r.width + 16, h: r.height + 16 }; })()`);
  const r = await send("Page.captureScreenshot", { format: "png", clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 1 } });
  writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from(r.result.data, "base64"));
}
async function open(motion) {
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion ? "no-preference" : "reduce" }] });
  await send("Page.navigate", { url: URL0 });
  for (let i = 0; i < 40; i++) { await sleep(150); if (await evl(`window.ready === true && document.readyState === "complete"`).catch(() => false)) break; }
}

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
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: true });

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 500, deviceScaleFactor: 2, mobile: true });
  await open(true);
  await sleep(400);
  const vo = await evl(`(() => { const e = document.querySelector(".ie-voucher"), cs = getComputedStyle(e), b = getComputedStyle(e, "::before"),
    a = getComputedStyle(e, "::after"), amt = e.querySelector(".ie-amt");
    return { n: document.querySelectorAll(".ie-voucher").length, head: e.querySelector(".ie-v-head").textContent,
      mask: cs.maskImage || cs.webkitMaskImage, ground: cs.backgroundImage, frame: b.borderTopStyle + " " + b.borderTopWidth,
      tear: getComputedStyle(amt).borderTopStyle, gold: getComputedStyle(amt).backgroundImage, clip: getComputedStyle(amt).webkitBackgroundClip || getComputedStyle(amt).backgroundClip,
      shine: a.animationName, shineProp: a.willChange }; })()`);
  check("each reward is a voucher with a VOUCHER head", vo.n === 2 && vo.head === "Voucher", JSON.stringify(vo));
  check("...notches cut into both sides, a dashed tear-off line under the head",
    (vo.mask.match(/radial-gradient/g) || []).length === 2 && vo.tear === "dashed", JSON.stringify({ mask: vo.mask.slice(0, 120), tear: vo.tear }));
  check("...an engraved guilloché ground on deep paper, an inner frame, the amount struck in gold",
    /data:image\/svg\+xml/.test(vo.ground) && /radial-gradient/.test(vo.ground) && vo.frame === "solid 1px" && /linear-gradient/.test(vo.gold) && vo.clip === "text",
    JSON.stringify({ frame: vo.frame, clip: vo.clip, ground: vo.ground.slice(0, 60) + "…" + vo.ground.slice(-90), gold: vo.gold }));
  // the engraving must actually PAINT: an unescaped quote or "#" inside the data URI once dropped the whole layer while
  // the computed style still named it — so decode it as an image
  const eng = await evl(`new Promise((ok) => { const u = getComputedStyle(document.querySelector(".ie-voucher")).backgroundImage.match(/url\\("(.*?)"\\)/);
    if (!u) return ok({ err: "no url" }); const im = new Image(); im.onload = () => ok({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => ok({ err: "decode failed" }); im.src = u[1]; })`);
  check("...and the engraving decodes and paints (not a broken layer)", eng.w > 0 && eng.h > 0, JSON.stringify(eng));
  check("...and a shine passes over it, transform only (composited)", vo.shine === "ieShine" && vo.shineProp === "transform", JSON.stringify(vo));

  const langs = Object.keys(I18N);
  check("the voucher head is translated in all 17 languages", langs.length === 17 && langs.every((l) => I18N[l]["earn.voucher"]), langs.filter((l) => !I18N[l]["earn.voucher"]).join(","));
  const bad = [];
  for (const l of langs) {
    await evl(`lang("${l}")`); await sleep(120);
    const r = await evl(`(() => { const out = []; document.querySelectorAll(".ie-voucher").forEach((v) => {
        const vb = v.getBoundingClientRect();
        v.querySelectorAll(".ie-v-head, .ie-amt, .ie-who").forEach((e) => { const rb = e.getBoundingClientRect();
          if (rb.left < vb.left - 0.5 || rb.right > vb.right + 0.5 || e.scrollWidth > e.clientWidth + 1) out.push(e.className + ":" + e.textContent); });
        const hd = v.querySelector(".ie-v-head"); if (hd.getBoundingClientRect().height > 26) out.push("head wraps:" + hd.textContent); });
      if (document.documentElement.scrollWidth > 390) out.push("page overflows");
      return out; })()`);
    if (r.length) bad.push(l + ": " + r.join(" | "));
    if (["en", "de", "ja", "ar"].includes(l)) await shot("vouchers-" + l);
  }
  await evl(`lang("ar")`);
  const ar = await evl(`(() => { const a = document.querySelector(".ie-amt"); return { dir: getComputedStyle(a).direction, page: document.documentElement.dir }; })()`);
  check("right to left, the amount still reads \"+2.5 NADO\" (an isolated left-to-right run)", ar.page === "rtl" && ar.dir === "ltr", JSON.stringify(ar));
  check("in every language the head and the lines fit the voucher, and the pair fits a 390 px phone", !bad.length, bad.join(" ; "));

  await open(false);
  const still = await evl(`getComputedStyle(document.querySelector(".ie-voucher"), "::after").animationName`);
  check("with reduced motion: no shine", still === "none", still);
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

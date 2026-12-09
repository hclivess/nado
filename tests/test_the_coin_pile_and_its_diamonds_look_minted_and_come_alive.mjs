/* The coin pile and its diamonds look minted and come alive (static/interface.js _coin / _gem / _glint / renderCoinPile /
 * coinShower; static/interface.css "THE COIN PILE IS ALIVE").
 *
 * Operator 2026-12-09: "those diamonds and coins etc need to look better and have animations to them". The wallet's own
 * drawing functions and stylesheet in headless Chromium:
 *   - a coin is minted: a reeded edge, a raised rim, the struck hexagon and a highlight, in every metal tier;
 *   - the top tier is brilliant-cut diamonds, ten facets each;
 *   - the pile drops in piece by piece (bottom row first) and glints flare over it, the richest wallet's crown too;
 *   - PERFORMANCE ("performance of those animations is not amazing", a full diamond pile measured 19 fps at 4x CPU
 *     throttle): once landed NOTHING animates inside the SVG; the glints are HTML on an overlay, transform/opacity only;
 *   - a poll that re-renders the same pile replays nothing (the same nodes stay); a bigger pile drops in again;
 *   - the picture is cropped to the pile: no empty band above a small one, nothing clipped off a tall one, pieces one size;
 *   - with reduced motion asked for, nothing moves; the shower's coins tumble edge-on and gems flash.
 * SHOTS=<dir> saves pile-<tier>.png.
 * Run: node tests/test_the_coin_pile_and_its_diamonds_look_minted_and_come_alive.mjs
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

const block = js.slice(js.indexOf("\nfunction _erf("), js.indexOf("\n// Exact rank from the relay"));
const shower = js.slice(js.indexOf("\nconst _SHOWER_TIERS"), js.indexOf("\n/* -----", js.indexOf("\nconst _SHOWER_TIERS")));
const PAGE = `<!doctype html><html data-theme="violet"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
<div class="card">${between('<div id="coinPileWrap"', '<div id="coinPileCap"')}<div id="coinPileCap"></div></div></div>
<button id="btnCollect" style="margin-top:40px">Collect</button>
<script>
const $ = (id) => document.getElementById(id);
const i18 = (k, d, v) => String(d).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
const state = {}, rpcJSON = async () => null;
${block}
${shower}
// a population of 1000 wallets ranked 1..1000 NADO; a wallet's percentile picks its tier
const ranks = Array.from({ length: 1000 }, (_, i) => BigInt(1000 - i));
window.pile = (atRank) => renderCoinPile(BigInt(1000 - atRank), { count: 1000, ranks, richest: 1000n });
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
const PORT = 9387, PROFILE = "/tmp/cdp-pile-" + process.pid;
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
  const b = await evl(`(() => { const r = $("coinPileWrap").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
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
  // rank 700 → bronze, 250 → silver, 50 → gold, 3 → diamond, 0 → the richest (crown)
  for (const [rank, tier] of [[700, "bronze"], [250, "silver"], [50, "gold"], [3, "diamond"], [0, "richest"]]) {
    await evl(`pile(${rank})`);
    await sleep(tier === "diamond" || tier === "richest" ? 2600 : 1600);
    const r = await evl(`(() => { const s = $("coinPile"), pcs = s.querySelectorAll(".pc");
      return { cap: $("coinPileCap").textContent, pcs: pcs.length, reeds: s.querySelectorAll(".pc path[stroke-width='.7']").length,
        hex: s.querySelectorAll(".pc > polygon[stroke-width='.6']").length, facets: s.querySelectorAll(".pc > polygon:not([stroke-width])").length,
        glints: document.querySelectorAll("#coinPileGlints .pglint").length,
        svgAnims: [...s.querySelectorAll("*")].filter((e) => !e.classList.contains("pc") && getComputedStyle(e).animationName !== "none").length, drop: getComputedStyle(pcs[0]).animationName,
        d0: parseFloat(pcs[0].style.animationDelay), d1: parseFloat(pcs[pcs.length - 1].style.animationDelay),
        glintAnim: getComputedStyle(document.querySelector("#coinPileGlints .pglint")).animationName,
        glintProps: getComputedStyle(document.querySelector("#coinPileGlints .pglint")).willChange }; })()`);
    if (tier === "diamond" || tier === "richest") {
      check(`${tier}: brilliant-cut diamonds, ten facets each`, r.facets === r.pcs * 10 && /diamond/.test(r.cap), JSON.stringify(r));
    } else {
      check(`${tier}: minted coins — a reeded edge, the struck hexagon`, r.pcs > 0 && r.reeds === r.pcs && r.hex === r.pcs && r.facets === 0 && r.cap.includes(tier), JSON.stringify(r));
    }
    check(`${tier}: it drops in piece by piece, bottom row first, and glints flare over it`,
      r.drop === "pileDrop" && r.d0 === 0 && r.d1 > 0 && r.glints >= 3 && r.glintAnim === "pileGlint", JSON.stringify(r));
    check(`${tier}: nothing animates inside the SVG but the one-off drop; the glints are composited (transform, opacity)`,
      r.svgAnims === 0 && /transform/.test(r.glintProps) && /opacity/.test(r.glintProps), JSON.stringify(r));
    await shot("pile-" + tier);
  }
  const crop = {};
  for (const [rank, tier] of [[700, "bronze"], [3, "diamond"], [0, "richest"]]) {
    await evl(`pile(${rank})`); await sleep(2600);
    crop[tier] = await evl(`(() => { const s = $("coinPile"), r = s.getBoundingClientRect(), all = [...s.querySelectorAll(".pc"), ...document.querySelectorAll("#coinPileGlints .pglint")];
      const top = Math.min(...all.map((e) => e.getBoundingClientRect().top)), bot = Math.max(...all.map((e) => e.getBoundingClientRect().bottom));
      const one = s.querySelector(".pc").getBoundingClientRect();
      return { gapTop: top - r.top, gapBot: r.bottom - bot, h: r.height, piece: Math.round(one.width) }; })()`);
  }
  const cs = Object.values(crop);
  check("the picture is cropped to the pile: no empty band above, nothing clipped, a diamond the same size in a small pile and a tall one",
    cs.every((c) => c.gapTop >= 0 && c.gapTop < 30 && c.gapBot >= -1) && Math.abs(crop.diamond.piece - crop.richest.piece) <= 1 && crop.diamond.h < crop.richest.h,
    JSON.stringify(crop));
  const same = await evl(`(() => { const a = $("coinPile").querySelector(".pc"); pile(0); return a === $("coinPile").querySelector(".pc"); })()`);
  check("a poll that re-renders the same pile replays nothing (the same nodes stay)", same === true);
  const grew = await evl(`(() => { const a = $("coinPile").querySelector(".pc"); pile(700); return a !== $("coinPile").querySelector(".pc"); })()`);
  check("...and a changed pile drops in again", grew === true);

  const fall = await evl(`(async () => { state.walletTierIdx = 2; coinShower($("btnCollect")); await new Promise((r) => setTimeout(r, 250));
    const cs = [...document.querySelectorAll("#coinShowerLayer > div")]; return { n: cs.length, flip: cs.filter((c) => /rotateY/.test(c.style.transform)).length }; })()`);
  check("the collect shower's coins tumble edge-on as they fall", fall.n > 0 && fall.flip === fall.n, JSON.stringify(fall));
  const gems = await evl(`(async () => { await new Promise((r) => setTimeout(r, 1800)); state.walletTierIdx = 3; coinShower($("btnCollect"));
    await new Promise((r) => setTimeout(r, 250)); const cs = [...document.querySelectorAll("#coinShowerLayer > div")];
    return { n: cs.length, filters: cs.filter((c) => c.style.filter).length, levels: new Set(cs.map((c) => c.style.opacity)).size }; })()`);
  check("...and a diamond wallet's gems flash — by opacity, never a per-frame filter (a filter repaints)", gems.n > 0 && gems.filters === 0 && gems.levels > 3, JSON.stringify(gems));

  await open(false);
  await evl(`pile(3)`); await sleep(200);
  const still = await evl(`(() => { const s = $("coinPile"), g = document.querySelector("#coinPileGlints .pglint"); return [getComputedStyle(s.querySelector(".pc")).animationName, getComputedStyle(g).animationName, getComputedStyle(g).opacity]; })()`);
  check("with reduced motion: no drop and no glints", still[0] === "none" && still[1] === "none" && still[2] === "0", still.join("/"));
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

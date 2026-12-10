/* The collecting button is alive and says what it gives (static/interface.js setStartBtnMining / setStartBtnWaitingReg,
 * static/interface.css "COLLECTING").
 *
 * Operator 2026-12-09: "users compain that the only feedback is 'stop collecting', there should be an animated button
 * saying collection in progress, something nice", then "users arent really into negativity, you should follow NLP in all
 * design". The wallet's own button functions and stylesheet, rendered in headless Chromium at phone and desktop width:
 *
 *   - while collecting the button says "Collecting" and what it gives ("Your NADO is growing · tap to pause"), never
 *     "Stop", never red; it has an accessible name; the brand mark loads inside it;
 *   - it MOVES: the lease's fluid waves inside it (its own test: ..._holds_the_lease_as_a_fluid...), two ripples spread,
 *     the dots bounce — and with reduced motion asked for, nothing does;
 *   - it fits a 390 px phone without overflow;
 *   - waiting for a registration, the button is a quiet "Pause" (not red), and the line beside it names the next step.
 *
 * SHOTS=<dir> also saves collecting-phone.png / collecting-desktop.png / waiting-phone.png.
 * Run: node tests/test_the_collecting_button_is_alive_and_says_what_it_gives.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
function fn(name) {
  const a = js.search(new RegExp("\\nfunction " + name + "\\("));
  if (a < 0) throw new Error("no function " + name);
  let i = js.indexOf("{", js.indexOf(")", a)), d = 0;
  for (; i < js.length; i++) { if (js[i] === "{") d++; else if (js[i] === "}" && --d === 0) break; }
  return js.slice(a + 1, i + 1);
}
const HTML = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
const HEADER = HTML.slice(HTML.indexOf('<header class="app">'), HTML.indexOf("</svg>", HTML.indexOf('<header class="app">')) + 6) + "</header>";
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => { try { return existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b); } catch { return false; } });
if (!BROWSER) { console.log("SKIP  no Chromium on this host"); process.exit(0); }

const PAGE = `<!doctype html><html data-theme="violet"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
${HEADER}
<button id="btnMine" class="big primary">Start collecting</button><div id="mineState" class="small mt"></div>
<script>
const $ = (id) => document.getElementById(id), state = { lastMs: null, leaseFrac: null, leaseLine: "" };
const i18 = (k, d) => d, escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
${fn("brandMark")}
${fn("setStartBtnMining")}
${fn("collectingAria")}
${fn("btnMorph")}
${js.match(/\nconst _fluid = [^;]*;\n/)[0]}
${["fluidStart", "fluidMeasure", "fluidPoke", "fluidTick", "fluidDraw"].map(fn).join("\n")}
${fn("clearCollecting")}
${fn("setStartBtnWaitingReg")}
window.collecting = setStartBtnMining; window.waiting = setStartBtnWaitingReg;
</script></body></html>`;
const server = createServer((req, res) => {
  if (req.url === "/" || req.url.startsWith("/?")) { res.writeHead(200, { "content-type": "text/html" }); return res.end(PAGE); }
  const f = join(ROOT, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(join(ROOT, "static")) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : f.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL0 = `http://127.0.0.1:${server.address().port}/`;
const PORT = 9381, PROFILE = "/tmp/cdp-collecting-" + process.pid;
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
async function shot(name, w, h) {
  if (!process.env.SHOTS) return;
  const r = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 2 } });
  writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from(r.result.data, "base64"));
}
async function at(width, height, motion) {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion ? "no-preference" : "reduce" }] });
  await send("Page.navigate", { url: URL0 });
  for (let i = 0; i < 40; i++) { await sleep(150); if (await evl(`typeof window.collecting === "function" && document.readyState === "complete"`).catch(() => false)) break; }
}

try {
  let v = null;
  for (let i = 0; i < 30 && !v; i++) { await sleep(1000); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) {                                               // a host with a browser binary that serves no CDP (CI): a declared skip
    try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
    server.close(); rmSync(PROFILE, { recursive: true, force: true });
    console.log("SKIP  no browser served CDP on this host"); process.exit(0);
  }
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});

  await at(390, 300, true);
  await evl(`collecting()`);
  await sleep(600);
  const s = await evl(`(() => { const b = $("btnMine"), cs = getComputedStyle(b), img = b.querySelector("svg.col-logo"), band = img && img.querySelector("path");
    return { text: b.textContent, aria: b.getAttribute("aria-label"), cls: b.className, color: cs.backgroundColor, img: !!img && !b.querySelector("img"), fill: band && getComputedStyle(band).fill,
      head: getComputedStyle(document.querySelector("header.app svg.logo path")).fill,
      logoAnim: img && getComputedStyle(img).animationName, halo: getComputedStyle(b.querySelector(".col-orb"), "::before").animationName, logoW: img && img.getBoundingClientRect().width,
      fluid: !!b.querySelector("canvas.col-fluid"), ring: getComputedStyle(b.querySelector(".col-ring")).animationName,
      dot: getComputedStyle(b.querySelector(".col-dots i")).animationName, over: b.scrollWidth > b.clientWidth + 1 || document.documentElement.scrollWidth > 390,
      h: b.getBoundingClientRect().height }; })()`);
  check("collecting: the button names the state and what it gives, not the way out",
    /Collecting/.test(s.text) && /Your NADO is growing/.test(s.text) && !/stop/i.test(s.text), s.text);
  check("...with an accessible name, never the red danger style", s.aria === "Collecting — tap to pause" && !/danger/.test(s.cls) && /collecting/.test(s.cls), s.cls);
  check("...and the brand mark inside it is the page's inline vector, in the theme's own band colours",
    s.img === true && !!s.fill && s.fill === s.head && s.fill !== "rgb(0, 68, 56)", JSON.stringify({ img: s.img, fill: s.fill, head: s.head }));
  check("the mark itself is never scaled (a transform rasterizes the vector and pixelates it): a halo breathes beside it, at 40 px",
    s.logoAnim === "none" && s.halo === "colHalo" && Math.round(s.logoW) === 40, JSON.stringify({ a: s.logoAnim, halo: s.halo, w: s.logoW }));
  check("it moves: the fluid is in it, the ripples spread, the dots bounce", s.fluid && s.ring === "colRipple" && s.dot === "colDot", `${s.fluid}/${s.ring}/${s.dot}`);
  check("it fits a 390 px phone without overflow, at a comfortable height", !s.over && s.h >= 56 && s.h <= 90, JSON.stringify({ over: s.over, h: s.h }));
  await shot("collecting-phone", 390, 140);

  await at(390, 300, false);
  await evl(`collecting()`);
  const still = await evl(`[getComputedStyle(document.querySelector(".col-dots i")).animationName, getComputedStyle(document.querySelector(".col-ring")).animationName]`);
  check("with reduced motion asked for, nothing moves", still[0] === "none" && still[1] === "none", still.join("/"));

  await at(1000, 300, true);
  await evl(`collecting()`);
  await sleep(600);
  await shot("collecting-desktop", 1000, 140);

  await at(390, 300, true);
  await evl(`waiting()`);
  const w = await evl(`(() => { const b = $("btnMine"); return { text: b.textContent, cls: b.className, color: getComputedStyle(b).color, line: $("mineState").textContent }; })()`);
  check("waiting for a registration: a quiet Pause, not red", w.text === "Pause" && /quiet/.test(w.cls) && !/danger/.test(w.cls) && w.color !== "rgb(248, 81, 73)", JSON.stringify(w));
  check("...and the line beside it names the next step, not a failure", /One step left/.test(w.line) && !/^Not /.test(w.line), w.line);
  await shot("waiting-phone", 390, 120);
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

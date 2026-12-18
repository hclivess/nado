/* The guide shows a newcomer around (static/interface.js "THE GUIDE", static/interface.html #guide; #230 — the operator:
 * "too much for newcomers to discover the ecosystem … we need our own … clipboard assistant"). The wallet's own guide
 * code, markup and styles in headless Chromium, the wallet's tour targets in place:
 *   - a new wallet is greeted once per device (a speech bubble from a DRAWN character — never an emoji), not again;
 *   - "Show me around" walks five stops, each spotlighting what it names (balance, collect, buy & sell, invite, tabs),
 *     with Back / Next / Done and "n of 5";
 *   - "What can I do with NADO?" lists every app with a working link (the exchange, games, NFTs, Land, lend, messages,
 *     invite, the API for agents);
 *   - "Hide me" sticks across a reload; Settings → "Show the guide" brings it back; Escape closes the bubble;
 *   - it signs nothing and sends only a question to the relay's /guide; opening it never pins the drop's own
 *     "Need a hand?" hint over the bubble.
 * SHOTS=<dir> saves guide-<lang>.png at phone width.
 * Run: node tests/test_the_guide_shows_a_newcomer_around.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8"), html = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
const cut = (s, a, b) => { const i = s.indexOf(a); return i < 0 ? "" : s.slice(i, s.indexOf(b, i + a.length)); };
const block = cut(js, "const LS_GUIDE = ", "\nfunction _assetById(id) {");
const markup = cut(html, '<div id="guide" class="guide hidden"', "\n\n  <footer");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
check("the guide's code and markup were found", block.length > 2000 && markup.includes('id="guideBtn"'));
// it SIGNS nothing; its only requests are to the relay's /guide (#240: the probe and the question), never a transaction
const fetches = block.match(/fetch\([^;]*/g) || [];
check("it signs and sends nothing but a question to /guide", !/buildBlobTx|submitTransaction|submitAndReport|signBlob|dapp\.call/.test(block)
  && fetches.length === 2 && fetches.every((f) => f.includes('+ "/guide"')), fetches.join(" | "));
// 2026-12-15: a click on the drop opened the bubble AND the wallet's tap-tip pinned "Need a hand?" over "Hide me"
check("opening the guide never pins its own hint over the bubble",
  /id="guideBtn"[^>]*\bdata-notip\b/.test(markup) && js.includes('if (trigger.closest("[data-notip]")) { _hideTip(); return; }')
  && js.indexOf('trigger.closest("[data-notip]")') < js.indexOf("t.textContent = text;"));
// 2026-12-18 (the onboarding walk): on a phone the first-visit greeting opens exactly where the Wallet menu unfolds, and
// a newcomer's tap on "Send" landed on "What can I do with NADO?". Opening a tab menu must close the greeting.
const tgOpen = cut(js, 'if (btn) btn.onclick = () => {', "\n    };");
const tgHover = cut(js, 'g.addEventListener("mouseenter", () => {', "\n    });");
check("...and so does a menu opened by the pointer entering it (a tap enters first, then clicks)", /g\.classList\.add\("open"\);\s*try \{ guideClose\(\); \}/.test(tgHover), tgHover);
check("opening a tab menu closes the guide's greeting (it never covers Send)", /g\.classList\.toggle\("open", !was\);[\s\S]*if \(!was\) \{ try \{ guideClose\(\); \}/.test(tgOpen), tgOpen.slice(0, 200));
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(fails ? 1 : 0); }
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"><script src="/static/i18n.js"></script></head><body>
<div id="wallet" class="card"><div class="stat-grid mt"><div class="stat">Balance 12 NADO</div></div><button id="btnMine" class="big primary">Start collecting</button>
<div class="bs-wal mt"><a class="bs-btn buy" id="walBuy" href="#">Buy NADO</a></div></div>
<div id="inviteCard" class="card">Invite &amp; earn</div><nav id="tabbar" class="tabbar"><button class="tab">Wallet</button><button class="tab">Savings</button><button class="tab">Rollups</button><button class="tab">Explore</button><button class="tab">More</button></nav>
<div style="height:1400px"></div><button id="guideAgain">Show the guide</button>
${markup}
<script type="module">
import { icon } from "/static/icons.js";
const $ = (id) => document.getElementById(id); window.$ = $;
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
const i18 = (k, d, v) => (window.t ? window.t(k, d, v) : String(d).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : "")));
const state = { wallet: { address: "ndoX" }, activeTab: "wallet" };
window.tabs = []; const showTab = (t) => { tabs.push(t); state.activeTab = t; };
${block}
window.G = { guideInit, guideMenu, guideTour, guideApps };
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u.startsWith("/static/")) { const f = join(ROOT, u); if (existsSync(f)) { res.writeHead(200, { "content-type": u.endsWith(".css") ? "text/css" : "text/javascript" }); return res.end(readFileSync(f)); } }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(PAGE);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = 9445, PROFILE = "/tmp/cdp-guide-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const load = async () => { await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` }); for (let i = 0; i < 40; i++) { await sleep(150); if (await evl("window.ready === true").catch(() => false)) break; } };
const bubble = `(() => ({ open: !$("guideBubble").classList.contains("hidden"), t: $("guideTitle").textContent, b: $("guideBody").textContent,
  acts: [...$("guideActs").children].map((x) => x.textContent), spot: document.querySelector(".guide-spot")?.id || document.querySelector(".guide-spot")?.className || null,
  hidden: $("guide").classList.contains("hidden") }))()`;
try {
  let v; for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v || typeof WebSocket === "undefined") { console.log("SKIP  no browser served CDP, or no WebSocket in this node"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await load(); await evl(`localStorage.clear(); true`); await load();
  const g = await evl(`(async () => { G.guideInit(); await new Promise((r) => setTimeout(r, 1500)); return ${bubble}; })()`);
  check("a new wallet is greeted once: a speech bubble with the tour, the apps and Hide me",
    g.open && /Hi! I'm Nado/.test(g.t) && g.acts.join("|") === "Show me around|What can I do with NADO?|Hide me" && !g.hidden, JSON.stringify(g));
  const drawn = await evl(`!!$("guideBtn").querySelector("svg ellipse") && !/\\p{Extended_Pictographic}/u.test($("guide").textContent)`);
  check("...from a drawn character, never an emoji", drawn === true);
  // 2026-12-17, the operator: "he's covering the bottom menu" — at phone width the drop sat on More (Messages, Settings)
  const clear = await evl(`(() => { const a = $("guideBtn").getBoundingClientRect(), b = $("tabbar").getBoundingClientRect(),
    c = $("guideBubble").getBoundingClientRect(); return { btn: a.bottom, bubble: c.bottom, bar: b.top, fixed: getComputedStyle($("tabbar")).position }; })()`);
  check("at phone width the guide and its bubble stand above the bottom tab bar, never on it",
    clear.fixed === "fixed" && clear.btn <= clear.bar && clear.bubble <= clear.bar, JSON.stringify(clear));
  if (process.env.SHOTS) { const s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(process.env.SHOTS, "guide-en.png"), Buffer.from(s.result.data, "base64")); }
  await load();
  const again = await evl(`(async () => { G.guideInit(); await new Promise((r) => setTimeout(r, 1500)); return ${bubble}; })()`);
  check("...and not again on the next visit (the character stays, quietly)", !again.open && !again.hidden, JSON.stringify(again));
  const stops = [];
  await evl(`G.guideMenu(false); [...$("guideActs").children][0].click(); true`);
  for (let i = 0; i < 5; i++) { await sleep(250); stops.push(await evl(bubble)); if (i < 4) await evl(`[...$("guideActs").children].at(-1).click(); true`); }
  const ids = stops.map((s) => s.spot);
  check("the tour walks five stops, spotlighting balance, collect, buy & sell, invite and the tabs",
    stops.length === 5 && ids[0] === "stat-grid mt guide-spot" && ids[1] === "btnMine" && ids[2] === "walBuy" && ids[3] === "inviteCard" && ids[4] === "tabbar", JSON.stringify(ids));
  check("...with its step count, Back from the second stop, Done at the last",
    stops[0].acts.join("|") === "1 of 5|Next" && stops[1].acts.join("|") === "2 of 5|Back|Next" && stops[4].acts.join("|") === "5 of 5|Back|Done", JSON.stringify(stops.map((s) => s.acts)));
  const barStays = await evl(`getComputedStyle($("tabbar")).position`);
  check("...and on a phone the spotlit tab bar stays fixed at the bottom", barStays === "fixed", barStays);
  const done = await evl(`(async () => { [...$("guideActs").children].at(-1).click(); await new Promise((r) => setTimeout(r, 200)); return ${bubble}; })()`);
  check("Done closes the bubble and lifts the spotlight", !done.open && !done.spot, JSON.stringify(done));
  const apps = await evl(`(() => { G.guideApps(); return [...$("guideBody").querySelectorAll("a")].map((a) => a.getAttribute("href") + "|" + a.querySelector("b").textContent); })()`);
  const want = ["https://dex.nadochain.com/", "https://nadochain.com/apps", "https://nft.nadochain.com/", "https://land.nadochain.com/", "https://lend.nadochain.com/", "#messages", "#invite", "https://get.nadochain.com/static/api.html"];
  check("'What can I do with NADO?' lists every app with a working link", want.every((h) => apps.some((a) => a.startsWith(h + "|"))) && apps.length === 9, JSON.stringify(apps));
  const msg = await evl(`(() => { $("guideBody").querySelector('a[data-gd="#messages"]').click(); return { tabs, open: !$("guideBubble").classList.contains("hidden") }; })()`);
  check("...and the in-wallet ones open their place (Messages)", msg.tabs.includes("messages") && !msg.open, JSON.stringify(msg));
  const hid = await evl(`(async () => { G.guideMenu(false); [...$("guideActs").children][2].click(); await new Promise((r) => setTimeout(r, 100)); return $("guide").classList.contains("hidden"); })()`);
  await load();
  const stays = await evl(`(async () => { G.guideInit(); await new Promise((r) => setTimeout(r, 1500)); return $("guide").classList.contains("hidden"); })()`);
  check("'Hide me' hides it, and it stays hidden across a reload", hid === true && stays === true);
  const back = await evl(`(async () => { $("guideAgain").click(); await new Promise((r) => setTimeout(r, 100)); return ${bubble}; })()`);
  check("Settings → 'Show the guide' brings it back, open", !back.hidden && back.open, JSON.stringify(back));
  const esc = await evl(`(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); await new Promise((r) => setTimeout(r, 100)); return ${bubble}; })()`);
  check("Escape closes the bubble", !esc.open, JSON.stringify(esc));
  if (process.env.SHOTS) {
    await evl(`G.guideTour(1); true`); await sleep(900);
    let s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(process.env.SHOTS, "guide-tour.png"), Buffer.from(s.result.data, "base64"));
    await evl(`localStorage.setItem("nado_lang", "ar"); true`); await load(); await evl(`G.guideInit(); G.guideApps(); true`); await sleep(600);
    s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(process.env.SHOTS, "guide-ar.png"), Buffer.from(s.result.data, "base64"));
  }
} catch (e) { if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); } }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

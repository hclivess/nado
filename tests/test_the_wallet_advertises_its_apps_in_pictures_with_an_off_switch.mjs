/* The wallet advertises its apps in pictures, with an off switch (static/app-ads.js; static/interface.js renderAppAds;
 * static/interface.css "APP ADS"; the switch in Settings → Appearance).
 *
 * Operator 2026-12-10: "make graphical ads for individual apps and advertise them in the Wallet with an off switch in
 * settings". The wallet's own code, stylesheet and art in headless Chromium:
 *   - every app of the lobby but the two the wallet already carries (Invite & earn, the 2022 claims) has an ad: its own
 *     colours, its lobby icon, its name, a line in all 17 languages, Play (a game) or Open (a tool), "Free to play" where
 *     the faucet pays the stake; each is a plain link to its app on nadochain.com, opened in a new tab;
 *   - every ad, in the longest languages, at phone and desktop width: the words stay inside the picture and clear of the icon;
 *   - one ad at a time; it moves on by itself, by the arrows and by a swipe — and holds still off screen and under reduced motion;
 *   - ON by default; the switch in Settings turns it off and on, "Hide ads" turns it off and says where to turn it back on,
 *     and the choice is kept;
 *   - PERFORMANCE: nothing animates inside an SVG; the float is a transform; nothing is fetched from outside.
 * SHOTS=<dir> saves ad-<width>-<lang>-<slug>.png for a few.
 * Run: node tests/test_the_wallet_advertises_its_apps_in_pictures_with_an_off_switch.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
const html = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
const lobby = readFileSync(join(ROOT, "website", "apps.html"), "utf8");
const ads = await import(join(ROOT, "static", "app-ads.js"));
const tables = {};
for (const f of ["ads.json", "settings.json", "tab.json", "misc.json"]) {
  const j = JSON.parse(readFileSync(join(ROOT, "static", "i18n", f), "utf8"));
  for (const l in j) Object.assign((tables[l] = tables[l] || {}), j[l]);
}
const g = JSON.parse(readFileSync(join(ROOT, "static", "i18n_games", "gameslobby.json"), "utf8"));
for (const l in g) Object.assign(tables[l], g[l]);
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };

// the catalogue against the lobby
const lobbySlugs = [...lobby.matchAll(/slug:"([a-z0-9]+)"[^}]*?url:"([^"]+)"/g)].map((m) => [m[1], m[2]]);
const want = lobbySlugs.filter(([s]) => !["posts", "reimburse"].includes(s));
const got = ads.APP_ADS.map((a) => [a.slug, a.url]);
check("an ad for every app of the lobby but Invite & earn and the 2022 claims (already in the wallet), at the lobby's address",
  JSON.stringify(got.slice().sort()) === JSON.stringify(want.slice().sort()), JSON.stringify({ missing: want.filter((w) => !got.some((x) => x[0] === w[0])), extra: got.filter((x) => !want.some((w) => w[0] === x[0])) }));
const L = Object.keys(tables);
const noLine = ads.APP_ADS.flatMap((a) => L.filter((l) => !tables[l]["ads." + a.slug]).map((l) => a.slug + "/" + l));
const noName = ads.APP_ADS.filter((a) => a.nameKey).flatMap((a) => L.filter((l) => !tables[l][a.nameKey]).map((l) => a.slug + "/" + l));
check("every ad has its line in all 17 languages, and a translated name where the lobby translates it", L.length === 17 && !noLine.length && !noName.length, noLine.concat(noName).join(" "));
check("every ad has its lobby icon, its own colours and a pattern", ads.APP_ADS.every((a) => /^<svg[^>]*viewBox="0 0 48 48"/.test(ads.adIcon(a)) && a.pal.length === 3 && a.motif));
const free = (s) => new RegExp('slug:"' + s + '"[^}]*(?:faucet|free):true').test(lobby);
check("\"Free to play\" exactly where the lobby says the faucet pays the stake or the app takes none (Bet, #249)", ads.APP_ADS.every((a) => a.free === free(a.slug)), ads.APP_ADS.filter((a) => a.free !== free(a.slug)).map((a) => a.slug).join(" "));
check("nothing in an ad is fetched from outside (no URL in the art)", ads.APP_ADS.every((a) => !/https?:|href=|xlink/.test(ads.adScene(a, 1) + ads.adIcon(a))));

const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium on this host"); process.exit(fails ? 1 : 0); }
const block = js.slice(js.indexOf("\nconst LS_APP_ADS"), js.indexOf("\n// A PICTURE AT FULL SIZE"));
const between = (a, b) => { const i = html.indexOf(a); return html.slice(i, html.indexOf(b, i)); };
const PAGE = `<!doctype html><html data-theme="violet"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
${between('<div id="appAdCard"', "<!-- INVITE A FRIEND")}
<div style="height:1600px"></div><div id="below">below</div>
<input id="appAdsOn" type="checkbox" class="switch" checked /><span id="appAdsSub"></span>
<script type="module">
import { APP_ADS, adScene, adIcon } from "/static/app-ads.js";
const TABLES = ${JSON.stringify(tables)};
let LANG = "en";
const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { const el = $(id); if (el) el.classList.toggle("hidden", !on); };
const i18 = (k, d, v) => String((TABLES[LANG] && TABLES[LANG][k]) || d).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
const logs = [], log = (lvl, m) => logs.push(m);
const state = { wallet: { address: "x" }, activeTab: "wallet" };
${block.replace("AD_MS = 9000", "AD_MS = window.AD_MS || 9000")}
window.T = { renderAppAds, _ads, logs, state, APP_ADS, setLang: (l) => { LANG = l; document.documentElement.lang = l; document.documentElement.dir = l === "ar" ? "rtl" : "ltr"; window.dispatchEvent(new CustomEvent("nado-lang")); } };
window.ready = true;
</script></body></html>`;
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end(PAGE); }
  const f = join(ROOT, decodeURIComponent(u));
  if (!f.startsWith(join(ROOT, "static")) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": f.endsWith(".css") ? "text/css" : f.endsWith(".js") ? "text/javascript" : "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL0 = `http://127.0.0.1:${server.address().port}/`;
const PORT = 9407, PROFILE = "/tmp/cdp-ads-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"],
  { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map(), outside = [];
const send = (method, params, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId: s })); });
async function evl(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result.exceptionDetails) throw new Error("page threw: " + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result.result.value;
}
async function open(motion, width) {
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion ? "no-preference" : "reduce" }] });
  await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 2, mobile: width < 600 });
  await send("Page.navigate", { url: URL0 });
  for (let i = 0; i < 50; i++) { await sleep(150); if (await evl(`window.ready === true && document.readyState === "complete"`).catch(() => false)) break; }
}
try {
  let v = null;
  for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) { console.log("SKIP  no browser served CDP on this host"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === "Network.requestWillBeSent" && !m.params.request.url.startsWith(URL0) && !m.params.request.url.startsWith("data:")) outside.push(m.params.request.url); });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {}); await send("Network.enable", {});

  // EVERY AD FITS, in the longest languages, at phone and desktop width
  const bad = [];
  for (const width of [360, 900]) {
    await open(true, width);
    await evl(`T.renderAppAds()`);
    for (const lang of ["en", "de", "ru", "pl", "vi", "ar", "ja", "hi"]) {
      await evl(`T.setLang(${JSON.stringify(lang)})`);
      for (let k = 0; k < ads.APP_ADS.length; k++) {
        const r = await evl(`(() => { const order = T._ads.order, k = ${k}; const idx = order.indexOf(k); document.getElementById("btnAdNext"); 
          T._ads.i = idx - 1; document.getElementById("btnAdNext").click();
          const a = document.querySelector("#appAdStage .ad.on:last-child") || document.querySelector("#appAdStage .ad:last-child");
          const st = document.getElementById("appAdStage").getBoundingClientRect(), hero = a.querySelector(".ad-hero").getBoundingClientRect();
          const parts = [".ad-kick", ".ad-name", ".ad-tag", ".ad-cta"].map((s) => a.querySelector(s));
          const out = parts.filter((p) => { const b = p.getBoundingClientRect(); return b.top < st.top - 1 || b.bottom > st.bottom + 1 || b.left < st.left - 1 || b.right > hero.left + 2; }).map((p) => p.className);
          const nm = a.querySelector(".ad-name"), clipped = nm.scrollWidth > nm.clientWidth + 1;
          const fr = a.querySelector(".ad-free"), frb = fr && fr.getBoundingClientRect();
          if (fr && (frb.left < hero.left - 40 || frb.top < st.top || fr.scrollWidth > fr.clientWidth + 1)) out.push("free badge");
          if (!(${JSON.stringify(lang)} === "ar" ? /←$/ : /→$/).test(a.querySelector(".ad-cta").textContent)) out.push("arrow");
          if (${JSON.stringify(lang)} === "ar") {           // RTL: the words start at the right of their column; the counter still reads 1 / 26
            const cp = a.querySelector(".ad-copy").getBoundingClientRect(), nb = a.querySelector(".ad-name").getBoundingClientRect();
            const r = document.createRange(); r.selectNodeContents(a.querySelector(".ad-name")); const tb = r.getBoundingClientRect();
            if (cp.right - tb.right > 4) out.push("name not at the right");
            if (getComputedStyle(document.querySelector(".ad-nav")).direction !== "ltr") out.push("counter direction");
          }
          return { slug: T.APP_ADS[k].slug, out, clipped, tag: a.querySelector(".ad-tag").textContent, href: a.getAttribute("href"), tgt: a.target, rel: a.rel }; })()`);
        if (r.out.length || r.clipped || !r.tag) bad.push(`${width}/${lang}/${r.slug}: ${r.out.join(",")}${r.clipped ? " name clipped" : ""}${r.tag ? "" : " no line"}`);
        if (process.env.SHOTS && (process.env.SHOT_SLUGS || "crossweave,land,dex,trailpaws").split(",").includes(r.slug) && (process.env.SHOT_LANGS || "en,de,ar").split(",").includes(lang)) {
          await sleep(700);
          const b = await evl(`(() => { const r = document.getElementById("appAdCard").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
          const s = await send("Page.captureScreenshot", { format: "png", clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 1 } });
          writeFileSync(join(process.env.SHOTS, `ad-${width}-${lang}-${r.slug}.png`), Buffer.from(s.result.data, "base64"));
        }
      }
    }
  }
  check("every ad, in 8 of the longest languages at 360 and 900 px: the words inside the picture, clear of the icon, the name whole", !bad.length, bad.slice(0, 8).join(" | ") + (bad.length > 8 ? ` (+${bad.length - 8})` : ""));

  // ONE AT A TIME, MOVING ON
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.AD_MS = 400;" });
  await open(true, 390);
  await evl(`T.renderAppAds()`);
  await sleep(300);
  const a0 = await evl(`({ n: document.querySelectorAll("#appAdStage .ad.on").length, c: document.getElementById("appAdCount").textContent,
    href: document.querySelector("#appAdStage .ad.on").getAttribute("href"), tgt: document.querySelector("#appAdStage .ad.on").target, rel: document.querySelector("#appAdStage .ad.on").rel,
    shown: !document.getElementById("appAdCard").classList.contains("hidden") })`);
  check("on by default: one ad at a time, a link to its app in a new tab, counted (k / all; at 400 ms an ad a busy machine may read the second)",
    a0.shown && a0.n === 1 && new RegExp("^[0-9]+ / " + ads.APP_ADS.length + "$").test(a0.c) && /^https:\/\/[a-z0-9]+\.nadochain\.com$/.test(a0.href) && a0.tgt === "_blank" && a0.rel === "noopener", JSON.stringify(a0));
  await sleep(1000);
  const a1 = await evl(`document.getElementById("appAdCount").textContent`);
  check("it moves on by itself while in view", a1 !== a0.c, a0.c + " -> " + a1);
  await evl(`document.getElementById("below").scrollIntoView()`); await sleep(300);
  const p0 = await evl(`document.getElementById("appAdCount").textContent`); await sleep(1300);
  const p1 = await evl(`[document.getElementById("appAdCount").textContent, document.getElementById("appAdCard").classList.contains("paused")]`);
  check("...and holds still off screen (the float paused too)", p0 === p1[0] && p1[1] === true, p0 + " -> " + JSON.stringify(p1));
  await evl(`window.scrollTo(0, 0)`); await sleep(200);
  const n0 = await evl(`(() => { document.getElementById("btnAdNext").click(); return T._ads.i; })()`);
  const n1 = await evl(`(() => { document.getElementById("btnAdPrev").click(); return T._ads.i; })()`);
  check("the arrows move one ad on and back", n1 === (n0 - 1 + ads.APP_ADS.length) % ads.APP_ADS.length, n0 + " " + n1);
  const sw = await evl(`(async () => { const st = document.getElementById("appAdStage"), b = st.getBoundingClientRect(), i0 = T._ads.i;
    st.dispatchEvent(new PointerEvent("pointerdown", { clientX: b.left + 250, clientY: b.top + 50, bubbles: true }));
    st.dispatchEvent(new PointerEvent("pointerup", { clientX: b.left + 120, clientY: b.top + 50, bubbles: true }));
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true }); document.querySelector("#appAdStage .ad:last-child").dispatchEvent(ev);
    return { moved: T._ads.i === (i0 + 1) % T.APP_ADS.length, followed: !ev.defaultPrevented }; })()`);
  check("a swipe moves to the next ad and is not also a tap on the link", sw.moved && !sw.followed, JSON.stringify(sw));
  const perf = await evl(`(() => { const a = document.querySelector("#appAdStage .ad:last-child"), f = a.querySelector(".ad-float");
    return { svgAnims: [...a.querySelectorAll("svg *")].filter((e) => getComputedStyle(e).animationName !== "none").length,
      float: getComputedStyle(f).animationName, kf: [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch (e) { return []; } })
        .filter((r) => r.name === "adFloat").map((r) => [...r.cssRules].map((k) => k.style.cssText).join(" ")).join("") }; })()`);
  check("nothing animates inside an SVG; the icon floats by transform alone", perf.svgAnims === 0 && perf.float === "adFloat" && /transform/.test(perf.kf) && !/filter|top|left|margin/.test(perf.kf), JSON.stringify(perf));

  // THE OFF SWITCH
  const off = await evl(`(() => { const c = document.getElementById("appAdsOn"); c.checked = false; c.dispatchEvent(new Event("change"));
    return { hidden: document.getElementById("appAdCard").classList.contains("hidden"), kept: localStorage.getItem("nado_app_ads"), timer: T._ads.timer }; })()`);
  check("the switch in Settings turns the ads off, and the choice is kept (and nothing keeps turning)", off.hidden && off.kept === "off" && off.timer === null, JSON.stringify(off));
  await open(true, 390);
  await evl(`T.renderAppAds()`);
  const stay = await evl(`[document.getElementById("appAdCard").classList.contains("hidden"), document.getElementById("appAdsOn").checked]`);
  check("...it stays off after a reload, the switch showing it", stay[0] === true && stay[1] === false, JSON.stringify(stay));
  const on = await evl(`(() => { const c = document.getElementById("appAdsOn"); c.checked = true; c.dispatchEvent(new Event("change")); return !document.getElementById("appAdCard").classList.contains("hidden"); })()`);
  check("...and on again", on === true);
  const hide = await evl(`(() => { document.getElementById("btnAppAdsHide").click(); return { hidden: document.getElementById("appAdCard").classList.contains("hidden"), sw: document.getElementById("appAdsOn").checked, log: T.logs.slice(-1)[0] }; })()`);
  check("\"Hide ads\" turns them off and says where to turn them back on", hide.hidden && hide.sw === false && /Settings → Appearance/.test(hide.log), JSON.stringify(hide));
  const sub = await evl(`document.getElementById("appAdsSub").textContent`);
  check("the switch says what it is: pictures of NADO's own apps on the Wallet tab, nothing loaded or sent", /Wallet tab/.test(sub) && /Nothing is loaded/.test(sub), sub);
  const other = await evl(`(() => { localStorage.setItem("nado_app_ads", "on"); T.state.activeTab = "send"; T.renderAppAds(); return document.getElementById("appAdCard").classList.contains("hidden"); })()`);
  check("the ads belong to the Wallet tab only", other === true);

  await evl(`localStorage.removeItem("nado_app_ads")`);
  await open(false, 390);
  await evl(`T.renderAppAds()`); await sleep(1200);
  const still = await evl(`({ c: document.getElementById("appAdCount").textContent, float: getComputedStyle(document.querySelector("#appAdStage .ad-float")).animationName })`);
  check("with reduced motion: no float and no turning (the arrows still work)", still.c === "1 / " + ads.APP_ADS.length && still.float === "none", JSON.stringify(still));
  check("nothing was fetched from outside", outside.length === 0, outside.slice(0, 3).join(" "));
} catch (e) {
  if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); }
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

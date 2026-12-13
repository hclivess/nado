/* Every game's fairness card reads in three lines, the details folded (static/nadodapp.js polishPage "FAIRNESS IN THREE
 * LINES", FAIR_FACTS; each game page's card marked data-fair="…").
 *
 * Operator 2026-12-12: "nobody is interested in these walls of text: How it's provably fair". Each of the 14 game pages,
 * served from this tree in headless Chromium at phone width:
 *   - its fairness card shows exactly the facts the page names — three short lines, each with an icon;
 *   - the technical paragraph is still there, folded under "The details", closed until opened;
 *   - the card is short: no taller than a phone's few lines, against a wall of text before;
 *   - in another language the facts are that language (German), and a language switch does not duplicate them.
 * SHOTS=<dir> saves fair-<page>.png.
 * Run: node tests/test_game_fairness_reads_in_three_lines_with_the_details_folded.mjs
 */
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PAGES = { slots: 3, pets: 3, dice: 3, roulette: 3, blackjack: 3, mines: 3, poker: 3, farkle: 3, bet: 3, battleship: 3,
                connect4: 3, reversi: 3, tictactoe: 3, coinflip: 3 };
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium on this host"); process.exit(0); }
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };

// every page names only facts the SDK knows, and three of them
const sdk = readFileSync(join(ROOT, "static", "nadodapp.js"), "utf8");
const known = new Set([...sdk.slice(sdk.indexOf("const FAIR_FACTS = {"), sdk.indexOf("};", sdk.indexOf("const FAIR_FACTS = {"))).matchAll(/\n\s+(\w+): \[/g)].map((m) => m[1]));
const marks = Object.fromEntries(Object.keys(PAGES).map((p) => [p, (/data-fair="([^"]+)"/.exec(readFileSync(join(ROOT, "static", p + ".html"), "utf8")) || [])[1]]));
const bad = Object.entries(marks).filter(([, m]) => !m || m.split(",").length !== 3 || m.split(",").some((k) => !known.has(k)));
check("every game page marks its fairness card with three facts the SDK knows", !bad.length, JSON.stringify(bad));

const home = mkdtempSync(join(tmpdir(), "nado-fair-"));
const PROTO = execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)})
from ops import client_protocol; r = client_protocol.render_js(); sys.stdout.buffer.write(r if isinstance(r, bytes) else r.encode())`],
  { env: { ...process.env, HOME: home }, cwd: home }).toString();
rmSync(home, { recursive: true, force: true });
const MIME = { js: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", wasm: "application/wasm", html: "text/html" };
const server = createServer((req, res) => {
  const u = decodeURIComponent(req.url.split("?")[0]);
  if (u === "/protocol.js") { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(PROTO); }
  const page = /^\/(\w+)$/.exec(u);
  if (page && PAGES[page[1]]) { res.writeHead(200, { "content-type": "text/html" }); return res.end(readFileSync(join(ROOT, "static", page[1] + ".html"))); }
  const f = join(ROOT, u);
  if (u.startsWith("/static/") && existsSync(f)) { res.writeHead(200, { "content-type": MIME[u.split(".").pop()] || "application/octet-stream" }); return res.end(readFileSync(f)); }
  res.writeHead(404, { "content-type": "application/json" }); res.end("{}");     // the chain reads: nothing here, the page carries on
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const PORT = 9417, PROFILE = "/tmp/cdp-fair-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
const until = async (fn, ms = 15000) => { for (let w = 0; w < ms; w += 250) { const v = await fn().catch(() => null); if (v) return v; await sleep(250); } return null; };
try {
  let v; for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) { console.log("SKIP  no browser served CDP"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  const rows = [];
  for (const p of Object.keys(PAGES)) {
    await send("Page.navigate", { url: BASE + "/" + p });
    const r = await until(() => evl(`(() => { const c = document.querySelector("[data-fair]"); const ul = c && c.querySelector(".fair-facts"); if (!ul) return null;
      const d = c.querySelector(":scope > details.more"), li = [...ul.children];
      return { n: li.length, icons: li.filter((x) => x.querySelector(".ic svg path, .ic svg rect, .ic svg circle") && !x.querySelector(".ic").textContent.trim()).length, text: li.map((x) => x.textContent.trim()),
        folded: !!d && !d.open && d.querySelectorAll("p").length > 0 && (d.querySelector("p").textContent || "").length > 100,
        summary: d && d.querySelector("summary").textContent, h: Math.round(c.getBoundingClientRect().height),
        y: Math.round(c.getBoundingClientRect().top + scrollY) }; })()`), 20000);
    rows.push([p, r]);
    if (r && process.env.SHOTS) {
      await evl(`document.querySelector("[data-fair]").scrollIntoView({ block: "start" })`); await sleep(300);
      const b = await evl(`(() => { const r = document.querySelector("[data-fair]").getBoundingClientRect(); return { x: r.left, y: r.top + scrollY, w: r.width, h: r.height }; })()`);
      const s = await send("Page.captureScreenshot", { format: "png", clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 2 }, captureBeyondViewport: true });
      writeFileSync(join(process.env.SHOTS, `fair-${p}.png`), Buffer.from(s.result.data, "base64"));
    }
  }
  const missing = rows.filter(([, r]) => !r).map(([p]) => p);
  check("all 14 game pages render their fairness card's facts", !missing.length, missing.join(" "));
  const off = rows.filter(([, r]) => r && !(r.n === 3 && r.icons === 3 && r.text.every((x) => x.length > 8 && x.length < 60))).map(([p, r]) => p + ":" + JSON.stringify(r.text));
  check("...each as three short lines, each with a DRAWN icon (an svg, never an emoji — operator 2026-12-13)", !off.length, off.join(" | "));
  const notFolded = rows.filter(([, r]) => r && !(r.folded && r.summary === "The details")).map(([p]) => p);
  check("...and the technical paragraph folded under \"The details\", closed", !notFolded.length, notFolded.join(" "));
  const tall = rows.filter(([, r]) => r && r.h > 260).map(([p, r]) => p + ":" + r.h);
  check("...so the card is short on a phone (at most 260 px, against a wall of text)", !tall.length, tall.join(" "));
  console.log("      card heights: " + rows.filter(([, r]) => r).map(([p, r]) => p + " " + r.h).join(", "));
  // the details open on a tap, and the paragraph is the page's own
  const opened = await evl(`(() => { const d = document.querySelector("[data-fair] details.more"); d.open = true; return d.querySelector("p").getBoundingClientRect().height > 40; })()`);
  check("opening \"The details\" shows the full explanation", opened === true);
  // another language: German facts, and switching languages does not stack them
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("nado_lang", "de"); } catch (e) {}` });
  await send("Page.navigate", { url: BASE + "/slots" });
  const de = await until(() => evl(`(() => { const ul = document.querySelector("[data-fair] .fair-facts"); if (!ul || !/Block/.test(ul.textContent)) return null;
    return { text: [...ul.children].map((x) => x.textContent.trim()), summary: document.querySelector("[data-fair] details.more summary").textContent }; })()`), 20000);
  check("in German the facts are German", de && de.summary === "Die Details" && /noch nicht gibt/.test(de.text[0]), JSON.stringify(de));
  const again = await evl(`(async () => { window.dispatchEvent(new CustomEvent("nado-lang")); await new Promise((r) => setTimeout(r, 300));
    const c = document.querySelector("[data-fair]"); return { lists: c.querySelectorAll(".fair-facts").length, items: c.querySelectorAll(".fair-facts li").length, folds: c.querySelectorAll("details.more").length }; })()`);
  check("...and a language switch re-says them without stacking a second list or fold", again.lists === 1 && again.items === 3 && again.folds === 1, JSON.stringify(again));
} catch (e) {
  if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); }
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

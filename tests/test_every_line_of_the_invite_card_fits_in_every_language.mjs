/*
 * test_every_line_of_the_invite_card_fits_in_every_language.mjs — every design of the printed invite card (#214), drawn in EVERY one of the
 * wallet's 17 languages in a real browser, measured as it renders: each line of text inside the card, and no two lines
 * on top of each other.
 *
 * Why (operator 2026-12-04: "i hope the stickers are localized"): the card wrapped its lines at a character count and only
 * at spaces, so the Japanese instruction (no spaces) ran off the card as one line and the Russian headline was ~400 px on a
 * 320 px card — while every English check passed. The card's text is now fitted with the page's own measure (canvas
 * measureText); this draws it exactly as the card window does (the same inviteStickerSvg from static/interface.js, the
 * same measurer) and reads the rendered boxes back.
 *
 * Run:  node tests/test_every_line_of_the_invite_card_fits_in_every_language.mjs        (needs chromium; SKIPs without one)
 */
import { spawn } from "node:child_process";
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { sweepStaleProfiles } from "./_cdp_profiles.mjs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const src = readFileSync(join(ROOT, "static/interface.js"), "utf8");
const grab = (name) => { const a = src.indexOf(name); let i = src.indexOf("{", a), d = 0; for (; i < src.length; i++) { if (src[i] === "{") d++; else if (src[i] === "}" && --d === 0) break; } return src.slice(a, i + 1); };
const code = grab("function exEsc") + "\n" + src.slice(src.indexOf("const STICKER_W"), src.indexOf("async function printInviteSticker"));
// the card window's measurer, verbatim from printInviteSticker
const mline = src.split("\n").find((l) => l.includes("if (cx) measure = (s, size, bold) =>"));
if (!code.includes("function inviteStickerSvg") || !mline) { console.log("FAIL  could not find the card's code in static/interface.js"); process.exit(1); }
const T = JSON.parse(readFileSync(join(ROOT, "static/i18n/invite.json"), "utf8"));
const { qrMatrix } = await import(join(ROOT, "static/vendor/qrcode.js"));
const lt = readFileSync(join(ROOT, "static/logo.svg"), "utf8");
const logo = lt.slice(lt.indexOf(">", lt.indexOf("<svg")) + 1, lt.lastIndexOf("</svg>")).replace(/var\(--logo-\d, (#[0-9a-fA-F]{3,6})\)/g, "$1");
const link = "https://get.nadochain.com/wallet#i=" + "Qm3xT9_pLk2vB7nR4sY8wZ1cA6eD0fG5hJ-uK9iOqWe";
// the longest gift a card is likely to print, so the headline is at its widest
const cards = Object.keys(T).map((L) => ({ L, o: { qr: qrMatrix(link, "M"), logo, link, tagline: T[L]["invite.skTagline"],
  headline: T[L]["invite.skHeadline"].replace("{a}", "1250.5"), how: T[L]["invite.skHowOne"], idLabel: T[L]["invite.skId"].replace("{id}", "3f9a01c2") } }));
// run IN the page (Runtime.evaluate), no file: the snap chromium sees its own /tmp, not ours
const PAGE = `${code}
const cx = document.createElement("canvas").getContext("2d"); let measure = null;
${mline.trim()}
const CARDS = ${JSON.stringify(cards)};
window.RESULT = [];
for (const { L, o } of CARDS) for (const d of STICKER_DESIGNS) {
  const box = document.createElement("div"); box.innerHTML = inviteStickerSvg(Object.assign({}, o, { design: d.id, measure }));
  document.body.appendChild(box);
  const svg = box.querySelector("svg"), W = svg.viewBox.baseVal.width;
  const texts = [...svg.querySelectorAll("text")].filter((t) => !t.querySelector("textPath")).map((t) => { const b = t.getBBox(); return { s: t.textContent, x0: b.x, x1: b.x + b.width, y0: b.y, y1: b.y + b.height }; });
  const out = texts.filter((t) => t.x0 < 14 || t.x1 > W - 14).map((t) => t.s + " [" + Math.round(t.x0) + ".." + Math.round(t.x1) + "]");
  const over = [];
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j], ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    if (ox > 1 && oy > 2) over.push(a.s + " / " + b.s);
  }
  window.RESULT.push({ L, d: d.id, out, over, lines: texts.length });
  box.remove();
}
document.title = "done";
`;

// the browser: the first that serves CDP (as the Land tests find theirs), its own process group and profile
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9300 + ((process.pid + 977) % 600);
sweepStaleProfiles();
const PROFILE = mkdtempSync(join(tmpdir(), "cdp-cardlangs-"));
let chrome = null, ver = null; const tried = [];
for (const bin of [process.env.CHROME, "google-chrome", "google-chrome-stable", "chromium-browser", "chromium"].filter(Boolean)) {
  const c = spawn(bin, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
  let gone = false;
  c.on("error", () => { gone = true; }); c.on("exit", () => { gone = true; });
  for (let i = 0; i < 60 && !ver && !gone; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch (e) { await sleep(250); } }
  if (ver) { chrome = c; break; }
  tried.push(bin + (gone ? " (exited)" : " (no CDP in 15 s)"));
  try { c.kill("SIGKILL"); } catch (e) {}
  await sleep(300);
}
if (!chrome) { rmSync(PROFILE, { recursive: true, force: true }); console.log(`SKIP  no browser served CDP (tried ${tried.join(", ") || "none"})`); process.exit(0); }
let ws, id = 0, sid; const pend = new Map();
const send = (m, p, s = sid) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
let failed = 0;
const check = (name, ok, why = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : ": " + why)); if (!ok) failed++; };
try {
  ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const errs = [];
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errs.push(JSON.stringify(m.params.exceptionDetails).slice(0, 400)); });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Page.enable", {}); await send("Runtime.enable", {});
  await send("Page.navigate", { url: "data:text/html;charset=utf-8,<!doctype html><meta charset=utf-8><body></body>" }); await sleep(800);
  const run = await send("Runtime.evaluate", { expression: "(() => {" + PAGE + "})()" });
  if (run.result.exceptionDetails) errs.push(JSON.stringify(run.result.exceptionDetails).slice(0, 400));
  let res = null;
  for (let i = 0; i < 120 && !res; i++) { await sleep(500); const r = await send("Runtime.evaluate", { expression: `document.title === "done" ? window.RESULT : null`, returnByValue: true }); res = r.result.result.value; }
  check("the cards were drawn: 17 languages x every design", Array.isArray(res) && res.length === Object.keys(T).length * 5 && res.every((r) => r.lines >= 7), JSON.stringify(res && res.length) + " " + errs.join(" | "));
  const out = (res || []).filter((r) => r.out.length), over = (res || []).filter((r) => r.over.length);
  check("every line of every design, in every language, is inside the card", !out.length, JSON.stringify(out.slice(0, 6).map((r) => [r.L, r.d, r.out])));
  check("no two lines of a card are drawn over each other", !over.length, JSON.stringify(over.slice(0, 6).map((r) => [r.L, r.d, r.over])));
} catch (e) {
  check("the walk ran", false, String(e && e.stack || e));
} finally {
  try { chrome && process.kill(-chrome.pid, "SIGKILL"); } catch (e) {}
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);

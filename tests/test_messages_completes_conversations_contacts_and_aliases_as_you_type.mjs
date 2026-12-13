/* Messages completes conversations, contacts and aliases as you type (static/interface.js msgSuggest / msgSuggestLocal /
 * msgSuggestFill / msgSuggestInput; static/interface.html #msgTo + #msgToList).
 *
 * Operator 2026-12-09: "add autofill to Messages please the same as we did to explorer, with support of aliases and such".
 * The wallet's own functions in headless Chromium, the node's /suggest answered by a fixture:
 *   - your conversations (by alias or address) and saved contacts (by nickname or address) are offered at once;
 *   - then the chain's aliases (with their owner) and addresses (with holdings) from /suggest, after yours, no repeats;
 *   - "@" is ignored, and only prefixes match (a name that merely contains the text is not offered);
 *   - a stale /suggest answer is dropped when a later keystroke asked again;
 *   - names from the chain are built as DOM options, never HTML;
 *   - picking a conversation opens it and puts the cursor in the message box; picking a new alias starts one.
 * Run: node tests/test_messages_completes_conversations_contacts_and_aliases_as_you_type.mjs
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

const ALICE = "a1" + "c".repeat(44), BOB = "b0" + "d".repeat(44), CAROL = "ca" + "e".repeat(44), EVIL = "e0" + "f".repeat(44);
const PAGE = `<!doctype html><html data-theme="violet"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/interface.css"></head><body style="padding:16px">
${between('<input id="msgTo"', '</datalist>')}</datalist>
<input id="msgBody">
<script>
const $ = (id) => document.getElementById(id);
const state = { msgActivePeer: null };
const relayBase = () => "", rawToNado = (b) => String(Number(b) / 1e10), exShort = (a, n) => a.slice(0, n) + "…";
const msgHistLoad = () => ({ ["${ALICE}"]: { alias: "alice", messages: [] } });
const addrBookLoad = () => [{ addr: "${BOB}", label: "Bob from work" }];
window.rendered = 0; const renderMessages = () => { window.rendered++; };
window.slow = false; window.asked = [];
window.fetch = async (u) => { const q = new URL(u, location.href).searchParams.get("q"); window.asked.push(q);
  if (window.slow && q === "a") await new Promise((r) => setTimeout(r, 600));
  const aliases = [{ name: "alice", address: "${ALICE}" }, { name: "alfred", address: "${CAROL}" }, { name: "<b>x</b>", address: "${EVIL}" }, { name: "bobby", address: "${BOB}" }]
    .filter((a) => a.name.startsWith(q));
  const addresses = q.length >= 2 && /^[0-9a-f]+$/.test(q) ? [{ address: "${CAROL}", total: "25000000000" }].filter((a) => a.address.startsWith(q)) : [];
  return { json: async () => ({ aliases, addresses }) }; };
${js.match(/\nlet _msgSuggestSeq = .*\n/)[0]}
${["msgSuggestLocal", "msgSuggestFill", "msgSuggest", "msgSuggestInput"].map(fn).join("\n")}
$("msgTo").addEventListener("input", msgSuggestInput);
window.type = (v) => { $("msgTo").value = v; $("msgTo").dispatchEvent(new InputEvent("input", { inputType: "insertText", data: v.slice(-1) })); };
window.pick = (v) => { $("msgTo").value = v; $("msgTo").dispatchEvent(new InputEvent("input", { inputType: "insertReplacementText" })); };
window.opts = () => [...document.querySelectorAll("#msgToList option")].map((o) => [o.value, o.label]);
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
const PORT = 9393, PROFILE = "/tmp/cdp-msgsugg-" + process.pid;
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

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 500, deviceScaleFactor: 1, mobile: true });
  await open(true);
  await evl(`type("al")`);
  const now = await evl(`opts()`);
  check("your conversation is offered at once, before the chain answers", now.length === 1 && now[0][0] === "alice" && /^a1cccccc…/.test(now[0][1])   /* no 💬 (#233) */, JSON.stringify(now));
  await sleep(500);
  const al = await evl(`opts()`);
  check("then the chain's aliases with their owner, after yours and without repeats",
    al.map((o) => o[0]).join() === "alice,alfred" && /→ ca/.test(al[1][1]), JSON.stringify(al));
  await evl(`type("@bo")`); await sleep(500);
  const bo = await evl(`opts()`);
  check("a saved contact by its nickname's start or address, \"@\" ignored; the chain's alias for the same person too",
    bo[0][0] === BOB && /Bob from work/.test(bo[0][1]) && bo.some((o) => o[0] === "bobby"), JSON.stringify(bo));
  await evl(`type("work")`); await sleep(500);
  check("only prefixes match: \"work\" does not offer \"Bob from work\"", (await evl(`opts()`)).length === 0, JSON.stringify(await evl(`opts()`)));
  await evl(`type("ca")`); await sleep(500);
  const ca = await evl(`opts()`);
  check("an address prefix offers the account with its holdings", ca.some((o) => o[0] === CAROL && /2\.5 NADO/.test(o[1])), JSON.stringify(ca));
  await evl(`type("<")`); await sleep(400);
  await evl(`type("")`);
  await evl(`(() => { msgSuggestFill([["<b>x</b>", "${EVIL}", "<img src=x onerror=window.pwned=1>"]]); })()`);
  check("names from the chain are options built as DOM, never HTML", (await evl(`!document.querySelector("#msgToList b, #msgToList img") && !window.pwned && opts()[0][0] === "<b>x</b>"`)) === true);
  await evl(`window.slow = true; type("a"); setTimeout(() => type("alf"), 200)`); await sleep(1200);
  const stale = await evl(`opts().map((o) => o[0]).join()`);
  check("a stale answer is dropped when a later keystroke asked again", stale === "alfred", stale);
  await evl(`window.slow = false; type("al")`); await sleep(400);
  await evl(`pick("alice")`);
  const open1 = await evl(`({ peer: state.msgActivePeer, to: $("msgTo").value, focus: document.activeElement.id, r: window.rendered })`);
  check("picking a conversation opens it and puts the cursor in the message box",
    open1.peer === ALICE && open1.to === "alice" && open1.focus === "msgBody" && open1.r > 0, JSON.stringify(open1));
  await evl(`$("msgTo").focus(); type("alf")`); await sleep(400);
  await evl(`pick("alfred")`);
  const open2 = await evl(`({ peer: state.msgActivePeer, to: $("msgTo").value, focus: document.activeElement.id })`);
  check("picking a new alias starts a conversation with it", open2.peer === null && open2.to === "alfred" && open2.focus === "msgBody", JSON.stringify(open2));
  const wired = /\$\("msgTo"\)\.addEventListener\("input", msgSuggestInput\)/.test(js) && /<input id="msgTo" list="msgToList"/.test(html) && /<datalist id="msgToList">/.test(html);
  check("the wallet wires it: the To box carries the list and listens", wired);
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

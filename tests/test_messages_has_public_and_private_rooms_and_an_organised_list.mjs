/*
 * Messages has public and private rooms and an organised list (static/interface.js "ROOMS AND THE ORGANISED INBOX",
 * static/messaging.js "v4 — ROOMS", static/interface.html #messages). Operator 2026-12-11: "we have in wallet messaging
 * but we dont have public and private chat rooms, add them and a nice interface under messages with organising features".
 *
 * TWO REAL WALLET PAGES (this tree's static/, two browser contexts with their own storage) talk through ONE message pool
 * that this test holds (POST /message, GET /tags, GET /message — the node's blind pool, in memory); every other read goes
 * to the local node, and nothing is submitted (transactions are answered here). As the users would:
 *   - Alice creates a PUBLIC room and writes in it; Bob finds it under Browse rooms, joins, reads the history written
 *     before he joined, and answers; Alice sees his message, named, with an unread count;
 *   - Alice creates a PRIVATE room inviting Bob; Bob sees an invitation, joins, writes; Alice reads it and his "joined";
 *     the pool holds nothing a node could group or read: every private-room tag differs and no derivable key opens one;
 *   - organising: pin (first, under Pinned), mute (out of the badge), archive (only under Archived), mark unread, search,
 *     the Direct and Rooms filters;
 *   - Alice removes Bob: Bob's room says he was removed and he cannot read what Alice writes next;
 *   - a public room's link (/messages#room=<id>) joins it; on a phone the list and the conversation are one pane at a
 *     time, with a way back.
 * SHOTS=<dir> saves rooms-desktop.png, rooms-browse.png, rooms-phone-list.png, rooms-phone-thread.png (SHOT_LANG=de|ar|… to
 * look at them in another language — the scenarios match English labels, so only the pictures count in that mode).
 * Run: node tests/test_messages_has_public_and_private_rooms_and_an_organised_list.mjs [walletUrl]
 */
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, rmSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import * as nc from "../static/vendor/nado-crypto.js";
const M = await import("../static/messaging.js");

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 9413;
const URL0 = process.argv[2] || "http://127.0.0.1:9173/";
const PROFILE = "/tmp/cdp-rooms-" + process.pid;
const chrome = spawn("chromium-browser", ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT,
  "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (m, p, s) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });

function protocolJs() {
  const home = mkdtempSync(join(tmpdir(), "nado-roomsui-"));
  try {
    return execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)})
from ops import client_protocol; r = client_protocol.render_js(); sys.stdout.buffer.write(r if isinstance(r, bytes) else r.encode())`],
      { env: { ...process.env, HOME: home }, cwd: home }).toString();
  } finally { rmSync(home, { recursive: true, force: true }); }
}
const PROTO = protocolJs();
function wallet(seedHex) {
  const pub = nc.bytesToHex(nc.ml_dsa44.keygen(nc.hexToBytes(seedHex)).publicKey);
  const home = mkdtempSync(join(tmpdir(), "nado-roomsui-"));
  try {
    const address = execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)}); from ops.address_ops import make_address; print(make_address(${JSON.stringify(pub)}))`],
      { env: { ...process.env, HOME: home }, cwd: home }).toString().trim();
    return { address, publicKey: pub, privateKey: seedHex, kem: M.identity(seedHex).kemPubHybrid };
  } finally { rmSync(home, { recursive: true, force: true }); }
}
const A = wallet("a7".repeat(32)), B = wallet("b8".repeat(32));
const WALLETS = { [A.address]: A, [B.address]: B };

// THE POOL: the node's blind message pool, in memory
const pool = []; let seq = 0;
function answer(u, rq) {
  const url = new URL(u), p = url.pathname;
  if (p === "/message" && rq.method === "POST") {
    const raw = rq.postData || (rq.postDataEntries || []).map((e) => Buffer.from(e.bytes || "", "base64").toString()).join("");
    const env = JSON.parse(raw), mid = M.messageId(env);
    if (!pool.some((x) => x.id === mid)) pool.push({ seq: ++seq, id: mid, env });
    return { result: true, reason: "ok", id: mid };
  }
  if (p === "/tags") { const since = +url.searchParams.get("since") || 0; return { tags: pool.filter((x) => x.seq > since).map((x) => ({ seq: x.seq, tag: x.env.tag, id: x.id })), cursor: seq }; }
  if (p === "/message") { const x = pool.find((y) => y.id === url.searchParams.get("id")); return x ? { message: x.env } : { message: null }; }
  if (p === "/msg_key") { const w = WALLETS[url.searchParams.get("address")]; return w ? { kem_pub: w.kem } : { kem_pub: null }; }
  if (p === "/get_account") { const a = url.searchParams.get("address"), w = WALLETS[a]; return { address: a, balance: 10 ** 11, public_key: w ? w.publicKey : "", registered: 1, kem_pub: w ? w.kem : null }; }
  if (p === "/submit_transaction") return { result: true, message: "Success" };
  return null;
}
const MIME = { js: "application/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png", wasm: "application/wasm", html: "text/html" };
function local(u) {
  const p = new URL(u).pathname;
  if (p === "/protocol.js") return [PROTO, "application/javascript"];
  if (p === "/" || p === "/wallet" || p === "/messages") return [readFileSync(join(ROOT, "static", "interface.html")), "text/html"];
  if (p.startsWith("/static/")) { try { return [readFileSync(join(ROOT, decodeURIComponent(p.slice(1)))), MIME[p.split(".").pop()] || "application/octet-stream"]; } catch { return null; } }
  return null;
}

let fails = 0;
async function scenario(name, fn) { try { await fn(); console.log("PASS  " + name); } catch (e) { fails++; console.log("FAIL  " + name + ": " + (e.message || e)); } }
function assert(c, m) { if (!c) throw new Error(m); }
const tabs = {};
function page(sid) {
  const evl = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }, sid);
    if (r.result.exceptionDetails) throw new Error("page threw: " + JSON.stringify(r.result.exceptionDetails.exception).slice(0, 300));
    return r.result.result.value;
  };
  return {
    sid, evl,
    click: (sel) => evl(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) e.click(); return !!e; })()`),
    clickText: (scope, label) => evl(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope)})].find((x) => x.textContent.trim().includes(${JSON.stringify(label)})); if (b) b.click(); return !!b; })()`),
    set: (sel, v) => evl(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`),
    // open (or re-open) Messages: msgOpen polls the pool
    messages: () => evl(`(() => { const b = document.querySelector('[data-tabbtn="messages"]'); b.click(); return true; })()`),
    list: () => evl(`[...document.querySelectorAll("#msgConvList .msgconv")].map((b) => ({ key: b.dataset.key, name: b.querySelector("b").textContent, prev: b.querySelector(".msgconv-prev").textContent, badge: (b.querySelector(".msgconv-badge") || {}).textContent || "", active: b.classList.contains("msgconv-active") }))`),
    thread: () => evl(`[...document.querySelectorAll("#msgThread > *")].map((e) => e.className + ": " + e.textContent)`),
    open: (name) => evl(`(() => { const b = [...document.querySelectorAll("#msgConvList .msgconv")].find((x) => x.querySelector("b").textContent === ${JSON.stringify(name)}); if (b) b.click(); return !!b; })()`),
    sendText: async (t) => { await evl(`(() => { document.getElementById("msgBody").value = ${JSON.stringify(t)}; document.getElementById("msgSendBtn").click(); return true; })()`); },
  };
}
async function shot(p, name) {
  if (!process.env.SHOTS) return;
  await sleep(400);
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, p.sid);
  writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from(r.result.data, "base64"));
}
const until = async (fn, ms = 20000) => { for (let w = 0; w < ms; w += 300) { const v = await fn(); if (v) return v; await sleep(300); } return null; };

try {
  let v = null;
  for (let i = 0; i < 30 && !v; i++) { await sleep(1000); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) { console.log("SKIP  no browser served CDP on this host"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
    if (d.method === "Fetch.requestPaused") {
      const u = d.params.request.url, rq = d.params.request;
      let f = null, body = null;
      try { f = local(u); body = f ? null : answer(u, rq); } catch (e) { body = { result: false, reason: String(e) }; }
      if (!f && body == null) { await send("Fetch.continueRequest", { requestId: d.params.requestId }, d.sessionId); return; }
      const [bytes, type] = f || [JSON.stringify(body), "application/json"];
      await send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 200,
        responseHeaders: [{ name: "content-type", value: type }, { name: "access-control-allow-origin", value: "*" }, { name: "cache-control", value: "no-store" }],
        body: Buffer.from(bytes).toString("base64") }, d.sessionId);
    }
  };
  const origin = new URL(URL0).origin;
  for (const [name, w] of [["A", A], ["B", B]]) {
    const ctx = (await send("Target.createBrowserContext", {})).result.browserContextId;   // its own storage
    const t = await send("Target.createTarget", { url: "about:blank", browserContextId: ctx });
    const sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true })).result.sessionId;
    await send("Runtime.enable", {}, sid); await send("Page.enable", {}, sid);
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false }, sid);
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("nado_miner_wallet", ${JSON.stringify(JSON.stringify({ address: w.address, publicKey: w.publicKey, privateKey: w.privateKey }))});
      localStorage.setItem("nado_miner_relay", ${JSON.stringify(origin)}); ${process.env.SHOT_LANG ? `localStorage.setItem("nado_lang", ${JSON.stringify(process.env.SHOT_LANG)});` : ""} } catch (e) {}` }, sid);
    await send("Fetch.enable", { patterns: [origin + "/", origin + "/?*", origin + "/wallet*", origin + "/messages*", origin + "/static/*", origin + "/protocol.js*",
      "*/message", "*/message?*", "*/tags?*", "*/msg_key?*", "*/get_account?*", "*/submit_transaction*"].map((urlPattern) => ({ urlPattern })) }, sid);
    await send("Page.navigate", { url: URL0 }, sid);
    tabs[name] = page(sid);
  }
  await sleep(10000);
  const a = tabs.A, b = tabs.B;
  await a.messages(); await b.messages(); await sleep(1500);

  let lobbyId = "";
  await scenario("Alice creates a public room and writes in it; it is listed in the directory", async () => {
    assert(await a.click("#roomNewBtn"), "no New room button");
    await a.set("#roomName", "Lobby"); await a.set("#roomTopic", "say hi");
    assert(await a.click("#roomCreateOk"), "no Create");
    const opened = await until(async () => (await a.evl(`document.getElementById("msgHeadName").textContent`)) === "Lobby");
    assert(opened, "the new room did not open");
    await a.sendText("hello lobby");
    const t = await until(async () => (await a.thread()).some((x) => /hello lobby/.test(x)));
    assert(t, "own message not shown: " + JSON.stringify(await a.thread()));
    lobbyId = (await a.evl(`[...document.querySelectorAll("#msgConvList .msgconv")].map((x) => x.dataset.key).find((k) => k.startsWith("room:"))`)).slice(5);
    const dirTag = M.roomPublicTag(M.DIRECTORY_ROOM_ID), roomTag = M.roomPublicTag(lobbyId);
    assert(pool.some((x) => x.env.v === 4 && x.env.tag === dirTag) && pool.some((x) => x.env.v === 4 && x.env.tag === roomTag),
      "pool: " + pool.map((x) => x.env.v + ":" + x.env.tag.slice(0, 6)).join(" "));
  });

  await scenario("Bob finds it under Browse rooms, joins, reads what was written before he came, and answers", async () => {
    assert(await b.click("#roomBrowseBtn"), "no Browse rooms");
    const listed = await until(async () => (await b.evl(`[...document.querySelectorAll("#roomBrowseList .room-row b")].map((x) => x.textContent)`)).includes("Lobby"));
    assert(listed, "Lobby not listed: " + JSON.stringify(await b.evl(`document.getElementById("roomBrowseList").textContent`)));
    assert(await b.clickText("#roomBrowseList .room-row button", "Join"), "no Join");
    const hist = await until(async () => (await b.thread()).some((x) => /hello lobby/.test(x)));
    assert(hist, "Bob does not see the history: " + JSON.stringify(await b.thread()));
    await b.sendText("hi from Bob");
    await until(async () => (await b.thread()).some((x) => /hi from Bob/.test(x)));
  });

  await scenario("Alice sees Bob's answer, named, and the room shows it unread until she opens it", async () => {
    await a.evl(`document.getElementById("msgBack").click(); true`);
    await a.messages();
    const row = await until(async () => (await a.list()).find((r) => r.name === "Lobby" && /hi from Bob/.test(r.prev) && r.badge === "1"));
    assert(row, "list: " + JSON.stringify(await a.list()));
    await a.open("Lobby");
    const t = await a.thread();
    assert(t.some((x) => /msgwho/.test(x) || /hi from Bob/.test(x)) && (await a.evl(`!!document.querySelector("#msgThread .msgbubble.in .msgwho")`)), "no named bubble: " + JSON.stringify(t));
    assert((await a.list()).find((r) => r.name === "Lobby").badge === "", "still unread after opening");
  });

  let secretId = "";
  await scenario("Alice creates a private room inviting Bob; Bob sees an invitation, joins and writes; Alice reads it", async () => {
    await a.click("#roomNewBtn");
    await a.set("#roomName", "Secret");
    await a.evl(`(() => { const r = document.querySelector('input[name="roomKind"][value="private"]'); r.checked = true; r.dispatchEvent(new Event("change")); return true; })()`);
    assert(await a.evl(`!document.getElementById("roomInviteWrap").classList.contains("hidden")`), "the invite box did not appear for a private room");
    await a.set("#roomMembersIn", B.address);
    await a.click("#roomCreateOk");
    assert(await until(async () => (await a.evl(`document.getElementById("msgHeadName").textContent`)) === "Secret"), "the private room did not open");
    secretId = (await a.evl(`[...document.querySelectorAll("#msgConvList .msgconv")].find((x) => x.querySelector("b").textContent === "Secret").dataset.key`)).slice(5);
    await b.messages();
    const inv = await until(async () => (await b.list()).find((r) => r.name === "Secret"));
    assert(inv && /Invitation/.test(inv.prev), "Bob's list: " + JSON.stringify(await b.list()));
    await b.open("Secret");
    assert(await b.evl(`!document.getElementById("msgInvite").classList.contains("hidden") && document.getElementById("msgCompose").classList.contains("hidden")`), "no invitation banner (or a compose box before joining)");
    assert(await b.clickText("#msgInvite button", "Join"), "no Join on the invitation");
    await until(async () => b.evl(`!document.getElementById("msgCompose").classList.contains("hidden")`));
    await b.sendText("psst");
    await a.messages();
    const got = await until(async () => { await a.open("Secret"); const t = await a.thread(); return t.some((x) => /psst/.test(x)) && t.some((x) => /joined/.test(x)) ? t : null; });
    assert(got, "Alice's private room: " + JSON.stringify(await a.thread()));
  });

  await scenario("the pool holds nothing a node could group or read: private-room tags all differ, no id-derived key opens one", async () => {
    const pub = new Set([M.roomPublicTag(M.DIRECTORY_ROOM_ID), M.roomPublicTag(lobbyId)]);
    const priv = pool.filter((x) => x.env.v === 4 && !pub.has(x.env.tag));
    assert(priv.length >= 2, "private envelopes: " + priv.length);
    assert(new Set(priv.map((x) => x.env.tag)).size === priv.length, "two private-room envelopes share a tag");
    assert(priv.every((x) => M.roomOpen(secretId, M.roomPublicKey(secretId), true, x.env) === null && M.roomOpen(secretId, M.roomPublicKey(secretId), false, x.env) === null),
      "the room id alone opened a private-room message");
  });

  await scenario("organising: pin puts a conversation first under Pinned, mute takes it out of the badge, archive hides it from All", async () => {
    await a.open("Secret");
    await a.clickText("#msgHeadActs button", "Pin");
    let l = await a.list();
    assert(l[0].name === "Secret" && (await a.evl(`document.querySelector("#msgConvList .msg-sec").textContent`)) === "Pinned", "after pin: " + JSON.stringify(l));
    await b.open("Lobby"); await b.sendText("ping"); await a.messages();
    await until(async () => (await a.list()).find((r) => r.name === "Lobby" && r.badge === "1"));
    const before = await a.evl(`document.getElementById("msgBadge").textContent`);
    await a.open("Lobby"); await a.clickText("#msgHeadActs button", "Mute");
    await a.clickText("#msgHeadActs button", "Mark unread");
    l = await a.list();
    const lobby = l.find((r) => r.name === "Lobby");
    assert(lobby && lobby.badge === "" && (await a.evl(`document.getElementById("msgBadge").classList.contains("hidden")`)),
      "a muted, unread room still counts: " + JSON.stringify({ lobby, before, badge: await a.evl(`document.getElementById("msgBadge").textContent`) }));
    await a.open("Lobby"); await a.clickText("#msgHeadActs button", "Archive");
    assert(!(await a.list()).some((r) => r.name === "Lobby"), "archived room still under All");
    await a.click('#msgFilters [data-f="arch"]');
    assert((await a.list()).map((r) => r.name).join() === "Lobby", "Archived: " + JSON.stringify(await a.list()));
    await a.open("Lobby"); await a.clickText("#msgHeadActs button", "Unarchive"); await a.clickText("#msgHeadActs button", "Unmute");
    await a.click('#msgFilters [data-f="all"]');
  });

  await a.open("Lobby"); await a.evl(`document.getElementById("messages").scrollIntoView(); true`); await shot(a, "rooms-desktop");
  await b.click("#roomBrowseBtn"); await sleep(1500); await b.evl(`document.getElementById("messages").scrollIntoView(); true`); await shot(b, "rooms-browse"); await b.click("#roomBrowseClose");
  await scenario("search and the Direct / Rooms filters narrow the list", async () => {
    await a.set("#msgSearch", "sec");
    assert((await a.list()).map((r) => r.name).join() === "Secret", "search 'sec': " + JSON.stringify(await a.list()));
    await a.set("#msgSearch", "");
    await b.click('#msgFilters [data-f="dm"]');
    const dms = await b.list();
    assert(dms.length >= 1 && dms.every((r) => r.key.startsWith("dm:")), "Direct: " + JSON.stringify(dms));
    await b.click('#msgFilters [data-f="room"]');
    const rooms = await b.list();
    assert(rooms.length === 2 && rooms.every((r) => r.key.startsWith("room:")), "Rooms: " + JSON.stringify(rooms));
    await b.click('#msgFilters [data-f="all"]');
  });

  await scenario("Alice removes Bob: his room says he was removed, and he cannot read what she writes next", async () => {
    await a.open("Secret");
    await a.clickText("#msgHeadActs button", "People");
    assert(await until(async () => (await a.evl(`document.querySelectorAll("#roomPeopleList .room-row").length`)) === 2), "people: " + (await a.evl(`document.getElementById("roomPeopleList").textContent`)));
    assert(await a.clickText("#roomPeopleList button", "Remove"), "no Remove");
    assert(await until(async () => a.evl(`(() => { const b = document.querySelector(".modal-backdrop:not(.hidden) .modal-ok"); if (b) b.click(); return !!b; })()`)), "no confirm");
    await until(async () => (await a.evl(`document.querySelectorAll("#roomPeopleList .room-row").length`)) === 1);
    await a.click("#roomPeopleClose");
    await a.sendText("after removal");
    await b.messages();
    const r = await until(async () => { const l = await b.list(); const s = l.find((x) => x.name === "Secret"); return s && /removed/.test(s.prev) ? s : null; });
    assert(r, "Bob's list: " + JSON.stringify(await b.list()));
    await b.open("Secret");
    const t = await b.thread();
    assert(!t.some((x) => /after removal/.test(x)) && (await b.evl(`document.getElementById("msgCompose").classList.contains("hidden")`)), "Bob still reads / writes: " + JSON.stringify(t));
  });

  await scenario("a public room's link joins it: Bob leaves Lobby, opens /messages#room=<id>, and is back in it with its history", async () => {
    await b.open("Lobby"); await b.clickText("#msgHeadActs button", "Leave room");
    await until(async () => b.evl(`(() => { const x = document.querySelector(".modal-backdrop:not(.hidden) .modal-ok"); if (x) x.click(); return !!x; })()`));
    assert(await until(async () => !(await b.list()).some((r) => r.name === "Lobby")), "Lobby still listed after leaving");
    await send("Page.navigate", { url: URL0 + "messages#room=" + lobbyId }, b.sid);
    const back = await until(async () => { try { return (await b.evl(`document.getElementById("msgHeadName").textContent`)) === "Lobby" && (await b.thread()).some((x) => /hello lobby/.test(x)); } catch { return false; } }, 30000);
    assert(back, "after the link: " + JSON.stringify(await b.thread().catch(() => [])));
  });

  await scenario("on a phone: the list or the conversation, one at a time, with a way back", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, a.sid);
    await a.evl(`document.getElementById("msgBack").click(); true`);
    const s1 = await a.evl(`({ side: getComputedStyle(document.querySelector(".msg-side")).display, main: getComputedStyle(document.querySelector(".msg-main")).display })`);
    await a.open("Secret");
    const s2 = await a.evl(`({ side: getComputedStyle(document.querySelector(".msg-side")).display, main: getComputedStyle(document.querySelector(".msg-main")).display, back: getComputedStyle(document.getElementById("msgBack")).display, over: document.documentElement.scrollWidth > 390 })`);
    await shot(a, "rooms-phone-thread"); await a.evl(`document.getElementById("msgBack").click(); true`); await shot(a, "rooms-phone-list");
    assert(s1.side !== "none" && s1.main === "none" && s2.side === "none" && s2.main !== "none" && s2.back !== "none" && !s2.over, JSON.stringify({ s1, s2 }));
  });
} catch (e) {
  if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); }
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  await sleep(300); rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

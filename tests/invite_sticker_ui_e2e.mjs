/*
 * invite_sticker_ui_e2e.mjs — drives the REAL wallet page over CDP through the sticker workflow of issue #214
 * (protocol.py "THE REFERRAL TREE"), as a referrer would walk it (CLAUDE.md rule 6):
 *   find the invite card on the Wallet tab -> read the halving deal and the tree -> tick "Reusable sticker" (the days
 *   picker gives way to a people count) -> create one: the confirm dialog states gift / people / total -> the short
 *   sticker link and "Print sticker" appear -> print it: a page with the QR, the gift and the sticker's id opens ->
 *   the list shows the sticker's id and count with refill / withdraw, and each referral the sticker that brought it.
 *
 * The chain reads (/referrals, /invites, /get_account) and /submit_transaction are INTERCEPTED with fixtures, so the
 * walk needs no funds and moves none — the lock it builds is answered "accepted" by the fixture and goes nowhere.
 *
 * Run:  node tests/invite_sticker_ui_e2e.mjs [walletUrl]      (needs chromium + a node serving /static)
 */
import { spawn } from "node:child_process";

const PORT = 9373;
const URL0 = process.argv[2] || "http://127.0.0.1:9173/";
// ITS OWN PROCESS GROUP and a fresh profile: chromium-browser is a snap wrapper, so killing the child alone left the
// browser running — and the next run attached to IT on the same port, with the previous run's stored seeds.
import { rmSync } from "node:fs";
const PROFILE = "/tmp/cdp-sticker-ui-" + process.pid;
const chrome = spawn("chromium-browser", ["--headless", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, pend = new Map(), sid;
const send = (m, p, s = sid) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const pageErrors = [];

// throwaway keys, as in tests/assets_ui_e2e.mjs: the page boots with them and signs only what the fixture swallows
// A CONSISTENT throwaway wallet: the public key is the one the seed really generates, and the address the one that key
// derives (format 2). The page re-derives both — first the address from the stored key, then the key from the seed —
// and every read it makes is for the result; fixtures answering for any other address are rightly ignored as another
// account's (the walk failed exactly that way with assets_ui_e2e's unmatched key / address pair).
import * as nc from "../static/vendor/nado-crypto.js";
const SEED_HEX = "bb".repeat(32);
const PUB_HEX = nc.bytesToHex(nc.ml_dsa44.keygen(nc.hexToBytes(SEED_HEX)).publicKey);
const WALLET = { address: "8f141afa02edb22f05d53d7df75c5e544c657a0faf905ff2f4", publicKey: PUB_HEX, privateKey: SEED_HEX };
const FRIEND = "f2f66e55a17085e580c7cf1cadc5ea49c0d157a827d466ad35";
const TIP = 600000;
const LIST = {};
let SID8 = "";
const submitted = [];
const REFS = () => ({ address: WALLET.address, referrer: null, self_present: true, active_from: 1, tip: TIP, epoch: TIP / 60,
  referred: [{ address: FRIEND, since_height: TIP - 100, until_epoch: TIP / 60 + 7000, in_window: true, present: true, invite: SID8 || null }],
  share: [1024, 10240], window_epochs: 7200, tree: { active: true, from_height: 487500, depth: 11, first: 1024, scale: 10240 },
  downline: [1, 3, 5], claimed_gift: false });

function answer(u) {
  if (/\/referrals\?/.test(u)) return REFS();
  if (/\/invites\?/.test(u)) return { invites: LIST, tip: TIP };
  if (/\/get_account\?/.test(u)) return { address: WALLET.address, balance: 50_000_000_000_000, public_key: WALLET.publicKey, registered: 1 };
  if (/\/submit_transaction/.test(u)) return { result: true, message: "accepted (fixture)" };
  return null;
}

async function evl(expr, s = sid) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }, s);
  if (r.result.exceptionDetails) throw new Error("page threw: " + JSON.stringify(r.result.exceptionDetails.exception).slice(0, 300));
  return r.result.result.value;
}
const text = (sel) => evl(`((document.querySelector(${JSON.stringify(sel)})||{}).textContent||"").trim()`);
const visible = (sel) => evl(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.closest(".hidden") && e.getClientRects().length > 0; })()`);
// a REAL click (mouse events at the element's centre): window.open from a scripted .click() is a blocked popup
async function realClick(sel) {
  const r = await evl(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({block: "center"}); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("missing " + sel);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: "left", clickCount: 1 });
}
const until = async (fn, ms = 12000) => { for (let w = 0; w < ms; w += 250) { const v = await fn(); if (v) return v; await sleep(250); } return null; };

let fails = 0;
async function scenario(name, fn) {
  try { await fn(); console.log("PASS  " + name); }
  catch (e) { fails++; console.log("FAIL  " + name + ": " + (e.message || e)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

try {
  let v = null;
  for (let i = 0; i < 30 && !v; i++) { await sleep(1500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) throw new Error("chromium debugger never came up on :" + PORT);
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown" && d.sessionId === sid) {
      const ex = d.params.exceptionDetails;
      pageErrors.push(String((ex.exception && ex.exception.description) || ex.text).slice(0, 200));
    }
    if (d.method === "Fetch.requestPaused") {
      const u = d.params.request.url;
      if (/\/submit_transaction/.test(u)) { try { submitted.push(JSON.parse(d.params.request.postData || "null")); } catch { submitted.push(null); } }
      const body = answer(u);
      if (body == null) { await send("Fetch.continueRequest", { requestId: d.params.requestId }, d.sessionId); return; }
      await send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 200,
        responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "access-control-allow-origin", value: "*" }],
        body: Buffer.from(JSON.stringify(body)).toString("base64") }, d.sessionId);
    }
  };
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  const a = await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined);
  sid = a.result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__errs = []; addEventListener("unhandledrejection", (e) => window.__errs.push(String(e.reason && (e.reason.stack || e.reason)).slice(0, 300)));
             addEventListener("error", (e) => window.__errs.push(String(e.message).slice(0, 300)));
             try { localStorage.setItem("nado_miner_wallet", ${JSON.stringify(JSON.stringify(WALLET))});
             localStorage.setItem("nado_miner_relay", ${JSON.stringify(new URL(URL0).origin)}); } catch (e) {}`,
  });
  await send("Fetch.enable", { patterns: ["referrals", "invites", "get_account", "submit_transaction"].map((p) => ({ urlPattern: `*/${p}*` })) });
  await send("Page.navigate", { url: URL0 });
  await sleep(9000);

  await scenario("the invite card is on the Wallet tab, with the halving deal and the tree", async () => {
    await evl(`(document.querySelector('[data-tabbtn="wallet"]') || {click(){}}).click()`);
    assert(await until(() => visible("#inviteCard")), "the invite card never showed");
    const deal = await text("#inviteDeal");
    assert(/10 %.*5 %.*11 levels/.test(deal), "the deal does not describe the tree: " + deal);
    assert(/1 · 3 · 5/.test(await text("#inviteTree")), "the tree line is missing: " + (await text("#inviteTree")));
  });

  await scenario("ticking 'Reusable sticker' swaps the days picker for a people count", async () => {
    assert(await visible("#inviteSticker"), "no sticker option (tree.active should offer it)");
    await realClick("#inviteSticker");
    assert(await until(() => visible("#inviteClaims")), "no people count after ticking");
    assert(!(await visible("#inviteMore")), "the expiry picker still shows for a sticker that never expires");
  });

  await scenario("creating a sticker confirms gift, people and total, and sends one invite_lock {key, gift, claims}", async () => {
    await evl(`document.getElementById("inviteAmount").value = "2"; document.getElementById("inviteClaims").value = "5"`);
    await realClick("#btnInviteCreate");
    const dlg = await until(() => evl(`(() => { const m = document.querySelector(".modal-rows"); return m && m.offsetParent ? m.textContent : ""; })()`));
    // (textContent runs the cells together: "…person2 NADOPeople5Set aside now10 NADO…")
    assert(dlg && /each person\s*2 NADO/.test(dlg) && /People\s*5\D/.test(dlg) && /Set aside now\s*10 NADO/.test(dlg), "the dialog does not state gift / people / total: " + dlg);
    await evl(`(() => { const b = [...document.querySelectorAll(".modal button")].find((x) => x.offsetParent && /confirm|ok|yes|continue|send/i.test(x.className + x.id + x.textContent)); b.click(); })()`);
    const tx = await until(() => submitted.find((x) => x && x.recipient === "invite_lock"));
    assert(tx, "no invite_lock was sent");
    assert(tx.data && tx.data.gift === 20000000000 && tx.data.claims === 5 && !("expiry" in tx.data), "lock data: " + JSON.stringify(tx.data).slice(0, 120));
  });

  await scenario("the short sticker link and 'Print sticker' appear", async () => {
    const link = await until(async () => { const l = await text("#inviteLinkText"); return /#i=[A-Za-z0-9_-]{43}$/.test(l) ? l : ""; });
    assert(link, "no short link: " + (await text("#inviteLinkText")));
    assert(await visible("#btnInviteSticker"), "no Print sticker button");
  });

  await scenario("printing opens a page with the QR, the gift and the sticker's id", async () => {
    const seeds = await evl(`JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("nado_invite_seeds:")).map((k) => [k, JSON.parse(localStorage.getItem(k))])))`);
    const ids = Object.values(JSON.parse(seeds)).flatMap((m) => Object.keys(m));
    assert(ids.length === 1, "expected one stored seed, got " + ids.length);
    SID8 = ids[0].slice(0, 8);
    LIST[ids[0]] = { sender: WALLET.address, gift: 20000000000, amount: 20000000000, expiry: 0, status: "open", remaining: 3, claimed: 2, reusable: true, short_id: SID8 };
    const before = new Set(((await send("Target.getTargets", {}, undefined)).result.targetInfos || []).map((x) => x.targetId));
    await realClick("#btnInviteSticker");
    const pop = await until(async () => ((await send("Target.getTargets", {}, undefined)).result.targetInfos || []).find((x) => x.type === "page" && !before.has(x.targetId)));
    assert(pop, "no sticker page opened");
    const s2 = (await send("Target.attachToTarget", { targetId: pop.targetId, flatten: true }, undefined)).result.sessionId;
    const html = await until(() => evl(`document.body ? document.body.innerHTML : ""`, s2));
    assert(/<svg/.test(html) && html.includes("Invite " + SID8) && html.includes("Scan for 2 NADO"), "sticker page: " + String(html).slice(0, 200));
    // WHAT THE OPERATOR SAW (2026-11-30, "the referral printable looks like shit"): no logo, the line under the QR and the
    // link running off the card, white seams through the QR. Measured on the rendered card, not its text:
    const geo = await evl(`(() => { const svg = document.querySelector("svg"), card = svg.querySelector("rect").getBBox();
      const texts = [...svg.querySelectorAll("text")].filter((t) => !t.querySelector("textPath")).map((t) => { const b = t.getBBox(); return [b.x, b.x + b.width, t.textContent]; });
      const logo = svg.querySelector("g[transform] path"), qr = svg.querySelector('path[shape-rendering="crispEdges"]');
      return { left: card.x, right: card.x + card.width, texts, logo: !!logo, qr: !!qr && qr.getAttribute("d").length > 500 }; })()`, s2);
    const out = geo.texts.filter(([a, b]) => a < geo.left + 6 || b > geo.right - 6);
    assert(out.length === 0, "text outside the card: " + JSON.stringify(out.map((x) => x[2])));
    assert(geo.logo, "the NADO logo is not drawn on the card");
    assert(geo.qr, "the QR is not one crisp-edged path (anti-aliased squares show seams)");
    assert(/#i=[A-Za-z0-9_-]{43}/.test(html), "no short link");
    assert(/#i=[A-Za-z0-9_-]{43}/.test(html) && /Print/.test(html) && /Download SVG/.test(html), "link / Print / Download missing");
    // close it, as the user would: a wallet left behind a foreground tab is hidden, and rightly skips its refreshes
    await send("Target.closeTarget", { targetId: pop.targetId }, undefined);
    await send("Target.activateTarget", { targetId: t.result.targetId }, undefined);
  });

  await scenario("the list shows the sticker's id and count, refill / withdraw, and the sticker each referral came by", async () => {
    await send("Page.reload", {});
    await sleep(9000);
    await evl(`(document.querySelector('[data-tabbtn="wallet"]') || {click(){}}).click()`);
    await evl(`(() => { const d = document.getElementById("inviteListWrap"); if (d) d.open = true; })()`);
    const list = await until(async () => { const l = await text("#inviteList"); return l.includes("sticker " + SID8) ? l : ""; });
    assert(list && list.includes("gifts left: 3 / 5"), "no sticker row: " + (await text("#inviteList")).slice(0, 300));
    assert(list.includes("Refill") && list.includes("Withdraw") && list.includes("Print sticker"), "actions missing: " + list.slice(0, 300));
    assert(list.includes("via sticker " + SID8), "the referral does not name its sticker: " + list.slice(0, 300));
  });

  await scenario("no page errors along the way", async () => { assert(pageErrors.length === 0, pageErrors.join(" | ")); });
} catch (e) {
  fails++; console.log("FAIL  setup: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGTERM"); } catch {}
  await sleep(1500);
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

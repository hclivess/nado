/*
 * invite_card_print_ui_e2e.mjs — drives the REAL wallet page over CDP through printing an ORDINARY invite link (#214)
 * on the chain as it is BEFORE the referral tree's gate (tree.active false): the operator asked for printable referrals and
 * the printed card was offered for reusable stickers alone, which the chain refuses until REFERRAL_TREE_HEIGHT — so nobody
 * could print anything. Walked as a referrer: create an ordinary invite link -> "Print card" -> a page with the QR, the
 * gift, the short link and the id, saying it is for one person -> and the list offers "Print card" beside "Copy link".
 * Chain reads and /submit_transaction are INTERCEPTED with fixtures: nothing is sent.
 *
 * Run:  node tests/invite_sticker_ui_e2e.mjs [walletUrl]      (needs chromium + a node serving /static)
 */
import { spawn } from "node:child_process";

const PORT = 9375;
const URL0 = process.argv[2] || "http://127.0.0.1:9173/";
// ITS OWN PROCESS GROUP and a fresh profile: chromium-browser is a snap wrapper, so killing the child alone left the
// browser running — and the next run attached to IT on the same port, with the previous run's stored seeds.
import { rmSync } from "node:fs";
const PROFILE = "/tmp/cdp-card-ui-" + process.pid;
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
  share: [1, 10], window_epochs: 7200, tree: { active: false, from_height: 487500, depth: 11, first: 1024, scale: 10240 },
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

  await scenario("before the gate the card offers no sticker, and an ordinary link is made", async () => {
    await evl(`(document.querySelector('[data-tabbtn="wallet"]') || {click(){}}).click()`);
    assert(await until(() => visible("#inviteCard")), "the invite card never showed");
    assert(!(await visible("#inviteSticker")), "a sticker was offered before the chain takes it");
    await evl(`document.getElementById("inviteAmount").value = "2"`);
    await realClick("#btnInviteCreate");
    await until(() => evl(`(() => { const m = document.querySelector(".modal-rows"); return m && m.offsetParent ? m.textContent : ""; })()`));
    await evl(`(() => { const b = [...document.querySelectorAll(".modal button")].find((x) => x.offsetParent && /confirm|ok|yes|continue|send/i.test(x.className + x.id + x.textContent)); b.click(); })()`);
    const tx = await until(() => submitted.find((x) => x && x.recipient === "invite_lock"));
    assert(tx && "expiry" in tx.data && !("claims" in tx.data), "lock: " + JSON.stringify(tx && tx.data).slice(0, 100));
  });

  await scenario("'Print card' is offered at once, and prints the QR, the gift, the id — for one person", async () => {
    assert(await until(() => visible("#btnInviteSticker")), "no print button after creating the link");
    assert(/Print card/.test(await text("#btnInviteSticker")), "button: " + (await text("#btnInviteSticker")));
    const seeds = await evl(`JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("nado_invite_seeds:")).map((k) => [k, JSON.parse(localStorage.getItem(k))])))`);
    const id = Object.values(JSON.parse(seeds)).flatMap((m) => Object.keys(m))[0];
    LIST[id] = { sender: WALLET.address, amount: 20000000000, expiry: TIP + 9000, status: "open", claimant: "", reusable: false, short_id: id.slice(0, 8) };
    SID8 = id.slice(0, 8);
    const before = new Set(((await send("Target.getTargets", {}, undefined)).result.targetInfos || []).map((x) => x.targetId));
    await realClick("#btnInviteSticker");
    const pop = await until(async () => ((await send("Target.getTargets", {}, undefined)).result.targetInfos || []).find((x) => x.type === "page" && !before.has(x.targetId)));
    assert(pop, "no card page opened");
    const s2 = (await send("Target.attachToTarget", { targetId: pop.targetId, flatten: true }, undefined)).result.sessionId;
    const html = await until(() => evl(`document.body ? document.body.innerHTML : ""`, s2));
    assert(/<svg/.test(html) && html.includes("Invite " + SID8) && html.includes("Scan for 2 NADO") && /For one person/.test(html), "card: " + String(html).slice(0, 200));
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
    // THE DESIGNS (operator 2026-12-03: "create several graphical designs and let users pick", "with real graphics"): the
    // card window offers each design as a thumbnail; picking one redraws the card with that design's illustration
    const ds = await evl(`[...document.querySelectorAll("button.ds")].map((b) => b.dataset.ds)`, s2);
    assert(Array.isArray(ds) && ds.length >= 4 && ds.includes("plain"), "designs offered: " + JSON.stringify(ds));
    for (const d of ds) {
      const got = await evl(`(() => { document.querySelector('button.ds[data-ds="${d}"]').click(); const svg = document.querySelector(".cardbox svg"), art = svg.querySelector("g[data-art]");
        return { pressed: document.querySelector('button.ds[data-ds="${d}"]').getAttribute("aria-pressed"), art: art ? art.querySelectorAll("path,circle,rect").length : 0,
          dl: (document.querySelector("a[download]") || {}).href || "", text: svg.textContent }; })()`, s2);
      assert(got.pressed === "true" && /^blob:/.test(got.dl) && got.text.includes("Invite " + SID8), `design ${d}: ` + JSON.stringify({ ...got, text: got.text.slice(0, 80) }));
      // an illustrated design draws its picture (ten shapes or more), the plain card none
      assert(d === "plain" ? got.art === 0 : got.art >= 10, `design ${d}: ${got.art} shapes in its picture`);
    }
    // SHOT=<file.png>: the card window as the user sees it, for a person to look at (the 2026-11-30 card passed every text check)
    if (process.env.SHOT) {
      await evl(`document.querySelector("button.ds").click(), true`, s2);
      await send("Emulation.setDeviceMetricsOverride", { width: 760, height: 1000, deviceScaleFactor: 1, mobile: false }, s2);
      await sleep(800);
      const png = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }, s2);
      (await import("node:fs")).writeFileSync(process.env.SHOT, Buffer.from(png.result.data, "base64"));
    }
    await send("Target.closeTarget", { targetId: pop.targetId }, undefined);
    await send("Target.activateTarget", { targetId: t.result.targetId }, undefined);
  });

  await scenario("the list offers Print card beside Copy link", async () => {
    await send("Page.reload", {}); await sleep(9000);
    await evl(`(document.querySelector('[data-tabbtn="wallet"]') || {click(){}}).click()`);
    await evl(`(() => { const d = document.getElementById("inviteListWrap"); if (d) d.open = true; })()`);
    const list = await until(async () => { const l = await text("#inviteList"); return /Print card/.test(l) ? l : ""; });
    assert(list && /Copy link/.test(list), "list: " + (await text("#inviteList")).slice(0, 300));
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

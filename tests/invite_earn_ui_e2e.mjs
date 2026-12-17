/*
 * invite_earn_ui_e2e.mjs — drives the REAL wallet page over CDP through INVITE & EARN (doc/referrals.md), as a user, with
 * THIS TREE's wallet (static/*, the page, /protocol.js rendered from this tree) served in place of whatever the node at the
 * URL runs. The payer's API (posts.nadochain.com) and the chain reads are fixtures: nothing is sent.
 *
 *   - a referral link's landing (?ref=<referrer>) is remembered for the first registration and scrubbed from the URL;
 *   - ONE card, "Invite & earn", carries your link (nadochain.com/r/<your number>); the per-post card is gone;
 *   - Print: an A4 sheet of six by default (or one card), Mixed (six different genres) or any design picked;
 *   - ONE link: your sticker (the offer, while stock lasts, its QR, your link) with Save image / Print / Change design, and
 *     a gift only as an option ON that link (one reusable invite_lock) — no second link, no one-person invite;
 *   - the screenshot review (2026-12-09): the board's top three and you behind Show all, the next milestone ringed, the
 *     share chips in one row, the sticker full size on a tap, the address short (a tap shows all, Copy copies all), no red
 *     status, Selection lanes on Stats, on a phone one row of tabs at the bottom with More; a brand-new wallet reads
 *     "ready to start" with no empty tiles and an outline pile;
 *   - the two-sided reward first and biggest, one big share button plus chips, stat tiles, the week's progress toward
 *     the cap with its reset, milestone badges (reached ones lit, the next named), the open leaderboard with medals, your
 *     row and rank, and social proof. SHOTS=<dir> also writes the card's screenshots (desktop, phone).
 *
 * Run:  node tests/invite_earn_ui_e2e.mjs [walletUrl]      (needs chromium; walletUrl defaults to the local node)
 */
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as nc from "../static/vendor/nado-crypto.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 9379;
const URL0 = process.argv[2] || "http://127.0.0.1:9173/";
const PROFILE = "/tmp/cdp-invite-earn-" + process.pid;
const chrome = spawn("chromium-browser", ["--headless", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, pend = new Map(), sid;
const send = (m, p, s = sid) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });

// /protocol.js as THIS tree renders it, with the market's height moved (1 = live; huge = not yet), in a throwaway HOME
function protocolJs(height, renewHeight = null) {
  const home = mkdtempSync(join(tmpdir(), "nado-earnui-"));
  try {
    return execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)}); import protocol; protocol.ALIAS_MARKET_HEIGHT = ${height}
${renewHeight == null ? "" : "protocol.RENEW_KEY_HEIGHT = " + renewHeight}
from ops import client_protocol; r = client_protocol.render_js(); sys.stdout.buffer.write(r if isinstance(r, bytes) else r.encode())`], { env: { ...process.env, HOME: home }, cwd: home }).toString();
  } finally { rmSync(home, { recursive: true, force: true }); }
}
let PROTO = protocolJs(1 << 30);

const SEED_HEX = "cc".repeat(32);
const PUB_HEX = nc.bytesToHex(nc.ml_dsa44.keygen(nc.hexToBytes(SEED_HEX)).publicKey);
const ME = execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)}); from ops.address_ops import make_address; print(make_address(${JSON.stringify(PUB_HEX)}))`],
  { env: { ...process.env, HOME: mkdtempSync(join(tmpdir(), "nado-earnui-")) } }).toString().trim();
const WALLET = { address: ME, publicKey: PUB_HEX, privateKey: SEED_HEX };
const SELLER = "f2f66e55a17085e580c7cf1cadc5ea49c0d157a827d466ad35";
const NADO = 10_000_000_000;
const R = "f51474a73dbbe08c4cfd743d79389e18b43151572238e14b73";   // a checksum-valid address (the wallet refuses any other)
// THE NEWCOMER'S SIDE (operator 2026-12-08: "why are they needed?" — a gift has no secret in the link): once NEWCOMER is
// set, this wallet is not registered and R holds one open gift, keyed by R's address and counter 0 (GIFT.id, computed below
// from the page's own chain id)
let NEWCOMER = false;
const GIFT = { id: "" };
const GIFT_DOC = { sender: R, amount: 25 * NADO / 10, gift: 25 * NADO / 10, expiry: 0, status: "open", remaining: 4, claimed: 1, reusable: true, short_id: "5eed0001" };
const SEEN = [];
function answer(u) {
  SEEN.push(u);
  if (NEWCOMER && /\/invites\?address=/.test(u)) return { invites: u.includes(R) ? { [GIFT.id]: GIFT_DOC } : {}, tip: 600000 };
  if (NEWCOMER && /\/invite\?id=/.test(u)) return { id: new URL(u).searchParams.get("id"), invite: GIFT_DOC, tip: 600000, got_this: false, gift_used: false };
  if (NEWCOMER && /\/get_account\?/.test(u)) return { address: "Not found" };          // a brand-new wallet: no account yet
  if (/posts\.nadochain\.com\/posts\/info/.test(u)) return { result: true, pool_address: "faucet", pool_balance_raw: 400 * NADO, judge_address: "f".repeat(50),
    judge_fee_raw: NADO, ref_bonus_raw: 25 * NADO / 10, welcome_raw: 25 * NADO / 10, ref_bonus_weekly_cap: 10, daily_budget_raw: 30 * NADO,
    link_base: "https://nadochain.com/r/", totals: { newcomers: 37, referrers: 9, paid_raw: 185 * NADO } };
  if (/posts\.nadochain\.com\/posts\/stats/.test(u)) return { result: true, address: ME, code: 42, clicks_week: 14, newcomers_week: 3, clicks: 58, newcomers: 6, earned_raw: 15 * NADO, welcome_raw: 0, rank: 2, rank_all: 4 };
  // the all-time board (?week=all): another order, more people, nothing ends
  if (/posts\.nadochain\.com\/posts\/leaderboard\?week=all/.test(u)) return { result: true, week: "all", ends: 0, rows: [
    { address: "f".repeat(50), newcomers: 30, clicks: 210 }, { address: "a".repeat(50), newcomers: 12, clicks: 90 }, { address: "b".repeat(50), newcomers: 9, clicks: 60 },
    { address: ME, newcomers: 6, clicks: 58 }, { address: "c".repeat(50), newcomers: 2, clicks: 9 }] };
  if (/posts\.nadochain\.com\/posts\/leaderboard/.test(u)) return { result: true, week: 2976, ends: Math.floor(Date.now() / 1000) + 3 * 86400 + 3600, rows: [
    { address: "a".repeat(50), newcomers: 5, clicks: 21 }, { address: ME, newcomers: 3, clicks: 14 }, { address: "b".repeat(50), newcomers: 1, clicks: 4 },
    { address: "c".repeat(50), newcomers: 1, clicks: 3 }, { address: "d".repeat(50), newcomers: 0, clicks: 2 }, { address: "e".repeat(50), newcomers: 0, clicks: 1 }] };
  // one of the board's people owns an alias — the board names them by it (operator 2026-12-13)
  if (/\/get_aliases_of\?/.test(u)) return { address: new URL(u).searchParams.get("address"), aliases: u.includes("b".repeat(50)) ? ["bob"] : [] };
  if (/\/referrals\?/.test(u)) return { address: ME, referrer: null, self_present: true, active_from: 1, tip: 600000, epoch: 10000, referred: [],
    share: [1, 10], window_epochs: 7200, tree: { active: true, from_height: 487500, depth: 11, first: 1024, scale: 10240 }, downline: [], claimed_gift: false };
  if (/\/invites\?/.test(u)) return { invites: {}, tip: 600000 };
  // a live lease (registered at epoch 9990, now 10000), so the lease notes — and the reminder links in them — show
  if (/\/mining_status\?/.test(u)) return { address: ME, registered_present: true, epoch: 10000, block_time: 6 };
  if (/\/get_account\?/.test(u)) return { address: ME, balance: 50 * NADO, public_key: PUB_HEX, registered: 1, reg_epoch: 9990 };
  if (/\/submit_transaction/.test(u)) return { result: true, message: "Success" };
  return null;
}
const MIME = { js: "application/javascript", mjs: "application/javascript", css: "text/css", html: "text/html", json: "application/json",
  wasm: "application/wasm", png: "image/png", svg: "image/svg+xml", woff2: "font/woff2" };
function local(u) {   // this tree's files for the page and /static, the rendered /protocol.js
  const p = new URL(u).pathname;
  if (p === "/protocol.js") return [PROTO, "application/javascript"];
  if (p === "/" || p === "/wallet" || p === "/explore") return [readFileSync(join(ROOT, "static", "interface.html")), "text/html"];
  if (p.startsWith("/static/")) {
    try { return [readFileSync(join(ROOT, decodeURIComponent(p.slice(1)))), MIME[p.split(".").pop()] || "application/octet-stream"]; } catch { return null; }
  }
  return null;
}
async function evl(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result.exceptionDetails) throw new Error("page threw: " + JSON.stringify(r.result.exceptionDetails.exception).slice(0, 300));
  return r.result.result.value;
}
const text = (sel) => evl(`((document.querySelector(${JSON.stringify(sel)})||{}).textContent||"").trim()`);
const until = async (fn, ms = 15000) => { for (let w = 0; w < ms; w += 250) { const v = await fn(); if (v) return v; await sleep(250); } return null; };
const clickBtn = (scope, label) => evl(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + " button")})].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`);
const modalOk = () => evl(`(() => { const b = document.querySelector(".modal-backdrop:not(.hidden) .modal-ok"); if (b) b.click(); return !!b; })()`);
const modalRows = () => evl(`[...document.querySelectorAll(".modal-backdrop:not(.hidden) .modal-row")].map((r) => r.textContent).join(" | ")`);

const submitted = [];
const sticker = () => evl(`decodeURIComponent((document.getElementById("earnSticker").getAttribute("src") || "").replace(/^data:image\\/svg\\+xml;charset=utf-8,/, ""))`);
// a REAL click (mouse events at the element's centre): window.open from a scripted .click() is a blocked popup
async function realClick(sel) {
  const r = await evl(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({block: "center"}); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("missing " + sel);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: "left", clickCount: 1 });
}
let fails = 0;
async function scenario(name, fn) {
  try { await fn(); console.log("PASS  " + name); }
  catch (e) { fails++; console.log("FAIL  " + name + ": " + (e.message || e)); }
}
function assert(c, m) { if (!c) throw new Error(m); }

try {
  let v = null;
  for (let i = 0; i < 30 && !v; i++) { await sleep(1000); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v) throw new Error("chromium debugger never came up on :" + PORT);
  ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
    if (d.method === "Fetch.requestPaused") {
      const u = d.params.request.url, rq = d.params.request;
      if (/\/submit_transaction/.test(u)) {
        const raw = rq.postData || (rq.postDataEntries || []).map((e) => Buffer.from(e.bytes || "", "base64").toString()).join("");
        try { submitted.push(JSON.parse(raw)); } catch { submitted.push({}); }
      }
      const f = local(u), body = f ? null : answer(u);
      if (!f && body == null) { await send("Fetch.continueRequest", { requestId: d.params.requestId }, d.sessionId); return; }
      const [bytes, type] = f || [JSON.stringify(body), "application/json"];
      await send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 200,
        responseHeaders: [{ name: "content-type", value: type }, { name: "access-control-allow-origin", value: "*" }, { name: "cache-control", value: "no-store" }],
        body: Buffer.from(bytes).toString("base64") }, d.sessionId);
    }
  };
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("nado_miner_wallet", ${JSON.stringify(JSON.stringify(WALLET))});
    localStorage.setItem("nado_miner_relay", ${JSON.stringify(new URL(URL0).origin)}); } catch (e) {}` });
  const origin = new URL(URL0).origin;
  await send("Fetch.enable", { patterns: [origin + "/", origin + "/?*", origin + "/wallet*", origin + "/static/*", origin + "/protocol.js*",
    "*posts.nadochain.com/*", "*/referrals?*", "*/invites?*", "*/invite?*", "*/get_account?*", "*/submit_transaction*"].map((urlPattern) => ({ urlPattern })) });
  await send("Page.navigate", { url: URL0 + "?ref=" + R });
  await sleep(9000);
  await evl(`(document.querySelector('[data-tabbtn="wallet"]') || {click(){}}).click()`);

  await scenario("a referral link's ?ref is remembered for this wallet's first registration and scrubbed from the address bar", async () => {
    assert((await evl(`localStorage.getItem("nado_pending_ref")`)) === R, "pending ref: " + (await evl(`localStorage.getItem("nado_pending_ref")`)));
    assert(!(await evl(`location.search`)).includes("ref="), "search: " + (await evl(`location.search`)));
  });
  await scenario("ONE card — Invite & earn — carries the link; the per-post card is gone", async () => {
    assert(await until(() => evl(`!document.getElementById("inviteCard").classList.contains("hidden") && !document.getElementById("earnBox").classList.contains("hidden")`)),
      "the card or its link box never showed");
    assert(/Invite & earn/.test(await text("#inviteCard h2")), "title: " + (await text("#inviteCard h2")));
    assert(!(await evl(`!!document.getElementById("earnCard") || !!document.getElementById("earnUrl")`)), "the per-post card is still in the page");
    assert((await evl(`document.getElementById("earnLink").dataset.full`)) === "https://nadochain.com/r/42" && (await text("#earnLink")) === "nadochain.com/r/42",
      "link: " + (await text("#earnLink")));
  });
  await scenario("the two-sided reward comes first and biggest: +2.5 for you, +2.5 for your friend", async () => {
    assert((await text("#earnYou")) === "+2.5" && (await text("#earnThem")) === "+2.5", (await text("#earnYou")) + " / " + (await text("#earnThem")));
    const d = await text("#earnDeal");
    assert(/\+2\.5 NADO for you, \+2\.5 NADO for them/.test(d) && /no gift needed/.test(d), "deal: " + d);
  });
  await scenario("one big share button, and chips for Telegram, WhatsApp, X, Bluesky and Reddit", async () => {
    assert(/Share your link/.test(await text("#btnEarnShare")), "share: " + (await text("#btnEarnShare")));
    const b = await evl(`[...document.querySelectorAll("#earnShare button")].map((x) => x.textContent).join()`);
    assert(["Telegram", "WhatsApp", "X", "Bluesky", "Reddit"].every((n) => b.includes(n)), "chips: " + b);
  });
  await scenario("stat tiles: clicks, joined this week, total earned", async () => {
    assert((await text("#earnClicks")) === "14" && (await text("#earnJoined")) === "3" && (await text("#earnEarned")) === "15 NADO",
      [await text("#earnClicks"), await text("#earnJoined"), await text("#earnEarned")].join());
  });
  await scenario("the week's progress toward the cap, with when the week starts over", async () => {
    assert(/3 \/ 10 paid this week/.test(await text("#earnWeekLine")), "line: " + (await text("#earnWeekLine")));
    assert((await evl(`document.getElementById("earnFill").style.width`)) === "30%", "fill: " + (await evl(`document.getElementById("earnFill").style.width`)));
    assert(/new week in 3 days/.test(await text("#earnResets")), "resets: " + (await text("#earnResets")));
  });
  await scenario("milestones: the ones reached are lit, the next is named with how far it is", async () => {
    const lit = await evl(`[...document.querySelectorAll("#earnBadges .ie-badge.got")].map((x) => x.textContent).join("|")`);
    assert(/First friend/.test(lit) && /Connector/.test(lit) && !/Ambassador/.test(lit), "lit: " + lit);
    assert(/4 more friends to “Ambassador”/.test(await text("#earnNext")), "next: " + (await text("#earnNext")));
  });
  await scenario("the leaderboard is open, with medals, your row marked and your rank beside the title", async () => {
    const b = await text("#earnBoard");
    // the medals are DRAWN discs numbered 1 2 3 (static/icons.js medal, #233 — never 🥇🥈🥉 emoji)
    assert(/1\s*aaaaaaaa…/.test(b) && /2\s*you/.test(b) && /3\s*@bob/.test(b) && /3 newcomers · 14 clicks/.test(b), "board: " + b);
    assert(await evl(`document.querySelectorAll("#earnBoard svg.medal").length === 3 && !/\\p{Extended_Pictographic}/u.test(document.getElementById("earnBoard").textContent)`), "the medals are not drawn");
    assert(await evl(`!!document.querySelector("#earnBoard .ex-row.mine")`), "the user's row is not marked");
    assert((await text("#earnRank")) === "you: #2", "rank: " + (await text("#earnRank")));
  });
  await scenario("social proof: how many joined through links and what was paid", async () => {
    assert(/37 people have joined through a link · 185 NADO paid out/.test(await text("#earnProof")), "proof: " + (await text("#earnProof")));
  });
  await scenario("ONE link: no second link box, no one-person invite, no expiry picker anywhere on the card", async () => {
    const gone = await evl(`["inviteLinkBox", "inviteLinkText", "inviteSticker", "inviteDays", "btnInviteSticker", "btnInviteShare"].filter((id) => document.getElementById(id))`);
    assert(!gone.length, "still on the page: " + gone.join());
  });
  await scenario("your sticker is shown: the offer (+2.5, while stock lasts), its QR, and your one link printed on it", async () => {
    // (the card isolates numbers and Latin runs with U+2066..U+2069 so they read right in right-to-left languages)
    const svg = (await until(async () => { const v = await sticker(); return v.includes("<svg") ? v : ""; }) || "").replace(/[\u2066-\u2069]/g, "");
    assert(svg && svg.includes("Scan for 2.5 NADO") && svg.includes("stock lasts"), "offer: " + (svg || "").slice(0, 200));
    assert(svg.includes("nadochain.com/r/42") && !svg.includes(ME), "the link printed on it is not the one short link");
    // the QR is one crisp-edged path of modules (stickerQrPath): a long one means a real code was drawn
    const qrPath = (svg.match(/<path d="([^"]+)" fill="#000" shape-rendering="crispEdges"/) || [])[1] || "";
    assert(qrPath.length > 2000, "no QR on the sticker (" + qrPath.length + ")");
    const b = await evl(`["btnEarnSaveImg", "btnEarnPrint", "btnEarnDesign"].map((id) => !!document.getElementById(id) && document.getElementById(id).textContent.trim()).join("|")`);
    assert(b === "Save image|Print|Change design", "buttons: " + b);
  });
  await scenario("Change design redraws your sticker in the next design", async () => {
    const before = await sticker();
    await evl(`document.getElementById("btnEarnDesign").click()`);
    const after = await until(async () => { const v = await sticker(); return v && v !== before ? v : ""; });
    assert(after, "the sticker did not change");
  });
  await scenario("a gift is an OPTION on the same link: amount × people → one reusable invite_lock, nothing else to share", async () => {
    await evl(`document.getElementById("inviteCreate").open = true`);
    assert(await evl(`!document.getElementById("inviteCreate").classList.contains("hidden")`), "the gift option is hidden");
    await evl(`document.getElementById("inviteAmount").value = "1"; document.getElementById("inviteClaims").value = "3"; document.getElementById("btnInviteCreate").click()`);
    const rows = await until(async () => evl(`[...document.querySelectorAll(".modal-backdrop:not(.hidden) .modal-row")].map((r) => r.textContent).join(" | ")`));
    assert(/1 NADO/.test(rows) && /3/.test(rows), "confirm: " + rows);
    await evl(`document.querySelector(".modal-backdrop:not(.hidden) .modal-ok").click()`);
    const tx = await until(() => submitted.find((t) => t && t.recipient === "invite_lock"));
    assert(tx && Number(tx.amount) === 3 * NADO && tx.data && tx.data.gift === NADO && tx.data.claims === 3 && tx.data.key, "tx: " + JSON.stringify(tx || {}).slice(0, 200));
    assert(/your link/.test(await text("#inviteMsg")), "msg: " + (await text("#inviteMsg")));
  });
  await scenario("Print opens the sheet: an A4 page of six by default, Mixed puts six different genres on it, any design can be picked", async () => {
    const before = new Set((await send("Target.getTargets", {}, undefined)).result.targetInfos.map((t) => t.targetId));
    await realClick("#btnEarnPrint");
    const tgt = await until(async () => (await send("Target.getTargets", {}, undefined)).result.targetInfos.find((t) => t.type === "page" && !before.has(t.targetId)), 15000);
    assert(tgt, "no print window opened");
    const ps = (await send("Target.attachToTarget", { targetId: tgt.targetId, flatten: true }, undefined)).result.sessionId;
    await send("Runtime.enable", {}, ps);
    const pe = async (x) => (await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true }, ps)).result.result.value;
    const designsOn = `[...new Set([...document.querySelectorAll(".sheet svg [id], .cardbox svg [id]")].map((e) => (e.id.match(/^nd\\d+-([a-z]+)-/) || [])[1]).filter(Boolean))]`;
    const sheet = await until(() => pe(`(() => { const s = document.querySelector(".sheet"); return s ? s.querySelectorAll(":scope > svg").length : 0; })()`), 15000);
    assert(sheet === 6, "cards on the default sheet: " + sheet);
    assert(/A4/.test(await pe(`document.querySelector('.seg button[aria-pressed="true"]').textContent`)), "the A4 sheet is not the default");
    assert(/size:\s*A4/.test(await pe(`[...document.querySelectorAll("style")].map((x) => x.textContent).join("")`)), "no A4 page rule");
    const btns = await pe(`[...document.querySelectorAll(".dsrow .ds")].map((b) => b.dataset.ds)`);
    assert(btns[0] === "mixed" && ["pop", "punk", "metal", "rap", "edm", "classical", "jazz", "reggae", "country", "latin", "kpop", "rock"].every((g) => btns.includes(g)), "designs offered: " + btns);
    await pe(`document.querySelector('.ds[data-ds="mixed"]').click()`);
    const mixed = await until(async () => { const d = await pe(designsOn); return d.length >= 6 ? d : null; });
    assert(mixed && mixed.length === 6, "Mixed sheet designs: " + mixed);
    await pe(`document.querySelector('.ds[data-ds="punk"]').click()`);
    const punk = await until(async () => { const d = await pe(designsOn); return d.length === 1 && d[0] === "punk" ? d : null; });
    assert(punk, "picking Punk: " + (await pe(designsOn)));
    await pe(`document.querySelector('.seg button[data-layout="one"]').click()`);
    assert((await pe(`document.querySelectorAll(".cardbox > svg").length`)) === 1, "One card did not show one card");
    await pe(`document.querySelector('.seg button[data-layout="sheet"]').click(); document.querySelector('.ds[data-ds="mixed"]').click()`);
    if (process.env.SHOTS) {
      await send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 1400, deviceScaleFactor: 1, mobile: false }, ps);
      await sleep(800);
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true }, ps);
      const { writeFileSync } = await import("node:fs");
      writeFileSync(join(process.env.SHOTS, "print.png"), Buffer.from(shot.result.data, "base64"));
    }
    await send("Target.closeTarget", { targetId: tgt.targetId }, undefined);
  });
  // THE SCREENSHOT REVIEW (operator 2026-12-09: "i agree with all of these, fix them"), on the real page
  await scenario("the leaderboard shows the top three and you, the rest behind Show all", async () => {
    const rows = () => evl(`document.querySelectorAll("#earnBoard .ex-row").length`);
    assert((await rows()) === 3 && /Show all \(6\)/.test(await text("#btnEarnBoardAll")), "rows " + (await rows()) + " | " + (await text("#btnEarnBoardAll")));
    await evl(`document.getElementById("btnEarnBoardAll").click()`);
    assert((await rows()) === 6 && /Show less/.test(await text("#btnEarnBoardAll")), "after Show all: " + (await rows()));
    await evl(`document.getElementById("btnEarnBoardAll").click()`);
  });
  // OVERALL BESIDE THE WEEK (operator 2026-12-10: "did you reset the referral leaderboard? also weekly stats are not enough
  // there should be overall stats too")
  await scenario("the week's tiles say the overall numbers too, and the board switches between this week and all time", async () => {
    const subs = await evl(`[document.getElementById("earnClicksAll").textContent, document.getElementById("earnJoinedAll").textContent]`);
    assert(subs[0] === "58 overall" && subs[1] === "6 overall", "subs " + JSON.stringify(subs));
    const look = () => evl(`({ title: document.getElementById("earnBoardTitle").textContent, rank: document.getElementById("earnRank").textContent,
      first: document.querySelector("#earnBoard .ex-row").textContent, rows: document.querySelectorAll("#earnBoard .ex-row").length,
      week: document.getElementById("btnEarnSpanWeek").getAttribute("aria-pressed"), all: document.getElementById("btnEarnSpanAll").getAttribute("aria-pressed") })`);
    const w = await look();
    assert(/This week/.test(w.title) && w.rank === "you: #2" && w.week === "true" && w.all === "false", "week: " + JSON.stringify(w));
    await evl(`document.getElementById("btnEarnSpanAll").click()`);
    const a = await look();
    // all time: the leader is fffff…, you are 4th — off the top three, so your row follows them
    assert(/All-time/.test(a.title) && a.rank === "you: #4" && /^1\s*ffffffff/.test(a.first) && a.rows === 4 && a.all === "true", "all: " + JSON.stringify(a));
    assert((await evl(`localStorage.getItem("nado_earn_span")`)) === "all", "the choice is not kept");
    // ALIASES (operator 2026-12-13: '"All-time leaderboard" referrals - must support aliases'): bbbb… owns @bob
    for (let i = 0; i < 20 && !(await evl(`document.getElementById("earnBoard").textContent.includes("@bob")`)); i++) await new Promise((r) => setTimeout(r, 150));
    const third = await evl(`document.querySelectorAll("#earnBoard .ex-row")[2].textContent`);
    assert(/^3\s*@bob/.test(third) && !third.includes("bbbbbbbb"), "the all-time board shows hex, not the alias: " + JSON.stringify(third));
    await evl(`document.getElementById("btnEarnSpanWeek").click()`);
    assert(/This week/.test((await look()).title), "back to the week");
  });
  // THE RENEWER APPS (#228, doc/renewal.md), linked where the lease is: the downloads at the public relay, the checksums
  await scenario("the lease notes link the renewer apps for Android, Windows, Linux and a server", async () => {
    for (let i = 0; i < 40 && !(await evl(`document.querySelectorAll("#trayApps a").length`)); i++) await new Promise((r) => setTimeout(r, 250));
    const t = await evl(`(() => { const b = document.getElementById("trayApps");
      return { txt: b.textContent, hrefs: [...b.querySelectorAll("a")].map((a) => a.getAttribute("href")), inWrap: !!b.closest("#leaseWrap") }; })()`);
    assert(t.inWrap && /Renew by itself/.test(t.txt) && /can renew and nothing else — never yours/.test(t.txt), "trayApps: " + JSON.stringify(t));
    // each download carries ?build=<sha256 prefix> (appHref); the checksum file is linked bare
    for (const f of ["nado-lease.apk", "nado-tray.exe", "nado-tray-linux", "nado-apps.sha256"])
      assert(t.hrefs.some((h) => h.split("?")[0] === "https://get.nadochain.com/static/" + f), "no link to " + f + ": " + JSON.stringify(t.hrefs));
    // under the Collecting button the same badges step aside while these show — never listed twice (renderAppUnder)
    const u = await evl(`(() => { const u = document.getElementById("appUnder"); return { hidden: u.classList.contains("hidden"), links: u.querySelectorAll("a[data-tray]").length }; })()`);
    assert(u.hidden && u.links === 3, "appUnder while the lease notes show the apps: " + JSON.stringify(u));
  });
  // A RENEWER'S ONE-TIME ALLOW (#228, doc/renewal.md): the tray opens the wallet with #renew=<account>.<its key>.<its proof>
  // the Wallet tab shows the Allow card to nobody who did not arrive with an offer — the tab switch un-hid every card of
  // the tab, this one included, from 366dde1b until 2026-12-13
  await scenario("without a renewer's offer the Allow card stays hidden on the Wallet tab, however often the tab is opened", async () => {
    for (const t of ["send", "wallet", "settings", "wallet"]) { await evl(`(document.querySelector('[data-tabbtn="${t}"]') || {click(){}}).click()`); await sleep(300); }
    const shown = await evl(`!document.getElementById("renewOffer").classList.contains("hidden")`);
    assert(!shown, "the Allow card shows on the Wallet tab with no offer");
  });
  await scenario("a renewer's offer opens the Allow card, scrubbed from the address bar; Allow waits for the gate, then is ready", async () => {
    const home = mkdtempSync(join(tmpdir(), "nado-earnui-"));
    const [pk, pop] = execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)})
from signatures import generate_keydict
from ops.transaction_ops import renew_pop
app = generate_keydict(); print(app["public_key"]); print(renew_pop(${JSON.stringify(ME)}, app))`],
      { env: { ...process.env, HOME: home }, cwd: home }).toString().trim().split("\n");
    rmSync(home, { recursive: true, force: true });
    const look = () => evl(`({ shown: !document.getElementById("renewOffer").classList.contains("hidden"), hash: location.hash,
      title: document.getElementById("renewOfferTitle").textContent, note: document.getElementById("renewOfferNote").textContent,
      allow: !document.getElementById("btnRenewAllow").disabled })`);
    PROTO = protocolJs(1 << 30, 2 ** 53);                   // BEFORE the gate (RENEW_KEY_HEIGHT is live on this chain now: set it ahead)
    await send("Page.navigate", { url: "about:blank" }); await sleep(300);   // a FULL load each time: a fragment-only change is a same-page navigation
    await send("Page.navigate", { url: URL0 + "#renew=" + ME + "." + pk + "." + pop });
    let r = await until(async () => { const x = await look().catch(() => null); return x && x.shown ? x : null; }, 20000);
    assert(r && /Let this computer renew for you/.test(r.title) && r.hash === "", "card: " + JSON.stringify(r));
    if (r && r.allow) {   // say what the page was served, so a failure names its cause
      r.served = await evl(`fetch("/protocol.js").then((x) => x.text()).then((t) => (t.match(/RENEW_KEY_HEIGHT[^;]*/) || [""])[0])`).catch((e) => String(e));
      r.imported = await evl(`[...document.querySelectorAll("script[type=module]")].map((x) => x.src).join(" ")`).catch(() => "");
    }
    assert(!r.allow && /Renewers join the network at block/.test(r.note), "before the gate Allow waits, naming the block: " + JSON.stringify(r));
    PROTO = protocolJs(1 << 30, 1);
    await send("Page.navigate", { url: "about:blank" }); await sleep(300);   // a FULL load each time: a fragment-only change is a same-page navigation
    await send("Page.navigate", { url: URL0 + "#renew=" + ME + "." + pk + "." + pop });
    r = await until(async () => { const x = await look().catch(() => null); return x && x.shown ? x : null; }, 20000);
    r = (await until(async () => { const x = await look().catch(() => null); return x && x.allow ? x : null; }, 30000)) || r;
    const dbg = await evl(`fetch("/protocol.js").then((x) => x.text()).then((t) => (t.match(/RENEW_KEY_HEIGHT[^,;\\n]*/) || [""])[0])`);
    assert(r && r.allow && /^Pairing code [0-9A-F]{4}(-[0-9A-F]{4}){3} /.test(r.note), "after the gate Allow is ready, with its pairing code: " + JSON.stringify(r) + " served: " + dbg);
    await send("Page.navigate", { url: "about:blank" }); await sleep(300);   // a FULL load each time: a fragment-only change is a same-page navigation
    await send("Page.navigate", { url: URL0 + "#renew=" + ME + "." + pk + "." + pop.slice(0, 10) + (pop[10] === "0" ? "1" : "0") + pop.slice(11)  /* in the challenge hash c~ (the first 32 bytes), which verify recomputes exactly — a nibble in z can round away, and the tail is padding */ });
    r = await until(async () => { const x = await look().catch(() => null); return x && x.shown ? x : null; }, 20000);
    assert(r && !r.allow && /proof does not check out/.test(r.note), "a tampered offer is refused: " + JSON.stringify(r));
    await evl(`document.getElementById("btnRenewLater").click()`);
    assert(!(await look()).shown, "Not now closes it");
    PROTO = protocolJs(1 << 30);
  });
  // APP ADS (operator 2026-12-10: "make graphical ads for individual apps and advertise them in the Wallet with an off switch
  // in settings"), on the real page: on by default on the Wallet tab, a picture linking to an app, off by the Settings switch
  await scenario("the Wallet tab shows a picture ad for an app, and the switch in Settings turns it off", async () => {
    const a = await evl(`(() => { const c = document.getElementById("appAdCard"), ad = c && c.querySelector(".ad:last-child");
      return { shown: c && !c.classList.contains("hidden"), href: ad && ad.getAttribute("href"), art: !!(ad && ad.querySelector(".ad-scene") && ad.querySelector(".ad-float svg")),
        count: document.getElementById("appAdCount").textContent }; })()`);
    assert(a.shown && /^https:\/\/[a-z0-9]+\.nadochain\.com$/.test(a.href) && a.art && /^\d+ \/ 26$/.test(a.count), "ad: " + JSON.stringify(a));
    await evl(`(() => { const s = document.getElementById("appAdsOn"); s.checked = false; s.dispatchEvent(new Event("change")); })()`);
    assert(await evl(`document.getElementById("appAdCard").classList.contains("hidden") && localStorage.getItem("nado_app_ads") === "off"`), "the switch did not hide the ads");
    await evl(`(() => { const s = document.getElementById("appAdsOn"); s.checked = true; s.dispatchEvent(new Event("change")); })()`);
    assert(await evl(`!document.getElementById("appAdCard").classList.contains("hidden")`), "the switch did not bring the ads back");
  });
  await scenario("the next milestone is ringed by how close it is (6 friends: a fifth of the way from 5 to 10)", async () => {
    const r = await evl(`(() => { const n = document.querySelector("#earnBadges .ie-badge.next"); return n && [n.textContent, n.style.getPropertyValue("--p"), getComputedStyle(n.querySelector(".ic")).backgroundImage]; })()`);
    assert(r && /Ambassador/.test(r[0]) && r[1] === "20%" && /conic-gradient/.test(r[2]), "next: " + JSON.stringify(r));
  });
  await scenario("the share chips sit in one row, and the sticker opens full size on a tap (Escape closes it)", async () => {
    const tops = await evl(`[...document.querySelectorAll("#earnShare button")].map((b) => Math.round(b.getBoundingClientRect().top))`);
    assert(new Set(tops).size === 1, "chip rows: " + tops);
    await evl(`document.getElementById("earnSticker").click()`);
    const open = await evl(`(() => { const f = document.querySelector(".fullview img"); return f && f.src === document.getElementById("earnSticker").src; })()`);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    assert(open && !(await evl(`!!document.querySelector(".fullview")`)), "full view: " + open);
  });
  await scenario("the wallet address shows short, a tap shows all of it, and Copy reads the whole address", async () => {
    const a = await evl(`(() => { const e = document.getElementById("walAddr"); return [e.querySelector(".addr-txt").textContent, e.dataset.full]; })()`);
    assert(a[0] === ME.slice(0, 10) + "…" + ME.slice(-8) && a[1] === ME, "short: " + a.join(" / "));
    await evl(`document.querySelector("#walAddr .addr-txt").click()`);
    assert((await evl(`document.querySelector("#walAddr .addr-txt").textContent`)) === ME, "a tap did not show the whole address");
    await evl(`document.querySelector("#walAddr .addr-txt").click()`);
  });
  await scenario("no red failure on the wallet: the status names the next step, the heading badge only good news", async () => {
    const r = await evl(`[document.getElementById("walPresent").innerHTML, document.querySelectorAll("#walPresent .badge.no, #walBadge.no").length]`);
    assert(r[1] === 0 && /badge (go|ok)/.test(r[0]), "status: " + r[0]);
  });
  await scenario("Selection lanes live on Stats, not the wallet page; the log speaks in words", async () => {
    assert((await evl(`document.getElementById("lanesCard").dataset.tab`)) === "stats", "lanes tab");
    const f = await evl(`[getComputedStyle(document.getElementById("log")).fontFamily, getComputedStyle(document.body).fontFamily]`);
    assert(f[0] === f[1], "the log is not in the page's own font: " + f.join(" / "));
  });
  await scenario("on a phone the tabs are one row at the bottom — Wallet, Savings, Rollups, Explore, More — and More holds the rest", async () => {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(500);
    const bar = await evl(`(() => { const t = document.getElementById("tabbar"), r = t.getBoundingClientRect();
      const items = [...t.children].filter((c) => getComputedStyle(c).display !== "none");
      return { pos: getComputedStyle(t).position, bottom: Math.round(innerHeight - r.bottom), n: items.length,
        rows: new Set(items.map((c) => Math.round(c.getBoundingClientRect().top))).size, over: t.scrollWidth > t.clientWidth + 1 }; })()`);
    assert(bar.pos === "fixed" && bar.bottom === 0 && bar.n === 5 && bar.rows === 1 && !bar.over, JSON.stringify(bar));
    await evl(`document.querySelector(".tab-more .tabgroup-btn").click()`);
    const menu = await evl(`[...document.querySelectorAll(".tab-more .tabmenu .tab")].filter((b) => b.getBoundingClientRect().height > 0).map((b) => b.textContent.trim()).join("|")`);
    assert(menu === "Quorum|Multisig|Messages|Settings|Apps", "More: " + menu);
    await evl(`document.querySelector('.tab-more [data-tabbtn="settings"]').click()`);
    assert(await until(() => evl(`!document.getElementById("settingsCard").classList.contains("hidden")`), 3000), "Settings did not open");
    await evl(`document.querySelector('[data-tabbtn="wallet"]').click()`);
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    const desk = await evl(`[getComputedStyle(document.getElementById("tabbar")).position, getComputedStyle(document.querySelector(".tab-more")).display]`);
    assert(desk[0] !== "fixed" && desk[1] === "none", "desktop bar: " + desk);
  });
  if (process.env.SHOTS) {
    for (const [w, h, name] of [[1200, 1000, "desktop"], [390, 844, "phone"]]) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: w < 500 });
      await sleep(800);
      const r = await evl(`(() => { const e = document.getElementById("inviteCard"); e.scrollIntoView({block: "start"}); const b = e.getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);   // page coordinates
      await sleep(400);
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: r[0], y: r[1], width: r[2], height: r[3], scale: 1 } });
      const { writeFileSync } = await import("node:fs");
      writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from(shot.result.data, "base64"));
    }
  }
  await scenario("a NEWCOMER who came through the link is shown that person's gift — found by their address, no secret in the link", async () => {
    const cid = await evl(`localStorage.getItem("nado_chain_id")`);
    const hash = (a) => nc.bytesToHex(nc.blake2b(new TextEncoder().encode(JSON.stringify(a)), { dkLen: 32 }));   // == blake2bHash of strings
    const key = nc.bytesToHex(nc.ml_dsa44.keygen(nc.hexToBytes(hash(["nado-gift-v2", R, "0"]))).publicKey);
    GIFT.id = hash(["invite-id-v1", cid, key]);
    NEWCOMER = true;
    await evl(`localStorage.removeItem("nado_pending_invite"); localStorage.setItem("nado_pending_ref", ${JSON.stringify(R)}); true`);
    await send("Page.reload", {});
    const ok = await until(() => evl(`(() => { const b = document.getElementById("inviteBanner"); return !!b && !b.classList.contains("hidden") && /left you 2\\.5 NADO/.test(b.textContent); })()`), 60000);
    assert(ok, "banner: " + (await evl(`(document.getElementById("inviteBanner") || {}).textContent`)) + " | cid " + cid + " | pending "
      + (await evl(`localStorage.getItem("nado_pending_invite")`)) + " | ref " + (await evl(`localStorage.getItem("nado_pending_ref")`)) + " | seen " + SEEN.filter((u) => /invite|account/.test(u)).slice(-6).join(" "));
    assert(JSON.parse((await evl(`localStorage.getItem("nado_pending_invite")`)) || "{}").id === GIFT.id, "the pending gift is not R's counter-0 gift");
  });
  await scenario("a brand-new wallet reads \"ready to start\" (never a red \"absent\"), with no empty tiles and an outline pile to fill", async () => {
    const r = await until(() => evl(`(() => { const p = document.getElementById("walPresent").textContent; return /ready to start/.test(p) ? {
      p, red: document.querySelectorAll("#walPresent .badge.no, #walBadge.no").length, tiles: document.getElementById("mineTiles").classList.contains("hidden"),
      reg: document.getElementById("walRegLine").classList.contains("hidden"), ghost: !!document.querySelector("#coinPile .pile-ghost") } : null; })()`));
    assert(r && r.red === 0 && r.tiles && r.reg && r.ghost, "new wallet: " + JSON.stringify(r));
  });
  // THE APP UNDER THE BUTTON (operator 2026-12-17: "move those buttons from settings to under Collecting"): with no lease the
  // lease notes are hidden, so the badges show right under the button — every system, nothing in Settings
  await scenario("with no lease the app's badges sit right under the Collecting button, and Settings no longer lists them", async () => {
    const r = await until(() => evl(`(() => { const u = document.getElementById("appUnder"), b = document.getElementById("btnMine");
      const n = u.querySelectorAll("a[data-tray]").length; if (!n) return null;
      const ub = u.getBoundingClientRect(), bb = b.getBoundingClientRect();
      return { n, shown: !u.classList.contains("hidden") && ub.height > 0, below: ub.top >= bb.bottom - 1 && ub.top - bb.bottom < 120,
               inSettings: !!document.querySelector("#settingsCard #settingsApp") }; })()`));
    assert(r && r.n === 3 && r.shown && r.below && !r.inSettings, "appUnder: " + JSON.stringify(r));
  });
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

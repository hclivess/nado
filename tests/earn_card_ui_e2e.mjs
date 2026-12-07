/*
 * earn_card_ui_e2e.mjs — drives the REAL wallet page over CDP through EARN BY POSTING (issue #218, doc/pay-per-post.md), as a
 * user: the card shows on the Overview tab with the personal code, a ready post that carries the code, a share button for
 * each platform the judge pays on (and none for one it does not), and "Get paid" sends the post's link SIGNED by the
 * account's own key over the exact text posts.MESSAGE names — verified here with the same crypto the judge uses. Then the
 * card lists the user's posts with what became of each, the week's leaderboard with their row marked, and the pool.
 * The judge's API (posts.nadochain.com/posts/*) and the chain reads are INTERCEPTED with fixtures: nothing is sent.
 *
 * Run:  node tests/earn_card_ui_e2e.mjs [walletUrl]      (needs chromium + a page serving the tree's /static)
 */
import { spawn } from "node:child_process";

const PORT = 9377;
const URL0 = process.argv[2] || "http://127.0.0.1:9173/";
// ITS OWN PROCESS GROUP and a fresh profile: chromium-browser is a snap wrapper, so killing the child alone left the
// browser running — and the next run attached to IT on the same port, with the previous run's stored seeds.
import { rmSync } from "node:fs";
const PROFILE = "/tmp/cdp-earn-ui-" + process.pid;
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


const CODE = "NADO-AB3XYZ";
let SUBMITTED = null;
const MINE = () => ({ result: true, address: WALLET.address, code: CODE, today: 1, daily_cap: 3, posts: SUBMITTED ? [
  { key: "telegram:mychan/12", platform: "telegram", url: "https://t.me/mychan/12", status: "paid", reward_raw: 10_000_000_000, reason: "" },
  { key: "bluesky:me/3abcdefgh", platform: "bluesky", url: "https://bsky.app/profile/me/post/3abcdefgh", status: "refused", reason: "nocode", reward_raw: 0 }] : [] });
function answer(u) {
  if (/\/posts\/info/.test(u)) return { result: true, pool_address: "faucet", judge_address: "f".repeat(50), judge_fee_raw: 100_000_000, pool_balance_raw: 4_200_000_000_000, reward_raw: 10_000_000_000,
    daily_cap: 3, bonus_share_bps: 1000, bonus_top: 10, ref_bonus_raw: 50_000_000_000, hold_s: 3600, platforms: ["bluesky", "telegram"],
    totals: { paid_raw: 120_000_000_000, posts_paid: 12, people: 5 }, week: 2976, message: "NADO pay-per-post\naddress: {address}\nurl: {url}\nat: {at}" };
  if (/\/posts\/mine/.test(u)) return MINE();
  if (/\/posts\/leaderboard/.test(u)) return { result: true, week: 2976, rows: [
    { address: "a".repeat(50), posts: 9, engagement: 40, earned_raw: 90_000_000_000 },
    { address: WALLET.address, posts: 3, engagement: 5, earned_raw: 30_000_000_000 }], bonus_pool_raw: 12_000_000_000, last_week_bonus: [] };
  if (/\/posts\/submit/.test(u)) return { result: true, record: { status: "pending" } };
  if (/\/referrals\?/.test(u)) return { address: WALLET.address, referrer: null, self_present: true, active_from: 1, tip: 600000, epoch: 10000,
    referred: [], share: [1, 10], window_epochs: 7200, tree: { active: true, from_height: 487500, depth: 11, first: 1024, scale: 10240 }, downline: [], claimed_gift: false };
  if (/\/invites\?/.test(u)) return { invites: {}, tip: 600000 };
  if (/\/get_account\?/.test(u)) return { address: WALLET.address, balance: 50_000_000_000_000, public_key: WALLET.publicKey, registered: 1 };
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
      if (/\/posts\/submit/.test(u)) {
        // (a larger body arrives as base64 postDataEntries, not postData — the signature alone is ~5 KB)
        const rq = d.params.request, raw = rq.postData || (rq.postDataEntries || []).map((e) => Buffer.from(e.bytes || "", "base64").toString()).join("");
        try { SUBMITTED = JSON.parse(raw || "null"); } catch { SUBMITTED = {}; }
      }
      const body = answer(u);
      if (body == null) { await send("Fetch.continueRequest", { requestId: d.params.requestId }, d.sessionId); return; }
      await send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 200,
        responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "access-control-allow-origin", value: "*" },
          { name: "access-control-allow-headers", value: "Content-Type" }, { name: "access-control-allow-methods", value: "GET, POST, OPTIONS" }],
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
  // REAL_POSTS=1: the judge's API is NOT intercepted — after a deploy, the card against the live posts.nadochain.com (the
  // cross-origin call, its preflight and the real pool); only the scenario that reads the live values runs
  const REAL = !!process.env.REAL_POSTS;
  await send("Fetch.enable", { patterns: (REAL ? [] : ["posts/"]).concat(["referrals", "invites", "get_account"]).map((p) => ({ urlPattern: `*/${p}*` })) });
  await send("Page.navigate", { url: URL0 });
  await sleep(9000);

  if (REAL) {
    await scenario("LIVE: the card loads from posts.nadochain.com — the code the judge computes, the live pool, the platforms that pay", async () => {
      await evl(`(document.querySelector('[data-tabbtn="wallet"]') || {click(){}}).click()`);
      assert(await until(() => visible("#earnCard"), 30000), "the Earn by posting card never showed (cross-origin call or preflight failing?)");
      const want = (await (await fetch("https://posts.nadochain.com/posts/code?address=" + WALLET.address)).json()).code;
      const info = await (await fetch("https://posts.nadochain.com/posts/info")).json();
      assert((await text("#earnCode")) === want, "code " + (await text("#earnCode")) + " vs the judge's " + want);
      assert(/NADO left/.test(await text("#earnPool")) && /Paid on: Bluesky, Telegram/.test(await text("#earnWhere")), "pool/where: " + (await text("#earnPool")) + " | " + (await text("#earnWhere")));
      assert(info.result && info.platforms.join() === "bluesky,telegram", "info: " + JSON.stringify(info).slice(0, 200));
    });
    await scenario("no page errors along the way", async () => { assert(!pageErrors.length, pageErrors.join(" | ")); });
    throw "__done__";
  }
  await scenario("the card shows on the Overview tab with the code, the deal, and a ready post that carries the code", async () => {
    await evl(`(document.querySelector('[data-tabbtn="wallet"]') || {click(){}}).click()`);
    assert(await until(() => visible("#earnCard"), 20000), "the Earn by posting card never showed");
    assert((await text("#earnCode")) === CODE, "code: " + (await text("#earnCode")));
    const deal = await text("#earnDeal");
    assert(/1 NADO a post/.test(deal) && /up to 3 a day/.test(deal) && /top 10/.test(deal) && /5 NADO more/.test(deal), "deal: " + deal);
    assert(/faucet/.test(await text("#earnLands")) && /Playable/.test(await text("#earnLands")), "where payouts land: " + (await text("#earnLands")));
    const post = await evl(`document.getElementById("earnText").value`);
    assert(post.includes(CODE) && /NADO/.test(post) && /https:\/\//.test(post), "ready post: " + post);
  });

  await scenario("a share button for each platform the judge pays on — Telegram and Bluesky — and none for X", async () => {
    const ps = await evl(`[...document.querySelectorAll("#earnShare button")].map((b) => b.dataset.platform).sort().join()`);
    assert(ps === "bluesky,telegram", "share buttons: " + ps);
    assert(/Paid on: Bluesky, Telegram/.test(await text("#earnWhere")) && /public channel/.test(await text("#earnWhere")), "where: " + (await text("#earnWhere")));
  });

  await scenario("Get paid sends the post's link signed by the account's own key over posts.MESSAGE, and says it is being checked", async () => {
    await evl(`document.getElementById("earnUrl").value = "https://t.me/mychan/12"`);
    await realClick("#btnEarnSubmit");
    const sub = await until(() => SUBMITTED);
    assert(sub && sub.address === WALLET.address && sub.url === "https://t.me/mychan/12" && Number.isInteger(sub.at), "body: " + JSON.stringify(sub).slice(0, 200));
    const msg = new TextEncoder().encode(`NADO pay-per-post\naddress: ${sub.address}\nurl: ${sub.url}\nat: ${sub.at}`);
    assert(sub.public_key === WALLET.publicKey && nc.ml_dsa44.verify(nc.hexToBytes(sub.public_key), msg, nc.hexToBytes(sub.signature)),
      "the signature does not verify over posts.MESSAGE under the account's key");
    assert(await until(() => evl(`/being checked/.test(document.getElementById("earnMsg").textContent)`)), "msg: " + (await text("#earnMsg")));
    assert(!(await evl(`document.getElementById("earnUrl").value`)), "the link field was not cleared");
  });

  await scenario("a link that is not https is refused in the page, before anything is signed", async () => {
    const before = SUBMITTED;
    SUBMITTED = null;
    await evl(`document.getElementById("earnUrl").value = "t.me/x/1"`);
    await realClick("#btnEarnSubmit");
    await sleep(800);
    assert(SUBMITTED === null && /https:\/\//.test(await text("#earnMsg")), "msg: " + (await text("#earnMsg")));
    SUBMITTED = before;
  });

  await scenario("the card lists the user's posts with what became of each", async () => {
    await evl(`document.getElementById("earnMineWrap").open = true`);
    const mine = await until(async () => { const t = await text("#earnMine"); return /paid 1 NADO/.test(t) ? t : ""; }, 20000);
    assert(mine && /your code is not in the post/.test(mine), "mine: " + (await text("#earnMine")));
  });

  await scenario("the week's leaderboard marks the user's own row, and the pool shows what is left and what was paid", async () => {
    await evl(`document.getElementById("earnBoardWrap").open = true`);
    const b = await text("#earnBoard");
    assert(/1\. aaaaaaaa…/.test(b) && /2\. you/.test(b) && /3 posts · 3 NADO/.test(b) && /Bonus for this week's top posters so far: 1\.2 NADO/.test(b), "board: " + b);
    assert(await evl(`!!document.querySelector("#earnBoard .ex-row.mine")`), "the user's row is not marked");
    const pool = await text("#earnPool");
    assert(/420 NADO left/.test(pool) && /12 NADO paid to 5 people/.test(pool), "pool: " + pool);
  });

  await scenario("opened at /wallet#earn (where posts.nadochain.com and the lobby send people) the card is scrolled into view", async () => {
    const inViewNow = () => evl(`(() => { const e = document.getElementById("earnCard"); if (!e || e.classList.contains("hidden")) return false;
      const b = e.getBoundingClientRect(); return b.top >= -5 && b.top < innerHeight * 0.6; })()`);
    await evl(`scrollTo(0, 0), location.hash = "earn", true`);              // in the page, without a reload
    assert(await until(inViewNow, 8000), "a hash change to #earn did not bring the card into view");
    await send("Page.navigate", { url: "about:blank" }); await sleep(500);     // and a fresh load, as a visitor arrives
    await send("Page.navigate", { url: URL0.replace(/#.*$/, "") + "#earn" });
    const inView = await until(() => evl(`(() => { const e = document.getElementById("earnCard"); if (!e || e.classList.contains("hidden")) return false;
      const b = e.getBoundingClientRect(); return b.top >= -5 && b.top < innerHeight * 0.6; })()`), 30000);
    assert(inView, "the card is not in view after opening #earn: " + JSON.stringify(await evl(`(() => { const e = document.getElementById("earnCard");
      return { hidden: e && e.classList.contains("hidden"), top: e && Math.round(e.getBoundingClientRect().top), scrollY, h: innerHeight, hash: location.hash }; })()`)));
  });

  // SHOT=<file.png>: the card as the user sees it, for a person to look at (a passing text check once shipped a broken card)
  if (process.env.SHOT) {
    await send("Emulation.setDeviceMetricsOverride", { width: 520, height: 1400, deviceScaleFactor: 2, mobile: false });
    await sleep(600);
    const box = await evl(`(() => { const e = document.getElementById("earnCard"); e.scrollIntoView({ block: "start" }); const b = e.getBoundingClientRect(); return [b.x + scrollX, b.y + scrollY, b.width, b.height]; })()`);   // (page coordinates: the clip is not viewport-relative)
    await sleep(400);
    const png = await send("Page.captureScreenshot", { format: "png", clip: { x: box[0], y: box[1], width: box[2], height: box[3], scale: 1 }, captureBeyondViewport: true });
    (await import("node:fs")).writeFileSync(process.env.SHOT, Buffer.from(png.result.data, "base64"));
  }

  await scenario("no page errors along the way", async () => { assert(pageErrors.length === 0, pageErrors.join(" | ")); });
} catch (e) {
  if (e !== "__done__") { fails++; console.log("FAIL  setup: " + (e.message || e)); }
} finally {
  try { process.kill(-chrome.pid, "SIGTERM"); } catch {}
  await sleep(1500);
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

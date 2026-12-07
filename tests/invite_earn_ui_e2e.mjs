/*
 * invite_earn_ui_e2e.mjs — drives the REAL wallet page over CDP through INVITE & EARN (doc/referrals.md), as a user, with
 * THIS TREE's wallet (static/*, the page, /protocol.js rendered from this tree) served in place of whatever the node at the
 * URL runs. The payer's API (posts.nadochain.com) and the chain reads are fixtures: nothing is sent.
 *
 *   - a referral link's landing (?ref=<referrer>) is remembered for the first registration and scrubbed from the URL;
 *   - ONE card, "Invite & earn", carries your link (posts.nadochain.com/r/<you>); the per-post card is gone;
 *   - it says both halves (+2.5 for you, +2.5 for them), offers share buttons, shows clicks / newcomers / earned and the
 *     week's leaderboard with your row marked.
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
function protocolJs(height) {
  const home = mkdtempSync(join(tmpdir(), "nado-earnui-"));
  try {
    return execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)}); import protocol; protocol.ALIAS_MARKET_HEIGHT = ${height}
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
function answer(u) {
  if (/posts\.nadochain\.com\/posts\/info/.test(u)) return { result: true, pool_address: "faucet", pool_balance_raw: 400 * NADO, judge_address: "f".repeat(50),
    judge_fee_raw: NADO, ref_bonus_raw: 25 * NADO / 10, welcome_raw: 25 * NADO / 10, ref_bonus_weekly_cap: 10, daily_budget_raw: 30 * NADO,
    link_base: "https://posts.nadochain.com/r/" };
  if (/posts\.nadochain\.com\/posts\/stats/.test(u)) return { result: true, address: ME, clicks_week: 2, newcomers_week: 1, newcomers: 1, earned_raw: 25 * NADO / 10, welcome_raw: 0 };
  if (/posts\.nadochain\.com\/posts\/leaderboard/.test(u)) return { result: true, week: 2976, ends: 0, rows: [
    { address: "a".repeat(50), newcomers: 3, clicks: 9 }, { address: ME, newcomers: 1, clicks: 2 }] };
  if (/\/referrals\?/.test(u)) return { address: ME, referrer: null, self_present: true, active_from: 1, tip: 600000, epoch: 10000, referred: [],
    share: [1, 10], window_epochs: 7200, tree: { active: true, from_height: 487500, depth: 11, first: 1024, scale: 10240 }, downline: [], claimed_gift: false };
  if (/\/invites\?/.test(u)) return { invites: {}, tip: 600000 };
  if (/\/get_account\?/.test(u)) return { address: ME, balance: 50 * NADO, public_key: PUB_HEX, registered: 1 };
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
      const u = d.params.request.url;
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
    "*posts.nadochain.com/*", "*/referrals?*", "*/invites?*", "*/get_account?*"].map((urlPattern) => ({ urlPattern })) });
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
    assert((await text("#earnLink")) === "https://posts.nadochain.com/r/" + ME, "link: " + (await text("#earnLink")));
  });
  await scenario("the deal says both halves: +2.5 NADO for you, +2.5 NADO for them, no gift needed", async () => {
    const d = await text("#earnDeal");
    assert(/\+2\.5 NADO for you, \+2\.5 NADO for them/.test(d) && /no gift needed/.test(d) && /10 a week/.test(d), "deal: " + d);
  });
  await scenario("share buttons for Telegram, WhatsApp, X, Bluesky and Reddit", async () => {
    const b = await evl(`[...document.querySelectorAll("#earnShare button")].map((x) => x.textContent).join()`);
    assert(["Telegram", "WhatsApp", "X", "Bluesky", "Reddit"].every((n) => b.includes(n)), "buttons: " + b);
  });
  await scenario("the stats and the week's leaderboard, the user's row marked", async () => {
    const s = await text("#earnStats");
    assert(/2 clicks, 1 newcomer/.test(s) && /total earned: 2\.5 NADO/.test(s), "stats: " + s);
    await evl(`document.getElementById("earnBoardWrap").open = true`);
    const b = await text("#earnBoard");
    assert(/1\. aaaaaaaa…/.test(b) && /3 newcomers · 9 clicks/.test(b) && /2\. you/.test(b), "board: " + b);
    assert(await evl(`!!document.querySelector("#earnBoard .ex-row.mine")`), "the user's row is not marked");
  });
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

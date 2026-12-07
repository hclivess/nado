/*
 * alias_market_ui_e2e.mjs — drives the REAL wallet page over CDP through THE ALIAS MARKET (issue #221, doc/aliases.md), as a
 * user, with THIS TREE's wallet (static/*, the page, and /protocol.js rendered from this tree's protocol.py with the market
 * live) served in place of whatever the node at the URL runs — so it tests the code about to ship, not the deployed one.
 * The chain reads (/alias_listings, /get_aliases_of, /get_account) are fixtures and every /submit_transaction is CAPTURED:
 * nothing is sent.
 *
 *   - the Aliases tab shows your names: one for sale (its price, Stop selling), one not (Sell…); and every name for sale
 *     by someone else with its price and Buy — never your own listing;
 *   - Buy signs an alias tx whose AMOUNT is the listed price and whose data names {op: buy, name, price};
 *   - Sell… asks a price and signs {op: list, name, price} with amount 0; a price of 0 is refused before signing;
 *   - Stop selling signs {op: delist, name};
 *   - Register, by an account that is not a registered identity, is refused in the page with the reason;
 *   - with the market not live (the height not reached), the market box stays hidden.
 *
 * Run:  node tests/alias_market_ui_e2e.mjs [walletUrl]      (needs chromium; walletUrl defaults to the local node)
 */
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as nc from "../static/vendor/nado-crypto.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 9378;
const URL0 = process.argv[2] || "http://127.0.0.1:9173/";
const PROFILE = "/tmp/cdp-alias-market-" + process.pid;
const chrome = spawn("chromium-browser", ["--headless", "--disable-gpu", "--no-sandbox",
  "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, pend = new Map(), sid;
const send = (m, p, s = sid) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });

// /protocol.js as THIS tree renders it, with the market's height moved (1 = live; huge = not yet), in a throwaway HOME
function protocolJs(height) {
  const home = mkdtempSync(join(tmpdir(), "nado-aliasui-"));
  try {
    return execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)}); import protocol; protocol.ALIAS_MARKET_HEIGHT = ${height}
from ops import client_protocol; r = client_protocol.render_js(); sys.stdout.buffer.write(r if isinstance(r, bytes) else r.encode())`], { env: { ...process.env, HOME: home }, cwd: home }).toString();
  } finally { rmSync(home, { recursive: true, force: true }); }
}
let PROTO = protocolJs(1);

const SEED_HEX = "cc".repeat(32);
const PUB_HEX = nc.bytesToHex(nc.ml_dsa44.keygen(nc.hexToBytes(SEED_HEX)).publicKey);
const ME = execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)}); from ops.address_ops import make_address; print(make_address(${JSON.stringify(PUB_HEX)}))`],
  { env: { ...process.env, HOME: mkdtempSync(join(tmpdir(), "nado-aliasui-")) } }).toString().trim();
const WALLET = { address: ME, publicKey: PUB_HEX, privateKey: SEED_HEX };
const SELLER = "f2f66e55a17085e580c7cf1cadc5ea49c0d157a827d466ad35";
const NADO = 10_000_000_000;
let REGISTERED = 1;
const submitted = [];
function answer(u) {
  if (/\/alias_listings/.test(u)) return { listings: [
    { name: "cheapname", seller: SELLER, price: 2 * NADO }, { name: "goldname", seller: ME, price: 7 * NADO }] };
  if (/\/get_aliases_of\?/.test(u)) return { address: ME, aliases: ["goldname", "plainname"] };
  if (/\/get_account\?/.test(u)) return { address: ME, balance: 50 * NADO, public_key: PUB_HEX, registered: REGISTERED };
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

let fails = 0;
async function scenario(name, fn) {
  try { await fn(); console.log("PASS  " + name); }
  catch (e) { fails++; console.log("FAIL  " + name + ": " + (e.message || e)); }
}
function assert(c, m) { if (!c) throw new Error(m); }
// only ALIAS txs count: the wallet also publishes its messaging key (a fee-0 tx) on first load of a new account
const aliasTxs = () => submitted.filter((t) => t && t.recipient === "alias");
const lastTx = async (n) => { const t = await until(() => aliasTxs().length >= n ? aliasTxs()[n - 1] : null); assert(t, "nothing was submitted"); return t; };

async function load() {
  await send("Page.navigate", { url: URL0 });
  await sleep(8000);
  await evl(`(document.querySelector('[data-tabbtn="aliases"]') || {click(){}}).click()`);
}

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
      const rq = d.params.request, u = rq.url;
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
  await send("Fetch.enable", { patterns: [origin + "/", origin + "/wallet*", origin + "/static/*", origin + "/protocol.js*",
    "*/alias_listings*", "*/get_aliases_of*", "*/get_account*", "*/submit_transaction*"].map((urlPattern) => ({ urlPattern })) });
  await load();

  await scenario("the Aliases tab shows your names — one for sale with its price and Stop selling, one with Sell…", async () => {
    assert(await until(() => evl(`!document.getElementById("aliasMarketBox").classList.contains("hidden")`)), "the market box never showed");
    const mine = await until(async () => { const t = await text("#aliasMineList"); return /goldname/.test(t) && /plainname/.test(t) ? t : ""; });
    assert(mine && /goldname · for sale at 7 NADO\s*Stop selling/.test(mine) && /plainname\s*Sell…/.test(mine), "mine: " + (await text("#aliasMineList")));
  });
  await scenario("names for sale list another's name with price and Buy — never your own listing", async () => {
    const m = await text("#aliasMarketList");
    assert(/cheapname · 2 NADO/.test(m) && /Buy/.test(m) && !/goldname/.test(m), "market: " + m);
  });
  await scenario("Buy confirms the name, price and seller, then signs an alias tx whose AMOUNT is the listed price", async () => {
    assert(await clickBtn("#aliasMarketList", "Buy"), "no Buy button");
    const rows = await until(async () => { const r = await modalRows(); return r ? r : ""; });
    assert(/cheapname/.test(rows) && /2 NADO/.test(rows) && rows.includes(SELLER), "confirm rows: " + rows);
    await modalOk();
    const tx = await lastTx(1);
    assert(tx.recipient === "alias" && Number(tx.amount) === 2 * NADO && tx.data && tx.data.op === "buy" && tx.data.name === "cheapname"
      && Number(tx.data.price) === 2 * NADO && tx.sender === ME && Number(tx.fee) > 0, "tx: " + JSON.stringify(tx).slice(0, 300));
  });
  await scenario("Sell… refuses a price of 0 before anything is signed", async () => {
    await sleep(600);
    assert(await clickBtn("#aliasMineList", "Sell…"), "no Sell… button");
    await until(() => evl(`!!document.querySelector(".modal-backdrop:not(.hidden) .modal-input:not(.hidden)")`));
    await evl(`document.querySelector(".modal-backdrop:not(.hidden) .modal-input").value = "0"`);
    await modalOk();
    await sleep(800);
    assert(aliasTxs().length === 1 && /above zero/.test(await text("#aliasMsg")), "msg: " + (await text("#aliasMsg")) + " / sent " + aliasTxs().length);
  });
  await scenario("Sell… asks a price and signs {op: list, name, price} with amount 0", async () => {
    assert(await clickBtn("#aliasMineList", "Sell…"), "no Sell… button");
    await until(() => evl(`!!document.querySelector(".modal-backdrop:not(.hidden) .modal-input:not(.hidden)")`));
    await evl(`document.querySelector(".modal-backdrop:not(.hidden) .modal-input").value = "5"`);
    await modalOk();
    await until(async () => /5 NADO/.test(await modalRows()));
    await modalOk();
    const tx = await lastTx(2);
    assert(tx.data && tx.data.op === "list" && tx.data.name === "plainname" && Number(tx.data.price) === 5 * NADO && Number(tx.amount) === 0,
      "tx: " + JSON.stringify(tx).slice(0, 300));
  });
  await scenario("Stop selling signs {op: delist, name}", async () => {
    await sleep(600);
    assert(await clickBtn("#aliasMineList", "Stop selling"), "no Stop selling button");
    await until(async () => /goldname/.test(await modalRows()));
    await modalOk();
    const tx = await lastTx(3);
    assert(tx.data && tx.data.op === "delist" && tx.data.name === "goldname" && Number(tx.amount) === 0, "tx: " + JSON.stringify(tx).slice(0, 300));
  });
  await scenario("Register by an account that is not a registered identity is refused in the page, with the reason", async () => {
    REGISTERED = 0;
    await evl(`document.getElementById("aliasName").value = "newname"; document.getElementById("btnAliasReg").click()`);
    const m = await until(async () => { const t = await text("#aliasMsg"); return /registered identity/.test(t) ? t : ""; });
    assert(m && aliasTxs().length === 3, "msg: " + (await text("#aliasMsg")));
    REGISTERED = 1;
  });
  await scenario("the NODE accepts what the wallet signed: each alias tx passes its validate_txid and its signature verifies", async () => {
    const txs = aliasTxs();
    assert(txs.length === 3, "alias txs: " + txs.length);
    const out = execFileSync("python3", ["-c", `import sys, json; sys.path.insert(0, ${JSON.stringify(ROOT)})
import logging
from ops.transaction_ops import validate_txid
from signatures import verify, unhex
for t in json.loads(sys.stdin.read()):
    pk = t.get("public_key") or ${JSON.stringify(PUB_HEX)}
    print(t["data"]["op"], bool(validate_txid(t, logging.getLogger("x"))), bool(verify(t["signature"], pk, unhex(t["txid"]))))`],
      { input: JSON.stringify(txs), env: { ...process.env, HOME: mkdtempSync(join(tmpdir(), "nado-aliasui-")) } }).toString().trim();
    assert(out === "buy True True\nlist True True\ndelist True True", "node's verdict: " + out);
  });
  await scenario("with the market not live yet, the market box stays hidden", async () => {
    PROTO = protocolJs(1 << 30);
    await load();
    await until(() => evl(`!!document.getElementById("myAliases") && /plainname/.test(document.getElementById("myAliases").textContent)`));
    assert(await evl(`document.getElementById("aliasMarketBox").classList.contains("hidden")`), "the market box shows before the height");
  });
} catch (e) {
  fails++; console.log("FAIL  harness: " + (e.message || e));
} finally {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  rmSync(PROFILE, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

/*
 * scheme_switch_ui_e2e.mjs — drives the REAL wallet page over CDP through the signature-scheme switch of issue #216
 * (doc/signature-schemes.md), as an account holder would walk it (CLAUDE.md rule 6): Settings -> Account keys shows the
 * scheme that signs -> "Change signature scheme" -> pick SLH-DSA (each scheme says what it costs) -> the confirm dialog
 * says what the key cannot do and when it takes effect -> Switch -> one `auth` tx carrying the new [alg, key] -> it lands
 * -> the page now says SLH-DSA signs, its address unchanged.
 *
 * The chain reads (/get_account, /status) and /submit_transaction are INTERCEPTED with fixtures: nothing is sent, and
 * the account "lands" the change the moment it is submitted.
 *
 * Run:  node tests/invite_sticker_ui_e2e.mjs [walletUrl]      (needs chromium + a node serving /static)
 */
import { spawn } from "node:child_process";

const PORT = 9374;
const URL0 = process.argv[2] || "http://127.0.0.1:9173/";
// ITS OWN PROCESS GROUP and a fresh profile: chromium-browser is a snap wrapper, so killing the child alone left the
// browser running — and the next run attached to IT on the same port, with the previous run's stored seeds.
import { rmSync } from "node:fs";
const PROFILE = "/tmp/cdp-scheme-ui-" + process.pid;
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
const TIP = 600000;
let LIVE_ALL = null;   // is SIG_EVERYWHERE_HEIGHT in force on the tip the page reads (set by the choice scenario)
const submitted = [];
let AUTH = null;                                   // the account's auth config once the switch "lands"
function answer(u) {
  if (/\/get_account\?/.test(u)) return { address: WALLET.address, balance: 50_000_000_000_000, public_key: WALLET.publicKey, registered: 1, bonded: 0, ...(AUTH ? { auth: AUTH } : {}) };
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
      if (/\/submit_transaction/.test(u)) {
        let t = null; try { t = JSON.parse(d.params.request.postData || "null"); } catch {}
        submitted.push(t);
        if (t && t.recipient === "auth" && t.data && t.data.cfg) AUTH = t.data.cfg;   // it "lands" at once
      }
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
  await send("Fetch.enable", { patterns: ["get_account", "submit_transaction"].map((p) => ({ urlPattern: `*/${p}*` })) });
  await send("Page.navigate", { url: URL0 });
  await sleep(9000);

  await scenario("Settings -> Account keys says which scheme signs, and offers the switch", async () => {
    await evl(`document.querySelector('[data-tabbtn="settings"]').click()`);
    assert(await until(() => visible("#authWrap")), "Account keys never showed");
    assert(/Signature scheme: ML-DSA-44/.test(await text("#authScheme")), "no scheme line: " + (await text("#authScheme")));
    assert(await visible("#btnAuthScheme"), "no Change signature scheme button");
  });

  await scenario("the choice lists every other scheme with what it costs", async () => {
    await realClick("#btnAuthScheme");
    const t = await until(() => evl(`(() => { const m = document.querySelector(".modal-choices"); return m && m.offsetParent ? m.textContent : ""; })()`));
    // (every scheme but the one that signs now; each one's note says what it costs)
    const vals = await evl(`[...document.querySelectorAll(".modal-choices input")].map((r) => r.value).join()`);
    // (SLH-DSA-128f from its height, SLHDSA128F_HEIGHT: offered once the tip the page reads has passed it, at x7)
    assert((vals === "mldsa65,mldsa87,slhdsa128s" || (vals === "mldsa65,mldsa87,slhdsa128s,slhdsa128f" && /fees x7/.test(t)))
      && /Fees x2/.test(t) && /Fees x3/.test(t), "choices: " + vals + " | " + t);
    // EVERY SCHEME FOR EVERY SURFACE (issue #219): which rule the page is under depends on the tip IT reads (the live chain,
    // not a fixture) — so the walk asks the page, and expects the dialog of that rule set
    // (from the relay the page reads: its tip against the protocol's height — the wallet's own functions are module-scoped)
    if (LIVE_ALL === null) {
      const o = new URL(URL0).origin;
      const pj = await (await fetch(o + "/protocol.json")).json(), st = await (await fetch(o + "/status")).json();
      const h = Number((pj.constants || pj).SIG_EVERYWHERE_HEIGHT);
      LIVE_ALL = Number.isFinite(h) && Number(st.latest_block_height) >= h;
    }
    const body = await evl(`(() => { const m = document.querySelector(".modal"); return m ? m.textContent : ""; })()`);
    assert(LIVE_ALL ? /Every scheme mines, stakes, messages and signs in/.test(body) : /keep Main on ML-DSA-44/.test(body),
      `the dialog's tip matches the rule in force (every scheme mines: ${LIVE_ALL}): ` + body.slice(0, 300));
    await evl(`[...document.querySelectorAll(".modal-choices input")].find((r) => r.value === "slhdsa128s").click()`);
    await evl(`[...document.querySelectorAll(".modal button")].find((x) => x.offsetParent && /next/i.test(x.textContent)).click()`);
  });

  // from SIG_EVERYWHERE_HEIGHT an SLH-DSA key loses nothing, so the confirm must NOT say it cannot mine; before it, it must
  await scenario("the confirm says what the switch costs under the rule in force, and when it takes effect", async () => {
    const t = await until(() => evl(`(() => { const m = document.querySelector(".modal"); return m && m.offsetParent && /Switch to SLH-DSA/.test(m.textContent) ? m.textContent : ""; })()`));
    assert(t, "no confirm dialog");
    assert((LIVE_ALL ? !/cannot mine/.test(t) && !/mining stops/.test(t)
                     : /cannot mine/.test(t) && /Main account/.test(t) && /registration/.test(t)) && /about a minute/.test(t), "confirm: " + t.slice(0, 400));
    await evl(`[...document.querySelectorAll(".modal button")].find((x) => x.offsetParent && /^\\s*Switch\\s*$/.test(x.textContent)).click()`);
  });

  await scenario("one auth tx carries the new [slhdsa128s, key] with its proof, signed by the old key", async () => {
    // (up to a minute: the proof of possession is an SLH-DSA signature made in the page — seconds in a browser, more on
    // a page still loading; at 12 s the public walk failed this step while the next one, which needs the tx, passed)
    const tx = await until(() => submitted.find((x) => x && x.recipient === "auth"), 60000);
    assert(tx, "no auth tx was sent");
    const k = tx.data.cfg.keys;
    assert(k.length === 1 && Array.isArray(k[0]) && k[0][0] === "slhdsa128s" && Object.keys(tx.data.pop).join() === k[0][1], "cfg: " + JSON.stringify(k).slice(0, 80));
    assert(Array.isArray(tx.signature) && !tx.signature[0].alg, "signed by the old ML-DSA-44 key");
  });

  await scenario("once it lands the page says SLH-DSA signs, and the address is unchanged", async () => {
    const line = await until(async () => { const l = await text("#authScheme"); return /SLH-DSA-128s/.test(l) ? l : ""; }, 90000);
    assert(line && /address made with ML-DSA-44/.test(line), "scheme line: " + (await text("#authScheme")));
    const addr = await evl(`JSON.parse(localStorage.getItem("nado_miner_wallet")).address`);
    assert(addr === WALLET.address, "the stored address changed");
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

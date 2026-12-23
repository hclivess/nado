/* The shared harness for dapp walks: the REAL page in headless Chromium at phone width, its REAL contract executing every
 * action in tests/_dapp_node.py, and a wallet that signs what the page asks and applies it to that contract.
 *
 * Why (2026-12-19, a player: "raising a farm does nothing in pets"; the operator: "i told you all dapps need e2e
 * testing.... yet there is a hole like this"): the journey guard asked for one walk per PAGE, so a page with one walked
 * action counted as walked: measured that day, 3 of 242 actions on 26 dapp pages had been clicked by a test. Now every action
 * (each `dapp.call("<method>"` in a page) is owed a walk (tests/test_every_dapp_action_is_walked_in_a_browser.py), and a
 * walk declares what it covers with `w.covers(...)`: finish() FAILS unless each declared action reached the wallet from a
 * click AND the contract accepted it. A declaration nothing exercised is a failure, not a comment.
 *
 *   import { startWalk } from "./_dapp_walk.mjs";
 *   const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
 *   if (!w) process.exit(0);                       // no Chromium here: SKIP, said once
 *   w.covers("mint", "hatch");
 *   await w.click("btnMint");                      // a real click on a real element
 *   const s = await w.signed("mint");              // the wallet request it caused, applied: {method, args, value, result, ok}
 *   w.check("adopting an egg mints it", s.ok, s.result);
 *   await w.finish();                              // checks the declarations, kills everything, exits 0/1
 *
 * flags: extra Chromium switches — a 3D page needs ["--use-angle=swiftshader"] for a WebGL2 context headless.
 * also: ["nft:nft"] deploys a second contract under another page's CID, for a page that calls it (dapp.call opts.cid).
 *
 * The wallet answers like the real one: a redirect back with ok=1&addr=, or (autosign: true, the default) the hidden
 * background frame signing without navigation. `then` follow-ups (a two-step request) are applied after their
 * then_after blocks, as the wallet's guarded follow-up lands.
 */
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WALLET_HOST = "get.nadochain.com";
// what the contract did with a signed call, from apply_blob's own line: a call is accepted only when it ends "-> ok"
// ("call <cid>.<m> by <who>… -> ok"); "-> revert (...)" and "skip: ..." are refusals. INVARIANT: never judge by a leading
// "revert" alone — the call line STARTS with "call", so that test passed every revert as success (2026-12-19, caught when
// a roulette bet "seated" while the table showed no seat).
// a wallet record carries args/value as the chain reads them (BigInt, see execute), and walks print records with
// JSON.stringify in their check details: without this every such print threw "Do not know how to serialize a BigInt" and
// the walk died as a harness failure (2026-12-19 merge). Test processes only; a page never loads this module.
BigInt.prototype.toJSON = function () { return this.toString(); };
export const refusedNot = (r) => { r = String(r || ""); return /^call /.test(r) ? /-> ok$/.test(r) : !/^(skip|revert|error)|-> revert/i.test(r); };

// a real address of this tree's format, checksum and all, in a throwaway HOME (CLAUDE.md rule 4)
export function realAddress(seedHex = "ab") {
  const home = mkdtempSync(join(tmpdir(), "nado-walk-addr-"));
  try {
    return execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)})\nfrom ops.address_ops import make_address\nprint(make_address(${JSON.stringify(seedHex)} * 1312))`],
      { env: { ...process.env, HOME: home }, cwd: home }).toString().trim();
  } finally { rmSync(home, { recursive: true, force: true }); }
}

// the burned price of pets egg `pid` (#249: an egg costs EGG_PRICE[its tier], and its tier is H(pid) — a flat 1 NADO
// reverts for a rarer egg). Read from the contract's own Python reference, so a walk's setup never hard-codes a price.
export function eggPrice(pid) {
  const home = mkdtempSync(join(tmpdir(), "nado-walk-egg-"));
  try {
    return Number(execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)})\nfrom execnode.games.pets import EGG_PRICE\nfrom tests.pets_ref import ref_egg_price\nprint(ref_egg_price(${Number(pid)}))`],
      { env: { ...process.env, HOME: home, NADO_EXEC_STATE: join(home, "st"), NADO_EXEC_DA: join(home, "da") }, cwd: home }).toString().trim());
  } finally { rmSync(home, { recursive: true, force: true }); }
}

// what the node's apply answers for a call the contract REFUSED: "call <cid>.<m> by <addr> -> revert (…)". The verdict
// sits after the arrow, so a "^revert" test never matched and every revert counted as accepted (walk 2026-12-19: both
// of the scrapline daily's anchor calls reverted while the walk reported them accepted). Match it anywhere it can sit.
export const REFUSED = /(^|-> ?)(revert|skip|error)/i;
export async function startWalk({ page, game, name = "", autosign = true, width = 390, height = 844, lang = "en", addrSeed = "ab", also = [], flags = [] }) {
  const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
  const label = basename(String(name || page)).replace(/^file:.*\//, "");
  if (!BROWSER) { console.log("SKIP  no Chromium (" + label + ")"); return null; }
  const ADDR = realAddress(addrSeed);
  const node = spawn("python3", [join(ROOT, "tests", "_dapp_node.py"), "--page", page, "--game", game, "--addr", ADDR, ...also.flatMap((x) => ["--also", x])], { stdio: ["ignore", "pipe", "inherit"] });
  const first = await new Promise((res, rej) => {
    const rl = createInterface({ input: node.stdout }); rl.once("line", (l) => res(JSON.parse(l)));
    node.once("exit", (c) => rej(new Error("the dapp node exited " + c)));
  });
  const ORIGIN = `http://127.0.0.1:${first.port}`;
  // a BigInt (a 256-bit commitment an opponent sends) goes out as a bare JSON integer — Python's json reads it exactly.
  // The replacer reads `this[k]`, the ORIGINAL value: BigInt.prototype.toJSON (below) has already made `v` a string.
  const nodePost = async (path, body) => (await fetch(ORIGIN + path, { method: "POST",
    body: JSON.stringify(body, function (k, v) { const o = this[k]; return typeof o === "bigint" ? `__big${o}__` : v; }).replace(/"__big(\d+)__"/g, "$1") })).json();

  const PORT = 9500 + (process.pid % 400), PROFILE = "/tmp/cdp-walk-" + process.pid;
  const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", ...flags, "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
  let ws, id = 0, sid; const pend = new Map();
  const w = { ADDR, ORIGIN, CID: first.cid, CIDS: first.cids || {}, fails: 0, pageErrors: [], signs: [], declared: new Set(), autosign, walletAnswer: null, decline: false, hold: false };
  const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
  const cleanup = () => { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} try { node.kill("SIGKILL"); } catch {} rmSync(PROFILE, { recursive: true, force: true }); };
  for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, () => { cleanup(); process.exit(1); });   // (cut off by a timeout: the browser goes too)

  w.check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + String(d).slice(0, 600) + "]")); if (!ok) w.fails++; return !!ok; };
  w.evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
  // a picture of the page, for looking at a change: NADO_WALK_SHOTS=<directory>
  w.shot = async (name) => { if (!process.env.NADO_WALK_SHOTS) return;
    const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    (await import("node:fs")).writeFileSync(process.env.NADO_WALK_SHOTS + "/" + name + ".png", Buffer.from(r.result.data, "base64")); };
  w.until = async (what, expr, ms = 20000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await w.evl(expr).catch(() => null); if (v) return v; await sleep(200); } throw new Error("timed out: " + what); };
  w.covers = (...methods) => { for (const m of methods) w.declared.add(m); };
  w.advance = (n, secs = 0) => nodePost("/__advance", { n, secs });
  // a second party's exec balance is credited (a rival, a counterparty, an oracle); l1, when given, SETS its L1 balance
  w.fund = (who, amount, l1 = null) => nodePost("/__fund", { who, amount: String(amount), ...(l1 == null ? {} : { l1: String(l1) }) });
  w.htlc = (id, htlc) => nodePost("/__htlc", { id, htlc });                     // an L1 HTLC as the counterparty left it
  w.apply = (blob, who = ADDR) => nodePost("/__apply", { who, blob: { op: "call", contract: w.CID, ...blob } });   // setup or a second player, NOT a walked click
  w.state = async (cid = "") => (await fetch(ORIGIN + "/__state" + (cid ? "?cid=" + cid : ""))).json();
  w.realAddress = realAddress;                                                     // a second player's address
  // a read-only contract view (e.g. res_of), the same GET /exec/view the page reads
  w.view = async (method, args) => (await (await fetch(ORIGIN + "/exec/view?ns=default&cid=" + w.CID + "&method=" + encodeURIComponent(method)
    + "&args=" + encodeURIComponent(JSON.stringify(args || [])))).json()).result;
  // TIME moves on: the contract's clock (7 s a block in _dapp_node.py) AND the page's Date.now, by the same amount, so a
  // page that compares a deadline with the wall clock (lend's "overdue", an auction's end) sees what the contract sees
  let clockShift = 0, clockScript = null;
  w.advanceTime = async (secs) => {
    const n = Math.ceil(secs / 7); const r = await w.advance(n); clockShift += n * 7;
    const src = `(() => { window.__walkNow = window.__walkNow || Date.now.bind(Date); const s = ${clockShift * 1000};
      Date.now = () => window.__walkNow() + s; })()`;
    if (clockScript) await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: clockScript });
    clockScript = (await send("Page.addScriptToEvaluateOnNewDocument", { source: src })).result.identifier;
    await w.evl(src + "; true");
    return r;
  };
  // the SDK's own dialog (uiConfirm / uiPrompt): answer it like a person would, optionally typing into a prompt first
  w.modal = async (ok = true, text = null, ms = 8000) => {
    await w.until("a dialog", `!!document.querySelector(".sdk-modal-bg:not(.hidden)")`, ms);
    if (text != null) await w.evl(`(() => { const i = document.querySelector(".sdk-modal-bg:not(.hidden) .sdk-modal-input"); i.value = ${JSON.stringify(String(text))};
      i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await w.click(".sdk-modal-bg:not(.hidden) button." + (ok ? "ok" : "cancel"));
  };
  w.alert = () => w.evl(`(() => { const a = document.getElementById("alertBar"); return a ? a.textContent : ""; })()`);
  w.clearAlert = () => w.evl(`(() => { const a = document.getElementById("alertBar"); if (a) a.remove(); return true; })()`);
  // a bare id gets "#"; anything that reads as CSS (a space, "[", ".", "#") is used as it is — click and set alike
  const cssOf = (sel) => sel.startsWith("#") || sel.includes(" ") || sel.includes("[") || sel.startsWith(".") ? sel : "#" + sel;
  w.click = async (sel) => {
    const q = cssOf(sel);
    const r = await w.evl(`(() => { const b = document.querySelector(${JSON.stringify(q)}); if (!b) return "missing"; if (b.disabled) return "disabled";
      b.scrollIntoView({ block: "center" });
      // an SVG target (a board's vertex/edge) has no .click(): send the same click event a tap does
      if (typeof b.click === "function") b.click(); else b.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
      return "ok"; })()`);
    if (r !== "ok") throw new Error(`click ${sel}: ${r}`);
  };
  // a player can only press what they can SEE: wait until `sel` is rendered, visible and enabled, then click it
  w.press = async (sel, ms = 30000) => {
    const q = cssOf(sel);
    await w.until("a visible, enabled " + sel, `(() => { const b = document.querySelector(${JSON.stringify(q)}); return !!b && !b.disabled && b.offsetParent !== null; })()`, ms);
    return w.click(q);
  };
  // click the button (or any element matching `tag`) whose text matches `re`, inside `within` (a selector, default the
  // whole page): action buttons a page builds without ids ("Resign", "Cancel", "Join") are found the way a player finds them
  w.clickText = async (re, within = "body", tag = "button") => {
    const r = await w.evl(`(() => { const rx = new RegExp(${JSON.stringify(re.source || String(re))}, ${JSON.stringify(re.flags || "i")});
      const root = document.querySelector(${JSON.stringify(within)}); if (!root) return "no " + ${JSON.stringify(within)};
      const b = [...root.querySelectorAll(${JSON.stringify(tag)})].find((x) => rx.test(x.textContent) && x.offsetParent !== null);
      if (!b) return "missing: " + [...root.querySelectorAll(${JSON.stringify(tag)})].map((x) => x.textContent.trim().slice(0, 40)).join(" | ");
      if (b.disabled) return "disabled: " + b.textContent.trim();
      b.scrollIntoView({ block: "center" }); b.click(); return "ok"; })()`);
    if (r !== "ok") throw new Error(`click text ${re}: ${r}`);
  };
  w.set = (sel, value) => w.evl(`(() => { const e = document.querySelector(${JSON.stringify(cssOf(sel))}); if (!e) return false;
    e.value = ${JSON.stringify(String(value))}; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  // the next wallet request for `method` (waits for it), already applied to the contract
  w.signed = async (method, ms = 25000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const s = w.signs.find((x) => !x.taken && (!method || x.method === method)); if (s && s.done) { s.taken = true; return s; } await sleep(150); }
    throw new Error("no wallet request for " + (method || "anything") + " (sent: " + w.signs.map((s) => s.method).join(",") + ")");
  };
  // path: "/?game=7&mode=daily" opens the page as a shared link would (default "/"). firstRead: the exec endpoint whose
  // first read means the page is up — "contract" for most; Land reads its titles from "assets", never its contract's
  // storage. A third argument that is not a path ("assets") is firstRead, so w.load(ready, ms, "assets") reads as it says.
  w.load = async (readyExpr, ms = 30000, path = "/", firstRead = "contract") => {
    if (!path.startsWith("/")) { firstRead = path; path = "/"; }
    await send("Page.navigate", { url: ORIGIN + path });
    // the page has read its contract at least once (init done, handlers bound), then the asked-for condition
    await w.until("the page's first contract read", `performance.getEntriesByType("resource").some((r) => /\\/exec\\/${firstRead}\\?/.test(r.name))`, ms);
    if (readyExpr) await w.until("the page", readyExpr, ms);
    await sleep(400);
  };
  // the wallet: decode the request, apply it (and its follow-up) to the real contract, answer the page
  const execute = async (p) => {
    const blob = p.blob || {};
    // args and value as the chain reads them: the SDK sends a BigInt as {$big: "…"}
    // the call's value as the chain reads it: {$big} and a plain decimal string both become the integer, so a
    // record replayed through w.apply (a second player matching a stake) sends an int — a string value is
    // refused by the node ("bad call value") and every two-player walk's setup failed on it (2026-12-19 merge)
    const big = (v) => (v && typeof v === "object" && !Array.isArray(v) && "$big" in v) ? BigInt(v.$big) : Array.isArray(v) ? v.map(big) : v;
    const amt = (v) => (typeof v === "string" && /^\d+$/.test(v)) ? BigInt(v) : big(v);
    const rec = { method: blob.method || blob.op, args: big(blob.args), value: amt(blob.value), label: p.label, raw: p, done: false };
    w.signs.push(rec);
    // w.decline = true: the player says no in the wallet — nothing reaches the contract, the page gets the refusal
    // w.hold = true: the wallet signs and the page hears ok, but no block carries it yet — the "on its way" window
    if (w.hold && blob.op) { rec.result = "held"; rec.ok = true; rec.held = true; rec.done = true; return { ok: 1 }; }
    if (w.decline && blob.op) { rec.result = "declined"; rec.ok = false; rec.declined = true; rec.done = true; return { ok: 0, err: "declined" }; }
    if (p.connect || !blob.op) { rec.method = p.connect ? "(connect)" : "(" + Object.keys(p).join(",") + ")"; rec.ok = true; rec.done = true; return { ok: 1 }; }
    const r = await nodePost("/__apply", { who: ADDR, blob });
    rec.result = r.result; rec.ok = refusedNot(r.result);
    if (p.then) {
      if (p.then_after) await w.advance(p.then_after);
      const r2 = await nodePost("/__apply", { who: ADDR, blob: { contract: blob.contract, ...p.then } });
      w.signs.push({ method: p.then.method, args: big(p.then.args), result: r2.result, ok: refusedNot(r2.result), followUp: true, done: true });
    }
    rec.done = true;
    return w.walletAnswer || (rec.ok ? { ok: 1 } : { ok: 0, err: r.result });
  };
  const decode = (b64) => JSON.parse(decodeURIComponent(escape(Buffer.from(b64, "base64").toString("binary"))));
  const fulfil = (m, body, type = "text/html") => send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200,
    responseHeaders: [{ name: "content-type", value: type }], body: Buffer.from(body).toString("base64") }, m.sessionId);
  const BG_FRAME = `<!doctype html><script>
    parent.postMessage({ nadoBgReady: 1 }, "*");
    addEventListener("message", async (e) => { const d = e.data; if (!d || !d.nadoExecSignReq) return;
      ${autosign ? `const r = await (await fetch("/__walk_bgsign", { method: "POST", body: d.payload })).json();
      parent.postMessage(Object.assign({ nadoExecSign: 1 }, r), "*");` : `parent.postMessage({ nadoExecSign: 1, needui: 1, reason: "off" }, "*");`} });
  </script>`;

  try {
    let v; for (let i = 0; i < 40 && !v; i++) { await sleep(400); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
    if (!v || typeof WebSocket === "undefined") { console.log("SKIP  no browser served CDP (" + label + ")"); cleanup(); return null; }
    ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
    ws.addEventListener("message", async (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
      if (m.method === "Runtime.exceptionThrown") { const d = m.params.exceptionDetails;   // the message first: the stack JSON alone hides WHAT threw
        w.pageErrors.push(((d.exception && d.exception.description) || d.text) + " @ " + JSON.stringify(d).slice(0, 300)); return; }
      if (m.method === "Target.attachedToTarget") { const s = m.params.sessionId;   // the wallet frame (an out-of-process iframe)
        send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] }, s); send("Runtime.runIfWaitingForDebugger", {}, s); return; }
      if (m.method !== "Fetch.requestPaused") return;
      const url = new URL(m.params.request.url);
      if (process.env.DEBUG_WALK) console.log("req", m.params.request.url.slice(0, 140));
      if (url.host === WALLET_HOST && url.searchParams.get("bgsvc")) return fulfil(m, BG_FRAME);
      if (url.host === WALLET_HOST && url.pathname === "/__walk_bgsign") {
        const ans = await execute(decode(m.params.request.postData || ""));
        return fulfil(m, JSON.stringify(Object.assign({ addr: ADDR }, ans)), "application/json");
      }
      if (url.host === WALLET_HOST && url.searchParams.get("exec_sign")) {
        const ans = await execute(decode(url.searchParams.get("exec_sign")));
        const ret = url.searchParams.get("ret");
        const qs = "ok=" + (ans.ok ? 1 : 0) + "&addr=" + ADDR + (ans.err ? "&err=" + encodeURIComponent(ans.err) : "");
        return fulfil(m, `<!doctype html><script>location.replace(${JSON.stringify(ret + (ret.includes("?") ? "&" : "?") + qs)})</script>`);
      }
      send("Fetch.failRequest", { requestId: m.params.requestId, errorReason: "BlockedByClient" }, m.sessionId);   // analytics, fonts, anything off-box
    });
    const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
    sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
    await send("Runtime.enable", {}); await send("Page.enable", {});
    await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 700 });
    await send("Page.navigate", { url: ORIGIN + "/static/i18n.js" }); await sleep(300);
    await w.evl(`localStorage.clear(); localStorage.setItem("nado_lang", ${JSON.stringify(lang)}); true`);
  } catch (e) { cleanup(); throw e; }

  // a returning player: the SDK's session slot holds the walker's address (nadodapp.js LS_ME = "nado_<slug>_me_v2")
  w.signIn = (slug = page) => w.evl(`localStorage.setItem(${JSON.stringify("nado_" + slug + "_me_v2")}, ${JSON.stringify(ADDR)}); true`);
  w.finish = async () => {
    for (const m of [...w.declared].sort()) {
      const hit = w.signs.filter((s) => s.method === m && !s.followUp);
      const viaFollow = w.signs.filter((s) => s.method === m && s.followUp);
      w.check(`declared action "${m}" was sent from a click and the contract accepted it`,
        hit.some((s) => s.ok) || viaFollow.some((s) => s.ok), hit.concat(viaFollow).map((s) => s.result).join(" | ") || "never sent");
    }
    if (w.pageErrors.length) w.check("the page threw nothing", false, w.pageErrors.join(" | "));
    cleanup(); await sleep(200);
    console.log(w.fails ? `\n${w.fails} FAILED` : "\nall passed");
    process.exit(w.fails ? 1 : 0);
  };
  w.abort = (e) => { w.fails++; console.log("FAIL  harness: " + (e && e.message || e)); return w.finish(); };
  return w;
}

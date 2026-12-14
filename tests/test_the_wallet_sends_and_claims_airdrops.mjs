/* The wallet sends and claims airdrops (static/interface.js "AIRDROPS", static/interface.html #airdropBox, #adHomeHint;
 * static/airdrop-tree.js) — #224. The wallet's own code and markup in headless Chromium, the exec node and the signer
 * stubbed so every transaction it would sign is inspected:
 *   - nothing shows until the contract answers (never a dead button);
 *   - an airdrop for this wallet shows its amount with a Claim; Claim signs a claim of exactly that amount with the
 *     index's proof (256-bit words), and the row then reads claimed — before the index catches up;
 *   - the home card says one is waiting (a recipient need not know the Assets tab);
 *   - Create from a list: @aliases resolved, repeated lines added up, the tree's root, the list riding the blob as `list`
 *     with its hash as arg 3, the total as the deposit, a token as `asset`, the deadline in the CHAIN's clock;
 *   - Create to a token's holders: proportional or equal, never the creator, rounding down (dust returns with the rest);
 *   - a bad line says which; a deposit beyond the playable balance is refused before anything is signed;
 *   - Your airdrops: "Return the rest to me" only once the deadline passed;
 *   - ANYONE WITH AN ACTIVE WALLET (other networks): create_open with the claim service's own address as verifier, the
 *     rules text (sorted keys, no spaces — what the index reads back) and its hash, whole claims only; a share link to the
 *     claim page; and a wallet sees "Free NADO for your wallet on another network" (its address filled in)
 *     whenever an open campaign exists.
 * SHOTS=<dir> saves airdrops-en.png (phone width, the wallet's own stylesheet).
 * Run: node tests/test_the_wallet_sends_and_claims_airdrops.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8"), html = readFileSync(join(ROOT, "static", "interface.html"), "utf8");
const cut = (s, a, b) => { const i = s.indexOf(a); return i < 0 ? "" : s.slice(i, s.indexOf(b, i + a.length)); };
const block = cut(js, "const AIRDROP_CID = ", "\nfunction _assetById(id) {");
const box = cut(html, '<div id="airdropBox"', "\n\n    <h3 class=\"mt\" data-i18n=\"assets.send\">");
const hint = cut(html, '<a id="adOtherHint"', "\n\n    <!-- PENDING EXPLAINER");   // both home-card lines
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
check("the wallet's airdrop code and markup were found", block.length > 3000 && box.includes('id="adForYou"') && hint.includes("adHomeHint"));
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(fails ? 1 : 0); }
const ME = "ndo" + "M".repeat(45), A1 = "ndo" + "A".repeat(45), A2 = "ndo" + "B".repeat(45), A3 = "ndo" + "C".repeat(45);
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/static/interface.css"></head><body><div class="card" style="max-width:520px;margin:12px">${hint}${box}</div>
<script type="module">
import * as ADT from "/static/airdrop-tree.js";
const $ = (id) => document.getElementById(id); window.$ = $;
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
const i18 = (k, d, v) => String(d).replace(/\\{(\\w+)\\|[^{}]*?one:([^|}]*)\\|[^}]*?other:([^}]*)\\}/g, (_, n, a, b) => (v && v[n] == 1 ? a : b)).replace(/\\{(\\w+)\\}/g, (_, n) => (v && n in v ? v[n] : ""));
const state = { wallet: { address: "${ME}" } };
const execBase = () => "";
const rawToNado = (r) => (Number(BigInt(r)) / 1e10).toString();
const nadoToRaw = (s) => { const m = String(s).trim().match(/^(\\d+)(?:\\.(\\d+))?$/); if (!m) throw new Error("bad"); return BigInt(m[1]) * 10n ** 10n + BigInt((m[2] || "").padEnd(10, "0").slice(0, 10) || "0"); };
function assetToRaw(s, dec) { const m = String(s).trim().match(/^(\\d+)(?:\\.(\\d+))?$/); if (!m) throw new Error("invalid amount"); return BigInt(m[1]) * 10n ** BigInt(dec) + BigInt((m[2] || "").padEnd(dec, "0") || "0"); }
const assetToDisplay = (r, dec) => (dec ? (Number(BigInt(r)) / 10 ** dec).toString() : BigInt(r).toString());
const validateAddress = (a) => /^ndo[A-Za-z0-9]{45}$/.test(a);
const looksLikeAlias = (s) => /^[a-z0-9_-]{2,32}$/.test(s);
const resolveAlias = async (n) => (n === "alice" ? "${A2}" : null);
const setMsg = (id, t, k) => { $(id).textContent = t; $(id).dataset.kind = k || ""; };
const getAccount = async () => ({ balance: "100000000000" });
const currentFeeRaw = async () => "1000";
const getLatestBlock = async () => ({ block_number: 500 });
const nowSeconds = () => 1;
const guardFrom = () => 0;
window.signed = []; window.confirms = 0; window.answer = true;
const uiConfirm = async () => { window.confirms++; return window.answer; };
const buildBlobTx = async (w, payload) => ({ payload });
const submitAndReport = async (tx) => { window.signed.push(tx.payload); return true; };
const showTab = (t) => { window.tab = t; };
let _myAssets = [{ id: "777", sym: "DRP", name: "Drop", dec: 2, balance: "100000" }], _myIssued = [];
function _assetById(id) { return _myAssets.find((a) => a.id === id) || _myIssued.find((a) => a.id === id) || null; }
window.W = { live: false, playable: "5000000000000", airdrops: [], campaigns: [], now: 1000000, holders: {} };
window.fetch = async (u) => {
  const json = (o) => ({ json: async () => o });
  if (u.startsWith("/exec/contract")) return json(W.live ? { cid: "${"x"}".slice(0, 0) + new URL(u, "http://x").searchParams.get("cid"), methods: ["create"] } : { error: "not found" });
  if (u.startsWith("/exec/airdrops")) return json({ airdrops: W.airdrops, campaigns: W.campaigns, now: W.now, enabled: true, open: W.open || [] });
  if (u.startsWith("https://posts.nadochain.com/posts/info")) return json({ judge_address: "${"ndo" + "V".repeat(45)}" });
  if (u.startsWith("/exec/bridge")) return json({ balances: { "${ME}": W.playable } });
  if (u.startsWith("/exec/asset")) { const id = new URL(u, "http://x").searchParams.get("id"); return json(id === "777" ? { sym: "DRP", dec: 2, holders: W.holders } : { sym: "HLD", dec: 0, holders: W.holders }); }
  return json({});
};
${block}
window.T = { renderAirdrops, adHomeCheck, adRows, ADT, setLive: (v) => { _adLive = null; W.live = v; }, setMode: (m) => { _adMode = m; }, setSplit: (s) => { _adSplit = s; } };
window.ready = true;
</script></body></html>`;
const MIME = { js: "text/javascript" };
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u.startsWith("/static/")) { const f = join(ROOT, u); if (existsSync(f)) { res.writeHead(200, { "content-type": u.endsWith(".css") ? "text/css" : "text/javascript" }); return res.end(readFileSync(f)); } }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(PAGE);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = 9439, PROFILE = "/tmp/cdp-airdrop-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500)); return r.result.result.value; };
try {
  let v; for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v || typeof WebSocket === "undefined") { console.log("SKIP  no browser served CDP, or no WebSocket in this node"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 40; i++) { await sleep(150); if (await evl("window.ready === true").catch(() => false)) break; }
  await evl(`localStorage.clear(); true`);
  const hidden = await evl(`(async () => { await T.renderAirdrops(); return $("airdropBox").classList.contains("hidden"); })()`);
  check("nothing shows until the contract answers", hidden === true);
  // one for this wallet: 2.5 NADO with a proof of 256-bit words
  const proof = Array.from({ length: 20 }, (_, i) => (i < 2 ? String(2n ** 255n + BigInt(i)) : "0"));
  const r1 = await evl(`(async () => { T.setLive(true); W.airdrops = [{ cid: "1ddc97b89bc990dbc87bf2191285efa1", campaign: 42, amount: "25000000000", asset: "0", end: 2000000, open: true, claimed: false, proof: ${JSON.stringify(proof)} }];
    await T.renderAirdrops(); return { box: $("airdropBox").classList.contains("hidden"), row: $("adForYou").innerText, hint: $("adHomeHint").classList.contains("hidden") ? null : $("adHomeHint").textContent, drawn: !!$("adHomeHint").querySelector("svg") && !/\\p{Extended_Pictographic}/u.test($("adHomeHint").textContent + document.querySelector(".ad-head").textContent) }; })()`);
  check("an airdrop for this wallet shows its amount with a Claim", !r1.box && /2\.5 NADO/.test(r1.row) && /Claim/.test(r1.row), JSON.stringify(r1));
  check("...and the home card says one is waiting", /1 airdrop is waiting for you/.test(r1.hint || ""), r1.hint);
  check("...with a drawn gift, never an emoji", r1.drawn === true, JSON.stringify(r1));
  const c1 = await evl(`(async () => { document.querySelector("[data-adclaim]").click(); await new Promise((r) => setTimeout(r, 300)); const p = signed.at(-1);
    return { method: p.method, contract: p.contract, args: p.args.map(String), value: p.value, asset: p.asset, row: $("adForYou").innerText, hint: $("adHomeHint").classList.contains("hidden") }; })()`);
  check("Claim signs a claim of exactly that amount with the index's proof", c1.method === "claim" && c1.contract === "1ddc97b89bc990dbc87bf2191285efa1"
    && JSON.stringify(c1.args) === JSON.stringify(["42", "25000000000", ...proof]) && c1.value === undefined && c1.asset === undefined, JSON.stringify(c1));
  check("...and the row reads claimed at once (the index sees it only at finality); the home line goes", /Claimed/.test(c1.row) && c1.hint === true, JSON.stringify(c1));
  const hc = await evl(`(async () => { await T.adHomeCheck(); return $("adHomeHint").classList.contains("hidden"); })()`);
  check("...and the dashboard's check agrees", hc === true);
  // create from a list (NADO): alias, a repeated line, the chain's clock
  const mk = await evl(`(async () => { signed.length = 0; W.airdrops = []; $("adAsset").value = "0"; $("adDays").value = "10";
    $("adList").value = "${A1} 1.5\\n@alice 2\\n${A1} 0.5"; T.setMode("list");
    $("btnAdCreate").click(); await new Promise((r) => setTimeout(r, 600)); const p = signed.at(-1);
    if (!p) return { msg: $("adMsg").textContent };
    const rows = [["${A1}", 20000000000n], ["${A2}", 20000000000n]];
    return { method: p.method, n: p.args.length, root: String(p.args[1]) === String(T.ADT.root(p.args[0], rows)), end: p.args[2], hash: String(p.args[3]) === String(T.ADT.listHash(p.list)),
      list: p.list, value: String(p.value), asset: p.asset }; })()`);
  check("Create from a list: @alias resolved and a repeated line added up, the root of exactly that list",
    mk.method === "create" && mk.root === true && mk.list === `${A1}:20000000000,${A2}:20000000000`, JSON.stringify(mk));
  check("...the list rides the blob as \`list\` with its hash as arg 3, the total as the NADO deposit", mk.hash === true && mk.value === "40000000000" && mk.asset === undefined, JSON.stringify(mk));
  check("...and the deadline is the CHAIN's clock + the days + 2 hours (never this device's clock)", mk.end === 1000000 + 10 * 86400 + 7200, mk.end);
  // a token deposit
  const tk = await evl(`(async () => { signed.length = 0; $("adAsset").value = "777"; $("adList").value = "${A3} 12.5"; $("btnAdCreate").click(); await new Promise((r) => setTimeout(r, 600)); const p = signed.at(-1);
    return p ? { asset: p.asset, value: String(p.value), list: p.list } : { msg: $("adMsg").textContent }; })()`);
  check("a token airdrop deposits the token, in its own decimals", tk.asset === "777" && tk.value === "1250" && tk.list === `${A3}:1250`, JSON.stringify(tk));
  // holders of a token
  const hd = await evl(`(async () => { W.holders = { "${A1}": "300", "${A2}": "100", "${ME}": "600", "notanaddress": "5" }; $("adAsset").value = "0"; T.setMode("holders"); $("adHolderAsset").value = "777";
    $("adTotal").value = "10"; T.setSplit("prop"); const p = await T.adRows(); T.setSplit("equal"); const e = await T.adRows();
    return { prop: p.rows.map(([a, n]) => a.slice(3, 4) + ":" + n), eq: e.rows.map(([a, n]) => a.slice(3, 4) + ":" + n) }; })()`);
  check("to a token's holders by holding: proportional, never the creator nor a non-address", hd.prop.join() === "A:75000000000,B:25000000000", JSON.stringify(hd));
  check("...or equally", hd.eq.join() === "A:50000000000,B:50000000000", JSON.stringify(hd));
  // errors before signing
  const er = await evl(`(async () => { T.setMode("list"); signed.length = 0; $("adList").value = "${A1} 1\\nnot-an-address 3"; let m1 = ""; try { await T.adRows(); } catch (e) { m1 = e.message; }
    W.playable = "1000"; $("adList").value = "${A1} 1"; $("btnAdCreate").click(); await new Promise((r) => setTimeout(r, 500));
    return { m1, m2: $("adMsg").textContent, signed: signed.length }; })()`);
  check("a bad line says which", /Line 2/.test(er.m1), er.m1);
  check("a deposit beyond the playable balance is refused before anything is signed", er.signed === 0 && /playable/.test(er.m2), JSON.stringify(er));
  // your airdrops: return the rest only after the deadline
  const sw = await evl(`(async () => { W.campaigns = [{ cid: "1ddc97b89bc990dbc87bf2191285efa1", campaign: 7, total: "40000000000", left: "10000000000", claims: 1, recipients: 2, end: 1500000, asset: "0", mismatch: false }];
    W.now = 1400000; await T.renderAirdrops(); const before = !!document.querySelector("[data-adsweep]"); const line = $("adMine").innerText;
    W.now = 1500000; await T.renderAirdrops(); const after = !!document.querySelector("[data-adsweep]");
    signed.length = 0; document.querySelector("[data-adsweep]").click(); await new Promise((r) => setTimeout(r, 300)); const p = signed.at(-1);
    return { before, after, line, sweep: p && p.method + ":" + p.args.join() }; })()`);
  check("Your airdrops shows claims and what is left", /1 of 2 claimed/.test(sw.line) && /1 NADO left/.test(sw.line), sw.line);
  check("...and 'Return the rest to me' only once the deadline passed, signing a sweep", sw.before === false && sw.after === true && sw.sweep === "sweep:7", JSON.stringify(sw));
  // anyone with an active wallet on another network
  const op = await evl(`(async () => { signed.length = 0; W.playable = "5000000000000"; T.setMode("open"); $("adAsset").value = "0";
    $("adOpenTotal").value = "10.5"; $("adPer").value = "2"; $("adMinTx").value = "7"; $("adDays").value = "30";
    $("adNets").querySelector('[value="bitcoin"]').checked = true;
    $("btnAdCreate").click(); await new Promise((r) => setTimeout(r, 600)); const p = signed.at(-1);
    return p ? { method: p.method, args: p.args.map(String), value: String(p.value), rules: p.rules, hashOk: String(p.args[3]) === String(T.ADT.listHash(p.rules)),
      share: $("adShare").classList.contains("hidden") ? null : $("adShareLink").textContent } : { msg: $("adMsg").textContent }; })()`);
  check("anyone with an active wallet: create_open naming the claim service's own address as verifier",
    op.method === "create_open" && op.args[1] === "20000000000" && op.args[4] === "ndo" + "V".repeat(45), JSON.stringify(op));
  check("...with the rules text the index reads back and its hash, and only whole claims deposited (5 × 2 of 10.5)",
    op.rules === '{"min_tx":7,"networks":["ethereum","bnb","base","arbitrum","solana","ton","bitcoin"]}' && op.hashOk && op.value === "100000000000", JSON.stringify(op));
  check("...and a share link to the claim page", /^https:\/\/get\.nadochain\.com\/static\/airdrop\.html\?c=\d+$/.test(op.share || ""), op.share);
  const oh = await evl(`(async () => { W.open = [{ campaign: 5 }]; await T.adHomeCheck(); const a = $("adOtherHint"); return { shown: !a.classList.contains("hidden"), href: a.href }; })()`);
  check("a wallet sees 'Free NADO for your wallet on another network' with its own address filled in",
    oh.shown && oh.href === "https://get.nadochain.com/static/airdrop.html?to=" + ME, JSON.stringify(oh));
  if (process.env.SHOTS) {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 1500, deviceScaleFactor: 2, mobile: true });
    await evl(`(async () => { localStorage.clear(); W.playable = "5000000000000"; W.airdrops = [{ cid: "1ddc97b89bc990dbc87bf2191285efa1", campaign: 43, amount: "25000000000", asset: "0", end: 2000000, open: true, claimed: false, proof: [] },
      { cid: "1ddc97b89bc990dbc87bf2191285efa1", campaign: 44, amount: "1250", asset: "777", end: 1200000, open: false, claimed: true, proof: [] }];
      T.setMode("list"); $("adList").value = "${A1} 1.5\\n@alice 2"; await T.renderAirdrops(); return 1; })()`);
    await sleep(700);
    const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    writeFileSync(join(process.env.SHOTS, "airdrops-en.png"), Buffer.from(shot.result.data, "base64"));
  }
} catch (e) { if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); } }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

/* The airdrop claim page proves a wallet with one signature (static/airdrop.html; ops/foreign_sig.claim_message;
 * ops/airdrop_verifier.py) — #224, the operator: "airdrop nado to other networks", "anyone with an active wallet". The page
 * itself in headless Chromium, the exec index, MetaMask, Phantom and the claim service stubbed:
 *   - it lists the open campaigns: the amount per claim, the claims left, the networks as DRAWN marks (never emoji);
 *   - ?c= opens that campaign, ?to= fills the NADO address (the wallet's own link) — it never reads the wallet's stored key;
 *   - MetaMask: personal_sign of EXACTLY claim_message(campaign, nado) (byte-identical to the Python), then one simple POST
 *     (text/plain: no preflight) of {campaign, network, address, nado, signature} to the claim service;
 *   - Phantom: signMessage of the same bytes, the signature sent as hex; Bitcoin: the exact message shown, address +
 *     signature pasted;
 *   - every refusal is said in words (an inactive wallet with how many transactions it has and needs), a missing wallet
 *     extension says which to install, and a bad NADO address is caught before anything is signed.
 * Run: node tests/test_the_airdrop_claim_page_proves_a_wallet_with_one_signature.mjs
 */
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, rmSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
const page = readFileSync(join(ROOT, "static", "airdrop.html"), "utf8");
check("the page never reads the wallet's stored key", !/localStorage|nado_miner_wallet|sessionStorage/.test(page));
const NADO = "1".repeat(42) + "f7883bc4";   // a real address; the retired "ndo" form passed the page's stale test (2026-12-18)
const home = mkdtempSync(join(tmpdir(), "nado-claimpage-"));
const PYMSG = execFileSync("python3", ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)}); from ops.foreign_sig import claim_message; sys.stdout.write(claim_message(42, ${JSON.stringify(NADO)}))`],
  { env: { ...process.env, HOME: home }, cwd: home }).toString();
rmSync(home, { recursive: true, force: true });
const BROWSER = ["chromium-browser", "chromium", "google-chrome"].find((b) => existsSync("/usr/bin/" + b) || existsSync("/snap/bin/" + b));
if (!BROWSER) { console.log("SKIP  no Chromium"); process.exit(fails ? 1 : 0); }
const OPEN = [{ campaign: 42, per: "20000000000", left: "100000000000", asset: "0", end: 1900000000, rules: { min_tx: 5, networks: ["ethereum", "solana", "bitcoin"] } },
              { campaign: 7, per: "10000000000", left: "10000000000", asset: "0", end: 1900000000, rules: { min_tx: 1, networks: ["solana"] } }];
const STUB = `<script>
window.posted = []; window.signed = []; window.answer = { result: true, txid: "t1", amount: "20000000000" };
const _f = window.fetch;
window.fetch = async (u, o) => {
  const json = (x) => ({ json: async () => x });
  if (String(u).startsWith("/exec/airdrops?open=1")) return json({ open: ${JSON.stringify(OPEN)} });
  if (String(u).startsWith("https://posts.nadochain.com/posts/airdrop_claim")) { posted.push({ ct: o.headers["Content-Type"], body: JSON.parse(o.body) }); return json(answer); }
  return _f(u, o);
};
window.ethereum = { request: async ({ method, params }) => method === "eth_requestAccounts" ? ["0xAbC0000000000000000000000000000000000001"]
  : (signed.push({ w: "eth", params }), "0x" + "11".repeat(65)) };
window.phantom = { solana: { connect: async () => ({ publicKey: { toString: () => "SoLaNa111" } }),
  signMessage: async (bytes) => (signed.push({ w: "sol", text: new TextDecoder().decode(bytes) }), { signature: new Uint8Array([1, 2, 255]) }) } };
</script>`;
const server = createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/static/i18n.js") { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(readFileSync(join(ROOT, "static", "i18n.js"))); }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page.replace("<head>", "<head>" + STUB));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/static/airdrop.html`;
const PORT = 9443, PROFILE = "/tmp/cdp-claimpage-" + process.pid;
const chrome = spawn(BROWSER, ["--headless", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore", detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, sid; const pend = new Map();
const send = (m, p, s = sid) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s })); });
const evl = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
const go = async (q) => { await send("Page.navigate", { url: BASE + q }); for (let i = 0; i < 40; i++) { await sleep(200); if (await evl(`document.querySelectorAll(".camp").length > 0`).catch(() => false)) break; } await sleep(300); };
try {
  let v; for (let i = 0; i < 30 && !v; i++) { await sleep(500); try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
  if (!v || typeof WebSocket === "undefined") { console.log("SKIP  no browser served CDP, or no WebSocket in this node"); throw "skip"; }
  ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const t = await send("Target.createTarget", { url: "about:blank" }, undefined);
  sid = (await send("Target.attachToTarget", { targetId: t.result.targetId, flatten: true }, undefined)).result.sessionId;
  await send("Runtime.enable", {}); await send("Page.enable", {});
  await go(`?c=42&to=${NADO}`);
  const l = await evl(`(() => ({ camps: [...document.querySelectorAll(".camp")].map((c) => c.querySelector(".amt").textContent + "|" + c.querySelector(".sub").textContent + "|" + c.querySelectorAll(".net svg").length),
    emoji: /\\p{Extended_Pictographic}/u.test(document.body.innerText), sel: document.querySelector('.camp[aria-pressed="true"]')?.dataset.c, to: document.getElementById("to").value,
    btns: [...document.querySelectorAll("#signBtns button")].map((b) => b.textContent) }))()`);
  check("the open campaigns are listed: the amount per claim, claims left, the networks as drawn marks", l.camps[0] === "2 NADO|5 claims left · for wallets with 5+ transactions · until " + new Date(1900000000 * 1000).toLocaleDateString() + "|3" && !l.emoji, JSON.stringify(l));
  check("?c= opens that campaign, ?to= fills the NADO address", l.sel === "42" && l.to === NADO, JSON.stringify(l));
  check("...offering MetaMask (naming the EVM chain, since one MetaMask signs for four), Phantom and Bitcoin",
    l.btns.join() === "Sign with MetaMask · Ethereum,Sign with Phantom,Sign with Bitcoin", l.btns.join());
  const eth = await evl(`(async () => { document.querySelector('#signBtns [data-net="ethereum"]').click(); await new Promise((r) => setTimeout(r, 400));
    const s = signed.at(-1), p = posted.at(-1); return { hex: s && s.params[0], acct: s && s.params[1], post: p, msg: document.getElementById("msg").textContent }; })()`);
  const want = "0x" + Buffer.from(PYMSG, "utf8").toString("hex");
  check("MetaMask signs EXACTLY the verifier's claim message (byte-identical to ops.foreign_sig.claim_message)", eth.hex === want && eth.acct === "0xAbC0000000000000000000000000000000000001", JSON.stringify(eth));
  check("...and one simple text/plain POST carries campaign, network, address, NADO payee and signature",
    eth.post && eth.post.ct === "text/plain" && JSON.stringify(eth.post.body) === JSON.stringify({ campaign: 42, network: "ethereum", address: "0xAbC0000000000000000000000000000000000001", nado: NADO, signature: "0x" + "11".repeat(65) }), JSON.stringify(eth.post));
  check("...and says it arrives in the playable balance", /arrives in your NADO wallet's playable balance/.test(eth.msg), eth.msg);
  const sol = await evl(`(async () => { document.querySelector('#signBtns [data-net="solana"]').click(); await new Promise((r) => setTimeout(r, 400));
    return { text: signed.at(-1).text, body: posted.at(-1).body }; })()`);
  check("Phantom signs the same bytes; the signature goes as hex", sol.text === PYMSG && sol.body.network === "solana" && sol.body.address === "SoLaNa111" && sol.body.signature === "0102ff", JSON.stringify(sol));
  const btc = await evl(`(async () => { document.querySelector('#signBtns [data-net="bitcoin"]').click(); await new Promise((r) => setTimeout(r, 200));
    const shown = document.getElementById("btcText").textContent; document.getElementById("btcAddr").value = "bc1qxyz"; document.getElementById("btcSig").value = "SIGB64";
    answer = { result: false, reason: "not_active", have: 2, need: 5 };
    document.getElementById("btcSend").click(); await new Promise((r) => setTimeout(r, 300)); return { shown, body: posted.at(-1).body, msg: document.getElementById("msg").textContent }; })()`);
  check("Bitcoin: the exact message is shown to sign, address and signature pasted", btc.shown === PYMSG && btc.body.network === "bitcoin" && btc.body.address === "bc1qxyz" && btc.body.signature === "SIGB64", JSON.stringify(btc));
  check("an inactive wallet is told how many transactions it has and needs", /at least 5 transactions; this one has 2/.test(btc.msg), btc.msg);
  const bad = await evl(`(async () => { const n = posted.length; document.getElementById("to").value = "nope"; document.querySelector('#signBtns [data-net="ethereum"]').click(); await new Promise((r) => setTimeout(r, 300));
    return { posted: posted.length - n, msg: document.getElementById("msg").textContent }; })()`);
  check("a bad NADO address is caught before anything is signed or sent, naming the real shape", bad.posted === 0 && /50 characters/.test(bad.msg) && !/\bndo\b/.test(bad.msg), JSON.stringify(bad));
  const old = await evl(`(async () => { const n = posted.length; document.getElementById("to").value = "ndo" + "q".repeat(45); document.querySelector('#signBtns [data-net="ethereum"]').click(); await new Promise((r) => setTimeout(r, 300));
    return { posted: posted.length - n }; })()`);
  check("...the retired ndo form is refused too, and a real address (above) went through", old.posted === 0 && eth.post, JSON.stringify(old));
  const noext = await evl(`(async () => { delete window.ethereum; document.getElementById("to").value = "${NADO}"; document.querySelector('#signBtns [data-net="ethereum"]').click(); await new Promise((r) => setTimeout(r, 300));
    return document.getElementById("msg").textContent; })()`);
  check("no Ethereum wallet in the browser: it says to install MetaMask", /install MetaMask/.test(noext), noext);
} catch (e) { if (e !== "skip") { fails++; console.log("FAIL  harness: " + (e.message || e)); } }
finally { try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.close(); await sleep(300); rmSync(PROFILE, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

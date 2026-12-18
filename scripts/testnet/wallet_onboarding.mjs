// A NEWCOMER'S FIRST VISIT, walked in the REAL wallet against a REAL node (scripts/testnet/test_onboarding_walk.py).
// Usage: node wallet_onboarding.mjs <wallet_url> <referrer_address> <payee_address>
// Fresh browser profile, nothing on the device. As a person arriving through a referral link would:
//   land (?ref=) -> a wallet is made for them, the address shown is a real one, the referral is remembered and scrubbed
//   from the URL -> the first-visit note asks for a backup; Show backup opens the 24 words and retires the note ->
//   the harness pays the shown address (a friend sending coins) and the balance appears -> Send 1 NADO to someone
//   through the confirm dialog -> reload: the same wallet -> Start collecting: the device step runs (Chrome's virtual
//   authenticator stands in for the platform's), the register it builds names the referrer, and whatever the node says
//   is in view, not below the fold -> the desktop apps are offered with where the app lives -> every official site is
//   one tap away.
// Prints JSON lines {step, ok, detail}; {"fund": address} asks the harness for coins. Exit 0 iff every step passed.
// Real DOM, real clicks, real network: nothing here is a fixture.
import { createRequire } from "module";
const require = createRequire("/root/.npm/_npx/7d92d9a2d2ccc630/node_modules/");
const puppeteer = require("puppeteer-core");
const CHROME = process.env.NADO_WALK_CHROME || "/root/.cache/puppeteer/chrome/linux-150.0.7871.24/chrome-linux64/chrome";

const [url, referrer, payee] = process.argv.slice(2);
const api = url.replace(/\/wallet.*$/, "");
const results = [];
const step = (name, ok, detail = "") => { results.push({ step: name, ok: !!ok, detail: String(detail).slice(0, 300) }); console.log(JSON.stringify(results[results.length - 1])); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ADDR = /^[0-9a-f]{50}$/;
const errors = [];
const submitted = [], answers = [];   // what the page sent, and what the relay answered (a 403's reason is the finding)

const browser = await puppeteer.launch({ headless: true, executablePath: CHROME, args: ["--no-sandbox", "--disable-dev-shm-usage", "--lang=en-US"] });
let page = null;
try {
  page = await browser.newPage();
  await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true });   // a phone, with taps: where most newcomers arrive
  page.on("response", async (r) => {
    if (r.request().method() === "POST" && /\/submit_transaction/.test(r.url())) answers.push(r.url().replace(/\/submit_transaction.*/, "") + " " + r.status() + " " + (await r.text().catch(() => "")).slice(0, 200));
  });
  page.on("pageerror", (e) => { errors.push(String(e)); console.log(JSON.stringify({ pageerror: String(e).slice(0, 240) })); });
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/submit_transaction/.test(r.url())) { try { submitted.push(JSON.parse(r.postData() || "{}")); } catch (e) {} }
  });
  // the platform's authenticator, as Chrome's DevTools protocol offers one: a real WebAuthn ceremony, a key no vendor
  // certified — the chain may refuse what it vouches for, and the walk checks the newcomer is TOLD what happened
  const cdp = await page.target().createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal",
    hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

  // 1. land through the referral link
  await page.goto(url + "?ref=" + referrer, { waitUntil: "networkidle2", timeout: 90000 });
  await page.waitForSelector("#walAddr", { visible: true, timeout: 90000 });
  await page.waitForFunction(() => /^[0-9a-f]{50}$/.test((document.querySelector("#recvAddr") || {}).textContent || ""), { timeout: 30000 }).catch(() => {});
  const addr = (await page.$eval("#recvAddr", (e) => e.textContent)).trim();
  step("a wallet is made for the newcomer and shows a real address (50 hex, no prefix)", ADDR.test(addr), addr);
  console.log(JSON.stringify({ shown: addr }));                     // the harness runs the node's own validate_address on it
  step("the referral is remembered for the first registration", await page.evaluate(() => localStorage.getItem("nado_pending_ref")) === referrer);
  step("...and scrubbed from the address bar", !/[?&]ref=/.test(page.url()), page.url());
  step("no onboarding ceremony: the dashboard is open, the key form is not", await page.evaluate(() =>
    !document.getElementById("onboard") || document.getElementById("onboard").classList.contains("hidden")));

  // 2. the backup
  const note = await page.$eval("#autoWalletNote", (e) => !e.classList.contains("hidden") && e.textContent).catch(() => false);
  step("the first-visit note asks for a backup", !!note && /back up|recovery/i.test(note), note);
  await page.click("#autoWalletBackup");
  await sleep(800);
  const words = await page.$eval("#walMnemonic", (e) => e.textContent.trim().split(/\s+/).filter(Boolean).length).catch(() => 0);
  step("Show backup opens the recovery phrase (24 words)", await page.$eval("#walReveal", (d) => d.open) && words === 24, `words=${words}`);
  step("...and retires the note", await page.$eval("#autoWalletNote", (e) => e.classList.contains("hidden")));

  // 3. coins arrive
  console.log(JSON.stringify({ fund: addr }));
  let bal = "";
  for (const t0 = Date.now(); Date.now() - t0 < 300000; await sleep(3000)) {
    bal = await page.$eval("#walBalance", (e) => e.textContent).catch(() => "");
    if (/[1-9]/.test(bal)) break;
  }
  step("coins sent to the shown address appear in the balance", /[1-9]/.test(bal), bal);

  // 4. send
  // a real tap on the Wallet menu, not a scripted .click(): on a phone the first-visit greeting opened over this very
  // menu and the tap on Send landed on "What can I do with NADO?" (run 1, 2026-12-18)
  await page.tap('.tabgroup-btn[data-i18n="tab.wallet"]');
  await page.waitForSelector('[data-tabbtn="send"]', { visible: true, timeout: 10000 });
  const onTop = await page.$eval('[data-tabbtn="send"]', (e) => { const r = e.getBoundingClientRect();
    const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && e.contains(t); });
  step("the Wallet menu's Send is what a tap reaches (no greeting over it)", onTop
    && await page.$eval("#guideBubble", (g) => g.classList.contains("hidden")));
  await page.tap('[data-tabbtn="send"]');
  await page.waitForSelector("#sendTo", { visible: true, timeout: 15000 });
  await page.type("#sendTo", payee);
  await page.type("#sendAmount", "1");
  await page.click("#btnSend");
  let confirmed = false;
  try { await page.waitForSelector(".modal-ok", { visible: true, timeout: 30000 }); await page.click(".modal-ok"); confirmed = true; }
  catch (e) { step("Send opens its confirm", false, await page.$eval("#sendMsg", (m) => m.textContent).catch(() => "?")); }
  if (confirmed) {
    let paid = 0;
    for (const t0 = Date.now(); Date.now() - t0 < 300000; await sleep(3000)) {
      const a = await fetch(`${api}/get_account?address=${payee}`).then((r) => r.ok ? r.json() : {}).catch(() => ({}));
      paid = Number(a.balance || 0);
      if (paid >= 10_000_000_000) break;
    }
    step("a Send through the confirm dialog lands on chain", paid >= 10_000_000_000, `payee ${paid} raw; relay said: ${answers.join(" | ") || "nothing (no submit)"}; page said: ${await page.$eval("#sendMsg", (m) => m.textContent).catch(() => "?")}`);
  }

  // 5. come back later
  await page.goto(url, { waitUntil: "networkidle2", timeout: 90000 });
  await page.waitForSelector("#walAddr", { visible: true, timeout: 90000 });
  await sleep(1500);
  const again = (await page.$eval("#recvAddr", (e) => e.textContent)).trim();
  step("a reload opens the same wallet", again === addr, `${again} vs ${addr}`);

  // 6. Start collecting
  await page.evaluate(() => [...document.querySelectorAll(".tabgroup-btn")].find((b) => b.getAttribute("data-i18n") === "tab.wallet").click()).catch(() => {});
  await page.evaluate(() => { const w = document.querySelector('[data-tabbtn="wallet"]'); if (w) w.click(); });
  await page.waitForSelector("#btnMine", { visible: true, timeout: 20000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click("#btnMine");
  let reg = null, errLine = null;
  for (const t0 = Date.now(); Date.now() - t0 < 240000 && !(reg && errLine !== null); await sleep(2000)) {
    reg = submitted.find((t) => t.recipient === "register") || reg;
    errLine = await page.evaluate(() => { const e = document.querySelector("#log .err"); return e ? e.textContent : null; });
    if (!reg && errLine !== null) break;
    if (reg && await page.evaluate(() => /lease|registered|collecting/i.test((document.querySelector("#mining") || {}).textContent || "")) && errLine === null) {
      await sleep(8000);
      errLine = await page.evaluate(() => { const e = document.querySelector("#log .err"); return e ? e.textContent : null; });
      break;
    }
  }
  step("Start collecting reaches the device step (a register is built, or the reason it was not is told)", !!reg || errLine !== null,
    reg ? "register submitted" : `no register, no error line; log: ${await page.evaluate(() => ((document.querySelector("#log") || {}).textContent || "").slice(-300))}; relay said: ${answers.join(" | ") || "nothing"}`);
  if (reg) step("the register names the referrer the link carried", reg.data && reg.data.referrer === referrer, JSON.stringify(reg.data));
  if (errLine !== null) {
    await sleep(1500);                                                 // the smooth scroll
    const inView = await page.evaluate(() => { const r = document.getElementById("logCard").getBoundingClientRect();
      return r.top < innerHeight && r.bottom > 0 && !document.getElementById("logCard").classList.contains("hidden"); });
    step("the reason the press failed is in view, not below the fold", inView, errLine);
  }

  // 7. the desktop apps and where they live
  const where = await page.evaluate(() => [...document.querySelectorAll(".dl-where")].map((e) => e.textContent).join(" | "));
  step("the desktop apps are offered with where the app lives (the system tray)", /tray/i.test(where), where || "no .dl-where on the page");

  // 8. every official site, one tap away
  const sites = await page.evaluate(() => [...document.querySelectorAll("#nadoSiteBar a")].map((a) => a.href));
  step("every official site is one tap away (the sites strip)", sites.length === 6 && ["dex.", "airdrop.", "forum."].every((s) => sites.some((h) => h.includes(s))), sites.join(" "));

  step("no script error on the page during the whole walk", errors.length === 0, errors.join(" | "));
} catch (e) {
  step("the walk ran to the end", false, (e && e.stack) || String(e));
  if (page) await page.screenshot({ path: (process.env.NADO_WALK_SHOTS || "/tmp") + "/onboarding-walk-fail.png", fullPage: true }).catch(() => {});
} finally {
  await browser.close().catch(() => {});
}
process.exit(results.length && results.every((r) => r.ok) ? 0 : 1);

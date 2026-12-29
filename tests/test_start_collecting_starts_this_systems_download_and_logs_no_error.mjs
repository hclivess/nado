// Start collecting on a system that joins through the NADO app starts THAT system's download, and nothing calls it an error.
// Operator, 2026-12-23: a Windows PC's press answered "Registration error: This PC signs up with the NADO app ... Download it
// below", and below was the page's footer. This runs the wallet's OWN functions (static/interface.js) against a stub page.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
process.env.HOME = (await import("node:os")).tmpdir() + "/nado-startdl-" + process.pid;   // rule 4: never the live HOME

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(ROOT, "static/interface.js"), "utf8");
let fails = 0;
const check = (name, ok, detail) => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail))); if (!ok) fails++; };
const fn = (name) => { const a = src.indexOf("function " + name + "("), b = src.indexOf("\n}\n", a); if (a < 0) throw new Error("not found: " + name); return src.slice(a, b + 3); };
const UA = {
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36",
  linux: "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0 Safari/537.36",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36",
};

function page(ua, over = {}) {
  const env = { downloads: [], banner: "", logs: [], halted: 0, fixed: 0, scrolled: [] };
  env.state = { wallet: { address: "a" }, latest: 900000, mining: true, tapArmed: true, attestVia: "platform", devbind: null, devbindFor: "a", ...over };
  const store = {};
  const el = (id) => ({ classList: { contains: () => false, toggle() {} }, scrollIntoView: () => env.scrolled.push(id) });
  const names = ["helloClosed", "pcJoinsWithApp", "trayPlatform", "startAppDownload", "inAppPage", "offerAppDownload", "appDownloaded", "showAppNext", "goToApp", "appHref"];
  const f = new Function("env", "state", "P", "navigator", "localStorage", "document", "$", "i18", "escapeHtml", "log", "show", "onAndroidPhone", "TRAY_BASE", "APP_VER",
    "LS_APP_DL", "clearRegProgress", "setStartBtnWaitingReg", "setStartBtnIdle", "haltForRegister", "renderMineFix", "renderAppUnder",
    'let _regBannerTag = null; const setRegBanner = (h, k, t) => { env.banner = h; env.draws = (env.draws || 0) + 1; _regBannerTag = h ? t : null; };\n'
    + src.match(/^const TRAY_APPS = .*$/m)[0] + "\n" + names.map(fn).join("\n") + "\nreturn { " + names.join(", ") + " };");
  env.api = f(env, env.state, { TPM_HELLO_SIGNUP_CLOSED_HEIGHT: 700000 }, { userAgent: ua },
    { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    { createElement: () => { const a = { attrs: {}, setAttribute(k, v) { a.attrs[k] = v; }, click() { env.downloads.push([a.attrs["data-tray"], a.href]); }, remove() {} }; return a; }, body: { appendChild() {} } },
    el, (k, d) => d, (s) => String(s), (k, m) => env.logs.push([k, m]), () => {}, () => ua === "android", "https://dl/", {}, "dl",
    () => {}, () => {}, () => {}, () => { env.halted++; env.state.mining = false; }, () => { env.fixed++; }, () => {});
  env.store = store;
  return env;
}

for (const [sys, file] of [["windows", "nado-tray.exe"], ["linux", "nado-tray-linux"]]) {
  const e = page(UA[sys]);
  check(`${sys}: joins through the app`, e.api.pcJoinsWithApp() === sys);
  e.api.goToApp(sys);
  check(`${sys}: the press starts that system's file, once`, JSON.stringify(e.downloads) === JSON.stringify([[sys, "https://dl/" + file]]), e.downloads);
  check(`${sys}: nothing is written to the Activity log`, e.logs.length === 0, e.logs);
  check(`${sys}: the page keeps waiting for the app's proof`, e.halted === 0 && e.state.mining && e.state.appWait && !e.state.tapArmed);
  check(`${sys}: the next step and a second chance to download are said at the button`, /download has started/.test(e.banner) && /Open the downloaded file/.test(e.banner)
    && e.banner.includes('data-tray="' + sys + '"') && e.scrolled.includes("regBanner"), e.banner);
  check(`${sys}: only Linux is told to allow the file to run`, /chmod/.test(e.banner) === (sys === "linux"));
  e.api.showAppNext(sys, false);
  check(`${sys}: the polls after it leave the link in place`, e.draws === 1 && e.downloads.length === 1, e.draws);
}
{
  const e = page("android"); e.api.goToApp("android");
  check("android: the app's file starts and the phone's own card leads", e.downloads[0][1] === "https://dl/nado-app.apk" && e.fixed === 1 && e.halted === 1 && e.logs.length === 0, e.downloads);
}
check("a Mac has no app: the page's own guidance stays", page(UA.mac).api.pcJoinsWithApp() === "");
check("a connected Ledger vouches itself on Windows", page(UA.windows, { hwDevice: {}, attestVia: "ledger" }).api.pcJoinsWithApp() === "");
check("...and on Linux", page(UA.linux, { hwDevice: {}, attestVia: "trezor" }).api.pcJoinsWithApp() === "");
check("a Windows Hello identity still renews in the page", page(UA.windows, { devbind: { cls: "tpm" } }).api.pcJoinsWithApp() === "");
check("an identity bound for life needs no download on Linux", page(UA.linux, { devbind: { cls: "ek", mode: "perm", live: true } }).api.pcJoinsWithApp() === "");
check("...but another account's binding never counts for this one", page(UA.linux, { devbindFor: "b", devbind: { mode: "perm", live: true } }).api.pcJoinsWithApp() === "linux");

// the flow around them
const reg = fn("maybeRegister"), at = (s) => { const i = reg.indexOf(s); if (i < 0) throw new Error("maybeRegister lost: " + s); return i; };
check("a proof already waiting is collected before any download, and the download comes before any prompt",
  at("/node_attest_pickup") < at("goToApp(appSys)") && at("goToApp(appSys)") < at("await submitRegistration()"));
check("the app's turn returns before the error line and its report", at('e.name === "NeedsApp"') < at('"reg.error"'));
check("no text sends anyone to a download \"below\"", !src.includes("device.helloClosed") && !src.includes('"device.appSignup"'));
check("a renewal that needs the app is not logged as a renewal error",
  /e\.name === "NeedsApp"\) \{[\s\S]{0,500}offerAppDownload\(e\.sys\)/.test(fn("broadcastLeaseRenewal")));

// one press, one file (a tester, 2026-12-24): a system that already has the file is pointed at the app, not sent it again
for (const sys of ["windows", "android"]) {
  const e = page(sys === "android" ? "android" : UA[sys]); e.store.dl = "a";
  e.api.goToApp(sys);
  check(`${sys}: a second press starts no second download`, e.downloads.length === 0, e.downloads);
  check(`${sys}: ... and the download stays one tap away`, sys === "android" ? e.fixed === 1 : /Download again/.test(e.banner) && !/has started/.test(e.banner), e.banner);
  e.state.wallet = { address: "b" };
  check(`${sys}: another account gets its first download`, e.api.offerAppDownload(sys) === true && e.downloads.length === 1, e.downloads);
}
check("only the once-only door starts a download", (src.match(/\bstartAppDownload\([\w., ]+\);/g) || []).length === 1);

const dev = JSON.parse(readFileSync(join(ROOT, "static/i18n/device.json"), "utf8"));
const mine = JSON.parse(readFileSync(join(ROOT, "static/i18n/mine.json"), "utf8"));
check("said in all 17 languages", Object.keys(dev).length === 17 && Object.keys(dev).every((l) =>
  ["device.appStarted", "device.appNext", "device.appLinux", "device.appAgain"].every((k) => dev[l][k]) && mine[l]["mine.waitingApp"]));
console.log(fails ? `${fails} failed` : "ALL PASS");
process.exit(fails ? 1 : 0);

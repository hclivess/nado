// A wallet opened inside another app (YouTube, a chat) sends its visitor to the phone's own browser, with their invite
// (static/interface.js inAppPage, browserLink, inAppCard, renderMineFix, offerAppDownload, appChecksText).
//
// 2026-12-26, a sign-up report: a phone pressed Start on a page YouTube had opened. Such a page keeps its own storage, so
// the wallet made there is not the one the NADO app opens for Join and Allow, and the page offered that app's download.
// This runs the REAL functions. Run: node tests/test_a_wallet_opened_inside_another_app_is_sent_to_the_phones_browser.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
let fails = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail))); if (!ok) fails++; };
function grab(name) {
  const at = src.indexOf("function " + name + "(");
  if (at < 0) throw new Error("no function " + name);
  let depth = 0;
  for (let i = src.indexOf("{", at); i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
}
const YT = "Mozilla/5.0 (Linux; Android 10; Infinix X683 Build/QP1A.190711.020; wv) AppleWebKit/537.36 Version/4.0 Chrome/159.0.0.0 Mobile Safari/537.36 YouTube";
const CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/159.0.0.0 Mobile Safari/537.36";
const el = { innerHTML: "", hidden: true }, store = {}, started = [];
const nav = { userAgent: YT }, page = { verdict: null, bound: false };
const env = {
  navigator: nav, location: { origin: "https://get.example", pathname: "/wallet", protocol: "https:" }, state: { wallet: { address: "a1" } },
  localStorage: { getItem: (k) => store[k] ?? null }, LS_PENDING_REF: "ref", LS_PENDING_INVITE: "inv", inviteSeedOk: (s) => /^[0-9a-f]{64}$/.test(s),
  validateAddress: (a) => /^[0-9a-f]{8}$/.test(a), i18: (k) => k, escapeHtml: (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;"),
  $: () => el, show: (id, on) => { el.hidden = !on; }, androidAppSignup: () => /Android/.test(nav.userAgent) && !page.bound,
  phoneQualifies: () => page.verdict, phoneCheckedByApp: () => false, onAndroidPhone: () => true, appBadges: () => "[badge]",
  installRefusedHelp: () => "", appDownloaded: () => false, startAppDownload: (s) => started.push(s),
};
const W = new Function(...Object.keys(env), ["inAppPage", "browserLink", "inAppCard", "appChecksText", "pendingInviteLoad", "offerAppDownload", "renderMineFix"].map(grab).join("\n")
  + "; return { browserLink, renderMineFix, offerAppDownload, appChecksText };")(...Object.values(env));

W.renderMineFix(null);
check("inside another app the browser is the next step, before any press", !el.hidden && el.innerHTML.includes("fix.inAppGo") && !el.innerHTML.includes("fix.androidCheck"), el.innerHTML);
check("...and no app download is offered or started", !el.innerHTML.includes("[badge]") && W.offerAppDownload("android") === false && W.offerAppDownload("android", true) === false && !started.length, started);
check("...the log line says the same", W.appChecksText() === "fix.inAppP");
const link = () => el.innerHTML.match(/href="([^"]+)"/)[1];
check("the button is an intent for this same page", link() === "intent://get.example/wallet#Intent;scheme=https;action=android.intent.action.VIEW;end", link());
check("the plain link is there to copy", el.innerHTML.includes('data-inapp-copy="https://get.example/wallet"'));
store.ref = "deadbeef"; store.inv = JSON.stringify({ seed: "ab".repeat(32) });
check("a pending referral and gift go along", W.browserLink() === "https://get.example/wallet?ref=deadbeef#invite=" + "ab".repeat(32), W.browserLink());
W.renderMineFix(null);
check("...in the button too, before the intent part", link().endsWith("#invite=" + "ab".repeat(32) + "#Intent;scheme=https;action=android.intent.action.VIEW;end"), link());
store.ref = "<script>"; store.inv = "{";
check("a broken note is left behind", W.browserLink() === "https://get.example/wallet");
check("the wallet reads both forms back", src.includes('/^#invite=([0-9a-fA-F]{64})$/') && src.includes('new URLSearchParams(location.search).get("ref")'));
check("the status line and every app offer on the page step aside", grab("renderDeviceStatus").includes('inAppPage() ? "" :') && grab("renderAppUnder").includes("trayShows || inAppPage()") && grab("renderTrayApps").includes("if (inAppPage() || cfgs.some("));
page.verdict = false; W.renderMineFix(null);
check("a phone already refused keeps its own explanation", el.hidden);
page.verdict = null; nav.userAgent = CHROME; W.renderMineFix(null);
check("the phone's browser checks the phone as before", el.innerHTML.includes("fix.androidCheckH") && !el.innerHTML.includes("inApp"), el.innerHTML);
check("...and its download starts", W.offerAppDownload("android") === true && started.length === 1);
const T = JSON.parse(readFileSync(join(ROOT, "static", "i18n", "misc.json"), "utf8")), L = Object.keys(T);
for (const k of ["fix.inAppH", "fix.inAppP", "fix.inAppGo", "fix.inAppAlt"])
  check(`${k}: 17 languages, each its own words`, L.length === 17 && new Set(L.map((l) => T[l][k])).size === 17 && L.every((l) => T[l][k]));
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

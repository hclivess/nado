// A failed Start brings its reason into view, and every desktop download says where the app lives.
// A tester, 2026-12-18: (1) Start collecting failed and the reason sat in the Activity log below the fold, so the press
// looked like it did nothing; (2) NADO Tray opens no window, so a newcomer who ran it saw nothing happen.
// This runs the wallet's OWN log() / startPressed() and appBadges() source (static/interface.js), not a copy.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
process.env.HOME = (await import("node:os")).tmpdir() + "/nado-startlog-" + process.pid;   // rule 4: never the live HOME

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(ROOT, "static/interface.js"), "utf8");
let fails = 0;
const check = (name, ok, detail) => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail))); if (!ok) fails++; };
const slice = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error("not found: " + from); return src.slice(a, b); };

// ---- 1. the scroll: log() + START_ERR_MS + startPressed, run against a stub DOM --------------------------------------
const logSrc = slice("function log(kind, msg) {", "function escapeHtml(");
const mk = () => {
  const scrolled = [];
  const els = { log: { appendChild() {}, scrollTop: 0, scrollHeight: 0 }, logCard: { scrollIntoView: (o) => scrolled.push(o) } };
  const env = { scrolled, state: { wallet: { a: 1 }, pressAt: 0 }, now: 1_000_000 };
  const f = new Function("state", "$", "show", "escapeHtml", "document", "Date",
    logSrc + "; return { log, startPressed, START_ERR_MS };");
  const DateStub = class { toLocaleTimeString() { return "t"; } static now() { return env.now; } };
  env.api = f(env.state, (id) => els[id], () => {}, (s) => String(s), { createElement: () => ({}) }, DateStub);
  return env;
};
{
  const e = mk();
  e.api.log("err", "background failure");
  check("a background error (no press) never scrolls the page", e.scrolled.length === 0, e.scrolled);
  e.api.startPressed(); e.now += 30_000;
  e.api.log("ok", "progress");
  check("progress after a press does not scroll", e.scrolled.length === 0, e.scrolled);
  e.api.log("err", "registration refused");
  check("the first error after a press brings the Activity log into view", e.scrolled.length === 1, e.scrolled);
  e.api.log("err", "second error");
  check("only once per press", e.scrolled.length === 1, e.scrolled);
  e.api.startPressed(); e.now += e.api.START_ERR_MS + 1;
  e.api.log("err", "much later");
  check("an error long after the press is background, not the press's answer", e.scrolled.length === 1, e.scrolled);
  e.state.wallet = null; e.api.startPressed();
  e.api.log("err", "onboarding error");
  check("no wallet yet (onboarding): the log card is not shown, so nothing scrolls", e.scrolled.length === 1, e.scrolled);
}
const press = src.slice(src.indexOf('$("btnMine").onclick'), src.indexOf('$("btnMine").onclick') + 1500);
check("the Start button marks its press before it starts", /startPressed\(\)[\s\S]*startMining\(/.test(press), press.slice(0, 300));

// ---- 2. the tray note: appBadges() for every platform set the wallet shows -----------------------------------------
const badgesSrc = slice("function appBadges(only) {", "// a click on any app link copies");
const TRAY_APPS = [["windows", "Windows", "nado-tray.exe"], ["linux", "Linux", "nado-tray-linux"], ["android", "Android", "nado-app.apk"]];
const badgesOn = (sys) => new Function("phoneQualifies", "androidUpdateLink", "TRAY_APPS", "trayPlatform", "appHref", "osLogo", "escapeHtml", "i18", "TRAY_BASE",
  badgesSrc + "; return appBadges;")(() => true, () => "[older]", TRAY_APPS, () => sys, (f) => "/static/" + f, () => "", (s) => String(s),
  (k, d) => (k === "tray.where" ? "[tray.where]" : d), "/static/");
const badges = badgesOn("windows");
check("a phone is offered today's app, and the update of the app it may already have", badgesOn("android")().includes("/static/nado-app.apk") && badgesOn("android")().includes("[older]") && !badges().includes("[older]"));
check("every computer download says the app lives in the system tray", badges().includes("[tray.where]"));
check("a Windows-only offer says it too", badges(["windows"]).includes("[tray.where]"));
check("the phone-only offer does not (the Android app is an app, not a tray)", !badges(["android"]).includes("[tray.where]"));

// ---- 3. it is said in every language the wallet speaks ---------------------------------------------------------------
const tray = JSON.parse(readFileSync(join(ROOT, "static/i18n/tray.json"), "utf8"));
const langs = ["en", "cs", "es", "pt", "fr", "de", "it", "ru", "zh", "ja", "ko", "ar", "hi", "tr", "id", "vi", "pl"];
const where = (l) => (tray[l] || {})["tray.where"] ?? (tray["tray.where"] || {})[l];
check("tray.where is translated into all 17 languages", langs.every((l) => typeof where(l) === "string" && where(l).length > 20),
  langs.filter((l) => !where(l)));

console.log(fails ? fails + " FAILURES" : "ALL PASS");
process.exit(fails ? 1 : 0);

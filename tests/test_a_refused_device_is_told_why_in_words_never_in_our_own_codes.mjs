// A REFUSED DEVICE IS TOLD WHY IN WORDS (sign-up reports 2026-12-25: a phone with a factory certificate checked itself 16 times
// in 24 minutes, because the line said "attestation failed (batch)" and the help box under it was empty).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
const grab = (n) => { const m = src.match(new RegExp(`^function ${n}\\([\\s\\S]*?^}`, "m")); if (!m) throw new Error("no " + n); return m[0]; };
let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${name}`, ok || got === undefined ? "" : JSON.stringify(got)); if (!ok) fails++; };

const T = JSON.parse(readFileSync(join(ROOT, "static", "i18n", "device.json"), "utf8"));
function lineFor(st, lang) {
  const els = {}; const $ = (id) => (els[id] ||= { textContent: "", className: "" });
  const i18 = (k, en, v = {}) => (((T[lang] || {})[k]) || en).replace(/\{(\w+)\}/g, (_, n) => v[n] ?? "");
  new Function("$", "i18", "st0", "navigator", "onAndroidPhone", `
    const state = { lastMs: null }, P = {}, show = () => {}, renderDeviceCartouche = () => {}, renderMineFix = () => false,
      deviceGuide = () => "", androidAppSignup = () => true, phoneQualifies = () => false, phoneCheckedByApp = () => false,
      readDeviceStatus = () => st0, isWindowsHelloAaguid = () => false, passkeyManagerName = () => "";
    ${grab("deviceHint")}\n${grab("renderDeviceStatus")}\nrenderDeviceStatus();`)(
    $, i18, st, { userAgent: "Mozilla/5.0 (Linux; Android 9; X)", maxTouchPoints: 5 }, () => true);
  return els.mineDevice.textContent;
}
// every reason code the page's own check can set, read from its source so a new one cannot be forgotten
const body = src.slice(src.indexOf("async function attestDevice("), src.indexOf("function buildTransferTx("));
const codes = new Set([...body.matchAll(/st\.reason = (?:keyver >= 100 \? )?"(\w+)"(?: : "(\w+)")?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean));
check("the codes were found in the page", codes.size >= 6 && codes.has("batch") && codes.has("refill"), [...codes]);
for (const code of codes) {
  const bad = Object.keys(T).filter((l) => { const s = lineFor({ ok: false, fmt: "android-key", x5c: 4, reason: code }, l); return s.length < 40 || s.includes(`(${code})`); });
  check(`"${code}" is a sentence in all 17 languages`, !bad.length, bad);
}
const say = lineFor({ ok: false, fmt: "android-key", x5c: 4, reason: "batch" }, "en");
check("a phone that cannot join hears what works, and that checking again changes nothing",
  /works fully on this phone/.test(say) && /TPM 2\.0/.test(say) && /again gives the same answer/.test(say), say);
check("a browser's own error keeps its name", lineFor({ ok: false, fmt: "", reason: "SecurityError: x" }, "en").includes("SecurityError"));

// THE ANSWER IS ANOTHER DEVICE, SO ITS APP COMES FIRST: a refused phone was shown a ringed Android download above that line
const order = (here, verdict) => { const h = new Function("androidUpdateLink", "TRAY_APPS", "trayPlatform", "phoneQualifies", "appHref", "osLogo", "escapeHtml", "i18", "TRAY_BASE",
  grab("appBadges") + "; return appBadges();")(() => "", [["windows", "W", "w"], ["linux", "L", "l"], ["android", "A", "a"]], () => here, () => verdict,
  (f) => f, () => "", String, (k, d) => d, "/"); return [[...h.matchAll(/data-tray="(\w+)"/g)].map((m) => m[1]).join(), /dl-badge mine"[^>]*data-tray="(\w+)"/.exec(h)?.[1] || ""].join("|"); };
check("a refused phone is offered the computer's app first, none ringed", order("android", false) === "windows,linux,android|", order("android", false));
for (const v of [null, true]) check(`a phone whose verdict is ${v} keeps Android first`, order("android", v) === "android,windows,linux|android", order("android", v));
check("a computer is not affected by a phone's verdict", order("linux", false) === "linux,windows,android|linux", order("linux", false));
const seen = new Function(`let q = null, n = 0, _badgesRefused = false; const phoneQualifies = () => q, renderSettingsApp = () => { n++; };
  ${grab("badgesFollowVerdict")}\nreturn [null, false, false, false, true].map((v) => { q = v; badgesFollowVerdict(); return n; });`)();
check("the badges are redrawn when the verdict changes, and only then", seen.join() === "0,1,1,1,2", seen);
check("every drawing of the verdict asks for it", grab("renderDeviceStatus").includes("badgesFollowVerdict()"));
const S = JSON.parse(readFileSync(join(ROOT, "static", "i18n", "settings.json"), "utf8"));
const ends = Object.keys(S).filter((l) => (S[l]["settings.appSub"].match(/[.。।]/g) || []).length > (["ja", "ko"].includes(l) ? 2 : 1) || !S[l]["settings.appSub"].includes("Android"));
check("the note above the badges promises no order, and renewal on Android too, in all 17 languages", Object.keys(S).length === 17 && !ends.length, ends);
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

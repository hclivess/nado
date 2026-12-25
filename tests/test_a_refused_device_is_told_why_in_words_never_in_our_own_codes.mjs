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
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

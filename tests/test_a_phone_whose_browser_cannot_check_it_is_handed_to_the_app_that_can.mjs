// A phone whose browser cannot check it is handed to the app that can (static/interface.js phoneCheckedByApp, renderMineFix,
// renderDeviceStatus, computeRegisterTx, attestDevice).
//
// 2026-12-25, sign-up reports: one visitor on an Android phone pressed Start five times in fifteen minutes. The browser has
// no platform authenticator, so no press could ever check the phone, and the page answered each one with "press Start to
// check this phone". The NADO app reads the chip itself. This runs the REAL functions.
// Run: node tests/test_a_phone_whose_browser_cannot_check_it_is_handed_to_the_app_that_can.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
let fails = 0;
const check = (name, ok, detail = "") => {
  console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail)));
  if (!ok) fails++;
};
function grab(name) {
  let at = src.indexOf("function " + name + "(");
  if (at < 0) throw new Error("no function " + name);
  let i = src.indexOf("{", at), depth = 0;
  if (src.slice(at - 6, at) === "async ") at -= 6;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error("unbalanced " + name);
}

const els = {}, logs = [], reports = [];
const $ = (id) => (els[id] = els[id] || { innerHTML: "", textContent: "", className: "", hidden: true });
const state = { wallet: { address: "a1" }, latest: 900000, lastMs: { registered_present: false }, devbind: null };
const page = { phone: true, webauthn: true, platform: true, create: null };
const env = {
  state, $, P: { ANDROID_APP_SIGNUP_HEIGHT: 720000 }, log: (k, m) => logs.push([k, m]), i18: (k) => k, escapeHtml: (s) => s,
  show: (id, on) => { $(id).hidden = !on; }, onAndroidPhone: () => page.phone, passkeyRetired: () => false,
  reportSignup: (stage, reason) => reports.push([stage, reason]), renderDeviceCartouche: () => {}, appBadges: (l) => "[badge " + l + "]",
  deviceHint: () => "hint", deviceGuide: () => "", bindDeviceName: (x) => x, relayBase: () => "", location: { hostname: "h" },
  localStorage: { getItem: () => null, setItem: () => {} }, rememberCredentialId: () => {}, fetch: async () => { throw new Error("no relay"); },
  blake2bHash: () => "ab".repeat(32), CHAIN_ID: "c",
  crypto: { getRandomValues: (x) => x },
  navigator: { userAgent: "Mozilla/5.0 (Linux; Android 10; K) Mobile", maxTouchPoints: 5, credentials: { create: async () => { throw page.create; } } },
  window: {},
};
Object.defineProperty(env.window, "PublicKeyCredential", { get: () => (page.webauthn ? PKC : undefined) });
const PKC = { isUserVerifyingPlatformAuthenticatorAvailable: async () => page.platform };
env.PublicKeyCredential = PKC;
const W = new Function(...Object.keys(env), "let _deviceVerdict = null; const LS_DEVICE_STATUS_BASE = 'x';" +
  ["readDeviceStatus", "writeDeviceStatus", "deviceStatusKey", "androidAppSignup", "phoneQualifies", "phoneCheckedByApp", "appChecksText",
   "platformAttestVerdict", "createAttestedCredential", "attestDevice", "setDeviceStatus", "renderDeviceStatus", "renderMineFix"].map(grab).join("\n") +
  "; return { attestDevice, phoneCheckedByApp, phoneQualifies, renderDeviceStatus, writeDeviceStatus };")(...Object.values(env));

let n = 0;
async function press(set) {
  Object.assign(page, { phone: true, webauthn: true, platform: true, create: null }, set);
  state.wallet.address = "w" + ++n; logs.length = reports.length = 0;      // a new account: nothing remembered
  W.renderDeviceStatus();
  const before = $("mineFix").innerHTML;
  const device = await W.attestDevice(state.wallet.address, "00".repeat(32), 900100);
  return { before, device, card: $("mineFix").innerHTML, hidden: $("mineFix").hidden, line: $("mineDevice").textContent, logs: [...logs], reports: [...reports] };
}
const err = (name) => Object.assign(new Error("said by the browser"), { name });

for (const [what, set, reason] of [
  ["a browser with no platform authenticator", { platform: false }, /^unsupported$/],
  ["a browser with no WebAuthn at all (an in-app page)", { webauthn: false }, /^unsupported$/],
  ["a browser whose credential manager fails", { create: err("NotReadableError") }, /^NotReadableError/],
]) {
  const r = await press(set);
  check(`${what}: the check is offered before the first press`, r.before.includes("fix.androidCheckH") && !r.before.includes("[badge"), r.before);
  check(`${what}: after it the app is offered, and why`, r.device === null && !r.hidden && r.card.includes("[badge android]") && r.card.includes("fix.androidNoCheck"), r.card);
  check(`${what}: nothing asks for Start again`, !r.card.includes("fix.androidCheck") && r.line === "device.appSignupLine", r.line);
  check(`${what}: the log says the same, not in red`, r.logs.length === 1 && r.logs[0].join() === "info,fix.androidNoCheck", r.logs);
  check(`${what}: reported once, with its reason`, r.reports.length === 1 && reason.test(r.reports[0][1]), r.reports);
}
const c = await press({ create: err("NotAllowedError") });
check("a cancelled prompt is asked again, no download", c.card.includes("fix.androidCheckH") && !c.card.includes("[badge"), c.card);
check("a cancelled prompt keeps its own line in the log", c.logs[0][0] === "warn" && c.logs[0][1].startsWith("device.attestSkipped"), c.logs);
for (const reason of ["batch", "expired", "unlocked", "unbindable", "none"]) {
  state.wallet.address = "r" + reason;
  W.writeDeviceStatus({ ok: false, fmt: "android-key", reason });
  check(`a phone the check refused (${reason}) is not handed on`, !W.phoneCheckedByApp() && W.phoneQualifies() === false);
}
const pc = await press({ phone: false, platform: false });
check("a computer keeps its own path", !pc.card.includes("fix.android") && pc.logs[0][0] === "err", pc);

const reg = grab("computeRegisterTx");
const hand = reg.indexOf('if (androidAppSignup() && phoneCheckedByApp()) throw new NeedsApp("android");');
check("the press itself goes on to the app, after the wait for a certificate and before the refusal",
  hand > reg.indexOf('"PhoneRefilling"') && hand < reg.indexOf('i18("device.required"'), hand);

const T = JSON.parse(readFileSync(join(ROOT, "static", "i18n", "misc.json"), "utf8"));
const langs = Object.keys(T), said = new Set(langs.map((l) => T[l]["fix.androidNoCheck"]));
check("each of the 17 languages says it in its own words", langs.length === 17 && said.size === 17 && [...said].every((s) => s && s.includes("NADO") && !s.includes("{")), said.size);

console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

// A phone waiting for its certificate is told to try again, not that it can never join (static/interface.js
// androidKeyVersion / deviceHint / phoneQualifies / readDeviceStatus).
//
// 2026-12-23: a player's phone was refused "only sometimes", with "use another phone, an update does not change this".
// Android answers with the factory certificate while it holds no remotely provisioned one, and with a provisioned one
// minutes later. The statement itself says which phones can do that: attestation version 100 (KeyMint) and up.
// This runs the REAL functions:
//   1. the version is read out of a statement, with and without the "critical" flag, and garbage reads as 0, never throws;
//   2. the pre-flight splits the two cases on that version, at 100;
//   3. a waiting phone is told to try again and is not marked as one that cannot join; an old phone still is;
//   4. the verdict survives a browser that stores nothing, and never leaks to another address;
//   5. every language has the sentence and names the phone's way out.
// Run: node tests/test_a_phone_waiting_for_its_certificate_is_told_to_try_again_not_that_it_can_never_join.mjs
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
  const at = src.indexOf("function " + name + "(");
  if (at < 0) throw new Error("no function " + name);
  let i = src.indexOf("{", at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error("unbalanced " + name);
}
const state = { wallet: { address: "a1" } };
let store = {}, broken = false;
const localStorage = { getItem: (k) => { if (broken) throw new Error("denied"); return k in store ? store[k] : null; },
                       setItem: (k, v) => { if (broken) throw new Error("quota"); store[k] = v; } };
const W = new Function("state", "localStorage", "navigator", "i18", "onAndroidPhone",
  "let _deviceVerdict = null; const LS_DEVICE_STATUS_BASE = 'nado_device_status';" +
  ["androidKeyVersion", "deviceHint", "phoneQualifies", "readDeviceStatus", "writeDeviceStatus", "deviceStatusKey"].map(grab).join("\n") +
  "; return { androidKeyVersion, deviceHint, phoneQualifies, readDeviceStatus, writeDeviceStatus };")(
  state, localStorage, { userAgent: "Mozilla/5.0 (Linux; Android 16)", maxTouchPoints: 5 }, (k) => k, () => true);

const OID = [6, 10, 43, 6, 1, 4, 1, 214, 121, 2, 1, 17];
const ext = (ver, critical, long) => {
  const body = [2, ver.length, ...ver, 10, 1, 1], pad = new Array(long ? 200 : 0).fill(0);
  const seq = long ? [48, 129, body.length + pad.length, ...body, ...pad] : [48, body.length, ...body];
  return new Uint8Array([9, 9, 6, 10, 43, ...OID, ...(critical ? [1, 1, 255] : []),
                         ...(long ? [4, 129, seq.length] : [4, seq.length]), ...seq, 7]).buffer;
};
for (const [name, bytes, want] of [["Keymaster 4 (3)", [3], 3], ["KeyMint 1 (100)", [100], 100], ["KeyMint 3 (300)", [1, 44], 300]])
  for (const crit of [false, true]) for (const long of [false, true])
    check(`version of ${name}${crit ? ", critical" : ""}${long ? ", long form" : ""}`, W.androidKeyVersion(ext(bytes, crit, long)) === want,
          W.androidKeyVersion(ext(bytes, crit, long)));
const whole = new Uint8Array(ext([1, 44], true, true));
let threw = 0, wrong = 0;
for (let n = 0; n < 40; n++) {
  try { const v = W.androidKeyVersion(whole.slice(0, n).buffer); if (v !== 0 && v !== 300) wrong++; } catch (e) { threw++; }
}
check("a statement cut short reads as 0 or whole, and never throws", !threw && !wrong, { threw, wrong });
check("no key description reads as 0", W.androidKeyVersion(new Uint8Array(500).buffer) === 0);

check("the pre-flight splits on version 100",
  /keyver = [^;]*androidKeyVersion\(cred\.response\.attestationObject\)/.test(src) && /st\.reason = keyver >= 100 \? "refill" : "batch";/.test(src));

const verdict = (reason) => ({ ok: false, fmt: "android-key", x5c: 4, reason });
W.writeDeviceStatus(verdict("refill"));
check("a waiting phone gets the try-again sentence", W.deviceHint(W.readDeviceStatus()) === "device.hint.refill", W.deviceHint(W.readDeviceStatus()));
check("a waiting phone is not marked as unable to join", W.phoneQualifies() === null, W.phoneQualifies());
W.writeDeviceStatus(verdict("batch"));
check("an old phone keeps the permanent sentence", W.deviceHint(W.readDeviceStatus()) === "device.hint.batch");
check("an old phone is still marked as unable to join", W.phoneQualifies() === false, W.phoneQualifies());

store = {}; broken = true;
W.writeDeviceStatus(verdict("refill"));
check("a browser that stores nothing still gives the reason", (W.readDeviceStatus() || {}).reason === "refill", W.readDeviceStatus());
state.wallet.address = "b2";
check("another address does not inherit it", W.readDeviceStatus() === null, W.readDeviceStatus());

const T = JSON.parse(readFileSync(join(ROOT, "static", "i18n", "device.json"), "utf8"));
const langs = Object.keys(T);
check("17 languages", langs.length === 17, langs.length);
const bad = langs.filter((l) => { const s = T[l]["device.hint.refill"] || ""; return !s.includes("Googl") || !s.includes("Android") || s === T[l]["device.hint.batch"]; });
check("every language says Android fetches a new certificate from Google", !bad.length, bad);

// both renewals (the page's own and the button) leave the refill to the one line attestDevice() wrote
const page = readFileSync(join(ROOT, "static", "interface.js"), "utf8").split("\n");
const lines = page.flatMap((l, i) => l.includes('i18("log.leaseError"') ? [i] : []);
check("neither renewal calls the wait an error after saying it once",
  lines.length === 2 && lines.every((i) => page.slice(i - 4, i + 1).join("\n").includes('"PhoneRefilling"')), lines);

console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);

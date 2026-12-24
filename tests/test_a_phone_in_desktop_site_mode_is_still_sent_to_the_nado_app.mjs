// A PHONE IS KNOWN BY ITS CHIP, NOT BY ITS USER AGENT (2026-12-18). Chrome's "Desktop site" mode sends an X11 Linux UA;
// the wallet asked the UA "Android?", got no, and submitted the passkey sign-up every node refuses — three times in an hour
// from one Galaxy S23 — and offered the Linux download instead of the APK. This pins:
//   1. a desktop-site UA whose Start check stored an "android-key" verdict is routed to the NADO app (androidAppSignup)
//      and offered the APK (trayPlatform);
//   2. a real Linux PC (no android-key verdict) is not mistaken for a phone;
//   3. a phone UA keeps working as before, and a phone already bound for life is still not sent to the app;
//   4. no bare `/Android/i.test` remains outside onAndroidPhone() (the INVARIANT in interface.js).
// Pure wallet logic: no node import, no network, nothing written outside this process.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, "..", "static", "interface.js"), "utf8");

function fn(name) {
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`${name} not found in interface.js`);
  let d = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") d++;
    else if (src[k] === "}" && --d === 0) return src.slice(i, k + 1);
  }
  throw new Error(`${name}: unbalanced`);
}

const DESKTOP_SITE = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36";

function run(ua, verdict, devbind) {
  const store = {};
  if (verdict) store.k = JSON.stringify(verdict);
  const ctx = {
    navigator: { userAgent: ua },
    localStorage: { getItem: (k) => store[k] ?? null },
    deviceStatusKey: () => "k", _deviceVerdict: null,
    P: { ANDROID_APP_SIGNUP_HEIGHT: 720000 },
    state: { latest: 740000, devbind: devbind || null, hwDevice: null },
  };
  vm.createContext(ctx);
  vm.runInContext([fn("readDeviceStatus"), fn("onAndroidPhone"), fn("passkeyRetired"), fn("androidAppSignup"), fn("trayPlatform")].join("\n")
    + "\n;globalThis.out = { app: androidAppSignup(), dl: trayPlatform() };", ctx);
  return ctx.out;
}

let fails = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${JSON.stringify(got)}${ok ? "" : " want " + JSON.stringify(want)}`);
};

const phoneVerdict = { ok: true, fmt: "android-key", reason: "ok" };
check("desktop-site phone with an android-key verdict -> the app, the APK",
      run(DESKTOP_SITE, phoneVerdict), { app: true, dl: "android" });
check("desktop-site phone REFUSED (batch) is still a phone -> APK offer path, app gate on",
      run(DESKTOP_SITE, { ok: false, fmt: "android-key", reason: "batch" }), { app: true, dl: "android" });
check("a real Linux PC (TPM verdict) is not a phone",
      run(DESKTOP_SITE, { ok: true, fmt: "tpm", reason: "ok" }), { app: false, dl: "linux" });
check("a real Linux PC before any check is not a phone", run(DESKTOP_SITE, null), { app: false, dl: "linux" });
check("a phone UA is a phone, as before", run(PHONE, null), { app: true, dl: "android" });
check("a phone bound for life renews with no prompt (not sent to the app)",
      run(DESKTOP_SITE, phoneVerdict, { cls: "android-key" }), { app: false, dl: "android" });

const bare = src.split("\n").filter((l) => /\/Android\/i\.test/.test(l));
check("one bare Android UA test left, inside onAndroidPhone()", bare.length === 1 && fn("onAndroidPhone").includes(bare[0].trim()), true);

if (fails) { console.log(`${fails} failed`); process.exit(1); }
console.log("all passed");

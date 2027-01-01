// AN OUTDATED NADO APP IS TOLD TO UPDATE, NEVER TO "OPEN ALLOW AGAIN" (sign-up reports 2026-12-23/26: one phone, the same
// refusal on two days). A new link from the same app is refused the same way, so the card has to name the change:
//   1. the node's own two refusals (ops/device_attest.py) are the ones the wallet recognises;
//   2. an old app: the card's button becomes the update, and pressing it downloads, also when the app was downloaded before;
//   3. a work profile: the card says to open the app in the main profile;
//   4. any other refusal keeps "open Allow again";
//   5. the first signing key's app on a phone it cannot sign up: remove it and get today's, never "just registered, wait a few
//      minutes" (users' report 2027-01-01: the refusal carries the words "already registered").
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "static", "interface.js"), "utf8");
const node = readFileSync(join(root, "ops", "device_attest.py"), "utf8");
const fn = (head) => { const a = src.indexOf(head), b = src.indexOf("\n}\n", a); if (a < 0) throw new Error("not found: " + head); return src.slice(a, b + 3); };
const line = (head) => { const a = src.indexOf(head); if (a < 0) throw new Error("not found: " + head); return src.slice(a, src.indexOf("\n", a) + 1); };
let fails = 0;
const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail))); };

// the messages as the node writes them, taken from its source (adjacent string pieces joined)
const said = [...node.matchAll(/raise ValueError\(((?:\s*f?"[^"\n]*")+)\)/g)].map((m) => [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]).join(""));
const OLD = said.find((m) => m.startsWith("this NADO app is older")), PROFILE = said.find((m) => m.includes("main profile"));
check("the node still refuses an old app and a work profile in words", !!OLD && !!PROFILE, said.length);

const tx = readFileSync(join(root, "ops", "transaction_ops.py"), "utf8");
const at = tx.indexOf('"register: this version of the NADO app');
const REPLACE = at < 0 ? "" : [...tx.slice(at, tx.indexOf("if block_height", at)).matchAll(/"([^"]*)"/g)].map((x) => x[1]).join("").replace(/^register: /, "");
const ta = tx.indexOf('"sender already recerted'), LANDED = ta < 0 ? "" : tx.slice(ta + 1, tx.indexOf('"', ta + 1));
check("the node still refuses the first app's sign-up, and a second register in one epoch, in words", /already registered — remove it/.test(REPLACE) && !!LANDED, [REPLACE, LANDED]);

async function press(answer, times = 1, devbind) {
  const el = {}, $ = (id) => (el[id] ||= {});
  const downloads = [], reports = [];
  const state = { latest: 990, devbind, devbindFor: "me", wallet: { address: "me" }, renewOffer: { addr: "me", phone: { mb: 1080 }, funds: 0 } };
  const names = ["state", "$", "show", "i18", "log", "escapeHtml", "renewOfferValid", "renewOfferLive", "getLatestBlock", "nowSeconds", "buildRegisterTx",
    "submitTransaction", "reportSignup", "POSW_TARGET_MARGIN", "renewerChangeFeeCap", "renewersSet", "appDownloaded", "startAppDownload"];
  const go = new Function(...names, line("const REG_PENDING_RE") + line("const REG_LANDED_RE") + line("const APP_OLD_RE") + line("const APP_REPLACE_RE") + line("const APP_PROFILE_RE") + "const ANDROID_FIRST_APP = 'first.apk';\n"
    + line("function pendingLandsBy(") + "const inAppPage = () => false;\n" + fn("function offerAppDownload(") + fn("async function renewPhoneBind(") + fn("function renewOfferBusy(") + fn("function renewOfferIdle(")
    + fn("async function renewOfferAllow(") + "return renewOfferAllow;")(
    state, $, () => {}, (k, d) => d, () => {}, (x) => x, () => true, () => true, async () => ({ block_number: 1000 }), () => 0, async () => ({ txid: "t" }),
    async () => ({ data: { result: false, message: "Could not merge remote transaction: register: " + answer } }),
    (s, m) => reports.push(m), 90, () => 10, async () => false, () => true, (sys, file) => downloads.push(file ? sys + ":" + file : sys));
  for (let i = 0; i < times; i++) await go();
  return { note: el.renewOfferNote.textContent, button: el.btnRenewAllow.textContent, disabled: el.btnRenewAllow.disabled, downloads, reports };
}
let r = await press(OLD);
check("an old app: the card says to update, and its button is the update", /needs a newer NADO app/.test(r.note) && r.button === "Update the NADO app" && !r.disabled, r);
check("... nothing downloads before the button is pressed, and the refusal is reported", r.downloads.length === 0 && r.reports.length === 1, r);
r = await press(OLD, 2);
check("... pressing it downloads though this browser had the app before, and sends no refused registration again", r.downloads.join() === "android" && r.reports.length === 1, r);
r = await press(OLD, 2, { cls: "android-key" });
check("... a phone identity updates from its own build's file: a phone refuses an update signed with another key", r.downloads.join() === "android:first.apk", r);
r = await press(PROFILE);
check("a work profile: the card names the main profile, and offers no update", /main profile/.test(r.note) && r.button === "Try again" && r.downloads.length === 0, r);
r = await press("this phone's bootloader is unlocked");
check("another refusal keeps its own answer", /open Allow again/.test(r.note) && r.button === "Try again", r);
r = await press(REPLACE);
check("the first app on a phone it cannot sign up: remove it and install the current one, not a wait", /Remove it, install the current one/.test(r.note) && !/just registered/.test(r.note)
  && r.button === "Get the current NADO app" && r.reports.length === 1, r);
r = await press(REPLACE, 2, { cls: "android-key" });
check("... its button downloads today's app, also for a phone identity, and sends no refused registration again", r.downloads.join() === "android" && r.reports.length === 1, r);
r = await press(LANDED);
check("a second register in one epoch still reads as in, and is no failure", /has just registered/.test(r.note) && r.reports.length === 0, r);
console.log(fails ? `${fails} failed` : "ALL PASS");
process.exit(fails ? 1 : 0);

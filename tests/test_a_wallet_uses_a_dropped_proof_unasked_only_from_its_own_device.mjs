// A wallet uses a dropped proof unasked only from its own device (static/interface.js dropDeviceKey / dropIsOwnDevice /
// pickDrop; the node's twin is tests/test_a_dropped_proof_renews_an_identity_only_from_its_own_device.py).
//
// 2026-12-18 review: the relay keeps a statement after checking it was made FOR this address, not BY the owner's device,
// and any device can make one. The wallet built a register around the newest drop on its renewal timer and on the
// registration page, so a stranger's proof rebound the account onto the stranger's device. This runs the REAL functions:
//   1. the account's own device (its devbind.handle) is used without a question, even on the timer;
//   2. on the timer (no tap) another device's proof is never used and nothing is asked;
//   3. with a tap the owner is asked, the question names the device, a yes uses it, a no is remembered;
//   4. a chip's handle is read from the statement, so a relay that labels a stranger's chip with the owner's handle
//      gains nothing; a WebAuthn statement's handle is the relay's devkey;
//   5. both pickup paths choose through pickDrop and neither takes the newest drop blindly;
//   6. only the HOME relay's devkey counts: a failover relay's label on a stranger's statement is never "own";
//   7. ...and only the HOME relay's handle: the handle a drop is compared with is read from home when choosing, never from
//      the polled account a failover relay may have answered, and an unreadable home means no handle (the owner is asked).
// Run: node tests/test_a_wallet_uses_a_dropped_proof_unasked_only_from_its_own_device.mjs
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
const state = {};
const HOME = "https://get.nadochain.com";
const W = new Function("state", "i18", "homeRelay",
  "const HOME_DROPS = new WeakSet();\n" +
  ["markDropSource", "dropDeviceKey", "dropIsOwnDevice", "pickDrop"].map(grab).join("\n") +
  "\nreturn { markDropSource, dropDeviceKey, dropIsOwnDevice, pickDrop };")(
  state, (k, en, v) => en.replace(/\{(\w+)\}/g, (_, n) => (v && n in v ? v[n] : "{" + n + "}")), () => HOME);
const home = (...ds) => { W.markDropSource(HOME + "/", ds); return ds.length === 1 ? ds[0] : ds; };   // fetched from home

const OWN = "1".repeat(64), OTHER = "2".repeat(64);
const chip = (ek, mb, devkey) => ({ max_block: mb, devkey, device: { ek, id: "e".repeat(16), certinfo: "aa", sig: "bb" } });
const handle = "ek:" + OWN;
const asked = [];
const say = (ans) => (q) => { asked.push(q); return ans; };

const own = home(chip(OWN, 900)), stranger = home(chip(OTHER, 901));
check("1. the account's own device is used without a question, even on the timer",
  W.pickDrop([stranger, own], handle, false, say(true)) === own && asked.length === 0);
check("2. on the timer another device's proof is never used and nothing is asked",
  W.pickDrop([stranger], handle, false, say(true)) === null && asked.length === 0);
check("3. with a tap the owner is asked and a yes uses it", W.pickDrop([stranger], handle, true, say(true)) === stranger);
check("3. ...the question names the device", asked.length === 1 && asked[0].includes(("ek:" + OTHER).slice(0, 28)), asked);
asked.length = 0;
const s2 = home(chip(OTHER, 950));
check("3. a no leaves it unused", W.pickDrop([s2], handle, true, say(false)) === null && asked.length === 1);
check("3. ...and is remembered: the same proof is not asked about again",
  W.pickDrop([s2], handle, true, say(true)) === null && asked.length === 1, asked);
const liar = home(chip(OTHER, 960, handle));   // a relay labels a stranger's chip with the owner's handle
check("4. a chip's handle is read from the statement, not from the relay's label",
  W.dropDeviceKey(liar) === "ek:" + OTHER && !W.dropIsOwnDevice(liar, handle));
const wa = home({ max_block: 970, devkey: "android-key:abc", device: { att: "x", cdj: "y", rp: "z" } });
check("4. a WebAuthn statement's handle is the home relay's devkey", W.dropIsOwnDevice(wa, "android-key:abc")
  && !W.dropIsOwnDevice(home({ ...wa, devkey: undefined }), "android-key:abc"));
check("4. a phone moving to its phone-id key is still its own: the relay names the certificate key too",
  W.dropIsOwnDevice(home({ ...wa, devkey: "android-key:phoneid", devkeys: ["android-key:phoneid", "android-key:abc"] }), "android-key:abc"));
check("4. ...but a chip is only ever its own handle, whatever the relay lists",
  !W.dropIsOwnDevice(home({ ...liar, devkeys: ["ek:" + OTHER, handle] }), handle));
// 6. a FAILOVER relay (adopted on its own word when home is down) could label a stranger's real phone statement with
// this account's handle: its word is not evidence, so such a drop is never "own" and never used unasked
asked.length = 0;
const failover = { max_block: 980, devkey: "android-key:abc", device: { att: "x", cdj: "y", rp: "z" } };
W.markDropSource("https://evil.example", [failover]);
check("6. a drop from a failover relay labelled with the owner's handle is not the own device",
  !W.dropIsOwnDevice(failover, "android-key:abc"));
check("6. ...so the timer never uses it and asks nothing", W.pickDrop([failover], "android-key:abc", false, say(true)) === null
  && asked.length === 0);
check("6. ...and with a tap the owner is asked first", W.pickDrop([failover], "android-key:abc", true, say(true)) === failover
  && asked.length === 1);
const pathsMark = src.split("markDropSource(base, live)").length - 1;
check("6. both pickup paths mark where their drops came from", pathsMark === 2, pathsMark);
check("1. an account with no device yet never matches, so a first registration asks",
  !W.dropIsOwnDevice(own, null) && !W.dropIsOwnDevice(own, ""));

const pickups = src.split("/node_attest_pickup").length - 1;
check("5. the wallet has exactly the two known pickup paths", pickups === 2, pickups);
const renewal = grab("computeRegisterTx");
check("5. the renewal path chooses through pickDrop, and never asks on the timer without a tap",
  /pickDrop\(drops, await homeDevHandle\(\),\s*!\(opts && opts\.noPrompt\) \|\| state\.tapArmed/.test(renewal));
check("5. neither path takes the newest drop blindly",
  !/const fresh = drops\[0\]/.test(src) && !/const fresh = live\[0\]/.test(src) && /pickDrop\(live, await homeDevHandle\(\)/.test(src));

// 7. the handle is home's word too. A failover relay answered the poll while home was down and set state.devbind.handle to
// a stranger's device key; home came back, the stranger's genuine drop was fetched from home, matched, and was signed unasked.
const calls = [...src.matchAll(/(function )?pickDrop\((\w+), ([^,]+),/g)].filter((m) => !m[1]).map((m) => m[3]);
check("7. every pickDrop call takes its handle from homeDevHandle(), none from the polled state",
  calls.length === 2 && calls.every((h) => h === "await homeDevHandle()"), calls);
const hd = grab("homeDevHandle");
check("7. homeDevHandle reads the HOME relay, never relayBase() or the cached view",
  /homeRelay\(\) \+ "\/get_account/.test(hd) && !/relayBase|getAccount|viewFresh|state\.devbind/.test(hd), hd);
const mk = (fetchImpl) => new Function("state", "homeRelay", "fetchWithTimeout", "async " + hd + "\nreturn homeDevHandle;")(
  { wallet: { address: "ndoA" } }, () => HOME, fetchImpl);
const seenUrls = [];
const okFetch = async (url) => { seenUrls.push(url); return { ok: true, json: async () => ({ devbind: { handle: "ek:" + OWN } }) }; };
check("7. home's handle is used when home answers", (await mk(okFetch)()) === "ek:" + OWN && seenUrls[0].startsWith(HOME + "/get_account"));
check("7. home unreachable -> no handle, so nothing is used unasked",
  (await mk(async () => { throw new Error("down"); })()) === null);
check("7. home answering an error -> no handle", (await mk(async () => ({ ok: false, json: async () => ({}) }))()) === null);
const strangerOnHome = home(chip(OTHER, 990));
check("7. with no home handle, a stranger's home drop is not used on the timer",
  W.pickDrop([strangerOnHome], null, false, say(true)) === null);

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);

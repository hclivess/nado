/*
 * A swap page never settles before a lock is claimed. settle() writes the secret's limbs on NADO, so it may only repeat
 * a reveal: until the NADO HTLC or the foreign lock has been claimed, the secret is the maker's only protection, and
 * publishing it lets the other side take the maker's lock without ever paying.
 *
 * The autopilot used to settle on `S.nado !== "open"`, and a filled order with no NADO lock bound probes as nado
 * "none" — so a BID maker's page sent settle(s) at the fill, before the taker locked anything (found by the headless
 * walk of #235 on 2026-12-15, when the page left for the wallet to sign a settle nobody asked for; no live order was hit).
 * Pinned:
 *   - secretPublic is true only for a claimed NADO lock or a claimed foreign lock — never for none / open / funded /
 *     refunded / short;
 *   - the autopilot, the row's Settle button and the Settle action all go through it, and the old condition is gone.
 * Run: node tests/test_a_swap_page_never_settles_before_a_lock_is_claimed.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "dex.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const src = (js.match(/const secretPublic = (\(S\) => [^\n]*);/) || [])[1];
ok(!!src, "dex.js defines secretPublic");
const secretPublic = src ? (0, eval)(src) : () => true;
const states = ["none", "open", "funded", "claimed", "refunded", "short", "expired"];
const bad = [];
for (const nado of states) for (const foreign of states) {
  const want = nado === "claimed" || foreign === "claimed";
  if (secretPublic({ nado, foreign, secret: "5e".repeat(32) }) !== want) bad.push(nado + "/" + foreign);
}
ok(!bad.length, `the secret counts as public only once a lock was claimed ${bad.slice(0, 6)}`);
ok(secretPublic({ nado: "none", foreign: "none" }) === false, "a filled order with no NADO lock bound (nado \"none\") is not settled — the case that was");
ok(secretPublic(undefined) === false && secretPublic(null) === false, "a swap not probed yet is not settled");

ok(!/S\.nado !== "open" && !autoRecently/.test(js), "the autopilot's old \"anything but open\" condition is gone");
ok(/if \(od\.st === 2 && S\.secret && secretPublic\(S\) && !autoRecently\("settle:"/.test(js), "the autopilot settles only once the secret is public");
ok(/if \(od\.st === 2 && !expired && settler && secretPublic\(SWAP\[od\.o\]\)\) acts\.push\(`<button class="primary" data-otc="settle"/.test(js), "the row offers Settle only once the secret is public");
const act = (js.match(/if \(what === "settle"\) \{[\s\S]*?\n  \}\n/) || [""])[0];
ok(/if \(!secretPublic\(await probeSwap\(od\)\)\) return alertBar\(LT\("settleEarly"/.test(act) && act.indexOf("secretPublic") < act.indexOf('dapp.call("settle"'),
  "the Settle action probes afresh and refuses, with a reason, before it signs anything");
ok((js.match(/dapp\.call\("settle"/g) || []).length === 2, "no third path sends settle");

const T = JSON.parse(readFileSync(join(ROOT, "static", "i18n_games", "dex.json"), "utf8"));
ok(Object.keys(T).length === 17 && Object.values(T).every((k) => typeof k["dex.settleEarly"] === "string" && k["dex.settleEarly"].length > 20), "the refusal speaks all 17 languages");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

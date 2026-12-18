/* A wallet that has not read the tip yet lets every scheme mine and register (static/interface.js sigEverywhereLive).
 *
 * 2026-12-18: a tester's chip enrolment finished, the tray said "approve once in the wallet", and the refreshed wallet
 * told the SLH-DSA-128f Main account that mining needs ML-DSA-44, then refused the registration. Every scheme mines and
 * registers since SIG_EVERYWHERE_HEIGHT (CLAUDE.md rule 12); the wallet just had not read /status yet (state.latest
 * null) and took "unknown" for "below the gate". Pinned here, on the wallet's own functions:
 *   1. tip unknown -> every scheme mines and registers (ml44Only false, ml44OnlyKinds = legacy_claim only);
 *   2. tip at/above the gate -> the same;
 *   3. tip below the gate -> the old ML-DSA-44-only list still applies (history keeps its rule);
 *   4. an ML-DSA-44 account is never stopped, whatever the tip.
 * Run: node tests/test_a_wallet_that_has_not_read_the_tip_yet_lets_every_scheme_mine_and_register.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
function fn(name) {
  const a = js.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (a < 0) throw new Error("no function " + name);
  let i = js.indexOf("{", js.indexOf(")", a)), d = 0;
  for (; i < js.length; i++) { if (js[i] === "{") d++; else if (js[i] === "}" && --d === 0) break; }
  return js.slice(a + 1, i + 1);
}
const GATE = 570420;
const P = { SIG_EVERYWHERE_HEIGHT: GATE, SIG_ML44_ONLY_AFTER: ["legacy_claim"], SIG_ML44_ONLY_RECIPIENTS: ["bond", "register", "attest", "msgkey"] };
const make = new Function("P", "state", "schemeOf", "SIG_ML44", "SIG_NAMES", "log", "i18",
  fn("sigEverywhereLive") + "\n" + fn("ml44OnlyKinds") + "\n" + fn("ml44Only") + "\nreturn { sigEverywhereLive, ml44OnlyKinds, ml44Only };");
const run = (latest) => {
  const warned = [];
  const f = make(P, { latest }, (w) => (w && w.alg) || "mldsa44", "mldsa44", { slhdsa128f: "SLH-DSA-128f" },
    (lvl, m) => warned.push(m), (k, d) => d);
  return { f, warned };
};
const slh = { alg: "slhdsa128f" }, ml44 = {};

for (const [label, latest] of [["the tip is not read yet (null)", null], ["the tip is unset (undefined)", undefined], ["the tip is past the gate", GATE + 170000], ["the tip is at the gate", GATE]]) {
  const { f, warned } = run(latest);
  check(`${label}: an SLH-DSA-128f account may mine`, f.ml44Only(slh, "Mining") === false && warned.length === 0, warned.join(" | "));
  check(`${label}: a register is not on the ML-DSA-44-only list`, !f.ml44OnlyKinds().includes("register"), JSON.stringify(f.ml44OnlyKinds()));
}
{
  const { f, warned } = run(GATE - 1);
  check("below the gate: the old rule still applies (an SLH-DSA-128f account is told to use ML-DSA-44)", f.ml44Only(slh, "Mining") === true && warned.length === 1);
  check("below the gate: register is ML-DSA-44-only", f.ml44OnlyKinds().includes("register"));
}
for (const latest of [null, GATE - 1, GATE + 1]) check(`an ML-DSA-44 account is never stopped (tip ${latest})`, run(latest).f.ml44Only(ml44, "Mining") === false);

console.log(fails ? `\nFAILED: ${fails}` : "\nALL PASS — a wallet that has not read the tip yet lets every scheme mine and register");
process.exit(fails ? 1 : 0);

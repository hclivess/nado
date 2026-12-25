/* A game record carried across the reroll is shown as the contract paid it, never redrawn as another result (G6;
 * doc/stwo/g5-carry.md 2c "History displays recompute from stored seeds").
 *
 * Some pages RECOMPUTE a finished game's fight or board from stored seeds or block heights through the VM hash. A
 * record carried to gen 29 was played under gen 28's hash on the OLD chain's blocks: its heights name other blocks here
 * (or none yet), so a recompute draws something else — a fight the loser wins, a board that was never dealt.
 * No record says which generation made it, so every page follows ONE rule: a recompute is shown only when it reaches
 * the stored result exactly; otherwise the stored result stands alone. A record made on THIS chain always recomputes
 * to its own result, so nothing changes for it.
 *
 * The pages' own code is RUN (extracted from static/*.js) with the chain stubbed; no key is involved.
 *
 * Run: node tests/test_a_pre_reroll_game_record_is_shown_as_paid_never_redrawn.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(HERE, "..", "static", f), "utf8");
const between = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return src.slice(i, j + b.length); };
let fails = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail))); if (!ok) fails++; };

// ---- pets: a settled battle is replayed only when the replay's winner is the stored one ----------------------------
{
  const line = between(read("pets.js"), "  const res = b.wn === 3 && res0", ": res0;");
  const pick = (b, res0) => new Function("b", "res0", line + "\nreturn res;")(b, res0);
  const b = { wn: 3, a: 7, b: 8, ww: 8 };
  check("pets: a replay whose winner is not the paid one is dropped", pick(b, { aWins: true, log: [1] }) === null);
  check("pets: a replay whose winner is the paid one is kept", pick(b, { aWins: false, log: [1] }).log.length === 1);
  check("pets: an unsettled battle's replay is untouched", pick({ ...b, wn: 2 }, { aWins: true }).aWins === true);
}

console.log(fails ? `\nFAILED: ${fails}` : "\nALL PASS — a pre-reroll game record is shown as paid, never redrawn");
process.exit(fails ? 1 : 0);

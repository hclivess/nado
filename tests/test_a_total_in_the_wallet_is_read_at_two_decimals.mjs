// A total that is only read shows two decimals, not the ten of the raw unit: the statistics page said
// "Dividend pool 1000.3781756617 NADO" (2026-12-27). An amount somebody signs or edits stays exact.
import fs from "node:fs";
const src = fs.readFileSync(new URL("../static/interface.js", import.meta.url), "utf8");
let bad = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : " " + detail)); if (!ok) bad++; };

const line = src.match(/^function nadoShort\(raw\) \{.*$/m)[0];
const rawToNado = (raw) => { const r = BigInt(raw), f = (r % 10000000000n).toString().padStart(10, "0").replace(/0+$/, ""); return (r / 10000000000n) + (f ? "." + f : ""); };
const short = new Function("rawToNado", line + "\nreturn nadoShort;")(rawToNado);
for (const [raw, want] of [["10003781756617", "1000.37"], ["10000000000", "1"], ["15000000000", "1.5"], ["1000000000000", "100"], ["0", "0"], [undefined, "0"], ["12345", "0.0000012345"]])
  check(`${raw} reads ${want}`, short(raw) === want, short(raw));

for (const [name, re] of [
  ["dividend pool", /i18\("stats\.pool", "Dividend pool"\), nadoShort\(/],
  ["playable balance", /\$\("walExec"\)\.textContent = nadoShort\(/],
  ["cash-out on its way", /\$\("cashOutAmt"\)\.textContent = nadoShort\(/],
  ["dividend so far", /\$\("divAccrued"\)\.textContent = reachable \? \(_mineAmt\(/],
  ["earned by inviting", /\$\("earnEarned"\)\.replaceChildren\(document\.createTextNode\(nadoShort\(/],
  ["rich list", /const total = nadoShort\(e\.total\)/],
]) check(`the ${name} is shown short`, re.test(src));
check("no labelled figure on the statistics page prints the raw unit", !/addStat\(i18\([^)]*\), rawToNado\(/.test(src));
process.exit(bad ? 1 : 0);

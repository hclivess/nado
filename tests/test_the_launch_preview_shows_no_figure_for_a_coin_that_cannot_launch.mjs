/*
 * The launch preview shows no figure for a coin that cannot launch (operator 2026-12-14: the create form previewed
 * "Starting market cap 5e+36 NADO ≈ $4 896 460 500 000 000 500 000 000 000 000 000 000,00" for an out-of-range target).
 * The preview must check what the Launch button checks (createLaunch: dex.py VN_MIN..VN_MAX for the target, MIN_SUPPLY..2^31
 * for the supply): outside them it shows "—" and names the range, inside them it shows the opening market cap and price.
 * Runs dex.js's own renderLpPreview against a stub DOM.
 * Run: node tests/test_the_launch_preview_shows_no_figure_for_a_coin_that_cannot_launch.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "dex.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };
const line = (a) => { const i = js.indexOf(a); return js.slice(i, js.indexOf("\n", i)); };

const run = (target, supply) => {
  const el = {}, mk = (id) => (el[id] = el[id] || { id, value: "", innerHTML: "", dataset: {} });
  mk("lpTarget").value = target; mk("lpSupply").value = supply;
  const env = { EL: el, $: (id) => mk(id), document: { querySelectorAll: () => [] }, esc: (s) => String(s), LT: (k, d, v) => d.replace(/\{(\w+)\}/g, (m, x) => String(v?.[x])),
    lpImg: () => "", tokMark: () => "", usdLine: (n) => "≈ $" + n, LP_CREATE_FEE: 1000n,
    UNIT: 100000000n, nadoToRaw: (s) => { if (!/^\d+(\.\d+)?$/.test(s)) throw 0; const [a, b = ""] = s.split("."); return BigInt(a + (b + "0".repeat(10)).slice(0, 10)).toString(); },
    rawToNado: (r) => String(Number(BigInt(r)) / 1e10) };
  const src = line("const LP_VN_MIN") + "\n" + line("const LP_CREATE_FEE").replace("const LP_CREATE_FEE = 1000n, ", "const ") + "\n"
    + line("const toUnits") + "\n" + line("const fromUnits") + "\n" + line("const group") + "\n" + line("const sig3") + "\n"
    + cut("function renderLpPreview(", "\n}\n") + "\n}\nrenderLpPreview(); return EL;";
  const out = new Function(...Object.keys(env), src)(...Object.values(env));
  return out.lpPrev.innerHTML + "\n" + out.lpReview.innerHTML;
};
const bad = run("20000000000000000000000000000000000000", "1000000000");
ok(!/e\+/.test(bad) && !/\$\d/.test(bad.split("\n")[0]) && /Graduates at<\/span><span>—/.test(bad), "an out-of-range target previews no market cap, no dollar figure, no exponent, no graduation figure");
ok(/The graduation target is between 4 and 2684354.52 NADO/.test(bad), "it names the range the Launch button allows");
const good = run("2000", "1000000000");
ok(/Starting market cap<b>500 NADO<\/b><small>≈ \$500<\/small>/.test(good), "a launchable target previews its opening cap (target / 4)");
ok(/Starting price<b>5e-7 NADO|Starting price<b>0\.0000005 NADO/.test(good), "and its opening price (cap / supply)");
const badSup = run("2000", "5000000000");
ok(/Starting price<b>—<\/b><small>Supply is between 1000 and 2147483647 coins/.test(badSup), "a supply that cannot launch previews no price and names its range");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

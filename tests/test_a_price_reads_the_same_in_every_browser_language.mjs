// "0.0006476 ETH ≈ $0,992" (operator 2026-12-24): the dollars followed the browser's language, the coins did not. Pins that
// the DEX's dollar and price formats read the same under a comma-decimal locale, and that no page that shows money formats
// an amount with the browser's own locale.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const S = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "static");
const read = (f) => readFileSync(path.join(S, f), "utf8");
let fails = 0;
const check = (name, ok, got = "") => { if (!ok) fails++; console.log(`${ok ? "ok  " : "FAIL"} ${name} ${got}`); };

const line = (name) => { const m = read("dex.js").match(new RegExp(`^const ${name} = .*$`, "m")); if (!m) throw new Error(name + " not found"); return m[0]; };
const code = ["group", "sig3", "usdFmt"].map(line).join("\n")
  + '\nconsole.log(JSON.stringify([(0.5).toLocaleString(), usdFmt(0.992), usdFmt(1234.5), sig3(0.0006476), sig3(12345)]));';
const out = JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, LC_ALL: "pl_PL.UTF-8", LANG: "pl_PL.UTF-8" } }));
check("the child really runs in a comma-decimal language", out[0] === "0,5", out[0]);
check("dollars and prices keep the point", JSON.stringify(out.slice(1)) === JSON.stringify(["$0.992", "$1,234.50", "0.000648", "12,345"]), out.slice(1).join(" "));
for (const f of ["dex.js", "interface.js", "airdrop.html", "nft.js"])
  check(`${f} formats no amount in the browser's locale`, !/toLocaleString\(\s*undefined/.test(read(f)));
check("nor does the wallet's yearly yield", !/Math\.round\((apy|v)\)\.toLocaleString\(\)/.test(read("interface.js")));
if (fails) { console.log(`${fails} failed`); process.exit(1); }
console.log("ALL PASS");

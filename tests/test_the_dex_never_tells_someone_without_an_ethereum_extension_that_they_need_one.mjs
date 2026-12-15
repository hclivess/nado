// The DEX never tells someone without an Ethereum wallet extension that they need one. Since #235 (fe81a568) the swap's
// own key signs the ETH side when no extension is present (ethLeg -> ethLegPage), but the note under the take/post button
// kept saying an extension "is required" and that the ETH side "must be done from a terminal" — a person with no
// MetaMask, who could finish the swap on the page, was told to stop. Found walking the live page on 2026-12-15.
// Pinned: the no-extension path still exists; the ETH note without an extension names the page signing and is calm
// (not the warning box); its text says so in all 17 languages with {c} intact; the old "required" note is gone.
// Run: node tests/test_the_dex_never_tells_someone_without_an_ethereum_extension_that_they_need_one.mjs
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
const HERE = dirname(fileURLToPath(import.meta.url));
const js = readFileSync(join(HERE, "..", "static", "dex.js"), "utf8");
const tab = JSON.parse(readFileSync(join(HERE, "..", "static", "i18n_games", "dex.json"), "utf8"));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };

ok(/if \(!ethProv\(\)\) return ethLegPage\(od, mode\);/.test(js), "with no extension the ETH leg is signed by the page (ethLegPage)");
const i = js.indexOf('const rq = $("xReq")'), note = js.slice(i, js.indexOf("renderChart(", i));
ok(i > 0 && /LT\("reqEthPage"/.test(note), "the ETH note without an extension is the page-signs one (reqEthPage)");
const ethNote = note.slice(note.indexOf('ch === "eth"\n'), note.indexOf('ch === "sol"\n'));   // Solana really does need Phantom
ok(ethNote.length > 0 && !/reqEthNo|is required to trade|from a terminal/.test(ethNote) && !/reqEthNo/.test(js),
  "the ETH note no longer says an extension is required or sends the ETH side to a terminal");
ok(/has \|\| ch === "eth" \? "dim" : "reqnote"/.test(note), "the ETH note is the calm info box, not the warning one, with or without an extension");
const en = tab.en["dex.reqEthPage"] || "";
ok(note.includes(JSON.stringify(en)), "dex.js's English default is the table's English text");
const langs = Object.keys(tab);
ok(langs.length === 17, `17 language tables (${langs.length})`);
for (const l of langs) {
  const s = tab[l]["dex.reqEthPage"];
  ok(typeof s === "string" && s.includes("{c}") && s.includes("MetaMask") && !("dex.reqEthNo" in tab[l]),
    `${l}: the page-signs note is translated, keeps {c}, and the old "required" note is gone`);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

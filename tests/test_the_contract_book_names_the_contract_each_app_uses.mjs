// The Contracts tab names the contract each app really uses, and describes any contract from its code (#257).
// The ids in static/contract-book.js are a second copy of each app's own CID constant: an app that moves to a new
// contract must not leave its old one named in the wallet, where a person would send their call to the wrong place.
import "./protocol_hook.mjs";
import fs from "node:fs";
const { APP_CONTRACTS, SERVICE_CONTRACTS, words, isAddressField, methodsOf, fieldValue, plainJson, entriesOf } = await import("../static/contract-book.js");
const { APP_ADS } = await import("../static/app-ads.js");
let bad = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + detail)); if (!ok) bad++; };
const read = (f) => fs.readFileSync(new URL("../static/" + f, import.meta.url), "utf8");
const constant = (f, name) => (read(f).match(new RegExp(`^(?:export )?const ${name} = "([^"]+)"`, "m")) || [])[1];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const FILE = { ttt: "tictactoe" };       // the one app whose file is not named after its slug
const ELSEWHERE = new Set(["land", "mathsword"]);     // each page is in its own repository, whose tests compare its CID with this book
for (const [cid, slug] of Object.entries(APP_CONTRACTS)) {
  if (!ELSEWHERE.has(slug)) {
    const own = constant((FILE[slug] || slug) + ".js", "CID");
    check(`${slug}: the book holds the app's own contract`, own === cid, `app ${own}, book ${cid}`);
  }
  check(`${slug}: the lobby knows its name, picture and line`, APP_ADS.some((a) => a.slug === slug));
}
// the other way round: an app with a contract of its own has a line in the book (this is what a NEW app forgets)
const missing = APP_ADS.filter((a) => { const f = (FILE[a.slug] || a.slug) + ".js";
  return fs.existsSync(new URL("../static/" + f, import.meta.url)) && constant(f, "CID") && !APP_CONTRACTS[constant(f, "CID")]; });
check("every app in the lobby that has a contract is named in the book", !missing.length, missing.map((a) => a.slug).join());
check("the exchange orders, the vault and the airdrop are the contracts the pages use",
  SERVICE_CONTRACTS[constant("dex.js", "OTC_CID")] === "otc" && SERVICE_CONTRACTS[constant("interface.js", "RESERVE_CID")] === "vault"
  && SERVICE_CONTRACTS[constant("interface.js", "AIRDROP_CID")] === "drop");

const code = {
  look: [["MOVI", 1, 0, 0], ["ARG", 2, 1, 0], ["SLOAD", 3, 2, 0], ["RET", 3, 0, 0]],
  pay: [["MOVI", 1, 0, 0], ["ARG", 2, 1, 0], ["MOVI", 1, 0, 1], ["ARG", 3, 1, 0], ["PAY", 2, 3, 0], ["RET", 0, 0, 0]],
  buy: [["RET", 0, 0, 0]],
  _view: [["RET", 0, 0, 0]],
};
const m = Object.fromEntries(methodsOf(Object.keys(code), { buy: { args: ["petId"], value: true, doc: "d" } }, code).map((x) => [x.name, x]));
check("a method that changes nothing is shown as a question, whatever its author declared", m.look.reads && !m.pay.reads);
check("a method that takes money is never shown as a question", m.buy.takes && !m.buy.reads);
check("a method that can pay out says so", m.pay.pays && !m.look.pays);
check("fields nobody described are counted from the arguments the code reads", same(m.look.args, ["field1"]) && same(m.pay.args, ["field1", "field2"]));
check("described fields keep their author's names", same(m.buy.args, ["petId"]));
check("the page's own helper method is not offered to people", !m._view);
check("while the code is still loading a method counts as an action", !methodsOf(["x"], {}, null)[0].reads);

check("a whole number arrives as a number, text as text, nothing as nothing", fieldValue(" 42 ") === 42 && fieldValue("bob") === "bob" && fieldValue("  ") === null);
check("an id with a leading zero stays text", fieldValue("007") === "007");
check("a number past 2^53 arrives exactly as typed", plainJson([fieldValue("90071992547409931")]) === "[90071992547409931]");
check("text that looks like a quoted number stays quoted", plainJson(["12"]) === '["12"]');
check("names read as words", words("cancel_battle") === "Cancel battle" && words("petId") === "Pet ID");
check("only address fields offer an address", isAddressField("to") && !isAddressField("amount"));

const e = entriesOf({ owner: { 2: "a", 10: "b" }, price: { 10: 5 }, n: 3, empty: [] });
check("stored entries: loose values first, then the newest number, with everything kept about it",
  same(e, [{ id: null, fields: [["n", 3]] }, { id: "10", fields: [["owner", "b"], ["price", 5]] }, { id: "2", fields: [["owner", "a"]] }]), JSON.stringify(e));
console.log(bad ? `\n${bad} FAILED` : "\nALL PASS"); process.exit(bad ? 1 : 0);

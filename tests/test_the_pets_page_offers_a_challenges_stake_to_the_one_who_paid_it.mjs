// A pet challenge binds the account that issued it (execnode/games/pets.py, WO). The page has to say the same: the
// challenger keeps the Withdraw button after its pet was sold or released, the pet's new owner never gets one, and
// nobody is offered an Accept the contract would refuse.
import fs from "fs";
const src = fs.readFileSync(new URL("../static/pets.js", import.meta.url), "utf8");
let bad = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  " + d)); if (!ok) bad++; };
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error("not found: " + from); return src.slice(a, b); };
const code = cut("const challengeMine", "function renderBattles()") + cut("function renderBattles()", "\nfunction renderArena()");

function page(me, pets, battle) {
  const box = { innerHTML: "", querySelectorAll: () => [], classList: { toggle() {}, add() {}, remove() {} } };
  const PETS = {};
  for (const [id, owner] of Object.entries(pets)) PETS[id] = { id, owner, label: "Pet" + id, mine: owner === me };
  const names = { PETS, BATTLES: { 9: { id: "9", a: "1", b: "2", ws: 5, wn: 1, wm: 2, wc1: "2", ww: "", ...battle } }, activeBattle: null, dapp: { me },
    window: { t: (k, en, v = {}) => en.replace(/\{(\w+)\}/g, (_m, x) => v[x]) }, esc: String, icon: () => "", dhm: String, rawToNado: String,
    myPets: () => Object.values(PETS).filter((p) => p.mine), $: () => box, gate() {}, acceptBattle() {}, cancelBattle() {},
    document: { querySelectorAll: () => [] }, render() {}, _sig: () => true, LS_B: "", lsLoad: () => ({}), effOf: () => [1],
    G: { battleOpenOf: () => 0, battleExpect: () => 2 } };   // the fight, as the two pets stand now, ends in result 2
  new Function(...Object.keys(names), code + "\nrenderBattles();")(...Object.values(names));
  return { accept: /data-acc/.test(box.innerHTML), withdraw: /data-cxl/.test(box.innerHTML), closed: /this challenge is closed/.test(box.innerHTML), moved: /have changed since the challenge/.test(box.innerHTML), html: box.innerHTML };
}
const is = (p, accept, withdraw, closed) => p.accept === accept && p.withdraw === withdraw && p.closed === closed;
const t = (n, p, ...w) => check(n, is(p, ...w), p.html.slice(0, 160));

t("standing challenge: the challenged owner may accept", page("B", { 1: "A", 2: "B" }, { by: "A" }), true, false, false);
t("standing challenge: the challenger may withdraw", page("A", { 1: "A", 2: "B" }, { by: "A" }), false, true, false);
t("pet sold: its challenger still withdraws the stake", page("A", { 1: "C", 2: "B" }, { by: "A" }), false, true, true);
t("pet sold: the new owner is offered neither", page("C", { 1: "C", 2: "B" }, { by: "A" }), false, false, false);
t("pet sold: the challenged owner is offered no accept", page("B", { 1: "C", 2: "B" }, { by: "A" }), false, false, false);
t("pet released: its challenger still withdraws the stake", page("A", { 2: "B" }, { by: "A" }), false, true, true);
t("issued before the challenger was recorded: the pet's owner withdraws", page("A", { 1: "A", 2: "B" }, { by: "" }), false, true, false);
{
  const other = page("B", { 1: "A", 2: "B" }, { by: "A", wc1: "3" });
  check("pets changed since the challenge: the challenged owner is told, not offered an accept the contract refuses", !other.accept && other.moved, other.html.slice(0, 160));
  const own = page("A", { 1: "A", 2: "B" }, { by: "A", wc1: "3" });
  check("pets changed since the challenge: the challenger still withdraws the stake", own.withdraw && !own.accept, own.html.slice(0, 160));
}
console.log(bad ? bad + " FAILURES" : "ALL PASS"); process.exit(bad ? 1 : 0);

// The page mirrors two contract rules (execnode/games/pets.py): _accrue pays only for a living pet of the building's
// owner, up to the block its belly ran out; UNEQUIP gives worn gear to whoever owns the pet that wears it.
import fs from "fs";
const src = fs.readFileSync(new URL("../static/pets.js", import.meta.url), "utf8");
let bad = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  " + d)); if (!ok) bad++; };
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error("not found: " + from); return src.slice(a, b); };
const code = cut("function basesFrom(sto)", "const myItems");
const CAP = 100000;

function load(PETS, sto, me = "A", cursor = 10000) {
  const names = { PETS, dapp: { me, cursor }, _m: (s, k) => s[k] || {}, effOf: () => [10, 0, 0, 0], RARITY_RATE: 10, RATE_DIV: 1000,
    ACCRUE_CAP: CAP };
  return new Function(...Object.keys(names), "let GEARED = {};\n" + code + "\nreturn (s) => ({ base: basesFrom(s)[1], items: itemsFrom(s), geared: GEARED });")(...Object.values(names))(sto);
}
const farm = { bo: { 1: "A" }, bt: { 1: 0 }, bl: { 1: 1 }, bp: { 1: "7" }, bsi: { 1: 4000 } };
const pet = (o) => ({ 7: { id: "7", hatched: true, dead: false, owner: "A", sp: 1, fu: 99999, ...o } });
const base = (p, cursor) => load(p, farm, "A", cursor).base;

let b = base(pet({}));
check("a living worker earns for the whole time", b.works && b.pending === 120, JSON.stringify(b));
b = base(pet({ dead: true, fu: 7000 }));
check("a worker that starved earned up to that block", !b.works && b.pending === 60, JSON.stringify(b));
b = base(pet({ dead: true, fu: 1 }));
check("a worker killed before the last collect earned nothing", !b.works && b.pending === 0, JSON.stringify(b));
b = base(pet({ owner: "B" }));
check("a pet sold earns nothing for its old owner", !b.works && b.pending === 0, JSON.stringify(b));
b = base(pet({ dead: true, fu: 7000 }), 4000 + CAP);
check("a farm whose worker died is not shown as full", !b.capped, JSON.stringify(b));
b = base(pet({ fu: 9e9 }), 4000 + CAP);
check("a farm that worked to the cap is shown as full", b.capped, JSON.stringify(b));

b = load(pet({}), { ...farm, wk: { 7: "1" } }).base;
check("a pet recorded at this building works here", b.works && b.pending === 120, JSON.stringify(b));
b = load(pet({}), { ...farm, wk: { 7: "2" } }).base;
check("a pet recorded at another building does not work here (one pet, one workplace)", !b.works && !b.staffed && b.pending === 0, JSON.stringify(b));
{
  const pick = cut("      const movesFrom = ", "      const staffOpts = ");
  const says = (id) => new Function("mine", "b", "window", "TRADES", pick + "return movesFrom({ id: " + id + " });")(
    [{ id: "1", op: "7", trade: 0, level: 3 }, { id: "2", op: "8", trade: 0, level: 1 }], { id: "2" },
    { t: (k, en, v) => en.replace(/\{(\w+)\}/g, (_, n) => v[n]) }, [{ build: () => "Farm" }]);
  check("the list says a pet working elsewhere will move, before it is picked", says(7) === " · moves here from Farm lv3" && says(8) === "" && says(9) === "", says(7));
}

const gear = { io: { 3: "A" }, ie: { 3: "7" }, it: { 3: 1 }, ir: { 3: 2 } };
const item = (pets, me, ie = gear.ie) => load(pets, { ...gear, ie }, me).items[3];
check("gear on my pet is mine", item(pet({}), "A").mine);
check("gear on a pet I bought is mine", item(pet({ owner: "B" }), "B").mine);
check("gear on a pet I sold is no longer mine", !item(pet({ owner: "B" }), "A").mine);
check("gear on a released pet stays with its recorded owner", item(pet({ owner: "0" }), "A").mine && item({}, "A").mine);
check("gear nobody wears belongs to its recorded owner", item(pet({ owner: "B" }), "A", {}).mine);

// the words on a building's card (2026-12-26: a mine whose worker had died said "full, collect to keep earning")
const cardSrc = cut("      let yieldLine;", "    }).join(\"\");");
const card = (b, op) => new Function("b", "op", "window", "RES", "G", "esc", "RAR_NAME", "GEAR_KIND", "pinReady", "pinWait", "icon", "T", "staffOpts",
  "busyC", "busyS", "busyU", "confirmingLabel", "MAX_LEVEL", "bldOpts", "RATE_DIV", cardSrc)(
  b, op, { t: (k, en, v) => en.replace(/\{(\w+)\}/g, (_, n) => (v || {})[n]) }, [{ name: () => "Ore" }], { findOf: () => null, STAT_NAMES: [] },
  String, String, [], () => true, () => "", () => "", { ic: "", build: () => "Mine" }, "", false, false, false, () => "confirming", 5, "", 1000);
const full = { id: "1", trade: 0, level: 1, pending: 37, capped: true, rate: 1, works: true, pin: 0, rar: 0, n: 0 }, cat = { label: "Cat #1", sp: 1, hatched: true };
let c = card(full, cat);
check("a full mine with a worker asks to be collected", /keep earning/.test(c) && /worked by Cat #1/.test(c) && /next find/.test(c), c);
c = card({ ...full, works: false }, cat);
check("a full mine whose worker died promises no more earnings", /37 Ore/.test(c) && /nobody working/.test(c) && !/keep earning|worked by|next find/i.test(c), c);
c = card({ ...full, works: false, pending: 0, capped: false }, null);
check("an idle building promises no find", /nobody working/.test(c) && !/find/i.test(c), c);
c = card({ ...full, works: false, pin: 9, rar: 1 }, cat);
check("a find started while the worker lived is still shown", /collect to take it/i.test(c), c);
console.log(bad ? bad + " FAILURES" : "ALL PASS"); process.exit(bad ? 1 : 0);

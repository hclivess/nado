/*
 * The nine skill games open on a board you can play at once, with no sign-in and no chain (#260, 2026-12-23: the
 * operator found them "very boring"; they opened on an empty form). Eight open on the board of the day, the same for
 * everyone; a run is finished, starred against the computer's, and can be taken to a duel with the plan it has. All
 * nine are drawn from one table (table.css, playtable.js), so they look like one family.
 * Run: node tests/test_every_skill_game_opens_on_a_board_to_play_and_shares_one_table.mjs
 */
import "./protocol_hook.mjs";
import { readFileSync } from "node:fs";
const ST = new URL("../static/", import.meta.url), read = (f) => readFileSync(new URL(f, ST), "utf8");
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? "ok   " : "FAIL ") + m); };
const SEALED = ["flipside", "wheelwright", "reelwork", "twentyfold", "crossweave", "eightbox", "sixfold", "trailpaws"];

for (const g of [...SEALED, "minelayer"]) {
  const h = read(g + ".html"), at = (s) => h.indexOf(s);
  ok(at("table.css") > at("theme.css") && at("theme.css") > 0, g + ": wears the shared table on top of the site's theme");
  ok(/playtable\.js/.test(read(g === "minelayer" ? "minelayer.js" : "sealedduel.js")), g + ": moves its pieces with the shared table's code");
  ok(at('id="planView"') > 0 && at('id="planView"') < at('id="btnNew"') || g === "minelayer", g + ": the board stands above the duels");
  ok(["finBox", "btnSoloNew", "btnSound"].every((i) => h.includes(`id="${i}"`)), g + ": says how a run went and has the sound switch");
}
const worker = read("sealed-best.js");
ok(SEALED.every((g) => worker.includes(`import("./${g}rules.js")`)), "the computer's run has an entry for each of the eight games");

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.location = { search: "", pathname: "/", hash: "", href: "http://x/", origin: "http://x" };
globalThis.history = { replaceState() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {} }),
  body: { appendChild() {} }, documentElement: { appendChild() {} }, addEventListener() {}, querySelectorAll: () => [] };
globalThis.window = globalThis; globalThis.addEventListener = () => {};
globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
const { SealedDuel } = await import(new URL("sealedduel.js", ST).href);
const { starsFor, STAR_AT } = await import(new URL("playtable.js", ST).href);

const page = (search) => {
  location.search = search;
  const p = Object.create(SealedDuel.prototype);
  Object.assign(p, { LS_PLAN: "t_plan", draft: null, solo: null, active: null, dapp: { clearInvite() {} }, render() {}, show() {}, resetLocal() { this.solo = null; } });
  p.openFirst(); return p;
};
const today = page("").solo;
ok(today && today.day && today.g > 20260000, "a plain visit opens today's board");
ok(page("").solo.g === today.g, "and it is the same board on every visit that day");
const shared = page("?board=4242");
ok(shared.solo && shared.solo.g === 4242 && !shared.solo.day, "a shared link opens the board it names");
ok(!page("?game=77").solo, "an invitation to a duel is not covered by a practice board");
ok(page("?board=-3").solo.day && page("?board=x").solo.day, "a broken board number opens today's board");
shared.challenge();
ok(shared.draft === 4242 && !shared.solo, "a run taken to a duel keeps its board");
ok(starsFor(0, 100) === 0 && STAR_AT.every((s, i) => starsFor(Math.ceil(s * 100), 100) === i + 1), "each star is reached at its share of the computer's score");

console.log(fails ? `FAILED (${fails})` : "ALL PASS");
process.exit(fails ? 1 : 0);

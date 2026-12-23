/*
 * The shared game SDK draws its icons and speaks no emoji (#233 — the operator, 2026-12-13: "those emojis are … do
 * proper graphics"). Every game shows the SDK's pieces — the scoreboard's daily prizes, the daily-challenge post button,
 * a game's chips, the practice bar, the "Signing…" badge — so one emoji there is an emoji on every game page, and an
 * emoji is a different picture on every OS (or a box on one without an emoji font). Pinned:
 *   - nadodapp.js, practice.js and bankedgame.js carry no pictographic emoji in code that runs (comments may quote);
 *   - every language of the sdk.* table carries none, with each string's placeholders kept through the strip;
 *   - the trophy and the coin are the wallet's drawn icons (static/icons.js), and a chip with no icon shows just "#id".
 * Run: node tests/test_the_shared_game_sdk_draws_its_icons_and_speaks_no_emoji.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => readFileSync(join(ROOT, p), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
// the pictographic planes and dingbats, the keycap, and the escaped surrogates a "🎲" default hides behind
const PIC = /[\u{1F000}-\u{1FAFF}☀-☄☆-⛿✀-✒✔✖✙-➿⬀-⯿⏩-⏺]|⃣|\\uD83[C-E]/u;
const shown = (src) => src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/[^"'`]*$/, "")).join("\n");

for (const f of ["static/nadodapp.js", "static/practice.js", "static/bankedgame.js"]) {
  const hit = shown(rd(f)).split("\n").filter((l) => PIC.test(l));
  ok(!hit.length, `${f}: no emoji in code that runs ${hit.slice(0, 2).map((l) => l.trim().slice(0, 80)).join(" | ")}`);
}
const T = JSON.parse(rd("static/i18n_games/sdk.json"));
const bad = [], lost = [];
const ph = (s) => [...new Set((s.match(/\{[^}]+\}/g) || []).map((p) => p.replace(/\|[^}]*/, "")))].sort().join();   // a set: a plural block repeats {n}
for (const [l, keys] of Object.entries(T)) for (const [k, v] of Object.entries(keys)) {
  if (PIC.test(v)) bad.push(l + ":" + k);
  if (T.en[k] != null && ph(v) !== ph(T.en[k])) lost.push(l + ":" + k);
}
ok(Object.keys(T).length === 17 && !bad.length, `no emoji in any language of the sdk strings ${bad.slice(0, 6)}`);
ok(!lost.length, `every sdk string keeps the placeholders English has ${lost.slice(0, 6)}`);
const STRIPPED = ["dailyDrew", "dailyLost", "dailyPost", "dailyPostPts", "dailyWon", "modePracticeHead", "prBet", "prCall", "prCashOut", "prCheck",
  "prDeal", "prFinal", "prFlipWin", "prMinesBoom", "prMinesCash", "prNewBest", "prStart", "prVsCpu", "signing"].map((k) => "sdk." + k);
const sp = Object.entries(T).flatMap(([l, keys]) => STRIPPED.filter((k) => /^\s|\s$|  /.test(keys[k] || "")).map((k) => l + ":" + k));
ok(!sp.length, `no string was left with a stray space where its emoji stood ${sp.slice(0, 6)}`);

const dapp = rd("static/nadodapp.js"), prac = rd("static/practice.js"), bank = rd("static/bankedgame.js");
ok(/import \{ icon \} from "\.\/icons\.js"/.test(dapp) && (dapp.match(/icon\("trophy", 1[45]\)/g) || []).length === 3,
  "the prize cell, the prize note and the post button draw the trophy");
ok(/\(x\.icon \? x\.icon \+ " " : ""\) \+ "#" \+ x\.id/.test(dapp), "a chip with no icon is just #id, never a stand-in emoji");
ok(/^svg\.ic \{ display: inline-block; vertical-align: -\.18em/m.test(rd("static/theme.css")), "a drawn icon sits on the line of text it is in");
ok(/icon\("coin", 14\) \+ " " \+ this\.chips\(\)/.test(prac), "the practice bar's chip count shows the drawn coin");
ok(/bankIcon = ICON_BANK/.test(bank) && /const ICON_BANK = drawIcon\("coin", 14\)/.test(bank), "a bank's chip defaults to the drawn coin");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

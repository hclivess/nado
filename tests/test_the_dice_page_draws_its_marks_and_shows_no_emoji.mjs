/*
 * The dice page draws its marks and shows no emoji (#233 — the operator, 2026-12-13: "those emojis are … do proper
 * graphics"). An emoji is a different picture on every OS and a box on one without an emoji font. Pinned:
 *   - dice.html, dice.js and every language of the dice table carry no pictographic emoji (typographic ✓ may stay);
 *   - where a translated string showed a mark it now holds <i data-ic="coin|die"> or the drawn green dot <i class="live">,
 *     in all 17 languages, and the shared polish pass fills data-ic with the wallet's icon on load and on a language change;
 *   - an open table's lobby chip and a rolling table's status wear the drawn dot, the game's chips the drawn die;
 *   - the "your tables" tags are translated, not hard-coded English.
 * Run: node tests/test_the_dice_page_draws_its_marks_and_shows_no_emoji.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => readFileSync(join(ROOT, p), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const PIC = /[\u{1F000}-\u{1FAFF}☀-☄☆-⛿✀-✒✔✖✙-➿⬀-⯿⏩-⏺]|⃣|\\uD83[C-E]/u;
const shown = (src) => src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/[^"'`]*$/, "")).join("\n");

const html = rd("static/dice.html"), js = rd("static/dice.js"), dapp = rd("static/nadodapp.js");
for (const [f, src] of [["dice.html", html], ["dice.js", js]]) {
  const hit = shown(src).split("\n").filter((l) => PIC.test(l));
  ok(!hit.length, `${f}: no emoji in what it shows ${hit.slice(0, 2).map((l) => l.trim().slice(0, 70)).join(" | ")}`);
}
const T = JSON.parse(rd("static/i18n_games/dice.json"));
const bad = Object.entries(T).flatMap(([l, keys]) => Object.entries(keys).filter(([, v]) => PIC.test(v)).map(([k]) => l + ":" + k));
ok(Object.keys(T).length === 17 && !bad.length, `no emoji in any language of the dice strings ${bad.slice(0, 6)}`);
const marks = { "dice.yourTables": ['<i data-ic="coin"></i>', '<i data-ic="die"></i>'], "dice.lobbyHelp": ['<i class="live"></i>'] };
const miss = Object.entries(T).flatMap(([l, keys]) => Object.entries(marks).filter(([k, m]) => !m.every((x) => (keys[k] || "").includes(x))).map(([k]) => l + ":" + k));
ok(!miss.length, `every language keeps the drawn marks where its string shows one ${miss.slice(0, 6)}`);
const tags = ["dice.tagFinished", "dice.tagWin", "dice.tagRollsSoon", "dice.tagLive"];
const untr = Object.entries(T).flatMap(([l, keys]) => tags.filter((k) => !keys[k]).map((k) => l + ":" + k));
ok(!untr.length && tags.every((k) => js.includes(`window.t("${k}"`)), `the "your tables" tags are translated in all 17 languages ${untr.slice(0, 4)}`);

const { ICON_NAMES, icon } = await import(pathToFileURL(join(ROOT, "static", "icons.js")).href);
ok(ICON_NAMES.includes("die") && /<svg /.test(icon("die")) && !PIC.test(icon("die")), "the wallet's icon set draws a die");
ok(/document\.querySelectorAll\("i\[data-ic\]:empty"\)\.forEach\(\(e\) => \{ e\.innerHTML = icon\(e\.dataset\.ic, 14\); \}\)/.test(dapp),
  "the polish pass fills every <i data-ic> with its drawn icon (and re-runs on a language change)");
ok(/i\.live\{display:inline-block;width:8px;height:8px;border-radius:50%/.test(dapp), "the green dot is drawn in CSS, not typed");
ok(/new BankedGame\(dapp, \{ icon: icon\("die", 14\) \}\)/.test(js), "the game's chips wear the drawn die");
ok(/return '<i class="live"><\/i>' \+ window\.t\("dice\.lobbyChip"/.test(js), "an open table's lobby chip wears the drawn dot");
ok(/\$\("gStatus"\)\.insertAdjacentHTML\("afterbegin", '<i class="live"><\/i>'\)/.test(js), "a rolling table's status wears the drawn dot");
ok(/<i data-ic="die"><\/i> <span data-i18n="sdk\.prPlay">/.test(html), "the practice Play button shows the drawn die");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

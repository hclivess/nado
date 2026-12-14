/*
 * The poker page draws its suits and marks and shows no emoji (#233 — the operator, 2026-12-13: "those emojis are … do
 * proper graphics"). A suit character is itself an emoji on some systems, so a card face drew a different picture per OS.
 * Pinned:
 *   - poker.html, poker.js and every language of the poker table carry no pictographic emoji (typographic ✓ ✗ may stay);
 *   - a card's suit is a drawn filled shape, one per suit, never a typed ♠ ♥ ♦ ♣;
 *   - the lobby legend keeps its marks as the drawn dot and <i data-ic="cards">, in all 17 languages;
 *   - the lobby tags, the seating status, the pot leader and a practice win wear drawn marks (dot, cards, flag, crown, trophy).
 * Run: node tests/test_the_poker_page_draws_its_suits_and_marks_and_shows_no_emoji.mjs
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

const html = rd("static/poker.html"), js = rd("static/poker.js");
for (const [f, src] of [["poker.html", html], ["poker.js", js]]) {
  const hit = shown(src).split("\n").filter((l) => PIC.test(l));
  ok(!hit.length, `${f}: no emoji in what it shows ${hit.slice(0, 2).map((l) => l.trim().slice(0, 70)).join(" | ")}`);
}
const T = JSON.parse(rd("static/i18n_games/poker.json"));
const bad = Object.entries(T).flatMap(([l, keys]) => Object.entries(keys).filter(([, v]) => PIC.test(v)).map(([k]) => l + ":" + k));
ok(Object.keys(T).length === 17 && !bad.length, `no emoji in any language of the poker strings ${bad.slice(0, 6)}`);
// removing an emoji takes the emoji and its one space, never the space after a tag: an earlier cut glued 221 strings
// together ("Hold'em</b>on the NADO…") in every spaced language
const glued = Object.entries(T).filter(([l]) => !["zh", "ja", "ko"].includes(l)).flatMap(([l, keys]) => Object.entries(keys).filter(([, v]) => /<\/(b|a|span|i)>[\p{L}\p{N}—]/u.test(v)).map(([k]) => l + ":" + k));
ok(!glued.length, `no string lost the space after a closing tag ${glued.slice(0, 6)}`);
const miss = Object.entries(T).filter(([, k]) => !['<i class="live"></i>', '<i data-ic="cards"></i>'].every((x) => (k["poker.lobbyHint"] || "").includes(x))).map(([l]) => l);
ok(!miss.length, `every language's lobby legend keeps the drawn dot and cards ${miss}`);

const { ICON_NAMES, icon } = await import(pathToFileURL(join(ROOT, "static", "icons.js")).href);
ok(["cards", "flag", "crown", "trophy"].every((n) => ICON_NAMES.includes(n) && /<svg /.test(icon(n))), "the icon set draws cards, a flag, a crown and a trophy");
ok(/const SUIT_PATHS = \[/.test(js) && /const SUITS = SUIT_PATHS\.map\(\(d\) => '<svg class="suitic"/.test(js), "a card's suit is a drawn filled shape");
const paths = (js.match(/const SUIT_PATHS = \[([\s\S]*?)\];/) || [])[1] || "";
ok((paths.match(/"M[^"]+"/g) || []).length === 4, "four suits, four distinct shapes");
ok(/'<span class="suit">' \+ SUITS\[s\]/.test(js), "the card face shows the drawn suit");
ok(/\.card \.suit svg\.suitic\{/.test(html), "the drawn suit is sized to the card");
ok(/t\.phase === "join" \? '<i class="live"><\/i>' : t\.phase === "showdown" \? icon\("cards", 14\) : t\.phase === "over" \? icon\("flag", 14\)/.test(js), "the lobby tags are the drawn dot, cards and flag");
ok(/tb\.phase === "join"\) \$\("gStatus"\)\.insertAdjacentHTML\("afterbegin", '<i class="live"><\/i>'\)/.test(js), "an open table's status wears the drawn dot");
ok(/icon\("crown", 12\)/.test(js), "the pot leader wears the drawn crown");
ok(/innerHTML = icon\("trophy", 16\) \+ " " \+ esc\(/.test(js), "a practice win shows the drawn trophy, with its text escaped");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

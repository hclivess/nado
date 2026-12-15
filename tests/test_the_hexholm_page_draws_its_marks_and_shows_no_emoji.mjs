/*
 * The Hexholm page draws its marks and shows no emoji (#233 — the operator, 2026-12-13: "those emojis are … do proper
 * graphics").
 * Pinned:
 *   - hexholm.html, hexholm.js, hexholm-engine.js and every language of the hexholm table carry no pictographic emoji,
 *     typed or escaped (\u{1F…} / \uD83…) — typographic ✓ ✗ ▶ may stay;
 *   - a resource is its drawn icon in its tile's hue (RI), everywhere a resource used to be an emoji, ports included;
 *   - a seat is its colour square, drawn from SEAT_COL, and the duel cfg marks are those squares;
 *   - the dice show drawn pips (the typed ⚀–⚅ faces are emoji on some systems);
 *   - removing an emoji never glued a closing tag to the next word, never left a double space, and lost no placeholder.
 * Run: node tests/test_the_hexholm_page_draws_its_marks_and_shows_no_emoji.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => readFileSync(join(ROOT, p), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const PIC = /[\u{1F000}-\u{1FAFF}☀-☄☆-⛿✀-✒✔✖✙-➿⬀-⯿⏩-⏺⚀-⚅]|⃣|\\u\{1F|\\uD83[C-E]/u;
const shown = (src) => src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/[^"'`]*$/, "")).join("\n");

const html = rd("static/hexholm.html"), js = rd("static/hexholm.js"), eng = rd("static/hexholm-engine.js");
for (const [f, src] of [["hexholm.html", html], ["hexholm.js", js], ["hexholm-engine.js", eng]]) {
  const hit = shown(src).split("\n").filter((l) => PIC.test(l));
  ok(!hit.length, `${f}: no emoji in what it shows ${hit.slice(0, 2).map((l) => l.trim().slice(0, 70)).join(" | ")}`);
}
ok(!/RES_ICON/.test(js + eng), "the emoji resource table is gone from the engine and the page");
ok(/return t \? String\(t\) : "W";/.test(eng) && /const atL = [^\n]*icon\("flag", 13\)/.test(js), "the Wastes in a log line is a drawn flag, not an emoji");

const T = JSON.parse(rd("static/i18n_games/hexholm.json"));
const all = Object.entries(T).flatMap(([l, keys]) => Object.entries(keys).map(([k, v]) => [l, k, v]));
const bad = all.filter(([, , v]) => PIC.test(v)).map(([l, k]) => l + ":" + k);
ok(Object.keys(T).length === 17 && !bad.length, `no emoji in any language of the hexholm strings ${bad.slice(0, 6)}`);
const glued = all.filter(([l, , v]) => !["zh", "ja", "ko"].includes(l) && /<\/(b|a|span)>[\p{L}\p{N}]/u.test(v)).map(([l, k]) => l + ":" + k);
ok(!glued.length, `no string lost the space after a closing tag ${glued.slice(0, 6)}`);
// a suffix like " · live" starts with its space on purpose; what an emoji's removal would leave is a space the English lacks
const dbl = all.filter(([l, k, v]) => /\S  \S/.test(v) || (/^\s/.test(v) && !/^\s/.test(T.en[k])) || (/\s$/.test(v) && !/\s$/.test(T.en[k]))).map(([l, k]) => l + ":" + k);
ok(!dbl.length, `no string kept a double space or an edge space its English lacks ${dbl.slice(0, 6)}`);
const phLost = all.filter(([, k, v]) => !(T.en[k].match(/\{\w+\}/g) || []).every((x) => v.includes(x))).map(([l, k]) => l + ":" + k);
ok(!phLost.length, `no language lost a placeholder ${phLost.slice(0, 6)}`);

const { ICON_NAMES, icon, dieFace } = await import(pathToFileURL(join(ROOT, "static", "icons.js")).href);
const RES_IC = (js.match(/const RES_IC = \[([^\]]*)\]/) || [])[1] || "";
const names = RES_IC.match(/"(\w+)"/g)?.map((s) => s.slice(1, -1)) || [];
ok(names.length === 5 && names.every((n) => ICON_NAMES.includes(n) && /<svg /.test(icon(n))), `the five resources are drawn icons (${names})`);
ok(["road", "house", "keep", "scroll", "scales", "skip", "calendar", "target", "hex", "medal", "megaphone", "trophy", "unlock", "flag"].every((n) => ICON_NAMES.includes(n)), "every action, badge and mode mark the page uses is in the icon set");
ok(/const RI = \(r, s = 14\) => [^\n]*<span class="rs r\$\{r\}">\$\{icon\(RES_IC\[r\], s\)\}/.test(js) && (js.match(/\bRI\(/g) || []).length >= 15, "a resource is shown as its drawn icon wherever it appears");
ok(/<g class="rs r\$\{t\}">\$\{icon\(RES_IC\[t\]/.test(js), "a port on the board wears its resource's drawn icon");
ok(/const SEAT_MARK = SEAT_COL\.map\(/.test(js) && /marks: SEAT_MARK\.slice\(0, 2\)/.test(js), "a seat is its colour square, and the table's duel marks are those squares");
for (let n = 1; n <= 6; n++) {
  const f = dieFace(n, 16);
  if ((f.match(/<circle /g) || []).length !== n) ok(false, `die face ${n} draws ${n} pips`);
}
ok(/const DICE_F = \(d\) => dieFace\(d, 16\)/.test(js), "the dice show drawn pips, one to six");
ok(/\.rs\.r0\{color:/.test(html) && /\.seatm\{/.test(html), "the page colours each resource mark in its tile's hue");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

/*
 * The Sovereign page draws its marks and shows no emoji (#233 — the operator, 2026-12-13: "those emojis are … do proper
 * graphics").
 * Pinned:
 *   - sovereign.html, sovereign.js, its engine and art, and every language of the sovereign table carry no pictographic
 *     emoji, typed or escaped — typographic ✓ may stay;
 *   - every icon the page names is in the drawn set (an unknown name draws nothing);
 *   - a raid, strike or spy toast carries its mark as alertBar's <i data-ic> (alertBar sets text, so an inline <svg>
 *     there would show as source), and the stats, tiles and tables draw icon();
 *   - the modal notes (costEach, costEachRkt, unitPriceNote) stay plain text: the modal sets text, so no mark goes there;
 *   - removing an emoji left no edge or double space and lost no placeholder.
 * Run: node tests/test_the_sovereign_page_draws_its_marks_and_shows_no_emoji.mjs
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

const html = rd("static/sovereign.html"), js = rd("static/sovereign.js");
for (const [f, src] of [["sovereign.html", html], ["sovereign.js", js], ["sovereign-engine.js", rd("static/sovereign-engine.js")], ["sovereign-art.js", rd("static/sovereign-art.js")]]) {
  const hit = shown(src).split("\n").filter((l) => PIC.test(l));
  ok(!hit.length, `${f}: no emoji in what it shows ${hit.slice(0, 2).map((l) => l.trim().slice(0, 70)).join(" | ")}`);
}

const { ICON_NAMES, icon } = await import(pathToFileURL(join(ROOT, "static", "icons.js")).href);
const used = new Set([...js.matchAll(/\bicon\("(\w+)"/g), ...js.matchAll(/data-ic=\\?"(\w+)\\?"/g)].map((m) => m[1]));
const unknown = [...used].filter((n) => !ICON_NAMES.includes(n) || !/<svg /.test(icon(n)));
ok(used.size >= 25 && !unknown.length, `every one of the ${used.size} marks the page names is drawn ${unknown}`);
ok(/import \{ icon \} from "\.\/icons\.js"/.test(js), "the page imports the drawn icon set");
const toasts = js.split("\n").filter((l) => /alertBar\(/.test(l) && /E\.OP\./.test(l) || /alertBar\("<i data-ic/.test(l));
ok(toasts.length >= 10 && toasts.every((l) => !/icon\(/.test(l)) && toasts.every((l) => /<i data-ic=/.test(l)),
   "every raid, strike, missile and spy toast carries alertBar's mark, never an inline <svg>");
ok(!/p\.push\([^\n]*icon\(/.test(js) && (js.match(/p\.push\([^\n]*<i data-ic=/g) || []).length === 4, "the loot in a toast is marked the way alertBar draws");
ok((js.match(/'<span class="stat[^']*">' \+ icon\(/g) || []).length >= 14, "the nation's stats each draw their mark");

const T = JSON.parse(rd("static/i18n_games/sovereign.json"));
const all = Object.entries(T).flatMap(([l, keys]) => Object.entries(keys).map(([k, v]) => [l, k, v]));
const bad = all.filter(([, , v]) => PIC.test(v)).map(([l, k]) => l + ":" + k);
ok(Object.keys(T).length === 17 && !bad.length, `no emoji in any language of the sovereign strings ${bad.slice(0, 6)}`);
const dbl = all.filter(([l, k, v]) => /\S  \S/.test(v) || (/^\s/.test(v) && !/^\s/.test(T.en[k])) || (/\s$/.test(v) && !/\s$/.test(T.en[k]))).map(([l, k]) => l + ":" + k);
ok(!dbl.length, `no string kept a double space or an edge space its English lacks ${dbl.slice(0, 6)}`);
const phLost = all.filter(([, k, v]) => !(T.en[k].match(/\{\w+\}/g) || []).every((x) => v.includes(x))).map(([l, k]) => l + ":" + k);
ok(!phLost.length, `no language lost a placeholder ${phLost.slice(0, 6)}`);
ok(["costEach", "costEachRkt", "unitPriceNote"].every((k) => /^\{[cp]\}/.test(T.en["sov." + k]) && !/<|icon/.test(T.en["sov." + k])), "the modal's cost notes are plain text that opens on the amount");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

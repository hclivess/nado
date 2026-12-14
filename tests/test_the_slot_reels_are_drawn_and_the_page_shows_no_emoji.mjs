/*
 * The slot reels are drawn and the page shows no emoji (#233 — the operator, 2026-12-13: "those emojis are … do proper
 * graphics"). The reels are the game's art, so they are drawn in colour (static/slotsyms.js), one picture on every OS.
 * Pinned:
 *   - seven drawn symbols in the contract's order (0 cherry … 6 seven), each an SVG with no emoji in it, plus a blank
 *     reel and a spinning strip that holds the set twice (the seamless loop the CSS's -686 px scroll needs);
 *   - slots.html, slots.js and every language of the slots table (and the shared practice heading) carry no
 *     pictographic emoji — the keycap 7️⃣ included, which a plain emoji range misses; typographic ✓ may stay;
 *   - the strings that show a symbol take it as a placeholder ({s7}, {cherry}, {weights}) in all 17 languages, and the
 *     page paints them with the art on load and on a language change, from the contract's own reel weights.
 * Run: node tests/test_the_slot_reels_are_drawn_and_the_page_shows_no_emoji.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => readFileSync(join(ROOT, p), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const PIC = /[\u{1F000}-\u{1FAFF}☀-☄☆-⛿✀-✒✔✖✙-➿⬀-⯿⏩-⏺]|⃣/u;

const { SYM_SVG, SYM_NAMES, SYM_BLANK, SYM_STRIP, symLine } = await import(pathToFileURL(join(ROOT, "static", "slotsyms.js")).href);
ok(SYM_SVG.length === 7 && SYM_NAMES.join() === "cherry,lemon,orange,grapes,bell,diamond,seven", "seven drawn symbols, in the contract's order");
ok(SYM_SVG.concat([SYM_BLANK]).every((s) => /^<svg class="sym" viewBox="0 0 64 64"/.test(s) && /fill="#/.test(s) && !PIC.test(s)), "each is a coloured SVG, never an emoji");
ok(new Set(SYM_SVG).size === 7, "no two symbols share a drawing");
ok((SYM_STRIP.match(/<svg /g) || []).length === 14, "the spinning strip holds the set twice, for a seamless loop");
ok(symLine([6, 6, 6], "") === SYM_SVG[6].repeat(3), "a win line is drawn from the same symbols");

const html = rd("static/slots.html"), js = rd("static/slots.js");
const shown = (src) => src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/[^"'`]*$/, "")).join("\n");
for (const [f, src] of [["slots.html", html], ["slots.js", js]]) {
  const hit = shown(src).split("\n").filter((l) => PIC.test(l));
  ok(!hit.length, `${f}: no emoji in what it shows ${hit.slice(0, 2).map((l) => l.trim().slice(0, 70)).join(" | ")}`);
}
ok(/@keyframes reelspin\{0%\{transform:translateY\(-686px\)\}/.test(html) && /\.reel \.strip i\{display:grid;place-items:center;height:98px\}/.test(html),
  "the strip scrolls exactly seven 98-px stops");

const T = JSON.parse(rd("static/i18n_games/slots.json")), S = JSON.parse(rd("static/i18n_games/sdk.json"));
const bad = [];
for (const [l, keys] of Object.entries(T)) for (const [k, v] of Object.entries(keys)) if (PIC.test(v)) bad.push(l + ":" + k);
for (const [l, keys] of Object.entries(S)) if (PIC.test(keys["sdk.prHead"] || "")) bad.push(l + ":sdk.prHead");
ok(Object.keys(T).length === 17 && !bad.length, `no emoji in any language of the slots strings ${bad.slice(0, 6)}`);
const ph = { "slots.sub": "{s7}", "slots.two7": "{s7}", "slots.one7": "{s7}", "slots.twoCherry": "{cherry}", "slots.reelWeights": "{weights}" };
const miss = Object.entries(T).flatMap(([l, keys]) => Object.entries(ph).filter(([k, p]) => !(keys[k] || "").includes(p)).map(([k]) => l + ":" + k));
ok(!miss.length, `every language places the drawn symbol where its string shows one ${miss.slice(0, 6)}`);
for (const k of Object.keys(ph)) ok(new RegExp(`data-i18n-sym="${k.replace(".", "\\.")}"`).test(html), `${k} is painted with the art, not set as text`);
ok(/window\.addEventListener\("nado-lang", paintSymText\)/.test(js), "the painted strings follow a language change");
const symOf = (js.match(/const symOf = \(r\) => ([^;]+);/) || [])[1], W = (js.match(/const W = \[([\d, ]+)\]/) || [])[1];
if (symOf && W) {
  const f = new Function("r", "return " + symOf), count = Array(7).fill(0);
  for (let r = 0; r < 64; r++) count[f(r)]++;
  ok(count.join() === W.replace(/ /g, ""), `the weights shown (${W}) are the contract's reel (${count})`);
} else ok(false, "symOf and the shown weights are both found");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

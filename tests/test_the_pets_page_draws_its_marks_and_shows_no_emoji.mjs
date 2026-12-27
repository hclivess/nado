/*
 * The pets page draws its marks and shows no emoji (#233 — the operator, 2026-12-13: "those emojis are … do proper
 * graphics"). The pets themselves were always drawn; what was emoji was everything around them.
 * Pinned:
 *   - pets.html, pets.js and every language of the pets table carry no pictographic emoji (typographic ✓ ✗ † may stay);
 *     the species emoji in pets-genes.js stay as data (that file mirrors the contract byte for byte) and nothing shows them;
 *   - a resource is a UNIT beside a number ("{t} <timber>"), so the cost and re-roll strings keep a drawn mark for it in
 *     all 17 languages rather than losing it;
 *   - those marks are filled wherever they land: alertBar draws a mark in its text without ever parsing markup (a var can
 *     hold a player's name), and a page rendering after load gets its marks filled by an observer;
 *   - resources, trades and gear are drawn icons; a pet's name in a line wears a small copy of its own drawing;
 *   - removing an emoji never glued a closing tag to the next word, and no placeholder was lost but {emoji}.
 * Run: node tests/test_the_pets_page_draws_its_marks_and_shows_no_emoji.mjs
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

const html = rd("static/pets.html"), js = rd("static/pets.js"), dapp = rd("static/nadodapp.js");
for (const [f, src] of [["pets.html", html], ["pets.js", js]]) {
  const hit = shown(src).split("\n").filter((l) => PIC.test(l));
  ok(!hit.length, `${f}: no emoji in what it shows ${hit.slice(0, 2).map((l) => l.trim().slice(0, 70)).join(" | ")}`);
}
ok(!/\b(an|animal)\.e\b/.test(js) && !/emoji:/.test(js), "nothing shows a species emoji (pets-genes.js keeps them only as data)");

const T = JSON.parse(rd("static/i18n_games/pets.json"));
const bad = Object.entries(T).flatMap(([l, keys]) => Object.entries(keys).filter(([, v]) => PIC.test(v)).map(([k]) => l + ":" + k));
ok(Object.keys(T).length === 17 && !bad.length, `no emoji in any language of the pets strings ${bad.slice(0, 6)}`);
const glued = Object.entries(T).filter(([l]) => !["zh", "ja", "ko"].includes(l)).flatMap(([l, keys]) => Object.entries(keys).filter(([, v]) => /<\/(b|a|span)>[\p{L}\p{N}]/u.test(v)).map(([k]) => l + ":" + k));
ok(!glued.length, `no string lost the space after a closing tag ${glued.slice(0, 6)}`);
const UNITS = { "pets.needFuse": ["log", "rock", "pick", "spark"], "pets.needReroll2": ["spark", "log", "rock", "pick"], "pets.needReroll": ["spark", "log", "rock"], "pets.needOre": ["pick"], "pets.fuseFor": ["pick"], "pets.rerollFor": ["spark"], "pets.rerollAgain": ["spark"] };
const unitMiss = Object.entries(T).flatMap(([l, keys]) => Object.entries(UNITS).filter(([k, ics]) => !ics.every((ic) => (keys[k] || "").includes(`<i data-ic="${ic}"></i>`))).map(([k]) => l + ":" + k));
ok(!unitMiss.length, `every language keeps a drawn mark for each resource a cost names ${unitMiss.slice(0, 6)}`);
const phLost = Object.entries(T).flatMap(([l, keys]) => Object.entries(keys).filter(([k, v]) => !(T.en[k].match(/\{\w+\}/g) || []).every((x) => v.includes(x))).map(([k]) => l + ":" + k));
ok(!phLost.length && !Object.values(T).some((k) => /\{emoji\}/.test(k["pets.hatchReveal"])), `no language lost a placeholder; {emoji} is gone from the hatch line ${phLost.slice(0, 6)}`);

const { ICON_NAMES, icon } = await import(pathToFileURL(join(ROOT, "static", "icons.js")).href);
ok(["log", "rock", "grain", "pick", "spark", "bolt", "sword", "shield", "heart", "gem", "egg", "meat"].every((n) => ICON_NAMES.includes(n) && /<svg /.test(icon(n))), "the icon set draws every resource, trade, gear slot, power, egg and food");
const tbl = (name) => (js.match(new RegExp("const " + name + " = \\[([\\s\\S]*?)\\];")) || [])[1] || "";
ok(["RES", "TRADES", "GEAR_KIND"].every((n) => (tbl(n).match(/ic: "\w+"/g) || []).length === tbl(n).split("\n").filter((l) => /name:/.test(l)).length && !/icon:/.test(tbl(n))), "resources, trades and gear name a drawn icon, not an emoji");
ok(/const petMini = \(p, s = 18\) =>[\s\S]{0,120}<svg class="petmini"[^`]*\$\{drawOf\(p\.animal\)/.test(js) && (js.match(/petMini\(p, 18\)/g) || []).length >= 2, "a pet's name in a line wears a small copy of its own drawing");
ok(!/>👻</.test(js) && /class="ghostup"><path /.test(js), "the grave's ghost is drawn");

// a pet's drawing size reached the coin and the bolt on its card, and the price and the power were pushed out of sight (2026-12-27)
const petsPage = rd("static/pets.html");
ok(["stage", "pcard", "arena"].every((b) => petsPage.includes(`.${b} svg:not(.ic){width:`) && !petsPage.includes(`.${b} svg{width:`)) && /<svg class="ic"/.test(icon("coin", 12)), "a box that sizes the pet's drawing leaves the marks beside it at their own size");

// alertBar: the plain path stays textContent; a mark is split out as a node, the text around it stays text
ok(/el\.textContent = t\.icon \+ msg \+ " ";\n  if \(\/<i data-ic="\[a-zA-Z\]\+"><\\\/i>\/\.test\(msg\)\)/.test(dapp) && /document\.createTextNode\(part\)/.test(dapp), "alertBar draws a mark and keeps the rest as text");
const made = [];
const mkEl = (tag) => { const e = { tagName: tag, dataset: {}, children: [], _t: "", appendChild(c) { this.children.push(c); }, remove() {}, style: {} };
  Object.defineProperty(e, "textContent", { get() { return this._t; }, set(v) { this._t = v; this.children = []; } }); made.push(e); return e; };
globalThis.window = { addEventListener() {}, t: (k, d) => d };
globalThis.document = { getElementById: () => null, createElement: mkEl, createTextNode: (t) => ({ text: t }), body: { appendChild() {} }, documentElement: {}, querySelectorAll: () => [], addEventListener() {}, readyState: "complete" };
globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
await import("./protocol_hook.mjs");   // nadodapp.js imports the relay's /protocol.js
const { alertBar } = await import(pathToFileURL(join(ROOT, "static", "nadodapp.js")).href);
alertBar('Fusing costs 3 <i data-ic="log"></i> for <b>x</b> & <img src=x onerror=alert(1)>');
const bar = made.find((e) => e.tagName === "div");
const kids = bar ? bar.children : [];
ok(kids.length >= 3 && kids[0].text === "Fusing costs 3 " && kids[1].tagName === "i" && /<svg /.test(kids[1].innerHTML) && kids[2].text === " for <b>x</b> & <img src=x onerror=alert(1)> ", "…a cost reads \"3 <drawn log>\", and markup in the rest is shown as text, never parsed");
ok(/new MutationObserver\(\(muts\) => \{\n    if \(!muts\.some[^\n]*\n    document\.querySelectorAll\("i\[data-ic\]:empty"\)/.test(dapp), "marks in content rendered after load are filled by an observer");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

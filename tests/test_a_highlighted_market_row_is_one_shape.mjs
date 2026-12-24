// The highlighted row of the DEX's token list had its number in a small detached block with a gap beside it, under a header
// with round ends (operator 2026-12-24). The cause: a table cell laid out as a flex box shrinks to its text. Pins that no
// cell of the list is one on any width, and that both ends of the row are rounded as the header's are.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const page = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "static", "dex.html");
const css = readFileSync(page, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
let fails = 0;
const check = (name, ok, got = "") => { if (!ok) fails++; console.log(`${ok ? "ok  " : "FAIL"} ${name} ${got}`); };

const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
const list = rules.filter(([s]) => s.includes("#marketsCard .mt-table"));
const flex = list.filter(([s, b]) => /\btd(\.c-\w+)?(:hover)?$/.test(s) && /display:\s*(inline-)?(flex|grid)/.test(b));
check("no cell of the token list is a flex box", !flex.length, flex.map(([s]) => s).join(" | "));
const anyFlex = rules.filter(([s, b]) => /^\.mt-table.*\btd(:[\w-]+)?$/.test(s) && /display:\s*(inline-)?(flex|grid)/.test(b));
check("nor any cell of a trades list: its row line stays in one piece", !anyFlex.length, anyFlex.map(([s]) => s).join(" | "));
const round = (cell, side) => list.some(([s, b]) => s.endsWith(cell) && b.includes(`border-start-${side}-radius:14px`) && b.includes(`border-end-${side}-radius:14px`));
for (const [who, first, last] of [["header", "th:first-child", "th:last-child"], ["row", "tr.mrow td:first-child", "tr.mrow td:last-child"],
  ["phone header", "th.c-name", "th.c-h24"], ["phone row", "tr.mrow td.c-name", "tr.mrow td.c-h24"]])
  check(`the ${who} is rounded at both ends`, round(first, "start") && round(last, "end"));
if (fails) { console.log(`${fails} failed`); process.exit(1); }
console.log("ALL PASS");

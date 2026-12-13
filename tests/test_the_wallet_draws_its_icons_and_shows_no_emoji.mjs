/* The wallet draws its icons and shows no emoji (static/icons.js; #233 — the operator, 2026-12-13: "those emojis are …
 * do proper graphics"). Pinned:
 *   - no pictographic emoji in what the wallet or the DEX shows: their markup, the strings their scripts write, and every
 *     language of every wallet string table (static/i18n/*.json) and the DEX's (static/i18n_games/dex.json). Typographic
 *     marks a page uses as text (✓ ✕ ✗ ✘ ★ → ·) are not emoji and may stay;
 *   - every icon the wallet asks for by name exists in the one drawn set, and the set draws line icons in the text's own
 *     colour (stroke = currentColor) — so they follow the theme and look the same on every platform;
 *   - the medals are numbered discs, the history rows and the earn badges draw icons.
 * Run: node tests/test_the_wallet_draws_its_icons_and_shows_no_emoji.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => readFileSync(join(ROOT, p), "utf8");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
const PIC = /[\u{1F000}-\u{1FAFF}☀-☄☆-⛿✀-✒✔✖✙-➿⬀-⯿⏩-⏺]/u;
const shown = (src) => src.replace(/<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, (m) => "\n".repeat((m.match(/\n/g) || []).length)).split("\n")
  .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && !/const torture = /.test(l))     // comments; the serializer's self-test vector
  .map((l) => l.replace(/\/\/[^"'`]*$/, "")).join("\n");
for (const f of ["static/interface.html", "static/interface.js", "static/dex.html", "static/dex.js", "static/airdrop.html", "static/api.html"]) {
  const hit = shown(rd(f)).split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => PIC.test(l));
  check(`${f}: no emoji in what it shows`, !hit.length, hit.slice(0, 4).map(([n, l]) => n + ": " + l.trim().slice(0, 80)).join(" | "));
}
const tables = readdirSync(join(ROOT, "static", "i18n")).filter((f) => f.endsWith(".json")).map((f) => "static/i18n/" + f).concat(["static/i18n_games/dex.json"]);
const bad = [];
for (const f of tables) {
  const t = JSON.parse(rd(f));
  for (const [l, keys] of Object.entries(t)) for (const [k, v] of Object.entries(keys)) if (PIC.test(String(v))) bad.push(`${f.split("/").pop()} ${l}:${k}`);
}
check(`no emoji in any language of the ${tables.length} wallet and DEX string tables`, !bad.length, bad.slice(0, 8).join(", "));
const { icon, medal, ICON_NAMES } = await import(pathToFileURL(join(ROOT, "static", "icons.js")).href);
const js = rd("static/interface.js");
const used = [...new Set([...js.matchAll(/\bicon\("(\w+)"/g)].map((m) => m[1]).concat([...js.matchAll(/HIST_ICON = \{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1])))
  .concat([...(js.match(/const EARN_BADGES = \[[\s\S]*?\];/) || [""])[0].matchAll(/\[\d+, "(\w+)"/g)].map((x) => x[1])))];
const unknown = used.filter((n) => !ICON_NAMES.includes(n));
check(`every icon the wallet asks for (${used.length}) is in the drawn set`, used.length >= 25 && !unknown.length, unknown.join(", "));
check("the set draws line icons in the text's own colour", ICON_NAMES.every((n) => /stroke="currentColor"/.test(icon(n)) && /<svg /.test(icon(n)) && !PIC.test(icon(n))));
check("the podium medals are numbered discs (1 2 3), the rest a rank", /<circle/.test(medal(1)) && />1<\/text>/.test(medal(1)) && />3<\/text>/.test(medal(3)) && medal(4) === "#4");
check("history rows and earn badges draw their icons", /icon\(HIST_ICON\[info\.type\] \|\| "dot", 16\)/.test(js) && /i\.innerHTML = icon\(ic, 16\)/.test(js) && /medalIcon\(rank\)/.test(js));
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

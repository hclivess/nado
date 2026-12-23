/*
 * Every country has its flag, drawn by a font we serve (operator 2026-12-15: "slovenia has no flag in the explorer", then
 * "why are you not using the emojis for this" — 51 of 249 countries were hand-drawn SVG and the rest a letter badge).
 * The flag is the country's emoji; Windows has no flag glyphs of its own (it prints "NL"), so static/flags.js serves
 * "Twemoji Country Flags" (static/flags.woff2) with a unicode-range of the regional indicators only. Pinned:
 *   - every ISO 3166-1 code (all 249) is a flag, never the letter badge, and the emoji is that country's (NL -> 🇳🇱);
 *   - the font is in static/, is a woff2, carries its CC BY licence, and is declared for the regional indicators ONLY;
 *   - Slovenia, Slovakia and Russia — one set of stripes — are three different flags.
 * The font's coverage of all 249 was checked by rendering them in a browser with the font alone (2026-12-15).
 * Run: node tests/test_every_country_has_its_flag_drawn_by_a_font_we_serve.mjs
 */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const appended = [];
globalThis.document = { head: { appendChild: (n) => appended.push(n) }, createElement: () => ({}) };
const { flagSvg, flagEmoji } = await import(pathToFileURL(join(root, "static", "flags.js")).href);
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const iso = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
ok(iso.length === 249, "the ISO 3166-1 list is all 249 codes");
const bad = iso.filter((cc) => !/class="cc-flag"/.test(flagSvg(cc)) || !flagSvg(cc).includes(flagEmoji(cc)));
ok(!bad.length, `every one of the 249 is a flag, never the letter badge ${bad}`);
ok(flagEmoji("NL") === "\u{1F1F3}\u{1F1F1}" && flagEmoji("si") === "\u{1F1F8}\u{1F1EE}", "the emoji is the country's own (NL, and a lower-case si)");
ok(flagSvg("") === "" && flagSvg("N1") === "" && flagSvg("NLD") === "", "anything that is not two letters is not a flag");

const font = join(root, "static", "flags.woff2");
ok(existsSync(font) && readFileSync(font).subarray(0, 4).toString() === "wOF2", "the flag font is served from static/ as a woff2 (no outside host)");
ok(/CC BY 4\.0/.test(readFileSync(join(root, "static", "flags.LICENSE.md"), "utf8")), "...with the Twemoji art's CC BY 4.0 attribution beside it");
// declared in the one sheet every page wears (static/theme.css), so flags.js adds none of its own
const faces = readFileSync(join(root, "static", "theme.css"), "utf8").match(/@font-face\s*\{[^}]*flags\.woff2[^}]*\}/g) || [];
ok(appended.length === 0 && faces.length === 1 && /unicode-range:\s*U\+1F1E6-1F1FF;?\s*\}/.test(faces[0]),
  "the font is declared once, for the regional indicators only — it draws no other character on the page");

const [si, sk, ru] = ["SI", "SK", "RU"].map(flagSvg);
ok(si !== ru && sk !== ru && si !== sk, "Slovenia, Slovakia and Russia — one set of stripes — are three different flags");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

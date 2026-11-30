/*
 * test_the_forest_reads_dark_green_as_the_reference.mjs — the Chlorophyll bar (operator 2026-11-21): its forest measures
 * rgb (44, 56, 30); ours, photographed under a clear sun 2026-11-22, read pale lime (64, 96, 61) — broadleaf leaves painted
 * at 30-44 % lightness, birch 34-48 %, and the far cards baked under a hemisphere light of 2.6 and then lit again in the
 * scene. Read from static/land.js:
 *   1. the broadleaf leaves are painted no lighter than 34 %, the birch no lighter than 40 % (paintLeaves);
 *   2. the far trees' pictures are baked under a light below 2 (bakeForest), so the scene's own light is the one that shows.
 * Run: node tests/test_the_forest_reads_dark_green_as_the_reference.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "static", "land.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const pl = page.slice(page.indexOf("function paintLeaves"), page.indexOf("// 2: needle spray", page.indexOf("function paintLeaves")));
const ls = [...pl.matchAll(/l = (\d+) \+ R\(\) \* (\d+)/g)].map((m) => Number(m[1]) + Number(m[2]));
ok(ls.length >= 2 && ls[0] <= 34 && ls[1] <= 40, `broadleaf leaves at most ${ls[0]} % light, birch at most ${ls[1]} % (were 44 and 48)`);
const bake = page.slice(page.indexOf("async function bakeForest"), page.indexOf("async function bakeForest") + 1500).match(/HemisphereLight\(0x[0-9a-f]+, 0x[0-9a-f]+, ([\d.]+)\)/);
ok(bake && Number(bake[1]) < 2, `the far trees' pictures are baked under a light of ${bake && bake[1]} (was 2.6: lit twice, they read pale)`);
// 3. under the sky's blue fill the far cards and the canopy read grey-green (72, 86, 76): both carry almost no blue
// (2.6, 1.75, 1.1, was 2.0, 1.25, 0.75 — 2026-11-25: like for like against the shot's near wood (50, 63, 37) the vale's wood
// measured (17, 27, 8) / (27, 47, 17), clouds and sun shadows off alike; now (26, 43, 14) / (31, 58, 20))
// (6.0, 1.84, 2.4, 2026-11-30: with the crowns closed the vale's far wood measured (18, 54, 13) — red 0.34 of green,
// saturation 0.80 — beside the shot's distant forest (45, 57, 30), 0.79 and 0.48; now (38, 56, 20), 0.69 and 0.67)
// (6.9, 1.84, 3.2 later that day: (42, 60, 22) -> (44, 57, 25), red/green 0.77 against the shot's 0.79)
ok(page.includes("const lit = s.rgb.mul(TSL.attribute(\"color\", \"vec3\")).mul(TSL.vec3(6.9 / LEAF_WARM[0], 1.84 / LEAF_WARM[1], 3.2 / LEAF_WARM[2]));") && page.includes("m.colorNode = shadeByClouds(underShade);"),   // (lit, then its foot in the canopy's shade, 2026-11-23)
  "the far cards' pictures are lit toward the shot's muted olive wood (red x6.9, green x1.84, blue x3.2), measured against the reference");
const cv = page.match(/m\.colorNode = shadeByClouds\(TSL\.vec3\(([\d.]+), ([\d.]+), ([\d.]+)\)\.mul\(TSL\.attribute\("color", "vec3"\)\)\);/);
ok(cv && Number(cv[3]) < Number(cv[2]) * 0.2 && Number(cv[1]) <= Number(cv[2]) * 1.2, `the canopy is a dark olive with almost no blue (${cv && cv.slice(1).join(", ")})`);
// the near crowns' leaves lit LEAF_LIT x their painted colour (2026-11-25: the vale's wood of near models measured (30, 57, 21)
// against the shot's near wood (50, 63, 37), clouds and shadows off alike; at 1.35, (36, 69, 22) — greener, no paler)
// (then x LEAF_WARM, 2026-11-29: the near crowns red 0.36 of their green -> 0.50, beside the shot's meadow trees at 0.83 — and
// the far cards, baked through the same material, divide it back out so the far woods keep the (2.6, 1.75, 1.1) measured above)
{ const m = /const LEAF_LIT = ([\d.]+), LEAF_WARM = \[([\d.]+), ([\d.]+), ([\d.]+)\];/.exec(page);
  // (up to 1.9 since 2026-11-30: with the crowns closed and matte — no white sheen to read as pale lime — the near oak's
  // brightest tenth reached the shot's (106 against 105) at 1.8, and the far wood its light (p50 45 against 44))
  ok(!!m && +m[1] >= 1.2 && +m[1] <= 1.9 && +m[2] > 1.5 * +m[3] && page.includes('leaves.colorNode = shadeByClouds(s.rgb.mul(TSL.attribute("color", "vec3")).mul(LEAF_LIT).mul(TSL.vec3(...LEAF_WARM)));'),
    `a near crown's leaves are lit ${m ? m[1] : "?"}x their painted colour (1.2-1.9: the shot's wood, not a pale lime), warmed ${m ? m.slice(2).join(", ") : "?"} toward the shot's olive`); }
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

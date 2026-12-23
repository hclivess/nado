/*
 * test_the_far_trees_cost_a_slow_page_two_triangles_each_and_change_form_without_moving.mjs — FEWER TRIANGLES, FEWER REBUILDS
 * (#150, operator 2026-12-23: "fps very bad"). Counted with the real mesher, the far trees were 1.78 million triangles of a
 * meadow on Medium, the preset a slow page is sent to, and a preset switch meshed the ground twice over:
 *   1. a far tile in its light form (forestTile `bill`) draws each tree with one card, two triangles where there were eight;
 *   2. …the same trees at the same roots, with the same pictures, sizes and shade: a tile that changes form does not move one;
 *   3. in a real meadow Medium's far trees are under a fifth of what they were;
 *   4. the page asks for the light form past billFrom, never inside the sun's shadows, with a margin so pacing does not rebuild;
 *   5. the old form stands until the new one arrives, and the count of trees follows;
 *   6. a preset is applied whole and in one pass, the view first; High <-> Ultra keep the sun's shadow node;
 *   7. a pass FXAA finishes is not multisampled as well; the shadow cascades are not asked for before they have a camera;
 *   8. a phone's benchmark starts at Medium.
 *
 * Run: node tests/test_the_far_trees_cost_a_slow_page_two_triangles_each_and_change_form_without_moving.mjs
 */
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const S = join(dirname(fileURLToPath(import.meta.url)), "..", "static");
const F = await import(join(S, "land-forest.js")), page = readFileSync(join(S, "land.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS  " : "FAIL  ") + m); if (!c) fails++; };
const U = 54260, V = 80600, T = F.TILE, tu = Math.floor(U / T), tv = Math.floor(V / T);   // a wooded meadow

// 1-2. one tile, both forms
const a = F.forestTile(0, tu, tv), b = F.forestTile(0, tu, tv, true), all = b.n + b.mantle;
ok(a.n > 50 && a.n === b.n && a.mantle === b.mantle, `the same trees stand in both forms (${a.n}, and ${a.mantle} mantles)`);
ok(b.idx.length === all * 6 && a.idx.length === all * 24 && b.pos.length === all * 12, "one card of two triangles a tree, where the crossed cards are eight");
ok(Math.max(...b.idx) < b.pos.length / 3, "…every corner named exists");
const f4 = (x) => Math.fround(x).toFixed(4);
let place = 0, size = 0, pict = 0, up = 0;
for (let i = 0; i < all; i++) for (let c = 0; c < 4; c++) {
  const x = i * 8 + c, y = i * 4 + c, of = (o, m, d) => m.off[o * 3 + d];
  if ([0, 1, 2].some((d) => a.pos[x * 3 + d] !== b.pos[y * 3 + d]) || a.root[x * 2] !== b.root[y * 2] || a.root[x * 2 + 1] !== b.root[y * 2 + 1]) place++;
  const n = [0, 1, 2].map((d) => b.nor[y * 3 + d]), h = [0, 1, 2].reduce((q, d) => q + of(x, a, d) * n[d], 0);
  const across = Math.sqrt(Math.max(0, [0, 1, 2].reduce((q, d) => q + of(x, a, d) ** 2, 0) - h * h));
  if (Math.abs(h - of(y, b, 1)) > 0.02 || Math.abs(across - Math.abs(of(y, b, 0))) > 0.05 || of(y, b, 2) !== 0) size++;
  if (a.uv[x * 2] !== b.uv[y * 2] || a.uv[x * 2 + 1] !== b.uv[y * 2 + 1] || [0, 1, 2].some((d) => f4(a.col[x * 3 + d]) !== f4(b.col[y * 3 + d]))) pict++;
  if (Math.abs(Math.hypot(...n) - 1) > 1e-3) up++;
}
ok(place === 0, "…at the same roots"); ok(size === 0, `…as wide and as tall (${size} corners differ)`);
ok(pict === 0, "…with the same picture, mirrored and shaded the same"); ok(up === 0, "…and the tree's vertical is what the card turns about");

// 3. Medium's far trees in that meadow, by the page's own rules
const num = (re, w) => { const m = page.match(re); ok(!!m, "the page's " + w + " is read from its source"); return m ? +m[1] : NaN; };
const range = num(/FOREST_RANGE = [^;]*?: (\d+)/, "far trees' reach"), near = num(/PHONE \|\| SET\.view <= 4 \? (\d+) : 256/, "distance to the light form");
let was = 0, now = 0;
for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
  const x = tu + i, y = tv + j, d = Math.hypot(Math.max(x * T - U, 0, U - (x + 1) * T), Math.max(y * T - V, 0, V - (y + 1) * T));
  if (d > range) continue;
  const n = F.forestTile(0, x, y, true); if (!n.n) continue;
  const cards = n.n + n.mantle;
  was += cards * 8; if (d <= range * 2 / 3) now += cards * (d > near ? 2 : 8);
}
ok(was > 1.5e6 && now < was / 5, `a meadow's far trees on Medium: ${Math.round(now / 1000)}k triangles, were ${Math.round(was / 1000)}k`);

// 4-5. the page
ok(/const billFrom = \(\) => Math\.max\([^\n]*\(SHADOW_Q\[SET\.shadows\] \|\| \{ far: 0 \}\)\.far\), BILL_BACK = \d+;/.test(page) && /near > B \+ \(f && !f\.bill \? BILL_BACK : 0\)/.test(page),
  "a tile takes the light form past the shadows' reach, with a margin");
ok(/const farCast = \(f\) => !f\.bill && SET\.shadows >= 2;/.test(page) && /f\.mesh\.castShadow = farCast\(f\);/.test(page), "…where it casts no shadow (a card that turns with the eye would swing it)");
const done = page.slice(page.indexOf("function forestDone("), page.indexOf("function forestDone(") + 2600);
ok(/if \(old\) \{ scene\.remove\(old\); old\.geometry\.dispose\(\); forestTrees -= f\.n; \}/.test(done) && /m\.bill \? matForestFar : matForest/.test(done), "the old form stands until the new one is built, then goes and is no longer counted");

// 6. a preset switch
const ap = page.slice(page.indexOf("function applyPreset("), page.indexOf("function applyPreset(") + 420);
ok(/\["view", /.test(ap) && ap.indexOf("Object.assign(SET, p)") < ap.indexOf("applySetting(k)") && ap.includes("SET[k] !== p[k]"), "a preset is written whole, then each change applied once, the view first");
ok((page.match(/applyPreset\(/g) || []).length === 5 && !/of Object\.entries\(GFX_PRESETS\[/.test(page), "…by the buttons, the governor and the benchmark alike");
ok(!/for \(const key of chunks\.keys\(\)\) request\(key\);/.test(page.slice(page.indexOf("function applySetting("), page.indexOf("function applySetting(") + 2500)), "…and the grass setting re-meshes only the chunks whose blades change");
ok(/csm\.lights\.length === q\.cascades\) \{\n[^\n]*mapSize\.set\(q\.map, q\.map\);\n\s*csm\.maxFar = q\.far; csm\.updateFrustums\(\);\n\s*return;/.test(page), "High <-> Ultra change the shadow maps and reach in place");

// 7-8.
ok(!/TSL\.pass\(scene, camera\)/.test(page) && (page.match(/TSL\.pass\(scene, camera, \{ samples: 0 \}\)/g) || []).length === 2 && page.includes("fxaa(grade("), "edges are smoothed once: the passes FXAA finishes take no samples");
ok(!/if \(csm\) csm\.updateFrustums/.test(page) && (page.match(/if \(csm && csm\.camera\) csm\.updateFrustums\(\)/g) || []).length === 2, "the cascades are asked for only once they have a camera (a resize before the first frame threw)");
ok(page.includes('PHONE ? BENCH_ORDER.slice(BENCH_ORDER.indexOf("medium")) : BENCH_ORDER'), "a phone's benchmark starts at Medium");

console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);

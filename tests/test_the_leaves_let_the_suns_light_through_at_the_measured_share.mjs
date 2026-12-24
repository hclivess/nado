/*
 * test_the_leaves_let_the_suns_light_through_at_the_measured_share.mjs — #183 step 4 ("leaves lit through (translucency)
 * instead of black cores"). land.js treeMaterials: a leaf card emits the sun's light coming THROUGH it, in its own colour,
 * at LEAF_THROUGH of what a front-lit leaf reflects — where the sun strikes the card squarely and the viewer looks toward
 * the sun through it — under the cloud shadow as its reflected light is. The share is from sources, not memory: a leaf
 * absorbs ~85 % of the light between 400 and 700 nm (Golden Delicious sun and shade leaves, mean absorptance > 85 %),
 * reflects ~10 %, and whole apple leaves let up to 2 % of the incident PAR through (Notton & Blanke 1992, Scientia
 * Horticulturae): transmitted against reflected is 0.2–0.5. This pins:
 *   1. LEAF_THROUGH lies in that range and the sources stand beside it;
 *   2. the term: the card's colour × the sun's light × max(0, −normalView·s) × LEAF_THROUGH — three's normalView already
 *      faces the camera on a back face (measured), so this is the sun's strike on the leaf's far side, scattered through
 *      diffusely (a leaf lit from behind glows from any angle; a forward-scatter term, and then a term that flipped the
 *      normal once more, each left a bush's inside black)
 *      — shaded by the clouds, as the leaves' emissive; the sun's direction in view space from the camera's view matrix;
 *      sky() sets the direction and the light every frame.
 * Run: node tests/test_the_leaves_let_the_suns_light_through_at_the_measured_share.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const page = readFileSync(join(ROOT, "static", "land.js"), "utf8");
const m = /const LEAF_THROUGH = ([0-9.]+);/.exec(page), T = m && Number(m[1]);
ok(m && T >= 0.2 && T <= 0.5, `LEAF_THROUGH is ${T}: transmitted against reflected, within the sources' 2–5 % against 10 %`);
const note = page.slice(page.indexOf("// LEAVES LIT THROUGH"), page.indexOf("const LEAF_THROUGH"));
ok(/absorbs ~85 %/.test(note) && /reflects ~10 %/.test(note) && /up to 2 % of the incident PAR/.test(note) && /Notton & Blanke 1992/.test(note) && /Golden Delicious/.test(note), "…with the sources beside it (the apple-leaf absorptance, Notton & Blanke 1992)");
// (any material: the near leaves are a matte Lambert one since 2026-11-30 — test_a_broadleaf_crown_is_a_closed_broad_dome)
const leaves = page.slice(page.indexOf("const leaves = new THREE.Mesh"), page.indexOf("return [bark, leaves];"));
ok(/const sunV = TSL\.cameraViewMatrix\.mul\(TSL\.vec4\(leafSun\.dir, 0\)\)\.xyz\.normalize\(\);/.test(leaves), "the sun's direction in view space comes from the camera's view matrix on the GPU");
ok(/const through = TSL\.clamp\(TSL\.normalView\.dot\(sunV\)\.negate\(\), 0, 1\);/.test(leaves) && !/TSL\.frontFacing/.test(leaves), "the sun's strike on the far side of the side seen: max(0, −normalView·s) with NO flip — three's normalView already faces the camera on a back face (read back on the WebGL2 backend: all four sun/camera cases right; a flip by frontFacing got every back wrong and left a bush's inside black)");
// (x LEAF_WARM since 2026-11-30: the leaf's colour as the reflected light has it — test_a_broadleaf_crown_is_a_closed_broad_dome 6)
ok(/leaves\.emissiveNode = shadeByClouds\(s\.rgb\.mul\(TSL\.attribute\("color", "vec3"\)\)\.mul\(TSL\.vec3\(\.\.\.LEAF_WARM\)\)\.mul\(leafSun\.rgb\)\.mul\(through\.mul\(LEAF_THROUGH\)\.add\(leafSun\.scatter\)\)\);/.test(leaves), "the light through the leaf: its (warmed) colour × the sun × through × LEAF_THROUGH, under the cloud shadow, as the leaves' emissive");
ok(/const lt = SET\.leaves \? 1 : 0;/.test(page) && /leafSun\.dir\.value\.copy\(sd\); leafSun\.rgb\.value\.set\(lt \* sun\.color\.r \* sun\.intensity, lt \* sun\.color\.g \* sun\.intensity, lt \* sun\.color\.b \* sun\.intensity\);/.test(page), "sky() sets the sun's direction and light for the leaves every frame, nothing with the setting off");
ok(/leaves: 1, sound: 1[,}]/.test(page) && /leaves: \[0, 1\] \}/.test(page) && /sel\("leaves", T\("gLeaves", "Leaves lit through"\), onOff\)/.test(page), "the setting: on by default, in the graphics panel after the clouds (#166)");
// the crown's own scattered sun (2026-12-23): without it a shaded leaf had the sky's fill alone and the tone curve took it to
// zero — 14 % of the meadow photo's leaves near-black, 1.3 % with it (the references: 0.4-1 %)
const sc = Number((/const LEAF_SCATTER = ([\d.]+);/.exec(page) || [])[1]);
ok(sc > 0.03 && sc < T, `a leaf in its crown's shadow gets the crown's scattered sun (${sc}), less than one lit through (${T})`);
// a broadleaf's card seen edge-on is a sliver of squashed leaves (2026-12-23): it fades out by its own plane, conifer sprays never
const eo = (/const EDGE_ON = \[([\d.]+), ([\d.]+)\];/.exec(page) || []).slice(1).map(Number);
ok(eo[0] > 0 && eo[0] < eo[1] && eo[1] <= 0.5, `a leaf card fades out between ${eo[1]} and ${eo[0]} of facing the eye, whole when turned 30 degrees or more`);
ok(/const plane = TSL\.cross\(TSL\.dFdx\(TSL\.positionView\), TSL\.dFdy\(TSL\.positionView\)\)\.normalize\(\);/.test(leaves)
   && /spray = TSL\.step\(0\.5, uv\.y\);/.test(leaves) && /leaves\.opacityNode = s\.a\.mul\(TSL\.max\(spray, TSL\.smoothstep\(EDGE_ON\[0\], EDGE_ON\[1\], facing\)\)\);/.test(leaves),
   "…measured on the card's own plane, a conifer's sprays left whole");
ok(/leafSun\.scatter\.value = 0;\s*renderer\.setRenderTarget\(rt\); renderer\.render\(sc, cam\); renderer\.setRenderTarget\(null\);\s*leafSun\.scatter\.value = LEAF_SCATTER;/.test(page), "…and the far trees' picture is taken without it: it is lit again in the scene");
ok(/matGrass\.emissiveNode = shadeByClouds\(card\.rgb\.mul\(TSL\.instanceColor\)\.mul\(leafSun\.rgb\)\.mul\(leafSun\.scatter\)\);/.test(page), "a blade of grass in shade gets the scattered sun as a leaf does, under the clouds' shadow");
ok(/bark\.emissiveNode = shadeByClouds\(wood\.mul\(leafSun\.rgb\)\.mul\(leafSun\.scatter\)\);/.test(page), "…and so does a trunk: the bark on its shaded side is seen");
const i18n = JSON.parse(readFileSync(join(ROOT, "static", "i18n_games", "land.json"), "utf8"));
ok(Object.keys(i18n).length === 17 && Object.values(i18n).every((t) => typeof t["land.gLeaves"] === "string" && t["land.gLeaves"].length > 2), "…named in all 17 languages");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

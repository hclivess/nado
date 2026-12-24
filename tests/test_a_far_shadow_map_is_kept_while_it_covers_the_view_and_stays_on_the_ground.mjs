/*
 * test_a_far_shadow_map_is_kept_while_it_covers_the_view_and_stays_on_the_ground.mjs — #150 ("fps very bad"). Every cascade
 * of the sun's shadow drew its whole box on every frame: two thirds of the town's draws. static/land-shadows.js has the
 * far cascades keep their map a few frames. The scene is camera-relative, so what this pins is:
 *   1. the near cascade draws every frame, the second every 2nd, the third every 4th, never both far ones at once when it can wait;
 *   2. a kept map reads the same ground point at the same texel while the eye moves (and does not without the shift);
 *   3. a view that turns or jumps out of the map, a new box, and an old map are drawn again at once;
 *   4. a map three has not drawn yet is never read as kept;
 *   5. land.js installs it on the cascades it builds.
 *
 * Run: node tests/test_a_far_shadow_map_is_kept_while_it_covers_the_view_and_stays_on_the_ground.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const S = await import(join(ROOT, "static", "land-shadows.js"));
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);

/** Three cascades as three.js keeps them; `render()` does what its ShadowNode does: a due map is drawn and its matrix made. */
function rig() {
  const half = [30, 80, 220], eye = [1000, 2000, 3000], clock = { t: 0 };
  const box = (z) => ({ vertices: { near: [{ x: -5, y: -5, z: -1 }, { x: 5, y: 5, z: -1 }], far: [{ x: -z * 0.9, y: -5, z: -z }, { x: z * 0.9, y: 5, z: -z }] } });
  const csm = {
    lights: half.map((h) => ({ shadow: { autoUpdate: true, needsUpdate: false, matrix: { elements: I() }, camera: { left: -h, right: h, top: h, bottom: -h, updateProjectionMatrix() { this.made = true; } } } })),
    frustums: [box(20), box(60), box(180)], camera: { matrixWorld: { elements: I() } },
    updateBefore() {}, updateFrustums() { this.lights.forEach((l, i) => Object.assign(l.shadow.camera, { left: -half[i], right: half[i], top: half[i], bottom: -half[i] })); },
  };
  S.keepFarMaps(csm, () => eye.slice(), () => clock.t);
  csm.updateFrustums();
  let frameId = 0;
  const render = () => csm.lights.map(({ shadow: s }, i) => {
    if (!(s.needsUpdate || s.autoUpdate)) return false;
    const w = s.camera.right * 2;                                       // a plain box round the eye: x, y, z → 0…1
    s.matrix.elements = [1 / w, 0, 0, 0, 0, 1 / w, 0, 0, 0, 0, 1 / w, 0, 0.5, 0.5, 0.5, 1];
    s.needsUpdate = false; return true;
  });
  const frame = (draw = true) => { clock.t += 16; csm.updateBefore({ frameId: ++frameId }); return draw ? render() : null; };
  return { csm, eye, clock, frame };
}

{ // 1
  const r = rig(), n = [0, 0, 0]; let both = 0;
  ok(r.frame().every(Boolean), "the first frame draws every cascade");
  for (let f = 0; f < 40; f++) { const d = r.frame(); d.forEach((x, i) => { if (x) n[i]++; }); if (d[1] && d[2]) both++; }
  ok(n[0] === 40, `the near cascade draws every frame (${n[0]} of 40)`);
  ok(n[1] >= 13 && n[1] <= 20, `the second draws at most every other frame (${n[1]} of 40)`);
  ok(n[2] >= 8 && n[2] <= 10, `the third every fourth (${n[2]} of 40)`);
  ok(both <= 1, `the two far ones do not fall on one frame (${both})`);
}
{ // 2
  const r = rig(), ground = [1040, 1990, 2900], rel = () => ground.map((x, i) => x - r.eye[i]);
  r.frame(); const m = r.csm.lights[2].shadow.matrix, was = at(m.elements, rel()), raw = m.elements.slice();
  r.eye[0] += 1.5; r.eye[2] -= 0.7;
  ok(r.frame()[2] === false, "the eye walks on and the far map is kept");
  const is = at(m.elements, rel()), bare = at(raw, rel()), off = (a) => Math.max(...a.map((x, i) => Math.abs(x - was[i])));
  ok(off(is) < 1e-9, "a ground point still reads the texel it was drawn to");
  ok(off(bare) > 1e-3, "…which the map's own matrix, unshifted, would miss (the shadow would ride with the walker)");
  r.eye[0] += 1.5; r.frame();
  ok(off(at(m.elements, rel())) < 1e-9, "…and two frames on (the shift is from the drawn eye, not added up)");
}
{ // 3
  const jump = rig(); jump.frame(); jump.eye[0] += 500;
  ok(jump.frame()[2] === true, "a jump out of the map draws it again at once");
  const turn = rig(); turn.frame(); turn.csm.camera.matrixWorld.elements = [3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1];
  ok(turn.frame()[2] === true, "a view that reaches out of the map draws it again at once");
  const box = rig(); box.frame(); box.csm.updateFrustums();
  ok(box.frame().every(Boolean), "a new box (a preset, the field of view, the window) draws every map again");
  const old = rig(); old.frame(); old.clock.t += S.STALE_MS;
  ok(old.frame().every(Boolean), "a map older than STALE_MS is drawn again");
  const c = rig().csm.lights.map((l) => l.shadow.camera.right);
  ok(c[0] === 30 && Math.abs(c[1] - 80 * S.ROOM) < 1e-9 && Math.abs(c[2] - 220 * S.ROOM) < 1e-9, "only the kept boxes are widened, once: " + c.map((x) => x.toFixed(0)));
}
{ // 4
  const r = rig(); r.frame(false); r.frame(false);
  ok(r.csm.lights[1].shadow.needsUpdate && r.csm.lights[2].shadow.needsUpdate, "a map that was asked for and not drawn is asked for again");
  r.frame(); ok(r.frame()[2] === false, "…and kept once it is drawn");
}
{ // 5
  const page = readFileSync(join(ROOT, "static", "land.js"), "utf8"), a = page.indexOf("csm = new CSMShadowNode("), b = page.indexOf("keepFarMaps(csm, eyePos)");
  ok(a > 0 && b > a && b - a < 400, "land.js has the cascades it builds keep their far maps, from the eye the scene is drawn from");
}
console.log(fails ? `${fails} FAILED` : "all ok"); process.exit(fails ? 1 : 0);

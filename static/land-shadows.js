// land-shadows.js — THE FAR CASCADES KEEP THEIR MAP (#150, "fps very bad"). The sun's shadow is cascaded (land.js
// shadowQuality), and every cascade drew its whole box again on every frame: counted with /draws in the town, 478 of 691
// draws on medium and 1,478 of 2,266 on high were shadows. The near cascade still draws every frame — people, beasts and
// the player's own shadow move there — and a farther one keeps its map for EVERY[i] frames, or less when the view turns
// out of what the map covers.
//
// The scene is drawn CAMERA-RELATIVE (every mesh at anchor − eye), so a kept map belongs to the eye it was drawn from:
//   INVARIANT: a kept cascade reads its map through (the matrix it was drawn with) × T(eye now − eye then). Without the
//   shift the far shadows ride along with the walker until the next refresh and then jump back.
// No imports: tests/test_a_far_shadow_map_is_kept_while_it_covers_the_view_and_stays_on_the_ground.mjs runs it in node.

/** Frames a cascade's map may serve, near to far. The near one is 1 on purpose. */
export const EVERY = [1, 2, 4];
/** How much wider a kept cascade's box is than the view needs: room for the view to move in while the map is kept. */
export const ROOM = 1.1;
/** A map older than this is drawn again whatever the frame count says (a slow page, a cap, a sun that was off). */
export const STALE_MS = 400;

/** out = m × T(d): the same map read from an eye that moved by d (column-major 4×4). */
export function shifted(out, m, d) {
  for (let i = 0; i < 12; i++) out[i] = m[i];
  for (let r = 0; r < 4; r++) out[12 + r] = m[r] * d[0] + m[4 + r] * d[1] + m[8 + r] * d[2] + m[12 + r];
  return out;
}
/** Do all these points, taken through the camera's matrix, fall inside the map (0…1 on each axis, `inset` in from its sides)? */
export function covers(m, camWorld, points, inset = 0) {
  for (const p of points) {
    const w = [0, 1, 2].map((r) => camWorld[r] * p.x + camWorld[4 + r] * p.y + camWorld[8 + r] * p.z + camWorld[12 + r]);
    for (let r = 0; r < 3; r++) {
      const c = m[r] * w[0] + m[4 + r] * w[1] + m[8 + r] * w[2] + m[12 + r], e = r < 2 ? inset : 0;
      if (!(c >= e && c <= 1 - e)) return false;
    }
  }
  return true;
}

/** Has a CSMShadowNode keep its far maps. `eye()` is where the camera stands in the world (the scene's origin), in metres;
 *  `now` the clock. Works on the instance: three's own file stays the published one (its hash is pinned). */
export function keepFarMaps(csm, eye, now = () => performance.now()) {
  const kept = [];                                          // per cascade: { at: eye it was drawn from, m: its matrix, tick, ms, pending }
  let tick = 0, frameId = null;
  const place = csm.updateBefore, bounds = csm.updateFrustums;
  csm.updateFrustums = function () {
    bounds.call(this);
    for (let i = 1; i < this.lights.length; i++) {
      const c = this.lights[i].shadow.camera;
      c.left *= ROOM; c.right *= ROOM; c.top *= ROOM; c.bottom *= ROOM; c.updateProjectionMatrix();
    }
    kept.length = 0;                                        // other boxes (or map sizes): what was drawn no longer fits them
  };
  csm.updateBefore = function (frame) {
    place.call(this, frame);
    if (frame && frame.frameId === frameId) return;         // (once a frame, however many passes ask)
    frameId = frame ? frame.frameId : null; tick++;
    const e = eye(), t = now();
    let drew = false;
    for (let i = this.lights.length - 1; i > 0; i--) {      // the farthest first: it waits longest, so it goes first when both are due
      const sh = this.lights[i].shadow, k = kept[i];
      sh.autoUpdate = false;
      if (k && k.pending && !sh.needsUpdate) { k.pending = false; k.m = Float64Array.from(sh.matrix.elements); }   // (three cleared the flag: the map is drawn)
      const every = EVERY[Math.min(i, EVERY.length - 1)], age = k ? tick - k.tick : Infinity;
      let keep = !!k && !k.pending && t - k.ms < STALE_MS && (age < every || (drew && age < every + 1));
      if (keep) {
        shifted(sh.matrix.elements, k.m, [e[0] - k.at[0], e[1] - k.at[1], e[2] - k.at[2]]);
        keep = covers(sh.matrix.elements, this.camera.matrixWorld.elements, [...this.frustums[i].vertices.near, ...this.frustums[i].vertices.far]);
      }
      if (keep) continue;
      sh.needsUpdate = true; drew = true;
      kept[i] = { at: [e[0], e[1], e[2]], m: null, tick, ms: t, pending: true };
    }
  };
  return csm;
}

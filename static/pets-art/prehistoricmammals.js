// pets-art/prehistoricmammals.js — hand-drawn SVG art for ICE-AGE & ANCIENT MAMMALS (NADO Pets).
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120. Palette-driven: c.body (main fill) ·
// c.shade (saddle, mane, plates) · c.line (outline); ivory for tusks, horns and claws. One flowing silhouette per animal,
// with limbs, tail and head as open paths that grow out of it. Look-alikes are kept apart by their true signature:
// glyptodon has a round dome and a plain tail, doedicurus a humped dome and a spiked mace; the cave bear is a sitting
// mass with a domed brow, the short-faced bear a lean runner. Keys are the animals' name-slugs.
import { ceye, tube, mirror, belly, tint, deepen, lum, INK } from "../pets-draw.js";

const IVORY = "#f0e6d2";   // tusks / horns / big claws / sabers
const HORN  = "#e2c58a";   // beaks / bills / bird legs
const TEETH = "#ffffff";
const MAW   = "#6b2430";   // inside of an open mouth
const TONGUE = "#e88a8f";
const BARK  = "#7a5a3c";
const LEAF  = "#7fae55";
const HOOF  = "#3a2f26";
const ROSE  = "#d99a92";   // a bare pig snout
const SKIN  = "#c9a48c";   // bare face, hands and feet of the ape
const STRIPE = "#4a3322";  // the bars of the thylacine
const SPRAY = "#a9d6ea";

// one body part: a filled outline. An OPEN path has no line across its root, so it grows out of the part under it
const shape = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}"/>`;
const flat = (d, fill, o = 1) => `<path d="${d}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const ink = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
// the trunk of the animal: colour, then its belly and markings, then the outline on top of them
const torso = (d, fill, line, inside) => flat(d, fill) + inside + ink(d, line, 2.4);
// the eye, with a pale ring on dark coats so that it never sinks into the face
const look = (c, x, y, r) => (lum(c.body) < 0.42 ? `<g class="blink"><ellipse cx="${x}" cy="${y}" rx="${r + 1.1}" ry="${(r * 1.15 + 1.1).toFixed(1)}" fill="${tint(c.body, 0.78)}"/></g>` : "") + ceye(x, y, r);
// limb: a tapering limb, neck, tail or trunk along a centre line of [x, y, half-width] points: thick at the root, which stays
// open so it grows out of the body, and round at the tip
const limb = (pts) => { const f = (v) => +v.toFixed(1), n = pts.length;
  const side = (s) => pts.map(([x, y, w], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [x - s * w * dy / l, y + s * w * dx / l]; });
  const run = (q) => q.slice(1).map((p, i) => { const a = q[Math.max(0, i - 1)], b = q[i], d = q[Math.min(n - 1, i + 2)];
    return `C${f(b[0] + (p[0] - a[0]) / 6)} ${f(b[1] + (p[1] - a[1]) / 6)} ${f(p[0] - (d[0] - b[0]) / 6)} ${f(p[1] - (d[1] - b[1]) / 6)} ${f(p[0])} ${f(p[1])}`; }).join("");
  const A = side(1), B = side(-1).reverse(), r = pts[n - 1][2];
  return `M${f(A[0][0])} ${f(A[0][1])}${run(A)}A${r} ${r} 0 0 0 ${f(B[0][0])} ${f(B[0][1])}${run(B)}`; };
// feet that face right, their sole on y: a toed paw, a cloven hoof, the flat pad of a heavy animal with its nails
const paw = (x, y, f, l, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${shape("M-5 -8C-7.5 -4 -7 0 -3.5 0H6.500C11 0 10.5 -5.5 6 -7", f, l, 2.4)}${ink("M2.5 0V-3M6.3 -.3V-3", l, 1.4)}</g>`;
const hoof = (x, y, l, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${shape("M-4 -6L-5 0H6.500L4.5 -6Z", HOOF, l, 2)}${ink("M1.5 -1V-4", tint(HOOF, 0.35), 1.2)}</g>`;
const pad = (x, y, f, l, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${shape("M-7 -8C-9 -3 -9 0 -6 0H8C11 0 10.5 -4 7.5 -8", f, l, 2.4)}${flat("M-1 -.8a2 2.6 0 0 1 4 0ZM4.3 -.8a2 2.6 0 0 1 4 0ZM-6 -.8a2 2.6 0 0 1 4 0Z", IVORY)}</g>`;
// a whole animal: round joins, drawn a little smaller about its feet when horns or a tail would leave the frame
const all = (s, k = 1, dx = 0, dy = 0) => `<g stroke-linejoin="round" stroke-linecap="round"${k === 1 && !dx && !dy ? "" : ` transform="translate(${+(60 - 60 * k + dx).toFixed(1)} ${+(110 - 110 * k + dy).toFixed(1)}) scale(${k})"`}>${s}</g>`;
// end of the limb kit

export const ART_PREHISTORICMAMMALS = {
  // Woolly rhino: shaggy brown coat to the knees, shoulder hump, low head with a huge flat front horn and a smaller one behind
  woollyrhino: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(5.1 5.3) scale(0.93)">
    <g class="breathe">${shape("M31.5 84c0 5.2 .5 9.2 0 14.4c-.2 2.4-2 4.4-1 6.6c.6 1.4 1.7 2.2 3 3c3.1 1.9 6.9 1.9 10 0c1.3-.8 2.4-1.6 3-3c.9-2.3-1.5-4.2-2-6.6c-1-5.1 0-9.2 0-14.4", D, c.line)}${ink("M35.3 107.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M38.6 107.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.4 2.4M41.5 107.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${shape("M63.5 86c0 4.8 .6 8.5 0 13.2c-.2 2.1-1.8 3.8-1 5.8c.6 1.4 1.7 2.2 3 3c3.1 1.9 6.9 1.9 10 0c1.3-.8 2.5-1.6 3-3c.7-2.1-1.5-3.6-2-5.8c-1.1-4.6 0-8.4 0-13.2", D, c.line)}${ink("M67.3 107.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M70.6 107.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.4 2.4M73.5 107.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      <g class="tail-wag">${tube("M16 62c-2.5 2.2-5.4 3.1-7 6c-1.7 3.2-.6 6.4-1 10", c.body, c.line, 3.4)}
      ${shape("M5 75c-.5 2.9-2.1 5.1-1.5 8c.5 2.5 2.2 3.8 3.5 6c1.8-2.2 4.3-3.3 5-6c.8-2.8-.9-5.1-1.4-8", c.shade, c.line, 2)}</g>
      ${shape("M18.5 84c0 5.4 .5 9.6 0 15c-.2 2.5-2.1 4.7-1 7c.7 1.4 1.7 2.2 3 3c3.6 2.4 8.4 2.4 12 0c1.3-.8 2.4-1.6 3-3c1-2.4-1.5-4.4-2-7c-1-5.3 0-9.6 0-15", c.body, c.line)}${ink("M23.1 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M26.9 108.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.3 2.4M30.2 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${shape("M52.5 84c0 5.4 .5 9.6 0 15c-.2 2.5-2.1 4.7-1 7c.7 1.4 1.7 2.2 3 3c3.6 2.4 8.4 2.4 12 0c1.3-.8 2.4-1.6 3-3c1-2.4-1.5-4.4-2-7c-1-5.3 0-9.6 0-15", c.body, c.line)}${ink("M57.1 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M60.9 108.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.4 2.4M64.2 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${torso("M12 70c.3-5.9 .4-11.3 4-16c3.9-5.1 10-5.8 16-8c5.6-2 10.7-1.3 16-4c5-2.6 6.5-8.9 12-10c5.1-1 9.6 1.1 14 4c5.2 3.4 7.8 8.2 10 14c3.1 8.1 1.3 15.5 0 24c-.9 5.9-2.6 10.2-4 16c-2.2-1.8-3.2-4.7-6-5c-5-.6-3.2 8.3-5 13c-2.5-2.9-3.2-8-7-8c-3.8 0-4.5 5.1-7 8c-2.2-2.5-2.7-6.5-6-7c-3.8-.5-5.1 4.5-8 7c-2.2-2.9-2.4-7.5-6-8c-3.8-.5-5.1 4.5-8 7c-1.8-3.2-1.3-8.4-5-9c-2.9-.4-4.5 2.6-7 4c-.7-3.6-1.5-6.4-2-10c-.6-4.3-1.2-7.7-1-12Z", c.body, c.line, `${flat("M13 78c3.6-5.8 12.2-.3 19 0c8.7 .3 15.3 2.4 24 2c10.3-.5 24.4-15.6 28-6c2.1 5.6-2.6 10.2-4 16c-2.2-1.8-3.2-4.7-6-5c-5-.6-3.2 8.3-5 13c-2.5-2.9-3.2-8-7-8c-3.8 0-4.5 5.1-7 8c-2.2-2.5-2.7-6.5-6-7c-3.8-.5-5.1 4.5-8 7c-2.2-2.9-2.4-7.5-6-8c-3.8-.5-5.1 4.5-8 7c-1.8-3.2-1.3-8.4-5-9c-2.9-.4-4.5 2.6-7 4c-.7-5-4.6-9.7-2-14Z", c.shade, 0.75)}${ink("M26 54c-1.1 3.6-1.9 6.4-3 10M38 50c-1.1 4-1.9 7-3 11M50 48c-1.1 4.3-1.9 7.7-3 12M32 68c-1.1 3.2-1.9 5.8-3 9M46 68c-1.1 3.6-1.9 6.4-3 10M60 66c-1.1 4.3-1.9 7.7-3 12", c.line, 1.8, 0.35)}`)}</g>
    <g class="head-tilt">${shape("M79 52c.7-5 .1-9.3 2-14c2-5 5.8-7.7 9-12c.4 5.8 .6 10.2 1 16c.3 5 .6 9 1 14", IVORY, c.line, 2.1)}
      ${shape("M96 64c1.1-7.2 .9-13 3-20c2.9-9.4 8.3-15.4 13-24c.7 8.6 2.1 15.3 2 24c-.1 9.4-1.9 16.6-3 26", IVORY, c.line, 2.3)}
      ${ink("M102 56c2.2 .4 3.8 .6 6 1M104 48c2.2 0 3.8 0 6 0", c.line, 1.3, 0.45)}
      ${shape("M58 44c-1.4-3.6-2.6-6.4-4-10c2.9-1.4 4.8-4.5 8-4c4.1 .7 3.8 6.4 6 10", c.body, c.line)}
      ${shape("M62 74c-1.4-6.5-5.2-11.5-4-18c.9-4.8 1.8-9.6 6-12c3.8-2.1 7.8-1.1 12 0c5 1.4 7.6 5.3 12 8c4.9 3.1 9 5.1 14 8c3.6 2.1 7.6 2.6 10 6c2.5 3.6 3.3 7.8 2 12c-1.2 3.6-3.6 6.3-7 8c-4.2 2.1-8.4 .8-13 0c-4.5-.7-7.5-4.6-12-4c-3.2 .5-5.1 2.6-8 4", c.body, c.line)}
      ${flat("M113 77c-1.7-3.6-7-1-11-1c-4.3 0-7.8-.2-12 1c-3.9 1.1-9.1 1.1-10 5c-1.2 5.1 8.8 3.3 14 4c4.6 .6 9 2.4 13 0c3.3-2 7.6-5.5 6-9Z", B)}
      ${shape("M72 46c-2.9-2.2-6.1-2.9-8-6c-2.3-3.7-3.5-8.4-1-12c1.7-2.4 4.5-2.6 7-4c2.9 3.6 6.2 5.8 8 10c1.5 3.4 1.3 6.4 2 10", c.shade, c.line, 2.2)}
      ${ink("M112 79c-2.9 .4-5.1 1.4-8 1c-2.7-.4-4.5-1.9-7-3", c.line, 1.8)}
      <ellipse cx="108.6" cy="71" rx="1.5" ry="1.2" fill="${INK}"/>
      ${look(c, 82, 60, 3.8)}
      ${ink("M60 74c.7 3.6 1.3 6.4 2 10c1.4-2.2 1.5-5.5 4-6c3.5-.7 2.6 5.8 4 9c1.1-2.2 1.9-3.8 3-6", c.line, 1.8, 0.5)}</g></g>`; },

  // Glyptodon: a smooth domed shell of rosette plates as round as a car, armoured cap on the head, plain ringed tail
  glyptodon: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(4.7 3.1) scale(0.946)">
    <g class="breathe">${shape("M29.5 90c0 3.7 .7 6.6 0 10.2c-.3 1.4-1.3 2.4-1 3.8c.4 1.5 1.7 2.2 3 3c3.1 1.9 6.9 1.9 10 0c1.3-.8 2.8-1.5 3-3c.2-1.5-1.5-2.3-2-3.8c-1.2-3.5 0-6.5 0-10.2", D, c.line)}${ink("M33.3 106.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M36.6 106.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.4 2.4M39.5 106.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${shape("M67.5 90c0 3.7 .7 6.6 0 10.2c-.3 1.4-1.3 2.4-1 3.8c.4 1.5 1.7 2.2 3 3c3.1 1.9 6.9 1.9 10 0c1.3-.8 2.8-1.5 3-3c.2-1.5-1.5-2.3-2-3.8c-1.2-3.5 0-6.5 0-10.2", D, c.line)}${ink("M71.3 106.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M74.6 106.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.4 2.4M77.5 106.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      <g class="tail-wag">${shape("M22 80c-3.6 0-6.6-1.3-10 0c-3.8 1.5-6.9 4.1-8 8c-.9 3.1 .6 5.8 1 9c3.2 .4 5.7 1 9 1c4.4 0 7.7-1.3 12-2", c.body, c.line)}
      ${ink("M17 80c.4 6.1 .6 10.9 1 17M10 83c.4 5 .6 9 1 14", c.shade, 1.8)}</g>
      ${shape("M19 88c0 4.5 .6 8.1 0 12.6c-.3 2-1.7 3.6-1 5.4c.6 1.4 1.7 2.1 3 3c3.9 2.6 9.1 2.6 13 0c1.3-.9 2.5-1.5 3-3c.6-2-1.5-3.4-2-5.4c-1.1-4.4 0-8.1 0-12.6", c.body, c.line)}${ink("M24 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M28 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M31.6 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${shape("M54 88c0 4.5 .6 8.1 0 12.6c-.3 2-1.7 3.6-1 5.4c.6 1.4 1.7 2.1 3 3c3.9 2.6 9.1 2.6 13 0c1.3-.9 2.5-1.5 3-3c.6-2-1.5-3.4-2-5.4c-1.1-4.4 0-8.1 0-12.6", c.body, c.line)}${ink("M59 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M63 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M66.6 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${torso("M12 88c-5.3-6.9-.9-15.8 2-24c3-8.3 7-14.7 14-20c6.7-5.1 13.6-8 22-8c8.4 0 15.3 2.9 22 8c6.3 4.9 10 10.6 13 18c3.3 8.1 7.6 16.6 3 24c-3.8 6.2-11 7-18 9c-7.6 2.2-14 2.1-22 2c-7.2-.1-13-.1-20-2c-6.1-1.7-12.2-2-16-7Z", c.body, c.line, `<circle cx="50" cy="45" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="50" cy="45" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="36" cy="52" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="36" cy="52" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="64" cy="52" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="64" cy="52" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="26" cy="63" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="26" cy="63" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="42" cy="63" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="42" cy="63" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="58" cy="63" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="58" cy="63" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="74" cy="64" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="74" cy="64" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="20" cy="77" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="20" cy="77" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="34" cy="76" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="34" cy="76" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="50" cy="77" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="50" cy="77" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="66" cy="76" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="66" cy="76" r="2.6" fill="${tint(c.body, 0.3)}"/><circle cx="80" cy="78" r="6.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/><circle cx="80" cy="78" r="2.6" fill="${tint(c.body, 0.3)}"/>`)}
      ${ink("M12 87c5.8 1.4 10.1 3.1 16 4c7.1 1.1 12.8 1 20 1c7.9 0 14.2 .5 22-1c6.7-1.3 11.5-3.8 18-6", c.line, 2, 0.8)}</g>
    <g class="head-tilt">${shape("M82 66c3.6-2.9 5.5-7.2 10-8c4.5-.8 8.4 1.3 12 4c3.5 2.6 5.3 5.9 7 10c1.7 4.1 2.2 7.6 2 12c-.2 4.4 0 8.7-3 12c-3.1 3.4-7.4 3.9-12 4c-4.1 0-7.5-.9-11-3c-3-1.8-4.5-4.5-7-7", c.body, c.line)}
      ${flat("M112 88c-1.8-2.3-5.1-1.3-8-1c-3.1 .3-5.3 1.6-8 3c-3.2 1.7-8.2 2.4-8 6c.3 3.9 6.1 3.7 10 4c4.1 .3 8.2 0 11-3c2.4-2.5 5.1-6.3 3-9Z", B)}
      ${shape("M84 66c2.2-4 2.1-8.7 6-11c3.7-2.2 8.2-2 12 0c4.2 2.2 4.5 7 7 11c-4 1.1-6.9 2.8-11 3c-5.1 .3-9-1.9-14-3Z", c.shade, c.line, 2.2)}
      ${ink("M94 57c-.7 3.6-1.3 6.4-2 10M101 57c.7 3.6 1.3 6.4 2 10", c.line, 1.4, 0.5)}
      ${shape("M84 73c-2.2-2.5-5.7-3.7-6-7c-.2-2.3 0-4.9 2-6c2.5-1.4 4.5 2.6 7 4", c.body, c.line, 2)}
      ${ink("M112 90c-2.5 .7-4.4 2.3-7 2c-2.4-.3-3.8-1.9-6-3", c.line, 1.8)}
      <ellipse cx="110.4" cy="79" rx="1.5" ry="1.2" fill="${INK}"/>
      ${look(c, 97, 78, 4)}</g></g>`; },

  // Giant ground sloth: rearing up against a tree to pull down leaves, long hooked claws, thick propping tail
  giantgroundsloth: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(4.6 4.2) scale(0.928)">
    ${shape("M98 112C99 84 100 50 96 14L108 14C107 50 108 84 112 112Z", BARK, c.line)}
    ${shape("M90 22c-3.2-2.7-6.8-5.9-6-10c.7-3.8 4.4-5.6 8-7c4-1.6 7.8-1 12 0c3.9 1 8.2 1.4 10 5c1.6 3.2 .8 6.9-1 10c-1.9 3.4-5.2 5.1-9 6c-5.1 1.2-10-.6-14-4Z", LEAF, c.line, 2.2)}
    ${shape("M92 24c-3.6-.7-6.6-3.3-10-2c-3.4 1.3-3.8 5.1-6 8c3.6 .7 6.6 3.3 10 2c3.4-1.3 3.8-5.1 6-8Z", LEAF, c.line, 2)}
    <g class="breathe"><g class="tail-wag">${shape("M36 84c-4.3 2.9-7.4 5.5-12 8c-4.8 2.6-10.2 2-14 6c-2.8 2.9-3.2 6.4-5 10c6.8 .7 12.1 2 19 2c7.2 0 12.8-1.3 20-2", c.body, c.line)}</g>
      ${shape("M66 84c5 2.9 11.8 2.6 14 8c1.4 3.3-2.4 7.3 0 10c2 2.2 6-.2 8 2c1.6 1.7 1.3 3.8 2 6l-24 0c-2.9-4.3-5.1-7.7-8-12", D, c.line)}
      ${shape("M68 50c5-.7 9.2-.2 14-2c3.9-1.5 6-7.1 10-6c2.2 .6 4.3 1.8 5 4c.8 2.6-1.4 4.8-3 7c-2.9 4-7.4 5-12 7c-4.2 1.9-7.7 2.6-12 4", D, c.line)}
      ${torso("M54 24c-5.7 2.4-6.3 9-10 14c-4.2 5.8-8.4 9.7-12 16c-3.8 6.7-7 12.3-8 20c-1 7.2-1.5 13.6 2 20c3.2 5.8 7.6 10.1 14 12c6.2 1.9 11.9 .3 18-2c6.7-2.6 11.8-6.1 16-12c4.3-6.1 5.3-12.5 6-20c.7-7.2-1-12.8-2-20c-1.1-8 1.5-16.1-4-22c-5.1-5.5-13.1-8.9-20-6Z", c.body, c.line, `${flat("M58 104c6.7-2.6 11.8-6.1 16-12c4.3-6.1 5.3-12.5 6-20c.7-7.2-1-12.8-2-20c-1.1-8 1.5-16.1-4-22c-2.2 9.4-1.1 17.7-6 26c-4.1 7-11.9 9-16 16c-3.8 6.5-8.3 12.8-6 20c1.9 5.8 7.7 7.7 12 12Z", B)}${ink("M38 54c-1.4 2.9-2.6 5.1-4 8M32 66c-1.1 3.2-1.9 5.8-3 9M46 46c-1.4 2.9-2.6 5.1-4 8M36 76c-1.1 3.2-1.9 5.8-3 9M48 58c-1.4 2.9-2.6 5.1-4 8", c.line, 1.8, 0.35)}`)}
      ${shape("M44 78c5 2.2 10.5 1.8 14 6c2.9 3.5 4.9 7.5 4 12c-.6 2.8-4.2 4.1-4 7c.4 5 10.9-3 14 1c1.4 1.8 1.3 3.8 2 6l-36 0c-2.9-3.6-6.4-5.7-8-10c-1.7-4.7 0-9 0-14", c.body, c.line)}
      ${ink("M64 110c.2-1.4 .3-2.6 .5-4M69.6 110c0-1.3 0-2.3 0-3.6", c.line, 1.5)}
      ${shape("M58 52c4.3 2.2 7.4 4.5 12 6c4.9 1.5 8.9 2.2 14 2c4-.2 7.2-3.5 11-2c2.1 .8 4.2 1.8 5 4c.9 2.5-.6 4.8-2 7c-2.9 4.5-8.7 4.1-14 5c-5.7 1-10.4 1.5-16 0c-5.6-1.5-9-5.1-14-8", c.body, c.line)}
      ${shape("M95 58c4-.7 7.4-3.8 11-2c3.6 1.8 3.2 6.4 5 10c-2.9-1.4-4.8-3.4-8-4c-2.1-.4-3.8 0-6 0", IVORY, c.line, 1.8)}
      ${shape("M97 63c3.6 .4 7.3-1.4 10 1c2.7 2.5 1.3 6.4 2 10c-2.5-1.8-4.2-3.7-7-5c-2.1-1-3.8-1.3-6-2", IVORY, c.line, 1.8)}
      ${shape("M91 43c4-1.1 7.2-4.5 11-3c3.6 1.4 3.8 5.8 6 9c-2.9-1.1-4.9-3.1-8-3c-2.3 .1-3.8 1.3-6 2", IVORY, c.line, 1.8)}</g>
    <g class="head-tilt">${shape("M50 38c-.4-5-2.3-9.1-1-14c1.2-4.5 3.2-8.3 7-11c3.6-2.6 7.6-3.6 12-3c4.5 .6 7.2 3.5 11 6c3.4 2.3 7 3.4 9 7c1.5 2.6 2.8 5.1 2 8c-.8 3-3.3 4.5-6 6c-3.2 1.8-7.1-.3-10 2c-2.3 1.8-2.6 4.5-4 7", c.body, c.line)}
      ${flat("M90 30c-.5-3.4-4.6-4.9-8-5c-3.2-.1-5.7 1.7-8 4c-2.3 2.3-4.5 4.8-4 8c.3 1.6 .9 2.9 2 4c3.2 3.2 8.3-1.3 12-4c2.7-2 6.5-3.7 6-7Z", B)}
      ${ink("M89 32c-2.5 .4-4.5 1.6-7 1c-2-.5-3.2-1.9-5-3", c.line, 1.7)}
      <ellipse cx="87.6" cy="24.6" rx="2" ry="1.5" fill="${INK}"/>
      ${flat("M58 19c5-.4 9.4-3 14-1c3.1 1.3 4.5 3.8 7 6c-3.2 0-5.8 .5-9 0c-4.6-.8-7.7-3.2-12-5Z", D, 0.8)}
      ${look(c, 71, 22, 3.7)}
      ${shape("M57 28c-2.2-1.1-3.9-4.2-6-3c-1.9 1.1-1.9 4-1 6c.9 1.9 3.2 1.9 5 3", c.shade, c.line, 2)}
      ${tube("M88 31c1.4-1.4 2-4.2 4-4c1.3 .1 1.9 1.3 3 2", LEAF, c.line, 1.6)}</g></g>`; },

  // Dire wolf: a broad heavy wolf stalking with the head low, thick ruff, bushy tail, blunt powerful muzzle
  direwolf: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(5.6 5.8) scale(0.91)">
    <g class="breathe"><g class="tail-wag">${shape("M22 60c-3.6-.7-6.5-3.1-10-2c-3.6 1.2-5.3 4.6-7 8c-2.3 4.5-2.3 8.9-2 14c.3 5.2 2.6 9 4 14c3.2-2.2 6.3-3.2 9-6c2.9-3 3.4-6.7 6-10c1.9-2.4 3.8-3.8 6-6", c.body, c.line)}
      ${flat("M4 82c1.9-1 4-.8 6 0c2.6 1 5 3.2 5 6c0 3.6-5.1 3.8-8 6c-1.1-4.3-6.9-9.9-3-12Z", B)}</g>
      ${shape(limb([[37, 74, 11], [48, 87, 7], [40, 96, 4.5], [43, 104, 4.2]]), D, c.line)}${paw(43, 110, D, c.line, 0.95)}
      ${shape(limb([[78, 74, 10], [83, 89, 6.5], [81, 98, 5], [83, 104, 4.6]]), D, c.line)}${paw(83, 110, D, c.line)}
      ${torso("M16 74c-1.7-5.6-.9-11 2-16c3.1-5.4 8.1-8.1 14-10c6.2-2 11.8 1.8 18 0c5.6-1.6 8.3-6.9 14-8c5.7-1.1 10.8-.6 16 2c5.9 3 9.7 7.8 12 14c2.2 6.1 2.4 12 0 18c-2.6 6.6-7.3 11.6-14 14c-6.8 2.5-13-.3-20-2c-6-1.5-9.8-6-16-6c-6.2 0-10.1 7.8-16 6c-5.4-1.6-8.4-6.6-10-12Z", c.body, c.line, `${flat("M78 88c-6.8 2.5-13-.3-20-2c-6-1.5-9.8-6-16-6c-6.2 0-10.1 7.8-16 6c13-3.6 23.4-5.2 36-10c6.6-2.5 12.2-12.1 18-8c5.9 4.1-1.3 12.8-2 20Z", B)}${flat("M20 58c1.7-5.1 7-7 12-9c6-2.4 11.8 .8 18-1c5.4-1.5 8.4-6.3 14-7c3.6-.4 7.6-1.7 10 1c3.5 3.9-3.9 8.9-8 12c-5.3 4-11.4 3.3-18 4c-5.7 .6-10.5-1.8-16 0c-4.9 1.6-9.1 12.3-12 8c-1.6-2.4-.9-5.3 0-8Z", c.shade, 0.8)}`)}
      ${shape(limb([[27, 66, 14], [37, 82, 9], [24, 94, 5], [27, 104, 4.7]]), c.body, c.line)}${paw(27, 110, c.body, c.line, 1.1)}
      ${shape(limb([[66, 70, 13], [67, 88, 7.5], [64, 98, 5.6], [66, 104, 5.2]]), c.body, c.line)}${paw(66, 110, c.body, c.line, 1.15)}</g>
    <g class="head-tilt">${shape("M56 68l4-10l-5-8l6-5l-3-9l7-1c.4-2.9-.2-5.4 1-8c3.9-8.6 18.8-3.1 26 3c4.4 3.8 6.5 8.4 8 14c2.5 9.1-.8 17.1-4 26c-1.9 5.3-4.5 9-7 14l-6-7l-6 12l-6-11l-8 6l0-11Z", c.shade, c.line, 2.3)}
      ${shape("M68 32c0-5-2.5-9.6 0-14c1.7-2.9 4.5-3.8 7-6c3.2 4.3 5.8 7.7 9 12", c.body, c.line)}
      ${shape("M90 26c1.8-4.7 3.2-8.3 5-13c2.2 3.2 5 5.2 6 9c1.2 4.2-.6 7.7-1 12", c.body, c.line)}
      ${flat("M72 28c-2.5-1.5-1.4-5.5 0-8c.8-1.3 1.5-2.6 3-3c3.1-.9 5.4 5.1 4 8c-1.2 2.5-4.7 4.4-7 3Z", D)}
      ${shape("M70 54c-.4-5.8-2.6-10.5-1-16c1.4-5 3.5-9.5 8-12c4.1-2.3 8.5-2.5 13-1c4.6 1.5 6.5 5.7 10 9c2.9 2.8 5 5.2 8 8c2.4 2.2 5.7 2.9 7 6c1.1 2.7 .9 5.3 0 8c-1.1 3.1-3.3 5.1-6 7c-3.4 2.3-7 2.1-11 3c-3.6 .8-6.3 2-10 2c-3.7 0-6.4-1.3-10-2", c.body, c.line)}
      ${flat("M114 55c-.9-4.4-7.5-3-12-3c-3.7 0-6.7 .5-10 2c-3.3 1.5-6.1 2.9-8 6c-1.2 1.9-2.8 3.9-2 6c1 2.8 5 1.7 8 2c7 .7 13.9-.1 19-5c2.4-2.4 5.7-4.7 5-8Z", B)}
      ${shape("M110 45c2.5 .7 6-.4 7 2c.9 2.1-1.3 3.8-2 6c-1.8-.7-3.9-.4-5-2c-1.3-1.7 0-3.8 0-6Z", INK, c.line, 1.2)}
      ${ink("M113 56c-2.9 1.1-4.9 3-8 3c-3.1 0-5.1-1.9-8-3", c.line, 1.8)}
      ${flat("M99.3 57.8l1.7 3.4l1.7-3.4ZM105.3 58.4l1.7 3.4l1.7-3.4Z", TEETH)}
      ${look(c, 91, 40, 3.7)}
      ${ink("M84 35c2.9-.1 5.3-1.3 8-.4c2.1 .7 3.2 2.2 5 3.4", c.line, 2.3)}</g></g>`; },

  // Cave bear: a mountain of a bear seen from the front, sitting, steep domed forehead, small ears, big paws
  cavebear: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(2.5 -0.2) scale(0.958)">
    <g class="breathe">${shape("M16 104c-4.9-5.5-4.4-12.7-4-20c.5-8.4 3-15.2 8-22c4.9-6.6 10.5-10.7 18-14c7.4-3.3 14-4 22-4c8 0 14.6 .7 22 4c7.5 3.3 13.1 7.4 18 14c5 6.8 7.5 13.6 8 22c.4 7.3 .9 14.5-4 20c-5 5.6-12.6 4.5-20 6c-16.9 3.5-31.1 3.5-48 0c-7.4-1.5-15-.4-20-6Z", c.body, c.line)}
      ${flat("M60 56c7.4 0 13.4 4.2 18 10c4.3 5.3 6.3 11.2 6 18c-.3 7.1-2.5 13.5-8 18c-4.6 3.8-10 5-16 5c-6 0-11.4-1.2-16-5c-5.5-4.5-7.7-10.9-8-18c-.3-6.8 1.7-12.7 6-18c4.6-5.8 10.6-10 18-10Z", B)}
      ${shape("M38 58c-4.3 3.6-8.7 5.5-12 10c-3.3 4.4-5.8 8.5-6 14c-.2 4.9 .4 9.7 4 13c3.3 3 7.7 4.1 12 3c3.5-.9 6.2-2.9 8-6c2.1-3.8 0-7.7 0-12", c.body, c.line)}${ink("M28 97c.4-1.8 .6-3.2 1-5M34 98.4c.2-1.9 .4-3.5 .6-5.4M40 96c-.1-1.8-.3-3.2-.4-5", c.line, 1.8)}${mirror(`${shape("M38 58c-4.3 3.6-8.7 5.5-12 10c-3.3 4.4-5.8 8.5-6 14c-.2 4.9 .4 9.7 4 13c3.3 3 7.7 4.1 12 3c3.5-.9 6.2-2.9 8-6c2.1-3.8 0-7.7 0-12", c.body, c.line)}${ink("M28 97c.4-1.8 .6-3.2 1-5M34 98.4c.2-1.9 .4-3.5 .6-5.4M40 96c-.1-1.8-.3-3.2-.4-5", c.line, 1.8)}`)}
      ${shape("M22 88c-3.6 2.2-7.5 2.6-10 6c-2.2 3-4 6.4-3 10c.9 3.4 3.9 5.3 7 7c5.1 2.7 10.8 2.4 16 0c3.5-1.6 7.1-3.3 8-7c.9-3.8-.6-8.1-4-10c-3.1-1.8-6.4 .6-10 1", c.body, c.line)}<ellipse cx="24" cy="103" rx="6" ry="4.6" fill="${deepen(c.shade, 0.14)}"/><circle cx="14.6" cy="97.6" r="2" fill="${deepen(c.shade, 0.14)}"/><circle cx="20" cy="95" r="2" fill="${deepen(c.shade, 0.14)}"/><circle cx="26.6" cy="95.6" r="2" fill="${deepen(c.shade, 0.14)}"/><circle cx="32" cy="99" r="2" fill="${deepen(c.shade, 0.14)}"/>${mirror(`${shape("M22 88c-3.6 2.2-7.5 2.6-10 6c-2.2 3-4 6.4-3 10c.9 3.4 3.9 5.3 7 7c5.1 2.7 10.8 2.4 16 0c3.5-1.6 7.1-3.3 8-7c.9-3.8-.6-8.1-4-10c-3.1-1.8-6.4 .6-10 1", c.body, c.line)}<ellipse cx="24" cy="103" rx="6" ry="4.6" fill="${deepen(c.shade, 0.14)}"/><circle cx="14.6" cy="97.6" r="2" fill="${deepen(c.shade, 0.14)}"/><circle cx="20" cy="95" r="2" fill="${deepen(c.shade, 0.14)}"/><circle cx="26.6" cy="95.6" r="2" fill="${deepen(c.shade, 0.14)}"/><circle cx="32" cy="99" r="2" fill="${deepen(c.shade, 0.14)}"/>`)}</g>
    <g class="head-tilt">${shape("M36 28c-2.2-2.9-5.6-4.4-6-8c-.4-3.5 1-7.2 4-9c2.8-1.7 6.1-1.5 9 0c3 1.6 3.2 5.1 5 8", c.body, c.line)}${flat("M37 24c-2-.7-3.2-2.9-3-5c.2-1.8 1.3-3.5 3-4c1.9-.6 4 .4 5 2c1.7 2.6-2.1 8-5 7Z", D)}${mirror(`${shape("M36 28c-2.2-2.9-5.6-4.4-6-8c-.4-3.5 1-7.2 4-9c2.8-1.7 6.1-1.5 9 0c3 1.6 3.2 5.1 5 8", c.body, c.line)}${flat("M37 24c-2-.7-3.2-2.9-3-5c.2-1.8 1.3-3.5 3-4c1.9-.6 4 .4 5 2c1.7 2.6-2.1 8-5 7Z", D)}`)}
      ${shape("M60 9c5.1 0 9.5-.4 14 2c4.1 2.1 6.7 5 9 9c2.5 4.5 1 9.2 3 14c1.6 3.9 5.8 5.8 6 10c.2 4.5-2.9 7.7-6 11c-3.4 3.6-7.3 5.2-12 7c-4.8 1.9-8.8 3-14 3c-5.2 0-9.2-1.1-14-3c-4.7-1.8-8.6-3.4-12-7c-3.1-3.3-6.2-6.5-6-11c.2-4.2 4.4-6.1 6-10c2-4.8 .5-9.5 3-14c2.3-4 4.9-6.9 9-9c4.5-2.4 8.9-2 14-2Z", c.body, c.line)}
      ${flat("M60 12c3.6 0 4.8 4.6 6 8c1.5 4.4 1.8 9.2-1 13c-1.4 1.9-2.7 4-5 4c-2.3 0-3.6-2.1-5-4c-2.8-3.8-2.5-8.6-1-13c1.2-3.4 2.4-8 6-8Z", c.shade, 0.7)}
      ${flat("M60 37c4.5 0 8.6 .1 12 3c3.1 2.6 5.3 6 5 10c-.3 3.9-2.8 6.8-6 9c-3.3 2.2-7 2-11 2c-4 0-7.7 .2-11-2c-3.2-2.2-5.7-5.1-6-9c-.3-4 1.9-7.4 5-10c3.4-2.9 7.5-3 12-3Z", B)}
      ${shape("M53 41c2.5-.5 4.4-1.4 7-1.4c2.6 0 4.5 .9 7 1.4c-1.1 2.2-1.2 4.4-3 6c-1.2 1.1-2.4 2-4 2c-1.6 0-2.8-.9-4-2c-1.8-1.6-1.9-3.8-3-6Z", INK, c.line, 1.2)}
      ${ink("M60 49c0 1.4 .6 2.7 0 4c-.9 2.2-3.6 3.4-6 3c-1.8-.3-2.6-1.9-4-3M60 53c2.2 1.1 3.6 3.4 6 3c1.8-.3 2.6-1.9 4-3", c.line, 1.9)}
      ${look(c, 46, 35, 3.8)}
      ${look(c, 74, 35, 3.8)}
      ${ink("M40 29.6c2.2-.4 3.8-1.3 6-1c2 .3 3.2 1.5 5 2.4M80 29.6c-2.2-.4-3.8-1.3-6-1c-2 .3-3.2 1.5-5 2.4", c.line, 2.2)}</g></g>`; },

  // Andrewsarchus: an enormous crocodile-long skull on a wolfish striped body, small hooves on every foot
  andrewsarchus: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return all(`
    <g class="breathe"><g class="tail-wag">${shape(limb([[20, 62, 5], [11, 72, 4], [9, 86, 3.5], [13, 97, 1.5]]), c.shade, c.line)}</g>
      ${shape(limb([[36, 74, 9], [44, 86, 6], [38, 95, 3.8], [41, 106, 3.4]]), D, c.line)}${hoof(41, 110, c.line, 0.9)}
      ${shape(limb([[66, 72, 8], [72, 88, 5], [71, 98, 3.8], [74, 106, 3.4]]), D, c.line)}${hoof(74, 110, c.line, 0.9)}
      ${torso("M15 68C13 54 24 47 38 48C48 48 54 38 66 36C78 35 84 46 82 58C80 72 72 81 60 80C48 79 42 82 30 84C20 84 16 78 15 68Z", c.body, c.line, `${flat("M80 64C76 76 70 81 60 80C48 79 42 82 30 84C40 76 60 74 80 64Z", B)}${ink("M32 50L30 64M40 50L39 64M48 47L48 61M56 41L58 56", c.shade, 3.6)}`)}
      ${shape(limb([[27, 64, 13], [35, 80, 8.5], [23, 93, 4.4], [26, 106, 3.8]]), c.body, c.line)}${ink("M19 58L26 64M18 66L27 71M22 75L31 77", c.shade, 3)}${hoof(26, 110, c.line)}
      ${shape(limb([[62, 66, 10], [62, 84, 6], [59, 96, 4.2], [61, 106, 3.8]]), c.body, c.line)}${hoof(61, 110, c.line)}</g>
    <g class="head-tilt">${shape("M46 46L46 37L52 38L53 28L59 30L61 20L67 23L72 15L76 24L66 46Z", c.shade, c.line, 2.2)}
      ${shape("M78 22C78 13 83 8 88 10C93 12 93 19 90 25", c.body, c.line)}${flat("M82 21C82 16 85 13 87.5 14C90 15 89 20 87 23Z", D)}
      ${shape("M68 58C76 70 90 74 104 70C110 68 111 62 107 60L84 52Z", c.body, c.line)}${flat("M76 63C86 70 96 71 104 68C107 67 108 64 106 62L88 60Z", B)}
      ${flat("M82 50L108 53L107 61L86 60Z", MAW)}${flat("M90 60C96 56 103 57 106 61Z", TONGUE)}${flat("M89 61l2 -5l2.5 5.300ZM98 62l1.7 -4.600l2.3 5Z", TEETH)}
      ${shape("M60 48C58 32 68 20 82 21C92 22 98 30 106 34C114 37 116 44 114 49C112 54 106 55 100 54C92 53 86 53 82 58C79 63 74 64 70 62", c.body, c.line)}
      ${flat("M112 50C106 54 96 48 86 52C90 45 104 45 112 47Z", B)}${flat("M91 53.500l2 5l2.4 -4.800ZM99 54l1.7 4.500l2 -4.500ZM106 54.500l2.2 6l2.3 -7Z", TEETH)}
      ${shape("M108 35C112 34 117 38 115 42C112 44 108 41 108 35Z", INK, c.line, 1.2)}${ink("M94 38Q100 42 105 41M94 34Q98 36 100 38", c.line, 1.6, 0.5)}
      ${look(c, 83, 35, 3.9)}${ink("M76 30Q82 26 89 32", c.line, 2.4)}${ink("M68 40Q66 50 70 58", c.line, 1.8, 0.5)}</g>`, 0.98); },

  // Entelodont: the hell pig, a huge warthog-like head with bony cheek flanges and chin knobs on thin cloven legs
  entelodont: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(5.2 10.3) scale(0.898)">
    <g class="breathe"><g class="tail-wag">${tube("M16 54c-2.5 2.2-5.4 3.1-7 6c-1.7 3.2-.6 6.4-1 10", c.body, c.line, 3.4)}
      ${shape("M5 67c-.5 2.9-2.1 5.1-1.5 8c.5 2.5 2.2 3.8 3.5 6c1.8-2.2 4.3-3.3 5-6c.8-2.8-.9-5.1-1.4-8", c.shade, c.line, 2)}</g>
      ${shape(limb([[36, 72, 9], [45, 84, 6], [38, 93, 3.6], [41, 103, 3.4]]), D, c.line)}${hoof(41, 107.5, c.line, 0.9)}
      ${shape(limb([[72, 70, 9], [77, 84, 5.5], [75, 94, 3.7], [78, 103, 3.4]]), D, c.line)}${hoof(78, 107.5, c.line, 0.9)}
      ${torso("M13 66c-1.1-5.1 .6-10 4-14c3.4-3.9 8.1-4.5 13-6c4.9-1.4 9.4 .2 14-2c6-2.9 5.9-11.4 12-14c5.3-2.2 10.7-2.2 16 0c6.1 2.6 9.6 7.8 12 14c2.6 6.7 2.6 13.3 0 20c-2.4 6.2-6.1 11-12 14c-7.1 3.6-14.1 0-22 0c-8.6 0-16.2 3.6-24 0c-5.8-2.7-11.6-5.8-13-12Z", c.body, c.line, `${flat("M84 64c-2.4 6.2-6.1 11-12 14c-7.1 3.6-14.1 0-22 0c-8.6 0-16.2 3.6-24 0c6.5-2.2 11.5-3.8 18-6c8.6-2.9 15-6.9 24-8c5.7-.7 10.2 0 16 0Z", B)}${ink("M30 54c-.7 2.9-1.3 5.1-2 8M40 52c-.7 2.9-1.3 5.1-2 8M36 64c-.7 2.5-1.3 4.5-2 7M48 58c-.7 2.9-1.3 5.1-2 8", c.line, 1.8, 0.35)}`)}
      ${shape("M26 48l2-10l6 5l4-10l6 6l4-13l6 5l6-11c2.9 2.9 7.6 4 8 8c.5 4.6-4.6 6.9-8 10c-4.9 4.5-9.7 7.2-16 9c-6.2 1.8-11.5 .6-18 1Z", c.shade, c.line, 2)}
      ${shape(limb([[25, 62, 13], [34, 78, 8], [21, 91, 4.4], [24, 104, 3.8]]), c.body, c.line)}${hoof(24, 109.5, c.line)}
      ${shape(limb([[61, 62, 11], [62, 82, 6.2], [59, 94, 4.4], [61, 104, 3.8]]), c.body, c.line)}${hoof(61, 109.5, c.line)}</g>
    <g class="head-tilt">${shape("M66 34c-2.9-2.9-7.1-4-8-8c-.7-3.2-.6-7 2-9c2.8-2.2 6.9-.8 10 1c3.6 2.1 3.8 6.4 6 10", c.body, c.line)}
      ${flat("M67 29c-2.5 .2-5.4-2.5-5-5c.2-1.3 .9-2.3 2-3c2.6-1.7 8 2.1 7 5c-.6 1.7-2.2 2.9-4 3Z", D)}
      ${shape("M60 58c0-5.8-1.9-10.6 0-16c1.6-4.6 3.9-8.3 8-11c3.7-2.4 7.6-3.6 12-3c5.1 .7 7.6 5.3 12 8c4.9 3.1 9.2 4.7 14 8c3 2 6.1 2.9 8 6c2.3 3.7 2.7 8 1 12c-1.4 3.3-3.9 5.2-7 7c-4.4 2.5-8.9 1.5-14 2c-5.7 .6-10.2 .6-16 1", c.body, c.line)}
      ${flat("M114 63c.7-5-9-1.2-14-1c-5.1 .2-9.5-.3-14 2c-3.4 1.7-7.5 3.2-8 7c-.8 5.7 10.3 .4 16 0c5.1-.4 9.7 .6 14-2c2.6-1.6 5.6-3 6-6Z", B)}
      ${shape("M76 70c-.7 3.6-3.5 6.6-2 10c1.1 2.6 3.2 5 6 5c2.8 0 4.8-2.4 6-5c1.3-3-.6-5.8-1-9", c.body, c.line)}
      ${shape("M94 70c-.4 2.9-2.3 5.4-1 8c1 2.1 2.7 3.8 5 4c2.8 .2 5.1-2.3 6-5c1-2.8-1.3-5.1-2-8", c.body, c.line)}
      ${shape("M66 56c-2.9 3.6-7.1 5.5-8 10c-.7 3.6-1 7.8 2 10c2.6 1.9 6.1 1.5 9 0c3.6-1.9 3.7-6.2 5-10c1-2.8 1.3-5.1 2-8", c.shade, c.line, 2.3)}
      ${shape("M108 46c3.2 1.1 6.9 .3 9 3c2.5 3.1 2.9 8.3 0 11c-1.7 1.6-3.8 1.3-6 2", ROSE, c.line, 2)}
      <ellipse cx="113.6" cy="52" rx="1" ry="1.5" fill="${INK}"/>
      <ellipse cx="113.6" cy="57.4" rx="1" ry="1.5" fill="${INK}"/>
      ${ink("M112 65c-3.6 .4-6.4 1.3-10 1c-4.5-.4-8.1-1.6-12-4c-2.4-1.5-3.8-3.2-6-5", c.line, 1.9)}
      ${shape("M99 65c0-4-2.4-7.8 0-11c1.1-1.4 2.6-1.9 4-3l2 14", IVORY, c.line, 1.8)}
      ${flat("M90.3 62.6l1.7 4l1.7-4Z", TEETH)}
      ${flat("M107.3 65l1.7-6l1.7 6Z", TEETH)}
      ${look(c, 82, 45, 3.8)}
      ${ink("M75 39c2.9-.4 5.2-1.9 8-1c2.1 .7 3.2 2.3 5 3.6", c.line, 2.2)}</g></g>`; },

  // Chalicothere: a horse's head on a gorilla's stance, long clawed arms walked on their knuckles, back sloping to short hind legs
  chalicothere: (c) => { const B = belly(c), D = deepen(c.shade, 0.14);
    const fist = (x, f) => shape(`M${x - 6} 97C${x - 9} 104 ${x - 6} 110 ${x} 110C${x + 7} 110 ${x + 9} 103 ${x + 6} 97`, f, c.line) + shape(`M${x + 5} 104C${x + 3} 111 ${x - 7} 112 ${x - 13} 106C${x - 8} 107 ${x - 4} 105 ${x - 2} 102Z`, IVORY, c.line, 1.7) + ink(`M${x + 1} 106Q${x - 4} 109 ${x - 9} 107.5`, c.line, 1.2); return all(`
    <g class="breathe"><g class="tail-wag">${shape(limb([[20, 74, 4], [12, 80, 3.6], [9, 90, 2]]), c.shade, c.line)}</g>
      ${shape(limb([[46, 80, 9], [52, 92, 6.5], [48, 104, 5]]), D, c.line)}${paw(49, 110, D, c.line)}
      ${shape(limb([[80, 50, 9], [94, 66, 7], [95, 84, 5.6], [98, 100, 5]]), D, c.line)}${fist(99, D)}
      ${torso("M15 82C14 68 26 58 40 50C50 44 56 34 68 34C82 34 90 46 86 60C82 72 72 80 62 84C50 90 38 98 26 96C18 94 15 90 15 82Z", c.body, c.line, `${flat("M86 58C82 72 72 80 62 84C50 90 38 98 26 96C40 88 46 74 60 70C72 67 80 66 86 58Z", B)}${ink("M34 60L30 67M46 54L42 62M40 68L36 75M54 48L51 55", c.line, 1.8, 0.35)}`)}
      ${shape(limb([[29, 80, 13], [37, 94, 8], [28, 105, 5]]), c.body, c.line)}${paw(29, 110, c.body, c.line, 1.1)}
      ${shape(limb([[70, 52, 12], [77, 70, 8.5], [70, 86, 6.3], [72, 100, 5.6]]), c.body, c.line)}${ink("M73 66l-3 6M75 76l-4 6M71 88l-3 5", c.line, 1.6, 0.4)}${fist(73, c.body)}</g>
    <g class="head-tilt">${shape("M56 42L55 32L61 33L61 23L68 25L69 15L76 18L80 9L86 14L78 38Z", c.shade, c.line, 2.2)}
      ${shape("M60 42C64 30 72 16 84 14C92 13 98 18 103 25C108 31 114 34 114 41C114 48 106 50 100 47C94 44 90 42 86 46C82 50 84 54 82 60", c.body, c.line)}
      ${flat("M113 41C113 47 106 49 100 46C95 43 98 35 104 33C108 31 113 36 113 41Z", B)}
      ${shape("M80 17C78 10 80 6 84 5C89 7 91 13 88 19", c.body, c.line, 2.2)}${flat("M83 15C82 11 83 9 84.5 8.500C87 10 87.5 13 86.5 16Z", D)}
      ${ink("M100 43Q106 45 111 42M86 42Q80 38 82 32", c.line, 1.8)}<ellipse cx="109" cy="36" rx="1.6" ry="1.3" fill="${INK}"/>
      ${look(c, 93, 26, 3.8)}${ink("M87 21Q92 18 97 21", c.line, 2)}</g>`); },

  // Uintatherium: three pairs of blunt knobs down a long flat head, sabre canines beside the lip, rhino-heavy body
  uintatherium: (c) => { const B = belly(c), D = deepen(c.shade, 0.14);
    const knobs = (f, dx, dy) => [[[70, 40, 5], [66, 28, 4.2], [64, 19, 6]], [[87, 43, 5], [87, 32, 4], [87, 24, 5]], [[104, 50, 4], [107, 42, 3], [109, 37, 3.6]]].map((k) => shape(limb(k.map(([x, y, w]) => [x + dx, y + dy, w])), f, c.line, 2.2)).join(""); return all(`
    <g class="breathe"><g class="tail-wag">${shape(limb([[14, 60, 4], [8, 70, 3], [9, 82, 2]]), c.body, c.line, 2.2)}${shape("M6 81L6 92L10 88L13 92L12 81Z", c.shade, c.line, 1.8)}</g>
      ${shape(limb([[38, 78, 10], [42, 92, 7.5], [41, 103, 7]]), D, c.line)}${pad(41, 110, D, c.line, 0.95)}
      ${shape(limb([[74, 74, 10], [78, 90, 7.5], [77, 103, 7]]), D, c.line)}${pad(77, 110, D, c.line, 0.95)}
      ${torso("M10 68C8 50 22 44 36 46C46 47 52 36 64 37C78 38 86 48 86 62C86 76 78 86 64 86C52 86 44 90 32 88C18 88 11 80 10 68Z", c.body, c.line, `${flat("M85 68C82 80 76 86 64 86C52 86 44 90 32 88C24 88 18 84 15 80C36 84 62 82 85 68Z", B)}${ink("M34 50Q30 58 33 66M52 44Q48 54 50 64", c.line, 1.8, 0.3)}`)}
      ${shape(limb([[25, 70, 14], [28, 88, 9], [24, 102, 7.5]]), c.body, c.line)}${ink("M18 90Q24 93 32 90", c.line, 1.5, 0.45)}${pad(24, 110, c.body, c.line)}
      ${shape(limb([[62, 68, 12], [61, 88, 8.5], [59, 102, 7.5]]), c.body, c.line)}${ink("M54 90Q60 93 67 90", c.line, 1.5, 0.45)}${pad(59, 110, c.body, c.line)}</g>
    <g class="head-tilt">${knobs(tint(HORN, 0.05), 8, -3).replace(/fill="#[0-9a-f]+"/g, `fill="${deepen(HORN, 0.25)}"`)}
      ${shape("M62 50C54 46 50 40 54 36C60 34 66 40 70 46", c.body, c.line, 2.2)}${flat("M63 47C58 44 55 41 56 39C60 38 64 42 67 46Z", D)}
      ${shape("M62 68C58 54 62 42 72 40C82 39 88 47 98 47C107 47 113 52 114 59C115 66 110 70 103 70C94 70 90 76 82 79C72 81 65 76 62 68Z", c.body, c.line)}
      ${flat("M113 61C113 67 109 69 103 69C94 69 90 75 82 77.500C76 78 72 76 70 74C84 74 96 60 113 61Z", B)}
      ${knobs(HORN, 0, 0)}${shape("M91 67C91 77 93 86 97 92C100 84 101 76 100 67Z", IVORY, c.line, 1.9)}
      ${ink("M112 63Q104 68 90 66Q84 66 80 69M64 58Q66 66 72 71", c.line, 1.9)}<ellipse cx="110" cy="55.5" rx="1.7" ry="1.3" fill="${INK}"/>
      ${look(c, 79, 54, 3.8)}${ink("M73 49Q78 46 84 50", c.line, 2.2)}</g>`, 0.92, -1.5); },

  // Basilosaurus: a serpent of a whale swimming in coils, long toothed jaws, small flippers and tiny leftover hind legs
  basilosaurus: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return all(`
    <g class="tail-wag">${shape("M15 78C8 80 5 88 7 98C13 98 18 94 20 88C24 94 31 97 38 95C37 86 31 79 22 77Z", c.shade, c.line)}${ink("M11 93Q13 87 17 82M32 91Q26 87 21 82", c.line, 1.4, 0.5)}</g>
    <g class="breathe">${shape("M27 60C24 66 25 72 30 75C34 72 35 66 34 61Z", c.shade, c.line, 1.9)}${shape("M74 76C76 86 82 92 91 92C92 84 88 76 82 71Z", D, c.line, 2.1)}
      ${torso(limb([[92, 46, 15], [82, 62, 16], [66, 71, 15.5], [52, 62, 14], [41, 47, 12.5], [28, 45, 10], [19, 56, 7], [17, 69, 5], [18, 81, 3.6]]), c.body, c.line, `${flat("M102 54C98 72 82 88 66 87C52 86 44 72 38 60C34 56 28 54 26 60C28 48 40 48 48 60C56 74 66 82 76 76C88 70 92 58 94 50Z", B)}${ink("M92 73l-6 -6M83 81l-5 -8M72 86l-2 -9M61 85.500l2 -8M51 78l5 -6", c.line, 1.4, 0.4)}<g fill="${c.shade}"><circle cx="77" cy="56" r="2.6"/><circle cx="68" cy="63" r="2.2"/><circle cx="58" cy="57" r="2.8"/><circle cx="50" cy="46" r="2.4"/><circle cx="40" cy="39.5" r="2"/><circle cx="28" cy="41" r="2.2"/><circle cx="20" cy="51" r="1.7"/></g>`)}
      ${shape("M35 63C31 69 32 76 36 79C41 76 43 71 42 66", c.body, c.line, 1.9)}
      ${shape("M84 72C80 82 82 94 90 99C96 94 98 84 95 73", c.shade, c.line, 2.2)}${ink("M88 82l1 9M92 81l0 8", c.line, 1.3, 0.5)}</g>
    <g class="head-tilt">${shape("M76 50C86 61 100 64 111 60C115 58 115 53 112 51L86 42Z", c.body, c.line)}${flat("M82 53C91 61 102 62 110 58.500C113 57 113 54 111 53L90 48Z", B)}
      ${flat("M84 42L113 42L111 52L86 49Z", MAW)}${flat("M89 50.500l1.5 -4.500l2.2 4.700ZM96 52l1.5 -4.500l2.2 4.500ZM103 52.700l1.4 -4.500l2 4.200Z", TEETH)}
      ${shape("M66 40C68 27 78 21 89 23C97 25 104 32 112 35C117 37 117 43 113 45C104 46 94 42 87 44C82 46 81 50 76 51", c.body, c.line)}
      ${flat("M91 43.500l1.5 5l2.4 -4.500ZM98.5 44.500l1.5 4.700l2.2 -4.400ZM106 45.500l1.7 5l2.2 -5.500Z", TEETH)}${flat("M113 43C104 44.5 95 40.5 88 42.500C93 38 106 38 113 41Z", B)}
      ${ink("M66 40Q69 44.5 74 48", c.line, 2.4)}${look(c, 88, 33, 3.8)}${ink("M81 29Q87 25 94 30", c.line, 2.4)}<ellipse cx="107" cy="36" rx="1.7" ry="1.2" fill="${INK}"/></g>
    ${ink("M96 22C96 15 92 11 87 12M96 22C96 15 101 10 106 12", SPRAY, 2.6)}`, 0.98, -0.5); },

  // Doedicurus: a high humped shell swinging a long tail that ends in a spiked mace, small square head
  doedicurus: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(5.6 6.2) scale(0.918)">
    <g class="breathe">${shape("M41.5 88c0 3.9 .6 7 0 10.8c-.3 1.5-1.4 2.7-1 4.2c.4 1.5 1.7 2.2 3 3c3.1 1.9 6.9 1.9 10 0c1.3-.8 2.7-1.5 3-3c.3-1.6-1.5-2.6-2-4.2c-1.2-3.7 0-6.9 0-10.8", D, c.line)}${ink("M45.3 105.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M48.6 105.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.4 2.4M51.5 105.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${shape("M73.5 88c0 3.9 .6 7 0 10.8c-.3 1.5-1.4 2.7-1 4.2c.4 1.5 1.7 2.2 3 3c3.1 1.9 6.9 1.9 10 0c1.3-.8 2.7-1.5 3-3c.3-1.6-1.5-2.6-2-4.2c-1.2-3.7 0-6.9 0-10.8", D, c.line)}${ink("M77.3 105.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M80.6 105.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.4 2.4M83.5 105.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      <g class="tail-wag">${tube("M38 74c-5-1.4-10-.6-14-4c-4.2-3.6-5.3-8.6-6-14c-.6-5.1 1.3-9 2-14", c.body, c.line, 10)}
      ${ink("M29 67c-1.4 2.5-2.6 4.5-4 7M23 61c-2.9 .7-5.1 1.3-8 2M24 51c-3.2-.4-5.8-.6-9-1", c.shade, 2)}
      ${shape("M11.3 28.5l-8.7-6.4l10.7-1.3", IVORY, c.line, 1.9)}
      ${shape("M12.3 22.4l-3-10.4l9.3 5.4", IVORY, c.line, 1.9)}
      ${shape("M17 18l4-10l4 10", IVORY, c.line, 1.9)}
      ${shape("M23.4 17.4l9.3-5.4l-3 10.4", IVORY, c.line, 1.9)}
      ${shape("M28.7 20.8l10.7 1.3l-8.7 6.4", IVORY, c.line, 1.9)}
      ${shape("M30.8 27.2l7.4 7.8l-10.7-.6", IVORY, c.line, 1.9)}
      ${shape("M14.5 34.4l-10.7 .6l7.4-7.8", IVORY, c.line, 1.9)}
      ${shape("M21 15c3.9 0 7.6 1 10 4c2.3 2.9 2.7 6.4 2 10c-.7 3.8-2.6 7.1-6 9c-3.8 2.1-8.2 2.1-12 0c-3.4-1.9-5.3-5.2-6-9c-.7-3.6-.3-7.1 2-10c2.4-3 6.1-4 10-4Z", D, c.line)}
      <circle cx="17" cy="24" r="2" fill="${c.shade}"/>
      <circle cx="25" cy="30" r="2" fill="${c.shade}"/></g>
      ${shape("M34 88c0 4.5 .6 8.1 0 12.6c-.3 2-1.7 3.6-1 5.4c.6 1.4 1.7 2.1 3 3c3.9 2.6 9.1 2.6 13 0c1.3-.9 2.5-1.5 3-3c.6-2-1.5-3.4-2-5.4c-1.1-4.4 0-8.1 0-12.6", c.body, c.line)}${ink("M39 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M43 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M46.6 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${shape("M64 88c0 4.5 .6 8.1 0 12.6c-.3 2-1.7 3.6-1 5.4c.6 1.4 1.7 2.1 3 3c3.9 2.6 9.1 2.6 13 0c1.3-.9 2.5-1.5 3-3c.6-2-1.5-3.4-2-5.4c-1.1-4.4 0-8.1 0-12.6", c.body, c.line)}${ink("M69 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M73 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M76.6 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${torso("M30 88c-4.2-5.8-1.8-13 0-20c1.8-7.2 5.4-12.2 10-18c4.8-6 8.7-11.7 16-14c5.5-1.7 10.7-2.1 16 0c5.7 2.3 8.4 7.1 12 12c3.8 5.2 5.9 9.9 8 16c2.4 6.9 7.1 13.3 4 20c-2.6 5.6-8.3 7.7-14 10c-7.4 3-14 1.9-22 2c-6.5 .1-11.8 1.1-18-1c-4.7-1.6-9.1-2.9-12-7Z", c.body, c.line, `${ink("M33 62c6.8-.7 12.1-1.6 19-2c7.9-.4 14.1-.5 22 0c6.1 .4 10.9 1.3 17 2M30 76c7.2-.4 12.8-.8 20-1c8.6-.2 15.4-.2 24 0c7.6 .2 13.4 .6 21 1", c.line, 1.6, 0.5)}${ink("M46 46c-.7 5-1.3 9-2 14M62 38c0 7.9 0 14.1 0 22M78 44c.7 5.8 1.3 10.2 2 16M38 62c0 4.7 0 8.3 0 13M54 60c0 5.4 0 9.6 0 15M70 60c0 5.4 0 9.6 0 15M86 62c0 4.7 0 8.3 0 13M46 76c0 5.8 0 10.2 0 16M62 76c0 6.1 0 10.9 0 17M78 76c0 5.8 0 10.2 0 16", c.line, 1.6, 0.5)}<g opacity="0.9"><ellipse cx="54" cy="49" rx="3.6" ry="3.6" fill="${c.shade}"/><ellipse cx="70" cy="49" rx="3.6" ry="3.6" fill="${c.shade}"/><ellipse cx="46" cy="68" rx="3.6" ry="3.6" fill="${c.shade}"/><ellipse cx="62" cy="68" rx="3.6" ry="3.6" fill="${c.shade}"/><ellipse cx="78" cy="68" rx="3.6" ry="3.6" fill="${c.shade}"/><ellipse cx="38" cy="84" rx="3.6" ry="3.6" fill="${c.shade}"/><ellipse cx="54" cy="84" rx="3.6" ry="3.6" fill="${c.shade}"/><ellipse cx="70" cy="84" rx="3.6" ry="3.6" fill="${c.shade}"/><ellipse cx="86" cy="83" rx="3.6" ry="3.6" fill="${c.shade}"/></g>`)}
      ${ink("M30 88c5 1.1 8.9 2.3 14 3c6.4 .9 11.5 1 18 1c6.5 0 11.7 .5 18-1c6.1-1.5 10.2-4.5 16-7", c.line, 2, 0.8)}</g>
    <g class="head-tilt">${shape("M90 72c2.9-1.4 4.8-3.7 8-4c3.9-.3 7.1 1.4 10 4c2.6 2.2 3.7 4.9 5 8c1.7 4.1 3.4 7.9 2 12c-1.1 3.1-3.1 5.4-6 7c-3.5 2-7.1 1.7-11 1c-3.5-.6-5.8-2.6-9-4", c.body, c.line)}
      ${flat("M114 92c-1.4-2.6-5.1-1.3-8-1c-3.5 .4-6.4 1.6-9 4c-1.3 1.2-2.5 2.3-3 4c-1.5 4.8 9.6 2.5 14 0c2.9-1.7 7.6-4.1 6-7Z", B)}
      ${shape("M90 73c2.2-3.2 2.5-7.3 6-9c3.6-1.7 7.7-1.2 11 1c3.6 2.4 3.2 7 5 11c-3.6 .4-6.4 1.3-10 1c-4.5-.4-7.7-2.6-12-4Z", c.shade, c.line, 2.1)}
      ${ink("M101 66c0 3.6 0 6.4 0 10", c.line, 1.4, 0.5)}
      ${shape("M92 79c-2.2-1.8-5.1-2.3-6-5c-.8-2.4-1.2-5.7 1-7c2.5-1.5 4.5 2.6 7 4", c.body, c.line, 2)}
      ${ink("M113.6 93c-2.4 .7-4.1 2.4-6.6 2c-2.1-.3-3.2-1.9-5-3", c.line, 1.8)}
      <ellipse cx="112" cy="85.6" rx="1.4" ry="1.1" fill="${INK}"/>
      ${look(c, 101, 84, 3.8)}</g></g>`; },

  // Irish elk: proud stag with a full set of vast palmate antlers spread like hands, shaggy chest, slim cloven legs
  irishelk: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return all(`
    <g class="breathe">${shape("M17 62C11 60 8 64 9 70C14 73 19 71 21 67", B, c.line, 2)}
      ${shape(limb([[34, 74, 8], [41, 85, 5.5], [35, 94, 3], [38, 106, 2.7]]), D, c.line, 2.2)}${hoof(38, 110, c.line, 0.75)}
      ${shape(limb([[66, 72, 7], [72, 84, 4.5], [70, 95, 2.9], [73, 106, 2.7]]), D, c.line, 2.2)}${hoof(73, 110, c.line, 0.75)}
      ${torso("M15 68C14 58 24 53 36 55C46 56 52 48 62 46C74 44 82 52 80 64C78 76 68 80 56 78C46 76 40 80 30 81C20 81 15 76 15 68Z", c.body, c.line, `${flat("M78 70C74 78 66 80 56 78C46 76 40 80 30 81C38 73 60 74 78 70Z", B)}${ink("M50 55l-2 6M42 60l-2 5M58 54l-2 6", c.line, 1.6, 0.35)}`)}
      ${shape(limb([[27, 66, 12], [34, 79, 7.5], [24, 90, 3.6], [27, 106, 3]]), c.body, c.line)}${hoof(27, 110, c.line, 0.85)}
      ${shape(limb([[62, 64, 9], [62, 81, 5], [59, 94, 3.3], [60, 106, 3]]), c.body, c.line)}${hoof(60, 110, c.line, 0.85)}</g>
    <g class="head-tilt">${shape("M88 34C90 28 92 25 95 22C93 16 95 10 99 6L101 14L106 7L106 16L113 12L110 20L116 21L108 27C102 30 97 33 94 38Z", deepen(HORN, 0.12), c.line, 2.1)}
      ${shape("M83 37C78 33 72 32 66 34C56 38 44 34 38 26L30 28L34 21L22 20L32 15L20 8L35 9L34 5L43 9L49 6L50 12L59 7L57 15C66 17 72 20 76 25L88 34Z", HORN, c.line, 2.2)}${ink("M76 30Q62 26 50 20L36 12M56 24L38 22M62 24L52 12", c.line, 1.5, 0.4)}
      ${shape("M58 54C62 46 68 42 74 38L92 48C90 56 88 62 82 68L78 64L76 74L70 67L66 76L62 66", c.shade, c.line, 2.2)}
      ${shape("M80 42C74 42 68 39 67 34C74 32 80 35 84 39", c.body, c.line, 2.1)}
      ${shape("M74 48C73 38 82 32 91 35C98 38 102 45 109 49C114 52 113 60 107 61C100 62 96 57 90 58C82 59 75 56 74 48Z", c.body, c.line)}
      ${flat("M112 54C112 59 109 60 106 60C100 60 98 57 94 57C98 51 106 48 110 51Z", B)}${shape("M107 48C111 47 114 51 112 54C109 55 106 52 107 48Z", INK, c.line, 1)}
      ${ink("M108 57Q102 58 98 55", c.line, 1.6)}${look(c, 91, 44, 3.5)}${ink("M86 40Q90 37 95 41", c.line, 2)}</g>`, 0.96, -2); },

  // Paraceratherium: the tallest land mammal, a hornless rhino with a giraffe's neck, tufted tail and tree-trunk legs
  paraceratherium: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return all(`
    <g class="breathe"><g class="tail-wag">${shape(limb([[15, 60, 4], [9, 70, 2.8], [10, 83, 2]]), c.body, c.line, 2.2)}${shape("M7 82L6 93L10 90L13 93L13 82Z", c.shade, c.line, 1.8)}</g>
      ${shape(limb([[36, 74, 9], [40, 90, 6.5], [39, 103, 6]]), D, c.line)}${pad(39, 110, D, c.line, 0.85)}
      ${shape(limb([[70, 70, 9], [76, 88, 6.5], [75, 103, 6]]), D, c.line)}${pad(75, 110, D, c.line, 0.85)}
      ${torso("M11 66C10 52 22 47 36 49C46 50 52 42 60 36C68 30 72 20 78 14L95 28C91 38 84 46 82 56C80 72 72 80 60 80C48 80 42 84 30 83C18 82 12 76 11 66Z", c.body, c.line, `${flat("M94 29C91 38 84 46 82 56C80 72 72 80 60 80C48 80 42 84 30 83C24 82 20 80 17 77C38 78 58 72 68 56C74 46 82 36 88 26Z", B)}${ink("M58 45Q55 54 59 63M64 38Q70 42 76 42M69 30Q75 34 81 34M34 53Q30 60 32 66", c.line, 1.7, 0.35)}<g fill="${c.shade}" opacity=".7"><circle cx="44" cy="58" r="3"/><circle cx="50" cy="66" r="2.2"/><circle cx="39" cy="66" r="1.8"/></g>`)}
      ${shape(limb([[25, 66, 13], [28, 86, 8], [24, 102, 6.8]]), c.body, c.line)}${ink("M19 88Q25 91 32 88", c.line, 1.5, 0.45)}${pad(24, 110, c.body, c.line, 0.95)}
      ${shape(limb([[60, 62, 11.5], [60, 86, 7.5], [58, 102, 6.8]]), c.body, c.line)}${ink("M53 88Q59 91 66 88", c.line, 1.5, 0.45)}${pad(58, 110, c.body, c.line, 0.95)}</g>
    <g class="head-tilt">${shape("M88 16C89 10 92 7 96 8C98 12 96 16 93 19", D, c.line, 2.1)}
      ${shape("M73 24C72 14 79 9 88 11C97 13 102 19 108 22C113 24 115 29 113 34C112 38 108 38 106 35C104 39 98 40 92 38C82 37 74 34 73 24Z", c.body, c.line)}
      ${flat("M112 32C111 36 109 36 106 33C104 38 98 38.5 92 36.500C96 32 104 27 112 28Z", B)}
      ${shape("M77 19C72 15 71 9 74 6C80 6 84 11 84 17", c.body, c.line, 2.2)}${flat("M78 16C75 13 74.5 10 76 9C79 10 81 13 81 16Z", D)}
      ${ink("M106 34Q100 36 95 32", c.line, 1.9)}<ellipse cx="107.5" cy="26.5" rx="1.7" ry="1.3" fill="${INK}"/>
      ${look(c, 90, 22, 3.7)}${ink("M84 17.500Q89 14.5 95 18", c.line, 2)}
      ${ink("M105 36C105 42 108 44 107 49", "#5c7d3a", 2)}${shape("M106 43C100 42 97 45 97 50C102 51 106 48 106 43ZM107 45C112 43 116 46 115 51C111 53 107 50 107 45Z", LEAF, c.line, 1.5)}</g>`, 0.97); },

  // Macrauchenia: like a humpless camel with a short tapir trunk, big soft eye, long neck and three-toed feet
  macrauchenia: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return all(`
    <g class="breathe"><g class="tail-wag">${shape(limb([[18, 62, 4], [11, 70, 3.5], [10, 84, 2.5]]), c.shade, c.line, 2.2)}</g>
      ${shape(limb([[38, 72, 9], [47, 84, 6], [40, 94, 3.5], [43, 104, 3.5]]), D, c.line)}${paw(43, 110, D, c.line, 0.8)}
      ${shape(limb([[68, 70, 8], [75, 85, 5], [73, 95, 3.6], [76, 104, 3.5]]), D, c.line)}${paw(76, 110, D, c.line, 0.8)}
      ${torso("M14 68C12 55 24 48 38 50C48 51 54 48 60 42C67 35 69 24 73 16L89 24C87 34 81 42 81 54C81 70 72 78 58 77C46 76 40 82 29 82C19 82 15 77 14 68Z", c.body, c.line, `${flat("M88 26C86 35 81 42 81 54C81 70 72 78 58 77C46 76 40 82 29 82C40 72 62 74 69 58C74 46 76 36 80 24Z", B)}${ink("M60 48l-3 6M66 40l-3 5M44 56l-2 6M52 58l-2 6M36 56l-3 5M56 66l-2 5", c.line, 1.7, 0.35)}`)}
      ${shape(limb([[27, 66, 13], [37, 80, 8], [26, 92, 4.3], [29, 104, 4]]), c.body, c.line)}${paw(29, 110, c.body, c.line, 0.9)}
      ${shape(limb([[62, 66, 10], [64, 83, 5.8], [60, 94, 4.2], [62, 104, 4]]), c.body, c.line)}${paw(62, 110, c.body, c.line, 0.9)}</g>
    <g class="head-tilt">${shape("M58 44L56 36L62 36L62 27L68 27L69 18L76 18L74 32Z", c.shade, c.line, 2)}
      ${shape("M84 14C84 8 87 5 90 6C93 9 92 14 89 18", D, c.line, 2)}
      ${shape("M71 24C70 14 78 9 87 11C95 13 100 18 106 21C113 24 116 32 113 43C111 47 105 46 105 41C106 36 104 34 100 35C94 39 82 39 76 34C73 31 71 28 71 24Z", c.body, c.line)}
      ${flat("M99 34C94 37.5 83 37.5 78 34C84 30 94 28 101 30Z", B)}${ink("M107 27Q110 29 113 28M107 32Q110 34 113.5 33M106.5 37Q109 39 113 38", c.line, 1.4, 0.55)}
      ${shape("M75 17C71 12 71 6 75 4C80 6 82 11 81 16", c.body, c.line, 2.1)}${flat("M76 14C74 11 74 8 75.5 7C78 9 79 12 78.5 14Z", D)}
      <ellipse cx="109" cy="44" rx="1.9" ry="1.2" fill="${INK}"/>${ink("M101 35Q95 35 91 32", c.line, 1.8)}
      ${look(c, 89, 22, 4)}${ink("M83 17Q88 14 94 18M84 24l-3 1", c.line, 1.9)}</g>`, 0.96, 0); },

  // Thylacine: dark bars across the rump and a stiff straight tail, slim dog-like head yawning wide
  thylacine: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return all(`
    <g class="breathe"><g class="tail-wag">${shape(limb([[24, 62, 7.5], [14, 76, 4.5], [6.5, 92, 2]]), c.body, c.line)}</g>
      ${shape(limb([[38, 74, 9], [47, 86, 5.5], [38, 95, 3.6], [41, 104, 3.5]]), D, c.line)}${paw(41, 110, D, c.line, 0.85)}
      ${shape(limb([[70, 72, 8], [75, 87, 5], [73, 97, 3.8], [76, 104, 3.6]]), D, c.line)}${paw(76, 110, D, c.line, 0.85)}
      ${torso("M17 66C17 55 28 51 40 53C50 54 58 46 68 44C80 44 85 54 82 64C79 74 70 78 60 76C50 74 42 78 32 79C22 79 17 74 17 66Z", c.body, c.line, `${flat("M80 68C76 76 68 78 60 76C50 74 42 78 32 79C42 71 62 72 80 68Z", B)}${ink("M27 52L24 66M34 52L32 68M41 53L40 66M48 53L48 64M55 50L56 60M62 46L63 54", STRIPE, 3.4)}`)}
      ${shape(limb([[28, 68, 11], [37, 81, 7], [25, 93, 4], [28, 104, 3.8]]), c.body, c.line)}${ink("M19 64L28 67M19 71L29 73M25 79L33 79", STRIPE, 2.8)}${paw(28, 110, c.body, c.line, 0.95)}
      ${shape(limb([[66, 66, 10], [66, 83, 5.8], [62, 95, 4.2], [64, 104, 4]]), c.body, c.line)}${paw(64, 110, c.body, c.line, 0.95)}</g>
    <g class="head-tilt">${shape("M84 24C84 14 88 9 93 11C97 14 96 22 92 28", D, c.line, 2.2)}
      ${shape("M80 50C84 62 92 68 102 68C108 68 110 63 107 60L88 44Z", c.body, c.line)}${flat("M85 54C89 62 95 66 102 66C106 66 107 63 105 61L90 52Z", B)}
      ${flat("M86 43L110 37C111 45 109 55 105 61C97 60 89 54 86 43Z", MAW)}${flat("M91 53C96 48 103 52 105 60C99 60 94 57 91 53Z", TONGUE)}
      ${flat("M99 58l3.5 -4.500l1.5 6.500ZM93 54l2.5 -3.500l1.5 5Z", TEETH)}
      ${shape("M60 54C58 40 64 27 76 25C88 23 94 28 103 27C111 25 116 29 115 34C113 41 104 43 96 44C90 45 88 48 87 54C82 60 76 62 72 62", c.body, c.line)}
      ${flat("M113 36C111 41 104 42 96 42.500C90 43 87 46 85 52C80 50 82 42 90 39C98 37 106 38 113 36Z", B)}${flat("M97 43.500l2 5.500l2.5 -6ZM104 42l2 5l2 -5.700Z", TEETH)}
      ${shape("M108 26C112 24 117 26 116 30C113 33 108 31 108 26Z", INK, c.line, 1.2)}
      ${shape("M66 32C62 22 64 13 71 11C78 13 81 21 79 29", c.body, c.line, 2.3)}${flat("M69 28C67 21 68 16 71 15C75 17 76 22 75 27Z", D)}
      ${flat("M79 32C82 28 91 28 94 32C93 38 84 40 80 37Z", tint(c.body, 0.45))}${look(c, 87, 34, 3.6)}${ink("M80 29Q86 26 93 30", c.line, 2.2)}${ink("M64 44Q64 52 70 58", c.line, 1.7, 0.45)}</g>`, 0.96, 0); },

  // Diprotodon: a wombat the size of a rhino, barrel body, short thick legs turned in, big nose and two chisel teeth
  diprotodon: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(4.2 4.4) scale(0.922)">
    <g class="breathe">${shape("M34 86c.4 4.3 1.5 7.7 1 12c-.2 1.8-1.5 3.2-1 5c.3 1.3 1.1 2.1 2 3c3.9 4.2 12.1 4.2 16 0c.9-.9 2-1.7 2-3c.1-1.7-1.9-2.2-3-3.5c-.7-.9-1.4-1.5-2-2.5c-1.9-3.5 .6-7 1-11", D, c.line)}${ink("M48.5 106c0-.9 0-1.7 0-2.6M51.4 106c0-.9 0-1.7 0-2.6", c.line, 1.2)}
      ${shape("M73 86c.4 4.3 1.5 7.7 1 12c-.2 1.8-1.5 3.2-1 5c.3 1.3 1.1 2.1 2 3c3.5 3.6 10.5 3.6 14 0c.9-.9 2-1.7 2-3c.1-1.7-1.9-2.2-3-3.5c-.7-.9-1.4-1.5-2-2.5c-1.9-3.5 .6-7 1-11", D, c.line)}${ink("M85.5 106c0-.9 0-1.7 0-2.6M88.4 106c0-.9 0-1.7 0-2.6", c.line, 1.2)}
      <g class="tail-wag">${shape("M12 72c-2.5 .7-5.5-.1-7 2c-1.7 2.3 .6 5.1 1 8c2.9 .7 5.1 1.3 8 2", c.body, c.line, 2.2)}</g>
      ${torso("M10 78c-1.6-7.8-1.2-14.7 2-22c3.1-7 7.6-11.9 14-16c6.9-4.4 13.8-5.3 22-6c7.9-.7 14.6-1 22 2c6.7 2.7 12.1 5.9 16 12c3.9 6.2 4.5 12.7 4 20c-.5 6.8-1.5 12.9-6 18c-5.6 6.3-13.7 6.3-22 8c-9.2 1.9-16.7 1.6-26 1c-7.3-.5-14.6 1.9-20-3c-4.1-3.7-4.9-8.6-6-14Z", c.body, c.line, `${flat("M84 86c-5.6 6.3-13.7 6.3-22 8c-9.2 1.9-16.7 1.6-26 1c-7.3-.5-14.6 1.9-20-3c3.6-2.9 5.9-5.9 10-8c9-4.5 18.1 1.7 28 0c10.6-1.8 22.2-19 28-10c2.4 3.7 1.3 7.7 2 12Z", B)}${ink("M28 50c-1.1 3.2-1.9 5.8-3 9M42 45c-1.1 3.2-1.9 5.8-3 9M56 44c-.7 3.2-1.3 5.8-2 9M22 66c-.7 3.2-1.3 5.8-2 9M36 64c-1.1 3.2-1.9 5.8-3 9M50 62c-1.1 3.2-1.9 5.8-3 9", c.line, 1.8, 0.35)}`)}
      ${shape("M16.5 80c.4 6.3 1.4 11.1 1 17.4c-.2 3.1-2.2 5.7-1 8.6c.5 1.2 1.1 2 2 3c4.6 5.1 14.4 5.1 19 0c.9-1 2-1.7 2-3c.1-1.7-2.1-2.1-3-3.5c-1.3-2.1-1.5-4.1-2-6.5c-1.1-5.7 .6-10.3 1-16", c.body, c.line)}${ink("M34 109c0-.9 0-1.7 0-2.6M36.9 109c0-.9 0-1.7 0-2.6", c.line, 1.2)}
      ${shape("M57 80c.4 6.3 1.4 11.1 1 17.4c-.2 3.1-2.2 5.7-1 8.6c.5 1.2 1.1 2 2 3c4.4 4.8 13.6 4.8 18 0c.9-1 2-1.7 2-3c.1-1.7-2.1-2.1-3-3.5c-1.3-2.1-1.5-4.1-2-6.5c-1.1-5.7 .6-10.3 1-16", c.body, c.line)}${ink("M73.5 109c0-.9 0-1.7 0-2.6M76.4 109c0-.9 0-1.7 0-2.6", c.line, 1.2)}</g>
    <g class="head-tilt">${shape("M70 38c-2.9-2.9-6.5-4.2-8-8c-1.3-3.4-2.7-7.6 0-10c2.4-2.2 6-1.2 9 0c4.3 1.6 5.1 6.4 8 10", c.body, c.line)}
      ${flat("M71 33c-2.7 .7-5.1-3.2-5-6c.1-1.1 .3-2.1 1-3c2.1-2.6 8.1 2.9 7 6c-.5 1.4-1.5 2.6-3 3Z", D)}
      ${shape("M84 30c.7-3.6-.9-7.7 2-10c2.3-1.8 5.5-2.4 8-1c2.7 1.5 3 4.9 3 8c0 3.1-1.9 5.1-3 8", c.body, c.line, 2.2)}
      ${shape("M64 72c-1.4-6.5-4.2-11.4-4-18c.2-5.9 .5-11.2 4-16c3.1-4.2 7-6.7 12-8c4.9-1.3 9.2-.5 14 1c4.8 1.5 8.1 3.9 12 7c3.6 2.8 6.8 5 9 9c2.4 4.2 3.2 8.2 3 13c-.2 4.9-.8 9.3-4 13c-3.1 3.7-7.3 4.9-12 6c-4.9 1.2-9-.3-14 0c-3.6 .2-6.4 .6-10 1", c.body, c.line)}
      ${flat("M113 63c-1.8-3.7-6.9-3-11-3c-4.6 .1-8.3 1.4-12 4c-3.8 2.6-8.4 5.4-8 10c.2 1.9 .8 3.5 2 5c3.2 3.9 9.1 1.2 14 0c4.7-1.1 9.1-2.1 12-6c2.3-3 4.7-6.6 3-10Z", B)}
      ${shape("M101 40c3.6 1.1 7 .8 10 3c3.1 2.3 6.7 5.2 6 9c-.5 2.8-2.3 5.1-5 6c-3.4 1.1-6.6-1.4-9-4c-3.5-3.7-1.3-9-2-14Z", INK, c.line, 1.4)}
      ${ink("M108 47c1.1 .6 1.9 1 3 1.6", "#8a8f98", 1.6)}
      ${shape("M104 69c0 3.6-3.1 8.2 0 10c2.2 1.3 4.5-.6 7-1l.6-11", IVORY, c.line, 1.9)}
      ${ink("M107.6 70c0 2.9 0 5.1 0 8", c.line, 1.2)}
      ${ink("M113 65c-3.2 1.7-5.4 4.5-9 4.6c-3.5 .1-5.8-2.3-9-3.6", c.line, 2)}
      ${look(c, 86, 48, 4)}
      <ellipse cx="80" cy="60" rx="3.6" ry="2" fill="${c.shade}" opacity="0.55"/></g></g>`; },

  // Short-faced bear: racing on long slim legs, high shoulders, pug-short muzzle, lean for a bear
  shortfacedbear: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(7.9 9.4) scale(0.906)">
    <g class="breathe">${shape("M28 62c-1.4 5-1 9.7-4 14c-2.6 3.8-7.2 4.3-10 8c-2.8 3.7-6.5 7.6-5 12c1 2.9 3.8 3.8 6 6l-7 5c-2.5-3.2-5.8-5.1-7-9c-1.7-5.7 1.4-10.7 4-16c2.4-4.9 6.6-7.2 9-12c2.1-4.1 2.6-7.7 4-12", D, c.line)}
      ${shape("M66 56c-1.4 5-1.3 9.5-4 14c-2.6 4.4-7.4 5.6-10 10c-2.3 3.9-6 7.9-4 12c1.4 2.8 4.5 3.2 7 5l-6 6c-3.2-2.5-7.1-3.4-9-7c-2.7-5.1-.1-10.6 2-16c2.2-5.8 6.4-9 10-14", D, c.line)}
      <g class="tail-wag">${shape("M16 50c-2.5-.7-4.7-3.3-7-2c-2.3 1.3-2.7 4.5-2 7c.9 3.3 5.1 3.2 8 5", c.body, c.line, 2.2)}</g>
      ${torso("M12 60c-1.1-5.1 .4-10.2 4-14c4.1-4.3 10.1-3.3 16-4c5.7-.7 10.5 1.7 16 0c5.9-1.8 8.1-8.2 14-10c5.5-1.7 10.8-2.5 16 0c5.1 2.4 8.4 6.6 10 12c1.7 5.6 .8 10.9-2 16c-2.7 4.9-6.7 8.1-12 10c-6.8 2.5-12.8-1.2-20-2c-5.8-.7-10.3-2.9-16-2c-5.4 .8-8.6 6.8-14 6c-6-.9-10.7-6-12-12Z", c.body, c.line, `${flat("M86 60c-2.7 4.9-6.7 8.1-12 10c-6.8 2.5-12.8-1.2-20-2c-5.8-.7-10.3-2.9-16-2c-5.4 .8-8.6 6.8-14 6c3.6-3.6 5.5-7.7 10-10c5.2-2.7 10.2-1.6 16-2c7.9-.6 14.1 0 22 0c5 0 9 0 14 0Z", B)}${ink("M30 48c-.7 2.9-1.3 5.1-2 8M42 47c-.7 2.9-1.3 5.1-2 8M54 44c-.7 3.2-1.3 5.8-2 9", c.line, 1.8, 0.35)}`)}
      ${shape("M18 52c5.8 2.2 11 2.4 16 6c4.5 3.3 8.3 6.6 10 12c1.3 4.1 .7 7.7 0 12c-.7 4.5-4.3 7.5-4 12c.2 2.6 .3 5 2 7c2.4 2.7 7.6-.8 10 2c1.5 1.7 1.3 3.8 2 6l-21 0c-1.1-4-2.8-6.9-3-11c-.3-5.1 4.7-9.1 3-14c-1.2-3.6-4.2-5.4-7-8c-3.8-3.5-7.7-5.1-12-8", c.body, c.line)}
      ${ink("M43 109c0-1.2 0-2.2 0-3.4M48.6 109c0-1.1 0-1.9 0-3", c.line, 1.4)}
      ${shape("M76 50c2.9 4.3 5.1 7.7 8 12c2.9 4.3 5.5 7.4 8 12c2.6 4.8 1.9 10.4 6 14c2.4 2.1 5.5 2 8 4c2.2 1.8 3.2 3.8 5 6c-2.5 2.2-3.9 4.8-7 6c-4 1.6-8.3 1.3-12-1c-4.4-2.7-3.3-8.6-6-13c-3-4.8-6.2-7.8-10-12c-4.1-4.5-7.7-7.7-12-12", c.body, c.line)}
      ${ink("M99 104c.7-1.4 1.3-2.6 2-4M104 103.6c.7-1.4 1.3-2.6 2-4", c.line, 1.4)}</g>
    <g class="head-tilt">${shape("M74 26c-2.5-2.2-6-2.9-7-6c-1-3.1-.6-6.9 2-9c2.5-2 6-1.3 9 0c3 1.4 3.8 4.5 6 7", c.body, c.line)}
      ${flat("M75 21c-1.8 0-3.7-1.2-4-3c-.3-1.6 .6-3.2 2-4c2.1-1.2 5.9 .6 6 3c.1 2-2 4-4 4Z", D)}
      ${shape("M92 16c1.1-2.9 .3-6.5 3-8c2.5-1.4 5.8-.9 8 1c2.2 2 2.7 5.1 2 8c-.7 2.7-3.2 3.8-5 6", c.body, c.line, 2.2)}
      ${shape("M70 50c-1.1-5.8-4-10.2-3-16c.9-5.2 3.1-9.4 7-13c3.8-3.5 7.9-5.5 13-6c4.8-.4 9 .4 13 3c3.9 2.5 5.5 6.1 8 10c2 3.1 4 5.4 5 9c1 3.8 1.6 7.4 0 11c-1.4 3.3-3.9 5.3-7 7c-3.8 2.1-7.7 1.4-12 2c-3.6 .5-6.4 .6-10 1", c.body, c.line)}
      ${flat("M112 38c-2.2-2.6-5.6-3.3-9-3c-3.7 .3-6.5 2.2-9 5c-2.6 2.9-4.8 6.2-4 10c.7 3.2 2.9 5.8 6 7c3.4 1.3 6.8-.3 10-2c3.1-1.7 5.8-3.6 7-7c1.2-3.4 1.3-7.2-1-10Z", B)}
      ${shape("M104 32c2.9 0 5.6-1.6 8 0c2 1.4 3.8 3.7 3 6c-.8 2.3-3.6 3.2-6 3c-2.1-.2-4-1.2-5-3c-1.1-1.9 0-3.8 0-6Z", INK, c.line, 1.2)}
      ${flat("M100 45l13 0c-1.4 2.9-1 6.8-4 8c-2.3 1-5.1 .7-7-1c-2-1.7-1.3-4.5-2-7Z", MAW)}
      ${ink("M97 43c2.5 1.1 4.3 2.7 7 3c3.3 .4 5.8-1.3 9-2", c.line, 1.9)}
      ${flat("M101.3 45.6l1.7 3.6l1.7-3.6ZM108.3 45.2l1.7 3.6l1.7-3.6Z", TEETH)}
      ${look(c, 92, 32, 3.8)}
      ${ink("M85 26c2.5-.4 4.5-1.6 7-1c2 .5 3.2 1.9 5 3", c.line, 2.2)}</g></g>`; },

  // Aurochs: the wild ox, long horns sweeping forward, pale ring round the muzzle, stripe along the back, one hoof pawing
  aurochs: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return all(`
    <g class="breathe"><g class="tail-wag">${shape(limb([[14, 56, 3.5], [7.5, 68, 2.5], [9, 84, 2]]), c.body, c.line, 2.2)}${shape("M6 83C4 90 6 95 10 98C13 94 14 88 12 83Z", c.shade, c.line, 1.8)}</g>
      ${shape(limb([[34, 74, 9], [42, 86, 6], [36, 95, 3.8], [39, 106, 3.5]]), D, c.line)}${hoof(39, 110, c.line, 0.9)}
      ${shape(limb([[72, 72, 9], [87, 82, 5.8], [84, 93, 3.8], [79, 100, 3.3]]), D, c.line)}<g transform="rotate(38 78 101)">${hoof(78, 105, c.line, 0.9)}</g>
      ${torso("M12 64C10 50 22 45 34 47C46 48 50 34 64 32C78 31 88 42 87 58C86 74 78 84 64 83C52 82 44 86 32 85C20 85 13 76 12 64Z", c.body, c.line, `${flat("M84 70C80 80 74 84 64 83C52 82 44 86 32 85C24 84 20 82 17 78C36 80 62 80 84 70Z", B)}${flat("M13 58C15 48 24 45 34 47C46 48 50 34 64 32C68 32 71 32 74 34C62 36 56 46 48 51C38 56 22 50 13 58Z", tint(c.body, 0.4))}${ink("M60 44Q54 56 60 70M44 58Q41 66 44 74", c.line, 1.8, 0.3)}`)}
      ${shape(limb([[26, 66, 14], [34, 82, 8.5], [23, 93, 4.7], [26, 106, 4]]), c.body, c.line)}${hoof(26, 110, c.line)}
      ${shape(limb([[64, 68, 12], [64, 86, 6.5], [60, 96, 4.6], [62, 106, 4]]), c.body, c.line)}${hoof(62, 110, c.line)}</g>
    <g class="head-tilt">${shape(limb([[90, 40, 4], [103, 38, 4], [112, 28, 3], [108, 15, 1]]), deepen(IVORY, 0.16), c.line, 2.1)}
      ${shape("M74 46C66 46 60 42 60 37C67 34 74 37 79 42", c.body, c.line, 2.2)}${flat("M73 43C68 43 64 41 63 39C68 37 73 40 76 42Z", D)}
      ${shape("M72 54C70 42 78 35 89 37C98 39 101 47 105 55C110 62 114 68 111 74C108 80 98 80 93 75C88 70 74 68 72 54Z", c.body, c.line)}
      ${flat("M111 71C109 79 98 79 93 74C90 70 94 64 101 62C107 61 111 65 111 71Z", B)}${shape("M103 62C108 60 113 65 111 70C107 72 102 68 103 62Z", INK, c.line, 1.2)}${ink("M94 72Q100 76 107 74", c.line, 1.8)}
      ${shape("M74 42C78 32 90 31 97 40L93 41L93 48L88 43L86 51L82 44L77 49Z", c.shade, c.line, 2)}
      ${shape(limb([[80, 39, 5], [89, 28, 4.5], [100, 24, 3.6], [104, 12, 1]]), IVORY, c.line, 2.2)}${flat("M100 21C102 18 102.5 14 103.5 11C106 14 105 20 103 24Z", HOOF)}
      ${look(c, 91, 54, 3.8)}${ink("M86 49Q92 46 97 51", c.line, 2.2)}</g>`, 0.96, 0.5); },

  // Gigantopithecus: the giant ape seated front-on with bamboo in hand, crested crown, heavy brow, enormous arms
  gigantopithecus: (c) => { const B = belly(c); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(5.4 6.1) scale(0.903)">
    <g class="breathe">${shape("M40 86c-5.8-.7-10.4-3.6-16-2c-4.7 1.4-8.9 3.6-11 8c-1.8 3.9-2.2 8.3 0 12c2.3 3.9 6.7 4.8 11 6c6.2 1.8 12.3 2.2 18-1c3.6-2 5.1-5.1 8-8", c.body, c.line)}${shape("M24 98c-3.1-1-6.2-2.6-9-1c-2.5 1.4-4 4.1-4 7c0 2.9 1.7 5.2 4 7c3.7 2.9 9.1 2.6 13 0c2.6-1.7 5.2-3.9 5-7c-.2-3.9-5.3-4.7-9-6Z", SKIN, c.line, 2.2)}${ink("M17.6 111c.1-1.4 .3-2.6 .4-4M23 111c0-1.4 0-2.6 0-4", c.line, 1.4)}${mirror(`${shape("M40 86c-5.8-.7-10.4-3.6-16-2c-4.7 1.4-8.9 3.6-11 8c-1.8 3.9-2.2 8.3 0 12c2.3 3.9 6.7 4.8 11 6c6.2 1.8 12.3 2.2 18-1c3.6-2 5.1-5.1 8-8", c.body, c.line)}${shape("M24 98c-3.1-1-6.2-2.6-9-1c-2.5 1.4-4 4.1-4 7c0 2.9 1.7 5.2 4 7c3.7 2.9 9.1 2.6 13 0c2.6-1.7 5.2-3.9 5-7c-.2-3.9-5.3-4.7-9-6Z", SKIN, c.line, 2.2)}${ink("M17.6 111c.1-1.4 .3-2.6 .4-4M23 111c0-1.4 0-2.6 0-4", c.line, 1.4)}`)}
      ${shape("M60 38c7.3 0 13.5 .5 20 4c6.3 3.4 11.4 7.4 14 14c2.9 7.4 .2 14.3-2 22c-2.2 7.7-3.7 15-10 20c-6.4 5-13.9 5-22 5c-8.1 0-15.6 0-22-5c-6.3-5-7.8-12.3-10-20c-2.2-7.7-4.9-14.6-2-22c2.6-6.6 7.7-10.6 14-14c6.5-3.5 12.7-4 20-4Z", c.body, c.line)}
      ${flat("M60 52c5.9 0 12.1-.5 16 4c3.8 4.4 2.7 10.2 2 16c-.8 7-2.3 13.7-8 18c-3.1 2.3-6.1 4-10 4c-3.9 0-6.9-1.7-10-4c-5.7-4.3-7.2-11-8-18c-.7-5.8-1.8-11.6 2-16c3.9-4.5 10.1-4 16-4Z", B)}
      ${ink("M60 60c0 3.6 0 6.4 0 10M48 71c2.5 1.1 4.5 1.9 7 3M72 71c-2.5 1.1-4.5 1.9-7 3", c.line, 1.7, 0.35)}</g>
    ${shape("M88 2l6 0l3 96l-6 0Z", LEAF, c.line, 2)}
    ${ink("M89 26c1.8 0 3.2 0 5 0M90.4 50c1.7 0 2.9 0 4.6 0M91 90c1.9 0 3.5 0 5.4 0", c.line, 1.7)}
    ${shape("M91 14c3.2-3.2 4.5-8.1 9-9c3.7-.7 6.4 1.9 10 3c-2.9 2.5-4.4 5.8-8 7c-3.8 1.3-7-.6-11-1Z", LEAF, c.line, 1.9)}
    ${shape("M93 34c3.6-2.5 5.6-6.6 10-7c4.3-.4 7 3.2 11 5c-3.6 2.2-5.8 5.6-10 6c-4.2 .4-7-2.6-11-4Z", LEAF, c.line, 1.9)}
    <g class="breathe">${shape("M36 44c-5.8 2.2-11 2.4-16 6c-5.9 4.2-9.8 9.1-12 16c-1.9 6.2-2 11.8 0 18c1.9 5.9 4.8 10.6 10 14c3.8 2.5 7.8 5.7 12 4c3.3-1.4 5.7-4.4 6-8c.4-4.6-6.5-5.6-8-10c-1.4-4.1-1.5-8 0-12c1.8-4.8 6.4-6.4 10-10", c.body, c.line)}
      ${shape("M20 90c-2.9 2.7-2.7 7.4-1 11c1.4 3 3.8 5.1 7 6c3.5 1 7.4 .6 10-2c2.6-2.6 3.3-6.6 2-10c-1.3-3.4-4.5-5-8-6c-3.5-1-7.4-1.5-10 1Z", SKIN, c.line, 2.2)}
      ${ink("M26 106c.4-1.8 .6-3.2 1-5M31.4 106c.2-1.8 .4-3.2 .6-5", c.line, 1.4)}
      ${shape("M84 44c5.8 2.2 10.8 2.8 16 6c5.4 3.3 10.6 6.1 13 12c1.6 4 2.6 8 1 12c-1.8 4.3-5.5 6.9-10 8c-5.1 1.2-10.3-.2-14-4c-2.2-2.3-5.1-5-4-8c.9-2.4 5.2-1.5 6-4c1.4-4-6.4-3.8-10-6", c.body, c.line)}
      ${shape("M100 64c-2.7-2.5-6.6-3.5-10-2c-2.6 1.1-4.1 3.3-5 6c-1.1 3.5-.3 7.1 2 10c2.4 3 6.3 5.2 10 4c3.4-1.1 5.3-4.5 6-8c.7-3.7-.2-7.5-3-10Z", SKIN, c.line, 2.2)}
      ${ink("M86 69c2.2 .4 3.8 .6 6 1M86.4 74.6c2 .1 3.6 .3 5.6 .4", c.line, 1.4)}</g>
    <g class="head-tilt">${shape("M36 32c-2.2-1.1-3.7-3.7-6-3c-3.1 .9-2.6 6.1-1 9c1.3 2.3 3.8 2.6 6 4", SKIN, c.line, 2.1)}${mirror(`${shape("M36 32c-2.2-1.1-3.7-3.7-6-3c-3.1 .9-2.6 6.1-1 9c1.3 2.3 3.8 2.6 6 4", SKIN, c.line, 2.1)}`)}
      ${shape("M60 4c3.9 0 6.7 2 10 4c4.3 2.7 7.1 5.8 10 10c3.1 4.5 4.9 8.6 6 14c1.2 5.6 2.1 10.7 0 16c-2.3 5.7-6.6 9.2-12 12c-4.6 2.3-8.8 3-14 3c-5.2 0-9.4-.7-14-3c-5.4-2.8-9.7-6.3-12-12c-2.1-5.3-1.2-10.4 0-16c1.1-5.4 2.9-9.5 6-14c2.9-4.2 5.7-7.3 10-10c3.3-2 6.1-4 10-4Z", c.body, c.line)}
      ${flat("M60 27c3.4 0 4.6-4.6 8-5c3.8-.5 7.7 .9 10 4c2.1 2.9 1.5 6.4 1 10c-.5 3-2.8 4.9-3 8c-.2 3 2.7 5.1 2 8c-.9 3.7-4.6 5.3-8 7c-3.3 1.6-6.3 2-10 2c-3.7 0-6.7-.4-10-2c-3.4-1.7-7.1-3.3-8-7c-.7-2.9 2.2-5 2-8c-.2-3.1-2.5-5-3-8c-.5-3.6-1.1-7.1 1-10c2.3-3.1 6.2-4.5 10-4c3.4 .4 4.6 5 8 5Z", SKIN)}
      ${ink("M41 28c3.2-1.2 5.5-3.4 9-3.4c3.9 0 6.1 4.4 10 4.4c3.9 0 6.1-4.4 10-4.4c3.5 0 5.8 2.2 9 3.4", c.line, 3)}
      <ellipse cx="56.6" cy="43" rx="1.7" ry="1.3" fill="${INK}"/>
      <ellipse cx="63.4" cy="43" rx="1.7" ry="1.3" fill="${INK}"/>
      ${ink("M52 45c.7-1.8 .5-3.7 2-5c1.7-1.4 3.8-1 6-1c2.2 0 4.3-.4 6 1c1.5 1.3 1.3 3.2 2 5", c.line, 1.5, 0.6)}
      ${ink("M50 51c3.6 1.3 6.2 3.6 10 3.6c3.8 0 6.4-2.3 10-3.6", c.line, 2)}
      ${look(c, 50, 34, 3.7)}
      ${look(c, 70, 34, 3.7)}
      ${ink("M60 8c0 4.3 0 7.7 0 12M53 11c-.4 2.5-.6 4.5-1 7M67 11c.4 2.5 .6 4.5 1 7", c.line, 1.7, 0.4)}</g></g>`; },

  // Arsinoitherium: two gigantic hollow horns side by side rising from the nose, tiny knobs over the eyes, elephant legs
  arsinoitherium: (c) => { const B = belly(c), D = deepen(c.shade, 0.14); return `<g stroke-linejoin="round" stroke-linecap="round" transform="translate(5.1 6.2) scale(0.918)">
    <g class="breathe">${shape("M33 84c0 5 .5 8.9 0 13.8c-.2 2.2-1.9 4.1-1 6.2c.6 1.4 1.7 2.2 3 3c3.3 2.2 7.7 2.2 11 0c1.3-.8 2.5-1.6 3-3c.8-2.2-1.5-3.9-2-6.2c-1-4.9 0-8.8 0-13.8", D, c.line)}${ink("M37.2 106.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M40.7 106.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M43.9 106.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.4 2.4", c.line, 1.2)}
      ${shape("M65 84c0 5 .5 8.9 0 13.8c-.2 2.2-1.9 4.1-1 6.2c.6 1.4 1.7 2.2 3 3c3.3 2.2 7.7 2.2 11 0c1.3-.8 2.5-1.6 3-3c.8-2.2-1.5-3.9-2-6.2c-1-4.9 0-8.8 0-13.8", D, c.line)}${ink("M69.2 106.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M72.7 106.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M75.9 106.4c.5-.9 .3-2.4 1.3-2.4c1.1 0 .9 1.5 1.5 2.4", c.line, 1.2)}
      <g class="tail-wag">${tube("M14 58c-2.2 2.9-4.9 4.6-6 8c-1.1 3.4 0 6.4 0 10", c.body, c.line, 3.4)}
      ${shape("M5 73c-.5 2.9-2.1 5.1-1.5 8c.5 2.5 2.2 3.8 3.5 6c1.8-2.2 4.3-3.3 5-6c.8-2.8-.9-5.1-1.4-8", c.shade, c.line, 2)}</g>
      ${torso("M10 72c-1.4-6.5 .2-12.6 4-18c3.9-5.6 9.6-7.8 16-10c6.8-2.4 12.8-1.7 20-2c6.5-.3 11.8-2 18 0c5.9 1.9 10.5 4.9 14 10c3.7 5.5 5.1 11.5 4 18c-1.1 6.7-4.6 11.9-10 16c-7 5.3-15.3 3.5-24 4c-10.1 .6-19.2 3-28-2c-6.6-3.8-12.4-8.5-14-16Z", c.body, c.line, `${flat("M86 70c-1.1 6.7-4.6 11.9-10 16c-7 5.3-15.3 3.5-24 4c-10.1 .6-19.2 3-28-2c8.6-2.2 15.4-3.5 24-6c8.7-2.5 15.3-5.4 24-8c5-1.5 9-2.6 14-4Z", B)}${ink("M26 54c-.7 3.2-1.3 5.8-2 9M38 50c-.7 3.6-1.3 6.4-2 10M50 50c-.7 3.6-1.3 6.4-2 10", c.shade, 2)}`)}
      ${shape("M16.5 80c0 6.3 .5 11.2 0 17.4c-.2 3.1-2.5 5.9-1 8.6c.7 1.3 1.7 2.1 3 3c4.1 2.9 9.9 2.9 14 0c1.3-.9 2.3-1.6 3-3c1.4-2.8-1.5-5.5-2-8.6c-.9-6.2 0-11.1 0-17.4", c.body, c.line)}${ink("M21.9 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M26.2 108.4c.5-.9 .3-2.4 1.4-2.4c1 0 .8 1.5 1.3 2.4M30 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}
      ${shape("M51.5 80c0 6.3 .5 11.2 0 17.4c-.2 3.1-2.5 5.9-1 8.6c.7 1.3 1.7 2.1 3 3c4.1 2.9 9.9 2.9 14 0c1.3-.9 2.3-1.6 3-3c1.4-2.8-1.5-5.5-2-8.6c-.9-6.2 0-11.1 0-17.4", c.body, c.line)}${ink("M56.9 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4M61.2 108.4c.5-.9 .3-2.4 1.3-2.4c1.1 0 .9 1.5 1.4 2.4M65 108.4c.5-.9 .4-2.4 1.4-2.4c1 0 .9 1.5 1.4 2.4", c.line, 1.2)}</g>
    <g class="head-tilt">${shape("M96 54c1.4-6.5 2.1-11.6 4-18c1.8-5.9 2.9-10.7 6-16c2.6-4.4 5.8-7 9-11c.4 8.3 1.6 14.7 1 23c-.7 8.8-3.2 15.4-5 24", HORN, c.line, 2.2)}
      ${shape("M64 46c-3.6 0-7 1.9-10 0c-3.3-2.1-6-6.7-4-10c1.9-3.2 6.4-2.7 10-2c4.5 .9 6.4 5.1 10 8", c.body, c.line)}
      ${flat("M62 43c-1.3 1.8-4.6 .7-6-1c-1-1.1-1.5-2.6-1-4c.9-2.4 5.8-1.3 7 1c.7 1.3 .8 2.8 0 4Z", D)}
      ${shape("M60 74c-1.1-5.8-3.5-10.2-3-16c.5-5.3 1-10.4 5-14c3.4-3.1 7.5-4.3 12-4c4.8 .3 7.6 4 12 6c5 2.3 9.3 3.3 14 6c4.2 2.4 8.3 3.9 11 8c2.9 4.3 4.3 9 3 14c-1 3.8-2.8 6.7-6 9c-4.1 3-8.9 2.2-14 2c-5.2-.2-8.9-3.4-14-3c-3 .2-5.1 1.3-8 2", c.body, c.line)}
      ${flat("M114 74c-1.5-4.1-7.7-1.2-12-1c-4.4 .2-8.1 .1-12 2c-3.4 1.7-8.4 3.2-8 7c.4 4.4 7.6 2.7 12 3c5.1 .3 9.9 1 14-2c3.2-2.3 7.4-5.4 6-9Z", B)}
      ${shape("M73 44c.4-2.9-1.2-6.1 1-8c1.7-1.4 4-1.8 6-1c3.4 1.3 1.3 6.4 2 10", IVORY, c.line, 2)}
      ${shape("M80 56c0-7.2-.8-12.8 0-20c.8-6.6 1.4-11.9 4-18c2.4-5.5 5.8-9 9-14c2.9 7.2 6 12.5 8 20c1.9 7 2.7 12.7 3 20c.3 6.5-.6 11.5-1 18c-4 1.4-6.8 4.4-11 4c-5.6-.5-7.7-6.4-12-10Z", IVORY, c.line, 2.3)}
      ${ink("M85 46c2.5 1.1 4.3 2.9 7 3c3.1 .1 5.1-1.9 8-3M86 36c2.2 1.1 3.6 3 6 3c2.4 0 3.8-1.9 6-3M88 26c1.4 .7 2.4 1.9 4 2c1.7 .1 2.8-1.3 4.4-2", c.line, 1.4, 0.45)}
      ${ink("M112 76c-2.9 .9-5 2.6-8 2.6c-3 0-5.1-1.7-8-2.6", c.line, 1.9)}
      <ellipse cx="110" cy="67" rx="1.6" ry="1.3" fill="${INK}"/>
      ${look(c, 74, 59, 3.9)}</g></g>`; },
};

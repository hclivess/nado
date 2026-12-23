// pets-art/hoofed2.js — bespoke hand-drawn SVG art for more DEER, ANTELOPES & BOVIDS (a companion to hoofed.js).
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120. Palette-driven:
//   c.body (main coat) · c.shade (markings) · c.line (outline). Antlers, horns, hooves and the true black or white
//   markings are fixed. The body, heads and horns come from the shared parts in hoofed.js; every species has its own
//   build, pose, horns or antlers, and markings.
import { deepen, tint, tube, belly, pom } from "../pets-draw.js";
import { hoof, face, profile, horn, pair, ear, tail, scut, fillp, line, shape, flip, HORN, HORNL, DARKH, DARKL, WHITE, BLACK } from "./hoofed.js";

const ANTLER = "#dcc094", ANTLERL = "#7d5d38";
const antler = (d, w = 3.4, f = ANTLER) => tube(d, f, ANTLERL, w);
const spots = (P, r = 1.8, f = WHITE) => `<g fill="${f}">${P.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}</g>`;
const ROCK = "#8c8f96", ROCKL = "#5c6067";

export const ART_HOOFED2 = {
  // ── Nyala — a shaggy fringe under throat and belly, thin white stripes, tan stockings, a white chevron ─────────
  nyala: (c) => `
    ${tail(c, 96, 61, 18, WHITE, 3.4)}
    <g class="breathe">${hoof(c, { nx: 41, ny: 50, nw: 17, wx: 58, wy: 55, rx: 97, ry: 59, cx: 34, cy: 74, by: 84, sag: 2, bd: 2, fl: 45, hl: 89, lw: 6.4, under: null, sock: ["#e0a45c", 93],
      on: () => line("M60 58q-3 10 0 21M67 60q-3 10 0 19M74 60q-3 10 0 18M81 60q-2 9 1 15", WHITE, 1.7) + spots([[89, 72], [92, 78], [86, 79]], 1.4) })}
      ${shape("M35 74L36 90L40 84L43 93L47 85L51 94L55 86L59 94L63 86L67 93L71 85L75 91L78 83Q60 84 50 78Q42 74 35 74Z", c.shade, c.line, 2)}</g>
    <g class="head-tilt">
      ${pair(38, () => horn([[42, 37], [50, 29], [50, 20], [44.5, 13], [46, 7.5]], 6.4, 2, DARKH, DARKL))}${line("M45.4 10.5l.4-2M30.6 10.5l-.4-2", WHITE, 2)}
      ${ear(c, 47, 44, 17, -10, 0.38)}${ear(c, 29, 44, 17, 190, 0.38)}
      ${face(c, 38, 49, { w: 11, l: 25, mw: 6, r: 3.7, ex: 7.4, on: line("M32 56L38 59L44 56", WHITE, 2.6), over: spots([[31, 60], [45, 60]], 1.3) })}
    </g>`,

  // ── Sitatunga — the marsh antelope: wading knee-deep among reeds, shaggy coat, faint stripes, spiral horns ──────
  sitatunga: (c) => flip(`
    ${line("M103 104Q104 80 100 58M109 104Q111 86 110 70M12 106Q14 92 11 80", "#5f8f46", 3)}${line("M100.6 62L99 50M110 72L110.4 62M11 82L9.6 72", "#8a5a34", 5)}
    ${tail(c, 92, 60, 14, c.shade, 3)}
    <g class="breathe">${hoof(c, { nx: 41, ny: 50, nw: 17, wx: 57, wy: 59, rx: 93, ry: 56, cx: 34, cy: 75, by: 85, sag: 3, bd: 2, fl: 45, hl: 85, lw: 6.4, under: c.shade,
      on: () => line("M60 63v12M67 63v13M74 62v13M81 61v11", tint(c.body, 0.6), 1.8) })}
      ${shape("M36 56L33 66L37 68L35 76L41 76L41 82L47 78L49 81L52 72L54 62Z", c.shade, c.line, 2)}</g>
    <g class="head-tilt">
      ${pair(39, () => horn([[43, 37], [51, 30], [49, 21], [55, 14], [53, 8]], 6, 1.8, HORN, HORNL))}
      ${ear(c, 48, 45, 17, 4, 0.44)}${ear(c, 30, 45, 17, 176, 0.44)}
      ${face(c, 39, 50, { w: 11, l: 25, mw: 6.2, r: 3.7, ex: 7.2, on: line("M33.5 57L39 59L44.5 57", WHITE, 2.4), over: spots([[32, 61.4], [46, 61.4]], 1.3) })}
    </g>
    <path d="M8 104Q14 96 34 97Q62 93 92 97Q110 97 112 104Q110 112 60 112Q12 112 8 104Z" fill="#4f9fc0" opacity=".8"/>${line("M36 100q9-2.6 18 0M76 101q8-2.4 17 0M20 106q8-2 15 0M56 107q10-2 20 0", "#cdeaf2", 1.7)}`),

  // ── Waterbuck — a white ring round the rump, white throat bib, shaggy neck, long ringed horns bowed forward ─────
  waterbuck: (c) => `
    ${tail(c, 98, 61, 18, BLACK, 3)}
    <g class="breathe">${hoof(c, { nx: 41, ny: 50, nw: 20, wx: 60, wy: 55, rx: 99, ry: 57, cx: 33, cy: 74, by: 86, sag: 2, bd: 1, fl: 45, hl: 90, lw: 7, under: null,
      sock: [deepen(c.shade, 0.25), 92], on: () => line("M86 59Q77 68 80 79Q84 88 93 86", WHITE, 4.4) + line("M58 60l2 5M56 69l2 5M61 77l2 4M67 64l2 4M68 74l2 4", c.shade, 2) })}
      ${shape("M31.6 62L30 70L34 72L33 79L39 79L41 84L46 79L51 81L52 74L57 71L54 62Z", c.body, c.line, 2)}${line("M34 65Q42 77 51 65", WHITE, 4)}</g>
    <g class="head-tilt">
      ${pair(39, () => horn([[43, 38], [51, 28], [55, 17], [51, 8]], 6.2, 1.8, DARKH, DARKL, 9, 0.8))}
      ${ear(c, 48, 45, 15, -4, 0.46, WHITE)}${ear(c, 30, 45, 15, 184, 0.46, WHITE)}
      ${face(c, 39, 50, { w: 11.4, l: 25, mw: 6.8, r: 3.6, ex: 7.4, muzzle: WHITE, on: line("M29 45.6Q31.6 42 34.6 43M49 45.6Q46.4 42 43.4 43", WHITE, 2.4) + fillp("M34 51Q39 47 44 51L45 62H33Z", c.shade) })}
    </g>`,

  // ── Lechwe — rump higher than the shoulder, long thin horns in a double curve, black shins, white underside ────
  lechwe: (c) => flip(`
    ${tail(c, 97, 56, 20, BLACK, 2.8)}
    <g class="breathe">${hoof(c, { nx: 43, ny: 46, nw: 13, wx: 58, wy: 60, rx: 98, ry: 53, cx: 37, cy: 72, by: 82, sag: 3, bd: 0, fl: 46, hl: 90, lw: 5.8, under: WHITE,
      on: (g) => fillp(`M36 44L42 44Q43 58 45 74L40 76Q37 60 36 44Z`, WHITE) + fillp(`M43 88h5l-.6 16h-4ZM${g.hl - 3.4} 91h4l-.4 13h-4Z`, BLACK) })}</g>
    <g class="head-tilt">
      ${horn([[38, 31], [46, 23], [57, 21], [64, 9]], 4.6, 1.5, deepen(DARKH, 0.3), DARKL)}
      ${horn([[42, 33], [51, 26], [63, 25], [71, 13]], 5.2, 1.5, DARKH, DARKL, 8, 0.7)}
      ${ear(c, 46, 40, 15, 12, 0.32)}
      ${profile(c, 36, 42, { l: 18, dp: 8.5, drop: 8, cheek: 13, back: 11, muzzle: WHITE, on: fillp("M30 40Q36 34 42 39L42 47Q36 51 30 46Z", tint(c.body, 0.6)) })}
    </g>`),

  // ── Topi — on lookout from a termite mound: high shoulder, long blazed face, dark patches on shoulder and thigh ──
  topi: (c) => { const dk = deepen(c.shade, 0.42); return `
    ${shape("M22 111Q28 101 42 100L58 98Q74 97 92 100Q104 102 108 111Z", "#a9653c", "#6d3d20", 2.2)}${line("M38 106h6M66 104h7M88 106h6", "#6d3d20", 1.8)}
    ${tail(c, 97, 61, 20, BLACK, 2.8)}
    <g class="breathe">${hoof(c, { nx: 43, ny: 42, nw: 15, wx: 60, wy: 50, rx: 97, ry: 60, cx: 37, cy: 70, by: 79, sag: 1, bd: 0, fl: 46, hl: 88, lw: 6, fy: 101, under: null, sock: ["#e0a95a", 90],
      on: () => fillp("M39 68Q48 60 56 68Q56 78 50 81L49.6 90H43L42 81Q38 76 39 68Z", dk) + fillp("M80 72Q86 62 96 66Q97 74 94 82L93 90H86Q80 82 80 72Z", dk) })}</g>
    <g class="head-tilt">
      ${horn([[38, 26], [45, 17], [54, 15], [56, 7.5]], 5.4, 1.8, deepen(DARKH, 0.3), DARKL)}
      ${horn([[41, 29], [50, 21], [61, 19], [64, 9]], 6.2, 1.8, DARKH, DARKL, 7, 0.72)}
      ${ear(c, 46, 36, 15, 14, 0.3)}
      ${profile(c, 37, 38, { l: 22, dp: 9, drop: 14, cheek: 13, back: 10, muzzle: dk, nose: BLACK, on: fillp("M35.6 29Q31 30 28.4 36L15.6 52L21 55L33 38Q36 33 35.6 29Z", dk) })}
    </g>`; },

  // ── Hartebeest — a face like a long mask, horns on a tall pedicle kinked out and back, steeply sloping back ─────
  hartebeest: (c) => flip(`
    ${tail(c, 96, 65, 22, BLACK, 3)}
    <g class="breathe">${hoof(c, { nx: 43, ny: 48, nw: 17, wx: 62, wy: 48, rx: 96, ry: 64, cx: 35, cy: 72, by: 82, sag: 1, bd: 0, fl: 46, hl: 88, lw: 6.2,
      on: () => fillp("M83 66Q92 63 96.6 70L95 80Q92 86 88 84Q84 76 83 66Z", tint(c.body, 0.62)) })}</g>
    <g class="head-tilt">
      ${pair(39, () => horn([[42, 34], [44, 26], [55, 23], [56, 15], [51, 8]], 6.6, 2, DARKH, DARKL, 7, 0.75))}
      ${shape("M33 39Q34 28 39 28Q44 28 45 39Z", c.body, c.line, 2.2)}
      ${ear(c, 47, 40, 17, -10, 0.28)}${ear(c, 31, 40, 17, 190, 0.28)}
      ${face(c, 39, 45, { w: 10, l: 37, mw: 6.2, r: 3.6, ex: 6.6, top: 11, on: fillp("M36.4 36Q39 35 41.6 36L43.6 68H34.4Z", c.shade) })}
    </g>`),

  // ── Blackbuck — long corkscrew horns in a V, dark coat over a snow-white belly, white spectacles ───────────
  blackbuck: (c) => `
    ${scut(c, 95, 61, 10)}
    <g class="breathe">${hoof(c, { nx: 42, ny: 52, nw: 13, wx: 57, wy: 61, rx: 96, ry: 60, cx: 37, cy: 75, by: 83, sag: 3, bd: 0, fl: 46, hl: 89, lw: 5.4, under: null, far: WHITE,
      on: () => fillp("M37 75Q52 80 68 77Q84 75 88 84L87.6 92L85.6 93Q83 82 78 80Q62 86 48 86L42 84Q38 82 37 75Z", WHITE) })}</g>
    <g class="head-tilt">
      ${pair(39, () => horn([[41.6, 38], [48, 33], [45, 27], [52, 22], [50, 16], [57, 12], [56, 7]], 5.4, 1.6, DARKH, DARKL, 11, 0.85))}
      ${ear(c, 47, 45, 16, -6, 0.27)}${ear(c, 31, 45, 16, 186, 0.27)}
      ${face(c, 39, 50, { w: 10.8, l: 24, mw: 5.4, r: 3.4, ex: 6.8, muzzle: WHITE, on: `<circle cx="32.8" cy="50.4" r="5" fill="${WHITE}"/><circle cx="45.2" cy="50.4" r="5" fill="${WHITE}"/>` })}
    </g>`,

  // ── Nilgai — the blue bull: horse-heavy front, little cone horns, white throat patch and beard tuft, cheek spots ──
  nilgai: (c) => `
    ${tail(c, 98, 60, 26, BLACK, 3.4)}
    <g class="breathe">${hoof(c, { nx: 44, ny: 42, nw: 17, wx: 64, wy: 47, rx: 98, ry: 59, cx: 35, cy: 72, by: 84, sag: 2, bd: 1, fl: 46, hl: 90, lw: 7, sock: [WHITE, 97],
      on: () => line("M43 92h7M86.4 93h7", WHITE, 2.4) })}
      ${shape("M52 38L56 37L57 42L62 41L61 46L65 47L62 51Q56 50 52 44Z", BLACK, c.line, 1.6)}
      ${fillp("M37.6 47Q44 53 51 50Q49 58 38 57Z", WHITE)}${shape("M35 60Q30 72 34 82Q41 76 42 62Z", BLACK, c.line, 1.8)}</g>
    <g class="head-tilt">
      ${horn([[37, 27], [38, 19], [35, 13]], 5, 1.6, deepen(DARKH, 0.3), DARKL)}${horn([[42, 28], [44, 19], [41, 12]], 5.6, 1.6, DARKH, DARKL)}
      ${ear(c, 47, 34, 15, -4, 0.4)}
      ${profile(c, 37, 37, { l: 20, dp: 9.5, drop: 10, cheek: 14, back: 11, muzzle: WHITE })}
      ${spots([[33, 47], [39, 48]], 1.8)}
    </g>`,

  // ── Chital — resting in the grass: rows of white spots, three-tined lyre antlers, white throat ───────────
  chital: (c) => `
    <g class="tail-wag">${shape("M98 70Q109 69 111 79Q112 87 107 90Q101 86 99 78Z", c.body, c.line, 2)}${line("M105 77q3 3 2.4 9", WHITE, 2)}</g>
    <g class="breathe">${shape("M32 52C32 66 26 74 27 87Q28 98 42 99L96 101Q108 98 106 83Q103 66 86 64Q70 63 59 65C52 63 50 57 50 50Z", c.body, c.line, 2.3)}
      ${fillp("M33 58Q40 64 49 58L48 66Q38 72 31 68Z", WHITE)}${fillp("M29 88Q50 98 72 92L70 99L42 98Q30 96 29 88Z", belly(c))}
      ${spots([[60, 70], [68, 68], [77, 68], [86, 69], [56, 77], [64, 76], [72, 75], [94, 74], [60, 84], [68, 83], [101, 82]], 1.9)}
      ${shape("M99 100L70 99Q64 100 65 104Q66 107 72 106.4L100 106.4Q107 104 105 95", c.body, c.line, 2.2)}${line("M73 98Q69 80 84 77Q95 76 100 84", c.line, 2)}${spots([[82, 84], [90, 84], [79, 91], [88, 92], [96, 90]], 1.8)}
      ${shape("M34 93Q46 88 54 95L61 100Q63 106 56 106.4L38 106.4Q28 105 30 97Z", c.body, c.line, 2.2)}${fillp("M56 100.4L61 101Q62 105 57 105.4ZM66 101h5v4.6h-4Z", "#4a4038")}</g>
    <g class="head-tilt">
      ${antler("M36 40Q24 30 28 18Q30 11 35 8M27 24Q22 20 20 12M31 34Q25 34 21 29")}${antler("M45 40Q57 30 53 18Q51 11 46 8M54 24Q59 20 61 12M50 34Q56 34 60 29")}
      ${ear(c, 49, 47, 17, -4, 0.36)}${ear(c, 32, 47, 17, 184, 0.36)}
      ${face(c, 40.5, 51, { w: 11.2, l: 25, mw: 5.8, r: 3.9, ex: 7.2, muzzle: WHITE, on: fillp("M37 40Q40.5 38 44 40L42.4 53H38.6Z", c.shade) })}
    </g>`,

  // ── Sambar — a big dark stag in profile: coarse mane, heavy forked antlers, bushy tail, head held high ────────
  sambar: (c) => flip(`
    <g class="tail-wag">${shape("M94 60Q106 60 107 74Q107 84 102 89Q97 84 97 74Z", c.shade, c.line, 2)}</g>
    <g class="breathe">${hoof(c, { nx: 44, ny: 44, nw: 20, wx: 63, wy: 52, rx: 98, ry: 57, cx: 34, cy: 72, by: 85, sag: 2, bd: 1, fl: 45, hl: 90, lw: 7, under: c.shade })}
      ${shape("M34 50L31 58L35 60L31 68L36 70L34 78L40 77L42 84L47 78L52 80L53 72L59 70L57 62L62 58L58 48L52 42Z", c.shade, c.line, 2)}${line("M42 58q1 6-1 10M49 56q1 7 0 12M55 54q1 5 0 8", c.line, 1.6, 0.6)}</g>
    <g class="head-tilt">
      ${antler("M39 30Q42 20 52 17Q56 13 55 8M42 23Q35 20 33 13", 3.6, "#b59a70")}
      ${antler("M43 32Q48 24 60 23Q70 19 70 9M47 27Q41 20 42 11M62 22Q60 16 62 11", 4.2)}
      ${ear(c, 47, 41, 16, 16, 0.42)}
      ${profile(c, 36, 42, { l: 19, dp: 9.5, drop: 8, cheek: 15, back: 12, muzzle: tint(c.body, 0.5) })}
    </g>`),

  // ── Muntjac — small and hunched, dark V up the brow, hairy pedicles with short hooks, tiny tusks ─────────
  muntjac: (c) => `
    ${scut(c, 95, 62, 15)}
    <g class="breathe">${hoof(c, { nx: 43, ny: 54, nw: 18, wx: 64, wy: 53, rx: 96, ry: 60, cx: 36, cy: 78, by: 88, sag: -5, bd: 2, fl: 47, hl: 87, lw: 5.8 })}</g>
    <g class="head-tilt">
      ${antler("M30 34L25 19Q24 12 30 11M25.6 22L20 19", 3.2)}${antler("M54 34L59 19Q60 12 54 11M58.4 22L64 19", 3.2)}
      ${tube("M33 41L28.6 27", c.body, c.line, 5.4)}${tube("M51 41L55.4 27", c.body, c.line, 5.4)}
      ${ear(c, 52, 49, 15, 6, 0.42)}${ear(c, 32, 49, 15, 174, 0.42)}
      ${face(c, 42, 55, { w: 13, l: 25, mw: 6.6, r: 4.4, ex: 8.2, top: 12, over: line("M34 44L40 54M50 44L44 54", deepen(c.shade, 0.4), 2.6) })}
      ${shape("M37.4 76.6L36.4 82.4L39.6 77.6ZM46.6 76.6L47.6 82.4L44.4 77.6Z", "#fff", c.line, 0.9)}
    </g>`,

  // ── Roe Deer — no tail to speak of, white rump, short rough three-point antlers, black nose band, white chin ─────
  roedeer: (c) => flip(`
    <g class="breathe">${hoof(c, { nx: 43, ny: 47, nw: 14, wx: 58, wy: 59, rx: 97, ry: 56, cx: 37, cy: 73, by: 82, sag: 3, bd: 0, fl: 46, hl: 90, lw: 5.2,
      on: () => fillp("M91 57.4Q99 59 98.6 67L97 76Q90 76 89 67Q89 61 91 57.4Z", WHITE) + fillp("M37 52Q43 57 50 53L49 60Q42 62 37.6 60Z", tint(c.body, 0.62)) })}</g>
    <g class="head-tilt">
      ${antler("M36 36Q31 26 33 9M32 25L25 18M32.4 18L38 13", 3.6)}${antler("M46 36Q51 26 49 9M50 25L57 18M49.6 18L44 13", 3.6)}
      ${ear(c, 49, 42, 19, -22, 0.36, tint(c.body, 0.65))}${ear(c, 33, 42, 19, 202, 0.36, tint(c.body, 0.65))}
      ${face(c, 41, 47, { w: 11.6, l: 25, mw: 6, r: 4.2, ex: 7.6, muzzle: WHITE, on: fillp("M34.6 58H47.4L47.6 66.4H34.4Z", BLACK), nose: BLACK })}
      ${fillp("M38.4 62.4Q41 61.6 43.6 62.4L43 63.4H39Z", "#7b7470")}
    </g>`),

  // ── Fallow Deer — broad palmate antlers like open hands, spotted coat, a white line along the flank ─────────
  fallowdeer: (c) => `
    ${tail(c, 97, 58, 14, BLACK, 3)}
    <g class="breathe">${hoof(c, { nx: 45, ny: 48, nw: 17, wx: 62, wy: 58, rx: 97, ry: 58, cx: 37, cy: 73, by: 83, sag: 3, bd: 0, fl: 47, hl: 90, lw: 6,
      on: () => spots([[62, 64], [70, 65], [78, 65], [86, 64], [58, 71], [66, 71], [74, 71], [82, 71], [91, 70], [88, 78]], 1.9) + line("M54 77.6Q70 80 84 77", WHITE, 2.4) })}</g>
    <g class="head-tilt">
      ${shape("M41 34Q42 27 48 24Q52 14 58 7L60 13L65 8L66 15L72 12L70 19L75 19Q70 28 58 30Q49 30 46 36Z", "#b59a70", ANTLERL, 2)}
      ${shape("M34 36Q31 28 26 25Q16 24 10 16L16 15L12 9L19 11L19 7L25 11L29 7.5Q36 14 35 22Q38 30 39 35ZM30 29Q22 33 17 31Q19 27 27 26Z", ANTLER, ANTLERL, 2)}
      ${line("M31 24Q28 18 21 14M56 26Q61 21 67 17", ANTLERL, 1.4, 0.6)}
      ${ear(c, 48, 42, 15, 4, 0.36)}
      ${profile(c, 37, 44, { l: 18, dp: 8.5, drop: 8, cheek: 13, back: 12, r: 3.9 })}
    </g>`,

  // ── Sika Deer — upright four-point antlers, spots in rows either side of a dark spine, flared white rump, alert ───
  sikadeer: (c) => `
    <g class="tail-wag">${shape("M95 58Q105 58 107 68Q107 76 103 79Q98 74 96 66Z", WHITE, c.line, 2)}${line("M101 62q3 5 2.4 11", BLACK, 2)}</g>
    <g class="breathe">${hoof(c, { nx: 42, ny: 50, nw: 19, wx: 60, wy: 57, rx: 98, ry: 57, cx: 34, cy: 74, by: 85, sag: 2, bd: 0, fl: 45, hl: 90, lw: 6,
      on: () => line("M60 59.4Q78 61.6 91 59", BLACK, 3, 0.7) + spots([[62, 66], [69, 67], [76, 67], [83, 66], [66, 73], [73, 73.6], [80, 73], [62, 78]], 1.7) + fillp("M91 58Q100 58 100 66L98.6 80Q92 82 91 74Q88 66 91 58Z", WHITE) })}
      ${shape("M34 60L32 68L36 70L35 78L41 77L44 83L48 77L54 78L55 70L59 67L55 56Z", c.shade, c.line, 2)}</g>
    <g class="head-tilt">
      ${antler("M35 38Q26 30 27 8M27 24L18 18M31 33L23 32M27 14L34 9", 3.6)}${antler("M45 38Q54 30 53 8M53 24L62 18M49 33L57 32M53 14L46 9", 3.6)}
      ${ear(c, 48, 46, 16, -6, 0.4)}${ear(c, 32, 46, 16, 186, 0.4)}
      ${face(c, 40, 50, { w: 11.4, l: 25, mw: 6, r: 3.9, ex: 7.4, muzzle: tint(c.body, 0.75), on: line("M31 44Q36 40.6 40 46Q44 40.6 49 44", tint(c.body, 0.6), 2.6) })}
    </g>`,

  // ── Southern Pudu — the smallest deer: a round barrel on short legs, little spikes, round ears, by a fern ────────
  southernpudu: (c) => `
    ${line("M104 108Q106 88 98 70M104 98l9-7M104 98l-8-4M104.6 90l8-8M104 90l-8-3M102 81l7-8M102 81l-8-2M99.4 74l3-8", "#5f9a4c", 2.8)}
    <g class="breathe">${hoof(c, { nx: 44, ny: 56, nw: 22, wx: 62, wy: 57, rx: 92, ry: 63, cx: 36, cy: 82, by: 92, sag: -5, bd: 3, fl: 48, hl: 83, lw: 7, sock: [c.shade, 99] })}</g>
    <g class="head-tilt">
      ${horn([[38.6, 38], [36, 27], [37, 18]], 5, 2, ANTLER, ANTLERL)}${horn([[49.4, 38], [52, 27], [51, 18]], 5, 2, ANTLER, ANTLERL)}
      ${ear(c, 55, 43, 15, -18, 0.52)}${ear(c, 33, 43, 15, 198, 0.52)}
      ${face(c, 44, 51, { w: 15, l: 26, mw: 8, r: 5, ex: 9, top: 15, on: fillp("M39 36Q44 33 49 36L47 48H41Z", c.shade) })}
    </g>`,

  // ── Red Brocket — high round rump, low slim forequarters, single straight spikes, dark head, stepping forward ────
  redbrocket: (c) => `
    ${scut(c, 98, 57, 14)}
    <g class="breathe">${hoof(c, { nx: 43, ny: 52, nw: 13, wx: 59, wy: 64, rx: 98, ry: 56, cx: 38, cy: 77, by: 85, sag: -6, bd: 0, fl: 44, hl: 91, lw: 5.4, sock: [deepen(c.shade, 0.3), 97] })}</g>
    <g class="head-tilt">
      ${horn([[38, 34], [42, 24], [47, 15]], 4.4, 1.6, "#b59a70", ANTLERL)}${horn([[43, 36], [48, 26], [54, 17]], 5, 1.6, ANTLER, ANTLERL)}
      ${ear(c, 46, 43, 18, -8, 0.42)}
      ${profile(c, 35, 47, { l: 19, dp: 8, drop: 8, cheek: 13, back: 12, r: 4.2, on: fillp("M37 38Q31 37 28 42L17 54L20.6 57L31 48Q38 43 37 38Z", c.shade) })}
    </g>`,

  // ── Blue Duiker — tiny, arched and shy: stub horns in a dark crest, scent-gland line under a huge eye, white tail flash
  blueduiker: (c) => flip(`
    <g class="tail-wag">${shape("M93 68Q105 66 107 78Q107 86 102 88Q96 84 95 76Z", BLACK, c.line, 2)}${line("M103 74q2 5 .4 10", WHITE, 2.6)}</g>
    <g class="breathe">${hoof(c, { nx: 45, ny: 60, nw: 17, wx: 63, wy: 60, rx: 95, ry: 66, cx: 39, cy: 82, by: 91, sag: -4, bd: 2, fl: 49, hl: 86, lw: 5, under: WHITE, sock: [c.shade, 98] })}</g>
    <g class="head-tilt">
      ${horn([[41, 33], [46, 26], [53, 23]], 5, 2, deepen(DARKH, 0.3), DARKL)}${horn([[46, 35], [52, 29], [60, 27]], 5.4, 2, DARKH, DARKL, 3)}
      ${ear(c, 52, 47, 13, -6, 0.5)}
      ${profile(c, 38, 50, { l: 20, dp: 9, drop: 9, cheek: 17, back: 15, brow: 13, r: 5.4, muzzle: WHITE, on: fillp("M43 39Q34 37 30 44L19.6 57L23 61L33 48Z", c.shade) + line("M28.4 53.6L25.4 57", BLACK, 2.2) })}
      ${shape("M36 38L34 31L39 33L41 27L45 32L49 30L48 38Q42 42 36 38Z", BLACK, c.line, 1.6)}
    </g>`),

  // ── Klipspringer — balanced on the tips of its hooves on a boulder, thick speckled coat, short upright spikes ─────
  klipspringer: (c) => `
    ${shape("M26 111Q28 98 40 95L56 93L78 92Q94 93 98 101L104 111Z", ROCK, ROCKL, 2.2)}${line("M42 102l8 3M66 98l5 6M84 101l7 3", ROCKL, 1.7)}
    <g class="breathe">${hoof(c, { nx: 45, ny: 48, nw: 18, wx: 62, wy: 51, rx: 91, ry: 56, cx: 38, cy: 68, by: 78, sag: -3, bd: 1, fl: 53, hl: 80, lw: 5, fy: 95, foot: BLACK,
      on: () => spots([[60, 57], [67, 56], [74, 57], [81, 59], [57, 64], [64, 63], [71, 63], [78, 65], [86, 66], [61, 70], [69, 70], [83, 72]], 1.5, c.shade) })}</g>
    ${scut(c, 90, 60, 7, c.shade)}
    <g class="head-tilt">
      ${horn([[38.6, 37], [37, 21], [39, 8]], 4.6, 1.5, DARKH, DARKL, 4, 0.6)}${horn([[48.4, 37], [50, 21], [48, 8]], 4.6, 1.5, DARKH, DARKL, 4, 0.6)}
      ${ear(c, 53, 40, 17, -16, 0.48, WHITE)}${ear(c, 34, 40, 17, 196, 0.48, WHITE)}${line("M57 38.6l8-2.4M57.6 41l7-.8M30 38.6l-8-2.4M29.4 41l-7-.8", BLACK, 1.5)}
      ${face(c, 43.5, 46, { w: 12.4, l: 23, mw: 5.6, r: 4.2, ex: 7.8, on: fillp("M39 35Q43.5 33 48 35L46 46H41Z", c.shade), over: fillp("M37.4 50.4l2.4 4.4-3.2.4ZM49.6 50.4l-2.4 4.4 3.2.4Z", BLACK) })}
    </g>`,

  // ── Steenbok — ears as big as its face with dark veins, straight needle horns, black bridge on the nose ─────────
  steenbok: (c) => `
    ${scut(c, 93, 63, 7)}
    <g class="breathe">${hoof(c, { nx: 45, ny: 56, nw: 13, wx: 60, wy: 63, rx: 94, ry: 62, cx: 40, cy: 78, by: 84, sag: 2, bd: -1, fl: 48, hl: 87, lw: 4.6, under: WHITE })}</g>
    <g class="head-tilt">
      ${horn([[39.6, 40], [37, 24], [38, 10]], 4.2, 1.4, DARKH, DARKL)}${horn([[48.4, 40], [51, 24], [50, 10]], 4.2, 1.4, DARKH, DARKL)}
      ${ear(c, 53, 44, 28, -30, 0.42, WHITE)}${ear(c, 35, 44, 28, 210, 0.42, WHITE)}
      ${line("M60 40L73 33M60 38L70 29M61 42L72 37M28 40L15 33M28 38L18 29M27 42L16 37", c.shade, 1.7)}
      ${face(c, 44, 51, { w: 13, l: 25, mw: 5.8, r: 4.8, ex: 8.2, top: 12, muzzle: WHITE, on: fillp("M42 58Q44 55.6 46 58L47 66H41Z", BLACK) + line("M32 45Q35.6 42.4 39 44M56 45Q52.4 42.4 49 44", WHITE, 2.4) })}
    </g>`,

  // ── Gerenuk — up on its hind legs to browse a thorn bush: endless neck, small wedge head, lyre horns ─────────
  gerenuk: (c) => `<g transform="translate(4 0)">
    ${line("M15 110Q18 84 14 62Q12 48 16 36M15 74Q24 66 27 58M14 60Q9 52 10 46", "#7d5d38", 4)}
    ${pom(14, 34, 8, "#7fae52", "#4b7130", 7, 1.9)}${pom(28, 57, 7, "#6d9c45", "#4b7130", 7, 1.9)}${pom(11, 49, 5.6, "#6d9c45", "#4b7130", 6, 1.8)}
    ${tail(c, 90, 76, 15, BLACK, 2.6)}
    <g class="breathe">${shape("M77 84Q84 92 83 98L82 104L80.6 108H87.4L88 103L90 94Q92 88 90 80Z", deepen(c.body, 0.2), c.line, 2)}
      ${tube("M56 54Q46 60 41 58L36 50", deepen(c.body, 0.2), c.line, 4.4)}${tube("M56 60Q46 68 40 67L33 60", c.body, c.line, 4.8)}${line("M36.6 51L36 50M33.8 60.8L33 60", "#4a4038", 4.4)}
      ${shape("M43 24C45 38 47 45 47 54Q48 62 54 67Q63 73 67 82Q70 90 69 95L69 104L67.4 108.6H74.6L75.4 103L78 94Q92 90 93 78Q92 67 82 60Q70 53 63 46C57 39 54 32 53 22Z", c.body, c.line, 2.3)}
      ${fillp("M48.4 50Q50 60 56 66Q65 72 69 83Q74 80 70 72Q60 62 52 50Z", WHITE)}${line("M60 50Q78 58 86 76", c.shade, 3)}
      ${fillp("M68.6 103.8h6.2l-.8 3.8h-6.2ZM81.8 103.8h5.6l-.6 3.4h-5.4Z", "#4a4038")}
      <path d="M43 24C45 38 47 45 47 52" fill="none" stroke="${c.line}" stroke-width="2.3"/></g>
    <g class="head-tilt">
      ${horn([[47, 18], [54, 15], [58, 10], [55, 7]], 4, 1.5, deepen(DARKH, 0.3), DARKL)}${horn([[49, 20], [58, 19], [65, 14], [64, 8]], 4.6, 1.5, DARKH, DARKL, 5, 0.7)}
      ${ear(c, 52, 26, 14, 14, 0.36)}
      ${profile(c, 43, 27, { l: 17, dp: 7, drop: 5, cheek: 10, back: 10, brow: 8, r: 3.7, muzzle: WHITE, on: `<ellipse cx="42.6" cy="27" rx="6.2" ry="6.4" fill="${WHITE}"/>` })}
      ${shape("M27 34q-6-3-9 1q5 4 9-1Z", "#7fae52", "#4b7130", 1.6)}
    </g></g>`,
};

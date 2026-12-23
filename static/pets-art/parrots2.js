// parrots2.js — hand-drawn SVG art for PARROTS & PARAKEETS (NADO Pets), batch PARROTS2.
// Distinct from birds.js (parrot/macaw/cockatoo/toucan) and exoticbirds.js (budgie/lovebird/cockatiel…).
// Every bird has its own silhouette, pose and markings: one cracks a nut, one climbs a trunk, one builds its nest.
// The outline is drawn last (skin()), over the markings. The coat c (body / shade / line) carries the plumage;
// bills, bare skin, feet and the patches that make a species (rosella cheek, amazon crown) are fixed.
import { INK, ceye, floorShadow, belly, tint, deepen, mirror } from "../pets-draw.js";

const WHT = "#fbf6ee";    // bare eye-rings, cheeks, white bellies
const RED = "#e2493d";    // red bills and flashes
const ORG = "#f2953a";    // orange bills and flashes
const YEL = "#f7cf4a";    // yellow crowns, macaw face skin
const DARK = "#434a54";   // dark horn bills
const BONE = "#e6d3b0";   // pale horn bills
const LEG = "#a5979a";    // scaly grey-pink feet
const WOOD = "#8d7a66", WOODL = "#4a3d31";   // the perch
const LEAF = "#5f9e52", LEAFL = "#2f5a2c";

const shp = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const flat = (d, fill, o) => `<path d="${d}" fill="${fill}"${o ? ` opacity="${o}"` : ""}/>`;
const mark = (d, col, w = 1.6, o) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o ? ` opacity="${o}"` : ""}/>`;
// one silhouette: fill, then the markings, then the outline over both
const skin = (d, fill, inner, line, w = 2.6) => flat(d, fill) + inner + shp(d, "none", line, w);
// an eye in its ring of bare skin
const ring = (x, y, r, col = WHT, line = INK) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="${line}" stroke-width="1.2"/>${ceye(x, y, +(r * 0.62).toFixed(1))}`;
// parrot bill in profile, (x,y) = where it meets the forehead; dir -1 faces left; low = lower mandible colour
const bill = (x, y, s, col, low = DARK, dir = 1) => { const p = (a, b) => `${(x + a * s * dir).toFixed(1)} ${(y + b * s).toFixed(1)}`;
  const d = `M${p(-1, 0)} C${p(8, -3)} ${p(16, 4)} ${p(14, 14)} C${p(13.4, 19)} ${p(12, 22)} ${p(9, 25)} C${p(9.4, 19)} ${p(7, 15)} ${p(0, 14)}`;
  return shp(`M${p(-2, 12)} C${p(5, 12)} ${p(9, 16)} ${p(7, 21)} C${p(3, 23)} ${p(-1, 20)} ${p(-3, 16)} Z`, low, INK, 1.8) + flat(d + "Z", col) + flat(`M${p(0, 1)} C${p(7, 0)} ${p(11, 4)} ${p(11, 9)} C${p(8, 4)} ${p(4, 3)} ${p(0, 4)} Z`, "#fff", .4) + mark(d, INK, 1.9); };
// parrot bill from the front
const billF = (x, y, s, col, low = DARK) => { const p = (a, b) => `${(x + a * s).toFixed(1)} ${(y + b * s).toFixed(1)}`;
  return shp(`M${p(-4, 9)} Q${p(0, 18)} ${p(4, 9)} Z`, low, INK, 1.6) + shp(`M${p(-6.4, 1)} Q${p(0, -6)} ${p(6.4, 1)} Q${p(7, 8)} ${p(0, 15)} Q${p(-7, 8)} ${p(-6.4, 1)} Z`, col, INK, 1.8) + mark(`M${p(-2.4, 0.6)} v.2 M${p(2.4, 0.6)} v.2`, INK, 1.5, .7); };
// toes closed over a perch at y, two per foot
const grip = (xs, y, line, col = LEG) => { const d = xs.map((x) => `M${x - 2.4} ${y - 3} V${y + 4} M${x + 2.4} ${y - 3} V${y + 4}`).join(" "); return mark(d, line, 5.8) + mark(d, col, 3.2); };
// flat parrot feet on the ground
const stand = (xs, y0, y, line, col = LEG) => { const d = xs.map((x) => `M${x} ${y0} V${y - 2} M${x - 6} ${y} L${x} ${y - 3} L${x + 6} ${y}`).join(" "); return mark(d, line, 6.2) + mark(d, col, 3.4); };

export const ART_PARROTS2 = {
  // Rainbow Lorikeet — reaching for a blossom: streaky violet-blue head, scarlet bill, flame breast with dark bars
  rainbowlorikeet: (c) => `
    ${floorShadow(52, 110, 26)}
    <g class="tail-wag">${shp("M38 70 L9 104 L18 105 L20 110 L54 86 Z", c.shade, c.line)}${mark("M44 82 L20 104", c.line, 1.6, .6)}</g>
    ${shp("M26 89 C50 92 82 93 108 86 L109 92 C84 100 50 99 26 95 Z", WOOD, WOODL, 2.2)}
    <g class="breathe">
      ${skin("M72 12 C60 11 52 19 52 30 C52 39 44 44 38 54 C32 66 36 82 48 89 C62 94 76 86 82 72 C86 60 84 50 86 40 C91 26 84 13 72 12 Z", c.body,
        flat("M53 40 C62 48 74 50 86 42 C84 50 86 60 82 72 C76 80 68 82 60 80 C64 66 62 52 53 40 Z", "#f0843a") + mark("M64 55 q9 5 20 1 M65 63 q8 5 19 1 M64 71 q8 5 17 1", "#8e3a1e", 2.2) + flat("M52 34 C62 44 76 46 87 38 L86 44 C74 51 62 48 51 38 Z", "#b9d64a") + flat("M72 12 C60 11 52 19 52 30 L52 36 C62 45 76 46 87 38 C91 25 84 13 72 12 Z", "#4256b8") + mark("M60 20 l-2 7 M67 17 l-1 6 M61 32 l0 6 M68 35 l1 5 M76 37 l0 4", "#7f97ea", 2), c.line)}
      ${shp("M48 48 C36 54 26 70 24 92 C42 88 58 78 60 64 C60 54 56 47 48 48 Z", c.shade, c.line)}${mark("M32 74 Q44 76 56 68 M28 83 Q38 85 48 79", c.line, 1.7, .7)}
      ${ceye(76, 26, 4.2)}${bill(86, 22, 0.75, RED, "#b8332a")}
    </g>
    ${grip([54, 68], 91, c.line)}
    ${shp("M104 86 C98 78 96 68 100 62 C103 66 104 62 106 60 C108 63 110 66 112 63 C114 72 111 80 106 86 Z", "#f07fa6", "#8c2f52", 2)}${mark("M102 70 L104 80 M108 69 L107 79", "#ffd3e2", 1.6)}`,

  // Sun Conure — a little sunrise: both wings flung up, flame-orange face and belly, white eye-rings, black bill
  sunconure: (c) => { const wing = "M68 58 C64 40 50 20 24 8 C20 16 20 24 23 31 L15 31 C16 40 21 47 28 51 L22 54 C29 64 42 72 57 73 C66 71 70 65 68 58 Z"; return `
    ${floorShadow(64, 110, 26)}
    <g class="tail-wag">${shp("M44 66 L8 92 L16 95 L15 101 L25 101 L56 86 Z", c.shade, c.line)}${mark("M46 76 L22 94 M40 73 L18 90", c.line, 1.6, .6)}</g>
    ${shp("M26 93 C52 97 82 96 111 87 L112 94 C84 104 52 104 26 100 Z", WOOD, WOODL, 2.2)}
    <g class="breathe">
      ${skin("M87 15 C74 13 65 21 64 33 C63 43 51 48 43 57 C33 70 40 87 57 91 C75 94 90 83 95 68 C98 59 99 52 102 44 C107 30 100 17 87 15 Z", c.body,
        flat("M66 42 C76 50 90 52 100 48 C98 58 96 66 92 74 C84 88 70 93 57 91 C72 80 74 58 66 42 Z", "#ffd75a") + flat("M88 62 C84 78 74 88 60 91 C75 94 88 86 94 71 Z", ORG) + flat("M76 32 C82 22 94 22 103 28 C104 36 102 42 100 48 C88 52 74 46 76 32 Z", ORG) + mark("M72 22 l4 3 M79 18 l3 4 M69 30 l4 1", ORG, 2.2) + mark("M78 62 q3 3 6 0 M74 70 q3 3 6 0 M83 70 q3 3 6 0 M71 78 q3 3 6 0 M79 78 q3 3 6 0", "#e0902a", 1.8), c.line)}
      ${ring(89, 33, 6)}${bill(101, 28, 0.75, DARK, "#2b3038")}
    </g>
    <g class="tail-wag">${skin(wing, c.body, flat("M24 8 C20 16 20 24 23 31 L15 31 C16 40 21 47 28 51 L22 54 C28 62 36 68 46 71 C48 52 40 28 24 8 Z", deepen(c.shade, .3)) + mark("M30 14 C46 26 58 40 64 56", "#f7b53f", 3.4) + mark("M23 31 L38 42 M28 51 L44 57 M42 66 L52 65", c.line, 1.7), c.line)}</g>
    ${grip([62, 76], 94, c.line)}`; },

  // Green-cheeked Conure — small and slim, ducking down along the branch: ash cap, scalloped collar, maroon arrow tail
  greencheekedconure: (c) => `
    ${floorShadow(60, 110, 24)}
    <g class="tail-wag">${shp("M34 54 L6 32 L8 42 L15 50 L20 58 L38 70 Z", "#a03a48", c.line)}${mark("M14 40 L34 58", c.line, 1.6, .6)}</g>
    <g transform="translate(0 -8)">${shp("M12 92 C40 96 78 94 110 84 L111 91 C80 103 40 104 12 99 Z", WOOD, WOODL, 2.2)}${shp("M22 92 C18 84 10 82 6 84 C8 92 14 96 22 94 Z", LEAF, LEAFL, 2)}</g>
    <g class="breathe">
      ${skin("M82 36 C70 34 62 40 60 48 C48 46 34 50 28 58 C26 72 38 84 54 86 C70 88 84 82 92 72 C102 68 106 58 102 48 C98 40 91 37 82 36 Z", c.body,
        flat("M62 60 C60 72 56 80 50 86 C66 89 82 84 92 72 C80 74 70 70 62 60 Z", belly(c)) + mark("M66 66 q3 4 7 2 M74 70 q4 3 7 0 M62 74 q4 4 7 1 M70 77 q4 3 7 0 M79 76 q3 2 5 0", c.shade, 2) + flat("M82 36 C70 34 62 40 60 48 C70 52 82 50 103 50 C99 40 91 37 82 36 Z", "#7d7f8b"), c.line)}
      ${shp("M56 50 C42 46 30 52 14 56 C24 72 42 80 58 76 C66 68 66 54 56 50 Z", c.shade, c.line)}${mark("M24 60 C34 70 46 74 56 71", "#4f74c9", 4)}${mark("M36 58 Q48 62 60 58", c.line, 1.6, .6)}
      ${flat("M78 56 C82 53 90 54 93 60 C91 67 82 69 78 63 Z", "#6aa64e")}${ring(88, 50, 5.4)}${bill(101, 50, 0.7, "#6d5a55", "#4a3d3b")}
    </g>
    ${grip([48, 65], 88, c.line)}`,

  // Amazon Parrot — stout, cracking a nut held up in one foot: yellow crown, red wing flash, short square tail
  amazonparrot: (c) => `
    ${floorShadow(56, 109, 30)}
    <g class="tail-wag">${shp("M34 74 L18 98 L26 105 L36 106 L54 90 Z", c.shade, c.line)}${flat("M18 98 L26 105 L36 106 L39 102 C32 101 26 98 22 92 Z", RED)}</g>
    ${stand([48], 88, 107, c.line)}
    <g class="breathe">
      ${skin("M66 9 C50 8 41 19 42 32 C42 42 33 48 29 60 C25 78 36 94 54 95 C74 95 86 84 88 66 C89 56 85 48 85 40 C88 24 82 10 66 9 Z", c.body,
        flat("M85 44 C86 50 89 58 88 66 C86 84 74 95 56 95 C70 84 76 64 68 46 C74 48 80 47 85 44 Z", tint(c.body, 0.45)) + flat("M50 13 C60 6 80 9 84 24 L72 26 C64 26 54 22 50 13 Z", "#fff0a0") + mark("M50 44 q3 4 7 1 M58 48 q3 4 7 1 M47 52 q3 4 7 1 M60 57 q3 3 6 1", c.shade, 2) + flat("M86 30 C82 38 74 42 68 40 C66 33 70 28 76 28 Z", "#74b8dc", .8), c.line)}
      ${shp("M46 54 C32 56 22 72 24 94 C42 94 58 84 62 70 C62 60 56 52 46 54 Z", c.shade, c.line)}${shp("M40 74 C46 70 54 69 60 71 C58 78 52 84 45 87 C41 84 39 79 40 74 Z", RED, c.line, 1.8)}${mark("M29 78 Q32 86 30 91", c.line, 1.7, .6)}
      ${ring(71, 25, 6, WHT)}${bill(83, 23, 0.95, BONE, "#8d8272")}
    </g>
    ${mark("M66 88 C76 88 82 82 86 72", c.line, 7)}${mark("M66 88 C76 88 82 82 86 72", LEG, 4.2)}<ellipse cx="91" cy="65" rx="7.4" ry="9" fill="#b9763a" stroke="#5f3714" stroke-width="2.2"/>${mark("M87 62 Q89 57 93 58", "#e2a868", 2)}${mark("M83 69 h9 M83 74 h8", c.line, 5.6)}${mark("M83 69 h9 M83 74 h8", LEG, 3)}`,

  // Eclectus — sleek and glossy as silk: plain plumage with a red flank, candy-corn bill, yellow-tipped square tail
  eclectus: (c) => `
    ${floorShadow(56, 110, 26)}
    <g class="tail-wag">${shp("M38 78 L28 106 Q38 112 48 108 L60 86 Z", c.shade, c.line)}${flat("M30 101 L28 106 Q38 112 48 108 L50 104 Q40 106 30 101 Z", YEL)}</g>
    ${shp("M16 90 C44 95 80 94 106 88 L107 95 C80 102 44 102 16 97 Z", WOOD, WOODL, 2.2)}
    <g class="breathe">
      ${skin("M62 10 C48 10 40 20 41 32 C42 46 32 56 32 70 C33 84 44 93 58 92 C74 91 84 80 84 64 C84 54 80 46 82 36 C84 20 76 10 62 10 Z", c.body,
        flat("M82 36 C80 46 84 54 84 64 C84 80 74 91 58 92 C70 80 74 62 70 44 C76 44 80 41 82 36 Z", tint(c.body, 0.3)) + mark("M52 16 C46 24 47 34 50 42", tint(c.body, 0.5), 3.4), c.line)}
      ${flat("M62 56 C72 62 74 76 66 89 C58 84 54 70 62 56 Z", RED)}
      ${shp("M46 48 C32 56 26 74 30 102 C46 94 60 78 62 62 C60 50 54 44 46 48 Z", c.body, c.line)}${flat("M29 84 C29 92 29 98 30 102 C44 94 56 82 60 70 C50 78 38 84 29 84 Z", c.shade)}${mark("M35 95 C44 90 52 82 57 74", "#3a6fd0", 3.4)}${mark("M40 58 C36 64 34 70 34 76", tint(c.body, 0.5), 2.6)}
      ${ceye(68, 26, 4.8)}${bill(81, 21, 1.05, ORG, "#3d3f46")}${flat("M91 24 C94 27 95.6 31 95 35 C94.4 39 93 42 90.6 45 C91 40 88 36 83 35.4 C88 33 91 29 91 24 Z", "#ffd84f")}
    </g>
    ${grip([52, 66], 92, c.line)}`,

  // Kakapo — the owl-parrot: a big mossy ball on the forest floor, whiskered face discs, stub bill, mottled all over
  kakapo: (c) => { const w = shp("M31 54 C18 62 14 82 26 98 C38 92 44 76 42 62 Z", c.shade, c.line) + mark("M24 72 q4 4 8 0 M23 80 q4 4 9 0 M25 88 q4 3 7 0 M32 65 q3 3 6 0", tint(c.body, 0.45), 2.2); return `
    ${floorShadow(60, 109, 38)}
    <g class="tail-wag">${shp("M78 84 L104 96 L98 106 L74 102 Z", c.shade, c.line)}${mark("M86 94 l10 4", c.line, 1.8, .6)}</g>
    ${stand([48, 72], 98, 107, c.line, "#9aa0a6")}
    <g class="breathe">
      ${skin("M60 12 C42 11 32 23 32 38 C32 46 26 52 24 64 C20 86 36 104 60 104 C84 104 100 86 96 64 C94 52 88 46 88 38 C88 23 78 11 60 12 Z", c.body,
        flat("M34 62 C44 70 76 70 86 62 C92 84 80 102 60 103 C40 102 28 84 34 62 Z", tint(c.body, 0.4)) + mark("M44 74 q4 4 8 0 M56 77 q4 4 8 0 M68 74 q4 4 8 0 M49 84 q4 4 8 0 M62 85 q4 4 8 0 M54 94 q5 4 10 0", c.shade, 2.4) + mark("M46 18 v3 M54 15 v4 M60 20 v3 M66 15 v4 M74 18 v3 M50 24 v2 M70 24 v2", deepen(c.shade, 0.3), 2.6), c.line)}
      ${w}${mirror(w)}
      <g class="head-tilt">${flat("M60 32 C54 25 37 27 36 41 C36 55 48 62 60 59 C72 62 84 55 84 41 C83 27 66 25 60 32 Z", tint(c.body, 0.62))}${mark("M41 34 l5 2 M38 42 l5 0 M41 50 l5 -2 M48 56 l2 -4 M79 34 l-5 2 M82 42 l-5 0 M79 50 l-5 -2 M72 56 l-2 -4", c.shade, 1.8)}
      ${ceye(49, 41, 4.8)}${ceye(71, 41, 4.8)}${billF(60, 42, 0.95, "#c9cdc4", "#8f9690")}${mark("M52 54 L42 63 M56 57 L49 67 M68 54 L78 63 M64 57 L71 67", c.line, 1.5)}</g>
    </g>`; },

  // Kea — mountain clown: striding on a snowy rock, one wing lifted to flash orange, long slender hooked bill
  kea: (c) => `
    ${floorShadow(56, 110, 34)}
    ${shp("M18 109 C20 99 34 94 52 95 C72 92 88 97 94 109 Q56 113 18 109 Z", "#8b8f96", "#4a4f57", 2.2)}${flat("M24 102 C30 96 42 95 52 95.6 C70 93 84 96 90 102 C82 100 78 104 70 101 C62 99 56 104 48 101 C40 99 32 104 24 102 Z", "#f2f6fa")}
    <g class="tail-wag">${shp("M32 70 L8 84 L12 94 L20 98 L46 86 Z", c.shade, c.line)}${mark("M14 88 L24 94", deepen(c.shade, 0.4), 3.4)}</g>
    ${stand([48, 64], 84, 99, c.line, "#8c8078")}
    ${shp("M56 56 C48 42 32 26 12 14 C8 24 10 32 14 38 L10 42 C13 50 18 55 23 58 L21 63 C32 72 46 76 56 72 Z", "#ff9a3c", c.line)}${flat("M12 14 C8 24 10 32 14 38 L10 42 C13 50 18 55 23 58 L21 63 C26 67 31 70 36 71.6 C26 56 18 36 12 14 Z", deepen(c.shade, 0.35))}${mark("M26 32 C36 42 46 52 52 62 M24 44 C32 54 40 60 46 68", "#c24a1c", 2.2)}
    <g class="breathe">
      ${skin("M76 20 C64 19 57 27 58 37 C58 44 46 46 38 52 C28 60 28 76 40 84 C56 92 74 86 82 74 C88 64 88 56 90 48 C96 34 88 21 76 20 Z", c.body,
        mark("M62 46 q4 4 8 0 M74 48 q4 3 7 0 M55 54 q4 4 8 0 M67 56 q4 4 8 0 M50 63 q4 4 8 0 M62 65 q4 4 8 0 M74 64 q4 3 7 0 M46 72 q4 4 8 0 M58 74 q4 4 8 0 M70 73 q4 3 7 0", c.shade, 2.2) + mark("M66 27 l-2 5 M73 24 l-1 4 M64 37 l1 4", c.shade, 2), c.line)}
      ${ring(79, 32, 5, YEL)}${shp("M88 42 C95 43 99 46 99 50 C94 52 88 50 86 47 Z", "#5b524c", INK, 1.8)}${flat("M88 29 C102 27 112 36 110 57 C106 47 100 42 88 41 Z", "#4d5058")}${mark("M88 29 C102 27 112 36 110 57 C106 47 100 42 88 41", INK, 2)}${mark("M92 33 C99 33 104 37 106 43", "#98a0aa", 2)}
    </g>`,

  // Rosella — seen from behind, glancing back: scalloped mantle, clean white cheek, blue wing edges, long stepped tail
  rosella: (c) => mirror(`
    ${floorShadow(54, 111, 24)}
    <g class="tail-wag">${shp("M36 72 L10 107 L19 106 L21 112 L29 106 L56 88 Z", c.shade, c.line)}${mark("M42 82 L20 107 M36 80 L16 104", "#7fa6f5", 2.2)}</g>
    ${shp("M24 91 C50 94 82 94 109 86 L110 93 C84 102 50 102 24 98 Z", WOOD, WOODL, 2.2)}
    <g class="breathe">
      ${skin("M72 10 C58 9 49 18 50 30 C50 40 41 46 35 55 C27 68 32 84 47 90 C63 95 79 86 85 72 C89 62 87 52 89 42 C94 26 86 11 72 10 Z", c.body,
        flat("M50 36 C60 48 78 50 89 42 C87 54 88 62 85 72 C79 86 63 95 47 90 C66 82 66 56 50 36 Z", tint(c.body, 0.5)) + mark("M66 56 q4 4 8 0 q4 3 8 0 M69 65 q4 4 8 0 q3 2 6 0 M66 74 q4 4 8 0 q3 2 6 0 M60 83 q4 3 8 0 q3 2 5 -1", c.shade, 2.2), c.line)}
      <g class="head-tilt">${flat("M66 35 C66 27 78 27 87 33 C86 43 77 47 70 43 C67 41 66 38 66 35 Z", WHT)}${mark("M66 37 C67 43 73 46 80 45", "#5f8df0", 2.6)}${mark("M58 21 l3 3 M65 16 l2 4 M56 30 l4 1", c.shade, 2)}${ceye(76, 24, 4.6)}${bill(86, 20, 0.85, BONE, "#8d8272")}</g>
      ${skin("M50 48 C36 50 26 66 22 90 C40 90 58 80 64 66 C64 54 58 47 50 48 Z", c.shade, mark("M40 57 q4 5 8 0 q4 5 8 0 M34 66 q4 5 8 0 q4 5 8 0 q4 4 8 0 M31 75 q4 5 8 0 q4 5 8 0", deepen(c.shade, 0.45), 3.4) + mark("M27 88 C40 86 54 78 61 66", "#5f8df0", 4), c.line, 2.4)}
    </g>
    ${grip([58, 73], 92, c.line)}`),

  // Caique — the bouncer: mid-hop with wings out, black cap, apricot cheeks, snow-white belly, fluffy trousers
  caique: (c) => `
    ${floorShadow(60, 111, 26)}
    <g class="tail-wag">${shp("M36 74 L14 92 L20 95 L20 101 L30 100 L50 88 Z", c.shade, c.line)}${mark("M40 82 L24 96", c.line, 1.6, .6)}</g>
    ${mark("M52 90 L46 102 M46 102 l-7 3 M46 102 l7 4 M74 88 L82 99 M82 99 l8 -1 M82 99 l5 6", c.line, 6.4)}${mark("M52 90 L46 102 M46 102 l-7 3 M46 102 l7 4 M74 88 L82 99 M82 99 l8 -1 M82 99 l5 6", LEG, 3.4)}
    <g class="breathe">
      ${skin("M74 9 C60 8 51 17 51 29 C51 39 42 44 36 53 C28 67 34 85 50 91 C67 96 83 87 88 72 C92 61 89 52 91 41 C96 25 88 10 74 9 Z", c.body,
        flat("M56 44 C66 52 80 52 90 46 C90 56 91 64 88 72 C83 87 67 96 50 91 C62 80 64 60 56 44 Z", WHT) + flat("M51 29 C60 34 80 30 92 34 C92 40 90 44 90 48 C78 54 62 52 50 40 Z", "#f7b055") + flat("M74 9 C60 8 51 17 51 31 C60 37 68 31 76 32 C84 33 90 34 93 34 C94 20 86 10 74 9 Z", "#2c2a2e") + mark("M60 18 C63 14 68 13 72 13", "#6a6670", 2.6) + mark("M72 62 q3 3 6 0 M80 68 q3 3 5 0 M73 72 q3 3 6 0", "#d8cfc0", 1.9), c.line)}
      ${shp("M44 80 C46 72 58 72 62 80 C64 88 58 95 51 96 C45 94 42 88 44 80 Z M68 78 C74 73 83 75 84 82 C84 89 78 93 73 92 C68 89 66 83 68 78 Z", c.body, c.line, 2.2)}
      ${ring(79, 31, 5.8)}${bill(90, 26, 0.8, "#5a5450", "#3b3734")}
    </g>
    <g class="tail-wag">${skin("M58 54 C54 42 40 30 14 28 C13 36 16 42 20 46 L13 49 C17 57 24 61 31 63 L28 68 C36 73 48 72 55 67 C60 63 60 58 58 54 Z", c.body, flat("M14 28 C13 36 16 42 20 46 L13 49 C17 57 24 61 31 63 L28 68 C33 71 38 72 43 71 C44 54 34 38 14 28 Z", c.shade) + mark("M20 46 L34 51 M31 63 L42 61", c.line, 1.7), c.line, 2.4)}</g>`,

  // Quaker Parrot — the nest builder: grey face and scaled grey bib, a twig in its bill, standing in a half-built nest
  quakerparrot: (c) => { const w = shp("M39 48 C28 56 26 76 38 92 C45 84 48 68 46 56 Z", c.shade, c.line) + mark("M32 70 C33 78 36 84 39 87", "#4f74c9", 3); return `
    ${floorShadow(60, 110, 36)}
    <g class="tail-wag">${shp("M72 74 L104 56 L108 63 L106 70 L78 90 Z", c.shade, c.line)}${mark("M82 78 L104 63", c.line, 1.6, .6)}</g>
    <g class="breathe">
      ${skin("M60 15 C46 14 38 23 38 35 C38 44 40 46 39 54 C36 74 42 92 60 94 C78 92 84 74 81 54 C80 46 82 44 82 35 C82 23 74 14 60 15 Z", c.body,
        flat("M39 30 C46 24 52 28 60 28 C68 28 74 24 81 30 C82 42 80 46 81 54 C82 62 74 70 60 70 C46 70 38 62 39 54 C40 46 38 42 39 30 Z", "#c5c9cf") + mark("M45 51 q3.7 4 7.5 0 q3.7 4 7.5 0 q3.7 4 7.5 0 q3.7 4 7.5 0 M44 58 q4 4 8 0 q4 4 8 0 q4 4 8 0 q4 4 8 0 M49 65 q3.7 4 7.5 0 q3.7 4 7.5 0 q3.7 4 7.5 0", "#8b929c", 2) + flat("M46 74 C54 70 66 70 74 74 C72 86 68 92 60 94 C52 92 48 86 46 74 Z", tint(c.body, 0.6)), c.line)}
      ${w}${mirror(w)}
      ${ceye(49, 32, 4.4)}${ceye(71, 32, 4.4)}
      ${mark("M34 47 L88 41 M80 42 L88 35", WOODL, 5)}${mark("M34 47 L88 41 M80 42 L88 35", "#a98a66", 2.4)}${billF(60, 33, 0.95, "#e6a06a", "#b56f42")}
    </g>
    ${shp("M20 88 C34 94 86 94 100 88 C100 100 88 109 60 109 C32 109 20 100 20 88 Z", "#a98a66", WOODL, 2.4)}${mark("M16 92 L40 97 M28 101 L58 94 M44 105 L72 98 M62 95 L94 101 M76 105 L104 91 M30 90 L24 84 M92 90 L98 83", WOODL, 2)}${mark("M34 93 L56 101 M66 104 L88 94", "#d2b48c", 2)}`; },

  // Indian Ringneck — slender and elegant: black-and-rose collar, cherry bill, one very long needle tail
  indianringneck: (c) => `
    ${floorShadow(60, 111, 18)}
    <g class="tail-wag">${shp("M46 64 C36 78 24 94 9 109 C26 104 44 92 58 78 Z", c.shade, c.line)}${mark("M50 74 C40 86 28 98 15 106", "#5fa8d8", 2.4)}</g>
    ${shp("M34 80 C58 85 88 82 110 74 L112 80 C88 91 58 92 34 87 Z", WOOD, WOODL, 2.2)}${shp("M96 78 C98 68 106 64 112 66 C112 74 106 80 97 81 Z", LEAF, LEAFL, 2)}
    <g class="breathe">
      ${skin("M76 10 C64 9 57 17 58 28 C59 38 48 44 44 56 C40 70 48 82 60 83 C74 83 82 72 82 60 C82 50 84 44 88 36 C93 22 88 11 76 10 Z", c.body,
        flat("M86 40 C82 48 82 54 82 60 C82 72 74 83 60 83 C70 74 74 58 72 44 C78 44 83 43 86 40 Z", tint(c.body, 0.4)) + flat("M74 11 C64 10 58 17 58 26 C64 24 70 18 74 11 Z", tint(c.body, 0.5), .8), c.line)}
      ${mark("M58 33 C66 42 78 42 87 33", "#f087a0", 3.4)}${mark("M59 30 C67 38 80 38 90 26", INK, 3)}
      ${shp("M54 46 C42 54 30 74 24 92 C42 88 60 76 66 62 C66 50 60 44 54 46 Z", c.shade, c.line)}${mark("M40 70 Q50 72 61 65 M33 80 Q42 81 51 75", c.line, 1.7, .6)}
      ${ring(77, 22, 4.8, "#ffb48a")}${bill(88, 18, 0.8, "#e8404a", "#5a3036")}
    </g>
    ${grip([58, 71], 83, c.line)}`,

  // Galah — head cocked, cap-like pale crest half raised: soft coloured breast and face, silver-grey wings, bone bill
  galah: (c) => `
    ${floorShadow(56, 109, 30)}
    <g class="tail-wag">${shp("M36 78 L18 100 L26 107 L36 108 L54 92 Z", "#8f98a4", "#535b66")}</g>
    ${stand([50, 66], 90, 107, c.line, "#8b8289")}
    <g class="breathe">
      ${skin("M70 24 C56 24 48 32 48 42 C48 50 38 54 33 64 C28 80 40 95 58 95 C76 94 86 82 87 68 C88 58 86 54 88 48 C91 34 84 25 70 24 Z", c.body,
        flat("M87 52 C86 58 88 62 87 70 C85 82 76 94 58 95 C70 86 76 70 72 54 C78 56 84 55 87 52 Z", tint(c.body, 0.35)) + mark("M66 62 q3 4 7 1 M75 62 q3 3 6 0 M68 71 q3 4 7 1 M66 80 q3 4 7 1 M76 78 q3 2 5 0", c.shade, 2), c.line)}
      ${shp("M50 52 C36 54 24 70 20 96 C40 97 60 86 65 70 C65 58 58 50 50 52 Z", "#a9b1bc", "#535b66", 2.4)}${mark("M34 68 q4 4 8 1 q4 4 8 1 q4 4 8 0 M30 78 q4 4 8 1 q4 4 8 1 q4 3 7 0 M27 88 q4 3 7 0 q4 3 7 0", "#737c88", 2)}
      <g class="head-tilt">${shp("M88 38 C86 26 78 18 66 18 C62 12 54 9 46 10 C48 14 49 16 52 18 C46 17 42 18 38 21 C46 22 48 26 50 30 C46 30 44 32 42 36 C50 36 54 38 60 40 C70 34 80 34 88 38 Z", tint(c.body, 0.72), c.line)}${mark("M52 18 L64 28 M50 30 L62 34 M68 19 C72 22 75 26 76 31", c.shade, 1.8)}
      ${ring(76, 42, 5.8, "#d8a0a8", "#8a5b66")}${bill(87, 38, 0.8, BONE, "#a8977c")}</g>
    </g>`,

  // Corella — a digger playing on the grass: stubby crest up, big blue eye-ring, rosy face, very long bill tip
  corella: (c) => { const B = tint(c.body, 0.5); return `
    ${floorShadow(60, 109, 34)}
    <g class="tail-wag">${shp("M84 70 L108 58 L111 66 L108 74 L86 88 Z", c.body, c.line)}${mark("M92 74 L107 67", c.line, 1.6, .5)}</g>
    <g class="breathe">
      ${skin("M46 26 C34 26 25 34 26 46 C27 56 34 58 36 66 C36 84 46 100 66 101 C86 101 98 88 96 72 C94 60 84 56 74 52 C68 48 68 44 67 38 C64 30 56 26 46 26 Z", B,
        flat("M36 66 C36 84 46 100 66 101 C74 101 82 99 88 94 C68 94 52 84 48 62 C44 64 40 65 36 66 Z", tint(c.body, 0.82)) + mark("M48 70 q4 4 8 0 M52 80 q4 4 8 0 M60 89 q4 3 8 0", c.shade, 1.9), c.line)}
      ${shp("M70 56 C60 60 58 76 66 88 C78 96 92 92 102 80 C96 64 84 54 70 56 Z", c.body, c.line)}${mark("M70 70 q8 8 24 6 M70 80 q7 6 18 4", c.shade, 2)}
      <g class="head-tilt">${shp("M34 32 C32 24 34 16 40 11 C42 15 43 17 44 20 C46 15 50 11 56 9 C56 14 55 17 54 21 C58 17 63 16 68 17 C66 23 62 29 58 33 C50 28 42 28 34 32 Z", tint(c.body, 0.75), c.line)}${mark("M44 20 L44 27 M54 21 L51 28", c.shade, 1.8)}
      ${flat("M26 42 C30 38 36 42 36 48 C34 54 30 56 27 52 Z", "#f08c96")}<ellipse cx="45" cy="42" rx="7.4" ry="8" fill="#a9d3ee" stroke="#4d7fa3" stroke-width="1.4"/>${ceye(44, 41, 4)}
      ${bill(28, 39, 0.95, BONE, "#a8977c", -1)}</g>
    </g>
    ${stand([54, 74], 98, 107, c.line, "#8b8289")}${mark("M10 109 l-2 -7 M14 109 l1 -9 M19 109 l3 -6 M98 109 l-1 -7 M103 109 l2 -9 M108 109 l3 -5", LEAF, 2.6)}`; },

  // Kaka — bush parrot climbing a trunk, tail braced on the bark: frosted crown, streaked nape, crimson collar and belly
  kaka: (c) => `
    ${floorShadow(70, 111, 26)}
    ${shp("M78 7 L76 40 L79 74 L74 111 L106 111 L101 74 L104 40 L100 7 Z", WOOD, WOODL, 2.4)}${mark("M84 14 L83 38 M94 22 L95 52 M86 60 L87 84 M95 74 L97 98 M82 94 L81 106", WOODL, 1.8, .6)}
    <g class="tail-wag"><g transform="translate(9 0)">${shp("M34 82 L38 106 L46 109 L55 107 L56 84 Z", c.shade, c.line)}${mark("M44 90 L46 106", c.line, 1.6, .6)}</g></g>
    <g class="breathe"><g transform="translate(9 0)">
      ${skin("M50 11 C36 11 28 20 29 32 C30 42 22 50 21 62 C20 78 30 92 46 93 C62 92 70 80 70 66 C70 56 66 50 67 42 C74 30 66 12 50 11 Z", c.body,
        flat("M68 52 C68 58 70 60 70 68 C70 80 62 92 48 93 C58 82 60 66 56 50 Z", "#b83a3a") + mark("M60 62 q3 3 7 0 M61 71 q3 3 7 0 M58 80 q3 3 6 0", "#7c1f24", 2) + flat("M50 11 C36 11 28 20 29 31 C38 30 48 26 60 14 C57 12 54 11 50 11 Z", tint(c.body, 0.72)) + mark("M36 20 l3 5 M43 16 l3 5 M50 14 l2 4 M31 27 l4 3", c.shade, 2), c.line)}
      ${mark("M30 44 C38 52 54 54 66 47", "#e06a3a", 4.4)}${mark("M36 43 l-2 6 M44 46 l-1 6 M52 47 l0 6 M60 46 l1 5", c.line, 1.6, .7)}
      ${shp("M32 54 C18 62 14 82 24 102 C38 96 50 82 50 68 C48 56 42 50 32 54 Z", c.shade, c.line)}${mark("M24 72 q5 4 10 0 q5 4 9 -1 M22 82 q5 4 10 0 q4 3 8 -1 M24 92 q4 3 9 -1", c.line, 1.8, .7)}
      ${ceye(55, 27, 4.4)}${bill(66, 23, 0.9, "#7e8791", "#555d67")}
    </g></g>
    ${shp("M66 55 C72 52 80 55 82 60 C82 66 74 70 67 68 Z M60 79 C67 76 76 80 78 85 C76 91 68 94 61 91 Z", c.body, c.line, 2.2)}${mark("M79 60 q5 -5 10 -4 M80 61 q6 0 10 2 M79 63 q4 5 9 6 M74 84 q6 -6 13 -5 M75 86 q6 0 12 2 M74 88 q4 5 10 6", c.line, 5.6)}${mark("M79 60 q5 -5 10 -4 M80 61 q6 0 10 2 M79 63 q4 5 9 6 M74 84 q6 -6 13 -5 M75 86 q6 0 12 2 M74 88 q4 5 10 6", LEG, 3)}`,

  // Alexandrine — the big ringneck, looking left: heavy scarlet bill, maroon shoulder, broad black chin band, long blue-tipped tail
  alexandrine: (c) => `
    ${floorShadow(54, 111, 24)}
    <g class="tail-wag">${shp("M66 66 C80 76 96 90 108 108 L98 107 L92 111 C78 104 66 94 56 82 Z", c.shade, c.line)}${flat("M98 94 C102 98 105 103 108 108 L98 107 L92 111 C89 109 87 108 85 106 Z", "#5fa8d8")}${mark("M70 80 C80 88 90 98 97 106", c.line, 1.6, .6)}</g>
    ${shp("M10 88 C34 95 62 94 86 88 L87 95 C62 102 34 102 10 95 Z", WOOD, WOODL, 2.2)}
    <g class="breathe">
      ${skin("M46 9 C31 9 23 20 26 34 C28 42 26 50 25 60 C25 78 36 91 52 91 C70 90 80 77 78 62 C76 50 68 44 67 32 C67 18 59 9 46 9 Z", c.body,
        flat("M27 38 C27 46 25 52 25 60 C25 78 36 91 52 91 C40 80 38 62 42 46 C36 46 31 43 27 38 Z", tint(c.body, 0.45)) + flat("M46 9 C59 9 67 18 67 32 C58 30 48 20 46 9 Z", tint(c.body, 0.4), .8), c.line)}
      ${mark("M67 37 C58 46 44 48 31 42", "#ef8fa4", 4)}${mark("M67 32 C58 41 44 44 32 38 L27 32", INK, 4.4)}
      ${shp("M62 48 C50 52 44 68 50 82 C62 92 80 92 94 98 C92 78 80 48 62 48 Z", c.shade, c.line)}${flat("M62 49.4 C54 52 49 60 49 68 C56 71 66 68 74 60 C71 53 67 49 62 49.4 Z", "#a03040")}${mark("M56 78 Q68 84 84 80 M62 87 Q74 91 90 91", c.line, 1.7, .6)}
      ${ring(42, 24, 5.8, "#ffc09a")}${bill(28, 17, 1.05, "#ec3c40", "#c22c34", -1)}
    </g>
    ${grip([44, 60], 91, c.line)}`,

  // Meyer's Parrot — small and dusky, fluffed up on one leg: yellow forehead bar, yellow wing bend, turquoise belly
  meyersparrot: (c) => mirror(`
    ${floorShadow(60, 110, 26)}
    <g class="tail-wag">${shp("M34 76 L19 102 L27 102 L30 107 L39 103 L54 88 Z", c.shade, c.line)}${mark("M41 84 L30 103", c.line, 1.6, .6)}</g>
    ${shp("M10 90 C38 95 80 95 110 86 L110 93 C82 103 38 102 10 97 Z", WOOD, WOODL, 2.2)}
    <g class="breathe">
      ${skin("M70 14 C56 13 47 22 47 34 C47 42 39 47 34 56 C27 69 33 85 48 90 C66 95 83 87 88 72 C92 62 88 53 90 44 C95 29 85 15 70 14 Z", c.body,
        flat("M70 60 C78 63 85 62 90 58 C91 64 90 68 88 72 C83 87 66 95 48 90 C60 84 68 74 70 60 Z", "#4fc4b4") + mark("M74 70 q3 3 6 0 M81 74 q2 2 5 0 M68 78 q3 3 6 0 M76 81 q3 2 5 0 M61 85 q3 3 6 0", "#2c8f84", 2) + mark("M72 47 q3 3 6 0 M80 49 q3 3 6 0 M74 55 q3 3 6 0 M54 33 q2 3 5 2 M57 41 q2 3 5 2", c.shade, 2) + flat("M56 20 C62 12 80 12 87 22 C80 27 74 24 68 25 C62 26 58 25 56 20 Z", YEL), c.line)}
      ${ring(76, 33, 6, "#ff9a3c")}${bill(88, 29, 0.85, DARK, "#2b3038")}
      ${skin("M50 48 C36 51 27 68 25 91 C43 90 60 80 65 66 C66 54 59 46 50 48 Z", c.shade, flat("M50 48 C42 50 37 56 33 63 C42 66 58 64 65 62 C65 53 58 46 50 48 Z", YEL) + mark("M36 73 q5 4 10 0 q4 3 8 -1 M32 82 q5 4 10 0", c.line, 1.8, .6), c.line, 2.4)}
    </g>
    ${grip([58, 74], 92, c.line)}`),

  // Pionus — solid and square-tailed, in profile: scaly frosted head, bare white eye-ring, two-tone bill, scarlet vent
  pionus: (c) => `
    ${floorShadow(50, 109, 28)}
    <g class="tail-wag">${shp("M36 80 L16 96 L22 107 L34 109 L56 92 Z", c.shade, c.line)}</g>
    ${flat("M34 96 L28 106 L44 103 L56 92 L48 86 Z", RED)}${mark("M28 106.6 L44 103.4 L56 92", c.line, 2.2)}
    ${stand([58, 72], 88, 107, c.line, "#b59d92")}
    <g class="breathe">
      ${skin("M70 14 C56 12 46 21 46 34 C46 44 36 48 32 60 C27 78 38 92 56 95 C74 96 88 84 88 68 C88 58 86 52 88 44 C92 28 84 15 70 14 Z", c.body,
        mark("M54 24 q3 5 7 1 q3 5 7 1 M50 33 q3 5 7 1 M50 42 q3 5 7 1 q3 5 7 1 q3 5 7 1 M66 18 q3 4 7 1", tint(c.body, 0.65), 2.2) + flat("M87 52 C86 58 88 62 88 68 C88 84 74 96 58 95 C72 86 78 68 72 52 C78 55 83 55 87 52 Z", tint(c.body, 0.25)) + mark("M70 62 q4 4 8 1 M72 72 q4 4 8 1 M68 82 q4 3 8 0", c.shade, 2), c.line)}
      ${shp("M50 54 C34 56 22 72 20 94 C40 98 60 88 66 72 C66 60 60 52 50 54 Z", c.shade, c.line)}${mark("M34 68 q5 5 10 1 q5 5 10 1 M28 79 q5 5 10 1 q5 5 10 1 M26 89 q5 4 9 0", tint(c.body, 0.35), 2)}
      ${flat("M75 40 C81 38 87 42 86 48 C81 51 75 48 75 40 Z", "#ef8fa0", .9)}${ring(75, 29, 7)}${bill(87, 25, 0.9, "#6a6f78", "#565b63")}${flat("M88 27 C91 26.4 94 27.4 96 30 C94 33 91 36 88 36.6 Z", "#f0907c")}
    </g>`,

  // Hyacinth Macaw — the largest parrot: enormous black bill, golden eye-ring and smile of bare skin, streaming tail
  hyacinthmacaw: (c) => `
    ${floorShadow(54, 111, 20)}
    <g class="tail-wag">${shp("M36 66 C28 80 18 96 7 108 L18 106 L20 112 C34 102 48 90 56 78 Z", c.shade, c.line)}${mark("M44 78 C36 90 26 100 19 107", c.line, 1.7, .6)}</g>
    ${shp("M26 84 C52 90 82 88 108 80 L110 87 C82 97 52 97 26 91 Z", WOOD, WOODL, 2.2)}
    <g class="breathe">
      ${skin("M60 8 C42 8 34 20 36 34 C38 46 28 52 26 64 C25 78 36 88 52 88 C70 87 80 76 80 62 C80 54 80 50 82 42 C86 22 78 8 60 8 Z", c.body,
        flat("M81 48 C80 54 80 56 80 62 C80 76 70 87 54 88 C66 78 70 62 66 50 C72 52 77 51 81 48 Z", c.shade) + mark("M46 16 C41 24 42 32 45 40", tint(c.body, 0.5), 3.4) + mark("M62 60 q3 4 7 1 M64 69 q3 4 7 1 M61 78 q3 4 7 0", c.line, 1.8, .5), c.line)}
      ${shp("M42 48 C28 54 20 72 18 96 C36 92 54 82 58 66 C58 54 52 46 42 48 Z", c.shade, c.line)}${mark("M28 70 Q40 74 54 66 M23 81 Q34 84 46 77", c.line, 1.8, .7)}
      ${ring(67, 25, 6.6, YEL, "#a5770f")}
      ${mark("M71 38 C70 46 75 53 83 54", YEL, 5)}${shp("M76 38 C86 38 92 44 89 52 C84 55 77 51 74 45 Z", "#2b2f36", INK, 1.8)}${flat("M76 16 C94 11 107 22 105 38 C104 48 101 54 96 59 C97 48 92 41 77 40 Z", "#30353d")}${mark("M76 16 C94 11 107 22 105 38 C104 48 101 54 96 59 C97 48 92 41 77 40", INK, 2.2)}${mark("M82 21 C91 19 98 25 99 34", "#78818d", 3)}
    </g>
    ${grip([48, 62], 89, c.line)}`,

  // Senegal Parrot — front and stern: smoky hood, staring yellow eyes, a coloured V-neck over an amber waistcoat
  senegalparrot: (c) => { const f = "M48 88 L44 98 M44 98 L36 105 M44 98 L48 106 M70 88 L72 98 M72 98 L65 106 M72 98 L81 105"; return `
    ${floorShadow(58, 109, 30)}
    <g class="tail-wag">${shp("M32 70 L8 82 L14 87 L12 93 L22 94 L44 88 Z", c.shade, c.line)}${mark("M38 78 L18 88", c.line, 1.6, .6)}</g>
    ${mark(f, c.line, 6.4)}${mark(f, "#8b8289", 3.5)}
    <g class="breathe">
      ${skin("M84 15 C70 13 60 22 60 35 C59 44 46 47 37 56 C27 67 30 83 44 90 C62 97 82 89 90 73 C94 64 95 56 99 47 C105 32 98 17 84 15 Z", c.body,
        flat("M94 58 C92 70 88 78 81 84 C70 94 56 94 44 90 C60 88 68 80 73 68 L79 79 Z", ORG) + mark("M62 86 q3 3 6 0 M70 81 q3 3 5 0 M84 75 q2 2 4 0", "#b9601a", 1.9) + mark("M70 56 q3 3 6 0 M79 58 q3 3 6 0 M74 65 q3 3 6 0", c.shade, 2) + flat("M84 15 C70 13 60 22 60 37 C68 50 88 54 98 48 C106 32 98 17 84 15 Z", "#6b6f78") + mark("M68 26 C71 21 76 19 81 19", "#9298a2", 3), c.line)}
      ${ring(86, 34, 6.2, "#ffe04a")}${mark("M80 26 Q86 23 92 27", "#3f424a", 2)}${bill(98, 30, 0.85, "#3d424b", "#2b3038")}
      ${skin("M56 48 C42 48 26 60 14 80 C32 88 54 84 64 70 C68 58 64 48 56 48 Z", c.shade, mark("M42 60 q5 4 9 0 q4 3 8 0 M34 69 q5 4 10 0 q4 3 8 0 M28 78 q5 4 10 0", c.line, 1.8, .6), c.line, 2.4)}
    </g>`; },

  // Budgerigar Flock — three chatty budgies shoulder to shoulder on one branch, each a different tint of the coat
  budgerigarflock: (c) => { const bud = (x, y, s, b, sh) => `<g transform="translate(${x} ${y}) scale(${s})">
      <g class="tail-wag">${shp("M-5 34 L-3 62 L0 66 L3 62 L5 34 Z", sh, c.line, 2.4)}</g>
      <g class="breathe">${skin("M0 -20 C-12 -21 -18 -13 -17 -3 C-17 3 -19 8 -18 16 C-17 31 -9 41 0 42 C9 41 17 31 18 16 C19 8 17 3 17 -3 C18 -13 12 -21 0 -20 Z", b, flat("M-17 -4 C-10 -8 10 -8 17 -4 C17 8 9 12 0 12 C-9 12 -17 8 -17 -4 Z", "#fff3b0") + mark("M-13 -13 Q-7 -16 -4 -12 M4 -12 Q7 -16 13 -13 M-16 -8 Q-10 -11 -6 -8 M6 -8 Q10 -11 16 -8", INK, 1.8, .8), c.line, 2.6)}
      ${[-1, 1].map((k) => shp(`M${17 * k} 9 C${23 * k} 18 ${21 * k} 32 ${11 * k} 42 C${9 * k} 32 ${11 * k} 18 ${17 * k} 9 Z`, sh, c.line, 2.2) + mark(`M${18 * k} 21 L${13 * k} 19 M${18 * k} 28 L${12 * k} 26`, "#fff3b0", 1.8)).join("")}
      ${mark("M-9 8 v.4 M-3 10 v.4 M3 10 v.4 M9 8 v.4", INK, 2.8)}${ceye(-8, -2, 3)}${ceye(8, -2, 3)}${shp("M-3.4 1 Q0 -1 3.4 1 Q3 6 0 8 Q-3 6 -3.4 1 Z", ORG, INK, 1.4)}${shp("M-3.6 1 Q-3.4 -2.6 0 -1.6 Q3.4 -2.6 3.6 1 Q0 2.4 -3.6 1 Z", "#6fa6e6", INK, 1.2)}</g></g>`; return `
    ${floorShadow(60, 111, 26)}
    ${bud(25, 48, 0.8, tint(c.body, 0.42), c.body)}${bud(95, 48, 0.8, c.shade, deepen(c.shade, 0.3))}${bud(60, 38, 1.1, c.body, c.shade)}
    ${shp("M7 82 C36 79 84 88 113 82 L112 89 C84 95 38 86 8 90 Z", WOOD, WOODL, 2.2)}${mark("M36 84 q8 0 14 2 M78 88 q9 0 16 -2", WOODL, 1.5, .5)}
    ${grip([20, 30], 82, c.line)}${grip([55, 65], 84, c.line)}${grip([90, 100], 84, c.line)}`; },
};

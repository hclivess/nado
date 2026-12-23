// pets-art/raptors.js — hand-drawn SVG art for RAPTORS (birds of prey) — NADO Pets.
// Every bird has its own silhouette and its own pose: profile, front view, spread wings or flight. The outline is
// drawn last (skin()), so markings can run right to the edge of the body without eating the line.
// Each value: (c) => "<svg inner markup>" for viewBox 0 0 120 120, paint within x,y ∈ [6,114]. The coat c
// (body / shade / line) carries the plumage; beaks, bare skin, feet, irises and true white marks are fixed.
import { INK, ceye, floorShadow, belly, tint, deepen, mirror } from "../pets-draw.js";

const YEL = "#f2c438";   // cere, feet, iris
const ORG = "#e88a34";   // orange iris / bare skin
const RED = "#d9483b";   // bare red face (bateleur, caracara), goshawk iris
const HORN = "#4d5560";  // dark horn of a hooked bill
const WHT = "#fbf6ee";   // true white plumage

const shp = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const flat = (d, fill, o) => `<path d="${d}" fill="${fill}"${o ? ` opacity="${o}"` : ""}/>`;
const mark = (d, col, w = 1.6, o) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o ? ` opacity="${o}"` : ""}/>`;
// one silhouette: fill, then the markings, then the outline over both
const skin = (d, fill, inner, line, w = 2.6) => flat(d, fill) + inner + shp(d, "none", line, w);
// a raptor's eye: coloured iris, big pupil, catchlight, and the ridge above it that makes the look
const reye = (x, y, r, iris = YEL) => `<g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="${iris}" stroke="${INK}" stroke-width="1.4"/><circle cx="${x}" cy="${y}" r="${(r * 0.6).toFixed(1)}" fill="${INK}"/><circle cx="${(x - r * 0.3).toFixed(1)}" cy="${(y - r * 0.35).toFixed(1)}" r="${(r * 0.28).toFixed(1)}" fill="#fff"/></g>`;
// hooked bill in profile, its base (cere) at x, centred on y; s = size
const hook = (x, y, s = 1, bill = HORN, cere = YEL) => { const p = (a, b) => `${(x + a * s).toFixed(1)} ${(y + b * s).toFixed(1)}`;
  const d = `M${p(-1, -5)} C${p(7, -7)} ${p(14, -2)} ${p(12, 10)} C${p(10, 5)} ${p(6, 5)} ${p(-1, 5)}`;   // open at the base: the bill grows out of the face
  return flat(d + "Z", bill) + flat(`M${p(-3, -4.6)} L${p(3.6, -5.4)} Q${p(5.4, 0)} ${p(3.6, 5)} L${p(-3, 5)} Q${p(-1.6, 0)} ${p(-3, -4.6)} Z`, cere) + mark(d, INK, 1.8); };
// hooked bill seen from the front
const beak = (x, y, s = 1, bill = HORN, cere = YEL) => { const p = (a, b) => `${(x + a * s).toFixed(1)} ${(y + b * s).toFixed(1)}`;
  return shp(`M${p(-4.6, 0)} Q${p(0, -4)} ${p(4.6, 0)} Q${p(4.4, 6)} ${p(0, 12)} Q${p(-4.4, 6)} ${p(-4.6, 0)} Z`, bill, INK, 1.6) + flat(`M${p(-3.8, 0.2)} Q${p(0, -3)} ${p(3.8, 0.2)} Q${p(3.6, 3)} ${p(0, 3.4)} Q${p(-3.6, 3)} ${p(-3.8, 0.2)} Z`, cere); };
// legs with three gripping toes, from y0 down to the ground at y; k = toe spread
const feet = (xs, y0, y, line, w = 3.4, col = YEL, k = 6) => { const d = xs.map((x) => `M${x} ${y0} V${y - 3} M${x - k} ${y} L${x} ${y - 4} L${x + k} ${y} M${x} ${y - 4} V${y + 1}`).join(" "); return mark(d, line, +(w + 2.8).toFixed(1)) + mark(d, col, w); };

export const ART_RAPTORS = {
  // Osprey — profile, shaggy white head with a dark mask running down the neck, white front, a fish in its talons
  osprey: (c) => `
    ${floorShadow(58, 109, 28)}
    <g class="tail-wag">${shp("M44 82 L26 105 L39 107 L56 90 Z", c.shade, c.line)}${mark("M36 97 L45 101", tint(c.body, 0.6), 2)}</g>
    <g class="breathe">
      ${skin("M72 11 C62 10 55 15 52 22 L45 21 L49 27 L43 30 L50 34 C48 42 41 48 37 58 C32 71 35 84 42 92 C52 97 64 94 72 86 C82 76 85 66 83 55 C82 47 85 43 87 36 C90 23 84 12 72 11 Z", WHT,
        flat("M50 34 C48 42 41 48 37 58 C32 71 35 84 42 92 C50 88 56 78 57 66 C58 54 55 48 59 40 C62 34 70 32 86 32 L87 26 C74 24 60 25 50 34 Z", c.body) +
        mark("M66 52 l1 4 M73 51 l0 4 M79 53 l-1 4 M70 59 l0 4 M76 60 l-1 3", c.shade, 2.2), c.line)}
      ${shp("M46 47 C37 56 33 70 35 84 L27 101 C40 97 54 88 60 74 C64 62 58 50 46 47 Z", c.body, c.line)}
      ${mark("M42 68 Q50 72 59 68 M38 79 Q46 83 54 79 M35 90 Q40 92 46 90", c.shade, 2)}
      ${reye(74, 28, 4.8)}${hook(86, 32, 0.95, INK, "#8fa0b3")}
    </g>
    ${shp("M36 105 L28 98 L29 111 Z", "#9fb4c4", INK, 1.8)}${shp("M34 105 C42 95 74 93 88 104 C76 113 44 113 34 105 Z", "#b9cbd8", INK, 1.8)}${flat("M38 106 C50 112 74 112 86 105 C74 108 50 108 38 106 Z", "#eef4f8")}<circle cx="80" cy="102.5" r="1.8" fill="${INK}"/>${mark("M73 98 Q70 103 73 107", INK, 1.3)}
    ${feet([55, 66], 90, 101, c.line, 3.4, "#d9dfe6", 5)}`,

  // Kestrel — the hoverer: wings held high, tail fanned with one dark band, moustache stripe, spotted back
  kestrel: (c) => `
    ${floorShadow(62, 110, 18)}
    <g class="tail-wag">${shp("M50 68 L15 88 C16 98 24 106 35 107 L60 82 Z", tint(c.body, 0.35), c.line)}${mark("M20 88 C22 96 28 101 36 102", deepen(c.shade, 0.45), 5)}${mark("M52 76 L30 96 M47 73 L24 90", c.shade, 1.4)}</g>
    ${shp("M68 52 C70 34 82 18 107 9 C108 28 100 48 82 62 Z", c.shade, c.line)}${mark("M82 42 L103 20 M84 50 L101 34", c.line, 1.5, .5)}
    <g class="breathe">
      ${skin("M80 29 C70 29 64 35 62 44 C54 50 45 60 43 72 C42 82 50 88 60 86 C74 83 84 73 87 62 C94 56 97 50 96 43 C94 34 88 29 80 29 Z", c.body,
        flat("M80 52 C70 58 60 68 54 86 C70 88 84 74 87 62 L95 50 Z", belly(c)) + flat("M62 44 C64 35 70 29 80 29 C88 29 94 34 96 42 C86 40 74 40 66 46 Z", c.shade) +
        mark("M66 74 v1 M72 67 v1 M64 81 v1 M73 76 v1 M79 68 v1 M80 61 v1", deepen(c.shade, 0.3), 3), c.line)}
      ${mark("M85 49 Q86 56 82 60", deepen(c.shade, 0.5), 3.6)}
      ${shp("M62 74 C50 80 38 70 30 56 C20 42 12 28 9 11 C28 16 46 28 58 46 C66 56 70 68 62 74 Z", c.body, c.line)}
      ${flat("M30 56 C20 42 12 28 9 11 C20 14 27 18 31 21 C26 32 30 44 37 62 Z", c.shade)}${mark("M44 44 v1 M50 52 v1 M42 54 v1 M50 62 v1 M56 60 v1", deepen(c.shade, 0.3), 3.4)}
      <g class="blink"><circle cx="84" cy="43" r="5.4" fill="${YEL}"/><circle cx="84" cy="43" r="4.4" fill="${INK}"/><circle cx="82.6" cy="41.2" r="1.6" fill="#fff"/></g>${hook(95, 46, 0.75)}
    </g>
    ${mark("M66 84 L70 92 M58 86 L61 94", c.line, 6)}${mark("M66 84 L70 92 M58 86 L61 94", YEL, 3.4)}${mark("M70 92 l5 0 M70 92 l2 4 M61 94 l5 0 M61 94 l1 4", YEL, 2.4)}`,

  // Harrier — quartering low toward you: wings in a shallow V, owl-like ruffed face, long banded tail
  harrier: (c) => { const w = shp("M54 50 C44 38 28 26 7 20 L10 28 L6 33 L13 38 L10 45 L19 48 L18 56 L29 57 C36 64 46 70 54 70 Z", c.body, c.line) +
    flat("M7 20 L10 28 L6 33 L13 38 L10 45 L19 48 L18 56 L25 56 C24 44 18 30 7 20 Z", deepen(c.shade, 0.4)) + mark("M29 56 C36 62 46 67 54 68 M30 48 C38 54 46 58 53 60", c.shade, 2.2); return `
    ${floorShadow(60, 110, 20)}
    <g class="tail-wag">${shp("M53 74 L47 104 Q60 110 73 104 L67 74 Z", tint(c.body, 0.3), c.line)}${mark("M51 88 Q60 92 69 88 M49.5 95 Q60 99 70.5 95 M48.5 102 Q60 106 71.5 102", deepen(c.shade, 0.2), 2.6)}</g>
    ${w}${mirror(w)}
    <g class="breathe">
      ${skin("M60 40 C48 40 44 52 46 64 C48 76 53 83 60 83 C67 83 72 76 74 64 C76 52 72 40 60 40 Z", belly(c), mark("M54 62 v5 M60 64 v6 M66 62 v5 M56 72 v4 M64 72 v4", c.shade, 2), c.line)}
      <g class="head-tilt">${shp("M60 22 C47 22 41 32 43 43 C45 53 52 58 60 58 C68 58 75 53 77 43 C79 32 73 22 60 22 Z", c.body, c.line, 2.6)}
      ${flat("M60 30 C55 25 46 30 46 40 C46 50 53 55 60 55 C67 55 74 50 74 40 C74 30 65 25 60 30 Z", belly(c))}${mark("M47 34 Q44 45 54 53 M73 34 Q76 45 66 53", c.shade, 2)}
      ${reye(53, 40, 4.4)}${reye(67, 40, 4.4)}${mark("M47 35.5 L57 37.5 M73 35.5 L63 37.5", c.line, 2.2)}${beak(60, 44, 0.75)}</g>
    </g>
    ${feet([54, 66], 82, 92, c.line, 2.8, YEL, 4)}`; },

  // Buzzard — broad and barrel-chested on a fence post: rounded head, streaked bib over a pale U band
  buzzard: (c) => { const w = shp("M41 43 C29 50 25 68 32 94 C40 88 46 74 48 56 Z", c.shade, c.line) + mark("M31 66 Q38 70 45 66 M32 78 Q37 81 42 77", c.line, 1.6, .6); return `
    ${floorShadow(60, 109, 25)}
    ${shp("M46 92 H74 V108 Q60 112 46 108 Z", "#8d7a66", "#4a3d31", 2.2)}${mark("M54 97 V108 M66 95 V106", "#4a3d31", 1.4, .6)}
    <g class="tail-wag">${shp("M49 80 L47 102 Q60 107 73 102 L71 80 Z", c.shade, c.line)}${mark("M49 92 Q60 96 71 92 M48.5 98 Q60 102 71.5 98", c.line, 1.8, .6)}</g>
    <g class="breathe">
      ${skin("M60 12 C48 12 41 20 41 31 C41 37 39 41 35 45 C28 53 28 70 35 82 C42 92 52 94 60 94 C68 94 78 92 85 82 C92 70 92 53 85 45 C81 41 79 37 79 31 C79 20 72 12 60 12 Z", c.body,
        flat("M42 46 C48 52 72 52 78 46 C82 56 80 66 74 70 C66 64 54 64 46 70 C40 66 38 56 42 46 Z", c.shade) +
        flat("M46 70 C54 64 66 64 74 70 C76 80 70 90 60 92 C50 90 44 80 46 70 Z", belly(c)) + mark("M52 76 l3 2 l3 -2 M62 76 l3 2 l3 -2 M57 84 l3 2 l3 -2", c.shade, 1.8), c.line)}
      ${w}${mirror(w)}
      ${flat("M60 24 C54 22 46 25 45 33 C45 40 52 46 60 46 C68 46 75 40 75 33 C74 25 66 22 60 24 Z", tint(c.body, 0.4))}
      ${reye(52, 30, 4.8, ORG)}${reye(68, 30, 4.8, ORG)}${mark("M45 26 L57 27.5 M75 26 L63 27.5", c.line, 2.4)}${beak(60, 33, 0.95)}
    </g>
    ${feet([52, 68], 88, 95, c.line, 3.6)}`; },

  // Vulture — hunched griffon: bald bent neck rising from a downy ruff, huge folded wing, heavy pale bill
  vulture: (c) => { const SK = "#e8bfa6"; return `
    ${floorShadow(56, 109, 32)}
    <g class="tail-wag">${shp("M34 78 L20 104 L34 108 L48 90 Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${skin("M58 38 C42 34 28 42 24 58 C20 76 28 92 44 97 C60 100 74 92 78 78 C82 64 78 44 58 38 Z", c.body, flat("M66 52 C78 58 80 74 74 84 C66 94 54 97 46 95 C60 86 66 70 66 52 Z", tint(c.body, 0.35)) + mark("M66 70 l2 6 M71 66 l1 6 M64 82 l2 5", c.shade, 1.8), c.line)}
      ${shp("M46 42 C32 42 22 56 22 72 C22 86 20 94 16 101 C34 102 54 92 60 76 C64 62 58 46 46 42 Z", c.body, c.line)}
      ${flat("M24 78 C24 90 20 97 17 100 C34 101 52 92 59 77 C46 84 34 84 24 78 Z", deepen(c.shade, 0.35))}${mark("M30 56 Q42 62 56 58 M27 66 Q40 73 57 68", c.shade, 2)}
      <g class="head-tilt">
        ${shp("M58 52 C56 36 60 22 72 17 C82 13 92 17 94 26 C95 33 90 38 83 37 C76 37 74 42 75 52 Z", SK, INK, 2.4)}${mark("M62 38 q6 2 11 0 M61 44 q6 2 12 0 M67 24 q3 2 3 5", "#b9846a", 1.5)}
        ${flat("M66 19 q8 -6 18 -4 q-8 0 -18 4 Z", WHT)}${reye(82, 25, 4, ORG)}${mark("M77 20.5 L87 21.5", INK, 1.8)}${hook(92, 28, 1.05, "#cdbb93", "#7d8794")}
      </g>
      ${shp("M52 46 C48 50 50 55 54 55 C54 60 60 62 64 59 C67 63 74 62 75 58 C80 59 84 54 81 50 C83 45 78 42 74 44 C71 40 65 41 63 44 C58 41 53 42 52 46 Z", WHT, c.line, 2.2)}
    </g>
    ${feet([52, 66], 95, 107, c.line, 3.8, "#a9b0ba")}`; },

  // Condor — sunning with vast fingered wings spread, white collar and wing panels, comb on a bald head
  condor: (c) => { const w = shp("M52 46 C42 34 28 24 10 20 L13 28 L7 30 L12 37 L6 42 L12 47 L7 54 L14 57 L11 65 L19 66 L19 74 L28 72 C36 82 46 86 54 84 Z", c.body, c.line) +
    flat("M24 40 C34 44 44 50 52 56 L52 72 C44 72 34 68 27 60 Z", WHT) + mark("M32 47 L34 66 M41 52 L42 70", c.shade, 1.6) + mark("M19 28 L13 28 M20 36 L12 37 M21 46 L12 47 M22 55 L14 57 M26 63 L19 66", c.line, 1.6, .6); return `
    ${floorShadow(60, 109, 26)}
    <g class="tail-wag">${shp("M50 82 L43 103 L51 107 L60 104 L69 107 L77 103 L70 82 Z", c.shade, c.line)}${mark("M55 92 L52 105 M65 92 L68 105", c.line, 1.5, .6)}</g>
    ${w}${mirror(w)}
    <g class="breathe">
      ${skin("M60 40 C48 40 41 52 42 68 C43 86 50 97 60 97 C70 97 77 86 78 68 C79 52 72 40 60 40 Z", c.body, flat("M60 58 C52 60 50 72 52 82 C54 92 57 95 60 95 C63 95 66 92 68 82 C70 72 68 60 60 58 Z", c.shade) + mark("M56 68 q4 3 8 0 M55 77 q5 3 10 0 M56 86 q4 3 8 0", c.line, 1.6, .6), c.line)}
      <g class="head-tilt">
        ${shp("M54 50 C50 40 48 28 52 21 C56 14 66 14 71 19 C76 25 74 32 69 35 C66 39 66 44 67 50 Z", "#d98f7a", INK, 2.4)}${shp("M54 18 C54 9 66 7 74 13 C73 18 68 20 62 19 Z", "#a9574c", INK, 1.8)}${mark("M55 34 q4 3 8 2 M54 41 q5 2 10 0", "#a9574c", 1.5)}
        ${reye(64, 26, 3.8, ORG)}${hook(73, 28, 0.95, "#efe2c4", "#8a6a5e")}
      </g>
      ${shp("M44 48 C40 52 43 58 48 57 C49 62 56 63 59 59 C62 63 70 63 72 58 C77 59 80 53 76 49 C78 44 72 41 68 44 C64 40 57 40 54 44 C49 41 43 43 44 48 Z", WHT, c.line, 2.2)}
    </g>
    ${feet([53, 67], 95, 106, c.line, 3.6, "#a9b0ba")}`; },

  // Caracara — a hawk that walks: black crested cap, bare red face, heavy blue-grey bill, barred neck, long yellow legs
  caracara: (c) => `
    ${floorShadow(56, 109, 26)}
    <g class="tail-wag">${shp("M36 66 L10 84 L16 94 L42 84 Z", tint(c.body, 0.45), c.line)}${flat("M12 85 L20 79 L26 90 L16 93 Z", deepen(c.shade, 0.45))}${mark("M27 77 L31 87", c.shade, 1.8)}</g>
    ${feet([50, 62], 80, 108, c.line, 4, YEL, 7)}
    <g class="breathe">
      ${skin("M72 16 C62 16 57 24 57 34 C56 44 46 48 38 56 C30 65 30 78 40 85 C52 92 68 88 76 78 C84 68 83 56 82 46 C82 40 86 36 86 29 C86 21 80 16 72 16 Z", c.body,
        flat("M57 34 C57 44 52 48 48 52 C58 60 72 62 82 56 C82 46 82 42 86 34 Z", tint(c.body, 0.7)) + mark("M58 49 q8 6 22 4 M54 55 q10 7 26 5", c.shade, 1.8), c.line)}
      ${shp("M46 52 C36 58 30 68 28 82 C42 86 60 82 66 70 C68 60 58 52 46 52 Z", c.shade, c.line)}${mark("M38 66 Q50 70 62 64 M33 75 Q44 79 56 74", c.line, 1.6, .5)}
      ${flat("M72 24 L88 25 L87 38 C80 40 74 36 72 30 Z", RED)}
      ${shp("M86 24 C78 12 64 10 54 17 L44 17 L50 22 L45 27 C56 29 68 26 86 24 Z", deepen(c.shade, 0.6), c.line, 2.2)}
      ${reye(76, 28, 4, ORG)}${hook(87, 30, 1.2, "#a9bccd", RED)}
    </g>`,

  // Goshawk — upright, fierce, full of muscle: broad white eyebrow, red eye, finely barred front, long banded tail
  goshawk: (c) => `
    ${floorShadow(58, 109, 26)}
    <g class="tail-wag">${shp("M42 74 L28 107 Q36 111 44 109 L60 84 Z", c.body, c.line)}${mark("M38 87 L50 94 M34 95 L46 101 M30.5 102.5 L42 107", deepen(c.shade, 0.3), 2.8)}</g>
    <g class="breathe">
      ${skin("M68 10 C57 10 50 17 49 27 C48 37 40 42 36 53 C31 68 36 84 45 91 C56 97 70 93 77 82 C84 71 85 58 81 47 C79 41 82 37 83 31 C84 18 78 10 68 10 Z", c.body,
        flat("M82 34 C74 36 68 40 64 48 C60 62 58 80 54 94 C68 96 78 84 81 72 C84 62 83 52 81 46 Z", WHT) + mark("M66 48 q7 3 14 0 M64 55 q9 4 19 0 M63 62 q9 4 20 0 M61 69 q10 4 21 0 M60 76 q9 4 19 0 M58 83 q8 4 16 0", c.shade, 1.9), c.line)}
      ${shp("M46 44 C36 52 31 68 34 88 L38 98 C50 90 62 76 63 60 C62 50 56 43 46 44 Z", c.shade, c.line)}${mark("M36 72 Q46 76 57 70 M37 83 Q44 86 52 81", c.line, 1.6, .6)}
      ${flat("M50 21 C60 15 72 17 83 24 L83 28 C72 24 60 25 50 31 Z", WHT)}${flat("M50 30 C60 25 70 25 74 26 L72 34 C62 38 54 38 49 38 Z", deepen(c.shade, 0.35))}
      ${reye(72, 28, 4.8, RED)}${mark("M65 23 L80 25", c.line, 2.2)}${hook(82, 31, 0.95)}
    </g>
    ${feet([56, 69], 90, 107, c.line, 4)}`,

  // Merlin — a pocket falcon crouched on a rock, ready to dash: low, streaked breast, long pointed wing over the tail
  merlin: (c) => `
    ${floorShadow(60, 109, 34)}
    ${shp("M28 107 C28 96 38 90 52 90 C66 86 84 90 92 107 Q60 112 28 107 Z", "#8b8f96", "#4a4f57", 2.2)}${mark("M44 98 l10 -3 M66 96 l12 5", "#4a4f57", 1.5, .5)}
    <g class="tail-wag">${shp("M36 68 L10 88 L18 97 L46 82 Z", c.body, c.line)}${mark("M27 77 L34 87 M20 82 L27 92 M14 88 L20 94", deepen(c.shade, 0.4), 2.6)}</g>
    <g class="breathe">
      ${skin("M78 26 C66 25 58 32 56 42 C46 46 34 54 31 66 C30 80 44 88 60 88 C76 88 88 78 90 64 C92 56 97 52 97 43 C97 33 89 27 78 26 Z", c.body,
        flat("M78 48 C70 56 64 70 48 86 C66 92 86 82 90 64 L96 50 Z", belly(c)) + mark("M72 62 l-2 6 M79 59 l-1 7 M85 60 l-1 6 M66 72 l-2 6 M74 72 l-2 6 M81 70 l-2 6 M66 82 l-1 3", deepen(c.shade, 0.25), 2.6), c.line)}
      ${shp("M58 46 C44 48 32 58 26 72 L7 84 C28 90 56 86 66 70 C70 58 68 48 58 46 Z", c.shade, c.line)}${mark("M36 66 Q50 70 65 62 M28 75 Q42 79 58 73", c.line, 1.6, .6)}
      ${mark("M85 49 Q86 54 83 58", c.shade, 3.2)}${mark("M74 37 Q82 32 93 36", tint(c.body, 0.7), 2.4)}
      <g class="blink"><circle cx="84" cy="42" r="5.6" fill="${YEL}"/><circle cx="84" cy="42" r="4.6" fill="${INK}"/><circle cx="82.4" cy="40.2" r="1.7" fill="#fff"/></g>${hook(96, 44, 0.75)}
    </g>
    ${feet([58, 70], 84, 93, c.line, 3)}`,

  // Golden Eagle — regal profile, half-open wings behind, golden hackles down the nape, feathered legs
  goldeneagle: (c) => `
    ${floorShadow(60, 109, 32)}
    ${shp("M66 48 C74 30 86 18 108 12 L104 22 L110 26 L103 34 L107 41 L98 48 L100 56 C92 66 82 70 74 70 Z", c.shade, c.line)}${mark("M104 22 L88 36 M103 34 L89 46 M98 48 L88 55", c.line, 1.6, .6)}
    <g class="tail-wag">${shp("M42 78 L26 104 L38 109 L58 90 Z", c.shade, c.line)}${mark("M34 97 L46 102", c.line, 2.2, .6)}</g>
    <g class="breathe">
      ${skin("M66 12 C55 12 47 20 46 31 C45 42 38 48 34 58 C29 74 36 88 48 94 C62 98 76 92 82 78 C87 66 85 54 80 46 C78 40 81 36 82 30 C83 19 76 12 66 12 Z", c.body,
        flat("M80 46 C70 50 64 60 62 74 C60 86 56 92 52 95 C66 98 78 90 82 78 C87 66 85 54 80 46 Z", deepen(c.shade, 0.12)) + mark("M70 58 l1 5 M77 58 l0 5 M67 68 l1 5 M74 69 l0 5 M80 67 l-1 5 M66 80 l0 5 M73 80 l-1 5", tint(c.body, 0.3), 2), c.line)}
      ${flat("M64 14 C54 15 48 22 48 32 C47 42 41 48 38 55 L45 52 L46 58 L52 52 L55 57 L59 49 L63 52 C64 44 62 38 62 32 C62 24 64 18 64 14 Z", tint(c.body, 0.5))}${mark("M54 26 l-2 6 M57 34 l-3 7 M50 38 l-3 6", c.shade, 1.8)}
      ${shp("M42 58 C32 62 24 74 14 84 L20 87 L16 94 L25 94 L23 101 L34 97 C48 92 60 80 60 68 C58 58 50 55 42 58 Z", c.shade, c.line)}${mark("M20 87 L38 76 M25 94 L42 83 M34 97 L49 86", c.line, 1.6, .6)}
      ${reye(71, 26, 4.8, ORG)}${mark("M62 20 L79 23", c.line, 2.8)}${hook(81, 30, 1.15)}
    </g>
    ${shp("M51 86 L52 101 L61 101 L64 88 Z", tint(c.body, 0.25), c.line, 2.2)}${shp("M65 86 L68 101 L77 101 L78 82 Z", tint(c.body, 0.25), c.line, 2.2)}${feet([56, 72], 101, 108, c.line, 3.8, YEL, 6)}`,

  // Sea Eagle — massive: white head, shoulder and wedge tail, and an enormous yellow bill
  seaeagle: (c) => `
    ${floorShadow(56, 109, 32)}
    <g class="tail-wag">${shp("M38 74 L16 102 L26 105 L30 111 L52 92 Z", WHT, c.line)}${mark("M34 88 L25 104 M42 90 L31 108", "#c9c2b4", 1.6)}</g>
    <g class="breathe">
      ${skin("M62 10 C49 10 40 18 40 31 C40 42 31 47 28 60 C24 77 32 92 47 97 C64 100 80 92 85 76 C89 62 85 52 80 45 C78 40 80 35 80 30 C80 18 73 10 62 10 Z", c.body,
        flat("M80 45 L85 60 C80 54 77 58 75 52 C71 58 67 50 63 55 C59 50 55 55 51 50 C48 53 43 48 36 48 C39 44 40 38 40 31 C40 18 49 10 62 10 C73 10 80 18 80 30 Z", WHT) + mark("M64 66 l1 6 M73 64 l1 6 M60 78 l1 6 M69 78 l1 6 M78 74 l0 6", c.shade, 2.2), c.line)}
      ${shp("M42 50 C30 56 23 70 24 86 L18 100 C38 98 57 88 61 72 C62 58 54 48 42 50 Z", c.shade, c.line)}
      ${shp("M42 50 C33 54 28 62 26 70 L34 66 L38 72 L44 65 L50 69 L53 60 C52 52 48 49 42 50 Z", WHT, c.line, 2)}${mark("M28 82 Q40 87 55 80 M24 92 Q34 95 45 90", c.line, 1.6, .6)}
      ${mark("M48 32 l-3 5 M54 38 l-2 6 M62 41 l0 5", "#c9c2b4", 1.8)}
      ${reye(65, 25, 4.8, YEL)}${mark("M56 19 L73 22", "#8f8674", 2.6)}
      ${flat("M74 18 C90 13 103 22 101 45 C97 37 88 35 74 36 Q78 27 74 18 Z", "#f4b22f")}${mark("M76 17.6 C91 13 103 22 101 45 C97 37 88 35 75 36", INK, 2)}${mark("M70 32 Q82 29 89 33 M82 23 l3 1", "#b8741a", 1.8)}
    </g>
    ${feet([51, 68], 94, 107, c.line, 4.4, "#f4b22f", 7)}`,

  // Red Kite — soaring overhead: long crooked wings with pale windows, deeply forked tail, streaked pale head
  redkite: (c) => { const w = shp("M54 46 C46 34 36 26 26 30 C18 34 12 46 7 62 L14 60 L14 68 L21 64 L23 72 L30 64 C38 62 46 66 54 70 Z", c.body, c.line) +
    flat("M7 62 L14 60 L14 68 L21 64 L23 72 L27 67 C24 60 22 54 20 48 C14 50 10 56 7 62 Z", deepen(c.shade, 0.5)) + flat("M20 47 C26 48 32 54 34 62 L27 66 C24 60 22 54 20 47 Z", WHT) + mark("M32 40 C40 42 48 50 54 56", c.shade, 2.4); return `
    ${floorShadow(60, 111, 14)}
    <g class="tail-wag">${shp("M54 72 L38 107 C47 104 56 98 60 90 C64 98 73 104 82 107 L66 72 Z", tint(c.body, 0.18), c.line)}${mark("M55 84 L46 99 M65 84 L74 99", c.shade, 1.8)}</g>
    ${w}${mirror(w)}
    <g class="breathe">
      ${skin("M60 34 C50 36 47 48 49 60 C51 74 55 82 60 82 C65 82 69 74 71 60 C73 48 70 36 60 34 Z", c.body, mark("M55 54 l0 5 M61 52 l0 5 M66 55 l0 5 M58 64 l0 5 M64 65 l0 5", c.line, 1.8, .7), c.line)}
      <g class="head-tilt">${shp("M50 40 C47 31 47 20 54 14 C62 9 72 13 74 21 C75 28 71 32 70 38 L66 44 L62 40 L58 45 L54 40 Z", "#e6e0d8", c.line, 2.4)}${mark("M54 24 l-1 5 M58 30 l-1 6 M64 32 l0 4", "#9b948c", 1.6)}
      ${reye(65, 21, 4, YEL)}${mark("M59 16.5 L70 17.5", c.line, 2)}${hook(73, 23, 0.8, HORN, YEL)}</g>
    </g>
    ${mark("M56 80 l-1 5 M64 80 l1 5", YEL, 3)}`; },

  // Secretary Bird — a hawk on stilts: quill crest fanned behind the head, orange face, black breeches, two long tail plumes
  secretarybird: (c) => `
    ${floorShadow(58, 109, 24)}
    <g class="tail-wag">${shp("M42 50 C28 58 16 72 9 92 C20 86 34 74 48 62 Z", c.shade, c.line, 2.2)}${mark("M12 86 L17 80", deepen(c.line, 0.4), 4)}</g>
    ${mark("M56 66 L52 86 L56 106 M66 66 L68 86 L66 106", c.line, 6)}${mark("M56 66 L52 86 L56 106 M66 66 L68 86 L66 106", "#eab08c", 3.4)}
    ${mark("M50 109 L56 106 L63 109 M60 109 L66 106 L74 109", c.line, 5.6)}${mark("M50 109 L56 106 L63 109 M60 109 L66 106 L74 109", "#eab08c", 3)}
    ${shp("M46 56 C44 68 47 78 52 82 L58 74 L66 82 C73 76 76 66 74 56 Z", deepen(c.line, 0.55), INK, 2.2)}
    ${mark("M66 20 L48 8 M65 23 L42 15 M65 26 L40 24 M66 30 L42 33 M67 33 L47 41", c.line, 1.8)}${[[47, 8, 30], [41, 15, 15], [39, 24, 0], [41, 33, -12], [46, 42, -30]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="5" ry="2.2" fill="${deepen(c.line, 0.55)}" transform="rotate(${r} ${x} ${y})"/>`).join("")}
    <g class="breathe">
      ${skin("M76 11 C67 11 62 17 63 26 C64 36 60 40 50 44 C40 48 36 56 42 63 C52 71 70 69 77 59 C81 52 78 44 79 36 C82 32 87 28 86 21 C85 14 81 11 76 11 Z", c.body, flat("M79 36 C74 46 66 60 56 67 C66 69 74 64 77 59 C81 52 78 44 79 36 Z", WHT), c.line)}
      ${shp("M54 45 C42 46 34 54 30 64 C42 68 58 66 64 56 C64 49 60 45 54 45 Z", c.shade, c.line, 2.2)}${mark("M40 57 Q50 60 60 54", c.line, 1.6, .7)}
      ${flat("M74 17 C82 14 87 18 86 25 C82 29 76 29 73 24 Z", ORG)}${reye(78, 21, 3.4, "#8a5a34")}${mark("M74 16 L83 16.6", c.line, 1.8)}${hook(86, 22, 0.85, "#8d99a6", ORG)}
    </g>`,

  // Barn Owl — slim and ghostly: white heart-shaped face, dark eyes, speckled white front, long pale legs
  barnowl: (c) => { const w = shp("M41 48 C31 58 30 80 43 100 C50 90 51 70 48 54 Z", c.body, c.line) + mark("M37 66 v1 M42 62 v1 M43 74 v1 M38 78 v1 M43 86 v1", WHT, 2.8) + mark("M36 84 Q42 88 47 84", c.shade, 2); return `
    ${floorShadow(60, 109, 24)}
    ${feet([54, 66], 86, 107, c.line, 3.6, "#e8d3b4")}
    <g class="breathe">
      ${skin("M60 11 C44 10 33 20 34 35 C35 45 40 50 40 60 C40 76 48 92 60 96 C72 92 80 76 80 60 C80 50 85 45 86 35 C87 20 76 10 60 11 Z", c.body,
        flat("M44 54 C50 60 70 60 76 54 C80 72 72 88 60 95 C48 88 40 72 44 54 Z", WHT) + mark("M54 68 v1 M64 66 v1 M58 76 v1 M67 76 v1 M61 84 v1 M53 82 v1", c.shade, 2.6), c.line)}
      ${w}${mirror(w)}
      <g class="head-tilt">${shp("M60 22 C55 14 41 15 39 28 C37 42 48 52 60 59 C72 52 83 42 81 28 C79 15 65 14 60 22 Z", WHT, c.shade, 3)}
      ${flat("M60 24 C58 32 57 38 58 42 L62 42 C63 38 62 32 60 24 Z", c.shade, .4)}${ceye(50, 34, 4.8)}${ceye(70, 34, 4.8)}${shp("M57.4 41 Q60 38.6 62.6 41 Q62.4 46 60 49 Q57.6 46 57.4 41 Z", "#efc7a4", INK, 1.4)}</g>
    </g>`; },

  // Great Horned Owl — broad barrel body, wide-set ear tufts, rusty face discs rimmed dark, white bib, barred front
  greathornedowl: (c) => { const w = shp("M33 50 C23 60 22 82 34 100 C42 90 44 72 42 56 Z", c.shade, c.line) + mark("M27 70 Q34 74 41 70 M28 82 Q34 86 40 81", c.line, 1.8, .6); return `
    ${floorShadow(60, 109, 28)}
    <g class="breathe">
      ${skin("M60 20 C52 20 46 21 42 22 C36 18 30 12 25 9 C25 18 27 25 30 30 C27 38 29 44 31 50 C25 62 27 84 38 97 C44 104 52 106 60 106 C68 106 76 104 82 97 C93 84 95 62 89 50 C91 44 93 38 90 30 C93 25 95 18 95 9 C90 12 84 18 78 22 C74 21 68 20 60 20 Z", c.body,
        flat("M36 60 C48 66 72 66 84 60 C90 78 82 98 60 105 C38 98 30 78 36 60 Z", belly(c)) + mark("M44 74 q4 3 8 0 q4 3 8 0 q4 3 8 0 q4 3 8 0 M43 82 q4 3 8 0 q5 3 9 0 q4 3 9 0 q4 3 8 0 M46 90 q5 3 9 0 q5 3 10 0 q4 3 9 0 M52 98 q4 2 8 0 q4 2 8 0", c.shade, 2.1), c.line)}
      ${flat("M28 14 C31 20 36 23 42 26 L34 31 C30 26 28 20 28 14 Z M92 14 C89 20 84 23 78 26 L86 31 C90 26 92 20 92 14 Z", deepen(c.shade, 0.35))}
      ${flat("M42 58 C50 66 70 66 78 58 C76 68 68 72 60 72 C52 72 44 68 42 58 Z", WHT)}
      ${shp("M60 32 C52 26 36 28 34 42 C33 54 44 62 54 60 L60 54 L66 60 C76 62 87 54 86 42 C84 28 68 26 60 32 Z", tint(c.body, 0.32), deepen(c.shade, 0.35), 2.6)}
      ${reye(47, 44, 7.4)}${reye(73, 44, 7.4)}${mark("M36 34 Q48 33 57 41 M84 34 Q72 33 63 41", WHT, 3.4)}${beak(60, 47, 0.85, HORN, HORN)}
      ${w}${mirror(w)}
    </g>
    ${feet([51, 69], 102, 108, c.line, 4, "#d8c7a6")}`; },

  // Screech Owl — a small puffball on a branch: short tufts, sleepy half-lidded eyes, bark-like streaks
  screechowl: (c) => { const w = shp("M36 58 C28 66 28 82 38 93 C45 86 46 72 44 62 Z", c.shade, c.line) + mark("M34 68 l6 3 M33 76 l6 3", WHT, 2.4, .8); return `
    ${floorShadow(60, 109, 26)}
    ${shp("M10 96 C34 90 78 100 109 91 L110 98 C80 107 40 98 11 104 Z", "#8d7a66", "#4a3d31", 2.2)}${mark("M24 98 q12 -3 22 0 M78 100 q12 1 20 -3", "#4a3d31", 1.4, .6)}
    <g class="tail-wag">${shp("M52 88 L50 107 Q60 111 70 107 L68 88 Z", c.shade, c.line)}${mark("M51 101 Q60 105 69 101", c.line, 1.8, .6)}</g>
    <g class="breathe">
      ${skin("M60 27 C54 27 50 28 47 29 L36 20 C34 28 34 34 35 40 C30 52 28 70 36 84 C42 94 51 97 60 97 C69 97 78 94 84 84 C92 70 90 52 85 40 C86 34 86 28 84 20 L73 29 C70 28 66 27 60 27 Z", c.body,
        mark("M52 70 v9 M60 72 v11 M68 70 v9 M48 80 v7 M56 86 v7 M64 86 v7 M72 80 v7", c.line, 2.6) + mark("M49 74 h6 M57 77 h6 M65 74 h6 M53 89 h6 M61 89 h6", c.line, 1.6), c.line)}
      ${flat("M38 25 L46 32 L40 38 C37 34 37 30 38 25 Z M82 25 L74 32 L80 38 C83 34 83 30 82 25 Z", c.shade)}
      ${flat("M60 42 C52 36 38 39 37 51 C37 62 48 68 60 66 C72 68 83 62 83 51 C82 39 68 36 60 42 Z", tint(c.body, 0.5))}${mark("M41 41 C34 50 38 64 51 67 M79 41 C86 50 82 64 69 67", c.line, 2.4)}
      ${reye(48, 52, 7)}${reye(72, 52, 7)}${flat("M40 51 A8 8 0 0 1 56 51 Z M64 51 A8 8 0 0 1 80 51 Z", c.shade)}${mark("M40 51 H56 M64 51 H80", c.line, 2)}${beak(60, 55, 0.7, "#b8c07a", "#b8c07a")}
      ${w}${mirror(w)}
    </g>
    ${feet([53, 67], 94, 97, c.line, 3.4, "#d8c7a6", 5)}`; },

  // Burrowing Owl — long bare legs at the mouth of its burrow: flat round head, white brows and chin, spotted chest
  burrowingowl: (c) => { const w = shp("M38 47 C28 54 27 70 37 83 C44 76 46 62 44 52 Z", c.shade, c.line) + mark("M34 58 v1 M39 64 v1 M35 70 v1", WHT, 3); return `
    ${shp("M10 108 C14 92 26 88 34 92 C46 88 60 94 64 108 Q36 114 10 108 Z", "#b08d62", "#5e4629", 2.2)}${flat("M18 108 C19 98 28 95 36 97 C46 97 52 102 53 108 Q36 111 18 108 Z", "#3b2c1c")}
    ${floorShadow(70, 109, 22)}
    ${feet([54, 68], 78, 107, c.line, 3.8, "#e6cfa0", 7)}
    <g class="breathe">
      ${skin("M60 13 C44 12 34 20 34 32 C34 40 38 44 36 52 C34 70 44 86 60 87 C76 86 86 70 84 52 C82 44 86 40 86 32 C86 20 76 12 60 13 Z", c.body,
        flat("M42 58 C50 63 70 63 78 58 C80 72 72 84 60 85 C48 84 40 72 42 58 Z", belly(c)) + mark("M47 68 h6 M57 70 h6 M67 68 h6 M51 76 h6 M63 76 h6", c.shade, 2.6) + mark("M44 18 v1 M52 16 v1 M60 18 v1 M68 16 v1 M76 18 v1", tint(c.body, 0.7), 2.6), c.line)}
      ${w}${mirror(w)}
      <g class="head-tilt">${flat("M60 28 C52 22 40 25 40 35 C40 45 50 50 60 48 C70 50 80 45 80 35 C80 25 68 22 60 28 Z", tint(c.body, 0.55))}
      ${flat("M44 47 C50 52 70 52 76 47 C74 56 68 58 60 58 C52 58 46 56 44 47 Z", WHT)}${mark("M45 57 Q60 65 75 57", deepen(c.shade, 0.3), 3)}
      ${reye(49, 36, 6.4)}${reye(71, 36, 6.4)}${mark("M39 28 Q50 24 58 33 M81 28 Q70 24 62 33", WHT, 4)}${beak(60, 39, 0.75, "#d6c48a", "#d6c48a")}</g>
    </g>`; },

  // Eagle Owl — the giant, wings arched in threat: long swept tufts, blazing orange eyes, black-streaked chest
  eagleowl: (c) => { const w = shp("M46 56 C36 40 22 34 8 40 L12 48 L6 54 L13 60 L8 69 L17 73 L15 82 L25 84 L27 92 C38 92 46 86 50 78 Z", c.shade, c.line) + mark("M12 48 L28 54 M13 60 L29 63 M17 73 L31 71 M25 84 L36 78", c.line, 1.8, .6) + mark("M22 45 Q30 58 32 82", tint(c.body, 0.4), 2.4, .7); return `
    ${floorShadow(60, 109, 30)}
    ${w}${mirror(w)}
    <g class="breathe">
      ${skin("M60 21 C54 21 49 22 45 24 C40 17 32 11 24 9 C26 18 29 25 34 31 C31 39 32 46 36 52 C33 66 34 86 42 97 C48 104 54 105 60 105 C66 105 72 104 78 97 C86 86 87 66 84 52 C88 46 89 39 86 31 C91 25 94 18 96 9 C88 11 80 17 75 24 C71 22 66 21 60 21 Z", c.body,
        flat("M42 62 C50 68 70 68 78 62 C82 80 76 98 60 104 C44 98 38 80 42 62 Z", tint(c.body, 0.42)) + mark("M48 70 v8 M56 74 v9 M64 74 v9 M72 70 v8 M51 85 v8 M60 90 v9 M69 85 v8", c.line, 3), c.line)}
      ${flat("M27 12 C34 14 40 20 45 27 L37 33 C32 27 29 20 27 12 Z M93 12 C86 14 80 20 75 27 L83 33 C88 27 91 20 93 12 Z", deepen(c.line, 0.3))}
      ${shp("M60 36 C54 29 38 30 37 44 C37 56 48 64 60 61 C72 64 83 56 83 44 C82 30 66 29 60 36 Z", tint(c.body, 0.45), c.line, 2.2)}${flat("M50 60 Q60 72 70 60 Q60 66 50 60 Z", WHT)}
      ${reye(48, 45, 7.8, "#ff8a1f")}${reye(72, 45, 7.8, "#ff8a1f")}${mark("M37 35 L57 41 M83 35 L63 41", c.line, 3.2)}${beak(60, 48, 0.9)}
    </g>
    ${feet([51, 69], 101, 107, c.line, 4.2, tint(c.body, 0.45))}`; },

  // Harpy Eagle — front view: split fan crest, pale grey head, black chest band, white belly, barred legs, giant talons
  harpyeagle: (c) => { const w = shp("M37 46 C22 52 18 74 28 98 C38 92 46 76 46 56 Z", c.shade, c.line) + mark("M22 70 Q32 75 43 69 M24 82 Q32 86 40 80", c.line, 1.8, .6); return `
    ${floorShadow(60, 109, 32)}
    <g class="tail-wag">${shp("M48 78 L45 105 Q60 109 75 105 L72 78 Z", c.shade, c.line)}${mark("M47 96 Q60 100 73 96", c.line, 2.6, .7)}</g>
    <g class="breathe">
      ${shp("M50 26 C44 20 38 14 32 7 C32 14 34 19 36 22 L27 19 C31 28 37 34 45 37 Z M70 26 C76 20 82 14 88 7 C88 14 86 19 84 22 L93 19 C89 28 83 34 75 37 Z", c.shade, c.line, 2.2)}
      ${skin("M60 40 C44 40 33 46 31 60 C29 78 38 96 60 97 C82 96 91 78 89 60 C87 46 76 40 60 40 Z", WHT, flat("M32 56 C36 44 46 40 60 40 C74 40 84 44 88 56 C80 66 70 68 60 68 C50 68 40 66 32 56 Z", deepen(c.shade, 0.35)), c.line)}
      ${w}${mirror(w)}
      ${shp("M46 78 C44 90 46 98 50 102 L57 102 C60 94 60 86 58 78 Z M74 78 C76 90 74 98 70 102 L63 102 C60 94 60 86 62 78 Z", WHT, c.line, 2.2)}${mark("M48 85 h9 M48 91 h9 M50 97 h7 M63 85 h9 M63 91 h9 M63 97 h7", c.shade, 2)}
      <g class="head-tilt">${shp("M60 14 C48 13 40 21 40 32 C40 40 44 46 48 51 L53 48 L56 54 L60 50 L64 54 L67 48 L72 51 C76 46 80 40 80 32 C80 21 72 13 60 14 Z", tint(c.body, 0.68), c.line, 2.4)}
      ${flat("M52 15 Q60 24 68 15 Q60 12 52 15 Z", c.shade)}${reye(51, 31, 4.8)}${reye(69, 31, 4.8)}${mark("M44 26 L57 29 M76 26 L63 29", c.line, 2.6)}${beak(60, 33, 1.15, "#3b4048", "#6c747f")}</g>
    </g>
    ${feet([52, 68], 101, 108, c.line, 4.8, YEL, 7.5)}`; },

  // Bateleur — hooded acrobat eagle: puffed cowl, scarlet face and feet, pale wing panel, hardly any tail
  bateleur: (c) => `
    ${floorShadow(60, 109, 28)}
    <g class="tail-wag">${shp("M42 82 L32 97 L46 101 L56 90 Z", "#b5552f", c.line)}</g>
    <g class="breathe">
      ${skin("M66 11 C54 10 45 16 43 26 L38 28 L42 33 L37 37 L42 41 C36 48 32 58 33 69 C35 85 46 95 60 95 C76 94 87 82 87 66 C87 56 84 50 81 45 C82 40 84 36 84 30 C84 18 77 11 66 11 Z", c.body,
        flat("M81 45 C86 54 88 66 84 76 C80 88 70 94 60 94 C70 84 72 66 68 52 Z", c.shade) + mark("M50 18 q-3 5 -3 10 M54 26 q-3 5 -2 11 M48 38 q-1 5 1 9", tint(c.body, 0.22), 2), c.line)}
      ${shp("M46 50 C34 56 26 74 24 101 C42 96 62 86 66 68 C66 56 58 47 46 50 Z", tint(c.body, 0.62), c.line)}${flat("M46 51 C38 55 32 64 29 75 C40 78 54 74 65 65 C64 55 56 48 46 51 Z", c.shade)}${mark("M36 82 L28 97 M46 80 L38 94 M55 76 L49 89", c.line, 1.8, .7)}
      ${flat("M66 22 C74 17 82 20 84 27 L83 36 C76 40 69 37 66 31 Z", "#ee4a34")}${reye(74, 28, 4.6, "#7a4526")}${mark("M66 22 L82 23.4", c.line, 2.4)}${hook(84, 31, 1.15, "#454b55", "#ee4a34")}
    </g>
    ${feet([54, 68], 92, 107, "#7a1d14", 4, "#ee4a34")}`,
};

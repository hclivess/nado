// frogs2.js — BESPOKE hand-drawn SVG art for the FROGS & TOADS batch (NADO Pets).
// Every species has its own pose and its own field marks: perched, squatting, leaping, singing, clinging, flat from above.
// Bodies are unions of rounded parts drawn outline first, so head, eye domes and body share one contour.
// viewBox 0 0 120 120, all paint within 6..114, feet on y 104..107. The coat carries the main colour; fixed accents are
// only the true markings: red eyes, orange feet, blue flanks, fire belly, gold irises.
import { INK, floorShadow, belly, tint, deepen, tube, mirror, lum } from "../pets-draw.js";

const RED = "#e0453d", ORANGE = "#f28a2e", BLUE = "#4a7fd0", GOLD = "#f2c14e", CREAM = "#fbf3de", ROSE = "#f0788c";
const f1 = (n) => +n.toFixed(1);

const P = (d) => `<path d="${d}"/>`;
const E = (x, y, rx, ry = rx) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
const shape = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}" stroke-linejoin="round"/>`;
const ln = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const dot = (x, y, r, fill, o = 1) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const dots = (list, fill, o = 1) => `<g fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}>${list.map(([x, y, rx, ry]) => E(x, y, rx, ry)).join("")}</g>`;
// several parts under ONE outline: the outline of all of them first, then all the fills over it
const union = (parts, fill, line, w = 2.4) => `<g fill="${line}" stroke="${line}" stroke-width="${f1(w * 2)}" stroke-linejoin="round">${parts}</g><g fill="${fill}">${parts}</g>`;
// a limb ending in a foot: toes run from the ankle [ax, ay] to each tip, with a round pad on the tip
const limb = (d, [ax, ay], tips, fill, line, w = 8, pad = 2.6, toe = fill) => {
  const t = tips.map(([x, y]) => `M${ax} ${ay}L${x} ${y}`).join(""), dots = tips.map(([x, y]) => `M${x} ${y}h0`).join("");
  const st = (p, col, sw) => `<path d="${p}" stroke="${col}" stroke-width="${f1(sw)}"/>`;
  return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${st(d, line, w + 4.4)}${st(t, line, 7.4)}${st(dots, line, pad * 2 + 4.4)}${st(t, toe, 3.2)}${st(d, fill, w)}${st(dots, toe, pad * 2)}</g>`;
};
// a frog's eye: coloured iris, dark ring, pupil (px, py = pupil radii as a share of the iris)
const fe = (x, y, r, iris = GOLD, px = .72, py = .72) => `<g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="${iris}" stroke="${INK}" stroke-width="1.6"/><ellipse cx="${x}" cy="${y}" rx="${f1(r * px)}" ry="${f1(r * py)}" fill="${INK}"/><circle cx="${f1(x - r * .3)}" cy="${f1(y - r * .35)}" r="${f1(r * .28)}" fill="#fff"/></g>`;
const ink = (c) => lum(c.body) < .36 ? "#eef1f4" : INK;
const cheeks = (x1, x2, y, r = 3) => dot(x1, y, r, ROSE, .5) + dot(x2, y, r, ROSE, .5);
const nostrils = (x, y, col, g = 3) => dot(x - g, y, 1, col, .8) + dot(x + g, y, 1, col, .8);
const twig = (d, w = 7) => tube(d, "#8a6a45", "#4f3a24", w);

export const ART_FROGS2 = {
  // ── Red-eyed Tree Frog — perched upright: huge red eyes with slit pupils, blue flanks barred with yellow, orange feet
  redeyedtreefrog: (c) => { const arm = limb("M42 66 Q32 82 41 98", [41, 98], [[33, 104], [41, 105.4], [49, 104]], c.body, c.line, 6.4, 2.8, ORANGE);
    const leg = limb("M25 96 V99", [25, 100], [[11, 102], [15, 106], [25, 106]], c.body, c.line, 5, 2.8, ORANGE) + shape("M44 74 Q22 62 15 80 Q13 98 32 101 Q46 100 48 88 Z", c.body, c.line, 2.4) + ln("M22 84 Q28 94 40 95", c.line, 1.8, .6); return `
    ${floorShadow(60, 107, 40)}
    ${leg}${mirror(leg)}
    <g class="breathe">
      ${shape("M38 54 Q36 84 46 98 Q60 104 74 98 Q84 84 82 54 Z", BLUE, c.line, 2.4)}
      ${ln("M41 66 L47 68 M41 75 L47 76 M43 84 L49 84 M79 66 L73 68 M79 75 L73 76 M77 84 L71 84", GOLD, 2.8)}
      <path d="M48 56 Q46 84 54 97 Q60 99 66 97 Q74 84 72 56 Z" fill="${belly(c)}"/>
      ${arm}${mirror(arm)}
    </g>
    <g class="head-tilt">
      ${union(P("M22 48 Q28 24 60 22 Q92 24 98 48 Q94 68 60 69 Q26 68 22 48 Z") + E(33, 32, 15) + E(87, 32, 15), c.body, c.line)}
      <path d="M26 53 Q40 66 60 66 Q80 66 94 53 Q88 67 60 67.6 Q32 67 26 53 Z" fill="${belly(c)}"/>
      ${fe(32, 32, 11.4, RED, .22, .74)}${fe(88, 32, 11.4, RED, .22, .74)}
      ${nostrils(60, 43, c.line)}${ln("M34 53 Q60 65 86 53", ink(c), 2.2)}
    </g>`; },

  // ── Tomato Frog — inflated smooth ball with a blunt little face, stubby hands and a pale throat
  tomatofrog: (c) => { const leg = shape("M36 88 Q14 80 11 96 Q12 107 30 106 L46 104 Z", c.body, c.line, 2.4) + ln("M14 100 q5 3 10 2", c.line, 1.6, .6); return `
    ${floorShadow(60, 107, 42)}
    ${leg}${mirror(leg)}
    <g class="breathe">
      ${shape("M60 14 Q74 13 84 20 Q106 34 107 64 Q107 104 60 105 Q13 104 13 64 Q14 34 36 20 Q46 13 60 14 Z", c.body, c.line, 2.6)}
      <path d="M16 74 Q24 95 60 96 Q96 95 104 74 Q102 103 60 103.6 Q18 103 16 74 Z" fill="${c.shade}" opacity=".7"/>
      <path d="M32 62 Q60 78 88 62 Q92 95 60 96 Q28 95 32 62 Z" fill="${belly(c)}"/>
      ${ln("M27 30 Q20 40 19 52", "#fff", 4, .4)}
    </g>
    <g class="head-tilt">
      ${ln("M27 42 Q24 54 32 62 M93 42 Q96 54 88 62", c.shade, 2.4)}
      ${fe(40, 40, 8.6, GOLD)}${fe(80, 40, 8.6, GOLD)}
      ${nostrils(60, 48, c.line)}${ln("M36 57 Q60 71 84 57", ink(c), 2.4)}${cheeks(31, 89, 53, 3.4)}
    </g>
    ${limb("M40 90 Q36 96 42 100", [42, 100], [[35, 104], [42, 105.4], [49, 104]], c.body, c.line, 7, 2)}${limb("M80 90 Q84 96 78 100", [78, 100], [[85, 104], [78, 105.4], [71, 104]], c.body, c.line, 7, 2)}`; },

  // ── Pacman Frog — as wide as it is round: the open mouth spans the whole head, soft horns over the eyes, dark blotches
  pacmanfrog: (c) => { const D = deepen(c.shade, .22); return `
    ${floorShadow(60, 107, 44)}
    <g class="breathe">
      ${shape("M10 78 Q8 104 32 106 H88 Q112 104 110 78 Q100 62 60 62 Q20 62 10 78 Z", belly(c), c.line, 2.6)}
      ${shape("M10 80 Q7 104 24 106 Q36 105 33 92 Q28 80 10 80 Z M110 80 Q113 104 96 106 Q84 105 87 92 Q92 80 110 80 Z", c.body, c.line, 2.4)}
      ${dots([[19, 92, 4.6, 5.6], [101, 92, 4.6, 5.6]], D)}
    </g>
    <g class="head-tilt">
      ${shape("M12 62 Q14 92 60 93 Q106 92 108 62 Q90 50 60 50 Q30 50 12 62 Z", CREAM, c.line, 2.6)}
      <path d="M17 62 Q20 85 60 86 Q100 85 103 62 Z" fill="#8f2f3f"/>
      <ellipse cx="60" cy="81" rx="24" ry="9.6" fill="${ROSE}"/>${ln("M60 74 V84", "#c94f66", 1.8)}
      ${shape("M11 63 Q8 44 23 34 Q23 25 27 16 Q35 21 41 28 Q60 23 79 28 Q85 21 93 16 Q97 25 97 34 Q112 44 109 63 Q88 70 60 70 Q32 70 11 63 Z", c.body, c.line, 2.6)}
      ${dots([[60, 31, 7, 4.6], [49, 45, 4.6, 3.6], [71, 45, 4.6, 3.6], [19, 50, 4.4, 6], [101, 50, 4.4, 6], [60, 58, 5.6, 3.4]], D)}
      ${fe(33, 37, 8.4, GOLD)}${fe(87, 37, 8.4, GOLD)}${ln("M23.6 32 Q32 24 43 32 M96.4 32 Q88 24 77 32", c.line, 2.8)}
      ${nostrils(60, 50, c.line)}
    </g>
    ${limb("M38 96 L40 100", [40, 100], [[32, 104], [40, 105.6], [48, 104]], c.body, c.line, 7, 1.8)}${limb("M82 96 L80 100", [80, 100], [[88, 104], [80, 105.6], [72, 104]], c.body, c.line, 7, 1.8)}`; },

  // ── Glass Frog — pressed against a window: see-through belly with the heart, liver and gut showing, eyes on top of the head
  glassfrog: (c) => { const L = belly(c);
    const arm = limb("M42 58 Q26 62 21 50", [21, 50], [[12, 46], [17, 39], [26, 40]], c.body, c.line, 6.4, 3.2);
    const leg = limb("M44 86 Q16 72 20 90 Q24 100 27 100", [27, 100], [[14, 100], [19, 106], [30, 106]], c.body, c.line, 7, 3.2); return `
    ${floorShadow(60, 107, 40)}
    ${leg}${mirror(leg)}${arm}${mirror(arm)}
    <g class="breathe">
      ${shape("M40 50 Q32 76 42 94 Q50 102 60 102 Q70 102 78 94 Q88 76 80 50 Z", c.body, c.line, 2.5)}
      <path d="M45 54 Q39 77 47 91 Q53 97 60 97 Q67 97 73 91 Q81 77 75 54 Z" fill="${tint(c.body, .86)}"/>
      <path d="M60 78 Q50 74 51 68 Q53 63 60 67 Q67 63 69 68 Q70 74 60 78 Z" fill="${RED}"/>
      <path d="M50 82 Q60 78 70 82 Q71 88 60 88 Q49 88 50 82 Z" fill="#c98a5c" opacity=".7"/>
      ${ln("M53 92 Q60 88 67 92 M60 78 V82", "#c98a5c", 1.8, .7)}${ln("M49 62 Q45 76 49 86", "#fff", 2.4, .9)}
    </g>
    <g class="head-tilt">
      ${union(P("M29 44 Q32 26 60 25 Q88 26 91 44 Q88 62 60 63 Q32 62 29 44 Z") + E(43, 24, 12.4) + E(77, 24, 12.4), c.body, c.line)}
      <path d="M33 48 Q44 57 60 57 Q76 57 87 48 Q84 61 60 61.6 Q36 61 33 48 Z" fill="${L}"/>
      ${dots([[60, 30, 1.6, 1.6], [53, 36, 1.4, 1.4], [67, 36, 1.4, 1.4], [35, 40, 1.4, 1.4], [85, 40, 1.4, 1.4]], L)}
      ${fe(43, 23.6, 9, GOLD, .6, .7)}${fe(77, 23.6, 9, GOLD, .6, .7)}
      ${nostrils(60, 43, c.line, 2.6)}${ln("M42 48.6 Q60 58 78 48.6", ink(c), 2.2)}${cheeks(37, 83, 45, 2.8)}
    </g>`; },

  // ── Goliath Frog — the giant: broad head carried high, long muscular body and a tremendous folded thigh with webbed feet
  goliathfrog: (c) => { const L = belly(c); return `
    ${floorShadow(60, 107, 48)}
    ${limb("M34 72 Q24 88 26 100", [26, 100], [[15, 105], [23, 106], [31, 106]], c.shade, c.line, 9, 1.8)}
    <g class="breathe">
      ${shape("M26 50 Q56 26 84 50 Q108 66 108 88 Q106 104 84 104 L46 102 Q28 92 26 50 Z", c.body, c.line, 2.6)}
      <path d="M32 64 Q34 92 48 99.6 L66 100.6 Q52 86 54 66 Z" fill="${L}"/>
      ${dots([[74, 52, 3, 2.4], [86, 60, 3.4, 2.6], [68, 62, 2.6, 2], [96, 70, 2.6, 2.2], [80, 68, 2.4, 2]], c.shade)}
    </g>
    ${shape("M60 88 Q64 66 86 66 Q111 70 110 92 Q108 100 96 100 H78 Q60 101 60 88 Z", c.body, c.line, 2.6)}
    ${ln("M70 86 Q78 74 92 76", c.shade, 3.4)}
    ${shape("M100 94 Q112 98 106 105 L70 106.4 Q58 107 54 104 L60 100.6 L52 99 Q56 94 68 96 L88 97 Z", c.body, c.line, 2.4)}${ln("M72 101 L60 100.6 M76 99.6 L64 97.4", c.line, 1.5, .7)}
    ${limb("M50 74 Q56 90 44 100", [44, 100], [[34, 105], [43, 106], [51, 105]], c.body, c.line, 10, 1.8)}
    <g class="head-tilt">
      ${union(P("M8 48 Q10 26 42 25 Q74 26 76 48 Q74 71 42 72 Q10 71 8 48 Z") + E(22, 25, 11.6) + E(62, 25, 11.6), c.body, c.line, 2.6)}
      <path d="M10.6 53 Q24 64 42 64 Q60 64 73.4 53 Q70 69 42 69.6 Q14 69 10.6 53 Z" fill="${L}"/>
      ${fe(22, 25, 8, GOLD)}${fe(62, 25, 8, GOLD)}
      ${nostrils(42, 40, c.line, 4)}${ln("M15 52 Q42 68 69 52", ink(c), 2.4)}
    </g>`; },

  // ── African Bullfrog — barrel of a frog holding its ground: ridged back, heavy yellow jaw, two fangs poking up from the lip
  africanbullfrog: (c) => { const arm = limb("M30 80 Q18 90 31 99", [32, 99], [[24, 104.6], [33, 105.6], [41, 104.6]], c.body, c.line, 9.4, 2); return `
    ${floorShadow(60, 107, 45)}
    <g class="breathe">
      ${shape("M60 26 Q100 26 109 66 Q115 98 96 105 H24 Q5 98 11 66 Q20 26 60 26 Z", c.body, c.line, 2.6)}
      ${ln("M16 60 Q12 74 15 86 M23 50 Q20 58 20 64 M104 60 Q108 74 105 86 M97 50 Q100 58 100 64", c.shade, 3.6)}
      ${ln("M10.6 82 Q20 104 34 104 M109.4 82 Q100 104 86 104", c.line, 2, .5)}
      <path d="M32 74 Q30 103 46 103.6 H74 Q90 103 88 74 Z" fill="#f4dc84"/>
      ${ln("M40 92 Q60 99 80 92", "#d9b64e", 2)}
    </g>
    ${arm}${mirror(arm)}
    <g class="head-tilt">
      ${union(P("M17 56 Q20 24 60 23 Q100 24 103 56 Q102 85 60 86 Q18 85 17 56 Z") + E(37, 25, 11) + E(83, 25, 11), c.body, c.line, 2.6)}
      ${ln("M54 27 Q52 34 54 41 M66 27 Q68 34 66 41 M60 26 V38", c.shade, 2.8)}
      <path d="M19 61 Q38 52 60 58 Q82 52 101 61 Q98 83 60 83.6 Q22 83 19 61 Z" fill="#f4dc84"/>
      ${ln("M20 61 Q38 53 60 59 Q82 53 100 61", INK, 2.6)}
      ${shape("M43 57 L46.4 47.6 L50.4 57.4 Z M77 57 L73.6 47.6 L69.6 57.4 Z", "#fff", INK, 1.4)}
      ${fe(37, 26, 7.8, GOLD)}${fe(83, 26, 7.8, GOLD)}${ln("M27 19 Q37 15 46 23 M93 19 Q83 15 74 23", c.line, 3)}
      ${nostrils(60, 46, c.line, 4)}
    </g>`; },

  // ── Darwin's Frog — a dead leaf with legs: long pointed nose, leaf veins on the back, slim limbs, one froglet riding along
  darwinsfrog: (c) => { const L = belly(c); return `
    ${floorShadow(62, 107, 42)}
    ${limb("M46 74 Q36 88 40 100", [40, 100], [[29, 104.6], [37, 106], [45, 105]], c.shade, c.line, 5.4, 1.8)}
    ${limb("M92 78 Q112 80 104 92 L92 100", [92, 100], [[80, 105], [88, 106], [99, 105.4]], c.shade, c.line, 6.4, 1.8)}
    <g class="breathe">
      ${shape("M36 46 Q60 34 84 54 Q100 68 109 84 Q96 90 78 90 Q54 90 44 76 Z", c.body, c.line, 2.5)}
      <path d="M44 72 Q58 86 84 88.6 Q64 90 52 84 Q46 80 44 72 Z" fill="${L}"/>
      ${ln("M50 50 Q78 56 100 80 M66 53 L64 64 M76 59 L74 72 M86 66 L85 78 M70 54 L80 53 M80 61 L90 62", c.shade, 2.4)}
    </g>
    ${shape("M62 82 Q66 66 82 68 Q96 74 92 88 Q82 96 70 94 Z", c.body, c.line, 2.4)}
    ${limb("M88 90 Q80 100 72 100", [72, 100], [[59, 103], [63, 106.2], [73, 106]], c.body, c.line, 5.4, 1.8)}
    ${limb("M56 78 Q60 92 54 99", [54, 99], [[44, 103], [51, 106], [58, 105]], c.body, c.line, 5.4, 1.8)}
    <g class="head-tilt">
      ${union(P("M7 45 Q22 42 28 32 Q44 20 60 34 Q72 50 58 68 Q44 78 30 66 Q20 56 7 45 Z") + E(43, 29, 10.6), c.body, c.line, 2.5)}
      <path d="M17 52 Q36 62 60 58 Q56 72 44 72 Q30 69 17 52 Z" fill="${L}"/>
      ${fe(42, 32, 8.6, GOLD)}${dot(17, 45, 1.2, c.line)}
      ${ln("M16 50 Q36 61 55 53", ink(c), 2.2)}${dot(54, 47, 3, ROSE, .5)}
    </g>
    ${union(E(83, 43, 11, 8.6) + E(76.6, 36, 4.8) + E(88.6, 36, 4.8), c.shade, c.line, 2.2)}
    ${fe(76.6, 36, 3.4, GOLD)}${fe(88.6, 36, 3.4, GOLD)}${ln("M77 45 Q82.6 49 88 45", ink(c), 1.6)}`; },

  // ── Surinam Toad — seen from above as it floats: flat square body, triangular head, star-tipped fingers, eggs sunk in the back
  surinamtoad: (c) => { const D = c.shade, star = (x, y) => [[-9, -1], [-6, -8], [1, -9.6], [7, -6]].map(([a, b]) => `M${x} ${y} l${a} ${b} m0 0 l${f1(a * .3 - b * .16)} ${f1(b * .3 + a * .16)} m${f1(-a * .3 + b * .16)} ${f1(-b * .3 - a * .16)} l${f1(a * .3 + b * .16)} ${f1(b * .3 - a * .16)}`).join("");
    const arm = tube("M40 56 Q26 60 18 46", D, c.line, 7) + ln(star(18, 45), c.line, 4.6) + ln(star(18, 45), D, 1.8);
    const leg = shape("M40 82 Q20 70 10 80 Q8 88 15 93 L6 99 L12 102 L9 110 L18 107.6 L22 113 L28 106 L35 108 Q33 100 28 97 Q38 100 46 96 Z", D, c.line, 2.4) + ln("M17 94 L12 102 M20 96 L18 107.6 M24 97 L28 106 M16 84 Q26 84 36 91", c.line, 1.6, .55); return `
    <g class="tail-wag">${leg}</g><g class="tail-wag">${mirror(leg)}</g>${arm}${mirror(arm)}
    <g class="breathe">
      ${shape("M38 48 Q24 56 23 74 Q23 94 38 103 Q48 108 60 108 Q72 108 82 103 Q97 94 97 74 Q96 56 82 48 Z", c.body, c.line, 2.6)}
      <path d="M36 64 Q30 80 38 94 Q48 102 60 102 Q72 102 82 94 Q90 80 84 64 Q60 54 36 64 Z" fill="${D}" opacity=".6"/>
      ${[[45, 67], [60, 65], [75, 67], [38, 79], [52.6, 78], [67.4, 78], [82, 79], [45, 91], [60, 91], [75, 91]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5.4" fill="${tint(c.body, .55)}" stroke="${c.line}" stroke-width="1.6"/>${dot(x - 1.8, y, 1.1, INK)}${dot(x + 1.8, y, 1.1, INK)}`).join("")}
    </g>
    <g class="head-tilt">
      ${shape("M60 7 Q65 7 68 12 Q74 26 93 42 L97 48 L90 48 L90 54 L84 51 Q74 58 60 58 Q46 58 36 51 L30 54 L30 48 L23 48 L27 42 Q46 26 52 12 Q55 7 60 7 Z", c.body, c.line, 2.6)}
      ${dots([[60, 24, 2.4, 3], [40, 45, 2, 1.8], [80, 45, 2, 1.8]], D, .8)}
      ${fe(49, 32, 5.8, GOLD)}${fe(71, 32, 5.8, GOLD)}${dot(57, 12.6, 1.2, c.line)}${dot(63, 12.6, 1.2, c.line)}
      ${ln("M40 45 Q60 55 80 45", ink(c), 2.4)}${cheeks(38, 82, 40, 2.8)}
    </g>`; },

  // ── Cane Toad — sitting tall and warty: bony brows, a big poison gland bulging behind each eye, pale speckled belly
  canetoad: (c) => { const D = deepen(c.shade, .12);
    const leg = shape("M42 80 Q16 68 11 88 Q9 102 24 106 L46 105 Z", c.body, c.line, 2.5) + dots([[22, 84, 3.4, 3], [30, 80, 2.6, 2.4], [18, 93, 2.6, 2.6]], D) + ln("M22 98 Q30 102 40 100", c.line, 1.8, .6);
    const arm = limb("M36 70 Q30 88 40 99", [40, 99], [[31, 104.6], [39, 106], [48, 105]], c.body, c.line, 9, 1.8); return `
    ${floorShadow(60, 107, 44)}
    ${leg}${mirror(leg)}
    <g class="breathe">
      ${shape("M34 52 Q26 84 40 101 Q60 107 80 101 Q94 84 86 52 Z", c.body, c.line, 2.5)}
      <path d="M43 62 Q38 86 48 100 Q60 103 72 100 Q82 86 77 62 Z" fill="${belly(c)}"/>
      ${dots([[52, 80, 1.8, 1.6], [66, 84, 2, 1.8], [58, 92, 1.8, 1.6], [70, 74, 1.6, 1.5], [49, 90, 1.4, 1.4], [60, 74, 1.4, 1.3]], c.shade)}
    </g>
    ${arm}${mirror(arm)}
    <g class="head-tilt">
      ${shape("M30 36 Q12 38 14 54 Q18 66 32 62 Z M90 36 Q108 38 106 54 Q102 66 88 62 Z", c.shade, c.line, 2.4)}
      ${dots([[21, 47, 1.6, 1.6], [25, 54, 1.6, 1.6], [20, 55, 1.2, 1.2], [99, 47, 1.6, 1.6], [95, 54, 1.6, 1.6], [100, 55, 1.2, 1.2]], c.line, .6)}
      ${shape("M26 44 Q24 24 40 19 Q50 17 55 25 H65 Q70 17 80 19 Q96 24 94 44 Q93 70 60 71 Q27 70 26 44 Z", c.body, c.line, 2.6)}
      <path d="M29 53 Q42 61 60 61 Q78 61 91 53 Q87 68 60 68.6 Q33 68 29 53 Z" fill="${belly(c)}"/>
      ${fe(41, 35, 7.4, GOLD, .8, .6)}${fe(79, 35, 7.4, GOLD, .8, .6)}
      ${ln("M31 30 Q40 22 51 32 M89 30 Q80 22 69 32", c.line, 3.4)}
      ${dots([[60, 32, 2, 1.8], [56, 39, 1.6, 1.5], [64, 39, 1.6, 1.5]], D)}${nostrils(60, 46, c.line)}
      ${ln("M34 53 Q60 65 86 53", ink(c), 2.4)}
    </g>`; },

  // ── Wood Frog — alert on the forest floor: black robber's mask through the eyes, white lip line, folded back ridge
  woodfrog: (c) => { const L = belly(c), M = deepen(c.line, .45); return `
    ${floorShadow(60, 107, 46)}
    ${limb("M82 72 Q74 88 80 99", [80, 99], [[70, 104.6], [78, 106], [88, 105]], c.shade, c.line, 6.4, 1.8)}
    <g class="breathe">
      ${shape("M84 48 Q60 32 38 52 Q14 72 11 90 Q14 102 34 102 L72 100 Q90 86 90 58 Z", c.body, c.line, 2.5)}
      <path d="M88 62 Q86 86 70 97.6 L52 99 Q66 84 68 64 Z" fill="${L}"/>
      ${ln("M68 44 Q38 54 20 84", tint(c.body, .45), 3.2)}
    </g>
    ${shape("M58 90 Q56 70 36 68 Q12 72 10 92 Q12 101 24 101 H42 Q56 101 58 90 Z", c.body, c.line, 2.5)}
    ${ln("M22 84 Q30 78 42 82 M22 92 Q30 88 38 90", M, 3.4, .8)}
    ${limb("M20 100 H46", [46, 101], [[59, 101], [57, 105.6], [48, 106]], c.body, c.line, 5, 1.8)}
    ${limb("M68 74 Q62 92 68 100", [68, 100], [[59, 104.6], [67, 106], [76, 105]], c.body, c.line, 7, 1.8)}
    <g class="head-tilt">
      ${union(P("M46 46 Q50 25 78 24 Q106 25 110 46 Q106 66 78 67 Q50 66 46 46 Z") + E(62, 25, 10.6) + E(94, 25, 10.6), c.body, c.line, 2.5)}
      <path d="M48 42 Q50 28 62 27 Q72 28 76 38 H80 Q84 28 94 27 Q106 28 108 42 Q109 49 104 51 Q92 44 78 44 Q64 44 52 51 Q47 49 48 42 Z" fill="${M}"/>
      <path d="M49.6 51 Q64 45.6 78 45.6 Q92 45.6 106.4 51 Q100 64 78 64.4 Q56 64 49.6 51 Z" fill="${L}"/>
      ${fe(62, 28, 8, GOLD)}${fe(94, 28, 8, GOLD)}
      ${nostrils(78, 40, L, 2.8)}${ln("M58 51.6 Q78 60 98 51.6", INK, 2.2)}
    </g>`; },

  // ── Leopard Frog — caught in the leap: long hind legs trailing, arms reaching, big ringed spots down the back
  leopardfrog: (c) => { const L = belly(c), R = tint(c.body, .55), D = deepen(c.line, .3); return `
    ${floorShadow(44, 107, 30)}
    <g class="tail-wag">${limb("M46 76 Q22 66 24 82 Q26 90 14 96", [14, 96], [[9, 103], [15, 106], [23, 104]], c.shade, c.line, 7, 2)}</g>
    ${limb("M84 66 Q98 72 104 66", [104, 66], [[111, 62], [111.4, 69], [106, 74]], c.shade, c.line, 6, 1.8)}
    <g class="breathe">
      ${shape("M66 34 Q46 44 34 66 Q28 80 38 88 Q56 92 76 78 Q92 68 94 52 Z", c.body, c.line, 2.5)}
      <path d="M92 58 Q86 72 68 80 Q54 88 42 87 Q62 78 72 62 Z" fill="${L}"/>
      ${[[56, 50, 6, 5], [43, 64, 5.6, 5], [59, 65, 5, 4.4], [47, 79, 4.4, 3.8]].map(([x, y, a, b]) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${D}" stroke="${R}" stroke-width="2"/>`).join("")}
    </g>
    ${shape("M34 78 Q36 64 52 70 Q64 78 56 88 Q50 96 40 94 Q31 90 34 78 Z", c.body, c.line, 2.4)}
    <ellipse cx="46" cy="81" rx="5" ry="4.2" fill="${D}" stroke="${R}" stroke-width="2"/>
    ${limb("M50 90 Q56 98 42 101", [42, 101], [[30, 101], [32, 106], [41, 106.4]], c.body, c.line, 6.4, 2)}
    ${limb("M78 72 Q84 86 95 86", [95, 86], [[104, 83], [104, 90], [97, 94]], c.body, c.line, 6.4, 1.8)}
    <g class="head-tilt">
      ${union(P("M50 40 Q54 20 82 19 Q110 20 112 40 Q109 61 82 62 Q54 61 50 40 Z") + E(65, 20, 10.6) + E(98, 20, 10.6), c.body, c.line, 2.5)}
      <path d="M53 46 Q66 55 82 55 Q98 55 109.6 46 Q104 59 82 59.6 Q58 59 53 46 Z" fill="${L}"/>
      ${dots([[82, 26, 4.4, 3.4]], D)}${fe(65, 21, 8, GOLD)}${fe(98, 21, 8, GOLD)}
      ${nostrils(82, 37, c.line)}${ln("M60 45.6 Q82 58 104 45.6", ink(c), 2.2)}${cheeks(57, 107, 41, 2.6)}
    </g>`; },

  // ── Gray Tree Frog — bark in frog shape: lichen blotches, rough skin, wide toe pads hugging a branch
  graytreefrog: (c) => { const D = deepen(c.shade, .2);
    const arm = limb("M42 70 Q32 80 40 92", [40, 92], [[31, 97], [39, 100], [48, 98]], c.body, c.line, 7, 3.4);
    const leg = shape("M44 76 Q20 62 14 80 Q13 94 30 96 L48 94 Z", c.body, c.line, 2.4) + `<path d="M20 78 Q28 72 34 78 Q32 86 24 86 Q18 84 20 78 Z" fill="${D}"/>` + limb("M22 91 H25", [23, 92], [[12, 95], [18, 99], [27, 99]], c.body, c.line, 5, 3.2); return `
    ${twig("M14 101 Q40 95 66 101 T106 99", 9)}
    ${ln("M24 101 Q34 97.6 46 99.6 M74 103 Q86 105 98 102", "#4f3a24", 1.6, .7)}
    <g class="breathe">
      ${shape("M36 54 Q28 78 42 93 Q60 100 78 93 Q92 78 84 54 Z", c.body, c.line, 2.5)}
      <path d="M46 64 Q42 82 52 93 Q60 95 68 93 Q78 82 74 64 Z" fill="${belly(c)}"/>
    </g>
    ${leg}${mirror(leg)}${arm}${mirror(arm)}
    <g class="head-tilt">
      ${union(P("M24 46 Q26 23 60 21 Q94 23 96 46 Q93 69 60 70 Q27 69 24 46 Z") + E(39, 24, 12.4) + E(81, 24, 12.4), c.body, c.line, 2.5)}
      <path d="M60 23 Q66 28 72 38 Q76 46 67 44 Q60 50 53 44 Q44 46 48 38 Q54 28 60 23 Z" fill="${D}"/>
      <path d="M28 40 Q33 38 36 43 Q34 49 28 48 Z M92 40 Q87 38 84 43 Q86 49 92 48 Z" fill="${D}"/>
      ${dots([[60, 33, 1.5, 1.4], [56, 39, 1.3, 1.3], [64, 39, 1.3, 1.3]], tint(c.body, .5))}
      <path d="M27.6 53 Q42 61 60 61 Q78 61 92.4 53 Q87 67 60 67.6 Q33 67 27.6 53 Z" fill="${belly(c)}"/>
      ${fe(39, 25, 9, "#cfe0b8")}${fe(81, 25, 9, "#cfe0b8")}
      ${nostrils(60, 49, c.line)}${ln("M34 53 Q60 65 86 53", ink(c), 2.2)}
    </g>`; },

  // ── Spring Peeper — mid-song: the throat blown up into a bubble bigger than its head, a dark X across the back
  springpeeper: (c) => { const D = deepen(c.line, .12); return `
    ${floorShadow(62, 107, 42)}
    <g class="breathe">
      ${shape("M46 46 Q66 24 90 46 Q110 66 110 88 Q108 102 88 102 L56 100 Q42 80 46 46 Z", c.body, c.line, 2.5)}
      ${ln("M64 42 Q78 60 101 74 M90 47 Q80 60 72 78", D, 4.6)}
    </g>
    ${shape("M66 92 Q66 74 84 72 Q108 74 110 92 Q108 101 96 101 H80 Q67 101 66 92 Z", c.body, c.line, 2.5)}
    ${ln("M84 80 Q92 76 100 82", D, 3.4)}
    ${limb("M102 100 H80", [80, 101], [[67, 101], [69, 105.8], [79, 106.2]], c.body, c.line, 5, 2.6)}
    ${limb("M60 76 Q68 92 60 99", [60, 99], [[50, 103], [58, 106], [67, 104.6]], c.body, c.line, 6.4, 2.6)}
    <circle cx="36" cy="75" r="26" fill="${tint(c.body, .74)}" stroke="${c.line}" stroke-width="2.4"/>
    ${ln("M18 72 Q20 61 29 57", "#fff", 4.4, .9)}${ln("M57 80 Q54 92 44 96", c.shade, 2.4, .6)}
    <g class="head-tilt">
      ${union(P("M9 40 Q12 20 40 19 Q68 20 71 40 Q68 57 40 58 Q12 57 9 40 Z") + E(24, 20, 11) + E(57, 20, 11), c.body, c.line, 2.5)}
      ${fe(24, 21, 8.4, GOLD)}${fe(57, 21, 8.4, GOLD)}${ln("M36 24 Q40 28 45 24", D, 2.8)}
      ${nostrils(40, 35, c.line, 2.6)}${ln("M20 43 Q40 54 60 43", ink(c), 2.2)}${cheeks(16, 64, 38, 2.6)}
    </g>`; },

  // ── Mantella — tiny two-tone jewel: glowing back, jet-black sides and arms, flame-coloured thighs, caught mid-stride
  mantella: (c) => { const K = "#2a2730", KL = "#6a6474", T = lum(c.body) < .36 ? tint(c.body, .4) : c.body; return `
    ${floorShadow(60, 107, 44)}
    ${limb("M44 72 Q28 80 24 96", [24, 97], [[14, 101], [18, 106], [27, 106]], K, KL, 6.4, 2.2)}
    ${limb("M90 76 Q110 78 107 92 L104 100", [104, 100], [[96, 105.6], [104, 106.4], [110, 104]], ORANGE, KL, 6.4, 2.2)}
    <g class="breathe">
      ${shape("M34 50 Q58 34 84 50 Q104 62 106 78 Q100 90 80 90 Q50 92 40 74 Z", K, KL, 2.5)}
      <path d="M40 48 Q60 37 83 52 Q100 62 103.6 76 Q86 62 66 60 Q50 58 40 48 Z" fill="${T}"/>
      ${dots([[56, 82, 2.4, 1.8], [68, 85, 2.6, 1.8], [50, 74, 2, 1.8], [64, 76, 1.8, 1.6]], "#7fc4e8")}
    </g>
    ${shape("M66 84 Q68 66 84 68 Q99 73 97 87 Q88 97 74 94 Z", ORANGE, KL, 2.4)}
    ${limb("M92 89 Q84 100 76 100", [76, 100], [[63, 102.6], [67, 106.2], [77, 106.2]], ORANGE, KL, 5.6, 2.2)}
    ${limb("M56 78 Q62 90 54 99", [54, 99], [[44, 103], [51, 106.2], [60, 105]], K, KL, 6.4, 2.2)}
    <g class="head-tilt">
      ${union(P("M12 46 Q14 24 42 23 Q70 24 72 46 Q69 68 42 69 Q15 68 12 46 Z") + E(26, 25, 11) + E(58, 25, 11), K, KL, 2.5)}
      ${union(P("M18 36 Q24 25 42 24.6 Q60 25 66 36 Q56 42 42 42 Q28 42 18 36 Z") + E(26, 25, 9.6) + E(58, 25, 9.6), T, T, .4)}
      ${fe(26, 27, 8, "#f6f1e4")}${fe(58, 27, 8, "#f6f1e4")}
      ${ln("M18 48 Q42 64 66 48", "#7fc4e8", 2.8)}${nostrils(42, 47, "#7fc4e8", 2.6)}
    </g>`; },

  // ── Reed Frog — hugging a reed stem: slim body with a crisp pale stripe from nose to hip and round toe pads
  reedfrog: (c) => { const S = tint(c.body, .8), G = "#86a544", GL = "#4c6426"; return `
    ${floorShadow(56, 107, 34)}
    ${shape("M26 106 Q10 92 12 66 Q26 80 32 106 Z", "#9cba56", GL, 2.2)}
    ${limb("M74 94 Q58 104 40 98", [38, 98], [[24, 95], [24, 102], [32, 106]], c.shade, c.line, 6.4, 3)}
    ${tube("M30 105 Q35 60 29.4 13", G, GL, 9)}${ln("M28 74 h9 M28 26 h8", GL, 2)}
    <g class="breathe">
      ${shape("M56 42 Q88 36 98 62 Q104 88 90 100 Q74 106 62 94 Q48 72 56 42 Z", c.body, c.line, 2.6)}
      <path d="M58 52 Q54 74 65 92 Q72 99 79 98 Q66 80 68 54 Z" fill="${belly(c)}"/>
      ${ln("M82 52 Q95 70 90 90", c.line, 7.4)}${ln("M82 52 Q95 70 90 90", S, 4.4)}
    </g>
    ${limb("M84 93 Q94 74 72 76 Q56 80 44 84", [40, 85], [[26, 80], [24, 87], [30, 93]], c.body, c.line, 8, 3)}
    ${limb("M66 60 Q58 68 44 61", [40, 60], [[26, 55], [24, 62], [30, 68]], c.body, c.line, 6.4, 3)}
    <g class="head-tilt">
      ${union(P("M38 38 Q42 18 73 17 Q104 18 108 38 Q104 60 73 61 Q42 60 38 38 Z") + E(55, 21, 12) + E(91, 21, 12), c.body, c.line, 2.6)}
      <path d="M41 45 Q56 53 73 53 Q90 53 105 45 Q99 58 73 58.6 Q47 58 41 45 Z" fill="${belly(c)}"/>
      ${ln("M42 32 Q40 40 46 44 M104 32 Q106 40 100 44", S, 3)}
      ${fe(55, 22, 9, "#f0a35e")}${fe(91, 22, 9, "#f0a35e")}
      ${nostrils(73, 40, c.line, 2.4)}${ln("M50 45 Q73 57 96 45", ink(c), 2.2)}
    </g>`; },

  // ── Fire-bellied Toad — reared up in its warning pose: palms out, blazing orange belly with black blotches
  firebelliedtoad: (c) => { const K = "#2c2a2e";
    const arm = limb("M36 62 Q18 62 18 44", [18, 44], [[10, 38], [17, 34], [25, 37]], c.body, c.line, 8, 2.2, ORANGE);
    const leg = limb("M25 96 V100", [25, 101], [[12, 102], [15, 106], [26, 106.4]], c.body, c.line, 5, 1.8, ORANGE) + shape("M44 80 Q20 72 15 90 Q14 103 30 104 L50 103 Z", c.body, c.line, 2.5) + `<path d="M26 93 Q36 85 47 90 L46 100.6 Q32 103 26 93 Z" fill="${ORANGE}"/><path d="M34 93 q5 -3 8 1 q-3 5 -8 -1 Z" fill="${K}"/>`; return `
    ${floorShadow(60, 107, 42)}
    <g class="tail-wag">${arm}</g><g class="tail-wag">${mirror(arm)}</g>
    <g class="breathe">
      ${shape("M36 50 Q26 78 38 98 Q48 106 60 106 Q72 106 82 98 Q94 78 84 50 Z", c.body, c.line, 2.5)}
      <path d="M42 54 Q34 78 44 95 Q51 101.6 60 101.6 Q69 101.6 76 95 Q86 78 78 54 Z" fill="${ORANGE}"/>
      <path d="M46 68 Q54 64 56 71 Q54 78 47 77 Q43 73 46 68 Z M64 73 Q72 68 76 75 Q75 83 68 82 Q62 79 64 73 Z M50 85 Q57 82 60 88 Q58 95 52 94 Q47 90 50 85 Z M66 90 q5 -3 7 1 q-2 5 -6 4 Z M60 63 q5 -2 5 3 q-4 2 -5 -3 Z" fill="${K}"/>
    </g>
    ${leg}${mirror(leg)}
    <g class="head-tilt">
      ${union(P("M28 38 Q31 17 60 16 Q89 17 92 38 Q89 60 60 61 Q31 60 28 38 Z") + E(43, 18, 11) + E(77, 18, 11), c.body, c.line, 2.5)}
      <path d="M31 45 Q44 52 60 52 Q76 52 89 45 Q84 58 60 58.6 Q36 58 31 45 Z" fill="${ORANGE}"/>${dots([[45, 54, 3, 1.8], [72, 55, 3.4, 1.8]], K)}
      ${dots([[60, 22, 3, 2.4], [54, 29, 2.2, 1.8], [67, 29, 2.2, 1.8], [34, 37, 2.2, 2.6], [86, 37, 2.2, 2.6]], K, .8)}
      ${fe(43, 19, 8, GOLD)}${fe(77, 19, 8, GOLD)}
      ${nostrils(60, 38, c.line)}${ln("M37 45 Q60 56 83 45", ink(c), 2.4)}
    </g>`; },

  // ── Waxy Monkey Frog — strolling hand over hand along a branch on long thin legs, white stripe edged dark down its side
  waxymonkeyfrog: (c) => { const D = deepen(c.line, .1); return `
    ${twig("M14 101 Q40 106 68 100 T106 98", 8)}
    ${limb("M88 58 Q112 62 104 78 L108 90", [108, 90], [[99, 95], [105, 99], [111, 95]], c.shade, c.line, 6, 2.6)}
    ${limb("M46 60 Q30 72 22 88", [22, 89], [[13, 94], [19, 100], [28, 97]], c.shade, c.line, 6, 2.6)}
    <g class="breathe">
      ${shape("M36 40 Q62 28 86 40 Q104 50 104 64 Q96 76 76 76 Q48 78 40 62 Z", c.body, c.line, 2.5)}
      ${ln("M44 62 Q68 74 100 64", D, 7)}${ln("M44 62 Q68 74 99 64", "#fff", 3.4)}
    </g>
    ${shape("M66 68 Q68 52 84 52 Q100 56 98 70 Q92 80 78 78 Z", c.body, c.line, 2.4)}
    ${limb("M92 74 Q92 86 80 90", [80, 90], [[69, 91], [70, 97], [79, 99]], c.body, c.line, 6, 2.6)}
    ${limb("M54 68 Q66 82 54 93", [54, 93], [[43, 95], [48, 101], [58, 100]], c.body, c.line, 6, 2.6)}
    <g class="head-tilt">
      ${union(P("M9 36 Q12 16 40 15 Q68 16 71 36 Q68 59 40 60 Q12 59 9 36 Z") + E(24, 19, 11) + E(56, 19, 11), c.body, c.line, 2.5)}
      <path d="M12 43 Q25 50 40 50 Q55 50 68 43 Q63 57 40 57.6 Q17 57 12 43 Z" fill="${belly(c)}"/>
      ${ln("M15 46 Q40 59 65 46", "#fff", 2.8)}${ln("M15 42.6 Q40 55 65 42.6", ink(c), 2.2)}
      ${fe(24, 18, 8.4, "#dfe6ea", .3, .72)}${fe(56, 18, 8.4, "#dfe6ea", .3, .72)}
      <path d="M14.8 16 Q18 10 25 10 Q32 10 33.4 16 Z M46.6 16 Q50 10 57 10 Q64 10 65.4 16 Z" fill="${c.shade}"/>${ln("M14.8 16 H33.4 M46.6 16 H65.4", c.line, 2)}
      ${nostrils(40, 34, c.line, 2.6)}
    </g>`; },

  // ── Clown Tree Frog — lounging with its chin on its hands: big cream harlequin patches with dark rims, red toes
  clowntreefrog: (c) => { const patch = (d) => `<path d="${d}" fill="${CREAM}" stroke="${deepen(c.line, .15)}" stroke-width="1.8" stroke-linejoin="round"/>`, R = "#f0604d", D = deepen(c.shade, .12);
    const leg = shape("M42 72 Q20 58 11 76 Q8 92 22 99 Q38 101 46 94 Z", c.body, c.line, 2.5) + patch("M16 76 Q24 70 29 77 Q28 87 19 88 Q13 84 16 76 Z") + ln("M20 94 Q28 96 40 91", c.line, 1.8, .6) + limb("M22 98 L24 101", [23, 101], [[11.6, 99], [13, 105.6], [23, 106.6]], c.body, c.line, 5, 2.8, R);
    const arm = limb("M41 66 Q30 80 41 96", [41, 96], [[32, 102], [40, 105.6], [49, 103]], c.body, c.line, 7, 2.9, R); return `
    ${twig("M9 107 Q36 110 60 107 T111 107", 5)}
    <g class="tail-wag">${leg}</g><g class="tail-wag">${mirror(leg)}</g>
    <g class="breathe">
      ${shape("M38 52 Q30 80 44 98 Q60 104 76 98 Q90 80 82 52 Z", c.body, c.line, 2.5)}
      <path d="M46 62 Q40 84 51 97 Q60 100 69 97 Q80 84 74 62 Z" fill="${belly(c)}"/>${ln("M52 88 Q60 92 68 88", D, 1.8, .5)}
    </g>
    ${arm}${mirror(arm)}
    <g class="head-tilt">
      ${union(P("M17 48 Q22 23 60 21 Q98 23 103 48 Q98 72 60 73 Q22 72 17 48 Z") + E(37, 25, 14) + E(83, 25, 14), c.body, c.line, 2.6)}
      <path d="M22 54 Q38 66 60 66 Q82 66 98 54 Q92 70 60 70.6 Q28 70 22 54 Z" fill="${belly(c)}"/>
      ${patch("M51 25 Q60 20 69 25 Q73 33 65 37 Q60 48 55 37 Q47 33 51 25 Z")}${patch("M20 42 Q28 38 32 45 Q31 54 22 55 Q18 49 20 42 Z")}${patch("M100 42 Q92 38 88 45 Q89 54 98 55 Q102 49 100 42 Z")}
      ${fe(37, 25, 10.4, "#f0a35e")}${fe(83, 25, 10.4, "#f0a35e")}
      ${nostrils(60, 51, c.line)}${ln("M34 54 Q60 69 86 54", ink(c), 2.4)}
    </g>`; },

  // ── Marsh Frog — calling from a lily pad: a grey bubble blown out at each cheek, pale stripe down the middle, dark spots
  marshfrog: (c) => { const D = deepen(c.shade, .25), S = tint(c.body, .6), G = "#79a05a", GL = "#3f5a30";
    const sac = `<circle cx="22" cy="60" r="14.6" fill="#b9bec6" stroke="${c.line}" stroke-width="2.4"/>${ln("M13 58 Q14 51 20 49", "#fff", 3, .8)}`;
    const leg = shape("M42 76 Q22 66 19 84 Q20 97 36 99 L48 96 Z", c.body, c.line, 2.4) + dots([[29, 82, 4, 3.4]], D);
    const arm = limb("M42 74 Q36 86 44 95", [44, 95], [[36, 99], [43, 101], [51, 100]], c.body, c.line, 7, 1.8); return `
    ${shape("M8 101 Q12 92 60 91 Q108 92 112 101 Q106 110 60 110.6 Q14 110 8 101 Z", G, GL, 2.4)}
    ${ln("M60 101 L20 98 M60 101 L100 98 M60 101 L36 108 M60 101 L84 108", GL, 1.5, .5)}
    <g class="breathe">
      ${shape("M38 54 Q32 80 44 96 Q60 101 76 96 Q88 80 82 54 Z", c.body, c.line, 2.5)}
      <path d="M46 64 Q42 84 52 95.6 Q60 97 68 95.6 Q78 84 74 64 Z" fill="${belly(c)}"/>
    </g>
    ${leg}${mirror(leg)}${arm}${mirror(arm)}
    <g class="tail-wag">${sac}</g><g class="tail-wag">${mirror(sac)}</g>
    <g class="head-tilt">
      ${union(P("M24 44 Q30 18 60 16 Q90 18 96 44 Q92 69 60 70 Q28 69 24 44 Z") + E(41, 19, 11.4) + E(79, 19, 11.4), c.body, c.line, 2.6)}
      <path d="M56.6 17 Q60 15.6 63.4 17 L62 44 H58 Z" fill="${S}"/>
      ${dots([[51, 33, 2.8, 2.4], [69, 33, 2.8, 2.4], [34, 37, 3, 2.6], [86, 37, 3, 2.6]], D)}
      <path d="M27.6 51 Q42 60 60 60 Q78 60 92.4 51 Q87 67 60 67.6 Q33 67 27.6 51 Z" fill="${belly(c)}"/>
      ${fe(41, 20, 8.4, GOLD)}${fe(79, 20, 8.4, GOLD)}
      ${nostrils(60, 47, c.line, 4)}${ln("M33 51 Q60 64 87 51", ink(c), 2.4)}
    </g>`; },

  // ── Painted Frog — glossy skin splashed with dark, pale-rimmed paint blots; looks back over its shoulder with teardrop pupils
  paintedfrog: (c) => { const D = deepen(c.shade, .34), R = tint(c.body, .62);
    const blot = (d) => `<path d="${d}" fill="${D}" stroke="${R}" stroke-width="1.8" stroke-linejoin="round"/>`; return `
    ${floorShadow(60, 107, 46)}
    ${limb("M82 74 Q94 88 88 99", [88, 99], [[80, 105], [88, 106.2], [97, 104.6]], c.shade, c.line, 7, 1.8)}
    <g class="breathe">
      ${shape("M78 42 Q50 28 28 54 Q9 78 13 98 Q18 104 40 103 L78 101 Q92 84 92 58 Z", c.body, c.line, 2.6)}
      ${blot("M42 46 Q52 40 57 48 Q58 57 50 58 Q46 64 41 58 Q36 52 42 46 Z")}${blot("M26 62 Q34 60 35 67 Q32 75 25 74 Q20 70 26 62 Z")}
      <path d="M90 66 Q88 88 76 98.4 L60 99.6 Q70 84 72 68 Z" fill="${belly(c)}"/>
    </g>
    ${shape("M60 92 Q60 71 40 69 Q14 72 11 94 Q14 103 28 103 H46 Q59 102 60 92 Z", c.body, c.line, 2.5)}
    ${blot("M26 80 Q34 74 41 79 Q44 86 37 89 Q33 94 27 90 Q22 86 26 80 Z")}${blot("M46 82 q6 -1 6 5 q-4 4 -7 0 Z")}
    ${limb("M24 101 H48", [48, 101.6], [[61, 101], [60, 105.8], [50, 106.2]], c.body, c.line, 5, 1.8)}
    ${limb("M70 76 Q66 92 74 100", [74, 100], [[65, 104.6], [73, 106.2], [81, 105]], c.body, c.line, 8, 1.8)}
    <g class="head-tilt">
      ${union(P("M42 48 Q46 25 77 24 Q108 25 111 48 Q107 72 77 73 Q47 72 42 48 Z") + E(60, 27, 11) + E(94, 27, 11), c.body, c.line, 2.6)}
      <path d="M45.4 55 Q60 63 77 63 Q94 63 108 55 Q102 70 77 70.6 Q52 70 45.4 55 Z" fill="${belly(c)}"/>
      ${blot("M71 29 Q77 25 83 29 Q86 35 80 37 Q77 43 74 37 Q68 35 71 29 Z")}${blot("M46 43 q6 -3 8 3 q-3 6 -9 3 Z")}${blot("M107.6 43 q-6 -3 -8 3 q3 6 9 3 Z")}
      ${fe(60, 28, 8.4, GOLD, .6, .74)}${fe(94, 28, 8.4, GOLD, .6, .74)}
      ${nostrils(77, 48, c.line)}${ln("M52 55 Q77 67 102 55", ink(c), 2.4)}
    </g>`; },
};

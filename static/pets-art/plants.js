// pets-art/plants.js — BESPOKE hand-drawn SVG art for PLANTS (NADO Pets).
// Living-flora creatures. Every plant is one connected figure: leaves, petals and roots start under the part
// that carries them. viewBox 0 0 120 120, all paint within 6..114. Colours come from the coat c (c.body main /
// c.shade accent / c.line outline), leaf and petal tones derive from it with tint()/deepen(); the fixed accents
// are the cheeks, mouths, the bird's beak and the cactus flower.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, pom, mirror, lum, smile } from "../pets-draw.js";

const BEAK = "#f2a03b", ROSE = "#f0788c", MAW = "#b23a52";
const f1 = (n) => +n.toFixed(1);

const shape = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}" stroke-linejoin="round"/>`;
const ln = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const dot = (x, y, r, fill, o = 1) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
// a petal growing from (cx,cy) at `deg`, from radius r0 to r1, `w` wide to each side
const petal = (cx, cy, deg, r0, r1, w, fill, line, sw = 2) => {
  const a = deg * Math.PI / 180, L = r1 - r0, p = (t, s) => `${f1(cx + t * Math.cos(a) - s * Math.sin(a))} ${f1(cy + t * Math.sin(a) + s * Math.cos(a))}`;
  return shape(`M${p(r0, 0)} C${p(r0 + L * .2, w)} ${p(r0 + L * .8, w)} ${p(r1, 0)} C${p(r0 + L * .8, -w)} ${p(r0 + L * .2, -w)} ${p(r0, 0)} Z`, fill, line, sw)
    + ln(`M${p(r0 + L * .2, 0)} L${p(r0 + L * .72, 0)}`, line, 1.1, .4);
};
// a ring of `n` such petals as one path, starting at `deg`
const ring = (cx, cy, n, deg, r0, r1, w, fill, line) => { let d = "", v = "";
  for (let i = 0; i < n; i++) {
    const a = (deg + i * 360 / n) * Math.PI / 180, L = r1 - r0, p = (t, s) => `${f1(cx + t * Math.cos(a) - s * Math.sin(a))} ${f1(cy + t * Math.sin(a) + s * Math.cos(a))}`;
    d += `M${p(r0, 0)}C${p(r0 + L * .2, w)} ${p(r0 + L * .8, w)} ${p(r1, 0)}C${p(r0 + L * .8, -w)} ${p(r0 + L * .2, -w)} ${p(r0, 0)}Z`;
    v += `M${p(r0 + L * .4, 0)}L${p(r0 + L * .72, 0)}`;
  }
  return shape(d, fill, line, 2) + ln(v, line, 1.1, .4); };
// a leaf from its base to its tip
const leaf = (bx, by, tx, ty, fill, line, w = 2, fat = .36) =>
  petal(bx, by, Math.atan2(ty - by, tx - bx) * 180 / Math.PI, 0, Math.hypot(tx - bx, ty - by), Math.hypot(tx - bx, ty - by) * fat, fill, line, w);
// a pair of eyes; on a dark coat they sit in pale eyeballs so they never vanish
const look = (c, x1, x2, y, r = 4.6) => (lum(c.body) < .36 ? [x1, x2].map((x) => `<ellipse cx="${x}" cy="${y}" rx="${f1(r + 1.8)}" ry="${f1(r + 2.4)}" fill="#eef1f4"/>`).join("") : "") + ceye(x1, y, r) + ceye(x2, y, r);
const ink = (c) => lum(c.body) < .36 ? "#eef1f4" : INK;
const cheeks = (x1, x2, y, r = 3) => dot(x1, y, r, ROSE, .5) + dot(x2, y, r, ROSE, .5);
// a small open laughing mouth
const laugh = (x, y, w = 5) => `<path d="M${f1(x - w)} ${y} Q${x} ${f1(y + 1.6)} ${f1(x + w)} ${y} Q${f1(x + w - .6)} ${f1(y + w + 2)} ${x} ${f1(y + w + 2)} Q${f1(x - w + .6)} ${f1(y + w + 2)} ${f1(x - w)} ${y} Z" fill="${INK}"/><ellipse cx="${x}" cy="${f1(y + w)}" rx="${f1(w * .5)}" ry="1.8" fill="${ROSE}"/>`;

export const ART_PLANTS = {
  // ── Sunflower Sprite — big bloom of two petal rings round a seeded disc with a laughing face, leaf arms, leafy foot
  sunflowersprite: (c) => { const B = belly(c), P = tint(c.body, .25); return `
    ${floorShadow(60, 108, 24)}
    <g class="breathe">
      ${tube("M60 104 Q63 90 60 74", c.body, c.line, 8)}
      ${leaf(60, 92, 32, 78, c.shade, c.line, 2.2)}${leaf(61, 92, 89, 78, c.shade, c.line, 2.2)}
      ${leaf(59, 104, 38, 105, c.body, c.line, 2.2, .3)}${leaf(61, 104, 82, 105, c.body, c.line, 2.2, .3)}
    </g>
    <g class="head-tilt">
      ${ring(60, 46, 12, 15, 14, 38, 8, c.shade, c.line)}
      ${ring(60, 46, 12, 0, 12, 36, 8.5, P, c.line)}
      <circle cx="60" cy="46" r="21" fill="${deepen(c.shade, .3)}" stroke="${c.line}" stroke-width="2.4"/>
      ${ln(Array.from({ length: 20 }, (_, i) => `M${f1(60 + 18 * Math.cos(i * Math.PI / 10))} ${f1(46 + 18 * Math.sin(i * Math.PI / 10))}h0`).join(""), B, 2.2, .8)}
      <circle cx="60" cy="46" r="15.4" fill="${B}"/>
      ${ceye(53.5, 43, 4)}${ceye(66.5, 43, 4)}${cheeks(49, 71, 50, 2.4)}${laugh(60, 49, 4)}
    </g>`; },

  // ── Cactus Beast — ribbed saguaro in one outline with two raised arms, pale spines, a pink flower on the crown
  cactusbeast: (c) => { const D = deepen(c.body, .22), N = tint(c.body, .75), W = ink(c); return `
    ${floorShadow(60, 107, 28)}
    <g class="breathe">
      ${[-150, -90, -30, -120, -60].map((a) => petal(60, 25, a, 2, 15, 5, a % 60 ? "#f48fa8" : "#e8607f", c.line, 1.6)).join("")}
      ${shape("M41 105 L41 85 L31 85 Q15 85 15 68 L15 57 Q15 49 23 49 Q31 49 31 57 L31 65 Q31 69 35 69 L41 69 L41 42 Q41 22 60 22 Q79 22 79 42 L79 60 L85 60 Q89 60 89 56 L89 47 Q89 39 97 39 Q105 39 105 47 L105 58 Q105 76 88 76 L79 76 L79 105 Q60 111 41 105 Z", c.body, c.line, 2.6)}
      ${ln("M50 30 Q46 62 49 103 M70 30 Q74 62 71 103 M60 82 V106 M60 27 V40 M23 57 V68 Q24 77 36 77 M97 47 V58 Q96 68 84 68", D, 1.8, .7)}
      ${ln("M45 44 l-3 -2 M45 44 l-3 3 M75 44 l3 -2 M75 44 l3 3 M45 94 l-3 -2 M45 94 l-3 3 M75 94 l3 -2 M75 94 l3 3 M60 88 l-3 -3 M60 88 l3 -3 M60 99 l-3 -3 M60 99 l3 -3 M60 36 l-3 -3 M60 36 l3 -3 M19 61 l-3 -2 M19 61 l-3 3 M101 51 l3 -2 M101 51 l3 3 M29 81 l-2 3 M29 81 l3 2 M92 72 l-3 2 M92 72 l2 3", N, 1.5)}
      ${look(c, 51, 69, 58, 4.8)}${cheeks(46, 74, 67)}${ln("M53 67 Q60 74 67 67", W, 2)}
    </g>`; },

  // ── Toadstool Imp — pale imp under a broad spotted cap with a spade tail and boots
  toadstoolimp: (c) => { const B = belly(c), P = tint(c.body, .68); return `
    ${floorShadow(60, 107, 25)}
    <g class="tail-wag">${ln("M70 99 Q94 106 99 92", c.line, 5)}${ln("M70 99 Q94 106 99 92", c.shade, 2)}${shape("M101 80 L107 94 Q99 90 91 91 Z", c.shade, c.line, 2)}</g>
    <g class="breathe">
      ${tube("M45 80 Q34 82 31 92", B, c.line, 6)}${tube("M75 82 Q89 83 95 73", B, c.line, 6)}
      ${shape("M46 56 Q40 82 44 98 Q60 107 76 98 Q80 82 74 56 Z", B, c.line)}
      ${shape("M42 105 Q40 96 50 96 Q58 96 58 105 Q50 108 42 105 Z M62 105 Q62 96 70 96 Q80 96 78 105 Q70 108 62 105 Z", c.shade, c.line, 2.2)}
      ${ceye(52, 73, 4.6)}${ceye(68, 73, 4.6)}${cheeks(46.5, 73.5, 81, 2.8)}${laugh(60, 80, 4.4)}
    </g>
    <g class="head-tilt">
      ${shape("M16 56 Q60 72 104 56 Q90 66 60 66 Q30 66 16 56 Z", tint(c.shade, .35), c.line, 2)}
      ${shape("M14 54 Q14 14 60 12 Q106 14 106 54 Q106 61 97 60 Q60 66 23 60 Q14 61 14 54 Z", c.body, c.line, 2.6)}
      ${ln("M22 52 Q60 60 98 52", deepen(c.body, .2), 3, .5)}
      <path d="M36 21 Q44 17 50 22 Q56 30 47 36 Q36 38 33 30 Q32 25 36 21 Z M68 18 Q80 18 84 26 Q85 34 76 35 Q67 34 65 27 Q64 20 68 18 Z M20 40 Q28 36 32 43 Q34 51 26 53 L18 52 Q17 45 20 40 Z M54 42 Q63 38 68 45 Q69 54 60 55 Q51 54 51 48 Q51 44 54 42 Z M90 38 Q98 38 101 46 Q102 53 96 54 Q86 52 86 45 Q86 40 90 38 Z" fill="${P}"/>
      ${ln("M27 31 Q34 20 46 16", tint(c.body, .55), 2.4, .8)}
    </g>`; },

  // ── Venus Flytrap — gaping two-lobed trap with long lashes and a red throat, on a stalk over a rosette of leaves
  venusflytrap: (c) => { const T = tint(c.body, .75), L = tint(c.body, .55), W = ink(c); return `
    ${floorShadow(60, 107, 32)}
    <g class="breathe">
      ${leaf(58, 101, 22, 88, c.shade, c.line, 2.2)}${leaf(62, 101, 98, 88, c.shade, c.line, 2.2)}
      ${tube("M60 102 Q52 90 60 74", c.body, c.line, 9)}
      ${leaf(58, 103, 26, 106, c.body, c.line, 2.2, .26)}${leaf(62, 103, 94, 106, c.body, c.line, 2.2, .26)}
    </g>
    <g class="head-tilt">
      ${[[26, 36, 10, 27], [23, 43, 6.5, 39], [23, 50, 6.5, 53], [26, 57, 9, 66]].map(([x, y, tx, ty]) => shape(`M${x} ${y - 3} L${tx} ${ty} L${x} ${y + 3} Z M${120 - x} ${y - 3} L${120 - tx} ${ty} L${120 - x} ${y + 3} Z`, T, c.line, 1.5)).join("")}
      ${shape("M22 46 Q34 30 60 30 Q86 30 98 46 Q88 68 60 68 Q32 68 22 46 Z", MAW, c.line)}
      <path d="M42 60 Q60 48 78 60 Q70 67 60 67 Q50 67 42 60 Z" fill="${ROSE}"/>
      ${[[29, 41, 31, 56], [37, 38, 39, 56], [45, 36, 46, 56], [53, 35, 53, 55], [60, 35, 60, 54], [67, 35, 67, 55], [75, 36, 74, 56], [83, 38, 81, 56], [91, 41, 89, 56]].map(([x, y, tx, ty]) => shape(`M${x - 2.2} ${y} L${tx} ${ty} L${x + 2.2} ${y} Z`, T, c.line, 1.3)).join("")}
      ${shape("M19 47 Q14 10 60 10 Q106 10 101 47 Q86 36 60 36 Q34 36 19 47 Z", c.body, c.line, 2.6)}
      ${[[33, 62, 34.5, 46], [41, 66, 42.5, 48], [49, 68, 50, 50], [56.5, 69, 56.5, 51], [63.5, 69, 63.5, 51], [71, 68, 70, 50], [79, 66, 77.5, 48], [87, 62, 85.5, 46]].map(([x, y, tx, ty]) => shape(`M${x - 2.2} ${y} L${tx} ${ty} L${x + 2.2} ${y} Z`, T, c.line, 1.3)).join("")}
      ${shape("M19 47 Q22 84 60 84 Q98 84 101 47 Q90 66 60 66 Q30 66 19 47 Z", c.body, c.line, 2.6)}
      ${ln("M30 70 Q42 78 60 78 Q78 78 90 70", L, 2.4, .7)}
      ${dot(33, 27, 2, c.shade)}${dot(87, 27, 2, c.shade)}${dot(60, 16, 2, c.shade)}
      ${look(c, 48, 72, 24, 5)}${ln("M41 15 q5 -3 10 0 M69 15 q5 -3 10 0", W, 1.8)}
    </g>`; },

  // ── Pitcher Plant — bulbous hanging jug with a rolled ribbed rim, dark mouth, a lid on its hinge and a curling tendril
  pitcherplant: (c) => { const B = belly(c), R = tint(c.shade, .3), W = ink(c); return `
    ${floorShadow(58, 107, 26)}
    <g class="tail-wag">${ln("M66 102 Q90 108 96 92 Q100 78 90 78 Q83 80 87 86", c.line, 6)}${ln("M66 102 Q90 108 96 92 Q100 78 90 78 Q83 80 87 86", c.body, 2.8)}${leaf(96, 90, 111, 66, c.shade, c.line, 2.2)}</g>
    <g class="head-tilt">
      ${shape("M70 38 Q82 34 84 20 Q70 5 40 12 Q34 18 42 24 Q58 28 66 38 Z", c.shade, c.line)}
      ${ln("M76 26 Q62 16 46 17 M68 20 l2 -7 M58 17 l1 -6", c.line, 1.3, .5)}
    </g>
    <g class="breathe">
      ${shape("M34 40 Q38 56 31 72 Q24 92 40 103 Q56 110 72 102 Q88 90 80 72 Q74 56 80 40 Z", c.body, c.line, 2.6)}
      <path d="M35 74 Q29 90 42 100 Q56 106 69 100 Q58 96 50 90 Q38 84 35 74 Z" fill="${c.shade}" opacity=".5"/>
      ${ln("M44 48 Q46 56 42 64 M70 48 Q68 56 73 64 M57 50 V58 M50 96 Q57 100 64 96", c.shade, 1.8, .8)}
      <ellipse cx="57" cy="39" rx="26" ry="9.5" fill="${R}" stroke="${c.line}" stroke-width="2.4"/>
      <ellipse cx="57" cy="38" rx="18" ry="5" fill="${deepen(c.shade, .55)}" stroke="${c.line}" stroke-width="1.4"/>
      ${ln("M34 41 l5 -1 M39 45 l5 -3 M48 47.5 l2 -4 M57 48 v-4 M66 47.5 l-2 -4 M75 45 l-5 -3 M80 41 l-5 -1", c.line, 1.2, .5)}
      ${look(c, 47, 67, 74, 5)}${cheeks(40, 74, 83, 3)}${ln("M51 83 Q57 90 63 83", W, 2)}
      ${ln("M37 58 Q38 64 35 70", B, 2.6, .7)}
    </g>`; },

  // ── Moss Golem — boulder body, cracked stone fists and feet, a shaggy moss mantle over head and shoulders, one sprout
  mossgolem: (c) => { const M = deepen(c.shade, .12), ML = tint(c.shade, .25), R = tint(c.body, .28), W = ink(c); return `
    ${floorShadow(60, 107, 36)}
    <g class="breathe">
      ${shape("M34 92 L56 92 L57 104 Q46 109 33 105 Z M64 92 L86 92 L87 105 Q74 109 63 104 Z", c.body, c.line)}
      ${shape("M22 44 L10 56 L12 68 L28 70 L36 56 Z M98 44 L110 56 L108 68 L92 70 L84 56 Z", c.body, c.line)}
      ${shape("M12 66 L7 80 L13 92 L28 93 L34 80 L28 67 Z M108 66 L113 80 L107 92 L92 93 L86 80 L92 67 Z", c.body, c.line)}
      ${shape("M36 26 L62 18 L86 28 L96 52 L92 84 L78 98 L42 98 L28 84 L24 52 Z", c.body, c.line, 2.6)}
      <path d="M30 80 L43 95 H77 L90 82 L91 72 L76 86 L46 86 Z" fill="${c.shade}" opacity=".4"/>
      ${ln("M80 62 L84 72 L79 78 M36 72 L41 78 L39 85 M16 78 l6 4 M104 76 l-6 5", c.line, 1.6, .6)}
      ${shape("M46 47 L74 47 L82 58 L76 77 L44 77 L38 58 Z", R, c.line, 1.6)}
      ${ceye(51, 60, 4.8)}${ceye(69, 60, 4.8)}${ln("M53 70 Q60 75 67 70", INK, 2)}
      ${shape("M16 60 Q8 50 18 44 Q22 32 32 32 Q34 16 50 18 Q60 8 72 16 Q86 16 88 32 Q98 32 102 44 Q112 50 104 60 Q98 66 94 57 Q88 62 85 50 Q80 54 76 44 Q70 52 65 43 Q59 52 54 43 Q48 52 43 45 Q38 54 34 50 Q31 62 26 57 Q22 66 16 60 Z", M, c.line, 2.4)}
      ${ln("M28 42 q4 -5 8 -1 M44 28 q4 -5 8 -1 M66 26 q4 -5 8 -1 M56 36 q4 -4 7 0 M82 40 q4 -5 8 -1 M20 52 q3 -4 6 0", ML, 2)}
    </g>
    <g class="tail-wag">${ln("M60 18 V10", c.line, 2.6)}${leaf(60, 13, 47, 7, ML, c.line, 1.6)}${leaf(60, 13, 73, 7, ML, c.line, 1.6)}</g>`; },

  // ── Vine Serpent — vine-bodied snake in stacked coils, reared head with a leaf collar, leaves along the coils
  vineserpent: (c) => { const B = belly(c), W = ink(c); return `
    ${floorShadow(60, 107, 38)}
    <g class="tail-wag">${tube("M84 98 Q102 98 104 84", c.body, c.line, 7)}${leaf(104, 86, 101, 64, c.shade, c.line, 2.2, .42)}</g>
    <g class="breathe">
      ${shape("M20 95 Q20 82 58 82 Q96 82 96 95 Q96 108 58 108 Q20 108 20 95 Z", c.body, c.line, 2.6)}
      ${ln("M26 99 Q36 105 58 105 Q80 105 90 99", c.shade, 3, .7)}
      ${leaf(33, 102, 14, 108, c.shade, c.line, 2)}
      ${shape("M29 81 Q29 70 59 70 Q87 70 87 81 Q87 93 58 93 Q29 93 29 81 Z", c.body, c.line, 2.6)}
      ${ln("M35 85 Q44 90 58 90 Q72 90 81 85", c.shade, 3, .7)}
      ${leaf(80, 87, 99, 78, c.shade, c.line, 2)}
      ${shape("M48 80 Q36 64 47 48 L73 48 Q82 62 74 80 Q62 88 48 80 Z", c.body, c.line, 2.6)}
      ${shape("M53 50 Q46 66 54 80 Q62 84 69 79 Q75 64 67 50 Z", B, c.line, 1.2)}
      ${ln("M51 60 Q60 63 70 60 M50.5 67 Q60 71 71.5 67 M52 74 Q61 78 71 74", c.line, 1.2, .4)}
    </g>
    <g class="head-tilt">
      ${[-172, -150, -128, -108, -72, -52, -30, -8].map((a) => petal(60, 42, a, 10, 35, 9, c.shade, c.line, 2)).join("")}
      ${ln("M60 57 V64 M60 64 l-3 4 M60 64 l3 4", "#d8485c", 2)}
      ${shape("M36 38 Q36 18 60 18 Q84 18 84 38 Q83 52 68 57 Q60 60 52 57 Q37 52 36 38 Z", c.body, c.line, 2.6)}
      <path d="M60 22 L66 29 L60 37 L54 29 Z" fill="${c.shade}"/>
      ${look(c, 48, 72, 39, 5.2)}${ln("M50 50 Q60 57 70 50", W, 2)}${dot(57.5, 46, .9, W)}${dot(62.5, 46, .9, W)}
    </g>`; },

  // ── Bamboo Sprite — jointed cane body with swollen rings, a face on the big segment, leaf-spray crown and leaf arms
  bamboosprite: (c) => { const D = c.shade, H = tint(c.body, .5), W = ink(c); return `
    ${floorShadow(60, 107, 24)}
    <g class="tail-wag">
      ${leaf(58, 30, 24, 20, D, c.line, 2, .26)}${leaf(62, 30, 96, 20, D, c.line, 2, .26)}${leaf(58, 28, 41, 7, c.body, c.line, 2, .28)}${leaf(62, 28, 79, 7, c.body, c.line, 2, .28)}
    </g>
    <g class="breathe">
      ${tube("M42 78 Q32 76 28 66", c.body, c.line, 5)}${leaf(29, 68, 9, 62, D, c.line, 2)}${leaf(29, 68, 24, 47, D, c.line, 2)}
      ${tube("M78 78 Q88 76 92 66", c.body, c.line, 5)}${leaf(91, 68, 111, 62, D, c.line, 2)}${leaf(91, 68, 96, 47, D, c.line, 2)}
      ${shape("M43 84 Q46 94 43 104 Q60 110 77 104 Q74 94 77 84 Z", c.body, c.line)}
      ${shape("M43 42 Q46 62 42 82 Q60 88 78 82 Q74 62 77 42 Z", c.body, c.line)}
      ${shape("M46 26 Q48 34 45 41 Q60 46 75 41 Q72 34 74 26 Z", c.body, c.line)}
      <ellipse cx="60" cy="26" rx="14" ry="4.4" fill="${H}" stroke="${c.line}" stroke-width="2.2"/><ellipse cx="60" cy="26" rx="8" ry="2" fill="${deepen(D, .4)}"/>
      ${shape("M42 39 Q60 45 78 39 Q80 43 78 46 Q60 52 42 46 Q40 43 42 39 Z M41 80 Q60 86 79 80 Q81 84 79 87 Q60 93 41 87 Q39 84 41 80 Z", D, c.line, 2.2)}
      ${ln("M48.6 50 V54 M50 93 v7 M52 32 v5", H, 2.6, .8)}
      ${look(c, 52, 69, 61, 4.6)}${cheeks(48, 73, 70, 2.6)}${ln("M55.5 70 Q60.5 75 65.5 70", W, 2)}
    </g>`; },

  // ── Lotus Spirit — open lotus with three layers of petals, a calm sleeping-smile face on the front petal, lily pad (float)
  lotusspirit: (c) => { const B = belly(c), P = tint(c.body, .3); return `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${shape("M14 94 Q14 82 60 82 Q106 82 106 94 Q106 106 60 106 Q42 106 28 102 L46 95 L18 99 Q14 97 14 94 Z", c.shade, c.line)}
      ${ln("M60 94 L98 90 M60 94 L88 102 M60 94 L56 104", c.line, 1.3, .4)}</g>
    <g class="breathe">
      ${[-130, -110, -70, -50, -90].map((a) => petal(60, 84, a, 14, 72, 14, c.body, c.line, 2.2)).join("")}
      ${[-160, -20, -140, -40, -118, -62].map((a) => petal(60, 88, a, 8, 54, 13, P, c.line, 2.2)).join("")}
      ${shape("M60 96 Q38 98 18 80 Q34 72 50 82 Z M60 96 Q82 98 102 80 Q86 72 70 82 Z", tint(c.body, .5), c.line, 2.2)}
      ${shape("M60 38 Q88 58 82 80 Q76 97 60 97 Q44 97 38 80 Q32 58 60 38 Z", B, c.line, 2.4)}
      ${ln("M60 44 V54 M51 50 Q49 55 48 59 M69 50 Q71 55 72 59", c.shade, 1.6, .7)}
      ${ceye(50, 71, 4.6)}${ceye(70, 71, 4.6)}${cheeks(45, 75, 80, 3)}${ln("M55 80 Q60 85 65 80", INK, 2)}
    </g>`; },

  // ── Fern Fawn — spotted fawn on four slender legs, two curled fern fronds for antlers, big ears, leaf tail
  fernfawn: (c) => { const B = belly(c), H = deepen(c.shade, .4), W = ink(c);
    const frond = ln("M41 25 Q42 13 31 9.5 Q21 9 22 17 Q25 21 29 17", c.line, 5) + [[41, 19, 50, 13], [38, 13, 43, 6.6], [39, 19, 31, 23]].map(([a, b, x, y]) => leaf(a, b, x, y, c.shade, c.line, 1.5, .42)).join("")
      + ln("M41 25 Q42 13 31 9.5 Q21 9 22 17 Q25 21 29 17", tint(c.shade, .25), 2.2); return `
    ${floorShadow(60, 108, 34)}
    <g class="tail-wag">${leaf(88, 68, 107, 56, c.shade, c.line, 2.2)}${leaf(88, 68, 108, 70, B, c.line, 1.8, .3)}</g>
    <g class="breathe">
      ${shape("M50 80 C53 90 54 95 53.6 101 H59.4 C60 94 62 90 64 82 Z M80 74 C88 82 91 87 89 93 L91 101 L96.4 100 C96 91 97 82 92 72 Z", c.shade, c.line, 2.2)}
      ${shape("M53 100 H60 L61 106 H52.4 Z M90.4 100.4 L96.6 99.6 L99 106 H90.6 Z", H, c.line, 1.8)}
      ${shape("M36 52 C31 66 33 78 37 85 C40 91 40 96 40 102 H47 C47 95 49 91 52 86 C58 89 64 89 69 86 C73 89 75 92 73.6 96 L75 102 L82 101.4 C81 95 86 90 89 83 C95 76 95 67 90 61 C84 55 72 57 65 58 Q59 56 57 50 Z", c.body, c.line, 2.6)}
      ${shape("M39.6 101 H47.4 L49 107 H38.4 Z M74.6 101.4 L82.2 100.8 L85 107 H74.6 Z", H, c.line, 1.8)}${ln("M70 84 C66 76 68 68 75 64", c.shade, 2)}
      <path d="M39 58 Q36 72 41 82 Q48 84 50 76 Q52 64 50 58 Z" fill="${B}"/>
      ${[[64, 65], [72, 63], [80, 65], [68, 72], [77, 72], [86, 71], [62, 77], [83, 79]].map(([x, y]) => dot(x, y, 1.9, B)).join("")}
    </g>
    <g class="head-tilt">
      ${frond}<g transform="translate(94 0) scale(-1 1)">${frond}</g>
      ${shape("M30 32 Q12 22 9 34 Q14 46 31 42 Z M64 32 Q82 22 85 34 Q80 46 63 42 Z", c.body, c.line, 2.2)}
      <path d="M28 34 Q17 28 13 34 Q18 41 28 39 Z M66 34 Q77 28 81 34 Q76 41 66 39 Z" fill="${B}"/>
      ${shape("M28 38 Q28 22 47 22 Q66 22 66 38 Q65 48 58 53 Q56 62 47 62 Q38 62 36 53 Q29 48 28 38 Z", c.body, c.line, 2.6)}
      <path d="M38 54 Q39 49 47 49 Q55 49 56 54 Q55 60 47 60 Q39 60 38 54 Z" fill="${B}"/>
      ${look(c, 37.5, 56.5, 41, 4.6)}<ellipse cx="47" cy="52.5" rx="3.2" ry="2.2" fill="${INK}"/>${ln("M47 55 Q47 58 43.6 57.6 M47 55 Q47 58 50.4 57.6", INK, 1.3)}
      ${dot(43, 29, 1.5, B)}${dot(51, 29, 1.5, B)}${dot(47, 33, 1.5, B)}
    </g>`; },

  // ── Acorn Critter — glossy nut body with a pointed tip, a scaled cap worn like a beret, stick arms and feet
  acorncritter: (c) => { const H = tint(c.body, .55), S = c.shade, W = ink(c); return `
    ${floorShadow(60, 107, 24)}
    <g class="breathe">
      ${tube("M49 92 L46 104 L40 105 M71 92 L74 104 L80 105", S, c.line, 4)}
      ${tube("M34 72 Q22 74 18 62 M86 72 Q98 74 102 62", S, c.line, 4)}
      ${shape("M29 48 Q26 88 52 98 L60 106 L68 98 Q94 88 91 48 Z", c.body, c.line, 2.6)}
      <path d="M86 60 Q86 86 64 97 L60 103 L55 98 Q78 88 80 54 Z" fill="${S}" opacity=".5"/>
      ${ln("M36 62 Q36 74 42 82", H, 3.4, .8)}
      ${look(c, 49, 71, 67, 5)}${cheeks(42, 78, 77, 3.2)}${laugh(60, 75, 5)}
    </g>
    <g class="head-tilt">
      ${ln("M60 22 Q60 14 67 9", c.line, 8)}${ln("M60 22 Q60 14 67 9", S, 3.6)}
      ${shape("M20 50 Q18 20 60 19 Q102 20 100 50 Q98 58 90 56 Q60 62 30 56 Q22 58 20 50 Z", S, c.line, 2.6)}
      ${[[32, 27, 4, 14], [24, 36, 6, 12], [23, 46, 6, 12.4]].map(([x, y, n, d]) => ln(Array.from({ length: n }, (_, i) => `M${f1(x + i * d)} ${y} q${f1(d / 2)} 9 ${d} 0`).join(" "), c.line, 1.5, .6)).join("")}
      ${ln("M28 38 Q32 27 46 24", tint(S, .45), 2.6, .8)}
    </g>`; },

  // ── Pinecone Critter — cone built of overlapping woody scales, a round face peeking out in the middle, needle sprig
  pineconecritter: (c) => { const B = belly(c), S2 = tint(c.body, .25);
    const rows = [[93, 19, 3], [84, 27, 4], [74, 32, 5], [63, 33, 6], [52, 29, 5], [41, 23, 4], [30, 15, 3]]; return `
    ${floorShadow(60, 107, 24)}
    <g class="tail-wag">${ln("M60 20 L43 9 M60 20 L51 7 M60 20 L69 7 M60 20 L77 9", c.line, 4.4)}${ln("M60 20 L43 9 M60 20 L51 7 M60 20 L69 7 M60 20 L77 9", c.shade, 1.8)}</g>
    <g class="breathe">
      ${shape("M60 16 Q84 34 86 66 Q84 94 60 100 Q36 94 34 66 Q36 34 60 16 Z", c.shade, c.line)}
      ${rows.map(([y, hw, n], r) => { let d = "", v = ""; for (let i = 0; i < n; i++) { const w = hw * 2 / n, x = 60 - hw + w * i, q = (t) => f1(x + w * t); d += `M${q(.12)} ${y - 11} Q${q(-.16)} ${y + 1} ${q(.2)} ${y + 5} L${q(.5)} ${y + 8} L${q(.8)} ${y + 5} Q${q(1.16)} ${y + 1} ${q(.88)} ${y - 11} Z`; v += `M${q(.36)} ${y + 2.4} L${q(.5)} ${y + 4} L${q(.64)} ${y + 2.4}`; } return shape(d, r % 2 ? c.body : S2, c.line, 1.8) + ln(v, c.line, 1.4, .5); }).join("")}
      <path d="M60 11 Q73 18 74 27 Q60 33 46 27 Q47 18 60 11 Z" fill="${c.body}" stroke="${c.line}" stroke-width="2" stroke-linejoin="round"/>
      ${shape("M44 106 Q42 95 51 95 Q59 96 58 107 Z M62 107 Q61 96 69 95 Q78 95 76 106 Z", c.shade, c.line, 2.2)}
      <ellipse cx="60" cy="65" rx="20" ry="17" fill="${B}" stroke="${c.line}" stroke-width="2.2"/>
      ${ceye(51.5, 63, 4.8)}${ceye(68.5, 63, 4.8)}${cheeks(46, 74, 71, 2.8)}<ellipse cx="60" cy="68" rx="2.2" ry="1.6" fill="${INK}"/>${smile(60, 69.5, 2.8)}
    </g>`; },

  // ── Berry Sprite — raspberry of plump shiny drupelets with a star of sepals, a face on the front, tiny feet
  berrysprite: (c) => { const H = tint(c.body, .7), W = ink(c);
    const bead = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${c.line}" stroke-width="2"/><circle cx="${f1(x - r * .35)}" cy="${f1(y - r * .4)}" r="${f1(r * .26)}" fill="${H}"/>`; return `
    ${floorShadow(60, 107, 24)}
    <g class="breathe">
      ${tube("M50 98 V104 M70 98 V104", c.shade, c.line, 6)}
      ${shape("M28 50 Q30 84 60 100 Q90 84 92 50 Q76 32 60 32 Q44 32 28 50 Z", c.shade, c.line)}
      ${[[30, 48], [90, 48], [31, 64], [89, 64], [38, 79], [82, 79], [49, 90], [71, 90]].map(([x, y]) => bead(x, y, 9.4, c.shade)).join("")}
      ${[[44, 42], [60, 40], [76, 42], [60, 95]].map(([x, y]) => bead(x, y, 9.4, c.body)).join("")}
      <circle cx="60" cy="65" r="22" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>
      ${ln("M43 60 Q45 51 53 48", H, 3, .9)}
      ${look(c, 51, 69, 65, 5)}${cheeks(45, 75, 74, 3)}${laugh(60, 73, 4.6)}
    </g>
    <g class="head-tilt">
      ${[-178, -150, -30, -2, 30, 150, 90].map((a) => petal(60, 30, a, 2, a === 90 ? 16 : 30, a === 90 ? 6 : 8, tint(c.shade, .3), c.line, 2)).join("")}
      ${ln("M60 30 Q60 18 68 11", c.line, 7)}${ln("M60 30 Q60 18 68 11", tint(c.shade, .3), 3)}
    </g>`; },

  // ── Leaf Fairy — chibi fairy with a leaf cap, a petal skirt, waving arms and two pairs of leaf wings (float)
  leaffairy: (c) => { const B = belly(c), P = tint(c.body, .45); return `
    ${floorShadow(60, 109, 18)}
    <g class="tail-wag">
      ${leaf(58, 70, 16, 46, P, c.line, 2.2, .4)}${leaf(62, 70, 104, 46, P, c.line, 2.2, .4)}
      ${leaf(58, 74, 22, 92, P, c.line, 2.2, .36)}${leaf(62, 74, 98, 92, P, c.line, 2.2, .36)}
    </g>
    <g class="breathe">
      ${tube("M55 90 L53 103 M65 90 L67 103", B, c.line, 4.4)}
      ${tube("M53 69 Q42 74 39 66 M67 69 Q78 74 81 66", B, c.line, 4)}
      ${[125, 55, 105, 75, 90].map((a) => petal(60, 70, a, 0, 28, 9, a % 10 ? c.shade : c.body, c.line, 2)).join("")}
      ${shape("M52 62 H68 L69 78 Q60 82 51 78 Z", c.body, c.line, 2.2)}
    </g>
    <g class="head-tilt">
      ${shape("M38 44 L28 38 L36 53 Z M82 44 L92 38 L84 53 Z", B, c.line, 2)}
      <circle cx="60" cy="44" r="23" fill="${B}" stroke="${c.line}" stroke-width="2.4"/>
      ${shape("M34 46 Q32 16 60 15 Q88 16 86 46 Q80 42 77 34 Q71 43 67 33 Q60 43 54 33 Q48 43 43 34 Q40 42 34 46 Z", c.shade, c.line, 2.4)}
      ${ln("M60 32 V20 M46 32 Q46 24 51 19 M74 32 Q74 24 69 19", c.line, 1.2, .5)}
      ${ln("M60 16 Q60 10 65 7.5", c.line, 3)}
      ${ceye(51, 49, 5)}${ceye(69, 49, 5)}${cheeks(44, 76, 57, 3)}${ln("M56 58 Q60 62 64 58", INK, 1.9)}
    </g>`; },

  // ── Bloom Bird — plump songbird in profile, a flower on its crown, a fan of petals for a tail and a petal wing
  bloombird: (c) => { const B = belly(c), P = tint(c.body, .4); return `
    ${floorShadow(56, 108, 24)}
    <g class="tail-wag">${[-52, -30, 14, -8].map((a) => petal(72, 80, a, 0, 41, 9, a % 4 ? c.shade : P, c.line, 2.2)).join("")}</g>
    <g class="breathe">
      ${ln("M48 94 L47 105 M39 107 L47 104.6 L54 107 M65 94 L66 105 M58 107 L66 104.6 L73 107", c.line, 5.6)}${ln("M48 94 L47 105 M39 107 L47 104.6 L54 107 M65 94 L66 105 M58 107 L66 104.6 L73 107", BEAK, 2.8)}
      ${shape("M23 52 Q22 26 46 25 Q66 26 70 46 Q74 58 88 66 Q90 90 66 98 Q40 102 28 82 Q20 68 23 52 Z", c.body, c.line, 2.6)}
      <path d="M25 62 Q34 58 42 66 Q50 80 62 97 Q42 99 30 82 Q25 73 25 62 Z" fill="${B}"/>
      ${ln("M31 71 q3 3 6 0 M35 79 q3 3 6 0 M43 87 q3 3 6 0 M44 78 q3 3 5 0 M52 93 q3 2 5 0", c.shade, 1.9)}${ln("M31 34 q3 -4 7 -5 M64 40 q1 4 3 7", tint(c.body, .55), 2.4)}
      ${leaf(52, 66, 90, 88, c.shade, c.line, 2.2, .24)}${leaf(50, 65, 92, 78, P, c.line, 2.2, .24)}${leaf(49, 64, 86, 67, c.shade, c.line, 2.2, .26)}
      ${[205, 160, 115, 70, 25].map((a) => petal(48, 66, a, 0, 12, 5, B, c.line, 1.7)).join("")}${dot(48, 66, 3.6, "#f6cf52")}
      ${shape("M26 54 L14 58 Q20 64 28 61 Z", deepen(BEAK, .25), c.line, 1.9)}${shape("M27 46 Q15 48 9 56 Q19 58 28 57 Q31 51 27 46 Z", BEAK, c.line, 2)}${ln("M22 51.6 l2 -.4", c.line, 1.6)}${ln("M35 40 Q40 36.6 45 39", c.line, 2)}
      ${lum(c.body) < .36 ? `<ellipse cx="41" cy="48" rx="7" ry="7.6" fill="#eef1f4"/>` : ""}${ceye(41, 48, 5)}${dot(36, 60, 3.4, ROSE, .5)}
    </g>
    <g class="head-tilt">
      ${[0, 60, 120, 180, 240, 300].map((a) => petal(54, 24, a - 90, 2, 17, 8, P, c.line, 1.9)).join("")}
      <circle cx="54" cy="24" r="4.6" fill="#f6cf52" stroke="${c.line}" stroke-width="1.6"/>
    </g>`; },

  // ── Spore Puff — dandelion clock: a downy round body ringed by little seed parasols, a leafy stem for a tail (float)
  sporepuff: (c) => { const B = belly(c), T = tint(c.body, .62); return `
    ${floorShadow(60, 109, 16)}
    <g class="tail-wag">${tube("M60 76 Q66 92 56 103", c.shade, c.line, 4.4)}${leaf(61, 90, 84, 97, c.shade, c.line, 2, .3)}${leaf(61, 92, 38, 88, c.shade, c.line, 2, .3)}</g>
    <g class="breathe">
      ${Array.from({ length: 16 }, (_, i) => { const a = (i * 22.5 + 11) * Math.PI / 180, p = (r, o) => `${f1(60 + r * Math.cos(a + o))} ${f1(50 + r * Math.sin(a + o))}`; return ln(`M${p(20, 0)} L${p(35, 0)} M${p(35, 0)} L${p(41, -.14)} M${p(35, 0)} L${p(42, 0)} M${p(35, 0)} L${p(41, .14)}`, T, 1.7) + `<circle cx="${p(35, 0).split(" ")[0]}" cy="${p(35, 0).split(" ")[1]}" r="1.7" fill="${c.body}"/>`; }).join("")}
      ${pom(60, 50, 26, c.body, c.line, 16, 2.4)}
      ${ln("M42 40 q3 -4 7 -3 M55 32 q4 -3 8 0 M72 37 q4 1 5 5", T, 1.8, .7)}
      <ellipse cx="60" cy="54" rx="18" ry="14.5" fill="${B}"/>
      ${ceye(52, 51, 4.8)}${ceye(68, 51, 4.8)}${cheeks(46, 74, 58.5, 2.8)}${laugh(60, 57, 4)}
    </g>`; },

  // ── Ivy Wisp — little ghost of green light with a curled tip and a trailing hem, wound with a garland of ivy (float)
  ivywisp: (c) => { const W = ink(c), G = deepen(c.shade, .25);
    const ivy = (x, y, s, r) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${f1(s)})">${shape("M0 0 Q-5 1 -9 -1 Q-8 -5 -11 -8 Q-6 -8 -5 -11 Q-3 -15 0 -19 Q3 -15 5 -11 Q6 -8 11 -8 Q8 -5 9 -1 Q5 1 0 0 Z", G, c.line, 1.8)}${ln("M0 -1 V-14 M0 -2 L-7 -6 M0 -2 L7 -6", tint(c.shade, .45), 1)}</g>`; return `
    ${floorShadow(60, 109, 18)}
    <g class="tail-wag">
      ${ln("M36 66 C24 70 17 64 19 53 M84 66 C96 70 103 64 101 53", c.line, 6)}${ln("M36 66 C24 70 17 64 19 53 M84 66 C96 70 103 64 101 53", tint(c.shade, .2), 2.8)}
      ${ivy(19, 56, 1, -16)}${ivy(101, 56, 1, 16)}${ivy(26, 67, .6, 200)}${ivy(94, 67, .6, 160)}
    </g>
    <g class="breathe">
      ${shape("M56 7 C60 17 50 22 42 31 C30 44 27 62 35 76 C41 87 54 87 57 95 C59 101 52 105 43 104 C58 112 78 108 83 95 C85 88 85 84 88 77 C96 60 92 43 80 31 C72 24 73 12 56 7 Z", c.body, c.line, 2.6)}
      <path d="M40 74 C46 82 60 82 64 92 C66 100 60 105 54 106 C68 108 78 103 80 94 C82 87 82 83 84 77 C70 86 52 84 40 74 Z M60 11 C70 16 68 26 74 31 C66 32 58 30 56 25 C61 21 62 16 60 11 Z" fill="${tint(c.body, .5)}" opacity=".8"/>
      ${look(c, 49, 71, 53, 5.6)}${cheeks(41, 79, 62, 3.4)}${laugh(60, 60, 4.6)}
    </g>
    <g class="head-tilt">${ln("M38 36 Q60 46 83 36", c.line, 3)}${ivy(42, 39, .8, -28)}${ivy(60, 43, 1, 0)}${ivy(78, 39, .8, 28)}</g>
    ${ln("M36 78 Q60 92 87 78", c.line, 3)}${ivy(45, 81, .8, 190)}${ivy(61, 83, .9, 180)}${ivy(77, 81, .8, 170)}`; },

  // ── Root Golem — gnarled stump with a ringed top, brows of bark, arms and legs of twisting roots, one fresh sprout
  rootgolem: (c) => { const D = c.shade, R = tint(c.body, .55), W = ink(c);
    const arm = tube("M34 62 Q14 58 13 78 Q13 86 9 92 M13 78 Q18 86 18 93 M13 78 Q24 82 27 88", c.body, c.line, 6), leg = tube("M46 92 Q42 102 28 105 M48 94 Q48 102 44 106", c.body, c.line, 7); return `
    ${floorShadow(60, 107, 38)}
    <g class="tail-wag">${ln("M66 24 Q66 16 70 12", c.line, 3.4)}${leaf(70, 14, 56, 7, D, c.line, 1.8, .4)}${leaf(70, 14, 87, 8, D, c.line, 1.8, .4)}</g>
    <g class="breathe">
      ${arm}${mirror(arm)}${leg}${mirror(leg)}
      ${shape("M34 30 Q36 48 31 62 Q26 80 36 96 Q48 91 53 101 Q60 106 67 101 Q72 91 84 96 Q94 80 89 62 Q84 48 86 30 Z", c.body, c.line, 2.6)}
      ${ln("M41 38 Q42 50 38 60 M79 38 Q78 50 82 62 M36 74 Q35 82 40 89 M84 74 Q85 82 80 89 M52 90 Q56 86 60 92 Q64 86 68 90", D, 2, .9)}
      <ellipse cx="60" cy="30" rx="26" ry="8.4" fill="${R}" stroke="${c.line}" stroke-width="2.4"/>
      ${ln("M42 30 Q42 25.4 60 25.4 Q78 25.4 78 30 Q78 34.6 60 34.6 Q46 34.4 45 31 M52 30 Q52 28 60 28 Q68 28 68 30 Q68 32 60 32", c.line, 1.3, .6)}
      ${shape("M42 48 Q50 44 57 51 M78 48 Q70 44 63 51", "none", c.line, 3.6)}
      ${look(c, 50, 70, 59, 5)}
      ${shape("M48 73 Q60 68 72 73 Q70 85 60 85 Q50 85 48 73 Z", deepen(D, .6), c.line, 2)}<path d="M52 72.5 H57 V77 H52.6 Z M63 72.5 H68 L67.4 77 H63 Z" fill="#fdf8ec"/>
    </g>`; },

  // ── Petal Moth — furry little moth with four broad petal wings marked with rings, plumed antennae (float)
  petalmoth: (c) => { const B = belly(c), P = tint(c.body, .35), T = tint(c.body, .7);
    const wing = shape("M56 52 Q46 18 14 16 Q6 34 16 52 Q30 66 56 60 Z", P, c.line, 2.4) + shape("M56 60 Q26 58 18 78 Q20 98 38 98 Q54 92 58 70 Z", c.shade, c.line, 2.4)
      + ln("M50 52 Q36 34 20 26 M48 56 Q34 50 18 44 M50 66 Q36 72 28 84 M53 70 Q46 82 40 91", c.line, 1.4, .4)
      + `<circle cx="27" cy="37" r="7.4" fill="${T}" stroke="${c.line}" stroke-width="1.6"/><circle cx="27" cy="37" r="3.4" fill="${deepen(c.shade, .35)}"/><circle cx="33" cy="82" r="4.6" fill="${T}" stroke="${c.line}" stroke-width="1.4"/>`; return `
    ${floorShadow(60, 109, 18)}
    <g class="tail-wag">${wing}${mirror(wing)}</g>
    <g class="breathe">
      ${shape("M51 66 Q48 88 60 101 Q72 88 69 66 Z", c.body, c.line, 2.4)}
      ${ln("M51.5 78 Q60 82 68.5 78 M53 86 Q60 90 67 86 M56 94 Q60 96 64 94", c.line, 1.5, .5)}
      ${pom(60, 64, 14, T, c.line, 10, 2)}
    </g>
    <g class="head-tilt">
      ${[[1, 0], [-1, 120]].map(([s, o]) => { const x = (v) => f1(o + s * v); return ln(`M${x(54)} 36 Q${x(50)} 20 ${x(38)} 11`, c.line, 2.4) + ln([[52, 28], [49, 22], [45, 17]].map(([a, b]) => `M${x(a)} ${b} l${-6 * s} 0 M${x(a)} ${b} l${2 * s} -6`).join(" "), c.line, 1.8); }).join("")}
      ${pom(60, 47, 18, c.body, c.line, 14, 2.4)}
      <ellipse cx="60" cy="50" rx="14.6" ry="11" fill="${B}"/>
      ${ceye(53, 48, 4.6)}${ceye(67, 48, 4.6)}${cheeks(49, 71, 55.5, 2.2)}${ln("M57 55 Q60 58 63 55", INK, 1.8)}
    </g>`; },

  // ── Seed Pod — split pea-style pod standing upright, three round seeds inside, the middle one with a face, sprout on top
  seedpod: (c) => { const B = tint(c.body, .55), H = tint(c.body, .85); return `
    ${floorShadow(60, 107, 24)}
    <g class="tail-wag">${ln("M60 27 V16", c.line, 6)}${leaf(60, 18, 36, 14, c.shade, c.line, 2, .34)}${leaf(60, 18, 84, 14, c.shade, c.line, 2, .34)}${ln("M60 27 V17", c.shade, 2.6)}</g>
    <g class="breathe">
      ${shape("M44 103 Q41 95 50 94 Q58 95 57 104 Z M63 104 Q62 95 70 94 Q79 95 76 103 Z", c.shade, c.line, 2.2)}
      ${shape("M60 22 Q96 38 95 66 Q92 94 60 105 Q28 94 25 66 Q24 38 60 22 Z", c.body, c.line, 2.6)}
      ${shape("M60 28 Q83 44 82 65 Q80 88 60 99 Q40 88 38 65 Q37 44 60 28 Z", deepen(c.shade, .4), c.line, 2)}
      <circle cx="60" cy="43" r="9.6" fill="${B}" stroke="${c.line}" stroke-width="2.2"/><circle cx="60" cy="87" r="9" fill="${B}" stroke="${c.line}" stroke-width="2.2"/>
      <circle cx="60" cy="63" r="19.6" fill="${B}" stroke="${c.line}" stroke-width="2.4"/>
      ${ln("M54.6 39 q1 -2.6 3.6 -3 M55 85 q1 -3 4 -3.4 M45.5 57 Q48 49 55 47.4", H, 2.4)}
      ${ceye(52, 62, 4.8)}${ceye(68, 62, 4.8)}${cheeks(47, 73, 70, 2.8)}${ln("M55 70 Q60 75.5 65 70", INK, 2)}
      ${ln("M31 56 Q33 42 44 30 M89 74 Q86 85 76 93", tint(c.body, .4), 2.6, .8)}
    </g>`; },
};

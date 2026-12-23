// candy.js — BESPOKE hand-drawn SVG art for the CANDY batch (NADO Pets).
// Each pet is an animal or creature MADE OF its treat, so the treat is always the body and never an ornament.
// viewBox 0 0 120 120, all paint within 6..114. The candy itself takes the coat (c.body / c.shade / c.line);
// fixed accents are only the icing, sprinkles, cherry, gloss, cheeks, tongues and beaks.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, lum, smile } from "../pets-draw.js";

const ICING = "#fff7f2", CHERRY = "#e0564d", ROSE = "#f0788c", BEAK = "#f2a03b";
const SPR = ["#ff7aa8", "#ffd23f", "#5ec8e5", "#8ce99a", "#b98cff"];
const f1 = (n) => +n.toFixed(1);

const shape = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}" stroke-linejoin="round"/>`;
const ln = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const dot = (x, y, r, fill, o = 1) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const gloss = (d, w = 3, o = .6) => ln(d, "#fff", w, o);
// sprinkles from a fixed list of [x, y, dx, dy]
const sprinkles = (pts) => pts.map(([x, y, dx, dy], i) => ln(`M${x} ${y} l${dx} ${dy}`, SPR[i % SPR.length], 2.4)).join("");
// a rope of candy with bands across it: outline, fill, then the bands as dashes of the same path
const banded = (d, fill, line, band, w, dash) => tube(d, fill, line, w) + `<path d="${d}" fill="none" stroke="${band}" stroke-width="${w}" stroke-dasharray="${dash}"/>`;
// a disc with n curved pinwheel blades (lollipop, peppermint)
const pinwheel = (cx, cy, r, n, fill, twist = .9) => Array.from({ length: n }, (_, i) => {
  const a = i * 2 * Math.PI / n, b = a + Math.PI / n, p = (q, t) => `${f1(cx + q * Math.cos(t))} ${f1(cy + q * Math.sin(t))}`;
  return `<path d="M${cx} ${cy} Q${p(r * .6, a - twist)} ${p(r, a)} A${r} ${r} 0 0 1 ${p(r, b)} Q${p(r * .6, b - twist)} ${cx} ${cy} Z" fill="${fill}"/>`; }).join("");
// a pair of eyes; on a dark coat they sit in pale eyeballs so they never vanish
const look = (c, x1, x2, y, r = 4.6) => (lum(c.body) < .36 ? [x1, x2].map((x) => `<ellipse cx="${x}" cy="${y}" rx="${f1(r + 1.8)}" ry="${f1(r + 2.4)}" fill="#eef1f4"/>`).join("") : "") + ceye(x1, y, r) + ceye(x2, y, r);
const ink = (c) => lum(c.body) < .36 ? "#eef1f4" : INK;
const cheeks = (x1, x2, y, r = 3) => dot(x1, y, r, ROSE, .5) + dot(x2, y, r, ROSE, .5);
// a small open laughing mouth
const laugh = (x, y, w = 5) => `<path d="M${f1(x - w)} ${y} Q${x} ${f1(y + 1.6)} ${f1(x + w)} ${y} Q${f1(x + w - .6)} ${f1(y + w + 2)} ${x} ${f1(y + w + 2)} Q${f1(x - w + .6)} ${f1(y + w + 2)} ${f1(x - w)} ${y} Z" fill="${INK}"/><ellipse cx="${x}" cy="${f1(y + w)}" rx="${f1(w * .5)}" ry="1.8" fill="${ROSE}"/>`;
const nose = (x, y, rx = 3.4, ry = 2.4) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${INK}"/>`;

export const ART_CANDY = {
  // ── Gummy Bear — moulded jelly bear sitting square to us: round ears, stub paws on the tummy, light glowing through
  gummybear: (c) => { const L = tint(c.body, .32), W = ink(c); return `
    ${floorShadow(60, 107, 32)}
    <g class="breathe">
      ${shape("M34 66 Q24 78 28 92 Q18 92 17 100 Q18 108 32 107 Q46 106 48 100 H72 Q74 106 88 107 Q102 108 103 100 Q102 92 92 92 Q96 78 86 66 Z", c.body, c.line, 2.6)}
      <path d="M42 72 Q35 86 42 98 H78 Q85 86 78 72 Z" fill="${L}" opacity=".7"/>
      ${ln("M46 92 Q52 98 48 101 M74 92 Q68 98 72 101", c.line, 1.8, .6)}
      ${shape("M33 68 Q27 74 30 81 Q36 88 46 84 Q52 80 48 75 Q42 72 41 68 Z M87 68 Q93 74 90 81 Q84 88 74 84 Q68 80 72 75 Q78 72 79 68 Z", c.shade, c.line, 2.2)}
      ${gloss("M25 98 q4 -2 8 -1 M88 97 q4 -1 7 1 M34 76 q0 3 3 4", 2.6)}
    </g>
    <g class="head-tilt">
      ${shape("M30 40 Q18 32 23 20 Q31 8 45 17 Q60 11 75 17 Q89 8 97 20 Q102 32 90 40 Q96 72 60 73 Q24 72 30 40 Z", c.body, c.line, 2.6)}
      <circle cx="34" cy="24" r="5.4" fill="${L}"/><circle cx="86" cy="24" r="5.4" fill="${L}"/>
      <ellipse cx="60" cy="58" rx="15" ry="10.5" fill="${tint(c.body, .6)}"/>
      ${look(c, 46, 74, 44, 5)}${nose(60, 53, 4, 2.8)}${smile(60, 56, 3.2)}${cheeks(39, 81, 55, 3.2)}
      ${gloss("M37 37 Q40 25 52 21.5 M58 20.4 h2", 3.4)}
    </g>`; },

  // ── Candy Cane Serpent — striped cane bent into its hook, a snake's face on the hook end, tail curled on the ground
  candycaneserpent: (c) => { const W = ink(c), d = "M76 100 H56 Q38 100 38 82 L38 43 Q38 17 63 17 Q86 17 86 40 L86 46"; return `
    ${floorShadow(64, 107, 38)}
    <g class="breathe">${banded(d, c.body, c.line, ICING, 17, "8 11")}<path d="M64 91.5 H76 Q93 92 102 80 Q108 107 76 108.5 H64 Z" fill="${c.body}"/><path d="M80 91.4 L87 90.4 L90 106 L82 108 Z" fill="${ICING}"/>${ln("M64 90.8 H76 Q93 91 102 80 Q109 108 76 109.2 H64", c.line, 1.8)}${gloss("M33 88 V44 Q34 24 50 15", 2.6, .6)}</g>
    <g class="head-tilt">
      ${ln("M86 72 V80 M86 80 l-3.4 4 M86 80 l3.4 4", CHERRY, 2.2)}
      ${shape("M66 50 Q65 34 86 34 Q107 34 106 50 Q105 65 95 71 Q86 75 77 71 Q67 65 66 50 Z", c.body, c.line, 2.6)}
      <path d="M71 62 Q86 70 101 62 Q98 69 93 71 Q86 73 79 71 Q74 69 71 62 Z" fill="${belly(c)}"/>
      <path d="M81 35.4 H91 L88 43 H84 Z" fill="${ICING}"/>
      ${look(c, 76, 96, 51, 4.8)}${ln("M78 61.5 Q86 67 94 61.5", W === INK ? INK : c.line, 1.9)}${cheeks(71, 101, 58, 2.6)}
    </g>`; },

  // ── Cupcake Cat — kitten face in a swirl of frosting, ears and whiskers, a cherry on top, paws over a pleated cup
  cupcakecat: (c) => { const L = tint(c.body, .35), B = belly(c), W = ink(c); return `
    ${floorShadow(60, 107, 30)}
    <g class="tail-wag">${tube("M86 92 Q108 92 105 72 Q103 64 96 68", c.body, c.line, 7)}</g>
    <g class="breathe">
      ${shape("M28 72 L35 103 Q60 110 85 103 L92 72 Z", ICING, c.line, 2.6)}
      <path d="M36 73 L41 104.6 L48 106 L45 73 Z M55 73 L56 107 H64 L65 73 Z M75 73 L72 106 L79 104.6 L84 73 Z" fill="${c.shade}" opacity=".8"/>
      ${shape("M34 38 L30 12 L51 24 Z M86 38 L90 12 L69 24 Z", c.body, c.line)}
      <path d="M37 31 L34.5 18 L45 24.6 Z M83 31 L85.5 18 L75 24.6 Z" fill="#f7a9b6"/>
      ${shape("M26 78 Q14 74 20 62 Q18 50 30 48 Q28 36 40 34 Q42 22 60 20 Q78 22 80 34 Q92 36 90 48 Q102 50 100 62 Q106 74 94 78 Q86 84 78 78 Q69 85 60 78 Q51 85 42 78 Q34 84 26 78 Z", c.body, c.line, 2.6)}
      ${ln("M41 36 Q58 42 78 34 M31 49 Q36 52 40 52 M88 49 Q85 52 80 52", c.shade, 2.4, .8)}
      <ellipse cx="60" cy="66" rx="15" ry="9.4" fill="${B}"/>
      ${look(c, 46, 74, 56, 5)}<path d="M57 61 H63 L60 64.4 Z" fill="${ROSE}"/>${smile(60, 64, 3)}
      ${ln("M36 64 L22 61 M36 68 L22 70 M84 64 L98 61 M84 68 L98 70", W, 1.4, .8)}
      ${sprinkles([[30, 56, 3, -2], [51, 44, 3, 2], [68, 45, 3, -2], [90, 56, -2, -3], [27, 73, 3, 1], [89, 74, 3, -2]])}
      ${shape("M40 78 Q40 72 46 72 Q52 72 52 80 Q46 85 40 78 Z M68 80 Q68 72 74 72 Q80 72 80 78 Q74 85 68 80 Z", L, c.line, 2)}
    </g>
    <g class="head-tilt">${ln("M60 14 Q62 9 68 7.5", c.line, 2)}<circle cx="60" cy="19" r="6.4" fill="${CHERRY}" stroke="${c.line}" stroke-width="2"/>${dot(58, 17, 1.6, "#fff", .9)}</g>`; },

  // ── Donut Slime — ring donut melting into a slime puddle, dripping icing with sprinkles, a face under the hole
  donutslime: (c) => { const W = ink(c), L = tint(c.body, .72); return `
    ${floorShadow(60, 107, 46)}
    <g class="breathe">
      ${shape("M60 10 Q100 10 103 50 Q104 74 94 88 Q112 92 112 100 Q108 108 92 105 Q80 110 66 106 Q50 110 36 106 Q18 110 9 102 Q8 92 26 88 Q16 74 17 50 Q20 10 60 10 Z", c.body, c.line, 2.6)}
      <path d="M20 66 Q24 92 60 94 Q96 92 100 66 Q98 80 94 88 Q104 94 108 100 Q100 106 92 103 Q80 108 66 104 Q50 108 36 104 Q20 108 12 101 Q16 94 26 88 Q20 78 20 66 Z" fill="${c.shade}" opacity=".5"/>
      ${shape("M60 14 Q95 15 98 50 Q99 60 92 60 Q86 59 85 53 Q79 52 78 59 Q76 66 70 62 Q62 57 60 57 Q56 57 50 63 Q43 68 41 60 Q39 53 34 55 Q32 66 26 62 Q21 58 22 48 Q26 15 60 14 Z", L, c.line, 2)}
      ${shape("M60 29 Q74 30 74 42 Q73 54 60 54 Q47 54 46 42 Q46 30 60 29 Z", "#151b24", c.line, 2.4)}
      ${ln("M49 47 Q53 53.6 60 53.6 Q67 53.6 71 47", c.body, 3)}
      ${sprinkles([[33, 34, 3, -4], [44, 22, 4, 1], [58, 19, 1, 4], [73, 21, 4, 2], [85, 33, 1, 4], [30, 47, 1, 4], [82, 45, 4, -1], [39, 40, -2, -3], [79, 32, -3, 2], [65, 24, 3, -2]])}
      ${look(c, 47, 73, 75, 5)}${cheeks(38, 82, 83, 3.4)}${laugh(60, 80, 5)}
      ${gloss("M25 38 Q30 22 44 17", 2.8, .7)}${gloss("M17 100 q5 -2 9 -1", 2.4, .5)}
    </g>`; },

  // ── Cookie Golem — big chocolate-chip cookie with a bite out of its rim, crumb-cookie fists and stout feet
  cookiegolem: (c) => { const H = tint(c.body, .28), K = deepen(c.shade, .5), W = ink(c);
    const chip = (x, y, r) => `<path d="M${f1(x - r)} ${f1(y + r * .5)} Q${f1(x - r * .8)} ${f1(y - r)} ${x} ${f1(y - r)} Q${f1(x + r)} ${f1(y - r * .8)} ${f1(x + r)} ${f1(y + r * .4)} Q${x} ${f1(y + r * 1.3)} ${f1(x - r)} ${f1(y + r * .5)} Z" fill="${K}"/>` + ln(`M${f1(x - r * .4)} ${f1(y - r * .3)} h1`, tint(c.body, .5), 1.4, .7); return `
    ${floorShadow(60, 107, 34)}
    <g class="breathe">
      ${tube("M27 58 Q14 62 15 76 M93 58 Q106 62 105 76", c.body, c.line, 8)}
      <circle cx="16" cy="82" r="9.6" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/><circle cx="104" cy="82" r="9.6" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>${chip(14, 83, 2.6)}${chip(105, 80, 2.6)}
      ${shape("M36 88 H55 V103 Q45 110 33 105 Q32 96 36 88 Z M65 88 H84 Q88 96 87 105 Q75 110 65 103 Z", c.shade, c.line)}
      ${shape("M60 12 Q70 11 76 14 Q75 22 83 23 Q83 31 92 31 Q100 42 99 54 Q98 74 84 86 Q72 96 58 95 Q42 95 32 84 Q20 72 21 54 Q21 36 33 24 Q44 13 60 12 Z", c.body, c.line, 2.6)}
      <path d="M24 60 Q28 84 58 88 Q86 86 96 60 Q95 76 82 85 Q71 93 58 92.6 Q44 92 34 82 Q25 73 24 60 Z" fill="${c.shade}" opacity=".6"/>
      ${ln("M30 44 Q35 28 50 21", H, 3, .9)}
      ${chip(46, 30, 4.6)}${chip(65, 25, 4)}${chip(80, 41, 4.4)}${chip(32, 53, 4)}${chip(87, 63, 4)}${chip(38, 77, 4.2)}${chip(70, 82, 4)}${chip(61, 38, 3)}
      ${ln("M40 45 L53 49 M80 48 L68 50", c.line, 3)}
      ${look(c, 48, 73, 57, 5)}${ln("M51 71 Q60 76 70 70", W, 2.2)}${ln("M55 72.4 v3.6 h4.4 v-2.6", W, 1.6)}
    </g>`; },

  // ── Marshmallow Puff — plump pillow of marshmallow, toasted top, tiny arms and feet, blushing smile
  marshmallowpuff: (c) => { const L = tint(c.body, .45), W = ink(c); return `
    ${floorShadow(60, 107, 34)}
    <g class="breathe">
      ${shape("M36 94 Q34 101 29 103 Q26 108 33 108 H50 Q55 106 53 96 Z M84 94 Q86 101 91 103 Q94 108 87 108 H70 Q65 106 67 96 Z", c.shade, c.line)}
      ${tube("M24 66 Q13 66 11 56 M96 66 Q107 66 109 56", c.body, c.line, 7)}
      ${shape("M22 34 Q21 20 60 19 Q99 20 98 34 Q94 44 95 62 Q95 78 99 88 Q98 101 60 102 Q22 101 21 88 Q25 78 25 62 Q26 44 22 34 Z", c.body, c.line, 2.6)}
      <path d="M24 90 Q26 99 60 99.6 Q94 99 96 90 Q92 80 92 70 Q90 88 60 90 Q30 88 28 72 Q28 82 24 90 Z" fill="${c.shade}" opacity=".5"/>
      <ellipse cx="60" cy="33" rx="37" ry="12" fill="${L}" stroke="${c.line}" stroke-width="2.2"/>
      <path d="M34 32 Q36 25 50 26 Q58 22 68 25 Q84 25 86 32 Q84 39 70 38 Q60 42 50 39 Q36 40 34 32 Z" fill="${deepen(c.shade, .15)}" opacity=".6"/>
      ${ln("M46 31 q4 -3 9 -1 M64 34 q5 -3 9 -1", c.line, 1.5, .5)}
      ${look(c, 45, 75, 62, 5.4)}${cheeks(35, 85, 73, 4.2)}${ln("M53 72 Q56.5 77 60 72 Q63.5 77 67 72", W, 2.1)}
      ${gloss("M32 52 Q31 62 33 71", 3.2, .6)}
    </g>`; },

  // ── Lollipop Sprite — big swirl disc with a face in the middle, on a paper stick tied with a floppy bow
  lollipopsprite: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 18)}
    <g class="breathe">
      ${tube("M60 106 V74", ICING, c.line, 5)}
      ${shape("M58 88 Q44 100 38 107 L36 98 L30 98 Q40 88 58 85 Z M62 88 Q76 100 82 107 L84 98 L90 98 Q80 88 62 85 Z", c.shade, c.line, 2)}
    </g>
    <g class="head-tilt">
      <circle cx="60" cy="46" r="38" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/>
      ${pinwheel(60, 46, 36.4, 7, ICING)}
      <circle cx="60" cy="46" r="38" fill="none" stroke="${c.line}" stroke-width="2.6"/>
      <circle cx="60" cy="46" r="21" fill="${B}" stroke="${c.shade}" stroke-width="2.2"/>
      ${ceye(51.5, 44, 5)}${ceye(68.5, 44, 5)}${cheeks(45, 75, 52, 3)}${laugh(60, 51, 4.6)}
      ${gloss("M29 38 Q33 23 47 16", 3.6, .8)}
    </g>
    <g class="tail-wag">
      ${shape("M58 87 Q40 72 32 78 Q28 88 34 96 Q44 100 58 90 Z M62 87 Q80 72 88 78 Q92 88 86 96 Q76 100 62 90 Z", c.body, c.line, 2.3)}
      ${ln("M54 88 Q44 84 38 86 M66 88 Q76 84 82 86", c.line, 1.4, .5)}
      <rect x="54" y="82" width="12" height="12" rx="4" fill="${c.shade}" stroke="${c.line}" stroke-width="2.2"/>
    </g>`; },

  // ── Jelly Bean Bug — a glossy bean of a beetle in profile, six little boots, ball antennae, small sugar wings
  jellybeanbug: (c) => { const L = tint(c.body, .6), W = ink(c); return `
    ${floorShadow(60, 107, 42)}
    <g class="tail-wag">
      ${shape("M66 44 Q66 16 88 12 Q102 18 94 36 Q86 48 70 50 Z", L, c.line, 2.2)}${shape("M60 46 Q50 20 66 10 Q80 14 78 32 Q74 46 66 50 Z", L, c.line, 2.2)}
      ${ln("M70 42 Q74 28 84 22 M66 42 Q64 28 67 20", c.line, 1.3, .5)}
    </g>
    <g class="breathe">
      ${tube("M36 88 L32 101 M56 90 V102 M78 88 L82 101", c.shade, c.line, 5)}
      ${ln("M27 103.5 H34 M51 104.5 H58 M83 103.5 H78", c.line, 6)}
      ${shape("M12 66 Q12 42 38 40 Q50 40 60 46 Q72 52 84 44 Q104 38 109 58 Q112 82 90 92 Q62 101 34 94 Q12 88 12 66 Z", c.body, c.line, 2.6)}
      <path d="M16 74 Q34 88 62 86 Q92 84 107 66 Q106 82 89 89.6 Q62 98 35 91.6 Q18 87 16 74 Z" fill="${c.shade}" opacity=".6"/>
      ${dot(72, 64, 3.4, c.shade)}${dot(86, 57, 4, c.shade)}${dot(94, 71, 3, c.shade)}${dot(80, 76, 2.6, c.shade)}
      ${look(c, 27, 47, 64, 5)}${cheeks(20, 54, 73, 3)}${laugh(37, 72, 4.2)}
      ${gloss("M22 52 Q28 45.6 40 46", 3.6, .8)}${gloss("M88 48.6 q8 -1.6 13 5", 3, .6)}
    </g>
    <g class="head-tilt">${ln("M31 43 Q28 26 17 21 M43 42 Q45 26 38 14", c.line, 2.6)}<circle cx="16" cy="20" r="5" fill="${c.shade}" stroke="${c.line}" stroke-width="2"/><circle cx="38" cy="13" r="5" fill="${c.shade}" stroke="${c.line}" stroke-width="2"/></g>`; },

  // ── Chocolate Hound — long-eared hound of moulded chocolate, bar squares on its chest, still sitting in torn foil
  chocolatehound: (c) => { const H = tint(c.body, .3), D = c.shade, M = tint(c.body, .62); return `
    ${floorShadow(60, 107, 34)}
    <g class="tail-wag">${tube("M84 84 Q102 80 104 62", c.body, c.line, 7)}</g>
    <g class="breathe">
      ${shape("M34 62 Q30 80 28 104 H92 Q90 80 86 62 Z", c.body, c.line, 2.6)}
      ${[[45, 66], [61, 66], [44, 80], [61, 80]].map(([x, y]) => shape(`M${x} ${y} h14.6 v12 h-14.6 Z`, D, c.line, 1.6) + ln(`M${x + 2.6} ${y + 9} V${y + 2.6} H${x + 11.6}`, H, 1.6, .8)).join("")}
      ${shape("M24 86 L33 92 L40 84 L49 92 L58 85 L67 92 L77 84 L86 92 L96 86 L94 104 Q60 111 26 104 Z", "#dfe5ec", c.line)}
      ${ln("M34 98 L40 91 L44 101 M56 92 L60 102 L68 97 M80 91 L78 102 M86 98 L90 94", "#9aa6b4", 1.6)}
    </g>
    <g class="head-tilt">
      ${shape("M34 34 Q34 12 60 12 Q86 12 86 34 Q88 48 80 58 Q74 69 60 69 Q46 69 40 58 Q32 48 34 34 Z", c.body, c.line, 2.6)}
      ${shape("M41 16 Q24 14 18 34 Q12 56 17 70 Q22 78 30 72 Q40 60 40 44 Q40 30 45 22 Z M79 16 Q96 14 102 34 Q108 56 103 70 Q98 78 90 72 Q80 60 80 44 Q80 30 75 22 Z", D, c.line, 2.4)}
      <path d="M55 13.4 H65 L63 38 Q74 46 74 56 Q70 66 60 66 Q50 66 46 56 Q46 46 57 38 Z" fill="${M}"/>
      ${look(c, 48, 72, 38, 4.8)}${nose(60, 49, 5.4, 3.8)}${dot(58.4, 47.8, 1.1, "#fff", .8)}
      ${shape("M56.6 58 H63.4 V64 Q60 68.6 56.6 64 Z", ROSE, INK, 1.3)}${ln("M60 52 V56 Q55 61 50 57 M60 56 Q65 61 70 57", INK, 1.8)}
      ${gloss("M24 34 Q21 46 21.6 58", 2.8, .5)}
    </g>`; },

  // ── Ice Cream Cone — one generous scoop with a face, melting over a crossed waffle cone, cherry and wafer on top
  icecreamcone: (c) => { const K = tint(c.shade, .28), W = ink(c); return `
    ${floorShadow(60, 107, 16)}
    <g class="breathe">
      ${shape("M34 60 H86 L64 104 Q60 109 56 104 Z", K, c.line, 2.6)}
      ${ln("M42 66 L66 98 M55 66 L72 87 M69 66 L78 77 M78 66 L54 98 M65 66 L48 88 M51 66 L42 77", c.line, 1.6, .6)}
    </g>
    <g class="head-tilt">
      ${shape("M76 28 L92 6.6 L101 13 L86 34 Z", K, c.line, 2.2)}${ln("M82 25 L95 10 M88 28 L92 14 M85 20 L92 25", c.line, 1.2, .5)}
      ${shape("M28 62 Q16 62 19 50 Q20 16 60 15 Q100 16 101 50 Q104 62 92 62 Q90 74 84 72 Q79 70 79 62 Q74 66 70 64 Q69 82 62 82 Q55 82 55 65 Q48 68 43 63 Q42 72 36 71 Q30 70 28 62 Z", c.body, c.line, 2.6)}
      <path d="M22 53 Q40 62 60 60 Q82 60 98 52 Q100 60 91 59 Q88 70 84 69 Q81 67 81 59 Q75 63 68 61 Q67 79 62 79 Q58 79 58 61 Q48 65 41 60 Q40 69 36 68 Q32 67 30 59 Q20 60 22 53 Z" fill="${c.shade}" opacity=".5"/>
      ${look(c, 47, 73, 42, 5.2)}${cheeks(38, 82, 50, 3.4)}${laugh(60, 48, 4.8)}
      ${sprinkles([[36, 30, 4, -2], [48, 23, 3, 3], [72, 26, 4, 1], [87, 38, 1, 4], [29, 42, 1, 4], [59, 30, 4, -1]])}
      ${gloss("M27 38 Q31 25 42 20", 3.2, .7)}
      ${ln("M57 9 Q55 7 50 7", c.line, 2)}<circle cx="58" cy="14" r="6.8" fill="${CHERRY}" stroke="${c.line}" stroke-width="2"/>${dot(55.8, 12, 1.7, "#fff", .9)}
    </g>`; },

  // ── Popcorn Puff — a face of popped corn heaped above a striped carton, one kernel jumping out of each side
  popcornpuff: (c) => { const L = tint(c.body, .45), LL = tint(c.body, .75);
    const kernel = (x, y, s, r) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${f1(s)})">${shape("M-10 4 Q-17 -2 -10 -8 Q-9 -17 0 -14 Q9 -18 11 -8 Q18 -2 11 5 Q9 13 0 10 Q-8 14 -10 4 Z", L, c.line, 2.4)}${ln("M-5 -4 Q-1 -8 2 -3 M3 3 Q7 0 8 -4", c.shade, 2, .9)}</g>`; return `
    ${floorShadow(60, 107, 28)}
    <g class="breathe">
      ${kernel(27, 50, .9, -20)}${kernel(93, 50, .9, 25)}${kernel(33, 33, .9, 30)}${kernel(87, 33, .9, 70)}${kernel(48, 21, .9, 10)}${kernel(72, 21, .9, 120)}
      ${shape("M36 62 Q24 54 31 44 Q29 32 42 32 Q47 22 60 26 Q73 22 78 32 Q91 32 89 44 Q96 54 84 62 Q74 74 60 70 Q46 74 36 62 Z", LL, c.line, 2.5)}
      ${ln("M42 38 Q46 33 51 36 M70 35 Q75 33 78 38", c.body, 2.6)}
      ${ceye(49, 48, 5)}${ceye(71, 48, 5)}${cheeks(41, 79, 56, 3.2)}${laugh(60, 54, 4.8)}
      ${kernel(33, 62, .62, 40)}${kernel(87, 62, .62, 10)}
      ${shape("M25 66 Q31 71 36.6 66 Q42.5 71 48.2 66 Q54 71 60 66 Q66 71 71.8 66 Q77.5 71 83.4 66 Q89 71 95 66 L86 104 Q60 109 34 104 Z", ICING, c.line, 2.6)}
      <path d="M26.6 68.4 Q31 71 36.6 67.4 L42.6 104.6 L34.8 103 Z M48.2 67.4 Q54 71 60 67.4 V106.6 L51.4 106 Z M71.8 67.4 Q77.5 71 83.4 67.4 L77.4 104.6 L68.6 106 Z" fill="${c.body}"/>
      <ellipse cx="60" cy="86" rx="12" ry="9" fill="${ICING}" stroke="${c.shade}" stroke-width="2.2"/><path d="M60 92 Q50 85 55 81 Q59 80 60 84 Q61 80 65 81 Q70 85 60 92 Z" fill="${c.shade}"/>
    </g>`; },

  // ── Pretzel Snake — a snake tied in a pretzel knot, coarse salt on its back, head and tail resting on the lower bend
  pretzelsnake: (c) => { const H = tint(c.body, .45), W = ink(c); return `
    ${floorShadow(60, 107, 42)}
    <g class="breathe">
      ${tube("M22 94 C44 88 64 70 69 48 C73 20 105 22 104 50 C103 78 84 97 60 97 C36 97 17 78 16 50 C15 22 47 20 51 48 C55 68 70 82 86 86", c.body, c.line, 13)}
      ${tube("M51 48 C55 68 70 82 86 86", c.body, c.line, 13)}<path d="M49 37 L51.8 52" stroke="${c.body}" stroke-width="13" fill="none"/>
      ${ln("M13 44 Q14 30 26 27 M73 40 Q76 29 86 27 M40 93 Q50 97.6 62 97 M57 60 Q62 70 72 77", H, 3, .9)}
      ${[[18, 62], [28, 80], [46, 36], [36, 26], [100, 38], [102, 60], [93, 78], [66, 60], [54, 76], [61, 95], [80, 32], [44, 93]].map(([x, y], i) => `<rect x="${x - 1.7}" y="${y - 1.7}" width="3.4" height="3.4" rx=".8" fill="#fff" transform="rotate(${i * 25} ${x} ${y})"/>`).join("")}
    </g>
    <g class="tail-wag">${shape("M34 85 Q18 88 8 100 Q22 103 37 95 Z", c.body, c.line, 2.4)}</g>
    <g class="head-tilt">
      ${ln("M91 100 V107 M91 107 l-3 3.4 M91 107 l3 3.4", CHERRY, 2.2)}
      ${shape("M72 84 Q72 69 91 69 Q110 69 110 84 Q109 96 100 100 Q91 104 82 100 Q73 96 72 84 Z", c.body, c.line, 2.6)}
      <path d="M77 93 Q91 100 105 93 Q99 101 91 101 Q83 101 77 93 Z" fill="${H}"/>
      ${look(c, 82, 100, 84, 4.6)}${ln("M84 93 Q91 98 98 93", W === INK ? INK : c.line, 1.9)}
    </g>`; },

  // ── Waffle Turtle — turtle under a domed waffle with deep pockets, a pat of butter on top and syrup running down
  waffleturtle: (c) => { const H = tint(c.body, .3), P = deepen(c.shade, .22), W = ink(c), SY = "#8a4a1c"; return `
    ${floorShadow(64, 107, 44)}
    <g class="tail-wag">${shape("M96 84 Q110 84 114 94 Q104 97 94 92 Z", H, c.line, 2.2)}</g>
    <g class="breathe">
      ${shape("M76 84 H94 Q94 94 90 100 Q92 107 86 107.4 H72 Q68 103 74 100 Z M54 86 H70 Q68 96 64 100 Q65 107 60 107.4 H48 Q44 103 50 100 Z", c.shade, c.line, 2.2)}
      ${shape("M84 82 Q104 80 106 90 Q106 97 101 101 Q103 108 97 108 H82 Q77 107 79 102 Q83 100 84 96 Z M34 84 H56 Q56 95 49 101 Q50 108 44 108 H28 Q23 107 25 102 Q32 98 34 84 Z", H, c.line, 2.4)}${ln("M30 107 v-3 M35 107 v-3 M40 107 v-3 M84 107 v-3 M89 107 v-3", c.line, 1.4)}${ln("M38 94 q4 2.6 8 0 M90 93 q4 2.6 8 0", c.shade, 1.8)}
      ${shape("M28 82 Q26 24 67 22 Q108 24 106 82 Z", c.body, c.line, 2.6)}
      ${["M37 50 Q41 40 49 34 L52 46 L50 52 L36 54 Z", "M56 31 Q62 28 72 28.6 L73 47 H57 Z", "M80 31 Q91 36 96 50 L94 53 L82 50 Z", "M34 60 L50 58 V74 H33 Z", "M57 57 H74 V74 H57 Z", "M81 57 L98 59 L101 74 H81 Z"].map((d) => shape(d, P, c.line, 1.5)).join("")}
      ${ln("M59 45 V33 M35 72 V62 M59 72 V59 M83 72 V59", H, 1.6, .7)}
      ${shape("M46 36 Q44 24 66 21 Q92 22 92 36 Q93 47 88 47 Q83 47 83 38 Q78 34 75 40 Q75 58 70 58 Q65 58 65 42 Q62 36 58 40 Q57 50 52 49 Q47 48 46 36 Z", SY, c.line, 2.2)}
      ${gloss("M51 32 Q54 27 62 25", 2.4, .6)}
      ${shape("M56 14 L76 11 L84 18 L82 26 L62 29 L56 22 Z", "#ffe27a", c.line, 2.2)}${ln("M57 15 L64 21 L83 18.6 M64 21 L63 28", c.line, 1.4, .5)}
      ${shape("M24 78 Q66 88 110 78 Q113 88 104 90 Q66 97 30 90 Q22 88 24 78 Z", H, c.line, 2.4)}
    </g>
    <g class="head-tilt">
      ${shape("M34 92 Q22 94 12 86 Q4 74 10 62 Q18 50 32 56 Q42 62 41 76 Q44 84 42 90 Z", H, c.line, 2.6)}
      ${ceye(17, 70, 4.4)}${ceye(31, 70, 4.4)}${cheeks(11.5, 36, 78, 2.6)}${ln("M19 79 Q24 84 29 79", INK, 2)}
    </g>`; },

  // ── Bubblegum Blob — squashy gum blob sitting in its own puddle, cheeks full, blowing a big shiny bubble
  bubblegumblob: (c) => { const L = tint(c.body, .45), W = ink(c); return `
    ${floorShadow(60, 107, 46)}
    <g class="breathe">
      ${shape("M60 12 Q70 8 73 16 Q72 21 77 24 Q99 34 100 62 Q100 78 104 88 Q115 94 111 102 Q100 109 84 105 Q70 110 56 105 Q40 110 26 105 Q8 108 8 98 Q10 90 17 86 Q20 76 20 62 Q22 32 45 24 Q56 20 60 12 Z", c.body, c.line, 2.6)}
      <path d="M20 82 Q36 98 60 97 Q86 98 101 82 Q102 90 108 97 Q100 106 84 102.6 Q70 107 56 102.6 Q40 107 26 102.6 Q14 104 11 98 Q18 92 20 82 Z" fill="${c.shade}" opacity=".5"/>
      ${look(c, 41, 79, 46, 6)}${ln("M34 34 Q40 30 46 33 M74 33 Q80 30 86 34", W, 2)}${cheeks(31, 89, 58, 4.4)}
      ${gloss("M28 52 Q31 38 42 32", 3.6, .7)}
    </g>
    <g class="tail-wag">
      <circle cx="60" cy="76" r="22" fill="${L}" stroke="${c.line}" stroke-width="2.4"/>
      <path d="M41 82 Q48 95 62 95 Q76 94 79 79 Q72 90 60 90 Q48 90 41 82 Z" fill="${c.body}" opacity=".6"/>
      ${ln("M55 58 Q60 54 65 58", c.line, 3.4)}
      ${gloss("M45 72 Q48 63 56 61", 4, .9)}${dot(73, 85, 2.2, "#fff", .7)}
    </g>`; },

  // ── Caramel Cub — sitting bear cub with molten caramel poured over its head, hugging a square caramel
  caramelcub: (c) => { const H = tint(c.body, .4), M = tint(c.body, .68), D = deepen(c.shade, .12); return `
    ${floorShadow(60, 107, 36)}
    <g class="breathe">
      ${shape("M36 62 Q25 80 30 100 Q60 111 90 100 Q95 80 84 62 Z", c.body, c.line, 2.6)}
      <ellipse cx="27" cy="97" rx="12" ry="10.4" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/><ellipse cx="93" cy="97" rx="12" ry="10.4" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>
      <path d="M21 98 Q27 91 33 98 Q31 104 27 104 Q23 104 21 98 Z M87 98 Q93 91 99 98 Q97 104 93 104 Q89 104 87 98 Z" fill="${M}"/>
      ${shape("M44 78 L62 72 L78 78 V95 L61 102 L44 95 Z", "#e9a24a", c.line, 2.4)}${ln("M44 78 L61 84 L78 78 M61 84 V101", c.line, 1.6, .6)}${gloss("M48 83 V92", 2.4, .6)}
      ${tube("M36 74 Q32 88 46 90 M84 74 Q88 88 76 90", c.body, c.line, 8)}
    </g>
    <g class="head-tilt">
      <circle cx="31" cy="24" r="11.4" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/><circle cx="89" cy="24" r="11.4" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/><circle cx="31" cy="25" r="5.4" fill="${M}"/><circle cx="89" cy="25" r="5.4" fill="${M}"/>
      ${shape("M24 46 Q24 16 60 16 Q96 16 96 46 Q95 74 60 74 Q25 74 24 46 Z", c.body, c.line, 2.6)}
      ${shape("M29 36 Q34 12 60 12 Q86 12 91 36 Q92 45 87 45 Q82 45 82 37 Q77 32 73 36 Q72 42 68 41 Q64 40 64 33 Q59 30 56 34 Q56 48 51 48 Q46 48 46 36 Q42 33 39 38 Q38 56 33 55 Q28 53 29 36 Z", D, c.line, 2.2)}
      ${gloss("M37 27 Q43 18.6 56 17.4", 3, .6)}
      <ellipse cx="60" cy="61" rx="14" ry="9.6" fill="${M}"/>
      ${look(c, 44, 76, 51, 4.8)}${nose(60, 56.4, 4, 2.8)}${smile(60, 59, 3)}
    </g>`; },

  // ── Peppermint Owl — round owl whose belly is a peppermint swirl, twisted cellophane ends for ear tufts
  peppermintowl: (c) => { const B = belly(c), L = tint(c.body, .5); return `
    ${floorShadow(60, 108, 30)}
    <g class="breathe">
      ${ln("M46 101 V105 M46 106 l-6 1.6 M46 106 v2 M46 106 l6 1.6 M74 101 V105 M74 106 l-6 1.6 M74 106 v2 M74 106 l6 1.6", BEAK, 3)}
      ${shape("M36 30 L14 26 L20 17 L16 8 L30 12 L34 7.5 L48 22 Z M84 30 L106 26 L100 17 L104 8 L90 12 L86 7.5 L72 22 Z", L, c.line, 2.3)}
      ${ln("M40 25 L22 21 M42 22 L30 14 M80 25 L98 21 M78 22 L90 14", c.line, 1.3, .5)}
      ${shape("M60 18 Q98 18 97 62 Q96 102 60 103 Q24 102 23 62 Q22 18 60 18 Z", c.body, c.line, 2.6)}
      <circle cx="60" cy="76" r="23.6" fill="${c.shade}" stroke="${c.line}" stroke-width="2.2"/>${pinwheel(60, 76, 22.4, 7, ICING)}${gloss("M43 70 Q46 61 54 57.6", 2.6, .8)}
    </g>
    <g class="tail-wag">${shape("M26 48 Q10 62 14 86 Q18 94 25 88 Q35 74 33 54 Z M94 48 Q110 62 106 86 Q102 94 95 88 Q85 74 87 54 Z", c.shade, c.line, 2.4)}${ln("M20 68 Q21 76 19 84 M26 64 Q27 72 25 80 M100 68 Q99 76 101 84 M94 64 Q93 72 95 80", c.line, 1.4, .5)}</g>
    <g class="head-tilt">
      <circle cx="45" cy="40" r="15.4" fill="${B}" stroke="${c.line}" stroke-width="2.4"/><circle cx="75" cy="40" r="15.4" fill="${B}" stroke="${c.line}" stroke-width="2.4"/>
      ${ceye(47, 41, 7)}${ceye(73, 41, 7)}
      ${shape("M54 46 Q60 42 66 46 Q65 55 60 58 Q55 55 54 46 Z", BEAK, c.line, 2)}
      ${shape("M48 22 Q58 24 60 33 Q62 24 72 22 Q62 17 48 22 Z", c.shade, c.line, 1.8)}
    </g>`; },

  // ── Licorice Wyrm — a rolled licorice wheel whose loose end rears up as a small horned wyrm with a crest
  licoricewyrm: (c) => { const H = tint(c.body, .35), W = ink(c), d = "M50 74 Q50 67 57 68 Q66 71 64 81 Q59 92 46 89 Q32 84 35 67 Q41 51 59 53 Q80 57 79 80 Q74 101 48 101 Q17 98 18 70 Q21 40 52 39 Q76 40 84 57 Q92 66 96 54"; return `
    ${floorShadow(54, 107, 42)}
    <g class="breathe">
      <circle cx="49" cy="70" r="28" fill="${deepen(c.shade, .35)}"/>
      ${shape("M66 96 Q86 98 98 87 Q99 102 84 106 Q66 108 52 104 Z", c.body, c.line, 2.2)}
      ${tube(d, c.body, c.line, 11)}
      <path d="${d}" fill="none" stroke="${c.shade}" stroke-width="10" stroke-dasharray="2.4 6"/>
      ${ln("M17 64 Q22 44 42 38 M40 62 Q46 54 57 55.6", H, 2.6, .8)}
    </g>
    <g class="head-tilt">
      ${shape("M80 24 Q74 14 79 7 Q86 11 88 21 Z M100 22 Q104 11 112 9.5 Q113 20 106 27 Z", ICING, c.line, 2)}
      ${shape("M73 42 Q63 40 62 30 Q70 32 74 34 Z M71 52 Q61 54 57 47 Q65 44 73 45 Z", H, c.line, 2)}
      ${ln("M92 62 V68 M92 68 l-3 4 M92 68 l3 4", CHERRY, 2.2)}
      ${shape("M71 38 Q72 19 92 19 Q112 19 112 38 Q111 54 102 60 Q92 65 82 60 Q72 54 71 38 Z", c.body, c.line, 2.6)}
      <path d="M78 52 Q92 47 106 52 Q101 61 92 61.4 Q83 61 78 52 Z" fill="${H}"/>
      ${look(c, 82, 102, 39, 4.8)}${dot(89, 52, 1, INK)}${dot(95, 52, 1, INK)}${ln("M85 55.6 Q92 60 99 55.6", INK, 1.8)}
    </g>`; },

  // ── Taffy Cat — a cat pulled long like taffy: front end and back end on their feet, the middle sagging in strands
  taffycat: (c) => { const H = tint(c.body, .5), B = belly(c), W = ink(c); return `
    ${floorShadow(60, 107, 46)}
    <g class="tail-wag">${tube("M100 60 Q111 48 102 38 Q92 30 97 19", c.body, c.line, 7)}${ln("M104 53 l5 1 M104 43 l-5 3 M94 33 l5 -3 M94 24 l5 1", c.shade, 2.6)}</g>
    <g class="breathe">
      ${shape("M36 76 Q48 86 43 96 L44 101 Q51 102 50 108 H34 L33 96 Z M78 76 L78 101 Q75 104 76 108 H91 Q91 102 85 101 L88 78 Z", c.shade, c.line, 2.4)}
      ${shape("M22 58 H46 Q58 90 78 64 Q86 53 98 55 Q110 60 109 76 Q104 86 106 94 L106 108 H90 Q87 102 96 101 L94 94 Q87 88 84 80 Q62 104 44 84 Q32 88 31 94 L31 101 Q37 102 36 108 H17 Q14 104 17 101 L15 84 Q10 64 22 58 Z", c.body, c.line, 2.6)}
      ${ln("M42 72 Q58 96 80 74 M46 68 Q58 88 78 70 Q86 62 95 62", H, 2.4, .9)}
      ${ln("M42 80 Q60 102 80 80", c.shade, 2.6, .8)}
      ${ln("M103 66 q-5 1 -8 5 M105 74 q-4 1 -7 4 M88 64 q-5 8 0 16", c.shade, 2.6)}${ln("M96 107 v-3 M92.6 107 v-3 M31 107 v-3 M27.4 107 v-3", c.line, 1.4)}
    </g>
    <g class="head-tilt">
      ${shape("M14 36 L12 11 L30 21 Z M58 36 L60 11 L42 21 Z", c.body, c.line, 2.5)}<path d="M18 29 L17 18 L25 23 Z M54 29 L55 18 L47 23 Z" fill="#f7a9b6"/>
      ${shape("M9 44 Q9 19 36 19 Q63 19 63 44 Q62 68 36 68 Q10 68 9 44 Z", c.body, c.line, 2.6)}
      ${ln("M36 20.6 V30 M28 21.6 V27 M44 21.6 V27", c.shade, 3)}
      <ellipse cx="36" cy="56" rx="13" ry="8.4" fill="${B}"/>
      ${look(c, 24.5, 47.5, 45, 5)}<path d="M33 51 H39 L36 54.4 Z" fill="${ROSE}"/>${smile(36, 54, 2.8)}
      ${ln("M18 54 L6.6 52 M18 57 L7 60 M54 54 L67 52 M54 57 L67 60", W, 1.3, .7)}
    </g>`; },

  // ── Sherbet Bird — a chick that is a scoop of sherbet in a glass cup, wafer tail and wing, spoon-curl crest
  sherbetbird: (c) => { const L = tint(c.body, .35), B = belly(c), WF = "#e8bd7c"; return `
    ${floorShadow(60, 107, 24)}
    <g class="tail-wag">${shape("M80 56 L100 24 L112 34 L108 52 L88 66 Z", WF, c.line, 2.3)}${ln("M88 60 L105 29 M85 52 L109 44 M91 44 L104 56 M95 35 L110 42", c.line, 1.3, .5)}</g>
    <g class="breathe">
      ${shape("M56 88 H64 V98 Q80 99 81 105 Q60 109 39 105 Q40 99 56 98 Z", "#dfeaf2", c.line, 2.4)}
      ${shape("M18 66 Q20 20 58 19 Q96 20 98 66 Q90 74 58 74 Q26 74 18 66 Z", c.body, c.line, 2.6)}
      ${ln("M30 56 Q34 60 40 58 M84 36 Q80 34 75 37 M40 29 Q46 24 53 26 M88 54 Q84 52 80 55", L, 2.8)}
      ${shape("M14 65 Q20 58 27 64 Q34 57 42 64 Q50 57 58 64 Q66 57 74 64 Q82 57 89 64 Q96 58 102 65 Q100 90 60 92 Q18 90 14 65 Z", "#dfeaf2", c.line, 2.5)}
      <path d="M20 70 Q40 77 60 77 Q82 77 96 70 Q91 87 60 89 Q26 87 20 70 Z" fill="${c.shade}" opacity=".6"/>
      ${gloss("M24 73 Q27 82 36 85", 3, .9)}
      ${shape("M66 46 Q82 38 92 52 Q90 62 80 62 Q68 60 66 46 Z", c.shade, c.line, 2.2)}${ln("M72 50 Q79 49 85 55 M74 55 Q78 55 81 58", c.line, 1.3, .5)}
      <ellipse cx="40" cy="48" rx="19" ry="13" fill="${B}"/>
      ${ceye(30, 45, 4.8)}${ceye(50, 45, 4.8)}${cheeks(25, 56, 53, 3)}
      ${shape("M33 49 Q40 45 47 49 Q45 56 40 58 Q35 56 33 49 Z", BEAK, c.line, 2)}${ln("M34 50.6 Q40 52.6 46 50.6", c.line, 1.3)}
    </g>
    <g class="head-tilt">${shape("M50 21 Q44 12 52 7.5 Q63 6.6 63 14 Q61 19 57 16 Q59 21 62 21 Z", c.body, c.line, 2.4)}</g>`; },

  // ── Fudge Bear — square slab of a bear cut from fudge: a pale nougat layer across the middle, nuts, blocky paws
  fudgebear: (c) => { const H = tint(c.body, .3), M = tint(c.body, .66), D = c.shade; return `
    ${floorShadow(60, 107, 38)}
    <g class="breathe">
      ${shape("M34 92 H54 V106 H31 V96 Z M66 92 H86 L89 96 V106 H66 Z", D, c.line, 2.4)}
      ${shape("M27 66 L13 70 V88 L25 91 L31 84 Z M93 66 L107 70 V88 L95 91 L89 84 Z", D, c.line, 2.4)}
      ${shape("M20 12 H38 Q42 12 42 17 V28 H16 V17 Q16 12 20 12 Z M82 12 H100 Q104 12 104 17 V28 H78 V17 Q78 12 82 12 Z", c.body, c.line, 2.6)}
      <rect x="22" y="17" width="13" height="10" rx="2" fill="${M}"/><rect x="85" y="17" width="13" height="10" rx="2" fill="${M}"/>
      ${shape("M27 22 H93 Q99 22 99 28 V94 Q99 100 93 100 H27 Q21 100 21 94 V28 Q21 22 27 22 Z", c.body, c.line, 2.6)}
      <path d="M22.2 70 Q30 67 38 70 T54 70 T70 70 T86 70 T97.8 70 V81 Q90 84 82 81 T66 81 T50 81 T34 81 T22.2 81 Z" fill="${M}"/>
      <path d="M22.4 88 H97.6 V94 Q97.6 98.6 93 98.6 H27 Q22.4 98.6 22.4 94 Z" fill="${D}" opacity=".6"/>
      ${shape("M33 88 q4 -4 8 0 q0 5 -5 5 q-4 0 -3 -5 Z M76 74 q5 -4 8 1 q-1 5 -5 4 q-4 0 -3 -5 Z M62 90 q4 -3 7 1 q-1 4 -4 3 q-4 0 -3 -4 Z M44 74 q4 -3 7 1 q-1 4 -4 3 q-4 0 -3 -4 Z", "#e9c48d", c.line, 1.4)}
      ${ln("M27 42 V29 Q27 27 30 27 H48", H, 3, .9)}
      <rect x="44" y="46" width="32" height="20" rx="6" fill="${M}"/>
      ${look(c, 40, 80, 42, 5)}<rect x="55" y="48.6" width="10" height="6.4" rx="2.6" fill="${INK}"/>${smile(60, 55, 3.4)}
    </g>`; },
};

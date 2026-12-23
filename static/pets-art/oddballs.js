// oddballs.js — BESPOKE hand-drawn SVG art for the ODDBALL MAMMALS batch (NADO Pets).
// Each animal is built from its own silhouette and the one feature nobody else has: a bill, a trunk, a star, a finger, scales.
// viewBox 0 0 120 120, all paint within 6..114, feet on y 104..107. The coat carries the main colour; fixed accents are only
// bare skin, horn, tongues and true markings that never change colour.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, mirror, lum } from "../pets-draw.js";

const PINK = "#f2a7b0", PINKL = "#b8626f", CREAM = "#fbf3de", CLAW = "#efe3c8", CLAWL = "#7d6a4c", ROSE = "#f0788c", DARK = "#2d2a30";
const f1 = (n) => +n.toFixed(1);

const P = (d) => `<path d="${d}"/>`;
const E = (x, y, rx, ry = rx) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
const shape = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}" stroke-linejoin="round"/>`;
const ln = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const dot = (x, y, r, fill, o = 1) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const oval = (x, y, rx, ry, fill, line, w = 2.4) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${line ? ` stroke="${line}" stroke-width="${w}"` : ""}/>`;
// several parts under ONE outline: the outline of all of them first, then all the fills over it
const union = (parts, fill, line, w = 2.4) => `<g fill="${line}" stroke="${line}" stroke-width="${f1(w * 2)}" stroke-linejoin="round">${parts}</g><g fill="${fill}">${parts}</g>`;
// digging claws: each [x, y] is the root, all swept by [dx, dy]
const claws = (list, dx, dy, w = 3) => list.map(([x, y]) => ln(`M${x} ${y} l${dx} ${dy}`, CLAWL, f1(w + 2.2))).join("") + list.map(([x, y]) => ln(`M${x} ${y} l${dx} ${dy}`, CLAW, w)).join("");
// one eye, or a pair; on a dark coat they sit in pale eyeballs so they never vanish
const see = (c, x, y, r = 4.6) => (lum(c.body) < .36 ? oval(x, y, f1(r + 1.7), f1(r + 2.3), "#eef1f4") : "") + ceye(x, y, r);
const look = (c, x1, x2, y, r = 4.6) => see(c, x1, y, r) + see(c, x2, y, r);
const ink = (c) => lum(c.body) < .36 ? "#eef1f4" : INK;
const cheeks = (x1, x2, y, r = 3) => dot(x1, y, r, ROSE, .5) + dot(x2, y, r, ROSE, .5);
const nose = (x, y, rx = 3.4, ry = 2.4, fill = INK) => oval(x, y, rx, ry, fill) + oval(f1(x - rx * .3), f1(y - ry * .4), f1(rx * .32), f1(ry * .28), "#fff");
// the little "w" under a nose
const grin = (x, y, w = 5, col = INK) => ln(`M${x} ${y - 3} V${y} Q${x - w * .5} ${y + w * .7} ${x - w} ${y} M${x} ${y} Q${x + w * .5} ${y + w * .7} ${x + w} ${y}`, col, 1.8);

export const ART_ODDBALLS = {
  // ── Platypus — duck bill with a face behind it, sleek low body, crosshatched beaver tail, big webbed feet
  platypus: (c) => { const B = "#6b7482", BL = "#363c46"; const web = (x, y) => shape(`M${x} ${y} L${x - 13} ${y + 9} Q${x - 9} ${y + 11.6} ${x - 7} ${y + 9.4} Q${x - 3} ${y + 13} ${x} ${y + 10} Q${x + 4} ${y + 12.6} ${x + 8} ${y + 8} L${x + 7} ${y - 2} Z`, B, BL, 2.2); return `
    ${floorShadow(62, 107, 46)}
    <g class="tail-wag">${shape("M84 82 Q92 58 104 46 Q114 46 112 62 Q108 86 92 98 Z", c.shade, c.line, 2.5)}${ln("M94 72 L108 78 M99 62 L111 68 M103 53 L112 57 M108 52 L96 88 M103 50 L91 80", c.line, 1.5, .6)}</g>
    ${web(84, 94)}
    <g class="breathe">
      ${shape("M30 52 Q62 42 84 62 Q102 80 92 97 Q80 105 54 102 Q30 98 26 76 Z", c.body, c.line, 2.6)}
      <path d="M36 84 Q48 97 72 98 Q58 104 44 98 Q36 94 36 84 Z" fill="${belly(c)}"/>
      ${ln("M70 62 Q82 70 85 80", "#fff", 3, .4)}
    </g>
    ${web(34, 94)}${web(64, 95)}
    <g class="head-tilt">
      ${shape("M44 14 Q74 14 76 44 Q76 66 44 67 Q12 66 12 44 Q14 14 44 14 Z", c.body, c.line, 2.6)}
      ${oval(28, 30, 5, 3.6, tint(c.body, .6))}${oval(60, 30, 5, 3.6, tint(c.body, .6))}
      ${look(c, 29, 59, 38, 4.8)}
      ${shape("M44 47 Q56 45 66 53 Q79 62 73 72 Q62 80 44 80 Q26 80 15 72 Q9 62 22 53 Q32 45 44 47 Z", B, BL, 2.5)}
      ${ln("M19 66 Q44 78 69 66", BL, 2.2)}${dot(38, 55, 1.6, BL)}${dot(50, 55, 1.6, BL)}${ln("M22 60 Q26 54 32 52", "#fff", 2.4, .4)}
    </g>`; },

  // ── Echidna — walking pincushion: rows of cream spines swept back, furry face, a long thin beak and a tongue tip
  echidna: (c) => { const rows = [[[42, 40], [52, 32], [65, 28], [78, 30], [89, 37], [97, 47], [102, 60], [103, 74]], [[46, 50], [56, 43], [68, 40], [80, 44], [89, 52], [93, 63], [94, 77]], [[50, 58], [61, 52], [73, 52], [83, 59], [88, 70], [88, 82]], [[58, 69], [68, 67], [77, 73], [78, 84]]];
    const sp = (x, y) => { const a = Math.atan2(y - 74, x - 62) + .42, q = (l, t) => `${f1(x + l * Math.cos(a) - t * Math.sin(a))} ${f1(y + l * Math.sin(a) + t * Math.cos(a))}`; return `M${q(-9, -4.4)} L${q(7.6, 0)} L${q(-9, 4.4)} Z`; };
    return `
    ${floorShadow(62, 107, 44)}
    ${shape("M56 86 C58 94 56 97 55 101 Q55 105 60 105 H67 Q71 103 70 98 L72 88 Z M70 88 L73 99 Q74 105 79 105 H84 L88 88 Z", c.shade, c.line, 2.3)}
    <g class="breathe">
      ${shape("M34 78 Q34 44 66 34 Q102 36 105 76 Q106 90 97 94 Q68 101 42 94 Q34 90 34 78 Z", c.shade, c.line, 2.6)}
      ${rows.map((r) => `<path d="${r.map(([x, y]) => sp(x, y)).join(" ")}" fill="${CREAM}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round"/>`).join("")}
      ${shape("M37 86 Q44 90 51 87 Q58 93 66 89 Q74 93 81 88 Q93 91 104 81 Q104 91 97 94 Q68 101 42 94 Q37 91 37 86 Z", c.body, c.line, 2)}
    </g>
    ${shape("M40 85 C40 93 35 96 34 101 Q34 106 40 106 H52 Q57 104 56 99 C57 94 60 91 60 86 Q50 79 40 85 Z M82 84 C82 92 81 96 81 101 Q82 106 87 106 H98 Q103 104 102 99 C102 93 105 89 104 82 Q92 76 82 84 Z", c.body, c.line, 2.4)}${ln("M53 88 q-1 5 -4 7 M98 86 q0 5 -3 8", c.shade, 2)}
    ${claws([[37.6, 103], [43, 104], [48.6, 103.4]], -4, 2.6, 2.4)}${claws([[88, 103.4], [93.4, 104], [99, 103]], 4, 2.6, 2.4)}
    <g class="head-tilt">
      ${ln("M10 86 Q7 91 9 96", ROSE, 2.6)}
      ${shape("M9 87 Q6 84 9 81 Q22 74 28 66 Q36 54 50 58 Q62 66 58 80 Q52 92 38 91 Q26 88 11 88 Z", c.body, c.line, 2.5)}
      <path d="M9 86 Q7.6 84 10 82.4 Q20 77.6 26 71 Q33 78 32 88 Q22 86.6 9 86 Z" fill="${deepen(c.shade, .25)}"/>
      ${see(c, 40, 71, 4.4)}${ln("M30 83 Q36 87 42 83", ink(c), 2)}${dot(48, 79, 3, ROSE, .5)}
      ${ln("M53 68 q4 4 1 9", c.line, 2)}
    </g>`; },

  // ── Opossum — heart-shaped white face, pink nose, black ears tipped pink, shaggy coat and a bare pink tail hooked upwards
  opossum: (c) => `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${tube("M82 96 Q106 98 104 74 Q102 58 92 60 Q84 64 90 71", PINK, PINKL, 5.4)}</g>
    <g class="breathe">
      ${shape("M34 58 Q24 68 27 76 L21 79 L26 86 L22 91 L29 97 Q30 105 42 105 H78 Q90 105 91 97 L98 91 L94 86 L99 79 L93 76 Q96 68 86 58 Z", c.body, c.line, 2.5)}
      <path d="M46 64 L43 74 L46 80 L42 88 Q44 101 60 101 Q76 101 78 88 L74 80 L77 74 L74 64 Z" fill="${belly(c)}"/>
      ${ln("M32 82 l5 4 M33 92 l5 2 M88 82 l-5 4 M87 92 l-5 2", c.shade, 2.2)}
    </g>
    ${tube("M37 74 Q38 88 51 88", c.shade, c.line, 7)}${tube("M83 74 Q82 88 69 88", c.shade, c.line, 7)}
    ${shape("M49 84 l7 -1 q3 2 1 4 l2 2 q-2 3 -9 2 Z M71 84 l-7 -1 q-3 2 -1 4 l-2 2 q2 3 9 2 Z", PINK, PINKL, 1.8)}
    ${shape("M34 104 q0 -7 8 -7 q8 0 9 7 q-2 3 -8 3 q-8 0 -9 -3 Z M86 104 q0 -7 -8 -7 q-8 0 -9 7 q2 3 8 3 q8 0 9 -3 Z", PINK, PINKL, 2)}
    <g class="head-tilt">
      ${[1, 0].map((k) => { const e = oval(33, 24, 13, 13.6, DARK, "#77717d", 2.2) + `<path d="M23 18 Q28 10 36 11 Q30 15 27 24 Z" fill="${PINK}"/>`; return k ? e : mirror(e); }).join("")}
      ${shape("M60 18 Q82 14 91 32 L98 39 L92 43 L95 51 L86 52 Q76 62 69 72 Q60 80 51 72 Q44 62 34 52 L25 51 L28 43 L22 39 L29 32 Q38 14 60 18 Z", CREAM, c.line, 2.5)}
      <path d="M60 20 Q66 20 68 26 Q63 34 60 46 Q57 34 52 26 Q54 20 60 20 Z" fill="${c.body}"/>
      <path d="M36 42 Q40 30 50 34 Q55 42 48 50 Q40 52 36 42 Z M84 42 Q80 30 70 34 Q65 42 72 50 Q80 52 84 42 Z" fill="${c.shade}" opacity=".6"/>
      ${ceye(45, 42, 4.8)}${ceye(75, 42, 4.8)}
      ${oval(60, 64, 5.4, 4.2, "#f08a9a", PINKL, 1.6)}${ln("M52 71 Q60 77 68 71", INK, 2)}
      ${ln("M46 60 L33 62 M47 64 L36 69 M74 60 L87 62 M73 64 L84 69", c.line, 1.3, .7)}
    </g>`,

  // ── Wombat — a furry boulder on four short legs: broad flat head, big bare nose, small round ears, a tuft of grass to chew
  wombat: (c) => `
    ${floorShadow(62, 107, 47)}
    ${shape("M56 82 C59 92 57 96 56 100 Q56 105.6 62 105.6 H70 Q74 104 73 98 L75 84 Z M76 84 L79 98 Q78 105.6 84 105.6 H90 L94 84 Z", c.shade, c.line, 2.4)}
    <g class="breathe">
      ${shape("M28 56 C40 34 66 27 88 33 C109 39 115 58 112 76 C111 84 107 88 107 94 C108 98 111 99 110 103 Q109 107 104 107 H92 Q88 105 90 101 C93 96 90 92 86 87 C76 93 62 93 52 90 C54 95 51 98 51 102 Q50 107 45 107 H33 Q29 105 31 101 C34 95 30 88 28 82 C24 72 24 64 28 56 Z", c.body, c.line, 2.6)}
      <path d="M54 88.6 Q68 82 84 86.6 Q70 92.6 54 88.6 Z" fill="${belly(c)}"/>
      ${ln("M105 62 C108 74 100 84 90 80 M82 40 q6 1 10 5 M80 50 q6 1 9 5 M98 48 q4 3 5 7 M84 62 q5 1 7 4", c.shade, 2.8)}
    </g>
    ${claws([[36, 104], [41.6, 104.8], [47, 104]], -1.8, 2, 2.4)}${claws([[94, 104], [99.6, 104.8], [105, 104]], -1.8, 2, 2.4)}
    <g class="head-tilt">
      ${union(P("M42 28 Q66 28 72 48 Q80 66 70 76 Q60 86 42 86 Q24 86 14 76 Q5 66 12 48 Q18 28 42 28 Z") + E(18, 31, 9, 9.6) + E(66, 31, 9, 9.6), c.body, c.line, 2.6)}
      ${oval(18, 31, 4.6, 5.2, PINK)}${oval(66, 31, 4.6, 5.2, PINK)}
      <path d="M42 50 Q58 52 65 68 Q60 82 42 82 Q24 82 19 68 Q26 52 42 50 Z" fill="${belly(c)}"/>
      ${look(c, 25, 59, 49, 5)}
      ${shape("M42 52 Q54 52 55 60 Q53 69 42 69 Q31 69 29 60 Q30 52 42 52 Z", "#4a3f45", DARK, 1.6)}${ln("M34 57 Q38 55 43 55", "#fff", 2, .5)}
      ${ln("M42 69 V73 Q36 79 30 74 M42 73 Q48 79 54 74", INK, 2)}${cheeks(17, 67, 64, 3.4)}
      ${ln("M52 77 Q58 82 66 80 M52 77 Q58 78 65 73 M52 77 Q56 86 62 88", "#4c7a34", 3.6)}${ln("M52 77 Q58 82 66 80 M52 77 Q58 78 65 73 M52 77 Q56 86 62 88", "#8cc457", 1.8)}
    </g>`,

  // ── Tasmanian Devil — four square paws and a shout: gaping toothy jaw, glowing red ears, white bar across the chest
  tasmaniandevil: (c) => { const ear = oval(33, 25, 11.4, 12, c.body, c.line, 2.6) + oval(33.6, 26, 6.6, 7.4, "#e8606a"); return `
    ${floorShadow(60, 107, 44)}
    <g class="tail-wag">${shape("M92 52 C100 48 104 40 112 36 C117 42 114 56 106 64 C102 70 96 72 92 70 Z", c.shade, c.line, 2.5)}</g>
    ${shape("M54 80 C58 90 64 92 63 98 Q62 105.6 68 105.6 H76 Q79 103 78 98 L80 84 Z", c.shade, c.line, 2.4)}
    <g class="breathe">
      ${shape("M28 60 C42 44 72 38 90 46 C106 53 109 70 105 80 C102 86 99 88 100 94 C101 98 105 99 105 103 Q104 107 99 107 H88 Q84 105 86 101 C89 96 86 91 82 87 C74 92 64 93 55 90 C56 95 54 98 54 102 Q53 107 48 107 H36 Q32 105 34 101 C37 95 33 89 30 82 C26 74 25 66 28 60 Z", c.body, c.line, 2.6)}
      <path d="M31 82 Q46 92 62 80 Q70 74 74 62 L81 64 Q79 78 68 86 Q50 97 35 90 Z M101 57 Q107 66 105 76 Q98 72 96 63 Z" fill="#fff"/>
      ${ln("M99 80 C96 87 90 88 85 85 M84 50 q4 1 7 4 M85 60 q4 1 6 4", c.shade, 2.6)}
      ${claws([[38, 104], [43.4, 104.8], [48.6, 104]], -1.6, 2.2, 2.3)}${claws([[90, 104], [95, 104.8], [100, 104]], -1.6, 2.2, 2.3)}
    </g>
    <g class="head-tilt"><g transform="translate(-10 -4) scale(.94)">
      ${ear}${mirror(ear)}
      ${shape("M60 22 Q88 20 93 46 Q96 62 88 76 Q76 90 60 90 Q44 90 32 76 Q24 62 27 46 Q32 20 60 22 Z", c.body, c.line, 2.6)}
      ${shape("M36 57 Q48 60 60 56 Q72 60 84 57 Q88 84 60 85 Q32 84 36 57 Z", "#8f2f3f", c.line, 2)}
      <path d="M44 78 Q60 66 76 78 Q70 83.6 60 83.6 Q50 83.6 44 78 Z" fill="${ROSE}"/>
      <path d="M41 59 L44 69.6 L48 59.4 Z M79 59 L76 69.6 L72 59.4 Z M50 59 l2.4 5 l2.6 -5.6 Z M70 59 l-2.4 5 l-2.6 -5.6 Z M42 78 L45 69 L49 79 Z M78 78 L75 69 L71 79 Z" fill="#fff"/>
      <path d="M36 57 Q42 42 60 42 Q78 42 84 57 Q72 61 60 57 Q48 61 36 57 Z" fill="${tint(c.body, .35)}"/>
      ${nose(60, 47, 6, 4)}${ln("M60 51 V56", INK, 1.8)}
      ${look(c, 42, 78, 40, 4.6)}${ln("M34 30 L47 34 M86 30 L73 34", ink(c), 2.6)}
      ${ln("M38 52 L24 50 M38 55 L25 57 M82 52 L96 50 M82 55 L95 57", ink(c), 1.3, .6)}
    </g></g>`; },

  // ── Quokka — the happiest animal: round as a loaf, tiny ears, cheeks pushed up by its smile, a leaf held in both paws
  quokka: (c) => { const L = belly(c); return `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${tube("M84 94 Q100 104 109 92", c.shade, c.line, 5.4)}</g>
    <g class="breathe">
      ${shape("M60 48 Q86 48 93 78 Q97 104 76 105 H44 Q23 104 27 78 Q34 48 60 48 Z", c.body, c.line, 2.6)}
      <path d="M60 64 Q80 66 80 88 Q78 102 60 102 Q42 102 40 88 Q40 66 60 64 Z" fill="${L}"/>
      ${ln("M30 86 Q36 78 43 88 M90 86 Q84 78 77 88", c.shade, 2.6)}
    </g>
    ${shape("M26 103 Q28 95 40 96 Q54 98 54 104 Q50 108 38 107.4 Q28 107.6 26 103 Z M94 103 Q92 95 80 96 Q66 98 66 104 Q70 108 82 107.4 Q92 107.6 94 103 Z", c.shade, c.line, 2.4)}
    ${shape("M60 66 Q74 74 64 94 L60 99 L56 94 Q46 74 60 66 Z", "#8cc457", "#3f6b2a", 2.2)}${ln("M60 74 V97 M60 82 l5 -4 M60 82 l-5 -4", "#3f6b2a", 1.4, .7)}
    ${tube("M37 72 Q38 86 50 86", c.body, c.line, 7)}${tube("M83 72 Q82 86 70 86", c.body, c.line, 7)}
    <g class="head-tilt">
      ${union(P("M60 15 Q84 14 91 36 Q98 56 84 66 Q74 72 60 72 Q46 72 36 66 Q22 56 29 36 Q36 14 60 15 Z") + E(36, 20, 8.6, 9.6) + E(84, 20, 8.6, 9.6), c.body, c.line, 2.6)}
      ${oval(36, 20, 4.4, 5.4, PINK)}${oval(84, 20, 4.4, 5.4, PINK)}
      <path d="M60 38 Q74 40 82 52 Q82 66 60 68.6 Q38 66 38 52 Q46 40 60 38 Z" fill="${L}"/>
      ${look(c, 43, 77, 37, 5)}
      ${nose(60, 45, 5, 3.6)}
      <path d="M44 53 Q52 56 60 52 Q68 56 76 53 Q74 66 60 66 Q46 66 44 53 Z" fill="${INK}"/><path d="M51 63 Q60 57 69 63 Q65 65 60 65 Q55 65 51 63 Z" fill="${ROSE}"/><path d="M56.4 54 h7.2 v3.4 h-7.2 Z" fill="#fff"/>
      ${cheeks(35, 85, 53, 4.4)}
    </g>`; },

  // ── Wallaby — upright on long hind feet, thick tail as a third leg, dark face stripe, a joey looking out of the pouch
  wallaby: (c) => { const L = belly(c);
    const ear = shape("M46 30 Q30 22 33 7.6 Q48 8 54 26 Z", c.body, c.line, 2.4) + `<path d="M46 25 Q37 20 37 12.4 Q45 14 49.6 24 Z" fill="${PINK}"/>`; return `
    ${floorShadow(64, 107, 44)}
    <g class="tail-wag">${shape("M74 84 Q92 98 111 97 Q115 101 109 105 Q86 109 68 100 Z", c.shade, c.line, 2.5)}</g>
    <g class="breathe">
      ${shape("M46 48 Q38 60 32 76 Q24 98 38 103 H82 Q96 98 88 76 Q82 60 74 48 Z", c.body, c.line, 2.6)}
      <path d="M52 52 Q44 66 42 80 Q42 98 60 99 Q78 98 78 80 Q76 66 68 52 Z" fill="${L}"/>
    </g>
    ${union(P("M60 70 Q71 70 71 80 Q71 90 60 90 Q49 90 49 80 Q49 70 60 70 Z") + P("M53 73 Q46 66 48 61 Q54 61 57 70 Z M67 73 Q74 66 72 61 Q66 61 63 70 Z"), c.body, c.line, 1.9)}
    ${see(c, 55.6, 78, 2.3)}${see(c, 64.4, 78, 2.3)}${oval(60, 82, 1.8, 1.3, INK)}
    ${shape("M44 85 Q60 91 76 85 Q79 101 60 101.6 Q41 101 44 85 Z", L, c.line, 2.2)}
    ${shape("M18 104 Q16 97 28 96 Q32 88 41 90 Q49 96 47 104 Q42 107.6 30 107 Q20 107.4 18 104 Z M102 104 Q104 97 92 96 Q88 88 79 90 Q71 96 73 104 Q78 107.6 90 107 Q100 107.4 102 104 Z", c.body, c.line, 2.4)}
    ${ln("M22 103.6 q5 -2 9 0 M98 103.6 q-5 -2 -9 0", c.line, 1.6, .6)}
    ${tube("M44 58 Q32 66 36 77", c.body, c.line, 6)}${tube("M76 58 Q88 66 84 77", c.body, c.line, 6)}${dot(36.4, 78.6, 3.6, DARK)}${dot(83.6, 78.6, 3.6, DARK)}
    <g class="head-tilt">
      ${ear}${mirror(ear)}
      ${shape("M60 21 Q78 21 80 36 Q80 46 72 54 Q68 63 60 63 Q52 63 48 54 Q40 46 40 36 Q42 21 60 21 Z", c.body, c.line, 2.5)}
      <path d="M50 52 Q52 46 60 46 Q68 46 70 52 Q68 60.6 60 60.6 Q52 60.6 50 52 Z" fill="${L}"/>
      ${ln("M42.6 42 Q46 48 51 50 M77.4 42 Q74 48 69 50", L, 3)}
      ${look(c, 49.6, 70.4, 36, 4.6)}${nose(60, 49, 4, 2.8)}${grin(60, 55, 4)}
    </g>`; },

  // ── Numbat — stripes on the rump, a dark bar through the eye, bottle-brush tail held high and a tongue made for termites
  numbat: (c) => { const L = belly(c), D = deepen(c.shade, .4); return `
    ${floorShadow(58, 107, 42)}
    <g class="tail-wag">${shape("M88 84 Q86 72 90 62 Q84 56 89 49 Q84 41 91 35 Q88 25 97 21 Q101 12 108 9 Q109 17 113 24 Q112 31 114 38 Q110 45 112 53 Q107 60 108 68 Q104 84 94 90 Z", c.body, c.line, 2.4)}${ln("M96 80 Q102 62 101 44 M103 36 L105 22 M97 56 l-3 -6 M106 54 l1 -7 M97 38 l1 -7", tint(c.body, .4), 2.2, .7)}</g>
    ${shape("M48 76 C50 86 46 92 41 97 Q36 104 42 106 H50 Q54 104 53 100 C57 95 62 90 64 82 Z M74 78 C70 86 66 90 68 96 L66 101 Q64 106 69 106 H77 Q81 104 80 99 C84 94 88 90 90 82 Z", c.shade, c.line, 2.3)}
    <g class="breathe">
      ${shape("M36 46 C50 40 66 41 78 46 C94 52 101 64 98 77 C97 84 92 88 93 94 C94 98 99 99 99 103 Q98 107 93 107 H84 Q81 105 83 101 C86 96 83 91 79 86 C71 90 63 90 57 87 C57 93 54 97 54 102 Q53 107 48 107 H39 Q36 105 38 101 C41 95 40 88 37 80 C32 68 33 56 36 46 Z", c.body, c.line, 2.5)}
      <path d="M37 62 Q42 80 57 85.6 Q68 89 77 85 Q66 78 52 77 Q42 74 37 62 Z" fill="${L}"/>
      <path d="M62 45 Q92 48 96 72 Q95 82 88 82 Q70 74 62 45 Z" fill="${D}"/>
      ${ln("M66 48 Q68 62 74 70 M74 50 Q75 64 81 75 M82 54 Q83 68 88 78 M90 61 Q90 70 93 76", "#fff", 3.2)}
    </g>
    ${claws([[41, 104.6], [45.6, 105.2], [50, 104.6]], -1.8, 1.8, 1.9)}${claws([[86, 104.6], [90.6, 105.2], [95, 104.6]], -1.8, 1.8, 1.9)}
    <g class="head-tilt">
      ${ln("M10 57 Q6 64 11 72", ROSE, 2.6)}
      ${shape("M46 32 Q44 14 53 12 Q61 18 58 34 Z", c.body, c.line, 2.3)}<path d="M50 29 Q49 19 53 16.6 Q57 21 55 31 Z" fill="${PINK}"/>
      ${shape("M9 54 Q18 46 26 36 Q36 24 50 28 Q62 34 60 48 Q56 62 40 63 Q26 63 11 59 Q7 57 9 54 Z", c.body, c.line, 2.5)}
      <path d="M12 57 Q28 58 40 54 Q50 52 58 50 Q54 60.6 40 61 Q26 61 12 57.6 Z" fill="${L}"/>
      ${ln("M16 51.6 Q34 46 57 42", "#fff", 7)}${ln("M15 52 Q34 46 57.6 41.6", D, 3.8)}
      ${lum(c.body) < .5 ? oval(38, 43.6, 6.2, 6.8, "#eef1f4") : ""}${ceye(38, 43.6, 4.6)}
      ${oval(10.4, 53.6, 3, 2.6, INK)}${ln("M20 57 Q28 61 35 56", INK, 1.8)}
      ${shape("M36 28 Q31 12 39 9 Q48 14 48 30 Z", c.body, c.line, 2.3)}<path d="M39.6 26 Q36.6 16 39.6 13.6 Q44 18 44.4 27 Z" fill="${PINK}"/>
    </g>`; },

  // ── Bilby — ears as long as its body, slender pink snout, silky coat, tail half black and half white
  bilby: (c) => { const L = belly(c);
    const ear = shape("M54 44 Q30 40 24 20 Q23 10 30 7 Q50 14 60 38 Z", c.body, c.line, 2.5) + `<path d="M50 38 Q34 32 29 18 Q29 13 32 12.4 Q46 20 54 36 Z" fill="${PINK}"/>` + ln("M34 18 Q42 26 48 35", PINKL, 1.4, .5); return `
    ${floorShadow(60, 107, 38)}
    <g class="tail-wag">${tube("M82 96 Q102 98 102 76", DARK, "#77717d", 6)}${shape("M98 78 Q96 62 106 50 Q113 64 107 79 Z", "#fff", "#77717d", 2.2)}</g>
    <g class="breathe">
      ${shape("M44 62 Q30 70 28 88 Q28 105 44 105 H76 Q92 105 92 88 Q90 70 76 62 Z", c.body, c.line, 2.6)}
      <path d="M50 66 Q42 76 43 90 Q46 102 60 102 Q74 102 77 90 Q78 76 70 66 Z" fill="${L}"/>
      ${ln("M32 90 Q36 80 43 86 M88 90 Q84 80 77 86", c.shade, 2.6)}
    </g>
    ${shape("M30 104 Q30 97 40 97 Q54 98 54 104 Q50 107.6 40 107.4 Q32 107.4 30 104 Z M90 104 Q90 97 80 97 Q66 98 66 104 Q70 107.6 80 107.4 Q88 107.4 90 104 Z", PINK, PINKL, 2.1)}
    ${claws([[50, 88], [54, 88.6]], 1, 5, 2)}${claws([[70, 88], [66, 88.6]], -1, 5, 2)}${tube("M42 74 Q42 86 51 87", c.body, c.line, 6)}${tube("M78 74 Q78 86 69 87", c.body, c.line, 6)}
    <g class="head-tilt">
      ${ear}${mirror(ear)}
      ${shape("M60 32 Q80 32 82 50 Q82 60 71 65 Q67 80 60 81 Q53 80 49 65 Q38 60 38 50 Q40 32 60 32 Z", c.body, c.line, 2.5)}
      <path d="M41 55 Q49 57 53 54 Q60 50 67 54 Q71 57 79 55 Q77 60 69.4 63.4 Q66 78 60 79 Q54 78 50.6 63.4 Q43 60 41 55 Z" fill="${L}"/>
      ${look(c, 48.4, 71.6, 49, 4.6)}
      ${oval(60, 78, 4.4, 3.4, "#f08a9a", PINKL, 1.6)}${ln("M53 70 Q60 75 67 70", INK, 1.8)}
      ${ln("M50 66 L36 68 M51 70 L39 75 M70 66 L84 68 M69 70 L81 75", c.line, 1.2, .6)}${cheeks(43, 77, 57, 2.6)}
    </g>`; },

  // ── Bandicoot — eastern barred: hunched over its hind feet, sharp snout, pale bars across the rump, a short rat tail
  bandicoot: (c) => { const L = belly(c); return `
    ${floorShadow(56, 107, 42)}
    <g class="tail-wag">${tube("M22 88 Q10 90 10 76", PINK, PINKL, 3.6)}</g>
    <g class="breathe">
      ${shape("M80 52 Q50 26 26 54 Q10 78 22 98 Q28 106 46 104 L74 102 Q88 90 86 66 Z", c.body, c.line, 2.6)}
      <path d="M84 72 Q84 90 72 99.4 L54 101 Q66 88 70 70 Z" fill="${L}"/>
      ${ln("M24 63 Q33 63 39 75 M31 52 Q41 54 47 67 M42 45 Q51 48 56 59", L, 4.6)}
    </g>
    ${shape("M56 92 Q56 72 38 72 Q20 76 20 94 Q22 103 34 104 H50 Q56 102 56 92 Z", c.body, c.line, 2.5)}
    ${shape("M30 102 Q32 97 44 98 Q62 98 66 103 Q66 107.4 56 107.4 H36 Q29 107 30 102 Z", PINK, PINKL, 2.2)}
    ${claws([[74, 98], [79, 98], [84, 97]], 2, 6, 2.2)}${tube("M74 76 Q82 88 78 97", c.body, c.line, 7)}
    <g class="head-tilt">
      ${shape("M80 34 Q80 14 91 11 Q98 20 93 38 Z", c.shade, c.line, 2.3)}
      ${shape("M111 65 Q114 69 109 71 Q92 76 78 76 Q60 74 58 58 Q58 40 76 36 Q92 36 98 50 Q104 58 111 65 Z", c.body, c.line, 2.5)}
      <path d="M107 69.4 Q92 74 78 73.6 Q66 72 62 64 Q78 70 92 62 Q100 64 107 69.4 Z" fill="${L}"/>
      ${shape("M64 42 Q58 20 68 14 Q80 22 80 40 Z", c.body, c.line, 2.4)}<path d="M67.6 38 Q63 25 68.6 19.4 Q75.4 26 75.6 37 Z" fill="${PINK}"/>
      ${see(c, 84, 52, 4.8)}${oval(110, 67.4, 3, 2.8, "#f08a9a", PINKL, 1.4)}
      ${ln("M88 66 Q94 70 101 67", INK, 1.8)}${dot(76, 62, 3, ROSE, .5)}
      ${ln("M94 62 L88 60 M98 64 L95 58", c.line, 1.2, .6)}
    </g>`; },

  // ── Aardvark — earth pig: high arched back, haunches and digging claws, donkey ears, long snout ending in a round pink disc, thick tapering tail
  aardvark: (c) => { const L = belly(c), ear = (d, e) => shape(d, c.body, c.line, 2.4) + `<path d="${e}" fill="${PINK}"/>`; return `
    ${floorShadow(62, 107, 48)}
    <g class="tail-wag">${shape("M84 42 C102 46 112 68 114 103 Q110 107 106 102 C102 90 96 84 86 80 Z", c.shade, c.line, 2.5)}${ln("M100 66 Q106 78 108 92", c.line, 1.7, .4)}</g>
    ${shape("M46 74 C42 84 32 88 29 97 Q26 104 32 105.6 H40 Q45 104 43 99 C47 94 56 90 60 82 Z M80 78 C74 86 68 89 70 96 L65 100 Q63 105 69 105.6 H78 Q82 104 81 99 C85 94 92 90 94 82 Z", c.shade, c.line, 2.4)}
    ${claws([[31, 103.6], [35, 104.2]], -2, 1.6, 2)}${claws([[68, 103.8], [72, 104.2]], -2, 1.6, 2)}
    <g class="breathe">
      ${shape("M36 54 C46 36 68 28 86 38 C99 45 105 58 103 71 C102 80 95 83 95 89 C95 94 99 97 99 102 Q98 106.4 92 106.4 H82 Q78 104 81 99.6 C85 94 82 88 77 83 C70 86.6 63 86.6 57 84 C58 91 54 95 53.6 101.4 Q53 106.4 47 106.4 H39 Q35.4 104 38 99.6 C41 92 37 85 35 77 C32 68 32 61 36 54 Z", c.body, c.line, 2.6)}
      <path d="M44 80 C54 88 68 87 78 82 C68 80 56 80 44 80 Z" fill="${L}"/>
      ${ln("M97 60 C98 70 92 77 84 78 C78 76 76 68 80 62 M62 37 Q72 35 81 40", c.shade, 2.8)}${ln("M58 62 l4 3 M66 56 l4 3 M64 70 l4 3 M72 47 l4 2 M88 50 l4 3 M88 68 l3 3", c.shade, 2)}
    </g>
    ${claws([[40, 104], [44.6, 104.6], [49, 104]], -2, 2, 2.4)}${claws([[83, 104], [88, 104.6], [93, 104]], -2, 2, 2.4)}
    <g class="head-tilt">
      ${ear("M46 44 Q46 18 58 9 Q67 24 58 48 Z", "M50 40 Q50 24 57 16 Q61.6 27 55 42 Z")}
      ${shape("M12 66 Q24 58 30 48 Q38 38 50 40 Q62 46 60 62 Q56 74 42 77 Q28 80 14 82 Z", c.body, c.line, 2.5)}
      <path d="M15 77 Q34 74 58 62 Q54 72 42 74.8 Q28 77.6 16 79.6 Z" fill="${L}"/>
      ${ear("M34 46 Q24 20 33 7.6 Q46 20 47 43 Z", "M37.6 42 Q30 24 33.8 14 Q41.6 25 42.6 41 Z")}
      ${shape("M12 64 Q18 65 18 74 Q18 83 13 83.6 Q7 82 7 74 Q7 65 12 64 Z", PINK, PINKL, 2.2)}${oval(11.6, 70.6, 1.5, 2, PINKL)}${oval(11.6, 77.6, 1.5, 2, PINKL)}
      ${ln("M21 63 q3 1 4 4 M25.6 59.4 q3 1 4 4", c.shade, 1.9)}${see(c, 40, 56, 4.8)}${ln("M34 49 Q39 46 45 48.6", c.line, 1.9)}${ln("M24 73 Q31 76 37 70", ink(c), 2)}${dot(48, 65, 3, ROSE, .5)}
    </g>`; },

  // ── Anteater — giant anteater: tube of a head reaching down, tongue out for an ant, black shoulder wedge edged white, a haystack of a tail
  anteater: (c) => { const L = belly(c); return `
    ${floorShadow(62, 107, 48)}
    <g class="tail-wag">${shape("M78 42 C90 28 110 34 113 56 C115 72 114 88 111 101 L106 95 L103 105 L98 96 L94 104 L91 95 L85 98 C88 84 88 70 78 60 Z", c.shade, c.line, 2.5)}${ln("M90 42 Q104 48 106 82 M88 48 Q100 58 101 88 M100 40 Q108 48 109 66", c.line, 2, .45)}</g>
    ${shape("M54 74 C58 84 64 88 63 96 L59 101 Q58 106 64 106 H71 Q75 104 74 99 C75 92 74 84 72 76 Z M72 74 C68 84 64 88 66 95 L84 90 L88 78 Z", c.shade, c.line, 2.3)}
    <g class="breathe">
      ${shape("M38 48 C48 32 66 30 80 37 C93 43 98 56 96 67 C95 76 90 80 91 87 C92 93 96 96 96 101 Q95 106.4 89 106.4 H79 Q75 104 78 99.6 C81 93 78 86 73 80 C67 83 61 83 56 80.6 C57 88 55 94 54.4 101 Q54 106.4 48 106.4 H40 Q36 104 38 99.6 C41 92 38 83 36.6 75 C33 65 34 55 38 48 Z", c.body, c.line, 2.6)}
      <path d="M38.4 77 C40 86 42 92 39.6 100 Q38 104 41 105 H48 Q52.6 105 53 101 C53.6 94 55.6 88 54.8 79 Z" fill="${L}"/><path d="M41 88 L55 87.4 L54 95.4 L40.8 96.6 Z" fill="${DARK}"/>
      ${shape("M38 53 Q50 54 60 47.6 Q72 41 86 41 Q75 51 66.6 61 Q56 75 40 77 Q35 64 38 53 Z", DARK, "#fff", 2.4)}
      ${ln("M91 62 C90 71 84 75 78 74 M52 38 l5 4 M61 34.6 l5 4 M71 35 l5 3 M80 52 l5 3 M74 60 l5 3 M70 70 l4 3", c.shade, 2.4)}
    </g>
    ${claws([[41, 103.6], [46, 104.4]], 3.4, 2, 2.6)}${claws([[80, 104], [85, 104.6], [90, 104]], -2, 1.8, 2.2)}
    <g class="head-tilt">
      ${ln("M10 82 Q7 92 16 96 Q22 98 24 101", ROSE, 2.4)}${dot(24, 102.6, 2.4, "#d2603a")}${dot(27.8, 103, 2, "#d2603a")}
      ${shape("M8 78 Q14 64 24 50 Q30 34 44 28 Q58 26 60 40 Q60 54 48 60 Q36 64 28 72 Q20 80 13 84 Q7 84 8 78 Z", c.body, c.line, 2.5)}
      <path d="M12.6 81.6 Q22 72 34 61 Q46 56 57.4 46 Q56 54 47 58 Q34 62 26.6 70 Q18 79 12.6 81.6 Z" fill="${L}"/>
      ${union(E(51, 26, 6.4, 7.4), c.body, c.line, 2.2)}${oval(51, 26.6, 3, 4, PINK)}
      ${see(c, 41, 43, 4.6)}${ln("M34 37.4 Q38 34 44 35.6 M20 62 q3 0 4 3 M24 56 q3 0 4 3", c.line, 1.8, .8)}${dot(48, 51, 2.8, ROSE, .5)}${dot(12, 77, 1.5, INK)}${ln("M17 77 Q23 74 26 68", ink(c), 1.6)}
    </g>`; },

  // ── Pangolin — strolls on its hind legs with its hands folded, plated from brow to tail tip in overlapping horn scales
  pangolin: (c) => { const L = belly(c);
    // [x, y, size, heading of the point] — tail tip first, so every plate overlaps the one behind it
    const plates = [[103, 99, 7, .1], [95, 99.4, 7, .1], [97, 92, 8, .3], [89, 97, 8, .25], [89, 88, 9, .4], [81, 95, 9.4, .5], [88, 77, 9.4, .7], [79, 85, 9.6, .7], [87, 66, 9.4, .9], [77, 73, 9.8, .9], [83, 55, 9.4, 1], [73, 61, 9.8, 1], [76, 45, 9, 1.05], [66, 50, 9.4, 1.1], [66, 38, 8, .9]];
    const plate = ([x, y, r, a], i) => { const q = (u, v) => `${f1(x + r * (u * Math.cos(a) - v * Math.sin(a)))} ${f1(y + r * (u * Math.sin(a) + v * Math.cos(a)))}`; return shape(`M${q(-.7, -.8)} Q${q(.5, -1)} ${q(1.1, 0)} Q${q(.5, 1)} ${q(-.7, .8)} Q${q(-1.1, 0)} ${q(-.7, -.8)} Z`, i % 2 ? c.body : c.shade, c.line, 1.9) + ln(`M${q(-.2, 0)} L${q(.6, 0)}`, c.line, 1.2, .5); };
    return `
    ${floorShadow(60, 107, 44)}
    <g class="breathe">
      ${shape("M48 46 Q36 60 38 80 Q40 98 54 102 H90 Q100 105 104 98 Q96 88 90 68 Q84 44 66 36 Z", c.shade, c.line, 2.5)}
      <path d="M50 50 Q39 64 41 80 Q44 96 58 99 Q68 98 68 84 Q68 62 60 48 Z" fill="${L}"/>
      ${plates.map(plate).join("")}
    </g>
    ${shape("M60 80 Q76 80 74 96 L73 101 Q73 107 64 107 H46 Q40 106 42 102 Q46 99 54 99 Q50 86 60 80 Z", c.body, c.line, 2.5)}${ln("M62 88 q5 1 6 6 M58 93 q4 1 5 5", c.line, 1.5, .6)}${claws([[44, 104.4], [49, 105], [54, 105]], -3, 1, 2)}
    ${tube("M58 60 Q54 74 41 74", c.shade, c.line, 6.6)}${claws([[38, 71.6], [38, 75.6]], -5.4, 2, 2)}
    <g class="head-tilt">
      ${shape("M9 50 Q20 42 26 32 Q34 14 54 14 Q74 18 74 36 Q72 52 54 57 Q34 60 12 56 Q6 54 9 50 Z", c.body, c.line, 2.5)}
      <path d="M12 53.6 Q26 48 32 38 Q38 30 48 34 Q56 42 50 55 Q32 57.4 12 53.6 Z" fill="${L}"/>
      ${ln("M34 26 Q41 30 45 22 Q52 28 57 20 Q62 28 69 25 M48 33 Q55 36 58 28 Q63 36 71 34 M55 43 Q62 45 64 37 Q67 43 72 42", c.line, 1.8)}
      ${ceye(37, 42, 4.6)}${oval(10.6, 51, 2.6, 2.3, INK)}${ln("M22 53 Q29 56 35 51.6", INK, 1.8)}${dot(45, 49, 2.8, ROSE, .5)}
      ${ln("M53 46 q5 2 4 7", c.line, 2.2)}
    </g>`; },

  // ── Armadillo — walking armour: shoulder and hip shields joined by nine hinge bands, ringed tail, tall ears, narrow face
  armadillo: (c) => { const L = belly(c), ear = shape("M34 40 Q22 28 26 12 Q38 14 44 34 Z", PINK, c.line, 2.3), sc = (l) => ln(l.map(([x, y]) => `M${x - 3} ${y} q3 4 6 0`).join(" "), c.line, 1.7, .55); return `
    ${floorShadow(62, 107, 48)}
    <g class="tail-wag">${shape("M96 70 C110 76 115 90 114 105 Q104 101 90 90 Z", c.shade, c.line, 2.4)}${ln("M106 76 L97 87 M110.6 84 L102 94 M113 93 L107 99", c.line, 1.7, .7)}</g>
    ${shape("M40 80 C40 90 34 93 31 98 Q30 103.6 36 104 H45 Q50 102 50 96 L56 86 Z M70 84 C72 92 68 95 66 99 Q65 104 71 104.4 H80 Q85 102 85 96 L90 86 Z", c.shade, c.line, 2.3)}
    <path d="M36 82 H104 Q98 95 70 95 Q42 95 36 82 Z" fill="${L}" stroke="${c.line}" stroke-width="2.3"/>
    ${shape("M50 84 C53 92 49 96 46 100 Q45 106 51 106 H62 Q67 104 66 98 C66 93 70 90 72 84 Z M82 82 C88 90 84 95 82 100 Q81 106 87 106 H98 Q103 104 102 98 C101 92 106 88 107 80 Z", tint(c.body, .35), c.line, 2.3)}
    ${claws([[48, 104], [53, 105], [58, 104.6]], -2.4, 2, 2.2)}${claws([[84, 104], [89, 105], [94, 104.6]], -2.4, 2, 2.2)}
    <g class="breathe">
      ${shape("M32 80 Q28 32 68 28 Q110 30 109 80 Q109 89 100 88 Q70 92 40 88 Q33 88 32 80 Z", c.body, c.line, 2.7)}
      <path d="M52 32 Q68 26 84 31.6 Q92 58 87 88 Q70 90 51 88.6 Q46 58 52 32 Z" fill="${c.shade}"/>
      ${ln("M52 32 Q46 60 51 88 M58 30 Q53 60 57.4 89 M64.6 29 Q60 60 63.6 89.4 M71 28.6 Q68 60 69.6 89.4 M77.4 29.6 Q78 60 75.6 89.4 M84 31.6 Q91 60 87 88 M81 31 Q86 60 81.6 89", c.line, 1.9)}
      ${sc([[93, 44], [100, 51], [94, 55], [102, 62], [96, 66], [103, 74], [95, 78], [44, 44], [39, 80], [46, 76]])}${ln("M40 85.6 Q70 89 102 85.4", tint(c.body, .5), 1.6, .8)}
    </g>
    <g class="head-tilt">
      <g transform="translate(17 2)">${ear}</g>${ear}<path d="M35 34 Q28 26 29 17 Q35 21 39 32 Z" fill="${PINKL}" opacity=".5"/>
      ${shape("M8 75 Q18 62 24 50 Q34 34 50 38 Q62 48 58 64 Q50 78 32 79 Q20 80 10 80 Q6 78 8 75 Z", L, c.line, 2.5)}
      ${shape("M19 57 Q24 50 26 46 Q36 34 50 38 Q61 47 59 60 Q46 46 19 57 Z", c.body, c.line, 2.2)}${ln("M34 40 l3 7 M44 37 l2 9 M27 47 l2 5", c.line, 1.7, .6)}
      ${ceye(38, 60, 4.8)}${oval(9.6, 76.4, 3, 2.6, INK)}${ln("M20 74 Q28 78 35 71", INK, 2)}${dot(47, 68, 3, ROSE, .5)}
    </g>`; },

  // ── Tapir — Malayan: dark ends with a pale blanket thrown over the middle, drooping trunk, white-rimmed ears, stout three-toed legs
  tapir: (c) => { const W = tint(c.body, .84), D = deepen(c.shade, .15), B = "M36 50 C44 35 66 29 84 34 C101 38 110 51 109 65 C108 75 102 79 102 86 C102 92 106 96 106 101 Q105 106.4 99 106.4 H88 Q84 104 87 99.6 C91 93 88 87 83 82.6 C76 87.6 66 88 58 84.6 C59 92 55 95 54.6 101 Q54 106.4 48 106.4 H38 Q34 104 37 99.6 C40 92 37 85 35 77 C32 67 32 58 36 50 Z"; return `
    ${floorShadow(60, 107, 49)}
    <g class="tail-wag">${tube("M106 54 Q113 58 111 67", D, c.line, 3.6)}</g>
    ${shape("M46 74 C42 84 31 88 28 96 Q23 104 30 106 H40 Q45 104 43 99 C47 94 56 90 60 82 Z M82 76 C76 84 70 88 72 95 L67 100 Q65 106 71 106 H81 Q85 104 84 99 C88 94 94 90 96 82 Z", D, c.line, 2.4)}
    <g class="breathe">
      <path d="${B}" fill="${c.body}"/>
      <path d="M58 33 C68 30 76 31 84 34 C98 37 107 46 109 58 C98 62 92 71 90 84 L83 82.6 C76 87.6 66 88 58 84.6 C51 68 50 48 58 33 Z" fill="${W}"/>
      ${ln("M58 33 C50 48 51 68 58 84.6 M109 58 C98 62 92 71 90 84", c.line, 1.8, .45)}${ln("M66 40 Q76 37 85 41 M64 78 Q71 81 78 78", c.shade, 2, .5)}${ln("M103 66 Q98 72 97 80 M42 80 Q45 84 45 90", D, 2.6)}
      ${shape(B, "none", c.line, 2.6)}
    </g>
    ${ln("M31 104.6 v-3 M36 104.8 v-3 M71 104.8 v-3 M76 105 v-3", CREAM, 2.4, .8)}${ln("M41 105 v-3.4 M46 105 v-3.4 M51 104.4 v-3 M90 105 v-3.4 M95.6 105 v-3.4 M101 104.4 v-3", CREAM, 2.8)}
    <g class="head-tilt">
      ${oval(55, 25, 8, 8.6, D, c.line, 2.3)}${ln("M49.4 20 Q51.6 17.6 55 17.4 Q60 17.8 61.8 22", "#fff", 2.2)}
      ${shape("M36 25 Q56 20 64 38 Q68 56 54 67 Q42 75 28 74 Q22 74 21 70 Q19 81 12 80 Q6 77 8 66 Q12 54 21 43 Q27 30 36 25 Z", c.body, c.line, 2.6)}
      ${oval(38, 24, 8.4, 9, c.body, c.line, 2.3)}${ln("M31.6 22 Q33 16.6 38 16.4 Q43 16.6 44.6 22", "#fff", 2.6)}${oval(38, 26, 3.8, 4.4, PINK)}
      ${ln("M11 63 Q16 62 20 65 M13 57.6 Q18 57 22 60 M17 52 Q21 51.6 25 54.6", c.shade, 2.2)}
      ${see(c, 39, 45, 5)}${ln("M32 38.4 Q38 34.6 45 37.6", c.line, 2)}${oval(11.4, 73, 1.6, 2, INK)}${ln("M21 69 Q32 70 41 62", ink(c), 2.2)}${dot(52, 54, 3.2, ROSE, .5)}
    </g>`; },

  // ── Hyrax — sunning on a warm rock: stubby loaf of fur, blunt smiling face, two little tusks and rubbery toes
  hyrax: (c) => { const L = belly(c), R = "#9a948d", RL = "#4e4a48"; return `
    ${shape("M10 104 Q8 88 24 85 L50 81 L84 82 Q108 84 112 100 Q110 109 92 109 H28 Q12 109 10 104 Z", R, RL, 2.4)}${ln("M22 96 L36 92 L44 98 M82 92 L92 97 L104 95", RL, 1.7, .6)}
    <g class="breathe">
      ${shape("M28 60 Q18 72 20 84 Q20 95 34 95 H86 Q100 95 101 82 Q102 68 92 58 Q80 40 60 40 Q40 42 28 60 Z", c.body, c.line, 2.6)}
      ${ln("M89 66 Q95 74 93 84 M31 66 Q25 74 27 84", c.shade, 3)}
      <path d="M42 74 H78 Q82 92 74 93 H46 Q38 92 42 74 Z" fill="${L}"/>
    </g>
    ${shape("M33 86 Q41 81 48 86 L49 94 Q46 98 43.4 95 Q41 99 38 95 Q35 98 32 94 Z M87 86 Q79 81 72 86 L71 94 Q74 98 76.6 95 Q79 99 82 95 Q85 98 88 94 Z", c.shade, c.line, 2.2)}
    <g class="head-tilt">
      ${union(P("M60 18 Q84 18 91 40 Q96 60 84 72 Q74 80 60 80 Q46 80 36 72 Q24 60 29 40 Q36 18 60 18 Z") + E(33, 32, 8.4, 9) + E(87, 32, 8.4, 9), c.body, c.line, 2.6)}
      ${oval(33, 32, 4.2, 5, PINK)}${oval(87, 32, 4.2, 5, PINK)}
      <path d="M38 40 Q44 31 52 36 M82 40 Q76 31 68 36" fill="none" stroke="${L}" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M60 48 Q76 48 80 62 Q76 77 60 77 Q44 77 40 62 Q44 48 60 48 Z" fill="${L}"/>
      ${look(c, 43, 77, 47, 5.2)}
      ${shape("M53 53 Q60 50 67 53 Q66 60 60 61 Q54 60 53 53 Z", "#4a3f45", DARK, 1.4)}
      <path d="M52.6 67 L54 73 L56.6 67.6 Z M67.4 67 L66 73 L63.4 67.6 Z" fill="#fff" stroke="${INK}" stroke-width="1"/>
      ${ln("M60 61 V65.6 Q54 70 47 65 M60 65.6 Q66 70 73 65", INK, 2)}
      ${ln("M42 62 L20 58 M42 66 L21 69 M78 62 L100 58 M78 66 L99 69", ink(c), 1.2, .6)}
    </g>`; },

  // ── Aye-Aye — night lemur on a branch: bat ears, ringed amber eyes, shaggy coat, one long thin finger raised to tap for grubs
  ayeaye: (c) => { const L = tint(c.body, .6);
    const ear = shape("M36 46 Q12 46 7 24 Q9 13 20 14 Q40 18 48 34 Z", DARK, "#77717d", 2.3) + ln("M14 22 Q26 26 36 38 M12 28 Q22 34 33 41", "#8c8492", 1.7, .7); return `
    <g class="tail-wag">${shape("M80 92 Q94 90 92 74 L87 70 L93 66 L90 58 L98 57 L100 48 L106 55 L112 58 L109 66 L114 73 L108 78 L110 88 L103 90 Q96 104 82 102 Z", c.shade, c.line, 2.4)}${ln("M100 88 Q103 76 100 64 M106 72 l-1 -8", c.line, 1.8, .5)}</g>
    ${tube("M14 104 Q50 98 78 103 T106 101", "#8a6a45", "#4f3a24", 8)}
    <g class="breathe">
      ${shape("M40 60 L32 70 L36 74 L28 82 L33 86 L28 94 Q32 102 44 102 H76 Q88 102 92 94 L87 86 L92 82 L84 74 L88 70 L80 60 Z", c.body, c.line, 2.5)}
      <path d="M50 66 L46 76 L50 80 L45 90 Q50 99 60 99 Q70 99 75 90 L70 80 L74 76 L70 66 Z" fill="${L}"/>
    </g>
    ${ln("M36 100 l-3 6 M42 101 l-1 6 M48 101 l1 5 M72 101 l-1 5 M78 101 l1 6 M84 100 l3 6", "#77717d", 5)}${ln("M36 100 l-3 6 M42 101 l-1 6 M48 101 l1 5 M72 101 l-1 5 M78 101 l1 6 M84 100 l3 6", DARK, 2.8)}
    ${tube("M80 72 Q90 82 82 94", c.body, c.line, 7)}${ln("M82 95 l-4 5 M83 95 l1 6 M84 95 l5 4", DARK, 3)}
    ${ln("M19 80 L14 53 M16 82 L8 74 M22 79 L26 69", "#77717d", 5.6)}${tube("M40 73 Q34 92 20 83", c.body, c.line, 7)}${ln("M19 81 L18 66 L14 53 M16 82 L8 74 M22 80 L26 69", DARK, 3.2)}
    <g class="head-tilt">
      ${ear}${mirror(ear)}
      ${shape("M60 17 L65 13 L68 19 Q86 23 87 42 L91 47 L86 52 Q82 70 60 71 Q38 70 34 52 L29 47 L33 42 Q34 23 52 19 L55 13 Z", c.body, c.line, 2.5)}
      <path d="M60 34 Q72 24 81 36 Q84 52 72 58 Q68 68.6 60 68.6 Q52 68.6 48 58 Q36 52 39 36 Q48 24 60 34 Z" fill="${L}"/>
      ${[48, 72].map((x) => `<g class="blink"><circle cx="${x}" cy="43" r="9.4" fill="#f2a03b" stroke="${DARK}" stroke-width="2.4"/><circle cx="${x}" cy="43" r="4.8" fill="${INK}"/><circle cx="${x - 2.4}" cy="40" r="2" fill="#fff"/></g>`).join("")}
      ${nose(60, 55, 3.8, 2.8, "#c96f7c")}<path d="M57.6 61.6 h4.8 v5 h-4.8 Z" fill="#fff" stroke="${INK}" stroke-width="1.2"/>${ln("M60 58 V61 Q55 64 51 60.6 M60 61 Q65 64 69 60.6", INK, 1.8)}
    </g>`; },

  // ── Star-Nosed Mole — popping out of its hill: a pink star of feelers for a nose, spade hands with long claws
  starnosedmole: (c) => { const ray = Array.from({ length: 14 }, (_, i) => { const a = (i + .5) * Math.PI / 7, r = i % 2 ? 20 : 17; return `M${f1(60 + 6 * Math.cos(a))} ${f1(56 + 6 * Math.sin(a))} L${f1(60 + r * Math.cos(a))} ${f1(56 + r * Math.sin(a))}`; }).join(" ");
    const hand = claws([[14, 72], [20, 68], [27, 67], [34, 69]], -1.6, -7, 2.8) + shape("M12 74 Q16 66 28 66 Q39 68 40 78 Q40 92 28 93 Q12 91 12 74 Z", PINK, PINKL, 2.3) + ln("M19 80 Q26 76 33 80", PINKL, 1.8, .6); return `
    ${floorShadow(60, 107, 48)}
    <g class="breathe">
      ${shape("M60 11 Q88 12 93 46 Q97 74 95 98 H25 Q23 74 27 46 Q32 12 60 11 Z", c.body, c.line, 2.6)}
      ${ln("M34 50 Q32 66 33 80 M86 50 Q88 66 87 80", c.shade, 3.2)}${ln("M40 24 Q47 17.6 56 17", "#fff", 3.4, .4)}
      <path d="M42 90 Q60 83 78 90 L79 97 H41 Z" fill="${belly(c)}"/>
    </g>
    ${shape("M7 104 Q8 94 20 95 Q26 87 38 92 Q48 87 58 92 Q70 86 80 92 Q92 87 100 95 Q112 94 113 104 Q108 109 60 109 Q12 109 7 104 Z", "#8a6a45", "#4f3a24", 2.4)}${ln("M24 101 q4 -3 8 0 M56 99 q5 -3 9 0 M88 101 q4 -3 8 0", "#4f3a24", 1.7, .6)}
    <g class="tail-wag">${hand}</g><g class="tail-wag">${mirror(hand)}</g>
    <g class="head-tilt">
      ${look(c, 44, 76, 33, 3.8)}${ln("M51 81 Q60 86 69 81", ink(c), 2.2)}
      ${ln(ray, PINKL, 7)}${ln(ray, "#f58fa0", 3.6)}
      ${oval(60, 56, 8.6, 8, "#f58fa0", PINKL, 2)}${oval(57, 56, 1.7, 2.3, "#8a3f4c")}${oval(63, 56, 1.7, 2.3, "#8a3f4c")}
      ${cheeks(37, 83, 43, 3.6)}
    </g>`; },

  // ── Naked Mole Rat — a wrinkled bare sausage on short legs: digging teeth in front of closed lips, a pin eye, no ears, a few whiskers
  nakedmolerat: (c) => { const L = belly(c), B = "M12 58 C13 41 28 32 44 35 C64 31 90 36 102 53 C112 68 109 87 97 93 C78 99 56 98 40 92 C20 91 11 75 12 58 Z";
    const foot = (x, y, f) => shape(`M${x} ${y} C${x + 1} ${y + 8} ${x - 5} ${y + 10} ${x - 8} ${y + 13} Q${x - 10} ${y + 18} ${x - 4} ${y + 18} H${x + 9} Q${x + 14} ${y + 16} ${x + 13} ${y + 10} L${x + 17} ${y - 2} Z`, f, c.line, 2.3) + ln(`M${x - 5} ${y + 15} v3 M${x - 1} ${y + 15} v3 M${x + 3} ${y + 15} v3`, c.line, 1.5, .75); return `
    ${floorShadow(60, 107, 48)}
    <g class="tail-wag">${tube("M100 84 Q115 86 111 68", c.body, c.line, 4)}</g>
    ${foot(32, 85, c.shade)}${foot(74, 86, c.shade)}
    <g class="breathe">
      <path d="${B}" fill="${c.body}"/>
      <path d="M22 78 C42 88 80 90 107 76 C105 86 101 91 97 93 C78 99 56 98 40 92 C31 91 25 86 22 78 Z" fill="${L}" opacity=".85"/>
      ${ln("M52 35 Q61 46 57 60 M59 34 Q69 48 64 66 M58 74 Q55 80 57 86 M74 35 Q80 42 79 50 M83 38 Q93 50 88 66 M92 43 Q101 54 97 70 M75 60 Q78 70 73 78 M82 78 q5 4 11 1 M70 86 q6 3 12 1", c.shade, 2.5)}${ln("M30 38 Q36 42 44 40 M27 43.6 Q34 47.4 42 45", c.shade, 2)}
      ${shape(B, "none", c.line, 2.6)}
    </g>
    ${foot(50, 88, c.body)}${foot(88, 86, c.body)}
    <g class="head-tilt">
      <path d="M14 56 C22 50 36 54 39 64 C40 76 30 82 22 78 C15 72 12 64 14 56 Z" fill="${L}"/>
      ${shape("M16 72 L25.6 73.6 L23 90 Q17 91.6 15.6 87 Z M27 73.8 L35 73 L33 87.6 Q29 91.6 25 89 Z", "#fff8e2", "#8a7a55", 1.8)}
      ${ln("M16 71 Q21 76 26 72 Q32 77 39 70", INK, 2.2)}
      ${shape("M13 58 Q20 52 28 56.6 Q30 64 21 66 Q13 65 13 58 Z", PINK, PINKL, 2)}${dot(18, 60.4, 1.5, PINKL)}${dot(23.6, 60.8, 1.5, PINKL)}
      ${see(c, 37, 52, 3.4)}${ln("M32 47.4 Q36 44.8 41 46.6 M43 55 q1.6 2 .6 4.6", c.line, 1.7)}${oval(50, 53, 2.2, 3.6, c.shade, c.line, 1.2)}${dot(44, 66, 3.6, ROSE, .55)}
      ${ln("M33 65 L46 61 M33 68 L47 70 M14 66 L7 63 M14 69 L6 71", ink(c), 1.2, .6)}
    </g>`; },

  // ── Solenodon — shaggy night digger: a long bendy snout sniffing upwards, scruffy ruff, long claws and a scaly rat tail
  solenodon: (c) => { const L = belly(c); return `
    ${floorShadow(58, 107, 44)}
    <g class="tail-wag">${tube("M24 84 Q6 86 11 66 Q15 54 25 58", PINK, PINKL, 4.6)}${ln("M15 80 l-3 3 M11 74 l-4 1 M12 66 l-4 -1 M16 60 l-2 -3", PINKL, 1.4, .7)}</g>
    ${shape("M32 86 L30 101 H42 L46 90 Z M66 88 L68 101 H79 L80 86 Z", c.shade, c.line, 2.3)}${claws([[32, 101], [37, 102]], 2, 4, 2)}${claws([[70, 101], [75, 102]], 3, 4, 2)}
    <g class="breathe">
      ${shape("M80 40 L70 36 L66 30 L60 35 L52 30 L48 37 L39 36 L37 44 L28 46 L28 55 L20 60 L23 68 L17 76 L23 82 L21 90 L30 92 L34 99 L42 95 L50 100 L57 95 L66 99 L72 93 L82 92 Q92 76 86 54 Z", c.body, c.line, 2.5)}
      <path d="M42 90 Q62 92 80 78 L79 88 L71 90 L66 95 L57 91.6 L50 96 L42 92 Z" fill="${L}"/>
      ${ln("M42 48 l-6 5 M54 44 l-6 5 M38 62 l-6 5 M50 58 l-6 5 M62 54 l-6 5 M46 73 l-6 5 M59 69 l-6 5", c.shade, 2.6)}
    </g>
    ${tube("M46 88 L48 100", c.body, c.line, 8)}${claws([[45, 102], [50, 103], [54, 102]], 4, 4, 2.4)}${tube("M80 82 Q88 90 86 99", c.body, c.line, 8)}${claws([[83, 101], [88, 102], [92, 100]], 5, 5, 2.6)}
    <g class="head-tilt">
      ${oval(83, 26, 7.4, 8, c.shade, c.line, 2.2)}
      ${shape("M112 38 Q115 42 110 45 Q102 50 98 57 Q90 72 74 72 L68 77 L66 70 L58 70 L60 63 L53 58 L58 53 L54 46 L61 43 L60 35 L67 34 Q74 27 84 32 Q92 38 97 42 Q104 42 108 38 Q110 36.6 112 38 Z", c.body, c.line, 2.5)}
      <path d="M107 45 Q101 49 96.4 56 Q88 69.6 75 69.6 Q70 66 72 62 Q84 62 92 52 Q98 47 107 45 Z" fill="${L}"/>
      ${oval(68, 32, 8.4, 9, c.body, c.line, 2.3)}${oval(68, 32.6, 4.4, 5.2, PINK)}
      ${see(c, 85, 47, 4.4)}${oval(111, 41, 2.9, 3.4, "#f08a9a", PINKL, 1.4)}${ln("M82 62 Q90 62 94 54", INK, 1.8)}${dot(76, 56, 3, ROSE, .5)}
      ${ln("M98 47 L103 33 M96 45 L95 31 M100 51 L110 56", ink(c), 1.2, .6)}
    </g>`; },
};

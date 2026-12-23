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
    ${claws([[80, 101], [86, 101], [92, 101]], 3, 4)}${claws([[38, 101], [44, 101], [50, 101]], -4, 4)}
    <g class="breathe">
      ${shape("M36 78 Q34 44 66 34 Q100 36 102 78 Q102 92 94 102 H78 L74 95 H58 L54 102 H38 Q34 92 36 78 Z", c.shade, c.line, 2.6)}
      ${rows.map((r) => `<path d="${r.map(([x, y]) => sp(x, y)).join(" ")}" fill="${CREAM}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round"/>`).join("")}
      <path d="M38 88 Q60 96 100 88 Q100 96 93.4 100.6 H79 L75 93.6 H57 L53 100.6 H39 Q37 94 38 88 Z" fill="${c.body}"/>
    </g>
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
    ${shape("M44 86 h15 v18 q-7 4 -15 0 Z M80 86 h14 v18 q-7 4 -14 0 Z", c.shade, c.line, 2.4)}
    <g class="breathe">
      ${shape("M22 56 Q32 30 66 30 Q112 30 112 72 Q112 90 107 103 Q99 108 91 103 L89 92 Q70 98 50 92 L49 103 Q39 108 31 103 L27 84 Z", c.body, c.line, 2.6)}
      <path d="M52 90 Q72 94 90 86 Q88 92 88 91 Q70 96.6 51 91 Z" fill="${belly(c)}"/>
      ${ln("M82 38 Q100 44 104 60 M94 74 q5 4 6 10 M80 52 q6 2 9 7", c.shade, 3)}
    </g>
    ${claws([[34, 103], [40, 104], [46, 103]], -1, 2, 2)}${claws([[94, 103], [100, 104], [105, 103]], -1, 2, 2)}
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
  tasmaniandevil: (c) => { const ear = shape("M34 38 Q14 34 16 14 Q34 10 46 26 Z", c.body, c.line, 2.5) + `<path d="M34 32 Q22 28 21 18 Q32 17 40 26 Z" fill="#e8606a"/>`; return `
    ${floorShadow(60, 107, 44)}
    <g class="tail-wag">${shape("M86 78 Q96 66 108 62 Q113 66 108 76 Q100 90 88 92 Z", c.body, c.line, 2.5)}</g>
    <g class="breathe">
      ${shape("M34 56 Q22 74 24 102 Q32 108 42 103 L46 95 H74 L78 103 Q88 108 96 102 Q98 74 86 56 Z", c.body, c.line, 2.6)}
      <path d="M31 84 Q46 93 60 90 Q74 93 89 84 L90 91 Q74 101 60 97 Q46 101 30 91 Z" fill="#fff"/>
      ${claws([[28, 103], [33, 104.6], [38, 103]], -.6, 2.4, 2)}${claws([[82, 103], [87, 104.6], [92, 103]], .6, 2.4, 2)}
    </g>
    <g class="head-tilt">
      ${ear}${mirror(ear)}
      ${shape("M60 22 Q88 20 93 46 Q96 62 88 76 Q76 90 60 90 Q44 90 32 76 Q24 62 27 46 Q32 20 60 22 Z", c.body, c.line, 2.6)}
      ${shape("M36 57 Q48 60 60 56 Q72 60 84 57 Q88 84 60 85 Q32 84 36 57 Z", "#8f2f3f", c.line, 2)}
      <path d="M44 78 Q60 66 76 78 Q70 83.6 60 83.6 Q50 83.6 44 78 Z" fill="${ROSE}"/>
      <path d="M41 59 L44 69.6 L48 59.4 Z M79 59 L76 69.6 L72 59.4 Z M50 59 l2.4 5 l2.6 -5.6 Z M70 59 l-2.4 5 l-2.6 -5.6 Z M42 78 L45 69 L49 79 Z M78 78 L75 69 L71 79 Z" fill="#fff"/>
      <path d="M36 57 Q42 42 60 42 Q78 42 84 57 Q72 61 60 57 Q48 61 36 57 Z" fill="${tint(c.body, .35)}"/>
      ${nose(60, 47, 6, 4)}${ln("M60 51 V56", INK, 1.8)}
      ${look(c, 42, 78, 40, 4.6)}${ln("M34 30 L47 34 M86 30 L73 34", ink(c), 2.6)}
      ${ln("M38 52 L24 50 M38 55 L25 57 M82 52 L96 50 M82 55 L95 57", ink(c), 1.3, .6)}
    </g>`; },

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
    ${shape("M46 84 L42 103 Q37 104 36 107 H50 L58 88 Z M74 84 L82 103 Q76 104 76 107 H91 L90 86 Z", c.shade, c.line, 2.3)}
    <g class="breathe">
      ${shape("M36 46 Q54 40 74 46 Q98 54 98 76 Q97 86 100 102 Q100 107 94 107 H85 Q84 103 88 102 L82 90 Q68 96 58 90 L62 102 Q63 107 57 107 H47 Q47 103 51 102 L44 84 Q34 70 36 46 Z", c.body, c.line, 2.5)}
      <path d="M38 62 Q46 88 60 88 Q72 91 82 86 Q68 78 52 78 Q44 74 38 62 Z" fill="${L}"/>
      <path d="M62 45 Q92 48 96 72 Q95 82 88 82 Q70 74 62 45 Z" fill="${D}"/>
      ${ln("M66 48 Q68 62 74 70 M74 50 Q75 64 81 75 M82 54 Q83 68 88 78 M90 61 Q90 70 93 76", "#fff", 3.2)}
    </g>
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

  // ── Aardvark — earth pig: high arched back, donkey ears, long snout ending in a round pink disc, thick tapering tail
  aardvark: (c) => { const L = belly(c), ear = (d, e) => shape(d, c.body, c.line, 2.4) + `<path d="${e}" fill="${PINK}"/>`; return `
    ${floorShadow(62, 107, 46)}
    <g class="tail-wag">${shape("M92 56 Q110 66 113 100 Q110 104 106 100 Q100 86 88 80 Z", c.shade, c.line, 2.5)}</g>
    ${shape("M54 82 L52 101 Q50 106 58 106 H66 L68 86 Z M80 82 L78 101 Q76 106 84 106 H90 L92 84 Z", c.shade, c.line, 2.4)}
    <g class="breathe">
      ${shape("M36 58 Q48 30 76 34 Q104 40 105 74 Q104 90 106 101 Q105 106 98 106 H89 Q86 104 88 100 L84 88 Q70 94 58 87 L56 101 Q55 106 48 106 H39 Q37 104 39 100 L38 78 Z", c.body, c.line, 2.6)}
      <path d="M46 82 Q62 91 86 84 Q84 88 83 86.6 Q70 91.6 57 85.4 Z" fill="${L}"/>
      ${ln("M68 42 Q86 44 94 58 M88 70 Q94 76 93 86", c.shade, 3)}
    </g>
    ${claws([[40, 104], [45, 104.6], [50, 104]], -1.4, 2, 2.2)}${claws([[90, 104], [95, 104.6], [100, 104]], -1.4, 2, 2.2)}
    <g class="head-tilt">
      ${ear("M46 44 Q46 18 58 10 Q66 24 58 48 Z", "M50 40 Q50 24 57 16.6 Q61 27 55 42 Z")}
      ${shape("M12 66 Q24 58 30 48 Q38 38 50 40 Q62 46 60 62 Q56 74 42 77 Q28 80 14 82 Z", c.body, c.line, 2.5)}
      <path d="M15 77 Q34 74 58 62 Q54 72 42 74.8 Q28 77.6 16 79.6 Z" fill="${L}"/>
      ${ear("M34 46 Q24 20 33 8.6 Q46 20 47 43 Z", "M37.6 42 Q30 24 33.8 15 Q41.6 25 42.6 41 Z")}
      ${shape("M12 64 Q18 65 18 74 Q18 83 13 83.6 Q7 82 7 74 Q7 65 12 64 Z", PINK, PINKL, 2.2)}${oval(11.6, 70.6, 1.5, 2, PINKL)}${oval(11.6, 77.6, 1.5, 2, PINKL)}
      ${see(c, 40, 56, 4.6)}${ln("M24 73 Q31 76 37 70", ink(c), 2)}${dot(48, 65, 3, ROSE, .5)}
    </g>`; },

  // ── Anteater — giant anteater: tube of a head reaching down, tongue out for an ant, black shoulder wedge edged white, flag of a tail
  anteater: (c) => { const L = belly(c); return `
    ${floorShadow(62, 107, 46)}
    <g class="tail-wag">${shape("M80 44 Q106 28 113 56 Q115 78 110 102 L104 95 L101 105 L96 96 L91 103 L90 92 L84 95 Q90 74 80 62 Z", c.shade, c.line, 2.5)}${ln("M92 48 Q104 52 104 82 M88 56 Q98 64 96 86", c.line, 2.2, .5)}</g>
    ${shape("M56 78 L58 102 Q56 106 64 106 H70 L70 80 Z M76 78 L78 102 Q77 106 84 106 H88 L88 78 Z", c.shade, c.line, 2.3)}
    <g class="breathe">
      ${shape("M40 44 Q50 28 70 34 Q92 40 94 62 L95 101 Q95 106 89 106 H81 L78 82 Q68 86 58 82 L55 101 Q54 106 48 106 H40 L41 74 Q36 60 40 44 Z", c.body, c.line, 2.6)}
      <path d="M41 72 L40.4 104 H48 Q53 104 53 101 L57 78 Z" fill="${L}"/><path d="M40.8 88 L55 88 L54 96 L40.6 96 Z" fill="${DARK}"/>
      ${shape("M40 54 Q50 54 60 48 Q72 42 84 42 Q74 52 66 62 Q56 76 43 76 Q38 64 40 54 Z", DARK, "#fff", 2.4)}
    </g>
    ${claws([[42, 104], [47, 104.6]], -3, 1.6, 2.2)}${claws([[83, 104], [88, 104.6]], -2, 1.8, 2.2)}
    <g class="head-tilt">
      ${ln("M10 82 Q7 92 16 96 Q22 98 24 101", ROSE, 2.4)}${dot(24, 102.6, 2.4, "#d2603a")}${dot(27.8, 103, 2, "#d2603a")}
      ${shape("M8 78 Q14 64 24 50 Q30 34 44 28 Q58 26 60 40 Q60 54 48 60 Q36 64 28 72 Q20 80 13 84 Q7 84 8 78 Z", c.body, c.line, 2.5)}
      <path d="M12.6 81.6 Q22 72 34 61 Q46 56 57.4 46 Q56 54 47 58 Q34 62 26.6 70 Q18 79 12.6 81.6 Z" fill="${L}"/>
      ${union(E(50, 26, 6, 7), c.body, c.line, 2.2)}${oval(50, 26.6, 2.8, 3.8, PINK)}
      ${see(c, 41, 43, 4.4)}${dot(48, 51, 2.8, ROSE, .5)}${dot(12, 77, 1.5, INK)}${ln("M17 77 Q23 74 26 68", INK, 1.6)}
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
  armadillo: (c) => { const L = belly(c), ear = shape("M34 40 Q22 28 26 12 Q38 14 44 34 Z", PINK, c.line, 2.3); return `
    ${floorShadow(62, 107, 46)}
    <g class="tail-wag">${shape("M94 74 Q112 80 113 104 Q104 100 90 90 Z", c.shade, c.line, 2.4)}${ln("M103 78 L96 88 M108 85 L101 93 M111 93 L106 98", c.line, 1.7, .7)}</g>
    ${shape("M44 86 h13 v17 q-7 4 -14 0 Z M78 86 h13 v17 q-7 4 -14 0 Z", tint(c.body, .4), c.line, 2.3)}
    ${shape("M54 86 h13 v18 q-7 4 -14 0 Z M88 84 h13 l1 20 q-7 4 -14 0 Z", L, c.line, 2.3)}
    <path d="M36 84 H102 Q98 95 70 95 Q42 95 36 84 Z" fill="${L}" stroke="${c.line}" stroke-width="2.3"/>
    ${claws([[56, 104], [60, 105], [64, 104]], -1.6, 2, 2)}${claws([[91, 104], [95, 105], [99, 104]], -1.6, 2, 2)}
    <g class="breathe">
      ${shape("M32 80 Q28 32 68 30 Q110 32 109 82 Q108 89 100 88 Q70 92 40 88 Q33 88 32 80 Z", c.body, c.line, 2.7)}
      <path d="M54 32.6 Q68 28 82 32.6 Q90 58 86 88 Q70 90 53 88.6 Q48 58 54 32.6 Z" fill="${c.shade}"/>
      ${ln("M54 33 Q48 60 53 88 M61 31 Q56 60 60 89 M68 30.6 Q65 60 67 89.6 M75 31 Q74 60 73.6 89.4 M82 33 Q88 60 86 88", c.line, 2)}
      ${ln("M94 46 l4 3 M100 58 l3 4 M94 60 l4 3 M100 72 l3 4 M93 74 l4 3 M42 46 l3 3 M37 60 l3 3 M44 62 l3 3", c.line, 2, .6)}
    </g>
    <g class="head-tilt">
      <g transform="translate(17 2)">${ear}</g>${ear}<path d="M35 34 Q28 26 29 17 Q35 21 39 32 Z" fill="${PINKL}" opacity=".5"/>
      ${shape("M8 75 Q18 62 24 50 Q34 34 50 38 Q62 48 58 64 Q50 78 32 79 Q20 80 10 80 Q6 78 8 75 Z", L, c.line, 2.5)}
      ${shape("M19 57 Q24 50 26 46 Q36 34 50 38 Q61 47 59 60 Q46 46 19 57 Z", c.body, c.line, 2.2)}${ln("M34 40 l3 7 M44 37 l2 9", c.line, 1.7, .6)}
      ${ceye(38, 60, 4.8)}${oval(9.6, 76.4, 3, 2.6, INK)}${ln("M20 74 Q28 78 35 71", INK, 2)}${dot(47, 68, 3, ROSE, .5)}
    </g>`; },

  // ── Tapir — Malayan: dark ends with a pale blanket thrown over the middle, drooping trunk, white-rimmed ears, stout legs
  tapir: (c) => { const W = tint(c.body, .82), D = deepen(c.shade, .15); return `
    ${floorShadow(62, 107, 47)}
    <g class="tail-wag">${tube("M104 58 Q111 62 109 70", D, c.line, 3.6)}</g>
    ${shape("M56 82 V102 Q55 106 62 106 H70 V84 Z M80 82 V102 Q79 106 86 106 H92 V84 Z", D, c.line, 2.4)}
    <g class="breathe">
      ${shape("M34 48 Q50 30 78 34 Q108 38 109 70 L108 101 Q108 106 101 106 H92 L89 88 Q74 95 59 89 L56 101 Q56 106 49 106 H40 L39 80 Q32 64 34 48 Z", c.body, c.line, 2.6)}
      <path d="M62 34 Q70 32.4 78 35.4 Q100 38 106 56 Q100 70 94 87 Q76 94.6 61 88 Q54 62 62 34 Z" fill="${W}"/>
      ${ln("M62 34 Q54 62 61 88 M106 56 Q100 70 94 87", c.line, 1.8, .5)}
    </g>
    ${ln("M44 105 v-3 M49 105 v-3 M97 105 v-3 M102 105 v-3", CREAM, 2.4)}
    <g class="head-tilt">
      ${oval(54, 24, 8, 8.6, D, c.line, 2.3)}
      ${shape("M36 25 Q56 20 64 38 Q68 56 54 67 Q42 75 28 74 Q21 74 21 69 Q18 78 12 77 Q6 74 8 66 Q12 54 21 43 Q27 30 36 25 Z", c.body, c.line, 2.6)}
      ${oval(38, 24, 8.4, 9, c.body, c.line, 2.3)}${ln("M31.6 22 Q33 16.6 38 16.4 Q43 16.6 44.6 22", "#fff", 2.6)}${oval(38, 26, 3.8, 4.4, PINK)}
      ${see(c, 39, 45, 4.8)}${oval(11.6, 70, 1.6, 2, INK)}${ln("M21 68 Q32 69 41 61", ink(c), 2.2)}${dot(52, 54, 3.2, ROSE, .5)}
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

  // ── Naked Mole Rat — a wrinkled little sausage: long digging teeth in front of closed lips, pin eyes, no ears, a few whiskers
  nakedmolerat: (c) => { const L = belly(c); return `
    ${floorShadow(62, 107, 46)}
    <g class="tail-wag">${tube("M98 84 Q112 84 110 68", c.body, c.line, 4.4)}</g>
    ${shape("M48 88 L44 102 Q40 107 50 107 H57 L60 90 Z M88 86 L92 102 Q88 107 97 107 H103 L101 84 Z", c.shade, c.line, 2.3)}
    <g class="breathe">
      ${shape("M34 42 Q62 34 86 46 Q106 58 104 82 Q102 98 82 99 Q58 102 42 94 Q28 80 34 42 Z", c.body, c.line, 2.6)}
      <path d="M44 88 Q66 98 98 86 Q94 96.4 82 96.8 Q58 99 46 93 Z" fill="${L}"/>
      ${ln("M72 43 Q80 52 78 64 M82 47 Q90 56 88 70 M91 54 Q98 64 95 76 M70 58 Q74 66 71 74 M78 78 q6 2 10 -2", c.shade, 2.8)}
    </g>
    ${shape("M36 84 L32 100 Q26 102 27 106 Q36 108.4 44 106 L50 88 Z M72 88 L74 101 Q68 102 69 106 Q78 108.4 86 106 L86 86 Z", c.body, c.line, 2.4)}${ln("M31 104 v3 M36 104.4 v3 M73 104 v3 M78 104.4 v3", c.line, 1.5, .7)}
    <g class="head-tilt">
      ${shape("M42 13 Q66 13 72 36 Q78 58 64 70 Q54 77 42 77 Q30 77 20 70 Q6 58 12 36 Q18 13 42 13 Z", c.body, c.line, 2.6)}
      ${ln("M28 22 Q42 15.6 56 22 M31 28 Q42 23 53 28 M17 58 Q21 64 19 68 M67 58 Q63 64 65 68 M22 57 Q25 63 24 69 M62 57 Q59 63 60 69", c.shade, 2.6)}
      ${oval(16, 42, 2.4, 4, c.shade)}${oval(68, 42, 2.4, 4, c.shade)}
      <path d="M42 45 Q56 45 59 55 Q57 66 42 66 Q27 66 25 55 Q28 45 42 45 Z" fill="${L}"/>
      ${look(c, 26, 58, 39, 3.4)}
      ${shape("M34 47.6 Q42 43 50 47.6 Q51 54 42 55 Q33 54 34 47.6 Z", PINK, PINKL, 1.9)}${dot(39.4, 50.4, 1.3, PINKL)}${dot(44.6, 50.4, 1.3, PINKL)}
      ${ln("M29 60 Q36 64 42 60 Q48 64 55 60", INK, 2)}
      ${shape("M34.6 61.6 H41.4 V76 Q38 78 35.6 75 Z M42.6 61.6 H49.4 L48.4 75 Q46 78 42.6 76 Z", "#fff8e2", "#8a7a55", 1.7)}
      ${ln("M25 54 L10 50 M25 57 L11 59 M59 54 L74 50 M59 57 L73 59", ink(c), 1.2, .6)}${cheeks(20, 64, 50, 3)}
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

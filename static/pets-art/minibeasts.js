// pets-art/minibeasts.js — BESPOKE hand-drawn SVG art for the MINIBEASTS batch of NADO Pets (extra
// insects & arachnids, distinct from the bugs.js batch). Each entry: slug -> (c) => "<svg inner markup>"
// for <svg viewBox="0 0 120 120">. Coat: c.body (main), c.shade (darker accent/underside), c.line
// (outline). Fliers => float:true (frame drifts). viewBox 0 0 120 120, x,y kept in [6,114].
// Counts are the animal's own: insects and the springtail 6 legs, arachnids 8, the pill bug a pair per body plate.
import { pom, tube, INK, mirror, tint, lum } from "../pets-draw.js";

const WING = "#eef5ff";   // gossamer wing (kept light so the outline reads on any coat)
const P = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${+o.toFixed(1)}"` : ""}/>`;
const L = (d, l, w = 2, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${+o.toFixed(1)}"` : ""}/>`;
const O = (x, y, rx, ry, f, o = 1) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}"${o < 1 ? ` opacity="${+o.toFixed(1)}"` : ""}/>`;
const both = (s) => s + mirror(s);
// feelers and other bare lines: the coat's outline, lifted when it would sink into the dark page
const wire = (c) => lum(c.line) >= 0.2 ? c.line : lum(c.body) < 0.32 ? tint(c.body, 0.25) : c.body;
// a big glossy eye with a white rim, readable on every coat; blinks
const look = (x, y, r, dx = 0) => `<g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${INK}" stroke-width="1.4"/><circle cx="${x + dx}" cy="${y}" r="${(r * 0.66).toFixed(1)}" fill="${INK}"/><circle cx="${(x + dx - r * 0.24).toFixed(1)}" cy="${(y - r * 0.28).toFixed(1)}" r="${(r * 0.26).toFixed(1)}" fill="#fff"/></g>`;
const grin = (x, y, w = 4, h = 4, col = INK) => L(`M${x - w} ${y} q${w} ${h} ${2 * w} 0`, col, 1.7);
const blush = (x1, x2, y, r = 2.8) => O(x1, y, r, +(r * 0.7).toFixed(1), "#ff7d7d", 0.5) + O(x2, y, r, +(r * 0.7).toFixed(1), "#ff7d7d", 0.5);

export const ART_MINIBEASTS = {
  // Jumping Spider — boxy furry face filled by two enormous eyes with two small ones beside them, front pair of legs waving, eight legs in all
  jumpingspider: (c) => { const T = tint(c.body, 0.55);
    return `
    <g class="breathe">${pom(60, 88, 21, c.shade, c.line, 16, 2.4)}</g>
    ${both(tube("M42 76 C26 66 14 72 12 88", c.body, c.line, 5) + tube("M42 84 C30 78 21 86 20 101", c.body, c.line, 5) + tube("M46 90 C38 90 33 98 33 108", c.body, c.line, 5))}
    <g class="tail-wag">${both(tube("M42 64 C28 62 20 48 16 26", c.body, c.line, 6.4) + L("M18.5 37 L17 29", T, 6.4))}</g>
    <g class="head-tilt">
      ${pom(60, 60, 30, c.body, c.line, 22, 2.5)}
      ${F("M36 46 Q48 34 60 41 Q72 34 84 46 Q72 42 60 49 Q48 42 36 46 Z", T)}
      ${look(47, 61, 11.5, 1.2)}${look(73, 61, 11.5, -1.2)}${look(34, 53, 4)}${look(86, 53, 4)}
      ${both(pom(51, 84, 6.6, T, c.line, 9, 2))}${blush(38, 82, 75, 3)}${grin(60, 75, 4.4, 4.4)}
    </g>`; },

  // Wolf Spider — a mother seen from above, striped down the back, with her spiderlings riding on the abdomen; long strong legs
  wolfspider: (c) => { const T = tint(c.body, 0.5);
    const baby = (x, y) => `<g>${L(`M${x - 6} ${y - 3} l-3 -2 M${x - 6} ${y + 2} l-3 2 M${x + 6} ${y - 3} l3 -2 M${x + 6} ${y + 2} l3 2`, c.line, 1.4)}<circle cx="${x}" cy="${y}" r="6" fill="${c.body}" stroke="${c.line}" stroke-width="1.8"/>${[-2.3, 2.3].map((e) => `<circle cx="${(x + e).toFixed(1)}" cy="${y - 1}" r="2" fill="#fff"/><circle cx="${(x + e).toFixed(1)}" cy="${y - 1}" r="1.1" fill="${INK}"/>`).join("")}${L(`M${x - 1.5} ${y + 2.6} q1.5 1.4 3 0`, INK, 0.9)}</g>`;
    return `
    ${both(tube("M46 74 C32 62 24 48 11 48", c.body, c.line, 4.4) + tube("M44 80 C30 74 20 70 9 77", c.body, c.line, 4.4) + tube("M45 87 C32 86 22 90 15 102", c.body, c.line, 4.4) + tube("M50 93 C42 96 37 102 36 110", c.body, c.line, 4.4))}
    <g class="breathe">
      ${P("M60 14 C78 14 89 28 88 43 C87 58 74 67 60 67 C46 67 33 58 32 43 C31 28 42 14 60 14 Z", c.shade, c.line, 2.6)}
      ${F("M52 22 Q60 16 68 22 L66 60 Q60 64 54 60 Z", T, 0.6)}${baby(47, 34)}${baby(72, 32)}${baby(60, 22)}${baby(60, 45)}${baby(43, 50)}${baby(77, 49)}
    </g>
    <g class="head-tilt">
      ${both(tube("M52 98 Q49 104 53 109", c.shade, c.line, 3.4))}
      ${P("M37 82 C35 68 46 58 60 58 C74 58 85 68 83 82 C82 96 72 102 60 102 C48 102 38 96 37 82 Z", c.body, c.line, 2.6)}
      ${F("M56 60 h8 L63 72 Q60 74 57 72 Z", T)}${L("M46 65 Q43 70 43 75 M74 65 Q77 70 77 75", c.shade, 3.4)}
      ${look(51, 80, 6.6)}${look(69, 80, 6.6)}${both(`<circle cx="51" cy="68" r="2.4" fill="${INK}"/><circle cx="50.4" cy="67.4" r="0.8" fill="#fff"/>`)}${blush(44, 76, 90, 2.8)}${grin(60, 90, 4, 4)}
    </g>`; },

  // Black Widow — hanging from her thread: a glossy globe with the red hourglass, small head below, eight long slender legs
  blackwidow: (c) => { const W = wire(c), leg = (d) => L(d, W, 6) + L(d, c.shade, 2.8);
    return `
    ${L("M60 6 V16", "#cfd8e3", 1.6)}
    ${both(leg("M50 80 C36 70 26 44 32 16") + leg("M48 84 C30 80 14 62 14 40") + leg("M48 90 C32 90 16 94 11 110") + leg("M52 96 C42 98 34 102 33 111"))}
    <g class="breathe">
      <circle cx="60" cy="45" r="30" fill="${c.body}" stroke="${W}" stroke-width="2.4"/>
      ${F("M33 55 Q44 68 60 68 Q76 68 87 55 Q82 74 60 74 Q38 74 33 55 Z", c.shade)}
      ${F("M39 40 Q42 26 55 22 Q46 30 44 42 Z", "#fff", 0.5)}
      ${P("M49 30 Q60 27 71 30 Q68 40 62.5 45 Q68 50 71 60 Q60 63 49 60 Q52 50 57.5 45 Q52 40 49 30 Z", "#e2322d", "#7d1512", 1.6)}
    </g>
    <g class="head-tilt">
      <circle cx="60" cy="88" r="18" fill="${c.body}" stroke="${W}" stroke-width="2.4"/>
      ${look(52.5, 86, 5.6)}${look(67.5, 86, 5.6)}${blush(47, 73, 94, 2.6)}${grin(60, 94, 4, 4, "#fff")}
    </g>`; },

  // Orb Weaver — a banded garden spider waiting in the middle of her wheel web, legs held in pairs as an X over the zigzag ribbon
  orbweaver: (c) => { const S = "#cfd8e3", Y = tint(c.body, 0.7);
    const ring = (r) => Array.from({ length: 8 }, (_, k) => { const a = (22.5 + 45 * k) * Math.PI / 180, m = a + Math.PI / 8, q = r * 0.84;
      return `${k ? "" : `M${(60 + r * Math.cos(a)).toFixed(1)} ${(60 + r * Math.sin(a)).toFixed(1)}`}Q${(60 + q * Math.cos(m)).toFixed(1)} ${(60 + q * Math.sin(m)).toFixed(1)} ${(60 + r * Math.cos(a + Math.PI / 4)).toFixed(1)} ${(60 + r * Math.sin(a + Math.PI / 4)).toFixed(1)}`; }).join("");
    const leg = (d, b) => tube(d, c.body, c.line, 3.6) + L(b, c.shade, 3.6);
    return `
    ${L("M10 39.3 L110 80.7 M39.3 10 L80.7 110 M80.7 10 L39.3 110 M110 39.3 L10 80.7", S, 1.2, 0.6)}${L([20, 30, 41, 52].map(ring).join(""), S, 1.2, 0.6)}
    ${L("M55 96 l10 3 l-10 3 l10 3 l-10 3", "#fff", 2)}
    ${both(leg("M50 36 C40 30 34 20 32 9", "M40 27 l-3 -5") + leg("M49 40 C34 36 24 26 21 15", "M34 33 l-5 -4") + leg("M50 46 C38 60 24 74 17 92", "M34 63 l-4 5") + leg("M52 48 C44 66 36 84 31 102", "M42 71 l-2 5"))}
    <g class="breathe">
      ${P("M60 48 C74 48 81 58 79 71 C77 84 68 94 60 97 C52 94 43 84 41 71 C39 58 46 48 60 48 Z", c.body, c.line, 2.5)}
      ${F("M42.5 63 Q60 71 77.5 63 L78.3 69 Q60 77 41.7 69 Z", Y)}${F("M43 76 Q60 84 77 76 L74.5 81.5 Q60 88 45.5 81.5 Z", Y)}${F("M43.5 73 Q60 81 76.5 73 L76.9 75 Q60 83 43 75 Z", c.shade)}
    </g>
    <g class="head-tilt">
      <circle cx="60" cy="38" r="17" fill="${tint(c.body, 0.25)}" stroke="${c.line}" stroke-width="2.5"/>
      ${look(53, 37, 5.4)}${look(67, 37, 5.4)}${both(`<circle cx="56.5" cy="27" r="1.5" fill="${INK}"/>`)}${blush(48, 72, 44, 2.4)}${grin(60, 44, 3.6, 3.8)}
    </g>`; },

  // Harvestman — one bean of a body (no waist) carried high on eight hair-thin legs that rise to a knee and drop to the ground
  harvestman: (c) => { const leg = (d, f) => L(d, c.line, 4.6) + L(d, f, 2) ;
    const kn = [[24, 20], [13, 38], [36, 12], [18, 58]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${c.body}" stroke="${c.line}" stroke-width="1.4"/>`).join("");
    return `
    ${both(leg("M50 58 L36 12 L27 110", c.shade) + leg("M46 62 L24 20 L16 108", c.shade) + leg("M44 68 L13 38 L8 104", c.body) + leg("M46 76 L18 58 L38 110", c.body) + kn)}
    <g class="breathe">
      ${P("M36 68 C34 50 46 40 60 40 C74 40 86 50 84 68 C82 84 72 92 60 92 C48 92 38 84 36 68 Z", c.body, c.line, 2.6)}
      ${F("M39 76 Q60 90 81 76 Q76 89 60 89.5 Q44 89 39 76 Z", c.shade)}${L("M46 51 Q60 44 74 51", tint(c.body, 0.45), 3)}
    </g>
    <g class="head-tilt">
      ${look(51, 64, 6.8)}${look(69, 64, 6.8)}${blush(43.5, 76.5, 72, 2.8)}${grin(60, 73, 4.4, 4.6)}
    </g>`; },

  // Weevil — side view: a round dimpled body and a small head drawn out into a long bent snout with elbowed feelers halfway down
  weevil: (c) => `
    ${tube("M34 88 L28 98 L32 108", c.shade, c.line, 3.6)}${tube("M54 90 L58 100 L54 108", c.shade, c.line, 3.6)}${tube("M72 84 L84 94 L86 106", c.shade, c.line, 3.6)}
    <g class="breathe">
      ${P("M10 78 C8 46 30 26 54 30 C70 33 78 48 78 66 C78 84 66 94 44 94 C24 95 11 92 10 78 Z", c.body, c.line, 2.6)}
      ${L("M12 80 Q40 88 74 78", c.shade, 2.2)}${L("M20 48 Q38 36 58 44 M15 62 Q38 50 66 58 M14 72 Q40 64 72 70", c.shade, 2, 0.8)}
      ${[[30, 40], [44, 38], [26, 53], [42, 49], [57, 51], [26, 65], [44, 61], [60, 64]].map(([x, y]) => O(x, y, 1.6, 1.6, c.shade)).join("")}${L("M26 38 Q36 31 47 32", "#fff", 2.6, 0.6)}
      ${P("M62 86 C56 70 60 46 70 40 C84 40 90 54 88 74 C84 86 72 92 62 86 Z", c.shade, c.line, 2.5)}
    </g>
    ${tube("M30 92 L20 100 L24 110", c.body, c.line, 4)}${tube("M50 93 L46 102 L40 110", c.body, c.line, 4)}${tube("M74 86 L78 98 L74 110", c.body, c.line, 4)}
    <g class="head-tilt">
      ${tube("M96 56 Q111 66 109 94", c.body, c.line, 4)}
      ${L("M109 74 L113 52 L107 38", wire(c), 2.6)}<circle cx="107" cy="35" r="3.2" fill="${c.shade}" stroke="${wire(c)}" stroke-width="1.6"/>
      <circle cx="86" cy="50" r="17" fill="${c.body}" stroke="${c.line}" stroke-width="2.5"/>
      ${look(81, 47, 5.8, 0.8)}${look(96, 47, 5.4, 0.8)}${blush(76, 99, 56, 2.6)}${grin(88, 56.5, 3.6, 4)}
    </g>`,

  // Cicada — from above: blunt wide head with an eye at each corner, broad patterned shoulders, long clear veined wings folded like a roof
  cicada: (c) => {
    const w = P("M44 50 C28 58 14 84 20 108 C24 114 34 112 42 102 C52 88 58 70 58 54 Z", WING, c.line, 2.3) + L("M46 56 C36 70 28 88 25 106 M52 58 C48 74 40 92 32 106 M37 68 L49 74 M31 81 L43 88 M26 94 L36 100", c.line, 1.3, 0.55) + L("M44 51 C30 59 17 82 21 106", c.shade, 2.8);
    return `
    ${both(tube("M40 34 L24 32 L17 22", c.shade, c.line, 3.6) + tube("M36 46 L20 48 L11 42", c.shade, c.line, 3.6) + tube("M40 60 L24 64 L12 62", c.shade, c.line, 3.6))}
    <g class="breathe">${P("M46 54 Q42 86 60 108 Q78 86 74 54 Z", c.body, c.line, 2.4)}${L("M48 76 Q60 81 72 76 M50 85 Q60 90 70 85 M54 94 Q60 97 66 94", c.shade, 2.4)}</g>
    <g class="tail-wag">${both(w)}</g>
    <g class="breathe">
      ${P("M34 34 H86 Q90 50 80 60 Q70 68 60 68 Q50 68 40 60 Q30 50 34 34 Z", c.body, c.line, 2.5)}
      ${L("M46 44 Q44 54 52 60 M74 44 Q76 54 68 60 M60 46 V60", c.shade, 3)}
    </g>
    <g class="head-tilt">
      ${both(L("M50 14 L46 6.5", wire(c), 2))}
      ${P("M30 30 C30 16 46 11 60 11 C74 11 90 16 90 30 C90 40 76 43 60 43 C44 43 30 40 30 30 Z", c.body, c.line, 2.5)}
      ${F("M52 13.5 Q60 11.5 68 13.5 L64 24 Q60 26 56 24 Z", c.shade)}
      ${look(36, 26, 7.6, 0.8)}${look(84, 26, 7.6, -0.8)}${blush(48, 72, 33, 2.8)}${grin(60, 31, 4.6, 4.6)}
    </g>`; },

  // Termite — soft pale worker facing left: broad join between body parts (no ant waist), ringed abdomen, amber head with jaws, beaded feelers
  termite: (c) => { const A = "#d98a3d", bead = (p) => p.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.5" fill="${c.body}" stroke="${wire(c)}" stroke-width="1.3"/>`).join("");
    return `
    ${tube("M52 84 L46 96 L50 106", c.shade, c.line, 3.4)}${tube("M62 86 L66 96 L62 106", c.shade, c.line, 3.4)}${tube("M72 86 L82 96 L84 106", c.shade, c.line, 3.4)}
    <g class="breathe">
      ${P("M44 60 C52 54 60 54 68 54 C84 46 106 54 111 74 C112 90 98 96 82 95 C66 94 50 94 44 84 Z", c.body, c.line, 2.5)}
      ${F("M50 88 Q80 94 108 82 Q100 94 82 93 Q62 93 50 88 Z", c.shade, 0.7)}
      ${L("M58 56 Q55 72 59 90 M70 54 Q67 74 71 93 M82 52 Q80 74 83 94 M93 54 Q92 74 94 92 M103 60 Q103 74 103 87", c.shade, 2)}
    </g>
    ${tube("M50 88 L38 98 L42 110", c.body, c.line, 3.8)}${tube("M58 90 L56 102 L52 110", c.body, c.line, 3.8)}${tube("M68 91 L76 102 L72 110", c.body, c.line, 3.8)}
    <g class="head-tilt">
      ${L("M20 48 L18 42 L14 36 L12 29 L12 22 L14 15 M32 44 L34 36 L35 29 L38 22 L42 16 L48 12", wire(c), 2)}${bead([[18, 42], [14, 36], [12, 29], [12, 22], [14, 15], [34, 36], [35, 29], [38, 22], [42, 16], [48, 12]])}
      ${P("M16 80 C8 84 8 94 15 97 C15 91 19 90 23 88 Z", "#7a3f16", c.line, 1.8)}${P("M34 84 C40 90 36 98 28 99 C30 93 27 91 24 88 Z", "#7a3f16", c.line, 1.8)}
      ${P("M8 62 C8 46 18 38 32 38 C48 38 56 50 55 64 C54 80 42 88 28 88 C14 88 8 78 8 62 Z", tint(A, 0.25), c.line, 2.6)}${O(33, 46, 9, 3, "#fff", 0.45)}
      ${look(20, 62, 5.8, -0.8)}${look(37, 62, 5.8, -0.8)}${blush(14, 45, 71)}${grin(28, 72, 4.4, 4.6)}
    </g>`; },

  // Earwig — from above: slim ringed body with short wing cases, a pair of curved pincers at the tail, bead-thin feelers, six legs
  earwig: (c) => `
    ${both(tube("M48 44 L32 40 L24 28", c.shade, c.line, 3.4) + tube("M47 54 L28 56 L18 66", c.shade, c.line, 3.4) + tube("M48 62 L32 70 L28 84", c.shade, c.line, 3.4))}
    <g class="tail-wag">${both(P("M53 90 C42 92 38 102 45 111 C48 114 54 113 57 110 C50 109 48 104 51 100 C53 97 56 96 59 95 Z", c.shade, c.line, 2.3))}</g>
    <g class="breathe">
      ${P("M46 58 C42 72 43 86 50 96 Q60 100 70 96 C77 86 78 72 74 58 Z", c.body, c.line, 2.5)}
      ${L("M45 68 Q60 74 75 68 M44.5 76 Q60 82 75.5 76 M46 84 Q60 90 74 84 M49 91 Q60 96 71 91", c.shade, 2.4)}
      ${P("M46 46 H74 L77 64 Q68 68 60 62 Q52 68 43 64 Z", tint(c.body, 0.4), c.line, 2.4)}${L("M60 47 V62", c.line, 2)}
      ${P("M46 38 H74 Q78 44 75 50 Q60 54 45 50 Q42 44 46 38 Z", c.shade, c.line, 2.4)}
    </g>
    <g class="head-tilt">
      ${both(L("M52 14 C44 4 28 6 20 16", wire(c), 2.6))}
      ${P("M41 28 C40 16 49 10 60 10 C71 10 80 16 79 28 C78 38 70 43 60 43 C50 43 42 38 41 28 Z", c.body, c.line, 2.5)}
      ${look(52, 26, 5.6)}${look(68, 26, 5.6)}${blush(46.5, 73.5, 33.5, 2.4)}${grin(60, 34, 3.8, 4)}
    </g>`,

  // Cockroach — from above: flat glossy oval, wing cases overlapping on a slant, a wide pale-rimmed shield over the head, spiny legs, whip feelers
  cockroach: (c) => {
    const spines = (d) => L(d, c.line, 1.8);
    return `
    ${both(tube("M42 50 L26 44 L20 32", c.shade, c.line, 3.8) + tube("M36 72 L18 72 L9 84", c.shade, c.line, 3.8) + tube("M40 90 L24 98 L20 111", c.shade, c.line, 3.8) + spines("M22 73 l-2 -5 M15 77 l-5 -1 M28 96 l-5 -3 M23 102 l-5 0 M23 38 l-5 1") + L("M52 104 L46 113", wire(c), 2.6))}
    <g class="breathe">
      ${P("M34 56 C28 78 38 104 60 111 C82 104 92 78 86 56 Z", c.body, c.line, 2.6)}
      ${P("M34 54 C28 74 34 96 54 109 C66 96 74 76 70 54 Z", tint(c.body, 0.18), c.line, 2.2)}${L("M42 62 Q40 82 52 100 M52 60 Q52 78 57 90 M78 62 Q78 78 68 96", c.shade, 1.8)}${L("M38 66 Q37 78 42 88", "#fff", 2.6, 0.55)}
    </g>
    <g class="head-tilt">
      ${both(L("M50 18 C38 4 18 6 8 24", wire(c), 2.5))}
      ${P("M42 28 C40 14 50 9 60 9 C70 9 80 14 78 28 Z", c.shade, c.line, 2.4)}
      ${P("M28 48 C28 32 42 22 60 22 C78 22 92 32 92 48 C92 58 76 61 60 61 C44 61 28 58 28 48 Z", tint(c.body, 0.6), c.line, 2.6)}
      ${F("M34 48 C34 36 46 28 60 28 C74 28 86 36 86 48 C86 54 72 56 60 56 C48 56 34 54 34 48 Z", c.shade)}
      ${look(50, 41, 6)}${look(70, 41, 6)}${blush(43, 77, 48.5, 2.6)}${grin(60, 48.5, 4, 4)}
    </g>`; },

  // Water Strider — a slim boat of a body standing on the water: four very long oar legs dimpling the surface, two short arms in front
  waterstrider: (c) => { const R = "#8fd0f5", leg = (d) => L(d, c.line, 5) + L(d, c.body, 2.2);
    return `
    ${O(60, 98, 54, 13, "#3c86bd", 0.45)}${[[17, 99], [103, 99], [33, 107], [87, 107]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="9.5" ry="3.2" fill="none" stroke="${R}" stroke-width="1.5"/><ellipse cx="${x}" cy="${y}" rx="4.5" ry="1.5" fill="${R}"/>`).join("")}${L("M52 100 h16 M56 105 h8", R, 1.5, 0.7)}
    ${both(leg("M52 68 L22 38 L17 98") + leg("M54 76 L34 58 L33 106"))}
    <g class="breathe">
      ${P("M60 24 C68 32 74 48 73 66 C72 78 67 84 60 84 C53 84 48 78 47 66 C46 48 52 32 60 24 Z", c.body, c.line, 2.5)}
      ${L("M60 32 V52 M54 40 Q53 48 53 54 M66 40 Q67 48 67 54", c.shade, 2.2)}
    </g>
    ${both(tube("M52 78 Q42 82 46 91", c.shade, c.line, 3))}
    <g class="head-tilt">
      ${both(L("M53 52 Q48 40 38 38", wire(c), 2.4))}
      ${P("M44 66 C43 55 51 50 60 50 C69 50 77 55 76 66 C75 77 68 82 60 82 C52 82 45 77 44 66 Z", tint(c.body, 0.25), c.line, 2.5)}
      ${look(50, 63, 6.4)}${look(70, 63, 6.4)}${blush(48.5, 71.5, 72, 2.4)}${grin(60, 71.5, 4, 4)}
    </g>`; },

  // Diving Beetle — swimming upward: a smooth egg with a pale rim and an air bubble, hind legs spread as fringed oars
  divingbeetle: (c) => { const T = "#f0cf7a";
    const oar = L("M27 82 l-5 9 M22 80 l-6 8 M17 77 l-6 7 M12.5 73 l-5 5", wire(c), 1.6) + tube("M40 84 L26 80 L10 70", c.shade, c.line, 4.6);
    return `
    ${[[16, 34, 6], [25, 20, 3.6], [103, 26, 5], [97, 14, 3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#bfe6ff" fill-opacity=".25" stroke="#bfe6ff" stroke-width="1.6"/>`).join("")}
    ${both(tube("M38 42 L26 40 L21 48", c.shade, c.line, 3.4) + tube("M34 60 L20 58 L12 52", c.shade, c.line, 3.4))}<g class="tail-wag">${both(oar)}</g>
    <circle cx="60" cy="107" r="6" fill="#d8f0ff" stroke="#bfe6ff" stroke-width="1.6"/>
    <g class="breathe">
      ${P("M29 56 C29 36 42 28 60 28 C78 28 91 36 91 56 C91 82 78 107 60 107 C42 107 29 82 29 56 Z", T, c.line, 2.6)}
      ${P("M35 56 H85 C85 80 75 102 60 102 C45 102 35 80 35 56 Z", c.body, c.line, 1.8)}${L("M60 56 V102", c.line, 2.2)}
      ${L("M43 62 Q43 80 52 93 M77 62 Q77 80 68 93", c.shade, 2)}${L("M39 61 Q39 72 43 82", "#fff", 2.8, 0.55)}
    </g>
    <g class="head-tilt">
      ${both(L("M50 16 Q42 6 32 9", wire(c), 2.4))}
      ${P("M35 54 C32 40 38 34 44 32 C44 18 50 13 60 13 C70 13 76 18 76 32 C82 34 88 40 85 54 Q60 60 35 54 Z", c.shade, c.line, 2.5)}${L("M41 44 Q60 50 79 44", c.line, 1.8, 0.6)}
      ${look(51, 30, 6.4)}${look(69, 30, 6.4)}${grin(60, 37.5, 4, 4)}
    </g>`; },

  // Dung Beetle — hard at work: walking on its front legs with its back up, rolling a ball of earth twice its size with the hind legs
  dungbeetle: (c) => { const B = "#a5713f";
    return `
    <g class="breathe">
      <circle cx="38" cy="71" r="31" fill="${B}" stroke="#4f3115" stroke-width="2.6"/>
      ${F("M9 80 Q22 98 42 96 Q62 92 68 74 Q70 98 40 101 Q14 100 9 80 Z", "#7d5128")}
      ${L("M20 56 q5 -4 9 -2 M34 50 q6 1 8 5 M16 70 q5 3 9 0 M34 68 q6 -4 10 0 M26 84 q5 2 9 -1 M46 82 q5 1 8 -3 M52 60 q4 2 5 6", "#5d3a18", 2.2)}
    </g>
    ${tube("M70 48 L56 40 L48 46", c.shade, c.line, 3.8)}${tube("M76 74 L68 90 L74 108", c.shade, c.line, 3.8)}${tube("M96 84 L104 96 L110 104", c.shade, c.line, 3.8)}
    <g class="breathe">
      ${P("M62 48 C58 28 72 12 88 18 C104 26 110 44 106 62 L78 74 C68 68 64 60 62 48 Z", c.body, c.line, 2.6)}
      ${L("M72 30 Q74 50 88 68 M82 22 Q88 42 98 63", c.shade, 2.2)}${L("M80 23 Q92 26 98 40", "#fff", 2.8, 0.45)}
      ${P("M74 74 C74 62 98 52 108 58 C114 66 112 78 104 84 C92 90 78 86 74 74 Z", c.shade, c.line, 2.5)}
    </g>
    ${tube("M72 62 L56 60 L50 70", c.body, c.line, 4)}${tube("M80 84 L82 98 L76 110", c.body, c.line, 4)}
    <g class="head-tilt">
      ${P("M82 92 C80 100 84 104 88 101 C90 106 95 106 97 103 C99 106 104 106 106 101 C110 104 113 100 111 92 Z", c.shade, c.line, 2.2)}
      ${P("M80 86 C79 75 88 70 97 71 C108 71 113 78 112 87 C111 96 104 99 96 99 C88 99 81 95 80 86 Z", c.body, c.line, 2.4)}
      ${look(90, 84, 5)}${look(103, 84, 5)}${blush(86, 107, 91, 2.2)}${grin(97, 91.5, 3.4, 3.4)}
    </g>
    ${tube("M78 82 L66 96 L62 110", c.body, c.line, 4)}`; },

  // Leaf Insect — a living leaf from above: broad veined leaf body with nibbled edges and a stem-like tip, leafy flaps on all six legs
  leafinsect: (c) => { const V = tint(c.body, 0.42), G = wire(c);
    const flap = (d) => P(d, c.shade, G, 2);
    return `
    ${both(L("M54 40 L36 36 L25 22 M54 52 L34 54 L16 50 M54 60 L36 72 L20 84", G, 3) + flap("M50 39 C46 30 36 27 31 32 C34 40 43 43 50 39 Z") + flap("M31 31 C22 30 16 22 19 11 C28 13 34 21 31 31 Z") + flap("M34 54 C30 46 19 43 13 49 C16 57 27 60 34 54 Z") + flap("M31 76 C22 74 13 81 13 91 C22 94 31 86 31 76 Z"))}
    <g class="breathe">
      ${P("M53 36 H67 C67 44 65 50 68 55 C80 58 89 66 90 77 L86 80 L87 85 C82 96 72 101 64 107 L61 113 H59 L56 107 C48 101 38 96 33 85 L34 80 L30 77 C31 66 40 58 52 55 C55 50 53 44 53 36 Z", c.body, G, 2.5)}
      ${L("M60 42 V111", V, 2.6)}${both(L("M60 61 Q50 62 40 70 M60 73 Q48 75 36 85 M60 85 Q52 87 45 95 M60 96 L54 101", V, 1.8))}
    </g>
    <g class="head-tilt">
      ${both(L("M54 12 Q50 6 43 7", G, 2.4))}
      ${P("M43 26 C42 15 50 10 60 10 C70 10 78 15 77 26 C76 37 69 42 60 42 C51 42 44 37 43 26 Z", tint(c.body, 0.18), G, 2.5)}
      ${look(52, 24, 5.8)}${look(68, 24, 5.8)}${blush(48, 72, 32, 2.4)}${grin(60, 32.5, 4, 4, "#fff")}
    </g>`; },

  // Walking Stick — a knobbly twig on six stilts, climbing to the right, with bud-like knots and a leaf scar or two
  walkingstick: (c) => { const leg = (d, f) => L(d, c.line, 5.6) + L(d, f, 2.8);
    return `
    ${leg("M76 48 L54 28 L42 10", c.shade)}${leg("M56 68 L30 50 L14 50", c.shade)}${leg("M42 82 L20 72 L8 80", c.shade)}
    <g class="breathe">
      ${tube("M12 109 L86 36", c.body, c.line, 6.4)}
      ${tube("M32 85 L36 89.5 M52 65.5 L56 69.5 M71 46.5 L75 51", c.shade, c.line, 4.4)}${L("M18 102 l6 -6 M41 80 l5 -5 M61 60 l5 -5", c.shade, 1.8)}
      ${P("M31 86 C22 84 17 76 19 67 C28 69 34 77 31 86 Z", "#8fbf4f", "#4d7a24", 1.8)}
    </g>
    ${leg("M80 50 L102 66 L112 58", c.body)}${leg("M62 70 L82 86 L84 104", c.body)}${leg("M46 86 L60 98 L56 111", c.body)}
    <g class="head-tilt">
      ${L("M92 14 Q94 7 104 7 M100 18 Q108 12 113 16", wire(c), 2.6)}
      ${P("M74 32 C72 18 82 10 94 11 C106 12 112 22 110 32 C107 44 98 48 90 47 C81 46 75 41 74 32 Z", tint(c.body, 0.15), c.line, 2.5)}
      ${look(85, 27, 5.8, 0.8)}${look(101, 28, 5.6, 0.8)}${blush(81, 104, 36, 2.6)}${grin(92.5, 36, 4, 4.4)}
    </g>`; },

  // Assassin Bug — side view: cogged crest on the back, abdomen edge flared in light and dark bars, narrow head with a beak folded beneath
  assassinbug: (c) => { const T = tint(c.body, 0.6);
    return `
    ${tube("M44 82 L36 94 L42 108", c.shade, c.line, 3)}${tube("M62 80 L70 92 L68 108", c.shade, c.line, 3)}${tube("M76 72 L92 84 L98 102", c.shade, c.line, 3)}
    <g class="breathe">
      ${P("M8 74 C6 58 24 46 48 48 L68 56 L66 80 C50 92 26 94 14 86 Q9 82 8 74 Z", c.body, c.line, 2.5)}
      ${["M9 72 Q9 64 14 59 L20 67 L15 78 Z", "M21 54 Q26 51 32 49.5 L36 60 L27 63 Z", "M40 48.5 Q46 48 52 50 L52 59 L43 59 Z"].map((d) => F(d, T)).join("")}
      ${P("M16 78 C24 62 46 54 66 58 C62 74 42 86 20 86 Q15 84 16 78 Z", c.shade, c.line, 2.2)}${L("M28 79 Q42 74 54 65", T, 1.8)}
      ${P("M56 60 L58 48 L62 38 L67 42 L70 34 L75 40 L80 34 L82 43 L88 42 L88 54 C86 66 78 78 66 80 C58 78 54 70 56 60 Z", c.body, c.line, 2.4)}
    </g>
    ${tube("M36 86 L20 94 L18 110", c.body, c.line, 3.4)}${tube("M56 82 L54 96 L60 110", c.body, c.line, 3.4)}${tube("M74 76 L84 92 L80 110", c.body, c.line, 3.4)}
    <g class="head-tilt">
      ${L("M94 26 L96 12 L108 8 M101 30 L112 20", wire(c), 2.4)}
      ${tube("M106 48 Q115 66 100 78", c.shade, c.line, 3.6)}
      ${P("M78 42 C80 30 90 24 99 26 C109 28 113 38 111 47 C109 57 100 62 91 60 C82 58 77 51 78 42 Z", c.body, c.line, 2.5)}
      ${look(89, 40, 5.6, 0.8)}${look(103, 41, 5.2, 0.8)}${grin(97, 50, 3.6, 3.6)}
    </g>`; },

  // Aphid — a plump translucent pear sipping on a green stem, two little pipes and a pointed tail at the rear, long feelers swept back
  aphid: (c) => { const T = tint(c.body, 0.5);
    return `
    ${L("M11 109 Q60 100 107 107", "#3f7a2c", 9)}${L("M11 109 Q60 100 107 107", "#7dbb4c", 5)}${P("M92 105 C94 94 104 88 113 90 C112 100 104 106 92 105 Z", "#7dbb4c", "#3f7a2c", 2)}
    ${tube("M44 86 L36 94 L38 102", c.shade, c.line, 3.2)}${tube("M62 88 L66 96 L64 102", c.shade, c.line, 3.2)}${tube("M80 84 L90 92 L90 101", c.shade, c.line, 3.2)}
    ${tube("M26 52 L16 32", c.shade, c.line, 5)}${tube("M38 42 L32 22", c.shade, c.line, 5)}${P("M16 74 L6.5 80 L18 84 Z", c.shade, c.line, 2.2)}
    <g class="breathe">
      ${P("M13 72 C12 46 32 32 56 32 C82 32 104 44 105 64 C106 82 90 92 62 93 C32 94 14 90 13 72 Z", c.body, c.line, 2.6)}
      ${F("M17 78 Q50 92 100 76 Q90 90 62 90.5 Q28 92 17 78 Z", c.shade, 0.8)}${L("M30 46 Q26 60 30 74 M44 38 Q39 54 43 72", c.shade, 2, 0.7)}${O(50, 42, 12, 4, T)}
    </g>
    ${tube("M36 90 L26 98 L28 105", c.body, c.line, 3.6)}${tube("M54 92 L52 99 L50 105", c.body, c.line, 3.6)}${tube("M74 90 L80 98 L78 105", c.body, c.line, 3.6)}
    <g class="head-tilt">
      ${L("M76 38 C72 24 62 16 48 12 M92 42 C96 28 104 20 113 20", wire(c), 2.6)}
      ${look(76, 58, 7, 0.8)}${look(96, 58, 6.6, 0.8)}${blush(68, 101, 69, 3.4)}${grin(87, 68, 4.6, 5)}
    </g>`; },

  // Springtail — mid-hop: a soft ringed body with four-jointed feelers, six short legs and the forked spring kicked out from under the tail
  springtail: (c) => { const T = tint(c.body, 0.5);
    return `
    <g class="tail-wag">${tube("M40 82 L30 90 Q18 92 9 86", c.shade, c.line, 4)}${tube("M42 82 L32 93 Q24 104 12 105", c.body, c.line, 4)}</g>
    ${tube("M58 82 Q64 92 60 100", c.shade, c.line, 3.4)}${tube("M70 80 Q78 88 76 97", c.shade, c.line, 3.4)}${tube("M82 74 Q92 80 92 89", c.shade, c.line, 3.4)}
    <g class="breathe">
      ${P("M10 62 C10 44 24 34 42 34 C60 32 74 36 82 44 L84 74 C70 86 48 88 32 84 C18 80 10 74 10 62 Z", c.body, c.line, 2.6)}
      ${F("M14 70 Q44 86 82 70 L82 75 Q66 86 44 85 Q22 82 14 70 Z", T, 0.85)}
      ${L("M26 40 Q20 58 27 80 M41 35 Q34 58 42 84 M56 35 Q51 58 57 85", c.shade, 2.2)}${L("M18 38 l-4 -5 M33 32 l-2 -6 M48 31 l0 -6 M9 54 l-3 -2", wire(c), 2)}
    </g>
    ${tube("M52 84 Q56 95 50 104", c.body, c.line, 3.6)}${tube("M64 84 Q71 94 67 104", c.body, c.line, 3.6)}${tube("M76 80 Q85 88 84 99", c.body, c.line, 3.6)}
    <g class="head-tilt">
      ${tube("M84 36 L82 22 L88 12", T, c.line, 3)}${tube("M98 38 L104 26 L111 20", T, c.line, 3)}
      ${P("M66 56 C65 41 76 33 89 33 C103 33 112 43 111 57 C110 71 100 78 88 78 C75 78 67 69 66 56 Z", c.body, c.line, 2.6)}
      ${look(81, 53, 6, 0.8)}${look(98, 53, 6, 0.8)}${blush(74, 105, 63)}${grin(90, 63, 4.6, 5)}
    </g>`; },

  // Pill Bug — a little armadillo of overlapping plates (seven on the body, small ones at the tail), a row of short legs, jointed feelers
  pillbug: (c) => { const xs = [26, 36, 46, 56, 66, 75];
    return `
    ${[26, 35, 44, 53, 62, 71, 80].map((x) => tube(`M${x} 92 q-1 7 -4 13`, c.shade, c.line, 3)).join("")}
    ${tube("M10 92 L8 101", c.shade, c.line, 3)}
    <g class="breathe">
      ${P("M8 92 C6 54 26 28 52 28 C76 28 92 48 92 84 Q92 98 80 98 L16 98 Q8 98 8 92 Z", c.body, c.line, 2.6)}
      ${F("M9 88 Q50 98 91 86 Q91 97 80 97 L16 97 Q9 97 9 88 Z", c.shade)}
      ${["M18 97 C10 76 14 56 24 43", "M29 97 C20 74 24 50 36 34", "M41 97 C32 72 36 46 49 29", "M53 97 C46 72 50 46 62 30", "M65 97 C60 74 62 52 73 36", "M77 97 C74 78 75 62 83 49"].map((d) => L(d, c.line, 2.2)).join("")}
      ${L("M30 46 Q26 54 25 62 M43 37 Q38 47 37 57 M57 36 Q52 46 51 56 M69 40 Q65 49 65 58", tint(c.body, 0.5), 2.8)}
    </g>
    <g class="head-tilt">
      ${L("M96 52 L100 36 L111 30 M104 58 L111 50 L113 42", wire(c), 2.8)}
      ${P("M72 78 C70 62 80 52 92 52 C106 52 113 62 112 76 C111 90 102 97 91 97 C80 97 73 90 72 78 Z", tint(c.body, 0.22), c.line, 2.6)}
      ${look(85, 72, 6, 0.8)}${look(101, 72, 5.8, 0.8)}${blush(79, 107, 82, 2.8)}${grin(94, 82, 4.4, 4.8)}
    </g>`; },

  // Mayfly — a slim curved body tipped with three trailing threads, tall sail wings held straight up, long front legs reaching forward
  mayfly: (c) => `
    <g class="tail-wag">${L("M24 78 C16 86 10 96 7.5 110 M24 80 C20 90 18 102 20 113 M26 80 C28 92 32 102 38 110", wire(c), 2.4)}</g>
    ${tube("M66 70 Q60 82 66 92", c.shade, c.line, 2.8)}${tube("M80 66 L98 74 L110 70", c.shade, c.line, 2.8)}${tube("M72 70 Q76 84 86 88", c.shade, c.line, 2.8)}
    <g class="tail-wag">${P("M62 56 C46 46 28 32 24 14 Q26 8 34 9 C54 14 68 36 72 56 Z", WING, c.line, 2.2)}${L("M64 52 Q46 36 32 14 M68 52 Q56 30 40 13 M44 34 l8 -6 M38 26 l6 -6 M53 43 l8 -8", c.line, 1.1, 0.5)}</g>
    <g class="breathe">
      ${P("M22 80 C34 82 44 74 54 60 C62 48 78 44 86 50 C90 60 84 70 72 73 C56 76 44 88 24 85 Q19 83 22 80 Z", c.body, c.line, 2.5)}
      ${L("M36 79 l4 5 M44 73 l6 5 M52 64 l8 8", c.shade, 2.2)}
    </g>
    <g class="tail-wag">${P("M72 54 C60 38 56 18 64 8 Q70 6.5 76 10 C88 22 88 42 82 54 Z", WING, c.line, 2.2)}${L("M75 50 Q66 28 68 11 M79 50 Q80 28 74 12 M70 34 h12 M67 23 h15", c.line, 1.1, 0.5)}</g>
    ${tube("M62 72 Q52 84 56 96", c.body, c.line, 3)}${tube("M70 73 Q68 88 76 98", c.body, c.line, 3)}${tube("M82 68 L96 84 L110 84", c.body, c.line, 3)}
    <g class="head-tilt">
      ${L("M94 36 Q96 28 102 25 M100 38 Q106 32 111 33", wire(c), 2.2)}
      <circle cx="94" cy="50" r="15" fill="${tint(c.body, 0.3)}" stroke="${c.line}" stroke-width="2.5"/>
      ${look(89, 47, 6.6, 0.8)}${look(102, 48, 6, 0.8)}${blush(85, 105, 56, 2.2)}${grin(97, 57, 3.4, 3.6)}
    </g>`,
};

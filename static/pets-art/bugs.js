// pets-art/bugs.js — BESPOKE hand-drawn SVG art for the BUGS & ARACHNIDS batch of the NADO Pets roster.
// Each entry: slug -> (c) => "<svg inner markup string>" for <svg viewBox="0 0 120 120">.
// Coat: c.body (main fill), c.shade (darker accent/underside/spots), c.line (outline stroke). Winged
// fliers => float:true (frame drifts). Helpers from ../pets-draw.js. viewBox 0 0 120 120, x,y in [6,114].
// Counts are the animal's own: insects 3 body parts + 6 legs, arachnids 8 legs, a centipede one leg pair per segment.
import { pom, tube, INK, mirror, tint, deepen, lum } from "../pets-draw.js";

const WING = "#eef5ff";   // gossamer wing (kept light so the outline reads on any coat)
const DARK = "#2b2a30";   // true black markings, a touch lighter than the page so they keep an edge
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
// an egg lying on its side around (0,0): `a` long to the left, `b` to the right, half height `h`
const egg = (a, b, h) => `M0 ${-h}A${b} ${h} 0 0 1 0 ${h}A${a} ${h} 0 0 1 0 ${-h}Z`;
// a band across that egg from x0 to x1 whose ends lie exactly on its outline; `k` bows it
const band = (a, b, h, x0, x1, k, f) => { const y = (x) => (h * Math.sqrt(1 - (x / (x < 0 ? a : b)) ** 2)).toFixed(1), r = x1 <= 0 ? a : b;
  return F(`M${x0} -${y(x0)}A${r} ${h} 0 0 1 ${x1} -${y(x1)}Q${x1 + k} 0 ${x1} ${y(x1)}A${r} ${h} 0 0 1 ${x0} ${y(x0)}Q${x0 + k} 0 ${x0} -${y(x0)}Z`, f); };

export const ART_BUGS = {
  // Honeybee — in flight, facing right: striped abdomen with a small sting, fuzzy thorax, big face, a pollen basket on the hind leg
  honeybee: (c) => `
    ${tube("M60 74 Q62 86 56 94", c.shade, c.line, 3)}${tube("M72 74 Q76 84 72 92", c.shade, c.line, 3)}${tube("M80 70 Q88 78 86 86", c.shade, c.line, 3)}
    <g class="tail-wag">${P("M68 52 C62 30 44 12 28 16 C16 22 34 44 66 56 Z", WING, c.line, 2.2)}${P("M70 52 C72 32 66 14 54 12 C44 16 52 38 66 54 Z", WING, c.line, 2.2)}
      ${L("M62 48 Q50 32 34 22 M66 46 Q64 30 57 18", c.line, 1.1, 0.45)}</g>
    <g class="breathe">
      <g transform="translate(48 68) rotate(-18)">${P("M-30 -4 L-40 0 L-30 4 Z", DARK, c.line, 1.6)}${F(egg(33, 20, 20), c.body)}
        ${band(33, 20, 20, -31, -24, -5, DARK)}${band(33, 20, 20, -18, -9, -6, DARK)}${band(33, 20, 20, -2, 7, -6, DARK)}
        ${O(-6, -12, 14, 3, "#fff", 0.35)}${L(egg(33, 20, 20), c.line, 2.4)}</g>
      ${pom(71, 61, 15, tint(c.body, 0.45), c.line, 12, 2.2)}
    </g>
    ${tube("M54 78 Q52 90 44 98", c.body, c.line, 3.4)}<circle cx="49" cy="92" r="5" fill="#f08c2e" stroke="${c.line}" stroke-width="1.8"/>
    ${tube("M66 76 Q70 90 64 100", c.body, c.line, 3.4)}${tube("M76 74 Q84 84 80 94", c.body, c.line, 3.4)}
    <g class="head-tilt">
      ${L("M88 40 Q88 26 96 18 M98 41 Q102 30 111 26", wire(c), 2.6)}<circle cx="96" cy="18" r="3" fill="${wire(c)}"/><circle cx="110.5" cy="26" r="3" fill="${wire(c)}"/>
      <circle cx="92" cy="55" r="17" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>
      ${F("M78 47 Q92 30 106 47 Q92 41 78 47 Z", c.shade)}
      ${look(86, 54, 5.2, 0.8)}${look(100, 54, 5.2, 0.8)}${blush(81, 104.5, 62)}${grin(93.5, 62.5, 3.6, 4)}
    </g>`,

  // Bumblebee — seen from the front: a round ball of fur in broad bands with a white tail, small wings, six stubby feet
  bumblebee: (c) => `
    <g class="tail-wag">${P("M40 56 C28 34 12 32 9 44 C8 58 24 66 40 66 Z", WING, c.line, 2.2)}${P("M80 56 C92 34 108 32 111 44 C112 58 96 66 80 66 Z", WING, c.line, 2.2)}
      ${L("M38 60 Q26 48 16 44 M82 60 Q94 48 104 44", c.line, 1.1, 0.45)}</g>
    <g class="breathe">
      ${both(tube("M36 82 Q26 84 22 92", c.shade, c.line, 3.6) + tube("M40 94 Q32 100 31 107", c.shade, c.line, 3.6))}
      ${pom(60, 76, 32, c.body, c.line, 18, 2.4)}
      ${F("M31 78 Q60 90 89 78 Q90 86 86 91 Q60 102 34 91 Q30 86 31 78 Z", DARK)}
      ${F("M38 96 Q60 106 82 96 Q74 107 60 107.5 Q46 107 38 96 Z", "#fbf7ec")}
      ${both(tube("M47 78 Q43 86 47 91", c.shade, c.line, 3.6))}
    </g>
    <g class="head-tilt">
      ${both(L("M53 26 Q50 14 42 11", wire(c), 2.6) + `<circle cx="42" cy="11" r="3" fill="${wire(c)}"/>`)}
      ${pom(60, 45, 23, c.shade, c.line, 14, 2.4)}
      ${pom(60, 51, 14, tint(c.body, 0.6), "none", 11, 0)}
      ${look(49, 44, 6)}${look(71, 44, 6)}${blush(43, 77, 54, 3.2)}${grin(60, 54, 4.5, 5)}
    </g>`,

  // Ladybug — from above: domed shell split down the middle, seven spots, black shoulder plate with white patches, six legs
  ladybug: (c) => `
    ${both(tube("M34 52 Q22 48 14 40", c.shade, c.line, 3.4) + tube("M30 72 Q18 72 9 77", c.shade, c.line, 3.4) + tube("M36 92 Q26 98 21 107", c.shade, c.line, 3.4))}
    <g class="breathe">
      <circle cx="60" cy="72" r="37" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/>
      ${F("M27 88 Q60 112 93 88 Q82 108 60 108 Q38 108 27 88 Z", c.shade, 0.6)}
      ${L("M60 40 V108", c.line, 2.6)}
      ${both(O(42, 63, 7, 7.6, DARK) + O(35, 82, 5.4, 6.2, DARK) + O(50, 91, 6, 6.6, DARK))}${O(60, 48, 7, 8, DARK)}
      ${F("M31 58 Q36 46 46 42 Q38 50 35 60 Z", "#fff", 0.45)}
    </g>
    <g class="head-tilt">
      ${both(L("M52 18 Q48 9 40 9", wire(c), 2.6) + `<circle cx="40" cy="9.5" r="2.8" fill="${wire(c)}"/>`)}
      ${P("M36 46 C34 26 46 15 60 15 C74 15 86 26 84 46 Q60 36 36 46 Z", DARK, c.line, 2.4)}
      ${both(F("M39 41 Q37 32 43 27 Q46 34 45 39 Z", "#fff"))}
      ${look(53, 26, 5.2)}${look(67, 26, 5.2)}${grin(60, 32.5, 3.4, 3.4, "#fff")}
    </g>`,

  // Swallowtail Butterfly — wings spread: dark-edged forewings with tiger stripes, hind wings drawn out into tails with a blue row and a red eye
  butterfly: (c) => { const D = deepen(c.line, 0.45);
    const w = `<g class="tail-wag">
      ${P("M56 60 C42 60 24 66 18 78 C16 88 22 95 30 96 C30 104 25 108 28 112 C36 113 39 104 40 95 C50 89 57 80 58 68 Z", D, c.line, 2)}
      ${F("M54 63 C44 64 32 68 28 76 C32 84 44 84 56 74 Z", c.body)}
      <circle cx="26" cy="84" r="2.6" fill="${tint(c.body, 0.45)}"/><circle cx="33" cy="89" r="2.6" fill="${tint(c.body, 0.45)}"/><circle cx="43" cy="87" r="3.4" fill="#ff7a4d"/>
      ${P("M57 56 C50 36 32 16 9 15 C7 32 14 54 30 62 C40 66 52 64 57 60 Z", D, c.line, 2)}
      ${F("M54 55 C46 40 34 28 20 24 C20 36 24 50 34 56 C42 60 50 59 54 57 Z", c.body)}
      ${L("M29 30 Q27 41 31 51 M38 36 Q35 46 39 56 M46 44 Q44 51 46 57", D, 3)}
      ${[[13, 23], [14, 33], [17, 43], [23, 52]].map(([x, y]) => O(x, y, 1.9, 2.4, tint(c.body, 0.75))).join("")}</g>`;
    return `${w}${mirror(w)}
    <g class="breathe">${P("M55 50 Q54 78 60 92 Q66 78 65 50 Z", c.shade, D, 2.2)}${L("M56 64 h8 M56.5 72 h7 M57.5 80 h5", D, 1.6)}</g>
    <g class="head-tilt">
      ${both(L("M56 30 Q52 14 43 9", wire(c), 2.4) + `<circle cx="43" cy="9.5" r="2.6" fill="${wire(c)}"/>`)}
      <circle cx="60" cy="42" r="13" fill="${tint(c.body, 0.35)}" stroke="${D}" stroke-width="2.4"/>
      ${look(54.5, 41, 4.4)}${look(65.5, 41, 4.4)}${grin(60, 47.5, 3, 3)}
    </g>`; },

  // Monarch Butterfly — broad rounded wings: coat-coloured panes between black veins, a black border with white dots
  monarchbutterfly: (c) => {
    const dots = [[11, 25], [9.5, 33], [11, 41], [14, 49], [20, 56], [17, 20], [13, 78], [15, 86], [20, 93], [27, 98], [35, 99], [43, 96]];
    const w = `<g class="tail-wag">
      ${P("M57 62 C44 58 20 60 11 74 C8 88 18 102 34 103 C48 102 57 88 59 70 Z", DARK, c.line, 2)}
      ${["M55 65 Q38 60 22 69 Q18 73 19 76 Q38 74 55 67 Z", "M54 69 Q36 76 19 80 Q20 86 24 88 Q42 82 55 71 Z", "M55 73 Q43 84 28 91 Q32 95 37 94 Q50 86 57 75 Z"].map((d) => F(d, c.shade)).join("")}
      ${P("M57 58 C52 36 32 12 14 14 C4 20 6 48 20 60 C32 66 50 65 57 62 Z", DARK, c.line, 2)}
      ${["M54 55 Q46 34 28 22 Q24 21 23 24 Q34 42 54 56 Z", "M20 27 Q16 29 16 34 Q30 48 50 57 Q34 45 20 27 Z", "M15.5 38 Q15 43 18 47 Q32 56 48 59 Q30 51 15.5 38 Z", "M20 51 Q22 56 27 57 Q38 61 52 61 Q34 58 20 51 Z"].map((d) => F(d, c.body)).join("")}
      ${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.7" fill="#fff"/>`).join("")}</g>`;
    return `${w}${mirror(w)}
    <g class="breathe">${P("M54 54 Q53 80 60 98 Q67 80 66 54 Z", DARK, c.line, 2.2)}${[60, 66].map((y) => `<circle cx="57.5" cy="${y}" r="1.3" fill="#fff"/><circle cx="62.5" cy="${y}" r="1.3" fill="#fff"/>`).join("")}</g>
    <g class="head-tilt">
      ${both(L("M56 32 Q53 16 45 10", wire(c), 2.4) + `<circle cx="45" cy="10" r="2.6" fill="${wire(c)}"/>`)}
      <circle cx="60" cy="44" r="13" fill="${tint(c.body, 0.3)}" stroke="${DARK}" stroke-width="2.4"/>
      ${look(54.5, 43, 4.4)}${look(65.5, 43, 4.4)}${blush(50.5, 69.5, 49, 2.2)}${grin(60, 49.5, 3, 3)}
    </g>`; },

  // Luna Moth — sail-like wings with a dark leading edge and moon spots, hind wings trailing into two long ribbons, white furry body, comb antennae
  moth: (c) => { const V = deepen(c.shade, 0.35);
    const spot = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="4.6" ry="4" fill="#fff3c4" stroke="${V}" stroke-width="1.8"/><circle cx="${x}" cy="${y}" r="1.6" fill="${V}"/>`;
    const w = `<g class="tail-wag">
      ${P("M56 58 C40 56 24 60 20 72 C20 82 30 86 32 94 C33 102 24 106 26 112 C38 114 44 104 44 92 C46 84 58 78 59 68 Z", c.body, c.line)}
      ${L("M54 66 Q38 74 36 90", c.shade, 1.8)}${spot(35, 71)}
      ${P("M57 48 C44 30 26 20 8 20 C10 38 18 56 34 62 C44 65 54 62 58 58 Z", c.body, c.line)}
      ${L("M55 45 C43 30 26 21 9 20.5", "#a2436f", 3.6)}${L("M52 52 Q34 46 20 32 M50 57 Q36 56 24 50", c.shade, 1.6)}${spot(33, 42)}</g>`;
    return `${w}${mirror(w)}
    <g class="breathe">${P("M52 48 Q48 72 60 88 Q72 72 68 48 Z", "#fbf8ef", c.line, 2.2)}${L("M53.5 64 q6.5 4 13 0 M55 72 q5 3.5 10 0", c.shade, 1.5)}</g>
    <g class="head-tilt">
      ${both(P("M54 30 C46 28 38 20 38 9 C48 10 56 20 57 29 Z", tint(c.body, 0.5), c.line, 1.8) + L("M55 28 Q47 21 41 13", c.line, 1.4))}
      ${pom(60, 40, 14, "#fbf8ef", c.line, 12, 2.2)}
      ${look(54, 39, 4.8)}${look(66, 39, 4.8)}${blush(50, 70, 45.5, 2.4)}${grin(60, 46, 3, 3)}
    </g>`; },

  // Ant — walking right: big head with elbowed feelers, small thorax carrying all six legs, a bead waist, plump gaster
  ant: (c) => `
    ${tube("M52 66 L38 76 L30 104 L24 105", c.shade, c.line, 3)}${tube("M58 68 L64 84 L60 104 L66 105", c.shade, c.line, 3)}${tube("M66 64 L82 74 L98 102 L104 103", c.shade, c.line, 3)}
    <g class="breathe">
      <g transform="translate(29 50) rotate(14)">${P(egg(21, 17, 17.6), c.body, c.line)}${F("M-14 11 Q0 19 13 10 Q8 17 0 17 Q-8 17 -14 11 Z", c.shade)}${L("M-8 -14.6 Q-13 0 -8 14.6 M2 -16.4 Q-3 0 2 16.4 M10 -13 Q6 0 10 13", c.shade, 2.2)}${O(-5, -10, 9, 2.6, "#fff", 0.35)}</g>
      ${P("M42 60 Q43 50 48 52 Q53 56 51 63 Q46 67 42 60 Z", c.shade, c.line, 2.2)}
      ${P("M49 60 Q52 50 60 51 Q64 46 70 49 Q76 55 72 65 Q66 73 57 70 Q50 68 49 60 Z", c.body, c.line)}${L("M61 52 Q58 60 62 69", c.shade, 2.2)}
    </g>
    ${tube("M54 67 L36 80 L16 106 L10 107", c.body, c.line, 3.8)}${tube("M59 69 L50 86 L48 107 L54 108", c.body, c.line, 3.8)}${tube("M67 67 L78 84 L82 107 L88 108", c.body, c.line, 3.8)}
    <g class="head-tilt">
      ${L("M80 26 L80 11 L93 8 M94 26 L99 13 L111 16", wire(c), 2.8)}
      ${P("M94 57 Q104 57 105 66 Q99 70 94 63 Z M84 58 Q80 66 87 70 Q92 68 91 61 Z", c.shade, c.line, 2)}
      ${P("M65 43 C63 29 75 21 88 22 C103 23 112 33 111 46 C109 57 99 63 88 62 C76 61 67 55 65 43 Z", c.body, c.line, 2.5)}
      ${O(77, 28.6, 7, 2.6, "#fff", 0.3)}${look(81, 42, 6, 0.8)}${look(98, 42, 6, 0.8)}${L("M75 33.6 l7 -2 M104 33.6 l-7 -2", c.line, 2)}${blush(74, 105, 51)}${grin(90, 52, 4.4, 4.6)}
    </g>`,

  // Scarab Beetle — from above: grooved gleaming wing cases, broad shoulder shield, shovel-toothed head, six spiny legs
  beetle: (c) => { const H = tint(c.body, 0.35);
    const spur = (d) => P(d, c.shade, c.line, 2);
    return `
    ${both(tube("M38 46 L22 42 L16 26", c.shade, c.line, 4.4) + spur("M17 34 l-8 -1 l6 -5 Z") + spur("M15 27 l-7 -5 l9 -2 Z") + tube("M30 72 L15 70 L8 80", c.shade, c.line, 4) + tube("M36 92 L22 98 L20 110", c.shade, c.line, 4))}
    <g class="breathe">
      ${P("M29 62 C24 88 40 111 60 111 C80 111 96 88 91 62 Z", c.body, c.line, 2.6)}
      ${both(L("M37 68 Q36 90 49 105 M47 68 Q46 90 55 107", c.shade, 2.2) + F("M33 68 Q32 82 38 92 Q34 82 36 68 Z", H, 0.9))}
      ${L("M60 62 V111", c.line, 2.4)}${P("M52 62 L60 74 L68 62 Z", c.shade, c.line, 2)}
      ${P("M30 63 C24 44 40 34 60 34 C80 34 96 44 90 63 Q60 70 30 63 Z", c.shade, c.line, 2.6)}
      ${F("M36 50 Q42 41 56 39 Q44 45 40 55 Z", H, 0.8)}
    </g>
    <g class="head-tilt">
      ${both(L("M46 28 L36 20", wire(c), 2.6) + P("M36 20 l-6 -6 M36 20 l-8 -1 M36 20 l-2 -8", "none", wire(c), 2.4))}
      ${P("M42 38 C40 28 42 22 45 20 L45 12 L51 16 L55 8 L60 14 L65 8 L69 16 L75 12 L75 20 C78 22 80 28 78 38 Q60 46 42 38 Z", c.body, c.line, 2.4)}
      ${look(52, 29, 5)}${look(68, 29, 5)}${grin(60, 35.5, 3.4, 3.4)}
    </g>`; },

  // Rhino Beetle — side view facing right: a heavy domed tank with a tall forked head horn and a small horn on the shoulder
  rhinobeetle: (c) => `
    ${tube("M34 82 L24 94 L28 107", c.shade, c.line, 4)}${tube("M56 86 L60 98 L56 107", c.shade, c.line, 4)}${tube("M80 82 L94 92 L98 105", c.shade, c.line, 4)}
    <g class="breathe">
      ${P("M12 80 C8 52 30 36 58 40 L62 86 Q34 94 16 88 Q12 86 12 80 Z", c.body, c.line, 2.6)}
      ${L("M14 78 Q36 86 60 80", c.shade, 2.4)}${L("M20 62 Q34 48 56 48", tint(c.body, 0.45), 3.4)}
      ${P("M56 86 C50 66 52 48 58 38 C64 34 68 32 70 24 C76 30 78 36 78 40 C90 46 94 60 88 82 Q72 92 56 86 Z", c.shade, c.line, 2.6)}
      ${L("M62 46 Q59 58 61 72", tint(c.shade, 0.35), 3)}
    </g>
    ${tube("M28 86 L16 98 L22 110", c.body, c.line, 4.6)}${tube("M50 88 L46 100 L40 110", c.body, c.line, 4.6)}${tube("M74 86 L82 98 L80 110", c.body, c.line, 4.6)}
    <g class="head-tilt">
      ${P("M92 58 C106 50 110 36 105 24 C112 22 114 14 111 9 C107 14 103 15 100 14 C97 15 93 12 90 8 C86 14 89 22 97 24 C99 36 94 46 82 52 Z", c.body, c.line, 2.5)}
      ${P("M78 58 C80 50 92 48 100 54 C108 58 112 66 108 74 C104 82 88 84 80 78 C76 72 76 64 78 58 Z", c.body, c.line, 2.5)}
      ${L("M104 80 q5 2 8 6 M98 82 q3 3 4 7", wire(c), 2.4)}
      ${look(90, 64, 5.4, 0.8)}${look(103, 65, 4.8, 0.8)}${grin(98, 73, 3.6, 3.4)}
    </g>`,

  // Stag Beetle — from above: two huge antler jaws with inner teeth, wide square head, smooth wing cases, six legs
  stagbeetle: (c) => {
    const jaw = P("M52 38 C38 32 26 20 32 6.5 C33 13 38 16 45 14 L41 21 C44 26 49 26 54 24 L52 30 L59 36 Z", c.shade, c.line, 2.4);
    return `
    ${both(tube("M38 58 L20 52 L12 40", c.shade, c.line, 4) + tube("M34 76 L16 76 L9 86", c.shade, c.line, 4) + tube("M40 94 L25 100 L23 111", c.shade, c.line, 4))}
    <g class="breathe">
      ${P("M35 68 C31 90 44 112 60 112 C76 112 89 90 85 68 Z", c.body, c.line, 2.6)}
      ${F("M44 101 Q60 112 76 101 Q70 111 60 111 Q50 111 44 101 Z", c.shade)}${L("M60 68 V112", c.line, 2.4)}
      ${F("M40 74 Q39 88 46 98 Q42 86 45 74 Z", "#fff", 0.35)}
      ${P("M34 68 C30 60 34 54 40 54 H80 C86 54 90 60 86 68 Q60 75 34 68 Z", c.shade, c.line, 2.6)}
    </g>
    <g class="head-tilt">
      ${both(jaw + L("M36 44 L25 38 L22 30", wire(c), 2.4))}
      ${P("M36 50 C34 38 44 32 60 32 C76 32 86 38 84 50 C82 58 72 60 60 60 C48 60 38 58 36 50 Z", c.body, c.line, 2.6)}
      ${look(47, 46, 5.4)}${look(73, 46, 5.4)}${blush(53, 67, 52.5, 2.2)}${grin(60, 50, 4, 4)}
    </g>`; },

  // Firefly — flying right with raised wing cases, a shoulder hood over the face, and a softly glowing three-ring lantern at the tail
  firefly: (c) => `
    ${O(28, 80, 22, 21, "#f6ff8a", 0.16)}${O(28, 80, 16, 15, "#f6ff8a", 0.28)}
    ${tube("M56 74 Q58 86 52 94", c.shade, c.line, 3)}${tube("M68 72 Q74 82 72 92", c.shade, c.line, 3)}${tube("M78 68 Q88 74 90 84", c.shade, c.line, 3)}
    <g class="tail-wag">${P("M66 48 C58 28 36 14 22 20 C14 30 36 48 62 58 Z", WING, c.line, 2)}${L("M58 48 Q42 32 28 26", c.line, 1.1, 0.4)}
      ${P("M70 48 C72 28 62 10 48 8 C40 16 46 36 62 54 Z", c.body, c.line, 2.4)}${L("M50 14 Q50 30 62 46", "#ffd9a0", 2.6)}</g>
    <g class="breathe">
      <g transform="translate(48 66) rotate(-26)">${F(egg(32, 24, 15), c.shade)}${F("M-10 -14.2 A32 15 0 0 0 -10 14.2 Q-15 0 -10 -14.2 Z", "#f2ff6b")}
        ${L("M-17 -12 Q-21 0 -17 12 M-24 -9 Q-27 0 -24 9", "#a9c43c", 1.6)}${L("M1 -14 Q-4 0 1 14 M12 -12 Q8 0 12 12", c.line, 1.8)}${L(egg(32, 24, 15), c.line, 2.4)}</g>
    </g>
    ${tube("M62 72 Q66 88 60 100", c.body, c.line, 3.4)}${tube("M72 70 Q80 82 78 96", c.body, c.line, 3.4)}${tube("M48 78 Q48 90 42 100", c.body, c.line, 3.4)}
    <g class="head-tilt">
      ${L("M96 40 Q98 24 106 16 M102 43 Q108 32 112 29", wire(c), 2.6)}
      <circle cx="93" cy="55" r="15" fill="${tint(c.body, 0.3)}" stroke="${c.line}" stroke-width="2.4"/>
      ${P("M64 64 C58 44 74 32 92 36 C100 38 106 43 108 49 C96 44 86 50 80 66 C76 72 68 72 64 64 Z", c.body, c.line, 2.4)}${L("M71 56 Q74 45 86 42", "#ffd9a0", 2.6)}
      ${look(89, 56, 4.8, 0.8)}${look(101, 56, 4.6, 0.8)}${grin(96, 63, 3.2, 3.4)}
    </g>`,

  // Dragonfly — from above: two huge wrap-around eyes, stout thorax, four long veined wings, a slim ringed tail
  dragonfly: (c) => {
    const w = `<g class="tail-wag">${P("M56 54 C42 58 18 68 11 80 C10 88 22 88 34 80 C46 72 54 66 58 60 Z", WING, c.line, 2.2)}${L("M54 58 Q34 68 17 82 M46 64 l-5 10 M36 69 l-6 12", c.line, 1.1, 0.45)}
      ${P("M56 50 C44 38 20 26 9 30 C4 38 16 48 32 52 C44 55 54 55 57 55 Z", WING, c.line, 2.2)}${L("M54 51 Q32 42 14 34 M44 46 l-6 7 M32 41 l-6 8", c.line, 1.1, 0.45)}${P("M12 31 l7 0.5 l-1 4 l-6 -1 Z", c.shade, c.line, 1)}</g>`;
    return `
    ${both(tube("M54 42 Q44 42 40 34", c.shade, c.line, 2.6) + tube("M54 60 Q48 72 41 74", c.shade, c.line, 2.6) + tube("M56 64 Q54 76 48 84", c.shade, c.line, 2.6))}
    ${w}${mirror(w)}
    <g class="breathe">
      ${P("M55 60 C53 72 57 80 56 108 Q60 114 64 108 C63 80 67 72 65 60 Z", c.body, c.line, 2.4)}
      ${[72, 80, 88, 96, 104].map((y) => L(`M57 ${y} h6`, c.line, 2)).join("")}
      ${P("M48 48 Q48 38 60 38 Q72 38 72 48 Q72 64 60 67 Q48 64 48 48 Z", c.shade, c.line, 2.4)}${L("M54 46 Q54 56 58 62 M66 46 Q66 56 62 62", tint(c.body, 0.4), 2.4)}
    </g>
    <g class="head-tilt">
      ${P("M42 28 C40 14 52 8 60 14 C68 8 80 14 78 28 C76 38 68 43 60 43 C52 43 44 38 42 28 Z", c.body, c.line, 2.4)}
      ${look(51, 24, 8.4, 1)}${look(69, 24, 8.4, -1)}${grin(60, 36, 3.4, 3.4)}
    </g>`; },

  // Grasshopper — side view facing right: long upright face, folded wings past the tail, a mighty hind leg with its knee above the back
  grasshopper: (c) => `
    ${tube("M66 80 L72 94 L68 107", c.shade, c.line, 3.4)}${tube("M80 76 L92 88 L96 105", c.shade, c.line, 3.4)}
    ${tube("M22 45 L13 102 L20 104", c.shade, c.line, 3)}${P("M54 84 C42 78 24 62 18 48 C17 40 24 38 28 43 C38 54 54 64 62 74 Z", c.shade, c.line, 2.2)}
    <g class="breathe">
      ${P("M18 86 C34 74 58 56 84 52 L92 74 C78 86 48 92 20 92 Q15 90 18 86 Z", tint(c.body, 0.3), c.line, 2.4)}
      ${L("M36 80 q3 5 2 10 M48 74 q4 7 3 15 M60 69 q5 8 4 16", c.shade, 1.8)}
      ${P("M8 86 C26 64 54 46 82 46 C84 58 74 66 58 70 C40 76 22 84 10 90 Q6 90 8 86 Z", c.body, c.line, 2.4)}${L("M18 81 Q44 60 76 54 M34 76 Q54 65 72 61", c.shade, 1.8)}
      ${P("M70 44 Q86 38 96 44 L92 74 Q82 78 74 72 Q76 58 70 44 Z", c.shade, c.line, 2.4)}
    </g>
    ${tube("M36 38 L29 104 L40 106", c.body, c.line, 3.8)}${L("M31 58 l-5 -2 M29.6 68 l-5 -2 M28.6 78 l-5 -2 M27.6 88 l-5 -2", wire(c), 2)}
    ${P("M62 84 C50 76 36 56 32 38 C32 30 40 30 43 36 C52 50 66 62 72 74 C74 84 68 88 62 84 Z", c.body, c.line, 2.4)}${L("M42 46 l5 -1 M46 54 l6 -2 M52 62 l6 -2 M58 70 l6 -2", c.shade, 2)}
    ${tube("M74 80 L82 94 L78 108", c.body, c.line, 3.6)}${tube("M86 76 L98 90 L92 107", c.body, c.line, 3.6)}
    <g class="head-tilt">
      ${L("M92 30 Q92 16 84 9 M100 30 Q104 18 112 14", wire(c), 2.8)}
      ${P("M82 44 C80 32 90 26 98 28 C109 31 113 42 110 56 C108 68 104 76 97 76 C88 76 84 60 82 44 Z", c.body, c.line, 2.5)}
      ${F("M91 66 Q100 62 108 64 Q105 75 97 75 Q92 73 91 66 Z", tint(c.body, 0.5))}
      ${look(90, 43, 5.6, 0.8)}${look(104, 43, 5.2, 0.8)}${blush(90, 107, 54, 2.4)}${grin(99, 59, 3.8, 4)}
    </g>`,

  // Cricket — facing left, singing: round shiny head, feelers longer than the body, one veined wing raised, two tail spines, a thick hind leg
  cricket: (c) => `
    ${L("M98 74 Q108 68 113 58 M98 80 Q108 80 113 74", wire(c), 2.8)}
    ${tube("M42 84 L36 96 L40 107", c.shade, c.line, 3.4)}${tube("M58 86 L62 98 L58 107", c.shade, c.line, 3.4)}${tube("M80 82 L96 58 L108 100", c.shade, c.line, 3.6)}
    <g class="breathe">
      ${P("M38 58 C52 48 80 52 98 70 Q104 78 98 82 C80 94 54 94 40 86 Z", c.body, c.line, 2.5)}${L("M66 88 q4 -8 1 -16 M78 87 q4 -7 2 -14 M89 84 q3 -5 2 -10", c.shade, 2)}
    </g>
    <g class="tail-wag">${P("M48 60 C54 38 78 24 104 30 C108 46 92 64 62 70 Q50 70 48 60 Z", c.shade, c.line, 2.4)}${L("M56 62 Q74 42 100 34 M66 62 Q80 54 96 46 M70 48 l8 8 M82 40 l7 9", tint(c.body, 0.4), 1.8)}</g>
    <g class="breathe">${P("M36 50 Q50 44 60 54 Q64 72 58 86 Q46 92 36 86 Z", c.shade, c.line, 2.5)}</g>
    ${tube("M46 88 L50 98 L44 108", c.body, c.line, 3.6)}${tube("M36 86 L26 96 L30 108", c.body, c.line, 3.6)}
    ${tube("M90 62 L98 104 L108 107", c.body, c.line, 3.8)}${P("M66 88 C62 80 68 72 78 66 L86 56 C94 54 98 60 95 66 C90 78 80 92 72 92 Q68 92 66 88 Z", c.body, c.line, 2.4)}${L("M80 68 l6 5 M75 74 l7 5", c.shade, 2)}
    <g class="head-tilt">
      ${L("M28 44 C24 22 40 8 62 12 M22 46 C10 34 10 18 22 9", wire(c), 2.6)}
      <circle cx="29" cy="62" r="20" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/>${F("M14 50 Q29 36 44 50 Q29 45 14 50 Z", c.shade)}
      ${look(20, 60, 5.6, -0.8)}${look(35, 60, 5.8, -0.8)}${blush(15, 41, 69)}${grin(27, 70, 4.4, 5)}
    </g>`,

  // Praying Mantis — reared up facing right: heart-shaped head with eyes at its corners, long neck, folded toothed arms, four walking legs
  prayingmantis: (c) => `
    ${tube("M50 80 L62 88 L70 108", c.shade, c.line, 3)}${tube("M42 86 L40 96 L48 108", c.shade, c.line, 3)}
    <g class="breathe">
      ${P("M60 62 C54 58 46 62 38 72 C26 84 12 92 8 104 C10 109 20 109 28 106 C42 102 60 88 66 74 Z", c.body, c.line, 2.4)}
      ${P("M58 62 C44 64 30 80 10 100 C26 98 48 90 62 74 Z", c.shade, c.line, 2.2)}${L("M54 68 Q38 80 22 94", c.body, 1.8)}
      ${P("M54 72 C60 60 68 46 74 34 L84 38 C80 54 74 68 66 78 Q56 80 54 72 Z", c.body, c.line, 2.4)}
    </g>
    ${tube("M56 80 L52 94 L58 109", c.body, c.line, 3.4)}${tube("M46 84 L30 92 L32 109", c.body, c.line, 3.4)}
    ${tube("M76 54 L92 72 L90 52", c.shade, c.line, 4)}
    ${P("M70 52 C76 52 90 64 96 76 C96 82 90 84 86 80 C78 74 70 66 67 60 Z", c.body, c.line, 2.3)}${P("M88 80 C86 70 92 56 100 48 C104 48 104 54 102 58 C100 68 98 76 96 80 Q92 84 88 80 Z", c.body, c.line, 2.3)}
    ${L("M91 68 l-4 -1.5 M94 61 l-4 -2 M84 72 l3 -3.5 M78 66 l3 -3.5", c.line, 1.8)}
    <g class="head-tilt">
      ${L("M76 16 Q72 8 60 8 M86 16 Q92 8 104 9", wire(c), 2.4)}
      ${P("M60 18 C68 12 74 16 81 16 C88 16 95 12 102 18 C104 28 92 42 82 45 C72 42 58 28 60 18 Z", c.body, c.line, 2.4)}
      ${look(68, 23, 6.8, 0.8)}${look(94, 23, 6.8, 0.8)}${blush(74, 89, 32.5, 2)}${grin(81.5, 35, 3, 3)}
    </g>`,

  // Orb-Weaver Spider — garden cross spider on its thread: round abdomen with the pale cross above a small face, eight banded arched legs
  spider: (c) => { const W = "#fdf6e6";
    const leg = (d, b) => tube(d, c.body, c.line, 3.8) + L(b, c.shade, 3.8);
    return `
    ${L("M60 7 V26", "#cfd8e3", 1.6)}
    ${both(leg("M46 76 C32 60 24 44 20 22", "M30 53 l-2 -5 M23 34 l-1 -5") + leg("M44 80 C28 68 12 64 9 82", "M29 70 l-5 -2 M11 73 l-1 4") + leg("M45 86 C30 78 16 86 13 104", "M29 82 l-4 1 M15 95 l-1 4") + leg("M50 90 C40 90 34 98 33 110", "M40 93 l-3 3"))}
    <g class="breathe">
      ${P("M60 22 C80 22 92 36 91 52 C90 68 76 78 60 78 C44 78 30 68 29 52 C28 36 40 22 60 22 Z", c.body, c.line, 2.6)}
      ${F("M34 60 Q46 76 60 76 Q74 76 86 60 Q76 68 60 68 Q44 68 34 60 Z", c.shade)}
      ${O(60, 31, 3, 4.4, W)}${O(60, 44, 3, 5, W)}${O(60, 56, 2.4, 3.6, W)}${O(49, 40, 4.6, 2.6, W)}${O(71, 40, 4.6, 2.6, W)}${O(40, 47, 2, 2, W)}${O(80, 47, 2, 2, W)}
    </g>
    <g class="head-tilt">
      ${P("M42 82 C40 70 50 64 60 64 C70 64 80 70 78 82 C76 94 68 98 60 98 C52 98 44 94 42 82 Z", c.shade, c.line, 2.5)}
      ${both(tube("M52 94 Q50 100 53 104", c.body, c.line, 3))}
      ${look(52, 80, 5.6)}${look(68, 80, 5.6)}${both(`<circle cx="55" cy="70" r="1.7" fill="#fff"/><circle cx="46.5" cy="73" r="1.7" fill="#fff"/>`)}${grin(60, 88, 4, 4, "#fff")}
    </g>`; },

  // Tarantula — a big plush spider from the front: eight thick furry legs with pale knee bands, furry abdomen behind, stubby palps
  tarantula: (c) => { const K = tint(c.body, 0.6);
    const fur = (d) => `<path d="${d}" fill="none" stroke="${c.line}" stroke-width="13" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${c.line}" stroke-width="15.5" stroke-dasharray="1.5 3.5"/><path d="${d}" fill="none" stroke="${c.body}" stroke-width="8.5" stroke-linecap="round"/>`;
    const leg = (d, k) => fur(d) + L(k, K, 8);
    return `
    ${both(leg("M42 62 C32 40 20 34 16 50", "M25 41 l-3 0") + leg("M42 72 C28 56 14 58 14 76", "M23 62 l-3 1") + leg("M42 80 C30 72 18 82 17 99", "M24 80 l-2 2") + leg("M46 88 C38 88 33 96 33 105", "M37 91 l-1.5 2"))}
    <g class="breathe">${pom(60, 42, 28, c.shade, c.line, 20, 2.4)}${pom(60, 38, 17, c.body, "none", 14, 0)}</g>
    <g class="head-tilt">
      ${both(tube("M51 92 Q48 100 51 106", c.body, c.line, 6))}
      ${pom(60, 74, 24, c.body, c.line, 18, 2.5)}
      ${F("M46 60 Q60 50 74 60 Q60 56 46 60 Z", c.shade)}
      ${look(51, 74, 6.4)}${look(69, 74, 6.4)}${both(`<circle cx="55" cy="63" r="2" fill="${INK}"/><circle cx="43" cy="66" r="2" fill="${INK}"/>`)}
      ${blush(44, 76, 83, 3.2)}${grin(60, 83, 4.4, 4.4)}${both(F("M56.2 85 l1.8 4 l1.6 -3.4 Z", "#fff"))}
    </g>`; },

  // Scorpion — head on: two open pincers raised, four legs a side, and a beaded tail arching over the back to a hooked sting
  scorpion: (c) => {
    const claw = tube("M42 80 C28 82 22 72 24 60", c.body, c.line, 5) + P("M24 62 C12 58 8 44 14 30 C17 26 20 29 19 34 C19 40 21 43 24 43 C26 40 26 34 30 30 C35 28 37 34 36 42 C35 54 32 61 24 62 Z", c.body, c.line, 2.4) + L("M17 50 Q19 56 25 57", c.shade, 2);
    const seg = [[66, 64, 9], [74, 54, 8.5], [77, 42, 8], [74, 30, 7.5], [66, 22, 7]];
    return `
    ${both(tube("M42 84 L28 84 L15 92", c.shade, c.line, 3.6) + tube("M42 90 L30 93 L20 103", c.shade, c.line, 3.6) + tube("M46 95 L36 101 L30 110", c.shade, c.line, 3.6) + tube("M50 98 L45 105 L43 111", c.shade, c.line, 3.6))}
    <g class="tail-wag">
      ${P("M62 14 C52 10 42 13 40 23 C39 31 43 38 50 42 C48 35 49 31 54 30 C60 30 66 28 68 24 Z", c.shade, c.line, 2.4)}
      ${seg.slice().reverse().map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>${L(`M${x - r * 0.4} ${y - r * 0.4} q${(r * 0.3).toFixed(1)} -${(r * 0.3).toFixed(1)} ${(r * 0.7).toFixed(1)} -${(r * 0.2).toFixed(1)}`, tint(c.body, 0.5), 1.8)}`).join("").replace(/(\d\.\d)\d+/g, "$1")}
    </g>
    ${both(claw)}
    <g class="breathe">
      ${P("M36 86 C34 68 46 60 60 60 C74 60 86 68 84 86 C82 100 72 105 60 105 C48 105 38 100 36 86 Z", c.body, c.line, 2.6)}
      ${L("M43 70 Q60 62 77 70", c.shade, 2.4)}${L("M48 66 Q60 60 72 66", c.shade, 2)}
    </g>
    <g class="head-tilt">${look(51, 80, 6)}${look(69, 80, 6)}${blush(43.5, 76.5, 89, 3)}${grin(60, 89, 4.6, 4.6)}</g>`; },

  // Garden Snail — gliding right: one soft body from tail tip to lifted head, a big banded spiral shell, eyes on two stalks
  snail: (c) => { const S = tint(c.body, 0.62);
    return `
    <g class="breathe">
      ${P("M8 105 C18 96 30 90 46 88 L74 84 C80 76 80 62 86 54 C92 47 104 48 108 57 C112 68 106 78 102 86 C98 96 94 106 82 107 L14 108 Q7 108 8 105 Z", S, c.line, 2.5)}
      ${F("M14 106 Q50 98 90 96 Q88 105 81 105.5 Z", c.shade, 0.45)}
      <circle cx="48" cy="58" r="37" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/>
      ${F("M14 72 Q24 94 48 94 Q74 92 84 66 Q72 84 48 84 Q26 84 14 72 Z", c.shade)}
      ${L("M78 78 C88 56 74 32 50 32 C30 32 20 48 24 62 C28 76 46 80 56 70 C64 62 60 48 50 48 C42 48 38 56 42 61", c.line, 2.6)}
      ${L("M30 32 Q38 26 48 26 M34 46 Q39 40 47 40", tint(c.body, 0.5), 3)}
    </g>
    <g class="head-tilt">
      ${tube("M92 54 Q92 40 86 30", S, c.line, 3.6)}${tube("M100 54 Q104 42 106 33", S, c.line, 3.6)}
      ${look(86, 26, 6, 0.8)}${look(106, 29, 6, 0.8)}
      ${blush(93, 105, 65, 2.8)}${grin(100, 65, 4, 4.4)}
    </g>`; },

  // Caterpillar — looping along: chubby striped segments, six little true legs behind the head, stubby prolegs under the tail
  caterpillar: (c) => { const A = tint(c.body, 0.55);
    const seg = [[17, 90, 11], [25, 77, 13], [37, 66, 14], [51, 62, 14.5], [64, 67, 14.5], [73, 78, 14]];
    return `
    ${tube("M14 96 v8", c.shade, c.line, 6)}${tube("M25 88 q1 6 2 12", c.shade, c.line, 6)}
    <g class="breathe">
      ${seg.map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${i % 2 ? c.body : A}" stroke="${c.line}" stroke-width="2.4"/>${O(x - 4, y - 5, 3.4, 3.4, i % 2 ? A : c.shade)}${i > 1 && i < 5 ? L(`M${x} ${y - r - 1} v-5`, wire(c), 2) : ""}`).join("").replace(/(\d\.\d)\d+/g, "$1")}
    </g>
    ${[64, 72, 80].map((x) => tube(`M${x} 90 q-1 8 -4 14`, c.shade, c.line, 3.2)).join("")}
    <g class="head-tilt">
      ${L("M80 56 Q76 42 68 38 M98 56 Q102 42 110 40", wire(c), 2.8)}<circle cx="68" cy="38" r="3.4" fill="${c.shade}" stroke="${wire(c)}" stroke-width="1.6"/><circle cx="110" cy="40" r="3.4" fill="${c.shade}" stroke="${wire(c)}" stroke-width="1.6"/>
      <circle cx="90" cy="76" r="22" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/>${O(82, 61, 7, 2.8, "#fff", 0.3)}
      ${look(83, 74, 6)}${look(100, 74, 6)}${blush(75, 106, 84, 3.2)}${grin(91.5, 84, 4.6, 5)}
    </g>`; },

  // Centipede — a flat ribbon in an S: plate after plate, one pair of legs on each, long feelers in front, two trailing legs behind
  centipede: (c) => {
    const pts = [[18, 95], [28, 92], [36, 86], [41, 77], [45, 67], [51, 58], [60, 52], [70, 49]];
    const n1 = (v) => +v.toFixed(1);
    const legs = pts.map(([x, y], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], h = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u = (b[0] - a[0]) / h, v = (b[1] - a[1]) / h, q = i ? 1 : 0;
      return q ? [1, -1].map((s) => tube(`M${x} ${y} L${n1(x - v * s * 13)} ${n1(y + u * s * 13)} L${n1(x - v * s * 19 - u * 5)} ${n1(y + u * s * 19 - v * 5)}`, c.shade, c.line, 2.4)).join("") : ""; }).join("");
    return `
    <g class="tail-wag">${L("M15 93 Q9 89 8 80 M16 98 Q10 100 8 108", wire(c), 3)}</g>${legs}
    <g class="breathe">${pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i ? 9.5 : 7}" fill="${i % 2 ? c.body : tint(c.body, 0.3)}" stroke="${c.line}" stroke-width="2.3"/>${L(`M${x - 3} ${y - 4.5} q3 -2 6 0`, i % 2 ? c.shade : c.body, 2)}`).join("")}</g>
    <g class="head-tilt">
      ${L("M84 28 C80 14 90 8 102 10 M97 32 C104 24 110 26 112 17", wire(c), 2.8)}
      ${P("M76 58 Q76 66 84 67 Q82 62 84 58 Z M100 54 Q101 63 93 66 Q93 61 89 58 Z", c.shade, c.line, 2)}
      <circle cx="87" cy="45" r="18" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/>
      ${look(81, 43, 5.6, 0.6)}${look(95, 43, 5.6, 0.6)}${blush(75, 100, 52)}${grin(88, 52, 4, 4.4)}
    </g>`; },

  // Wasp — sleek hunter hovering: a thread waist, long pointed abdomen with black bands curling under, narrow wings, dangling legs
  wasp: (c) => `
    <g class="tail-wag">${P("M66 46 C56 28 30 10 12 12 C8 20 34 42 62 54 Z", WING, c.line, 2.2)}${P("M70 46 C70 28 58 10 46 8 C40 14 48 34 62 50 Z", WING, c.line, 2.2)}${L("M58 44 Q38 26 20 17 M64 40 Q58 24 50 14", c.line, 1.1, 0.45)}</g>
    ${tube("M64 66 Q56 80 60 98", c.shade, c.line, 2.8)}${tube("M74 66 Q80 80 74 96", c.shade, c.line, 2.8)}${tube("M80 62 Q92 72 90 84", c.shade, c.line, 2.8)}
    <g class="breathe">
      ${tube("M60 58 L50 64", c.shade, c.line, 3)}
      <g transform="translate(40 74) rotate(-52)">${P("M-38 -2.5 L-47 0 L-38 2.5 Z", DARK, c.line, 1.6)}${F(egg(41, 13, 15), c.body)}
        ${band(41, 13, 15, 3, 9, 3, DARK)}${band(41, 13, 15, -11, -5, 5, DARK)}${band(41, 13, 15, -23, -17, 5, DARK)}${band(41, 13, 15, -34, -29, 4, DARK)}
        ${L(egg(41, 13, 15), c.line, 2.4)}</g>
      ${P("M58 58 C58 46 70 42 80 46 C86 52 84 64 76 68 C66 70 58 66 58 58 Z", DARK, c.line, 2.4)}${L("M64 51 Q70 47 77 50", c.body, 3)}
    </g>
    ${tube("M68 67 Q66 84 72 104", c.body, c.line, 3)}${tube("M77 66 Q86 80 82 100", c.body, c.line, 3)}${tube("M61 65 Q56 88 50 104", c.body, c.line, 3)}
    <g class="head-tilt">
      ${L("M90 34 Q92 18 102 12 M98 36 Q106 26 112 26", wire(c), 2.8)}
      ${P("M80 40 C84 32 100 30 107 38 C112 46 108 58 98 66 Q94 69 90 65 C82 58 77 48 80 40 Z", c.body, c.line, 2.4)}${F("M88 36 L94 43 L100 35.5 Q94 33 88 36 Z", DARK)}
      ${look(87, 47, 5.2, 0.8)}${look(102, 47, 5, 0.8)}${grin(95, 57, 3.4, 3.4)}
    </g>`,
};

// pets-art/crustaceans.js — BESPOKE hand-drawn SVG art for the CRUSTACEANS & MOLLUSKS batch of NADO Pets.
// Each entry: slug -> (c) => "<svg inner markup string>" for <svg viewBox="0 0 120 120">.
// Coat: c.body (main fill), c.shade (underside/accent), c.line (outline). ALL aquatic => float:true, so no
// ground shadow (matches sea.js / reef.js). Limbs are rooted INSIDE the body so nothing floats; x,y in [6,114].
// Helpers from ../pets-draw.js. Decapods show their claws and walking legs in the animal's own number.
import { tube, INK, mirror, tint, deepen, belly, lum } from "../pets-draw.js";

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

const PEARL = "#f7f3ea"; // nacre / pearl

export const ART_CRUSTACEANS = {
  // Krill — glassy little swimmer: huge dark eye, a basket of feathery legs, pink supper showing through the shell, glowing spots along the belly
  krill: (c) => { const G = wire(c), T = tint(c.body, 0.35), seg = [[31, 84, -42, 0.68], [39, 74, -38, 0.8], [48, 64, -34, 0.92], [59, 55, -26, 1.04], [71, 49, -16, 1.14]];
    return `
    <g class="tail-wag">${P("M27 86 C16 80 9 84 6 92 C13 93 18 95 24 96 Z M28 92 C20 94 16 101 17 110 C24 107 30 103 33 96 Z", c.shade, G, 2.2)}${P("M29 85 C20 88 13 94 9 102 C18 103 27 100 33 94 Z", c.body, G, 2.2)}</g>
    <g class="tail-wag">${seg.map(([x, y]) => P(`M${x + 5} ${y + 11} q5 6 1 16 q-7 -3 -7 -12 Z`, c.shade, G, 1.9)).join("")}</g>
    ${[74, 80, 86, 92, 98].map((x, i) => L(`M${x} ${66 + i * 0.6} q8 12 0 32 M${x + 3.6} 76 l5 4 M${x + 3.6} 83 l5 4 M${x + 2} 90 l4.6 4`, G, 2)).join("")}
    ${L("M100 36 C106 28 106 18 98 9 M94 34 C96 24 90 14 78 10 M104 58 C112 66 114 78 108 92", G, 2.3)}
    <g class="breathe">
      ${seg.map(([x, y, r, k]) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${k})">${P("M-8 -12 Q2 -17 12 -13 Q16 1 11 14 Q3 19 -5 13 Q-11 1 -8 -12 Z", c.body, G, 2.4)}${L("M-3 -10 Q-6 1 -2 11", T, 2.4)}</g>`).join("")}
      ${P("M66 40 C72 28 90 24 102 32 L114 36 L109 43 C113 56 104 68 90 70 C78 72 68 66 65 58 C63 51 63 46 66 40 Z", c.body, G, 2.5)}
      ${F("M69 50 C71 39 82 36 89 41 C88 53 82 62 74 62 C70 59 68 55 69 50 Z", "#f0708a", 0.8)}${L("M74 46 Q78 43 83 44", "#ffc2cc", 2)}${L("M74 33 Q84 27 95 31", "#fff", 2.6, 0.6)}
      ${[[38, 93], [46, 84], [55, 75], [66, 69], [78, 71]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#ffd76a" stroke="${G}" stroke-width="1"/>`).join("")}
    </g>
    <g class="head-tilt">${look(98, 47, 10, 1)}${blush(86, 86, 60, 2.8)}${grin(96, 61.6, 3.8, 3.8, lum(c.body) < 0.45 ? "#fff" : INK)}</g>`; },

  // Barnacle — a little volcano of overlapping plates cemented to a rock, two lids parted at the top, feathery curled legs combing the water
  barnacle: (c) => { const f = (d, t) => L(d, wire(c), 2.8) + L(t, wire(c), 1.7);
    return `
    <g class="tail-wag">
      ${both(f("M58 40 C56 28 50 16 38 12 C32 11 29 15 32 18", "M57 32 l-7 2 M54 25 l-7 2 M49 19 l-7 3 M56 27 l3 -5 M51 20 l2 -6") + f("M54 42 C48 32 38 26 26 28 C21 29 20 34 24 35", "M48 34 l-5 5 M42 30 l-5 5 M35 28 l-4 5 M45 31 l1 -6"))}
      ${f("M60 40 V14 C60 8 66 7 68 11", "M60 32 l-5 -4 M60 32 l5 -4 M60 25 l-5 -4 M60 25 l5 -4 M60 18 l-4 -4")}
    </g>
    ${P("M8 104 C10 97 18 98 22 97 L98 97 C103 98 111 97 112 105 Q110 112 100 112 H20 Q9 112 8 104 Z", "#6d7683", "#3d4551", 2.4)}
    <g class="breathe">
      ${P("M38 42 Q60 32 82 42 Q80 52 60 52 Q40 52 38 42 Z", deepen(c.shade, 0.5), c.line, 2.2)}
      ${P("M42 46 L49 39 L60 47 L71 39 L78 46 Q70 56 60 56 Q50 56 42 46 Z", c.shade, c.line, 2)}
      ${P("M38 42 C30 60 20 82 15 102 Q24 106 34 105 L46 49 Z", c.shade, c.line, 2.5)}${P("M82 42 C90 60 100 82 105 102 Q96 106 86 105 L74 49 Z", c.shade, c.line, 2.5)}
      ${P("M43 45 Q60 58 77 45 C84 64 90 86 92 105 Q60 112 28 105 C30 86 36 64 43 45 Z", c.body, c.line, 2.6)}
      ${L("M50 54 Q42 78 40 102 M70 54 Q78 78 80 102 M29 72 Q24 86 21 98 M91 72 Q96 86 99 98", c.shade, 2)}${L("M43 56 Q37 72 35 86", tint(c.body, 0.5), 3)}
      ${look(49, 78, 6.6)}${look(71, 78, 6.6)}${blush(42, 78, 88, 3.2)}${grin(60, 88, 4.6, 4.8)}
    </g>`; },

  // Crayfish — from above, like a small stream lobster: two big knobbed claws, long feelers, four pairs of walking legs, ringed tail and fan
  crayfish: (c) => {
    const claw = tube("M46 50 C36 52 28 48 25 38", c.shade, c.line, 5) + P("M24 42 C12 38 7 26 12 10 C15 7 18 9 18 13 C18 20 20 25 23 26 C25 20 26 14 30 10 C34 9 36 13 35 19 C35 32 32 41 24 42 Z", c.body, c.line, 2.4) + `<circle cx="19" cy="32" r="1.5" fill="${c.shade}"/><circle cx="25" cy="34" r="1.5" fill="${c.shade}"/>`;
    return `
    ${both(L("M54 34 C50 20 46 12 40 7", wire(c), 2) + tube("M46 58 L30 58 L20 66", c.shade, c.line, 2.8) + tube("M45 63 L29 67 L20 77", c.shade, c.line, 2.8) + tube("M46 68 L32 76 L25 87", c.shade, c.line, 2.8) + tube("M48 72 L38 84 L33 95", c.shade, c.line, 2.8) + claw)}
    <g class="tail-wag">
      ${both(P("M56 97 C46 94 38 98 37 105 C42 112 52 111 58 104 Z", c.shade, c.line, 2.2))}${P("M54 96 H66 L69 110 Q60 115 51 110 Z", c.body, c.line, 2.2)}
      ${[[92, 9], [86, 10.5], [79.5, 12], [73, 13]].map(([y, w]) => P(`M${60 - w} ${y - 5} H${60 + w} Q${62 + w} ${y + 1} ${59 + w} ${y + 5} Q60 ${y + 8} ${61 - w} ${y + 5} Q${58 - w} ${y + 1} ${60 - w} ${y - 5} Z`, y === 86 || y === 73 ? c.body : tint(c.body, 0.25), c.line, 2)).join("")}
    </g>
    <g class="breathe">
      ${P("M60 22 L65 32 C75 36 79 48 77 62 Q75 72 60 73 Q45 72 43 62 C41 48 45 36 55 32 Z", c.body, c.line, 2.6)}
      ${L("M46 58 Q60 66 74 58", c.shade, 2.4)}${L("M60 62 V71", c.shade, 2)}
    </g>
    <g class="head-tilt">${look(51, 42, 5.8)}${look(69, 42, 5.8)}${blush(48, 72, 51, 2.4)}${grin(60, 49, 3.8, 4)}</g>`; },

  // Prawn — side view facing right: humped see-through body with stripes, toothed beak over the eye, tail curled under, feelers sweeping right back
  prawn: (c) => `
    ${L("M98 50 C100 26 70 8 14 16 M100 54 C112 40 100 14 60 8", wire(c), 2)}
    <g class="tail-wag">${P("M34 92 C22 90 12 94 8 103 C14 107 20 107 24 105 C24 109 30 112 36 111 C42 106 44 98 42 92 Z", c.shade, c.line, 2.3)}${L("M34 96 L18 102 M37 98 L32 107", c.line, 1.3, 0.6)}</g>
    ${[46, 54, 62].map((x, i) => tube(`M${x} ${84 - i * 2} q4 8 -2 13`, c.shade, c.line, 3)).join("")}
    ${tube("M68 76 L70 90 L64 102", c.body, c.line, 2.6)}${tube("M74 76 L78 92 L73 106", c.body, c.line, 2.6)}${tube("M80 75 L87 91 L83 107", c.body, c.line, 2.6)}${tube("M86 73 L96 87 L94 103", c.body, c.line, 2.6)}${tube("M91 70 L104 80 L106 95", c.body, c.line, 2.6)}
    <g class="breathe">
      ${P("M32 96 C22 86 18 66 26 50 C34 34 54 28 74 34 L112 34 C108 42 106 44 104 48 C108 62 98 76 80 78 C66 80 56 78 48 78 C42 82 44 90 42 96 Q37 100 32 96 Z", c.body, c.line, 2.6)}
      ${L("M84 34 l3 -5 l4 5 l4 -4 l3 4 l4 -4 l3 4", c.line, 2)}
      ${F("M46 76 Q66 80 90 72 Q86 77 78 77 Q62 79 48 77 Z", tint(c.body, 0.5))}
      ${L("M24 62 Q34 64 44 78 M30 44 Q42 54 50 77 M44 34 Q54 50 58 77 M58 31 Q68 50 66 78", c.shade, 3)}${L("M22 80 Q32 78 43 86", c.shade, 3)}${L("M36 42 Q46 34 58 34", tint(c.body, 0.6), 2.8)}
    </g>
    <g class="head-tilt">${look(92, 51, 7, 0.8)}${blush(80, 80, 60, 3)}${grin(93, 64, 4, 4)}</g>`,

  // Mantis Shrimp — a reef boxer facing right: eyes on tall stalks with a dark band, folded orange clubs, banded armour, spotted paddle tail
  mantisshrimp: (c) => { const A = "#ff8a3c", T = "#35c9b5";
    const swivel = (x, y, s) => `${tube(`M${x + s} 46 L${x} ${y + 4}`, T, c.line, 4)}${look(x, y, 7.4, 0.6)}`;
    return `
    <g class="tail-wag">${P("M28 74 C16 66 8 72 7 84 C8 96 14 104 24 104 C32 100 36 90 36 82 Z", T, c.line, 2.4)}${L("M26 82 L13 82 M27 88 L17 96", c.line, 1.6)}<circle cx="16" cy="77" r="2.6" fill="${INK}"/><circle cx="15" cy="89" r="2.6" fill="${INK}"/><circle cx="25" cy="97" r="2.6" fill="${INK}"/></g>
    ${[34, 42, 50, 58].map((x) => tube(`M${x} 88 q2 7 -3 12`, A, c.line, 3)).join("")}${[67, 74, 81].map((x) => tube(`M${x} 82 L${x + 3} 96 L${x - 1} 108`, c.shade, c.line, 2.8)).join("")}
    <g class="breathe">
      ${P("M24 78 C28 60 44 50 62 48 C76 46 90 46 100 52 C108 60 106 72 96 78 C80 88 58 94 36 92 Q22 90 24 78 Z", c.body, c.line, 2.6)}
      ${["M31 65 Q37 78 34 91", "M40 57 Q48 74 45 92", "M50 52 Q59 72 57 91", "M60 49 Q70 68 69 88"].map((d) => L(d, c.line, 2.2) + `<g>${L(d.replace(/^M(\d+)/, (_, x) => `M${+x + 4}`).replace(/Q(\d+)/, (_, x) => `Q${+x + 4}`).replace(/ (\d+) (\d+)$/, (_, x, y) => ` ${+x + 4} ${y - 1}`), T, 2.4)}</g>`).join("")}
      ${P("M70 48 C82 44 98 46 104 54 C106 66 98 76 84 80 Q76 72 76 62 Q74 54 70 48 Z", c.shade, c.line, 2.4)}
    </g>
    <g class="head-tilt">
      ${L("M104 54 C108 44 112 40 113 30", wire(c), 2.2)}${P("M102 56 C108 50 113 53 113 61 C110 66 105 64 102 56 Z", T, c.line, 2)}
      ${swivel(84, 30, 4)}${swivel(102, 30, -4)}
      ${blush(80, 80, 62, 3)}${grin(91, 60, 4.4, 5)}
    </g>
    ${tube("M84 78 L98 86", c.shade, c.line, 5)}${P("M96 90 C88 84 90 76 98 77 C106 78 113 86 113 95 C112 102 104 104 101 98 Z", A, c.line, 2.4)}${tube("M78 80 L88 92", c.body, c.line, 5)}${P("M84 98 C76 90 80 83 87 85 C96 87 103 96 102 104 C100 111 92 110 90 104 Z", A, c.line, 2.4)}`; },

  // Horseshoe Crab — from above: a great horseshoe shield with eyes set wide, spined middle plate, long stiff tail spike
  horseshoecrab: (c) => `
    <g class="tail-wag">${P("M55 84 L60 113 L65 84 Z", c.shade, c.line, 2.3)}</g>
    <g class="breathe">
      ${both(L("M37 74 L27 80 M40 81 L31 88 M44 87 L37 95 M49 92 L44 100", c.line, 3.6) + L("M37 74 L28 79.5 M40 81 L32 87 M44 87 L38 94 M49 92 L45 98.5", tint(c.body, 0.4), 1.4))}
      ${P("M34 62 L38 78 L46 90 L56 96 Q60 90 64 96 L74 90 L82 78 L86 62 Z", c.shade, c.line, 2.5)}${L("M60 66 V88 M49 68 Q50 78 54 86 M71 68 Q70 78 66 86", c.line, 2, 0.7)}
      ${P("M60 9 C92 9 111 32 110 62 C109 74 104 82 98 87 C96 76 90 69 80 68 Q60 63 40 68 C30 69 24 76 22 87 C16 82 11 74 10 62 C9 32 28 9 60 9 Z", c.body, c.line, 2.6)}
      ${F("M18 62 C17 38 34 18 60 17 C86 18 103 38 102 62 Q102 69 99 74 C96 66 90 62 81 61 Q60 57 39 61 C30 62 24 66 21 74 Q18 69 18 62 Z", tint(c.body, 0.16))}
      ${L("M60 17 V30 M38 58 Q30 44 40 28 M82 58 Q90 44 80 28", c.shade, 2.4)}${L("M26 40 Q34 26 48 21", "#fff", 3, 0.45)}
    </g>
    <g class="head-tilt">${look(46, 42, 6.8)}${look(74, 42, 6.8)}${blush(39, 81, 51, 3)}${grin(60, 50, 4.6, 4.8)}</g>`,

  // Spider Crab — a small knobbly pear of a body up on eight immensely long jointed legs, two slim claws held in front
  spidercrab: (c) => { const leg = (d) => tube(d, c.body, c.line, 3.2);
    const claw = tube("M48 74 L36 84 L44 94", c.shade, c.line, 3.4) + P("M42 90 C48 89 52 94 54 103 L50 100 L48 107 C42 103 39 96 42 90 Z", c.body, c.line, 2);
    return `
    ${both(leg("M46 58 L28 28 L30 8") + leg("M44 63 L20 40 L10 20") + leg("M44 68 L18 62 L9 86") + leg("M46 73 L24 80 L18 109"))}
    ${both(claw)}
    <g class="breathe">
      ${P("M52 32 L50 24 L56 29 L60 25 L64 29 L70 24 L68 32 C76 38 82 50 82 62 C82 76 72 84 60 84 C48 84 38 76 38 62 C38 50 44 38 52 32 Z", c.body, c.line, 2.6)}
      ${[[49, 42], [60, 38], [71, 42], [55, 47], [65, 47]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="${tint(c.body, 0.5)}" stroke="${c.line}" stroke-width="1.2"/>`).join("")}
      ${F("M41 70 Q60 86 79 70 Q74 82 60 82 Q46 82 41 70 Z", c.shade)}
    </g>
    <g class="head-tilt">${look(51, 60, 6.6)}${look(69, 60, 6.6)}${blush(45, 75, 69, 2.8)}${grin(60, 69, 4.4, 4.6)}</g>`; },

  // King Crab — a spiked fortress: wide thorny shell, three pairs of long thorny legs and two claws, the right one much bigger
  kingcrab: (c) => { const S = tint(c.body, 0.55);
    const thorn = (d) => P(d, S, c.line, 1.4);
    const leg = (d, t) => tube(d, c.body, c.line, 6) + thorn(t);
    const legs = leg("M38 60 L17 40 L10 58", "M27 45 l-1 -7 l-4 4 Z M18 37 l-4 -5 l-1 6 Z M11 46 l-5 -1 l3 5 Z") + leg("M36 70 L16 66 L9 86", "M27 65 l-1 -6 l-4 5 Z M12 73 l-5 -1 l3 6 Z") + leg("M40 80 L24 88 L22 108", "M31 82 l-5 -4 l-1 6 Z M21 94 l-5 0 l4 5 Z");
    return `
    ${both(legs)}
    ${tube("M44 82 L38 96", c.shade, c.line, 6)}${P("M36 90 C44 90 50 96 50 104 L45 101 L42 109 C34 108 30 100 32 94 Q33 90 36 90 Z", c.shade, c.line, 2.2)}
    ${tube("M78 80 L84 90", c.shade, c.line, 7)}${P("M86 84 C96 86 100 96 95 106 C90 113 80 112 74 105 L82 102 L72 97 C70 89 78 83 86 84 Z", c.shade, c.line, 2.4)}${L("M89 90 Q93 96 90 102", S, 2)}
    <g class="breathe">
      ${thorn("M32 62 L23 60 L33 54 Z M35 48 L27 42 L39 42 Z M44 37 L40 26 L51 32 Z M55 31 L60 18 L65 31 Z M69 32 L80 26 L76 37 Z M81 42 L93 42 L85 48 Z M87 54 L97 60 L88 62 Z")}
      ${P("M60 29 C78 29 91 44 91 62 C91 78 78 87 60 87 C42 87 29 78 29 62 C29 44 42 29 60 29 Z", c.body, c.line, 2.6)}
      ${F("M33 72 Q60 90 87 72 Q80 85 60 85 Q40 85 33 72 Z", c.shade)}
      ${thorn("M46 46 l3 -7 l4 6 Z M57 42 l3 -7 l4 7 Z M67 45 l4 -6 l3 7 Z")}
    </g>
    <g class="head-tilt">${look(49, 60, 6.8)}${look(71, 60, 6.8)}${blush(41, 79, 69, 3)}${grin(60, 69, 4.6, 5)}</g>`; },

  // Coconut Crab — the giant land crab with its supper: ribbed round rear up behind, one crushing claw bigger than the other, a cracked coconut, thick pointed legs
  coconutcrab: (c) => { const T = tint(c.body, 0.45);
    const legs = [[34, 50, 18, 30, 6, 72, 5.6], [33, 60, 17, 54, 11, 95, 5.6], [36, 70, 23, 74, 21, 109, 5.2]].map(([x, y, kx, ky, tx, ty, w]) =>
      P(`M${kx - w} ${ky - 1} L${tx} ${ty} L${tx + 2} ${ty} L${kx + w} ${ky + 4} Z`, c.shade, c.line, 2.3) + tube(`M${x} ${y} L${kx} ${ky}`, c.body, c.line, 8) + L(`M${x - 3} ${y - 3} L${kx + 1} ${ky - 2}`, T, 1.8)).join("");
    const claw = tube("M38 72 L29 80 L35 88", c.body, c.line, 9) + P("M24 82 C34 76 46 82 49 92 L41 93 L48 100 C44 110 32 113 24 107 C16 100 16 88 24 82 Z", c.body, c.line, 2.5) + L("M23 91 Q22 99 28 104", T, 2.6) + L("M34 85 l1 3 M40 88 l0 3", c.line, 1.6);
    return `
    ${both(legs)}${L("M50 34 C44 20 32 14 20 17 M70 34 C76 20 88 14 100 17", wire(c), 2.3)}
    <g class="breathe">
      ${P("M37 34 C36 16 46 7 60 7 C74 7 84 16 83 34 Z", c.shade, c.line, 2.5)}${L("M44 15 Q60 9 76 15 M39 24 Q60 15 81 24", c.line, 2.1)}
      ${P("M60 25 L66 30 C82 28 93 40 92 56 C90 73 77 82 60 82 C43 82 30 73 28 56 C27 40 38 28 54 30 Z", c.body, c.line, 2.6)}
      ${F("M31 62 Q60 82 89 62 Q84 80 60 80 Q36 80 31 62 Z", c.shade, 0.7)}${L("M33 47 Q42 36 51 42 Q60 48 69 42 Q78 36 87 47", c.shade, 2.6)}${L("M38 39 Q43 33 50 33", T, 3)}
    </g>
    <g><circle cx="61" cy="95" r="16" fill="#7a4d29" stroke="#3f2612" stroke-width="2.5"/>${P("M49 87 L55 90 L59 85 L64 90 L70 86 L74 89 C71 82 66 79.6 61 79.6 C55 79.6 51 82 49 87 Z", "#fff6e3", "#3f2612", 1.8)}${L("M52 98 l3 5 M62 97 l-2 7 M70 95 l-1 6", "#b07f50", 2)}</g>
    ${claw}<g transform="translate(120 0) scale(-1 1)"><g transform="translate(7 23) scale(0.8)">${claw}</g></g>
    <g class="head-tilt">${look(48, 55, 7.6)}${look(72, 55, 7.6)}${blush(39, 81, 65, 3.2)}${grin(60, 64, 4.8, 5)}</g>`; },

  // Clam — two ribbed valves parted like a smile, soft frilly mantle in the gap, eyes peeping out and a pale foot below
  clam: (c) => { const M = "#f3a9b4";
    return `
    ${P("M50 88 C48 100 50 112 60 112 C70 112 72 100 70 88 Z", "#fbe3d6", c.line, 2.3)}
    <g class="tail-wag">
      ${P("M12 64 C10 34 32 12 60 11 C88 12 110 34 108 64 Q84 54 60 54 Q36 54 12 64 Z", c.body, c.line, 2.6)}
      ${L("M21 51 C26 32 42 21 60 21 C78 21 94 32 99 51 M31 49 C36 38 48 31 60 31 C72 31 84 38 89 49 M42 47 C46 42 53 40 60 40 C67 40 74 42 78 47", c.shade, 2.4)}${L("M24 36 Q32 23 45 18", "#fff", 3, 0.5)}
    </g>
    <g class="breathe">
      ${P("M12 64 Q36 52 60 52 Q84 52 108 64 Q104 82 84 82 H36 Q16 82 12 64 Z", deepen(c.shade, 0.45), c.line, 2.4)}
      ${P("M16 74 Q14 66 22 66 Q28 60 35 64 Q42 58 49 62 Q55 57 60 61 Q65 57 71 62 Q78 58 85 64 Q92 60 98 66 Q106 66 104 74 Q82 90 60 90 Q38 90 16 74 Z", M, "#b8606f", 2)}
      ${look(46, 72, 7)}${look(74, 72, 7)}
      ${P("M12 72 Q34 84 60 84 Q86 84 108 72 C106 92 86 104 60 104 C34 104 14 92 12 72 Z", c.body, c.line, 2.6)}
      ${L("M22 86 Q40 94 60 94 Q80 94 98 86", c.shade, 2.4)}${blush(36, 84, 88, 3)}${grin(60, 88.5, 4.6, 4.4)}
    </g>`; },

  // Oyster — a craggy, layered shell propped open: rough frilled lid, smooth gleaming nacre and a big pearl on the soft bed
  oyster: (c) => `
    <g class="tail-wag">
      ${P("M14 62 C8 50 12 38 20 36 C20 24 32 20 38 22 C44 10 60 8 66 14 C76 8 90 14 92 24 C102 26 110 38 108 48 C112 54 110 60 106 64 Z", c.body, c.line, 2.6)}
      ${L("M22 50 C28 34 42 28 56 30 C66 22 82 28 86 36 C94 38 100 44 100 52 M32 52 C38 44 48 40 58 42 C68 36 80 42 88 52", c.shade, 2.6)}
      ${F("M20 63 C26 56 42 52 60 52 C78 52 94 56 100 63 Z", PEARL)}${F("M30 62 Q60 50 90 62 Z", "#cfe3f2", 0.8)}
    </g>
    <g class="breathe">
      ${P("M8 74 C8 62 24 58 34 60 C48 56 70 56 86 60 C100 58 112 64 112 76 C112 86 104 88 102 94 C94 104 82 102 76 107 C64 112 52 108 44 107 C34 108 24 104 20 96 C10 92 8 84 8 74 Z", c.body, c.line, 2.6)}
      ${P("M16 72 C22 64 40 62 60 62 C80 62 98 64 104 72 C98 82 80 86 60 86 C40 86 22 82 16 72 Z", PEARL, c.line, 2)}
      ${F("M28 74 Q44 66 60 72 Q76 66 92 74 Q80 83 60 83 Q40 83 28 74 Z", "#eccfd6")}
      ${L("M16 88 Q26 96 38 96 M82 98 Q96 96 104 86", c.shade, 2.6)}
      <circle cx="60" cy="68" r="11.5" fill="#fffdf8" stroke="#b9b3a6" stroke-width="2"/><circle cx="56" cy="64" r="3.4" fill="#fff"/>${L("M66 74 Q69 70 68 65", "#e3b9d2", 2.2)}
      ${look(40, 91, 6.4)}${look(80, 91, 6.4)}${blush(50, 70, 97, 2.8)}${grin(60, 96, 4.6, 4.6)}
    </g>`,

  // Scallop — the classic fan: eared hinge below, deep ribs, wavy rim fringed with a mantle of tiny blue eyes
  scallop: (c) => { const T = tint(c.body, 0.35), rim = [[12, 58], [17, 38], [30, 23], [49, 14], [71, 14], [90, 23], [103, 38], [108, 58]];
    const eyesAt = [[8.5, 48], [21, 28.5], [38, 16], [60, 10.5], [82, 16], [99, 28.5], [111.5, 48]];
    return `
    <g class="tail-wag">
      ${P("M42 108 L36 92 L84 92 L78 108 Q60 112 42 108 Z", c.shade, c.line, 2.5)}${L("M47 98 L49 106 M73 98 L71 106", c.line, 1.6)}
      ${P(`M60 104 C34 100 14 80 12 58${rim.slice(1).map(([x, y], i) => ` Q${[4, 15, 34, 60, 86, 105, 116][i]} ${[45, 21, 9, 5, 9, 21, 45][i]} ${x} ${y}`).join("")} C106 80 86 100 60 104 Z`, "#f6b7a8", c.line, 2.4)}
    </g>
    <g class="breathe">
      ${P(`M60 106 C36 100 18 82 16 62 Q10 48 21 43 Q21 28 34 29 Q40 17 51 22 Q60 13 69 22 Q80 17 86 29 Q99 28 99 43 Q110 48 104 62 C102 82 84 100 60 106 Z`, c.body, c.line, 2.6)}
      ${L("M56 98 Q32 74 21 45 M57 96 Q42 62 35 31 M59 94 Q53 60 51.5 24 M64 98 Q88 74 99 45 M63 96 Q78 62 85 31 M61 94 Q67 60 68.5 24", c.shade, 2.6)}
      ${L("M28 44 Q32 34 40 30", T, 3)}${F("M22 74 Q40 98 60 104 Q80 98 98 74 Q88 96 60 104.5 Q32 96 22 74 Z", c.shade)}
      ${eyesAt.map(([x, y]) => `<circle cx="${(60 + (x - 60) * 0.95).toFixed(1)}" cy="${y + 1.5}" r="2" fill="#2f7fe0" stroke="#fff" stroke-width=".8"/>`).join("")}
      ${look(46, 62, 7.4)}${look(74, 62, 7.4)}${blush(37, 83, 73, 3.4)}${grin(60, 73, 5, 5.4)}
    </g>`; },

  // Conch — queen conch standing on its canal: knobbed spire up top, a broad flared rosy lip, the snail looking out of the opening on eye stalks
  conch: (c) => { const R = "#f7a8a0", N = "#6e4a2a", S = tint("#c99a66", 0.35);
    return `
    <g class="breathe">
      ${P("M46 7 L54 17 L64 16 L63 25 L77 25 L76 34 L88 36 C104 38 113 50 112 66 C111 88 92 102 70 107 L58 113 L48 109 C32 98 20 82 17 64 L7 55 L20 47 L17 36 L30 34 L30 24 L39 21 Z", c.body, c.line, 2.6)}
      ${F("M18 62 C22 82 34 98 49 107 L58 111 L61 104 C44 94 32 78 30 58 Z", c.shade, 0.75)}
      ${L("M39 22 Q48 28 62 25 M30 35 Q46 44 75 34 M20 48 Q36 58 62 48", c.line, 2.3)}${L("M45 13 Q48 17 53 17 M36 29 Q46 34 60 30 M27 41 Q42 49 60 43", c.shade, 2.2)}
      ${L("M28 64 Q34 84 48 98 M38 62 Q42 78 52 90", tint(c.body, 0.45), 2.6)}
      ${P("M86 40 C102 42 109 53 108 66 C107 84 88 98 66 103 L57 107 C48 96 50 78 58 64 C64 52 74 42 86 40 Z", R, c.line, 2.4)}
      ${F("M84 48 C97 48 102 57 101 66 C99 80 84 92 66 97 C56 90 56 78 63 67 C68 56 75 49 84 48 Z", "#d9635f")}${L("M92 45 Q103 50 104 62", "#fff", 2.6, 0.7)}
    </g>
    <g class="head-tilt">
      ${P("M62 90 C60 76 66 66 78 66 C90 66 97 74 95 86 C93 96 86 103 78 103 C69 103 63 98 62 90 Z", S, N, 2.4)}
      ${tube("M70 72 Q68 62 64 55", S, N, 4)}${tube("M86 72 Q90 62 94 56", S, N, 4)}
      ${look(63, 51, 7.6)}${look(95, 52, 7.6)}${blush(69, 88, 88, 3)}${grin(78.5, 88, 5, 5.4)}
    </g>`; },

  // Cone Snail — crawling right under a smooth cone shell covered in pale tents, flat stepped spire behind, siphon raised over the face
  conesnail: (c) => { const T = tint(c.body, 0.72), S = "#f4d6bd";
    const tent = (x, y, s) => `M${x} ${y} l${s} ${(-s * 1.2).toFixed(1)} l${s} ${(s * 1.2).toFixed(1)} Z`;
    return `
    ${P("M10 104 C22 94 44 90 66 90 L96 88 C108 88 113 96 111 102 Q108 109 98 109 H18 Q7 110 10 104 Z", S, "#8a5a3c", 2.4)}
    ${tube("M100 74 C108 66 108 54 102 46", S, "#8a5a3c", 6)}${L("M102.5 57 h5 M102 64 h5", "#c9825a", 2)}
    <g class="breathe">
      ${P("M8 66 L14 54 L18 44 L26 34 C30 28 36 26 42 28 C68 36 92 56 102 78 Q104 86 96 88 C70 96 42 94 26 90 C16 86 12 76 8 66 Z", c.body, c.line, 2.6)}
      ${F([tent(36, 48, 7), tent(50, 52, 6.5), tent(33, 64, 7), tent(48, 68, 7), tent(63, 63, 6.5), tent(37, 82, 7), tent(53, 84, 6.5), tent(66, 78, 6.5), tent(79, 76, 5.5), tent(81, 87, 4.5)].join(" "), T)}
      ${L([tent(36, 48, 7), tent(50, 52, 6.5), tent(33, 64, 7), tent(48, 68, 7), tent(63, 63, 6.5), tent(37, 82, 7), tent(53, 84, 6.5), tent(66, 78, 6.5), tent(79, 76, 5.5), tent(81, 87, 4.5)].join(" "), c.line, 1.5)}
      ${P("M8 66 L14 54 L18 44 L26 34 C30 28 36 26 42 28 C30 40 24 66 30 91 C18 88 12 76 8 66 Z", c.shade, c.line, 2.3)}${L("M15 54 Q18 68 22 84 M20 44 Q20 60 25 86", c.line, 1.8)}${L("M46 34 Q64 41 78 53", "#fff", 2.8, 0.5)}
    </g>
    <g class="head-tilt">
      ${P("M80 98 C78 86 86 78 96 78 C107 78 113 86 112 95 C111 105 104 109 96 109 C87 109 81 105 80 98 Z", S, "#8a5a3c", 2.4)}
      ${look(89, 91, 5.4, 0.8)}${look(103, 91, 5.4, 0.8)}${blush(85, 107, 99, 2.2)}${grin(96, 98.5, 3.8, 4)}
    </g>`; },

  // Sea Slug — a plump dorid with a wavy skirt, rhinophores like two bunny ears, pale freckles and a flower of gills on its back
  seaslug: (c) => { const G = wire(c), T = tint(c.body, 0.62), A = "#ffb14d";
    return `
    <g class="tail-wag">${[[22, 40, -40], [30, 32, -15], [39, 32, 15], [47, 40, 40]].map(([x, y]) => P(`M35 60 Q${x - 6} ${y + 8} ${x} ${y - 8} Q${x + 8} ${y + 6} 35 60 Z`, A, "#a35a12", 1.8)).join("")}</g>
    <g class="breathe">
      ${P("M8 92 C10 84 14 84 16 80 C20 62 40 52 62 52 C74 46 98 46 107 62 C112 74 110 84 112 94 Q110 104 103 100 Q98 109 90 102 Q83 111 75 103 Q67 111 59 103 Q51 111 43 103 Q35 110 28 102 Q20 108 15 100 Q7 100 8 92 Z", c.body, G, 2.6)}
      ${L("M15 92 Q22 96 28 91 Q36 97 43 92 Q51 98 59 92 Q67 98 75 92", A, 2.6)}
      ${[[28, 74, 3], [40, 66, 3.6], [38, 82, 2.6], [52, 75, 3.6], [60, 62, 3], [63, 84, 2.8], [22, 84, 2.2]].map(([x, y, r]) => O(x, y, r, r, T)).join("")}
    </g>
    <g class="head-tilt">
      ${P("M76 58 C68 44 68 26 76 14 C84 24 88 42 86 56 Z", c.body, G, 2.4)}${P("M94 56 C92 42 98 26 108 20 C113 32 110 48 102 58 Z", c.body, G, 2.4)}
      ${F("M74 30 C74 24 75 19 76.5 16 C80 21 82 26 83 32 Z M99.5 34 C101 28 104 24 107.5 22 C109.5 27 109.5 32 108.8 37 Z", A)}
      ${look(82, 74, 7, 0.8)}${look(101, 74, 6.6, 0.8)}${blush(74, 107, 85, 3)}${grin(92, 84.5, 4.6, 5, "#fff")}
    </g>`; },

  // Nudibranch — a slim reef dancer facing right: a back crowded with glowing-tipped fingers, ringed rhinophores, long mouth feelers, trailing tail
  nudibranch: (c) => { const A = "#ff9d3c", T = tint(c.body, 0.6), B = "#58d3e6";
    const finger = (x, y, a, h) => { const r = a * Math.PI / 180, X = +(x + h * Math.sin(r)).toFixed(1), Y = +(y - h * Math.cos(r)).toFixed(1), M = [(x + X) / 2 - 3, (y + Y) / 2].map((v) => +v.toFixed(1));
      return tube(`M${x} ${y} Q${M[0]} ${M[1]} ${X} ${Y}`, B, c.line, 5.4) + `<circle cx="${X}" cy="${Y}" r="3.7" fill="${A}" stroke="${c.line}" stroke-width="1.6"/>`; };
    return `
    <g class="tail-wag">${[[25, 86, -34, 25], [33, 82, -28, 34], [43, 79, -16, 40], [53, 77, -5, 43], [63, 76, 5, 41], [72, 76, 12, 34]].map((f) => finger(...f)).join("")}</g>
    <g class="breathe">
      ${P("M7 106 C16 98 22 86 38 80 C54 74 70 74 82 68 C98 62 112 72 111 86 C110 98 100 104 88 105 C66 108 34 104 8 109 Q6 108 7 106 Z", c.body, c.line, 2.6)}
      ${F("M14 105 C36 98 64 104 104 94 Q98 103 86 103.5 C62 106 36 103 14 105 Z", T)}
    </g>
    <g class="tail-wag">${[[31, 91, -26, 20], [42, 87, -20, 25], [53, 85, -8, 28], [64, 84, 2, 26]].map((f) => finger(...f)).join("")}</g>
    <g class="head-tilt">
      ${tube("M88 68 Q86 54 90 42", c.shade, c.line, 4.4)}${tube("M100 68 Q104 56 110 47", c.shade, c.line, 4.4)}${L("M85.5 57 h5 M86 51 h5 M102 60 l4.5 2 M105 54 l4 2.5", A, 1.8)}
      ${tube("M106 94 Q113 96 112 105", T, c.line, 3)}
      ${look(87, 82, 6.4, 0.8)}${look(102, 82, 6.2, 0.8)}${blush(80, 107, 91, 2.4)}${grin(95, 91, 4.2, 4.6)}
    </g>`; },

  // Chiton — a living shield from above: eight overlapping plates down the back in a broad bristly banded girdle, face at the front edge
  chiton: (c) => { const T = tint(c.body, 0.45);
    const row = [[84, 26], [77, 31], [70, 34], [63, 35], [56, 35], [49, 33], [42, 30], [35, 25]];
    return `
    <g class="breathe">
      ${L(Array.from({ length: 26 }, (_, k) => { const a = (k * 360 / 26 + 7) * Math.PI / 180, p = (r) => `${(60 + (46 + r) * Math.cos(a) * 1).toFixed(1)} ${(60 + (46 + r) * Math.sin(a)).toFixed(1)}`; return `M${p(0)} L${p(5.5)}`; }).join(" "), wire(c), 2.4)}
      ${P("M60 11 C88 11 107 34 107 60 C107 88 88 109 60 109 C32 109 13 88 13 60 C13 34 32 11 60 11 Z", c.shade, c.line, 2.6)}
      ${L(Array.from({ length: 12 }, (_, k) => { const a = (k * 30 + 15) * Math.PI / 180; return k > 1 && k < 4 ? "" : `M${(60 + 40 * Math.cos(a)).toFixed(1)} ${(60 + 41 * Math.sin(a)).toFixed(1)} L${(60 + 45 * Math.cos(a)).toFixed(1)} ${(60 + 46 * Math.sin(a)).toFixed(1)}`; }).join(" "), T, 4)}
      ${row.slice().reverse().map(([y, w], i) => P(`M${60 - w} ${y - 8} Q60 ${y - 20} ${60 + w} ${y - 8} L${60 + w} ${y} Q60 ${y + 9} ${60 - w} ${y} Z`, i % 2 ? c.body : T, c.line, 2.2)).join("")}
      ${row.map(([y]) => L(`M60 ${y - 3} v5`, c.shade, 2)).join("")}
    </g>
    <g class="head-tilt">${look(47, 95, 6)}${look(73, 95, 6)}${blush(38, 82, 98, 2.6)}${grin(60, 98, 4.4, 4.6)}</g>`; },

  // Abalone — a low ear-shaped shell with the whorl far off to one end, growth lines fanning from it, a row of open holes and a rim of mother-of-pearl; feelers all round
  abalone: (c) => { const S = tint("#8d7f6d", 0.45), K = "#4d4338", N = "#79d6cf", T = tint(c.body, 0.5);
    return `
    ${L("M12 88 l-5 7 M22 98 l-4 9 M35 103 l-2 8 M48 105 l0 7 M60 105 l1 7 M110 88 l2 6", S, 2.8)}
    <g class="breathe">
      ${P("M8 80 Q14 72 24 76 H100 Q111 74 112 84 Q112 94 104 96 Q100 106 88 104 Q76 110 64 105 Q52 110 42 103 Q30 106 23 98 Q9 96 8 80 Z", S, K, 2.4)}
      ${P("M7 62 C6 40 30 18 64 16 C94 14 113 34 113 58 C113 78 96 90 66 91 C32 92 8 82 7 62 Z", N, c.line, 2.5)}${L("M20 80 Q42 90 70 88 Q98 86 109 68", "#f7c6dc", 2.6, 0.9)}
      ${P("M7 60 C6 40 30 18 64 16 C94 14 113 34 112.6 54 C112 72 94 83 66 84 C34 85 8 78 7 60 Z", c.body, c.line, 2.5)}
      ${L("M42 51 C52 40 72 44 76 58 C78 68 72 76 62 83 M38 42 C58 26 90 36 94 60 C95 66 93 71 90 76 M34 36 C52 20 74 20 88 26", c.shade, 3)}
      ${F("M10 64 C16 78 40 83 66 82 C92 81 109 71 111 57 C104 68 88 74 66 75 C40 76 18 74 10 64 Z", c.shade, 0.7)}
      ${P("M16 56 C15 44 25 38 34 41 C43 45 43 58 33 61 C25 62 16 62 16 56 Z", T, c.line, 2.2)}${L("M37 52 C36 45 27 44 25 50 C24 55 31 57 32 52", c.line, 2.2)}
      ${L("M46 27 Q56 21 68 21", "#fff", 3, 0.6)}
      ${[[46, 34, 2.8], [57, 30, 3.2], [69, 29.6, 3.7], [81, 33, 4.2], [92, 40, 4.7], [100, 50.4, 5.2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${deepen(c.line, 0.4)}" stroke="${N}" stroke-width="2"/>`).join("")}
    </g>
    <g class="head-tilt">
      ${tube("M72 88 Q66 80 60 80", S, K, 3)}${tube("M103 86 Q108 78 110 73", S, K, 3)}
      ${P("M68 94 C68 82 76 76 88 76 C101 76 109 83 109 94 C109 105 101 111 88 111 C76 111 68 105 68 94 Z", S, K, 2.4)}
      ${look(80, 90, 6.8, 0.6)}${look(97, 90, 6.8, 0.6)}${blush(74.4, 103, 99.6, 2.6)}${grin(88.5, 99, 4.6, 4.8)}
    </g>`; },

  // Limpet — a neat little tent of a shell, ribbed from the off-centre tip to a crinkled rim, lifted just enough for the snail to look out
  limpet: (c) => { const S = tint("#c98f5a", 0.45), ribs = [[14, 82], [27, 86], [41, 85], [55, 84], [68, 84], [82, 85], [95, 86], [107, 82]];
    return `
    ${P("M14 98 C10 106 16 111 28 111 H94 C105 111 110 106 106 98 L100 80 H20 Z", S, "#7a5230", 2.4)}
    <g class="head-tilt">
      ${P("M34 88 C36 80 46 76 60 76 C74 76 84 80 86 88 C88 102 78 110 60 110 C42 110 32 102 34 88 Z", tint(S, 0.3), "#7a5230", 2.3)}
      ${look(48, 95, 6.4)}${look(72, 95, 6.4)}${blush(41, 79, 103, 2.6)}${grin(60, 101.5, 4.6, 4.8)}
      ${both(L("M38 90 Q28 90 24 98", "#7a5230", 2.6))}
    </g>
    <g class="breathe">
      ${P("M54 13 Q60 9 66 15 C84 34 102 58 112 80 Q108 88 101 83 Q95 91 88 85 Q81 92 75 85 Q68 91 61 84 Q55 91 48 85 Q41 92 34 85 Q27 91 21 84 Q13 88 8 80 C18 56 34 34 54 13 Z", c.body, c.line, 2.6)}
      ${L(ribs.map(([x, y]) => `M${(59 + (x - 60) * 0.16).toFixed(1)} 27 L${x} ${y - 5}`).join(" "), c.shade, 2.6)}
      ${L("M36 45 Q60 54 85 45 M23 64 Q60 77 98 64", c.shade, 2.2, 0.7)}${F("M54 13 Q60 9 66 15 L72 23 Q60 30 47 22 Z", c.shade)}${L("M44 34 L32 51", "#fff", 3.4, 0.8)}
    </g>`; },

  // Slipper Lobster — from above, broad and flat: no claws, instead two great scalloped shovel plates in front, five pairs of short legs, fan tail
  slipperlobster: (c) => { const T = tint(c.body, 0.4);
    return `
    ${both([[52, 18], [58, 13], [64, 11], [70, 14], [75, 20]].map(([y, x], i) => tube(`M42 ${y} L${x + 8} ${y - 2 + i * 2} L${x} ${y + 5 + i * 3}`, c.shade, c.line, 3)).join(""))}
    <g class="tail-wag">
      ${both(P("M54 96 C42 92 32 97 32 105 C38 113 50 112 58 105 Z", T, c.line, 2.2))}${P("M52 96 H68 L71 110 Q60 115 49 110 Z", T, c.line, 2.2)}
      ${[[94, 13], [87, 17], [80, 20]].map(([y, w], i) => P(`M${60 - w} ${y - 6} H${60 + w} L${63 + w} ${y + 3} L${58 + w} ${y + 5} Q60 ${y + 9} ${62 - w} ${y + 5} L${57 - w} ${y + 3} Z`, i % 2 ? T : c.body, c.line, 2.1)).join("")}
    </g>
    ${both(P("M58 32 C56 18 44 8 32 10 Q30 15 25 13 Q25 19 19 19 Q20 25 15 28 Q20 32 18 38 C28 46 48 46 58 40 Z", c.shade, c.line, 2.4) + L("M50 32 Q42 20 32 18 M48 36 Q36 28 25 28", T, 2))}
    <g class="breathe">
      ${P("M36 36 Q60 28 84 36 L88 42 L86 48 L89 55 L85 62 Q86 72 80 77 Q60 83 40 77 Q34 72 35 62 L31 55 L34 48 L32 42 Z", c.body, c.line, 2.6)}
      ${L("M42 68 Q60 76 78 68", c.shade, 2.6)}${[[50, 40], [60, 38], [70, 40]].map(([x, y]) => O(x, y, 2, 2, T)).join("")}
    </g>
    <g class="head-tilt">${look(46, 51, 6.4)}${look(74, 51, 6.4)}${blush(43, 77, 60.5, 2.8)}${grin(60, 58, 4.6, 5)}</g>`; },
};

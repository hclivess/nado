// pets-art/seamonsters.js — hand-drawn SVG art for the SEAMONSTERS batch (water creatures of myth).
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint within 6..114.
// Every creature follows its own legend (named in the comment above it), so no two share a body. They float on the
// page: no ground shadow; where a creature belongs to the surface, the water is part of the drawing.
// Colours come from the coat (body/shade/line); fixed accents only for teeth, horns, the moon, straw, water and foam.
import { INK, ceye, belly, tint, deepen, tube, mirror, eyeInk } from "../pets-draw.js";

const TOOTH = "#fff", HORN = "#f0dca6", MAW = "#7c2b38", TONGUE = "#ef8a8f", MOON = "#f6ecc4", STRAW = "#f0cf72";
const SEA = "#6fc3e8", SEA2 = "#2f7fae", FOAM = "#eaf8ff";

// local shorthands: P = outlined shape, S = bare stroke, F = bare fill, D = dot, two = a part and its mirror twin,
// look = a glossy eye that gets a pale rim on dark coats, so it never sinks into the head
const P = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const S = (d, l, w = 1.8, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const D = (x, y, r, f, l, w = 1.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"${l ? ` stroke="${l}" stroke-width="${w}"` : ""}/>`;
const two = (m) => m + mirror(m);
const look = (c, x, y, r = 4) => (eyeInk(c) === INK ? "" : `<ellipse cx="${x}" cy="${y}" rx="${r + 1.5}" ry="${(r * 1.15 + 1.5).toFixed(1)}" fill="${tint(c.body, 0.78)}"/>`) + ceye(x, y, r);

export const ART_SEAMONSTERS = {
  // ── Leviathan — vast armoured sea dragon curled on itself: crocodile jaws, shield scales, whale fluke overhead ──
  leviathan: (c) => { const B = belly(c); return `
    <g class="tail-wag">${P("M34 34 C24 36 12 30 8 14 C18 14 28 16 34 22 C38 12 48 8 60 9 C59 24 50 33 41 35 Z", c.shade, c.line)}${S("M35 24 C36 28 37 31 38 34", c.line, 1.6, .6)}</g>
    <g class="breathe">
      ${P("M31 32 C16 44 8 60 14 78 C20 100 44 110 68 108 C92 106 108 94 110 78 L74 58 C74 68 66 74 56 72 C40 69 36 52 45 32 Z", c.body, c.line)}
      ${F("M44 36 C35 54 40 70 56 73 C66 74 73 70 75 60 L104 78 C98 92 82 98 64 97 C40 95 24 76 38 40 Z", B, .95)}
      ${S("M34 48 L40 50 M32 60 L40 60 M34 73 L43 68 M42 85 L49 74 M55 94 L58 76 M71 95 L68 74 M87 90 L75 68", c.line, 1.5, .45)}
      ${P("M25 40 L13 40 L18 50 L8 54 L15 62 L6 70 L15 76 L10 86 L21 87 L21 98 L31 94 L34 105 L43 100 L50 110 L56 103 C38 100 24 90 20 74 C16 60 20 48 25 40 Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">
      ${P("M72 82 C84 88 98 88 108 80 C109 90 100 98 88 98 C78 98 72 92 70 86 Z", c.body, c.line)}${F("M76 76 L111 74 L106 82 C97 88 86 87 78 83 Z", MAW)}${F("M84 85 C90 79 100 79 105 82 C98 87 90 87 84 85 Z", TONGUE)}
      ${F("M82 86 l2.6 -6 l3 6.6 Z M97 86 l3 -6 l2 4.4 Z", TOOTH)}
      ${P("M62 50 L52 38 L68 42 Z M72 42 L68 28 L82 38 Z", HORN, c.line, 2)}
      ${P("M58 62 C58 46 70 38 84 42 C92 44 94 50 98 55 C108 55 114 62 113 70 C113 76 110 78 106 77 C96 76 88 76 82 78 C74 88 58 80 58 62 Z", c.body, c.line)}
      ${F("M88 76 l2.6 6 l3 -6 Z M96 76 l2.6 5.6 l3 -5.4 Z M104 76.6 l2 4.6 l2.4 -4.4 Z", TOOTH)}
      ${look(c, 82, 57, 4.6)}${S("M73 52 C78 48 86 49 91 53", c.line, 3)}${D(106, 63, 1.6, c.line)}${S("M66 60 C70 64 70 70 67 74", c.shade, 2.6)}
    </g>`; },

  // ── Sea Serpent — the old map-maker's serpent: maned neck and two humps breaking the waves, arrow tail behind ──
  seaserpent: (c) => { const B = belly(c), hump = (x, w, h) => P(`M${x - w} 98 C${x - w} ${98 - h * 1.32} ${x + w} ${98 - h * 1.32} ${x + w} 98 H${x + w * .4} C${x + w * .4} ${98 - h * .62} ${x - w * .4} ${98 - h * .62} ${x - w * .4} 98 Z`, c.body, c.line); return `
    <g class="tail-wag">${P("M17 98 C20 84 13 78 15 66 L7 62 L17 50 L27 62 L21 66 C21 76 30 84 27 98 Z", c.body, c.line)}</g>
    <g class="breathe">
      ${P("M30 68 L34 54 L42 62 L48 50 L54 64 Z M61 66 L66 54 L74 66 Z", c.shade, c.line, 2)}
      ${hump(42, 17, 38)}${hump(66, 13, 32)}
      ${S("M32 82 L37 85 M36 74 L40 79 M43 72 L44 77 M50 75 L48 80 M59 84 L63 86 M64 77 L65 81 M71 79 L69 83", B, 2.6)}
    </g>
    <g class="head-tilt">
      ${P("M78 34 L68 34 L74 42 L65 46 L74 52 L66 58 L75 63 L69 70 L78 74 L74 84 L84 86 L90 40 Z", c.shade, c.line)}
      ${P("M78 98 C82 78 72 62 74 42 C75 22 88 14 98 18 C106 21 114 28 114 36 C114 43 106 45 98 44 C92 58 102 76 100 98 Z", c.body, c.line)}
      ${F("M88 98 C92 78 82 62 90 46 L97 45 C92 60 101 78 99 98 Z", B)}${S("M87 58 L93 57 M87 68 L95 66 M89 78 L98 76 M90 87 L99 86", c.line, 1.5, .5)}
      ${P("M82 26 C76 22 74 14 77 7 C84 9 89 14 90 21 Z", c.shade, c.line, 2)}
      ${S("M113 38 C106 39 100 38 96 34", INK, 2)}${F("M103 37.6 l2 5 l2.6 -5 Z", TOOTH)}
      ${look(c, 94, 28, 4.4)}${S("M87 22 C91 19 96 20 99 23", c.line, 2.6)}${D(108, 30, 1.3, c.line)}
    </g>
    ${P("M8 97 Q14 90 20 96 Q26 101 32 96 Q38 90 44 96 Q50 101 56 96 Q62 90 68 96 Q74 101 80 96 Q86 90 92 96 Q98 101 104 96 Q109 91 112 97 C110 107 96 110 60 110 C24 110 10 107 8 97 Z", SEA, SEA2)}${S("M20 103 q5 -4 10 0 M50 104 q5 -4 10 0 M82 103 q5 -4 10 0", FOAM, 2)}`; },

  // ── Merfolk — merperson facing you: wavy hair with a starfish, shell-strap top, one hand waving, scaled tail curled ──
  merfolk: (c) => { const SK = tint(c.body, .68), B = belly(c); return `
    <g class="tail-wag">${P("M66 98 C74 92 80 84 90 82 C90 76 96 68 110 66 C108 76 110 80 113 88 C106 86 102 88 98 92 C98 100 92 108 82 110 C82 104 80 102 78 104 Z", c.shade, c.line)}${S("M93 84 L106 71 M94 86 L108 85 M90 90 L87 104", c.line, 1.5, .5)}</g>
    <g class="breathe">
      ${P("M44 66 C40 82 40 96 54 104 C68 111 84 104 92 92 L84 84 C78 90 72 90 72 84 C72 78 76 74 76 66 Z", c.body, c.line)}
      ${S("M50 76 q4 5 8 0 q4 5 8 0 M47 85 q4 5 8 0 q4 5 8 0 M51 94 q4 5 8 0 q4 5 8 0 M66 99 q4 4 8 -2", c.shade, 2)}
      ${tube("M75 52 C84 54 92 48 95 38", SK, c.line, 6)}${S("M95 38 L92 33 M95.6 37 L97 31 M96 38 L101 34", SK, 3)}
      ${tube("M45 52 C36 58 34 66 40 72", SK, c.line, 6)}
      ${P("M53 44 H67 L76 50 C76 58 74 64 76 70 C66 75 54 75 44 70 C46 64 44 58 44 50 Z", SK, c.line)}
      ${P("M44 66 C50 70 56 68 60 73 C64 68 70 70 76 66 L76 72 C66 77 54 77 44 72 Z", c.shade, c.line, 2)}
      ${P("M45 54 C48 50 56 51 59 57 C57 63 49 64 45.6 60 Z M75 54 C72 50 64 51 61 57 C63 63 71 64 74.4 60 Z", c.body, c.line, 1.8)}${S("M52 53 L51 61 M68 53 L69 61", c.line, 1.3, .5)}
    </g>
    <g class="head-tilt">
      ${P("M60 7 C40 6 32 18 34 32 C35 40 29 44 30 52 C31 60 40 62 45 57 C50 52 48 44 50 40 H70 C72 44 70 52 75 57 C80 62 89 60 90 52 C91 44 85 40 86 32 C88 18 80 6 60 7 Z", c.body, c.line)}
      ${P("M60 14 C48 14 42 22 42 31 C42 42 50 48 60 48 C70 48 78 42 78 31 C78 22 72 14 60 14 Z", SK, c.line, 2)}
      ${P("M41 29 C46 28 58 24 64 13 C68 22 74 27 79 29 C80 16 72 9 60 9 C48 9 40 16 41 29 Z", c.body, c.line, 2)}${S("M45 19 C49 15 54 13 59 13 M35 48 C39 50 41 47 41 43 M85 48 C81 50 79 47 79 43", B, 2, .8)}
      ${ceye(52, 34, 4)}${ceye(68, 34, 4)}${S("M56 41.6 Q60 45 64 41.6", INK, 1.8)}${D(46.6, 39.6, 2.4, "#f29c9c")}${D(73.4, 39.6, 2.4, "#f29c9c")}
      ${P("M77 11 L79.6 16 L85 16.6 L81 20.4 L82 26 L77 23.4 L72 26 L73 20.4 L69 16.6 L74.4 16 Z", "#ffb547", c.line, 1.6)}
    </g>`; },

  // ── Siren — the Greek bird-singer: maiden's head on a feathered body, wings half raised, singing on her sea rock ──
  siren: (c) => { const SK = tint(c.body, .72), B = belly(c), wing = `<g class="tail-wag">${P("M48 58 C40 44 28 34 9 30 C7 40 10 46 14 50 C10 54 13 62 20 64 C17 69 22 76 29 76 C29 82 37 86 43 82 C48 86 54 80 55 74 Z", c.shade, c.line)}${P("M49 60 C42 50 32 43 20 40 C21 48 26 52 31 54 C30 60 37 65 43 64 C46 69 52 68 54 66 Z", c.body, c.line, 2)}${S("M14 50 L25 54 M20 64 L34 65 M29 76 L41 73", c.line, 1.6, .55)}</g>`; return `
    ${P("M18 110 C16 102 26 96 36 97 C44 92 56 95 62 94 C74 91 84 96 90 99 C100 99 106 104 104 110 Z", "#8b93a0", "#4b5361")}${S("M34 104 L42 101 M66 101 L76 104", "#4b5361", 1.8, .6)}
    ${two(wing)}
    <g class="tail-wag">${P("M52 84 L46 101 L55 99 L60 106 L65 99 L74 101 L68 84 Z", c.shade, c.line)}</g>
    ${two(S("M53 86 V95 M53 95 L47 98 M53 95 L53 99 M53 95 L58 98", "#e39a35", 3))}
    <g class="breathe">${P("M60 46 C46 48 42 58 42 68 C42 81 50 89 60 90 C70 89 78 81 78 68 C78 58 74 48 60 46 Z", c.body, c.line)}
      ${F("M60 56 C52 57 49 64 50 71 C51 80 55 85 60 86 C65 85 69 80 70 71 C71 64 68 57 60 56 Z", B)}${S("M53 66 q3.5 4 7 0 q3.5 4 7 0 M54 74 q3 4 6 0 q3 4 6 0", c.line, 1.5, .5)}
      ${P("M46 54 L50 60 L55 57 L60 63 L65 57 L70 60 L74 54 C70 47 50 47 46 54 Z", c.shade, c.line, 2)}</g>
    <g class="head-tilt">
      ${P("M60 9 C44 9 38 20 39 32 C40 42 36 46 38 52 C43 53 48 51 50 46 H70 C72 51 77 53 82 52 C84 46 80 42 81 32 C82 20 76 9 60 9 Z", c.body, c.line)}
      ${P("M60 17 C49 17 44 24 44 33 C44 43 51 50 60 50 C69 50 76 43 76 33 C76 24 71 17 60 17 Z", SK, c.line, 2)}
      ${P("M43 31 C50 28 56 24 60 17 C64 24 70 28 77 31 C78 18 70 12 60 12 C50 12 42 18 43 31 Z", c.body, c.line, 2)}
      ${S("M48 34 Q52 30.6 56 34 M64 34 Q68 30.6 72 34", INK, 2.4)}${D(48.6, 39.4, 2.2, "#f29c9c")}${D(71.4, 39.4, 2.2, "#f29c9c")}${P("M60 38.4 C56.6 38.4 56 41 56.6 43 C57.4 46 62.6 46 63.4 43 C64 41 63.4 38.4 60 38.4 Z", MAW, INK, 1.4)}
      ${S("M45 20 C54 15 66 15 75 20", HORN, 3)}${D(60, 16, 2.4, HORN, c.line, 1.2)}
    </g>
    <g class="tail-wag">${S("M92 26 V12 L103 9 V22", FOAM, 2.6)}${F("M92 26 a3.8 3 0 1 1 -1 -2 Z M103 22 a3.8 3 0 1 1 -1 -2 Z", FOAM)}</g>`; },

  // ── Selkie — seal-folk half out of the sealskin: human face under a seal-head hood, flippers folded, seal tail ──
  selkie: (c) => { const SK = "#f3cfae", B = belly(c); return `
    <g class="tail-wag">${P("M66 92 C76 92 82 86 90 88 C96 80 104 78 112 80 C110 86 108 90 104 93 C109 96 111 100 111 105 C102 107 94 104 90 100 C82 106 74 106 64 104 Z", c.shade, c.line)}${S("M96 91 L107 84 M97 96 L107 101", c.line, 1.5, .5)}</g>
    <g class="breathe">
      ${P("M42 46 C30 60 24 78 28 94 C31 106 44 109 60 109 C76 109 89 104 91 92 C94 76 90 60 78 46 Z", c.body, c.line)}
      ${F("M60 60 C48 62 42 78 44 92 C46 101 52 104 60 104 C68 104 75 101 76 92 C78 78 72 62 60 60 Z", B)}
      ${F("M33 82 q3 -4 5 0 q-2 4 -5 0 M35 92 q3 -4 5 0 q-2 4 -5 0 M82 74 q3 -4 5 0 q-2 4 -5 0 M81 86 q3 -4 5 0 q-2 4 -5 0", c.shade)}
      ${two(P("M37 60 C28 70 28 82 38 86 C46 90 54 88 60 82 C52 80 48 74 49 66 Z", c.shade, c.line) + S("M44 85 L48 80 M51 85 L53 81", c.line, 1.5, .6))}
    </g>
    <g class="head-tilt">
      ${P("M60 7 C42 7 32 18 31 34 C30 48 38 60 60 62 C82 60 90 48 89 34 C88 18 78 7 60 7 Z", c.body, c.line)}
      ${F("M60 9 C50 9 42 13 38 20 C46 15 54 14 60 14 C66 14 74 15 82 20 C78 13 70 9 60 9 Z", tint(c.body, .35), .8)}
      ${D(46, 17.6, 2.6, INK)}${D(74, 17.6, 2.6, INK)}${D(45.2, 16.8, .9, "#fff")}${D(73.2, 16.8, .9, "#fff")}
      ${P("M53 19.6 C54 16.4 66 16.4 67 19.6 C67 23.4 63 24.6 60 24.6 C57 24.6 53 23.4 53 19.6 Z", B, c.line, 1.6)}${F("M57.4 18.4 H62.6 L60 21.4 Z", INK)}${S("M53 21 L45 22.6 M53.6 22.8 L47 25.4 M67 21 L75 22.6 M66.4 22.8 L73 25.4", c.line, 1.3)}
      ${P("M60 26 C48 26 40 31 40 41 C40 51 49 57 60 57 C71 57 80 51 80 41 C80 31 72 26 60 26 Z", SK, c.line, 2.2)}
      ${P("M41 41 C42 34 50 33 58 27.6 C62 33 76 33 79 41 C81 31 73 26.4 60 26.4 C47 26.4 39 31 41 41 Z", deepen(c.shade, .35), c.line, 1.6)}
      ${ceye(51.6, 43, 4)}${ceye(68.4, 43, 4)}${S("M56.6 50 Q60 53 63.4 50", INK, 1.8)}${D(46.4, 48.6, 2.2, "#ee9a88")}${D(73.6, 48.6, 2.2, "#ee9a88")}
    </g>`; },

  // ── Kappa — river imp standing up: water dish in a ring of hair, yellow beak, shell on its back, cucumber in hand ──
  kappa: (c) => { const B = belly(c), HAIR = deepen(c.shade, .5); return `
    ${two(P("M44 88 C40 94 42 98 42 100 C36 101 31 104 32 108 H54 C57 104 56 98 57 92 Z", c.body, c.line) + S("M38 108 L41 103 M45 108 L46 103", c.line, 1.6))}
    <g class="breathe">
      ${P("M60 46 C36 46 25 58 25 74 C25 90 38 99 60 99 C82 99 95 90 95 74 C95 58 84 46 60 46 Z", deepen(c.shade, .18), c.line)}
      ${S("M27 66 L36 70 M26 80 L36 80 M33 91 L41 86 M93 66 L84 70 M94 80 L84 80 M87 91 L79 86", c.line, 2, .7)}
      ${P("M60 52 C44 52 36 62 36 75 C36 88 45 96 60 96 C75 96 84 88 84 75 C84 62 76 52 60 52 Z", c.body, c.line)}
      ${P("M60 60 C50 60 45 67 45 76 C45 86 51 92 60 92 C69 92 75 86 75 76 C75 67 70 60 60 60 Z", B, c.line, 1.8)}${S("M60 60 V92 M46 71 H74 M46 81 H74", c.line, 1.5, .45)}
    </g>
    <g class="tail-wag">${tube("M39 64 C28 66 22 60 20 50", c.body, c.line, 7)}${S("M20 50 L14 43 M20 49 L20 40 M21 50 L27 43", c.line, 6)}${S("M20 50 L14 43 M20 49 L20 40 M21 50 L27 43", c.body, 3)}</g>
    <g transform="rotate(20 92 66)">${P("M88 48 C88 43 96 43 96 48 V80 C96 85 88 85 88 80 Z", "#5fae4a", "#2c6a2a", 2)}${S("M91 50 V58 M93 64 V74", "#b7e08c", 1.8)}</g>
    ${tube("M81 64 C90 72 94 72 95 66", c.body, c.line, 7)}${S("M89 62 L97 64 M88 67 L96 69", c.line, 5)}${S("M89 62 L97 64 M88 67 L96 69", c.body, 2.4)}
    <g class="head-tilt">
      ${P("M60 14 C40 14 32 26 33 38 C34 52 46 58 60 58 C74 58 86 52 87 38 C88 26 80 14 60 14 Z", c.body, c.line)}
      ${P("M36 20 L30 30 L36 29 L35 37 L42 31 L45 37 L50 29 L56 34 L60 28 L64 34 L70 29 L75 37 L78 31 L85 37 L84 29 L90 30 L84 20 C76 10 44 10 36 20 Z", HAIR, c.line, 2)}
      ${P("M37 15 C37 9 48 7 60 7 C72 7 83 9 83 15 C83 21 72 24 60 24 C48 24 37 21 37 15 Z", B, c.line)}${P("M43 14.4 C43 11 51 10.4 60 10.4 C69 10.4 77 11 77 14.4 C77 18 69 19.4 60 19.4 C51 19.4 43 18 43 14.4 Z", SEA, SEA2, 1.6)}${S("M49 14 C52 12.6 56 12.4 59 12.4", FOAM, 1.8)}
      ${look(c, 44, 40.6, 4.6)}${look(c, 76, 40.6, 4.6)}
      ${P("M60 39 C65 39 70.4 44 70.6 49 C67 53 64 52 60 55 C56 52 53 53 49.4 49 C49.6 44 55 39 60 39 Z", "#f2c14e", c.line, 2)}${S("M50.4 48.8 C54 47.4 57 49 60 49 C63 49 66 47.4 69.6 48.8", c.line, 1.6)}${D(57.6, 43, .9, c.line)}${D(62.4, 43, .9, c.line)}
    </g>`; },

  // ── Rusalka — Slavic water maiden among the lilies: long streaming hair, lily wreath, pale gown melting into water ──
  rusalka: (c) => { const SK = tint(c.body, .82), G = tint(c.body, .6), B = belly(c); return `
    <g class="tail-wag">${P("M60 9 C38 8 32 22 34 38 C35 52 20 58 18 74 C16 86 24 92 20 101 L48 101 L60 40 L72 101 L100 101 C96 92 104 86 102 74 C100 58 85 52 86 38 C88 22 82 8 60 9 Z", c.body, c.line)}
      ${S("M38 48 C36 62 27 66 27 78 C27 86 31 90 30 98 M43 56 C42 68 36 74 37 84 M82 48 C84 62 93 66 93 78 C93 86 89 90 90 98 M77 56 C78 68 84 74 83 84", c.shade, 2.2)}</g>
    <g class="breathe">
      ${P("M53 48 H67 C74 50 78 54 77 62 C75 72 80 84 88 101 H32 C40 84 45 72 43 62 C42 54 46 50 53 48 Z", G, c.line)}
      ${S("M50 76 C48 86 45 94 43 100 M60 78 V100 M70 76 C72 86 75 94 77 100", c.line, 1.5, .4)}
      ${P("M53 47 H67 L68 53 C64 57 56 57 52 53 Z", SK, c.line, 1.8)}
      ${two(tube("M46 56 C38 66 44 76 57 76", SK, c.line, 5.4))}
      ${P("M52 77 C52 71 56 68 60 68 C64 68 68 71 68 77 C66 82 54 82 52 77 Z", "#fff", c.line, 1.6)}${S("M56 78 L57 72 M60 79 V71 M64 78 L63 72", "#e8a6c4", 1.4)}
    </g>
    <g class="head-tilt">
      ${P("M60 14 C48 14 43 23 43 32 C43 43 51 50 60 50 C69 50 77 43 77 32 C77 23 72 14 60 14 Z", SK, c.line, 2)}
      ${P("M42 33 C44 25 58 25 60 14 C62 25 76 25 78 33 C81 18 74 11 60 11 C46 11 39 18 42 33 Z", c.body, c.line, 2)}
      ${ceye(52, 35, 3.9)}${ceye(68, 35, 3.9)}${S("M46 29.6 C49 27.4 52 27.6 55 28.6 M74 29.6 C71 27.4 68 27.6 65 28.6", c.line, 1.8)}${S("M57 43.6 Q60 45.4 63 43.6", INK, 1.8)}${D(47, 40.6, 2, "#e8a6c4")}${D(73, 40.6, 2, "#e8a6c4")}
      ${S("M39 20 C48 10 72 10 81 20", "#5f9f58", 4)}${[[42, 17], [60, 11], [78, 17]].map(([x, y]) => P(`M${x} ${y - 5} L${x + 2} ${y - 1.6} L${x + 5.4} ${y - 1.6} L${x + 3} ${y + 1.4} L${x + 3.4} ${y + 5} L${x} ${y + 3} L${x - 3.4} ${y + 5} L${x - 3} ${y + 1.4} L${x - 5.4} ${y - 1.6} L${x - 2} ${y - 1.6} Z`, "#fff", c.line, 1.3) + D(x, y, 1.6, "#f6c443")).join("")}
    </g>
    ${P("M8 98 Q16 91 24 97 Q32 102 40 97 Q48 91 56 97 Q64 102 72 97 Q80 91 88 97 Q96 102 104 97 Q110 93 112 98 C110 108 90 111 60 111 C30 111 10 108 8 98 Z", SEA, SEA2)}${P("M16 104 C18 100 32 100 34 104 C30 108 20 108 16 104 Z M84 105 C86 101 102 101 104 104.6 C100 109 88 109 84 105 Z", "#5f9f58", "#2f5e33", 1.6)}${S("M48 104 q6 -4 12 0", FOAM, 2)}`; },

  // ── Cetus — the sea monster of the star map: hound-like head, two clawed forepaws, coiled fish tail, a few stars ──
  cetus: (c) => { const B = belly(c), T = "M29 32 C13 44 6 64 11 82 C16 100 34 107 54 106 C76 106 91 98 92 80 C92 68 87 58 80 50 L56 54 C58 68 53 79 44 79 C34 79 32 67 36 56 C39 48 42 42 42 35", star = (x, y) => F(`M${x} ${y - 4} l1.2 2.8 l2.8 1.2 l-2.8 1.2 l-1.2 2.8 l-1.2 -2.8 l-2.8 -1.2 l2.8 -1.2 Z`, FOAM); return `
    <g class="tail-wag">${P("M30 40 C20 35 11 26 11 12 C20 13 27 17 32 22 C36 14 44 9 55 9 C55 22 50 33 40 41 Z", c.shade, c.line)}${S("M17 18 L30 32 M32 24 L34 33 M49 14 L38 32", c.line, 1.5, .5)}</g>
    ${P("M78 82 C81 92 87 97 96 99 C100 95 110 98 109 104 C108 110 92 111 84 107 C74 103 66 96 64 86 Z", deepen(c.shade, .15), c.line)}
    <g class="breathe">
      ${F(T + " Z", c.body)}${F("M62 56 C70 72 72 92 66 105 C80 103 90 96 91 80 C90 68 86 59 79 52 Z", B)}${S("M69 70 L88 67 M69 80 L91 79 M65 91 L87 92", c.line, 1.5, .45)}
      ${S("M22 50 q5 0 6 5 M16 62 q6 -1 7 5 M24 66 q5 1 5 6 M15 78 q6 -1 8 4 M27 82 q5 -1 7 4 M24 93 q5 -4 9 0 M38 90 q5 -3 8 2 M38 99 q5 -4 9 0", c.shade, 2.4)}${S(T, c.line, 2.4)}
      ${star(20, 71)}${star(32, 97)}${star(51, 88)}
    </g>
    ${F("M56 82 C62 72 76 74 78 84 C78 94 82 98 88 101 C94 104 91 112 84 111 L66 111 C58 110 58 104 62 99 Z", c.body)}${S("M56 82 C57 90 62 94 62 99 C58 104 58 110 66 111 L84 111 C91 112 94 104 88 101 C82 98 78 94 78 84", c.line, 2.4)}${S("M71 110 L72 106 M79 110 L80 106", c.line, 1.6)}
    <g class="head-tilt">
      ${P("M66 34 C58 32 53 25 55 16 C64 16 72 21 75 28 Z", c.shade, c.line)}
      ${P("M62 46 L51 46 L57 54 L48 60 L58 62 L58 70 L70 62 Z", c.shade, c.line, 2)}
      ${P("M78 52 C90 58 100 58 108 53 C109 61 102 67 92 67 C84 67 78 62 76 56 Z", c.body, c.line)}${F("M82 46 L110 46 L107 54 C99 59 90 58 83 55 Z", MAW)}
      ${P("M60 44 C58 30 70 20 82 24 C89 26 92 31 95 35 C104 33 114 37 113 45 C112 51 107 51 102 50 C94 49 88 49 84 52 C80 64 62 62 60 44 Z", c.body, c.line)}
      ${F("M88 49 l2.4 5.6 l2.8 -5.6 Z M96 49 l2.4 5.6 l2.8 -5.4 Z M104 50 l2 4.6 l2.4 -4.4 Z", TOOTH)}${P("M106 36 C110 34 115 37 113.6 41 C110 43 106 41 106 36 Z", INK, c.line, 1.2)}
      ${look(c, 81, 36, 4.4)}${S("M73 31 C77 27 83 28 87 31", c.line, 2.8)}${P("M70 26 C68 18 71 12 77 8 C80 14 80 20 78 25 Z", c.body, c.line)}
    </g>`; },

  // ── Bakunawa — Philippine moon-eater: gilled, whiskered dragon looped around the full moon, jaws closing on its rim ──
  bakunawa: (c) => { const B = belly(c); return `
    <g class="tail-wag">${P("M56 100 C44 108 28 110 14 104 C20 100 22 97 21 92 C26 94 30 94 32 90 C40 96 48 94 54 90 Z", c.shade, c.line)}${S("M22 103 C32 103 42 100 50 96", c.line, 1.5, .5)}</g>
    <g class="breathe">
      ${P("M30 20 L18 16 L21 28 L9 30 L16 40 L6 48 L16 54 L8 64 L19 67 L15 78 L26 78 L27 90 L37 86 L42 96 L50 88 Z", c.shade, c.line)}
      ${P("M62 18 C36 8 14 28 14 56 C14 86 36 104 62 102 C90 100 106 82 104 62 C104 56 96 54 92 60 C92 76 78 86 62 85 C42 84 31 70 32 54 C33 40 44 32 58 36 Z", c.body, c.line)}
      ${F("M54 33 C38 32 28 42 28 56 C28 74 42 88 62 88 C80 88 94 78 96 60 L92 59 C91 75 78 85 62 85 C42 84 31 70 32 54 C33 41 43 34 55 36 Z", B)}
      ${S("M22 40 q6 0 8 4 M18 52 q6 -1 9 3 M20 66 q6 -3 10 0 M28 79 q5 -5 10 -2 M40 90 q3 -6 9 -5 M54 95 q1 -6 6 -7 M69 94 q-1 -6 4 -8 M83 88 q-3 -4 0 -8", c.shade, 2.2)}
    </g>
    ${D(64, 60, 21, MOON, "#b99f5e", 2.2)}${D(57, 66, 4, "#e4d49c")}${D(69, 70, 3, "#e4d49c")}${D(56, 54, 2.4, "#e4d49c")}${D(72, 58, 2.2, "#e4d49c")}
    <g class="head-tilt">
      ${P("M56 30 L46 28 L52 36 L44 42 L55 43 L58 50 L66 42 Z", c.shade, c.line)}
      ${P("M58 36 C64 44 74 50 84 50 C88 55 82 60 74 58 C64 56 55 49 53 40 Z", c.body, c.line)}
      ${F("M64 36 L98 42 L86 51 C76 51 68 46 62 40 Z", MAW)}
      ${P("M50 28 C52 12 68 8 80 14 C86 18 88 22 91 26 C101 26 110 32 109 41 C108 47 102 48 97 46 C88 42 80 41 72 41 C60 46 48 40 50 28 Z", c.body, c.line)}
      ${F("M80 41 l1.6 6 l3.4 -5 Z M90 43.6 l1.6 6 l3.4 -4 Z", TOOTH)}${F("M76 51 l2.4 -5 l2.6 5.6 Z", TOOTH)}
      ${S("M104 33 C110 26 112 18 108 11 M99 30 C100 22 98 16 93 12", c.line, 2.6)}${P("M60 14 C54 14 48 10 47 6.6 C56 6.6 64 8 68 12 Z", HORN, c.line, 1.8)}
      ${look(c, 77, 26, 4.4)}${S("M69 21 C73 17 80 18 84 22", c.line, 2.8)}${D(104, 38, 1.4, c.line)}
    </g>`; },

  // ── Makara — Hindu river guardian: raised elephant trunk and tusk, crocodile jaw, scaled body, scrolled fish tail ──
  makara: (c) => { const B = belly(c), G = "#e6b44a"; return `
    <g class="tail-wag">
      ${P("M34 74 C18 74 7 62 8 46 C8 32 18 22 30 24 C40 26 43 38 35 43 C29 46 23 41 26 36 C18 40 20 54 34 56 Z", c.shade, c.line)}${P("M12 36 C6 30 6 20 12 13 C17 17 20 22 20 28 Z M24 25 C22 16 27 9 35 7 C37 14 36 20 33 25 Z M37 30 C42 22 50 19 57 21 C55 29 49 35 41 38 Z", c.body, c.line, 2)}</g>
    <g class="breathe">
      ${P("M42 54 C46 42 56 36 66 38 C64 44 68 48 72 52 Z", c.shade, c.line)}${S("M50 50 L57 42 M58 51 L63 43", c.line, 1.5, .5)}
      ${P("M20 62 C30 46 56 42 76 48 C92 53 96 70 90 82 C82 98 58 104 40 96 C26 90 16 78 20 62 Z", c.body, c.line)}
      ${F("M26 78 C40 88 66 90 90 78 C84 96 60 102 42 95 C34 92 28 86 26 78 Z", B)}
      ${S("M28 64 q4 5 8 0 q4 5 8 0 q4 5 8 0 q4 5 8 0 M32 73 q4 5 8 0 q4 5 8 0 q4 5 8 0 M40 56 q4 5 8 0 q4 5 8 0", c.shade, 2.2)}
    </g>
    ${P("M42 86 C38 92 38 98 34 102 C36 108 46 108 50 105 C56 100 58 94 58 86 Z M68 84 C68 92 70 96 68 101 C70 107 80 107 84 103 C88 98 86 90 84 82 Z", c.body, c.line)}${S("M40 106 L41 102 M46 106 L46 102 M74 105 L74 101 M80 104 L79 100", c.line, 1.6)}
    <g class="head-tilt">
      ${P("M72 78 C84 84 98 84 110 76 C113 84 104 92 92 92 C82 93 74 90 70 84 Z", c.body, c.line)}${F("M80 70 L110 72 L108 78 C100 84 86 84 78 80 Z", MAW)}${F("M88 83.6 l2.4 -6 l3 6 Z M97 82.6 l2.4 -6 l2.6 4.6 Z", TOOTH)}
      ${P("M62 60 C62 44 74 36 86 40 C94 42 97 48 97 54 C101 48 100 42 97 36 C92 26 97 14 106 13 C113 13 115 21 110 24 C106 25 104 22 104 27 C108 36 113 46 112 58 C112 70 106 75 98 75 C90 74 84 74 80 78 C68 80 62 70 62 60 Z", c.body, c.line)}
      ${S("M100 32 L105 30 M103 41 L109 38 M104 50 L111 48 M103 59 L111 60", c.line, 1.6, .5)}
      ${P("M97 68 C104 70 110 68 114 62 C114 72 106 78 96 76 Z", TOOTH, c.line, 1.8)}
      ${look(c, 84, 55, 4.4)}${S("M75 50 C79 46 86 46 90 49", c.line, 2.8)}
      ${P("M68 50 C60 46 54 50 53 58 C54 68 62 72 70 68 C74 62 74 54 68 50 Z", c.shade, c.line)}${S("M59 56 C61 60 63 62 67 63", c.line, 1.5, .5)}
      ${P("M70 42 C74 34 84 32 92 40 L88 43 C82 39 76 40 73 45 Z", G, c.line, 1.8)}${D(82, 36, 2.6, "#d2445a", c.line, 1.3)}
    </g>`; },

  // ── Nessie — gentle loch plesiosaur in profile: small head on a long curved neck, round back, four paddles ──
  nessie: (c) => { const B = belly(c); return `
    ${P("M84 82 C93 89 103 90 113 87 C110 97 97 102 82 97 Z M30 84 C24 90 16 94 7 94 C11 102 24 104 38 97 Z", c.shade, c.line)}
    <g class="breathe">
      ${P("M6 66 C13 72 21 70 28 63 C38 52 50 48 60 51 C71 54 76 46 74 34 C72 18 82 8 94 9 C106 10 113 17 113 24 C113 31 105 33 98 32 C92 32 91 36 92 42 C95 56 98 66 92 78 C86 91 66 95 50 93 C30 92 12 84 6 66 Z", c.body, c.line)}
      ${F("M91 38 C94 54 97 66 91 77 C85 90 66 94 50 92 C36 91 22 86 13 77 C36 88 76 84 82 66 C86 54 82 44 88 34 Z", B)}
      ${S("M84.6 46 L92 45 M85 56 L95 55.6 M83 67 L95 69 M76 77 L86 84", c.line, 1.5, .4)}
      ${S("M36 62 C42 57 49 56 55 57 M79 34 C78 24 82 17 88 15", tint(c.body, .5), 3)}${D(46, 67, 3, c.shade)}${D(57, 65, 2.4, c.shade)}${D(36, 71, 2.4, c.shade)}${D(66, 67, 2.8, c.shade)}${D(26, 72, 1.8, c.shade)}${D(52, 75, 2, c.shade)}${D(79, 46, 1.8, c.shade)}${D(80, 40, 1.3, c.shade)}
    </g>
    ${P("M60 86 C61 77 74 75 79 83 C84 93 92 100 102 106 C92 113 78 111 69 104 C63 99 60 93 60 86 Z", c.body, c.line)}${S("M70 87 C74 95 81 102 89 106 M66 92 C69 98 74 103 79 105", c.line, 1.6, .5)}
    ${P("M34 84 C38 77 48 79 49 87 C48 98 40 107 26 112 C23 103 27 92 34 84 Z", c.body, c.line)}${S("M42 88 C40 96 36 102 31 106", c.line, 1.6, .5)}
    ${S("M86 12 L84 7.4 M92 10 L92 6.8", c.line, 2.6)}${look(c, 95, 18, 4)}${S("M110 26 C105 28 101 27 98 24", eyeInk(c), 2)}${D(108.6, 19, 1.2, c.line)}${D(94, 26, 2, "#f29c9c")}`; },

  // ── Charybdis — the living whirlpool: fanged ring of a mouth, eyes riding the rim, water spinning down to a point ──
  charybdis: (c) => { const B = belly(c), L = tint(c.body, .55), DK = deepen(c.shade, .55); return `
    <g class="tail-wag">${P("M20 58 C22 72 34 78 38 84 C36 92 46 94 48 98 C48 104 56 106 62 113 C64 106 72 104 72 98 C76 94 84 92 82 84 C88 78 98 72 100 58 Z", c.shade, c.line)}
      ${S("M30 74 C44 84 74 84 90 72 M40 88 C50 95 68 95 80 86 M49 100 C55 104 64 104 71 99", L, 3)}</g>
    ${two(`<g class="tail-wag">${P("M24 56 C12 56 6 44 11 32 C14 24 24 23 27 30 C29 36 22 39 20 35 C18 44 24 47 34 46 Z", c.body, c.line)}</g>`)}
    <g class="breathe">
      ${P("M60 32 C32 32 12 42 12 56 C12 71 34 81 60 81 C86 81 108 71 108 56 C108 42 88 32 60 32 Z", c.body, c.line)}
      ${S("M22 62 C32 74 58 78 80 73 M99 50 C95 43 86 39 76 37.6 M19 52 C22 46 30 42 38 40", L, 3)}
      ${P("M60 42 C40 42 27 48 27 56.6 C27 66 42 72 60 72 C78 72 93 66 93 56.6 C93 48 80 42 60 42 Z", DK, c.line)}
      ${F("M35 49 L41 58 L44 45.6 Z M46 45 L52 55 L56 43 Z M58 43 L62 54 L66 43 Z M68 43.4 L72 54 L78 46 Z M80 47 L82 57 L88 51 Z M33 63 L38 57 L43 67.6 Z M46 68.6 L50 60 L55 70.6 Z M58 71 L62 62 L67 70.6 Z M70 70 L73 61 L79 67 Z M81 66 L83 59 L89 61 Z", TOOTH)}
    </g>
    ${two(tube("M43 40 L42 32", c.body, c.line, 6))}${D(41, 25, 9, "#fff", c.line, 2.2)}${D(79, 25, 9, "#fff", c.line, 2.2)}${ceye(43, 26, 4.8)}${ceye(77, 26, 4.8)}${S("M30 15 L49 20 M90 15 L71 20", c.line, 3.4)}`; },

  // ── Scylla — sea nymph of the strait: crowned maiden's torso, a girdle of three barking hounds, tentacles below ──
  scylla: (c) => { const SK = tint(c.body, .74), B = belly(c), ear = P("M-6 -11 C-14 -14 -17 -4 -14 5 C-9 5 -7 -2 -6 -11 Z", c.shade, c.line, 2), dog = ear + `<g transform="scale(-1 1)">${ear}</g>` + P("M-8 -9 C-5 -13.4 5 -13.4 8 -9 C10 -4 9 2 7 6 C4 13 -4 13 -7 6 C-9 2 -10 -4 -8 -9 Z", c.body, c.line, 2.2) + F("M-6 3 C-5 -2 5 -2 6 3 C6 9 3 11 0 11 C-3 11 -6 9 -6 3 Z", B) + D(-4.2, -4.4, 1.9, INK) + D(4.2, -4.4, 1.9, INK) + S("M-7 -8.4 L-3 -7 M7 -8.4 L3 -7", c.line, 1.6) + P("M-3.6 4.6 H3.6 C3.4 9 1.6 10.4 0 10.4 C-1.6 10.4 -3.4 9 -3.6 4.6 Z", MAW, INK, 1) + F("M-2.8 5 l1 2.2 l1 -2.2 Z M.8 5 l1 2.2 l1 -2.2 Z", TOOTH) + F("M-2.8 -.4 H2.8 L0 2.8 Z", INK); return `
    ${two(`<g class="tail-wag">${tube("M42 82 C28 82 23 92 14 88 C8 82 14 74 20 78", c.shade, c.line, 8)}${tube("M48 88 C42 102 30 98 26 106", c.shade, c.line, 8)}${D(33, 85, 1.5, B)}${D(26, 88, 1.5, B)}${D(19, 90.6, 1.4, B)}</g>`)}
    ${tube("M56 90 C56 100 48 102 50 108", c.shade, c.line, 8)}${tube("M65 90 C65 100 73 102 71 108", c.shade, c.line, 8)}
    <g class="breathe">
      ${two(tube("M46 54 C32 56 24 50 20 40", SK, c.line, 5.4) + S("M20 40 L15 36 M20 39 L20 33 M21 40 L25 35", SK, 2.6))}
      ${P("M53 44 H67 L77 50 C77 60 73 66 78 80 H42 C47 66 43 60 43 50 Z", SK, c.line)}${P("M43 54 C50 52 56 54 60 58 C64 54 70 52 77 54 C76 62 75 68 78 81 H42 C45 68 44 62 43 54 Z", c.shade, c.line, 2)}
    </g>
    <g transform="translate(35 78) rotate(-14)">${dog}</g><g transform="translate(85 78) rotate(14)">${dog}</g><g transform="translate(60 85)">${dog}</g>
    <g class="head-tilt">
      ${P("M60 10 C42 9 36 20 37 32 C38 40 28 42 30 50 C34 56 44 54 48 46 H72 C76 54 86 56 90 50 C92 42 82 40 83 32 C84 20 78 9 60 10 Z", c.body, c.line)}
      ${P("M60 17 C49 17 44 24 44 32 C44 42 51 48 60 48 C69 48 76 42 76 32 C76 24 71 17 60 17 Z", SK, c.line, 2)}${P("M43 31 C50 30 60 26 66 17 C68 24 73 29 77 31 C78 18 70 12 60 12 C50 12 42 18 43 31 Z", c.body, c.line, 2)}
      ${ceye(52.4, 34, 3.8)}${ceye(67.6, 34, 3.8)}${S("M47 29 L55 30.6 M73 29 L65 30.6", c.line, 2.2)}${S("M56 42 Q60 44.6 64 42", INK, 1.8)}
      ${P("M46 14 L43 7.6 L52 10 L56 6.6 L60 11 L64 6.6 L68 10 L77 7.6 L74 14 C66 11.6 54 11.6 46 14 Z", "#ef8f6d", c.line, 1.6)}
    </g>`; },

  // ── Umibozu — the sea monk: near-black bald giant with prayer beads and lamp eyes rising beside a tiny boat ──
  umibozu: (c) => { const K = deepen(c.shade, .62), R = tint(c.body, .12); return `
    <g class="breathe">
      ${P("M42 52 C24 54 13 66 12 84 L13 100 H107 L108 84 C107 66 96 54 78 52 Z", K, R)}
      ${S("M20 80 C22 68 30 61 40 59", tint(c.body, .3), 2.6)}
      ${[[33, 60], [37, 68], [43.6, 74.6], [51.6, 78.6], [68.4, 78.6], [76.4, 74.6], [83, 68], [87, 60]].map(([x, y]) => D(x, y, 4.4, "#d98a4a", "#6b3a1a", 1.6)).join("")}${D(60, 80, 5.6, "#e8b04e", "#6b3a1a", 1.8)}${S("M60 86 V92", "#d2445a", 3.4)}
    </g>
    <g class="head-tilt">
      ${two(P("M31 36 C25 32 22 38 24 44 C25 49 29 51 33 49 Z", K, R, 2.2))}
      ${P("M60 8 C41 8 30 21 30 38 C30 55 43 66 60 66 C77 66 90 55 90 38 C90 21 79 8 60 8 Z", K, R)}
      ${F("M53 12.6 C42 15 35 24 34.6 35 C40 26 46 21 56 18 Z", tint(c.body, .35), .8)}
      <g class="blink">${P("M37 38 C41 32 51 32 55 40 C51 48 41 47 37 38 Z", "#ffe27a", R, 1.8)}${P("M83 38 C79 32 69 32 65 40 C69 48 79 47 83 38 Z", "#ffe27a", R, 1.8)}${D(47, 40, 3.2, INK)}${D(73, 40, 3.2, INK)}${D(46, 38.8, 1.1, "#fff")}${D(72, 38.8, 1.1, "#fff")}</g>
      ${S("M36 30 C42 26 49 28 53 32 M84 30 C78 26 71 28 67 32", R, 2.8)}${S("M53 54 Q60 57.6 67 54", "#ffe27a", 2.2)}
    </g>
    <g class="tail-wag">${S("M83 90 V72", "#7a5636", 2.4)}${P("M84.6 73 C91 76 94 81 95 86 H84.6 Z", "#fff4dc", "#7a5636", 1.8)}${P("M73 89 H98 C97 96 93 99 89 99 H81 C77 99 74 95 73 89 Z", "#b9824f", "#5e4027", 2)}</g>
    ${P("M8 97 Q15 90 22 96 Q29 101 36 96 Q43 90 50 96 Q57 101 64 96 Q71 90 78 96 Q85 101 92 96 Q99 90 106 96 Q110 98 112 98 C110 108 92 111 60 111 C28 111 10 108 8 97 Z", SEA, SEA2)}${S("M22 104 q5 -4 10 0 M54 105 q6 -4 12 0 M86 104 q5 -4 10 0", FOAM, 2)}`; },

  // ── Ningyo — Japanese human-faced fish: carp body curving upward, flowing fins, small face with a topknot ──
  ningyo: (c) => { const B = belly(c), SK = tint(c.body, .74), HAIR = deepen(c.shade, .45); return `
    <g class="tail-wag">${P("M32 84 C22 90 12 88 6 77 C14 76 20 73 23 68 C17 62 16 52 22 43 C28 52 35 60 43 66 Z", c.shade, c.line)}${S("M13 80 C20 81 27 79 33 75 M23 54 C25 61 30 67 36 72", c.line, 1.5, .5)}</g>
    ${P("M62 56 C48 52 38 42 36 27 C46 28 53 33 58 38 C61 32 66 28 72 27 L80 50 Z", c.shade, c.line)}${S("M42 33 C46 41 53 47 62 51 M59 40 L66 50", c.line, 1.5, .5)}
    <g class="breathe">
      ${P("M29 81 C36 62 52 50 74 50 C94 52 104 66 101 82 C95 99 77 107 57 105 C41 103 31 94 29 81 Z", c.body, c.line)}
      ${F("M33 90 C52 96 80 94 98 88 C91 100 75 106 58 104 C46 103 37 97 33 90 Z", B)}
      ${S("M40 78 q5 1 6 6 M48 84 q5 1 6 6 M57 80 q5 1 6 6 M66 86 q5 1 5 6 M76 88 q4 0 5 4", c.shade, 2.4)}
    </g>
    <g class="tail-wag">${P("M64 88 C70 95 67 107 55 113 C52 107 48 105 43 106 C46 99 53 89 64 88 Z", c.shade, c.line)}${S("M60 93 C60 100 57 105 53 108", c.line, 1.5, .5)}</g>
    <g class="head-tilt">
      ${P("M84 32 C68 30 56 40 53 54 C51 64 44 69 34 68 C40 76 50 78 57 75 C56 80 53 83 50 84 C62 88 74 88 84 82 L104 58 Z", HAIR, c.line)}${S("M66 48 C62 60 60 70 50 74 M70 62 C68 72 66 78 60 82", tint(HAIR, .3), 1.6, .8)}
      ${P("M70 64 L58 58 L61 66 L55 71 L62 75 L61 82 L73 78 Z", c.shade, c.line, 2)}
      ${P("M89 41 C76 41 68 50 68 62 C68 75 77 84 89 84 C102 84 111 75 111 62 C111 50 102 41 89 41 Z", SK, c.line)}
      ${P("M68 65 C73 57 83 56 90 47 C96 55 104 57 111 65 C115 46 104 35 89 35 C74 35 64 46 68 65 Z", HAIR, c.line, 2.2)}${P("M84 36 C76 28 81 19 89 19 C97 19 102 28 95 36 Z", HAIR, c.line, 2.2)}${S("M83.6 35 H95.4", "#d2445a", 3)}${S("M75 50 C78 44 83 41 87 40", tint(HAIR, .3), 1.8)}
      ${ceye(82, 66.6, 4)}${ceye(98, 66.6, 4)}${S("M78 60.4 L84 59.6 M96 59.6 L102 60.4", c.line, 1.6)}${S("M86 75.4 Q90 79 94 75.4", INK, 1.8)}${D(76, 73.4, 2.4, "#ee9a88")}${D(104, 73.4, 2.4, "#ee9a88")}
    </g>`; },

  // ── Isonade — the hook-tailed shark: lean shark bent for the strike, tail fin set with a row of ivory barbs ──
  isonade: (c) => { const B = belly(c), T = "M32 46 C27 64 30 82 44 92 C60 104 84 102 100 92 C108 87 113 80 113 74 C104 62 88 56 72 58 C60 60 51 58 47 49"; return `
    <g class="tail-wag">${P("M20 13 C12 11 8 15 7 21 C11 18 16 19 19 23 Z M21 25 C13 24 9 28 9 34 C13 31 18 32 22 35 Z M25 37 C18 37 14 42 15 48 C19 44 24 44 28 47 Z M58 31 C62 24 68 23 73 26 C69 28 66 32 65 37 Z M50 30 C52 22 57 19 62 20 C59 23 58 27 57 31 Z", HORN, c.line, 1.8)}
      ${P("M30 60 C26 44 16 28 20 7 C28 14 34 24 38 34 C44 30 54 28 64 32 C60 42 52 48 46 56 Z", c.shade, c.line)}${S("M25 20 C28 29 32 37 36 44 M57 35 C50 37 45 41 41 46", c.line, 1.5, .5)}</g>
    ${P("M88 92 C95 97 98 104 97 112 C86 111 78 105 74 95 Z", deepen(c.shade, .2), c.line)}
    <g class="breathe">
      ${P("M56 60 C58 48 66 40 79 37 C77 46 81 54 88 61 Z", c.shade, c.line)}
      ${F(T + " Z", c.body)}${F("M30 66 C34 78 42 86 54 88 C72 92 90 88 98 88 L102 91 C84 101 60 103 45 92 C35 85 31 76 30 66 Z", B)}${F("M39 56 C38 68 44 76 54 79 C47 80 36 72 34 60 Z", c.shade, .7)}${S(T, c.line, 2.4)}
      ${S("M66 70 C63 76 63 82 66 87 M72 69 C69 75 69 82 72 88 M78 69 C75 75 75 82 78 88", c.line, 2)}
    </g>
    <g class="breathe">${P("M58 86 C61 98 53 109 40 113 C36 103 38 92 45 84 C50 82 55 83 58 86 Z", c.shade, c.line)}${S("M51 90 C52 98 48 104 43 107", c.line, 1.5, .5)}</g>
    ${P("M85 87 C92 86 102 83 109 78 C109 86 102 93 94 95 C90 94 86 91 85 87 Z", MAW, c.line, 2)}${F("M88 87 l3 5 l3 -6 Z M95 85.6 l3 5 l3 -7 Z M102 83 l2.6 4 l2.6 -6 Z", TOOTH)}
    ${look(c, 93, 72, 4.2)}${S("M84 65 L98 68", c.line, 3)}${D(106.6, 74, 1.2, c.line)}`; },

  // ── Hafgufa — the island whale of the sagas: so broad that grass, pines and a hut stand on its back, dozing afloat ──
  hafgufa: (c) => { const B = belly(c), pine = (x, y, s) => P(`M${x} ${y} V${y - 6 * s}`, "none", "#6b4a2e", 3) + P(`M${x} ${y - 24 * s} L${x + 7 * s} ${y - 13 * s} H${x + 4 * s} L${x + 9 * s} ${y - 4 * s} H${x - 9 * s} L${x - 4 * s} ${y - 13 * s} H${x - 7 * s} Z`, "#4f9a57", "#27552f", 1.8); return `
    <g class="tail-wag">${P("M26 78 C16 72 13 62 14 54 C8 52 6 45 7 38 C14 38 19 41 21 45 C26 40 32 39 38 41 C37 49 31 54 24 55 C24 61 30 64 38 64 Z", c.shade, c.line)}</g>
    ${pine(42, 48, .95)}${pine(80, 45, .85)}${pine(56, 43, 1.25)}
    ${P("M64 43 V32 H76 V43 Z", "#d9a066", "#5e4027", 1.8)}${P("M61.6 33 L70 24 L78.4 33 Z", "#c0554a", "#5e4027", 1.8)}${F("M68 43 V37 H72 V43 Z", "#5e4027")}
    ${P("M30 56 C32 46 46 41 62 41 C80 41 92 45 96 54 C90 64 38 66 30 56 Z", "#86b35a", "#41672f")}
    <g class="breathe">
      ${P("M20 74 C22 62 32 53 42 54 C46 58 52 54 57 56 C63 59 69 55 75 56 C82 57 88 53 94 54 C106 58 114 68 113 80 C112 98 90 107 64 107 C38 107 18 94 20 74 Z", c.body, c.line)}
      ${F("M40 94 C60 92 90 92 111 84 C107 98 86 105 64 105 C52 105 44 101 40 94 Z", B)}${S("M52 97 C72 97 92 95 106 90 M62 102 C76 102 88 100 98 97", c.line, 1.6, .45)}
      ${S("M26 70 C29 64 34 61 39 61", tint(c.body, .5), 3)}${D(32, 82, 2.6, c.shade)}${D(40, 88, 1.8, c.shade)}${D(46, 70, 2.4, c.shade)}
    </g>
    ${S("M112 80 C102 86 92 86 84 80", c.line, 2.4)}${S("M84 71 Q89 75.6 94 71", eyeInk(c), 2.8)}${S("M83 64 C87 62 92 62 95 64", c.line, 2.4)}
    <g class="tail-wag">${P("M56 84 C66 88 72 96 70 108 C60 111 50 106 46 96 Z", c.shade, c.line)}</g>`; },

  // ── Lusca — Bahamian blue-hole beast: shark from the snout to the ribs, octopus arms with suckers from there down ──
  lusca: (c) => { const B = belly(c); return `
    <g class="tail-wag">${tube("M46 66 C30 60 22 48 12 52 C6 58 12 66 17 61", c.shade, c.line, 8)}${tube("M58 82 C62 96 76 96 78 106", c.shade, c.line, 8)}</g>
    ${tube("M44 70 C30 72 22 82 12 78", c.body, c.line, 9)}${tube("M46 74 C38 84 34 98 18 99 C10 98 11 89 18 90", c.body, c.line, 9)}${tube("M52 78 C50 92 54 104 42 108 C34 108 33 100 39 99", c.body, c.line, 9)}
    ${[[35, 74], [28, 77.4], [21, 80], [40, 84], [35, 91], [28, 97], [51.6, 88], [51, 96], [49, 103]].map(([x, y]) => D(x, y, 1.8, B, c.line, 1)).join("")}
    <g class="breathe">
      ${P("M52 44 C44 36 42 24 46 13 C58 16 68 24 74 34 Z", c.shade, c.line)}
      ${P("M42 78 C34 66 40 50 54 40 C72 26 94 18 110 22 C115 36 108 54 96 68 C82 84 56 92 42 78 Z", c.body, c.line)}
      ${F("M48 80 C70 74 88 56 100 42 L110 34 C109 46 104 58 95 68 C82 82 62 88 48 80 Z", B)}
      ${S("M66 46 C68 52 72 56 77 58 M60 50 C62 57 67 61 72 63 M72 42 C74 47 78 51 83 53", c.line, 2)}${F("M46 60 C52 50 64 40 78 34 C66 42 56 52 51 64 Z", tint(c.body, .45), .7)}
    </g>
    <g class="tail-wag">${P("M72 64 C84 68 92 76 94 90 C82 90 70 86 60 76 Z", c.shade, c.line)}</g>
    ${P("M86 51 C94 48 103 41 109 32 C113 42 108 52 99 58 C93 59 88 56 86 51 Z", MAW, c.line, 2)}${F("M89 50 l5 3 l1.4 -6.4 Z M96 46 l5 2.6 l1 -7.4 Z M102.6 40 l4.6 1.6 l1 -6.6 Z", TOOTH)}
    ${look(c, 88, 34, 4.4)}${S("M78 32 L90 26", c.line, 3)}`; },

  // ── Encantado — Amazon river dolphin who dresses as a man at night: straw hat with a band, long toothy beak, leaping ──
  encantado: (c) => { const B = belly(c), T = "M24 86 C26 65 40 47 62 38 C78 32 92 36 97 48 C104 50 111 53 114 57 C115.4 61 112 64 107 64 C101 65 96 66 91 66 C86 81 70 87 56 87 C45 87 38 92 34 99"; return `
    ${P("M36 62 C31 52 31 42 36 33 C44 35 54 38 62 42 Z", c.shade, c.line)}
    <g class="tail-wag">${P("M26 82 C16 84 8 91 6 103 C13 98 21 97 27 100 C30 107 38 112 48 112 C46 102 42 95 35 89 Z", c.body, c.line)}</g>
    <g class="breathe">
      ${F(T + " Z", c.body)}${F("M33 97 C44 78 72 78 84 58 C92 62 102 62 113 58 C115 61 111 63.6 107 63.6 C101 65 96 66 91 66 C86 81 70 87 56 87 C45 87 38 91 33 97 Z", B)}
      ${F("M35 74 C40 60 50 50 62 45 C54 54 47 63 42 74 Z", tint(c.body, .45), .75)}${S(T, c.line, 2.4)}
      ${S("M113 58 C103 60 93 60 87 54", INK, 2)}${F("M94 59.8 l1.6 3 l1.6 -2.8 Z M99 60 l1.6 3 l1.6 -3 Z M104 59.4 l1.6 2.8 l1.5 -3 Z", TOOTH)}
    </g>
    <g class="breathe">${P("M66 74 C76 78 83 90 80 105 C68 104 57 96 54 83 C56 77 60 73 66 74 Z", c.shade, c.line)}${S("M66 82 C71 88 74 94 75 99 M61 85 C64 91 68 96 71 99", c.line, 1.5, .5)}</g>
    ${look(c, 83, 48, 4)}${D(78.6, 56.4, 2.8, "#f29c9c")}
    <g class="head-tilt"><g transform="rotate(-10 74 32)">${P("M46 35 C48 28 100 28 104 35 C100 42 50 42 46 35 Z", STRAW, "#8a6424")}${P("M59 33 C58 18 64 13 75 13 C86 13 92 18 91 33 C84 37 66 37 59 33 Z", STRAW, "#8a6424")}${P("M58.8 28 C66 32 84 32 91.2 28 V33 C84 37 66 37 58.8 33 Z", "#c94f4f", "#8a6424", 1.6)}${S("M66 19 C70 16 78 16 82 18 M54 36.6 C58 38.6 64 39.4 70 39.6", "#c79a3f", 1.8)}</g></g>`; },

  // ── Tiamat — Babylon's first sea: horned mother of dragons sitting up on her coils, fin wings filled with stars ──
  tiamat: (c) => { const B = belly(c), N = deepen(c.shade, .45), wing = `<g class="tail-wag">${P("M50 62 C42 48 34 28 12 12 C6 28 6 44 13 52 C8 58 11 68 19 70 C18 78 28 84 36 79 C42 84 50 80 54 74 Z", N, c.line)}${S("M46 62 C38 46 28 30 13 14 M46 66 C36 58 26 54 14 52 M46 70 C38 69 30 69 20 70", c.body, 2.2)}
      ${[[16, 30], [25, 47], [20, 60], [33, 63], [32, 74], [14, 42]].map(([x, y], i) => D(x, y, i % 2 ? 1.1 : 1.6, FOAM)).join("")}</g>`; return `
    ${two(wing)}
    <g class="tail-wag">${P("M86 94 C96 90 100 84 100 78 L93 78 L104 66 L113 80 L106 80 C107 92 102 102 90 106 Z", c.body, c.line)}</g>
    <g class="breathe">
      ${P("M20 95 C20 84 38 80 60 80 C82 80 100 84 100 95 C100 106 82 109 60 109 C38 109 20 106 20 95 Z", c.body, c.line)}${S("M29 99 C42 105 78 105 91 99", B, 4.6)}${S("M40 101 v4 M52 102.6 v4 M68 102.6 v4 M80 101 v4", c.line, 1.4, .4)}
      ${P("M48 44 C46 56 36 62 36 76 C36 88 48 93 60 93 C72 93 84 88 84 76 C84 62 74 56 72 44 Z", c.body, c.line)}${F("M53 46 C52 58 45 64 45 76 C45 86 52 90 60 90 C68 90 75 86 75 76 C75 64 68 58 67 46 Z", B)}${S("M52 58 H68 M48 67 H72 M46 76 H74 M49 85 H71", c.line, 1.6, .45)}
      ${two(P("M41 66 C34 72 34 82 42 87 C44 91 54 91 54 86 C50 82 47 78 48 72 Z", c.shade, c.line, 2.2) + F("M43 89.6 l1 -3.4 l2 3.8 Z M48.4 90.4 l.8 -3.4 l2 3 Z", HORN))}
    </g>
    <g class="head-tilt">
      ${two(P("M44 20 C34 20 28 14 29 6.6 C36 11 44 9 52 14 Z", HORN, c.line, 2) + P("M42 30 L30 26 L34 34 L27 40 L37 42 L38 50 L48 44 Z", c.shade, c.line, 2))}
      ${P("M60 11 C46 11 39 20 40 30 C41 37 46 40 47 45 C49 54 71 54 73 45 C74 40 79 37 80 30 C81 20 74 11 60 11 Z", c.body, c.line)}
      ${P("M60 9 L65 16 L60 26 L55 16 Z", "#7fe3ff", c.line, 1.8)}${F("M48 41 C52 37 68 37 72 41 C72 52 48 52 48 41 Z", B)}
      ${look(c, 50, 29, 4.6)}${look(c, 70, 29, 4.6)}${S("M42 22 L54 25 M78 22 L66 25", c.line, 2.8)}${D(57, 39.4, 1.2, c.line)}${D(63, 39.4, 1.2, c.line)}${S("M50 44 Q60 49 70 44", INK, 2)}${F("M53 45.4 l1.6 4.4 l2 -3.4 Z M67 45.4 l-1.6 4.4 l-2 -3.4 Z", TOOTH)}
    </g>`; },
};

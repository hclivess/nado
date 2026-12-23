// songbirds.js — BESPOKE hand-drawn SVG art for SONGBIRDS (NADO Pets).
// Each entry is an original drawing of ONE species in its own typical pose: on a twig, a stone, a thistle, a trunk, in flight.
// House style: a continuous body silhouette with the head flowing out of it (the head is an OPEN path, so no line
// crosses the neck), markings painted under the outline, a glossy eye with a pale ring that also reads on dark coats.
// Coat from `c`: c.body fill / c.shade accent / c.line outline; dark species marks derive from the coat via deepen().
import { ceye, floorShadow, belly, tint, deepen, tube, mirror } from "../pets-draw.js";

const BEAK = "#f2a03b";   // orange bill
const BONE = "#e9dcc3";   // pale seed-cracking bill
const HORN = "#59606b";   // slate insect-eater's bill
const LEG = "#d98f45";    // perching legs
const WHT = "#fbf6ee";    // cheek / wing bar
const YEL = "#f4c84a";    // true yellow marks
const RED = "#e0564d";    // true red marks
const RUST = "#c9623a";   // swallow throat
const WOOD = "#8a6a4c", BARK = "#54402f", LEAF = "#6fa35a", LEAFD = "#3f6b35";

const S = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, l, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
// a shape with its markings painted between the fill and the outline
const B = (d, f, l, marks = "", w = 2.4) => F(d, f) + marks + L(d, l, w);
const E = (c, x, y, r = 4) => `<circle cx="${x}" cy="${y}" r="${+(r + 1.7).toFixed(1)}" fill="${tint(c.body, 0.6)}"/>${ceye(x, y, r)}`;
// standing foot, and toes that grip a perch
const foot = (x0, y0, x, y, l = LEG) => L(`M${x0} ${y0} L${x} ${y} M${x - 5} ${y + 1} L${x} ${y} L${x + 7} ${y + 1} M${x} ${y} l4 3`, l, 2.4);
const grip = (x0, y0, x, y, l = LEG) => L(`M${x0} ${y0} L${x} ${y}`, l, 2.4);
const toes = (x, y, l = LEG) => L(`M${x - 3} ${y} v4.5 M${x + 0.5} ${y - 0.5} v5 M${x + 4} ${y} v4.5`, l, 2.6);
const leaf = (x, y, a) => `<g transform="translate(${x} ${y}) rotate(${a})">${S("M0 0 C3 -6 11 -6 15 0 C11 5 3 5 0 0 Z", LEAF, LEAFD, 1.6)}${L("M2 0 H11", LEAFD, 1.1)}</g>`;

export const ART_SONGBIRDS = {
  // Finch — house finch on a twig: stout curved seed bill, streaked flanks, notched tail
  finch: (c) => `
    <g class="tail-wag">${S("M46 72 L13 93 L20 96 L18 104 L52 90 Z", c.shade, c.line)}${L("M42 80 L20 96", c.line, 1.3, 0.6)}</g>
    ${grip(58, 92, 56, 101)}${grip(68, 90, 70, 101)}
    ${tube("M10 106 C40 100 78 109 110 103", WOOD, BARK, 5)}${leaf(92, 102, -38)}
    <g class="breathe">${B("M58 42 C44 52 33 68 34 86 C44 98 62 100 75 92 C90 83 95 66 90 48", c.body, c.line,
      F("M92 58 C92 76 80 90 62 95 C52 96 42 93 38 88 C58 88 76 76 80 56 Z", belly(c)) +
      L("M84 62 l-2 7 M78 70 l-3 7 M85 72 l-3 6 M71 79 l-4 6 M77 82 l-4 5 M62 86 l-5 4", deepen(c.body, 0.4), 2))}
      ${S("M52 56 C66 53 76 62 73 73 C66 83 44 90 26 93 C32 78 38 62 52 56 Z", c.shade, c.line)}
      ${L("M56 64 C62 66 66 70 66 74 M46 67 C54 70 57 75 56 79", tint(c.body, 0.5), 2.2)}${L("M66 79 C54 83 42 87 34 88", c.line, 1.3, 0.6)}</g>
    <g class="head-tilt">
      ${S("M91 31 C101 31 107 38 107 45 C101 47 95 47 90 45 Z", BONE, c.line, 2)}${L("M92 39 C98 39 103 41 106 45", c.line, 1.4)}
      ${B("M54 50 C52 32 62 19 76 19 C90 19 98 32 94 46 C93 52 92 56 92 60", c.body, c.line, F("M66 24 C76 18 90 22 94 34 C86 28 76 26 66 24 Z", tint(c.body, 0.4)) + F("M64 44 C70 48 78 50 84 48 C80 56 70 56 64 44 Z", c.shade, 0.8))}
      ${E(c, 80, 36, 4)}</g>${toes(54, 101)}${toes(68, 101)}`,

  // Warbler — slim, level and quick: needle bill, dark cheek stripe and throat, two pale wing bars, streaked side
  warbler: (c) => { const D = deepen(c.shade, 0.5); return `
    <g class="tail-wag">${S("M34 58 L7 66 L9 74 L36 74 Z", c.shade, c.line)}${L("M30 67 L11 70", c.line, 1.3, 0.6)}</g>
    ${grip(54, 80, 50, 93)}${grip(66, 80, 68, 90)}
    ${tube("M10 101 C40 92 74 94 110 82", WOOD, BARK, 5)}${leaf(30, 99, 200)}${leaf(88, 91, 40)}
    <g class="breathe">${B("M72 34 C54 36 34 50 26 66 C36 82 56 88 72 82 C88 75 95 60 93 46", c.body, c.line,
      F("M94 52 C94 70 80 84 62 84 C50 84 38 80 33 74 C54 76 76 68 82 50 Z", belly(c)) + L("M80 66 l-2 6 M73 71 l-2 6 M65 74 l-2 6", D, 2.2))}
      ${S("M58 46 C72 45 80 54 76 63 C66 72 38 74 18 72 C28 60 42 48 58 46 Z", c.shade, c.line)}
      ${L("M64 50 C70 54 71 60 69 65 M54 51 C60 56 60 62 58 67", WHT, 2.6)}</g>
    <g class="head-tilt">
      ${S("M96 34 L112 37.5 L96 41 Z", HORN, c.line, 1.8)}
      ${B("M64 43 C64 27 72 17 83 17 C95 17 101 27 99 40 C98 46 94 48 93.2 53", c.body, c.line,
        F("M98 42 C96 48 93 54 91 60 C86 58 82 50 84 45 C90 46 96 46 99 42 Z", D) + F("M68 30 C78 26 90 28 100 35 L98 41 C88 40 76 40 66 42 Z", D, 0.8))}
      ${E(c, 88, 34, 4)}</g>${toes(48, 93)}${toes(67, 89)}`; },

  // Wren — a round ball on a mossy stone, barred tail cocked straight up, long pale eyebrow, fine curved bill
  wren: (c) => { const D = deepen(c.body, 0.4); return `
    ${floorShadow(60, 108, 36)}${S("M26 108 C26 98 44 93 62 94 C82 94 96 100 96 108 Z", "#8d949c", "#565d66")}${F("M30 101 C40 93 62 94 76 95 C70 101 60 98 52 102 C44 105 36 100 30 101 Z", LEAF)}
    <g class="tail-wag">${S("M34 66 C26 48 22 32 25 15 L41 17 C41 34 46 46 54 58 Z", c.shade, c.line)}${L("M25 24 L41 26 M25 33 L42 35 M28 43 L44 44 M31 52 L48 51", D, 2.2)}</g>
    ${foot(56, 84, 54, 96)}${foot(68, 84, 70, 96)}
    <g class="breathe">${B("M62 34 C42 38 28 52 30 68 C32 84 48 92 62 91 C80 90 92 76 92 58 C92 54 92 50 91 46", c.body, c.line,
      F("M93 52 C93 74 80 90 60 90 C52 90 44 87 40 83 C60 84 78 74 82 52 Z", belly(c)) + L("M44 86 l5 -3 M53 88 l5 -4 M62 87 l5 -4", D, 1.8))}
      ${S("M48 50 C64 47 74 56 70 68 C62 78 44 80 31 77 C30 66 36 53 48 50 Z", c.shade, c.line)}${L("M52 57 l8 3 M46 62 l10 4 M41 68 l11 4 M58 53 l8 4", D, 1.8)}</g>
    <g class="head-tilt">
      ${S("M93 37 C100 36 107 39 111 45 C104 43 98 43 93 43 Z", BONE, c.line, 1.8)}
      ${B("M54 40 C54 26 64 16 77 16 C90 16 98 27 96 40 C95 47 93 50 92 56", c.body, c.line, F("M88 42 C92 44 95 44 96 42 C94 50 92 58 90 62 C84 60 80 52 82 46 Z", belly(c)) + L("M91 27 C84 22 73 23 62 31", WHT, 3.4) + L("M94 39 C84 42 74 42 64 40", D, 2, 0.7))}
      ${E(c, 82, 35, 4.2)}</g>`; },

  // Chickadee — head-on ball of fluff on a pine twig: dark cap and bib, snowy cheeks, tiny bill
  chickadee: (c) => { const D = deepen(c.shade, 0.6); return `
    <g class="tail-wag">${S("M50 84 L52 112 L68 112 L70 84 Z", c.shade, c.line)}${L("M60 96 V111", c.line, 1.4)}</g>
    ${tube("M9 98 C36 94 80 102 111 96", WOOD, BARK, 5)}${L("M16 97 l-6 -9 M22 96 l-3 -10 M99 98 l3 -11 M105 97 l6 -9 M96 99 l6 9", LEAF, 2.6)}
    <g class="breathe">${B("M34 42 C22 54 20 76 32 88 C44 99 76 99 88 88 C100 76 98 54 86 42", c.body, c.line, F("M42 52 C32 66 34 84 44 92 C54 96 66 96 76 92 C86 84 88 66 78 52 Z", belly(c)))}
      ${S("M30 50 C18 60 16 78 24 92 C34 86 40 72 38 58 Z", c.shade, c.line)}${S("M90 50 C102 60 104 78 96 92 C86 86 80 72 82 58 Z", c.shade, c.line)}
      ${L("M24 84 C30 78 33 70 33 63 M96 84 C90 78 87 70 87 63", WHT, 2)}</g>
    <g class="head-tilt">${B("M34 56 C24 32 38 10 60 10 C82 10 96 32 86 56 C82 64 38 64 34 56 Z", WHT, c.line,
      F("M29 36 C31 20 44 10 60 10 C76 10 89 20 91 36 C82 32 72 34 65 41 L55 41 C48 34 38 32 29 36 Z", D) + F("M52 47 C56 45 64 45 68 47 C74 54 74 60 70 63 C64 65 56 65 50 63 C46 60 46 54 52 47 Z", D))}
      ${F("M31 26 C38 14 50 11 60 11 C52 15 40 19 31 26 Z", c.body, 0.8)}
      ${E(c, 46, 38, 4.4)}${E(c, 74, 38, 4.4)}${S("M55 41 L65 41 L60 50 Z", HORN, "#23272e", 1.8)}</g>${toes(49, 95)}${toes(68, 96.5)}`; },

  // Nuthatch — comes down a trunk head first, looking up: dark eye-stripe, chisel bill, stub tail, rusty flank
  nuthatch: (c) => { const D = deepen(c.shade, 0.5); return `
    ${S("M8 8 C14 36 9 74 13 112 L42 112 C37 78 42 40 36 8 Z", WOOD, BARK)}${L("M16 16 C20 30 17 44 19 56 M29 12 C31 30 28 44 30 60 M20 70 C24 84 20 96 22 108 M32 74 C34 88 32 98 34 107", BARK, 2, 0.7)}
    <g class="tail-wag">${S("M48 36 L42 10 L56 7 L66 34 Z", c.shade, c.line)}${L("M50 14 L56 30", c.line, 1.3)}</g>
    ${L("M50 46 L37 44 M37 44 l-5 -4 M37 44 l-6 2 M37 44 l-3 6 M52 66 L38 68 M38 68 l-6 -3 M38 68 l-5 3 M38 68 l-1 6", LEG, 2.6)}
    <g class="breathe">${B("M46 28 C40 46 42 72 52 88 C62 94 76 90 82 78 C86 60 78 34 62 24 C56 22 50 22 46 28 Z", c.body, c.line,
      F("M46 26 C38 48 42 74 54 92 L68 90 C58 74 52 50 54 26 Z", belly(c)) + F("M46 28 C43 36 43 44 44 50 C50 48 54 36 54 26 Z", RUST, 0.8))}
      ${S("M78 74 C66 72 58 58 56 38 C56 28 60 20 64 14 C76 28 86 50 84 66 C83 71 81 74 78 74 Z", c.shade, c.line)}${L("M64 24 C70 38 74 50 74 62 M61 32 C64 46 67 54 69 60", c.line, 1.4, 0.6)}</g>
    <g class="head-tilt">
      ${S("M90 88 L111 87 L92 97 Z", HORN, c.line, 1.8)}
      ${B("M84 62 C94 66 99 78 95 90 C90 104 72 110 60 100 C54 96 52 90 50 84", WHT, c.line,
        F("M55 78 C60 58 76 55 84 62 C95 66 99 77 96 88 C88 78 74 72 60 74 Z", c.body) + F("M97 90 C88 80 76 74 58 76 L56 83 C72 80 84 86 92 96 Z", D))}
      ${E(c, 82, 86, 4.2)}</g>`; },

  // Titmouse — soft and big-eyed with a pointed crest, dark forehead spot, warm flank; perched among leaves
  titmouse: (c) => `
    <g class="tail-wag">${S("M44 76 L22 108 L32 111 L58 90 Z", c.shade, c.line)}${L("M46 86 L30 108", c.line, 1.3, 0.6)}</g>
    ${grip(60, 92, 60, 101)}${grip(72, 90, 74, 100)}
    ${tube("M30 105 C54 101 84 105 111 97", WOOD, BARK, 5)}${leaf(97, 98, -60)}${leaf(100, 102, 35)}
    <g class="breathe">${B("M52 44 C40 54 34 72 40 86 C48 98 68 100 80 91 C94 81 97 64 90 48", c.body, c.line,
      F("M92 54 C94 74 84 90 66 95 C56 96 48 92 44 87 C62 84 76 74 78 54 Z", belly(c)) + F("M72 78 C68 86 60 92 50 92 C50 84 62 78 72 78 Z", RUST, 0.6))}
      ${S("M50 56 C64 54 73 63 69 74 C62 84 44 92 31 96 C34 80 38 60 50 56 Z", c.shade, c.line)}${L("M62 80 C52 85 44 89 38 91 M60 74 C51 79 44 83 39 85", c.line, 1.3, 0.6)}</g>
    <g class="head-tilt">
      ${S("M93 41 L104 45 L93 49 Z", HORN, c.line, 1.8)}
      ${B("M49 54 C46 40 50 30 57 25 C56 18 54 12 50 7 C62 9 70 14 75 20 C88 22 98 32 95 47 C94 54 93 56 93 60", c.body, c.line,
        F("M96 48 C90 52 82 52 74 49 C74 56 82 64 92 60 Z", belly(c)) + F("M84 23 C94 27 98 36 96 44 C91 40 86 32 84 23 Z", deepen(c.body, 0.6)) + L("M56 14 C62 18 66 22 68 27", c.line, 1.4, 0.6))}
      ${E(c, 79, 40, 5)}</g>${toes(58, 101)}${toes(72, 100)}`,

  // Oriole — dark hood, back and wings over a glowing breast, white wing bar, long sharp bill; leans down to an orange half
  oriole: (c) => { const D = deepen(c.shade, 0.6); return mirror(`
    <g class="tail-wag">${S("M40 42 L8 22 L6 31 L9 38 L36 58 Z", D, c.line)}${L("M12 32 L34 48", c.body, 3)}</g>
    ${grip(50, 74, 46, 88)}${grip(62, 76, 62, 89)}
    ${tube("M13 88 C38 90 70 92 90 100", WOOD, BARK, 5.5)}${leaf(26, 88, 150)}
    ${S("M80 97 C80 84 108 84 110 97 C108 109 84 110 80 97 Z", BEAK, "#b96a1e", 2.2)}${F("M84 96 C86 88 104 88 106 96 C103 100 88 100 84 96 Z", "#ffd58a")}${L("M95 90 V99 M88 92 L93 97 M102 92 L97 97", BEAK, 1.4)}
    <g class="breathe">${B("M66 24 C50 24 36 34 32 48 C34 66 48 80 64 80 C80 78 92 66 94 50", c.body, c.line, F("M58 66 C68 72 82 64 88 52 L94 56 C88 72 76 80 62 79 Z", tint(c.body, 0.4)))}
      ${S("M60 30 C76 34 80 48 72 58 C58 64 34 58 16 42 C30 34 46 28 60 30 Z", D, c.line)}${L("M48 35 C53 41 53 50 48 56", WHT, 3.4)}${L("M43 52 C36 49 31 47 25 43 M46 45 C41 43 38 41 34 39", tint(c.body, 0.3), 1.5)}</g>
    <g class="head-tilt">
      ${S("M95 50 L106 72 L87 59 Z", HORN, c.line, 1.8)}
      ${B("M58 33 C60 22 70 16 82 20 C96 24 104 38 100 52 C97 62 86 68 76 66 C70 62 64 52 58 48", D, c.line, F("M66 28 C74 20 88 22 95 32 C86 28 76 26 66 28 Z", c.shade))}
      ${E(c, 88, 44, 4.2)}</g>${toes(44, 88)}${toes(60, 88)}`); },

  // Tanager — smooth bright body against jet wings and tail, stout pale bill, upright in the leaves
  tanager: (c) => { const D = deepen(c.shade, 0.7); return `
    <g class="tail-wag">${S("M40 78 L18 106 L26 108 L29 112 L56 92 Z", D, c.line)}${L("M44 88 L28 108", c.shade, 1.4)}</g>
    ${grip(62, 90, 60, 99)}${grip(74, 86, 76, 97)}
    ${tube("M36 104 C60 101 86 99 111 88", WOOD, BARK, 5)}${leaf(98, 94, 30)}${leaf(46, 102, 128)}
    <g class="breathe">${B("M56 38 C44 50 36 68 40 84 C50 96 68 97 80 88 C94 77 98 60 94 44", c.body, c.line,
      F("M94 56 C93 74 80 90 60 92 C70 84 80 72 82 56 Z", tint(c.body, 0.32)))}
      ${S("M52 50 C66 48 75 58 71 70 C62 82 42 92 26 98 C30 82 38 56 52 50 Z", D, c.line)}${L("M64 76 C54 82 44 88 36 91 M62 68 C52 75 44 80 39 83 M56 60 C50 66 46 71 43 74", tint(c.shade, 0.3), 1.6)}</g>
    <g class="head-tilt">
      ${S("M95 28 C103 28 109 33 110 40 C104 42 98 42 94 41 Z", BONE, c.line, 2)}${L("M96 35 C101 35 106 37 109 40", c.line, 1.4)}
      ${B("M52 47 C52 28 64 15 78 15 C92 15 101 28 98 41 C96 48 95 52 95 58", c.body, c.line, F("M66 20 C78 14 92 19 97 32 C88 24 76 22 66 20 Z", tint(c.body, 0.4)) + F("M97 30 L99 42 C94 42 90 38 88 34 Z", c.shade))}
      ${E(c, 83, 33, 4.2)}</g>${toes(58, 99)}${toes(74, 97)}`; },

  // Indigo Bunting — small, deep and even in colour, silver two-tone bill, singing on a nodding seed head
  indigobunting: (c) => `
    ${S("M26 100 C34 108 40 111 52 111 C46 104 38 100 26 100 Z M84 95 C90 84 96 80 104 78 C104 87 98 93 84 95 Z", LEAF, LEAFD, 1.8)}
    ${tube("M10 104 C40 98 74 96 108 100", LEAF, LEAFD, 4)}<circle cx="106" cy="100" r="5" fill="${YEL}" stroke="#a97b1d" stroke-width="2"/>
    <g class="tail-wag">${S("M42 66 L12 78 L17 82 L14 89 L48 84 Z", c.shade, c.line)}${L("M40 76 L18 83", c.line, 1.3, 0.6)}</g>
    ${grip(56, 84, 54, 96)}${grip(66, 84, 68, 95)}
    <g class="breathe">${B("M62 36 C46 42 33 56 32 72 C38 86 56 91 70 85 C84 78 91 62 88 46", c.body, c.line, F("M89 56 C87 72 74 86 54 86 C66 80 77 70 79 54 Z", tint(c.body, 0.28)))}
      ${S("M54 48 C68 46 76 56 72 66 C62 76 42 80 24 80 C30 64 40 50 54 48 Z", c.shade, c.line)}${L("M64 71 C54 75 44 77 34 77 M64 64 C54 69 46 71 38 71", tint(c.body, 0.4), 1.6)}</g>
    <g class="head-tilt">
      ${S("M90 24 L104 16 L95 32 Z", "#dfe5ec", c.line, 1.8)}${S("M94 32 L106 35 L91 40 Z", "#aab4c0", c.line, 1.8)}
      ${B("M56 44 C52 28 60 14 74 13 C88 12 98 24 95 36 C93 44 90 48 89 56", c.body, c.line, F("M62 18 C72 11 87 14 93 26 C84 20 72 19 62 18 Z", tint(c.body, 0.4)) + F("M95 26 L95 36 C90 36 86 33 84 28 Z", deepen(c.shade, 0.4)))}
      ${E(c, 78, 28, 4.2)}</g>${toes(52, 97)}${toes(66, 96)}`,

  // Grosbeak — evening grosbeak: massive pale bill, dark head with a bright brow, dark wing with a big white patch
  grosbeak: (c) => { const D = deepen(c.shade, 0.6); return `
    <g class="tail-wag">${S("M38 80 L18 102 L27 107 L54 92 Z", D, c.line)}</g>
    ${grip(56, 92, 54, 101)}${grip(70, 91, 72, 101)}
    ${tube("M10 105 C44 102 78 107 110 103", WOOD, BARK, 6)}
    <g class="breathe">${B("M52 40 C36 50 28 68 32 84 C42 99 64 101 78 92 C94 82 99 64 92 46", c.body, c.line, F("M92 58 C92 78 76 94 54 95 C68 86 78 74 80 58 Z", tint(c.body, 0.5)))}
      ${S("M44 54 C60 50 72 60 69 72 C62 84 42 92 24 96 C24 80 30 58 44 54 Z", D, c.line)}${S("M50 60 C62 58 69 66 66 74 C58 80 48 82 40 82 C46 74 49 68 50 60 Z", WHT, c.line, 1.6)}${L("M58 62 C60 68 58 74 54 79", c.line, 1.3, 0.6)}</g>
    <g class="head-tilt">
      ${B("M46 52 C44 30 56 14 73 14 C90 14 99 28 97 42 C96 50 94 56 93 60", D, c.line, F("M58 26 C70 18 86 18 97 32 C92 34 86 30 80 29 C70 27 62 30 54 36 Z", c.body))}
      ${S("M88 28 C102 26 112 34 113 46 C106 54 94 55 86 51 C83 44 84 34 88 28 Z", BONE, c.line, 2.2)}${L("M86 43 C96 41 105 43 112 46", c.line, 1.6)}${F("M92 32 C100 31 106 35 109 40 C102 37 96 36 90 37 Z", "#fff", 0.7)}
      ${E(c, 75, 37, 4.4)}</g>${toes(52, 102)}${toes(70, 103)}`; },

  // Wood Thrush — tall and alert on the forest floor: snowy breast with bold round spots, pink legs, streaked cheek
  woodthrush: (c) => { const D = deepen(c.shade, 0.5); return `
    ${floorShadow(60, 107, 32)}
    <g class="tail-wag">${S("M38 72 L14 92 L20 99 L48 88 Z", c.shade, c.line)}${L("M40 80 L20 94", c.line, 1.3, 0.6)}</g>
    ${foot(56, 86, 54, 104, "#e79a8e")}${foot(66, 84, 70, 104, "#e79a8e")}
    <g class="breathe">${B("M58 34 C44 44 32 62 34 80 C44 92 62 93 74 84 C88 73 94 56 90 38", c.body, c.line,
      F("M90 40 C92 62 82 84 60 90 C50 90 42 87 38 82 C58 78 70 62 72 42 Z", WHT) + [[84, 61, 2.6], [76, 67, 2.7], [80, 74, 2.5], [70, 77, 2.6], [71, 85, 2.2], [60, 85, 2.3], [51, 85, 2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${D}"/>`).join(""))}
      ${S("M50 46 C64 44 71 54 67 65 C58 77 40 84 26 88 C30 72 36 50 50 46 Z", c.shade, c.line)}${L("M60 70 C50 77 42 81 35 83 M59 62 C50 70 44 74 38 77", c.line, 1.3, 0.6)}</g>
    <g class="head-tilt">
      ${S("M93 24 L108 29 L93 33 Z", BONE, c.line, 1.8)}
      ${B("M52 44 C50 24 60 10 74 10 C89 10 98 22 95 34 C93 42 91 44 91 50", c.body, c.line, F("M96 34 C90 36 80 38 72 36 C70 44 72 50 72 54 C80 58 88 56 91 48 Z", WHT) + L("M76 39 l-1 6 M81 39 l0 7 M86 38 l1 7", D, 1.7))}
      ${E(c, 79, 27, 4.6)}</g>`; },

  // Nightingale — plain feathers, full song: head thrown back, bill wide open, warm rounded tail raised
  nightingale: (c) => { const T = "#c06a3c"; return `
    <g class="tail-wag">${S("M42 72 C28 64 16 56 8 45 C4 54 6 64 12 70 C22 80 34 86 46 88 Z", c.shade, c.line)}${F("M36 72 C26 66 16 58 10 50 C9 58 12 64 16 68 C24 76 32 80 40 82 Z", T, 0.6)}${L("M36 78 C26 73 18 67 12 60", c.line, 1.3, 0.7)}</g>
    ${grip(58, 90, 56, 100)}${grip(70, 88, 72, 100)}
    ${tube("M12 105 C44 100 80 106 110 100", WOOD, BARK, 5)}${leaf(24, 103, 215)}${leaf(94, 101, 30)}
    <g class="breathe">${B("M58 40 C44 48 34 62 36 78 C44 94 64 97 78 87 C92 76 97 58 90 40", c.body, c.line, F("M92 40 C96 62 86 84 64 92 C54 92 46 88 42 82 C62 80 76 64 76 42 Z", belly(c)))}
      ${S("M50 54 C64 51 72 60 69 71 C62 84 46 94 32 97 C32 82 36 58 50 54 Z", c.shade, c.line)}${L("M62 77 C54 85 46 89 40 91 M61 69 C54 77 47 82 41 84", c.line, 1.3, 0.6)}</g>
    <g class="head-tilt">
      ${F("M85 20 L95 12 L98 22 L92 30 Z", "#9c3b3a")}${S("M80 15 L99 5 L88 21 Z", HORN, c.line, 1.8)}${S("M91 25 L108 20 L93 35 Z", HORN, c.line, 1.8)}
      ${B("M51 52 C46 36 52 19 68 14 C80 10 88 14 89 20 C91 23 94 26 94 33 C94 42 91.6 46 92.3 53", c.body, c.line, F("M94 32 C88 36 82 38 77 38 C74 46 76 54 78 58 L91 54 Z", belly(c)))}
      ${E(c, 74, 26, 4.2)}</g>${toes(54, 100)}${toes(70, 101)}`; },

  // Skylark — fluttering song flight: wings held high, short crest, streaked breast, tail spread
  skylark: (c) => { const D = deepen(c.shade, 0.4); return `
    <g class="tail-wag">${S("M40 82 L10 94 L13 101 L20 104 L22 111 L52 96 Z", c.shade, c.line)}${L("M42 88 L15 99 M44 91 L22 106", WHT, 1.8)}</g>
    ${S("M66 62 C74 42 86 22 106 10 C110 24 106 36 100 44 C104 48 98 56 94 57 C92 64 86 70 80 74 Z", c.shade, c.line)}${L("M78 62 C84 48 92 34 102 22 M84 64 C90 54 95 48 99 44", c.line, 1.4, 0.7)}
    ${L("M56 96 l-2 9 M54 105 l-4 3 M54 105 l3 4 M66 95 l0 9 M66 104 l-4 3 M66 104 l4 3", LEG, 2.3)}
    <g class="breathe">${B("M72 48 C54 52 38 66 34 82 C42 98 62 102 76 92 C88 83 92 70 91 58", c.body, c.line,
      F("M92 62 C91 82 76 98 56 97 C48 96 42 92 38 86 C58 88 76 78 80 58 Z", belly(c)) + L("M84 68 l-2 6 M77 74 l-2 6 M84 78 l-3 5 M70 80 l-3 5", D, 2))}</g>
    ${S("M70 70 C62 48 44 26 18 16 C12 28 16 40 24 46 C20 52 26 60 32 61 C32 68 40 74 46 74 C50 80 62 82 70 70 Z", c.body, c.line)}${F("M64 68 C56 52 42 34 21 23 C18 32 22 40 30 44 C44 50 54 58 58 74 Z", tint(c.body, 0.3))}${L("M46 72 C44 60 36 50 24 46 M32 61 C34 58 34 56 33 54 M60 74 C58 62 50 50 38 40", c.line, 1.4, 0.7)}
    <g class="head-tilt">
      ${F("M94 47 L104 46 L104 54 L94 55 Z", "#9c3b3a")}${S("M94 42 L110 42 L96 50 Z", BONE, c.line, 1.8)}${S("M95 53 L107 56 L92 59 Z", BONE, c.line, 1.8)}
      ${B("M62 58 C58 50 60 40 66 36 L59 28 L70 31 L68 24 L78 30 C92 30 100 42 97 52 C96 57 92 59 91.3 64", c.body, c.line, L("M96 38 C88 34 80 36 72 42", WHT, 3) + F("M97 56 C90 56 84 58 80 58 C78 66 82 74 90 72 Z", belly(c)) + L("M72 33 L76 38", D, 1.5))}
      ${E(c, 85, 45, 4)}</g>`; },

  // Barn Swallow — banking in flight: long scythe wings, deep forked streamer tail, rusty throat with a dark collar
  barnswallow: (c) => { const D = deepen(c.shade, 0.4); return `
    <g class="tail-wag">${S("M50 62 C36 70 18 76 7 93 C24 86 34 84 42 82 C36 92 32 100 31 112 C40 98 50 88 60 76 Z", D, c.line)}${L("M44 73 l-4 3 M50 78 l-3 4", WHT, 2.2)}</g>
    ${S("M66 46 C58 28 42 14 14 9 C26 20 32 28 38 40 C42 52 48 60 56 66 Z", c.shade, c.line)}${L("M56 56 C50 40 40 26 26 16 M50 58 C46 46 42 38 37 32", c.line, 1.4, 0.7)}
    <g class="breathe">${B("M76 28 C60 34 46 48 42 66 C44 76 54 80 64 76 C80 70 92 58 96 46", c.body, c.line, F("M94 48 C88 62 76 75 58 78 C50 78 46 74 44 68 C60 68 78 58 84 42 Z", belly(c)))}</g>
    ${S("M74 52 C88 60 100 76 104 104 C94 94 86 88 74 86 C64 82 54 72 54 60 C58 52 66 50 74 52 Z", c.body, c.line)}${F("M72 56 C84 63 94 76 99 92 C92 82 84 78 76 74 C68 70 62 64 60 60 C64 56 68 55 72 56 Z", tint(c.body, 0.3))}${L("M74 86 C74 76 70 70 62 66 M88 88 C86 78 80 72 72 67", c.line, 1.4, 0.7)}
    <g class="head-tilt">
      ${S("M102 32 L113 38 L100 41 Z", "#343a43", c.line, 1.8)}
      ${B("M72 32 C76 21 86 16 95 19 C104 22 107 32 103 40 C101 45 98 47 97 50", c.body, c.line, F("M104 34 C98 40 92 42 86 41 C84 46 86 50 90 53 L99 48 Z", RUST) + F("M96 22 C102 24 105 28 105 32 C100 30 97 27 96 22 Z", RUST) + L("M84 44 C86 50 89 53 94 51", D, 3))}
      ${E(c, 92, 31, 3.8)}</g>`; },

  // Starling — struts on strong pink legs: glossy coat sprinkled with stars, long yellow bill, short tail
  starling: (c) => { const st = tint(c.body, 0.8), sh = deepen(c.shade, 0.3), dots = (a) => L(a.map(([x, y]) => `M${x} ${y}l-1.6 2.2`).join(" "), st, 2.6); return `
    ${floorShadow(58, 108, 34)}
    <g class="tail-wag">${S("M34 68 L12 82 L17 90 L42 84 Z", sh, c.line)}</g>
    ${foot(50, 84, 42, 104, "#d9807a")}${foot(64, 82, 74, 104, "#d9807a")}
    <g class="breathe">${B("M66 36 C48 40 30 56 26 74 C36 88 56 92 70 84 C86 74 94 58 92 42", c.body, c.line,
      F("M92 50 C92 68 78 84 58 88 C46 88 36 84 32 78 C56 78 74 64 78 44 Z", sh, 0.8) + dots([[87, 54], [80, 60], [87, 64], [74, 68], [81, 73], [66, 75], [72, 81], [57, 80], [62, 84], [49, 83], [40, 81]]))}
      ${S("M54 48 C68 46 76 56 71 65 C60 75 36 80 17 79 C26 64 38 50 54 48 Z", c.shade, c.line)}${L("M63 69 C50 74 38 76 28 76 M62 62 C52 67 42 69 34 69", tint(c.body, 0.4), 1.6)}${dots([[58, 53], [66, 56], [50, 57], [57, 60], [42, 62]])}</g>
    <g class="head-tilt">
      ${S("M95 24 L113 33 L94 35 Z", YEL, c.line, 1.8)}
      ${B("M58 44 C58 28 66 14 80 14 C92 14 99 23 96 34 C94 42 93 46 93 52", c.body, c.line, F("M62 36 C64 24 72 16 82 16 C78 22 70 26 62 36 Z", tint(c.body, 0.4)) + dots([[70, 32], [75, 38], [68, 42], [83, 41], [77, 47], [87, 48], [75, 22]]))}
      ${E(c, 85, 27, 4)}</g>`; },

  // Mockingbird — long-tailed performer flashing one raised wing with its big white patch, pale eye-line, bill open
  mockingbird: (c) => { const D = deepen(c.shade, 0.4); return `
    ${floorShadow(60, 108, 32)}
    ${S("M62 62 C52 46 48 24 54 7 C66 14 74 24 78 36 C82 46 80 58 76 66 Z", D, c.line)}${F("M60 46 C64 42 70 40 78 42 C80 50 79 56 77 61 L64 60 C61 56 60 50 60 46 Z", WHT)}${L("M57 14 C62 26 66 40 68 58 M65 20 C70 32 73 44 74 56", c.line, 1.4, 0.7)}
    <g class="tail-wag">${S("M40 72 L7 50 L5 58 L9 66 L42 90 Z", D, c.line)}${L("M9 62 L40 84", WHT, 3)}${L("M9 56 L40 78", c.line, 1.3, 0.7)}</g>
    ${foot(54, 88, 50, 104, "#5b626d")}${foot(66, 88, 68, 104, "#5b626d")}
    <g class="breathe">${B("M68 44 C50 48 36 60 34 76 C42 92 60 96 74 88 C88 79 95 64 92 48", c.body, c.line, F("M93 54 C92 74 78 90 58 92 C48 91 42 87 38 81 C58 82 76 72 80 52 Z", tint(c.body, 0.8)))}
      ${S("M56 58 C68 55 75 63 71 72 C62 82 42 86 26 84 C32 70 44 60 56 58 Z", c.shade, c.line)}${L("M66 65 C68 70 64 74 60 77", WHT, 3.4)}${L("M54 80 C46 82 40 82 35 81", c.line, 1.3)}</g>
    <g class="head-tilt">
      ${S("M96 28 C102 27 108 28 112 31 C106 33 101 35 96 36 Z", "#343a43", c.line, 1.6)}${S("M95 38 C101 38 105 40 108 43 C102 43 98 44 94 44 Z", "#343a43", c.line, 1.6)}
      ${B("M60 50 C60 34 68 22 81 22 C93 22 99 31 97 42 C96 48 93 52 93 58", c.body, c.line, F("M97 42 C90 46 84 47 80 46 C78 54 84 60 93 57 Z", tint(c.body, 0.8)) + L("M97 36 L74 37", D, 2.6, 0.8))}
      ${E(c, 85, 35, 4)}</g>`; },

  // Cedar Waxwing — silky and upright: swept-back crest, black mask, red wax wing tips, yellow-tipped tail, a berry in the bill
  cedarwaxwing: (c) => { const D = deepen(c.shade, 0.72); return `
    <g class="tail-wag">${S("M42 82 L26 108 L38 112 L58 92 Z", c.shade, c.line)}${S("M29 103 L26 108 L38 112 L41 108 Z", YEL, c.line, 1.8)}</g>
    ${grip(60, 91, 60, 99)}${grip(71, 88, 74, 97)}
    ${tube("M40 104 C62 101 88 99 111 90", WOOD, BARK, 5)}${leaf(52, 104, 150)}${L("M94 96 l2 8 M102 93 l5 7", BARK, 2)}<circle cx="96" cy="106" r="4.4" fill="${RED}" stroke="#8c2b2b" stroke-width="1.6"/><circle cx="107" cy="102" r="4.4" fill="${RED}" stroke="#8c2b2b" stroke-width="1.6"/>
    <g class="breathe">${B("M56 40 C46 52 38 70 42 86 C52 98 68 98 80 88 C92 77 96 60 92 44", c.body, c.line,
      F("M44 88 C58 90 76 78 86 72 C80 88 66 97 52 95 Z", YEL, 0.8) + F("M93 50 C94 62 90 72 84 78 C86 68 86 58 83 48 Z", tint(c.body, 0.4)))}
      ${S("M54 52 C67 50 74 60 71 70 C64 82 50 92 36 98 C36 82 40 56 54 52 Z", c.shade, c.line)}${L("M64 76 C56 84 48 89 42 92 M63 68 C56 75 50 80 44 83", c.line, 1.3, 0.6)}${L("M60 80 l-4 4 M55 85 l-4 3.4 M50 89 l-4 3", RED, 3.4)}</g>
    <g class="head-tilt">
      ${S("M95 32 L105 33 L95 37 Z", "#343a43", c.line, 1.6)}${S("M96 38 L104 41 L94 42 Z", "#343a43", c.line, 1.6)}<circle cx="107" cy="37.5" r="4.2" fill="${RED}" stroke="#8c2b2b" stroke-width="1.6"/>
      ${B("M53 50 C52 40 54 33 58 28 C52 25 44 22 36 21 C46 13 62 11 76 14 C91 17 99 27 96 40 C95 46 93 50 93 56", c.body, c.line,
        F("M96 40 C93 46 88 49 82 46 L84 40 Z", D) + S("M95 28 C88 25 80 26 68 24 C72 32 78 40 90 39 L95 37 Z", D, WHT, 1.4) + L("M44 20 C54 18 62 19 68 22", c.line, 1.4, 0.6))}
      ${E(c, 85, 32, 3.8)}</g>${toes(58, 99.5)}${toes(72, 97.5)}`; },

  // Goldfinch — clown-bright European goldfinch on a thistle: red face, white cheek, dark crown, broad yellow wing band
  goldfinch: (c) => { const D = deepen(c.shade, 0.7); return `
    ${tube("M22 111 C48 102 78 104 100 92", LEAF, LEAFD, 4)}${S("M44 104 l4 8 l5 -9 M80 101 l8 7 l1 -11", LEAF, LEAFD, 1.8)}
    <g class="tail-wag">${S("M40 74 L14 98 L22 100 L22 107 L52 88 Z", D, c.line)}${L("M42 82 L22 100", WHT, 2)}</g>
    ${S("M94 84 L92 71 L98 76 L102 68 L105 76 L111 73 L108 85 Z", "#b06bb5", "#74407a", 1.8)}${S("M92 88 C92 80 111 80 111 88 C110 98 94 98 92 88 Z", LEAF, LEAFD, 2)}${L("M96 84 l9 9 M106 84 l-9 9", LEAFD, 1.2)}${grip(60, 88, 58, 99)}${grip(71, 86, 72, 97)}
    <g class="breathe">${B("M56 38 C42 48 32 64 34 80 C44 93 62 95 76 86 C90 76 95 60 90 44", c.body, c.line, F("M92 52 C92 72 78 88 58 91 C48 91 42 87 38 82 C58 82 74 68 76 50 Z", belly(c)) + F("M84 60 C86 70 80 78 72 82 C68 74 74 64 84 60 Z", c.body, 0.6))}
      ${S("M50 50 C64 47 73 57 70 68 C62 80 42 88 24 92 C28 76 36 54 50 50 Z", D, c.line)}${S("M50 58 C60 58 68 64 68 71 C60 77 50 80 42 82 C48 74 50 66 50 58 Z", YEL, c.line, 1.5)}${L("M32 87 l1 -4 M39 85 l1 -4", WHT, 2.4)}</g>
    <g class="head-tilt">
      ${S("M94 27 L110 35 L93 39 Z", BONE, c.line, 1.8)}
      ${B("M52 48 C50 28 60 15 75 15 C90 15 98 27 95 39 C94 47 92 50 91 56", WHT, c.line,
        F("M50 48 C48 28 60 14 76 14 C82 14 87 16 90 19 C82 20 77 23 74 28 C66 30 66 42 70 52 Z", D) + F("M51 50 C50 42 52 34 56 30 C56 40 60 48 66 54 Z", c.body) + F("M94 24 C91 18 87 16 83 17 C77 24 76 38 82 46 C88 48 93 44 95 38 Z", RED))}
      ${E(c, 83, 32, 4)}</g>${toes(56, 101)}${toes(71, 99)}`; },

  // Meadowlark — stocky singer on a fence post: yellow breast with a bold dark V, striped crown, long bill to the sky
  meadowlark: (c) => { const D = deepen(c.shade, 0.6); return `
    ${S("M44 114 V96 L48 92 H78 L82 96 V114 Z", WOOD, BARK)}${L("M54 100 V113 M63 98 V108 M72 101 V113", BARK, 1.8, 0.8)}
    <g class="tail-wag">${S("M38 74 L18 90 L24 98 L48 88 Z", c.shade, c.line)}${L("M40 86 L25 95", WHT, 2.4)}</g>
    ${foot(56, 84, 54, 92)}${foot(68, 84, 68, 92)}
    <g class="breathe">${B("M56 36 C40 44 28 60 32 76 C42 91 62 93 76 84 C92 73 98 54 92 34", c.body, c.line,
      F("M94 34 C98 58 84 82 60 88 C50 88 42 85 38 80 C58 76 72 58 72 34 Z", YEL) + L("M69 53 C72 60 77 64 81 67 C85 63 87 59 89 54", D, 5))}
      ${S("M48 48 C62 45 71 54 67 66 C58 78 40 84 25 86 C27 70 34 51 48 48 Z", c.shade, c.line)}${L("M44 58 l9 4 M40 64 l11 5 M37 70 l11 5 M52 54 l8 4", D, 2)}</g>
    <g class="head-tilt">
      ${S("M86 13 L108 7 L91 23 Z", BONE, c.line, 1.8)}${S("M92 24 L107 19 L94 31 Z", BONE, c.line, 1.8)}
      ${B("M50 46 C46 28 54 12 70 10 C82 9 92 16 94 27 C95 36 93 38 94 44", c.body, c.line, F("M95 28 C88 32 80 33 74 32 C70 38 72 43 74 47 L93 44 Z", YEL) + L("M88 15 C76 13 64 18 57 30", D, 3.4) + L("M90 21 C80 18 70 22 62 32", WHT, 2.8))}
      ${E(c, 78, 25, 4)}</g>`; },

  // Chaffinch — trots along the ground: slate cap to the shoulders, warm breast, two broad white wing bars, white tail edge
  chaffinch: (c) => { const D = deepen(c.shade, 0.6), CAP = "#75879c"; return mirror(`
    ${floorShadow(60, 107, 34)}
    <g class="tail-wag">${S("M36 60 L6 62 L11 68 L7 75 L40 76 Z", D, c.line)}${L("M12 73 L36 72", WHT, 2.4)}</g>
    ${foot(52, 82, 46, 103)}${foot(66, 82, 72, 103)}
    <g class="breathe">${B("M70 38 C52 40 34 52 28 68 C36 84 56 90 72 83 C87 76 95 62 92 48", c.body, c.line, F("M40 78 C54 82 72 78 84 66 C80 80 66 88 52 86 Z", belly(c)))}
      ${S("M56 48 C71 46 79 56 74 66 C62 76 38 78 18 76 C27 62 40 50 56 48 Z", D, c.line)}${F("M60 49 C70 48 77 54 76 61 C70 60 63 56 60 49 Z", WHT)}${L("M52 54 C56 62 62 67 69 69", WHT, 3)}${L("M54 73 C44 75 36 75 28 74 M50 67 C44 70 38 71 33 70", c.body, 1.6)}</g>
    <g class="head-tilt">
      ${S("M96 32 C102 33 107 37 109 41 C103 43 98 43 94 42 Z", "#a9b3c2", c.line, 1.8)}
      ${B("M58 50 C56 32 65 20 79 20 C92 20 100 30 97 42 C95 48 93 52 93 58", c.body, c.line, F("M58.5 51 C56.5 33 66 20 79 20 C90 19 98 27 98 36 C90 28 78 28 72 36 C68 42 70 48 68 54 Z", CAP) + F("M92 23 C97 26 99 31 98 36 C94 33 92 28 92 23 Z", D))}
      ${E(c, 84, 36, 4)}</g>`); },
};

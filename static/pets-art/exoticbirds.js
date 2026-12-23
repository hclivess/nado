// exoticbirds.js — BESPOKE hand-drawn SVG art for EXOTIC, WADING and RUNNING BIRDS (NADO Pets).
// Each entry is an original drawing of ONE species in its own typical pose and place.
// Contract: inner markup of <svg viewBox="0 0 120 120">, all paint within x,y ∈ [6,114].
// House style: continuous silhouettes (the head is an OPEN path, so no line crosses the neck), markings painted under
// the outline, glossy eyes with a pale ring that also reads on dark coats.
// Coat from `c`: c.body fill / c.shade accent / c.line outline; fixed colours only for beaks, legs and true markings.
import { ceye, floorShadow, belly, tint, deepen, tube, mirror } from "../pets-draw.js";

const GOLD = "#f2c94c";      // golden bill, plumes and markings
const BEAKL = "#8f4f17";   // outline of golden bills
const BONE = "#e9dcc3";   // pale bill
const HORN = "#4a515c";   // slate / black bill
const LEG = "#d98f45";    // perching legs
const WHT = "#fbf6ee";    // white plumage
const RED = "#e0564d";    // true red marks
const WOOD = "#8a6a4c", BARK = "#54402f", LEAF = "#6fa35a", LEAFD = "#3f6b35", SEA = "#6fb7d9";

const S = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, l, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
// a shape with its markings painted between the fill and the outline
const B = (d, f, l, marks = "", w = 2.4) => F(d, f) + marks + L(d, l, w);
// a long neck: an outlined stroke
const N = (d, f, l, w) => L(d, l, +(w + 4.8).toFixed(1)) + L(d, f, w);
const E = (c, x, y, r = 4) => `<circle cx="${x}" cy="${y}" r="${+(r + 1.7).toFixed(1)}" fill="${tint(c.body, 0.6)}"/>${ceye(x, y, r)}`;
// standing foot, and toes that grip a perch
const foot = (x0, y0, x, y, l = LEG) => L(`M${x0} ${y0} L${x} ${y} M${x - 5} ${y + 1} L${x} ${y} L${x + 7} ${y + 1} M${x} ${y} l4 3`, l, 2.4);
const grip = (x0, y0, x, y, l = LEG) => L(`M${x0} ${y0} L${x} ${y}`, l, 2.4);
const toes = (x, y, l = LEG) => L(`M${x - 3} ${y} v4.5 M${x + 0.5} ${y - 0.5} v5 M${x + 4} ${y} v4.5`, l, 2.6);
const leaf = (x, y, a) => `<g transform="translate(${x} ${y}) rotate(${a})">${S("M0 0 C3 -6 11 -6 15 0 C11 5 3 5 0 0 Z", LEAF, LEAFD, 1.6)}${L("M2 0 H11", LEAFD, 1.1)}</g>`;

export const ART_EXOTICBIRDS = {
  // Budgie — little hooked bill under a blue cere, throat spots, scalloped wing, long tail, on a cage swing
  budgie: (c) => { const D = deepen(c.shade, 0.6); return `
    ${L("M22 92 C18 40 34 9 60 9 C86 9 102 40 98 92", "#7d858f", 3)}
    <g class="tail-wag">${S("M44 78 L34 111 L42 112 L58 90 Z", c.shade, c.line)}${L("M46 90 L39 108", D, 1.6)}</g>
    ${tube("M20 95 H100", WOOD, BARK, 6)}
    <g class="breathe">${B("M46 42 C36 52 32 70 40 84 C50 95 68 94 76 84 C86 70 85 54 80 42", c.body, c.line, L("M62 70 q3 4 6 0 q3 4 6 0 M60 78 q3 4 6 0", c.shade, 2))}
      ${S("M42 48 C56 46 63 56 60 68 C55 82 42 92 28 97 C28 78 30 54 42 48 Z", c.shade, c.line)}${L("M38 56 q4 5 8 0 q4 4 7 1 M35 64 q4 5 8 0 q4 5 8 0 M33 73 q4 5 8 0 q4 4 7 0 M33 82 q4 4 7 0", D, 2.2)}</g>
    <g class="head-tilt">
      ${B("M42 50 C38 30 48 16 63 16 C78 16 88 27 86 41 C85 48 82 50 82 56", c.body, c.line, F("M88 38 C82 20 66 14 56 19 C50 28 58 36 62 42 C62 50 68 56 82 57 Z", tint(c.body, 0.7)) + L("M43 32 q4 2 6 7 M46 26 q5 2 8 8 M51 21 q5 3 6 9 M42 40 q3 1 4 5", D, 2))}
      ${S("M80 33 C87 32 91 38 88 47 C84 45 80 43 78 40 Z", BONE, "#7a6a4d", 1.8)}${S("M79 30 C83 27 88 30 87 35 C84 37 80 36 79 34 Z", "#5b8fd6", "#2f5590", 1.5)}
      ${E(c, 71, 33, 4)}${L("M68 48 l0 .1 M74 51 l0 .1 M80 51 l0 .1", D, 3.8)}<ellipse cx="66" cy="44" rx="3.4" ry="2.4" fill="#7a6cc8"/></g>${toes(52, 92, "#b9828c")}${toes(66, 92, "#b9828c")}`; },

  // Lovebird — a stubby bird hugging a heart: peach-red face, big white eye ring, coral bill, short round tail
  lovebird: (c) => `
    ${tube("M12 101 C40 98 80 104 108 99", WOOD, BARK, 6)}${leaf(92, 98, -40)}
    <g class="tail-wag">${S("M40 82 L30 104 L40 110 L56 94 Z", c.shade, c.line)}${L("M42 90 L35 105", "#4f9fd8", 3)}</g>
    <g class="breathe">${B("M40 44 C26 58 24 78 36 90 C48 99 70 99 82 89 C94 76 92 56 82 44", c.body, c.line, F("M84 58 C88 74 80 90 60 96 C72 97 80 92 84 87 C92 78 92 64 88 54 Z", tint(c.body, 0.3)))}
      ${S("M36 54 C50 52 58 62 55 74 C49 86 36 94 22 98 C22 80 24 58 36 54 Z", c.shade, c.line)}${L("M46 80 C39 87 33 90 28 91 M46 71 C39 77 33 80 28 82 M34 63 q4 4 8 0", c.line, 1.5, 0.6)}</g>
    ${S("M76 92 C62 82 62 70 69 68 C73 67 76 70 77 73 C79 70 83 68 87 70 C93 74 90 84 76 92 Z", RED, "#8c2b2b", 2.2)}${L("M69 73 C67 76 68 79 70 81", "#f7b3a8", 2)}
    ${toes(50, 98, "#8a8f98")}${toes(66, 99, "#8a8f98")}
    <g class="head-tilt">
      ${B("M36 54 C30 30 42 12 62 12 C82 12 94 28 90 46 C88 54 86 54 85 60", c.body, c.line, F("M91 44 C93 28 81 12 63 12 C61 24 62 32 58 42 C62 54 74 60 85 60 Z", "#f0805c") + F("M46 22 C52 15 60 14 68 15 C60 17 53 21 49 29 Z", tint(c.body, 0.4)))}
      ${S("M82 30 C94 27 101 36 97 50 C92 47 87 46 82 44 C79 39 79 34 82 30 Z", "#e8523f", "#8a2a1f", 2.2)}${L("M87 33 C91 33 94 36 95 40", "#f8a798", 1.8)}
      <circle cx="70" cy="34" r="8" fill="#fff"/>${ceye(70, 34, 4.8)}</g>`,

  // Cockatiel — wispy upright crest, pale face with a round orange cheek, white wing patch, very long tail
  cockatiel: (c) => { const Y = "#f7e08a"; return `
    <g class="tail-wag">${S("M40 74 L12 108 L18 112 L26 110 L54 88 Z", c.shade, c.line)}${L("M42 84 L20 108", c.line, 1.4, 0.6)}</g>
    ${tube("M34 100 C60 104 84 97 108 101", WOOD, BARK, 6)}
    <g class="breathe">${B("M52 44 C40 54 34 70 40 84 C50 94 68 94 77 83 C87 70 88 56 84 44", c.body, c.line, F("M86 54 C88 70 78 88 58 91 C68 82 76 70 77 52 Z", tint(c.body, 0.3)))}
      ${S("M48 50 C62 48 70 58 66 71 C58 84 40 93 24 98 C27 78 34 55 48 50 Z", c.shade, c.line)}${S("M50 58 C60 58 65 64 62 72 C54 80 46 84 36 87 C38 74 42 62 50 58 Z", WHT, c.line, 1.6)}${L("M54 78 L48 66 M46 82 L42 72", "#c9c2b4", 1.5)}</g>
    ${toes(56, 97, "#8a8f98")}${toes(68, 98, "#8a8f98")}
    <g class="head-tilt">
      ${S("M66 24 C56 20 48 14 42 8.5 C54 9 64 13 72 20 Z M70 21 C64 15 60 11 58 7.5 C68 9 76 14 80 21 Z", Y, "#a58a2a", 2)}
      ${B("M47 52 C44 32 54 18 70 18 C85 18 94 29 91 42 C90 49 86 50 86 56", Y, c.line, F("M47 52 C44 32 54 18 64 18.5 C58 28 58 42 64 50 C70 55 80 57 86 56 L66 55 Z", c.body))}
      ${S("M87 32 C95 31 99 37 97 46 C93 44 88 43 85 41 Z", "#9aa3ad", "#59606b", 2)}
      <circle cx="69" cy="44" r="5.8" fill="#f08a3c"/>${ceye(77, 33, 4.3)}</g>`; },

  // Canary — puffed-up singer on a branch, throat swelled and bill open, notes in the air
  canary: (c) => `
    <g class="tail-wag">${S("M36 78 L10 100 L15 106 L24 106 L48 92 Z", c.shade, c.line)}${L("M38 86 L18 102", c.line, 1.4, 0.6)}</g>
    ${tube("M14 109 C40 100 76 98 108 102", WOOD, BARK, 5.5)}${leaf(88, 98, -46)}
    ${grip(54, 92, 53, 99, "#d88f80")}${grip(66, 92, 67, 98, "#d88f80")}
    <g class="breathe">${B("M46 42 C32 56 26 72 34 84 C44 96 64 97 77 87 C90 76 93 60 86 46", c.body, c.line, F("M88 56 C90 74 76 92 56 94 C70 84 78 70 78 52 Z", tint(c.body, 0.5)))}
      ${S("M44 56 C59 53 68 63 64 74 C56 86 38 91 20 94 C24 76 30 60 44 56 Z", c.shade, c.line)}${L("M56 79 C47 86 38 88 32 88 M55 71 C47 77 39 80 33 81 M40 64 q4 4 8 0", c.line, 1.5, 0.6)}</g>
    <g class="head-tilt">
      ${S("M84 25 L103 16 L93 31 Z M84 32 L99 38 L85 41 Z", "#e8a68a", "#9a5a44", 1.8)}
      ${B("M43 52 C38 32 48 16 64 16 C78 16 88 24 89 32 C88 38 92 44 88 54", c.body, c.line, F("M49 27 C54 19 66 17 76 21 C66 22 58 25 53 33 Z", tint(c.body, 0.6)))}
      ${E(c, 74, 29, 4.2)}<ellipse cx="68" cy="39" rx="4" ry="2.6" fill="#f2a08c" opacity=".7"/></g>
    ${toes(51, 100, "#d88f80")}${toes(66, 99, "#d88f80")}
    ${L("M100 60 V48 L108 46 V57", "#6f7c8c", 2.4)}<ellipse cx="97.5" cy="60" rx="3.2" ry="2.5" fill="#6f7c8c"/><ellipse cx="105.5" cy="57.5" rx="3.2" ry="2.5" fill="#6f7c8c"/>`,

  // Weaverbird — clinging to the woven grass nest it is building, black mask, a strand of grass in the bill
  weaverbird: (c) => { const M = "#2b2a2e", G = "#d9b45c", GD = "#8f6d22"; return `
    ${tube("M52 12 C74 9 92 12 108 10", WOOD, BARK, 4.5)}
    ${S("M82 12 C80 20 78 24 72 30 C58 42 56 66 68 80 C78 90 98 90 106 78 C116 62 110 38 96 28 C90 24 89 18 90 12 Z", G, GD)}
    ${L("M66 46 C80 38 96 38 108 48 M61 58 C76 50 96 50 111 62 M64 72 C78 62 98 64 108 76 M78 28 C72 46 74 70 82 86 M92 28 C102 44 102 70 94 86", GD, 1.7, 0.8)}
    <ellipse cx="88" cy="70" rx="11" ry="10" fill="#4a3714" stroke="${GD}" stroke-width="2.4"/>
    <g class="tail-wag">${S("M28 84 L14 108 L22 112 L32 112 L44 92 Z", c.shade, c.line)}${L("M30 92 L23 108", c.line, 1.4, 0.6)}</g>
    ${L("M50 84 L68 82 M46 74 L64 68", "#c98a76", 2.6)}
    <g class="breathe">${B("M26 50 C16 62 14 78 22 88 C32 98 48 95 55 84 C61 74 60 60 56 50", c.body, c.line, F("M58 58 C62 74 50 92 34 94 C44 84 50 70 50 54 Z", GOLD))}
      ${S("M22 56 C34 54 41 63 38 74 C33 86 22 94 11 98 C8 82 10 60 22 56 Z", c.shade, c.line)}${L("M31 78 C26 85 21 88 16 90 M30 69 C25 75 20 78 15 80", tint(c.body, 0.5), 1.9)}</g>
    <g class="head-tilt">
      ${L("M66 42 C70 48 72 54 67 60 M70 41 C76 43 80 49 80 56", "#7fa845", 2.2)}
      ${S("M54 32 L73 42 L54 47 Z", HORN, "#23272e", 2)}
      ${B("M23 56 C16 38 24 21 40 20 C54 20 62 30 60 42 C59 49 57 50 57 56", GOLD, c.line, F("M62 34 C54 28 44 30 40 36 C38 44 44 52 52 56 L60 52 Z", M))}
      ${E(c, 47, 37, 4)}</g>`; },

  // Quetzal — silky crest, metallic breast shawl, ruby belly and two streaming tail plumes that curl past the branch
  quetzal: (c) => { const J = "#2f9e7a"; return `
    <g class="tail-wag">${S("M50 70 C46 86 44 98 30 104 C22 107 16 104 13 98 C14 110 26 114 38 110 C52 104 58 92 62 78 Z", J, "#17604a")}${S("M60 74 C62 90 60 102 54 112 C66 110 72 94 72 76 Z", J, "#17604a")}${L("M55 78 C52 92 46 102 34 107 M66 80 C67 92 64 102 60 108", "#8fdcc0", 1.5, 0.8)}</g>
    ${tube("M12 84 C40 80 80 88 108 82", WOOD, BARK, 6)}${leaf(92, 80, -40)}${leaf(16, 86, 60)}
    <g class="breathe">${B("M48 34 C36 42 32 58 40 72 C50 82 68 82 77 72 C86 60 85 46 80 34", c.body, c.line, F("M85 50 C84 70 72 81 48 78 C44 70 48 62 54 58 C66 62 78 60 85 50 Z", "#d8323f") + F("M80 34 C84 42 85 47 84.5 52 C77 61 64 62 54 57 L54 40 Z", J) + L("M66 50 q3 3 6 0 q3 3 6 0 M69 56 q3 3 6 0", "#8fdcc0", 1.8))}
      ${S("M46 42 C59 40 66 49 63 59 C56 70 44 76 32 80 C32 64 35 46 46 42 Z", c.shade, c.line)}${L("M52 66 C46 71 41 73 37 74", c.line, 1.5, 0.6)}</g>
    ${toes(53, 80)}${toes(68, 81)}
    <g class="head-tilt">
      ${B("M45 44 C40 34 42 24 48 19 L47 11 L55 13 L60 6.5 L66 11 L75 9 L78 16 C86 20 88 28 86 35 C84 41 82 42 82 46", c.body, c.line, F("M44 42 C40 32 44 20 58 15 C70 14 72 22 66 28 C60 34 56 40 57 45 L45 44 Z", J) + L("M50 15 L56 22 M60 11 L63 19 M70 13 L70 20", c.shade, 1.8))}
      ${S("M84 25 C93 24 97 30 95 38 C91 37 87 36 83 36 Z", GOLD, "#96700f", 2)}
      ${E(c, 74, 28, 4.2)}</g>`; },

  // Bird of Paradise — full display: gauzy golden flank plumes thrown up behind, yellow crown, green throat, wire tail curls
  birdofparadise: (c) => { const Y = "#f6cf5a", YD = "#a87e1c"; return `
    <g class="tail-wag">${S("M62 66 C44 60 24 44 14 14 C26 20 32 24 36 30 C36 20 38 14 42 9 C50 16 54 24 56 32 C60 24 66 18 74 14 C78 32 76 52 70 68 Z", Y, YD)}${L("M58 58 C44 48 30 34 22 22 M62 56 C54 42 46 28 43 17 M66 56 C68 42 70 30 72 21", YD, 1.7, 0.7)}${L("M50 60 C38 52 26 40 18 26 M66 50 C64 40 62 34 60 30", WHT, 2, 0.9)}</g>
    ${L("M44 84 C32 96 26 104 16 102 C8 99 12 91 18 94 M48 86 C42 100 40 108 31 109 C24 109 25 102 31 102", c.line, 2.2)}
    ${tube("M30 100 C56 94 84 102 108 96", WOOD, BARK, 6)}${leaf(94, 95, -42)}
    ${grip(62, 86, 62, 95)}${grip(74, 84, 75, 95)}
    <g class="breathe">${B("M58 44 C46 52 38 66 42 80 C52 91 72 91 82 80 C91 68 92 56 88 44", c.body, c.line, F("M90 56 C90 74 76 88 56 88 C68 80 78 68 80 50 Z", c.shade, 0.7))}
      ${S("M54 52 C68 50 75 60 71 71 C64 82 48 88 34 90 C36 72 42 56 54 52 Z", c.shade, c.line)}${L("M63 75 C55 82 47 84 42 84 M62 66 C55 72 49 75 43 76", c.line, 1.5, 0.6)}</g>
    <g class="head-tilt">
      ${S("M90 28 C100 28 107 32 111 38 C104 39 97 40 90 39 Z", "#8fb3cf", "#486c86", 2)}
      ${B("M53 54 C49 34 58 19 73 19 C88 19 96 29 94 40 C93 47 90 48 90 54", Y, c.line, F("M96 34 C88 30 80 32 75 38 C66 40 64 50 67 55 C73 62 84 62 90 54 Z", "#2f9e6a") + F("M52 56 C49 34 56 20 66 19 C60 30 60 44 66 58 Z", tint(Y, 0.4)))}
      ${E(c, 80, 32, 4.2)}</g>${toes(60, 96)}${toes(74, 96)}`; },

  // Hornbill — huge down-curved bill carrying a hollow casque, long lashes, white-tipped tail
  hornbill: (c) => { const D = deepen(c.shade, 0.4); return `
    <g class="tail-wag">${S("M34 74 L12 104 L18 111 L30 112 L48 90 Z", c.shade, c.line)}${F("M18 97 L13 104 L18.5 110 L29 111 L34 104 Z", WHT)}${L("M20 95 L35 104", D, 3)}${L("M34 74 L12 104 L18 111 L30 112 L48 90", c.line, 2.4)}</g>
    ${tube("M12 98 C44 102 74 96 108 100", WOOD, BARK, 6)}
    <g class="breathe">${B("M40 44 C28 54 24 70 32 82 C42 93 60 93 69 82 C79 70 80 56 74 44", c.body, c.line, F("M77 58 C78 74 66 90 46 90 C58 80 68 68 68 50 Z", WHT))}
      ${S("M36 50 C50 48 58 58 54 70 C47 83 32 91 18 96 C18 78 24 54 36 50 Z", c.shade, c.line)}${L("M46 76 C39 83 32 87 26 88 M45 67 C38 74 32 78 27 80", D, 1.6)}${L("M25 72 L36 78", WHT, 3.2)}</g>
    ${toes(47, 95, "#6d737c")}${toes(60, 95, "#6d737c")}
    <g class="head-tilt">
      ${S("M68 38 C82 38 96 46 104 62 C88 58 74 54 66 50 Z", "#e9a23c", BEAKL, 2.2)}
      ${S("M66 20 C90 18 110 36 111 66 C102 50 86 42 66 42 Z", GOLD, BEAKL, 2.4)}
      ${S("M58 20 C60 9 78 7 97 16 C101 20 98 25 92 25 C82 22 72 23 64 27 Z", "#e8693c", "#8a3414", 2.4)}${L("M68 15 C76 12 86 14 93 18", "#f7b08a", 2)}${L("M68 38 C84 37 98 46 107 60", BEAKL, 1.5)}
      ${B("M38 52 C32 32 42 17 56 17 C68 17 75 25 74 37 C74 44 74 46 75 52", c.body, c.line, F("M46 28 C38 24 34 26 30 30 C36 32 40 36 42 42 Z", c.shade))}
      <ellipse cx="60" cy="31" rx="7.5" ry="6.5" fill="#7fb8d8"/>${ceye(60, 31, 4.2)}${L("M54 25 l-3 -3 M58 23 l-1.5 -3.5 M63 23 l1 -3.5", "#23272e", 1.9)}</g>`; },

  // Cassowary — shaggy black-green mound on scaled legs, blue neck, red wattles and the tall helmet
  cassowary: (c) => { const D = deepen(c.shade, 0.4); return `
    ${floorShadow(54, 107, 36)}
    ${L("M44 78 L40 92 L44 104 M62 78 L66 92 L62 104", "#4c5560", 9)}${L("M44 78 L40 92 L44 104 M62 78 L66 92 L62 104", "#9aa3ad", 4.6)}${L("M44 104 L34 106 M44 104 L54 106 M62 104 L54 107 M62 104 L74 106", "#4c5560", 4.4)}
    <g class="tail-wag">${S("M28 48 L10 62 L15 66 L8 76 L15 78 L12 88 L22 86 L40 82 Z", c.shade, c.line)}</g>
    <g class="breathe">${B("M70 40 C52 32 28 38 20 56 C15 68 18 78 22 84 L28 80 L31 88 L38 83 L43 90 L50 84 L56 91 L62 84 L69 89 L73 81 L80 82 C90 70 90 54 82 44", c.body, c.line, F("M20 66 C40 76 68 76 87 62 C86 70 84 76 80 82 L73 81 L69 88 L62 84 L56 90 L50 84 L43 89 L38 83 L31 87 L28 80 L22 83 C18 78 17 72 20 66 Z", c.shade))}
      ${L("M36 50 l-4 9 M46 46 l-4 10 M56 46 l-3 10 M66 50 l-3 9 M30 64 l-3 9 M41 63 l-3 9 M52 62 l-2 9 M63 63 l-3 9 M74 58 l-3 9", D, 2)}</g>
    <g class="head-tilt">
      ${L("M76 52 C84 46 80 36 82 28", "#1d4c7c", 18)}${L("M74 56 C84 46 80 36 82 28", "#3f8fd0", 13)}${L("M71 34 C71 42 72 46 68 51", "#e0564d", 3.4)}${F("M62 48 C70 44 82 46 88 52 L85 67 L66 68 Z", c.body)}${L("M64 48 l3 6 M72 47 l1 7 M80 48 l-1 7", D, 2)}
      ${S("M84 38 C88 38 90 44 89 52 C88 58 83 58 82 52 Z M90 36 C94 38 96 44 94 50 C92 55 88 53 88 48 Z", RED, "#8c2b2b", 1.8)}
      ${S("M70 22 C68 10 76 6 84 7.5 C94 9 96 16 94 22 Z", "#a98b62", "#5d4626", 2.4)}${L("M77 13 C81 11 86 12 89 15", "#d8c09a", 2)}
      ${S("M92 23 C102 24 109 28 113 34 C104 37 96 37 90 36 Z", HORN, "#23272e", 2)}
      ${S("M70 32 C68 22 74 18 84 18 C94 18 98 26 96 32 C93 40 74 41 70 32 Z", "#3f8fd0", "#1d4c7c", 2.2)}
      <circle cx="85" cy="27" r="5.6" fill="#dff0fa"/>${ceye(85, 27, 4)}</g>`; },

  // Emu — hair-like drooping plumage parted down the back, long pale-blue neck, tousled head, curious straight look
  emu: (c) => { const D = deepen(c.shade, 0.3), BL = "#a9c8d6", K = "#544a40", T = "#9b8b78"; return mirror(`<g transform="translate(2.4 1.4) scale(.965)">
    ${floorShadow(56, 108, 38)}
    ${S("M56 72 C62 80 68 84 70 88 L69 100 L78 104 Q80 108 75 108 H60 Q58 105 62 101 L62 90 C54 88 48 82 46 74 Z", deepen(T, 0.25), K, 2.2)}${S("M34 72 C38 82 36 86 34 90 L38 101 L48 104 Q50 108 45 108 H28 Q26 105 30 101 L26 90 C24 84 22 78 22 72 Z", T, K, 2.2)}${L("M29 95 H35 M63 93 H69 M39 107.6 V105 M69 107.6 V105", K, 1.6)}
    <g class="tail-wag">${S("M26 46 C12 50 5 62 5 78 L12 75 L13 85 L20 79 L27 85 L38 72 Z", c.shade, c.line)}</g>
    <g class="breathe">${B("M76 40 C62 32 34 32 22 46 C12 58 12 72 16 84 L23 78 L27 88 L34 81 L41 90 L48 82 L56 89 L62 80 L70 84 L74 75 L82 76 C90 66 91 54 88 40", c.body, c.line, F("M14 66 C36 76 66 74 89 56 C89 64 86 71 82 76 L74 75 L70 83 L62 80 L56 88 L48 82 L41 89 L34 81 L27 87 L23 78 L16.6 83 C14 76 13.4 72 14 66 Z", c.shade))}
      ${L("M62 40 C48 36 34 42 27 52 M32 54 C26 62 24 68 23 74 M43 46 C36 54 34 64 33 76 M54 44 C48 54 46 66 47 77 M65 46 C60 56 58 66 60 76 M75 50 C72 58 70 66 71 74", D, 2, 0.9)}</g>
    <g class="head-tilt">
      ${S("M72 56 C70 46 76 40 75 28 L91 28 C90 40 96 46 92 58 L86 55 L83 63 L79 55 Z", BL, c.line)}${L("M78 34 q4 2 8 0 M78 40 q4 2 8 0", "#7fa3b5", 1.7)}${S("M66 46 C70 45 73 46 76 48 L78 45 L82 50 L86 46 L89 50 L93 47 C97 56 94 66 84 70 C74 70 66 60 66 46 Z", c.body, c.line, 2.2)}${L("M75 54 l1 7 M82 55 l0 8 M89 54 l-1 6", D, 1.9)}
      ${S("M95 17 C104 16 111 21 115 27 C108 30 101 31 94 29 Z", HORN, "#23272e", 2)}${L("M97 25 L108 26", "#8a929e", 1.5)}<circle cx="103" cy="21.4" r="1.1" fill="#23272e"/>
      ${S("M70 28 C66 20 69 14 73 12 L69 6 L77 8.6 L79 4.8 L84 8 L89 5 L91 9.6 C100 13 102 24 97 30 C91 36 76 37 70 28 Z", c.shade, c.line, 2.2)}${F("M80 27 C78 18 93 13 98 21 C99 31 85 35 80 27 Z", BL)}
      ${ceye(90, 22, 4.4)}${L("M84.6 15.6 Q90 13 95 16", c.line, 1.8)}</g></g>`); },

  // Kiwi — a round furry ball with no visible wings, strong feet, whiskers and a very long probing bill
  kiwi: (c) => { const D = deepen(c.shade, 0.2); return `
    ${floorShadow(54, 109, 40)}
    ${L("M42 90 L38 100 L44 106 M62 90 L66 100 L62 106", "#7a5440", 8.4)}${L("M42 90 L38 100 L44 106 M62 90 L66 100 L62 106", "#d9a27e", 4.2)}${L("M44 106 L36 107 M44 106 L54 107 M62 106 L72 107", "#7a5440", 3.8)}
    <g class="tail-wag">${S("M20 62 L8 72 L14 75 L10 84 L20 84 L32 82 Z", c.shade, c.line)}</g>
    <g class="breathe">${B("M66 36 C46 24 20 34 13 58 C8 78 18 92 34 96 C50 100 68 98 78 88 C88 76 88 62 84 54", c.body, c.line, F("M12 66 C28 84 62 86 85 68 C84 78 82 84 77 89 C68 98 50 100 34 96 C18 92 9 82 12 66 Z", c.shade, 0.7))}
      ${L("M30 46 l-5 8 M42 42 l-4 9 M54 44 l-3 9 M24 62 l-4 8 M36 60 l-3 9 M48 60 l-3 9 M60 60 l-3 9 M71 62 l-3 8 M30 77 l-2 7 M42 78 l-2 8 M54 78 l-2 8 M66 76 l-2 7", D, 2)}</g>
    <g class="head-tilt">
      ${S("M88 38 C100 48 108 66 111 92 C106 92 105 88 103 84 C98 68 92 58 82 52 Z", BONE, "#7a6a4d", 2.2)}${L("M94 52 C100 62 104 74 107 86", "#7a6a4d", 1.4, 0.8)}
      ${B("M54 44 C50 26 60 14 75 15 C90 16 98 28 95 41 C93 52 86 54 82 62", c.body, c.line, F("M60 28 C64 20 74 18 84 22 C75 23 68 26 63 34 Z", tint(c.body, 0.4)) + L("M58 40 l-2 7 M66 44 l-2 8 M74 50 l-2 7", D, 2))}
      ${L("M92 34 L104 30 M93 38 L106 38 M88 50 L94 60", D, 1.5)}${E(c, 80, 32, 4.2)}</g>`; },

  // Roadrunner — flat-out sprint: body level, tail streaming, spiky crest, blue-and-red stripe behind the eye, dust puffs
  roadrunner: (c) => { const D = deepen(c.shade, 0.5); return `
    ${floorShadow(58, 108, 40)}<circle cx="16" cy="102" r="5" fill="#d9c7a3" opacity=".8"/><circle cx="24" cy="106" r="3.5" fill="#d9c7a3" opacity=".8"/><circle cx="10" cy="93" r="3" fill="#d9c7a3" opacity=".6"/>
    ${L("M50 78 L34 88 L24 98 M24 98 L16 94 M24 98 L22 90 M60 78 L78 88 L86 104 M86 104 L96 103 M86 104 L80 107", "#5d7488", 3.4)}
    <g class="tail-wag">${S("M34 60 L8 40 L8 48 L14 56 L10 60 L36 78 Z", c.shade, c.line)}${L("M32 66 L13 50 M34 71 L17 61", D, 1.7)}${L("M11 45 l3 3 M13 60 l4 2", WHT, 2.6)}</g>
    <g class="breathe">${B("M70 38 C54 48 34 50 26 62 C28 78 44 86 60 84 C76 82 88 68 90 52", c.body, c.line, F("M90 54 C88 68 76 82 60 84 C46 86 36 80 30 74 C52 78 72 70 78 50 Z", tint(c.body, 0.8)) + L("M80 58 l-1 6 M74 64 l-1 6 M84 64 l-2 5 M67 70 l-1 5 M77 72 l-2 5", D, 2.2))}
      ${S("M62 52 C70 56 70 66 62 71 C48 78 32 74 18 66 C32 58 48 48 62 52 Z", c.shade, c.line)}${L("M58 59 l-3 6 M50 60 l-4 7 M41 62 l-4 6 M33 65 l-3 4", WHT, 2.6)}</g>
    <g class="head-tilt">
      ${S("M92 26 L113 31 C113 34 110 36 107 35 L92 37 Z", HORN, "#23272e", 2)}
      ${B("M64 46 C62 40 62 36 63 32 L51 31 L62 25 L54 17 L67 19 L65 9 L76 15 C90 14 98 23 96 34 C95 44 90 48 90 56", c.body, c.line, L("M57 30 L66 30 M60 20 L69 24 M68 13 L74 20", D, 2) + F("M94 41 C86 42 80 48 78 58 L90 58 Z", tint(c.body, 0.8)) + L("M78 47 l-1 6 M85 46 l-1 6 M71 44 l-1 6", D, 2))}
      ${L("M68 34 L76 31", "#4f9fd8", 4)}${L("M64 36.5 L69 34.5", "#e0564d", 4)}${E(c, 84, 28, 4.2)}</g>`; },

  // Heron — hunched and patient in the reeds: neck folded in an S, dagger bill, black eyebrow plume, one leg raised
  heron: (c) => { const M = "#2f3640"; return `
    <ellipse cx="60" cy="105" rx="42" ry="7" fill="${SEA}" opacity=".5"/>${L("M50 105 q8 3 16 0 q8 -3 16 0", "#d8eef7", 1.8)}
    ${L("M100 106 C101 84 99 66 103 50 M107 106 C108 92 107 84 110 74", LEAFD, 2.6)}${L("M103 56 V44 M110 78 V70", "#7a5433", 6)}
    ${N("M50 78 V104", "#d9a65a", "#7d5a24", 2.2)}${N("M60 78 L72 86 L62 94", "#d9a65a", "#7d5a24", 2.2)}
    <g class="tail-wag">${S("M28 66 L9 86 L17 89 L38 84 Z", c.shade, c.line)}</g>
    <g class="breathe">${B("M56 38 C38 40 24 54 22 72 C32 86 56 88 68 76 C78 66 78 52 72 42", c.body, c.line, F("M76 50 C78 66 68 82 48 84 C58 76 66 64 66 46 Z", tint(c.body, 0.5)))}
      ${S("M44 46 C58 44 65 54 60 66 C50 78 32 84 14 86 C18 68 28 48 44 46 Z", c.shade, c.line)}${L("M52 70 C43 77 34 79 26 80 M52 61 C43 68 35 71 28 73 M38 55 q4 4 8 0", c.line, 1.5, 0.6)}${L("M66 73 L62 84 M71 69 L70 80", WHT, 2.6)}</g>
    <g class="head-tilt">
      ${L("M69 61 C82 62 86 50 76 42 C68 36 60 32 66 22", c.line, 15)}${L("M67 63 C82 63 86 50 76 42 C68 36 60 32 66 22", tint(c.body, 0.5), 10.2)}${L("M80 54 l0 .1 M83 48 l0 .1 M78 42 l0 .1 M72 38 l0 .1", M, 3)}
      ${S("M80 15 L113 25 L80 30 Z", GOLD, "#96700f", 2)}${L("M82 23 L109 25.5", "#96700f", 1.3)}
      ${B("M60 34 C54 22 60 10 72 10 C82 10 88 17 86 25 C84 31 78 33 74 36", WHT, c.line)}${S("M80 13 C70 12 60 16 54 22 C48 28 42 32 34 33 C44 38 56 34 62 27 C68 22 74 20 80 19 Z", M, M, 1.4)}
      <circle cx="76" cy="21.5" r="5.2" fill="${WHT}"/>${ceye(76, 21.5, 3.7)}</g>`; },

  // Egret — all plumes: gauzy breeding train fanned over the back, tall slim neck, yellow bill, black legs, golden feet
  egret: (c) => mirror(`<g transform="translate(1 2) scale(.96)">
    <ellipse cx="60" cy="106" rx="42" ry="6" fill="${SEA}" opacity=".5"/>${L("M20 106 q7 3 14 0 M82 107 q7 3 14 0", "#d8eef7", 1.8)}
    ${N("M56 76 L64 90 L60 103", "#3c424c", "#15181d", 2.2)}${N("M46 78 L42 91 L46 104", "#4b525d", "#15181d", 2.4)}${N("M60 104 L70 104 M60 104 L54 105 M46 105 L56 106 M46 105 L39 106", GOLD, BEAKL, 2)}
    <g class="tail-wag">${S("M44 46 C26 40 12 46 4.8 60 C10 58 13 58 16 59 C9 65 6 73 7 83 C12 77 16 74 20 74 C17 81 17 89 21 96 C28 84 40 78 52 72 Z", tint(c.body, 0.4), c.line, 2)}${L("M44 52 C32 50 22 53 16 59 M46 60 C36 60 26 66 20 74 M48 68 C38 72 28 80 23 88", c.shade, 1.8)}</g>
    <g class="breathe">${B("M74 40 C76 48 70 50 62 46 C46 42 30 52 24 68 C32 82 54 88 68 78 C82 70 92 56 86 40", c.body, c.line, F("M27 70 C46 78 70 70 84 48 L88 48 C88 62 80 71 68 78 C54 87 36 82 27 70 Z", c.shade, 0.55))}
      ${S("M66 54 C52 48 34 54 20 70 L29 71 L25 78 L36 77 L34 83 C50 85 68 78 71 66 C72 60 70 56 66 54 Z", tint(c.body, 0.25), c.line)}${L("M62 61 C52 61 42 66 34 72 M64 68 C56 74 48 77 40 78", c.shade, 2)}</g>
    <g class="head-tilt">
      ${S("M75 44 C80 38 70 32 69 24 C68 12 77 6 87 7.6 C96 9 100 15 98 21 C96 27 89 29 84 29 C82 33 90 38 88 48 C86 54 72 52 75 44 Z", c.body, c.line)}${F("M76.6 46 C82 38 72 32 71 25 C74 32 82 36 82 42 Q82 48 78 49 Z", c.shade, 0.7)}
      ${S("M72 16 C64 12 57 14 51 21 C58 21 64 24 70 27 Z", tint(c.body, 0.4), c.line, 2)}
      ${S("M96 12.6 L115 19 Q116 21 113.6 21.4 L95 24 Z", GOLD, "#96700f", 2)}${L("M96 19.4 L110 20", "#96700f", 1.3)}${F("M89 16 L97 14 L96.6 21 L90 22 Z", "#7fc5a0")}
      ${E(c, 86, 17.6, 3.9)}</g></g>`),

  // Ibis — sacred ibis pacing: bare slate head and neck, long sickle bill, black lacy tail plumes, slate legs
  ibis: (c) => { const M = "#2f3238", ML = "#6d7683"; return `
    ${floorShadow(56, 108, 34)}
    ${N("M52 78 L58 92 L70 105 M70 105 L80 106 M70 105 L66 107", "#4a505a", "#1c1f24", 2.2)}${N("M42 78 L34 92 L38 106 M38 106 L49 106 M38 106 L31 107", "#5b626d", "#1c1f24", 2.4)}
    <g class="tail-wag">${S("M28 62 C16 62 7 70 5 82 L13 79 L11 91 L21 85 L22 95 C32 90 42 82 48 74 Z", M, ML)}${L("M30 70 C22 72 16 76 13 80 M36 76 C30 80 25 84 22 88", ML, 1.8)}</g>
    <g class="head-tilt">
      ${S("M98 14 C112 17 119 36 109 64 Q107 67 106.6 63 C107 48 103 36 94 30 Z", M, ML, 2)}${L("M100 21 C109 27 112 40 109 54", ML, 1.4)}
      ${S("M66 60 C68 50 74 42 76 34 C70 18 78 8 89 9 C99 10 104 18 102 25 C100 32 94 35 88 35 C86 44 84 56 78 64 Z", M, ML)}${L("M79 38 C78 42 76 46 74 49 M81 14 Q86 11.6 91 13", ML, 1.8)}
      <circle cx="90" cy="21" r="5.8" fill="${tint(c.body, 0.6)}"/>${ceye(90, 21, 4.1)}</g>
    <g class="breathe">${B("M76 50 C62 42 40 44 26 56 C22 62 20 68 20 74 C32 84 52 88 66 80 C80 72 85 60 76 50 Z", c.body, c.line, F("M24 74 C44 80 68 74 80 54 L81 55 C81 66 76 74 66 80 C52 87 34 83 24 74 Z", c.shade, 0.7))}
      ${S("M64 50 C48 46 30 56 14 70 L23 71 L18 77 L29 76 L26 81 C44 84 66 76 70 62 C71 56 69 52 64 50 Z", tint(c.body, 0.25), c.line)}${L("M60 58 C48 58 36 64 27 70 M62 66 C52 70 42 73 32 75 M54 52 q-2 4 -7 5", c.shade, 2)}</g>`; },

  // Stork — on its chimney nest, one leg tucked up: long straight red bill, full white throat, black flight feathers
  stork: (c) => { const M = "#2c2f38"; return `
    ${N("M50 74 V96", RED, "#8f2d28", 2.6)}${N("M60 74 L72 80 L58 86", RED, "#8f2d28", 2.6)}
    ${S("M36 104 H78 L80 114 H34 Z", "#a8604a", "#5f3226", 2)}${L("M56 105 V113 M44 109 H70", "#5f3226", 1.4)}
    ${S("M12 91 C24 98 90 98 104 89 L97 100 Q92 107 80 107 H36 Q24 107 19 101 Z", WOOD, BARK)}${L("M10 95 L30 91 L46 101 L62 93 L78 103 L106 91 M22 101 L40 95 M56 104 L74 95 M88 101 L98 95", BARK, 1.8)}
    <g class="tail-wag">${S("M32 62 L8 70 L5 80 L14 82 L34 80 Z", M, "#6d7683", 2)}</g>
    <g class="breathe">${B("M68 32 C70 40 66 46 58 46 C42 44 28 52 20 68 C32 82 56 86 70 76 C84 66 90 48 88 32", c.body, c.line, F("M66 78 C72 66 72 54 70 40 L88 36 C90 50 84 66 70 76 Z", tint(c.body, 0.6)))}
      ${L("M74 48 l3 6 M81 46 l1 7 M74 60 l3 5 M81 58 l0 6", c.shade, 2)}
      ${S("M60 50 C46 46 28 54 6 78 L18 78 L16 85 L28 82 L30 87 L40 82 C54 80 66 72 67 60 C67 54 64 51 60 50 Z", M, "#6d7683", 2)}${S("M60 50 C46 46 28 54 14 70 Q22 71 26 68 Q29 75 36 70 Q42 76 48 70 Q56 74 66 64 C68 56 65 51 60 50 Z", tint(c.body, 0.25), c.line)}${L("M24 77 L34 74 M32 82 L44 76 M52 55 q-3 4 -8 5 M60 58 q-4 5 -9 5", "#8a929e", 1.6)}</g>
    <g class="head-tilt">
      ${S("M89 13 L115 28 Q116 30.6 113 30.6 L88 29 Z", RED, "#8f2d28", 2)}${L("M91 23.6 L110 28.6", "#8f2d28", 1.5)}
      ${B("M68 36 C62 20 68 7 81 7 C92 7 97 15 95 23 C93 31 87 32 88 38", c.body, c.line, F("M80 19 L96 15 L95 25 L84 25 Z", M))}${L("M71 34 C68 28 68 22 70 17", tint(c.body, 0.6), 2.2)}
      ${E(c, 82, 19, 4)}</g>`; },

  // Shoebill — the marsh statue: giant clog-shaped bill with a hooked tip, tiny back crest, level stare, a lily pad
  shoebill: (c) => { const D = deepen(c.shade, 0.4); return `
    <ellipse cx="58" cy="105" rx="46" ry="7.5" fill="${SEA}" opacity=".5"/>${S("M84 104 C84 98 108 98 109 104 C109 109 98 110 94 109 L97 104 L90 109 C86 108 84 106 84 104 Z", LEAF, LEAFD, 1.8)}
    ${N("M46 86 V104", "#59606b", "#2f343c", 2.8)}${N("M62 86 V104", "#59606b", "#2f343c", 2.8)}
    <g class="tail-wag">${S("M26 74 L11 92 L18 96 L38 92 Z", c.shade, c.line)}</g>
    <g class="breathe">${B("M46 42 C28 50 18 66 22 82 C34 94 60 94 71 82 C80 70 78 56 72 46", c.body, c.line, F("M77 58 C78 74 66 90 46 91 C58 82 68 70 68 50 Z", tint(c.body, 0.4)) + L("M66 62 l-2 8 M72 62 l-1 8 M60 74 l-3 6 M67 75 l-2 6", c.shade, 2))}
      ${S("M40 50 C54 50 60 60 55 73 C46 86 30 92 13 95 C14 76 24 50 40 50 Z", c.shade, c.line)}${L("M47 77 C39 85 31 87 24 88 M47 68 C39 76 31 79 25 80 M33 60 q4 4 8 0", D, 1.7)}</g>
    <g class="head-tilt">
      ${S("M42 26 C36 18 30 16 24 16 C28 20 29 23 28 26 C33 26 37 30 40 34 Z", c.shade, c.line, 2.2)}
      ${S("M66 44 C80 40 98 44 106 52 C104 62 88 68 74 64 C66 60 62 52 66 44 Z", "#cdaa68", "#7b5d28", 2.3)}
      ${S("M64 24 C82 16 104 26 111 42 C113 50 112 57 107 60 C105 55 104 52 100 51 C88 48 76 50 62 54 C56 44 56 32 64 24 Z", "#e5c88c", "#7b5d28", 2.4)}${L("M70 30 C82 26 96 32 104 42", "#f7e6c0", 2.8)}${L("M78 40 l6 2 M90 44 l5 2 M72 45 l4 -1", "#a98544", 2.2)}
      ${B("M40 50 C32 28 42 13 56 13 C68 13 75 21 73 33 C71 42 68 46 72 54", c.body, c.line, F("M44 24 C49 16 58 14 66 18 C58 19 52 22 48 30 Z", tint(c.body, 0.4)))}
      <circle cx="61" cy="30" r="7" fill="#f2dd7e"/>${ceye(61, 30, 4.4)}${L("M52 22 C58 20 64 21 70 25", D, 2.8)}</g>`; },

  // Crane — the dance step: one long leg lifted, bill to the sky, black throat, red crown, the drooping bustle of plumes behind
  crane: (c) => { const M = "#2c2f38", ML = "#6d7683"; return `
    ${floorShadow(54, 108, 32)}
    ${N("M58 74 L78 78 L72 92 M72 92 L79 95 M72 92 L70 97", "#4a505a", "#15181d", 2.4)}${N("M48 76 L44 91 L49 106 M49 106 L59 106 M49 106 L42 107", "#59606b", "#15181d", 2.4)}
    <g class="tail-wag">${S("M44 50 C26 44 11 52 6 68 C10 66 13 66 16 67 C9 74 7 84 10 95 C14 88 18 84 22 83 C21 90 23 97 28 102 C32 90 42 82 54 74 Z", M, ML, 2)}${L("M40 56 C30 56 22 60 16 67 M42 64 C34 68 26 75 22 83 M46 71 C38 78 32 86 29 94", ML, 1.8)}</g>
    <g class="head-tilt">
      ${S("M62 54 C70 44 68 34 66 24 C64 12 74 5 84 8 C92 10 95 18 92 24 C89 30 84 30 82 34 C80 42 82 52 76 62 Z", M, ML, 2)}
      ${S("M88 8.6 L112 5 Q114.6 6 112.6 8 L93 21 Z", "#c9b678", "#6f5f2c", 2)}${L("M94 13.6 L107 8.8", "#6f5f2c", 1.3)}
      ${S("M66 24 C64 12 74 5 84 8 C92 10 95 18 92 23 C84 22 80 26 74 34 C69 32 67 29 66 24 Z", tint(c.body, 0.72), c.line)}${F("M69 13 C73 7 80 6.6 86 10 L89 13 C82 12 76 13 70 18 Z", RED)}
      ${E(c, 82, 17.6, 3.6)}</g>
    <g class="breathe">${B("M75 47 C60 40 36 48 26 66 C36 80 56 84 70 74 C83 64 84 54 75 47 Z", c.body, c.line, F("M29 68 C48 74 70 66 80 46 L80 52 C81 60 80 67 70 74 C56 83 40 79 29 68 Z", c.shade, 0.8))}
      ${S("M62 52 C46 46 30 54 18 70 L28 70 L25 77 L36 75 L36 81 C52 82 66 74 69 63 C70 56 67 53 62 52 Z", tint(c.body, 0.3), c.line)}${L("M58 59 C48 60 40 64 32 70 M61 66 C54 72 46 75 40 76", c.shade, 2)}</g>`; },

  // Spoonbill — sweeping the shallows: long flat bill with the round spoon end, shaggy nape plume, rosy legs
  spoonbill: (c) => { const P = "#c9ced6", PL = "#596270"; return `
    <ellipse cx="60" cy="106" rx="50" ry="7" fill="${SEA}" opacity=".5"/>${L("M12 106 q7 3 14 0 M56 109 q7 3 14 0 M90 103 q7 -3 14 0", "#d8eef7", 1.8)}
    ${N("M52 80 L60 92 L56 105", "#b5525a", "#6e2830", 2.4)}${N("M40 80 L34 92 L38 105 M38 105 L48 106 M38 105 L32 106 M56 105 L66 106", "#c9636a", "#6e2830", 2.4)}
    <g class="tail-wag">${S("M30 62 L6 72 L5 82 L15 83 L38 80 Z", c.shade, c.line)}${L("M12 78 L28 72", c.line, 1.6, 0.6)}</g>
    <g class="breathe">${B("M58 24 C54 38 58 44 50 46 C34 48 22 58 18 72 C28 86 52 90 66 80 C82 70 84 50 80 34", c.body, c.line, F("M21 74 C42 80 64 72 72 40 L81 40 C84 54 80 70 66 80 C52 89 32 86 21 74 Z", tint(c.body, 0.45)))}
      ${S("M56 54 C42 50 24 58 10 76 L20 77 L17 84 L28 82 L28 88 C46 88 62 80 65 68 C66 60 62 56 56 54 Z", c.shade, c.line)}${L("M54 62 C42 63 32 70 24 77 M57 70 C48 77 40 81 32 82 M48 56 q-2 4 -7 5", tint(c.body, 0.4), 2)}</g>
    <g class="head-tilt">
      ${S("M60 14 C50 10 41 14 37 23 L45 22 L39 32 L49 29 L47 38 C54 37 60 32 64 26 Z", tint(c.body, 0.45), c.line, 2)}${L("M58 18 L45 22 M59 24 L49 29", c.line, 1.4, 0.7)}
      ${S("M80 16 C90 24 94 40 97 56 C108 58 116 70 113 83 C110 94 98 96 92 87 C87 78 88 66 89 58 C86 44 82 38 72 34 Z", P, PL, 2.2)}${L("M83 26 C89 36 92 48 94 60 M94 68 C93 77 96 85 102 87", PL, 1.6)}${L("M106 66 Q109 72 107 78", "#ffffff", 2.4, 0.8)}
      ${B("M58 30 C54 14 62 5 73 6 C85 7 91 16 88 26 C86 33 80 34 80 40", c.body, c.line, F("M76 26 C82 27 86 24 88.6 20 C89 30 82 34 78 36 C74 34 73 28 76 26 Z", GOLD))}
      ${E(c, 75, 18, 4.3)}</g>`; },

  // Pheasant — copper cock: scarlet eye wattle, green hood and white collar, scalloped back, endless barred tail
  pheasant: (c) => { const D = deepen(c.shade, 0.5), G = "#2a6b5c"; return mirror(`
    ${floorShadow(66, 108, 32)}
    <g class="tail-wag">${S("M44 58 C28 56 14 44 7 26 C8 48 18 74 46 80 Z", c.shade, c.line)}${L("M14 41 L10 46 M20 48 L15 56 M27 53 L22 64 M34 57 L30 70", D, 2.3)}</g>
    ${L("M58 84 L56 105 M56 105 h9 M56 105 l-6 2 M74 84 L77 105 M77 105 h9 M77 105 l-6 2 M57 97 l-5 -1", "#8a8f98", 3.2)}
    <g class="breathe">${B("M70 44 C54 50 38 52 32 66 C36 84 56 92 74 88 C90 84 98 68 92 48", c.body, c.line, F("M94 58 C96 78 78 92 56 87 C72 82 84 68 84 50 Z", "#b5552c") + L("M84 66 q3 3 6 0 M78 74 q3 3 6 0 M70 81 q3 3 6 0 M86 58 q3 3 6 0", D, 2))}
      ${S("M62 56 C74 58 78 68 70 76 C58 84 38 80 24 70 C36 66 48 54 62 56 Z", c.shade, c.line)}${L("M60 62 q-4 3 0 7 M52 64 q-4 3 0 7 M44 67 q-3 3 0 6 M66 66 q-3 3 0 6", GOLD, 2.2)}</g>
    <g class="head-tilt">
      ${S("M90 24 C99 23 105 28 107 35 C101 36 96 36 90 36 Z", BONE, "#7a6a4d", 2)}
      ${B("M66 52 C68 42 62 38 64 28 L55 21 L66 20 C70 12 82 9 90 16 C97 23 95 34 91 40 C89 46 92 48 93 54", G, "#123d33", F("M65 43 L66 52 C74 59 86 59 93 54 L91 42 C84 48 72 48 65 43 Z", WHT) + F("M68 22 C72 16 80 14 87 17 C80 18 74 20 70 27 Z", "#5fb59c"))}
      ${S("M74 28 C75 19 90 18 92 27 C93 37 86 42 81 38 C76 37 73 34 74 28 Z", "#d8323f", "#8c1f28", 1.8)}${ceye(82, 27.5, 3.9)}</g>`); },

  // Hoatzin — punk crest and blue face with a red eye, fanned pale-tipped tail, on a leafy river branch
  hoatzin: (c) => { const O = "#c9763a"; return `
    <g class="tail-wag">${S("M36 74 L9 86 L8 96 L14 105 L24 110 L36 109 L52 90 Z", c.shade, c.line)}${F("M12 86 L9 95 L14.5 104 L24 109 L34 108 L36 101 L26 101 L18 94 L19 84 Z", "#f0dfae")}${L("M38 82 L14 96 M42 88 L25 106", c.line, 1.4, 0.6)}</g>
    ${tube("M34 102 C60 97 86 105 108 99", WOOD, BARK, 6)}${leaf(92, 99, -44)}${leaf(97, 104, 24)}
    <g class="breathe">${B("M52 44 C40 54 32 70 38 84 C48 96 68 96 78 85 C88 72 88 58 82 46", c.body, c.line, F("M86 56 C90 72 80 92 56 94 C48 93 44 90 41 87 C58 86 72 74 74 50 Z", "#f0cf96"))}
      ${S("M48 54 C62 52 70 62 66 74 C58 86 42 92 26 95 C28 78 34 58 48 54 Z", c.shade, c.line)}${F("M64 78 C56 87 42 91 28 94 C29 89 30 85 31 82 C44 84 56 80 66 70 Z", O)}${L("M40 64 l4 5 M48 61 l4 5 M38 73 l4 4 M47 70 l4 4", "#f0dfae", 2.2)}${L("M48 54 C62 52 70 62 66 74 C58 86 42 92 26 95 C28 78 34 58 48 54 Z", c.line, 2.4)}</g>
    ${toes(56, 98, "#6d737c")}${toes(69, 99, "#6d737c")}
    <g class="head-tilt">
      ${S("M56 32 L36 28 L52 24 L38 14 L57 18 L52 7.5 L66 14 L68 6.5 L76 15 L82 9 L84 21 L70 34 Z", O, c.line, 2.2)}${L("M46 26 L58 28 M47 18 L60 23 M58 13 L66 20", tint(O, 0.5), 1.7)}
      ${B("M50 56 C52 46 50 40 53 32 C57 20 70 15 80 19 C91 23 94 33 89 41 C84 47 84 50 85 58", O, c.line, F("M66 22 C76 16 90 22 92 32 C90 42 80 46 72 42 C64 38 62 28 66 22 Z", "#5aa7d6"))}
      ${S("M88 28 C97 28 102 34 102 41 C96 42 91 42 86 40 Z", HORN, "#23272e", 2)}
      <circle cx="77" cy="31" r="6" fill="#e0564d"/>${ceye(77, 31, 4.2)}${L("M71 24 l-2 -3 M76 23 l0 -3 M81 24 l2 -3", "#23272e", 1.7)}</g>`; },

  // Kookaburra — mid-laugh on a gum branch: heavy two-tone bill wide open, dark eye stripe, blue-flecked wing, barred tail
  kookaburra: (c) => { const D = deepen(c.shade, 0.3); return `
    <g class="tail-wag">${S("M36 78 L18 108 L28 112 L38 111 L52 92 Z", c.shade, c.line)}${L("M34 88 L44 95 M29 96 L40 103 M24 103 L34 109", D, 2.6)}</g>
    ${tube("M12 100 C44 104 76 95 108 101", "#b9a58c", "#6d5a45", 6)}${S("M90 98 C96 84 106 80 113 80 C112 90 104 98 94 101 Z", LEAF, LEAFD, 1.8)}
    <g class="breathe">${B("M42 44 C30 56 26 72 34 84 C44 96 64 96 75 85 C85 73 86 58 80 46", WHT, c.line, F("M40 44 C28 56 24 74 34 86 C44 80 52 66 52 44 Z", c.body) + L("M70 66 q3 3 6 0 M66 75 q3 3 6 0 M60 84 q3 3 6 0", "#d9cdb8", 2))}
      ${S("M38 52 C53 50 61 60 57 72 C50 86 34 93 20 97 C20 80 25 56 38 52 Z", c.shade, c.line)}${L("M42 62 l6 1 M36 68 l6 1 M46 69 l5 1 M39 75 l6 1", "#5fb0dc", 3.2)}${L("M48 80 C41 86 34 89 28 90", D, 1.6)}</g>
    ${toes(52, 97)}${toes(65, 96)}
    <g class="head-tilt">
      ${S("M74 34 L98 36 L74 52 Z", "#c94f4a", "#7a2f2c", 1.8)}${S("M72 45 L104 44 C101 54 86 60 72 56 Z", BONE, "#7a6a4d", 2.2)}
      ${S("M74 22 C88 20 100 18 112 12 C113 26 98 37 76 40 Z", HORN, "#23272e", 2.3)}${L("M82 25 C92 24 100 22 107 18", "#8a929e", 2)}
      ${B("M38 54 C32 32 42 12 60 12 C74 12 82 21 82 34 C82 44 79 48 82 56", WHT, c.line, F("M42 28 C46 16 56 12 66 13 C74 15 78 19 80 23 C68 20 54 20 42 30 Z", c.body) + F("M38 40 C46 32 60 30 82 32 L80 39 C64 40 50 44 40 52 Z", c.body))}
      ${E(c, 66, 31, 4.6)}</g>`; },
};

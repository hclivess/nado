// birds.js — BESPOKE hand-drawn SVG art for BIRDS (NADO Pets).
// Each entry is an original drawing of ONE species in its own typical pose and place.
// Contract: inner markup of <svg viewBox="0 0 120 120">, all paint within x,y ∈ [6,114].
// House style: continuous silhouettes (the head is an OPEN path, so no line crosses the neck), markings painted under
// the outline, glossy eyes with a pale ring that also reads on dark coats.
// Coat from `c`: c.body fill / c.shade accent / c.line outline; fixed colours only for beaks, legs and true markings.
import { ceye, floorShadow, belly, tint, deepen, tube, mirror } from "../pets-draw.js";

const BEAK = "#f2a03b", BEAKD = "#d97b2c", BEAKL = "#8f4f17";   // orange bill: fill, shading, outline
const GOLD = "#f2c94c", GOLDL = "#96700f";                      // raptor bill, cere and talons
const BONE = "#e9dcc3";   // pale bill
const HORN = "#4a515c";   // slate / black bill
const LEG = "#d98f45";    // perching legs
const WHT = "#fbf6ee";    // white plumage
const RED = "#e0564d";    // true red marks
const ROBIN = "#e8743b";  // robin's breast
const SKIN = "#e8bba6", SKINL = "#a06f5c";   // ostrich neck and legs
const WOOD = "#8a6a4c", BARK = "#54402f", LEAF = "#6fa35a", LEAFD = "#3f6b35", ROCK = "#8d949c", ROCKD = "#565d66", SEA = "#6fb7d9";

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
// a raptor's or a webbed foot, outlined
const talon = (x, y) => S(`M${x - 3} ${y - 8} L${x + 3} ${y - 8} L${x + 4} ${y - 2} L${x + 10} ${y + 2} L${x + 4} ${y + 3} L${x} ${y + 5} L${x - 3} ${y + 3} L${x - 9} ${y + 2} L${x - 4} ${y - 2} Z`, GOLD, GOLDL, 1.8);
const web = (x, y, f = BEAK, l = BEAKL) => S(`M${x - 3} ${y - 7} L${x + 3} ${y - 7} L${x + 11} ${y + 1} L${x + 5} ${y + 1} L${x + 1} ${y + 3} L${x - 3} ${y + 1} L${x - 7} ${y + 1} Z`, f, l, 1.8);
const leaf = (x, y, a) => `<g transform="translate(${x} ${y}) rotate(${a})">${S("M0 0 C3 -6 11 -6 15 0 C11 5 3 5 0 0 Z", LEAF, LEAFD, 1.6)}${L("M2 0 H11", LEAFD, 1.1)}</g>`;

export const ART_BIRDS = {
  // Bald Eagle — broad-shouldered on a crag: white head and tail, heavy hooked yellow bill, feathered thighs, big talons
  baldeagle: (c) => { const D = deepen(c.shade, 0.4); return `
    <g class="tail-wag">${S("M34 82 L14 104 L20 111 L30 112 L52 94 Z", WHT, c.line)}${L("M36 90 L22 107 M42 93 L30 109", "#c9c2b4", 1.6)}</g>
    ${S("M36 113 L42 100 L58 96 L84 97 L98 104 L104 113 Z", ROCK, ROCKD)}${L("M52 104 l8 3 M78 102 l-5 6 l8 2", ROCKD, 1.6)}
    ${talon(58, 97)}${talon(78, 97)}
    <g class="breathe">${S("M46 74 C44 86 48 94 56 95 C64 94 68 86 68 76 Z M66 74 C66 86 70 94 78 94 C86 92 88 82 86 70 Z", c.shade, c.line)}
      ${B("M48 38 C34 48 24 70 30 86 C44 92 68 90 80 78 C92 66 94 52 88 38", c.body, c.line, L("M66 56 q4 5 8 0 q4 5 8 0 M62 66 q4 5 8 0 q4 5 8 0 M60 76 q4 5 8 0", D, 2, 0.6))}
      ${S("M44 48 C60 46 68 58 64 74 C56 90 36 98 20 100 C20 82 26 54 44 48 Z", c.shade, c.line)}${L("M58 76 C48 86 38 91 30 93 M58 66 C48 76 38 82 32 84 M36 62 q5 4 9 0 M44 56 q5 4 9 0", D, 1.7, 0.8)}</g>
    <g class="head-tilt">
      ${B("M42 56 C46 52 45 48 43 46 C47 44 47 40 46 37 C46 20 58 10 73 10 C86 10 94 17 95 28 C96 36 90 42 90 52 L84 56 L78 52 L71 58 L63 53 L55 59 L50 54 Z", WHT, c.line, F("M46 38 C50 46 58 50 64 50 L55 58 L43 55 L46 50 Z", "#ded7c8"))}
      ${S("M86 20 C102 15 113 26 109 45 C106 40 102 38 97 39 C91 40 86 37 84 32 Z", GOLD, GOLDL, 2.2)}${L("M85 32 C91 34 96 33 100 30", GOLDL, 1.6)}<circle cx="93" cy="25" r="1.4" fill="${GOLDL}"/>
      ${E(c, 77, 28, 4.2)}${L("M68 21 C74 20 80 21 85 24", "#6b6459", 3)}</g>`; },

  // Hawk — soaring red-tail: broad fingered wings spread, banded belly, fanned rusty tail, small hooked bill
  hawk: (c) => { const D = deepen(c.shade, 0.4), U = belly(c), wing = `${S("M50 44 C44 30 34 18 24 14 C18 11 10 8 6 10 C7 15 11 19 14 20 C9 20 6 22 5 26 C8 30 12 31 15 31 C10 33 8 36 8 40 C12 43 16 42 19 41 C15 45 14 49 15 53 C19 54 23 52 25 50 C23 55 24 60 26 63 C30 62 33 60 34 57 C34 63 37 68 40 70 C46 70 52 66 56 62 Z", U, c.line)}${F("M50 44 C44 30 34 18 24 14.6 C20 20 22 30 29 37 C35 46 44 56 54 60 Z", c.body)}${L("M14 20 L24 24 M15 31 L25 31 M19 41 L28 38 M25 50 L32 45 M34 57 L39 52", c.line, 1.5)}${L("M10 13 l3 -2 M9 27 l2 -4 M12 40 l0 -5 M19 51 l-1 -5 M29 60 l-1 -5 M40 66 l-1 -5", D, 2)}${L("M30 24 q-1 5 3 7 M37 31 q-1 5 3 7 M43 41 q-1 5 4 6 M33 33 q0 5 4 7", D, 1.7, 0.7)}`; return `
    <g class="tail-wag">${S("M50 80 L33 104 C37 109 42 110 45 109 C50 113 55 113 60 111.6 C65 113 70 113 75 109 C78 110 83 109 87 104 L70 80 Z", "#c4643c", c.line)}${L("M38 101 C52 107 68 107 82 101", D, 3)}${L("M54 86 L45 108 M60 88 V110 M66 86 L75 108", c.line, 1.4, 0.6)}</g>
    <g class="breathe">${wing}${mirror(wing)}
      ${B("M46 46 C40 60 44 80 60 92 C76 80 80 60 74 46 Z", U, c.line, F("M46 42 C44 50 44 56 45 62 C50 54 55 56 60 61 C65 56 70 54 75 62 C76 54 76 50 74 42 Z", c.body) + L("M50 68 l2.6 5 M56 67 l1.6 5.6 M64 67 l-1.6 5.6 M70 68 l-2.6 5 M55 77 l1.6 4.6 M65 77 l-1.6 4.6", D, 2.4))}
      ${mirror(S("M45 74 C40 82 43 90 50 92 C56 90 58 82 56 76 Z", c.body, c.line, 2.2) + L("M47 81 l2 4 M52 80 l1 4", D, 1.8) + talon(50, 98))}${S("M45 74 C40 82 43 90 50 92 C56 90 58 82 56 76 Z", c.body, c.line, 2.2)}${L("M47 81 l2 4 M52 80 l1 4", D, 1.8)}${talon(50, 98)}</g>
    <g class="head-tilt">
      ${B("M43 52 C39 34 42 13 60 12 C78 12 82 32 77 52 L71 49 L66 56 L60 50 L54 56 L49 49 Z", c.body, c.line, F("M54 13 C64 11 74 16 77 26 C70 22 60 20 50 22 Z", tint(c.body, 0.3)) + L("M50 42 q3 3 6 0 M58 44 q3 3 6 0", D, 1.7, 0.7))}
      ${S("M74 23 C84 21 91 28 89 41 C86 38 82 37 78 38 C74 38 72 35 72 32 Z", HORN, c.line, 2)}${S("M72 24 C76 22 80 23 81 25 C80 29 76 32 72 32 Z", GOLD, GOLDL, 1.5)}
      ${E(c, 64, 30, 4.4)}${L("M54 22 C61 21 66 23 72 27", D, 3)}</g>`; },

  // Falcon — peregrine in profile, bolt upright: dark hood with the moustache mark, white cheek, barred chest, scythe wings
  falcon: (c) => { const D = deepen(c.shade, 0.5); return `
    <g class="tail-wag">${S("M40 80 L24 108 L30 112 L42 111 L56 90 Z", c.shade, c.line)}${L("M37 92 L48 98 M33 99 L44 105", D, 2)}</g>
    ${S("M40 113 L46 102 L62 98 L88 99 L102 106 L106 113 Z", ROCK, ROCKD)}${L("M56 105 l8 3 M84 103 l-4 6", ROCKD, 1.6)}
    ${talon(62, 98)}${talon(80, 98)}
    <g class="breathe">${S("M50 78 C48 90 52 96 60 96 C68 95 72 86 70 76 Z M70 78 C70 90 74 96 81 95 C89 92 90 82 86 70 Z", tint(c.body, 0.6), c.line)}${L("M55 86 h5 M76 86 h5 M57 91 h4 M78 91 h4", D, 1.8)}
      ${B("M52 38 C40 48 32 68 38 84 C50 92 70 92 80 82 C92 68 94 52 88 38", c.body, c.line, F("M89 40 C92 58 90 70 79 82 C70 90 56 90 48 88 C62 78 66 58 64 40 Z", WHT) + L("M73 58 h4 M81 57 h4 M70 65 h4 M78 64 h4 M69 72 h4 M77 71 h4 M67 79 h4 M74 78 h3", D, 2.2))}
      ${S("M50 46 C64 46 70 58 65 72 C56 90 36 102 12 109 C20 90 30 52 50 46 Z", c.shade, c.line)}${L("M58 72 C48 86 38 94 26 100 M56 62 C46 76 38 84 30 90 M48 54 q4 4 8 1 M43 61 q4 4 8 1", D, 1.7, 0.8)}</g>
    <g class="head-tilt">
      ${B("M49 50 C44 26 56 9 73 9 C88 9 97 20 95 34 C94 44 91 48 91 56", WHT, c.line, F("M49 50 C44 26 56 9 73 9 C89 9 97 20 95 32 C90 34 87 35 85 38 C86 45 84 51 79 54 C75 50 74 43 74 38 C68 38 64 42 64 52 L49 50 Z", c.body) + F("M58 18 C65 11 78 11 87 17 C77 16 67 19 61 25 Z", tint(c.body, 0.4)))}
      ${S("M91 25 C101 22 109 29 107 42 C103 38 99 37 95 38 C91 38 89 34 89 31 Z", HORN, "#23272e", 2)}${S("M90 26 C94 24 98 25 99 27 C98 31 94 33 90 33 Z", GOLD, GOLDL, 1.5)}
      <circle cx="79" cy="28" r="6.2" fill="${GOLD}"/>${ceye(79, 28, 4.5)}${L("M71 20 C77 19 82 20 87 23", D, 2.8)}</g>`; },

  // Snowy Owl — a soft white bell on a snow drift: small ears lost in down, golden eyes, dark flecks, feathered feet
  snowyowl: (c) => { const D = deepen(c.shade, 0.5), fl = (a) => L(a.map(([x, y]) => `M${x} ${y}q3 3.4 6 0`).join(""), D, 2, 0.8); return `
    ${S("M7 112 C12 98 30 99 40 100 C56 95 84 96 94 101 C104 100 111 104 113 112 Z", "#e6edf4", "#9fb2c4")}
    <g class="breathe">${B("M38 42 C22 54 20 84 32 102 C48 108 72 108 88 102 C100 84 98 54 82 42 Z", c.body, c.line,
      F("M44 58 C38 76 42 94 50 104 H70 C78 94 82 76 76 58 Z", tint(c.body, 0.6)) + fl([[48, 72], [57, 69], [66, 72], [52, 80], [62, 80], [47, 88], [57, 89], [67, 88]]))}
      ${S("M35 52 C20 62 18 88 28 104 C38 98 44 80 42 62 Z", c.shade, c.line)}${S("M85 52 C100 62 102 88 92 104 C82 98 76 80 78 62 Z", c.shade, c.line)}${fl([[27, 72], [33, 78], [26, 84], [32, 90], [81, 78], [87, 72], [82, 90], [88, 84]])}
      ${S("M44 100 C44 95 56 95 57 101 C58 107 43 107 44 100 Z M63 101 C64 95 76 95 76 100 C77 107 62 107 63 101 Z", tint(c.body, 0.5), c.line, 2)}${L("M48 105 v3 M53 105 v3 M67 105 v3 M72 105 v3", HORN, 2)}</g>
    <g class="head-tilt">${B("M30 44 C26 22 40 8 60 8 C80 8 94 22 90 44 C86 62 74 68 60 68 C46 68 34 62 30 44 Z", c.body, c.line,
      F("M59 60 C40 62 34 48 37 36 C40 26 54 24 60 33 C66 24 80 26 83 36 C86 48 80 62 61 60 Z", tint(c.body, 0.8)) + fl([[45, 16], [54, 13], [63, 14], [71, 18], [50, 21], [62, 21]]))}
      ${L("M44 27 C50 26 55 28 59 33 M76 27 C70 26 65 28 61 33", D, 2, 0.6)}
      <circle cx="47" cy="40" r="8" fill="${GOLD}" stroke="${D}" stroke-width="1.6"/><circle cx="73" cy="40" r="8" fill="${GOLD}" stroke="${D}" stroke-width="1.6"/>${ceye(47, 40, 4.8)}${ceye(73, 40, 4.8)}
      ${S("M56 45 C58 42 62 42 64 45 C64 50 62 53 60 55 C58 53 56 50 56 45 Z", HORN, "#2b3037", 1.6)}</g>`; },

  // Eclectus Parrot — stocky and silky: candy-corn bill, coloured shoulder and wing edge, square tail; nibbles a berry
  parrot: (c) => { const D = deepen(c.shade, 0.3); return `
    <g class="tail-wag">${S("M40 80 L30 112 L48 113 L60 90 Z", D, c.line)}${L("M34 109 L48 110", GOLD, 2.6)}${L("M46 90 L40 106", c.line, 1.4, 0.6)}</g>
    ${tube("M12 101 C40 98 80 104 108 99", WOOD, BARK, 6)}
    <g class="breathe">${S("M50 84 C50 92 54 97 60 97 C66 97 68 90 68 84 Z", c.shade, c.line)}
      ${B("M50 36 C36 48 30 68 36 84 C46 96 68 96 80 84 C94 70 96 52 88 40", c.body, c.line, F("M88 48 C92 62 84 78 70 88 C62 92 54 92 50 90 C68 82 78 68 78 50 Z", tint(c.body, 0.3)))}
      ${S("M46 46 C62 43 72 56 68 72 C60 86 44 94 30 98 C28 78 32 52 46 46 Z", c.shade, c.line)}${F("M54 48 C64 50 69 58 68 68 C62 62 56 56 54 48 Z", RED)}${L("M62 78 C52 86 43 90 36 92", "#3f7fd0", 3.4)}${L("M60 70 C52 77 44 82 37 84 M42 60 q5 4 9 0 M40 69 q5 4 9 0", D, 1.6)}</g>
    ${toes(58, 98)}
    ${S("M72 82 C80 80 88 74 92 66 L98 68 C96 78 86 88 76 90 Z", c.shade, c.line)}<circle cx="99" cy="60" r="6" fill="${RED}" stroke="#8c2b2b" stroke-width="1.8"/>${L("M93 66 L92 59 M97 68 L100 63 M95 67 L96 61", "#6d737c", 2.4)}
    <g class="head-tilt">
      ${S("M84 42 C92 42 96 46 94 52 C88 54 82 50 80 45 Z", GOLD, BEAKL, 1.8)}
      ${B("M47 46 C42 24 56 10 72 10 C88 10 97 22 94 38 C92 46 89 50 88 58", c.body, c.line, F("M54 20 C62 12 78 11 88 20 C78 18 66 20 58 28 Z", tint(c.body, 0.4)))}
      ${S("M84 20 C100 16 112 28 108 46 C104 52 100 52 98 48 C94 44 86 44 82 40 C80 32 80 26 84 20 Z", BEAK, BEAKL, 2.2)}${F("M101 24 C109 29 110 38 107 46 C104 50 101 50 100 47 C104 40 104 32 101 24 Z", GOLD)}
      ${E(c, 74, 29, 4.4)}</g>`; },

  // Scarlet Macaw — long blade tail, bare lined white face, ivory-and-black nutcracker bill, yellow and blue wing bands
  macaw: (c) => mirror(`
    <g class="tail-wag">${S("M44 70 C34 84 24 100 14 113 C28 110 48 100 60 82 Z", c.body, c.line)}${L("M48 82 C38 94 30 102 22 108", "#3f7fd0", 4)}${L("M42 80 C34 92 26 102 19 110", c.line, 1.4, 0.6)}</g>
    ${tube("M36 101 C60 104 88 96 108 100", WOOD, BARK, 6)}${leaf(98, 98, -50)}
    <g class="breathe">${S("M60 82 C60 92 64 97 70 97 C78 96 80 88 78 80 Z", c.shade, c.line)}
      ${B("M50 36 C36 46 30 62 36 78 C46 92 70 92 82 80 C94 68 96 52 90 40", c.body, c.line, F("M90 48 C94 62 86 76 72 84 C64 88 56 87 52 84 C70 76 80 64 80 50 Z", tint(c.body, 0.3)))}
      ${S("M48 44 C64 42 73 54 69 68 C60 82 42 92 25 99 C24 78 32 50 48 44 Z", c.body, c.line)}${F("M68 70 C60 82 43 91 27 97 C27 92 27 87 28 82 C42 80 58 74 69 62 Z", "#3f7fd0")}${F("M69 59 C70 62 70 66 68 70 C56 78 42 83 28 85 L30 73 C44 72 58 68 69 59 Z", GOLD)}${L("M50 72 L46 88 M59 68 L56 82 M40 74 L36 92", c.line, 1.5, 0.6)}${L("M48 44 C64 42 73 54 69 68 C60 82 42 92 25 99 C24 78 32 50 48 44 Z", c.line, 2.4)}</g>
    ${toes(66, 98)}${toes(78, 97)}
    <g class="head-tilt">
      ${S("M80 42 C90 42 98 48 95 57 C87 60 78 54 76 46 Z", HORN, "#23272e", 2)}
      ${B("M47 48 C40 24 54 9 71 9 C88 9 97 21 94 36 C92 46 91 50 90 58", c.body, c.line, F("M70 24 C78 18 88 20 92 26 L90 46 C80 48 70 42 68 34 C67 30 68 27 70 24 Z", WHT) + L("M71 39 C77 41 83 42 89 42 M74 43 C79 45 84 45.5 88 45", c.body, 1.3) + F("M54 18 C62 11 76 10 86 17 C76 15 64 18 57 25 Z", tint(c.body, 0.3)))}
      ${S("M84 18 C102 13 116 28 109 50 C106 56 101 55 100 50 C97 44 88 44 83 39 C81 31 81 24 84 18 Z", BONE, "#6b5f4a", 2.2)}${F("M106 28 C111 36 111 44 108 50 C106 54 102 53 101.5 50 C106 44 107 36 106 28 Z", HORN)}
      ${E(c, 76, 30, 3.8)}</g>`),

  // Cockatoo — a proud fan of yellow crest feathers, blushing cheek, slate bill, one wing lifted in greeting
  cockatoo: (c) => `
    <g class="tail-wag">${S("M44 82 L32 110 L48 113 L62 92 Z", c.shade, c.line)}${L("M48 92 L42 108", c.line, 1.4, 0.6)}</g>
    ${S("M48 58 C36 52 20 42 9 26 C6 40 8 50 13 57 C11 62 15 70 21 72 C23 80 34 86 46 86 Z", c.body, c.line)}${F("M46 76 C34 78 26 74 22 69 C32 70 42 68 48 64 Z", "#f6dc7c", 0.9)}${L("M13 57 C22 62 32 66 42 66 M14 42 C22 50 32 56 42 60", c.line, 1.5, 0.6)}
    ${tube("M20 102 C50 98 84 104 108 100", WOOD, BARK, 6)}
    <g class="breathe">${S("M52 86 C52 94 56 98 61 98 C66 98 68 92 68 86 Z M68 84 C69 92 72 97 77 96 C83 95 84 88 82 80 Z", c.shade, c.line)}
      ${B("M52 40 C42 50 36 70 42 86 C52 96 70 96 80 86 C92 72 92 56 86 42", c.body, c.line, F("M46 60 C42 72 44 82 48 86 C58 92 70 90 78 82 C66 82 52 76 46 60 Z", c.shade, 0.6) + L("M60 62 q3.5 4 7 0 q3.5 4 7 0 M64 70 q3.5 4 7 0", c.shade, 2))}</g>
    ${toes(59, 99, "#6d737c")}${toes(75, 99, "#6d737c")}
    <g class="head-tilt">
      ${S("M56 26 C44 26 34 22 28 14 C40 10 52 14 60 22 Z M58 22 C48 19 43 14 42 8.5 C52 8 60 12 66 20 Z M64 20 C59 16 58 12 60 8.5 C68 9 74 13 76 20 Z", GOLD, "#a97b1d", 2.2)}
      ${B("M52 50 C44 32 54 17 70 16 C86 16 95 27 92 41 C90 48 87 50 87 58", c.body, c.line, `<ellipse cx="68" cy="44" rx="6.5" ry="4.5" fill="#f2a08c" opacity=".7"/>`)}
      ${S("M84 28 C98 24 107 34 103 50 C99 53 96 52 95 48 C92 45 86 45 82 42 C80 36 81 32 84 28 Z", HORN, "#23272e", 2.2)}${S("M82 44 C88 44 92 48 91 53 C86 55 80 51 79 46 Z", HORN, "#23272e", 1.8)}${L("M88 32 C94 31 98 34 100 39", "#8a929e", 2)}
      ${E(c, 75, 34, 4.4)}</g>`,

  // Penguin — upright waiter: dark coat and flippers, white heart-shaped face and belly, golden collar, orange feet
  penguin: (c) => `
    ${floorShadow(60, 109, 32)}${web(47, 106)}${mirror(web(47, 106))}
    ${S("M36 48 C22 56 12 72 10 86 C18 88 30 80 38 70 Z", c.shade, c.line)}
    <g class="tail-wag">${S("M84 48 C98 52 108 62 113 74 C106 80 92 78 82 70 Z", c.shade, c.line)}</g>
    <g class="breathe">${B("M60 8 C78 8 86 22 86 38 C98 58 98 88 84 102 C72 108 48 108 36 102 C22 88 22 58 34 38 C34 22 42 8 60 8 Z", c.body, c.line,
      F("M42 54 C30 70 32 92 44 103 C54 106 66 106 76 103 C88 92 90 70 78 54 C70 60 50 60 42 54 Z", WHT) + F("M40 50 C46 58 74 58 80 50 L82 60 C72 68 48 68 38 60 Z", GOLD, 0.9))}</g>
    <g class="head-tilt">
      ${F("M60 26 C54 17 41 19 40 32 C39 45 50 53 60 53 C70 53 81 45 80 32 C79 19 66 17 60 26 Z", WHT)}${F("M46 15 C52 11 64 10 72 14 C62 14 54 17 48 23 Z", tint(c.body, 0.4), 0.8)}
      ${ceye(49.5, 33, 4.6)}${ceye(70.5, 33, 4.6)}
      ${S("M52 38 C56 34 64 34 68 38 C66 44 63 47 60 48 C57 47 54 44 52 38 Z", BEAK, BEAKL, 1.8)}${L("M53 39 C57 41 63 41 67 39", BEAKL, 1.4)}<ellipse cx="44" cy="41" rx="3.5" ry="2.2" fill="#f2a08c" opacity=".7"/><ellipse cx="76" cy="41" rx="3.5" ry="2.2" fill="#f2a08c" opacity=".7"/></g>`,

  // Flamingo — S-neck and one tucked leg in shallow water, dipping bill with the black tip, layered rosy wing
  flamingo: (c) => `
    <ellipse cx="66" cy="106" rx="38" ry="6" fill="${SEA}" opacity="0.5"/>${L("M50 106 q8 3 16 0 q8 -3 16 0", "#d8eef7", 1.8)}
    ${N("M66 66 L65 104", c.shade, c.line, 2.4)}${N("M76 66 L88 83 L69 87", c.shade, c.line, 2.4)}<circle cx="65.5" cy="86" r="3" fill="${c.shade}" stroke="${c.line}" stroke-width="1.8"/>
    <g class="tail-wag">${S("M88 44 C98 44 107 50 112 60 C102 64 92 64 84 60 Z", c.shade, c.line)}</g>
    <g class="breathe">${B("M42 54 C44 42 60 34 76 36 C92 38 100 48 98 56 C92 68 78 74 64 72 C52 71 42 66 42 54 Z", c.body, c.line, F("M42 56 C52 68 72 70 90 64 C82 72 72 74 62 73 C50 72 42 66 42 56 Z", c.shade, 0.8))}
      ${S("M56 46 C70 38 90 44 104 56 C94 64 74 66 62 60 C56 56 54 50 56 46 Z", tint(c.body, 0.3), c.line, 2.2)}${L("M66 50 C76 48 86 52 94 57 M66 56 C74 55 82 57 88 60", c.line, 1.5, 0.6)}</g>
    <g class="head-tilt">
      ${L("M50 54 C34 66 18 54 28 40 C36 30 46 28 41 18", c.line, 14)}${L("M54 54 C34 66 18 54 28 40 C36 30 46 28 41 18", c.body, 9.4)}${F("M44 50 C52 44 62 46 62 54 C60 64 50 64 45 60 Z", c.body)}
      ${S("M29 12 C20 16 14 24 14 32 C15 36 19 37 22 34 C26 30 31 27 36 25 Z", BONE, c.line, 2)}${F("M17 24 C14 28 13.5 32 15 34.5 C17 36.5 20 36 22 33.5 L26 30 C22 28 19 26 17 24 Z", HORN)}
      ${B("M28 20 C26 11 34 6.5 41 8 C48 10 50 17 47 25", c.body, c.line)}${F("M29 20 C27 14 33 10 38 11 L42 24 L34 24 Z", c.body)}
      ${E(c, 38, 15.5, 3)}</g>`,

  // Peacock — head-on with the whole train raised: a wheel of eyed plumes behind a slender crowned bird
  peacock: (c) => { const D = deepen(c.shade, 0.3), plume = (a, t, k) => { const y = +(80 - t).toFixed(1), at = (v) => +(y + v * k).toFixed(1), w = 9.6 * k; return `<g transform="rotate(${a} 60 80)">${S(`M60 80 L${60 - w} ${at(14)} C${60 - w - 1} ${at(4)} ${60 - w / 2} ${y} 60 ${y} C${60 + w / 2} ${y} ${60 + w + 1} ${at(4)} ${60 + w} ${at(14)} Z`.replace(/\d+\.\d+/g, (n) => +(+n).toFixed(1)), k > 0.8 ? c.shade : D, c.line, 1.7)}${L(`M60 ${at(22)} V72`, c.line, 1.2, 0.5)}<ellipse cx="60" cy="${at(11.6)}" rx="${+(6.4 * k).toFixed(1)}" ry="${+(7.6 * k).toFixed(1)}" fill="${GOLD}"/><ellipse cx="60" cy="${at(12.6)}" rx="${+(4.4 * k).toFixed(1)}" ry="${+(5.2 * k).toFixed(1)}" fill="#2fa7a0"/><circle cx="60" cy="${at(13.6)}" r="${+(2.6 * k).toFixed(1)}" fill="#26346e"/></g>`; };
    const row = (as, r, k) => as.map((a) => plume(a, r + (k > 0.8 ? 19 * Math.cos(a * Math.PI / 180) ** 2 : 8 * Math.cos(a * Math.PI / 180) ** 2), k)).join(""); return `
    ${floorShadow(60, 109, 26)}<g class="tail-wag">${row([-100, 100, -80, 80, -60, 60, -40, 40, -20, 20, 0], 50, 1)}${row([-90, 90, -67, 67, -45, 45, -23, 23, 0], 34, 0.72)}</g>
    ${foot(54, 98, 51, 107)}${foot(66, 98, 67, 107)}
    <g class="breathe">${B("M54 38 C55 54 42 64 42 82 C42 96 51 103 60 103 C69 103 78 96 78 82 C78 64 65 54 66 38", c.body, c.line, F("M48 86 C51 95 69 95 72 86 C73 96 67 102 60 102 C53 102 47 96 48 86 Z", c.shade) + F("M57 40 C58 56 48 66 46 82 C50 72 58 62 59 40 Z", tint(c.body, 0.4)) + L("M56 58 q2 3 4 0 q2 3 4 0 M53 66 q3.5 4 7 0 q3.5 4 7 0 M50 75 q3.3 4 6.6 0 q3.3 4 6.6 0 q3.3 4 6.6 0 M53 84 q3.5 4 7 0 q3.5 4 7 0", c.shade, 1.9))}${L("M46 74 C41 82 42 91 47 97 M74 74 C79 82 78 91 73 97", D, 3)}</g>
    <g class="head-tilt">${L("M60 24 V11 M57 24 L52 12.6 M63 24 L68 12.6 M55 26 L45.6 17 M65 26 L74.4 17", c.line, 1.6)}${[[60, 9.6], [51.4, 11.4], [68.6, 11.4], [44.6, 16.4], [75.4, 16.4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#2fa7a0" stroke="${c.line}" stroke-width="1.4"/>`).join("")}
      ${B("M52 46 C48 42 47.6 38 48 33 C48.6 25 54 21 60 21 C66 21 71.4 25 72 33 C72.4 38 72 42 68 46", c.body, c.line, F("M49 32 C52 26 58 28 57.6 33 C57 38 51 39 49 36 Z M71 32 C68 26 62 28 62.4 33 C63 38 69 39 71 36 Z", WHT))}
      ${ceye(53.6, 33, 3)}${ceye(66.4, 33, 3)}${S("M56.8 36.4 C58 34.6 62 34.6 63.2 36.4 L60 44 Z", BONE, "#6b5f4a", 1.6)}</g>`; },

  // Swan — gliding with arched wings: deep S-neck, orange bill with the black knob, ripples on the water
  swan: (c) => `
    <ellipse cx="58" cy="99" rx="50" ry="10" fill="${SEA}" opacity=".5"/>${L("M14 100 q8 4 16 0 M42 105 q9 4 18 0 M78 102 q9 4 18 0", "#d8eef7", 2)}
    <g class="tail-wag">${S("M26 78 L8 62 L9 74 L7 82 L30 94 Z", c.shade, c.line)}</g>
    <g class="breathe">${B("M22 72 C12 84 22 100 44 102 C62 104 82 102 92 92 C100 82 94 70 84 70 C64 78 40 70 22 72 Z", c.body, c.line, F("M20 90 C40 98 70 98 94 88 C84 102 64 104 44 102 C32 101 24 98 20 90 Z", c.shade, 0.6))}
      ${S("M76 84 C80 66 66 48 44 40 C38 37 32 38 32 42 C24 42 18 46 20 52 C12 54 10 62 16 66 C12 72 16 78 24 80 C38 90 62 94 76 84 Z", c.body, c.line)}${L("M32 42 C44 46 56 56 62 68 M20 52 C32 54 46 62 54 74 M16 66 C26 66 38 72 46 82", c.line, 1.7, 0.6)}${F("M72 82 C76 70 66 56 52 48 C62 60 66 72 60 86 C66 86 70 84 72 82 Z", c.shade, 0.6)}</g>
    <g class="head-tilt">
      ${L("M82 86 C108 76 96 56 84 46 C74 36 74 22 86 20", c.line, 16)}${L("M78 88 C108 76 96 56 84 46 C74 36 74 22 86 20", c.body, 11.2)}${F("M70 92 C74 80 86 74 94 78 C94 90 82 96 72 94 Z", c.body)}
      ${S("M96 17 C104 19 110 25 113 31 C106 32 99 32 93 30 Z", BEAK, BEAKL, 2)}
      ${B("M80 30 C76 18 82 9 91 10 C99 11 102 18 99 25 C97 30 92 32 88 32", c.body, c.line)}${F("M92 20 C96 14 101 17 101 21 C102 26 98 30 94 30 Z", HORN)}
      ${E(c, 89, 18, 3)}</g>`,

  // Pelican — on a harbour post, chin tucked: enormous bill and full pouch, shaggy nape, webbed feet
  pelican: (c) => mirror(`
    ${S("M40 114 V100 C40 96 82 96 82 100 V114 Z", WOOD, BARK)}${L("M50 104 V113 M62 103 V110 M73 104 V113", BARK, 1.8, 0.8)}
    <g class="tail-wag">${S("M30 70 L9 78 L13 88 L36 86 Z", c.shade, c.line)}</g>
    ${web(52, 98)}${web(68, 98)}
    <g class="breathe">${B("M54 34 C34 40 18 60 24 78 C34 94 62 96 74 84 C84 74 84 56 72 40", c.body, c.line, F("M76 58 C78 76 66 88 48 90 C38 89 30 85 26 80 C48 82 62 72 66 52 Z", belly(c)))}
      ${S("M42 50 C58 48 66 60 60 72 C50 84 28 88 12 86 C18 70 26 52 42 50 Z", c.shade, c.line)}${L("M52 74 C42 80 32 82 24 82 M50 66 C40 73 32 75 26 75 M36 60 q4 4 8 0", c.line, 1.5, 0.6)}</g>
    <g class="head-tilt">
      ${S("M70 34 C78 38 94 42 111 44 C112 62 96 78 80 72 C70 66 66 48 70 34 Z", GOLD, BEAKL, 2.2)}${L("M80 46 C80 56 84 64 90 69 M90 47 C92 55 95 60 99 64", BEAKD, 1.6, 0.8)}
      ${S("M72 24 C86 26 104 34 113 42 C113 47 110 49 107 46 C94 45 80 43 70 38 Z", BEAK, BEAKL, 2.2)}
      ${B("M50 48 C46 40 48 34 44 28 L51 27 L46 18 L56 19 C58 11 68 8 76 12 C84 17 84 28 79 36 C76 42 74 46 74 52", c.body, c.line, F("M66 20 C74 14 84 20 82 30 C80 36 70 36 66 30 Z", WHT))}
      ${E(c, 74, 24, 3.8)}</g>`),

  // Ostrich — striding: a dome of loose plumes with white wing and tail tips, long bare neck, huge lashes, two-toed feet
  ostrich: (c) => `
    ${floorShadow(56, 107, 36)}
    ${S("M54 70 L66 70 L68 84 L73 103 L80 105 L80 108 H66 L62 86 C58 80 54 78 54 70 Z", tint(SKINL, 0.25), SKINL, 2.2)}${S("M36 70 L54 70 C54 78 48 82 46 88 L49 102 L58 105 L58 108.4 H42 L39 88 C40 82 34 78 36 70 Z", SKIN, SKINL, 2.2)}${L("M40.6 87 q3 1.6 5 .6 M43 96 h3.4 M44 100 h3.6 M64 86 h4 M66.6 96 h3.6", SKINL, 1.5)}
    <g class="tail-wag"><g transform="translate(5 14) scale(.86 .8)">${S("M24 48 C14 42 6 48 8 56 C4 62 8 70 14 70 C18 76 28 74 32 68 Z", WHT, c.line)}${L("M14 56 C18 56 24 58 28 60 M16 66 C20 65 24 64 28 64", "#c9c2b4", 1.6)}</g></g>
    <g class="breathe"><g transform="translate(5 14) scale(.86 .8)">${B("M22 56 C18 44 30 34 40 36 C46 28 60 30 64 36 C74 36 82 44 80 54 C84 64 78 74 70 76 C64 84 52 84 46 80 C36 84 26 78 26 70 C20 66 18 60 22 56 Z", c.body, c.line,
      F("M24 68 C40 74 64 74 80 60 C82 68 76 75 70 76 C64 84 52 84 46 80 C36 84 26 78 24 68 Z", c.shade))}
      ${S("M36 46 C48 40 64 46 66 56 C68 62 62 66 58 64 C56 70 48 72 44 67 C38 70 30 66 31 60 C26 56 30 48 36 46 Z", c.shade, c.line)}${F("M31 60 C30 66 38 70 44 67 C48 72 56 70 58 64 C50 66 40 65 31 60 Z", WHT)}${L("M38 52 C44 52 50 54 54 58", c.line, 1.5, 0.6)}</g></g>
    <g class="head-tilt">
      ${L("M68 60 C88 58 74 38 83 22", SKINL, 12)}${L("M66 61 C88 58 74 38 83 22", SKIN, 7.6)}${L("M75 41 l5 -1 M76 34 l5 0 M77 49 l5 1", SKINL, 1.3, 0.6)}${S("M60 56 C63 50 72 50 82 53 L86 58 L81 60 L80 66 L74 64 L69 68 L65 64 C61 64 59 60 60 56 Z", WHT, c.line, 2.2)}
      ${S("M93 16 C102 15 109 18 112 22 C108 28 100 29 92 28 Z", BEAK, BEAKL, 2)}${L("M94 23 C100 24 106 23 111 22", BEAKL, 1.4)}
      ${L("M80 12 l-2 -3", c.line, 2)}${B("M76 32 C72 18 78 7 88 8 C97 9 100 17 98 25 C96 31 90 32 87 36", SKIN, SKINL, F("M75 24 C73 14 79 7 88 8 C92 8 95 10 97 13 C90 12 82 15 77 26 Z", c.body))}
      <circle cx="88" cy="18" r="5.6" fill="${WHT}"/>${ceye(88.5, 18, 4.2)}${L("M83 13 l-3 -2 M86 11 l-1 -3 M90 11 l1.5 -3", "#20242a", 1.8)}</g>`,

  // Robin — a round little ball on a garden spade: orange face and breast edged in grey, thin bill, upright and curious
  robin: (c) => `
    <g class="tail-wag">${S("M34 72 L10 84 L14 92 L42 86 Z", c.shade, c.line)}${L("M34 80 L16 87", c.line, 1.3, 0.6)}</g>
    ${tube("M60 101 V109", WOOD, BARK, 6)}${tube("M34 100 H86", WOOD, BARK, 6)}
    ${grip(54, 90, 53, 98)}${grip(66, 90, 67, 98)}
    <g class="breathe">${B("M58 30 C38 36 26 54 29 72 C34 90 50 95 63 94 C82 92 95 76 93 56 C92 50 91 46 90 42", c.body, c.line,
      F("M90 60 C92 80 78 94 60 94 C48 94 40 90 35 84 C58 88 78 78 80 58 Z", belly(c)) + F("M91 44 C95 64 89 80 72 82 C64 78 66 62 70 44 Z", "#a9b2bd") + F("M90 42 C95 60 88 75 75 77 C69 72 70 58 74 42 Z", ROBIN))}
      ${S("M46 50 C61 46 70 56 66 68 C58 80 40 84 25 84 C26 70 32 54 46 50 Z", c.shade, c.line)}${L("M58 71 C49 77 41 79 34 79 M56 63 C48 69 40 72 34 72", c.line, 1.3, 0.6)}</g>
    <g class="head-tilt">
      ${S("M95 30 L110 34 L95 38 Z", HORN, c.line, 1.8)}
      ${B("M50 44 C48 24 58 11 74 11 C90 11 99 24 97 38 C96 46 93 48 93 56", c.body, c.line, F("M98 38 C98 26 92 20 86 21 C78 20 72 26 72 34 C70 42 68 50 67 59 L93 58 Z", "#a9b2bd") + F("M98 38 C98 28 93 23 87 24 C80 24 76 28 76 34 C74 42 72 50 70.5 61 L93 58 Z", ROBIN) + F("M58 20 C64 13 76 12 86 16 C76 16 66 19 60 26 Z", tint(c.body, 0.4)))}
      ${E(c, 81, 32, 4.6)}</g>${toes(51, 98)}${toes(66, 98)}`,

  // Cardinal — tall swept crest, black mask around a coral cone bill, long tail, on a snowy winter branch
  cardinal: (c) => { const M = "#2a2227"; return `
    <g class="tail-wag">${S("M38 76 L15 110 L28 113 L54 92 Z", c.shade, c.line)}${L("M42 88 L25 109", c.line, 1.4, 0.6)}</g>
    ${tube("M30 103 C56 100 84 104 108 95", WOOD, BARK, 5.5)}${S("M76 100 C80 92 88 96 92 93 C98 88 106 90 109 92 C100 98 88 101 76 100 Z", "#eef4f9", "#9fb2c4", 1.6)}
    ${grip(56, 92, 55, 99)}${grip(68, 90, 69, 99)}
    <g class="breathe">${B("M54 42 C40 50 32 68 36 84 C46 96 66 97 78 87 C91 76 95 60 90 46", c.body, c.line, F("M90 54 C90 72 78 88 58 92 C68 84 78 72 80 54 Z", tint(c.body, 0.3)))}
      ${S("M50 54 C64 51 73 61 69 72 C61 84 42 92 26 97 C30 80 36 58 50 54 Z", c.shade, c.line)}${L("M61 77 C52 84 43 88 36 90 M60 69 C52 76 44 80 38 82 M56 62 C50 68 45 71 42 73", tint(c.shade, 0.3), 1.6)}</g>
    <g class="head-tilt">
      ${B("M50 52 C46 40 47 32 51 27 C48 20 42 12 34 7 C48 6 64 10 73 18 C88 20 98 31 95 45 C93 52 91 54 91 60", c.body, c.line, F("M99 34 C92 28 84 30 82 38 C80 48 84 56 92 56 L99 48 Z", M) + L("M40 9 C50 12 58 17 62 23 M52 20 C56 22 59 25 61 28", c.shade, 2))}
      ${S("M90 32 C102 31 108 38 109 45 C104 52 96 53 90 50 C87 44 87 38 90 32 Z", "#ee7a52", "#8c3a22", 2)}${L("M90 42 C96 40 103 42 108 45", "#8c3a22", 1.5)}
      ${E(c, 77, 36, 4.2)}</g>${toes(53, 100)}${toes(68, 100)}`; },

  // Blue Jay — cocky and crested: white face inside a dark necklace, wings and tail barred with white, an acorn in the bill
  bluejay: (c) => { const D = deepen(c.shade, 0.6); return `
    ${floorShadow(60, 109, 34)}
    <g class="tail-wag">${S("M40 72 L8 84 L8 95 L16 98 L48 88 Z", c.shade, c.line)}${L("M34 78 L36 90 M27 80 L28 93 M20 83 L21 95", D, 2.2)}${L("M10 87 L11 95", WHT, 3)}</g>
    ${foot(56, 90, 52, 106, "#59606b")}${foot(68, 90, 70, 106, "#59606b")}
    <g class="breathe">${B("M56 40 C42 46 32 60 34 78 C42 92 62 96 76 87 C91 77 95 62 90 46", c.body, c.line, F("M92 52 C94 74 80 90 60 92 C48 92 42 88 38 84 C58 84 74 72 78 50 Z", tint(c.body, 0.8)))}
      ${S("M50 52 C65 48 74 58 70 70 C62 82 40 88 20 88 C28 74 36 56 50 52 Z", c.shade, c.line)}${L("M62 78 L56 70 M54 82 L48 74 M46 85 L40 77 M37 87 L33 80", D, 2.2)}${L("M57 56 C62 60 65 65 65 70 M60 81 l-3 -4 M52 84 l-3 -4 M43 86 l-3 -4", WHT, 2.6)}</g>
    <g class="head-tilt">
      ${B("M50 50 C46 40 48 33 51 29 C49 21 43 13 37 8 C52 7 66 12 74 19 C89 20 98 31 95 44 C93 52 90 54 90 60", c.body, c.line, F("M98 36 C92 28 82 26 76 30 C68 36 68 52 78 61 L90 60 L98 46 Z", tint(c.body, 0.9)) + L("M66 30 C62 42 66 56 76 62 C82 64 87 62 90 60", D, 3.4) + L("M96 36 C92 32 88 31 84 32", D, 2.6) + L("M42 10 C51 13 58 18 61 24", c.shade, 2))}
      ${S("M93 33 C102 32 108 35 111 40 C104 44 98 45 93 45 Z", HORN, "#23272e", 1.8)}${S("M99 40 C99 35 111 35 111 40 C111 50 105 55 105 55 C105 55 99 50 99 40 Z", "#b9854a", "#5f3f1c", 1.8)}${S("M98 41 C98 33 112 33 112 41 Z", "#7c5a34", "#5f3f1c", 1.8)}
      ${E(c, 82, 38, 4.2)}</g>`; },

  // Crow — clever and glossy: heavy curved bill, shaggy throat, blue-grey sheen, carrying a found gold ring
  crow: (c) => { const H = tint(c.body, 0.4); return `
    ${floorShadow(58, 109, 36)}
    <g class="tail-wag">${S("M32 72 L7 88 L9 97 L17 100 L44 88 Z", c.shade, c.line)}${L("M34 80 L14 92", H, 1.5, 0.7)}</g>
    ${foot(50, 86, 44, 106, "#6d737c")}${foot(66, 86, 72, 106, "#6d737c")}
    <g class="breathe">${B("M60 34 C42 40 26 56 26 76 C36 92 60 94 74 84 C88 74 94 58 90 42", c.body, c.line, F("M90 52 C90 70 76 84 58 88 C66 78 76 68 78 50 Z", H, 0.5))}
      ${S("M50 48 C66 44 75 55 70 67 C60 82 36 90 12 90 C22 72 34 52 50 48 Z", c.shade, c.line)}${L("M62 72 C50 80 36 84 26 85 M61 64 C50 72 40 76 32 77 M56 56 C50 62 44 66 40 67", H, 1.8, 0.8)}</g>
    <g class="head-tilt">
      ${S("M86 21 C98 18 108 26 113 38 C104 38 96 40 88 41 Z", HORN, c.line, 2.2)}${L("M90 32 C97 31 104 33 110 37", H, 1.5)}${L("M95 24 C100 25 104 28 107 32", H, 1.8, 0.7)}
      <circle cx="103" cy="46" r="6" fill="none" stroke="#7d5c0c" stroke-width="4.8"/><circle cx="103" cy="46" r="6" fill="none" stroke="${GOLD}" stroke-width="2.4"/>
      ${B("M50 48 C46 26 58 12 74 12 C88 12 96 22 94 34 C93 44 91 48 90 56", c.body, c.line, F("M56 24 C64 14 78 13 88 20 C78 19 68 23 60 32 Z", H, 0.8) + L("M76 46 l2 7 M83 46 l1 7", H, 1.6, 0.7))}
      ${E(c, 78, 28, 4.4)}</g>`; },

  // Sparrow — chubby house sparrow hopping: grey crown, dark bib, pale cheek, seed bill, streaked back, white shoulder bar
  sparrow: (c) => { const D = deepen(c.shade, 0.5), GR = "#9aa3ad"; return mirror(`
    ${floorShadow(60, 109, 30)}
    <g class="tail-wag">${S("M34 68 L9 62 L6 72 L38 86 Z", c.shade, c.line)}${L("M32 74 L12 68", D, 1.5)}</g>
    ${foot(54, 90, 50, 106, "#c98a76")}${foot(66, 90, 66, 106, "#c98a76")}
    <g class="breathe">${B("M56 38 C38 44 28 58 30 74 C36 90 52 95 66 93 C84 90 95 76 93 58 C92 53 91 50 90 46", c.body, c.line, F("M92 48 C96 74 82 93 62 94 C50 93 42 90 36 84 C58 84 72 70 74 48 Z", tint(c.body, 0.8)))}
      ${S("M48 50 C63 46 72 56 68 68 C59 81 38 83 20 78 C26 66 34 54 48 50 Z", c.shade, c.line)}${L("M44 58 l9 5 M38 65 l10 5 M34 71 l10 4 M52 54 l7 4", D, 2.6)}${L("M60 58 C64 62 65 67 63 72", WHT, 3)}</g>
    <g class="head-tilt">
      ${S("M93 32 C101 32 106 37 108 42 C102 46 97 46 92 45 Z", HORN, "#23272e", 1.8)}${L("M94 39 C99 39 104 40 107 42", "#23272e", 1.2)}
      ${B("M52 50 C50 30 60 17 76 17 C90 17 98 28 96 41 C95 48 92 52 92 58", tint(c.body, 0.8), c.line, F("M52 52 C50 30 60 16 76 16 C90 16 98 26 97 36 C88 30 78 32 74 38 C70 43 71 50 73 54 L52 50 Z", c.body) + F("M62 24 C72 14 90 16 97 32 C86 26 74 26 64 30 Z", GR) + F("M97 38 C92 38 87 40 84 43 C80 50 80 60 84 66 L95 60 Z", D))}
      ${E(c, 83, 34, 4.2)}</g>`); },

  // Hummingbird — hovering at a trumpet flower: needle bill, glittering throat, wings swept up, little fanned tail
  hummingbird: (c) => { const J = "#d8456b"; return `
    ${L("M112 88 C104 78 104 66 107 56", LEAFD, 3)}${leaf(107, 78, 140)}
    ${S("M50 58 C56 40 50 20 32 7 C28 18 28 30 32 38 C34 48 40 56 46 62 Z", c.shade, c.line)}${L("M46 52 C46 38 42 26 36 16", c.line, 1.4, 0.6)}
    <g class="tail-wag">${S("M34 82 L10 92 L11 99 L17 100 L18 107 L25 106 L28 112 L46 92 Z", c.shade, c.line)}${L("M36 88 L16 97 M40 91 L23 104", c.line, 1.4, 0.7)}</g>
    ${L("M50 92 l2 6 M56 91 l3 5", "#59606b", 2.2)}
    <g class="breathe">${B("M52 42 C40 54 30 70 30 88 C42 96 56 92 66 80 C74 70 77 60 76 52", c.body, c.line, F("M76 56 C76 72 62 88 44 92 C38 92 34 91 31 89 C46 84 58 72 62 54 Z", belly(c)))}</g>
    ${S("M58 64 C44 60 26 48 8 44 C10 56 18 64 27 67 C32 76 46 78 55 76 C61 73 62 68 58 64 Z", tint(c.body, 0.3), c.line)}${L("M50 70 C38 68 26 60 16 51 M52 74 C44 74 36 72 28 67", c.line, 1.4, 0.6)}
    <g class="head-tilt">
      ${S("M74 36 L101 42 L75 41 Z", HORN, "#23272e", 1.8)}
      ${B("M48 50 C45 34 52 22 63 22 C74 22 81 30 79 40 C78 46 77 50 77 56", c.body, c.line, F("M80 40 C74 40 68 41 65 44 C62 52 64 60 70 64 C76 62 79 52 80 40 Z", J) + L("M70 47 l0 .1 M75 46 l0 .1 M69 53 l0 .1 M74 52 l0 .1 M71 58 l0 .1", "#ffd3dd", 2.4) + F("M52 32 C56 24 64 22 72 26 C64 26 58 30 54 38 Z", tint(c.body, 0.5)))}
      ${E(c, 67, 34, 3.8)}</g>
    ${S("M88 38 L92 30 L99 34 L106 30 L108 38 C116 44 112 56 107 57 C99 56 96 46 88 38 Z", "#f08a5b", "#a34a26", 2)}${L("M96 38 C100 44 104 50 107 55", "#a34a26", 1.4, 0.7)}`; },

  // Toucan — the great banana bill in orange and gold with a black tip, white bib, bright eye skin, on a jungle branch
  toucan: (c) => `
    <g class="tail-wag">${S("M34 78 L16 104 L22 111 L32 112 L48 92 Z", c.shade, c.line)}${L("M36 88 L25 108", c.line, 1.4, 0.6)}</g>
    ${tube("M12 100 C44 104 74 98 110 102", WOOD, BARK, 6)}${leaf(92, 100, -32)}${leaf(98, 104, 32)}
    ${grip(46, 90, 44, 98)}${grip(58, 90, 59, 98)}
    <g class="breathe">${B("M40 38 C28 50 24 70 30 84 C40 95 58 95 68 85 C79 74 81 58 75 42", c.body, c.line, F("M72 80 C64 92 48 96 38 90 C50 90 62 86 70 76 Z", RED) + F("M50 44 C46 62 58 72 68 70 C78 66 80 54 76 42 Z", WHT) + L("M56 68 C62 73 70 72 76 65", GOLD, 3))}
      ${S("M36 50 C49 48 57 58 53 71 C46 84 32 92 18 97 C18 80 24 54 36 50 Z", c.shade, c.line)}${L("M46 76 C39 84 32 88 27 90 M45 67 C38 75 32 79 28 81", c.line, 1.4, 0.6)}</g>
    <g class="head-tilt">
      ${B("M37 46 C32 26 42 10 57 10 C71 10 79 21 77 36 C76 44 76 46 77 52", c.body, c.line, F("M78 32 C66 36 50 40 49.5 56 L77 54 Z", WHT) + F("M42 20 C48 12 60 11 68 16 C58 16 50 20 45 28 Z", tint(c.body, 0.4)))}
      ${S("M70 16 C86 8 106 14 112 32 C115 42 112 52 107 55 C104 44 90 42 74 44 C68 36 66 24 70 16 Z", BEAK, BEAKL, 2.4)}${F("M72 18 C86 11 103 15 109 29 C98 21 84 21 70 26 Z", GOLD)}${F("M106 24 C113 34 114 46 107 54 C105 48 102 45 98 44 C104 38 107 32 106 24 Z", "#2c3038")}${L("M70 34 C82 32 94 34 103 40", BEAKL, 1.6)}${L("M70 17 C66 26 68 36 74 44", "#2c3038", 3)}
      <circle cx="58" cy="28" r="7.4" fill="#4fa8d8"/>${ceye(58, 28, 4.2)}</g>${toes(43, 99)}${toes(57, 99)}`,

  // Kingfisher — big shaggy-crested head and dagger bill on a stocky body, rusty breast band, white collar, a caught fish
  kingfisher: (c) => mirror(`
    <g class="tail-wag">${S("M40 82 L30 108 L44 111 L58 92 Z", c.shade, c.line)}${L("M46 92 L40 107", c.line, 1.4, 0.6)}</g>
    ${tube("M22 107 C44 100 74 98 107 102", WOOD, BARK, 6)}${L("M88 101 L98 92", BARK, 4)}
    ${grip(56, 92, 55, 99)}${grip(66, 91, 67, 98)}
    <g class="breathe">${B("M46 50 C36 60 32 76 38 88 C48 97 66 96 75 86 C84 75 86 62 80 50", c.body, c.line, F("M82 56 C82 74 72 90 52 94 C62 84 70 70 70 52 Z", WHT) + F("M84 62 C80 70 72 74 62 74 L58 84 C70 86 80 78 84 68 Z", "#c9623a"))}
      ${S("M46 58 C58 56 66 65 62 76 C55 87 42 93 30 98 C30 82 34 61 46 58 Z", c.shade, c.line)}${L("M55 80 C48 87 42 90 38 92", c.line, 1.4, 0.6)}${L("M44 68 l0 .1 M50 72 l0 .1 M44 78 l0 .1 M54 66 l0 .1", tint(c.body, 0.7), 2.8)}</g>
    <g class="head-tilt">
      <g transform="translate(0 -5)">${S("M96 42 C90 48 88 56 90 64 L85 71 L92 70 L98 74 L97 66 C104 60 104 50 102 43 Z", "#a8c8dc", "#4f7186", 1.8)}${L("M96 62 C98 58 98 54 97 50", "#4f7186", 1.3)}<circle cx="99" cy="47" r="1.3" fill="#20242a"/></g>
      ${S("M78 22 L113 40 L80 42 Z", HORN, "#23272e", 2.2)}${L("M82 33 L110 39", "#23272e", 1.4)}
      ${B("M40 60 C36 54 34 48 26 46 L35 40 L22 33 L35 29 L27 17 L41 19 L43 8 C58 6 76 12 82 24 C86 34 84 46 82 54", c.body, c.line, F("M42 58 C44 50 58 46 84 46 L82 57 C74 63 62 62 52 57 Z", WHT) + L("M34 33 L46 36 M36 24 L48 30 M46 14 L54 24", c.shade, 2.2) + F("M84 28 L84 38 L72 36 Z", c.shade) + `<circle cx="78" cy="25" r="2.4" fill="${WHT}"/>`)}
      ${E(c, 66, 30, 4.8)}</g>${toes(54, 100)}${toes(66, 99)}`),

  // Puffin — clown of the cliffs: white cheek with the little eye triangle, tall striped bill, orange feet, tufts of sea pink
  puffin: (c) => `
    ${S("M8 113 C14 101 36 100 60 101 C86 100 106 102 112 113 Z", LEAF, LEAFD)}${L("M100 102 V90 M107 104 V95", LEAFD, 2)}<circle cx="100" cy="88" r="4.5" fill="#e58fb4" stroke="#9c4a70" stroke-width="1.6"/><circle cx="107" cy="93" r="3.6" fill="#e58fb4" stroke="#9c4a70" stroke-width="1.6"/>
    <g class="tail-wag">${S("M34 82 L18 94 L26 100 L46 94 Z", c.shade, c.line)}</g>${web(50, 104)}${web(68, 104)}
    <g class="breathe">${B("M46 40 C32 54 26 78 36 94 C48 102 70 101 80 90 C90 76 90 56 82 42", c.body, c.line, F("M84 58 C88 76 80 94 62 98 C54 98 50 96 48 94 C60 84 62 70 62 56 C68 60 78 62 84 58 Z", WHT))}
      ${S("M44 54 C58 52 64 64 60 76 C54 88 42 94 30 96 C28 78 32 58 44 54 Z", c.shade, c.line)}${L("M52 80 C46 87 41 89 37 90", tint(c.body, 0.4), 1.6, 0.7)}</g>
    <g class="head-tilt">
      ${B("M44 52 C36 30 46 10 64 9 C80 9 89 20 88 36 C87 46 84 50 84 58", c.body, c.line, F("M54 32 C56 22 70 18 88 24 L88 44 C78 52 64 52 58 46 C54 42 53 37 54 32 Z", WHT) + F("M50 20 C56 12 68 11 76 14 C68 15 58 18 53 26 Z", tint(c.body, 0.4), 0.7))}
      ${S("M82 16 C98 16 110 28 113 42 C104 50 92 52 83 50 C79 38 79 26 82 16 Z", RED, "#7d2f2b", 2.4)}${F("M83 18 C88 18 92 19 95 21 C91 30 91 42 94 49 L84 49 C80 38 80 27 83 18 Z", "#5d6f86")}${L("M95 21 C91 30 91 42 94 50", GOLD, 3.4)}${L("M103 27 C100 34 100 41 102 47", "#f3b79d", 2.2)}${L("M82 38 C92 36 104 38 112 42", "#7d2f2b", 1.5)}
      ${S("M66 26 L78 25 L73 17 Z", "#5d6f86", "#39465a", 1.4)}${ceye(72, 31, 4.2)}${L("M68 38.5 C70 40 74 40 77 38.5", "#5d6f86", 2)}<circle cx="82" cy="44" r="2.8" fill="${GOLD}"/></g>`,
};

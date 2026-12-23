// pets-art/aliens.js — hand-drawn SVG art for the ALIENS batch (visitors from other worlds, all original designs).
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint within 6..114.
// Each alien is built on its own body plan (walker, floater, crystal, rider, slug), so the silhouettes tell them apart.
// Colours come from the coat (body/shade/line); fixed accents only for eyes, glows, suits, stone and metal.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, mirror, eyeInk } from "../pets-draw.js";

const GLOW = "#7fe3ff", GOLD = "#ffd166", STAR = "#fdf6d8", MAW = "#7c2b38", TONGUE = "#ef8a8f", STEEL = "#c9d3de", STEEL_D = "#566374";
const star = (x, y, r) => `<path d="M${x} ${y - r} L${x + r * .3} ${y - r * .3} L${x + r} ${y} L${x + r * .3} ${y + r * .3} L${x} ${y + r} L${x - r * .3} ${y + r * .3} L${x - r} ${y} L${x - r * .3} ${y - r * .3} Z" fill="${STAR}"/>`;

// local shorthands: P = outlined shape, S = bare stroke, F = bare fill, D = dot, two = a part and its mirror twin,
// look = a glossy eye that gets a pale rim on dark coats, so it never sinks into the head
const P = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const S = (d, l, w = 1.8, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const D = (x, y, r, f, l, w = 1.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"${l ? ` stroke="${l}" stroke-width="${w}"` : ""}/>`;
const two = (m) => m + mirror(m);
const look = (c, x, y, r = 4) => (eyeInk(c) === INK ? "" : `<ellipse cx="${x}" cy="${y}" rx="${r + 1.5}" ry="${(r * 1.15 + 1.5).toFixed(1)}" fill="${tint(c.body, 0.78)}"/>`) + ceye(x, y, r);

export const ART_ALIENS = {
  // ── Grey Alien — the classic visitor: huge pear-shaped head, slanted glossy black eyes, thin neck, one hand raised ──
  greyalien: (c) => { const B = belly(c), eyeL = `<g class="blink">${P("M56 47 C52 38 42 32 32 33 C30 44 38 55 50 56 C55 56 58 52 56 47 Z", "#12141c", c.line, 2)}${F("M36 37 C40 37 44 39 47 42 C42 42 38 41 36 37 Z", "#fff", .9)}${D(49, 50, 1.6, "#8fa3c8")}</g>`; return `
    ${floorShadow(60, 107, 27)}
    ${two(P("M58 88 C52 92 50 98 50 102 C45 102 42 105 42 108 H58 Z", c.shade, c.line))}
    <g class="tail-wag">${tube("M74 78 C86 80 92 72 94 62", c.body, c.line, 5.6)}${S("M94 62 L88 54 M94 62 L95 51 M94 62 L102 55", c.line, 5.4)}${S("M94 62 L88 54 M94 62 L95 51 M94 62 L102 55", c.body, 2.6)}</g>
    ${tube("M46 78 C38 84 36 90 38 97", c.body, c.line, 5.6)}${S("M38 97 L34 102 M38 97 L40 103", c.line, 5)}${S("M38 97 L34 102 M38 97 L40 103", c.body, 2.4)}
    <g class="breathe">${P("M52 66 H68 C76 70 78 76 76 84 C74 92 70 98 60 98 C50 98 46 92 44 84 C42 76 44 70 52 66 Z", c.body, c.line)}${F("M60 74 C53 74 51 80 52 86 C53 92 56 95 60 95 C64 95 67 92 68 86 C69 80 67 74 60 74 Z", B)}</g>
    <g class="head-tilt">
      ${P("M60 8 C36 8 19 22 20 40 C21 56 42 72 60 72 C78 72 99 56 100 40 C101 22 84 8 60 8 Z", c.body, c.line)}
      ${F("M54 12 C38 13 26 22 25 36 C32 24 42 18 56 17 Z", tint(c.body, .5), .85)}
      ${eyeL}${mirror(`<g class="blink">${P("M56 47 C52 38 42 32 32 33 C30 44 38 55 50 56 C55 56 58 52 56 47 Z", "#12141c", c.line, 2)}</g>`)}<g class="blink">${F("M74 41 C77 38 81 36.6 85 37 C83 40 79 42 74 41 Z", "#fff", .9)}${D(68, 50, 1.6, "#8fa3c8")}</g>
      ${D(57.8, 58, 1, c.line)}${D(62.2, 58, 1, c.line)}${S("M54 63.4 Q60 67.4 66 63.4", eyeInk(c), 2.2)}
    </g>`; },

  // ── Little Green Man — cheerful pocket visitor: round ears, waving hands, twin antennae, silver suit with a ringed-planet badge ──
  littlegreenman: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 30)}
    ${two(P("M58 88 H44 L42 100 C36 101 34 105 35 108 H57 Z", STEEL_D, INK, 2.2))}
    ${two(`<g class="tail-wag">${tube("M44 72 C32 76 20 72 16 64", STEEL, STEEL_D, 8)}${P("M15 66 C9 65 7 59 8 54 L13 57 L14 49 L19 55 L24 53 C24 60 22 66 15 66 Z", c.body, c.line, 2)}</g>`)}
    <g class="breathe">${P("M46 64 H74 C80 72 82 84 78 95 C68 99 52 99 42 95 C38 84 40 72 46 64 Z", STEEL, STEEL_D)}${S("M41 85 C52 89 68 89 79 85", STEEL_D, 4)}${D(60, 87.6, 3.4, GOLD, STEEL_D, 1.6)}${D(60, 76, 4.6, c.shade, STEEL_D, 1.6)}${S("M52.6 78.6 C56 79.6 64 76.4 67.4 73", "#fff", 2)}${P("M44 64 C50 59 70 59 76 64 C72 70 48 70 44 64 Z", "#fff", STEEL_D, 2)}</g>
    <g class="head-tilt">
      ${two(tube("M48 24 C46 18 42 14 36 13", c.shade, c.line, 3) + D(35, 12.6, 4.4, GOLD, c.line, 2) + D(26, 43, 7, c.body, c.line, 2.4) + D(25, 43, 3, B))}
      ${P("M60 18 C40 18 28 30 28 43 C28 57 42 66 60 66 C78 66 92 57 92 43 C92 30 78 18 60 18 Z", c.body, c.line)}
      ${F("M54 22 C43 23 35 29 33 37 C40 30 48 27 57 26 Z", tint(c.body, .5), .8)}
      ${D(45, 42, 8.4, "#fff", c.line, 2)}${D(75, 42, 8.4, "#fff", c.line, 2)}${ceye(46.4, 42.6, 5)}${ceye(73.6, 42.6, 5)}
      ${P("M50 54 C56 56.4 64 56.4 70 54 C69 61 65 63 60 63 C55 63 51 61 50 54 Z", MAW, c.line, 1.8)}${F("M54 60.4 C57 57.6 63 57.6 66 60.4 C63 62.6 57 62.6 54 60.4 Z", TONGUE)}${D(36.6, 52, 2.4, c.shade)}${D(83.4, 52, 2.4, c.shade)}
    </g>`; },

  // ── Xenohound — six-legged tracking dog of another world: webbed crest, four eyes, finned tail, glowing flank spots ──
  xenohound: (c) => { const B = belly(c), K = deepen(c.shade, .3), all = (ds, f) => ds.map((d) => P(d, c.line, c.line, 4.8)).join("") + ds.map((d) => F(d, f)).join(""), far = (d) => P(d, K, c.line), claw = (x) => S(`M${x} 107 v-3 M${x + 4} 107 v-2.6`, c.line, 1.5); return `
    ${floorShadow(58, 107, 46)}
    <g class="tail-wag">${tube("M28 58 C14 56 10 44 14 32", c.shade, c.line, 5)}${P("M14 36 C6 32 5 20 10 12 C12 18 16 20 18 24 C22 20 27 20 30 16 C31 26 26 35 18 37 Z", K, c.line)}${D(12, 24, 1.8, GLOW)}${D(23, 27, 1.8, GLOW)}</g>
    ${far("M42 66 C52 76 54 82 51 90 L56 101 C61 101 63 104 62 108 H50 L44 91 C44 84 40 80 36 74 Z")}${far("M66 72 L65 90 L62 102 C60 104 60 108 62 108 H74 C75 104 73 101 70 101 L74 88 L78 74 Z")}
    <g class="breathe">
      ${all(["M24 58 C26 46 40 48 52 50 C62 50 68 44 76 40 L94 54 C96 70 90 82 78 82 C64 82 58 70 48 72 C34 78 22 72 24 58 Z",
        "M46 60 C48 74 42 80 34 86 L35 100 C41 100 44 103 43 108 H26 C24 105 25 101 26 99 L23 86 C26 80 22 70 24 58 Z", "M74 64 C75 76 79 82 79 90 L79 102 C78 105 79 108 81 108 H95 C97 104 94 100 88 100 L89 86 C92 78 95 72 94 60 Z"], c.body)}
      ${F("M79 81 C66 80 60 72 53 70.6 C64 69 74 66 80 58 L92 58 C93 66 90 72 86 74 C80 72 79 76 79 81 Z", B)}
      ${S("M43 57 C49 64 46 74 38 80 M56 56 q4 4 3 9 M63 55 q4 4 3 9", c.shade, 2.2)}${claw(35)}${claw(88)}
      ${D(34, 57, 3, GLOW, c.line, 1.5)}${D(44, 55.4, 2.6, GLOW, c.line, 1.5)}${D(53, 56, 2.2, GLOW, c.line, 1.5)}${D(32, 66, 2, GLOW, c.line, 1.4)}
    </g>
    <g class="head-tilt">
      ${P("M70 52 L55 47 L62 40 L49 33 L60 28 L52 14 L68 19 L71 7 L84 22 Z", c.shade, c.line)}${S("M62 45 L74 42 M59 32 L73 34 M62 21 L75 30", c.line, 1.5, .5)}
      ${P("M66 46 C63 31 74 20 86 22 C94 24 97 31 99 37 C107 37 114 42 114 49 C114 59 106 63 96 63 C82 68 69 62 66 46 Z", c.body, c.line)}
      ${F("M78 60 C88 62 103 58 112 51 C111 59 104 61.6 96 61.6 C89 64 82 63 78 60 Z", B)}
      ${P("M106 39.6 C112 39.6 115 44 114 47.6 C109 49 105 45 106 39.6 Z", INK, c.line, 1.2)}${S("M112 51 C105 58 95 57 89 52", eyeInk(c), 2)}${F("M101 55.6 L103 60.4 L106 53.6 Z", "#fff")}
      ${look(c, 89, 38, 4.6)}${look(c, 76.4, 39.4, 3.6)}${S("M84 30.6 L93 32 M73 33 L79 32", c.line, 2)}${D(80, 28, 1.9, GLOW, c.line, 1.3)}${D(71, 50, 1.8, GLOW, c.line, 1.3)}
    </g>`; },

  // ── Tentacle Beast — one great friendly eye on a round body, walking on curled suckered arms, two of them raised ──
  tentaclebeast: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 40)}
    ${two(`<g class="tail-wag">${tube("M36 62 C20 62 10 50 14 36 C18 26 30 30 26 38", c.shade, c.line, 9)}${D(23.6, 58, 1.7, B)}${D(17, 51, 1.7, B)}${D(15, 43, 1.6, B)}</g>` + tube("M36 74 C26 78 27 90 18 93 C12 94 12 86 17 85", c.shade, c.line, 9) + tube("M42 82 C38 94 40 104 28 104 C20 103 22 95 28 96", c.body, c.line, 10) + D(39.4, 91, 1.8, B) + D(38, 98, 1.8, B))}
    ${tube("M54 84 C54 94 56 104 48 104", c.body, c.line, 10)}${tube("M66 84 C66 94 64 104 72 104", c.body, c.line, 10)}
    <g class="breathe">
      ${P("M60 16 C38 16 26 32 26 52 C26 72 40 88 60 88 C80 88 94 72 94 52 C94 32 80 16 60 16 Z", c.body, c.line)}
      ${F("M34 62 C38 78 48 85 60 85 C72 85 82 78 86 62 C78 74 70 78 60 78 C50 78 42 74 34 62 Z", B)}
      ${F("M50 20 C39 23 32 32 31 44 C37 34 44 28 54 25 Z", tint(c.body, .5), .8)}${D(76, 25, 2.6, c.shade)}${D(83, 33, 2, c.shade)}${D(68, 21.6, 1.8, c.shade)}
      <g class="blink">${D(60, 45, 17, "#fff", c.line, 2.4)}${D(60, 46, 10.6, GLOW, c.line, 1.8)}${D(60, 46, 6, INK)}${D(56.4, 41.6, 3, "#fff")}${D(63.6, 49.6, 1.4, "#fff")}</g>
      ${P("M47 69 C54 73 66 73 73 69 C71 77 66 80 60 80 C54 80 49 77 47 69 Z", MAW, c.line, 2)}${F("M51 71.4 l2.4 4.4 l2.8 -3.4 Z M69 71.4 l-2.4 4.4 l-2.8 -3.4 Z", "#fff")}
    </g>
    ${two(D(52, 91, 1.8, B) + D(53, 98, 1.8, B))}`; },

  // ── Blob Alien — squishy lump that grew what it needed: three eyes of different sizes, stub arms, dripping hem ──
  blobalien: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 44)}
    <g class="tail-wag">${P("M92 60 C98 52 98 40 104 36 C112 36 114 46 110 52 C108 64 102 76 90 80 Z", c.body, c.line)}</g>
    <g class="tail-wag">${P("M28 66 C22 60 20 52 14 50 C7 51 7 60 11 65 C14 76 20 84 30 86 Z", c.body, c.line)}</g>
    <g class="breathe">
      ${P("M32 20 C40 9 54 9 60 17 C68 7 88 9 92 25 C94 32 100 37 101 48 C102 60 97 66 99 76 C101 84 106 88 105 97 C104 105 94 106 90 99 C88 95 84 96 83 101 C81 110 68 111 66 102 C65 97 60 97 59 101 C57 109 45 109 44 100 C43 95 38 95 36 99 C32 106 20 105 19 96 C19 88 25 84 25 74 C25 64 18 58 19 45 C20 34 27 30 32 20 Z", c.body, c.line)}
      ${F("M39 17 C30 23 24 36 23 48 C29 38 34 30 46 24 C52 20 48 13 39 17 Z", tint(c.body, .55), .8)}
      ${F("M29 84 C38 91 48 91 58 90 C70 89 84 92 96 84 C99 90 102 94 101 98 C98 102 94 100 92 96 C88 91 81 92 79 99 C77 106 71 106 70 100 C68 93 57 92 55 99 C53 105 49 104 48 98 C46 91 36 90 33 96 C30 101 24 100 24 95 C24 91 27 88 29 84 Z", B, .85)}
      ${D(93, 52, 3.2, c.shade)}${D(91, 62, 2, c.shade)}${D(29, 64, 3, c.shade)}${D(34, 72, 1.8, c.shade)}
      <g class="blink">${D(42, 46, 11.6, "#fff", c.line, 2.2)}${D(77, 43, 9, "#fff", c.line, 2.2)}${D(61, 30, 6, "#fff", c.line, 2)}${D(61, 31, 3, INK)}</g>${ceye(44, 47.4, 6)}${ceye(75.6, 44.4, 4.8)}
      ${P("M39 64 C52 70 70 69 83 61 C84 76 74 84 60 84 C48 84 40 77 39 64 Z", MAW, c.line, 2.2)}${F("M48 78 C54 71 67 71 73 76 C67 83 54 84 48 78 Z", TONGUE)}${F("M45 66.4 l6 1.4 l-3.4 5 Z M73 65.6 l5.4 -2.4 l.4 6 Z", "#fff")}
    </g>`; },

  // ── Insectoid — mantis-like star traveller standing up: wide triangular head, folded raptor arms, leaf wings ──
  insectoid: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 35)}
    ${two(`<g class="tail-wag">${P("M54 58 C40 62 24 78 20 100 C34 102 48 92 56 76 Z", tint(c.body, .55), c.line, 2)}${S("M50 64 C40 74 30 86 24 97 M50 74 C44 82 38 88 32 94", c.line, 1.3, .5)}</g>` + tube("M53 86 L42 92 L38 105", c.shade, c.line, 4.6) + S("M38 106 L32 107", c.line, 4))}
    <g class="breathe">${P("M60 72 C49 73 46 82 48 92 C50 101 55 107 60 109 C65 107 70 101 72 92 C74 82 71 73 60 72 Z", c.shade, c.line)}${S("M49.6 83 C56 86 64 86 70.4 83 M50 92 C56 95 64 95 70 92 M53.6 100 C57 102 63 102 66.4 100", c.line, 1.6, .6)}
      ${P("M54 46 H66 C70 54 71 66 68 76 C64 79 56 79 52 76 C49 66 50 54 54 46 Z", c.body, c.line)}${F("M57 50 H63 C65 58 65 68 63 74 H57 C55 68 55 58 57 50 Z", B)}</g>
    ${two(tube("M52 56 C44 58 38 62 36 68", c.body, c.line, 5) + P("M32 70 C28 62 26 50 30 40 C36 44 40 54 40 66 C39 72 34 74 32 70 Z", c.body, c.line, 2.2) + F("M40 62 l5 -2 l-5.6 -2 Z M39.4 55 l5 -2.6 l-6 -1 Z", c.line) + P("M31 41 C36 34 44 32 51 36 C45 38 41 42 37 47 Z", c.shade, c.line, 2))}
    <g class="head-tilt">
      ${two(tube("M53 18 C50 11 42 8 33 9", c.shade, c.line, 2.4) + D(32, 9.4, 2.6, GOLD, c.line, 1.5))}
      ${P("M60 14 C48 14 34 15 28 22 C28 31 42 37 48 44 C52 51 56 54 60 54 C64 54 68 51 72 44 C78 37 92 31 92 22 C86 15 72 14 60 14 Z", c.body, c.line)}
      <g class="blink">${P("M46 19 C36 16 28 19 27 25 C28 33 38 38 47 38 C52 34 52 23 46 19 Z", INK, c.line, 2)}${P("M74 19 C84 16 92 19 93 25 C92 33 82 38 73 38 C68 34 68 23 74 19 Z", INK, c.line, 2)}${D(38, 23.6, 2.8, "#fff")}${D(45, 32, 1.4, "#fff")}${D(79, 23.6, 2.8, "#fff")}${D(74.6, 32, 1.4, "#fff")}</g>
      ${D(60, 23, 2.4, GLOW, c.line, 1.4)}${S("M55 45 Q60 48.6 65 45 M57 50 L55 54 M63 50 L65 54", eyeInk(c), 2)}
    </g>`; },

  // ── Crystal Alien — living mineral: a cluster of faceted crystals with a bright face, loose shards for hands ──
  crystalalien: (c) => { const L = tint(c.body, .6), M = tint(c.body, .25), K = deepen(c.shade, .18); return `
    ${floorShadow(60, 107, 40)}
    ${two(`${P("M46 58 L24 36 L24 20 L34 14 L50 30 Z", c.shade, c.line)}${F("M25.6 21 L33 16.4 L42 38 L38 45 L25.6 35 Z", M)}${S("M34 14 L43 40", c.line, 1.4, .6)}${P("M56 82 L40 84 L36 98 L28 108 H54 L58 98 Z", c.shade, c.line)}${F("M41.6 86 L49 85 L46 99 L41 106.6 H32 L37.6 99 Z", M)}`)}
    <g class="tail-wag">${two(`${P("M42 56 L24 58 L18 68 L26 76 L42 72 Z", c.shade, c.line)}${F("M25 60 L40 58 L41 64 L21 68 Z", M)}${P("M18 66 L8 80 L10 94 L18 100 L26 90 L28 75 Z", c.body, c.line)}${F("M17.4 69 L9.8 80.6 L11.4 93 L17 88 Z", L)}${S("M18 67 L17 89 L18 99", c.line, 1.4, .6)}`)}</g>
    <g class="breathe">
      ${P("M60 6 L82 28 L86 74 L72 92 H48 L34 74 L38 28 Z", c.body, c.line)}
      ${F("M60 8 L39.4 28.6 L37 48 L48 40 Z", L)}${F("M60 8 L80.6 28.6 L83 48 L72 40 Z", c.shade)}${F("M37 48 L48 40 L46 76 L49 91 L35.4 73.6 Z", M)}${F("M83 48 L72 40 L74 76 L71 91 L84.6 73.6 Z", K)}${F("M60 8 L48 40 H72 Z", M)}${F("M46 76 H74 L71 90.8 H49 Z", c.shade)}
      ${S("M60 8 L48 40 H72 L60 8 M48 40 L36.6 48.4 M72 40 L83.4 48.4 M48 40 L46 76 H74 L72 40 M46 76 L35 74 M46 76 L49 91 M74 76 L85 74 M74 76 L71 91", c.line, 1.5, .5)}
      ${F("M42 30 L55 16 L49 32 L41 38 Z", "#fff", .75)}${F("M60 78.6 L65 83.4 L60 88.8 L55 83.4 Z", GLOW)}
      ${look(c, 52.6, 54, 4.8)}${look(c, 67.4, 54, 4.8)}${S("M48 45.4 L56 47 M72 45.4 L64 47", c.line, 2)}${P("M54 64 H66 L63 71 H57 Z", MAW, c.line, 1.8)}${F("M56 65 H64 L63 67.4 H57 Z", "#fff")}
    </g>
    ${star(12, 44, 6)}${star(108, 46, 5)}${star(92, 11, 4)}`; },

  // ── Floating Brain — pure mind adrift: two folded halves, calm face, a curling spinal tail and a spark of thought ──
  floatingbrain: (c) => { const B = belly(c); return `
    <g class="tail-wag">${tube("M62 72 C60 82 70 86 70 94 C70 104 54 108 46 102", c.shade, c.line, 8)}${S("M59 80 L66 77 M64 88 L73 85 M66 97 L74 96 M60 100 L63 108 M51 99 L49 107", c.line, 2)}</g>
    <g class="breathe">
      ${P("M60 13 C52 6 40 9 37 16 C26 15 19 23 21 31 C11 35 9 47 15 54 C12 64 21 73 31 71 C37 79 50 80 57 74 C64 82 78 80 84 73 C95 76 105 67 104 57 C112 51 111 37 101 33 C102 22 93 15 83 17 C79 8 67 6 60 13 Z", c.body, c.line)}
      ${F("M24 60 C32 70 48 66 58 72 C70 66 88 72 100 58 C101 66 94 72 84 69 C77 76 64 78 57 71 C50 76 38 75 32 68 C28 68 24 65 24 60 Z", c.shade, .7)}
      ${S("M60 14 C57 20 63 25 60 31 C58 34 60 37 60 39 M37 17 C44 16 49 20 47 26 M22 31 C29 28 35 32 33 38 C31 41 27 41 25 39 M47 32 C41 32 40 38 44 40 M16 54 C21 56 26 53 25 48 M83 18 C76 16 71 20 73 26 M100 33 C93 29 86 32 87 38 C89 42 94 42 96 39 M73 32 C79 31 81 37 77 40 M104 56 C98 58 94 54 95 49 M31 70 C30 65 33 62 37 63 M84 72 C86 67 83 63 79 64", c.line, 2.2, .75)}
      ${F("M39 20 C32 21 27 25 27 29 C31 25 36 24 42 24 Z M66 14 C71 11 77 13 78 17 C74 15 70 16 67 18 Z", tint(c.body, .6), .9)}
      ${look(c, 47, 51, 5.4)}${look(c, 73, 51, 5.4)}${S("M55 59 Q60 63.6 65 59", eyeInk(c), 2.4)}${D(38.6, 58, 3, "#f29c9c")}${D(81.4, 58, 3, "#f29c9c")}
    </g>
    ${P("M92 78 L84 90 L91 90 L86 102 L100 87 L93 87 L99 78 Z", GOLD, "#a8741c", 1.8)}${P("M26 80 L20 89 L25.6 89 L22 98 L33 86 L27.6 86 L32 80 Z", GOLD, "#a8741c", 1.8)}`; },

  // ── Eyestalk — squat bulb that sees round corners: three long stalks at different heights, wide smile, webbed feet ──
  eyestalk: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 37)}
    ${two(P("M44 88 C38 92 37 97 37 100 C28 100 25 104 27 108 H54 C57 104 56 96 56 92 Z", c.shade, c.line) + S("M33 107 v-3 M39.6 107 v-3", c.line, 1.6))}
    <g class="tail-wag">${tube("M44 66 C38 56 28 54 25 42", c.body, c.line, 7)}${D(24, 33, 13, c.body, c.line, 2.4)}${D(24, 33, 9.4, "#fff", c.line, 1.8)}${ceye(25.6, 34, 5)}</g>
    <g class="tail-wag">${tube("M76 66 C84 60 92 62 95 54", c.body, c.line, 7)}${D(97, 47, 12, c.body, c.line, 2.4)}${D(97, 47, 8.6, "#fff", c.line, 1.8)}${ceye(95.4, 48, 4.6)}</g>
    <g class="head-tilt">${tube("M60 66 C56 54 66 44 61 32", c.body, c.line, 8)}${S("M59 53 L63 54 M61 45 L65 46", c.shade, 2)}${D(62, 23, 15, c.body, c.line, 2.4)}${D(62, 23, 11, "#fff", c.line, 1.8)}${ceye(62, 24.4, 6)}</g>
    <g class="breathe">
      ${P("M60 58 C40 58 30 70 30 82 C30 95 42 101 60 101 C78 101 90 95 90 82 C90 70 80 58 60 58 Z", c.body, c.line)}
      ${F("M35 88 C40 96 48 99 60 99 C72 99 80 96 85 88 C76 93 68 94 60 94 C52 94 44 93 35 88 Z", B)}
      ${F("M54 61 C44 62 37 68 35 76 C41 70 48 67 57 66 Z", tint(c.body, .5), .8)}
      ${P("M42 77 C52 82 68 82 78 77 C77 88 70 92 60 92 C50 92 43 88 42 77 Z", MAW, c.line, 2.2)}${F("M48 79.4 L53 86 L57 80.8 Z M72 79.4 L67 86 L63 80.8 Z", "#fff")}${F("M53 89.6 C56 86 64 86 67 89.6 C63 91.4 57 91.4 53 89.6 Z", TONGUE)}
      ${D(74, 67, 2.6, c.shade)}${D(80, 72, 1.8, c.shade)}
    </g>`; },

  // ── Slime Alien — see-through jelly person in its own puddle: bubbles and a swallowed planet inside, arms waving ──
  slimealien: (c) => { const L = tint(c.body, .55); return `
    ${P("M8 100 C10 92 26 90 40 90 H82 C98 90 110 94 112 101 C110 109 90 110 60 110 C30 110 10 109 8 100 Z", c.shade, c.line)}${S("M18 101 C24 97 32 96 38 96 M88 103 C94 103 100 102 104 100", L, 2.4)}
    ${two(`<g class="tail-wag">${P("M42 66 C32 68 22 60 21 48 C19 45 17 40 21 36 C27 34 32 39 30 45 C31 52 37 55 46 54 Z", c.body, c.line)}</g>`)}
    <g class="breathe">
      ${P("M60 9 C42 9 33 20 34 34 C35 46 41 50 39 62 C37 78 30 88 24 96 C34 101 44 96 50 102 C56 106 64 106 70 101 C76 96 88 101 96 96 C90 88 83 78 81 62 C79 50 85 46 86 34 C87 20 78 9 60 9 Z", c.body, c.line)}
      ${F("M60 15 C47 15 40 23 41 34 C42 45 47 50 46 62 C45 76 40 86 36 92 C42 94 48 92 54 97 C58 99 62 99 66 97 C72 92 78 94 84 92 C80 86 75 76 74 62 C73 50 78 45 79 34 C80 23 73 15 60 15 Z", L, .6)}
      ${F("M48 17 C42 20 39 27 40 34 C43 27 47 23 54 20 C54 17 51 16 48 17 Z", "#fff", .85)}
      ${D(59, 77, 8, "#f5a65b", c.line, 1.8)}${S("M47 80.6 C54 83 66 78 71.6 72", "#fff", 2.6)}${D(70, 88, 2.6, "#fff", c.line, 1.3)}${D(48, 90, 2, "#fff", c.line, 1.2)}${D(66, 62, 2.4, "#fff", c.line, 1.3)}${D(52, 63, 1.7, "#fff", c.line, 1.2)}
      ${ceye(50, 36, 5)}${ceye(70, 36, 5)}${P("M54 45 H66 C66 51 63 53 60 53 C57 53 54 51 54 45 Z", MAW, c.line, 1.8)}
    </g>`; },

  // ── Bug-Eyed Alien — all eyes: two enormous faceted compound eyes, tiny striped body, feeler nose, stubby limbs ──
  bugeyedalien: (c) => { const B = belly(c), facet = `<g class="blink">${D(35, 42, 24, "#e2475b", c.line, 2.6)}${S("M35 18 V66 M23 21 V63 M47 21 V63 M14 32 L56 54 M14 52 L56 30 M23 21 L54 38 M16 45 L47 63 M47 21 L16 39 M54 46 L23 63", "#8d1f33", 1.3, .7)}</g>`; return `
    ${floorShadow(60, 107, 27)}
    ${two(P("M57 94 H47 V101 C42 102 40 105 41 108 H56 Z", c.shade, c.line) + `<g class="tail-wag">${tube("M46 80 C36 82 30 88 31 95", c.shade, c.line, 5)}${D(31, 96, 3.4, c.body, c.line, 2)}</g>`)}
    <g class="breathe">${P("M60 62 C47 64 42 74 42 84 C42 95 50 101 60 101 C70 101 78 95 78 84 C78 74 73 64 60 62 Z", c.body, c.line)}${F("M43 84 C54 88 66 88 77 84 L77 89 C66 94 54 94 43.6 89 Z M46 74 C55 78 65 78 74 74 L76 78 C66 82 54 82 44 78 Z", B)}</g>
    <g class="head-tilt">
      ${two(tube("M56 22 C54 14 50 10 46 9", c.shade, c.line, 2.6) + D(45, 9.6, 3, GOLD, c.line, 1.6))}
      ${P("M60 18 C48 18 42 30 42 44 C42 60 48 71 60 71 C72 71 78 60 78 44 C78 30 72 18 60 18 Z", c.body, c.line)}
      ${facet}${mirror(facet)}${F("M20 34 C22 27 28 23 34 23 C32 28 27 33 20 34 Z M70 34 C72 27 78 23 84 23 C82 28 77 33 70 34 Z", "#fff", .8)}
      ${P("M60 48 C56 48 55 53 57 56 H63 C65 53 64 48 60 48 Z", c.shade, c.line, 1.8)}${S("M53 62 Q60 67.6 67 62", eyeInk(c), 2.4)}
    </g>`; },

  // ── Reptilian — lizard person in office clothes: dark suit, red tie, slit yellow eyes, crest, briefcase and tail ──
  reptilian: (c) => { const B = belly(c), SUIT = "#46506a", SL = "#1f2636", eyeL = `<g class="blink">${P("M38 35 C42 28 50 28 54 35 C50 41 42 41 38 35 Z", GOLD, c.line, 2)}${P("M46 30.6 C48 33 48 37 46 39.4 C44 37 44 33 46 30.6 Z", INK, INK, .8)}</g>`; return `
    ${floorShadow(62, 107, 40)}
    <g class="tail-wag">${P("M72 96 C88 100 100 94 102 82 C103 74 99 69 104 62 C112 70 114 84 108 95 C101 107 86 109 70 107 Z", c.body, c.line)}${S("M93 104 L91 98 M103 98 L99 94 M108 86 L103 85", c.line, 1.6, .55)}</g>
    ${two(P("M58 88 H43 L42 101 C37 102 34 105 35 108 H57 Z", SL, INK, 2))}
    ${tube("M44 68 C35 74 32 80 32 86", SUIT, SL, 9)}${tube("M76 68 C86 72 88 78 80 84", SUIT, SL, 9)}
    <g class="breathe">${P("M46 60 H74 C81 66 82 80 79 96 H41 C38 80 39 66 46 60 Z", SUIT, SL)}${P("M52 59 H68 L60 82 Z", "#fff", SL, 1.8)}${P("M58 64 H62 L64.6 77 L60 83 L55.4 77 Z", "#d6404f", "#7d1c2a", 1.5)}${S("M52 60 L56 72 L60 83 L64 72 L68 60 M60 84 V95", SL, 2)}${D(63.6, 89, 1.2, STEEL)}</g>
    ${D(79, 85, 5, c.body, c.line, 2.2)}
    ${P("M20 90 H42 C44 90 45 91 45 93 V105 H17 V93 C17 91 18 90 20 90 Z", "#a56a3a", "#5b3518", 2.2)}${S("M17 97 H45", "#5b3518", 1.6)}${F("M29 95 H33 V99.4 H29 Z", GOLD)}${P("M27 90 C27 84 37 84 37 90", "none", "#5b3518", 2.4)}${D(32, 85, 4.6, c.body, c.line, 2.2)}
    <g class="head-tilt">
      ${P("M42 20 L44 9 L52 15 L60 6.6 L68 15 L76 9 L78 20 Z", c.shade, c.line)}
      ${P("M60 13 C44 13 34 22 34 34 C34 42 38 46 38 52 C40 61 50 65 60 65 C70 65 80 61 82 52 C82 46 86 42 86 34 C86 22 76 13 60 13 Z", c.body, c.line)}
      ${F("M41 51 C50 45 70 45 79 51 C77 60 68 62.6 60 62.6 C52 62.6 43 60 41 51 Z", B)}
      ${eyeL}${mirror(eyeL)}${D(43, 33, 1.3, "#fff")}${D(71, 33, 1.3, "#fff")}${S("M37 29 L53 31 M83 29 L67 31", c.line, 2.6)}
      ${D(56.6, 46, 1.2, c.line)}${D(63.4, 46, 1.2, c.line)}${S("M44 53 C52 57.6 68 57.6 76 53", INK, 2.2)}${D(52, 20, 1.8, c.shade)}${D(60, 22, 2.2, c.shade)}${D(68, 20, 1.8, c.shade)}
    </g>`; },

  // ── Star Spawn — sleepy winged godling from between the stars: tentacle beard, small bat wings, sitting with a star ──
  starspawn: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 41)}
    ${two(`<g class="tail-wag">${P("M44 66 C38 54 28 44 9 38 C7 48 9 56 14 62 L20 60 C19 68 22 74 28 78 L32 74 C34 80 40 84 46 84 Z", c.shade, c.line)}${S("M42 68 C34 58 24 48 11 40 M43 74 C36 68 28 63 20 60", c.line, 1.6, .55)}</g>`)}
    <g class="breathe">${P("M60 54 C42 56 34 72 34 88 C34 101 46 107 60 107 C74 107 86 101 86 88 C86 72 78 56 60 54 Z", c.body, c.line)}${F("M60 70 C50 70 44 78 44 88 C44 98 50 104 60 104 C70 104 76 98 76 88 C76 78 70 70 60 70 Z", B)}${S("M46 94 C54 98 66 98 74 94 M50 100.6 C56 103 64 103 70 100.6", c.line, 1.5, .4)}</g>
    ${two(P("M44 92 C34 88 24 94 24 102 C24 108 32 109 40 108 C48 108 52 104 50 98 Z", c.body, c.line) + S("M28 107 L29 102 M34 108 L35 103", c.line, 1.6) + tube("M42 74 C36 82 42 90 50 88", c.body, c.line, 7))}
    ${P("M60 76 L63.6 83.6 L72 84.6 L66 90.4 L67.6 98.6 L60 94.6 L52.4 98.6 L54 90.4 L48 84.6 L56.4 83.6 Z", GOLD, "#a8741c", 2)}${D(47.6, 88, 3.6, c.body, c.line, 2)}${D(72.4, 88, 3.6, c.body, c.line, 2)}
    <g class="head-tilt">
      ${two(tube("M44 50 C40 58 38 64 32 64", c.body, c.line, 6) + tube("M50 54 C48 64 48 70 42 72", c.body, c.line, 6))}${tube("M57 56 C56 66 58 70 54 75", c.body, c.line, 6)}${tube("M65 56 C66 64 62 70 66 74", c.body, c.line, 6)}
      ${P("M60 8 C40 8 30 20 30 34 C30 44 35 50 40 54 C44 58 50 57 53 59 C57 62 63 62 67 59 C70 57 76 58 80 54 C85 50 90 44 90 34 C90 20 80 8 60 8 Z", c.body, c.line)}
      ${F("M54 12 C42 13 35 21 34 32 C40 23 47 18 57 17 Z", tint(c.body, .5), .8)}${D(70, 16, 2.6, c.shade)}${D(78, 22, 2, c.shade)}${D(63, 20, 1.8, c.shade)}
      ${look(c, 46, 39, 5.4)}${look(c, 74, 39, 5.4)}${S("M38 32 C42 29 48 30 52 34 M82 32 C78 29 72 30 68 34", c.line, 2.8)}${S("M56 48 Q60 51 64 48", eyeInk(c), 2.2)}
    </g>`; },

  // ── Void Crawler — many-legged night creeper: segmented body arched up in an S, starry back, six pale glowing eyes ──
  voidcrawler: (c) => { const V = deepen(c.shade, .42), seg = [[20, 90, 9], [32, 95, 10.4], [46, 95, 11.6], [59, 88, 12.6], [67, 75, 13.4], [68, 60, 14]], leg = (d) => S(d, c.line, 5.4) + S(d, tint(c.body, .15), 2.4); return `
    ${floorShadow(48, 107, 42)}
    <g class="tail-wag">${P("M20 84 C12 82 8 76 8 68 C14 72 20 74 24 82 Z", tint(c.body, .15), c.line, 2)}${P("M14 92 C8 92 6.6 86 7 82 C12 84 16 86 18 90 Z", tint(c.body, .15), c.line, 2)}</g>
    ${leg("M26 98 L20 107 M38 101 L34 108 M50 102 L50 109 M62 97 L68 107")}
    ${leg("M78 82 C88 82 90 88 88 95 M80 70 C92 68 97 74 96 82 M56 64 C46 62 42 68 42 75 M54 76 C46 76 43 79 42 84")}
    <g class="breathe">${seg.map(([x, y, r]) => D(x, y, r, V, tint(c.body, .1), 2.4)).join("")}
      ${star(20, 88, 3)}${star(34, 93, 3.6)}${star(47, 98, 2.8)}${star(58, 86, 4)}${star(69, 76, 3)}${D(27, 97, 1, STAR)}${D(42, 91, 1.1, STAR)}${D(52, 93, .9, STAR)}${D(63, 81, 1, STAR)}${D(61, 71, 1.1, STAR)}${D(75, 69, 1, STAR)}</g>
    <g class="head-tilt">
      ${tube("M58 20 C54 12 46 9 38 11", tint(c.body, .15), c.line, 3)}${tube("M82 18 C86 10 94 8 102 11", tint(c.body, .15), c.line, 3)}${D(37, 11.6, 3.4, GLOW, c.line, 1.6)}${D(103, 11.6, 3.4, GLOW, c.line, 1.6)}
      ${P("M71 14 C55 14 46 25 47 38 C48 51 59 59 71 59 C83 59 94 51 95 38 C96 25 87 14 71 14 Z", V, tint(c.body, .1), 2.6)}
      <g class="blink">${D(62, 38, 6, GLOW)}${D(80, 38, 6, GLOW)}${D(63, 38.6, 2.6, INK)}${D(79, 38.6, 2.6, INK)}${D(55, 29, 2.4, GLOW)}${D(87, 29, 2.4, GLOW)}${D(65, 25, 2.2, GLOW)}${D(77, 25, 2.2, GLOW)}</g>
      ${S("M63 49 Q71 54.6 79 49", GLOW, 2.4)}
    </g>`; },

  // ── Cosmic Jelly — space jellyfish: glassy bell circled by a planet's ring, smiling, ribbon arms trailing stars ──
  cosmicjelly: (c) => { const L = tint(c.body, .55); return `
    <g class="tail-wag">${tube("M36 60 C28 72 40 82 30 96", c.shade, c.line, 5)}${tube("M84 60 C92 72 80 82 90 96", c.shade, c.line, 5)}${tube("M48 64 C42 78 54 88 46 108", c.body, c.line, 6)}${tube("M72 64 C78 78 66 88 74 108", c.body, c.line, 6)}${P("M54 62 C50 74 60 80 55 90 C52 98 58 104 60 111 C62 104 68 98 65 90 C60 80 70 74 66 62 Z", L, c.line, 2)}</g>
    <g class="breathe">
      ${P("M24 42 C12 36 7 37 9 42 L20 50 Z M96 42 C108 36 113 37 111 42 L100 50 Z", GOLD, "#a8741c", 2)}
      ${P("M60 9 C36 9 22 26 22 46 C22 56 24 62 28 66 C33 70 37 64 42 66 C47 70 52 69 56 66 C59 64 62 64 65 66 C69 69 74 70 78 66 C83 64 87 70 92 66 C96 62 98 56 98 46 C98 26 84 9 60 9 Z", c.body, c.line)}
      ${F("M60 15 C42 15 30 28 29 42 C40 52 80 52 91 42 C90 28 78 15 60 15 Z", L, .45)}${F("M48 15 C37 19 30 28 29 38 C35 29 42 23 53 20 C54 16 51 14 48 15 Z", "#fff", .8)}
      ${star(76, 24, 4)}${star(63, 17, 2.8)}${star(84, 33, 2.6)}
      ${P("M9 39 C7 47 28 60 60 60 C92 60 113 47 111 39 C104 46 86 52 60 52 C34 52 16 46 9 39 Z", GOLD, "#a8741c", 2)}${S("M22 49 C32 54 46 56 60 56 C74 56 88 54 98 49", "#fff2c4", 1.8)}
      ${look(c, 48, 37, 5)}${look(c, 72, 37, 5)}${S("M55 43.6 Q60 47.6 65 43.6", eyeInk(c), 2.2)}
    </g>
    ${star(20, 82, 4)}${star(100, 80, 4.6)}${star(14, 104, 3)}${star(104, 104, 3.4)}`; },

  // ── Astro Hound — good dog on a spacewalk: glass bubble helmet, quilted white suit, paw badge, air hose, wagging ──
  astrohound: (c) => { const B = belly(c), W = "#eef2f7", WS = "#b9c4d2"; return `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${P("M76 94 C88 98 98 92 98 82 C98 76 94 72 98 67 C107 70 111 82 106 92 C100 104 88 107 76 105 Z", c.body, c.line)}</g>
    ${two(P("M44 88 C32 86 24 94 25 102 C26 108 34 108 42 108 H54 V96 Z", W, STEEL_D) + S("M27 102 H40", WS, 2.4))}
    <g class="breathe">${P("M46 62 H74 C82 72 84 88 80 104 H40 C36 88 38 72 46 62 Z", W, STEEL_D)}${F("M70 64 C78 74 79 90 76 102 H69 C73 90 74 76 70 64 Z", WS, .7)}
      ${P("M46 78 C44 88 45 98 46 102 C42 103 41 106 42 108 H58 V86 Z M74 78 C76 88 75 98 74 102 C78 103 79 106 78 108 H62 V86 Z", W, STEEL_D, 2.2)}${S("M46 98 H57 M63 98 H74", c.body, 4)}
      ${D(60, 77, 7, c.body, STEEL_D, 2)}${F("M56.6 79.6 C56.6 77 63.4 77 63.4 79.6 C63.4 82 56.6 82 56.6 79.6 Z", "#fff")}${D(56.6, 75, 1.3, "#fff")}${D(60, 73.6, 1.4, "#fff")}${D(63.4, 75, 1.3, "#fff")}</g>
    ${tube("M82 60 C92 64 92 78 80 82", "#f08a4b", "#8a4317", 3.6)}
    <g class="head-tilt">
      ${D(60, 36, 28.6, "#d9f1fb", STEEL_D, 2.6)}
      ${P("M44 22 C34 20 31 34 35 46 C38 51 44 48 46 42 Z M76 22 C86 20 89 34 85 46 C82 51 76 48 74 42 Z", c.shade, c.line, 2.2)}
      ${P("M60 14 C48 14 41 22 41 34 C41 38 42 41 43 44 C46 54 52 58 60 58 C68 58 74 54 77 44 C78 41 79 38 79 34 C79 22 72 14 60 14 Z", c.body, c.line, 2.2)}
      ${F("M60 15.6 C57 15.6 56.6 24 56 32 C50 36 46 41 48 47 C50 53 55 56 60 56 C65 56 70 53 72 47 C74 41 70 36 64 32 C63.4 24 63 15.6 60 15.6 Z", B)}
      ${look(c, 50, 32, 4.4)}${look(c, 70, 32, 4.4)}${P("M54.6 39 C56 36.6 64 36.6 65.4 39 C65 42.4 62 44 60 44 C58 44 55 42.4 54.6 39 Z", INK, INK, .8)}${S("M60 44 V46.6 C58 49.6 54 49.6 52.6 47.4 M60 46.6 C62 49.6 66 49.6 67.4 47.4", INK, 1.9)}${P("M57 49.4 H63 V52.6 C63 55 57 55 57 52.6 Z", TONGUE, "#a8434c", 1.2)}
      ${F("M39 25 C42 17 49 12 56 11 C50 15 45 20 43 27 Z", "#fff", .95)}${D(38.6, 32, 1.8, "#fff")}
      ${P("M38 60 C46 67 74 67 82 60 L84 65 C74 73 46 73 36 65 Z", STEEL, STEEL_D, 2.2)}${tube("M86 24 L94 14", STEEL, STEEL_D, 2)}${D(95.6, 12, 3.6, "#ff6b6b", STEEL_D, 1.8)}
    </g>`; },

  // ── Nebula Bug — star beetle seen from above: open wing cases holding a painted nebula, clear wings, lamp tail ──
  nebulabug: (c) => { const V = deepen(c.shade, .38), B = belly(c), side = `${tube("M42 58 L30 52 L26 43", c.shade, c.line, 3.4)}${tube("M44 72 L28 86 L26 96", c.shade, c.line, 3.4)}`; return `
    ${two(side)}
    ${two(`<g class="tail-wag">${P("M54 52 C40 60 30 80 36 100 C48 98 56 82 58 62 Z", "#dff4ff", c.line, 1.8)}${S("M53 60 C46 70 41 82 39 96 M54 72 C50 80 46 86 42 92", c.line, 1.2, .5)}</g>`)}
    <g class="breathe">${P("M60 48 C50 50 46 62 47 76 C48 88 54 96 60 97 C66 96 72 88 73 76 C74 62 70 50 60 48 Z", c.body, c.line)}${S("M48 72 C56 75 64 75 72 72 M49 81 C56 84 64 84 71 81", c.line, 1.6, .55)}
      ${P("M51 88 C54 91 66 91 69 88 C70 98 66 107 60 110 C54 107 50 98 51 88 Z", GOLD, "#a8741c", 2)}${F("M56 93 C58 94.6 62 94.6 64 93 C64 98 62 102 60 104 C58 102 56 98 56 93 Z", "#fffbe0")}</g>
    ${two(`<g class="tail-wag">${P("M55 46 C38 38 18 44 10 62 C6 74 12 86 24 88 C40 86 52 68 57 52 Z", V, c.line, 2.6)}${S("M47 52 C34 50 20 56 17 68 C16 78 26 80 32 74 C37 68 31 62 26 66", tint(c.body, .25), 4)}${S("M44 53 C33 52 23 58 20 67", tint(c.body, .7), 1.6)}</g>`)}
    ${star(40, 64, 4)}${star(17, 80, 3)}${star(29, 50, 2.6)}${star(80, 64, 4)}${star(103, 80, 3)}${star(91, 50, 2.6)}${D(36, 78, 1.1, STAR)}${D(84, 78, 1.1, STAR)}
    <g class="head-tilt">
      ${two(tube("M53 16 C48 8 40 7 34 12", c.shade, c.line, 2.6) + P("M36 8 L30 6.8 L32 13 L27 16 L36 17 Z", GOLD, "#a8741c", 1.6))}
      ${P("M44 46 C46 39 74 39 76 46 C76 56 70 60 60 60 C50 60 44 56 44 46 Z", c.shade, c.line)}
      ${P("M60 12 C46 12 39 21 39 31 C39 43 48 50 60 50 C72 50 81 43 81 31 C81 21 74 12 60 12 Z", c.body, c.line)}${F("M55 15 C47 16 43 21 42 28 C46 22 51 19 57 18 Z", tint(c.body, .55), .8)}
      ${look(c, 50, 32, 5.2)}${look(c, 70, 32, 5.2)}${S("M55 41 Q60 45 65 41", eyeInk(c), 2.2)}${D(43.8, 39, 2.2, "#f29c9c")}${D(76.2, 39, 2.2, "#f29c9c")}
    </g>`; },

  // ── Comet Rider — goggled little pilot astride an ice comet, scarf and flame tail streaming, one arm up ──
  cometrider: (c) => { const B = belly(c); return `
    <g class="tail-wag">${P("M70 70 C50 58 30 44 8 14 C10 32 14 42 20 50 C14 50 10 48 7 46 C11 60 20 68 28 73 C24 75 20 75 16 74 C26 90 44 100 66 102 Z", "#58b6ee", "#22689c")}${P("M72 76 C54 68 38 56 24 38 C28 52 36 62 42 68 C38 70 34 70 30 69 C40 82 52 92 68 96 Z", "#b9ecff", "#58b6ee", 1.4)}</g>
    <g class="tail-wag">${P("M66 48 C54 52 46 44 36 48 C38 41 34 38 30 36 C42 30 54 38 68 38 Z", "#e2475b", "#7d1c2a", 2)}</g>
    <g class="breathe">
      ${P("M64 68 C72 60 90 60 100 68 C112 76 114 92 105 101 C94 111 74 111 64 102 C54 92 55 76 64 68 Z", "#8fa9c4", "#3f5672")}${F("M60 90 C68 104 92 108 108 92 C104 104 92 107 82 107 C70 107 62 101 60 90 Z", "#5f7a98", .8)}${D(96, 81, 5.4, "#6d88a5", "#3f5672", 1.6)}${D(80, 97, 4.4, "#6d88a5", "#3f5672", 1.6)}${D(97, 96, 2.8, "#6d88a5", "#3f5672", 1.4)}${D(66, 88, 3, "#6d88a5", "#3f5672", 1.4)}
      ${P("M66 48 H86 C90 56 90 66 86 72 H64 C61 64 62 54 66 48 Z", c.body, c.line)}${F("M76 52 H85 C87 58 87 65 85 70 H76 C79 64 79 58 76 52 Z", B)}
      ${P("M66 64 C74 62 84 66 86 74 L88 84 C94 84 96 88 94 91 H80 L76 78 C70 78 64 76 63 72 Z", c.shade, c.line)}
      ${tube("M84 54 C94 52 99 44 98 35", c.body, c.line, 6)}${S("M98 35 L93 28 M98 35 L99 26 M98 35 L105 29", c.line, 5.2)}${S("M98 35 L93 28 M98 35 L99 26 M98 35 L105 29", c.body, 2.4)}${tube("M68 56 C62 64 66 72 74 72", c.body, c.line, 6)}
    </g>
    <g class="head-tilt">
      ${tube("M68 12 C66 8 60 7 56 9", c.shade, c.line, 2.4)}${D(55, 10, 3, GOLD, c.line, 1.6)}
      ${P("M73 10 C59 10 51 18 51 29 C51 41 61 49 74 49 C86 49 94 41 94 30 C94 18 86 10 73 10 Z", c.body, c.line)}
      ${S("M52 27 L94 27", "#5b3518", 4.4)}${P("M62 18 H86 C92 18 94 22 93 28 C92 34 88 37 83 37 C79 37 77 34 75.6 32 C74 34 71 37 67 37 C61 37 58 33 57.6 28 C57 22 58 18 62 18 Z", "#dff4ff", "#5b3518", 2.4)}${ceye(68, 28, 4.6)}${ceye(83.6, 28, 4.6)}${P("M69 40 H82 C82 45 79 46.6 75.6 46.6 C72 46.6 69 45 69 40 Z", MAW, c.line, 1.6)}
    </g>
    ${star(108, 50, 4.6)}${star(42, 20, 4)}${star(110, 14, 3)}`; },

  // ── Meteor Slug — slow star snail-kin: soft body under a burning cratered meteorite with glowing cracks, eyes on stalks ──
  meteorslug: (c) => { const B = belly(c), HOT = "#ff9a4a"; return `
    ${floorShadow(60, 107, 46)}
    <g class="tail-wag">${P("M34 84 C24 88 14 92 7 102 C10 108 24 108 38 107 Z", c.body, c.line)}</g>
    <g class="breathe">
      ${P("M18 100 C24 84 48 78 66 80 C70 68 70 54 80 48 C92 42 106 48 108 60 C109 70 104 76 104 84 C105 92 110 96 111 102 C110 108 100 108 90 108 H30 C20 108 14 106 18 100 Z", c.body, c.line)}
      ${F("M94 74 C98 84 100 92 109 102 C108 106 100 106 90 106 H30 C24 106 20 105 20 102 C44 104 78 104 90 96 C94 90 92 80 94 74 Z", B)}${S("M34 107 V102 M46 107 V102 M58 107 V102 M70 107 V101 M82 107 V100", c.line, 1.4, .4)}
      <g class="tail-wag">${P("M24 44 C16 36 24 28 20 16 C28 18 32 22 34 27 C36 20 42 16 41 7 C50 12 52 18 52 25 C56 22 60 20 61 14 C68 20 70 28 66 36 Z", HOT, "#c4501d", 2)}${F("M30 36 C27 32 30 29 29 26 C33 28 35 30 36 34 Z M43 28 C42 24 46 22 45 18 C49 21 50 25 49 29 Z", "#ffe08a")}</g>
      ${P("M20 84 L14 64 L20 44 L34 28 L50 24 L66 30 L78 46 L80 64 L74 82 L58 92 L36 92 Z", "#7d7484", "#37303f")}${F("M20 45 L34 29 L50 25.4 L64 31 L48 38 L34 50 L24 68 L15.6 64 Z", "#a89fb0", .9)}
      ${S("M50 25 L54 40 L46 52 L56 64 L50 78 L56 91 M56 64 L70 60 L79 66 M46 52 L32 58 L26 74", "#c4501d", 5)}${S("M50 26 L54 40 L46 52 L56 64 L50 78 L55 90 M56 64 L70 60 L78 65 M46 52 L32 58 L27 73", HOT, 2.4)}
      ${D(34, 42, 5, "#5f5767", "#37303f", 1.7)}${D(66, 46, 4.4, "#5f5767", "#37303f", 1.7)}${D(38, 76, 5.4, "#5f5767", "#37303f", 1.7)}${D(66, 74, 3.6, "#5f5767", "#37303f", 1.7)}${D(22, 62, 2.8, "#5f5767", "#37303f", 1.5)}
    </g>
    <g class="head-tilt">${tube("M86 52 C84 42 80 38 81 30", c.body, c.line, 5)}${tube("M99 52 C101 44 104 40 103 32", c.body, c.line, 5)}${D(81, 24, 8, "#fff", c.line, 2.3)}${D(104, 26, 7.6, "#fff", c.line, 2.3)}${ceye(82.6, 25, 4.4)}${ceye(103, 27, 4.2)}</g>
    ${S("M88 66 Q96 73 104 65", eyeInk(c), 2.6)}${D(84, 63, 2.8, "#f29c9c")}`; },

  // ── Galaxy Squid — star-drifter swimming aslant: arrow-finned mantle with a spiral galaxy, two long club arms ──
  galaxysquid: (c) => { const V = deepen(c.shade, .3), L = tint(c.body, .6); return `
    <g class="tail-wag">${tube("M50 72 C34 74 30 88 12 84", c.shade, c.line, 5)}${P("M16 90 C8 92 6.6 82 10 77 C16 76 20 80 21 85 Z", c.body, c.line, 2)}${tube("M58 80 C54 92 42 94 44 106", c.shade, c.line, 5)}${P("M50 104 C52 112 42 114 37 110 C36 104 40 100 45 99 Z", c.body, c.line, 2)}</g>
    <g class="tail-wag">${tube("M46 66 C34 64 26 72 17 66 C13 61 17 57 21 59", c.body, c.line, 6.4)}${tube("M50 72 C40 78 38 88 27 92", c.body, c.line, 6.4)}${tube("M56 78 C50 86 52 94 60 100", c.body, c.line, 6.4)}${tube("M62 80 C62 92 72 92 72 104 C70 110 64 108 66 103", c.body, c.line, 6.4)}</g>
    <g class="breathe">
      ${P("M78 14 C90 6 104 7 113 7 C113 18 114 32 105 44 C98 42 80 26 78 14 Z", c.shade, c.line)}
      ${P("M110 10 C92 14 72 26 62 40 C52 46 42 54 42 64 C42 76 50 84 62 82 C72 80 78 70 82 60 C96 50 107 30 110 10 Z", c.body, c.line)}
      ${F("M107 14 C93 18 78 28 68 40 C70 47 75 53 82 56 C94 46 103 31 107 14 Z", V)}
      ${S("M86 36 C88 33 92 35 91 38.6 C89 43 81 42 80 36 C80 29 88 25 94 28", L, 2.6)}${S("M86 36 C84 39 80 38 82 34 C84 30 91 31 94 36", tint(c.body, .3), 1.6)}${D(87, 36.4, 2.2, STAR)}${star(100, 23, 3)}${star(76, 44, 2.8)}${D(92, 45, 1, STAR)}${D(76, 35, 1, STAR)}${D(84, 50, 1.1, STAR)}
      ${F("M46 62 C47 55 54 50 62 45 C58 51 52 57 50 64 Z", L, .75)}
    </g>
    ${look(c, 54, 63, 5)}${look(c, 69, 70, 5)}${S("M55 72.6 C57 76 60 77 63 76", eyeInk(c), 2.2)}
    ${star(22, 26, 5)}${star(46, 18, 3.4)}${star(102, 78, 4.6)}${star(90, 98, 3)}`; },
};

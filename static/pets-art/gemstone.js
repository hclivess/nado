// pets-art/gemstone.js — BESPOKE hand-drawn SVG art for GEMSTONE creatures (NADO Pets).
// Crystalline gem-themed beasts: a recognizable ANIMAL base dressed in faceted/crystal styling —
// angular facet planes (tint/deepen of the coat), sharp facet edge-lines, and star sparkle glints.
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120, animal centered ~ (60,64),
// within x,y ∈ [6,114]. Palette-driven: c.body (main) / c.shade (accent) / c.line (outline). Real hues
// are recoloured at hatch, so gem colours are NOT hardcoded — facets derive from c via tint()/deepen();
// only universal accents are fixed: sparkle glints #eafff4 / gold #ffd24a, horns #f2c94c, beaks #ff9a3c, teeth #fff.
// Animate: torso <g class="breathe">, head <g class="head-tilt">, tails/wings/fins <g class="tail-wag">.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, mirror, lum } from "../pets-draw.js";

// fixed crystalline accents that stay constant across coats
const SPK = "#eafff4", GLD = "#ffd24a", HORN = "#f2c94c", ICE = "#cdeaff", BEAK = "#ff9a3c";
// a 4-point sparkle glint (the "crystal shine")
const spark = (x, y, s, col = SPK) => `<path d="M${x} ${y - s} L${(x + s * 0.3).toFixed(1)} ${(y - s * 0.3).toFixed(1)} L${x + s} ${y} L${(x + s * 0.3).toFixed(1)} ${(y + s * 0.3).toFixed(1)} L${x} ${y + s} L${(x - s * 0.3).toFixed(1)} ${(y + s * 0.3).toFixed(1)} L${x - s} ${y} L${(x - s * 0.3).toFixed(1)} ${(y - s * 0.3).toFixed(1)} Z" fill="${col}"/>`;

// one outlined shape / one flat shape / one drawn line, all in the batch's outline weight
const S = (d, fill, c, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${c.line}" stroke-width="${w}" stroke-linejoin="round"/>`;
const F = (d, fill, o = 1) => `<path d="${d}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
// the glossy eye; on a dark coat it gets a pale rim, so the face never sinks into the fur
const ey = (c, x, y, r = 4) => (lum(c.body) < 0.36 ? `<ellipse cx="${x}" cy="${y}" rx="${(r + 1.5).toFixed(1)}" ry="${(r * 1.15 + 1.5).toFixed(1)}" fill="${tint(c.body, 0.62)}"/>` : "") + ceye(x, y, r);
// a small closed grin
const grin = (x, y, w = 5, col = INK) => `<path d="M${x - w} ${y} Q${x} ${(y + w * 0.9).toFixed(1)} ${x + w} ${y}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round"/>`;

export const ART_GEMSTONE = {
  // ── Ruby Golem — squat warrior cut from one great ruby: brilliant-cut torso, crested gem head, faceted fists held up ready
  rubygolem: (c) => {
    const L1 = tint(c.body, 0.35), D = deepen(c.shade, 0.2), arm = `${S("M36 58 L22 60 L14 70 L20 80 L32 74 Z", c.shade, c)}${S("M8 52 L16 44 H27 L33 52 L31 64 L22 70 L11 65 Z", c.body, c)}${F("M16.6 45.4 H26.4 L31 52 L21 55 Z", L1)}${F("M9.6 53 L21 55 L22 68.4 L12 64 Z", D, 0.5)}`;
    return `
    ${floorShadow(60, 107, 34)}
    <g class="breathe">
      ${S("M42 90 L56 94 V108 H36 L38 98 Z M78 90 L64 94 V108 H84 L82 98 Z", c.shade, c)}
      ${S("M34 52 H86 L96 66 L84 90 L60 100 L36 90 L24 66 Z", c.body, c)}
      ${F("M35 53.4 H85 L74 66 H46 Z", L1)}${F("M25.6 66.4 L34 54 L46 66 L60 98.4 L37 89 Z", D, 0.4)}${F("M46 66 H74 L60 98 Z", tint(c.body, 0.14))}
      ${L("M25 66 H95 M46 66 L60 98 L74 66 M36 89 L46 66 M84 89 L74 66", c.line, 1.3, 0.6)}
    </g>
    <g class="tail-wag">${arm}${mirror(arm)}</g>
    <g class="head-tilt">
      ${S("M60 6 L70 18 H50 Z", L1, c)}
      ${S("M44 17 H76 L86 31 L79 48 L60 58 L41 48 L34 31 Z", c.body, c)}
      ${F("M45 18.4 H75 L70 27 H50 Z", L1)}${F("M35.6 31 L44.4 19 L50 27 L42 47 Z", D, 0.4)}
      ${L("M35 31 L50 27 H70 L85 31", c.line, 1.3, 0.6)}
      ${ey(c, 50, 38, 4.8)}${ey(c, 70, 38, 4.8)}${L("M43 30.4 L55 33.6 M77 30.4 L65 33.6", INK, 2.4)}${grin(60, 47, 4.6)}
    </g>
    ${spark(92, 40, 5)}${spark(30, 26, 4, GLD)}`;
  },

  // ── Sapphire Sprite — tiny gem fairy: teardrop-cut hair, faceted dragonfly wings, petal skirt, wand with a spark (float)
  sapphiresprite: (c) => {
    const L1 = tint(c.body, 0.45), SK = tint(c.body, 0.78), wing = `${S("M54 60 L36 34 L12 26 L10 46 L28 62 Z", L1, c, 2.2)}${S("M54 64 L30 66 L16 82 L30 92 L50 78 Z", L1, c, 2.2)}${L("M12.6 28 L34 48 L54 60 M36 34 L34 48 L10 46 M16 82 L34 78 L54 64 M34 78 L30 92", c.line, 1.2, 0.6)}${F("M14 28 L34 35 L33 46 Z M18 82 L31 67.6 L34 77 Z", "#fff", 0.5)}`;
    return `
    ${floorShadow(60, 109, 14)}
    <g class="tail-wag">${wing}${mirror(wing)}</g>
    <g class="breathe">
      ${tube("M55 88 L54 101", SK, c.line, 4.4)}${tube("M65 88 L66 101", SK, c.line, 4.4)}${S("M49 103 Q54 97 59 103 Z M61 103 Q66 97 71 103 Z", c.body, c, 2)}
      ${S("M50 60 H70 L74 74 L84 86 L73 88 L68 95 L60 89 L52 95 L47 88 L36 86 L46 74 Z", c.body, c)}
      ${F("M51.6 61.4 H60 V88 L52.4 93 L48 87 L39 85 L47.4 75 Z", c.shade, 0.5)}${L("M46 74 H74 M53 75 L52 93 M67 75 L68 93", c.line, 1.3, 0.6)}
      ${tube("M51 66 L41 76", SK, c.line, 4)}${tube("M69 66 L82 58", SK, c.line, 4)}
      ${L("M80 66 L91 44", GLD, 2.6)}${spark(92.6, 39, 8, GLD)}
    </g>
    <g class="head-tilt">
      ${S("M60 7 L78 22 L84 42 L76 56 H44 L36 42 L42 22 Z", c.shade, c)}
      ${S("M41 42 C41 30 48 27 60 27 C72 27 79 30 79 42 C79 53 71 60 60 60 C49 60 41 53 41 42 Z", SK, c)}
      ${S("M60 7 L78 22 L82 38 L72 35 L66 26 L58 36 L48 34 L38 40 L42 22 Z", c.body, c, 2.2)}
      ${F("M60 9.6 L76 22.6 L66 24.6 L60 33 L56 24 L44 22.6 Z", L1)}
      ${ceye(51, 44.6, 4.8)}${ceye(69, 44.6, 4.8)}${grin(60, 52, 4)}
      <ellipse cx="45.6" cy="51" rx="2.8" ry="1.8" fill="#ff9db0" opacity=".7"/><ellipse cx="74.4" cy="51" rx="2.8" ry="1.8" fill="#ff9db0" opacity=".7"/>
    </g>`;
  },

  // ── Emerald Serpent — cobra cut from emerald: reared body with a spread faceted hood, step-cut gem on the brow, coils on the ground
  emeraldserpent: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.35), D = deepen(c.shade, 0.25);
    return `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${S("M88 98 C104 98 112 86 106 70 L100 78 C102 86 96 92 86 90 Z", c.shade, c)}${L("M97 93 L93 89 M105 86 L100 84", c.line, 1.4)}</g>
    <g class="breathe">
      ${S("M16 94 L24 83 L42 79 H78 L96 84 L102 94 L94 104 L76 108 H42 L24 105 Z", c.body, c)}
      ${F("M17.6 94 H100 L93 103 L76 106.6 H42 L25 103.6 Z", c.shade, 0.7)}${L("M34 82 L30 94 L36 106 M52 80 L50 94 L54 107 M70 80 L72 94 L68 107 M86 82 L90 94 L84 105", c.line, 1.3, 0.5)}
      ${S("M44 86 C38 74 48 66 46 54 H74 C72 66 82 74 76 86 L68 92 H52 Z", c.body, c)}
      ${F("M53 60 H67 C66 70 72 76 69 88 L66 90.6 H54 L51 88 C48 76 54 70 53 60 Z", B)}${L("M52 72 H68 M50.4 79 H69.6 M51 86 H69", c.line, 1.3, 0.5)}
    </g>
    <g class="head-tilt">
      ${S("M60 14 L80 18 L96 34 L94 52 L78 66 L60 70 L42 66 L26 52 L24 34 L40 18 Z", c.shade, c)}
      ${F("M41 19.4 L48 38 L43 64.4 L27.6 51 L25.6 34.6 Z M79 19.4 L72 38 L77 64.4 L92.4 51 L94.4 34.6 Z", c.body)}${F("M25.6 34.6 L41 19.4 L45 30 Z M94.4 34.6 L79 19.4 L75 30 Z", L1)}
      ${L("M25 35 L48 38 L43 65 M27 52 L46 48 M95 35 L72 38 L77 65 M93 52 L74 48", c.line, 1.3, 0.6)}
      ${L("M60 58 V68 L56 73 M60 68 L64 73", "#e8504f", 2.2)}
      ${S("M44 32 C44 18 50 12 60 12 C70 12 76 18 76 32 C76 46 72 60 60 60 C48 60 44 46 44 32 Z", c.body, c)}
      ${S("M55 17 H65 L68 21 V26 L65 30 H55 L52 26 V21 Z", L1, c, 1.6)}${F("M56.4 20 H63.6 V27 H56.4 Z", "#fff", 0.6)}
      ${ey(c, 51.6, 38, 4.2)}${ey(c, 68.4, 38, 4.2)}
      ${grin(60, 50, 5.4)}<circle cx="57.6" cy="46" r="0.9" fill="${INK}"/><circle cx="62.4" cy="46" r="0.9" fill="${INK}"/>
    </g>
    ${spark(24, 72, 4.4)}`;
  },

  // ── Diamond Beast — big-cat of cut diamond lying like a sphinx: faceted ruff, round brilliant on the brow, angular stripes, tufted tail
  diamondbeast: (c) => {
    const L1 = tint(c.body, 0.5), D = c.shade, paw = `${S("M34 78 L28 98 L22 102 V108 H46 L50 84 Z", c.body, c)}${L("M29 108 V103 M37 108 V103", c.line, 1.6)}`,
      ear = `${S("M34 26 L32 10 L48 14 L52 24 Z", c.body, c)}${F("M37 22 L36 13.6 L45 16.4 Z", D)}`;
    return `
    ${floorShadow(60, 107, 42)}
    <g class="tail-wag">${tube("M88 98 C108 100 112 84 104 70", c.body, c.line, 5.6)}${S("M104 74 L96 64 L103 52 L111 62 Z", L1, c, 2.2)}</g>
    <g class="breathe">
      ${S("M34 74 L52 64 H72 L92 74 L102 94 L96 108 H26 L22 92 Z", c.body, c)}
      ${F("M84 76 L91 75.6 L100.4 94 L95 106.4 H74 Z", D, 0.6)}${L("M84 72 L78 90 L74 107 M78 90 L101 94", c.line, 1.3, 0.5)}
      ${paw}${mirror(paw)}
      ${F("M50 72 H70 L66 92 L60 100 L54 92 Z", L1)}
    </g>
    <g class="head-tilt">
      ${ear}${mirror(ear)}
      ${S("M60 12 L78 18 L92 32 L98 48 L90 56 L88 68 L76 70 L68 80 L60 74 L52 80 L44 70 L32 68 L30 56 L22 48 L28 32 L42 18 Z", D, c)}
      ${F("M29.6 33 L40 30 L36 48 L24 47.6 Z M90.4 33 L80 30 L84 48 L96 47.6 Z M34 66.6 L40 58 L45 68.6 Z M86 66.6 L80 58 L75 68.6 Z", "#fff", 0.5)}
      ${S("M44 24 L60 20 L76 24 L84 40 L78 58 L66 66 H54 L42 58 L36 40 Z", c.body, c, 2.2)}
      ${S("M54.6 25 H65.4 L68.6 29 L60 37 L51.4 29 Z", ICE, c, 1.5)}${L("M51.4 29 H68.6 M57 29 L60 37 L63 29", c.line, 0.9, 0.7)}
      ${L("M39 38 L45 39 M38.6 46 L44 45.6 M81 38 L75 39 M81.4 46 L76 45.6 M46 27.6 L48 32.6 M74 27.6 L72 32.6", c.line, 2.2, 0.7)}
      ${ey(c, 50, 43, 4.6)}${ey(c, 70, 43, 4.6)}
      ${F("M50 54 L56 50 H64 L70 54 L66 64 H54 Z", "#fff", 0.7)}${F("M56 50 H64 L60 54.6 Z", "#e58a9b")}${L("M60 54.6 V57 Q57 61 53.6 58 M60 57 Q63 61 66.4 58", INK, 1.5)}
    </g>
    ${spark(16, 22, 5)}${spark(104, 26, 4, GLD)}`;
  },

  // ── Amethyst Wyrm — wingless ground dragon arched like a bridge: crystal points along the spine, two swept horns, short clawed legs
  amethystwyrm: (c) => {
    const L1 = tint(c.body, 0.5), B = belly(c), D = deepen(c.shade, 0.25), pt = (d) => S(d, L1, c, 2);
    return `
    ${floorShadow(60, 107, 42)}
    <g class="tail-wag">${S("M26 76 C16 76 8 66 10 52 L7.6 46 L15 35 L22 46 L17 52 C18 60 24 62 32 62 Z", c.shade, c)}${F("M9.6 46 L15 38 V49.6 Z", L1)}</g>
    <g class="breathe">
      ${pt("M26 60 L22 42 L36 52 Z")}${pt("M35 54 L36 30 L50 46 Z")}${pt("M49 48 L56 22 L66 47 Z")}${pt("M64 49 L74 32 L78 54 Z")}
      ${S("M42 82 L38 94 L42 106 H52 L52 94 L56 84 Z M76 84 L78 94 L74 106 H86 L88 92 L86 80 Z", D, c, 2.2)}
      ${S("M22 78 C18 58 38 44 58 45 C74 46 80 56 84 62 L98 66 C98 80 92 88 82 88 L78 92 L78 107 H63 L64 90 C56 86 48 86 42 90 L40 107 H25 L26 92 C24 88 22 84 22 78 Z", c.body, c)}
      ${F("M42 90 C48 84 58 82 68 86 C78 88 88 84 94 74 L97 68 C97.4 79 92 86.8 82 86.8 L78 90 C68 92 56 84 42 90 Z", B)}
      ${F("M27 70 C30 56 44 50 58 50 L48 60 L36 62 Z", L1, 0.6)}${L("M36 62 L48 60 L60 66 L74 60 M48 60 L58 50 M60 66 L62 78", c.line, 1.3, 0.5)}
      ${L("M29 107 V103 M35 107 V103 M67 107 V103 M73 107 V103", c.line, 1.7)}
    </g>
    <g class="head-tilt">
      ${S("M82 40 C72 39 63 33 60 21 C68 27 78 27 90 34 Z M92 35 C84 32 77 24 76 11 C82 19 92 21 101 32 Z", L1, c, 2.2)}${L("M69 32 L72 27 M76 36 L80 30 M83 24 L87 20.6 M90 29 L94 25.6", c.line, 1.3, 0.6)}
      ${S("M76 62 L74 46 L84 34 L98 32 L106 42 L113 50 L113 60 L104 66 L92 67 L88 74 Z", c.body, c)}
      ${F("M112 58.4 L104 64.6 L92 65.6 L88 72 L82 67 C90 62 102 62 112 54 Z", B)}
      ${F("M84.6 36 L97 33.6 L88 42 L77 45.6 Z", L1, 0.7)}
      ${ey(c, 94, 46.6, 4.6)}${L("M88 39.6 L98 40.6", c.line, 2.2)}
      <circle cx="109.6" cy="51.6" r="1.3" fill="${INK}"/>${L("M96 59.6 Q105 60 111 56", INK, 1.6)}${F("M103 59.4 L105 63 L107 58.4 Z", "#fff")}
    </g>
    ${spark(28, 26, 4.6)}${spark(104, 88, 3.6, GLD)}`;
  },

  // ── Opal Fox — fox curled up asleep-side-up: great tail wrapped round the front, milky fire of drifting opal colours, one ear cocked
  opalfox: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.3), op = (x, y, rx, ry, f, r = 0) => `<g transform="rotate(${r} ${x} ${y})"><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}" opacity=".6"/></g>`;
    return `
    ${floorShadow(60, 107, 46)}
    <g class="breathe">
      ${S("M24 94 C22 66 44 46 70 48 C96 50 110 70 108 90 C107 102 98 107 86 107 H40 C30 107 25 102 24 94 Z", c.body, c)}
      ${op(78, 62, 9, 4.4, "#ff9ec4", 20)}${op(92, 74, 7, 4, "#8fe3ff", 50)}${op(82, 78, 6, 3.4, "#ffe08a", 10)}${op(66, 58, 5.4, 3, "#b6f5c4", -20)}
      ${L("M74 88 C72 76 82 70 92 74", c.line, 1.8, 0.6)}
      ${S("M104 78 C116 92 106 108 88 108 H48 C36 109 26 104 27 96 C40 100 50 90 66 90 C82 90 92 96 104 78 Z", c.shade, c)}
      ${S("M52 93.6 C44 96 36 99.6 27 96 C26 104 36 109 48 108 H56 C50 104 50 98 52 93.6 Z", B, c, 2)}
      ${op(74, 99, 7, 3, "#8fe3ff", -6)}${op(90, 97, 5.6, 2.8, "#ff9ec4", -30)}
    </g>
    <g class="head-tilt">
      ${S("M20 48 L14 18 L38 32 Z", c.body, c)}${F("M22 42 L18.4 24.6 L32.6 33 Z", D)}
      ${S("M54 32 L78 14 L74 46 Z", c.body, c)}${F("M60 33 L74.4 20.4 L71.6 40 Z", D)}
      ${S("M14 54 C16 38 32 29 48 29 C64 29 76 38 78 52 L82 62 C74 72 62 78 52 86 Q46 90 40 86 C30 78 18 72 10 64 Z", c.body, c)}
      ${F("M12.4 63.4 C22 60 32 64 40 74 Q46 78 52 74 C60 64 70 60 79.6 61.4 C73 70 61 76.6 51 84.8 Q46 88 41 84.8 C31 77 19 71 12.4 63.4 Z", B)}
      ${op(46, 40, 8, 3.6, "#ffe08a", 0)}${op(32, 44, 4.6, 2.6, "#8fe3ff", -30)}${op(60, 42, 4.6, 2.6, "#ff9ec4", 30)}
      ${ey(c, 33, 57, 5)}${ey(c, 59, 57, 5)}
      ${F("M41.6 79 Q46 76 50.4 79 Q50 85 46 85.6 Q42 85 41.6 79 Z", INK)}
    </g>
    ${spark(96, 34, 6)}${spark(106, 52, 3.4, GLD)}`;
  },

  // ── Topaz Hound — floppy-eared scent hound sitting in profile, nose up: long faceted ears, gem collar, wagging tail
  topazhound: (c) => {
    const L1 = tint(c.body, 0.4), B = belly(c), D = deepen(c.shade, 0.15);
    return `
    ${floorShadow(56, 107, 36)}
    <g class="tail-wag">${S("M30 100 C16 98 8 86 10 70 C16 72 18 80 24 84 C30 88 36 88 40 90 Z", c.body, c)}${F("M11.4 73 C16 75 16.6 80 21 83 L13.6 86 C11 82 11 77 11.4 73 Z", B)}</g>
    <g class="breathe">
      ${S("M56 46 C46 56 32 66 28 82 C26 92 28 100 32 107 H56 L62 96 L66 107 H82 Q82 100 75 99 L76 80 C82 72 84 62 82 52 Z", c.body, c)}
      ${F("M80 56 C82 64 80 72 74.6 79 L74 92 C66 86 64 72 66 60 Z", B)}
      ${F("M31 82 L44 70 L52 82 L44 96 L31 96 Z", D, 0.3)}${F("M44 70 L56 60 L60 74 L52 82 Z", L1, 0.8)}${L("M31 82 L44 70 L56 60 M44 70 L52 82 L44 97 M52 82 L60 74", c.line, 1.3, 0.5)}
      ${S("M34 107 C32 94 44 86 54 92 C60 96 58 102 58 107 H64 Q64 101 58 100", "none", c, 2.2)}
      ${L("M70 107 V103 M76 107 V103", c.line, 1.7)}
    </g>
    <g class="head-tilt">
      ${S("M52 46 L84 54 L82 62 L48 54 Z", "#3b6ea8", c, 2.2)}${S("M70 57 L78 59.6 L76 69 L68 66 Z", GLD, c, 1.8)}
      ${S("M50 48 C44 30 56 16 74 17 C82 17 86 22 89 27 L107 29 Q113 34 109 41 L103 46 L88 50 C82 56 68 56 60 54 Z", c.body, c)}
      ${F("M108.6 39.6 L102.4 44.6 L87.6 48.6 C82 53.4 72 53.6 66 52 C78 48 86 40 96 40 Z", B)}
      ${S("M62 20 C50 18 42 28 40 42 C38 54 40 64 46 69 C56 66 62 54 64 42 Z", c.shade, c)}${F("M57 23 L60 40 L48 50 L43.6 42 C45 32 50 25 57 23 Z", L1, 0.5)}${L("M57 22 L60 40 L48 50 L46 68 M41 42 L48 50", c.line, 1.3, 0.5)}
      ${ey(c, 80, 32, 4.4)}${L("M75 24.6 Q80 22.4 85 25.4", c.line, 2)}
      ${F("M104 28 Q112 28 111.6 34 Q109 37.6 104.6 35 Z", INK)}
      ${L("M94 44 Q101 43.6 106 39.6", INK, 1.6)}
    </g>
    ${spark(28, 40, 5.4)}${spark(98, 74, 3.8, GLD)}`;
  },

  // ── Jade Turtle — ancient carved turtle walking: high domed shell with cloud-scroll carving, folded neck, sturdy legs, coin tassel
  jadeturtle: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.4), D = deepen(c.shade, 0.2);
    return `
    ${floorShadow(58, 107, 42)}
    <g class="tail-wag">${S("M22 82 L7 90 L20 94 L28 92 Z", c.shade, c)}</g>
    <g class="breathe">
      ${S("M34 84 H48 L46 104 H30 Z M70 84 H84 L88 104 H72 Z", D, c)}
      ${S("M22 82 L20 100 Q19 107 26 107 H38 Q42 106 41 101 L44 86 Z M76 86 L80 101 Q80 107 86 107 H96 Q102 106 100 100 L94 80 Z", c.body, c)}
      ${L("M26 107 V102 M32 107 V102 M87 107 V102 M94 107 V102", c.line, 1.7)}
      ${S("M14 80 C14 48 32 24 56 24 C80 24 96 48 97 80 C80 90 32 90 14 80 Z", c.shade, c)}
      ${S("M40 40 L56 31 L72 40 L74 58 L56 68 L38 58 Z", c.body, c, 2)}
      ${S("M34 44 L32 60 L20 72 C21 60 26 50 34 44 Z M78 44 L80 60 L92 72 C90 60 86 50 78 44 Z M36 63 L53 72.6 V83 C42 83 32 82 24 79 Z M76 63 L59 72.6 V83 C70 83 80 82 88 79 Z", c.body, c, 1.8)}
      ${L("M50 52 C46 48 50 42 56 44 C62 46 62 54 55 56 C48 58 44 54 43 50 M62 56 C66 56 69 52 67 48", L1, 2.4)}
      ${F("M22 66 C26 48 38 32 54 28 C44 36 32 48 28 62 Z", "#fff", 0.3)}
      ${S("M12 80 C30 90 82 90 99 80 Q101 88 92 90 C72 95 40 95 20 90 Q10 88 12 80 Z", L1, c)}
    </g>
    <g class="head-tilt">
      ${S("M84 84 C94 82 92 70 90 62 C86 50 94 42 103 43 C112 44 115 52 113 60 C112 67 107 70 104 70 C106 82 100 92 88 92 Z", c.body, c)}
      ${L("M95 76 Q100 77 104 75 M93 83 Q98 85 102 82", c.line, 1.4, 0.6)}
      ${ey(c, 103, 54, 4.2)}${L("M97.6 48 Q102 45.6 107 48.4", c.line, 2)}
      ${L("M103 63.6 Q109 65 112.6 60", INK, 1.6)}
      ${F("M94 70 Q99 73 104 71.4 L103 76 Q98 77 94.6 75 Z", "#d8443c")}
    </g>
    ${spark(22, 32, 5)}${spark(90, 28, 3.6, GLD)}`;
  },

  // ── Onyx Panther — polished black cat stalking low: shoulders up, head down, long hooked tail, banded onyx sheen and amber eyes
  onyxpanther: (c) => {
    const L1 = tint(c.body, 0.3), L2 = tint(c.body, 0.16), D = c.shade, AM = "#ffb52e";
    return `
    ${floorShadow(60, 107, 46)}
    <g class="tail-wag">${tube("M26 64 C12 62 6 46 14 34 C18 28 26 30 25 36", c.body, c.line, 6)}</g>
    <g class="breathe">
      ${S("M36 80 L42 92 L36 106 H49 L52 92 L48 78 Z M72 82 L82 92 L88 106 H100 L94 90 L84 78 Z", D, c)}
      ${S("M22 70 C22 56 34 50 46 52 C56 54 62 50 70 44 C80 38 92 44 94 56 C96 68 90 80 80 84 L76 94 L78 107 H63 L63 94 L60 84 C54 82 48 82 42 84 L32 94 L33 107 H18 L19 92 L26 82 C23 78 22 74 22 70 Z", c.body, c)}
      ${F("M27 66 C30 56 42 56 52 58 C62 58 68 50 76 48 C70 58 62 64 50 64 C40 64 32 62 27 66 Z", L1)}${F("M30 76 C40 70 54 74 64 70 C74 66 82 58 88 56 C86 68 76 76 64 78 C52 80 40 76 30 80 Z", L2)}
      ${L("M22 107 V103 M28 107 V103 M67 107 V103 M73 107 V103", c.line, 1.8)}
    </g>
    <g class="head-tilt">
      ${S("M76 50 L74 34 L88 42 Z M100 42 L111 33 L111 50 Z", c.body, c)}${F("M79 46 L77.6 38 L84.6 42.4 Z M104 43 L109 38.6 L109 46 Z", L1)}
      ${S("M72 60 C72 46 82 39 94 39 C106 39 114 47 114 59 C114 71 106 81 94 81 C82 81 72 72 72 60 Z", c.body, c)}
      ${F("M78 50 C82 43 90 41 98 42 C92 46 84 48 80 56 Z", L1)}
      <g class="blink">${[84, 103].map((x) => `<ellipse cx="${x}" cy="59" rx="5" ry="4.6" fill="${AM}"/><ellipse cx="${x}" cy="59" rx="1.7" ry="4" fill="${INK}"/><circle cx="${x - 1.8}" cy="57.2" r="1.2" fill="#fff"/>`).join("")}</g>
      ${L("M78 53.4 L89 55.6 M109 53.4 L98 55.6", c.line, 2.4)}
      ${F("M83 71 Q86 65 94 66 Q102 65 105 71 Q102 79.4 94 79.4 Q86 79.4 83 71 Z", L1)}${F("M90 66 H98 L94 70.6 Z", INK)}${L("M94 70 V72.6 Q91 76 87.6 73.6 M94 72.6 Q97 76 100.4 73.6", INK, 1.5)}
    </g>
    ${spark(50, 38, 5)}${spark(38, 28, 3.4, GLD)}`;
  },

  // ── Pearl Jelly — lustrous bell with a frilled rim: rainbow sheen, strings of little pearls for tentacles, curling oral arms (float)
  pearljelly: (c) => {
    const L1 = tint(c.body, 0.6), D = c.shade, pearls = (pts) => pts.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${L1}" stroke="${c.line}" stroke-width="1.6"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${(r * 0.3).toFixed(1)}" fill="#fff"/>`.replace(/(\d+\.\d)\d+/g, "$1")).join("");
    return `
    ${floorShadow(60, 109, 20)}
    <g class="tail-wag">
      ${tube("M50 62 C44 72 54 80 48 90 C45 96 48 101 53 101", D, c.line, 4.6)}${tube("M70 62 C76 72 66 80 72 90 C75 96 72 101 67 101", D, c.line, 4.6)}
      ${L("M29 60 C24 74 32 84 26 98 M60 62 V104 M91 60 C96 74 88 84 94 98", c.line, 1.6)}
      ${pearls([[28, 68, 3.6], [27.6, 78, 3.4], [29, 88, 3.2], [26, 98, 3.8], [60, 72, 3.4], [60, 83, 3.4], [60, 94, 3.2], [60, 104, 3.6], [92, 68, 3.6], [92.4, 78, 3.4], [91, 88, 3.2], [94, 98, 3.8]])}
    </g>
    <g class="breathe">
      ${S("M14 54 C12 28 32 10 60 10 C88 10 108 28 106 54 C106 62 98 66 92 60 C88 68 78 69 74 62 C70 70 56 71 51 63 C46 70 36 69 32 61 C26 67 15 64 14 54 Z", c.body, c)}
      ${F("M15.4 50 C30 58 90 58 104.6 50 C106 60 98 64 92 58 C88 66 78 67 74 60 C70 68 56 69 51 61 C46 68 36 67 32 59 C26 65 14 62 15.4 50 Z", D, 0.6)}
      <path d="M22 40 C26 24 40 15 56 14" fill="none" stroke="#ffd0e2" stroke-width="4" stroke-linecap="round" opacity=".8"/><path d="M28 42 C32 30 42 22 54 20.6" fill="none" stroke="#c4ecff" stroke-width="3.4" stroke-linecap="round" opacity=".9"/><path d="M86 22 C93 27 97 34 98.6 42" fill="none" stroke="#fff2c0" stroke-width="3.4" stroke-linecap="round" opacity=".9"/>
      ${ey(c, 47, 42, 5)}${ey(c, 73, 42, 5)}${grin(60, 49.6, 5)}
      <ellipse cx="38.6" cy="50" rx="3.6" ry="2.2" fill="#ff9db0" opacity=".6"/><ellipse cx="81.4" cy="50" rx="3.6" ry="2.2" fill="#ff9db0" opacity=".6"/>
    </g>`;
  },

  // ── Quartz Golem — cluster of clear quartz points that woke up: one great point for a body, smaller points for shoulders, arms and feet
  quartzgolem: (c) => {
    const L1 = tint(c.body, 0.5), D = c.shade, side = `${S("M44 86 L50 94 L48 108 H30 L28 98 Z", D, c)}${S("M40 60 L26 34 L16 28 L13 40 L30 72 Z", L1, c)}${L("M16 28 L20 40 L36 70", c.line, 1.3, 0.5)}${S("M34 60 L18 62 L8 80 L14 96 L26 92 L36 76 Z", c.body, c)}${F("M9.6 80 L18 78 L25 90.6 L15 94.4 Z", D)}${L("M18 62 L18 78 L9 80 M18 78 L26 91 M18 78 L35 74", c.line, 1.3, 0.5)}`;
    return `
    ${floorShadow(60, 107, 38)}
    <g class="tail-wag">${side}${mirror(side)}</g>
    <g class="breathe">
      ${S("M60 7 L78 26 L86 52 L88 84 L74 98 H46 L32 84 L34 52 L42 26 Z", c.body, c)}
      ${F("M60 9.4 L49 30 L46 54 L47 96 L33.4 83.6 L35.4 52 L43.2 26.6 Z", L1)}${F("M60 9.4 L71 30 L49 30 Z", "#fff", 0.8)}${F("M74 54 L73 96.4 L86.6 83.6 L84.6 52 L76.8 26.6 L71 30 Z", D)}
      ${L("M43 27 L49 30 H71 L77 27 M49 30 L46 54 L47 97 M71 30 L74 54 L73 97 M60 8 L49 30 M60 8 L71 30", c.line, 1.3, 0.5)}
      ${ey(c, 52, 52, 5.2)}${ey(c, 69, 52, 5.2)}${grin(60.5, 61, 5.4)}
      ${F("M52 78 L60 70 L68 78 L60 90 Z", SPK)}${L("M52 78 L60 70 L68 78 L60 90 Z M52 78 H68", c.line, 1.5)}
    </g>
    ${spark(98, 22, 5)}${spark(20, 16, 3.8, GLD)}`;
  },

  // ── Obsidian Wolf — howling wolf of volcanic glass: sitting in profile with the muzzle to the sky, razor-chipped ruff and brush
  obsidianwolf: (c) => {
    const L1 = tint(c.body, 0.4), D = deepen(c.shade, 0.25);
    return `
    ${floorShadow(56, 107, 38)}
    <g class="tail-wag">${S("M36 104 L14 106 L7 94 L10 78 L17 82 L20 74 L26 86 L40 90 Z", c.body, c)}${F("M9 93 L11.4 80.6 L17 84.6 L17 93 L13 100 Z", L1, 0.8)}</g>
    <g class="breathe">
      ${S("M50 44 L38 62 L28 76 L26 94 L32 107 H56 L62 94 L66 107 H84 L82 100 L76 98 L80 76 L86 60 L82 42 Z", c.body, c)}
      ${F("M29.6 77 L46 66 L54 82 L44 100 L32 99 L27.6 93.6 Z", D, 0.7)}${F("M50 47 L62 56 L54 82 L46 66 L39 63 Z", L1, 0.4)}
      ${L("M29 77 L46 66 L54 82 L44 104 M46 66 L52 46 M54 82 L64 74", c.line, 1.3, 0.6)}
      ${S("M82 40 L92 52 L85 56 L90 68 L81 70 L80 84 L71 76 L64 82 L62 68 L53 68 L56 56 L48 50 Z", L1, c, 2.2)}
      ${L("M66 60 L70 70 M76 54 L78 64", c.line, 1.4, 0.6)}
      ${S("M34 107 C32 96 42 88 52 92 C58 96 56 102 56 107 H63 Q63 101 57 100", "none", c, 2.2)}${L("M71 107 V103 M77 107 V103", c.line, 1.7)}
    </g>
    <g class="head-tilt">
      ${S("M50 34 L30 30 L42 46 Z", c.shade, c)}
      ${S("M46 52 C42 38 50 27 62 24 L78 13 L90 7 Q96 6 97 11 L94 18 L88 24 L97 27 Q100 31 96 35 L86 40 L84 48 L70 58 Z", c.body, c)}
      ${F("M95.6 28.4 Q97.6 31 95 34 L85 38.8 L82.6 47.4 L70 56 C70 44 74 34 86 26 Z", L1)}
      ${F("M80 25 L87 24.6 L95 28 L84 33 Z", "#c8505a")}${F("M87.6 24 L89.6 27.4 L91 21.8 Z M90 31 L91.4 27.4 L94 30 Z", "#fff")}
      ${S("M54 32 L40 18 L60 22 L66 30 Z", c.body, c)}${F("M54 28.6 L46.6 21.6 L58 24 Z", D)}
      ${L("M66 31.6 Q71 35 76 29.6", lum(c.body) < 0.4 ? "#f4f6ff" : INK, 2.6)}
      ${F("M88 7 Q97 3.6 98.4 10 Q97 14.6 92.6 13.4 Z", INK)}
    </g>
    ${spark(20, 48, 4.6)}${spark(104, 62, 4, GLD)}`;
  },

  // ── Amber Beetle — beetle caught in a great drop of honey-gold amber: see-through resin with a hot rim, trapped bubbles and a leaf
  amberbeetle: (c) => {
    const L1 = tint(c.body, 0.35), P = tint(c.body, 0.62), D = deepen(c.shade, 0.45), leg = L("M46 56 L34 50 L32 42 M44 68 L31 70 L26 78 M46 80 L36 88 L36 95", D, 3);
    return `
    ${floorShadow(60, 107, 30)}
    <g class="breathe">
      ${S("M60 7 C68 18 98 36 99 70 C99 94 82 107 60 107 C38 107 21 94 21 70 C22 36 52 18 60 7 Z", P, c, 2.6)}
      ${F("M60 10 C52 22 28 40 28 70 C28 90 42 102 60 102 C80 102 94 90 92 66 C100 90 84 105.6 60 105.6 C38 105.6 22.4 93 22.4 70 C23.4 38 50 22 60 10 Z", c.body)}
      ${leg}${mirror(leg)}
      <g class="head-tilt">
        ${L("M55 36 C54 28 48 26 44 30 M65 36 C66 28 72 26 76 30", D, 2.4)}
        ${S("M46 48 C44 38 50 32 60 32 C70 32 76 38 74 48 Z", c.shade, c)}
        ${ceye(53, 41, 4)}${ceye(67, 41, 4)}${grin(60, 45, 3.4)}
      </g>
      ${S("M43 56 C43 49 50 47 60 47 C70 47 77 49 77 56 C82 72 78 90 60 95 C42 90 38 72 43 56 Z", c.body, c)}
      ${F("M44.6 56 C44.6 50.6 50 48.6 60 48.6 C70 48.6 75.4 50.6 75.4 56 Q60 62 44.6 56 Z", L1)}
      ${L("M43 56 Q60 63 77 56 M60 60 V94", c.line, 2)}${L("M52 66 Q47 76 52 85 M68 66 Q73 76 68 85", c.line, 1.5, 0.6)}
      ${F("M48 62 C45 70 46 76 49 80 C49 74 50 68 53 63 Z", "#fff", 0.5)}
      <circle cx="84" cy="54" r="2.6" fill="#fff" opacity=".6"/><circle cx="88" cy="64" r="1.6" fill="#fff" opacity=".6"/>
      ${F("M80 88 C82 82 88 80 92 82 C91 88 86 92 80 88 Z", "#7a9a3a", 0.8)}
      ${F("M54 20 C44 32 30 42 28 60 C32 48 46 40 54 20 Z", "#fff", 0.7)}
    </g>
    ${spark(96, 28, 5.4, GLD)}${spark(18, 38, 4)}`;
  },

  // ── Garnet Drake — small fire-red drake rearing on hind legs: folded faceted wings half open, square-cut belly plates, tail curled round
  garnetdrake: (c) => {
    const L1 = tint(c.body, 0.35), B = belly(c), D = deepen(c.shade, 0.15), wing = `${S("M44 58 L30 26 L8 20 L12 36 L7 46 L16 52 L14 62 L26 62 L40 74 Z", D, c, 2.2)}${L("M30 26 L12 36 M30 26 L16 52 M30 26 L26 62", c.line, 1.5)}${F("M28 27 L11 22 L14 34 Z", L1, 0.8)}`;
    return `
    ${floorShadow(60, 107, 36)}
    <g class="tail-wag">${wing}${mirror(wing)}</g>
    <g class="breathe">
      ${S("M72 90 C88 100 100 96 100 86 L94 86 L102 72 L112 84 L107 86 C110 104 88 112 66 104 Z", c.body, c)}
      ${S("M44 60 C36 72 34 88 40 98 H80 C86 88 84 72 76 60 Z", c.body, c)}
      ${F("M50 62 H70 L74 78 L70 97 H50 L46 78 Z", B)}${L("M48 70 H72 M46.4 79 H73.6 M48 88 H72", c.line, 1.5, 0.5)}
      ${S("M42 82 L30 90 L30 100 L24 107 H50 L52 94 Z M78 82 L90 90 L90 100 L96 107 H70 L68 94 Z", c.body, c)}${L("M32 107 L34 103 M41 107 V103 M79 107 V103 M88 107 L86 103", c.line, 1.7)}
      ${tube("M44 66 L38 78 L46 81", c.body, c.line, 5)}${tube("M76 66 L82 78 L74 81", c.body, c.line, 5)}
    </g>
    <g class="head-tilt">
      ${S("M44 26 L34 8 L52 16 Z M76 26 L86 8 L68 16 Z", HORN, c, 2.2)}
      ${S("M52 18 L60 7 L68 18 L64 28 H56 Z", L1, c, 2.2)}
      ${S("M60 15 L78 22 L86 38 L80 54 L70 64 H50 L40 54 L34 38 L42 22 Z", c.body, c)}
      ${F("M60 16.6 L70 30 H50 Z", L1, 0.8)}${F("M35.6 38 L43 23 L50 30 L44 52 L41 53.4 Z", D, 0.4)}${L("M42 22 L50 30 H70 L78 22 M60 15 L50 30 M60 15 L70 30", c.line, 1.2, 0.5)}
      ${F("M46 50 L60 46 L74 50 L69 62.6 H51 Z", B)}
      ${ey(c, 48, 39, 5)}${ey(c, 72, 39, 5)}${L("M41 32.4 L52 34.6 M79 32.4 L68 34.6", c.line, 2.4)}
      <circle cx="56" cy="50.6" r="1.2" fill="${INK}"/><circle cx="64" cy="50.6" r="1.2" fill="${INK}"/>${L("M50 55.6 Q60 60.6 70 55.6", INK, 1.7)}${F("M52.4 56.6 L54 60 L56 57.6 Z M67.6 56.6 L66 60 L64 57.6 Z", "#fff")}
    </g>
    ${spark(22, 82, 4.2)}`;
  },

  // ── Peridot Newt — newt seen from above, S-curved: frilled crest down the back, spread toes, cut-peridot spots, tail tip curling
  peridotnewt: (c) => {
    const L1 = tint(c.body, 0.45), D = c.shade, gem = (x, y, s) => `<path d="M${x} ${y - s} L${x + s} ${y} L${x} ${y + s} L${x - s} ${y} Z" fill="${L1}" stroke="${c.line}" stroke-width="1.4" stroke-linejoin="round"/>`,
      foot = (x, y, dx, dy) => { const d = [-1, 0, 1].map((k) => `M${x} ${y} L${(x + dx * 6 - dy * k * 5).toFixed(1)} ${(y + dy * 6 + dx * k * 5).toFixed(1)}`).join(" "); return L(d, c.line, 6) + L(d, c.body, 2.6); };
    return `
    ${floorShadow(60, 106, 30)}
    <g class="tail-wag">${S("M62 74 C84 78 92 86 88 94 C84 101 68 98 52 95 C38 93 26 94 24 84 C23 77 31 74 35 79 C31 80 31 84 36 85 C50 87 64 91 72 91 C74 88 66 87 54 88 Z", c.body, c)}${L("M78 82 Q86 88 82 94 Q66 95 50 91", D, 2.4)}</g>
    <g class="breathe">
      ${tube("M46 50 L30 54 L24 44", c.body, c.line, 5.4)}${foot(24, 43, -0.5, -0.8)}
      ${tube("M72 50 L88 58 L98 50", c.body, c.line, 5.4)}${foot(98, 49, 0.7, -0.7)}
      ${tube("M50 80 L36 72 L24 64", c.body, c.line, 5.4)}${foot(23, 63.4, -0.9, 0.2)}
      ${tube("M74 78 L90 74 L100 78", c.body, c.line, 5.4)}${foot(101, 78, 0.9, 0.3)}
      ${S("M44 40 C40 52 42 62 44 72 C46 86 54 94 66 94 C80 92 84 80 80 68 C77 58 78 50 76 40 Z", c.body, c)}
      ${S("M58 38 L63 44 L58 50 L64 56 L60 63 L67 68 L63 75 L71 79 L68 86 L74 90 L66 91 C58 82 54 62 56 40 Z", L1, c, 1.8)}
      ${gem(50, 56, 3.4)}${gem(72, 58, 3.4)}${gem(51, 71, 3.2)}${gem(77, 74, 3)}
    </g>
    <g class="head-tilt">
      ${S("M34 30 C34 17 46 9 60 9 C74 9 86 17 86 30 C86 41 76 48 60 48 C44 48 34 41 34 30 Z", c.body, c)}
      ${F("M36 34 C42 40 78 40 84 34 C82 42 74 46.6 60 46.6 C46 46.6 38 42 36 34 Z", belly(c))}
      ${gem(60, 17, 3.4)}${gem(50, 15.6, 2)}${gem(70, 15.6, 2)}
      ${S("M36 24 C36 16 50 16 50 24 C50 32 36 32 36 24 Z M70 24 C70 16 84 16 84 24 C84 32 70 32 70 24 Z", D, c, 2)}
      ${ceye(43, 24, 4.6)}${ceye(77, 24, 4.6)}
      <circle cx="57" cy="31" r="1" fill="${INK}"/><circle cx="63" cy="31" r="1" fill="${INK}"/>${L("M46 36 Q60 43.6 74 36", INK, 1.8)}
    </g>
    ${spark(102, 26, 5)}${spark(16, 24, 3.6, GLD)}`;
  },

  // ── Citrine Bird — songbird in flight, seen from the side: long wing of cut-gem feathers lifted, second wing behind, forked tail (float)
  citrinebird: (c) => {
    const L1 = tint(c.body, 0.4), P = tint(c.body, 0.68), D = c.shade;
    return `
    ${floorShadow(60, 109, 18)}
    <g class="tail-wag">${S("M40 70 L20 74 L7 88 L20 88 L14 102 L30 94 L48 82 Z", D, c)}${L("M40 78 L20 88 M42 82 L28 94", c.line, 1.5)}</g>
    <g class="breathe">
      ${S("M64 56 L78 32 L100 14 L102 26 L98 34 L99 42 L92 48 L90 56 L76 64 Z", D, c)}${L("M98 34 L80 48 M92 48 L78 56", c.line, 1.4, 0.6)}
      ${S("M36 74 C38 60 52 52 68 52 C76 42 92 40 101 48 C106 53 106 60 102 66 C96 82 78 92 60 90 C48 88 38 82 36 74 Z", c.body, c)}
      ${F("M40 78 C54 82 74 80 84 66 C92 70 98 68 101 64 C95 80 78 90.4 60 88.6 C50 87 43 83 40 78 Z", P)}
      ${tube("M62 90 L58 98", BEAK, c.line, 1.6)}${tube("M70 89 L67 97", BEAK, c.line, 1.6)}
      ${S("M76 72 C70 80 54 80 46 72 L22 58 L28 54 L12 42 L22 40 L8 24 L22 26 L16 10 C40 14 62 34 76 58 Z", c.body, c)}
      ${F("M19 13 C40 18 60 36 72 58 C56 52 36 36 19 13 Z", L1)}${F("M46 71 L26 58 L34 54 L56 66 C64 68 70 66 75 62 L75 71 C69 78 55 78.6 46 71 Z", D, 0.6)}
      ${L("M22 26 L46 48 M22 40 L46 56 M28 54 L48 64 M46 48 L56 62 M36 34 L46 48", c.line, 1.5, 0.6)}
    </g>
    <g class="head-tilt">
      ${S("M84 45 L78 32 L90 38 L92 28 L99 46 Z", L1, c, 2)}
      ${S("M101 52 L114 58 L101 64 Z", BEAK, c, 2)}${L("M102 58 H110", c.line, 1.3)}
      ${ey(c, 92, 55, 4.8)}<ellipse cx="88" cy="64" rx="3.4" ry="2" fill="#ff8f7a" opacity=".6"/>
    </g>
    ${spark(56, 18, 5)}${spark(104, 82, 4, GLD)}`;
  },

  // ── Turquoise Fish — round reef fish with matrix veins: gold-flecked cracks of turquoise stone, fan fins, puckered smile (float)
  turquoisefish: (c) => {
    const L1 = tint(c.body, 0.4), B = belly(c), D = c.shade, VEIN = "#8a5a2c";
    return `
    ${floorShadow(60, 109, 20)}
    <g class="tail-wag">${S("M34 60 C22 54 18 40 8 34 C6 48 14 54 14 61 C14 68 6 76 9 90 C20 84 24 70 34 64 Z", D, c)}${L("M12 42 Q20 54 28 60 M12 82 Q20 70 28 64 M16 61 H28", c.line, 1.5, 0.6)}</g>
    <g class="breathe">
      ${S("M44 40 C46 24 58 14 78 14 C76 20 80 24 84 24 C82 30 84 34 88 38 Z", D, c)}${L("M56 36 L62 22 M66 34 L72 20 M76 35 L79 27", c.line, 1.5, 0.6)}
      ${S("M52 84 C50 94 54 102 64 104 C64 98 70 98 76 86 Z", D, c)}
      ${S("M28 62 C30 42 48 31 68 31 C90 31 106 44 109 58 Q112 61 109 65 C106 80 90 92 68 92 C48 92 30 82 28 62 Z", c.body, c)}
      ${F("M31 70 C44 84 84 84 107 68 C102 81 88 90.6 68 90.6 C50 90.6 35 82 31 70 Z", B)}
      ${F("M40 48 C48 37 62 33 76 35 C64 38 50 44 44 54 Z", "#fff", 0.3)}
      ${L("M30 58 L40 54 L46 60 L56 52 L52 42 L58 33 M46 60 L48 72 L60 76 L58 88 M56 52 L68 56 L74 48 L72 34 M48 72 L38 78", VEIN, 1.8, 0.7)}
      <circle cx="40" cy="54" r="1.7" fill="${GLD}"/><circle cx="56" cy="52" r="2" fill="${GLD}"/><circle cx="48" cy="72" r="1.8" fill="${GLD}"/><circle cx="74" cy="48" r="1.5" fill="${GLD}"/>
      ${L("M80 40 C74 52 74 70 80 82", c.line, 1.8, 0.7)}
      ${S("M66 64 C56 60 46 64 44 72 C50 72 50 78 56 80 C62 80 67 74 70 70 Z", L1, c, 2.2)}${L("M50 70 L62 68 M55 76 L64 71", c.line, 1.3, 0.6)}
      ${ey(c, 92, 53, 5.6)}${L("M98 68 Q104 70 108 65", INK, 2)}<ellipse cx="88" cy="66" rx="3.8" ry="2.2" fill="#ff8f9a" opacity=".6"/>
    </g>
    <circle cx="104" cy="32" r="3" fill="none" stroke="${SPK}" stroke-width="1.6"/><circle cx="110" cy="22" r="1.8" fill="none" stroke="${SPK}" stroke-width="1.4"/>${spark(26, 28, 4.6)}`;
  },

  // ── Moonstone Owl — plump owl on a rock: wide heart-shaped facial disc, blue moon-glow sheen, ear tufts, crescent on the brow
  moonstoneowl: (c) => {
    const L1 = tint(c.body, 0.5), P = tint(c.body, 0.78), D = c.shade, SH = "#a9c8ff", AM = "#ffb52e",
      wing = `${S("M34 52 C22 60 17 78 23 98 L31 93 L35 99 L42 90 Z", D, c)}${L("M28 70 L36 73 M26 80 L36 83", c.line, 1.5, 0.6)}`,
      disc = `${F("M60 28 C48 21 32 26 32 41 C32 55 46 61 60 64 Z", P)}<g class="blink"><circle cx="47" cy="42" r="9" fill="${AM}" stroke="${c.line}" stroke-width="1.8"/><circle cx="48" cy="42" r="5.6" fill="${INK}"/></g>`;
    return `
    ${floorShadow(60, 107, 34)}
    ${S("M28 108 L30 100 L42 95 H80 L90 100 L93 108 Z", "#8b8f9c", c, 2.2)}
    <g class="breathe">
      <g class="tail-wag">${wing}${mirror(wing)}</g>
      ${S("M60 34 C84 34 92 58 87 78 C83 92 74 98 60 98 C46 98 37 92 33 78 C28 58 36 34 60 34 Z", c.body, c)}
      ${F("M60 58 C76 58 80 70 77 80 C74 91 68 95 60 95 C52 95 46 91 43 80 C40 70 44 58 60 58 Z", P)}
      ${L("M50 72 q3 3.4 6 0 M64 72 q3 3.4 6 0 M57 79 q3 3.4 6 0 M49 82 q3 3.4 6 0 M65 82 q3 3.4 6 0", c.line, 1.7, 0.7)}
      ${S("M46 94 q3 -4 6 0 q3 -4 6 0 l-1 7 h-10 Z M62 94 q3 -4 6 0 q3 -4 6 0 l-1 7 h-10 Z", HORN, c, 1.8)}
    </g>
    <g class="head-tilt">
      ${S("M60 18 C68 18 76 17 81 14 L94 8 C95 20 95 26 93 34 C97 56 80 68 60 68 C40 68 23 56 27 34 C25 26 25 20 26 8 L39 14 C44 17 52 18 60 18 Z", c.body, c)}
      ${F("M28.6 11.6 L38 16 C34 20 31 26 29.6 31 C28 25 28 18 28.6 11.6 Z M91.4 11.6 L82 16 C86 20 89 26 90.4 31 C92 25 92 18 91.4 11.6 Z", D)}
      ${disc}${mirror(disc)}<circle cx="45.6" cy="39.6" r="2" fill="#fff"/><circle cx="70.6" cy="39.6" r="2" fill="#fff"/>
      ${S("M60 47 L65 53 L60 60 L55 53 Z", HORN, c, 1.8)}
      ${F("M63 19.6 A5 5 0 1 0 63 28 A4.6 4.6 0 0 1 63 19.6 Z", SH)}
      <path d="M31 50 C34 58 42 63 52 65.6" fill="none" stroke="${SH}" stroke-width="2.6" stroke-linecap="round" opacity=".8"/>
      ${F("M43 19 C36 21 32 26 31 32 C35 26 40 23 46 22 Z", L1)}
    </g>
    ${spark(104, 46, 4.6, SH)}${spark(14, 36, 4)}`;
  },

  // ── Sunstone Lion — seated lion whose mane is a sunburst of cut sunstone: two rings of facets, coppery glints, tufted tail
  sunstonelion: (c) => {
    const L1 = tint(c.body, 0.45), P = tint(c.body, 0.72), D = deepen(c.shade, 0.12), CU = "#e07a2c",
      ray = (r0, r1, w, off, f) => S(Array.from({ length: 12 }, (_, i) => { const a = ((i + off) * Math.PI) / 6, p = (r, t) => `${(60 + r * Math.sin(t)).toFixed(1)} ${(44 - r * Math.cos(t)).toFixed(1)}`; return `M${p(r0, a - w)} L${p(r1, a)} L${p(r0, a + w)} Z`; }).join(" "), f, c, 2);
    return `
    ${floorShadow(60, 107, 34)}
    <g class="tail-wag">${tube("M82 98 C100 100 106 88 101 78", c.body, c.line, 5)}${S("M100 82 L93 74 L99 64 L108 73 Z", CU, c, 2.2)}</g>
    <g class="breathe">
      ${S("M42 66 C32 78 30 92 34 107 H86 C90 92 88 78 78 66 Z", c.body, c)}
      ${S("M36 107 C30 96 36 88 45 90 M84 107 C90 96 84 88 75 90", "none", c, 2)}
      ${S("M46 74 L45 98 L42 107 H57 L60 92 L63 107 H78 L75 98 L74 74 Z", c.body, c, 2.2)}${L("M47 107 V103 M52 107 V103 M68 107 V103 M73 107 V103", c.line, 1.6)}
    </g>
    <g class="head-tilt">
      ${ray(26, 37.6, 0.27, 0.5, CU)}${ray(24, 36, 0.27, 0, D)}
      <circle cx="60" cy="44" r="26.6" fill="${D}" stroke="${c.line}" stroke-width="2"/>
      <circle cx="42" cy="26" r="6" fill="${c.body}" stroke="${c.line}" stroke-width="2.2"/><circle cx="78" cy="26" r="6" fill="${c.body}" stroke="${c.line}" stroke-width="2.2"/><circle cx="42.6" cy="26.6" r="2.6" fill="${CU}"/><circle cx="77.4" cy="26.6" r="2.6" fill="${CU}"/>
      ${S("M38 42 C38 28 48 23 60 23 C72 23 82 28 82 42 C82 56 73 66 60 66 C47 66 38 56 38 42 Z", c.body, c)}
      ${F("M54 25 H66 L70 30 L60 37 L50 30 Z", L1)}
      ${ey(c, 49.6, 42, 4.6)}${ey(c, 70.4, 42, 4.6)}
      ${F("M47 56 C47 50 53 49 60 51 C67 49 73 50 73 56 C73 62 67 64.6 60 64.6 C53 64.6 47 62 47 56 Z", P)}
      ${F("M55.6 48.6 H64.4 L60 53.8 Z", INK)}${L("M60 53.4 V56 Q56.6 60 53 57 M60 56 Q63.4 60 67 57", INK, 1.6)}
    </g>
    ${spark(16, 80, 4.6, GLD)}${spark(102, 14, 4)}`;
  },

  // ── Lapis Whale — deep-blue whale breaching upright: throat grooves, gold pyrite flecks, flippers spread, flukes in the foam (float)
  lapiswhale: (c) => {
    const B = tint(c.body, 0.74), L1 = tint(c.body, 0.3), D = deepen(c.shade, 0.15), FOAM = "#e8f7ff";
    return `
    ${floorShadow(58, 109, 34)}
    <g class="tail-wag">${S("M78 88 C88 84 90 76 90 70 C84 66 80 58 82 50 C90 52 95 57 97 63 C100 57 106 53 113 54 C113 64 108 70 101 73 C102 88 94 100 78 104 Z", D, c)}</g>
    <g class="breathe">
      ${S("M34 62 C22 66 12 78 12 92 C22 92 34 86 42 76 Z", D, c)}
      ${S("M22 40 C20 20 36 8 54 12 C76 18 90 44 90 72 C90 90 82 104 64 104 C46 104 36 88 32 70 C28 62 23 52 22 40 Z", c.body, c)}
      ${F("M23.4 42 C28 52 40 58 52 56 C60 68 66 86 66 102.6 C48 103 37.6 87 33.4 69.6 C29 61 24 52 23.4 42 Z", B)}
      ${L("M32 58 C38 74 44 90 54 101 M41 59 C46 74 52 88 60 100 M49 58 C55 70 60 84 63 94", c.line, 1.6, 0.5)}
      ${L("M23 41 C28 52 42 59 54 54", c.line, 2)}
      ${F("M40 14 C54 14 68 26 76 44 C64 32 52 24 36 22 Z", L1, 0.8)}
      ${[[62, 34, 1.8], [70, 48, 2.2], [78, 62, 1.6], [72, 70, 2], [82, 78, 1.8], [74, 88, 1.6], [56, 24, 1.4], [79, 52, 1.2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${GLD}"/>`).join("")}
      ${S("M62 66 C74 68 84 80 82 94 C70 92 60 84 56 74 Z", D, c)}
      ${ey(c, 47, 40, 5)}<ellipse cx="38" cy="47.4" rx="3.4" ry="2" fill="#ff8f9a" opacity=".6"/>
    </g>
    ${S("M10 106 C8 98 18 94 23 99 C27 91 39 91 43 98 C48 92 60 92 64 98 C69 91 81 91 85 98 C91 93 102 97 100 106 Z", FOAM, { line: "#8fb9d6" }, 2)}
    ${L("M58 9 C64 6 70 8 72 13 M80 16 C84 12 90 13 92 18", FOAM, 2.6)}${spark(20, 20, 4.4, GLD)}`;
  },
};

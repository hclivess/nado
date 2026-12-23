// pets-art/elementals.js — BESPOKE hand-drawn SVG art for ELEMENTALS (living-element spirit beasts, NADO Pets).
// Each entry: (c) => "<svg inner markup>" for viewBox 0 0 120 120, creature centered ~(60,62), within x,y ∈ [6,114].
// The MAIN MASS recolours from the coat `c`: c.body (main fill), c.shade (darker accent/underside), c.line (outline).
// Only universal element accents are fixed tints so the element always reads: fire #ff7a1a/#ffd24a, ice/air #bfe3ff,
// spark #7fe3ff, beaks/horns #f2c94c. Bellies/facets derive from the coat via belly/tint/deepen.
// Continuous-silhouette house style: ONE closed body path (c.body + rounded c.line stroke 2.4), appendages tucked
// behind, two-tone belly/shade shading, big glossy ceye faces, grounded with floorShadow.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, mirror, lum } from "../pets-draw.js";

const FIRE = "#ff7a1a", FIRE2 = "#ffd24a", ICE = "#bfe3ff", SPARK = "#7fe3ff", BEAK = "#f2c94c";

// a little flame tongue: sharp point at top (cx, base-h), rounded bottom at (cx, base)
const flame = (cx, base, w, h, f) =>
  `<path d="M${cx} ${(base - h).toFixed(1)} C${(cx - w).toFixed(1)} ${(base - h * 0.5).toFixed(1)} ${(cx - w * 0.7).toFixed(1)} ${base} ${cx} ${base} C${(cx + w * 0.7).toFixed(1)} ${base} ${(cx + w).toFixed(1)} ${(base - h * 0.5).toFixed(1)} ${cx} ${(base - h).toFixed(1)} Z" fill="${f}"/>`;

// one outlined shape / one flat shape / one drawn line, all in the batch's outline weight
const S = (d, fill, c, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${c.line}" stroke-width="${w}" stroke-linejoin="round"/>`;
const F = (d, fill, o = 1) => `<path d="${d}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
// the glossy eye; on a dark coat it gets a pale rim, so the face never sinks into the fur
const ey = (c, x, y, r = 4) => (lum(c.body) < 0.36 ? `<ellipse cx="${x}" cy="${y}" rx="${(r + 1.5).toFixed(1)}" ry="${(r * 1.15 + 1.5).toFixed(1)}" fill="${tint(c.body, 0.62)}"/>` : "") + ceye(x, y, r);
// a small closed grin
const grin = (x, y, w = 5, col = INK) => `<path d="M${x - w} ${y} Q${x} ${(y + w * 0.9).toFixed(1)} ${x + w} ${y}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round"/>`;

export const ART_ELEMENTALS = {
  // ── Fire Elemental — a standing flame: three-tongued crown, flame arms thrown up, molten orange and gold heart with the face in it
  fireelemental: (c) => {
    const arm = S("M36 74 C24 76 14 70 12 58 C10 50 14 46 13 38 C22 42 25 50 24 56 C28 54 29 50 28 46 C36 52 40 58 42 64 Z", c.body, c);
    return `
    ${floorShadow(60, 107, 28)}
    <g class="tail-wag">${arm}${mirror(arm)}</g>
    <g class="breathe">
      ${S("M61 8 C62 20 72 26 76 36 C80 32 81 26 79 18 C90 28 91 40 88 50 C94 62 94 74 90 84 C84 100 74 107 60 107 C46 107 36 100 30 84 C26 74 26 62 32 50 C28 42 30 32 38 24 C38 32 40 36 44 39 C46 26 56 20 61 8 Z", c.body, c)}
      ${F("M31 82 C28 72 30 62 35 54 C36 72 44 92 60 105 C46 105 36 98 31 82 Z", c.shade, 0.5)}
      ${F("M61 26 C63 38 74 44 76 56 C79 54 80 52 80 48 C86 60 86 74 82 84 C77 96 70 101 60 101 C50 101 43 96 38 84 C34 74 35 60 41 52 C42 56 44 58 46 58 C47 44 58 38 61 26 Z", FIRE)}
      ${F("M60 46 C62 56 74 60 76 74 C78 88 70 98 60 98 C50 98 42 88 44 74 C46 60 58 56 60 46 Z", FIRE2)}
      ${ceye(51.5, 74, 4.6)}${ceye(68.5, 74, 4.6)}
      ${F("M54 82 H66 Q65 90 60 90 Q55 90 54 82 Z", "#7a2410")}${F("M57 87.5 Q60 85 63 87.5 Q62 90 60 90 Q58 90 57 87.5 Z", "#ff9d8a")}
      ${F("M20 27 Q24 31 22 35 Q18 35 18 32 Q18 30 20 27 Z M98 21 Q102 25 100 29 Q96 29 96 26 Q96 24 98 21 Z", FIRE2)}
    </g>`;
  },

  // ── Water Elemental — a big glossy droplet: curled tip, two splash arms, wave line round the waist, puddle at its foot
  waterelemental: (c) => {
    const B = belly(c), arm = S("M37 72 C28 74 20 70 17 62 C13 60 11 55 14 51 C18 49 22 52 22 57 C27 62 33 62 40 60 Z", c.body, c);
    return `
    ${floorShadow(60, 107, 36)}
    ${S("M22 103 C20 97 32 95 42 96 H80 C92 95 102 98 98 104 C94 109 80 107 72 109 C60 111 46 108 38 109 C30 110 23 108 22 103 Z", c.shade, c)}
    <g class="tail-wag">${arm}${mirror(arm)}</g>
    <g class="breathe">
      ${S("M66 11 C60 22 88 46 88 74 C88 94 77 103 60 103 C43 103 32 94 32 74 C32 52 46 42 50 28 C52 19 58 13 66 11 Z", c.body, c)}
      ${F("M33.5 78 C42 72 48 83 57 78 C66 73 74 83 86.4 77 C86 93 76 101.6 60 101.6 C44 101.6 34 93 33.5 78 Z", c.shade, 0.7)}
      ${L("M33.5 78 C42 72 48 83 57 78 C66 73 74 83 86.4 77", B, 2)}
      ${F("M53 31 C52 42 39 52 38 66 C44 64 46 56 51 49 C56 42 56 36 53 31 Z", "#fff", 0.6)}
      <circle cx="42" cy="90" r="2.6" fill="${B}" opacity=".8"/><circle cx="76" cy="92" r="3.4" fill="${B}" opacity=".7"/><circle cx="68" cy="97" r="1.8" fill="${B}" opacity=".8"/>
      ${ey(c, 51, 64, 5)}${ey(c, 71, 64, 5)}${grin(61, 71.5, 5)}
      <ellipse cx="43.5" cy="72" rx="3.6" ry="2.2" fill="#ff8fa3" opacity=".6"/><ellipse cx="78.5" cy="72" rx="3.6" ry="2.2" fill="#ff8fa3" opacity=".6"/>
    </g>
    ${S("M96 34 C100 39 101 42 98.5 44.5 C95 46.5 91 44 92 40 Z M25 27 C28 31 29 34 27 36 C24 37.5 21 35 22 32 Z", c.body, c, 1.8)}`;
  },

  // ── Earth Elemental — a walking hillock: turf and flowers growing over its head, boulder fists, strata lines, sprout on top
  earthelemental: (c) => {
    const T = "#7cc04b", TD = "#3f7a2c", arm = `${S("M30 62 L20 60 L12 70 L16 80 L30 78 Z", c.shade, c)}${S("M8 82 L15 76 H26 L32 84 L30 98 L20 102 L9 97 Z", c.body, c)}`;
    return `
    ${floorShadow(60, 107, 42)}
    ${arm}${mirror(arm)}
    <g class="breathe">
      ${S("M36 90 H56 V108 H33 Z M84 90 H64 V108 H87 Z", c.shade, c)}
      ${S("M28 50 L42 34 H78 L92 50 L96 74 L86 95 L62 99 L36 96 L24 76 Z", c.body, c)}
      ${F("M25.6 76 L42 80 L62 97.6 L37 94.6 Z M94.4 74 L78 82 L62 97.6 L85.4 93.8 Z", c.shade, 0.7)}
      ${L("M42 80 L78 82 M29 62 L36 66 M92 60 L85 64", c.line, 1.5, 0.5)}
      ${L("M60 24 C60 18 61 14 64 10", TD, 2.6)}${`<path d="M63 13 C56 14 50 11 48 6 C56 5 62 7 63 13 Z M64 12 C70 13 76 11 78 7 C71 5 65 7 64 12 Z" fill="${T}" stroke="${TD}" stroke-width="1.6" stroke-linejoin="round"/>`}
      <path d="M23 56 C22 40 38 24 60 23 C82 24 98 40 97 56 L90 52 L86 60 L80 50 L73 55 L66 47 L58 53 L50 47 L43 56 L38 50 L32 61 L29 53 Z" fill="${T}" stroke="${TD}" stroke-width="2.4" stroke-linejoin="round"/>
      ${L("M38 38 L36 33 M47 33 L46 28 M75 32 L77 27 M85 41 L88 37", TD, 1.8)}
      ${[[33, 45], [70, 38]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.4" fill="#fff"/><circle cx="${x}" cy="${y}" r="1.5" fill="${FIRE2}"/>`).join("")}
      ${ey(c, 49, 68, 4.8)}${ey(c, 71, 68, 4.8)}${grin(60, 76, 5)}
    </g>`;
  },

  // ── Air Elemental — a gust with a face: round breezy head, long wind-blown locks ending in curls, streaming twister tail (float)
  airelemental: (c) => {
    const W = tint(c.body, 0.55);
    return `
    ${floorShadow(52, 109, 16)}
    <g class="tail-wag">
      ${tube("M66 30 C84 26 104 30 105 18 C105 10 94 10 95 18", c.shade, c.line, 6)}
      ${tube("M74 44 C92 40 112 48 109 60 C106 68 96 65 99 58", c.shade, c.line, 6)}
      ${tube("M74 62 C86 64 98 74 92 83 C87 88 80 83 84 78", c.shade, c.line, 5)}
    </g>
    ${tube("M27 64 C14 66 8 58 12 51 C16 46 22 50 19 55", c.body, c.line, 5)}
    <g class="breathe">
      ${S("M20 48 C20 28 36 14 56 15 C68 15 80 18 90 14 C87 24 82 28 80 32 C90 46 86 66 74 76 C82 76 86 75 90 72 C88 84 76 90 66 91 C72 92 75 92 78 91 C72 100 60 102 52 101 C46 101 40 104 38 108 C32 102 36 95 40 91 C32 88 28 84 30 78 C24 70 20 60 20 48 Z", c.body, c)}
      ${F("M30 77 C40 84 60 84 73 77 C80 77 85 76 88 74 C84 84 74 89 60 90 C74 93 72 93 75 92 C66 99 58 100 50 99.6 C44 100 40 102 38 105 C35 100 38 96 43 91 C33 87 29 83 30 77 Z", c.shade, 0.6)}
      ${L("M40 86 C50 90 62 88 72 83 M46 96 C54 96 60 96 66 94", W, 2.4)}
      ${L("M28 40 C31 28 42 21 55 21 C64 21 72 24 80 21", W, 3)}
      ${ey(c, 40, 50, 5.4)}${ey(c, 63, 50, 5.4)}
      <circle cx="51" cy="63" r="3.6" fill="${INK}"/>
      <ellipse cx="32" cy="60" rx="4" ry="2.4" fill="${W}"/><ellipse cx="71" cy="60" rx="4" ry="2.4" fill="${W}"/>
    </g>
    ${L("M8 82 H20 M12 90 H24 M92 98 H106", ICE, 2.4)}`;
  },

  // ── Ice Elemental — a floating snow crystal: six-armed frost star behind a cut-ice body, icicle crown, shard hands
  iceelemental: (c) => {
    const B = belly(c), M = tint(c.body, 0.4), hand = S("M33 60 L20 54 L9 60 L18 64 L12 74 L24 70 L33 72 Z", M, c, 2.2),
      arms = Array.from({ length: 6 }, (_, k) => { const a = (30 + k * 60) * Math.PI / 180, p = (r, t) => `${(60 + r * Math.cos(a + t)).toFixed(1)} ${(59 + r * Math.sin(a + t)).toFixed(1)}`; return `M60 59 L${p(49, 0)} M${p(36, 0)} L${p(45, 0.24)} M${p(36, 0)} L${p(45, -0.24)}`; }).join(" ");
    return `
    ${floorShadow(60, 109, 20)}
    ${L(arms, ICE, 3.2, 0.8)}
    <g class="tail-wag">${hand}${mirror(hand)}</g>
    <g class="breathe">
      ${S("M36 46 L33 24 L45 35 L48 14 L56 29 L60 7 L64 29 L72 14 L75 35 L87 24 L84 46 L88 64 L72 90 L60 105 L48 90 L32 64 Z", c.body, c)}
      ${F("M60 11 L63 31 L60 44 L57 31 Z M49 18 L54.6 31 L52 42 L46 37 Z M71 18 L65.4 31 L68 42 L74 37 Z", B, 0.8)}
      ${F("M37 47 L60 40 L83 47 L86 63 L60 80 L34 63 Z", M)}
      ${F("M34 65 L60 81 L60 103 L49 89 Z", c.shade)}${F("M86 65 L60 81 L60 103 L71 89 Z", tint(c.body, 0.18))}
      ${F("M40 48.5 L52 45 L43 60 L37 61 Z", "#fff", 0.6)}
      ${ceye(50, 58, 4.8)}${ceye(70, 58, 4.8)}${grin(60, 66, 4.6)}
    </g>`;
  },

  // ── Lightning Elemental — one fat zigzag bolt with a face in its middle, crackling bolt arms and a hot pale core
  lightningelemental: (c) => {
    const B = belly(c), arm = `<path d="M36 58 L22 50 L25 59 L8 54 L20 68 L18 60 L34 68 Z" fill="${SPARK}" stroke="${c.line}" stroke-width="2" stroke-linejoin="round"/>`;
    return `
    ${floorShadow(58, 107, 18)}
    <g class="tail-wag">${arm}${mirror(arm)}</g>
    <g class="breathe">
      ${S("M56 8 H86 L76 34 H94 L84 72 H72 L77 80 L48 108 L53 84 H38 L44 74 H27 L36 38 H46 Z", c.body, c)}
      ${F("M29.6 72 L37.6 40 H43 L36 68 Q58 74 80 68 L82.6 70 H69 L73.6 80 L51.4 102 L55.4 82 H42 L48 72 Z", c.shade, 0.8)}
      ${F("M59 11 H82 L72 36 H62 L68 20 L52 38 H49 Z", B, 0.8)}
      ${ey(c, 49, 54, 5.4)}${ey(c, 73, 54, 5.4)}
      ${L("M42 44.5 L54 48 M80 44.5 L68 48", INK, 2.4)}
      ${F("M53 63 H69 Q68 71 61 71 Q54 71 53 63 Z", INK)}${F("M54.6 63 H67.4 V65.4 H54.6 Z", "#fff")}
    </g>
    ${L("M22 26 L28 32 L25 35 L32 41 M100 86 L93 88 L96 93 L89 97 M20 88 L27 87", SPARK, 2.4)}`;
  },

  // ── Lava Golem — hunched ape-shaped volcano: crater hump on its back spilling lava, glowing cracks, knuckles on the ground
  lavagolem: (c) => {
    const D = deepen(c.shade, 0.3);
    return `
    ${floorShadow(60, 107, 44)}
    <g class="breathe">
      ${F("M50 14 C46 8 52 6 54 10 Z M66 12 C70 5 75 10 70 14 Z", FIRE2)}
      ${S("M42 82 H56 V108 H36 Z M78 82 H64 V108 H84 Z", D, c)}
      ${S("M44 18 Q60 23 76 18 L87 33 L106 44 L111 68 L108 82 H88 L86 70 L80 92 H40 L34 70 L32 82 H12 L9 68 L14 44 L33 33 Z", c.body, c)}
      ${`<path d="M43 17 Q60 11 77 17 L81 24 Q79 34 74 27 Q70 24 69 34 Q66 42 63 32 Q60 25 56 30 Q54 40 50 33 Q48 24 44 29 Q40 32 39.4 24 Z" fill="${FIRE}" stroke="${c.line}" stroke-width="2.2" stroke-linejoin="round"/>`}${F("M46 18.6 Q60 14 74 18.6 Q60 23 46 18.6 Z", FIRE2)}
      ${S("M9 82 H34 L36 98 L31 108 H12 L7.4 98 Z M111 82 H86 L84 98 L89 108 H108 L112.6 98 Z", c.shade, c)}
      ${L("M14 100 V107 M21 100 V107 M28 100 V107 M106 100 V107 M99 100 V107 M92 100 V107", c.line, 1.8)}
      ${L("M12 62 L21 58 L25 65 L31 60 M20 82 L18 90 L25 95 M108 62 L99 58 L95 65 L89 60 M100 82 L102 90 L95 95 M48 91 L54 83 L60 87 L66 82 L71 91", FIRE, 3)}${L("M14 61 L21 58 L25 65 M106 61 L99 58 L95 65 M54 83 L60 87 L66 82", FIRE2, 1.2)}
      ${S("M38 54 L44 45 H76 L82 54 L78 76 L70 81 H50 L42 76 Z", D, c, 2.2)}
      ${[[51, 58], [69, 58]].map(([x, y]) => `<g class="blink"><circle cx="${x}" cy="${y}" r="5.6" fill="${FIRE2}"/><circle cx="${x}" cy="${y}" r="3.2" fill="${INK}"/><circle cx="${x - 1.2}" cy="${y - 1.4}" r="1.2" fill="#fff"/></g>`).join("")}
      ${L("M50 70 Q60 77 70 70", FIRE, 3)}
    </g>`;
  },

  // ── Storm Sprite — a grumbling thundercloud: puffy body, furrowed brow, bolt striking from below, slanting rain (float)
  stormsprite: (c) => {
    const D = deepen(c.shade, 0.15);
    return `
    ${floorShadow(60, 109, 22)}
    ${L("M31 80 L26 92 M43 84 L37 100 M82 84 L77 97 M94 80 L88 94", SPARK, 3)}
    <g class="tail-wag"><path d="M56 74 H74 L67 86 H76 L55 108 L59 93 H49 Z" fill="${FIRE2}" stroke="${c.line}" stroke-width="2.4" stroke-linejoin="round"/></g>
    <g class="breathe">
      ${S("M28 82 C12 82 6 68 13 58 C10 46 22 38 31 42 C32 26 48 18 60 24 C70 14 92 20 92 38 C104 38 112 50 107 60 C113 72 104 83 90 82 C82 88 74 86 70 82 C62 88 52 87 48 82 C42 87 34 86 28 82 Z", c.body, c)}
      ${F("M12 64 C22 74 32 70 40 74 C54 78 66 78 80 74 C90 70 100 74 109 66 C110 76 102 81.6 90 80.6 C82 86 74 84 70 80 C62 86.4 52 85 48 80 C42 85 34 84 28 80.6 C16 80 11 74 12 64 Z", D, 0.7)}
      ${L("M35 41 C36 32 46 26 55 29 M69 26 C78 22 86 27 87 35", tint(c.body, 0.55), 3)}
      ${ey(c, 48, 56, 5.4)}${ey(c, 72, 56, 5.4)}
      ${L("M40 47 L54 50 M80 47 L66 50", INK, 2.8)}
      ${L("M53 68 Q56 64.6 60 66.4 Q64 64.6 67 68", INK, 2)}
    </g>`;
  },

  // ── Frost Wraith — hooded winter ghost: icicle-fringed cowl round a dark face with cold glowing eyes, sleeves reaching out, frayed hem (float)
  frostwraith: (c) => {
    const M = tint(c.body, 0.35), arm = `${S("M36 56 C24 54 14 60 7 72 L13 73 L12 80 L19 77 L21 84 C28 78 36 78 42 78 Z", c.shade, c)}`;
    return `
    ${floorShadow(60, 109, 20)}
    <g class="tail-wag">${arm}${mirror(arm)}</g>
    <g class="breathe">
      ${S("M62 8 C84 14 90 32 88 50 C88 62 92 76 98 90 L87 88 L84 102 L74 92 L64 108 L55 94 L44 104 L39 90 L25 94 C32 78 34 64 32 50 C30 30 42 14 62 8 Z", c.body, c)}
      ${F("M34 52 C36 70 34 82 28 91.6 L40 88 L44 100 L54 92 C44 80 38 66 34 52 Z", c.shade, 0.6)}
      ${L("M66 72 C68 82 72 86 76 90 M52 74 C52 82 54 88 58 92", c.shade, 2)}
      ${S("M60 22 C76 24 80 36 79 47 C78 60 70 67 60 67 C50 67 42 60 41 47 C40 36 44 24 60 22 Z", deepen(c.line, 0.55), c, 2.2)}
      ${`<path d="M41 40 C43 28 50 22 60 22 C70 22 77 28 79 40 L75 45 L71 34 L66 44 L60 32 L54 44 L49 34 L45 45 Z" fill="${ICE}" stroke="${c.line}" stroke-width="1.6" stroke-linejoin="round"/>`}
      <g class="blink"><ellipse cx="51.5" cy="50" rx="4.6" ry="5.2" fill="${SPARK}"/><ellipse cx="68.5" cy="50" rx="4.6" ry="5.2" fill="${SPARK}"/><circle cx="50.4" cy="48.2" r="1.8" fill="#fff"/><circle cx="67.4" cy="48.2" r="1.8" fill="#fff"/></g>
      <ellipse cx="60" cy="60" rx="2.8" ry="3" fill="${SPARK}" opacity=".7"/>
      ${F("M50 17 C40 24 37 34 37 44 C41 32 46 24 50 17 Z", M)}
    </g>
    ${L("M14 32 V42 M9.6 34.4 L18.4 39.6 M18.4 34.4 L9.6 39.6 M104 24 V34 M99.6 26.4 L108.4 31.6 M108.4 26.4 L99.6 31.6", ICE, 1.8)}`;
  },

  // ── Ember Imp — cheeky little fire imp: curved horns, bat wings, spade tail, fangs, a live flame held in one hand
  emberimp: (c) => {
    const wing = S("M40 66 C32 50 20 44 6 46 C12 52 12 58 10 66 C17 64 20 67 21 74 C27 71 33 74 38 80 Z", c.shade, c), horn = S("M44 26 C36 24 32 16 35 7 C39 14 46 14 53 20 Z", "#f2e3c0", c, 2);
    return `
    ${floorShadow(60, 107, 28)}
    <g class="tail-wag">${tube("M74 94 C90 100 102 96 100 82", c.shade, c.line, 4)}${S("M100 66 L109 80 Q100 78 91 80 Z", c.shade, c, 2)}</g>
    <g class="tail-wag">${wing}${mirror(wing)}</g>
    <g class="breathe">
      ${S("M44 62 C36 76 38 88 43 95 L40 108 H57 L58 100 H62 L63 108 H80 L77 95 C82 88 84 76 76 62 Z", c.body, c)}
      <ellipse cx="60" cy="83" rx="13" ry="12.5" fill="${belly(c)}"/>
      ${tube("M76 71 Q86 76 88 67", c.body, c.line, 5.4)}${tube("M44 71 Q38 80 45 85", c.body, c.line, 5.4)}
      ${flame(89, 66, 9.6, 25, FIRE)}${flame(89, 65, 5.4, 14, FIRE2)}
    </g>
    <g class="head-tilt">
      ${horn}${mirror(horn)}
      ${S("M36 40 L20 32 Q22 46 36 52 Z M84 40 L100 32 Q98 46 84 52 Z", c.body, c)}
      ${S("M34 42 C34 26 46 19 60 19 C74 19 86 26 86 42 C86 58 74 67 60 67 C46 67 34 58 34 42 Z", c.body, c)}
      ${flame(60, 31, 5.6, 17, FIRE)}${flame(60, 30, 3, 9, FIRE2)}
      ${ey(c, 48, 44, 5.6)}${ey(c, 72, 44, 5.6)}
      ${L("M40 34 L53 37 M80 34 L67 37", INK, 2.2)}
      ${F("M48 54 Q60 59 72 54 Q70 64 60 64 Q50 64 48 54 Z", "#5a1c14")}${F("M51 55.2 L53.6 60 L56 56.4 Z M69 55.2 L66.4 60 L64 56.4 Z", "#fff")}
    </g>`;
  },

  // ── Tide Spirit — a living breaker: curling crest rolling over with a foam lip, face in the hollow, foam skirt and spray
  tidespirit: (c) => {
    const B = belly(c), M = tint(c.body, 0.35), FO = "#f4fbff";
    return `
    ${floorShadow(58, 107, 42)}
    <g class="breathe">
      ${S("M10 104 C4 60 20 14 62 12 C92 11 112 28 111 48 C110 60 98 64 92 56 C88 46 78 42 70 47 C60 54 66 76 82 84 C94 90 104 94 110 104 Z", c.body, c)}
      ${F("M12 100 C10 62 24 24 58 17 C36 32 26 66 34 100 Z", c.shade, 0.6)}
      ${L("M34 88 C30 62 40 34 66 24 M46 90 C42 68 48 44 72 33", M, 2.6)}
      ${`<path d="M62 12 C78 8 100 14 108 28 C114 38 115 52 107 59 C104 64 98 62 97 58 C92 62 87 57 90 52 C84 52 82 46 86 43 C80 42 79 36 84 34 C78 32 76 27 80 24 C73 24 66 19 62 12 Z" fill="${FO}" stroke="${c.line}" stroke-width="2.4" stroke-linejoin="round"/>`}
      ${L("M88 22 C98 28 103 36 103 46", "#bcd8ea", 2)}
      ${ceye(35, 64, 5.2)}${ceye(53, 64, 5.2)}${grin(44, 73, 5)}
      ${`<path d="M8 107 C3 102 6 94 14 95 C16 89 26 89 29 94 C33 88 43 88 46 94 C51 88 60 89 63 94 C68 88 78 90 80 95 C87 90 95 92 97 97 C104 94 113 98 111 107 Z" fill="${FO}" stroke="${c.line}" stroke-width="2.4" stroke-linejoin="round"/>`}
      ${L("M20 101 Q25 97 29 101 M52 101 Q57 97 62 101 M84 102 Q88 98 92 102", "#bcd8ea", 1.8)}
    </g>
    <circle cx="98" cy="74" r="3.4" fill="${B}" stroke="${c.line}" stroke-width="1.6"/><circle cx="88" cy="68" r="2.2" fill="${B}" stroke="${c.line}" stroke-width="1.4"/><circle cx="22" cy="18" r="3" fill="${B}" stroke="${c.line}" stroke-width="1.6"/><circle cx="33" cy="10" r="2" fill="${B}" stroke="${c.line}" stroke-width="1.4"/>`;
  },

  // ── Stone Guardian — carved temple statue: heavy brow and long nose, headdress blocks, folded arms, glowing rune, moss on a plinth
  stoneguardian: (c) => {
    const H = tint(c.body, 0.3), D = deepen(c.shade, 0.25), M = "#7fae52";
    return `
    ${floorShadow(60, 108, 42)}
    ${S("M16 96 H104 V108 H16 Z", c.shade, c)}${L("M38 97 V107 M80 97 V107", c.line, 1.6)}
    <g class="breathe">
      ${S("M24 60 Q22 56 30 55 H90 Q98 56 96 60 L98 97 H22 Z", c.body, c)}
      ${S("M22 66 Q20 58 32 58 L40 60 L36 78 L60 76 V88 L26 92 Q20 90 20 84 Z M98 66 Q100 58 88 58 L80 60 L84 78 L60 76 V88 L94 92 Q100 90 100 84 Z", H, c)}
      ${L("M53 78 V87 M48 78.6 V87.6 M67 78 V87 M72 78.6 V87.6", c.line, 1.5)}
    </g>
    <g class="head-tilt">
      ${S("M28 24 H40 V52 L36 58 H28 Z M92 24 H80 V52 L84 58 H92 Z", c.shade, c)}${L("M29 33 H39 M29 42 H39 M29 50 H39 M81 33 H91 M81 42 H91 M81 50 H91", c.line, 1.6)}
      ${S("M34 26 L38 12 H82 L86 26 Z", c.shade, c)}
      ${S("M36 26 H84 V56 Q84 70 72 72 H48 Q36 70 36 56 Z", c.body, c)}
      ${`<path d="M60 13.6 L66 19 L60 24.6 L54 19 Z" fill="${SPARK}" stroke="${c.line}" stroke-width="1.6"/>`}
      ${F("M41 38 H55 V48 H41 Z M65 38 H79 V48 H65 Z", D)}
      <g class="blink"><circle cx="49" cy="43.4" r="3.6" fill="${SPARK}"/><circle cx="71" cy="43.4" r="3.6" fill="${SPARK}"/><circle cx="48" cy="42.2" r="1.3" fill="#fff"/><circle cx="70" cy="42.2" r="1.3" fill="#fff"/></g>
      ${S("M38 31 H82 V38 H66 L67 56 H53 L54 38 H38 Z", H, c, 2)}
      ${L("M50 63 Q60 67 70 63", c.line, 2.6)}
      ${L("M80 60 L76 56 L78 52", c.line, 1.4, 0.7)}
    </g>
    ${F("M16 95 Q18 89 25 92 Q29 87 35 92 Q39 92 40 96 L37 101 L33 97 L28 102 L24 97 L19 100 Z M78 10.6 Q86 11 88 24 L84 29 L81 22 L76 20 L73 13 Z", M)}`;
  },

  // ── Gale Djinn — genie of the wind: topknot and earrings, crossed arms with gold cuffs, sash, twisting whirlwind instead of legs (float)
  galedjinn: (c) => {
    const G = "#f2c94c", B = belly(c), W = tint(c.body, 0.5);
    return `
    ${floorShadow(64, 109, 16)}
    <g class="tail-wag">
      ${S("M40 76 C50 82 72 82 82 76 C88 84 82 90 74 91 C84 92 82 100 72 101 C76 104 70 108 60 107 C66 103 62 101 56 99 C48 97 48 92 52 90 C42 88 36 84 40 76 Z", c.shade, c)}
      ${L("M48 85 C58 88 68 87 76 84 M58 95 C64 97 70 96 75 95", W, 2.2)}
    </g>
    <g class="breathe">
      ${S("M42 52 C28 50 20 56 22 66 C24 74 32 78 40 74 L42 80 H78 L80 74 C88 78 96 74 98 66 C100 56 92 50 78 52 Z", c.body, c)}
      ${S("M24 60 C22 70 28 77 38 75 L66 70 C71 68 70 61 64 62 L42 64 Z", c.body, c)}${S("M96 60 C98 70 92 77 82 75 L54 70 C49 68 50 61 56 62 L78 64 Z", c.body, c)}
      ${`<path d="M41 63.6 L49 62.6 L50.6 72.6 L43 74.2 Z M79 63.6 L71 62.6 L69.4 72.6 L77 74.2 Z M40 75 Q60 82 80 75 L81 82 Q60 89 39 82 Z" fill="${G}" stroke="${c.line}" stroke-width="2" stroke-linejoin="round"/>`}
      <circle cx="60" cy="82" r="3.4" fill="${SPARK}" stroke="${c.line}" stroke-width="1.4"/>
    </g>
    <g class="head-tilt">
      ${S("M56 20 C52 12 62 8 72 6 C82 6 88 12 82 18 C80 14 76 14 74 16 C70 22 66 22 64 22 Z", c.shade, c)}
      ${`<path d="M53 18.6 H67 L69 24 H51 Z" fill="${G}" stroke="${c.line}" stroke-width="2" stroke-linejoin="round"/>`}
      ${S("M38 38 L26 30 Q25 44 38 49 Z M82 38 L94 30 Q95 44 82 49 Z", c.body, c)}
      <circle cx="31" cy="48" r="3" fill="none" stroke="${G}" stroke-width="2"/><circle cx="89" cy="48" r="3" fill="none" stroke="${G}" stroke-width="2"/>
      ${S("M36 40 C36 28 46 22 60 22 C74 22 84 28 84 40 C84 52 74 60 60 60 C46 60 36 52 36 40 Z", c.body, c)}
      ${ey(c, 49, 39, 4.8)}${ey(c, 71, 39, 4.8)}
      ${L("M42 30.6 Q48 28 54 32 M78 30.6 Q72 28 66 32", INK, 2.4)}
      ${F("M50 48.4 Q60 52 70 48.4 Q68 56 60 56 Q52 56 50 48.4 Z", "#fff")}${L("M50 48.4 Q60 52 70 48.4 Q68 56 60 56 Q52 56 50 48.4 Z", INK, 1.4)}
    </g>
    ${L("M10 40 C16 34 22 40 17 43 M104 86 C112 82 114 90 108 91", ICE, 2.4)}`;
  },

  // ── Magma Beast — armoured quadruped, side view: basalt back plates over a glowing hide, blunt horned snout, stumpy legs, ember club tail
  magmabeast: (c) => {
    const D = deepen(c.shade, 0.3), R = deepen(c.shade, 0.12), G = "#f2e3c0", toe = (x) => F(`M${x} 107.6 q-.4 -5 3 -5 q3.4 0 3 5 Z M${x + 7} 107.6 q-.4 -5 3 -5 q3.4 0 3 5 Z`, G);
    return `
    ${floorShadow(60, 108, 46)}
    <g class="tail-wag">${S("M28 64 Q12 66 9 52 L17 50 Q20 58 30 54 Z", c.body, c)}${S("M12 54 C3 48 4 38 11 33 C11 28 13 25 16 21 C18 27 22 29 22 35 C27 42 24 51 16 54 Z", FIRE, c, 2)}${F("M12.6 50 C8 46 10 40 14 36 C17 40 20 45 16 50 Z", FIRE2)}</g>
    <g class="breathe">
      ${S("M42 82 L44 104 Q44 108 48 108 H61 L62 84 Z M78 82 V104 Q78 108 82 108 H95 L95 80 Z", D, c)}
      ${S("M22 62 L22 42 L35 48 L40 23 L53 40 L63 13 L74 36 L88 24 L89 48 L96 60 Z", FIRE, c)}${F("M28 58 L27 48 L38 53 L42 34 L54 47 L63 26 L72 44 L83 36 L84 56 Z", FIRE2)}
      ${S("M17 74 C15 58 30 47 54 46 C78 45 96 56 97 74 C96 86 90 90 84 91 L85 104 Q85 108 81 108 H66 Q62 108 63 104 L64 93 Q52 95 42 92 L44 104 Q44 108 40 108 H25 Q21 108 22 104 L23 91 Q17 84 17 74 Z", c.body, c)}
      ${S("M20 62 L27 46 L37 52 L42 34 L54 47 L63 28 L73 47 L84 39 L87 56 Q78 64 70 58 Q62 66 54 58 Q44 66 38 59 Q28 67 20 62 Z", R, c, 2.2)}
      ${L("M42 40 L45 52 M63 34 L63 50 M82 45 L79 54 M28 51 L30 58", tint(c.shade, 0.35), 2)}
      ${L("M22 78 L31 73 L37 81 L47 74 L55 84 L64 76 M37 81 L34 92 M55 84 L53 91 M28 97 L35 101 M70 97 L77 101", FIRE, 3.2)}${L("M31 73 L37 81 L47 74 L55 84", FIRE2, 1.3)}
      ${toe(26)}${toe(67)}
    </g>
    <g class="head-tilt">
      ${S("M70 52 C62 44 64 32 73 26 C74 37 80 42 90 46 Z", G, c, 2.2)}
      ${S("M66 68 C65 52 77 44 91 45 C105 46 114 56 114 71 C114 85 104 91 91 90 C76 90 67 82 66 68 Z", c.body, c)}
      ${S("M82 76 C84 67 110 66 113 74 C114 85 104 91 93 90 C84 89 81 82 82 76 Z", R, c, 2)}
      ${S("M95 69 Q96 58 106 52 Q110 60 107 69 Z", G, c, 2)}
      <g class="blink"><circle cx="82" cy="63" r="5.6" fill="${FIRE2}" stroke="${INK}" stroke-width="1.5"/><circle cx="83" cy="63" r="3.1" fill="${INK}"/><circle cx="82" cy="61.4" r="1.2" fill="#fff"/></g>
      ${L("M74 56 L88 58.6", INK, 2.6)}
      ${L("M94 75.6 L95 75 M106 75 L107 75.4", FIRE2, 2.8)}${L("M86 81 Q97 87 109 80", FIRE, 2.6)}${F("M89.6 82 L91.4 77.6 L94 83.6 Z M101.6 83.6 L104 77.6 L106 81.8 Z", G)}
    </g>`;
  },

  // ── Crystal Golem — walking geode: rough rocky torso split open on a glowing crystal hollow, tall crystal spires on its back and shoulders
  crystalgolem: (c) => {
    const M = tint(c.body, 0.45), Q = deepen(c.body, 0.35), X = ICE, XD = "#7cbbe8",
      spire = (x, y, w, h, r) => `<g transform="rotate(${r} ${x} ${y})"><path d="M${x - w} ${y} V${(y - h + w * 1.3).toFixed(1)} L${x} ${y - h} L${x + w} ${(y - h + w * 1.3).toFixed(1)} V${y} Z" fill="${X}" stroke="${c.line}" stroke-width="2.2" stroke-linejoin="round"/><path d="M${x} ${(y - h + 1.6).toFixed(1)} V${y} H${(x + w - 1.2).toFixed(1)} V${(y - h + w * 1.3).toFixed(1)} Z" fill="${XD}" opacity=".7"/></g>`,
      arm = `${S("M32 56 L20 56 L12 70 L17 80 L30 78 L35 66 Z", Q, c)}${S("M8 84 L15 77 H28 L33 86 L30 99 L19 103 L9 97 Z", c.body, c)}`;
    return `
    ${floorShadow(60, 107, 40)}
    ${spire(60, 44, 8, 36, 0)}${spire(45, 46, 6.5, 32, -22)}${spire(75, 46, 6.5, 32, 22)}${spire(28, 58, 5, 24, -38)}${spire(92, 58, 5, 24, 38)}
    ${arm}${mirror(arm)}
    <g class="breathe">
      ${S("M38 92 H57 V108 H35 Z M82 92 H63 V108 H85 Z", Q, c)}
      ${S("M34 50 L46 36 L62 33 L76 37 L88 52 L92 74 L82 94 L60 99 L38 94 L28 74 Z", c.body, c)}
      ${F("M29.6 74 L42 84 L60 97.6 L38.6 93 Z M90.4 74 L78 84 L60 97.6 L81.4 93 Z", Q, 0.5)}
      ${S("M46 74 L52 69 L60 72 L69 69 L75 75 L70 87 L60 92 L50 87 Z", "#33507a", c, 2)}
      ${F("M50 86 L51 76 L55 82 L58 73 L62 84 L67 74 L70 86 L60 91 Z", SPARK)}
      ${F("M38 50 L48 39 L60 36 L52 46 L42 56 Z", M, 0.8)}
      ${ceye(50, 57, 4.8)}${ceye(71, 57, 4.8)}${grin(60.5, 63, 4.4)}
    </g>`;
  },

  // ── Mist Phantom — tall ghost rising out of a fog bank: raised sleeves, big hollow eyes, open "boo" mouth, body dissolving in pale layers (float)
  mistphantom: (c) => {
    const G = tint(c.body, 0.18), M = tint(c.body, 0.5), P = tint(c.body, 0.74), D = deepen(c.line, 0.5);
    return `
    ${floorShadow(60, 110, 30)}
    <g class="tail-wag">${S("M44 88 C24 92 10 84 8 72 C6 62 18 58 22 66 C24 71 19 74 16 71 C18 80 32 80 42 74 Z M78 90 C96 96 112 88 112 76 C112 67 101 65 99 72 C98 77 103 79 106 76 C103 84 92 84 82 78 Z", M, c, 2.2)}</g>
    <g class="breathe">
      ${S("M36 46 C26 48 20 42 21 32 L15 27 L20 27 L19 19 L24 24 L28 18 L29 26 C31 32 34 34 40 33 Z M84 46 C94 48 100 42 99 32 L105 27 L100 27 L101 19 L96 24 L92 18 L91 26 C89 32 86 34 80 33 Z", G, c)}
      ${S("M54 13 C58 8 66 4 76 6 C71 9 71 12 74 15 C88 20 92 34 90 50 C88 66 94 74 92 88 C86 84 82 84 80 90 C78 99 70 102 66 112 C62 104 60 98 54 99 C48 101 46 94 42 89 C38 84 32 86 27 90 C28 76 32 66 30 50 C28 32 36 17 54 13 Z", G, c)}
      ${F("M31.4 62 C44 56 54 70 68 63 C78 58 84 62 89 64 C90 72 92 78 90.8 85.6 C85 82.4 80 84 78.6 89 C76 97 70 100 66 108 C62.6 101 59 96.6 53.6 97.6 C49 98.6 47 93 43 88 C39 83 33.6 84 28.8 87 C30 78 32 72 31.4 62 Z", M)}
      ${L("M40 72 Q46 68 52 73 T66 74 M58 84 Q66 80 72 84 T84 78 M50 90 L54 88", P, 2.6)}
      ${F("M34.6 42 C34 28 42 18 54 15.6 C46 23 43 31 43 43 Z", "#fff", 0.35)}
      ${S("M41 41 C41 28 49 21 61 21 C74 21 81 29 81 41 C81 53 73 59 61 59 C49 59 41 53 41 41 Z", D, c, 2)}
      <g class="blink"><ellipse cx="52" cy="39" rx="5.4" ry="6.6" fill="${P}"/><ellipse cx="70" cy="39" rx="5.4" ry="6.6" fill="${P}"/><circle cx="53" cy="40" r="2.8" fill="${D}"/><circle cx="71" cy="40" r="2.8" fill="${D}"/><circle cx="52" cy="38.4" r="1.2" fill="#fff"/><circle cx="70" cy="38.4" r="1.2" fill="#fff"/></g>
      ${F("M55.6 49 Q61 46.6 66.4 49 Q65.6 56 61 56 Q56.4 56 55.6 49 Z", P)}${L("M46 30.6 Q50 28 54 30 M68 30 Q72 28 76 30.6", P, 2, 0.8)}
    </g>
    ${L("M10 104 H30 M20 109 H38 M88 102 H108 M82 108 H98", P, 2.8, 0.55)}`;
  },

  // ── Cinder Hound — alert ash-coated hound, side view: flame mane down the neck, burning tail, smouldering paws, ember eye
  cinderhound: (c) => {
    const D = deepen(c.shade, 0.25), B = belly(c);
    return `
    ${floorShadow(60, 108, 42)}
    <g class="tail-wag">${S("M34 62 C24 66 11 60 8 48 C5 38 11 33 9 22 C17 27 20 34 19 40 C24 35 25 28 22 18 C34 26 36 40 32 48 C38 48 42 54 40 62 Z", FIRE, c, 2)}${F("M34 60 C24 61 14 56 13 45 C18 50 22 48 22 42 C27 47 27 53 34 60 Z", FIRE2)}</g>
    <g class="breathe">
      ${S("M44 76 Q52 86 49 94 L52 104 Q52 108 56 108 H66 Q69 104 62 101 L60 94 L64 76 Z M80 70 L90 90 L91 104 Q91 108 95 108 H105 Q108 104 101 101 L98 68 Z", D, c)}
      ${S("M84 40 C72 46 60 52 44 51 C28 50 20 58 20 68 Q20 77 25 82 Q26 88 20 94 L23 104 Q23 108 27 108 H39 Q42 104 36 101 L35 95 Q46 89 51 79 Q60 86 71 84 L73 104 Q73 108 77 108 H88 Q92 104 85 101 L87 82 Q99 72 97 54 Z", c.body, c)}
      ${F("M52.4 79 Q60 84.6 71 82.6 Q88 78 95.6 58 Q92 54 88 56 Q78 74 52.4 79 Z", B, 0.9)}
      ${L("M50 80 Q53 68 43 61 M71 84 Q66 74 71 63", c.shade, 2.4)}
      ${L("M29 70 L34 65 L37 72 L42 68 M57 72 L61 66 L65 71 M77 92 L82 88 L81 97 M27 92 L32 89", FIRE, 2.4)}
      ${L("M29 107 V104 M34.6 107 V104 M79 107 V104 M84.4 107 V104", c.line, 1.6)}
      ${S("M96 22 C86 18 82 12 82 5 C74 11 72 17 74 22 C66 20 62 14 61 8 C55 18 58 26 62 30 C54 30 49 27 46 21 C44 32 50 40 57 43 C52 46 47 46 43 44 C48 56 62 58 70 55 C68 62 72 66 76 68 C78 60 88 56 92 50 Z", FIRE, c, 2)}
      ${F("M92 26 C84 22 80 18 79 14 C75 21 79 26 82 29 C74 29 69 26 66 21 C65 31 70 36 76 38 C69 41 63 40 58 37 C62 47 72 50 79 47 C76 52 77 56 78 59 C82 52 90 48 92 42 Z", FIRE2)}
    </g>
    <g class="head-tilt">
      ${S("M82 26 L79 7 Q90 11 95 22 Z", D, c)}
      ${S("M78 44 C74 30 82 20 93 21 C100 22 103 26 105 31 L113 36 Q116 43 111 47 L100 50 C95 59 82 58 78 44 Z", c.body, c)}
      ${S("M86 30 C87 21 91 14 98 9 C102 16 103 22 99 27 Z", c.shade, c)}
      ${F("M112.6 41 Q112.6 45 109 46 L99 48.6 C94 55 87 54 83 50 C94 50 100 43 112.6 41 Z", B)}
      <g class="blink"><circle cx="95" cy="35" r="4.6" fill="${FIRE2}" stroke="${INK}" stroke-width="1.4"/><circle cx="96" cy="35" r="2.5" fill="${INK}"/><circle cx="95" cy="33.6" r="1.1" fill="#fff"/></g>
      ${L("M88.6 29.6 L98 31", INK, 2.2)}${F("M101 47.6 L103 51.4 L105 46.6 Z", "#fff")}
      <ellipse cx="111.6" cy="38" rx="2.8" ry="2.4" fill="${INK}"/>${L("M97 46.4 Q105 47.4 110.6 44", INK, 1.7)}
    </g>`;
  },

  // ── Thunder Roc — storm raptor head-on with wings raised: fingered wings with bolt bars, crest, hooked beak, talons gripping a bolt (float)
  thunderroc: (c) => {
    const D = deepen(c.shade, 0.2), wing = `${S("M46 52 C38 40 28 26 10 12 C6 20 7 30 12 38 L7 38 C8 48 13 54 20 58 L15 60 C18 68 25 72 32 73 L29 76 C36 82 44 82 50 78 Z", c.shade, c)}${S("M48 50 C40 42 32 32 20 24 C22 38 32 52 46 62 Z", c.body, c, 1.8)}<path d="M22 44 L32 52 L29 55 L41 66 L34 65 L37 61 L25 53 L28 50 Z" fill="${FIRE2}"/>`;
    return `
    ${floorShadow(60, 109, 22)}
    <g class="tail-wag">${wing}${mirror(wing)}</g>
    ${S("M50 84 L42 104 L52 100 L60 107 L68 100 L78 104 L70 84 Z", D, c)}
    <g class="breathe">
      ${S("M44 48 C38 64 42 84 60 92 C78 84 82 64 76 48 Z", c.body, c)}
      ${F("M49 56 Q60 64 71 56 C74 70 70 82 60 88 C50 82 46 70 49 56 Z", belly(c))}
      ${L("M54 67 L57 70 L60 67 L63 70 L66 67 M55 76 L57.6 78.6 L60 76 L62.4 78.6 L65 76", c.line, 1.5, 0.6)}
      ${`<path d="M36 92 L56 88 L54 94 L74 88 L86 93 L64 99 L66 94 Z" fill="${FIRE2}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round"/>`}
      ${L("M50 87 L47 96 M53 88 L53 97 M56 87 L58 95 M64 87 L62 95 M67 88 L67 96 M70 87 L73 94", BEAK, 3)}
    </g>
    <g class="head-tilt">
      ${S("M44 32 L30 20 L45 23 L42 8 L54 18 L60 6 L66 18 L78 8 L75 23 L90 20 L76 32 Z", c.shade, c)}
      ${S("M40 38 C40 24 48 17 60 17 C72 17 80 24 80 38 C80 50 72 57 60 57 C48 57 40 50 40 38 Z", c.body, c)}
      ${F("M43 38 Q52 28 60 36 Q68 28 77 38 Q76 50 60 52 Q44 50 43 38 Z", belly(c))}
      ${ceye(50.5, 38, 4.6)}${ceye(69.5, 38, 4.6)}
      ${L("M42 30 L56 34.6 M78 30 L64 34.6", INK, 2.8)}
      ${`<path d="M53 41 Q60 36 67 41 Q67 48 60 57 Q53 48 53 41 Z" fill="${BEAK}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round"/>`}${L("M54 46 Q60 49 66 46", "#a86f12", 1.4)}
    </g>`;
  },

  // ── Glacier Titan — towering ice giant: snow-capped shoulders, icicle beard, carved ice crown, cold blue seams, slab fists
  glaciertitan: (c) => {
    const M = tint(c.body, 0.3), SN = "#f4fbff", arm = `${S("M30 44 L16 48 L10 74 L28 76 L34 60 Z", c.shade, c)}${S("M8 74 H29 L32 94 L24 101 H11 L7 92 Z", M, c)}${L("M13 92 V100 M19 92 V100 M25 91 V99", c.line, 1.6)}<path d="M8 56 C8 44 18 38 30 40 L38 46 L34 54 L30 49 L26 60 L21 52 L16 63 L13 54 Z" fill="${SN}" stroke="${c.line}" stroke-width="2.2" stroke-linejoin="round"/>`;
    return `
    ${floorShadow(60, 107, 42)}
    <g class="breathe">
      ${S("M38 84 H57 V108 H34 Z M82 84 H63 V108 H86 Z", c.shade, c)}
      ${S("M28 42 H92 L88 72 L80 92 H40 L32 72 Z", c.body, c)}
      ${F("M41 72 L52 78 L60 71 L70 79 L80 72 L78 90 H42 Z", c.shade, 0.7)}
      ${L("M38 62 L46 68 L44 78 M82 62 L74 70 L77 80", ICE, 2.4)}
      ${arm}${mirror(arm)}
    </g>
    <g class="head-tilt">
      ${`<path d="M40 26 L37 10 L47 18 L52 7 L60 17 L68 7 L73 18 L83 10 L80 26 Z" fill="${ICE}" stroke="${c.line}" stroke-width="2.4" stroke-linejoin="round"/>`}${F("M52 10.6 L52 23 H46 Z M68 10.6 L74 23 H68 Z", "#fff", 0.7)}
      ${S("M38 24 H82 L84 44 L78 58 H42 L36 44 Z", M, c)}
      ${`<path d="M38 46 Q46 42 53 47 Q60 43 67 47 Q74 42 82 46 L78 62 L74 56 L70 72 L65 60 L60 80 L55 60 L50 72 L46 56 L42 62 Z" fill="${ICE}" stroke="${c.line}" stroke-width="2" stroke-linejoin="round"/>`}
      ${F("M55 50.5 H65 Q64 56 60 56 Q56 56 55 50.5 Z", INK)}
      ${ceye(49.5, 37, 4.6)}${ceye(70.5, 37, 4.6)}
      ${L("M41 28.6 L55 31 M79 28.6 L65 31", SN, 4.4)}
    </g>`;
  },

  // ── Sand Wisp — a dust devil: banded funnel balanced on its tip, headscarf knot, grains whirling around it (float)
  sandwisp: (c) => {
    const M = tint(c.body, 0.4), D = deepen(c.shade, 0.2), K = "#c8543a";
    return `
    ${floorShadow(60, 109, 18)}
    ${L("M12 62 C10 72 22 78 34 80 M108 50 C110 60 100 68 90 70 M84 96 C92 95 98 92 99 88", M, 2.6, 0.8)}
    <g class="tail-wag">${`<path d="M88 24 C98 16 108 20 112 14 C113 24 106 30 98 30 C106 34 110 40 108 46 C98 44 90 38 86 30 Z" fill="${K}" stroke="${c.line}" stroke-width="2.2" stroke-linejoin="round"/>`}</g>
    <g class="breathe">
      ${S("M18 34 C16 22 36 16 58 16 C82 16 100 22 98 34 C97 44 94 48 90 52 C96 58 90 66 80 69 C85 75 80 81 72 84 C76 88 72 94 66 96 C67 101 64 106 60 107.6 C55 105 54 100 55 96 C46 95 42 89 45 84 C34 82 30 75 34 69 C24 66 20 58 26 52 C20 47 18 42 18 34 Z", c.body, c)}
      ${F("M26 52 C42 62 76 62 90 52 C95 58 90 65 80 68 C64 74 48 74 34 68.6 C24 65 22 58 26 52 Z M45 84 C54 89 64 88 72 84 C75 88 71 93 66 95.4 C62 97 58 97 55 95.6 C47 94 43 89 45 84 Z", c.shade, 0.8)}
      ${L("M34 69 C48 75 66 75 80 69 M45 84 C54 88 64 88 72 84 M55 96 C59 97.4 63 97.4 66 96", c.line, 1.6, 0.6)}
      ${`<path d="M18 30 C18 20 36 14 58 14 C80 14 98 20 98 30 C86 24 74 22.6 58 22.6 C42 22.6 30 24 18 30 Z" fill="${K}" stroke="${c.line}" stroke-width="2.2" stroke-linejoin="round"/>`}${L("M34 21 L36 17.6 M50 19 L51 15.6 M66 19 L67 15.6 M82 21 L82 18", FIRE2, 2.2)}
      ${ey(c, 46, 37, 5.2)}${ey(c, 70, 37, 5.2)}${grin(58, 45, 5)}
      ${[[36, 58], [52, 64], [68, 62], [82, 57], [50, 78], [66, 77]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${D}"/>`).join("")}
    </g>
    ${[[14, 50, 2.4], [22, 88, 2], [104, 70, 2.4], [36, 98, 1.8], [88, 84, 2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c.body}" stroke="${c.line}" stroke-width="1.2"/>`).join("")}`;
  },
};

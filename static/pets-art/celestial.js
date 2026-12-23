// pets-art/celestial.js — BESPOKE hand-drawn SVG art for CELESTIAL beasts (NADO Pets).
// Cosmic/starry mythical creatures — the rare chase pets (tier 3–6). Each value: (c) => "<svg inner
// markup>" for viewBox 0 0 120 120, creature centered ~ (60,64), within x,y ∈ [6,114]. Palette-driven:
// colours come from the coat object c (c.body main / c.shade accent / c.line outline); real hues are NOT
// hardcoded (every pet is recoloured at hatch). Only the fixed COSMIC accents stay constant across coats:
// glow #eafff4, star #ffd24a, aura #bfe3ff / #a15cf0, plus universal horn/tooth/fire tints. Method:
// ONE continuous silhouette + two-tone shading (c.shade + belly) + clean cute face + every appendage
// tucked so nothing floats. Animate: torso .breathe, head .head-tilt, tails/wings/fins .tail-wag.
import { INK, ceye, belly, tint, deepen, tube, pom, mirror, lum } from "../pets-draw.js";

// fixed cosmic + universal accents (constant across coats)
const GLOW = "#eafff4", STAR = "#ffd24a", AURA = "#bfe3ff", NEBULA = "#a15cf0",
  HORN = "#f2c94c", TOOTH = "#ffffff", FIRE = "#ff7a1a", FIRE2 = "#ffd24a", MANE = "#f2a03b";

// ── local drawing helpers ────────────────────────────────────────────────────────────────
const floor = (cx, y, w) => `<ellipse cx="${cx}" cy="${y}" rx="${w}" ry="${(w * 0.18).toFixed(1)}" fill="#000" opacity=".2"/>`;
const dot = (x, y, r = 1.4, f = STAR) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;
const freckles = (pts, r = 1.3, f = STAR) => pts.map(([x, y]) => dot(x, y, r, f)).join("");
const spark = (x, y, s = 4, f = STAR) => { const i = s * 0.36, P = (a, b) => `${(+a).toFixed(1)} ${(+b).toFixed(1)}`;
  return `<path d="M${P(x, y - s)} L${P(x + i, y - i)} L${P(x + s, y)} L${P(x + i, y + i)} L${P(x, y + s)} L${P(x - i, y + i)} L${P(x - s, y)} L${P(x - i, y - i)} Z" fill="${f}"/>`; };
const rays = (cx, cy, r0, r1, n, col, w = 3) => Array.from({ length: n }, (_, k) => {
  const a = (k * 360 / n) * Math.PI / 180, x1 = cx + r0 * Math.cos(a), y1 = cy + r0 * Math.sin(a), x2 = cx + r1 * Math.cos(a), y2 = cy + r1 * Math.sin(a);
  return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`; }).join("");

// one outlined shape / one flat shape / one drawn line, all in the batch's outline weight
const S = (d, fill, c, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${c.line}" stroke-width="${w}" stroke-linejoin="round"/>`;
const F = (d, fill, o = 1) => `<path d="${d}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
// the glossy eye; on a dark coat it gets a pale rim, so the face never sinks into the fur
const ey = (c, x, y, r = 4) => (lum(c.body) < 0.36 ? `<ellipse cx="${x}" cy="${y}" rx="${(r + 1.5).toFixed(1)}" ry="${(r * 1.15 + 1.5).toFixed(1)}" fill="${tint(c.body, 0.62)}"/>` : "") + ceye(x, y, r);
// a small closed grin
const grin = (x, y, w = 5, col = INK) => `<path d="M${x - w} ${y} Q${x} ${(y + w * 0.9).toFixed(1)} ${x + w} ${y}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linecap="round"/>`;

// a constellation: thin line through the points with a star dot on each
const con = (pts, r = 1.7, f = STAR) => `<path d="M${pts.map((p) => p.join(" ")).join(" L")}" fill="none" stroke="${f}" stroke-width="1" stroke-linejoin="round" opacity=".7"/>` + freckles(pts, r, f);
// a thick rope of body along one path: outline under, coat on top
const rope = (d, w, fill, line) => `<path d="${d}" fill="none" stroke="${line}" stroke-width="${w + 4.8}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${fill}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

export const ART_CELESTIAL = {
  // ── Star Dragon — long eastern dragon looping over itself: golden antlers and whiskers, pale belly scales, star-tipped tail
  stardragon: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.35), D = deepen(c.shade, 0.1), leg = (x, y) => `${S(`M${x - 6} ${y - 14} L${x - 7} ${y - 4} L${x - 10} ${y} H${x + 8} L${x + 5} ${y - 6} L${x + 6} ${y - 14} Z`, c.body, c)}${L(`M${x - 4} ${y} v-3 M${x + 2} ${y} v-3`, c.line, 1.6)}`;
    return `
    ${floor(58, 107, 40)}
    <g class="tail-wag">${rope("M30 70 C12 66 8 48 18 36 C22 31 28 32 28 38", 8, c.shade, c.line)}${spark(28, 38, 11)}</g>
    <g class="breathe">
      ${S("M22 60 L12 62 L20 70 Z M20 82 L9 84 L20 92 Z M34 98 L30 106 L44 102 Z", MANE, c, 2)}
      ${rope("M72 54 C92 62 98 84 82 92 C66 100 34 100 27 84 C22 68 42 62 54 70 C64 77 60 88 48 88", 17, c.body, c.line)}
      <path d="M78 60 C90 68 92 82 80 87 C64 95 40 94 32 82" fill="none" stroke="${B}" stroke-width="5" stroke-linecap="round"/>
      ${L("M84 64 L88 61 M88 72 L93 71 M87 80 L92 83 M78 87 L80 93 M66 91 L67 97 M52 92 L51 98 M40 88 L36 93", c.line, 1.3, 0.5)}
      ${leg(40, 107)}${leg(78, 107)}
      ${freckles([[34, 72], [44, 69], [54, 74], [92, 86], [70, 100]], 1.6)}
    </g>
    <g class="head-tilt">
      ${S("M52 50 L38 48 L46 40 L34 34 L46 28 L40 18 L58 22 Z", MANE, c, 2.2)}
      ${tube("M60 24 C58 14 52 10 46 10 M57 16 C60 12 60 9 59 7", HORN, c.line, 3)}${tube("M76 22 C77 13 83 9 89 10 M78 15 C76 11 77 9 79 7", HORN, c.line, 3)}
      ${S("M48 40 C46 26 56 19 68 19 C80 19 86 25 88 32 L104 34 Q113 38 110 47 C106 56 94 60 82 60 C64 62 50 56 48 40 Z", c.body, c)}
      ${F("M109 48 C105 55 94 58.6 82 58.6 C68 60 56 56 51 47 C66 54 94 54 109 46 Z", B)}
      ${F("M52 34 C54 25 62 21 72 21.6 C64 25 58 30 56 38 Z", L1)}
      ${ey(c, 70, 36, 5)}${ey(c, 88, 36, 4.4)}${L("M63 28.6 L74 28 M85 28 L92 29", c.line, 2.4)}
      <circle cx="101" cy="39" r="1.3" fill="${INK}"/><circle cx="107" cy="40" r="1.2" fill="${INK}"/>${L("M74 49 Q90 53 106 47", INK, 1.8)}${F("M82 50 L84 54.6 L87 50.6 Z M98 49.6 L100 53.6 L102.4 48.6 Z", TOOTH)}
      ${L("M104 46 C110 54 104 62 110 68 M80 52 C78 62 86 66 82 72", HORN, 2)}
    </g>
    ${spark(16, 18, 5)}${spark(106, 18, 4, GLOW)}`;
  },

  // ── Moon Rabbit — rabbit sitting in the cradle of a big crescent moon: one ear up, one folded, holding a rice cake
  moonrabbit: (c) => {
    const B = belly(c), P = tint(c.body, 0.6), MOON = "#ffe9a8", MD = "#e2b95a";
    return `
    ${floor(60, 107, 36)}
    ${S("M26 34 C2 66 22 108 60 108 C98 108 118 66 94 34 C100 62 84 84 60 84 C36 84 20 62 26 34 Z", MOON, { line: MD })}
    <circle cx="28" cy="82" r="3.4" fill="${MD}" opacity=".5"/><circle cx="92" cy="80" r="4" fill="${MD}" opacity=".5"/><circle cx="82" cy="95" r="2.4" fill="${MD}" opacity=".5"/>
    <g class="tail-wag">${pom(86, 84, 6, B, c.line)}</g>
    <g class="breathe">
      ${S("M60 54 C76 54 86 68 86 82 C86 94 76 98 60 98 C44 98 34 94 34 82 C34 68 44 54 60 54 Z", c.body, c)}
      ${F("M60 62 C70 62 74 74 73 84 C72 92 67 96 60 96 C53 96 48 92 47 84 C46 74 50 62 60 62 Z", B)}
      ${S("M36 90 C36 84 54 84 54 92 C54 99 48 100 44 100 C39 100 36 97 36 90 Z M84 90 C84 84 66 84 66 92 C66 99 72 100 76 100 C81 100 84 97 84 90 Z", c.body, c)}${F("M41 93 A4 3 0 1 0 49 93 A4 3 0 1 0 41 93 Z M71 93 A4 3 0 1 0 79 93 A4 3 0 1 0 71 93 Z", P)}
      <circle cx="60" cy="75" r="7" fill="#fffaf0" stroke="${c.line}" stroke-width="2"/>${S("M42 66 C40 74 48 79 55 77 C57 74 55 71 52 71 Z M78 66 C80 74 72 79 65 77 C63 74 65 71 68 71 Z", c.body, c, 2.2)}
    </g>
    <g class="head-tilt">
      ${S("M47 32 C38 20 39 8 45 7 C53 7 57 18 57 31 Z", c.body, c)}${F("M48 27 C43 19 43 12 45.6 11 C50 12 52.6 20 53 29 Z", P)}
      ${S("M64 31 C64 18 70 8 80 9 C90 11 97 22 97 34 C97 40 91 41 88 36 C85 30 82 27 78 27 C76 28 74 31 74 34 Z", c.body, c)}${F("M94 34 C93 24 87 15 80 13 C85 18 88 25 90 34 Q92.6 38 94 34 Z", P)}
      ${S("M35 46 C35 33 46 26 60 26 C74 26 85 33 85 46 C85 57 74 63 60 63 C46 63 35 57 35 46 Z", c.body, c)}
      ${F("M45 54 C47 48 54 47 60 50 C66 47 73 48 75 54 C74 60 67 61.6 60 61.6 C53 61.6 46 60 45 54 Z", B)}
      ${ey(c, 48, 43, 5)}${ey(c, 72, 43, 5)}
      ${F("M57 48.6 H63 L60 52.4 Z", "#ff9db0")}${L("M60 52 V54.6 Q57 58 53.6 55.6 M60 54.6 Q63 58 66.4 55.6", INK, 1.5)}${F("M58 57 H62 V60.4 H58 Z", TOOTH)}
    </g>
    ${spark(18, 22, 5)}${spark(106, 20, 4, GLOW)}`;
  },

  // ── Sun Bird — long curved bill of a real sunbird: perched in profile before a rayed sun, one wing thrown up, tail streamers trailing
  sunbird: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.4), D = c.shade, SE = "#d98a1a",
      sun = S(Array.from({ length: 28 }, (_, i) => { const a = i * Math.PI / 14, r = i % 2 ? 35 : i % 4 ? 42 : 49; return `${i ? "L" : "M"}${(58 + r * Math.sin(a)).toFixed(1)} ${(56 - r * Math.cos(a)).toFixed(1)}`; }).join(" ") + " Z", FIRE, { line: SE }, 2);
    return `
    ${floor(66, 108, 28)}
    ${sun}<circle cx="58" cy="56" r="31" fill="${STAR}"/>
    <g class="tail-wag">${S("M54 74 C42 86 26 90 7 88 C14 95 22 98 32 97 C26 103 20 107 13 110 C32 111 50 102 64 86 Z", D, c)}${L("M54 80 C42 91 30 93 16 91.6 M58 86 C48 97 36 103 24 107", FIRE2, 2)}</g>
    <g class="breathe">
      ${tube("M70 84 L69 103", HORN, c.line, 2.8)}${tube("M80 82 L82 103", HORN, c.line, 2.8)}${L("M62 107 L69 103 L75 107 M69 103 V107.6 M76 107 L82 103 L89 107 M82 103 V107.6", HORN, 3)}
      ${S("M71 27 C76 16 92 15 98 26 C102 34 97 42 97 53 C96 72 86 86 68 89 C56 90 48 86 47 79 C48 66 58 60 65 52 C70 45 68 35 71 27 Z", c.body, c)}
      ${F("M96 40 C93 47 97 52 95.4 58 C93 74 84 84 68 87.4 C60 88 55 86 53 83 C68 84 78 74 82 62 C84 54 86 44 96 40 Z", B)}${L("M82 66 q3 3 6 0 M76 73 q3 3 6 0 M85 57 q3 3 6 0 M69 79 q3 3 6 0", c.line, 1.5, 0.55)}
    </g>
    <g class="tail-wag">${S("M80 62 C80 48 66 42 57 30 C50 20 42 12 29 7 C31 14 26 15 19 14 C22 22 17 23 10 24 C16 31 14 34 9 38 C17 42 20 46 17 52 C27 52 31 57 31 65 C44 77 74 80 80 62 Z", c.body, c)}
      ${F("M29 7 C31 14 26 15 19 14 C22 22 17 23 10 24 C16 31 14 34 9 38 C17 42 20 46 17 52 C27 52 31 57 31 65 C35 68 40 71 45 72 C44 60 42 46 30 24 Z", D)}
      ${L("M22 17 C32 28 38 34 44 40 M13 26 C24 34 32 40 42 48 M13 39 C24 44 32 50 42 56 M22 53 C30 56 36 60 43 64", c.line, 1.6, 0.6)}${L("M36 14 C48 22 54 34 64 43 C70 49 73 53 73 60", L1, 2.6)}${L("M52 50 q4 5 9 5 M50 60 q6 5 12 4", c.line, 1.5, 0.5)}</g>
    <g class="head-tilt">
      ${S("M76 21 C70 19 68 12 71 7 C74 11 76 10 78 6 C82 9 82 12 84 14 C86 12 88 11 91 11 C92 16 90 20 87 21 Z", FIRE, c, 2.1)}${F("M78 20 C75 17 76 13 78 11 C80 14 83 16 83 20 Z", FIRE2)}
      ${S("M96 25 C105 25 112 32 113 44 C108 37 103 35 97 35 Z", deepen(c.line, 0.25), c, 2)}
      ${F("M75 28 C78 20 85 18 91 20 C84 22 80 26 78 32 Z", L1)}${ey(c, 88, 28, 4.8)}${L("M82 20.6 Q88 18 93.4 22", c.line, 1.9)}<ellipse cx="85" cy="38" rx="3.4" ry="2.1" fill="#ff8fa0" opacity=".7"/>
    </g>`;
  },

  // ── Comet Fox — trotting fox whose brush is a comet: burning head of ice-light and long streaming trails arching over its back
  cometfox: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.3), SOCK = deepen(c.shade, 0.45);
    return `
    ${floor(60, 108, 42)}
    <g class="tail-wag">
      ${S("M32 72 C16 70 6 54 12 36 C16 24 28 15 44 14 C38 18 37 21 37 23 C44 19 54 18 62 21 C52 24 47 28 45 32 C50 31 55 32 58 35 C44 36 38 46 40 60 Z", AURA, c)}
      ${F("M32 70 C20 66 12 52 17 38 C21 28 28 22 36 19 C30 28 30 32 32 34 C36 30 42 26 48 24 C40 32 38 38 38 40 C32 48 34 58 37 62 Z", "#fff", 0.7)}${F("M33 71 C26 68 20 58 22 50 C28 58 34 60 40 60 Z", c.body)}
    </g>
    <g class="breathe">
      ${S("M36 78 C38 87 46 90 48 96 L51 102 C56 103 57 105 56 107.6 H42 C40 101 38 95 30 88 Z M82 74 C92 76 102 82 105 91 C108 94 107 98 103 98 L97 96 C94 90 88 88 80 88 Z", c.shade, c)}${F("M42.6 106.4 L41 101 L49 100 L50 102.8 C54 103.6 55 104.6 54.8 106.4 Z M96 94 L101 86.6 C104 89.6 106 93 105 95.4 Q103 97.6 97.8 95 Z", SOCK)}
      ${S("M25 72 C25 59 40 55 56 58 C66 60 74 55 80 48 L95 60 C95 74 89 83 81 87 C79 92 78 96 78 101 C84 101.6 87 104 86 107.6 H69 C67 100 67 93 65 87 C57 86 49 86 43 85 C41 91 33 92 32 97 L33 101 C38 101.6 41 104 40 107.6 H24 C21 101 20 95 23 90 C27 84 25 79 25 72 Z", c.body, c)}
      ${F("M92 62 C93 74 86 83 79 86 L77 91 L66 90 L65 86.4 C74 84 80 74 80 62 Z", B)}
      ${F("M25 106.4 C23 102 22 98 23 94 L31.6 97.6 L32.4 102 C37 102.6 39.4 104 39 106.4 Z M69.8 106.4 C68.8 102 68.4 98 68 95 L77.8 97 L77.2 102.2 C82.6 102.6 85.4 104 85 106.4 Z", SOCK)}${L("M33 107 V104.6 M36.4 107 V105 M78 107 V104.6 M81.6 107 V105", L1, 1.4)}
      ${L("M42 66 C46 74 44 80 40 84", c.shade, 2.2)}${con([[34, 68], [46, 65], [54, 72], [64, 67]], 1.8)}
    </g>
    <g class="head-tilt">
      ${S("M70 38 L68 14 L84 28 Z M92 26 L104 12 L105 36 Z", c.body, c)}${F("M73 34 L71.4 20 L81 29 Z M96 27 L102 18 L102 33 Z", SOCK)}
      ${S("M66 46 C67 32 76 25 88 25 C100 25 106 33 107 42 L114 53 C110 60 104 62 98 64 Q92 70 86 66 C76 63 67 58 64 54 Z", c.body, c)}
      ${F("M65.6 53.6 C74 50 82 54 88 60 Q92 62 96 58 C100 52 106 50 112.4 53 C109 58.6 103 60.6 97.4 62.6 Q92 68 86.4 64.6 C77 61.6 69 57.6 65.6 53.6 Z", B)}
      ${F("M72 38 C75 31 82 27 90 27.4 C84 31 80 34 78 40 Z", L1)}
      ${ey(c, 80, 46, 4.8)}${ey(c, 100, 46, 4.4)}${F("M88.6 59 Q92.4 56.4 96 59 Q95.6 64 92.4 64.4 Q89 64 88.6 59 Z", INK)}
      ${spark(90, 34, 4.4)}
    </g>
    ${spark(58, 46, 4, GLOW)}${spark(112, 78, 3.6)}`;
  },

  // ── Nebula Whale — humpback gliding through space: long flippers, knobbly chin, clouds of nebula across the back, spout of stars (float)
  nebulawhale: (c) => {
    const B = belly(c), D = c.shade;
    return `
    ${floor(60, 110, 26)}
    <g class="tail-wag">${S("M34 62 C24 58 20 50 20 42 C14 42 8 38 6 30 C14 26 22 28 26 33 C28 26 34 20 42 22 C42 32 36 38 30 41 C32 48 38 52 46 54 Z", D, c)}</g>
    <g class="breathe">
      ${S("M66 82 C64 92 70 100 80 102 C84 96 84 90 80 84 Z", D, c)}
      ${S("M26 52 C36 58 44 44 66 38 C90 32 112 44 114 62 C115 76 104 86 86 88 C62 90 38 80 26 52 Z", c.body, c)}
      ${S("M50 42 L48 32 L62 38 Z", D, c, 2.2)}
      ${F("M112.6 65 C112 77 102 84.6 86 86.6 C70 87.8 54 84 42 73 C62 80 84 76 96 66 C102 62 108 62 112.6 65 Z", B)}
      ${L("M58 80 C72 82 88 78 98 68 M70 84 C84 84 96 78 104 68 M84 85.6 C94 83 104 77 110 69", c.line, 1.5, 0.5)}
      ${F("M48 56 C46 48 56 46 60 49 C62 42 74 42 76 48 C84 46 88 54 82 57 C80 62 70 62 68 59 C62 64 50 62 48 56 Z", NEBULA, 0.6)}${F("M56 54 C58 50 64 52 66 52 C68 48 74 50 74 53 C72 57 60 58 56 54 Z", "#ff9ed8", 0.7)}
      ${freckles([[54, 52], [66, 47], [79, 53], [44, 60], [88, 45]], 1.5)}${spark(70, 55, 3.4, GLOW)}
      ${S("M62 72 C52 78 42 92 40 106 C54 104 70 94 76 78 Z", D, c)}${L("M45 100 C52 92 58 86 66 80", c.line, 1.4, 0.5)}
      ${L("M96 66 C102 62 108 61 114 64", c.line, 2)}
      ${ey(c, 94, 56, 4.8)}<ellipse cx="88" cy="65" rx="3.4" ry="2" fill="#ff8fb0" opacity=".6"/>
      ${freckles([[107, 53], [104, 48], [98, 44]], 1.3, c.line)}
    </g>
    ${L("M88 34 C88 24 82 20 76 20 M90 34 C90 24 96 19 103 21", AURA, 3)}${spark(74, 17, 5)}${spark(106, 19, 4.4)}${spark(90, 12, 4.4, GLOW)}`;
  },

  // ── Galaxy Cat — cat sitting side-on and looking at you: spiral galaxy on the flank, star on the forehead, tail in a question mark
  galaxycat: (c) => {
    const B = belly(c), P = tint(c.body, 0.6), SPACE = "#3a2a6b";
    return `
    ${floor(56, 107, 38)}
    <g class="tail-wag">${rope("M36 100 C16 104 6 88 12 70 C16 58 28 54 28 44 C28 36 18 34 15 40", 8, c.body, c.line)}</g>
    <g class="breathe">
      ${S("M66 52 C50 54 30 66 28 88 C27 98 30 107 36 107 H92 Q92 100 85 99 L88 70 Z", c.body, c)}
      ${F("M86 64 C88 76 84 84 83 98 L74 98 C70 86 72 72 74 62 Z", B)}
      <g transform="rotate(-18 50 82)"><ellipse cx="50" cy="82" rx="16" ry="12" fill="${SPACE}"/><path d="M50 82 C54 78 60 82 56 87 C50 92 40 88 40 81 C40 74 50 71 58 74 M50 82 C46 85 42 82 45 78 C49 74 59 76 61 82 C62 88 56 92 48 92" fill="none" stroke="#ff9ed8" stroke-width="2.2" stroke-linecap="round"/><circle cx="50" cy="82" r="3" fill="#fff3c4"/></g>
      ${freckles([[40, 78], [61, 77], [43, 90], [57, 91]], 1.2, "#fff")}
      ${L("M64 107 C64 100 70 98 76 100 M80 107 V103 M86 107 V103", c.line, 1.8)}
    </g>
    <g class="head-tilt">
      ${S("M50 34 L48 9 L68 22 Z M84 22 L104 9 L102 34 Z", c.body, c)}${F("M54 28 L52.4 16 L63 23 Z M89 23 L99.6 16 L98 28 Z", P)}
      ${S("M44 44 C44 28 58 19 76 19 C94 19 108 28 108 44 C108 58 94 66 76 66 C58 66 44 58 44 44 Z", c.body, c)}
      ${F("M62 55 C62 49 70 48 76 51 C82 48 90 49 90 55 C90 61 84 64.4 76 64.4 C68 64.4 62 61 62 55 Z", B)}
      ${spark(76, 28, 5.4)}${freckles([[66, 26], [86, 26]], 1.4)}
      ${ey(c, 61, 43, 5.4)}${ey(c, 91, 43, 5.4)}
      ${F("M73 49 H79 L76 52.6 Z", "#e0607a")}${L("M76 52.4 V54.6 Q73 58.4 69 56 M76 54.6 Q79 58.4 83 56", INK, 1.6)}
      ${L("M47 50 L38 48 M47 54.6 L39 56 M105 50 L113 48 M105 54.6 L112.6 56", c.line, 1.5)}
    </g>
    ${spark(30, 20, 4.6, GLOW)}${spark(104, 84, 4)}`;
  },

  // ── Aurora Deer — doe resting with legs folded: branched antlers of polar light with a curtain of aurora hung between the tines, dappled flank
  auroradeer: (c) => {
    const B = belly(c), P = tint(c.body, 0.55), D = deepen(c.shade, 0.2), A1 = "#7df0c0", A2 = "#7fc8ff", A3 = "#c79bff",
      beam = "M50 37 C44 27 32 27 26 11", tines = "M44 29.6 C46 22 43 15 46 8 M33 22 C27 24 20 23 14 28 M29 17 C24 16 18 17 13 14",
      ant = (t) => `${F("M46 8 C42 18 34 12 26 11 C22 15 17 11 13 14 C17 20 12 24 14 28 C24 30 34 28 44 36 Z", A1, 0.3)}${L(`${beam} ${tines}`, "#2c5c74", 6.6)}${L(tines, t, 3.6)}${L(beam, A1, 3.8)}${L("M46 32 C40 26 32 25 28 16", "#fff", 1.3, 0.8)}`;
    return `
    ${floor(60, 107, 46)}
    <g class="tail-wag">${S("M98 76 C104 68 112 70 112 78 C112 85 104 88 98 86 Z", B, c)}</g>
    <g class="breathe">
      ${S("M44 66 C58 58 88 58 100 74 C110 88 106 104 96 107 H40 C28 107 26 92 32 80 Z", c.body, c)}
      ${freckles([[72, 72], [82, 70], [92, 78], [78, 80], [88, 88], [68, 82]], 2.2, P)}
      ${S("M92 107 C76 108 62 104 58 107 C56 102 66 96 78 96 C72 88 82 82 90 86 C100 90 102 104 92 107 Z", c.body, c, 2.2)}${F("M59 106.6 C57 103 62 99.6 66 98.6 L68 105 Z", D)}
      ${S("M44 94 L22 98 C14 100 14 107 22 107 H48 C56 106 56 96 44 94 Z", c.body, c)}${F("M23 98.8 C16 100.6 16 105.8 22 105.8 H27 L28 97.8 Z", D)}
    </g>
    <g class="head-tilt">
      ${S("M44 60 C40 72 34 82 38 94 C46 100 60 98 66 88 C72 78 70 66 70 58 Z", c.body, c)}${F("M48 66 C46 76 42 84 44 93 C52 96 58 90 60 82 C62 74 60 68 60 64 Z", B)}
      <g>${ant(A2)}</g><g transform="translate(114 0) scale(-1 1)">${ant(A3)}</g>
      ${S("M38 50 C28 44 20 46 14 52 C20 60 30 62 39 58 Z M76 50 C86 44 94 46 100 52 C94 60 84 62 75 58 Z", c.body, c)}${F("M35 52 C28 49 23 50 19 52.6 C25 57 31 57 36 55.6 Z M79 52 C86 49 91 50 95 52.6 C89 57 83 57 78 55.6 Z", P)}
      ${S("M36 50 C36 38 46 32 57 32 C68 32 78 38 78 50 C78 60 72 66 70 74 C68 82 62 84 57 84 C52 84 46 82 44 74 C42 66 36 60 36 50 Z", c.body, c)}
      ${F("M47 72 C46 65 52 63 57 65 C62 63 68 65 67 72 C66 80 62 82.4 57 82.4 C52 82.4 48 80 47 72 Z", B)}
      ${ey(c, 46.6, 54, 4.8)}${ey(c, 67.4, 54, 4.8)}${F("M53 67 Q57 64.6 61 67 Q60.6 71.6 57 72 Q53.4 71.6 53 67 Z", INK)}${L("M57 72 V74.4 M52.6 75.6 Q57 79 61.4 75.6", INK, 1.6)}
      ${freckles([[57, 38], [51.6, 41], [62.4, 41]], 1.7, P)}
    </g>
    ${spark(106, 34, 4.4)}`;
  },

  // ── Solar Lion — lion striding in profile: mane of living sun-flames in two layers, golden sun disc on the shoulder, flame tail tip
  solarlion: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.4), D = deepen(c.shade, 0.1);
    return `
    ${floor(58, 107, 44)}
    <g class="tail-wag">${tube("M24 66 C10 64 8 50 14 40", c.body, c.line, 4.6)}${S("M14 42 C4 36 8 26 14 18 C15 24 18 24 20 20 C26 28 25 38 18 43 Z", FIRE, c, 2.2)}${F("M14.6 39 C10 35 12 30 15 26 C17 29 20 30 19.6 35 Z", FIRE2)}</g>
    <g class="breathe">
      ${S("M34 82 L40 92 L36 107 H50 L51 92 L48 80 Z M70 82 L80 92 L84 107 H97 L92 88 L84 76 Z", D, c)}
      ${S("M18 70 C18 58 32 54 46 57 C58 60 66 56 76 54 L90 66 C92 80 84 88 76 90 L78 99 Q82 107 76 107 H64 L61 90 C52 87 44 87 38 89 L30 96 L33 107 H18 L18 92 L22 84 C19 80 18 76 18 70 Z", c.body, c)}
      ${F("M38 88 C46 84 56 84 62 88 C70 88 78 84 82 78 C80 85 78 87 75 88.6 L62 89 C52 86 44 86 38 88 Z", B)}${F("M23 68 C26 61 36 59 46 61 C40 64 30 66 26 74 Z", L1)}
      ${L("M23 107 V103 M28 107 V103 M69 107 V103 M74 107 V103", c.line, 1.7)}
    </g>
    <g class="head-tilt">
      ${S("M80 8 C80 14 84 15 88 14 L98 7 C97 14 99 17 103 19 L104 30 L92 76 L84 86 C84 80 81 78 78 79 L68 84 C70 78 68 75 64 74 L52 74 C57 70 57 66 54 63 L46 57 C52 56 54 52 53 48 L48 38 C54 40 57 38 58 34 L58 22 C63 27 67 26 69 22 Z", FIRE, c)}
      ${F("M82 20 L92 18 L100 26 L90 70 L84 76 L78 70 L70 74 L68 67 L60 66 L63 58 L57 53 L63 48 L59 41 L66 39 L66 30 L74 31 Z", FIRE2)}
      ${S("M72 36 C70 28 76 24 82 28 L84 38 Z", c.body, c, 2.2)}
      ${S("M72 48 C72 36 80 28 91 28 C99 28 103 33 104 39 L111 45 Q114 50 110 55 C108 62 102 66 94 66 C82 66 72 60 72 48 Z", c.body, c)}
      ${F("M109 55.6 C106.6 61.4 101 64.6 94 64.6 C89 64.6 84 63 80.6 60 C90 60 94 52 102 50 C106 50 110 52 109 55.6 Z", B)}
      ${ey(c, 93, 42, 4.6)}${L("M87 35 Q93 32.6 98 35.6", c.line, 2.2)}
      ${F("M105 43.6 L111 45.4 Q113 48.6 110.6 50.4 Q106.6 49.6 105 43.6 Z", INK)}${L("M109 50.6 Q108 56 100 56", INK, 1.7)}
    </g>
    ${spark(40, 71, 5.6)}${spark(34, 34, 4.4, GLOW)}`;
  },

  // ── Lunar Owl — barn owl perched inside a crescent moon: heart-shaped white face, speckled breast, folded wing, sleepy half-lids
  lunarowl: (c) => {
    const B = belly(c), P = tint(c.body, 0.82), L1 = tint(c.body, 0.22), D = deepen(c.shade, 0.15), MD = "#e2b95a";
    return `
    ${floor(58, 107, 30)}
    ${S("M50 9 C18 12 5 40 12 66 C20 96 50 114 80 104 C94 99 104 90 109 78 C88 92 58 88 44 66 C32 48 34 24 50 9 Z", "#ffe9a8", { line: MD })}
    <circle cx="22" cy="48" r="4" fill="${MD}" opacity=".4"/><circle cx="32" cy="76" r="5" fill="${MD}" opacity=".4"/><circle cx="60" cy="98" r="3" fill="${MD}" opacity=".4"/>
    <g class="tail-wag">${S("M52 78 L44 98 L52 97 L55 103 L62 98 L70 84 Z", D, c)}${L("M56 82 L52 96 M62 84 L57 100", c.line, 1.4, 0.6)}</g>
    <g class="breathe">
      ${S("M68 34 C90 34 98 54 95 70 C92 84 82 92 70 92 C56 92 46 82 46 66 C46 50 54 36 68 34 Z", c.body, c)}
      ${F("M78 52 C90 54 94 62 92 70 C90 82 81 90.6 71 90.6 C66 84 66 60 78 52 Z", B)}${freckles([[78, 64], [86, 66], [76, 72], [84, 74], [77, 80], [84, 82], [90, 72]], 1.4, c.line)}
      ${S("M50 52 C40 62 42 82 54 94 C64 90 70 78 68 60 Z", D, c)}${L("M50 66 q4 4 8 0 M58 66 q4 4 7 0 M50 75 q4 4 8 0 M58 75 q4 4 7 0 M54 83 q4 4 7 0", L1, 1.8)}
      ${L("M70 92 v5 M75 92 v5 M80 91 v5 M85 89 v5", HORN, 3)}
    </g>
    <g class="head-tilt">
      ${S("M44 34 C44 18 56 9 72 9 C88 9 100 18 100 34 C100 50 88 60 72 60 C56 60 44 50 44 34 Z", c.body, c)}
      ${S("M72 22 C66 12 48 16 49 34 C50 46 62 54 72 57 C82 54 94 46 95 34 C96 16 78 12 72 22 Z", P, c, 2)}
      ${F("M72 24 L75 42 H69 Z", c.shade, 0.5)}
      ${ceye(60, 35, 6)}${ceye(84, 35, 6)}<g class="blink">${F("M53 34 C53 26 67 26 67 33 Z M91 34 C91 26 77 26 77 33 Z", tint(c.body, 0.5))}${L("M53 34 L67 33 M91 34 L77 33", c.line, 1.8)}</g>
      ${S("M72 38 L76 43 L72 51 L68 43 Z", HORN, c, 1.8)}
      ${freckles([[64, 13.4], [72, 12.6], [80, 13.4]], 1.3)}
    </g>
    ${spark(108, 24, 5)}${spark(108, 54, 3.4, GLOW)}`;
  },

  // ── Cosmic Turtle — turtle facing you with a planet for a shell: cloud bands, tilted ring all the way round it, tiny orbiting moon
  cosmicturtle: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.35), D = c.shade, leg = S("M38 82 C26 82 18 90 18 100 Q18 107 26 107 H42 Q48 106 48 98 Z", c.body, c) + L("M24 107 V102.6 M31 107 V102.6 M38 107 V102.6", c.line, 1.7);
    return `
    ${floor(60, 107, 40)}
    <g class="tail-wag"><path d="M22 60 C4 66 2 76 18 76 M98 44 C116 36 118 44 104 54" fill="none" stroke="${STAR}" stroke-width="5" stroke-linecap="round"/></g>
    <g class="breathe">
      <circle cx="60" cy="50" r="40" fill="${D}" stroke="${c.line}" stroke-width="2.4"/>
      ${F("M27 30 C40 38 76 20 92 28 C98 36 99 44 98.6 48 C84 38 44 58 21.6 48 C22 42 24 35 27 30 Z", L1)}${F("M22 58 C48 66 76 52 98 56 C97 66 92 74 86 79 C66 72 46 82 32 78 C26 72 23 66 22 58 Z", c.body)}
      <circle cx="74" cy="24" r="4.6" fill="${c.line}" opacity=".3"/><circle cx="42" cy="22" r="3" fill="${c.line}" opacity=".3"/><circle cx="84" cy="66" r="3.4" fill="${c.line}" opacity=".3"/>
      ${F("M30 26 C36 18 46 13 56 12 C46 18 40 22 36 30 Z", "#fff", 0.3)}
      <path d="M16 75 C40 78 96 62 107 48" fill="none" stroke="${c.line}" stroke-width="9" stroke-linecap="round"/><path d="M16 75 C40 78 96 62 107 48" fill="none" stroke="${STAR}" stroke-width="5" stroke-linecap="round"/><path d="M24 75.6 C48 76 90 63 102 52" fill="none" stroke="#fff3c4" stroke-width="1.6" stroke-linecap="round"/>
      ${leg}${mirror(leg)}
    </g>
    <g class="head-tilt">
      ${S("M36 80 C36 66 46 59 60 59 C74 59 84 66 84 80 C84 94 74 102 60 102 C46 102 36 94 36 80 Z", c.body, c)}
      ${F("M41 88 C48 96 72 96 79 88 C76 96 69 100.4 60 100.4 C51 100.4 44 96 41 88 Z", B)}${F("M42 72 C46 65 53 62 61 62 C54 66 49 69 46 76 Z", L1)}
      ${ey(c, 48.6, 79, 5.4)}${ey(c, 71.4, 79, 5.4)}<circle cx="57.6" cy="85" r="1" fill="${INK}"/><circle cx="62.4" cy="85" r="1" fill="${INK}"/>${L("M52 89.6 Q60 95.6 68 89.6", INK, 1.9)}
      ${spark(60, 68, 3.6)}
    </g>
    <circle cx="101" cy="20" r="5" fill="${AURA}" stroke="#7da3c4" stroke-width="1.8"/><circle cx="99.6" cy="18.6" r="1.2" fill="#7da3c4"/>${spark(18, 22, 4.6, GLOW)}`;
  },

  // ── Meteor Hound — puppy in a play-bow: chest down, rump up, the tail a burning meteor trail, crater spots, tongue out
  meteorhound: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.12), crater = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${D}" opacity=".6"/>${L(`M${x - r * 0.6} ${y - r * 0.5} q${r * 0.6} ${-r * 0.5} ${r * 1.2} 0`.replace(/(\.\d)\d+/g, "$1"), tint(c.body, 0.5), 1.3)}`;
    return `
    ${floor(60, 107, 44)}
    <g class="tail-wag">
      ${S("M30 56 C18 50 10 40 11 28 C14 31 17 31 18 29 C15 21 18 13 24 8 C25 15 29 18 32 17 C32 12 35 9 39 8 C38 16 44 22 44 32 C44 42 40 50 38 56 Z", FIRE, c)}
      ${F("M31 52 C22 46 17 40 17 35 C21 36 24 34 24 31 C22 25 24 20 25 18 C27 23 32 25 36 21 C35 27 40 30 39 37 C39 43 37 48 36 52 Z", FIRE2)}${F("M32 50 C28 45 27 40 30 34 C35 38 36 44 35 50 Z", "#fff3c4")}
    </g>
    <g class="breathe">
      ${S("M36 74 L44 88 L40 107 H53 L56 88 L52 74 Z", D, c)}
      ${S("M20 68 C18 54 28 48 40 50 C56 53 70 66 88 72 L92 96 L112 98 Q115 107 106 107 H68 C62 107 58 100 56 90 C52 86 46 84 42 84 L34 92 L36 107 H21 L22 92 C20 84 20 76 20 68 Z", c.body, c)}
      ${F("M57 90 C60 84 64 86 68 94 L92 97 L111 99 Q113 105.6 106 105.6 H68 C63 105.6 59 98 57 90 Z", B)}
      ${S("M78 92 L64 97 C58 100 60 107 66 107 H88", c.body, c, 2.2)}${L("M26 107 V103 M31 107 V103 M65 106 V102.6 M70 107 V103 M104 107 V103 M109 106 V102.6", c.line, 1.7)}
      ${crater(32, 62, 4.6)}${crater(46, 64, 3.2)}${crater(36, 76, 3)}${crater(58, 72, 3.6)}
    </g>
    <g class="head-tilt">
      ${S("M62 66 C62 50 74 42 88 42 C102 42 113 50 113 66 C113 80 102 90 88 90 C74 90 62 80 62 66 Z", c.body, c)}
      ${S("M70 48 C62 42 54 46 52 56 C50 66 52 74 58 76 C66 76 70 64 74 54 Z M104 48 C108 42 114 46 114 54 C114 64 113 72 109 75 C104 72 102 62 100 54 Z", D, c)}
      ${F("M75 78 C74 69 82 67 88 70 C94 67 102 69 101 78 C100 85 94 88.4 88 88.4 C82 88.4 76 85 75 78 Z", B)}
      ${S("M83.6 80 Q84 92 89 92 Q94 92 93.6 80 Z", "#ff6f86", c, 1.8)}
      ${ey(c, 78, 62, 5)}${ey(c, 98, 62, 5)}${F("M83 71 Q88 68 93 71 Q92.6 76 88 76.6 Q83.4 76 83 71 Z", INK)}${L("M88 76 V78 Q83.6 82.6 79 79 M88 78 Q92.4 82.6 97 79", INK, 1.7)}
      ${crater(88, 51, 3.4)}
    </g>
    ${spark(56, 18, 4.4)}${spark(100, 26, 5)}${spark(76, 30, 3.4, GLOW)}`;
  },

  // ── Eclipse Serpent — snake wound once round an eclipsed sun: black disc with a burning corona, head resting on top, forked tongue
  eclipseserpent: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.4), D = deepen(c.shade, 0.12);
    return `
    ${floor(60, 107, 36)}
    ${rays(60, 66, 26, 46.4, 16, STAR, 3)}
    <circle cx="60" cy="66" r="26" fill="#ffe08a"/><circle cx="60" cy="66" r="22" fill="#1b1430" stroke="#ff9a3c" stroke-width="2"/><path d="M46 60 A15 15 0 0 1 56 52" fill="none" stroke="#5a4a86" stroke-width="2.4" stroke-linecap="round"/>
    <g class="breathe">
      ${rope("M66 38 C86 38 94 52 94 66 C94 86 80 98 60 98 C40 98 26 86 26 66 C26 60 28 54 31 50", 13, c.body, c.line)}
      <path d="M72 43.6 C84 46 89 56 89 66 C89 83 77 93 60 93 C44 93 31 83 31 66" fill="none" stroke="${B}" stroke-width="3.4" stroke-linecap="round"/>
      ${L("M84 44 L92 40 M92 56 L99 53 M94 70 L101 71 M89 84 L95 88 M78 94 L82 101 M62 98 V105 M46 95 L42 101 M33 86 L27 90 M27 72 L20 73", D, 3.4)}
    </g>
    <g class="tail-wag">${S("M23.6 54 C21 42 13 40 10 30 C8 20 18 14 24 20 C19 20 17 25 19 29 C23 37 34 40 37.4 53 C34 58 27 59 23.6 54 Z", c.body, c)}${L("M18 36 L24 33 M25 44 L32 41", D, 2.6)}</g>
    <g class="head-tilt">
      ${L("M60 46 V54 L56 58 M60 54 L64 58", "#ff5a6e", 2.4)}
      ${S("M36 32 C36 18 46 10 60 10 C74 10 84 18 84 32 C84 42 74 50 60 50 C46 50 36 42 36 32 Z", c.body, c)}
      ${F("M40 38 C48 45 72 45 80 38 C78 44 70 48.4 60 48.4 C50 48.4 42 44 40 38 Z", B)}
      ${F("M60 12 L66 19 L60 27 L54 19 Z", D)}${F("M41 27 C43 19 49 14 56 13 C50 17 46 21 45 28 Z", L1)}
      ${ey(c, 47.6, 29, 5.2)}${ey(c, 72.4, 29, 5.2)}${L("M41 21.6 L51 23 M79 21.6 L69 23", c.line, 2.2)}
      <circle cx="57.4" cy="35.6" r="1.1" fill="${INK}"/><circle cx="62.6" cy="35.6" r="1.1" fill="${INK}"/>${L("M47 39.6 Q60 46 73 39.6", INK, 1.9)}
    </g>
    ${spark(102, 20, 4.6, GLOW)}`;
  },

  // ── Celestial Stag — royal stag bounding over a cloud: wide golden antlers, star between them, pale ruff, forelegs tucked (float)
  novaphoenix: (c) => {
    const B = belly(c), L1 = tint(c.body, 0.4), D = deepen(c.shade, 0.15), HF = "#4a3a52", CL = "#e8f3ff";
    return `
    ${floor(56, 109, 24)}
    <g class="tail-wag">${S("M22 60 C14 58 8 50 12 42 C20 44 26 50 28 58 Z", B, c, 2.2)}</g>
    <g class="breathe">
      ${S("M34 72 L22 82 L8 94 L14 99 L32 90 L46 80 Z M74 74 L88 80 L84 92 L92 94 L99 78 L88 68 Z", D, c, 2.2)}${F("M9.6 94 L14 97.6 L19 94.6 L14 90 Z M84.6 91 L92 92.6 L93.4 88 L86 86 Z", HF)}
      ${S("M20 66 C20 54 34 50 48 53 C60 55 66 50 70 42 L88 50 C90 62 86 74 76 79 L92 86 L92 100 L84 100 L83 91 L66 85 C58 81 52 80 46 82 L36 94 L22 102 L17 96 L28 86 C24 80 20 74 20 66 Z", c.body, c)}
      ${F("M18.6 96 L22.4 100.4 L27.6 97.4 L22.8 92 Z M84.8 98.6 H91 V94 H84 Z", HF)}
      ${F("M46 81 C56 78 66 78 74 76 C80 72 84 66 86 58 C89 66 84 73.6 75 77.8 L66 83.4 C58 79.4 52 78.8 46 81 Z", B)}
      ${F("M25 64 C27 57 38 55 49 57 C42 60 32 61 28 69 Z", L1)}${freckles([[36, 66], [46, 69], [56, 64], [42, 75], [64, 70]], 1.7)}
      ${S("M66 46 C62 54 66 60 64 68 L72 64 L76 74 L82 66 L89 70 C92 62 92 54 89 48 Z", B, c, 2.2)}
    </g>
    <g class="head-tilt">
      ${tube("M74 26 C64 24 56 17 55 9 M62 20 C54 22 46 19 43 12 M58 15 C62 14 64 12 64 9", HORN, c.line, 3)}${tube("M88 25 C92 18 98 14 104 13 C109 12 111 11 110 9 M95 17 C94 13 95 11 97 9 M103 13 C107 16 109 19 109 22", HORN, c.line, 3)}
      ${S("M72 34 C62 26 54 28 50 33 C56 41 64 43 72 40 Z", c.body, c)}${F("M69 35.6 C63 31 58 31 54 33.6 C60 38 64 39 68 38 Z", D)}
      ${S("M68 42 C68 30 76 23 86 24 C94 25 98 30 101 37 L110 46 Q113 52 107 55 C102 58 96 57 92 58 C80 62 68 56 68 42 Z", c.body, c)}
      ${F("M110 49 Q110.4 52.6 106.4 53.6 C102 56 96 55.6 91.6 56.6 C86 58.6 80 57.4 76 54 C88 54 92 47 101 46 Z", B)}
      ${ey(c, 88, 38, 4.8)}${L("M82 30.6 Q88 28 93 31", c.line, 2)}
      ${F("M105 43 L110.4 47.4 Q111.6 50.4 108.6 51 Q105 49 105 43 Z", INK)}${L("M108 51.4 Q104 54 99 52", INK, 1.6)}
    </g>
    ${S("M36 109 C28 108 28 99 36 99 C38 92 48 92 51 97 C56 92 66 94 67 100 C74 99 76 108 68 109 Z", CL, { line: "#9db8d6" }, 2)}
    ${spark(81, 12, 5.4)}${spark(24, 24, 4.6, GLOW)}${spark(108, 72, 4)}`;
  },

  // ── Void Panther — a big cat on the prowl, shoulders high and head low, coming for you: star-map on the flank, slit moon-gold eyes, moon on the brow
  voidpanther: (c) => {
    const L1 = tint(c.body, 0.3), L2 = tint(c.body, 0.14), D = c.shade;
    return `
    ${floor(62, 108, 48)}
    <g class="tail-wag">${rope("M26 60 C13 56 9 42 13.6 30 C17 20 28 18 30 27 C31 32 26 34 23.6 31", 7, c.body, c.line)}${freckles([[12.4, 40], [16.4, 26], [26.4, 22]], 1.6)}</g>
    <g class="breathe">
      ${S("M40 78 C50 84 54 91 56 98 C62 99 64 103 63 107.6 H47 C46 99 40 93 34 88 Z M84 76 C95 80 101 88 104 97 C110 98 113 102 112 107.6 H96 C94 100 88 94 80 90 Z", D, c)}
      ${S("M17 66 C16 52 30 45 46 47 C56 48 62 40 74 38 C88 38 96 50 94 66 C93 76 89 82 88 92 L88 98 C95 99 98 103 97 107.6 H76 C73 100 74 92 69 85 C60 84 52 84 45 83 C45 90 37 92 36 98 C42 99 45 103 44 107.6 H25 C21 101 20 95 23 89 C26 82 18 76 17 66 Z", c.body, c)}
      ${F("M22 62 C24 53 34 50 46 51 C56 52 62 46 68 42 C62 54 50 56 40 56 C32 56 26 58 22 62 Z", L2)}${L("M40 58 C46 66 44 76 38 82 M62 56 C68 64 70 74 70 84", L2, 2.4)}
      ${con([[28, 64], [36, 70], [46, 66], [54, 74], [62, 70]], 1.8)}${con([[46, 66], [50, 58]], 1.6)}
      ${L("M31 107 V104 M36 107 V104 M83 107 V104 M88.6 107 V104 M103 107 V104 M53 107 V104.4", L1, 1.8)}
    </g>
    <g class="head-tilt">
      ${S("M60 40 C54 34 55 24 62 21 C69 20 74 25 75 30 Z M108 40 C114 34 113 24 106 21 C99 20 94 25 93 30 Z", c.body, c)}${F("M62.6 34 C59.6 30 60.4 26 63.6 25 C67 24.6 69.6 27 70.4 30 Z M105.4 34 C108.4 30 107.6 26 104.4 25 C101 24.6 98.4 27 97.6 30 Z", NEBULA, 0.8)}
      ${S("M57 48 C57 33 69 26 84 26 C99 26 111 33 111 48 C111 57 106 62 101 65 C99 73 92 77 84 77 C76 77 69 73 67 65 C62 62 57 57 57 48 Z", c.body, c)}
      ${F("M61 46 C62 36 70 31 78 30 C71 35 67 39 65 47 Z", L2)}${F("M86 29.6 A5 5 0 1 0 86 38 A4 4 0 0 1 86 29.6 Z", STAR)}
      <g class="blink">${F("M64 45 C69 41 77 43 79 51 C72 55 65 53 64 45 Z M104 45 C99 41 91 43 89 51 C96 55 103 53 104 45 Z", STAR)}<ellipse cx="72" cy="48" rx="1.8" ry="4.4" fill="${INK}"/><ellipse cx="96" cy="48" rx="1.8" ry="4.4" fill="${INK}"/><circle cx="69.6" cy="46.4" r="1.3" fill="#fff"/><circle cx="93.6" cy="46.4" r="1.3" fill="#fff"/></g>
      ${L("M62 42 C68 37.6 76 39 80 45 M106 42 C100 37.6 92 39 88 45", L1, 2)}
      ${F("M70 66 C69 59 77 56 84 59 C91 56 99 59 98 66 C97 73 91 75 84 75 C77 75 71 73 70 66 Z", L1)}${F("M79 57.6 H89 C89 61 86 63.6 84 64 C82 63.6 79 61 79 57.6 Z", INK)}${L("M84 64 V67 Q80 71 75 68 M84 67 Q88 71 93 68", INK, 1.8)}${F("M78.4 69.8 L79.8 74 L81.4 69.6 Z M86.6 69.6 L88.2 74 L89.6 69.8 Z", TOOTH)}
      ${dot(74, 65, 1, INK)}${dot(77, 63.4, 1, INK)}${dot(94, 65, 1, INK)}${dot(91, 63.4, 1, INK)}
    </g>
    ${spark(44, 26, 5)}${spark(106, 12, 3.6, GLOW)}${spark(74, 12, 4)}`;
  },

  // ── Astral Stag — tall stag standing side-on, looking at you: antlers drawn as a constellation of stars, star-cloud mantle on the back
  astralstag: (c) => {
    const B = belly(c), P = tint(c.body, 0.55), D = deepen(c.shade, 0.2), HF = "#3a2c3f",
      ant = `${L("M56 31 L46 22 L34 24 L24 16 M46 22 L45 9 M34 24 L27 34", "#5a6ea8", 4.6)}${L("M56 31 L46 22 L34 24 L24 16 M46 22 L45 9 M34 24 L27 34", AURA, 2.2)}${[[46, 22, 3.4], [34, 24, 3.4], [24, 16, 5], [45, 10, 5], [27, 34, 4.4]].map(([x, y, s]) => spark(x, y, s)).join("")}`;
    return `
    ${floor(70, 108, 38)}
    <g class="tail-wag">${S("M100 64 C107 60 113 65 112 74 C106 78 101 76 97 72 Z", B, c, 2.2)}</g>
    <g class="breathe">
      ${S("M58 78 C60 86 59 90 60 95 L58 107 H67 L67.6 95 C70 90 72 86 73 78 Z M92 78 C102 84 104 90 104 95 L107 107 H98 L95 96 C92 90 86 86 84 80 Z", D, c, 2.2)}${F("M59.4 101.6 H66.4 V105.8 H59.4 Z M98 101.6 H104.6 L105.4 105.8 H99 Z", HF)}
      ${S("M46 58 C56 60 64 58 76 56 C94 53 105 61 104 74 C104 80 98 82 95 87 C93 91 95 94 94 98 L95 107 H85 L85.4 97 C86 92 82 89 79 85 C71 87 63 86 56.6 83 C55 89 53 92 53.4 97 L55 107 H45 L44.6 97 C44 92 44 88 41 82 C36 74 38 64 46 58 Z", c.body, c)}
      ${F("M45.8 105.8 L46 101 H53 L53.8 105.8 Z M86.2 105.8 L86.4 101 H93.4 L93.8 105.8 Z", HF)}
      ${F("M57 82 C66 81.6 73 79 78 74.6 C81 78 80 82 77.6 83.6 C70 85.6 63 85 57 82 Z", B)}${L("M95 66 C98 72 94 78 88 80 M62 72 C62 76 60 79 57 81", c.shade, 2)}
      ${F("M62 60 C74 58 94 55 101 66 C103 74 93 78 87 72 C83 78 73 76 71 70 C65 72 58 66 62 60 Z", NEBULA, 0.5)}${con([[68, 64], [77, 68], [86, 62], [95, 67]], 1.8)}
      ${S("M42 50 C34 62 34 74 38 85 L45 78 L50 90 L55 78 L63 81 C66 70 64 58 60 50 Z", B, c, 2.2)}
    </g>
    <g class="head-tilt">
      ${ant}<g transform="translate(104 0) scale(-1 1)">${ant}</g>
      ${S("M36 38 C28 34 20 36 16 42 C22 49 30 50 37 46 Z M68 38 C76 34 84 36 88 42 C82 49 74 50 67 46 Z", c.body, c)}${F("M33 40 C28 38 24 39 20.6 42 C26 46 30 46 34 44.4 Z M71 40 C76 38 80 39 83.4 42 C78 46 74 46 70 44.4 Z", P)}
      ${S("M34 42 C34 32 42 27 52 27 C62 27 70 32 70 42 C70 51 65 56 63 63 C61 70 57 72 52 72 C47 72 43 70 41 63 C39 56 34 51 34 42 Z", c.body, c)}
      ${F("M43 62 C42 55 48 53 52 55 C56 53 62 55 61 62 C60 68.6 56 70.4 52 70.4 C48 70.4 44 68.6 43 62 Z", B)}
      ${ey(c, 43, 45, 4.4)}${ey(c, 61, 45, 4.4)}${F("M48 57 Q52 54.6 56 57 Q55.6 61.4 52 62 Q48.4 61.4 48 57 Z", INK)}${L("M52 62 V64 M48 65.4 Q52 68 56 65.4", INK, 1.5)}
      ${spark(52, 35, 4.4)}
    </g>
    ${spark(104, 34, 4, GLOW)}`;
  },

  // ── Zenith Eagle — eagle soaring overhead with wings at full stretch: white hooded head turned in profile, fingered wing tips, banded fan tail (float)
  zenitheagle: (c) => {
    const L1 = tint(c.body, 0.28), W = "#f7f3e8", WS = "#d9d2bf", D = deepen(c.shade, 0.1),
      wing = `${S("M54 46 C46 36 36 30 24 24 L20 12 L16 23 L10 17 L11 29 L7 28 L10 40 L7 42 L13 52 L11 56 L20 62 L20 67 L30 69 L33 74 L42 73 L54 76 Z", c.body, c)}${F("M15 50 L22 52 L24 59 L33 61 L36 67 L46 66 L53 69 L53 74 L42 71.4 L34 72.4 L31 67.6 L21.6 65.6 L21.4 61 L13 56 Z", D)}${F("M26 27 C38 32 46 39 52 47 C42 43 32 38 22 36 Z", L1)}${L("M17 24 L24 42 M12 30 L22 46 M12 42 L24 52 M24 42 L34 58 M36 46 L44 62", c.line, 1.4, 0.6)}`;
    return `
    ${floor(60, 110, 20)}
    <g class="tail-wag">${S("M50 82 L36 100 L44 100 L47 105 L54 102 L60 107 L66 102 L73 105 L76 100 L84 100 L70 82 Z", W, c)}${F("M37.8 98.6 L43 92 H77 L82.2 98.6 L75.4 98.6 L72.4 103 L66 100.4 L60 105 L54 100.4 L47.6 103 L44.6 98.6 Z", D, 0.8)}${L("M52 86 L49 99 M60 86 V102 M68 86 L71 99", c.line, 1.4, 0.6)}</g>
    <g class="breathe">
      ${wing}${mirror(wing)}
      ${S("M60 36 C72 38 76 52 75 66 C74 78 68 88 60 90 C52 88 46 78 45 66 C44 52 48 38 60 36 Z", c.body, c)}
      ${L("M53 58 q3.4 3.4 7 0 q3.4 3.4 7 0 M53 67 q3.4 3.4 7 0 q3.4 3.4 7 0 M55 76 q2.6 3 5 0 q2.6 3 5 0", L1, 1.9)}
      ${S("M48 82 q3 -3 5 1 q3 -3 5 1 l-3 7 l-1.6 -4 l-3 4 l-0.6 -4 l-3.4 2 Z M72 82 q-3 -3 -5 1 q-3 -3 -5 1 l3 7 l1.6 -4 l3 4 l0.6 -4 l3.4 2 Z", HORN, c, 1.7)}
    </g>
    <g class="head-tilt">
      ${S("M44 48 L48 40 C42 24 50 10 62 10 C74 10 82 18 82 29 C81 38 78 42 76 48 L70 45 L67 52 L60 46 L54 53 L51 46 Z", W, c)}${F("M46 45.6 L50 40 C46 30 48 22 52 16 C52 28 56 36 64 40 L60 44 L54 50 L51.6 44 Z", WS)}
      ${S("M76 21 C84 19 94 23 95 33 Q95 38 91 41 C90 35 86 33 78 34 Q74 28 76 21 Z", HORN, c, 2)}${L("M78 28.6 H86", c.line, 1.4)}
      ${ceye(69, 26, 4.8)}${L("M61 18.6 L75 22.4", INK, 2.8)}
    </g>
    ${spark(30, 98, 4.4)}${spark(96, 88, 4.4, GLOW)}`;
  },

  // ── Celestial Koi — koi leaping in an arc over its water ring: flowing veil tail and fins, coat patches on pale scales, gold star scales, barbels
  celestialkoi: (c) => {
    const W = tint(c.body, 0.55), PT = "#ff7a4a", D = c.shade, K = "M34 92 C24 66 42 38 72 29 C92 23 108 33 113 47 C114 53 111 57 106 59 C96 65 84 63 74 66 C60 71 52 82 48 94 C44 100 36 99 34 92 Z";
    return `
    <path d="M58 106 C76 112 104 108 110 98 M66 100 C78 103 92 101 98 96" fill="none" stroke="${AURA}" stroke-width="2.2" stroke-linecap="round" opacity=".55"/>
    <g class="tail-wag">${S("M42 80 C26 74 12 80 7 94 C14 91 19 93 21 96 C18 101 18 107 22 112 C28 106 33 105 38 107 C41 110 46 111 52 109 C54 102 53 94 50 88 Z", D, c)}${L("M36 86 C26 82 17 85 12 90 M38 92 C30 94 25 100 23 106 M44 94 C44 100 45 104 48 107", c.line, 1.5, 0.5)}</g>
    <g class="breathe">
      ${S("M46 46 C38 34 40 20 52 9 C54 20 66 24 86 28 C90 32 88 36 84 38 Z", D, c)}${L("M50 40 C46 32 47 24 51 17 M58 36 C54 32 54 26 55 23 M68 33 L64 27 M77 31 L74 28", c.line, 1.5, 0.5)}
      ${S("M58 68 C54 78 58 90 70 97 C74 88 74 76 70 64 Z", D, c)}
      ${S(K, W, c)}
      ${F("M75 29.4 C84 26.6 93 28 100 32.6 C98 42 88 46 80 42 C74 39 73 33 75 29.4 Z M46 48 C52 40 60 35 66 33 C74 42 72 54 62 58 C52 60 44 56 46 48 Z M34.6 78 C40 70 50 72 54 78 C50 84 48 90 46.6 94 C43 98 37 97 35.6 92 C34 88 33.6 82 34.6 78 Z", PT)}
      ${F("M50 92 C54 80 62 71 75 67 C86 64.6 97 66 107 59.6 C110 58 112 55 112.4 52 C102 58 88 56 76 59 C62 63 50 76 48.6 92 Z", "#fff", 0.55)}
      ${L("M52 62 q5 0 6 5 M44 66 q5 0 6 6 M62 50 q5 1 5 6 M54 50 q5 0 6 5 M74 48 q4 2 4 6 M40 80 q4 -1 6 4", c.line, 1.5, 0.45)}${S(K, "none", c)}
      ${S("M84 54 C74 60 70 74 78 90 C90 86 98 72 96 58 C93 53 88 52 84 54 Z", D, c, 2.2)}${L("M86 60 C80 68 78 76 80 84 M91 62 C90 70 87 77 83 82", c.line, 1.5, 0.5)}
      ${spark(68, 44, 4)}${spark(42, 70, 4)}${spark(56, 76, 3.2)}
    </g>
    <g class="head-tilt">
      ${L("M88 36 C84 42 84 50 88 56", c.line, 1.8, 0.7)}${L("M111 46 C115 42 115 38 112 35 M108 58 C112 61 112 66 109 69", c.line, 2.4)}
      ${ceye(97, 42, 5.4)}${L("M91 35 Q97 32 103 36", c.line, 1.9)}${L("M112 52 Q107 53 104 50.6", INK, 2)}<ellipse cx="96" cy="52" rx="3.4" ry="2.2" fill="#ff8fa0" opacity=".7"/>
    </g>
    ${spark(24, 28, 5)}${spark(104, 82, 4.4, GLOW)}${spark(100, 14, 3.6)}`;
  },

  // ── Starlight Sprite — small being that is a soft five-pointed star: big eyes, mitten arms, trail of stardust curling underneath (float)
  starlightsprite: (c) => {
    const L1 = tint(c.body, 0.45), P = tint(c.body, 0.72), D = c.shade;
    return `
    ${floor(60, 110, 16)}
    <g class="tail-wag"><path d="M76 92 C90 98 82 108 68 106 C56 104 44 106 34 100" fill="none" stroke="${AURA}" stroke-width="6" stroke-linecap="round" opacity=".4"/><path d="M76 92 C88 97 82 106 68 104.6 C56 103 46 104 38 100" fill="none" stroke="${STAR}" stroke-width="2.2" stroke-linecap="round"/>${spark(32, 99, 5)}${freckles([[48, 107], [60, 100], [84, 105]], 1.5)}</g>
    <g class="breathe">
      ${S("M60 9 C66 9 70 28 76 33 C82 38 104 34 107 41 C110 48 92 58 89 66 C86 74 96 92 89 97 C82 101 68 87 60 87 C52 87 38 101 31 97 C24 92 34 74 31 66 C28 58 10 48 13 41 C16 34 38 38 44 33 C50 28 54 9 60 9 Z", c.body, c, 2.6)}
      ${F("M60 9.6 C65 10 70 28 76 33.4 C82 38.6 103 35 106 41.4 C98 46 84 48 76 44 C68 40 62 28 60 9.6 Z M88 97 C96 92 85.6 74 88.4 66 C86 60 80 62 78 68 C76 78 80 90 88 97 Z", D, 0.5)}
      ${F("M58.6 14 C56 24 50 34 44 36.4 C38 39 22 38 16 41 C24 44 38 46 46 42 C54 38 58 26 58.6 14 Z", L1)}
      ${F("M38 60 C38 47 48 41 60 41 C72 41 82 47 82 60 C82 72 72 78 60 78 C48 78 38 72 38 60 Z", P)}
      ${ceye(49.6, 57, 6)}${ceye(70.4, 57, 6)}${grin(60, 66, 5)}
      <ellipse cx="43.4" cy="66" rx="3.6" ry="2.2" fill="#ff9db0" opacity=".7"/><ellipse cx="76.6" cy="66" rx="3.6" ry="2.2" fill="#ff9db0" opacity=".7"/>
      ${spark(60, 31, 5)}
    </g>
    ${spark(20, 20, 6)}${spark(100, 20, 5, GLOW)}${spark(106, 80, 4)}${spark(14, 76, 4, GLOW)}`;
  },

  // ── Twilight Moth — luna moth at dusk: feather antennae, fluffy collar, dusk-banded wings with moon spots, long trailing tails (float)
  twilightmoth: (c) => {
    const L1 = tint(c.body, 0.4), P = tint(c.body, 0.7), D = c.shade,
      wing = `${S("M54 62 C38 60 24 70 26 82 C28 92 20 98 14 108 C26 110 36 100 40 92 C46 88 54 78 56 68 Z", D, c)}${F("M50 66 C40 66 31 72 32 82 C33 90 28 98 23 104 C31 102 36 94 38 88 C44 84 50 76 50 66 Z", "#ff9e7a", 0.7)}
        ${S("M56 46 C46 28 26 14 9 16 C6 30 12 38 10 48 C12 62 34 70 56 64 Z", c.body, c)}${F("M10.4 17.4 C8.4 30 13.4 38 11.4 48 C13 58 26 64 40 65 C24 58 18 48 20 38 C20 30 18 22 18 17.6 Z", "#ff9e7a", 0.8)}${F("M18 17.6 C18 22 20 30 20 38 C18 48 24 58 40 65 L44 65 C30 56 24 46 26 36 C26 30 26 24 25 19.4 Z", STAR, 0.8)}${L("M54 48 L26 24 M54 54 L22 50", c.line, 1.3, 0.4)}<circle cx="37" cy="44" r="7" fill="${INK}" stroke="${P}" stroke-width="1.8"/>${F("M39.4 39.6 A5 5 0 1 0 39.4 48.4 A4.6 4.6 0 0 1 39.4 39.6 Z", STAR)}`,
      ant = `${L("M55 30 C52 20 46 13 38 9", D, 4)}${L("M55 30 C52 20 46 13 38 9", L1, 1.8)}${L("M53 24 L46 24 M50 19 L43 19 M46.6 15 L40 15 M54 22 L55 15 M51 17 L51 10 M46.4 13.6 L46 8", L1, 1.8)}`;
    return `
    ${floor(60, 110, 16)}
    <g class="tail-wag">${wing}${mirror(wing)}</g>
    <g class="breathe">
      ${S("M52 58 H68 C71 70 68 86 60 94 C52 86 49 70 52 58 Z", L1, c)}${L("M51 68 Q60 72 69 68 M52 76 Q60 80 68 76 M55 84 Q60 87 65 84", c.line, 1.7)}
      ${S("M43 52 L39 57 L45 59 L43 65 L50 63 L52 69 L57 65 L60 70 L63 65 L68 69 L70 63 L77 65 L75 59 L81 57 L77 52 Z", P, c, 2.2)}
    </g>
    <g class="head-tilt">
      ${ant}${mirror(ant)}
      ${S("M42 42 C42 32 49 26 60 26 C71 26 78 32 78 42 C78 52 71 58 60 58 C49 58 42 52 42 42 Z", L1, c)}
      ${ceye(51.4, 42, 5.4)}${ceye(68.6, 42, 5.4)}${grin(60, 50, 4)}
      <ellipse cx="46.6" cy="50" rx="2.8" ry="1.8" fill="#ff8fa0" opacity=".7"/><ellipse cx="73.4" cy="50" rx="2.8" ry="1.8" fill="#ff8fa0" opacity=".7"/>
    </g>
    ${spark(60, 12, 4.4)}`;
  },

  // ── Dawn Pegasus — winged horse rearing at sunrise: mane and tail in dawn colours, one great feathered wing raised, gold hooves (float)
  dawnpegasus: (c) => {
    const B = tint(c.body, 0.6), D = c.shade, M1 = "#ff9e7a", M2 = "#ffd27a", M3 = "#f58ab0";
    return `
    ${floor(54, 110, 26)}
    <g class="tail-wag">${S("M28 74 C16 68 6 76 8 90 C9 98 6 102 7 106 C18 106 24 98 24 90 C28 88 32 84 34 80 Z", M1, c, 2.2)}${L("M27 78 C18 78 14 84 15 92 C15 97 13 100 12 102", M2, 3)}${L("M30 82 C22 84 20 90 19 96", M3, 2.6)}</g>
    <g class="breathe">
      ${S("M40 52 C32 40 32 24 42 8 L46 20 L52 12 L54 25 L61 20 L60 34 L66 34 L62 48 Z", D, c)}
      ${S("M46 80 L50 92 L46 105 H56 L60 92 L58 78 Z M78 62 L94 68 L96 80 L88 82 L86 75 L72 74 Z", D, c, 2.2)}${F("M46.4 104 L48.2 98.6 H57.6 L55.4 104 Z M95.6 79 L88.6 80.8 L87.4 76.8 L94.6 75 Z", HORN)}
      ${S("M26 76 C26 64 38 60 50 58 C60 56 66 48 70 38 L88 44 C90 56 86 66 80 72 L98 76 L106 88 L99 93 L92 84 L72 82 C64 84 56 84 50 84 L40 92 L38 107 H27 L28 92 C27 86 26 82 26 76 Z", c.body, c)}
      ${F("M28.2 105.8 L28.6 100 H37.6 L37 105.8 Z M104.4 88 L99 91.6 L95.8 87.4 L101 83.6 Z", HORN)}
      ${F("M50 82.6 C60 80 72 76 78 66 C80 70 79 72 77 73 L96 77 L99 81 L92 82.4 L72 80.4 C64 82.4 56 82.6 50 82.6 Z", D, 0.5)}
      ${S("M66 66 C56 72 44 66 38 56 L24 52 L31 47 L14 40 L24 36 L9 25 L21 24 L10 11 C32 12 54 26 64 46 C68 54 70 60 66 66 Z", c.body, c)}
      ${F("M14 13.4 C34 15 52 28 61 47 C46 42 28 30 14 13.4 Z", B)}${L("M21 24 L42 42 M24 36 L44 50 M31 47 L48 57 M42 42 L54 56 M34 28 L46 40", c.line, 1.5, 0.6)}${F("M12 14 L21 24.6 L30 27 Z", M2, 0.6)}
    </g>
    <g class="head-tilt">
      ${S("M84 14 C74 10 64 16 64 26 C58 28 56 36 60 42 C56 46 56 52 60 56 C68 56 74 50 74 44 L82 26 Z", M1, c)}${L("M78 17 C70 18 69 24 69 29 C64 33 63 38 66 43 C62 47 62 50 63 52", M2, 3)}${L("M80 22 C75 25 74 31 73 36 C70 40 70 44 70 47", M3, 2.6)}
      ${S("M78 20 L79 7 L89 17 Z", c.body, c)}${F("M81 17 L81.6 11.4 L86 16.4 Z", M3, 0.7)}
      ${S("M72 34 C72 22 80 15 90 17 C97 18 100 24 102 32 L111 42 Q114 49 109 53 Q104 57 98 53 C94 50 92 50 88 51 C78 52 72 44 72 34 Z", c.body, c)}
      ${F("M103 36 L110 43.4 Q112.4 49 108.4 52 Q104 55.4 99 52 C96 48 98 40 103 36 Z", B)}
      ${ey(c, 90, 32, 5)}${L("M84 24.6 Q90 22 95 25", c.line, 2)}<circle cx="107" cy="45" r="1.4" fill="${INK}"/>${L("M108.6 50.6 Q104 52 100.6 49", INK, 1.7)}
      ${S("M82 17 C86 10 93 10 96 13 C94 18 94 23 88 25 C86 22 84 20 82 17 Z", M2, c, 1.8)}
    </g>
    ${spark(104, 14, 5)}${spark(108, 104, 3.4, GLOW)}${spark(70, 98, 4)}`;
  },
};

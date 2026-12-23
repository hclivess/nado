// robots.js — BESPOKE hand-drawn SVG art for ROBOTS (friendly mechanical creatures — NADO Pets).
// Each entry is an original, on-spot drawing of ONE bot — no shared/parameterized bodies.
// Contract: inner markup of <svg viewBox="0 0 120 120">, bot centered ~(60,64), within x,y ∈ [6,114].
// The CHASSIS recolours from the coat `c`: c.body (plate fill), c.shade (accent/underside/panel),
// c.line (outline stroke). Only universal robot lights are fixed tints — glowing eyes #7fe3ff,
// panel highlight #eafff4, warning/thruster #ff7a1a. Bolts/seams derive from the coat via deepen/tint.
import { INK, floorShadow, belly, tint, deepen, tube, pom, mirror, eyes, smile } from "../pets-draw.js";

const GLOW = "#7fe3ff";  // glowing lens eyes / status core
const HI = "#eafff4";    // bright panel highlight
const WARN = "#ff7a1a";  // warning light / thruster flame

// one outlined plate / one flat shape / one drawn line, all in the batch's outline weight
const S = (d, fill, c, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${c.line}" stroke-width="${w}" stroke-linejoin="round"/>`;
const F = (d, fill, o = 1) => `<path d="${d}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
// a steady glowing round robot lens-eye (with soft halo + catchlight)
const reye = (x, y, r = 4) =>
  `<circle cx="${x}" cy="${y}" r="${(r + 2.4).toFixed(1)}" fill="${GLOW}" opacity=".22"/>` +
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${GLOW}" stroke="${INK}" stroke-width="1.4"/>` +
  `<circle cx="${(x - r * 0.3).toFixed(1)}" cy="${(y - r * 0.32).toFixed(1)}" r="${(r * 0.34).toFixed(1)}" fill="#fff"/>`;
const reyes = (x1, x2, y, r = 4) => `<g class="blink">${reye(x1, y, r)}${reye(x2, y, r)}</g>`;
// a wide glowing visor eye-bar (single sleek sensor)
const visor = (x, y, w, h) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${(h / 2).toFixed(1)}" fill="${INK}"/>` +
  `<rect x="${(x + 2.5).toFixed(1)}" y="${(y + 2).toFixed(1)}" width="${(w - 5).toFixed(1)}" height="${(h - 4).toFixed(1)}" rx="${((h - 4) / 2).toFixed(1)}" fill="${GLOW}"/>` +
  `<circle cx="${(x + w * 0.26).toFixed(1)}" cy="${(y + h * 0.42).toFixed(1)}" r="1.4" fill="#fff"/>`;
// a thin antenna ending in a glowing bulb
const antenna = (x1, y1, x2, y2, col = WARN) =>
  `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="#66717d" stroke-width="2.2" stroke-linecap="round"/>` +
  `<circle cx="${x2}" cy="${y2}" r="4.4" fill="${col}" opacity=".22"/>` +
  `<circle cx="${x2}" cy="${y2}" r="2.4" fill="${col}" stroke="${INK}" stroke-width="0.8"/>`;
// a bolt / rivet dot
const bolt = (x, y, c, r = 1.7) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${deepen(c.body, 0.22)}" stroke="${c.line}" stroke-width="0.8"/>`;
// a status LED
const led = (x, y, col = WARN, r = 1.8) =>
  `<circle cx="${x}" cy="${y}" r="${(r + 1.4).toFixed(1)}" fill="${col}" opacity=".22"/><circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="${INK}" stroke-width="0.7"/>`;

export const ART_ROBOTS = {
  // ── Robo Dog — sitting pup: screen face over a snout box, hinged flap ears, hip joints, chest light, aerial tail
  robodog: (c) => {
    const B = belly(c);
    return `
    ${floorShadow(60, 107, 32)}
    <g class="tail-wag">${tube("M78 94 Q98 92 101 72", c.shade, c.line, 5)}${led(101, 70, WARN, 2.4)}</g>
    <g class="breathe">
      ${S("M43 62 C38 76 36 90 38 107 L82 107 C84 90 82 76 77 62 Z", c.body, c)}
      <rect x="47" y="68" width="26" height="22" rx="8" fill="${B}" stroke="${c.line}" stroke-width="1.4"/>
      ${led(60, 79, GLOW, 3)}
      ${[33, 87].map((x) => `<circle cx="${x}" cy="93" r="10.5" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/><circle cx="${x}" cy="93" r="4.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.4"/>`).join("")}
      ${S("M22 108 Q21 100 30 100 H40 Q45 101 45 108 Z M98 108 Q99 100 90 100 H80 Q75 101 75 108 Z", c.shade, c)}
      ${S("M49 90 H59 V108 H46 Q46 102 49 101 Z M71 90 H61 V108 H74 Q74 102 71 101 Z", c.body, c, 2.2)}
      ${L("M49 97 H59 M61 97 H71", c.line, 1.3)}
    </g>
    <g class="head-tilt">
      ${antenna(60, 22, 60, 13)}
      ${S("M38 24 Q22 20 18 36 L17 52 Q19 60 27 57 Q34 53 36 40 Z M82 24 Q98 20 102 36 L103 52 Q101 60 93 57 Q86 53 84 40 Z", c.shade, c)}
      <rect x="33" y="21" width="54" height="45" rx="15" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>
      ${F("M42 25 H70 Q60 30 44 30 Q37 30 42 25 Z", tint(c.body, 0.45))}
      <rect x="39" y="31" width="42" height="20" rx="9.5" fill="${INK}"/>
      ${reyes(50, 70, 41, 5)}
      <rect x="46" y="48" width="28" height="17" rx="7.5" fill="${B}" stroke="${c.line}" stroke-width="1.8"/>
      ${F("M54.5 50.5 H65.5 Q65 56 60 56.5 Q55 56 54.5 50.5 Z", INK)}
      ${L("M60 56 V58 Q57 62 53 60 M60 58 Q63 62 67 60", INK, 1.5)}
      ${bolt(38, 59, c)}${bolt(82, 59, c)}
    </g>`;
  },

  // ── Mech Cat — sitting cat bot: wide head with upright plate ears, slit-pupil lenses, wire whiskers, banded cable tail
  mechcat: (c) => {
    const B = belly(c), slit = (x) => `<g class="blink">${reye(x, 37, 6)}<ellipse cx="${x}" cy="37" rx="1.5" ry="4.6" fill="${INK}"/><circle cx="${x - 1.9}" cy="34.4" r="1.5" fill="#fff"/></g>`;
    return `
    ${floorShadow(62, 107, 32)}
    <g class="tail-wag">
      ${tube("M82 101 C106 102 110 86 102 76 C97 69 99 60 106 58", c.body, c.line, 6.4)}
      ${L("M94 97 L97 103 M102 89 L108 92 M101 79 L107 76 M98.5 69 L104 70", c.line, 1.6)}
    </g>
    <g class="breathe">
      ${S("M47 52 C41 68 41 88 42 107 L84 107 C95 102 94 86 85 75 C78 67 75 60 73 52 Z", c.body, c)}
      ${F("M51 58 Q60 64 69 58 Q71 74 62 84 Q50 78 51 58 Z", B)}
      ${led(60, 71, GLOW, 2.6)}
      <circle cx="79" cy="91" r="11" fill="${c.body}" stroke="${c.line}" stroke-width="2.2"/><circle cx="79" cy="91" r="4" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/>
      ${S("M64 108 Q64 100 74 100 H84 Q91 101 91 108 Z M42 108 Q40 101 46 100 H62 Q65 102 64 108 Z", c.shade, c, 2.2)}
      ${L("M53 86 V107 M44 90 H63", c.line, 1.5)}
    </g>
    <g class="head-tilt">
      ${S("M32 42 Q29 22 33 10 Q35 7 38 10 L49 20 Q60 17 71 20 L82 10 Q85 7 87 10 Q91 22 88 42 Q84 60 60 60 Q36 60 32 42 Z", c.body, c)}
      ${F("M36.5 27 L36.5 15 L45 23 Z M83.5 27 L83.5 15 L75 23 Z", c.shade)}
      ${L("M60 19 V27 M52 19 V24 M68 19 V24", c.line, 1.8, 0.7)}
      ${slit(46)}${slit(74)}
      ${F("M48 51 Q53 45 60 47 Q67 45 72 51 Q70 58.5 60 58.5 Q50 58.5 48 51 Z", B)}
      ${F("M56.5 46.5 H63.5 L60 50.5 Z", INK)}
      ${L("M60 50 V52 Q57 56 53.5 53.5 M60 52 Q63 56 66.5 53.5", INK, 1.4)}
      ${L("M41 50 L25 47 M41 53.5 L26 55 M79 50 L95 47 M79 53.5 L94 55", GLOW, 1.4, 0.8)}
    </g>`;
  },

  // ── Cyber Owl — a perched steel owl: brow plates swept into ear tufts, two great lens discs, plated wings, feather scales on the chest
  cyberowl: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.25);
    const wing = `${S("M33 50 C15 56 10 78 19 100 L25 95 L29 103 L34 95 L40 98 C46 82 44 62 33 50 Z", c.shade, c)}${L("M17 74 Q27 80 41 75 M18 87 Q28 92 41 87", c.line, 1.7)}${L("M24 62 Q31 64 37 62", GLOW, 2)}`;
    const foot = S("M42 100 L36 108 Q35 112 40 110 L43 107 L45 112 Q48 114 50 111 L51 107 L55 110 Q59 111 57 107 L52 99 Z", "#e09a3a", c, 1.8);
    return `
    ${floorShadow(60, 109, 34)}
    <g class="breathe">
      ${S("M48 94 L46 109 L53 106 L60 112 L67 106 L74 109 L72 94 Z", D, c, 2.2)}
      ${foot}${mirror(foot)}
      ${S("M60 38 C86 38 94 60 91 80 C88 96 76 103 60 103 C44 103 32 96 29 80 C26 60 34 38 60 38 Z", c.body, c)}
      ${F("M60 58 C74 58 80 70 78 82 C76 94 68 99 60 99 C52 99 44 94 42 82 C40 70 46 58 60 58 Z", B)}
      ${L("M45 80 L52.5 85 L60 80 L67.5 85 L75 80 M47 90 L53.5 94 L60 90 L66.5 94 L73 90", c.shade, 2.2)}${led(60, 72, GLOW, 3)}
    </g>
    <g class="tail-wag">${wing}</g><g class="tail-wag">${mirror(wing)}</g>
    <g class="head-tilt">
      ${S("M60 18 C72 18 80 15 90 6 C93 18 96 30 93 42 C89 58 74 62 60 62 C46 62 31 58 27 42 C24 30 27 18 30 6 C40 15 48 18 60 18 Z", c.body, c)}
      ${F("M50 20.4 Q60 22.4 70 20.4 L64 29 H56 Z", tint(c.body, 0.4))}
      <circle cx="44" cy="40" r="14.4" fill="${D}" stroke="${c.line}" stroke-width="2.4"/><circle cx="76" cy="40" r="14.4" fill="${D}" stroke="${c.line}" stroke-width="2.4"/>
      ${L([0, 45, 90, 135, 180, 225, 270, 315].map((a) => [44, 76].map((x) => { const u = Math.cos(a / 57.3), v = Math.sin(a / 57.3); return `M${(x + 11 * u).toFixed(1)} ${(40 + 11 * v).toFixed(1)}L${(x + 12.6 * u).toFixed(1)} ${(40 + 12.6 * v).toFixed(1)}`; }).join("")).join(""), tint(c.body, 0.4), 1.5)}
      ${reyes(44, 76, 40, 8)}<circle cx="45" cy="41" r="3.6" fill="${INK}"/><circle cx="75" cy="41" r="3.6" fill="${INK}"/><circle cx="43.4" cy="39" r="1.4" fill="#fff"/><circle cx="73.4" cy="39" r="1.4" fill="#fff"/>
      ${S("M29 10 L57 31 L54 35 L31 27 Z M91 10 L63 31 L66 35 L89 27 Z", c.shade, c, 2)}
      ${S("M54 44 Q60 40 66 44 L60 57 Z", "#f2a03b", c, 1.8)}${L("M60 43 V51", "#a5641a", 1.2)}
    </g>`;
  },

  // ── Drone Bee — side-on bee bot: banded round hull, big lens head, two rotors on masts, landing legs, stinger (float)
  dronebee: (c) => {
    const D = deepen(c.shade, 0.45), rotor = (x, y) => `<g class="tail-wag"><ellipse cx="${x}" cy="${y}" rx="21" ry="4.4" fill="${tint(c.body, 0.7)}" opacity=".4"/><path d="M${x - 20} ${y} Q${x - 10} ${y - 4} ${x} ${y} Q${x + 10} ${y + 4} ${x + 20} ${y}" fill="none" stroke="${c.shade}" stroke-width="3" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="3.2" fill="${WARN}" stroke="${INK}" stroke-width="1"/></g>`;
    return `
    ${floorShadow(58, 107, 22)}
    ${L("M40 54 L34 32 M64 52 L74 26", c.line, 4.4)}
    ${rotor(33, 31)}${rotor(75, 25)}
    ${L("M42 86 L37 97 H31 M55 90 L53 100 H47 M68 87 L70 97 H64", c.line, 3)}
    <g class="breathe">
      ${S("M24 63 L10 70 L24 77 Z", c.shade, c)}
      ${S("M20 70 C22 54 36 48 52 48 C70 48 80 58 80 70 C80 82 70 92 52 92 C36 92 22 86 20 70 Z", c.body, c)}
      ${F("M32 53.5 Q38 50 43 49.5 Q36 70 43 90.7 Q37 89.5 32 86.5 Q25 70 32 53.5 Z M52 49 Q58 49 62 50 Q55 70 62 90 Q58 91 52 91 Q46 70 52 49 Z", D)}
      ${F("M40 56 Q52 51 64 55 Q52 56 41 60 Z", "#fff", 0.4)}
    </g>
    <g class="head-tilt">
      ${antenna(83, 52, 84, 40)}${antenna(92, 53, 100, 43)}
      <circle cx="86" cy="69" r="18.5" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>
      ${F("M71 74 Q86 90 102 76 Q99 85 87 86 Q75 85 71 74 Z", belly(c))}
      ${reye(80, 66, 5.6)}${reye(96, 66, 5)}
      ${L("M83 77 Q88 81 93 77", INK, 1.8)}
    </g>`;
  },

  // ── Android — friendly humanoid bot: domed head with ear discs and a dark face screen, chest core, jointed arms, one hand waving
  android: (c) => {
    const B = belly(c);
    return `
    ${floorShadow(60, 107, 28)}
    <g class="breathe">
      ${tube("M52 84 V99", c.shade, c.line, 8)}${tube("M68 84 V99", c.shade, c.line, 8)}
      ${S("M42 108 Q42 99 51 99 H57 V108 Z M78 108 Q78 99 69 99 H63 V108 Z", c.body, c)}
      ${tube("M41 63 Q30 70 31 83", c.shade, c.line, 7)}
      <circle cx="31" cy="86" r="6" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>
      <g class="tail-wag">${tube("M78 64 Q93 66 95 49", c.shade, c.line, 7)}
      ${S("M89 47 Q86 38 89 35 Q92 34 92 39 L93 31 Q96 28 97 32 L98 39 Q101 32 103 35 Q104 44 100 49 Q94 53 89 47 Z", c.body, c, 2.2)}</g>
      ${S("M44 57 H76 Q82 57 82 64 L78 86 Q77 91 71 91 H49 Q43 91 42 86 L38 64 Q38 57 44 57 Z", c.body, c)}
      <rect x="48" y="64" width="24" height="18" rx="6" fill="${B}" stroke="${c.line}" stroke-width="1.4"/>
      ${led(60, 73, GLOW, 4)}
      ${L("M50 87 H70", c.line, 1.6, 0.7)}
    </g>
    <g class="head-tilt">
      ${antenna(60, 18, 60, 11.5)}
      <rect x="53" y="50" width="14" height="9" fill="${c.shade}" stroke="${c.line}" stroke-width="2"/>
      <circle cx="37" cy="37" r="6" fill="${c.shade}" stroke="${c.line}" stroke-width="2.2"/><circle cx="83" cy="37" r="6" fill="${c.shade}" stroke="${c.line}" stroke-width="2.2"/>
      ${S("M38 40 C38 24 47 17 60 17 C73 17 82 24 82 40 C82 49 77 53 70 53 H50 C43 53 38 49 38 40 Z", c.body, c)}
      <rect x="43" y="27" width="34" height="21" rx="10" fill="${INK}"/>
      ${reyes(51.5, 68.5, 36, 4.2)}
      ${L("M55 42.5 Q60 46 65 42.5", GLOW, 1.8)}
      ${F("M47 24 Q52 20 60 20 Q56 24 47 24 Z", "#fff", 0.4)}
    </g>`;
  },

  // ── Nanobot — tiny hover-orb: one big lens, bolted equator, two pincer arms, orbiting sensor ring, thruster glow (float)
  nanobot: (c) => {
    const D = deepen(c.body, 0.3), claw = `${tube("M29 74 Q20 78 20 87", c.shade, c.line, 4.4)}${S("M20 85 Q11 88 13 98 Q14 101 17 98 Q17 93 20 92 Q23 93 23 98 Q26 101 27 98 Q29 88 20 85 Z", c.body, c, 2)}`;
    return `
    ${floorShadow(60, 109, 18)}
    ${F("M51 92 H69 L60 106 Z", WARN)}${F("M55 92 H65 L60 101 Z", "#ffd24a")}
    ${claw}${mirror(claw)}
    ${L("M25 53 C10 57 7 63 14 68 M95 53 C110 57 113 63 106 68", GLOW, 2.4)}
    ${antenna(60, 24, 60, 13, GLOW)}
    <g class="breathe">
      ${S("M49 86 H71 L68 95 H52 Z", c.shade, c, 2.2)}
      <circle cx="60" cy="56" r="34" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/>
      ${F("M27 62 C40 73 80 73 93 62 C90 79 76 89 60 89 C44 89 30 79 27 62 Z", c.shade)}
      ${F("M38 36 Q46 26 60 25.5 Q50 31 43 40 Z", "#fff", 0.4)}
      <circle cx="60" cy="54" r="20.5" fill="${D}" stroke="${c.line}" stroke-width="2.4"/>
      ${reye(60, 54, 13)}
      ${F("M51 60 Q60 68 69 60 Q66 66.5 60 66.6 Q54 66.5 51 60 Z", "#fff", 0.4)}
      ${bolt(33, 52, c, 2)}${bolt(87, 52, c, 2)}${bolt(43, 80, c, 2)}${bolt(77, 80, c, 2)}
    </g>
    ${L("M14 68 C28 80 92 80 106 68", GLOW, 2.4)}${led(28, 74, WARN, 2.2)}`;
  },

  // ── Battle Mech — chunky war-frame: broad pauldrons on piston arms, glowing cockpit slit, heavy boots, shoulder cannon
  battlemech: (c) => {
    const P = tint(c.body, 0.16), Q = tint(c.body, 0.32);
    return `
    ${floorShadow(60, 107, 40)}
    <g class="breathe">
      ${S("M43 76 H57 L56 96 H40 Z M77 76 H63 L64 96 H80 Z", c.shade, c)}
      ${S("M36 108 L38 96 Q39 92 44 92 H54 Q58 92 58 97 V108 Z M84 108 L82 96 Q81 92 76 92 H66 Q62 92 62 97 V108 Z", P, c)}
      ${L("M40 101 H57 M63 101 H80", c.line, 1.6)}
      ${tube("M25 56 L20 76", c.shade, c.line, 8)}${tube("M95 56 L100 76", c.shade, c.line, 8)}
      ${S("M10 78 Q10 72 16 72 H27 Q32 72 32 78 V88 Q32 94 26 94 H16 Q10 94 10 88 Z M110 78 Q110 72 104 72 H93 Q88 72 88 78 V88 Q88 94 94 94 H104 Q110 94 110 88 Z", P, c)}
      ${L("M17 86 V93 M24 86 V93 M103 86 V93 M96 86 V93", c.line, 1.8)}
      ${S("M36 42 H84 L88 60 L78 82 H42 L32 60 Z", c.body, c)}
      ${S("M46 54 H74 L70 74 H50 Z", Q, c, 1.8)}
      ${led(60, 64, GLOW, 4.6)}
      ${S("M92 38 V22 H100 V38 Z", c.shade, c)}${S("M89 12 H103 V25 H89 Z", P, c)}
      <circle cx="96" cy="18.5" r="3.6" fill="${WARN}" stroke="${INK}" stroke-width="1.2"/>
      ${S("M11 54 Q10 36 27 34 L42 38 L40 56 L18 62 Z M109 54 Q110 36 93 34 L78 38 L80 56 L102 62 Z", P, c)}
      ${L("M18 48 Q20 41 30 41 M102 48 Q100 41 90 41", Q, 2.4)}
      ${bolt(35, 50, c)}${bolt(85, 50, c)}
    </g>
    <g class="head-tilt">
      ${antenna(49, 24, 43, 13)}
      ${S("M43 45 V32 Q44 19 60 19 Q76 19 77 32 V45 L69 50 H51 Z", P, c)}
      ${visor(46, 30, 28, 9.5)}
      ${L("M54 45 H66", c.line, 1.8)}
    </g>`;
  },

  // ── Servo Bot — workshop helper on a rubber track: lampshade head with two lenses, gear shoulders, one gripper waving, one with a spanner
  servobot: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.3);
    const gear = (x, y) => `<circle cx="${x}" cy="${y}" r="9.4" fill="none" stroke="${c.line}" stroke-width="5" stroke-dasharray="4 3.38"/><circle cx="${x}" cy="${y}" r="8.4" fill="${c.shade}" stroke="${c.line}" stroke-width="2"/><circle cx="${x}" cy="${y}" r="3" fill="${tint(c.body, 0.4)}" stroke="${c.line}" stroke-width="1.4"/>`;
    const claw = S("M-6 3 Q-12 -5 -7 -13 L-3 -10 Q-5 -5 0 -3 Q5 -5 3 -10 L7 -13 Q12 -5 6 3 Q0 7 -6 3 Z", c.shade, c, 2);
    return `
    ${floorShadow(60, 109, 38)}
    <g class="breathe">
      ${S("M34 92 H86 Q96 92 96 101 Q96 110 86 110 H34 Q24 110 24 101 Q24 92 34 92 Z", "#3a4149", c)}
      ${[35, 51.6, 68.4, 85].map((x) => `<circle cx="${x}" cy="101" r="5.4" fill="${c.shade}" stroke="${c.line}" stroke-width="1.6"/><circle cx="${x}" cy="101" r="1.6" fill="${c.line}"/>`).join("")}
      ${S("M42 54 H78 Q86 74 88 90 Q60 97 32 90 Q34 74 42 54 Z", c.body, c)}
      ${S("M46 64 H74 L77 83 Q60 87 43 83 Z", B, c, 1.6)}${led(52, 71, WARN, 2.4)}${led(60, 71, "#f4c64f", 2.4)}${led(68, 71, GLOW, 2.4)}${L("M50 79 H70", c.shade, 2.4)}
      ${bolt(39, 86, c)}${bolt(81, 86, c)}
    </g>
    <g class="tail-wag">${tube("M91 60 Q106 58 102 42", c.body, c.line, 6.4)}<g transform="translate(101 33) rotate(4)">${claw}</g></g>
    <g class="tail-wag">${tube("M29 62 Q14 66 16 78", c.body, c.line, 6.4)}
      <g transform="translate(17 85) rotate(3)">${S("M-2.4 -26 L-7 -30 Q-8 -38 -2 -40 L-2 -34 H2 L2 -40 Q8 -38 7 -30 L2.4 -26 V10 Q0 13 -2.4 10 Z", "#b9c4cf", c, 1.8)}${S("M-7 -5 Q0 -9 7 -5 L6 4 Q0 7 -6 4 Z", c.shade, c, 2)}${L("M-6 -0.6 H6", c.line, 1.4)}</g></g>
    ${gear(35, 60)}${gear(85, 60)}
    <g class="head-tilt">
      ${S("M52 46 H68 V57 H52 Z", D, c, 2)}${L("M53 51.4 H67", c.line, 1.4)}
      ${antenna(60, 18, 60, 10, GLOW)}
      ${S("M42 18 H78 Q82 18 83 22 L89 45 Q89 49 85 49 H35 Q31 49 31 45 L37 22 Q38 18 42 18 Z", c.body, c)}
      ${F("M44 20.4 H66 L62 25 H42 Z", tint(c.body, 0.5))}
      ${S("M42 27 H78 L81 40 Q60 43.4 39 40 Z", INK, c, 1.4)}
      ${reyes(50, 70, 33.4, 4.8)}${L("M43 26 L54 24.4 M77 26 L66 24.4", c.line, 2.4)}
      ${L("M54 44.6 Q60 47.6 66 44.6", INK, 1.7)}${bolt(37, 44.6, c)}${bolt(83, 44.6, c)}
    </g>`;
  },

  // ── Chrome Fox — standing fox bot, side view: tall plate ears, long pale muzzle, jointed legs, great banded brush tail
  chromefox: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.45);
    return `
    ${floorShadow(58, 107, 36)}
    <g class="tail-wag">
      ${S("M38 74 C26 78 10 72 9 54 C8 42 14 32 22 28 C20 40 28 44 34 50 C41 57 44 66 38 74 Z", c.body, c)}
      ${S("M10 46 C10 38 15 31 22 28 C20 36 24 41 29 45 C22 43 15 43 10 46 Z", B, c, 1.8)}
      ${L("M12 62 Q22 54 36 53 M22 72 Q28 64 40 62", c.line, 1.6, 0.7)}
    </g>
    <g class="breathe">
      ${S("M44 78 L41 91 L44 106 H52 L50 92 L55 80 Z M71 78 L73 92 L71 106 H79 L82 90 L80 76 Z", D, c, 2.2)}
      ${S("M77 48 C70 57 58 58 46 58 C34 58 29 66 30 76 C31 82 28 88 27 92 L31 107 H40 L37 93 L44 82 C52 85 60 85 65 82 L65 107 H74 L76 84 C84 78 90 68 91 58 Z", c.body, c)}
      ${F("M47 81 C54 84 62 84 69 79 C78 75 86 66 88 56 L81 58 C78 70 62 76 47 77 Z", B)}
      ${S("M26 100 H40 V107.5 H25 Z M64 100 H75 V107.5 H64 Z", D, c, 1.8)}
      <circle cx="40" cy="71" r="5.4" fill="${c.shade}" stroke="${c.line}" stroke-width="1.6"/><circle cx="70" cy="71" r="4.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.6"/>
      ${led(56, 67, GLOW, 2.2)}
    </g>
    <g class="head-tilt">
      ${S("M84 26 L93 7 Q96 6 97 10 L99 30 Z", c.shade, c)}
      ${S("M66 32 L69 9 Q71 6 74 9 L86 23 C94 25 99 32 102 38 L113 46 Q114 51 109 52 L94 56 C82 62 69 58 66 46 Z", c.body, c)}
      ${F("M71 24 L72.5 14 L80 23 Z", D)}
      ${F("M112 46.6 Q113 50.4 109 51 L94 55 C86 59 77 57 72 52 C82 53 88 50 92 44 Z", B)}
      ${reye(87, 38, 5)}
      <circle cx="111" cy="46.5" r="3" fill="${INK}"/>
      ${L("M96 52 Q101 52 105 49.5", INK, 1.5)}
    </g>`;
  },

  // ── Steel Golem — riveted iron titan: anvil shoulders, great block fists down to the ground, furnace-grille chest, small head
  steelgolem: (c) => {
    const H = tint(c.body, 0.35), D = deepen(c.shade, 0.25);
    return `
    ${floorShadow(60, 107, 42)}
    <g class="breathe">
      ${S("M40 82 H56 V108 H36 V98 Z M80 82 H64 V108 H84 V98 Z", c.shade, c)}
      ${S("M12 52 H32 L30 78 H14 Z M108 52 H88 L90 78 H106 Z", c.shade, c)}
      ${S("M9 76 H33 L36 82 V100 L31 105 H12 L7 99 V82 Z M111 76 H87 L84 82 V100 L89 105 H108 L113 99 V82 Z", c.body, c)}
      ${L("M15 95 V104 M22 95 V104 M29 95 V104 M105 95 V104 M98 95 V104 M91 95 V104", c.line, 1.8)}
      ${S("M24 34 H96 L104 44 L82 88 H38 L16 44 Z", c.body, c)}
      ${S("M24 34 H48 L44 58 H22 L10 56 L12 42 Z M96 34 H72 L76 58 H98 L110 56 L108 42 Z", H, c)}
      <rect x="47" y="60" width="26" height="20" rx="4" fill="${INK}" stroke="${c.line}" stroke-width="2.2"/>
      ${F("M50 63 H70 V77 H50 Z", WARN)}${F("M53 77 Q54 68 60 66 Q66 68 67 77 Z", "#ffd24a")}
      ${L("M55 62 V79 M60 62 V79 M65 62 V79", D, 2.2)}
      ${[[19, 47], [40, 41], [101, 47], [80, 41]].map(([x, y]) => bolt(x, y, c, 2)).join("")}
    </g>
    <g class="head-tilt">
      ${S("M45 24 L50 14 H70 L75 24 V44 L69 50 H51 L45 44 Z", c.body, c)}
      ${S("M42 25 H78 V32 H42 Z", D, c, 2)}
      ${reyes(52.5, 67.5, 37, 3.6)}
      ${L("M53 45 H67", c.line, 2.2)}
    </g>`;
  },

  // ── Circuit Serpent — coiled snake bot: two banded loops with glowing nodes, raised neck, flat sensor head, forked scanner tongue
  circuitserpent: (c) => {
    const B = belly(c);
    return `
    ${floorShadow(58, 107, 42)}
    <g class="tail-wag">${tube("M88 93 C104 93 108 82 104 72", c.shade, c.line, 7)}${led(103.5, 69, WARN, 2.6)}</g>
    <g class="breathe">
      ${S("M14 92 C14 80 34 75 58 75 C82 75 100 80 100 92 C100 104 82 107 58 107 C34 107 14 104 14 92 Z", c.body, c)}
      ${F("M19 96 C28 104 86 104 95 96 C92 103.5 78 105.6 58 105.6 C38 105.6 22 103.5 19 96 Z", c.shade)}
      ${S("M24 76 C24 66 38 61 56 61 C76 61 89 66 89 76 C89 86 76 89 56 89 C38 89 24 86 24 76 Z", c.body, c)}
      ${F("M29 80 C38 87.6 76 87.6 84 80 C81 86.5 70 87.6 56 87.6 C42 87.6 32 86.5 29 80 Z", c.shade)}
      ${L("M30 91 H42 L46 96 H60 M72 95 H82 L86 90 M36 74 H44 L48 79 H62 L66 74 H76", GLOW, 1.6)}
      ${led(30, 91, GLOW, 2.2)}${led(60, 96, GLOW, 2.2)}${led(36, 74, GLOW, 2.2)}${led(76, 74, GLOW, 2.2)}
      ${S("M46 74 C38 60 44 52 50 46 C54 40 52 34 50 30 L72 32 C76 44 70 52 66 58 C62 64 64 70 68 74 C62 80 52 80 46 74 Z", c.body, c)}
      ${F("M62 72 C57 64 60 58 64 52 C68 46 70 42 69 36 L62 38 C62 46 56 52 53 58 C51 64 53 70 57 74 Z", B)}
      ${L("M50 53 L62 55 M46.5 61 L58 63 M47 69 L58 71", c.line, 1.4, 0.6)}
    </g>
    <g class="head-tilt">
      ${antenna(50, 17, 43, 8.6)}
      ${L("M88 35 L100 37 L106 33 M100 37 L105 42", WARN, 2.2)}
      ${S("M36 28 C36 16 48 13 60 14 C76 15 92 22 93 32 C93 41 78 45 62 45 C46 45 36 40 36 28 Z", c.body, c)}
      ${F("M91.6 33 C90 40 78 43.6 62 43.6 C52 43.6 44 41 40 37 C56 40 78 39 91.6 33 Z", B)}
      ${L("M66 39 Q80 39 90 33.5", c.line, 1.6)}
      ${reye(68, 26.5, 5.6)}
      ${L("M42 24 H52 L56 29", GLOW, 1.6)}${bolt(83, 27, c, 1.4)}
    </g>`;
  },

  // ── Laser Hound — a lean pointer frozen on the scent: one forepaw lifted, deep chest and tucked waist, visor for eyes, laser on its back
  laserhound: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.35);
    return `
    ${floorShadow(58, 107, 42)}
    <g class="tail-wag">${tube("M25 58 C14 54 8 42 11 27", c.shade, c.line, 4.4)}${led(11.2, 24, WARN, 2.6)}</g>
    <g class="breathe">
      ${S("M40 62 C52 62 56 70 52 78 L46 86 L46 98 L51 102 Q53 107 48 107 H39 Q37 103 39 98 L37 86 Z", D, c, 2.2)}
      ${S("M80 60 L98 69 Q105 72 104 79 L100 92 Q100 97 95 97 Q90 97 91 92 L95 81 L78 77 Z", D, c, 2.2)}
      <g transform="translate(39 41) rotate(-30)">${S("M-7 0 H7 L5 9 H-5 Z", c.shade, c, 2)}${S("M-15 -11 H8 L11 -8 H19 V-1 H11 L8 2 H-15 Q-18 -4 -15 -11 Z", D, c, 2.2)}${L("M-11 -4.6 H3", GLOW, 2)}${led(20, -4.5, WARN, 3)}</g>
      ${S("M23 58 C27 47 42 47 52 49 C62 49 68 42 73 30 L93 40 C94 50 95 60 90 69 C84 80 70 79 61 72 C54 67 48 67 43 70 C38 80 29 78 24 73 C20 69 20 64 23 58 Z", c.body, c)}
      ${F("M91.6 44 C93 54 93 62 88.6 68 C83 77 71 76.6 62 70.4 C74 70 86 62 85 40.6 Z", B)}
      ${S("M25 56 C36 49 48 58 46 69 C45 77 39 80 33 87 L33 97 L38 102 Q40 107 35 107 H25 Q22 103 24.4 98 L23 88 Q22 83 25 79 C19 72 19 62 25 56 Z", c.body, c)}
      ${S("M72 60 C80 55 88 60 87 70 L82 84 L82 97 L87 102 Q89 107 84 107 H74 Q71 103 73.4 98 L73 84 C69 76 68 66 72 60 Z", c.body, c)}
      ${L("M53 54 Q51 60 53 65 M60 52 Q58 60 61 67", c.shade, 2.2)}${L("M24.6 88 L32 88 M74 85 H81", c.line, 1.6)}${L("M30 104 V106.4 M34 104 V106.4 M79 104 V106.4 M83 104 V106.4", c.line, 1.4)}
      <circle cx="34" cy="66" r="5.8" fill="${c.shade}" stroke="${c.line}" stroke-width="1.8"/><circle cx="34" cy="66" r="2.2" fill="${GLOW}"/><circle cx="78.6" cy="67" r="4.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.8"/>
      ${L("M71 38 L91.6 48", D, 5)}${led(82, 43.4, WARN, 2)}
    </g>
    <g class="head-tilt">
      ${S("M74 40 C69 27 75 15 88 15 C95 15 98 19 101 23 L112 27 Q116 30 113.6 34 Q112 37 107 37.4 L96 40 C92 47 80 50 74 40 Z", c.body, c)}
      ${F("M113.4 33 Q111.6 36 107 36.3 L95.4 39 C91 44.6 84 45 79.6 41 C92 40 98 33 113.4 33 Z", B)}
      ${S("M85 18 C76 11 70 13 63 21 C61 30 66 36 72 37 C76 32 78 26 85 18 Z", c.shade, c, 2.2)}
      ${S("M84 21 L99 20 L104 26.6 L86 29.4 Q82 25 84 21 Z", INK, c, 1.6)}<g class="blink">${F("M87 23 L98 22.2 L100.6 25.6 L87.6 27.4 Z", GLOW)}<circle cx="90" cy="24.4" r="1.2" fill="#fff"/></g>
      <ellipse cx="112.4" cy="29" rx="2.9" ry="2.4" fill="${INK}"/>${L("M110 34 Q104 36 99 34", INK, 1.6)}
    </g>`;
  },

  // ── Rocket Bunny — bunny bot with a jet pack: tall ears, buck-toothed screen face, paws on its chest gauge, twin flames below
  rocketbunny: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.3), pod = `${F("M25 88 Q20 98 28 108 Q36 98 33 88 Z", WARN)}${F("M27 88 Q25 95 28.5 101 Q32 95 31 88 Z", "#ffd24a")}${S("M20 60 Q20 48 29 44 Q38 48 38 60 V84 H20 Z", c.shade, c)}${S("M22 84 H36 L38 90 H20 Z", D, c, 2)}`,
      ear = `${S("M40 36 C32 24 32 12 38 8 C46 6 53 20 54 34 Z", c.body, c)}${F("M42 32 C37 24 37 15 40 13 C44 14 48 24 49 31 Z", B)}`;
    return `
    ${floorShadow(60, 109, 20)}
    ${pod}${mirror(pod)}
    <g class="breathe">
      ${S("M42 60 C36 72 36 88 44 95 Q60 101 76 95 C84 88 84 72 78 60 Z", c.body, c)}
      ${F("M48 68 Q60 62 72 68 C76 80 73 91 68 94 Q60 96 52 94 C47 91 44 80 48 68 Z", B)}
      <circle cx="60" cy="82" r="6.4" fill="${INK}" stroke="${c.line}" stroke-width="1.6"/>${L("M56.5 83 A4 4 0 0 1 63.5 83 M60 83 L62.4 79.6", GLOW, 1.4)}
      ${S("M40 95 Q39 104 48 104 Q57 104 56 95 Q48 91 40 95 Z M80 95 Q81 104 72 104 Q63 104 64 95 Q72 91 80 95 Z", c.shade, c, 2.2)}
      ${tube("M43 71 Q44 77 50 77", c.body, c.line, 5.4)}${tube("M77 71 Q76 77 70 77", c.body, c.line, 5.4)}
    </g>
    <g class="head-tilt">
      ${ear}${mirror(ear)}
      ${S("M34 48 C34 35 46 29 60 29 C74 29 86 35 86 48 C86 62 74 67 60 67 C46 67 34 62 34 48 Z", c.body, c)}
      ${reyes(47, 73, 45, 5.6)}
      ${F("M47 57 Q52 50 60 53 Q68 50 73 57 Q70 65.4 60 65.5 Q50 65.4 47 57 Z", B)}
      ${S("M56.5 60 H63.5 V65.5 H56.5 Z", "#ffffff", c, 1.3)}${L("M60 60 V65", c.line, 1)}
      ${F("M56.5 52.5 H63.5 L60 56.5 Z", INK)}${L("M60 56 V58 Q56 62 52 59 M60 58 Q64 62 68 59", INK, 1.4)}
      ${bolt(39, 54, c)}${bolt(81, 54, c)}
    </g>`;
  },

  // ── Turbo Turtle — side-on turtle racer: panelled dome shell with a jet nozzle at the back, cog-hub wheels, goggle head
  turboturtle: (c) => {
    const B = belly(c), wheel = (x) => `<circle cx="${x}" cy="93" r="14" fill="${INK}" stroke="${c.line}" stroke-width="2.4"/><circle cx="${x}" cy="93" r="8" fill="${c.body}" stroke="${c.line}" stroke-width="1.8"/>${L(`M${x} 86 V100 M${x - 7} 93 H${x + 7}`, c.line, 1.6)}<circle cx="${x}" cy="93" r="2.6" fill="${GLOW}" stroke="${INK}" stroke-width="1"/>`;
    return `
    ${floorShadow(56, 107, 40)}
    <g class="tail-wag">${F("M24 61 Q9 61 6.5 70 Q12 69 10 75 Q14 82 24 81 Z", WARN)}${F("M24 65 Q15 67 13.5 71 Q17 71 16 74 Q19 77 24 77 Z", "#ffd24a")}</g>
    <g class="breathe">
      ${S("M20 62 L34 58 V84 L20 80 Q23 71 20 62 Z", c.shade, c)}
      ${S("M22 78 C22 50 36 30 56 30 C76 30 88 50 89 78 Z", c.shade, c)}
      ${S("M43 41 L56 35 L69 41 L72 57 L56 64 L40 57 Z", c.body, c, 2)}
      ${S("M36 46 L39 58 L36 74 H26 C27 62 30 52 36 46 Z M75 46 L73 58 L77 74 H86 C85 62 81 52 75 46 Z M42 62 L55 68 V74 H40 Z M71 62 L58 68 V74 H73 Z", c.body, c, 1.8)}
      ${led(56, 50, GLOW, 4)}
      ${F("M46 42 L56 37.4 L60 39 Q52 43 47 50 Z", "#fff", 0.4)}
      ${S("M18 76 H92 Q96 76 96 81 Q96 88 88 88 H24 Q16 88 16 81 Q16 76 18 76 Z", B, c)}
      ${wheel(35)}${wheel(76)}
    </g>
    <g class="head-tilt">
      ${S("M84 80 C84 70 86 64 84 58 C80 46 88 37 98 38 C108 39 114 47 113 56 C112 66 104 67 99 68 C97 74 98 80 94 86 Z", c.body, c)}
      ${L("M88 45 Q93 41 99 41.5", c.line, 3)}
      ${reye(100, 51, 6.4)}
      ${L("M101 62 Q107 63 111 58", INK, 1.7)}
    </g>`;
  },

  // ── Pixel Sprite — a winged imp from an 8-bit screen, set square by square: its left half as a picture, mirrored
  pixelsprite: (c) => {
    const half = ["...LL....", "...LTL...", "...LTBLLL", "..LLTTBBB", "..LTTBBBB", "..LTBBBBB", "..LBBBBBB", "..LBBBBBB", "L.LBOOBBB", "GLLSBBMBB", "GGGLSBBMM", "GWGGLLLLL", "LGWLBSPPP", ".LGLBSPPP", "..LLLSBPP", "....LBBSS", "....LSSLL", "....LLLL."];
    const fill = { L: c.line, B: c.body, S: c.shade, T: tint(c.body, 0.45), P: belly(c), G: GLOW, W: "#ffffff", O: WARN, M: INK }, u = 5.8, d = {};
    half.forEach((h, j) => { const r = h + [...h.slice(0, 8)].reverse().join("");
      for (let i = 0; i < 17;) { let k = i; while (k < 17 && r[k] === r[i]) k++; if (r[i] !== ".") d[r[i]] = (d[r[i]] || "") + `M${(10.7 + i * u).toFixed(1)} ${(7.6 + j * u).toFixed(1)}h${((k - i) * u).toFixed(1)}v5.9h-${((k - i) * u).toFixed(1)}z`; i = k; } });
    const sq = (x, y, w, h, f) => `<rect x="${(10.7 + x * u).toFixed(1)}" y="${(7.6 + y * u).toFixed(1)}" width="${(w * u).toFixed(1)}" height="${(h * u).toFixed(1)}" fill="${f}"/>`;
    return `
    <g class="breathe"><g shape-rendering="crispEdges">${Object.keys(d).map((k) => `<path d="${d[k]}" fill="${fill[k]}"/>`).join("")}</g>
      <g class="blink"><g shape-rendering="crispEdges">${[4, 11].map((x) => sq(x, 5, 2, 3, INK) + sq(x, 5, 1, 1, "#ffffff") + sq(x + 1, 7, 1, 1, GLOW)).join("")}</g></g></g>
    <g class="tail-wag"><g shape-rendering="crispEdges">${sq(0, 1, 1, 1, GLOW)}${sq(15.6, 3, 1, 1, WARN)}${sq(0.4, 15, 1, 1, WARN)}${sq(15, 16, 1, 1, GLOW)}</g></g>`;
  },

  // ── Gear Beetle — clockwork beetle from above: split wing cases open on turning cogs, pronotum plate, horned head, six jointed legs
  gearbeetle: (c) => {
    const G = "#e8b84a", D = deepen(c.shade, 0.4), legs = L("M36 56 L20 48 L13 36 M32 73 L16 74 L8 84 M37 89 L24 96 L20 108", c.line, 4.6) + L("M36 56 L20 48 L13 36 M32 73 L16 74 L8 84 M37 89 L24 96 L20 108", tint(c.body, 0.25), 1.6),
      cog = (x, y, r, n) => `${L(Array.from({ length: n }, (_, k) => { const a = k * 2 * Math.PI / n, q = r + 2.4; return `M${x} ${y} L${(x + q * Math.cos(a)).toFixed(1)} ${(y + q * Math.sin(a)).toFixed(1)}`; }).join(" "), G, 3.4)}<circle cx="${x}" cy="${y}" r="${r}" fill="${G}" stroke="${D}" stroke-width="1.4"/><circle cx="${x}" cy="${y}" r="${(r * 0.42).toFixed(1)}" fill="${D}"/>`;
    return `
    ${floorShadow(60, 107, 26)}
    ${legs}${mirror(legs)}
    <g class="breathe">
      ${S("M60 47 C80 47 90 60 90 77 C90 96 76 108 60 108 C44 108 30 96 30 77 C30 60 40 47 60 47 Z", D, c)}
      ${cog(60, 62, 7, 9)}${cog(60, 81, 9, 11)}${cog(60, 99, 5, 8)}
      ${S("M57 48 C38 48 28 62 28 78 C28 95 38 106 48 107 C54 92 47 74 57 48 Z M63 48 C82 48 92 62 92 78 C92 95 82 106 72 107 C66 92 73 74 63 48 Z", c.body, c)}
      ${L("M45 56 C37 68 36 86 42 100 M75 56 C83 68 84 86 78 100", c.line, 1.5, 0.5)}
      ${F("M41 55 Q33 63 32 76 Q36 66 45 58 Z", "#fff", 0.3)}
      ${bolt(35, 86, c)}${bolt(85, 86, c)}
    </g>
    <g class="head-tilt">
      ${S("M50 22 C42 20 40 11 45 7 C46 13 52 14 56 20 Z M70 22 C78 20 80 11 75 7 C74 13 68 14 64 20 Z", c.shade, c, 2.2)}
      ${S("M44 32 C44 21 52 17 60 17 C68 17 76 21 76 32 L74 42 H46 Z", c.shade, c)}
      ${S("M36 52 C36 40 46 36 60 36 C74 36 84 40 84 52 Q72 57 60 57 Q48 57 36 52 Z", c.body, c)}
      ${L("M60 44 V56", c.line, 1.4)}${led(60, 45, WARN, 2)}
      ${reyes(51.5, 68.5, 28, 4.4)}
    </g>`;
  },

  // ── Plasma Wisp — a living flame: three licking tongues, a white-hot heart, flame hands, and arcs jumping round it
  plasmawisp: (c) => {
    const B = belly(c);
    return `
    <g class="tail-wag">${L("M12 50 L18 56 L13 61 L20 68 M108 48 L101 55 L107 60 L100 67", GLOW, 2.4)}<circle cx="34" cy="16" r="3" fill="${GLOW}"/><circle cx="90" cy="14" r="2.4" fill="${WARN}"/><circle cx="104" cy="32" r="2.6" fill="${GLOW}"/><circle cx="14" cy="36" r="2.2" fill="${WARN}"/></g>
    <g class="breathe">
      ${S("M59 113 C36 112 20 97 20 76 C20 62 29 54 25 35 C36 40 41 47 42 55 C50 44 56 30 48 8 C70 14 80 32 79 49 C85 45 88 38 86 27 C99 38 102 58 100 76 C98 98 82 113 59 113 Z", c.shade, c, 2.6)}
      ${F("M59 109 C40 108 26 95 26 78 C26 68 32 60 31 48 C37 53 40 60 41 66 C52 54 60 40 57 20 C70 30 74 46 73 60 C81 57 88 50 91 42 C96 54 96 66 94 78 C91 97 78 109 59 109 Z", c.body)}
      ${F("M59 107 C44 106 34 96 34 83 C34 76 37 71 38 66 C43 69 45 72 46 76 C55 66 62 54 62 42 C70 52 71 62 70 71 C76 70 81 66 84 61 C88 69 88 77 86 84 C83 98 74 107 59 107 Z", tint(c.body, 0.42))}
      ${F("M59 105 C48 104 42 98 43 90 C44 84 52 84 59 74 C67 82 76 83 76 91 C76 99 69 105 59 105 Z", B)}
      ${S("M23 84 C14 86 8 82 8 74 C14 77 18 74 20 70 C27 72 30 80 23 84 Z M97 84 C106 86 112 82 112 74 C106 77 102 74 100 70 C93 72 90 80 97 84 Z", c.body, c, 2.2)}
    </g>
    <g class="head-tilt">
      <g class="blink">${[46, 73].map((x) => `<ellipse cx="${x}" cy="80" rx="6" ry="7.6" fill="${INK}"/><ellipse cx="${x}" cy="84" rx="3.6" ry="2.6" fill="${GLOW}"/><circle cx="${x - 2}" cy="76.6" r="2.4" fill="#fff"/>`).join("")}</g>
      ${L("M39 69.6 Q44 66.6 49 69 M70 69 Q75 66.6 80 69.6", c.line, 2.2)}
      <path d="M53.6 90 Q59.5 92.4 65.4 90 Q64.6 98.6 59.5 98.6 Q54.4 98.6 53.6 90 Z" fill="${INK}"/><path d="M56 95.6 Q59.5 93.4 63 95.6 Q61.6 98 59.5 98 Q57.4 98 56 95.6 Z" fill="${WARN}"/>
      <ellipse cx="37.4" cy="90" rx="4" ry="2.6" fill="${WARN}" opacity=".5"/><ellipse cx="81.6" cy="90" rx="4" ry="2.6" fill="${WARN}" opacity=".5"/>
    </g>`;
  },

  // ── Titan Rex — tyrannosaur mech: great toothed jaw with a visor eye, fin plates down the back, tiny arms, heavy piston legs, tail out behind
  titanrex: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.25);
    return `
    ${floorShadow(56, 107, 34)}
    <g class="breathe">
      ${S("M62 84 L74 80 L76 92 L71 99 H79 Q84 101 84 107 H63 L64 94 Z", D, c)}
      ${S("M62 46 L46 27 L48 50 L34 35 L37 57 L23 46 L26 62 Z", D, c, 2)}
      ${S("M62 28 C62 40 50 46 38 53 C26 59 14 58 7 48 C6 64 14 76 30 80 C36 92 60 95 74 84 C86 74 88 58 86 42 Z", c.body, c)}
      ${F("M84.6 48 C86 60 84 72 73 82 C62 91 46 90 38 85 C56 86 68 74 72 58 Z", B)}
      ${L("M70 66 L82 68 M66 74 L78 76 M58 81 L67 85", c.line, 1.3, 0.5)}
      ${L("M17 60 L17 70 M26 60 L26 77", c.line, 1.5, 0.6)}
      ${S("M36 72 C30 82 36 91 44 92 L40 100 Q32 100 31 107 H54 Q55 101 49 99 L54 90 C62 86 60 72 52 69 C46 66 40 67 36 72 Z", c.body, c)}
      <circle cx="46" cy="79" r="6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.8"/><circle cx="46" cy="79" r="2.2" fill="${WARN}"/>
      ${L("M37 104 V107 M43 104 V107 M49 104 V107", c.line, 1.6)}
      ${tube("M80 60 L90 62 L91 69", c.body, c.line, 4)}${L("M91 70 L88 74 M91 70 L94 74", c.line, 2)}
    </g>
    <g class="head-tilt">
      ${S("M70 40 L104 41 Q107 47 101 51 L80 52 Q70 50 70 40 Z", c.shade, c)}
      ${S("M56 34 C54 18 64 9 78 10 L84 14 L104 16 Q113 19 113 29 L111 40 L78 41 C72 48 60 46 56 34 Z", c.body, c)}
      ${F("M81 41 L84 47 L87 41 Z M91 41 L94 47 L97 41 Z M101 40.6 L104 47 L107 40.4 Z", "#fff")}
      ${S("M69 20 L88 19 L93 27 L71 29 Z", INK, c, 1.6)}${F("M72 21.8 L87 21 L90 25.6 L73 27.2 Z", GLOW)}
      <circle cx="107" cy="23" r="1.6" fill="${INK}"/>${bolt(65, 33, c, 2)}
      ${F("M62 20 Q67 13 76 13 Q69 16 65 23 Z", "#fff", 0.4)}
    </g>`;
  },

  // ── Neon Moth — furry-collared moth bot from above: broad panelled wings edged in light with glowing eye spots, comb antennae (float)
  neonmoth: (c) => {
    const wing = `${S("M54 54 C46 32 26 18 8 22 C6 42 14 60 34 64 Q46 66 54 62 Z", c.body, c)}${S("M54 62 C40 62 24 68 21 82 C20 94 28 104 36 102 C46 98 54 84 56 70 Z", c.shade, c)}
      ${L("M12.5 26 C12 41 19 56 35 59.5 M26 82 C26 91 30 97 35 97.5", GLOW, 2.2)}${L("M51 57 L24 32 M50 60 L20 46 M52 68 L33 88", c.line, 1.4, 0.5)}
      <circle cx="31" cy="44" r="7.4" fill="${INK}"/><circle cx="31" cy="44" r="5" fill="${WARN}"/><circle cx="31" cy="44" r="2" fill="#fff"/><circle cx="37" cy="80" r="4.4" fill="${INK}"/><circle cx="37" cy="80" r="2.6" fill="${GLOW}"/>`;
    return `
    ${floorShadow(60, 109, 20)}
    <g class="tail-wag">${wing}${mirror(wing)}</g>
    <g class="breathe">
      ${S("M51 58 H69 C71 74 67 92 60 100 C53 92 49 74 51 58 Z", tint(c.body, 0.25), c)}
      ${L("M51.5 70 H68.5 M52.5 78 H67.5 M54.5 86 H65.5", c.line, 1.8)}
      ${pom(60, 54, 11, belly(c), c.line, 9, 2)}
    </g>
    <g class="head-tilt">
      ${L("M55 32 C52 22 46 15 38 11 M65 32 C68 22 74 15 82 11", tint(c.body, 0.35), 2.6)}
      ${L("M51 22 L43 23 M47 17 L39 18 M42 13 L36 14 M69 22 L77 23 M73 17 L81 18 M78 13 L84 14", tint(c.body, 0.35), 2)}
      <ellipse cx="60" cy="40" rx="14.5" ry="12.5" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/>
      ${reyes(52.5, 67.5, 39, 5)}
      ${L("M57 47 Q60 49.6 63 47", INK, 1.6)}
    </g>`;
  },

  // ── Quantum Slime — a glossy dome of jelly with an electron's orbit round its crown
  quantumslime: (c) => {
    const B = belly(c), ring = (d) => `<g transform="translate(60 44) rotate(-10)">${L(d, c.line, 5)}${L(d, GLOW, 2.4)}</g>`;
    return `
    ${floorShadow(60, 107, 48)}
    ${ring("M-51 0 A51 11 0 0 1 51 0")}
    <g class="breathe">
      ${S("M56 18 Q63 9 70 17 Q74 23 71 28 C88 34 95 50 97 67 C99 80 112 82 112 96 Q112 108 99 108 Q92 108 88 104 Q82 109 74 108 H26 Q8 109 8 97 C8 84 21 82 23 67 C26 46 36 30 53 27 Q51 23 56 18 Z", c.body, c, 2.6)}
      ${F("M22 78 C20 88 11 88 11 97 Q12 105 26 105.4 H74 Q82 106 88 100.6 Q93 105 99 105 Q109 104.6 109 96 C109 88 99 86 96 76 C92 92 78 97 60 97 C40 97 26 92 22 78 Z", c.shade)}
      ${F("M33 58 C35 44 43 36 54 33 Q59 33 57 37 C48 40 42 48 40 58 Q36 64 33 58 Z", "#ffffff", 0.6)}<circle cx="38" cy="68" r="2.4" fill="#fff" opacity=".6"/>
      ${F("M60 20 Q63 16 66 18.6 Q65 21 61.6 22.6 Z", "#ffffff", 0.6)}
      <circle cx="76" cy="46" r="4.4" fill="${tint(c.body, 0.45)}"/><circle cx="82" cy="54" r="2.6" fill="${tint(c.body, 0.45)}"/><circle cx="29" cy="92" r="3.4" fill="${tint(c.body, 0.3)}"/><circle cx="88" cy="91" r="4" fill="${tint(c.body, 0.3)}"/>
    </g>
    <g class="head-tilt">
      <g class="blink">${[46, 74].map((x) => `<ellipse cx="${x}" cy="66" rx="6.6" ry="7.8" fill="${INK}"/><ellipse cx="${x}" cy="70" rx="4" ry="2.6" fill="${GLOW}"/><circle cx="${x - 2.2}" cy="62.6" r="2.5" fill="#fff"/>`).join("")}</g>
      <path d="M52 78 Q60 81.4 68 78 Q67.4 89 60 89 Q52.6 89 52 78 Z" fill="${INK}"/><path d="M55.4 85 Q60 82 64.6 85 Q62.6 88 60 88 Q57.4 88 55.4 85 Z" fill="#ff8d93"/>
      <ellipse cx="36.6" cy="77" rx="4.4" ry="2.8" fill="#ff8d93" opacity=".7"/><ellipse cx="83.4" cy="77" rx="4.4" ry="2.8" fill="#ff8d93" opacity=".7"/>
    </g>
    <g class="tail-wag">${ring("M-51 0 A51 11 0 0 0 51 0")}${led(98, 45, GLOW, 4)}${led(17, 44, WARN, 4)}</g>`;
  },
};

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

  // ── Owl bot — round sentry-owl: twin goggle lenses, ear-tuft antennae, folded plate wings, talon clamps (float)
  cyberowl: (c) => {
    const B = belly(c);
    return `
    ${floorShadow(60, 109, 22)}
    <g class="tail-wag">
      <path d="M34 62 Q24 48 30 40 Q40 44 44 58 Q40 74 33 82 Q28 72 34 62 Z" fill="${c.shade}" stroke="${c.line}" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M86 62 Q96 48 90 40 Q80 44 76 58 Q80 74 87 82 Q92 72 86 62 Z" fill="${c.shade}" stroke="${c.line}" stroke-width="2.8" stroke-linejoin="round"/>
    </g>
    <g class="breathe">
      <path d="M60 30 Q86 32 86 62 Q86 92 60 96 Q34 92 34 62 Q34 32 60 30 Z" fill="${c.body}" stroke="${c.line}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M60 60 Q76 62 74 82 Q68 92 60 92 Q52 92 46 82 Q44 62 60 60 Z" fill="${B}"/>
      <path d="M50 78 h20 M52 84 h16" stroke="${c.line}" stroke-width="1" opacity=".4"/>
      ${bolt(40, 50, c)}${bolt(80, 50, c)}
    </g>
    <g class="head-tilt">
      ${antenna(46, 34, 40, 20)}${antenna(74, 34, 80, 20)}
      <circle cx="49" cy="52" r="12" fill="${deepen(c.body, 0.1)}" stroke="${c.line}" stroke-width="2.6"/>
      <circle cx="71" cy="52" r="12" fill="${deepen(c.body, 0.1)}" stroke="${c.line}" stroke-width="2.6"/>
      ${reye(49, 52, 6.5)}${reye(71, 52, 6.5)}
      <path d="M55 60 L60 70 L65 60 Z" fill="#f2a03b" stroke="${c.line}" stroke-width="1.6" stroke-linejoin="round"/>
    </g>
    <path d="M50 96 l-3 8 m3 -8 l0 9 m0 -9 l3 8 M70 96 l-3 8 m3 -8 l0 9 m0 -9 l3 8" stroke="#f2a03b" stroke-width="2.2" stroke-linecap="round"/>`;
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

  // ── Servo Bot — cheerful boxy helper: trapezoid head + antenna, twin lenses, button chest, stub arms, rocker base
  servobot: (c) => {
    const B = belly(c);
    return `
    ${floorShadow(60, 109, 24)}
    <g class="tail-wag">
      ${tube("M40 76 Q28 78 26 88", c.body, c.line, 6)}
      ${tube("M80 76 Q92 78 94 88", c.body, c.line, 6)}
      <circle cx="26" cy="90" r="4.5" fill="${c.shade}" stroke="${c.line}" stroke-width="2.2"/>
      <circle cx="94" cy="90" r="4.5" fill="${c.shade}" stroke="${c.line}" stroke-width="2.2"/>
    </g>
    <g class="breathe">
      <path d="M38 104 Q38 72 60 72 Q82 72 82 104 Q60 110 38 104 Z" fill="${c.body}" stroke="${c.line}" stroke-width="3.2" stroke-linejoin="round"/>
      <rect x="47" y="82" width="26" height="20" rx="6" fill="${B}"/>
      ${led(53, 89, WARN, 2)}${led(67, 89, GLOW, 2)}
      <path d="M53 97 h14" stroke="${c.line}" stroke-width="1.4" opacity=".5"/>
      ${bolt(43, 78, c)}${bolt(77, 78, c)}
    </g>
    <g class="head-tilt">
      <rect x="52" y="60" width="16" height="18" rx="5" fill="${c.body}" stroke="${c.line}" stroke-width="3" stroke-linejoin="round"/>
      ${antenna(60, 40, 60, 22, GLOW)}
      <path d="M44 62 L48 38 L72 38 L76 62 Z" fill="${c.body}" stroke="${c.line}" stroke-width="3.2" stroke-linejoin="round"/>
      <rect x="49" y="44" width="22" height="12" rx="6" fill="${deepen(c.body, 0.1)}" stroke="${c.line}" stroke-width="1.8"/>
      ${reyes(55, 65, 50, 3.6)}
      ${bolt(49, 60, c)}${bolt(71, 60, c)}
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

  // ── Laser Hound — lean racing-hound bot in a full stretch: swept visor, long snout, deep chest, tucked waist, back-mounted emitter
  laserhound: (c) => {
    const B = belly(c), D = deepen(c.shade, 0.35);
    return `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${tube("M24 56 C14 52 10 42 13 32", c.shade, c.line, 4.4)}${led(13.4, 29, WARN, 2.4)}</g>
    <g class="breathe">
      ${S("M34 66 L20 84 L14 98 L9 104 L17 106 L25 90 L42 76 Z M76 74 L88 86 L101 93 L107 99 L111 93 L104 86 L92 79 L86 68 Z", D, c, 2.2)}
      ${S("M38 51 H56 L52 42 H42 Z", c.shade, c, 2)}
      ${S("M34 32 H58 L64 37 L58 43 H34 Z", D, c, 2)}${`<circle cx="59" cy="37.3" r="2.8" fill="${WARN}"/>`}
      ${S("M22 58 C26 49 38 48 50 49 C60 50 68 46 76 38 L92 48 C92 60 88 72 78 77 C68 80 60 72 50 70 L44 78 L34 94 L31 107 H22 L24 94 L28 80 C22 74 19 66 22 58 Z", c.body, c)}
      ${S("M72 74 C78 72 86 70 88 62 L84 84 L77 96 L77 107 H67 L69 94 L74 82 Z", c.body, c)}
      ${F("M86 60 C84 70 76 74 70 72 C62 68 56 66 50 65 C62 62 74 62 80 52 Z", B)}
      <circle cx="33" cy="64" r="6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.8"/><circle cx="33" cy="64" r="2" fill="${GLOW}"/>
      ${L("M46 54 L52 60 M54 54 L60 60", c.line, 1.5, 0.6)}
    </g>
    <g class="head-tilt">
      ${S("M76 28 L60 17 Q57 14 62 13 L84 17 Z", c.shade, c)}
      ${S("M74 42 C70 28 78 18 90 19 C96 20 98 24 101 28 L113 34 Q115 39 110 41 L95 45 C92 51 80 52 74 42 Z", c.body, c)}
      ${F("M112.5 36.5 Q112.6 39.4 109.6 39.8 L95 43.7 C90 48 83 47 79 43 C92 43 98 38 112.5 36.5 Z", B)}
      ${S("M78 26 L97 25 L102 31 L80 33 Z", INK, c, 1.6)}${F("M81 27.6 L96 26.8 L99 30 L82 31.2 Z", GLOW)}
      <circle cx="112" cy="35" r="2.6" fill="${INK}"/>
      ${L("M98 40.5 L107 38", INK, 1.4)}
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

  // ── Pixel Sprite — voxel critter: stepped blocky body, pixel antenna, square lit eyes, pixel grin, drifting bits
  pixelsprite: (c) => {
    const B = belly(c);
    const px = (x, y, col) => `<rect x="${x}" y="${y}" width="6" height="6" fill="${col}"/>`;
    return `
    ${floorShadow(60, 109, 24)}
    <g class="tail-wag">
      ${px(20, 44, GLOW)}${px(96, 52, WARN)}${px(26, 92, GLOW)}${px(92, 90, GLOW)}
    </g>
    <g class="breathe">
      <path d="M42 42 L48 42 L48 36 L54 36 L54 42 L66 42 L66 36 L72 36 L72 42 L84 42 L84 96 L36 96 L36 42 Z" fill="${c.body}" stroke="${c.line}" stroke-width="3.2" stroke-linejoin="round"/>
      <rect x="46" y="70" width="28" height="22" fill="${B}"/>
      ${led(60, 81, GLOW, 3)}
      <path d="M46 62 h28" stroke="${c.line}" stroke-width="1.1" opacity=".4"/>
      ${bolt(42, 48, c)}${bolt(78, 48, c)}
    </g>
    <g class="head-tilt">
      <rect x="49" y="50" width="9" height="9" fill="${GLOW}" stroke="${INK}" stroke-width="1.4"/>
      <rect x="62" y="50" width="9" height="9" fill="${GLOW}" stroke="${INK}" stroke-width="1.4"/>
      <rect x="51" y="52" width="3" height="3" fill="#fff"/><rect x="64" y="52" width="3" height="3" fill="#fff"/>
      <path d="M50 62 h4 v4 h4 v-4 h4 v4 h4 v-4 h4" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="square"/>
    </g>`;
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

  // ── Plasma Wisp — floating energy spirit: glowing flame hull, halo aura, inner core, wispy sparks, bright face
  plasmawisp: (c) => {
    const B = belly(c);
    return `
    ${floorShadow(60, 109, 18)}
    <g class="tail-wag">
      <circle cx="34" cy="46" r="3" fill="${GLOW}" opacity=".7"/>
      <circle cx="88" cy="52" r="2.4" fill="${GLOW}" opacity=".7"/>
      <circle cx="80" cy="34" r="2" fill="${WARN}" opacity=".7"/>
      <circle cx="42" cy="30" r="2" fill="${GLOW}" opacity=".6"/>
    </g>
    <g class="breathe">
      <ellipse cx="60" cy="68" rx="34" ry="34" fill="${GLOW}" opacity=".1"/>
      <path d="M60 26 Q74 44 78 62 Q82 84 60 100 Q38 84 42 62 Q46 44 60 26 Z" fill="${c.body}" stroke="${c.line}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M60 46 Q70 58 70 72 Q70 86 60 92 Q50 86 50 72 Q50 58 60 46 Z" fill="${B}"/>
      <path d="M60 54 Q66 62 66 72 Q66 82 60 86 Q54 82 54 72 Q54 62 60 54 Z" fill="${GLOW}" opacity=".5"/>
    </g>
    <g class="head-tilt">
      ${reyes(53, 67, 66, 4)}
      ${smile(60, 74, 3.6, INK)}
      <circle cx="47" cy="70" r="2.6" fill="${WARN}" opacity=".3"/><circle cx="73" cy="70" r="2.6" fill="${WARN}" opacity=".3"/>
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

  // ── Quantum Slime — glitchy digital blob: wobbly hull with chromatic glitch-shift, floating data bits, lit face (float)
  quantumslime: (c) => {
    const B = belly(c);
    return `
    ${floorShadow(60, 109, 28)}
    <g class="tail-wag">
      <rect x="24" y="48" width="6" height="6" fill="${GLOW}" opacity=".8"/>
      <rect x="90" y="44" width="6" height="6" fill="${WARN}" opacity=".8"/>
      <rect x="94" y="70" width="5" height="5" fill="${GLOW}" opacity=".7"/>
      <rect x="22" y="74" width="5" height="5" fill="${GLOW}" opacity=".7"/>
    </g>
    <g class="breathe">
      <path d="M28 66 Q28 40 60 40 Q92 40 92 66 Q92 92 86 98 Q80 92 74 98 Q68 92 62 98 Q56 92 50 98 Q44 92 38 98 Q32 92 34 98 Q26 92 28 66 Z" fill="${GLOW}" opacity=".3" transform="translate(-3 0)"/>
      <path d="M28 66 Q28 40 60 40 Q92 40 92 66 Q92 92 86 98 Q80 92 74 98 Q68 92 62 98 Q56 92 50 98 Q44 92 38 98 Q32 92 34 98 Q26 92 28 66 Z" fill="${WARN}" opacity=".3" transform="translate(3 0)"/>
      <path d="M28 66 Q28 40 60 40 Q92 40 92 66 Q92 92 86 98 Q80 92 74 98 Q68 92 62 98 Q56 92 50 98 Q44 92 38 98 Q32 92 34 98 Q26 92 28 66 Z" fill="${c.body}" stroke="${c.line}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M40 50 Q54 42 66 46 Q52 50 46 58 Z" fill="${HI}" opacity=".5"/>
      <rect x="44" y="60" width="7" height="4" fill="${GLOW}" opacity=".5"/><rect x="70" y="78" width="6" height="4" fill="${WARN}" opacity=".5"/>
    </g>
    <g class="head-tilt">
      ${reyes(51, 69, 68, 4.2)}
      <path d="M52 78 h4 v3 h5 v-3 h4 v3 h4" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="square"/>
      <circle cx="44" cy="72" r="2.6" fill="${GLOW}" opacity=".4"/><circle cx="76" cy="72" r="2.6" fill="${GLOW}" opacity=".4"/>
    </g>`;
  },
};

// pets-art/kaiju.js — hand-drawn SVG art for the KAIJU batch (giant-monster titans, the rare chase pets).
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint within 6..114.
// Every titan is an ORIGINAL design: a real animal, a machine or a force of nature grown huge. None may take the
// signature look of a film or game monster (no glowing maple-leaf spines, no city-ape, no floating-fist boulder).
// Colours come from the coat (body/shade/line); fixed accents only for horns, teeth, lightning, lava and machine lights.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, mirror, eyeInk } from "../pets-draw.js";

const GLOW = "#7fe3ff", FIRE = "#ff7a1a", FIRE2 = "#ffd24a", TOOTH = "#fff", HORN = "#f0dca6", MAW = "#7c2b38", TONGUE = "#ef8a8f";

// local shorthands: P = outlined shape, S = bare stroke, F = bare fill, D = dot, two = a part and its mirror twin,
// look = a glossy eye that gets a pale rim on dark coats, so it never sinks into the head
const P = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const S = (d, l, w = 1.8, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const D = (x, y, r, f, l, w = 1.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"${l ? ` stroke="${l}" stroke-width="${w}"` : ""}/>`;
const two = (m) => m + mirror(m);
const look = (c, x, y, r = 4) => (eyeInk(c) === INK ? "" : `<ellipse cx="${x}" cy="${y}" rx="${r + 1.5}" ry="${(r * 1.15 + 1.5).toFixed(1)}" fill="${tint(c.body, 0.78)}"/>`) + ceye(x, y, r);

export const ART_KAIJU = {
  // ── Rex Kaiju — tyrannosaur titan in profile: heavy open jaw, ivory nose horn, blunt ivory back studs, tiny arms ──
  rexkaiju: (c) => { const B = belly(c); return `
    ${floorShadow(58, 107, 30)}
    <g class="tail-wag">${P("M48 84 C36 99 13 96 8 76 C7 70 13 68 15 73 C20 83 30 80 42 62 Z", c.body, c.line)}</g>
    ${P("M64 84 C71 90 72 96 71 100 L80 101 C85 102 85 107 81 107 H63 C59 100 58 92 60 84 Z", c.shade, c.line)}
    <g class="breathe">
      ${P("M46 45 C37 43 33 38 33 33 C40 33 47 36 52 41 Z M36 58 C27 57 22 53 21 47 C29 46 36 49 41 52 Z M31 73 C23 72 18 68 16 62 C24 61 31 64 35 68 Z", HORN, c.line, 2)}
      ${P("M56 24 C42 34 29 56 31 78 C33 98 60 102 72 94 C84 84 86 62 80 48 Z", c.body, c.line)}
      ${F("M71 52 C75 66 74 82 62 95 C76 93 83 80 82 66 C81 58 79 53 76 50 Z", B)}
      ${S("M75 62 L82 61 M74 72 L82 71 M71 82 L79 81", c.line, 1.4, .45)}
      ${S("M36 66 C41 68 44 72 45 77 M41 56 C46 57 50 60 52 64", c.shade, 3)}
    </g>
    ${P("M40 76 C34 86 36 94 44 98 C42 101 42 104 43 107 H63 C68 107 67 101 62 100 L56 99 C64 94 66 82 60 74 C54 68 44 69 40 76 Z", c.body, c.line)}
    ${F("M47 107 q2 -5 4 0 M53 107 q2 -5 4 0 M59 107 q2 -5 4 0", HORN)}
    ${tube("M66 64 C72 70 79 70 83 66", c.body, c.line, 5)}${S("M83 66 l4 -1 M83 67 l3 3", HORN, 2)}
    <g class="head-tilt">
      ${P("M62 47 L101 51 C106 55 101 62 91 63 C80 65 69 62 63 56", c.body, c.line)}${S("M66 58 C74 62 86 62 97 58", B, 2.4)}
      ${F("M74 43 L105 42 L99 52 L82 52 Z", MAW)}${F("M82 52 C86 47 94 47 98 52 Z", TONGUE)}
      ${P("M90 25 C89 17 92 11 98 7 C101 13 102 20 101 27 Z", HORN, c.line, 2)}
      ${F("M84 43 l3 6 l3 -6 Z M91 43 l3 6 l3 -6 Z M98 43 l3 6 l3 -6 Z", TOOTH)}
      ${F("M50 34 L55 25 C60 15 70 11 79 14 C86 16 90 20 94 25 C105 24 114 30 113 39 C112 44 108 46 103 45 L78 47 C74 54 66 57 58 56 Z", c.body)}${S("M55 25 C60 15 70 11 79 14 C86 16 90 20 94 25 C105 24 114 30 113 39 C112 44 108 46 103 45 C94 46 86 44 78 47 C76 51 73 54 69 55", c.line, 2.4)}${S("M56 34 C59 38 60 43 58 48 M63 41 C65 45 65 48 63 52", c.shade, 3)}
      ${look(c, 74, 31, 4.8)}${S("M66 25 C71 21 78 21 82 26", c.line, 3)}${D(104, 34, 1.5, c.line)}
    </g>`; },

  // ── Turtle Titan — a walking mountain: tortoise with snow-capped peaks growing out of its scuted shell (side) ──
  turtletitan: (c) => { const B = belly(c), R = tint(c.shade, .3), SNOW = tint(c.body, .88); return `
    ${floorShadow(56, 107, 34)}
    ${P("M38 82 V102 C38 106 53 106 53 102 V82 Z M72 82 V102 C72 106 87 106 87 102 V80 Z", c.shade, c.line)}
    <g class="tail-wag">${P("M24 80 C14 82 9 88 7 95 C15 96 24 94 31 88 Z", c.body, c.line)}</g>
    <g class="head-tilt">
      ${P("M70 72 C78 60 84 54 93 52 C106 50 114 58 113 69 C113 78 106 82 98 82 C92 90 80 92 72 90 Z", c.body, c.line)}
      ${P("M106 57 C113 60 115 70 111 78 C107 78 103 75 102 71 C105 67 107 62 106 57 Z", HORN, c.line, 1.8)}
      ${S("M111 72 C105 75 99 75 94 72", c.line, 2)}${look(c, 96, 63, 4)}${S("M89 57 C93 53 99 53 102 56", c.line, 2.4)}
      ${S("M78 76 C82 80 82 84 80 87 M85 72 C89 77 89 82 87 85", c.shade, 2.2)}
    </g>
    ${P("M20 78 C18 90 18 98 18 102 C18 108 37 108 37 102 C37 97 40 91 42 84 Z M58 84 C58 92 57 98 57 102 C57 108 77 108 77 102 C77 96 80 90 81 80 Z", c.body, c.line)}
    ${S("M23 106 v-4 M28 106 v-4 M33 106 v-4 M62 106 v-4 M67 106 v-4 M72 106 v-4", HORN, 3)}
    <g class="breathe">
      ${P("M16 48 L27 20 L42 40 Z M62 38 L77 18 L88 52 Z", R, c.line)}${P("M34 40 L51 8 L69 38 Z", R, c.line)}
      ${F("M22 34 L27 21.5 L35 32 L30 31 L27 35 Z M70 28 L77 20 L81 32 L77 30 L74 34 Z M42 27 L51 10 L60.5 25 L55 23 L51 29 L47 24 Z", SNOW)}
      ${P("M10 76 C9 50 28 33 50 33 C74 33 90 52 90 74 C90 80 86 82 80 82 H20 C13 82 10 80 10 76 Z", c.shade, c.line)}
      ${P("M36 48 L50 42 L64 48 L66 62 L50 68 L34 62 Z", c.body, c.line, 2)}
      ${S("M36 48 L25 43 M64 48 L75 43 M34 62 L18 66 M66 62 L83 66 M50 68 V74", c.line, 2)}
      ${F("M40 49 L50 45 L59 49 C52 49 44 52 38 58 Z", tint(c.body, .45), .8)}
      ${P("M9 74 C24 78 74 78 91 72 C93 78 90 85 82 86 H20 C11 86 8 80 9 74 Z", B, c.line)}
      ${S("M26 77 V85 M42 78 V86 M58 78 V86 M74 77 V85", c.line, 1.6, .6)}
    </g>`; },

  // ── Moth Titan — giant moon moth: long-tailed hind wings, crescent marks, feather antennae, furry collar (front) ──
  mothtitan: (c) => { const B = belly(c), wing = `<g class="tail-wag">
      ${P("M56 56 C42 54 25 60 21 73 C19 84 29 87 31 94 C32 101 27 105 22 108 C35 113 46 105 45 93 C53 88 58 76 59 66 Z", c.shade, c.line)}
      ${P("M55 47 C46 26 26 12 7 15 C6 32 11 49 22 57 C34 64 48 63 57 60 Z", c.body, c.line)}
      ${F("M12 20 C28 20 44 32 51 46 C40 34 26 27 13 28 Z", tint(c.body, .4), .8)}
      ${S("M52 54 C42 46 30 42 16 42 M52 57 C42 54 32 53 23 54", c.line, 1.4, .5)}
      ${D(30, 43, 7.5, B, c.line, 1.8)}${F("M30 37 A6 6 0 1 0 35.5 45.5 A5 5 0 0 1 30 37 Z", c.line)}
      ${D(34, 76, 5, B, c.line, 1.6)}${D(34, 76, 2.2, c.line)}</g>`; return `
    ${two(wing)}
    <g class="breathe">
      ${P("M60 56 C50 58 49 70 51 80 C53 91 57 96 60 99 C63 96 67 91 69 80 C71 70 70 58 60 56 Z", c.body, c.line)}
      ${S("M51 74 Q60 79 69 74 M52 82 Q60 87 68 82 M55 90 Q60 93 65 90", c.shade, 2.6)}
      ${P("M60 40 L52 42 L48 47 L44 52 L47 57 L46 63 L52 64 L55 69 L60 67 L65 69 L68 64 L74 63 L73 57 L76 52 L72 47 L68 42 Z", B, c.line)}
    </g>
    <g class="head-tilt">
      ${two(S("M53 27 C48 18 42 13 33 11 M50 22 L41 24 M46.5 17.5 L36 19 M50 21 L51 12 M45 16 L45 9", c.line, 5) + S("M53 27 C48 18 42 13 33 11 M50 22 L41 24 M46.5 17.5 L36 19 M50 21 L51 12 M45 16 L45 9", B, 2))}
      ${P("M60 22 C48 22 43 30 44 39 C45 47 52 51 60 51 C68 51 75 47 76 39 C77 30 72 22 60 22 Z", c.body, c.line)}
      ${F("M60 25 C54 25 50 27 48 31 C56 29 64 29 72 31 C70 27 66 25 60 25 Z", tint(c.body, .4), .7)}
      ${look(c, 52, 38, 4.4)}${look(c, 68, 38, 4.4)}${S("M57 45 Q60 47.5 63 45", eyeInk(c), 1.8)}
    </g>`; },

  // ── Ape Titan — ram-horned silverback leaning on its knuckles, stone plates on the shoulders (front) ──
  apetitan: (c) => { const B = belly(c), SK = tint(c.body, .55), R = tint(c.shade, .25); return `
    ${floorShadow(60, 107, 34)}
    ${two(P("M42 78 C34 86 32 96 33 103 C34 107 53 107 54 103 L57 86 Z", c.shade, c.line) + S("M39 106 v-3 M45 106 v-3", c.line, 1.6))}
    <g class="breathe">${P("M60 34 C38 32 25 44 25 60 C25 78 38 94 60 94 C82 94 95 78 95 60 C95 44 82 32 60 34 Z", c.body, c.line)}
      ${F("M60 60 C52 56 40 57 39 66 C40 80 50 88 60 88 C70 88 80 80 81 66 C80 57 68 56 60 60 Z", B)}${S("M60 62 V82 M46 74 Q53 78 59 74 M61 74 Q67 78 74 74", c.line, 1.5, .4)}</g>
    ${two(P("M36 44 C18 44 9 60 9 78 C9 88 7 93 7 99 C7 108 29 109 31 101 C32 94 28 90 29 82 C30 75 37 70 41 62 Z", c.body, c.line)
      + S("M13 105 v-6 M19 107 v-7 M25 106 v-6", c.line, 1.8) + S("M14 74 C15 68 17 64 20 60", tint(c.body, .4), 2.4)
      + P("M20 60 L15 48 L23 37 L37 35 L43 46 L35 57 Z", R, c.line) + S("M23 37 L29 47 L43 46 M29 47 L20 60", c.line, 1.5, .6))}
    <g class="head-tilt">
      ${two(P("M44 26 C28 30 18 22 22 10 C24 7 28 8 28 11 C28 18 38 18 47 14 Z", HORN, c.line, 2) + S("M27 20 L24 23 M33 21 L32 26 M39 19 L40 24", c.line, 1.3, .55))}
      ${P("M60 8 C47 9 40 20 39 32 C35 46 45 59 60 59 C75 59 85 46 81 32 C80 20 73 9 60 8 Z", c.body, c.line)}
      ${P("M60 29 C54 22 43 25 45 35 C38 45 46 56 60 56 C74 56 82 45 75 35 C77 25 66 22 60 29 Z", SK, c.line, 1.6)}
      ${ceye(52, 34, 3.8)}${ceye(68, 34, 3.8)}${S("M44 28 C49 25 55 27 59 31 M76 28 C71 25 65 27 61 31", c.line, 3.2)}
      ${F("M55 43 q2.5 -3 4 0 q-2 2 -4 0 Z M65 43 q-2.5 -3 -4 0 q2 2 4 0 Z", c.line)}
      ${S("M49 49 Q60 53 71 49", INK, 2)}${F("M52 50 l2 -5 l2.5 5.8 Z M68 50 l-2 -5 l-2.5 5.8 Z", TOOTH)}
    </g>`; },

  // ── Squid Titan — colossal squid: arrow fins, scarred mantle, stern gold eyes, curling arms, two clubbed feelers ──
  squidtitan: (c) => { const B = belly(c); return `
    ${two(tube("M50 72 C36 74 14 72 13 46", c.shade, c.line, 5) + P("M13 50 C5 44 7 30 15 24 C22 32 21 44 13 50 Z", c.shade, c.line) + D(14, 34, 1.7, B) + D(14, 40, 1.9, B))}
    ${two(tube("M48 72 C44 84 24 78 18 90 C14 99 24 104 28 97", c.body, c.line, 7) + tube("M53 76 C52 90 38 90 36 100 C36 109 46 108 46 101", c.shade, c.line, 7))}
    ${tube("M57 78 C58 90 52 96 56 108", c.body, c.line, 7)}${tube("M64 78 C63 90 70 94 66 108", c.body, c.line, 7)}
    ${two(D(42, 80, 1.6, B) + D(34, 81.5, 1.6, B) + D(26, 83.5, 1.5, B) + D(56, 88, 1.5, B) + D(55, 96, 1.4, B))}
    <g class="breathe">
      ${two(P("M60 8 C42 9 25 22 21 39 C30 42 40 42 48 37 Z", c.shade, c.line) + S("M52 16 C42 20 34 27 28 36", c.line, 1.4, .5))}
      ${P("M60 7 C47 19 40 36 40 54 C40 70 47 80 60 80 C73 80 80 70 80 54 C80 36 73 19 60 7 Z", c.body, c.line)}
      ${F("M58 14 C49 25 45 38 45 50 C49 38 54 26 58 14 Z", tint(c.body, .55), .85)}
      ${S("M66 24 L72 34 M71 25 L67 34", c.shade, 2)}${D(60, 40, 2, c.shade)}${D(67, 44, 1.5, c.shade)}${D(54, 46, 1.5, c.shade)}
    </g>
    ${D(48.5, 60, 7.6, FIRE2, c.line, 2)}${D(71.5, 60, 7.6, FIRE2, c.line, 2)}${ceye(49.5, 60.5, 4.3)}${ceye(70.5, 60.5, 4.3)}
    ${S("M39 53 L55 57 M81 53 L65 57", c.line, 3.2)}${S("M55 72 Q60 75 65 72", eyeInk(c), 2)}`; },

  // ── Bat Kaiju — bat titan with scalloped wings spread wide, thumb claws, furry ruff, huge ears, two fangs (front) ──
  batkaiju: (c) => { const B = belly(c), wing = `<g class="tail-wag">
      ${P("M54 50 C44 40 30 30 16 22 C8 36 5 60 9 84 C15 74 23 73 28 82 C31 73 39 72 45 82 C48 76 53 74 58 78 Z", tint(c.shade, .14), c.line)}
      ${S("M16 22 C13 42 10 62 9 84 M16 22 C22 42 27 62 28 82 M16 22 C30 38 41 58 45 82", c.line, 1.8, .7)}
      ${tube("M56 54 C44 42 30 31 17 23", c.body, c.line, 4)}${P("M14 25 C9 21 9 15 13 11 C16 15 19 19 19 23 Z", HORN, c.line, 1.8)}</g>`; return `
    ${two(wing)}
    ${two(S("M51 90 C48 95 48 98 49 101 L44 106 M49 101 L50 108 M49 101 L55 106", c.line, 6.4) + S("M51 90 C48 95 48 98 49 101 L44 106 M49 101 L50 108 M49 101 L55 106", tint(c.body, .35), 2.8))}
    <g class="breathe">
      ${P("M60 46 C46 48 40 60 42 74 C44 88 52 96 60 97 C68 96 76 88 78 74 C80 60 74 48 60 46 Z", c.body, c.line)}
      ${F("M60 62 C52 63 49 70 50 77 C51 86 56 91 60 92 C64 91 69 86 70 77 C71 70 68 63 60 62 Z", B)}
      ${P("M42 58 L47 60 L47 66 L53 64 L56 70 L60 66 L64 70 L67 64 L73 66 L73 60 L78 58 L74 46 H46 Z", tint(c.body, .3), c.line, 2)}
    </g>
    <g class="head-tilt">
      ${two(P("M43 34 C34 26 32 16 34 7 C44 9 53 16 56 25 Z", c.body, c.line) + F("M44 28 C39 22 37 17 37.5 11.5 C44 14 49 19 51 24 Z", tint(c.body, .55)))}
      ${P("M60 19 C46 19 38 28 38 39 C38 51 48 58 60 58 C72 58 82 51 82 39 C82 28 74 19 60 19 Z", c.body, c.line)}
      ${F("M60 34 C54 28 43 30 42 39 C42 49 50 55 60 55 C70 55 78 49 78 39 C77 30 66 28 60 34 Z", B)}
      ${ceye(51, 39, 4.8)}${ceye(69, 39, 4.8)}${S("M43 32 L54 34 M77 32 L66 34", c.line, 2.8)}
      ${F("M60 47 C56 47 55 44 57 42 L60 44 L63 42 C65 44 64 47 60 47 Z", INK)}${S("M53 50 Q60 53 67 50", INK, 1.8)}${P("M54 51 l1.6 5 l2 -4.3 Z M66 51 l-1.6 5 l-2 -4.3 Z", TOOTH, INK, .8)}
    </g>`; },

  // ── Crab Titan — fortress crab: spiked rim, barnacles on the shell, one crusher claw bigger than the other (front) ──
  crabtitan: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 36)}
    ${two(tube("M34 80 L14 82 L8 98", c.shade, c.line, 5) + tube("M38 86 L22 92 L18 105", c.shade, c.line, 5) + tube("M46 90 L36 97 L34 107", c.shade, c.line, 5))}
    <g class="tail-wag">${tube("M28 68 C15 64 14 54 20 47", c.body, c.line, 8)}
      ${P("M23 52 C6 50 2 26 17 9 C19 18 22 24 27 27 C31 19 38 14 47 15 C50 34 42 53 23 52 Z", c.body, c.line)}${F("M22 47 C12 43 9 30 15 18 C16 28 20 38 30 44 Z", tint(c.body, .4), .7)}${F("M19 22 l5 2 l-3 3 Z M23 28 l4 0 l-2 4 Z M41 17 l-3 5 l-2 -3.5 Z M35 20.5 l-2 5 l-2.5 -2.5 Z", TOOTH)}</g>
    <g class="tail-wag">${tube("M92 68 C104 64 104 56 99 51", c.body, c.line, 7)}
      ${P("M97 55 C85 53 80 41 83 30 C88 31 92 34 94 38 C96 31 101 26 107 24 C115 37 111 56 97 55 Z", c.body, c.line)}${F("M98 51 C106 49 109 42 107 33 C104 41 99 46 92 47 Z", tint(c.body, .4), .7)}</g>
    ${two(tube("M51 56 C50 48 50 44 50 38", c.body, c.line, 4.5))}
    <g class="breathe">
      ${P("M20 60 L15 53 L26 53 L27 45 L36 48 L42 41 L49 45 H71 L78 41 L84 48 L93 45 L94 53 L105 53 L100 60 Z", HORN, c.line, 2)}
      ${P("M60 45 C36 44 18 54 17 68 C18 86 38 96 60 96 C82 96 102 86 103 68 C102 54 84 44 60 45 Z", c.body, c.line)}
      ${F("M30 86 C38 78 82 78 90 86 C82 92 72 94 60 94 C48 94 38 92 30 86 Z", B)}
      ${S("M30 58 C38 52 48 50 58 50", tint(c.body, .55), 3)}${S("M43 88 v4 M52 87 v6 M68 87 v6 M77 88 v4", c.line, 1.5, .4)}
      ${P("M82 60 l3 -7 h5 l4 7 Z M75 55 l2 -5 h4 l3 5 Z", tint(c.body, .75), c.line, 1.6)}
    </g>
    ${S("M50 71 Q60 80 70 71", eyeInk(c), 2.4)}${F("M53 73.5 l2 5 l2.4 -3 Z M67 73.5 l-2 5 l-2.4 -3 Z", TOOTH)}
    ${two(D(49.5, 34, 7.6, "#fff", c.line, 2.2))}${ceye(50.5, 34.5, 4.2)}${ceye(69.5, 34.5, 4.2)}${S("M41 27 L55 29 M79 27 L65 29", c.line, 3)}`; },

  // ── Serpent Kaiju — sea serpent coiled on itself, reared head with a spined fin-frill, fangs and forked tongue ──
  serpentkaiju: (c) => { const B = belly(c); return `
    ${floorShadow(60, 107, 36)}
    <g class="tail-wag">${P("M88 84 C98 80 102 70 98 58 C97 53 103 49 109 51 C107 56 110 60 113 64 C112 82 106 94 94 98 Z", c.body, c.line)}</g>
    <g class="breathe">
      ${P("M12 92 C12 80 32 76 60 76 C88 76 108 80 108 92 C108 104 86 108 60 108 C34 108 12 104 12 92 Z", c.body, c.line)}
      ${S("M22 97 C36 104 84 104 98 97", B, 5)}${S("M30 98 v5 M42 100 v5 M54 101 v5 M66 101 v5 M78 100 v5 M90 98 v5", c.line, 1.4, .4)}
      ${P("M24 78 C24 67 40 64 60 64 C80 64 96 67 96 78 C96 89 80 92 60 92 C40 92 24 89 24 78 Z", c.body, c.line)}
      ${S("M32 82 C42 88 78 88 88 82", B, 4.5)}${S("M42 84 v4 M54 85.5 v4 M66 85.5 v4 M78 84 v4", c.line, 1.4, .4)}
      ${P("M42 78 C34 62 48 52 46 40 H74 C78 54 66 60 78 78 C70 83 50 83 42 78 Z", c.body, c.line)}
      ${F("M51 80 C46 66 56 56 53 46 H67 C70 56 60 64 69 80 C64 82 56 82 51 80 Z", B)}${S("M54 56 H67 M52 64 H64 M51 72 H66", c.line, 1.5, .45)}
    </g>
    <g class="head-tilt">
      ${two(`<g class="tail-wag">${P("M46 22 L26 8 C27 14 25 18 18 20 C23 25 23 30 17 35 C24 37 27 41 25 48 C34 48 42 44 48 40 Z", c.shade, c.line)}${S("M44 26 L27 12 M43 30 L21 21 M43 34 L20 34.5 M45 38 L27 46", c.line, 1.5, .6)}</g>`)}
      ${P("M60 8 C46 8 38 17 40 28 C41 36 45 40 46 45 C48 52 72 52 74 45 C75 40 79 36 80 28 C82 17 74 8 60 8 Z", c.body, c.line)}
      ${P("M60 7 C56 12 56 19 60 25 C64 19 64 12 60 7 Z", c.shade, c.line, 1.8)}${F("M48 42 C52 38 68 38 72 42 C71 49 49 49 48 42 Z", B)}
      ${look(c, 49.5, 28, 4.6)}${look(c, 70.5, 28, 4.6)}${S("M41 21 L55 25 M79 21 L65 25", c.line, 3)}${D(57, 37, 1.1, c.line)}${D(63, 37, 1.1, c.line)}
      ${S("M60 45 V53 L57 56 M60 53 L63 56", "#e0564d", 2)}${S("M49 42 Q60 48 71 42", INK, 2)}${P("M52 43.5 l1.6 6 l2.4 -5 Z M68 43.5 l-1.6 6 l-2.4 -5 Z", TOOTH, INK, .8)}
    </g>`; },

  // ── Beetle Mech — rhinoceros-beetle machine in profile: riveted wing case, light vents, long forked horn, piston legs ──
  beetlemech: (c) => { const M = tint(c.body, .4), leg = (x, k, f, s) => tube(`M${x} 80 L${k} 86`, s, c.line, 6) + tube(`M${k} 86 L${f} 104 H${f + 5}`, s, c.line, 4.5) + D(k, 86, 3.6, M, c.line); return `
    ${floorShadow(58, 107, 34)}
    ${leg(38, 28, 20, c.shade)}${leg(62, 54, 50, c.shade)}${leg(88, 98, 100, c.shade)}
    <g class="head-tilt">
      ${P("M97 70 C104 52 106 36 96 22 C92 19 85 20 82 24 C82 16 86 10 93 9 C96 11 98 13 100 15 C103 12 107 10 112 11 C113 17 111 21 107 23 C116 42 114 60 107 74 Z", HORN, c.line)}
      ${P("M88 64 C98 59 111 63 112 74 C112 84 100 88 88 85 Z", c.shade, c.line)}
      ${P("M96 68 H106 C110 70 110 78 106 79 H96 Z", INK, c.line, 1.8)}<g class="blink">${D(104.4, 73.5, 3.2, GLOW)}${D(105.4, 72.5, 1.1, "#fff")}</g>
      ${S("M100 85 C101 88 104 90 107 89", c.line, 2.6)}
    </g>
    <g class="breathe">
      ${P("M72 46 C76 36 82 32 89 33 C87 39 89 43 93 49 Z", HORN, c.line, 2)}
      ${P("M70 46 C86 42 98 52 98 68 C98 78 94 84 86 85 H70 Z", c.body, c.line)}${F("M76 50 C86 49 92 56 93 64 C86 58 80 56 76 56 Z", M, .7)}
      ${P("M9 78 C7 52 27 34 52 34 C66 34 76 42 78 54 V85 H18 C12 85 9 82 9 78 Z", c.body, c.line)}
      ${P("M9 74 C24 79 60 79 78 73 V85 H18 C12 85 9 82 9 74 Z", c.shade, c.line, 2)}
      ${F("M20 58 C25 46 38 39 52 39 C42 43 32 50 27 60 Z", M, .8)}${S("M56 35 C62 46 63 62 60 76 M36 39 C37 52 36 64 33 77", c.line, 1.8, .7)}
      ${P("M41 52 h13 M41 58 h13 M41 64 h13", "none", INK, 5)}${S("M41 52 h13 M41 58 h13 M41 64 h13", GLOW, 2.4)}
      ${[[16, 71], [28, 73], [66, 70], [73, 66], [66, 50], [29, 49]].map(([x, y]) => D(x, y, 1.6, M, c.line, 1)).join("")}
    </g>
    ${leg(30, 20, 11, c.body)}${leg(54, 46, 40, c.body)}${leg(80, 86, 84, c.body)}`; },

  // ── Dino Mech — stegosaurus machine in profile: light-panel back plates, riveted hull, joint discs, tail spikes ──
  dinomech: (c) => { const M = tint(c.body, .45), plate = (x, y, h, w, a) => `<g transform="rotate(${a} ${x} ${y})">${P(`M${x - w * .5} ${y} L${x - w} ${y - h * .55} L${x} ${y - h} L${x + w} ${y - h * .55} L${x + w * .5} ${y} Z`, c.shade, c.line, 2.2)}${P(`M${x - w * .5} ${y - h * .5} L${x} ${y - h * .78} L${x + w * .5} ${y - h * .5} L${x} ${y - h * .25} Z`, GLOW, INK, 1.4)}</g>`,
    leg = (x, f, s) => P(`M${x - 9} 74 L${x + 9} 74 L${x + 7} 90 H${x - 7} Z`, s, c.line) + P(`M${f - 7} 90 H${f + 7} L${f + 9} 106 H${f - 9} Z`, s, c.line) + D(x, 90, 4, M, c.line); return `
    ${floorShadow(58, 107, 34)}
    ${leg(46, 46, c.shade)}${leg(84, 84, c.shade)}
    <g class="tail-wag">${P("M9 47 L6 30 L16 45 Z M18 52 L18 35 L26 50 Z", HORN, c.line, 2)}${P("M40 54 L24 50 L9 44 L7 52 L20 66 L36 78 Z", c.body, c.line)}${S("M20 50 L17 62 M30 53 L26 70", c.line, 1.8, .7)}</g>
    ${plate(28, 53, 19, 8, -32)}${plate(41, 43, 25, 10, -16)}${plate(58, 38, 29, 12, 0)}${plate(75, 43, 24, 10, 18)}
    <g class="breathe">
      ${P("M22 66 L32 48 L48 38 L68 37 L84 46 L92 62 L88 80 L70 86 H36 L24 78 Z", c.body, c.line)}
      ${P("M24 78 L36 72 H78 L89 78 L70 86 H36 Z", M, c.line, 2)}${S("M46 40 L43 72 M70 38 L73 72", c.line, 1.8, .6)}
      ${F("M34 52 L48 43 H64 L46 48 L36 60 Z", M, .7)}${D(58, 58, 7, INK, c.line, 2)}${D(58, 58, 4.4, GLOW)}${D(56.6, 56.6, 1.5, "#fff")}
      ${[[34, 66], [50, 68], [66, 68], [80, 66], [80, 52]].map(([x, y]) => D(x, y, 1.7, M, c.line, 1)).join("")}
    </g>
    ${leg(34, 32, c.body)}${leg(72, 74, c.body)}
    <g class="head-tilt">
      ${P("M80 52 L94 50 L100 64 L94 78 L82 74 Z", c.shade, c.line)}
      ${P("M93 74 L112 77 L108 86 H94 L88 80 Z", c.shade, c.line)}${P("M88 58 L101 53 L110 62 L114 74 L111 79 H92 L86 70 Z", c.body, c.line)}
      ${P("M93 62 L103 60 L107 69 H94 Z", INK, c.line, 1.6)}<g class="blink">${D(100, 65.4, 2.9, GLOW)}${D(101, 64.4, 1, "#fff")}</g>${F("M97 79 l2 3.5 l2 -3.5 Z M103 79 l2 3.5 l2 -3.5 Z", TOOTH)}
    </g>`; },

  // ── Golem Titan — carved stone guardian with long boulder arms to the ground, a glowing chest rune, moss on its shoulder ──
  golemtitan: (c) => { const L = tint(c.body, .32), MOSS = "#86b35a"; return `
    ${floorShadow(60, 107, 36)}
    ${two(P("M40 78 L58 80 L57 96 L59 106 H36 L34 98 L38 90 Z", c.shade, c.line) + S("M36 98 L48 96 L57 98", c.line, 1.5, .5))}
    <g class="breathe">${P("M34 38 L50 32 H70 L86 38 L93 58 L82 82 L66 87 H54 L38 82 L27 58 Z", c.body, c.line)}
      ${F("M36 41 L50 35 H66 L46 44 L34 60 L30 57 Z", L, .8)}${S("M38 82 L46 74 L42 66 M82 82 L77 72 M86 60 L79 56", c.line, 1.7, .55)}
      ${P("M60 48 L71 60 L60 74 L49 60 Z", INK, c.line, 1.8)}${S("M60 52.5 V69.5 M54 60 L60 54 L66 60 M54.5 64.5 L60 59.5 L65.5 64.5", GLOW, 2.2)}</g>
    ${two(P("M36 34 L22 34 L12 45 L15 60 L28 64 L38 52 Z", c.body, c.line) + F("M23 37 L33 37 L20 46 L16 47 Z", L, .8)
      + P("M13 60 L28 62 L34 76 L31 92 L23 98 L10 95 L6 80 L8 67 Z", c.body, c.line) + F("M13 64 L22 65 L13 76 L10 78 Z", L, .8)
      + P("M9 92 L20 92 L31 90 L33 100 L27 107 H12 L6 101 Z", c.shade, c.line) + S("M15 99 V106 M22 99 V106", c.line, 1.8))}
    ${P("M78 34 C84 30 98 32 105 41 C106 46 101 47 100 44 C98 49 94 48 93 43 C90 47 86 44 86 41 C82 43 78 39 78 34 Z", MOSS, c.line, 2)}
    <g class="head-tilt">
      ${P("M46 14 L57 9 L70 11 L78 22 L76 38 L66 46 H54 L44 38 L42 24 Z", c.body, c.line)}${F("M48 17 L57 12 H66 L52 20 L46 28 Z", L, .8)}
      ${P("M42 25 L58 28 H62 L78 25 L77 32 L62 35 H58 L43 32 Z", c.shade, c.line, 1.8)}
      <g class="blink">${D(51, 32, 5, INK)}${D(69, 32, 5, INK)}${D(51, 32, 3.3, GLOW)}${D(69, 32, 3.3, GLOW)}${D(50, 31, 1.2, "#fff")}${D(68, 31, 1.2, "#fff")}</g>
      ${S("M53 40 L58 42 H62 L67 40", c.line, 2.2)}
      ${P("M46 15 C48 9 56 7 64 9 C62 14 58 13 56 11.6 C54 16 48 18 46 15 Z", MOSS, c.line, 1.8)}
    </g>`; },

  // ── Wyrm Kaiju — burrowing wyrm looping out of the earth, ringed hide, ridged digging horn on its snout ──
  wyrmkaiju: (c) => { const B = belly(c), E1 = "#8a674a", E2 = "#5f452f"; return `
    ${floorShadow(58, 108, 36)}
    ${P("M10 100 C16 92 24 90 34 92 C46 89 54 94 58 100 Z M80 100 C86 92 98 91 110 100 Z", E2, E2, 2)}
    <g class="tail-wag">${P("M85 102 C85 94 90 86 103 78 C107 86 108 94 106 102 Z", c.body, c.line)}${S("M88 94 Q97 98 106.5 93 M94 86 Q100 89 105 85", c.shade, 2.6)}</g>
    <g class="breathe">
      ${P("M20 82 L7 76 L20 68 Z M20 62 L8 51 L23 47 Z M25 43 L18 29 L33 32 Z M36 30 L34 14 L48 24 Z", HORN, c.line, 2)}
      ${P("M20 102 C16 72 17 44 36 27 C52 14 80 16 90 36 L66 58 C62 48 54 48 51 58 C47 70 49 86 52 102 Z", c.body, c.line)}
      ${F("M41 101 C39 80 39 64 44 53 C49 43 60 40 68 50 L65 56 C61 49 55 49 51.5 59 C47.5 71 49 86 50.5 101 Z", B)}
      ${S("M19 87 Q34 95 49 87 M18.6 71 Q34 77 48 70 M21 55 Q37 57 50 59 M29 37 Q42 42 54 50", c.line, 2, .6)}
      ${S("M25 64 C26 52 29 44 34 38", tint(c.body, .55), 3)}
    </g>
    <g class="head-tilt">
      ${P("M66 60 C72 72 90 78 104 71 C108 76 102 84 91 85 C75 86 62 78 60 66 Z", B, c.line)}${F("M66 58 L110 60 L103 73 C90 78 74 72 66 58 Z", "#7c2b38")}${F("M78 72 C84 65 96 65 101 72 C93 76 84 75 78 72 Z", TONGUE)}
      ${P("M58 34 C48 28 43 18 46 8 C58 10 68 17 73 27 Z", HORN, c.line, 2)}${S("M51 22 C56 21 60 19 62 16 M55 29 C60 28 65 25 68 21", c.line, 1.5, .7)}
      ${F("M72 63 l3 6 l3 -6 Z M81 64 l3 6 l3 -6 Z M90 64 l3 6 l3 -6 Z M99 63 l3 6 l3 -6 Z", TOOTH)}
      ${P("M56 50 C54 34 66 24 80 26 C90 27 95 33 100 39 C110 41 115 48 113 56 C112 63 106 65 99 64 C88 66 78 64 70 61 C66 66 58 64 56 50 Z", c.body, c.line)}
      ${S("M63 38 C67 42 69 47 68 53 M60 47 C62 50 63 54 62 58", c.shade, 2.6)}${look(c, 84, 43, 5)}${S("M75 38 C79 32 87 32 92 38", c.line, 3)}${D(107, 48, 1.6, c.line)}${S("M96 54 C99 56 103 57 107 56", c.shade, 2)}
    </g>
    ${P("M8 106 C10 99 18 99 22 101 C26 95 36 96 40 101 C46 96 58 99 60 106 Z M78 106 C80 99 88 98 92 102 C98 97 110 99 112 106 Z", E1, E2, 2)}${D(24, 104, 1.3, E2)}${D(46, 103, 1.6, E2)}${D(99, 103.4, 1.4, E2)}`; },

  // ── Spider Titan — bulky spider facing you: high-kneed banded legs, starred abdomen behind, six eyes, small fangs ──
  spidertitan: (c) => { const B = belly(c), K = tint(c.body, .45), leg = (a, k, f, s) => tube(`M${a} L${k} L${f}`, s, c.line, 6) + D(...k.split(" "), 3.6, K, c.line, 1.6); return `
    ${floorShadow(60, 107, 38)}
    ${two(leg("46 66", "26 34", "12 62", c.shade) + leg("44 72", "19 56", "11.5 88", c.shade))}
    <g class="breathe">${P("M60 10 C38 10 27 26 28 44 C29 62 42 74 60 74 C78 74 91 62 92 44 C93 26 82 10 60 10 Z", c.body, c.line)}
      ${F("M60 15 L65 26 L77 24 L71 34 L79 43 L67 43 L60 54 L53 43 L41 43 L49 34 L43 24 L55 26 Z", B)}${F("M60 25 L64 34 L60 44 L56 34 Z", c.shade)}
      ${S("M34 34 C36 26 40 20 46 17", tint(c.body, .5), 3)}</g>
    ${two(leg("44 80", "23 77", "17 104", c.body) + leg("49 88", "37 87", "36 106", c.body))}
    <g class="head-tilt">
      ${P("M60 52 C44 52 36 62 37 76 C38 90 48 97 60 97 C72 97 82 90 83 76 C84 62 76 52 60 52 Z", c.body, c.line)}
      ${F("M60 82 C50 80 44 84 43 87 C47 93 53 95 60 95 C67 95 73 93 77 87 C76 84 70 80 60 82 Z", B)}
      ${look(c, 51.5, 73, 5.2)}${look(c, 68.5, 73, 5.2)}${look(c, 45.5, 61.5, 2.3)}${look(c, 74.5, 61.5, 2.3)}${look(c, 55, 58.5, 2)}${look(c, 65, 58.5, 2)}
      ${S("M43 66.5 L56 68 M77 66.5 L64 68", c.line, 2.6)}
      ${S("M53 86 Q60 90 67 86", INK, 2)}${P("M54.4 87 C54 91 55 94 57 96 C59 93 59 91 58.6 88.4 Z M65.6 87 C66 91 65 94 63 96 C61 93 61 91 61.4 88.4 Z", TOOTH, INK, 1)}
    </g>`; },

  // ── Scorpion Mech — plated scorpion machine: segmented tail arching overhead to a glowing lamp-sting, big grippers ──
  scorpionmech: (c) => { const M = tint(c.body, .45), seg = (x, y, r, a) => `<g transform="rotate(${a} ${x} ${y})">${P(`M${x - r} ${y + r * .7} L${x - r * .8} ${y - r * .7} H${x + r * .8} L${x + r} ${y + r * .7} Z`, c.body, c.line, 2.2)}${S(`M${x - r * .5} ${y} H${x + r * .5}`, M, 2)}</g>`; return `
    ${floorShadow(60, 107, 36)}
    ${two(tube("M42 82 L22 80 L14 98", c.shade, c.line, 4.5) + tube("M46 88 L30 90 L26 105", c.shade, c.line, 4.5) + D(22, 80, 3, M, c.line) + D(30, 90, 3, M, c.line))}
    <g class="tail-wag">${seg(58, 56, 13, 0)}${seg(56, 43, 12, -4)}${seg(57, 31, 11, 14)}${seg(64, 21, 10, 50)}${seg(76, 17, 9, 88)}
      ${P("M82 11 C92 9 100 15 100 25 C100 32 96 38 91 43 C90 36 87 32 83 29 C79 24 79 16 82 11 Z", c.shade, c.line)}${D(90, 21, 5.4, INK)}${D(90, 21, 3.8, GLOW)}${D(88.8, 19.8, 1.3, "#fff")}</g>
    ${two(`<g class="tail-wag">${tube("M40 74 C28 72 22 66 22 58", c.body, c.line, 7)}${D(25, 68, 4.2, M, c.line)}
      ${P("M22 62 C8 60 4 44 10 30 L18 38 L21 46 L27 38 L36 32 C41 46 36 62 22 62 Z", c.body, c.line)}${F("M12 38 L17 46 L20 54 C13 52 10 46 12 38 Z", M, .8)}${S("M27 55 l4 -8", c.line, 1.6, .6)}</g>`)}
    <g class="breathe">
      ${P("M42 62 L78 62 L88 76 L82 94 L68 101 H52 L38 94 L32 76 Z", c.body, c.line)}${P("M44 64 H76 L82 72 H38 Z", c.shade, c.line, 2)}
      ${P("M40 75 H80 L76 87 H44 Z", INK, c.line, 2)}<g class="blink">${D(51, 81, 4, GLOW)}${D(69, 81, 4, GLOW)}${D(49.8, 79.8, 1.4, "#fff")}${D(67.8, 79.8, 1.4, "#fff")}</g>
      ${S("M54 92 L58 95 H62 L66 92", c.line, 2.4)}${D(42, 91, 1.6, M, c.line, 1)}${D(78, 91, 1.6, M, c.line, 1)}${S("M52 68 h16", M, 2)}
    </g>`; },

  // ── Bird Titan — thunderbird with raised stepped wings, a lightning streak in each, hooked beak, crest, talons ──
  birdtitan: (c) => { const B = belly(c), wing = `<g class="tail-wag">
      ${P("M54 50 C44 32 28 18 9 9 C6 18 8 26 13 31 C8 34 9 43 16 47 C12 51 15 60 23 62 C21 68 28 76 38 73 C44 79 52 76 56 70 Z", c.shade, c.line)}
      ${P("M55 50 C45 36 32 25 18 18 C20 28 25 34 30 37 C28 42 32 48 38 49 C38 55 44 61 54 60 Z", c.body, c.line, 2)}
      ${S("M13 31 L24 37 M16 47 L30 51 M23 62 L38 61", c.line, 1.6, .6)}${P("M20 22 L37 34 L34 41 L49 57 L27 42.5 L30 35.5 Z", FIRE2, c.line, 1.4)}</g>`; return `
    <g class="tail-wag">${P("M52 84 L42 103 L51 101 L54 109 L60 103 L66 109 L69 101 L78 103 L68 84 Z", c.shade, c.line)}${S("M56 88 L54 104 M64 88 L66 104", c.line, 1.5, .5)}</g>
    ${two(wing)}
    ${two(S("M52 88 C50 92 50 94 50 96", FIRE2, 4) + P("M50 95 L45 100 M50 95 L50 102 M50 95 L55 100", "none", FIRE2, 2.8))}
    <g class="breathe">${P("M60 40 C46 42 41 54 42 68 C43 82 51 92 60 94 C69 92 77 82 78 68 C79 54 74 42 60 40 Z", c.body, c.line)}
      ${F("M60 54 C51 55 48 62 49 70 C50 80 55 87 60 89 C65 87 70 80 71 70 C72 62 69 55 60 54 Z", B)}${S("M53 64 q3.5 4 7 0 q3.5 4 7 0 M54 72 q3 4 6 0 q3 4 6 0 M56 80 q2 3 4 0 q2 3 4 0", c.line, 1.5, .45)}</g>
    <g class="head-tilt">
      ${P("M48 22 L42 9 L53 15 L60 6 L67 15 L78 9 L72 22 Z", c.shade, c.line)}
      ${P("M60 14 C47 14 41 23 42 33 C40 38 42 43 45 45 L49 43 L53 49 L60 46 L67 49 L71 43 L75 45 C78 43 80 38 78 33 C79 23 73 14 60 14 Z", c.body, c.line)}
      ${F("M60 26 C54 20 45 22 45 31 C45 38 51 42 56 41 H64 C69 42 75 38 75 31 C75 22 66 20 60 26 Z", B)}
      ${ceye(51.5, 31, 4)}${ceye(68.5, 31, 4)}${S("M44 23.5 L56 28 M76 23.5 L64 28", c.line, 3)}
      ${P("M54 34 C56 30 64 30 66 34 C67 40 63 41 61 47 C60 42 54 41 54 34 Z", "#f2b53c", c.line, 1.8)}
    </g>`; },

  // ── Whale Kaiju — humpback titan rolling along: overlapping armour plates, pleated throat, long knobbled flipper ──
  whalekaiju: (c) => { const B = belly(c); return `
    <g class="tail-wag">${P("M32 76 C18 68 13 56 15 45 C8 43 6 35 7 27 C15 27 20 31 22 36 C27 30 33 28 40 30 C39 39 33 44 26 46 C27 53 32 57 42 56 Z", c.body, c.line)}${S("M21 38 C20 42 19 46 20 52", c.line, 1.6, .5)}</g>
    <g class="breathe">
      ${tube("M80 32 C80 25 77 21 72 18 M80 32 C80 25 83 21 88 18", "#dff4ff", "#8fc6e0", 3.4)}
      ${P("M30 66 C32 46 50 32 74 32 C98 32 114 46 113 64 C112 86 90 98 68 96 C48 95 30 84 30 66 Z", c.body, c.line)}
      ${F("M50 82 C70 78 94 76 111 66 C109 84 90 95 68 94 C58 93 50 88 44 82 Z", B)}
      ${S("M58 85 C76 84 94 80 108 73 M64 90 C80 89 94 85 104 79", c.line, 1.6, .45)}
      ${P("M26 60 C24 50 32 44 40 44 C46 50 46 58 42 64 C36 66 30 64 26 60 Z M38 50 C38 40 46 34 54 34 C60 41 59 50 55 55 C49 56 42 54 38 50 Z M52 42 C54 33 62 28 70 28 C75 35 74 43 70 47 C64 48 57 46 52 42 Z", c.shade, c.line)}
      ${S("M31 52 C34 50 36 49 39 49 M44 41 C47 39 49 38 52 38.6 M59 34 C62 32 65 31.6 68 32.4", tint(c.shade, .5), 2)}
      ${D(99, 45, 2.2, tint(c.body, .7), c.line, 1.3)}${D(104, 50, 1.7, tint(c.body, .7), c.line, 1.3)}${D(94, 41, 1.5, tint(c.body, .7), c.line, 1.3)}
    </g>
    ${S("M112 62 C100 70 90 71 80 66", c.line, 2.4)}${look(c, 85, 57, 4.4)}${S("M78 51 C82 47 88 47 91 50", c.line, 2.8)}
    <g class="tail-wag">${P("M66 76 C74 84 74 98 62 109 C58 110 57 107 58 104 C54 104 53 101 55 98 C50 97 50 93 53 90 C52 84 56 78 66 76 Z", c.shade, c.line)}${S("M63 84 C65 90 64 96 61 101", c.line, 1.5, .5)}</g>`; },

  // ── Sludge Titan — dripping ooze heaped up from its own puddle, big open grin, swallowed bone and can, bubbles ──
  sludgetitan: (c) => { const B = belly(c), L = tint(c.body, .45); return `
    ${P("M8 100 C8 93 22 91 32 92 H90 C104 91 113 95 112 101 C111 107 100 108 88 107 H28 C14 109 8 106 8 100 Z", c.shade, c.line)}
    ${two(`<g class="tail-wag">${P("M38 54 C24 50 13 56 9 68 C6 76 12 79 14 74 C14 83 20 84 21 76 C23 85 29 83 28 75 C31 69 36 70 42 74 Z", c.body, c.line)}</g>`)}
    <g class="breathe">
      ${P("M60 10 C52 9 50 17 46 21 C34 26 30 40 31 56 C32 74 26 84 21 92 C18 99 28 102 32 97 C35 106 46 106 48 98 C52 105 64 106 67 98 C71 107 82 105 84 97 C90 103 101 99 98 92 C91 84 88 74 89 56 C90 40 86 28 76 22 C71 19 68 11 60 10 Z", c.body, c.line)}
      ${F("M54 16 C46 24 38 30 37 46 C44 34 52 28 58 20 Z", L, .9)}
      ${F("M40 88 C41 80 44 78 45 86 C46 92 41 94 40 88 Z M76 82 C77 74 80 74 81 82 C82 88 77 89 76 82 Z", c.shade, .7)}
      ${D(76, 34, 4, L, c.line, 1.5)}${D(82, 43, 2.4, L, c.line, 1.3)}${D(40, 73, 2.6, L, c.line, 1.3)}
      <g transform="rotate(-24 62 86)">${P("M54 83 a2.8 2.8 0 1 1 3 -2 H68 a2.8 2.8 0 1 1 3 2 a2.8 2.8 0 1 1 -3 3.6 H57 a2.8 2.8 0 1 1 -3 -3.6 Z", "#f6efe0", c.line, 1.5)}</g>
    </g>
    ${P("M42 59 C50 63 70 63 78 59 C78 72 70 77 60 77 C50 77 42 72 42 59 Z", MAW, c.line)}${F("M48 71 C52 66 68 66 72 71 C68 75 52 75 48 71 Z", TONGUE)}${F("M46 60.6 l3 6 l3.6 -5 Z M74 60.6 l-3 6 l-3.6 -5 Z", TOOTH)}
    ${D(49, 45, 8, "#fff", c.line, 2)}${D(70, 46, 6.6, "#fff", c.line, 2)}${ceye(50.5, 46, 4.2)}${ceye(69, 47, 3.6)}${S("M39 36 C44 32 51 33 55 37 M64 38 C68 34 75 35 79 40", c.line, 3)}`; },

  // ── Rock Titan — four-legged boulder beast in profile: cracked slab hide, crystal clusters on its back, stone jaw ──
  rocktitan: (c) => { const L = tint(c.body, .4), X = tint(c.body, .72); return `
    ${floorShadow(58, 107, 36)}
    ${P("M36 78 L52 80 L51 104 L36 106 L32 94 Z M70 80 L88 76 L88 104 L72 106 L68 94 Z", c.shade, c.line)}
    <g class="tail-wag">${P("M24 60 L12 58 L6 68 L10 78 L20 76 L30 74 Z", c.shade, c.line)}${S("M12 58 L16 68 L10 78", c.line, 1.5, .6)}</g>
    ${P("M22 50 L14 30 L24 22 L34 42 Z M62 40 L70 18 L79 22 L78 44 Z", X, c.line)}${P("M32 44 L30 20 L42 8 L52 20 L52 40 Z M50 40 L56 26 L64 24 L66 40 Z", X, c.line)}
    ${S("M42 8 L41 24 L44 40 M30 20 L41 24 L52 20 M24 22 L25 34 M70 18 L71 34", c.line, 1.5, .55)}${F("M41 24 L52 20 V38 L44 40 Z M25 34 L24 24 L33 42 Z M71 32 L79 23 V43 L70 42 Z", c.body, .45)}
    <g class="breathe">
      ${P("M18 62 L26 44 L44 36 L66 36 L84 44 L92 62 L84 82 L62 88 L36 88 L22 80 Z", c.body, c.line)}
      ${F("M22 61 L28 47 L44 39 H62 L46 49 L34 53 Z", L, .85)}${F("M34 86 L50 78 L72 80 L84 74 L82 81 L62 87 H37 Z", c.shade, .8)}
      ${S("M46 50 L58 56 L54 68 L64 74 M58 56 L72 50 L76 40 M54 68 L42 70 L36 62", c.line, 1.8, .6)}
    </g>
    ${P("M20 76 L40 78 L41 94 L43 106 H18 L15 96 Z M56 82 L76 80 L78 94 L81 106 H56 L53 96 Z", c.body, c.line)}${F("M22 79 L32 80 L22 93 L18 94 Z M59 84 L68 83 L60 95 L56 95 Z", L, .7)}${S("M27 106 v-6 M35 106 v-6 M64 106 v-6 M72 106 v-6", c.line, 1.8)}
    <g class="head-tilt">
      ${P("M80 68 L110 72 L107 84 L94 89 L80 84 Z", c.shade, c.line)}${F("M94 73 l2.4 -5.4 l3 5.4 Z M102 73.6 l2.4 -5.4 l3 5.4 Z", TOOTH)}
      ${P("M72 50 L82 38 L98 38 L108 48 L114 60 L110 71 L92 72 L76 70 Z", c.body, c.line)}${F("M77 51 L84 41 H95 L85 49 L80 58 Z", L, .85)}
      ${P("M84 38 L82 26 L92 38 Z", X, c.line, 2)}${S("M102 72 L104 65", c.line, 1.5, .6)}${F("M95 72 l2 4.6 l2.4 -4.6 Z", TOOTH)}
      ${look(c, 94, 56, 4.4)}${S("M85 49 L100 51", c.line, 3.4)}${D(109, 60, 1.5, c.line)}
    </g>`; },

  // ── Storm Kaiju — living thundercloud: lightning-bolt horns, billowing arms, a funnel of wind for a tail ──
  stormkaiju: (c) => { const B = belly(c), D2 = deepen(c.shade, .15); return `
    <g class="tail-wag">
      ${P("M34 68 H86 C84 76 78 78 76 82 C75 88 69 89 68 93 C66 99 62 100 58 108 C56 111 50 110 51 106 C53 102 52 99 50 97 C46 95 48 91 46 88 C41 85 42 81 38 78 Z", c.shade, c.line)}
      ${S("M42 79 C52 84 66 84 74 80 M48 90 C54 93 62 92 67 89 M52 100 C55 101 59 101 61 99", tint(c.body, .5), 2.4)}</g>
    ${two(P("M44 32 L27 25 L32 20 L17 8 L38 14 L35 19 L52 25 Z", FIRE2, c.line, 2))}
    ${two(`<g class="tail-wag">${P("M36 58 C26 50 16 52 14 60 C6 61 5 72 12 74 C12 82 22 84 26 78 C34 80 40 74 40 68 Z", c.body, c.line)}${S("M18 66 C22 62 27 64 26 69", c.shade, 2.4)}</g>`)}
    <g class="breathe">
      ${P("M34 72 C24 72 20 62 26 54 C20 44 28 33 38 34 C40 22 54 18 62 24 C72 17 86 24 86 35 C96 36 101 46 95 54 C101 62 96 73 86 72 C82 80 72 81 67 76 C62 82 52 82 48 76 C43 80 36 78 34 72 Z", c.body, c.line)}
      ${F("M34 71 C26 70 23 63 28 56 C36 66 84 68 93 56 C97 63 94 70 85 70 C81 78 72 79 67 74 C62 80 52 80 48 74 C43 78 37 76 34 71 Z", c.shade, .75)}
      ${S("M40 40 C40 30 50 26 56 30", B, 3.4)}${S("M74 30 C79 29 82 32 82 36", B, 3)}
      ${P("M58 71 L49 85 L56 85 L52 97 L67 81 L60 81 L65 71 Z", FIRE2, c.line, 1.8)}
    </g>
    ${D(49, 50, 7, "#fff", c.line, 2)}${D(71, 50, 7, "#fff", c.line, 2)}${ceye(50.4, 50.6, 4.2)}${ceye(69.6, 50.6, 4.2)}${S("M39 42 L55 45 M81 42 L65 45", D2, 3.4)}
    ${P("M53 61 Q60 63 67 61 Q66 68.5 60 68.5 Q54 68.5 53 61 Z", MAW, c.line, 1.8)}`; },

  // ── Volcano Titan — a mountain that stood up: smoking lava crater, streams down its flanks, basalt arms and feet ──
  volcanotitan: (c) => { const L = tint(c.body, .3), K = deepen(c.shade, .25); return `
    ${floorShadow(60, 107, 34)}
    ${two(P("M40 86 L56 88 L55 106 H34 L32 98 Z", K, c.line) + S("M41 106 v-5 M48 106 v-5", FIRE, 2))}
    ${two(`<g class="tail-wag">${P("M34 56 L22 58 L12 70 L15 80 L26 82 L38 72 Z", c.body, c.line)}${P("M11 76 L26 77 L31 88 L26 98 L13 98 L6 88 Z", K, c.line)}${S("M14 92 v5 M20 92 v5 M16 80 L20 84 L18 88", FIRE, 2)}</g>`)}
    <g class="breathe">
      ${P("M46 24 C40 22 38 15 43 12 C44 6 53 5 56 10 C61 5 71 7 71 13 C78 13 79 22 72 24 L70 32 H50 Z", "#c9cdd6", c.line, 2)}${S("M48 16 C51 13 55 14 56 17 M64 14 C67 13 69 15 68 18", "#8d94a3", 1.8)}
      ${P("M42 28 L78 28 L86 48 L94 66 L98 86 L90 95 H30 L22 86 L26 66 L34 48 Z", c.body, c.line)}
      ${F("M44 34 L54 36 L42 54 L34 76 L27 84 L30 66 Z", L, .7)}${S("M30 84 L38 80 M88 72 L82 78 L88 86", c.line, 1.7, .5)}
      ${P("M40 28 C44 22 76 22 80 28 C84 36 79 40 76 35 C74 45 67 46 66 38 C64 34 60 36 58 38 C57 49 48 48 48 38 C46 32 43 40 40 35 Z", FIRE, c.line, 2)}
      ${F("M45 27.6 C50 24.6 70 24.6 75 27.6 C70 31 50 31 45 27.6 Z", FIRE2)}${S("M52.6 36 V42 M71 34 V39", FIRE2, 2.4)}
      ${S("M60 95 L56 88 L62 83 M40 95 L44 88 L38 84 M80 95 L76 87", FIRE, 2.6)}
    </g>
    ${look(c, 48.5, 59, 4.8)}${look(c, 71.5, 59, 4.8)}${S("M39 51 L55 55 M81 51 L65 55", c.line, 3.6)}
    ${P("M47 70 C54 73 66 73 73 70 C72 79 66 82 60 82 C54 82 48 79 47 70 Z", K, c.line, 2)}${F("M51 77 C55 73.6 65 73.6 69 77 C66 80.6 54 80.6 51 77 Z", FIRE)}${F("M51 71.4 l2.4 4.4 l2.6 -3.6 Z M69 71.4 l-2.4 4.4 l-2.6 -3.6 Z", TOOTH)}`; },
};

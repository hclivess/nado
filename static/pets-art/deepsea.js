// pets-art/deepsea.js — BESPOKE hand-drawn SVG art for the DEEP SEA batch of NADO Pets.
// Each entry: slug -> (c) => "<svg inner markup string>" for <svg viewBox="0 0 120 120">.
// Coat: c.body (main fill), c.shade (fins/accent), c.line (outline). All aquatic => float:true, no floor shadow.
// Fish swim to the RIGHT; squid, octopus, blobfish, coffinfish and crab face the viewer. Tails, fins and lures are
// drawn before the body, so their roots stay tucked under it while they wag. Fixed accents only for lights, eyes, teeth.
import { INK, belly, tint, deepen, tube, mirror } from "../pets-draw.js";

const TOOTH = "#fff";    // teeth / fangs
const GLOW = "#7fe9ff";  // cold photophore light
const GOLD = "#ffd76a";  // warm lure light
const MAW = "#5b1f2e";   // inside of a mouth

const n1 = (v) => +v.toFixed(1);
// a filled shape, outlined when a line colour is given; and a plain stroke
const P = (d, f, s, w = 2.2) => `<path d="${d}" fill="${f}"${s ? ` stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"` : ""}/>`;
const L = (d, s, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${n1(o)}"` : ""}/>`;
// a fin: outlined membrane with soft rays
const fin = (c, d, rays = "", f = c.shade) => P(d, f, c.line, 2.1) + (rays ? L(rays, c.line, 1.2, .5) : "");
// a body: back from `s` to the snout `e`, underside home again; the pale belly shares the underside, the markings lie
// under the outline, so nothing pokes out of the silhouette
const body = (c, s, back, e, under, home, marks = "", f = belly(c)) =>
  P(`M${s} ${back} L${e} ${under}Z`, c.body) + P(`M${e} ${under} ${home}Z`, f) + marks + P(`M${s} ${back} L${e} ${under}Z`, "none", c.line, 2.5);
// a round fish eye: iris, pupil and catchlight blink together
const orb = (x, y, r, iris = "#fff", line = INK) => `<g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="${iris}" stroke="${line}" stroke-width="1.3"/><circle cx="${n1(x + r * .12)}" cy="${y}" r="${n1(r * .66)}" fill="${INK}"/><circle cx="${n1(x - r * .14)}" cy="${n1(y - r * .28)}" r="${n1(r * .25)}" fill="#fff"/></g>`;
const dots = (list, f, o = 1) => `<g fill="${f}"${o < 1 ? ` opacity="${n1(o)}"` : ""}>${list.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}</g>`;
const wag = (s) => `<g class="tail-wag">${s}</g>`;
const swim = (s) => `<g class="breathe">${s}</g>`;
// the same drawing a little smaller, to keep long snouts and tails inside the frame: scale, then shift
const fit = (k, dx, dy, s) => `<g transform="translate(${n1(60 - 60 * k + dx)} ${n1(60 - 60 * k + dy)}) scale(${k})">${s}</g>`;
// a living light: soft halo, bright bulb, hot spot
const lamp = (x, y, r, f = GLOW) => `<circle cx="${x}" cy="${y}" r="${n1(r * 1.9)}" fill="${f}" opacity=".3"/><circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/><circle cx="${n1(x - r * .3)}" cy="${n1(y - r * .3)}" r="${n1(r * .4)}" fill="#fff"/>`;
export const ART_DEEPSEA = {
  // Gulper Eel — a gigantic hanging pouch of a jaw under a small flat head, body thinning to a whip with a pink tail light
  gulpereel: (c) => `
    ${wag(`${L("M50 44 C36 36 20 38 14 54 C8 72 20 84 30 78 C38 72 32 62 24 66", c.line, 7.6)}${L("M50 44 C36 36 20 38 14 54 C8 72 20 84 30 78 C38 72 32 62 24 66", c.body, 3.6)}${lamp(24, 66, 3.4, "#ff9fc4")}`)}
    ${swim(`${P("M36 42 C46 30 58 28 70 26 C86 22 100 20 110 24 C114 26 113 31 109 32 L60 50 L104 62 C112 66 110 78 102 88 C92 100 72 104 58 94 C46 84 42 66 40 54 Z", c.body, c.line, 2.5)}
      ${P("M60 50 C66 42 88 36 109 31 C112 42 111 54 104 62 C90 74 68 70 60 50 Z", MAW, c.line, 2)}
      ${P("M60 50 C68 70 90 74 104 62 C112 66 110 78 102 88 C92 100 72 104 58 94 C46 84 44 66 46 54 C50 48 56 46 60 50 Z", tint(c.body, .35), c.line, 2.5)}
      ${L("M58 62 C60 76 66 88 78 95 M70 72 C74 82 80 88 90 92 M86 75 C89 81 94 84 102 84", c.line, 1.5, .5)}
      ${P("M107 33 l-1 4 l-2.6 -3 Z M100 35.4 l-1 4 l-2.8 -3 Z M92 38 l-1 4 l-2.8 -3 Z M84 41 l-1 3.6 l-2.6 -2.6 Z M76 44.4 l-1 3 l-2.4 -2.2 Z", TOOTH)}
      ${L("M48 38 C60 32 72 31 84 29", tint(c.body, .4), 2.2, .8)}${orb(98, 26.6, 4, "#fff", c.line)}`)}`,

  // Viperfish — sabre fangs too long for the mouth, a lure on a whip of a back ray, honeycomb flanks and belly lights
  viperfish: (c) => `
    ${fit(0.98, 1.1, 0, `
    ${wag(fin(c, "M21 62 C15 53 10 46 5 42 C8 52 9 57 9 63 C9 70 8 78 6 87 C13 82 18 75 23 67 Z", "M17 62 L9 50 M17 66 L10 78"))}
    ${wag(L("M54 50 C46 26 62 12 84 18", c.line, 2.8) + lamp(86, 19, 4.6, GOLD))}
    ${fin(c, "M28 56 C27 49 29 45 34 43 L38 53 Z")}${fin(c, "M32 73 C32 81 35 85 41 87 L46 74 Z")}
    ${swim(`${body(c, "17 63", "C30 56 44 50 58 49 C72 46 88 40 100 44 C106 46 109 49 110 52", "106 78", "C98 86 84 86 76 80 C58 80 32 74 17 63", "C40 70 62 72 78 72 L92 64",
      `${L("M34 60 l5 5 l5 -7 l5 8 l5 -9 l5 9 l5 -9 l5 8 M39 65 l0 5 M49 66 l0 6 M59 66 l0 6", c.line, 1.3, .5)}`)}
      ${P("M110 51 L82 60 C82 72 90 80 107 79 C104 70 106 60 110 51 Z", MAW, c.line, 2)}
      ${P("M108 52 C107 60 105 67 101 74 C100 66 101 59 103 54 Z M99 55 L95 69 L92.6 57.4 Z M90 58 L87.6 66 L85 60 Z", TOOTH, c.line, .8)}
      ${P("M106 80 C110 70 113 62 112 50 C107 58 103 68 101 79 Z M96 80 C99 73 99 69 98 63 C94 69 92 74 91 78 Z M87 77 L88 68 L83 73 Z", TOOTH, c.line, .8)}
      ${P("M82 60 C82 72 90 79 107 78 C110 80 109 85 104 87 C92 90 78 84 74 72 Z", c.body, c.line, 2.2)}
      ${[30, 39, 48, 57, 66].map((x, i) => lamp(x, n1(68.6 + i * 1.6), 1.5)).join("")}
      ${L("M74 52 C69 58 69 66 73 74", c.line, 1.8, .75)}${orb(92, 50, 5, "#d9f7ff", c.line)}`)}`)}`,

  // Dragonfish — ribbon of a body swelling into a fanged head, chin whisker with a glowing bulb, red searchlight under the eye
  dragonfish: (c) => { const D = "M14.6 30.1 C14.9 32.3 14.8 39.4 16.4 43.2 C18 47 21.4 50.7 24.2 52.9 C27 55.1 30.5 56.4 33.3 56.2 C36.1 56.1 37.5 54.4 41 52 C44.5 49.6 49.1 44.6 54.2 41.7 C59.4 38.8 68.9 35.7 71.9 34.5 L80.1 67.5 C77.7 67.6 70.6 66.9 65.8 68.3 C60.9 69.7 57.1 74.4 51 76 C44.8 77.6 35.2 79.9 28.7 77.8 C22.2 75.6 15.4 68.6 11.8 63.1 C8.3 57.6 7.6 50.3 7.6 44.8 C7.5 39.3 10.8 32.4 11.4 29.9 Z"; return `
    ${fit(0.97, 0.6, 0, `
    ${wag(P("M12 38 C4 32 4 22 7 12 C10 17 12 19 14 20 C16 17 20 13 25 11 C27 22 23 32 15 38 Z", c.shade, c.line, 2.1) + L("M12 32 L9 20 M14 32 L20 19", c.line, 1.2, .5))}
    ${fin(c, "M15 58 C7 62 5 72 8 82 C18 82 27 78 32 72 Z", "M20 64 L12 75 M26 68 L18 78")}${fin(c, "M20 50 C24 38 33 35 41 42 L42 60 L24 62 Z", "M28 50 L30 41 M35 51 L37 43")}
    ${wag(L("M88 76 C90 92 80 98 70 98", c.line, 2.6) + lamp(68, 98, 4.8))}
    ${swim(`${P(D, c.body)}${P("M12.2 29.9 C11.8 32.4 9.3 39.3 9.8 44.4 C10.2 49.5 11.6 55.9 14.9 60.5 C18.3 65.2 24.3 70.8 29.8 72.4 C35.4 74 43 71.8 48.5 70 C54 68.2 58 63.4 62.9 61.7 C67.8 59.9 75.5 59.6 78.1 59.2 L80.1 67.5 C77.7 67.6 70.6 66.9 65.8 68.3 C60.9 69.7 57.1 74.4 51 76 C44.8 77.6 35.2 79.9 28.7 77.8 C22.2 75.6 15.4 68.6 11.8 63.1 C8.3 57.6 7.6 50.3 7.6 44.8 C7.5 39.3 10.8 32.4 11.4 29.9 Z", tint(c.body, .5))}${P(D, "none", c.line, 2.5)}
      ${[[17, 63], [26, 71], [38, 74], [50, 71], [62, 66]].map(([x, y]) => lamp(x, y, 1.6)).join("")}
      ${P("M72 34 C86 28 104 32 113 44 L84 56 L111 66 C106 78 88 82 76 74 C66 66 64 42 72 34 Z", c.body, c.line, 2.5)}
      ${P("M112 44 L82 56 L111 66.5 C107 60 107 52 112 44 Z", MAW, c.line, 1.8)}
      ${P("M110 45 l-1 9 l-3.4 -7 Z M102 48 l-1 7.6 l-3.2 -6 Z M94 51.4 l-1.2 5 l-2.8 -3.4 Z M109 65.6 l-1.4 -9 l-3 7.2 Z M101 62.6 l-1.8 -6.6 l-2.6 4.8 Z M93.6 59.8 l-1.6 -3.6 l-2.2 2 Z", TOOTH)}
      ${P("M80 51 C84 48 90 47 94 48 C92 52 85 54 80 51 Z", "#ff5a4d", c.line, 1.4)}
      ${orb(88, 41, 5, "#fff", c.line)}`)}`)}`; },

  // Fangtooth — mostly head: armoured skull, underslung jaw with two huge fangs, small eye, stub of a tail
  fangtooth: (c) => { const D = c.line; return `
    ${wag(fin(c, "M24 58 C18 50 13 45 7 42 C9 50 11 56 11 62 C10 69 9 76 7 84 C14 80 20 74 25 67 Z", "M20 59 L12 49 M20 65 L12 76"))}
    ${fin(c, "M34 47 C32 33 37 24 46 20 C52 26 56 30 60 34 L60 42 Z", "M42 41 L42 28 M50 38 L49 28")}${fin(c, "M36 78 C35 88 39 95 46 97 L54 86 Z", "M43 83 l2 8")}
    ${swim(`${body(c, "19 62", "C28 50 42 36 60 28 C78 21 98 28 106 44", "110 82", "C102 98 82 102 66 97 C46 90 30 76 19 62", "C40 78 60 84 78 80",
      L("M30 58 q5 4 1 9 M38 52 q6 5 1 11 M42 68 q5 4 2 9 M47 46 q6 5 1 11 M52 62 q6 5 2 11", D, 1.6, .5))}
      ${P("M106 44 C94 46 82 52 76 62 C76 78 88 86 109 83 C106 70 106 56 106 44 Z", MAW, c.line, 2.2)}
      ${P("M104 46 L101 72 L95 49 Z M91 51 L89 66 L84.6 55 Z M81 58 L81 66 L77.6 62 Z", TOOTH, c.line, .9)}
      ${P("M107 84 C111 74 112 62 109 50 C104 60 100 72 99 84 Z M94 83 C95 75 95 70 93 65 C89 71 87 76 86 80 Z", TOOTH, c.line, .9)}
      ${P("M75 62 C75 78 88 86 109 82 C114 84 113 92 106 95 C90 101 70 92 66 72 Z", c.body, c.line, 2.4)}
      ${L("M60 34 C62 40 68 44 74 44 M58 48 C56 58 57 68 62 76 M84 32 q6 -1 10 3", D, 1.8, .6)}
      ${P("M58 74 C50 70 42 74 40 82 C48 87 56 85 61 81 Z", c.shade, c.line, 1.9)}
      ${orb(82, 42, 4.6, "#fff", c.line)}`)}`; },

  // Frilled Shark — eel of a shark looping back under itself, ruffled pink gill collars, wide jaw of rows of small teeth, fins far back by the tail
  frilledshark: (c) => { const G = "#e58a97", D = "M95.6 23.1C93.8 22.8 89.1 22.1 84.9 21.6C80.7 21.2 75.5 20.7 70.6 20.5C65.7 20.3 60.8 20 55.6 20.6C50.3 21.1 44.3 21.8 38.9 23.9C33.5 26 27.7 29.2 23.1 33.3C18.5 37.4 13.4 42.6 11.2 48.3C9 54 8.6 61.5 9.6 67.6C10.7 73.7 13.5 80.4 17.3 84.9C21.1 89.3 27.1 92.2 32.4 94.3C37.6 96.5 43.4 97.5 48.6 97.9C53.8 98.3 59.1 97.2 63.6 96.6C68.1 96 72 94.8 75.5 94.5C79.1 94.2 81.7 94.5 84.6 94.8C87.5 95.2 90 95.4 93 96.6C96 97.8 99.7 100.2 102.6 102C105.5 103.9 109 106.7 110.2 107.7 L111.8 106.3C110.9 104.9 109 100.9 106.9 97.7C104.8 94.6 102.1 90.2 99 87.4C96 84.6 92.5 82.8 88.7 81.2C85 79.5 80.8 78.2 76.5 77.5C72.1 76.8 67 77.2 62.8 76.9C58.6 76.7 54.9 76.8 51.4 76.1C47.9 75.4 44.2 73.8 41.8 72.7C39.3 71.5 37.7 70.6 36.7 69.1C35.8 67.7 36 65.7 36 64.2C36 62.6 35.9 61 36.8 59.7C37.7 58.3 39.2 57.3 41.3 56.1C43.3 54.8 46.3 52.9 49.1 52.1C51.8 51.3 54.5 51.3 57.9 51.2C61.3 51.1 65.4 51.3 69.4 51.5C73.5 51.6 78.5 51.9 82.4 52.1C86.2 52.3 90.7 52.8 92.4 52.9Z",
      frill = (x, h) => P(`M${x + 4} ${36 - h} q-9 2 -7 ${h * .4} q-6 ${h * .2} -2 ${h * .5} q-5 ${h * .3} 1 ${h * .5} q-1 ${h * .5} 7 ${h * .6} q-3 -${h * .5} 0 -${h} Z`, G, c.line, 1.9); return `
    ${fin(c, "M58 78 C60 68 68 62 78 63 C77 70 80 76 86 82 Z", "M66 77 L72 67")}${fin(c, "M58 92 C60 101 66 107 76 109 C78 102 79 97 78 90 Z", "M66 95 L72 105")}${fin(c, "M26 82 C24 92 28 101 36 106 C42 100 44 94 44 88 Z", "M32 90 L36 101")}
    ${wag(P("M84 84 C94 78 104 82 109 90 C113 97 114 104 112 109 C104 107 92 100 84 94 Z", c.shade, c.line, 2.1) + L("M94 87 L106 98", c.line, 1.3, .5))}
    ${fin(c, "M64 46 C60 56 62 66 70 73 C76 66 78 58 78 48 Z", "M70 52 L70 66")}
    ${swim(`${P(D, c.body)}${L("M66 50 C50 48 38 52 34 60 C32 68 38 76 52 80 C66 82 80 81 92 87", belly(c), 7)}
      ${L("M58 26 C44 25 30 32 20 43", tint(c.body, .4), 2.8, .8)}${L("M46 36 l-3 5 M36 42 l-4 4 M27 51 l-4 3", c.shade, 2.4)}${P(D, "none", c.line, 2.5)}
      ${P("M74 22 C88 15 104 20 113 33 L111 52 C102 62 84 61 74 54 Z", c.body, c.line, 2.5)}
      ${P("M78 54 C88 56 101 57 111 50 C104 61 88 62 78 54 Z", belly(c))}
      ${frill(60, 15)}${frill(68, 17)}${frill(76, 18.6)}
      ${P("M114 34 L90 41 C91 52 102 56 111.6 52 C113 46 114 40 114 34 Z", MAW, c.line, 2.1)}
      ${P("M111 36 l-1 4.6 l-2.4 -3.4 l-1.6 4.6 l-2.6 -3.2 l-1.6 4.4 l-2.4 -2.8 l-1.6 3.6 l-1.8 -2.2 Z M110 51.8 l-1 -4.4 l-2.4 3.8 l-1.8 -4 l-2 3.4 l-2.4 -4 l-1.2 2.6 Z", TOOTH)}
      ${orb(96, 31, 5.6, "#e9f58f", c.line)}${L("M89 25 Q95 21.6 102 25", c.line, 2)}<circle cx="108" cy="31" r="1.2" fill="${c.line}"/>`)}`; },

  // Vampire Squid — cloaked: webbed skirt with curling arm tips and soft inner spikes, ear fins, one huge blue eye each side
  vampiresquid: (c) => { const D = deepen(c.shade, .3), F = P("M40 34 C30 32 22 24 20 13 C32 12 44 18 48 28 Z", c.shade, c.line, 2.2) + L("M43 30 L29 19", c.line, 1.3, .5); return `
    ${wag(F + mirror(F))}
    ${swim(`${P("M30 56 C22 70 10 84 7 98 C13 95 16 96 18 102 C23 96 27 97 30 106 C35 99 40 100 44 110 C49 102 54 102 60 112 C66 102 71 102 76 110 C80 100 85 99 90 106 C93 97 97 96 102 102 C104 96 107 95 113 98 C110 84 98 70 90 56 Z", c.shade, c.line, 2.5)}
      ${P("M37 74 C31 84 25 92 19 99 C24 95 28 97 30.4 103 C35 98 40 99 44 107 C49 101 54 101 60 109 C66 101 71 101 76 107 C80 99 85 98 89.6 103 C92 97 96 95 101 99 C95 92 89 84 83 74 C70 82 50 82 37 74 Z", D)}
      ${L("M42 78 C38 88 34 94 31 102 M51 80 C49 90 47 98 45 105 M60 81 L60 108 M69 80 C71 90 73 98 75 105 M78 78 C82 88 86 94 89 102", c.body, 2.6)}
      ${L("M37 90 l4 2 M35 96 l4 2 M46 92 l4 1 M45 99 l4 1 M70 93 l4 -1 M71 100 l4 -1 M79 92 l4 -2 M81 98 l4 -2", tint(c.body, .6), 1.7)}
      ${P("M60 12 C80 12 92 28 93 48 C94 64 82 78 60 78 C38 78 26 64 27 48 C28 28 40 12 60 12 Z", c.body, c.line, 2.5)}
      ${P("M42 24 C48 18 56 16 62 17 C54 21 48 27 45 34 C41 33 40 28 42 24 Z", tint(c.body, .5), "", 0).replace("/>", ' opacity=".7"/>')}
      ${orb(43, 50, 11, "#8fdcff", c.line)}${orb(77, 50, 11, "#8fdcff", c.line)}
      ${L("M54 65 Q60 71 66 65", INK, 2.2)}${lamp(52, 29, 1.7)}${lamp(68, 29, 1.7)}${lamp(60, 24, 1.7)}`)}`; },

  // Dumbo Octopus — round head with two flapping elephant ears high on the sides, short webbed skirt of curled arms
  dumbooctopus: (c) => { const B = tint(c.body, .55), F = P("M34 48 C28 32 16 24 8 30 C4 42 12 58 34 62 Z", c.body, c.line, 2.4) + P("M31 50 C26 40 19 33 13 35 C12 44 18 52 31 57 Z", B); return `
    ${wag(F + mirror(F))}
    ${swim(`${P("M30 70 C22 78 14 84 11 92 C10 98 16 100 19 96 C20 101 27 103 30 98 C32 106 41 107 44 101 C47 109 56 110 60 103 C64 110 73 109 76 101 C79 107 88 106 90 98 C93 103 100 101 101 96 C104 100 110 98 109 92 C106 84 98 78 90 70 Z", c.shade, c.line, 2.4)}
      ${L("M40 80 C35 86 31 90 30 97 M50 83 C47 89 45 94 44 100 M60 84 L60 102 M70 83 C73 89 75 94 76 100 M80 80 C85 86 89 90 90 97", c.line, 1.6, .5)}
      ${P("M60 14 C82 14 94 32 94 52 C94 66 92 74 88 80 C74 88 46 88 32 80 C28 74 26 66 26 52 C26 32 38 14 60 14 Z", c.body, c.line, 2.5)}
      ${P("M40 28 C46 21 54 19 60 20 C52 24 46 30 43 38 C39 37 38 32 40 28 Z", B)}
      ${dots([[38, 68, 4.6], [82, 68, 4.6]], "#ffb3bd")}${dots([[72, 28, 1.8], [79, 35, 1.5], [70, 36, 1.4]], c.shade)}
      ${orb(45, 56, 6.6, INK, tint(c.body, .6))}${orb(75, 56, 6.6, INK, tint(c.body, .6))}${L("M55 67 Q60 73 65 67", INK, 2.2)}`)}`; },

  // Barreleye — clear glass canopy over the head with two glowing green barrel eyes gazing up through it, dark scaly body
  barreleye: (c) => `
    ${fit(0.98, 0.1, 0, `
    ${wag(fin(c, "M26 66 C18 57 12 51 6 48 C9 57 11 63 11 69 C11 77 9 84 6 92 C14 88 21 81 28 73 Z", "M22 66 L12 56 M22 72 L12 82"))}
    ${fin(c, "M36 56 C34 44 38 36 46 33 C50 38 54 42 58 48 Z", "M44 51 L45 40 M50 49 L49 42")}${fin(c, "M34 80 C33 90 37 96 44 98 L52 86 Z", "M41 85 l2 8")}
    ${swim(`${body(c, "20 69", "C30 56 46 48 62 48 L104 62", "113 73", "C106 86 90 93 70 92 C48 91 32 82 20 69", "C44 84 82 88 113 73",
      L("M34 63 q5 5 0 10 M43 57 q6 5 0 10.5 q6 5 0 10.5 M53 53 q6 5.5 0 11 q6 5.5 0 11", c.line, 1.6, .55))}
      ${P("M58 49 C60 30 74 20 90 22 C104 25 112 42 112 60 C112 66 113 70 113 73 C100 70 72 66 58 49 Z", "#bfefff", c.line, 2.3).replace("/>", ' fill-opacity=".4"/>')}
      ${P("M58 49 C72 66 98 70 113 73 C108 66 98 64 88 60 C76 56 66 52 58 49 Z", c.shade)}
      ${[[78, 44], [94, 48]].map(([x, y]) => `${P(`M${x - 7.4} ${y} L${x - 6} ${y + 15} C${x - 3} ${y + 18} ${x + 4} ${y + 18} ${x + 6} ${y + 15} L${x + 7.4} ${y} Z`, "#2f9e6a", INK, 1.8)}<g class="blink"><ellipse cx="${x}" cy="${y}" rx="7.6" ry="6.4" fill="#8df5a8" stroke="${INK}" stroke-width="1.8"/><ellipse cx="${x}" cy="${y - 1}" rx="4.2" ry="3.8" fill="${INK}"/><circle cx="${x - 1.6}" cy="${y - 2.6}" r="1.4" fill="#fff"/></g>`).join("")}
      ${L("M66 36 C70 29 76 26 83 26", "#fff", 2.8, .85)}${dots([[106, 68, 1.4]], c.line)}
      ${P("M112 73 C109 77 104 78 100 77 C103 80 109 80 112 77 Z", MAW, c.line, 1.8)}
      ${P("M76 76 C67 72 58 77 55 86 C64 91 74 88 80 82 Z", c.shade, c.line, 2)}`)}`)}`,

  // Blobfish — the famous glum face: a sagging mound of jelly with a big drooping nose, tiny eyes and a wide frown
  blobfish: (c) => { const B = tint(c.body, .4), F = fin(c, "M26 66 C14 64 7 72 8 86 C16 92 26 90 32 84 Z", "M25 74 L13 77 M26 80 L16 86"); return `
    ${wag(F + mirror(F))}
    ${swim(`${P("M60 16 C80 15 95 30 97 50 C99 60 108 72 106 86 C104 100 90 106 78 103 C72 108 50 108 42 103 C30 106 16 100 14 86 C12 72 21 60 23 50 C25 30 40 15 60 16 Z", c.body, c.line, 2.5)}
      ${P("M18 84 C20 96 32 101 43 98 C51 103 70 103 77 98 C88 101 100 96 102 84 C100 104 88 104 78 101 C70 106 50 106 42 101 C32 104 20 104 18 84 Z", c.shade)}
      ${P("M34 32 C40 23 50 20 58 21 C49 26 42 33 39 41 C34 41 32 36 34 32 Z", B)}
      ${P("M22 82 C32 68 46 78 60 77 C74 78 88 68 98 82 C94 91 86 90 81 84 C68 88 52 88 39 84 C34 90 26 91 22 82 Z", tint(c.body, .25), c.line, 2.1)}${L("M27 83 C40 74 80 74 93 83", MAW, 2.8)}
      ${P("M60 36 C68 36 70 46 73 54 C78 64 71 73 60 73 C49 73 42 64 47 54 C50 46 52 36 60 36 Z", B, c.line, 2.3)}
      ${L("M53 66 q2 -2 4 0 M63 66 q2 -2 4 0", c.line, 1.8)}
      ${orb(37, 50, 5.4, "#fff", c.line)}${orb(83, 50, 5.4, "#fff", c.line)}
      ${P("M29 48 C32 42 42 42 45 49 C40 47 34 46 29 48 Z", c.shade, c.line, 1.7)}${P("M91 48 C88 42 78 42 75 49 C80 47 86 46 91 48 Z", c.shade, c.line, 1.7)}
      ${L("M31 59 q5 3 10 0 M79 59 q5 3 10 0", c.line, 1.5, .55)}`)}`; },

  // Goblin Shark — flat blade of a snout over jaws that shoot forward out of the face, needle teeth, soft flabby body, long low tail
  goblinshark: (c) => `
    ${wag(fin(c, "M30 70 C24 56 18 42 7 30 C6 44 8 56 12 68 C11 78 14 88 23 92 C27 88 31 82 33 76 Z", "M23 60 L12 41 M20 72 L20 84", c.body))}
    ${fin(c, "M46 48 C46 32 52 20 64 14 C67 24 72 31 80 36 Z", "M54 42 L61 23 M62 38 L66 25")}${fin(c, "M30 62 C29 54 32 48 39 45 L46 54 Z")}
    ${fin(c, "M36 80 C36 90 41 97 49 100 L55 84 Z", "M42 84 L46 94")}
    ${swim(`${body(c, "19 71", "C32 58 46 42 68 36 C80 33 88 35 96 32 C103 29 109 27 114 27 C115 31 110 37 104 42", "103 43", "C98 47 93 52 89 60 C88 78 74 90 56 88 C42 87 30 80 19 71", "C40 80 62 80 76 72 C86 66 92 54 103 43")}
      ${P("M82 57 C90 54 100 54 108 57 C110.6 60 110 64 106 65 L89 67 L105 73 C109 76 108 80.6 102 81 C92 82 80 79 76 71 Z", "#e58a97", c.line, 2.3)}
      ${P("M106.6 65 L87 67 L105.6 73.4 C103 70.6 103.6 68 106.6 65 Z", MAW, c.line, 1.6)}
      ${P("M107.4 64 l-1.4 6 l-2.6 -5.4 Z M102 64.8 l-1.4 5.2 l-2.6 -4.8 Z M96.6 65.6 l-1.2 3.8 l-2.4 -3.4 Z M106 74 l-1.6 -5.4 l-2.8 4 Z M100 71.8 l-1.8 -4 l-2.2 2.6 Z", TOOTH)}
      ${L("M58 49 q-4 9 0 19 M64 48 q-4 10 0 20 M70 48 q-4 9 0 18", c.line, 1.8, .65)}${L("M92 37 C99 35.6 106 32 111 30 M40 57 C48 48 58 42 68 40", tint(c.body, .5), 2.4, .8)}
      ${P("M66 70 C60 80 52 92 38 104 C54 106 70 98 78 84 C80 77 74 71 66 70 Z", c.shade, c.line, 2.2)}${L("M68 78 C64 88 56 96 48 101", c.line, 1.3, .5)}
      ${orb(83, 46, 5.4, "#fff", c.line)}${L("M76 40.6 Q82 37.4 89 40", c.line, 2)}`)}`,

  // Lanternfish — small blunt-nosed fish with an enormous eye and strings of cold blue lights along cheek, flank and belly
  lanternfish: (c) => `
    ${wag(fin(c, "M28 58 C20 48 14 42 7 38 C10 47 12 54 12 61 C12 69 10 76 7 85 C15 80 22 74 29 66 Z", "M24 58 L13 46 M24 65 L13 77"))}
    ${fin(c, "M52 40 C50 28 54 20 63 17 C68 24 72 30 74 38 Z", "M59 36 l2 -12 M66 35 l-1 -9")}${P("M34 51 C31 45 32 41 37 39 C41 42 43 45 42 48 Z", c.shade, c.line, 1.9)}
    ${fin(c, "M36 74 C35 84 39 91 47 93 L55 82 Z", "M43 80 l3 8")}
    ${swim(`${body(c, "22 61", "C34 48 52 36 74 35 C94 34 109 46 111 60", "111 66", "C108 80 92 88 72 87 C50 86 34 74 22 61", "C48 78 84 82 111 66",
      L("M34 57 q5 5 0 10 M44 50 q6 5.5 0 11 M54 45 q6 5.5 0 11 q6 5.5 0 11", c.line, 1.5, .45))}
      ${[[34, 66.6], [43, 72.4], [53, 77], [64, 80], [75, 81]].map(([x, y]) => lamp(x, y, 2.3)).join("")}${[[40, 58], [52, 62], [64, 60], [66, 70]].map(([x, y]) => lamp(x, y, 1.8)).join("")}${lamp(107, 56, 1.9)}
      ${L("M76 40 C69 50 69 66 77 78", c.line, 1.8, .7)}
      ${L("M111 67 C104 74 94 75 85 71", c.line, 2.3)}${orb(92, 54, 11, "#dff3ff", c.line)}`)}`,

  // Hatchetfish — thin as a blade: deep silver hatchet of a chest on a stick of a tail, bulging eye aimed at the surface, light tubes along the edge
  hatchetfish: (c) => { const W = tint(c.body, .6), W2 = tint(c.body, .82), D = "M18 52 C32 45 42 31 62 25 C82 20 100 27 108 40 L112 49 C111 53 108 56 105 58 C108 78 96 101 74 107 C58 109 52 96 47 82 C42 68 32 61 18 59 Z"; return `
    ${wag(fin(c, "M25 55 C18 45 13 38 6 33 C10 42 12 48 12 55 C12 63 10 71 7 79 C15 74 21 66 26 58 Z", "M20 51 L11 41 M20 60 L11 71"))}
    ${fin(c, "M46 38 C46 24 52 14 62 10 C65 17 69 22 75 26 Z", "M54 33 L58 17 M62 28 L64 18")}${fin(c, "M30 58 C32 68 37 76 45 82 L50 68 Z", "M36 62 L42 74")}
    ${swim(`${P(D, c.body)}${P("M48 62 C58 54 80 52 104 59 C107 78 95 100 74 106 C59 107 53 95 48 82 C45 74 44 68 48 62 Z", W)}
      ${P("M84 57 C94 57 100 58 103 60 C105 76 94 95 78 102 C86 88 90 72 84 57 Z", W2)}
      ${L("M58 58 C57 72 60 86 67 97 M68 56 C68 72 71 84 77 92 M79 55 C80 67 83 77 88 83 M90 56 C91 63 93 69 97 73", c.shade, 1.7, .7)}
      ${L("M24 54 C38 48 52 44 66 43", c.line, 1.6, .5)}${L("M56 33 C66 27 78 25.6 86 27", tint(c.body, .5), 2.6, .8)}
      ${[[52, 84, -20], [57, 94, -30], [66, 101, -55], [77, 101.4, 65], [87, 95.6, 48], [95, 87, 35]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="2.7" ry="4.2" transform="rotate(${r} ${x} ${y})" fill="${GLOW}" stroke="${c.line}" stroke-width="1.3"/>`).join("")}${lamp(32, 56, 1.8)}${lamp(40, 60, 1.8)}
      ${P(D, "none", c.line, 2.5)}
      ${P("M112 49 C105 50 100 54 98 63 C101 67 106 65 107.4 60 C110 57 112 53 112 49 Z", MAW, c.line, 2)}${P("M112 50 C108 57 104 62 98 63 C98 69 104 69 108 63 C112 59 113 54 112 50 Z", W2, c.line, 1.9)}
      ${P("M76 64 C67 58 56 60 49 69 C58 74 70 74 77 69 Z", c.shade, c.line, 2)}${L("M71 66 L58 68", c.line, 1.2, .5)}
      <g class="blink"><circle cx="86" cy="39" r="12" fill="#e9f7a8" stroke="${c.line}" stroke-width="2.2"/><ellipse cx="88" cy="36" rx="7.6" ry="7.4" fill="${INK}"/><circle cx="85" cy="32.6" r="2.7" fill="#fff"/></g>
      <ellipse cx="92" cy="58" rx="3.6" ry="2.2" fill="#ff8fa0" opacity=".6"/>`)}`; },

  // Snipe Eel — a living ribbon in one big loop, fin fringe all along it, thinning to a thread; long needle jaws that bend apart at the tips
  snipeeel: (c) => { const S = "M44 44 C32 50 26 62 36 70 C48 78 68 72 80 80 C92 90 84 102 66 103 C48 103 34 98 20 104", A = tint(c.shade, .3); return `
    ${swim(`${P("M55.3 26.4C51.6 27.1 40 25.8 33.2 30.5C26.4 35.2 15.2 45.8 14.6 54.4C14 63 22.7 76.5 29.5 82.1C36.3 87.6 48.3 86.1 55.2 87.7C62.2 89.2 67.9 90.9 71.2 91.3C74.5 91.7 76.3 89.2 75.2 90.2C74.2 91.2 70.5 96.1 65 97.1C59.5 98 49 95.3 42 96C35 96.7 28.6 98.9 23.2 101.1C17.8 103.3 12 107.9 9.7 109.3 L10.3 110.7C12.7 110.1 19.5 107.7 24.8 106.9C30.1 106.1 35 105.3 42 106C49 106.7 58.5 112 67 110.9C75.5 109.9 89.8 106.2 92.8 99.8C95.7 93.4 90.1 78.6 84.8 72.7C79.5 66.8 67.8 66.1 60.8 64.3C53.7 62.5 46.1 63 42.5 61.9C38.9 60.8 38.7 59.3 39.4 57.6C40.1 55.9 43.2 53.5 46.8 51.5C50.3 49.5 58.4 46.6 60.7 45.6Z", A, c.line, 2.1)}
      ${P("M57.3 27.4C53.8 28.6 42.7 30.3 36.5 34.8C30.3 39.3 20.7 47.4 19.9 54.6C19.1 61.8 25.7 73.1 31.7 77.8C37.7 82.4 49.2 80.8 56 82.5C62.8 84.1 69.1 86.1 72.8 87.6C76.4 89 79.1 89.4 77.9 91.3C76.7 93.2 71.3 97.9 65.3 99.1C59.3 100.3 48.9 97.9 41.9 98.5C35 99.1 28.8 100.8 23.6 102.6C18.4 104.3 12.9 108 10.8 109.1 L11.2 110.1C13.4 109.3 19.3 106.5 24.4 105.4C29.5 104.4 35 103.2 42.1 103.5C49.1 103.7 59 108.1 66.7 106.9C74.3 105.8 85.7 101.8 88.1 96.7C90.5 91.6 85.9 81.3 81.2 76.4C76.6 71.6 66.8 69.5 60 67.5C53.2 65.5 44.3 65.9 40.3 64.2C36.3 62.6 35.3 59.9 36.1 57.4C37 54.9 41.1 51.3 45.5 49.2C49.9 47.1 59.8 45.4 62.7 44.6Z", c.body, c.line, 2.3)}
      ${L(S, tint(c.body, .5), 2.6, .8)}${L("M30 38 l4 5 M18 50 l6 3 M18 64 l6 -2 M28 82 l3 -5 M46 86 l1 -6 M62 87 l1 -6", c.line, 1.4, .6)}`)}
    <g class="head-tilt">${P("M78 31 C93 29 104 21 111.6 7.6 L113 8.4 C107 23 95 32.6 79 36.6 Z", c.shade, c.line, 2.1)}
      ${P("M80 41 C95 43.4 106 51 113 64.4 L111.8 65.2 C103 55 92 48.4 77 47 Z", c.shade, c.line, 2.1)}
      ${L("M92 32.6 l.8 2 M98 28 l1.2 2 M104 21.6 l1.6 1.4 M94 43.4 l1 -2 M100 47.6 l1.4 -1.8 M106 53.6 l1.6 -1.4", c.line, 1.7)}
      ${P("M46 38 C45 25 56 17 68 19 C78 21 84 28 87 35 C84 47 76 55 64 55 C53 55 47 48 46 38 Z", c.body, c.line, 2.5)}
      ${P("M50 44 C58 50 72 50 84 41 C80 49 73 53.6 64 53.6 C57 53.6 52 50 50 44 Z", belly(c))}
      ${P("M53 29 C57 23 63 21 68 21.4 C63 24 59 27 57 32 Z", tint(c.body, .45))}${L("M68 46 Q76 47 83 40", c.line, 1.8)}
      ${orb(69, 34, 7.6, "#fff", c.line)}${L("M61 25.4 Q67 21.6 74 24.6", c.line, 2.2)}</g>`; },

  // Coffinfish — a grumpy inflated balloon with prickly skin, standing on stubby hand-fins, a fluffy lure on its brow, blue eyes
  coffinfish: (c) => { const B = belly(c), F = fin(c, "M22 70 C12 68 6 76 7 86 C11 90 14 86 16 89 C19 94 23 90 25 92 C29 94 34 90 34 82 Z", "M20 77 L12 84 M25 80 L21 88"), G = fin(c, "M42 92 C36 98 32 104 34 110 C38 113 41 109 44 111 C48 113 52 110 52 104 L52 94 Z", "M44 100 L39 108 M48 101 L47 109"); return `
    ${fit(0.99, 0, 0.4, `
    ${wag(F + mirror(F))}${G}${mirror(G)}
    ${wag(L("M60 28 C58 20 61 15 66 13", c.line, 2.8) + P("M66 6 l1.6 4 l4.4 -1.4 l-1.6 4 l4 2 l-4.4 1.6 l.6 4.4 l-3.8 -2.4 l-3.2 3.2 l-.4 -4.6 l-4.4 -.6 l3.4 -3 l-2 -4 l4.2 1 Z", GOLD, c.line, 1.5))}
    ${swim(`${P("M60 24 C86 23 104 40 104 64 C104 88 86 101 60 101 C34 101 16 88 16 64 C16 40 34 23 60 24 Z", c.body, c.line, 2.5)}
      ${P("M20 74 C32 84 44 87 60 87 C76 87 88 84 100 74 C96 90 82 98 60 98 C38 98 24 90 20 74 Z", B)}
      ${L("M34 38 l-2 -3 M46 32 l-1 -3 M74 32 l1 -3 M86 38 l2 -3 M26 52 l-3 -1 M94 52 l3 -1 M52 38 l0 -3 M68 38 l0 -3 M28 64 l-3 1 M92 64 l3 1 M40 92 l-1 -3 M50 94 l0 -3 M70 94 l0 -3 M80 92 l1 -3", c.line, 1.9, .65)}
      ${P("M36 73 C42 62 78 62 84 73 C78 79 42 79 36 73 Z", c.shade, c.line, 2.2)}${L("M39 73 C48 68 72 68 81 73", INK, 2.4)}
      ${orb(42, 52, 8, "#6fc8ff", c.line)}${orb(78, 52, 8, "#6fc8ff", c.line)}
      ${L("M34 42 Q42 39 49 44 M86 42 Q78 39 71 44", c.line, 2.6)}${L("M57 60 l0 1.6 M63 60 l0 1.6", c.line, 2)}`)}`)}`; },

  // Black Swallower — slim dark fish towing a see-through balloon of a stomach with last night's fish curled inside
  blackswallower: (c) => { const G = tint(c.body, .62); return `
    ${fit(0.97, 0.6, 0, `
    ${wag(fin(c, "M20 36 C14 28 10 23 5 21 C7 28 8 33 8 38 C8 44 7 50 5 56 C12 53 17 48 22 43 Z", "M17 37 L9 28 M17 41 L9 49"))}
    ${fin(c, "M46 30 C46 20 50 14 58 11 C62 17 64 22 66 27 Z", "M53 27 l2 -10 M59 26 l0 -8")}${fin(c, "M26 34 L30 23 L40 30 Z")}
    ${swim(`${P("M34 44 C28 60 26 80 38 96 C50 110 76 111 88 98 C100 84 98 62 88 50 Z", G, c.line, 2.5)}
      ${P("M62 76 C54 70 48 74 45 82 L38 78 L40 92 L46 88 C52 98 70 100 80 90 C88 80 82 66 70 64 C74 70 70 76 62 76 Z", tint(c.body, .25), c.line, 1.9)}${L("M75 90 C70 86 70 80 74 74 M53 80 q3 4 1 8 M60 83 q3 4 0 8", c.line, 1.5, .7)}${L("M76 72 q3 -1 5 1", c.line, 2)}
      ${L("M35 66 C34 78 38 88 46 95", "#fff", 3, .55)}
      ${P("M16 40 C30 32 48 26 68 25 C86 22 104 24 113 34 L86 42 L111 50 C104 60 92 60 84 56 C66 50 36 50 16 40 Z", c.body, c.line, 2.5)}
      ${P("M113 34 L84 42 L111 50.4 C108 45 109 39 113 34 Z", MAW, c.line, 1.8)}
      ${P("M110 35.4 l-1.4 6 l-2.8 -4.8 Z M103 37.4 l-1.4 5 l-2.6 -3.8 Z M96 39.4 l-1.4 3.6 l-2 -2.6 Z M109 49.4 l-2 -5.6 l-2.4 4.2 Z M102 47.2 l-1.8 -4 l-2 2.6 Z", TOOTH)}
      ${P("M72 46 C64 46 58 52 57 60 C66 62 74 58 78 52 Z", c.shade, c.line, 1.9)}${L("M78 29 C73 34 73 42 77 49", G, 1.6, .7)}
      ${orb(90, 31, 5, "#fff", c.line)}`)}`)}`; },

  // Sea Pig — a plump pink cucumber ambling on inflated tube legs, tall soft horns on its back, ring of feeding fingers in front
  seapig: (c) => { const B = belly(c); return `
    ${wag([["M42 42 C36 30 32 24 24 17", 5], ["M54 38 C52 26 48 18 42 10", 5], ["M72 38 C76 28 82 20 90 15", 5], ["M82 42 C90 34 96 30 104 28", 5]].map(([d, w]) => tube(d, tint(c.body, .3), c.line, w)).join(""))}
    ${[28, 46, 64, 82].map((x) => tube(`M${x + 6} 84 L${x + 7} 100`, c.shade, c.line, 7)).join("")}
    ${swim(`${P("M10 68 C8 50 24 38 46 36 C70 33 96 36 105 54 C111 68 106 84 92 89 C70 95 40 95 24 89 C14 85 10 78 10 68 Z", c.body, c.line, 2.5)}
      ${P("M12 74 C30 84 74 86 106 74 C104 82 98 86 92 87.6 C70 93 40 93 24 87.6 C17 85 13 80 12 74 Z", B)}
      ${P("M24 50 C32 43 46 40 58 41 C48 45 36 51 28 59 C22 59 20 54 24 50 Z", tint(c.body, .5))}
      ${dots([[44, 56, 1.8], [56, 62, 2.2], [38, 68, 1.8], [68, 52, 1.8], [30, 63, 1.5]], c.shade)}
      ${[20, 38, 56, 74].map((x) => tube(`M${x + 4} 86 C${x + 2} 92 ${x + 2} 98 ${x + 4} 105`, c.body, c.line, 8)).join("")}
      ${dots([[82, 72, 4], [103, 69, 3]], "#ff7f96", .5)}
      ${orb(86, 60, 5, INK, tint(c.body, .6))}${orb(102, 58, 4.4, INK, tint(c.body, .6))}${L("M90 70 Q95 75 100 69", INK, 2.1)}
      ${["M92 84 C95 88 95 92 92 96", "M98 82 C102 86 103 90 101 95", "M103 78 C108 81 111 85 110 90"].map((d) => tube(d, tint(c.body, .35), c.line, 4)).join("")}`)}`; },

  // Yeti Crab — pale crab holding up two long arms wrapped in shaggy blond bristles, small pincers, tiny eyes
  yeticrab: (c) => { const H = "#f2dc9c", h2 = "#c9a65a";
    const arm = `${wag(`${P("M26 60 C16 62 13 54 18 48 C9 48 7 38 13 34 C6 30 9 19 17 20 C18 11 30 9 33 17 C42 15 46 25 41 31 C48 36 45 46 38 47 C42 54 36 62 26 60 Z", H, h2, 2)}
      ${L("M19 47 l-5 5 M17 35 l-6 2 M20 24 l-6 -3 M37 24 l5 -3 M39 36 l5 2 M35 47 l4 5 M26 54 l0 6 M24 40 l-5 3 M32 40 l4 3 M23 30 l-4 0 M34 30 l4 1", h2, 1.7)}`)}`;
    const claw = P("M22 26 C18 18 20 10 27 6 C27 12 29 14 31 15 C32 11 35 9 38 10 C39 18 36 25 31 28 Z", c.body, c.line, 2.1);
    const side = `${L("M38 78 L22 74 L10 84 M38 84 L22 86 L13 98 M42 90 L30 98 L25 109", c.line, 7)}${L("M38 78 L22 74 L10 84 M38 84 L22 86 L13 98 M42 90 L30 98 L25 109", c.body, 3.4)}${L("M40 72 C32 70 28 64 28 54", c.line, 11)}${L("M40 72 C32 70 28 64 28 54", c.body, 6.6)}${claw}${arm}`; return `
    ${fit(1, 0, 1.2, `
    ${side}${mirror(side)}
    ${swim(`${P("M60 46 C72 46 82 52 87 64 C90 76 86 90 78 98 C70 104 50 104 42 98 C34 90 30 76 33 64 C38 52 48 46 60 46 Z", c.body, c.line, 2.5)}
      ${P("M38 88 C48 95 72 95 82 88 C78 98 70 101.6 60 101.6 C50 101.6 42 98 38 88 Z", c.shade)}${L("M42 84 Q60 91 78 84", c.line, 1.7, .55)}
      ${L("M46 56 q5 -4 10 -4 M36 72 l5 -1 M84 72 l-5 -1", c.line, 1.6, .45)}
      ${orb(49, 67, 5, INK, tint(c.body, .6))}${orb(71, 67, 5, INK, tint(c.body, .6))}${L("M55 76 Q60 81 65 76", INK, 2.1)}${dots([[42, 76, 3.2], [78, 76, 3.2]], "#ffb3a0", .7)}
      ${L("M55 48 C54 40 50 36 46 34 M65 48 C66 40 70 36 74 34", c.line, 2)}`)}`)}`; },

  // Giant Isopod — armoured pillbug seen from the side: overlapping back plates, feathery tail plates, seven legs, cat-like eyes
  giantisopod: (c) => { const B = tint(c.body, .3); return `
    ${fit(1, 1.2, 0, `
    ${wag(P("M24 72 C14 70 8 76 6 86 C14 90 22 90 28 86 Z M26 78 C18 84 14 92 16 100 C24 100 31 94 34 86 Z", c.shade, c.line, 2.1))}
    ${L("M100 58 C106 48 110 40 111 28 M96 54 C98 42 96 32 90 24", c.line, 2.6)}
    ${L("M34 82 L30 94 L35 103 M44 84 L41 96 L46 105 M54 85 L52 97 L57 106 M64 85 L64 97 L69 106 M74 84 L75 96 L81 104 M84 82 L87 93 L93 101", c.line, 5.2)}${L("M34 82 L30 94 L35 103 M44 84 L41 96 L46 105 M54 85 L52 97 L57 106 M64 85 L64 97 L69 106 M74 84 L75 96 L81 104 M84 82 L87 93 L93 101", c.shade, 2)}
    ${swim(`${P("M20 80 C18 60 32 36 58 33 C82 31 100 42 108 60 C112 70 110 80 102 84 C88 90 40 90 20 80 Z", c.body, c.line, 2.5)}
      ${P("M20 80 C40 78 80 80 105 80 C100 87 90 88 62 88 C42 88 28 85 20 80 Z", belly(c))}
      ${P("M30 88 C24 84 20 76 22 66 C24 54 32 42 42 38 C36 52 36 72 42 88 C38 91 34 91 30 88 Z", c.body, c.line, 2.1)}
      ${[42, 52, 62, 72].map((x, i) => { const t = [37.6, 34.2, 33, 34][i]; return P(`M${x} 88 C${x - 6} 72 ${x - 6} 52 ${x} ${t} L${x + 11} ${[34.4, 33, 34, 37][i]} C${x + 5} 52 ${x + 5} 72 ${x + 11} 88 C${x + 8} 92 ${x + 3} 92 ${x} 88 Z`, i % 2 ? c.body : B, c.line, 2.1); }).join("")}
      ${P("M83 37 C98 40 107 52 110 64 C112 76 106 85 96 86 C88 86 80 84 80 78 C76 64 78 48 83 37 Z", c.body, c.line, 2.4)}
      ${L("M29 60 C31 52 34 47 37 44 M88 45 C94 47 98 51 101 55", tint(c.body, .6), 2.4, .8)}
      ${P("M84 62 C88 54 98 56 104 64 C98 71 88 70 84 62 Z", "#f4f7d0", c.line, 2)}<g class="blink"><ellipse cx="95" cy="63" rx="4" ry="4.4" fill="${INK}"/><circle cx="93.6" cy="61.4" r="1.3" fill="#fff"/></g>
      ${L("M107 76 Q101 80 95 77", c.line, 2)}`)}`)}`; },

  // Glass Squid — clear balloon of a body sprinkled with colour dots, one spindle-shaped organ floating inside, huge eyes, short arms
  glasssquid: (c) => { const G = tint(c.body, .45), F = P("M53 14 C44 6 34 8 32 16 C36 24 46 26 54 22 Z", c.body, c.line, 2.1); return `
    ${fit(0.99, 0, -1.4, `
    ${wag(F + mirror(F))}
    ${wag(["M50 90 C46 98 40 102 34 102", "M55 92 C54 102 50 108 45 112", "M70 90 C74 98 80 102 86 102", "M65 92 C66 102 70 108 75 112", "M60 92 L60 111"].map((d) => tube(d, c.body, c.line, 4.4)).join(""))}
    ${swim(`${P("M60 11 C72 14 88 30 89 50 C90 62 84 72 78 76 L42 76 C36 72 30 62 31 50 C32 30 48 14 60 11 Z", G, c.line, 2.5).replace("/>", ' fill-opacity=".5"/>')}
      ${P("M60 24 C66 32 68 44 65 60 C63 66 57 66 55 60 C52 44 54 32 60 24 Z", "#ff9c57", c.line, 1.9)}${L("M59 32 C57 40 57 48 58 55", "#ffd9b0", 2.2)}
      ${dots([[42, 40, 2.2], [40, 54, 2.6], [47, 28, 1.8], [76, 32, 2.2], [80, 46, 2.6], [76, 60, 2.2], [46, 64, 2], [70, 22, 1.5], [73, 46, 1.6], [47, 47, 1.6]], c.line, .75)}
      ${L("M38 44 C39 34 44 26 51 20", "#fff", 3, .75)}
      ${P("M38 74 C44 69 76 69 82 74 C87 82 80 93 60 95 C40 93 33 82 38 74 Z", c.body, c.line, 2.4)}
      ${orb(42, 80, 10, "#fff", c.line)}${orb(78, 80, 10, "#fff", c.line)}${L("M56 86 Q60 90 64 86", INK, 2)}`)}`)}`; },

  // Chimaera — ghost shark: blunt rabbit-toothed snout, glowing green eye, stitched lines over the face, venom spine, wide wing fins, whip of a tail
  chimaera: (c) => { const D = "M8 108 C10 88 20 66 40 52 C54 42 72 33 90 35 C104 37 113 47 112 59 C111 66 107 70 103 72 C98 84 80 91 62 84 C44 78 24 86 8 108 Z", far = "M96 76 C102 84 104 94 101 105 C91 102 84 94 81 84 Z"; return `
    ${wag(P("M54 47 C46 38 36 35 25 39 C24 50 20 62 14 76 C24 66 38 58 54 50 Z", c.shade, c.line, 2.1) + L("M44 47 L32 44 M33 55 L26 53", c.line, 1.3, .5))}
    ${fin(c, "M42 72 C34 80 32 90 36 101 C46 96 54 88 56 78 Z", "M46 79 L40 92")}${fin(c, far)}
    ${fin(c, "M66 40 C60 30 58 18 61 8 C73 14 82 24 88 37 Z", "M70 36 L67 20 M77 35 L71 21")}${L("M66 40 C60 30 58 18 61 8", c.line, 3.6)}
    ${swim(`${P(D, c.body)}${P("M112 60 C111 66 107 70 103 72 C98 84 80 91 62 84 C54 81 46 81 38 83 C58 72 82 80 96 66 C101 62 107 60 112 60 Z", belly(c))}${P(D, "none", c.line, 2.5)}
      ${L("M60 45 C70 38 80 37 88 38", tint(c.body, .5), 2.6, .8)}
      ${L("M26 74 C38 62 54 57 72 60 C78 66 84 71 92 69 M72 60 C71 50 78 42 88 43 M92 69 C98 66 101 60 108 58", c.line, 1.8, .6)}${dots([[104, 50, 1.2], [100, 55, 1.2], [107, 54, 1.2], [92, 75, 1.2], [86, 77, 1.2]], c.line, .8)}
      ${P("M94 74 L95 79 L99 78 L99 73 Z", TOOTH, c.line, 1.3)}${L("M90 74 Q98 75 104 70", c.line, 2)}
      ${wag(P("M78 68 C66 66 54 74 48 88 C45 97 45 104 48 112 C64 108 80 98 86 82 C87 74 84 69 78 68 Z", c.shade, c.line, 2.4) + L("M74 75 C64 82 56 92 52 104 M79 78 C73 88 66 96 58 103", c.line, 1.4, .5))}
      ${orb(87, 54, 8, "#5ff0a0", c.line)}${L("M78 46.4 Q86 41.6 95 45.6", c.line, 2)}`)}`; },
};

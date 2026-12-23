// pets-art/reef.js — BESPOKE hand-drawn SVG art for the OCEAN FISH & CORAL REEF batch of NADO Pets.
// Each entry: slug -> (c) => "<svg inner markup string>" for <svg viewBox="0 0 120 120">.
// Coat: c.body (main fill), c.shade (fins/accent), c.line (outline). All aquatic => float:true, no floor shadow.
// Side views swim to the RIGHT; the manta faces the viewer. Tails and fins are drawn before the body, so their
// roots stay tucked under it while they wag. Fixed accents only for bills, teeth, eyes and true markings.
import { INK, belly, tint, deepen, tube, mirror } from "../pets-draw.js";

const IVORY = "#f2e6c8"; // bills / beaks
const TOOTH = "#fff";    // teeth
const SUN = "#ffd23f";   // yellow finlets, tangs, lightning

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
// limb: a tapering limb, neck, tail or trunk along a centre line of [x, y, half-width] points: thick at the root, which stays
// open so it grows out of the body, and round at the tip
const limb = (pts) => { const f = (v) => +v.toFixed(1), n = pts.length;
  const side = (s) => pts.map(([x, y, w], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [x - s * w * dy / l, y + s * w * dx / l]; });
  const run = (q) => q.slice(1).map((p, i) => { const a = q[Math.max(0, i - 1)], b = q[i], d = q[Math.min(n - 1, i + 2)];
    return `C${f(b[0] + (p[0] - a[0]) / 6)} ${f(b[1] + (p[1] - a[1]) / 6)} ${f(p[0] - (d[0] - b[0]) / 6)} ${f(p[1] - (d[1] - b[1]) / 6)} ${f(p[0])} ${f(p[1])}`; }).join("");
  const A = side(1), B = side(-1).reverse(), r = pts[n - 1][2];
  return `M${f(A[0][0])} ${f(A[0][1])}${run(A)}A${r} ${r} 0 0 0 ${f(B[0][0])} ${f(B[0][1])}${run(B)}`; };
// end of the limb kit

export const ART_REEF = {
  // Manta Ray — faces the viewer in mid-glide: vast wings with upswept tips, two curled head-fins beside the wide mouth
  mantaray: (c) => { const wing = `M60 37 C76 36 88 34 98 25 C103 20 107 17 112 18 C113 34 107 48 94 57 C86 63 80 67 74 73 L60 78 Z`; return `
    ${wag(L("M60 44 C62 30 52 24 56 9", c.line, 4.4) + L("M60 44 C62 30 52 24 56 9", c.shade, 1.8))}
    ${swim(`${P(wing, c.body, c.line, 2.5)}${mirror(P(wing, c.body, c.line, 2.5))}
      ${P("M34 58 C38 42 48 36 60 36 C72 36 82 42 86 58 C82 72 72 82 60 82 C48 82 38 72 34 58 Z", c.body)}
      ${P("M39 61 C46 55 74 55 81 61 C78 73 70 81 60 81 C50 81 42 73 39 61 Z", belly(c))}
      ${P("M60 37 C54 40 52 46 54 51 C58 49 62 49 66 51 C68 46 66 40 60 37 Z", c.shade)}
      ${L("M34 60 C38 73 48 82 60 82 C72 82 82 73 86 60", c.line, 2.5)}
      ${[P("M37 64 C28 70 26 82 33 91 C37 96 45 94 46 88 C40 88 38 82 46 74 Z", c.shade, c.line, 2.2)].map((h) => h + mirror(h)).join("")}
      ${P("M47 70 Q60 77 73 70 Q69 79 60 79 Q51 79 47 70 Z", INK)}
      ${L("M20 33 C28 41 36 43 44 42 M100 33 C92 41 84 43 76 42", c.line, 1.4, .4)}
      ${orb(37, 58, 4.4, "#fff", c.line)}${orb(83, 58, 4.4, "#fff", c.line)}`)}`; },

  // Hammerhead Shark — side-on shark whose neck flares into the upright mallet head, an eye at each far end
  hammerheadshark: (c) => `
    ${fit(1, 1.2, 0, `
    ${wag(fin(c, "M30 62 C22 52 14 40 6 28 C22 33 30 44 36 56 L37 68 C30 74 24 82 17 88 C18 78 20 70 30 62 Z", "", c.body))}
    ${fin(c, "M70 70 C68 82 60 92 48 98 C48 86 50 76 56 68 Z", "", c.shade)}
    ${fin(c, "M56 46 C56 32 60 20 70 13 C70 28 74 38 80 46 Z", "", c.body)}
    ${swim(`${body(c, "28 62", "C40 46 60 41 78 43 C86 44 90 46 94 48", "94 76", "C84 82 66 82 52 76 C42 72 34 68 28 62", "C44 66 62 68 94 65",
      L("M66 54 q-4 7 0 14 M71 53 q-4 8 0 16 M76 53 q-4 8 0 16", c.line, 1.5, .65))}
      ${P("M92 36 C94 24 104 20 109 26 C112 30 110 34 107 38 C112 52 112 72 107 86 C110 90 112 95 108 99 C102 104 94 98 92 88 C89 82 89 44 92 36 Z", c.body, c.line, 2.5)}
      ${L("M97 42 C100 54 100 70 97 82", c.line, 1.4, .4)}
      ${L("M92 70 Q87 76 80 74", INK, 1.8)}
      ${orb(101, 30, 5, "#fff", c.line)}${orb(101, 93, 5, "#fff", c.line)}`)}`)}`,

  // Whale Shark — huge flat-headed giant: blunt snout, wide mouth right at the front, pale spots between pale bars
  whaleshark: (c) => { const W = tint(c.body, .7); return `
    ${fit(0.99, 1.7, 0, `
    ${wag(fin(c, "M26 58 C18 46 12 34 5 24 C20 28 30 40 35 52 L36 64 C30 72 24 80 15 86 C16 76 18 66 26 58 Z", "", c.body))}
    ${fin(c, "M34 48 L37 38 L46 46 Z", "", c.body)}${fin(c, "M50 44 C50 34 54 26 62 21 C62 32 66 38 72 42 Z", "", c.body)}
    ${fin(c, "M78 72 C76 86 66 96 52 101 C52 88 56 78 64 70 Z")}
    ${swim(`${body(c, "24 58", "C40 42 62 36 84 38 C98 39 108 44 111 52", "111 62", "C108 76 92 84 72 82 C52 80 36 70 24 58", "C46 68 78 72 111 62",
      `${L("M42 49 V62 M53 44 V66 M64 41 V68 M75 40 V69", W, 1.3, .6)}
      ${dots([[36, 55, 1.4], [47.5, 49, 1.8], [47.5, 58, 1.8], [58.5, 45, 2], [58.5, 54, 2], [58.5, 63, 2], [69.5, 43, 2], [69.5, 52, 2], [69.5, 62, 2], [81, 44, 2], [81, 52, 1.8], [88, 45, 1.6], [90, 51, 1.6], [96, 45, 1.6], [98, 51, 1.3], [104, 47, 1.3]], W)}`)}
      ${L("M80 58 q-3 6 0 12 M85 58 q-3 6 0 12", c.line, 1.5, .6)}
      ${P("M111.5 54 C104 56 97 60 94 66 C100 66 107 65 110.5 63 Z", INK, c.line, 1.8)}
      ${orb(95, 55, 3.4, "#fff", c.line)}`)}`)}`; },

  // Moray Eel — rears up out of its coil, one ribbon fin running the length of the back, jaws open, leopard blotches
  morayeel: (c) => { const D = deepen(c.shade, .3), S = "M20 78 C10 96 34 106 54 100 C82 92 74 76 56 70 C38 62 42 42 66 38"; return `
    ${fit(1, 0.5, -1.7, `
    ${wag(L("M28 66 C10 72 8 90 22 98", c.line, 10) + L("M28 66 C10 72 8 90 22 98", c.shade, 6))}
    ${swim(`${L("M18 74 C4 98 32 111 56 106 C88 97 86 72 60 64 C46 58 46 44 64 32", c.line, 17)}${L("M18 74 C4 98 32 111 56 106 C88 97 86 72 60 64 C46 58 46 44 64 32", c.shade, 12.6)}
      ${L(S, c.line, 21)}${L(S, c.body, 16.4)}
      ${dots([[22, 90, 2.6], [32, 98, 2.4], [44, 99, 2.8], [57, 95, 2.4], [68, 89, 2.8], [66, 79, 2.2], [55, 72, 2.6], [47, 64, 2.4], [48, 54, 2.6], [54, 45, 2.2]], D, .75)}
      ${P("M58 26 C68 16 86 18 104 30 C110 34 110 38 105 38 L82 41 L102 48 C108 51 104 56 96 57 C80 60 64 56 56 48 C52 40 52 32 58 26 Z", c.body, c.line, 2.5)}
      ${P("M105 37 L80 41 L101 49 C94 53 82 51 76 44 C74 40 76 37 82 36 Z", "#7a2732", c.line, 1.6)}
      ${P("M103 37 l-2.4 5 l-2.6 -4.3 Z M94 38 l-2 4.4 l-2.8 -3.6 Z M97 47 l-1 -4.6 l-3.4 2.8 Z M89 45 l0 -4 l-3.4 2 Z", TOOTH)}
      ${dots([[64, 46, 2.4], [70, 52, 1.8], [64, 34, 1.8]], D, .75)}${L("M106 32 q4 -2 5 -5", c.line, 2)}
      ${orb(84, 28, 4.6, "#fff", c.line)}`)}`)}`; },

  // Barracuda — a long silver spear slanting up on the hunt: two small fins set far apart, jutting jaw of fangs
  barracuda: (c) => `
    <g transform="translate(14.9 2.1) scale(0.82) translate(1.5 2) rotate(-27 60 60) scale(.99)">
    ${wag(fin(c, "M10 60C3 50 -3 42 -5 30C8 34 17 45 21 54L21 66C17 75 8 86 -5 91C-3 79 3 70 10 60Z", "M13 55L2 40M13 65L2 81"))}
    ${fin(c, "M59 48C59 37 63 30 71 26C73 34 75 42 78 48Z", "M64 46l4 -14M70 46l2 -12")}${fin(c, "M28 53C27 43 30 36 38 32C40 40 43 46 47 50Z", "M33 49l3 -11M39 49l1 -9")}
    ${fin(c, "M27 67C26 77 29 84 37 88C39 80 42 74 46 70Z", "M32 71l3 10M38 72l1 9")}${fin(c, "M62 73C61 82 65 88 72 91C74 84 75 79 77 74Z", "M66 77l4 8")}
    ${swim(`${body(c, "11 60", "C28 51 48 46 70 46C86 46 96 48 104 52L121 57", "121 57", "L95 63L124 65C115 74 98 77 76 76C50 76 28 69 11 60", "C40 68 66 69 95 63L124 65",
      `${L("M30 54l5 7M39 51l5 9M48 49l5 10M57 48l5 11M66 47l5 11M75 47l4 9", c.shade, 3)}${dots([[40, 67, 1.7], [54, 70, 1.9], [27, 64, 1.4], [67, 70, 1.6]], c.line, .7)}`)}
      ${P("M121 57L95 63L124 65Z", INK, c.line, 1.5)}
      ${P("M118 58l-1 6l-3 -5ZM111 60l-1 4.500l-2.5 -3.500ZM105 61.500l-1 3l-2 -2ZM121 64.500l-2 -6l-2.5 6ZM114 64.300l-1.5 -4.500l-2.5 4.300Z", TOOTH)}
      ${P("M77 61C70 62 64 67 61 73C70 74 77 70 81 65Z", c.shade, c.line, 1.8)}${L("M84 51q-5 9 0 20M88 53q-4 7 0 15", c.line, 1.6, .7)}
      ${orb(97, 55, 5.4, SUN, c.line)}${L("M91 49.500L103 51.5", c.line, 2.3)}`)}</g>`,

  // Swordfish — flat sword as long as its deep shoulders, tall sickle fin, crescent tail, one big blue eye
  swordfish: (c) => `
    <g transform="translate(11.0 -2.1) scale(0.89) translate(-1 5) rotate(-16 60 60) scale(.98)">
    ${wag(fin(c, "M13 61C5 48 1 34 4 20C13 32 19 45 24 55L24 67C19 78 12 90 2 101C0 87 5 74 13 61Z", "M13 54L7 34M13 69L6 88"))}
    ${fin(c, "M44 48C44 32 38 19 28 10C46 13 59 27 68 46Z", "M52 44C51 32 46 23 39 17M59 43C56 34 53 28 48 22")}${fin(c, "M28 53C27 47 24 43 21 41C28 41 33 45 36 50Z")}${fin(c, "M34 73C33 83 29 90 23 96C35 95 44 87 48 77Z", "M39 77Q37 86 32 91")}
    ${swim(`${P("M74 53C90 55 106 58 122 60C107 63 91 66 76 65Z", IVORY, c.line, 2.2)}${L("M82 59.500L112 60.3", c.line, 1.2, .5)}
      ${body(c, "12 61", "C26 49 44 42 60 43C71 44 78 49 84 56", "84 64", "C78 75 65 81 50 79C35 77 22 70 12 61", "C36 68 58 68 84 61",
        L("M30 55Q46 48 62 50", tint(c.body, .4), 2.6, .7))}
      ${P("M57 66C57 78 51 89 40 97C39 85 42 73 49 64Z", c.shade, c.line, 2)}${L("M52 71Q49 82 44 89", c.line, 1.2, .5)}${L("M62 51q-6 10 0 21M66.5 54q-4 8 0 15", c.line, 1.6, .7)}
      ${L("M84 65Q78 70 71 67", c.line, 2)}${orb(74, 57, 6, "#a9d8f2", c.line)}${L("M67 50L80 51.5", c.line, 2.1)}`)}</g>`,

  // Marlin — leaping steeply upward: high crested back fin, neon bars, round spear of a bill
  marlin: (c) => { const W = tint(c.body, .62); return `
    <g transform="translate(16.4 -5.6) scale(0.89) translate(-.5 0) rotate(-38 60 60) scale(.98)">
    ${wag(fin(c, "M8 62C0 50 -4 38 -2 24C9 35 15 47 19 56L19 68C14 80 6 92 -6 100C-6 86 0 74 8 62Z", "M8 55L2 38M7 70L-1 87"))}
    ${fin(c, "M22 55C34 50 46 44 53 36C58 30 61 22 62 14C74 20 82 34 84 49Z", "M72 45C72 36 70 28 67 22M64 45C65 39 64 33 63 28M56 47C57 43 57 40 57 37M48 49L49 43M40 52L41 47", c.shade)}
    ${fin(c, "M28 71C27 80 23 87 17 91C28 91 36 84 40 75Z", "M32 75Q30 82 26 86")}${L("M70 77C68 88 63 95 55 100", c.line, 4.6)}${L("M70 77C68 88 63 95 55 100", c.shade, 1.9)}
    ${swim(`${P("M88 54C102 57 114 60 126 62C114 65 102 67 90 66Z", IVORY, c.line, 2.1)}
      ${body(c, "8 62", "C24 53 46 45 68 45C82 45 92 50 98 57", "98 64", "C90 76 74 82 56 79C36 77 20 70 8 62", "C36 69 66 70 98 61",
        L("M30 57q-2 5 1 10M40 53q-3 7 0 15M50 50q-3 9 0 19M60 48q-3 10 0 21", W, 2.8))}
      ${P("M73 66C73 78 66 88 54 94C54 83 58 73 65 65Z", c.shade, c.line, 2)}${L("M68 71Q65 81 59 87", c.line, 1.2, .5)}${L("M76 51q-5 10 0 21", c.line, 1.7, .7)}
      ${L("M98 65Q92 70 85 68", c.line, 2)}${orb(87, 57, 5.2, "#fff", c.line)}${L("M80.5 50.500L92 52.5", c.line, 2.1)}`)}</g>`; },

  // Tuna — packed barrel body, thin crescent tail, golden sickle fins and a row of golden finlets down to the tail
  tuna: (c) => { const fl = (s) => [[31, 7], [37, 11], [43, 14.5]].map(([x, h]) => P(`M${x - 2} ${n1(60 - s * (h - 2))} l-4 ${-s * 7} l9 ${s * 3} Z`, SUN, c.line, 1.4)).join(""); return `
    ${wag(P("M22 60 C15 48 13 34 16 20 C22 34 26 46 32 56 L32 64 C26 74 22 88 16 101 C13 88 15 72 22 60 Z", c.shade, c.line, 2.2))}
    ${fl(1)}${fl(-1)}
    ${P("M50 42 C44 34 42 24 44 14 C52 22 60 32 62 42 Z", SUN, c.line, 2)}${P("M50 78 C44 86 42 96 44 106 C52 98 60 88 62 78 Z", SUN, c.line, 2)}
    ${fin(c, "M62 40 C64 30 70 24 78 22 L84 40 Z", "M70 36 l3 -9 M76 36 l1 -9")}
    ${swim(`${body(c, "20 60", "C36 46 54 36 74 37 C92 38 106 48 112 60", "112 60", "C106 74 90 84 72 83 C54 82 36 72 20 60", "C44 68 76 72 112 60",
      `${P("M20 60 C36 46 54 36 74 37 C92 38 104 46 109 54 C90 48 60 48 20 60 Z", c.shade)}${L("M48 72 l8 5 M58 73 l8 6 M68 74 l7 5", c.line, 1.3, .35)}`)}
      ${P("M76 62 C66 64 56 70 50 78 C62 79 72 74 80 67 Z", c.shade, c.line, 2)}${L("M84 47 C78 56 78 66 84 75", c.line, 1.8, .7)}
      ${L("M111 61 Q104 66 98 64", c.line, 2)}
      ${orb(95, 55, 5.4, "#fff", c.line)}`)}`; },

  // Cuttlefish — plump striped mantle rimmed by a rippling skirt, W-shaped pupil, a bunch of arms with two raised
  cuttlefish: (c) => { const P1 = c.shade; return `
    ${fit(0.99, -0.4, 0, `
    ${wag(P("M66 34 C58 27 54 34 48 28 C42 25 38 33 31 31 C24 31 24 39 17 41 C11 45 15 50 9 55 C6 61 12 65 11 70 C14 77 20 75 24 81 C30 86 35 81 41 86 C47 90 52 83 58 86 C64 86 66 80 70 78 Z", tint(c.body, .45), c.line, 2))}
    ${swim(`${[["M86 46 C92 38 94 28 104 22", 6], ["M88 50 C97 46 99 36 107 36", 6], ["M86 74 C94 82 96 90 104 94", 6], ["M88 70 C97 76 101 82 107 82", 6], ["M90 65 C98 68 102 72 108 71", 6.4], ["M90 57 C98 56 102 52 108 53", 6.4], ["M90 61 C98 62 103 62 110 62", 6.4]].map(([d, w]) => tube(d, c.body, c.line, w)).join("")}
      ${P("M14 60 C18 44 40 36 66 38 C72 38 74 42 74 48 C80 42 92 44 95 54 C97 62 95 72 88 76 C82 79 76 77 74 74 C74 80 70 82 64 82 C40 84 18 76 14 60 Z", c.body, c.line, 2.5)}
      ${L("M26 50 C24 58 26 66 30 71 M37 44 C33 54 34 68 40 77 M50 41 C45 52 46 70 52 79 M63 41 C59 50 59 70 64 79", P1, 4, .8)}
      ${L("M74 48 C70 56 70 68 74 74", c.line, 1.8, .7)}
      <g class="blink"><circle cx="84" cy="57" r="7.4" fill="#fff" stroke="${c.line}" stroke-width="1.5"/>${L("M79.6 55 q1.6 6 4.2 2.4 q2.8 3.6 4.4 -2.4", INK, 2.8)}</g>
      ${L("M82 70 q4 3 8 0", c.line, 1.7)}`)}`)}`; },

  // Nautilus — cream spiral shell with bold flame stripes sweeping from the back, leathery hood, a ring of short tentacles
  nautilus: (c) => `
    ${fit(0.99, -0.4, 0, `
    ${wag(["M82 72 C92 70 98 62 108 62", "M84 76 C95 77 101 72 111 74", "M84 80 C95 85 101 83 109 87", "M82 84 C91 93 98 93 104 99", "M78 87 C83 97 89 100 92 107"].map((d) => tube(d, tint(c.body, .35), c.line, 4.4)).join(""))}
    ${swim(`${P("M86 48 C80 26 62 13 42 17 C18 21 5 42 9 64 C13 88 34 103 56 100 C68 98 76 92 80 86 Z", tint(c.body, .78))}
      ${P("M42 17 C24 20 12 32 9 48 C20 42 30 44 38 50 C34 40 36 28 42 17 Z M8.5 56 C8 66 11 76 16 83 C22 72 30 66 38 64 C28 58 18 54 8.5 56 Z M21 89 C27 95 34 99 42 100 C40 90 42 80 48 72 C38 74 28 80 21 89 Z M50 16 C47 28 48 40 54 50 C58 38 64 28 72 23 C66 18 58 15 50 16 Z", c.body)}
      ${L("M80 66 C74 78 56 78 50 68 C46 60 52 50 61 52 C68 54 68 63 61 63", c.line, 2.2)}
      ${P("M86 48 C80 26 62 13 42 17 C18 21 5 42 9 64 C13 88 34 103 56 100 C68 98 76 92 80 86 Z", "none", c.line, 2.5)}
      ${P("M73 36 C85 40 95 54 95 68 C95 78 90 88 80 91 C71 92 66 86 68 78 C71 64 66 48 73 36 Z", c.body, c.line, 2.4)}
      ${dots([[78, 47, 1.8], [84, 54, 1.6], [76, 54, 1.4]], tint(c.body, .6))}
      ${orb(83, 67, 6, "#fff", c.line)}${L("M80 81 q5 1 8 -3", c.line, 1.8)}`)}`)}`,

  // Lionfish — zebra-banded fish with a fan of separate striped spines along the back and big feathery side fins
  lionfish: (c) => { const W = tint(c.body, .8);
    const rays = (...list) => { const d = list.join(""); return L(d, c.line, 5) + L(d, c.shade, 2.6) + `<path d="${d}" fill="none" stroke="${W}" stroke-width="2.6" stroke-dasharray="3 5"/>`; }; return `
    ${wag(fin(c, "M30 62 C22 52 14 48 7 48 C10 56 10 68 7 77 C15 77 23 73 30 66 Z", "M26 62 L11 53 M25 64 L12 63 M26 66 L11 73", tint(c.body, .5)))}
    ${wag(P("M38 50 L30 22 L42 34 L43 13 L53 30 L59 9 L64 30 L74 13 L74 32 L86 24 L80 48 Z", c.shade, "", 0).replace("/>", ' opacity=".6"/>') + rays("M42 50 L30 21", "M48 48 L43 12", "M56 46 L59 9", "M64 46 L74 12", "M72 47 L87 23"))}
    ${rays("M44 74 L34 92", "M50 77 L44 98")}
    ${swim(`${body(c, "26 64", "C36 50 52 43 70 44 C86 45 98 54 105 64", "105 64", "C98 77 84 84 66 83 C48 82 36 76 26 64", "C46 74 80 78 105 64",
      L("M36 57 q-3 8 1 16 M46 50 q-4 14 2 28 M57 46 q-5 18 2 36 M69 45 q-3 8 -2 12 M84 48 q4 14 -4 32", W, 3.6))}
      ${rays("M66 66 L38 68", "M67 68 L38 82", "M69 70 L46 95", "M72 71 L58 104", "M75 71 L72 104")}
      ${P("M64 63 C70 60 78 64 78 70 C76 75 68 75 65 71 Z", c.body, c.line, 2)}
      ${L("M91 49 C92 42 96 40 97 36", c.line, 2.2)}${L("M98 71 q2 6 0 10 M93 75 q0 5 -3 8", c.line, 1.8)}
      ${L("M104 67 Q99 71 94 69", c.line, 2)}${orb(91, 57, 5.4, "#fff", c.line)}`)}`; },

  // Angelfish — tall thin disc with sweeping sail fins above and below, three dark bars, long belly threads
  angelfish: (c) => { const D = deepen(c.shade, .35); return `
    ${fit(0.99, 0.7, 0, `
    ${wag(fin(c, "M30 58 C22 48 14 42 6 40 C10 52 10 68 6 80 C15 78 23 72 30 64 Z", "M26 60 L11 47 M25 61 L11 61 M26 62 L11 74"))}
    ${fin(c, "M38 44 C30 32 24 20 16 7 C38 12 62 22 76 40 Z", "M44 40 C38 30 32 21 26 14 M54 38 C48 28 42 22 36 17")}
    ${fin(c, "M38 78 C30 90 24 100 16 113 C38 108 62 98 76 80 Z", "M44 82 C38 91 32 100 26 106 M54 83 C48 92 42 98 36 103")}
    ${L("M78 82 C76 94 68 104 60 111 M83 80 C84 94 78 104 72 110", c.line, 2.2)}
    ${swim(`${body(c, "26 61", "C34 46 50 32 68 32 C86 34 100 48 109 60", "109 60", "C102 74 88 87 68 88 C50 88 34 76 26 61", "C48 82 84 84 109 60",
      `${P("M44 41 C38 54 38 68 44 81 L50 84 C45 70 45 52 50 37 Z M64 32 C58 50 58 72 64 88 L72 88 C67 72 67 50 72 32 Z M88 40 C85 52 86 70 90 80 L95 76 C92 66 92 54 95 46 Z", D, "", 0).replace("/>", ' opacity=".8"/>')}`)}
      ${P("M78 66 C72 64 66 68 64 74 C71 76 77 73 80 70 Z", c.shade, c.line, 1.8)}
      ${L("M108 62 Q104 66 100 64", c.line, 1.9)}${orb(93, 55, 5.4, "#ff9b52", c.line)}`)}`)}`; },

  // Blue Tang — smooth oval disc with a dark painter's-palette marking, yellow tail wedge and small pointed mouth
  bluetang: (c) => { const D = deepen(c.line, .35); return `
    ${wag(P("M30 56 C22 48 14 40 7 34 C11 48 11 68 7 84 C15 78 23 70 30 64 Z", SUN, c.line, 2.2) + L("M7 34 C14 40 22 47 27 53 M7 84 C14 78 22 71 27 66", D, 3))}
    ${fin(c, "M34 46 C46 26 68 20 90 32 L92 44 Z", "M46 38 l-3 -7 M56 34 l-3 -8 M66 32 l-2 -8 M76 33 l-1 -8")}${fin(c, "M36 74 C46 90 64 96 80 88 L84 78 Z", "M48 82 l-2 5 M58 85 l-2 6 M68 85 l-1 6")}
    ${swim(`${body(c, "24 60", "C36 40 56 30 76 32 C92 34 104 44 111 58", "111 60", "C104 76 90 87 70 87 C50 87 34 76 24 60", "C46 80 84 84 111 60",
      `${P("M22 60 C36 38 58 30 80 32 C90 34 98 40 102 46 C96 46 92 48 88 54 C80 52 76 56 78 64 C74 74 60 76 50 70 C42 64 32 62 22 60 Z", D)}
      ${P("M46 58 C50 50 62 47 70 50 C72 56 70 64 64 66 C56 67 50 63 46 58 Z", c.body)}`, tint(c.body, .3))}
      ${P("M86 66 C80 62 73 64 70 70 C75 76 82 75 88 71 Z", SUN, c.line, 1.9)}${L("M28 60 l8 0", SUN, 3)}
      ${L("M111 61 Q107 65 103 64", c.line, 2)}${orb(97, 53, 5.2, "#fff", c.line)}`)}`; },

  // Parrotfish — chunky, big net-like scales, blunt brow and the fused ivory beak, bright cheek bands
  parrotfish: (c) => { const D = c.shade, T = "#35b8a6"; return `
    ${wag(fin(c, "M28 60 C20 50 14 42 7 36 C12 44 14 52 14 60 C14 68 12 76 7 84 C15 78 22 70 30 64 Z", "M25 58 L13 44 M24 60 L16 60 M25 62 L13 76"))}
    ${fin(c, "M36 48 C40 32 60 24 86 32 L88 42 Z", "M46 42 l-1 -4 M56 38 l-1 -6 M66 36 l0 -6 M76 36 l0 -4", T)}${fin(c, "M42 76 C44 88 56 92 68 86 L70 80 Z", "M52 82 l0 3 M60 83 l0 4", T)}
    ${swim(`${body(c, "24 60", "C34 44 54 35 76 36 C92 37 103 44 107 54", "107 66", "C102 78 88 87 70 86 C50 85 34 76 24 60", "C46 78 80 82 107 66",
      `${L("M36 53 q5 5 0 10 M44 47 q5 5 0 10 q5 5 0 10 M52 43 q6 5 0 10.5 q6 5 0 10.5 q5 5 0 10 M61 40 q6 5.5 0 11 q6 5.5 0 11 q6 5.5 0 11 M70 39 q6 5.5 0 11 M70 66 q5 5 0 11", c.line, 1.5, .55)}
      ${L("M84 40 C88 46 94 48 101 48 M82 74 C90 74 97 70 105 66", T, 3)}`)}
      ${P("M105 51 C111 54 114 59 113 64 L101 61.5 C100 57 102 53 105 51 Z", IVORY, c.line, 2)}${P("M101 62 L111 64.4 C110 69 107 72 103 72.5 C99 70 99 65 101 62 Z", IVORY, c.line, 2)}${L("M106 54 l1 7 M104 65 l1 5", c.line, 1, .5)}
      ${L("M101 62 Q97 62 95 59", c.line, 1.9)}
      ${P("M80 62 C73 58 65 62 62 70 C70 75 78 72 83 68 Z", T, c.line, 1.9)}${orb(90, 53, 5, "#fff", c.line)}`)}`; },

  // Triggerfish — lozenge body with the eye set far back, locked trigger spine, white belly spots, yellow lips
  triggerfish: (c) => `
    ${wag(fin(c, "M30 55 C22 50 14 45 8 44 C12 54 12 66 8 78 C15 76 23 71 30 66 Z", "M26 58 L12 50 M26 61 L12 61 M26 63 L12 72"))}
    ${fin(c, "M32 50 C34 34 40 26 48 22 C52 28 54 34 60 40 Z", "M40 44 l3 -14 M47 42 l1 -13", tint(c.body, .45))}${fin(c, "M32 70 C34 86 40 94 48 98 C52 92 54 86 60 80 Z", "M40 76 l3 14 M47 78 l1 13", tint(c.body, .45))}
    ${fin(c, "M62 38 L64 12 C68 13 70 16 71 20 L76 38 Z", "M68 34 L67 20")}
    ${swim(`${body(c, "26 60", "C38 46 52 34 68 32 C84 38 98 50 109 60", "110 64", "C100 74 86 90 70 92 C54 86 38 74 26 60", "C42 66 60 66 78 66 C92 66 102 64 110 64",
      `${L("M52 48 q8 6 18 3 M46 55 q9 7 20 4", c.line, 2.2, .35)}${dots([[46, 71, 3], [57, 74, 4], [69, 76, 4.4], [81, 74, 3.8], [62, 83, 3.2], [74, 85, 3], [91, 71, 2.6]], tint(c.body, .85))}`, c.shade)}
      ${P("M108 57 C114 59 114 66 109 67 C104 68 101 65 101 62 C101 59 104 56 108 57 Z", SUN, c.line, 1.9)}${L("M112 62 L104 62", c.line, 1.7)}
      ${P("M70 58 C65 56 60 59 58 64 C64 68 70 66 73 63 Z", tint(c.body, .45), c.line, 1.8)}
      ${orb(80, 48, 5.2, "#fff", c.line)}`)}`,

  // Mahi Mahi — wall of a forehead, one sail fin from brow to tail, tapering golden body speckled blue, deep-forked tail
  mahimahi: (c) => { const B = "#2f9fd0"; return `
    ${wag(fin(c, "M20 62 C14 50 9 38 9 26 C20 34 27 46 31 58 L31 67 C27 78 20 90 9 98 C10 86 14 74 20 62 Z", "", c.body))}
    ${fin(c, "M26 58 C44 48 58 34 74 24 C86 18 98 22 102 34 L96 46 Z", "M54 43 l-1 -3 M63 38 l-2 -5 M71 34 l-2 -8 M80 32 l-1 -9 M89 32 l1 -9", B)}
    ${fin(c, "M32 68 C40 80 52 86 66 84 L64 74 Z", "M42 73 l1 5 M50 76 l1 6", c.shade)}
    ${swim(`${body(c, "18 62", "C38 54 58 46 76 36 C88 30 103 32 108 44 C111 54 110 64 107 71", "107 71", "C98 82 80 82 62 78 C46 74 32 68 18 62", "C44 64 80 66 107 71",
      dots([[40, 59, 1.4], [50, 57, 1.7], [48, 64, 1.4], [59, 54, 1.7], [60, 62, 1.7], [69, 49, 1.8], [70, 59, 1.5], [79, 44, 1.7], [68, 69, 1.5], [57, 69, 1.3], [88, 40, 1.5]], B))}
      ${P("M80 66 C72 66 64 72 60 80 C69 81 78 77 84 71 Z", B, c.line, 1.9)}${L("M86 46 C80 54 80 66 86 75", c.line, 1.6, .6)}
      ${L("M107 72 Q101 73 95 69", c.line, 2.1)}${orb(97, 57, 5, "#fff", c.line)}`)}`; },

  // Grouper — burly ambusher: huge downturned mouth with a thick lower lip, spiny back fin, blotches, paddle tail
  grouper: (c) => { const D = deepen(c.shade, .2); return `
    ${wag(fin(c, "M28 52 C18 46 9 48 7 60 C9 74 18 78 28 72 Z", "M25 57 L12 54 M25 62 L10 62 M25 67 L12 70"))}
    ${fin(c, "M34 48 L36 34 L43 38 L46 28 L53 33 L57 25 L63 31 L68 25 L73 32 L79 28 L84 38 Z", "M46 40 l0 -7 M57 36 l0 -7 M68 36 l0 -7")}${fin(c, "M38 78 C38 90 44 96 54 96 L60 84 Z", "M46 84 l1 7")}
    ${swim(`${body(c, "22 60", "C32 44 50 34 72 34 C90 35 103 45 109 58 L96 68", "111 66", "C110 82 92 92 70 90 C48 88 32 78 22 60", "C44 80 74 84 96 68",
      `${dots([[38, 58, 4], [50, 49, 4.4], [52, 64, 4], [64, 43, 3.8], [64, 57, 4], [40, 70, 2.8], [78, 41, 3.2], [58, 76, 3]], D, .8)}`)}
      ${P("M109 58 L88 67 C94 75 103 77 110 73 C113 69 113 66 111 65 Z", "#7a2732", c.line, 1.8)}
      ${P("M86 68 C94 75 103 75 111 65 C115 69 114 77 108 81 C98 85 88 80 86 68 Z", tint(c.body, .35), c.line, 2.2)}
      ${P("M78 66 C68 60 58 66 56 76 C66 83 76 80 82 74 Z", c.shade, c.line, 2)}${L("M72 70 l-10 3 M73 73 l-8 5", c.line, 1.2, .5)}${orb(91, 49, 5.8, "#fff", c.line)}`)}`; },

  // Coelacanth — living fossil: heavy flecked scales, fins on fleshy stalks, three-lobed tail with a middle tuft
  coelacanth: (c) => { const W = tint(c.body, .75);
    const lobe = (x, y, a, k = 1) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${k})">${fin(c, "M-4 6 C-12 14 -12 26 -5 32 C0 35 8 33 10 27 C13 18 9 10 4 6 Z", "M-2 16 L-5 28 M1 17 L1 30 M4 16 L7 27")}${P("M-6 -6 C-8 4 -6 14 0 18 C6 14 8 4 6 -6 Z", c.body, c.line, 2.2)}</g>`; return `
    ${fit(1, 2.2, 0, `
    ${wag(`${fin(c, "M42 48 C32 36 20 34 11 38 C9 46 11 52 14 56 L34 60 Z", "M34 50 L18 42 M30 54 L15 48")}${fin(c, "M42 74 C32 86 20 88 11 84 C9 76 11 70 14 66 L34 62 Z", "M34 72 L18 80 M30 68 L15 74")}${fin(c, "M22 55 C14 52 8 54 5 61 C8 68 14 70 22 67 Z", "M18 61 L9 61")}`)}
    ${fin(c, "M62 42 C60 30 64 20 72 15 C80 20 86 30 86 40 Z", "M69 38 L69 23 M75 37 L76 22 M80 37 L82 27")}
    ${lobe(46, 47, 165, .75)}${lobe(40, 73, 20, .75)}${lobe(60, 82, 15, .72)}
    ${swim(`${body(c, "16 61", "C28 50 46 40 66 38 C86 37 102 46 110 60", "110 66", "C102 78 88 86 68 85 C46 83 28 72 16 61", "C44 72 80 78 110 66",
      `${L("M36 55 q5 5 0 10 M46 49 q5 5 0 10 q5 5 0 10 M56 45 q6 5.5 0 11 q6 5.5 0 11 M66 43 q6 5.5 0 11 q6 5.5 0 11", c.line, 1.4, .5)}
      ${P("M40 50 l5 1 l-2 4 Z M52 56 l5 0 l-1 4 Z M62 47 l5 1 l-2 4 Z M30 60 l5 -1 l-1 4 Z M44 67 l5 0 l-2 4 Z M70 60 l4 1 l-2 4 Z M58 70 l5 1 l-3 3 Z M74 45 l4 1 l-2 3 Z", W)}`)}
      ${lobe(82, 72, 25, .8)}
      ${L("M84 44 C79 52 78 60 80 68", c.line, 2, .75)}${L("M110 64 Q102 71 92 69", c.line, 2.1)}${orb(94, 54, 5.4, "#dff3a8", c.line)}`)}`)}`; },

  // Electric Eel — thick tapering S-bend with one long ribbon fin below, broad flat head, orange throat, sparks
  electriceel: (c) => { const S = [[9, 60, .6], [13, 42, 6], [27, 30, 8.5], [41, 40, 10.5], [46, 62, 11.5], [55, 82, 12.5], [73, 86, 13], [82, 68, 13], [88, 51, 14.5], [101, 46, 12]];
    const bolt = (x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})">${P("M4 -12 L-6 2 L-1 2 L-4 12 L7 -3 L1 -3 Z", SUN, "#a8741a", 1.6)}</g>`; return `
    ${wag(bolt(64, 28, 1.25) + bolt(21, 82, 1.1) + bolt(106, 88, 1.05))}
    ${swim(`${P(limb([[12, 56, .5], [23, 40, 7], [33, 45, 9], [38, 65, 10.5], [49, 91, 12], [77, 95, 13], [91, 76, 11], [94, 64, 6]]), c.shade, c.line, 2.2)}
      ${L("M29 62l-3 1M31 73l-4 2M36 84l-4 3M44 94l-3 4M55 101l-1 4M67 103l1 4M79 102l3 4M90 94l4 3M96 84l5 1", c.line, 1.4, .55)}
      ${P(limb(S), c.body, c.line, 2.5)}${L("M15 41C22 28 35 28 43 40M50 58C53 71 60 80 71 79C76 76 77 66 80 56", tint(c.body, .45), 2.6, .85)}
      ${P("M112 49C104 55 95 57 86 55C88 63 94 63 99 60.500C107 59 112 55 112 49Z", "#f0a35c")}${L("M112.5 48.500C104 55 95 57 86 55", c.line, 2.1)}
      ${dots([[92, 39, 1.2], [86, 44, 1.2], [83, 50, 1.2], [96, 36.5, 1.1], [39, 50, 1.5], [44, 74, 1.7], [66, 90, 1.7], [78, 82, 1.5], [28, 35, 1.3]], c.line, .7)}<circle cx="110" cy="43.5" r="1.2" fill="${c.line}"/>
      ${orb(101, 43.5, 4.9, "#fff", c.line)}${L("M95 37L106 37.5", c.line, 2)}`)}`; },

  // Piranha — deep stubby body, blunt bulldog face, jutting lower jaw with a saw of triangle teeth, flushed belly
  piranha: (c) => { const R = "#f26b3a"; return `
    ${wag(fin(c, "M30 56 C24 44 16 36 8 32 C12 44 14 54 15 61 C14 70 12 80 8 90 C17 86 25 78 31 66 Z", "M26 57 L13 41 M25 62 L17 62 M26 66 L13 82"))}
    ${fin(c, "M44 38 C44 26 50 18 60 14 C64 20 68 26 76 32 Z", "M53 33 l3 -12 M60 31 l1 -11")}${fin(c, "M34 48 L30 38 L42 42 Z")}${fin(c, "M36 74 C36 86 42 96 52 100 L62 90 Z", "M43 82 l4 10 M50 86 l2 8")}
    ${swim(`${body(c, "26 60", "C34 42 50 30 70 30 C88 31 100 42 104 56 L92 64", "110 66", "C108 84 92 96 72 95 C50 93 34 78 26 60", "C42 72 66 78 92 66 L110 66",
      dots([[48, 48, 1.8], [56, 42, 1.8], [58, 52, 1.8], [66, 46, 1.8], [44, 58, 1.8], [54, 62, 1.8], [68, 58, 1.8], [76, 40, 1.6]], c.line, .5), R)}
      ${P("M104 56 L86 62 C90 72 102 74 111 65 C109 60 107 57 104 56 Z", INK, c.line, 1.8)}
      ${P("M103 57 l-2.4 6 l-3.4 -4 l-2 5 l-3.6 -3 l-1 4 l-2.4 -3 Z", TOOTH)}${P("M111 64 l-3 -4.6 l-2.4 6 l-3 -5 l-2.2 6.4 l-3.4 -4.4 l-1.6 6 l-4 -3.6 C95 74 105 72 111 64 Z", TOOTH)}
      ${P("M86 63 C90 73 102 74 111 64 C115 70 112 80 104 84 C94 86 86 76 86 63 Z", R, c.line, 2.2)}
      ${P("M76 70 C68 66 60 70 58 78 C66 83 74 80 79 75 Z", c.shade, c.line, 1.9)}
      ${orb(87, 49, 6, "#ffe08a", c.line)}${L("M79 41 L93 43", c.line, 2.6)}`)}`; },

  // Betta Fish — small body trailing enormous silk fins: a round veil tail, a high back fin and a long drape below
  bettafish: (c) => { const V = c.shade, D = tint(c.body, .35); return `
    ${fit(1, 1.2, 0, `
    ${wag(`${fin(c, "M54 56 C46 38 30 22 14 20 C18 28 12 32 8 38 C14 44 8 50 6 58 C12 64 7 72 8 80 C15 84 13 92 18 100 C34 100 50 84 56 64 Z", "M46 54 C38 42 28 32 18 27 M44 57 C34 50 22 44 12 42 M43 60 C32 58 20 58 11 60 M44 63 C34 66 22 72 13 78 M47 66 C40 76 30 86 21 92")}`)}
    ${fin(c, "M58 46 C52 32 46 20 48 9 C54 13 58 10 64 13 C70 13 72 20 78 22 C82 30 84 38 86 44 Z", "M64 42 C60 32 55 22 53 15 M71 40 C69 32 66 24 64 18 M78 41 C77 35 75 30 73 25", V)}
    ${fin(c, "M56 68 C46 82 40 96 42 111 C48 108 52 112 58 107 C64 108 66 102 72 100 C78 92 82 84 86 74 Z", "M62 74 C54 84 49 96 48 105 M69 76 C64 86 60 94 59 102 M76 76 C74 84 71 90 69 96", V)}
    ${swim(`${P("M86 72 C88 84 86 94 80 104 C78 94 78 82 80 74 Z", D, c.line, 1.9)}
      ${body(c, "46 60", "C56 48 70 42 84 44 C96 46 106 52 111 58", "111 60", "C105 70 94 77 80 76 C66 75 54 70 46 60", "C64 70 92 74 111 60",
      L("M58 55 q4 4 0 8 M66 50 q5 4.5 0 9 q5 4.5 0 9 M74 48 q5 4.5 0 9 q5 4.5 0 9", c.line, 1.4, .5))}
      ${P("M84 62 C78 58 71 60 68 66 C74 72 81 70 86 67 Z", D, c.line, 1.8)}${L("M90 49 q-4 9 1 18", c.line, 1.6, .7)}
      ${L("M111 59 Q106 64 102 62", c.line, 1.9)}${orb(99, 54, 4.8, "#fff", c.line)}`)}`)}`; },
};

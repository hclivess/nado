// pets-art/freshwaterfish.js — BESPOKE hand-drawn SVG art for the FRESHWATER FISH batch of NADO Pets.
// Each entry: slug -> (c) => "<svg inner markup string>" for <svg viewBox="0 0 120 120">.
// Coat: c.body (main fill), c.shade (fins/accent), c.line (outline). All aquatic => float:true, no floor shadow.
// Side views swimming to the RIGHT; tails and fins are drawn before the body, so their roots stay tucked under it
// while they wag. Fixed accents only for eyes, teeth and true markings (neon stripe, trout band, bluegill breast).
import { INK, belly, tint, deepen } from "../pets-draw.js";

const TOOTH = "#fff"; // teeth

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
export const ART_FRESHWATERFISH = {
  // Largemouth Bass — deep bodied, wide-open bucket mouth reaching past the eye, ragged dark side stripe, notched back fin
  largemouthbass: (c) => { const D = deepen(c.shade, .35); return `
    ${wag(fin(c, "M30 58 C22 48 15 41 7 36 C10 46 13 53 16 60 C13 68 10 76 7 84 C16 79 23 73 31 64 Z", "M26 58 L13 44 M25 61 L18 61 M26 63 L13 76"))}
    ${fin(c, "M46 46 L46 32 L52 34 L55 25 L60 30 L65 24 L69 29 L74 26 L76 42 Z", "M52 42 l0 -6 M60 40 l0 -8 M68 39 l0 -8")}${fin(c, "M30 52 C30 42 36 34 44 33 L48 48 Z", "M37 47 l2 -8 M42 45 l1 -8")}
    ${fin(c, "M36 72 C36 82 40 89 48 91 L54 78 Z", "M43 78 l3 8")}${fin(c, "M60 80 C60 89 64 95 71 96 L74 80 Z", "M66 83 l2 8")}
    ${swim(`${body(c, "25 60", "C34 48 52 39 70 39 C86 39 98 44 106 51 L89 63", "106 80", "C96 87 80 87 66 85 C48 82 34 72 25 60", "C46 72 66 74 84 72",
      P("M28 59 L36 55 L42 59 L49 54 L55 59 L62 54 L68 59 L74 56 L78 60 L72 65 L66 62 L60 66 L54 62 L47 66 L41 62 L34 64 Z", D, "", 0))}
      ${P("M106 50 L87 63 C88 73 96 80 106 81 C104 72 104 60 106 50 Z", "#7a2732", c.line, 2)}${P("M97 72 C101 70 104 72 105 78 C101 78 98 76 97 72 Z", "#e58a8f")}
      ${P("M84 66 C86 76 94 82 106 80 C111 80 112 84 108 87 C96 92 84 84 81 72 Z", tint(c.body, .5), c.line, 2.2)}
      ${P("M74 68 C68 63 60 66 58 74 C65 79 72 78 77 74 Z", c.shade, c.line, 1.9)}${L("M80 45 C74 53 74 62 78 70", c.line, 1.7, .7)}
      ${orb(90, 49, 5.2, "#ffe08a", c.line)}`)}`; },

  // Rainbow Trout — sleek, a rosy band from cheek to tail, freckled all over the back and tail, small adipose fin
  rainbowtrout: (c) => { const D = deepen(c.line, .3), R = "#ec6a86"; return `
    ${wag(fin(c, "M28 58 C20 48 14 42 8 38 C10 48 11 54 11 61 C11 68 10 76 8 84 C15 79 21 73 29 65 Z") + dots([[14, 48, 1.1], [18, 54, 1.1], [15, 60, 1.1], [18, 67, 1.1], [14, 74, 1.1]], D))}
    ${fin(c, "M52 46 C52 36 56 30 64 28 L72 44 Z", "M58 44 l2 -9 M64 43 l1 -10")}${P("M34 51 C31 45 32 41 36 40 C40 42 42 46 41 49 Z", c.shade, c.line, 1.9)}
    ${fin(c, "M36 70 C35 78 38 84 44 86 L49 74 Z", "M42 74 l2 7")}${fin(c, "M58 76 C57 84 60 90 67 91 L70 77 Z", "M63 79 l2 7")}
    ${swim(`${body(c, "23 61", "C36 50 54 42 74 43 C92 44 104 51 111 60", "111 62", "C104 72 90 79 72 79 C52 78 36 71 23 61", "C44 68 74 70 111 62",
      `${P("M24 61 C44 55 70 55 90 58 C95 59 95 65 90 66 C70 68 44 66 24 61 Z", R, "", 0)}
      ${dots([[36, 55, 1.2], [44, 51, 1.4], [50, 54, 1.2], [53, 48, 1.4], [60, 51, 1.3], [62, 46, 1.2], [68, 49, 1.4], [74, 46, 1.2], [76, 51, 1.3], [83, 48, 1.3], [90, 49, 1.1], [44, 68, 1.1], [56, 70, 1.1], [68, 70, 1.1]], D)}`)}
      ${P("M80 68 C73 65 66 68 63 75 C70 79 77 77 82 73 Z", c.shade, c.line, 1.9)}${L("M86 48 C81 55 81 66 86 74", c.line, 1.7, .7)}
      ${L("M110 62 Q103 67 95 65", c.line, 2)}${orb(96, 55, 4.8, "#fff", c.line)}`)}`; },

  // Salmon — spawning male mid-leap: humped back, hooked jaws that no longer close, red-flank body with a darker head
  salmon: (c) => { const D = deepen(c.shade, .25); return `<g transform="translate(11 7) rotate(-24 60 60) scale(.9)">
    ${wag(fin(c, "M22 60 C15 50 9 42 3 37 C6 47 8 54 8 61 C8 69 6 77 3 86 C11 81 17 74 24 66 Z", "M18 59 L8 47 M18 62 L11 62 M18 65 L8 76"))}
    ${fin(c, "M48 42 C48 31 53 25 61 24 L68 40 Z", "M54 40 l2 -10 M60 39 l1 -10")}${P("M28 52 C25 46 26 42 30 40 C35 42 37 46 36 50 Z", c.shade, c.line, 1.9)}
    ${fin(c, "M32 70 C31 79 35 85 41 87 L47 74 Z", "M38 74 l2 8")}${fin(c, "M56 78 C55 87 59 92 66 94 L69 78 Z", "M62 80 l2 9")}
    ${swim(`${body(c, "18 61", "C32 50 46 37 64 37 C80 38 88 46 95 50", "92 70", "C84 80 70 83 58 80 C42 77 28 70 18 61", "C40 71 62 74 92 70",
      dots([[36, 53, 1.5], [44, 48, 1.7], [50, 53, 1.5], [54, 44, 1.6], [62, 48, 1.8], [68, 43, 1.5], [70, 53, 1.5]], c.line, .8))}
      ${P("M86 63 L110 57 L110 72 L92 72 Z", "#7a2732")}
      ${P("M80 43 C90 44 99 48 107 50 C114 51 118 57 115 66 C113 61 110 59 106 59 C100 59 94 61 87 64 C95 69 101 72 105 71 C108 70 108 67 107 64 C112 67 113 75 107 79 C98 82 87 79 77 74 C71 64 73 51 80 43 Z", D, c.line, 2.3)}
      ${P("M106 59 l-1 3.8 l-2.8 -3.4 Z M100 59.6 l-1.4 3.6 l-2.4 -2.6 Z M97 69 l1.4 -3 l2 4 Z", TOOTH)}${L("M87 64 Q84 64 82 61", c.line, 1.8)}
      ${P("M70 66 C63 63 56 66 54 73 C61 77 68 75 73 71 Z", c.shade, c.line, 1.9)}
      ${orb(88, 54, 4.4, "#fff", c.line)}`)}</g>`; },

  // Catfish — big flat head with a wide grin and long trailing whiskers, smooth skin, stiff back spine, forked tail
  catfish: (c) => `
    ${fit(0.98, 1.1, 0, `
    ${wag(fin(c, "M26 56 C18 47 11 41 5 38 C9 48 12 54 13 60 C11 68 9 76 5 85 C13 81 20 74 27 65 Z", "M22 57 L11 46 M22 63 L11 77"))}
    ${fin(c, "M56 42 L62 18 C70 24 74 32 76 40 Z", "M64 38 l2 -12 M70 38 l0 -6")}${P("M34 49 C31 43 32 38 37 36 C42 39 44 43 43 47 Z", c.shade, c.line, 1.9)}
    ${fin(c, "M30 68 C34 80 46 88 60 86 L62 76 Z", "M39 74 l2 6 M47 77 l1 6 M55 79 l1 5")}
    ${swim(`${body(c, "21 60", "C34 48 50 40 68 39 C88 37 104 43 111 56", "112 62", "C112 74 98 84 78 83 C54 82 34 72 21 60", "C44 70 72 76 112 62",
      dots([[42, 53, 1.7], [52, 48, 2], [60, 56, 1.6], [70, 48, 1.8], [50, 61, 1.5], [36, 57, 1.3]], c.shade))}
      ${P("M80 72 C70 70 62 76 60 88 C70 90 80 86 86 78 Z", c.shade, c.line, 2)}${L("M79 45 C73 54 73 66 79 76", c.line, 1.7, .7)}
      ${L("M112 60 C104 67 94 67 87 62", c.line, 2.4)}
      ${[["M108 52 C114 44 113 34 106 28", 2.6], ["M90 66 C84 78 82 92 70 104", 3], ["M97 72 C96 84 100 92 95 102", 2.4], ["M104 71 C106 82 112 86 110 96", 2.4]].map(([d, w]) => L(d, c.line, w)).join("")}
      ${orb(93, 51, 4.6, "#fff", c.line)}`)}`)}`,

  // Carp — heavy humped body covered in big net scales, long back fin, thick downturned lips and two short barbels
  carp: (c) => `
    ${fit(0.99, 0.7, 0, `
    ${wag(fin(c, "M26 57 C19 45 13 37 6 32 C9 44 12 52 13 60 C11 69 9 78 6 90 C14 84 21 77 28 66 Z", "M22 57 L11 42 M21 61 L15 61 M22 65 L11 80"))}
    ${fin(c, "M36 46 C38 40 42 38 46 38 C54 32 60 26 70 18 C76 24 80 30 82 40 Z", "M48 43 l1 -4 M56 40 l2 -8 M64 38 l2 -12 M72 37 l0 -12")}
    ${fin(c, "M36 74 C34 84 38 92 46 95 L52 81 Z", "M42 79 l3 10")}${fin(c, "M60 84 C58 93 62 99 69 101 L74 85 Z", "M65 87 l2 9")}
    ${swim(`${body(c, "21 61", "C34 45 52 35 72 36 C88 38 98 47 106 57", "106 67", "C98 82 84 90 66 88 C46 86 32 74 21 61", "C46 82 78 84 106 67",
      L("M34 55 q5 5 0 10 M42 49 q6 5.5 0 11 q6 5.5 0 11 M50 44 q6.5 6 0 12 q6.5 6 0 12 q6 5 0 10 M59 41 q6.5 6 0 12 q6.5 6 0 12 q6.5 6 0 12 M68 40 q6.5 6 0 12 q6.5 6 0 12 q6.5 6 0 12", c.line, 1.6, .55))}
      ${P("M104 55 C109 57 113 60 112 64 C113 68 110 72 105 71 C102 70 101 57 104 55 Z", tint(c.body, .4), c.line, 2.1)}${L("M112 65 L104 66", c.line, 1.8)}
      ${L("M99 70 C97 76 99 80 96 84 M105 72 C106 77 109 79 109 84", c.line, 2.3)}
      ${P("M80 72 C72 68 64 72 62 81 C70 86 79 83 84 78 Z", c.shade, c.line, 2)}${L("M82 42 C75 52 76 68 84 78", c.line, 1.8, .75)}
      ${orb(93, 54, 5, "#fff", c.line)}`)}`)}`,

  // Yellow Perch — dark saddles tapering down a golden flank, spiky fan of a first back fin, orange lower fins
  yellowperch: (c) => { const O = "#f0812f", D = deepen(c.line, .45); return `
    ${wag(fin(c, "M28 58 C20 49 14 43 7 39 C11 48 13 54 13 61 C12 68 11 75 7 84 C15 79 22 72 29 65 Z", "M24 58 L12 47 M24 64 L12 76"))}
    ${fin(c, "M58 46 L56 34 L61 30 L61 22 L67 25 L70 17 L75 23 L79 19 L82 27 L88 28 L90 44 Z", "M64 42 L62 29 M71 41 L70 25 M78 41 L78 26 M85 43 L84 31")}${fin(c, "M34 53 C34 42 39 35 47 33 C52 36 54 40 55 47 Z", "M41 49 l1 -8 M48 47 l0 -8")}
    ${fin(c, "M36 71 C36 80 40 86 47 88 L52 76 Z", "M42 75 l3 8", O)}${fin(c, "M66 80 C64 89 67 95 74 97 L78 80 Z", "M70 83 l2 8", O)}
    ${swim(`${body(c, "23 61", "C36 49 54 40 74 40 C92 41 104 51 111 60", "111 62", "C104 74 90 83 72 83 C52 82 36 73 23 61", "C46 74 76 78 111 62",
      P("M36 51.5 L42 48.5 L41 66 Z M48 46 L56 43 L53 73 Z M62 41.5 L70 40 L66 77 Z M76 40 L84 41.5 L78 72 Z", D, "", 0).replace("/>", ' opacity=".9"/>'))}
      ${P("M84 68 C77 65 70 68 67 75 C74 79 81 77 86 73 Z", O, c.line, 1.9)}${L("M89 45 C84 53 84 66 89 75", c.line, 1.7, .7)}
      ${L("M110 62 Q104 67 97 65", c.line, 2)}${orb(98, 54, 4.9, "#fff", c.line)}`)}`; },

  // Northern Pike — long ambush torpedo, flat duck-bill snout bristling with teeth, bean spots in rows, fins far back
  northernpike: (c) => { const W = tint(c.body, .7); return `
    ${fit(0.96, 0, 0, `
    ${wag(fin(c, "M22 58 C16 49 11 43 5 39 C8 48 10 54 10 60 C9 67 8 74 5 82 C12 78 18 72 23 64 Z", "M18 58 L9 47 M18 63 L9 74"))}
    ${fin(c, "M26 55 C24 44 27 36 34 33 C40 37 44 43 45 50 Z", "M31 49 l1 -9 M38 48 l-1 -8")}${fin(c, "M27 66 C25 76 28 83 35 86 C41 82 44 77 45 71 Z", "M32 71 l1 9 M38 72 l-1 8")}
    ${fin(c, "M54 72 C53 80 56 85 62 87 L66 73 Z", "M60 76 l1 6")}
    ${swim(`${body(c, "18 61", "C32 52 50 47 66 47 C80 47 88 50 94 54 C100 57 108 57 113 59", "113 60", "L114 65 C104 70 94 75 78 76 C54 77 32 70 18 61", "C44 68 66 70 88 66 L113 65",
      `<g fill="${W}">${[[32, 58], [42, 54], [40, 62], [52, 51], [52, 59], [62, 54], [64, 62], [73, 52], [74, 60], [51, 67]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3" ry="1.5"/>`).join("")}</g>`)}
      ${P("M112 60 L88 62 C94 66 104 67 114 65 Z", "#7a2732", c.line, 1.7)}
      ${P("M110 60.4 l-1.4 3.6 l-1.8 -3.2 Z M104 60.8 l-1.4 3.4 l-1.8 -3 Z M98 61.4 l-1.2 3 l-1.8 -2.6 Z M112.4 65 l-1.4 -3.6 l-2 3.8 Z M106.4 65.8 l-1.4 -3.4 l-2 3.4 Z", TOOTH)}
      ${P("M78 68 C71 65 65 68 62 74 C69 78 75 76 80 73 Z", c.shade, c.line, 1.8)}${L("M83 51 C79 57 79 66 83 73", c.line, 1.7, .7)}
      ${orb(91, 54, 4.6, "#ffe08a", c.line)}`)}`)}`; },

  // Walleye — big moonlit eye like frosted glass, two separate back fins (the first spiny), toothy grin, white tail tip
  walleye: (c) => { const D = deepen(c.shade, .3); return `
    ${wag(fin(c, "M27 56 C20 46 13 38 5 33 C10 44 12 52 13 60 C12 69 10 79 6 90 C15 84 22 76 28 66 Z", "M23 56 L11 42 M22 61 L15 61 M23 65 L16 74") + P("M12.6 72 C11.4 78 9 84 6 90 C12 86 17 81 21 75 Z", "#fff", c.line, 1.8))}
    ${fin(c, "M52 53 L50 34 L56 36 L58 26 L64 31 L68 22 L73 30 L79 25 L82 35 L87 36 L88 49 Z", "M57 47 L54 38 M65 46 L62 33 M73 45 L71 32 M81 45 L79 34")}${P("M52 50 L51 43 L58 46 L58 50 Z", INK)}${fin(c, "M31 54 C29 44 31 35 38 30 C45 34 49 40 50 48 Z", "M36 50 L36 37 M42 48 L41 36")}
    ${fin(c, "M36 72 C35 82 38 90 45 94 C50 90 53 84 54 77 Z", "M41 77 l2 11 M47 78 l0 9")}${fin(c, "M62 80 C61 90 65 97 72 99 C76 94 78 87 78 80 Z", "M67 84 l3 10 M73 84 l0 8")}
    ${swim(`${body(c, "22 60", "C35 51 54 45 74 44.6 C91 44 103 49 113 59", "109 71", "C98 78 84 81 68 80 C47 79 33 71 22 60", "C42 73 78 77.6 109 71",
      `<g opacity=".55">${P("M34 54.6 L43 50.8 L42 62 L37 65 Z M50 48.4 L60 46 L57 62 L51 66 Z M67 45 L78 45 L74 60 L67 63 Z", D)}</g>${L("M38 62 q3 2.6 6 0 M48 70 q3 2.6 6 0 M56 66 q3 2.6 6 0 M62 72 q3 2.6 6 0 M44 53 q3 2.6 6 0 M60 54 q3 2.6 6 0", c.line, 1.5, .55)}`)}
      ${P("M113 59 C106 64 98 66 91 65 C95 71 102 74 109 71 C112 70 113 68 111 66 Z", "#7a2732", c.line, 2.1)}${P("M110.6 61 l-.6 5 l-3 -3.4 Z M103.6 64 l-1 3.8 l-2.4 -3 Z M108.6 71 l-1.6 -4 l-2 4.4 Z M101 71.6 l-.8 -3.4 l-2.2 2.4 Z", TOOTH)}
      ${P("M81 70 C73 65 64 68 59 77 C67 83 77 81 84 76 Z", c.shade, c.line, 2)}${L("M77 71 L66 76 M78 74 L70 78", c.line, 1.2, .5)}${L("M83 45 C77 54 78 67 86 77", c.line, 1.8, .75)}
      <g class="blink"><circle cx="95" cy="53.6" r="7.6" fill="#e6f8f4" stroke="${c.line}" stroke-width="1.6"/><circle cx="95.6" cy="53.6" r="5.5" fill="#7fc4c0"/><circle cx="96" cy="53.6" r="3.4" fill="${INK}"/><circle cx="93.4" cy="50.8" r="2" fill="#fff"/></g>${L("M88 46.4 Q95 42.6 102 47", c.line, 2)}`)}`; },

  // Bluegill — dinner-plate panfish: tiny mouth, black ear flap, glowing orange breast, faint bars, joined back fin
  bluegill: (c) => { const O = "#f39a3d"; return `
    ${wag(fin(c, "M30 58 C22 48 15 42 8 39 C11 48 13 54 13 61 C13 68 11 75 8 84 C16 80 23 73 31 65 Z", "M26 58 L13 47 M25 61 L17 61 M26 64 L13 76"))}
    ${fin(c, "M30 48 C30 34 36 26 44 25 L48 17 L54 21 L59 13 L65 19 L71 14 L76 21 L83 20 L88 36 Z", "M42 40 l1 -9 M51 34 l1 -11 M60 31 l1 -11 M69 30 l0 -10 M77 31 l0 -7")}
    ${fin(c, "M32 74 C32 88 38 97 50 100 L60 88 Z", "M41 83 l3 9 M49 86 l1 9")}${fin(c, "M66 90 C64 98 68 105 75 107 L80 88 Z", "M71 92 l2 8")}
    ${swim(`${body(c, "24 60", "C30 42 48 28 68 28 C88 29 102 44 110 58", "110 64", "C104 80 88 94 68 94 C46 93 30 78 24 60", "C52 74 74 78 90 74 C98 72 106 68 110 64",
      L("M42 40 C39 52 39 68 43 80 M54 33 C50 48 50 72 55 88 M66 31 C62 44 62 58 64 66", deepen(c.shade, .1), 4.6, .75), O)}
      ${P("M82 72 C74 67 62 70 58 80 C67 86 78 83 86 78 Z", c.shade, c.line, 1.9)}
      ${P("M76 50 C68 50 64 55 67 60 C71 64 78 62 80 56 Z", INK, c.line, 1.8)}${L("M84 40 C79 47 80 54 80 60 C80 66 83 72 88 76", c.line, 1.8, .75)}
      ${L("M110 61 Q105 65 101 62", c.line, 2)}${orb(94, 52, 5.4, "#fff", c.line)}`)}`; },

  // Crappie — paper-thin and peppered with ink-dark speckles, dished brow, upturned mouth, matching tall fins above and below
  crappie: (c) => { const D = deepen(c.line, .35); return `
    ${fit(1, 1.2, 0, `
    ${wag(fin(c, "M26 57 C19 49 13 44 6 41 C9 49 11 54 11 60 C11 67 9 73 6 81 C14 77 20 71 27 64 Z") + dots([[13, 50, 1.2], [18, 56, 1.2], [14, 61, 1.2], [18, 66, 1.2], [13, 72, 1.2]], D))}
    ${fin(c, "M28 53 C24 38 30 22 44 14 C56 16 68 26 72 38 Z", "M36 45 L36 27 M46 40 L46 21 M56 37 L56 24") + dots([[41, 30, 1.4], [51, 30, 1.4], [33, 38, 1.2], [61, 32, 1.2]], D)}
    ${fin(c, "M28 68 C24 82 30 98 44 105 C56 102 64 94 68 84 Z", "M36 76 L36 92 M46 81 L46 98 M56 84 L56 95") + dots([[41, 88, 1.4], [51, 90, 1.4], [33, 82, 1.2]], D)}
    ${swim(`${body(c, "20 60", "C30 46 46 32 64 32 C78 33 84 46 94 48 C102 49 108 50 111 53", "109 62", "C106 78 88 91 66 91 C46 90 30 76 20 60", "C46 82 80 84 109 62",
      dots([[34, 54, 1.6], [42, 48, 2], [50, 42, 1.8], [60, 38, 2], [70, 40, 1.8], [40, 60, 2], [50, 54, 2.2], [59, 48, 2], [69, 50, 2], [48, 66, 1.8], [58, 61, 2.1], [67, 60, 1.8], [40, 70, 1.6], [56, 74, 1.9], [48, 78, 1.5], [66, 71, 1.6], [77, 45, 1.5], [66, 82, 1.4], [78, 80, 1.4]], D, .85))}
      ${P("M80 70 C72 66 65 70 62 78 C70 82 78 80 83 76 Z", c.shade, c.line, 1.9)}${L("M82 46 C76 56 77 68 84 78", c.line, 1.8, .75)}
      ${L("M111 54 C106 57 101 62 97 69", c.line, 2.2)}${orb(93, 56, 5.8, "#fff", c.line)}`)}`)}`; },

  // Sturgeon — long armoured body with rows of bony plates, upturned shovel snout, barbels and mouth beneath, shark tail
  sturgeon: (c) => { const B = tint(c.body, .55); return `
    ${fit(0.95, 0, 4, `${wag(fin(c, "M24 60 C18 46 12 34 4 24 C18 28 28 40 33 54 L33 66 C28 72 21 77 13 79 C16 72 20 66 24 60 Z", "", c.body))}
    ${fin(c, "M32 53 C30 43 32 37 38 33 C43 38 46 44 47 49 Z", "M37 48 l1 -7")}${fin(c, "M36 71 C34 79 36 84 42 87 L48 74 Z", "M41 75 l1 6")}
    ${swim(`${P("M47 49 l3 -8 l6 6 l4 -9 l6 8 l5 -9 l6 9 l6 -7 l4 9 Z", B, c.line, 1.9)}
      ${body(c, "20 60", "C34 50 52 45 70 45 C84 45 92 48 98 51 C104 53 109 51 114 46", "114 47", "C115 53 112 59 106 64 C98 72 84 78 68 77 C48 76 32 70 20 60", "C44 70 72 73 92 66 C102 63 110 56 114 47",
      [33, 42, 51, 60, 69].map((x, i) => P(`M${x} ${n1(55.6 - i * .4)} l4 -3.4 l4 3.4 l-4 3.8 Z`, B, c.line, 1.4)).join("") + [40, 50, 60, 70].map((x, i) => P(`M${x} ${66 + (i ? 2 : 0)} l3.4 -2.4 l3.4 2.4 l-3.4 2.6 Z`, "#fff", c.line, 1.2)).join(""))}
      ${L("M99 67 q-1 5 -4 8 M103 64.6 q0 5 -2 9 M107 61.6 q1 5 0 8", c.line, 2)}${P("M92 70 C88 72 87 76 90 78 C94 78 96 74 95 69 Z", tint(c.body, .3), c.line, 1.7)}
      ${P("M80 69 C72 67 66 72 63 80 C71 83 79 79 84 74 Z", c.shade, c.line, 1.9)}${L("M83 49 C78 55 78 65 82 72", c.line, 1.8, .7)}
      ${orb(92, 56, 4, "#fff", c.line)}`)}`)}`; },

  // Alligator Gar — crocodile-snouted tube in diamond armour, two rows of fangs, back fins set right by the round tail
  alligatorgar: (c) => `
    ${fit(0.97, 0.6, 0, `
    ${wag(fin(c, "M26 54 C16 46 7 48 5 58 C5 70 14 76 27 69 Z", "M23 57 L10 53 M23 61 L8 61 M23 66 L11 69"))}
    ${fin(c, "M28 54 C24 44 26 36 33 32 C40 36 44 42 46 49 Z", "M33 48 l0 -9 M39 47 l-1 -7")}${fin(c, "M28 69 C24 78 26 86 33 90 C40 86 44 80 46 74 Z", "M33 75 l0 9 M39 76 l-1 7")}
    ${fin(c, "M52 75 C50 83 53 88 59 90 L64 76 Z", "M57 79 l1 6")}
    ${swim(`${body(c, "18 61", "C32 53 48 50 64 50 C74 50 81 51 87 54 L110 56 C114 57 114 60 112 60", "112 61", "L112 66 C104 68 96 69 88 70 C80 74 66 75 56 75 C40 74 28 69 18 61", "C40 70 62 71 84 66 L112 65",
      L("M30 57 L42 71 M36 53 L52 73 M43 50 L62 74 M51 48.6 L70 73 M60 48 L74 66 M68 48 L76 58 M30 66 L43 50 M37 70 L55 48 M46 73 L66 48 M56 75 L75 51 M66 74 L77 60", c.line, 1.5, .5))}
      ${P("M112 60.5 L84 62 C92 67 102 67 112 65.5 Z", "#7a2732", c.line, 1.7)}
      ${P("M110 60 l-1.4 4.4 l-2 -4 Z M104 60.4 l-1.4 4.2 l-2 -4 Z M98 60.8 l-1.4 4 l-2 -3.8 Z M92 61.2 l-1.2 3 l-1.8 -2.8 Z M107 66.4 l-1.4 -4 l-2 4.2 Z M101 66.8 l-1.4 -4 l-2 4 Z M95 66.8 l-1.4 -3.4 l-2 3 Z", TOOTH)}
      ${P("M74 68 C67 66 61 69 58 76 C65 79 72 77 77 73 Z", c.shade, c.line, 1.8)}${L("M77 50 C73 57 73 66 77 73", c.line, 1.7, .75)}
      ${dots([[108, 57.6, 1]], c.line)}${orb(86, 55, 4.2, "#ffe08a", c.line)}`)}`)}`,

  // Tilapia — thick-set cichlid: one long spiny back fin ending in a point, even bars, barred square tail, full pale lips
  tilapia: (c) => { const W = tint(c.body, .4); return `
    ${wag(fin(c, "M28 54 C21 47 15 43 9 42 C8 54 8 68 9 80 C16 78 22 74 29 67 Z") + L("M13 46 C12 56 12 68 13 76 M18 48 C17 56 17 67 18 74 M23 52 C22 58 22 64 23 70", W, 1.6, .7))}
    ${fin(c, "M88 40 L84 28 L79 31 L75 23 L70 28 L65 21 L60 27 L55 22 L50 30 L44 28 C38 28 28 26 20 30 C24 36 28 42 34 50 Z", "M42 41 L36 31 M50 38 L49 32 M60 35 L59 29 M70 34 L70 30", W)}
    ${fin(c, "M58 84 C50 92 38 96 26 94 C28 88 32 80 36 74 Z", "M43 80 L36 89 M50 83 L44 90", W)}${fin(c, "M64 84 C60 94 62 102 68 106 C74 100 77 92 78 84 Z", "M69 88 l0 10", W)}
    ${swim(`${body(c, "24 60", "C34 44 50 34 70 34 C90 35 100 46 108 58", "108 66", "C100 82 86 88 68 88 C48 87 34 76 24 60", "C46 80 78 84 108 66",
      L("M38 50 L38 70 M48 42 L47 78 M59 38 L58 81 M70 37 L69 66 M80 38 L80 48", W, 3.6, .75), tint(c.body, .6))}
      ${P("M80 66 C72 60 62 64 56 74 C66 80 78 78 84 73 Z", c.shade, W, 1.8)}${L("M88 42 C82 52 83 68 89 78", W, 1.8, .8)}
      ${P("M106 57 C111 58 113 61 111 63 C113 66 110 70 106 69 C102 67 102 59 106 57 Z", W, c.line, 1.9)}${L("M111 63 L104 63.4", c.line, 1.6)}
      ${orb(95, 53, 5.2, "#ffe08a", c.line)}`)}`; },

  // Arowana — ruler-straight back, drawbridge mouth with two chin feelers, mirror scales, fins swept to the tail
  arowana: (c) => { const W = tint(c.body, .45); return `
    ${fit(0.95, 0, 0, `${wag(fin(c, "M20 50 C10 46 5 50 4 58 C4 68 9 76 20 74 C26 72 28 66 28 60 Z", "M22 56 L9 54 M22 61 L8 62 M22 66 L10 70"))}
    ${fin(c, "M62 46 C50 34 34 32 24 36 C24 44 26 50 28 54 Z", "M51 45 L43 38 M42 47 L35 38 M34 50 L29 40")}${fin(c, "M66 76 C54 90 36 92 24 86 C22 78 24 72 26 66 Z", "M55 78 L46 85 M45 76 L36 85 M36 73 L28 81")}
    ${swim(`${body(c, "18 58", "C32 49 48 45 64 45 L100 44 C105 44 109 45 111 47", "111 47", "C108 58 102 68 92 73 C82 79 66 80 52 77 C36 74 26 67 18 58", "C44 72 78 74 94 66 C102 60 108 54 111 47",
      `${[[34, 54, 1], [44, 50, 2], [55, 48, 2], [66, 47, 2], [77, 47, 2]].map(([x, y, n]) => L(`M${x} ${y} q6 6 0 12 ${n > 1 ? "q6 6 0 12" : ""}`, c.line, 1.7, .6)).join("")}${L("M37 58 q3 3 1 6 M47.5 53 q3 3.4 1 7 M58.5 51 q3 3.4 1 7 M69.5 50 q3 3.4 1 7 M47.5 65 q3 3.4 1 6 M58.5 63 q3 3.4 1 7 M69.5 62 q3 3.4 1 7", W, 1.6, .9)}`)}
      ${L("M111 47 C107 54 102 58 96 61", c.line, 2.3)}${L("M108 55 C112 52 113 46 112 40 M106 58 C113 58 116 54 116 48", c.line, 2.1)}
      ${P("M88 70 C80 70 72 78 64 94 C76 94 88 86 94 74 Z", c.shade, c.line, 2)}${L("M84 72 L72 89", c.line, 1.2, .5)}${L("M88 48 C83 56 84 66 89 73", c.line, 1.8, .75)}
      ${orb(98, 51.6, 4.6, "#fff", c.line)}`)}`)}`; },

  // Discus — an upright plate of a fish: ring of fin around a round body, rippling turquoise lines, dark bars, ruby eye
  discus: (c) => { const T = "#3cc7c4", D = deepen(c.line, .1); return `
    ${wag(fin(c, "M26 53 C19 46 13 43 7 42 C9 50 9 72 7 80 C14 79 20 76 27 69 Z", "M23 56 L11 49 M22 61 L12 61 M23 66 L11 73"))}
    ${fin(c, "M22 50 C22 28 38 11 62 10 C76 10 86 16 92 26 L88 40 Z", "M34 42 L27 32 M40 34 L35 24 M48 28 L45 17 M57 24 L56 13 M67 23 L68 13 M76 25 L80 17")}${fin(c, "M22 72 C22 94 38 111 62 112 C74 112 84 106 90 98 L86 82 Z", "M34 80 L27 90 M40 88 L35 98 M48 94 L45 105 M57 98 L56 109 M67 99 L68 109 M76 97 L79 104")}
    ${swim(`${body(c, "23 61", "C23 38 42 22 64 22 C86 23 102 40 110 58", "110 64", "C102 84 86 100 64 100 C42 100 23 84 23 61", "C30 80 48 90 66 90 C84 88 100 78 110 64",
      `${L("M36 43 C34 55 34 67 37 80 M48 31 C45 50 45 72 49 92 M61 27 C58 48 58 74 62 96", D, 4.2, .45)}
      ${L("M30 50 q6 -5 12 0 t12 0 t12 0 M29 60 q6 -5 12 0 t12 0 t12 0 M31 70 q6 -5 12 0 t12 0 t12 0 M40 38 q6 -5 12 0 t12 0 t10 0 M42 81 q6 -5 12 0 t12 0 t8 0 M96 44 q-8 1 -12 -4 M96 74 q-6 -3 -10 1", T, 2.3)}
      ${L("M88 30 C86 46 86 74 88 90", D, 4.2, .4)}`)}
      ${P("M82 62 C74 57 67 60 64 68 C71 74 79 72 84 68 Z", c.shade, c.line, 1.9)}
      ${L("M110 60 Q106 65 102 63", c.line, 2)}${orb(93, 53, 5.6, "#e8483b", c.line)}`)}`; },

  // Neon Tetra — tiny and big-eyed: electric blue stripe from nose to fin, glowing red below it on the rear half
  neontetra: (c) => { const N = "#25c4f0", R = "#ea3b42"; return `
    ${wag(fin(c, "M32 58 C23 48 16 41 8 36 C11 46 14 54 15 61 C14 69 11 77 8 87 C17 82 24 75 33 65 Z", "M28 58 L14 45 M28 65 L14 78", tint(c.body, .35)))}
    ${fin(c, "M54 42 C52 31 55 24 62 19 C70 25 74 32 75 40 Z", "M60 38 l1 -11 M67 37 l-2 -9", tint(c.body, .35))}${P("M36 50 C33 44 34 40 38 38 C43 41 45 45 44 48 Z", tint(c.body, .35), c.line, 1.9)}
    ${fin(c, "M36 73 C34 85 38 94 46 98 C49 91 54 86 60 83 Z", "M42 78 l2 11 M49 81 l-1 8", tint(c.body, .35))}
    ${swim(`${body(c, "25 61", "C36 48 52 38 72 38 C92 39 105 49 111 60", "111 63", "C106 76 92 86 72 86 C52 85 36 74 25 61", "C50 80 86 84 111 63",
      `${P("M25 61 C40 58 54 60 68 62 L66 86 C50 84 36 74 25 61 Z", R)}${P("M30 57 C44 49 62 46 84 48 C94 49 102 51 107 54 L111 60 C98 57 86 58 74 61 C58 64 40 63 27 62 Z", N)}${L("M42 55 C56 51 70 50 82 51.6", "#c9f5ff", 2.2)}`)}
      ${P("M80 70 C73 66 67 69 64 76 C71 80 78 78 82 75 Z", tint(c.body, .35), c.line, 1.8)}
      ${L("M111 64 Q106 69 101 67", c.line, 2)}${orb(94, 56, 8.6, "#fff", c.line)}`)}`; },

  // Molly — plump little livebearer carrying an enormous spangled sail of a back fin, small upturned mouth, round tail
  molly: (c) => { const W = tint(c.body, .7), sp = [[42, 30], [50, 24], [59, 20], [69, 18], [46, 38], [55, 32], [64, 28], [74, 26], [80, 34], [70, 36], [60, 40]]; return `
    ${fit(1, 1.7, 0, `
    ${wag(fin(c, "M30 56 C20 44 9 44 6 56 C4 68 8 80 18 80 C25 78 29 72 32 67 Z", "M26 59 L12 51 M25 63 L9 63 M26 67 L13 74") + dots([[15, 57, 1.4], [18, 64, 1.4], [15, 70, 1.4]], W))}
    ${fin(c, "M38 56 C28 44 28 28 36 18 C52 8 74 6 90 12 C92 22 90 36 88 48 Z", "M46 46 L40 24 M55 43 L52 16 M65 42 L65 12 M75 42 L79 12") + dots(sp.map(([x, y]) => [x, y, 1.5]), W)}
    ${fin(c, "M42 80 C40 90 44 98 52 101 L60 86 Z", "M48 85 l3 9")}${P("M68 86 C66 94 69 100 75 102 C78 96 79 90 79 85 Z", c.shade, c.line, 2)}
    ${swim(`${body(c, "26 62", "C36 50 52 42 72 42 C90 43 102 50 110 57", "110 62", "C106 78 92 90 72 90 C50 89 36 76 26 62", "C48 80 84 82 110 62",
      dots([[42, 60, 1.4], [50, 54, 1.4], [52, 64, 1.4], [60, 58, 1.4], [62, 49, 1.4], [68, 65, 1.4], [71, 53, 1.4], [44, 69, 1.3]], W))}
      ${P("M82 68 C75 64 68 67 65 74 C72 79 80 77 85 73 Z", c.shade, c.line, 1.9)}${L("M86 47 C81 55 81 66 87 76", c.line, 1.7, .7)}
      ${L("M110 59 Q107 65 101 65", c.line, 2.1)}${orb(97, 56, 5.2, "#fff", c.line)}`)}`)}`; },

  // Oscar — bulky cichlid with ember-orange marbling, big rounded fins, puffy lips and a ringed eye-spot by the tail
  oscar: (c) => { const O = "#f58a2e"; return `
    ${fit(0.98, 1.1, 0, `
    ${wag(fin(c, "M26 52 C16 43 7 47 5 60 C6 74 16 80 27 70 Z", "M22 56 L10 52 M22 61 L8 61 M22 66 L11 71"))}
    ${fin(c, "M88 38 C78 28 64 24 52 27 C38 24 24 26 20 36 C22 44 28 50 34 54 Z", "M34 44 L27 34 M43 40 L38 30 M53 36 L51 30 M64 34 L64 29")}${fin(c, "M80 84 C70 94 58 96 48 95 C34 98 22 94 20 84 C22 76 28 72 34 68 Z", "M34 77 L27 86 M43 82 L38 92 M53 86 L51 93")}
    ${swim(`${body(c, "20 61", "C28 44 48 32 70 32 C90 33 102 44 108 56", "108 68", "C102 82 88 91 70 91 C48 90 28 78 20 61", "C46 86 84 88 108 68",
      L("M40 52 C44 46 50 50 48 56 C46 62 52 66 56 60 M58 40 C64 38 68 44 63 48 C60 52 66 56 71 52 M42 70 C48 68 50 74 56 72 C60 70 64 74 60 79 M66 66 C70 62 74 66 72 72 M78 40 C80 46 76 50 80 56 M74 80 C78 76 84 78 86 74", O, 3.4), tint(c.body, .35))}
      ${`<circle cx="32" cy="59" r="6" fill="${INK}" stroke="${O}" stroke-width="2.4"/>`}
      ${P("M82 68 C74 61 63 65 59 75 C67 83 78 81 86 76 Z", c.shade, c.line, 2)}
      ${P("M105 55 C111 56 114 60 111 63 C114 66 111 72 106 71 C101 69 101 57 105 55 Z", tint(c.body, .3), c.line, 2)}${L("M111 63 L102 64", c.line, 1.8)}
      ${orb(94, 52, 5.4, O, c.line)}`)}`)}`; },

  // Bichir — ancient snake-bodied fish with a saw of little separate flag fins, tube nostrils and paddle arms, in an S-swim
  bichir: (c) => { const D = deepen(c.shade, .35), sail = (x, y, a, k = 1) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${k})">${P("M-4 4 L-5 -13 Q3 -13 6 -5 L6 4 Z", c.shade, c.line, 1.9)}${L("M-1.6 1 L-1.6 -9", c.line, 1.2, .5)}</g>`; return `<g transform="translate(2.2 2) scale(.975)">
    ${wag(fin(c, "M20 45 C24 34 20 20 10 15 C3 22 3 38 10 50 Z", "M15 43 L11 24 M12 44 L7 32 M17 41 L17 27"))}
    ${swim(`${[[24, 57, 48, .8], [32, 62, 24, .92], [41, 63, 4, 1], [50, 60, -12, 1.05], [59, 55.6, -18, 1.05], [68, 51, -18, 1], [77, 47.6, -12, .9]].map((a) => sail(...a)).join("")}
      ${P("M32 78 C28 85 30 92 37 95 C43 92 47 87 47 81 Z", c.shade, c.line, 2)}${L("M36 82 l1 8 M41 83 l-1 6", c.line, 1.2, .5)}
      ${P("M96 72 C100 78 100 82 104 86 C110 90 112 96 109 101 C102 101 95 96 93 88 Z", c.shade, c.line, 2)}
      ${body(c, "9 41", "C13 34 20 36 22 44 C25 56 36 62 48 58 C62 53 74 43 90 42 C102 42 111 48 113 57", "112 63", "C108 72 98 76 86 76 C72 77 62 84 48 85 C28 86 12 66 9 41", "C20 70 34 78 50 75 C66 72 80 68 112 63",
      `<g opacity=".7">${P("M12 46 L21 42 L23 48 L14 55 Z M20 64 L28 55 L33 58.6 L27 72 Z M39 60 L46 59 L48 73 L41 75 Z M54 56 L61 53 L65 69 L58 72 Z M70 49 L77 46 L80 62 L74 66 Z", D)}</g>${L("M34 69 q3 2.6 6 0 M50 66 q3 2.6 6 0 M66 58 q3 2.6 6 0 M26 58 q2 2.6 5 1", c.line, 1.4, .5)}`)}
      ${P("M78 68 C73 70 71 75 73 80 C68 85 66 93 70 101 C80 101 87 95 88 86 C91 80 88 71 82 68 Z", c.shade, c.line, 2.1)}${L("M76 86 L73 96 M80 87 L79 97 M84 86 L84 93", c.line, 1.2, .55)}${P("M79 67 C73 69 71 76 74 82 C79 85 85 84 88 79 C89 73 86 67 79 67 Z", c.body, c.line, 2)}
      ${L("M88 46 C83 52 83 61 87 67", c.line, 1.8, .7)}${L("M108 50 q5 -1 6 -6", c.line, 4)}${L("M108 50 q5 -1 5.6 -5", c.body, 1.4)}
      ${L("M112 62 C106 67 99 67 94 63", c.line, 2.3)}${orb(99, 53, 5, "#ffe08a", c.line)}${L("M94 47.4 Q99 44.6 104 47.6", c.line, 1.8)}`)}</g>`; },

  // Paddlefish — a long flat oar for a nose, small eye at its root, basket mouth hanging wide open beneath, shark tail
  paddlefish: (c) => `
    ${fit(0.94, 1, 2, `${wag(fin(c, "M22 62 C16 48 10 36 4 26 C17 31 26 43 31 56 L31 68 C26 74 19 79 11 81 C14 74 18 68 22 62 Z", "", c.body))}
    ${fin(c, "M30 55 C28 45 30 38 37 34 C42 40 45 46 46 51 Z", "M35 50 l1 -8")}${fin(c, "M34 73 C32 81 34 87 41 90 L47 76 Z", "M39 77 l1 7")}
    ${swim(`${body(c, "18 62", "C30 51 44 46 58 46 C70 46 78 49 86 50 C96 50 104 46 110 46 C116 47 117 57 110 60 C102 62 94 58 82 61", "82 61", "L64 65 C67 75 75 79 85 76 C83 86 70 87 57 83 C42 80 28 72 18 62", "C38 72 56 77 68 78 C76 80 82 79 85 76", dots([[90, 54, .9], [96, 53, .9], [102, 52, .9], [108, 51, .9], [99, 57, .9], [105, 56, .9], [111, 55, .9]], c.line, .8))}
      ${P("M82 61 L64 65 C67 75 75 79 85 76 C88 71 87 65 82 61 Z", "#7a2732", c.line, 2)}${L("M69 67 C70 72 73 75 76 77 M74 65.4 C75 71 78 74 81 76", "#e58a8f", 1.7)}
      ${P("M62 54 C56 60 46 65 36 66 C42 74 54 76 63 73 C60 68 60 60 62 54 Z", c.shade, c.line, 1.9)}
      ${orb(76, 54, 4, "#fff", c.line)}`)}`)}`,
};

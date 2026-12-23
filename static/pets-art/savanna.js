// pets-art/savanna.js — bespoke hand-drawn SVG art for AFRICAN / SAVANNA & EXOTIC MAMMALS.
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120. Palette-driven:
//   c.body (main coat) · c.shade (markings, mane) · c.line (outline). Horns, tusks and claws are fixed ivory; the zebra
//   and the panda wear their coat colour as the stripes and the patches on white. Every animal is one silhouette with
//   the near legs in it, in a pose of its own. The hoofed animals use the shared parts in hoofed.js.
import { INK, ceye, deepen, lum, pom, tint, tube, belly } from "../pets-draw.js";
import { hoof, face, profile, horn, pair, ear, tail, look, fillp, line, shape, flip, HORN, HORNL, DARKH, DARKL, HOOF, WHITE, BLACK } from "./hoofed.js";

const IVORY = "#f3ead6", IVORYL = "#8f7c58", BARK = "#8a6a48", BARKL = "#54402c", LEAF = "#6f9f52", LEAFL = "#436b34";
// a far leg, a shade darker, standing behind the body
const farLeg = (c, x, y, w, y2 = 106) => shape(`M${x - w / 2 - 1} ${y}L${x - w / 2} ${y2 - 6}Q${x - w / 2 - 2} ${y2} ${x - w / 2 + 2} ${y2}L${x + w / 2 - 1} ${y2}Q${x + w / 2 + 2} ${y2} ${x + w / 2} ${y2 - 6}L${x + w / 2 + 1} ${y}Z`, deepen(c.body, 0.2), c.line);
// toe lines on a paw centred on x
const toes = (c, P, y = 107) => line(P.map((x) => `M${x - 2} ${y - 4}v3.4M${x + 2} ${y - 4}v3.4`).join(""), c.line, 1.4);
const n1 = (v) => +(+v).toFixed(1);
// a cat's muzzle: two pale pads, nose, mouth and whisker dots, the nose at (x,y)
const catNose = (c, x, y, r = 5.6, pad = belly(c), nose = "#c9736e") => `<g fill="${pad}"><ellipse cx="${n1(x - r * 0.75)}" cy="${n1(y + 4)}" rx="${r}" ry="${n1(r * 0.85)}"/><ellipse cx="${n1(x + r * 0.75)}" cy="${n1(y + 4)}" rx="${r}" ry="${n1(r * 0.85)}"/><ellipse cx="${x}" cy="${n1(y + 8)}" rx="${n1(r * 0.7)}" ry="${n1(r * 0.6)}"/></g>
  ${shape(`M${n1(x - 3.4)} ${n1(y - 1.6)}Q${x} ${n1(y - 3)} ${n1(x + 3.4)} ${n1(y - 1.6)}Q${n1(x + 2)} ${n1(y + 2)} ${x} ${n1(y + 2.4)}Q${n1(x - 2)} ${n1(y + 2)} ${n1(x - 3.4)} ${n1(y - 1.6)}Z`, nose, INK, 1)}${line(`M${x} ${n1(y + 2.4)}v2.4M${n1(x - 5)} ${n1(y + 5.4)}Q${n1(x - 2)} ${n1(y + 8)} ${x} ${n1(y + 4.8)}Q${n1(x + 2)} ${n1(y + 8)} ${n1(x + 5)} ${n1(y + 5.4)}`, INK, 1.4)}
  <g fill="${deepen(pad, 0.45)}"><circle cx="${n1(x - 7)}" cy="${n1(y + 3)}" r=".7"/><circle cx="${n1(x - 6)}" cy="${n1(y + 5.6)}" r=".7"/><circle cx="${n1(x + 7)}" cy="${n1(y + 3)}" r=".7"/><circle cx="${n1(x + 6)}" cy="${n1(y + 5.6)}" r=".7"/></g>`;
const catEars = (c, x, y, dx, r, inner = tint(c.body, 0.6)) => [-1, 1].map((s) => `<circle cx="${x + s * dx}" cy="${y}" r="${r}" fill="${c.body}" stroke="${c.line}" stroke-width="2.2"/><circle cx="${x + s * dx}" cy="${y + 0.6}" r="${(r * 0.55).toFixed(1)}" fill="${inner}"/>`).join("");
// rosettes: broken rings with a tinted heart
const rosettes = (P, r, s, f) => P.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${s}" stroke-width="2" stroke-dasharray="4.8 1.9"/>`).join("");
const dots = (P, r, f) => `<g fill="${f}">${P.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}</g>`;

export const ART_SAVANNA = {
  // ── Lion — standing proud with one far leg forward, a great two-layer mane of curling locks round a broad face, tail tuft held high
  lion: (c) => { const mane = deepen(c.shade, 0.18), locks = (n, R, k) => Array.from({ length: n }, (_, i) => { const p = (a, r) => `${n1(r * Math.sin(a))} ${n1(-r * Math.cos(a) * 1.04)}`, s = 6.2832 / n, a = i * s; return `${i ? "" : `M${p(a, R * k)}`}Q${p(a + s * 0.3, R * 1.04)} ${p(a + s * 0.95, R)}Q${p(a + s * 0.85, R * 0.94)} ${p(a + s, R * k)}`; }).join("") + "Z"; return `
    <g class="tail-wag">${tube("M102 60C114 58 113 44 107 36", c.body, c.line, 4.6)}${shape("M106 40C97 34 98 22 106 12C109 18 115 20 114 28C114 34 111 39 106 40Z", mane, c.line, 2.2)}</g>
    <g class="breathe">${shape("M36 70C32 84 28 92 25 99L20 102Q18 107 23 107H34Q38 106 38 101L50 76ZM72 78C74 88 72 94 68 99L63 102Q61 107 66 107H77Q81 106 81 100L92 80Z", deepen(c.body, 0.22), c.line, 2.2)}
      ${shape("M40 44C62 42 86 44 97 50C108 55 111 66 107 78C106 84 103 86 105 92L102 101Q103 108 98 108H86Q82 107 84 102L91 98C91 92 88 88 83 85C76 86 66 87 58 85L56 100Q57 108 51 108H39Q35 107 37 102L42 98L38 80Z", c.body, c.line, 2.4)}
      ${fillp("M58 78C68 80 76 80 83 84.6C76 85 66 85.8 58 83.8Z", belly(c))}${line("M85 62C96 64 98 76 92 84M68 50q8 0 14 2", c.shade, 2.2)}${toes(c, [47, 94])}</g>
    <g class="head-tilt"><g transform="translate(42 46) scale(.98)">${shape(locks(13, 37, 0.8), mane, c.line, 2.4)}<path d="${locks(11, 27.6, 0.82)}" fill="${c.shade}"/>
      ${catEars(c, 0, -18, 15.6, 6.2)}${shape("M-19 -6C-19 -18 -10 -21 0 -21C10 -21 19 -18 19 -6C19 4 15 8 12 13C10 20 5 22 0 22C-5 22 -10 20 -12 13C-15 8 -19 4 -19 -6Z", c.body, c.line, 2.3)}
      ${fillp("M-4 -8Q0 -11 4 -8L5.4 6H-5.4Z", tint(c.body, 0.32))}${line("M-14.6 -11Q-10 -14 -5 -10.6M14.6 -11Q10 -14 5 -10.6", c.line, 2.2)}
      ${catNose(c, 0, 7, 6.8)}${look(c, -9.6, -3.4, 3.9)}${look(c, 9.6, -3.4, 3.9)}</g></g>`; },

  // ── Tiger — prowling, head low under the shoulder hump and a far paw reaching, black stripes, white cheeks and belly, ringed tail
  tiger: (c) => { const K = BLACK, B = "M46 42C54 32 66 35 74 40C86 38 98 38 104 48C110 58 109 70 105 78C104 84 106 87 107 92L103 101Q104 108 99 108H87Q83 107 85 102L93 98C93 91 89 86 84 82C76 86 66 88 58 86L55 100Q56 108 50 108H37Q33 107 35 102L41 98L37 82C33 68 36 52 46 42Z"; return `
    <g class="tail-wag">${tube("M102 50C113 48 113 33 105 26C101 22 95 23 94 28", c.body, c.line, 6)}${line("M105.4 44.6l4.6 3M106.6 38l5.4-.6M104 29l3.2-4.2M98.8 27l-.6-5", K, 2.8)}</g>
    <g class="breathe">${shape("M34 70C30 82 22 88 14 91Q8 95 11 100Q13 102 18 101L27 100C38 96 44 90 50 80ZM72 78C72 88 68 94 63 99L58 102Q56 107 61 107H72Q76 106 77 101L90 86Z", deepen(c.body, 0.22), c.line, 2.2)}
      ${fillp(B, c.body)}${fillp("M37 78C50 76 72 74 84 82C76 86 66 88 58 86L57 92C50 92 44 92 40 92Z", WHITE)}
      ${fillp("M59 35.4L65 36Q67 50 62 60Q57 48 59 35.4ZM71 38.6L77 39.4Q79 54 73 66Q69 52 71 38.6ZM84 39L90 38.8Q92 52 86 63Q82 50 84 39ZM97 41L102 45.4Q102 53 95 60Q95 50 97 41ZM107.4 58L108 65Q100 72 92 71Q101 67 107.4 58ZM105.4 78L104.6 83.4Q98 86 92 83Q99 82.6 105.4 78ZM106 89L105 95Q100 95 96 92Q102 92 106 89ZM38 86L39.6 91Q46 92 51 88Q44 88.6 38 86ZM57 89L56 94.6Q51 96 46 94.6Q52 93 57 89Z", K)}
      ${shape(B, "none", c.line, 2.4)}${line("M84 66Q92 72 90 82", c.line, 1.8)}${toes(c, [45, 95])}</g>
    <g class="head-tilt"><g transform="translate(-3 6)">${catEars(c, 36, 28, 15, 6.6, WHITE)}
      ${shape("M16 44C15 30 25 25 36 25C47 25 57 30 56 44L60 50L56 53L58 59L52 60C50 66 43 70.6 36 70.6C29 70.6 22 66 20 60L14 59L16 53L12 50Z", c.body, c.line, 2.4)}
      ${fillp("M17.6 48Q24 51 26 57L26 65.6Q21.6 62.6 20.6 58.8L16 58L18 53ZM54.4 48Q48 51 46 57L46 65.6Q50.4 62.6 51.4 58.8L56 58L54 53ZM22.6 40Q26 33.6 32 37.6L30 41ZM49.4 40Q46 33.6 40 37.6L42 41Z", WHITE)}
      ${fillp("M34.4 26h3.2l-1 9.6h-1.2ZM28.4 27.4l2.8-.8Q31.4 32 34 35.4Q29 33.4 28.4 27.4ZM43.6 27.4l-2.8-.8Q40.6 32 38 35.4Q43 33.4 43.6 27.4ZM16.4 42L23.4 46L15.4 47.4ZM55.6 42L48.6 46L56.6 47.4ZM17.4 53L23 54.4L16.6 57.6ZM54.6 53L49 54.4L55.4 57.6Z", K)}
      ${catNose(c, 36, 54, 6.2, WHITE)}${look(c, 26.6, 45, 3.8)}${look(c, 45.4, 45, 3.8)}</g></g>`; },

  // ── Leopard — draped along a branch with the legs hanging, rosettes, a long spotted tail hanging down ──────────
  leopard: (c) => { const K = lum(c.body) < 0.35 ? tint(c.body, 0.4) : deepen(c.shade, 0.45), hrt = c.shade, far = deepen(c.body, 0.22), leaf = (x, y, a) => `<path transform="translate(${x} ${y}) rotate(${a})" d="M0 0Q6 -6 14 0Q6 6 0 0Z" fill="${LEAF}" stroke="${LEAFL}" stroke-width="1.8"/>`; return `
    <g class="tail-wag">${tube("M98 62C113 66 111 84 104 92C99 99 103 107 109 106", c.body, c.line, 5.6)}${line("M104.4 70l4-3.2M105.8 77.6l5 .4M103.8 85.6l4.2 2.8M99.8 94l5 1.4M102 102l4.4-2.4", K, 2.6)}</g>
    <g class="breathe">${shape("M52 74C56 84 56 90 57 95Q57 102 63 102H67Q73 101 72 95L70 74ZM70 74C68 82 66 86 68 90L74 91Z", far, c.line, 2.2)}
      ${shape("M34 58C40 40 58 38 72 44C86 38 102 44 106 58C109 70 104 80 96 82H42C32 80 30 68 34 58Z", c.body, c.line, 2.4)}
      ${rosettes([[60, 46.6], [71, 50], [82, 47.6], [93, 50.4], [65, 57], [76, 60], [87, 57.6], [59, 67], [69, 68]], 3.2, K, hrt)}</g>
    ${line("M12 86C34 78 70 84 98 79L108 76.6", BARKL, 13)}${line("M12 86C34 78 70 84 98 79L108 76.6", BARK, 8.6)}${line("M22 82.4q6-1.4 12-1.4M60 82q8 .4 14 0M14 86.4q3-1 5-1.4", BARKL, 1.4)}${leaf(14, 92, 70)}${leaf(20, 90, 30)}
    <g class="breathe">${shape("M38 62C34 74 36 84 34 92L30 99Q28 108 36 108H42Q49 108 48 100L50 90C52 82 58 76 59 66", c.body, c.line, 2.3)}${shape("M76 66C80 54 98 50 105 62C108 72 102 80 97 85L94 99Q94 108 87 108H81Q74 107 76 99L81 90C76 84 73 76 76 66Z", c.body, c.line, 2.3)}
      ${rosettes([[84, 65], [95, 64], [88, 75], [98, 73.6]], 3, K, hrt)}${dots([[41, 76], [48, 74], [43, 84], [38, 92], [46, 92], [85, 84], [92, 83], [84, 92], [90, 92]], 1.5, K)}${line("M36 103.6v3.6M41.4 103.6v3.6M81.6 103.6v3.6M87 103.6v3.6", c.line, 1.4)}</g>
    <g class="head-tilt"><g transform="translate(0 1)">${catEars(c, 34, 32, 14.4, 6.2)}
      ${shape("M14 48C13 34 22 29 34 29C46 29 55 34 54 48C54 56 50 60 47 64C44 71 39 72.4 34 72.4C29 72.4 24 71 21 64C18 60 14 56 14 48Z", c.body, c.line, 2.4)}
      ${dots([[34, 34], [28, 35.4], [40, 35.4], [31, 39], [37, 39], [18.4, 52], [21.6, 57.4], [49.6, 52], [46.4, 57.4], [21, 38.6], [47, 38.6]], 1.4, K)}
      ${line("M20.6 43Q25 39.6 29.6 42.6M47.4 43Q43 39.6 38.4 42.6", c.line, 1.9)}${catNose(c, 34, 58, 6.2)}${look(c, 25, 49, 3.9)}${look(c, 43, 49, 3.9)}</g></g>`; },

  // ── Cheetah — sitting tall and slim on watch, small head with black tear lines, solid spots, a ringed white-tipped tail ─
  cheetah: (c) => flip(`
    <g class="tail-wag">${tube("M90 102C106 106 113 94 106 82C101 72 104 62 111 60", c.body, c.line, 5)}${line("M105 95l5 3M106 86.6l5-1.4M101.6 77l5-1.6M102.4 68l4.6 1.8", BLACK, 2.8)}${line("M110.4 60.2l.6-.2", WHITE, 4.6)}</g>
    <g class="breathe">${shape("M34 64C33 80 32 90 30 99L25 102Q23 107 28 107H38Q41 106 41 101L48 76Z", deepen(c.body, 0.22), c.line, 2.2)}
      ${shape("M32 40C28 54 31 66 37 76L40 99L35 102Q33 108 38 108H49Q53 107 52 101L55 86C58 92 60 97 58 101Q55 108 61 108H88C102 106 104 90 95 76C86 62 72 56 64 48C60 44 58 40 57 34Z", c.body, c.line, 2.4)}
      ${fillp("M33 46C40 54 44 62 45 74C46 84 45 92 43 98L41 98L38.6 76C32 66 30.6 56 33 46Z", belly(c))}${line("M66 99C62 84 72 74 84 78M58 101.6Q66 97 73 100", c.line, 2.1)}
      ${dots([[52, 50], [58, 54], [53, 59], [61, 62], [68, 60], [55, 68], [64, 70], [73, 67], [81, 70], [56, 77], [87, 78], [72, 82], [80, 85], [90, 87], [72, 91], [82, 95], [92, 96], [49, 82], [49, 91]], 1.8, BLACK)}${line("M42 104.4v3M46.6 104.4v3M61.6 104.4v3M66 104.4v3", c.line, 1.4)}</g>
    <g class="head-tilt"><g transform="translate(43 31)">${catEars(c, 0, -15.6, 13, 5.4)}
      ${shape("M-18 -1C-18 -13 -10 -18 0 -18C10 -18 18 -13 18 -1C18 7 13 10 11 14C9 21 5 22.6 0 22.6C-5 22.6 -9 21 -11 14C-13 10 -18 7 -18 -1Z", c.body, c.line, 2.4)}
      ${dots([[0, -14], [-5.4, -12.6], [5.4, -12.6], [-2.8, -9], [2.8, -9], [-14, 5], [14, 5], [-13, -8], [13, -8]], 1.2, BLACK)}
      ${catNose(c, 0, 8.6, 5.4, belly(c), "#4a3a34")}${line("M-5 1.4Q-4.4 7 -8.4 14M5 1.4Q4.4 7 8.4 14", BLACK, 2.2)}${look(c, -8.6, -1, 3.8)}${look(c, 8.6, -1, 3.8)}</g></g>`),

  // ── Elephant — wide fan ears, a trunk curling up at the tip, ivory tusks, column legs with toenails ───────────
  elephant: (c) => `
    <g class="tail-wag">${line("M102 46Q112 54 110.4 74", c.line, 5)}${line("M102 46Q112 54 110.4 74", c.body, 2)}${shape("M109 73Q106.6 80 110 84Q113.6 80 111.8 73Z", BLACK, c.line, 1.4)}</g>
    <g class="breathe">${farLeg(c, 69, 80, 13)}${farLeg(c, 84, 80, 13)}
      ${shape("M40 40Q60 24 84 32Q106 40 107 66L106 101Q108 108 101 108L88 108Q83 108 84 101L83 88Q72 93 61 89L61 101Q62 108 56 108L43 108Q38 108 39 101L38 70Z", c.body, c.line, 2.4)}
      ${line("M88 62Q97 68 96 82M43 100h12M88 100h13", c.shade, 2)}${fillp("M42.6 107a2.6 2.6 0 0 1 5 0ZM48.6 107a2.6 2.6 0 0 1 5 0ZM88 107a2.6 2.6 0 0 1 5 0ZM94.6 107a2.6 2.6 0 0 1 5 0Z", IVORY)}</g>
    <g class="head-tilt">${shape("M28 26Q10 16 7.6 38Q7 60 19 70Q28 68 29 54Z", c.body, c.line, 2.4)}${fillp("M25 32Q13 26 12 40Q12 56 20 64Q25 60 25 50Z", c.shade, 0.8)}
      ${shape("M55 26Q76 14 81 36Q83 60 70 73Q59 70 55 56Z", c.body, c.line, 2.4)}${fillp("M59 32Q72 24 76 38Q78 56 69 67Q61 62 59 52Z", c.shade, 0.8)}
      ${shape("M33 62Q31 74 24 78Q28 81 33 78Q39 73 40 63ZM51 62Q53 74 60 78Q56 81 51 78Q45 73 44 63Z", IVORY, IVORYL, 1.8)}
      ${shape("M25 36Q27 16 42 16Q57 16 59 36Q60 50 53 59Q50 66 50 80Q50 97 36 98Q23 98 21 86Q24 82 29 85Q31 90 36 89Q40 87 39 78Q38 66 32 60Q24 50 25 36Z", c.body, c.line, 2.4)}
      ${line("M38 62q5 2 10 0M39.6 69q5 2 9 0M40.6 76q4 2 8 0M40.6 83q4 2 7.6 1M35 26q7-4 14 0", c.shade, 1.9)}
      ${look(c, 33.4, 43, 3.8)}${look(c, 50.6, 43, 3.8)}</g>`,

  // ── Giraffe — a long sloping neck with a short mane, crazy-paving patches, two furry horns, sloping back ───────
  giraffe: (c) => { const P = deepen(c.shade, 0.22); return `
    ${tail(c, 94, 68, 22, BLACK, 2.6)}
    <g class="breathe">${shape("M44 24Q51 27 53 38Q57 50 64 59L58 60Q48 46 44 24Z", P, c.line, 1.8)}${hoof(c, { nx: 41, ny: 24, nw: 11, wx: 64, wy: 60, rx: 95, ry: 69, cx: 41, cy: 72, by: 84, sag: 0, bd: 1, fl: 48, hl: 88, lw: 6.4, under: null,
      on: () => fillp("M39 32L45 31L47 37L40 39ZM40 42L48 40L51 47L43 50ZM42 53L51 50L55 56L52 61L43 60ZM44 63L52 64L53 72L45 74ZM56 61L64 61.6L67 69L60 73L55.6 69ZM67.6 63L76 65L76 71L70 71ZM56 75L64 74L67 81L58 83L54 80ZM70 74L78 74L78 82L70 81.6ZM80 66L88 68L88 74L81 74ZM81 77L89 77L91 84L83 85ZM91 71L96 73L96 80L92 80ZM45 78L51 77L51 85L46 86ZM86 88L92 87L91.6 94L88 94ZM45.6 89L50.6 88L50.4 94L46 94Z", P) })}</g>
    <g class="head-tilt">${tube("M36 13L34.6 8.8", c.body, c.line, 3)}${tube("M42 13.6L43 9", c.body, c.line, 3)}${fillp("M33 9a2 2 0 0 1 3.6-1l-.4 1.6ZM41 9a2 2 0 0 1 4 0l-.4 1.4Z", BLACK)}
      ${ear(c, 44.6, 20, 13, 6, 0.36)}${profile(c, 36.6, 21, { l: 19, dp: 8, drop: 7, cheek: 11, back: 9, brow: 7, r: 3.6 })}${fillp("M40 27.4l4-1.6-.4 4-3 1Z", P)}</g>`; },

  // ── Zebra — white with bold stripes in the coat colour, a bristling striped mane and a dark muzzle ─────────────
  zebra: (c) => { const z = { ...c, body: tint(c.body, 0.93) }, S = c.body; return `
    ${tail(z, 97, 62, 24, S, 3.2)}
    <g class="breathe">${shape("M40 26Q50 21 56 31Q63 40 66 55L57 57Q52 42 42 34Z", z.body, c.line, 2)}${fillp("M46 25L51 26L47 33L44 31ZM54.4 29L58 34L52 39L49.6 35.6ZM60 38L62.6 44L56 47L54 42.6ZM63.8 47.4L65.4 53L58 54L57 50Z", S)}
      ${hoof(z, { nx: 42, ny: 37, nw: 18, wx: 62, wy: 56, rx: 96, ry: 58, cx: 37, cy: 71, by: 84, sag: 3, fl: 46, hl: 89, lw: 7.4, under: null, far: tint(c.body, 0.72), foot: deepen(c.body, 0.3),
        on: () => fillp("M50 41L54 46Q45 50 36 58L35.4 53Q43 46 50 41ZM57 49L62 53Q50 59 38 70L36.6 65Q47 55 57 49ZM66 56L71 57.4Q66 70 56 84L51 84Q61 70 66 56ZM60 58Q56 68 45 78L41 76Q53 66 60 58ZM76 58L80.6 58.4Q78 72 71 84.6L66 84.6Q73 72 76 58ZM85 57.4L90 57.6Q90 63 82 70Q80 75 79 79L76 82Q80 68 85 57.4ZM95 60L98.4 64Q93 71 82 79Q86 70 95 60ZM98.6 70L98.4 75.4Q92 80 83.6 83.6Q90 77 98.6 70ZM97 81L95.4 86Q91 88.6 87 88Q92 86 97 81ZM42.4 85L50.6 87.4V90.4L42.4 88.4ZM42.4 92.4L50.4 94.4V97.4L42.4 95.6ZM85 92L93.4 91V94L85 95ZM85 98.4L93 97.4V100L85 101Z", S) })}</g>
    <g class="head-tilt">${ear(z, 45, 28, 14, -62, 0.36, S)}${ear(z, 38, 27, 14, -92, 0.36, S)}
      ${profile(z, 36, 40, { l: 21, dp: 9.6, drop: 9, bulge: 1, cheek: 14, back: 11, muzzle: deepen(S, 0.1), nose: tint(c.body, 0.7),
        on: fillp("M35.4 28.6L39 29L36 34L33 32.6ZM42 30L46 34L41.6 37ZM27 34.6L30.6 32.6L31 38L28 40ZM22 39.4L25 37L27 43L24.4 46ZM47.6 40L47.6 44L40 46.4ZM47 48L44.6 51.6L36 48.6ZM39 53.6L34.6 54.4L31 49ZM30 55.4L26.6 56L26 49.6ZM18.6 43L20.6 41L23 48L21 51Z", S) })}</g>`; },

  // ── Rhino — a tank with folded hide, head carried low, a long front horn and a short one behind it ─────────────
  rhino: (c) => `
    <g class="tail-wag">${tube("M104 56Q111 62 108 72", c.body, c.line, 2.4)}${shape("M106.4 70Q104 77 107.4 80Q111 77 109.6 70Z", BLACK, c.line, 1.4)}</g>
    <g class="breathe">${farLeg(c, 68, 84, 11)}${farLeg(c, 82, 84, 11)}
      ${shape("M44 42Q54 28 66 37Q84 34 98 44Q109 54 107 76L106 101Q108 108 102 108L90 108Q86 108 87 101L85 90Q72 97 61 91L61 101Q62 108 56 108L44 108Q39 108 40 101L38 84Q32 70 36 54Z", c.body, c.line, 2.4)}
      ${line("M64 38Q74 58 63 82M87 41Q79 60 90 78M41 88q9 4 19 2M86 90q9 2 18-1", c.shade, 2.2)}${dots([[72, 52], [77, 60], [72, 68], [96, 60], [99, 70], [80, 74]], 1.2, c.shade)}
      ${fillp("M44 107a2.6 2.6 0 0 1 5 0ZM50.4 107a2.6 2.6 0 0 1 5 0ZM90.4 107a2.6 2.6 0 0 1 5 0ZM96.6 107a2.6 2.6 0 0 1 5 0Z", IVORY)}</g>
    <g class="head-tilt">${ear(c, 49, 43, 14, -52, 0.42)}${ear(c, 41, 43, 14, -98, 0.42)}
      ${shape("M25 60Q25 50 29.4 43Q32 51 35 55Z", HORN, HORNL, 2)}${shape("M11 72Q7 50 14 32Q18 50 26 63Z", HORN, HORNL, 2)}${line("M12.4 62l7-3.4M11.8 55l4.6-1.6", HORNL, 1.3)}
      ${shape("M55 48Q47 38 37 46Q32 55 23 60Q9 66 9 77Q10 87 21 87Q30 88 38 86Q53 84 58 70Q60 57 55 48Z", c.body, c.line, 2.4)}
      ${line("M47 74Q53 66 50 56M33 53q4-3 7-2", c.shade, 2)}<ellipse cx="14.4" cy="73.4" rx="2" ry="2.6" fill="${c.line}"/>${line("M12 81Q20 84 28 79", INK, 1.7)}${look(c, 36, 62, 3.8)}</g>`,

  // ── Hippo — barrel body on short legs, eyes and small ears on top, a vast muzzle with two blunt tusks ──────────
  hippo: (c) => { const m = tint(c.body, 0.35); return `
    <g class="tail-wag">${shape("M102 60Q112 62 109 74Q104 76 103 68Z", c.body, c.line)}</g>
    <g class="breathe">${farLeg(c, 70, 90, 12)}${farLeg(c, 81, 90, 10)}
      ${shape("M46 46Q82 32 100 52Q110 66 106 86L106 101Q108 108 101 108L88 108Q83 108 84 101L83 96Q72 100 61 97L61 101Q62 108 56 108L42 108Q37 108 38 101L36 80Z", c.body, c.line, 2.4)}
      ${fillp("M60 91Q74 95 84 90L83.4 95Q72 99 61.4 96Z", c.shade)}${line("M88 70Q96 74 95 86M74 48q9-1 15 5", c.shade, 2)}${fillp("M43 107a2.6 2.6 0 0 1 5 0ZM49.6 107a2.6 2.6 0 0 1 5 0ZM89 107a2.6 2.6 0 0 1 5 0ZM95.6 107a2.6 2.6 0 0 1 5 0Z", IVORY)}</g>
    <g class="head-tilt">${catEars(c, 40, 32, 16, 5.4, "#d99a9a")}
      ${shape("M24 44Q23 33 31 32Q35 32 37 34L43 34Q45 32 49 32Q57 33 56 44Q57 53 64 59Q73 69 68 81Q61 93 40 93Q19 93 12 81Q7 69 16 59Q23 53 24 44Z", c.body, c.line, 2.4)}
      ${fillp("M18 61Q40 53 62 61Q71 70 66.6 80Q60 91.6 40 91.6Q20 91.6 13.4 80Q9 70 18 61Z", m)}
      ${shape("M27 79.6L28 87Q31 88 32.6 86L33 80.6ZM53 79.6L52 87Q49 88 47.4 86L47 80.6Z", "#fffaf0", IVORYL, 1.4)}${line("M15 75Q26 82 40 80.6Q54 82 65 75", INK, 2)}
      <ellipse cx="30" cy="66" rx="3.4" ry="2.4" fill="${c.line}"/><ellipse cx="50" cy="66" rx="3.4" ry="2.4" fill="${c.line}"/>${dots([[22, 71], [25, 74], [58, 71], [55, 74]], 1, c.line)}
      ${look(c, 31, 43, 3.8)}${look(c, 49, 43, 3.8)}</g>`; },

  // ── Cape Buffalo — horns meeting in a heavy boss, sweeping down and up again, drooping ears, bull shoulders ────
  capebuffalo: (c) => `
    ${tail(c, 98, 60, 24, BLACK, 3.4)}
    <g class="breathe">${hoof(c, { nx: 42, ny: 46, nw: 30, wx: 66, wy: 44, rx: 98, ry: 55, cx: 32, cy: 72, by: 86, sag: 3, bd: 3, fl: 45, hl: 90, lw: 9.4, foot: BLACK, under: null,
      on: () => fillp("M34 78Q60 86 84 78L83 82Q66 92 50 89L38 88Z", c.shade) + line("M66 56Q74 66 68 80M88 62Q82 70 88 80", c.shade, 2.2) })}</g>
    <g class="head-tilt">${ear(c, 52, 50, 18, 26, 0.4)}${ear(c, 28, 50, 18, 154, 0.4)}
      ${face(c, 40, 52, { w: 13.4, l: 32, mw: 9.4, r: 3.8, top: 10, muzzle: deepen(c.shade, 0.35), nose: "#1c1a1c", ex: 8.8, on: line("M36 60v8M44 60v8", c.shade, 2) })}
      ${pair(40, () => horn([[41, 37], [52, 35], [62, 44], [69.4, 40], [69, 28], [62, 20]], 15, 2, DARKH, DARKL, 4, 0.5))}${line("M40 31v11", DARKL, 1.8)}</g>`,

  // ── Meerkat — sentry on a mound, bolt upright with paws on the belly, dark eye patches, a thin propping tail ───
  meerkat: (c) => { const D = deepen(c.shade, 0.4); return `
    <g class="tail-wag">${tube("M72 90Q90 98 101 82", c.body, c.line, 4)}${line("M99 85.4L101 82", D, 4)}</g>
    ${shape("M16 110Q20 97 40 96L82 96Q102 98 106 110Z", "#b9854f", "#74502d")}${line("M28 104h8M84 103h9", "#74502d", 1.8)}
    <g class="breathe">${shape("M48 42Q42 58 39 74Q37 90 43 98L37 101Q35 105 40 105L55 105Q58 103 57 99L63 99Q62 103 65 105L80 105Q85 105 83 101L77 98Q83 90 81 74Q78 58 72 42Z", c.body, c.line, 2.4)}
      ${fillp("M53 48Q46 66 47 80Q49 93 60 93Q71 93 73 80Q74 66 67 48Z", belly(c))}${line("M41.6 76l4 1.6M41 82l4.6 1.4M41.6 88l4.6.6M78.4 76l-4 1.6M79 82l-4.6 1.4M78.4 88l-4.6.6", c.shade, 2)}
      ${tube("M48 55Q42 67 54 72", c.body, c.line, 5)}${tube("M72 55Q78 67 66 72", c.body, c.line, 5)}${line("M54 70.4l3 .6M54 73l3 .8M66 70.4l-3 .6M66 73l-3 .8", D, 1.4)}${line("M41.6 102v2.6M46 102v2.6M74 102v2.6M78.4 102v2.6", c.line, 1.3)}</g>
    <g class="head-tilt">${shape("M42.6 27Q35 25 36.6 33Q39 38 44 36ZM77.4 27Q85 25 83.4 33Q81 38 76 36Z", D, c.line)}
      ${shape("M40 29Q41 10 60 10Q79 10 80 29Q80 38 72 42Q67 53 60 53Q53 53 48 42Q40 38 40 29Z", c.body, c.line, 2.4)}
      ${fillp("M52 40Q60 34 68 40Q66 51.6 60 51.8Q54 51.6 52 40Z", belly(c))}<g fill="${D}"><ellipse cx="50" cy="29" rx="6.6" ry="6"/><ellipse cx="70" cy="29" rx="6.6" ry="6"/></g>
      <g class="blink"><ellipse cx="50.6" cy="29" rx="4.2" ry="4.5" fill="#fff"/><ellipse cx="69.4" cy="29" rx="4.2" ry="4.5" fill="#fff"/></g>${ceye(51, 29, 3.2)}${ceye(69, 29, 3.2)}
      ${fillp("M56 40.4Q60 38 64 40.4Q63 44.6 60 44.8Q57 44.6 56 40.4Z", INK)}${line("M56.6 47.4Q58.6 49 60 46.6Q61.4 49 63.4 47.4", INK, 1.4)}</g>`; },

  // ── Warthog — a long flat face with cheek warts and curling tusks, a floppy mane, the tail held straight up ─────
  warthog: (c) => `
    <g class="tail-wag">${line("M97 58Q104 44 101 26", c.line, 5.4)}${line("M97 58Q104 44 101 26", c.body, 2.6)}${shape("M99.6 28Q95 18 102 11Q108 19 102.6 28Z", BLACK, c.line, 1.6)}</g>
    <g class="breathe">${hoof(c, { nx: 44, ny: 50, nw: 26, wx: 66, wy: 49, rx: 98, ry: 56, cx: 34, cy: 74, by: 88, sag: 1, bd: 3, fl: 47, hl: 90, lw: 7.4, foot: BLACK, under: c.shade,
      on: () => line("M70 62l3 5M80 58l3 5M76 72l3 5M88 66l2 5M64 72l2 5", c.shade, 2) })}
      ${shape("M46 34Q56 34 62 42L70 40L71 46L80 45L79 51L88 52L82 57Q70 53 62 57Q60 66 55 71L50 62Z", deepen(c.shade, 0.35), c.line, 2)}</g>
    <g class="head-tilt">${ear(c, 47, 40, 16, -34, 0.42)}${ear(c, 29, 40, 16, 214, 0.42)}
      ${shape("M28 70Q14 74 13 62Q13 56 17 53Q17 63 28 62ZM48 70Q62 74 63 62Q63 56 59 53Q59 63 48 62Z", IVORY, IVORYL, 1.9)}
      ${shape("M24 42Q27 32 38 32Q49 32 52 42Q53 50 50 57Q52 66 51 76Q51 86 38 86Q25 86 25 76Q24 66 26 57Q23 50 24 42Z", c.body, c.line, 2.4)}
      ${shape("M25 53Q17 52 19 58Q22 62 27 60ZM51 53Q59 52 57 58Q54 62 49 60Z", c.shade, c.line, 1.8)}
      ${shape("M27 73Q38 68 49 73Q51 84 38 84.6Q25 84 27 73Z", tint(c.shade, 0.35), c.line, 1.8)}<ellipse cx="34" cy="77" rx="1.8" ry="2.4" fill="${INK}"/><ellipse cx="42" cy="77" rx="1.8" ry="2.4" fill="${INK}"/>
      ${line("M34 54v10M42 54v10", c.shade, 2)}${shape("M31 33Q34 23 38 27Q43 22 45 33Q42 38 40 34Q38 40 36 34Q33 38 31 33Z", deepen(c.shade, 0.35), c.line, 1.8)}${look(c, 31, 46, 3.5)}${look(c, 45, 46, 3.5)}</g>`,

  // ── Gorilla — a silverback on his knuckles: huge arms, a tall crest, a silver saddle and short back legs ───────
  gorilla: (c) => { const skin = tint(c.body, 0.3), sil = tint(c.body, 0.55); return `
    <g class="breathe">${shape("M30 56Q16 78 16 98Q14 107 21 107L32 107Q37 106 35 98L44 74Z", deepen(c.body, 0.2), c.line)}${farLeg(c, 77, 84, 11)}
      ${shape("M34 42Q50 20 70 34Q92 46 101 64Q107 78 103 90Q103 95 106 100Q109 108 101 108L87 108Q81 108 83 101Q84 93 78 85Q70 87 64 84Q60 94 60 100Q63 108 55 108L40 108Q33 108 35 99Q32 82 30 64Z", c.body, c.line, 2.4)}
      ${fillp("M66 35Q90 46 100 65Q104 74 102.6 80Q92 82 84 70Q74 60 60 54Q62 42 66 35Z", sil)}${line("M72 46l5 5M82 54l4 6M92 66l2 6M70 54l5 4", c.body, 2)}
      ${line("M63 82Q66 70 60 58M84 88Q80 78 87 74", c.line, 2)}${fillp("M37 100Q48 97 58.6 100Q60.6 107 55 107L40 107Q35 107 37 100ZM85 101Q95 98 104.6 101Q107 107 101 107L87 107Q83 107 85 101Z", skin)}${line("M43 102v4.6M48.4 102v4.6M53.8 102v4.6M91 102.6v4M96 102.6v4M101 102.6v4", c.line, 1.5)}</g>
    <g class="head-tilt">${shape("M18 42Q13 41 14 47Q16 52 20 50ZM58 42Q63 41 62 47Q60 52 56 50Z", skin, c.line)}
      ${shape("M18 44Q18 24 28 14Q38 6.6 48 14Q58 24 58 44Q58 66 38 67Q18 66 18 44Z", c.body, c.line, 2.4)}
      ${fillp("M22 40Q23 32 31 32Q36 32 38 35Q40 32 45 32Q53 32 54 40Q55 46 50 50Q54 54 52 59Q48 65.6 38 65.6Q28 65.6 24 59Q22 54 26 50Q21 46 22 40Z", skin)}
      ${line("M23.6 37Q30 32 38 37Q46 32 52.4 37", c.body, 3.4)}${line("M34 52.4Q38 47 42 52.4", c.line, 2)}<ellipse cx="35.4" cy="53" rx="1.8" ry="1.4" fill="${INK}"/><ellipse cx="40.6" cy="53" rx="1.8" ry="1.4" fill="${INK}"/>${line("M30 59.4Q38 63 46 59.4", INK, 1.8)}
      ${look(c, 30.4, 43, 3.4)}${look(c, 45.6, 43, 3.4)}</g>`; },

  // ── Chimpanzee — sitting with knees up, big round ears, a pale heart-shaped face, one hand holding a banana ─────
  chimpanzee: (c) => { const skin = "#e8bd95", sk = "#a87650"; return `
    <g class="breathe">${shape("M44 54Q32 70 32 90Q32 106 60 106Q88 106 88 90Q88 70 76 54Z", c.body, c.line, 2.4)}${fillp("M52 62Q44 76 46 90Q50 98 60 98Q70 98 74 90Q76 76 68 62Z", tint(c.body, 0.22))}
      ${shape("M34 104Q26 88 34 78Q44 72 50 82Q54 92 50 102ZM86 104Q94 88 86 78Q76 72 70 82Q66 92 70 102Z", c.body, c.line, 2.3)}
      ${shape("M25 101Q36 95 49 99Q56 102 54 108L28 108Q20 107 25 101ZM95 101Q84 95 71 99Q64 102 66 108L92 108Q100 107 95 101Z", skin, sk, 2)}${line("M28 103.4v4M33 102.6v5M38 102.6v5M92 103.4v4M87 102.6v5M82 102.6v5", sk, 1.4)}
      ${tube("M44 60Q24 70 26 88", c.body, c.line, 8)}${shape("M21 86Q20 95 26 96Q33 95 31 86Q26 83 21 86Z", skin, sk, 1.9)}
      ${shape("M94 60Q109 54 106 36Q105 32 102 33.4L103 37Q101 48 91 53Z", "#f4cf4c", "#a07a1c", 2)}
      ${tube("M76 60Q92 74 97 61", c.body, c.line, 8)}${shape("M92 60Q90 51 97 50Q104 51 102 60Q97 64 92 60Z", skin, sk, 1.9)}${line("M93.4 55h7M93.4 58h7", sk, 1.2)}</g>
    <g class="head-tilt">${[-1, 1].map((s) => `<ellipse cx="${60 + s * 25}" cy="36" rx="8.4" ry="9.6" fill="${skin}" stroke="${sk}" stroke-width="2.2"/>`).join("")}${line("M33 32Q30 37 34 41M87 32Q90 37 86 41", sk, 1.8)}
      ${shape("M36 38Q35 11 60 10Q85 11 84 38Q83 64 60 65Q37 64 36 38Z", c.body, c.line, 2.4)}
      ${fillp("M41 36Q41 24 51 24Q57 24 60 28Q63 24 69 24Q79 24 79 36Q79 43 74 46Q78 51 75 57Q70 63.6 60 63.6Q50 63.6 45 57Q42 51 46 46Q41 43 41 36Z", skin)}
      ${line("M45 31Q51 27 56 31M75 31Q69 27 64 31", sk, 2)}<ellipse cx="57.6" cy="46" rx="1.5" ry="1.2" fill="${INK}"/><ellipse cx="62.4" cy="46" rx="1.5" ry="1.2" fill="${INK}"/>${line("M49 53Q60 61 71 53", INK, 1.9)}
      ${ceye(51, 37, 3.8)}${ceye(69, 37, 3.8)}</g>`; },

  // ── Kangaroo — upright on long feet, a heavy tail behind, small forepaws and a joey looking out of the pouch ───
  kangaroo: (c) => { const j = { ...c, body: tint(c.body, 0.22) }; return `
    <g class="tail-wag">${shape("M78 78Q90 94 109 100Q115 104 110 108Q88 110 70 98Z", c.body, c.line, 2.4)}</g>
    <g class="breathe">${shape("M47 36Q42 48 39 60Q32 80 42 94Q54 104 76 102Q94 96 91 78Q88 62 74 53Q63 46 56 32Z", c.body, c.line, 2.4)}
      ${fillp("M46.6 46Q42 56 40 64Q34 80 43 93Q50 99 58 100Q64 84 56 68Q49 58 46.6 46Z", belly(c))}
      ${ear(j, 53, 73, 10, -70, 0.4)}${ear(j, 47, 73, 10, -108, 0.4)}${shape("M42 78Q42 70 50 70Q58 70 58 78Q57 87 50 88Q43 87 42 78Z", j.body, c.line, 2)}${ceye(47, 78, 1.9)}${ceye(53, 78, 1.9)}${fillp("M48.4 82h3.2l-1.6 2Z", INK)}
      ${shape("M37.6 84Q49 92 62 85Q64 97 56 101Q46 101 41 95Q37 90 37.6 84Z", tint(c.body, 0.5), c.line, 2)}
      ${shape("M90 84Q92 98 84 104Q82 108 76 108L36 108Q29 107 32 103Q42 98 62 99Q58 84 68 74Q84 68 90 84Z", c.body, c.line, 2.4)}${line("M36 104.6h7M84 101Q80 97 74 98", c.line, 1.5)}
      ${tube("M56 57Q48 66 38 62", c.body, c.line, 5)}${line("M35 60.6l-1.6-.6M35 63.4l-1.8.6", c.line, 2)}</g>
    <g class="head-tilt">${ear(c, 55, 24, 16, -48, 0.36)}${ear(c, 48, 22, 15, -86, 0.38)}
      ${profile(c, 46, 29, { l: 19, dp: 9, drop: 7, cheek: 12, back: 11, brow: 8 })}${line("M31 40.6q6-1 11-3.6", c.shade, 1.8)}</g>`; },

  // ── Koala — hugging a gum tree: round fluffy ears, a big spoon of a nose, white bib, eucalyptus leaves ─────────
  koala: (c) => `
    ${shape("M74 8L92 8Q89 40 92 70L95 110L70 110Q76 70 74 8Z", "#b99f82", "#6b573f", 2.4)}${line("M79 18q1 10 0 18M87 30q-1 12 0 20M80 92q0 8-1 12M88 84q0 8 1 14", "#8d745a", 1.8)}
    <g class="tail-wag">${line("M91 26Q100 22 104 14", "#6b573f", 3)}${shape("M103 14Q100 25 107 34Q113 24 103 14ZM98 19Q90 25 94 36Q103 30 98 19ZM104 14Q98 6 90 10Q96 18 104 14Z", LEAF, LEAFL, 1.8)}</g>
    <g class="breathe">${shape("M34 62Q20 76 22 92Q25 108 46 108L66 108Q78 104 76 84Q74 68 64 60Z", c.body, c.line, 2.4)}${fillp("M34 68Q30 82 38 92Q50 94 56 82Q58 72 54 66Z", WHITE)}
      ${tube("M58 72Q72 64 88 67", c.body, c.line, 9)}${line("M88 63.4l4-.6M89 67h4.4M88 70.6l4 1", BLACK, 2)}
      ${shape("M50 108Q42 92 54 84Q68 80 74 88L90 90Q97 93 94 98Q90 102 78 101Q72 108 62 108Z", c.body, c.line, 2.4)}${line("M92 92l3.4-1M93.4 95.6h3.6M92 99l3.4 1.4", BLACK, 2)}</g>
    <g class="head-tilt">${[20, 64].map((x) => pom(x, 32, 12, c.body, c.line, 9, 2.2) + pom(x + (x < 40 ? 1 : -1), 33.4, 6.4, "#fbeeee", "#e3c4c4", 8, 1)).join("")}
      ${shape("M18 46Q18 24 42 24Q66 24 66 46Q66 70 42 71Q18 70 18 46Z", c.body, c.line, 2.4)}${fillp("M27 60Q42 54 57 60Q52 69.6 42 69.8Q32 69.6 27 60Z", belly(c))}
      ${shape("M36.6 47Q37 38 42 38Q47 38 47.4 47Q48 57 42 57Q36 57 36.6 47Z", BLACK, INK, 1.4)}${line("M39.6 43q1-2.4 2.6-2.4", "#8d8582", 1.6)}${line("M37 61.4Q42 64.6 47 61.4", INK, 1.6)}
      ${look(c, 29.4, 46, 3.7)}${look(c, 54.6, 46, 3.7)}</g>`,

  // ── Panda — sitting with a stalk of bamboo: white body and face; ears, eye patches and limbs in the coat colour ─
  panda: (c) => { const W = "#faf8f3", D = c.body, L = deepen(c.line, 0.1), rim = tint(c.body, 0.4); return `
    <g class="breathe">${shape("M40 60Q28 76 30 94Q34 109 60 109Q86 109 90 94Q92 76 80 60Z", W, rim, 2.4)}
      ${shape("M38 58Q48 52 60 60Q72 52 82 58Q86 66 84 72Q72 78 60 76Q48 78 36 72Q34 66 38 58Z", D, rim, 2)}
      ${shape("M18 94Q19 82 31 82Q47 84 50 97Q49 110 36 110Q20 109 18 94ZM102 94Q101 82 89 82Q73 84 70 97Q71 110 84 110Q100 109 102 94Z", D, rim, 2.3)}
      ${[33, 87].map((x) => `<ellipse cx="${x}" cy="98" rx="6" ry="5" fill="${tint(D, 0.62)}"/>` + dots([[x - 6.6, 91], [x - 2.2, 89], [x + 2.2, 89], [x + 6.6, 91]], 1.7, tint(D, 0.62))).join("")}
      ${tube("M88 104L70 50", "#8fbf5c", LEAFL, 4.4)}${line("M74.4 73l5-1.8M79 88l5-1.8", LEAFL, 1.8)}${shape("M71 54Q82 50 88 41Q76 40 71 54ZM74 64Q86 64 93 57Q82 53 74 64Z", LEAF, LEAFL, 1.7)}
      ${shape("M80 60Q93 68 88 82Q82 87 72 84Q66 80 70 75Q76 75 76 70Z", D, rim, 2.3)}${shape("M40 60Q26 68 32 80Q42 88 58 86Q63 82 60 77Q52 78 46 72Z", D, rim, 2.3)}</g>
    <g class="head-tilt">${[37, 83].map((x) => `<circle cx="${x}" cy="20" r="9.6" fill="${D}" stroke="${rim}" stroke-width="2.3"/>`).join("")}
      ${shape("M31 39Q32 14 60 14Q88 14 89 39Q89 66 60 67Q31 66 31 39Z", W, rim, 2.4)}
      ${shape("M41 34Q50 27 54 37Q54 46 46 49Q38 50 38 43Q38 37 41 34ZM79 34Q70 27 66 37Q66 46 74 49Q82 50 82 43Q82 37 79 34Z", D, L, 1)}
      <g class="blink"><circle cx="47" cy="40.6" r="4.7" fill="#fff"/><circle cx="73" cy="40.6" r="4.7" fill="#fff"/></g>${ceye(47.4, 40.8, 3.3)}${ceye(72.6, 40.8, 3.3)}
      ${fillp("M55.6 50Q60 47.6 64.4 50Q63 54.6 60 54.8Q57 54.6 55.6 50Z", INK)}${line("M60 54.6v2.4M54 57Q57 60.6 60 57Q63 60.6 66 57", INK, 1.6)}</g>`; },

  // ── Camel — the one-humped dromedary: a U of a neck, long lashes and heavy lips, wool on hump and throat ────────
  camel: (c) => { const d = "M27 34Q24 60 38 74Q40 84 43.6 89L43 101L41 108L52 108L51.4 101L52.4 89Q66 91 80 84Q84 90 83.6 95L82.4 101L81 108L92 108L92 101L94.6 92Q100 82 101 70Q102 58 91 55Q86 33 74 28Q64 30 58 51Q50 60 43 52Q39 44 40 34Z"; return `
    ${tail(c, 97, 62, 22, deepen(c.shade, 0.3), 3)}
    <g class="breathe">${farLeg(c, 61, 82, 7)}${farLeg(c, 76, 80, 7)}
      ${fillp(d, c.body)}${fillp("M66 45Q68 31 74 28.4Q84 33 89 49Q84 45 80 50Q76 44 72 50Q69 44 66 45Z", c.shade)}${fillp("M27 44Q27 62 38 74Q43 78 47 74Q40 70 35 60Q33 52 33 46Z", c.shade)}${line("M44 86q4 2 8 1M85 90q5 1 9-.6M62 62q-4 8 1 14M92 62q-8 5-7 14", c.shade, 2)}
      ${shape(d, "none", c.line, 2.4)}${line("M46.6 105v2.6M86.6 105v2.6", c.line, 1.5)}</g>
    <g class="head-tilt">${ear(c, 40, 23, 9, -24, 0.42)}
      ${profile(c, 31, 26, { l: 17, dp: 11, drop: 5, bulge: 1, cheek: 14, back: 11, brow: 8 })}${shape("M31 17Q34 10 38 14Q44 14 42 21Q37 18 31 17Z", c.shade, c.line, 1.8)}${line("M27 22.4l-2.6-2M29.6 21l-1.6-2.8M33 20.8l0-2.8", INK, 1.4)}</g>`; },

  // ── Llama — tall straight neck, banana ears, a thick fleece in locks down to the knees, a tasselled halter ──────
  llama: (c) => { const wool = tint(c.body, 0.16); return flip(`
    <g class="tail-wag">${pom(100, 62, 8, wool, c.line, 8, 2.2)}</g>
    <g class="breathe">${[47, 60, 79, 92].map((x, i) => shape(`M${x - 5} 84L${x - 4} 101L${x - 5.4} 108L${x + 4.6} 108L${x + 4} 101L${x + 5} 84Z`, i % 3 ? deepen(c.body, 0.2) : c.body, c.line) + fillp(`M${x - 4.4} 103.6h7.8l.6 3.4h-9Z`, HOOF)).join("")}
      ${shape("M29 34Q25 44 29 50Q26 58 31 64Q29 74 35 80Q36 90 43 89Q46 96 53 91Q59 97 65 91Q71 97 77 91Q84 96 88 90Q96 92 97 84Q103 80 101 72Q105 64 98 59Q93 52 85 54Q78 49 71 53Q62 50 57 54Q50 52 50 45Q54 40 50 34Z", wool, c.line, 2.4)}
      ${line("M34 48q2 4 0 8M43 54q3 3 2 8M39 68q3 4 1 8M52 64q4 3 2 9M66 60q4 3 2 9M80 60q4 3 2 9M60 76q4 3 2 8M74 75q4 3 2 8M90 70q4 3 1 9M46 78q3 3 2 7", c.shade, 2.1)}</g>
    <g class="head-tilt">${shape("M31 22Q26 9 33 7Q38 12 37 21ZM43 21Q44 9 50 8Q54 14 48 23Z", c.body, c.line)}${line("M33 12q1 4 1.6 7M48.6 13q-1 4-2.4 7", tint(c.body, 0.6), 2)}
      ${shape("M27 30Q28 18 40 18Q52 18 52 30Q52 38 47 42Q46 50 39 50Q32 50 31 42Q26 38 27 30Z", c.body, c.line, 2.3)}${fillp("M32.4 40Q39 35 45.6 40Q45 48.6 39 48.8Q33 48.6 32.4 40Z", belly(c))}
      ${line("M29 38Q39 33.4 49.6 38", "#c8433c", 2.4)}${line("M49.6 38v6", "#c8433c", 1.8)}${dots([[49.6, 46]], 2.4, "#e8b23c")}
      ${pom(40, 18, 6.4, wool, c.line, 7, 2)}${fillp("M36.4 41Q39 39.6 41.6 41Q41 43.6 39 43.8Q37 43.6 36.4 41Z", INK)}${line("M36 46Q37.8 47 39 45.4Q40.2 47 42 46", INK, 1.3)}${look(c, 32.4, 30, 3.4)}${look(c, 46.6, 30, 3.4)}</g>`); },

  // ── Sloth — slung under a branch by long arms and hooked claws, a pale mask with dark eye stripes, a slow smile ─
  sloth: (c) => { const D = deepen(c.shade, 0.35), M = tint(c.body, 0.72), CL = "#e9dcc0", claws = (x) => line(`M${x - 4} 13Q${x - 7} 20 ${x - 5} 25M${x} 13Q${x - 3} 20 ${x - 1} 26M${x + 4} 13Q${x + 1} 20 ${x + 3} 25`, IVORYL, 3.6) + line(`M${x - 4} 13Q${x - 7} 20 ${x - 5} 25M${x} 13Q${x - 3} 20 ${x - 1} 26M${x + 4} 13Q${x + 1} 20 ${x + 3} 25`, CL, 2); return `
    ${line("M13 20Q40 15 70 19Q94 22 107 17.6", BARKL, 12)}${line("M13 20Q40 15 70 19Q94 22 107 17.6", BARK, 8)}${line("M44 18.4q8-1 14 0M80 20q8 .6 14-.6", BARKL, 1.4)}${shape("M58 22Q54 32 60 39Q67 31 58 22Z", LEAF, LEAFL, 1.7)}
    <g class="breathe">${tube("M40 74Q28 50 34 18", deepen(c.body, 0.18), c.line, 9)}${tube("M90 74Q98 50 82 20", deepen(c.body, 0.18), c.line, 9)}
      ${tube("M94 78Q110 52 97 21", c.body, c.line, 9.6)}${shape("M28 66Q34 54 52 58Q78 62 96 54Q108 66 101 84Q92 104 66 107Q38 107 28 88Q23 76 28 66Z", c.body, c.line, 2.4)}${fillp("M52 60Q78 64 95 56.4Q98 64 88 71Q74 78 58 76Z", tint(c.body, 0.3))}
      ${line("M66 88q6 4 12 2M84 82q6 0 10-5M58 98q6 3 12 2M80 96q6-1 10-5M36 94q4 4 8 5", c.shade, 2.2)}
      ${tube("M40 84Q14 60 20 20", c.body, c.line, 9.6)}${claws(20)}${claws(97)}${claws(35)}${claws(83)}</g>
    <g class="head-tilt">${shape("M30 74Q30 50 54 49Q78 50 78 74Q77 97 54 98Q31 97 30 74Z", c.body, c.line, 2.4)}${shape("M43 52Q48 45 53 49Q58 44 63 51Q58 57 54 54Q48 58 43 52Z", c.shade, c.line, 1.6)}
      ${fillp("M34 74Q34 57 54 57Q74 57 74 74Q74 94 54 94.6Q34 94 34 74Z", M)}${fillp("M35 82Q36 68 46 66Q52 68 50 74Q44 76 35 82ZM73 82Q72 68 62 66Q56 68 58 74Q64 76 73 82Z", D)}
      <g class="blink"><circle cx="46" cy="71.4" r="3.9" fill="#fff"/><circle cx="62" cy="71.4" r="3.9" fill="#fff"/></g>${ceye(46.2, 71.6, 2.9)}${ceye(61.8, 71.6, 2.9)}
      ${fillp("M49 78.4Q54 75.4 59 78.4Q57.6 83.4 54 83.6Q50.4 83.4 49 78.4Z", INK)}${line("M44 85Q54 93 64 85", INK, 1.8)}</g>`; },
};

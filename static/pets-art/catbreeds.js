// pets-art/catbreeds.js — hand-drawn SVG art for POPULAR CAT BREEDS (NADO Pets), one drawing per breed.
// Each breed has its own pose, body build, head shape and ears (cobby, lanky, folded, tufted …), so no two are the same
// cat with other markings. The coat `c` is dealt at hatch: c.body, c.shade and c.line carry it, points and white are mixed from it;
// the only fixed colours are noses, inner ears and the breed's eyes. Paint stays within x,y 6..114, feet on y ~108.
// Frontal heads are drawn around (0,0) and placed by `head`, so both halves of a face are the same half mirrored.
import { INK, lum, tint, deepen, belly, floorShadow, tube } from "../pets-draw.js";

const PINK = "#eb9a9a", GOLD = "#f6c445", COPPER = "#ee8f35", GREEN = "#8fd06a", BLUE = "#6fc0f2";

// ── pen strokes shared by the drawings of this file (no bodies here) ──
const p = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const f = (d, col, o = 1) => `<path d="${d}" fill="${col}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const l = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const both = (s) => s + `<g transform="scale(-1 1)">${s}</g>`;
const head = (x, y, s) => `<g class="head-tilt"><g transform="translate(${x} ${y})">${s}</g></g>`;
const tail = (s) => `<g class="tail-wag">${s}</g>`;
const body = (s) => `<g class="breathe">${s}</g>`;
// a pair of coloured cat eyes with upright pupils; ry < rx narrows them to an almond
const iris = (dx, y, r, col, ry = r) => `<g class="blink">${[-dx, dx].map((x) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="${col}" stroke="${INK}" stroke-width="1.4"/><ellipse cx="${x}" cy="${y}" rx="${(r * 0.45).toFixed(1)}" ry="${(ry * 0.82).toFixed(1)}" fill="${INK}"/><circle cx="${(x + r * 0.35).toFixed(1)}" cy="${(y - ry * 0.4).toFixed(1)}" r="${(r * 0.28).toFixed(1)}" fill="#fff"/>`).join("")}</g>`;
const catNose = (y, col = INK) => f(`M-3 ${y} Q0 ${(y - 1.4).toFixed(1)} 3 ${y} Q2 ${y + 3} 0 ${(y + 3.4).toFixed(1)} Q-2 ${y + 3} -3 ${y}Z`, "#e07f88") + l(`M0 ${(y + 3.4).toFixed(1)} v1.8 M-5 ${(y + 5.4).toFixed(1)} Q-2 ${(y + 7.6).toFixed(1)} 0 ${(y + 5.2).toFixed(1)} Q2 ${(y + 7.6).toFixed(1)} 5 ${(y + 5.4).toFixed(1)}`, col, 1.4);
const whiskers = (c, x, y, n = 11) => both(l(`M${x} ${y} L${x + n} ${y - 2} M${x} ${(y + 3.6).toFixed(1)} L${x + n - 1} ${y + 5}`, lum(c.line) < 0.3 ? tint(c.line, 0.35) : c.line, 1.3));
const toes = (c, x, y) => l(`M${x - 2} ${y} v3 M${x + 2} ${y} v3`, c.line, 1.3, 0.7);
// one coat over several parts: every outline first, then every fill, so torso, haunch and leg merge without a seam between them
const merge = (parts, col, line) => parts.map((d) => p(d, line, line, 4.8)).join("") + parts.map((d) => f(d, col)).join("");
const xy = (...v) => v.map((n) => +n.toFixed(1)).join(" ");
// a cat's legs, side on, facing right, down to the ground at 108: hip or shoulder at (x, y), half width w, foot moved by k.
// The hind leg bends forward at the knee and back at the hock; the foreleg drops from the shoulder to an upright wrist
const hind = (x, y, w, k = 0) => { const h = 108 - y, u = x + k; return `M${xy(x + w, y)} C${xy(x + w * 1.2, y + h * .3, x + w * .95, y + h * .44, u + w * .02, y + h * .68)} L${xy(u + w * .06, 101.4)} Q${xy(u + w * .85, 101, u + w * .9, 105)} Q${xy(u + w * .9, 108, u + w * .6, 108)} H${xy(u - w * .4)} Q${xy(u - w * .62, 108, u - w * .56, 104.4)} L${xy(u - w * .78, y + h * .7)} Q${xy(u - w * .8, y + h * .62, x - w * .62, y + h * .5)} Q${xy(x - w * 1.02, y + h * .34, x - w, y + h * .08)} Q${xy(x, y - w * .8, x + w, y)}Z`; };
const fore = (x, y, w, k = 0) => { const h = 108 - y, u = x + k; return `M${xy(x - w, y)} Q${xy(x - w * .7, y + h * .34, u - w * .52, y + h * .62)} L${xy(u - w * .52, 104)} Q${xy(u - w * .5, 108, u - w * .1, 108)} H${xy(u + w * .9)} Q${xy(u + w * 1.25, 107.6, u + w * 1.15, 104)} Q${xy(u + w, 101.4, u + w * .5, 101.4)} L${xy(u + w * .52, y + h * .6)} Q${xy(x + w * .9, y + h * .3, x + w, y)}Z`; };
const thigh = (x, y, w, col) => { const h = 108 - y; return l(`M${xy(x + w * .3, y - w * .1)} Q${xy(x + w * 1.3, y + h * .12, x + w * .82, y + h * .42)}`, col, 2, .8); };
const paws = (c, ...xs) => xs.map((x) => l(`M${x} 104.4 v2.6 M${x + 3} 104.2 v2.6`, c.line, 1.3, 0.7)).join("");
// a scalloped (k > 1) or shaggy (k < 1) ring of n locks around an ellipse
const fur = (cx, cy, rx, ry, n, k) => { const at = (i, m) => { const a = (i / n) * 2 * Math.PI - 1.57; return `${(cx + rx * m * Math.cos(a)).toFixed(1)} ${(cy + ry * m * Math.sin(a)).toFixed(1)}`; };
  let d = `M${at(0, 1)}`; for (let i = 0; i < n; i++) d += `Q${at(i + 0.5, k)} ${at(i + 1, 1)}`; return d + "Z"; };

export const ART_CATBREEDS = {
  // Maine Coon — the big one: sitting square, lion's ruff, lynx-tufted ears, square muzzle, huge ringed brush laid round the feet (t2)
  mainecoon: (c) => { const W = belly(c), D = deepen(c.shade, 0.3); return floorShadow(60, 108, 46) +
    body(p("M38 46 L32 58 L27 62 L28 68 L22 74 L24 81 L19 88 L23 94 Q20 108 34 108 H88 Q100 108 97 94 L101 88 L96 81 L98 74 L92 68 L93 62 L88 58 L82 46Z", c.body, c.line) + l("M31 74 Q36 76 39 81 M28 84 Q34 86 37 91 M89 74 Q84 76 82 81", D, 2.6) +
      p("M44 78 Q43 92 46 100 Q40 102 41 108 H57 Q60 107 59 102 L60 84 L61 102 Q60 107 63 108 H79 Q80 102 74 100 Q77 92 76 78Z", c.body, c.line, 2.2) + p("M41 108.4 Q38 101 46 99.4 Q58 98 59.4 104 V108.4Z M79 108.4 Q82 101 74 99.4 Q62 98 60.6 104 V108.4Z", W, c.line, 2.2) + l("M47 104 v3 M52.6 103.6 v3.2 M67.4 103.6 v3.2 M73 104 v3", c.line, 1.3, .7) + l("M46 90 l5 1.6 M74 90 l-5 1.6", D, 2.4) +
      p("M34 50 L32 60 L39 61 L39 71 L46 71 L49 81 L55 79 L60 88 L65 79 L71 81 L74 71 L81 71 L81 61 L88 60 L86 50Z", W, c.line, 2) + l("M46 62 l3 6 M53 66 l3 7 M74 62 l-3 6 M67 66 l-3 7", c.shade, 1.6, .7)) +
    tail(p("M94 108 Q112 104 112 82 Q112 66 104 58 L102 64 L97 60 L95 68 L90 68 L90 76 L85 80 L87 87 L82 92 L80 95 L82 99 L79 102 Q80 108.4 94 108Z", c.body, c.line) + l("M92 71 Q100 76 110 73 M88 83 Q97 90 109 90 M83 95 Q91 101 102 102", D, 3)) +
    head(60, 38, both(p("M-20 -8 L-24 -24 L-22 -30 L-18 -26 Q-10 -26 -5 -17Z", c.body, c.line) + f("M-18 -13 L-20 -22 Q-13 -21 -9 -17Z", PINK) + l("M-21 -26 L-22.6 -31", c.line, 2.4)) + p("M0 -20 Q20 -20 22 -5 L29 3 L24 5 L27 12 L20 13 Q14 22 0 23 Q-14 22 -20 13 L-27 12 L-24 5 L-29 3 L-22 -5 Q-20 -20 0 -20Z", c.body, c.line) +
      f("M0 1 Q5 3 11 5 Q14 12 10 18 Q0 23 -10 18 Q-14 12 -11 5 Q-5 3 0 1Z", W) + l("M0 -18 V-10 M-6 -18 L-5 -11 M6 -18 L5 -11 M-21 1 L-14 2 M21 1 L14 2", D, 2.2) + iris(9.6, -2.6, 4.3, GOLD) + catNose(6) + whiskers(c, 13, 9)); },

  // Bengal — a small leopard on the prowl: long low side-on walk, open rosettes, ringed dark-tipped tail, striped brow (t2)
  bengal: (c) => { const W = belly(c), D = deepen(c.shade, 0.55), R = (x, y, r = 4.4) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${(r * .78).toFixed(1)}" fill="${c.shade}" stroke="${D}" stroke-width="2" stroke-dasharray="6 2.4"/>`; return floorShadow(60, 108, 46) +
    tail(tube("M24 62 Q9 62 9 46 Q10 32 20 30", c.body, c.line, 5) + l("M10.6 57 L15.6 53.6 M6.8 47 L12 47 M7.6 38 L12.4 40.4", D, 2.6) + l("M17 31 L20 30", D, 5)) +
    merge([hind(45, 70, 10, 7), fore(76, 74, 8, -9)], c.shade, c.line) + l("M47 96 l5 0 M65 92 l6 1", D, 2.4) +
    body(merge(["M20 64 Q24 52 40 54 Q58 60 74 53 Q92 48 99 62 Q102 76 92 84 Q72 90 52 82 Q34 86 24 80 Q17 72 20 64Z", hind(33, 66, 13, -6), fore(89, 70, 9.4, 5)], c.body, c.line) +
      f("M82 85.4 Q66 87.6 47 81.4 Q64 81 74 75 Q82 84 82 85.4Z M90 60 Q100 64 98 73 Q95 81 90 78 Q86 68 90 60Z", W) + R(46, 64) + R(59, 67) + R(72, 62) + R(28, 64) + R(38, 74) + R(53, 76, 3) + R(68, 74, 3) + R(82, 72) + thigh(32, 66, 12, c.shade) +
      l("M24 90 L31 90 M23.6 96 L30 96 M90 88 L97 87 M90 94 L98 94", D, 2.5) + paws(c, 30, 97.6)) +
    head(86, 46, both(p("M-18 -7 Q-22 -20 -18 -26 Q-9 -23 -5 -15Z", c.body, c.line) + f("M-15.4 -11 Q-18 -18 -16 -21.6 Q-11 -19 -8.6 -15Z", PINK)) + p("M0 -17 Q17 -17 20 -4 Q21 7 13 13 Q7 19 0 19 Q-7 19 -13 13 Q-21 7 -20 -4 Q-17 -17 0 -17Z", c.body, c.line) + f("M0 2 Q9 3 11 10 Q8 17.6 0 17.6 Q-8 17.6 -11 10 Q-9 3 0 2Z", W) +
      l("M-2.6 -15 L-2 -8 M2.6 -15 L2 -8 M-8 -14.4 L-7 -9.6 M8 -14.4 L7 -9.6 M-18.6 2 Q-15 2 -12.6 4.6 M18.6 2 Q15 2 12.6 4.6 M-16 7.6 L-12 8.6 M16 7.6 L12 8.6", D, 2) + iris(8.4, -2, 4, GREEN) + catNose(4.6)); },

  // Sphynx — hairless: skinny sitter with a pot belly, skin folds on brow, neck and legs, bat-sized ears, lemon eyes, rat tail (t2)
  sphynx: (c) => { const W = tint(c.body, 0.4); return floorShadow(60, 108, 36) +
    tail(tube("M82 102 Q102 102 104 86 Q104 74 96 68", c.body, c.line, 3)) +
    body(p("M49 56 Q46 64 40 72 Q28 86 30 100 Q32 108 42 108 H78 Q88 108 90 100 Q92 86 80 72 Q74 64 71 56Z", c.body, c.line) + f("M52 68 Q60 74 68 68 Q74 84 70 94 Q60 98 50 94 Q46 84 52 68Z", W) + p("M50 78 Q46 92 47 101 Q42 108.4 50 108.4 H57 Q60 107 58.6 102 L58 88 M70 78 Q74 92 73 101 Q78 108.4 70 108.4 H63 Q60 107 61.4 102 L62 88", c.body, c.line, 2.2) +
      l("M50 63 Q60 68 70 63 M52 68 Q60 72 68 68 M37 84 Q42 86 43 92 M34 90 Q39 92 40 98 M83 84 Q78 86 77 92 M86 90 Q81 92 80 98 M49 88 L54 89 M71 88 L66 89", c.shade, 1.9) + toes(c, 51, 104) + toes(c, 69, 104)) +
    head(60, 40, both(p("M-15 -4 Q-39 -14 -37 -31 Q-16 -34 -3 -16Z", c.body, c.line) + f("M-17 -9 Q-33 -17 -32 -27 Q-17 -28 -8 -16Z", PINK) + l("M-30 -24 Q-22 -20 -16 -12", c.shade, 1.6)) + p("M0 -19 Q16 -19 19 -5 Q23 2 17 8 Q12 11 10 16 Q6 21 0 21 Q-6 21 -10 16 Q-12 11 -17 8 Q-23 2 -19 -5 Q-16 -19 0 -19Z", c.body, c.line) + f("M0 3 Q8 4 9 12 Q6 19.4 0 19.4 Q-6 19.4 -9 12 Q-8 4 0 3Z", W) +
      l("M-8 -14.6 Q0 -11 8 -14.6 M-7 -11 Q0 -7.6 7 -11 M-15 7 Q-11 7 -9 10 M15 7 Q11 7 9 10", c.shade, 1.8) + iris(9.4, -1.4, 4.8, "#f3e36b") + catNose(6)); },

  // Ragdoll — flopped on its side as if poured out: long soft body, dark points on ears, mask, feet and plume, bright blue eyes (t2)
  ragdoll: (c) => { const D = deepen(c.shade, 0.2), M = tint(c.body, 0.55), W = tint(c.body, 0.88); return floorShadow(60, 106, 50) +
    tail(p("M88 92 Q90 74 102 60 Q106 66 110 64 Q109 72 113.4 76 Q109 82 111 90 Q104 104 86 104Z", D, c.line) + l("M94 94 Q96 80 104 71 M101 95 Q104 89 105 82", c.line, 1.8, 0.6)) +
    body(p("M40 62 Q62 54 80 64 Q100 74 98 94 Q96 106 82 107 H36 Q20 106 20 86 Q22 68 40 62Z", M, c.line) + f("M36 78 Q52 76 58 88 Q64 100 80 105.8 H36 Q24 102 26 88Z", W) + l("M92 82 Q80 74 70 84 Q64 92 70 100", c.shade, 2.3) + p("M70 96 Q82 92 92 98 Q98 108.4 86 108.4 H68 Q60 100 70 96Z", M, c.line, 2.2) + p("M66 96.4 Q72 95 74 101 Q74 108.4 66 108.4 Q54 109 54 102 Q56 96 66 96.4Z", D, c.line, 2.2)) +
    p("M34 88 Q16 90 9 98 Q7 107 17 108 H30 Q36 104 36 98Z", W, c.line, 2.2) + p("M54 90 Q40 92 33 99 Q31 108.4 40 108.4 H52 Q60 104 58 96Z", W, c.line, 2.2) + l("M12.6 102.6 L14 105.4 M17 101.6 L18.4 105 M37 102.6 L38.4 105.6 M41.6 101.8 L43 105.2", c.line, 1.3, 0.7) +
    head(42, 62, both(p("M-24 -6 Q-28 -22 -23 -28 Q-13 -26 -7 -17Z", D, c.line) + f("M-20.6 -12 Q-23 -19 -20.6 -23 Q-14 -21 -11 -17Z", PINK)) + p(fur(0, 2, 30, 24, 16, 0.9), M, c.line) + f("M0 -17 Q9 -9 18 -9 Q22 3 14 9 Q8 5 0 -1 Q-8 5 -14 9 Q-22 3 -18 -9 Q-9 -9 0 -17Z", D) + f("M0 -4 Q5 4 12 9 Q12 19 0 20 Q-12 19 -12 9 Q-5 4 0 -4Z", W) + iris(10.4, -2, 4.7, BLUE) + catNose(6.6) + whiskers(c, 14, 10, 9)); },

  // Russian Blue — poised, sitting tall and side on with the head turned to us: smooth plush back, fine legs, wedge face with a
  // natural smile, vivid green eyes, tail curved round the paws (t2)
  russianblue: (c) => { const W = tint(c.body, 0.4); return floorShadow(58, 108, 40) + p("M70 84 L72 108 H86 V84Z", c.shade, c.line) +
    body(p("M64 42 Q62 54 48 62 Q28 72 26 90 Q24 104 38 108 H66 Q74 100 77 88 L80 108 H97 Q98 103 91 102 L90 86 Q96 70 91 42Z", c.body, c.line) + f("M91 50 Q94.4 68 88.8 85 L83 84 Q76 74 78 58Z", W) + l("M64 106 Q68 88 54 82 Q42 82 38 92", c.shade, 2.3) + l("M61 57 Q50 64 42 70", tint(c.body, 0.35), 2.6) + toes(c, 91, 104)) +
    tail(p("M40 98 Q26 94 18 98 Q9 104 20 108 H68 Q76 107 75 102 Q73 98 66 99 Q52 101 40 98Z", c.body, c.line) + l("M62 103.6 Q42 105 28 102", c.shade, 1.8)) +
    head(78, 37, both(p("M-18 -5 Q-27 -20 -24 -29 Q-10 -27 -4 -15Z", c.body, c.line) + f("M-16.6 -10 Q-22 -19 -20.6 -24.4 Q-12 -22 -8 -15Z", PINK)) + p("M0 -17 Q17 -17 20 -4 Q21 5 13 10 Q8 20 0 20 Q-8 20 -13 10 Q-21 5 -20 -4 Q-17 -17 0 -17Z", c.body, c.line) + f("M0 3 Q9 3 11 9 Q7 18.6 0 18.6 Q-7 18.6 -11 9 Q-9 3 0 3Z", W) + iris(9, -2, 5, "#7fd672", 4.4) + catNose(5.6) + whiskers(c, 11, 9)); },

  // Scottish Fold — an owl of a cat: ears folded flat on a round head, round body like a bun, front paws together, wide eyes (t1)
  scottishfold: (c) => { const W = belly(c); return floorShadow(60, 108, 40) +
    tail(p("M84 104 Q104 104 108 88 Q109 78 101 78 Q95 80 95 86 Q92 92 82 92Z", c.body, c.line) + l("M98 92 L104 95 M101 84 L107 86", c.shade, 2.6)) +
    body(p("M36 62 Q22 74 23 90 Q24 108 42 108 H78 Q96 108 97 90 Q98 74 84 62Z", c.body, c.line) + f("M44 72 Q40 98 60 98 Q80 98 76 72Z", W) + p("M60 108.4 H50 Q42 108 43 101 Q46 95 52 96 Q59 97 60 104 Q61 97 68 96 Q74 95 77 101 Q78 108 70 108.4Z", W, c.line, 2.2) + toes(c, 51, 103.6) + toes(c, 69, 103.6) + l("M28 84 Q34 85 36 89 M27 92 Q33 93 35 97 M92 84 Q86 85 84 89 M93 92 Q87 93 85 97", c.shade, 2.6)) +
    head(60, 43, p("M0 -28 Q30 -28 33 -2 Q33 26 0 28 Q-33 26 -33 -2 Q-30 -28 0 -28Z", c.body, c.line) + both(p("M-10 -25 Q-24 -31 -30 -17 Q-29 -8 -24 -8 Q-15 -12 -10 -25Z", c.shade, c.line, 2.2)) + f("M0 3 Q12 2 16 12 Q12 25 0 26 Q-12 25 -16 12 Q-12 2 0 3Z", W) + l("M0 -25 V-16 M-6 -24 L-5 -17 M6 -24 L5 -17 M-31 6 L-24 7 M31 6 L24 7 M-28 12 L-22 12 M28 12 L22 12", c.shade, 2.4) +
      iris(13, -2, 7, GOLD) + catNose(8) + whiskers(c, 17, 13)); },

  // Abyssinian — lithe and on tiptoe, side on, big cupped ears, ticked ruddy coat, dark line down the spine and tail tip (t2)
  abyssinian: (c) => { const W = tint(c.body, 0.5), D = deepen(c.shade, 0.35); return floorShadow(58, 108, 40) +
    tail(tube("M30 64 Q14 64 9 80 Q5 94 13 102", c.body, c.line, 4) + l("M7.6 90 Q8 97.4 13 102", D, 4)) + merge([hind(45, 66, 9, 5), fore(74, 70, 7, -5)], c.shade, c.line) +
    body(merge(["M26 66 Q28 54 42 55 Q60 58 70 46 L92 48 Q97 62 92 72 Q86 82 72 80 Q56 74 46 78 Q30 82 26 66Z", hind(38, 62, 12, -7), fore(86, 64, 8, 1)], c.body, c.line) +
      f("M78 80 Q64 79.6 52 75 Q66 74 74 64 Q80 54 90 56 Q95 66 89 74 Q84 70 78 80Z", W) + l("M29 62 Q33 57 42 57.4 Q58 59 67 52", D, 2.4) + l("M42 64 l3 1.4 M50 64 l3 1 M58 64 l3 1 M46 70 l3 1.4 M54 70 l3 1.2 M62 68 l3 1 M66 60 l3 .6 M34 66 l2.6 2 M32 74 l2.6 1.6 M39 72 l3 1.4 M38 80 l2.6 1", c.shade, 1.8) + thigh(37, 62, 11, D) + l("M81 88 h5 M81.6 93 h5 M29 93 h5", D, 1.8, .7) + paws(c, 34, 90)) +
    head(80, 40, both(p("M-15 -6 Q-28 -18 -26 -32 Q-11 -31 -4 -16Z", c.body, c.line) + f("M-14.6 -11 Q-23 -20 -22.4 -28 Q-13 -26 -8 -16Z", PINK) + l("M-25.4 -30 Q-24 -32 -21 -31.4", D, 2.4)) + p("M0 -18 Q15 -18 18 -5 Q18 4 11 10 Q7 19 0 19 Q-7 19 -11 10 Q-18 4 -18 -5 Q-15 -18 0 -18Z", c.body, c.line) + f("M0 3 Q7 4 8 11 Q6 17.6 0 17.6 Q-6 17.6 -8 11 Q-7 4 0 3Z", W) + l("M-3 -15.6 L-2 -9.6 M3 -15.6 L2 -9.6 M-13 -7.6 L-15 -10.6 M13 -7.6 L15 -10.6", D, 2) + iris(8, -2.4, 4.2, GOLD, 3.7) + catNose(5) + whiskers(c, 9, 9, 10)); },

  // British Shorthair — the teddy bear: short thick legs under a barrel body, enormous cheeks, small ears, copper eyes, blunt tail (t1)
  britishshorthair: (c) => { const W = tint(c.body, 0.45); return floorShadow(60, 108, 46) +
    tail(p("M28 76 Q11 74 10 56 Q11 45 20 46 Q28 48 26.6 58 Q30 63 42 64Z", c.body, c.line) + l("M12.6 63 Q18 64 24 60 M11 53 Q17 55 25 52", c.shade, 2.2)) + merge([hind(47, 82, 11, 3), fore(72, 84, 10, -3)], c.shade, c.line) +
    body(merge(["M20 78 Q20 56 46 57 Q66 60 84 58 Q104 62 102 82 Q98 98 76 98 Q56 102 38 98 Q20 96 20 78Z", hind(34, 78, 14, -3), fore(89, 80, 12, 0)], c.body, c.line) +
      f("M49 97.6 Q64 92 71 84 Q86 73 100.6 78 Q101 90 92 93 Q82 92 77 96.8 Q62 100 49 97.6Z", W) + thigh(33, 78, 13, c.shade) + l("M52 62 q3 3 6 .4 M44 70 q3 3 6 .4 M56 72 q3 3 6 .4 M30 66 q3 3 6 .4 M26 77 q3 3 6 .4", c.shade, 2) + paws(c, 34.6, 93)) +
    head(76, 44, both(p("M-24 -13 Q-28 -25 -24 -30 Q-14 -29 -8 -22Z", c.body, c.line) + f("M-21.4 -17 Q-24 -23 -21.6 -25.6 Q-15 -24.6 -12 -21Z", PINK)) + p("M0 -24 Q23 -24 27 -5 Q36 6 29 18 Q20 28 0 27 Q-20 28 -29 18 Q-36 6 -27 -5 Q-23 -24 0 -24Z", c.body, c.line) + f("M0 5 Q9 1 15 7 Q21 14 15 21 Q8 26 0 25.4 Q-8 26 -15 21 Q-21 14 -15 7 Q-9 1 0 5Z", W) + l("M-27 9 Q-23 12 -23 17 M27 9 Q23 12 23 17", c.shade, 2.2) + iris(12.4, -3, 5.8, COPPER) + catNose(7.6) + whiskers(c, 17, 13)); },

  // Norwegian Forest Cat — half turned and sitting, wedge face with a straight nose, tufted ears, bib, breeches and a plume held high (t2)
  norwegianforestcat: (c) => { const W = tint(c.body, 0.85), D = deepen(c.shade, 0.2); return floorShadow(60, 108, 42) +
    tail(p("M30 98 Q12 92 9 70 L13 70 Q7 56 13 44 L17 48 Q17 34 25 25 Q30 32 31 40 L36 39 Q38 50 35 58 L40 60 Q36 74 44 88Z", D, c.line) + l("M20 46 Q18 66 28 82 M28 48 Q26 62 34 74", c.line, 1.9, 0.6)) +
    body(p("M52 46 Q42 62 32 76 L28 78 L30 84 L24 88 L27 94 L23 99 Q25 108 36 108 H94 Q101 104 94 100 L96 90 L92 86 Q96 66 88 46Z", c.body, c.line) + l("M64 107 Q69 88 52 82 M37 90 L43 94 M34 98 L40 101 M48 90 L53 95 M46 99 L51 102", D, 2.3) + p("M74 82 Q72 95 75 101 Q70 108.4 77 108.4 H94 Q101 104 94 100 L95 90", W, c.line, 2.2) + toes(c, 81, 103.6) + toes(c, 92, 103.6) +
      p("M54 48 L51 60 L57 61 L57 72 L63 72 L66 83 L71 79 L76 90 L80 80 L86 82 L87 71 L93 70 L91 59 L95 57 L90 46Z", W, c.line, 2)) +
    head(72, 40, both(p("M-17 -6 L-26 -23 L-26 -31 L-20 -27 Q-9 -25 -3 -16Z", c.body, c.line) + f("M-16.4 -12 L-21.6 -22 Q-12 -21 -7 -16Z", PINK) + f("M-18 -11 L-20 -19 L-14 -13 Z", W)) + p("M0 -18 Q16 -18 19 -6 L25 2 L20 5 L20 11 L13 11 Q7 21 0 21 Q-7 21 -13 11 L-20 11 L-20 5 L-25 2 L-19 -6 Q-16 -18 0 -18Z", c.body, c.line) + f("M-2.4 -9 Q0 -14 2.4 -9 L4 2 Q12 6 10 12 Q6 19.4 0 19.4 Q-6 19.4 -10 12 Q-12 6 -4 2Z", W) + l("M-5 -16 L-4 -11 M5 -16 L4 -11 M-10 -15 L-8 -10.6 M10 -15 L8 -10.6", D, 2) + iris(9, -2, 4.3, GREEN, 3.8) + catNose(6) + whiskers(c, 11, 10)); },

  // Munchkin — a long cat on four stubs, belly almost on the floor, tail straight up like an antenna, kitten face, white socks (t1)
  munchkin: (c) => { const W = tint(c.body, 0.86), D = deepen(c.shade, 0.2); return floorShadow(60, 108, 48) +
    tail(tube("M22 82 Q11 66 15 42 Q17 33 24 32", c.body, c.line, 5) + l("M10.4 62 L16 61 M10.6 52 L16.4 52.6", D, 2.6) + l("M20.4 33.4 Q22 32.2 24 32", W, 5)) + merge([hind(43, 90, 9, 3), fore(72, 90, 8, -2)], c.shade, c.line) +
    body(merge(["M13 82 Q14 68 32 68 Q60 72 88 68 Q106 72 105 86 Q102 98 84 99 Q56 103 34 98 Q14 96 13 82Z", hind(27, 86, 13, -2), fore(91, 87, 10.4, 1)], c.body, c.line) +
      f("M42 97.4 Q58 95 68 88 Q86 79 103.4 82 Q103 93 95 95 Q86 94 80 97.8 Q58 101.6 42 97.4Z M20.2 101 H36.6 Q38 105 35 106.8 H22.4 Q19.6 106 20.2 101Z M86.6 100 H97 Q104 102 102.6 106.6 H89 Q86 106 86.6 100Z", W) + thigh(27, 86, 12, D) + l("M36 70 V77 M45 70.6 V79 M54 71 V78 M28 70 l-1 6", D, 2.6) + paws(c, 30, 95)) +
    head(80, 58, both(p("M-22 -10 Q-27 -26 -22 -32 Q-11 -29 -6 -20Z", c.body, c.line) + f("M-19 -14 Q-22.6 -23 -20 -27 Q-13 -24 -10 -19Z", PINK)) + p("M0 -22 Q22 -22 26 -4 Q28 10 17 17 Q9 23 0 23 Q-9 23 -17 17 Q-28 10 -26 -4 Q-22 -22 0 -22Z", c.body, c.line) + f("M-2 -12 Q0 -15 2 -12 Q3 -2 13 7 Q15 21 0 21.6 Q-15 21 -13 7 Q-3 -2 -2 -12Z", W) + l("M-7 -19.4 L-6 -13 M7 -19.4 L6 -13 M-25 4 L-19 5 M25 4 L19 5", D, 2.2) + iris(11.4, -1, 6, "#9ad46a") + catNose(8) + whiskers(c, 15, 12, 9)); },

  // Savannah Cat — half serval: stilt legs, long upright neck, tall round-tipped ears set close, solid spots, short banded tail (t2)
  savannahcat: (c) => { const W = belly(c), D = deepen(c.shade, 0.55); return floorShadow(60, 108, 38) +
    tail(tube("M32 56 Q18 58 14 76", c.body, c.line, 4.4) + l("M19.6 59.6 L24.6 64 M13.6 67.6 L18.6 69.6", D, 2.4) + l("M14.4 73.6 L14 76", D, 4.4)) + merge([hind(46, 58, 9, 7), fore(73, 60, 7, -4)], c.shade, c.line) + l("M48 92 h5 M67 86 h5", D, 2.2) +
    body(merge(["M28 60 Q28 48 42 48 Q58 51 66 45 Q70 38 70 28 H90 Q93 46 92 56 Q90 70 76 72 Q60 70 50 70 Q30 74 28 60Z", hind(39, 57, 11, -6), fore(83, 58, 8, 3)], c.body, c.line) + f("M77 70.6 Q64 70 54 67.6 Q68 66 74 57 Q78 46 78 36 H89 Q91.6 48 90 57 Q88 64 84 66 Q80 64 77 70.6Z", W) +
      ["M35 53 q3 -2 5 1 q-2 3 -5 -1Z", "M45 53 q4 -1 5 2 q-3 2 -5 -2Z", "M55 54 q4 -2 5 1 q-2 3 -5 -1Z", "M64 51 q3 -3 5 0 q-2 3 -5 0Z", "M32 61 q4 -1 5 2 q-3 3 -5 -2Z", "M42 61 q4 -1 5 2 q-3 3 -5 -2Z", "M53 62 q4 -1 4 2 q-3 2 -4 -2Z", "M71 42 q3 -2 4 1 q-2 3 -4 -1Z", "M33 70 q4 -1 4 2 q-3 2 -4 -2Z", "M41 71 q4 -1 4 2 q-3 2 -4 -2Z", "M81 70 q3 -1 4 2 q-3 2 -4 -2Z"].map((d) => f(d, D) + l(d, D, 1.6)).join("") + l("M29.6 90 h5 M29.6 96 h5 M84 80 h6 M84 87 h6 M84 94 h6", D, 2.3) + thigh(38, 57, 11, D) + paws(c, 36, 90)) +
    head(80, 31, both(p("M-13 -4 Q-19 -14 -17 -22 Q-13 -27 -8 -22 Q-4 -17 -2 -12Z", c.body, c.line) + f("M-12 -8 Q-15.6 -15 -14 -20 Q-11 -22 -8.6 -18 Q-6 -14 -5.6 -12Z", PINK)) + p("M0 -14 Q13 -14 15 -3 Q16 5 9 10 Q6 16 0 16 Q-6 16 -9 10 Q-16 5 -15 -3 Q-13 -14 0 -14Z", c.body, c.line) + f("M0 2 Q7 3 8 9 Q5 14.6 0 14.6 Q-5 14.6 -8 9 Q-7 3 0 2Z", W) + l("M-2 -11.6 L-1.6 -7 M2 -11.6 L1.6 -7 M-6 -11 L-5 -7.6 M6 -11 L5 -7.6 M-4 1 L-5.6 7 M4 1 L5.6 7", D, 1.8) + iris(7, -2, 3.4, GOLD) + catNose(4)); },

  // Burmese — a satin loaf seen from the side, paws tucked in, rounded all over, darker face, ears and tail, big golden eyes (t1)
  burmese: (c) => { const D = c.shade, S = tint(c.body, 0.45); return floorShadow(60, 106, 48) +
    body(p("M12 92 Q12 62 46 56 Q80 52 100 70 Q112 84 108 98 Q105 107 94 107 H26 Q13 106 12 92Z", c.body, c.line) + l("M24 72 Q34 62 50 60.6", S, 3.4, 0.8) + l("M52 106 Q56 88 42 82 Q28 80 22 90", D, 2.4) + p("M66 107.6 Q64 100 73 99 Q83 99 86 107.6Z M88 107.6 Q88 100 96 100 Q105 100 106 105 Q102 108 96 107.6Z", D, c.line, 2.2)) +
    tail(p("M16 92 Q8 98 11 104 Q15 109 24 108.4 H58 Q65 107 64 102 Q62 98 56 99 H30 Q22 98 22 92Z", D, c.line)) +
    head(80, 58, both(p("M-20 -13 Q-27 -26 -22 -32 Q-11 -30 -5 -20Z", D, c.line) + f("M-18 -17 Q-22.6 -24 -20 -27.6 Q-13 -26 -9.6 -20Z", PINK)) + p("M0 -23 Q24 -23 27 0 Q27 22 0 24 Q-27 22 -27 0 Q-24 -23 0 -23Z", c.body, c.line) + f("M0 -6 Q6 1 14 6 Q16 20 0 21 Q-16 20 -14 6 Q-6 1 0 -6Z", D) + l("M-12 -17 Q-6 -20 0 -20", S, 3, 0.8) + iris(11.6, -2, 6.4, "#ffd54a") + catNose(7) + whiskers(c, 16, 11, 10)); },

  // Birman — the temple cat: silky coat, dark mask, ears, legs and tail, and four spotless white gloves, deep blue eyes (t2)
  birman: (c) => { const D = deepen(c.shade, 0.25), M = tint(c.body, 0.6), W = "#fbf8f2"; return floorShadow(60, 108, 42) +
    tail(p("M82 100 Q90 84 88 66 L92 68 Q92 52 100 42 Q105 48 105 56 L109 56 Q113 78 106 92 Q100 106 84 108Z", D, c.line) + l("M98 58 Q98 78 91 95 M104 68 Q104 82 99 91", c.line, 1.9, 0.6)) +
    body(p("M40 50 Q30 64 26 80 L22 84 L25 90 L21 97 Q24 108 36 108 H84 Q96 108 97 97 L93 90 L96 84 L92 80 Q90 64 80 50Z", M, c.line) + l("M32 86 Q38 88 39 97 M86 86 Q80 88 79 97", c.shade, 2.2) + p("M44 78 L43 108 H59.6 V82Z M76 78 L77 108 H60.4 V82Z", D, c.line, 2.2) + p("M43 98 Q47 95 51 98 Q55 95 60 98 V104 Q60 108.4 56 108.4 H45 Q41 108 43 98Z M77 98 Q73 95 69 98 Q65 95 60 98 V104 Q60 108.4 64 108.4 H75 Q79 108 77 98Z M26 108.4 Q22 100 30 99 Q39 99 40 108.4Z M94 108.4 Q98 100 90 99 Q81 99 80 108.4Z", W, c.line, 2.2) + toes(c, 51, 103.6) + toes(c, 69, 103.6) +
      p("M38 54 L38 64 L44 65 L45 76 L52 75 L55 84 L60 79 L65 84 L68 75 L75 76 L76 65 L82 64 L82 54Z", tint(M, 0.5), c.line, 2)) +
    head(60, 42, both(p("M-22 -9 Q-27 -24 -22 -30 Q-12 -28 -6 -18Z", D, c.line) + f("M-19 -13 Q-22 -21 -20 -25 Q-13 -23 -10 -18Z", PINK)) + p("M0 -20 Q21 -20 24 -4 L29 6 L24 8 L25 14 L18 15 Q10 22 0 22 Q-10 22 -18 15 L-25 14 L-24 8 L-29 6 L-24 -4 Q-21 -20 0 -20Z", M, c.line) + f("M0 -15 Q14 -14 18 -2 Q18 12 9 17 Q0 21 -9 17 Q-18 12 -18 -2 Q-14 -14 0 -15Z", D) + f("M0 4 Q8 5 9 11 Q6 17.6 0 17.6 Q-6 17.6 -9 11 Q-8 5 0 4Z", tint(D, 0.5)) + iris(9.8, -2, 4.9, "#4f9ff0") + catNose(6) + whiskers(c, 15, 10)); },

  // Manx — no tail at all: rump round as a rabbit's and higher than the shoulders, short back, short front legs, tabby bars (t1)
  manx: (c) => { const W = belly(c), D = deepen(c.shade, 0.2); return floorShadow(58, 108, 44) + merge([hind(48, 78, 11, 7), fore(74, 80, 8, -4)], c.shade, c.line) +
    body(merge(["M13 74 Q12 44 42 43 Q62 46 76 58 L94 62 Q103 76 94 88 Q76 96 56 90 Q36 98 22 92 Q13 86 13 74Z", hind(31, 72, 17, -4), fore(90, 78, 9, 0)], c.body, c.line) +
      f("M53 89 Q66 86 72 76 Q86 70 98.4 74 Q99 84 93 89 Q86 86 82 91 Q68 93.4 53 89Z", W) + l("M32 46 Q29 53 31 60 M43 45 Q40 52 42 59 M54 48 Q51 54 53 60 M15.6 66 Q20 68 24 66 M15.6 76 Q20 78 25 75 M20 86 Q25 87 29 84", D, 2.6) + thigh(31, 72, 16, D) + paws(c, 33.6, 92)) +
    head(82, 52, both(p("M-20 -10 Q-26 -23 -22 -29 Q-12 -27 -6 -18Z", c.body, c.line) + f("M-17.6 -14 Q-21.4 -21 -19.6 -24.6 Q-13 -22.6 -10 -18Z", PINK)) + p("M0 -21 Q21 -21 25 -3 Q27 10 17 16 Q9 22 0 22 Q-9 22 -17 16 Q-27 10 -25 -3 Q-21 -21 0 -21Z", c.body, c.line) + f("M0 3 Q11 2 13 10 Q10 20.6 0 20.6 Q-10 20.6 -13 10 Q-11 2 0 3Z", W) + l("M0 -18.6 V-11 M-6 -18 L-5 -11.6 M6 -18 L5 -11.6 M-23.6 3 L-17 4 M23.6 3 L17 4 M-21 9 L-16 9 M21 9 L16 9", D, 2.4) + iris(10.6, -2, 5, COPPER) + catNose(6.6) + whiskers(c, 14, 11, 10)); },

  // Turkish Angora — a dancer in silk: slender, one forepaw lifted, ostrich-plume tail arched over the back, one blue and one amber eye (t2)
  turkishangora: (c) => { const W = tint(c.body, 0.72); return floorShadow(58, 108, 38) +
    tail(p("M34 76 Q18 74 11 60 L15 60 Q8 44 14 30 L18 34 Q20 18 32 12 Q46 10 54 22 L49 24 Q55 32 52 40 L47 37 Q48 46 41 50 L39 45 Q34 54 42 62Z", W, c.line) + l("M22 60 Q18 40 30 26 M31 60 Q27 44 38 32", c.shade, 2.2)) + merge([hind(48, 74, 9, 5), fore(80, 74, 7.4, -3)], c.shade, c.line) +
    body(merge(["M28 72 Q30 58 46 58 Q62 60 72 52 L92 56 Q99 68 92 78 Q84 88 70 86 Q58 82 46 86 Q28 86 28 72Z", hind(40, 70, 12, -5), "M80 74 Q86 86 98 82 Q105 80 106 86 Q111 90 107 95 Q101 97 98 92 Q86 96 78 86Z"], c.body, c.line) + f("M74 85 Q64 84 54 81 Q66 80 71 74 L69 68 L75 70 L75 62 L81 66 L86 60 L92 62 Q95.6 70 90 77 Q82 76 74 85Z", W) + thigh(39, 70, 11, c.shade) + l("M52 66 Q56 69 62 68 M50 73 Q54 76 59 75 M34 66 q3 3 6 1", c.shade, 2.2) + l("M102.4 90.6 l1.4 3 M105 89 l2 2.4", c.line, 1.3, 0.7) + paws(c, 38)) +
    head(82, 44, both(p("M-15 -7 Q-23 -22 -20 -33 Q-8 -28 -3 -16Z", c.body, c.line) + f("M-14 -12 Q-19 -21 -17.6 -27.6 Q-10 -23 -7 -16Z", PINK)) + p("M0 -18 Q15 -18 18 -5 L22 4 L16 6 L15 11 L10 11 Q6 19 0 19 Q-6 19 -10 11 L-15 11 L-16 6 L-22 4 L-18 -5 Q-15 -18 0 -18Z", c.body, c.line) + f("M0 2 Q8 3 9 10 Q6 17.6 0 17.6 Q-6 17.6 -9 10 Q-8 3 0 2Z", W) + `<g class="blink"><ellipse cx="-8.2" cy="-2.4" rx="4.3" ry="4" fill="${BLUE}" stroke="${INK}" stroke-width="1.4"/><ellipse cx="8.2" cy="-2.4" rx="4.3" ry="4" fill="${GOLD}" stroke="${INK}" stroke-width="1.4"/><ellipse cx="-8.2" cy="-2.4" rx="1.8" ry="3.2" fill="${INK}"/><ellipse cx="8.2" cy="-2.4" rx="1.8" ry="3.2" fill="${INK}"/><circle cx="-6.8" cy="-4" r="1.2" fill="#fff"/><circle cx="9.6" cy="-4" r="1.2" fill="#fff"/></g>` + catNose(5) + whiskers(c, 10, 9)); },

  // Cornish Rex — greyhound of cats, side on: back arched high, tucked waist, needle legs, small egg head under huge ears, marcel-waved
  // coat, whip tail (t1)
  cornishrex: (c) => { const W = tint(c.body, 0.45); return floorShadow(60, 108, 42) +
    tail(tube("M30 64 Q12 66 9 48 Q8 34 17 26", c.body, c.line, 3)) + merge([hind(46, 62, 8.6, 9), fore(76, 66, 6.4, -4)], c.shade, c.line) +
    body(merge(["M74 34 Q74 46 66 48 Q52 38 38 47 Q24 56 28 70 Q34 78 46 70 Q56 66 64 76 Q74 84 86 78 Q96 68 91 52 V34Z", hind(38, 60, 11, -6), fore(84, 66, 7.4, 2)], c.body, c.line) + f("M80 79.6 Q70 79 62 71 Q73 72 78 62 Q80 56 82 50 L90 50 Q93.6 62 89 73 Q84 70 80 79.6Z", W) +
      l("M33 57 Q37 52 41 55 T49 52 T57 52 T65 54 M31 65 Q35 60 39 63 T47 60 T55 60 T65 62 M31 74 Q35 69 39 72 T47 68 M33 82 Q36 78 40 80 M68 58 Q71 55 74 57 M82 82 q3 -3 6 0 M82.6 89 q3 -3 5 0", c.shade, 1.9) + paws(c, 37.6, 90)) +
    head(83, 36, both(p("M-13 -4 Q-31 -14 -29 -28 Q-12 -29 -3 -14Z", c.body, c.line) + f("M-14 -9 Q-26 -17 -25 -24.6 Q-13 -24 -7 -14Z", PINK)) + p("M0 -16 Q14 -16 16 -4 Q16 4 10 9 Q8 20 0 20 Q-8 20 -10 9 Q-16 4 -16 -4 Q-14 -16 0 -16Z", c.body, c.line) + f("M-2 -5 Q0 -7 2 -5 L3 4 Q8 6 8 11 Q6 18.6 0 18.6 Q-6 18.6 -8 11 Q-8 6 -3 4Z", W) + l("M-7 -11.4 Q-3.4 -14.4 0 -11.6 T7 -12", c.shade, 1.9) + iris(7.4, -2.4, 4.2, GOLD, 3.6) + catNose(6)); },

  // Ocicat — tawny athlete reared up on its haunches with a paw out to play, thumbprint spots in rows, barred legs, long dark-tipped tail (t2)
  ocicat: (c) => { const W = belly(c), D = deepen(c.shade, 0.5), S = (x, y, a = 3, b = 2.3) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${D}"/>`; return floorShadow(58, 108, 40) +
    tail(tube("M38 100 Q18 104 12 90 Q9 78 17 70", c.body, c.line, 4) + l("M22 97 L20 103 M11 92 L17 89 M9.6 82 L15.4 82.6", D, 2.4) + l("M14.6 73 L17 70", D, 4)) +
    tube("M74 70 Q90 74 98 64", c.shade, c.line, 5.4) +
    body(p("M48 48 Q36 60 32 78 Q26 100 36 108 H88 Q94 103 86 100 Q84 90 82 84 Q86 66 76 48Z", c.body, c.line) + f("M62 60 Q56 80 68 98 Q80 96 80.6 84 Q84 68 76 56Z", W) + l("M70 107 Q72 92 58 86 Q46 86 42 94", c.shade, 2.3) + S(43, 64) + S(40, 73) + S(50, 58) + S(51, 68) + S(38, 83) + S(48, 78) + S(55, 77, 2.4, 2) + S(37, 93, 2.6, 2.2) + S(50, 93) + S(59, 95, 2.6, 2.2) + S(46, 101, 2.6, 2) + S(56, 102, 2.6, 2) + toes(c, 84, 104)) +
    tube("M68 74 Q80 90 97 84", c.body, c.line, 6) + f("M60 66 Q70 64 75 74 L77 78 L73 82 Q64 84 59 78Z", c.body) + l("M79 81 L75.6 87.4 M86 82 L84.6 89", D, 2.4) + l("M96 81.6 L99.4 82.6 M96.4 85.4 L99.6 85.4", c.line, 1.3, 0.8) +
    head(62, 36, both(p("M-18 -7 Q-26 -21 -23 -28 Q-11 -26 -5 -16Z", c.body, c.line) + f("M-16.4 -11 Q-22 -19 -20.4 -24 Q-13 -22 -8.6 -16Z", PINK)) + p("M0 -18 Q18 -18 21 -4 Q22 6 13 11 Q8 20 0 20 Q-8 20 -13 11 Q-22 6 -21 -4 Q-18 -18 0 -18Z", c.body, c.line) + f("M0 2 Q9 3 11 10 Q7 18.6 0 18.6 Q-7 18.6 -11 10 Q-9 3 0 2Z", W) + l("M-3 -15.6 L-5 -9.6 M3 -15.6 L5 -9.6 M0 -15.6 V-12 M-19.6 1 L-14 3 M19.6 1 L14 3 M-17 6.6 L-12.6 7.4 M17 6.6 L12.6 7.4", D, 2.1) + iris(9, -2.4, 4.4, GOLD, 4) + catNose(5.4) + whiskers(c, 12, 9)); },

  // Chartreux — "a potato on toothpicks": stout woolly body on thin legs, seen from the front, round jowls, copper eyes, a set smile (t1)
  chartreux: (c) => { const W = tint(c.body, 0.42); return floorShadow(60, 108, 36) +
    tail(p("M84 82 Q104 80 105 60 Q105 48 97 47 Q89 49 91 58 Q92 66 80 68Z", c.body, c.line)) + p("M38 90 V104 Q38 108 42 108 H50 V90Z M82 90 V104 Q82 108 78 108 H70 V90Z", c.shade, c.line) +
    body(p("M46 88 L46 104 Q45 108.4 50 108.4 H55 Q59 108.4 59 104 V92 H61 V104 Q61 108.4 65 108.4 H70 Q75 108.4 74 104 L74 88Z", c.body, c.line) + p("M60 52 Q92 52 94 76 Q94 98 60 99 Q26 98 26 76 Q28 52 60 52Z", c.body, c.line) + f("M46 70 Q44 94 60 94.6 Q76 94 74 70Z", W) + f("M47.4 96 H57.8 V101 H47.4Z M62.2 96 H72.6 V101 H62.2Z", c.body) + l("M33 74 l2 4 M37 82 l2 4 M31 82 l2 4 M87 74 l-2 4 M83 82 l-2 4 M89 82 l-2 4", c.shade, 2.2) + toes(c, 52, 104) + toes(c, 68, 104)) +
    head(60, 42, both(p("M-17 -14 Q-22 -26 -18 -32 Q-9 -29 -5 -20Z", c.body, c.line) + f("M-14.8 -17 Q-17.6 -24 -15.6 -27.6 Q-10.6 -25 -8.6 -20Z", PINK)) + p("M0 -21 Q18 -22 23 -7 Q32 2 28 13 Q20 24 0 24 Q-20 24 -28 13 Q-32 2 -23 -7 Q-18 -22 0 -21Z", c.body, c.line) + f("M0 6 Q6 2 11 6 Q16 12 10 17 Q5 20.6 0 20 Q-5 20.6 -10 17 Q-16 12 -11 6 Q-6 2 0 6Z", W) + iris(11, -3, 5.4, COPPER) + f("M-3 6 Q0 4.6 3 6 Q2 9 0 9.4 Q-2 9 -3 6Z", c.line) + l("M0 9.4 V11 M-13 8 Q-9 14.6 0 11.6 Q9 14.6 13 8", INK, 1.6) + whiskers(c, 18, 11, 10)); },

  // Devon Rex — a pixie: enormous low-set ears, elfin wedge face, saucer eyes, slim crouch ready to pounce, loose curls (t1)
  devonrex: (c) => { const W = tint(c.body, 0.42); return floorShadow(60, 108, 40) +
    tail(tube("M32 82 Q13 82 11 64 Q12 53 20 50", c.body, c.line, 3.4)) + merge([hind(45, 78, 9, 5), fore(72, 82, 7, -5)], c.shade, c.line) +
    body(merge(["M26 78 Q28 61 48 61 L82 64 Q93 76 88 86 Q80 94 68 91 Q56 88 46 91 Q28 92 26 78Z", hind(38, 75, 12, -5), fore(79.6, 80, 8.4, 4)], c.body, c.line) + f("M76 91.4 Q66 91 54 87.4 Q68 86 71 76 L87 74 Q91 82 86 87 Q80 82 76 91.4Z", W) +
      l("M30 77 q3 -4 6 0 q3 4 6 0 M30 86 q3 -4 6 0 q3 4 6 0 M34 68 q3 -4 6 0 q3 4 6 0 M54 75 q3 -4 6 0 q2 3 4 1 M52 83 q3 -4 6 0 q2 3 4 1 M83 93 q3 -3 5 0 M29 96 q3 -3 5 0", c.shade, 2) + thigh(37, 75, 12, c.shade) + paws(c, 36, 88)) +
    head(68, 48, both(p("M-15 5 Q-36 0 -42 -20 Q-36 -32 -20 -28 Q-10 -24 -8 -14Z", c.body, c.line) + f("M-18 0 Q-32 -4 -37 -19 Q-32 -27 -21 -24 Q-15 -20 -16 -10Z", PINK)) + p("M0 -21 Q16 -21 21 -7 Q25 3 17 10 Q11 13 10 18 Q6 24 0 24 Q-6 24 -10 18 Q-11 13 -17 10 Q-25 3 -21 -7 Q-16 -21 0 -21Z", c.body, c.line) + f("M0 6 Q8 7 8.6 15 Q5 22.4 0 22.4 Q-5 22.4 -8.6 15 Q-8 7 0 6Z", W) + l("M-9 -14 q3 -4 6 0 q3 4 6 0 q3 -4 6 0", c.shade, 2) + iris(10, -1, 7, "#b7dc5e") + catNose(9)); },

  // Snowshoe Cat — lying like a sphinx in profile, dark points, white inverted V on the face, snow-white boots and bib, blue eyes (t1)
  snowshoecat: (c) => { const D = deepen(c.shade, 0.42), M = tint(c.body, 0.15), W = "#ffffff", L = deepen(c.line, 0.15); return floorShadow(60, 106, 48) +
    tail(tube("M20 88 Q9 74 13 58 Q17 48 26 50", D, L, 4.4)) +
    body(p("M14 90 Q16 70 40 67 Q58 68 68 56 H96 Q104 72 100 88 L98 106 H24 Q14 102 14 90Z", M, L) + f("M74 64 H97.6 Q102 76 98.6 88 L98 100 H78 Q70 84 74 64Z", W) + p("M20 104 Q18 82 38 80 Q56 82 57 96 L70 98 Q76 102 73 107.6 H28 Q21 107 20 104Z", M, L, 2.2) + p("M58 97 L70 98 Q76 102 73 107.6 H54 Q53 101 58 97Z", W, L, 2.2) + p("M76 94 H100 Q113 96 113 102 Q112 107.6 104 107.6 H76 Q72 100 76 94Z", D, L, 2.2) + p("M96 94.4 H101 Q113 96 113 102 Q112 107.6 104 107.6 H95 Q93 100 96 94.4Z", W, L, 2.2) + l("M106 101 h4 M105 104.4 h4 M66 102 h4", L, 1.3, 0.7)) +
    head(82, 42, both(p("M-20 -9 Q-26 -25 -22 -32 Q-11 -28 -5 -18Z", D, L) + f("M-17.6 -13 Q-22 -22 -20 -27 Q-13 -24 -9.4 -18Z", PINK)) + p("M0 -20 Q20 -20 23 -5 Q24 7 15 13 Q8 21 0 21 Q-8 21 -15 13 Q-24 7 -23 -5 Q-20 -20 0 -20Z", M, L) + f("M0 -18.6 Q18 -17 20 -4 Q20 6 13 9 L0 -8 L-13 9 Q-20 6 -20 -4 Q-18 -17 0 -18.6Z", D) + f("M0 -12 Q3 -3 14 8 Q14 12 12 14 Q7 19.6 0 19.6 Q-7 19.6 -12 14 Q-14 12 -14 8 Q-3 -3 0 -12Z", W) + iris(10.4, -3, 5, BLUE) + catNose(6) + whiskers({ line: L }, 13, 10, 10)); },
};

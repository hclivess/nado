// pets-art/dogbreeds.js — hand-drawn SVG art for CLASSIC DOG BREEDS (NADO Pets), one drawing per breed.
// Each breed has its own pose and silhouette (profile, sitting, play bow, lying …) so no two are the same dog with other ears.
// The coat `c` is dealt at hatch: c.body, c.shade and c.line carry it, lighter and darker markings are mixed from it; the only
// fixed colours are noses, eyes, teeth, tongues and the Saint Bernard's keg. Paint stays within x,y 6..114, feet on y ~108.
// Frontal heads are drawn around (0,0) and placed by `head`, so both halves of a face are the same half mirrored.
import { eyes, eye, INK, lum, tint, deepen, floorShadow, tube } from "../pets-draw.js";

const TONGUE = "#eb8f8f", MOUTH = "#7c3038";

// ── pen strokes shared by the drawings of this file (no bodies here) ──
const p = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const f = (d, col, o = 1) => `<path d="${d}" fill="${col}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const l = (d, col, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const both = (s) => s + `<g transform="scale(-1 1)">${s}</g>`;
const head = (x, y, s) => `<g class="head-tilt"><g transform="translate(${x} ${y})">${s}</g></g>`;
const tail = (s) => `<g class="tail-wag">${s}</g>`;
const body = (s) => `<g class="breathe">${s}</g>`;
// a light ring behind an eye keeps it readable on a dark coat
const ring = (c, x, y, r) => lum(c.body) < 0.42 ? `<circle cx="${x}" cy="${y}" r="${(r + 1).toFixed(1)}" fill="${tint(c.body, 0.55)}"/>` : "";
const two = (c, dx, y, r) => ring(c, -dx, y, r) + ring(c, dx, y, r) + eyes(-dx, dx, y, r);
const one = (c, x, y, r) => ring(c, x, y, r) + eye(x, y, r);
const ice = (xs, y, r) => `<g class="blink">${xs.map((x) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#8fd0f5" stroke="${INK}" stroke-width="1.4"/><circle cx="${x}" cy="${y}" r="${(r * 0.46).toFixed(1)}" fill="${INK}"/><circle cx="${(x + r * 0.36).toFixed(1)}" cy="${(y - r * 0.4).toFixed(1)}" r="${(r * 0.28).toFixed(1)}" fill="#fff"/>`).join("")}</g>`;
const nose = (x, y, w = 4) => `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${(w * 0.74).toFixed(1)}" fill="${INK}"/><ellipse cx="${(x - w * 0.25).toFixed(1)}" cy="${(y - w * 0.3).toFixed(1)}" rx="${(w * 0.35).toFixed(1)}" ry="${(w * 0.16).toFixed(1)}" fill="#fff" opacity=".6"/>`;
const lips = (y, w = 6, col = INK) => l(`M0 ${y} v3 M${-w} ${y + 2} Q${-w / 2} ${y + 6} 0 ${y + 3} Q${w / 2} ${y + 6} ${w} ${y + 2}`, col, 1.6);
const toes = (c, x, y) => l(`M${x - 2} ${y} v3 M${x + 2} ${y} v3`, c.line, 1.3, 0.7);
// a scalloped (k > 1) or shaggy (k < 1) ring of n locks around an ellipse
const fur = (cx, cy, rx, ry, n, k) => { const at = (i, m) => { const a = (i / n) * 2 * Math.PI - 1.57; return `${(cx + rx * m * Math.cos(a)).toFixed(1)} ${(cy + ry * m * Math.sin(a)).toFixed(1)}`; };
  let d = `M${at(0, 1)}`; for (let i = 0; i < n; i++) d += `Q${at(i + 0.5, k)} ${at(i + 1, 1)}`; return d + "Z"; };

export const ART_DOGBREEDS = {
  // Labrador — solid and plain-coated, standing square, thick straight otter tail, broad head, short drop ears, open grin (t1)
  labrador: (c) => { const W = tint(c.body, 0.45); return floorShadow(60, 108, 44) +
    tail(p("M28 60 Q12 56 6 36 Q10 31 15 36 Q22 48 38 54Z", c.body, c.line) + l("M12 42 Q18 53 28 57", c.shade, 2)) +
    p("M42 80 Q48 90 46 95 L48 104 Q48 108 52 108 H62 Q66 104 59 101 L57 94 L60 80Z M80 80 L89 94 L90 104 Q90 108 94 108 H104 Q107 104 101 101 L98 78Z", c.shade, c.line) +
    body(p("M62 50 Q46 54 34 54 Q21 55 18 67 Q16 77 21 84 Q22 90 18 95 L20 104 Q20 108 24 108 H37 Q41 104 34 101 L33 96 Q42 92 48 84 Q58 90 69 88 L70 104 Q70 108 74 108 H87 Q91 104 84 101 L86 88 Q99 78 97 60 L92 50Z", c.body, c.line) +
      f("M69 86.6 Q58 88.6 49 82.6 Q60 82 66 76 Q74 64 95 62 Q96 78 84.6 86.6 L83 100 H71.4Z", W, 0.75) + l("M48 84 Q52 72 40 64 M69 87 Q64 78 68 68", c.shade, 2.4) + toes(c, 80, 103) + toes(c, 30, 103)) +
    head(80, 39, p("M0 -22 Q18 -23 20 -6 Q22 6 15 13 Q9 22 0 22 Q-9 22 -15 13 Q-22 6 -20 -6 Q-18 -23 0 -22Z", c.body, c.line) + f("M0 0 Q14 0 14 10 Q9 20.6 0 20.6 Q-9 20.6 -14 10 Q-14 0 0 0Z", W) +
      both(p("M-12 -20 Q-25 -22 -28 -9 Q-29 4 -23 6 Q-17 3 -16 -8 Q-15 -14 -12 -20Z", c.shade, c.line)) + l("M-12 -12 Q-9 -14.6 -6 -12.6 M12 -12 Q9 -14.6 6 -12.6", c.shade, 2) + p("M-7 11 Q0 13 7 11 Q6 21 0 21 Q-6 21 -7 11Z", MOUTH, INK, 1.4) + p("M-4 15 Q0 13 4 15 L4.4 23 Q3 27 0 27 Q-3 27 -4.4 23Z", TONGUE, INK, 1.2) + f("M-8 9.6 Q-4 14.4 0 11 Q4 14.4 8 9.6 L5 5 H-5Z", W) + l("M0 6 V10.6 M-8.6 9.4 Q-4 14.4 0 10.8 Q4 14.4 8.6 9.4 M0 17 V23", INK, 1.5) + two(c, 9, -4, 3.9) + nose(0, 4, 5)); },

  // Husky — sitting square on, dark cap coming to a point over a white face, pricked ears, ice-blue eyes, brush curled round (t2)
  husky: (c) => { const W = tint(c.body, 0.88), D = c.body; return floorShadow(60, 108, 40) +
    tail(p("M74 98 Q90 96 92 82 Q90 72 98 68 Q110 72 110 86 Q106 108 78 108Z", D, c.line) + f("M94 77 Q92 71 98 69.4 Q108.6 73 108.8 84 Q102 78 94 77Z", W)) +
    body(p("M42 50 Q34 66 32 84 Q26 104 36 108 H84 Q94 104 88 84 Q86 66 78 50Z", D, c.line) + f("M45 56 Q42 72 48 84 L49 106.8 H71 L72 84 Q78 72 75 56Z", W) + l("M60 88 V107 M48 84 L47 98 M72 84 L73 98", c.line, 2) + f("M44 54 Q37 68 34.6 82 Q40 80 45.6 82 Q42 72 44 54Z M76 54 Q83 68 85.4 82 Q80 80 74.4 82 Q78 72 76 54Z", c.shade) + l("M36 92 Q42 96 42 104 M84 92 Q78 96 78 104", c.line, 1.8, 0.7) +
      p("M46 108 Q44 100 53 100 Q61 101 60 108Z M74 108 Q76 100 67 100 Q59 101 60 108Z", W, c.line, 2.2) + toes(c, 53, 104) + toes(c, 67, 104)) +
    head(60, 38, both(p("M-21 -8 Q-24 -26 -20 -31 Q-11 -28 -4 -17Z", D, c.line) + f("M-18 -13 Q-19.6 -23 -18 -26 Q-12 -23 -9 -18Z", TONGUE, 0.7)) +
      p("M0 -20 Q20 -20 22 -4 L26 4 L21 8 Q16 13 11 18 Q6 23 0 23 Q-6 23 -11 18 Q-16 13 -21 8 L-26 4 L-22 -4 Q-20 -20 0 -20Z", D, c.line) +
      f("M0 -5 Q3 -14 9 -12 Q17 -11 18 0 L23 4 Q15 11 10 17 Q5 21.6 0 21.6 Q-5 21.6 -10 17 Q-15 11 -23 4 L-18 0 Q-17 -11 -9 -12 Q-3 -14 0 -5Z", W) + f("M-20.4 -4 Q-18 -17 -5 -18.6 Q-14 -15 -17.4 -3Z M20.4 -4 Q18 -17 5 -18.6 Q14 -15 17.4 -3Z", c.shade) + ice([-9, 9], -3, 3.7) + nose(0, 7, 4.4) + lips(10, 7) + l("M0 -12 V-16", W, 2)); },

  // German Shepherd — alert in profile, back sloping to the rump, dark saddle and muzzle, tall ears, low bushy tail (t2)
  germanshepherd: (c) => { const D = deepen(c.shade, 0.5), W = tint(c.body, 0.45), L = deepen(c.line, 0.25); return floorShadow(58, 108, 42) +
    tail(p("M32 66 Q18 68 13 82 Q8 92 9 100 Q20 101 27 90 Q34 80 36 72Z", D, L)) +
    p("M46 80 L54 92 L53 108 H63 L62 90 L60 80Z M70 80 V108 H81 V80Z", c.shade, L) + p("M78 30 L84 9 Q91 14 92 28Z", c.shade, L) +
    body(p("M70 34 L70 10 Q78 12 84 24 Q92 26 96 32 L109 36 Q113 39 111 44 Q102 50 92 49 Q88 53 89 60 Q92 72 87 82 L87 102 Q93 103 93 108 H77 L75 87 Q60 88 50 82 Q44 88 41 94 L43 103 Q48 104 48 108 H32 L30 94 Q32 88 28 82 Q20 74 25 65 Q42 58 58 52 Q68 46 70 34Z", c.body, L) +
      f("M25.6 65.6 Q42 58.6 58.4 52.6 Q68 46.6 70.6 38 Q78 40 77 50 Q76 66 62 72 Q46 70 29 81.4 Q21.6 73 25.6 65.6Z", D) + f("M75 85.8 Q62 86.4 52 81.6 Q64 80 72 74 Q82 66 84 52 L91 49 Q87 54 88 61 Q90 72 86 81 L85.8 101 H78Z", W, 0.75) + f("M95 32.6 L108.8 37 Q111.6 40 110 43.4 Q101 48.6 92.6 47.6 Q90 40 95 32.6Z", D) + f("M73 32 L72 14.6 Q77 17 80.6 25Z", TONGUE, 0.75)) +
    l("M109 43.6 Q102 45 97 42.4", tint(D, 0.45), 1.5) + f("M106 34.6 Q113.4 36 112 40.4 Q107 40 106 34.6Z", INK) + one(c, 87, 33, 3.1) + toes(c, 87, 103.6); },

  // Bulldog — square on and as wide as tall: bowed forelegs, huge jowls, underbite with two teeth, wrinkled brow, rose ears (t1)
  bulldog: (c) => { const W = tint(c.body, 0.72); return floorShadow(60, 108, 46) +
    p("M34 84 Q26 96 30 108 H46 V84Z M86 84 Q94 96 90 108 H74 V84Z", c.shade, c.line) +
    body(p("M30 52 Q12 60 13 78 Q12 88 18 92 Q12 98 14 108 H34 Q38 98 40 92 Q60 98 80 92 Q82 98 86 108 H106 Q108 98 102 92 Q108 88 107 78 Q108 60 90 52Z", c.body, c.line) + f("M36 64 Q34 86 46 91.6 Q60 95 74 91.6 Q86 86 84 64Z", W) + l("M22 82 Q27 88 34 88 M98 82 Q93 88 86 88", c.shade, 2.4) + toes(c, 23, 103) + toes(c, 97, 103)) +
    head(60, 48, both(p("M-20 -22 Q-34 -30 -37 -20 Q-34 -12 -28 -12 Q-24 -8 -20 -12Z", c.shade, c.line)) + p("M0 -28 Q26 -29 30 -8 Q38 4 34 16 Q28 29 0 28 Q-28 29 -34 16 Q-38 4 -30 -8 Q-26 -29 0 -28Z", c.body, c.line) +
      l("M-9 -20 Q0 -25 9 -20 M-12 -14.6 Q0 -20 12 -14.6", c.shade, 2.2) + f("M-4 -26.8 H4 Q3.6 -12 0 -5 Q-3.6 -12 -4 -26.8Z", W, 0.6) +
      p("M-13 17 Q0 12 13 17 Q12 26 0 26 Q-12 26 -13 17Z", c.shade, c.line, 2) + f("M-9 17 L-6.6 10.6 L-4 16Z M9 17 L6.6 10.6 L4 16Z", "#fff") + p("M0 3 Q7 -4 17 0 Q29 6 27 18 Q24 25 17 22 Q8 18 0 12 Q-8 18 -17 22 Q-24 25 -27 18 Q-29 6 -17 0 Q-7 -4 0 3Z", W, c.line, 2.2) + f("M-9 18 L-7 11 L-4 15.6Z M9 18 L7 11 L4 15.6Z", "#fff") +
      l("M-15 8 h.1 M-19 12 h.1 M15 8 h.1 M19 12 h.1", c.line, 2) + two(c, 16, -7, 3.8) + nose(0, 1, 6)); },

  // Chihuahua — a big apple head with enormous ears and round eyes on a tiny fine-legged body, tail held up in a sickle (t1)
  chihuahua: (c) => { const W = tint(c.body, 0.68); return floorShadow(60, 108, 32) +
    tail(tube("M42 80 Q24 78 23 60 Q24 50 32 50", c.body, c.line, 4.6)) +
    p("M54 88 V108 H62 V88Z M69 88 V108 H77 V88Z", c.shade, c.line) +
    body(p("M37 82 Q38 74 50 74 L84 70 Q90 78 87 90 L87 104 Q91 105 90 108 H79 L78 94 Q66 98 54 94 L49 98 L48 104 Q52 105 51 108 H40 L40 96 Q35 90 37 82Z", c.body, c.line) + f("M72 76 Q86 74 86 84 Q86 92 79 93 Q66 96.6 56 93 Q70 90 72 76Z", W) + l("M54 94 Q46 91 47 82", c.shade, 2)) +
    head(74, 48, both(p("M-15 -8 Q-42 -20 -39 -36 Q-20 -39 -5 -20Z", c.body, c.line) + f("M-16 -13 Q-35 -23 -34.4 -32 Q-21 -33 -9 -19Z", TONGUE, 0.75)) + p("M0 -24 Q24 -25 26 -4 Q26 9 14 13 Q8 23 0 23 Q-8 23 -14 13 Q-26 9 -26 -4 Q-24 -25 0 -24Z", c.body, c.line) +
      f("M0 0 Q5 3 11 9 Q10 21.6 0 21.6 Q-10 21.6 -11 9 Q-5 3 0 0Z", W) + f("M-15 -13 Q-11 -16 -8 -13 Q-11 -11 -15 -13Z M15 -13 Q11 -16 8 -13 Q11 -11 15 -13Z", W) + two(c, 13, -2, 5.6) + nose(0, 9, 3.6) + lips(11.4, 5)); },

  // Pug — cobby and sitting half turned, black crinkled mask, great round eyes, button ears, tail curled tight on the hip (t1)
  pug: (c) => { const D = deepen(c.shade, 0.62), W = tint(c.body, 0.4); return floorShadow(60, 108, 40) +
    body(p("M46 52 Q28 66 25 86 Q22 104 32 108 H92 Q99 104 92 100 Q95 80 92 62Z", c.body, c.line) + f("M66 66 Q62 84 72 92 Q86 92 90 80 L90 64Z", W) + l("M58 107 Q64 86 48 80 Q36 78 30 90", c.shade, 2.4) + p("M70 78 Q68 94 71 101 Q66 108.4 74 108.4 H84 Q88 104 82 100", "none", c.line, 2.2) + toes(c, 78, 103.6) + toes(c, 90, 103.6)) +
    tail(p("M34 88 Q17 90 14 76 Q14 62 27 62 Q38 65 35 75 Q31 82 25 78 Q22 74 26 72", c.body, c.line, 2.4)) +
    head(68, 40, p("M0 -27 Q28 -28 30 -4 Q31 18 16 24 Q0 30 -16 24 Q-31 18 -30 -4 Q-28 -28 0 -27Z", c.body, c.line) + both(p("M-12 -25 Q-30 -31 -34 -16 Q-34 -5 -28 -4 Q-20 -12 -12 -25Z", D, c.line)) +
      f("M0 -4 Q8 -7 15 -4 Q22 6 17 17 Q10 24 0 24 Q-10 24 -17 17 Q-22 6 -15 -4 Q-8 -7 0 -4Z", D) + l("M-9 -16 Q0 -22 9 -16 M-7 -11 Q0 -16 7 -11 M0 -23 V-18", c.shade, 2.2) + `<circle cx="-15" cy="-3" r="7" fill="${tint(c.body, 0.75)}"/><circle cx="15" cy="-3" r="7" fill="${tint(c.body, 0.75)}"/>` + eyes(-15, 15, -3, 5.6) +
      nose(0, 5, 4.8) + l("M0 8.6 V12 M-11 12.6 Q-5 16 0 12 Q5 16 11 12.6", tint(D, 0.5), 1.7) + f("M-4 13.4 Q0 12.4 4 13.4 Q4 20 0 20 Q-4 20 -4 13.4Z", TONGUE)); },

  // Boxer — up on his toes and boxing: one white glove raised, deep chest, tucked waist, square black muzzle with an underjaw, folded ears, wrinkled brow (t2)
  boxer: (c) => { const W = tint(c.body, 0.85), D = deepen(c.shade, 0.6); return floorShadow(56, 108, 42) +
    tail(p("M26 58 Q18 52 17 43 Q21 39 25 42 Q27 49 36 54Z", c.body, c.line)) +
    p("M42 78 Q47 88 45 95 L48 104 Q48 108 52 108 H62 Q65 104 58 101 L56 94 Q60 86 60 76Z", c.shade, c.line) +
    p("M76 64 Q88 74 96 72 Q95 62 92 57 Q94 48 103 49 Q113 52 112 61 Q111 68 107 71 Q106 86 92 88 Q82 88 74 80Z", c.shade, c.line) + p("M91 58 Q89 47 101 47 Q113 48 113 59 Q113 67 105 69 Q96 69 91 58Z", W, c.line) + l("M101 50 Q104 54 103 59 M107 51 Q110 55 109 60", c.line, 1.6) +
    body(p("M56 46 Q42 50 31 50 Q20 52 17 63 Q15 74 21 82 Q22 88 17 94 L20 104 Q20 108 24 108 H37 Q40 104 33 101 L32 95 Q42 88 46 76 Q54 86 64 88 L65 104 Q65 108 69 108 H82 Q85 104 79 101 L80 86 Q92 76 90 60 Q88 52 84 46Z", c.body, c.line) +
      f("M74 58 Q88 60 88.8 64 Q89 76 79 84.6 Q70 80 69 70 Q70 62 74 58Z M65.4 95 H78.6 L78 101.6 Q83 104 82 106.8 H69 Q66.4 106.8 66.2 104Z M18.8 97 L31.6 96 L32 101.6 Q38 104 37 106.8 H24 Q21.4 106.8 21 104Z", W) + l("M46 76 Q48 64 38 59 M64 87 Q60 76 64 66 M52 78 Q50 70 53 64", c.shade, 2.2) + toes(c, 75, 103) + toes(c, 30, 103)) +
    head(70, 36, p("M0 -25 Q16 -26 20 -14 Q24 -2 20 8 Q18 24 0 25 Q-18 24 -20 8 Q-24 -2 -20 -14 Q-16 -26 0 -25Z", c.body, c.line) + both(p("M-9 -23 Q-24 -30 -31 -19 Q-32 -6 -25 0 Q-19 -4 -18 -13 Q-15 -19 -9 -23Z", c.shade, c.line)) +
      f("M-3 -23.6 H3 Q4 -8 2 -2 H-2 Q-4 -8 -3 -23.6Z", W) + l("M-7 -13 Q-11 -16 -14 -12 M7 -13 Q11 -16 14 -12", c.shade, 2) + p("M-13 13 Q0 11 13 13 Q12 24 0 24 Q-12 24 -13 13Z", W, INK, 1.6) + f("M0 -2 Q8 -4 14 2 Q19 9 15 16 Q8 20 0 13 Q-8 20 -15 16 Q-19 9 -14 2 Q-8 -4 0 -2Z", D) + l("M0 6 V13 M-14.4 16 Q-7 20 0 13 Q7 20 14.4 16", tint(D, 0.5), 1.5) + two(c, 10.5, -6, 3.9) + nose(0, 2, 5.6)); },

  // Rottweiler — massive sitter: broad dark front, tan points on brows, cheeks, chest and legs, small triangular ears (t2)
  rottweiler: (c) => { const D = c.shade, T = tint(c.body, 0.62), L = deepen(c.line, 0.2); return floorShadow(60, 108, 44) +
    body(p("M36 48 Q20 60 20 80 Q14 102 24 108 H96 Q106 102 100 80 Q100 60 84 48Z", D, L) + f("M38 68 Q48 68 55 79 Q46 85 40 79 Q37 74 38 68Z M82 68 Q72 68 65 79 Q74 85 80 79 Q83 74 82 68Z", T) + l("M45 86 L46 100 M75 86 L74 100 M60 86 V106", L, 2.2) + l("M25 92 Q34 94 35 104 M95 92 Q86 94 85 104", L, 2) +
      p("M42 108.4 Q40 99 50 99 Q60 99 60 108.4Z M78 108.4 Q80 99 70 99 Q60 99 60 108.4Z M22 108.4 Q22 101 30 101 Q38 102 37 108.4Z M98 108.4 Q98 101 90 101 Q82 102 83 108.4Z", T, L, 2.2) + toes(c, 50, 104) + toes(c, 70, 104)) +
    head(60, 38, p("M0 -25 Q25 -26 28 -6 Q30 8 20 15 Q13 26 0 26 Q-13 26 -20 15 Q-30 8 -28 -6 Q-25 -26 0 -25Z", D, L) + both(p("M-14 -23 Q-30 -29 -36 -15 Q-37 -3 -30 0 Q-24 -8 -14 -23Z", D, L) + f("M-23 0 Q-15 4 -13 8 L-16 15 Q-24 11 -26 4Z M-15 -13.4 Q-10 -17 -7 -12.4 Q-10 -9.6 -15 -13.4Z", T)) +
      f("M0 0 Q14 -1 16 11 Q12 24.6 0 24.6 Q-12 24.6 -16 11 Q-14 -1 0 0Z", T) + f("M-8 0 Q0 -5 8 0 Q4 7 0 8 Q-4 7 -8 0Z", D) + p("M-5 14 Q0 25 5 14Z", TONGUE, INK, 1.3) + nose(0, 4, 5.4) + lips(8, 9) + two(c, 11, -5, 3.7)); },

  // Doberman — sleek and upright, sitting square on: long neck, narrow wedge head, tall pointed ears, tan brows, muzzle, chest triangles and feet (t2)
  doberman: (c) => { const T = tint(c.body, 0.62), D = deepen(c.shade, 0.15); return floorShadow(60, 108, 38) +
    tail(p("M80 98 Q96 100 103 88 Q108 88 108 93 Q104 107 82 107Z", c.body, c.line)) +
    body(p("M47 42 Q47 54 40 62 Q33 70 35 84 Q24 92 26 103 Q27 108 34 108 H86 Q93 108 94 103 Q96 92 85 84 Q87 70 80 62 Q73 54 73 42Z", c.body, c.line) + f("M36 84 Q27 92 28 102 Q29 106.8 34 106.8 H45 Q46 94 36 84Z M84 84 Q93 92 92 102 Q91 106.8 86 106.8 H75 Q74 94 84 84Z", c.shade) +
      f("M58 66 Q48 60 43 68 Q46 77 57 77Z M62 66 Q72 60 77 68 Q74 77 63 77Z", T) + l("M46 80 Q49 92 46.6 104 M74 80 Q71 92 73.4 104 M60 86 V106 M44 48 Q46 56 44 60 M76 48 Q74 56 76 60", c.line, 2) + l("M36 85 Q44 90 46 99 M84 85 Q76 90 74 99", D, 2.2) +
      p("M45 108 Q43 98 52.5 97 Q61 98 60 108Z M75 108 Q77 98 67.5 97 Q59 98 60 108Z", T, c.line, 2.2) + toes(c, 52.6, 103.6) + toes(c, 67.4, 103.6)) +
    head(60, 34, both(p("M-15 -8 Q-21 -20 -14 -29 Q-5 -22 -3 -14Z", c.body, c.line) + f("M-13.4 -11 Q-16.6 -19 -13 -24.6 Q-7 -19 -6 -14Z", TONGUE, 0.75)) + p("M0 -17 Q14 -18 16.6 -5 Q17 3 12 8 Q12 20 6 25 Q0 28 -6 25 Q-12 20 -12 8 Q-17 3 -16.6 -5 Q-14 -18 0 -17Z", c.body, c.line) +
      f("M-15.4 0 Q-9 4 -5 5 L0 8 L5 5 Q9 4 15.4 0 Q15 4 11 7.6 Q11 19 5.6 24 Q0 26.6 -5.6 24 Q-11 19 -11 7.6 Q-15 4 -15.4 0Z", T) + f("M-10.6 -9.4 Q-7 -13 -4 -8.6 Q-7 -7.4 -10.6 -9.4Z M10.6 -9.4 Q7 -13 4 -8.6 Q7 -7.4 10.6 -9.4Z", T) + f("M-3.4 -4 Q0 -6 3.4 -4 L5 11 H-5Z", D, 0.7) + two(c, 8.4, -2.4, 3.7) + nose(0, 13, 4.8) + lips(19, 6)); },

  // Greyhound — flat out at the gallop: all four feet off the ground, arched loin, very deep chest, tucked waist, long neck and needle muzzle, whip tail (t2)
  greyhound: (c) => { const W = tint(c.body, 0.6), D = deepen(c.shade, 0.15); return floorShadow(60, 109, 42) +
    tail(tube("M22 56 Q12 52 9 40 Q9 33 14 31", c.body, c.line, 3)) +
    p("M36 60 Q34 74 26 80 L17 92 Q12 98 17 101 L24 98 L32 88 Q44 80 50 68Z M80 66 Q86 80 84 90 L77 101 Q76 107 82 107 L88 104 L93 92 Q95 78 92 64Z", D, c.line) +
    body(p("M80 40 Q68 44 56 44 Q36 42 25 54 Q18 62 16 70 Q14 77 9 83 L6 92 Q4 99 10 99 L17 96 Q18 87 26 82 Q42 76 48 66 Q56 80 70 82 Q79 82 85 74 Q91 79 95 86 L107 91 Q114 91 113 85 L104 80 Q101 68 95 60 Q92 54 94 46 L108 42 Q115 39 113 35 L101 28 Q97 19 88 20 Q80 23 80 40Z", c.body, c.line) +
      f("M49.6 65 Q58 78.4 70 80.6 Q79 80.6 85 72 Q91 62 91.6 46 L106 41.6 Q100 42 94 40 Q88 40 87 50 Q80 68 49.6 65Z", W) + l("M48 66 Q48 56 38 53 M84 73 Q78 66 80 56 M60 58 Q57 64 61 70 M66 57 Q63 64 67 72 M72 56 Q69 64 73 72", c.shade, 2)) +
    f("M107 31.6 Q115 34 113.4 38 Q108.6 38 107 31.6Z", INK) + l("M111 39.4 Q104 41 99 38", INK, 1.4) + p("M88 22 Q78 14 69 18 Q70 26 79 30 Q87 31 88 22Z", c.shade, c.line, 2.2) + one(c, 95, 29, 3.3) + l("M91 23.6 Q94.6 22 98 24.6", c.shade, 1.8) +
    l("M22 107 H34 M52 104 H60", c.shade, 2, 0.6); },

  // Shiba Inu — compact standing fox of a dog: thick tail curled over the back, cream cheeks, brows and legs, small ears, grin (t2)
  shibainu: (c) => { const W = tint(c.body, 0.84); return floorShadow(60, 108, 42) +
    tail(p("M30 68 Q12 62 12 44 Q14 28 30 28 Q46 30 45 44 Q42 55 32 52 Q26 48 30 43 Q26 42 25 48 Q27 56 40 60Z", c.body, c.line) + f("M18 38 Q24 30 34 32 Q30 37 23 39 Q17 44 17 51 Q13.6 45 18 38Z", W)) +
    p("M42 84 Q47 92 45 96 L47 104 Q47 108 51 108 H60 Q63 104 57 101 L56 95 L60 84Z M80 84 L88 95 V104 Q88 108 92 108 H101 Q104 104 98 101 L97 82Z", tint(c.shade, 0.35), c.line) +
    body(p("M62 56 Q46 59 35 58 Q22 60 20 71 Q18 80 23 86 Q24 91 20 96 L22 104 Q22 108 26 108 H37 Q41 104 34 101 L34 97 Q43 94 48 87 Q58 92 69 90 L70 104 Q70 108 74 108 H86 Q90 104 83 101 L85 90 Q98 80 96 62 L92 54Z", c.body, c.line) + f("M68.6 88.6 Q58 90.6 49.4 85.6 Q58 85 66 79 Q68 68 78 62 L94.8 64 Q96 79 83.6 89 L82 101.6 Q87.6 104 86 106.8 H74 Q71.6 106.8 71.2 104Z M21.6 98 L33 97.6 L33 101.6 Q38.6 104 37 106.8 H26 Q23.4 106.8 23.2 104Z", W) + l("M48 87 Q51 76 41 69", c.shade, 2.2) + toes(c, 79, 103) + toes(c, 30, 103)) +
    head(78, 40, both(p("M-21 -8 Q-24 -25 -20 -29 Q-11 -27 -4 -17Z", c.body, c.line) + f("M-18 -13 Q-19.4 -21 -18 -24 Q-12 -22 -9 -18Z", W)) + p("M0 -20 Q18 -20 21 -6 Q29 4 25 12 Q17 21 0 22 Q-17 21 -25 12 Q-29 4 -21 -6 Q-18 -20 0 -20Z", c.body, c.line) +
      f("M0 2 Q5 0 8 4 Q18 2 25.4 5 Q26 10 23 12 Q15 20 0 20.8 Q-15 20 -23 12 Q-26 10 -25.4 5 Q-18 2 -8 4 Q-5 0 0 2Z M-12 -11 Q-8 -14 -6 -10.6 Q-9 -8.6 -12 -11Z M12 -11 Q8 -14 6 -10.6 Q9 -8.6 12 -11Z", W) + two(c, 10.6, -3, 3.2) + nose(0, 6, 4) + l("M0 8 V11 M-9 9.6 Q-5 15 0 11 Q5 15 9 9.6", INK, 1.7)); },

  // Border Collie — down in a play bow: rump and feathered tail up, elbows on the grass, white blaze, ruff and paws, one ear tipped (t2)
  bordercollie: (c) => { const W = tint(c.body, 0.88), D = c.body; return floorShadow(62, 108, 46) +
    tail(p("M30 56 Q14 52 13 34 Q12 18 20 10 Q26 16 28 22 Q36 32 40 50Z", D, c.line) + f("M14.6 25 Q15 17 20 12 Q25 17 26.6 23 Q21 21 14.6 25Z", W)) +
    p("M38 78 L48 90 L48 108 H60 L57 88 L54 76Z M66 92 Q80 98 88 100 V108 H70Z", c.shade, c.line) +
    body(p("M21 62 Q22 46 38 46 Q56 50 72 58 L94 70 Q98 90 107 97 Q114 101 112 108 H84 Q66 104 57 90 Q50 84 44 85 Q39 90 39 98 L43 103 Q46 105 45 108 H27 L26 90 Q19 78 21 62Z", D, c.line) + f("M68 62 L92 71 Q96 90 106 98 Q112 102 110.8 106.8 H85 Q72 104 64 94 Q74 84 68 62Z M28 97 H38 L42 103.8 Q44.4 105 43.8 106.8 H28.2Z", W) + l("M45 84 Q34 82 32 70", c.line, 2) + toes(c, 106, 103) + toes(c, 38, 103.6)) +
    head(84, 58, p("M-20 -8 Q-27 -20 -23 -29 L-9 -24 L-6 -17Z", D, c.line) + p("M-23 -29 Q-15 -32 -8 -25 Q-14 -15 -25 -13 Q-29 -21 -23 -29Z", c.shade, c.line, 2.2) + p("M19 -10 Q26 -22 22 -35 Q12 -30 6 -17Z", D, c.line) + f("M17.6 -15 Q21 -23 20 -29 Q14 -25 11 -18Z", TONGUE, 0.6) +
      p("M0 -20 Q18 -20 21 -5 Q22 6 13 13 Q8 23 0 23 Q-8 23 -13 13 Q-22 6 -21 -5 Q-18 -20 0 -20Z", D, c.line) + f("M-3 -18.8 Q0 -19 3 -18.8 Q3 -6 7 1 Q14 7 11 14 Q7 21.6 0 21.6 Q-7 21.6 -11 14 Q-14 7 -7 1 Q-3 -6 -3 -18.8Z", W) + p("M-4 14 Q0 25 4 14Z", TONGUE, INK, 1.3) + two(c, 10.6, -3, 3.5) + nose(0, 6, 4.6) + lips(9, 7)); },

  // Great Dane — the tallest one: long straight forelegs, deep chest, tucked waist, noble square muzzle with hanging flews, harlequin patches (t2)
  greatdane: (c) => { const D = deepen(c.shade, 0.45), W = tint(c.body, 0.45); return floorShadow(60, 108, 42) +
    tail(tube("M26 54 Q16 60 14.6 74 Q14 84 9 88", c.body, c.line, 4)) +
    p("M42 70 Q49 80 48 88 L46 93 L50 103 Q50 108 54 108 H63 Q66 104 59 101 L57 92 L60 72Z M82 68 L90 86 V104 Q90 108 94 108 H103 Q106 104 99 101 V66Z", c.shade, c.line) +
    body(p("M68 38 Q66 48 56 49 Q42 47 32 50 Q21 53 19 63 Q18 73 24 80 Q26 87 20 93 L23 104 Q23 108 27 108 H39 Q42 104 35 101 L34 93 Q44 85 49 72 Q58 80 70 80 L72 104 Q72 108 76 108 H88 Q91 104 85 101 L86 80 Q99 66 94 48 Q92 42 95 38 Q106 41 111 36 Q113 32 111 24 Q111 19 105 18 L97 17 Q93 7 82 8 Q69 10 68 38Z", c.body, c.line) +
      f("M69.6 78.4 Q58 78.4 50 70 Q64 71 72 62 Q80 54 86 40 L93 40 Q91 44 93 50 Q96.6 65 85 78 Q78 74 69.6 78.4Z", W, 0.8) +
      f("M37 51 Q50 47 53 53 Q52 60 45 58 Q37 60 37 51Z M22 60 Q30 58 32 66 Q28 74 23.6 70 Q20.6 65 22 60Z M56 62 Q64 59 64 66 Q60 71 55 68Z M73 88 Q78 86 80 92 Q78 98 73.4 96Z M29 84 Q35 80 38 85 Q34 91 29 90Z M71 44 Q78 42 77 50 Q74 56 68 53 Q65 49 71 44Z", D) + l("M49 72 Q51 62 43 60 M70 80 Q66 72 70 63", c.shade, 2.2) + toes(c, 82, 103) + toes(c, 33, 103)) +
    f("M97 18.6 L105 19.4 Q109.6 20 109.6 25 Q111 31 109.6 34.6 Q105 39 95 36.6 Q91 28 97 18.6Z", W) + l("M110 30 Q104 32 99 30 Q99 34 102 35.6", INK, 1.5) + f("M103 17.4 Q112 17.6 111 23.4 Q105 24 103 17.4Z", INK) + p("M81 11 Q69 8 65 19 Q64 31 70 37 Q79 35 82 24 Q84 15 81 11Z", D, c.line, 2.2) + one(c, 90, 19, 3.6) + l("M86.6 13 Q90 11.4 93.4 14", D, 1.9); },

  // Pomeranian — a round puff with a fox's face in the middle: tiny ears in the ruff, plume laid over the back, toothpick feet (t1)
  pomeranian: (c) => { const W = tint(c.body, 0.62); return floorShadow(60, 108, 34) +
    tail(p(fur(89, 48, 18, 20, 12, 0.84), c.body, c.line) + l("M80 58 Q86 44 96 38 M88 62 Q94 54 102 50", c.shade, 2.2)) +
    p("M42 94 V104 Q42 108.4 47 108.4 H54 V94Z M78 94 V104 Q78 108.4 73 108.4 H66 V94Z", c.body, c.line) + l("M46.6 104 v3 M50 104 v3 M70 104 v3 M73.6 104 v3", c.line, 1.3, 0.7) +
    body(p(fur(60, 68, 37, 34, 20, 0.87), c.body, c.line) + l("M30 76 Q31 85 37 91 M90 76 Q89 85 83 91", c.shade, 2.4)) +
    head(60, 46, both(p("M-19 -14 Q-22 -29 -17 -31 Q-9 -29 -6 -19Z", c.body, c.line) + f("M-16.6 -19 Q-17 -26 -15.6 -27.6 Q-11 -25 -10 -20Z", TONGUE, 0.75)) + p(fur(0, 1, 28, 25, 18, 0.87), c.body, c.line) + f(fur(0, 27, 21, 21, 15, 0.87), W) + f("M-19 8 L-27 9 L-29 14 L-28 20 L-18 22 L-12 14Z M19 8 L27 9 L29 14 L28 20 L18 22 L12 14Z", c.body) + f("M0 -10 Q12 -12 16 -2 Q16 9 8 14 Q0 19 -8 14 Q-16 9 -16 -2 Q-12 -12 0 -10Z", W) +
      f("M0 -14 Q6 -6 0 2 Q-6 -6 0 -14Z", c.body) + two(c, 9.6, -1, 3.9) + nose(0, 6, 3.4) + p("M-3.4 11.4 Q0 19 3.4 11.4Z", TONGUE, INK, 1.2) + lips(8, 6)); },

  // Shih Tzu — a parted curtain of silk to the floor, top-knot tied with a bow, flat face with moustache and big eyes (t1)
  shihtzu: (c) => { const W = tint(c.body, 0.78); return floorShadow(60, 108, 42) +
    tail(p("M80 62 Q88 36 104 42 Q112 50 108 64 Q108 74 102 82 Q98 74 92 76 Q86 76 80 72Z", W, c.line) + l("M90 60 Q96 50 102 50 M94 68 Q100 62 103 58", c.shade, 2)) +
    body(p("M38 48 Q22 60 20 84 Q18 98 14 105 Q20 109 26 106 Q30 110 36 107 Q42 110 48 107 Q54 110 60 107 Q66 110 72 107 Q78 110 84 107 Q90 110 94 106 Q100 109 106 105 Q102 98 100 84 Q98 60 82 48Z", c.body, c.line) + f("M44 62 Q38 84 42 105 Q51 108 60 105 Q69 108 78 105 Q82 84 76 62Z", W) + l("M60 80 V103 M51 78 Q48 92 50 103 M69 78 Q72 92 70 103 M32 72 Q26 88 26 100 M88 72 Q94 88 94 100 M36 82 Q33 94 34 102 M84 82 Q87 94 86 102", c.shade, 2)) +
    head(60, 46, p("M-6 -22 Q-20 -30 -13 -37 Q-6 -40 0 -34 Q6 -40 13 -37 Q20 -30 6 -22Z", W, c.line) + p("M0 -26 Q24 -27 28 -6 Q32 16 26 24 Q12 30 0 28 Q-12 30 -26 24 Q-32 16 -28 -6 Q-24 -27 0 -26Z", W, c.line) +
      both(p("M-16 -20 Q-32 -18 -35 2 Q-36 22 -32 32 Q-26 34 -24 28 Q-18 20 -20 6 Q-19 -8 -16 -20Z", c.body, c.line) + l("M-28 -2 Q-31 14 -29 26 M-23 6 V20", c.shade, 2)) + l("M0 -22 V-10 M-7 -20 Q-10 -14 -12 -11 M7 -20 Q10 -14 12 -11", c.shade, 1.8) + p("M0 6 Q-9 4 -17 14 Q-14 23 -4 19 Q0 24 4 19 Q14 23 17 14 Q9 4 0 6Z", "#ffffff", c.line, 1.8) +
      eyes(-11, 11, -1, 5) + nose(0, 6, 4.2) + l("M0 9 V12 M-5 13 Q-2 15 0 12 Q2 15 5 13", INK, 1.6) + p("M0 -26 Q-10 -32 -11 -25 Q-10 -19 0 -24 Q10 -19 11 -25 Q10 -32 0 -26Z", "#e8607a", "#99304a", 1.8)); },

  // Cocker Spaniel — sitting in profile, high domed skull, short soft muzzle, very long wavy feathered ear, skirts on chest and legs (t1)
  cockerspaniel: (c) => { const W = tint(c.body, 0.45); return floorShadow(60, 108, 42) +
    tail(p("M34 96 Q18 98 12 86 Q18 82 24 85 Q32 84 40 86Z", c.body, c.line)) +
    body(p("M56 44 Q50 58 40 66 Q26 78 26 96 Q26 108 38 108 H94 Q100 104 92 99 Q99 94 94 88 Q98 82 93 76 Q96 60 88 48Z", c.body, c.line) + f("M84 52 Q94 62 91.6 76 Q96 82 92.4 88 Q96 94 90 98 Q82 96 82 86 Q76 74 84 52Z", W) + l("M66 107 Q70 86 54 82 Q40 82 36 94 M48 92 Q50 100 47 105 M57 92 Q59 99 57 105", c.shade, 2.4) + p("M76 78 Q74 94 77 101 Q72 108.4 80 108.4 H94", "none", c.line, 2.2) + toes(c, 90, 104)) +
    head(76, 36, p("M-20 2 Q-22 -26 2 -27 Q17 -26 18 -10 Q20 -4 28 -3 Q34 0 32 8 Q30 16 20 17 Q10 24 -4 22 Q-18 18 -20 2Z", c.body, c.line) + f("M17 -4 Q24 -2 28 -1.8 Q32 2 30.6 7.6 Q28.6 14.6 19.6 15.6 Q10 15 10 6 Q11 -2 17 -4Z", W) + p("M20 11 Q22 20 26 11Z", TONGUE, INK, 1.2) + l("M31 5 Q28 12 18 10", INK, 1.6) + f("M27 -4 Q34.6 -3 33 3 Q28 3 27 -4Z", INK) + one(c, 10, -7, 4.2) + l("M6 -15 Q10 -18 14 -15", c.shade, 1.8) + l("M16 7 h.1 M20 5 h.1 M19 9 h.1", c.line, 1.8) +
      p("M-6 -14 Q-20 -12 -24 6 Q-30 18 -26 26 Q-29 34 -22 38 Q-18 45 -12 40 Q-4 42 -3 34 Q4 30 0 22 Q4 14 1 6 Q4 -10 -6 -14Z", c.shade, c.line) + l("M-14 6 Q-20 18 -17 30 M-6 6 Q-11 18 -8 32", c.line, 1.9, 0.6)); },

  // Saint Bernard — a mountain lying at ease with paws out, heavy jowls, dark eye patches, white blaze, small keg at the collar (t2)
  saintbernard: (c) => { const W = tint(c.body, 0.88), D = deepen(c.shade, 0.2); return floorShadow(60, 108, 43) +
    tail(p("M24 92 Q10 88 8 98 Q8 108 22 108 H40 V96Z", c.body, c.line) + f("M9.4 98 Q9.4 106.8 20 106.8 Q18 98 14 91.6 Q9.6 93 9.4 98Z", W)) +
    body(p("M14 88 Q16 58 48 54 H92 Q110 66 109 92 Q110 108 100 108 H26 Q14 104 14 88Z", c.body, c.line) + f("M44 62 Q40 84 48 106.8 H98 Q104 90 98 64Z", W) + l("M40 106 Q46 88 32 82 Q22 82 19 92", c.shade, 2.6) + p("M40 108.4 Q36 96 48 95 Q61 96 61 108.4Z M107 108.4 Q111 96 99 95 Q86 96 86 108.4Z", W, c.line) + toes(c, 49, 103) + toes(c, 98, 103)) +
    p("M50 74 Q73 88 96 74 L97 80 Q73 94 49 80Z", "#c8453c", "#7f2320", 2) + p("M61 83 Q73 79 85 83 Q88 91 85 99 Q73 103 61 99 Q58 91 61 83Z", "#b97a43", "#6b3f1d", 2.2) + l("M66 82 Q64 91 66 100 M80 82 Q82 91 80 100", "#6b3f1d", 2) +
    head(73, 45, p("M0 -32 Q26 -33 28 -10 Q34 6 30 20 Q26 31 14 28 Q6 34 0 33 Q-6 34 -14 28 Q-26 31 -30 20 Q-34 6 -28 -10 Q-26 -33 0 -32Z", c.body, c.line) + f("M0 -30.8 Q6 -29 5 -14 Q8 -2 14 2 Q26 4 28.6 19 Q25 29 14 26.8 Q6 32.6 0 31.6 Q-6 32.6 -14 26.8 Q-25 29 -28.6 19 Q-26 4 -14 2 Q-8 -2 -5 -14 Q-6 -29 0 -30.8Z", W) +
      both(f("M-7 -9 Q-14 -18 -21 -10 Q-23 0 -15 3 Q-8 0 -7 -9Z", D) + p("M-18 -26 Q-36 -28 -39 -6 Q-38 10 -31 12 Q-25 4 -25 -8 Q-22 -16 -18 -26Z", D, c.line)) + `<circle cx="-14" cy="-6" r="5.2" fill="${W}"/><circle cx="14" cy="-6" r="5.2" fill="${W}"/>` + eyes(-14, 14, -5.4, 3.9) + l("M-19 -7.4 Q-14 -11.6 -9 -8.4 M19 -7.4 Q14 -11.6 9 -8.4", c.line, 2) + nose(0, 6, 6.4) + l("M0 11 V17 M-20 24 Q-6 28 0 17 Q6 28 20 24", INK, 1.8) + l("M-14 14 h.1 M-18 18 h.1 M14 14 h.1 M18 18 h.1", c.line, 2)); },

  // Basset Hound — long and very low on wrinkled stubs, mournful drooping face, ears so long they brush the ground (t1)
  bassethound: (c) => { const W = tint(c.body, 0.86), D = deepen(c.shade, 0.08); return floorShadow(56, 108, 48) +
    tail(tube("M22 74 Q9 64 12 42", c.body, c.line, 5) + l("M12.4 50 Q11.6 46 12 42", W, 5)) + p("M34 92 V108 H46 V92Z M60 92 V108 H72 V92Z", tint(c.shade, 0.6), c.line) +
    body(p("M14 78 Q16 64 32 65 Q50 70 66 64 L92 62 Q106 72 102 90 Q102 94 100 97 L103 108 H82 L80 97 Q56 103 38 97 L36 108 H16 L19 97 Q12 90 14 78Z", c.body, c.line) + f("M30 66 Q50 71 68 64.6 Q70 80 54 82 Q36 84 30 66Z", D) + f("M79 95.6 Q58 101 40 96 Q60 92 72 88Z M20 97 Q28 101 36.4 98 L35 106.8 H17.6Z M80 74 H101 Q104 88 98.8 97 L101.4 106.8 H83 L81 96Z", W) + l("M38 97 Q30 92 32 82 M21 100.6 Q28 104 35 101.6 M84 100.6 Q92 104 99 101", c.line, 1.8, 0.7) + toes(c, 25, 104.4) + toes(c, 94, 104.4)) +
    head(80, 46, p("M0 -25 Q18 -26 19 -8 Q19 0 21 10 Q23 24 12 25 Q6 30 0 29 Q-6 30 -12 25 Q-23 24 -21 10 Q-19 0 -19 -8 Q-18 -26 0 -25Z", c.body, c.line) + f("M-2.6 -23.6 H2.6 Q3 -10 8 -2 Q19 6 19.6 14 Q20 23 12 23.6 Q6 28.4 0 27.6 Q-6 28.4 -12 23.6 Q-20 23 -19.6 14 Q-19 6 -8 -2 Q-3 -10 -2.6 -23.6Z", W) +
      l("M-8 -17 Q-11 -20 -14 -16 M8 -17 Q11 -20 14 -16", c.shade, 2) + both(p("M-14 -18 Q-27 -16 -30 6 Q-34 30 -31 48 Q-24 54 -18 44 Q-14 24 -17 4 Q-15 -8 -14 -18Z", D, c.line) + l("M-25 12 Q-27 28 -26 40", c.line, 1.8, 0.6) + f("M-13.6 -2 Q-9 3 -5 -1 L-6 2.6 Q-10 5 -13.6 -2Z", TONGUE)) + two(c, 9.4, -4, 3.6) + l("M-14 -6.6 Q-10 -9.4 -5 -7.4 M14 -6.6 Q10 -9.4 5 -7.4", c.line, 2) + nose(0, 9, 5.4) + l("M0 13 V18 M-13 21 Q-5 23 0 18 Q5 23 13 21", INK, 1.7)); },

  // Samoyed — a cloud standing side on: deep stand-off coat, plume over the back, small thick ears and the upturned smile (t2)
  samoyed: (c) => { const W = tint(c.body, 0.72), M = tint(c.body, 0.3); return floorShadow(58, 108, 42) +
    p("M44 86 V104 Q44 108.4 48 108.4 H57 V86Z M66 86 V104 Q66 108.4 70 108.4 H78 V86Z", c.shade, c.line) + p("M28 84 V103 Q27 108.4 32 108.4 H42 Q45 100 44 86Z M80 86 V103 Q80 108.4 84 108.4 H94 Q97 100 95 84Z", M, c.line) + toes(c, 36, 104) + toes(c, 89, 104) +
    body(p(fur(58, 72, 40, 26, 22, 0.88), M, c.line) + f("M76 66 L78 80 L72 82 L78 88 L74 94 Q86 92 93 82 Q97 74 94 66Z", W) + l("M34 82 Q40 90 48 90 M46 72 Q48 80 56 82 M62 70 Q63 77 68 80", c.shade, 2.4)) +
    tail(p(fur(28, 52, 17, 21, 14, 0.86), W, c.line) + l("M26 68 Q18 52 28 40 M33 66 Q28 54 36 44", c.shade, 2.2)) +
    head(80, 46, both(p("M-22 -10 Q-26 -26 -19 -29 Q-9 -28 -5 -18Z", M, c.line) + f("M-18.6 -15 Q-20 -22 -17.4 -24.4 Q-12 -23 -10 -18Z", TONGUE, 0.7)) + p(fur(0, 1, 28, 24, 18, 0.88), M, c.line) + f("M0 -2 Q6 -8 13 -7 Q21 -2 19 8 Q13 20 0 20 Q-13 20 -19 8 Q-21 -2 -13 -7 Q-6 -8 0 -2Z", W) +
      eyes(-10, 10, -3, 3.4) + p("M-6 11.4 Q0 14 6 11.4 Q4 19 0 19 Q-4 19 -6 11.4Z", TONGUE, INK, 1.3) + nose(0, 5, 4.6) + l("M0 8 V11 M-13 5.6 Q-11 13 -5 12.6 Q-1.6 12.4 0 10.6 Q1.6 12.4 5 12.6 Q11 13 13 5.6", INK, 1.8)); },

  // Australian Shepherd — sitting half turned: merle blotches, white collar and blaze, folded ears, one brown and one blue eye, bobtail (t2)
  australianshepherd: (c) => { const W = tint(c.body, 0.88), D = deepen(c.shade, 0.4), T = "#c98a55"; return floorShadow(58, 108, 42) +
    tail(p("M34 98 Q22 100 16 92 L22 91 L18 85 Q28 83 38 88Z", c.body, c.line)) +
    body(p("M50 44 Q36 58 30 76 L25 82 L28 88 L23 96 Q24 108 36 108 H92 Q99 104 91 100 L94 92 L90 88 Q94 66 86 48Z", c.body, c.line) + f("M42 62 Q50 58 54 66 Q52 74 44 72 Q38 70 42 62Z M31 82 Q38 78 41 85 Q38 91 31 89Z M52 82 Q60 80 60 88 Q55 92 50 88Z M36 97 Q44 94 48 101 Q44 106 37 105Z M60 98 Q65 97 65 103 Q60 105 58 102Z", D) +
      f("M56 54 L58 64 L63 66 L65 76 L70 78 L73 88 L79 80 L84 78 L85 68 L90 64 L86 52Z", W) + l("M66 107 Q70 88 54 80", c.line, 2) + p("M72 88 Q71 96 74 101 Q69 108.4 76 108.4 H93 Q99 104 91 100 L93 92", "none", c.line, 2.2) + f("M75.4 97 H90 V101 Q95 104.6 91.6 107 H77 Q72.6 106 75.6 101Z", W) + toes(c, 80, 103.6) + toes(c, 90, 103.6)) +
    head(68, 38, p("M0 -23 Q20 -24 22 -6 Q24 6 15 13 Q9 24 0 24 Q-9 24 -15 13 Q-24 6 -22 -6 Q-20 -24 0 -23Z", c.body, c.line) + f("M-16.6 -15 Q-8 -20 -6 -8 Q-8 2 -16 0 Q-22 -6 -16.6 -15Z M12 -19 Q18 -16 17 -11 Q12 -11 12 -19Z", D) + f("M-20 4 Q-14 2 -11 7 L-14 13 Q-19 9 -20 4Z M20 4 Q14 2 11 7 L14 13 Q19 9 20 4Z", T) +
      f("M-3 -21.6 H3 Q3 -8 7 0 Q14 7 12 14 Q8 22.6 0 22.6 Q-8 22.6 -12 14 Q-14 7 -7 0 Q-3 -8 -3 -21.6Z", W) + both(p("M-9 -21 Q-19 -33 -27 -26 Q-35 -16 -32 -4 Q-24 -5 -18 -14 Q-14 -18 -9 -21Z", c.shade, c.line) + l("M-24 -23 Q-26 -16 -29 -9", c.line, 1.7, 0.6)) + `<circle cx="-10.4" cy="-4" r="4.8" fill="${W}"/>` + eye(-10.4, -4, 3.7) + ice([10.4], -4, 3.6) + p("M-4 14 Q0 26 4 14Z", TONGUE, INK, 1.3) + nose(0, 6, 4.8) + lips(9, 7)); },
};

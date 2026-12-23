// farm.js — hand-drawn SVG art for DOMESTIC & FARM animals (NADO Pets), one drawing per species.
// Contract: inner markup of <svg viewBox="0 0 120 120">, paint within x,y 6..114, feet on y ~108.
// The coat `c` carries the animal: c.body (fill), c.shade (darker parts), c.line (outline). Fixed colours only for beaks,
// horns, hooves, combs, noses, tongues and eyes. Every body is one continuous silhouette with the near legs in it.
// Frontal heads are drawn around (0,0) and placed by `head`, so both halves of a face are the same half mirrored.
import { eyes, eye, INK, lum, tint, deepen, belly, floorShadow, tube } from "../pets-draw.js";

const BEAK = "#f2a03b", BLINE = "#b86c14";   // beaks, bills, bird feet and their outline
const HORN = "#ead9b0", HLINE = "#8f7a4c";   // horns
const HOOF = "#4a4038";                      // hooves
const RED = "#e0564d", RLINE = "#9c2f2a";    // combs, wattles, snood
const PINK = "#eb8f8f";                      // tongues, cat noses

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
const iris = (dx, y, r, col) => `<g class="blink">${[-dx, dx].map((x) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r}" fill="${col}" stroke="${INK}" stroke-width="1.2"/><ellipse cx="${x}" cy="${y}" rx="${(r * 0.45).toFixed(1)}" ry="${(r * 0.8).toFixed(1)}" fill="${INK}"/><circle cx="${(x + r * 0.35).toFixed(1)}" cy="${(y - r * 0.4).toFixed(1)}" r="${(r * 0.3).toFixed(1)}" fill="#fff"/>`).join("")}</g>`;
const nose = (x, y, w = 4) => `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${(w * 0.74).toFixed(1)}" fill="${INK}"/><ellipse cx="${(x - w * 0.25).toFixed(1)}" cy="${(y - w * 0.3).toFixed(1)}" rx="${(w * 0.35).toFixed(1)}" ry="${(w * 0.16).toFixed(1)}" fill="#fff" opacity=".6"/>`;
const lips = (y, w = 6) => l(`M0 ${y} v3 M${-w} ${y + 2} Q${-w / 2} ${y + 6} 0 ${y + 3} Q${w / 2} ${y + 6} ${w} ${y + 2}`, INK, 1.6);
const catNose = (y) => f(`M-3 ${y} Q0 ${y - 1.4} 3 ${y} Q2 ${y + 3} 0 ${y + 3.4} Q-2 ${y + 3} -3 ${y}Z`, "#e07f88") + l(`M0 ${y + 3.4} v1.8 M-5 ${y + 5.4} Q-2 ${y + 7.6} 0 ${y + 5.2} Q2 ${y + 7.6} 5 ${y + 5.4}`, INK, 1.4);
const toes = (c, x, y) => l(`M${x - 2} ${y} v3 M${x + 2} ${y} v3`, c.line, 1.3, 0.7);
// a woolly (k > 1) or shaggy (k < 1) ring of n locks around an ellipse
const fur = (cx, cy, rx, ry, n, k) => { const at = (i, m) => { const a = (i / n) * 2 * Math.PI - 1.57; return `${(cx + rx * m * Math.cos(a)).toFixed(1)} ${(cy + ry * m * Math.sin(a)).toFixed(1)}`; };
  let d = `M${at(0, 1)}`; for (let i = 0; i < n; i++) d += `Q${at(i + 0.5, k)} ${at(i + 1, 1)}`; return d + "Z"; };

export const ART_FARM = {
  // ── DOGS ────────────────────────────────────────────────────────────────
  // Beagle — standing side on, dark saddle, white chest, socks and tail tip, long hanging hound ears, white blaze
  beagle: (c) => { const W = belly(c), D = deepen(c.shade, 0.25); return floorShadow(60, 108, 42) +
    tail(tube("M36 68 Q19 58 20 30", c.body, c.line, 6) + l("M20 40 Q19.8 34 20 29", W, 6)) +
    p("M46 82 L44 104 Q44 108 48 108 H54 Q57 108 56 104 L58 84Z M72 82 L70 104 Q70 108 74 108 H80 V82Z", c.shade, c.line) +
    body(p("M30 66 Q36 57 52 58 L84 56 Q97 64 95 80 L94 104 Q94 108 90 108 H82 Q79 108 79.5 104 L79 89 Q64 93 49 88 Q46 94 46 104 Q46 108 42 108 H34 Q31 108 31 104 L32 92 Q24 80 30 66Z", c.body, c.line) +
      f("M35 62.5 Q42 59 52 59.2 L76 58.5 Q76 74 60 76 Q42 76 34 66Z", D) + f("M83 62 Q95 66 93.8 80 L93 104 Q93 107 90 107 H82 Q80 107 80.6 104 L80 86 Q76 74 83 62Z M32.4 97 H45.2 L45 104 Q45 107 42 107 H34 Q32 107 32.2 104Z", W) + toes(c, 86, 103) + toes(c, 38, 103)) +
    head(78, 42, p("M-17 0 Q-19 -21 0 -21 Q19 -21 17 0 Q17 9 12 15 Q7 21 0 21 Q-7 21 -12 15 Q-17 9 -17 0Z", c.body, c.line) +
      f("M-3 -19.6 Q0 -20 3 -19.6 Q3 -8 6 -2 Q15 4 11 13 Q6 19.8 0 19.8 Q-6 19.8 -11 13 Q-15 4 -6 -2 Q-3 -8 -3 -19.6Z", W) +
      both(p("M-12 -18 Q-25 -18 -28 0 Q-30 19 -23 22 Q-15 19 -15 4 Q-11 -6 -12 -18Z", c.shade, c.line)) + two(c, 8, -3, 3.1) + nose(0, 5, 4.4) + lips(8)); },

  // Corgi — long low body on four tiny white legs, round fluffy rump, foxy wedge face with big upright ears and a blaze
  corgi: (c) => { const W = tint(c.body, 0.86); return floorShadow(58, 108, 46) +
    tail(p("M26 70 Q12 70 12 60 Q20 57 30 62Z", c.body, c.line)) +
    p("M36 90 V104 Q36 108 40 108 H46 V90Z M68 90 V104 Q68 108 72 108 H78 V90Z", tint(c.shade, 0.55), c.line) +
    body(p("M18 74 Q20 58 38 59 L84 58 Q101 62 99 82 Q98 92 95 95 V104 Q95 108 91 108 H83 Q80 108 80 104 V96 Q60 101 42 97 Q36 98 35 104 Q35 108 31 108 H24 Q20 108 20.5 104 L21 95 Q15 86 18 74Z", c.body, c.line) +
      f("M78 64 Q99 64 97.8 82 Q97 91 93.8 94.4 V104 Q94 107 91 107 H83 Q81 107 81.2 104 V95 Q62 99 46 95.6 Q62 92 74 88 Q72 76 78 64Z M21.8 97 Q28 100 34 99 L33.8 104 Q34 107 31 107 H24 Q21.4 107 21.7 104Z", W) + l("M42 94 Q32 90 34 78", c.shade, 2, 0.8) + toes(c, 87, 103) + toes(c, 28, 103)) +
    head(78, 48, both(p("M-20 -4 Q-28 -28 -21 -36 Q-14 -38 -3 -15Z", c.body, c.line) + f("M-18 -10 Q-22 -26 -19 -31 Q-14 -30 -8 -15Z", PINK, 0.75)) +
      p("M0 -18 Q15 -19 20 -6 Q26 5 20 10 Q13 13 9 18 Q5 22 0 22 Q-5 22 -9 18 Q-13 13 -20 10 Q-26 5 -20 -6 Q-15 -19 0 -18Z", c.body, c.line) +
      f("M0 -17 Q4 -7 5 0 Q14 3 20.5 8 Q13 12 8 17 Q4 20.8 0 20.8 Q-4 20.8 -8 17 Q-13 12 -20.5 8 Q-14 3 -5 0 Q-4 -7 0 -17Z", W) +
      two(c, 9.5, -2, 3.2) + p("M-3.6 14 Q0 22 3.6 14Z", PINK, INK, 1.2) + nose(0, 7, 4) + lips(9.5, 7)); },

  // Golden Retriever — sitting, feathered chest and tail, soft hanging ears, open smile with tongue
  goldenretriever: (c) => { const W = tint(c.body, 0.5); return floorShadow(58, 108, 44) +
    tail(p("M44 92 Q28 90 14 74 Q7 82 9 92 Q7 94 11 98 Q14 104 20 103 Q30 110 46 106Z", c.body, c.line) + l("M16 82 Q24 95 40 98 M15 91 Q19 98 26 100", c.shade, 2)) +
    body(p("M50 46 Q36 64 32 82 Q28 100 34 108 L94 108 Q98 102 90 100 Q93 78 88 58 Q86 48 82 44Z", c.body, c.line) +
      p("M70 60 Q68 86 70 100 Q66 108 72 108 H82", "none", c.line, 2) + f("M56 58 Q53 68 58 72 Q57 78 62 80 Q62 87 68 89 Q74 87 75 81 Q81 79 80 72 Q86 67 82 56Z", W) +
      l("M62 107 Q66 84 48 80 Q40 80 36 86", c.shade, 2.4) + toes(c, 88, 103) + toes(c, 76, 103)) +
    head(67, 36, p("M-19 -2 Q-20 -22 0 -23 Q20 -22 19 -2 Q19 8 13 14 Q8 24 0 24 Q-8 24 -13 14 Q-19 8 -19 -2Z", c.body, c.line) +
      f("M0 -8 Q5 1 12 5 Q14 13 8 17 Q0 19 -8 17 Q-14 13 -12 5 Q-5 1 0 -8Z", W) + p("M-7 12 Q0 15 7 12 Q6 22 0 22 Q-6 22 -7 12Z", "#7c3038", INK, 1.4) + f("M-4 17 Q0 14.5 4 17 Q3 21 0 21 Q-3 21 -4 17Z", PINK) + f("M-9 10 Q-4 16 0 12 Q4 16 9 10 L6 6 H-6Z", W) + l("M0 7 V11 M-9 10.5 Q-4 15.5 0 11.6 Q4 15.5 9 10.5", INK, 1.6) +
      both(p("M-13 -19 Q-25 -18 -27 -2 Q-30 8 -27 16 Q-25 21 -21 18 Q-18 22 -15 16 Q-14 6 -15 -2 Q-12 -10 -13 -19Z", c.shade, c.line)) + two(c, 8, -4, 3.2) + nose(0, 5, 4.6)); },

  // Poodle — show clip in profile: top-knot, ear puff, woolly mane, bare loin, bracelets on thin legs, tail pompon
  poodle: (c) => { const w = (x, y, a, b, n) => p(fur(x, y, a, b, n, 1.2), c.body, c.line, 2.2); return floorShadow(56, 108, 42) +
    tail(tube("M32 64 Q22 54 20 38", c.body, c.line, 4) + w(19, 30, 9, 9, 8)) +
    tube("M42 78 L46 104 M72 76 L74 104", c.shade, c.line, 5) + p(fur(46, 95, 7, 7, 7, 1.2) + fur(74, 95, 7, 7, 7, 1.2), c.shade, c.line, 2.2) +
    body(p("M28 66 Q32 57 46 60 H70 V80 Q54 78 42 84 Q28 82 28 66Z", tint(c.body, 0.22), c.line) + tube("M35 78 L34 104 M82 78 L84 104", tint(c.body, 0.22), c.line, 5) +
      w(35, 72, 11, 11, 9) + w(72, 62, 20, 21, 13) + l("M62 58 q4 -5 8 0 M74 68 q4 -5 8 0 M62 72 q4 -4 7 0", c.shade, 2) + w(34, 95, 8, 7.5, 8) + w(84, 95, 8, 7.5, 8) +
      p("M29 104 Q28 109 32 109 H40 Q42 106 38 103Z M79 104 Q78 109 82 109 H91 Q93 106 88 103Z", tint(c.body, 0.22), c.line, 2)) +
    head(80, 32, p("M-6 -6 H8 Q14 -4 18 0 L29 4 Q32 7 29 10 Q22 13 12 12 Q6 16 -2 14Z", tint(c.body, 0.22), c.line) + l("M28.6 9 Q22 10 18 7.6", INK, 1.5) + f("M26.5 3 Q32 3 31.6 7 Q28 7.5 26.5 3Z", INK) + w(-1, -12, 14, 11.6, 10) + l("M-7 -14 q4 -5 8 0 M1 -9 q3 -4 6 0", c.shade, 2) + one(c, 11, 2.4, 2.9) + p(fur(-7, 10, 8.5, 12, 9, 1.2), c.shade, c.line, 2.2)); },

  // Dachshund — the sausage dog in profile: very long low body, stub legs, long tapering snout, big round ear, thin tail
  dachshund: (c) => { const W = tint(c.body, 0.42); return floorShadow(56, 107, 48) +
    tail(tube("M22 78 Q10 72 8.5 54", c.body, c.line, 4.4)) +
    p("M30 92 V103 Q30 107 34 107 H40 V92Z M66 92 V103 Q66 107 70 107 H77 V92Z", c.shade, c.line) +
    body(p("M14 78 Q17 68 30 68 L66 68 Q74 62 78 50 L92 52 Q92 66 89 76 Q90 88 85 94 V103 Q86 107 82 107 H75 Q72 107 72 103 V96 Q50 100 34 96 L33 103 Q33 107 29 107 H22 Q18 107 18.6 103 L19 94 Q12 88 14 78Z", c.body, c.line) +
      f("M34 95 Q52 98.6 72 94.8 Q78 92 80 86 Q56 92 34 90Z M85 78 Q88 84 82 91 Q76 88 78 80 Q82 76 85 78Z", W) + f("M19.8 98 H33 L32 103.6 Q32 106 29 106 H22 Q19.6 106 19.8 103Z M73.2 98 H83.8 V103 Q84.4 106 82 106 H75 Q73 106 73.2 103Z", W) + l("M36 94 Q36 82 24 80", c.shade, 2.2)) +
    head(82, 46, p("M-10 2 Q-10 -14 6 -15 Q14 -15 18 -7 L30 0 Q33 4 30 7 Q22 11 12 10 Q4 16 -6 12Z", c.body, c.line) + f("M15 -3 Q24 -1 29.6 3 Q31 6 28 6.8 Q20 9.4 12 8.6 Q10 2 15 -3Z", W) + l("M28 7 Q20 7.6 16 4", INK, 1.5) + f("M26.6 -2.4 Q33 -1.4 32 3 Q28 3.4 26.6 -2.4Z", INK) + one(c, 10, -5, 2.9) + f("M8.5 -11.5 Q11 -12.6 13 -11 Q11 -9.6 8.5 -11.5Z", W) +
      p("M-1 -12 Q-15 -10 -16 6 Q-16 20 -8 22 Q2 20 3 4 Q3 -6 -1 -12Z", c.shade, c.line)); },

  // ── CATS ────────────────────────────────────────────────────────────────
  // Siamese — slim upright sitter with dark mask, ears, legs and curling tail (points), wedge head, blue almond eyes
  siamesecat: (c) => { const D = deepen(c.shade, 0.45), L = deepen(c.line, 0.35); return floorShadow(60, 108, 32) +
    tail(tube("M72 102 Q98 106 97 84 Q96 72 88 66", D, L, 6)) +
    body(p("M50 46 Q48 62 41 78 Q32 98 40 108 H80 Q88 98 79 78 Q72 62 70 46Z", c.body, c.line) + f("M50 58 Q60 64 70 58 Q71 70 66 80 Q60 86 54 80 Q49 70 50 58Z", c.shade, 0.45) +
      p("M52 88 Q51 100 48 104 Q47 108.6 52 108.6 H59.4 V90 M68 88 Q69 100 72 104 Q73 108.6 68 108.6 H60.6 V90", D, L, 2) + l("M43 106 Q38 94 47 86 M77 106 Q82 94 73 86", c.line, 1.8, 0.7)) +
    head(60, 34, both(p("M-18 2 Q-26 -20 -23 -27 Q-13 -25 -4 -13Z", D, L) + f("M-17 -5 Q-20 -17 -19.6 -21 Q-13 -18 -9 -12Z", "#c98f96", 0.7)) +
      p("M0 -15 Q15 -16 18 -3 Q19 7 9 14 Q5 19 0 19 Q-5 19 -9 14 Q-19 7 -18 -3 Q-15 -16 0 -15Z", c.body, c.line) +
      f("M0 -9 Q5 -5 11 -5 Q15 -1 13.6 6 Q8 11 6.6 14 Q4 18 0 18 Q-4 18 -6.6 14 Q-8 11 -13.6 6 Q-15 -1 -11 -5 Q-5 -5 0 -9Z", D) +
      iris(7.5, 0, 3.9, "#6fb6ee") + f("M-3 8 H3 L0 11Z", INK) + l("M0 11 v2 M-4 13.6 Q-2 15.6 0 13 Q2 15.6 4 13.6", tint(c.body, 0.5), 1.3) + l("M-12 9 L-25 7 M-12 11.4 L-24 13 M12 9 L25 7 M12 11.4 L24 13", c.line, 1)); },

  // Tabby Cat — strolling with the tail up, dark bars on back, legs and tail, the M on the brow
  tabbycat: (c) => { const D = deepen(c.shade, 0.3), W = belly(c); return floorShadow(58, 108, 40) +
    tail(tube("M32 68 Q16 58 21 38 Q24 26 17 18", c.body, c.line, 7) + l("M17 47 L22 48.6 M18.6 37 L23.6 38.4 M19.4 27.4 L24 28.6 M20 57 L25 55", D, 3)) +
    p("M42 84 L38 104 Q38 108 42 108 H49 L54 86Z M68 84 L68 104 Q68 108 72 108 H78 V84Z", c.shade, c.line) +
    body(p("M27 72 Q30 61 46 62 L80 58 Q94 62 92 78 L92 104 Q92 108 88 108 H81 Q78 108 78 104 L77 90 Q62 95 47 90 Q43 96 42 104 Q42 108 38 108 H31 Q27 108 28 104 L30 90 Q24 82 27 72Z", c.body, c.line) +
      f("M48 89.6 Q62 93.6 77 88.6 Q80 80 86 74 Q76 84 62 84 Q52 84 48 89.6Z", W) + l("M41 64 Q38 72 42 79 M50 63.4 Q48 72 51 80 M59 62.4 Q58 72 60 80 M68 61 Q68 70 69 77 M31 86 Q35 88 39 86 M30 95 Q35 97 40 95 M80 88 Q85 90 91 88 M79.6 96 Q85 98 91 96", D, 3) + toes(c, 85, 103) + toes(c, 35, 103)) +
    head(78, 44, both(p("M-20 -2 Q-22 -22 -18 -26 Q-10 -24 -3 -14Z", c.body, c.line) + f("M-17 -8 Q-18 -18 -16 -20.6 Q-12 -19 -8 -14Z", PINK, 0.7)) +
      p("M0 -17 Q19 -18 21 0 Q22 17 0 18 Q-22 17 -21 0 Q-19 -18 0 -17Z", c.body, c.line) + f("M0 4 Q10 2 11 9 Q9 16.8 0 16.8 Q-9 16.8 -11 9 Q-10 2 0 4Z", W) +
      l("M-7 -8 L-6 -14 L0 -9 L6 -14 L7 -8 M-19.6 1 L-13.6 3 M-18.6 8 L-13 8 M19.6 1 L13.6 3 M18.6 8 L13 8", D, 2.4) + iris(8.4, -1, 4, "#a9cf5a") + catNose(6) + l("M-12 8 L-27 6 M-12 11 L-26 13 M12 8 L27 6 M12 11 L26 13", c.line, 1)); },

  // Persian — a cushion of long fur, small ears far apart, flat face with big copper eyes and a snub nose, plume tail
  persiancat: (c) => { const W = tint(c.body, 0.45); return floorShadow(60, 108, 42) +
    tail(p("M76 104 Q106 112 110 90 Q112 78 104 74 Q102 80 97 80 Q96 86 90 86 Q86 92 76 90Z", c.body, c.line) + l("M84 100 Q100 100 104 84", c.shade, 2.2)) +
    body(p("M38 56 Q28 64 28 72 L22 76 L25 82 L18 90 L23 94 L19 102 Q24 109 36 108 H84 Q96 109 101 102 L97 94 L102 90 L95 82 L98 76 L92 72 Q92 64 82 56Z", c.body, c.line) +
      f("M42 66 L44 76 L49 78 L51 87 L57 88 L60 96 L63 88 L69 87 L71 78 L76 76 L78 66Z", W) + l("M30 84 Q32 92 29 99 M37 90 Q39 97 37 103 M90 84 Q88 92 91 99 M83 90 Q81 97 83 103", c.shade, 2.2) +
      p("M40 108.6 Q37 98 47 97 Q57 98 55 108.6Z M65 108.6 Q63 98 73 97 Q83 98 80 108.6Z", c.body, c.line, 2.2) + toes(c, 47, 103) + toes(c, 73, 103)) +
    head(60, 44, both(p("M-25 -10 Q-27 -26 -22 -28 Q-14 -27 -8 -19Z", c.body, c.line) + f("M-21.5 -15 Q-22.6 -22 -20.6 -23.6 Q-15 -22 -12 -18Z", PINK, 0.7)) +
      p("M0 -21 L6 -23 L10 -19 Q23 -16 26 -4 L31 0 L27 5 L31 10 L25 13 L26 19 L18 19 Q10 25 0 25 Q-10 25 -18 19 L-26 19 L-25 13 L-31 10 L-27 5 L-31 0 L-26 -4 Q-23 -16 -10 -19 L-6 -23Z", c.body, c.line) +
      f("M0 1 Q12 0 14 9 Q12 19 0 19 Q-12 19 -14 9 Q-12 0 0 1Z", W) + iris(10.6, -1, 5.6, "#e8973a") + f("M-3.4 3 H3.4 L0 6.4Z", "#d9737e") + l("M0 6.4 V9 M-8 11.6 Q-4 13 0 9 Q4 13 8 11.6", INK, 1.6) + l("M-5 -12 V-16 M0 -11 V-16 M5 -12 V-16", c.shade, 2)); },

  // ── SMALL FURRIES ─────────────────────────────────────────────────────────
  // Rabbit — crouched in profile: round back, big hind foot, cotton tail, two long upright ears
  rabbit: (c) => { const W = tint(c.body, 0.8); return floorShadow(58, 108, 42) +
    tail(p(fur(20, 88, 10, 10, 9, 1.2), W, c.line, 2.2)) +
    body(p("M66 60 Q46 54 32 68 Q18 84 24 98 Q28 108 40 108 H90 Q96 108 95 103 Q93 99 87 99 Q90 86 86 72Z", c.body, c.line) + f("M78 74 Q90 80 86 98 L74 98 Q80 88 78 74Z", W) +
      l("M56 98 Q62 78 46 74 Q34 74 30 86", c.shade, 2.6) + p("M34 108.4 Q30 98 42 97 Q56 96 64 102 Q68 108.4 62 108.4Z", c.body, c.line) + l("M76 107 Q72 100 78 92 M58 104.6 h4", c.line, 1.8)) +
    head(80, 48, p("M-6 -12 Q-22 -32 -14 -40 Q-4 -38 3 -14Z", c.shade, c.line) + p("M0 -12 Q-7 -38 3 -42 Q14 -38 10 -11Z", c.body, c.line) + f("M3 -14 Q-1 -34 3.6 -37 Q9.6 -33 7 -13Z", PINK, 0.75) +
      p("M-18 6 Q-19 -14 2 -16 Q15 -16 21 -4 Q27 2 26 7 Q23 15 12 18 Q-14 24 -18 6Z", c.body, c.line) + f("M25 4 Q26 13 12 16.6 Q6 14 9 8 Q15 3 25 4Z", W) + `<circle cx="4" cy="8" r="4.4" fill="${PINK}" opacity=".45"/>` + one(c, 8, -3, 4) +
      f("M22 -1.6 Q27.6 1 26 4.6 Q22.4 4.4 22 -1.6Z", "#d9606e") + l("M23.6 5 Q22 9.6 16.6 8.6", INK, 1.5) + l("M14 6 L4 13 M15 8.6 L8 18 M16 4 L3 6", c.line, 1)); },

  // Guinea Pig — a tailless loaf in profile: blunt high face, petal ear, white saddle, rosette, tiny feet
  guineapig: (c) => { const W = tint(c.body, 0.86); return floorShadow(60, 106, 46) +
    p("M34 96 Q28 108 38 108 H48 Q50 102 46 96Z M80 96 Q74 108 84 108 H92 Q95 102 90 96Z", PINK, c.line, 2.2) +
    body(p("M10 82 Q12 54 42 50 Q60 46 74 50 Q80 42 92 47 Q110 54 111 76 Q112 88 100 93 Q92 102 74 102 H34 Q10 102 10 82Z", c.body, c.line) + f("M44 51 Q58 47.6 70 50.4 Q78 60 74 74 Q70 92 74 100.8 H48 Q38 92 40 76 Q36 62 44 51Z", W) +
      f("M11.6 84 Q14 100.6 34 100.8 H46 Q28 96 22 80Z", c.shade, 0.6) + l("M30 70 Q26 64 32 61 M30 70 Q24 68 21 73 M30 70 Q28 76 32 80 M30 70 Q35 74 39 70 M30 70 Q36 68 37 62", c.shade, 2)) +
    p("M44 97 Q38 108.6 48 108.6 H60 Q62 100 56 97Z M88 94 Q82 108.6 92 108.6 H101 Q104 100 98 93Z", PINK, c.line, 2.2) + l("M49 105 v2.6 M54 105 v2.6 M92 105 v2.6 M96.6 105 v2.6", c.line, 1.2) +
    p("M82 52 Q68 48 65 60 Q66 71 78 70 Q86 66 82 52Z", c.shade, c.line) + f("M78 55 Q70 54 69 61 Q71 66.6 77 65.6Z", PINK, 0.8) +
    f("M109.8 74 Q111 87 99 91.8 Q90 88 94 79 Q100 73 109.8 74Z", W) + one(c, 94, 64, 4.4) + `<ellipse cx="86" cy="79" rx="4.6" ry="3.4" fill="${PINK}" opacity=".5"/>` + f("M105.6 68 Q111.6 70 110.6 75 Q106 74.6 105.6 68Z", "#c65a68") + l("M107 76 Q106 82 100 81.4", INK, 1.6) + l("M98 78 L86 86 M99 81 L91 91", c.line, 1); },

  // Hamster — upright and round with stuffed cheeks, pale tummy, pink hands holding a sunflower seed
  hamster: (c) => { const W = tint(c.body, 0.82); return floorShadow(60, 107, 36) +
    p("M38 100 Q30 109 42 109 H52 Q56 104 50 98Z M82 100 Q90 109 78 109 H68 Q64 104 70 98Z", PINK, c.line, 2.2) +
    body(p("M60 32 Q88 34 95 60 Q104 82 92 96 Q82 106 60 106 Q38 106 28 96 Q16 82 25 60 Q32 34 60 32Z", c.body, c.line) + f("M60 66 Q84 66 84 86 Q82 104.6 60 104.6 Q38 104.6 36 86 Q36 66 60 66Z", W) + l("M30 90 Q34 98 41 101 M90 90 Q86 98 79 101", c.shade, 2.4)) +
    head(60, 46, both(p("M-29 -14 Q-38 -30 -26 -34 Q-14 -34 -13 -22Z", c.body, c.line) + f("M-27 -18 Q-31 -28 -25 -30 Q-18 -29.6 -17 -22Z", PINK, 0.8)) +
      p("M0 -29 Q22 -29 29 -8 Q42 4 35 17 Q26 28 0 26 Q-26 28 -35 17 Q-42 4 -29 -8 Q-22 -29 0 -29Z", c.body, c.line) + f("M0 -4 Q8 -6 14 2 Q30 0 34 10 Q32 22 14 25 H-14 Q-32 22 -34 10 Q-30 0 -14 2 Q-8 -6 0 -4Z", W) +
      l("M-3 -27 Q0 -16 3 -27", c.shade, 2.6) + `<ellipse cx="-24" cy="12" rx="5" ry="3.6" fill="${PINK}" opacity=".6"/><ellipse cx="24" cy="12" rx="5" ry="3.6" fill="${PINK}" opacity=".6"/>` + two(c, 13, -5, 4.6) + f("M-3.4 1 Q0 -1 3.4 1 Q2 5 0 5 Q-2 5 -3.4 1Z", "#d9606e") + l("M0 5 V8 M-6 9 Q-3 12 0 8 Q3 12 6 9", INK, 1.6)) +
    p("M60 74 Q68 84 60 97 Q52 84 60 74Z", "#4a4550", "#26222a", 1.8) + l("M60 79 V92", "#e8e2d2", 1.6) + p("M50 80 Q56 78 58.6 83 Q58 88.4 51 88Z M70 80 Q64 78 61.4 83 Q62 88.4 69 88Z", PINK, c.line, 2) + tube("M31 79 Q40 87 50 84 M89 79 Q80 87 70 84", c.body, c.line, 6); },

  // ── EQUINES ─────────────────────────────────────────────────────────────
  // Horse — tall and proud in profile: arched neck, flowing dark mane and tail, long clean legs, narrow blaze
  horse: (c) => { const D = deepen(c.shade, 0.35); return floorShadow(56, 108, 42) +
    tail(p("M34 56 Q18 50 13 68 Q12 84 7 94 Q18 95 24 84 Q30 74 34 64Z", D, c.line)) +
    p("M40 74 Q46 84 48 90 L47 101 H55 L56 88 L54 74Z M70 74 L70 101 H78 L79 76Z", c.shade, c.line) + p("M47 101 H55 L56.6 108 H46Z M70 101 H78 L79.6 108 H69Z", HOOF, c.line, 2) +
    body(p("M80 24 L83 11 L89 21 Q96 24 100 33 L107 42 Q109 49 103 51 Q97 51 92 45 Q88 47 87 52 Q92 62 89 72 Q88 77 88 82 L88 101 H79 L77 80 Q62 84 50 78 Q44 85 43 90 L43 101 H34 L33 88 Q31 82 31 76 Q24 70 27 60 Q32 53 46 56 Q58 57 64 50 Q70 34 80 24Z", c.body, c.line) +
      f("M77 78.6 Q62 82.6 50 76.6 Q56 74 66 75 Q74 74 80 66Z", c.shade, 0.7) + l("M86 53 Q80 60 81 70 M44 78 Q38 72 40 62", c.shade, 2.2) + p("M34 101 H43 L44.6 108.6 H32.6Z M79 101 H88 L89.6 108.6 H77.6Z", HOOF, c.line, 2)) +
    p("M85 17 Q70 20 63 36 Q60 48 52 57 Q62 60 69 53 Q68 57 72 55 Q80 44 80 34 Q82 26 88 23 Q92 26 93 31 Q95 22 85 17Z", D, c.line, 2.2) + l("M78 26 Q68 36 66 48", tint(D, 0.25), 1.8) +
    f("M99.6 34.6 L106 42.4 Q107.4 48 103 49.6 Q98.4 49.6 95 46 Q96 40 99.6 34.6Z", tint(c.body, 0.4), 0.9) + one(c, 90, 32, 2.9) + `<ellipse cx="104" cy="43.6" rx="1.2" ry="1.7" fill="${INK}"/>` + l("M103.6 48.6 Q100 48 98.4 45.6", INK, 1.5); },

  // Pony — round barrel on short legs, big low head, shaggy forelock, thick double mane and tail to the ground
  pony: (c) => { const D = tint(c.body, 0.62), DL = c.line; return floorShadow(58, 108, 46) +
    tail(p("M30 62 Q14 58 11 76 Q8 92 12 104 Q17 100 20 104 Q26 98 27 88 Q34 78 34 68Z", D, DL) + l("M20 70 Q16 84 18 96", c.shade, 1.8)) +
    p("M42 84 V101 H54 V84Z M70 84 V101 H81 V84Z", c.shade, c.line) + p("M42 100 H54 V108 H41Z M70 100 H81 V108 H69Z", HOOF, c.line, 2) +
    body(p("M80 38 L80 26 L88 33 Q97 36 102 46 L111 58 Q113 67 106 70 Q99 71 92 66 Q92 80 89 86 V101 H77 L76 90 Q58 96 42 89 L41 101 H28 L28 86 Q21 76 24 66 Q28 56 44 58 Q58 59 64 52 Q70 43 80 38Z", c.body, c.line) +
      f("M76 88.6 Q58 94.6 43 87.6 Q56 84 68 84 Q78 82 84 76Z", c.shade, 0.7) + l("M42 88 Q34 82 36 70", c.shade, 2.2) + p("M28 100 H41 V108.6 H27Z M77 100 H89 V108.6 H76Z", HOOF, c.line, 2)) +
    p("M84 31 Q68 34 62 48 Q58 58 56 72 Q62 70 65 74 Q70 70 73 75 Q80 68 80 58 Q83 50 82 44 Q87 46 88 54 Q93 50 92 46 Q96 48 98 51 Q99 36 84 31Z", D, DL, 2.2) + l("M74 42 Q66 52 65 66 M78 48 Q74 58 73 67", c.shade, 1.8) +
    f("M103 49 L110 58.6 Q111 66 106 68.6 Q100 69 96 65 Q98 56 103 49Z", tint(c.body, 0.42), 0.9) + one(c, 93, 54, 3.4) + `<ellipse cx="107.4" cy="60.6" rx="1.4" ry="1.9" fill="${INK}"/>` + l("M106 67.4 Q101.6 67 99.6 64", INK, 1.6); },

  // Donkey — side on with the head turned to us: enormous ears, long pale muzzle, dark shoulder cross, tufted tail
  donkey: (c) => { const W = tint(c.body, 0.75), D = deepen(c.shade, 0.3); return floorShadow(56, 108, 42) +
    tail(tube("M30 66 Q19 70 19 84", c.body, c.line, 3.4) + p("M19 82 Q12 90 15 100 Q20 103 23 99 Q26 90 19 82Z", D, c.line, 2)) +
    p("M42 84 V102 H51 V84Z M66 84 V102 H75 V84Z", c.shade, c.line) + p("M42 101 H51 L52 108 H41Z M66 101 H75 L76 108 H65Z", HOOF, c.line, 2) +
    body(p("M26 70 Q28 60 44 62 Q58 63 66 54 L90 52 Q95 66 90 80 L89 102 H79 L77 88 Q60 92 44 87 Q41 92 41 102 H31 L31 88 Q24 80 26 70Z", c.body, c.line) +
      f("M77 86.6 Q60 90.6 45 85.6 Q58 83 68 83 Q74 82 80 77Z", W) + l("M38 62.4 Q56 64 66 57 M59 62 Q58 72 62 78", D, 3.2) + l("M44 86 Q37 80 38 72", c.shade, 2) + p("M31 101 H41 L42 108.6 H30Z M79 101 H89 L90 108.6 H78Z", HOOF, c.line, 2)) +
    head(79, 44, both(p("M-14 -8 Q-32 -24 -27 -37 Q-14 -35 -3 -15Z", c.body, c.line) + f("M-13 -12 Q-26 -24 -24 -32 Q-15 -29 -7 -15Z", W)) +
      p("M0 -18 Q15 -18 15 -3 Q14 7 14 14 Q14 27 0 27 Q-14 27 -14 14 Q-14 7 -15 -3 Q-15 -18 0 -18Z", c.body, c.line) + f("M0 6 Q12 6 12.8 14 Q12.8 25.8 0 25.8 Q-12.8 25.8 -12.8 14 Q-12 6 0 6Z", W) + p("M-6 -17 Q-3 -28 1 -21 Q5 -27 6 -17 Q3 -9 0 -8 Q-4 -10 -6 -17Z", D, c.line, 2) +
      `<circle cx="-8.6" cy="-2" r="5" fill="${W}"/><circle cx="8.6" cy="-2" r="5" fill="${W}"/>` + eyes(-8.6, 8.6, -2, 3.3) + `<ellipse cx="-5" cy="14" rx="1.8" ry="2.4" fill="${INK}"/><ellipse cx="5" cy="14" rx="1.8" ry="2.4" fill="${INK}"/>` + l("M-6 20.4 Q0 24 6 20.4", INK, 1.6)); },

  // ── FARMYARD ────────────────────────────────────────────────────────────
  // Cow — big rectangular patched body with udder, tufted tail, sideways ears, short horns, wide pink muzzle
  cow: (c) => { const W = tint(c.body, 0.88); return floorShadow(56, 108, 46) +
    tail(tube("M20 60 Q9 62 11 82", c.body, c.line, 3) + p("M11 79 Q5 87 9 95 Q14 97 16 92 Q17 85 11 79Z", c.shade, c.line, 2)) +
    p("M34 84 V102 H44 V84Z M66 84 V102 H76 V84Z", c.shade, c.line) + p("M34 101 H44 L45 108 H33Z M66 101 H76 L77 108 H65Z", HOOF, c.line, 2) + p("M42 84 Q40 95 49 95 Q58 95 57 84Z M45.6 94 v3.4 M52.6 94 v3.4", PINK, c.line, 2.2) +
    body(p("M16 62 Q18 54 28 54 L88 53 Q97 58 95 74 Q94 82 91 86 L91 102 H79 L78 88 Q58 91 34 87 L33 102 H21 L21 84 Q14 76 16 62Z", c.body, c.line) +
      f("M40 55 Q56 54 62 55 Q66 66 57 71 Q48 78 42 70 Q34 62 40 55Z M17.4 70 Q24 68 28 76 Q27 86 22 86 L21.8 82 Q17 78 17.4 70Z M64 87.6 Q62 78 70 74 Q78 76 78 86.6Z", W) + p("M21 101 H33 L34 108.6 H20Z M79 101 H91 L92 108.6 H78Z", HOOF, c.line, 2)) +
    head(80, 44, both(p("M-12 -13 Q-24 -16 -21 -29 Q-15 -25 -6 -18Z", HORN, HLINE, 2) + p("M-15 -7 Q-30 -14 -34 -4 Q-28 6 -15 2Z", c.body, c.line) + f("M-17 -4 Q-27 -9 -30 -3.6 Q-26 2.4 -17 0Z", PINK, 0.8)) +
      p("M0 -19 Q17 -19 17 -4 L15 10 Q8 20 0 20 Q-8 20 -15 10 L-17 -4 Q-17 -19 0 -19Z", c.body, c.line) + f("M0 -17.8 Q5 -17 5 -8 Q6 2 9 8 H-9 Q-6 2 -5 -8 Q-5 -17 0 -17.8Z", W) + p("M0 5 Q18 3 19 13 Q17 24 0 24 Q-17 24 -19 13 Q-18 3 0 5Z", "#f0a9a6", c.line, 2.2) +
      two(c, 10, -4, 3.3) + `<ellipse cx="-7" cy="12" rx="2" ry="2.6" fill="#8f4a50"/><ellipse cx="7" cy="12" rx="2" ry="2.6" fill="#8f4a50"/>` + l("M-6 18.6 Q0 21.6 6 18.6", "#8f4a50", 1.7)); },

  // Pig — plump barrel on short trotters, curly tail, flopping ears, big round snout disc
  pig: (c) => { const W = tint(c.body, 0.35); return floorShadow(56, 108, 44) +
    tail(l("M24 70 Q14 72 11 65 Q10 57 16 57 Q22 59 18 66 Q13 71 8.6 67", c.line, 6) + l("M24 70 Q14 72 11 65 Q10 57 16 57 Q22 59 18 66 Q13 71 8.6 67", c.body, 3)) +
    p("M38 90 V108 H49 V90Z M70 90 V108 H80 V90Z", c.shade, c.line) +
    body(p("M18 72 Q20 50 48 50 L80 50 Q100 54 98 76 Q97 88 93 92 V108 H81 V97 Q60 102 38 97 L37 108 H25 V93 Q17 84 18 72Z", c.body, c.line) + f("M81 95.8 Q60 100.8 38 95.6 Q30 93 26 88 Q48 94 78 88Z", W) + l("M40 96 Q32 90 34 78", c.shade, 2.2) + f("M25.8 102 H36.2 V107 H25.8Z M82 102 H92 V107 H82Z", c.shade) + l("M31 104 V108 M87 104 V108", c.line, 1.8)) +
    head(76, 56, p("M0 -23 Q22 -23 24 0 Q24 22 0 23 Q-24 22 -24 0 Q-22 -23 0 -23Z", c.body, c.line) + both(p("M-21 -15 Q-26 -33 -19 -35 Q-6 -32 -4 -20 Q-9 -11 -16 -6 Q-19 -9 -21 -15Z", c.shade, c.line)) +
      `<ellipse cx="-17" cy="8" rx="4.4" ry="3.2" fill="${PINK}" opacity=".6"/><ellipse cx="17" cy="8" rx="4.4" ry="3.2" fill="${PINK}" opacity=".6"/>` + two(c, 12, -3, 3.5) + l("M-6 14.6 Q0 20 6 14.6", INK, 1.7) + `<ellipse cx="0" cy="6.4" rx="10.6" ry="8" fill="${W}" stroke="${c.line}" stroke-width="2.4"/><ellipse cx="-3.8" cy="6.4" rx="1.8" ry="2.8" fill="${c.line}"/><ellipse cx="3.8" cy="6.4" rx="1.8" ry="2.8" fill="${c.line}"/>`); },

  // Sheep — a cloud of curly wool on four dark legs, woolly cap, dark narrow face with drooping ears
  sheep: (c) => { const D = deepen(c.shade, 0.5), L = deepen(c.line, 0.45); return floorShadow(56, 108, 40) +
    tail(p(fur(17, 68, 7.6, 9, 7, 1.25), c.body, c.line, 2.2)) + p("M34 86 V104 Q34 108.6 38 108.6 H42 V86Z M46 86 V104 Q46 108.6 50 108.6 H54 V86Z M66 86 V104 Q66 108.6 70 108.6 H74 V86Z M79 86 V104 Q79 108.6 83 108.6 H87 V86Z", D, L, 2.2) +
    body(p(fur(56, 69, 38, 27, 15, 1.2), c.body, c.line) + l("M32 60 q5 -6 10 0 M46 54 q5 -6 10 0 M44 70 q5 -6 10 0 M28 76 q5 -6 10 0 M56 84 q5 -6 10 0 M38 86 q5 -6 9 0 M58 64 q4 -5 8 0", c.shade, 2.4)) +
    head(82, 50, both(p("M-12 -6 Q-28 -8 -29 4 Q-20 11 -11 4Z", D, L, 2.2)) + p("M0 -18 Q15 -18 14.6 -2 Q14 20 0 22 Q-14 20 -14.6 -2 Q-15 -18 0 -18Z", D, L) + p(fur(0, -15, 15, 9, 10, 1.25), c.body, c.line, 2.2) +
      `<circle cx="-7" cy="0" r="4.8" fill="#fbf7ee"/><circle cx="7" cy="0" r="4.8" fill="#fbf7ee"/>` + eyes(-7, 7, 0, 3.2) + l("M-3.6 10 L0 13 L3.6 10 M0 13 V16 M-5 17 Q-2 19 0 16 Q2 19 5 17", tint(c.body, 0.3), 1.6)); },

  // Goat — in profile with ridged horns sweeping back, hanging beard, sideways ear, short upturned tail, cloven feet
  goat: (c) => { const D = deepen(c.shade, 0.35), W = tint(c.body, 0.6); return floorShadow(54, 108, 42) +
    tail(p("M30 62 Q20 60 14 46 Q24 44 34 56Z", c.shade, c.line)) +
    p("M36 82 L38 102 H47 L49 82Z M66 82 V102 H75 V82Z", c.shade, c.line) + p("M38 101 H47 L48 108 H37Z M66 101 H75 L76 108 H65Z", HOOF, c.line, 2) +
    body(p("M22 66 Q26 56 42 59 Q58 60 66 50 Q72 40 75 32 L92 40 Q88 50 89 60 Q90 74 86 82 L86 102 H76 L74 86 Q56 93 42 86 Q36 92 36 102 H26 L27 88 Q20 78 22 66Z", c.body, c.line) + f("M74 84.6 Q56 91.6 43 84.8 Q54 81 64 82 Q74 80 82 72Z", W) + f("M38 58.8 Q58 61 67 50.6 L72 56 Q62 70 44 68 Q36 66 38 58.8Z", c.shade, 0.75) + l("M42 86 Q35 80 37 70", c.shade, 2) + p("M26 101 H36 L37 108.6 H25Z M76 101 H86 L87 108.6 H75Z", HOOF, c.line, 2) + l("M31 103 v5 M81 103 v5", "#8a7a6a", 1.4)) +
    head(84, 34, p("M-4 -9 Q-10 -28 -28 -25 Q-18 -19 -13 -6Z", tint(HORN, 0.1), HLINE, 2) + p("M3 -10 Q-1 -30 -21 -28 Q-9 -20 -7 -7Z", HORN, HLINE, 2) + l("M-14 -23 L-11.6 -26 M-9.6 -18.6 L-5.6 -21.6 M-7 -13 L-2 -15.6", HLINE, 1.5) +
      p("M8 16 Q8 28 12 33 Q17 26 17 15Z", D, c.line, 2.2) + p("M-12 4 Q-13 -11 2 -12 Q10 -11 14 -3 L24 6 Q28 12 23 15 Q15 18 6 15 Q-8 18 -12 4Z", c.body, c.line) + f("M16 0 L23 6.8 Q26 12 22.4 13.8 Q16 16 11 14 Q11 6 16 0Z", W) +
      p("M-5 -2 Q-18 -7 -24 2 Q-17 10 -5 5Z", c.shade, c.line, 2.2) + `<g class="blink"><circle cx="8" cy="-1.6" r="3.8" fill="#f3cf62" stroke="${INK}" stroke-width="1.3"/><rect x="5.6" y="-2.6" width="4.8" height="2.2" rx="1" fill="${INK}"/></g>` + l("M23 7.4 Q21.4 9 20.4 8 M22.6 13.6 Q17 13.6 14.6 10.6", INK, 1.6)); },

  // ── POULTRY ─────────────────────────────────────────────────────────────
  // Chicken — a plump hen in profile: high fanned tail, full breast, scalloped wing, red comb and wattle
  chicken: (c) => { const W = tint(c.body, 0.4); return floorShadow(60, 108, 30) +
    l("M52 88 V104 M68 88 V104", BLINE, 5) + l("M52 88 V104 M68 88 V104", BEAK, 2.6) + l("M44 107 L52 103 L61 107 M52 103 V108 M60 107 L68 103 L77 107 M68 103 V108", BLINE, 4.6) + l("M44 107 L52 103 L61 107 M52 103 V108 M60 107 L68 103 L77 107 M68 103 V108", BEAK, 2.4) +
    tail(p("M42 66 Q30 62 28 58 Q14 60 11 50 Q14 47 19 47 Q9 40 14 31 Q19 30 24 35 Q22 23 30 21 Q38 26 41 40 Q46 50 52 56Z", c.shade, c.line) + l("M20 50 Q30 52 38 58 M23 38 Q32 43 40 52", c.line, 1.8, 0.7)) +
    body(p("M74 24 Q90 22 91 38 Q90 48 94 58 Q99 78 84 88 Q70 97 50 92 Q30 86 28 62 Q34 52 46 54 Q62 56 66 40 Q66 26 74 24Z", c.body, c.line) + f("M88 52 Q96 66 90 78 Q80 92 58 92 Q76 84 80 70 Q82 58 88 52Z", W) +
      p("M42 60 Q58 56 70 66 Q74 76 66 78 Q66 84 58 82 Q54 87 48 82 Q40 82 40 72 Q38 64 42 60Z", c.shade, c.line, 2.2) + l("M50 68 q4 5 8 0 M58 74 q3.6 4 7 0 M46 75 q4 5 8 0", c.line, 1.6, 0.8)) +
    `<g class="head-tilt">` + p("M68 26 Q64 15 71 15 Q73 9 78 12 Q83 7 86 13 Q92 13 89 22 Q88 27 84 26Z", RED, RLINE, 2) + p("M89 44 Q95 50 91 56 Q85 55 85 46Z", RED, RLINE, 1.8) + p("M88 31 L104 37 L89 43 Q86 37 88 31Z", BEAK, BLINE, 2) + l("M91 37 H101", BLINE, 1.5) + one(c, 81, 33, 3.4) + `</g>`; },

  // Pekin Duck — one soft line from bill to upturned tail, broad flat bill, folded wing, wide webbed feet
  duck: (c) => { return floorShadow(58, 108, 36) + p("M48 90 L46 102 L36 108 H56 L53 101 L55 90Z M66 90 L66 102 L58 108 H78 L72 101 L73 90Z", BEAK, BLINE, 2.2) +
    tail(p("M34 74 Q20 74 11 58 Q9 50 16 52 Q15 46 22 50 Q30 58 44 60Z", c.body, c.line)) +
    body(p("M76 18 Q94 18 95 36 Q95 44 90 50 Q98 62 94 76 Q88 95 58 95 Q30 95 24 72 Q23 64 30 62 Q46 64 60 58 Q66 54 62 46 Q57 38 60 30 Q64 18 76 18Z", c.body, c.line) + f("M91 56 Q96 66 92.6 76 Q87 93.6 58 93.6 Q40 93.6 31 84 Q64 92 78 76 Q84 66 91 56Z", c.shade, 0.6) +
      p("M36 66 Q56 58 72 68 Q74 80 60 84 Q56 88 48 85 Q36 82 36 66Z", c.body, c.line, 2.2) + l("M46 72 Q56 78 68 72 M46 79 Q54 82 62 79", c.shade, 2.4)) +
    `<g class="head-tilt">` + p("M90 30 Q100 29 111 34 Q114 38 109 41 Q98 44 90 43 Q86 37 90 30Z", BEAK, BLINE, 2.2) + l("M93 38 Q102 39.6 109 37", BLINE, 1.6) + `<ellipse cx="97" cy="33.4" rx="1.6" ry="1" fill="${BLINE}"/>` + one(c, 81, 31, 3.6) + `<ellipse cx="79" cy="42" rx="4" ry="2.8" fill="${PINK}" opacity=".45"/></g>`; },

  // Goose — very long upright neck on a deep pear body, knob above the bill, barred wing, pointed tail
  goose: (c) => { return floorShadow(56, 108, 36) + p("M46 92 L45 102 L36 108 H55 L52 101 L53 92Z M62 92 L62 102 L55 108 H74 L68 101 L69 92Z", BEAK, BLINE, 2.2) +
    tail(p("M32 80 Q18 80 9 68 Q18 68 26 64 L42 66Z", c.shade, c.line)) +
    body(p("M80 9 Q91 9 91 19 Q91 26 86 30 Q81 40 83 54 Q92 68 86 82 Q78 96 52 96 Q28 94 22 76 Q24 66 40 65 Q60 67 67 58 Q73 46 70 30 Q67 10 80 9Z", c.body, c.line) + f("M84.6 59 Q89.6 70 84.8 81 Q76 94.6 52 94.6 Q38 93 32 87 Q60 92 72 78 Q78 70 84.6 59Z", c.shade, 0.55) +
      p("M34 71 Q50 63 66 71 Q72 81 60 85 Q42 92 21 83 Q31 80 34 71Z", c.shade, c.line, 2.2) + l("M41 75 Q51 81 62 75 M36 82 Q46 86 57 81", c.line, 1.7, 0.7)) +
    `<g class="head-tilt">` + p("M87 13 Q92 8 95 15 L105 21 Q108 25 103.6 27 Q95 28 88.6 26.6 Q86 20 87 13Z", BEAK, BLINE, 2.2) + l("M91 23 Q98 24.6 103.6 23", BLINE, 1.6) + `<ellipse cx="96.6" cy="19" rx="1.4" ry="1" fill="${BLINE}"/>` + one(c, 81, 17.6, 3.1) + `</g>`; },

  // Turkey — a great banded tail fan behind a round feathered body, bare blue head with red snood and wattle
  turkey: (c) => { const W = tint(c.body, 0.62), feather = (a) => `<g transform="rotate(${a} 60 74) translate(9.6 11.8) scale(.84)">` + p("M53 66 Q45 26 50 15 Q60 7 70 15 Q75 26 67 66Z", c.body, c.line, 2.2) + f("M50.6 22 Q60 14 69.4 22 L69.8 28 Q60 20 50.2 28Z", W) + l("M60 32 V60", c.shade, 2.6) + `</g>`; return floorShadow(60, 108, 32) +
    tail([-78, 78, -52, 52, -26, 26, 0].map(feather).join("")) +
    l("M51 94 V104 M69 94 V104 M43 107.4 L51 103.6 L59 107.4 M61 107.4 L69 103.6 L77 107.4", BLINE, 5) + l("M51 94 V104 M69 94 V104 M43 107.4 L51 103.6 L59 107.4 M61 107.4 L69 103.6 L77 107.4", BEAK, 2.6) +
    body(p("M60 44 Q72 46 76 56 Q92 66 88 82 Q82 98 60 98 Q38 98 32 82 Q28 66 44 56 Q48 46 60 44Z", c.body, c.line) + p("M37 66 Q28 80 38 92 Q48 88 47 74 Q44 66 37 66Z M83 66 Q92 80 82 92 Q72 88 73 74 Q76 66 83 66Z", c.shade, c.line, 2.2) + l("M34 80 L45 80 M37 87 L45 84.6 M86 80 L75 80 M83 87 L75 84.6", W, 2) + l("M52 74 q4 5 8 0 q4 5 8 0 M56 82 q4 5 8 0 M52 90 q4 5 8 0 q4 5 8 0", W, 1.9, 0.8)) +
    head(60, 42, p("M-7 14 Q-9 24 -3 29 Q0 33 3 29 Q9 24 7 14Z", RED, RLINE, 2) + p("M0 -15 Q13 -15 13 0 Q13 10 8 15 Q0 20 -8 15 Q-13 10 -13 0 Q-13 -15 0 -15Z", "#8fb6cc", "#456b80", 2.2) +
      eyes(-6.4, 6.4, -2, 3.1) + p("M-5 4 Q0 1 5 4 Q3 10 0 12 Q-3 10 -5 4Z", BEAK, BLINE, 1.8) + p("M-1.4 4 Q-1 0 1.6 1 Q5 4 5.4 10 Q5.4 15 3 15 Q0.8 14 1.4 8Z", RED, RLINE, 1.6)); },
};

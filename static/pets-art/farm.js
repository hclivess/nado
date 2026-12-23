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
  beagle: (c) => { const W = belly(c), D = deepen(c.shade, 0.25); return floorShadow(60, 108, 44) +
    tail(tube("M34 66 Q17 56 21 28", c.body, c.line, 6) + l("M19.6 40 Q19 34 21 27", W, 6)) +
    p("M32 72 C24 82 23 87 24 92 L16 99 Q11 103 14 108 H27 Q30 104 28 100 L40 90Z M66 82 C69 92 67 95 66 99 Q61 103 64 108 H77 Q80 103 76 99 L79 84Z", c.shade, c.line) +
    body(p("M28 64 C34 56 46 57 56 58 L82 55 C95 60 98 70 95 82 C93 88 93 93 93.6 98 Q101 101 98 108 H83 Q80 103 82 98 L79 88 C68 91 60 90 51 86 C50 93 46 95 44 99 Q51 102 48 108 H33 Q30 103 33 97 C28 93 28 89 31 86 C23 80 22 70 28 64Z", c.body, c.line) +
      f("M33 61 Q42 57.4 56 59.4 L77 57.4 Q78 72 64 74 Q54 73 47 80 Q38 74 31 66Z", D) + f("M84 60 C94 64 96 72 93.6 81 C91.6 88 91.6 94 92.4 99 Q99 102 97 106.8 H84 Q82 103 83.4 98 L80 86 Q76 72 84 60Z M34 97 L43 99.6 Q49.6 102 47 106.8 H34 Q32 103 34 97Z", W) +
      l("M51 86 Q52 77 45 72", c.shade, 2.2) + f("M79 86.6 C68 89.6 60 88.6 52 84.8 Q64 85 77 80Z", W) + l("M89 107 V104 M94 107 V104 M39 107 V104 M44 107 V104", c.line, 1.5)) +
    head(78, 42, p("M-17 0 Q-19 -21 0 -21 Q19 -21 17 0 Q17 9 12 15 Q7 21 0 21 Q-7 21 -12 15 Q-17 9 -17 0Z", c.body, c.line) +
      f("M-3 -19.6 Q0 -20 3 -19.6 Q3 -8 6 -2 Q15 4 11 13 Q6 19.8 0 19.8 Q-6 19.8 -11 13 Q-15 4 -6 -2 Q-3 -8 -3 -19.6Z", W) +
      both(p("M-12 -18 Q-25 -18 -28 0 Q-30 19 -23 22 Q-15 19 -15 4 Q-11 -6 -12 -18Z", c.shade, c.line)) + two(c, 8, -3, 3.1) + nose(0, 5, 4.4) + lips(8)); },

  // Corgi — long low body on four tiny white legs, round fluffy rump, foxy wedge face with big upright ears and a blaze
  corgi: (c) => { const W = tint(c.body, 0.86); return floorShadow(60, 108, 46) +
    tail(p("M27 64 C14 66 6 56 9 42 Q13 44 15 43 Q20 48 25 49 Q28 54 36 57Z", c.body, c.line) + f("M10.6 44.6 Q9 55 17 60 Q15 51 10.6 44.6Z", W)) +
    p("M30 86 C22 92 21 94 21 98 L14 101 Q9 105 13 108 H27 Q30 104 28 100 L38 92Z M66 88 C68 95 67 97 66 99 Q60 103 63 108 H77 Q80 103 76 99 L78 88Z", tint(c.shade, 0.55), c.line) +
    body(p("M18 72 C17 59 28 55 42 57 L84 56 C99 60 102 72 98 84 C96 90 95 93 95.4 98 Q103 101 100 108 H84 Q81 103 83 98 L80 92 C66 97 56 96 46 92 Q45 97 43 99 Q50 102 47 108 H32 Q28 103 31 98 C26 95 26 92 27 90 C20 85 18 79 18 72Z", c.body, c.line) +
      f("M80 62 Q99 62 96.6 83 Q94 90 94 99 Q101 102 98.6 106.8 H85 Q83 103 84.4 98 L81 90.6 C67 95.6 57 94.6 47 90.6 Q64 91 75 85 Q72 74 80 62Z M32.4 98 L42 99.8 Q49 102 46 106.8 H33 Q30.4 103 32.4 98Z", W) + f("M19.6 74 Q22 81 21 84 Q25 86 25 90 Q29 90 30 94 Q36 88 33 82 Q28 74 19.6 74Z", W, 0.85) +
      l("M46 92 Q47 80 38 75 M52 62 q5 3 10 0", c.shade, 2.2) + l("M90 107 V104 M95 107 V104 M38 107 V104 M43 107 V104", c.line, 1.5)) +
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
  dachshund: (c) => { const W = tint(c.body, 0.42); return floorShadow(58, 107, 48) +
    tail(tube("M22 76 Q8 68 9 46", c.body, c.line, 4.4)) +
    p("M26 90 C20 94 20 96 19 98 Q10 100 11 107 H26 Q29 103 27 99 L36 92Z M66 90 L65 98 Q58 101 60 107 H75 Q78 103 74 99 L77 90Z", c.shade, c.line) +
    body(p("M13 77 C13 68 22 65 32 66 C44 67 56 68 66 65 C74 61 77 55 79 46 L93 52 C92 62 96 70 95 78 C94 86 90 90 89 93 L89 98 Q96 101 94 107 H78 Q75 103 77 98 L74 93 C60 97 48 96 39 92 Q38 96 36 98 Q43 101 41 107 H26 Q22 103 25 98 C21 95 21 93 22 90 C15 86 12 83 13 77Z", c.body, c.line) +
      f("M40 91 C50 94.6 62 94.6 73 91.4 Q80 90 84 85 Q62 90 42 86Z M91 66 Q95.4 76 91.6 84 Q87 88 82 84 Q80 74 91 66Z M26.4 98 H35 Q42 101 40 105.8 H27 Q24 103 26.4 98Z M78.4 98 H88 Q94.8 101 93 105.8 H79 Q76.4 103 78.4 98Z", W) + l("M40 92 Q42 82 33 77 M76 90 Q72 82 76 74", c.shade, 2.2) + l("M32 106 V103 M37 106 V103 M85 106 V103 M90 106 V103", c.line, 1.5)) +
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
  tabbycat: (c) => { const D = deepen(c.shade, 0.3), W = belly(c); return floorShadow(60, 108, 42) +
    tail(tube("M30 68 C14 62 14 48 20 38 Q26 26 16 17", c.body, c.line, 7) + l("M13 52 L19.6 52.6 M16 41 L22.4 43 M19.6 30.6 L25 31 M20 61 L24 56", D, 3)) +
    p("M28 74 C22 84 22 88 22 92 L14 99 Q9 103 12 108 H25 Q28 104 26 100 L38 90Z M82 74 C92 78 100 82 103 86 Q112 88 111 95 Q107 101 100 98 Q95 97 93 93 L78 90Z", c.shade, c.line) + l("M106 96 L104.6 92 M101.4 97 L100.4 93", c.line, 1.5) +
    body(p("M25 70 C29 60 42 60 52 62 C64 63 72 60 80 56 L92 59 C97 68 94 78 93 86 L92.6 98 Q99 101 96 108 H82 Q79 103 81 98 L77 88 C66 92 58 91 49 87 C48 93 44 96 43 99 Q50 102 47 108 H32 Q29 103 32 97 C27 93 27 90 29 86 C23 81 22 75 25 70Z", c.body, c.line) +
      f("M50 86 C58 89.6 66 90.4 76 86.6 Q82 82 84 74 Q74 82 62 82 Q54 82 50 86Z", W) + l("M37 62.4 Q34 70 37 77 M46 63 Q43 71 47 80 M55 64 Q53 72 56 79 M64 63.4 Q63 70 65 76 M30 87 Q35 90 40 88 M33 95 Q38 98 43 96 M81 82 Q86 85 92 83 M81.6 91 Q86 93.6 91.6 92", D, 3) + l("M87.6 107 V104 M92 107 V104 M38 107 V104 M43 107 V104", c.line, 1.5)) +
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
    tail(p("M31 56 C18 46 9 56 10 72 C10 84 8 92 5 98 C14 99 21 92 23 82 C25 74 30 70 32 64Z", D, c.line) + l("M24 58 Q16 64 16 78 M27 64 Q21 72 19 86", tint(D, 0.25), 1.8)) +
    p("M42 76 C50 84 50 88 49 92 L53 102 H62 L57 90 C59 86 59 82 57 76Z M70 74 L73 88 L71 102 H80 L82 88 L84 74Z", c.shade, c.line) + p("M53 101 H62 L65 108 H52Z M71 101 H80 L82 108 H69Z", HOOF, c.line, 2) +
    body(p("M85 22 L88 9 L94 19 Q99 22 102 31 L108 40 Q111 47 105 50 Q99 51 95 45 Q91 46 90 50 C90 56 93 60 93 67 C97 71 104 74 105 79 C105 84 101 85 98 86 L95 95 L87 92 L91 82 C86 82 80 82 76 78 C68 83 58 82 50 77 C48 82 45 84 42 86 C38 89 38 92 38 95 L39 102 H30 L28.6 92 C26 89 26 86 28 83 C27 77 21 72 23 62 C26 53 36 52 46 55 C56 57 62 54 66 47 C71 36 76 26 85 22Z", c.body, c.line) +
      f("M76 76.6 C68 81.4 58 80.4 51 75.6 Q66 77 78 66Z", c.shade, 0.7) + l("M89 51 Q82 57 83 66 M50 77 Q43 72 44 64 M78 76 Q85 76 89 74 M31 85 L38 88", c.shade, 2.2) + p("M30 101 H39 L41 108.6 H28Z M95.6 93.6 L87 91 L82.6 97 L92 101.4Z", HOOF, c.line, 2)) +
    `<g class="head-tilt">` + p("M90 15 C78 14 68 24 65 35 C62 44 58 49 51 55 Q60 58 66 53 Q65 58 71 56 Q75 52 77 46 Q82 44 82 36 Q86 32 88 24 Q93 25 97 30 Q99 19 90 15Z", D, c.line, 2.2) + l("M82 24 Q72 34 69 46 M84 30 Q78 36 76 44", tint(D, 0.25), 1.8) +
    f("M101 33 L107 41 Q109 46 104.6 48.6 Q100 48.8 97 45 Q97 38 101 33Z", tint(c.body, 0.4), 0.9) + one(c, 93.6, 31, 3.3) + l("M90 26.6 Q93.6 24.6 97 27", c.line, 1.8) + `<ellipse cx="105.4" cy="42" rx="1.3" ry="1.9" fill="${INK}"/>` + l("M105 47.4 Q101.6 47 100 44.4", INK, 1.6) + `</g>`; },

  // Pony — round barrel on short legs, big low head, shaggy forelock, thick double mane and tail to the ground
  pony: (c) => { const D = tint(c.body, 0.62), DL = c.line, F = (x) => p(`M${x} 104 Q${x + 1} 98 ${x + 3} 94 Q${x + 8} 97 ${x + 13} 94 Q${x + 15} 98 ${x + 16} 104 L${x + 12} 102.6 L${x + 8} 105.6 L${x + 4} 102.6Z`, D, DL, 2); return floorShadow(58, 108, 46) +
    tail(p("M30 60 C14 54 8 66 9 80 C9 92 7 98 6 105 Q12 101 17 106 Q25 100 26 90 Q34 80 34 68Z", D, DL) + l("M22 66 Q14 76 15 98 M28 70 Q21 80 20 96", c.shade, 1.8)) +
    p("M44 84 L46 108 H60 L58 84Z M68 84 L67 108 H81 L80 84Z", c.shade, c.line) + p("M46 101 H59 L61 108.4 H45Z M68 101 H80 L82 108.4 H66Z", HOOF, c.line, 2) +
    body(p("M80 38 L79 25 L88 32 Q97 36 102 46 L111 58 Q113 67 106 70 Q99 71 93 66 C96 74 95 80 92 86 L92.6 102 H79 L77 89 C64 95 54 93 46 88 C43 91 42 93 42 96 L43 102 H29 L29.6 94 C26 90 26 87 28 83 C20 76 20 66 26 60 C34 54 44 57 52 57 C60 57 64 52 68 46 Q74 40 80 38Z", c.body, c.line) +
      f("M76 87.4 C64 93.4 55 91.4 47 86.6 Q68 86 84 74Z", c.shade, 0.7) + l("M46 88 Q48 78 39 72 M78 86 Q74 80 76 74", c.shade, 2.2) + p("M29 101 H43 L45 108.6 H27Z M79 101 H92.6 L95 108.6 H77Z", HOOF, c.line, 2) + F(28) + F(78)) +
    `<g class="head-tilt">` + p("M84 30 Q67 33 61 47 Q57 58 54 71 Q60 69 63 74 Q69 70 72 76 Q80 69 81 59 Q84 51 83 45 Q88 47 88 54 Q94 50 93 46 Q97 48 99 51 Q100 35 84 30Z", D, DL, 2.2) + l("M74 41 Q66 51 63 66 M79 47 Q75 58 73 68", c.shade, 1.8) +
    f("M103 49 L110 58.6 Q111 66 106 68.6 Q100 69 96 65 Q98 56 103 49Z", tint(c.body, 0.42), 0.9) + one(c, 93, 55, 3.8) + `<ellipse cx="107.4" cy="60.6" rx="1.4" ry="1.9" fill="${INK}"/>` + l("M106 67.4 Q101.6 67 99.6 64", INK, 1.6) + `</g>`; },

  // Donkey — side on with the head turned to us: enormous ears, long pale muzzle, dark shoulder cross, tufted tail
  donkey: (c) => { const W = tint(c.body, 0.75), D = deepen(c.shade, 0.3); return floorShadow(58, 108, 42) +
    tail(tube("M28 64 Q16 67 16 82", c.body, c.line, 3.4) + p("M16 80 Q8 88 11 99 Q16 103 20 99 Q24 89 16 80Z", D, c.line, 2)) +
    p("M42 80 C48 86 49 89 48 93 L51 102 H60 L57 91 C59 87 58 84 57 80Z M68 80 L69 92 L66 102 H75.6 L78 92 L81 80Z", c.shade, c.line) + p("M51 101 H60 L62.6 108 H50Z M66.4 101 H76 L77.6 108 H64Z", HOOF, c.line, 2) +
    body(p("M24 68 C27 59 40 60 52 62 C60 62 65 58 68 53 L91 51 C97 62 95 72 92 81 L91.4 92 L92.4 102 H81.6 L80.4 92 L77 85 C66 90 56 89 48 84 C44 88 41 91 40.4 94 L41.6 102 H31 L30.6 93 C27 90 27 86 29.4 83 C23 78 22 73 24 68Z", c.body, c.line) +
      f("M76.4 83.6 C66 88.4 57 87.4 49.6 82.8 Q68 84 80 76Z", W) + l("M35 62.4 Q54 65 67 56 M59 62 Q57 72 61 78", D, 3.2) + l("M48 84 Q48 76 40 72", c.shade, 2.2) + l("M82 86 H91.4 M31 90 L39 91.6", D, 2.2, 0.8) + p("M31 101 H41.4 L43.6 108.6 H29.4Z M81.6 101 H92.2 L94 108.6 H80Z", HOOF, c.line, 2)) +
    head(79, 44, both(p("M-14 -8 Q-32 -24 -27 -37 Q-14 -35 -3 -15Z", c.body, c.line) + f("M-13 -12 Q-26 -24 -24 -32 Q-15 -29 -7 -15Z", W)) +
      p("M0 -18 Q15 -18 15 -3 Q14 7 14 14 Q14 27 0 27 Q-14 27 -14 14 Q-14 7 -15 -3 Q-15 -18 0 -18Z", c.body, c.line) + f("M0 6 Q12 6 12.8 14 Q12.8 25.8 0 25.8 Q-12.8 25.8 -12.8 14 Q-12 6 0 6Z", W) + p("M-6 -17 Q-3 -28 1 -21 Q5 -27 6 -17 Q3 -9 0 -8 Q-4 -10 -6 -17Z", D, c.line, 2) +
      `<circle cx="-8.6" cy="-2" r="5" fill="${W}"/><circle cx="8.6" cy="-2" r="5" fill="${W}"/>` + eyes(-8.6, 8.6, -2, 3.3) + `<ellipse cx="-5" cy="14" rx="1.8" ry="2.4" fill="${INK}"/><ellipse cx="5" cy="14" rx="1.8" ry="2.4" fill="${INK}"/>` + l("M-6 20.4 Q0 24 6 20.4", INK, 1.6)); },

  // ── FARMYARD ────────────────────────────────────────────────────────────
  // Cow — big rectangular patched body with udder, tufted tail, sideways ears, short horns, wide pink muzzle
  cow: (c) => { const W = tint(c.body, 0.88); return floorShadow(58, 108, 46) +
    tail(tube("M19 60 Q8 62 10 82", c.body, c.line, 3) + p("M10 79 Q4 87 8 96 Q13 99 16 93 Q17 85 10 79Z", c.shade, c.line, 2)) +
    p("M36 80 C44 88 44 90 43 94 L46 102 H56 L53 91 C55 87 54 84 52 80Z M66 82 L67 92 L64 102 H74 L77 92 L79 82Z", c.shade, c.line) + p("M45.6 101 H56 L59 108 H45Z M64.4 101 H74.4 L76 108 H62Z", HOOF, c.line, 2) + p("M42 82 Q39 94 48 95 Q58 95 58 83Z M45 94 v3.4 M52 94.4 v3.4", PINK, c.line, 2.2) +
    body(p("M14 64 C14 55 22 53 32 54 L87 52 C97 56 99 68 96 78 C94 83 92 88 91.6 92 L92.4 102 H80.6 L79.6 92 L76 86 C64 90 52 89 42 84 C38 88 35 91 34.6 94 L35.6 102 H24 L23.4 93 C20 90 20 86 22 83 C16 78 13 72 14 64Z", c.body, c.line) +
      f("M40 55.2 L62 54.8 Q67 66 58 71 Q48 79 42 70 Q34 62 40 55.2Z M15.6 68 Q23 67 27 75 Q28 84 23 84 Q16 78 15.6 68Z M62 87.6 Q61 77 70 74 Q79 76 79 88 L77 84.6 Q70 87.6 62 87.6Z", W) + l("M42 84 Q42 77 36 73", c.shade, 2.2) + p("M24 101 H35.4 L37.6 108.6 H22.4Z M80.6 101 H92.2 L94.4 108.6 H79Z", HOOF, c.line, 2) + l("M30 104 V108 M87 104 V108", "#8a7a6a", 1.4)) +
    head(80, 44, both(p("M-12 -13 Q-24 -16 -21 -29 Q-15 -25 -6 -18Z", HORN, HLINE, 2) + p("M-15 -7 Q-30 -14 -34 -4 Q-28 6 -15 2Z", c.body, c.line) + f("M-17 -4 Q-27 -9 -30 -3.6 Q-26 2.4 -17 0Z", PINK, 0.8)) +
      p("M0 -19 Q17 -19 17 -4 L15 10 Q8 20 0 20 Q-8 20 -15 10 L-17 -4 Q-17 -19 0 -19Z", c.body, c.line) + f("M0 -17.8 Q5 -17 5 -8 Q6 2 9 8 H-9 Q-6 2 -5 -8 Q-5 -17 0 -17.8Z", W) + p("M0 5 Q18 3 19 13 Q17 24 0 24 Q-17 24 -19 13 Q-18 3 0 5Z", "#f0a9a6", c.line, 2.2) +
      two(c, 10, -4, 3.3) + `<ellipse cx="-7" cy="12" rx="2" ry="2.6" fill="#8f4a50"/><ellipse cx="7" cy="12" rx="2" ry="2.6" fill="#8f4a50"/>` + l("M-6 18.6 Q0 21.6 6 18.6", "#8f4a50", 1.7)); },

  // Pig — plump barrel on short trotters, curly tail, flopping ears, big round snout disc
  pig: (c) => { const W = tint(c.body, 0.35), T = deepen(c.shade, 0.35); return floorShadow(58, 108, 44) +
    tail(l("M22 70 Q13 72 10 65 Q9 57 15 57 Q21 59 17 66 Q13 71 8.6 67", c.line, 6) + l("M22 70 Q13 72 10 65 Q9 57 15 57 Q21 59 17 66 Q13 71 8.6 67", c.body, 3)) +
    p("M42 88 C47 94 46 97 45 101 L47 108 H57 L55 98 L58 88Z M66 90 L67 99 L64 108 H75 L77 99 L79 88Z", c.shade, c.line) + p("M45 102 H56 L58 108 H46Z M65.6 102 H76 L76.4 108 H63Z", T, c.line, 2) +
    body(p("M16 72 C17 54 32 48 50 49 L82 49 C100 53 102 72 98 82 C95 89 93 93 93 98 L95 108 H81 L82 98 L77 94 C66 99 54 98 45 94 C41 96 39 98 38.6 101 L40 108 H26 L26.6 99 C22 96 21 92 23 89 C17 84 15 79 16 72Z", c.body, c.line) + f("M77 92.6 C66 97.4 55 96.6 46 92.4 Q32 88 24 80 Q46 92 78 85Z", W) + l("M45 94 Q46 84 37 78 M52 55 Q60 52 66 54", c.shade, 2.2) + p("M26.4 102 H38.8 L40.4 108.6 H25Z M81.6 102 H93.8 L95.6 108.6 H80Z", T, c.line, 2) + l("M32.6 104 V108 M88 104 V108", c.line, 1.8)) +
    head(76, 56, p("M0 -23 Q22 -23 24 0 Q24 22 0 23 Q-24 22 -24 0 Q-22 -23 0 -23Z", c.body, c.line) + both(p("M-21 -15 Q-26 -33 -19 -35 Q-6 -32 -4 -20 Q-9 -11 -16 -6 Q-19 -9 -21 -15Z", c.shade, c.line)) +
      `<ellipse cx="-17" cy="8" rx="4.4" ry="3.2" fill="${PINK}" opacity=".6"/><ellipse cx="17" cy="8" rx="4.4" ry="3.2" fill="${PINK}" opacity=".6"/>` + two(c, 12, -3, 3.5) + l("M-6 14.6 Q0 20 6 14.6", INK, 1.7) + `<ellipse cx="0" cy="6.4" rx="10.6" ry="8" fill="${W}" stroke="${c.line}" stroke-width="2.4"/><ellipse cx="-3.8" cy="6.4" rx="1.8" ry="2.8" fill="${c.line}"/><ellipse cx="3.8" cy="6.4" rx="1.8" ry="2.8" fill="${c.line}"/>`); },

  // Sheep — a cloud of curly wool on four dark legs, woolly cap, dark narrow face with drooping ears
  sheep: (c) => { const D = deepen(c.shade, 0.5), L = deepen(c.line, 0.45), curl = (x, y) => `M${x} ${y} q1 -7 7 -6 q6 2 4 7 q-3 4 -6 1 q-1 -3 2 -3`, leg = (x) => p(`M${x} 84 L${x + 2} 95 L${x + 1.4} 102 H${x + 9} L${x + 9.6} 95 L${x + 12} 84Z`, D, L, 2.2) + p(`M${x + 1.2} 101.6 H${x + 9.2} L${x + 11} 108.4 H${x - 0.6}Z`, HOOF, L, 1.8) + l(`M${x + 5.4} 104.6 v3`, "#8a7a6a", 1.2); return floorShadow(56, 108, 40) +
    tail(p(fur(15, 66, 7.6, 9, 7, 1.25), c.body, c.line, 2.2)) + leg(38) + leg(62) +
    body(leg(24) + leg(76) + p(fur(55, 66, 40, 28, 15, 1.2), c.body, c.line) + l(curl(26, 60) + curl(42, 52) + curl(38, 72) + curl(54, 66) + curl(24, 77) + curl(50, 85) + curl(68, 80), c.shade, 2.4)) +
    head(82, 50, both(p("M-12 -6 Q-28 -8 -29 4 Q-20 11 -11 4Z", D, L, 2.2)) + p("M0 -18 Q15 -18 14.6 -2 Q14 20 0 22 Q-14 20 -14.6 -2 Q-15 -18 0 -18Z", D, L) + p(fur(0, -15, 15, 9, 10, 1.25), c.body, c.line, 2.2) +
      `<circle cx="-7" cy="0" r="4.8" fill="#fbf7ee"/><circle cx="7" cy="0" r="4.8" fill="#fbf7ee"/>` + eyes(-7, 7, 0, 3.2) + l("M-3.6 10 L0 13 L3.6 10 M0 13 V16 M-5 17 Q-2 19 0 16 Q2 19 5 17", tint(c.body, 0.3), 1.6)); },

  // Goat — in profile with ridged horns sweeping back, hanging beard, sideways ear, short upturned tail, cloven feet
  goat: (c) => { const D = deepen(c.shade, 0.35), W = tint(c.body, 0.6); return floorShadow(56, 108, 42) +
    tail(p("M28 62 Q15 58 11 43 Q17 45 20 44 Q28 48 34 56Z", c.shade, c.line)) +
    p("M42 80 C49 86 50 89 49 93 L52 102 H61 L58 91 C60 87 58 84 57 80Z M66 80 L67 92 L64 102 H73.4 L76 92 L79 80Z", c.shade, c.line) + p("M52 101 H61 L63.6 108 H51Z M64.4 101 H73.6 L75 108 H62Z", HOOF, c.line, 2) +
    body(p("M22 67 C25 57 38 58 50 60 C60 60 66 53 70 44 L74 31 L92 40 C90 48 92 56 92 65 C92 73 90 79 89 84 L88.4 92 L89.4 102 H79 L78 92 L75 84 C64 89 56 88 47 83 C43 87 40 90 39.4 93 L40.4 102 H30 L29.4 92 C26 89 26 86 28 82 C22 77 21 72 22 67Z", c.body, c.line) +
      f("M74.6 82.6 C64 87.4 56.6 86.4 48.6 81.8 Q66 82 78 72Z", W) + f("M36 59.4 Q58 63 69 49.6 L73 54 L69 58 L69 63 L62 62 L58 68 L53 64 L46 68 L43 63 Q37 64 36 59.4Z", c.shade, 0.75) + l("M47 83 Q47 76 40 72 M80 60 l2 5 l3 -4 M84 69 l1.6 4 l2.4 -3", c.shade, 2.2) + p("M30 101 H40.2 L42.4 108.6 H28.4Z M79 101 H89.2 L91.4 108.6 H77.4Z", HOOF, c.line, 2) + l("M35.6 103 v5 M84.6 103 v5", "#8a7a6a", 1.4)) +
    head(84, 34, p("M-4 -9 Q-10 -28 -28 -25 Q-18 -19 -13 -6Z", tint(HORN, 0.1), HLINE, 2) + p("M3 -10 Q-1 -30 -21 -28 Q-9 -20 -7 -7Z", HORN, HLINE, 2) + l("M-14 -23 L-11.6 -26 M-9.6 -18.6 L-5.6 -21.6 M-7 -13 L-2 -15.6", HLINE, 1.5) +
      p("M8 16 Q8 28 12 33 Q17 26 17 15Z", D, c.line, 2.2) + p("M-12 4 Q-13 -11 2 -12 Q10 -11 14 -3 L24 6 Q28 12 23 15 Q15 18 6 15 Q-8 18 -12 4Z", c.body, c.line) + f("M16 0 L23 6.8 Q26 12 22.4 13.8 Q16 16 11 14 Q11 6 16 0Z", W) +
      p("M-5 -2 Q-18 -7 -24 2 Q-17 10 -5 5Z", c.shade, c.line, 2.2) + `<g class="blink"><circle cx="8" cy="-1.6" r="3.8" fill="#f3cf62" stroke="${INK}" stroke-width="1.3"/><rect x="5.6" y="-2.6" width="4.8" height="2.2" rx="1" fill="${INK}"/></g>` + l("M23 7.4 Q21.4 9 20.4 8 M22.6 13.6 Q17 13.6 14.6 10.6", INK, 1.6)); },

  // ── POULTRY ─────────────────────────────────────────────────────────────
  // Chicken — a plump hen in profile: high fanned tail, full breast, scalloped wing, red comb and wattle
  chicken: (c) => { const W = tint(c.body, 0.4), legs = "M50 92 V103 M68 92 V103", feet = "M41 107 L50 103 L60 107 M50 103 V108 M59 107 L68 103 L78 107 M68 103 V108"; return floorShadow(60, 108, 32) +
    l(legs, BLINE, 5.4) + l(legs, BEAK, 2.8) + l(feet, BLINE, 4.8) + l(feet, BEAK, 2.4) +
    tail(p("M38 72 C22 70 9 60 9 46 Q16 47 21 51 C14 41 14 29 20 22 C27 26 32 32 34 38 C35 29 40 22 47 20 C53 32 54 46 56 58Z", c.shade, c.line) + l("M16 52 Q28 60 38 64 M22 30 Q31 42 40 58 M45 28 Q45 42 48 56", c.line, 1.8, 0.7)) +
    body(p("M80 21 C92 20 96 30 94 39 C94 48 102 57 101 70 C99 88 82 98 63 97 C42 96 27 84 27 68 C29 58 40 60 48 59 C60 58 66 50 67 39 C68 29 71 22 80 21Z", c.body, c.line) + f("M99.6 66 Q100 88 66 95.6 Q50 95.6 41 89 Q70 90 86 76Z", W) +
      f("M68.4 38 Q66 50 56 58 L61 64 L67 60 L70 68 L76 63 L82 70 L87 63 L94 67 L99 60 Q93 49 93 40Z", tint(c.body, 0.24)) + l("M72 48 l-3 6 M79 50 v7 M87 49 l2 7", c.shade, 1.8) +
      p("M66 70 C74 78 70 90 54 91 C40 92 29 86 20 76 Q27 78 31 76 Q25 73 23 67 C38 71 50 62 66 70Z", c.shade, c.line, 2.2) + l("M34 79 Q44 84 54 81 M38 73 Q48 76 58 73 M46 87 Q56 87 62 82", c.line, 1.7, 0.7)) +
    `<g class="head-tilt">` + p("M70 25 Q63 18 67 11 Q71 11 73 14 Q73 6 79 6 Q82 8 83 12 Q87 7 91 10 Q92 14 90 17 Q95 16 95 20 Q93 26 87 27Z", RED, RLINE, 2) + p("M88 42 Q97 46 94 56 Q90 60 86 56 Q82 50 88 42Z", RED, RLINE, 1.8) + p("M91 29 L108 36 L92 42 Q88 36 91 29Z", BEAK, BLINE, 2) + l("M94 36 H104", BLINE, 1.5) + `<ellipse cx="77" cy="40" rx="2.8" ry="3.6" fill="${W}" stroke="${c.line}" stroke-width="1.4"/>` + one(c, 84, 32, 3.8) + `</g>`; },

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
  turkey: (c) => { const W = tint(c.body, 0.62), feather = (a) => `<g transform="rotate(${a} 60 76)">` + p("M55 70 Q46 30 50 16 Q60 5 70 16 Q74 30 65 70Z", c.body, c.line, 2.2) + f("M50 19 Q60 9 70 19 L70.6 25 Q60 15 49.6 25Z", W) + l("M50 32 Q60 23 70 32 M60 36 V56", c.shade, 2.8) + `</g>`, feet = "M50 94 V103 M70 94 V103 M41 107 L50 103 L59 107 M50 103 V108 M61 107 L70 103 L79 107 M70 103 V108"; return floorShadow(60, 108, 34) +
    tail(`<g transform="translate(11.4 14) scale(.81)">` + [-88, 88, -66, 66, -44, 44, -22, 22, 0].map(feather).join("") + `</g>`) +
    l(feet, BLINE, 5) + l(feet, BEAK, 2.6) +
    body(p("M60 48 C74 48 78 56 82 62 C92 70 90 84 82 92 C76 99 68 100 60 100 C52 100 44 99 38 92 C30 84 28 70 38 62 C42 56 46 48 60 48Z", c.body, c.line) + l("M46 72 q4.6 5 9.4 0 q4.6 5 9.4 0 q4.6 5 9.4 0 M50 81 q5 5 10 0 q5 5 10 0 M55 90 q5 5 10 0", W, 2, 0.85) +
      `<g>` + ["", ` transform="translate(120 0) scale(-1 1)"`].map((t) => `<g${t}>` + p("M39 62 C28 68 24 84 30 100 Q35 98 36 94 Q40 96 42 91 Q46 90 46 84 C49 74 46 64 39 62Z", c.shade, c.line, 2.2) + l("M31 82 Q38 83 45 80 M31 90 Q37 91 42 88", W, 2) + `</g>`).join("") + `</g>`) +
    head(60, 40, p("M-7 8 C-9 16 -13 20 -10 26 Q-7 30 -4 27 Q0 33 4 27 Q7 30 10 26 C13 20 9 16 7 8Z", RED, RLINE, 2) + l("M-6 20 h.1 M1 23 h.1 M6 19 h.1 M-1 17 h.1", "#f3a39c", 2.4) + p("M0 -17 C10 -17 14 -9 13 0 C12 9 7 13 0 13 C-7 13 -12 9 -13 0 C-14 -9 -10 -17 0 -17Z", "#8fb6cc", "#456b80", 2.2) + l("M-5 -13.6 h.1 M0 -14.6 h.1 M5 -13.6 h.1", "#456b80", 2, 0.6) +
      eyes(-6.6, 6.6, -4, 3.6) + p("M-5.4 2 Q0 -2.4 5.4 2 Q3 9.4 0 12 Q-3 9.4 -5.4 2Z", BEAK, BLINE, 1.8) + p("M-2 -1 Q1 -4 4 -1 Q7 5 6.4 13 Q5.4 18 2.8 16.4 Q1 14 2 8 Q1.4 3 -2 -1Z", RED, RLINE, 1.6)); },
};

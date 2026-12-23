// pets-art/sharksrays.js — BESPOKE hand-drawn SVG art for the SHARKS & RAYS batch of the NADO Pets roster.
// Each entry: slug -> (c) => "<svg inner markup string>" for <svg viewBox="0 0 120 120">. All aquatic => float:true.
// Coat: c.body (main fill), c.shade (darker accent, markings), c.line (outline). Sharks swim to the right, each with
// its own build and pose; the flat species (angel shark, guitarfish, sawfish, rays) are seen from above, facing up,
// and every ray is one disc in one path. Great white: sea.js; manta and hammerhead: reef.js; whale shark elsewhere.
import { INK, belly, tint, deepen, tube, ceye, mirror, eyeInk, lum } from "../pets-draw.js";

// outlined shape, plain shape, line
const P = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, l, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const dots = (pts, f, o = 1) => `<g fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}>${pts.map(([x, y, r = 2, ry = r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}"/>`).join("")}</g>`;
// a swimming body from the tail root `a` over the back to the snout `b` and home along the belly; `inner` returns from the
// tail root to the snout inside the body and bounds the pale underside. The outline stays open at the tail root, so
// a tail drawn before the body runs into it without a seam
const swimmer = (c, a, top, b, bottom, inner, marks = "", under = belly(c)) =>
  F(`M${a} ${top} ${bottom}Z`, c.body) + F(`M${b} ${bottom} ${inner}Z`, under) + marks + P(`M${a} ${top} ${bottom}`, "none", c.line);
// an eye on a pale ring, so it reads on the darkest coat
const look = (c, x, y, r = 4) => `<ellipse cx="${x}" cy="${y}" rx="${(r + 1.3).toFixed(1)}" ry="${(r * 1.15 + 1.3).toFixed(1)}" fill="${tint(c.body, 0.6)}"/>${ceye(x, y, r)}`;
// a row of n pointed teeth from (x1,y1) to (x2,y2), h long (negative h points up)
const teeth = (x1, y1, x2, y2, n, h, l) => { const X = (t) => (x1 + (x2 - x1) * t).toFixed(1), Y = (t) => (y1 + (y2 - y1) * t).toFixed(1);
  let d = `M${x1} ${y1}`; for (let i = 0; i < n; i++) d += ` L${X((i + 0.5) / n)} ${(+Y((i + 0.5) / n) + h).toFixed(1)} L${X((i + 1) / n)} ${Y((i + 1) / n)}`;
  return P(d + "Z", "#fff", l, 0.8); };
// three gill slits, the last one at (x,y), h high
const gills = (c, x, y, h = 13) => L([0, 5.5, 11].map((d) => `M${x - d} ${y} q-4 ${h / 2} -1 ${h}`).join(" "), c.line, 1.7);
// an asymmetric shark tail on the open tail root at (x,y): long upper lobe with a notch, short lower lobe
const tail = (c, x, y, s = 1, rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><g class="tail-wag">${
  P("M4 -6 C-4 -16 -11 -27 -22 -34 C-23 -29 -21 -26 -19 -24 C-16 -14 -13 -6 -12 0 C-13 8 -16 15 -20 21 C-10 20 -2 14 4 6Z", c.shade, c.line)}</g></g>`;
// the face every ray shares in kind, not in place: two eyes on top of the disc and a small smile
const face = (c, y, dx, r, w = 6) => `<g class="head-tilt">${look(c, 60 - dx, y, r)}${look(c, 60 + dx, y, r)}${L(`M${60 - w} ${y + 9} Q60 ${y + 9 + w} ${60 + w} ${y + 9}`, eyeInk(c), 2)}</g>`;

export const ART_SHARKSRAYS = {
  // Tiger Shark — long body with a broad square snout, rows of dark bars fading down the flank, toothy grin
  tigershark: (c) => `<g transform="translate(7 4) scale(.93)">
    ${tail(c, 25, 56, 0.95, -4)}
    ${P("M50 42 C50 31 46 22 40 15 C54 17 67 27 72 38Z", c.shade, c.line)}${P("M33 47 L30 38 L42 44Z", c.shade, c.line, 2)}${P("M38 74 L32 85 L49 80Z", c.shade, c.line, 2)}
    <g class="breathe">
      ${swimmer(c, "25 51", "C38 40 58 35 80 36 C98 36 110 40 113 48 C114 53 113 56 110 58", "110 58", "C108 72 98 84 78 86 C56 88 38 76 25 62", "C44 74 66 74 84 70 C94 68 104 63 110 58",
        F("M39 43 L45 41 C47 50 46 58 42 65 C42 57 41 50 39 43Z M50 39.5 L57 38 C59 48 58 60 53 70 C54 58 53 48 50 39.5Z M62 37 L69 36 C71 44 70 52 66 60 C67 51 66 44 62 37Z M31 47.5 L35 45 C37 51 36 57 33 61 C33 56 33 52 31 47.5Z", c.shade))}
      ${gills(c, 84, 53, 13)}
      ${P("M70 72 C68 86 58 98 45 103 C44 91 48 80 57 70Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${P("M110 58 C103 58 95 60 89 64 C90 72 95 77 100 74 C105 70 107 64 110 58Z", INK, c.line, 1.8)}${teeth(91, 63.5, 108, 58.7, 5, 4.6, c.line)}${look(c, 97, 48, 3.8)}${L("M109 46 l-2 2", c.line, 1.8)}</g></g>`,

  // Bull Shark — the bruiser: short thick barrel, very blunt snout, tiny eye, big triangular dorsal, stern brow
  bullshark: (c) => `
    ${tail(c, 26, 58, 0.9, 0)}
    ${P("M46 38 C48 28 50 18 54 9 C66 14 77 24 82 34Z", c.shade, c.line)}${P("M32 50 L30 40 L43 46Z", c.shade, c.line, 2)}${P("M36 78 L32 90 L50 86Z", c.shade, c.line, 2)}
    <g class="breathe">
      ${swimmer(c, "26 53", "C38 36 58 29 78 30 C100 30 113 42 113 55 C113 58 112 60 111 61", "111 61", "C110 78 96 93 72 93 C50 93 34 80 26 64", "C46 78 70 78 88 72 C98 69 106 65 111 61",
        F("M26 53 C38 36 58 29 78 30 C98 30 110 39 113 51 C94 44 60 46 26 59Z", c.shade, 0.55))}
      ${gills(c, 78, 52, 15)}
      ${P("M68 76 C68 90 60 102 46 107 C42 96 45 82 54 73Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 95, 49, 3.4)}${L("M90 42 L101 45", c.line, 2.4)}${L("M108 51 l-1 3", c.line, 1.8)}
      ${L("M111 62 C104 63 96 67 91 73", c.line, 2.2)}${teeth(94, 69.5, 107, 63.3, 4, 4, c.line)}</g>`,

  // Nurse Shark — sleepy bottom cruiser: round brow, two whisker barbels, two rounded dorsals set far back, long low tail
  nurseshark: (c) => `
    <g class="tail-wag">${P("M38 60 C28 52 18 43 7 38 C7 43 9 48 12 51 C11 57 14 63 19 67 C26 72 33 74 40 74Z", c.shade, c.line)}</g>
    ${P("M57 53 C55 43 51 36 45 32 C57 30 68 36 73 49Z", c.shade, c.line)}${P("M39 61 C38 53 35 47 30 44 C41 42 50 48 54 57Z", c.shade, c.line)}
    ${P("M88 80 C95 87 98 95 97 103 C86 102 78 95 76 85Z", deepen(c.shade, 0.2), c.line)}${P("M44 78 C40 85 41 92 46 96 C53 92 57 87 59 81Z", c.shade, c.line)}
    <g class="breathe">
      ${swimmer(c, "31 62", "C46 53 62 45 80 44 C99 43 112 52 114 65", "114 65", "C114 75 104 83 88 86 C66 89 44 84 31 72", "C54 82 78 82 94 76 C104 73 110 70 114 65",
        F("M31 62 C46 53 62 45 80 44 C94 43 105 48 110 55 C92 50 60 54 31 66Z", c.shade, 0.45) + dots([[58, 65, 2.6, 2], [68, 58, 2.4, 1.8], [49, 69, 2, 1.6], [65, 72, 2.2, 1.7], [48, 60, 1.8, 1.4]], c.shade, 0.8))}
      ${gills(c, 84, 60, 13)}
      ${P("M80 78 C80 91 71 102 54 107 C48 97 53 84 64 76Z", c.shade, c.line)}${L("M70 84 C69 91 65 97 59 101", c.line, 1.4, 0.5)}
    </g>
    <g class="head-tilt">${look(c, 97, 59, 4)}${F("M91 58 C92 51 102 51 103.4 58Z", c.shade)}${L("M90.6 58 L103.6 58", c.line, 2)}${L("M110.4 71 Q104 77 96 74", c.line, 2.2)}
      ${L("M112 67.6 C113.4 72 113 77 110.6 81 M106.4 68.6 C107.6 74 106.6 80 103.6 84.4", c.line, 3.4)}${L("M112 67.6 C113.4 72 113 77 110.6 81 M106.4 68.6 C107.6 74 106.6 80 103.6 84.4", tint(c.body, 0.35), 1.2)}${dots([[108.6, 63.4, 1.3]], c.line)}</g>`,

  // Reef Shark — sleek climber on a rising course: dusky trailing tail edge, round snout, relaxed smile
  reefshark: (c) => { const dk = deepen(c.shade, 0.35); return `<g transform="translate(7.6 2) scale(.94) rotate(-16 60 60)">
    <g class="tail-wag">${P("M31 56 C24 46 16 35 7 30 C8 38 12 48 14 58 C13 68 11 78 8 86 C19 82 27 72 32 65Z", c.shade, c.line)}${F("M8.5 32.5 C10 39 13.5 48 15 58 C14 68 12 77 10 83 C15 78 19 68 20 58 C18 48 14 39 8.5 32.5Z", dk)}</g>
    ${P("M52 44 C52 34 48 26 42 19 C56 21 69 31 75 42Z", c.shade, c.line)}${P("M36 72 L32 83 L49 79Z", c.shade, c.line, 2)}
    <g class="breathe">
      ${swimmer(c, "28 56", "C42 45 60 39 78 40 C98 41 111 50 112 60", "112 60", "C109 72 96 80 78 81 C56 82 40 74 28 65", "C48 74 72 73 88 69 C98 67 106 64 112 60",
        F("M38 62 C54 56 70 55 82 58 C70 60 54 62 38 66Z", tint(c.body, 0.55), 0.8))}
      ${gills(c, 84, 53, 12)}
      ${P("M70 70 C70 84 62 97 49 103 C46 91 48 79 56 69Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 97, 54, 4)}${L("M110 65 Q103 71 95 69", c.line, 2)}</g></g>`; },

  // Blacktip Shark — turning downward, every fin and the snout dipped in black, white flash along the side
  blacktipshark: (c) => { const bk = "#23262d"; return `<g transform="rotate(12 60 60)">
    <g transform="translate(26 56)"><g class="tail-wag">${P("M4 -6 C-3 -15 -9 -25 -18 -32 C-19 -27 -18 -24 -16 -22 C-13 -13 -11 -6 -10 0 C-11 8 -13 14 -17 20 C-8 19 -1 14 4 6Z", c.shade, c.line)}${F("M-17 -30 C-12 -26 -9 -21 -6 -16 L-13 -16 C-14 -20 -16 -22 -17 -24Z M-15 18.5 C-12 15 -11 12 -10 8 L-3 12 C-7 16 -11 18 -15 18.5Z", bk)}</g></g>
    ${P("M50 42 C51 30 48 20 43 11 C58 15 71 27 77 39Z", c.shade, c.line)}${F("M45 13 C56 16 64 23 69.5 30 L51.5 31 C51 24 49 18 45 13Z", bk)}${P("M34 74 L30 85 L48 80Z", bk, c.line, 2)}
    <g class="breathe">
      ${swimmer(c, "26 51", "C40 42 60 36 78 37 C96 38 107 47 113 57", "113 57", "C109 71 96 81 76 82 C54 83 38 74 26 61", "C46 74 70 74 86 69 C98 66 106 62 113 57",
        F("M34 58 C52 58 66 62 80 60 C70 68 50 69 34 58Z", "#fff", 0.75))}
      ${gills(c, 83, 50, 13)}
      ${P("M71 70 C71 84 62 98 48 104 C45 92 48 79 57 69Z", c.shade, c.line)}${F("M49.5 102.5 C47 97 47 93 48 88.5 L66 90 C62 96 56 100 49.5 102.5Z", bk)}
    </g>
    <g class="head-tilt">${look(c, 96, 52, 4)}${P("M110 62.5 C104 63 96 64 91 66 C93 72 99 73 103 70 C107 67 109 65 110 62.5Z", INK, c.line, 1.6)}${teeth(93, 65.8, 108, 62.9, 5, 3.6, c.line)}</g></g>`; },

  // Mako Shark — built for speed: spear-pointed snout, big black eye, upright crescent tail, snaggle teeth
  makoshark: (c) => `<g transform="translate(4.6 3) scale(.95) rotate(-8 60 60)">
    <g class="tail-wag">${P("M25 56 C20 42 15 30 8 23 C9 36 13 48 13 60 C13 72 10 84 8 97 C16 90 21 77 26 65Z", c.shade, c.line)}</g>
    ${P("M50 45 C50 34 47 25 43 17 C56 21 67 31 72 43Z", c.shade, c.line)}${P("M30 53 L28 46 L38 50Z", c.shade, c.line, 1.8)}${P("M34 70 L30 78 L43 75Z", c.shade, c.line, 1.8)}
    <g class="breathe">
      ${swimmer(c, "22 57", "C38 47 56 41 74 41 C92 42 106 51 114 58", "114 58", "C108 64 104 67 100 71 C92 79 78 81 66 80 C46 79 32 72 22 65", "C44 69 66 68 84 66 C96 64 106 61 114 58",
        F("M22 57 C38 47 56 41 74 41 C92 42 106 51 114 58 C90 53 54 53 22 60Z", c.shade, 0.7), "#fff")}
      ${gills(c, 80, 53, 14)}
      ${P("M66 71 C62 84 50 95 36 99 C38 87 44 76 53 68Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${P("M107 62 C100 61 93 62 87 65 C89 72 95 75 99 71 C103 67 105 65 107 62Z", INK, c.line, 1.6)}${teeth(89, 64.5, 105, 61.8, 5, 4.5, c.line)}${look(c, 94, 53, 4.4)}</g></g>`,

  // Thresher Shark — tail as long as the shark itself, sweeping up and over its back like a whip; round startled eye
  threshershark: (c) => `
    <g class="tail-wag">${P("M32 76 C18 70 8 54 11 36 C14 18 32 7 54 9 C74 11 90 18 104 28 C88 25 72 21 56 21 C38 21 27 30 26 43 C25 54 32 62 42 66Z", c.shade, c.line)}${P("M34 76 C26 80 20 87 18 95 C28 95 37 91 43 84Z", c.shade, c.line)}</g>
    ${P("M60 54 C60 46 58 40 54 34 C66 37 75 44 79 53Z", c.shade, c.line)}${P("M46 86 L43 95 L56 91Z", c.shade, c.line, 1.8)}
    <g class="breathe">
      ${swimmer(c, "38 65", "C50 55 66 49 82 50 C100 51 111 61 112 71", "112 71", "C108 84 95 92 79 92 C62 92 46 86 36 77", "C54 84 74 84 90 80 C100 78 107 75 112 71")}
      ${gills(c, 87, 64, 12)}
      ${P("M76 82 C74 94 62 104 46 107 C48 96 54 86 64 79Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 99, 65, 4.6)}${L("M110 76 Q104 80 98 78", c.line, 1.9)}</g>`,

  // Wobbegong — carpet shark lying low: flat wide head with a fringe of branching tassels, mottled saddles and rings
  wobbegong: (c) => { const W = tint(c.body, 0.5), T = "M110 72 q4 4 3 9 m-1 -5 l-4 3 M105 78 q4 5 2 11 m-0.4 -6 l-5 3 M98 82 q3 6 0 12 m0.6 -6 l-5 2 M90 85 q2 5 -2 10 m1.4 -5 l-5 0 M82 86 q1 4 -3 8"; return `
    <g class="tail-wag">${P("M36 64 C27 54 17 46 6 44 C5 50 8 55 12 58 C11 65 15 72 21 76 C27 81 35 82 41 79Z", c.shade, c.line)}</g>
    ${P("M43 60 C41 50 37 45 32 42 C43 40 52 46 56 56Z", c.shade, c.line)}${P("M60 53 C59 43 55 37 49 34 C62 32 72 39 76 50Z", c.shade, c.line)}
    ${L(T, c.line, 5)}${L(T, W, 2.2)}
    <g class="breathe">
      ${swimmer(c, "31 66", "C46 55 64 47 83 47 C102 47 114 57 114 68 C114 72 112 75 109 77", "109 77", "C98 88 80 91 64 90 C48 88 38 84 31 77", "C54 86 86 88 109 77",
        F("M41 60 C45 62 47 57 53 54 C54 62 58 66 53 72 C51 77 53 80 49 85 L38 81 C43 74 37 68 41 60Z M62 50.6 C68 52 72 50 78 47 C77 55 83 60 78 67 C75 72 78 76 73 81 C68 77 63 79 60 76 C65 69 59 60 62 50.6Z", c.shade)
        + dots([[46, 66, 1.8], [51, 60, 1.6], [47, 75, 1.8], [67, 57, 2], [73, 62, 1.8], [66, 68, 1.8], [72, 73, 1.6], [57, 69, 1.4], [85, 56, 1.8], [86, 70, 1.5], [34, 70, 1.3]], W))}
      ${P("M78 80 C82 92 76 102 64 107 C52 103 49 92 55 82 C62 77 71 76 78 80Z", c.shade, c.line)}${dots([[63, 88, 1.8], [70, 92, 1.8], [62, 97, 1.8]], W)}
    </g>
    <g class="head-tilt">${look(c, 97, 58.5, 3.8)}${L("M91.6 52.6 q5 -2.4 10.4 1", c.line, 2.2)}${L("M112 71 C104 79 94 80.6 84 77", c.line, 2.4)}${dots([[108.4, 63, 1.3], [105.6, 67.4, 1.3]], c.line)}</g>`; },

  // Angel Shark — seen from above: flat body with broad angel-wing fins, a second smaller pair, slim shark tail
  angelshark: (c) => { const d = "M60 11 C75 10 88 17 88.6 29 C88.6 35 86 39 82 42 C96 43 108 55 113 75 C103 78 91 75 82 69 C80 72 78.6 74 78 77 C88 79 94 86 95 95 C86 97 76 94 70 87 L65 104 L60 104 L55 104 L50 87 C44 94 34 97 25 95 C26 86 32 79 42 77 C41.4 74 40 72 38 69 C29 75 17 78 7 75 C12 55 24 43 38 42 C34 39 31.4 35 31.4 29 C32 17 45 10 60 11Z"; return `
    <g class="tail-wag">${P("M55 98 C53 105 47 109 40 113 C49 115 56 114 60 110 C64 114 71 115 80 113 C73 109 67 105 65 98Z", c.shade, c.line)}</g>
    <g class="breathe">${F(d, c.body)}${F("M48 46 C54 60 54 82 57 103 L63 103 C66 82 66 60 72 46 C66 51 54 51 48 46Z", tint(c.body, 0.3))}
      ${F("M7 75 C17 78 29 75 38 69 C30 68 20 68 9 68Z M113 75 C103 78 91 75 82 69 C90 68 100 68 111 68Z", c.shade)}
      ${dots([[28, 56, 3.2], [92, 56, 3.2], [38, 52, 2.2], [82, 52, 2.2], [19, 63, 2.2], [101, 63, 2.2], [36, 62, 2], [84, 62, 2], [34, 87, 2.2], [86, 87, 2.2], [44, 84, 1.8], [76, 84, 1.8], [47, 68, 2], [73, 68, 2], [36, 25, 1.7], [84, 25, 1.7]], c.shade)}
      ${P(d, "none", c.line)}${P("M56.6 80 L60 71 L63.4 80Z", c.shade, c.line, 1.8)}${P("M57.2 95 L60 87 L62.8 95Z", c.shade, c.line, 1.8)}${L("M38 42 C43 46 45 52 44 58 M82 42 C77 46 75 52 76 58", c.line, 1.8)}</g>
    ${face(c, 27, 13, 4.4, 8)}`; },

  // Sawfish — seen from above, nose up: a long toothed blade on a flat head, wing fins, two dorsals and a shark tail
  sawfish: (c) => { const n = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const y = 11 + i * 4.4, w = 3.4 + i * 0.32; return `M${(60 - w).toFixed(1)} ${(y - 1.4).toFixed(1)} l-6.4 1 l6.4 2.2 M${(60 + w).toFixed(1)} ${(y - 1.4).toFixed(1)} l6.4 1 l-6.4 2.2`; }).join(" ");
    const d = "M60 46 C67 46 72 49 75 54 C78 59 81 62 86 64 C99 67 107 75 111 87 C101 90 89 88 80 83 C78 86 76 88 74 90 C81 92 85 96 86 101 C79 102 72 101 67 97 L64 107 L60 107 L56 107 L53 97 C48 101 41 102 34 101 C35 96 39 92 46 90 C44 88 42 86 40 83 C31 88 19 90 9 87 C13 75 21 67 34 64 C39 62 42 59 45 54 C48 49 53 46 60 46Z"; return `
    <g class="tail-wag">${P("M56 101 C52 106 46 109 39 113 C47 115.4 56 114.6 60 111 C64 114.6 73 115.4 81 113 C74 109 68 106 64 101Z", c.shade, c.line)}</g>
    ${P(n, "#fff", c.line, 1.3)}${P("M53.4 50 L56.4 10 C56.6 4.6 63.4 4.6 63.6 10 L66.6 50Z", tint(c.body, 0.4), c.line, 2.2)}${L("M60 12 L60 42", c.line, 1.3, 0.5)}
    <g class="breathe">${F(d, c.body)}${F("M51 72 C56 80 56 94 58 106 L62 106 C64 94 64 80 69 72 C63 75 57 75 51 72Z", c.shade, 0.6)}${F("M9 87 C19 90 31 88 40 83 C32 81 22 80 12 80Z M111 87 C101 90 89 88 80 83 C88 81 98 80 108 80Z", c.shade)}${dots([[29, 74, 2.4], [91, 74, 2.4], [38, 70, 1.8], [82, 70, 1.8]], c.shade)}${P(d, "none", c.line)}
      ${P("M56.5 89 L60 80 L63.5 89Z", c.shade, c.line, 1.8)}${P("M57.4 101 L60 94 L62.6 101Z", c.shade, c.line, 1.8)}</g>
    ${face(c, 58, 9.4, 4.2, 5)}`; },

  // Guitarfish — seen from above: spade-shaped head and disc like the body of a guitar, tapering to a long finned tail
  guitarfish: (c) => { const d = "M60 8 C65 14 74 24 82 34 C91 44 96 54 92 64 C88 71 80 73 74 73 C80 75 84 79 84 85 C78 88 71 86 67 82 L64 104 L56 104 L53 82 C49 86 42 88 36 85 C36 79 40 75 46 73 C40 73 32 71 28 64 C24 54 29 44 38 34 C46 24 55 14 60 8Z"; return `
    <g class="tail-wag">${P("M56 98 C53 104 47 107 42 111 C50 113 57 112 60 109 C63 112 70 113 78 111 C73 107 67 104 64 98Z", c.shade, c.line)}</g>
    <g class="breathe">${F(d, c.body)}${F("M60 13 C64 19 68 24 71 29 C66 33 54 33 49 29 C52 24 56 19 60 13Z", tint(c.body, 0.5))}
      ${dots([[37, 52, 2.8], [83, 52, 2.8], [44, 62, 2.4], [76, 62, 2.4], [35, 62, 1.8], [85, 62, 1.8], [52, 57, 2], [68, 57, 2], [60, 60, 1.6], [60, 66, 1.6], [60, 72, 1.6]], c.shade)}
      ${P(d, "none", c.line)}${P("M56.5 86 L60 76 L63.5 86Z", c.shade, c.line, 1.8)}${P("M57 99 L60 90 L63 99Z", c.shade, c.line, 1.8)}</g>
    ${face(c, 40, 11, 4.4, 5)}`; },

  // Eagle Ray — flying: long swept pointed wings, domed head with a duckbill snout, pale rings on a dark back, whip tail
  eagleray: (c) => { const d = "M60 7 C66 7 69 10 69 15 C71 18 71.5 21 72 24 C74 30 78 34 84 37 C96 42 107 50 113 62 C101 62 90 66 82 74 C76 80 70 85 60 85 C50 85 44 80 38 74 C30 66 19 62 7 62 C13 50 24 42 36 37 C42 34 46 30 48 24 C48.5 21 49 18 51 15 C51 10 54 7 60 7Z", back = lum(c.body) > 0.75 ? c.shade : tint(c.body, 0.65); return `
    <g class="tail-wag">${tube("M60 82 C60 94 52 98 54 104 C57 111 72 109 84 104", c.shade, c.line, 3)}</g>
    ${P("M50 80 C46 86 47 93 52 95 C57 93 59 88 59 83Z", c.shade, c.line, 2)}${P("M70 80 C74 86 73 93 68 95 C63 93 61 88 61 83Z", c.shade, c.line, 2)}
    <g class="breathe">${P(d, c.body, c.line)}${F("M52.5 14.5 C53 10 56 8.4 60 8.4 C64 8.4 67 10 67.5 14.5 C63 17 57 17 52.5 14.5Z", tint(c.body, 0.45))}
      <g fill="none" stroke="${back}" stroke-width="2">${[[36, 49, 3], [84, 49, 3], [47, 57, 3], [73, 57, 3], [60, 62, 3], [26, 56, 2.4], [94, 56, 2.4], [52, 71, 2.6], [68, 71, 2.6], [40, 64, 2.2], [80, 64, 2.2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}</g></g>
    ${face(c, 31, 11, 4.6, 5)}`; },

  // Cownose Ray — head split into two soft lobes like a calf's nose, long tapered wings, plain back, thin straight tail
  cownoseray: (c) => { const d = "M60 21 C63 14 74 12 78 20 C80 25 79 29 80 32 C94 34 108 42 113 56 C104 58 96 62 89 69 C82 77 73 82 60 82 C47 82 38 77 31 69 C24 62 16 58 7 56 C12 42 26 34 40 32 C41 29 40 25 42 20 C46 12 57 14 60 21Z"; return `
    <g class="tail-wag">${tube("M60 80 C60 92 66 98 63 111", c.shade, c.line, 2.6)}</g>
    ${P("M47 78 C41 85 41 93 46 97 C53 95 58 88 58 81Z", c.shade, c.line, 2)}${P("M73 78 C79 85 79 93 74 97 C67 95 62 88 62 81Z", c.shade, c.line, 2)}
    <g class="breathe">${F(d, c.body)}${F("M7 56 C16 58 24 62 31 69 C38 77 47 82 60 82 C73 82 82 77 89 69 C96 62 104 58 113 56 C100 55 91 60 84 66 C77 72 70 75 60 75 C50 75 43 72 36 66 C29 60 20 55 7 56Z", c.shade)}
      ${F("M46 19 C49 16 54 17 56 21 C52 21 48 24 46 28 C44 25 44 22 46 19Z M66 20 C69 16 74 17 75 21 C72 21 69 23 67 26 C65 24 65 22 66 20Z", "#fff", 0.45)}${P(d, "none", c.line)}${L("M60 21 L60 27", c.line, 2.2)}</g>
    ${face(c, 39, 14, 4.6, 6)}`; },

  // Spotted Ray — kite-shaped disc with a short nose tip, big dark spots all over, stout thorny tail
  spottedray: (c) => { const d = "M60 10 C63 16 67 20 73 24 C88 31 101 42 111 53 C102 66 92 75 80 81 C74 84 67 85 60 85 C53 85 46 84 40 81 C28 75 18 66 9 53 C19 42 32 31 47 24 C53 20 57 16 60 10Z"; return `
    <g class="tail-wag">${P("M55 80 C55 92 57 102 60 112 C63 102 65 92 65 80Z", c.shade, c.line)}${L("M60 90 l0 2.5 M60 96 l0 2.5 M60 102 l0 2", c.line, 2.4)}</g>
    ${P("M42 78 C36 84 36 92 41 97 C49 96 55 90 56 82Z", c.shade, c.line)}${P("M78 78 C84 84 84 92 79 97 C71 96 65 90 64 82Z", c.shade, c.line)}
    <g class="breathe">${P(d, c.body, c.line)}
      ${dots([[27, 50, 4], [93, 50, 4], [38, 42, 3], [82, 42, 3], [37, 62, 4], [83, 62, 4], [49, 70, 3.6], [71, 70, 3.6], [20, 55, 2.2], [100, 55, 2.2], [28, 62, 2.2], [92, 62, 2.2], [46, 56, 2.6], [74, 56, 2.6], [41, 73, 2.4], [79, 73, 2.4]], c.shade)}
      ${L("M60 58 l0 2.5 M60 65 l0 2.5 M60 72 l0 2.5 M60 79 l0 2.5", c.line, 2.6)}</g>
    ${face(c, 36, 11.5, 4.8, 5.5)}`; },

  // Torpedo Ray — big round pancake with a straight front edge, marbled back, short stout tail with a paddle fin
  torpedoray: (c) => `
    <g class="tail-wag">${P("M50 80 C51 90 53 95 54 98 C48 101 44 106 43 112 C54 113 66 113 77 112 C76 106 72 101 66 98 C67 95 69 90 70 80Z", c.shade, c.line)}${P("M56 97 C56 90 58 87 60 85 C62 87 64 90 64 97Z", c.body, c.line, 1.8)}</g>
    ${P("M36 76 C30 84 32 93 40 96 C48 94 53 88 54 82Z", c.shade, c.line)}${P("M84 76 C90 84 88 93 80 96 C72 94 67 88 66 82Z", c.shade, c.line)}
    <g class="breathe">${P("M38 13 C46 10 74 10 82 13 C101 19 111 33 110 50 C109 72 88 87 60 87 C32 87 11 72 10 50 C9 33 19 19 38 13Z", c.body, c.line)}
      ${F("M22 34 C27 28 34 30 33 37 C32 43 27 44 25 49 C22 54 16 50 17 44 C18 40 20 37 22 34Z M98 34 C93 28 86 30 87 37 C88 43 93 44 95 49 C98 54 104 50 103 44 C102 40 100 37 98 34Z M33 62 C37 56 45 57 46 63 C47 69 53 69 53 75 C52 80 44 79 39 75 C34 72 31 67 33 62Z M87 62 C83 56 75 57 74 63 C73 69 67 69 67 75 C68 80 76 79 81 75 C86 72 89 67 87 62Z", c.shade)}</g>
    ${face(c, 34, 14, 5, 7)}`,

  // Electric Ray — disc of a coin with glowing charge organs in both wings, sparks jumping off the rim, fan tail
  electricray: (c) => { const SP = "#ffe45c", bolt = (x, y, s) => P(`M${x} ${y} l${-5 * s} 9 l${4.5 * s} 0 l${-3.5 * s} 9 l${9.5 * s} -12 l${-4.5 * s} 0 l${4 * s} -6Z`, SP, c.line, 1.8); return `
    ${L("M16 26 l5 3 l-1 -7 l6 5 M104 26 l-5 3 l1 -7 l-6 5 M7 70 l6 -1 l-3 6 l7 -2 M113 70 l-6 -1 l3 6 l-7 -2", SP, 2.4)}
    <g class="tail-wag">${P("M54 84 C54 92 50 98 42 104 C50 111 70 111 78 104 C70 98 66 92 66 84Z", c.shade, c.line)}${L("M56 98 L53 106 M64 98 L67 106 M60 98 L60 108", c.line, 1.5, 0.6)}</g>
    <g class="breathe"><circle cx="60" cy="53" r="39" fill="${c.body}"/>${F("M26 72 C42 88 78 88 94 72 C86 86 74 92 60 92 C46 92 34 86 26 72Z", c.shade, 0.6)}
      <ellipse cx="36" cy="60" rx="10" ry="16" fill="${c.shade}"/><ellipse cx="84" cy="60" rx="10" ry="16" fill="${c.shade}"/>${bolt(37, 50, 1)}${bolt(83, 50, -1)}
      <circle cx="60" cy="53" r="39" fill="none" stroke="${c.line}" stroke-width="2.4"/>${L("M60 70 L60 82", c.line, 1.6, 0.5)}</g>
    ${face(c, 34, 12, 5.2, 6)}`; },

  // Bat Ray — bat-wing outline with scalloped trailing edge, stout raised head, long whip tail in a loose S
  batray: (c) => { const d = "M60 12 C70 12 76 18 77 27 C77.6 32 80 34 84 33 C94 31 104 26 113 20 C115 36 112 51 105 65 C100 59 93 60 89 68 C84 66 79 70 76 79 C71 84 66 86 60 86 C54 86 49 84 44 79 C41 70 36 66 31 68 C27 60 20 59 15 65 C8 51 5 36 7 20 C16 26 26 31 36 33 C40 34 42.4 32 43 27 C44 18 50 12 60 12Z"; return `
    <g class="tail-wag">${tube("M60 82 C56 93 70 96 66 104 C61 111 48 107 36 110", c.shade, c.line, 3)}${L("M62.6 91 L70 88", c.line, 2.4)}</g>
    ${P("M47 80 C41 86 42 94 48 97 C55 95 58 90 58 84Z", c.shade, c.line, 2)}${P("M73 80 C79 86 78 94 72 97 C65 95 62 90 62 84Z", c.shade, c.line, 2)}
    <g class="breathe">${F(d, c.body)}${F("M7 20 C5 36 8 51 15 65 C20 59 27 60 31 68 C36 66 41 70 44 79 C44 62 38 48 26 41 C17 36 11 29 7 20Z M113 20 C115 36 112 51 105 65 C100 59 93 60 89 68 C84 66 79 70 76 79 C76 62 82 48 94 41 C103 36 109 29 113 20Z", c.shade)}
      ${L("M36 41 C24 45 18 54 15.6 63 M39 45 C34 51 31.6 59 31 66 M81 45 C86 51 88.4 59 89 66 M84 41 C96 45 102 54 104.4 63", c.line, 1.8, 0.7)}${L("M52 56 q8 6 16 0 M54 65 q6 5 12 0", c.shade, 2.6)}${L("M53 17 Q58 14.6 63 16", tint(c.body, 0.5), 2.6)}
      ${P(d, "none", c.line)}</g>
    ${face(c, 32, 11.5, 5, 6)}`; },

  // Devil Ray — two curled horns in front of a wide mouth, crescent wings swept back to fine tips, white collar mark
  devilray: (c) => { const horn = P("M44 34 C36 28 34 16 40 8 C44 9 45 12 44 15 C44 20 49 24 54 27Z", c.shade, c.line), d = "M60 26 C68 26 75 28 80 33 C94 37 108 50 112 72 C102 64 92 64 84 70 C78 76 70 80 60 80 C50 80 42 76 36 70 C28 64 18 64 8 72 C12 50 26 37 40 33 C45 28 52 26 60 26Z"; return `
    <g class="tail-wag">${tube("M60 78 C61 90 58 100 60 112", c.shade, c.line, 2.4)}</g>
    ${horn}${mirror(horn)}${P("M50 76 C46 82 47 88 51 90 C56 88 58 84 58 79Z", c.shade, c.line, 2)}${P("M70 76 C74 82 73 88 69 90 C64 88 62 84 62 79Z", c.shade, c.line, 2)}
    <g class="breathe">${F(d, c.body)}${F("M28 48 C38 50 46 56 52 60 C44 62 34 60 24 58 C25 54 26 51 28 48Z M92 48 C82 50 74 56 68 60 C76 62 86 60 96 58 C95 54 94 51 92 48Z", tint(c.body, 0.7))}${F("M54 66 C58 68 62 68 66 66 L63 78 L57 78Z", c.shade)}${P(d, "none", c.line)}</g>
    <g class="head-tilt">${look(c, 44, 41, 4.8)}${look(c, 76, 41, 4.8)}${P("M50 36 C54 33 66 33 70 36 C69 46 51 46 50 36Z", INK, c.line, 2)}${F("M54 41.5 C57 39.5 63 39.5 66 41.5 C63 44 57 44 54 41.5Z", "#e8798a")}</g>`; },

  // Blue Shark — the slender one: long tapering snout, very long wing-like pectorals, large eye, deep back, white belly
  blueshark: (c) => `<g transform="translate(7.4 4) scale(.92)">
    ${tail(c, 22, 50, 0.85, -6)}
    ${P("M48 46 C48 36 44 28 38 21 C51 23 62 32 68 44Z", c.shade, c.line)}${P("M28 47 L25 40 L36 45Z", c.shade, c.line, 1.8)}${P("M36 60 L29 73 L48 68Z", c.shade, c.line, 1.8)}
    <g class="breathe">
      ${swimmer(c, "22 46", "C38 45 56 41 76 42 C94 43 106 50 114 58", "114 58", "C106 68 92 74 74 74 C52 74 36 66 22 54", "C42 64 62 66 80 65 C94 64 106 61 114 58",
        F("M22 46 C38 45 56 41 76 42 C94 43 106 50 114 58 C92 51 56 51 22 50Z", c.shade, 0.75), "#fff")}
      ${gills(c, 78, 52, 11)}
      ${P("M72 64 C74 82 64 100 45 110 C42 92 46 76 57 63Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 92, 54, 4.2)}${L("M107 63 Q99 68 91 65", c.line, 2)}</g></g>`,

  // Leopard Shark — slim and easygoing: dark hollow saddles over the back with round spots between them, small mouth
  leopardshark: (c) => { const E = tint(c.body, 0.25), sad = (x, y, w, h) => P(`M${x} ${y} C${x + 1} ${y + h} ${x + w - 1} ${y + h} ${x + w} ${y - 1}Z`, E, c.shade, 3); return `<g transform="rotate(8 60 60)">
    <g class="tail-wag">${P("M30 54 C22 46 14 38 6 35 C6 41 9 44 12 46 C12 53 13 58 15 63 C21 66 28 66 33 64Z", c.shade, c.line)}</g>
    ${P("M56 42 C55 32 51 25 46 20 C58 21 69 30 73 41Z", c.shade, c.line)}${P("M36 49 C35 41 32 36 28 32 C39 32 47 38 50 46Z", c.shade, c.line)}${P("M38 70 C36 78 38 83 42 86 C48 82 52 77 54 73Z", c.shade, c.line, 2)}
    <g class="breathe">
      ${swimmer(c, "26 53", "C40 45 62 38 82 40 C100 42 111 52 113 62", "113 62", "C109 73 95 79 78 79 C56 79 38 72 26 63", "C46 72 70 73 88 70 C98 68 106 66 113 62",
        sad(36, 49, 9, 12) + sad(51, 44, 12, 15) + sad(68, 42.5, 12, 12) + dots([[33, 60, 1.8], [48, 61, 2.4], [66, 58, 2.4], [58, 65, 2], [76, 62, 2.2], [40, 65, 1.8], [87, 47, 2]], c.shade))}
      ${L("M88 55 q-3 6 0 12 M83 56 q-3 5 0 11", c.line, 1.7)}
      ${P("M76 71 C78 84 70 97 56 102 C51 91 54 79 62 70Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 98, 55, 4)}${L("M111 67 Q105 72 98 70", c.line, 2)}</g></g>`; },
};

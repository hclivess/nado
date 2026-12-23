// pets-art/snakes2.js — hand-drawn SVG art for the SNAKES2 batch, viewBox 0 0 120 120.
// Bodies are ropes and heads are shared with ./reptiles.js (see the tools there); every snake has its own pose, build and pattern.
// c.body / c.shade / c.line carry the coat; fixed colours are only for eyes, tongues, mouths and a species' own marks.
import { floorShadow, belly, tint } from "../pets-draw.js";
import { GOLD, xy, spine, rope, each, band, spot, crest, reye, put, skin, pen, tongue, head, face, bough, dots, pet } from "./reptiles.js";

export const ART_SNAKES2 = {
  // ── Boomslang — slim tree snake reaching out from a branch, short egg-shaped head with one enormous eye, dark-edged scales in rows
  boomslang: (c) => {
    const P = [[14, 106, 1.2], [24, 98, 2.8], [22, 82, 4.4], [16, 66, 5.8], [26, 54, 6.8], [40, 62, 7.2], [50, 78, 7.4], [64, 80, 7.4], [68, 64, 7.2], [64, 44, 7], [72, 32, 6.6], [82, 30, 6.4]];
    const [tail, body] = rope(c, P, { cuts: [2.8], under: [.45, 1, belly(c)], marks: [[3, (S) => dots(S, [3.4, 4, 4.6, 5.2, 5.8, 6.4, 7, 7.6, 8.2, 8.8, 9.4, 10], -.45, c.shade, 3.2) + dots(S, [3.7, 4.3, 4.9, 5.5, 6.1, 6.7, 7.3, 7.9, 8.5, 9.1, 9.7], .1, c.shade, 3.2)]] });
    return pet(`
    <g class="breathe">
      <g class="tail-wag">${tail}</g>
      ${bough("M10 72Q50 64 108 74", 7)}<path d="M92 72Q98 60 108 60Q106 72 92 72ZM30 70Q26 82 34 90Q40 80 30 70Z" fill="#6f9a4e" stroke="#3f5a35" stroke-width="2"/>
      ${body}
      <g class="head-tilt">${tongue(107, 33, 5, 2)}${skin("M80 23Q88 15 97 18Q107 23 108.4 32Q107 38 98 39Q88 40 80 36.6", c.body, c.line)}<path d="M82 36.6Q92 40 100 38Q107 37 108 33Q98 36.4 86 33Z" fill="${belly(c)}"/>${pen("M108 32Q99 36.6 89 33", c.line, 1.8)}<circle cx="104.6" cy="27.6" r="1" fill="${c.line}"/>${reye(95, 26.4, 6, "#9ac24a", .66)}</g>
    </g>`, "translate(3.1 9.2) scale(0.94)");
  },

  // ── Copperhead — neat flat coil seen from above, hourglass bands narrow on the spine and wide at the sides, broad plain head in the middle
  copperhead: (c) => {
    const glass = (S, u) => { const w = .34, g = .13, p = (du, o) => xy(S.at(u + du).off(o)); return `<path d="M${p(-w, -.97)}L${p(-g, 0)}L${p(-w, .97)}L${p(w, .97)}L${p(g, 0)}L${p(w, -.97)}Z" fill="${c.shade}" stroke="${c.line}" stroke-width="1.3"/>`; };
    const P = [[112, 44, 1.6], [109, 60, 4], [104, 78, 6.6], [88, 94, 9], [62, 100, 10], [32, 92, 10.4], [18, 68, 10.6], [28, 40, 10.6], [56, 27, 10.6], [80, 38, 10], [82, 60, 8.6], [66, 66, 6]];
    return pet(`
    ${floorShadow(60, 106, 46)}
    <g class="breathe">
      ${rope(c, P, { marks: each([1.3, 2.2, 3.1, 4, 4.9, 5.8, 6.7, 7.6, 8.5, 9.4, 10.2], glass) }).join("")}
      ${face(c, 56, 62, "viper", { s: 1.2, more: `<path d="M-16 5Q0 -2 16 5Q12 13 0 14Q-12 13 -16 5Z" fill="${tint(c.body, .4)}"/>`, iris: "#e08a3c" })}
    </g>`, "translate(1.8 1.3) scale(0.96)");
  },

  // ── Cottonmouth — stout and dark-banded, head thrown back with the mouth gaping to show its cotton-white lining
  cottonmouth: (c) => {
    const P = [[112, 88, 1.8], [104, 100, 5], [82, 103, 9], [48, 101, 11], [22, 92, 11], [26, 76, 11], [54, 78, 11.4], [76, 76, 11], [76, 60, 10], [60, 50, 9]], W = "#fdf6f1";
    return pet(`
    ${floorShadow(60, 109, 46)}
    <g class="breathe">
      ${rope(c, P, { cuts: [4.6], marks: each([1.2, 2, 2.8, 3.6, 4.5, 5.4, 6.2, 7, 7.8], (S, u) => band(.2, c.shade, .97, .5)(S, u) + spot(0, 3, 2, c.body)(S, u)) }).join("")}
      <g class="head-tilt">
        ${skin("M50 56Q36 44 45 30Q56 18 74 14Q86 12 90 19Q92 26 84 32L78 48L88 54Q92 62 82 66Q66 68 54 60Z", W, c.line, 2.4)}
        <path d="M58 46Q66 34 82 32L78 48L84 54Q68 58 58 46Z" fill="#f3b7b4"/>
        ${pen("M82 30Q80 38 76 41", "#fff", 3.4)}${pen("M83.6 30Q82 38 77 42", c.line, 1)}
        ${tongue(70, 48, 14, -1)}
        ${skin("M48 54Q34 42 43 27Q54 13 74 10Q88 8 92 17Q92 21 89 24Q72 24 60 38Q54 46 56 54Q52 57 48 54Z", c.body, c.line)}
        ${skin("M56 52Q70 60 88 53Q93 58 88 64Q74 72 56 64Q50 60 49 54Z", c.body, c.line)}
        ${pen("M50 41L62 28", c.shade, 4)}${pen("M56 18L70 16.4", c.line, 2.6)}<circle cx="85" cy="14.4" r="1" fill="${c.line}"/>
        ${reye(65, 21, 3.9, "#e08a3c", .36)}
      </g>
    </g>`, "translate(2 0.8) scale(0.94)");
  },

  // ── Bushmaster — very long, laid in wide open S-bends, ridge-backed with a row of big dark triangles pointing down each flank
  bushmaster: (c) => {
    const tri = (S, u) => { const p = (du, o) => xy(S.at(u + du).off(o)); return `<path d="M${p(-.36, -.96)}L${p(.36, -.96)}L${p(0, .35)}Z" fill="${c.shade}" stroke="${c.line}" stroke-width="1.5"/>${spot(-.5, 2.4, 1.6, tint(c.body, .5))(S, u)}`; };
    const P = [[108, 30, 1.6], [98, 24, 4], [80, 27, 6.6], [52, 28, 8.6], [22, 30, 9.6], [15, 46, 10], [34, 56, 10.2], [64, 54, 10.2], [94, 58, 10.2], [101, 74, 10], [84, 86, 9.6], [66, 86, 8.8], [54, 87, 7.8]];
    return pet(`
    ${floorShadow(60, 104, 46)}
    <g class="breathe">
      ${rope(c, P, { cuts: [5.4, 9.4], marks: each([1.6, 2.5, 3.4, 5.9, 6.8, 7.6, 8.4, 9.2, 10.1, 11], tri) }).join("")}
      ${head(c, 54, 88, 4, "viper", { sx: -1, s: 1.15, more: pen("M0 3L13 -1", c.shade, 3.6) })}
    </g>`, "translate(4.3 3.2) scale(0.96)");
  },

  // ── Fer-de-lance — drawn back in a tight zigzag about to strike, long lance-point head level, pale-edged X marks, yellow chin
  ferdelance: (c) => {
    const P = [[8, 82, 1.4], [14, 96, 4], [34, 103, 7], [64, 103, 8.6], [92, 98, 9], [92, 82, 9], [66, 78, 9], [38, 74, 8.8], [30, 58, 8.6], [46, 54, 8.4], [70, 58, 8], [77, 46, 7.6], [66, 33, 7.4]];
    const x = (S, u) => pen(`M${xy(S.at(u - .3).off(-.8))}Q${xy(S.at(u).off(0))} ${xy(S.at(u - .3).off(.8))}M${xy(S.at(u + .3).off(-.8))}Q${xy(S.at(u).off(0))} ${xy(S.at(u + .3).off(.8))}`, c.shade, 3.6) ;
    return pet(`
    ${floorShadow(58, 109, 46)}
    <g class="breathe">
      ${rope(c, P, { cuts: [5, 8, 11], marks: each([1.6, 2.5, 3.4, 4.3, 5.4, 6.3, 7.2, 8.4, 9.3, 10.2, 11.3], x) }).join("")}
      <g class="head-tilt">
        ${tongue(107, 27, 6, 1)}
        ${skin("M70 41Q56 46 53 33Q53 18 68 15Q84 14 104 22Q110 25 107 29Q92 34 80 39Q74 42 70 41Z", c.body, c.line)}
        <path d="M107 28.6Q92 34 80 39Q74 42 69 40.6Q74 34 84 31.4Q98 30 107 28.6Z" fill="#f2d36a" stroke="${c.line}" stroke-width="1.6"/>
        ${pen("M58 35L80 26", c.shade, 4.4)}${pen("M75 17.4L91 21", c.line, 2.6)}<circle cx="102" cy="24" r="1" fill="${c.line}"/>
        ${reye(86, 23.6, 3.7, GOLD, .34)}
      </g>
    </g>`, "translate(2.4 0.8) scale(0.94)");
  },

  // ── Taipan — plain long body in one sweeping rise, long pale coffin-shaped head with a stern brow and round orange eye
  taipan: (c) => {
    const P = [[12, 56, 1.2], [20, 70, 3], [16, 86, 5], [26, 100, 6.8], [50, 104, 7.8], [78, 103, 8.2], [96, 92, 8.4], [90, 76, 8.4], [70, 66, 8.4], [56, 52, 8.2], [58, 36, 7.8], [70, 28, 7.4]];
    return pet(`
    ${floorShadow(58, 109, 44)}
    <g class="breathe">
      ${rope(c, P, { under: [[.4, 1, belly(c)], [-.85, -.5, c.shade]] }).join("")}
      ${head(c, 69, 28, 2, "slim", { s: 1.24, fill: tint(c.body, .45), iris: "#e8743b", more: pen("M10 -7.6L22 -5", c.line, 2.4) })}
    </g>`, "translate(-1.6 -1.1) scale(0.96)");
  },

  // ── Tiger Snake — fore-body flattened and held low in a wide arc, broad even tiger bands from neck to tail
  tigersnake: (c) => {
    const P = [[14, 40, 1.4], [10, 54, 4], [20, 66, 6.4], [38, 66, 8.2], [52, 78, 9.2], [44, 94, 9.6], [62, 102, 10], [88, 98, 11.6], [100, 80, 12.6], [96, 60, 12], [84, 46, 9]];
    return pet(`
    ${floorShadow(66, 109, 42)}
    <g class="breathe">
      ${rope(c, P, { cuts: [5.2], under: [.66, 1, belly(c)], marks: each([.7, 1.4, 2.1, 2.8, 3.5, 4.2, 4.9, 5.6, 6.3, 7, 7.7, 8.4, 9.1], band(.17, c.shade, .97, .2)) }).join("")}
      ${head(c, 87, 43, 16, "slim", { sx: -1, s: 1.24, nape: true })}
    </g>`, "translate(2.8 -0.8) scale(0.96)");
  },

  // ── Death Adder — short and very fat, curled in a horseshoe so the thin tail lure wriggles right beside its broad triangular head
  deathadder: (c) => {
    const P = [[86, 74, 1.4], [94, 84, 2.6], [104, 78, 4.4], [106, 60, 8], [94, 40, 12], [66, 28, 14.4], [36, 38, 15], [24, 62, 14.6], [34, 82, 12], [46, 84, 9]];
    const R = rope(c, P, { cuts: [2.6], marks: [...each([.3, .8], band(.12, belly(c))), ...each([3.3, 4, 4.7, 5.4, 6.1, 6.8, 7.5], band(.17, c.shade, .97, .7))] });
    return pet(`
    ${floorShadow(60, 104, 46)}
    <g class="breathe">
      ${R[1]}<g class="tail-wag">${R[0]}</g>
      ${face(c, 54, 82, "viper", { s: 1.3, lick: false, more: pen("M-14 5L-9 8M14 5L9 8M0 -13V-7", c.shade, 3) })}
    </g>`, "translate(-1.4 -0.1) scale(0.99)");
  },

  // ── Hognose — chubby little bluffer, neck spread, tail in a curl, turned-up shovel of a snout and a worried eye
  hognose: (c) => {
    const P = [[104, 66, 1.4], [110, 76, 3], [104, 90, 6], [84, 100, 9], [54, 101, 10.6], [26, 94, 11], [24, 76, 11], [48, 72, 11.4], [62, 60, 13], [58, 42, 11]];
    const blot = (S, u) => spot(-.15, 6.4, 5, c.shade, ` stroke="${c.line}" stroke-width="1.6"`)(S, u);
    return pet(`
    ${floorShadow(62, 109, 46)}
    <g class="breathe">
      ${rope(c, P, { cuts: [5], under: [.62, 1, belly(c)], marks: each([1.2, 1.9, 2.6, 3.3, 4, 4.8, 5.7, 6.5, 7.3, 8.1], blot) }).join("")}
      <g class="head-tilt">
        ${tongue(88, 41, 9, 3)}
        ${skin("M48 40Q44 22 60 17Q74 14 84 23Q90 24 94 18Q99 22 97 31Q93 39 84 42Q72 48 60 48Q50 48 48 40Z", c.body, c.line)}
        <path d="M54 45Q70 42 82 37Q90 36 95 33Q92 39 84 42Q68 49 54 45Z" fill="${belly(c)}"/>
        ${pen("M92 35Q80 40 66 37", c.line, 2)}${pen("M52 33L64 29", c.shade, 5)}${pen("M91 28h.1", c.line, 2.2)}
        ${reye(74, 27.6, 5, "#d98a3c", .68)}${pen("M68 21.6Q74 18 79 21", c.line, 2.2)}
      </g>
    </g>`, "translate(-1.6 -3.9) scale(0.98)");
  },

  // ── Milk Snake — one loose S, wide saddles with a dark and a pale ring on either side, pale collar, small gentle head
  milksnake: (c) => {
    const P = [[8, 56, 1.6], [8, 74, 4], [18, 92, 7], [40, 98, 9], [62, 91, 9.8], [84, 96, 10], [103, 86, 10], [97, 68, 9.8], [72, 65, 9.6], [46, 64, 9.4], [36, 48, 9.2], [46, 34, 8.6]], D = "#2b2430", W = "#fff3df";
    const tri = (S, u) => band(.29, D)(S, u) + band(.14, W)(S, u);
    return pet(`
    ${floorShadow(60, 107, 46)}
    <g class="breathe">
      ${rope(c, P, { marks: each([.6, 1.5, 2.4, 3.3, 4.2, 5.1, 6, 6.9, 7.8, 8.7, 9.7, 10.6], tri) }).join("")}
      ${head(c, 54, 30, -3, "round", { s: 1.42, nape: true, more: `<path d="M1.6 -10.6Q6.4 -1 2 7.8L7.4 8.6Q11.4 -1 7 -12.2Z" fill="${W}" stroke="${D}" stroke-width="1.7"/>` })}
    </g>`, "translate(4.4 1) scale(.95)");
  },

  // ── Kingsnake — tied in a loose overhand loop, glossy with crisp pale chain rings, round head resting on the crossing
  kingsnake: (c) => {
    const P = [[10, 84, 1.6], [18, 96, 4.6], [36, 101, 7], [60, 96, 8.4], [82, 80, 9], [96, 56, 9], [82, 32, 9], [54, 28, 9], [32, 42, 9], [34, 66, 9], [54, 80, 8.8], [76, 92, 8.2]], W = tint(c.body, .78);
    const link = (S, u) => band(.11, W, .97, .1)(S, u) + spot(.82, 4, 1.8, W)(S, u) + spot(-.82, 4, 1.8, W)(S, u);
    return pet(`
    ${floorShadow(60, 108, 46)}
    <g class="breathe">
      ${rope(c, P, { cuts: [8.4], marks: each([1.2, 1.9, 2.6, 3.3, 4, 4.7, 5.4, 6.1, 6.8, 7.5, 8.3, 9, 9.7, 10.4], link) }).join("")}
      ${head(c, 75, 92, 10, "round", { s: 1.1, more: pen("M12 6V9M17 5V8M4 -9V-6M9 -11V-8M20 -8L22 -6", W, 2.4) })}
    </g>`, "translate(1.1 1.7) scale(0.94)");
  },

  // ── Corn Snake — climbing upright in an easy question mark, tidy dark-edged red saddles, checkered belly, sweet round face
  cornsnake: (c) => {
    const P = [[108, 92, 1.4], [98, 102, 4], [74, 104, 7], [46, 104, 8.6], [22, 96, 9], [22, 80, 9], [44, 74, 9.2], [68, 72, 9.2], [80, 58, 9], [68, 44, 8.6], [48, 42, 8.2], [38, 30, 7.8], [48, 20, 7.4]];
    const saddle = (S, u) => spot(-.12, 5.6, 5.6, c.shade, ` stroke="${c.line}" stroke-width="1.8"`)(S, u);
    return pet(`
    ${floorShadow(60, 109, 46)}
    <g class="breathe">
      ${rope(c, P, { cuts: [5], under: [.66, 1, belly(c)], marks: [...each([1.6, 2.3, 3, 3.7, 4.4, 5.3, 6.1, 6.9, 7.7, 8.4, 9.2, 10, 10.8], saddle), ...[0, 5].map((a, i) => [a, (S) => dots(S, i ? [5.7, 6.5, 7.3, 8, 8.8, 9.6] : [2, 2.7, 3.4, 4.1], .84, c.shade, 3)])] }).join("")}
      ${head(c, 47, 21, 6, "round", { s: 1.14, nape: true, more: pen("M4 -4L14 -10M4 3L12 0", c.shade, 3) })}
    </g>`, "translate(4.3 2) scale(0.93)");
  },

  // ── Vine Snake — thin as a tendril, twined round a slanting vine, needle-pointed head with a long sideways pupil
  vinesnake: (c) => {
    const P = [[20, 108, .9], [28, 98, 1.8], [20, 86, 2.8], [34, 78, 3.6], [44, 90, 4.2], [54, 78, 4.6], [46, 62, 4.8], [62, 54, 5], [74, 66, 5], [82, 52, 5], [72, 38, 4.8], [62, 30, 4.6], [68, 21, 4.4]];
    const R = rope(c, P, { cuts: [2.6, 4.7, 6.6, 8.7], under: [.4, 1, belly(c)], lw: 2.2 });
    return pet(`
    <g class="breathe">
      ${R[1]}${R[3]}
      ${bough("M10 100Q50 74 110 38", 6)}<path d="M100 44Q110 48 111 60Q98 58 100 44ZM22 92Q10 90 8 78Q20 78 22 92Z" fill="#6f9a4e" stroke="#3f5a35" stroke-width="2"/>${pen("M102 48L107 56M19 88L12 81", "#3f5a35", 1.4)}
      <g class="tail-wag">${R[0]}</g>${R[2]}${R[4]}
      <g class="head-tilt">
        ${tongue(107, 27, 6, 1)}
        ${skin("M69 27Q60 18 66 13Q72 8 82 11Q94 15 107 24Q110 27 106 28Q92 31 80 29Q74 30 69 27", c.body, c.line, 2.2)}
        <path d="M72 28Q90 27 106 27.6Q92 31 80 29Q75 30 72 28Z" fill="${belly(c)}"/>${pen("M107 26.4Q92 27.6 78 26", c.line, 1.6)}
        <circle cx="83" cy="18.4" r="4.4" fill="${GOLD}" stroke="${c.line}" stroke-width="2"/><ellipse cx="83.6" cy="18.6" rx="3.2" ry="1.5" fill="${c.line}"/><circle cx="82" cy="16.8" r="1.1" fill="#fff"/>
      </g>
    </g>`, "translate(2.4 7.6) scale(0.94)");
  },

  // ── Flying Snake — gliding in mid-air, body flattened to a ribbon in S-bends with chain spots, its small shadow far below
  flyingsnake: (c) => {
    const P = [[8, 22, 1.4], [16, 32, 3.8], [30, 32, 6.2], [38, 46, 7.8], [28, 62, 8.4], [38, 76, 8.8], [56, 68, 9], [62, 50, 9], [76, 44, 8.6], [84, 58, 7.6], [86, 70, 6.4]];
    return pet(`
    <ellipse cx="60" cy="109" rx="24" ry="3" fill="#000" opacity=".16"/>
    ${pen("M50 24V12M60 32V18M70 26V14M100 44V30M108 54V42", "#cfe4ee", 2, .7)}
    <g class="breathe">
      ${rope(c, P, { under: [[-1, -.68, c.shade], [.68, 1, c.shade]], marks: each([1.2, 1.9, 2.6, 3.3, 4, 4.7, 5.4, 6.1, 6.8, 7.5, 8.2, 8.9, 9.5], (S, u) => spot(0, 4, 3, tint(c.body, .6), ` stroke="${c.line}" stroke-width="1.4"`)(S, u)) }).join("")}
      ${face(c, 87, 82, "round", { s: 1.1, more: pen("M-6 -8H6M-4 -4H4", tint(c.body, .6), 2.2) })}
    </g>`, "translate(2.8 0)");
  },

  // ── Green Mamba — tall and slim, standing straight up like a stem from two small loops, smooth narrow smiling head
  greenmamba: (c) => {
    const P = [[104, 104, 1.2], [88, 99, 3], [66, 104, 4.6], [38, 103, 5.8], [30, 91, 6.2], [48, 85, 6.4], [74, 89, 6.6], [80, 76, 6.8], [66, 66, 6.8], [52, 54, 6.8], [54, 38, 6.6], [62, 24, 6.4]];
    return pet(`
    ${floorShadow(62, 109, 40)}
    <g class="breathe">
      ${rope(c, P, { cuts: [4.6], under: [.42, 1, belly(c)], marks: [[0, (S) => dots(S, [2, 2.6, 3.2, 3.8], -.35, tint(c.body, .45), 2.4)], [5, (S) => dots(S, [5, 5.6, 6.2, 6.8, 7.4, 8, 8.6, 9.2, 9.8, 10.4], -.4, tint(c.body, .45), 2.4)]] }).join("")}
      ${head(c, 63, 21, 4, "slim", { s: 1.16, nape: true, more: `<path d="M-4 5Q10 7 29 1.4Q28 5.4 18 7.4Q6 8.4 -4 5.6Z" fill="${belly(c)}"/>` })}
    </g>`, "translate(-2.2 0.8) scale(0.95)");
  },

  // ── Puff Adder — a barrel of a snake lying in a lazy S, blown up with a hiss, bold pale-edged chevrons all the way down
  puffadder: (c) => {
    const P = [[109, 60, 1.6], [108, 72, 4], [101, 85, 7.8], [82, 94, 12], [54, 96, 15], [26, 84, 15.4], [24, 60, 14.4], [44, 46, 12], [68, 44, 9.4]];
    const chev = (S, u) => { const p = (du, o) => xy(S.at(u + du).off(o)), v = (a) => `M${p(a - .16, -.8)}L${p(a + .12, 0)}L${p(a - .16, .8)}`; return pen(v(-.13), belly(c), 3) + pen(v(0), c.shade, 5.4); };
    return pet(`
    ${floorShadow(60, 108, 46)}
    <g class="breathe">
      ${rope(c, P, { marks: each([1.55, 2.2, 2.8, 3.4, 3.95, 4.5, 5.05, 5.6, 6.15, 6.7, 7.25], chev) }).join("")}
      ${head(c, 70, 42, 4, "viper", { s: 1.36, more: `${pen("M3 -12.6Q6 -4 1 6", belly(c), 2.6)}${pen("M17 -.6L13 5.4", c.shade, 3.4)}` })}
    </g>`, "translate(0 3) scale(.92)");
  },

  // ── Bush Viper — a dragon in miniature: every scale stands up as a leafy spike, stubby heart-shaped head, tail hooked round a branch
  bushviper: (c) => {
    const P = [[50, 111, 1.6], [38, 109, 3], [29, 98, 5], [42, 84, 7.4], [70, 84, 9], [94, 78, 9.8], [96, 60, 10], [74, 50, 9.6], [54, 44, 9]], S = spine(P);
    const spikes = (a, b, n, o) => crest(S, a, b, n, () => 5, o, c.shade, c.line, 5, 3);
    const leaf = (S, u) => { const q = S.at(u), l = (o) => { const [x, y] = q.off(o); return `M${xy(q.off(o - .26))}L${xy([x - q.ux * 5.4, y - q.uy * 5.4])}L${xy(q.off(o + .26))}`; }; return pen(l(-.42) + l(.42), tint(c.body, .4), 2); };
    const R = rope(c, P, { cuts: [2.5], marks: each([2.9, 3.35, 3.8, 4.25, 4.7, 5.15, 5.6, 6.05, 6.5, 6.95], leaf) });
    return pet(`
    <g class="breathe">
      <g class="tail-wag">${R[0]}</g>
      ${bough("M10 96Q56 88 110 98", 8)}
      ${spikes(2.8, 7.2, 13, 1)}${spikes(2.8, 5, 6, -1)}${spikes(6.3, 7.2, 3, -1)}${R[1]}
      <g class="head-tilt">
        ${Array.from({ length: 9 }, (_, i) => { const a = -200 + i * 27.5; return put(+(46 + 22 * Math.cos(a / 57.3)).toFixed(1), +(34 + 16 * Math.sin(a / 57.3)).toFixed(1), Math.round(a + 90), skin("M-5 4L0 -8L5 4Z", c.shade, c.line, 2)); }).join("")}
        ${face(c, 46, 36, "viper", { s: 1.42, iris: "#9be05a", more: pen("M-5 -9l5 3l5 -3", tint(c.body, .4), 1.7) }).replace('<g class="head-tilt">', "<g>")}
      </g>
    </g>`);
  },

  // ── Eyelash Viper — small, bright and draped over a thin bough beside a leaf, fans of raised lash scales above each eye
  eyelashviper: (c) => {
    const P = [[92, 104, 1.4], [82, 108, 3], [74, 98, 4.8], [82, 82, 6.8], [96, 68, 8], [88, 52, 8.6], [70, 58, 8.8], [60, 78, 9], [42, 86, 9], [28, 72, 8.8], [28, 52, 8.6], [36, 38, 8]];
    const [tail, body] = rope(c, P, { cuts: [3.2], under: [.7, 1, belly(c)], marks: each([1.6, 2.4, 3.6, 4.3, 5, 5.7, 6.4, 7.1, 7.8, 8.5, 9.2, 9.9], (S, u) => spot(-.4, 2.8, 2.2, tint(c.body, .55))(S, u) + spot(.2, 2.6, 2, c.shade)(S, u)) });
    return pet(`
    <g class="breathe">
      <g class="tail-wag">${tail}</g>
      ${bough("M8 74Q56 62 112 72", 7)}<path d="M98 70Q98 54 111 48Q115 62 98 70Z" fill="#6f9a4e" stroke="#3f5a35" stroke-width="2"/>
      ${body}
      ${face(c, 42, 32, "viper", { s: 1.22, brow: false, more: skin("M-15 -4L-20 -12L-13 -8L-12 -16L-8.4 -8L-4 -13L-5 -4ZM15 -4L20 -12L13 -8L12 -16L8.4 -8L4 -13L5 -4Z", GOLD, c.line, 1.8) })}
    </g>`, "translate(4.8 8) scale(0.92)");
  },

  // ── Rat Snake — long friendly farm snake stretched out on the ground, head up for a look round, faint blotches, pale lips
  ratsnake: (c) => {
    const P = [[10, 78, 1.4], [16, 90, 4], [30, 88, 6.4], [44, 98, 8.2], [62, 102, 9], [80, 92, 9.2], [70, 78, 9.2], [48, 74, 9.2], [34, 60, 9], [40, 44, 8.6], [58, 40, 8.2]];
    return pet(`
    ${floorShadow(52, 109, 42)}
    <g class="breathe">
      ${rope(c, P, { cuts: [5.2], under: [.58, 1, belly(c)], marks: each([1.7, 2.5, 3.3, 4.1, 4.9, 5.8, 6.6, 7.4, 8.2, 9], (S, u) => band(.17, c.shade, .5, .2)(S, u)) }).join("")}
      ${head(c, 57, 40, -4, "round", { s: 1.45, more: `<path d="M-3 5Q8 8 27 2.4Q25 7.6 16 8.8Q5 10 -3 7Z" fill="${belly(c)}"/>` })}
    </g>`, "translate(1.1 -0.8) scale(0.96)");
  },

  // ── Egg-eating Snake — thin body with one whole egg going down as a great smooth bulge, tiny blunt head looking pleased, shell beside it
  eggeatingsnake: (c) => {
    // the egg is a swelling of the skin itself, not a shape laid over it
    const P = [[104, 74, 1.2], [111, 86, 2.8], [102, 98, 4.4], [82, 103, 5.6], [56, 103, 6.2], [28, 100, 6.6], [13, 88, 6.8], [12, 72, 7], [22, 60, 8], [37, 57, 13], [53, 56, 17.4], [69, 54, 13], [82, 47, 7.6], [86, 34, 6.8], [76, 25, 6.4], [62, 25, 6.2]];
    return pet(`
    ${floorShadow(60, 109, 46)}
    <g class="breathe">
      ${rope(c, P, { under: [.45, 1, belly(c)], marks: each([1.4, 2.1, 2.8, 3.5, 4.2, 4.9, 5.6, 6.3, 7, 7.7, 8.5, 9.2, 9.8, 10.4, 11, 11.7, 12.4, 13.2], spot(-.3, 3.2, 2.3, c.shade)) }).join("")}
      ${pen("M42 47Q51 42.6 61 44.4", tint(c.body, .6), 3.4)}
      ${head(c, 64, 25, 4, "round", { sx: -1, s: 1.2 })}
    </g>
    <path d="M78 90Q76 74 87 73L90 77L94 74L97 78Q100 84 98 91Q88 97 78 90Z" fill="#f6efdf" stroke="#a89a80" stroke-width="2"/>`, "translate(3.5 -0.4) scale(0.95)");
  },
};

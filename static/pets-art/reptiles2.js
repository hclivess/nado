// pets-art/reptiles2.js — hand-drawn SVG art for REPTILES2 (more snakes, lizards, turtles and amphibians), viewBox 0 0 120 120.
// Bodies are ropes and heads are shared with ./reptiles.js (see the tools there); every pose is its own drawing.
// c.body / c.shade / c.line carry the coat; fixed colours are only for eyes, tongues, claws and a species' own warning marks.
import { floorShadow, belly, tint, deepen, mirror } from "../pets-draw.js";
import { CLAW, GOLD, f1, xy, spine, rope, each, band, spot, diamond, crest, toes, limb, reye, put, skin, pen, tongue, head, face, bough, dots, pet } from "./reptiles.js";

export const ART_REPTILES2 = {
  // ── Green Anaconda — enormous thick loops resting in shallow water, round dark spots down the back, small head looking left
  greenanaconda: (c) => {
    const P = [[110, 84, 2], [102, 95, 6], [80, 100, 10.6], [48, 99, 13], [22, 88, 13], [24, 68, 13], [50, 64, 14], [82, 70, 14], [98, 56, 12.4], [84, 40, 10], [66, 40, 8.4]];
    const dot = [1.6, 2.3, 3, 3.7, 4.4, 5.2, 6, 6.8, 7.6, 8.3, 9].flatMap((u, i) => [[u, spot(i % 2 ? -.3 : .1, 5, 4.4, c.shade, ` stroke="${c.line}" stroke-width="1.8"`)]]);
    return pet(`
    ${floorShadow(60, 109, 48)}
    <g class="breathe">
      ${rope(c, P, { cuts: [4.4, 7.4], marks: dot }).join("")}
      ${head(c, 68, 40, 4, "boa", { sx: -1, more: pen("M4 -5L13 -4M6 2L14 -.6", c.shade, 3) })}
    </g>
    ${pen("M8 106Q20 100 32 106T56 106T80 106T104 106L111 104", "#6fb9da", 3.4)}${pen("M22 112Q34 108 46 112T70 112T92 111", "#6fb9da", 2.2, .6)}`, "translate(2.5 -3) scale(0.97)");
  },

  // ── King Cobra — the tall one: whole front third upright in side view, long narrow hood, pale chevrons, ribbed throat
  kingcobra: (c) => {
    const P = [[110, 98, 1.4], [96, 105, 4], [64, 105, 7], [28, 100, 8.6], [24, 86, 8.8], [44, 82, 9], [66, 88, 9.2], [72, 74, 9.4], [64, 58, 12.6], [59, 42, 14.6], [60, 28, 8.4]];
    const chev = (S, u) => band(.14, tint(c.body, .55), 1, 1.1)(S, u);
    return pet(`
    ${floorShadow(60, 109, 44)}
    <g class="breathe">
      ${rope(c, P, { cuts: [4.4], under: [.35, 1, belly(c)], marks: [...each([1.6, 2.4, 3.2, 4, 4.8, 5.6, 6.4], chev), ...each([7.3, 7.8, 8.3, 8.8, 9.3], (S, u) => pen(`M${xy(S.at(u).off(.4))}L${xy(S.at(u).off(.95))}`, c.shade, 1.6)), ...each([7.4, 8.1, 8.8, 9.4], (S, u) => pen(`M${xy(S.at(u + .2).off(-.82))}L${xy(S.at(u - .12).off(-.3))}L${xy(S.at(u + .1).off(.2))}`, tint(c.body, .55), 3.4))] }).join("")}
      ${head(c, 62, 25, -6, "slim", { s: 1.1, nape: true })}
    </g>`, "translate(0.2 -1.1) scale(0.96)");
  },

  // ── Boa Constrictor — hung in deep loops over a branch, dark-edged saddles, long square head
  boaconstrictor: (c) => {
    const P = [[24, 104, 1.6], [28, 92, 4], [22, 76, 6.6], [22, 56, 8.6], [36, 42, 9.6], [50, 54, 10], [54, 76, 10.4], [66, 90, 10.6], [78, 78, 10.2], [78, 56, 9.6], [82, 39, 8.6], [92, 32, 7.6]];
    const saddle = (S, u) => diamond(.34, .8, c.shade, ` stroke="${c.line}" stroke-width="1.8"`)(S, u) + spot(0, 2.8, 2, tint(c.body, .5))(S, u);
    const [tail, body] = rope(c, P, { cuts: [3], under: [.62, 1, belly(c)], marks: each([1.4, 2.2, 3.2, 4.1, 5.2, 6, 6.8, 7.6, 8.4, 9.3, 10.2], saddle) });
    return pet(`
    <g class="breathe">
      <g class="tail-wag">${tail}</g>
      ${bough("M8 58Q50 50 112 56", 8)}
      ${body}
      ${head(c, 90, 32, 8, "boa", { s: .95, more: pen("M3 -2L15 -4", c.shade, 3.2) })}
    </g>`, "translate(5.4 21.3) scale(0.84)");
  },

  // ── Black Mamba — long and slender, front raised high, coffin-shaped head with the ink-dark mouth open
  blackmamba: (c) => {
    const P = [[8, 82, 1.2], [14, 93, 2.6], [30, 95, 4], [46, 103, 5.4], [68, 105, 6.4], [92, 102, 7], [98, 88, 7], [78, 80, 7], [58, 74, 7], [52, 56, 6.8], [58, 38, 6.4], [68, 28, 6]];
    return pet(`
    ${floorShadow(58, 109, 46)}
    <g class="breathe">
      ${rope(c, P, { under: [.4, 1, belly(c)], marks: [[2, (S) => dots(S, [3.4, 4.2, 5, 5.8, 6.6, 7.4, 8.2, 9, 9.8, 10.6], -.4, tint(c.body, .24), 2.4)]] }).join("")}
      <g class="head-tilt">
        ${tongue(92, 28, 13, 1)}
        ${skin("M66 34Q76 44 98 42Q101 38 97 35L84 28L70 26", tint(c.body, .3), c.line)}
        <path d="M80 27Q90 22 99 17L97 35Q90 38 80 34Z" fill="#17131f" stroke="${c.line}" stroke-width="1.6"/>
        ${skin("M61 25Q66 13 80 11Q94 9 103 13Q106 16 102 19Q90 22 82 29Q76 33 70 34", c.body, c.line)}
        ${pen("M101 18.6Q89 22 81 28.6", tint(c.body, .45), 1.6)}
        <circle cx="99.6" cy="14.6" r="1" fill="${c.line}"/>${reye(85, 16.6, 3.8, GOLD, .66)}
      </g>
    </g>`, "translate(5.6 -0.4) scale(0.95)");
  },

  // ── Gaboon Viper — very fat ring of a body in carpet pattern, huge leaf-shaped head facing us with two dark cheek wedges and tiny nose horns
  gaboonviper: (c) => {
    const P = [[112, 72, 2], [108, 88, 5.4], [90, 99, 11], [56, 97, 15], [24, 84, 15], [22, 58, 15], [44, 38, 15], [74, 38, 14.6], [92, 56, 13], [78, 70, 11], [64, 68, 9]];
    const rug = (S, u) => diamond(.42, .74, tint(c.body, .55), ` stroke="${c.line}" stroke-width="1.6"`)(S, u) + diamond(.22, .4, c.shade)(S, u);
    return pet(`
    ${floorShadow(60, 109, 48)}
    <g class="breathe">
      ${rope(c, P, { cuts: [6.6], marks: [...each([2, 3, 4, 5, 6, 7, 8], rug), ...each([2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5], (S, u) => spot(.72, 4, 3, c.shade)(S, u) + spot(-.72, 4, 3, c.shade)(S, u))] }).join("")}
      ${face(c, 62, 74, "viper", { s: 1.42, more: `<path d="M-10 2L-17.4 3.6Q-15 9 -9 12.4ZM10 2L17.4 3.6Q15 9 9 12.4Z" fill="${c.shade}"/><path d="M0 -14L-3 -2L0 1L3 -2Z" fill="${tint(c.body, .55)}"/>${skin("M-4.4 1.6L-5 -3.4L-1.6 1ZM4.4 1.6L5 -3.4L1.6 1Z", tint(c.body, .55), c.line, 1.3)}` })}
    </g>`, "translate(4.5 1.7) scale(0.93)");
  },

  // ── Coral Snake — slim, glossy and crawling in even waves, wide rings each edged in pale yellow, dark blunt nose
  coralsnake: (c) => {
    const P = [[12, 34, 2], [22, 27, 4.6], [34, 38, 6.4], [34, 60, 7], [26, 82, 7.4], [36, 98, 7.4], [52, 92, 7.4], [58, 70, 7.4], [60, 46, 7.4], [74, 34, 7.4], [88, 46, 7.4], [88, 66, 7], [88, 78, 6.4]], D = "#2b2430", Y = "#ffe08a";
    const ring = (S, u) => band(.3, Y)(S, u) + band(.18, D)(S, u);
    return pet(`
    ${floorShadow(60, 106, 44)}
    <g class="breathe">
      ${rope(c, P, { marks: each([.4, 1.3, 2.2, 3.1, 4, 4.9, 5.8, 6.7, 7.6, 8.5, 9.4, 10.3, 11.2], ring) }).join("")}
      ${face(c, 88, 88, "round", { s: .98, fill: Y, more: `<path d="M-15 3Q-11 13 0 13Q11 13 15 3Q8 0 0 1Q-8 0 -15 3Z" fill="${D}"/>`, brow: false }).replace(new RegExp(`(M-8 7.4Q0 12.4 8 7.4|M-2.4 4.4h.1M2.4 4.4h.1)" fill="none" stroke="${c.line}"`, "g"), `$1" fill="none" stroke="${Y}"`)}
    </g>`, "translate(0 -2.8)");
  },

  // ── Garter Snake — small and slim in a loose garden S, three long pale stripes from head to tail with a row of dots between
  gartersnake: (c) => {
    const P = [[108, 104, 1.2], [94, 97, 3], [78, 104, 4.8], [56, 104, 6.4], [28, 102, 7], [16, 86, 7.2], [32, 74, 7.4], [58, 80, 7.6], [84, 80, 7.6], [92, 64, 7.4], [74, 55, 7.2], [54, 58, 7], [44, 44, 6.8], [54, 32, 6.4]], Y = tint(c.body, .68);
    return pet(`
    ${floorShadow(60, 109, 46)}
    <g class="breathe">
      ${rope(c, P, { cuts: [5.4, 8.4], under: [[-.2, .2, Y], [.7, 1, Y], [-1, -.72, Y]], marks: [0, 5.4, 8.4].map((a, i) => { const us = Array.from({ length: 24 }, (_, k) => 1.5 + k * .5).filter((u) => u > a && u < [5.4, 8.4, 13][i]); return [a, (S) => dots(S, us, -.45, c.line, 2.6) + dots(S, us, .45, c.line, 2.6)]; }) }).join("")}
      ${head(c, 53, 32, -4, "round", { s: 1.05, more: `<path d="M-3 4Q8 7 26 3.6Q22 7.6 14 8Q4 9 -3 6Z" fill="${Y}"/>` })}
    </g>`, "translate(0 -6.3)");
  },

  // ── Sidewinder — throwing itself sideways over the sand in lifted loops, J-shaped tracks behind, two horns over the eyes
  sidewinder: (c) => {
    const P = [[10, 74, 2], [18, 84, 4.4], [34, 88, 7], [48, 78, 8.4], [42, 60, 8.8], [50, 46, 8.8], [66, 52, 9], [74, 70, 8.8], [90, 74, 8.2], [98, 60, 7.4], [92, 46, 6.8]];
    return pet(`
    <ellipse cx="60" cy="96" rx="52" ry="14" fill="#e3c58d"/>
    ${pen("M14 98Q28 104 44 98M36 105Q54 109 72 101M66 92Q82 96 98 88", "#b9935a", 2.6)}
    <g class="breathe">
      ${rope(c, P, { cuts: [2.2], under: [.68, 1, belly(c)], marks: each([1.4, 2.2, 3, 3.8, 4.6, 5.4, 6.2, 7, 7.8, 8.6, 9.4], spot(-.1, 4.6, 3, c.shade, ` stroke="${c.line}" stroke-width="1.4"`)) }).join("")}
      ${face(c, 88, 34, "viper", { s: 1.12, more: `${skin("M-14 -4Q-13 -11 -9.4 -14.6Q-5.4 -11 -5 -4ZM14 -4Q13 -11 9.4 -14.6Q5.4 -11 5 -4Z", c.shade, c.line, 2)}<path d="M-2.4 -14h4.8l-1 9h-2.8Z" fill="${c.shade}"/>` })}
    </g>`, "translate(1.2 2.1) scale(0.99)");
  },

  // ── Green Anole — slim climber on an upright stem, pink throat fan spread, long pointed snout and thin whip tail
  greenanole: (c) => {
    const P = [[74, 110, 1.2], [82, 100, 2.2], [74, 90, 3.2], [56, 88, 4.6], [44, 78, 6.6], [44, 62, 8.8], [50, 46, 8.6], [60, 34, 7], [68, 27, 6.4]];
    const pad = (x, y, a, f) => toes(x, y, [a - 50, a - 17, a + 17, a + 50], 6, f, c.line, 2.4);
    return pet(`
    <path d="M32 109Q28 60 34 11" fill="none" stroke="#3f5a35" stroke-width="13"/><path d="M32 109Q28 60 34 11" fill="none" stroke="#7da05a" stroke-width="9"/>${pen("M27 84Q31 86 35 84M27 40Q31 42 36 40", "#5a7a40", 2)}
    <g class="breathe">
      ${pad(32, 94, 100, c.shade)}${limb(c, [[44, 78, 5], [42, 90, 3.8], [33, 93, 2.8]], c.shade)}
      <g class="tail-wag">${rope(c, P, { cuts: [3.4] })[0]}</g>
      ${rope(c, P, { cuts: [3.4], under: [.45, 1, belly(c)] })[1]}
      ${pen("M42 74Q38 60 46 44", tint(c.body, .4), 2.4)}
      <g class="head-tilt">
        <path d="M71 34Q66 48 78 58Q90 56 93 38Z" fill="#ee6f8e" stroke="${c.line}" stroke-width="2.4"/>${pen("M76 42Q74 48 79 53M82 42Q81 47 84 51M88 42Q87 45 87.6 47", "#fbb9c6", 1.7)}
        ${skin("M59 28Q62 17 73 16Q82 15 90 21L103 27Q108 31 104 35Q96 40 84 39Q74 40 71 38", c.body, c.line)}
        <path d="M74 38Q92 40 103 35Q106 33 106 31Q94 36 80 33Z" fill="${belly(c)}"/>
        ${pen("M105.6 31Q95 36.4 82 32", c.line, 1.9)}<circle cx="99.6" cy="27.6" r="1" fill="${c.line}"/>
        ${reye(81, 24.4, 4.8, "#7ec8e3", .62)}
      </g>
      ${pad(34, 78, 170, c.body)}${limb(c, [[48, 76, 6.4], [60, 72, 4.4], [50, 84, 3.6], [35, 78, 2.8]])}${pad(33, 46, 190, c.body)}${limb(c, [[54, 46, 5.4], [56, 58, 4], [45, 54, 3.2], [34, 46, 2.6]])}
    </g>`, "translate(-0.1 4.7) scale(0.92)");
  },

  // ── Blue-tongue Skink — a fat banded sausage on tiny legs, big wedge head thrown up with the wide blue tongue out
  bluetongueskink: (c) => {
    const P = [[104, 40, 1.8], [110, 56, 5.4], [105, 74, 9], [88, 86, 13.6], [66, 88, 16.6], [46, 82, 16], [34, 68, 13.4]];
    const [tail, trunk] = rope(c, P, { cuts: [2.5], under: [-1, -.55, belly(c)], marks: each([.6, 1.1, 1.6, 2.1, 2.7, 3.2, 3.75, 4.3, 4.85], band(.12, c.shade, .97, .5)) });
    const foot = (x, y, f) => toes(x, y, [140, 170, 200], 5, f, c.line, 2.2);
    return pet(`
    ${floorShadow(62, 109, 46)}
    <g class="breathe">
      ${foot(32, 103, c.shade)}${limb(c, [[42, 92, 6], [33, 103, 4]], c.shade)}${foot(84, 105, c.shade)}${limb(c, [[84, 94, 6], [85, 105, 4]], c.shade)}
      <g class="tail-wag">${tail}</g>${trunk}
      ${foot(49, 107, c.body)}${limb(c, [[52, 92, 7], [60, 100, 5], [50, 107, 3.8]])}${foot(92, 107, c.body)}${limb(c, [[94, 86, 8], [102, 97, 5.4], [93, 107, 4]])}
      <g class="head-tilt">
        <path d="M22 56C16 62 13 70 14 80Q18 88 25 82C30 74 32 66 32 58Z" fill="#3f6fd8" stroke="${c.line}" stroke-width="2.2"/>${pen("M24 62Q19 70 19.4 78", "#8fb2ff", 2)}
        <path d="M14 53Q24 68 42 60L36 50Z" fill="#c25a72" stroke="${c.line}" stroke-width="2"/>
        ${skin("M47 72C43 66 34 60 24 58C12 57 5 51 8 44C11 36 22 29 34 28C48 27 58 36 58 48C59 56 60 62 61 68", c.body, c.line)}
        ${pen("M9 49C16 57 34 60 46 51", c.line, 2.2)}<ellipse cx="13" cy="44" rx="1.5" ry="1.1" fill="${c.line}"/>
        ${pen("M42 46L57 51M20 36.4h.1M27 32.4h.1M46 35h.1M52 41h.1", c.shade, 4.6)}
        ${reye(32, 43, 5.4, "#d98a3c", .64)}${pen("M26 36.6Q32 33.4 38 37", c.line, 2.2)}
      </g>
    </g>`, "translate(2 0) scale(.96)");
  },

  // ── Frilled Lizard — bluffing on two legs, face to us: great ribbed frill open like an umbrella, mouth wide, little arms out
  frilledlizard: (c) => {
    const arm = `${toes(28, 82, [200, 165, 130], 6, c.body, c.line, 2)}${limb(c, [[50, 74, 5.4], [38, 80, 4], [29, 81, 3]])}${toes(42, 106, [165, 130, 95], 7, c.body, c.line, 2.4)}${limb(c, [[52, 92, 7], [41, 94, 5.4], [43, 105, 3.6]])}`;
    const rib = pen("M44 42L17 28M43 49L10 50M46 56L20 69", c.shade, 2.6), F = "#f2a65a";
    return pet(`
    ${floorShadow(60, 109, 34)}
    <g class="breathe">
      <g class="tail-wag">${rope(c, [[108, 80, 1.2], [104, 94, 2.8], [90, 102, 4.6], [72, 98, 7]], { marks: each([.6, 1.2, 1.8, 2.4], band(.12, c.shade)) })[0]}</g>
      ${arm}${mirror(arm)}
      ${skin("M48 66Q42 88 50 99Q60 105 70 99Q78 88 72 66Z", c.body, c.line)}<path d="M52 68Q49 88 55 98Q60 101 65 98Q71 88 68 68Z" fill="${belly(c)}"/>
      <g class="head-tilt">
        ${skin("M60 14Q52 8 44 13Q34 11 29 19Q19 20 18 30Q9 34 10 44Q5 52 12 59Q13 69 23 71Q30 79 40 76Q50 82 60 77Q70 82 80 76Q90 79 97 71Q107 69 108 59Q115 52 110 44Q111 34 102 30Q101 20 91 19Q86 11 76 13Q68 8 60 14Z", tint(c.body, .3), c.line, 2.6)}
        ${rib}${mirror(rib)}
        ${[[30, 36], [24, 58], [34, 67], [36, 24], [90, 36], [96, 58], [86, 67], [84, 24]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="${F}"/>`).join("")}
        ${skin("M40 44Q38 28 50 24Q60 21 70 24Q82 28 80 44Q80 58 72 66Q60 73 48 66Q40 58 40 44Z", c.body, c.line, 2.6)}
        <path d="M46 52Q60 47 74 52Q73 65 60 67Q47 65 46 52Z" fill="#c4485a" stroke="${c.line}" stroke-width="2.2"/><path d="M52 62Q60 56 68 62Q65 66 60 66Q55 66 52 62Z" fill="#f59aa8"/>
        ${pen("M57 45h.1M63 45h.1", c.line, 2.2)}
        ${reye(49, 38, 4.8, GOLD, .6)}${reye(71, 38, 4.8, GOLD, .6)}${pen("M43 32L53 33.6M77 32L67 33.6", c.line, 2.4)}
      </g>
    </g>`, "translate(2.4 -0.1) scale(0.96)");
  },

  // ── Thorny Devil — little round walker covered in big cones, two horns over the eyes, spiny hump on the neck, tail curled up
  thornydevil: (c) => {
    const P = [[16, 48, 3], [10, 60, 4.4], [14, 76, 6.4], [28, 82, 9.6], [46, 77, 16], [64, 74, 15.6], [80, 68, 10.6]], S = spine(P), T = tint(c.body, .55);
    const thorn = (u, o, a, h = 8) => { const p = S.at(u), [x, y] = p.off(o); return put(f1(x), f1(y), a, skin(`M-3.6 2L0 ${-h}L3.6 2Z`, T, c.line, 1.7)); };
    const [tail, trunk] = rope(c, P, { cuts: [2.8], under: [.65, 1, belly(c)], marks: [[3.6, spot(.05, 7, 6, c.shade)], [4.7, spot(-.05, 7.4, 6.4, c.shade)], ...each([.8, 1.7, 2.5], band(.16, c.shade))] });
    const foot = (x, y, f) => toes(x, y, [40, 8, -24], 5, f, c.line, 2.2);
    return pet(`
    ${floorShadow(58, 108, 42)}
    <g class="breathe">
      ${foot(56, 103, c.shade)}${limb(c, [[50, 86, 5.4], [56, 95, 4.4], [55, 103, 3.4]], c.shade)}${foot(90, 101, c.shade)}${limb(c, [[76, 78, 5.4], [88, 88, 4.4], [89, 100, 3.4]], c.shade)}
      <g class="tail-wag">${[[.3, -80], [1, -88], [1.7, -70], [2.4, -30]].map(([u, a]) => thorn(u, -.8, a, 6)).join("")}${tail}</g>
      ${[[3, -26], [3.5, -20], [4, -12], [4.5, 0], [5, 8]].map(([u, a]) => thorn(u, -.86, a, 11)).join("")}
      ${trunk}
      ${thorn(3.4, -.3, -20)}${thorn(4.1, -.4, -8)}${thorn(4.8, -.35, 6)}${thorn(3.8, .2, -10)}${thorn(4.5, .2, 4)}
      ${foot(33, 106, c.body)}${limb(c, [[38, 86, 7], [28, 95, 5], [32, 105, 3.6]])}${foot(72, 106, c.body)}${limb(c, [[70, 84, 7], [63, 94, 5], [71, 105, 3.6]])}
      ${put(29, 95, -110, skin("M-3 2L0 -6L3 2Z", T, c.line, 1.5))}${put(64, 94, -100, skin("M-3 2L0 -6L3 2Z", T, c.line, 1.5))}
      <g class="head-tilt">
        ${put(80, 50, -24, skin("M-6 4L0 -13L6 4Z", T, c.line, 2))}${put(72, 57, -44, skin("M-4 3L0 -8L4 3Z", T, c.line, 1.8))}
        ${skin("M74 64Q74 48 88 45Q102 43 109 53Q113 62 104 67Q94 73 84 77", c.body, c.line)}
        ${pen("M76 66L92 57", c.shade, 4)}
        ${pen("M110.6 60Q102 66 93 63", c.line, 2)}<circle cx="106.6" cy="54.6" r="1" fill="${c.line}"/>
        ${put(93, 47, 6, skin("M-5 3Q-3 -8 3 -15Q5 -6 5 3Z", T, c.line, 2))}
        ${reye(97, 54, 4.4, GOLD, .62)}
      </g>
    </g>`, "translate(3.9 -1) scale(0.97)");
  },

  // ── Marine Iguana — sunning on a sea rock: heavy body, blunt square face with a white salt cap, tall comb, long flat swimming tail
  marineiguana: (c) => {
    const P = [[10, 102, 2], [14, 86, 5], [22, 76, 7.4], [36, 74, 11], [52, 68, 14], [66, 56, 13.4], [76, 42, 11]], S = spine(P);
    const [tail, trunk] = rope(c, P, { cuts: [2.8], under: [.62, 1, belly(c)], marks: [...each([.8, 1.4, 2, 2.6], band(.13, c.shade)), ...each([3.6, 4.3, 5], spot(-.25, 5, 3.4, c.shade))] });
    const claw = (x, y) => toes(x, y, [45, 15, -15], 7, CLAW, c.line, 2);
    return pet(`
    <path d="M14 108Q16 92 34 90Q52 92 66 88Q90 84 104 96Q110 102 108 108Z" fill="#6d7480" stroke="#3f4550" stroke-width="2.6"/>${pen("M30 98Q38 95 46 98M74 98Q84 94 92 99", "#8d95a3", 2.6)}
    <g class="breathe">
      ${claw(50, 90)}${limb(c, [[46, 78, 6], [50, 89, 4]], c.shade)}${claw(93, 90)}${limb(c, [[72, 62, 6.4], [88, 76, 5], [92, 89, 3.8]], c.shade)}
      <g class="tail-wag">${crest(S, .4, 2.6, 7, () => 5, -1, c.shade, c.line, 1, 2.4)}${tail}</g>
      ${crest(S, 2.9, 6, 10, (t) => 6 + 7 * t, -1, c.shade, c.line, 2, 2.6)}
      ${trunk}
      ${claw(36, 95)}${limb(c, [[42, 74, 9], [30, 84, 6], [35, 94, 4.2]])}${claw(74, 95)}${limb(c, [[66, 64, 8], [64, 80, 5.4], [73, 94, 4.2]])}
      <g class="head-tilt">
        ${crest(S, 5.6, 6, 2, () => 14, -1, c.shade, c.line, 2, 3)}
        ${skin("M66 38Q64 22 78 17Q92 13 102 18Q110 22 109 34Q109 44 100 46Q92 48 85 52", c.body, c.line)}
        <path d="M71 24Q78 14 92 15Q99 15.4 103 19Q96 21.6 90 20Q84 26 78 23Q75 26 71 24Z" fill="#eef0ea" stroke="${c.line}" stroke-width="1.6"/>
        ${pen("M109 36Q99 42 87 37", c.line, 2.2)}${pen("M73 34h.1M77 39h.1M73 42h.1M80 32h.1", c.shade, 4)}<circle cx="105" cy="27" r="1.3" fill="${c.line}"/>
        ${reye(92, 28.6, 4.4, "#c9803a", .64)}
      </g>
    </g>`, "translate(5.9 5.9) scale(0.96)");
  },

  // ── Tuatara — sitting propped on straight forelegs: large plain head, big dark eye, row of soft pale triangles down neck and back
  tuatara: (c) => {
    const P = [[104, 104, 2], [82, 105, 5], [52, 104, 7.6], [24, 99, 9], [20, 84, 12], [36, 72, 15.4], [54, 58, 14.6], [64, 42, 12]], S = spine(P), W = tint(c.body, .65);
    const [tail, trunk] = rope(c, P, { cuts: [3.8], under: [.55, 1, belly(c)], marks: each([.6, 1.2, 1.8, 2.4, 3, 3.6], band(.12, c.shade)) });
    const foot = (x, y, f) => toes(x, y, [40, 12, -16], 5.6, f, c.line, 2.6);
    return pet(`
    ${floorShadow(60, 109, 46)}
    <g class="breathe">
      <g class="tail-wag">${tail}</g>
      ${foot(84, 100, c.shade)}${limb(c, [[64, 62, 6.4], [78, 80, 5.4], [83, 99, 4]], c.shade)}
      ${crest(S, 4.7, 6.9, 8, (t) => 6 + 3 * t, -1, W, c.line, 1, 3.6)}
      ${trunk}
      ${pen("M34 66h.1M42 60h.1M50 52h.1M40 72h.1M48 65h.1M56 58h.1M30 76h.1", W, 3)}
      ${foot(48, 104, c.body)}${skin("M22 84Q30 74 42 80Q52 88 44 97L48 100Q48 107 42 106Q28 106 24 98", c.body, c.line)}
      ${foot(70, 104, c.body)}${limb(c, [[56, 66, 8], [58, 84, 6], [69, 103, 4.2]])}
      <g class="head-tilt">
        ${skin("M52 42Q50 24 66 19Q82 15 96 22Q109 28 111 36Q111 45 98 47Q84 50 74 54", c.body, c.line)}
        <path d="M76 52Q84 49 98 46.4Q109 44 110.6 38Q98 44 84 41Z" fill="${belly(c)}"/>
        ${pen("M110.6 37Q98 44 82 39", c.line, 2.2)}<circle cx="105.6" cy="30.4" r="1.2" fill="${c.line}"/>
        ${pen("M62 38h.1M67 43h.1M60 45h.1M68 34h.1", c.shade, 3.6)}
        ${reye(85, 29.6, 5.6, "#8a5a2b", .66)}${pen("M78 24.6Q84 20.6 91 24", c.line, 2.4)}
      </g>
    </g>`, "translate(1.2 -5.1) scale(0.99)");
  },

  // ── Caiman — small and stocky, low to the ground: short blunt snout shut on its teeth, bony spectacles over the eyes, banded double-combed tail
  caiman: (c) => {
    const P = [[106, 40, 1.4], [112, 56, 4], [108, 74, 7], [94, 84, 10.4], [76, 83, 14], [58, 81, 14.4], [44, 74, 12.6]], S = spine(P);
    const [tail, trunk] = rope(c, P, { cuts: [2.7], under: [-1, -.5, belly(c)], marks: each([.7, 1.3, 1.9, 2.5, 3.2, 3.9, 4.6], band(.13, c.shade, .75, .3)) });
    const claw = (x, y) => toes(x, y, [142, 172, 200], 5.8, CLAW, c.line, 2.2);
    return pet(`
    ${floorShadow(60, 108, 46)}
    <g class="breathe">
      ${claw(29, 102)}${limb(c, [[44, 86, 7], [32, 92, 5.4], [30, 102, 4.2]], c.shade)}${claw(76, 102)}${limb(c, [[84, 88, 7], [74, 94, 5.4], [77, 102, 4.2]], c.shade)}
      <g class="tail-wag">${crest(S, .5, 2.5, 6, () => 5, 1, c.shade, c.line, -1, 3)}${tail}</g>
      ${crest(S, 2.8, 5.4, 8, () => 5, 1, c.shade, c.line, 0, 3.6)}
      ${trunk}
      ${claw(47, 105)}${limb(c, [[52, 84, 9], [61, 95, 6.4], [48, 105, 4.6]])}${claw(89, 105)}${limb(c, [[90, 84, 9], [102, 94, 6], [90, 105, 4.4]])}
      <g class="head-tilt">
        ${skin("M50 88C42 88 30 84 20 80C8 80 3 72 7 63C10 55 20 56 25 54C27 45 32 39 40 39C47 39 51 44 53 50C60 56 64 64 63 74", c.body, c.line)}
        <path d="M50 86.6C40 86 30 82 20 78.6C12 78.6 7.4 75 7 70C18 73 30 71 42 73C50 75 52 80 50 86.6Z" fill="${belly(c)}"/>
        ${pen("M7 69.6C18 73.4 30 69 40 72.6Q45 74 49 71.6", c.line, 2.4)}
        ${[[13, 71], [20, 71.4], [27, 70.8], [34, 71.2]].map(([x, y]) => `<path d="M${x - 2} ${y}h4l-2 5Z" fill="#fffdf4" stroke="${c.line}" stroke-width=".9"/>`).join("")}
        ${pen("M12 60.4h.1", c.line, 3)}${pen("M22 60Q28 60 29.6 54", c.shade, 3)}${pen("M48 64h.1M54 60h.1M55 69h.1M20 65h.1M29 64h.1", c.shade, 3.8)}
        ${reye(37, 49, 5.4, GOLD, .36)}${pen("M29.4 47Q33 40 43 42.6", c.line, 3)}<ellipse cx="42" cy="66" rx="4" ry="2.4" fill="#e8837e" opacity=".45"/>
      </g>
    </g>`, "translate(1.6 0) scale(.97)");
  },

  // ── Snapping Turtle — all head and attitude: low shell with three rows of jagged keels, hooked beak, long saw-toothed tail
  snappingturtle: (c) => {
    const S = spine([[117, 66, 1.6], [115, 80, 4], [106, 91, 6], [92, 92, 7]]), foot = (x, y, f) => toes(x, y, [145, 172, 200], 6.4, CLAW, c.line, 2.4) + limb(c, [[x + 8, y - 20, 9], [x + 9, y - 8, 7.4], [x + 1, y, 5]], f);
    return pet(`
    ${floorShadow(62, 108, 46)}
    <g class="breathe">
      <g class="tail-wag">${crest(S, .4, 1.9, 5, () => 6, 1, c.shade, c.line, 0, 3)}${rope(c, [[117, 66, 1.6], [115, 80, 4], [106, 91, 6], [92, 92, 7]])[0]}</g>
      ${foot(60, 101, c.shade)}${foot(92, 101, c.shade)}
      ${skin("M50 72Q44 62 34 58L28 80Q40 92 56 92Z", c.body, c.line)}${pen("M42 66Q37 74 40 82M48 72Q44 78 46 86", c.line, 1.6, .6)}
      ${skin("M46 86Q42 64 54 54L58 44L66 49L74 40L81 47L90 42L94 52L103 54L102 63L110 70L105 76L108 84Q106 91 96 91Q70 95 50 91Q46 90 46 86Z", c.shade, c.line, 2.6)}
      ${[[62, 66, 8], [79, 62, 9], [95, 68, 7]].map(([x, y, r]) => skin(`M${x - r} ${y + r * .8}L${x - r * .4} ${y - r}L${x + r} ${y + r * .5}Q${x} ${y + r * 1.3} ${x - r} ${y + r * .8}Z`, tint(c.shade, .2), c.line, 1.8)).join("")}
      ${skin("M46 84Q76 86 107 81Q109 91 97 91Q70 95 50 92Q45 90 46 84Z", c.body, c.line, 2.2)}${pen("M60 86v6M74 86v7M88 85v6", c.line, 1.7)}
      ${foot(46, 105, c.body)}${foot(80, 105, c.body)}
      <g class="head-tilt">
        ${skin("M44 60Q42 42 28 40Q14 40 9 52Q7 58 9 64L11 60Q14 64 13 68Q18 82 34 82", c.body, c.line, 2.6)}
        <path d="M13 68Q24 70 32 64Q34 74 30 81Q18 80 13 68Z" fill="${belly(c)}"/>
        ${pen("M10 61Q16 69 32 63.6", c.line, 2.3)}${pen("M36 50h.1M40 58h.1M34 58h.1M38 66h.1M35 72h.1", c.shade, 3.6)}<circle cx="12" cy="51" r="1.2" fill="${c.line}"/>
        ${reye(22, 52, 4.4, "#d9a03c", .5)}${pen("M14.6 48.6L28 46", c.line, 2.8)}
      </g>
    </g>`, "translate(2.1 5.2) scale(0.91)");
  },

  // ── Leatherback Turtle — gliding past, seen from above: teardrop shell with long ridges, enormous swept front flippers, pale-flecked skin
  leatherbackturtle: (c) => {
    const pale = tint(c.body, .65), fleck = (l) => pen(l.map(([x, y]) => `M${x} ${y}h.1`).join(""), pale, 2.4);
    const flip = `${skin("M16 -22C30 -32 46 -26 54 -8C58 4 58 16 54 22C46 14 38 2 18 -4Z", c.body, c.line)}${pen("M26 -20C38 -20 47 -8 51 8", c.shade, 2.4)}${fleck([[29, -13], [36, -9], [42, -3], [46, 4], [34, -17], [24, -10]])}${skin("M9 32C18 34 25 42 24 50C16 50 8 46 4 38Z", c.body, c.line)}${fleck([[14, 39], [18, 44]])}`;
    return pet(`
    <g class="breathe"><g transform="translate(61 61) rotate(24) scale(.92)">
      ${flip}${mirror(flip).replace("translate(120", "translate(0")}
      ${skin("M0 -30C16 -31 27 -20 27 -5C27 15 12 34 0 52C-12 34 -27 15 -27 -5C-27 -20 -16 -31 0 -30Z", c.shade, c.line, 2.6)}
      ${pen("M0 -26V44M-9 -26C-13 -8 -11 14 -3 38M9 -26C13 -8 11 14 3 38M-18 -20C-22 -4 -18 14 -7 32M18 -20C22 -4 18 14 7 32", c.line, 2)}
      ${pen("M-5 -22C-6 -6 -5 8 -3 22M5 -22C6 -6 5 8 3 22M-14.6 -16Q-17 -2 -12 12M14.6 -16Q17 -2 12 12", tint(c.shade, .35), 2.4)}
    </g></g>
    <g class="head-tilt"><g transform="translate(61 61) rotate(24) scale(.92)">
      ${skin("M-9 -27C-15 -36 -15 -48 -7 -54Q0 -59 7 -54C15 -48 15 -36 9 -27Q0 -23 -9 -27Z", c.body, c.line, 2.6)}
      <path d="M0 -39Q2.2 -35 0 -30Q-2.2 -35 0 -39Z" fill="#f2a0a8"/>${pen("M-2.4 -53.6h.1M2.4 -53.6h.1", c.line, 1.8)}${fleck([[-5, -41], [5, -41], [0, -47], [-8, -32], [8, -32]])}
      ${reye(-9.4, -45, 4.4, "#5b4632", .7)}${reye(9.4, -45, 4.4, "#5b4632", .7)}
    </g></g>
    <g fill="none" stroke="#a9d8ea" stroke-width="1.7" opacity=".8"><circle cx="104" cy="22" r="3"/><circle cx="111" cy="12" r="1.8"/></g>`);
  },

  // ── Poison Dart Frog — tiny, slim and upright on stick legs, glossy inky blotches and dark-spotted limbs, big black eye
  poisondartfrog: (c) => {
    const D = "#1f2340", pads = (x, y, f) => toes(x, y, [35, 5, -25], 7, f, c.line, 2) + pen([35, 5, -25].map((a) => `M${f1(x + 8 * Math.cos(a / 57.3))} ${f1(y + 8 * Math.sin(a / 57.3))}h.1`).join(""), D, 4.4);
    return pet(`
    ${floorShadow(58, 108, 40)}
    <g class="breathe">
      ${pads(94, 103, c.shade)}${limb(c, [[76, 68, 5], [89, 80, 3.6], [92, 102, 2.8]], c.shade)}
      ${skin("M18 88Q22 68 42 54Q54 42 64 34Q70 22 84 22Q100 24 108 38Q111 48 103 54Q94 60 88 70Q76 88 54 94Q32 100 20 96Q16 94 18 88Z", c.body, c.line, 2.6)}
      <path d="M107.4 46Q98 54 86 52Q86 66 72 78Q78 77 86 69Q94 58 103 53Q107 50 107.4 46Z" fill="${tint(c.body, .4)}"/>
      <path d="M36 62Q46 58 48 66Q44 76 34 74Q29 68 36 62ZM56 46Q66 42 68 50Q64 58 56 58Q50 52 56 46ZM54 70Q62 66 66 72Q62 82 54 80Q50 76 54 70ZM70 28Q78 23 82 27Q78 34 70 35Q67 32 70 28ZM72 58Q79 56 80 62Q76 68 70 66Q69 61 72 58Z" fill="${D}"/>
      ${pen("M108 44.6Q98 52 86 46", c.line, 2.1)}<circle cx="105" cy="36.6" r="1.1" fill="${c.line}"/>
      <circle cx="92" cy="36" r="6.4" fill="${D}" stroke="${c.line}" stroke-width="2"/><circle cx="90" cy="33.8" r="2" fill="#fff"/><circle cx="94" cy="38.4" r="1" fill="#fff"/>
      ${pads(75, 105, c.body)}${limb(c, [[74, 66, 7], [68, 84, 4.4], [74, 104, 3]])}${pen("M72 76h.1M69 86h.1M72 96h.1", D, 4)}
      ${pads(44, 105, c.body)}
      ${skin("M16 92Q10 76 26 70Q44 70 58 84Q62 92 52 95Q44 97 34 95Q40 98 46 100Q48 107 42 108Q24 108 18 102Q15 98 16 92Z", c.body, c.line)}
      ${pen("M26 80h.1M36 80h.1M46 86h.1M27 91h.1M30 103h.1", D, 5)}
    </g>`, "translate(0 -4)");
  },

  // ── Bullfrog — wide as a cushion, facing us and calling: swollen pale throat, flat grin, big round eardrums behind gold eyes
  bullfrog: (c) => {
    const s = `${toes(16, 104, [175, 135, 95], 8, c.body, c.line, 2.6)}${skin("M34 70Q12 68 9 84Q8 100 18 105Q34 106 44 92Z", c.body, c.line)}${pen("M16 84l7 4M18 77l7 5M18 93l6 2", c.shade, 4)}
      ${toes(42, 106, [165, 120, 75, 40], 7, c.body, c.line, 2.4)}${limb(c, [[36, 82, 8], [31, 94, 6], [41, 105, 4.4]])}`;
    return pet(`
    ${floorShadow(60, 109, 48)}
    <g class="breathe">
      ${skin("M20 86Q22 56 60 52Q98 56 100 86Q94 106 60 106Q26 106 20 86Z", c.body, c.line, 2.6)}
      ${s}${mirror(s)}
      ${skin("M36 68Q32 98 60 100Q88 98 84 68Z", belly(c), c.line)}${pen("M44 82Q48 92 58 94M52 78h.1M68 88h.1M74 80h.1", c.shade, 2.2, .6)}
      <g class="head-tilt">
        ${skin("M16 62Q16 46 30 42Q30 26 44 26Q55 27 57 38H63Q65 27 76 26Q90 26 90 42Q104 46 104 62Q98 78 60 79Q22 78 16 62Z", c.body, c.line, 2.6)}
        <circle cx="27" cy="54" r="6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.8"/><circle cx="93" cy="54" r="6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.8"/><path d="M27 54h.1M93 54h.1" stroke="${tint(c.body, .4)}" stroke-width="4"/>
        <path d="M20 65Q60 77 100 65Q92 77 60 77.6Q28 77 20 65Z" fill="${belly(c)}"/>${pen("M19 63Q40 72 60 72Q80 72 101 63", c.line, 2.5)}
        ${pen("M55 55h.1M65 55h.1", c.line, 2.5)}${pen("M52 46h.1M60 48h.1M68 46h.1", c.shade, 3.4)}
        ${reye(43, 39, 7.8, GOLD, .62)}${reye(77, 39, 7.8, GOLD, .62)}
      </g>
    </g>`, "translate(3 -0.6) scale(0.95)");
  },

  // ── Fire Salamander — seen from above, winding along: dark glossy back with two rows of flame-yellow patches, plump tail, yellow brows
  firesalamander: (c) => {
    const P = [[104, 92, 1.4], [98, 104, 4], [78, 104, 7], [62, 92, 9], [60, 76, 13], [54, 58, 13], [48, 46, 9.6]], Y = "#ffc93a", E = ` stroke="${deepen(c.line, .3)}" stroke-width="1.6"`;
    const legs = [[[62, 64], [80, 58], [88, 48], -60], [[46, 62], [30, 66], [22, 78], 110], [[70, 84], [86, 80], [96, 70], -50], [[52, 86], [36, 88], [30, 100], 110]];
    return pet(`
    ${floorShadow(60, 108, 42)}
    <g class="breathe">
      ${legs.map(([a, b, d, t]) => toes(...d, [t - 45, t - 5, t + 35], 5.4, c.body, c.line, 2.4) + limb(c, [[...a, 6.4], [...b, 4.8], [...d, 3.4]])).join("")}
      ${rope(c, P, { marks: [[.8, spot(0, 3, 2, Y, E)], [1.5, spot(-.2, 4.4, 2.8, Y, E)], [2.2, spot(.3, 4, 2.8, Y, E)], [2.9, spot(-.35, 4.4, 3, Y, E)], [3.5, spot(.45, 5, 3.4, Y, E)], [3.9, spot(-.45, 5.4, 3.4, Y, E)], [4.5, spot(.45, 5, 3.4, Y, E)], [4.9, spot(-.45, 5, 3.4, Y, E)], [5.5, spot(.3, 3.4, 2.6, Y, E)]] })[0]}
      <g class="head-tilt">
        ${skin("M40 48Q25 46 24 30Q26 13 44 12Q62 13 64 30Q64 44 57 48", c.body, c.line, 2.6)}
        <ellipse cx="33" cy="22.6" rx="5.4" ry="3.2" fill="${Y}"${E} transform="rotate(-34 33 22.6)"/><ellipse cx="55" cy="22.6" rx="5.4" ry="3.2" fill="${Y}"${E} transform="rotate(34 55 22.6)"/>
        ${pen("M34 38Q44 44.6 54 38", c.line, 2.2)}${pen("M41.6 34h.1M46.4 34h.1", c.line, 2)}
        ${reye(33.6, 30.6, 4.4, "#a8642c", .8)}${reye(54.4, 30.6, 4.4, "#a8642c", .8)}
      </g>
    </g>`, "translate(0.5 -2.2) scale(0.98)");
  },
};

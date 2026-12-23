// pets-art/reptiles.js — BESPOKE hand-drawn SVG art for the REPTILES & AMPHIBIANS batch (NADO Pets).
// Each value: (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint inside x,y 6..114, feet near y 106.
// Colours come from the coat object c (c.body / c.shade / c.line); fixed accents only for eyes, teeth, claws, tongues.
//
// The animals are drawn as ONE tapered skin: `rope` runs a smooth spine through [x, y, half-width] points, so tail,
// trunk and neck are a single outline. A spine that crosses itself (a coil, a knot) is cut into lengths that are painted
// one after another; a length is open at its start, so no line shows where it carries on from the one before.
// Marks sit ON the spine: u counts spine points (2.5 = halfway between the third and the fourth).
// Animate: the whole pet breathes, with the head (head-tilt) and the tail (tail-wag) nested inside, so nothing drifts apart.
import { INK, floorShadow, belly, tint, deepen, mirror } from "../pets-draw.js";

export const TOOTH = "#fbfbf6", TONGUE = "#e0565b", CLAW = "#efe8d6", GOLD = "#f4c64f";

// ── shared by the three reptile batches (reptiles, reptiles2, snakes2) ─────────────────────────────────────────
export const f1 = (n) => +n.toFixed(1), xy = (p) => `${f1(p[0])} ${f1(p[1])}`;
// every drawing is wrapped once: round pen everywhere, no blanks between the tags (many copies of a pet share a page)
export const pet = (inner, fit) => `<g stroke-linecap="round" stroke-linejoin="round"${fit ? ` transform="${fit}"` : ""}>${inner.replace(/>\s+</g, "><").trim()}</g>`;
// a smooth spine through [x, y, w]; at(u) = the place there: position, half-width, unit direction and right-hand normal
export const spine = (pts) => {
  const g = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  const cr = (u) => { const i = Math.min(pts.length - 2, Math.max(0, Math.floor(u))), t = u - i, a = g(i - 1), b = g(i), d = g(i + 1), e = g(i + 2);
    return [0, 1, 2].map((k) => .5 * (2 * b[k] + (d[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * d[k] - e[k]) * t * t + (3 * b[k] - a[k] - 3 * d[k] + e[k]) * t * t * t)); };
  return { n: pts.length - 1, at: (u) => { const [x, y, w] = cr(u), p = cr(Math.max(0, u - .02)), q = cr(Math.min(pts.length - 1, u + .02));
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L;
    return { x, y, w, ux, uy, off: (o, f = 0) => [x - uy * o * w + ux * f, y + ux * o * w + uy * f] }; } };
};
// one edge of the skin (o = -1 left … 1 right of travel) from a to b as cubics that leave each place in its own direction
const edge = (S, a, b, o, on) => { const n = Math.max(1, Math.ceil(Math.abs(b - a) * 1.2)), q = Array.from({ length: n + 1 }, (_, i) => S.at(a + (b - a) * i / n)), z = b < a ? -1 : 1;
  let d = (on ? "L" : "M") + xy(q[0].off(o));
  for (let i = 1; i <= n; i++) { const p = q[i - 1].off(o), r = q[i].off(o), L = z * Math.hypot(r[0] - p[0], r[1] - p[1]) / 3;
    d += `C${xy(q[i - 1].off(o, L))} ${xy(q[i].off(o, -L))} ${xy(r)}`; }
  return d; };
// a lengthwise strip between two offsets (-1 = left edge of travel, 1 = right edge): bellies, stripes, shade
export const strip = (S, a, b, o0, o1, fill, op = 1) => `<path d="${edge(S, a, b, o0)}${edge(S, b, a, o1, 1)}Z" fill="${fill}"${op < 1 ? ` opacity="${op}"` : ""}/>`;
// the skin itself. o: cuts [u…], under [o0, o1, fill], marks [[u, (S, u) => svg]…]. Returns the lengths, tail first
export const rope = (c, pts, o = {}) => {
  const S = spine(pts), K = [0, ...(o.cuts || []), S.n], fill = o.fill || c.body, lw = o.lw || 2.4;
  return K.slice(1).map((b, i) => { const a = i ? K[i] - .06 : 0, w = f1(S.at(0).w * .99), pen = `fill="none" stroke="${c.line}" stroke-width="${lw}"`;
    const inner = (o.under ? (Array.isArray(o.under[0]) ? o.under : [o.under]) : []).map((q) => strip(S, a, b, ...q)).join("") + (o.marks || []).filter(([u]) => u >= a && (u < b || b === S.n)).map(([u, m]) => m(S, u)).join("");
    if (!i) { const d = edge(S, b, 0, .99) + `A${w} ${w} 0 0 1 ${xy(S.at(0).off(-.99))}` + edge(S, 0, b, -.99).replace(/^M[^C]*/, "");
      return inner ? `<path d="${d}" fill="${fill}"/>${inner}<path d="${d}" ${pen}/>` : `<path d="${d}" ${pen.replace('"none"', `"${fill}"`)}/>`; }
    const l = edge(S, a, b, -.99);
    return `<path d="${l}${edge(S, b, a, .99, 1)}Z" fill="${fill}"/>${inner}<path d="${l}${edge(S, a, b, .99)}" ${pen}/>`; });
};
export const each = (us, m) => us.map((u) => [u, m]);
// marks for `rope`: a cross-band bowed round the body, a spot, a diamond saddle
export const band = (du, fill, f = 1, bow = .35) => (S, u) => { const p = S.at(u - du), q = S.at(u + du), m = (k) => xy(k.off(0, k.w * bow));
  return `<path d="M${xy(p.off(-f))}Q${m(p)} ${xy(p.off(f))}L${xy(q.off(f))}Q${m(q)} ${xy(q.off(-f))}Z" fill="${fill}"/>`; };
export const spot = (off, rx, ry, fill, more = "") => (S, u) => { const p = S.at(u), [x, y] = p.off(off);
  return `<ellipse rx="${rx}" ry="${ry}" transform="translate(${f1(x)} ${f1(y)}) rotate(${Math.round(Math.atan2(p.uy, p.ux) * 57.3)})" fill="${fill}"${more}/>`; };
export const diamond = (du, f, fill, more = "") => (S, u) => `<path d="M${xy(S.at(u - du).off(0))}L${xy(S.at(u).off(-f))}L${xy(S.at(u + du).off(0))}L${xy(S.at(u).off(f))}Z" fill="${fill}"${more}/>`;
// a row of spines standing on one side of the skin (-1 left, 1 right); h(t) is the height along the row
export const crest = (S, a, b, n, h, side, fill, line, lean = 2, wide = 2.4) => `<path d="${Array.from({ length: n }, (_, i) => { const t = n > 1 ? i / (n - 1) : 0, p = S.at(a + (b - a) * t), H = h(t);
  return `M${xy(p.off(side * .8, -wide))}L${xy(p.off(side * (1 + H / p.w), -lean))}L${xy(p.off(side * .8, wide))}`; }).join("")}" fill="${fill}" stroke="${line}" stroke-width="1.6"/>`;
// toes: short fingers fanned out from a point (angles in degrees, 0 = right, 90 = down)
export const toes = (x, y, angs, len, fill, line, w = 2.6) => { const d = angs.map((a) => `M${f1(x)} ${f1(y)}l${f1(len * Math.cos(a / 57.3))} ${f1(len * Math.sin(a / 57.3))}`).join("");
  return `<path d="${d}" fill="none" stroke="${line}" stroke-width="${w + 3}"/><path d="${d}" fill="none" stroke="${fill}" stroke-width="${w}"/>`; };
// a limb: tapered, open where it joins the body
export const limb = (c, pts, fill) => rope({ line: c.line }, [...pts].reverse(), { fill: fill || c.body, lw: 2.2 })[0];
// a reptile's eye: coloured iris, dark pupil (k = its width, small for a slit), catchlight. Reads on any coat
export const reye = (x, y, r, iris = GOLD, k = .6, line = INK) => `<g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="${iris}" stroke="${line}" stroke-width="1.4"/><ellipse cx="${x}" cy="${y}" rx="${f1(r * k)}" ry="${f1(r * .8)}" fill="${INK}"/><circle cx="${f1(x - r * .25)}" cy="${f1(y - r * .35)}" r="${f1(r * .28)}" fill="#fff"/></g>`;
// place a part drawn round its own joint; the animation classes stay on the group outside
export const put = (x, y, rot, inner, sx = 1, sy = 1) => `<g transform="translate(${x} ${y})${rot ? ` rotate(${rot})` : ""}${sx !== 1 || sy !== 1 ? ` scale(${sx} ${sy})` : ""}">${inner}</g>`;
// an outlined shape, a plain line, and the forked tongue
export const skin = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}"/>`;
export const pen = (d, line, w = 1.8, op = 1) => `<path d="${d}" fill="none" stroke="${line}" stroke-width="${w}"${op < 1 ? ` opacity="${op}"` : ""}/>`;
export const tongue = (x, y, dx = 9, dy = 1) => pen(`M${x} ${y}q${f1(dx * .5)} ${dy - 1} ${dx} ${dy}m3 -3l-3 3l3 3`, TONGUE, 1.7);

// a snake's head in side view on the end of a neck at x,y, looking right (sx -1: left) and turned by rot. kind: round
// (big-eyed harmless snakes), slim (cobras and their kin), boa (long square snout), viper (broad jowls, heavy brow, slit pupil);
// nape rounds off the back of the head, for a neck that comes up from below
const SIDE = {
  round: ["M-3 -7Q3 -13.4 14 -12.4Q26 -10 28.4 -1Q27.6 6.6 16 8.8Q5 10 -3 7", [15, -3.4, 4.6, .68], "M27.6 1.6Q18 6 8 3.4"],
  slim: ["M-3 -6.4Q6 -11 17 -10.4Q29 -8 30.6 -1Q30 5.4 18 7.4Q6 8.4 -3 6.4", [16.6, -3, 3.8, .68], "M30 1.4Q19 5 8 3"],
  boa: ["M-3 -7Q5 -13 17 -11.4L28 -8Q32.6 -3 31 4.4Q26 9.4 14 9.4Q4 9.6 -3 7", [18, -3.6, 3.6, .34], "M31.2 2.4Q19 6.4 7 4.4"],
  viper: ["M-3 -6Q-5 -15 6 -15.4Q17 -14.6 28 -6Q32.4 0 28.4 5Q18 8.6 8 13Q-5 14.4 -3 6", [16, -4.4, 3.7, .34], "M29.6 2Q18 6.6 7 5.6"],
};
export const head = (c, x, y, rot, kind, { iris = GOLD, sx = 1, s = 1, before = "", more = "", lick = true, nape = false, fill = c.body } = {}) => { const [d0, [ex, ey, r, k], m] = SIDE[kind], d = nape ? `${d0}Q-11 5 -11 -1Q-10 -7 ${d0.slice(1, 6)}` : d0;
  return `<g class="head-tilt">${put(x, y, rot, `${lick ? tongue(29, 2, 7, 2) : ""}${before}${skin(d, fill, c.line)}${more}${pen(m, c.line, 1.9)}<circle cx="${ex + 9.4}" cy="${ey + .4}" r="1" fill="${c.line}"/>${reye(ex, ey, r, iris, k)}${kind === "viper" ? pen("M9.4 -10.6L22 -5.6", c.line, 2.6) : ""}`, sx * s, s)}</g>`; };
// a snake's head seen from the front, snout toward us; x,y is its middle
const FRONT = {
  viper: ["M-8 -13Q-21 -14 -19 -1Q-13 13 0 14.6Q13 13 19 -1Q21 -14 8 -13Q0 -16 -8 -13Z", 10, -1, 4, .32],
  round: ["M-7 -13Q-16 -9 -15.4 1Q-12 13 0 13.6Q12 13 15.4 1Q16 -9 7 -13Q0 -15 -7 -13Z", 8.4, -1, 4.6, .64],
};
export const face = (c, x, y, kind, { iris = GOLD, s = 1, more = "", brow = kind === "viper", lick = true, fill = c.body } = {}) => { const [d, ex, ey, r, k] = FRONT[kind];
  return `<g class="head-tilt">${put(x, y, 0, `${lick ? `<path d="M0 10V19m-3 3.6l3 -3.6l3 3.6" fill="none" stroke="${TONGUE}" stroke-width="1.7"/>` : ""}${skin(d, fill, c.line, 2.4)}${more}${pen("M-8 7.4Q0 12.4 8 7.4", c.line, 1.9)}${pen("M-2.4 4.4h.1M2.4 4.4h.1", c.line, 1.9)}${reye(-ex, ey, r, iris, k)}${reye(ex, ey, r, iris, k)}${brow ? pen(`M${f1(-ex - 5)} ${f1(ey - 3.4)}Q${f1(-ex - 1)} ${f1(ey - 6)} ${f1(-ex + 4)} ${f1(ey - 4.6)}M${f1(ex + 5)} ${f1(ey - 3.4)}Q${f1(ex + 1)} ${f1(ey - 6)} ${f1(ex - 4)} ${f1(ey - 4.6)}`, c.line, 2.6) : ""}`, s, s)}</g>`; };
// small dots along the body at each place in us, at offset o
export const dots = (S, us, o, fill, w) => pen(us.map((u) => `M${xy(S.at(u).off(o))}h.1`).join(""), fill, w);
// a branch to hold on to
export const bough = (d, w = 7) => `<path d="${d}" fill="none" stroke="#4a3a2c" stroke-width="${w + 3}"/><path d="${d}" fill="none" stroke="#8a6748" stroke-width="${w}"/>`;

export const ART_REPTILES = {
  // ── Green Iguana — profile, chest raised: comb of long spines from nape to tail, big round cheek scale, hanging dewlap, ringed tail
  greeniguana: (c) => {
    const P = [[12, 78, 1.2], [9, 92, 2.4], [18, 103, 3.8], [32, 99, 6], [46, 86, 11], [62, 76, 13.5], [76, 64, 11], [86, 50, 8.5], [90, 40, 8]], S = spine(P);
    const [tail, trunk] = rope(c, P, { cuts: [3.4], under: [.35, 1, belly(c)], marks: each([1.2, 1.9, 2.6, 3.2], band(.16, c.shade)) });
    return pet(`
    ${floorShadow(62, 108, 42)}
    <g class="breathe">
      ${toes(38, 104, [20, 0, -20], 7, c.shade, c.line)}${limb(c, [[50, 86, 6], [46, 95, 4.6], [38, 103, 3]], c.shade)}
      ${toes(86, 102, [35, 5, -20], 6, c.shade, c.line)}${limb(c, [[78, 74, 5], [84, 88, 4], [86, 101, 3]], c.shade)}
      <g class="tail-wag">${tail}</g>
      ${crest(S, 3, 8, 15, (t) => 4 + 9 * t, -1, c.shade, c.line, 5, 2.2)}
      ${trunk}
      ${pen("M58 70q5 5 3 11M68 62q5 4 4 10", c.shade, 2.2, .8)}
      ${toes(58, 105, [18, 0, -18], 8, c.body, c.line)}${limb(c, [[50, 84, 9], [60, 94, 5.6], [57, 104, 3.4]])}
      ${toes(76, 105, [18, 0, -18], 7, c.body, c.line)}${limb(c, [[74, 76, 7], [71, 90, 4.8], [75, 104, 3.2]])}
      <g class="head-tilt">
        ${skin("M88 48Q86 66 92 72Q95 68 96 71Q98 66 100 68Q103 60 104 50Z", c.shade, c.line, 2.2)}
        ${skin("M81 46Q79 30 88 25Q97 20 106 28Q113 33 113 41Q113 48 105 50Q96 53 92 52", c.body, c.line)}
        ${pen("M112 43Q104 47 97 44", c.line, 1.8)}
        <circle cx="91" cy="45" r="4.6" fill="${tint(c.body, .5)}" stroke="${c.line}" stroke-width="1.5"/>
        <circle cx="109" cy="35" r="1.1" fill="${c.line}"/>
        ${reye(98, 34, 4.4)}
      </g>
    </g>`, "translate(2.5 0.1) scale(0.96)");
  },

  // ── Chameleon — tall leaf-shaped body on a branch, helmet casque, turret eye, mitten feet, tail rolled in a tight spiral
  chameleon: (c) => {
    const grip = (x, f) => skin(`M${x - 6} 93Q${x - 7} 104 ${x - 2} 105Q${x} 100 ${x} 96Q${x + 1} 103 ${x + 5} 103Q${x + 7} 97 ${x + 5} 91Z`, f, c.line, 2);
    const T = rope(c, [[19, 86, 1], [20, 82, 1.6], [25, 83, 2.2], [26, 90, 2.8], [19, 95, 3.4], [12.5, 87, 4.2], [14, 74, 5.2], [25, 65, 7], [38, 62, 10]], { marks: each([4.5, 5.3, 6.1, 6.9], band(.14, c.shade)) });
    const S = spine([[26, 60, 3], [38, 46, 3], [54, 38, 3], [70, 39, 3], [80, 46, 3]]);
    return pet(`
    <path d="M12 104Q56 96 108 101" fill="none" stroke="#4d3623" stroke-width="9"/><path d="M12 104Q56 96 108 101" fill="none" stroke="#8a6540" stroke-width="5"/>
    <g class="breathe">
      ${limb(c, [[46, 72, 5], [54, 82, 3.6], [52, 94, 3]], c.shade)}${grip(52, c.shade)}
      ${limb(c, [[74, 68, 5], [84, 80, 3.6], [82, 93, 3]], c.shade)}${grip(82, c.shade)}
      <g class="tail-wag">${T[0]}</g>
      ${crest(S, .2, 4, 14, () => 5, -1, c.shade, c.line, 2, 2.2)}
      ${skin("M28 73Q26 52 42 43Q58 33 74 40Q86 46 84 60Q80 76 62 80Q44 83 28 73Z", c.body, c.line)}
      <path d="M31 72Q48 80 64 77Q78 73 82 61Q70 70 56 70Q42 71 31 67Z" fill="${belly(c)}"/>
      ${pen("M42 47Q39 56 42 66M54 41Q51 52 54 66M66 40Q64 52 67 64", c.shade, 4.4)}
      ${limb(c, [[38, 66, 7], [32, 80, 4.4], [37, 94, 3.2]])}${grip(37, c.body)}
      ${limb(c, [[70, 62, 6], [64, 78, 4], [68, 93, 3]])}${grip(67, c.body)}
      <g class="head-tilt">
        ${skin("M76 62Q70 50 71 40Q71 24 80 17Q88 24 98 34Q110 43 112 52Q111 58 104 59Q92 65 82 66Q78 66 76 62", c.body, c.line)}
        ${pen("M80 18Q80 30 84 36M111 52Q102 56 90 54", c.line, 1.8)}
        <path d="M74 38Q74 27 79 22Q79 31 81 37Z" fill="${c.shade}"/>
        <circle cx="92" cy="43" r="8.4" fill="${c.shade}" stroke="${c.line}" stroke-width="2"/><circle cx="93" cy="43" r="5.4" fill="${tint(c.body, .45)}"/>
        ${reye(94, 43, 3.4, GOLD, .75)}
      </g>
    </g>`, "translate(1.4 4.7) scale(0.98)");
  },

  // ── Gecko — seen from above, climbing: splayed legs, fan toes with round pads, fat banded tail, huge slit eyes
  gecko: (c) => {
    const pad = (x, y, a) => { const p = [-64, -22, 22, 64].map((k) => [f1(x + 8 * Math.cos((a + k) / 57.3)), f1(y + 8 * Math.sin((a + k) / 57.3))]);
      return toes(x, y, [-64, -22, 22, 64].map((k) => a + k), 6, c.body, c.line, 2) + p.map(([X, Y]) => `<circle cx="${X}" cy="${Y}" r="3" fill="${tint(c.body, .45)}" stroke="${c.line}" stroke-width="1.6"/>`).join(""); };
    const leg = (x, y, kx, ky, fx, fy, a) => pad(fx, fy, a) + limb(c, [[x, y, 5.4], [kx, ky, 4.2], [fx, fy, 3.4]]);
    const [tail, trunk] = rope(c, [[92, 106, 1.4], [82, 108, 3.6], [71, 102, 6.6], [64, 92, 7], [60, 82, 7], [58, 70, 13.6], [58, 56, 13.6], [60, 45, 11]], { cuts: [3.5], marks: [...each([.8, 1.7, 2.6, 3.4], band(.17, c.shade)), ...each([5, 5.8, 6.5], band(.16, c.shade, .62))] });
    return pet(`
    <g class="breathe">
      ${leg(48, 54, 32, 58, 23, 47, -110)}${leg(68, 54, 86, 57, 97, 47, -70)}
      ${leg(50, 76, 34, 74, 24, 87, 120)}${leg(67, 76, 84, 72, 95, 84, 55)}
      <g class="tail-wag">${tail}</g>
      ${trunk}
      <g class="head-tilt">
        ${skin("M49 52Q38 46 38 33Q40 24 49 18Q60 8 71 18Q80 24 82 33Q82 46 71 52Q60 57 49 52Z", c.body, c.line)}
        <path d="M52 20Q60 13 68 20Q66 27 60 27Q54 27 52 20Z" fill="${tint(c.body, .4)}"/>
        ${[[54, 47], [60, 44], [66, 47], [60, 37]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="${c.shade}"/>`).join("")}
        <circle cx="57" cy="17.5" r="1" fill="${c.line}"/><circle cx="63" cy="17.5" r="1" fill="${c.line}"/>
        ${reye(43.5, 32, 7.4, GOLD, .34)}${reye(76.5, 32, 7.4, GOLD, .34)}
        ${pen("M52 25Q60 32 68 25", c.line, 1.8)}
      </g>
    </g>`, "translate(0 -1.8)");
  },

  // ── Komodo Dragon — huge heavy-shouldered monitor on the prowl: long flat head on a thick folded neck, bowed legs, long claws, yellow tongue
  komododragon: (c) => {
    const P = [[13, 56, 1.4], [10, 72, 3.6], [16, 86, 6.4], [29, 85, 10], [43, 78, 13.4], [58, 75, 14.4], [71, 69, 13], [80, 58, 10.4], [86, 49, 9.4]];
    const claw = (x, y) => toes(x, y, [35, 8, -18], 6.5, CLAW, c.line, 2);
    const [tail, trunk] = rope(c, P, { cuts: [3.2], under: [.5, 1, tint(c.body, .4)] });
    return pet(`
    ${floorShadow(60, 108, 46)}
    <g class="breathe">
      ${claw(51, 101)}${limb(c, [[50, 84, 7], [58, 92, 5.4], [51, 101, 4]], c.shade)}
      ${claw(93, 101)}${limb(c, [[78, 74, 7], [90, 86, 5.2], [91, 100, 4]], c.shade)}
      <g class="tail-wag">${tail}</g>
      ${trunk}
      ${pen("M36 71h.1M44 68h.1M52 65h.1M60 64h.1M68 60h.1M46 76h.1M55 73h.1M64 71h.1M73 65h.1M30 79h.1M75 51h.1", c.shade, 4)}
      ${pen("M71 79Q78 71 76 62M77 74Q83 67 81 58", c.line, 1.6, .7)}
      ${claw(34, 105)}${limb(c, [[42, 82, 11], [28, 92, 7], [34, 105, 4.6]])}
      ${claw(72, 105)}${limb(c, [[68, 78, 9], [62, 91, 6], [71, 105, 4.4]])}
      <g class="head-tilt">
        <path d="M107 50Q111 53 108 58Q105 62 108 67M108 58Q103 61 102 65" fill="none" stroke="#f0c84a" stroke-width="2.2"/>
        ${skin("M77 49Q76 36 86 32Q95 29 104 35Q113 39 113 45Q112 50 103 51Q94 55 87 58", c.body, c.line)}
        <path d="M89 55Q102 52 111 46Q100 49 91 47Z" fill="${tint(c.body, .4)}"/>
        ${pen("M111.5 45.6Q100 49 91 45", c.line, 2)}${pen("M88 35Q93 31.6 98 35.4", c.line, 2.6)}
        <circle cx="108.5" cy="40.5" r="1.3" fill="${c.line}"/>
        ${reye(93.5, 39, 3.4, "#e09a35", .6)}
      </g>
    </g>`, "translate(2.6 -0.6) scale(0.96)");
  },

  // ── Crocodile — low and long on splayed legs, narrow snout gaping on a row of teeth, saw-edged tail swept up behind
  crocodile: (c) => {
    const P = [[14, 30, 1.2], [7, 44, 3.2], [8, 62, 5], [18, 77, 7.4], [34, 82, 10.4], [50, 81, 12.4], [64, 78, 12], [76, 74, 10.4]], S = spine(P);
    const [tail, trunk] = rope(c, P, { cuts: [3.4], under: [.36, 1, belly(c)] });
    const foot = (x, y, f) => toes(x, y, [25, 0, -20], 6, f, c.line, 2.6);
    const teeth = (n, x0, dx, y0, dy, h) => `<path d="${Array.from({ length: n }, (_, i) => `M${f1(x0 + i * dx)} ${f1(y0 + i * dy)}l1.8 ${h}l1.8 ${-h}Z`).join("")}" fill="${TOOTH}" stroke="${c.line}" stroke-width=".9"/>`;
    return pet(`
    ${floorShadow(56, 107, 46)}
    <g class="breathe">
      ${foot(20, 102, c.shade)}${limb(c, [[32, 84, 7], [23, 92, 5], [19, 102, 3.8]], c.shade)}${foot(82, 101, c.shade)}${limb(c, [[70, 82, 6], [82, 90, 4.6], [81, 101, 3.6]], c.shade)}
      <g class="tail-wag">${crest(S, .5, 3.3, 8, (t) => 4 + 2 * t, -1, c.shade, c.line, 2, 3)}${tail}</g>
      ${crest(S, 3.5, 6.4, 9, () => 5.4, -1, c.shade, c.line, 1, 3)}
      ${trunk}
      ${pen("M33 77h.1M41 75h.1M49 74h.1M57 72h.1M36 84h.1M45 82h.1M54 81h.1M62 79h.1", c.shade, 4.6)}
      ${foot(35, 105, c.body)}${limb(c, [[42, 86, 9], [31, 95, 6], [34, 105, 4]])}${foot(68, 105, c.body)}${limb(c, [[64, 84, 7.6], [58, 95, 5], [67, 105, 3.8]])}
      <g class="head-tilt">
        ${skin("M68 84Q76 93 92 91Q106 90 113 84Q115 80 110 79Q98 81 82 74Z", tint(c.body, .5), c.line)}
        ${skin("M80 74Q96 82 109 80L106 70L84 66Z", "#a8434b", "none", 0)}
        ${teeth(6, 87, 4.2, 80.2, .1, -5)}
        ${skin("M68 84Q63 68 69 61Q69 52 77 51Q85 51 87 58Q97 59 105 54Q113 51 115 57Q116 63 109 65Q98 71 86 70Q79 72 78 77", c.body, c.line)}
        ${teeth(6, 86, 4.3, 70, -.9, 5.4)}
        ${pen("M107 56.6q2.4 -2 4.6 .2", c.line, 2)}${pen("M91 63h.1M98 62h.1M73 71h.1M71 77h.1M79 65h.1", c.shade, 3.4)}
        ${reye(77, 58.4, 4.8, GOLD, .34)}${pen("M71.4 54.4Q77 50.6 83 54.6", c.line, 2.6)}
      </g>
    </g>`, "translate(6.4 2.4) scale(.93)");
  },

  // ── Alligator — seen from above on the move: broad round snout edged with teeth, eyes on bumps, rows of scutes, tail in an S
  alligator: (c) => {
    const P = [[93, 9, 1.3], [105, 21, 3.4], [107, 38, 6], [96, 53, 9], [80, 62, 13], [63, 69, 15], [48, 79, 12]], S = spine(P), dk = deepen(c.shade, .15);
    const rows = [-.55, 0, .55].flatMap((o) => each([2.9, 3.35, 3.8, 4.25, 4.7, 5.15, 5.6], spot(o, 2.9, 2.2, c.shade, ` stroke="${dk}" stroke-width="1.2"`)));
    const leg = (pts, a, near) => toes(...pts[2].slice(0, 2), [a - 40, a - 13, a + 13, a + 40], 6.4, near, c.line, 2.4) + limb(c, pts, near);
    return pet(`
    <g class="breathe">
      ${leg([[60, 62, 7], [46, 50, 5.4], [33, 55, 4]], 175, c.body)}${leg([[68, 78, 7], [82, 90, 5.4], [74, 104, 4]], 110, c.body)}${leg([[84, 52, 7], [72, 37, 5.2], [59, 37, 3.8]], 190, c.body)}${leg([[92, 60, 7], [108, 70, 5.2], [106, 84, 3.8]], 100, c.body)}
      ${rope(c, P, { marks: [...rows, ...each([.8, 1.2, 1.6, 2, 2.4], band(.07, dk, 1, .5))] })[0]}
      ${crest(S, .5, 2.7, 8, () => 3.6, -1, c.shade, c.line, 1, 2.2)}
      <g class="head-tilt">${put(47, 78, 138, `
        <path d="M10 -13l2 -5.4l3 4.4M18 -11.6l2.4 -5.2l2.8 4.6M26 -11.6l3 -4.6l2 5M10 13l2 5.4l3 -4.4M18 11.6l2.4 5.2l2.8 -4.6M26 11.6l3 4.6l2 -5" fill="${TOOTH}" stroke="${c.line}" stroke-width="1.3"/>
        ${skin("M-9 -11Q-2 -17 7 -14Q18 -12 28 -13Q41 -12 41 0Q41 12 28 13Q18 12 7 14Q-2 17 -9 11", c.body, c.line)}
        ${pen("M12 -5L26 -6M12 5L26 6M19 0H27M-5 -5h.1M-5 5h.1", c.shade, 2.8)}
        <circle cx="6" cy="-9.4" r="7" fill="${c.body}" stroke="${c.line}" stroke-width="2.2"/><circle cx="6" cy="9.4" r="7" fill="${c.body}" stroke="${c.line}" stroke-width="2.2"/>
        <ellipse cx="35.4" cy="-4" rx="2" ry="1.5" fill="${c.line}"/><ellipse cx="35.4" cy="4" rx="2" ry="1.5" fill="${c.line}"/>`)}
        ${reye(49.4, 89.4, 5, GOLD, .36)}${reye(36.8, 75.4, 5, GOLD, .36)}</g>
    </g>`, "translate(-1.8 0)");
  },

  // ── Tortoise — high domed shell of ringed scutes on four elephant legs, long wrinkled neck, kind old face with a beak
  tortoise: (c) => {
    const leg = (x, y, f) => skin(`M${x - 9} ${y - 22}Q${x - 9} ${y - 6} ${x - 8} ${y}Q${x} ${y + 3} ${x + 8} ${y}Q${x + 7} ${y - 8} ${x + 9} ${y - 22}`, f, c.line) + skin(`M${x - 5} ${y + 1}v-3.6m4.6 4.2v-3.8m4.6 3.2v-3.6`, "none", CLAW, 2.6);
    const scute = (d, d2) => skin(d, tint(c.shade, .12), c.line, 2) + skin(d2, tint(c.body, .28), "none", 0);
    return pet(`
    ${floorShadow(56, 108, 44)}
    <g class="breathe">
      <g class="tail-wag">${skin("M18 84Q8 86 8 94Q14 94 22 91", c.body, c.line, 2.2)}</g>
      ${leg(40, 102, c.shade)}${leg(78, 102, c.shade)}
      ${skin("M74 86Q82 76 87 64Q88 52 92 50Q106 56 104 66Q100 86 84 94Z", c.body, c.line)}
      ${pen("M90 76Q95 77 99 80M87 82Q92 84 95 87", c.line, 1.6, .6)}
      ${leg(27, 105, c.body)}${leg(66, 105, c.body)}
      ${skin("M14 84Q12 48 34 34Q50 26 66 34Q88 48 87 82Q88 88 80 89Q50 94 20 90Q13 89 14 84Z", c.shade, c.line, 2.6)}
      ${scute("M37 52L50 45L64 52L62 68L50 73L38 68Z", "M43 55L50 51L58 55L57 64L50 67L43 64Z")}
      ${scute("M50 45L44 32Q57 28 66 35L64 52Z", "M52 41L50 34Q57 33 62 38L60 46Z")}
      ${scute("M37 52L24 46Q30 36 44 32L50 45Z", "M36 47L29 45Q34 39 41 37L44 44Z")}
      ${scute("M37 52L38 68L20 74L16 66Q18 54 24 46Z", "M32 54L33 64L23 67L21 64Q22 57 26 52Z")}
      ${scute("M64 52L66 35Q78 44 83 58L78 70L62 68Z", "M68 53L69 43Q75 49 78 58L74 65L67 63Z")}
      ${skin("M14 82Q15 78 20 78Q50 84 81 77Q87 78 87 83Q87 88 80 89Q50 94 20 90Q14 89 14 82Z", c.body, c.line)}
      ${pen("M32 81v10M50 82v10M68 81v9", c.line, 1.8)}
      <g class="head-tilt">
        ${skin("M88 62Q84 50 88 42Q94 34 104 38Q113 43 112 53Q111 61 104 62Q104 66 102 69", c.body, c.line)}
        ${pen("M111 54Q106 58 99 55", c.line, 2)}
        ${pen("M90 60h.1M94 63h.1M92 66h.1", c.shade, 3)}
        <circle cx="108.6" cy="46.6" r="1.1" fill="${c.line}"/>
        ${reye(100.5, 47.5, 3.8, "#8a5a2b", .65)}${pen("M95.4 43.6Q100 40.4 105 43.4", c.line, 2.4)}
      </g>
    </g>`, "translate(1.2 -2.4) scale(0.98)");
  },

  // ── Egyptian Cobra — reared from a low coil, seen from the front: broad smooth hood with dark throat bands, small calm head
  cobra: (c) => {
    const P = [[108, 100, 1.4], [96, 105, 4], [70, 105, 6.6], [36, 104, 8], [20, 94, 8.4], [36, 84, 8.6], [66, 83, 9], [88, 91, 9], [80, 100, 8.6], [62, 97, 8.6], [58, 82, 8.8], [60, 62, 9]];
    const R = rope(c, P, { cuts: [4, 7.4], marks: [...each([2.2, 3.2, 4.2, 5.3, 6.4], band(.2, c.shade)), ...each([9.6, 10.1, 10.6], band(.07, belly(c), .8, -.4))] });
    return pet(`
    ${floorShadow(60, 108, 46)}
    <g class="breathe">
      ${R.join("")}
      <g class="head-tilt">
        ${skin("M52 74Q46 66 36 56Q28 44 38 30Q48 20 60 20Q72 20 82 30Q92 44 84 56Q74 66 68 74Q60 80 52 74Z", c.body, c.line)}
        <path d="M54 73Q46 60 43 48Q43 32 60 30Q77 32 77 48Q74 60 66 73Q60 77 54 73Z" fill="${belly(c)}"/>
        <path d="M43.6 45Q60 52 76.4 45L76.8 51Q60 59 43.4 51Z" fill="${c.shade}"/><path d="M45.6 58Q60 64 74.4 58L72.4 62.4Q60 68 47.6 62.4Z" fill="${c.shade}"/>
        ${pen("M50 69Q60 73 70 69", c.shade, 1.6)}
        ${tongue(60, 39, 0, 7).replace("m3 -3l-3 3l3 3", "m-3 4l3 -4l3 4")}
        ${skin("M46 24Q45 13 54 9.6Q60 8 66 9.6Q75 13 74 24Q73 33 66 37Q60 40 54 37Q47 33 46 24Z", c.body, c.line)}
        ${pen("M53 31Q60 37 67 31", c.line, 1.8)}<circle cx="57.4" cy="28" r=".9" fill="${c.line}"/><circle cx="62.6" cy="28" r=".9" fill="${c.line}"/>
        ${reye(52.4, 22.5, 3.9, GOLD, .6)}${reye(67.6, 22.5, 3.9, GOLD, .6)}
      </g>
    </g>`, "translate(3 1.7) scale(0.94)");
  },

  // ── Python — a great heap of thick coils with ringed oval blotches, long blunt head resting on top
  python: (c) => {
    const saddle = (S, u) => spot(0, 8.4, 7.4, c.shade, ` stroke="${c.line}" stroke-width="1.6"`)(S, u) + spot(-.1, 4, 2.6, tint(c.body, .4))(S, u);
    const P = [[110, 96, 1.6], [101, 102, 5], [80, 100, 9], [48, 100, 10.6], [19, 92, 11], [22, 77, 11], [52, 80, 11.4], [88, 81, 11.4], [97, 68, 11], [76, 57, 11], [44, 60, 11], [27, 52, 10.6], [38, 41, 10], [57, 41, 9.4], [73, 41, 8.4]];
    return pet(`
    ${floorShadow(60, 109, 48)}
    <g class="breathe">
      <g>${rope(c, P, { cuts: [4.6, 7.6, 10.6], marks: each([1.7, 2.5, 3.2, 4, 5.2, 6, 6.8, 7.7, 8.7, 9.5, 10.3, 11.3, 12.3, 13.2], saddle) }).join("")}</g>
      <g class="head-tilt">
        ${put(-5, -1, 0, `
          ${tongue(108, 42, 6, 3)}
          ${skin("M74 34Q84 28 95 30Q106 32 110 38Q111 44 104 47Q92 52 82 51Q76 51 74 49", c.body, c.line)}
          <path d="M76 45Q86 43 94 37L98 41Q90 47 78 49Z" fill="${c.shade}"/>
          ${pen("M109 42.4Q98 47 86 46", c.line, 1.9)}<circle cx="106" cy="36.4" r="1.1" fill="${c.line}"/>
          ${reye(95, 37, 3.9, GOLD, .34)}`)}
      </g>
    </g>`, "translate(3.5 -1.8) scale(0.96)");
  },

  // ── Rattlesnake — coiled to strike: diamond chain down the back, raised S neck, arrow head, ringed tail with an upright rattle
  rattlesnake: (c) => {
    const dia = (S, u) => diamond(.36, .86, belly(c))(S, u) + diamond(.27, .64, c.shade)(S, u);
    const P = [[97, 74, 3], [95, 88, 4.6], [84, 101, 7], [54, 104, 9], [24, 97, 9.6], [22, 83, 9.6], [52, 86, 10], [84, 86, 10], [84, 73, 9.4], [60, 70, 9], [44, 64, 8], [44, 50, 7], [56, 42, 6.6], [66, 32, 6.4]];
    const R = rope(c, P, { cuts: [1.7, 5, 8.2], marks: [...each([.3, .8, 1.3], band(.1, c.line)), ...each([2.3, 3.1, 3.9, 4.7, 5.6, 6.4, 7.2, 8.4, 9.2, 10, 10.8, 11.6, 12.4], dia)] });
    const rattle = [0, 1, 2, 3, 4].map((i) => skin(`M${93 + i * .5} ${72 - i * 6.4}q-1.4 -5 1.6 -6.4h${f1(5 - i * .7)}q3 1.4 1.6 6.4Z`, i % 2 ? "#cdb98c" : "#e6d6ac", c.line, 1.7)).reverse().join("");
    return pet(`
    ${floorShadow(58, 109, 45)}
    <g class="breathe">
      <g class="tail-wag">${rattle}${R[0]}</g>
      ${R.slice(1).join("")}
      <g class="head-tilt">
        ${tongue(94, 28, 8, 2)}
        ${skin("M62 28Q63 17 73 14Q83 14 92 21Q98 25 95 30Q90 34 80 34Q74 40 66 39Q61 36 62 28Z", c.body, c.line)}
        <path d="M66 33Q74 29 84 23L88 27Q78 33 70 37Z" fill="${c.shade}"/>
        ${pen("M95 28.6Q88 32 78 32", c.line, 1.8)}${pen("M76 17L87 21.4", c.line, 2.8)}<circle cx="92" cy="24" r="1" fill="${c.line}"/>
        ${reye(82, 23.4, 3.5, GOLD, .34)}
      </g>
    </g>`, "translate(3.7 -3.7) scale(0.98)");
  },

  // ── Sea Snake — swimming in long waves, ringed from head to a broad flat oar of a tail, a few bubbles
  seasnake: (c) => {
    const P = [[12, 14, 5], [15, 26, 11], [23, 41, 9], [30, 54, 4.4], [30, 70, 7.6], [42, 88, 9.4], [58, 80, 10], [62, 60, 9.6], [74, 46, 8.8], [88, 50, 7.6], [97, 60, 6.6]];
    return pet(`
    <g class="breathe">
      ${rope(c, P, { under: [-1, -.45, belly(c)], marks: each([.5, 1.2, 1.9, 2.6, 3.3, 4, 4.7, 5.4, 6.1, 6.8, 7.5, 8.2, 8.8], band(.18, c.shade)) }).join("")}
      <g class="head-tilt">
        ${tongue(107, 73, 1, 6).replace("m3 -3l-3 3l3 3", "m-3 3.4l3 -3.4l3 3.4")}
        ${skin("M91 63Q94 54 103 56Q111 60 112 68Q112 75 105 75Q96 75 91 66Z", c.body, c.line)}
        <path d="M107 60Q111 64 110.6 68Q110 73.4 105 73.6Q108 68 104 62Z" fill="${c.shade}"/>
        ${pen("M110 72Q104 73 100 69.6", c.line, 1.7)}
        ${reye(102.4, 64, 3.7, GOLD, .6)}
      </g>
    </g>
    <g fill="none" stroke="#a9d8ea" stroke-width="1.8" opacity=".8"><circle cx="103" cy="42" r="3"/><circle cx="109" cy="32" r="2"/><circle cx="99" cy="28" r="1.4"/></g>`, "translate(4.8 17) scale(0.95)");
  },

  // ── Common Frog — sitting in side view: humped back, long folded hind leg, dark mask behind the eye, pale throat, webbed feet
  frog: (c) => {
    return pet(`
    ${floorShadow(60, 108, 42)}
    <g class="breathe">
      ${toes(97, 103, [30, 5, -20], 7, c.shade, c.line)}${limb(c, [[78, 80, 6], [90, 91, 4], [95, 102, 3]], c.shade)}
      ${skin("M22 92Q24 72 40 58Q52 44 68 38Q74 26 84 28Q94 30 96 40Q108 46 111 54Q112 62 102 66Q96 82 82 92Q60 102 34 102Q24 100 22 92Z", c.body, c.line, 2.6)}
      <path d="M109.6 57Q104 63 88 62Q78 62 74 60Q72 80 56 98Q72 97 81 91Q95 81 101 65.4Q109 63 109.6 57Z" fill="${belly(c)}"/>
      ${pen("M52 52Q40 62 33 76", tint(c.body, .4), 3)}
      ${pen("M58 58h.1M48 68h.1M64 72h.1M54 80h.1", c.shade, 6)}${pen("M62 48h.1M42 78h.1", c.shade, 4)}
      <path d="M78 48Q70 50 66 62Q72 64 82 56Z" fill="${c.shade}"/>
      ${pen("M110.4 55.6Q100 62 80 60", c.line, 2)}<circle cx="104" cy="49" r="1.2" fill="${c.line}"/>
      ${reye(84.5, 39.5, 6.6, GOLD, .6)}
      ${toes(82, 104, [28, 4, -20], 7, c.body, c.line)}${limb(c, [[76, 78, 8], [72, 92, 4.8], [80, 103, 3.4]])}
      ${toes(48, 105, [18, 0, -16], 13, c.body, c.line, 2.8)}
      ${skin("M14 94Q12 78 26 72Q42 68 56 80Q62 88 52 94Q44 98 32 96Q42 101 50 102Q51 108 46 108Q26 109 18 104Q14 100 14 94Z", c.body, c.line)}
      ${pen("M27 80l5 5M36 77l4 6M46 79l2 6", c.shade, 3.8)}
    </g>`, "translate(0 -4.5)");
  },

  // ── Tree Frog — sitting up, facing us: enormous red eyes with slit pupils, slim limbs, big orange toe discs
  treefrog: (c) => {
    const D = "#f0923a", pads = (x, y, a, r = 3) => { const q = [-48, 0, 48].map((k) => [f1(x + 8 * Math.cos((a + k) / 57.3)), f1(y + 8 * Math.sin((a + k) / 57.3))]);
      return toes(x, y, [-48, 0, 48].map((k) => a + k), 6.4, D, c.line, 2) + q.map(([X, Y]) => `<circle cx="${X}" cy="${Y}" r="${r}" fill="${D}" stroke="${c.line}" stroke-width="1.6"/>`).join(""); };
    const back = `${pads(18, 101, 150)}${limb(c, [[44, 88, 7], [21, 73, 5.4], [32, 91, 4.2], [20, 100, 3]])}`, front = `${pads(38, 100, 112)}${limb(c, [[44, 74, 5.4], [32, 82, 4], [38, 98, 3]])}`;
    return pet(`
    ${floorShadow(60, 109, 42)}
    <g class="breathe">
      ${back}${mirror(back)}
      ${skin("M38 62Q34 84 46 98Q60 106 74 98Q86 84 82 62Z", c.body, c.line)}
      <path d="M46 70Q44 86 52 96Q60 100 68 96Q76 86 74 70Z" fill="${belly(c)}"/>
      ${pen("M41 74l4 3M40 82l5 2M79 74l-4 3M80 82l-5 2", "#5aa9e0", 3.4)}
      ${front}${mirror(front)}
      <g class="head-tilt">
        ${skin("M30 56Q24 38 34 28Q44 20 52 28Q60 25 68 28Q76 20 86 28Q96 38 90 56Q82 76 60 76Q38 76 30 56Z", c.body, c.line, 2.6)}
        <path d="M34 61Q60 72 86 61Q78 74.4 60 74.6Q42 74.4 34 61Z" fill="${belly(c)}"/>
        ${pen("M33 58Q46 68 60 68Q74 68 87 58", c.line, 2.2)}
        ${pen("M57 52h.1M63 52h.1", c.line, 2.4)}
        ${reye(38, 40, 10.4, "#e2473c", .28)}${reye(82, 40, 10.4, "#e2473c", .28)}
      </g>
    </g>`, "translate(1.2 -3.2) scale(0.98)");
  },

  // ── Common Toad — dumpy and low, seen from the front: warts, swollen glands behind copper half-closed eyes, wide flat frown-smile, stubby turned-in feet
  toad: (c) => {
    const wart = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${tint(c.body, .25)}" stroke="${c.shade}" stroke-width="1.8"/>`;
    const side = `${toes(20, 103, [170, 130, 90], 6, c.body, c.line, 3)}${skin("M34 74Q12 76 12 92Q14 104 30 104Q42 100 42 88Z", c.body, c.line)}${wart(22, 88, 3)}${wart(29, 81, 2.2)}
      ${toes(44, 105, [150, 105, 60], 6, c.body, c.line, 3)}${limb(c, [[42, 86, 8], [36, 95, 6], [44, 104, 4.6]])}`;
    return pet(`
    ${floorShadow(60, 109, 46)}
    <g class="breathe">
      ${skin("M22 90Q22 50 60 46Q98 50 98 90Q92 106 60 106Q28 106 22 90Z", c.body, c.line, 2.6)}
      <path d="M36 80Q40 103 60 104Q80 103 84 80Z" fill="${belly(c)}"/>
      ${pen("M46 92h.1M56 97h.1M66 93h.1M74 90h.1", c.shade, 2.6, .8)}
      ${side}${mirror(side)}
      <g class="head-tilt">
        ${skin("M24 70Q22 58 34 54Q32 40 44 38Q52 38 55 46H65Q68 38 76 38Q88 40 86 54Q98 58 96 70Q92 86 60 87Q28 86 24 70Z", c.body, c.line, 2.6)}
        <ellipse cx="30" cy="65" rx="4" ry="6.6" fill="${c.shade}" transform="rotate(20 30 65)"/><ellipse cx="90" cy="65" rx="4" ry="6.6" fill="${c.shade}" transform="rotate(-20 90 65)"/>
        ${pen("M28 73Q42 80 60 79Q78 80 92 73", c.line, 2.4)}
        ${pen("M56.6 64h.1M63.4 64h.1", c.line, 2.4)}
        ${wart(60, 54, 2.6)}${wart(52, 60, 1.8)}${wart(69, 60, 1.8)}${wart(38, 66, 2)}${wart(82, 66, 2)}
        ${reye(44, 50, 6.8, "#e08a3c", .7)}${reye(76, 50, 6.8, "#e08a3c", .7)}
        <path d="M36.6 50Q37 42 44 42Q51 42 51.4 49Q44 45.4 36.6 50ZM83.4 50Q83 42 76 42Q69 42 68.6 49Q76 45.4 83.4 50Z" fill="${c.shade}" stroke="${c.line}" stroke-width="1.8"/>
        <circle cx="42.4" cy="50.4" r="1.6" fill="#fff"/><circle cx="74.4" cy="50.4" r="1.6" fill="#fff"/>
      </g>
    </g>`, "translate(0 -6.3)");
  },

  // ── Tiger Salamander — stout, glossy and low, body in a slack S: broad blunt head, tiny eyes, big pale tiger blotches
  salamander: (c) => {
    const P = [[11, 66, 1.4], [9, 80, 4], [18, 92, 6.6], [32, 90, 9], [46, 80, 12.4], [62, 74, 13], [78, 72, 11.6], [88, 66, 10.6]], Y = "#f3d35c";
    const blot = (u, o, rx, ry) => [u, spot(o, rx, ry, Y, ` stroke="${c.line}" stroke-width="1.5"`)];
    const [tail, trunk] = rope(c, P, { cuts: [3.3], under: [.6, 1, belly(c)], marks: [blot(1.2, 0, 3.6, 2.2), blot(2.1, -.1, 4.4, 3), blot(2.9, -.1, 4, 3.6), blot(3.7, -.35, 5, 3.4), blot(4.3, .1, 5, 3.4), blot(5, -.45, 5.4, 3.4), blot(5.6, .15, 4.4, 3), blot(6.2, -.4, 4.4, 3.2)] });
    const foot = (x, y, f) => toes(x, y, [45, 12, -20], 5.4, f, c.line, 2.2);
    return pet(`
    ${floorShadow(58, 105, 45)}
    <g class="breathe">
      ${foot(59, 97, c.shade)}${limb(c, [[50, 84, 6], [58, 90, 4.4], [58, 97, 3.2]], c.shade)}${foot(97, 95, c.shade)}${limb(c, [[84, 76, 5.4], [94, 84, 4.2], [96, 94, 3]], c.shade)}
      <g class="tail-wag">${tail}</g>${trunk}
      ${pen("M58 84Q59 79 57 75M67 83Q68 78 66 73", c.line, 1.5, .45)}
      ${foot(36, 102, c.body)}${limb(c, [[42, 88, 7.6], [31, 93, 5], [35, 102, 3.6]])}${foot(76, 102, c.body)}${limb(c, [[76, 78, 7], [68, 91, 4.8], [75, 102, 3.4]])}
      <g class="head-tilt">
        ${skin("M82 57Q88 47 99 48Q111 50 113 60Q114 69 104 72Q92 76 84 76", c.body, c.line)}
        <path d="M86 75Q98 76 106 71Q112 68 112.4 63Q100 71 88 68Z" fill="${belly(c)}"/>
        ${pen("M112.6 62Q102 71 90 66", c.line, 2)}<circle cx="109" cy="55.6" r="1" fill="${c.line}"/>
        ${put(90, 58, -20, `<ellipse rx="4" ry="2.8" fill="${Y}" stroke="${c.line}" stroke-width="1.5"/>`)}
        ${reye(101, 55.6, 3.5, "#c98a3c", .75)}
      </g>
    </g>`, "translate(3.8 3.7) scale(0.95)");
  },

  // ── Newt — red-spotted: soft low body on short legs, two rows of black-ringed red spots, freckled belly, tail fin raised
  newt: (c) => {
    const P = [[20, 24, 1.4], [10, 38, 4.4], [9, 56, 6.6], [18, 73, 7.4], [34, 82, 9.6], [52, 83, 12.4], [69, 77, 12], [82, 66, 10.6]];
    const red = [1, 1.8, 2.5, 3.2, 3.8, 4.4, 5, 5.6, 6.2].map((u) => [u, spot(-.25, u < 3 ? 2 : 2.8, u < 3 ? 2 : 2.8, "#ef4a3c", ` stroke="${deepen(c.line, .35)}" stroke-width="2"`)]);
    const foot = (x, y, f) => toes(x, y, [55, 20, -12, -44], 6, f, c.line, 2);
    const [tail, trunk] = rope(c, P, { cuts: [3.5], under: [.4, 1, belly(c)], marks: red });
    return pet(`
    ${floorShadow(56, 108, 42)}
    <g class="breathe">
      ${foot(22, 102, c.shade)}${limb(c, [[36, 86, 6], [25, 92, 4.4], [21, 101, 3.2]], c.shade)}${foot(91, 101, c.shade)}${limb(c, [[74, 80, 6], [88, 88, 4.4], [90, 100, 3.2]], c.shade)}
      <g class="tail-wag">${tail}</g>
      ${trunk}
      ${pen("M46 91h.1M54 91h.1M62 88h.1M70 84h.1M50 87.6h.1M59 85h.1M67 80h.1", c.line, 2, .7)}
      ${foot(42, 105, c.body)}${limb(c, [[44, 85, 7.4], [36, 95, 5], [41, 104, 3.4]])}${foot(75, 105, c.body)}${limb(c, [[70, 81, 7.2], [66, 94, 5], [74, 104, 3.4]])}
      <g class="head-tilt">
        ${skin("M72 60C72 44 82 34 95 33C107 33 115 41 114 50C113 59 104 63 97 68C91 73 88 76 84 79", c.body, c.line)}
        <path d="M85 76C90 72 98 66 105 61Q112 57 113 51C104 60 92 58 82 57C85 62 86 68 85 76Z" fill="${belly(c)}"/>
        ${pen("M113 50.6C104 60 94 59 86 54.6", c.line, 2)}<circle cx="109" cy="43.6" r="1.1" fill="${c.line}"/>
        ${pen("M78 52h.1M81 46h.1M77 59h.1", "#ef4a3c", 3.4)}
        ${reye(94, 45, 6, GOLD, .62)}${pen("M88 38.6Q94 35.4 100 39", c.line, 2)}<ellipse cx="88" cy="57.4" rx="3.6" ry="2.2" fill="#e8837e" opacity=".5"/>
      </g>
    </g>`, "translate(5.2 2.4) scale(.94)");
  },

  // ── Axolotl — floating, wide smiling head toward us, three feathery gills on each side, long finned tail sweeping behind
  axolotl: (c) => {
    const G = "#d6476f", frond = (x, y, a, L) => put(x, y, a, `${skin(`M-3.4 2Q-9 ${-L * .5} -2.6 ${-L}Q0 ${-L - 3} 2.6 ${-L}Q9 ${-L * .5} 3.4 2Z`, G, c.line, 2)}${pen(`M0 0V${-L + 3}M0 ${f1(-L * .3)}l-3.4 -3M0 ${f1(-L * .3)}l3.4 -3M0 ${f1(-L * .6)}l-3 -3M0 ${f1(-L * .6)}l3 -3`, tint(G, .5), 1.6)}`);
    const gills = frond(33, 41, -34, 20) + frond(27, 50, -68, 19) + frond(28, 60, -100, 16);
    const paw = (x, y, a) => put(x, y, a, toes(0, 0, [50, 80, 110, 140], 6, c.body, c.line, 2.2));
    return pet(`
    <g class="breathe">
      <g class="tail-wag">
        ${skin("M66 82Q82 98 96 88Q104 80 100 62Q98 48 104 36Q114 52 113 74Q112 96 98 105Q80 112 62 98Z", c.shade, c.line)}
        ${pen("M74 94Q94 100 103 84Q108 70 105 52", c.body, 5)}
      </g>
      ${skin("M40 66Q36 88 48 100Q58 108 72 102Q86 96 84 78Q82 66 76 60Z", c.body, c.line)}
      <path d="M46 74Q44 90 53 99Q62 104 70 98Q74 88 70 74Z" fill="${belly(c)}"/>
      ${paw(32, 88, 8)}${limb(c, [[44, 76, 6], [36, 80, 4.4], [32, 87, 3.2]])}
      ${paw(83, 91, -30)}${limb(c, [[72, 78, 6], [80, 84, 4.4], [83, 90, 3.2]])}
      ${paw(46, 107, 10)}${limb(c, [[53, 96, 5.6], [47, 101, 4.4], [46, 105, 3.4]])}
      <g class="head-tilt">
        ${put(-2, 0, 0, gills + mirror(gills))}
        ${skin("M24 58Q22 40 38 33Q58 26 78 33Q94 40 92 58Q90 76 58 77Q26 76 24 58Z", c.body, c.line, 2.6)}
        <path d="M27 63Q58 76 89 63Q84 74.6 58 75Q32 74.6 27 63Z" fill="${belly(c)}"/>
        ${pen("M34 60Q46 69 58 69Q70 69 82 60", c.line, 2.2)}
        <ellipse cx="34" cy="57" rx="4.6" ry="3" fill="${G}" opacity=".35"/><ellipse cx="82" cy="57" rx="4.6" ry="3" fill="${G}" opacity=".35"/>
        ${pen("M52 39h.1M58 36h.1M65 40h.1M55.6 60h.1M60.4 60h.1", c.shade, 2.8)}
        ${reye(38, 49, 4, INK, .8)}${reye(78, 49, 4, INK, .8)}
      </g>
    </g>
    <g fill="none" stroke="#a9d8ea" stroke-width="1.7" opacity=".8"><circle cx="16" cy="90" r="3"/><circle cx="22" cy="101" r="1.8"/></g>`, "translate(3.5 1) scale(0.95)");
  },

  // ── Gila Monster — sausage body and fat stubby tail, skin of round beads in broken dark bands, dark blunt face, belly on the ground
  gilamonster: (c) => {
    const D = "#2a2326", P = [[14, 66, 4], [12, 79, 7.6], [22, 91, 9.6], [38, 88, 11.4], [56, 81, 14.4], [73, 77, 13], [86, 70, 10.6]], S = spine(P);
    const b = (u, du) => [u, band(du, D, .97, .6)], M = [b(.1, .2), b(1, .2), b(1.9, .2), b(2.8, .18), b(3.6, .16), b(4.4, .15), b(5.2, .15)];
    const beads = Array.from({ length: 24 }, (_, i) => { const u = .5 + Math.floor(i / 3) * .72, p = S.at(Math.min(5.8, u + (i % 3 === 1 ? .32 : 0))), [x, y] = p.off([-.55, 0, .5][i % 3]); return `M${f1(x)} ${f1(y)}h.1`; }).join("");
    const [tail, trunk] = rope(c, P, { cuts: [2.7], marks: M });
    const foot = (x, y, f) => toes(x, y, [38, 10, -20], 5.6, f, c.line, 2.6);
    return pet(`
    ${floorShadow(58, 107, 46)}
    <g class="breathe">
      ${foot(56, 102, c.shade)}${limb(c, [[50, 90, 6], [56, 96, 5], [55, 102, 3.8]], c.shade)}${foot(97, 98, c.shade)}${limb(c, [[82, 80, 6], [95, 88, 5], [96, 97, 3.8]], c.shade)}
      <g class="tail-wag">${tail}</g>${trunk}
      ${pen(beads, tint(c.body, .55), 3.4, .85)}
      ${foot(36, 105, D)}${limb(c, [[45, 88, 8.6], [31, 96, 6], [35, 105, 4.4]])}${foot(76, 105, D)}${limb(c, [[74, 82, 8], [66, 94, 5.6], [75, 105, 4.2]])}
      <g class="head-tilt">
        ${tongue(112, 68, 1, 5).replace("m3 -3l-3 3l3 3", "m-3 3l3 -3l2 3.6").replace(TONGUE, "#8f5a86")}
        ${skin("M80 60Q86 47 98 48Q112 51 113 61Q113 70 103 72Q92 78 84 79", c.body, c.line)}
        <path d="M95 49.4Q111 52 111.8 61Q111 70 103 70.8Q98 73 94 74Q90 62 95 49.4Z" fill="${D}"/>
        ${pen("M84 62h.1M89 57h.1M87 69h.1M91 65h.1M90 50.6h.1", tint(c.body, .5), 3.4)}
        ${pen("M111 64Q103 69 95 66", tint(c.body, .25), 1.8)}<circle cx="108.4" cy="56" r="1" fill="${c.body}"/>
        ${reye(100, 57, 3.6, GOLD, .6)}
      </g>
    </g>`, "translate(4.3 3.8) scale(0.93)");
  },

  // ── Bearded Dragon — flat, wide and calm, chest up: broad triangular head, dark spiky beard under the jaw, spines behind the cheek
  beardeddragon: (c) => {
    const P = [[12, 60, 1.4], [9, 76, 3], [17, 90, 5.4], [32, 91, 9], [49, 84, 14], [66, 76, 14.4], [79, 64, 11.4]];
    const [tail, trunk] = rope(c, P, { cuts: [2.9], marks: [...each([.8, 1.5, 2.2], band(.13, c.shade)), ...each([3.5, 4.2, 4.9, 5.5], spot(-.5, 5.4, 3, c.shade))] });
    const foot = (x, y, f) => toes(x, y, [36, 10, -18], 7, f, c.line, 2.2), B = deepen(c.line, .35);
    return pet(`
    ${floorShadow(58, 108, 45)}
    <g class="breathe">
      ${foot(56, 103, c.shade)}${limb(c, [[50, 92, 6], [56, 97, 4.6], [55, 103, 3.4]], c.shade)}${foot(95, 101, c.shade)}${limb(c, [[78, 76, 6], [90, 88, 4.4], [94, 100, 3.4]], c.shade)}
      <g class="tail-wag">${tail}</g>
      ${trunk}
      ${foot(35, 106, c.body)}${limb(c, [[44, 90, 9], [30, 97, 5.6], [34, 106, 3.8]])}${foot(76, 106, c.body)}${limb(c, [[71, 78, 8], [65, 92, 5.2], [75, 105, 3.8]])}
      <g class="head-tilt">
        ${skin("M74 50Q70 60 74 66L79 65L81 73L86 69L90 78L94 70L99 74L101 66L106 66Q109 62 108 56L92 48Z", B, c.line, 2)}
        ${skin("M74 54Q70 46 76 38Q84 29 95 32Q108 38 113 48Q114 55 107 57Q94 62 82 61Q77 59 74 54Z", c.body, c.line)}
        ${skin("M76 41L69 38L74 46L66 46L73 52L67 55L75 56", tint(c.body, .5), c.line, 1.8)}
        ${pen("M112.4 52Q100 58 84 54", c.line, 2.2)}<circle cx="107.6" cy="45" r="1.1" fill="${c.line}"/>
        <circle cx="80" cy="49" r="2.6" fill="${c.shade}" stroke="${c.line}" stroke-width="1.2"/>
        ${pen("M86 57.4h.1M91 58h.1M96 57.6h.1", tint(c.body, .5), 2)}
        ${reye(94, 43.4, 4.2, "#e2a33a", .6)}${pen("M88 38.6Q93.6 35.4 99 39.4", c.line, 2.6)}
      </g>
    </g>`, "translate(3.2 0.8) scale(0.95)");
  },

  // ── Monitor Lizard — standing alert, long upright neck, slim pointed head, rows of pale eye-spots, very long whip tail
  monitorlizard: (c) => {
    const P = [[106, 97, 1.2], [84, 104, 2.4], [56, 104, 3.6], [26, 100, 5], [12, 86, 6.4], [20, 72, 8.6], [36, 69, 12], [53, 68, 13], [68, 61, 11.4], [77, 46, 8], [82, 32, 6.8]];
    const ring = (o, r) => (S, u) => spot(o, r, r * .85, tint(c.body, .55), ` stroke="${c.shade}" stroke-width="2.4"`)(S, u);
    const [tail, trunk] = rope(c, P, { cuts: [4.4], under: [.55, 1, belly(c)], marks: [...each([1, 1.6, 2.2, 2.8, 3.4, 4, 4.6], band(.14, c.shade)), ...each([5.5, 6.2, 6.9, 7.6], ring(-.4, 3)), ...each([5.9, 6.55, 7.25], ring(.2, 2.6)), ...each([8.4, 8.9, 9.4], band(.09, c.shade, .8))] });
    const claw = (x, y) => toes(x, y, [35, 8, -18], 6, CLAW, c.line, 1.8);
    return pet(`
    ${floorShadow(60, 108, 46)}
    <g class="breathe">
      <g class="tail-wag">${tail}</g>
      ${claw(48, 96)}${limb(c, [[42, 76, 5.4], [51, 86, 4.4], [47, 96, 3.2]], c.shade)}${claw(88, 94)}${limb(c, [[68, 68, 5.4], [82, 80, 4], [87, 93, 3]], c.shade)}
      ${trunk}
      ${claw(33, 104)}${limb(c, [[36, 74, 8.6], [25, 88, 5.6], [32, 103, 3.8]])}${claw(70, 104)}${limb(c, [[62, 70, 7.4], [58, 87, 4.8], [69, 103, 3.6]])}
      <g class="head-tilt">
        ${pen("M110 30Q114 33 110 37Q108 40 111 44M110 37Q106 39 105 42", "#7d62b8", 2)}
        ${skin("M75 33Q73 22 81 17Q90 14 99 20Q110 23 113 28Q112 33 102 33Q94 35 89 36", c.body, c.line)}
        ${pen("M112 28.6Q100 31 88 27.6", c.line, 1.9)}${pen("M78 27L86 23.6", c.shade, 3.4)}
        <circle cx="107" cy="24.4" r="1.2" fill="${c.line}"/>
        ${reye(91, 22.4, 3.6, GOLD, .6)}
      </g>
    </g>`, "translate(3.7 0.6) scale(0.95)");
  },

  // ── Horned Lizard — flat as a pancake, seen from above: crown of long horns, double fringe of side spikes, stub of a tail
  hornedlizard: (c) => {
    const H = tint(c.body, .55), leg = `${toes(18, 60, [-150, -110, -75], 6, c.body, c.line, 2.2)}${limb(c, [[38, 70, 6], [26, 72, 4.6], [19, 61, 3.4]])}${toes(22, 101, [170, 130, 95], 6, c.body, c.line, 2.2)}${limb(c, [[38, 90, 6.4], [25, 90, 4.8], [23, 100, 3.6]])}`;
    const rim = Array.from({ length: 9 }, (_, i) => { const a = (112 + i * 17) / 57.3; return put(f1(60 + 31 * Math.cos(a)), f1(80 + 22.6 * Math.sin(a)), Math.round(a * 57.3 + 90), skin("M-3 2L0 -6.4L3 2Z", H, c.line, 1.6)); }).join("");
    const horn = (x, y, a, L, w = 4.4) => put(x, y, a, skin(`M${-w} 3Q${-w * .5} ${-L * .5} 0 ${-L}Q${w * .5} ${-L * .5} ${w} 3Z`, H, c.line, 2));
    const horns = horn(33, 44, -78, 11, 4) + horn(36, 34, -54, 14) + horn(45, 27, -28, 17);
    return pet(`
    ${floorShadow(60, 106, 42)}
    <g class="breathe">
      <g class="tail-wag">${skin("M50 96Q54 104 60 112Q66 104 70 96Z", c.body, c.line)}</g>
      ${leg}${mirror(leg)}${rim}${mirror(rim)}
      <ellipse cx="60" cy="80" rx="31" ry="22.6" fill="${c.body}" stroke="${c.line}" stroke-width="2.6"/>
      <path d="M57 66h6v34h-6Z" fill="${tint(c.body, .4)}"/>
      <path d="M36 76q7 -7 14 0q-6 7 -14 0M84 76q-7 -7 -14 0q6 7 14 0M42 90q6 -6 11 0q-5 5 -11 0M78 90q-6 -6 -11 0q5 5 11 0" fill="${c.shade}"/>
      ${[[43, 73], [77, 73], [47, 87], [73, 87], [54, 81], [66, 81], [34, 85], [86, 85]].map(([x, y]) => skin(`M${x - 2.4} ${y + 1.6}L${x} ${y - 4}L${x + 2.4} ${y + 1.6}Z`, H, c.line, 1.3)).join("")}
      <g class="head-tilt">
        ${horns}${mirror(horns)}
        ${skin("M33 48Q32 32 48 28Q60 25 72 28Q88 32 87 48Q84 64 60 66Q36 64 33 48Z", c.body, c.line, 2.6)}
        <path d="M38 54Q60 68 82 54Q78 63.6 60 64Q42 63.6 38 54Z" fill="${belly(c)}"/>
        ${pen("M40 53Q50 60 60 60Q70 60 80 53", c.line, 2.1)}${pen("M57 50.6h.1M63 50.6h.1", c.line, 2.2)}
        ${pen("M54 36h.1M60 33h.1M66 36h.1M60 41h.1", c.shade, 3)}
        ${reye(45, 45, 4.6, GOLD, .6)}${reye(75, 45, 4.6, GOLD, .6)}${pen("M38.6 41.4Q44 37.4 50.6 40.6M81.4 41.4Q76 37.4 69.4 40.6", c.line, 2.6)}
      </g>
    </g>`, "translate(0 -2.5)");
  },

  // ── Basilisk Lizard — sprinting on its hind legs over the water: tall head crest, sail along the back, splashes at the feet
  basilisklizard: (c) => {
    const P = [[9, 56, 1.2], [15, 70, 2.6], [26, 79, 4], [38, 78, 6.6], [50, 70, 9.4], [62, 56, 9.6], [72, 42, 7.4], [79, 32, 6.4]], S = spine(P);
    const [tail, trunk] = rope(c, P, { cuts: [2.8], under: [.45, 1, belly(c)], marks: [...each([.8, 1.4, 2, 2.6], band(.13, c.shade)), ...each([4, 4.7, 5.4], band(.1, c.shade, .5))] });
    const sail = (a, b, h, n) => { const at = (t, H) => { const p = S.at(a + (b - a) * t); return p.off(-1 - H / p.w); }; let d = "M" + xy(at(0, -2));
      for (let i = 0; i < n; i++) { const t = (i + .5) / n; d += `Q${xy(at(t - .3 / n, h * Math.sin(t * 3.14) + 3))} ${xy(at((i + 1) / n, i === n - 1 ? -2 : h * Math.sin((i + 1) / n * 3.14) * .75))}`; }
      return skin(d + "Z", c.shade, c.line, 2) + pen(Array.from({ length: n - 1 }, (_, i) => `M${xy(at((i + 1) / n, 0))}L${xy(at((i + 1) / n, h * .55))}`).join(""), c.body, 1.4, .8); };
    return pet(`
    <path d="M10 103Q30 98 48 103Q62 107 80 102Q96 98 110 103" fill="none" stroke="#7cc4e4" stroke-width="3.4" opacity=".85"/><path d="M24 110Q44 106 60 110Q76 113 96 109" fill="none" stroke="#7cc4e4" stroke-width="2.4" opacity=".5"/>
    <g class="breathe">
      ${toes(31, 98, [120, 150, 180], 9, c.shade, c.line, 2)}${limb(c, [[46, 76, 6.4], [50, 91, 4.6], [32, 97, 3]], c.shade)}
      ${toes(90, 60, [40, 10, -20], 5, c.shade, c.line, 1.8)}${limb(c, [[70, 52, 4], [80, 60, 3.2], [89, 60, 2.4]], c.shade)}
      <g class="tail-wag">${tail}</g>
      ${sail(3.1, 6, 13, 5)}
      ${trunk}
      ${toes(85, 99, [25, 0, -25], 10, c.body, c.line, 2.2)}${limb(c, [[48, 72, 9.4], [70, 77, 6.4], [71, 90, 4], [84, 98, 3]])}
      ${toes(82, 73, [70, 35, 0], 5, c.body, c.line, 1.8)}${limb(c, [[66, 54, 5.6], [70, 67, 3.8], [81, 72, 2.6]])}
      <g class="head-tilt">
        ${skin("M74 30Q62 20 66 8Q80 7 86 20Z", c.shade, c.line, 2.2)}${pen("M70 13L79 24", c.body, 1.4, .8)}
        ${skin("M71 34Q70 22 80 18Q90 15 98 21Q110 25 112 31Q110 37 99 37Q92 40 87 41", c.body, c.line)}
        <path d="M88 40Q93 37 99 36Q109 35.6 111 31.6Q99 34 88 31Z" fill="${belly(c)}"/>
        ${pen("M111.4 31.4Q99 35 87 30", c.line, 1.9)}<circle cx="106.6" cy="26.8" r="1.1" fill="${c.line}"/>
        ${reye(92, 24.6, 4, GOLD, .6)}
      </g>
    </g>
    <g fill="none" stroke="#bfe6f5" stroke-width="2.2"><path d="M100 96q3 -6 8 -7M104 100q4 -2 8 -1M22 96q-3 -5 -8 -6M19 101q-5 -2 -8 -1"/></g>`, "translate(1.9 1.9) scale(0.97)");
  },
};

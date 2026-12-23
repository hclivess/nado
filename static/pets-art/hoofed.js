// pets-art/hoofed.js — bespoke hand-drawn SVG art for HOOFED UNGULATES (antelopes, wild cattle, wild sheep & goats).
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120. Palette-driven:
//   c.body (main coat) · c.shade (markings, inner ears) · c.line (outline). Horns, hooves and the true black or white
//   markings are fixed. One silhouette carries neck, back, haunch and near legs (`hoof`); every animal gives it its own
//   build, and has its own head, horns and markings. hoofed2.js and savanna.js draw with the same parts.
import { INK, ceye, deepen, lum, pom, tint, tube, belly } from "../pets-draw.js";

const n1 = (v) => +(+v).toFixed(1);
const pt = (x, y) => `${n1(x)} ${n1(y)}`;
export const HORN = "#e3d3ab", HORNL = "#94794a";      // pale horn and its outline
export const DARKH = "#75685c", DARKL = "#3a322c";     // black horn, light enough to read on the page's dark cards
export const HOOF = "#4a4038", WHITE = "#fbf7ee", BLACK = "#35302e";
// flat marking, and a plain stroke
export const fillp = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
export const line = (d, s, w = 2, o = 1) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
export const shape = (d, f, s, w = 2.2) => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
export const flip = (inner) => `<g transform="translate(120 0) scale(-1 1)">${inner}</g>`;
// the friendly eye; a dark coat gets a pale rim so it never vanishes
export const look = (c, x, y, r = 3.4) => (lum(c.body) < 0.42 ? `<ellipse cx="${x}" cy="${y}" rx="${n1(r + 1.3)}" ry="${n1(r * 1.15 + 1.3)}" fill="${tint(c.body, 0.62)}"/>` : "") + ceye(x, y, r);

// a tapering horn along points (root first), with ridges across it
export function horn(P, w0, w1, fill = HORN, edge = HORNL, rings = 0, upTo = 0.75) {
  const N = 9, S = [], at = (t) => {
    const m = P.length - 1, k = Math.min(m - 1, Math.floor(t * m)), u = t * m - k, p = (j) => P[Math.max(0, Math.min(m, j))];
    const [a, b, d, e] = [p(k - 1), p(k), p(k + 1), p(k + 2)];
    const f = (i) => 0.5 * (2 * b[i] + (d[i] - a[i]) * u + (2 * a[i] - 5 * b[i] + 4 * d[i] - e[i]) * u * u + (3 * b[i] - a[i] - 3 * d[i] + e[i]) * u * u * u);
    return [f(0), f(1)]; };
  const side = (t, s) => { const [x, y] = at(t), [p, q] = at(Math.max(0, t - 0.02)), [r, z] = at(Math.min(1, t + 0.02)),
    l = Math.hypot(r - p, z - q) || 1, w = (w0 + (w1 - w0) * t) / 2 * s; return [x - (z - q) / l * w, y + (r - p) / l * w]; };
  for (let i = 0; i <= N; i++) S.push(side(i / N, 1));
  for (let i = N; i >= 0; i--) S.push(side(i / N, -1));
  let d = `M${pt(...S[0])}`;
  for (let i = 1; i < S.length - 1; i++) d += `Q${pt(...S[i])} ${pt((S[i][0] + S[i + 1][0]) / 2, (S[i][1] + S[i + 1][1]) / 2)}`;
  d += `L${pt(...S[S.length - 1])}Z`;
  let r = "";
  for (let i = 1; i <= rings; i++) { const t = upTo * i / (rings + 0.5); r += `M${pt(...side(t, 0.66))}L${pt(...side(t, -0.66))}`; }
  return shape(d, fill, edge, 1.8) + (r ? line(r, edge, 1.3, 0.8) : "");
}
// the same thing on both sides of a frontal head centred on x
export const pair = (x, f) => f(1) + `<g transform="translate(${n1(2 * x)} 0) scale(-1 1)">${f(-1)}</g>`;

// a leaf-shaped ear growing from (x,y), `len` long, at `deg` (0 = to the right, -90 = up)
export const ear = (c, x, y, len, deg, fat = 0.36, inner = tint(c.body, 0.55), fill = c.body) => `<g transform="translate(${n1(x)} ${n1(y)}) rotate(${deg})">
  <path d="M-1 ${n1(-len * 0.16)}Q${n1(len * 0.45)} ${n1(-len * fat * 1.5)} ${len} 0Q${n1(len * 0.5)} ${n1(len * fat * 1.5)} -1 ${n1(len * 0.2)}Z" fill="${fill}" stroke="${c.line}" stroke-width="2" stroke-linejoin="round"/>
  <path d="M${n1(len * 0.2)} 0Q${n1(len * 0.5)} ${n1(-len * fat * 0.75)} ${n1(len * 0.82)} 0Q${n1(len * 0.5)} ${n1(len * fat * 0.85)} ${n1(len * 0.2)} 0Z" fill="${inner}"/></g>`;

// ── the body, seen from the side, head end on the left ───────────────────────────────────────────
// n = neck top (x,y,width) · w = withers · r = rump · chest = chest front · by = belly line · fl/hl = near fore/hind foot
// lw = leg width · on = markings inside the outline (a function of the geometry) · sock = [colour, from y] · far = far-leg colour
export function hoof(c, o = {}) {
  const g = { nx: 38, ny: 46, nw: 15, wx: 56, wy: 58, rx: 95, ry: 58, cx: 37, cy: 70, by: 82, sag: 3, bd: 3, fl: 46, hl: 88, lw: 7, fy: 107, foot: HOOF, w: 2.3, ...o };
  const { nx, ny, nw, wx, wy, rx, ry, cx, cy, by, sag, bd, fl, hl, lw, fy } = g, h = lw / 2, hk = by + (fy - by) * 0.42, fk = by + (fy - by) * 0.45, mid = (fl + hl) / 2;
  const bx = (rx - wx) / 2, bk = (ry - wy) / 2 + sag, ul = Math.hypot(bx, bk), ux = bx / ul, uy = bk / ul;   // the back runs into the neck without a kink
  const d = `M${pt(nx - nw / 2, ny)}C${pt(nx - nw / 2 + 1, ny + (cy - ny) * 0.5)} ${pt(cx, cy - 9)} ${pt(cx, cy)}Q${pt(cx, by)} ${pt(fl - h - 1.6, by + 2)}L${pt(fl - h - 0.7, fk - 1)}Q${pt(fl - h - 0.9, fk + 2)} ${pt(fl - h + 0.7, fk + 4)}L${pt(fl - h + 0.5, fy - 7)}L${pt(fl - h - 0.4, fy - 4.6)}L${pt(fl - h - 1.5, fy)}L${pt(fl + h, fy)}L${pt(fl + h + 0.4, fy - 5)}L${pt(fl + h - 0.7, fy - 7.4)}L${pt(fl + h - 0.6, fk + 3)}L${pt(fl + h + 0.5, fk - 1)}L${pt(fl + h + 2, by + 2)}`
    + `C${pt(mid, by + bd + 1)} ${pt(hl - lw - 4, by - 7)} ${pt(hl - h - 0.3, hk - 1)}L${pt(hl - h + 1, hk + 3)}L${pt(hl - h + 0.5, fy - 7)}L${pt(hl - h - 0.4, fy - 4.6)}L${pt(hl - h - 1.5, fy)}L${pt(hl + h, fy)}L${pt(hl + h + 0.5, fy - 5)}L${pt(hl + h - 0.5, fy - 7.4)}L${pt(hl + h + 0.4, hk + 5)}L${pt(hl + h + 3.4, hk - 0.6)}Q${pt(hl + h + 1.4, by + 1.5)} ${pt(rx + 1.5, by - 8)}`
    + `Q${pt(rx + 3, ry + 3)} ${pt(rx - 7, ry)}Q${pt((wx + rx) / 2, (wy + ry) / 2 + sag)} ${pt(wx, wy)}C${pt(wx - ux * 7, wy - uy * 7)} ${pt(nx + nw / 2 + 2, Math.min(ny + 9, wy - uy * 7 - 2))} ${pt(nx + nw / 2, ny)}Z`;
  const far = o.far || deepen(c.body, 0.2), a = fl + lw + 3, b = hl - lw - 4;
  const leg = (x, back) => back
    ? `M${pt(x - h - 3, by - 4)}Q${pt(x - h - 2, by + 6)} ${pt(x - h + 0.6, hk + 1)}L${pt(x - h + 0.6, fy - 7.6)}L${pt(x - h - 0.3, fy - 5.6)}L${pt(x - h - 1.3, fy - 1.5)}L${pt(x + h - 0.3, fy - 1.5)}L${pt(x + h, fy - 6)}L${pt(x + h - 0.4, hk + 5)}L${pt(x + h + 2.6, hk - 0.6)}L${pt(x + h + 3, by - 4)}Z`
    : `M${pt(x - h - 1, by - 4)}L${pt(x - h - 0.5, fk - 1)}L${pt(x - h + 0.5, fk + 3)}L${pt(x - h + 0.4, fy - 8)}L${pt(x - h - 0.2, fy - 5.6)}L${pt(x - h - 1.3, fy - 1.5)}L${pt(x + h - 0.3, fy - 1.5)}L${pt(x + h - 0.7, fy - 8)}L${pt(x + h - 0.6, fk + 3)}L${pt(x + h + 1, by - 4)}Z`;
  const cap = (x, y0, y1, f, k = 0) => `<path d="M${pt(x - h - k, y0)}L${pt(x - h - (y1 > fy - 5 ? 1.2 : 0), y1)}L${pt(x + h, y1)}L${pt(x + h + k, y0)}Z" fill="${f}"/>`;
  const s = o.sock, legs2 = [fl, hl], legs1 = [a, b];
  Object.assign(g, { h, hk, mid, a, b });
  const under = o.under === null ? "" : fillp(`M${pt(cx + 2, by - 7)}Q${pt(fl, by + 1)} ${pt(fl + h, by + 1.5)}Q${pt(mid + 1, by + bd * 0.6)} ${pt(hl - lw - 4, by - 1.6)}Q${pt(mid, by - 7)} ${pt(cx + 2, by - 7)}Z`, o.under || belly(c));
  // the limbs belong to the body: the fold of the elbow behind the shoulder, and the haunch over the hind leg
  const deep = by - Math.max(wy, ry), limbs = line(`M${pt(fl + h + 2.4, by + 1)}Q${pt(fl + h + 7, by - deep * 0.22)} ${pt(fl + h + 4.6, by - deep * 0.46)}M${pt(hl - lw - 3.4, by - 1.5)}Q${pt(hl - lw - 6.6, by - deep * 0.42)} ${pt(hl - 2, by - deep * 0.62)}`, c.line, 1.8, 0.45);
  return `${legs1.map((x, i) => fillp(leg(x, i), far) + (s ? cap(x, s[1], fy - 1.5, deepen(s[0], 0.12)) : "") + cap(x, fy - 5.5, fy - 1.5, g.foot) + `<path d="${leg(x, i)}" fill="none" stroke="${c.line}" stroke-width="${n1(g.w - 0.3)}" stroke-linejoin="round"/>`).join("")}
  <path d="${d}" fill="${c.body}"/>${under}${o.on ? o.on(g) : ""}${s ? legs2.map((x) => cap(x, s[1], fy, s[0], 0.3)).join("") : ""}${legs2.map((x) => cap(x, fy - 4.5, fy, g.foot)).join("")}${limbs}
  <path d="${d}" fill="none" stroke="${c.line}" stroke-width="${g.w}" stroke-linejoin="round"/>`;
}
// a hanging tail with a tuft; its root tucks under the rump
export const tail = (c, x, y, len, tuft = c.shade, w = 3.2) => `<g class="tail-wag">${tube(`M${n1(x)} ${n1(y)}q6 2 5.5 ${n1(len * 0.45)}q-.3 ${n1(len * 0.25)} 1 ${n1(len * 0.4)}`, c.body, c.line, w)}${shape(`M${pt(x + 4.6, y + len * 0.75)}q-2 6 1.6 10q5-3 2.8-10Z`, tuft, c.line, 1.6)}</g>`;
// a short flag of a tail (deer, gazelles, goats)
export const scut = (c, x, y, len = 11, under = WHITE) => `<g class="tail-wag">${shape(`M${pt(x - 3, y - 2)}q8-2 9 ${n1(len * 0.5)}q1 ${n1(len * 0.4)}-1.5 ${n1(len * 0.55)}q-6-2-7.5-${n1(len * 0.8)}Z`, c.body, c.line, 2)}${line(`M${pt(x + 1.6, y + 4)}q2 1.5 2.6 ${n1(len * 0.45)}`, under, 2)}</g>`;

// ── heads ────────────────────────────────────────────────────────────────────────────────────────
// turned to us: (x,y) is between the eyes. w = half width at the eyes, l = eyes to chin, mw = half width of the muzzle
export function face(c, x, y, o = {}) {
  const { w = 11, l = 23, mw = 6.4, r = 3.5, muzzle = belly(c), on = "", nose = INK, top = 10, ex = w - 3.4, over = "" } = o;
  const d = `M${pt(x - w * 0.62, y - top + 1)}Q${pt(x, y - top - 3)} ${pt(x + w * 0.62, y - top + 1)}Q${pt(x + w + 0.8, y - 5)} ${pt(x + w, y + 2)}C${pt(x + w - 1, y + 8)} ${pt(x + mw + 0.8, y + l * 0.5)} ${pt(x + mw, y + l * 0.76)}Q${pt(x + mw - 1, y + l)} ${pt(x, y + l)}Q${pt(x - mw + 1, y + l)} ${pt(x - mw, y + l * 0.76)}C${pt(x - mw - 0.8, y + l * 0.5)} ${pt(x - w + 1, y + 8)} ${pt(x - w, y + 2)}Q${pt(x - w - 0.8, y - 5)} ${pt(x - w * 0.62, y - top + 1)}Z`;
  const my = y + l * 0.6, ny = y + l * 0.7;
  return `<path d="${d}" fill="${c.body}"/>${on}${muzzle ? fillp(`M${pt(x - mw - 0.4, my + 1)}Q${pt(x, my - 6)} ${pt(x + mw + 0.4, my + 1)}Q${pt(x + mw, y + l - 0.5)} ${pt(x, y + l - 0.5)}Q${pt(x - mw, y + l - 0.5)} ${pt(x - mw - 0.4, my + 1)}Z`, muzzle) : ""}<path d="${d}" fill="none" stroke="${c.line}" stroke-width="2.3" stroke-linejoin="round"/>${over}
  <path d="M${pt(x - 3.4, ny - 1.6)}Q${pt(x, ny - 3)} ${pt(x + 3.4, ny - 1.6)}Q${pt(x + 2.6, ny + 2.2)} ${pt(x, ny + 2.4)}Q${pt(x - 2.6, ny + 2.2)} ${pt(x - 3.4, ny - 1.6)}Z" fill="${nose}"/>${line(`M${pt(x - 3, ny + 3.6)}Q${pt(x - 1.4, ny + 5)} ${pt(x, ny + 3.2)}Q${pt(x + 1.4, ny + 5)} ${pt(x + 3, ny + 3.6)}`, INK, 1.3)}${look(c, n1(x - ex), y, r)}${look(c, n1(x + ex), y, r)}${line(`M${pt(x - ex - r * 0.8, y - r * 1.15 - 1.6)}q${n1(r * 0.9)} -2.2 ${n1(r * 1.8)} -.6M${pt(x + ex + r * 0.8, y - r * 1.15 - 1.6)}q${n1(-r * 0.9)} -2.2 ${n1(-r * 1.8)} -.6`, c.line, 1.7, 0.75)}`;
}
// in profile, looking left: (x,y) is the eye. l = eye to nose, dp = depth of the muzzle, bulge = arch of the nose
export function profile(c, x, y, o = {}) {
  const { l = 19, dp = 9, bulge = 0, drop = 6, r = 3.6, muzzle = belly(c), on = "", nose = INK, cheek = 13, back = 10, brow = 9 } = o, nx = x - l;
  const d = `M${pt(x + back, y - 4)}Q${pt(x + 3, y - brow - 3)} ${pt(x - 4, y - brow + 1)}Q${pt(x - l * 0.55, y - 3 - bulge)} ${pt(nx, y + drop - 1)}Q${pt(nx - 3.6, y + drop + 2)} ${pt(nx - 2, y + drop + dp * 0.6)}Q${pt(nx, y + drop + dp + 1)} ${pt(nx + 6, y + drop + dp)}Q${pt(x - 5, y + cheek + 1)} ${pt(x + 3, y + cheek)}Q${pt(x + back + 2, y + cheek - 4)} ${pt(x + back, y - 4)}Z`;
  return `<path d="${d}" fill="${c.body}"/>${on}${muzzle ? fillp(`M${pt(nx + 6, y + drop - 1)}Q${pt(nx + 9.5, y + drop + 6)} ${pt(nx + 6, y + drop + dp - 0.4)}Q${pt(nx, y + drop + dp + 0.6)} ${pt(nx - 1.8, y + drop + dp * 0.6)}Q${pt(nx - 3.2, y + drop + 2)} ${pt(nx + 0.4, y + drop - 0.6)}Z`, muzzle) : ""}<path d="${d}" fill="none" stroke="${c.line}" stroke-width="2.3" stroke-linejoin="round"/>
  <ellipse cx="${n1(nx + 0.3)}" cy="${n1(y + drop + 2.6)}" rx="1.9" ry="1.5" fill="${nose}"/>${line(`M${pt(nx + 0.4, y + drop + dp * 0.66)}Q${pt(nx + 4, y + drop + dp * 0.8)} ${pt(nx + 7, y + drop + dp * 0.42)}`, INK, 1.4)}${line(`M${pt(x + back - 2.5, y + 2)}Q${pt(x + back - 2, y + cheek - 5)} ${pt(x + 1, y + cheek - 3)}`, c.line, 1.6, 0.45)}${look(c, x, y, r)}${line(`M${pt(x - r - 0.8, y - r * 1.15 - 0.8)}Q${pt(x - 0.5, y - r * 1.15 - 4)} ${pt(x + r + 0.6, y - r * 1.15 - 1)}`, c.line, 1.8, 0.75)}`;
}

export const ART_HOOFED = {
  // ── Bison — a mountain of a shoulder in dark wool, small hindquarters, short horns, beard; walking left ───────
  bison: (c) => { const wool = deepen(c.shade, 0.18), wl = c.line; return `
    ${tail(c, 100, 62, 24, wool)}
    <g class="breathe">${hoof(c, { nx: 38, ny: 46, nw: 18, wx: 50, wy: 33, rx: 100, ry: 58, cx: 26, cy: 70, by: 86, sag: 2, bd: 1, fl: 42, hl: 92, lw: 8.5, under: null })}
      ${shape("M29 38Q42 24 57 31Q68 38 69 52Q70 60 66 64Q68 70 62 73Q63 80 57 81Q56 88 50 88Q51 97 47 98L37 98Q36 90 32 88Q24 80 25 66Z", wool, wl)}
      ${line("M58 41q5 4 5 9M52 53q5 3 6 9M50 68q4 3 3 9M62 58q2 2 2 5", wl, 1.8, 0.7)}</g>
    <g class="head-tilt">
      ${pair(33, () => horn([[43, 47], [51, 46], [54, 37]], 7, 2, HORN, HORNL))}
      ${ear(c, 45, 55, 10, 18, 0.36, c.shade, wool)}${ear(c, 21, 55, 10, 162, 0.36, c.shade, wool)}
      ${shape("M22 72Q23 84 28 88Q30 96 34 99Q37 94 39 88Q44 83 45 71Z", wool, wl)}
      ${face(c, 33, 60, { w: 13.5, l: 24, mw: 8.5, r: 3.6, top: 12, muzzle: tint(c.body, 0.4), ex: 8.6 })}
      ${pom(33, 47.5, 10, wool, wl, 9, 2.1)}
    </g>`; },

  // ── Yak — a curtain of long hair to the ankles, wide upswept horns, forelock, plume tail ─────────────
  yak: (c) => { const wool = c.body; return `
    <g class="tail-wag">${shape("M96 56Q112 56 111 76Q114 90 108 101Q105 96 103 100Q98 94 99 84Q100 70 93 64Z", c.shade, c.line)}${line("M104 72q3 10 1 20", c.line, 1.6, 0.6)}</g>
    <g class="breathe">${[36, 47, 80, 91].map((x) => shape(`M${x - 6} 88Q${x - 3} 96 ${x - 3.8} 102L${x - 5.4} 108H${x + 5}L${x + 3.8} 102Q${x + 3.6} 96 ${x + 6} 88Z`, deepen(c.body, x > 40 && x < 85 ? 0.24 : 0.1), c.line) + fillp(`M${x - 3.4} 103.4h6.8l1 3.6h-8.8Z`, HOOF)).join("")}
      ${shape("M30 50Q38 34 54 37Q72 46 88 46Q101 48 102 64Q103 84 101 97L96 90L93 100L87 91L82 101L76 92L70 101L64 92L58 101L52 92L46 101L41 91L35 99L31 88Q25 70 30 50Z", wool, c.line, 2.4)}
      ${line("M94 66q1 9-1 18M82 68q1 10-1 20M70 70q1 9 0 18M58 70q1 9-1 18M49 78q0 6-1 11M88 54q4 4 5 7M66 52q6 3 12 3", c.shade, 2.2)}</g>
    <g class="head-tilt">
      ${pair(35, () => horn([[44, 42], [56, 41], [61, 30], [56, 20]], 7.5, 2, DARKH, DARKL))}
      ${ear(c, 47, 50, 12, 28, 0.36, c.shade)}${ear(c, 23, 50, 12, 152, 0.36, c.shade)}
      ${face(c, 35, 55, { w: 13, l: 27, mw: 8.6, r: 3.7, top: 13, muzzle: tint(c.shade, 0.45), ex: 8.6 })}
      ${shape("M24 42Q27 31 36 32Q46 32 47 42Q45 47 42 45Q41 53 37 48Q35 55 32 48Q28 52 28 45Q25 47 24 42Z", c.shade, c.line, 2)}
    </g>`; },

  // ── Wildebeest — the blue one: long dark face, cow horns out and up, brindled shoulder, black mane and beard ────
  wildebeest: (c) => `
    ${tail(c, 97, 62, 26, BLACK)}
    <g class="breathe">${shape("M44 46Q56 46 62 60L58 63L57 68L52 66L50 72L45 68Z", BLACK, c.line, 2)}
      ${hoof(c, { nx: 38, ny: 48, nw: 16, wx: 58, wy: 52, rx: 97, ry: 61, cx: 32, cy: 72, by: 83, sag: 3, fl: 44, hl: 89, lw: 6.6, under: null,
        on: () => line("M50 62q3 8 1 17M57 58q3 9 1 20M64 57q3 9 1 20M71 59q2 8 1 16M78 61q2 6 1 11", c.shade, 2.6) })}
      ${shape("M47 48Q56 47 61 53L59 58L55 56L54 61L50 58L48 62L45 56Z", BLACK, BLACK, 1)}</g>
    <g class="head-tilt">
      ${shape("M25 62Q26 76 31 84L34 78L37 86L40 78L44 83Q48 74 48 62Z", BLACK, c.line, 2)}
      ${pair(37, () => horn([[43, 35], [55, 38], [61, 29], [53, 21]], 7, 2, DARKH, DARKL))}
      ${ear(c, 48, 45, 13, 22, 0.32)}${ear(c, 26, 45, 13, 158, 0.32)}
      ${face(c, 37, 47, { w: 11.5, l: 32, mw: 8, r: 3.6, top: 13, ex: 8, muzzle: deepen(c.shade, 0.3), on: fillp("M33 38Q37 35 41 38L43 68L31 68Z", deepen(c.shade, 0.3)), nose: BLACK })}
      ${shape("M29 38Q31 31 37 31Q43 31 45 38L41 37L40 42L37 38L34 42L33 37Z", BLACK, BLACK, 1)}
    </g>`,

  // ── Gnu — the black one, facing right: horns dip forward and hook up, bristling nose and mane, long white tail ──
  gnu: (c) => flip(`
    <g class="tail-wag">${shape("M94 60Q109 58 109 76Q112 90 106 101Q104 97 101 99Q98 90 100 80Q100 70 92 66Z", WHITE, c.line)}${line("M104 72q2 10 0 20", "#cfc6b4", 1.6)}</g>
    <g class="breathe">${hoof(c, { nx: 44, ny: 46, nw: 17, wx: 62, wy: 52, rx: 96, ry: 59, cx: 36, cy: 72, by: 83, sag: 2, fl: 47, hl: 88, lw: 6.8, under: c.shade })}
      ${shape("M41 29L46 27L48 31L53 31L54 36L59 38L59 43L64 46L63 51L67 55Q58 57 52 50Q45 42 41 34Z", WHITE, c.line, 2)}${line("M46 32L58 48", c.line, 1.6, 0.6)}
      ${shape("M36 60L35.4 82L40 77L42 86L46 78L49 81Q51 68 48 60Z", BLACK, c.line, 1.8)}</g>
    <g class="head-tilt">
      ${horn([[37, 33], [27, 35], [19, 29], [18, 18], [22, 11]], 6, 1.6, deepen(DARKH, 0.3), DARKL)}
      ${ear(c, 45, 41, 13, 8, 0.34)}
      ${profile(c, 37, 47, { l: 17, dp: 11, drop: 10, bulge: 1, cheek: 15, back: 11, r: 3.8, muzzle: tint(c.body, 0.35) })}
      ${shape("M26 62Q27 70 32 76L34 70L37 75L39 68L42 71Q43 64 42 60Q34 64 26 62Z", BLACK, c.line, 1.6)}
      ${shape("M31 43L27.5 37L26 41L21.5 38.5L21.5 43L16.5 42.5L18 47L14 49L18.5 52.5Q26 51 31 43Z", BLACK, c.line, 1.6)}
      ${horn([[47, 32], [40, 37], [31, 35], [27, 25], [31, 13]], 8.5, 1.8, DARKH, DARKL, 3, 0.35)}
    </g>`),

  // ── Gazelle — Thomson's: fine legs, ringed horns, a bold black band along the flank, striped cheeks ────────
  gazelle: (c) => `
    ${tail(c, 94, 61, 10, BLACK, 2.4)}
    <g class="breathe">${hoof(c, { nx: 42, ny: 50, nw: 11, wx: 57, wy: 62, rx: 95, ry: 60, cx: 39, cy: 74, by: 82, sag: 3, bd: 0, fl: 47, hl: 89, lw: 5, under: WHITE,
      on: () => fillp("M41 73Q62 82 87 69L88 74Q64 87 41 78Z", BLACK) + fillp("M91 61Q97 64 96 74Q92 72 91 61Z", WHITE) })}</g>
    <g class="head-tilt">
      ${pair(38, () => horn([[41.5, 36], [44.5, 24], [50, 15], [49, 7]], 5, 1.8, DARKH, DARKL, 6))}
      ${ear(c, 46, 41, 17, -22, 0.27)}${ear(c, 30, 41, 17, 202, 0.27)}
      ${face(c, 38, 46, { w: 10.5, l: 24, mw: 5.2, r: 3.9, ex: 6.8, muzzle: WHITE, on: fillp("M28 44Q32 40 34 42L35 60L32 60Q29 52 28 44ZM48 44Q44 40 42 42L41 60L44 60Q47 52 48 44Z", WHITE) + line("M31 51L33.6 62M45 51L42.4 62", BLACK, 2.2) + fillp("M35.4 37Q38 35 40.6 37L39.6 52H36.4Z", c.shade) })}
    </g>`,

  // ── Impala — long lyre horns, rust saddle over a paler flank, black stripes on the rump, black heel tufts ─────
  impala: (c) => flip(`
    ${tail(c, 95, 60, 14, WHITE, 2.6)}
    <g class="breathe">${hoof(c, { nx: 42, ny: 52, nw: 12, wx: 58, wy: 61, rx: 96, ry: 59, cx: 38, cy: 75, by: 83, sag: 4, bd: 0, fl: 47, hl: 89, lw: 5.4, under: WHITE,
      on: () => fillp("M50 66Q68 76 95 66L97 72Q94 77 86 78Q62 84 40 76Z", tint(c.body, 0.42)) + line("M90 62Q95 68 93 76", BLACK, 2.4) })}
      ${fillp("M87.4 96h4.4v5h-4.4ZM78 95.5h4v5h-4Z", BLACK)}</g>
    <g class="head-tilt">
      ${pair(39, () => horn([[42.5, 38], [53, 30], [55, 19], [47, 13], [49, 7]], 5.4, 1.8, DARKH, DARKL, 6, 0.65))}
      ${ear(c, 47, 44, 16, -8, 0.28)}${ear(c, 31, 44, 16, 188, 0.28)}
      ${face(c, 39, 49, { w: 10.6, l: 24, mw: 5.4, r: 3.8, ex: 7, muzzle: WHITE, on: fillp("M30 45Q34 41 37 45L33 46ZM48 45Q44 41 41 45L45 46Z", WHITE) + fillp("M35 38Q39 36 43 38L41 46H37Z", c.shade) })}
    </g>`),

  // ── Oryx — the scimitar-horned one in profile: huge horns sweeping back over the body, rusty neck, pale flanks ─
  oryx: (c) => `
    ${tail(c, 98, 60, 24, BLACK)}
    <g class="breathe">${hoof(c, { nx: 42, ny: 46, nw: 15, wx: 59, wy: 59, rx: 98, ry: 58, cx: 36, cy: 72, by: 83, sag: 3, fl: 46, hl: 91, lw: 6.4,
      on: () => fillp("M35 46L50 46Q52 56 60 60Q64 72 52 83L46 84Q38 80 37 71Q38 60 35 46Z", c.shade) + line("M53 77Q68 84 86 76", c.shade, 3) })}</g>
    <g class="head-tilt">
      ${horn([[40, 30], [49, 16], [70, 9], [91, 16]], 5.4, 1.6, deepen(DARKH, 0.3), DARKL)}
      ${horn([[43, 32], [54, 19], [75, 15], [97, 26]], 6, 1.6, DARKH, DARKL, 9, 0.7)}
      ${ear(c, 45, 38, 15, 18, 0.3)}
      ${profile(c, 35, 40, { l: 18, dp: 9, drop: 9, bulge: 0.5, cheek: 14, back: 11, muzzle: WHITE, on: fillp("M36 29Q30 28.6 27 34L19 46L25 47L31 37Z", c.shade) + fillp("M31 40L39 40Q38 48 30 55L25 55Q30 48 31 40Z", c.shade) })}
    </g>`,

  // ── Kudu — corkscrew horns, enormous round ears, thin white stripes, a fringe down the throat ─────────
  kudu: (c) => `
    ${tail(c, 96, 60, 18, WHITE, 3)}
    <g class="breathe">${hoof(c, { nx: 41, ny: 52, nw: 14, wx: 58, wy: 58, rx: 96, ry: 60, cx: 36, cy: 75, by: 84, sag: 4, fl: 46, hl: 89, lw: 6, under: null,
      on: () => line("M57 62q-3 8-1 15M64 63q-3 8-1 17M71 64q-3 8-1 16M78 64q-3 8-1 14M85 63q-2 7 0 13", WHITE, 1.8) })}
      ${shape("M46 58L48 63L45 64L47 70L43 70L44 76L39 74L39 81L34 74Q33 66 35 58Z", tint(c.body, 0.45), c.line, 1.8)}</g>
    <g class="head-tilt">
      ${pair(39, () => horn([[43, 38], [52, 32], [47, 25], [55, 19], [51, 13], [57, 7]], 6, 1.8, HORN, HORNL))}
      ${ear(c, 47, 46, 20, -14, 0.44)}${ear(c, 31, 46, 20, 194, 0.44)}
      ${face(c, 39, 50, { w: 10.8, l: 26, mw: 5.8, r: 3.7, ex: 7.2, on: line("M33.5 55L39 58L44.5 55", WHITE, 2.4) + fillp("M34 40Q39 37 44 40L42 50H36Z", c.shade) })}
    </g>`,

  // ── Ibex — a goat on its crag: great knobbed scimitars curving back, a chin beard, sturdy legs ───────────
  ibex: (c) => `
    ${shape("M10 110L15 101Q22 96 32 99L48 100Q56 97 66 101L80 100Q92 95 101 100L110 110Z", "#8c8f96", "#5c6067", 2.2)}${line("M26 103l6 4M60 104l5 3M92 102l5 4", "#5c6067", 1.6)}
    ${scut(c, 97, 58, 11, c.shade)}
    <g class="breathe">${hoof(c, { nx: 42, ny: 46, nw: 19, wx: 60, wy: 54, rx: 98, ry: 55, cx: 34, cy: 68, by: 78, sag: 3, fl: 44, hl: 90, lw: 7.6, fy: 101,
      sock: [c.shade, 90], on: () => line("M40 74Q62 81 82 74", c.shade, 3) })}</g>
    <g class="head-tilt">
      ${horn([[38, 28], [45, 12], [63, 7.5], [79, 21], [80, 35]], 8, 2, deepen(HORN, 0.25), HORNL)}
      ${horn([[42, 31], [50, 16], [65, 13], [77, 26], [75, 42]], 9.4, 2.2, HORN, HORNL, 9, 0.85)}
      ${ear(c, 45, 40, 13, 24, 0.34)}
      ${shape("M23 55Q22 66 27 72Q30 64 34 58Z", c.shade, c.line, 1.8)}
      ${profile(c, 35, 41, { l: 16, dp: 9, drop: 7, bulge: 1.5, cheek: 14, back: 12, brow: 11 })}
    </g>`,

  // ── Bighorn Sheep — massive horns curled right round the cheeks, white muzzle and rump, stocky ──────────
  bighornsheep: (c) => `
    <g class="breathe">${hoof(c, { nx: 44, ny: 50, nw: 24, wx: 62, wy: 52, rx: 99, ry: 56, cx: 32, cy: 72, by: 86, sag: 1, bd: 2, fl: 44, hl: 90, lw: 8, under: WHITE,
      on: () => fillp("M89 57Q99 58 100.5 66L99 80Q95 88 91 86Q93 72 89 57Z", WHITE) })}</g>
    ${scut(c, 99, 62, 9, c.shade)}
    <g class="head-tilt">
      ${ear(c, 50, 46, 11, 14, 0.34)}${ear(c, 28, 46, 11, 166, 0.34)}
      ${face(c, 39, 50, { w: 12, l: 27, mw: 7.4, r: 3.6, top: 13, ex: 7.6, muzzle: WHITE })}
      ${pair(39, () => horn([[43.5, 35], [55, 24], [67, 32], [67, 49], [57, 56], [52, 50], [56, 45]], 12.5, 2.6, HORN, HORNL, 9, 0.85))}
    </g>`,

  // ── Bongo — close white hoops on a glowing coat, thick lyre horns with ivory tips, cheek spots, chest crescent ──
  bongo: (c) => flip(`
    ${tail(c, 97, 60, 24, BLACK)}
    <g class="breathe">${hoof(c, { nx: 42, ny: 50, nw: 18, wx: 59, wy: 55, rx: 97, ry: 58, cx: 33, cy: 74, by: 86, sag: 1, bd: 2, fl: 44, hl: 89, lw: 7.4, under: c.shade, sock: [BLACK, 96],
      on: () => line("M56 59q-3 12 0 23M62 59q-3 12 0 24M68 60q-3 12 0 23M74 60q-3 12 0 21M80 60q-2 11 1 19M86 60q-1 9 2 17M92 61q0 8 2 14", WHITE, 2.6) + line("M36 77Q42 81 48 76", WHITE, 3) })}</g>
    <g class="head-tilt">
      ${pair(39, () => horn([[43.5, 36], [51, 29], [51, 20], [45.5, 14], [47, 8]], 8, 2.4, DARKH, DARKL))}
      ${line("M46.6 11.5L47 9.4M31.4 11.5L31 9.4", WHITE, 2.4)}
      ${ear(c, 48, 45, 18, -6, 0.42)}${ear(c, 30, 45, 18, 186, 0.42)}
      ${face(c, 39, 49, { w: 11.6, l: 27, mw: 7, r: 3.7, ex: 7.6, muzzle: WHITE, nose: BLACK, on: fillp("M35 38Q39 36 43 38L45 66H33Z", c.shade) + line("M32.5 56L39 59L45.5 56", WHITE, 3), over: `<circle cx="31.8" cy="61.5" r="1.7" fill="${WHITE}"/><circle cx="46.2" cy="61.5" r="1.7" fill="${WHITE}"/>` })}
    </g>`),

  // ── Okapi — giraffe's cousin: long neck, knob horns, big ears, zebra-banded haunches and white stockings ───────
  okapi: (c) => `
    ${tail(c, 97, 62, 18, BLACK, 3)}
    <g class="breathe">${hoof(c, { nx: 44, ny: 34, nw: 15, wx: 63, wy: 53, rx: 97, ry: 62, cx: 37, cy: 68, by: 82, sag: 1, fl: 46, hl: 89, lw: 7.4, under: null, sock: [WHITE, 95],
      on: () => line("M84 63q8 1 13 5M82 69q8 1 15 4M82 75q7 1 14 3.4M84 81q5 .6 10.4 2.6M86 87q3 .2 7 1.6M42 86h8M42.4 91h7", WHITE, 2.7) + fillp("M37 36L49 36Q46 52 40 60Z", c.shade, 0.6) })}</g>
    <g class="head-tilt">
      ${tube("M43 21L46 10", c.body, c.line, 4)}${tube("M37 21L38 9.5", c.body, c.line, 4)}${fillp("M36 9a2 2 0 0 1 4 0ZM44.2 9.6a2 2 0 0 1 4 0Z", BLACK)}
      ${ear(c, 47, 27, 19, 14, 0.42)}
      ${profile(c, 36, 30, { l: 20, dp: 8.5, drop: 8, cheek: 13, back: 12, muzzle: deepen(c.shade, 0.3), nose: BLACK, on: fillp("M29 40Q36 36 47 37L45 43Q36 44.4 28.6 43.4Z", WHITE, 0.8) })}
      ${line("M20 45q.6 5-1.6 8q-1.6 2.4-4 1.2", c.line, 5.8)}${line("M20 44q.6 6-1.6 9q-1.6 2.4-4 1.2", "#9a94cc", 3.2)}
    </g>`,

  // ── Pronghorn — black blades of horn with a forward prong, white bands across the throat, white rump and belly ──
  pronghorn: (c) => `
    <g class="breathe">${hoof(c, { nx: 43, ny: 46, nw: 14, wx: 59, wy: 58, rx: 97, ry: 57, cx: 37, cy: 72, by: 83, sag: 3, bd: 1, fl: 46, hl: 90, lw: 5.8, under: null,
      on: () => fillp("M88 57Q98 58 99 66L98 76Q93 80 91 75Q92 65 88 57Z", WHITE) + fillp("M39 78Q48 80 55 72Q70 76 84 74L80 79.5Q66 83 50 83Q41 84 39 78Z", WHITE) + fillp("M38 57Q43 59 51 57L53 61Q45 65 37.4 62ZM37.6 66Q44 69 53 65L54 69Q46 74 38 71Z", WHITE) })}</g>
    ${scut(c, 98, 61, 8, WHITE)}
    <g class="head-tilt">
      ${shape("M31 34Q30 27 30 23L23.5 20.5Q24 16.5 30.5 17.6Q31 11 36 8Q42 7.5 45 13.5Q39.5 12.5 38.5 18L38 34Z", deepen(DARKH, 0.3), DARKL, 1.8)}
      ${ear(c, 47, 37, 14, -14, 0.32)}
      ${profile(c, 37, 41, { l: 19, dp: 9, drop: 8, cheek: 14, back: 11, muzzle: WHITE, r: 3.9, on: fillp("M28 48Q36 47 46 47L44 53Q34 57 27 56Z", WHITE) + fillp("M37 30Q30 30 26 37L18 48L24 50L32 38Z", c.shade) })}
      ${shape("M38.5 34.5Q37.6 27 38 22.5L30 19.5Q30.5 14.6 38.6 16.4Q39.6 9.6 45.4 6.8Q53 6 56 14Q49.4 12.4 48 18.5Q47.6 27 47.4 35Z", DARKH, DARKL, 1.8)}${line("M42.4 31Q41.6 20 45.6 12M45 32Q44.6 26 45 21", DARKL, 1.3, 0.7)}
      ${line("M42 47L40 52", BLACK, 3.4)}
    </g>`,

  // ── Springbok — caught mid-pronk: back arched, legs stiff, the white fan raised, a russet band, white face ─────
  springbok: (c) => `${`<ellipse cx="68" cy="108" rx="27" ry="3.4" fill="#000" opacity=".3"/>`}
    <g class="breathe">${shape("M60 56Q62 47 67 49Q68 42 74 45Q77 38 82 44Q88 40 90 47Q97 47 96 54Q100 57 95 64Q78 54 60 58Z", WHITE, c.line, 2)}
      ${tail(c, 95, 64, 8, BLACK, 2.2)}
      ${hoof(c, { nx: 40, ny: 50, nw: 11, wx: 58, wy: 57, rx: 95, ry: 60, cx: 40, cy: 73, by: 80, sag: -5, bd: -3, fl: 51, hl: 85, lw: 5, fy: 101, under: WHITE,
        on: () => fillp("M43 71Q62 79 84 68L85 74Q64 84 44 77Z", "#8e4a2c") + fillp("M90 60Q97 63 96 74Q92 74 90 60Z", WHITE) })}</g>
    <g class="head-tilt">
      ${pair(35, () => horn([[39, 35], [46, 29], [47, 20], [41.5, 14]], 5, 1.8, DARKH, DARKL, 5, 0.65))}
      ${ear(c, 43, 39, 17, -28, 0.27)}${ear(c, 27, 39, 17, 208, 0.27)}
      ${face(c, 35, 44, { w: 10.4, l: 24, mw: 5.2, r: 3.9, ex: 7, muzzle: WHITE, on: fillp("M30 36Q35 33 40 36L40.6 64H29.4Z", WHITE) + line("M29 48L31.4 60M41 48L38.6 60", "#8e4a2c", 2) })}
    </g>`,

  // ── Eland — the ox of the antelopes: heavy hump, swinging dewlap, short twisted horns laid back, forehead tuft ──
  eland: (c) => flip(`
    ${tail(c, 99, 58, 28, BLACK)}
    <g class="breathe">
      ${hoof(c, { nx: 44, ny: 44, nw: 20, wx: 62, wy: 46, rx: 100, ry: 55, cx: 35, cy: 72, by: 86, sag: 5, bd: 2, fl: 47, hl: 91, lw: 7.8, under: null,
        on: () => line("M66 54q-2 12 0 22M73 56q-2 11 0 20M80 57q-2 10 0 17", WHITE, 1.6, 0.8) })}
      ${fillp("M38 52Q26 66 27 80Q28 90 36 90Q42 88 43 80L44 56Z", c.body)}${line("M37 54Q26 66 27 80Q28 90 36 90Q41 89 42.6 84", c.line, 2.3)}${line("M36 64Q33 74 35 83M41 66Q39 74 40 80", c.shade, 2)}</g>
    <g class="head-tilt">
      ${horn([[38, 30], [49, 21], [62, 13]], 5.6, 1.8, deepen(HORN, 0.25), HORNL)}
      ${horn([[42, 33], [54, 25], [69, 18]], 6.6, 2, HORN, HORNL, 5, 0.7)}
      ${ear(c, 47, 41, 15, 20, 0.34)}
      ${profile(c, 36, 42, { l: 18, dp: 11, drop: 9, bulge: 1, cheek: 16, back: 13, r: 3.7 })}
      ${shape("M41 31L35 27L34 31L29 30L30 35L26 37Q30 42 34 38Q39 37 41 31Z", BLACK, c.line, 1.6)}
    </g>`),

  // ── Gemsbok — two straight rapiers, a black-and-white harlequin face, black flank stripe and thighs ────────
  gemsbok: (c) => `
    <g class="tail-wag">${tube("M95 63q7 3 6 12", c.body, c.line, 3)}${shape("M98 74Q94 90 99 102Q107 98 107 88Q107 78 103.4 74Z", BLACK, c.line, 1.8)}</g>
    <g class="breathe">${hoof(c, { nx: 42, ny: 52, nw: 16, wx: 58, wy: 59, rx: 96, ry: 59, cx: 35, cy: 75, by: 84, sag: 3, fl: 45, hl: 89, lw: 6.4, under: WHITE, sock: [WHITE, 98],
      on: () => fillp("M37 74Q60 83 88 74L93 76Q95 83 93 91L86 92Q84 84 80 81Q60 87 38 80Z", BLACK) + fillp("M41 85h8.6l-.6 9h-7.4Z", BLACK) })}</g>
    <g class="head-tilt">
      ${pair(39, () => horn([[42, 38], [46.5, 22], [51.5, 7]], 5, 1.5, DARKH, DARKL, 8, 0.65))}
      ${ear(c, 47, 45, 15, -12, 0.32)}${ear(c, 31, 45, 15, 192, 0.32)}
      ${face(c, 39, 49, { w: 11, l: 27, mw: 6, r: 3.6, ex: 7, muzzle: WHITE, on: fillp("M30 42Q39 34 48 42L49 52Q47 60 45 72H33Q31 60 29 52Z", WHITE) + fillp("M35 38Q39 36 43 38L39 47Z", BLACK) + fillp("M36.4 54L39 51L41.6 54L42.6 66H35.4Z", BLACK) + line("M31 44L32.4 62M47 44L45.6 62", BLACK, 3.6) })}
    </g>`,

  // ── Mouflon — the small wild sheep: one neat horn curl beside the cheek, dark ruff, pale saddle, white socks ────
  mouflon: (c) => `
    ${scut(c, 97, 60, 9, c.shade)}
    <g class="breathe">${hoof(c, { nx: 45, ny: 46, nw: 20, wx: 62, wy: 54, rx: 97, ry: 57, cx: 34, cy: 72, by: 84, sag: 2, bd: 1, fl: 45, hl: 89, lw: 6.6, under: WHITE, sock: [WHITE, 94],
      on: () => fillp("M70 57Q82 56 88 60Q87 72 78 74Q69 70 70 57Z", tint(c.body, 0.62)) })}
      ${shape("M36 50Q32 62 33 74L37 72L39 80L43 74L47 80L50 72L55 73Q58 62 55 50Z", c.shade, c.line, 2)}${line("M41 62v7M48 62v7", c.line, 1.6, 0.6)}</g>
    <g class="head-tilt">
      ${horn([[36, 30], [31, 20], [40, 13], [48, 17]], 7, 3, deepen(HORN, 0.25), HORNL)}
      ${ear(c, 48, 43, 11, 30, 0.34)}
      ${profile(c, 36, 42, { l: 18, dp: 9, drop: 8, bulge: 2.5, cheek: 14, back: 13, brow: 10, muzzle: WHITE })}
      ${horn([[39, 32], [47, 19], [61, 22], [66, 36], [58, 49], [47, 51], [42, 57]], 10.5, 2.2, HORN, HORNL, 11, 0.9)}
    </g>`,

  // ── Chamois — slim black horns hooked over at the tips, white face with a dark band through the eye, on a rock ───
  chamois: (c) => flip(`
    ${shape("M22 110L30 101Q44 97 56 101Q74 95 92 99L106 110Z", "#8c8f96", "#5c6067", 2.2)}${line("M42 104l7 3M80 102l7 4", "#5c6067", 1.6)}
    ${scut(c, 96, 58, 10, BLACK)}
    <g class="breathe">${hoof(c, { nx: 43, ny: 42, nw: 14, wx: 60, wy: 55, rx: 97, ry: 55, cx: 37, cy: 69, by: 79, sag: 3, bd: 1, fl: 46, hl: 88, lw: 6.4, fy: 101, sock: [BLACK, 88],
      on: () => fillp("M37 44L43 44Q44 58 44 72L39 74Q38 60 37 44Z", tint(c.body, 0.7)) + line("M58 58Q76 61 92 57", BLACK, 3, 0.8) })}</g>
    <g class="head-tilt">
      ${horn([[37, 28], [37.5, 15], [43, 8.5], [48, 15]], 4.4, 1.6, deepen(DARKH, 0.3), DARKL)}
      ${ear(c, 45, 33, 16, -34, 0.3)}
      ${profile(c, 36, 37, { l: 18, dp: 8.5, drop: 8, cheek: 13, back: 11, muzzle: WHITE, r: 3.7, on: fillp("M28 30Q34 25 42 29L46 34L46 44Q38 51 26 53L17 50L20 43Z", WHITE) + line("M44 34Q36 34 30 41L21 46", BLACK, 4.6) })}
      ${horn([[41, 29], [42, 15], [48.5, 8.5], [54, 16]], 4.8, 1.6, DARKH, DARKL)}
    </g>`),

  // ── Saiga — the bulbous trunk of a nose, amber waxy horns with rings, thick woolly coat, thin legs ─────────
  saiga: (c) => `
    ${scut(c, 97, 62, 9, WHITE)}
    <g class="breathe">${hoof(c, { nx: 44, ny: 48, nw: 20, wx: 60, wy: 56, rx: 98, ry: 58, cx: 33, cy: 74, by: 86, sag: 0, bd: 2, fl: 45, hl: 89, lw: 5.8,
      on: () => line("M58 66q3 4 0 8M68 63q3 4 0 8M78 65q3 4 0 8M88 67q3 4 0 8M63 75q3 3 0 6M74 74q3 3 0 6", c.shade, 2.2) })}
      ${shape("M36 56Q30 66 33 76L38 73L40 80L45 74L49 80L52 72L57 74Q58 64 54 55Z", tint(c.body, 0.45), c.line, 2)}</g>
    <g class="head-tilt">
      ${horn([[38, 31], [36, 21], [40, 14], [38, 7.5]], 5, 1.8, "#d99a3c", "#8a5a1c", 5, 0.7)}
      ${horn([[44, 32], [44, 21], [49, 14], [48, 7.5]], 5.6, 1.8, "#efb455", "#8a5a1c", 6, 0.7)}
      ${ear(c, 49, 39, 11, 0, 0.42)}
      ${shape("M50 34Q44 28 37 31Q27 30 21 37Q11 42 11 55Q11 66 19 67Q26 67 28 61Q38 62 45 58Q54 52 52 41Z", c.body, c.line, 2.3)}
      ${fillp("M12.4 56Q13 65.4 19 65.6Q25 65.6 26.6 60Q24 53 19 53Q14 52.6 12.4 56Z", belly(c))}
      ${line("M21 40Q18 43 17.4 46M26 41Q22.6 44 22 48M30 44Q27 47 26.4 51", c.shade, 1.8)}
      <ellipse cx="16.6" cy="60.6" rx="2.4" ry="3.2" fill="${INK}"/><ellipse cx="22.4" cy="61.4" rx="1.6" ry="2.6" fill="${INK}"/>
      ${line("M28.4 60.6Q32 61 34.6 58.4", INK, 1.5)}${look(c, 39, 42, 3.8)}
    </g>`,
};

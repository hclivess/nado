// pets-art/woodland.js — hand-drawn SVG art for FOREST & WOODLAND animals (NADO Pets).
// Each value: (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint within x,y 6..114. Colours come from the
// coat object c (c.body / c.shade / c.line), applied at runtime; only antlers, tusks, beaks, eyes and true white or black
// markings are fixed. Animate: torso <g class="breathe">, head <g class="head-tilt">, tail or wing <g class="tail-wag">.
import { ceye, tint, deepen, belly, lum, INK } from "../pets-draw.js";

const ANTLER = "#d9b98a", ANTLER_LINE = "#8a6a3e";
const PALE = "#fbf6ee";   // true white markings (a highlight, never the coat)
const r1 = (v) => +v.toFixed(1);
// a symmetric outline about x=0: starts at (0,top), each [x1,y1,x2,y2,x,y] is one curve down the right side, mirrored back up
const sym = (top, ...s) => {
  let d = `M0 ${top}` + s.map((p) => "C" + p.join(" ")).join("");
  for (let i = s.length - 1; i >= 0; i--) { const [a, b, e, f] = s[i], [x, y] = i ? s[i - 1].slice(4) : [0, top]; d += `C${-e} ${f} ${-a} ${b} ${-x} ${y}`; }
  return d + "Z"; };
const shape = (c, d, fill = c.body, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${c.line}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const paint = (d, fill, o = 1) => `<path d="${d}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const line = (d, col, w = 2, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const at = (x, y, inner, s = 1) => `<g transform="translate(${x} ${y})${s === 1 ? "" : ` scale(${s})`}">${inner}</g>`;
const twin = (inner) => inner + `<g transform="scale(-1 1)">${inner}</g>`;
// an eye that stays readable on every coat: dark coats get a pale ring behind it
const peep = (c, x, y, r = 3.4) => (lum(c.body) < 0.36 ? `<ellipse cx="${x}" cy="${y}" rx="${r1(r + 1.3)}" ry="${r1(r * 1.15 + 1.3)}" fill="${tint(c.body, 0.75)}"/>` : "") + ceye(x, y, r);
// a nose with a glint and the mouth under it
const muzzle = (x, y, w = 4, m = 3.6) => `<path d="M${r1(x - w)} ${r1(y - w * 0.5)}Q${x} ${r1(y - w * 1.1)} ${r1(x + w)} ${r1(y - w * 0.5)}Q${r1(x + w * 0.7)} ${r1(y + w * 0.7)} ${x} ${r1(y + w * 0.8)}Q${r1(x - w * 0.7)} ${r1(y + w * 0.7)} ${r1(x - w)} ${r1(y - w * 0.5)}Z" fill="${INK}"/><ellipse cx="${r1(x - w * 0.3)}" cy="${r1(y - w * 0.4)}" rx="${r1(w * 0.3)}" ry="${r1(w * 0.18)}" fill="#fff" opacity=".6"/>` + (m ? line(`M${x} ${r1(y + w * 0.8)}v${r1(m * 0.5)}q${r1(-m * 0.3)} ${m} ${r1(-m * 1.5)} ${r1(m * 0.6)}M${x} ${r1(y + w * 0.8 + m * 0.5)}q${r1(m * 0.3)} ${m} ${r1(m * 1.5)} ${r1(m * 0.6)}`, INK, 1.5) : "");
// a standing body seen from the side, chest at the left: back, rump, hocks, belly and the two near legs are one outline,
// with the shoulder and thigh drawn in; the far pair stands a step further under the body.
// x0/x1 chest and rump, ys/yh shoulder and hip height, sag dips the back, yb/yt belly and flank, lw leg width,
// sock = [colour, top], hoof = its colour (else paws with toes)
const stand = (c, { x0, x1, ys, yh, sag = 3, yb, yt = yb - 3, fy = 108, lw = 9, sock, far = deepen(c.body, 0.22), gap = 12, hoof }) => {
  const w = x1 - x0, hk = r1(fy - (fy - yt) * 0.46), q = (...a) => a.map(r1).join(" "), ft = lw * 0.42, hb = Math.min(2.4, (fy - yt) / 14 - 0.6);   // hb: how far the hock stands out, less on short legs
  // ankle round to ankle: a paw reaching forward (left) of the shin, or a pastern that a hoof goes on
  const foot = (a, b) => hoof ? `L${q(b - 1.2, fy - 9)}L${q(b + 0.6, fy)}H${r1(a - 2)}L${q(a, fy - 9)}` : `L${q(b + 0.4, fy - 4)}Q${q(b + 0.4, fy, b - 3, fy)}H${r1(a - ft)}Q${q(a - ft - 4, fy, a - ft - 2.8, fy - 4.4)}Q${q(a - ft, fy - 8, a, fy - 8.6)}`;
  const nail = (a, b) => hoof ? shape(c, `M${q(a - 1, fy - 6)}L${q(b - 0.4, fy - 6)}L${q(b + 1, fy)}H${r1(a - 3.4)}Z`, hoof, 2) + line(`M${q(a + 0.6, fy - 1)}v-3`, tint(hoof, 0.35), 1.2) : line(`M${q(a - 1.4, fy - 1)}v-3M${q(a + ft - 0.4, fy - 1)}v-3`, c.line, 1.4);
  const F = [x0 + 1.6, x0 + lw + 0.6], H = [x1 - lw + 1.6, x1 - 0.6], f = [x0 + gap + 3, x0 + gap + lw + 1], h = [x1 - gap - lw - 1.4, x1 - gap - 3.4];
  const back = shape(c, `M${q(f[1] + 2, yb - 8)}C${q(f[1] + 2, yb + 6, f[1], fy - 18, f[1], fy - 8)}${foot(...f)}C${q(f[0], fy - 18, f[0] - 5, yb + 4, f[0] - 6, yb - 8)}Z`, far) + nail(...f)
    + shape(c, `M${q(h[1] + 6, yt - 8)}C${q(h[1] + 4, hk - 6, h[1] + 1, hk - 4, h[1] + 0.4 + hb, hk)}L${q(h[1], fy - 8)}${foot(...h)}L${q(h[0] + 1.4, hk + 2)}C${q(h[0] - 2, hk - 6, h[0] - 4, yt, h[0] - 5, yt - 8)}Z`, far) + nail(...h);
  const body = `M${q(x0 + 9, ys)}C${q(x0 + w * 0.35, ys + sag, x1 - w * 0.4, yh + sag, x1 - 10, yh)}C${q(x1 - 1, yh + 0.6, x1 + 5, yh + 10, x1 + 2, yt + 2)}C${q(x1, hk - 6, x1 - 0.6 - hb * 0.4, hk - 4, x1 - 0.4 + hb, hk)}L${q(H[1], fy - 8)}${foot(...H)}L${q(H[0] + 1.4, hk + 3)}C${q(H[0] - 2, hk - 5, H[0] - 8, yt + 6, x1 - lw - 12, yt)}Q${q(x0 + w * 0.5, yb + 4, x0 + lw + 6, yb)}C${q(x0 + lw + 4, yb + 9, F[1], fy - 18, F[1], fy - 8)}${foot(...F)}C${q(F[0] + 1, fy - 18, x0, yb + 8, x0 - 1, yb)}C${q(x0 - 7, yb - 10, x0 - 4, ys + 4, x0 + 9, ys)}Z`;
  const sk = (a, b, t) => sock[2] ? shape(c, `M${q(a - 0.4, t)}L${q((a + b) / 2, t + 4, b + 0.6, t - 1)}L${q(b, fy - 8)}${foot(a, b)}Z`, sock[0], 2) : paint(`M${q(a + 1, t)}Q${q((a + b) / 2, t + 3, b - 0.6, t - 1)}L${q(b - 0.8, fy - 7)}H${r1(a + 1.2)}Z`, sock[0]);   // sock[2]: the paw too
  const socks = sock ? sk(...F, sock[1]) + sk(H[0] + 1, H[1] + 1, Math.max(sock[1], hk + 5)) : "";
  return back + shape(c, body) + paint(`M${q(x0 + lw + 7, yb - 1.2)}Q${q(x0 + w * 0.5, yb + 2.6, x1 - lw - 13, yt - 1.2)}Q${q(x0 + w * 0.55, yb - 7, x0 + lw + 7, yb - 1.2)}Z`, belly(c)) + socks + nail(...F) + nail(...H)
    + line(`M${q(x0 + lw + 6, yb)}Q${q(x0 + lw + 10, yb - 9, x0 + lw + 4, yb - 16)}M${q(x1 - lw - 12, yt)}Q${q(x1 - lw - 14, yt - 11, x1 - lw - 4, yt - 16)}`, c.line, 1.8, 0.75); };
// a body sitting upright, seen from the front, centred on x=0: shoulders into haunches, hind toes, two front legs with paws
const sit = (c, { w = 14, h = 23, top = 46, fy = 108, lw = 7.5, bib = belly(c), paw = c.body }) => {
  const q = (...a) => a.map(r1), toe = (x) => `<ellipse cx="${r1(x)}" cy="${r1(fy - 4)}" rx="7" ry="4.4" fill="${paw}" stroke="${c.line}" stroke-width="2.2"/>`;
  const leg = `M${q(lw * 1.7, top + 30)}C${q(lw * 1.9, fy - 20, lw * 1.6, fy - 12, lw * 1.8, fy - 6).join(" ")}Q${q(lw * 1.8, fy, lw, fy).join(" ")}Q0.6 ${fy} 0.6 ${fy - 5}V${r1(top + 36)}`;
  return shape(c, sym(top, q(w * 0.6, top, w, top + 6, w + 1, top + 16), q(w + 3, top + 28, h, fy - 34, h, fy - 14), q(h, fy - 4, h - 4, fy - 1, h - 9, fy - 1), q(h - 14, fy - 1, 6, fy - 2, 0, fy - 2)))
    + toe(h - 5) + toe(5 - h) + twin(shape(c, leg)) + twin(paint(`M${r1(lw * 1.6)} ${fy - 7}Q${r1(lw * 1.5)} ${fy - 1.2} ${lw} ${fy - 1.2}Q1.8 ${fy - 1.2} 1.8 ${fy - 6}Q${lw} ${fy - 11} ${r1(lw * 1.6)} ${fy - 7}Z`, paw))
    + twin(line(`M${r1(lw * 0.75)} ${fy - 1.5}v-3M${r1(lw * 1.3)} ${fy - 2}v-2.6`, c.line, 1.2)) + paint(sym(top + 2, q(w * 0.7, top + 4, w * 0.8, top + 18, w * 0.5, top + 27), q(w * 0.3, top + 33, 2, top + 36, 0, top + 39)), bib); };

export const ART_WOODLAND = {
  // ── Red Fox — sits with the white-tipped brush curled round to its feet; black ear backs and stockings, white cheeks and bib
  redfox: (c) => `
    <g class="tail-wag">${shape(c, "M64 96C78 100 84 92 84 80C84 64 98 54 108 62C116 72 112 96 98 104C86 111 70 109 62 104Z")}${shape(c, "M64 96C72 98 78 96 81 91C82 98 86 102 91 107C82 110 70 109 62 104Z", PALE)}</g>
    <g class="breathe">${at(50, 0, sit(c, { w: 14, h: 21, top: 50, bib: PALE, paw: INK }))}</g>
    <g class="head-tilt">${at(50, 43, shape(c, sym(-15, [4, -16, 6, -16, 8, -17], [11, -25, 16, -31, 20, -34], [24, -26, 25, -16, 23, -8], [27, -3, 30, 3, 33, 8], [25, 9, 15, 14, 8, 21], [5, 25, 2, 26, 0, 26]))
      + twin(paint("M13 -18C15 -23 18 -27 19.4 -29C21.6 -23 22 -16 21 -11Z", INK) + paint("M2 6C10 8 20 5 30 8.6C22 11 14 14 7.6 20C5 23.6 2 24.6 0 24.6V12Z", PALE))
      + peep(c, -11, 0, 3.6) + peep(c, 11, 0, 3.6) + muzzle(0, 17, 4, 2.6))}</g>`,

  // ── Gray Wolf — stands square on long legs, deep chest, thick neck ruff, brush hanging low, pale mask
  graywolf: (c) => `
    <g class="tail-wag">${shape(c, "M88 58C102 58 110 70 109 84C108 93 104 99 100 102C95 96 92 88 91 80C90 74 88 72 84 70Z")}${paint("M104 80C106 88 103 95 100.4 99C97 95 95 91 94 86Z", c.shade)}</g>
    <g class="breathe">${stand(c, { x0: 34, x1: 92, ys: 54, yh: 56, yb: 84, yt: 78, lw: 9 })}${paint("M44 55C58 58 74 58 86 57.4C92 60 92 66 88 68C76 62 58 64 46 68Z", c.shade)}
      ${shape(c, "M22 52C20 64 24 72 28 76L32 73L36 82L42 76L48 82L51 72L57 73C60 64 58 54 54 48Z", tint(c.body, 0.35))}</g>
    <g class="head-tilt">${at(38, 40, shape(c, sym(-16, [4, -17, 6, -18, 8, -18], [10, -24, 14, -29, 17, -31], [21, -25, 22, -17, 21, -10], [24, -4, 26, 2, 29, 6], [26, 8, 25, 9, 26, 14], [20, 14, 14, 17, 9, 22], [6, 26, 3, 27, 0, 27]))
      + twin(paint("M11.6 -18C13 -22 15 -25 16.6 -27C18.6 -22 19 -16 18.4 -12Z", c.shade) + paint("M3 8C8 2 14 7 22 7.4C23 9 22.6 10 22.8 12C16 13 11 17 8 21C5 25 3 25.6 0 25.6V8Z", belly(c)) + paint("M6 -7.4Q11 -10.6 15 -6.6Q11 -5.4 6 -7.4Z", belly(c)))
      + paint("M0 -15C4 -12 4 0 3 9H-3C-4 0 -4 -12 0 -15Z", c.shade) + peep(c, -10.5, -0.6, 3.2) + peep(c, 10.5, -0.6, 3.2) + muzzle(0, 14, 4.6, 4))}</g>`,

  // ── Brown Bear — sits like a big armchair: broad shoulders, small round ears, long pale muzzle, soles and claws showing
  brownbear: (c) => `
    <g class="breathe">${at(60, 0, shape(c, sym(44, [20, 44, 32, 54, 34, 72], [37, 88, 34, 104, 20, 107], [10, 109, 4, 108, 0, 108])) + paint(sym(60, [14, 60, 21, 72, 21, 84], [21, 98, 12, 104, 0, 104]), belly(c), 0.8)
      + twin(shape(c, "M27 54C38 60 41 74 37 84C34 91 26 92 23 87C21 82 25 78 25 70Z") + line("M26 88.6l-1 3M30 89.6v3.2M34 88l1.4 2.8", PALE, 1.8)
      + shape(c, "M18 91C27 87 40 91 41 99C41 107 33 109 25 108C16 107 11 95 18 91Z") + `<ellipse cx="29" cy="101" rx="6" ry="4.4" fill="${c.shade}"/><circle cx="22" cy="95.4" r="2" fill="${c.shade}"/><circle cx="28" cy="93.4" r="2" fill="${c.shade}"/><circle cx="34" cy="94.4" r="2" fill="${c.shade}"/>`))}</g>
    <g class="head-tilt">${at(60, 36, shape(c, sym(-20, [7, -20, 10, -19, 13, -17], [14, -26, 27, -27, 28, -16], [28, -11, 26, -8, 24, -6], [28, 2, 28, 12, 20, 18], [14, 23, 6, 24, 0, 24]))
      + twin(paint("M17 -15C18 -21 24 -20 24 -15C24 -12 22 -11 20.6 -10Z", c.shade)) + paint(sym(3, [8, 3, 13, 8, 13, 13], [13, 20, 6, 22.4, 0, 22.4]), belly(c)) + peep(c, -11, -1, 3.2) + peep(c, 11, -1, 3.2) + muzzle(0, 9, 5.4, 5))}</g>`,

  // ── Black Bear — walks on all fours, rump higher than the shoulders, tan muzzle, small pale chest blaze
  blackbear: (c) => `
    <g class="breathe">${shape(c, "M100 60q9 -1 8 6q-3 5 -10 2Z")}${stand(c, { x0: 32, x1: 102, ys: 50, yh: 46, sag: 0, yb: 86, yt: 84, lw: 15, gap: 17 }).replace(belly(c), tint(c.body, 0.14))}
      ${line("M27.6 106v2.6M32.4 106.4v2.6M37.4 106.4v2.6M81.6 106v2.6M86.4 106.4v2.6M91.4 106.4v2.6", PALE, 2)}${paint("M34 76Q42 86 50 75Q43 80 34 76Z", "#e8d2a8")}</g>
    <g class="head-tilt">${at(38, 50, shape(c, sym(-19, [6, -19, 9, -18, 11, -17], [12, -28, 27, -27, 26, -14], [25, -10, 24, -8, 23, -6], [27, 4, 23, 13, 15, 18], [11, 24, 5, 25, 0, 25]))
      + twin(paint("M15 -15C15 -22 23 -21 22.4 -15C22 -12 20 -11 18.6 -10Z", c.shade)) + paint(sym(3, [8, 3, 12, 9, 12, 14], [12, 21, 6, 23.4, 0, 23.4]), "#dcb98a") + peep(c, -11, -2, 2.8) + peep(c, 11, -2, 2.8) + muzzle(0, 9.4, 5, 5))}</g>`,

  // ── Raccoon — sits up rubbing its hands; black bandit mask edged in white, pointed cheeks, fat ringed tail
  raccoon: (c) => `
    <g class="tail-wag">${shape(c, "M70 98C84 102 90 92 88 78C86 62 96 50 104 56C113 66 110 92 99 102C90 110 76 108 68 105Z", tint(c.body, 0.3))}${line("M76.6 101.4Q75.4 103 75.8 104.4M87 95.4Q92 98 95.4 101.6M91 82.6Q99 83 106 87M90 69.6Q99 69 108 73M94.6 59.6Q101 58.4 105 61", INK, 5.4)}</g>
    <g class="breathe">${at(52, 0, shape(c, sym(52, [12, 52, 18, 60, 20, 70], [28, 82, 28, 106, 14, 107], [8, 108, 4, 107, 0, 107])) + paint(sym(62, [10, 63, 15, 78, 14, 88], [13, 100, 6, 104, 0, 104]), belly(c))
      + twin(shape(c, "M8 101C16 99 26 101 25 106C22 110 10 109 6 107Q4 103 8 101Z", INK) + shape(c, "M18 64C22 72 18 82 6 84C2 84 1 79 5 77C10 76 11 72 11 68") + shape(c, "M8 77C3 75 0 78 1 82C2 85 8 86 10 82Z", INK, 1.6)))}</g>
    <g class="head-tilt">${at(52, 40, shape(c, sym(-17, [5, -17, 8, -17, 11, -15], [12, -23, 17, -27, 23, -26], [26, -20, 25, -12, 22, -8], [27, -2, 31, 4, 33, 10], [25, 16, 14, 20, 8, 22], [4, 24, 2, 24, 0, 24]))
      + twin(paint("M15 -15C16 -20 19 -22.6 21.4 -22.6C23 -18 22 -13 20 -10Z", PALE) + paint("M2 -9C10 -12 19 -10 23 -4C26 0 29 5 30.6 9.4C22 13 12 9 6 14C3 16 1 12 1 4Z", PALE) + paint("M3 -4C10 -8 19 -4 23 0C25 3 27 6 28 8.4C20 11 10 9 3 5Z", INK))
      + paint(sym(4, [5, 5, 10, 10, 10, 15], [9, 20, 4, 22.6, 0, 22.6]), PALE) + paint("M-3 -15.6H3Q1.2 -4 2.6 8H-2.6Q-1.2 -4 -3 -15.6Z", INK)
      + twin(`<ellipse cx="11" cy="1" rx="4.8" ry="5" fill="${PALE}"/>`) + ceye(-11, 1, 3.4) + ceye(11, 1, 3.4) + muzzle(0, 12, 4.2, 3.6))}</g>`,

  // ── Red Squirrel — in profile on its haunches with an acorn; tufted ears and an S-curved tail taller than itself
  redsquirrel: (c) => `
    <g class="tail-wag">${shape(c, "M72 105C98 109 112 92 108 70C106 58 98 52 101 42C103 35 111 34 112 26C108 10 84 9 76 25C68 42 82 56 80 72C79 82 76 86 72 88Z")}${line("M79 98C95 97 98 84 95 71C92 58 83 48 87 33C89 26 95 22 102 23", c.shade, 5, 0.8)}</g>
    <g class="breathe">${shape(c, "M44 54C36 62 34 74 38 84C40 92 36 98 34 102C32 107 36 108 42 108H72C84 104 86 88 80 76C75 65 66 58 62 50Z")}${paint("M44 58C38 66 37 76 40 84C43 90 42 98 40 104H48C54 94 52 74 50 60Z", belly(c))}
      ${line("M58 84C68 80 77 88 74 100", c.line, 2.2)}${shape(c, "M40 100C34 100 29 103 30 106C31 109 40 108 58 108Q60 101 50 100Z")}</g>
    <g>${paint("M20 70Q21 84 30 84Q38 83 37 70Z", "#c98b4a")}${line("M20 70Q21 84 30 84Q38 83 37 70", "#7a4a1e", 1.8)}${shape({ line: "#7a4a1e" }, "M17 70C18 62 38 61 40 70Q29 74 17 70Z", "#8a5a2c", 1.8)}${line("M28 63.6Q28 60 30 59", "#7a4a1e", 2.2)}
      ${shape(c, "M56 66C50 66 42 70 36 74C31 76 32 81 36 81C44 81 54 80 58 74")}</g>
    <g class="head-tilt">${shape(c, "M50 34C49 24 51 17 57 12C61 18 62 26 61 33")}${line("M55 14L54 8M57 13L58 7", c.line, 2)}
      ${shape(c, "M22 46C25 39 30 33 36.6 30.4C35 22 37 14 45 10C50 16 49 24 47.4 29.4C58 30.4 63.6 36 64 44C65 55 55 61 44 60C34 60 22 56 20 51C19 49 20 47 22 46Z")}${line("M44 12L42 7M45 11L47 6", c.line, 2)}
      ${paint("M21.6 51C26 56 36 58.6 44 58.6C48 52 40 48 34 50C29 51 25 50 21.6 51Z", belly(c))}${peep(c, 41, 42, 4)}<ellipse cx="21.6" cy="47.6" rx="2.6" ry="2.2" fill="${INK}"/>${line("M24 53Q28 55 31 52.6", INK, 1.5)}</g>`,

  // ── Chipmunk — hunched in profile over a nut, cheeks stuffed; five dark stripes with pale bands run down the back and through the eye
  chipmunk: (c) => `
    <g class="tail-wag">${shape(c, "M78 100C94 100 100 84 98 66C96 50 86 40 90 20C102 22 114 40 114 62C115 88 104 108 82 108Z")}${line("M86 103C102 100 107 82 106 63C105 48 98 40 96 29", INK, 2.6, 0.9)}${line("M100 34l5 4M104 48l6 2M105 62l7 -1M103 78l7 2M96 91l6 5", c.shade, 2)}</g>
    <g class="breathe">${shape(c, "M50 56C70 56 88 70 91 90C92 102 86 108 76 108H44C34 108 33 102 41 101C46 100 49 100 51 97C40 92 34 82 35 68Z")}${paint("M37 70C36 82 42 91 52 95.6L58 90C50 84 48 76 49 68Z", belly(c))}
      ${line("M58 58C73 62 84 73 88 89", INK, 3)}${line("M54 61C69 66 79 76 82 88", PALE, 3.6)}${line("M53 67C65 71 72 78 75 86", INK, 3)}${line("M56 99C54 86 66 80 76 86C82 92 82 100 78 106", c.line, 2.2)}${line("M41 107v-3M46 107v-3", c.line, 1.4)}
      ${shape({ line: "#7a4a1e" }, "M22 78C22 72 34 71 36 78C36 86 32 90 29 92C25 90 22 85 22 78Z", "#c98b4a", 1.8)}${line("M27 77Q26 82 28 86", "#ecc48a", 1.8)}${shape(c, "M54 72C49 72 44 76 38 78C33 79 32 84 37 85C46 86 56 84 59 78")}${line("M36 81.6h3.4", c.line, 1.4)}</g>
    <g class="head-tilt">${shape(c, "M47 33C46 24 50 19 56 19C61 22 60 30 57 36")}
      ${shape(c, "M13 56C16 46 23 37 34 34C34 26 38 20 44 20C50 23 49 30 47 35C58 38 64 46 62 57C60 70 46 76 34 73C24 71 12 64 11 60Q11 57 13 56Z")}${paint("M39 32C38.4 27 41 23.4 44 23.4C46 26 45.4 30 44 33Z", c.shade)}
      ${paint("M13 61C20 56 26 58 32 58C42 57 50 58 55 62C50 72 40 73 34 71.6C26 70 16 65 13 61Z", belly(c))}${line("M17 52C24 46 30 42 36 41C46 40 54 44 60 50", INK, 2.6)}${line("M20 55C30 48 46 47 58 56", PALE, 7)}${line("M22 58C32 55 46 55 57 61", INK, 2.4)}
      ${ceye(37, 50, 4.2)}<ellipse cx="13" cy="57.6" rx="2.7" ry="2.3" fill="${INK}"/>${line("M15 62Q20 64.6 24 62", INK, 1.5)}</g>`,

  // ── Hedgehog — a round dome of overlapping spines over a small pale face, pointed wet nose, little feet
  hedgehog: (c) => {
    const spine = (x, y, a, l) => { const k = a * Math.PI / 180, X = Math.cos(k), Y = Math.sin(k); return `M${r1(x + Y * 3)} ${r1(y - X * 3)}L${r1(x + X * l)} ${r1(y + Y * l)}L${r1(x - Y * 3)} ${r1(y + X * 3)}`; };
    const row = (n, a0, a1, rx, ry, l) => Array.from({ length: n }, (_, i) => { const a = a0 + (a1 - a0) * i / (n - 1), k = a * Math.PI / 180; return spine(66 + rx * Math.cos(k), 82 + ry * Math.sin(k), a + 14, l); }).join("");
    return `
    <g class="breathe">${line("M46 100v5q0 3 -4 3h-4M88 100v5q0 3 -4 3h-4", c.line, 9)}${line("M46 100v5q0 2 -4 2h-4M88 100v5q0 2 -4 2h-4", tint(c.body, 0.55), 5)}
      ${shape(c, "M34 84C40 100 56 104 88 103Q100 101 102 88Z", belly(c))}${shape(c, row(17, -160, 18, 34, 42, 12), c.shade, 2)}
      ${paint("M32 88C27 58 42 40 66 39C92 39 107 62 102 95C82 92 60 96 32 88Z", c.shade)}${line("M100.6 95C82 92 66 95 50 93", c.line, 2.2)}
      ${shape(c, row(12, -140, 14, 27, 33, 11) + row(9, -125, 22, 17, 22, 11) + row(6, -110, 40, 7, 10, 11), c.body, 1.4)}</g>
    <g class="head-tilt">${shape(c, "M44 58C30 58 24 70 19 80C15 84 9 84 8 88C8 93 14 95 20 96C32 101 46 100 52 92C58 82 56 60 44 58Z", belly(c))}
      ${shape(c, "M36 62L30 57L38 58L36 50L44 55L46 46L51 54L57 49L56 60L63 60L58 68L63 74L56 76C52 66 44 62 36 62Z", c.body, 2)}
      <circle cx="47" cy="75" r="6.4" fill="${belly(c)}" stroke="${c.line}" stroke-width="2.2"/><circle cx="47" cy="76" r="3" fill="${tint(c.shade, 0.35)}"/>
      ${ceye(31, 79, 3.7)}<circle cx="9.6" cy="87" r="3.5" fill="${INK}"/><circle cx="8.6" cy="85.8" r="1" fill="#fff"/>${line("M17 91Q22 94 27 90", INK, 1.6)}<ellipse cx="37" cy="88" rx="4" ry="2.4" fill="#f29aa0" opacity=".6"/></g>`; },

  // ── Badger — low and wide on short dark legs with digging claws; white face with two black stripes through the eyes
  badger: (c) => `
    <g class="tail-wag">${shape(c, "M94 72C102 66 112 70 114 80C112 88 102 88 94 84Z", tint(c.body, 0.5))}</g>
    <g class="breathe">${stand(c, { x0: 34, x1: 99, ys: 54, yh: 56, sag: -5, yb: 93, yt: 90, lw: 12, gap: 14, sock: [INK, 93, 1], far: tint(INK, 0.1) }).replace(belly(c), INK)}
      ${line("M62 57Q80 57 93 69M58 65Q78 65 95 79M58 74Q74 74 86 83M62 82Q72 82 80 87", tint(c.body, 0.35), 2.4)}${line("M68 61Q79 61 88 67M70 69.6Q80 70 89 77", c.shade, 2.2)}
      ${line("M29 106.4l-2.4 3.4M34 107l-1.4 3.6M39.4 107l-.6 3.6M82 106.4l-2.4 3.4M87 107l-1.4 3.6M92.4 107l-.6 3.6", "#efe6d2", 2.2)}</g>
    <g class="head-tilt">${at(38, 62, shape(c, sym(-20, [5, -20, 10, -19, 13, -17], [15, -24, 24, -24, 25, -16], [25, -11, 24, -9, 22, -7], [26, 0, 22, 8, 15, 14], [11, 22, 6, 25, 0, 25]), PALE)
      + twin(paint("M14.4 -16C16 -21.6 22.6 -21 23.4 -16C23.4 -12 22 -9.6 20.6 -8Z", INK) + paint("M5 -18.8C9 -18.6 12 -17.4 14 -15.6C20 -8 19 2 14 8C10 13 8 16 6.6 18C6 6 3 -6 5 -18.8Z", INK) + `<ellipse cx="11" cy="-1" rx="4" ry="4.4" fill="${PALE}"/>`)
      + ceye(-11, -1, 2.9) + ceye(11, -1, 2.9) + muzzle(0, 15, 4.8, 3.2))}</g>`,

  // ── White-tailed Deer — slender and long-legged, tail flag raised white, main antler beams curving forward with upright tines
  deer: (c) => `
    <g class="tail-wag">${shape(c, "M92 60C90 52 96 44 104 46C108 54 104 62 96 66Z", PALE)}</g>
    <g class="breathe">${stand(c, { x0: 44, x1: 96, ys: 62, yh: 58, yb: 80, yt: 76, lw: 6.4, gap: 10, hoof: "#2b2f37" })}
      ${shape(c, "M34 48C36 60 40 70 47 78C56 82 64 72 66 62C58 60 53 52 52 42Z")}${paint("M35.6 51C38 62 42 71 48 77C52 74 47 60 45 50Z", PALE)}<path d="M52 61Q59 61 66 62.6L58 72Z" fill="${c.body}"/>
      ${`<circle cx="74" cy="65" r="1.9"/><circle cx="82" cy="64" r="1.9"/><circle cx="78" cy="71" r="1.9"/><circle cx="87" cy="70" r="1.9"/><circle cx="68" cy="71" r="1.9"/>`.replace(/^/, `<g fill="${belly(c)}">`)}</g></g>
    <g class="head-tilt">${at(40, 38, twin(line("M5 -12C10 -20 20 -20 19 -31M12 -19L10 -29M18.6 -23.6L25 -28", ANTLER_LINE, 5.6) + line("M5 -12C10 -20 20 -20 19 -31M12 -19L10 -29M18.6 -23.6L25 -28", ANTLER, 3)
      + shape(c, "M9 -8C14 -14 24 -15 29 -11C27 -3 18 0 10 -1Z") + paint("M13 -7C17 -10.6 22 -11.6 26 -9.8C23 -5 17 -3 13 -3.4Z", PALE))
      + shape(c, sym(-14, [7, -14, 12, -10, 12, -3], [12, 5, 8, 10, 8, 16], [8, 22, 4, 24, 0, 24])) + twin(paint("M4 -4C8 -8 12 -4 11 1C9 4 5 3 4 -4Z", PALE, 0.8)) + paint(sym(11, [4, 11, 7, 14, 7, 17], [7, 21, 3, 22.6, 0, 22.6]), PALE)
      + peep(c, -8, -1, 3) + peep(c, 8, -1, 3) + muzzle(0, 15, 4, 3))}</g>`,

  // ── Moose — in profile: shoulder hump, long drooping nose, dewlap under the chin, broad palmate antlers, pale stilt legs
  moose: (c) => `
    <g class="tail-wag">${shape(c, "M104 58q7 3 4 11q-5 0 -7 -6Z")}</g>
    <g class="breathe">${stand(c, { x0: 48, x1: 105, ys: 44, yh: 52, sag: 1, yb: 78, yt: 76, lw: 7.6, gap: 11, far: deepen(c.body, 0.28), hoof: "#2b2f37" }).replace(belly(c), c.shade)}
      ${paint("M60 47Q80 48 95 54Q99 58 100 64Q80 56 58 58Z", c.shade)}</g>
    <g class="head-tilt">${line("M42 40C46 34 50 30 54 28", ANTLER_LINE, 7)}${shape({ line: ANTLER_LINE }, "M50 32C46 24 50 18 55 9L59 15L65 7L68 14L76 8L77 16L86 13L84 21L92 22C86 32 68 38 50 32Z", deepen(ANTLER, 0.18), 2.2)}
      ${shape(c, "M62 36C74 42 78 54 72 68C68 78 58 84 48 80C42 76 40 68 42 60Z")}${paint("M66 39C78 44 82 58 74 72L62 82L50 78L44 56Z", c.body)}
      ${shape(c, "M42 65C52 66 62 62 65 53C67 42 54 32 42 34C34 36 28 44 23 52C16 58 8 62 7 70C7 78 14 82 22 80C30 78 34 70 42 65Z")}
      ${shape(c, "M31 74C31 82 34 88 38 91C41 84 42 76 41 67")}${shape(c, "M50 40C56 34 66 34 71 38C67 46 58 48 51 46Z")}${paint("M55 41Q61 37.6 67 39.4Q62 43.6 55 43.4Z", c.shade)}
      ${paint("M8.6 69C12 63 18 61 24 57C27 63 28 71 21 78C14 80 8 76 8.6 69Z", c.shade)}<ellipse cx="13" cy="68" rx="2.2" ry="3" fill="${INK}" transform="rotate(24 13 68)"/>${line("M12 75.6Q20 76.6 26 71", INK, 1.6)}${peep(c, 38, 47, 3.3)}
      ${line("M45 38C42 32 38 28 34 27", ANTLER_LINE, 7)}${line("M45 38C42 32 38 28 34 27", ANTLER, 4)}${shape({ line: ANTLER_LINE }, "M40 32C30 34 16 30 9 20L17 20L14 12L23 15L24 7L31 13L35 7L39 15C44 20 45 27 40 32Z", ANTLER, 2.2)}</g>`,

  // ── Elk — head high, shaggy dark neck mane, pale body and rump patch, tall backswept antlers with many tines
  elk: (c) => `
    <g class="breathe">${stand(c, { x0: 42, x1: 102, ys: 60, yh: 58, yb: 84, yt: 80, lw: 7.4, gap: 11, sock: [deepen(c.shade, 0.2), 92], far: deepen(c.shade, 0.15), hoof: "#2b2f37" })}
      ${paint("M91 59.4C99 60 103.6 68 102 79C96 77 90 70 91 59.4Z", PALE)}${shape(c, "M97 60q6 2 5 9q-5 0 -6 -5Z", PALE, 2)}</g>
    <g class="head-tilt">${[["M46 33C44 25 36 22 33 10M36 20C32 20 27 17 25 13M40 25C35 26 30 25 27 23", ANTLER_LINE, 5.2], ["M46 33C44 25 36 22 33 10M36 20C32 20 27 17 25 13M40 25C35 26 30 25 27 23", deepen(ANTLER, 0.18), 2.7]].map(([d, k, w]) => line(d, k, w)).join("")}${[[ANTLER_LINE, 5.4], [ANTLER, 2.9]].map(([k, w]) => line("M46 33C49 26 60 28 72 23C78 20 82 16 83 11M53 28.6C54 23 52 17 49 13M62 26.6C64 21 63 15 60 10M72 23C74 19 74 15 72 10", k, w)).join("")}
      ${shape(c, "M50 40C60 48 68 58 67 66L62 69L62 77L56 76L53 85L48 79L42 82L41 74L36 72C38 62 38 56 34 52Z", c.shade)}${line("M50 52Q55 60 54 69M44 56Q47 64 46 72", deepen(c.shade, 0.3), 2)}
      ${shape(c, "M50 35C56 30 64 30 69 34C65 42 57 44 51 42Z")}${shape(c, "M14 53C18 46 28 34 40 31C50 30 56 38 53 46C50 53 42 54 34 56C28 59 20 63 15 62C10 61 10 57 14 53Z")}
      ${paint("M12.6 57C16 52 20 50 24 50C24 56 20 60 15 60.6C13 60.4 12 59 12.6 57Z", belly(c))}<ellipse cx="13.8" cy="55" rx="2.4" ry="2" fill="${INK}"/>${line("M16 59.4Q22 59 26 55.6", INK, 1.5)}${peep(c, 37, 41, 3.2)}</g>`,

  // ── Wild Boar — in profile, wedge-shaped head as big as the chest, bristling crest from brow to rump, curved tusks, tufted tail
  wildboar: (c) => `
    <g class="tail-wag">${line("M100 62Q110 62 109 74", c.line, 5)}${line("M100 62Q110 62 109 74", c.body, 2.2)}${paint("M106 72Q110 70 112 73L111 82L108 79L106 83Z", c.line)}</g>
    <g class="breathe">${stand(c, { x0: 50, x1: 102, ys: 40, yh: 54, sag: 2, yb: 90, yt: 86, lw: 7.6, gap: 13, hoof: "#2b2f37" })}
      ${shape(c, "M36 44L38 32L44 38L48 26L54 34L60 24L65 34L72 28L76 38L83 34L86 43L93 41L95 52L100 54Q88 58 78 54Q60 46 38 50Z", c.shade)}${line("M80 72Q86 80 82 90M66 58l3 5M75 62l3 5M70 70l3 5M84 62l3 4", c.shade, 2.2)}</g>
    <g class="head-tilt">${shape(c, "M40 40C50 34 62 42 64 58C66 76 56 88 44 88C34 88 28 84 20 83L12 86Q7 82 8 75L12 70C22 66 28 52 40 40Z")}${paint("M42 86C34 86 28 82 21 81.4C30 78 40 78 48 72C58 70 60 78 54 83Q48 86.6 42 86Z", c.shade, 0.8)}
      ${shape(c, "M44 44C40 34 42 26 48 22C56 26 58 36 55 45Z")}${paint("M47 40C45 34 46 29 48.4 26.6C52 30 53 36 51.6 41Z", c.shade)}
      ${shape(c, "M12 70Q17 72 18 77Q18 82 13 86Q7 84 7 77Q8 71 12 70Z", "#c98f86", 2.2)}<ellipse cx="11.4" cy="77.6" rx="1.5" ry="2.3" fill="${INK}"/>${line("M20 82.6Q29 83.6 35 79", c.line, 2)}
      ${shape({ line: "#8f8468" }, "M23 83Q20 76 23 69Q30 74 29.6 82.6Z", PALE, 1.8)}${peep(c, 38, 60, 3)}${line("M33 54Q38 52 43 56", c.line, 2.4)}</g>`,

  // ── Beaver — sits upright with a gnawed stick, orange front teeth, flat paddle tail with a scale lattice
  beaver: (c) => `
    <g class="tail-wag">${shape(c, "M74 98C78 84 92 70 104 72C114 76 112 92 104 101C94 109 80 108 72 104Z", c.shade)}${line("M82 88L94 105M90 79L103 98M98 74L109 89M78 97L101 74M84 103L109 80M95 104L111 90", c.line, 1.5, 0.8)}</g>
    <g class="breathe">${at(50, 0, shape(c, sym(50, [16, 50, 24, 60, 28, 76], [32, 92, 26, 106, 14, 107], [8, 108, 4, 107, 0, 107])) + paint(sym(64, [12, 64, 18, 76, 18, 88], [17, 100, 8, 104, 0, 104]), belly(c), 0.9)
      + twin(shape(c, "M9 101C16 97 28 99 29 105C28 110 14 110 8 108Q5 104 9 101Z", c.shade) + line("M15 102.6l-2 4.6M20 102.6l-1 5", c.line, 1.4)))}
      ${line("M22 86L78 76", "#6b4a2a", 9)}${line("M22 86L78 76", "#b98a58", 5.6)}<ellipse cx="78" cy="76" rx="2.4" ry="3.6" fill="#ecd3a2"/>${line("M34 84l3 -.6M56 80l4 -.8", "#8a6238", 1.6)}
      ${at(50, 0, twin(shape(c, "M24 66C28 76 22 86 12 88C7 88 6 82 10 80C15 78 16 74 16 70")))}</g>
    <g class="head-tilt">${at(50, 38, shape(c, sym(-22, [6, -22, 11, -21, 15, -18], [17, -24, 27, -22, 26, -13], [26, -10, 25, -8, 23, -7], [28, 2, 29, 14, 20, 20], [14, 24, 6, 24, 0, 24]))
      + twin(paint("M18 -16C20 -19 24 -17 23.4 -13C23 -11 21.6 -10 20.4 -9.6Z", c.shade)) + `<path d="M-4.6 14H4.6V25Q4 27 0.4 27V16H-0.4V27Q-4 27 -4.6 25Z" fill="#f0a23c" stroke="#8a5312" stroke-width="1.4" stroke-linejoin="round"/>`
      + twin(shape(c, "M0 7C6 3 17 5 17 13C16 20 5 20 0 15Z", belly(c), 1.8) + `<g fill="${c.shade}"><circle cx="8" cy="11" r="1"/><circle cx="12" cy="10" r="1"/><circle cx="11" cy="14" r="1"/></g>`)
      + peep(c, -11, -3, 3.4) + peep(c, 11, -3, 3.4) + muzzle(0, 5, 5.4, 0))}</g>`,

  // ── River Otter — up on its hind feet to look round, forepaws on the chest, long sleek body, webbed feet, thick tapering tail, pale throat, whiskers
  otter: (c) => `
    <g class="tail-wag">${shape(c, "M64 86C80 84 98 88 113 104Q115 109 109 109C92 109 76 110 60 108Z")}${line("M74 95Q90 96 103 103", c.shade, 2.6)}</g>
    <g class="breathe">${at(46, 0, shape(c, sym(44, [12, 44, 16, 52, 17, 62], [18, 72, 26, 80, 26, 94], [26, 104, 18, 107, 10, 107], [6, 108, 3, 107, 0, 107])) + paint(sym(50, [9, 52, 10, 64, 11, 74], [15, 82, 14, 102, 0, 104]), belly(c))
      + twin(line("M20 82Q13 86 13 95", c.line, 2) + shape(c, "M5 102C10 96 22 97 27 103C29 108 24 110 15 110H8Q3 107 5 102Z", c.shade) + line("M13 109v-4M19 109v-4", c.line, 1.5)
      + shape(c, "M15 56C22 62 22 76 12 81C6 83 2 80 4 76C10 74 12 70 12 65") + line("M5 80.6l1.4 -2.6M8.4 81.6l1 -3", c.line, 1.4)))}${line("M43 91q3 2.4 6 0M42 97q4 2.6 8 0", c.shade, 1.8)}</g>
    <g class="head-tilt">${at(46, 30, shape(c, sym(-20, [8, -20, 14, -18, 18, -13], [24, -15, 27, -9, 24, -4], [28, 4, 26, 14, 18, 18], [12, 22, 5, 23, 0, 23]))
      + twin(paint("M19.6 -10.4C22.6 -11.4 24 -8.6 22 -6Z", c.shade) + paint("M0 5C8 2 17 4 22 11C19 17 12 20 0 21.4Z", belly(c))) + twin(line("M14 9Q22 7 29 7M14 12Q22 12.6 29 14.6", tint(c.line, 0.45), 1.2) + `<g fill="${c.shade}"><circle cx="8" cy="10" r=".9"/><circle cx="11" cy="12.6" r=".9"/></g>`)
      + peep(c, -11, -3, 3.4) + peep(c, 11, -3, 3.4) + muzzle(0, 5, 5.4, 4.4))}</g>`,

  // ── Skunk — small black walker under a huge plume tail; a white cap that forks into two back stripes, thin white blaze
  skunk: (c) => `
    <g class="tail-wag">${shape(c, "M84 88C72 78 70 62 76 48C70 40 72 26 82 18C90 8 104 12 104 22C114 28 112 42 108 50C114 62 110 78 100 90C94 96 88 94 84 88Z")}${paint("M86 86C78 74 78 62 84 50C78 42 80 30 88 22C94 16 100 20 98 27C106 32 104 42 100 50C106 62 102 76 94 87C91 90 88 90 86 86Z", PALE)}${line("M90 78C86 68 88 58 92 50C90 42 90 36 93 30", c.shade, 3)}</g>
    <g class="breathe">${stand(c, { x0: 34, x1: 88, ys: 64, yh: 62, sag: -3, yb: 95, yt: 93, lw: 9, gap: 13 }).replace(belly(c), tint(c.body, 0.14))}${paint("M44 64.6C58 58 76 58 84 64.6C88 68 89 74 88 80C80 70 60 66 46 74Z", PALE)}${line("M31 106.4v2M35.6 106.4v2M40 106.4v2M76 106.4v2M80.6 106.4v2M85 106.4v2", PALE, 1.6)}</g>
    <g class="head-tilt">${at(36, 58, shape(c, sym(-19, [6, -19, 10, -18, 13, -15], [16, -22, 25, -20, 24, -11], [23, -8, 22, -7, 21, -5], [25, 3, 22, 12, 13, 17], [9, 22, 4, 24, 0, 24]))
      + twin(paint("M16.4 -13.6C18 -17.6 22 -16.4 21.4 -11.6C21 -9.8 20.4 -9 19.4 -8.4Z", "#e79aa6")) + paint("M-9 -16.2C-4 -18 4 -18 9 -16.2C7 -10 2.6 -8 1.8 6H-1.8C-2.6 -8 -7 -10 -9 -16.2Z", PALE)
      + peep(c, -10, 0, 3.2) + peep(c, 10, 0, 3.2) + `<ellipse cx="0" cy="16" rx="7" ry="6" fill="${tint(c.body, 0.35)}"/>` + muzzle(0, 12.6, 4.2, 3.4))}</g>`,

  // ── Mole — bursts out of its molehill: velvet barrel body, round pink snout, pin-prick eyes, huge pink shovel hands
  mole: (c) => `
    <g class="breathe">${at(60, 0, shape(c, sym(20, [18, 20, 28, 34, 31, 54], [34, 74, 34, 90, 33, 104], [20, 106, 8, 106, 0, 106])) + paint(sym(66, [12, 66, 19, 78, 20, 92], [20, 98, 18, 104, 0, 104]), belly(c), 0.7) + twin(line("M24 40Q28 50 29 60M20 54Q23 60 24 66", c.shade, 2.2)))}</g>
    ${shape({ line: "#4a3220" }, "M7 110C12 98 22 92 32 93C38 88 48 92 54 95C62 90 74 90 82 94C94 90 108 98 113 110Q60 113 7 110Z", "#7a5638")}${line("M22 102h4M42 104h5M66 101h4M88 103h5M56 107h3", "#a57c54", 2.6)}<circle cx="34" cy="100" r="2.4" fill="#5a3e28"/><circle cx="78" cy="106" r="2.4" fill="#5a3e28"/>
    <g class="breathe">${at(60, 0, twin(shape(c, "M27 64C38 66 44 74 42 82L30 84C26 80 25 72 27 64Z") + shape({ line: "#a8566a" }, "M28 82C32 76 44 76 47 82L52 90L46 88.6L49 97L42.6 92L41 100L36.6 92.6L31 98L31.4 90L25 92Z", "#f2a3b0", 2)))}</g>
    <g class="head-tilt">${at(60, 44, shape({ line: "#a8566a" }, sym(0, [6, 0, 9, 5, 10, 11], [10, 18, 5, 20, 0, 20]), "#f2a3b0", 2.2) + `<ellipse cx="-3" cy="12" rx="1.5" ry="2" fill="#a8566a"/><ellipse cx="3" cy="12" rx="1.5" ry="2" fill="#a8566a"/><ellipse cx="0" cy="5" rx="4" ry="1.7" fill="#fff" opacity=".5"/>`
      + twin(line("M12 12Q19 10 25 11M12 15.6Q19 16 24 19", tint(c.body, 0.6), 1.3)) + ceye(-14, -5, 2.6) + ceye(14, -5, 2.6) + line("M-7 23Q0 28.6 7 23", c.line, 2))}</g>`,

  // ── Bat — wings spread wide on long finger bones with scalloped edges, big cupped ears, furry chest, tiny feet
  bat: (c) => `
    <g class="tail-wag">${at(60, 0, twin(shape(c, "M8 62C16 46 26 34 38 28L40 22L43 29C50 40 53 54 53 72C48 66 42 68 40 76C35 70 28 72 26 82C21 76 14 78 8 84Z", tint(c.shade, 0.2)) + line("M41 29C36 42 38 60 40 74M40 30C28 44 24 62 26 80M39 30C24 38 14 52 9 62", c.line, 2)))}</g>
    <g class="breathe">${at(60, 0, twin(line("M6 92v8M6 100l-3 3M6 100v4M6 100l3 3", c.line, 2.4)) + shape(c, sym(50, [12, 50, 17, 60, 17, 74], [17, 88, 9, 96, 0, 96])) + shape(c, sym(60, [8, 60, 12, 64, 12, 70], [10, 72, 9, 74, 8, 78], [5, 77, 4, 80, 0, 84]), tint(c.body, 0.45), 1.6))}</g>
    <g class="head-tilt">${at(60, 46, shape(c, sym(-14, [3, -14, 5, -14, 7, -15], [9, -28, 16, -36, 23, -36], [27, -26, 26, -14, 21, -6], [25, 4, 21, 14, 13, 17], [8, 20, 4, 20, 0, 20])) + twin(paint("M11 -14C13 -24 17 -30 21.4 -32C23.6 -24 22 -15 18.6 -8.6C16 -12 14 -13.6 11 -14Z", tint(c.body, 0.35))) + paint(sym(5, [7, 5, 12, 8, 12, 12], [10, 18, 4, 18.4, 0, 18.4]), tint(c.body, 0.4))
      + peep(c, -10, 0, 4.2) + peep(c, 10, 0, 4.2) + muzzle(0, 7.6, 3.6, 3.2) + paint("M-5.4 13.2L-3.8 17L-2.2 13.8ZM5.4 13.2L3.8 17L2.2 13.8Z", "#fff"))}</g>`,

  // ── Barred Owl — big round head with no ear tufts, ringed facial discs, dark eyes, yellow bill, barred collar over a streaked belly
  owl: (c) => `
    ${line("M18 105Q60 99 102 105", "#4f3620", 9)}${line("M18 104.6Q60 98.6 102 104.6", "#8a6238", 5)}
    <g class="tail-wag">${shape(c, "M50 92H70L73 112Q60 115 47 112Z", c.shade)}${line("M50 107Q60 110 70 107", tint(c.body, 0.6), 2)}</g>
    <g class="breathe">${at(60, 0, shape(c, sym(44, [18, 44, 32, 54, 32, 74], [32, 92, 16, 102, 0, 102]), belly(c)) + line("M0 74v6M-9 74v7M9 74v7M-4.6 85v6M4.6 85v6M-13 86v5M13 86v5M0 94v4", c.shade, 2.8)
      + line("M-18 58Q0 66 18 58M-18 64Q0 72 18 64", c.shade, 2.8) + twin(shape(c, "M22 48C34 54 38 72 33 88C30 94 27 97 23 99C18 86 16 66 22 48Z") + line("M23 62Q29 64 34 62M21.6 72Q28 75 35 72M22 82Q28 85 33.6 82", belly(c), 2.4))
      + twin(line("M8 100v5M12.6 99.6v5M3.6 100v5", "#8a5a14", 5) + line("M8 100v5M12.6 99.6v5M3.6 100v5", "#f0b03c", 2.6)))}</g>
    <g class="head-tilt">${at(60, 36, shape(c, sym(-26, [18, -26, 33, -16, 33, 1], [33, 17, 18, 25, 0, 25])) + line("M-14 -21Q0 -26 14 -21M-21 -16Q0 -23 21 -16", tint(c.body, 0.5), 2)
      + twin(`<circle cx="13.4" cy="1" r="14.4" fill="${tint(c.body, 0.66)}" stroke="${c.shade}" stroke-width="2.4"/><circle cx="13" cy="1" r="9.6" fill="none" stroke="${c.shade}" stroke-width="1.5" opacity=".6"/>`) + ceye(-12, 1, 5.6) + ceye(12, 1, 5.6)
      + paint("M0 -14C3 -6 3 -2 0 4C-3 -2 -3 -6 0 -14Z", c.body) + `<path d="M-4 5Q0 1 4 5Q4 11 0 15Q-4 11 -4 5Z" fill="#f0b03c" stroke="#8a5a14" stroke-width="1.6" stroke-linejoin="round"/>`)}</g>`,

  // ── Woodpecker — props on its stiff tail against a trunk, chisel bill at a fresh hole, red crest, black eye stripe and barred wing
  woodpecker: (c) => `
    ${shape({ line: "#4a3220" }, "M10 7H34C32 30 36 60 33 84L38 113H7C11 80 8 40 10 7Z", "#8a6440")}${line("M16 16v18M25 58v20M16 84v16M27 92v10M15 52v14", "#6b4a2c", 2.4)}<ellipse cx="29" cy="39" rx="4.6" ry="6" fill="#3a2616"/>
    <g class="tail-wag">${shape({ line: INK }, "M68 84C64 96 54 106 42 113Q38 110 41 105C46 98 50 90 54 82Z", c.shade)}${line("M61 88Q54 100 45 108", INK, 2)}</g>
    <g class="breathe">${line("M56 76L40 76M40 76l-6 -4M40 76l-6 3M56 84L42 86M42 86l-6 -2M42 86l-5 5", c.line, 3.2)}
      ${shape(c, "M56 38C48 48 44 64 48 78C52 88 62 92 70 86C82 76 90 58 84 40C78 32 64 32 56 38Z")}${paint("M57 44C50 54 47 66 50.4 77C53 84 58 87 63 86C60 74 60 58 64 44Z", belly(c))}
      ${shape(c, "M72 44C86 46 96 60 94 76C90 86 80 94 70 98C64 84 62 58 72 44Z", INK)}${line("M71 56Q80 60 91 60M68.6 66Q78 71 92 71M68.6 76Q77 81 88 81M70 86Q74 88 79 88", PALE, 3)}</g>
    <g class="head-tilt">${shape({ line: "#8c1a1a" }, "M58 20C62 9 78 6 92 11C88 14 90 16 95 18C89 20 90 25 94 29C88 30 84 32 80 34Z", "#e23b34")}
      ${shape(c, "M52 30C54 20 64 16 74 19C86 23 90 34 85 44C78 52 62 52 55 44C51 40 51 34 52 30Z")}${paint("M56 21C62 15 76 15 83 23C80 27 72 24 66 24C61 24 57 25 54 27Z", "#e23b34")}${paint("M54 40C62 38 74 38 86 41C83 47 77 49 72 48C66 44 60 44 55 43Z", INK)}
      ${shape({ line: "#4a4d52" }, "M53 30L28 38.6Q27 40 29 40.6L54 41Q57 35 53 30Z", "#8d939b", 2)}${line("M54 36L36 38.8", "#4a4d52", 1.4)}${peep(c, 65, 31.4, 3.8)}</g>`,

  // ── Porcupine — blunt-nosed walker under a cape of long banded quills that sweep back from the brow and rise over the rump
  porcupine: (c) => {
    const quills = (n, a0, a1, rx, ry, l) => Array.from({ length: n }, (_, i) => { const k = (a0 + (a1 - a0) * i / (n - 1)) * Math.PI / 180, x = 62 + rx * Math.cos(k), y = 84 + ry * Math.sin(k), b = k * 0.72 + 0.1, L = l * (0.86 + 0.14 * (i % 2)); return [x, y, x + L * Math.cos(b), y + L * Math.sin(b)]; });
    const spike = ([x, y, X, Y], k0, k1, w) => { const L = Math.hypot(X - x, Y - y), u = (Y - y) / L * w, v = (x - X) / L * w, A = [x + (X - x) * k0, y + (Y - y) * k0], B = [x + (X - x) * k1, y + (Y - y) * k1], t = 1 - k0, e = Math.max(1 - k1, 0.02);
      return `M${r1(A[0] + u * t)} ${r1(A[1] + v * t)}L${r1(B[0] + u * e)} ${r1(B[1] + v * e)}L${r1(B[0] - u * e)} ${r1(B[1] - v * e)}L${r1(A[0] - u * t)} ${r1(A[1] - v * t)}Z`; };
    const draw = (q) => q.map((a) => shape(c, spike(a, 0, 1, 4), PALE, 1.8)).join("") + paint(q.map((a) => spike(a, 0.02, 0.45, 3.6)).join(""), c.shade) + paint(q.map((a) => spike(a, 0.66, 0.84, 3.4)).join(""), c.shade);
    return `
    <g class="breathe">${draw(quills(17, -142, 6, 25, 32, 24))}${shape(c, "M34 90C30 68 44 50 66 50C88 50 100 70 98 92C98 96 94 99 92 100C92 104 93 108 88 108H74Q69 107 71 103.6Q74 101.6 77 101L76 98H53C52 101 54 108 48 108H34Q29 107 31 103.6Q34 101.6 37 101L37 97Z", c.shade)}${draw(quills(14, -140, 10, 22, 22, 22))}${draw(quills(9, -130, 24, 9, 11, 22))}
      ${paint("M38 92Q62 100 92 94L90 99H40Z", c.body)}${line("M33.6 105.6l-1 2.6M38 106l-.6 2.6M42.4 106l-.4 2.6M73.6 105.6l-1 2.6M78 106l-.6 2.6M82.4 106l-.4 2.6", PALE, 1.8)}</g>
    <g class="head-tilt">${shape(c, "M44 54L38 44L36 54L29 47L30 57C20 62 12 70 9 78C6 86 10 92 18 93C32 97 46 95 51 84C55 74 52 60 44 54Z")}${paint("M10.4 80C14 76 22 78 25 84C26 89 24 92 21 92.6C12 92 8.6 87 10.4 80Z", belly(c))}
      ${shape(c, "M40 70C41 64 48 63 50 68C50 74 45 77 41 75Z", tint(c.body, 0.3), 2)}${peep(c, 27, 72, 3.7)}<ellipse cx="11" cy="80" rx="3.6" ry="3" fill="${INK}"/><circle cx="10" cy="79" r=".9" fill="#fff"/>${line("M15 87.6Q20 90 25 86.6", INK, 1.6)}</g>`; },
};

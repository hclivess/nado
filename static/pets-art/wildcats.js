// pets-art/wildcats.js — hand-drawn SVG art for WILD CATS & CANINES (NADO Pets).
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint within x,y 6..114. Palette-driven:
// c.body (main fill) · c.shade (spots, patches) · c.line (outline); only eyes, noses, tongues and true black or white
// markings are fixed. Animate: torso .breathe, head .head-tilt, tails .tail-wag. Keys are the animals' name-slugs.
import { ceye, tint, deepen, belly, lum, INK, tube } from "../pets-draw.js";

const AMBER = "#f2b63c";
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
// a wild cat's eye: coloured iris in a dark rim, slanted lid, round pupil (blinks with the page's .blink)
const iris = (x, y, col = AMBER, r = 4) => `<g class="blink"><ellipse cx="${x}" cy="${y}" rx="${r1(r + 1.2)}" ry="${r1(r + 0.9)}" fill="${INK}"/><ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r1(r * 0.94)}" fill="${col}"/><ellipse cx="${x}" cy="${y}" rx="${r1(r * 0.5)}" ry="${r1(r * 0.7)}" fill="${INK}"/><circle cx="${r1(x - r * 0.35)}" cy="${r1(y - r * 0.4)}" r="${r1(r * 0.3)}" fill="#fff"/></g>`;
// a cat's nose pad and split upper lip, whiskers from both pads
const catnose = (c, y, w = 4, col = "#c9707a") => `<path d="M${-w} ${r1(y - w * 0.4)}Q0 ${r1(y - w * 0.8)} ${w} ${r1(y - w * 0.4)}Q${r1(w * 0.4)} ${r1(y + w * 0.6)} 0 ${r1(y + w * 0.7)}Q${r1(-w * 0.4)} ${r1(y + w * 0.6)} ${-w} ${r1(y - w * 0.4)}Z" fill="${col}" stroke="${INK}" stroke-width="1.1" stroke-linejoin="round"/>` + line(`M0 ${r1(y + w * 0.7)}v2q-1.4 3.6 -5.4 2.2M0 ${r1(y + w * 0.7 + 2)}q1.4 3.6 5.4 2.2`, INK, 1.5) + twin(line(`M9 ${y + 1}Q17 ${y - 1} 25 ${y - 1}M9 ${y + 4}Q17 ${y + 4} 24 ${y + 6}`, tint(c.line, 0.5), 1.1));
// rosettes: [x, y, r] each, three loose petals round a darker coat centre (every one turned a little further), with a dot inside when asked
const rosettes = (c, list, dot, col = c.line) => list.map(([x, y, r], i) => `<ellipse cx="${x}" cy="${y}" rx="${r1(r * 0.9)}" ry="${r1(r * 0.8)}" fill="${c.shade}" opacity=".6"/><ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r1(r * 0.86)}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="${r1(r * 0.95)} ${r1(r)}" stroke-dashoffset="${r1((i * r * 0.7) % 9)}"/>` + (dot ? `<circle cx="${x}" cy="${y}" r=".9" fill="${col}"/>` : "")).join("");
// a black ear tassel, edged in a lifted line colour so it shows on a dark page
const tuft = (c, d) => line(d, tint(c.line, 0.3), 5.4) + line(d, INK, 2.8);
const dots = (list, col, r = 1.8) => `<g fill="${col}">${list.map(([x, y, k = 1]) => `<ellipse cx="${x}" cy="${y}" rx="${r1(r * k * 1.15)}" ry="${r1(r * k)}"/>`).join("")}</g>`;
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

export const ART_WILDCATS = {
  // ── Jaguar — the heavyweight: huge jaw, barrel chest on short thick legs, rosettes with a dot inside, ringed tail tip
  jaguar: (c) => `
    <g class="tail-wag">${tube("M94 62C106 62 108 76 104 86C102 92 104 98 109 100", c.body, c.line, 7.4)}${line("M101.6 90L107 91.6M102 97L106 93.6M105 79.6l3 .6M103.6 68l3 -2", c.line, 2.6)}</g>
    <g class="breathe">${stand(c, { x0: 34, x1: 97, ys: 50, yh: 52, sag: 2, yb: 87, yt: 84, lw: 12, gap: 14 })}${rosettes(c, [[62, 60, 4.6], [73, 63, 4.6], [84, 60, 4.4], [67, 72, 4.4], [79, 74, 4.6], [90, 70, 4.2], [89, 82, 3.6], [57, 78, 3.6]], 1)}${dots([[38, 90], [43, 95], [38, 100], [91, 92], [87, 97], [93, 101], [52, 86], [70, 82]], c.line, 1.6)}</g>
    <g class="head-tilt">${at(38, 45, shape(c, sym(-21, [6, -21, 10, -20, 14, -18], [17, -27, 28, -25, 26, -13], [25, -10, 25, -9, 25, -7], [31, 2, 29, 13, 21, 18], [15, 24, 6, 25, 0, 25])) + twin(paint("M17 -17.6C19 -23 24.6 -21.6 23.6 -14.6C22.6 -12 21.6 -11 20.6 -10.6Z", INK)) + paint(sym(2, [7, 0, 14, 5, 16, 11], [15, 19, 8, 23.4, 0, 23.4]), belly(c))
      + dots([[0, -16], [-6, -17], [6, -17], [-3, -12], [3, -12], [-10, -13], [10, -13], [-21, 0], [21, 0], [-23, 6], [23, 6], [-19, 10], [19, 10], [-7, 13.6, 0.5], [7, 13.6, 0.5], [-10, 12, 0.5], [10, 12, 0.5]], c.line, 1.5) + iris(-10.6, -2, AMBER, 3.6) + iris(10.6, -2, AMBER, 3.6) + catnose(c, 7.6, 5))}</g>`,

  // ── Cougar — plain tawny coat, small neat head with dark muzzle bars, sitting tall with the long dark-tipped rope tail raised behind
  cougar: (c) => `
    <g class="tail-wag">${tube("M70 98C88 104 104 98 104 80C104 64 94 56 98 42", c.body, c.line, 8)}${line("M96.6 51C96 47 97 44 98 41", deepen(c.line, 0.4), 8.6)}</g>
    <g class="breathe">${at(54, 0, sit(c, { w: 16, h: 27, top: 46, lw: 8.6 }) + line("M-22 84Q-15 80 -14 92M22 84Q15 80 14 92", c.line, 2))}</g>
    <g class="head-tilt">${at(54, 36, shape(c, sym(-20, [5, -20, 9, -19, 12, -18], [15, -28, 26, -27, 25, -14], [24, -10, 23, -8, 22, -6], [27, 3, 24, 12, 16, 16], [12, 22, 6, 23, 0, 23])) + twin(paint("M15 -17C17 -24 23 -22.6 22.4 -15C21.6 -12 20.4 -11 19 -10.4Z", c.shade)) + paint(sym(3, [7, 1, 13, 6, 13, 12], [12, 19, 6, 21.4, 0, 21.4]), PALE)
      + twin(paint("M6 4C10 2 14 6 14.6 11C14 15 12 17 10.6 17C12 12 10 7 6 4Z", deepen(c.line, 0.35)) + paint("M5 -8Q10 -12 15 -8Q10 -7.4 5 -8Z", belly(c))) + iris(-9.6, -2.4, "#c9d46a", 3.5) + iris(9.6, -2.4, "#c9d46a", 3.5) + catnose(c, 7, 4.4))}</g>`,

  // ── Lynx — long black ear tufts, a forked beard of cheek ruff, thick faintly spotted coat, snowshoe paws and a black-ended bobtail
  lynx: (c) => `
    <g class="tail-wag">${tube("M78 84L93 76", c.body, c.line, 9)}${line("M90 77.6L94 75.4", INK, 9.6)}</g>
    <g class="breathe">${at(56, 0, sit(c, { w: 18, h: 29, top: 48, lw: 10.6 }) + dots([[-21, 74], [-24, 82], [-19, 88], [21, 74], [24, 82], [19, 88], [-23, 95], [23, 95], [-13, 84, 0.8], [13, 84, 0.8]], c.shade, 2.3))}</g>
    <g class="head-tilt">${at(56, 42, twin(tuft(c, "M22.4 -24C22.8 -27.6 24.6 -30.6 27.4 -32")) + shape(c, sym(-19, [4, -20, 7, -19, 9, -18], [12, -24, 18, -28, 23, -28], [26, -21, 26, -13, 22, -6], [27, -2, 28, 4, 34, 9], [29, 10, 29, 13, 32, 18], [25, 17, 24, 20, 24, 27], [18, 22, 15, 20, 11, 20], [7, 22, 4, 22, 0, 22])) + twin(paint("M12.6 -16.4C14.6 -20.6 18 -24 21.4 -24.4C23 -19 22.6 -13.6 19 -8.6Z", tint(INK, 0.25)))
      + twin(paint("M13 6C20 5 26 7 30.6 9.8C26.6 11 26.6 13 28.4 16.2C23 15.6 21.6 18 21.8 22.6C18 18.6 14 17.6 11 17.8Z", belly(c)) + line("M17 8Q23 9 27 13M15 13Q19 14 21 19", INK, 1.7)) + paint(sym(2, [7, 0, 12, 5, 12, 11], [11, 18, 5, 20.4, 0, 20.4]), PALE) + line("M0 -16v6M-5 -16l1.6 6M5 -16l-1.6 6", c.shade, 2)
      + iris(-10, -2, "#e6b84a", 3.8) + iris(10, -2, "#e6b84a", 3.8) + catnose(c, 6.6, 4.4))}</g>`,

  // ── Bobcat — smaller striped prowler standing alert, barred legs, short ruff, tiny ear tips and a stubby tail white underneath
  bobcat: (c) => `
    <g class="tail-wag">${shape(c, "M88 58C94 48 100 42 107 42C112 46 110 54 104 56C100 58 96 64 94 68Z")}${paint("M107 43.4C110.4 46.4 109 53 103.4 54.8Q101.6 50 102.6 44.6Q105 43.2 107 43.4Z", INK)}${line("M95.4 52l4 5M99.4 47.6l2.6 4", c.shade, 2.2)}</g>
    <g class="breathe">${stand(c, { x0: 38, x1: 97, ys: 54, yh: 54, sag: 5, yb: 82, yt: 78, lw: 9, gap: 13 })}${dots([[62, 62], [70, 65], [78, 62], [86, 61], [66, 72], [75, 73], [84, 70], [92, 68], [57, 70], [90, 78], [60, 78, 0.8], [71, 79, 0.8]], c.line, 2)}${line("M40 88q4 2 8 0M40 94q4 2 8 0M88 91q4 1.6 8.4 0M88 97q4 1.6 8.4 0", c.line, 2.1)}</g>
    <g class="head-tilt">${at(38, 46, twin(tuft(c, "M21 -26L23 -32")) + shape(c, sym(-19, [4, -20, 7, -19, 10, -18], [13, -24, 17, -28, 21, -28.6], [25, -22, 25, -14, 22, -6], [25, 0, 27, 5, 30, 8], [27, 10, 26, 12, 26, 16], [21, 16, 18, 17, 14, 19], [9, 22, 5, 23, 0, 23])) + twin(paint("M13 -16.4C15 -21 17.6 -24 20 -25C22 -20 22 -13.6 18.8 -8.6Z", c.shade) + `<ellipse cx="18.6" cy="-15.6" rx="2.6" ry="3.4" fill="${PALE}"/>`)
      + paint(sym(3, [7, 1, 12, 6, 12, 12], [11, 19, 5, 21.4, 0, 21.4]), PALE) + line("M-6 -17.6l1.6 7M0 -18v7M6 -17.6l-1.6 7M16 0Q21 1 25 5M15 5Q19.6 7 22.6 12M-16 0Q-21 1 -25 5M-15 5Q-19.6 7 -22.6 12", c.line, 1.9) + iris(-9.6, -1.4, "#b9d765", 3.6) + iris(9.6, -1.4, "#b9d765", 3.6) + catnose(c, 7.6, 4.2))}</g>`,

  // ── Ocelot — lounging along a branch, chains of long open blotches down the flank, two cheek stripes, big dark eyes, ringed tail hanging
  ocelot: (c) => `
    <g class="tail-wag">${tube("M92 74C106 72 108 84 104 94C102 100 104 105 108 107", c.body, c.line, 6.6)}${line("M100.6 73.4l-1 5M108 82l-5.6 1M106.8 91.4l-5.4 -2M103 101l5 -2", c.line, 2.8)}</g>
    ${line("M12 98C40 90 80 104 104 94", "#4f3620", 12)}${line("M12 97.4C40 89.4 80 103.4 104 93.4", "#8a6238", 8)}${line("M24 96q8 -2 16 -.6M58 98q8 1.6 14 1.4", "#6b4a2a", 1.8)}
    <g class="breathe">${shape(c, "M34 60C48 50 78 48 92 58C104 68 102 86 92 93C78 98 50 96 38 92C28 84 26 68 34 60Z")}${paint("M36 78C48 90 70 92 84 92C70 96 50 95 39 91Q34 86 36 78Z", belly(c))}
      ${["M54 60C60 56 68 56 72 59C68 63 60 64 54 60Z", "M76 60C82 58 88 61 91 66C85 67 79 65 76 60Z", "M52 70C58 67 66 68 70 71C65 75 57 75 52 70Z", "M74 71C78 69 82 71 84 74C81 77 76 76 74 71Z", "M57 81C62 78 68 80 71 82C67 86 61 86 57 81Z"].map((d) => shape(c, d, c.shade, 2)).join("")}${line("M96 88C98 78 90 72 82 78C78 82 78 88 82 92", c.line, 2.2)}
      ${shape(c, "M78 90C84 86 96 88 96 94C94 100 80 99 74 97Q73 93 78 90Z")}${shape(c, "M44 78C46 88 40 92 28 92C20 91 17 97 21 100C32 104 48 102 55 92")}${shape(c, "M30 84C32 92 30 96 27 106C26 111 34 112 37 108C41 100 43 94 42 86")}${line("M31 98l7 1.6M30 103l7 1.6M31 93l-1 7", c.line, 1.9)}</g>
    <g class="head-tilt">${at(42, 50, shape(c, sym(-20, [5, -20, 8, -19, 11, -18], [15, -27, 27, -27, 26, -14], [25, -10, 23, -7, 22, -5], [26, 4, 22, 13, 14, 17], [10, 21, 5, 22, 0, 22])) + twin(paint("M14.6 -17C17 -23.6 24.4 -23.6 23.4 -14.6C22.6 -12 21 -10 19.6 -9.4Z", INK) + `<ellipse cx="20" cy="-16" rx="2.4" ry="3" fill="${PALE}"/>`) + paint(sym(2, [6, 0, 11, 5, 11, 11], [10, 17, 5, 20.4, 0, 20.4]), PALE)
      + twin(line("M4 -17.6Q3.6 -12 5.6 -7M15 0Q20 2 23.4 3M14 5Q18 8 20 12", c.line, 2.1) + paint("M5 -8Q10 -12 15 -8Q10 -7.4 5 -8Z", PALE)) + dots([[0, -15, 0.8], [0, -10.6, 0.7]], c.line) + iris(-9.8, -1, "#b5793a", 4.5) + iris(9.8, -1, "#b5793a", 4.5) + catnose(c, 7, 4.2))}</g>`,

  // ── Caracal — plain red-gold cat sitting upright, tall black ears ending in long drooping tassels, black brow and tear lines
  caracal: (c) => `
    <g class="tail-wag">${tube("M70 100C84 104 94 98 96 86", c.body, c.line, 6.6)}</g>
    <g class="breathe">${at(56, 0, sit(c, { w: 13, h: 23, top: 52, lw: 7 }) + line("M-19 88Q-13 84 -12 95M19 88Q13 84 12 95", c.line, 2))}</g>
    <g class="head-tilt">${at(56, 50, twin(tuft(c, "M21 -34C25 -40 30 -38 32 -30")) + shape(c, sym(-18, [4, -18.6, 6, -18, 8, -17], [11, -26, 16, -34, 22, -37], [27, -28, 26, -14, 21, -5], [24, 2, 21, 11, 13, 15], [9, 20, 5, 21, 0, 21])) + twin(paint("M11.6 -16C14 -24 17.6 -30 21.4 -33C24 -26 23 -14 18.6 -8Z", INK) + paint("M13.6 -13C15.6 -19 18 -23 20 -25C21 -19 20 -13 17.6 -9.4Z", PALE))
      + paint(sym(3, [6, 1, 10, 6, 10, 11], [9, 17, 5, 19.4, 0, 19.4]), PALE) + twin(line("M4 -13Q5 -7 7 -5.6M6.6 4Q5 6 4.4 7.6", INK, 2.1) + paint("M6 -7.6Q11 -11.6 15 -7Q11 -6.8 6 -7.6Z", PALE)) + iris(-9.4, -1, "#8fcf8a", 3.7) + iris(9.4, -1, "#8fcf8a", 3.7) + catnose(c, 7, 4))}</g>`,

  // ── Serval — small head with enormous upright ears on a long neck, the longest legs of any cat, bold solid spots merging to stripes
  serval: (c) => `
    <g class="tail-wag">${tube("M92 58C102 58 106 66 105 76", c.body, c.line, 6)}${line("M97.6 56.6l-1.4 5M106.6 64l-5 2M107.4 70.6l-5.4 .4", INK, 2.6)}</g>
    <g class="breathe">${stand(c, { x0: 42, x1: 95, ys: 58, yh: 54, sag: 3, yb: 75, yt: 71, lw: 6.6, gap: 10 })}${shape(c, "M30 44C32 56 36 66 43 74C54 78 62 70 64 60C58 58 53 52 51 42Z")}${paint("M50 57Q59 59 66 59.6L58 71Z", c.body)}${paint("M31.6 47C34 58 38 66 44 73C49 72 46 58 42 48Z", belly(c))}
      ${line("M50 50L56 59M55 47.6L60 57", INK, 2.8)}${dots([[62, 65], [69, 61], [76, 64], [83, 60], [90, 63], [66, 71], [74, 71], [83, 68], [91, 72], [55, 68], [87, 78, 0.8], [91, 84, 0.8]], INK, 2.1)}${line("M44 85h5M44 92h5M89 92h5M44 78l5 1", INK, 2)}</g>
    <g class="head-tilt">${at(40, 42, shape(c, sym(-15, [2, -15, 3, -15, 4, -15], [4, -28, 12, -36, 21, -34], [27, -28, 24, -14, 17, -5], [20, 3, 17, 10, 11, 13], [8, 18, 4, 19, 0, 19])) + twin(paint("M7.4 -15C8 -25 13.6 -31.4 20 -31C23.6 -26 21 -15 15 -8Z", INK) + line("M9.6 -22L21.6 -22.6", PALE, 3.8)) + paint(sym(2, [5, 0, 9, 5, 9, 10], [8, 15, 4, 17.4, 0, 17.4]), PALE)
      + line("M-3 -13.4L-4 -7M3 -13.4L4 -7M12 3l5 2M-12 3l-5 2", INK, 1.8) + iris(-7.8, -1, AMBER, 3.3) + iris(7.8, -1, AMBER, 3.3) + catnose(c, 6, 3.6))}</g>`,

  // ── Snow Leopard — lying in fluffy winter coat, smoky open rosettes, small furred ears and the huge plush tail curled round its front
  snowleopard: (c) => `
    <g class="breathe">${shape(c, "M36 58C50 46 84 44 98 58C110 70 112 92 102 102C88 108 48 108 34 102C24 90 26 68 36 58Z")}${rosettes(c, [[66, 58, 5], [79, 57, 5], [91, 62, 5], [72, 70, 4.6], [85, 71, 4.8], [98, 74, 4.4], [94, 86, 4.6], [78, 83, 4.4]], 0)}${paint("M34 82C40 92 56 98 72 99C56 106 40 104 34 100Q30 92 34 82Z", PALE)}
      ${shape(c, "M34 88C24 90 18 96 20 103C26 108 42 107 52 104Q56 96 48 92Z")}${line("M25 101v4M31 101.6v4.4", c.line, 1.7)}</g>
    <g class="tail-wag">${shape(c, "M104 84C112 88 114 100 106 106C94 114 66 114 52 110C42 107 42 95 52 94C66 95 84 98 94 92C98 89 100 84 104 84Z")}${line("M60 96.6Q57 103 60 109.6M71 97.6Q69 104 71 111M82 97.6Q81 104 84 111M93 94.6Q95 101 99 107.6M100.6 88.6Q106 92 110 97", c.shade, 4)}${paint("M52 95.4C45 96.6 44 106 52 108.6Q55 102 52 95.4Z", deepen(c.shade, 0.3))}</g>
    <g class="head-tilt">${at(40, 52, shape(c, sym(-20, [5, -21, 9, -20, 13, -18], [15, -26, 26, -25, 25, -14], [25, -11, 25, -9, 24, -7], [30, 0, 30, 6, 31, 10], [26, 11, 24, 14, 21, 18], [14, 22, 6, 24, 0, 24])) + twin(paint("M16 -16.6C17.6 -22 23.6 -21 22.8 -14.6C22 -12.4 21 -11.4 20 -11Z", c.shade)) + paint(sym(2, [8, 0, 15, 6, 16, 13], [14, 20, 6, 22.4, 0, 22.4]), PALE)
      + dots([[0, -15], [-6, -15.6], [6, -15.6], [-3, -10.6], [3, -10.6], [-11, -12], [11, -12], [-20, 0], [20, 0], [-22, 6], [22, 6], [-18, 4, 0.8], [18, 4, 0.8]], c.line, 1.5) + iris(-10.6, -1.4, "#9cc7c4", 3.9) + iris(10.6, -1.4, "#9cc7c4", 3.9) + catnose(c, 7.6, 4.8))}</g>`,

  // ── Black Panther — stalking with the head slung low below high shoulder blades, ghost rosettes in the black, burning yellow-green eyes
  blackpanther: (c) => `
    <g class="tail-wag">${tube("M94 56C108 58 104 40 97 32C92 26 96 18 104 17", c.body, c.line, 7)}</g>
 
    <g class="breathe">${shape(c, "M46 78C48 88 54 92 57 99C60 104 60 109 55 109H46C41 108 42 102 47 101C44 95 38 92 36 84ZM88 78C82 86 77 88 75 94L74 101C75 106 73 109 69 109H60C55 108 57 102 62 101L64 93C64 86 66 80 70 76Z", deepen(c.shade, 0.15))}
      ${shape(c, "M40 48C46 38 56 38 62 47C72 54 82 48 92 52C102 56 105 68 102 79C101 83 100 86 99 88L103 94L101 101C105 105 104 109 99 109H88C83 108 84 102 90 101L92 95C86 91 82 88 79 83C70 88 60 90 52 89C46 93 39 97 36 102C36 107 34 109 29 109H18C12 108 14 102 20 101C24 96 27 93 28 88C27 74 32 58 40 48Z")}${line("M20 107.4v-3M25 108v-3M88.6 107.4v-3M93.6 108v-3    ", c.line, 1.5)}${line("M79 83C76 75 78 70 84 67M52 88C56 81 55 75 51 70", c.line, 1.8, 0.8)}
      <g opacity=".8">${rosettes({ shade: c.shade }, [[60, 60, 4], [71, 62, 4], [82, 60, 4], [92, 65, 4], [65, 72, 3.8], [74, 77, 3], [90, 77, 3.8]], 1, tint(c.shade, 0.22))}</g>${line("M46 50Q52 45 57 51", tint(c.body, 0.3), 2)}</g>
    <g class="head-tilt">${at(34, 58, shape(c, sym(-19, [5, -19, 9, -18, 12, -17], [15, -26, 25, -25, 24, -13], [23, -10, 22, -8, 22, -6], [27, 2, 25, 12, 17, 16], [12, 21, 6, 23, 0, 23])) + twin(paint("M15 -16C17 -22 22.4 -21 21.4 -14C20.6 -11.6 19.6 -10.4 18.4 -10Z", tint(c.body, 0.3))) + paint(sym(3, [7, 1, 13, 6, 13, 12], [12, 19, 6, 21.4, 0, 21.4]), tint(c.body, 0.22)) + twin(line("M4 -8Q9 -9.6 15 -6.6", tint(c.body, 0.3), 1.8))
      + iris(-10, -1.4, "#d8ec4a", 4) + iris(10, -1.4, "#d8ec4a", 4) + catnose(c, 7.4, 4.6, "#3a3034"))}</g>`,

  // ── Coyote — sitting back and howling: thin muzzle to the sky, big narrow ears folded back, black-tipped brush on the ground
  coyote: (c) => `
    <g class="tail-wag">${shape(c, "M72 92C84 86 98 88 108 97Q111 101 107 104C96 110 80 110 68 105Z")}${paint("M98 90.4C103 92.4 107 96 109 100Q109 102.4 106.4 103.4C102 105.6 97 107 93 107.4L96 101L92 98L98 95Z", INK)}</g>
    <g class="breathe">${shape(c, "M48 48C62 46 70 56 76 70C86 80 88 96 80 105Q76 108.6 70 108H46Q41 106 47 102L45 88L42 103Q42 108 37 108H27Q23 105 29 102L32 80C30 68 34 54 48 48Z")}${paint("M46 52C36 58 33.6 70 35 80C40 88 47 80 50 72L54 66L50 64Z", PALE)}${line("M50 107Q46 88 60 82C70 80 77 88 76 98M45 88Q50 82 51 74M34 102v4.4M54 103v4", c.line, 2.1)}${line("M66 60l4 5M71 66l4 6M61 57l4 3", c.shade, 2.4)}</g>
    <g class="head-tilt">${shape(c, "M56 36C62 30 74 30 84 36C80 44 70 48 60 46Z", c.shade)}${shape(c, "M22 17C20 11 25 8 29 11C36 17 44 20 52 24C62 28 68 38 66 48C64 60 52 66 42 62C34 58 32 50 33 44C30 40 28 36 28 32L18 25Q16 20 22 17Z")}${paint("M33 45C36 50 46 52 50 60C46 65 36 61 34 54Z", belly(c))}${paint("M28 33C34 38 40 38 45 41L40 44.6C35 44 31 40 28 33Z", PALE)}
      ${shape(c, "M54 32C62 24 76 22 87 26C84 36 72 44 60 43Z")}${paint("M60 34C66 28 75 26 82 28C78 34 70 39 62 39Z", deepen(c.shade, 0.2))}${line("M17.6 24.6C24 28 29 30 34 31.6", INK, 2.4)}<ellipse cx="22" cy="13" rx="4.4" ry="3.6" transform="rotate(-50 22 13)" fill="${INK}"/>${line("M40 32Q43 34 47 31.6", INK, 2.5)}</g>`,

  // ── Jackal — slim and leggy, a dark silver-flecked saddle sharply cut from the plain flank, tall pointed ears, dark brush
  jackal: (c) => `
    <g class="tail-wag">${shape(c, "M88 58C98 58 106 70 107 86Q107 97 102 99C95 95 88 84 86 72Z", c.shade)}${paint("M106 82C107.4 90 105.6 96 102 97.6C98 95 95.6 91.6 93.6 88L98 87L99 83L103 85Z", INK)}</g>
    <g class="breathe">${stand(c, { x0: 40, x1: 93, ys: 56, yh: 57, sag: 1, yb: 80, yt: 74, lw: 6.4, gap: 10 })}${paint("M46 57.4C60 58.4 78 57.4 88 58C92 60 93.6 64 93.6 68C88 66 86 70 81 68C77 72 72 70 68 72C62 74 56 71 53 66C49 65 47 61 46 57.4Z", deepen(c.shade, 0.35))}${line("M58 62l4 1M66 61l4 1M74 62l4 1M82 61l4 1M62 67l4 1M71 66.6l4 1", tint(c.body, 0.55), 1.7)}</g>
    <g class="head-tilt">${at(38, 46, shape(c, sym(-14, [3, -15, 5, -15, 7, -14], [8, -26, 15, -36, 21, -38], [26, -28, 25, -14, 18, -5], [21, 0, 23, 6, 24, 9], [18, 13, 12, 14, 9, 19], [6, 24, 3, 25, 0, 25])) + twin(paint("M10.4 -13C11.6 -23 15.6 -30 19.6 -32.4C22 -26 21 -16 16 -8Z", tint(c.shade, 0.5)) + paint("M22.6 8.6C16 4 10 4 6 8C4 12 2 14 0 14V23.8C4 23.8 6 21 8.4 17.6C12 13 17 12 22.6 8.6Z", PALE)) + paint("M-7 -13.4Q0 -15 7 -13.4L3 -2L0 8L-3 -2Z", c.shade) + peep(c, -9, 0, 3.6) + peep(c, 9, 0, 3.6) + muzzle(0, 16, 4, 3.6))}</g>`,

  // ── Dingo — lean ginger dog trotting, white socks and blaze, pricked broad ears, brush curled up over the back
  dingo: (c) => `
    <g class="tail-wag">${shape(c, "M84 58C78 42 84 28 98 26C110 26 112 40 104 48Q98 49 98 43C92 46 94 54 98 62Z")}${paint("M104 47C99.6 47.6 99 45 99.4 41.6L102 39L106 34L109.4 35C110 40 108 44.4 104 47Z", PALE)}</g>
    <g class="breathe">${shape(c, "M46 78C48 88 54 92 57 99C60 104 60 109 55 109H46C41 108 42 102 47 101C44 95 38 92 36 84ZM88 78C82 86 77 88 75 94L74 101C75 106 73 109 69 109H60C55 108 57 102 62 101L64 93C64 86 66 80 70 76Z", c.shade)}${paint("M49 99L55.6 97.6C59 104 59 107.8 55 107.8H46C42.6 107 44 102.6 49 102ZM63.6 97.6H73.2L72.8 101C74 105 72 107.8 69 107.8H60C57 107 58.4 102.6 63 102Z", tint(c.shade, 0.6))}
      ${shape(c, "M34 58C46 51 60 57 76 55C88 53 99 58 101 69C102 76 100 81 98 86L103 92L100 101C104 105 103 109 98 109H88C83 108 84 102 90 101L92 94C86 90 82 86 80 80C70 82 60 84 52 85C46 91 38 95 34 101C34 106 33 109 28 109H18C12 108 14 102 20 101C24 96 27 92 28 86C24 76 27 64 34 58Z")}${paint("M31 64C27 74 29 82 33 85C44 85 62 81 74 78C58 78 48 74 42 70Z", PALE)}
      ${paint("M22.6 99C25 101 30 101.6 34.6 99.6C33 106 32 107.8 28 107.8H18C14.6 107 16 102.6 20.6 102.2ZM91.4 97L100.4 98.6L99 101.4C102.6 105 101.6 107.8 98 107.8H88C85 107 86 102.6 91 102.2Z", PALE)}${line("M20 107.4v-3M25 108v-3M88.6 107.4v-3M93.6 108v-3M47 108v-3M61 108v-3", c.line, 1.5)}${line("M80 80C77 72 80 66 87 63M51 84C54 78 53 73 50 69", c.line, 1.8, 0.75)}${line("M60 60l5 1M68 62l5 0M62 66l4 1", c.shade, 2)}</g>
    <g class="head-tilt">${at(38, 43, shape(c, sym(-17, [4, -18, 7, -18, 9, -17], [12, -26, 18, -32, 23, -33], [28, -25, 27, -14, 21, -6], [25, 0, 26, 6, 25, 11], [20, 15, 14, 16, 11, 20], [7, 24, 4, 25, 0, 25])) + twin(paint("M13 -16C14.6 -22 18 -26.6 21.4 -28C24 -22 23 -14 18.4 -8.4Z", tint(c.shade, 0.55)) + paint("M23.6 10C18 6 13 6 9 8C6 4 3 -4 0 -14V23.8C4 23.8 6.6 22.6 10 19C13 15.6 19 14.4 23.6 10Z", PALE)) + peep(c, -10.6, -1, 3.8) + peep(c, 10.6, -1, 3.8) + muzzle(0, 13.6, 4.8, 4.4))}</g>`,

  // ── Hyena — high shoulders falling to low hips, spiky mane, coarse spots, round ears, sooty muzzle in a lopsided grin
  hyena: (c) => `
    <g class="tail-wag">${line("M96 66C104 70 107 78 106 86", c.line, 8)}${line("M96 66C104 70 107 78 106 86", c.body, 3.8)}${shape(c, "M102 82C98 90 99 98 104 102C111 98 112 90 109 82Q105 80 102 82Z", INK, 1.8)}</g>
    <g class="breathe">${shape(c, "M46 50L58 30L63 36L69 33L71 41L78 40L79 48L86 49L86 56L93 60L84 66Z", deepen(c.shade, 0.35))}${stand(c, { x0: 34, x1: 98, ys: 45, yh: 60, sag: -4, yb: 86, yt: 84, lw: 9.6, gap: 13, far: deepen(c.body, 0.3) })}
      ${dots([[60, 58], [70, 60], [80, 64], [90, 68], [64, 69], [74, 72], [84, 76], [93, 80], [55, 77], [65, 80], [88, 88, 0.8], [92, 96, 0.7], [38, 86, 0.8], [41, 94, 0.7], [52, 62]], c.line, 2.5)}</g>
    <g class="head-tilt">${at(36, 48, shape(c, sym(-18, [5, -18, 8, -17, 10, -16], [11, -28, 26, -31, 28, -19], [29, -12, 25, -8, 21, -5], [24, 1, 22, 7, 17, 12], [16, 20, 9, 25, 0, 25])) + twin(paint("M13.6 -16.6C14.6 -24.6 24 -25.6 24.6 -18.4C24.6 -13.6 21 -10.6 18.4 -10Z", tint(c.shade, 0.35))) + paint(sym(1, [7, -1, 13, 5, 14.4, 12], [13, 19, 7, 23.6, 0, 23.6]), deepen(c.line, 0.45)) + dots([[0, -13], [-5, -10], [5, -10], [-16, 1], [16, 1]], c.line, 1.5)
      + peep(c, -9.6, -3, 3.8) + peep(c, 9.6, -3, 3.8) + `<path d="M-5 5Q0 2.6 5 5Q4 9.4 0 10.4Q-4 9.4 -5 5Z" fill="${INK}"/><ellipse cx="-1.4" cy="5.6" rx="1.6" ry=".9" fill="#fff" opacity=".5"/><path d="M-9 12.6Q0 16 10 11Q9 20 1 20.4Q-7 20 -9 12.6Z" fill="#7c2738"/>` + paint("M-8.6 12.8L-5.6 17L-3.6 14L-1 17.4L1.6 14L4 17L6.4 13L9.4 11.4Q0 16 -8.6 12.8Z", "#fff"))}</g>`,

  // ── Fennec Fox — a tiny desert fox under two sails of ears wider than its whole body, sitting on a sand ripple
  fennecfox: (c) => `
    <path d="M14 108C26 99 44 100 60 102C78 104 92 98 106 108Z" fill="#dcbf85" stroke="#a98a52" stroke-width="2" stroke-linejoin="round"/>
    <g class="tail-wag">${shape(c, "M68 98C76 86 90 80 100 86C106 92 102 102 92 105C82 107 74 106 66 104Z")}${paint("M94 84.6C98 84.6 101.6 87 102 91C102 96 98.6 100.6 93.6 102.6L93 97L89 94L93 90Z", INK)}</g>
    <g class="breathe">${at(58, 0, sit(c, { w: 11, h: 19, top: 66, fy: 105, lw: 6.4, bib: PALE }))}</g>
    <g class="head-tilt">${at(58, 58, shape(c, sym(-13, [2, -14, 4, -14, 5, -13], [8, -30, 22, -47, 42, -49], [46, -34, 36, -14, 20, -4], [23, 1, 25, 6, 26, 9], [19, 13, 13, 14, 9, 17], [6, 21, 3, 21.6, 0, 21.6])) + twin(paint("M9.4 -13.6C13 -28 24 -40 38 -43.6C39 -32 30 -16 17 -8Z", "#f3b9ae") + line("M14 -14L31 -34M17 -13L36 -30", PALE, 1.8) + paint("M24 8.6C18 3 12 2 7 4C4 7 2 9 0 9V20.4C4 20.4 6 18.6 8.4 15.6C12 12.6 18 12 24 8.6Z", PALE)) + peep(c, -10, 2, 4.8) + peep(c, 10, 2, 4.8) + muzzle(0, 13, 3.8, 3.6))}</g>`,

  // ── Arctic Fox — a snowball of winter fur curled down for the night, short round ears, tail wrapped across its front like a muffler
  arcticfox: (c) => `
    <path d="M10 104C24 96 96 96 110 104Q108 110 98 110H22Q12 110 10 104Z" fill="#e8f1f8" stroke="#9db4c6" stroke-width="2" stroke-linejoin="round"/>
    <g class="breathe">${shape(c, "M40 48C52 34 80 32 94 46C108 58 112 80 102 94C94 104 34 106 22 96C12 84 24 60 40 48Z")}${line("M84 46l5 5M92 54l4 6M98 64l3 7M78 58l5 4M88 68l3 6", tint(c.body, 0.45), 2.4)}</g>
    <g class="head-tilt">${at(44, 56, shape(c, sym(-20, [4, -21, 7, -20, 9, -19], [12, -29, 23, -31, 26, -20], [27, -14, 25, -10, 23, -7], [28, -2, 30, 4, 34, 8], [29, 10, 28, 13, 28, 17], [22, 17, 18, 19, 14, 22], [8, 26, 4, 27, 0, 27])) + twin(paint("M13.6 -18C15 -25 21.6 -25.6 22.8 -19C23 -15 21.6 -12.6 19 -10.6Z", c.shade) + paint("M31 8.6C22 2 13 2 8 6C4 9 2 10 0 10V25.6C5 25.6 8 23.4 12.6 20.4C17 17 21 15.8 26.4 15.6Q27 11.6 31 8.6Z", PALE)) + peep(c, -10.6, 0, 4.4) + peep(c, 10.6, 0, 4.4) + muzzle(0, 12, 4.4, 4))}</g>
    <g class="tail-wag">${shape(c, "M100 78C110 86 108 100 96 104C78 110 42 110 26 104C14 98 18 86 30 88C46 92 70 94 84 86C90 82 94 76 100 78Z")}${paint("M30 89.4C18 88 16 97 26.6 102.6C34 105.4 42 106.4 50 106.8L46 102L52 99L47 95L51 92.4C44 92 36 90.6 30 89.4Z", PALE)}${line("M66 100Q80 100 92 92M72 104Q84 103 95 98", c.shade, 2)}</g>`,

  // ── Dhole — red whistling dog in a play bow, rounded ears lined white, short muzzle, white throat and socks, heavy black brush
  dhole: (c) => `
    <g class="tail-wag">${shape(c, "M88 50C86 36 90 20 100 14C108 12 113 22 111 34C109 46 102 54 96 60Z", INK)}${paint("M88 51C87 44 88 39 89.6 35L94 40L98 37L100 43L105 42C102 49 99 54 95.6 58Z", c.body)}${line("M99 22Q96 28 97 33M105 22Q104 28 104 34", "#4a4f5a", 1.8)}</g>
    <g class="breathe">${shape(c, "M84 74C81 82 78 86 78 91L76 100C78 105 76 108.4 72 108.4H62C57 107.6 59 102 65 101L66 93C64 88 64 82 66 74Z", deepen(c.body, 0.3))}
      ${shape(c, "M34 74C46 66 64 54 80 48C94 44 104 54 101 70C100 78 98 82 97 87L102 93L100 101C103 105 102 108.4 97 108.4H86C81 107.6 82 102 88 101L90 94C85 90 82 88 81 84C79 78 76 80 70 86C62 94 52 98 44 98L24 108Q14 109 13 104Q13 99 20 98L32 92C28 84 28 78 34 74Z")}${paint("M36 88C46 92 62 86 72 78C66 90 54 96.4 44 96.4L36 99Z", PALE)}${paint("M31 94L35 100.4L24 106.6Q15 107.6 14.4 104Q14.4 100.4 20.4 99.4Z", PALE)}${line("M66 60l5 1M75 55l5 1M84 54l5 2M72 66l5 1M80 62l5 2", c.shade, 2.2)}${line("M86.6 107v-3M91.6 107.4v-3M63 107v-3M67.6 107.4v-3M16.4 106.4l1.6 -2.6M20.6 107.4l1.2 -2.8", c.line, 1.5)}${line("M81 84C77 77 80 70 88 68", c.line, 1.8, 0.75)}</g>
    <g class="head-tilt">${at(40, 62, shape(c, sym(-18, [4, -19, 7, -19, 9, -18], [10, -30, 25, -33, 28, -20], [29, -13, 25, -8, 22, -5], [26, 1, 26, 7, 25, 11], [20, 15, 15, 16, 12, 19], [8, 23, 4, 24, 0, 24])) + twin(paint("M12.6 -17.6C14 -26 23 -27 24.4 -19C24.6 -14 22 -11 18.6 -9.4Z", PALE) + paint("M23.4 10.6C18 6 13 6 9 8C6 5 4 2 0 2V22.8C4 22.8 7 21.6 10.8 18C14 14.6 19 14.6 23.4 10.6Z", PALE)) + peep(c, -10, -2, 4) + peep(c, 10, -2, 4) + muzzle(0, 9.6, 5, 0) + `<path d="M-6.6 13.6Q0 16.4 6.6 13.6Q5.6 21 0 21Q-5.6 21 -6.6 13.6Z" fill="#7c2738" stroke="${INK}" stroke-width="1.4"/>` + paint("M-3.6 18Q0 15.6 3.6 18Q3 20.4 0 20.4Q-3 20.4 -3.6 18Z", "#ef8a95"))}</g>`,

  // ── Maned Wolf — a fox on stilts: endless black stockings, black mane crest down the neck, very tall ears, white throat and tail end
  manedwolf: (c) => `
    <g class="tail-wag">${shape(c, "M88 46C98 46 107 56 108 71Q106 80 101 81C94 77 89 68 86 58Z")}${paint("M106.8 67C107 73 104.6 79 101.2 79.6C97 77 94.4 73 92.6 69L97 70L100 66L102.6 70Z", PALE)}${line("M95 52Q101 57 103 63", c.shade, 2.2)}</g>
    <g class="breathe">${stand(c, { x0: 36, x1: 95, ys: 42, yh: 46, sag: 2, yb: 70, yt: 65, lw: 6.6, gap: 11, sock: [INK, 74, 1], far: tint(INK, 0.14) })}
      ${paint("M36 58C42 68 49 64 53 55L47 46L34 48Z", PALE)}${paint("M46 42.6C56 42 66 45 74 47C70 52 65 51 64 56C60 54 58 56 56 61C54 53 51 48 45 45Z", INK)}${line("M57 47Q62 48 66 50M56 52Q58 52 60 53", "#4a4f5a", 1.6)}${line("M74 56l4 1M81 53l4 1M80 60l4 1", c.shade, 2)}</g>
    <g class="head-tilt">${at(36, 38, shape(c, sym(-13, [2, -14, 4, -14, 5, -13], [6, -25, 14, -31, 21, -31], [26, -22, 22, -10, 16, -4], [19, 0, 21, 5, 21, 8], [15, 12, 11, 14, 8, 19], [6, 24, 3, 25, 0, 25])) + twin(paint("M8.4 -12.6C9.6 -21 14.6 -26 19 -26.6C21 -20 18.6 -12 14 -7Z", PALE)) + paint(sym(9, [4, 9, 7, 12, 7.4, 17], [5.4, 22, 3, 23.6, 0, 23.6]), tint(INK, 0.2)) + peep(c, -8, 1, 3.4) + peep(c, 8, 1, 3.4) + `<path d="M-3.8 13.6Q0 11.6 3.8 13.6Q3 17 0 17.8Q-3 17 -3.8 13.6Z" fill="${INK}" stroke="#7b818c" stroke-width=".9"/>` + line("M-3.6 20.4Q0 22 3.6 20.4", "#c9ccd2", 1.3))}</g>`,

  // ── African Wild Dog — painted dog: black, white and gold splashes, round dish ears, black muzzle and brow line, white tail plume
  africanwilddog: (c) => `
    <g class="tail-wag">${shape(c, "M88 58C94 50 99 38 105 34Q112 33 112 42C110 54 102 66 94 70Z")}${paint("M98.6 44C101 40 103 37 105.6 35.2Q110.8 34.4 110.8 42C110 47 107.6 52 105 56L102 51L99 52Z", PALE)}${paint("M94 52L98.6 44L99 52L102 51L105 56L102.6 59.4Q98 54 94 52Z", INK)}</g>
    <g class="breathe">${stand(c, { x0: 38, x1: 95, ys: 55, yh: 55, sag: 1, yb: 80, yt: 74, lw: 7.4, gap: 12 })}${paint("M50 57C58 54 70 56 70 62C74 68 66 70 62 68C58 74 50 70 52 64Q48 60 50 57ZM80 58C86 56 92 60 93 66C92 72 86 70 84 74C78 74 80 68 77 66Q76 60 80 58ZM41 84L48 82L47.6 90L41.6 92ZM86 84L94 82L94 88L87 91Z", INK)}${paint("M66 70C72 68 76 70 77 74C74 78 64 78 62 75Q62 71 66 70ZM55 59.6C59 58 63 60 62 63C59 65 55 64 55 59.6ZM84 60.6Q88 60 88.6 64Q85 66.6 83.4 64ZM41.8 95L47.6 94L47.6 104Q47.6 106.8 45 106.8H38Q37 104.6 41.8 102.6Z", PALE)}</g>
    <g class="head-tilt">${at(38, 46, shape(c, sym(-14, [4, -15, 6, -15, 7, -14], [4, -32, 24, -38, 31, -26], [35, -16, 28, -6, 20, -3], [23, 3, 23, 8, 20, 12], [16, 14, 13, 16, 11, 20], [8, 24, 4, 25, 0, 25])) + twin(paint("M11 -14C9 -27 23 -32.4 27.4 -23.6C30 -16 24.6 -9.6 18 -7.6Z", INK) + line("M14 -14Q15 -22 21 -25M18.6 -12Q22 -15 23.6 -20", PALE, 1.9)) + paint(sym(3, [6, 3, 11, 7, 12, 13], [10, 20, 6, 23.6, 0, 23.6]), INK) + line("M0 -13.4V5", INK, 3) + peep(c, -9.6, -1, 3.8) + peep(c, 9.6, -1, 3.8)
      + `<path d="M-4.6 11Q0 8.6 4.6 11Q3.6 14.8 0 15.8Q-3.6 14.8 -4.6 11Z" fill="${INK}" stroke="#7b818c" stroke-width="1"/>` + line("M-4.6 19.4Q0 21.8 4.6 19.4", "#e8b7b4", 1.6))}</g>`,

  // ── Fossa — long, low mongoose-cat walking down a leaning bough, cat paws, blunt muzzle, round ears, tail as long as the body
  fossa: (c) => `
    <g class="tail-wag">${tube("M92 46C104 42 110 32 104 22C98 12 84 14 82 24", c.body, c.line, 7)}</g>
    ${line("M10 104C40 98 78 86 110 70", "#4f3620", 11.6)}${line("M10 103.6C40 97.6 78 85.6 110 69.6", "#8a6238", 7.6)}${line("M24 100q8 -1.6 14 -3.4M66 88q8 -2.6 14 -5.4", "#6b4a2a", 1.8)}
    <g class="breathe">${shape(c, "M50 76L62 82L66 87Q66 92 61 93L52 94Q48 92 51 89ZM76 66L86 72L90 77Q90 82 85 83L77 85Q73 83 76 79L70 72Z", deepen(c.body, 0.25))}${shape(c, "M34 60C44 48 62 48 74 42C86 34 100 40 100 52C100 60 98 64 100 68L104 71Q105 76 100 77L92 79Q88 78 90 74L84 64C74 68 60 74 48 80L42 88L44 93Q44 98 39 98L30 99Q26 97 30 93L30 82C26 74 28 66 34 60Z")}
      ${paint("M34 78C46 78 64 70 82 62C72 70 58 76 48 78.6L41 87C36 86 33 82 34 78Z", belly(c))}${line("M58 55l6 -2M68 51l6 -3M78 46l6 -2M64 61l6 -2M75 56l6 -3", c.shade, 2.2)}${line("M88 54Q94 58 92 66M35 94l1 4M95 73.6l1 4", c.line, 2)}</g>
    <g class="head-tilt">${at(33, 56, shape(c, sym(-17, [5, -17, 8, -16, 10, -15], [11, -27, 25, -28, 25, -16], [25, -10, 22, -6, 19, -4], [22, 3, 20, 10, 15, 14], [12, 19, 6, 20, 0, 20])) + twin(paint("M13.4 -15C14.6 -22.6 21.6 -23 21.6 -16C21.4 -12 18.6 -9.6 16.4 -9Z", c.shade)) + paint(sym(2, [7, 0, 12, 5, 12, 10], [10, 16, 5, 18.4, 0, 18.4]), belly(c)) + iris(-8.8, -2, "#c98a3a", 3.9) + iris(8.8, -2, "#c98a3a", 3.9) + catnose(c, 6.6, 4.8, "#7a4a4e"))}</g>`,
};

// primates2.js — BESPOKE hand-drawn SVG art for PRIMATES2 (more monkeys, lemurs and night primates, NADO Pets).
// Each entry is an original drawing of ONE species in its own pose; the kit below only saves repeated markup.
// Contract: inner markup of <svg viewBox="0 0 120 120">, all paint within x,y 6..114.
// Coat comes from `c`: c.body (fill), c.shade (accent), c.line (outline). Fixed colours only for true markings: bare
// faces, white beards and limbs, the douc's stockings, wood.
import { mirror, tint, deepen, belly, floorShadow, ceye, pom, INK } from "../pets-draw.js";

const WHT  = "#fbf6ee"; // white fur
const GREY = "#cfc7b8"; // strands drawn on white fur
const RED  = "#d8493c"; // uakari's bare face
const BLUE = "#8fb6e0"; // snub-nosed monkey's face
const RUST = "#d97a35"; // de Brazza's brow band
const AMBER = "#e0a03a"; // night-animal iris
const ROSY = "#e79a94"; // bare rosy skin
const DARK = "#332d33"; // bare black skin

// ── drawing kit of this file ─────────────────────────────────────────────────────────────────
// fuse: several shapes and limbs as ONE outlined silhouette (all outlines first, then all fills). A string is a filled
// path, [d, w] is a limb of thickness w.
const fuse = (line, fill, parts, w = 2.4) => {
  const lay = (col, x) => parts.map((p) => Array.isArray(p) ? `<path d="${p[0]}" fill="none" stroke="${col}" stroke-width="${p[1] + x}"/>`
    : `<path d="${p}" fill="${col}"${x ? ` stroke="${col}" stroke-width="${x}"` : ""}/>`).join("");
  return lay(line, 2 * w) + lay(fill, 0);
};
const shape = (d, fill, line, w = 2) => `<path d="${d}" fill="${fill}"${line ? ` stroke="${line}" stroke-width="${w}"` : ""}/>`;
const ink = (d, col, w = 1.6) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}"/>`;
const oval = (x, y, rx, ry, fill, line, w = 2) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${line ? ` stroke="${line}" stroke-width="${w}"` : ""}/>`;
const both = (m) => mirror(m) + m;                                                   // a part and its mirror image about x = 60
const at = (dx, dy, m, s = 1) => `<g transform="translate(${dx} ${dy})${s === 1 ? "" : ` scale(${s})`}">${m}</g>`;
// every part is drawn inside one of these groups, which give its lines round ends: the moving parts, or `still` scenery
const group = (cls) => (m) => `<g${cls && ` class="${cls}"`} stroke-linecap="round" stroke-linejoin="round">${m}</g>`;
const tail = group("tail-wag"), body = group("breathe"), head = group("head-tilt"), still = group("");
// an eye that reads on a dark face: coloured iris, pupil, catchlight
const iris = (x, y, r = 3.6, col = "#c98a3a") => `<g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/><circle cx="${x}" cy="${y}" r="${(r * 0.62).toFixed(1)}" fill="${INK}"/><circle cx="${(x - r * 0.3).toFixed(1)}" cy="${(y - r * 0.35).toFixed(1)}" r="${(r * 0.3).toFixed(1)}" fill="#fff"/></g>`;
const nostrils = (y, col = INK, g = 2) => `<ellipse cx="${60 - g}" cy="${y}" rx="1.3" ry="1" fill="${col}"/><ellipse cx="${60 + g}" cy="${y}" rx="1.3" ry="1" fill="${col}"/>`;
const branch = (y, x0 = 12, x1 = 108) => still(fuse("#5a4330", "#8f6e4c", [[`M${x0} ${y + 1} Q60 ${y - 2} ${x1} ${y + 1}`, 6]], 2) + ink(`M${x0 + 8} ${y - 1} h14 M${x1 - 30} ${y} h16`, "#b08d66", 1.4));
const trunk = (x, y0 = 13, y1 = 107) => still(fuse("#5a4330", "#8f6e4c", [[`M${x} ${y0} Q${x - 3} 60 ${x} ${y1}`, 9]], 2) + ink(`M${x - 2} ${y0 + 10} v16 M${x + 1} ${y1 - 34} v18`, "#b08d66", 1.4));
// an enormous night eye: coloured iris in a dark rim, big pupil, two catchlights
const goggle = (x, y, r, col, line) => `<g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="${line}" stroke-width="2"/><circle cx="${x}" cy="${y}" r="${(r * 0.55).toFixed(1)}" fill="${INK}"/><circle cx="${(x - r * 0.3).toFixed(1)}" cy="${(y - r * 0.35).toFixed(1)}" r="${(r * 0.24).toFixed(1)}" fill="#fff"/><circle cx="${(x + r * 0.28).toFixed(1)}" cy="${(y + r * 0.32).toFixed(1)}" r="${(r * 0.1).toFixed(1)}" fill="#fff"/></g>`;
// limb: a tapering limb, neck, tail or trunk along a centre line of [x, y, half-width] points: thick at the root, which stays
// open so it grows out of the body, and round at the tip
const limb = (pts) => { const f = (v) => +v.toFixed(1), n = pts.length;
  const side = (s) => pts.map(([x, y, w], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [x - s * w * dy / l, y + s * w * dx / l]; });
  const run = (q) => q.slice(1).map((p, i) => { const a = q[Math.max(0, i - 1)], b = q[i], d = q[Math.min(n - 1, i + 2)];
    return `C${f(b[0] + (p[0] - a[0]) / 6)} ${f(b[1] + (p[1] - a[1]) / 6)} ${f(p[0] - (d[0] - b[0]) / 6)} ${f(p[1] - (d[1] - b[1]) / 6)} ${f(p[0])} ${f(p[1])}`; }).join("");
  const A = side(1), B = side(-1).reverse(), r = pts[n - 1][2];
  return `M${f(A[0][0])} ${f(A[0][1])}${run(A)}A${r} ${r} 0 0 0 ${f(B[0][0])} ${f(B[0][1])}${run(B)}`; };
// a walking monkey's foot or hand facing right, its sole on y, with the toes marked
const foot = (x, y, f, l, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${shape("M-5.5 -6C-8.5 -3 -7.5 0 -4 0H8C12.5 0 12 -5 7 -5.5C3 -7.5 -2 -8 -5.5 -6Z", f, l, 2)}${ink("M4.5 -.4V-2.6M7.8 -.4V-2.4", tint(f, 0.4), 1.2)}</g>`;
// fit: the whole drawing, scaled about the ground and moved, so long tails and reaching limbs stay in the frame
const fit = (s, k, dx, dy = 0) => `<g transform="translate(${60 - 60 * k + dx} ${110 - 110 * k + dy}) scale(${k})">${s}</g>`;
// end of the limb kit

export const ART_PRIMATES2 = {
  // ── Emperor Tamarin — on a twig, the famous white moustache curling down past its elbows ────────
  emperortamarin: (c) => { const pale = belly(c); return `
    ${tail(fuse(c.line, c.shade, [["M72 78 Q94 82 92 104", 7]]))}
    ${branch(88)}
    ${body(`${fuse(c.line, c.body, ["M60 50 C44 52 38 66 39 78 C40 88 50 89 60 89 C70 89 80 88 81 78 C82 66 76 52 60 50 Z"])}${oval(60, 74, 10, 12, pale)}
      ${both(`${fuse(c.line, c.body, [["M45 62 L48 84", 7.5]])}${ink("M44 88 v5 M48 89 v5 M52 88 v5", c.line, 3)}`)}`)}
    ${head(`${both(shape("M42 32 C32 22 28 30 31 38 C33 44 39 45 43 43 Z", c.body, c.line, 2.2))}
      ${fuse(c.line, c.body, ["M60 13 C46 13 38 24 38 37 C38 51 48 59 60 59 C72 59 82 51 82 37 C82 24 74 13 60 13 Z"])}
      ${shape("M60 13 C51 13 45 18 42 24 Q52 20 57 30 L60 40 L63 30 Q68 20 78 24 C75 18 69 13 60 13 Z", c.shade)}
      ${both(oval(50, 36, 6, 6.5, tint(c.body, 0.5)))}${ceye(50, 36, 4.2)}${ceye(70, 36, 4.2)}
      ${both(shape("M60 46 C52 43 45 47 41 55 C37 64 32 74 21 77 C22 82 33 81 39 76 L36 85 C43 82 47 75 49 68 L50 76 C55 70 57 60 60 54 Z", WHT, c.line, 2))}
      ${ink("M52 50 Q46 58 40 70 M68 50 Q74 58 80 70", GREY, 1.5)}${shape("M55.5 43 Q60 40.5 64.5 43 L60 48 Z", INK)}${ink("M56.5 51 Q60 54 63.5 51", INK, 1.5)}`)}`; },

  // ── Golden Lion Tamarin — small bare face framed by a long silky mane swept back like a lion's ──
  goldenliontamarin: (c) => { const skin = "#c99a86"; return `
    ${tail(fuse(c.line, c.body, [["M36 78 Q16 82 18 104", 7]]))}
    ${branch(88)}
    ${body(`${fuse(c.line, c.body, ["M44 58 C30 64 28 80 38 86 C50 90 70 90 80 86 C88 78 84 60 74 54 Z"])}
      ${ink("M40 66 Q34 74 40 82 M52 76 Q44 70 40 86", c.shade, 2)}
      ${fuse(c.line, c.body, [["M58 66 L56 85", 8.5], ["M74 66 L76 85", 8.5]])}${ink("M52 88 v5 M56.5 89 v5 M61 88 v5 M72 88 v5 M76.5 89 v5 M81 88 v5 M34 88 v5 M38.5 89 v5 M43 88 v5", c.line, 3)}`)}
    ${head(at(6, 1, `${fuse(c.line, c.body, ["M60 9 C46 8 36 15 32 26 L20 32 L28 36 L16 45 L27 47 L20 58 L32 57 L31 68 L42 63 L47 72 L54 65 L60 72 L66 65 L73 72 L78 63 L89 68 L88 57 L100 58 L93 47 L104 45 L92 36 L100 32 L88 26 C84 15 74 8 60 9 Z"])}
      ${both(ink("M50 14 Q38 20 32 36 M46 24 Q36 32 32 48 M44 52 Q42 58 39 60 M52 60 L49 66", c.shade, 2.2))}
      ${shape("M60 22 C57 15 45 20 45 33 C45 44 48 56 60 56 C72 56 75 44 75 33 C75 20 63 15 60 22 Z", skin, c.shade, 1.8)}
      ${ceye(52.5, 34, 4)}${ceye(67.5, 34, 4)}${oval(60, 46.5, 7.5, 6, tint(skin, 0.3))}${nostrils(43.5, INK, 1.7)}${ink("M55 48.5 Q60 52 65 48.5", INK, 1.5)}`))}`; },

  // ── Squirrel Monkey — runs along a branch on all fours: white goggles, dark cap and muzzle ───────
  squirrelmonkey: (c) => { const dk = deepen(c.shade, 0.4); return `
    ${tail(`${fuse(c.line, c.body, [["M28 66 Q8 60 14 38 Q18 26 28 24", 5.5]])}${fuse(c.line, dk, [["M20 27 Q26 22 34 22", 7]])}`)}
    ${branch(98)}
    ${body(`${fuse(c.line, c.shade, [["M40 74 Q36 86 44 94", 6], ["M78 72 Q90 80 88 94", 6]])}
      ${fuse(c.line, c.body, ["M24 70 C24 54 40 52 56 56 C70 58 80 52 86 60 C92 72 82 80 68 80 C56 80 50 84 40 84 C30 84 24 80 24 70 Z", ["M34 76 Q20 86 30 94", 7.5], ["M72 72 Q70 84 74 94", 7]])}
      ${shape("M46 82 Q60 72 76 78 Q62 84 46 82 Z", WHT)}${ink("M40 64 Q48 74 38 84", c.line, 1.7)}${ink("M50 60 l4 2 M58 62 l4 2 M54 67 l4 1", c.shade, 1.8)}
      ${ink("M26 98 v4 M30.5 98 v4 M35 98 v4 M70 98 v4 M74.5 98 v4 M79 98 v4", "#e0a04a", 3.2)}`)}
    ${head(at(18, 3, `${both(`${oval(39, 38, 5.5, 7, WHT, c.line)}${oval(39.5, 39, 2.5, 3.5, ROSY)}`)}
      ${fuse(c.line, c.body, ["M60 14 C46 14 38 25 38 37 C38 51 48 59 60 59 C72 59 82 51 82 37 C82 25 74 14 60 14 Z"])}
      ${shape("M60 14 C46 14 39 23 38.5 33 Q46 22 52 24 Q58 26 60 32 Q62 26 68 24 Q74 22 81.5 33 C81 23 74 14 60 14 Z", dk)}
      ${shape("M60 34 C57 26 44 25 43 36 C42 46 50 53 60 53 C70 53 78 46 77 36 C76 25 63 26 60 34 Z", WHT)}${ceye(51.5, 37, 4.3)}${ceye(68.5, 37, 4.3)}
      ${oval(60, 48.5, 9.5, 7, dk)}${nostrils(45.5, "#d8cbcd", 1.6)}${ink("M55.5 50 Q60 53.5 64.5 50", "#f0e4e2", 1.5)}`))}`; },

  // ── Titi Monkey — hunched ball of thick fur on a bough, tail hanging plumb, pale brow and mittens ──
  titimonkey: (c) => { const pale = tint(c.body, 0.7); return `
    ${tail(fuse(c.line, c.shade, [["M60 78 Q62 92 60 105", 9.5]]))}
    ${branch(86)}
    ${body(`${fuse(c.line, c.body, ["M60 40 C34 42 24 60 25 74 L22 80 L29 82 L31 88 H89 L91 82 L98 80 L95 74 C96 60 86 42 60 40 Z"])}
      ${ink("M34 58 Q29 68 31 78 M86 58 Q91 68 89 78 M44 80 L42 86 M76 80 L78 86", c.shade, 2.2)}
      ${both(`${fuse(c.line, c.body, [["M46 62 Q42 74 50 82", 9]])}${oval(51, 86, 7, 4.5, pale, c.line)}`)}${oval(38, 88, 7, 4, pale, c.line)}${oval(82, 88, 7, 4, pale, c.line)}`)}
    ${head(at(0, 2, `${both(oval(38, 38, 4.5, 6, c.shade, c.line))}
      ${fuse(c.line, c.body, ["M60 10 C44 10 35 22 35 36 L30 44 L36 46 L34 54 L42 54 L44 61 L52 59 L60 64 L68 59 L76 61 L78 54 L86 54 L84 46 L90 44 L85 36 C85 22 76 10 60 10 Z"])}
      ${shape("M60 25 C52 19 42 21 40 31 Q50 26 60 31 Q70 26 80 31 C78 21 68 19 60 25 Z", WHT)}
      ${shape("M43 52 Q51 66 60 66 Q69 66 77 52 Q69 58 60 58 Q51 58 43 52 Z", WHT)}
      ${shape("M60 30 C50 26 43 32 45 41 C47 52 53 57 60 57 C67 57 73 52 75 41 C77 32 70 26 60 30 Z", DARK)}
      ${iris(53, 39, 4, "#c97a3a")}${iris(67, 39, 4, "#c97a3a")}${nostrils(46, "#a09296", 1.8)}${ink("M54.5 50 Q60 53.5 65.5 50", "#d8cbcd", 1.5)}`))}`; },

  // ── Saki Monkey — white disc of a face split by a black nose, hood and coat of long coarse hair ──
  sakimonkey: (c) => { return `
    ${tail(fuse(c.line, c.shade, ["M74 80 C92 74 108 84 106 98 L110 104 L102 104 L98 111 L92 105 L84 108 C88 98 82 92 72 92 Z"]))}
    ${floorShadow(56, 107, 32)}
    ${body(`${fuse(c.line, c.body, ["M56 44 C38 46 28 58 25 72 L18 84 L25 84 L20 96 L29 95 L30 105 L42 106 H72 L83 105 L83 95 L91 96 L87 84 L93 84 L87 72 C84 58 74 46 56 44 Z"])}
      ${ink("M34 66 Q28 78 29 88 M42 72 Q36 86 38 98 M78 66 Q84 78 83 88 M70 72 Q76 86 74 98 M56 72 v14 M50 76 v16 M62 76 v16", c.shade, 2.2)}${oval(44, 105, 9, 4.5, DARK, c.line)}${oval(70, 105, 9, 4.5, DARK, c.line)}`)}
    ${head(at(-3, 0, `${fuse(c.line, c.body, ["M60 8 C42 7 33 18 32 32 L24 42 L31 44 L25 55 L34 55 L33 65 L43 62 L48 70 L55 64 L60 69 L65 64 L72 70 L77 62 L87 65 L86 55 L95 55 L89 44 L96 42 L88 32 C87 18 78 7 60 8 Z"])}
      ${ink("M60 12 v8 M52 13 Q44 17 40 26 M68 13 Q76 17 80 26 M36 48 L33 53 M84 48 L87 53", c.shade, 2.2)}
      ${shape("M60 21 C48 18 39 26 39 38 C39 51 48 60 60 60 C72 60 81 51 81 38 C81 26 72 18 60 21 Z", WHT, GREY, 1.5)}
      ${shape("M57 26 Q60 24 63 26 L64.5 38 Q71 42 70 49 Q67 56 60 56 Q53 56 50 49 Q49 42 55.5 38 Z", DARK)}
      ${ceye(49.5, 36, 4.2)}${ceye(70.5, 36, 4.2)}${nostrils(44.5, "#a09296", 2.2)}${ink("M54.5 49.5 Q60 53 65.5 49.5", "#d8cbcd", 1.5)}`))}`; },

  // ── Bald Uakari — crimson bald head on a shaggy cloak of hair, stump of a tail ──────────────────
  balduakari: (c) => { const dk = deepen(RED, 0.3); return `
    ${tail(fuse(c.line, c.shade, [["M84 92 Q96 90 99 82", 9]]))}
    ${floorShadow(58, 107, 36)}
    ${body(`${fuse(c.line, c.body, ["M60 42 C40 42 28 54 25 68 L16 78 L24 80 L17 92 L27 92 L25 104 L38 103 H82 L94 104 L92 92 L102 92 L95 80 L103 78 L95 68 C92 54 80 42 60 42 Z"])}
      ${ink("M34 62 Q26 74 28 86 M42 70 Q34 84 36 98 M86 62 Q94 74 92 86 M78 70 Q86 84 84 98 M52 74 Q50 86 52 96 M68 74 Q70 86 68 96 M60 72 v16", c.shade, 2.2)}
      ${both(`${fuse(c.line, c.body, [["M40 72 Q38 88 47 96", 10]])}${oval(48, 104, 9.5, 4.5, "#c98a78", c.line)}`)}${oval(49, 95, 5, 4, "#c98a78", c.line)}${oval(71, 95, 5, 4, "#c98a78", c.line)}`)}
    ${head(`${both(`${oval(39, 35, 5, 7, RED, dk)}${ink("M38.5 32 v6", dk, 1.5)}`)}
      ${shape("M60 9 C47 9 39 19 40 31 C41 38 43 42 44 48 C46 57 53 62 60 62 C67 62 74 57 76 48 C77 42 79 38 80 31 C81 19 73 9 60 9 Z", RED, dk, 2.4)}
      ${ink("M50 18 Q54 13 61 13", tint(RED, 0.4), 2.4)}${ink("M52 23 Q60 20 68 23", dk, 1.4)}
      ${ink("M46 30.5 Q52 26 57.5 30.5 M74 30.5 Q68 26 62.5 30.5", dk, 2.2)}${ceye(52, 36, 3.8)}${ceye(68, 36, 3.8)}
      ${oval(60, 51, 10, 7.5, tint(RED, 0.2))}${nostrils(47.5, dk, 2.2)}${ink("M53 52.5 Q60 57.5 67 52.5", INK, 1.7)}
      ${both(ink("M42 52 L38 58 M46 58 L43 64 M52 62 L51 67", tint(c.body, 0.2), 2.6))}`)}`; },

  // ── Red-shanked Douc — dressed for dinner: golden face, white beard and sleeves, chestnut stockings ──
  douclangur: (c) => { const mar = "#96432f"; return `
    ${tail(fuse(c.line, WHT, ["M80 94 C96 98 104 86 101 66 Q100 58 104 50 Q110 60 109 72 C110 94 98 110 80 104 Z"]))}
    ${floorShadow(60, 107, 36)}
    ${body(`${fuse(c.line, c.body, ["M60 50 C44 50 36 62 35 78 C34 96 44 106 60 106 C76 106 86 96 85 78 C84 62 76 50 60 50 Z"])}
      ${both(`${fuse(c.line, mar, [["M46 94 Q28 80 26 102", 11]])}${oval(24, 105.5, 9, 4.5, DARK, c.line)}`)}
      ${shape("M41 64 Q60 78 79 64 L76 58 H44 Z", mar, c.line, 1.8)}
      ${both(`${fuse(c.line, c.body, [["M41 64 Q32 74 36 82", 10]])}${fuse(c.line, WHT, [["M36 82 Q42 90 51 86", 8]])}${oval(54.5, 85.5, 5, 4.5, DARK, c.line, 1.8)}`)}`)}
    ${head(at(0, 1, `${both(oval(40, 34, 4.5, 6, DARK, c.line))}
      ${fuse(c.line, c.body, ["M60 11 C46 11 38 21 38 34 C38 48 48 58 60 58 C72 58 82 48 82 34 C82 21 74 11 60 11 Z"])}
      ${shape("M41 36 L31 41 L38 44 L29 51 L38 52 L33 60 L43 59 L43 67 L52 63 L60 69 L68 63 L77 67 L77 59 L87 60 L82 52 L91 51 L82 44 L89 41 L79 36 Q74 56 60 56 Q46 56 41 36 Z", WHT, c.line, 2)}
      ${shape("M60 24 C50 20 43 26 44 36 C45 49 51 58 60 58 C69 58 75 49 76 36 C77 26 70 20 60 24 Z", "#e9ae62")}${ink("M46 25 Q53 19 60 23 Q67 19 74 25", mar, 2.6)}
      ${ink("M48.5 35 Q52 31 56 34.5 M71.5 35 Q68 31 64 34.5", "#7d4a28", 1.5)}${ceye(52.5, 37, 3.8)}${ceye(67.5, 37, 3.8)}${oval(60, 50.5, 8.5, 6, "#f7ead6")}${nostrils(46, INK, 1.8)}${ink("M54.5 51 Q60 55 65.5 51", INK, 1.5)}`))}`; },

  // ── Golden Snub-nosed Monkey — sky-blue face, two upturned nostrils, flame mane over a dark cape ──
  goldensnubnosedmonkey: (c) => { const gold = tint(c.body, 0.4); return `
    ${tail(fuse(c.line, c.shade, [["M86 98 Q108 98 104 70", 8]]))}
    ${floorShadow(60, 107, 36)}
    ${body(`${fuse(c.line, c.body, ["M60 46 C42 48 32 62 30 78 L24 90 L31 91 L32 105 H88 L89 91 L96 90 L90 78 C88 62 78 48 60 46 Z"])}
      ${shape("M40 58 L29 82 L36 80 L37 92 L45 84 L50 66 Z M80 58 L91 82 L84 80 L83 92 L75 84 L70 66 Z", c.shade)}
      ${shape("M48 66 Q60 60 72 66 L74 90 L67 87 L60 96 L53 87 L46 90 Z", gold)}
      ${both(`${fuse(c.line, c.body, [["M43 72 Q36 88 47 96", 9.5]])}${oval(50, 97, 5.5, 4.5, DARK, c.line)}${oval(46, 105, 10, 4.5, DARK, c.line)}`)}`)}
    ${head(at(0, 1, `${fuse(c.line, gold, ["M60 7 L65 12 L72 9 L75 16 L83 16 L83 24 L90 28 L87 35 L92 42 L86 46 L88 55 L80 56 L78 65 L69 62 L60 68 L51 62 L42 65 L40 56 L32 55 L34 46 L28 42 L33 35 L30 28 L37 24 L37 16 L45 16 L48 9 L55 12 Z"])}
      ${shape("M60 9 L64 13 L71 11 L75 18 L80 19 Q70 20 60 27 Q50 20 40 19 L45 18 L49 11 L56 13 Z", c.shade)}
      ${shape("M60 27 C52 20 42 25 42 36 C42 42 46 46 47 49 C49 56 54 60 60 60 C66 60 71 56 73 49 C74 46 78 42 78 36 C78 25 68 20 60 27 Z", BLUE, "#5c83b5", 1.8)}
      ${ceye(51, 36, 4.3)}${ceye(69, 36, 4.3)}${oval(60, 52, 10, 7, "#f1ece6")}
      ${shape("M55 46 Q54 40 60 38 Q66 40 65 46 Q60 48.5 55 46 Z", "#a9c9ea", "#5c83b5", 1.5)}${oval(57.7, 44, 1.3, 2, INK)}${oval(62.3, 44, 1.3, 2, INK)}${ink("M53 52.5 Q60 58 67 52.5", INK, 1.7)}`))}`; },

  // ── Vervet — struts on all fours, tail held high, coal-black face with a white browband and ruff ──
  vervet: (c) => { return `
    ${floorShadow(60, 108, 38)}
    ${tail(`${fuse(c.line, c.body, [limb([[26, 68, 4.5], [13, 56, 3.9], [10, 38, 3.5], [16, 22, 3.3], [28, 14, 3]])])}${shape(limb([[14.5, 25, 3.5], [20, 17.5, 3.4], [28, 13.5, 3.2]]), DARK)}`)}
    ${body(`${fuse(c.line, c.shade, [limb([[42, 74, 9], [54, 86, 5], [44, 96, 3.6], [47, 104, 3.5]]), limb([[78, 70, 7.5], [89, 83, 4.5], [90, 95, 3.6], [95, 104, 3.3]])])}${foot(48, 109, DARK, c.line, 0.85)}${foot(96, 109, DARK, c.line, 0.85)}
      ${fuse(c.line, c.body, ["M19 72C17 58 28 53 42 56C54 59 64 52 76 50C90 50 93 66 84 76C74 82 60 76 48 79C38 82 23 85 19 72Z", limb([[32, 71, 12], [44, 85, 6.5], [30, 95, 4.1], [33, 104, 3.9]]), limb([[74, 67, 10], [76, 84, 5], [71, 95, 4], [74, 104, 3.8]])])}
      ${shape("M50 78Q62 71 74 76Q62 80 50 78Z", WHT)}${ink("M41 64Q52 75 45 85M33 84Q39 89 33 94M66 66Q64 76 69 84", c.line, 1.7)}
      ${ink("M32 61l-3 6M50 63l-3 5M58 62l-2 5M26 70l-2 5M40 60l-3 4", c.shade, 1.9)}${foot(34, 109, DARK, c.line, 0.95)}${foot(75, 109, DARK, c.line, 0.95)}`)}
    ${head(at(22, 2, `${both(oval(39, 35, 4.5, 6, DARK, c.line))}
      ${fuse(c.line, c.body, ["M60 13 C46 13 38 23 38 36 C38 50 48 59 60 59 C72 59 82 50 82 36 C82 23 74 13 60 13 Z"])}${ink("M52 17l-2 5M60 16v5M68 17l2 5M46 21l-3 4M74 21l3 4", c.shade, 1.8)}
      ${shape("M60 27 Q50 19 41 27 L39 36 L33 43 L40 45 L36 53 L44 53 L46 61 L54 58 L60 62 L66 58 L74 61 L76 53 L84 53 L80 45 L87 43 L81 36 L79 27 Q70 19 60 27 Z", WHT, c.line, 1.6)}
      ${shape("M60 30 C51 25 44 30 45 38 C46 48 52 58 60 58 C68 58 74 48 75 38 C76 30 69 25 60 30 Z", DARK)}${oval(60, 50, 7.5, 5.5, tint(DARK, 0.18))}
      ${iris(53, 37.5, 3.8)}${iris(67, 37.5, 3.8)}${nostrils(47, "#0f0c0f", 1.8)}${ink("M54.5 51 Q60 54.5 65.5 51", "#d8cbcd", 1.5)}`))}`; },

  // ── Patas Monkey — greyhound of the primates: sprinting on long white legs, white moustache ─────
  patasmonkey: (c) => { return fit(`
    ${floorShadow(58, 111, 34)}
    ${tail(fuse(c.line, c.body, [limb([[24, 56, 4.5], [13, 50, 3.8], [7, 38, 3.3], [10, 25, 3], [19, 18, 2.6]])]))}
    ${body(`${fuse(c.line, GREY, [limb([[36, 62, 8], [50, 74, 5.5], [48, 88, 3.6], [60, 98, 3]]), limb([[78, 60, 7], [78, 76, 4.5], [66, 84, 3.3], [56, 80, 2.7]])])}<g transform="rotate(20 60 99)">${foot(62, 103, DARK, c.line, 0.75)}</g><g transform="rotate(160 54 80)">${foot(54, 83, DARK, c.line, 0.75)}</g>
      ${fuse(c.line, WHT, [limb([[32, 64, 9], [36, 78, 6.5], [22, 86, 4], [12, 98, 3]]), limb([[82, 60, 8], [96, 70, 5], [103, 82, 3.6], [111, 92, 2.8]])])}<g transform="rotate(62 11 100)">${foot(12, 104, DARK, c.line, 0.8)}</g><g transform="rotate(35 110 94)">${foot(107, 97, DARK, c.line, 0.8)}</g>
      ${fuse(c.line, c.body, ["M18 60C16 48 28 43 42 47C56 52 66 44 78 41C92 41 97 56 90 66C80 74 68 66 56 66C46 66 40 75 30 76C20 76 18 68 18 60Z"])}
      ${shape("M46 67Q60 58 78 67Q66 68 58 66Q50 66 46 67Z", WHT)}${ink("M40 54Q46 64 38 73M76 50Q74 60 82 67M64 54Q61 59 62 63", c.line, 1.7)}
      ${ink("M30 50l-4 5M48 54l-4 4M56 54l-3 4M26 62l-3 3", c.shade, 2)}`)}
    ${head(at(25, -2, `${both(oval(41, 35, 4.5, 6, "#c99a86", c.line))}
      ${fuse(c.line, c.body, ["M60 13 C48 13 40 22 40 34 C40 48 49 58 60 58 C71 58 80 48 80 34 C80 22 72 13 60 13 Z"])}${shape("M60 16 Q51 17 47 25 Q60 20 73 25 Q69 17 60 16 Z", c.shade)}
      ${shape("M60 29 C52 24 46 28 46 37 C46 47 52 56 60 56 C68 56 74 47 74 37 C74 28 68 24 60 29 Z", tint(DARK, 0.1))}${ink("M47 29.5 Q53 25 60 29.5 Q67 25 73 29.5", WHT, 2.6)}
      ${iris(53.5, 36.5, 3.9)}${iris(66.5, 36.5, 3.9)}
      ${both(shape("M60 46 C54 44 48 47 42 44 C42 52 48 57 54 54 Q59 52 60 49 Z", WHT, c.line, 1.3))}${oval(60, 44, 4.5, 3, DARK)}${ink("M56 54.5 Q60 57 64 54.5", "#f0e4e2", 1.5)}`, 0.98))}`, 0.9, 2, -3); },

  // ── Mangabey — sits up grinning: tall pointed crest, bright white eyelids, tail curled overhead ──
  mangabey: (c) => { return `
    ${floorShadow(56, 107, 34)}
    ${tail(fuse(c.line, c.body, [["M76 96 Q106 98 104 64 Q103 40 92 28", 6.5]]))}
    ${body(`${fuse(c.line, c.body, ["M54 50 C38 52 30 66 29 82 C28 98 38 106 54 106 C70 106 80 98 79 82 C78 66 70 52 54 50 Z"])}${oval(54, 82, 12, 17, belly(c))}
      ${ink("M31 92 Q40 84 45 100 M77 92 Q68 84 63 100", c.line, 1.8)}
      ${fuse(c.line, c.body, [["M38 64 Q28 80 36 98", 9]])}${fuse(c.line, c.body, [["M70 64 Q80 80 72 98", 9]])}
      ${oval(37, 104, 9.5, 5, DARK, c.line)}${oval(71, 104, 9.5, 5, DARK, c.line)}`)}
    ${head(at(-6, 5, `${both(`${oval(38, 38, 5, 6.5, DARK, c.line)}`)}
      ${fuse(c.line, c.body, ["M60 5 L64 13 C76 15 82 25 82 37 L88 44 L82 47 L84 55 L75 55 Q69 62 60 62 Q51 62 45 55 L36 55 L38 47 L32 44 L38 37 C38 25 44 15 56 13 Z"])}${ink("M60 12 v9 M54 17 l1 6 M66 17 l-1 6", c.shade, 2)}
      ${shape("M60 27 C51 22 44 28 45 37 C46 49 51 60 60 60 C69 60 74 49 75 37 C76 28 69 22 60 27 Z", DARK)}
      ${both(shape("M46 34 Q48 25.5 58 32 Q58 36 52 35 Q48 35 46 34 Z", WHT))}${iris(52.5, 38, 3.7)}${iris(67.5, 38, 3.7)}
      ${nostrils(46, "#a09296", 1.9)}${shape("M51.5 50 Q60 53 68.5 50 Q67 57 60 57 Q53 57 51.5 50 Z", WHT)}${ink("M51.5 50 Q60 53 68.5 50", ROSY, 1.5)}`))}`; },

  // ── Drill — heavy forest baboon in profile, black mask in a white ruff, scarlet lip, stub tail ──
  drill: (c) => { return `
    ${floorShadow(58, 108, 44)}
    ${tail(fuse(c.line, c.shade, [limb([[24, 60, 5], [16, 50, 4], [15, 40, 2.5]])]))}
    ${body(`${fuse(c.line, c.shade, [limb([[42, 74, 11], [52, 87, 7], [43, 96, 5.2], [46, 104, 5]]), limb([[86, 66, 10], [93, 84, 6.5], [91, 96, 5.3], [94, 104, 5]])])}${foot(48, 109, DARK, c.line, 1.05)}${foot(96, 109, DARK, c.line, 1.05)}
      ${fuse(c.line, c.body, ["M14 72C12 56 26 49 42 49C56 48 64 34 82 36C98 40 102 58 95 74C86 86 72 81 60 79C46 78 40 86 28 85C18 84 15 80 14 72Z", limb([[29, 72, 14], [41, 87, 8.5], [27, 97, 5.7], [30, 104, 5.5]]), limb([[74, 64, 14], [76, 84, 8.5], [71, 97, 6.2], [74, 104, 5.8]])])}
      ${shape("M15 58C10 62 11 74 17 77C23 78 27 71 26 64C25 59 20 56 15 58Z", "#b98fc0", c.line, 1.8)}${ink("M13.5 66Q18 68 24 66", c.line, 1.3)}${ink("M40 60Q52 74 44 87M28 87Q35 91 29 96M62 58Q57 72 66 84", c.line, 1.8)}
      ${ink("M36 55l-3 6M46 55l-3 6M55 55l-3 6M52 66l-2 6M58 66l-1 5M74 88l-1 5", c.shade, 2)}${foot(31, 109, DARK, c.line, 1.2)}${foot(75, 109, DARK, c.line, 1.25)}`)}
    ${head(at(18, 1, `${both(oval(37, 32, 4, 5.5, DARK, c.line))}
      ${fuse(c.line, c.body, ["M60 8 L55 12 C43 11 36 20 36 33 C36 48 46 60 60 60 C74 60 84 48 84 33 C84 20 77 11 65 12 Z"])}${ink("M60 13v6M52 15l-1 6M68 15l1 6M45 20l-2 5M75 20l2 5", c.shade, 1.9)}
      ${shape("M40 28 L31 38 L37 41 L30 51 L38 53 L36 63 L46 62 L50 71 L60 66 L70 71 L74 62 L84 63 L82 53 L90 51 L83 41 L89 38 L80 28 Z", WHT, c.line, 2)}${ink("M36 47l5 -1M42 58l4 -3M53 66l2 -3M84 47l-5 -1M78 58l-4 -3M67 66l-2 -3", GREY, 1.6)}
      ${shape("M60 21 C49 16 42 23 43 32 L49 50 Q51 62 60 62 Q69 62 71 50 L77 32 C78 23 71 16 60 21 Z", DARK)}
      ${ink("M45.5 28 Q53 22 60 27 Q67 22 74.5 28", "#6b6068", 3)}${iris(52, 33.5, 3.7)}${iris(68, 33.5, 3.7)}
      ${ink("M55 39 L53.5 48 M65 39 L66.5 48", "#6b6068", 2.2)}${nostrils(49, "#120e10", 2.2)}${ink("M52.5 53 Q60 56 67.5 53", "#120e10", 1.4)}${ink("M54.5 57 Q60 60 65.5 57", RED, 2.6)}`))}`; },

  // ── Sifaka — the dancing lemur: skips sideways upright, arms flung out, white coat, dark patches ──
  sifaka: (c) => { return `
    ${floorShadow(56, 110, 24)}
    ${tail(fuse(c.line, WHT, [["M50 78 Q30 94 17 84 Q9 76 16 66", 6]]))}
    ${body(`${fuse(c.line, WHT, ["M58 48 C46 50 42 62 44 74 C46 86 54 88 60 87 C70 86 76 78 74 66 C73 56 68 48 58 48 Z", ["M54 82 Q34 84 44 104", 9], ["M68 80 Q92 78 82 98", 9], ["M48 58 Q34 58 24 40", 7], ["M70 58 Q88 62 100 46", 7]])}
      ${ink("M48 58 Q42 58 36 54", c.body, 7)}${ink("M70 58 Q78 60 86 58", c.body, 7)}${ink("M47 84 Q41 88 41.5 94", c.body, 8)}${ink("M76 80 Q84 82 84 88", c.body, 8)}${shape("M50 60 Q60 52 69 60 Q68 74 60 76 Q51 74 50 60 Z", c.body)}
      ${fuse(c.line, DARK, [["M23 38 L18 32", 3], ["M23 38 L25 30", 3], ["M101 44 L102 36", 3], ["M101 44 L107 39", 3]], 1.5)}${oval(47, 106, 8, 4, DARK, c.line)}${oval(85, 101, 7.5, 4, DARK, c.line)}`)}
    ${head(at(-3, -1, `${both(shape("M46 22 C38 14 33 19 35 27 Q38 33 44 32 Z", DARK, c.line))}
      ${fuse(c.line, WHT, ["M60 12 C46 12 39 22 39 34 C39 46 48 56 60 56 C72 56 81 46 81 34 C81 22 74 12 60 12 Z"])}${shape("M60 12 C50 12 44 17 41 24 Q51 25 60 21 Q69 25 79 24 C76 17 70 12 60 12 Z", c.body)}
      ${shape("M60 27 C52 23 45 28 46 36 C47 42 52 45 53 50 Q55 57 60 57 Q65 57 67 50 C68 45 73 42 74 36 C75 28 68 23 60 27 Z", DARK)}
      ${iris(52.5, 35, 4, "#f0b429")}${iris(67.5, 35, 4, "#f0b429")}${ink("M60 32 V42", "#6b6068", 2.2)}${nostrils(46, "#a09296", 1.6)}${ink("M55.5 50 Q60 53.5 64.5 50", "#d8cbcd", 1.5)}`))}`; },

  // ── Indri — largest living lemur, tailless panda-pied cuddler of tree trunks with tufted ears ───
  indri: (c) => { const D = deepen(c.shade, 0.35); return `
    ${trunk(89)}
    ${body(`${fuse(c.line, D, [limb([[60, 62, 7], [74, 56, 5], [90, 52, 3.2]]), limb([[58, 92, 9], [66, 78, 6], [78, 88, 4], [92, 86, 3.2]])])}
      ${fuse(c.line, c.body, ["M54 46C38 48 29 64 29 82C29 99 40 108 56 108C70 107 77 94 76 76C75 58 68 46 54 46Z"])}${shape("M30 74C40 82 46 94 46 107C36 104 29 95 30 74Z", WHT)}${shape("M62 54C72 60 76 72 74 86C70 92 64 92 62 88C64 76 64 64 62 54Z", WHT)}
      ${fuse(c.line, c.body, [limb([[42, 62, 9], [52, 77, 6.2], [70, 74, 4.8], [94, 66, 3.4]])])}${fuse(c.line, c.body, [limb([[44, 94, 13], [62, 80, 9.5], [74, 96, 5.8], [95, 100, 3.6]])])}
      ${shape("M68 70.500L92 63.500L94 69L71 78Z", WHT)}${ink("M36 62l-2 6M42 72l1 6M50 58l-1 6M40 84l4 2M52 90l5 -4M56 100l5 -5", c.shade, 2)}
      ${fuse(c.line, DARK, [["M94 65L100 60", 3], ["M95 66L103 66", 3], ["M94 68L100 72", 3], ["M95 99L102 94", 3], ["M96 101L104 101", 3], ["M95 102L101 106", 3], ["M90 52L97 48", 2.6], ["M91 53L98 54", 2.6]], 1.5)}`)}
    ${head(at(-7, 2, `${both(`${pom(37, 20, 8.5, D, c.line, 9, 2.2)}${oval(38, 22, 3.5, 4, tint(D, 0.35))}`)}
      ${fuse(c.line, c.body, ["M60 12 C46 12 38 22 38 35 C38 47 48 60 60 60 C72 60 82 47 82 35 C82 22 74 12 60 12 Z"])}
      ${shape("M40 42 Q50 40 60 46 Q70 40 80 42 C77 53 69 60 60 60 C51 60 43 53 40 42 Z", WHT)}${shape("M60 14 Q66 20 60 27 Q54 20 60 14 Z", WHT)}
      ${shape("M60 28 C52 23 45 28 46 36 C47 43 52 44 53 50 Q55 58 60 58 Q65 58 67 50 C68 44 73 43 74 36 C75 28 68 23 60 28 Z", DARK)}
      ${iris(52.5, 36, 4.5, "#a9c24a")}${iris(67.5, 36, 4.5, "#a9c24a")}${shape("M56.5 47 Q60 45 63.5 47 L60 50.5 Z", "#0a080a")}${ink("M55.5 52 Q60 55.5 64.5 52", "#d8cbcd", 1.5)}`))}`; },

  // ── Potto — sleepy night climber hanging belly-up under a bough by all four hands ──
  potto: (c) => { const pale = belly(c); return `
    ${branch(22)}
    ${tail(fuse(c.line, c.shade, [["M94 68 L104 74", 8]]))}
    ${body(`${fuse(c.line, c.shade, [["M58 66 Q48 44 56 26", 8], ["M80 64 Q74 44 78 26", 8]])}
      ${fuse(c.line, c.body, ["M40 74 C42 60 58 58 72 58 C88 58 100 62 99 74 C96 92 78 98 62 96 C48 94 40 86 40 74 Z", ["M50 70 Q32 48 36 26", 9], ["M90 68 Q100 48 94 26", 9]])}
      ${shape("M48 68 Q70 58 92 68 Q84 78 68 77 Q54 76 48 68 Z", pale)}${ink("M62 88 q6 3 12 1 M80 86 q5 -1 8 -4", c.shade, 2)}
      ${ink("M32 19 v7 M36.5 18 v8 M41 19 v7 M52 19 v7 M56.5 18 v8 M61 19 v7 M74 19 v7 M78.5 18 v8 M83 19 v7 M90 19 v7 M94.5 18 v8 M99 19 v7", c.line, 4.6)}${ink("M32 19 v7 M36.5 18 v8 M41 19 v7 M52 19 v7 M56.5 18 v8 M61 19 v7 M74 19 v7 M78.5 18 v8 M83 19 v7 M90 19 v7 M94.5 18 v8 M99 19 v7", ROSY, 2.4)}`)}
    ${head(at(-20.5, 44, `${both(`${oval(39, 26, 6, 6.5, c.body, c.line, 2.2)}${oval(39.5, 27, 3, 3.5, ROSY)}`)}
      ${fuse(c.line, c.body, ["M60 13 C45 13 36 24 36 37 C36 51 47 60 60 60 C73 60 84 51 84 37 C84 24 75 13 60 13 Z"])}${ink("M53 18 l2 4 M60 16 v5 M67 18 l-2 4", c.shade, 2)}
      ${oval(60, 49, 10, 8, pale)}${goggle(48.5, 36, 7.5, AMBER, c.line)}${goggle(71.5, 36, 7.5, AMBER, c.line)}
      ${shape("M56 45 Q60 43 64 45 L60 49 Z", INK)}${ink("M54.5 51.5 Q60 55.5 65.5 51.5", INK, 1.5)}`, 0.9))}`; },

  // ── Woolly Monkey — round-bellied in dense wool, sits propped on a coiled grasping tail, waving ──
  woollymonkey: (c) => { const dk = deepen(c.shade, 0.3); return `
    ${floorShadow(58, 107, 38)}
    ${tail(`${fuse(c.line, c.body, [["M78 94 Q108 100 106 76 Q102 60 88 66 Q82 72 90 78", 9]])}`)}
    ${body(`${fuse(c.line, c.body, ["M56 46 Q46 45 42 52 Q33 54 33 63 Q25 68 28 77 Q22 85 28 92 Q28 101 38 102 Q44 108 52 105 Q58 109 64 105 Q74 107 78 100 Q87 98 85 89 Q91 82 85 75 Q87 66 79 62 Q78 53 69 52 Q64 45 56 46 Z"])}${oval(57, 82, 15, 17, tint(c.body, 0.3))}
      ${ink("M50 74 q3 3 6 0 M60 80 q3 3 6 0 M48 86 q3 3 6 0 M58 92 q3 3 6 0", c.shade, 1.8)}
      ${fuse(c.line, c.body, [["M38 62 Q14 62 16 44", 10.5]])}${oval(16, 37, 6.5, 6, dk, c.line)}${ink("M12 33 v-4 M16.5 31 v-4 M21 33 v-3", dk, 3.4)}${fuse(c.line, c.body, [["M75 64 Q88 80 72 88", 10.5]])}${oval(69, 90, 6, 5, dk, c.line)}
      ${oval(38, 103.5, 10.5, 5.5, dk, c.line)}${oval(76, 103.5, 10.5, 5.5, dk, c.line)}`)}
    ${head(at(-3, 1, `${both(oval(38, 38, 4.5, 6, dk, c.line))}
      ${fuse(c.line, c.body, ["M60 9 Q53 7 50 12 Q42 12 42 20 Q35 24 38 32 Q34 40 39 46 Q40 55 49 56 Q54 62 60 60 Q66 62 71 56 Q80 55 81 46 Q86 40 82 32 Q85 24 78 20 Q78 12 70 12 Q67 7 60 9 Z"])}${ink("M52 17 q3 3 6 0 M63 17 q3 3 6 0 M46 24 q3 2 5 0", c.shade, 1.8)}
      ${shape("M60 27 C51 22 43 28 44 37 C45 49 51 57 60 57 C69 57 75 49 76 37 C77 28 69 22 60 27 Z", DARK)}${oval(60, 49, 10, 7, "#5c4d52")}
      ${iris(52.5, 37, 4)}${iris(67.5, 37, 4)}${nostrils(46, "#171114", 1.9)}${ink("M54 50.5 Q60 55 66 50.5", "#e9d8d8", 1.6)}`))}`; },

  // ── Guereza Colobus — strides along a bough in profile, white fringe on flanks, white plume tail ──
  guerezacolobus: (c) => { return fit(`
    ${tail(`${fuse(c.line, c.body, [limb([[24, 58, 4.5], [12, 60, 3.9], [11, 74, 3.3]])])}${shape("M8 71L15 71C22 82 24 96 19 111L15 105L12 113L9 105L5 107C4 94 4 82 8 71Z", WHT, c.line, 2.2)}${ink("M12 78Q15 90 13 100M17 84Q19 92 17 100", GREY, 1.5)}`)}
    ${branch(102, 26, 110)}
    ${body(`${fuse(c.line, c.shade, [limb([[46, 68, 9], [57, 80, 5], [49, 90, 3.7], [52, 96, 3.6]]), limb([[84, 64, 8], [95, 78, 4.8], [94, 89, 3.8], [98, 96, 3.6]])])}${foot(53, 101, DARK, c.line, 0.85)}${foot(99, 101, DARK, c.line, 0.85)}
      ${fuse(c.line, c.body, ["M17 62C15 47 30 42 46 45C60 48 70 38 82 40C96 44 98 60 89 70C76 76 62 70 50 72C38 76 20 78 17 62Z", limb([[33, 62, 12], [45, 77, 6.5], [32, 88, 4.4], [35, 96, 4.2]]), limb([[78, 60, 10], [79, 76, 5.5], [74, 88, 4.3], [77, 96, 4]])])}
      ${ink("M33 78Q39 83 34 88", c.line, 1.6)}${foot(36, 101, DARK, c.line)}${foot(78, 101, DARK, c.line)}
      ${shape("M20 54C34 66 60 66 86 50C92 56 90 66 84 72L80 68L77 82L71 74L66 90L60 77L54 93L49 78L43 88L39 75L31 80L30 69L23 68Z", WHT, c.line, 2)}${ink("M32 66v6M42 69v9M52 70v12M62 68v10M72 64v10M80 60v5", GREY, 1.6)}${ink("M34 50l-3 5M46 51l-2 5M58 51l-1 5", c.shade, 1.9)}`)}
    ${head(at(23, 0, `${fuse(c.line, WHT, ["M60 18 C44 16 37 26 38 36 L33 45 L39 47 L37 56 L46 56 L50 64 L60 60 L70 64 L74 56 L83 56 L81 47 L87 45 L82 36 C83 26 76 16 60 18 Z"])}${ink("M38 43l4 0M42 52l4 -2M52 59l2 -2M82 43l-4 0M78 52l-4 -2M68 59l-2 -2", GREY, 1.6)}
      ${fuse(c.line, c.body, ["M41 30 C41 17 49 11 60 11 C71 11 79 17 79 30 Q69 24 60 27 Q51 24 41 30 Z"])}
      ${shape("M60 29 C51 23 44 28 45 37 C46 48 52 58 60 58 C68 58 74 48 75 37 C76 28 69 23 60 29 Z", DARK)}${oval(60, 49.5, 7.5, 5.5, tint(DARK, 0.18))}${iris(53, 37, 3.9)}${iris(67, 37, 3.9)}${nostrils(46.5, "#0f0c0f", 1.7)}${ink("M54.5 50.5 Q60 54 65.5 50.5", "#d8cbcd", 1.5)}`))}`, 0.98, 1); },

  // ── Talapoin — smallest Old World monkey, all ears and golden whiskers, hugging a fruit on a twig ──
  talapoin: (c) => { const pale = belly(c), skin = "#eec1a0"; return `
    ${tail(fuse(c.line, c.shade, [["M44 80 Q22 84 26 106", 5]]))}
    ${branch(90)}
    ${body(`${fuse(c.line, c.body, ["M60 56 C48 58 42 70 42 79 C42 88 50 91 60 91 C70 91 78 88 78 79 C78 70 72 58 60 56 Z"])}${oval(60, 78, 9, 10, pale)}
      ${both(`${oval(47, 87, 6.5, 5.5, c.body, c.line, 1.8)}${ink("M42 91 v4 M46.5 92 v4 M51 91 v4", "#e0a04a", 3)}`)}
      ${oval(60, 78, 7.5, 7, "#e2803a", "#8c4516")}${ink("M60 71 q3 -4 7 -3", "#5c8a3a", 2.4)}${oval(57, 75.5, 1.8, 1.5, "#ffd9a8")}
      ${both(`${fuse(c.line, c.body, [["M46 68 Q40 78 51 80", 6]])}${oval(53, 80, 3.5, 3, skin, c.line, 1.5)}`)}`)}
    ${head(`${both(`${oval(31, 34, 10, 11.5, skin, c.line, 2.2)}${ink("M27 28 Q34 32 30 41", deepen(skin, 0.2), 1.7)}`)}
      ${fuse(c.line, c.body, ["M60 12 C44 12 34 24 34 38 C34 52 46 61 60 61 C74 61 86 52 86 38 C86 24 76 12 60 12 Z"])}${ink("M50 17 Q44 20 41 26 M60 15 v6 M70 17 Q76 20 79 26", c.shade, 2)}
      ${both(shape("M44 46 L30 46 L36 51 L28 57 L38 57 L37 64 L50 59 Z", tint("#f0c04a", 0.3), c.line, 1.8))}
      ${shape("M60 28 C51 22 42 28 43 39 C44 52 52 59 60 59 C68 59 76 52 77 39 C78 28 69 22 60 28 Z", skin)}${ceye(51.5, 39, 4.8)}${ceye(68.5, 39, 4.8)}
      ${ink("M46.5 32 Q51 29 55.5 32 M73.5 32 Q69 29 64.5 32", c.line, 1.5)}${oval(60, 48.5, 4.5, 3, DARK)}${ink("M54.5 53 Q60 57 65.5 53", INK, 1.5)}`)}`; },

  // ── De Brazza's Monkey — the bearded sage: orange diadem, long white goatee, striped thigh ──────
  debrazzasmonkey: (c) => { return `
    ${floorShadow(60, 107, 35)}
    ${tail(fuse(c.line, DARK, [["M38 98 Q12 100 15 70 Q17 56 26 52", 6.5]]))}
    ${body(`${fuse(c.line, c.body, ["M60 48 C44 50 36 64 35 80 C34 98 44 106 60 106 C76 106 86 98 85 80 C84 64 76 50 60 48 Z"])}
      ${both(`${ink("M40 82 Q50 82 52 97", c.line, 6)}${ink("M40 82 Q50 82 52 97", WHT, 3.2)}${fuse(c.line, DARK, [["M44 64 Q34 82 45 96", 8]])}${fuse(c.line, c.body, [["M44 64 Q39 72 39 79", 9]])}${oval(46, 104.5, 10, 4.5, DARK, c.line)}`)}`)}
    ${head(at(0, 1, `${both(oval(38, 33, 4.5, 6, c.shade, c.line))}
      ${fuse(c.line, c.body, ["M60 9 C45 9 37 20 37 33 C37 47 47 57 60 57 C73 57 83 47 83 33 C83 20 75 9 60 9 Z"])}
      ${shape("M41 29 Q42 18 60 18 Q78 18 79 29 Q69 25 60 27 Q51 25 41 29 Z", RUST, c.line, 1.6)}
      ${shape("M60 27 C50 23 43 27 44 35 C45 45 50 50 60 50 C70 50 75 45 76 35 C77 27 70 23 60 27 Z", DARK)}${iris(52, 34, 3.9)}${iris(68, 34, 3.9)}
      ${shape("M60 39 C51 38 45 43 45 50 C45 56 49 60 51 66 L55 76 L60 84 L65 76 L69 66 C71 60 75 56 75 50 C75 43 69 38 60 39 Z", WHT, c.line, 2)}${ink("M54 60 L57 72 M66 60 L63 72 M60 62 v14", GREY, 1.5)}
      ${oval(60, 43, 4.5, 3, DARK)}${ink("M54 48 Q60 53 66 48", INK, 1.7)}`))}`; },

  // ── Owl Monkey — the only night monkey: huge amber eyes, white brows split by three dark stripes ──
  owlmonkey: (c) => { const pale = belly(c), dk = deepen(c.shade, 0.5); return `
    ${shape("M103 9 A15 15 0 1 0 112 29 A12 12 0 0 1 103 9 Z", "#f3e3a6")}
    ${tail(`${fuse(c.line, c.body, [["M74 80 Q90 84 88 94", 8]])}${fuse(c.line, dk, [["M88 95 L86 105", 8]])}`)}
    ${branch(88)}
    ${body(`${fuse(c.line, c.body, ["M56 48 C38 50 30 64 31 76 C32 87 42 90 56 90 C70 90 80 87 81 76 C82 64 74 50 56 48 Z"])}${shape("M56 56 C44 58 42 72 45 86 Q56 90 67 86 C70 72 68 58 56 56 Z", tint("#e2a45c", 0.2))}
      ${fuse(c.line, c.body, [["M39 64 L44 84", 8]])}${fuse(c.line, c.body, [["M73 64 L68 84", 8]])}${ink("M40 87 v6 M44.5 88 v6 M49 87 v6 M63 87 v6 M67.5 88 v6 M72 87 v6", c.line, 5)}${ink("M40 87 v6 M44.5 88 v6 M49 87 v6 M63 87 v6 M67.5 88 v6 M72 87 v6", ROSY, 2.6)}`)}
    ${head(at(-4, 1, `${fuse(c.line, c.body, ["M60 11 C43 11 33 24 33 38 C33 52 45 61 60 61 C75 61 87 52 87 38 C87 24 77 11 60 11 Z"])}
      ${both(shape("M58 30 C56 18 46 15 41 23 C37 30 36 38 38 44 L58 44 Z", WHT))}${both(ink("M42 17 Q35 26 35.5 40", dk, 4.5))}${shape("M56.5 13 Q60 10 63.5 13 L61.5 36 H58.5 Z", dk)}
      ${goggle(47.5, 39, 10, "#d8862e", dk)}${goggle(72.5, 39, 10, "#d8862e", dk)}${oval(60, 53, 9, 6.5, pale)}${shape("M56.5 47.5 Q60 45.5 63.5 47.5 L60 51 Z", INK)}${ink("M54.5 54 Q60 57.5 65.5 54", INK, 1.5)}`))}`; },
};

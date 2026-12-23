// primates.js — BESPOKE hand-drawn SVG art for PRIMATES (NADO Pets).
// Each entry is an original drawing of ONE species in its own pose; the kit below only saves repeated markup.
// Contract: inner markup of <svg viewBox="0 0 120 120">, all paint within x,y 6..114.
// Coat comes from `c`: c.body (fill), c.shade (accent), c.line (outline). Fixed colours only for true markings: bare
// faces, the mandrill's paint, the gelada's chest, white mantles and tufts, wood.
import { mirror, tint, deepen, belly, floorShadow, ceye, pom, INK } from "../pets-draw.js";

const BLUE = "#4a7fc6"; // mandrill's ribbed cheeks
const RED  = "#d1443c"; // mandrill's nose, gelada's chest
const GOLD = "#f0c04a"; // mandrill's beard
const AMBER = "#e0a03a"; // night-animal iris
const WHT  = "#fbf6ee"; // white fur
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

export const ART_PRIMATES = {
  // ── Orangutan — broad cheek flanges, beard, very long shaggy arms with the knuckles on the ground ──
  orangutan: (c) => { const skin = deepen(c.shade, 0.2), pale = tint(c.body, 0.4); return `
    ${floorShadow(60, 107, 38)}
    ${body(`${fuse(c.line, c.body, ["M60 50 C38 50 30 66 31 86 C32 102 42 107 60 107 C78 107 88 102 89 86 C90 66 82 50 60 50 Z",
      ["M40 60 Q20 72 19 97", 14], ["M80 60 Q100 72 101 97", 14], "M28 62 L15 74 L17 78 L9 88 L14 90 L9 101 L26 98 Z", "M92 62 L105 74 L103 78 L111 88 L106 90 L111 101 L94 98 Z"])}
      ${oval(60, 86, 17, 17, pale)}
      ${both(`${ink("M37 66 Q29 78 29 94 M22 74 l-3 9 M24 86 l-2 8", c.shade, 1.8)}${oval(19, 102, 8.5, 5, skin, c.line)}${ink("M15 102 v3 M19.5 102 v3.5 M24 102 v3", c.line, 1.3)}${oval(46, 104, 9, 5, skin, c.line)}`)}`)}
    ${head(`${fuse(c.line, c.body, ["M60 11 C74 10 86 20 88 34 C90 48 82 58 72 62 L66 70 L60 65 L54 70 L48 62 C38 58 30 48 32 34 C34 20 46 10 60 11 Z", "M52 14 L56 9 L60 12 L65 9 L68 14 Z"])}
      ${shape("M60 27 C52 18 37 22 35 36 C34 48 42 55 50 54 L70 54 C78 55 86 48 85 36 C83 22 68 18 60 27 Z", skin, c.line, 1.6)}
      ${both(oval(53, 36, 5.5, 5, pale))}${oval(60, 49, 13, 9.5, pale)}
      ${ceye(54, 36.5, 3)}${ceye(66, 36.5, 3)}${ink("M49 31 Q54 28.5 58 31.5 M71 31 Q66 28.5 62 31.5", c.line, 1.8)}
      ${nostrils(45)}${ink("M52 50 Q60 56 68 50", INK, 1.7)}`)}`; },

  // ── Gibbon — swings from a branch by one hugely long arm, pale ring round a dark face, no tail ──
  gibbon: (c) => { const ring = tint(c.body, 0.8), skin = "#3a3436"; return `
    ${branch(13)}
    ${body(`${fuse(c.line, c.body, [["M66 58 Q88 38 84 14", 8.5], ["M46 60 Q20 66 14 40", 8]])}
      ${fuse(c.line, c.body, ["M56 50 C42 52 38 64 40 78 C41 90 48 95 57 95 C67 95 74 89 74 76 C74 62 70 50 56 50 Z", ["M48 88 Q34 92 38 105", 8.5], ["M66 88 Q82 90 78 103", 8.5]])}
      ${oval(57, 78, 10, 12, ring)}${ink("M41 86 Q47 84 50 90 M73 85 Q67 84 64 90", c.line, 1.6)}
      ${oval(84, 13, 6, 5, ring, c.line)}${ink("M81 12 v5 M84.5 12 v5.5 M88 12 v4.5", c.line, 1.2)}
      ${oval(13, 36, 5, 6.5, ring, c.line)}${ink("M11 32 v-4 M14 31 v-4.5", c.line, 2)}
      ${oval(36, 107, 8, 4.5, ring, c.line)}${oval(80, 105, 8, 4.5, ring, c.line)}`)}
    ${head(at(-5, 0, `${oval(60, 40, 19, 18, c.body, c.line, 2.4)}${shape("M60 27 C52 22 44 28 44 38 C44 50 51 56 60 56 C69 56 76 50 76 38 C76 28 68 22 60 27 Z", ring)}
      ${shape("M60 32 C54 28 48 32 48 39 C48 48 54 52 60 52 C66 52 72 48 72 39 C72 32 66 28 60 32 Z", skin)}
      ${iris(54, 38, 3.5)}${iris(66, 38, 3.5)}${nostrils(43, "#8c7f80", 1.6)}${ink("M55 47 Q60 50.5 65 47", "#cbbfc0", 1.5)}`))}`; },

  // ── Baboon — walks on all fours: long dog muzzle in profile, shoulder mane, tail with the sharp kink ──
  baboon: (c) => { const skin = deepen(c.shade, 0.3), pale = tint(c.body, 0.4); return `
    ${floorShadow(58, 107, 40)}
    ${tail(fuse(c.line, c.body, [["M30 62 Q20 40 11 50 Q8 62 12 80", 5], ["M12 78 L13 84", 7]]))}
    ${body(`${fuse(c.line, c.shade, [["M38 78 Q34 90 38 104", 8.5], ["M76 74 Q80 90 77 104", 8.5]])}
      ${fuse(c.line, c.body, ["M22 70 C22 58 34 54 48 54 C58 46 76 40 86 48 C94 58 92 78 82 86 C70 88 60 80 46 82 C30 86 22 82 22 70 Z", ["M30 74 Q22 90 28 104", 10.5], ["M68 74 Q68 90 66 104", 10.5]])}
      ${ink("M38 62 Q46 74 36 84 M60 56 Q56 68 60 80 M66 52 Q62 66 66 78 M74 56 Q72 70 74 80", c.shade, 2)}
      ${oval(25, 63, 5, 6, "#d98a86", c.line, 1.6)}
      ${oval(31, 106, 8, 4, skin, c.line)}${oval(69, 106, 8, 4, skin, c.line)}${oval(41, 105, 6.5, 3.5, skin, c.line, 1.6)}${oval(80, 105, 6.5, 3.5, skin, c.line, 1.6)}`)}
    ${head(`${fuse(c.line, c.body, ["M66 22 C78 12 92 18 94 30 L96 48 C94 58 84 62 76 60 L70 66 L68 58 L60 62 L61 53 L54 53 L58 45 L52 41 L58 36 L55 29 L62 29 Z"])}
      ${shape("M80 26 C88 22 93 26 95 32 L108 41 C114 44 114 53 107 54 C98 56 88 55 82 49 C76 42 76 32 80 26 Z", skin, c.line, 2)}
      ${shape("M83 45 C92 48 102 49 110 47 C112 53 108 54 105 54 C96 56 86 54 83 45 Z", pale)}
      ${oval(109, 43.5, 2.4, 2, INK)}${ink("M87 48 Q96 52 107 50", INK, 1.6)}${ink("M82 29 Q87 26 92 30", c.line, 2.6)}${iris(87, 33.5, 3.4)}
      ${oval(70, 38, 4.5, 5.5, skin, c.line, 1.8)}${ink("M62 34 l5 1 M60 46 l7 -1 M70 53 l4 -4", c.shade, 1.8)}`)}`; },

  // ── Mandrill — the painted face: scarlet nose stripe, ribbed blue cheeks, golden beard, swept crest ──
  mandrill: (c) => { const pale = tint(c.body, 0.6); return `
    ${floorShadow(60, 107, 34)}
    ${body(`${fuse(c.line, c.body, ["M60 50 C40 50 30 66 30 86 C30 102 42 107 60 107 C78 107 90 102 90 86 C90 66 80 50 60 50 Z"])}
      ${shape("M48 66 Q60 74 72 66 Q76 88 60 100 Q44 88 48 66 Z", pale)}
      ${both(`${ink("M33 88 Q42 80 49 92", c.line, 1.8)}${fuse(c.line, c.body, [["M40 64 Q30 80 42 95", 11]])}${oval(44, 98, 7, 5, "#4a4246", c.line)}${oval(41, 106, 10, 4.5, "#4a4246", c.line)}`)}`)}
    ${head(`${both(oval(33, 38, 5, 7, "#d9a6a0", c.line))}
      ${fuse(c.line, c.body, ["M60 14 C78 14 88 26 88 40 C88 52 80 60 70 62 L50 62 C40 60 32 52 32 40 C32 26 42 14 60 14 Z", "M50 18 L55 9 L60 13 L66 9 L70 18 Z"])}
      ${shape("M40 50 L36 60 L43 60 L44 69 L51 65 L55 75 L60 69 L65 75 L69 65 L76 69 L77 60 L84 60 L80 50 Z", GOLD, c.line, 2)}
      ${shape("M60 26 C48 22 42 30 43 40 L46 56 Q50 65 60 65 Q70 65 74 56 L77 40 C78 30 72 22 60 26 Z", "#2f2b33", c.line, 1.6)}
      ${both(`${shape("M46 41 Q53 38 55 45 L55.5 57 Q50 59 48 54 Z", BLUE)}${ink("M49.5 44 L51 55 M53 43.5 L53.5 56", "#9cc4f0", 1.3)}`)}
      ${shape("M58 32 Q60 30 62 32 L64 52 Q68 55 65 59 Q60 62 55 59 Q52 55 56 52 Z", RED)}${nostrils(57, "#5e1512", 2)}
      ${ink("M46 33 Q51 29 57 32 M74 33 Q69 29 63 32", c.line, 2.4)}${iris(51.5, 36, 3.4, "#d99a3c")}${iris(68.5, 36, 3.4, "#d99a3c")}
      ${ink("M54 63 Q60 66.5 66 63", "#e8b8b0", 1.4)}`)}`; },

  // ── Macaque — snow monkey: thick winter coat, heart of bare rosy face, hands folded in the lap ──
  macaque: (c) => { const pale = tint(c.body, 0.5); return `
    ${floorShadow(60, 107, 33)}
    ${tail(fuse(c.line, c.body, ["M84 92 Q98 84 98 95 Q97 104 84 103 Z"]))}
    ${body(`${fuse(c.line, c.body, ["M60 48 C44 48 36 58 35 68 L29 74 L32 78 L27 87 L31 90 L28 99 C34 107 48 107 60 107 C72 107 86 107 92 99 L89 90 L93 87 L88 78 L91 74 L85 68 C84 58 76 48 60 48 Z"])}
      ${oval(60, 80, 17, 18, pale)}${ink("M52 70 l3 5 M60 72 v6 M68 70 l-3 5", c.shade, 1.6)}
      ${both(`${ink("M36 92 Q46 86 50 100", c.line, 1.8)}${fuse(c.line, c.body, [["M42 64 Q34 82 51 90", 10.5]])}${oval(46, 105, 9, 4.5, ROSY, c.line)}`)}
      ${oval(56, 91, 7, 4.5, ROSY, c.line)}${oval(64, 92, 7, 4.5, ROSY, c.line)}`)}
    ${head(`${both(oval(36, 38, 5, 6.5, ROSY, c.line))}
      ${fuse(c.line, c.body, ["M60 11 L66 14 L73 13 L76 19 L83 21 L83 28 L88 34 L85 40 L87 47 L81 50 L79 57 L72 57 L67 62 L60 59 L53 62 L48 57 L41 57 L39 50 L33 47 L35 40 L32 34 L37 28 L37 21 L44 19 L47 13 L54 14 Z"])}
      ${shape("M60 26 C52 18 41 24 43 37 C44 50 52 57 60 57 C68 57 76 50 77 37 C79 24 68 18 60 26 Z", ROSY, c.line, 1.6)}
      ${oval(60, 48, 9, 6.5, "#f3bdb4")}${ink("M46 31 Q51 27 56 31 M74 31 Q69 27 64 31", deepen(ROSY, 0.3), 1.8)}
      ${ceye(51.5, 36.5, 3.7)}${ceye(68.5, 36.5, 3.7)}${nostrils(45)}${ink("M54 50 Q60 55 66 50", INK, 1.6)}`)}`; },

  // ── Ring-Tailed Lemur — struts with the ringed tail held high, white face with dark eye patches ──
  ringtailedlemur: (c) => { const pale = belly(c), t = "M28 70 C8 62 10 40 22 34 C36 27 34 14 22 13"; return `
    ${floorShadow(60, 107, 36)}
    ${tail(`${fuse(c.line, WHT, [[t, 11]])}<path d="${t}" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="butt" stroke-dasharray="6.5 6.5"/>${oval(21.5, 13, 5.5, 5.5, INK)}`)}
    ${body(`${fuse(c.line, c.shade, [["M42 80 Q36 90 42 104", 7], ["M82 74 Q86 90 82 104", 7]])}
      ${fuse(c.line, c.body, ["M24 72 C24 58 40 56 54 58 C64 58 72 48 82 50 C92 54 92 74 84 80 C70 86 56 82 44 84 C30 88 24 82 24 72 Z", ["M34 76 Q24 90 34 104", 8.5], ["M74 74 Q74 90 73 104", 8]])}
      ${shape("M44 83 Q58 77 72 81 Q58 87 44 83 Z", pale)}${ink("M42 66 Q50 78 40 86", c.line, 1.6)}
      ${oval(37, 106, 7, 3.5, INK, c.line)}${oval(45, 105, 5.5, 3, INK, c.line, 1.6)}${oval(76, 106, 7, 3.5, INK, c.line)}${oval(85, 105, 5.5, 3, INK, c.line, 1.6)}`)}
    ${head(at(20, 0, `${both(`${shape("M46 26 Q38 12 34 12 Q32 26 40 36 Z", WHT, c.line, 2.2)}${shape("M43 27 Q38 19 36.5 18 Q36.5 26 41 32 Z", ROSY)}`)}
      ${fuse(c.line, WHT, ["M60 18 C48 17 39 25 39 37 C39 47 48 51 53 58 Q60 65 67 58 C72 51 81 47 81 37 C81 25 72 17 60 18 Z"])}
      ${shape("M60 18 C50 17 43 22 41 28 Q52 25 60 33 Q68 25 79 28 C77 22 70 17 60 18 Z", c.shade)}
      ${both(shape("M44 38 Q44 30 51 30 Q57 32 56 40 Q53 46 48 45 Q44 43 44 38 Z", INK))}${iris(50.5, 37.5, 3.8, AMBER)}${iris(69.5, 37.5, 3.8, AMBER)}
      ${shape("M55 53 Q60 49 65 53 Q63 58 60 58 Q57 58 55 53 Z", INK)}${ink("M60 58 Q59 61 56 60 M60 58 Q61 61 64 60", INK, 1.3)}`))}`; },

  // ── Tarsier — goggle eyes wider than its brain, bat-thin ears, long padded fingers round a trunk ──
  tarsier: (c) => { const pale = belly(c); return `
    ${trunk(84)}
    ${tail(`${fuse(c.line, c.body, [["M50 98 Q24 108 22 84 Q21 76 24 70", 3]])}${shape("M22 78 Q15 68 23 56 Q32 64 27 77 Q24 80 22 78 Z", c.shade, c.line, 2.2)}`)}
    ${body(`${fuse(c.line, c.body, ["M56 52 C42 54 38 70 40 82 C42 96 50 102 60 102 C70 102 74 94 73 80 C72 64 68 52 56 52 Z", ["M54 94 Q40 104 52 107 Q64 109 80 104", 6]])}
      ${oval(55, 78, 9.5, 14, pale)}${ink("M66 78 Q56 86 62 100", c.line, 1.7)}
      ${fuse(c.line, c.body, [["M64 64 Q76 62 86 66", 6]])}${fuse(c.line, c.body, [["M47 66 Q54 82 76 80", 6]])}
      ${fuse(c.line, ROSY, [["M88 62 L94 60", 1.6], ["M88 66 L96 66", 1.6], ["M88 70 L94 72", 1.6], ["M80 77 L92 75", 1.6], ["M80 81 L94 82", 1.6], ["M82 101 L94 99", 1.6], ["M82 105 L95 106", 1.6]], 1.3)}`)}
    ${head(at(-6, 0, `${both(`${shape("M42 28 C30 12 20 14 22 28 C24 38 34 42 42 40 Z", c.body, c.line, 2.2)}${shape("M39 29 C32 19 26 19 27 28 C28 34 34 37 39 36 Z", ROSY)}`)}
      ${fuse(c.line, c.body, ["M60 15 C42 14 33 26 33 38 C33 52 46 61 60 61 C74 61 87 52 87 38 C87 26 78 14 60 15 Z"])}
      ${both(goggle(46, 36, 13, AMBER, c.line))}${oval(60, 51, 7, 5.5, pale)}
      ${shape("M57 47 Q60 45.5 63 47 L60 50.5 Z", INK)}${ink("M55 54 Q60 57.5 65 54", INK, 1.4)}`))}`; },

  // ── Marmoset — thumb-sized monkey on a twig: white ear fans, forehead blaze, banded hanging tail ──
  marmoset: (c) => { const t = "M76 78 Q98 80 96 96 Q95 106 102 104"; return `
    ${branch(88)}
    ${tail(`${fuse(c.line, tint(c.body, 0.5), [[t, 8]])}<path d="${t}" fill="none" stroke="${deepen(c.shade, 0.3)}" stroke-width="8" stroke-linecap="butt" stroke-dasharray="4.5 4.5"/>`)}
    ${body(`${fuse(c.line, c.body, ["M56 46 C40 48 34 62 36 74 C38 84 46 88 58 88 C74 90 86 84 84 72 C82 58 70 46 56 46 Z"])}
      ${ink("M68 62 q8 2 12 8 M64 68 q8 2 13 9 M60 75 q8 2 12 8", c.shade, 2.4)}${oval(50, 70, 9, 12, tint(c.body, 0.6))}
      ${ink("M60 86 Q58 74 70 74", c.line, 1.8)}
      ${fuse(c.line, c.body, [["M44 62 Q38 74 44 84", 7]])}${fuse(c.line, c.body, [["M58 64 Q60 76 56 84", 7]])}
      ${ink("M41 86 v5 M44.5 87 v5 M48 86 v5 M53 86 v5 M56.5 87 v5 M60 86 v5 M68 86 v5 M72 87 v5 M76 86 v5", c.line, 2.6)}`)}
    ${head(at(0, 4, `${both(`${fuse(c.line, WHT, ["M43 34 L32 14 L30 22 L22 16 L23 25 L14 23 L18 32 L11 35 L18 40 L14 47 L23 47 L22 54 L31 50 L44 46 Z"], 2)}${ink("M38 34 L31 24 M36 38 L24 32 M36 42 L24 43", "#d5cdbf", 1.5)}`)}
      ${fuse(c.line, c.body, ["M60 15 C46 15 38 25 38 38 C38 51 48 58 60 58 C72 58 82 51 82 38 C82 25 74 15 60 15 Z"])}
      ${shape("M60 18 L66 28 Q62 32 60 32 Q58 32 54 28 Z", WHT)}${oval(60, 44, 15, 12, tint(c.body, 0.7))}
      ${ceye(51.5, 38, 4)}${ceye(68.5, 38, 4)}${shape("M56.5 44 Q60 42 63.5 44 L60 48 Z", INK)}${ink("M54 50 Q60 54.5 66 50", INK, 1.5)}`))}`; },

  // ── Capuchin — the clever one: dark monk's cap, creamy face and shoulders, a nut in its hands ──
  capuchin: (c) => { const cream = tint(c.body, 0.7), cap = deepen(c.shade, 0.5); return `
    ${floorShadow(58, 107, 31)}
    ${tail(fuse(c.line, c.body, [["M80 98 Q108 98 104 70 Q101 54 90 60 Q84 66 91 71", 7.5]]))}
    ${body(`${fuse(c.line, c.body, ["M58 52 C42 54 34 70 34 86 C34 102 44 107 58 107 C74 107 84 102 84 86 C84 70 74 52 58 52 Z"])}
      ${shape("M42 62 C46 54 52 52 60 52 C68 52 74 56 77 62 Q70 72 60 78 Q50 72 42 62 Z", cream)}
      ${ink("M36 92 Q46 84 52 98 M82 92 Q74 84 68 98", c.line, 1.8)}${oval(45, 105, 9.5, 4.5, cap, c.line)}${oval(75, 105, 9.5, 4.5, cap, c.line)}
      ${oval(60, 85, 9, 8, "#9a6b3f", "#5a3a1e")}${ink("M56 81 Q60 79 64 81", "#cfa06c", 1.6)}
      ${both(`${fuse(c.line, c.body, [["M42 66 Q34 82 49 87", 9]])}${oval(51, 87, 5, 4, cap, c.line, 1.6)}`)}`)}
    ${head(`${both(oval(39, 40, 5.5, 6.5, cream, c.line))}
      ${fuse(c.line, cream, ["M60 13 C46 13 38 24 38 38 C38 52 48 60 60 60 C72 60 82 52 82 38 C82 24 74 13 60 13 Z"])}
      ${shape("M60 13 C46 13 38 23 38 35 Q44 32 48 25 Q54 24 60 33 Q66 24 72 25 Q76 32 82 35 C82 23 74 13 60 13 Z", cap)}
      ${ceye(51.5, 39.5, 3.9)}${ceye(68.5, 39.5, 3.9)}${ink("M47 33 Q51 31 55 33.5 M73 33 Q69 31 65 33.5", c.line, 1.5)}
      ${nostrils(46.5)}${ink("M53 51 Q60 57 67 51", INK, 1.7)}`)}`; },

  // ── Howler Monkey — head back and mouth wide in the dawn roar, big bearded throat ──────────────
  howlermonkey: (c) => { const skin = "#4a3b3a"; return `
    ${floorShadow(60, 107, 34)}
    ${tail(fuse(c.line, c.body, [["M36 98 Q10 98 14 72 Q17 56 28 63 Q34 70 26 75", 8.5]]))}
    ${body(`${fuse(c.line, c.body, ["M62 48 C44 48 32 66 32 86 C32 102 44 107 62 107 C80 107 92 102 92 86 C92 66 80 48 62 48 Z"])}
      ${shape("M40 80 Q48 66 44 100 Q38 96 40 80 Z", c.shade)}${ink("M36 92 Q46 82 52 100 M88 92 Q78 82 72 100", c.line, 1.8)}
      ${fuse(c.line, c.body, [["M44 66 Q38 86 52 101", 11]])}${fuse(c.line, c.body, [["M80 66 Q86 86 72 101", 11]])}
      ${oval(54, 104, 8, 4.5, skin, c.line)}${oval(70, 104, 8, 4.5, skin, c.line)}`)}
    ${head(at(2, 0, `${both(oval(37, 32, 5, 6, skin, c.line))}
      ${fuse(c.line, c.body, ["M60 9 C46 9 37 19 37 33 C34 46 34 58 42 66 L46 76 L52 74 L56 83 L60 77 L64 83 L68 74 L74 76 L78 66 C86 58 86 46 83 33 C83 19 74 9 60 9 Z"])}
      ${shape("M60 20 C50 15 43 21 44 31 C44 42 48 58 60 59 C72 58 76 42 76 31 C77 21 70 15 60 20 Z", skin, c.line, 1.6)}
      ${ink("M46 25 Q51 20 56 24 M74 25 Q69 20 64 24", "#83706d", 2)}${iris(52, 28.5, 3.4)}${iris(68, 28.5, 3.4)}${nostrils(35, "#1b1514", 2.2)}
      ${oval(60, 47, 7.5, 9, "#1e1212", "#83706d", 1.8)}${shape("M54.5 51 Q60 47 65.5 51 Q64 55.5 60 55.5 Q56 55.5 54.5 51 Z", "#e07a80")}${shape("M54.5 41.5 Q60 38 65.5 41.5 L64 44 H56 Z", "#fff")}
      ${ink("M45 60 l4 8 M60 64 v7 M75 60 l-4 8", c.shade, 1.9)}`))}`; },

  // ── Spider Monkey — all limbs and tail: swings below a branch, the prehensile tail hooked over it ──
  spidermonkey: (c) => { const pale = belly(c), dk = deepen(c.shade, 0.4); return `
    ${tail(fuse(c.line, c.body, [["M66 78 Q104 82 100 44 Q98 28 92 14", 6.5]]))}
    ${branch(14)}
    ${still(`${fuse(c.line, c.body, [["M92 18 Q84 4 80 16 Q79 22 83 24", 6]])}`)}
    ${body(`${fuse(c.line, c.body, [["M50 56 Q22 44 30 16", 6.5]])}${oval(30.5, 13, 5.5, 4.5, dk, c.line)}
      ${fuse(c.line, c.body, ["M58 50 C46 52 44 64 46 76 C48 86 54 90 60 90 C68 90 74 84 73 74 C72 62 70 52 58 50 Z", ["M52 84 Q24 74 24 104", 7], ["M66 84 Q92 86 84 107", 7], ["M68 58 Q94 62 90 84", 6.5]])}
      ${oval(59, 73, 8, 12, pale)}${oval(21, 106, 7, 4, dk, c.line)}${oval(87, 108, 7, 4, dk, c.line)}${fuse(c.line, dk, [["M90 86 L87 94", 3], ["M91 86 L94 94", 3]], 1.6)}`)}
    ${head(at(-3, 2, `${both(oval(43, 36, 4, 5.5, dk, c.line))}
      ${fuse(c.line, c.body, ["M60 18 C48 18 42 26 42 36 C42 47 50 54 60 54 C70 54 78 47 78 36 C78 26 72 18 60 18 Z", "M52 20 L57 11 L61 16 L67 12 L68 20 Z"])}
      ${shape("M60 28 C54 24 46 28 47 36 C48 42 50 44 52 48 Q60 55 68 48 C70 44 72 42 73 36 C74 28 66 24 60 28 Z", dk)}
      ${both(oval(53, 36, 5.5, 5.5, "#efc2ae"))}${ceye(53.5, 36, 3.3)}${ceye(66.5, 36, 3.3)}${oval(60, 46, 7.5, 5, "#efc2ae")}${nostrils(44, INK, 1.5)}${ink("M55.5 47.5 Q60 51 64.5 47.5", INK, 1.4)}`))}`; },

  // ── Proboscis Monkey — the great drooping nose over a grin, rust cap, pot belly, pale limbs ─────
  proboscismonkey: (c) => { const pale = tint(c.body, 0.6), skin = "#e6a587"; return `
    ${floorShadow(60, 107, 36)}
    ${tail(fuse(c.line, pale, [["M84 100 Q108 96 102 60", 7]]))}
    ${body(`${fuse(c.line, c.body, ["M60 50 C42 50 34 62 31 78 C28 98 40 107 60 107 C80 107 92 98 89 78 C86 62 78 50 60 50 Z"])}
      ${shape("M44 64 Q60 56 76 64 C84 80 80 102 60 102 C40 102 36 80 44 64 Z", pale)}${ink("M58 90 Q60 92 62 90", c.shade, 1.8)}
      ${both(`${fuse(c.line, pale, [["M37 98 Q24 88 21 103", 9.5]])}${oval(19, 105.5, 8, 4.5, skin, c.line)}${fuse(c.line, c.body, [["M42 64 Q28 74 32 86", 10.5]])}${fuse(c.line, pale, [["M32 86 Q36 92 43 90", 8]])}`)}`)}
    ${head(`${both(oval(38, 37, 5, 6.5, skin, c.line))}
      ${fuse(c.line, tint(c.body, 0.3), ["M60 13 C46 13 38 23 38 37 C36 48 40 58 50 62 L70 62 C80 58 84 48 82 37 C82 23 74 13 60 13 Z"])}
      ${shape("M60 13 C46 13 38 22 38 33 Q46 29 50 24 Q60 21 70 24 Q74 29 82 33 C82 22 74 13 60 13 Z", c.shade)}
      ${shape("M60 25 C48 22 43 28 44 38 C45 52 50 60 60 60 C70 60 75 52 76 38 C77 28 72 22 60 25 Z", skin)}
      ${ink("M47 30.5 Q51 27.5 56 30 M73 30.5 Q69 27.5 64 30", deepen(skin, 0.4), 1.8)}${ceye(51.5, 36, 3.5)}${ceye(68.5, 36, 3.5)}
      ${ink("M47 54 Q60 65 73 54", INK, 1.8)}
      ${shape("M56.5 34 C54 42 50 48 50 55 C50 64 55 67 60 67 C65 67 70 64 70 55 C70 48 66 42 63.5 34 Q60 31.5 56.5 34 Z", deepen(skin, 0), "#a05e46", 2)}${ink("M56 45 Q54 50 54 55", "#f6cdb8", 2.2)}${oval(57, 63.5, 1.5, 1.1, "#7a3f2c")}${oval(63, 63.5, 1.5, 1.1, "#7a3f2c")}`)}`; },

  // ── Slow Loris — creeps hand over hand along bamboo: tear-shaped eye patches, stripe down the back ──
  slowloris: (c) => { const pale = belly(c), dk = deepen(c.shade, 0.5); return `
    ${still(`${fuse("#4b6b2a", "#8fb454", [["M12 93 H108", 7]], 2)}${ink("M34 89 v8 M96 89 v8", "#4b6b2a", 2)}${ink("M40 91 h18 M100 91 h5", "#c3dc8e", 1.5)}`)}
    ${body(`${fuse(c.line, c.body, ["M52 44 C76 36 102 48 104 70 C105 84 92 88 78 86 C64 88 50 88 42 82 C34 70 38 50 52 44 Z", ["M92 76 Q98 86 92 93", 9.5], ["M50 74 Q46 84 52 93", 9.5]])}
      ${ink("M58 50 Q84 46 97 66", dk, 6)}${shape("M56 82 Q70 72 84 84 Q70 88 56 82 Z", pale)}
      ${ink("M78 84 Q78 68 94 70", c.line, 1.7)}
      ${ink("M88 95 v5 M92 96 v5 M96 95 v5 M48 95 v5 M52 96 v5 M56 95 v5", ROSY, 3.2)}
      ${fuse(c.line, c.body, [["M34 74 Q22 82 22 93", 9]])}${ink("M18 95 v5 M22 96 v5 M26 95 v5", ROSY, 3.2)}`)}
    ${head(at(-18, 12, `${both(`${oval(37, 24, 6, 6.5, c.body, c.line, 2.4)}${oval(37.5, 25, 3, 3.5, ROSY)}`)}
      ${fuse(c.line, c.body, ["M60 14 C43 14 33 26 33 40 C33 54 46 62 60 62 C74 62 87 54 87 40 C87 26 77 14 60 14 Z"])}
      ${both(shape("M50 20 C52 24 58 30 57 42 C56 53 38 56 37 44 C36 36 46 28 50 20 Z", dk))}
      ${shape("M60 26 C62 36 62 40 68 48 Q70 58 60 59 Q50 58 52 48 C58 40 58 36 60 26 Z", pale)}
      ${goggle(47, 41, 8, AMBER, INK)}${goggle(73, 41, 8, AMBER, INK)}${shape("M56.5 49 Q60 47 63.5 49 L60 53 Z", INK)}${ink("M55.5 55 Q60 58 64.5 55", INK, 1.4)}`))}`; },

  // ── Galago — caught in mid-leap: spring-loaded hind legs trailing, hands out, brush tail streaming ──
  galago: (c) => { const pale = belly(c); return `
    ${floorShadow(58, 109, 22)}
    ${tail(fuse(c.line, c.shade, [["M40 74 Q24 66 22 46", 6], ["M22 48 Q18 34 24 20", 12]]))}
    ${body(`${fuse(c.line, c.body, [["M46 78 Q58 96 36 90 Q24 88 14 98", 6.5]])}
      ${fuse(c.line, c.body, ["M36 78 C34 64 52 48 70 50 C82 52 84 66 74 74 C62 84 40 92 36 78 Z", ["M46 80 Q66 92 48 98 Q38 100 28 107", 7], ["M76 62 Q94 62 104 50", 6], ["M72 68 Q88 78 102 74", 6]])}
      ${shape("M50 80 C60 80 74 72 78 60 Q82 74 68 78 Q58 84 50 80 Z", pale)}${ink("M42 68 Q56 66 58 82", c.line, 1.7)}
      ${ink("M104 50 l6 -5 M104 50 l7 0 M102 74 l7 -3 M102 74 l7 2 M27 107 l-7 -1 M27 107 l-5 3 M14 98 l-6 0 M14 98 l-4 4", c.line, 3)}`)}
    ${head(at(12, -2, `${both(`${shape("M44 32 C38 12 22 10 22 26 C22 40 34 46 44 44 Z", c.body, c.line, 2.4)}${shape("M41 32 C36 19 27 18 27 27 C28 36 35 41 41 40 Z", ROSY)}${ink("M29 25 L36 31 M29 31 L36 36", deepen(ROSY, 0.2), 1.3)}`)}
      ${fuse(c.line, c.body, ["M60 18 C47 18 39 28 39 40 C39 50 48 56 54 60 Q60 64 66 60 C72 56 81 50 81 40 C81 28 73 18 60 18 Z"])}
      ${shape("M60 24 Q63 38 67 48 Q68 58 60 60 Q52 58 53 48 Q57 38 60 24 Z", pale)}
      ${goggle(49.5, 39, 8.5, AMBER, c.line)}${goggle(70.5, 39, 8.5, AMBER, c.line)}${shape("M56.5 50 Q60 48 63.5 50 L60 54 Z", INK)}${ink("M56 56 Q60 58.5 64 56", INK, 1.3)}`, 0.9))}`; },

  // ── Gelada — bleeding-heart chest between the folds of a great silky cape, deep-set pale eyelids ──
  gelada: (c) => { const skin = DARK; return `
    ${floorShadow(60, 107, 37)}
    ${tail(fuse(c.line, c.body, [["M86 98 Q104 100 105 84", 6]]) + pom(105, 78, 7, c.shade, c.line, 8, 2.2))}
    ${body(`${fuse(c.line, c.body, ["M60 44 C42 44 34 58 31 72 L22 98 L31 95 L33 106 L42 101 L50 107 H70 L78 101 L87 106 L89 95 L98 98 L89 72 C86 58 78 44 60 44 Z"])}
      ${ink("M38 68 Q32 80 31 92 M44 72 Q38 84 40 98 M82 68 Q88 80 89 92 M76 72 Q82 84 80 98", c.shade, 2.2)}
      ${shape("M60 71 C54 62 44 64 46 73 C47 79 54 80 54 84 C54 88 47 90 49 96 C52 102 57 99 60 95 C63 99 68 102 71 96 C73 90 66 88 66 84 C66 80 73 79 74 73 C76 64 66 62 60 71 Z", RED, "#f4d9cf", 2)}
      ${both(oval(46, 105, 10, 4.5, skin, c.line))}`)}
    ${head(`${fuse(c.line, c.body, ["M60 10 C44 10 34 20 32 34 L25 44 L31 46 L25 57 L33 57 L32 67 L41 63 L46 70 L52 64 H68 L74 70 L79 63 L88 67 L87 57 L95 57 L89 46 L95 44 L88 34 C86 20 76 10 60 10 Z"])}
      ${ink("M44 20 Q36 32 36 46 M50 16 Q44 20 42 26 M76 20 Q84 32 84 46 M70 16 Q76 20 78 26 M60 14 v6", c.shade, 2.2)}
      ${shape("M60 24 C50 20 43 27 44 36 L48 50 Q51 61 60 61 Q69 61 72 50 L76 36 C77 27 70 20 60 24 Z", skin, c.line, 1.8)}
      ${both(shape("M46 31 Q52 25.5 57 32 Q52 34.5 46 33.5 Z", "#ecc3b4"))}${iris(52, 36, 3.6)}${iris(68, 36, 3.6)}
      ${shape("M55 45 Q60 41 65 45 L68 53 Q60 60 52 53 Z", "#5c4c50")}${nostrils(46.5, "#120e10", 2.2)}${ink("M53 53.5 Q60 58.5 67 53.5", "#efc9bd", 1.6)}`)}`; },

  // ── Colobus — sits high on a bough, white shoulder plumes, long straight tail ending in a white brush ──
  colobus: (c) => { const wht = "#fbf6ee"; return `
    ${tail(`${fuse(c.line, c.body, [["M72 74 Q80 84 78 98", 5.5]])}${fuse(c.line, wht, ["M75 90 L81 90 Q88 102 84 111 L79 107 L74 111 Q70 100 75 90 Z"])}`)}
    ${branch(82)}
    ${body(`${fuse(c.line, c.body, ["M58 40 C42 42 36 56 36 66 C36 78 46 81 58 81 C72 81 82 78 81 66 C80 54 72 40 58 40 Z", ["M44 74 Q32 78 33 92", 8], ["M70 74 Q80 78 78 88", 8]])}
      ${shape("M46 44 L28 58 L32 61 L22 72 L28 73 L21 86 L30 83 L31 92 L42 78 Q50 64 52 48 Z", wht, c.line, 2.2)}${shape("M70 44 L88 58 L84 61 L94 72 L88 73 L95 86 L86 83 L85 92 L74 78 Q66 64 64 48 Z", wht, c.line, 2.2)}
      ${ink("M42 56 Q36 66 32 76 M46 58 Q42 68 38 78 M74 56 Q80 66 84 76 M70 58 Q74 68 78 78", "#cfc7b8", 1.7)}
      ${fuse(c.line, c.body, [["M52 58 L52 78", 7.5]])}${fuse(c.line, c.body, [["M65 58 L65 78", 7.5]])}${oval(51, 81, 6, 4, DARK, c.line)}${oval(66, 81, 6, 4, DARK, c.line)}`)}
    ${head(at(-2, -4, `${fuse(c.line, wht, ["M60 22 C46 20 40 26 40 36 L33 42 L39 45 L35 53 L43 52 L45 60 L52 56 L60 62 L68 56 L75 60 L77 52 L85 53 L81 45 L87 42 L80 36 C80 26 74 20 60 22 Z"])}
      ${fuse(c.line, c.body, ["M41 32 C40 20 48 13 60 13 C72 13 80 20 79 32 Q70 24 60 25 Q50 24 41 32 Z"])}
      ${shape("M60 26 C51 23 45 29 46 37 C47 46 52 54 60 54 C68 54 73 46 74 37 C75 29 69 23 60 26 Z", DARK)}
      ${iris(53.5, 36, 3.7)}${iris(66.5, 36, 3.7)}${nostrils(43, "#a09296", 1.7)}${ink("M54.5 47.5 Q60 51.5 65.5 47.5", "#d8cbcd", 1.5)}`))}`; },

  // ── Langur — slim temple monkey on all fours, black face in a pale halo, tail arched over its back ──
  langur: (c) => { const pale = tint(c.body, 0.7); return `
    ${floorShadow(58, 107, 36)}${mirror(`
    ${tail(fuse(c.line, c.body, [["M30 66 Q8 56 14 32 Q22 10 44 20 Q52 26 48 34", 5.5]]))}
    ${body(`${fuse(c.line, c.shade, [["M42 74 Q36 90 42 104", 6.5], ["M80 70 Q84 88 81 104", 6.5]])}
      ${fuse(c.line, c.body, ["M26 70 C26 57 38 54 54 57 C66 59 72 48 82 50 C92 54 92 72 83 78 C70 82 58 77 46 79 C32 84 26 80 26 70 Z", ["M34 74 Q22 90 32 104", 8], ["M76 72 Q74 90 72 104", 7.5]])}
      ${shape("M48 78 Q60 72 74 78 Q60 82 48 78 Z", pale)}${ink("M42 64 Q50 74 41 82", c.line, 1.7)}
      ${oval(35, 106, 7.5, 3.5, DARK, c.line)}${oval(45, 105, 6, 3, DARK, c.line, 1.6)}${oval(75, 106, 7.5, 3.5, DARK, c.line)}${oval(84, 105, 6, 3, DARK, c.line, 1.6)}`)}
    ${head(at(22, 0, `${both(oval(42, 36, 5, 6, DARK, c.line))}
      ${fuse(c.line, pale, ["M60 13 L65 17 L72 15 L74 21 L81 23 L80 30 L84 36 L79 41 L80 49 L73 50 L69 57 L60 55 L51 57 L47 50 L40 49 L41 41 L36 36 L40 30 L39 23 L46 21 L48 15 L55 17 Z"])}
      ${shape("M60 27 C52 23 45 28 46 36 C47 46 52 53 60 53 C68 53 73 46 74 36 C75 28 68 23 60 27 Z", DARK)}${ink("M48 25 l3 3 M54 21 l2 4 M66 21 l-2 4 M72 25 l-3 3", c.shade, 1.8)}
      ${iris(53.5, 36, 3.6)}${iris(66.5, 36, 3.6)}${nostrils(43, "#a09296", 1.7)}${ink("M54.5 47 Q60 51 65.5 47", "#d8cbcd", 1.5)}`))}`)}`; },

  // ── Bonobo — slim ape waving hello: hair parted down the middle, dark face, pink lips ───────────
  bonobo: (c) => { const skin = DARK, pale = "#5c4d52"; return `
    ${floorShadow(60, 107, 31)}
    ${body(`${fuse(c.line, c.body, ["M60 52 C46 52 38 64 37 80 C36 98 46 107 60 107 C74 107 84 98 83 80 C82 64 74 52 60 52 Z", ["M76 64 Q98 62 97 40", 10]])}
      ${oval(97, 32, 6, 7, skin, c.line)}${fuse(c.line, skin, [["M92 27 L90 21", 2.6], ["M96 25 L96 18", 2.6], ["M100 26 L102 20", 2.6], ["M103 32 L107 30", 2.6]], 1.4)}
      ${oval(60, 82, 12, 15, tint(c.body, 0.3))}${ink("M38 94 Q46 84 52 99 M82 94 Q74 84 68 99", c.line, 1.8)}
      ${fuse(c.line, c.body, [["M44 65 Q32 84 48 95", 9.5]])}${oval(50, 97, 6.5, 4.5, skin, c.line)}${both(oval(45, 105.5, 9.5, 4.5, skin, c.line))}`)}
    ${head(`${both(`${oval(37, 37, 6, 7.5, skin, c.line)}${oval(37, 37.5, 2.8, 4, pale)}`)}
      ${fuse(c.line, c.body, ["M60 14 C46 10 38 20 38 34 L31 48 L37 48 L35 57 L44 54 C50 62 70 62 76 54 L85 57 L83 48 L89 48 L82 34 C82 20 74 10 60 14 Z"])}
      ${ink("M60 14 V23 M56 18 Q46 20 42 30 M64 18 Q74 20 78 30", c.line, 1.7)}
      ${shape("M60 23 C50 20 43 27 44 37 C44 51 51 58 60 58 C69 58 76 51 76 37 C77 27 70 20 60 23 Z", skin)}${oval(60, 48.5, 11, 7.5, pale)}
      ${ink("M47 30.5 Q52 27 57 31 M73 30.5 Q68 27 63 31", "#7d6b70", 2)}${iris(52, 36, 3.7)}${iris(68, 36, 3.7)}${nostrils(44, "#171114")}
      ${shape("M52 49 Q60 52 68 49 Q66 56 60 56 Q54 56 52 49 Z", ROSY)}${ink("M52 49 Q60 54.5 68 49", "#8e4648", 1.5)}`)}`; },

  // ── Silverback — walks on its knuckles, towering shoulders and crest, silver saddle on the back ──
  silverback: (c) => { const silver = tint(c.body, 0.6), skin = DARK; return `
    ${floorShadow(58, 107, 44)}
    ${body(`${fuse(c.line, c.shade, [["M46 82 Q42 94 46 102", 12], ["M94 64 Q104 84 100 101", 13]])}
      ${fuse(c.line, c.body, ["M16 82 C14 64 28 50 44 42 C58 26 86 24 98 42 C106 58 100 80 86 86 C70 90 56 84 44 90 C28 96 18 94 16 82 Z", ["M27 84 Q22 94 27 101", 14], ["M74 66 Q64 84 70 100", 16]])}
      ${shape("M19 74 C22 62 34 52 46 45 L53 50 L52 57 L58 62 L51 66 L52 74 L44 73 L40 81 L34 76 L28 82 L25 75 Z", silver)}
      ${ink("M30 90 Q40 88 40 80 M64 54 Q58 68 63 80", c.line, 1.8)}
      ${oval(30, 105, 11, 4.5, skin, c.line)}${oval(50, 104, 8, 4, skin, c.line)}${oval(72, 104, 10, 5.5, skin, c.line)}${oval(101, 104, 8, 5, skin, c.line)}${ink("M67 105 v3 M72 105 v4 M77 105 v3 M99 105 v3 M103 105 v3", c.line, 1.3)}`)}
    ${head(at(21, 8, `${both(oval(39, 37, 4, 5.5, skin, c.line))}
      ${fuse(c.line, c.body, ["M60 5 C50 5 45 14 41 25 C36 38 40 56 52 62 L68 62 C80 56 84 38 79 25 C75 14 70 5 60 5 Z"])}${ink("M52 14 Q56 10 60 10", tint(c.body, 0.3), 2)}
      ${shape("M60 24 C50 19 42 26 43 35 C44 40 46 42 46 47 C47 56 53 60 60 60 C67 60 73 56 74 47 C74 42 76 40 77 35 C78 26 70 19 60 24 Z", skin)}${oval(60, 51, 11, 7.5, "#574a50")}
      ${ink("M45.5 30 Q53 24.5 60 29.5 Q67 24.5 74.5 30", "#7a6a70", 3)}${iris(52.5, 35.5, 3.5)}${iris(67.5, 35.5, 3.5)}
      ${shape("M53 45 Q54 41 60 42.5 Q66 41 67 45 Q65 48 60 47 Q55 48 53 45 Z", "#1c1619")}${ink("M52 53 Q60 57.5 68 53", "#cdb9bd", 1.7)}`))}`; },

  // ── Bushbaby — perched on a twig at night, round radar ears, a berry in its hands, fluffy tail ───
  bushbaby: (c) => { const pale = belly(c); return `
    ${tail(fuse(c.line, c.shade, [["M72 80 Q92 80 90 94", 6], ["M90 92 Q90 100 84 103", 11]]))}
    ${branch(88)}
    ${body(`${fuse(c.line, c.body, ["M60 52 C46 52 38 64 38 74 C38 84 46 88 60 88 C74 88 82 84 82 74 C82 64 74 52 60 52 Z"])}
      ${oval(60, 74, 12, 12, pale)}${both(`${ink("M40 82 Q46 70 53 85", c.line, 1.8)}${fuse(c.line, c.body, [["M45 63 Q40 74 54 75", 6.5]])}${ink("M42 88 v5 M46.5 89 v5 M51 88 v5", ROSY, 3.2)}`)}
      ${oval(60, 74, 6, 6, "#c43f4e", "#7a1f2b")}${ink("M60 68 q1 -3 4 -3", "#5c8a3a", 2)}${oval(58, 72, 1.5, 1.5, "#fff")}${both(oval(54.5, 76, 3, 2.5, ROSY, c.line, 1.3))}`)}
    ${head(`${both(`${oval(33, 25, 13, 13.5, c.body, c.line, 2.4)}${oval(33.5, 26, 8.5, 9, ROSY)}${ink("M28 22 Q32 24 36 30 M27 28 Q31 29 34 33", deepen(ROSY, 0.1), 1.3)}`)}
      ${fuse(c.line, c.body, ["M60 15 C44 15 35 27 35 39 C35 52 47 59 60 59 C73 59 85 52 85 39 C85 27 76 15 60 15 Z"])}
      ${shape("M60 21 Q63 34 68 44 Q71 56 60 57 Q49 56 52 44 Q57 34 60 21 Z", pale)}${both(oval(47.5, 39, 11, 11, deepen(c.shade, 0.2)))}
      ${goggle(47.5, 39, 9.5, AMBER, INK)}${goggle(72.5, 39, 9.5, AMBER, INK)}${shape("M56.5 48 Q60 46 63.5 48 L60 52 Z", INK)}${ink("M55 53.5 Q60 57 65 53.5", INK, 1.4)}`)}`; },
};

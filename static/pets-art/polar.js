// pets-art/polar.js — BESPOKE hand-drawn SVG art for POLAR & ARCTIC animals (NADO Pets).
// Each entry is an original drawing of ONE species in its own pose; the kit below only saves repeated markup.
// Contract: inner markup of <svg viewBox="0 0 120 120">, all paint within x,y 6..114.
// Coat comes from `c`: c.body (fill), c.shade (accent), c.line (outline). Fixed colours only for true markings: horn,
// bills, the black tips and caps, white winter fur and plumage.
import { mirror, tint, deepen, belly, floorShadow, eyeInk, ceye, pom, lum, INK } from "../pets-draw.js";

const HORN = "#e2c79c"; // horn and antler
const BONE = "#7d6242"; // outline and grooves of horn
const HOOF = "#4a4140"; // hooves
const WHT  = "#fbf8f2"; // white fur and plumage
const GREY = "#c9ccd2"; // strands and shadow on white
const JET  = "#2c2a30"; // black tips, bills, bare black skin
const REDB = "#de4b42"; // tern's bill, ptarmigan's comb, reindeer's harness
const GOLD = "#f0b93a"; // egret's feet, bunting's bill
const PINK = "#eda2a0"; // tongue, inner ear
const ICE  = "#d7eaf4"; // floe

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
// an eye that shows on any coat: glossy black on a pale one, with a coloured iris on a dark one
const look = (c, x, y, r) => lum(c.body) < 0.36 ? iris(x, y, r) : ceye(x, y, r);

export const ART_POLAR = {
  // ── Polar Bear — ambling in profile: long neck, small flat head, Roman nose, high rump, huge paws ──
  polarbear: (c) => { const pale = belly(c); return `
    ${floorShadow(56, 107, 44)}
    ${tail(fuse(c.line, c.body, [["M18 60 L12 64", 7]]))}
    ${body(`${fuse(c.line, c.shade, [["M42 80 Q36 92 44 101", 13], ["M78 76 Q86 90 84 101", 13]])}
      ${fuse(c.line, c.body, ["M14 74 C10 54 26 40 46 43 C58 44 66 44 74 38 L92 48 C90 60 92 74 82 84 C68 90 52 86 42 88 C26 94 16 88 14 74 Z", ["M27 82 Q20 92 25 100", 16], ["M72 74 Q68 88 68 100", 15.5]])}
      ${shape("M44 86 Q58 78 62 84 Q54 89 44 86 Z", pale)}${ink("M40 58 Q50 74 38 90 M66 54 Q58 66 62 80", c.shade, 2.2)}
      ${fuse(c.line, c.body, [["M24 102 H33", 9], ["M68 102 H77", 9]])}${ink("M31 102 v3.5 M35 102 v3 M75 102 v3.5 M79 102 v3", c.line, 1.5)}${ink("M46 104 h4 M87 104 h3", c.line, 1.6)}`)}
    ${head(`${oval(74, 21, 5, 5, c.body, c.line, 2.2)}
      ${fuse(c.line, c.body, ["M64 44 C62 30 68 18 80 17 C90 16 94 22 98 27 C104 29 111 32 111 38 C111 45 104 46 98 46 C93 50 88 54 82 60 C74 60 66 54 64 44 Z"])}
      ${oval(83, 19, 4.8, 5, c.body, c.line, 2.2)}${oval(83, 20, 2.2, 2.6, c.shade)}${shape("M97 31 Q109 32 109 38 Q108 44 98 44 Q92 38 97 31 Z", pale)}
      ${shape("M105 31 Q113 31 111.5 36.5 Q108 38 105 35 Z", INK)}${ink("M108 39 Q104 43 97 41.5", INK, 1.7)}${look(c, 93, 29, 3.2)}${ink("M70 46 Q72 52 78 56", c.shade, 2)}`)}`; },

  // ── Musk Ox — shaggy skirt to the ankles, shoulder hump, horn boss parted and hooked down then up ──
  muskox: (c) => { const dk = deepen(c.shade, 0.2); return `
    ${floorShadow(56, 107, 42)}
    ${body(`${fuse(c.line, tint(c.body, 0.5), [["M28 88 V101", 9], ["M42 88 V102", 9], ["M72 88 V102", 9], ["M86 88 V101", 9]])}${ink("M26 104 h5 M40 105 h5 M70 105 h5 M84 104 h5", HOOF, 5)}
      ${fuse(c.line, c.body, ["M12 72 C10 48 26 38 44 37 C54 26 76 22 88 36 C100 46 100 66 97 82 L93 95 L87 88 L82 98 L75 90 L69 99 L62 91 L55 99 L48 91 L41 99 L34 90 L27 97 L22 88 L15 93 Q11 82 12 72 Z"])}
      ${shape("M28 42 Q44 34 56 40 Q52 54 40 56 Q28 54 28 42 Z", tint(c.body, 0.4))}
      ${ink("M22 58 Q18 70 21 82 M33 64 Q29 76 33 86 M45 64 Q42 78 47 88 M57 58 Q54 74 59 88", c.shade, 2.4)}`)}
    ${head(at(18, 14, `${both(shape("M40 36 L28 40 L30 46 L42 44 Z", dk, c.line, 2))}
      ${fuse(c.line, dk, ["M60 18 C46 18 40 28 42 40 C43 48 47 52 48 60 L44 70 L52 68 L55 78 L60 72 L65 78 L68 68 L76 70 L72 60 C73 52 77 48 78 40 C80 28 74 18 60 18 Z"])}
      ${oval(60, 56, 11.5, 9, tint(c.body, 0.5))}${look(c, 50.5, 41, 3.6)}${look(c, 69.5, 41, 3.6)}${nostrils(53, INK, 4)}${ink("M53 59 Q60 64 67 59", INK, 1.7)}
      ${both(shape("M58.5 20 C48 16 38 20 35 30 C33 40 30 46 23 43 C19 41 18 36 19 31 C14 38 15 49 24 52 C36 55 42 44 43 36 C45 31 52 31 58.5 31 Z", HORN, BONE, 2))}${ink("M50 21 v6 M54.5 21 v7 M70 21 v6 M65.5 21 v7", BONE, 1.3)}`, 0.9))}`; },

  // ── Caribou — bull trotting in profile, antlers swept back then forward, brow shovel, white mane ──
  caribou: (c) => { return `
    ${floorShadow(54, 108, 36)}
    ${tail(shape("M16 58 Q8 58 9 68 Q15 70 20 64 Z", WHT, c.line, 2))}
    ${body(`${fuse(c.line, c.shade, [["M30 74 Q36 84 30 92 L32 102", 5.5], ["M66 76 L74 88 L68 98", 5.5]])}
      ${fuse(c.line, c.body, ["M14 66 C14 52 30 50 46 53 C58 54 64 46 72 38 L88 46 C86 60 84 72 74 78 C60 82 44 76 32 78 C20 82 14 76 14 66 Z", ["M24 74 Q16 86 21 92 L18 102", 6.5], ["M62 74 Q58 88 60 102", 6.5]])}
      ${ink("M17 105 h3 M31 105 h3 M59 105 h3 M66 101 l3 1", HOOF, 5)}${shape("M34 77 Q48 70 62 78 Q50 81 34 77 Z", WHT)}
      ${shape("M70 40 L88 48 L86 58 L81 57 L82 67 L76 64 L74 73 L68 66 L63 70 L62 58 Q66 48 70 40 Z", WHT, c.line, 2)}${ink("M72 50 L69 58 M78 50 L76 58", GREY, 1.7)}${ink("M32 60 Q40 68 32 78", c.line, 1.7)}`)}
    ${head(`${fuse(BONE, HORN, [["M80 30 Q60 34 58 20 Q58 12 68 9", 3.6], ["M59 24 L50 20", 3], ["M58 17 L50 11", 3], ["M64 11 L60 8.5", 3]], 1.7)}
      ${fuse(BONE, HORN, [["M84 30 Q74 26 76 16 Q78 10 86 9", 3.6], ["M76 18 L70 14", 3], ["M80 11 L78 8.5", 3], ["M86 9 L92 13", 3], ["M86 9 L93 8.5", 3]], 1.7)}${fuse(BONE, HORN, ["M86 31 Q88 21 98 19 Q105 21 104 25 L99 25 L101 29 L95 28 L91 32 Z"], 1.7)}
      ${shape("M76 36 Q64 32 62 40 Q70 46 78 42 Z", c.body, c.line, 2)}
      ${fuse(c.line, c.body, ["M74 38 C76 28 90 27 96 34 C102 40 111 42 111 49 C111 56 104 57 98 55 C92 54 84 56 78 50 C74 46 73 42 74 38 Z"])}
      ${shape("M104 43 Q111 44 110 50 Q108 56 100 54 Q99 46 104 43 Z", WHT)}${oval(107.5, 46.5, 2.5, 2.2, INK)}${ink("M107 52 Q103 54 98 51", INK, 1.5)}${look(c, 89, 39, 3.3)}`)}`; },

  // ── Reindeer — herder's favourite, facing you: velvet antlers, leaf ears, red harness with a bell ──
  reindeer: (c) => { const pale = belly(c); return `
    ${floorShadow(60, 108, 27)}
    ${tail(shape("M78 74 Q90 70 90 80 Q84 84 78 82 Z", WHT, c.line, 2))}
    ${body(`${fuse(c.line, c.shade, [["M42 82 L38 100", 7], ["M78 82 L82 100", 7]])}${ink("M37 104 h3 M80 104 h3", HOOF, 6)}
      ${fuse(c.line, c.body, ["M60 50 C46 52 38 64 38 76 C38 88 48 92 60 92 C72 92 82 88 82 76 C82 64 74 52 60 50 Z", ["M51 84 L50 101", 8], ["M69 84 L70 101", 8]])}${ink("M48.5 105.5 h4 M67.5 105.5 h4", HOOF, 6)}
      ${shape("M48 58 L46 72 L51 71 L52 82 L57 78 L60 88 L63 78 L68 82 L69 71 L74 72 L72 58 Z", pale)}
      ${ink("M42 64 Q60 82 78 64", c.line, 6.5)}${ink("M42 64 Q60 82 78 64", REDB, 4)}${oval(60, 76, 5, 5, GOLD, BONE, 1.8)}${ink("M57 77 h6", BONE, 1.4)}`)}
    ${head(`${both(`${fuse(BONE, HORN, [["M51 26 Q46 20 36 20 Q24 18 24 8.5", 4], ["M40 20 Q36 14 38 9", 3.5], ["M29 17 Q20 18 15 13", 3.5], ["M50 24 Q50 16 54 12", 3.5]], 1.8)}${shape("M44 32 C34 24 24 28 25 35 C30 42 40 42 45 39 Z", c.body, c.line, 2.2)}${shape("M41 34 Q33 29 29 34 Q34 38 41 37 Z", PINK)}`)}
      ${fuse(c.line, c.body, ["M60 23 C48 23 42 31 44 41 C45 47 48 50 49 55 C50 63 54 67 60 67 C66 67 70 63 71 55 C72 50 75 47 76 41 C78 31 72 23 60 23 Z"])}${shape("M54 24 L57 32 L60 28 L63 32 L66 24 Q60 21 54 24 Z", c.shade)}
      ${shape("M60 47 C53 47 50 52 51 57 C52 63 55 65 60 65 C65 65 68 63 69 57 C70 52 67 47 60 47 Z", pale)}${oval(60, 52, 5.5, 4, INK)}${oval(58, 50.7, 1.6, 1, "#7c7a80")}${ink("M60 56 V58.5 M55 58.5 Q57.5 61.5 60 58.5 Q62.5 61.5 65 58.5", INK, 1.5)}
      ${look(c, 51.5, 40, 3.8)}${look(c, 68.5, 40, 3.8)}`)}`; },

  // ── Wolverine — low bruiser in profile: pale stripe sweeping flank to tail, dark mask, big claws ──
  wolverine: (c) => { const dk = deepen(c.shade, 0.4), pale = tint(c.body, 0.6); return `
    ${floorShadow(58, 107, 44)}
    ${tail(`${fuse(c.line, c.body, ["M30 66 C18 66 8 56 9 42 L14 46 L15 36 L21 43 L26 36 L28 46 C32 54 36 58 40 62 Z"])}${ink("M16 50 Q20 58 28 61", pale, 3)}`)}
    ${body(`${fuse(c.line, dk, [["M44 82 Q42 92 50 101", 11], ["M82 80 Q92 90 92 101", 11]])}
      ${fuse(c.line, c.body, ["M20 76 C18 60 32 50 48 48 C60 46 76 46 86 54 C96 62 94 78 84 86 C72 92 58 86 46 90 C30 94 22 88 20 76 Z", ["M31 84 Q22 94 29 101", 13], ["M74 82 Q70 92 73 101", 13]])}
      ${shape("M24 66 C36 54 54 58 74 68 L70 72 L73 78 L64 76 L61 82 L54 76 L48 81 L42 74 L34 77 L33 71 L26 73 Z", pale)}
      ${fuse(c.line, dk, [["M29 102 H37", 7.5], ["M73 102 H81", 7.5]])}${ink("M35 104 l2 3 M39 104 l2.5 2.5 M42 102 l3 2 M79 104 l2 3 M83 104 l2.5 2.5 M86 102 l3 2 M52 103 l3 2.5 M95 103 l3 2.5", HORN, 2)}`)}
    ${head(at(20, 11, `${both(`${oval(40, 25, 7, 7, c.body, c.line, 2.2)}${oval(40.5, 26, 3.5, 3.5, dk)}`)}
      ${fuse(c.line, c.body, ["M60 16 C46 16 36 24 35 37 L29 43 L36 46 L34 53 L42 53 C46 62 52 66 60 66 C68 66 74 62 78 53 L86 53 L84 46 L91 43 L85 37 C84 24 74 16 60 16 Z"])}
      ${shape("M60 24 C52 22 42 25 38 36 Q46 30 52 32 L60 38 L68 32 Q74 30 82 36 C78 25 68 22 60 24 Z", pale)}
      ${shape("M60 38 L52 33 C44 31 41 38 45 45 C48 52 50 63 60 63 C70 63 72 52 75 45 C79 38 76 31 68 33 Z", dk)}
      ${iris(51, 41, 3.8)}${iris(69, 41, 3.8)}${oval(60, 55, 8, 6, tint(dk, 0.2))}${shape("M54.5 48.5 Q60 46 65.5 48.5 Q64 54 60 54 Q56 54 54.5 48.5 Z", INK)}${ink("M54 57 Q60 61 66 57", WHT, 1.6)}`, 0.9))}`; },

  // ── Ermine — bolt upright in winter dress, ribbon of a body, tail dipped in ink ─────────────────
  ermine: (c) => { const pale = belly(c); return `
    ${floorShadow(58, 107, 28)}
    ${tail(`${fuse(c.line, c.body, [["M66 100 Q94 106 92 82 Q90 72 96 64", 7]])}${fuse(c.line, JET, ["M91 73 C85 62 92 52 102 46 C106 58 104 70 98 75 Q94 77 91 73 Z"])}`)}
    ${body(`${fuse(c.line, c.body, ["M50 36 C48 52 44 62 40 76 C34 96 42 106 58 106 C74 106 80 96 75 80 C70 64 72 52 70 36 Z"])}
      ${shape("M54 46 C53 60 48 72 48 86 C48 98 52 102 58 102 C66 102 69 94 66 82 C63 68 65 58 65 46 Z", pale)}${ink("M71 78 Q62 88 68 101", c.line, 1.8)}
      ${fuse(c.line, c.body, [["M50 58 Q46 66 54 71", 6]])}${fuse(c.line, c.body, [["M70 58 Q74 66 65 71", 6]])}${oval(48, 105, 9, 4, c.body, c.line)}${oval(68, 105, 9, 4, c.body, c.line)}${ink("M44 105 v2 M48 105.5 v2 M65 105.5 v2 M69 105 v2", c.line, 1.3)}`)}
    ${head(`${both(`${oval(44, 19, 7.5, 7.5, c.body, c.line, 2.3)}${oval(44.5, 20, 4, 4, PINK)}`)}
      ${fuse(c.line, c.body, ["M60 11 C48 11 40 20 40 31 C40 42 48 50 60 50 C72 50 80 42 80 31 C80 20 72 11 60 11 Z"])}
      ${shape("M60 34 Q51 33 47 40 Q52 48 60 48 Q68 48 73 40 Q69 33 60 34 Z", pale)}${look(c, 50.5, 29, 4.2)}${look(c, 69.5, 29, 4.2)}
      ${shape("M56.5 35 Q60 33 63.5 35 L60 39 Z", INK)}${ink("M60 39 V41 M55 41.5 Q57.5 44.5 60 41 Q62.5 44.5 65 41.5", INK, 1.4)}${ink("M47 38 l-8 -1 M47 41 l-8 2 M73 38 l8 -1 M73 41 l8 2", c.line, 1.1)}`)}`; },

  // ── Snow Fox — curled against the wind, great brush wrapped round the paws, ears short and round ──
  snowfox: (c) => { const pale = belly(c); return `
    ${floorShadow(60, 105, 46)}
    ${body(`${fuse(c.line, c.body, ["M52 54 C76 44 106 56 107 80 C107 98 92 104 72 104 H36 C22 104 16 92 22 80 C28 66 38 58 52 54 Z"])}${ink("M82 60 Q100 68 98 86 M84 74 Q76 84 86 96", c.shade, 2.4)}
      ${oval(33, 98, 9, 5.5, c.body, c.line)}`)}
    ${tail(`${fuse(c.line, c.body, ["M105 72 C112 98 92 107 66 107 C54 107 44 103 38 97 L44 95 L39 89 L47 89 L46 82 L55 86 C74 91 94 90 105 72 Z"])}${shape("M38 97 L44 95 L39 89 L47 89 L46 82 L55 86 Q62 88 66 88 L62 93 L68 96 L60 99 L62 105 Q48 104 38 97 Z", pale)}${ink("M96 88 Q88 98 74 99", c.shade, 2.2)}`)}
    ${head(at(-16, 14, `${both(`${shape("M39 34 C34 18 38 9 45 10 C53 11 57 20 56 26 Z", c.body, c.line, 2.4)}${shape("M43 28 C40 19 42 15 45 15 C49 16 51 20 51 24 Z", PINK)}`)}
      ${fuse(c.line, c.body, ["M60 18 C46 18 38 26 36 38 L27 46 L34 49 L30 57 L40 57 C46 64 52 69 60 69 C68 69 74 64 80 57 L90 57 L86 49 L93 46 L84 38 C82 26 74 18 60 18 Z"])}
      ${shape("M60 46 C52 38 42 42 35 49 L33 55 L41 55 Q50 67 60 67 Q70 67 79 55 L87 55 L85 49 C78 42 68 38 60 46 Z", pale)}${look(c, 49.5, 41, 4)}${look(c, 70.5, 41, 4)}
      ${shape("M55.5 52 Q60 49.5 64.5 52 L60 57 Z", INK)}${ink("M60 57 V59 M54 59 Q57 63 60 59 Q63 63 66 59", INK, 1.5)}`))}`; },

  // ── Malamute — sled dog sitting tall: white mask with dark widow's peak, plume tail over the back ──
  malamute: (c) => { const wht = tint(c.body, 0.8); return `
    ${floorShadow(58, 107, 36)}
    ${tail(`${fuse(c.line, c.body, ["M74 94 C92 100 104 86 102 70 C101 58 92 50 80 53 L85 58 L77 61 L84 66 L78 72 L85 75 Q84 84 72 84 Z"])}${shape("M80 53 L85 58 L77 61 L84 66 L78 72 L85 75 Q92 66 88 55 Q84 52 80 53 Z", wht)}`)}
    ${body(`${fuse(c.line, c.body, ["M54 50 C36 54 28 72 28 90 C28 102 36 107 54 107 C72 107 84 102 82 88 C80 70 72 54 54 50 Z"])}
      ${shape("M38 60 L36 74 L41 73 L42 86 L48 82 L54 94 L60 82 L66 86 L67 73 L72 74 L70 60 Z", wht)}${ink("M32 90 Q40 82 42 98 M78 90 Q70 82 68 98", c.line, 1.8)}
      ${fuse(c.line, wht, [["M46 82 V102", 10], ["M63 82 V102", 10]])}${oval(33, 104, 8, 4.5, wht, c.line)}${oval(76, 104, 8, 4.5, wht, c.line)}${ink("M44 104 v3 M48 104 v3 M61 104 v3 M65 104 v3", c.line, 1.4)}`)}
    ${head(at(-6, 2, `${both(`${shape("M38 32 L36 9 Q48 11 56 22 Z", c.body, c.line, 2.4)}${shape("M41.5 27 L40.5 15 Q46 17 50 22 Z", PINK)}`)}
      ${fuse(c.line, c.body, ["M60 16 C44 16 36 27 36 39 L29 46 L35 49 L31 57 L40 58 C46 66 52 70 60 70 C68 70 74 66 80 58 L89 57 L85 49 L91 46 L84 39 C84 27 76 16 60 16 Z"])}
      ${shape("M60 44 L57 30 C50 24 42 28 42 38 C42 44 38 47 34 51 L33 56 L41 56 Q48 68 60 68 Q72 68 79 56 L87 56 L86 51 C82 47 78 44 78 38 C78 28 70 24 63 30 Z", wht)}
      ${ink("M46.5 32.5 Q50 29.5 54 32.5 M73.5 32.5 Q70 29.5 66 32.5", c.shade, 2.4)}${both(ceye(50, 39, 3.9))}
      ${shape("M55 58 Q60 60 65 58 L64 65 Q60 70 56 65 Z", PINK, INK, 1.5)}${shape("M54 48 Q60 44.5 66 48 Q65 54 60 54 Q55 54 54 48 Z", INK)}${ink("M60 54 V57 M52 56 Q56 61 60 57 Q64 61 68 56", INK, 1.7)}`))}`; },

  // ── Arctic Hare — stands on tiptoe like a sentry, long ears dipped in black, forepaws dangling ──
  arctichare: (c) => { const pale = belly(c); return `
    ${floorShadow(60, 107, 28)}
    ${tail(pom(84, 92, 7.5, WHT, c.line, 8, 2.2))}
    ${body(`${fuse(c.line, c.body, ["M60 54 C48 56 44 66 42 78 C36 88 38 102 50 104 H72 C84 102 85 88 79 78 C77 66 72 56 60 54 Z"])}${shape("M60 58 C52 60 50 72 50 84 C50 96 54 100 60 100 C66 100 70 96 70 84 C70 72 68 60 60 58 Z", pale)}
      ${ink("M42 92 Q50 84 53 99 M79 92 Q71 84 68 99", c.line, 1.8)}${both(fuse(c.line, c.body, [["M47 66 Q42 76 51 81", 6.5]]))}${fuse(c.line, c.body, [["M36 105 H52", 7], ["M68 105 H84", 7]])}`)}
    ${head(`${shape("M50 34 C40 22 40 10 46 7.5 C54 9 58 20 57 32 Z", c.body, c.line, 2.3)}${shape("M42.5 18 C41 11 43 8 46 7.5 C50 8.5 53 13 54.5 18 Q48 15 42.5 18 Z", JET)}${shape("M51 30 C46 24 46 20 48 18.5 C52 21 54 26 54 30 Z", PINK)}
      ${shape("M64 32 C62 18 68 9 75 8.5 C81 12 79 24 70 35 Z", c.body, c.line, 2.3)}${shape("M66.5 18 C69 12 72 9 75 8.5 C78.5 10.5 79 15 78.5 19 Q72 15 66.5 18 Z", JET)}${shape("M67 31 C67 25 69 21 73 19.5 C75 22 73 27 69.5 32 Z", PINK)}
      ${fuse(c.line, c.body, ["M60 28 C48 28 42 36 42 45 C42 55 50 61 60 61 C70 61 78 55 78 45 C78 36 72 28 60 28 Z"])}${both(oval(55, 53, 6, 5, pale))}${look(c, 50.5, 43, 4.2)}${look(c, 69.5, 43, 4.2)}
      ${shape("M56.5 48 Q60 46 63.5 48 L60 51.5 Z", "#c9737a")}${ink("M60 51.5 V54 M55.5 54.5 Q58 57 60 54 Q62 57 64.5 54.5", INK, 1.4)}${ink("M49 52 l-9 -1 M49 55 l-8 3 M71 52 l9 -1 M71 55 l8 3", c.line, 1.1)}`)}`; },

  // ── Snowshoe Hare — crouched to spring, enormous furry hind feet first, brown-tipped ears laid back ──
  snowshoehare: (c) => { const pale = belly(c); return `
    ${floorShadow(58, 107, 42)}
    ${tail(pom(17, 74, 7.5, WHT, c.line, 8, 2.2))}
    ${body(`${fuse(c.line, c.shade, [["M78 82 L86 101", 7.5], ["M84 103 H92", 7]])}
      ${fuse(c.line, c.body, ["M18 78 C16 58 32 46 50 48 C66 50 80 56 86 68 C88 82 76 90 60 92 C40 96 20 96 18 78 Z", ["M72 82 L73 102", 8], ["M73 103 H80", 7]])}${shape("M50 90 Q64 78 80 80 Q72 90 50 90 Z", pale)}
      ${fuse(c.line, c.body, ["M24 82 C22 66 40 60 50 70 C58 80 50 92 40 96 C30 96 25 90 24 82 Z"])}${ink("M28 80 Q29 70 40 69", c.shade, 2)}
      ${fuse(c.line, WHT, ["M22 98 C22 92 32 91 44 93 C56 94 66 96 66 102 C66 107 60 108 50 108 H30 C24 108 22 104 22 98 Z"])}${ink("M56 99 q5 1 4 6 M50 98 q5 2 4 7", GREY, 1.8)}`)}
    ${head(at(22, 14, `${shape("M48 28 C32 22 18 12 16 4 C26 -2 46 8 56 22 Z", c.body, c.line, 2.3)}${shape("M16 4 C20 1.5 26 1.5 31 3.5 Q28 8 23.5 13 Q17 8 16 4 Z", deepen(c.shade, 0.5))}${shape("M46 24 C38 19 31 14 29.5 10 C36 8 46 15 51 21 Z", PINK)}
      ${shape("M58 24 C48 12 46 -2 51 -6.5 C61 -4 69 10 68 24 Z", c.body, c.line, 2.3)}${shape("M48 2 C47.5 -3 49 -5.5 51 -6.5 C55 -5.5 58.5 -2 61 2 Q54 0 48 2 Z", deepen(c.shade, 0.5))}${shape("M59 21 C53 12 51 7 53 3.5 C59 6 64 14 64 21 Z", PINK)}
      ${fuse(c.line, c.body, ["M60 20 C46 20 39 29 39 40 C39 51 48 58 60 58 C72 58 81 51 81 40 C81 29 72 20 60 20 Z"])}${both(oval(54.5, 49, 7, 6, pale))}${look(c, 49.5, 37, 4.5)}${look(c, 70.5, 37, 4.5)}
      ${shape("M56 43 Q60 41 64 43 L60 47 Z", "#c9737a")}${ink("M60 47 V50 M55 50.5 Q57.5 53.5 60 50 Q62.5 53.5 65 50.5", INK, 1.4)}${ink("M48 47 l-9 -1 M48 50 l-8 3 M72 47 l9 -1 M72 50 l8 3", c.line, 1.1)}`, 0.9))}`; },

  // ── Lemming — a loaf with whiskers: no neck, buried ears, dark line down the brow, nibbling a stem ──
  lemming: (c) => { const pale = belly(c), dk = deepen(c.shade, 0.3); return `
    ${floorShadow(60, 105, 42)}
    ${tail(fuse(c.line, c.shade, [["M100 92 L107 89", 5]]))}
    ${body(`${fuse(c.line, c.body, ["M54 28 C32 28 18 46 17 68 C14 88 22 103 44 104 H78 C98 104 108 92 104 74 C100 50 80 28 54 28 Z"])}
      ${shape("M60 29 C84 34 98 52 102 74 Q86 52 60 40 Z", dk)}${ink("M96 80 Q84 78 80 96 M90 64 l4 4 M82 60 l4 4", c.shade, 2.4)}
      ${shape("M28 74 C26 94 34 101 50 101 C66 101 76 94 73 74 Q50 88 28 74 Z", pale)}
      ${oval(36, 104, 9.5, 4.5, PINK, c.line)}${oval(68, 104, 9.5, 4.5, PINK, c.line)}${ink("M33 104 v2.5 M37 104 v2.5 M65 104 v2.5 M69 104 v2.5", c.line, 1.3)}`)}
    ${head(at(-10, 14, `${both(`${oval(35, 24, 6.5, 6, c.shade, c.line, 2.2)}${ink("M32 25 Q35 22 38 24", c.line, 1.5)}`)}
      ${shape("M56 14 Q60 12.5 64 14 L62 34 Q60 37 58 34 Z", dk)}${both(oval(48, 53, 13.5, 10.5, pale))}${both(oval(37, 48, 5, 3, PINK))}
      ${look(c, 45, 38, 5)}${look(c, 75, 38, 5)}${shape("M55.5 44 Q60 41.5 64.5 44 L60 48.5 Z", "#c9737a")}${ink("M60 48.5 V52 M54 52.5 Q57 56 60 52 Q63 56 66 52.5", INK, 1.6)}${shape("M57.5 54.5 H62.5 V59 H57.5 Z", WHT, INK, 1.2)}${ink("M60 54.5 V59", INK, 1)}
      ${ink("M38 52 l-11 -2 M38 56 l-10 3 M82 52 l11 -2 M82 56 l10 3", c.line, 1.2)}
      ${ink("M44 74 Q62 66 80 72", "#5c8a3a", 3)}${shape("M78 72 Q84 62 94 64 Q90 75 78 72 Z", "#7fb04f", "#4b6b2a", 1.6)}${both(oval(52, 70, 5.5, 4.5, c.body, c.line, 2))}`))}`; },

  // ── Harp Seal — gliding: spindle body, black harp drawn across the back, dark hood, scythe claws ──
  harpseal: (c) => { const pale = belly(c), jet = lum(c.body) < 0.3 ? tint(c.body, 0.4) : JET; return `
    ${tail(fuse(c.line, c.shade, ["M26 78 C18 74 10 76 7.5 84 Q12 86 15 86 Q10 90 11 98 C20 98 27 92 30 84 Z"]))}
    ${body(`${fuse(c.line, c.body, ["M18 84 C24 64 40 46 64 40 L92 40 C102 50 100 68 90 77 C76 92 42 96 18 84 Z"])}
      ${shape("M30 85 C52 87 76 82 92 68 C80 88 48 94 30 85 Z", pale)}
      ${shape("M72 41 C50 43 34 56 27 72 C27 80 35 80 39 73 C42 62 48 59 53 65 C57 71 65 71 67 63 C69 56 74 53 82 52 Z", jet)}
      ${ink("M46 78 l3 1 M55 80 l3 0", c.shade, 2)}`)}
    ${tail(`${fuse(c.line, c.shade, ["M62 76 C57 86 57 96 64 104 L67 100 L71 104 L73 99 L77 101 C81 92 81 82 75 74 Z"])}`)}
    ${head(at(27, 9, `${fuse(c.line, c.body, ["M60 14 C46 14 38 24 38 36 C38 49 48 57 60 57 C72 57 82 49 82 36 C82 24 74 14 60 14 Z"])}
      ${shape("M60 17 C48 17 41 25 41 35 C41 41 45 44 50 44 L60 40 L70 44 C75 44 79 41 79 35 C79 25 72 17 60 17 Z", jet)}
      ${both(oval(54, 45, 7.5, 6.5, pale))}${iris(50.5, 34, 4.6, "#8a6a4a")}${iris(69.5, 34, 4.6, "#8a6a4a")}
      ${shape("M55.5 40 Q60 37.5 64.5 40 Q63 44.5 60 44.5 Q57 44.5 55.5 40 Z", INK)}${ink("M60 44.5 V46.5 M54 47.5 Q57 50.5 60 46.5 Q63 50.5 66 47.5", INK, 1.5)}${ink("M48 46 l-9 0 M48 49 l-8 3 M72 46 l9 0 M72 49 l8 3", c.line, 1.2)}`))}`; },

  // ── Ringed Seal — banana pose on an ice floe, hind flippers up, coat scattered with pale rings ───
  ringedseal: (c) => { const pale = belly(c); return `
    ${still(`${fuse("#8fb6cc", ICE, ["M10 96 L24 88 L96 87 L110 95 L100 107 L70 104 L48 109 L20 106 Z"], 1.8)}${ink("M20 98 L42 97 M66 98 L98 96", WHT, 2.4)}`)}
    ${tail(fuse(c.line, c.shade, ["M94 70 C96 58 90 50 98 40 Q102 44 101 49 Q106 44 112 46 C112 58 106 68 102 76 Z"]))}
    ${body(`${fuse(c.line, c.body, ["M30 40 C22 56 20 76 34 88 C52 98 86 98 100 82 C106 74 102 66 95 66 C84 74 72 70 64 58 L58 42 Z"])}${shape("M31 58 C28 72 32 82 42 87 C56 92 76 92 88 86 C70 84 52 78 46 62 Z", pale)}
      ${[[62, 68, 4], [73, 76, 4.2], [86, 77, 3.6], [57, 57, 3], [97, 74, 2.5], [81, 85, 2.6], [64, 80, 2.8]].map(([x, y, r]) => oval(x, y, r, (r * 0.8).toFixed(1), c.shade, tint(c.body, 0.7), 1.7)).join("")}
      ${fuse(c.line, c.shade, ["M50 74 C58 80 62 88 60 98 L56 95 L53 99 L49 95 L45 98 C42 88 42 80 44 74 Z"])}`)}
    ${head(at(-16, 4, `${fuse(c.line, c.body, ["M60 9 C45 9 36 20 36 33 C36 47 47 55 60 55 C73 55 84 47 84 33 C84 20 75 9 60 9 Z"])}${shape("M60 9 C52 9 46 12 42 17 Q52 20 60 28 Q68 20 78 17 C74 12 68 9 60 9 Z", c.shade)}
      ${both(oval(53, 43.5, 8.5, 7, pale))}${both(oval(41.5, 41, 3.5, 2.2, PINK))}${look(c, 48.5, 32, 5.2)}${look(c, 71.5, 32, 5.2)}
      ${shape("M55 38 Q60 35.5 65 38 Q63 43 60 43 Q57 43 55 38 Z", INK)}${ink("M60 43 V45.5 M53.5 46 Q57 50 60 45.5 Q63 50 66.5 46", INK, 1.5)}${ink("M46 44 l-9 1 M46 47 l-8 4 M74 44 l9 1 M74 47 l8 4", c.line, 1.2)}`))}`; },

  // ── Beluga — singing white whale: bulging melon, short beak smile, low ridge instead of a fin, bubbles rising ────
  beluga: (c) => { const pale = belly(c); return `
    ${tail(fuse(c.line, c.body, ["M30 66 C24 60 22 50 24 38 C14 38 7 46 8.5 57 C10 62 14 64 17 65 C12 69 10 77 14 85 C22 85 28 80 31 74 Z"]))}
    ${body(`${fuse(c.line, c.body, ["M16 65 C32 58 46 44 66 40 C70 30 82 25 94 28 C106 32 110 42 107 51 C113 53 114 59 108 63 C100 80 80 91 60 88 C44 86 30 76 16 65 Z"])}
      ${shape("M38 77 C56 82 80 80 100 68 C92 80 76 88 60 86 C50 85 44 81 38 77 Z", pale)}${ink("M40 55 Q50 47 62 43", c.shade, 3)}${ink("M80 42 Q83 34 92 33", tint(c.body, 0.5), 3)}
      ${ink("M90 53 Q100 50 106 51", c.shade, 1.8)}${ink("M111 57 Q102 63 91 59 Q88 57 88 54", eyeInk(c), 1.8)}${oval(83, 58, 4, 2.5, PINK)}${look(c, 86, 48, 3.9)}${ink("M80 42 Q84 39 88 41", c.line, 1.5)}
      ${ink("M72 58 Q70 64 73 70", c.shade, 1.8)}`)}
    ${tail(fuse(c.line, c.shade, ["M62 74 C54 80 50 90 54 101 C66 100 76 90 77 77 Z"]))}
    ${oval(106, 21, 3.5, 3.5, "#a9d3e8", ICE, 1.5)}${oval(99, 13, 2.5, 2.5, "#a9d3e8", ICE, 1.5)}${oval(108, 11, 2, 2, "#a9d3e8", ICE, 1.3)}`; },

  // ── Sea Otter — adrift on its back, shell clasped on its chest, toes and tail poking from the swell ──
  seaotter: (c) => { const pale = tint(c.body, 0.6); return `
    ${still(`${fuse("#4c8fb5", "#7dbbd8", ["M9 82 Q18 74 28 80 Q40 87 52 80 Q64 74 76 80 Q88 87 98 80 Q106 76 111 82 L108 94 Q84 108 58 107 Q30 107 12 94 Z"], 1.8)}`)}
    ${tail(fuse(c.line, c.shade, [["M98 80 Q105 78 107 68", 6.5]]))}
    ${body(`${fuse(c.line, c.shade, ["M83 66 L80 45 Q85 39 91 43 L93 62 Z"])}
      ${fuse(c.line, c.body, ["M30 66 C38 56 54 54 70 56 C86 57 101 66 100 78 C96 91 74 95 56 93 C40 92 28 84 30 66 Z"])}${shape("M50 60 C64 56 82 60 93 70 Q74 81 52 78 Z", pale)}
      ${fuse(c.line, c.shade, ["M90 72 L93 49 Q99 44 105 49 L103 72 Q96 77 90 72 Z"])}${ink("M97 50 v7 M101 52 v6 M84 46 v6 M88 46 v6", c.line, 1.4)}
      ${shape("M61 69 C58 57 64 49 71 49 C78 49 84 57 81 69 Q71 74 61 69 Z", "#f3cdb0", "#a8714f", 2)}${ink("M71 51 V69 M66.5 53 L66 68 M75.5 53 L76 68", "#a8714f", 1.3)}
      ${fuse(c.line, c.body, [["M52 68 Q56 62 62 62", 7.5]])}${fuse(c.line, c.body, [["M70 84 Q88 82 80 68", 7.5]])}`)}
    ${still(`${ink("M20 95 Q30 90 40 95 M54 99 Q66 94 78 99 M86 92 Q93 88 100 92", WHT, 2.2)}`)}
    ${head(at(-21, 22, `${both(`${oval(38, 28, 5.5, 5.5, c.body, c.line, 2.2)}`)}
      ${fuse(c.line, c.body, ["M60 14 C45 14 36 25 36 38 C36 52 47 60 60 60 C73 60 84 52 84 38 C84 25 75 14 60 14 Z"])}${shape("M60 19 C48 19 40 27 40 38 C40 50 49 57 60 57 C71 57 80 50 80 38 C80 27 72 19 60 19 Z", pale)}
      ${both(ceye(48.5, 35, 4.2))}${both(oval(54, 47, 7, 5.5, WHT))}${shape("M54.5 41 Q60 38 65.5 41 Q64 46.5 60 46.5 Q56 46.5 54.5 41 Z", INK)}
      ${ink("M60 46.5 V49 M54 49.5 Q57 53 60 49 Q63 53 66 49.5", INK, 1.5)}${ink("M47 46 l-10 -1 M47 49 l-9 3 M73 46 l10 -1 M73 49 l9 3", c.line, 1.3)}`, 0.8))}`; },

  // ── Ptarmigan — round snow grouse in feather boots, scarlet comb, white wing on a barred back ────
  ptarmigan: (c) => { return `
    ${floorShadow(58, 107, 32)}
    ${tail(`${fuse(c.line, JET, ["M32 74 L10 76 L12 82 L9 87 L15 91 L16 96 L38 88 Z"])}${ink("M28 80 L16 82 M30 84 L20 89", GREY, 1.6)}`)}
    ${body(`${fuse(c.line, WHT, ["M46 84 L42 98 L36 104 H54 L56 88 Z", "M66 84 L66 98 L62 104 H80 L76 86 Z"])}${ink("M42 104 v2.5 M47 104 v2.5 M68 104 v2.5 M73 104 v2.5", c.line, 1.6)}
      ${fuse(c.line, c.body, ["M68 30 C62 44 50 48 38 58 C26 68 24 82 36 89 C52 98 78 96 88 82 C96 70 95 56 92 40 Z"])}${shape("M82 60 C90 66 88 80 78 87 C66 93 50 92 42 88 C60 88 76 80 82 60 Z", WHT)}
      ${ink("M66 52 q4 3 8 1 M72 60 q4 3 8 1 M78 50 q4 3 8 1 M54 54 q3 2 6 1", c.shade, 2.2)}`)}
    ${tail(`${fuse(c.line, WHT, ["M68 64 C54 56 36 64 27 82 L38 81 L36 87 L46 84 L46 89 C60 88 70 78 68 64 Z"])}${ink("M60 68 Q50 70 42 77 M61 75 Q54 79 50 82", GREY, 1.9)}`)}
    ${head(`${fuse(c.line, c.body, ["M80 15 C68 15 61 24 62 35 C63 46 71 52 80 52 C91 52 98 44 98 34 C98 23 91 15 80 15 Z"])}
      ${shape("M96 30 Q108 30 110 40 Q102 40 96 40 Z", JET, c.line, 1.8)}${ink("M97 35.5 Q103 35.5 109 39", GREY, 1.1)}${shape("M78 23 Q86 13 95 22 Q88 27 78 23 Z", REDB, deepen(REDB, 0.3), 1.5)}${look(c, 87, 32, 4.2)}
      ${oval(79, 41, 4, 2.5, PINK)}${ink("M66 28 q3 2 5 0 M67 36 q3 2 5 0", c.shade, 2)}`)}`; },

  // ── Snowy Egret — S-bend neck, spray of plumes, black stilts in golden slippers ─────────────────
  snowyegret: (c) => { return `
    ${floorShadow(56, 108, 26)}
    ${tail(`${fuse(c.line, WHT, ["M50 60 C32 60 18 70 9 86 L20 82 L14 95 L27 86 L26 97 L38 86 C48 82 54 74 50 60 Z"])}${ink("M42 68 Q28 74 20 82 M44 75 Q34 80 27 86", GREY, 1.7)}`)}
    ${still(`${ink("M52 82 L50 93 L52 105 M64 82 L68 94 L66 105", c.line, 5)}${ink("M52 82 L50 93 L52 104 M64 82 L68 94 L66 104", JET, 3)}`)}
    ${still(`${ink("M52 106 h9 M52 106 l-6 2 M52 106 l6 3 M66 106 h9 M66 106 l-6 2 M66 106 l6 3", "#9a6a12", 4.6)}${ink("M52 106 h9 M52 106 l-6 2 M52 106 l6 3 M66 106 h9 M66 106 l-6 2 M66 106 l6 3", GOLD, 2.6)}`)}
    ${body(`${fuse(c.line, c.body, ["M36 74 C40 60 56 54 70 56 C80 58 84 68 78 76 C70 86 50 88 36 80 Z", ["M72 66 C94 60 88 46 74 42 C62 38 60 26 70 22", 10]])}
      ${shape("M34 76 C42 62 56 60 66 64 C64 76 50 84 34 76 Z", tint(c.body, 0.4), c.shade, 1.6)}${ink("M46 72 Q54 68 61 69", c.shade, 1.8)}
      ${shape("M76 66 L82 78 L77 77 L78 86 L71 80 L68 86 L66 76 Z", WHT, c.line, 1.8)}`)}
    ${head(`${shape("M66 18 C54 14 46 18 40 26 C48 24 52 26 54 28 C50 30 48 34 48 36 C56 32 62 30 68 28 Z", WHT, c.line, 1.8)}
      ${shape("M84 17 L111 25.5 Q98 29 84 27 Z", JET, c.line, 1.6)}${fuse(c.line, c.body, ["M74 11 C65 11 60 17 61 23 C62 30 69 33 76 32 C82 31 87 28 87 22 C87 16 82 11 74 11 Z"])}
      ${shape("M79 21 L89 19.5 L89 25.5 L80 26 Z", GOLD)}${look(c, 77, 20.5, 3.3)}${ink("M85 27 Q80 30.5 76 28.5", c.line, 1.4)}`)}`; },

  // ── Arctic Tern — pole-to-pole flier on the wing: black cap, blood-red bill, streaming forked tail ──
  arctictern: (c) => { const pale = belly(c); return `
    ${tail(fuse(c.line, WHT, ["M40 70 C28 74 18 82 8.5 96 C22 92 30 88 36 84 C32 92 28 100 26 110 C38 102 46 92 52 78 Z"]))}
    ${tail(`${fuse(c.line, c.shade, ["M56 58 C56 40 66 20 84 8.5 C88 24 86 44 76 60 Z"])}${ink("M81 16 Q72 32 70 48", c.line, 1.6)}`)}
    ${body(`${fuse(c.line, c.body, ["M36 78 C44 64 60 52 78 48 L98 56 C98 72 84 82 66 84 C52 86 42 84 36 78 Z"])}${shape("M46 80 C62 80 80 76 92 66 C86 78 74 82 62 83 Z", pale)}
      ${ink("M66 84 l-3 6 M72 83 l-2 6", REDB, 2.6)}`)}
    ${tail(`${fuse(c.line, c.body, ["M78 60 C70 40 48 18 11 13 L19 23 L15 25 L26 33 L22 36 L34 43 L31 47 L42 52 C48 60 58 68 68 70 Z"])}${shape("M11 13 L19 23 L15 25 L26 33 L30 27 Q22 19 11 13 Z", c.shade)}${ink("M31 27 Q52 36 66 58 M34 43 Q46 46 56 58", c.shade, 2)}`)}
    ${head(`${shape("M100 45 L113 54 Q106 58 98 56 Z", REDB, deepen(REDB, 0.4), 1.8)}${fuse(c.line, c.body, ["M86 35 C76 35 70 42 71 50 C72 59 79 64 87 63 C95 62 102 57 102 49 C102 41 95 35 86 35 Z"])}
      ${shape("M86 35 C76 35 69 42 70 52 Q80 53 88 50 L102 49 C102 41 95 35 86 35 Z", JET)}${shape("M70 52 Q80 53 88 50 L102 49 C102 57 95 62 87 63 C79 64 72 59 70 52 Z", pale)}${iris(92, 46, 3.5, "#a07a52")}${oval(88, 56, 3.5, 2.2, PINK)}${ink("M102 54 Q98 58 94 56", c.line, 1.4)}`)}`; },

  // ── Snow Bunting — plump white songster on a snowy stone, black wing and back, stubby golden bill ──
  snowbunting: (c) => { return `
    ${still(`${fuse("#566070", "#8794a5", ["M16 104 C16 92 28 88 42 89 H78 C94 88 104 94 104 104 Q100 108 90 108 H28 Q18 108 16 104 Z"], 2)}${shape("M18 98 C22 88 32 86 44 87 H78 C92 87 102 91 103 99 Q96 95 90 99 Q84 103 76 98 Q66 94 58 99 Q50 104 42 98 Q30 94 18 98 Z", WHT, GREY, 1.4)}`)}
    ${tail(`${fuse(c.line, JET, ["M38 72 L12 82 L16 86 L13 91 L42 84 Z"])}${ink("M34 80 L20 86", WHT, 2.4)}`)}
    ${still(`${ink("M52 82 V90 M52 90 l6 2 M52 90 l-5 2 M66 82 V90 M66 90 l6 2 M66 90 l-5 2", JET, 2.8)}`)}
    ${body(`${fuse(c.line, WHT, ["M66 22 C56 36 42 46 34 60 C28 74 38 86 56 87 C78 88 94 76 94 58 C94 46 92 36 90 28 Z"])}${shape("M60 34 C50 42 38 52 34 62 C44 62 58 56 66 46 Z", c.shade)}${shape("M90 52 C92 66 82 80 66 83 C82 84 93 72 93 58 Z", c.body)}`)}
    ${tail(`${fuse(c.line, c.body, ["M68 54 C54 48 40 56 26 78 L40 76 C56 76 70 70 68 54 Z"])}${shape("M52 72 C44 72 34 74 26 78 L34 66 Q44 66 52 72 Z", JET)}${ink("M62 58 Q52 58 43 64 M62 64 Q56 67 51 67", WHT, 2.4)}`)}
    ${head(`${fuse(c.line, WHT, ["M78 14 C65 14 57 24 58 36 C59 48 68 54 78 54 C90 54 98 46 98 34 C98 22 90 14 78 14 Z"])}${shape("M78 14 C67 14 59 21 58 31 Q70 22 80 24 Q88 24 96 27 C93 19 87 14 78 14 Z", c.body)}
      ${oval(74, 42, 7, 5, c.body)}${shape("M95 30 L109 37 Q104 42 94 42 Z", GOLD, "#9a6a12", 1.8)}${ink("M95 36.5 L105 37.5", "#9a6a12", 1.2)}${ceye(85, 34, 4.3)}`)}`; },
};

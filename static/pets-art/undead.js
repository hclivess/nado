// pets-art/undead.js — hand-drawn SVG art for the UNDEAD batch (spooky but friendly, nothing gory) for NADO Pets.
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint within x,y 6..114, feet at ~106.
// The coat (c.body / c.shade / c.line) carries the bones, bandages, sheet, robe or armour; fixed colours are only for
// bare skulls under a robe, soul light, metal, gold and props. Page animation classes: breathe, head-tilt, tail-wag, blink.
import { INK, ceye, floorShadow, tint, deepen, tube, mirror } from "../pets-draw.js";

const BONE = "#f6efdd", BONEL = "#8b7a5c", SOUL = "#a8ffe0", SOULL = "#1f8f77", GOLD = "#f4c542", GOLDL = "#94660f";
const IRON = "#a9b1bf", IRONL = "#464d5a", RED = "#c93a44", REDL = "#6f1722", WOOD = "#9a6a3c", WOODL = "#4e3117", TOOTH = "#fffdf4";
// P: outlined shape · F: plain fill · L: plain stroke · O: outlined ellipse
const P = (d, f, s, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, s, w = 1.8) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const r1 = (n) => Math.round(n * 10) / 10;
const O = (x, y, rx, ry, f, s, w = 2.2) => `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(rx)}" ry="${r1(ry)}" fill="${f}"${s ? ` stroke="${s}" stroke-width="${w}"` : ""}/>`;
const both = (inner) => inner + mirror(inner);
// a closed symmetric outline from its right half: "x y" then C / Q / L segments, from the top centre to the bottom centre
const sym = (h) => {
  const t = h.match(/[CQL]|-?[\d.]+/g), r = (n) => Math.round(n * 10) / 10, seg = [];
  let p = [+t[0], +t[1]], d = `M${p.join(" ")}`;
  for (let i = 2; i < t.length;) { const k = t[i++], n = { C: 6, Q: 4, L: 2 }[k], v = t.slice(i, i + n).map(Number); i += n; seg.push([k, p, v]); d += k + v.join(" "); p = v.slice(-2); }
  for (const [k, a, v] of seg.reverse()) { const q = []; for (let i = v.length - 4; i >= 0; i -= 2) q.push(r(120 - v[i]), v[i + 1]); d += k + [...q, r(120 - a[0]), a[1]].join(" "); }
  return d + "Z";
};
// a hollow socket with a point of soul light in it; blinks with the page CSS
const socket = (x, y, r = 5, col = SOUL) => `${O(x, y, r, r * 1.12, INK)}<g class="blink"><circle cx="${x}" cy="${r1(y + 0.4)}" r="${(r * 0.52).toFixed(1)}" fill="${col}"/><circle cx="${(x - r * 0.16).toFixed(1)}" cy="${(y - r * 0.1).toFixed(1)}" r="${(r * 0.2).toFixed(1)}" fill="#fff"/></g>`;
// a glowing eye for the dark of a hood or a helmet
const soul = (x, y, rx = 4, ry = 4.6, col = SOUL) => `${O(x, y, rx + 2.4, ry + 2.4, col).replace("/>", ' opacity=".28"/>')}<g class="blink">${O(x, y, rx, ry, col)}${O(x, y + 0.4, rx * 0.42, ry * 0.5, INK)}${O(x - rx * 0.35, y - ry * 0.4, rx * 0.28, rx * 0.28, "#fff")}</g>`;
// a small friendly skull, centred on x,y, about 24 wide at s = 1
const skull = (x, y, s, f = BONE, l = BONEL, col = SOUL) => `<g transform="translate(${x} ${y}) scale(${s})">${P("M0 -13C9 -13 13 -7 12.4 0C12 4 9 5 7.6 6L7 11Q0 13.6 -7 11L-7.6 6C-9 5 -12 4 -12.4 0C-13 -7 -9 -13 0 -13Z", f, l, 2)}${socket(-5.2, -0.6, 3.6, col)}${socket(5.2, -0.6, 3.6, col)}${F("M0 3.2L1.8 6.4H-1.8Z", INK)}${L("M-3 9.4v2.4M0 9.6v2.6M3 9.4v2.4", l, 1.4)}</g>`;

export const ART_UNDEAD = {
  // ── Skeleton — happy bag of bones waving: big skull, open ribcage on a spine, pelvis, jointed arms and legs ──
  skeleton: (c) => { const b = tint(c.body, 0.42), l = c.line, bone = (d, w = 4.4) => tube(d, b, l, w), knob = (x, y, r = 3.6) => O(x, y, r, r, b, l, 2); return `
    ${floorShadow(60, 107, 28)}
    ${both(bone("M66 84L70 94L68 102") + knob(70, 94) + P("M64 101Q72 98 82 104Q83 108 79 108H65Q62 105 64 101Z", b, l) + L("M74 108v-3M78.6 108v-3", l, 1.4))}
    <g class="breathe">${bone("M60 54V82", 5)}${P("M60 76C66 74 76 74 77 80C77 88 70 91 65 88L60 85L55 88C50 91 43 88 43 80C44 74 54 74 60 76Z", b, l)}${O(52, 81.4, 2.4, 2.6, l)}${O(68, 81.4, 2.4, 2.6, l)}
      ${both(L("M61 57C72 54 78 60 76 65M61 63.6C71 62 75 66 73 70.6M61 70C67 69 70 71 69 75", l, 6.4) + L("M61 57C72 54 78 60 76 65M61 63.6C71 62 75 66 73 70.6M61 70C67 69 70 71 69 75", b, 3.4))}${P("M57.6 54H62.4L62 74Q60 77 58 74Z", b, l, 1.8)}</g>
    ${bone("M46 56C36 58 31 64 30 72L34 84")}${knob(30, 71)}${P("M31 83Q36 80 39 84L38 92L35 90L33 94L30.6 90L27 91Q27 86 31 83Z", b, l, 2)}
    <g class="tail-wag">${bone("M74 56C84 58 92 58 96 50L98 38")}${knob(95, 51)}${P("M93 37L88 29L91 27.6L95 31L94 21L98 20.6L100 30L103 21.6L106.4 23L104.6 32L109 29L111 31.6L103.6 39Q97 42 93 37Z", b, l, 2)}</g>
    <g class="head-tilt">${P(sym("60 7 C78 7 87 18 85 32 C84 40 78 42 76 44 L75 52 Q68 56 60 56"), b, l)}${F("M41 26C42 16 50 11 58 11C50 15 45 20 44 30Q41 30 41 26Z", "#fff", 0.6)}
      ${both(socket(70, 31, 7.2))}${F("M60 38L63 43.6Q60 42.6 57 43.6Z", l)}${P("M46 47Q60 51 74 47Q73 54.6 60 54.6Q47 54.6 46 47Z", "#fff", l, 1.8)}${L("M52 48.6V53.6M57.4 49.2V54.4M62.6 49.2V54.4M68 48.6V53.6", l, 1.5)}</g>`; },

  // ── Zombie — shuffling sleepwalker with arms stretched out, mismatched eyes, patched shirt, tongue lolling ──
  zombie: (c) => { const T = tint(c.body, 0.3), S = "#66758c", SL = "#2c3646", J = "#54483f", JL = "#241d18"; return `
    ${floorShadow(58, 107, 34)}
    ${P("M44 84L62 84L60 100H42Z", J, JL)}${P("M42 98L60 98Q66 102 64 108H36Q34 102 42 98Z", c.shade, c.line)}${P("M60 84L80 82L84 98L66 102Z", J, JL)}${P("M66 100L82 96Q92 97 92 104L90 108H68Z", c.shade, c.line)}${L("M78 108v-3M84 108v-3M42 108v-3M48 108v-3", c.line, 1.5)}
    ${P("M44 60C32 60 24 60 17 57L16 54L10 53L9 57L6.8 60L10 66C20 71 34 73 46 72Z", c.shade, c.line)}
    <g class="breathe">${P("M46 54C60 50 74 50 80 56C84 66 84 78 83 90L76 87L70 93L62 87L55 92L49 87L42 90C40 78 40 64 46 54Z", S, SL)}${P("M50 72L62 70L63 81L52 82Z", "#c98a55", "#5b3416", 1.8)}${L("M48 74l4 1M49 79l4 0M60 68l1 4M65 73l-4 1M55 84l0-4", "#f4e4c4", 1.6)}</g>
    ${P("M72 54C84 53 90 58 100 58L104 54L110 55L108 58L113 60L110 63L113 66L106 70C96 73 84 72 74 72Z", c.body, c.line)}${P("M70 52C80 50 88 54 92 56L90 74C84 72 78 74 72 74Z", S, SL)}${L("M76 60l5 3", SL)}
    <g class="head-tilt">${P("M54 9L58 14L62 7.6L65 13L71 9L71 16C82 20 88 30 86 42C85 54 74 60 60 59C46 59 35 53 35 40C34 26 42 16 52 15Z", c.body, c.line)}
      ${F("M38 44C44 54 70 58 84 46C80 56 70 58 60 57C48 57 40 53 38 44Z", c.shade, 0.7)}${P("M34 36C28 32 28 44 35 45ZM87 34C93 31 92 43 86 44Z", T, c.line, 2)}
      ${O(48, 33, 8.6, 9.2, "#fff", c.line, 2)}${ceye(50, 34, 3.6)}${O(73, 34, 6, 6.6, "#fff6c9", c.line, 2)}${ceye(74, 35, 2.8)}${P("M65 29Q73 22 81 29Q76 32 65 31Z", c.shade, c.line, 1.6)}
      ${L("M42 20L52 24M44 24.6l2-5M48.6 26l2-5", c.line)}${L("M58 40Q61 38 64 41", c.line)}
      ${P("M46 47Q58 43 74 48Q72 54 60 54Q48 54 46 47Z", "#6e1f2b", c.line, 2)}${P("M51 46.2h5v4h-5ZM65 46.6l5 .6-.6 4-4.6-.8Z", TOOTH, c.line, 1.2)}${P("M57 51Q62 48 65 52C66 58 64 62 61 62C57 62 56 57 57 51Z", "#ee7f8a", "#8b2e3a", 1.6)}</g>`; },

  // ── Ghost — the classic bed-sheet spook: arms up for a "boo", rosy cheeks, hem curling into a little tail (float) ──
  ghost: (c) => { const B = tint(c.body, 0.6); return `
    ${floorShadow(58, 109, 22)}
    <g class="breathe">${P("M60 8C82 8 92 24 92 44C96 42 98 36 104 36C112 38 112 48 106 54C102 59 96 62 92 64C92 76 90 86 84 92C76 100 64 98 58 104C54 107 48 107 42 104C46 102 48 99 47 95C42 98 36 97 32 92C28 86 28 74 28 64C22 62 16 58 13 52C9 45 11 37 18 36C24 37 25 42 28 44C28 24 38 8 60 8Z", c.body, c.line)}
      ${F("M92 48C93 70 88 84 78 88C66 92 60 90 54 97C52 100 50 102 47 103C52 104 56 103 58 101C64 95 76 97 83 90C89 84 90 72 90 62Z", c.shade)}${F("M34 40C34 24 42 14 56 13C46 20 42 30 41 46C38 50 34 46 34 40Z", B)}
      ${L("M36 74Q36 84 40 88M50 80Q50 88 54 90", c.shade, 2.2)}</g>
    <g class="head-tilt">${ceye(48, 40, 6)}${ceye(72, 40, 6)}${both(O(80, 52, 4.6, 2.8, "#f7a8b4"))}${P("M54 53Q60 49 66 53Q68 65 60 66Q52 65 54 53Z", INK, INK, 1)}${F("M56 61Q60 57 64 61Q63 65 60 65Q57 65 56 61Z", "#ef7f8d")}${L("M43 29Q47 26 51 28M69 28Q73 26 77 29", c.line, 2)}</g>`; },

  // ── Lich — undead king-sorcerer: bare skull under a jewelled crown, high collar, both hands round a soul orb ──
  lich: (c) => { const D = deepen(c.shade, 0.3), T = tint(c.body, 0.5); return `
    ${floorShadow(60, 107, 36)}
    ${P(sym("60 42 C70 36 84 32 96 26 C98 42 92 56 82 62 L60 62"), RED, REDL)}
    <g class="breathe">${P(sym("60 50 C76 50 86 58 88 70 L94 104 Q84 109 77 105 Q68 109 60 106"), c.body, c.line)}${P(sym("60 56 L70 53 L74 106 Q66 108.6 60 106"), D, c.line, 2)}${L("M53 56V104M67 56V104", GOLD, 2)}${L("M80 78L84 103M40 78L36 103", c.shade, 2.2)}
      ${P(sym("60 60 L66 52 L82 52 L90 62 Q76 66 68 72 L60 80"), T, c.line, 2)}${O(60, 64, 4, 4.6, SOUL, SOULL, 2)}</g>
    ${both(P("M82 60C94 66 100 78 98 90C92 98 82 96 76 92L74 82C78 82 82 80 80 74Z", c.body, c.line) + L("M80 92L70 90M80 89L69 86M81 86L71 82", BONEL, 4.4) + L("M80 92L70 90M80 89L69 86M81 86L71 82", BONE, 2.4) + P("M78 80L87 95Q82 99 76 96L73 82Z", GOLD, GOLDL, 1.8))}
    ${O(60, 87, 15, 15, SOUL).replace("/>", ' opacity=".25"/>')}${O(60, 87, 10, 10, SOUL, SOULL)}${F("M60 80C56 84 64 87 60 94C68 90 66 84 60 80Z", SOULL)}${O(56, 82.6, 2.4, 1.8, "#fff")}
    <g class="head-tilt">${P(sym("60 18 C76 18 83 27 81 38 C80 45 75 46 73 48 L72 56 Q66 60 60 60"), BONE, BONEL)}${both(socket(69, 37.6, 6) + L("M62 32L77 28.6", BONEL, 2.4))}${F("M60 44L62.8 49H57.2Z", INK)}${L("M50 53Q60 56 70 53M55 52v4.6M60 53v5M65 52v4.6", BONEL, 1.7)}
      ${P(sym("60 7.6 L66 17 L74 9 L77 18 L86 13 L81 29 Q70 25 60 25"), GOLD, GOLDL)}${O(60, 20, 2.6, 3, RED, REDL, 1.2)}${both(O(71, 21, 2, 2.2, "#69b7f0", "#205a86", 1.2))}</g>`; },

  // ── Vampire — small count sweeping his cape wide: swept-back hair with a widow's peak, pointed ears, fangs, red lining ──
  vampire: (c) => { const S = "#f1eaf2", SL = "#7b6a86", H = "#34303f", HL = "#15131c"; return `
    ${floorShadow(60, 107, 36)}
    <g class="tail-wag">${P(sym("60 46 C84 46 100 44 112 32 C115 56 110 78 104 98 Q97 92 91 101 Q83 95 77 103 L60 103"), c.body, c.line)}${F(sym("60 56 C82 56 98 54 107 44 C109 62 105 78 101 91 Q95 88 90 95 Q83 90 77 97 L60 97"), RED)}${both(L("M80 60Q92 74 91 94M76 64Q80 80 77 96", REDL, 1.8))}</g>
    ${both(P("M61 88L72 88L71 101H61Z", H, HL) + P("M61 100H72Q80 102 78 108H61Z", "#26232e", HL))}
    <g class="breathe">${P(sym("60 52 C72 52 77 60 76 72 L74 92 L60 94"), H, HL)}${P(sym("60 52 L69 53 L67 72 L60 86"), "#fff", HL, 1.8)}${P(sym("60 74 L66 66 L70 68 L68 84 L60 88"), c.shade, c.line, 1.8)}${O(60, 79, 1.3, 1.3, GOLD)}${P("M52 56L60 60L68 56V65L60 61L52 65Z", RED, REDL, 1.8)}${O(60, 60.6, 2.4, 2.6, GOLD, GOLDL, 1.4)}</g>
    ${both(P("M74 58C86 60 94 58 102 53L106 60C98 68 86 72 76 72Z", H, HL) + P("M101 51Q108 46 111 52Q112 60 105 62Z", S, SL, 1.8))}
    ${both(P("M66 60L80 38L95 34C94 48 84 60 70 64Z", c.shade, c.line))}
    <g class="head-tilt">${both(P("M78 32L91 24Q91 38 79 43Z", S, SL, 2))}${P(sym("60 12 C76 12 83 22 82 36 C81 49 72 57 60 58"), S, SL)}
      ${P(sym("60 7.4 C80 7 88 22 83 38 C81 30 78 24 73 21 C68 20 64 23 60 31"), H, HL)}${L("M50 13Q42 17 40 25M70 13Q78 17 80 25", "#716a86", 2)}
      ${both(ceye(69.6, 37, 4.2) + L("M64 32Q70 28.6 76 31", H, 2.6) + O(75, 45, 3, 1.8, "#f0a3b2"))}${L("M50 47Q60 53 70 47", SL, 2)}${both(P("M63.4 49.8l4-1.2-1.4 6Z", TOOTH, SL, 1.1))}</g>`; },

  // ── Mummy — wrapped head to toe with overlapping bandages, bright eyes in the gap, loose end trailing, arms held out ──
  mummy: (c) => { const b = tint(c.body, 0.5), m = c.shade, D = deepen(c.shade, 0.55); return `
    ${floorShadow(60, 107, 34)}
    <g class="tail-wag">${P("M78 78C90 80 96 88 104 86C110 85 113 90 111 96L106 93L104 99C94 100 86 92 76 90Z", c.body, c.line)}${L("M86 83l-2 7", m)}</g>
    ${both(P("M61 84H79C80 92 79 97 79 100Q87 102 85 108H62Z", b, c.line) + L("M62 91Q71 95 79 91M62 98Q71 102 80 99", m, 2.2))}
    ${P("M44 58C30 56 22 60 14 62C8 64 7 72 13 75C24 78 36 76 46 74Z", b, c.line)}${L("M20 61Q18 68 22 76M29 58.6Q26 66 31 76M38 58Q35 66 40 75M13 66l5 1", m, 2.2)}
    ${P("M76 58C90 50 98 48 105 46C112 45 114 52 109 56C100 64 88 70 76 74Z", b, c.line)}${L("M100 48Q103 54 104 59.6M91 51Q95 58 95 65.4M82 55Q87 62 86 69.6M107 50l-4 1", m, 2.2)}
    <g class="breathe">${P(sym("60 50 C74 50 81 56 81 66 C82 78 82 84 80 90 Q70 94 60 94"), b, c.line)}${L("M40 64Q58 72 80 60M39 73Q60 82 81.4 70M39 82Q60 90 81.6 80M41 90Q58 90 70 84M52 52Q62 62 80 66", m, 2.2)}${F("M39.4 74Q60 83 81.2 71.4L81.4 79Q60 89 39.4 81Z", tint(c.body, 0.15), 0.75)}</g>
    <g class="head-tilt">${P(sym("60 8 C79 8 87 20 86 34 C86 49 76 57 60 57"), b, c.line)}${L("M41 18Q60 26 82 18M36 25Q56 32 68 24M52 9Q66 17 82 17M35 47Q60 56 84 45M44 55Q60 50 78 53M36 44Q50 48 58 46", m, 2.2)}
      ${P("M35 31Q46 26 60 28.6Q76 26 85.6 30L85 42Q74 45 60 42.6Q46 46 35 42Z", D, c.line, 2)}${both(soul(70.6, 35.6, 5, 5.4, "#ffe27a"))}
      ${P("M70 9C74 6 80 8 86 7.4C84 12 87 14 92 15C86 19 80 18 76 13Z", b, c.line, 2)}</g>`; },

  // ── Wraith — flowing hooded cloak with nobody inside: two lights in the dark, smoky claws reaching from the sleeves (float) ──
  wraith: (c) => { const D = deepen(c.shade, 0.35), V = "#1b1e29", claw = (d) => L(d, c.line, 5.4) + L(d, SOUL, 2.6); return `
    ${floorShadow(56, 109, 24)}
    <g class="tail-wag">${P("M44 78C34 88 28 94 12 96C18 100 24 101 30 100C26 105 22 107 16 108C30 111 44 108 52 102C52 106 50 108 48 110C62 108 74 100 78 88Z", c.shade, c.line)}</g>
    <g class="breathe">${P("M60 34C78 38 88 52 88 70C90 80 96 86 104 88C98 94 90 94 84 91C86 98 90 101 96 103C84 107 74 102 69 95C66 100 62 103 56 104C58 100 57 97 55 95C49 99 42 100 34 97C40 92 40 84 38 74C34 60 42 40 60 34Z", c.body, c.line)}${F("M60 56C70 66 68 84 60 92C52 84 50 68 60 56Z", D)}${L("M76 62Q80 78 90 88M46 64Q48 80 44 92M69 80Q70 90 76 97", c.shade, 2.4)}</g>
    ${claw("M20 58L12 52M20 58L8 60M21 60L11 68M23 62L18 71M100 50L107 42M100 50L112 50M100 53L111 58M98 55L103 64")}
    ${P("M44 50C34 50 28 48 22 46L14 62C20 66 24 66 28 65L26 72C38 72 46 68 50 62Z", c.body, c.line)}${P("M76 48C86 46 92 42 97 37L107 52C102 57 98 58 94 58L97 65C86 68 76 64 72 60Z", c.body, c.line)}${F("M22 47L15 61Q21 61 23 55Q24 50 22 47ZM97 38L106 51.4Q99 53 97 47Q96 42 97 38Z", V)}
    <g class="head-tilt">${P("M58 14C52 10 46 9 40 10C46 6.6 60 5.6 70 11C84 18 90 32 86 48C83 60 74 66 61 66C46 66 37 58 35 46C33 32 42 18 58 14Z", c.body, c.line)}${P("M60 22C74 22 80 32 78 44C76 54 70 59 60 59C50 59 44 54 42 44C41 32 47 22 60 22Z", V, c.line, 2.2)}${F("M60 53C68 53 74 48 77 40C78 50 72 58 60 58C49 58 43 50 43 40C46 48 52 53 60 53Z", D, 0.7)}
      ${both(soul(69, 40, 4.8, 5.4))}${L("M52 13Q40 22 40 36M82 26Q86 36 83 46", c.shade, 2.2)}</g>`; },

  // ── Banshee — wailing fairy woman: hair and dress streaming in the wind, hands to her cheeks, mouth open in a long cry (float) ──
  banshee: (c) => { const S = "#e6f1ee", SL = "#5f8580", T = tint(c.body, 0.55); return `
    ${floorShadow(56, 109, 22)}
    <g class="tail-wag">${P("M44 16C60 5 82 8 92 20C100 18 108 20 114 14C113 24 106 29 99 30C104 35 109 36 113 34C111 43 104 46 97 45C101 51 107 54 112 53C107 62 98 63 91 60C94 68 99 72 104 73C95 78 84 74 78 66L40 60C34 44 34 26 44 16Z", c.shade, c.line)}${L("M80 18Q92 26 104 23M84 28Q92 38 103 40M84 40Q90 52 102 57M80 50Q84 64 92 70", c.body, 2.2)}</g>
    <g class="breathe">${P("M56 54C70 54 76 62 76 72C78 84 86 92 98 94C92 100 84 100 78 97C80 102 84 105 88 106C78 109 68 106 62 100C60 104 56 107 50 108C52 104 50 101 48 98C44 102 38 104 32 102C38 94 38 84 38 74C38 62 44 54 56 54Z", T, c.line)}${F("M58 62C68 74 70 86 78 95C70 98 64 94 61 90C58 96 54 99 50 100C54 86 58 74 58 62Z", c.body)}${P("M40 76Q56 83 76 75L77.4 82Q58 90 39.6 83Z", c.shade, c.line, 2)}</g>
    <g class="head-tilt">${P("M56 12C74 11 82 22 81 36C80 52 70 60 56 60C42 60 32 52 32 36C31 22 40 12 56 12Z", S, SL)}
      ${P("M57 8C74 7 86 18 84 36C78 34 73 28 70 20C62 28 44 30 35 40C28 48 30 58 24 66C18 54 22 22 40 13C46 9 52 8 57 8Z", c.shade, c.line)}${L("M66 13C54 24 38 24 30 40", c.body, 2.2)}
      ${`<g class="blink">${O(48, 36, 5.4, 6.2, INK)}${O(68, 36, 5.4, 6.2, INK)}${O(48, 37, 2.6, 3, SOUL)}${O(68, 37, 2.6, 3, SOUL)}${O(46.6, 33.6, 1.5, 1.5, "#fff")}${O(66.6, 33.6, 1.5, 1.5, "#fff")}</g>`}${L("M42 28.6L51 26M65 25.6L74 28", c.line, 2)}
      ${F("M44 43C41 48 42 52 45 52C48 52 48 47 44 43ZM72 43C69 48 70 52 73 52C76 52 76 47 72 43Z", "#7fd0f2")}${P("M58 44C64 44 66 49 65 53.6C64 58 61 59 58 59C55 59 52 58 51 53.6C50 49 52 44 58 44Z", "#4b2440", SL, 1.8)}${F("M53.6 55Q58 51 62.6 55Q61 58 58 58Q55 58 53.6 55Z", "#d8768c")}</g>
    ${P("M42 66C32 72 24 68 24 58C24 50 28 46 33 45Q38 46 37 52C36 56 38 58 44 58Z", T, c.line)}${P("M30 50L33 39Q36 36 37 40L38 44L41 42Q43 43 42 48L38 56Q31 57 30 50Z", S, SL, 1.8)}${P("M70 66C80 72 92 68 91 58C91 50 87 46 82 45Q77 46 78 52C79 56 77 58 70 59Z", T, c.line)}${P("M85 50L82 39Q79 36 78 40L77 44L74 42Q72 43 73 48L77 56Q84 57 85 50Z", S, SL, 1.8)}`; },

  // ── Ghoul — bony graveyard scavenger crouched on its haunches, bat ears, enormous grin, hugging a big bone ──
  ghoul: (c) => { const T = tint(c.body, 0.45), D = deepen(c.shade, 0.2); return `
    ${floorShadow(60, 107, 42)}
    ${both(P("M66 88C78 74 92 66 99 72C105 78 98 90 91 97L104 101Q109 107 102 108L74 108C68 104 66 98 66 88Z", c.shade, c.line) + L("M90 108v-3.4M96 108v-3.4M102 107l-2-3", c.line, 1.6))}
    <g class="breathe">${P(sym("60 48 C78 48 86 58 82 72 C80 82 80 92 76 100 L60 102"), c.body, c.line)}${F(sym("60 60 C70 60 72 70 70 80 C68 92 66 97 60 97"), T)}${L("M49 72Q54 75 58 73M71 72Q66 75 62 73M50 79Q54 82 58 80M70 79Q66 82 62 80", c.shade, 2.2)}</g>
    ${P("M26 91C20 86 25 78 31 81C32 75 41 76 40 83L80 78C78 71 87 68 90 74C96 71 101 79 95 84C98 90 89 95 85 90L44 95C45 102 35 104 33 98C26 100 22 95 26 91Z", BONE, BONEL)}
    ${both(P("M78 56C92 58 100 68 95 78C92 85 84 87 79 88L74 80C80 78 84 74 80 70L72 68Z", c.body, c.line))}${P("M44 78L52 77Q55 80 52 83Q56 86 52 89Q54 94 48 94L41 92ZM76 74L68 75Q65 78 68 81Q64 84 68 87Q66 92 72 92L79 90Z", c.body, c.line, 2)}
    <g class="head-tilt">${both(P("M74 28C82 16 96 10 110 12C110 26 100 38 82 44Z", c.body, c.line) + F("M82 30C88 22 96 17 104 17C102 26 95 33 84 37Z", D))}
      ${P(sym("60 10 C76 10 86 20 87 34 C88 48 76 58 60 58"), c.body, c.line)}${L("M56 10Q54 6.8 50 7.6M61 10V6.8M66 10.6Q68 7.4 71 8.6", c.line, 2.2)}
      ${both(O(71, 30, 8.4, 7.6, D) + soul(70.4, 30.4, 5, 5.2, "#ffe27a") + L("M63 22.6Q70 19 79 23.6", c.line, 2.4))}${F("M57 36.6L59 40H55.6ZM63 36.6L61 40H64.4Z", c.line)}
      ${P("M37 41Q60 50 83 41C82 51 73 55 60 55C47 55 38 51 37 41Z", "#5a1f33", c.line, 2)}${F("M40.6 43.6L44 49L48 45.6L52 51L56 46.8L60 51.6L64 46.8L68 51L72 45.6L76 49L79.4 43.6Q60 49 40.6 43.6Z", TOOTH)}</g>`; },

  // ── Revenant — restless one climbing back out of its grave: ragged coat and scarf, broken shackle, lantern held high ──
  revenant: (c) => { const T = tint(c.body, 0.45), D = deepen(c.shade, 0.2), E = "#5d4632", EL = "#2b1e13", ST = "#8d939f", STL = "#474c57"; return `
    ${floorShadow(60, 108, 46)}
    ${P("M12 100V46C12 28 22 20 36 20C50 20 60 28 60 46V100Z", ST, STL)}${F("M17 96V48C17 34 24 26 34 25C26 32 24 42 24 54V96Z", "#b4bac5")}${L("M36 30V46M29 36H43M50 62L45 68L49 74", STL, 2.6)}
    ${P("M12 52Q18 48 20 54Q26 54 23 60Q18 66 12 62Z", "#6f9a4a", "#33501f", 1.8)}
    <g class="breathe">${P("M52 58C66 54 80 56 86 64C90 76 90 92 92 102L38 102C40 86 42 68 52 58Z", c.shade, c.line)}${P("M58 60L68 74L78 60L82 102H52Z", D, c.line, 2)}${L("M60 82L74 84M58 90L76 93", c.shade, 2)}${L("M48 76L45 96M87 76L89 94", D, 2)}</g>
    ${P("M50 62C38 66 30 76 28 90L40 96C44 86 50 80 56 76Z", c.shade, c.line)}${P("M27 88L41 93L40 99Q30 102 25 96Z", IRON, IRONL, 2)}${L("M27 97Q22 99 20 103", IRONL, 4)}${L("M27 97Q22 99 20 103", IRON, 1.8)}${P("M27 97L40 99Q46 101 47 106L40 105L36 108L31 105L25 107Q23 101 27 97Z", c.body, c.line, 2)}
    ${P("M80 62C92 60 97 50 99 40L110 42C110 58 102 74 88 80Z", c.shade, c.line)}${P("M96 40L95 28Q96 23 100 25L104 23Q109 22 112 26L111 40Q104 45 96 40Z", c.body, c.line)}${L("M100 26v5M105 25v5", c.line, 1.5)}
    <g transform="translate(0 13)"><g class="tail-wag">${P("M100 34V28Q104 22 108 28V34", "none", IRONL, 2.2)}${O(104, 45, 9.6, 12, "#ffe27a").replace("/>", ' opacity=".35"/>')}${P("M97 36H111L112.4 54H95.6Z", "#fff0a8", IRONL)}${P("M95 54H113V58H95ZM96 36L100 31.6H108L112 36Z", IRON, IRONL, 2)}${F("M104 40C99 46 100 52 104 52C108 52 109 46 104 40Z", "#ff9d2e")}</g></g>
    <g class="head-tilt">${P("M50 54Q68 64 86 53L89 62Q82 68 74 68L78 82L69 80L64 84L62 68Q54 67 48 63Z", RED, REDL)}
      ${P("M66 12C82 11 91 22 90 36C89 50 80 58 67 58C54 58 45 50 45 36C44 22 52 12 66 12Z", c.body, c.line)}${P("M46 34C40 24 44 14 54 13L54 7.6L62 11L68 6.6L73 11.6L82 9.6L82 16C92 20 94 28 90 36L84 27L78 30L73 23L65 29L59 23L53 31Z", D, c.line)}
      ${O(58, 38, 7, 7, D)}${O(77, 38, 7, 7, D)}${soul(58, 38, 4.4, 4.8)}${soul(77, 38, 4.4, 4.8)}${L("M64 45.6Q67.6 43.6 71 45.6", c.line)}${L("M56 50.4Q67 55 79 50.4M61 50.4v3.4M66 51.4v3.6M71 51.6v3.4M75.4 50.4v3", c.line, 1.7)}${L("M48 44l6 2", T, 2)}</g>
    ${P("M8 107C8 98 18 96 26 99C34 94 44 95 50 99C60 94 72 94 80 99C90 94 104 95 111 104Q113 109 108 110H12Q8 110 8 107Z", E, EL)}${L("M20 104l5-1M40 105l6-1M62 103l6 1M84 105l6-1M98 103l4 1", "#8d6d4f", 2.2)}`; },

  // ── Wight — barrow king in a burial shroud: long white hair, gold circlet and torc, cold eyes, hands resting on a runed sword ──
  wight: (c) => { const S = tint(c.body, 0.72), D = deepen(c.shade, 0.25), H = "#eef0f4", HL = "#7f8798"; return `
    ${floorShadow(60, 107, 34)}
    <g class="breathe">${P(sym("60 42 C80 42 90 52 92 66 C94 82 97 94 98 104 L91 101 L86 107 L79 102 L73 107 L67 103 L60 107"), c.body, c.line)}${P(sym("60 50 C68 50 72 58 73 70 L76 104 L73 107 L67 103 L60 107"), D, c.line, 2)}${L("M84 66Q90 84 90 98M36 66Q30 84 30 98M80 74L82 100M40 74L38 100", c.shade, 2.4)}</g>
    ${both(P("M86 58C94 66 94 78 86 83C80 86 74 82 68 80L69 73C74 74 78 72 76 66Z", c.body, c.line))}
    ${P("M56 78H64V104L60 110L56 104Z", IRON, IRONL)}${L("M60 84V103", "#e4e9f1", 1.8)}${L("M58.6 88l3 2-3 2M61.4 96l-3 2 3 2", SOULL, 1.5)}${P("M46 74Q60 78 74 74V79Q60 83 46 79Z", GOLD, GOLDL, 2)}${P("M57 64H63V76H57Z", WOOD, WOODL, 2)}${O(60, 62.6, 4, 3.6, GOLD, GOLDL, 1.8)}
    ${P("M50 70Q48 65 53 65L64 66Q67 68 64 70.4Q66 74 62 75L53 75.6Q49 75 50 70Z", S, c.line, 2)}${L("M55 68.6L63 69.6M54.6 72L62 72.4", c.line, 1.4)}
    <g class="head-tilt">${P(sym("60 9 C78 8 86 20 85 34 C85 48 90 56 87 72 C81 70 77 64 76 58 L73 66 L68 54 L60 54"), H, HL)}${both(L("M80 30C80 46 84 56 84 66", HL, 1.6))}
      ${P(sym("60 17 C72 17 77 25 76 34 C75 44 70 48 68 54 Q64 58 60 58"), S, c.line)}${F(sym("60 57 C64 57 67 54 68.4 50 C70 46 73 42 74 38 C70 42 67 44 66 50 Q63 53 60 53"), c.shade, 0.6)}
      ${both(O(68, 35, 6.2, 5.4, D) + soul(67.6, 35.4, 3.8, 4, "#9fe6ff") + L("M62.6 30.4L74 27.6", HL, 3))}${L("M60 37L58.4 42.6H61.6M54 49.6Q60 47.4 66 49.6", c.line)}
      ${P("M41 24Q60 17 79 24L79 30Q60 23 41 30Z", GOLD, GOLDL, 2)}${P("M55 21L60 13L65 21L60 28Z", "#7fd4ff", "#235f8a", 1.8)}</g>`; },

  // ── Draugr — stout Norse barrow guard: spectacle helmet, braided beard, round painted shield and bearded axe ──
  draugr: (c) => { const T = tint(c.body, 0.35), D = deepen(c.shade, 0.25), B = "#d9dde5", BL = "#717a8b", LE = "#7a5333", LEL = "#38230f"; return `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${P("M94 24L99 23L103 104H97Z", WOOD, WOODL)}${P("M95 26C86 22 80 24 76 20C74 32 76 44 83 50C86 46 90 42 96 42Z", IRON, IRONL)}${L("M79 25C78 34 80 41 84 46", "#e9edf4", 2)}${P("M99 26L107 24V40L100 39Z", IRON, IRONL)}</g>
    ${both(P("M62 88L80 86L80 99H62Z", c.shade, c.line) + P("M61 97L80 95Q90 101 87 108H61Z", LE, LEL) + L("M66 97L78 102M78 96L67 102", "#d2ad78", 1.8))}
    <g class="breathe">${P(sym("60 48 C78 48 88 56 87 70 L88 94 L80 91 L74 97 L67 92 L60 97"), c.shade, c.line)}${P("M33 78Q60 85 87 77V84Q60 92 33 85Z", LE, LEL)}${P("M54 80H66V91H54Z", GOLD, GOLDL, 2)}${P(sym("60 48 C76 47 86 51 90 60 L84 61 L84 67 L77 64 L73 70 L67 64 L60 69"), "#8f7a63", "#40301f")}</g>
    ${P("M80 56C92 58 100 64 106 70Q111 76 106 81Q99 85 93 81L78 74Z", c.body, c.line)}${L("M98 73L107 74M97 77.6L105 78.6", c.line, 1.5)}
    ${O(31, 78, 21, 21, D, c.line)}${F("M31 58.4A19.6 19.6 0 0 1 50.6 78H31ZM31 97.6A19.6 19.6 0 0 1 11.4 78H31Z", T)}${O(31, 78, 20, 20, "none", IRONL, 4.4)}${O(31, 78, 20, 20, "none", IRON, 1.8)}${O(31, 78, 6, 6, IRON, IRONL)}${O(29.4, 76, 1.8, 1.6, "#fff")}
    <g class="head-tilt">${P(sym("60 18 C76 18 82 28 81 38 C80 48 72 54 60 54"), c.body, c.line)}
      ${P(sym("60 47 C66 43 72 47 80 38 C84 50 78 60 72 64 L69 71 L65 68 L65 80 L60 85"), B, BL)}${L("M55 70Q60 73 65 70M55 76Q60 79 65 76M46 50Q50 58 53 62M74 50Q70 58 67 62", BL)}${P("M54.4 52Q60 50 65.6 52Q64 56.4 60 56.4Q56 56.4 54.4 52Z", "#3c2030", BL, 1.4)}
      ${both(O(70, 37, 6.4, 6, D) + soul(70, 37, 4, 4.2, "#9fe6ff"))}
      ${P(sym("60 7 C76 7 86 18 85 33 L60 33"), IRON, IRONL)}${P(sym("60 7 L63 7 L63.6 48 L60 50"), GOLD, GOLDL, 1.8)}${L("M35 30H85", IRONL, 6.4)}${L("M36 30H84", GOLD, 3.2)}${both(L("M64 33Q63 45 71 45.6Q78.6 45 78 33", IRONL, 4.4) + L("M64 33Q63 45 71 45.6Q78.6 45 78 33", IRON, 2) + O(74, 20, 1.6, 1.6, IRONL))}</g>`; },

  // ── Specter — see-through apparition dragging its old chains and padlock, sorrowful kind eyes, two streaming tails (float) ──
  specter: (c) => { const T = tint(c.body, 0.5), ch = "M30 62C40 74 74 80 92 62", link = (d) => L(d, IRONL, 6) + `<path d="${d}" fill="none" stroke="${IRON}" stroke-width="3" stroke-dasharray="5 2.6"/>`; return `
    ${floorShadow(60, 109, 22)}
    <g class="tail-wag" opacity=".78">${P("M40 72C34 88 26 92 14 92C18 100 28 102 36 99C36 104 33 107 29 110C44 110 54 102 58 94C62 102 70 107 80 106C77 103 76 100 77 97C86 101 98 100 106 92C94 92 86 86 82 72Z", c.shade, c.line)}</g>
    <g class="breathe" opacity=".86">${P("M60 7C80 7 90 20 90 38C90 48 96 54 104 58C108 64 104 72 96 71C90 71 87 68 85 66C86 78 84 88 76 94C70 88 64 88 60 93C56 88 50 88 44 94C36 88 34 78 35 66C33 68 30 71 24 71C16 72 12 64 16 58C24 54 30 48 30 38C30 20 40 7 60 7Z", c.body, c.line)}${F("M60 13C74 13 82 22 82 36C82 52 74 62 60 62C46 62 38 52 38 36C38 22 46 13 60 13Z", T)}${L("M46 76Q46 84 49 87M60 72V84M74 76Q74 84 71 87", T, 2.4)}</g>
    <g class="head-tilt">${both(O(70.4, 36, 7.4, 8.8, INK) + `<g class="blink">${O(70, 37.4, 4, 5, SOUL)}${O(68.6, 34.6, 1.6, 1.8, "#fff")}</g>` + L("M64 24.6Q70 22 77 27.6", c.line, 2.2))}${L("M53 52Q60 48.6 67 52", c.line, 2.2)}</g>
    ${link(ch)}${link("M61 74V84")}${P("M55 84V81Q61 74 67 81V84", "none", IRONL, 2.6)}${P("M52 84H70V97Q61 101 52 97Z", GOLD, GOLDL)}${O(61, 89.6, 2, 2, GOLDL)}${L("M61 90V94", GOLDL, 2)}
    ${both(P("M88 57Q95 54 99 59Q101 66 95 68Q88 67 86 63Z", T, c.line, 1.8))}`; },

  // ── Poltergeist — noisy prankster wisp with a cheeky grin, whirling a teacup, a book and a spoon round itself (float) ──
  poltergeist: (c) => { const T = tint(c.body, 0.45); return `
    ${floorShadow(60, 109, 20)}
    ${`<ellipse cx="60" cy="64" rx="49" ry="17" fill="none" stroke="${T}" stroke-width="2.4" stroke-dasharray="16 7" stroke-linecap="round" transform="rotate(-12 60 64)" opacity=".8"/>`}
    <g class="breathe">${P("M52 26C46 20 48 11 57 7.6C56 12 59 14 62 15C64 12 63 9 61 7C72 9 77 18 73 25C86 30 92 42 90 56C89 74 80 82 74 88C69 93 71 98 77 99C71 106 60 105 57 97C56 92 57 89 55 86C40 84 31 72 31 56C30 42 38 31 52 26Z", c.body, c.line)}${F("M86 50C86 68 76 78 69 84C63 90 63 96 67 100C62 101 60 98 60 94C60 88 62 84 66 80C76 72 82 62 86 50Z", c.shade)}${F("M36 50C37 40 43 34 51 32C45 38 43 46 43 54C39 58 36 56 36 50Z", T)}</g>
    <g class="tail-wag">${P("M7 62L9 48L27 50L25 65C21 71 9 70 7 62Z", "#fff", "#5f86b5")}${P("M26 53Q34 53 32 59Q30 63 25 61", "none", "#5f86b5", 2.6)}${L("M9 56L25 58", "#5f86b5", 2)}</g>
    <g class="tail-wag">${P("M88 40L105 32L112 50L95 58Z", RED, REDL)}${P("M91 56L108 48L112 50L95 58Z", BONE, REDL, 1.6)}${L("M95 42L103 38.4M97 46L103 43.4", GOLD, 2)}</g>
    <g class="tail-wag">${L("M86 88L100 78", IRONL, 5)}${L("M86 88L100 78", IRON, 2.4)}${`<g transform="rotate(-36 104 75)">${O(104, 75, 6.6, 4.6, IRON, IRONL)}</g>`}</g>
    ${P("M36 62C28 60 24 66 28 71C33 76 40 74 43 70ZM84 58C91 53 98 57 96 63C93 69 85 70 80 67Z", c.body, c.line)}
    <g class="head-tilt">${ceye(50, 46, 5.6)}${ceye(71, 45, 5.6)}${L("M43 38L54 35.6M66 35L78 36.6", c.line, 2.8)}${P("M43 58Q60 64 79 56C78 70 70 75 61 75C52 75 45 70 43 58Z", "#6e1f35", c.line, 2)}${F("M46.6 60Q60 64.6 75.6 58.6L74.6 63Q60 68 48 64Z", TOOTH)}${P("M56 70C58 66 68 66 69 70C70 78 67 82 63 82C58 82 56 77 56 70Z", "#ee7f8a", "#8b2e3a", 1.8)}${both(O(83, 55, 3.6, 2.2, "#f28d7c"))}</g>`; },

  // ── Bone Dragon — walking dragon skeleton: horned skull, vertebra neck and tail, open ribs, wing fingers with torn webbing ──
  bonedragon: (c) => { const b = tint(c.body, 0.4), l = c.line, D = deepen(c.shade, 0.15), bone = (d, w = 4.4) => tube(d, b, l, w), beads = (a) => a.map(([x, y, r]) => O(x, y, r, r, b, l, 2)).join(""); return `
    ${floorShadow(58, 107, 44)}
    ${bone("M34 72L42 86L38 100")}${bone("M72 70L66 86L70 100")}
    <g class="tail-wag">${beads([[33, 68, 4.6], [27, 73, 4.2], [21, 78, 3.8], [15.6, 83, 3.4]])}${P("M15 85L7 82L9 90L6.6 98L15 95L21 89Z", b, l, 2)}</g>
    <g class="tail-wag">${P("M62 56C56 50 48 42 44 34L52 9C38 8 22 12 8 22C15 25 19 30 19 36C14 38 10 42 7 48C15 47 21 50 24 56C22 60 21 63 22 67C30 62 42 62 52 66Z", c.shade, l, 2)}${F("M30 24C34 22 37 24 35 28C32 31 28 29 30 24ZM30 46C34 45 36 48 33 51C29 52 27 49 30 46Z", "#141b24", 0.6)}
      ${bone("M52 9L8 22", 2.6)}${bone("M52 9C40 20 22 34 7 48", 2.6)}${bone("M52 9C46 28 34 48 22 67", 2.6)}${bone("M62 58L44 34L52 9", 4.2)}${beads([[44, 34, 3.6], [52, 9.6, 3.4]])}${P("M52 7L57 5L55 11Z", BONE, BONEL, 1.6)}</g>
    <g class="breathe">${bone("M36 66C46 54 66 52 80 62", 6)}${[[44, 60, 86], [52, 57, 88], [60, 56.6, 88], [68, 57.6, 85]].map(([x, y, e]) => bone(`M${x} ${y}C${x - 9} ${y + 12} ${x - 5} ${e - 4} ${x + 3} ${e}`, 3)).join("")}${bone("M44 84Q58 92 76 82", 3.4)}
      ${beads([[42, 61, 3.6], [51, 57, 3.6], [60, 55.6, 3.6], [69, 57, 3.6]])}</g>
    ${O(34, 68, 7, 6.4, b, l)}${bone("M34 70L26 84L32 98")}${O(26, 84, 3.8, 3.8, b, l, 2)}${P("M27 97Q34 93 42 101L45 107H27Q24 102 27 97Z", b, l, 2)}${O(80, 66, 7, 6.6, b, l)}${bone("M80 68L86 84L80 98")}${O(86, 84, 3.8, 3.8, b, l, 2)}${P("M76 97Q84 93 92 101L95 107H76Q73 102 76 97Z", b, l, 2)}${L("M33 107v-3M39 107v-3M83 107v-3M89 107v-3", l, 1.5)}
    <g class="head-tilt">${beads([[83, 60, 4.6], [84, 52, 4.4], [82, 44, 4.4]])}${P("M78 24C68 20 60 12 60 7.4C70 8 80 12 86 20Z", BONE, BONEL, 2)}${P("M88 20C82 14 80 10 81 6.8C89 9 95 14 97 21Z", BONE, BONEL, 2)}
      ${P("M80 44C84 50 96 50 106 46L108 41L90 38Z", b, l)}${P("M72 32C73 21 84 17 93 20C100 23 104 28 111 31C115 35 113 41 108 42L104 45L101 41L97 45L94 41L90 45C84 45 76 44 72 32Z", b, l)}${F("M76 28C79 22 86 20 92 22C86 23 81 27 80 33Q76 32 76 28Z", "#fff", 0.55)}
      ${socket(89, 31, 5.4)}${L("M83 24.6L94 26", l, 2.4)}${O(108, 34.6, 1.8, 1.3, l)}</g>`; },

  // ── Death Knight — full dark plate in the coat's colour: horned great helm, spiked shoulders, torn cape, planted greatsword ──
  deathknight: (c) => { const D = deepen(c.shade, 0.35), T = tint(c.body, 0.35), CL = "#9fe6ff"; return `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${P(sym("60 44 C82 44 92 56 94 72 C98 88 104 96 108 100 L99 99 L97 107 L89 100 L83 106 L76 98 L60 100"), "#8c2634", "#43101a")}${both(L("M88 70Q92 88 98 97", "#43101a", 2))}</g>
    ${both(P("M62 84L78 82L79 98H63Z", c.shade, c.line) + P("M62 96L79 95Q88 100 87 108H62Z", c.body, c.line) + P("M63 86Q71 80 79 86L77 94Q71 97 65 94Z", c.body, c.line, 2))}
    <g class="breathe">${P(sym("60 48 C76 48 84 56 82 68 L78 86 L60 90"), c.body, c.line)}${P(sym("60 56 L72 58 L70 72 L60 80"), T, c.line, 1.8)}${L("M60 57V79", c.line)}${P("M41 78Q60 85 79 78L81 90L73 92L70 99L60 94L50 99L47 92L39 90Z", D, c.line, 2)}${L("M60 83V93M50 81L48 91M70 81L72 91", c.line, 1.6)}</g>
    ${both(P("M76 56C90 58 96 66 92 76C88 83 78 84 68 82L67 74C74 75 80 73 78 68Z", c.shade, c.line) + P("M72 60C72 50 84 46 93 52L100 42L99 56L108 54L100 64C96 70 80 70 72 60Z", c.body, c.line) + L("M77 59Q86 55 95 61", T, 2.2))}
    ${P("M56 78H64V100L60 109L56 100Z", IRON, IRONL)}${L("M60 82V100", CL, 2)}${P("M44 72L60 74L76 72L79 77L60 80L41 77Z", D, c.line, 2)}${P("M57 60H63V74H57Z", WOOD, WOODL, 1.8)}${O(60, 60, 4, 4, CL, "#235f8a", 1.8)}${P("M52 64H66Q69 67 66 69Q68 72 65 74H53Q50 69 52 64Z", c.body, c.line, 2)}${L("M55 69H65", c.line, 1.5)}
    <g class="head-tilt">${both(P("M78 26C90 26 96 18 95 7C105 14 108 28 98 36C91 41 84 40 78 38Z", BONE, BONEL) + L("M93 20l7 3M89 26l5 6", BONEL, 1.6))}
      ${P(sym("60 8 C78 8 86 20 85 34 L82 52 L70 60 L60 62"), c.body, c.line)}${P(sym("60 33 L79 27 L78 40 L66 43 L65 58 L60 60"), "#14161f", c.line, 2)}${both(soul(70.6, 35.6, 4.4, 3.6, CL) + L("M72 48L79 46M71 53L78 51", c.line, 1.8))}
      ${P(sym("60 7 L63.6 8 L64 26 L60 36"), T, c.line, 1.8)}${L("M42 20Q46 13 53 11", T, 2.4)}</g>`; },

  // ── Phantom — masquerade spirit: empty cloak and white gloves behind a pale carnival mask, feathered three-cornered hat (float) ──
  phantom: (c) => { const D = deepen(c.shade, 0.4), H = "#2e2b38", HL = "#121118", W = "#fbf7ee", WL = "#8a8296"; return `
    ${floorShadow(60, 109, 22)}
    <g class="tail-wag">${P("M46 54C32 62 28 78 24 90C20 97 14 98 8 96C13 104 22 105 30 101C30 106 28 108 26 110C38 109 46 104 50 97C52 103 58 108 66 109C64 105 65 102 67 99C74 105 84 107 94 103C89 100 88 97 88 94C96 98 105 97 112 90C102 90 97 84 94 76C90 64 86 58 74 54Z", c.body, c.line)}${L("M42 68Q38 88 30 98M50 76Q50 92 50 96M78 68Q82 84 88 94M70 76Q69 92 67 98", c.shade, 2.4)}</g>
    <g class="breathe">${P("M60 52L72 58C76 72 72 86 64 98Q54 86 48 74Q46 64 48 58Z", D, c.line, 2)}${P("M47 56L60 62L73 56V66Q68 64 66 72L60 66L54 72Q52 64 47 66Z", W, WL, 1.8)}${O(60, 63.6, 3.6, 3.6, RED, REDL, 1.6)}
      ${both(P("M70 48L90 50C94 62 88 70 78 74C74 66 72 58 66 54Z", c.shade, c.line))}</g>
    ${P("M88 60C98 60 104 56 106 48L112 53C112 64 102 74 90 76Z", c.body, c.line)}${P("M103 50L99 41Q100 38 103 40L104 36Q107 34 108 38L110 36Q113 37 112.6 41L112 50Q108 54 103 50Z", W, WL, 1.8)}${P("M32 60C22 60 16 64 12 70L18 78C24 78 30 76 34 74Z", c.body, c.line)}${P("M16 68L10 66Q7 68 9.4 71L7.4 74Q8 77 11 76.4L11 80Q14 82 16 79L20 76Z", W, WL, 1.8)}
    <g class="head-tilt">${P(sym("60 16 C78 16 84 28 82 42 C80 54 70 62 60 62"), D, c.line)}${P(sym("60 22 C72 21 78 28 77 38 C76 46 70 48 68 53 C66 58 63 60 60 60"), W, WL)}
      ${both(P("M63 38C66 32 74 32 76.4 36C75 43 66 44 63 38Z", INK, GOLDL, 1.4) + `<g class="blink">${O(69.6, 37.8, 2.7, 3, "#ffe27a")}${O(68.8, 36.8, 0.9, 0.9, "#fff")}</g>` + L("M71 46Q74 46 74 43", GOLD, 2))}${L("M60 38V46L57.6 47.4", WL, 1.6)}${P("M54 51.4Q57.6 49.8 60 51Q62.4 49.8 66 51.4Q60 56.6 54 51.4Z", RED, REDL, 1.1)}${F("M42 32C46 40 45 48 52 54C54 58 57 60 60 60C47 60 41 46 42 32Z", c.body, 0.45)}
      ${P("M40 21C42 10 50 7 60 7C70 7 78 10 80 21Z", H, HL)}${P("M22 20C32 22 36 14 44 18Q60 25 76 18C84 14 88 22 98 20C96 30 84 32 76 29Q60 23 44 29C36 32 24 30 22 20Z", H, HL)}${L("M27 23Q35 25 43 22Q60 28 77 22Q85 25 93 23", GOLD, 2)}
      ${P("M78 20C78 10 90 6 102 9C99 12 101 14 104 15C98 22 88 24 80 23Z", RED, REDL, 2)}${L("M81 20Q90 13 98 12", REDL, 1.5)}</g>`; },

  // ── Shade — a shadow that stood up: ink-dark smoky body rising from its own pool, long fingers, crooked glowing grin (float) ──
  shade: (c) => { const K = deepen(c.shade, 0.5), M = deepen(c.shade, 0.25), R = tint(c.body, 0.1); return `
    ${O(60, 101, 47, 9.4, K, c.shade, 2)}${O(60, 100, 34, 5, M)}
    <g class="tail-wag">${P("M30 100C22 92 24 82 30 76C30 82 34 86 40 90ZM90 100C98 94 98 84 92 78C91 84 87 87 80 90Z", M, c.body, 2)}</g>
    <g class="breathe">${P("M46 26C40 22 38 14 42 6.6C46 13 51 15 56 16C60 14 64 10 70 8.6C69 13 71 15 75 16C79 14 82 11 84 7.4C89 16 86 24 81 29C90 38 90 50 86 58C94 60 100 56 102 48L106 40L108 48L113.6 44L110 53L113 58L107 59C102 70 92 75 85 74C84 84 88 92 98 100Q80 106 60 105Q40 106 22 100C32 92 36 84 35 74C26 76 17 70 14 60L7 59L11 54L7 46L13 49L15 41L19 49C20 56 26 60 34 58C30 46 34 34 46 26Z", K, R)}
      ${F("M80 34C86 44 84 54 78 62C74 74 78 90 88 98C76 100 70 90 70 78C70 64 82 52 80 34Z", M)}${L("M46 74Q48 88 40 97M56 80Q58 92 54 100", M, 3)}</g>
    <g class="head-tilt">${P("M41 42C44 33 55 35 57 43C55 50 44 51 41 42Z", SOUL, SOULL, 1.8)}${P("M65 43C67 35 78 33 81 42C78 51 67 50 65 43Z", SOUL, SOULL, 1.8)}<g class="blink">${O(50.4, 43, 2.8, 4.4, INK)}${O(72.4, 43, 2.8, 4.4, INK)}${O(49.4, 40.8, 1.2, 1.2, "#fff")}${O(71.4, 40.8, 1.2, 1.2, "#fff")}</g>
      ${P("M46 57Q60 65 78 55Q74 68 61 67Q50 66 46 57Z", SOUL, SOULL, 1.8)}${L("M53 60.6L54.6 65M60 62L60.6 67M67 60.6L68 65.4M73 58L72.4 62", SOULL, 1.7)}</g>`; },

  // ── Grim Reaper — small patient reaper: friendly skull deep in a hood, long curved scythe, hourglass in the other hand ──
  grimreaper: (c) => { const D = deepen(c.shade, 0.3), V = "#1b1e29"; return `
    ${floorShadow(58, 107, 36)}
    ${P("M91 22L97 21L102 106H96Z", WOOD, WOODL)}${P("M98 20C84 6 58 4 40 16C36 19 32 24 31 28C46 18 72 18 92 32Z", IRON, IRONL)}${L("M37 21C54 12 76 14 91 25", "#eef2f8", 2)}${P("M89 19L100 18L101 29L90 30Z", GOLD, GOLDL, 2)}
    <g transform="translate(5 16) scale(0.85)"><g class="breathe">${P("M58 46C74 46 82 56 83 68C84 84 88 96 92 104L84 102L79 108L71 103L64 108L56 103L48 108L41 103L33 107L30 102C32 92 32 78 33 68C34 56 42 46 58 46Z", c.body, c.line)}${F("M58 60C66 72 68 90 64 104L56 101L50 104C50 88 50 72 58 60Z", D)}${L("M76 80Q78 92 82 100M42 80Q40 92 38 102", c.shade, 2.4)}</g>
    ${P("M74 54C88 56 98 62 104 70L95 84C86 82 78 78 72 72Z", c.body, c.line)}${F("M103 71L95.4 82.6Q93 76 97 72Q100 70 103 71Z", V)}${L("M94 66L104 67M94 70.4L104.6 71.4M95 75L104 76", BONEL, 5)}${L("M94 66L104 67M94 70.4L104.6 71.4M95 75L104 76", BONE, 2.8)}
    ${P("M12 62H30V66L23 74L30 82V86H12V82L19 74L12 66Z", "#d6f1fb", WOODL, 2)}${F("M15 67H27L21 73.4ZM14.6 83.6Q21 76 27.4 83.6Z", "#f0c36a")}${P("M10.6 59.6H31.4V63.6H10.6ZM10.6 84.4H31.4V88.4H10.6Z", WOOD, WOODL, 1.8)}
    ${P("M42 54C30 58 26 66 24 72L36 84C44 82 48 76 50 70Z", c.body, c.line)}${L("M31 71L25 70.6M32 75L24.6 74.6M31 79L25 78.4", BONEL, 5)}${L("M31 71L25 70.6M32 75L24.6 74.6M31 79L25 78.4", BONE, 2.8)}
    <g class="head-tilt">${P("M60 12C54 10 52 8.6 51 6.6C66 5.6 82 14 86 30C89 46 84 60 74 66Q58 72 43 66C33 60 29 46 32 32C35 20 46 12 60 12Z", c.body, c.line)}${P("M59 19C74 19 80 30 79 42C78 54 70 62 59 62C48 62 40 54 39 42C38 30 44 19 59 19Z", V, c.line, 2.2)}${L("M37 32Q40 20 50 15", tint(c.body, 0.4), 2.4)}
      ${P("M59 25C70 25 75 32 74.4 41C74 47 70 48 69 50L68.4 56Q59 60 49.6 56L49 50C48 48 44 47 43.6 41C43 32 48 25 59 25Z", BONE, BONEL)}${socket(52, 41, 5)}${socket(66, 41, 5)}${F("M59 46L61.4 50H56.6Z", INK)}${L("M52 53.4Q59 56 66 53.4M56 52.6v4M59 53.4v4M62 52.6v4", BONEL, 1.6)}</g></g>`; },

  // ── Necromancer — living mage in a hooded robe: skull-topped staff with green soul fire, spell book, bony helper at the hem ──
  necromancer: (c) => { const D = deepen(c.shade, 0.3), S = "#d9b9a2", SL = "#74503f", E = "#5d4632", EL = "#2b1e13", FL = "#7bf08c", FLL = "#1f7f3c"; return `
    ${floorShadow(60, 107, 42)}
    <g class="tail-wag">${P("M97 33C88 30 88 20 93 16C93 19 95 20 97 19C96 14 98 9 102 7C101 12 108 16 108 24C108 30 104 33 97 33Z", FL, FLL, 2)}${F("M99 31C95 29 95 24 99 20C100 24 104 25 103 29Z", "#eaffea")}</g>${P("M95 42H101L100 106H94Z", WOOD, WOODL)}${skull(98, 38, 0.78, BONE, BONEL, FL)}
    <g class="breathe">${P(sym("60 48 C76 48 84 58 85 70 L92 104 Q82 109 76 104 Q68 109 60 105"), c.body, c.line)}${P(sym("60 56 L68 54 L73 104 Q66 108 60 105"), D, c.line, 2)}${P("M36 76Q60 84 85 76L86 82Q60 90 35 82Z", WOOD, WOODL, 2)}${skull(60, 82, 0.5, BONE, BONEL, INK)}${L("M80 86L84 102M40 86L36 102", c.shade, 2.4)}</g>
    ${P("M78 56C90 56 100 62 106 70L96 84C88 82 80 78 76 72Z", c.body, c.line)}${P("M92 64Q97 60 103 63Q107 67 103 72Q96 76 91 72Z", S, SL, 1.8)}${L("M94 66.6H104M94 70H103", SL, 1.3)}
    ${P("M12 60L30 64L46 58L48 80L30 87L10 82Z", "#6c3a78", "#331a3b")}${P("M14 58L30 62L44 56L45.6 77L30 83.4L12.6 79Z", BONE, BONEL, 1.8)}${L("M30 62V83M18 64L26 66M17.6 69L26 71M17 74L26 76M34 65L41 62M34 70L41.6 67M34 75L42 72", BONEL, 1.5)}
    ${P("M42 56C32 62 30 72 32 84L44 88C48 82 50 76 50 70Z", c.body, c.line)}${P("M31 82Q26 80 24 84Q25 89 31 90L42 89L43 84Z", S, SL, 1.8)}
    <g class="head-tilt">${P("M60 12C56 9 53 8 50 8C62 5 80 10 86 26C90 40 86 56 78 64Q60 72 42 64C34 56 30 40 34 28C38 18 48 12 60 12Z", c.body, c.line)}${P("M60 20C74 20 80 30 79 42C78 54 70 62 60 62C50 62 42 54 41 42C40 30 46 20 60 20Z", D, c.line, 2.2)}
      ${P(sym("60 27 C71 26 75 34 74 42 C73 52 68 58 60 58"), S, SL)}${both(ceye(67, 41.6, 3.8) + L("M62 36.6L74 33", "#3b3040", 2.8))}${L("M60 43V47.4L57.6 48.4", SL, 1.6)}${P("M53 51Q60 49 67 51L65 57L60 68L55 57Z", "#3b3040", "#17121b", 1.8)}${L("M55.6 53Q61 55.4 65 52.4", "#e9a79c", 1.6)}
      ${P("M55 16L60 10L65 16L60 23Z", FL, FLL, 1.8)}</g>
    ${P("M8 108C8 101 18 99 24 102C30 99 36 102 37 108Z", E, EL, 2)}${L("M22 103V96M22 96L17 91M22 96L20 88.6M22 96L25 89M22 97L28 93", BONEL, 4.6)}${L("M22 103V96M22 96L17 91M22 96L20 88.6M22 96L25 89M22 97L28 93", BONE, 2.4)}`; },
};

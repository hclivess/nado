// pets-art/yokai.js — hand-drawn SVG art for the YOKAI batch (spirits of Japanese folklore, spooky but friendly) for NADO Pets.
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint within x,y 6..114, feet at ~106.
// The coat (c.body / c.shade / c.line) carries the fur, scales, wall or kimono; fixed colours are only for human skin and
// hair, horns, fire, snow and the props a legend insists on. Page animation classes: breathe, head-tilt, tail-wag, blink.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, pom, mirror } from "../pets-draw.js";

const HORN = "#f3e3b4", HORNL = "#8d7448", TOOTH = "#fffdf4", GOLD = "#f4c542", GOLDL = "#94660f";
const SKIN = "#fbe3d3", SKINL = "#8f5546", HAIR = "#3b3947", HAIRL = "#191820", RED = "#d8433b", REDL = "#7c1d1c", FIRE = "#7fe0ff", FIREL = "#2a83b8", AMB = "#ffc046";
// P: outlined shape · F: plain fill · L: plain stroke · O: outlined ellipse
const P = (d, f, s, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const r1 = (n) => Math.round(n * 10) / 10;
const L = (d, s, w = 1.8) => `<path d="${d.replace(/\d+\.\d\d+/g, r1)}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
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
// a small foxfire: blue flame with a pale heart, base at x,y
const fire = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${P("M0 0C-9 -1 -9 -11 -3 -15C-3 -11 0 -12 0 -20C8 -14 11 -2 0 0Z", FIRE, FIREL, 2)}${F("M0 -2C-4 -3 -4 -7 0 -11C4 -7 4 -3 0 -2Z", "#f2fdff")}</g>`;
// calm closed-lid eye with lashes
const lash = (x, y, w = 4) => L(`M${x - w} ${y}Q${x} ${y + w * 0.8} ${x + w} ${y}`, INK, 2.2);

export const ART_YOKAI = {
  // ── Tengu — mountain goblin with a long red nose, white brows and beard, black pilgrim cap, feathered wings, leaf fan ──
  tengu: (c) => { const D = deepen(c.shade, 0.25), T = tint(c.body, 0.55); return `
    ${floorShadow(60, 107, 32)}
    <g class="tail-wag">${both(P("M70 54C78 38 94 28 112 26C113 34 110 39 107 42L112 45C110 53 106 57 101 59L104 64C98 71 90 73 82 74L70 72Z", c.shade, c.line) + L("M80 56L105 34M82 63L103 50M84 69L97 64", D, 2))}</g>
    ${both(P("M63 88L77 88L75 100L64 100Z", "#f6f1e6", c.line, 2) + P("M60.5 99L80 99L80 103L73 103L73 108L67 108L67 103L60.5 103Z", "#a8743f", "#573617", 1.8))}
    <g class="breathe">${P(sym("60 50 C74 50 82 58 84 70 L86 92 C78 96 70 96 60 95"), c.body, c.line)}
      ${F("M50 52L60 68L70 52Z", "#fff")}${L("M48 52L60 69L72 52", c.line)}${L("M60 80L58 95M72 78L75 94M48 78L45 94", c.shade, 2)}
      ${P("M37 73Q60 82 83 73L84 80Q60 89 36 80Z", D, c.line, 2)}
      ${pom(49, 64, 4.4, "#ffb547", "#8c4a0c", 7, 1.6)}${pom(71, 64, 4.4, "#ffb547", "#8c4a0c", 7, 1.6)}</g>
    ${P("M44 56C32 58 24 68 24 80L38 86C40 78 46 74 50 70Z", c.body, c.line)}${O(30, 85, 5.4, 5, RED, REDL)}
    <g class="tail-wag">${P("M88 78L92 62C82 58 78 48 84 44C86 46 88 47 88 48C86 40 90 34 95 33C96 37 97 40 97 44C101 38 107 37 110 41C108 44 107 47 105 49C110 48 114 52 113 56C107 62 100 63 96 62L92 80Z", "#7db24a", "#36601f", 2)}${L("M94 60L95 40M94 60L87 50M95 59L106 45M95 61L109 55", "#36601f", 1.5)}</g>
    ${P("M76 56C88 60 95 68 95 78L82 86C80 78 74 74 70 70Z", c.body, c.line)}${O(90, 80, 5.4, 5, RED, REDL)}
    <g class="head-tilt">${P(sym("60 16 C78 15 86 28 83 42 L87 48 L80 49 L79 57 L72 55 L67 63 L60 57"), "#f7f3ea", "#8d8779")}
      ${P(sym("60 20 C73 19 79 28 78 38 C77 49 69 54 60 54"), RED, REDL)}
      ${both(ceye(70, 34, 3.8) + P("M62 28C67 25 74 21 82 23C80 29 72 31 63 31Z", "#f7f3ea", "#8d8779", 1.6))}
      ${L("M52 48Q60 52 67 48", REDL)}${P("M54 37C62 31 78 35 94 41C101 44 99 51 92 50C78 48 60 49 54 44Z", "#e65a4d", REDL)}${L("M64 39Q76 40 88 44", "#ffa394", 2)}
      ${P("M50 19L52 8L68 8L70 19Q60 23 50 19Z", "#33323d", "#14141a", 2)}${L("M60 8V20M52 13H68", "#6a6978", 1.5)}</g>`; },

  // ── Oni — stout ogre with two horns, wild curly hair, up-pointing fangs, tiger-skin wrap and a studded iron club ──
  oni: (c) => { const T = tint(c.body, 0.35), K = "#4d5059", KL = "#1e2026"; return `
    ${floorShadow(60, 107, 38)}
    ${both(P("M62 86L82 84C83 92 80 97 80 101Q88 104 86 108L64 108Z", c.body, c.line) + L("M73 108v-3.4M79 108v-3.4", c.line, 1.6))}
    <g class="breathe">${P(sym("60 48 C80 47 90 56 88 72 C88 84 80 92 60 92"), c.body, c.line)}
      ${L("M46 63Q52 68 58 64M74 63Q68 68 62 64M60 78v2", c.shade, 2.2)}${O(60, 74, 12, 8, T)}${L("M60 73v2.4", c.line)}
      ${P(sym("60 80 C72 80 82 77 87 74 L90 92 L82 90 L78 98 L70 93 L64 100 L60 95"), GOLD, GOLDL)}${L("M36 80l7 3M37 88l6 1M52 82l2 6M48 92l3-4M66 82l-1 7M72 88l4 3M84 79l-7 3M84 87l-5-1", "#3a2a14", 2.6)}</g>
    ${P("M44 52C28 52 18 62 17 74C16 84 22 90 30 88C37 86 37 80 34 77C36 70 42 68 48 66Z", c.body, c.line)}${L("M22 80Q26 77 30 80M25 85L27 81", c.line, 1.6)}
    ${P("M95 88L89 32Q90 24 98 23Q107 23 108 31L103 88Z", K, KL)}${[[94, 34], [103, 33], [98.5, 42], [95, 51], [103, 50], [99, 60]].map(([x, y]) => O(x, y, 2.3, 2.3, "#a9adb8", KL, 1.3)).join("")}${O(99, 91, 5.6, 3.6, K, KL)}
    ${P("M76 52C92 52 102 60 106 69C110 78 104 84 97 84C91 84 89 79 91 76C86 70 80 68 74 66Z", c.body, c.line)}${L("M94 74L104 72M94 78L105 76", c.line, 1.6)}
    <g class="head-tilt">${both(P("M82 38L94 33L89 46L81 48Z", c.body, c.line))}
      ${P(sym("60 15 C76 14 86 24 85 38 C85 52 74 58 60 58"), c.body, c.line)}
      ${P("M36 34C31 30 32 22 38 21C37 14 45 10 50 13C54 8 62 8 65 12C71 9 78 12 79 18C86 19 89 27 84 33C81 35 78 33 77 30C73 32 69 31 67 28C63 31 58 31 55 28C52 32 46 32 44 30C43 34 39 36 36 34Z", "#6b3a2a", "#35180f")}${L("M57 18Q62 15 63 21M52 28Q56 25 58 28", "#a3634a", 1.8)}${both(P("M68 24C67 16 71 10 78 6.4C81 13 82 20 79 26Q73 29 68 24Z", HORN, HORNL) + L("M69.6 18Q75 20 81 18M72 13Q76 14.6 80 13", HORNL, 1.5))}
      ${both(ceye(69, 40, 3.8) + L("M63 36L75 32.5", c.line, 3.2))}${O(60, 46, 4.6, 3, c.shade, c.line, 1.6)}
      ${P("M48 51Q60 55 72 51Q70 57 60 57Q50 57 48 51Z", "#6e1f26", c.line, 1.6)}${both(P("M64 54.5L66.6 46L70 53Z", TOOTH, c.line, 1.3))}</g>`; },

  // ── Tanuki — raccoon-dog standing upright, drumming on its great round belly, magic leaf on its head, ringed tail ──
  tanuki: (c) => { const B = belly(c), D = deepen(c.shade, 0.45); return `
    ${floorShadow(60, 107, 38)}
    <g class="tail-wag">${P("M76 100C96 106 112 96 113 80C114 66 104 60 96 64C90 68 92 76 86 82L74 88Z", c.body, c.line)}${P("M92 71C98 76 106 79 113 78C113 68 106 61 98 63C94 65 93 68 92 71Z", D, c.line, 2)}${F("M86 82C90 88 94 94 95 101L102 97C100 90 96 82 90 76Z", D)}</g>
    ${both(P("M62 98L82 96Q88 102 85 108L64 108Q61 104 62 98Z", D, c.line))}
    <g class="breathe">${P(sym("60 48 C78 48 92 62 92 80 C92 96 80 104 60 104"), c.body, c.line)}${F(sym("60 58 C76 58 84 68 84 80 C84 94 74 100 60 100"), B)}${L("M60 86v3", c.shade, 2)}${L("M48 72Q60 67 72 72", tint(c.shade, 0.35), 1.8)}</g>
    ${P("M36 58C24 62 20 76 27 85C33 91 44 90 49 86C52 82 49 78 44 79C40 78 40 74 44 68Z", D, c.line)}${P("M84 58C98 56 104 46 100 38C97 33 90 34 89 39C88 45 84 47 78 50Z", D, c.line)}${F("M92 40q3-4 6 0 0 4-3 4-3 0-3-4Z", "#e9a79c")}
    <g class="head-tilt">${both(P("M72 24C74 12 88 10 91 18C94 26 88 34 82 36Z", D, c.line) + F("M78 22C80 17 86 16 87 20C88 25 85 29 82 30Z", "#e9a79c"))}
      ${P(sym("60 18 C74 18 84 26 86 38 L94 46 L86 49 L86 55 L78 54 C74 60 66 62 60 62"), c.body, c.line)}
      ${F(sym("60 44 C66 40 78 46 82 51 C76 58 68 60 60 60"), B)}
      ${both(P("M63 38C64 30 74 28 82 34C88 40 88 46 84 49C78 52 72 47 68 46C64 45 62 42 63 38Z", D, c.line, 1.6) + O(73, 38.5, 5.6, 6.2, "#fff") + ceye(73, 39, 4))}
      ${P("M55 46Q60 43 65 46Q64 51 60 51Q56 51 55 46Z", INK, INK, 1)}${O(58, 46.6, 1.4, 0.9, "#fff")}${L("M60 51V54M53 53Q56 57 60 54Q64 57 67 53", INK)}
      ${P("M60 20C48 20 44 12 46 7C56 6 68 8 74 16C70 21 65 21 60 20Z", "#7dbb4c", "#36601f", 2)}${L("M49 10Q60 12 71 16", "#36601f", 1.5)}</g>`; },

  // ── Nekomata — old cat with a tail split in two, each tip lit with foxfire, sitting side-on with a red bell cord ──
  nekomata: (c) => { const B = belly(c), D = deepen(c.shade, 0.15); return `
    ${floorShadow(60, 107, 40)}
    <g class="tail-wag">${fire(107, 34, 1.05)}${fire(89, 27, 0.95)}
      ${P("M78 104C98 104 108 92 106 76C105 64 100 58 104 48C106 42 110 38 108 31C102 31 97 37 95 45C93 41 88 36 88 26C82 27 79 33 81 41C84 52 94 60 94 74C94 86 88 92 76 92Z", c.body, c.line)}
      ${F("M88 26C82 27 79 33 81 41L90 38C88 35 87 31 88 26ZM108 31C102 31 97 37 95 45L104 48C106 42 110 38 108 31Z", c.shade)}${L("M97 62L104 59M99 74L106 73M95 86L102 90", D, 2.6)}</g>
    <g class="breathe">${P("M44 56C32 64 28 82 30 98L25 103Q26 108 32 108L78 108C94 108 96 92 90 78C84 64 72 58 62 54Z", c.body, c.line)}
      ${F("M42 62C34 72 33 86 35 98L46 100C50 86 50 72 48 62Z", B)}${L("M76 105C86 100 88 82 74 78C62 76 56 88 62 100L56 104Q57 108 62 108M47 82Q51 94 47 102L42 107M52 108L47 102", c.line)}
      ${L("M80 66l5 5M86 74l4 4M74 62l4 4", D, 2.8)}</g>
    <g class="head-tilt">${P("M28 22L24 7L44 16ZM64 16L82 8L79 26Z", c.body, c.line)}${F("M31 20L28 11L39 17ZM69 17L78 12L76 22Z", "#eda79d")}
      ${P("M52 15C70 14 82 24 82 38C84 52 70 60 52 60C34 60 20 52 23 38C23 24 34 14 52 15Z", c.body, c.line)}
      ${L("M52 16v7M45 17l1 6M59 17l-1 6M80 40l-7 1M80 47l-7-1M24 40l6 1M24 47l6-1", D, 2.6)}
      ${F("M52 44C60 41 68 46 67 51C66 57 58 58 52 58C44 58 38 57 37 51C36 46 44 41 52 44Z", B)}${ceye(39, 38, 5.2)}${ceye(66, 38, 5.2)}
      ${P("M49 45.6h6l-3 3.4Z", "#e58f8f", c.line, 1.3)}${L("M52 49Q50 54 45 52M52 49Q54 54 59 52", c.line)}${L("M34 50L22 49M34 53L23 56M70 50L83 48M70 53L82 56", c.line, 1.3)}</g>
    ${P("M38 58Q52 66 68 57L69 62Q54 71 38 63Z", RED, REDL, 1.8)}${O(50, 68, 4.6, 4.6, GOLD, GOLDL, 1.8)}${L("M46 68H54M50 69V72", GOLDL, 1.3)}`; },

  // ── Bakeneko — house cat dancing on its hind legs at midnight, a spotted towel tied over its head, one long tail ──
  bakeneko: (c) => { const B = tint(c.body, 0.68), T = "#f4efe4", TL = "#7f8aa8"; return `
    ${floorShadow(58, 107, 32)}
    <g class="tail-wag">${tube("M72 88C92 96 104 84 98 70C94 60 102 52 109 56", c.body, c.line, 6.4)}</g>
    ${P("M62 80C74 82 82 88 84 94C92 94 97 90 99 94C101 100 92 105 80 104C72 102 64 98 58 92Z", c.body, c.line)}
    ${P("M44 80L62 86L60 99Q64 104 60 108L38 108Q36 104 42 101Z", c.body, c.line)}
    ${P("M72 60C84 58 90 50 92 42C88 36 92 29 98 30C106 31 106 40 101 45C100 58 90 70 76 74Z", c.body, c.line)}
    <g class="breathe">${P("M46 50C38 62 34 78 40 88C48 97 68 97 76 88C82 78 80 62 72 52Z", c.body, c.line)}${F("M52 60C46 70 46 82 52 88C58 91 66 90 70 84C74 74 72 64 66 58Z", B)}</g>
    ${P("M46 58C34 58 26 64 22 72C15 72 11 79 16 84C22 88 29 84 30 79C36 74 44 74 50 72Z", c.body, c.line)}${F("M94 36q3-4 7 0 0 4-4 4-3 0-3-4ZM17 79q2-4 6-2 1 4-2 5-3 0-4-3Z", "#eda79d")}
    <g class="head-tilt">${P("M37 26L33 7L52 17ZM68 15L85 6L83 28Z", c.body, c.line)}${F("M39 21L37 12L46 17ZM73 16L81 11L80 21Z", "#eda79d")}
      ${P("M60 14C76 13 86 24 85 38C84 52 74 58 60 58C46 58 35 52 35 38C34 24 44 14 60 14Z", c.body, c.line)}
      ${P("M35 34C36 20 46 12 60 12C74 12 84 20 85 33C76 25 68 22 60 22C50 22 42 26 35 34Z", T, TL, 2)}${[[45, 21], [53, 16.5], [62, 17], [71, 18], [78, 24]].map(([x, y]) => O(x, y, 1.8, 1.8, "#4c6fc4")).join("")}
      ${P("M55 58L44 68L50 70L52 76L61 62L70 74L72 68L77 66L66 57Z", T, TL, 1.8)}${O(60.5, 60, 4, 3.4, T, TL, 1.8)}
      ${F("M60 44C68 40 76 45 74 50C72 56 66 56 60 56C54 56 48 56 46 50C44 45 52 40 60 44Z", B)}
      ${both(`<g class="blink"><ellipse cx="71" cy="36" rx="6" ry="6.2" fill="#ffe066" stroke="${INK}" stroke-width="1.4"/><ellipse cx="71" cy="36" rx="1.7" ry="5" fill="${INK}"/><circle cx="69" cy="33.6" r="1.4" fill="#fff"/></g>`)}
      ${P("M57 44.6h6l-3 3.2Z", "#e58f8f", INK, 1.2)}${P("M53 49Q56 51.5 60 48.5Q64 51.5 67 49Q66 55 60 55Q54 55 53 49Z", "#a1323c", INK, 1.4)}${L("M43 48L33 47M43 51L34 54M77 48L87 47M77 51L86 54", tint(c.body, 0.5), 1.3)}</g>`; },

  // ── Karakasa — old paper umbrella come alive: one big eye, long lolling tongue, one hopping leg in a wooden geta ──
  karakasa: (c) => { const T = tint(c.body, 0.3); return `
    ${floorShadow(60, 108, 26)}
    ${P("M54 72L54 92Q53 98 56 100L68 100Q74 98 68 94L66 90L67 72Z", SKIN, SKINL)}${P("M44 99L82 99L82 103L75 103L75 109L69 109L69 103L57 103L57 109L51 109L51 103L44 103Z", "#a8743f", "#573617", 2)}${L("M58 99L62 93L70 99", RED, 2.4)}
    ${both(tube("M84 58C96 58 102 52 104 44", SKIN, SKINL, 4) + L("M104 44l-4-5M104 44l1-7M104 44l6-4", SKINL, 3.2))}
    <g class="breathe">${P("M56 15L56 8Q60 5.6 64 8L64 15Z", "#a8743f", "#573617", 2)}
      ${P(sym("60 12 C68 14 72 20 76 30 C84 46 92 60 98 74 Q91 73 86 79 Q79 74 73 81 Q66 76 60 82"), c.body, c.line)}
      ${F("M60 14C64 24 70 56 73 79Q66 74 60 80Q54 74 47 79C50 56 56 24 60 14Z", T)}${both(L("M61 14C66 28 70 54 73 80M63 15C72 30 80 54 86 78", c.line, 1.8))}
      ${F("M31 62Q60 74 89 62L93 70Q60 82 27 70Z", c.shade, 0.75)}
      ${P(sym("60 13 C66 14 69 18 71 23 Q66 26 60 26"), c.shade, c.line, 2)}</g>
    <g class="blink">${O(60, 45, 14, 13, "#fff", c.line, 2.4)}${O(60, 46, 7.6, 8, "#7a4a22")}${O(60, 46, 4.6, 5.2, INK)}${O(57, 42, 2.4, 2.4, "#fff")}</g>${L("M46 30Q60 22 74 30", c.line, 3.2)}
    ${P("M46 63Q60 69 74 63Q72 73 60 73Q48 73 46 63Z", "#6e1f26", c.line, 2)}<g class="tail-wag">${P("M53 68Q60 65 68 68C70 78 68 84 73 90C76 96 68 99 63 94C56 86 54 78 53 68Z", "#ee6f7c", "#9c2f40", 2)}${L("M61 71C61 80 63 86 67 91", "#9c2f40", 1.6)}</g>`; },

  // ── Rokurokubi — lady in a kimono whose neck has looped away up into the night, combs in her hair, sleepy smile ──
  rokurokubi: (c) => { const T = tint(c.body, 0.55), D = deepen(c.shade, 0.2); return `
    ${floorShadow(54, 107, 42)}
    <g class="breathe">${P("M50 60C34 60 26 72 24 86C22 94 14 98 12 104Q14 109 24 108L86 108Q98 109 100 104C96 98 88 94 86 86C84 72 72 60 58 60Z", c.body, c.line)}
      ${F("M14 102Q36 98 56 104Q78 98 98 102Q98 107 86 107L24 107Q14 107 14 102Z", c.shade)}</g>
    ${tube("M55 68C54 58 40 56 32 48C22 36 34 22 46 28C58 34 48 50 58 54C74 58 84 54 82 40", SKIN, SKINL, 9)}
    ${P("M44 60L55 77L67 60L73 64L60 86L50 86L38 64Z", T, c.line, 2)}
    ${P("M34 80Q55 88 77 80L78 92Q55 99 33 92Z", D, c.line, 2)}${P("M50 84H61V97H50Z", GOLD, GOLDL, 1.8)}
    ${P("M34 68C24 74 18 84 18 98L38 100C40 94 46 90 52 90L50 84C42 84 38 78 38 72ZM76 68C86 74 92 84 92 98L73 100C71 94 65 90 59 90L61 84C69 84 73 78 73 72Z", c.body, c.line)}${O(55.5, 88, 5.6, 4, SKIN, SKINL, 1.8)}
    ${[[27, 88], [84, 88], [32, 97], [79, 97]].map(([x, y]) => pom(x, y, 3, T, T, 5, 0.5) + O(x, y, 1.1, 1.1, c.line)).join("")}
    <g class="head-tilt">${P("M70 14C70 6 94 4 96 13C107 13 112 24 107 32C106 42 99 47 95 46L70 46C62 46 58 38 60 30C56 22 61 13 70 14Z", HAIR, HAIRL)}
      ${P("M83 19C95 19 100 26 99 35C98 46 91 51 83 51C75 51 68 46 67 35C66 26 72 19 83 19Z", SKIN, SKINL)}
      ${P("M66 35C64 24 72 16 83 21C94 16 102 24 100 35C96 32 93 28 91 24C86 28 80 28 75 24C73 28 70 32 66 35Z", HAIR, HAIRL, 2)}
      ${lash(75, 36)}${lash(91, 36)}${L("M71 36l-3-1M95 36l3-1", INK, 1.6)}${L("M72 30.5q3-2 6-.6M88 30q3-1.4 6 .6", HAIR, 1.6)}${O(71, 41, 2.8, 1.8, "#f3a39a")}${O(95, 41, 2.8, 1.8, "#f3a39a")}
      ${P("M80.5 43.4Q83 42 85.5 43.4Q83 47 80.5 43.4Z", RED, REDL, 1)}
      ${L("M90 11L108 7M91 14L110 13", GOLDL, 4)}${L("M90 11L108 7M91 14L110 13", GOLD, 2)}${P("M73 14Q82 6 91 13L88 16Q82 11 76 17Z", RED, REDL, 1.6)}</g>`; },

  // ── Nurikabe — wall that blocks the night road: plastered garden wall under a tiled roof, face, stubby arms and feet ──
  nurikabe: (c) => { const T = tint(c.body, 0.45), D = deepen(c.shade, 0.25), st = "#8a8f99", sl = "#474b54"; return `
    ${floorShadow(60, 108, 42)}
    ${both(P("M68 94L86 94L86 101Q92 103 90 108L68 108Z", c.shade, c.line) + `<g class="tail-wag">${P("M92 58C104 58 111 66 110 76C109 83 101 84 99 78C98 73 96 72 90 73Z", c.body, c.line)}</g>`)}
    <g class="breathe">${P("M22 26L98 26L97 60L99 97Q80 100 60 98Q40 100 21 97L23 60Z", c.body, c.line)}
      ${F("M26 34Q44 30 62 34T94 34L93 60Q94 74 90 80Q60 88 30 80Q26 60 26 34Z", T)}
      ${P("M21 86L34 83L45 87L58 83L72 87L85 83L99 86L99 98Q80 100 60 99Q40 100 21 98Z", st, sl, 2)}${L("M34 84L36 98M46 87L45 99M58 84L61 99M72 87L71 99M85 84L84 98", sl, 1.6)}
      ${L("M84 38L79 44L83 49L78 55M32 70L37 66L36 61", c.shade, 2)}${P("M88 66L92 60L97 66L97 74L90 74Z", "#c89a5e", c.line, 1.6)}${L("M92 62v11M88.6 69H97", c.line, 1.3)}
      ${P("M9 28Q10 22 20 20L28 12Q60 8 92 12L100 20Q110 22 111 28Q108 33 102 31Q98 36 92 31Q87 36 81 31Q76 36 70 31Q65 36 60 31Q55 36 50 31Q44 36 39 31Q33 36 28 31Q22 36 18 31Q12 33 9 28Z", D, c.line)}
      ${P("M24 9Q60 5.6 96 9L96 16Q60 12.6 24 16Z", c.shade, c.line, 2)}${L("M30 17L26 30M44 15.4L42 30M60 15V30M76 15.4L78 30M90 17L94 30", c.line, 1.8)}</g>
    <g class="head-tilt">${both(O(74, 53, 8.4, 9, "#fff", c.line, 2) + ceye(73, 54.6, 4.8) + F("M64.6 50C66 40 82 40 83.4 50Q74 46 64.6 50Z", c.shade) + L("M65 50.4Q74 46 83 50.4", c.line, 2.4) + O(84, 66, 4, 2.4, "#ec8f97", "", 0))}
      ${P("M54 60Q60 57 66 60Q66 65 60 65Q54 65 54 60Z", c.shade, c.line, 1.8)}${L("M48 70Q60 77 72 70", c.line, 2.6)}</g>`; },

  // ── Jorogumo — spider lady: long black hair and kimono above, striped spider body and eight legs below ──
  jorogumo: (c) => { const T = tint(c.body, 0.55), D = deepen(c.shade, 0.45), leg = (d, b) => tube(d, c.body, c.line, 5) + L(b, D, 4.6); return `
    ${floorShadow(60, 108, 44)}
    <g class="tail-wag">${P(sym("60 44 C88 42 102 56 100 72 C98 88 82 96 60 96"), c.shade, c.line)}${both(F("M92 52Q84 56 80 66L88 74Q94 64 99 62Q97 56 92 52ZM98 74Q90 76 86 84L90 88Q96 84 98 74Z", D))}</g>
    ${both(leg("M80 62C92 46 102 42 110 56", "M95 47l5-1") + leg("M80 72C96 62 108 66 111 80", "M97 65l5 .6") + leg("M78 82C94 78 104 84 107 98", "M95 81l4 2") + leg("M72 88C84 88 90 96 92 106", "M83 91l3 3"))}
    <g class="breathe">${P(sym("60 48 C72 48 78 56 80 68 C82 82 80 92 74 98 L60 101"), c.body, c.line)}${P("M52 50L60 64L68 50L73 53L62 74L58 74L47 53Z", T, c.line, 1.8)}
      ${P("M41 72Q60 80 79 72L81 83Q60 91 39 83Z", RED, REDL, 2)}${L("M41 77Q60 85 80 77", GOLD, 2.4)}${L("M54 88L52 99M67 88L69 98", c.shade, 2)}
      ${P("M74 54C86 60 88 70 82 78C76 82 70 78 64 75L66 69C72 70 74 66 72 62ZM46 54C34 60 32 70 38 78C44 82 50 78 56 75L54 69C48 70 46 66 48 62Z", c.body, c.line)}${O(60, 72, 5.4, 4, SKIN, SKINL, 1.8)}</g>
    <g class="head-tilt">${P(sym("60 7 C80 6 88 20 86 36 C85 48 88 56 84 66 C79 62 76 56 75 50 L60 48"), HAIR, HAIRL)}
      ${P(sym("60 17 C72 17 78 24 77 34 C76 46 69 52 60 52"), SKIN, SKINL)}
      ${P(sym("60 12 C74 12 80 22 78 36 C75 33 73 29 72 25 L66 26 L63 23 L60 26"), HAIR, HAIRL, 2)}
      ${both(ceye(68.4, 36, 3.8) + L("M71 32l4-2M72.6 34.4l3.6-.8", INK, 1.6) + O(73.4, 42.6, 2.6, 1.7, "#f3a39a"))}${[[56, 27], [64, 27]].map(([x, y]) => O(x, y + 2, 1.5, 1.7, RED, REDL, 0.8)).join("")}
      ${P("M56.6 44Q60 45.6 63.4 44Q62 48 60 48Q58 48 56.6 44Z", RED, REDL, 1)}${both(F("M61.4 45l1.8-.4-.8 3Z", "#fff"))}
      ${pom(82, 18, 6, RED, REDL, 5, 1.8)}${O(82, 18, 2.2, 2.2, GOLD, GOLDL, 1)}</g>`; },

  // ── Amabie — plague-warding sea spirit: diamond eyes, beak, hair to the ground, scaled body on three fins (float) ──
  amabie: (c) => { const T = tint(c.body, 0.45), P1 = "#f7b8c8", P2 = "#a8506c", sc = []; for (let y = 0; y < 5; y++) for (let x = 0; x < 4 - (y % 2); x++) sc.push(`M${48 + x * 7 + (y % 2) * 3.5 - 2} ${60 + y * 6}q3.5 4.6 7 0`); return `
    ${floorShadow(60, 110, 26)}
    <g class="tail-wag">${both(P("M62 90C72 90 78 94 88 105C80 104 78 107 74 106C68 104 62 100 60 96Z", T, c.line) + L("M70 95L78 103", c.line, 1.5))}${P("M52 88L68 88C68 96 70 102 67 109C63 105 62 106 60 109C58 106 57 105 53 109C50 102 52 96 52 88Z", T, c.line)}${L("M57 94V102M63 94V102", c.line, 1.5)}</g>
    ${both(P("M66 14C90 18 100 40 99 62C98 80 104 88 107 98C98 98 94 94 92 90C92 96 92 100 90 103C82 98 76 84 76 68Z", c.shade, c.line) + L("M82 32C92 48 88 72 94 88M78 40C86 56 82 76 87 94", c.line, 1.7))}
    <g class="breathe">${P(sym("60 46 C74 48 80 60 79 74 C78 88 70 95 60 95"), c.body, c.line)}${L(sc.join(""), c.line, 1.5)}
      ${both(P("M75 62C84 62 90 68 90 76C84 78 78 76 74 72Z", T, c.line, 2))}</g>
    <g class="head-tilt">${both(P("M80 34C90 28 96 30 98 36C94 38 96 41 94 45C89 43 86 46 80 46Z", P1, P2, 2) + L("M84 38l9-3M84 41l8 1", P2, 1.4))}
      ${P(sym("60 13 C76 13 84 24 83 38 C82 52 72 59 60 59"), T, c.line)}
      ${P(sym("60 7.5 C82 6.5 92 24 87 48 C80 42 76 34 74 25 C70 28 66 28 64 23 L60 27"), c.shade, c.line)}${both(L("M66 12C76 16 82 26 85 38M62 11v7", c.line, 1.6))}
      ${both(`<g class="blink">${P("M63 38L70 30.6L77 38L70 45.4Z", "#fff", INK, 1.8)}<circle cx="70" cy="38" r="3.4" fill="${INK}"/><circle cx="68.8" cy="36.6" r="1.1" fill="#fff"/></g>` + O(76, 47, 2.8, 1.8, "#f28fa0"))}
      ${P("M53 45Q60 40 67 45Q66 51 60 57Q54 51 53 45Z", GOLD, GOLDL, 2)}${L("M54.6 47.6Q60 50.6 65.4 47.6", GOLDL, 1.4)}</g>`; },

  // ── Baku — eater of bad dreams: elephant trunk and tusk, curly mane, spotted ox body, tiger paws, sniffing a dream ──
  baku: (c) => { const B = belly(c), D = deepen(c.shade, 0.25); return `
    ${floorShadow(56, 107, 44)}
    <g class="tail-wag">${tube("M22 66C12 66 9 76 12 86", c.body, c.line, 4)}${P("M12 82C6 86 7 96 13 99C20 96 20 87 15 82Z", D, c.line, 2)}</g>
    ${P("M34 82L32 98Q30 106 36 106L46 106L48 84ZM66 82L66 106L80 106Q82 102 79 98L80 80Z", c.shade, c.line)}
    <g class="breathe">${P("M20 74C18 56 34 48 52 49C68 48 84 50 88 66C90 76 86 84 82 88C80 94 83 98 88 99Q92 104 88 108L70 108C70 100 69 96 66 91C56 94 46 93 38 90C36 94 37 97 41 99Q45 104 41 108L22 108C22 98 24 92 22 86C20 82 20 78 20 74Z", c.body, c.line)}
      ${F("M36 86C46 92 62 92 74 84C64 82 46 80 36 86Z", B)}${L("M24 98l6 2M24 92l6 1M72 96l6-1M74 102l6-2", D, 2.6)}${L("M31 108v-3M36 108v-3M78 108v-3M83 108v-3", c.line, 1.5)}
      ${[[32, 62, 4], [44, 56, 3], [44, 68, 3.6], [56, 62, 3], [30, 74, 2.6], [56, 74, 2.6]].map(([x, y, r]) => O(x, y, r, r * 0.85, c.shade)).join("")}</g>
    ${`<g class="tail-wag">${P("M96 26C94 18 102 12 107 17C113 17 115 25 110 28C108 33 99 33 96 26Z", "#d9d2ff", "#7d72c4", 2)}${P("M105 18.4l1.3 2.8 3 .3-2.3 2 .7 3-2.7-1.6-2.7 1.6.7-3-2.3-2 3-.3Z", GOLD, GOLDL, 1)}</g>`}
    <g class="head-tilt">${P("M58 60C52 58 50 50 55 47C50 42 52 34 58 33C57 26 64 21 70 23C74 17 84 18 86 24C82 40 80 60 76 70C70 74 60 70 58 60Z", D, c.line)}${L("M58 54q5-1 5 4M57 42q6-2 7 4M63 31q6-2 7 4", c.body, 2)}
      ${P("M68 40C68 26 80 22 90 27C98 32 98 42 99 50C100 58 106 60 107 54C108 47 104 42 104 36C105 31 112 32 112 38C115 52 113 68 102 69C94 69 92 62 88 60C78 62 68 54 68 40Z", c.body, c.line)}
      ${P("M89 57C90 64 95 68 101 66C98 62 97 58 96 53Z", TOOTH, HORNL, 1.8)}${L("M106 41L111 41M108 48L112.4 48M107 55L111 57", c.shade, 1.8)}
      ${P("M72 30C64 26 60 32 61 40C62 48 68 50 73 46C75 40 75 34 72 30Z", c.shade, c.line)}
      ${ceye(86, 39, 4.2)}${L("M80 32Q86 29 91 33", c.line, 2.4)}${O(81, 49, 3, 1.8, "#f3948c")}</g>`; },

  // ── Kirin — gentle scaled deer-dragon: golden antlers, whiskers, flowing mane, ox tail, wisps of fire at its hooves ──
  kirin: (c) => { const B = belly(c), M = "#f0843c", ML = "#96400f", sc = []; for (let y = 0; y < 3; y++) for (let x = 0; x < 6; x++) sc.push(`M${31 + x * 7 + (y % 2) * 3.5} ${61 + y * 6}q3.5 4 7 0`); return `
    ${floorShadow(56, 108, 38)}
    <g class="tail-wag">${P("M28 64C18 60 16 50 20 42C12 44 7 52 9 62C11 72 18 76 27 74Z", c.body, c.line)}${P("M24 48C14 46 12 36 17 28C18 32 21 33 22 30C22 24 26 20 31 18C29 24 34 28 32 36C31 43 29 47 24 48Z", M, ML)}${F("M23 44C19 41 19 36 21 34C24 36 26 32 27 28C29 36 28 42 23 44Z", GOLD)}</g>
    ${P("M40 76C43 84 47 87 48 91L45 100H38L40 92C36 88 32 82 32 76ZM68 78C74 74 86 78 92 83C94 85 93 87 91 89L85 97L78.6 93L83 87.6C78 87 72 88 66 86Z", c.shade, c.line)}${P("M38 99.4H45.4L48 106.4H35ZM78.6 92.4L86 97L81 103.4L74.6 97Z", GOLD, GOLDL, 1.8)}
    <g class="breathe">${P("M74 40C74 50 83 58 82 68C81 77 77 82 75 88L76 100H66.6L65 88C63 85 62 82 60 80C52 83 46 82 42 80C38 84 33 87 32 91L33 100H23.6L22 92C20 90 20 88 22 85C24 80 24 76 23 72C22 60 30 55 42 56C52 57 58 52 60 42Z", c.body, c.line)}${L("M42 80C44 73 41 68 36 66M60 80C58 74 60 70 64 68", c.line, 1.8)}
      ${F("M38 78C48 82 58 80 64 76C70 72 76 72 80 68C78 58 74 50 72 44L66 48C68 58 70 66 62 72C54 76 46 76 38 78Z", B)}${L(sc.join(""), c.shade, 1.7)}
      ${P("M23.6 99H33.4L36 106.4H20.6ZM66.6 99H76.4L79 106.4H63.6Z", GOLD, GOLDL, 1.8)}${L("M28 106v-4M71 106v-4", GOLDL, 1.5)}
      ${F("M26 97C20 95 18 90 20 86C22 89 24 88 25 84C29 88 29 94 26 97ZM67 97C62 95 60 90 62 86C64 89 66 88 67 84C71 88 71 94 67 97Z", M)}</g>
    <g class="head-tilt">${P("M72 18C60 16 54 24 56 32C50 32 47 38 49 44C45 46 44 52 47 58C52 55 56 57 60 60C66 56 70 50 72 44Z", M, ML)}${L("M66 24C60 28 60 34 62 40M60 38C56 42 54 48 54 52M68 34C66 42 64 48 61 53", GOLD, 2)}
      ${tube("M76 22C72 16 74 11 70 7.6M74 16C70 16 66 14 65 11", GOLD, GOLDL, 3)}${tube("M84 21C84 15 90 12 90 7.6M85 16C89 17 94 16 96 13", GOLD, GOLDL, 3)}
      ${P("M70 24C62 20 58 24 58 28C62 32 68 32 72 31Z", c.body, c.line)}
      ${P("M68 32C68 22 78 18 87 21C94 24 98 29 105 32C111 35 111 44 105 46C98 49 90 49 84 47C82 51 78 54 72 52C68 46 67 40 68 32Z", c.body, c.line)}
      ${F("M94 38C100 32 109 35 108 41C106 46 98 47 90 46C89 43 91 40 94 38Z", B)}${ceye(84, 31, 4.2)}${L("M78 25Q84 22 89 25", c.line, 2.2)}${O(103.4, 35.6, 1.5, 1.2, c.line)}${L("M92 43Q100 45 108 40", c.line)}
      ${L("M102 38C108 48 104 54 110 58M98 40C100 50 96 54 100 60", GOLDL, 3.2)}${L("M102 38C108 48 104 54 110 58M98 40C100 50 96 54 100 60", GOLD, 1.6)}</g>`; },

  // ── Komainu — shrine guardian lion-dog in profile on a stone plinth: curled mane, one horn, mouth closed ──
  komainu: (c) => { const B = belly(c), D = deepen(c.shade, 0.15), curl = (x, y, r) => O(x, y, r, r, c.shade, c.line, 2) + L(`M${x - r * 0.5} ${y}q${r * 0.5} ${-r * 0.8} ${r * 0.9} 0q0 ${r * 0.6} ${-r * 0.5} ${r * 0.4}`, c.line, 1.5); return `
    ${P("M12 99L108 99L111 109L9 109Z", "#8b909b", "#474b54")}${P("M16 93H104V100H16Z", "#a6abb5", "#474b54")}${L("M22 104H44M74 104H98", "#6d727d")}
    <g class="tail-wag">${P("M88 86C100 84 108 76 106 66C112 60 110 50 104 48C104 40 96 36 91 40C84 42 82 50 86 54C80 60 82 68 86 72Z", c.shade, c.line)}${L("M92 76C98 72 98 66 93 64M90 60C97 60 100 54 95 50M99 66q5-2 4-8", c.line)}</g>
    <g class="breathe">${P("M42 48C36 60 36 74 38 86L31 89Q30 94 34 94L90 94C100 90 98 76 90 68C82 60 76 54 72 46Z", c.body, c.line)}
      ${F("M42 54C38 66 39 78 42 88L52 88C54 76 52 64 50 56Z", B)}${L("M84 92C92 86 90 72 78 71C68 71 64 80 68 88L62 90Q61 94 64 94M54 66C58 76 56 86 53 89L48 94M58 94L53 89", c.line)}${L("M36 94v-2.4M41 94v-2.4", c.line, 1.5)}
      ${L("M78 78q5-1 5 4-4 2-5-1", D, 2)}</g>
    <g class="head-tilt">${curl(78, 28, 8)}${curl(82, 42, 8)}${curl(78, 56, 8)}${curl(66, 64, 7.6)}${curl(52, 65, 7)}${curl(68, 18, 7.4)}
      ${P("M70 26C78 22 84 24 85 29C80 35 74 37 70 36Z", c.body, c.line)}${P("M44 18C43 12 45 8 49 6.5C54 9 56 14 55 19Z", HORN, HORNL)}
      ${P("M50 16C64 14 74 24 74 38C74 52 66 60 52 60C44 60 38 58 34 56C26 57 20 52 20 46C19 40 23 37 28 36C28 24 36 17 50 16Z", c.body, c.line)}
      ${F("M30 38C36 34 48 40 48 48C46 56 32 56 25 53C21 49 22 40 30 38Z", B)}${P("M21 39C24 35 31 35 32 39C31 43 25 44 22 43Z", INK, INK, 1)}${O(25, 38.6, 1.8, 1, "#fff")}
      ${L("M22 48Q32 53 44 49L48 45", c.line, 2)}${P("M29 50.6l3.4.6-2.4-5Z", TOOTH, c.line, 1.1)}
      ${ceye(38, 32, 4.2)}${ceye(52, 32, 4.4)}${P("M31 27C34 21 42 22 43 27C38 26 35 27 31 27ZM46 27C48 20 58 20 61 27C56 26 51 26 46 27Z", D, c.line, 1.5)}${L("M62 38q6-1 6 5-5 3-6-2", c.line, 1.6)}</g>`; },

  // ── Nue — night chimera: monkey face, furry tanuki body, striped tiger legs, and a live snake for a tail ──
  nue: (c) => { const S = "#f1c3a0", SL = "#8a4d33", TG = "#f0a13c", TL = "#7d420f", G = "#79b356", GL = "#33591f"; return `
    ${floorShadow(58, 107, 44)}
    <g class="tail-wag">${tube("M28 72C10 74 6 58 16 50C26 43 28 34 24 26", G, GL, 7)}${L("M12 60l6 2M16 51l5 4M23 42l6 2", GL, 2)}
      ${P("M31 24C32 15 24 9 16 11C10 13 8 19 9 23C10 28 16 29 20 28C26 31 31 29 31 24Z", G, GL)}${ceye(20, 18, 2.8)}${L("M10 23Q14 25 18 23", GL, 1.6)}${L("M9.6 24.4L8 29M9.6 24.4L6.8 26", "#d8433b", 1.6)}</g>
    ${P("M36 80C36 90 40 94 41 100Q34 101 34 105Q34 107.4 38 107.4H50Q54 105 50 99C49 92 52 88 54 82ZM60 82C60 90 64 94 64 100Q58 101 58 105Q58 107.4 62 107.4H74Q77 104 73 99C73 92 76 88 78 82Z", "#c97d28", TL)}
    <g class="breathe">${P("M23 74C19 84 22 90 27 93L25 100Q19 101 19 105Q19 108 23 108H37Q41 104 36 99C37 93 44 90 46 80ZM72 80C72 89 78 92 79 100Q73 101 73 105Q73 108 77 108H91Q95 104 91 99C90 92 94 86 92 74Z", TG, TL)}${L("M23 85l9 2M27 92.6l7-1M43 88l-7-2M26.4 98l6-.6M75 89l8 0M92 86l-7 1M78 95.6l7-1M91 93.6l-5 .4", "#4b260c", 2.6)}${L("M25 107.4v-3M31 107.4v-3M79 107.4v-3M85 107.4v-3M40 107v-2.4M64 107v-2.4", TL, 1.5)}
      ${P("M22 76C20 60 30 52 42 53L46 47L52 51L58 45L64 50L72 45L86 54C94 62 95 74 91 82L85 80L82 87L76 82L70 90L62 85L56 91L49 86L42 90L38 84L30 86L29 80Z", c.body, c.line)}${L("M36 64l3 5 4-4M48 60l3 5 4-4M46 74l3 5 4-4M60 72l3 5 4-4M34 76l3 3 3-3", c.shade, 2)}</g>
    <g class="head-tilt">${P("M60 34C52 30 50 42 58 46ZM106 34C114 30 115 42 108 46Z", S, SL, 2)}
      ${P("M83 14L87 9L89 15L95 13L95 19C105 22 110 30 109 40C109 54 98 62 84 62C70 62 58 54 58 40C57 30 63 22 72 18L72 12L78 16Z", c.body, c.line)}
      ${P("M83.5 32C88 25 102 26 103 37C103 42 100 44 98 47C96 55 90 58 83.5 58C77 58 71 55 69 47C67 44 64 42 64 37C65 26 79 25 83.5 32Z", S, SL, 1.8)}
      ${ceye(75.5, 37, 4)}${ceye(91.5, 37, 4)}${L("M70 30.5Q75 27.5 80 31M87 31Q92 27.5 97 30.5", c.line, 2.8)}
      ${O(81.4, 44, 1.2, 1.5, SL)}${O(85.6, 44, 1.2, 1.5, SL)}${P("M74 49Q83.5 52.6 93 49Q91 55.6 83.5 55.6Q76 55.6 74 49Z", "#7e2430", SL, 1.5)}${F("M77 50.2l3.4.8-2 3ZM90 50.2l-3.4.8 2 3Z", "#fff")}</g>`; },

  // ── Raiju — thunder beast bounding on a storm cloud: wolf-weasel body, spiked fur, lightning-bolt tail ──
  raiju: (c) => { const B = belly(c), Y = "#ffd93d", YL = "#a87607"; return `
    ${P("M18 110C10 108 12 100 20 101C24 95 33 96 36 100C44 95 54 95 60 100C68 95 78 96 82 100C90 95 99 97 101 102C109 102 111 109 104 111Z", "#7f8bab", "#3f4866")}
    <g class="tail-wag">${P("M88 68L99 56L93 51L107 38L99 34L111 12L86 32L94 37L81 47L88 53L78 64Z", Y, YL)}${L("M103 24L92 33L100 38L87 48L94 53L85 61", "#fff6c4", 2)}</g>
    ${P("M52 80L53 95L49 99Q48 103 52 103H60Q63 101 62 97L64 82ZM76 78L82 88L78 96L75 99Q74 103 78 103H86Q88 101 88 97L92 86Z", c.shade, c.line)}
    <g class="breathe">${P("M36 52C46 46 56 54 66 54L70 48L75 54L82 50L84 56L91 55C101 62 102 74 98 82L95 88L99 96Q101 103 96 103H87Q84 101 86 96L83 88C80 84 78 82 76 81C68 84 58 84 51 82L47 96Q48 103 44 103H34Q31 101 34 97L35 84C29 76 28 62 36 52Z", c.body, c.line)}
      ${F("M51 80C59 82.6 68 82.6 75 79.6C68 76 58 76 51 80Z", B)}${P("M27 54L25 66L31 64L33 76L39 70L45 80L49 70L56 72L55 60Z", B, c.line, 1.8)}${L("M37 100v2.6M41 100v2.6M90 100v2.6M94 100v2.6M54 100.6v2M79 100.6v2M76 81Q74 71 83 67", c.line, 1.6)}
      ${P("M66 58L60 68L66 68L62 77L74 65L68 65L72 57.6Z", Y, YL, 1.5)}${P("M88 62L83 71L88 71L85 80L95 69L90 69L93 62Z", Y, YL, 1.5)}</g>
    <g class="head-tilt">${P("M22 24L13 7L36 14ZM50 12L66 5.8L63 24Z", c.body, c.line)}${F("M24 20L19 12L31 16ZM55 14L62 10L60 19Z", "#ffd93d")}
      ${P("M36 12L41 7.4L44 13C56 14 64 22 65 32L74 36L67 41L73 49L64 50L64 59L55 56L50 63L44 58C36 60 26 58 20 53C13 52 9 47 10 42C11 38 15 36 18 35C18 24 26 15 36 12Z", c.body, c.line)}
      ${F("M14 40C22 36 34 40 40 46C42 54 34 56 24 53C15 51 11 46 14 40Z", B)}${P("M10.4 40Q16 36 20 40Q18 44 13 44.4Z", INK, INK, 1)}
      <g class="blink">${O(27, 33, 4.4, 5, "#ffd93d", INK, 1.5)}${O(47, 33, 5, 5.4, "#ffd93d", INK, 1.5)}${O(26.6, 33.6, 1.9, 3.4, INK)}${O(46.4, 33.6, 2, 3.6, INK)}${O(25.4, 31, 1.2, 1.2, "#fff")}${O(45, 31, 1.3, 1.3, "#fff")}</g>
      ${L("M21 25L31 28M41 28L53 24", c.line, 2.8)}${L("M15 48Q26 52 40 47", c.line)}${P("M20 49.6l4 .6-2.4 4.6ZM31 50.4l4-.6-1.4 4.6Z", TOOTH, c.line, 1)}${L("M54 42l8 1M54 47l7 2", c.shade, 2)}</g>`; },

  // ── Yuki-onna — snow woman: moon-pale face, long black hair, kimono fading into drifting snow, breathing frost (float) ──
  yukionna: (c) => { const T = tint(c.body, 0.6), I = "#e9f6ff", IL = "#8ab6d8", flake = (x, y, r) => L(`M${x} ${y - r}V${y + r}M${x - r * 0.87} ${y - r / 2}L${x + r * 0.87} ${y + r / 2}M${x - r * 0.87} ${y + r / 2}L${x + r * 0.87} ${y - r / 2}`, "#dff3ff", 2); return `
    ${flake(18, 30, 6)}${flake(103, 26, 7)}${flake(103, 58, 4)}${flake(15, 60, 4)}
    ${P("M10 104C8 96 18 92 25 95C30 88 42 88 48 93C56 87 68 88 73 93C80 88 92 89 95 95C104 92 113 97 110 104C104 111 88 108 82 107C70 111 50 111 38 107C28 110 14 110 10 104Z", I, IL)}
    <g class="tail-wag">${P(sym("60 8 C82 8 90 24 88 42 C87 58 94 70 92 88 C86 86 82 80 80 74 L60 72"), HAIR, HAIRL)}${both(L("M82 40C82 56 87 66 87 78", "#66647a", 1.6))}</g>
    <g class="breathe">${P(sym("60 50 C73 50 79 58 80 70 C82 82 86 90 89 97 C80 101 78 96 72 100 C68 104 64 100 60 102"), c.body, c.line)}${F("M36 90C42 94 48 93 54 96C62 92 72 96 85 90L87 96C80 100 78 95 72 99C68 102 64 99 60 101C56 99 52 102 48 99C42 95 40 100 33 96Z", I, 0.85)}
      ${P("M50 51L60 66L70 51L75 54L62 76L58 76L45 54Z", "#fff", c.line, 1.8)}${P("M41 72Q60 79 79 72L80.6 81Q60 88 39.4 81Z", T, c.line, 2)}${L("M41 77Q60 84 80 77", RED, 2.2)}
      ${both(P("M74 55C86 59 95 70 98 84C92 90 84 88 80 84C78 76 74 70 70 68Z", c.body, c.line))}${flake(90, 79, 3.4)}${flake(30, 79, 3.4)}</g>
    ${both(P("M81 84Q86 82 90 86Q92 92 88 94Q83 92 81 84Z", "#f4f3fb", "#8488a8", 1.6))}
    <g class="head-tilt">${P(sym("60 17 C73 17 79 25 78 35 C77 48 69 54 60 54"), "#f6f5fd", "#8488a8")}
      ${P(sym("60 12 C76 12 82 24 80 42 C77 38 75 34 74 30 C70 28 64 24 60 19"), HAIR, HAIRL, 2)}
      ${both(ceye(68.6, 37, 3.8) + L("M64.4 33.6Q68.6 30.4 73 33.8", INK, 1.8) + O(73, 44, 3, 1.8, "#bcd9f5"))}
      ${P("M57.4 46.4Q60 45 62.6 46.4Q60 50 57.4 46.4Z", "#6b8fc9", "#3f5f97", 1)}</g>`; },

  // ── Zashiki-warashi — lucky house-child: bobbed hair with a straight fringe, rosy cheeks, padded jacket, temari ball ──
  zashikiwarashi: (c) => { const T = tint(c.body, 0.5), D = deepen(c.shade, 0.15); return `
    ${floorShadow(60, 107, 32)}
    ${both(P("M63 92L74 92L73 104L62 104Z", SKIN, SKINL, 2) + P("M61 102H78Q81 105 79 108H61Z", "#c79a5b", "#5f4119", 1.8) + L("M64 102L69 99L74 102", RED, 2.2))}
    <g class="breathe">${P(sym("60 52 C72 52 77 58 78 68 L82 94 Q71 98 60 98"), c.body, c.line)}${F("M60 88Q72 88 80.4 85L81.4 93Q70 97 60 97Q50 97 38.6 93L39.6 85Q48 88 60 88Z", c.shade)}${P("M51 54L60 66L69 54L74 56L62 74L58 74L46 56Z", "#fff", c.line, 1.8)}
      ${both(P("M74 58C86 62 94 72 95 82L82 90C80 82 76 78 70 76Z", c.body, c.line) + pom(86, 77, 3.6, T, c.line, 5, 1.2) + O(86, 77, 1.1, 1.1, c.line))}
      ${pom(45, 90, 3, T, c.line, 5, 1.2)}${pom(75, 90, 3, T, c.line, 5, 1.2)}</g>
    ${O(60, 80, 12.6, 12.6, RED, REDL)}${L("M48 77Q60 86 72 77M50 87Q60 74 70 87M60 68Q52 80 60 92M60 68Q68 80 60 92", "#ffe2a0", 1.8)}${O(60, 80, 3, 3, GOLD, GOLDL, 1.2)}
    ${both(P("M69 82Q74 76 80 80Q84 86 78 90Q72 90 69 82Z", SKIN, SKINL, 1.8))}
    <g class="head-tilt">${P(sym("60 7.6 C82 7 92 20 91 38 C91 48 90 53 87 57 C82 58 77 56 74 54 L60 54"), HAIR, HAIRL)}
      ${P(sym("60 20 C76 20 82 28 81 38 C80 52 70 58 60 58"), SKIN, SKINL)}
      ${P("M38 33C38 18 46 12 60 12C74 12 82 18 82 33Q76 30 72 31Q66 28 60 31Q54 28 48 31Q44 30 38 33Z", HAIR, HAIRL, 2)}${L("M50 17Q58 14 68 17", "#6d6b80", 2.4)}
      ${both(ceye(70, 40, 4.6) + O(76, 48.4, 4, 2.6, "#f58f87"))}${P("M53.6 47.6Q60 50 66.4 47.6Q65 54.4 60 54.4Q55 54.4 53.6 47.6Z", "#a1323c", SKINL, 1.5)}${F("M57 53q3-2 6 0-1 1.2-3 1.2T57 53Z", "#f2828a")}
      ${P("M80 18L92 11L93 24ZM80 18L70 10L69 22Z", RED, REDL, 1.8)}${O(80.6, 18, 3.4, 3.4, GOLD, GOLDL, 1.4)}</g>`; },

  // ── Inugami — dog guardian spirit: hound with a shrine rope and paper streamers, its hindquarters trailing into foxfire ──
  inugami: (c) => { const B = tint(c.body, 0.68), W = "#ecdcae", WL = "#7d6534", fold = (x, y) => P(`M${x} ${y}h6v5h4l-6 11v-6h-4Z`, "#fff", "#8b8f9c", 1.3); return `
    ${floorShadow(56, 108, 38)}
    <g class="tail-wag">${P("M68 100C88 108 104 98 105 82C106 72 98 68 101 58C103 50 110 47 110 38C102 38 94 43 92 52C89 47 90 41 88 37C82 42 79 50 82 58C85 66 82 72 74 74Z", FIRE, FIREL)}${F("M76 96C90 100 98 92 98 82C98 74 92 70 93 61C89 68 92 76 86 82C82 86 78 86 74 86Z", "#e6fbff")}</g>
    <g class="breathe">${P("M36 48C30 60 28 78 32 92L26 100Q26 107 32 107L60 107C72 107 80 104 82 96C76 96 74 92 78 88C82 84 88 82 86 74C82 76 78 74 80 68C76 58 68 52 62 46Z", c.body, c.line)}
      ${F("M38 62C34 74 35 86 38 96L50 98C54 86 54 74 52 64Z", B)}${L("M54 80Q58 92 54 101L48 107M62 107L54 101M37 107v-3M43 107v-3", c.line)}${L("M66 66l4 5M70 80l3 5M62 88l3 5", tint(c.body, 0.3), 2)}</g>
    ${`<path d="M30 57Q48 72 68 55" fill="none" stroke="${WL}" stroke-width="10" stroke-linecap="round"/><path d="M30 57Q48 72 68 55" fill="none" stroke="${W}" stroke-width="7" stroke-linecap="round"/>`}${L("M34 57l-1 6M40 60l-2 6M46 62l-1 6M52 62l1 6M58 59l2 6M63 56l3 5", WL, 1.5)}${fold(35, 66)}${fold(54, 66)}
    <g class="head-tilt">${P("M24 28C18 20 18 12 21 7.4C30 9 36 14 38 20ZM58 20C60 12 68 8 76 7.4C78 16 74 26 68 31Z", c.body, c.line)}${F("M26 24C23 19 23 15 24 12C29 14 32 17 34 20ZM62 20C64 15 69 12 73 12C73 18 71 23 67 27Z", "#e59b93")}
      ${P("M48 14C64 13 73 24 73 36L79 42L72 45L73 53L64 52C60 58 54 60 48 60C40 60 36 58 32 52L23 53L24 45L17 42L23 36C23 24 32 13 48 14Z", c.body, c.line)}
      ${F("M48 40C56 32 66 38 66 46C62 56 56 58 48 58C40 58 34 56 30 46C30 38 40 32 48 40Z", B)}${O(38.6, 26, 3.4, 2.2, B)}${O(57.4, 26, 3.4, 2.2, B)}
      ${[38.6, 57.4].map((x) => `<g class="blink">${O(x, 35, 5, 5.4, AMB, INK, 1.4)}${O(x, 35.4, 2.8, 3.6, INK)}${O(x - 1.6, 32.8, 1.5, 1.5, "#fff")}</g>`).join("")}${P("M43 43Q48 39 53 43Q52 48 48 48.4Q44 48 43 43Z", INK, INK, 1)}${O(46, 43, 1.5, 0.9, "#fff")}${P("M44 52Q48 54 52 52Q53 60 48 60Q43 60 44 52Z", "#ee7f8a", "#8b2e3a", 1.4)}${L("M48 48V51M40 50Q44 54 48 51Q52 54 56 50", INK)}</g>
    ${fire(101, 32, 0.95)}${fire(14, 38, 0.75)}`; },

  // ── Shisa — Okinawan rooftop lion-dog: broad roaring grin, bulging eyes, flame mane, one paw on a ball, on red roof tiles ──
  shisa: (c) => { const B = belly(c), D = deepen(c.shade, 0.2), R = "#d9694a", RL = "#7f2f1b"; return `
    ${P("M8 100Q8 95 14 95H106Q112 95 112 100V104Q106 112 99 104Q92 112 86 104Q79 112 73 104Q66 112 60 104Q54 112 47 104Q41 112 34 104Q28 112 21 104Q14 112 8 104Z", R, RL)}${L("M21 96V104M34 96V104M47 96V104M60 96V104M73 96V104M86 96V104M99 96V104", RL)}
    <g class="tail-wag">${P("M84 82C94 84 100 78 98 70C104 74 112 70 112 62C110 58 107 58 105 58C110 54 110 46 105 42C103 46 100 47 97 46C99 41 97 35 92 33C90 42 84 50 82 60Z", c.shade, c.line)}${L("M90 74C94 66 92 56 94 48M93 66C98 64 101 62 104 63", c.line)}</g>
    <g class="breathe">${P(sym("60 48 C80 48 92 60 92 78 C92 88 90 92 88 96 L60 96"), c.body, c.line)}${F(sym("60 64 C70 64 74 72 73 84 L71 95 L60 95"), B)}${L("M50 74Q60 79 70 74M50 82Q60 87 70 82M52 90Q60 94 68 90", c.shade)}
      ${P("M72 72C82 70 88 78 86 88L89 92Q90 98 84 98H70Q66 94 70 90Z", c.body, c.line)}${L("M75 98v-3M81 98v-3", c.line, 1.5)}${L("M78 78q5 0 4 5-4 1-4-2", c.line, 1.6)}</g>
    ${O(34, 88, 10.6, 10.6, GOLD, GOLDL)}${L("M25 84Q34 92 43 84M34 78Q28 88 34 98M34 78Q41 88 34 98", GOLDL, 1.6)}${P("M46 66C34 64 24 70 24 78Q24 84 30 85L41 85Q46 82 44 78L50 76Z", c.body, c.line)}${L("M30 85v-3M36 85v-3", c.line, 1.5)}
    <g class="head-tilt">${P(sym("60 6.6 L66 13 L74 8 L77 17 L87 15 L86 25 L96 27 L92 36 L100 42 L92 48 L96 57 L86 58 L84 67 L75 64 L69 71 L60 66"), c.shade, c.line)}
      ${both(P("M76 22C84 16 92 20 92 26C88 33 82 35 77 33Z", c.body, c.line, 2))}
      ${P(sym("60 15 C74 14 83 23 84 35 C86 46 84 58 72 61 C68 62 64 62 60 62"), c.body, c.line)}
      ${both(O(71, 31, 6.6, 7, "#fff", c.line, 2) + ceye(70.4, 32, 4) + P("M61 25C64 17 76 15 82 23Q80 27 76 25Q68 22 61 25Z", D, c.line, 1.6) + L("M78 45q6-2 6 4-5 2-6-2", c.line, 1.6))}
      ${P("M39 44Q60 50 81 44C82 56 72 61 60 61C48 61 38 56 39 44Z", "#8c2632", c.line, 2)}${F("M50 58C52 52 68 52 70 58Q66 60.4 60 60.4Q54 60.4 50 58Z", "#ee7f8a")}
      ${F("M42 45.4Q60 50.4 78 45.4L77 50L73 47.6L70 51L66.6 48.8L63.4 51.4L60 49.2L56.6 51.4L53.4 48.8L50 51L47 47.6L43 50Z", TOOTH)}${both(P("M73 46L79 44.6L76.6 53Z", TOOTH, c.line, 1.1))}
      ${P("M50 40C48 35 54 34 60 36C66 34 72 35 70 40C68 45 64 43 60 44.6C56 43 52 45 50 40Z", c.shade, c.line, 1.8)}${both(O(65, 40, 1.8, 1.3, INK))}</g>`; },

  // ── Kodama — spirit of an old tree: small bark-skinned sapling child with a leafy crown, twig arms and curling roots (float) ──
  kodama: (c) => { const T = tint(c.body, 0.55), G = "#7fc05a", GD = "#5b9c3c", GL = "#2f5b1e"; return `
    ${floorShadow(60, 110, 24)}
    <g class="tail-wag">${both(tube("M80 74C90 72 96 66 101 58M93 68C98 70 102 70 105 68", c.body, c.line, 4.4) + P("M101 58C98 50 102 45 108 45C110 52 107 57 101 58ZM104 68C107 63 112 64 113.6 68C111 73 106 73 104 68Z", G, GL, 1.7))}</g>
    <g class="breathe">${P(sym("60 38 C78 38 86 48 85 64 C84 78 82 86 88 94 C94 98 98 94 97 90 C104 94 100 104 90 104 C82 104 78 100 75 97 C75 102 78 105 74 108 C68 108 66 102 65 98 L60 101"), c.body, c.line)}
      ${L("M41 60C40 74 40 84 36 92M79 60C80 74 80 84 84 92M50 88C50 92 49 96 47 98M70 88C70 92 71 96 73 98M60 90V96", c.shade, 2.2)}
      ${P(sym("60 46 C73 46 79 54 78 65 C77 78 70 84 60 84"), T, c.line, 2)}</g>
    <g class="head-tilt">${P("M34 45C24 48 16 40 21 32C15 25 22 15 31 18C34 9 46 7 51 13C58 5.8 72 7 75 14C85 9 95 16 93 25C103 27 104 39 96 43C92 50 82 48 78 44C72 50 64 49 60 45C54 50 46 49 42 44C40 46 37 46 34 45Z", G, GL)}
      ${F("M34 45C24 48 16 40 21 32C26 40 36 38 42 36C50 42 58 40 62 37C70 42 78 40 82 36C90 40 98 36 99 31C102 36 100 41 96 43C92 50 82 48 78 44C72 50 64 49 60 45C54 50 46 49 42 44C40 46 37 46 34 45Z", GD)}${L("M34 25q4-5 9-2M58 20q5-5 10-1M80 24q4-3 7 1M46 30q4-3 7 0M70 30q3-3 6 0", "#c3e89f", 2.2)}
      ${both(ceye(69, 62, 4.6) + O(74.6, 70, 3.2, 2, "#f0a08c"))}${P("M55.6 70Q60 72 64.4 70Q63 76 60 76Q57 76 55.6 70Z", "#7e3b36", c.line, 1.5)}
      ${P("M82 46C82 38 98 38 98 46Q90 49 82 46Z", RED, REDL, 1.8)}${P("M87.4 47H92.6L93 54H87Z", "#f7efdf", "#8b7a5c", 1.5)}${O(87, 43, 1.3, 1, "#fff")}${O(93, 43.6, 1.3, 1, "#fff")}</g>`; },
};

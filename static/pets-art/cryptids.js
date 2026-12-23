// pets-art/cryptids.js — hand-drawn SVG art for CRYPTIDS (creatures of folklore, spooky but friendly) for NADO Pets.
// Each entry: slug -> (c) => "<svg inner markup>" for viewBox 0 0 120 120, all paint within x,y 6..114, feet at ~106.
// The coat (c.body / c.shade / c.line) carries the fur, scales or cloak; fixed colours are only for eyes, horns, teeth,
// tongues, water and the few things a legend insists on. Page animation classes: breathe, head-tilt, tail-wag, blink.
import { INK, ceye, floorShadow, belly, tint, deepen, tube, pom, mirror, smile } from "../pets-draw.js";

const HORN = "#e9d9b0", HORNL = "#8d7448", TOOTH = "#fffdf4", RED = "#ff4b45", AMBER = "#ffb52e", WATER = "#7cc8ec";

// P: outlined shape · F: plain fill · L: plain stroke · O: outlined ellipse
const P = (d, f, s, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, s, w = 1.8) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const r1 = (n) => Math.round(n * 10) / 10;
const O = (x, y, rx, ry, f, s, w = 2.2) => `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(rx)}" ry="${r1(ry)}" fill="${f}"${s ? ` stroke="${s}" stroke-width="${w}"` : ""}/>`;
const at = (x, y, inner) => `<g transform="translate(${x} ${y})">${inner}</g>`;
const both = (inner) => inner + mirror(inner);
// a closed symmetric outline from its right half: "x y" then C / Q / L segments, from the top centre to the bottom centre
const sym = (h) => {
  const t = h.match(/[CQL]|-?[\d.]+/g), r = (n) => Math.round(n * 10) / 10, seg = [];
  let p = [+t[0], +t[1]], d = `M${p.join(" ")}`;
  for (let i = 2; i < t.length;) { const k = t[i++], n = { C: 6, Q: 4, L: 2 }[k], v = t.slice(i, i + n).map(Number); i += n; seg.push([k, p, v]); d += k + v.join(" "); p = v.slice(-2); }
  for (const [k, a, v] of seg.reverse()) { const q = []; for (let i = v.length - 4; i >= 0; i -= 2) q.push(r(120 - v[i]), v[i + 1]); d += k + [...q, r(120 - a[0]), a[1]].join(" "); }
  return d + "Z";
};
// a glowing eye with a pupil and a catchlight; blinks with the page CSS
const glow = (x, y, r, col) => `<circle cx="${x}" cy="${y}" r="${r + 2}" fill="${col}" opacity=".28"/><g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="${INK}" stroke-width="1.2"/><circle cx="${x}" cy="${y}" r="${(r * 0.42).toFixed(1)}" fill="${INK}"/><circle cx="${(x - r * 0.35).toFixed(1)}" cy="${(y - r * 0.4).toFixed(1)}" r="${(r * 0.28).toFixed(1)}" fill="#fff"/></g>`;

export const ART_CRYPTIDS = {
  // ── Bigfoot — caught mid-stride, long arms swinging, one huge foot forward, looking at the camera ──
  bigfoot: (c) => { const S = tint(c.body, 0.62); return `
    ${floorShadow(58, 107, 40)}
    ${P("M78 46Q97 50 104 66Q108 78 101 83Q93 85 92 77Q88 67 74 66Z", c.shade, c.line)}
    ${P("M44 74C40 84 34 88 26 90C20 90 15 91 15 95C16 99 19 100 21 102C22 107 27 109 34 108L44 107C46 103 44 101 41 100C52 97 62 90 66 80Z", c.shade, c.line)}${L("M34 108v-3.5M39 107.6v-3", c.line, 1.6)}
    <g class="breathe">${P("M50 34Q34 40 32 58Q31 74 40 84L45 82L47 90L54 86Q61 92 63 100L64 108L101 108Q106 102 98 98L87 95Q86 88 88 80L93 78L89 72Q94 58 88 44Q82 34 72 32Z", c.body, c.line)}
      ${F("M70 46Q84 48 84 62Q82 76 72 82Q62 74 62 60Q62 50 70 46Z", tint(c.body, 0.22))}
      ${L("M68 56l4 5 4-5M66 68l4 5 4-5M72 88l3 5 4-4", c.shade)}${L("M85 108v-4M91 108v-4M97 107v-3", c.line, 1.6)}</g>
    ${P("M58 42Q66 52 58 62Q49 70 37 72L27 77Q16 80 14 73Q14 66 23 64Q33 58 38 48Q46 36 58 42Z", c.body, c.line)}
    ${L("M45 54l1 6 5-3M37 61l1 5 5-3M18 72l5-2M20 76l5-3", c.shade)}
    <g class="head-tilt">${P("M52 38L46 36L49 30L45 26L51 21Q53 10 66 7Q82 8 87 20L92 25L88 29L91 35L85 38Q80 46 69 46Q58 46 52 38Z", c.body, c.line)}
      ${P("M69 20Q74 15 80 19Q85 26 81 34Q77 42 69 42Q61 42 57 34Q54 25 60 19Q65 16 69 20Z", S, c.line, 1.8)}
      ${L("M58 21Q63 17 68 21M71 21Q76 17 81 21", c.line, 3)}${ceye(63.5, 27, 3.4)}${ceye(75.5, 27, 3.4)}
      ${F("M66 32Q69 29 73 32Q74 35 69.5 35Q65 35 66 32Z", c.line)}${L("M64 38Q70 41 75 37", c.line)}</g>`; },

  // ── Chupacabra — gaunt hairless crouching beast, row of spines down the hunched back, red eyes, two fangs ──
  chupacabra: (c) => { const D = deepen(c.shade, 0.25), B = belly(c); return `
    ${floorShadow(58, 107, 38)}
    <g class="tail-wag">${tube("M36 100Q14 103 12 88Q12 79 20 80", c.shade, c.line, 5)}</g>
    <g class="breathe">${P("M64 46L52 20L48 42L33 29L36 51L18 45L27 64L10 66L24 78L14 88L30 90Z", D, c.line)}
      ${P("M80 56Q96 62 98 76L103 84L97 83L97 89L91 84L88 88L87 79Q84 72 74 70Z", c.shade, c.line)}
      ${P("M72 44C50 36 29 50 24 76C21 95 27 107 40 107L67 107Q71 102 64 99L57 97C70 92 80 80 82 60Z", c.body, c.line)}
      ${F("M66 60Q78 66 76 74Q70 86 60 91Q58 78 66 60Z", B)}
      ${L("M50 58Q58 60 61 67M46 66Q54 68 57 75", c.shade, 2.4)}${L("M33 101C28 80 46 70 56 82Q62 90 56 97", c.line)}
      ${P("M62 68Q71 82 68 94L64 105L69 107L74 105L78 107L83 104Q82 98 77 96Q83 82 81 66Z", c.body, c.line)}</g>
    ${at(11, 0, `<g class="head-tilt">${both(P("M72 28L97 9Q101 30 80 44Z", c.body, c.line) + F("M78 30L93 16Q94 29 82 37Z", D))}
      ${P(sym("60 20 C74 20 83 28 83 39 C83 48 74 51 72 58 C70 66 65 68 60 68"), c.body, c.line)}
      ${F(sym("60 48 C66 48 68 54 68 58 C67 64 64 66 60 66"), B)}${L("M56 26h8M57 30h6", c.shade)}
      ${both(glow(70, 40, 5.4, RED) + L("M63 34L76 31", c.line, 2.6))}
      ${F("M56 50h8l-4 5Z", INK)}${L("M53 59Q60 62 67 59", INK)}${both(P("M62.5 60.5l4-.8-1.8 7Z", TOOTH, c.line, 1))}</g>`)}`; },

  // ── Mothman — furry neckless figure, enormous red eyes, feathered antennae, wide patterned moth wings (float) ──
  mothman: (c) => { const T = tint(c.body, 0.7), D = deepen(c.shade, 0.3); return `
    ${floorShadow(60, 109, 22)}
    <g class="tail-wag">${both(P("M64 66C82 62 101 68 105 78C103 92 92 101 84 99C74 95 66 84 62 74Z", c.shade, c.line) +
      P("M66 52C76 30 96 15 112 18C115 38 109 58 97 66C86 72 74 70 66 64Z", c.shade, c.line) +
      F("M80 47C88 34 98 26 106 25C107 38 103 52 95 58C88 61 80 57 80 47Z", c.body) + O(97, 40, 6.5, 7, T, D, 2) + O(97, 40, 2.6, 3, D) +
      O(88, 83, 5.5, 6, T, D, 2) + O(88, 83, 2, 2.4, D))}</g>
    ${both(P("M64 92L65 104L61 107L74 107L71 103L72 90Z", c.shade, c.line))}
    <g class="breathe">${P(sym("60 22 C76 22 82 34 81 48 L85 54 L80 57 L83 65 L78 68 L80 77 L75 79 L75 88 L69 89 L66 97 L60 95"), c.body, c.line)}
      ${F(sym("60 66 C70 66 71 72 69 80 C67 88 63 91 60 91"), tint(c.body, 0.35))}${L("M53 74Q60 78 67 74M54 81Q60 85 66 81", c.shade, 2)}
      ${P(sym("60 57 L66 54 L69 57 L75 53 L80 56 L76 61 L78 66 L71 65 L68 71 L64 67 L60 73"), T, c.line, 1.8)}</g>
    <g class="head-tilt">${both(L("M66 24Q72 12 84 9", c.line, 3) + L("M69 19l1-7M73 15l0-6M78 12l-2-4M71 18l7 3M76 14l6 3", c.line, 1.8))}
      ${both(glow(70, 41, 8, RED))}${smile(60, 51, 3, c.line)}</g>`; },

  // ── Jackalope — alert rabbit sitting side-on, tall ears, branching antlers, white puff tail ──
  jackalope: (c) => { const B = belly(c), a = "#a98253", al = "#5d4223"; return `
    ${floorShadow(54, 107, 40)}
    <g class="tail-wag">${pom(18, 90, 10, "#fbf6ee", c.line, 8, 2.2)}</g>
    <g class="breathe">${P("M84 60C89 74 84 88 83 98L91 102Q93 108 86 108L34 108C18 107 14 91 21 77C29 60 48 53 62 52Z", c.body, c.line)}
      ${F("M82 62Q86 78 78 92L66 92Q66 74 70 62Z", B)}
      ${L("M31 103C24 84 40 72 54 80C64 87 62 99 56 101L70 103Q72 108 66 108", c.line)}${L("M71 84Q74 95 72 101M30 72l5 3M38 66l5 3", c.shade, 2)}</g>
    <g class="head-tilt">${P("M75 34C74 20 66 9 59 9C54 16 58 30 66 38Z", c.shade, c.line)}
      ${tube("M82 32C82 24 91 20 90 11M84 25C80 21 80 17 81 13M88 20C94 19 97 17 99 12", a, al, 3)}
      ${tube("M75 32C72 25 77 19 73 11M74 23C69 22 66 19 66 15", a, al, 3)}
      ${P("M68 40C54 34 42 20 43 11C54 11 70 21 75 34Z", c.body, c.line)}${F("M64 33C55 28 49 21 48 16C56 18 65 25 69 32Z", "#eeb3a8")}
      ${P("M58 48C57 36 69 28 82 30C94 33 104 42 104 51C104 60 95 65 84 66C69 67 59 60 58 48Z", c.body, c.line)}
      ${F("M88 50C96 46 103 50 102 54C100 60 93 64 85 64C81 58 82 53 88 50Z", B)}
      ${ceye(84, 45, 4.8)}${P("M100 45Q105 46 104 50Q100 51 99 48Z", "#e58f8f", c.line, 1.4)}${L("M100 52Q98 57 92 56", c.line)}
      ${L("M88 57Q80 59 74 58M89 60Q82 64 76 64", tint(c.line, 0.3), 1.2)}</g>`; },

  // ── Loch Ness Monster — long neck and humps rising from a pool of loch water, small gentle head (float) ──
  lochnessmonster: (c) => { const B = belly(c); return `
    ${O(60, 98, 53, 13, WATER)}${O(60, 97, 47, 10, "#a9dff5")}
    <g class="tail-wag">${P("M12 98C12 86 10 80 8 74C18 74 24 84 23 98Z", c.shade, c.line)}</g>
    ${P("M20 99C22 80 42 80 45 99Z", c.shade, c.line)}
    <g class="breathe">${P("M36 99C36 74 54 64 67 70C75 72 78 62 75 48C73 38 70 32 71 24C73 12 87 7 98 13C109 18 113 26 109 31C104 36 96 34 92 37C91 48 101 68 98 99Z", c.body, c.line)}
      ${F("M92 36C87 38 86 44 88 54C92 68 94 82 90 98L97 98C99 72 91 54 92 36Z", B)}
      ${L("M88 50l3-1M89 58l4-1M91 67l4-1M92 76l5-1M92 85l5 0", c.shade, 1.5)}
      ${F("M43 90C44 78 54 72 64 76C54 78 48 82 43 90Z", tint(c.body, 0.35))}${O(62, 85, 3, 2.4, c.shade)}${O(72, 91, 2.4, 2, c.shade)}${O(72, 80, 2, 1.6, c.shade)}
      ${L("M82 12Q81 9 83 7.6M88 11Q88 8 91 7.6", c.line, 3)}
      ${ceye(91, 21, 4)}${L("M97 28Q103 30 107 26", c.line)}${O(105, 21, 1.2, 1, c.line)}${O(86, 28, 3, 1.8, "#f19a9a")}</g>
    ${L("M30 101Q42 106 54 101M64 103Q80 108 102 101M14 102Q18 104 24 102", "#fff", 2)}`; },

  // ── Wendigo — gaunt long-armed forest spirit in a ragged fur mantle, deer-skull face, great antlers ──
  wendigo: (c) => { const a = "#8f6d47", al = "#4c3621", S = tint(c.body, 0.55), D = deepen(c.shade, 0.18); return `
    ${floorShadow(60, 107, 34)}
    ${both(P("M66 80C76 82 76 90 72 97L75 104L68 107L62 104L65 95Z", c.shade, c.line) +
      P("M80 58C94 62 100 76 98 90L104 98L100 98L101 105L96 100L93 106L91 99L87 102L89 91C90 80 86 74 76 72Z", c.body, c.line))}
    <g class="breathe">${P(sym("60 52 C74 52 80 62 76 72 C73 80 74 86 70 90 C66 93 63 92 60 92"), c.body, c.line)}
      ${L("M50 74Q55 71 58 75M70 74Q65 71 62 75M51 80Q55 77 58 81M69 80Q65 77 62 81M53 86Q56 84 58 87M67 86Q64 84 62 87", D, 2.2)}
      ${P(sym("60 44 C76 43 90 50 95 63 L88 62 L88 70 L81 66 L78 74 L72 67 L67 74 L60 68"), c.shade, c.line)}</g>
    <g class="head-tilt">${both(tube("M68 27C74 24 80 20 82 9M80 18C88 19 93 16 96 10M75 23C82 27 92 27 99 22", a, al, 3.4) + P("M73 33L87 30Q86 40 75 41Z", c.body, c.line))}
      ${P(sym("60 20 C71 20 78 27 78 36 C78 45 70 48 69 56 C68 64 65 67 60 67"), S, c.line)}
      ${both(`<ellipse cx="69" cy="38" rx="6" ry="6.6" fill="${INK}"/><g class="blink"><circle cx="69" cy="38.5" r="3" fill="#bff6df"/><circle cx="68" cy="37.4" r="1" fill="#fff"/></g>` + F("M61.5 57Q65 54 65 60Q62 62 61.5 57Z", INK))}
      ${L("M60 25l-2 5 3 4M56 64v-2.5M60 64.5v-2.5M64 64v-2.5", c.line, 1.5)}</g>`; },

  // ── Jersey Devil — flying imp of the Pine Barrens: horse face, stub horns, bat wings, hooves, forked tail (float) ──
  jerseydevil: (c) => { const B = belly(c), H = "#4a3527"; return `
    ${floorShadow(58, 109, 22)}
    ${P("M62 48C64 30 58 16 46 8C46 16 40 20 34 20C40 28 38 34 34 38C46 40 52 50 54 60Z", c.shade, c.line)}
    <g class="tail-wag">${tube("M52 78C40 82 40 94 30 96C22 97 17 91 18 84", c.body, c.line, 5)}${P("M18 88L7 82L15 80L17 70L22 79L30 78Z", c.shade, c.line)}</g>
    ${P("M62 78C72 82 74 90 68 96L70 101L62 101L61 94Z", c.shade, c.line)}${P("M61.5 100L70 100L72 106L61 106Z", H, c.line, 2)}
    <g class="breathe">${P("M80 60C90 62 96 66 99 73L93 77C90 71 84 70 76 70Z", c.shade, c.line)}${P("M92 76L99 72L104 78L96 82Z", H, c.line, 2)}
      ${P("M64 38C51 46 43 60 45 74C46 86 60 90 69 82C80 72 82 56 80 42Z", c.body, c.line)}
      ${F("M78 52C78 66 72 78 62 83C58 74 64 58 72 50Z", B)}${L("M66 64l9 2M63 71l9 2", c.shade)}
      ${P("M52 78C60 82 62 90 55 96L58 101L49 101L47 94C51 88 48 86 46 80Z", c.body, c.line)}${P("M48.5 100L58 100L60 106L47 106Z", H, c.line, 2)}
      ${P("M72 58C80 60 86 66 87 74L80 76C78 70 74 68 68 68Z", c.body, c.line)}${P("M79 75L87 73L90 80L82 82Z", H, c.line, 2)}</g>
    <g class="tail-wag">${P("M60 54C50 34 32 24 9 24C15 32 14 40 9 47C18 46 24 52 23 61C31 56 39 59 42 68C48 62 54 62 60 68Z", c.shade, c.line)}
      ${L("M58 58C44 42 30 34 14 28M54 58C44 50 26 46 12 46M54 60C46 56 32 56 25 59", c.line)}</g>
    <g class="head-tilt">${P("M66 26C60 22 58 14 60 10C66 11 72 16 74 22Z", c.body, c.line)}
      ${P("M58 50C55 34 60 21 73 19C84 18 92 25 99 33L107 38C112 43 108 52 101 51C93 51 87 48 82 46C82 54 79 60 72 61Z", c.body, c.line)}
      ${P("M75 21C75 14 79 10 85 9C83 14 84 17 83 22Z", HORN, HORNL, 2)}${F("M96 36L106 41C109 45 106 49 101 49C96 48 93 42 96 36Z", B)}
      ${L("M58 26l-6 1M56 34l-6 2M56 42l-5 3", c.line, 3)}${glow(83, 32, 4.4, RED)}${L("M79 26L88 27", c.line, 2.4)}
      ${O(104, 41, 1.4, 1.8, c.line)}${L("M92 47Q98 48 104 46", c.line)}${P("M94 47.2l4 .3-2 4.5Z", TOOTH, c.line, 1)}</g>`; },

  // ── Bunyip — shaggy billabong beast: seal body with broad flippers, floppy dog ears, whiskers and walrus tusks ──
  bunyip: (c) => { const B = belly(c); return `
    ${floorShadow(60, 106, 46)}
    <g class="tail-wag">${P("M80 92C92 88 98 76 96 66C104 62 110 66 112 72C110 88 98 102 82 104Z", c.shade, c.line)}${L("M97 68L102 78M104 67L105 76", c.line)}</g>
    <g class="breathe">${P(sym("60 44 C80 44 88 58 90 78 C92 96 86 107 60 107"), c.body, c.line)}
      ${F(sym("60 60 C74 62 77 78 76 90 C75 100 68 104 60 104"), B)}${L("M50 80Q60 84 70 80M49 90Q60 94 71 90", tint(c.shade, 0.3), 2)}</g>
    ${both(P("M82 76C96 82 108 94 107 103C102 108 90 107 82 104C76 100 74 86 82 76Z", c.shade, c.line) + L("M92 96L97 104M85 95L87 104", c.line))}
    <g class="head-tilt">${P(sym("60 12 L65 7 L67 13 C78 13 87 21 89 33 L95 40 L89 42 L93 51 L86 51 L87 60 L79 58 C74 66 67 69 60 69"), c.body, c.line)}
      ${both(P("M76 18C90 16 98 26 97 42C96 52 88 53 86 44C85 36 82 28 76 18Z", c.shade, c.line))}
      ${L("M56 16l3 6 3-6M54 24l2 4M66 24l-2 4", c.shade, 2)}${both(ceye(72, 36, 4.8) + L("M67 28Q73 25 77 29", c.line, 2.4))}
      ${both(P("M62 58L70 57C70 68 68 76 65 81C61 76 60 66 62 58Z", TOOTH, HORNL, 1.8))}
      ${P(sym("60 44 C66 42 77 45 78 53 C78 61 68 64 60 59"), B, c.line, 2)}
      ${P("M52 44Q60 39 68 44Q66 51 60 52Q54 51 52 44Z", INK, INK, 1)}${O(57, 44.5, 2, 1.2, "#fff")}
      ${both(L("M72 54l14-1M72 57l12 4", c.line, 1.3) + O(68, 55, 0.9, 0.9, c.line) + O(71, 51, 0.9, 0.9, c.line))}</g>`; },

  // ── Kelpie — Scottish water horse trotting up out of its loch, mane and tail streaming wet and hung with weed ──
  kelpie: (c) => { const B = belly(c), D = deepen(c.shade, 0.25), T = tint(c.body, 0.35), W = "#6fae62"; return `
    ${O(56, 106, 48, 7.6, WATER)}${O(54, 105, 40, 5, "#a9dff5")}
    <g class="tail-wag">${P("M26 50C14 44 7 54 10 66C12 74 7 80 8 90C12 89 14 86 15 82C15 90 13 95 16 102C21 97 21 90 21 84C23 88 24 91 27 93C30 82 25 74 30 64Z", D, c.line)}${L("M21 55C13 62 16 72 13 80M25 61C20 70 22 78 20 86", c.shade)}${L("M14 58C10 64 17 68 13 74", W, 2.6)}${F("M12 66q-6-2-7 3 5 2 7-3Z", W)}</g>
    ${P("M34 70C38 80 47 84 47 91L43 104H53L56 92C57 84 52 78 50 70ZM60 72L62 88L60 104H70L71 90L74 72Z", c.shade, c.line)}
    <g class="breathe">${P("M80 22C72 27 67 37 62 46C56 51 46 51 38 48C26 46 18 54 18 64C18 72 23 77 21 84C18 88 18 92 20 96L23 105H34L31 95C31 91 35 88 38 82C46 85 54 84 61 82C66 82 70 80 74 78L85 78C82 84 78 87 76 92L85 97C89 92 94 86 97 78C98 71 91 67 85 66C90 60 90 53 91 47C96 50 100 55 105 54C112 52 113 46 109 41C103 34 98 28 93 24C90 20 85 19 80 22Z", c.body, c.line)}
      ${F("M41 81C54 84 66 80 76 74C72 70 52 72 41 81Z", B)}${F("M102 40C108 40 111.6 46 108.6 50C104.6 53.4 98 50 95 46Z", T)}
      ${F("M24 58C27 51 36 51 42 53C35 55 28 58 26 66Z", T, 0.8)}
      ${L("M34 60C42 64 42 74 38 82M82 52C80 60 76 64 70 66C66 70 68 76 74 78M22 92l8-3M85 78l5-4", c.shade, 2)}
      ${P("M21.6 100H32.4L34 105H23ZM78 89L88 93.6L84 98L75 93Z", D, c.line, 2)}
      ${L("M88 27Q93 25 97 29", c.line, 2)}${ceye(93, 34, 4.4)}${O(106, 45, 1.5, 2, c.line)}${L("M99 51.4Q104 51 108 49", c.line)}${O(94, 43, 3, 1.8, "#ff9d8a")}
      ${P("M83 14C91 17 93 24 90 31C88 27 85 26 82 29C82 38 80 42 78 50C80 56 76 62 76 70C70 66 70 60 69 55C66 60 66 65 62 70C56 62 58 53 61 46C58 48 55 49 51 49C54 36 65 20 83 14Z", D, c.line)}
      ${L("M80 20C71 28 70 40 66 50M84 24C76 32 78 42 73 56", c.shade)}${L("M71 26C64 34 68 42 62 54", W, 2.8)}${F("M67 35q-8-1-9 4 7 2 9-4ZM65 45q7-4 10 1-6 4-10-1Z", W)}</g>
    ${P("M81 24L83 8L92 20Z", c.body, c.line, 2.2)}${F("M84 20L84.6 13L88.6 19Z", D)}
    ${L("M14 107q9 4 19 1M56 109q12 2 24-2M88 103q5 1 9-1", "#fff", 1.6)}${F("M76 101q-3-4 0-7 3 4 0 7ZM88 104q-2-4 1-6 2 4-1 6Z", WATER)}`; },

  // ── Ogopogo — looping lake serpent with a goat-like horned head, beard, finned back and split tail (float) ──
  ogopogo: (c) => { const B = belly(c), d = "M15 60C14 84 21 98 34 96C48 94 42 68 55 67C69 66 62 97 78 96C95 94 93 74 88 62C85 54 82 48 82 38"; return `
    ${floorShadow(56, 108, 40)}
    <g class="tail-wag">${P("M15 66C6 62 5 52 9 44C13 48 15 50 16 54C19 48 23 45 29 46C28 56 24 64 15 66Z", c.shade, c.line)}</g>
    <g class="breathe">${P("M44 70L46 56L53 60L58 51L64 60L72 58L70 72ZM86 78L103 80L96 71L105 65L94 59L98 50L88 48L84 58Z", c.shade, c.line)}
      ${tube(d, c.body, c.line, 15)}${`<path d="${d}" fill="none" stroke="${c.shade}" stroke-width="13" stroke-dasharray="1.6 7.4" opacity=".55"/>`}
      ${L("M25 90C28 98 36 99 42 92M68 88C72 100 84 100 90 90", B, 4)}</g>
    <g class="head-tilt">${P("M74 26C64 26 58 32 57 40C62 39 64 40 66 42C63 45 62 49 63 54C70 53 76 48 78 42Z", c.shade, c.line)}
      ${P("M79 20C76 13 78 9 84 8C83 13 86 16 87 20Z", HORN, HORNL, 2)}
      ${P("M92 50C93 57 91 61 96 65C100 60 101 54 99 49Z", c.shade, c.line)}
      ${P("M70 34C69 23 78 16 88 18C96 20 100 27 108 32C113 37 111 46 104 48C94 51 88 50 82 48C74 46 70 42 70 34Z", c.body, c.line)}
      ${P("M72 24C64 22 60 16 61 12C68 11 76 15 79 21Z", c.body, c.line)}${P("M89 20C89 13 93 10 99 11C96 14 97 18 96 22Z", HORN, HORNL, 2)}
      ${F("M98 36C104 34 111 38 109 42C106 47 98 48 90 47C90 42 93 38 98 36Z", B)}
      ${ceye(88, 31, 4.6)}${O(106, 36, 1.4, 1.6, c.line)}${L("M92 43Q100 45 107 41", c.line)}${O(83, 39, 3.2, 2, "#f07f86")}</g>`; },

  // ── Sasquatch — big shaggy forest giant sitting down, pointed crown, soles of its huge feet out, waving hello ──
  sasquatch: (c) => { const S = tint(c.body, 0.66), foot = O(84, 93, 14, 15, c.body, c.line) + F("M84 85C91 85 94 91 92 98C90 105 78 105 76 98C74 91 77 85 84 85Z", S) + O(74.5, 82, 3.4, 4, S, c.line, 1.6) + O(81, 78.4, 3.4, 4, S, c.line, 1.6) + O(88, 78.4, 3.2, 3.8, S, c.line, 1.6) + O(94, 82, 3, 3.6, S, c.line, 1.6); return `
    ${floorShadow(60, 107, 42)}
    ${P("M36 58L28 60L30 67L21 70L25 78L17 84L25 90Q32 96 40 90L44 74Z", c.shade, c.line)}
    <g class="tail-wag">${P("M80 66L86 60L86 52L91 48L89 40L93 34Q90 26 95 22L98 27L101 19L104 26L109 20L110 28L114 28Q113 38 107 42L110 50L104 54L105 63L98 66L98 74L88 80Z", c.shade, c.line)}${F("M98 30Q104 27 107 32Q105 39 100 38Q96 35 98 30Z", S)}</g>
    <g class="breathe">${P(sym("60 44 C76 44 84 50 87 60 L93 66 L88 70 L95 78 L90 82 L95 92 C90 104 76 106 60 106"), c.body, c.line)}
      ${F(sym("60 62 L68 64 L74 72 L72 78 L74 88 C68 94 64 94 60 94"), tint(c.body, 0.3))}${L("M52 72l3 5 3-5M62 72l3 5 3-5M56 84l4 5 4-5", c.shade)}</g>
    ${both(foot)}
    <g class="head-tilt">${P(sym("60 6 L64 12 L69 12 L71 19 L78 23 L77 30 L84 34 L81 40 L87 46 L81 50 L82 57 L75 58 L73 64 L66 63 L60 68"), c.body, c.line)}
      ${P(sym("60 32 C64 27 74 28 76 37 C78 48 72 58 60 58"), S, c.line, 1.8)}
      ${both(ceye(67.5, 40, 4) + L("M63 33Q69 29 74 33", c.line, 2.8) + O(72, 48, 2.8, 1.8, "#f08d72"))}
      ${F("M55 46Q60 42 65 46Q65 50 60 50Q55 50 55 46Z", c.line)}${P("M54 52Q60 54 66 52Q65 57 60 57Q55 57 54 52Z", "#8c2f35", c.line, 1.4)}</g>`; },

  // ── Owlman — man-sized owl of Mawnan church: pointed ears, glowing eyes in a face disc, cloak-like wings, long legs (float) ──
  owlman: (c) => { const B = belly(c), D = deepen(c.shade, 0.25), T = tint(c.body, 0.45), K = "#33302f"; return `
    ${floorShadow(60, 109, 22)}
    ${both(P("M64 78L64 95L70 95L75 78Z", c.shade, c.line) + L("M67 96L60.5 105M67 96L67 107M67 96L74 105", K, 3.2))}
    <g class="tail-wag">${both(P("M74 48C90 48 104 58 110 76L104 77L106 88L98 85L97 96L89 90L84 97C76 86 74 70 72 60Z", c.shade, c.line) + L("M88 62Q96 70 101 80M83 68Q90 76 94 88M79 76Q82 84 85 90", D, 2))}</g>
    <g class="breathe">${P(sym("60 44 C76 44 84 54 82 68 C80 82 72 91 60 93"), c.body, c.line)}${F(sym("60 58 C72 58 75 66 73 74 C70 84 66 88 60 89"), B)}
      ${L("M52 66l3 3 3-3M62 66l3 3 3-3M57 73l3 3 3-3M50 73l2 2 2-2M66 73l2 2 2-2M53 80l3 3 3-3M61 80l3 3 3-3", c.shade)}</g>
    <g class="head-tilt">${P(sym("60 18 C64 18 68 19 71 21 Q80 16 85 7 Q88 18 85 30 C89 44 84 56 73 59 C68 60 64 60 60 64"), c.body, c.line)}
      ${both(F("M76 21Q81 17 83.5 13Q85 20 82 26Z", D))}
      ${P(sym("60 31 C64 23 78 24 81 35 C84 47 75 56 60 57"), T, c.line, 1.8)}
      ${both(glow(70.5, 39, 7.2, "#ff6a3c") + L("M62 29Q70 25 79 29", c.line, 3))}
      ${P("M60 42Q65 44 63 50L60 56L57 50Q55 44 60 42Z", K, INK, 1.2)}${L("M54 23l2 3M60 22v4M66 23l-2 3", D, 2)}</g>`; },

  // ── Dover Demon — crouched on a rock on spindly limbs, huge melon head, two glowing amber eyes, no mouth ──
  doverdemon: (c) => { const T = tint(c.body, 0.5), leg = tube("M68 84C80 72 88 72 88 80C88 88 84 92 82 97", c.shade, c.line, 5.4) + L("M82 98l-6 4M82 98l0 6M82 98l6 4", c.line, 2.6),
    arm = tube("M70 70C88 60 101 66 101 80C101 90 98 96 98 101", c.body, c.line, 5) + L("M98 100l-7 6M98 100l-2 9M98 100l5 9M98 100l10 5", c.line, 4.6) + L("M98 100l-7 6M98 100l-2 9M98 100l5 9M98 100l10 5", c.body, 2); return `
    ${P("M9 106Q12 98 24 97Q36 92 50 95Q66 90 80 94Q98 92 105 98Q112 102 111 109Q60 113 9 109Z", "#6d7480", "#434953")}${F("M22 101Q36 95 52 98Q40 100 32 105ZM70 98Q84 95 96 98Q84 99 78 103Z", "#8d95a1")}
    ${both(leg)}
    <g class="breathe">${P(sym("60 58 C70 60 75 70 74 82 C73 90 66 92 60 92"), c.body, c.line)}${F(sym("60 70 C66 70 68 76 67 82 C66 87 63 88 60 88"), T)}</g>
    ${both(arm)}
    <g class="head-tilt">${P(sym("60 10 C80 9 93 23 91 41 C89 56 75 66 60 66"), c.body, c.line)}${F("M38 28C42 18 52 14 60 14C50 20 44 26 41 36C38 36 37 32 38 28Z", "#fff", 0.55)}
      ${F(sym("60 60 C70 60 80 55 86 46 C82 58 72 64 60 64"), c.shade)}
      ${both(`<ellipse cx="74" cy="41" rx="10" ry="12" fill="${AMBER}" opacity=".3"/><g class="blink"><ellipse cx="74" cy="41" rx="7.6" ry="9.6" fill="${AMBER}" stroke="${INK}" stroke-width="1.6"/><ellipse cx="73" cy="42" rx="3.4" ry="5" fill="${INK}"/><circle cx="71.4" cy="37.6" r="2" fill="#fff"/></g>`)}
      ${O(58, 53, 0.9, 0.7, c.line)}${O(62, 53, 0.9, 0.7, c.line)}</g>`; },

  // ── Flatwoods Monster — hovering giant: ace-of-spades cowl, glowing red face, pleated metal skirt, clawed little arms (float) ──
  flatwoodsmonster: (c) => { const D = deepen(c.shade, 0.3), T = tint(c.body, 0.35); return `
    ${O(60, 106, 30, 6, "#ffd36a")}${O(60, 105, 22, 4, "#fff2bf")}
    <g class="breathe">${P(sym("60 58 C72 58 77 64 79 72 C84 82 88 90 92 99 Q76 105 60 105"), c.shade, c.line)}
      ${F("M54 70L66 70L72 103L48 103ZM76 72L82 84L86 100L80 101ZM44 72L38 84L34 100L40 101Z", c.body)}${L("M54 72L48 103M66 72L72 103M75 72L80 101M45 72L40 101", c.line)}
      ${F("M57 72L60 72L59 102L53 102Z", T)}${P("M42 73Q60 80 78 73L79 67Q60 74 41 67Z", D, c.line, 2)}</g>
    ${both(tube("M77 66C88 68 94 74 95 81", c.body, c.line, 5) + L("M95 82L89 89M95 82L96 92M95 82L102 88", c.line, 3.4))}
    <g class="head-tilt">${P(sym("60 7 C64 18 91 30 92 47 C92 60 78 65 70 58 C70 62 72 65 74 67 L60 67"), c.body, c.line)}
      ${F(sym("60 14 C64 24 85 33 87 46 C87 32 72 26 60 14"), T)}
      ${O(60, 45, 17, 16, INK, c.line, 2)}${O(60, 45.6, 14, 13.2, "#d8453c")}${O(60, 51, 9, 6, "#ef6a52")}
      ${both(`<circle cx="66.5" cy="43.5" r="6.4" fill="#ffe27a" opacity=".35"/><g class="blink"><circle cx="66.5" cy="43.5" r="4.6" fill="#ffe27a" stroke="${INK}" stroke-width="1.2"/><circle cx="66" cy="44" r="2" fill="${INK}"/></g>`)}
      ${L("M56 53Q60 56 64 53", INK)}</g>`; },

  // ── Thunderbird — storm eagle with raised, long-feathered wings, plumed head in profile, lightning in its talons (float) ──
  thunderbird: (c) => { const B = belly(c), D = deepen(c.shade, 0.25), Y = "#ffd23e", YL = "#a87607"; return `
    ${floorShadow(60, 109, 22)}
    <g class="tail-wag">${P("M50 78L38 98L46 96L48 104L55 99L60 107L65 99L72 104L74 96L82 98L70 78Z", c.shade, c.line)}${L("M52 84L47 95M60 86V99M68 84L73 95", D, 2)}</g>
    <g class="tail-wag">${both(P("M68 58C72 40 86 20 108 9C110 15 109 20 106 25L113 25C113 32 110 37 106 41L111 43C109 50 104 54 99 56L102 60C96 67 86 72 72 74Z", c.shade, c.line) +
      F("M72 58C76 44 86 32 96 26C97 36 94 46 86 54C82 58 76 62 72 64Z", c.body) + L("M84 44L104 26M84 52L103 42M82 60L97 56", D, 2))}</g>
    ${both(P("M65 87L79 81L77 88L91 85L75 101L78 92L66 95Z", Y, YL, 1.8) + L("M66 80L68 91M68 90L63 92M68 90L72 93", YL, 4) + L("M66 80L68 91M68 90L63 92M68 90L72 93", Y, 2))}
    <g class="breathe">${P(sym("60 42 C74 42 80 54 78 66 C76 78 68 86 60 90"), c.body, c.line)}${F(sym("60 56 L64 60 L68 56 L71 62 C70 74 66 80 60 84"), B)}
      ${L("M54 66l3 4 3-4 3 4 3-4M56 74l4 4 4-4", c.shade)}</g>
    <g class="head-tilt">${P("M50 26C42 26 36 20 34 12C40 13 44 14 48 17C46 13 47 10 49 7C54 10 59 14 62 18Z", c.shade, c.line)}
      ${P("M45 50C44 36 48 22 61 18C72 15 81 21 82 30C82 38 76 41 73 44C73 50 74 54 76 58L69 55L66 61L60 56L54 61L51 55L44 58Z", c.body, c.line)}
      ${F("M62 32C68 24 78 26 80 31C78 38 72 41 66 40C62 38 61 35 62 32Z", B)}
      ${P("M78 25C88 24 96 30 95 42C92 39 89 38 84 38C79 39 76 37 76 34Z", Y, YL, 2)}${L("M77 34Q84 35 89 34", YL)}${ceye(71, 31, 3.8)}${L("M64 25L76 26", c.line, 3)}</g>`; },

  // ── Yowie — squat, broad brute of the Australian bush: knuckles on the ground, wide flat nose, tufted ears, upward fangs ──
  yowie: (c) => { const S = tint(c.body, 0.55), D = deepen(c.shade, 0.15); return `
    ${floorShadow(60, 107, 46)}
    ${both(P("M62 84L82 80Q88 92 84 98Q90 104 86 108L64 108Q60 100 62 84Z", c.shade, c.line) + L("M73 108v-3.5M79 108v-3.5", c.line, 1.6))}
    <g class="breathe">${P(sym("60 28 C82 27 96 38 99 54 L93 58 L95 67 L87 68 L88 78 L80 79 L80 88 L71 88 L67 95 L60 91"), c.body, c.line)}
      ${F(sym("60 58 C72 58 78 66 76 76 C73 86 66 88 60 87"), S)}${O(60, 79, 1.6, 1.2, c.line)}</g>
    ${both(P("M88 42C104 46 112 62 110 78L113 84L108 88L109 98Q112 107 102 108L89 108Q84 104 88 96L85 90L90 85L86 78L91 72C92 64 86 60 82 56Z", c.body, c.line) + L("M94 108v-5M100 108v-5M98 62l3 5 4-4M96 76l4 5 4-5", c.shade, 2))}
    <g class="head-tilt">${both(P("M80 34L92 25L91 32L98 34L91 40L94 46L82 46Z", c.shade, c.line))}
      ${P(sym("60 13 L65 9 L67 14 L74 13 L74 19 C84 24 87 34 86 44 C84 58 74 64 60 64"), c.body, c.line)}
      ${P(sym("60 33 C66 28 80 30 81 40 C82 53 74 60 60 60"), S, c.line, 1.8)}
      ${both(ceye(70.5, 38, 3.8) + P("M60 32Q70 24 83 32Q82 37 71 33Q64 33 60 36Z", D, c.line, 1.6))}
      ${P(sym("60 41 C64 40 70 43 70 47 C69 50 64 50 60 49"), D, c.line, 1.6)}${both(O(64.6, 46.4, 1.6, 1.2, INK))}
      ${L("M49 53Q60 57 71 53", c.line, 2)}${both(P("M65.5 55l1.6-6 2.8 5Z", TOOTH, c.line, 1.2))}</g>`; },

  // ── Mokele Mbembe — Congo river sauropod walking side-on, long neck and longer tail, chewing a vine ──
  mokelembembe: (c) => { const B = belly(c), D = deepen(c.shade, 0.15), G = "#5fa845"; return `
    ${floorShadow(62, 107, 42)}
    ${P("M44 76L42 106L53 106L56 84ZM78 78L82 90L79 106L90 106L92 88L92 72Z", c.shade, c.line)}
    <g class="tail-wag">${P("M82 62C94 66 102 78 113 70C115 80 108 90 98 89C90 88 84 84 78 80Z", c.body, c.line)}</g>
    <g class="breathe">${P("M9 26C8 16 18 10 28 13C39 17 39 28 38 38C37 48 42 54 52 52C70 46 86 52 92 64C97 72 98 80 95 86C91 87 87 86 84 84C84 92 82 98 82 106L69 106C69 96 68 90 65 85C60 87 54 87 48 85C46 92 45 98 46 106L33 106C34 94 32 86 29 78C24 66 24 52 25 40C25 34 22 33 18 34C12 34 9 31 9 26Z", c.body, c.line)}
      ${F("M27 38C26 52 26 66 32 78C46 86 62 86 70 80C56 80 42 74 38 62C34 54 30 46 27 38Z", B)}
      ${L("M31 46l3-1M30 54l5-1M32 63l5-2M36 71l5-3", c.shade, 1.5)}${F("M54 57Q58 53 63 56Q62 61 57 61ZM68 60Q74 56 79 61Q76 67 70 65ZM80 70Q85 67 88 72Q86 77 81 75ZM60 67Q64 65 66 69Q63 72 60 70Z", D)}
      ${F("M54 51L58 45L62 50L67 45L70 50L76 47L78 53L84 52L85 57Z", c.shade)}${L("M54 51L58 45L62 50L67 45L70 50L76 47L78 53L84 52L85 57", c.line, 2)}
      ${L("M36 106v-3M41 106v-3M72 106v-3M77 106v-3", c.line, 1.6)}
      ${ceye(22, 22, 3.8)}${O(12.5, 21, 1.1, 1.4, c.line)}${L("M10 28Q15 31 21 29", c.line)}${O(27, 28, 2.6, 1.6, "#ff9d8a")}
      ${L("M13 29C12 36 15 40 13 46", G, 2.4)}${P("M13 36Q6 34 7 41Q12 42 13 36ZM14 42Q20 40 21 46Q16 48 14 42ZM13 46Q9 50 12 54Q16 51 13 46Z", G, "#346d25", 1.4)}</g>`; },

  // ── Ahool — Javan giant bat: monkey face with big dark eyes, huge scalloped wings, feet dangling (float) ──
  ahool: (c) => { const S = tint(c.body, 0.7), D = deepen(c.shade, 0.2); return `
    ${floorShadow(60, 109, 24)}
    <g class="tail-wag">${both(P("M70 52C80 42 86 28 92 20C102 28 111 46 112 72C106 68 100 70 97 78C92 72 86 74 83 84C79 78 74 78 68 82Z", c.shade, c.line) +
      L("M92 21C93 40 96 60 97 77M91 24C86 44 84 64 83 82", c.line, 2.2) + P("M92 21Q90 14 94 11Q96 16 95 22Z", HORN, HORNL, 1.6))}</g>
    ${both(P("M64 86L64 96L60.5 104L65 101L67 106L69 101L74 103L71 95L73 84Z", D, c.line, 2))}
    <g class="breathe">${P(sym("60 44 C74 44 80 54 79 66 L82 71 L77 74 L78 81 L72 82 L70 90 L64 88 L60 93"), c.body, c.line)}
      ${F(sym("60 62 L65 60 L70 64 L69 74 L66 80 L60 84"), S)}${L("M55 68l2.5 4 2.5-4 2.5 4 2.5-4", c.shade)}</g>
    <g class="head-tilt">${both(P("M71 24C78 14 86 11 90 13C93 22 90 34 80 40Z", c.body, c.line) + F("M77 25Q82 18 87 17Q88 26 81 33Z", "#e7a59a"))}
      ${P(sym("60 13 L64 18 L69 17 C80 22 84 32 82 42 C80 54 70 60 60 60"), c.body, c.line)}
      ${P(sym("60 29 C64 24 76 25 77 35 C78 42 73 45 71 48 C69 55 65 57 60 57"), S, c.line, 1.8)}
      ${both(ceye(68.4, 36, 5.2) + L("M62 28.5Q69 24 75 29", c.line, 2.2))}
      ${both(O(62.2, 44.6, 1.2, 1.6, c.line))}${L("M51 49Q60 54 69 49", c.line, 2)}${both(P("M63 51.3l3.6-.7-1.4 4.6Z", TOOTH, c.line, 1))}</g>`; },

  // ── Yeren — wild man of Shennongjia: upright and long-haired, hair parted round a kind face, holding a bamboo stalk ──
  yeren: (c) => { const S = "#e9b48c", SL = "#8a5030", G = "#7dbb4c", GL = "#3f7425"; return `
    ${floorShadow(60, 107, 32)}
    ${both(P("M61 84L78 80C80 90 78 96 77 100L85 104Q87 108 83 108L64 108Z", c.shade, c.line))}
    ${P("M38 50C28 58 24 70 28 80L24 84L31 88C35 94 42 92 43 86C40 78 42 72 46 66Z", c.shade, c.line)}
    <g class="breathe">${P(sym("60 40 C76 42 83 52 83 64 L87 70 L82 72 L85 80 L79 82 L81 90 L74 90 L71 96 L66 92 L60 97"), c.body, c.line)}
      ${F(sym("60 58 L66 60 L71 68 L69 80 L64 86 L60 84"), tint(c.body, 0.3))}${L("M52 68l3 5 3-5M62 68l3 5 3-5M57 78l3 4 3-4", c.shade)}</g>
    ${tube("M92 14L96 100", G, GL, 5)}${L("M90.4 32h5.4M91.2 50h5.4M92.8 68h5.4M93.6 86h5.4", GL, 2)}${P("M94 18Q104 8 113 12Q108 22 94 21ZM92 16Q84 6 77 9Q80 18 92 19ZM96 36Q106 32 112 38Q106 44 96 40Z", G, GL, 1.8)}
    ${P("M76 48C88 50 96 56 100 60Q105 66 99 71Q94 73 90 70C84 70 78 70 74 68Z", c.body, c.line)}${P("M89 58Q95 54 101 59Q104 64 99 67Q92 68 89 65Z", S, SL, 1.8)}${L("M93 61l8 0M93 64.4l7 0", SL, 1.3)}
    <g class="head-tilt">${P(sym("60 8 C78 7 86 20 85 34 C85 42 90 48 88 58 L82 55 L80 65 L74 58 L70 66 L60 60"), c.shade, c.line)}
      ${P(sym("60 22 C72 21 77 29 76 38 C75 50 68 56 60 56"), S, SL, 1.8)}
      ${P(sym("60 60 L64 64 L67 59 L73 60 L73 52 L77 46 L75 40 C72 48 66 49 60 48"), c.body, c.line, 2)}
      ${both(P("M60 13C70 10 80 17 82 30C83 38 81 42 79 45C76 34 70 26 60 23Z", c.body, c.line, 2) + ceye(67.5, 36, 3.6) + L("M64 29.6Q68 27.6 72 30", c.line, 2.4) + O(72, 42.5, 2.4, 1.6, "#d9705a"))}
      ${F("M57 41Q60 37 63 41Q63 44 60 44Q57 44 57 41Z", SL)}${P("M54.5 49.6Q60 51.5 65.5 49.6Q64 54.5 60 54.5Q56 54.5 54.5 49.6Z", "#8c2f35", c.line, 1.3)}</g>`; },

  // ── Grootslang — elephant head on a heap of python coils; its trunk guards a stolen diamond ──
  grootslang: (c) => { const B = belly(c), D = deepen(c.shade, 0.15); return `
    ${floorShadow(60, 107, 46)}
    <g class="tail-wag">${P("M90 88C104 84 106 70 101 58C100 52 102 46 107 42C112 54 114 72 109 84C105 94 98 98 90 98Z", c.shade, c.line)}${L("M102 62l8-3M104 71l9-1M102 80l8 2", c.line)}</g>
    <g class="breathe">${P("M10 96C10 85 24 82 60 82C96 82 110 85 110 96C110 106 96 108 60 108C24 108 10 106 10 96Z", c.body, c.line)}
      ${P("M20 80C20 70 34 67 60 67C86 67 100 70 100 80C100 90 86 92 60 92C34 92 20 90 20 80Z", c.body, c.line)}
      ${F("M16 101C30 106 90 106 104 101C96 108 24 108 16 101ZM26 86C40 90 80 90 94 86C86 92 34 92 26 86Z", B)}
      ${F("M22 90l6 5-7 4-6-4ZM36 95l6 4-6 4-6-4ZM98 90l6 5-7 4-6-4ZM84 95l6 4-6 4-6-4ZM30 75l6 4-7 4-5-4ZM90 75l6 4-7 4-5-4Z", D)}
      ${P(sym("60 44 C76 44 80 60 82 78 C74 84 66 84 60 84"), c.body, c.line)}</g>
    <g class="head-tilt">${both(P("M76 22C92 8 110 16 112 34C113 50 100 62 88 58C80 54 76 44 74 38Z", c.shade, c.line) + F("M84 27C94 18 105 24 106 36C106 46 98 53 90 51C85 45 83 36 84 27Z", "#e8a08c", 0.75))}
      ${P(sym("60 11 C76 9 85 20 84 34 C83 48 76 56 70 60 L60 62"), c.body, c.line)}
      ${both(P("M69 53C77 56 81 64 77 74C74 68 68 66 65 61Z", TOOTH, HORNL, 1.8) + ceye(72.5, 34, 4.4) + L("M68 25Q74 22 79 27", c.line, 2.2) + O(76, 45, 3, 2, "#ee8f6e"))}
      ${P("M42 76L52 76L56 82L47 93L38 82Z", "#8fe3f7", "#2b7f98", 1.8)}${L("M38 82H56M44 82L47 92L50 82L47 76Z", "#2b7f98", 1.2)}
      ${P("M50 42C50 38 70 38 70 42C71 56 70 68 66 76C62 84 52 84 48 78C46 73 50 70 54 73C58 74 58 66 56 60C53 52 50 48 50 42Z", c.body, c.line)}${L("M53 46Q60 49 67 46M54 53Q61 56 68 53M57 60Q63 62 68 60M59 67Q63 69 67 67", c.shade, 1.8)}</g>`; },
};

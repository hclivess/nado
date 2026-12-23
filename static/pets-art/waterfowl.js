// waterfowl.js — hand-drawn SVG art for WATERFOWL (ducks, divers, seabirds & waders, NADO Pets).
// Every bird has its own silhouette and does what the species is known for: ducks ride the water, the cormorant dries
// its wings, the gannet dives, the skua calls. The outline is drawn last (skin()), over the markings.
// The coat c (body / shade / line) carries the plumage; bills, feet, eyes and the true plumage marks that
// make a species (mallard head, mandarin sails, loon chequers, frigate pouch) are fixed.
import { INK, ceye, floorShadow, belly, tint, deepen, mirror } from "../pets-draw.js";

const WHT = "#fbf6ee";    // true white plumage
const ORG = "#f0973a";    // orange bills, webbed feet, mandarin sails
const RED = "#dd4a3d";    // red eyes, red bills
const YEL = "#f2c94c";    // yellow bills, bare throat
const BLUE = "#43b3e6";   // booby feet
const HORN = "#59626e";   // dark horn bills, grey legs
const WATER = "#4f9ac7";  // the patch of water a swimmer sits in

const shp = (d, fill, line, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${line}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const flat = (d, fill, o) => `<path d="${d}" fill="${fill}"${o ? ` opacity="${o}"` : ""}/>`;
const mark = (d, col, w = 1.6, o) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o ? ` opacity="${o}"` : ""}/>`;
// one silhouette: fill, then the markings, then the outline over both
const skin = (d, fill, inner, line, w = 2.6) => flat(d, fill) + inner + shp(d, "none", line, w);
// outlined stroke: legs, toes, quills
const limb = (d, col, line, w = 3) => mark(d, line, w + 2.8) + mark(d, col, w);
// a bird's eye with a coloured iris
const beye = (x, y, r, iris) => `<g class="blink"><circle cx="${x}" cy="${y}" r="${r}" fill="${iris}" stroke="${INK}" stroke-width="1.2"/><circle cx="${x}" cy="${y}" r="${(r * 0.55).toFixed(1)}" fill="${INK}"/><circle cx="${(x - r * 0.3).toFixed(1)}" cy="${(y - r * 0.35).toFixed(1)}" r="${(r * 0.28).toFixed(1)}" fill="#fff"/></g>`;
// water: the pool behind a swimmer, and the ripples in front that hide the keel
const pool = (cx, y, w) => `<ellipse cx="${cx}" cy="${y}" rx="${w}" ry="${(w * 0.2).toFixed(1)}" fill="${WATER}" opacity=".5"/>`;
const ripples = (cx, y, w) => mark(`M${cx - w} ${y} q${w / 4} 5 ${w / 2} 0 t${w / 2} 0 t${w / 2} 0 t${w / 2} 0`, "#a8d8f0", 2.2) + mark(`M${(cx - w * 0.6).toFixed(1)} ${y + 6} q${(w / 5).toFixed(1)} 3 ${(w * 0.4).toFixed(1)} 0 t${(w * 0.4).toFixed(1)} 0`, "#a8d8f0", 1.6, .7);

export const ART_WATERFOWL = {
  // ── SWIMMERS ─────────────────────────────────────────────────────────────────────────────
  // Mallard — the classic drake: bottle-green head, white collar, curled tail feathers, blue wing patch
  mallard: (c) => `
    ${pool(60, 97, 48)}
    <g class="tail-wag">${shp("M36 66 C28 68 18 64 9 54 C8 68 14 82 30 86 Z", WHT, c.line)}${mark("M20 62 C12 56 14 46 22 48 C26 50 24 54 21 53", c.line, 3)}</g>
    <g class="breathe">
      ${skin("M72 52 C74 58 66 58 56 58 C42 58 30 62 20 72 C20 88 34 98 54 98 L76 98 C94 97 104 84 101 70 C99 60 93 56 94 48 Z", c.body,
        flat("M72 52 C76 62 72 72 78 82 C84 90 96 88 101 78 C103 64 93 58 94 48 Z", "#8a5638") + flat("M22 80 C40 90 64 92 88 92 L76 98 H50 C34 97 24 90 22 80 Z", tint(c.body, 0.6)), c.line)}
      ${shp("M66 62 C50 58 36 62 26 72 C36 86 58 90 72 80 C76 72 74 64 66 62 Z", c.shade, c.line, 2.2)}${shp("M38 76 L56 74 L54 82 C48 83 42 81 38 76 Z", "#3f79c9", WHT, 1.8)}${mark("M42 68 Q56 64 68 70", c.line, 1.6, .6)}
      <g class="head-tilt">
        ${shp("M98 27 C104 29 110 31 114 34 C115 38 111 40 106 40 L95 40 Z", "#f2c33f", INK, 2)}${mark("M99 35 Q106 37 112 36", "#9a6f16", 1.4)}
        ${shp("M70 52 C62 44 61 28 70 19 C78 11 92 13 98 22 C103 31 99 42 95 52 Q82 58 70 52 Z", "#2f8a5e", "#154a33", 2.6)}${flat("M70 46 C66 38 66 28 72 22 C70 32 72 42 80 50 Z", "#54b685")}
        ${mark("M71 53 Q83 59 95 53", WHT, 4)}${ceye(87, 29, 4)}
      </g>
    </g>${ripples(60, 97, 46)}`,

  // Wood Duck — ornate: long slicked-back crest, white bridle lines, red eye and tricoloured bill, pale flank
  woodduck: (c) => `
    ${pool(60, 97, 48)}
    <g class="tail-wag">${shp("M34 70 C24 70 14 64 7 57 C8 72 16 84 32 88 Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${skin("M70 50 C72 58 64 60 54 60 C40 60 28 66 20 76 C22 90 36 98 54 98 L76 98 C94 97 103 85 100 71 C98 60 92 56 92 46 Z", c.body,
        flat("M70 50 C74 62 70 74 76 88 C88 92 100 84 100 72 C98 60 92 56 92 46 Z", "#8c3f3a") + mark("M79 66 v1 M87 64 v1 M83 73 v1 M91 72 v1 M81 81 v1 M89 80 v1", WHT, 2.6) + flat("M26 82 C40 78 60 78 74 86 L78 96 L54 98 C40 98 30 92 26 82 Z", "#e2c07e") + mark("M73 60 Q70 76 78 93", WHT, 3), c.line)}
      ${shp("M62 62 C48 60 34 64 22 76 C38 86 60 86 70 78 C72 70 70 64 62 62 Z", c.shade, c.line, 2.2)}${mark("M36 74 Q50 80 66 76", "#4a8fd6", 3.4)}
      <g class="head-tilt">
        ${shp("M95 26 C101 28 107 30 109 34 C109 38 104 40 95 40 Z", RED, INK, 2)}${flat("M103 30 C107 31 109 33 108.6 36 L104 38 Z", INK)}${mark("M96 28 L96 38", YEL, 2.4)}
        ${skin("M72 50 C70 54 60 60 48 60 C50 52 50 46 52 38 C54 24 66 13 80 14 C92 15 98 24 98 33 C97 42 93 48 92 52 Q82 56 72 50 Z", "#2c7a63",
          flat("M80 14 C92 15 98 24 98 33 L84 32 C76 28 68 30 56 40 C58 24 68 13 80 14 Z", "#4c3b7e") + flat("M97 38 C92 42 86 40 80 42 C80 48 76 50 74 52 Q84 56 92 52 C93 48 96 43 97 38 Z", WHT) + mark("M94 22 C82 18 64 22 53 42 M78 36 C70 40 60 48 51 57", WHT, 2.4), "#14283a", 2.6)}
        ${beye(85, 28, 4.6, RED)}
      </g>
    </g>${ripples(60, 97, 46)}`,

  // Mandarin Duck — flamboyant: two upright orange sails, white brow sweep, fiery whiskered cheeks, red bill
  mandarinduck: (c) => `
    ${pool(60, 98, 48)}
    <g class="tail-wag">${shp("M32 72 C22 72 14 68 8 61 C9 76 18 88 32 90 Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${skin("M70 54 C72 62 62 64 52 64 C38 64 28 70 20 78 C22 92 36 99 54 99 L76 99 C94 98 103 87 100 74 C98 64 93 60 92 50 Z", c.body,
        flat("M24 84 C40 80 60 82 74 88 L78 98 L54 99 C38 98 28 94 24 84 Z", "#eec987") + mark("M72 62 Q68 78 77 95 M78 64 Q74 78 82 94", WHT, 3), c.line)}
      ${shp("M42 80 C30 70 24 52 28 36 C40 42 50 58 52 76 Z", ORG, "#8d4a14", 2.4)}${flat("M28 36 C26 48 28 62 36 74 C32 60 32 48 28 36 Z", WHT)}
      ${shp("M52 80 C42 66 40 48 47 32 C58 42 64 60 62 78 Z", "#f7ad52", "#8d4a14", 2.4)}${flat("M47 32 C42 46 44 62 52 77 C49 62 48 48 47 32 Z", WHT)}${mark("M54 50 Q59 62 58 74", "#c76a1e", 1.8)}
      ${shp("M66 76 C54 72 38 74 24 80 C38 90 58 90 68 84 Z", c.shade, c.line, 2.2)}
      <g class="head-tilt">
        ${shp("M95 31 C101 32 107 35 108 38 C108 42 102 43 94 42 Z", "#e2453f", INK, 2)}${flat("M104 34 C107 35.5 108.6 38 107.6 40.4 L104 41 Z", WHT)}
        ${skin("M72 54 C64 54 56 50 52 42 C56 40 58 34 60 30 C64 20 72 15 82 16 C93 18 98 27 97 36 C96 44 92 50 91 55 Q80 59 72 54 Z", ORG,
          flat("M97 34 C94 26 86 26 80 28 C70 32 62 40 52 42 C56 40 58 34 62 27 C70 22 82 20 95 28 Z", WHT) + flat("M95 25 C84 20 70 22 61 29 C65 19 73 15 82 16 C89 17 93 20 95 25 Z", "#b8452f") + flat("M96 27 C96 32 97 34 96 40 L90 36 Z", "#b8452f"), "#6b3413", 2.6)}
        ${shp("M88 42 C80 42 74 46 72 52 L66 58 L73 58 L71 64 L78 61 L79 67 L85 61 L89 64 L91 55 C94 50 94 44 88 42 Z", "#e87a28", "#8d4a14", 2)}${ceye(85, 33, 4)}
      </g>
    </g>${ripples(60, 98, 46)}`,

  // Teal — smallest duck, up on the bank: chestnut head with a green comma through the eye, bright wing patch, speckled chest
  teal: (c) => `
    ${floorShadow(58, 109, 28)}
    <g class="tail-wag">${shp("M32 62 C22 60 14 54 9 46 C6 62 14 78 32 82 Z", c.shade, c.line)}${flat("M12 54 C14 66 20 74 30 78 L32 70 C24 66 18 60 12 54 Z", "#f0d58a")}</g>
    ${limb("M50 84 V104 M66 84 V104", "#7f8894", c.line, 3.6)}${shp("M50 102 L43 109 H60 Z M66 102 L59 109 H76 Z", "#7f8894", c.line, 2.2)}
    <g class="breathe">
      ${skin("M66 44 C66 52 58 54 48 54 C34 54 24 62 22 72 C24 86 38 94 56 94 C78 94 94 84 94 68 C94 58 90 52 90 44 Z", c.body,
        flat("M70 48 C70 62 66 78 56 94 C78 94 94 84 94 68 C94 58 90 52 90 44 Z", tint(c.body, 0.55)) + mark("M78 58 v1 M86 56 v1 M74 66 v1 M82 65 v1 M90 64 v1 M72 75 v1 M80 74 v1 M87 73 v1 M70 84 v1 M78 82 v1", c.shade, 2.8), c.line)}
      ${shp("M58 56 C42 54 28 60 18 72 C32 84 56 86 66 76 C68 66 66 58 58 56 Z", c.shade, c.line, 2.2)}${shp("M30 73 C40 70 50 70 58 73 L56 80 C46 82 36 80 30 73 Z", "#34c26e", WHT, 2)}
      <g class="head-tilt">
        ${shp("M95 28 C102 29 108 31 110 35 C109 39 103 39 94 39 Z", HORN, INK, 2)}
        ${skin("M66 48 C58 40 58 24 67 17 C76 10 90 13 95 22 C100 31 95 40 91 48 Q79 54 66 48 Z", "#a5583a",
          flat("M94 26 C86 20 76 22 72 30 C70 38 67 44 64 45 C68 50 74 50 78 44 C84 36 90 34 94 26 Z", "#2f9b6b") + mark("M94 26 C86 19 75 21 71 30 C69 38 66 43 63 44 M94 29 C90 36 84 38 79 45 C76 49 72 50 68 49", "#f0d58a", 1.8), "#54281a", 2.6)}
        ${ceye(83, 28, 4)}
      </g>
    </g>`,

  // Merganser — fish-duck: ragged spiky crest, thin saw-edged red bill with a hooked tip, white collar, streaked chest
  merganser: (c) => `
    ${pool(56, 97, 46)}
    <g class="tail-wag">${shp("M28 76 L7 70 C8 82 16 90 30 92 Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${skin("M66 48 C70 60 60 66 48 66 C34 66 22 72 16 80 C20 92 34 98 52 98 L74 98 C90 97 97 86 94 74 C92 64 86 58 86 46 Z", c.body,
        flat("M67 55 C68 61 64 65 58 66 C64 76 66 86 78 94 C90 92 97 86 94 74 C92 66 88 62 86 54 Z", tint(c.body, 0.45)) + mark("M72 66 l2 4 M80 65 l1 4 M75 75 l2 4 M83 74 l1 4 M80 84 l2 3 M88 82 l1 3", c.shade, 2) + flat("M18 84 C34 90 60 92 76 94 L74 98 H52 C36 98 24 93 18 84 Z", WHT), c.line)}
      ${shp("M60 68 C46 66 30 70 18 80 C32 90 54 90 64 84 C68 76 66 70 60 68 Z", c.shade, c.line, 2.2)}${shp("M34 80 C42 76 50 76 58 79 L55 85 C46 87 40 85 34 80 Z", WHT, c.line, 1.6)}
      <g class="head-tilt">
        ${shp("M88 27 L108 31 C113 32 114 36 112 40 C110 38 108 37 105 37 L87 38 Z", RED, "#6d1d19", 2)}${mark("M89 33.6 l3 1.4 l3 -1.4 l3 1.4 l3 -1.4 l3 1.4 l3 -1", "#6d1d19", 1.3)}
        ${shp("M65 50 C62 44 61 42 58 41 L45 45 L52 37 L39 35 L51 30 L41 22 L55 23 L51 12 L64 18 C72 11 85 14 90 23 C94 31 90 39 87 50 Q76 55 65 50 Z", deepen(c.shade, 0.55), INK, 2.4)}${mark("M62 28 L52 25 M61 34 L50 34", c.shade, 2)}
        ${mark("M66 52 Q76 56.5 86 52", WHT, 4)}${beye(81, 27, 4.6, RED)}
      </g>
    </g>${ripples(56, 97, 44)}`,

  // Grebe — great crested: slim upright neck, black twin crest, rusty cheek ruff, a striped chick riding on its back
  grebe: (c) => `
    ${pool(58, 98, 48)}
    <g class="breathe">
      ${shp("M32 72 C24 68 24 56 32 52 C40 48 49 54 48 63 L52 76 Z", tint(c.body, 0.55), c.line, 2.2)}${mark("M29 55 Q36 54 46 60 M34 52 Q41 52 47 58 M30 62 Q36 60 44 66", c.line, 2)}${flat("M45 58 L53 60 L46 63 Z", "#e58aa0")}<circle cx="41.5" cy="58" r="2" fill="${INK}"/>
      ${skin("M74 44 C72 56 76 64 66 68 C52 68 38 68 26 72 C16 74 11 80 10 88 C22 98 42 99 60 99 L78 99 C94 98 100 86 96 74 C92 62 86 56 88 44 Z", c.body,
        flat("M86 44 C82 58 86 68 84 80 C80 92 62 94 40 93 C52 99 64 99 78 99 C94 98 100 86 96 74 C92 62 86 56 88 44 Z", WHT), c.line)}
      ${shp("M66 72 C50 68 30 72 16 84 C32 94 58 94 70 86 C74 80 72 74 66 72 Z", c.shade, c.line, 2.2)}${mark("M32 82 Q48 78 64 82 M40 88 Q52 87 62 88", c.line, 1.6, .6)}
      <g class="head-tilt">
        ${shp("M93 27 L113 33 L93 37 Z", "#e88796", INK, 2)}
        ${shp("M78 18 L66 9 L68 19 L57 16 L68 29 Z", deepen(c.line, 0.4), INK, 2.2)}
        ${shp("M70 30 C60 38 62 52 72 57 C80 60 88 54 90 46 L92 34 Z", "#c8683a", "#5a2a14", 2.2)}${mark("M69 40 Q68 49 74 54 M75 42 Q75 49 80 53", "#7e3c1c", 1.8)}
        ${skin("M68 28 C70 18 80 14 88 18 C95 22 97 28 95 34 C93 41 85 43 78 40 C72 38 67 34 68 28 Z", WHT, flat("M68 28 C70 18 80 14 88 18 C93 20 95 25 95 28 C86 22 78 26 68 32 Z", deepen(c.line, 0.4)), INK, 2.2)}
        ${beye(85, 29, 4.2, RED)}
      </g>
    </g>${ripples(58, 98, 46)}`,

  // Loon — riding low and long: chequered back, striped necklace, glossy dark head, ruby eye, dagger bill
  loon: (c) => `
    ${pool(58, 95, 50)}
    <g class="breathe">
      ${skin("M66 42 C68 56 60 60 48 61 C30 62 16 70 8 82 C20 94 40 97 58 97 L78 97 C96 96 103 84 99 72 C96 62 90 56 92 42 Z", c.body,
        flat("M91 48 C88 60 92 68 88 80 C82 91 60 93 36 92 C48 97 64 97 78 97 C96 96 103 84 99 72 C96 62 90 56 91 48 Z", WHT) + mark("M92 62 q-3 8 -1 16 M96 68 q-2 6 -1 12", c.line, 1.8), c.line)}
      ${skin("M64 62 C44 58 24 68 10 82 C28 92 58 92 74 82 C78 72 74 64 64 62 Z", c.shade, mark("M26 76 h3 M35 72 h3 M44 69 h3 M54 67 h3 M63 68 h3 M22 82 h3 M31 79 h3 M40 76 h3 M50 74 h3 M60 75 h3 M37 83 h3 M47 81 h3 M57 82 h3 M66 80 h3", WHT, 3.6).replaceAll("round", "butt"), c.line, 2.4)}
      <g class="head-tilt">
        ${shp("M96 26 C104 27 110 29 114 32 C109 36 102 38 95 38 Z", "#3b424c", "#8892a0", 1.8)}
        ${skin("M65 50 C60 40 58 26 68 18 C78 11 92 13 97 22 C101 31 96 40 92 50 Q78 56 65 50 Z", deepen(c.shade, 0.35), flat("M66 42 C62 32 64 24 71 19 C69 28 71 36 78 44 Z", "#3f7a6b", .8) + flat("M63 45 Q78 52 94 45 L92 50 Q78 56 65 50 Z", WHT) + mark("M69 48.4 v2.6 M74 49.4 v2.6 M79 49.8 v2.6 M84 49.4 v2.6 M89 48.4 v2.6", INK, 1.8), c.line)}
        ${beye(86, 28, 4.8, "#e8392f")}
      </g>
    </g>${ripples(58, 95, 48)}`,

  // Coot — round and sooty, striding ashore on huge lobed feet: chalk-white bill and forehead shield, red eye
  coot: (c) => { const LG = "#b9c98a", foot = (x) => shp(`M${x} 96 C${x + 4} 96 ${x + 5} 100 ${x + 9} 99 C${x + 13} 98 ${x + 15} 102 ${x + 19} 101 C${x + 24} 101 ${x + 26} 105 ${x + 22} 107 C${x + 16} 109 ${x + 12} 106 ${x + 7} 108 C${x + 2} 110 ${x - 1} 106 ${x - 6} 108 C${x - 12} 109 ${x - 13} 104 ${x - 9} 102 C${x - 5} 101 ${x - 4} 98 ${x} 96 Z`, LG, "#5f6d3a", 2.2) + mark(`M${x + 1} 102 L${x + 18} 104 M${x} 103 L${x - 7} 105`, "#5f6d3a", 1.4); return `
    ${floorShadow(58, 109, 34)}
    <g class="tail-wag">${shp("M28 54 L8 45 L12 54 L10 62 L32 74 Z", c.shade, c.line)}${flat("M12 60 L30 70 L32 74 L10 62 Z", WHT)}</g>
    ${limb("M46 84 L42 98 M68 84 L72 98", LG, "#5f6d3a", 4)}${foot(38)}${foot(72)}
    <g class="breathe">
      ${skin("M76 12 C64 12 57 20 58 31 C58 39 50 41 40 44 C26 48 18 58 21 71 C26 86 44 92 62 90 C80 88 92 76 91 60 C90 53 90 48 92 41 C97 26 90 12 76 12 Z", c.body,
        flat("M76 12 C64 12 57 20 58 31 C58 37 54 40 49 41.6 L55 47 L60 45 L64 52 L70 48 L75 55 L80 49 L85 54 L91 50 C91 46 91 44 92 41 C97 26 90 12 76 12 Z", deepen(c.shade, 0.4)) + flat("M27 80 C46 88 72 84 90 68 C86 82 76 89 62 90 C46 91 34 87 27 80 Z", tint(c.body, 0.3)), c.line)}
      ${shp("M56 52 C40 48 25 55 18 66 L28 68 L30 75 L41 74 L46 80 C56 80 65 74 66 66 C67 58 63 53 56 52 Z", c.shade, c.line, 2.2)}${mark("M30 64 Q44 62 56 66 M40 72 Q50 72 58 70", c.line, 1.6, .7)}${mark("M74 62 q3 3 6 0 M70 72 q3 3 6 0 M80 71 q3 3 6 0", c.shade, 1.8)}
      ${shp("M83 14.6 C88 12.6 92.6 17 94 23.4 C99 25 104 28 107 32 C103 35.4 97 36 91.6 34.6 C87 31 80 19 83 14.6 Z", WHT, INK, 2)}${mark("M92 29.8 Q100 30.4 105 33", "#a39a8c", 1.6)}${beye(76, 26, 5.2, "#f0483c")}${mark("M69 19.6 Q75 16.6 80 19", tint(c.shade, 0.25), 2)}
    </g>`; },

  // ── FISH-EATERS WITH LONG NECKS ─────────────────────────────────────────────────────────
  // Cormorant — on its rock with ragged wings hung out to dry, hook-tipped bill in profile, yellow throat
  cormorant: (c) => { const w = shp("M50 50 C44 40 36 32 24 30 C17 29 11 32 7 37 C5 46 5 58 8 69 L15 65 L17 77 L24 71 L28 83 L34 75 L39 85 L44 76 L52 78 Z", c.shade, c.line) + flat("M50 50 C44 40 36 32 24 30 C17 29 11 32 7 37 C20 38 34 46 44 60 L52 64 Z", c.body) + mark("M7 37 C20 38 34 46 44 60 M15 65 C14 57 14 51 15 46 M24 71 C22 63 22 56 23 50 M34 74 C32 67 31 61 32 56", c.line, 1.8, .75); return `
    ${floorShadow(60, 110, 34)}
    ${shp("M24 110 C24 100 38 96 50 98 C66 94 92 98 97 110 Q60 114 24 110 Z", "#8b8f96", "#4a4f57", 2.2)}${mark("M36 104 q6 -2 11 0 M74 105 q6 -2 11 1", "#b4b8bf", 2)}
    <g class="tail-wag">${shp("M51 84 L48 106 L55 104 L60 108 L65 104 L72 106 L69 84 Z", c.shade, c.line)}</g>
    ${w}${mirror(w)}
    <g class="breathe">
      ${shp("M50 92 C46 95 43 98 41 102 L50 100 L56 102 L57 90 Z M70 92 C74 95 77 98 79 102 L70 100 L64 102 L63 90 Z", HORN, INK, 2.2)}
      ${skin("M54 9 C46 11 42 19 46 27 C50 35 54 39 50 46 C43 55 40 70 46 83 C49 92 54 95 60 95 C66 95 71 92 74 83 C80 70 76 55 69 47 C64 40 68 36 72 31 C78 25 77 14 69 10 C64 7 59 7 54 9 Z", c.body,
        flat("M59 47 C50 56 48 74 60 90 C72 74 70 56 59 47 Z", tint(c.body, 0.35)) + mark("M55 60 q2.5 3 5 0 t5 0 M54 69 q3 3 6 0 t6 0 M55 78 q2.5 3 5 0 t5 0", c.shade, 1.8), c.line)}
      ${flat("M63 27 C66 33 71 32 75 28 L78 21 L70 18 C65 19 62 23 63 27 Z", YEL)}
      ${shp("M74 15 C84 17 94 17 102 16 C109 16 110 23 106 29 C105 25 103 23 99 23 C92 25 84 26 75 25 Z", "#d9c79a", INK, 2)}${mark("M74 20.4 Q88 21.6 100 19.6", INK, 1.4)}
      ${beye(65, 17.6, 5, "#3ec7a4")}${mark("M58 11.6 Q64 8.6 70 12", c.line, 2)}${mark("M47 13 l-5 -3 M45.6 18 l-6 -1", c.line, 2.2)}
    </g>`; },

  // Anhinga — the snakebird: endless S-curved neck, needle bill, silver-plumed wing, long fanned tail under a branch
  anhinga: (c) => `
    ${floorShadow(50, 110, 26)}
    <g class="tail-wag">${shp("M40 76 L16 100 L22 106 L30 108 L38 109 L56 86 Z", c.shade, c.line)}${flat("M16 100 L22 106 L30 108 L38 109 L41 105 C32 104 26 101 20 96 Z", "#e9d9b0")}${mark("M44 84 L26 104 M50 86 L34 106", c.line, 1.5, .6)}</g>
    ${shp("M36 88 C56 92 84 92 110 86 L111 93 C84 100 56 100 35 95 Z", "#8d7a66", "#4a3d31", 2.2)}
    <g class="breathe">
      ${skin("M82 10 C74 8 68 12 67 20 C66 30 78 34 78 44 C78 50 70 50 60 50 C44 51 34 62 34 76 C36 88 50 92 62 88 C76 84 82 74 84 62 C87 52 90 46 87 38 C84 30 75 26 76 21 C80 23 87 22 88 17 C88 12 85 11 82 10 Z", c.body,
        flat("M84 62 C80 70 66 74 54 90 C58 90 60 89 62 88 C76 84 82 74 84 62 Z", c.shade), c.line)}
      ${shp("M62 52 C46 52 34 62 32 78 L22 96 C40 92 58 82 66 68 C70 60 70 54 62 52 Z", c.shade, c.line, 2.4)}${mark("M44 64 L58 58 M40 71 L60 64 M36 79 L56 71 M34 86 L48 78", "#e7edf2", 3)}
      ${shp("M86 11 L112 16 L87 20 Z", "#f0c24a", INK, 1.8)}${mark("M88 16 L104 16.3", "#8d6a17", 1.2)}${beye(80, 15, 3.8, "#e8584a")}
    </g>
    ${limb("M58 88 V92 M68 85 V91 M53 94 h11 M63 93 h11", "#e6a94a", c.line, 3)}`,

  // ── OPEN-OCEAN SEABIRDS ─────────────────────────────────────────────────────────────────
  // Albatross — gliding over the swell on immensely long narrow wings: white head, smoky eye, big pink hooked bill
  albatross: (c) => `
    ${mark("M12 107 q9 -7 18 0 t18 0 t18 0 t18 0 t18 0", "#a8d8f0", 2.4)}${mark("M36 111 q8 -4 16 0 t16 0", "#a8d8f0", 1.8, .6)}
    ${shp("M62 50 C62 36 68 24 80 16 C91 9 103 6 114 5 C109 12 102 17 95 21 C87 28 82 40 78 54 Z", c.shade, c.line)}${flat("M97 8.6 C103 7 107 6.4 111.4 6.2 C107 11.6 101 15.6 94.4 19.4 Z", deepen(c.shade, 0.35))}${mark("M71 42 C75 31 82 22 92 16", c.line, 1.6, .6)}
    <g class="tail-wag">${shp("M32 56 L9 58 L8 66 L14 72 L36 70 Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${skin("M84 32 C75 32 70 37 66 43 C52 46 34 50 24 60 C34 74 54 78 70 72 C82 67 90 60 95 54 C100 49 100 42 97 37 C94 33 89 32 84 32 Z", WHT, flat("M66 43 C52 46 34 50 24 60 C30 64 44 64 56 62 C64 58 68 50 66 43 Z", c.body) + flat("M24 60 C34 74 54 78 70 72 C76 70 82 66 86 62 C70 70 46 70 24 60 Z", "#ddd6ca"), c.line)}
      ${shp("M72 50 C62 44 48 46 38 55 C26 66 14 82 5 101 C13 100 19 97 24 93 L26 96 C31 94 35 90 38 86 L41 88 C46 85 49 81 51 78 L55 79 C64 74 74 60 72 50 Z", c.body, c.line)}${flat("M16.4 83 C12 89 9 94 7 99.4 C13 98.4 18 96 23.4 91.2 L26.6 94 C30 92 33 89.4 35 86.6 C29 84 23 82.6 16.4 83 Z", deepen(c.shade, 0.35))}${mark("M24 93 C28 86 32 80 37 75 M38 86 C42 80 45 75 50 70 M51 78 C54 74 57 70 61 66", c.line, 1.6, .75)}${mark("M36 65 C44 56 54 52 63 54", tint(c.body, 0.35), 3)}
      ${shp("M97 38 C104 38 110 40 113 43 C116 47 114 52 111 54 C111 50 109 49 106 49 L96 49 Z", "#f0a8a0", INK, 2)}${mark("M98 44 H106 M100 38 L102 40.6", "#a2574f", 1.5)}
      ${flat("M79 40 C82 34 90 34 95 38 C92 41 84 43 79 40 Z", "#7c828b", .8)}${ceye(88, 41, 3.8)}
    </g>`,

  // Petrel — storm petrel pattering on the wave tops: tiny, dark, wings up, dangling legs, white rump, tube on the bill
  petrel: (c) => { const dk = deepen(c.shade, 0.3); return `
    ${mark("M10 105 q12 -9 25 0 t25 0 t25 0 t25 0", "#a8d8f0", 2.6)}${mark("M28 111 q9 -4 18 0 t18 0 t18 0", "#a8d8f0", 1.8, .6)}
    ${shp("M66 52 C68 36 76 22 90 14 C98 10 105 9 113 10 C111 17 108 21 104 24 C104 30 100 35 95 37 C94 45 88 52 80 56 Z", c.shade, c.line)}${flat("M92 14.4 C99 11.4 105 10.4 111.4 11.2 C109 17 107 20 102.6 23.4 C102 29 99 33 94 35.6 Z", dk)}
    ${limb("M56 82 L52 91 L56 100 M69 80 L68 90 L74 98", "#5b6270", INK, 2.4)}${shp("M56 97 L50 104 L57 103 L63 104 Z M74 95 L68 102 L75 101 L81 102 Z", "#5b6270", INK, 2)}
    <g class="tail-wag">${shp("M36 66 L9 68 L15 76 L11 85 L44 82 Z", c.shade, c.line)}${mark("M17 72 L34 71 M18 80 L36 77", c.line, 1.5, .7)}</g>
    <g class="breathe">
      ${skin("M85 40 C75 39 68 45 65 52 C50 54 36 60 28 71 C34 82 50 87 66 84 C81 81 91 74 95 65 C101 60 103 54 101 49 C98 42 92 40 85 40 Z", c.body,
        flat("M48 57 C40 60 33 65 28 71 C32 78 38 82 45 84 C42 74 43 65 48 57 Z", WHT) + flat("M101 57 C98 61 96 63 95 65 C91 74 81 81 66 84 C60 85 54 85 50 84 C68 80 82 70 88 60 Z", tint(c.body, 0.35)), c.line)}
      ${shp("M73 64 C70 45 58 28 43 19 C32 12 20 9 8 10 C11 17 15 22 19 25 C19 31 23 36 28 37 C28 43 33 48 38 49 C39 56 45 62 51 64 C58 73 74 75 73 64 Z", c.body, c.line)}
      ${flat("M10 11.4 C21 11 31 14 40 19 L31 37.4 L28.6 35.6 C24 34.6 20.4 30 20.6 24.4 C16 20.6 12.6 16 10 11.4 Z", dk)}${mark("M41 29 C50 37 57 46 61 56", tint(c.body, 0.6), 4)}${mark("M28 37 C32 34 35 32 39 31 M38 49 C42 45 45 43 49 42 M51 63 C53 59 55 57 58 56", c.line, 1.6, .75)}
      ${shp("M99 46 C107 46 113 50 113 59 C109 56 104 56 98 57 Z", "#3b424c", INK, 1.8)}${mark("M101 47.4 L106 47.8", "#8d97a4", 2.8)}${flat("M82 48 C85 42 94 42 98 47 L97 54 C92 57 84 55 82 48 Z", tint(c.body, 0.55))}${ceye(90, 50, 4.8)}
    </g>`; },

  // Blue-footed Booby — mid-dance: one great bright-blue foot lifted high, streaked head, dagger bill, pointed tail cocked
  bluefootedbooby: (c) => `
    ${floorShadow(54, 109, 26)}
    <g class="tail-wag">${shp("M36 68 L9 62 L16 72 L12 78 L40 84 Z", c.shade, c.line)}</g>
    ${limb("M52 84 V103", BLUE, "#1b5f86", 4.4)}${shp("M52 100 C46 102 40 105 36 109 C46 111 60 111 68 109 C64 104 58 101 52 100 Z", BLUE, "#1b5f86", 2.4)}${mark("M52 103 L46 109 M53 103 L58 109", "#1b5f86", 1.5)}
    ${limb("M66 82 L84 86", BLUE, "#1b5f86", 4.4)}${shp("M82 84 C84 78 90 72 96 69 C102 77 105 88 104 97 C96 95 87 91 82 84 Z", BLUE, "#1b5f86", 2.4)}${mark("M86 84 L98 77 M87 86 L102 88", "#1b5f86", 1.5)}
    <g class="breathe">
      ${skin("M66 11 C55 11 49 19 50 29 C50 38 42 44 36 54 C30 68 36 82 48 88 C62 92 76 84 78 70 C80 58 74 50 76 42 C80 36 83 30 82 23 C80 15 74 11 66 11 Z", WHT,
        flat("M66 11 C55 11 49 19 50 29 C50 36 46 40 42 45 L50 43 L50 49 L57 44 L60 50 L65 43 L70 47 L75 42 C80 36 83 30 82 23 C80 15 74 11 66 11 Z", tint(c.body, 0.35)) + mark("M57 18 l-2 5 M64 16 l-1 5 M56 28 l-1 6 M62 26 l-1 6 M59 37 l-1 5 M66 36 l0 5 M71 36 l1 4", c.shade, 2.2), c.line)}
      ${shp("M48 48 C36 52 28 66 27 80 L18 92 C36 92 54 84 58 70 C60 58 56 49 48 48 Z", c.body, c.line)}${mark("M32 74 Q42 78 55 72 M29 83 Q38 86 48 80", c.line, 1.8, .7)}
      ${shp("M81 18 C92 20 102 25 110 33 C100 35 90 34 79 33 Z", "#8fa9bd", INK, 2)}${mark("M80 27 Q92 28 102 31", INK, 1.4)}${beye(73, 23, 4.6, YEL)}
    </g>`,

  // Gannet — the plunge: a folded white dart straight at the water, golden head, blue-ringed eye, black wing-tips
  gannet: (c) => { const B = "#262b33", half = shp("M50 60 C42 60 34 58 27 52 C17 43 11 28 9 10 C17 12 24 16 29 20 C34 20 39 23 42 27 C46 27 50 29 54 33 Z", c.body, c.line) + flat("M10.6 12 C17 13.6 23.6 17 28.6 21.4 L33 22 C30 30 27 38 25 48 C17 39 12.6 26 10.6 12 Z", B) + mark("M29 21 C27 30 26 38 27 47 M42 28 C38 36 36 44 36 53", c.line, 1.6, .7) + mark("M42 42 Q40 48 42 55", c.shade, 2.4); return `
    ${pool(80, 109, 26)}${mark("M58 108 q3 -9 11 -6 M103 108 q-3 -9 -11 -6", "#a8d8f0", 2.6)}${mark("M62 95 v1 M108 95 v1 M56 101 v1", "#a8d8f0", 3)}
    <g transform="translate(10 7.6) scale(.9) rotate(-17 60 60)">
    <g class="tail-wag">${shp("M50 28 L49 12 L56 14 L60 5 L64 14 L71 12 L70 28 Z", c.shade, c.line)}</g>
    ${half}${mirror(half)}
    <g class="breathe">
      ${skin("M60 20 C52 22 48 32 47 44 C46 54 46 60 45 70 C43 82 48 92 60 94 C72 92 77 82 75 70 C74 60 74 54 73 44 C72 32 68 22 60 20 Z", tint(c.body, 0.72),
        flat("M44 64 Q60 54 76 64 C78 84 73 92 60 95 C47 92 42 84 44 64 Z", "#f0c25c") + mark("M54 34 q6 4 12 0 M52 43 q8 5 16 0 M52 52 q8 5 16 0", c.shade, 2, .8), c.line)}
      ${shp("M52 84 C54 80 66 80 68 84 C67 95 64 106 60 113 C56 106 53 95 52 84 Z", "#b9cad8", INK, 2)}${mark("M60 85 V106 M51.6 82 L48.6 77 M68.4 82 L71.4 77", INK, 1.6)}
      ${beye(52.4, 74, 4.8, "#6cc4ee")}${beye(67.6, 74, 4.8, "#6cc4ee")}${mark("M47 67.4 L55 69.6 M73 67.4 L65 69.6", "#a87a1c", 2)}
    </g></g>`; },

  // Frigatebird — on its perch in full display: scarlet balloon throat, long hooked bill, wings like scythes, forked tail
  frigatebird: (c) => `
    ${floorShadow(58, 110, 28)}
    <g class="tail-wag">${shp("M36 74 L7 96 L22 97 L16 110 L50 88 Z", c.shade, c.line)}</g>
    ${shp("M30 97 C54 90 84 92 106 98 L104 105 C82 100 56 99 32 104 Z", "#8d7a66", "#4a3d31", 2.2)}
    <g class="breathe">
      ${skin("M68 12 C58 12 53 19 54 28 C54 38 44 44 38 54 C32 68 38 84 50 90 C64 94 76 86 80 74 C84 60 78 40 82 32 C85 20 78 12 68 12 Z", c.body, "", c.line)}
      ${shp("M44 48 C32 54 24 66 20 78 L6 84 C28 90 54 84 62 70 C64 58 56 46 44 48 Z", deepen(c.shade, 0.25), c.line)}${mark("M30 70 Q42 76 58 68 M24 79 Q38 83 50 78", c.body, 2, .8)}
      ${shp("M74 32 C62 34 56 46 58 60 C60 76 74 86 87 82 C100 77 104 62 98 49 C93 38 84 31 74 32 Z", "#ff4a3a", "#7c120c", 2.6)}${flat("M70 40 C63 46 62 56 65 64 C67 58 70 50 78 43 C76 40 73 38 70 40 Z", "#ff9a8c")}${mark("M80 34 C88 44 92 58 88 74", "#c92a1e", 1.8)}
      ${shp("M79 17 L103 24 C110 26 111 33 107 38 C106 33 104 32 100 31 L78 30 Z", "#c9ced6", INK, 2)}${mark("M80 24.6 L99 28", INK, 1.4)}${mark("M58 22 q-1 6 0 10 M63 17 q-1 5 0 8", tint(c.body, 0.3), 2)}
      ${flat("M68 20 C72 15 79 16 81 22 L80 28 C74 29 69 27 68 20 Z", deepen(c.line, 0.3))}<g class="blink"><circle cx="74.5" cy="22" r="4.2" fill="#fff"/><circle cx="75" cy="22" r="3.1" fill="${INK}"/><circle cx="73.9" cy="20.8" r="1.1" fill="#fff"/></g>
    </g>
    ${limb("M54 88 V95 M66 88 V95 M49 97 h11 M61 97 h11", "#d98a86", c.line, 3)}`,

  // Skua — the bully's long call: wings thrown up to flash white patches, chest out, hooked bill wide open
  skua: (c) => { const dk = deepen(c.line, 0.25); return `
    ${floorShadow(56, 109, 32)}
    ${shp("M70 54 C70 38 62 20 48 7 C64 9 82 20 88 40 C88 50 80 58 70 54 Z", c.shade, c.line)}${flat("M51 9 C62 11 72 17 79 25 L69 30 C64 21 58 14 51 9 Z", dk)}
    <g class="tail-wag">${shp("M32 74 L8 86 L13 91 L11 97 L42 94 Z", c.shade, c.line)}${mark("M14 90 L34 83", c.line, 1.6, .7)}</g>
    ${limb("M52 90 L50 104 M68 88 L69 104", HORN, INK, 4)}${shp("M49 100 C47 104 44 106 41 109 H60 C58 106 54 104 52 100 Z M68 100 C66 104 64 106 61 109 H81 C78 106 74 104 71 100 Z", HORN, INK, 2.2)}
    <g class="breathe">
      ${skin("M88 24 C78 22 71 28 70 37 C69 47 58 53 46 60 C34 67 27 74 26 82 C32 92 46 97 60 95 C78 93 90 82 93 68 C95 60 99 54 100 45 C102 34 97 26 88 24 Z", c.body,
        flat("M100 46 C98 54 95 60 93 68 C90 82 78 93 60 95 C48 96 38 93 31 88 C54 86 74 78 82 62 C86 54 93 50 100 46 Z", tint(c.body, 0.4)) + mark("M76 48 l-2 5 M83 49 l-2 5 M72 58 l-2 5 M79 60 l-2 5 M86 58 l-2 5 M74 70 l-3 4 M83 69 l-3 4 M66 80 l-4 3 M76 79 l-4 3", c.shade, 2.2), c.line)}
      ${shp("M68 66 C66 48 56 32 40 23 C30 17 19 13 7 12 C9 19 13 24 17 27 C16 32 20 37 25 39 C24 45 29 50 34 51 C34 57 39 62 45 64 C52 74 68 76 68 66 Z", c.body, c.line)}
      ${flat("M9 13.4 C18 14.4 27 17 34 21 C32 28 30 34 29.6 40 L25.6 38 C21 36 17.4 32 18.6 26.4 C14 23 11 18 9 13.4 Z", dk)}${flat("M34 21 C40 24 45 28 49 33 C43 39 40 45 39 51 L35.4 50 C31 49 25.6 45 26.6 39 L29.6 40 C30 34 32 28 34 21 Z", WHT)}${mark("M17 27 C23 25 27 24 32 24 M25 39 C31 35 36 32 42 30 M34 51 C39 46 45 42 52 39 M45 63 C48 57 53 53 60 50", c.line, 1.7, .75)}
      ${shp("M97 31 C102 28 109 28.4 112.6 32 C114.6 35 114.4 39 112.6 42 C111 38.6 106 37.6 99 39 Z", "#4a525d", INK, 1.8)}${shp("M98 43.6 C103 43.6 107.6 46 109.6 49.6 C105 51 99 50.4 95 47.6 Z", "#4a525d", INK, 1.8)}${flat("M97 38.6 L107 38.6 L103 45 L96.4 45.6 Z", RED)}
      <g>${ceye(87, 35, 4.6)}${mark("M80 28.4 L93 31", c.line, 2.4)}</g>
    </g>`; },

  // Tern — sea swallow on the wing: black cap, blood-red dagger bill, knife-thin wings, long forked streamers
  tern: (c) => { const dk = deepen(c.shade, 0.4); return `
    ${floorShadow(62, 111, 16)}
    <g class="tail-wag">${shp("M44 66 C32 68 18 70 5 76 C16 77 25 79 32 82 C25 88 18 95 13 104 C28 100 42 92 54 82 Z", tint(c.body, 0.45), c.line)}${mark("M32 82 L46 75", c.line, 1.6)}</g>
    ${shp("M68 54 C68 38 76 25 89 16 C97 11 105 7 114 6 C109 16 104 23 98 28 C98 36 93 43 90 50 Z", c.shade, c.line)}${flat("M92 15.4 C99 11 105 8.6 111.6 7.6 C107 16 102 23 96.6 27 Z", dk)}
    ${limb("M56 83 L49 88 M65 83 L60 89", RED, "#6d1d19", 2.4)}
    <g class="breathe">
      ${skin("M86 45 C76 44 70 49 66 55 C54 57 44 62 36 70 C46 81 62 85 75 81 C87 77 95 71 98 64 C102 60 103 55 101 51 C98 47 92 45 86 45 Z", tint(c.body, 0.62),
        flat("M36 70 C46 81 62 85 75 81 C84 78 91 74 95 69 C80 76 54 78 36 70 Z", c.shade, .55) + flat("M67 53 C71 47 78 44 86 45 C92 45 98 47 101 51 L101 53 C92 51 84 53 76 58 C72 58 69 56 67 53 Z", INK), c.line)}
      ${shp("M77 66 C75 50 68 38 56 29 C42 19 26 11 6 7 C14 18 24 26 34 31 C34 37 39 42 44 43 C44 49 48 54 53 56 C54 62 58 67 62 69 C69 75 78 74 77 66 Z", c.body, c.line)}
      ${flat("M9 8.8 C26 12.6 40 19 52 27.6 L42 40.6 C38 39 35 35.6 35.6 30.4 C25 25 16 18 9 8.8 Z", dk)}${mark("M34 31 C39 30 43 29 47 29 M44 43 C49 40 53 38.6 58 38 M53 56 C58 52 62 50 67 49", c.line, 1.6, .75)}${mark("M62 42 C67 48 70 54 71 61", tint(c.body, 0.5), 2.6)}
      ${shp("M100 50 C106 52 111 56 115 61 C109 62 103 62 98 61 Z", RED, "#6d1d19", 1.8)}${flat("M109 56 L114 60.6 L107 61 Z", INK)}<g class="blink"><circle cx="90" cy="54.6" r="4.8" fill="#fff"/><circle cx="90.6" cy="54.8" r="3.7" fill="${INK}"/><circle cx="89.4" cy="53.2" r="1.3" fill="#fff"/></g>
    </g>`; },

  // ── WADERS ──────────────────────────────────────────────────────────────────────────────
  // Avocet — wading on stilts: coloured head and neck over a white body, bold wing bars, fine up-swept bill
  avocet: (c) => `
    ${pool(56, 105, 40)}
    <g class="tail-wag">${shp("M26 52 L9 58 L16 66 L32 66 Z", WHT, c.line)}</g>
    ${limb("M46 66 L42 86 L46 105 M58 66 L62 86 L58 105", "#8fb0c9", "#41586b", 2.8)}
    <g class="breathe">
      ${skin("M72 10 C62 10 58 17 59 25 C61 34 60 40 50 42 C36 43 24 50 20 58 C26 70 42 74 56 72 C70 70 77 60 77 48 C77 38 76 34 78 28 C82 24 82 19 80 15 C78 11 75 10 72 10 Z", WHT,
        flat("M72 10 C62 10 58 17 59 25 C61 34 60 40 50 42 C56 50 66 56 76 54 C78 44 76 34 78 28 C82 24 82 19 80 15 C78 11 75 10 72 10 Z", c.body) + flat("M59 25 C61 34 60 40 50 42 C54 46 58 48 62 50 C68 42 66 32 64 22 Z", c.shade), c.line)}
      ${shp("M54 45 C38 44 24 50 11 62 C28 70 50 68 60 58 C62 50 60 46 54 45 Z", deepen(c.shade, 0.55), INK, 2.2)}${flat("M24 59 C34 53 44 52 57 54 L55 59 C46 58 36 60 28 64 Z", WHT)}
      ${mark("M80 20 C92 22 103 20 111 9", INK, 4.4)}${mark("M80 20 C92 22 103 20 111 9", "#5a636e", 1.8)}${flat("M66 17 C68 12 76 11 80 16 L80 21 C76 25 68 24 66 17 Z", tint(c.body, 0.45))}${ceye(73, 18, 3.8)}
    </g>${ripples(56, 105, 38)}`,

  // Sandpiper — mid-scurry along the tideline: plump and tilted, spotted breast, white brow, one leg kicked back
  sandpiper: (c) => `
    ${mark("M8 108 q14 -5 28 0 t28 0 t28 0 t20 0", "#a8d8f0", 2.2, .8)}${floorShadow(60, 107, 24)}
    <g class="tail-wag">${shp("M30 52 L7 40 L10 52 L14 60 L36 70 Z", c.shade, c.line)}</g>
    ${limb("M50 78 L36 88 L24 82 M24 82 l-8 -4 M24 82 l-7 4", "#e8b14c", "#7a5414", 3)}${limb("M62 78 L70 92 L66 106 M66 106 l11 0 M66 106 l-6 1", "#e8b14c", "#7a5414", 3)}
    <g class="breathe">
      ${skin("M78 24 C67 24 61 31 60 39 C50 41 36 44 27 52 C24 66 34 80 52 83 C72 85 86 74 88 60 C94 54 97 48 95 40 C93 30 87 24 78 24 Z", c.body,
        flat("M95 44 C90 48 80 48 74 52 C66 62 52 72 34 74 C40 80 46 82 52 83 C72 85 86 74 88 60 C93 55 95 50 95 44 Z", WHT) + mark("M80 56 v1 M86 53 v1 M74 62 v1 M81 63 v1 M67 69 v1 M75 71 v1 M59 75 v1 M67 77 v1", c.shade, 3.2), c.line)}
      ${shp("M58 46 C42 44 26 50 10 58 C26 70 50 74 64 64 C68 56 66 48 58 46 Z", c.shade, c.line, 2.4)}${mark("M28 58 Q42 62 58 58 M36 65 Q46 67 56 64", tint(c.body, 0.5), 2)}
      ${mark("M70 33 Q80 27 92 34", WHT, 2.8)}${shp("M94 37 L114 45 L93 46 Z", "#4e5661", INK, 1.8)}${flat("M94 38 L102 41.4 L101 45 L94 45.4 Z", "#e8a04c")}${ceye(83, 38, 4.4)}
    </g>`,

  // Curlew — tall, streaky wader stepping out: stripe through the crown, and an immense down-curved sickle bill
  curlew: (c) => `
    ${floorShadow(54, 109, 26)}
    <g class="tail-wag">${shp("M24 54 L6 60 L11 70 L32 72 Z", tint(c.body, 0.35), c.line)}${mark("M14 60 L17 69 M20 57 L23 70", c.shade, 2.2)}</g>
    ${limb("M44 70 L44 88 L40 106 M40 106 l-7 2 M40 106 l9 2 M56 70 L64 84 L58 97 M58 97 l9 2 M58 97 l-2 6", "#93a5ae", "#46545c", 3)}
    <g class="breathe">
      ${skin("M66 13 C56 14 52 21 54 30 C56 40 50 44 42 46 C28 49 17 57 15 66 C24 78 42 82 58 78 C72 74 79 62 76 50 C73 42 72 38 74 33 C79 28 80 21 76 16 C73 13 70 12 66 13 Z", c.body,
        flat("M74 33 C68 44 74 60 60 70 C50 76 36 76 26 75 C36 80 48 81 58 78 C72 74 79 62 76 50 C73 42 72 38 74 33 Z", belly(c)) + mark("M60 32 l0 4 M66 34 l0 4 M59 41 l1 4 M66 43 l1 4 M72 48 l0 4 M70 57 l-1 4 M64 65 l-1 4 M72 41 l0 2", deepen(c.shade, 0.25), 2.2), c.line)}
      ${shp("M50 48 C34 48 20 56 8 70 C28 78 50 76 60 64 C62 54 58 49 50 48 Z", c.shade, c.line, 2.4)}${mark("M30 58 l4 4 l4 -5 l4 5 l4 -5 l4 5 M24 66 l4 4 l4 -5 l4 5 l4 -5 l4 5 l4 -5", tint(c.body, 0.5), 1.9)}
      ${mark("M76 21 C94 20 107 34 107 57", INK, 5.6)}${mark("M76 21 C94 20 107 34 107 57", "#c98a5a", 2.8)}${mark("M103 38 C106 44 107 50 107 57", "#5c4636", 2.8)}
      ${mark("M58 19 Q65 13 74 17", deepen(c.shade, 0.3), 3)}${ceye(69, 23, 4)}
    </g>`,
};

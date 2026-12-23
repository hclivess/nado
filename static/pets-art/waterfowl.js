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
  coot: (c) => `
    ${floorShadow(58, 109, 32)}
    <g class="tail-wag">${shp("M30 56 L11 52 L18 70 L34 78 Z", c.shade, c.line)}</g>
    ${limb("M46 82 L40 102 M66 82 L72 100", "#b9c98a", c.line, 4)}
    ${shp("M40 99 C46 99 48 103 53 102 C59 102 62 107 58 109 C52 111 48 108 42 109 C36 111 27 112 25 108 C26 103 34 104 40 99 Z M72 97 C78 97 81 102 86 100 C92 100 95 105 91 107 C85 109 80 106 75 108 C68 110 62 109 62 105 C63 101 68 102 72 97 Z", "#b9c98a", c.line, 2.2)}
    <g class="breathe">
      ${skin("M72 20 C62 21 57 28 58 37 C58 43 50 44 40 47 C26 52 18 62 22 74 C28 88 46 93 62 91 C80 89 92 78 91 62 C90 54 88 50 89 42 C92 30 85 19 72 20 Z", c.body,
        flat("M72 20 C62 21 57 28 58 37 C58 41 56 43 53 44 C62 54 80 56 91 58 C90 52 88 50 89 42 C92 30 85 19 72 20 Z", deepen(c.shade, 0.35)) + flat("M30 82 C46 88 70 86 89 72 C84 86 72 91 58 91 C46 91 36 88 30 82 Z", tint(c.body, 0.3)), c.line)}
      ${shp("M54 54 C38 52 26 60 22 72 C34 80 54 82 64 72 C66 62 62 55 54 54 Z", c.shade, c.line, 2.2)}${mark("M32 68 Q44 74 58 68", c.line, 1.6, .6)}
      ${shp("M82 17 C87 18 90 23 90 28 L107 38 C104 42 94 42 87 40 C83 33 81 24 82 17 Z", WHT, INK, 2)}${mark("M89 35 L103 38.4", "#b9b1a4", 1.5)}${beye(78, 30, 4.6, "#f0483c")}
    </g>`,

  // ── FISH-EATERS WITH LONG NECKS ─────────────────────────────────────────────────────────
  // Cormorant — on its rock with ragged wings hung out to dry, hook-tipped bill in profile, yellow throat
  cormorant: (c) => { const w = shp("M50 48 C40 38 26 34 12 36 L8 48 L9 62 L12 76 L18 71 L21 81 L27 74 L31 84 L36 76 L42 84 L50 76 Z", c.shade, c.line) + mark("M12 36 C26 38 40 46 50 56 M18 71 L18 50 M27 74 L28 54 M36 76 L38 60", c.line, 1.8, .7); return `
    ${floorShadow(60, 109, 34)}
    ${shp("M28 109 C28 98 42 94 54 95 C70 92 88 96 93 109 Q60 113 28 109 Z", "#8b8f96", "#4a4f57", 2.2)}
    <g class="tail-wag">${shp("M52 84 L49 105 Q60 109 71 105 L68 84 Z", c.shade, c.line)}</g>
    ${w}${mirror(w)}
    <g class="breathe">
      ${skin("M58 12 C50 14 48 22 51 30 C54 38 50 42 47 50 C42 66 46 86 60 95 C74 86 78 66 73 50 C70 42 66 38 67 32 C74 30 78 24 76 18 C73 11 65 10 58 12 Z", c.body,
        flat("M58 54 C52 62 52 82 60 93 C68 82 68 62 62 54 Z", tint(c.body, 0.35)) + mark("M57 64 q3 3 6 0 M57 72 q3 3 6 0 M57 80 q3 3 6 0", c.shade, 1.8), c.line)}
      ${flat("M66 32 C72 32 77 27 77 21 L68 20 C64 24 63 29 66 32 Z", YEL)}
      ${shp("M75 15 L95 17 C101 18 102 23 99 28 C98 24 96 23 92 23 L75 25 Z", "#d9c79a", INK, 2)}${mark("M71 21 L91 21", INK, 1.4)}
      <g class="blink"><circle cx="67" cy="17" r="4" fill="#3ec7a4" stroke="${INK}" stroke-width="1.2"/><circle cx="67" cy="17" r="2.1" fill="${INK}"/><circle cx="65.8" cy="15.7" r="1.1" fill="#fff"/></g>
    </g>
    ${shp("M52 90 L45 98 L58 98 Z M68 90 L62 98 L75 98 Z", HORN, INK, 2.2)}`; },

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
    ${shp("M56 48 C62 34 72 20 97 8 C95 14 92 18 90 22 C82 32 78 44 74 54 Z", c.shade, c.line)}${mark("M68 40 C74 30 82 20 90 14", c.line, 1.6, .6)}
    <g class="tail-wag">${shp("M32 56 L9 58 L8 66 L14 72 L36 70 Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${skin("M84 32 C75 32 70 37 66 43 C52 46 34 50 24 60 C34 74 54 78 70 72 C82 67 90 60 95 54 C100 49 100 42 97 37 C94 33 89 32 84 32 Z", WHT, flat("M66 43 C52 46 34 50 24 60 C30 64 44 64 56 62 C64 58 68 50 66 43 Z", c.body) + flat("M24 60 C34 74 54 78 70 72 C76 70 82 66 86 62 C70 70 46 70 24 60 Z", "#ddd6ca"), c.line)}
      ${shp("M66 52 C48 52 32 62 20 78 C14 86 10 93 7 101 C24 95 42 86 56 76 C66 70 74 62 72 56 C71 53 69 52 66 52 Z", c.body, c.line)}${flat("M20 78 C14 86 10 93 7 101 C18 97 28 92 37 87 C32 83 26 80 20 78 Z", deepen(c.shade, 0.35))}${mark("M30 76 C42 70 54 64 66 58 M36 82 C46 77 54 72 60 68", c.shade, 2)}
      ${shp("M97 38 C104 38 110 40 113 43 C116 47 114 52 111 54 C111 50 109 49 106 49 L96 49 Z", "#f0a8a0", INK, 2)}${mark("M98 44 H106 M100 38 L102 40.6", "#a2574f", 1.5)}
      ${flat("M79 40 C82 34 90 34 95 38 C92 41 84 43 79 40 Z", "#7c828b", .8)}${ceye(88, 41, 3.8)}
    </g>`,

  // Petrel — storm petrel pattering on the wave tops: tiny, dark, wings up, dangling legs, white rump, tube on the bill
  petrel: (c) => `
    ${mark("M12 104 q12 -9 24 0 t24 0 t24 0 t24 0", "#a8d8f0", 2.6)}${mark("M28 110 q9 -4 18 0 t18 0 t18 0", "#a8d8f0", 1.8, .6)}
    ${limb("M56 78 L52 97 M68 76 L74 95", "#5b6270", c.line, 2.6)}${shp("M52 95 L45 101 H59 Z M74 93 L68 99 H82 Z", "#5b6270", INK, 2)}
    ${shp("M64 52 C70 36 84 22 108 16 C104 34 94 52 78 62 Z", c.shade, c.line)}
    <g class="tail-wag">${shp("M36 66 L12 74 L19 80 L16 88 L44 80 Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${skin("M80 40 C70 40 64 46 61 52 C48 54 36 62 30 70 C34 80 50 84 64 80 C78 76 86 70 90 63 C97 58 99 52 97 47 C94 42 88 40 80 40 Z", c.body,
        flat("M50 55 C42 58 34 64 30 70 C32 76 38 80 46 81 C44 72 44 62 50 55 Z", WHT) + flat("M90 63 C84 72 70 80 56 81 C70 72 80 66 97 55 Z", tint(c.body, 0.4)), c.line)}
      ${shp("M70 58 C62 44 44 24 12 12 C14 30 28 54 52 68 C62 72 72 68 70 58 Z", c.body, c.line)}${flat("M12 12 C14 30 28 54 48 66 C36 48 26 30 12 12 Z", deepen(c.shade, 0.25))}${mark("M34 32 C46 42 54 52 60 62", tint(c.body, 0.6), 3.6)}
      ${shp("M95 46 C102 46 107 49 107 57 C104 54 100 54 94 55 Z", "#3b424c", INK, 1.8)}${mark("M97 47.4 L101.4 47.6", "#8d97a4", 2.6)}${flat("M78 47 C82 42 90 42 94 46 L93 52 C88 55 80 54 78 47 Z", tint(c.body, 0.6))}${ceye(86.5, 48.5, 4.2)}
    </g>`,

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
  gannet: (c) => `
    ${pool(86, 107, 27)}${mark("M64 106 q4 -8 10 -4 M108 106 q-4 -8 -9 -4", "#a8d8f0", 2.6)}${mark("M66 95 v1 M108 94 v1 M60 99 v1", "#a8d8f0", 3)}
    <g class="tail-wag">${shp("M34 34 L14 8 L26 14 L28 7 L46 28 Z", c.shade, c.line)}</g>
    ${shp("M50 36 C54 24 64 14 82 7 C82 24 78 40 68 54 Z", c.shade, c.line)}${flat("M66 15 C70 12 76 9 82 7 C82 16 80 24 77 32 C74 26 70 20 66 15 Z", deepen(c.line, 0.4))}
    <g class="breathe">
      ${skin("M30 28 C42 26 58 34 68 48 C76 54 86 60 89 70 C90 78 88 84 84 87 C78 89 71 86 66 80 C60 78 54 74 48 66 C38 56 30 42 30 28 Z", tint(c.body, 0.62),
        flat("M68 48 C76 54 86 60 89 70 C90 78 88 84 84 87 C78 89 71 86 66 80 C70 76 74 64 68 48 Z", "#f0c25c") + flat("M30 28 C30 42 38 56 48 66 C54 74 60 78 66 80 C56 66 44 46 30 28 Z", c.body, .6), c.line)}
      ${shp("M58 50 C46 44 30 44 7 58 C16 72 34 76 50 70 C60 66 64 56 58 50 Z", c.body, c.line)}${flat("M7 58 C13 54 19 51 24 49 C22 56 24 64 30 73 C20 71 12 66 7 58 Z", deepen(c.line, 0.4))}${mark("M30 56 Q42 52 54 56 M34 65 Q44 64 53 61", c.shade, 2)}
      ${shp("M88 74 C93 84 95 95 95 106 C88 100 81 94 77 87 Z", "#b9cad8", INK, 2)}${mark("M84 82 C88 90 91 97 93 102", INK, 1.4)}
      ${mark("M88 77 Q82 80 78 87", INK, 2)}${beye(79, 72, 4.6, "#6cc4ee")}
    </g>`,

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
  skua: (c) => `
    ${floorShadow(58, 109, 30)}
    ${shp("M60 50 C60 34 68 18 84 7 C92 20 92 40 82 56 Z", c.shade, c.line)}${flat("M71 21 C75 15 79 10 84 7 C88 14 90 21 90 28 Z", deepen(c.line, 0.25))}${flat("M70 22 L90 29 C90 34 89 38 88 41 L66 32 C67 28 68 25 70 22 Z", WHT)}
    <g class="tail-wag">${shp("M34 72 L10 82 L16 92 L42 88 Z", c.shade, c.line)}</g>
    ${limb("M48 86 V104 M64 86 V104", HORN, INK, 4)}${shp("M48 102 L40 109 H59 Z M64 102 L56 109 H76 Z", HORN, INK, 2.2)}
    <g class="breathe">
      ${skin("M78 32 C68 32 63 38 60 46 C48 50 34 58 30 70 C30 84 44 93 60 92 C78 90 88 80 88 66 C89 58 95 54 96 46 C96 37 88 32 78 32 Z", c.body,
        flat("M95 52 C92 56 89 60 88 66 C88 80 78 90 60 92 C50 92 42 90 37 86 C58 84 72 74 78 60 Z", tint(c.body, 0.35)) + mark("M66 50 l-2 5 M73 52 l-2 5 M58 56 l-2 5 M70 62 l-2 5 M80 56 l-2 5", c.shade, 2.2), c.line)}
      ${shp("M60 58 C54 40 40 20 15 9 C10 28 18 52 36 68 C46 76 62 74 60 58 Z", c.body, c.line)}${flat("M15 9 C10 24 14 42 24 56 C28 44 28 26 24 14 Z", deepen(c.line, 0.25))}${shp("M28 17 C34 21 40 27 44 33 L27 50 C28 38 29 27 28 17 Z", WHT, WHT, 1)}${mark("M50 42 C54 50 56 56 55 64 M42 44 C46 52 48 58 48 66", c.shade, 2)}
      ${shp("M94 40 C100 36 108 36 112 42 C113 45 112 48 110 49 C108 45 104 45 96 47 Z", "#4a525d", INK, 1.8)}${shp("M94 50 C100 51 105 54 107 59 C101 60 95 58 91 55 Z", "#4a525d", INK, 1.8)}${flat("M93 45 L103 46 L98 52 L92 51 Z", RED)}
      ${ceye(84, 42, 4.2)}${mark("M77 36.4 L90 38", c.line, 2.2)}
    </g>`,

  // Tern — sea swallow on the wing: black cap, blood-red dagger bill, knife-thin wings, long forked streamers
  tern: (c) => `
    ${floorShadow(60, 110, 16)}
    <g class="tail-wag">${shp("M40 62 L7 60 L28 69 L9 88 L46 76 Z", tint(c.body, 0.45), c.line)}</g>
    ${shp("M62 50 C62 34 70 20 92 8 C92 26 88 44 78 58 Z", c.shade, c.line)}
    <g class="breathe">
      ${skin("M84 42 C75 42 70 46 66 51 C54 52 42 58 34 68 C44 77 60 80 72 75 C84 71 91 66 94 60 C99 57 100 52 98 48 C95 43 90 42 84 42 Z", tint(c.body, 0.6),
        flat("M68 49 C71 45 77 42 84 42 C90 42 95 43 98 48 L98 51 C90 48 82 50 74 54 Z", INK), c.line)}
      ${shp("M74 58 C66 40 48 22 18 11 C20 30 34 54 54 68 C64 73 76 68 74 58 Z", c.body, c.line)}${flat("M18 11 C20 28 32 50 48 64 C40 46 30 26 18 11 Z", deepen(c.shade, 0.4))}${mark("M44 34 C54 43 62 52 66 60 M42 44 C50 52 56 58 58 64", c.shade, 2)}
      ${shp("M97 47 L114 55 L95 57 Z", RED, "#6d1d19", 1.8)}${flat("M108 52 L114 55 L107 55.6 Z", INK)}<g class="blink"><circle cx="88" cy="50.6" r="4" fill="#fff"/><circle cx="88.4" cy="50.8" r="3" fill="${INK}"/><circle cx="87.4" cy="49.6" r="1.1" fill="#fff"/></g>
    </g>
    ${limb("M58 77 L52 82 M66 76 L61 82", RED, "#6d1d19", 2.2)}`,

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

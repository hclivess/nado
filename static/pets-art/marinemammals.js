// pets-art/marinemammals.js — BESPOKE hand-drawn SVG art for the MARINE MAMMALS batch (NADO Pets).
// Each entry: slug -> (c) => "<svg inner markup>" for <svg viewBox="0 0 120 120">. All aquatic => float:true.
// Coat: c.body (main fill), c.shade (darker accent, markings), c.line (outline). Whales swim to the right with the
// flukes raised; the seals each have a pose of their own. One continuous silhouette per animal, pale belly sharing
// the silhouette's lower edge, markings, outline last.
import { INK, belly, tint, deepen, lum, ceye, mirror } from "../pets-draw.js";

// outlined shape, plain shape, line
const P = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, l, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const dots = (pts, f, o = 1) => `<g fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}>${pts.map(([x, y, r = 2, ry = r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}"/>`).join("")}</g>`;
// a swimming body from the tail root `a` over the back to the snout `b` and home along the belly; `inner` returns from the
// tail root to the snout inside the body and bounds the pale underside. The outline stays open at the tail root, so
// a tail drawn before the body runs into it without a seam
const swimmer = (c, a, top, b, bottom, inner, marks = "", under = belly(c)) =>
  F(`M${a} ${top} ${bottom}Z`, c.body) + F(`M${b} ${bottom} ${inner}Z`, under) + marks + P(`M${a} ${top} ${bottom}`, "none", c.line);
// an eye on a pale ring, so it reads on the darkest coat
const look = (c, x, y, r = 4) => `<ellipse cx="${x}" cy="${y}" rx="${(r + 1.3).toFixed(1)}" ry="${(r * 1.15 + 1.3).toFixed(1)}" fill="${tint(c.body, 0.6)}"/>${ceye(x, y, r)}`;
// horizontal tail flukes growing out of the open tail root, whose two sides end at (x1,y1) and (x2,y2); k = lobe span
const fluke = (c, x1, y1, x2, y2, k = 0.8) => { const n = (v) => +(v * k).toFixed(1);
  return `<g transform="translate(${(x1 + x2) / 2} ${(y1 + y2) / 2}) rotate(${(Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI).toFixed(1)}) scale(${(Math.hypot(x2 - x1, y2 - y1) / 10).toFixed(2)})"><g class="tail-wag">${
    P(`M-5 5 L-5 0 C-5 -8 ${n(-9)} -12 ${n(-21)} -14 C${n(-18)} -25 ${n(-6)} -27 0 -19 C${n(6)} -27 ${n(18)} -25 ${n(21)} -14 C${n(9)} -12 5 -8 5 0 L5 5Z`, c.body, c.line)}${L("M0 -17 L0 -9", c.line, 1.3, 0.5)}</g></g>`; };
// a row of n pointed teeth from (x1,y1) to (x2,y2), h long (negative h points up)
const teeth = (x1, y1, x2, y2, n, h, l) => { const X = (t) => (x1 + (x2 - x1) * t).toFixed(1), Y = (t) => (y1 + (y2 - y1) * t).toFixed(1);
  let d = `M${x1} ${y1}`; for (let i = 0; i < n; i++) d += ` L${X((i + 0.5) / n)} ${(+Y((i + 0.5) / n) + h).toFixed(1)} L${X((i + 1) / n)} ${Y((i + 1) / n)}`;
  return P(d + "Z", "#fff", l, 0.8); };
// a seal's muzzle from the front: two pads, nose and mouth, centred on (x,y); w = half width of the pads
const muzzle = (c, x, y, w = 9, fill = "#fff") => F(`M${x} ${y - 2} C${x - w * 0.8} ${y - 5} ${x - w * 1.2} ${y + 2} ${x - w} ${y + 6} C${x - w * 0.7} ${y + 11} ${x - 2} ${y + 10} ${x} ${y + 7} C${x + 2} ${y + 10} ${x + w * 0.7} ${y + 11} ${x + w} ${y + 6} C${x + w * 1.2} ${y + 2} ${x + w * 0.8} ${y - 5} ${x} ${y - 2}Z`.replace(/\d+\.\d+/g, (n) => (+n).toFixed(1)), fill)
  + F(`M${x - 5} ${y - 2} C${x - 4} ${y - 5} ${x + 4} ${y - 5} ${x + 5} ${y - 2} C${x + 4} ${y + 1} ${x + 1} ${y + 2} ${x} ${y + 3} C${x - 1} ${y + 2} ${x - 4} ${y + 1} ${x - 5} ${y - 2}Z`, INK)
  + L(`M${x} ${y + 3} q0 3 -4 4 M${x} ${y + 3} q0 3 4 4`, INK, 1.5);
// blowhole mist rising from (x,y)
const spout = (x, y, lean = 0) => L(`M${x} ${y} C${x + lean} ${y - 8} ${x - 5 + lean} ${y - 13} ${x - 11 + lean} ${y - 12} M${x} ${y} C${x + lean} ${y - 10} ${x + lean} ${y - 16} ${x + lean} ${y - 23} M${x} ${y} C${x + lean} ${y - 8} ${x + 6 + lean} ${y - 13} ${x + 12 + lean} ${y - 12}`, "#bfe0f2", 3);

export const ART_MARINEMAMMALS = {
  // Sea Lion — sitting tall in profile: long neck, dog-like snout held up, little ear flap, big planted front flippers
  sealion: (c) => { const d = "M55 38 C55 20 69 9 84 13 C92 15 101 18 106 24 C109 31 102 35 94 36 C87 37 85 43 86 51 C90 63 89 77 83 88 C76 99 64 104 47 104 C31 104 17 101 11 95 C21 92 29 85 35 75 C44 61 54 54 55 38Z"; return `
    ${P("M76 76 C82 89 91 98 104 102 C98 110 82 110 72 102Z", c.shade, c.line)}
    <g class="tail-wag">${P("M34 92 C22 88 9 92 7 101 C15 109 32 110 43 104Z", c.shade, c.line)}${L("M14 101 L26 99", c.line, 1.4, 0.6)}</g>
    <g class="breathe">${F(d, c.body)}${F("M86 51 C90 63 89 77 83 88 C76 99 66 104 56 104 C70 92 76 70 74 48 C78 42 84 38 94 36 C87 37 85 43 86 51Z", tint(c.body, 0.7))}
      ${F("M55 38 C54 54 44 61 35 75 C29 85 21 92 11 95 C24 97 36 90 44 78 C52 66 60 58 55 38Z", c.shade, 0.6)}${P(d, "none", c.line)}
      ${P("M63 70 C62 84 58 97 47 107 C61 111 77 103 82 78 C80 70 68 64 63 70Z", c.shade, c.line)}${L("M60 102 L66 92", c.line, 1.4, 0.6)}</g>
    <g class="head-tilt">${P("M70 27 C64 27 60 31 61 36 C66 37 71 34 73 30Z", c.shade, c.line, 1.8)}${look(c, 84, 23, 4)}
      ${F("M100 19 C105 19 109 23 108 27 C104 28 100 25 100 19Z", INK)}${L("M104 30 Q97 33 91 30", c.line, 1.8)}${L("M97 27 L89 33 M99 29 L94 37", c.line, 1.1, 0.8)}</g>`; },

  // Fur Seal — facing us: thick scalloped mane round the neck, pointed ears at the sides, small sharp muzzle
  furseal: (c) => { const flip = `<g class="tail-wag">${P("M36 78 C27 88 15 95 9 104 C20 111 38 109 46 96Z", c.shade, c.line)}${L("M18 104 L26 97 M27 106 L33 98", c.line, 1.4, 0.6)}</g>`, ear = P("M37 33 C28 32 24 38 25 45 C32 46 38 42 40 38Z", c.shade, c.line, 2); return `
    <g class="breathe">${P("M60 44 C78 44 88 62 90 80 C92 98 80 108 60 108 C40 108 28 98 30 80 C32 62 42 44 60 44Z", c.body, c.line)}${F("M60 70 C72 70 78 80 78 90 C78 100 70 106 60 106 C50 106 42 100 42 90 C42 80 48 70 60 70Z", tint(c.body, 0.65))}
      ${P("M60 26 C70 24 77 28 81 34 C88 36 91 42 90 48 C94 54 92 61 87 64 C87 71 81 75 75 74 C71 79 64 80 60 77 C56 80 49 79 45 74 C39 75 33 71 33 64 C28 61 26 54 30 48 C29 42 32 36 39 34 C43 28 50 24 60 26Z", c.shade, c.line)}
      ${L("M39 62 q4 3 4 8 M52 68 q3 3 3 7 M68 68 q-3 3 -3 7 M81 62 q-4 3 -4 8", c.line, 1.6, 0.6)}</g>${flip}${mirror(flip)}
    <g class="head-tilt">${ear}${mirror(ear)}${P("M60 11 C76 11 84 23 84 37 C84 52 74 64 60 64 C46 64 36 52 36 37 C36 23 46 11 60 11Z", c.body, c.line)}
      ${F("M54 14 C57 24 63 24 66 14Z", c.shade, 0.6)}${look(c, 49, 35, 4.8)}${look(c, 71, 35, 4.8)}${muzzle(c, 60, 47, 9, tint(c.body, 0.75))}${L("M50 51 L38 49 M50 54 L39 57 M70 51 L82 49 M70 54 L81 57", c.line, 1.2)}</g>`; },

  // Manatee — rolling blimp of a body, round paddle tail, square whiskered muzzle, small eye, nailed flipper
  manatee: (c) => `
    <g class="tail-wag">${P("M40 58 C32 38 12 34 7 50 C3 66 14 84 38 80Z", c.shade, c.line)}${L("M14 50 L29 61 M12 62 L28 66 M18 74 L30 71", c.line, 1.4, 0.5)}</g>
    ${P("M88 80 C94 88 96 96 92 104 C84 102 78 94 77 84Z", deepen(c.shade, 0.15), c.line)}
    <g class="breathe">
      ${swimmer(c, "31 60", "C38 40 58 29 78 32 C92 34 101 42 106 52", "106 52", "C114 58 116 72 110 79 C105 84 97 83 93 79 C84 93 64 100 48 95 C37 91 30 84 27 77", "C44 90 72 90 90 74 C98 72 104 62 106 52",
        L("M46 45 q6 4 5 11 M59 38 q7 5 6 13 M41 62 q5 4 3 10 M84 72 q-7 4 -14 3", c.shade, 2.2) + L("M55 35 Q66 31 77 33", tint(c.body, 0.5), 2.6))}
      ${P("M70 80 C73 92 68 104 56 109 C48 104 48 90 55 77Z", c.shade, c.line)}${L("M53 104 l1 -4 M57.5 105 l0 -4 M62 102 l-1 -4", tint(c.body, 0.6), 2)}
    </g>
    <g class="head-tilt">${P("M106 52 C114 58 116 72 110 79 C105 84 96 83 92 77 C90 72 91 67 95 65 C95 58 100 51 106 52Z", tint(c.body, 0.4), c.line, 2.2)}
      ${look(c, 86, 54, 4)}${L("M80 46 q5 -4 10 -1", c.line, 1.9)}${F("M103 55 q3 -1 4 2 q-3 2 -4 -2Z M108.6 57 q3 0 3 3 q-3 0 -3 -3Z", INK)}${dots([[100, 65, 1.1], [105, 66, 1.1], [110, 67, 1.1], [102, 70, 1.1], [107, 71, 1.1]], INK)}${L("M94 74 Q102 80 111 75", c.line, 2)}<ellipse cx="87" cy="66" rx="3.6" ry="2.2" fill="#ff8f8f" opacity=".45"/></g>`,

  // Dugong — grazing head-down: notched whale-like flukes, smooth back, wide flat snout turned to the sea floor
  dugong: (c) => `
    ${fluke(c, 21, 43, 30, 41)}
    <g class="breathe">
      ${swimmer(c, "30 41", "C36 48 50 33 70 33 C89 33 101 44 105 58 C110 68 114 80 111 90", "111 90", "C109 100 90 101 84 90 C74 93 60 92 49 87 C32 79 23 62 21 43", "C30 68 50 80 74 78 C84 76 94 82 111 90",
        L("M52 40 q4 4 3 9 M64 36 q5 4 4 10 M42 46 q3 3 2 7", c.shade, 2) + F("M100 47 C104 52 105 58 108 65 C100 64 94 58 92 50Z", c.shade, 0.5))}
      ${P("M98 78 C105 76 112 82 111 91 C109 101 90 101 84 90 C86 83 91 79 98 78Z", tint(c.body, 0.35), c.line, 2)}
      ${P("M70 78 C68 91 60 101 48 104 C44 94 48 82 56 74Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 91, 63, 3.6)}${L("M103 82 l3 2 M96 81 l-1 3", INK, 2.2)}${dots([[91, 89, 1.1], [97, 91, 1.1], [103, 90, 1.1], [94, 95, 1.1], [101, 95, 1.1]], INK)}${L("M83 84 Q79 83 78 79", c.line, 1.8)}</g>`,

  // Harbor Porpoise — small and chubby, swimming upward: blunt beakless face, low triangular dorsal, dark back
  harborporpoise: (c) => `
    ${P("M42 50 C43 42 42 36 38 30 C46 29 54 32 61 37Z", c.shade, c.line)}
    <g class="tail-wag">${P("M22 86 C18 82 12 80 6 82 C6 92 12 99 20 101 C23 109 31 113 42 111 C42 104 39 98 34 93Z", c.shade, c.line)}${L("M21 99 L26 92", c.line, 1.3, 0.5)}</g>
    <g class="breathe">
      ${swimmer(c, "22 88", "C26 62 46 36 72 27 C92 20 110 30 112 46", "112 46", "C113 62 100 76 82 82 C64 88 46 87 34 95", "C48 76 66 62 84 58 C96 58 106 54 112 46",
        F("M22 88 C26 62 46 36 72 27 C92 20 110 30 112 44 C100 42 90 44 80 48 C56 56 38 72 22 88Z", c.shade, 0.75) + L("M97 57 C90 62 84 65 78 68", c.shade, 2.2), "#fff")}
      ${P("M80 66 C82 79 76 90 65 95 C60 86 62 75 68 66Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 94, 41, 4.4)}${L("M112 51 Q105 58 95 54", c.line, 2.2)}${L("M88 34 q5 -4 10 -1", c.line, 1.8, 0.7)}<ellipse cx="93" cy="52" rx="3.4" ry="2" fill="#ff8f8f" opacity=".4"/></g>`,

  // Pilot Whale — ball-shaped forehead over a short smile, wide hooked dorsal set far forward, sickle flippers
  pilotwhale: (c) => `
    ${fluke(c, 21, 50, 30, 47)}
    ${P("M71 44 C67 31 54 23 39 26 C46 32 48 40 44 52Z", c.shade, c.line)}
    <g class="breathe">
      ${swimmer(c, "30 47", "C34 55 44 51 56 47 C66 44 70 33 86 32 C103 31 115 44 113 59 C113 64 111 67 108 69", "108 69", "C102 81 88 87 70 88 C44 89 24 76 21 50", "C32 72 48 80 62 80 C80 80 96 76 108 69",
        F("M70 42 C74 35 80 32 86 32 C98 31 107 38 111 47 C98 38 84 38 70 42Z", "#fff", 0.25) + F("M62 50 C54 52 48 56 45 62 C54 62 60 58 62 50Z", tint(c.body, 0.45), 0.8))}
      ${P("M82 80 C78 94 60 106 38 107 C48 98 56 86 64 77Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 92, 60, 3.8)}${L("M108 69 C102 72 95 73 88 71", c.line, 2)}</g>`,

  // Sperm Whale — a third of it is the square forehead; thin toothed jaw slung below, small low eye, wrinkled flank, spout
  spermwhale: (c) => `
    ${spout(98, 32, 3)}${fluke(c, 19, 44, 28, 42)}
    ${P("M108 76 C108 88 86 94 64 86 L68 74Z", tint(c.body, 0.6), c.line)}${teeth(76, 80, 104, 79, 6, 5, c.line)}
    <g class="breathe">
      ${swimmer(c, "28 42", "C32 54 40 50 48 48 L52 44 L57 46 C68 37 84 32 100 32 C110 32 114 37 114 46 L114 68 C114 76 110 80 104 80", "104 80", "C92 81 82 80 76 82 C70 92 54 95 42 89 C27 80 19 64 19 44", "C30 74 50 82 66 78 C78 74 92 78 104 80",
        L("M32 60 q6 3 12 1 M36 68 q7 3 14 1 M46 56 q6 3 12 0 M50 64 q5 2 10 0", c.shade, 2) + F("M74 40 C84 36 94 35 102 36 C106 36 109 38 110 42 C98 40 86 40 74 44Z", "#fff", 0.25))}
      ${P("M66 80 C64 92 56 101 45 103 C42 94 46 83 54 77Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 76, 66, 3.6)}${L("M71 60 q5 -3 9 -1", c.line, 1.6, 0.7)}${L("M106 38 q4 0 5 3", c.line, 1.8)}</g>`,

  // Humpback Whale — breaching: knobbly head up, throat pleats, very long scalloped white flippers thrown wide
  humpbackwhale: (c) => `
    ${P("M58 34 C46 22 28 15 10 17 C12 24 17 28 21 31 C26 38 34 40 38 46 C44 48 48 50 52 52Z", tint(c.body, 0.35), c.line)}
    ${P("M36 50 C30 48 26 49 22 53 C28 55 30 60 30 64Z", c.shade, c.line, 2)}
    <g class="tail-wag">${P("M21 87 C13 85 8 90 7 99 C14 97 21 98 25 102 C30 109 38 111 46 108 C43 100 38 95 31 93Z", c.body, c.line)}</g>
    <g class="breathe">
      ${swimmer(c, "20 90", "C22 66 36 44 54 29 C68 16 90 7 105 13 C112 17 113 27 108 35", "108 35", "C108 58 94 78 72 87 C56 93 42 92 31 98", "C48 78 62 62 74 50 C84 44 96 40 108 35",
        L("M104 48 C88 56 72 70 58 86 M107 42 C88 48 70 62 50 84 M97 62 C88 68 78 76 70 85", c.shade, 1.8, 0.85))}
      ${P("M64 50 C68 60 66 64 72 70 C76 78 84 82 88 89 C94 96 102 100 110 102 C110 90 104 78 97 68 C91 59 86 50 80 43Z", "#fff", c.line)}
    </g>
    <g class="head-tilt">${dots([[74, 23, 1.9], [82, 19, 1.9], [90, 16.5, 1.9], [98, 17, 1.9], [104, 21, 1.9], [92, 23, 1.7], [100, 26, 1.7]], c.shade)}${look(c, 84, 34, 3.8)}${L("M109 32 C102 38 94 41 85 42", c.line, 2)}</g>`,

  // Right Whale — very stout, no dorsal fin: high arched lower lip, white callosity patches, V-shaped spout
  rightwhale: (c) => { const cal = (x, y, rx, ry, r = 0) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#f4efe2" stroke="${c.line}" stroke-width="1.5" transform="rotate(${r} ${x} ${y})"/>`; return `
    ${L("M74 34 C72 24 64 17 56 18 M74 34 C77 24 84 16 92 16", "#bfe0f2", 3.4)}
    ${fluke(c, 21, 46, 31, 44, 0.75)}
    <g class="breathe">
      ${swimmer(c, "31 44", "C36 54 46 44 58 37 C76 28 98 32 108 47 C112 53 113 59 112 64", "112 64", "C110 84 90 95 66 95 C38 95 22 74 21 46", "C32 76 54 86 74 84 C90 84 104 78 112 64",
        F("M112 62 C106 47 92 45 87 55 C83 64 82 72 73 76 C74 84 77 90 80 94 C98 90 111 80 112 62Z", tint(c.body, 0.3)) + L("M104 64 q-1 8 -6 13 M96 62 q-1 9 -6 15 M89 66 q-1 6 -4 10", c.shade, 1.6, 0.7) + F("M46 50 C54 42 66 37 78 37 C66 41 56 46 50 54Z", "#fff", 0.22))}
      ${L("M112 62 C106 47 92 45 87 55 C83 64 82 72 72 76", c.line, 2.4)}
      ${P("M68 80 C70 92 62 103 48 106 C40 98 42 84 52 76Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${cal(104, 41.5, 6, 3.6, 44)}${cal(92, 34.6, 5, 3, 16)}${cal(79, 47, 4.4, 2.4, -20)}${cal(107, 78, 3.4, 2.4, -50)}${look(c, 73, 62, 4)}${L("M67 55 q6 -3 11 0", c.line, 1.8)}</g>`; },

  // Minke Whale — slim and level: sharp pointed head, hooked dorsal, white band across the flipper, pleated throat
  minkewhale: (c) => `
    ${fluke(c, 20, 52, 28, 48, 0.72)}
    ${P("M56 54 C57 46 55 40 49 34 C60 35 68 41 73 49Z", c.shade, c.line)}
    <g class="breathe">
      ${swimmer(c, "28 48", "C34 60 46 56 58 51 C78 43 98 50 114 66", "114 66", "C106 82 86 92 64 91 C40 90 22 76 20 52", "C32 76 50 82 66 79 C82 72 98 69 114 66",
        L("M106 74 C94 76 84 78 74 85 M99 81 C90 82 84 84 79 88 M109 70 C94 71 80 74 66 82", c.shade, 1.7, 0.8) + F("M62 54 C55 60 53 66 55 72 C62 70 68 63 72 54Z", tint(c.body, 0.45), 0.8) + F("M74 50 C88 47 100 53 109 62 C96 56 86 54 74 50Z", "#fff", 0.25))}
      ${P("M78 77 C76 91 64 102 47 105 C47 93 53 83 64 74Z", c.shade, c.line)}${F("M56 81.5 C62 85 68 89.5 72.4 91.4 C75 87.6 76.4 84 76.8 81 C71 79 67 76.8 64 75.4 C61 77.4 58.4 79.4 56 81.5Z", "#fff")}
    </g>
    <g class="head-tilt">${look(c, 90, 62, 3.8)}${L("M113 67 C105 71 97 73 88 71", c.line, 2)}${L("M84 55.4 q5 -3 10 0", c.line, 1.7)}</g>`,

  // Bowhead Whale — enormous head with a peaked crown, steeply bowed mouth, white chin with a string of dark spots
  bowheadwhale: (c) => `
    ${fluke(c, 20, 52, 29, 49, 0.78)}
    <g class="breathe">
      ${swimmer(c, "29 49", "C34 58 42 55 50 54 C58 53 60 46 66 35 C74 19 96 17 106 36 C112 48 114 60 112 70", "112 70", "C108 90 86 98 62 97 C36 95 22 76 20 52", "C30 78 48 88 70 87 C90 88 106 82 112 70",
        F("M68 36 C76 23 94 22 102 35 C92 28 78 30 68 40Z", "#fff", 0.25))}
      ${P("M112 66 C112 50 100 38 90 42 C80 46 80 62 72 74 C76 92 106 92 112 70Z", tint(c.body, 0.22), c.line, 2)}
      ${F("M111 64 C112 80 100 89 84 87.5 C80 87 77 85 75 81 C90 82 104 76 111 64Z", "#fff")}${dots([[84, 84, 1.7], [91, 83.5, 1.8], [98, 80.5, 1.8], [104, 75.5, 1.6]], INK)}
      ${P("M112 66 C112 50 100 38 90 42 C80 46 80 62 72 74 C76 92 106 92 112 70Z", "none", c.line, 2)}
      ${P("M64 82 C66 94 58 105 45 107 C38 99 40 86 50 78Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 70, 64, 3.6)}${L("M64 57 q5 -3 9 -1", c.line, 1.6, 0.7)}</g>`,

  // Vaquita — the smallest porpoise: dark rings round the eyes, dark smiling lips, tall dorsal fin
  vaquita: (c) => { const dark = deepen(c.line, 0.35); return `
    ${fluke(c, 24, 57, 33, 54, 0.78)}
    ${P("M54 44 C55 36 53 30 48 24 C59 25 69 31 76 41Z", c.shade, c.line)}
    <g class="breathe">
      ${swimmer(c, "33 54", "C40 53 48 44 60 40 C80 33 105 39 111 57", "111 57", "C114 72 104 87 80 91 C54 95 32 80 24 57", "C36 76 54 80 72 78 C88 78 104 74 111 57",
        F("M24 57 L33 54 C40 53 48 44 60 40 C76 34 94 37 104 46 C84 44 56 52 24 57Z", c.shade, 0.55))}
      ${P("M76 78 C78 91 70 102 56 105 C50 96 52 84 60 75Z", c.shade, c.line)}
    </g>
    <g class="head-tilt"><ellipse cx="90" cy="56" rx="8.4" ry="8.8" fill="${dark}"/><ellipse cx="90" cy="56" rx="5.6" ry="6.2" fill="#fff"/>${ceye(90, 56, 4.6)}
      ${L("M111.6 62 C108 70 101 72.6 95 69.4", dark, 3.2)}${L("M88 78 C80 82 70 84 60 82", c.shade, 1.8, 0.6)}</g>`; },

  // Leopard Seal — long and sinuous in mid-hunt: huge reptile-like head, wide gape with pointed teeth, spotted throat
  leopardseal: (c) => `
    <g class="tail-wag">${P("M28 80 C18 72 9 74 6 82 C10 85 13 88 14 90 C10 93 8 98 9 104 C18 107 28 102 32 94Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${swimmer(c, "22 82", "C36 84 42 68 50 52 C58 34 74 23 91 25 C103 26 113 33 115 42", "115 42", "C115 47 110 49 104 49 C106 54 106 58 102 61 C96 64 90 66 86 74 C78 92 60 104 42 102 C34 101 28 98 24 94", "C44 98 62 88 72 70 C80 58 92 52 104 49",
        dots([[52, 62, 2.6, 2], [60, 48, 2.6, 2], [64, 60, 2.2, 1.7], [46, 76, 2.6, 2], [58, 74, 2.2, 1.7], [70, 38, 2.4, 1.8], [36, 86, 2.2, 1.7], [50, 88, 2.2, 1.7], [80, 32, 2, 1.5], [72, 50, 2, 1.5]], c.shade) + dots([[78, 72, 2], [84, 62, 2], [72, 82, 2], [62, 92, 2], [92, 58, 1.8]], c.shade))}
      ${P("M76 68 C82 82 80 96 70 107 C60 100 58 86 62 72Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${P("M113 45 C104 49 92 49 82 44 C84 56 92 62 106 58Z", "#7c2b38", c.line, 1.8)}${F("M92 57 C96 52 103 52 106 56 C102 60 96 60 92 57Z", "#ef8a8f")}${P("M82 45 C86 54 96 59 108 55 C113 55 113 62 107 64 C96 67 84 64 79 55", tint(c.body, 0.62), c.line, 2.2)}${dots([[90, 60, 1.5, 1.2], [97, 62, 1.5, 1.2]], c.shade)}${teeth(88, 47.5, 111, 46.4, 5, 5, c.line)}${teeth(94, 57.4, 107, 56, 3, -3.6, c.line)}
      ${look(c, 90, 35, 4)}${F("M108.5 31.5 C112 33.5 114.4 37 114.8 40.5 C111 40.5 108 36.5 108.5 31.5Z", INK)}${dots([[103, 41, 0.9], [100, 43, 0.9], [106, 43, 0.9]], INK)}</g>`,

  // Elephant Seal — a bull rearing up: drooping trunk of a nose over the mouth, creased neck, mountain of a body
  elephantseal: (c) => { const d = "M44 36 C46 18 62 8 80 12 C97 15 110 27 111 43 C112 55 107 63 99 62 C93 61 91 55 92 50 C88 52 86 54 85 57 C93 69 96 82 92 94 C89 103 80 106 70 106 L28 107 C16 107 8 103 7 96 C18 92 25 82 30 68 C35 56 43 50 44 36Z"; return `
    <g class="tail-wag">${P("M28 92 C20 78 8 78 7 90 C7 98 14 104 26 104Z", c.shade, c.line)}</g>
    <g class="breathe">${F(d, c.body)}${F("M85 57 C93 69 96 82 92 94 C89 103 80 106 70 106 L50 106 C66 98 74 80 72 60 C76 58 82 60 85 57Z", tint(c.body, 0.6))}
      ${L("M46 46 C54 52 62 53 70 51 M42 54 C50 60 60 61 68 59 M37 62 C46 68 56 69 64 67", c.shade, 2.2)}${P(d, "none", c.line)}
      ${P("M66 76 C68 90 64 101 54 109 C46 107 40 102 38 96 C46 92 50 84 52 76Z", c.shade, c.line)}${L("M52 104 L56 96", c.line, 1.4, 0.6)}</g>
    <g class="head-tilt">${L("M96 27 q8 4 11 11 M92 33 q8 3 12 11 M90 40 q6 2 10 8", c.shade, 2.2)}${L("M97 58 q3 2 6 0", INK, 2.2)}${P("M92 50 C88 48 83 48 79 51 C80 56 84 58 87 56Z", INK, c.line, 1.6)}
      ${look(c, 76, 31, 4)}${L("M69 24 q6 -4 12 0", c.line, 2)}</g>`; },

  // Weddell Seal — lolling on the ice, a flipper folded over its side: long tubby body, small head, cat-like smile, soft blotches
  weddellseal: (c) => `
    <g class="tail-wag">${P("M27 74 C17 60 8 60 6 68 C10 72 12 76 12 79 C8 83 7 89 10 96 C19 98 27 92 30 85Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${swimmer(c, "22 74", "C34 52 54 43 72 47 C80 49 84 44 88 40 C98 31 114 40 113 55", "113 55", "C113 67 105 73 97 74 C90 92 68 100 46 98 C34 97 26 92 21 86", "C40 94 66 90 82 78 C92 70 104 68 113 55",
        dots([[40, 64, 4.6, 3.2], [54, 56, 4.4, 3], [60, 68, 4, 2.8], [34, 76, 3.4, 2.4], [48, 77, 4.2, 2.8], [71, 58, 3.6, 2.6], [76, 69, 3, 2.2], [62, 79, 3, 2.2]], c.shade), tint(c.body, 0.8))}
      ${L("M84 70 q-6 5 -13 5 M27 80 q6 5 14 6", c.shade, 2.2)}
    </g>
    <g class="tail-wag">${P("M62 74 C52 74 42 66 40 54 C50 50 64 56 74 66 C76 74 70 78 62 74Z", c.shade, c.line)}${L("M47 58 l5 4 M46 63 l5 3", c.line, 1.4, 0.6)}</g>
    <g class="head-tilt">${look(c, 91, 51, 4)}${look(c, 106, 51, 4)}${F("M95 55.5 C96 53 102 53 103 55.5 C102 58.5 96 58.5 95 55.5Z", INK)}${L("M99 57.5 Q97 65 89.5 61 M99 57.5 Q101 65 107.5 61", INK, 1.7)}${L("M90 57.5 L82 56 M90 60 L83 63", c.line, 1.1)}</g>`,

  // Ribbon Seal — gliding upward, wrapped in wide ribbons: one round the neck, one round the hips, a loop at the flipper
  ribbonseal: (c) => { const rib = lum(c.body) > 0.55 ? deepen(c.line, 0.3) : "#fff"; return `
    <g class="tail-wag">${P("M24 82 C14 78 7 84 7 92 C12 92 16 94 18 96 C18 102 22 108 29 110 C35 104 36 97 34 91Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${swimmer(c, "18 88", "C24 68 42 52 56 42 C62 36 62 30 66 23 C74 8 102 8 109 28 C113 42 106 54 98 60", "98 60", "C96 78 80 94 58 97 C44 99 36 97 30 101", "C50 88 72 78 98 60",
        F("M58 40 C66 52 82 60 98 60 C97 66 94 72 91 76 C74 74 56 64 49 48Z", rib) + F("M34 60 C36 74 46 88 58 97 C52 98 46 98 41 98 C33 90 28 78 28 66Z", rib), tint(c.body, 0.6))}
      ${P("M84 72 C86 86 80 97 68 104 C60 96 60 84 66 74Z", c.body, rib, 4.6)}${P("M84 72 C86 86 80 97 68 104 C60 96 60 84 66 74Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${ceye(77, 31, 4.6)}${ceye(98, 31, 4.6)}${muzzle(c, 87.5, 39, 8, tint(c.body, 0.8))}${L("M79 43 L69 41 M79 46 L71 49 M96 43 L106 41 M96 46 L104 49", c.line, 1.2)}</g>`; },

  // Hooded Seal — male showing off: a swollen dark hood ballooning over forehead and nose, blotched silver coat
  hoodedseal: (c) => { const hood = deepen(c.line, 0.25); return `
    <g class="tail-wag">${P("M24 84 C15 76 7 78 6 86 C10 89 12 92 12 95 C9 99 10 104 14 108 C24 109 32 104 34 98Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${swimmer(c, "20 86", "C36 86 44 74 50 60 C55 46 58 32 72 26 C88 20 106 30 108 48", "108 48", "C109 56 102 60 95 60 C94 68 97 76 94 86 C88 102 64 108 44 107 C32 107 24 104 21 100", "C48 104 72 92 80 66 C86 60 98 58 108 48",
        F("M52 68 C58 62 66 64 66 71 C62 78 50 78 52 68Z M40 84 C46 80 52 83 50 89 C45 94 37 91 40 84Z M60 84 C64 80 72 82 70 88 C66 93 58 91 60 84Z M62 48 C66 44 72 47 70 52 C67 57 60 54 62 48Z M30 92 C34 90 38 92 36 96 C33 99 28 97 30 92Z M56 96 C60 94 65 96 63 99 C60 102 54 100 56 96Z", c.shade), tint(c.body, 0.6))}
      ${P("M80 80 C84 92 80 102 70 109 C60 106 56 98 58 88 C64 90 70 86 72 78Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${P("M66 29 C66 13 86 5 100 13 C113 20 117 36 111 46 C108 51 101 50 98 45 C93 36 82 32 66 29Z", hood, c.line)}${F("M76 21 C82 14 92 13 99 18 C92 18 84 20 79 25 C76 26 74 24 76 21Z", "#fff", 0.35)}${F("M105 42 C108 40 112 42 111 46 C109 49 105 47 105 42Z", INK)}
      ${look(c, 82, 42, 4.2)}${L("M107 52 Q100 57 93 53", c.line, 2)}${L("M99 49 L90 50 M100 52 L92 57", c.line, 1.1)}</g>`; },

  // Bearded Seal — lying like a loaf, facing us: a cascade of long pale whiskers curling at the tips, square flippers
  beardedseal: (c) => { const w = L("M47 64 C36 60 24 62 17 70 C15 74 19 77 21 74 M47 67 C38 66 28 70 24 79 C23 84 28 85 29 81 M48 70 C41 71 35 77 34 86 C34 91 39 91 39 87 M51 72 C46 76 44 82 45 89 C46 93 50 92 49 88", c.line, 4) + L("M47 64 C36 60 24 62 17 70 C15 74 19 77 21 74 M47 67 C38 66 28 70 24 79 C23 84 28 85 29 81 M48 70 C41 71 35 77 34 86 C34 91 39 91 39 87 M51 72 C46 76 44 82 45 89 C46 93 50 92 49 88", "#fffdf4", 1.9);
    const flip = P("M32 82 C20 80 10 86 8 95 L11 104 C16 107 21 107 24 105 C32 106 40 102 44 96Z", c.shade, c.line) + L("M13 98 l-1 6 M19 99 l0 7", c.line, 1.6); return `
    <g class="tail-wag">${P("M60 30 C52 24 47 14 50 8 C56 9 59 13 60 17 C61 13 64 9 70 8 C73 14 68 24 60 30Z", c.shade, c.line)}</g>
    <g class="breathe">${P("M60 22 C86 22 109 44 110 72 C111 92 98 104 78 106 L42 106 C22 104 9 92 10 72 C11 44 34 22 60 22Z", c.body, c.line)}${dots([[24, 62, 3, 4], [96, 62, 3, 4], [30, 48, 2.6, 3.4], [90, 48, 2.6, 3.4], [18, 76, 2.4, 3.2], [102, 76, 2.4, 3.2]], c.shade)}</g>
    <g class="tail-wag">${flip}</g><g class="tail-wag">${mirror(flip)}</g>
    <g class="head-tilt">${P("M60 28 C78 28 88 42 88 58 C90 80 78 94 60 94 C42 94 30 80 32 58 C32 42 42 28 60 28Z", c.body, c.line)}
      ${F("M54 30 C57 40 63 40 66 30Z", c.shade, 0.6)}${look(c, 47, 49, 4.4)}${look(c, 73, 49, 4.4)}${w}${mirror(w)}
      ${P("M60 58 C51 53 41 58 42 67 C43 76 55 78 60 73 C65 78 77 76 78 67 C79 58 69 53 60 58Z", tint(c.body, 0.7), c.line, 1.8)}${dots([[49, 65, 1], [53, 68, 1], [71, 65, 1], [67, 68, 1]], INK)}${F("M52 57 C54 52 66 52 68 57 C67 61 62 63 60 65 C58 63 53 61 52 57Z", INK)}${L("M60 65 L60 72", INK, 1.6)}</g>`; },

  // Baikal Seal — the little freshwater ball: one round shape, enormous shining eyes, stubby flippers on the belly
  baikalseal: (c) => { const flip = `<g class="tail-wag">${P("M30 66 C20 68 14 78 17 88 C27 90 36 84 40 75Z", c.shade, c.line)}${L("M21 84 l4 -5 M27 85 l3 -5", c.line, 1.4, 0.6)}</g>`; return `
    <g class="tail-wag">${P("M58 98 C52 102 40 102 36 110 C44 113 56 112 60 107 C64 112 76 113 84 110 C80 102 68 102 62 98Z", c.shade, c.line)}</g>
    <g class="breathe">${P("M60 12 C82 12 95 26 98 44 C104 56 105 68 101 80 C96 96 80 103 60 103 C40 103 24 96 19 80 C15 68 16 56 22 44 C25 26 38 12 60 12Z", c.body, c.line)}
      ${F("M60 66 C80 66 90 76 88 86 C84 97 74 101 60 101 C46 101 36 97 32 86 C30 76 40 66 60 66Z", tint(c.body, 0.75))}${F("M36 24 C44 16 54 14 62 15 C52 18 42 24 36 34 C32 34 32 28 36 24Z", "#fff", 0.6)}</g>${flip}${mirror(flip)}
    <g class="head-tilt">${ceye(41, 43, 8.4)}${ceye(79, 43, 8.4)}<circle cx="43.5" cy="47" r="1.8" fill="#fff" opacity=".8"/><circle cx="81.5" cy="47" r="1.8" fill="#fff" opacity=".8"/>
      ${L("M35 29 q4 -3 8 -1 M77 28 q4 -2 8 1", c.line, 1.8)}${muzzle(c, 60, 53, 9, tint(c.body, 0.85))}${L("M50 57 L36 57 M50 60 L38 65 M70 57 L84 57 M70 60 L82 65", c.line, 1.2)}</g>`; },

  // Crabeater Seal — slender and pale, stretched out with the chin up: narrow upturned snout, long scars on the flank
  crabeaterseal: (c) => `
    <g class="tail-wag">${P("M22 78 C15 69 9 70 7.5 76 C9 80 11 83 11 86 C7 90 7 96 10 101 C19 102 27 97 29 91Z", c.shade, c.line)}</g>
    <g class="breathe">
      ${swimmer(c, "18 79", "C32 70 46 70 58 66 C68 62 70 50 74 40 C78 28 90 23 98 27 C103 28 109 27 111 31", "111 31", "C113 37 107 41 101 43 C97 46 97 54 99 62 C101 78 92 92 74 97 C54 102 32 98 19 92", "C40 96 66 94 80 80 C88 68 86 50 101 43",
        L("M36 80 L50 88 M44 76 L58 84 M52 73 L64 80 M66 72 L74 78", c.shade, 2.4) + F("M74 40 C78 28 90 23 98 27 C88 32 82 44 78 58 C74 68 66 72 58 72 C70 64 70 50 74 40Z", c.shade, 0.5))}
      ${P("M88 72 C96 84 98 96 92 107 C80 106 72 96 72 80Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 91.5, 35, 3.8)}${F("M105.5 27.6 C108 27.4 110.6 29 111 31.4 C111 33.5 107 33.4 105.5 27.6Z", INK)}${L("M109 36.5 Q103 40 97 37.5", c.line, 1.8)}${L("M103 34 L95 42 M105 35 L100 44", c.line, 1.1, 0.8)}</g>`,
};

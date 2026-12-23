// pets-art/sea.js — BESPOKE hand-drawn SVG art for the SEA CREATURES batch of the NADO Pets roster.
// Each entry: slug -> (c) => "<svg inner markup string>" for <svg viewBox="0 0 120 120">.
// Coat: c.body (main fill), c.shade (darker accent, markings), c.line (outline). Aquatic => float:true.
// Method: one continuous silhouette (body, head and tail root in a single path), a pale belly that shares the
// silhouette's own lower edge, a few markings, then the outline on top of all of it.
import { INK, belly, tint, tube, eyes, ceye, mirror, eyeInk, smile } from "../pets-draw.js";

// outlined shape, plain shape, line
const P = (d, f, l, w = 2.4) => `<path d="${d}" fill="${f}" stroke="${l}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const F = (d, f, o = 1) => `<path d="${d}" fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const L = (d, l, w = 1.6, o = 1) => `<path d="${d}" fill="none" stroke="${l}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const dots = (pts, f, o = 1) => `<g fill="${f}"${o < 1 ? ` opacity="${o}"` : ""}>${pts.map(([x, y, r = 2, ry = r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}"/>`).join("")}</g>`;
// a body from the tail root `a` over the back to the snout `b` and home along the belly; `inner` returns from the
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

export const ART_SEA = {
  // Clownfish — chunky rounded fish, three white bands edged in ink, two-lobed dorsal and round ink-rimmed fins
  clownfish: (c) => `
    <g class="tail-wag">${P("M36 58 C28 44 15 40 11 46 C7 53 7 71 11 78 C15 84 28 80 36 68Z", c.shade, INK, 2.4)}
      ${L("M16 54 L28 60 M14 62 L28 63 M16 71 L28 66", c.line, 1.4, 0.6)}</g>
    ${P("M44 44 C44 27 57 22 66 31 C71 21 86 23 90 42 L70 48Z", c.shade, INK)}
    ${P("M50 82 C48 97 60 102 71 88Z", c.shade, INK)}${P("M74 86 C74 102 84 105 89 86Z", c.shade, INK)}
    <g class="breathe">
      ${swimmer(c, "31 58", "C41 40 62 32 80 36 C97 40 109 52 110 62", "110 62", "C108 77 95 88 78 89 C58 91 41 81 31 68", "C48 82 78 84 110 62",
        P("M81 36.3 C76 52 77 74 82 88.6 L91 86 C87 72 87 52 91.5 40Z", "#fff", INK, 1.6)
        + P("M51 40.5 C52 50 56 55 56 63 C56 72 50 78 51 85.6 L64 88.8 C66 80 70 73 70 63 C70 53 66 45 65 35.6Z", "#fff", INK, 1.6)
        + P("M36 52 C39 58 39 68 36 73 L42 78 C46 68 46 57 42 46.5Z", "#fff", INK, 1.6), tint(c.body, 0.3))}
      ${P("M84 65 C76 55 61 55 57 64 C54 73 62 82 71 81 C79 80 84 74 84 65Z", c.shade, INK, 2.2)}${L("M78 66 L64 63 M77 69 L63 71 M78 72 L69 77", INK, 1.4, 0.55)}
    </g>
    <g class="head-tilt">${look(c, 99, 55, 4)}${L("M108.5 67 Q103 71 98 67", INK, 1.8)}</g>`,

  // Goldfish — egg-shaped fancy goldfish: tall dorsal, long flowing double tail, scale rows, a big round eye
  goldfish: (c) => `
    <g class="tail-wag">
      ${P("M46 56 C34 36 18 24 8 31 C13 37 9 43 13 49 C8 55 9 63 15 67 C10 76 11 91 19 98 C34 95 43 80 48 66Z", tint(c.body, 0.25), c.line)}
      ${L("M40 56 C32 46 24 39 17 37 M39 60 C30 57 22 55 16 56 M40 65 C32 72 25 81 21 90", c.line, 1.4, 0.55)}
    </g>
    ${P("M50 44 C48 26 60 12 78 14 C75 22 82 30 86 42Z", c.shade, c.line)}${L("M58 38 L64 21 M67 36 L71 20", c.line, 1.3, 0.5)}
    ${P("M54 82 C48 92 50 102 58 105 C61 98 67 93 72 86Z", c.shade, c.line)}
    <g class="breathe">
      ${swimmer(c, "39 56", "C45 38 64 31 82 37 C97 42 106 51 109 60", "109 60", "C111 63 109 67 106 67 C102 81 90 91 73 91 C55 91 43 80 39 66", "C52 82 82 84 106 67",
        L("M54 48 q5 4 0 9 M64 45 q5 4 0 9 M74 46 q5 4 0 9 M49 58 q5 4 0 9 M59 57 q5 4 0 9 M69 57 q5 4 0 9 M55 68 q5 4 0 8 M65 68 q5 4 0 8", c.shade, 1.8))}
      ${L("M83 46 C78 55 78 68 84 77", c.line, 1.6, 0.6)}
      ${P("M80 72 C70 71 64 78 66 86 C74 88 82 82 83 77Z", c.shade, c.line, 2)}
    </g>
    <g class="head-tilt">${look(c, 94, 54, 5)}${L("M108 65 Q105 69 101 68", c.line, 1.8)}</g>`,

  // Pufferfish — inflated ball seen from the front: a full ring of spines, pale belly, fluttering side fins, beak lips
  pufferfish: (c) => { const E = eyeInk(c), pt = (a, r) => `${(60 + r * Math.cos(a)).toFixed(1)} ${(62 + r * Math.sin(a)).toFixed(1)}`;
    const spines = Array.from({ length: 20 }, (_, i) => { const a = i / 20 * 2 * Math.PI; return `M${pt(a - 0.13, 36)} L${pt(a, 48)} L${pt(a + 0.13, 36)}`; }).join(" ");
    const fin = `<g class="tail-wag">${P("M30 60 C18 48 9 52 10 61 C9 70 17 76 30 69Z", c.shade, c.line)}${L("M14 60 L25 63 M16 67 L25 65", c.line, 1.3, 0.6)}</g>`;
    return `
    ${P(spines, c.shade, c.line, 2)}
    <g class="breathe">
      <circle cx="60" cy="62" r="37" fill="${c.body}"/>
      ${F("M24.5 71 C36 62 84 62 95.5 71 C91 87 77 99 60 99 C43 99 29 87 24.5 71Z", belly(c))}
      ${dots([[46, 34, 3.4, 2.6], [60, 31, 3.8, 2.8], [74, 34, 3.4, 2.6], [36, 43, 2.6], [84, 43, 2.6]], c.shade, 0.8)}
      ${L("M46 82 l0 4 M60 86 l0 4 M74 82 l0 4 M38 75 l0 3 M82 75 l0 3", c.shade, 2)}
      <circle cx="60" cy="62" r="37" fill="none" stroke="${c.line}" stroke-width="2.4"/>
    </g>
    ${fin}${mirror(fin)}
    <g class="head-tilt">
      ${look(c, 44, 55, 5.6)}${look(c, 76, 55, 5.6)}
      ${P("M53 68 C55 63 65 63 67 68 C66 75 54 75 53 68Z", tint(c.body, 0.35), c.line, 2)}${P("M57 67 L63 67 L63 70.5 L57 70.5Z", "#fff", c.line, 1.2)}
    </g>`; },

  // Great White Shark — deep torpedo, conical snout, crescent tail, tall dorsal, broad toothy grin, white underside
  shark: (c) => `
    <g class="tail-wag">${P("M32 56 C26 44 18 32 8 24 C12 38 14 50 14 59 C14 70 13 80 10 90 C20 84 28 74 33 64Z", c.shade, c.line)}</g>
    ${P("M52 40 C52 28 48 18 42 9 C58 12 72 24 78 38Z", c.shade, c.line)}${P("M36 72 L30 84 L46 78Z", c.shade, c.line, 2)}
    <g class="breathe">
      ${swimmer(c, "27 56", "C40 42 58 35 77 35 C94 35 107 44 112 53 C114 57 112 60 108 60", "108 60", "C105 60 103 64 101 69 C93 84 74 88 57 84 C43 80 33 72 27 64", "C48 70 66 66 80 68 C90 67 100 62 108 60",
        F("M27 56 C40 42 58 35 77 35 C94 35 107 44 112 53 C92 47 60 50 27 60Z", c.shade, 0.75), "#fff")}
      ${L("M70 52 q-4 7 -1 15 M76 51 q-4 7 -1 15 M82 51 q-4 7 -1 14", c.line, 1.6)}
      ${P("M66 74 C62 88 52 100 40 105 C40 92 44 80 52 71Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">
      ${P("M108 60 C101 59 93 61 87 65 C89 74 94 78 98 74 C102 70 103 62 108 60Z", INK, c.line, 1.6)}
      ${teeth(89, 64.5, 105, 60.5, 5, 4.6, c.line)}${ceye(96, 50, 3.6)}${L("M108 53 l-2 1", c.line, 1.8)}
    </g>`,

  // Dolphin — leaping in an arc: round melon, short smiling beak, hooked dorsal, pale belly, spread flukes
  dolphin: (c) => `
    ${P("M64 31 C58 19 47 14 37 16 C43 23 44 33 42 44Z", c.shade, c.line)}
    <g class="tail-wag">${P("M23 80 C14 81 8 88 7 99 C14 94 21 93 26 95 C30 102 37 106 46 105 C43 96 38 89 32 86Z", c.body, c.line)}</g>
    <g class="breathe">
      ${swimmer(c, "22 85", "C25 56 44 31 69 29 C86 28 98 37 101 49 C107 53 113 59 113 64", "113 64", "C112 69 105 68 98 66 C90 70 81 68 70 68 C53 69 41 78 33 92", "C40 72 56 58 74 60 C88 62 100 64 113 64",
        F("M22 85 C25 56 44 31 69 29 C86 28 98 37 101 49 C84 36 52 40 22 85Z", c.shade, 0.55))}
      ${P("M78 65 C75 77 67 86 56 89 C57 80 60 71 66 64Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${L("M112 62 C104 61 98 60 92 56", c.line, 1.8)}${look(c, 88, 48, 3.8)}</g>`,

  // Orca — heavy blunt body, tall upright dorsal, oval white eye patch, grey saddle, white chin and flank flash
  orca: (c) => `
    ${fluke(c, 21, 48, 30, 45)}
    ${P("M50 45 C53 32 53 19 49 7 C64 13 76 27 79 42Z", c.body, c.line)}
    <g class="breathe">
      ${swimmer(c, "30 45", "C35 50 44 43 57 39 C82 34 105 44 111 60", "111 60", "C113 74 101 86 80 89 C50 92 27 78 21 48", "C28 70 44 74 58 72 C52 78 74 82 84 76 C94 74 104 71 111 65",
        F("M46 43 C38 45 33 49 31 54 C40 57 50 53 56 40Z", tint(c.body, 0.55)) + F("M31 70 C38 66 48 65 56 69 C50 76 42 78 36 75Z", "#fff"), "#fff")}
      ${P("M72 74 C72 89 62 101 48 102 C46 90 50 78 58 71Z", c.body, c.line)}
    </g>
    <g class="head-tilt">
      <ellipse cx="86" cy="50" rx="9" ry="5" fill="#fff" transform="rotate(12 86 50)"/>
      ${look(c, 99, 58, 3.4)}${L("M110 67 Q103 73 95 71", c.line, 1.8)}
    </g>`,

  // Blue Whale — the long one: broad flat head, pleated pale throat, mottled back, tiny far-back dorsal, tall spout
  bluewhale: (c) => `
    ${L("M88 47 C88 38 82 33 77 34 M88 47 C88 36 89 28 88 22 M88 47 C88 38 95 32 100 34", "#bfe0f2", 3)}
    ${fluke(c, 21, 44, 30, 42)}
    ${P("M48 58 C49 51 47 46 43 43 C52 43 60 47 64 54Z", c.shade, c.line, 2)}
    <g class="breathe">
      ${swimmer(c, "30 42", "C33 55 42 57 58 52 C74 46 100 44 112 60", "112 60", "C115 78 98 92 76 92 C44 92 23 74 21 44", "C24 66 44 76 62 73 C80 70 98 66 112 62",
        L("M107 70 C94 74 78 78 62 77 M105 76 C92 81 78 84 62 83 M99 83 C88 87 76 89 64 88", c.shade, 1.6, 0.8)
        + dots([[46, 64, 3, 2], [56, 59, 2.4, 1.7], [66, 63, 3, 2], [74, 55, 2.4, 1.7], [36, 61, 2, 1.5], [82, 61, 2, 1.5]], tint(c.body, 0.35)))}
      ${P("M66 76 C64 88 55 97 43 99 C43 89 48 79 56 73Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 95, 60, 3.2)}${L("M112 63 C106 66 98 68 90 66", c.line, 1.8)}</g>`,

  // Octopus — big domed head flowing into eight curling arms with sucker rows
  octopus: (c) => { const E = eyeInk(c);
    const arms = [[38, 66, 12, 62, 11, 82], [82, 66, 108, 62, 109, 82], [42, 72, 20, 82, 19, 102], [78, 72, 100, 82, 101, 102], [49, 76, 36, 90, 41, 107], [71, 76, 84, 90, 79, 107], [56, 78, 51, 96, 54, 107], [64, 78, 69, 96, 66, 107]];
    const at = ([a, b, p, q, x, y], t) => [(1 - t) ** 2 * a + 2 * t * (1 - t) * p + t * t * x, (1 - t) ** 2 * b + 2 * t * (1 - t) * q + t * t * y].map((n) => +n.toFixed(1));
    const curl = ["q0 7 7 5", "q0 7 -7 5", "q1 6 8 3", "q-1 6 -8 3", "", "", "", ""];
    return `
    <g class="tail-wag">${arms.map(([a, b, p, q, x, y], i) => tube(`M${a} ${b} Q${p} ${q} ${x} ${y} ${curl[i]}`, c.body, c.line, 8)).join("")}
      ${dots(arms.flatMap((a) => [0.45, 0.65, 0.85].map((t) => [...at(a, t), 1.7])), tint(c.body, 0.6))}</g>
    <g class="breathe">
      ${P("M36 66 C26 56 22 40 28 28 C34 15 46 10 60 10 C74 10 86 15 92 28 C98 40 94 56 84 66 C78 78 42 78 36 66Z", c.body, c.line)}
      ${F("M42 20 C48 16 56 15 62 17 C52 20 44 24 38 32 C37 27 39 23 42 20Z", "#fff", 0.35)}
      ${dots([[78, 24, 3.4], [85, 34, 2.4], [70, 19, 2.2]], c.shade, 0.7)}
    </g>
    <g class="head-tilt">${look(c, 46, 48, 6)}${look(c, 74, 48, 6)}${L("M53 60 Q60 66 67 60", E, 2)}</g>`; },

  // Giant Squid — upright: long arrow mantle with tail fins, dinner-plate eyes, eight arms, two long clubbed tentacles
  squid: (c) => { const arm = [["M54 74 C52 88 46 94 47 107"], ["M49 73 C44 84 34 88 33 102"], ["M46 70 C38 77 25 78 22 91"], ["M58 74 C58 90 55 97 58 108"]].map(([d]) => tube(d, c.body, c.line, 6)).join("");
    const reach = `<g class="tail-wag">${tube("M44 68 C28 72 12 62 15 38", c.shade, c.line, 3.4)}${P("M15 46 C8 40 9 26 16 22 C23 27 23 40 15 46Z", c.shade, c.line, 2)}${dots([[16, 29, 1.4], [16, 34, 1.6], [15.5, 39.5, 1.4]], tint(c.body, 0.6))}</g>`;
    const fin = P("M56 9 C42 14 33 26 33 38 C40 37 48 34 52 30Z", c.shade, c.line);
    return `
    ${reach}${mirror(reach)}${fin}${mirror(fin)}${arm}${mirror(arm)}
    <g class="breathe">
      ${P("M60 7 C70 16 77 34 77 50 C78 57 77 64 74 70 C68 80 52 80 46 70 C43 64 42 57 43 50 C43 34 50 16 60 7Z", c.body, c.line)}
      ${F("M60 12 C53 20 49 32 48 46 C52 38 55 26 60 12Z", "#fff", 0.35)}${L("M44 52 C52 57 68 57 76 52", c.line, 1.6, 0.6)}
      ${dots([[66, 30, 2], [70, 40, 2.4], [62, 42, 1.8], [65, 21, 1.5], [57, 34, 1.5]], c.shade, 0.8)}
    </g>
    <g class="head-tilt">${look(c, 48, 63, 5.6)}${look(c, 72, 63, 5.6)}${L("M57 70 Q60 73 63 70", eyeInk(c), 1.8)}</g>`; },

  // Jellyfish — tall glassy bell with a scalloped rim, two frilled mouth arms and long wavy tentacles
  jellyfish: (c) => `
    <g class="tail-wag">
      ${["M34 62 C26 74 38 82 29 98", "M46 64 C40 78 50 88 43 106", "M74 64 C80 78 70 88 77 106", "M86 62 C94 74 82 82 91 98"].map((d) => tube(d, c.shade, c.line, 3.6)).join("")}
      ${P("M52 62 C46 70 54 76 49 84 C45 92 53 97 52 108 C61 103 56 94 60 87 C64 79 58 72 61 62Z", tint(c.body, 0.45), c.line, 2)}${P("M60 62 C57 72 65 78 62 86 C59 94 66 98 68 107 C75 100 67 92 70 84 C73 76 66 71 69 62Z", tint(c.body, 0.45), c.line, 2)}
    </g>
    <g class="breathe">
      ${P("M22 60 C18 32 36 11 60 11 C84 11 102 32 98 60 C97 67 89 68 86 63 C82 71 72 71 69 64 C66 72 54 72 51 64 C48 71 38 71 34 63 C31 68 23 67 22 60Z", c.body, c.line)}
      ${F("M27 54 C38 46 82 46 93 54 C94 58 92 61 90 60 C84 66 76 66 69 60 C65 67 55 67 51 60 C44 66 36 66 30 60 C28 61 26 58 27 54Z", c.shade, 0.5)}
      ${F("M31 38 C33 26 43 18 54 17 C46 22 39 29 37 40 C36 44 31 43 31 38Z", "#fff", 0.45)}${dots([[74, 23, 3], [82, 31, 2.2], [67, 19, 1.8]], "#fff", 0.35)}
    </g>
    <g class="head-tilt">${look(c, 47, 42, 5)}${look(c, 73, 42, 5)}${L("M54 50 Q60 56 66 50", eyeInk(c), 2)}</g>`,

  // Seahorse — upright S: horse head with tube snout and coronet, ridged pale belly, back fin, tail curled forward
  seahorse: (c) => { const tail = "M57 79 C44 93 51 109 68 108 C85 107 84 86 71 87 C64 88 63 95 68 97";
    return `
    <g class="tail-wag">${P("M43 46 C32 44 24 50 23 60 C24 68 32 72 43 70Z", c.shade, c.line)}${L("M28 54 L40 55 M27 61 L40 61 M30 67 L40 66", c.line, 1.3, 0.6)}</g>
    ${P("M46 23 L41 14 L51 16 L54 7 L60 15 L68 9 L68 20Z", c.shade, c.line, 2)}
    <path d="${tail}" fill="none" stroke="${c.line}" stroke-width="11.4" stroke-linecap="round"/>
    <g class="breathe">
      ${F("M46 23 C52 14 68 14 75 23 C82 27 90 28 97 28 C101 28 101 38 97 38 C88 40 80 41 74 42 C70 47 72 51 76 57 C82 68 74 82 63 87 L51 82 C40 70 36 56 40 42 C40 34 41 28 46 23Z", c.body)}
      ${F("M68 47 C70 52 73 54 76 57 C82 68 74 82 63 87 C56 82 60 76 62 70 C64 62 60 52 68 47Z", belly(c))}
      ${L("M61 53 L72 52 M62 60 L77 59 M62 67 L78 67 M60 74 L75 75 M57 80 L69 82", c.line, 1.5, 0.55)}
      ${L("M43 44 l5 1 M41 53 l5 1 M42 62 l5 0 M45 71 l5 -1", c.shade, 2)}
      ${P("M46 23 C52 14 68 14 75 23 C82 27 90 28 97 28 C101 28 101 38 97 38 C88 40 80 41 74 42 C70 47 72 51 76 57 C82 68 74 82 63 87 L51 82 C40 70 36 56 40 42 C40 34 41 28 46 23Z", "none", c.line)}
    </g>
    <path d="${tail}" fill="none" stroke="${c.body}" stroke-width="6.6" stroke-linecap="round"/>
    <g class="head-tilt">${look(c, 65, 28, 4.6)}${L("M97 34 L90 34.5", c.line, 1.5)}
      <circle cx="58" cy="37" r="2.6" fill="${c.shade}" opacity=".6"/></g>`; },

  // Sea Turtle — swimming in profile: high scuted shell, long wing-like front flippers, pale plastron, beaked smile
  seaturtle: (c) => { const skin = tint(c.body, 0.3); return `
    ${P("M84 72 C98 78 107 90 107 104 C93 101 79 91 74 78Z", c.shade, c.line)}
    <g class="tail-wag">${P("M38 70 C30 82 18 88 8 86 C10 75 18 66 30 62Z", skin, c.line)}</g>
    <g class="breathe">
      ${P("M82 60 C82 44 94 36 104 41 C112 45 115 54 112 62 C107 72 94 76 82 72Z", skin, c.line)}
      ${P("M20 66 C34 72 78 76 94 60 L92 72 C84 84 68 88 54 87 C38 86 26 78 20 66Z", belly(c), c.line)}
      ${P("M16 65 C22 40 44 26 66 29 C84 32 95 46 95 62 C80 78 36 82 16 65Z", c.body, c.line)}
      ${F("M46 34 L64 31 L74 44 L64 56 L46 54 L37 43Z", c.shade)}${F("M78 39 C84 43 88 50 90 59 L80 65 L69 58 L77 45Z", c.shade)}${F("M32 42 L42 57 L33 69 C27 68 23 66 20 63 C22 54 26 47 32 42Z", c.shade)}${F("M47 58 L63 60 L72 70 C62 74 48 74 38 71Z", c.shade)}
      ${P("M74 68 C80 84 72 101 54 111 C48 98 50 80 58 68Z", skin, c.line)}${dots([[64, 78, 2.6], [62, 88, 2.4], [70, 85, 2], [59, 98, 2]], c.shade, 0.7)}
    </g>
    <g class="head-tilt">${dots([[97, 45, 1.8], [103, 43, 1.5]], c.shade, 0.7)}${look(c, 102, 53, 4)}${L("M112 62 Q105 67 98 64", c.line, 1.8)}</g>`; },

  // Blue Crab — wide shell drawn out to a spine on each side, raised pincers, jointed legs, paddle-shaped hind legs
  crab: (c) => { const half = `
      ${tube("M34 72 C24 70 16 76 11 88", c.shade, c.line, 4)}${tube("M37 78 C27 80 21 87 18 100", c.shade, c.line, 4)}
      ${tube("M44 82 C36 88 34 92 34 97", c.shade, c.line, 4)}${P("M34 93 C28 97 27 105 32 109 C39 107 41 99 38 94Z", c.shade, c.line, 2)}`;
    const claw = `<g class="tail-wag">${tube("M36 58 C24 56 15 50 18 40", c.body, c.line, 7)}
      ${P("M12 42 C5 30 10 14 24 9 C24 16 22 21 22 26 C25 22 29 18 35 18 C38 28 32 42 22 45 C18 46 14 45 12 42Z", c.body, c.line)}${L("M22 26 L20 32", c.line, 2)}</g>`;
    return `${half}${mirror(half)}${claw}${mirror(claw)}
    ${tube("M50 52 L48 40", c.body, c.line, 4.6)}${tube("M70 52 L72 40", c.body, c.line, 4.6)}
    <g class="breathe">
      ${P("M60 47 C55 47 52 49 49 48 L46 51 L42 50 L39 54 L34 54 L31 58 L15 63 C27 67 30 80 46 88 C54 91 66 91 74 88 C90 80 93 67 105 63 L89 58 L86 54 L81 54 L78 50 L74 51 L71 48 C68 49 65 47 60 47Z", c.body, c.line)}
      ${F("M36 72 C44 86 76 86 84 72 C78 92 42 92 36 72Z", c.shade, 0.6)}${F("M42 57 C48 53 56 52 62 53 C54 55 48 58 45 62Z", "#fff", 0.35)}
      ${dots([[40, 65, 2.2], [80, 65, 2.2], [47, 61, 1.5], [73, 61, 1.5]], c.shade)}
    </g>
    <g class="head-tilt">${look(c, 48, 38, 4.6)}${look(c, 72, 38, 4.6)}${L("M52 68 Q60 76 68 68", eyeInk(c), 2.2)}</g>`; },

  // Lobster — seen from above: crusher and cutter claws raised, whip antennae, jointed tail ending in a fan
  lobster: (c) => { const legs = L("M46 58 L31 62 L25 72 M46 64 L32 71 L28 82 M48 69 L38 79 L36 90", c.line, 4) + L("M46 58 L31 62 L25 72 M46 64 L32 71 L28 82 M48 69 L38 79 L36 90", c.shade, 1.6);
    const claw = (fat) => `<g class="tail-wag">${tube("M47 50 C36 54 24 50 24 38", c.body, c.line, 6)}
      ${P(fat ? "M17 41 C7 32 8 15 22 7 C26 13 25 19 24 25 C28 20 33 18 38 20 C40 32 34 43 25 45 C22 45 19 43 17 41Z" : "M18 41 C10 30 12 15 23 7 C26 13 25 21 25 27 C28 22 31 19 35 19 C36 30 32 41 25 44Z", c.body, c.line)}${L("M24 26 L22 32", c.line, 2)}</g>`;
    return `
    ${L("M55 42 C52 28 48 16 42 9 M65 42 C68 28 72 16 78 9", c.line, 2.2)}
    ${legs}${mirror(legs)}
    <g class="tail-wag">${P("M55 96 C45 94 37 99 36 107 C44 111 52 108 58 100Z", c.shade, c.line)}${P("M65 96 C75 94 83 99 84 107 C76 111 68 108 62 100Z", c.shade, c.line)}${P("M54 95 C50 103 53 112 60 112 C67 112 70 103 66 95Z", c.body, c.line)}</g>
    ${P("M50 88 C49 96 53 100 60 100 C67 100 71 96 70 88Z", c.body, c.line)}${P("M47 80 C45 89 51 93 60 93 C69 93 75 89 73 80Z", c.body, c.line)}${P("M45 70 C42 81 49 86 60 86 C71 86 78 81 75 70Z", c.body, c.line)}
    ${claw(1)}${mirror(claw(0))}
    <g class="breathe">
      ${P("M60 34 C64 38 67 40 71 43 C79 50 80 66 75 74 C71 79 49 79 45 74 C40 66 41 50 49 43 C53 40 56 38 60 34Z", c.body, c.line)}
      ${F("M48 68 C54 74 66 74 72 68 C70 78 50 78 48 68Z", c.shade, 0.7)}${L("M60 62 L60 74", c.line, 1.4, 0.5)}
    </g>
    <g class="head-tilt">${look(c, 51, 48, 4)}${look(c, 69, 48, 4)}${L("M55 58 Q60 63 65 58", eyeInk(c), 2)}</g>`; },

  // Starfish — five plump round-tipped arms, bead rows down each arm, a cheerful face in the middle
  starfish: (c) => { const E = eyeInk(c), at = (deg, r) => { const a = deg * Math.PI / 180; return [+(60 + r * Math.cos(a)).toFixed(1), +(63 + r * Math.sin(a)).toFixed(1)]; };
    const arms = [0, 1, 2, 3, 4].map((i) => -90 + i * 72);
    const d = "M" + arms.map((a) => `${at(a, 43).join(" ")} L${at(a + 36, 21).join(" ")}`).join(" L") + "Z";
    const p = (w, s) => `<path d="${d}" fill="${s}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round"/>`;
    return `
    <g class="breathe">${p(17, c.line)}${p(12, c.body)}
      ${F("M60 45 L69 57 L80 63 L71 72 L68 86 L60 79 L52 86 L49 72 L40 63 L51 57Z", tint(c.body, 0.25))}
      ${dots(arms.flatMap((a) => [[...at(a, 43), 1.8], [...at(a, 36), 2.2], [...at(a, 28), 2.6]]), c.shade)}
      ${dots(arms.flatMap((a) => [[...at(a - 14, 33), 1.3], [...at(a + 14, 33), 1.3]]), tint(c.body, 0.6))}
    </g>
    <g class="head-tilt">${look(c, 51, 60, 4.6)}${look(c, 69, 60, 4.6)}${L("M54 70 Q60 77 66 70", E, 2.2)}</g>`; },

  // Harbor Seal — resting "banana": round head and hind flippers both held up, dappled coat, short whiskered muzzle
  seal: (c) => { const E = INK; return `
    <g class="tail-wag">${P("M17 74 C6 64 5 48 11 37 C18 41 21 47 22 53 C26 45 33 41 41 42 C41 55 35 67 27 75Z", c.shade, c.line)}${L("M13 46 L18 60 M34 49 L27 61", c.line, 1.4, 0.6)}</g>
    <g class="breathe">
      ${F("M25 62 C32 76 48 74 58 65 C65 58 64 48 67 38 C73 20 105 19 111 41 C114 54 109 64 106 74 C101 94 80 106 56 104 C34 102 19 88 15 68Z", c.body)}
      ${F("M106 74 C101 94 80 106 56 104 C34 102 19 88 15 68 C30 90 60 96 78 84 C88 78 96 72 107 71Z", tint(c.body, 0.8))}
      ${dots([[40, 80, 3.4, 2.4], [52, 78, 2.6, 2], [62, 70, 3, 2.2], [70, 80, 2.4, 1.8], [70, 58, 2.4, 1.8], [30, 78, 2.4, 1.8], [48, 87, 2.4, 1.8], [62, 87, 2, 1.5], [76, 28, 2, 1.5], [86, 25, 2.4, 1.6], [96, 27, 1.8, 1.3], [72, 68, 1.8]], c.shade)}
      ${P("M25 62 C32 76 48 74 58 65 C65 58 64 48 67 38 C73 20 105 19 111 41 C114 54 109 64 106 74 C101 94 80 106 56 104 C34 102 19 88 15 68Z", "none", c.line)}
      ${P("M92 74 C90 88 80 98 66 99 C66 88 72 77 80 71Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">
      ${ceye(80, 42, 4.8)}${ceye(101, 42, 4.8)}
      ${F("M91 47 C84 45 79 51 82 56 C85 60 89 59 91 57 C93 59 97 60 100 56 C103 51 98 45 91 47Z", "#fff", 0.9)}
      ${F("M86.5 47 C88 44.5 94 44.5 95.5 47 C95 50 92 51 91 51.5 C90 51 87 50 86.5 47Z", INK)}${smile(91, 51, 3, E)}
      ${L("M82 53 L72 51 M82 56 L73 58 M100 53 L110 51 M100 56 L109 58", c.line, 1.2)}
    </g>`; },

  // Walrus — a sitting bull from the front: slab of a body, neck folds, bristly moustache pads, two long ivory tusks
  walrus: (c) => { const E = eyeInk(c), IV = "#f6ecd2";
    const flip = `<g class="tail-wag">${P("M34 80 C20 84 10 94 9 105 C21 111 36 108 44 98Z", c.shade, c.line)}${L("M16 105 L22 97 M25 107 L29 99", c.line, 1.4, 0.6)}</g>`;
    const tusk = P("M46 58 C45 72 47 84 52 92 C56 86 57 72 56 58Z", IV, c.line, 2);
    return `
    <g class="breathe">
      ${P("M60 11 C76 11 86 21 88 35 C101 48 108 72 104 92 C101 105 84 108 60 108 C36 108 19 105 16 92 C12 72 19 48 32 35 C34 21 44 11 60 11Z", c.body, c.line)}
      ${F("M60 62 C80 62 88 76 86 92 C84 102 74 106 60 106 C46 106 36 102 34 92 C32 76 40 62 60 62Z", tint(c.body, 0.45))}
      ${L("M28 52 C32 60 38 66 44 68 M92 52 C88 60 82 66 76 68 M23 66 C26 73 30 77 34 79 M97 66 C94 73 90 77 86 79", c.shade, 2)}
    </g>${flip}${mirror(flip)}
    <g class="head-tilt">
      ${look(c, 45, 31, 3.8)}${look(c, 75, 31, 3.8)}${L("M40 24 q5 -3 9 0 M71 24 q5 -3 9 0", c.line, 1.8, 0.7)}
      ${tusk}${mirror(tusk)}${P("M53 60 C55 66 65 66 67 60Z", c.shade, c.line, 1.8)}
      ${P("M60 42 C52 35 36 39 34 51 C33 62 48 67 60 58 C72 67 87 62 86 51 C84 39 68 35 60 42Z", tint(c.body, 0.35), c.line, 2.2)}
      ${F("M53 40 C55 35.5 65 35.5 67 40 C66 44 62 46 60 47 C58 46 54 44 53 40Z", INK)}
      ${dots([[43, 48, 1.2], [49, 47, 1.2], [42, 54, 1.2], [48, 53, 1.2], [53, 53, 1.2], [77, 48, 1.2], [71, 47, 1.2], [78, 54, 1.2], [72, 53, 1.2], [67, 53, 1.2]], INK)}
      ${L("M37 56 L26 60 M39 60 L30 67 M83 56 L94 60 M81 60 L90 67", c.line, 1.4)}
    </g>`; },

  // Stingray — seen from above: one wide soft-cornered disc with a rippled rim, eyes on top, whip tail with a barb
  stingray: (c) => { const E = eyeInk(c); return `
    <g class="tail-wag">${tube("M60 80 C58 96 66 108 82 106 C92 104 98 98 104 96", c.shade, c.line, 3.6)}${P("M76 104 L88 94 L84 105Z", tint(c.body, 0.6), c.line, 1.6)}</g>
    ${P("M44 80 C40 90 44 98 52 98 C57 96 59 90 59 84Z", c.shade, c.line)}${P("M76 80 C80 90 76 98 68 98 C63 96 61 90 61 84Z", c.shade, c.line)}
    <g class="breathe">
      ${P("M60 15 C67 15 71 20 78 24 C94 32 108 42 112 54 C108 66 98 72 90 78 C82 86 72 90 60 90 C48 90 38 86 30 78 C22 72 12 66 8 54 C12 42 26 32 42 24 C49 20 53 15 60 15Z", c.body, c.line)}
      ${L("M16 55 C22 64 32 69 38 76 C44 82 52 84 60 84 C68 84 76 82 82 76 C88 69 98 64 104 55", c.shade, 2.2)}
      ${dots([[30, 48, 3], [90, 48, 3], [40, 62, 3.4], [80, 62, 3.4], [22, 54, 2], [98, 54, 2], [50, 72, 2.4], [70, 72, 2.4], [60, 62, 2.6], [36, 39, 2], [84, 39, 2]], c.shade)}
    </g>
    <g class="head-tilt">${look(c, 48, 35, 5)}${look(c, 72, 35, 5)}${L("M54 45 Q60 51 66 45", E, 2)}</g>`; },

  // Anglerfish — a round deep-sea fish that is mostly jaw: needle teeth, jutting chin, glowing lure on a rod
  anglerfish: (c) => `
    <g class="tail-wag">${P("M30 58 C22 46 14 44 9 48 C12 54 10 58 12 63 C10 69 11 74 9 80 C17 83 26 78 32 68Z", c.shade, c.line)}${L("M14 54 L25 61 M14 63 L25 64 M14 74 L26 67", c.line, 1.4, 0.6)}</g>
    ${P("M38 42 C36 32 42 26 50 26 C52 32 56 34 62 36Z", c.shade, c.line)}${P("M40 84 C36 94 42 100 50 100 C52 94 58 92 62 90Z", c.shade, c.line)}
    ${L("M68 34 C66 18 82 6 96 17", c.line, 3)}
    <circle cx="98" cy="22" r="11" fill="#ffe27a" opacity=".3"/><circle cx="98" cy="22" r="6" fill="#ffd54a" stroke="${c.line}" stroke-width="1.8"/><circle cx="96" cy="20" r="1.8" fill="#fff"/>
    <g class="breathe">
      ${swimmer(c, "26 58", "C32 40 50 31 70 33 C88 35 100 44 105 52", "105 52", "C102 60 103 66 111 72 C110 88 90 98 68 97 C46 96 30 84 26 68", "C46 84 66 88 82 88 C96 86 106 80 111 72",
        dots([[42, 52, 2.4], [52, 45, 2], [38, 64, 2], [50, 62, 2.4], [58, 54, 1.8], [48, 74, 1.8]], c.shade), tint(c.body, 0.35))}
      ${P("M58 66 C48 62 40 68 42 78 C50 82 58 78 61 72Z", c.shade, c.line, 2)}
    </g>
    <g class="head-tilt">
      ${P("M105 52 C92 54 78 58 68 68 C74 82 94 88 111 72 C103 66 102 60 105 52Z", INK, c.line, 2)}
      ${teeth(71, 65, 104, 52.5, 6, 9, c.line)}${teeth(74, 75.5, 108, 74, 6, -8, c.line)}
      ${look(c, 82, 45, 5)}
    </g>`,

  // Narwhal — stout mottled body, round melon, no dorsal fin, raised flukes and one long spiralled ivory tusk
  narwhal: (c) => { const twist = Array.from({ length: 7 }, (_, i) => `M${(89.5 + i * 3).toFixed(1)} ${(45.5 - i * 4.7).toFixed(1)} l${(5.6 - i * 0.6).toFixed(1)} ${(3.4 - i * 0.3).toFixed(1)}`).join(" "); return `
    ${P("M86 50 L113 8 L95 56Z", "#f6ecd2", c.line, 2)}${L(twist, c.line, 1.3, 0.8)}
    ${fluke(c, 21, 47, 30, 45)}
    <g class="breathe">
      ${swimmer(c, "30 45", "C33 57 38 55 50 48 C68 38 94 42 100 60", "100 60", "C103 80 86 95 62 96 C36 96 21 78 21 47", "C26 76 48 82 66 80 C82 78 94 74 100 66",
        dots([[44, 60, 3.4, 2.4], [54, 53, 2.6, 2], [62, 60, 3, 2.2], [70, 50, 2.6, 2], [36, 66, 2.6, 2], [52, 69, 2.4, 1.8], [28, 62, 2, 1.6], [76, 57, 2, 1.6], [64, 70, 2, 1.6]], c.shade))}
      ${P("M70 78 C70 90 61 100 49 101 C47 91 51 81 59 75Z", c.shade, c.line)}
    </g>
    <g class="head-tilt">${look(c, 86, 60, 4)}${L("M100 67 Q94 72 87 70", c.line, 1.8)}</g>`; },
};

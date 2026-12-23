// pets-art/rodents.js — hand-drawn SVG art for RODENTS & SMALL MAMMALS (NADO Pets), one drawing per species.
// Contract: inner markup of <svg viewBox="0 0 120 120">, all paint within x,y 6..114. The coat comes from `c`: c.body (fill),
// c.shade (accent), c.line (outline); only noses, teeth, mask and true white or black markings are fixed. Animate: torso
// <g class="breathe">, head <g class="head-tilt">, tails and gliding skins <g class="tail-wag">. Gliders set float:true.
import { ceye, tint, deepen, belly, lum, INK, tube } from "../pets-draw.js";

const PINK = "#f0a6ac", PINK_LINE = "#a85f6a";
const PALE = "#fbf6ee";   // true white markings (a highlight, never the coat)
const r1 = (v) => +v.toFixed(1);
// a symmetric outline about x=0: starts at (0,top), each [x1,y1,x2,y2,x,y] is one curve down the right side, mirrored back up
const sym = (top, ...s) => {
  let d = `M0 ${top}` + s.map((p) => "C" + p.join(" ")).join("");
  for (let i = s.length - 1; i >= 0; i--) { const [a, b, e, f] = s[i], [x, y] = i ? s[i - 1].slice(4) : [0, top]; d += `C${-e} ${f} ${-a} ${b} ${-x} ${y}`; }
  return d + "Z"; };
const shape = (c, d, fill = c.body, w = 2.4) => `<path d="${d}" fill="${fill}" stroke="${c.line}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const paint = (d, fill, o = 1) => `<path d="${d}" fill="${fill}"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const line = (d, col, w = 2, o = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>`;
const at = (x, y, inner, s = 1) => `<g transform="translate(${x} ${y})${s === 1 ? "" : ` scale(${s})`}">${inner}</g>`;
const twin = (inner) => inner + `<g transform="scale(-1 1)">${inner}</g>`;
// an eye that stays readable on every coat: dark coats get a pale ring behind it
const peep = (c, x, y, r = 3.4) => (lum(c.body) < 0.36 ? `<ellipse cx="${x}" cy="${y}" rx="${r1(r + 1.3)}" ry="${r1(r * 1.15 + 1.3)}" fill="${tint(c.body, 0.75)}"/>` : "") + ceye(x, y, r);
// a nose with a glint and the mouth under it
const muzzle = (x, y, w = 4, m = 3.6) => `<path d="M${r1(x - w)} ${r1(y - w * 0.5)}Q${x} ${r1(y - w * 1.1)} ${r1(x + w)} ${r1(y - w * 0.5)}Q${r1(x + w * 0.7)} ${r1(y + w * 0.7)} ${x} ${r1(y + w * 0.8)}Q${r1(x - w * 0.7)} ${r1(y + w * 0.7)} ${r1(x - w)} ${r1(y - w * 0.5)}Z" fill="${INK}"/><ellipse cx="${r1(x - w * 0.3)}" cy="${r1(y - w * 0.4)}" rx="${r1(w * 0.3)}" ry="${r1(w * 0.18)}" fill="#fff" opacity=".6"/>` + (m ? line(`M${x} ${r1(y + w * 0.8)}v${r1(m * 0.5)}q${r1(-m * 0.3)} ${m} ${r1(-m * 1.5)} ${r1(m * 0.6)}M${x} ${r1(y + w * 0.8 + m * 0.5)}q${r1(m * 0.3)} ${m} ${r1(m * 1.5)} ${r1(m * 0.6)}`, INK, 1.5) : "");
// fanned whiskers on both sides of a muzzle centred on x=0 (frontal heads), and to one side from a point (profiles)
const whisk = (c, x, y, l = 13) => twin(line(`M${x} ${y}Q${x + l / 2} ${r1(y - 2)} ${x + l} ${r1(y - 2)}M${x} ${y + 3}Q${x + l / 2} ${y + 3} ${x + l} ${r1(y + 5)}`, tint(c.line, 0.4), 1.1));
const whiskL = (c, x, y, l = 11) => line(`M${x} ${y}L${x - l} ${y - 3}M${x} ${y + 2.4}L${x - l} ${y + 3}M${x + 1} ${y + 4.8}L${x - l + 2} ${y + 9}`, tint(c.line, 0.4), 1.1);
// a pair of front teeth hanging from a mouth
const teeth = (x, y, w = 3.4, h = 6, col = "#fffdf4") => `<path d="M${r1(x - w)} ${y}H${r1(x + w)}V${r1(y + h - 1.5)}Q${r1(x + w / 2)} ${r1(y + h + 0.6)} ${x} ${r1(y + h - 1)}Q${r1(x - w / 2)} ${r1(y + h + 0.6)} ${r1(x - w)} ${r1(y + h - 1.5)}ZM${x} ${y}V${r1(y + h - 1)}" fill="${col}" stroke="${INK}" stroke-width="1.1" stroke-linejoin="round"/>`;

export const ART_RODENTS = {
  // ── Ferret — mid war-dance: back humped high, dark legs and tail, pale face with a bandit mask across the eyes
  ferret: (c) => { const D = deepen(c.shade, 0.3), F = deepen(D, 0.25); return `
    <g class="tail-wag">${shape(c, "M92 74C102 70 106 58 107 44Q108 36 112 40C116 54 114 80 99 90Z", D)}${line("M110 50Q109 66 100 78", tint(D, 0.25), 1.8)}</g>
    <g class="breathe">${shape(c, "M54 86L55 99L52 104Q51 108 55 108H64Q66 105 65 100L68 88ZM80 86L79 99L76 104Q75 108 79 108H88Q90 105 89 100L92 88Z", F)}
      ${shape(c, "M24 72C24 58 34 52 46 54C56 56 60 42 76 42C94 42 105 56 104 74C104 82 102 88 101 93L101 103Q102 108 98 108H87Q84 105 87 101L88 94C78 90 66 92 54 94L53 103Q54 108 50 108H39Q36 105 39 101L40 95C29 92 24 84 24 72Z")}
      ${paint("M41 92Q47 96 52.6 94L51.8 103Q52 106.8 49 106.8H40Q38 105 40.2 101ZM89 90Q95 94 99.8 91L99.8 103Q100.4 106.8 97 106.8H88Q86.4 105 88.4 101Z", D)}${paint("M52 90C64 84 78 86 88 91C78 89 66 90.6 54 92.8Z", belly(c))}
      ${line("M62 53Q68 47 76 47M82 48Q92 51 97 60M66 61l5-3M77 56l6 1M88 63l4 4", c.shade, 2.4)}${line("M84 70C92 70 97 78 94 87", c.line, 2)}${line("M43 105v2M47 105v2M91 105v2M95 105v2", tint(D, 0.4), 1.4)}</g>
    <g class="head-tilt">${at(34, 60, shape(c, sym(-20, [6, -20, 12, -19, 16, -15], [19, -23, 30, -19, 27, -8], [26, -5, 25, -4, 23, -3], [27, 6, 20, 13, 13, 18], [9, 23, 4, 24, 0, 24]), belly(c)) + twin(paint("M19 -13C21 -17 26 -14 25 -9C24 -6.6 23 -6 22 -5.8Z", PINK)) + paint(sym(-18.8, [6, -18.8, 11, -18, 15, -13], [10, -9, 4, -8, 0, -6]), c.body)
      + twin(paint("M0 -3C6 -10 18 -10 23 -2C22 6 15 9 10 6C6 3 3 5 0 5Z", deepen(c.line, 0.45)) + `<ellipse cx="11" cy="-1" rx="5.4" ry="5.8" fill="${PALE}"/>`) + ceye(-11, -1, 4) + ceye(11, -1, 4) + whisk(c, 9, 13, 14) + paint("M-4 8.4Q0 6.4 4 8.4Q3.4 13 0 13.8Q-3.4 13 -4 8.4Z", PINK_LINE) + line("M0 13.8Q-1 18 -5.6 16.4M0 13.8Q1 18 5.6 16.4", INK, 1.5))}</g>`; },

  // ── Weasel — standing tall and thread-thin to look around, brown above with a clean pale front, short plain tail
  weasel: (c) => `
    <g class="tail-wag">${tube("M70 100C82 104 92 100 98 90", c.shade, c.line, 6.4)}</g>
    <g class="breathe">${at(56, 0, shape(c, sym(34, [12, 34, 15, 44, 15, 56], [15, 74, 23, 84, 22, 98], [21, 106, 14, 108, 0, 108])) + paint(sym(40, [8, 44, 10, 56, 10, 68], [10, 84, 14, 92, 12, 102], [10, 106, 4, 106.6, 0, 106.6]), belly(c))
      + twin(shape(c, "M5 104C10 100 24 100 26 105C26 110 10 109.6 5 108.6Q3 106.6 5 104Z") + shape(c, "M15 54C20 62 18 72 10 76C6 78 4 74 7 71C10 69 11 66 11 62")) + line("M-19 80Q-16 86 -18 94M19 80Q16 86 18 94", c.shade, 2.2))}</g>
    <g class="head-tilt">${at(56, 28, shape(c, sym(-18, [7, -18, 11, -16, 14, -12], [18, -17, 24, -13, 22, -6], [21, -3, 20, -2, 19, -1], [20, 6, 14, 10, 10, 15], [7, 20, 3, 21, 0, 21])) + twin(paint("M16.6 -10.6C19 -12.6 21.6 -10.6 20.6 -7C20 -5.4 19 -4.8 18 -4.6Z", PINK)) + paint(sym(9, [6, 8, 12, 6, 16.6, 5], [15, 9, 11, 11, 9, 14.4], [6, 19, 3, 19.6, 0, 19.6]), belly(c))
      + peep(c, -8.6, -2, 3.3) + peep(c, 8.6, -2, 3.3) + whisk(c, 8, 9, 14) + muzzle(0, 8, 3.6, 3.4))}</g>`,

  // ── Stoat — caught mid-step with its head up: long thin body, white bib and belly, the black-tipped tail that marks it
  stoat: (c) => `
    <g class="tail-wag">${tube("M94 76C108 76 110 60 104 44", c.body, c.line, 7)}${shape(c, "M100 47C95 36 98 22 106 12C113 22 115 36 109 46Q104 50 100 47Z", INK, 2)}${line("M104 40Q103 30 106 22", "#5b626d", 1.6)}</g>
    <g class="breathe">${shape(c, "M49 78C46 88 40 92 33 95L25 97Q21 101 26 103H35C46 101 56 94 60 82ZM80 84C82 90 84 94 82 99L76 102Q73 107 78 108H88Q92 107 92 102C94 94 92 88 88 82Z", c.shade)}
      ${shape(c, "M22 44C22 58 28 66 31 76C34 84 38 90 38 99L33 103Q31 108 36 108H47Q51 107 50 101L51 88C58 84 66 85 72 89C78 93 84 92 90 98L95 103Q94 108 99 108H106Q111 107 109 102C104 96 100 92 100 86C104 72 98 58 82 57C70 56 62 62 54 58C48 55 50 48 50 38Z")}
      ${paint("M24.4 50C30 52 36 52 38 58C41 68 46 78 52 82C60 80 68 82 74 87C66 84.6 58 84.4 50 87.4C46 92 42 92 39.6 92C38 82 33 76 31 70C27 62 24 58 24.4 50Z", PALE)}${line("M84 70C94 72 98 80 94 90", c.line, 2.1)}${line("M66 65l6-1M78 63l6 .6M72 72l5-.6M60 68l5 0", c.shade, 2)}${line("M37 105v2M41 105v2M100 105v2M104 105v2", c.line, 1.4)}</g>
    <g class="head-tilt">${shape(c, "M46 20C44 10 54 6 58 12C61 18 57 26 51 28")}${paint("M49.4 19C48.6 13 53.6 11 55.6 14.4C56.6 18 54.6 22 52 23.4Z", PINK)}${shape(c, "M10 34C16 27 22 18 34 16C48 14 57 24 55 35C53 47 42 51 30 50C22 49 15 46 11 42Q7 38 10 34Z")}
      ${shape(c, "M38 18C36 9 45 5 50 10C53 16 50 23 45 26")}${paint("M41 17.6C40.6 12 45 10 47.4 13C48.4 17 46.6 20 44 21.6Z", PINK)}${paint("M10.6 39.4C18 38 26 38 32 40C40 42 46 43 50 44.6C44 49.6 37 49.4 30 48.8C22 48 15 45 10.6 39.4Z", PALE)}
      ${whiskL(c, 22, 38, 12)}${peep(c, 32, 30, 4.4)}${line("M27.6 23.4Q32 21 36.6 23", c.line, 2)}<ellipse cx="11.4" cy="35.6" rx="3.3" ry="2.7" fill="${INK}"/><circle cx="10.6" cy="34.8" r=".8" fill="#fff"/>${line("M12.6 40Q18 43.6 25 41", INK, 1.6)}</g>`,

  // ── Chinchilla — a dense ball of fluff in side view: huge thin ears, long whiskers, tiny hands at its mouth, a brush of a tail curled up
  chinchilla: (c) => `
    <g class="tail-wag">${shape(c, "M86 98C98 94 96 78 91 66C87 52 90 38 101 34C104 31 108 34 107 37C112 38 113 43 111 46C115 50 115 55 112 58C115 63 114 69 111 71C113 77 111 83 107 84C107 91 103 96 99 96C97 102 93 105 88 104Z", c.shade)}${line("M101 42Q96 54 101 66M106 52Q103 62 105 74M100 74Q102 82 98 90", tint(c.shade, 0.35), 2)}</g>
    <g class="breathe">${shape(c, "M34 52C48 36 74 36 88 52L94 55L92 60C99 70 101 82 98 92L100 97L94 98C90 106 82 108 72 108H42C30 106 22 96 23 84L19 82L23 76C22 66 26 58 34 52Z")}
      ${paint("M24.6 78C30 86 36 88 44 88C50 96 56 104 66 106.6H42C31 105 24 96 24.6 78Z", belly(c))}${line("M92 104C97 88 84 76 72 82C62 88 62 98 67 104", c.line, 2.2)}${line("M66 50q4-3 7-1M78 54q4-1 6 2M70 62q4-3 7-1M83 66q4-1 6 2M62 72q4-2 6 0", c.shade, 2.4)}
      ${shape({ line: PINK_LINE }, "M58 106C62 100 80 100 83 104C83 109 78 110 60 109.6Q56 109 58 106Z", PINK, 1.8)}</g>
    <g class="head-tilt">${shape(c, "M54 32C48 18 56 8 67 10C79 13 80 30 68 38Z", c.shade)}${shape(c, "M12 58C13 48 22 35 38 32C54 30 67 40 67 55C67 72 54 82 40 81C32 82 25 80 21 74C14 72 9 66 12 58Z")}${paint("M13 62C20 58 30 60 34 66C38 74 34 80 30 79.4C26 79 23 77 21.6 73C16 71 12 67 13 62Z", belly(c))}
      ${shape(c, "M37 39C22 30 22 10 38 6.6C56 4 64 22 55 38Q46 44 37 39Z")}${paint("M40 35C29 27 30 14 40 11.6C52 11 57 24 51 34.6Q46 38 40 35Z", tint(PINK, 0.1))}${line("M45 34Q43 24 41 17M48 33Q49 25 47 18", PINK_LINE, 1.2, 0.5)}
      ${line("M24 66Q14 68 6 76M25 68Q17 74 12 84M26 69Q22 78 22 88M23 63Q13 61 6 62", tint(c.line, 0.4), 1.1)}${peep(c, 33, 54, 5.4)}${line("M27.6 45.6Q32 42.6 37 44.4", c.line, 2)}${paint("M9.6 58.6Q13 55 16.4 57.4Q16 62 12.4 63Q9 62 9.6 58.6Z", PINK_LINE)}${line("M12.6 63Q13.4 68 20 67.6", INK, 1.6)}<ellipse cx="40" cy="66" rx="4.6" ry="3" fill="${PINK}" opacity=".6"/></g>
    <g class="breathe">${shape(c, "M46 82C44 90 36 92 28 88C24 86 25 81 29 81C34 82 37 80 38 77")}${line("M27.6 83.6l-3-1M28.4 86.8l-3 1", PINK_LINE, 1.8)}</g>`,

  // ── Capybara — barrel body on short legs with no tail, deep blunt square muzzle, tiny ears set far back, sleepy eye
  capybara: (c) => `
    <g class="breathe">${shape(c, "M54 88L55 104Q55 108 51 108H42Q39 105 44 102V88ZM92 84V104Q92 108 88 108H79Q76 105 81 102V84Z", deepen(c.body, 0.24))}
      ${shape(c, "M44 44C62 38 88 40 100 52C110 62 112 80 106 92L106 104Q106 108 102 108H92Q89 105 94 102L92 95C82 98 64 99 48 96L47 104Q47 108 43 108H33Q30 105 35 102L34 90C28 80 28 54 44 44Z")}
      ${paint("M48 90C62 95 82 94 92 88C90 96 64 98.6 48 94.6Z", c.shade)}${line("M98 66C104 74 102 86 95 92M60 52l6 2M72 50l6 2M84 54l6 3M66 62l6 2M80 63l6 2M56 72l6 2M74 74l6 2", c.shade, 2.2)}${line("M36 106v1M40 106v1M95 106v1M99 106v1", c.line, 1.6)}</g>
    <g class="head-tilt">${shape(c, "M46 30C44 22 50 17 56 20C60 24 58 31 54 34")}${paint("M49 29C48 25 51 22 54 23.6C56 26 54.6 29 52.4 31Z", c.shade)}
      ${shape(c, "M12 44C14 34 24 30 34 28C46 25 58 29 60 42C62 56 58 68 48 74C40 79 32 77 26 74C18 75 11 72 10 64Q9 52 12 44Z")}${paint("M13 46C17 40 24 40 26 48C28 58 27 68 25 72.6C17 73.6 12 70 11.4 64Q10.6 54 13 46Z", c.shade)}
      <ellipse cx="15" cy="45.6" rx="2" ry="2.8" fill="${INK}"/><ellipse cx="22" cy="44.8" rx="1.8" ry="2.6" fill="${INK}"/>${line("M13 65Q20 68 27 64Q31 62 33 58", INK, 1.7)}${line("M17 54h.1M22 53h.1M18 59h.1M23 58h.1", c.line, 1.8)}
      ${peep(c, 41, 40, 3.7)}<path d="M35.4 38.6Q41 32.6 46.6 38Q41 37 35.4 38.6Z" fill="${c.body}"/>${line("M35.6 38.8Q41 35.4 46.4 38.4", c.line, 2)}</g>`,

  // ── Gerbil — up on long hind feet with its hands to its chest, sand-dune slim, furred tail longer than the body with a dark tuft
  gerbil: (c) => `
    <g class="tail-wag">${tube("M66 100C86 108 104 98 102 76C101 62 94 52 97 38", c.body, c.line, 4.6)}${shape(c, "M93 42C90 32 94 20 102 13C108 22 107 34 100 43Q96 45 93 42Z", deepen(c.shade, 0.35), 2)}</g>
    <g class="breathe">${at(50, 0, shape(c, sym(48, [12, 48, 17, 58, 20, 70], [26, 84, 26, 104, 12, 106], [8, 107, 4, 107, 0, 107])) + paint(sym(58, [10, 60, 14, 74, 15, 86], [15, 98, 8, 104, 0, 104]), PALE)
      + twin(shape(c, "M8 101C16 98 34 100 36 105C35 110 14 109.4 8 108.6Q4 105 8 101Z") + line("M26 104.6l5 1M27 107l4 0", c.line, 1.2) + shape(c, "M17 62C19 70 14 76 7 77C3 77 3 73 6 72C9 71 10 69 10 66") + line("M21 80Q14 84 15 94", c.line, 2)))}</g>
    <g class="head-tilt">${at(50, 38, twin(shape(c, "M10 -14C11 -25 22 -29 27 -22C30 -14 24 -7 18 -5Z") + paint("M14 -13.6C15 -21 21.6 -24 24.6 -19.6C26 -14 22 -9.6 18 -8.6Z", PINK))
      + shape(c, sym(-17, [10, -17, 18, -11, 21, -1], [23, 9, 13, 14, 8, 18], [5, 21, 3, 21.6, 0, 21.6])) + paint(sym(7, [7, 7, 13, 8, 17.4, 7.6], [13, 13, 9, 15, 7, 17], [4, 20, 2, 20.2, 0, 20.2]), PALE) + twin(paint("M7 -7.4Q12 -10.4 17 -6Q12 -7 7 -7.4Z", PALE)) + whisk(c, 8, 9, 15)
      + peep(c, -11, -1, 4.6) + peep(c, 11, -1, 4.6) + `<path d="M-3 9Q0 7.4 3 9Q2.4 12.4 0 12.8Q-2.4 12.4 -3 9Z" fill="${PINK_LINE}"/>` + line("M0 12.8v1.4Q-1.2 17 -4 15.6M0 14.2Q1.2 17 4 15.6", INK, 1.4))}</g>`,

  // ── Rat — crouched in profile, rounded back, long pointed whiskery face, round ear and a long bare ringed tail curling behind
  rat: (c) => `
    <g class="tail-wag">${tube("M90 98C108 102 114 86 106 74C98 62 88 56 96 42C99 36 104 34 107 30", PINK, PINK_LINE, 4.8)}${line("M101 97.6l1 3.4M107.6 91l3.4 1.6M107.6 80l3.6 -2M101 69.6l3 -2.6M94 60l3.4 -2M93.6 49.6l3.6 1M98.6 39.6l2.6 2", PINK_LINE, 1.2)}</g>
    <g class="breathe">${shape(c, "M40 56C54 44 80 46 92 64C102 80 102 98 94 105C90 108 60 108 46 106C34 102 28 72 40 56Z")}${paint("M36 78C38 90 44 100 54 102C64 103 60 105.6 48 105C40 102 34 90 36 78Z", belly(c))}${line("M92 98C92 82 78 76 68 84C62 90 64 98 70 102", c.line, 2.2)}
      ${shape({ line: PINK_LINE }, "M62 103C68 100 80 100 82 104C81 109 66 109 60 108Q58 105 62 103Z", PINK, 1.9)}${shape(c, "M46 74C46 86 42 92 34 95C30 98 34 101 38 100C48 98 56 92 57 80")}${shape({ line: PINK_LINE }, "M36 94C30 94 25 98 27 101C30 103 38 102 41 99Z", PINK, 1.8)}</g>
    <g class="head-tilt">${shape(c, "M52 40C52 30 64 28 67 36C68 44 62 49 57 50")}${shape(c, "M9 70C14 62 22 48 36 43C50 38 62 46 62 60C62 74 50 81 38 80C28 80 16 78 11 75Q7 73 9 70Z")}
      <circle cx="49" cy="40" r="11" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/><circle cx="49" cy="41" r="7" fill="${PINK}"/>${paint("M12 72C22 70 32 70 42 74C48 76 50 77 48 77.6C40 80 24 78.6 12 74.4Z", belly(c))}
      ${line("M22 70L10 62M22 72L7 71M23 74L10 83M24 75.6L16 88", tint(c.line, 0.4), 1.1)}${peep(c, 33, 57, 4)}<ellipse cx="10.6" cy="70.6" rx="3" ry="2.6" fill="${PINK_LINE}"/>${line("M14 75.4Q20 78 26 75", INK, 1.5)}</g>`,

  // ── Prairie Dog — sentry pose bolt upright on a bare earth ring, mouth open in a bark, small flat ears, short black-tipped tail
  prairiedog: (c) => `
    ${shape({ line: "#4a3220" }, "M10 111C14 102 26 97 40 98H78C92 97 106 102 110 111Z", "#8a6440")}<ellipse cx="60" cy="102" rx="30" ry="4.6" fill="#3a2616"/>
    <g class="tail-wag">${tube("M74 94C84 96 92 92 96 84", c.body, c.line, 7)}${line("M93.6 88.6L97 82.6", INK, 7.4)}</g>
    <g class="breathe">${at(58, 0, shape(c, sym(36, [16, 36, 20, 46, 20, 58], [21, 72, 27, 80, 26, 92], [24, 102, 14, 104, 0, 104])) + paint(sym(48, [10, 50, 14, 62, 15, 74], [16, 90, 10, 101, 0, 101]), belly(c))
      + twin(shape(c, "M4 100C8 95 22 95 24 100C24 105 9 105 4 104Q2 102 4 100Z") + shape(c, "M19 54C24 62 22 74 12 79C7 80 5 76 8 73C12 71 13 67 12 62") + line("M10 78l-2 -3", c.line, 1.3)))}</g>
    <g class="head-tilt">${at(58, 30, twin(shape(c, "M18 -12C24 -17 29 -11 25 -4C23 -1 20 -1 18 -3Z") + paint("M20 -10C23.6 -12 25 -8 22.6 -5Z", c.shade)) + shape(c, sym(-21, [10, -21, 19, -14, 20, -4], [23, 6, 20, 15, 12, 18], [8, 20, 4, 20, 0, 20])) + twin(paint("M12 6C17 5 21 6 20 10C18 15 14 16.6 11 16Z", c.shade, 0.6))
      + paint(sym(1, [7, 1, 11, 6, 11, 11], [11, 17, 5, 18.4, 0, 18.4]), belly(c)) + `<ellipse cx="0" cy="13.6" rx="4" ry="4" fill="#7a2f3a"/>` + teeth(0, 9.8, 2.6, 4.4) + peep(c, -11, -4, 3.7) + peep(c, 11, -4, 3.7) + muzzle(0, 6, 4, 0) + whisk(c, 9, 8, 13) + line("M-14.6 -11Q-11 -13.4 -7 -11.6M14.6 -11Q11 -13.4 7 -11.6", c.shade, 2))}</g>`,

  // ── Groundhog — stout grizzled sitter up to its waist in green, cheeks full, both hands on a clover it is about to eat
  groundhog: (c) => `
    <g class="breathe">${at(60, 0, shape(c, sym(44, [22, 44, 32, 56, 35, 74], [39, 92, 34, 107, 18, 108], [10, 108, 4, 108, 0, 108])) + paint(sym(58, [14, 58, 22, 74, 22, 88], [22, 102, 12, 106, 0, 106]), tint(c.body, 0.45)) + twin(line("M27 62l3 4M30 72l3 4M26 74l2.4 4M31 84l2.6 4M26 88l2 4", tint(c.body, 0.45), 2)))}</g>
    <g>${line("M61 98C60 88 61 80 60 72", "#3f7d3a", 3)}${["M60 77C52 81 44 76 46 69C49 64 57 67 60 74", "M60 77C68 81 76 76 74 69C71 64 63 67 60 74", "M60 75C51 70 51 61 56 59L60 62L64 59C69 61 69 70 60 75"].map((d) => shape({ line: "#2c5c2a" }, d + "Z", "#6cbf5c", 1.6)).join("")}</g>
    <g class="breathe">${at(60, 0, twin(shape(c, "M31 62C36 74 28 86 12 86C4 86 0 82 3 79C8 76 16 78 18 70", c.shade) + line("M4 81.6l3 .6M6 84.6l2.6 -1", c.line, 1.3)))}</g>
    <g class="head-tilt">${at(60, 36, twin(shape(c, "M15 -17C19 -26 31 -22 28 -11C27 -8 25 -7 22 -7Z") + paint("M18.6 -16C21 -21 27 -18.6 25 -12.6Z", c.shade)) + shape(c, sym(-21, [12, -21, 21, -14, 23, -5], [31, 3, 28, 17, 16, 20], [10, 22, 4, 22, 0, 22])) + paint(sym(-19.8, [9, -19.8, 16, -15, 18, -9], [11, -11, 7, -7, 5, -2], [3, 1, 2, 1, 0, 1]), c.shade)
      + twin(paint("M0 6C7 1 18 5 24 10C22 17 10 20.6 0 20.6Z", belly(c))) + teeth(0, 11, 3.4, 6.4) + peep(c, -12, -3, 3.5) + peep(c, 12, -3, 3.5) + muzzle(0, 6, 5.2, 0) + line("M-9 12Q-4 14 0 10.6Q4 14 9 12", INK, 1.5) + whisk(c, 12, 7, 15))}</g>
    ${shape({ line: "#2c5c2a" }, "M8 112C10 104 12 100 10 94C16 98 18 102 20 106C22 98 26 94 30 91C29 98 31 102 34 107C42 101 78 101 86 107C89 101 91 97 90 91C95 95 98 100 100 106C102 101 105 97 110 95C108 101 110 106 112 112Z", "#4f9a48", 2)}`,

  // ── Marmot — sprawled on a sunny alpine boulder in profile, chin on its paw, heavy body, frosted shoulders, bushy tail hanging
  marmot: (c) => `
    ${shape({ line: "#4b5058" }, "M8 112C8 96 16 88 28 87L44 82L80 84L98 80C108 84 113 98 112 112Z", "#848b95")}${line("M24 98L36 95L42 101M70 96L82 93M88 104L98 101M52 107L62 105", "#666d77", 2.2)}${paint("M10 110C12 104 18 103 22 106C26 102 32 105 34 111H10Z", "#6cae5c")}
    <g class="tail-wag">${shape(c, "M88 68C100 62 110 70 111 82C112 92 106 100 100 98C94 92 98 84 92 80Z", c.shade)}${line("M97 72Q105 78 103 90", deepen(c.shade, 0.3), 2)}</g>
    <g class="breathe">${shape(c, "M36 60C44 44 70 40 86 52C98 62 100 78 92 85C86 88 50 88 36 87C28 84 28 72 36 60Z")}${paint("M50 48C44 56 44 68 50 78C42 80 36 76 36 66C38 57 44 50 50 48Z", tint(c.body, 0.5))}${line("M58 51l5 3M68 49l5 3M60 60l5 3M71 58l5 3M81 58l4 4", tint(c.body, 0.5), 2.2)}
      ${line("M92 82C93 68 80 64 72 72C68 77 69 82 72 85", c.line, 2.2)}${shape(c, "M66 84C72 80 86 80 88 85C88 90 72 90 65 89Q63 86 66 84Z", c.shade)}${shape(c, "M46 74C46 82 40 84 26 82C18 81 14 85 17 89C24 93 46 92 54 86")}${line("M20 85.6l-3 1.6M22 88l-2.6 2", c.line, 1.4)}</g>
    <g class="head-tilt">${shape(c, "M42 34C41 25 49 22 54 26C57 31 54 38 50 40")}${paint("M45 33C45 28 50 26.6 52 29C53 32 51.4 35 49 36.6Z", c.shade)}${shape(c, "M11 58C13 48 22 38 35 34C48 31 57 40 57 53C57 66 48 75 36 75C24 76 14 73 11 67Q9 62 11 58Z")}
      ${paint("M12.6 57C16 48 24 41 34 36.6C38 37 38 42 34 45C28 49 25 55 24 60C20 62 14 61 12.6 57Z", c.shade)}${paint("M13 66C16 60 24 58 30 61C38 64 40 72 34 73.6C26 74.6 16 72.6 13 66Z", belly(c))}${teeth(17.6, 68.4, 2.2, 4.6)}${whiskL(c, 22, 62, 12)}${peep(c, 34, 50, 3.6)}<ellipse cx="12.6" cy="58" rx="3.6" ry="3" fill="${INK}"/>${line("M13 63Q15 69 22 68.6Q27 68 30 65.6", INK, 1.6)}</g>`,

  // ── Dormouse — clinging to a hazel branch with a nut, enormous black eyes, rounded body and a thick furry tail draped below
  dormouse: (c) => `
    ${line("M11 92C32 86 70 98 109 89", "#4f3620", 8.4)}${line("M11 91.6C32 85.6 70 97.6 109 88.6", "#8a6238", 4.8)}${shape({ line: "#2c5c2a" }, "M94 90C88 78 94 66 108 64C113 76 108 88 94 90Z", "#6cbf5c", 1.9)}${line("M95 88Q101 78 106 68M99 81l6 -1M98 82l-2 -7", "#2c5c2a", 1.3)}
    <g class="tail-wag">${shape(c, "M64 88C74 84 84 90 84 98C84 108 70 114 54 112C44 111 36 106 38 101C46 104 56 104 64 100C62 96 60 92 64 88Z", c.shade)}${line("M48 107.6Q66 109 76 98", tint(c.shade, 0.3), 2)}</g>
    <g class="breathe">${at(52, 0, shape(c, sym(50, [16, 50, 24, 60, 26, 72], [28, 88, 20, 97, 0, 97])) + paint(sym(62, [11, 62, 17, 72, 17, 81], [16, 91, 8, 94, 0, 94]), belly(c))
      + twin(shape({ line: PINK_LINE }, "M9 92C13 87 23 88 24 93C23 99 13 98 8 97Q6 94 9 92Z", PINK, 1.8)))}${shape({ line: "#6b4218" }, "M52 65C60 65 62 74 60 79C57 85 47 85 44 79C42 74 44 65 52 65Z", "#b97b3c", 1.8)}${paint("M44.4 71C46 65.6 58 65.6 59.6 71Q52 74 44.4 71Z", "#d9b37a")}
      ${at(52, 0, twin(shape(c, "M21 64C24 74 18 82 9 80C5 79 5 75 9 74C12 73 13 70 13 68")))}</g>
    <g class="head-tilt">${at(52, 36, twin(`<circle cx="19" cy="-15" r="9.6" fill="${c.body}" stroke="${c.line}" stroke-width="2.4"/><circle cx="19" cy="-14.4" r="5.6" fill="${PINK}"/>`) + shape(c, sym(-21, [13, -21, 24, -12, 25, 1], [25, 12, 14, 20, 0, 20])) + twin(paint("M0 7C8 3 18 7 23.4 6C21 14 12 18.6 0 18.6Z", belly(c))) + whisk(c, 9, 8, 21)
      + peep(c, -12.6, -1, 6) + peep(c, 12.6, -1, 6) + `<path d="M-3 6.4Q0 4.8 3 6.4Q2.4 9.8 0 10.2Q-2.4 9.8 -3 6.4Z" fill="${PINK_LINE}"/>` + line("M0 10.2v1Q-1.2 14 -4 12.8M0 11.2Q1.2 14 4 12.8", INK, 1.4))}</g>`,

  // ── Muskrat — paddling at the surface with a reed in its mouth: chunky head, tiny ears, V of ripples, ringed rudder tail raised
  muskrat: (c) => `
    ${shape({ line: "#1f6e94" }, "M8 84C24 76 36 88 52 82C68 76 80 88 94 82C102 79 108 80 112 83C112 100 98 111 60 111C24 111 8 102 8 84Z", "#3f9cc8")}
    <g class="tail-wag">${tube("M84 80C96 82 100 70 97 58C95 50 100 44 106 42", c.shade, c.line, 5)}${line("M93.6 75l5 1.6M95 67l5 -.6M94 58.6l5.4 -1.6M96.6 50l4 2.4", c.line, 1.3)}</g>
    <g class="breathe">${shape(c, "M36 60C48 44 78 46 90 62C96 72 96 82 92 88C74 92 52 92 38 88C30 80 30 70 36 60Z")}${line("M58 54l6 2M70 54l6 3M62 63l6 2M75 64l6 3M56 71l6 2M69 72l6 2", c.shade, 2.2)}</g>
    <g class="head-tilt">${shape(c, "M44 38C42 31 50 27 54 32C56 36 54 41 51 43")}${paint("M47 36.6C47 33 50.6 32 52 34C52.6 37 51 39 49.4 40Z", c.shade)}${shape(c, "M13 58C15 49 25 38 38 36C51 35 60 45 60 58C60 72 50 81 38 81C26 81 14 74 12 66Q11 61 13 58Z")}
      ${paint("M16 69C22 66 32 70 40 67C48 65 52 72 46 77C38 81.6 22 78 16 69Z", belly(c))}${whiskL(c, 24, 58, 13)}${peep(c, 36, 51, 3.4)}<ellipse cx="14.6" cy="57.6" rx="3.8" ry="3.1" fill="${INK}"/>${line("M16 63Q20 69 30 67", INK, 1.7)}
      ${line("M8 74C18 72 24 69 34 66", "#2c5c2a", 5)}${line("M8 74C18 72 24 69 34 66", "#7fc566", 2.6)}${shape({ line: "#2c5c2a" }, "M12 73C6 66 7 56 13 49C19 56 20 65 16 72Z", "#7fc566", 1.7)}</g>
    ${paint("M9 88C24 81 36 93 52 87C68 81 80 93 94 87C102 84 108 85 111 88C110 101 97 109.6 60 109.6C25 109.6 10 102 9 88Z", "#4fb0da")}${line("M24 98q8 -3 15 0M54 100q9 -3 17 0M84 97q7 -3 13 0M40 105q7 -2 13 0", "#bfe6f5", 2)}`,

  // ── Pika — a tailless loaf with round pale-rimmed ears, hurrying home over the rocks with a mouthful of flowers for its hay pile
  pika: (c) => `
    ${shape({ line: "#4b5058" }, "M6 113C8 102 20 97 36 99L60 95L90 97C106 97 113 104 114 113Z", "#848b95")}${line("M30 106L42 103M84 103L96 106M58 108L68 106", "#666d77", 2.2)}
    <g class="breathe">${shape(c, "M86 82C92 88 92 94 88 97L94 99Q97 103 92 104H78Z", c.shade)}${shape(c, "M36 44C52 26 86 28 100 50C112 70 110 92 96 99C88 103 60 102 44 100C32 94 28 60 36 44Z")}
      ${paint("M40 82C50 92 74 96 100 93C94 100 84 101 70 100.6C58 101 48 100 44 98.6C41 94 40 88 40 82Z", belly(c))}${line("M62 40q5-2 9 0M78 44q5 0 8 3M66 52q5-2 9 0M84 58q5 0 7 4M70 64q4-2 8 0M94 72q4 2 4 6", c.shade, 2.6)}${line("M100 90C100 74 84 68 74 78C69 85 70 92 74 97", c.line, 2.2)}
      ${shape(c, "M70 96C76 91 92 92 94 97C94 103 80 103 69 102Q66 99 70 96Z")}${shape(c, "M44 82C46 90 44 96 38 97Q32 99 35 103H48C56 102 58 92 58 84")}${line("M39 100v2.4M43 100v2.4M74 99.6v2M78 99.6v2", c.line, 1.4)}</g>
    <g class="head-tilt">${[[60, 25, 11], [42, 27, 13]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${tint(c.body, 0.55)}" stroke="${c.line}" stroke-width="2.4"/><circle cx="${x - 0.6}" cy="${y + 1.4}" r="${r1(r * 0.66)}" fill="${c.shade}"/>`).join("")}
      ${shape(c, "M16 58C18 46 28 35 42 34C58 34 69 44 69 60C69 76 58 86 42 86C28 86 18 80 15 70Q13 63 16 58Z")}${paint("M16 66C22 62 32 64 36 70C40 78 38 84 32 83.6C24 82 17 76 16 66Z", belly(c))}
      ${line("M34 72C26 74 18 76 9 73M32 74C24 80 18 84 10 85", "#4f9a48", 2.6)}${paint("M24 74C18 66 12 64 7 65C8 71 14 75 24 74ZM24 79C22 87 17 91 12 92C12 86 16 80 24 79Z", "#6cbf5c")}
      ${[[10, 74, "#f7d44c"], [12, 85, "#c58be0"], [19, 65, "#f49ab0"]].map(([x, y, k]) => `<g fill="${k}">${[0, 1, 2, 3, 4].map((i) => `<circle cx="${r1(x + 3.4 * Math.sin(i * 1.257))}" cy="${r1(y - 3.4 * Math.cos(i * 1.257))}" r="2.5"/>`).join("")}</g><circle cx="${x}" cy="${y}" r="1.9" fill="#fff6d6"/>`).join("")}
      ${line("M33 68Q42 70 50 78M35 65Q45 64 54 68", tint(c.line, 0.4), 1.1)}${peep(c, 37, 54, 4.8)}${line("M31.6 46.4Q36 43.4 41 45", c.line, 2)}<ellipse cx="17" cy="59" rx="3.4" ry="2.8" fill="${INK}"/><circle cx="16" cy="58" r=".9" fill="#fff"/>${line("M20 65Q28 70 35 68", INK, 1.7)}<ellipse cx="46" cy="66" rx="4.4" ry="2.8" fill="${PINK}" opacity=".6"/></g>`,

  // ── Degu — crouched in profile with its hands up: big thin bare ears, pale eye ring, orange teeth and a long tail with a black brush
  degu: (c) => `
    <g class="tail-wag">${tube("M88 98C104 98 110 86 106 72C103 60 98 54 101 42", c.shade, c.line, 4.6)}${shape(c, "M97 45C94 35 98 24 106 18C112 26 111 38 105 46Q100 48 97 45Z", INK, 2)}</g>
    <g class="breathe">${shape(c, "M42 58C54 42 80 46 90 64C98 80 98 98 90 105C86 108 56 108 46 106C34 100 32 74 42 58Z")}${paint("M39 76C40 90 46 102 56 104.6C50 106 45 104.6 43 102C37 96 37 84 39 76Z", belly(c))}${line("M88 98C90 82 74 76 64 84C58 90 60 98 66 102", c.line, 2.2)}${line("M62 55l5 2M73 56l5 3M66 64l5 2M80 67l4 4", c.shade, 2)}
      ${shape(c, "M58 103C64 99 78 100 80 104C79 109 62 109 56 108Q54 105 58 103Z", belly(c), 2)}${shape(c, "M44 78C46 88 40 92 33 92C28 93 28 98 33 99C44 100 54 94 55 82")}${line("M31.6 94.6l-2 2", c.line, 1.3)}</g>
    <g class="head-tilt">${shape(c, "M50 40C50 27 58 20 65 23C71 28 69 40 59 46")}${shape(c, "M12 60C15 50 26 40 40 38C54 37 62 47 61 59C60 72 50 79 38 79C26 79 15 75 12 69Q10 64 12 60Z")}
      ${shape(c, "M36 45C28 34 32 21 43 20C55 20 60 33 53 45Q45 51 36 45Z")}${paint("M39.6 42C34 34 37 25 43.4 25C51 26 54 34 49.6 42Q45 45.4 39.6 42Z", "#c9a5a0")}
      ${paint("M13.6 67C20 63 30 66 38 66C46 66 50 70 46 74C38 79 18 78 13.6 67Z", belly(c))}<ellipse cx="33" cy="55" rx="6.8" ry="6.6" fill="${tint(c.body, 0.55)}"/>${teeth(17.4, 69.4, 2.4, 4.8, "#f0a23c")}${whiskL(c, 22, 62, 12)}${ceye(33, 55, 4.2)}<ellipse cx="13.4" cy="60.4" rx="3.2" ry="2.7" fill="${INK}"/>${line("M14 65Q17 70 25 68.6", INK, 1.5)}</g>`,

  // ── Vole — a round blunt-faced ball with ears almost lost in its fur, a stub of a tail, nibbling a grass stem in the grass
  vole: (c) => `
    ${line("M13 108Q12 84 20 62M22 108Q22 92 14 78M104 108Q106 86 98 66M97 108Q98 94 107 80", "#3f7a3a", 5)}${line("M13 108Q12 84 20 62M22 108Q22 92 14 78M104 108Q106 86 98 66M97 108Q98 94 107 80", "#6cae5c", 2.4)}
    <g class="tail-wag">${tube("M86 101C96 104 103 100 105 92", PINK, PINK_LINE, 4)}</g>
    <g class="breathe">${at(58, 0, shape(c, sym(24, [24, 24, 40, 42, 40, 68], [41, 78, 44, 100, 28, 107], [18, 109, 8, 109, 0, 109])) + paint(sym(68, [16, 68, 28, 78, 27, 92], [26, 103, 14, 107, 0, 107]), belly(c)) + twin(line("M36 74q-4 5-3 11M39 84q-4 5-3 10", c.shade, 2.4) + shape({ line: PINK_LINE }, "M7 106C10 100 26 99 28 104C28 110 14 111 8 110Q5 109 7 106Z", PINK, 1.8)))}</g>
    <g class="head-tilt">${at(58, 48, twin(shape(c, "M18 -22C20 -32 34 -32 35 -21C35 -15 31 -11 27 -10") + paint("M22 -21C24 -27 31 -26 31 -20C31 -17 29 -15 27 -14Z", PINK) + line("M17 -20l3 -5M22 -17l5 -3", c.line, 2)) + paint(sym(3, [12, 3, 24, 8, 24, 17], [22, 27, 10, 29, 0, 29]), belly(c)) + line("M-5 -23L-3 -28L0 -24L4 -28L5 -23M-6 -15q2 -3 5 -1M4 -15q2 -3 5 -1M-2 -9q2 -2 4 0", c.shade, 2.2)
      + twin(line("M8 -9.6Q13 -13 18 -10", c.line, 2.2) + `<ellipse cx="24" cy="11" rx="4.6" ry="3" fill="${PINK}" opacity=".6"/>`) + peep(c, -14, 0, 5) + peep(c, 14, 0, 5) + whisk(c, 13, 13, 18) + paint("M-5 7Q0 4 5 7Q4 12.6 0 13.4Q-4 12.6 -5 7Z", PINK_LINE) + line("M0 13.4v2.6Q-2 20 -7 18M0 16Q2 20 7 18", INK, 1.6))}</g>
    <g class="breathe">${line("M36 60Q48 74 62 76Q76 78 88 74", "#2c5c2a", 5)}${line("M36 60Q48 74 62 76Q76 78 88 74", "#8fcf72", 2.6)}${[[34, 57, 50], [38, 60, 20], [33, 62, 80]].map(([x, y, a]) => `<ellipse rx="4.4" ry="2.2" transform="translate(${x} ${y}) rotate(${a})" fill="#d9c069" stroke="#8a7430" stroke-width="1.2"/>`).join("")}
      ${shape(c, "M22 74C22 84 32 88 42 82C48 78 46 72 41 73")}${shape(c, "M94 74C94 84 84 88 74 84C68 80 70 74 75 74")}${line("M42 73l3-2M45 76l3.4-.8M44.6 79l3.4.6M74 74l-3-1.6M71 77l-3.4-.4M72 80.4l-3.4.8", PINK_LINE, 2)}</g>`,

  // ── Shrew — tiny velvet body behind a very long whiskery snout that bends upward, pin eyes, a beetle in its sights
  shrew: (c) => `
    <g class="tail-wag">${tube("M96 88C108 88 113 78 109 66C106 58 100 54 102 46", c.shade, c.line, 4.4)}</g>
    <g class="breathe">${shape(c, "M50 62C62 46 88 48 98 66C106 80 104 94 96 98C84 102 60 102 48 98C38 90 40 74 50 62Z")}${paint("M46 82C52 90 66 92 78 91C88 91 96 92 100 90C98 96 92 97.6 84 98C70 99 54 98.6 48 96.6Q44 92 46 82Z", belly(c))}${line("M66 56l5 2M78 56l5 3M70 66l5 2M84 66l5 3", c.shade, 2)}${line("M94 95C96 84 86 78 78 84C74 88 74 94 77 97", c.line, 2.1)}
      ${shape({ line: PINK_LINE }, "M76 97C82 94 92 95 93 99C92 104 78 103 73 102Q71 100 76 97Z", PINK, 1.7)}${shape({ line: PINK_LINE }, "M50 95C46 98 38 98 37 102C40 105 52 104 56 100Z", PINK, 1.7)}</g>
    <g class="head-tilt">${shape(c, "M54 52C52 42 62 38 66 45C68 51 62 56 58 58")}${shape(c, "M9 58C14 58 20 62 27 62C32 54 42 49 52 51C64 54 68 66 64 78C58 90 44 91 34 84C26 79 18 74 10 66Q6 60 9 58Z")}${shape(c, "M50 62C46 52 57 47 61 55C63 62 56 67 51 65")}${paint("M53 62C51 56 57 53.6 58.6 57.6C59 62 55.6 64 53 62Z", PINK)}
      ${paint("M12 66C20 70 28 72 36 74C44 77 50 82 44 86C36 86 28 80 12 67Z", belly(c))}${line("M24 67L18 52M28 66L25 49M32 66L33 51M24 74L17 84M28 76L23 88M33 78L31 90", tint(c.line, 0.4), 1.1)}
      ${peep(c, 40, 63, 3)}<path d="M12 56C7 54 6 60 8 63Q10 66 13 65Q15 60 12 56Z" fill="${PINK}" stroke="${PINK_LINE}" stroke-width="1.7"/>${line("M18 69.6Q28 74.6 36 73", INK, 1.5)}</g>
    <g><path d="M12 102C12 95 24 95 24 102Q18 105 12 102Z" fill="#6fc3a0" stroke="#2f7a66" stroke-width="1.7"/>${line("M18 97v6.6M13 102l-3 3M18 104v2.6M23 102l3 3M22 97l3 -4M24.4 99l4 -2", "#2f7a66", 1.4)}</g>`,

  // ── Sugar Glider — belly-on glide seen from the front: square skin stretched wrist to ankle, dark stripe over the crown, long tail with dark end
  sugarglider: (c) => `
    <g class="tail-wag">${tube("M60 88C62 98 72 104 84 102C94 100 100 104 104 108", c.body, c.line, 6.4)}${line("M90 101.4C96 101 100 104.4 104 108", INK, 6.6)}</g>
    <g class="breathe">${at(60, 0, twin(shape(c, "M10 48C24 46 38 40 48 34C46 54 48 74 38 92C28 90 18 92 8 94Z", c.shade) + paint("M13 53C24 52 35 47 44 41C43 57 43 72 36 86C28 85 18 87 11 88Z", belly(c), 0.8) + line("M16 60Q28 58 38 50M15 72Q28 72 40 66", c.shade, 1.6)
      + shape({ line: PINK_LINE }, "M44 36C43 31 46 30 48 32C48 28 51 28 51.6 32C54 30 56 33 53 36C56 37 55 40 51 40C48 42 45 40 44 36Z", PINK, 1.6) + shape({ line: PINK_LINE }, "M34 90C37 87 41 89 41 92C45 92 45 96 41.6 96C42 99 38 100 37 97.6C34 99 32 96 34 90Z", PINK, 1.6))
      + shape(c, sym(46, [12, 46, 17, 56, 17, 70], [17, 86, 10, 95, 0, 95])) + paint(sym(54, [8, 54, 12, 62, 12, 72], [12, 84, 7, 91, 0, 91]), belly(c)))}</g>
    <g class="head-tilt">${at(60, 36, twin(shape(c, "M12 -12C11 -24 22 -31 30 -25C34 -17 28 -8 20 -4Z") + paint("M16 -12C16 -20 23 -25.4 27.4 -21.6C29 -16 25 -10 20 -8Z", PINK)) + shape(c, sym(-19, [12, -19, 22, -11, 23, 0], [23, 10, 12, 17, 0, 19])) + paint("M0 -18C4 -14 3.6 -4 0 4C-3.6 -4 -4 -14 0 -18Z", INK) + twin(line("M20 -8Q16 -13 9 -11", INK, 2.4)) + twin(paint("M0 8C5 5 14 6 20.6 5C17 12 9 16.6 0 17.2Z", belly(c)))
      + whisk(c, 8, 9, 18) + peep(c, -11.6, 0, 5.6) + peep(c, 11.6, 0, 5.6) + `<path d="M-3 7Q0 5.4 3 7Q2.4 10.4 0 10.8Q-2.4 10.4 -3 7Z" fill="${PINK_LINE}"/>` + line("M0 10.8Q-1.2 14.4 -4 13.4M0 10.8Q1.2 14.4 4 13.4", INK, 1.4))}</g>`,

  // ── Flying Squirrel — gliding, seen from above: a square sail of skin from wrist to ankle, huge night eyes, a flat feather of a tail
  flyingsquirrel: (c) => { return `<g transform="translate(59 62) rotate(16) scale(.78) translate(-60 -71)">
    <g class="tail-wag">${shape(c, "M55 86C42 92 38 106 40 120C41 130 48 136 60 139C72 136 79 130 80 120C82 106 78 92 65 86Z", c.shade)}${line("M60 92V132M60 104L49 98M60 104L71 98M60 115L47 108M60 115L73 108M60 126L49 119M60 126L71 119", tint(c.shade, 0.35), 2.2)}</g>
    <g class="breathe">${shape(c, "M46 24C34 28 22 27 12 20Q7 18 6 24C12 44 12 70 6 92Q6 99 12 98C24 92 36 92 48 96H72C84 92 96 92 108 98Q114 99 114 92C108 70 108 44 114 24Q113 18 108 20C98 27 86 28 74 24Z", c.shade)}${paint("M12 27C18 46 18 70 12 91C22 86 32 86 41 88C34 70 34 50 42 30C32 33 22 33 12 27ZM108 27C102 46 102 70 108 91C98 86 88 86 79 88C86 70 86 50 78 30C88 33 98 33 108 27Z", tint(c.body, 0.45))}
      ${line("M30 42Q26 58 29 76M90 42Q94 58 91 76M37 42Q33 58 36 78M83 42Q87 58 84 78", c.shade, 1.8)}${[[10, 22, -120], [110, 22, -60], [10, 96, 120], [110, 96, 60]].map(([x, y, a]) => { const d = [-46, 0, 46].map((k) => `M${x} ${y}l${r1(5.4 * Math.cos((a + k) / 57.3))} ${r1(5.4 * Math.sin((a + k) / 57.3))}`).join(""); return line(d, PINK_LINE, 4.4) + line(d, PINK, 2.2); }).join("")}
      ${at(60, 0, shape(c, sym(28, [14, 28, 21, 48, 20, 68], [20, 82, 12, 94, 0, 95])) + paint(sym(46, [5, 50, 6, 70, 0, 90]), c.shade) + line("M-12 56l2 5M12 56l-2 5M-13 70l2 5M13 70l-2 5", c.shade, 2.2))}</g>
    <g class="head-tilt">${at(60, 24, twin(shape(c, "M9 -13C11 -23 22 -26 25 -17C26 -10 22 -5 17 -3Z") + paint("M13 -13C14 -19 20 -21 22 -16C22.6 -12 20 -9 17 -7Z", PINK)) + shape(c, sym(-17, [13, -17, 25, -9, 25, 3], [25, 14, 13, 20, 0, 20])) + paint(sym(5, [6, 5, 13, 8, 13, 13], [11, 17.6, 5, 18.6, 0, 18.6]), PALE)
      + twin(`<circle cx="12.6" cy="1" r="8.2" fill="${tint(c.body, 0.55)}"/>`) + ceye(-12.4, 1, 6.2) + ceye(12.4, 1, 6.2) + whisk(c, 8, 11, 15) + paint("M-3 7Q0 5.4 3 7Q2.4 10.4 0 11Q-2.4 10.4 -3 7Z", PINK_LINE) + line("M0 11Q-1 14.6 -4.6 13.4M0 11Q1 14.6 4.6 13.4", INK, 1.5))}</g></g>`; },

  // ── Red Panda — reared up on its hind legs with both arms lifted: white-patched face with tear stripes, black belly and limbs, a thick ringed tail
  redpanda: (c) => { const K = "#23262d"; return `<g transform="translate(2.6 4.4) scale(.95)">
    <g class="tail-wag">${shape(c, "M72 96C88 100 92 88 90 72C88 56 92 42 102 41C113 42 115 56 114 72C112 94 100 109 78 107Z")}${line("M90.6 58Q102 53 114 59M90.6 73Q102 69 113 76M88 87Q98 86 107 93M80 98Q87 100 91 105", tint(c.body, 0.62), 4.6)}${paint("M94 49C96 44 99 42.6 102 42.4C107 43 110 46 111.6 51Q103 47 94 49Z", deepen(c.shade, 0.35))}</g>
    <g class="breathe">${at(52, 0, shape(c, sym(50, [18, 50, 27, 68, 28, 86], [28, 100, 16, 105, 0, 105])) + paint(sym(58, [14, 58, 20, 74, 20, 88], [20, 99, 10, 103, 0, 103]), K)
      + twin(shape(c, "M5 100C5 94 10 88 18 88C27 88 31 96 30 104C29 110 8 110 5 108Z", K) + line("M12 106v2.4M18 106v2.4M24 105.6v2.4", tint(K, 0.45), 1.4)))}</g>
    <g class="tail-wag">${at(52, 0, twin(shape(c, "M18 62C26 68 30 66 33 58C33 50 40 47 43 52C47 60 42 74 32 79C24 82 17 78 15 72Z", K) + `<ellipse cx="38.4" cy="55.6" rx="3" ry="3.6" fill="${tint(K, 0.45)}"/>`))}</g>
    <g class="head-tilt">${at(52, 36, twin(shape(c, "M10 -18C12 -29 23 -34 32 -32C36 -23 33 -11 25 -5Z", PALE) + paint("M16 -17C18 -24 24 -28 29 -27C31 -20 28 -12 24 -8.6Z", deepen(c.shade, 0.2))) + shape(c, sym(-20, [11, -20, 21, -16, 26, -8], [30, -2, 33, 5, 37, 9], [34, 13, 30, 13, 28, 14], [25, 20, 14, 26, 0, 26]))
      + twin(paint("M6 -7C9 -14 18 -14 21 -8C16 -10 11 -9 6 -7Z", PALE) + paint("M17 6C20 0 26 2 34 9C29 11 25 16 18 21C14 16 15 10 17 6Z", PALE) + line("M13 7Q15 15 12 22", deepen(c.shade, 0.2), 4)) + paint(sym(2, [7, 2, 11, 8, 11, 15], [10, 22, 5, 24.4, 0, 24.4]), PALE)
      + peep(c, -12, -1, 4.5) + peep(c, 12, -1, 4.5) + muzzle(0, 9, 5, 4.6))}</g></g>`; },
};

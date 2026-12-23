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
  // ── Ferret — long arched back on four short legs, dark legs and tail, pale face with a bandit mask across the eyes
  ferret: (c) => `
    <g class="tail-wag">${tube("M90 82C100 84 108 78 109 64", c.shade, c.line, 9)}</g>
    <g class="breathe">${shape(c, "M50 86L50 104Q50 108 46 108H38Q35 105 40 102L42 86ZM82 86L82 104Q82 108 78 108H70Q67 105 72 102L74 86Z", deepen(c.shade, 0.3))}
      ${shape(c, "M22 58C34 60 40 50 54 44C76 36 98 50 98 72C99 84 95 92 94 96L95 104Q95 108 91 108H82Q79 105 84 102L82 92C80 86 74 82 66 82C54 82 46 88 40 90L40 104Q40 108 36 108H27Q24 105 29 102L28 88C20 80 18 66 22 58Z")}
      ${paint("M29.6 92H38.8V104Q38.8 106.8 36 106.8H28Q26.6 105 30.2 102.6ZM83.4 92L93 92.6L93.8 104Q93.8 106.8 91 106.8H83Q81.6 105 85.2 102.6Z", deepen(c.shade, 0.3))}${line("M60 49Q78 46 88 58", c.shade, 3)}${line("M78 66C86 68 90 78 84 88", c.line, 2)}${paint("M24 68C32 78 40 84 46 85C40 89 34 91 29.4 88C23 82 22 74 24 68Z", belly(c))}</g>
    <g class="head-tilt">${at(36, 42, shape(c, sym(-18, [6, -18, 11, -17, 15, -13], [17, -20, 27, -17, 25, -8], [24, -5, 23, -4, 21, -3], [24, 5, 18, 12, 12, 16], [8, 21, 4, 22, 0, 22]), belly(c)) + twin(paint("M18 -12C20 -15 24 -13 23 -8.6C22 -6.6 21 -6 20 -5.8Z", c.shade)) + paint(sym(-16.8, [6, -16.8, 10, -16, 14, -12], [9, -9, 4, -9, 0, -9]), c.body)
      + twin(paint("M0 -3C6 -9 16 -9 20.6 -2C20 5 14 8 9 5C5 3 3 5 0 5Z", deepen(c.line, 0.45)) + `<ellipse cx="10" cy="-1" rx="4.6" ry="4.9" fill="${PALE}"/>`) + ceye(-10, -1, 3.3) + ceye(10, -1, 3.3) + whisk(c, 9, 12, 14) + `<g transform="translate(0 10)"><path d="M-3.6 -1.6Q0 -3.4 3.6 -1.6Q3 3 0 3.6Q-3 3 -3.6 -1.6Z" fill="${PINK_LINE}"/></g>` + line("M0 13.6Q-1 17 -5 15.6M0 13.6Q1 17 5 15.6", INK, 1.5))}</g>`,

  // ── Weasel — standing tall and thread-thin to look around, brown above with a clean pale front, short plain tail
  weasel: (c) => `
    <g class="tail-wag">${tube("M70 100C82 104 92 100 98 90", c.shade, c.line, 6.4)}</g>
    <g class="breathe">${at(56, 0, shape(c, sym(34, [12, 34, 15, 44, 15, 56], [15, 74, 23, 84, 22, 98], [21, 106, 14, 108, 0, 108])) + paint(sym(40, [8, 44, 10, 56, 10, 68], [10, 84, 14, 92, 12, 102], [10, 106, 4, 106.6, 0, 106.6]), belly(c))
      + twin(shape(c, "M5 104C10 100 24 100 26 105C26 110 10 109.6 5 108.6Q3 106.6 5 104Z") + shape(c, "M15 54C20 62 18 72 10 76C6 78 4 74 7 71C10 69 11 66 11 62")) + line("M-19 80Q-16 86 -18 94M19 80Q16 86 18 94", c.shade, 2.2))}</g>
    <g class="head-tilt">${at(56, 28, shape(c, sym(-18, [7, -18, 11, -16, 14, -12], [18, -17, 24, -13, 22, -6], [21, -3, 20, -2, 19, -1], [20, 6, 14, 10, 10, 15], [7, 20, 3, 21, 0, 21])) + twin(paint("M16.6 -10.6C19 -12.6 21.6 -10.6 20.6 -7C20 -5.4 19 -4.8 18 -4.6Z", PINK)) + paint(sym(9, [6, 8, 12, 6, 16.6, 5], [15, 9, 11, 11, 9, 14.4], [6, 19, 3, 19.6, 0, 19.6]), belly(c))
      + peep(c, -8.6, -2, 3.3) + peep(c, 8.6, -2, 3.3) + whisk(c, 8, 9, 14) + muzzle(0, 8, 3.6, 3.4))}</g>`,

  // ── Stoat — bounding at full stretch: humped back, forepaws reaching, white underside and the black-tipped tail that marks it
  stoat: (c) => `
    <g class="tail-wag">${tube("M88 58C98 52 100 40 95 26", c.body, c.line, 7.4)}${shape(c, "M93 38C89 30 90 20 98 11C105 19 107 31 102.4 39Q97 42 93 38Z", INK, 2)}</g>
    <g class="breathe">${shape(c, "M74 74C80 84 78 92 70 98Q64 100 66 104Q74 107 84 98C90 90 90 80 86 72Z", c.shade)}${shape(c, "M36 74C32 82 26 86 16 88Q11 91 15 95Q28 96 42 84Z", c.shade)}
      ${shape(c, "M34 48C44 52 50 42 62 38C78 33 96 44 97 62C98 76 100 86 106 94Q110 99 105 103Q98 104 94 98C88 90 84 84 78 80C68 74 58 78 50 84C42 92 36 98 26 102Q18 104 18 99C18 95 26 92 30 86C24 78 26 60 34 48Z")}
      ${paint("M31 64C34 74 44 76 54 73C64 70 74 72 82 80C74 74.6 62 74 50 82C42 90 34 97 25.4 100.6Q20 101.6 19.6 99C22 95 28 93 32 86C28 80 28 70 31 64Z", belly(c))}${line("M80 58C90 62 93 70 90 80", c.line, 2.1)}</g>
    <g class="head-tilt">${shape(c, "M39 34C38 26 46 21 51 25C56 30 53 37 48 40")}${shape(c, "M10 53C16 46 22 36 34 34C46 32 54 40 53 51C52 62 42 67 32 66C24 66 16 64 11 60Q7 57 10 53Z")}${paint("M43 33C43 29 47 26.6 49.6 28.6C51 31 49.6 35 47 36.6Z", PINK)}
      ${paint("M11 58C18 57 24 56 30 57.6C36 60 42 58 48 57C46 62.6 40 65 32 64.8C24 64.6 16 62.6 11 58Z", belly(c))}${whiskL(c, 21, 56, 12)}${peep(c, 31, 48, 3.8)}<ellipse cx="11" cy="54.6" rx="2.9" ry="2.4" fill="${INK}"/>${line("M13.6 59Q18 61 22 59", INK, 1.5)}</g>`,

  // ── Chinchilla — a dense fluffy ball with big thin rounded ears, long whiskers, tiny hands and a brushy curled tail
  chinchilla: (c) => `
    <g class="tail-wag">${shape(c, "M80 98C88 98 92 90 88 82L84 78L91 76L90 69L97 71L100 64L104 70L111 69L109 77L114 82L109 87L111 95L104 97L101 104L94 103L88 109L78 107Z", c.shade)}</g>
    <g class="breathe">${at(54, 0, shape(c, sym(50, [18, 50, 28, 58, 31, 66], [32, 68, 34, 69, 36, 69], [35, 72, 35, 74, 36, 77], [37, 79, 38, 80, 39, 81], [37, 84, 36, 86, 36, 89], [36, 91, 36, 92, 37, 94], [33, 95, 32, 97, 30, 101], [22, 108, 12, 108, 0, 108])) + paint(sym(66, [12, 66, 21, 76, 21, 88], [21, 100, 10, 105, 0, 105]), belly(c))
      + twin(shape(c, "M8 103C12 99 24 99 26 104C26 109 12 109 7 108Q5 106 8 103Z", PINK, 2) + shape(c, "M20 68C20 76 14 82 7 82C3 81 4 77 7 76C10 75 11 72 11 69")))}</g>
    <g class="head-tilt">${at(54, 46, twin(shape(c, "M10 -14C7 -28 17 -37 29 -35C42 -33 46 -19 38 -9C32 -2 24 -1 18 -4Z") + paint("M15 -13C13 -24 20 -31 29 -30C38 -28 40 -19 34 -12C29 -7 24 -6 19 -8Z", tint(PINK, 0.15)) + line("M21 -12L28 -21M25 -9L34 -16", PINK_LINE, 1.3, 0.5))
      + shape(c, sym(-20, [9, -20, 18, -15, 21, -7], [23, -4, 26, -2, 28, 0], [26, 2, 26, 4, 27, 7], [24, 8, 23, 10, 22, 13], [16, 21, 8, 22, 0, 22])) + paint(sym(4, [8, 4, 15, 8, 15, 12], [13, 18, 6, 20, 0, 20]), belly(c)) + whisk(c, 11, 8, 20) + line("M13 14Q24 18 30 24M-13 14Q-24 18 -30 24", tint(c.line, 0.4), 1.1)
      + peep(c, -11.6, -2, 4.8) + peep(c, 11.6, -2, 4.8) + `<path d="M-3.6 6Q0 4 3.6 6Q2.6 10 0 10.4Q-2.6 10 -3.6 6Z" fill="${PINK_LINE}"/>` + line("M0 10.4v2.2Q-1.4 15.6 -5 14M0 12.6Q1.4 15.6 5 14", INK, 1.5))}</g>`,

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

  // ── Pika — an egg of fur with round pale-rimmed ears and no tail, carrying a bouquet of alpine flowers crosswise in its mouth
  pika: (c) => `
    ${shape({ line: "#4b5058" }, "M10 112C12 100 26 96 42 97L82 95C98 95 110 102 111 112Z", "#848b95")}${line("M24 106L36 103M80 102L92 105", "#666d77", 2.2)}
    <g class="breathe">${at(60, 0, shape(c, sym(40, [26, 40, 38, 60, 38, 80], [38, 96, 22, 102, 0, 102])) + paint(sym(66, [14, 66, 22, 78, 22, 88], [20, 97, 10, 99, 0, 99]), belly(c)) + twin(shape(c, "M8 97C13 91 25 92 26 98C25 104 13 104 7 102Q5 99 8 97Z") + line("M13 98v3M17.6 98v3.4", c.line, 1.3) + line("M32 68Q36 76 35 86M28 64l2 4", c.shade, 2.4)))}</g>
    <g class="head-tilt">${at(60, 44, twin(`<ellipse cx="22" cy="-19" rx="11.6" ry="12" fill="${tint(c.body, 0.5)}" stroke="${c.line}" stroke-width="2.4"/><ellipse cx="21.6" cy="-18" rx="7.6" ry="8" fill="${c.shade}"/>`) + shape(c, sym(-24, [16, -24, 30, -13, 30, 2], [30, 17, 17, 24, 0, 24])) + paint(sym(4, [9, 4, 14, 8, 14, 13], [13, 20, 6, 22, 0, 22]), belly(c)) + whisk(c, 10, 9, 21)
      + line("M-26 21C-14 14 12 14 28 18M-24 15C-12 15 10 17 26 24", "#4f9a48", 2.8) + twin(paint("M14 16C18 10 23 9 26 10C25 14 20 17 14 17Z", "#6cbf5c"))
      + [[-28, 20, "#f7d44c"], [-26, 12, "#c58be0"], [30, 17, "#c58be0"], [27, 25, "#f7d44c"]].map(([x, y, k]) => `<g fill="${k}">${[0, 1, 2, 3, 4].map((i) => `<circle cx="${r1(x + 3.6 * Math.sin(i * 1.257))}" cy="${r1(y - 3.6 * Math.cos(i * 1.257))}" r="2.6"/>`).join("")}</g><circle cx="${x}" cy="${y}" r="2" fill="#fff6d6"/>`).join("")
      + peep(c, -13, -2, 4.2) + peep(c, 13, -2, 4.2) + muzzle(0, 9, 4.4, 3.4))}</g>`,

  // ── Degu — crouched in profile with its hands up: big thin bare ears, pale eye ring, orange teeth and a long tail with a black brush
  degu: (c) => `
    <g class="tail-wag">${tube("M88 98C104 98 110 86 106 72C103 60 98 54 101 42", c.shade, c.line, 4.6)}${shape(c, "M97 45C94 35 98 24 106 18C112 26 111 38 105 46Q100 48 97 45Z", INK, 2)}</g>
    <g class="breathe">${shape(c, "M42 58C54 42 80 46 90 64C98 80 98 98 90 105C86 108 56 108 46 106C34 100 32 74 42 58Z")}${paint("M39 76C40 90 46 102 56 104.6C50 106 45 104.6 43 102C37 96 37 84 39 76Z", belly(c))}${line("M88 98C90 82 74 76 64 84C58 90 60 98 66 102", c.line, 2.2)}${line("M62 55l5 2M73 56l5 3M66 64l5 2M80 67l4 4", c.shade, 2)}
      ${shape(c, "M58 103C64 99 78 100 80 104C79 109 62 109 56 108Q54 105 58 103Z", belly(c), 2)}${shape(c, "M44 78C46 88 40 92 33 92C28 93 28 98 33 99C44 100 54 94 55 82")}${line("M31.6 94.6l-2 2", c.line, 1.3)}</g>
    <g class="head-tilt">${shape(c, "M50 40C50 27 58 20 65 23C71 28 69 40 59 46")}${shape(c, "M12 60C15 50 26 40 40 38C54 37 62 47 61 59C60 72 50 79 38 79C26 79 15 75 12 69Q10 64 12 60Z")}
      ${shape(c, "M36 45C28 34 32 21 43 20C55 20 60 33 53 45Q45 51 36 45Z")}${paint("M39.6 42C34 34 37 25 43.4 25C51 26 54 34 49.6 42Q45 45.4 39.6 42Z", "#c9a5a0")}
      ${paint("M13.6 67C20 63 30 66 38 66C46 66 50 70 46 74C38 79 18 78 13.6 67Z", belly(c))}<ellipse cx="33" cy="55" rx="6.8" ry="6.6" fill="${tint(c.body, 0.55)}"/>${teeth(17.4, 69.4, 2.4, 4.8, "#f0a23c")}${whiskL(c, 22, 62, 12)}${ceye(33, 55, 4.2)}<ellipse cx="13.4" cy="60.4" rx="3.2" ry="2.7" fill="${INK}"/>${line("M14 65Q17 70 25 68.6", INK, 1.5)}</g>`,

  // ── Vole — a plump little loaf in profile: blunt round face, ears almost lost in the fur, stubby legs, short tail, a grass stem to chew
  vole: (c) => `
    <g class="tail-wag">${tube("M94 92C102 92 108 88 110 80", c.shade, c.line, 4.6)}</g>
    <g class="breathe">${shape(c, "M22 64C30 44 56 36 76 42C98 48 108 74 100 92C96 101 88 104 76 104H40C24 102 14 88 22 64Z")}${paint("M20 80C26 88 40 90 52 90C70 92 86 94 97 92C92 100 86 102.6 76 102.6H40C28 101 20 92 20 80Z", belly(c))}
      ${line("M94 98C98 84 84 74 73 82C67 88 68 96 73 101", c.line, 2.2)}${line("M62 50l5 2M74 50l5 3M66 60l5 2M80 60l5 3M58 68l5 2M90 66l3 4", tint(c.body, 0.3), 2.1)}${shape({ line: PINK_LINE }, "M70 101C76 98 88 98 90 102C89 107 74 107 68 106Q66 104 70 101Z", PINK, 1.8)}</g>
    <g class="head-tilt">${shape(c, "M50 38C50 29 60 28 62 35C63 40 59 44 55 45")}${shape(c, "M14 62C16 46 30 34 44 36C58 38 64 50 62 62C60 76 48 83 36 82C22 82 13 74 14 62Z")}${shape(c, "M46 45C44 35 55 32 58 40C59 47 52 51 47 49")}${paint("M49 45C48.6 39.6 54 38 55.4 42.4C55 46 51.6 47.4 49 45Z", PINK)}
      ${paint("M15.4 66C20 64 28 66 36 68C44 70 48 76 42 79C32 82.6 18 78 15.4 66Z", belly(c))}${whiskL(c, 24, 63, 12)}${peep(c, 35, 54, 4)}<ellipse cx="15.6" cy="61" rx="3" ry="2.6" fill="${PINK_LINE}"/>${line("M17 66.6Q21 71 28 69", INK, 1.6)}</g>
    <g class="breathe">${line("M33 98C32 88 28 78 22 69", "#2c5c2a", 4.8)}${line("M33 98C32 88 28 78 22 69", "#7fc566", 2.4)}${shape(c, "M46 84C46 94 40 97 34 95C30 93 32 89 36 89")}${shape({ line: PINK_LINE }, "M37 88C32 86 27 88 28 91C30 94 36 94 39 92Z", PINK, 1.7)}</g>`,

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

  // ── Flying Squirrel — banking down in side view, all four paws spread, white underside, flat feather tail streaming behind
  flyingsquirrel: (c) => `
    <g class="tail-wag">${shape(c, "M76 48C82 34 92 22 106 10Q113 9 113 17C112 34 102 50 86 60Z", c.shade)}${line("M83 50C89 38 97 27 107 16M92 45l1 -9M98 39l6 -4M95 33l-3 -6M101 27l-2 -5", tint(c.shade, 0.35), 1.7)}</g>
    <g class="breathe">${shape(c, "M34 48C28 40 20 34 14 24C36 26 66 24 90 30C88 42 88 52 84 60Z", c.shade)}${shape(c, "M36 78C34 90 32 98 28 107C52 104 76 98 102 92C96 80 92 68 86 56Z", c.shade)}${paint("M41 80C40 90 38 96 35 102C54 99 74 94 95 89C90 80 87 72 82 62Z", belly(c))}
      ${line("M46 82Q48 91 46 99M60 78Q64 88 63 96M74 72Q80 82 81 91", c.shade, 1.6)}${shape(c, "M30 52C44 38 74 38 88 48C94 56 88 66 76 72C62 80 44 86 34 78Z")}${paint("M36 78C44 74 62 72 86 58C84 66 76 70 70 74C58 80 44 84 36 78Z", PALE)}
      ${["M14 25l-6 -1M14 25l-4 -5M14 25l1 -6", "M90 31l5 -3M90 31l6 2M90 31l2 -6", "M28 106l-6 -1M28 106l-4 4M28 106l2 5", "M101 92l6 -2M101 92l6 4M101 92l1 6"].map((d) => line(d, PINK_LINE, 4.4) + line(d, PINK, 2)).join("")}</g>
    <g class="head-tilt">${shape(c, "M40 40C40 30 50 27 55 33C57 40 52 46 47 48")}${paint("M43.6 40C44 34 49.6 32.6 51.8 35.8C52.6 40 49.6 43.6 46.6 44.6Z", PINK)}${shape(c, "M8 66C11 56 20 45 34 43C48 42 57 52 56 64C54 77 42 83 30 81C20 80 11 76 8 71Q7 68 8 66Z")}
      ${paint("M10 71C16 67 24 70 32 70C40 71 46 74 42 78.4C34 82 16 79 10 71Z", PALE)}${whiskL(c, 21, 66, 11)}<ellipse cx="33" cy="58" rx="8" ry="8.4" fill="${tint(c.body, 0.55)}"/>${ceye(32, 58, 6)}<ellipse cx="9.6" cy="67.6" rx="2.9" ry="2.5" fill="${PINK_LINE}"/>${line("M12 72Q17 75.6 23 73", INK, 1.5)}</g>`,

  // ── Red Panda — strolling with its thick ringed tail held out; white-rimmed ears, white brows and cheeks, tear marks, black legs and belly
  redpanda: (c) => `
    <g class="tail-wag">${shape(c, "M84 86C92 80 88 64 88 50C87 34 94 24 102 24C112 26 114 40 113 54C112 76 106 96 90 100Z")}${line("M91 40Q101 36 111 41M89.6 53Q101 49 112 54M90.4 66Q101 62 111 67M91 78Q100 75 108 81", tint(c.body, 0.6), 4.6)}${paint("M93.6 33C95 27 99 25.4 102 25.4C106 26 109 30 110 34Q102 31 93.6 33Z", deepen(c.shade, 0.35))}</g>
    <g class="breathe">${shape(c, "M50 88V104Q50 108 46 108H36Q33 105 38 102V88ZM82 88V104Q82 108 78 108H68Q65 105 70 102V88Z", "#15181d")}${shape(c, "M26 72C32 60 52 58 70 60C90 62 98 74 96 90L97 104Q97 108 93 108H82Q79 105 84 102L82 95C70 98 54 98 43 95L42 104Q42 108 38 108H27Q24 105 29 102L28 92C22 86 22 78 26 72Z")}
      ${paint("M29 86C44 92 80 92 95 86L95.8 104Q95.8 106.8 93 106.8H83Q81.6 105 85.2 102.6L83 93.6C70 97 54 96.6 42 93.6L40.8 104Q40.8 106.8 38 106.8H28Q26.6 105 30.2 102.6Z", INK)}</g>
    <g class="head-tilt">${at(42, 48, twin(shape(c, "M10 -17C13 -30 24 -36 33 -34C37 -26 34 -14 26 -8Z", PALE) + paint("M16 -17C18 -25 25 -30 30 -29.6C32 -23 29 -15 24.6 -11.6Z", c.shade)) + shape(c, sym(-21, [10, -21, 20, -17, 25, -9], [30, 0, 33, 7, 34, 11], [27, 14, 20, 19, 13, 21], [7, 24, 4, 24, 0, 24]))
      + twin(paint("M7 -8C10 -14 18 -14 20 -8C16 -9 11 -8 7 -8Z", PALE) + paint("M17 6C20 0 25 2 31.6 9.8C25 13 21 17 16 19C14 14 15 9 17 6Z", PALE) + line("M12 6Q14 13 12 19", c.shade, 4)) + paint(sym(2, [7, 2, 10, 8, 10, 14], [9, 20, 5, 22.6, 0, 22.6]), PALE)
      + peep(c, -12, -1, 4) + peep(c, 12, -1, 4) + muzzle(0, 8.6, 5, 4.4))}</g>`,
};

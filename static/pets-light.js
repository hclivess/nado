// pets-light.js — how every pet drawing (pets-art/*.js) is lit and outlined before it is shown. A drawing is flat: a body
// colour, a shade, an outline. One light for all 1008 of them gives each its volume: from the top of the frame, a
// little of the light's white, falling to a deeper, cooler tone at the ground. Pure strings, no DOM.
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const hex = (a) => "#" + a.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, f) => { const q = rgb(b); return hex(rgb(a).map((x, i) => x + (q[i] - x) * f)); };
const lum = (h) => { const [r, g, b] = rgb(h); return (r * 3 + g * 6 + b) / 2550; };
const ground = (h) => { const [r, g, b] = rgb(h); return hex([r * .66, g * .674, b * .728]); };

// The page is nearly black, and so was a dark coat's own outline on it: black cats, onyx dragons and mambas had no edge.
// INVARIANT: a coat goes to its drawing through here; the coat's name, body and shade stay the owner's.
export const seenOnDark = (coat) => lum(coat.body) < .32 ? { ...coat, line: mix(coat.body, "#c9d6ea", .42) } : coat;

const NIGHT = .13;   // eyes, noses, shadows: already the darkest thing drawn, and white is already the light
const full = (h) => (h.length === 4 ? "#" + [...h.slice(1)].map((x) => x + x).join("") : h).toLowerCase();
export const gradientOf = (c) => `<radialGradient id="lit${c.slice(1)}" gradientUnits="userSpaceOnUse" cx="60" cy="22" r="98">`
  + `<stop offset="0" stop-color="${mix(c, "#ffffff", .26)}"/><stop offset=".45" stop-color="${c}"/><stop offset="1" stop-color="${ground(c)}"/></radialGradient>`;

/** A drawing in a coat, under the light: {inner, colours} — the markup, and the colours whose gradients it refers to. */
export function lit(draw, coat) {
  const colours = new Set();
  const inner = draw(seenOnDark(coat)).replace(/\b(fill|stroke)="(#(?:[0-9a-f]{6}|[0-9a-f]{3}))"/gi, (same, attr, h) => {
    const c = full(h);
    if (c === "#ffffff" || lum(c) < NIGHT) return same;
    colours.add(c); return `${attr}="url(#lit${c.slice(1)})"`; });
  return { inner, colours };
}
/** The same with its gradients inside: for a picture that stands alone (a rendered card, tools/pets_sheet.mjs). */
export const litAlone = (draw, coat) => { const { inner, colours } = lit(draw, coat);
  return `<defs>${[...colours].map(gradientOf).join("")}</defs>${inner}`; };

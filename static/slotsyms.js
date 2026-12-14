// THE REEL SYMBOLS, DRAWN (#233 — the operator, 2026-12-13: "those emojis are … do proper graphics"). The reels are the
// game's art, so they are drawn in full colour like a real machine's strip, not the wallet's line icons (static/icons.js):
// an emoji cherry is a different picture on every OS, and the 7 was a keycap. Index = the contract's symbol number
// (symOf in slots.js: 0 cherry … 6 seven), so SYM_SVG[s] draws exactly what the chain stopped on.
// tests/test_the_slot_reels_are_drawn_and_the_page_shows_no_emoji.mjs pins the set and the page.
const V = (body) => '<svg class="sym" viewBox="0 0 64 64" aria-hidden="true">' + body + "</svg>";
const SHINE = (x, y, r) => '<ellipse cx="' + x + '" cy="' + y + '" rx="' + r + '" ry="' + (r * 0.6) + '" fill="#fff" opacity=".55" transform="rotate(-35 ' + x + " " + y + ')"/>';

export const SYM_NAMES = ["cherry", "lemon", "orange", "grapes", "bell", "diamond", "seven"];
export const SYM_SVG = [
  // cherry: two fruits on stems that meet at a leaf
  V('<path d="M21 42C24 28 33 17 44 9M44 44C41 31 42 19 44 9" fill="none" stroke="#3b7d2b" stroke-width="3" stroke-linecap="round"/>'
    + '<path d="M44 9c5-5 13-4 16 1-6 4-12 4-16-1z" fill="#4caf50" stroke="#2e6b23" stroke-width="1.5" stroke-linejoin="round"/>'
    + '<circle cx="21" cy="45" r="12" fill="#d7263d" stroke="#8e1020" stroke-width="2"/><circle cx="44" cy="47" r="12" fill="#c81d33" stroke="#8e1020" stroke-width="2"/>'
    + SHINE(17, 40, 3.6) + SHINE(40, 42, 3.6)),
  // lemon: a pointed oval
  V('<g transform="rotate(-18 32 34)"><path d="M7 35c2-12 13-21 25-21s23 9 25 21c-2 12-13 18-25 18S9 47 7 35z" fill="#ffd93b" stroke="#c99a06" stroke-width="2.2"/>'
    + '<path d="M7 35H3M57 35h4" stroke="#c99a06" stroke-width="3.4" stroke-linecap="round"/></g>' + SHINE(24, 27, 5)),
  // orange: a round fruit with a leaf
  V('<circle cx="32" cy="36" r="21" fill="#ff8c1a" stroke="#c45d00" stroke-width="2.2"/>'
    + '<path d="M32 16c2-6 9-9 15-7-2 6-9 9-15 7z" fill="#4caf50" stroke="#2e6b23" stroke-width="1.5" stroke-linejoin="round"/>'
    + '<path d="M32 16v-4" stroke="#6b4a1e" stroke-width="2.5" stroke-linecap="round"/>' + SHINE(24, 28, 5.5)),
  // grapes: a bunch on a stem
  V('<path d="M32 13V5M32 11c4-6 12-6 15-2-5 4-11 4-15 2z" fill="#4caf50" stroke="#2e6b23" stroke-width="1.6" stroke-linejoin="round"/>'
    + [[22, 20], [32, 18], [42, 20], [17, 30], [27, 29], [37, 29], [47, 30], [22, 39], [32, 39], [42, 39], [27, 48], [37, 48], [32, 56]]
      .map(([x, y]) => '<circle cx="' + x + '" cy="' + y + '" r="6.4" fill="#7b3fb5" stroke="#4a1f78" stroke-width="1.6"/><circle cx="' + (x - 2) + '" cy="' + (y - 2) + '" r="1.7" fill="#fff" opacity=".5"/>').join("")),
  // bell: gold, with its clapper
  V('<path d="M32 7a3 3 0 0 1 3 3v2c9 2 14 10 14 20v8l6 7H9l6-7v-8c0-10 5-18 14-20v-2a3 3 0 0 1 3-3z" fill="#ffc928" stroke="#a87400" stroke-width="2.2" stroke-linejoin="round"/>'
    + '<path d="M13 47h38" stroke="#a87400" stroke-width="2"/><circle cx="32" cy="53" r="5" fill="#e0a100" stroke="#a87400" stroke-width="2"/>' + SHINE(24, 26, 4.5)),
  // diamond: a cut gem with its facets
  V('<path d="M12 23l9-12h22l9 12-20 31z" fill="#5fd0f5" stroke="#1a7fa8" stroke-width="2.2" stroke-linejoin="round"/>'
    + '<path d="M12 23h40M21 11l6 12 5 31 5-31 6-12M27 23l5-12 5 12" fill="none" stroke="#1a7fa8" stroke-width="1.6" stroke-linejoin="round"/>'
    + '<path d="M21 11l6 12H12z" fill="#b6ecfb"/><path d="M32 54l-5-31h10z" fill="#9fe2f8"/>'),
  // seven: the bold red 7 of a jackpot line
  V('<path d="M13 9h38v8L33 56H20l17-37H13z" fill="#e8283c" stroke="#7a0c16" stroke-width="3" stroke-linejoin="round"/>'
    + '<path d="M17 12h29" stroke="#ff8d99" stroke-width="2.4" stroke-linecap="round"/>'),
];
// a reel nobody has spun: a quiet question mark in the reel's own grey
export const SYM_BLANK = V('<path d="M24 24a8 8 0 1 1 11.5 7.2C33.4 32.5 32 34 32 37v1" fill="none" stroke="#b9bec6" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="47" r="3.2" fill="#b9bec6"/>');
// a reel in motion: the strip twice over, so the scroll loops without a seam (.reel .strip in slots.html)
export const SYM_STRIP = '<div class="strip">' + SYM_SVG.concat(SYM_SVG).map((s) => "<i>" + s + "</i>").join("") + "</div>";
// the symbols inside a sentence (the win line, the history, the paytable), one size with the text
export const symLine = (syms, sep = " ") => syms.map((s) => SYM_SVG[s] || SYM_BLANK).join(sep);

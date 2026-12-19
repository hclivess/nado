// THE WALLET'S DRAWN ICONS (#233 — the operator, 2026-12-13: "those emojis are … do proper graphics"). One set: 24×24
// line drawings stroked in the text's own colour (currentColor), so they follow the theme and every OS draws them the
// same — an emoji is clip-art in a different style on every platform. icon(name) returns inline SVG markup;
// tests/test_the_wallet_draws_its_icons_and_shows_no_emoji.mjs fails on a pictographic emoji in the wallet's UI.
const P = {
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>',
  coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/>',
  gift: '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v8h14v-8M12 8v13M12 8c-1.5-3-5-4-5.5-2S9 8 12 8zM12 8c1.5-3 5-4 5.5-2S15 8 12 8z"/>',
  crown: '<path d="M3 8l4.5 4 4.5-7 4.5 7L21 8l-2 11H5L3 8z"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H4v1.5A3.5 3.5 0 0 0 7.5 11M16 6h4v1.5a3.5 3.5 0 0 1-3.5 3.5M12 13v4M8 21h8M9.5 17h5v4h-5z"/>',
  star: '<path d="M12 3l2.8 5.8 6.2.8-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.8L12 3z"/>',
  pin: '<path d="M9 3h6l-1 5 4 4H6l4-4-1-5zM12 12v9"/>',
  mute: '<path d="M6 16h12l-1.5-2v-4a4.5 4.5 0 0 0-9 0v4L6 16zM10 19a2 2 0 0 0 4 0M4 4l16 16"/>',
  chat: '<path d="M4 5h16v11H9l-5 4V5z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14.5 8.5l2 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  hourglass: '<path d="M6 3h12M6 21h12M7 3v2a5 5 0 0 0 10 0V3M7 21v-2a5 5 0 0 1 10 0v2"/>',
  warn: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  pick: '<path d="M4 20l9-9M13 4c4 0 7 3 7 7M9.5 7.5l7 7"/>',
  pen: '<path d="M4 20l4-1L19 8l-3-3L5 16l-1 4zM14 7l3 3"/>',
  book: '<path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4zM5 18a2 2 0 0 1 2-2h12M9 8h6"/>',
  people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M14 15c.9-.6 1.9-1 3-1 2.8 0 4 2 4 5"/>',
  megaphone: '<path d="M3 10v4h3l7 4V6L6 10H3zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8.5 3h7L14 9.5M8.5 3L10 9.5"/>',
  bridge: '<path d="M3 18h18M5 18V10M19 18V10M3 10c3.5-4.5 14.5-4.5 18 0M9 18v-5M15 18v-5"/>',
  swap: '<path d="M7 7h13l-3-3M17 17H4l3 3"/>',
  arrowUp: '<path d="M12 20V4M6 10l6-6 6 6"/>',
  arrowDown: '<path d="M12 4v16M6 14l6 6 6-6"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
  heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  box: '<path d="M4 7l8-4 8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10"/>',
  dot: '<circle cx="12" cy="12" r="2.5"/>',
  chart: '<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/>',
  // the platforms the NADO app ships for (#228 — the operator: "should have os icons included")
  windows: '<path d="M3 5.5l7.5-1v7H3v-6zM12 4.3L21 3v8.5h-9V4.3zM3 12.5h7.5v7L3 18.5v-6zM12 12.5h9V21l-9-1.3v-7.2z" fill="currentColor" stroke="none"/>',
  linux: '<path d="M12 3c-2.2 0-3.5 1.9-3.5 4.4 0 1.4-.3 2.4-1.2 3.7C6 12.8 5 14.6 5 16.4c0 1.3.6 2.1 1.6 2.6.8.4 1.7.8 2.4 1.5.6.6 1.6.5 2-.2.2-.3.6-.5 1-.5s.8.2 1 .5c.4.7 1.4.8 2 .2.7-.7 1.6-1.1 2.4-1.5 1-.5 1.6-1.3 1.6-2.6 0-1.8-1-3.6-2.3-5.3-.9-1.3-1.2-2.3-1.2-3.7C15.5 4.9 14.2 3 12 3z"/><circle cx="10.6" cy="7.6" r=".7" fill="currentColor"/><circle cx="13.4" cy="7.6" r=".7" fill="currentColor"/><path d="M11 9.6l1 .7 1-.7"/>',
  android: '<path d="M6 10a6 6 0 0 1 12 0v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 17v-7zM6 11.5h12M8.5 4.5l1.3 2M15.5 4.5l-1.3 2M3.5 11v5M20.5 11v5"/><circle cx="9.7" cy="9" r=".6" fill="currentColor"/><circle cx="14.3" cy="9" r=".6" fill="currentColor"/>',
  // two playing cards fanned, and a finish flag (poker, #233)
  cards: '<rect x="3.5" y="6" width="10" height="14" rx="1.8" transform="rotate(-12 8.5 13)"/><rect x="10" y="4" width="10" height="14" rx="1.8" transform="rotate(10 15 11)"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  // NADO Pets (#233): its resources, trades, gear and creatures — a resource is a unit beside a number, so it stays drawn
  log: '<path d="M7 7h10M7 17h10M7 7a2.5 5 0 0 0 0 10M17 7a2.5 5 0 0 1 0 10 2.5 5 0 0 1 0-10z"/>',
  rock: '<path d="M3 19l2.5-7L10 7l5 1 4 5 2 6H3z"/><path d="M10 7l1.5 6 4.5 2"/>',
  grain: '<path d="M12 21V9M12 9c-2.5-1-3.5-3-3.5-6 2.5.5 3.5 3 3.5 6zm0 0c2.5-1 3.5-3 3.5-6-2.5.5-3.5 3-3.5 6zM12 14.5c-2.5-1-4-2.5-4-5 2.5.5 4 2.5 4 5zm0 0c2.5-1 4-2.5 4-5-2.5.5-4 2.5-4 5z"/>',
  bolt: '<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12L13 2z"/>',
  sword: '<path d="M20 3h1v1L10 15l-1-1L20 3zM6.5 12.5l5 5M8 16l-4.5 4.5"/>',
  gem: '<path d="M6.5 4h11L21 9l-9 11L3 9l3.5-5zM3 9h18M9.5 4L12 20l2.5-16"/>',
  egg: '<path d="M12 3c-3.6 0-6.5 5.6-6.5 10.2a6.5 6.5 0 0 0 13 0C18.5 8.6 15.6 3 12 3z"/>',
  meat: '<path d="M15.6 3.4a5 5 0 0 1 0 7.1l-3.2 3.2a5 5 0 0 1-7.1-7.1l3.2-3.2a5 5 0 0 1 7.1 0zM12.4 13.7l4.2 4.2"/><circle cx="17.8" cy="19.1" r="1.9"/><circle cx="19.1" cy="17.8" r="1.9"/>',
  tree: '<path d="M12 3l-5 7h3l-4 6h12l-4-6h3zM12 16v5"/>',
  brick: '<rect x="3" y="6" width="18" height="12" rx="1"/><path d="M3 12h18M9 6v6M15 12v6"/>',
  wool: '<path d="M6.5 15.5a3 3 0 0 1-.5-5.9A3 3 0 0 1 11 7a3 3 0 0 1 5 1.5 3 3 0 0 1 .5 7z"/><path d="M8.5 15.5V19M14.5 15.5V19"/><circle cx="19" cy="10.5" r="1.8"/>',
  mountain: '<path d="M2 20l7-12 4 6 3-4 6 10z"/><path d="M7 11.5l2 1.5 2-1.5"/>',
  road: '<path d="M9 3L5 21M15 3l4 18M12 4.5v2.5M12 10.5v3M12 17v3"/>',
  house: '<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5"/>',
  keep: '<path d="M4 21V7h2.5v2.5H9V7h2v2.5h2V7h2v2.5h2.5V7H20v14z"/><path d="M10 21v-4a2 2 0 0 1 4 0v4"/>',
  scroll: '<path d="M8 4h10a2 2 0 0 1 0 4h-1v10a2 2 0 0 1-2 2H5a2 2 0 0 1 0-4h1V6a2 2 0 0 1 2-2z"/><path d="M9.5 9.5h4.5M9.5 13h4.5"/>',
  scales: '<path d="M12 4v16M8 20h8M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  skip: '<path d="M5 6l8 6-8 6zM17 6v12"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  hex: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/>',
  die: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="15" cy="15" r="1.1" fill="currentColor"/>',
  brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3h1V4H9zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3h-1V4h1z"/>',
  // Sovereign's nation, army and arsenal (#233)
  flask: '<path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9"/>',
  rocket: '<path d="M12 2.5c3.5 2.5 5 6.5 4.5 11.5h-9C7 9 8.5 5 12 2.5zM7.5 14L5 18h4M16.5 14l2.5 4h-4M10.5 18h3l-1.5 3.5z"/><circle cx="12" cy="9" r="1.6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  helmet: '<path d="M4 15a8 8 0 0 1 16 0v1H4v-1zM2.5 16h19M12 7v3"/>',
  map: '<path d="M3 6l6-2.5 6 2.5 6-2.5v14.5L15 20.5 9 18l-6 2.5V6zM9 3.5V18M15 6v14.5"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14.5a5 5 0 0 0 8 0M9 9.5h.01M15 9.5h.01"/>',
  pillar: '<path d="M3 9l9-5 9 5H3zM4 21h16M5 9v9M9.5 9v9M14.5 9v9M19 9v9M3.5 18h17"/>',
  ticket: '<path d="M3 7h18v3.5a1.5 1.5 0 0 0 0 3V17H3v-3.5a1.5 1.5 0 0 0 0-3V7zM14 7v10"/>',
  handshake: '<path d="M2 11l4-4 4 2 3-2 3 1 6 4M2 11l4 5 2-1M22 11l-4 5-5 3-3-2M10 9l3 3 2-1M8 15l2 2"/>',
  ufo: '<path d="M8.5 9.5a3.5 3.5 0 0 1 7 0"/><ellipse cx="12" cy="12" rx="9.5" ry="3"/><path d="M8 17.5l-1 2.5M16 17.5l1 2.5M12 18v3"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z"/>',
  hammer: '<path d="M14 6l4 4M5 19l9-9M12 4l3-1 6 6-1 3-2-2-2 2-4-4 2-2-2-2z"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 1 5-4.5l-3 3 .5 2.5 2.5.5 3-3a4 4 0 0 1-4.5 5L8 20a2 2 0 0 1-3-3l9.5-10.5z"/>',
  fire: '<path d="M12 21c-4 0-6.5-2.8-6.5-6.2 0-3.5 2.5-5.3 3.5-8.3 1.5 1.5 2 3 2 4.5 1-1 2-3 1.5-7 3.5 2 7 6 7 10.8 0 3.4-2.5 6.2-7.5 6.2z"/>',
  square: '<rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor" fill-opacity=".35"/>',
};
export function icon(name, size = 16, cls = "ic") {
  const p = P[name] || P.dot;
  return `<svg class="${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}
// AN OPERATING SYSTEM'S OWN LOGO, IN ITS OWN COLOURS, for the app download badges (operator 2026-12-17: "why not add like a
// real icon with the os on it? like every normal software" — "one for each applicable os, shiny badgy app icon"). The
// drawn monochrome glyphs above stay for inline text; these are the marks a person looks for on a download page.
const OS_LOGO = {
  // INVARIANT (2026-12-19, the Windows badge rendered BLANK in the wallet's settings): a logo is plain fills only: no
  // gradient defined once and referenced by its id. appBadges is drawn in several places on one page, so an id repeats and the browser resolves
  // that reference to the FIRST copy, which sat in a hidden card: the gradient painted nothing and the Windows mark vanished
  // while Linux and Android (solid fills) showed. The four panes keep the gradient's look as four solid shades.
  windows: '<rect x="2.5" y="2.5" width="9" height="9" rx=".6" fill="#3ccbf4"/><rect x="12.5" y="2.5" width="9" height="9" rx=".6" fill="#239fe8"/>'
    + '<rect x="2.5" y="12.5" width="9" height="9" rx=".6" fill="#239fe8"/><rect x="12.5" y="12.5" width="9" height="9" rx=".6" fill="#0a6fd8"/>',
  android: '<g stroke="#3ddc84" stroke-width="1.6" stroke-linecap="round"><path d="M7.6 10.2L5.6 6.8M16.4 10.2l2-3.4"/></g>'
    + '<path d="M3.5 18a8.5 8.5 0 0 1 17 0z" fill="#3ddc84"/><circle cx="8.6" cy="14.2" r="1.1" fill="#0b2a18"/><circle cx="15.4" cy="14.2" r="1.1" fill="#0b2a18"/>',
  linux: '<path d="M12 2.4c-2.8 0-4.2 2.3-4.2 5.2 0 1.5-.5 2.6-1.6 4.2C5 13.5 4.5 15.2 4.6 16.9c.1 2 1.8 3.4 3.6 3.5h7.6c1.8-.1 3.5-1.5 3.6-3.5.1-1.7-.4-3.4-1.6-5.1-1.1-1.6-1.6-2.7-1.6-4.2 0-2.9-1.4-5.2-4.2-5.2z" fill="#16181b" stroke="#c9d1da" stroke-width=".6"/>'
    + '<ellipse cx="12" cy="15.4" rx="4.1" ry="4.7" fill="#f4f4f2"/><ellipse cx="10.6" cy="7.1" rx="1" ry="1.3" fill="#fff"/><ellipse cx="13.4" cy="7.1" rx="1" ry="1.3" fill="#fff"/>'
    + '<circle cx="10.8" cy="7.4" r=".45" fill="#111"/><circle cx="13.2" cy="7.4" r=".45" fill="#111"/>'
    + '<path d="M10.2 9.3c.7-.8 2.9-.8 3.6 0-.4 1.1-1.1 1.6-1.8 1.6s-1.4-.5-1.8-1.6z" fill="#f5b800"/>'
    + '<ellipse cx="8.2" cy="20.6" rx="3" ry="1.4" fill="#f5b800"/><ellipse cx="15.8" cy="20.6" rx="3" ry="1.4" fill="#f5b800"/>',
};
export function osLogo(name, size = 30) {
  return `<svg class="os-logo" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${OS_LOGO[name] || ""}</svg>`;
}
// a medal for a podium place: a drawn disc in gold / silver / bronze with its number
export function medal(place, size = 18) {
  const c = ["#e8b923", "#c0c7d1", "#cd7f45"][place - 1];
  if (!c) return "#" + place;
  return `<svg class="ic medal" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="M8 2h8l-2.2 6.5h-3.6z" fill="${c}" opacity=".55"/><circle cx="12" cy="15" r="7" fill="${c}"/>`
    + `<text x="12" y="18.6" text-anchor="middle" font-size="9.5" font-weight="800" fill="#1a1205" font-family="system-ui,sans-serif">${place}</text></svg>`;
}
// a die face 1-6 with its pips drawn: the typed faces (U+2680-2685) are emoji on some systems (#233)
const PIPS = { 1: [[12, 12]], 2: [[8, 8], [16, 16]], 3: [[8, 8], [12, 12], [16, 16]], 4: [[8, 8], [16, 8], [8, 16], [16, 16]],
  5: [[8, 8], [16, 8], [12, 12], [8, 16], [16, 16]], 6: [[8, 7.5], [16, 7.5], [8, 12], [16, 12], [8, 16.5], [16, 16.5]] };
export function dieFace(n, size = 16) {
  return `<svg class="ic die" viewBox="0 0 24 24" width="${size}" height="${size}" aria-label="${n}" role="img"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/>`
    + (PIPS[n] || []).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.7" fill="currentColor"/>`).join("") + "</svg>";
}
export const ICON_NAMES = Object.keys(P);

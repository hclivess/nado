// flags.js — country flags for the network-nodes table: the flag emoji, drawn by a font we serve ourselves.
//
// Why a font: 🇳🇱 and friends are REGIONAL INDICATOR pairs, and Windows ships no flag glyphs for them — it renders the
// two letters, so a Windows user saw "NL". The pages allow no outside host, so no flag CDN either. Until 2026-12-15 the
// flags were hand-drawn SVG, 51 of 249 countries, the rest a letter badge (Slovenia had three peers and no flag). Now
// every country is its emoji in "Twemoji Country Flags" (static/flags.woff2, 78 KB, CC BY 4.0 — static/flags.LICENSE.md),
// whose unicode-range is the regional indicators only, so it touches no other character on the page and every system
// (Windows included) draws all 249 flags the same way.
const FONT = "NADO Flags";
let _faced = false;
function face() {
  if (_faced || typeof document === "undefined") return;
  _faced = true;
  const st = document.createElement("style");
  st.textContent = `@font-face{font-family:"${FONT}";src:url("${new URL("./flags.woff2", import.meta.url).href}") format("woff2");`
    + `font-display:swap;unicode-range:U+1F1E6-1F1FF}`;
  document.head.appendChild(st);
}

/** flagEmoji(cc) -> the two regional indicators for a 2-letter country code, or "" when it is not one */
export function flagEmoji(cc) {
  if (!cc || !/^[A-Za-z]{2}$/.test(cc)) return "";
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1F1E6 + c.charCodeAt(0) - 65));
}

/**
 * flagSvg(cc) -> the country's flag as an inline element (the name is kept for its callers; it is the emoji now, in the
 * flag font, with the system emoji font behind it), or "" for anything that is not a 2-letter code.
 */
export function flagSvg(cc) {
  const e = flagEmoji(cc);
  if (!e) return "";
  face();
  return `<span class="cc-flag" aria-hidden="true" style="font-family:'${FONT}','Apple Color Emoji','Segoe UI Emoji',`
    + `'Noto Color Emoji',sans-serif;font-size:1.1em;line-height:1;vertical-align:-1px">${e}</span>`;
}

/** the fallback for a code that is not two letters: a small badge, so the row still says where it is */
export function ccBadge(cc) {
  if (!cc || cc.length !== 2) return "";
  return `<span style="display:inline-block;padding:0 3px;border-radius:3px;background:rgba(255,255,255,.09);`
    + `font-size:9px;font-weight:700;letter-spacing:.03em;vertical-align:1px">${cc.toUpperCase()}</span>`;
}

/*
 * Look at the pets: contact sheets of the hand-drawn art (static/pets-art/*.js), rendered to PNG with rsvg-convert.
 *   node tools/pets_sheet.mjs <outdir> <batch> [batch…]     every animal of a batch, ten to a sheet, in its own coats
 *   node tools/pets_sheet.mjs <outdir> :<slug> [:slug…]     one animal per picture: large, its other coats, and at 18 px
 * Prints the files written, and names any drawing that leaves the frame the page shows (viewBox 4 4 112 112).
 * The still picture is the drawing at rest; the page adds the blink, breath and wag (static/pets.html).
 */
import "../tests/protocol_hook.mjs";   // serves the relay's /protocol.js to the page modules
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const load = async (p) => import(pathToFileURL(join(ROOT, "static", p)).href);
const G = await load("pets-genes.js"), { HAND_ART } = await load("pets-art-hand.js"), { litAlone } = await load("pets-light.js");
const slugOf = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, "");
// drawing key -> the animal that wears it: its own slug, else its archetype's key (pets.js drawOf: "Pekin Duck" wears `duck`)
const animals = new Map(G.ANIMALS.map((a) => [HAND_ART[slugOf(a.n)] ? slugOf(a.n) : a.a, a]));
const palette = (a) => (G.PALS[a.pal] || G.PALS.poodle);
const [out, ...want] = process.argv.slice(2);
if (!out || !want.length) { console.error("usage: node tools/pets_sheet.mjs <outdir> <batch|:slug> …"); process.exit(2); }
mkdirSync(out, { recursive: true });
const BG = "#141b24";
const cell = (inner, x, y, s) => `<svg x="${x}" y="${y}" width="${s}" height="${s}" viewBox="4 4 112 112">${inner}</svg>`;
const text = (t, x, y, s = 15) => `<text x="${x}" y="${y}" font-size="${s}" fill="#cfd8e3" text-anchor="middle" font-family="sans-serif">${t}</text>`;
const png = (svg, file) => { const f = file + ".svg"; writeFileSync(f, svg);
  try { execFileSync("rsvg-convert", ["-o", file, f]); } finally { rmSync(f, { force: true }); } };
const draw = (slug, coat) => litAlone(HAND_ART[slug], coat);   // lit as the page shows it

// painted pixels outside the frame: render the drawing on a wider canvas and read the alpha of the margin
function overflow(slug, a) {
  const f = join(out, `.frame-${process.pid}-${slug}.png`);
  png(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-36 -36 192 192" width="192" height="192">${draw(slug, palette(a)[0])}</svg>`, f);
  const b = readFileSync(f); rmSync(f, { force: true });
  let p = 8, idat = [], w = 0, h = 0;
  while (p < b.length) { const n = b.readUInt32BE(p), t = b.toString("latin1", p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
    if (t === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[9] !== 6) return "?"; }
    if (t === "IDAT") idat.push(d); p += 12 + n; }
  const raw = inflateSync(Buffer.concat(idat)), row = w * 4, px = Buffer.alloc(h * row);
  for (let y = 0; y < h; y++) { const ft = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) { const v = raw[y * (row + 1) + 1 + i], A = i >= 4 ? px[y * row + i - 4] : 0, B = y ? px[(y - 1) * row + i] : 0,
      C = i >= 4 && y ? px[(y - 1) * row + i - 4] : 0, q = A + B - C, pa = Math.abs(q - A), pb = Math.abs(q - B), pc = Math.abs(q - C);
      px[y * row + i] = v + [0, A, B, (A + B) >> 1, pa <= pb && pa <= pc ? A : pb <= pc ? B : C][ft]; } }
  let x0 = 999, y0 = 999, x1 = -999, y1 = -999;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * row + x * 4 + 3] > 40) {
    x0 = Math.min(x0, x - 36); x1 = Math.max(x1, x - 35); y0 = Math.min(y0, y - 36); y1 = Math.max(y1, y - 35); }
  return x0 < 4 || y0 < 4 || x1 > 116 || y1 > 116 ? `x ${x0}..${x1}, y ${y0}..${y1}` : "";
}

for (const w of want) {
  if (w.startsWith(":")) {
    const slug = w.slice(1), a = animals.get(slug);
    if (!a || !HAND_ART[slug]) { console.log(`no animal "${slug}"`); continue; }
    const P = palette(a), S = 620; let s = cell(draw(slug, P[0]), 0, 0, S);
    P.slice(1, 7).forEach((c, i) => { s += cell(draw(slug, c), S + (i % 2) * 200, Math.floor(i / 2) * 200, 200); });
    s += cell(draw(slug, P[0]), S + 10, S - 18, 18) + cell(draw(slug, P[0]), S + 60, S - 40, 40);
    const f = join(out, slug + ".png");
    png(`<svg xmlns="http://www.w3.org/2000/svg" width="${S + 400}" height="${S + 26}"><rect width="100%" height="100%" fill="${BG}"/>${s}${text(a.n, S / 2, S + 18)}</svg>`, f);
    console.log(f); const o = overflow(slug, a); if (o) console.log(`  LEAVES THE FRAME ${slug}: ${o}`);
    continue;
  }
  const mod = await load(`pets-art/${w}.js`), art = Object.entries(mod).find(([k]) => k.startsWith("ART_"))[1];
  const slugs = Object.keys(art), S = 280;
  for (let p = 0; p * 10 < slugs.length; p++) {
    const part = slugs.slice(p * 10, p * 10 + 10); let s = "";
    part.forEach((slug, i) => { const a = animals.get(slug), x = (i % 5) * S, y = Math.floor(i / 5) * (S + 24);
      if (!a) { s += text(slug + " (no such animal)", x + S / 2, y + S / 2); return; }
      if (HAND_ART[slug] !== art[slug]) console.log(`  SHADOWED ${slug}: another batch draws it`);
      s += cell(draw(slug, palette(a)[i % palette(a).length]), x, y, S) + text(`${a.n}  :${slug}`, x + S / 2, y + S + 14);
      const o = overflow(slug, a); if (o) console.log(`  LEAVES THE FRAME ${slug}: ${o}`); });
    const f = join(out, `${w}-${p + 1}.png`);
    png(`<svg xmlns="http://www.w3.org/2000/svg" width="${S * 5}" height="${(S + 24) * Math.ceil(part.length / 5)}"><rect width="100%" height="100%" fill="${BG}"/>${s}</svg>`, f);
    console.log(f);
  }
}

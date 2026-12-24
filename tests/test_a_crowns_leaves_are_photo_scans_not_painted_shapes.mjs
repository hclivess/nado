// A CROWN'S LEAVES ARE PHOTO SCANS, NOT PAINTED SHAPES.
//
// Operator 2026-11-25: "trees liok like 2002 garbage", "yours looks like some fucking Nintendo ripoff. the reference looks
// real". Every crown's leaves were vector shapes drawn by code (land.js paintLeaves): flat fills and a drawn midrib, a
// cartoon however they were tinted. The broadleaf and birch clusters are now built from scans of real leaves (ambientCG
// LeafSet009, CC0) and, since 2026-12-23, the conifer's branch from photographed fir sprays (Poly Haven fir_tree_01, CC0), by
// tools/land_leaves.py into static/vendor/leaves/leaves.png. Pinned:
//   1. SOURCE.txt states the CC0 licence and the source, and the PNG's bytes hash to its recorded SHA-256;
//   2. the PNG is three tiles in a row, 1536 x 512 RGBA, each full of leaves (coverage), with a scan's detail — the
//      colour varies inside a leaf, where a painted shape is one flat fill (fine-grained contrast measured on covered pixels);
//   3. the page loads it into the leaf atlas's first three tiles (paintLeaves), the painted ones only as the fallback, and the
//      far forest's bake waits for it, so the far cards are pictures of the scanned crowns.
//
// Run: node tests/test_a_crowns_leaves_are_photo_scans_not_painted_shapes.mjs
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

// 1. licence, source, bytes
const dir = join(ROOT, "static", "vendor", "leaves"), src = readFileSync(join(dir, "SOURCE.txt"), "utf8");
const png = readFileSync(join(dir, "leaves.png")), sha = createHash("sha256").update(png).digest("hex");
ok(/CC0 1\.0 Universal \(public domain\)/.test(src) && /ambientcg\.com/.test(src) && /LeafSet009/.test(src) && /polyhaven\.com/.test(src) && /fir_tree_01/.test(src), "SOURCE.txt names the CC0 scans (ambientCG LeafSet009, Poly Haven fir_tree_01)");
ok(new RegExp(`^leaves\\.png ${sha}$`, "m").test(src), `the PNG's bytes are the recorded ones (sha256 ${sha.slice(0, 12)}…)`);

// 2. the atlas row: size, coverage, a scan's grain — decoded here, in Node (CI's machines have no Pillow: the first version read
// the PNG through python3 -c "from PIL …" and died there, exit 1 with nothing checked, 2026-11-25)
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0, bd = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; }
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (bd !== 8 || ct !== 6) return { w, h, mode: `bit depth ${bd}, colour type ${ct}` };
  const raw = inflateSync(Buffer.concat(idat)), bpp = 4, stride = w * bpp, px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[o + x - bpp] : 0, b = y ? px[o - stride + x] : 0, c = x >= bpp && y ? px[o - stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[o + x] = v & 255;
    }
  }
  return { w, h, mode: "RGBA", px };
}
const img = decodePng(png);
ok(img.w === 1536 && img.h === 512 && img.mode === "RGBA", `the PNG is three tiles in a row, 1536 x 512 RGBA (${img.w} x ${img.h} ${img.mode})`);
for (const [t, name] of [[0, "broadleaf"], [1, "birch"], [2, "conifer"]]) {
  let cov = 0, n = 0, dsum = 0, dn = 0;
  if (img.px) for (let y = 0; y < img.h; y += 2) for (let x = t * 512; x < (t + 1) * 512 - 2; x += 2) {
    const i = (y * img.w + x) * 4; n++;
    if (img.px[i + 3] > 200) { cov++; const j = i + 8; if (img.px[j + 3] > 200) { dsum += Math.abs(img.px[i + 1] - img.px[j + 1]); dn++; } }
  }
  const coverage = n ? cov / n : 0, grain = dn ? dsum / dn : 0;
  // (a cluster is BRANCH SPRAYS with sky between them, not a disc — 2026-11-25: discs read as a crown of rosettes at 60 m — so a
  // quarter of the tile is leaves; the crown's many overlapping cards fill it, as the vale photographs check)
  ok(coverage > 0.25, `the ${name} tile is full of leaves (${(coverage * 100).toFixed(0)} % covered)`);
  // a painted shape is one flat fill: neighbouring covered pixels differ by ~0 except at its edges; a scan's veins and blemishes
  ok(grain > 2.5, `…and has a scan's grain, the colour varying inside a leaf (mean step ${grain.toFixed(1)} of 255)`);
}

// 3. the page's use
const page = readFileSync(join(ROOT, "static", "land.js"), "utf8");
const pl = page.slice(page.indexOf("function paintLeaves() {"), page.indexOf("// WATER: lakes and the sea"));
// (the page's own loader, run on a stand-in image whose every texel names its tile and place)
{
  const S = 1024, T = 512, out = new Uint8Array(S * S * 4).fill(9);
  const body = pl.slice(pl.indexOf("  tex.userData.ready = new Promise("), pl.lastIndexOf("  return tex;"));
  const at = (t, x, y) => [t + 1, x >> 1, y >> 1, 255];
  const document = { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: (x0, y0, w, h) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(at(Math.floor((x0 + x) / T), (x0 + x) % T, y0 + y), (y * w + x) * 4);
    return { data };
  } }) }) };
  let done = 0, asked = "";
  const tex = { userData: {} };
  class Image { set src(v) { asked = v; queueMicrotask(() => this.onload()); } }
  new Function("tex", "out", "S", "T", "document", "Image", "done", body)(tex, out, S, T, document, Image, () => done++);
  const settled = await tex.userData.ready;
  const place = [[0, 0], [T, 0], [0, T]];
  let wrong = 0;
  for (let t = 0; t < 3; t++) for (let y = 0; y < T; y += 37) for (let x = 0; x < T; x += 41) {
    const i = ((place[t][1] + y) * S + place[t][0] + x) * 4;
    if (at(t, x, y).some((v, k) => out[i + k] !== v)) wrong++;
  }
  ok(asked === "/static/vendor/leaves/leaves.png" && settled === true && done === 1 && !wrong, `the loader puts each scanned tile in its place in the atlas and refreshes the texture (${wrong} texels wrong)`);
  ok(out[(700 * S + 700) * 4] === 9, "…and the painted palm in the fourth tile stands");
}
ok(/leaves\.userData\.ready = leafTex\.userData\.ready;/.test(page)
  && /if \(matLeaves && matLeaves\.userData\.ready\) await Promise\.race\(\[matLeaves\.userData\.ready, new Promise\(\(r\) => setTimeout\(r, 8000\)\)\]\);/.test(page),
  "the far forest's bake waits for the scans (8 s at most), so the far cards are pictures of the scanned crowns");
// 4. A FLAT CARD, NOT A ROSETTE (2026-11-30): the builder darkened a cluster's heart to 0.66 of its rim, so every card was a
// dark-hearted rosette stamped over the crown (its 8 px light step 16.0 against the Chlorophyll shot's 9.5); the crown's own
// shade gives the volume, and the broadleaf tile's heart is now within ~0.8 of its rim (the crown measured 14.5)
{
  let hs = 0, hn = 0, rs = 0, rn = 0;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const i = (y * img.w + x) * 4;
    if (img.px[i + 3] <= 128) continue;
    const L = (img.px[i] + img.px[i + 1] + img.px[i + 2]) / 3, r = Math.hypot(x - 256, y - 256);
    if (r < 90) { hs += L; hn++; } else if (r > 150 && r < 230) { rs += L; rn++; }
  }
  const ratio = (hs / hn) / (rs / rn);
  ok(ratio >= 0.78, `4. a broadleaf card is near flat, not a dark-hearted rosette: its heart ${ratio.toFixed(2)} of its rim's light (was 0.66)`);
}
// 5. LEAVES STAND APART, NOT IN STACKS OF COINS (2026-12-23): laid flat on and packed along the twig, round leaves read as green
// coins. Each card is now a full branch end
// of tilted leaves on their stems, and the conifer's covers its card at every mip level, as the painted spray had to.
{
  const { alphaMips } = await import(join(ROOT, "static", "land-forest.js"));
  const levels = alphaMips(new Uint8Array(img.px), img.w, img.h, 3, 1, 0.42, true).slice(0, 5);
  for (const [t, name, least] of [[0, "broadleaf", 0.4], [1, "birch", 0.4], [2, "conifer", 0.4]]) {
    const cover = levels.map(({ data, width, height }) => {
      const w = width / 3; let n = 0;
      for (let y = 0; y < height; y++) for (let x = Math.round(t * w); x < Math.round((t + 1) * w); x++) n += data[(y * width + x) * 4 + 3] > 107;
      return n / (w * height);
    });
    ok(cover.every((c) => c >= least), `5. the ${name} card is a full branch end at every mip level (${cover.map((c) => c.toFixed(2)).join(" ")}; the coins covered 0.32 and 0.28)`);
  }
}
// 6. A TWIG RENDERS BROWN: LEAF_WARM multiplies red by 3.8, and a twig painted brown came out bright red
{
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const warm = JSON.parse(page.match(/LEAF_WARM = (\[[^\]]+\])/)[1]), hex = pl.match(/const TWIG = "#(\w{6})"/)[1];
  const c = [0, 2, 4].map((i, k) => lin(parseInt(hex.slice(i, i + 2), 16)) * warm[k]);
  ok(c[0] / c[1] > 1.2 && c[0] / c[1] < 2.6 && c[1] > c[2], `6. a twig's lit colour is a brown: red ${(c[0] / c[1]).toFixed(2)} of its green (bright red was 6)`);
}
// 7. A CARD HAS DEPTH (2026-12-23, photographed inside a wood): two full layers of leaves at nearly one light filled the card
// to an even mat, and a crown read as sheets of leaf-print cloth. Lit shoots now stand in front of shaded ones: over 16-texel
// blocks full of leaves, the darkest tenth has under 0.4 of the light of the brightest (the mat: broadleaf 0.61, birch 0.66).
for (const [t, name] of [[0, "broadleaf"], [1, "birch"]]) {
  const light = [];
  for (let by = 0; by < 32; by++) for (let bx = 0; bx < 32; bx++) {
    let sum = 0, n = 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = ((by * 16 + y) * img.w + t * 512 + bx * 16 + x) * 4;
      if (img.px[i + 3] > 128) { sum += (img.px[i + 1] / 255) ** 2.2; n++; }
    }
    if (n > 200) light.push(sum / n);
  }
  light.sort((x, y) => x - y);
  const depth = light[Math.floor(light.length * 0.1)] / light[Math.floor(light.length * 0.9)];
  ok(light.length > 200 && depth < 0.4, `7. the ${name} card has depth: its shaded shoots ${depth.toFixed(2)} of its lit ones' light`);
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

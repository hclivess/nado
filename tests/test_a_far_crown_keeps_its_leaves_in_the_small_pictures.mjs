// A FAR CROWN KEEPS ITS LEAVES IN THE SMALL PICTURES (2026-12-23): the GPU's own mip levels average coverage, so a sparse
// crown sank under the alpha cut a few levels down while its solid trunk stayed, and a far wood read as rows of dark posts.
// land-forest.js alphaMips holds each tile's drawn share at every level. Run on the shipped leaf atlas and on a sparse crown.
//
// Run: node tests/test_a_far_crown_keeps_its_leaves_in_the_small_pictures.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { alphaMips } = await import(join(ROOT, "static", "land-forest.js"));
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const share = (l, cols, rows, t, cut) => {
  const w = l.width / cols, h = l.height / rows, x0 = (t % cols) * w, y0 = Math.floor(t / cols) * h;
  let n = 0; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (l.data[(y * l.width + x) * 4 + 3] / 255 > cut) n++;
  return n / (w * h);
};
// two tiles side by side: a sparse crown (a fifth of its texels, scattered) and a solid one
const N = 256, W = 2 * N, px = new Uint8Array(W * N * 4);
let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
for (let y = 0; y < N; y++) for (let x = 0; x < W; x++) if (x >= N ? y > 40 : R() < 0.2) px.set([40, 90, 30, 255], (y * W + x) * 4);
const before = px.slice(), cut = 0.4, L = alphaMips(px, W, N, 2, 1, cut, false);
ok(L.length === 10 && L.at(-1).width === 1 && L.at(-1).height === 1 && L.every((l) => l.data.length === l.width * l.height * 4), "a full chain, down to one texel");
// what the plain average keeps of the sparse crown, three levels down
let plain = 0; for (let y = 0; y < N; y += 8) for (let x = 0; x < N; x += 8) { let a = 0; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) a += before[((y + j) * W + x + i) * 4 + 3]; if (a / 64 / 255 > cut) plain++; }
ok(plain / 1024 < 0.02, `averaged, the sparse crown is gone three levels down (${(plain / 10.24).toFixed(1)} % drawn)`);
for (const [t, name] of [[0, "sparse"], [1, "solid"]]) {
  const want = share(L[0], 2, 1, t, cut), got = [1, 2, 3, 4, 5].map((k) => share(L[k], 2, 1, t, cut));
  ok(got.every((g) => Math.abs(g - want) < 0.08), `the ${name} crown keeps its share, ${want.toFixed(2)}, at every level (${got.map((g) => g.toFixed(2)).join(" ")})`);
}
ok(L.every((l) => { for (let i = 0; i < l.data.length; i += 4) if (Math.abs(l.data[i] - 40) > 1 || Math.abs(l.data[i + 1] - 90) > 1) return false; return true; }),
  "no black is blended in: every texel, clear ones too, carries the leaves' colour");
ok(before.every((v, i) => i % 4 !== 3 || v === px[i]), "the full-size picture's coverage is untouched");
// an average of light, not of its sRGB code: black and white leaves make the lighter grey
const bw = new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
ok(alphaMips(bw, 2, 2, 1, 1, cut, true)[1].data[0] === 188, "an sRGB atlas is averaged in linear light");
const page = readFileSync(join(ROOT, "static", "land.js"), "utf8");
ok((page.match(/tex\.mipmaps = Forest\.alphaMips\(/g) || []).length === 2, "the near leaves and the far forest's pictures both use it");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

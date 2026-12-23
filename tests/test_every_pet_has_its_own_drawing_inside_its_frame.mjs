/*
 * Every pet has its own drawing, and the whole of it is inside the frame the page shows.
 * Before the art review of 2026-12-23, 292 of the 1,008 drawings were cut off by the frame, five animals were drawn
 * twice (the later batch silently won), and 400 lines of shared body art no animal used any more shipped with the page.
 * Pinned:
 *   - every animal of the roster resolves to a drawing, as pets.js resolves it; no drawing is unused or drawn in two batches;
 *   - no two animals share a drawing, and a coat changes it (a pet's coat is what its owner bred);
 *   - a drawing is a pure function of its coat, well-formed, and carries no text, id, filter, script or outside link;
 *   - its moving parts use only classes pets.html animates, and never sit on an element with its own `transform`
 *     (the CSS transform would replace it and the part would jump);
 *   - nothing painted leaves 4..116 (checked where rsvg-convert is installed; tools/pets_sheet.mjs measures it).
 * Run: node tests/test_every_pet_has_its_own_drawing_inside_its_frame.mjs
 */
import "./protocol_hook.mjs";   // pets-genes.js reads the relay's /protocol.js
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const load = (p) => import(pathToFileURL(join(ROOT, "static", p)).href);
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const few = (a) => (a.length ? `: ${a.length} — ${a.slice(0, 5).join(", ")}` : "");

const G = await load("pets-genes.js"), { HAND_ART } = await load("pets-art-hand.js");
const page = readFileSync(join(ROOT, "static/pets.html"), "utf8"), js = readFileSync(join(ROOT, "static/pets.js"), "utf8");
ok(js.includes("const drawOf = (a) => HAND_ART[petSlug(a.n)] || HAND_ART[a.a];"), "pets.js resolves a drawing by name, then by body kind");
const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, "");
const keyOf = (a) => (HAND_ART[slug(a.n)] ? slug(a.n) : a.a);

const missing = G.ANIMALS.filter((a) => typeof HAND_ART[keyOf(a)] !== "function").map((a) => a.n);
ok(!missing.length, `every animal of the roster has a drawing (${G.ANIMALS.length})${few(missing)}`);
const worn = new Map();
for (const a of G.ANIMALS) worn.set(keyOf(a), [...(worn.get(keyOf(a)) || []), a.n]);
const shared = [...worn.values()].filter((n) => n.length > 1).map((n) => n.join(" = "));
ok(!shared.length, `no two animals wear one drawing${few(shared)}`);
const unused = Object.keys(HAND_ART).filter((k) => !worn.has(k));
ok(!unused.length, `no drawing is unused${few(unused)}`);

const batches = readdirSync(join(ROOT, "static/pets-art")).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3));
const home = new Map(), twice = [];
for (const b of batches) for (const [name, art] of Object.entries(await load(`pets-art/${b}.js`))) if (name.startsWith("ART_"))
  for (const k of Object.keys(art)) { if (home.has(k)) twice.push(`${k} (${home.get(k)}, ${b})`); home.set(k, b); }
ok(!twice.length, `no animal is drawn in two batches${few(twice)}`);
ok(home.size === Object.keys(HAND_ART).length, `every batch file is merged (${home.size} drawn, ${Object.keys(HAND_ART).length} merged)`);

const bad = { broken: [], forbidden: [], impure: [], coatless: [], unanimated: [], jumps: [] }, seen = new Map(), same = [];
const wellFormed = (m) => {   // the markup's own tags close in order
  const open = [];
  const rest = m.replace(/<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"<>]*")*)\s*(\/?)>/g, (_, close, tag, _attrs, self) => {
    if (close) { if (open.pop() !== tag) open.push("!"); } else if (!self) open.push(tag);
    return ""; });
  return !open.length && !/[<>]/.test(rest) && !rest.trim();
};
for (const a of G.ANIMALS) {
  const k = keyOf(a), coats = G.PALS[a.pal], m = HAND_ART[k](coats[0]);
  if (/NaN|undefined|null|Infinity|\[object/.test(m) || !wellFormed(m)) bad.broken.push(k);
  if (/<(text|script|style|filter|defs|use|image|foreignObject)\b|\s(id|href|on\w+)=|url\(/i.test(m)) bad.forbidden.push(k);
  if (HAND_ART[k](coats[0]) !== m) bad.impure.push(k);
  if (HAND_ART[k]({ ...coats[0], body: "#123456", shade: "#345678", line: "#56789a" }) === m) bad.coatless.push(k);
  for (const [tag, cls] of m.matchAll(/<[a-zA-Z]+[^>]*\sclass="([^"]*)"[^>]*>/g)) {
    if (/\stransform=/.test(tag)) bad.jumps.push(k);
    for (const c of cls.split(/\s+/)) if (!page.includes(`.${c}{animation`)) bad.unanimated.push(`${k}.${c}`);
  }
  if (seen.has(m)) same.push(`${k} = ${seen.get(m)}`); seen.set(m, k);
}
ok(!bad.broken.length, `every drawing is well-formed markup with real numbers${few(bad.broken)}`);
ok(!bad.forbidden.length, `no drawing carries text, ids, filters, scripts or links${few(bad.forbidden)}`);
ok(!bad.impure.length, `a drawing is a pure function of its coat${few(bad.impure)}`);
ok(!bad.coatless.length, `every drawing shows the coat${few(bad.coatless)}`);
ok(!bad.unanimated.length, `every moving part has an animation in pets.html${few(bad.unanimated)}`);
ok(!bad.jumps.length, `no moving part has a transform of its own${few(bad.jumps)}`);
ok(!same.length, `no two drawings are identical${few(same)}`);

// the light (pets-light.js): one for all, and no coat may disappear into the page
const { lit, litAlone, seenOnDark } = await load("pets-light.js");
const L = (h) => { const n = parseInt(h.slice(1), 16); return ((n >> 16) * 3 + ((n >> 8) & 255) * 6 + (n & 255)) / 2550; };
const bg = L((page.match(/--elev:(#[0-9a-f]{6})/i) || [])[1] || "#131a23");
const coats = Object.values(G.PALS).flat(), dim = coats.filter((c) => Math.max(L(seenOnDark(c).line), L(c.body)) - bg < .1).map((c) => c.name);
ok(!dim.length, `every coat has a body or an outline that stands out from the page (${coats.length})${few(dim)}`);
ok(coats.every((c) => { const s = seenOnDark(c); return s.body === c.body && s.shade === c.shade && s.name === c.name; }), "the outline is all that changes: a coat keeps its name and colours");
const flat = [], loose = [];
for (const a of G.ANIMALS) { const k = keyOf(a), { inner, colours } = lit(HAND_ART[k], G.PALS[a.pal][0]), alone = litAlone(HAND_ART[k], G.PALS[a.pal][0]);
  if (!colours.size) flat.push(k);
  const used = new Set([...inner.matchAll(/url\(#lit([0-9a-f]{6})\)/g)].map((m) => "#" + m[1]));
  if (used.size !== colours.size || [...used].some((c) => !colours.has(c) || !alone.includes(`id="lit${c.slice(1)}"`))) loose.push(k); }
ok(!flat.length, `every drawing stands in the light${few(flat)}`);
ok(!loose.length, `every gradient a drawing uses is defined${few(loose)}`);
ok(!/drawOf\([^()]*(\([^()]*\))?[^()]*\)\((?!seenOnDark)/.test(js), "pets.js hands no coat to a drawing past the light");

if (spawnSync("rsvg-convert", ["--version"]).status !== 0) console.log("skip the frame check: rsvg-convert is not installed");
else {
  const out = mkdtempSync(join(tmpdir(), "nado-test-pets-"));
  try {
    const said = execFileSync("node", [join(ROOT, "tools/pets_sheet.mjs"), out, ...batches], { encoding: "utf8", maxBuffer: 1 << 26 });
    const cut = said.split("\n").filter((l) => /LEAVES THE FRAME/.test(l)).map((l) => l.trim());
    ok(!cut.length && /-1\.png/.test(said), `the frame cuts no drawing${few(cut)}`);
  } finally { rmSync(out, { recursive: true, force: true }); }
}
console.log(fails ? `${fails} FAILED` : "ALL PASS — every pet is drawn once, in its own coat, inside its frame");
process.exit(fails ? 1 : 0);

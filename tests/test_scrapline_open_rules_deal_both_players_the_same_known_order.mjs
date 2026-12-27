/*
 * #249: a Scrapline table opened under the OPEN rules (contract field rv = 2) is decided by the players' choices alone.
 * The table id fixes all nine rounds of offers, the same for both players, so both can be read before anyone stakes.
 *
 *   1. block hashes on the records change nothing, and a pending one (null) does not hold the replay up;
 *   2. the offer each player gets in round r IS openOffer(id, r);
 *   3. full self-play games stay clean;
 *   4. a table opened before the change replays exactly as under the engine from before it (git b68d8153).
 * Run: node tests/test_scrapline_open_rules_deal_both_players_the_same_known_order.mjs
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const C = await import("../static/scrapline-engine.js");

const prng = (seed) => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); };

let fails = 0;
const ck = (n, c) => { console.log((c ? "PASS  " : "FAIL  ") + n); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const qOf = (g, i) => BigInt(g) * 1000003n + BigInt(i) * 7919n + 987654321987654321n;
// everything the page and the settlement read; seeds (_q, pendq) are carried by a replay but are not part of the game
const snap = (st) => JSON.stringify(st, (k, v) => (k === "_q" || k === "pendq" ? undefined : typeof v === "bigint" ? String(v) : v));

function scrapGame(E, g, openId, seed) {
  const rnd = prng(seed), recs = [], kh = openId != null ? null : qOf(g, -1), offers = [[], []];
  const st = E.init(g, kh, openId);
  while (!st.over && !st.corrupt) {
    const cand = [0, 1].filter((p) => st.ps[p].round < E.ROUNDS), p = cand[Math.floor(rnd() * cand.length)];
    offers[p].push(E.offerFor(st, p));
    const enc = rnd() < 0.12 ? E.encMove(2, 0) : E.encMove(1, Math.floor(rnd() * 3) + 4 * Math.floor(rnd() * E.SLOTS));
    const q = openId != null ? undefined : qOf(g, recs.length);
    st._q = q; E.applyMove(st, p + 1, enc);
    recs.push({ enc, side: p + 1, q });
  }
  return { st, recs, kh, offers };
}

// ---- Scrapline
{
  let clean = true, same = true, free = true, pend = true;
  for (let i = 0; i < 60; i++) {
    const g = 6000 + i, { st, recs, offers } = scrapGame(C, g, g, 11 + i * 613), all = C.openOffers(g);
    if (st.corrupt || !st.over || ![1, 2, 3].includes(st.result)) clean = false;
    if (!eq(offers[0], all) || !eq(offers[1], all) || all.length !== C.ROUNDS) same = false;
    const r1 = C.replay(g, null, recs, g);
    if (snap(C.replay(g, 9n, recs.map((r, j) => ({ ...r, q: qOf(3, j) })), g)) !== snap(r1) || r1.result !== st.result) free = false;
    const p = C.replay(g, null, recs.map((r) => ({ ...r, q: null })), g);
    if (p.blocked || snap(p) !== snap(r1)) pend = false;
  }
  ck("Scrapline: 60 open drafts are clean and end in a result", clean);
  ck("Scrapline: both players get openOffer(id, r) in every round", same);
  ck("Scrapline: block hashes on the records change nothing", free);
  ck("Scrapline: a pending block does not hold the replay", pend);
  ck("Scrapline: another table has other offers", !eq(C.openOffers(1), C.openOffers(2)));
  // the same choices make the same machine: nothing but the draft separates the two sides
  const st = C.init(7, null, 7);
  for (let r = 0; r < C.ROUNDS; r++) for (const s of [1, 2]) C.applyMove(st, s, C.encMove(1, (r % 3) + 4 * (r % C.SLOTS)));
  ck("Scrapline: identical drafts build identical machines", st.over && !st.corrupt && eq(st.ps[0].gear, st.ps[1].gear) && st.ps[0].maxhp === st.ps[1].maxhp);
}

// ---- tables opened before the change
{
  // safe.directory: the pre-push hook runs this under a fresh HOME, where git refuses a checkout another account owns
  const git = (a, cwd) => execSync("git -c safe.directory=* " + a, { cwd, maxBuffer: 1 << 26 }).toString();
  const root = git("rev-parse --show-toplevel", path.dirname(new URL(import.meta.url).pathname)).trim();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openlegacy-"));
  const old = async (name) => {
    const src = git(`show b68d8153:static/${name}.js`, root)
      .replace(/from "\.\/([\w-]+\.js)"/g, (_, f) => "from " + JSON.stringify("file://" + path.join(root, "static", f)));
    fs.writeFileSync(path.join(dir, name + ".mjs"), src);
    return import(path.join(dir, name + ".mjs"));
  };
  try {
    const C0 = await old("scrapline-engine");
    let b = true;
    for (let i = 0; i < 8; i++) {
      const g = 7000 + i;
      const c = scrapGame(C0, g, null, 5 + i * 331);
      if (snap(C0.replay(g, c.kh, c.recs)) !== snap(C.replay(g, c.kh, c.recs))) b = false;
    }
    ck("Scrapline: an earlier table replays exactly as under the old engine", b);
    ck("an earlier table still waits for its block", C.replay(1, null, []).blocked === true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
console.log(fails ? "FAILURES: " + fails : "ALL PASS");
process.exit(fails ? 1 : 0);

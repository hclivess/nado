/*
 * #249: a Stormhold or Scrapline table opened under the OPEN rules (contract field rv = 2) is decided by the players'
 * choices alone. The table id fixes the kingdom and every shuffle (Stormhold) and all nine rounds of offers (Scrapline),
 * the same for both players, so both can be read before anyone stakes.
 *
 *   1. block hashes on the records change nothing, and a pending one (null) does not hold the replay up;
 *   2. Stormhold: both players open on the same hand; the same discards come back as the same deck; upcoming() lists the
 *      cards really drawn next; a hidden-hands commit is ignored;
 *   3. Scrapline: the offer each player gets in round r IS openOffer(id, r);
 *   4. full self-play games stay clean;
 *   5. a table opened before the change replays exactly as under the engine from before it (git b68d8153).
 * Run: node tests/test_stormhold_and_scrapline_open_rules_deal_both_players_the_same_known_order.mjs
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prng, randomMove } from "./stormhold_bot.mjs";
const S = await import("../static/stormhold-engine.js");
const C = await import("../static/scrapline-engine.js");

let fails = 0;
const ck = (n, c) => { console.log((c ? "PASS  " : "FAIL  ") + n); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const qOf = (g, i) => BigInt(g) * 1000003n + BigInt(i) * 7919n + 987654321987654321n;
// everything the page and the settlement read; seeds (_q, pendq) are carried by a replay but are not part of the game
const snap = (st) => JSON.stringify(st, (k, v) => (k === "_q" || k === "pendq" ? undefined : typeof v === "bigint" ? String(v) : v));

function stormGame(E, g, openId, seed, cap = 700) {
  const rnd = prng(seed), recs = [], kh = openId != null ? null : qOf(g, -1);
  const st = E.init(g, kh, 0, null, openId);
  while (!st.over && !st.corrupt && recs.length < cap) {
    const mv = randomMove(st, rnd), q = openId != null ? undefined : qOf(g, recs.length);
    st._q = q; E.applyMove(st, mv.side, mv.enc);
    recs.push({ enc: mv.enc, side: mv.side, q });
  }
  return { st, recs, kh };
}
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

// ---- Stormhold
{
  const a = S.init(4242, null, 0, null, 4242), b = S.init(4242, 77n, 0, { pov: 0 }, 4242);
  ck("Stormhold: both players open on the same hand and the same deck", eq(a.ps[0].hand, a.ps[1].hand) && eq(a.ps[0].deck, a.ps[1].deck) && a.ps[0].hand.length === 5);
  ck("Stormhold: a hidden-hands commit and a block hash change nothing", snap(a) === snap(b) && !b.hidden);
  ck("Stormhold: the kingdom is openKingdom(id), ten different piles", eq(a.kingdom.slice().sort(), S.openKingdom(4242, 0).slice().sort()) && new Set(a.kingdom).size === 10);
  ck("Stormhold: another table is another deal", !eq(a.kingdom, S.init(4243, null, 0, null, 4243).kingdom));
  ck("Stormhold: an upper-32-bit table id keeps its own deal", !eq(S.openKingdom(4294967295, 0), S.openKingdom(4294967294, 0)));
  // the same discards, gathered in another order, come back as the same deck: only WHAT you bought matters
  const x = structuredClone(a), y = structuredClone(a);
  x.ps[0].disc = [1, 2, 2, 5, 3]; y.ps[1].disc = [5, 2, 3, 1, 2];
  ck("Stormhold: equal discards reshuffle to the same deck for either player", eq(S.upcoming(x, 0).after, S.upcoming(y, 1).after) && S.upcoming(x, 0).after.length === 5);

  let clean = 0, over = 0, free = true, pend = true, listed = true, hands = 0;
  const N = 12;
  for (let i = 0; i < N; i++) {
    const g = 5000 + i, { st, recs } = stormGame(S, g, g, 31 + i * 977);
    if (!st.corrupt) clean++; else console.log("   ", g, st.corruptWhy);
    if (st.over) over++;
    if (snap(S.replay(g, 5n, recs.map((r, j) => ({ ...r, q: qOf(99, j) })), 0, null, g)) !== snap(S.replay(g, null, recs, 0, null, g))) free = false;
    const p = S.replay(g, null, recs.map((r) => ({ ...r, q: null })), 0, null, g);
    if (p.blocked || snap(p.ps) !== snap(st.ps) || p.result !== st.result) pend = false;
    // at every turn change the next hand is the head of what upcoming() listed the move before
    if (i < 3) for (let j = 1; j < Math.min(recs.length, 160); j++) {
      const was = S.replay(g, null, recs.slice(0, j - 1), 0, null, g), now = S.replay(g, null, recs.slice(0, j), 0, null, g);
      const q = was.ps.findIndex((z, k) => now.ps[k].turns > z.turns);
      if (q < 0) continue;
      const w = was.ps[q], u = S.upcoming(was, q); hands++;
      const got = now.ps[q].hand.slice().sort(), want = u.deck.slice(0, 5);
      const left = got.slice(); for (const c of want) { const k = left.indexOf(c); if (k < 0) listed = false; else left.splice(k, 1); }
      if (u.deck.length >= 5 && left.length) listed = false;
    }
  }
  ck("Stormhold: every open self-play game is clean (" + clean + "/" + N + "), most finish (" + over + ")", clean === N && over >= N / 2);
  ck("Stormhold: block hashes on the records change nothing", free);
  ck("Stormhold: a pending block does not hold the replay", pend);
  ck("Stormhold: each new hand is the one listed before it was drawn (" + hands + " hands)", listed && hands > 10);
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
    const S0 = await old("stormhold-engine"), C0 = await old("scrapline-engine");
    let a = true, b = true, n = 0;
    for (let i = 0; i < 8; i++) {
      const g = 7000 + i, { recs, kh } = stormGame(S0, g, null, 5 + i * 331); n += recs.length;
      if (snap(S0.replay(g, kh, recs, 0)) !== snap(S.replay(g, kh, recs, 0))) a = false;
      const c = scrapGame(C0, g, null, 5 + i * 331);
      if (snap(C0.replay(g, c.kh, c.recs)) !== snap(C.replay(g, c.kh, c.recs))) b = false;
    }
    ck("Stormhold: an earlier table replays exactly as under the old engine (" + n + " moves)", a && n > 100);
    ck("Scrapline: an earlier table replays exactly as under the old engine", b);
    ck("an earlier table still waits for its block", S.replay(1, null, [], 0).blocked === true && C.replay(1, null, []).blocked === true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
console.log(fails ? "FAILURES: " + fails : "ALL PASS");
process.exit(fails ? 1 : 0);

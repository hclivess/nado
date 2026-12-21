/*
 * test_hexholm_open_rules_know_every_roll_and_scroll_before_anyone_stakes.mjs — #249: a Hexholm table opened under the
 * OPEN rules (contract field rv = 2) is decided by the players' choices alone. The island, every roll, every marauder
 * steal and the scroll deck follow from the table id, so they can be listed when the table opens, before any seat
 * stakes, and no block hash or secret moves anything afterwards.
 *
 *   1. the same moves replay to the same game whatever block hashes the records carry (none are read), and a record
 *      whose block is still pending (q = null) does not hold the replay up;
 *   2. the k-th roll IS rollOf(G, k), the island IS layout(G), the k-th scroll bought IS openDeck(G)[k-1];
 *   3. every seat's points are known to every viewer (no secret), so a win claim is checked when it is made;
 *   4. full self-play games stay clean (conservation, no corruption) under the open rules;
 *   5. a table opened before the change (no `open`) replays exactly as before: the legacy engine from git HEAD~ and
 *      this one give the same states for the same records.
 * Run: node tests/test_hexholm_open_rules_know_every_roll_and_scroll_before_anyone_stakes.mjs
 */
import * as E from "../static/hexholm-engine.js";
import { prng, pickMove } from "../static/hexholm-bot.js";

let fails = 0;
const ck = (n, c) => { console.log((c ? "PASS  " : "FAIL  ") + n); if (!c) fails++; };
const fakeQ = (tag, h) => { const r = prng(tag + ":" + h);
  return (BigInt(Math.floor(r() * 2 ** 30)) << 60n) + (BigInt(Math.floor(r() * 2 ** 30)) << 30n) + BigInt(Math.floor(r() * 2 ** 30)); };
const snap = (st) => JSON.stringify({ b: st.bank, p: Object.values(st.players).map((p) => [p.res, [...p.roads].sort(),
  [...p.steads].sort(), [...p.keeps].sort(), p.devKnown, p.devDrawn]), r: st.robber, d: st.dice, t: st.turnNo,
  w: st.winner, o: st.over, c: st.corrupt, tiles: st.layout && st.layout.tiles, tok: st.layout && st.layout.tokens });

// play a full game under the open rules, recording every roll and scroll as the engine logs them
function play(gid, cap, tag) {
  const rnd = prng(tag), recs = [];
  let st = null;
  for (let mv = 0; mv < 1200; mv++) {
    st = E.replay(0n, recs, { cap, open: true, gid });
    if (st.corrupt || st.over) break;
    let played = false;
    for (const s of E.actorsNow(st)) {
      const m = pickMove(st, s, rnd);
      if (m != null) { recs.push({ enc: m, side: s, q: fakeQ(tag, mv) }); played = true; break; }
    }
    if (!played) break;
  }
  return { st, recs };
}

const G = E.openSeed(4242);
ck("the island is layout(openSeed(id)) from the first replay", JSON.stringify(E.replay(0n, [], { cap: 3, open: true, gid: 4242 }).layout)
   === JSON.stringify(E.layout(G, 3)));
ck("another table id is another island", JSON.stringify(E.layout(E.openSeed(4243), 3)) !== JSON.stringify(E.layout(G, 3)));
ck("the scroll deck is the 25-card bag in a fixed order", JSON.stringify(E.openDeck(G).slice().sort()) === JSON.stringify(E.DEV_BAG.slice().sort()));
ck("rollOf is a pure function of (seed, k)", JSON.stringify(E.rollOf(G, 7, 3)) === JSON.stringify(E.rollOf(G, 7, 3)));
let no7 = true; for (const gid of [1, 2, 3, 4, 5, 6, 7, 8, 9]) for (let k = 1; k <= 6; k++) if (E.rollOf(E.openSeed(gid), k, 3).t === 7) no7 = false;
ck("no 7 in each seat's first two rounds (the opening rule)", no7);

let clean = 0, wins = 0, scrollsOk = true, hashFree = true, pendingOk = true, known = true, conserved = true;
const N = 6;
for (let i = 0; i < N; i++) {
  const cap = 2 + (i % 3), gid = 1000 + i, tag = "open-" + i;
  const { st, recs } = play(gid, cap, tag);
  if (!st.corrupt) clean++;
  if (st.over && st.winner && E.totalVp(st, st.winner) >= E.WIN_VP) wins++;
  for (let r = 0; r < 5; r++) { let s = st.bank[r]; for (let p = 1; p <= cap; p++) s += st.players[p].res[r]; if (s !== E.BANK_EACH) conserved = false; }
  const Gi = E.openSeed(gid);
  // 2. scrolls are the listed ones (rolls are checked move by move below)
  const bought = []; for (let p = 1; p <= cap; p++) bought.push(...st.players[p].devKnown);
  const total = Object.values(st.players).reduce((a, p) => a + p.devDrawn, 0);
  if (bought.length !== total) scrollsOk = false;
  if (JSON.stringify(bought.slice().sort()) !== JSON.stringify(E.openDeck(Gi).slice(0, total).sort())) scrollsOk = false;
  // 3. every seat's points are known
  for (let p = 1; p <= cap; p++) if (E.totalVp(st, p) == null) known = false;
  // 1. other hashes, and pending blocks, change nothing
  const other = recs.map((r, j) => ({ ...r, q: fakeQ("other-" + tag, j) }));
  if (snap(E.replay(123n, other, { cap, open: true, gid })) !== snap(st)) hashFree = false;
  const pend = recs.map((r) => ({ ...r, q: null }));
  const sp = E.replay(0n, pend, { cap, open: true, gid });
  if (sp.blocked || snap(sp) !== snap(st)) pendingOk = false;
}
ck("block hashes on the records change nothing", hashFree);
ck("a record whose block is pending does not hold the replay", pendingOk);
ck("every scroll bought is the next card of openDeck(id)", scrollsOk);
ck("every seat's points are known to every viewer", known);
ck("resources are conserved", conserved);
ck("every open self-play game is clean (" + clean + "/" + N + ")", clean === N);
ck("most open games reach a win (" + wins + "/" + N + ")", wins >= N * 0.5);

// the roll sequence, checked move by move: before each roll the next dice are already rollOf(G, turnNo)
{
  const gid = 77, cap = 2, { recs } = play(gid, cap, "seq"), Gs = E.openSeed(gid);
  let ok = true, n = 0;
  for (let j = 1; j <= recs.length; j++) {
    const a = E.replay(0n, recs.slice(0, j - 1), { cap, open: true, gid }), b = E.replay(0n, recs.slice(0, j), { cap, open: true, gid });
    if (!a.rolled && b.rolled && b.turnNo === a.turnNo) { n++; if (b.dice !== E.rollOf(Gs, a.turnNo, cap).t) ok = false; }
  }
  ck("each roll equals the dice listed for its turn (" + n + " rolls)", ok && n > 5);
}

// 5. legacy tables replay as before
{
  const { execSync } = await import("node:child_process");
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hexlegacy-"));
  let base = null;
  try {
    const root = execSync("git -c safe.directory=* rev-parse --show-toplevel", { cwd: path.dirname(new URL(import.meta.url).pathname) }).toString().trim();
    const rev = execSync("git -c safe.directory=* log -n1 --format=%H d1bbbfc0 -- static/hexholm-engine.js", { cwd: root }).toString().trim();
    // the engine as it was before the open rules, its one import pointed back at this tree's nadotx.js
    const src = execSync(`git -c safe.directory=* show ${rev}:static/hexholm-engine.js`, { cwd: root }).toString()
      .replace('from "./nadotx.js"', 'from ' + JSON.stringify("file://" + path.join(root, "static/nadotx.js")));
    fs.writeFileSync(path.join(dir, "hexholm-engine.js"), src);
    base = await import(path.join(dir, "hexholm-engine.js"));
  } catch (e) { console.log("legacy engine unavailable: " + e.message); }
  if (base) {
    let same = true;
    for (let i = 0; i < 6; i++) {
      const cap = 2 + (i % 3), tag = "legacy-" + i, rnd = prng(tag), recs = [];
      const secrets = {}; for (let s = 1; s <= cap; s++) secrets[s] = fakeQ(tag + "-x", s) % (2n ** 60n);
      const commits = Array.from({ length: cap }, () => 1);
      for (let mv = 0; mv < 400; mv++) {
        const st = E.replay(fakeQ(tag, 0), recs, { cap, secrets, commits });
        if (snap(st) !== snap(base.replay(fakeQ(tag, 0), recs, { cap, secrets, commits }))) { same = false; break; }
        if (st.corrupt || st.over) break;
        const s = E.actorsNow(st)[0], m = s && pickMove(st, s, rnd);
        if (m == null) break;
        recs.push({ enc: m, side: s, q: fakeQ(tag, 100 + mv) });
      }
    }
    ck("a table opened before the change replays exactly as under the old engine", same);
  } else ck("legacy engine loaded for the comparison", false);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(fails ? "FAILURES: " + fails : "ALL PASS");
process.exit(fails ? 1 : 0);

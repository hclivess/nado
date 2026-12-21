/*
 * #249: a Pool frame opened under the OPEN rules (contract field rv = 2) is racked from its table id, so both players see
 * the rack before anyone stakes and only their shots decide.
 *
 *   1. the rack is a legal triangle: 8 in the middle, one solid and one stripe in the back corners, every ball once;
 *   2. a block hash changes nothing and a missing one does not hold the frame up; another table is another rack;
 *   3. full self-play frames replay to the same table, shot for shot;
 *   4. a frame opened before the change replays exactly as under the engine from before it (git 017e8489) and still waits
 *      for its block;
 *   5. a stake is named once: no text whose value already carries the unit ("1 NADO", "free") adds NADO again.
 * Run: node tests/test_pool_open_rules_rack_every_frame_from_its_own_id.mjs
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadCrypto } from "../static/nadotx.js";
const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
process.chdir(root);
await loadCrypto(".");
const E = await import("../static/pool-engine.js");

let fails = 0;
const ck = (n, c) => { console.log((c ? "PASS  " : "FAIL  ") + n); if (!c) fails++; };
const prng = (seed) => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); };
const qOf = (i) => BigInt(i) * 1000003n + 987654321987654321n;
const snap = (st) => JSON.stringify([st.b.map((b) => (b.on ? [b.x, b.y] : 0)), st.turn, st.open, st.grp, st.inHand, st.over, st.result, !!st.corrupt]);

function frame(Eng, g, openId, q, seed, cap) {
  const rnd = prng(seed), recs = [];
  const st = openId != null ? Eng.replay(g, null, [], false, openId) : Eng.replay(g, q, []);
  while (!st.over && !st.corrupt && recs.length < cap) {
    const side = st.turn, enc = Eng.botEnc(st, side, rnd);
    Eng.applyMove(st, side + 1, enc); recs.push({ enc, side: side + 1 });   // the log counts sides from 1
  }
  return { st, recs };
}

// ---- 1, 2: the rack
{
  const rack = (g) => E.replay(g, null, [], false, g);
  let legal = true; const seen = new Set();
  for (let g = 1; g <= 300; g++) {
    const st = rack(g), on = st.b.slice(1), key = snap(st); seen.add(key);
    const maxX = Math.max(...on.map((b) => b.x)), back = [], rows = {};
    on.forEach((b, i) => { (rows[b.x] = rows[b.x] || []).push(i + 1); if (b.x === maxX) back.push([b.y, i + 1]); });
    back.sort((a, b) => a[0] - b[0]);
    const xs = Object.keys(rows).map(Number).sort((a, b) => a - b), mid = rows[xs[2]].slice().sort((a, b) => st.b[a].y - st.b[b].y);
    const c = [back[0][1], back[back.length - 1][1]];
    if (st.setup || st.corrupt || back.length !== 5 || xs.length !== 5 || mid[1] !== 8 || (c[0] < 8) === (c[1] < 8)) legal = false;
  }
  ck("300 frames: a legal triangle every time, no block needed", legal);
  ck("another table is another rack", seen.size > 295);
  ck("a block hash changes nothing", snap(E.replay(77, 5n, [], false, 77)) === snap(rack(77)));
  ck("the rack drawn before the join is the one replayed", snap(E.init(77, E.openSeed(77))) === snap(rack(77)));
  ck("an upper-32-bit table id keeps its own rack", snap(rack(4294967295)) !== snap(rack(4294967294)));
}

// ---- 3: whole frames
{
  let same = true, clean = true, n = 0;
  for (let i = 0; i < 4; i++) {
    const g = 9000 + i, { st, recs } = frame(E, g, g, null, 3 + i * 71, 60); n += recs.length;
    if (st.corrupt) clean = false;
    if (snap(E.replay(g, qOf(i), recs, false, g)) !== snap(st)) same = false;
  }
  ck("open self-play frames are clean and replay to the same table (" + n + " shots)", clean && same && n > 40);
}

// ---- 4: frames opened before the change
{
  // safe.directory: the pre-push hook runs this under a fresh HOME, where git refuses a checkout another account owns
  const src = execSync("git -c safe.directory=* show 017e8489:static/pool-engine.js", { cwd: root, maxBuffer: 1 << 26 }).toString()
    .replace(/from "\.\/([\w-]+\.js)"/g, (_, f) => "from " + JSON.stringify("file://" + path.join(root, "static", f)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poollegacy-"));
  try {
    fs.writeFileSync(path.join(dir, "old.mjs"), src);
    const O = await import(path.join(dir, "old.mjs"));
    let same = true, n = 0;
    for (let i = 0; i < 4; i++) {
      const g = 9100 + i, { st, recs } = frame(O, g, null, qOf(i), 5 + i * 71, 60); n += recs.length;
      if (snap(E.replay(g, qOf(i), recs)) !== snap(st)) same = false;
    }
    ck("an earlier frame replays exactly as under the old engine (" + n + " shots)", same && n > 40);
    ck("an earlier frame still waits for its block", E.replay(1, null, []).setup === true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ---- 5: "1 NADO NADO" (duelgame.js passes amt(), which already carries the unit)
{
  const bad = [];
  for (const [f, p, keys] of [["pool", "pool", ["joinStake", "signJoinStake", "notJoined", "openSeat"]], ["stormhold", "storm", ["joinStake", "signJoinStake", "notJoined", "openSeat"]],
    ["scrapline", "scrap", ["joinStake", "signJoinStake", "notJoined", "openSeat"]], ["hexholm", "hex", ["notJoined"]]]) {
    const j = JSON.parse(fs.readFileSync(path.join(root, "static/i18n_games", f + ".json"), "utf8"));
    for (const l of Object.keys(j)) for (const k of keys) { const t = j[l][p + "." + k]; if (!t || !t.includes("{amt}") || t.includes("NADO")) bad.push([l, p + "." + k, t]); }
  }
  ck("a stake text whose value carries the unit does not add NADO again, in 17 languages", bad.length === 0);
  if (bad.length) console.log(bad.slice(0, 8));
}
console.log(fails ? "FAILURES: " + fails : "ALL PASS");
process.exit(fails ? 1 : 0);

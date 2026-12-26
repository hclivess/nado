// provable.js — the PROVABLE PRACTICE RUNS SDK: on-chain leaderboards nobody can forge, for the free
// (off-chain) practice/solo modes. The model (proven live by Scrapline's daily gauntlet): a run is a PURE
// FUNCTION of (seed, move list); the on-chain post carries the score AND the packed move list; every
// browser REPLAYS the claim through the game's real engine and silently drops entries whose replay doesn't
// reproduce the claimed score. No trusted server, no signature games — the proof is reproducibility.
//
// Two attack classes this module closes ON TOP of plain replay-verification:
//   PRE-GRIND  — a date-string seed ("daily-2026-07-16") is computable YESTERDAY, giving cheaters extra
//                grinding time. Fix: the seed binds the FIRST FINALIZED L1 BLOCK of the chain-clock day (the
//                "day anchor") — unknowable before the day starts, immutable once finalized.
//   COPY-THEFT — claims are public on-chain, so a shared seed lets anyone repost the day's best move
//                list under their own address. Fix: the seed also binds the POSTER'S ADDRESS — every
//                player gets their own deterministic daily run; claims are non-transferable.
//
// SOUNDNESS LIMIT (design, not code): the seed is necessarily client-known at play time, so any game
// whose optimal play is TRIVIALLY COMPUTABLE from the RNG stream (a reel, a wheel, …)
// would turn its board into a solver race. Provable boards belong on SEARCH-HARD games only
// (scrapline drafting, deck-builders, board games vs a deterministic bot). See doc/provable-practice.md.
import { blake2bHash } from "./nadotx.js";

// ---- the day anchor -------------------------------------------------------------------------------------
// The anchor lives IN THE GAME'S CONTRACT (execnode/games/_lib.daily_anchor — maps ah/av + a "days"
// index): ah[day] pins a FUTURE L1 height (grind-proof — pinned before its hash exists for anyone),
// av[day] then stores that block's hash VALUE forever. Historical L1 blocks are NOT assumed fetchable
// (nodes bootstrap from snapshots and prune bodies — a chain bisection breaks the day it's needed most),
// so no verifier ever walks the chain: everyone reads the same number out of contract storage.
//
// todayIdx(): the CHAIN's day, the only day a daily contract takes: anchor(day) wants exactly TIME // 86400 and
// post(day) that day or its neighbour. null until the chain's clock has been read once.
// INVARIANT: never the browser's date. TIME counts blocks at an assumed cadence and runs ahead (82 h on 2026-12-25);
// while this read Date.now(), every anchor and post reverted and no daily challenge in any game could start from the
// day the lead passed 24 h (last anchored day 20769, about 43 days before anybody noticed).
let _chainTime = null;
export const noteChainTime = (secs) => { if (Number(secs) > 0) _chainTime = Number(secs); };   // the SDK, at every cursor read
export const todayIdx = () => _chainTime == null ? null : Math.floor(_chainTime / 86400);
export function anchorOf(sto, _m, day) {
  const v = _m(sto, "av")[day];
  return v ? String(v) : null;
}
// ensureAnchor: permissionless upkeep of today's anchor — pin if the day has no pin, resolve once the
// pinned block exists (checked against /exec/blockhash so a premature call never burns a fee on a
// revert). Fire-and-forget value-free dapp calls (background signing); at most one call per (day, pin)
// per retry window so polls don't spam. Returns the anchor when ready, else null.
const _anchDrive = {};
// An attempt whose transaction went nowhere (pool wipe, node hiccup) earns another one: until the pin
// lands `ah` stays 0, so the key never changes and a fire-once-per-session drive would wedge the whole
// day's board — for every provable game — until an F5. Wide enough that a healthy pin (cursor + 2) has
// long since mined, so a retry only ever chases a tx that is genuinely gone.
const ANCH_RETRY_MS = 30000;
export async function ensureAnchor(dapp, base, sto, _m, day) {
  if (day == null) return null;                               // the chain's clock is not read yet: no day to seed
  const ready = anchorOf(sto, _m, day);
  if (ready) return ready;
  if (!dapp.me) return null;                                  // upkeep needs a signer; readers just wait
  const ah = _m(sto, "ah")[day] || 0;
  if (ah) {
    try {
      const r = await (await fetch(base + "/exec/blockhash?height=" + ah, { cache: "no-store" })).json();
      if (!r || !r.hashes || !r.hashes[ah]) return null;      // pinned block still in the future — wait
    } catch { return null; }
  }
  const k = day + ":" + ah;
  // The retry timer alone is not a guard: this runs from every game's refresh tick while the day is
  // unanchored, so without the in-flight check a signed-in player re-submits the anchor every retry
  // window forever — each duplicate reverting on the contract's own guard, each burning a fee, and each
  // popping a rejection bar. The timer says "long enough since we last TRIED"; busy() says "there isn't
  // already one in the air", and both have to hold.
  // KEYED ON THE STAGE (`ah`), not the bare phase (walk 2026-12-19): the pin's own click guard lives
  // PEND_TTL_MS (2 min) because nothing marks a pin "landed", so a bare busy("anchor") kept refusing the
  // RESOLVE for two minutes after the pinned block already existed — longer than seedDaily's whole retry
  // budget (20 x 3 s), so a player opening a fresh daily watched it give up and had to reload. A pin carries
  // ah 0 and its resolve carries the pinned height: each stage is guarded against its own duplicate only.
  if (dapp.busy("anchor", "ah", ah)) return null;
  if (_anchDrive[k] && Date.now() - _anchDrive[k] < ANCH_RETRY_MS) return null;
  _anchDrive[k] = Date.now();
  // Its OWN phase: a phase is a global namespace per dapp session, so a shared module that squats a
  // game's ("agree") both blocks that game's buttons through busy() and gets declared landed by its
  // settleInflight — whose predicates key off a game id this pend doesn't carry.
  dapp.call("anchor", [day], null, "seed the day-" + day + " provable board", { phase: "anchor", ah });   // ah: see the stage-keyed busy() above
  return null;
}

/* ---- seeding today's board, ACROSS a wallet round-trip -------------------------------------------
 * ensureAnchor drives one step; getting a fresh day all the way to "ready" needs several, spread over
 * up to a minute of block time. Games used to inline that as an await-loop behind a button, which broke
 * in the one case that matters most — a player's FIRST ever action. Seeding needs an on-chain call, a
 * brand-new account has to be registered before it can make one, and registration is a full wallet
 * redirect: the page is destroyed mid-await, the loop dies with it, and the player lands back on a game
 * that looks like nothing happened (having seen the wallet say only "registered").
 *
 * seedDaily persists the INTENT under nado_<slug>_dailywait, so after any round-trip the game can ask
 * pendingDaily(slug) and simply resume — and reports progress through a callback instead of a one-shot
 * toast, so the button can show that something is actually happening.
 * ------------------------------------------------------------------------------------------------ */
const _dwKey = (slug) => "nado_" + slug + "_dailywait";
export function pendingDaily(slug, day) {
  try { return Number(localStorage.getItem(_dwKey(slug)) || 0) === day; } catch (e) { return false; }
}
export function markDaily(slug, day) {
  try { day ? localStorage.setItem(_dwKey(slug), String(day)) : localStorage.removeItem(_dwKey(slug)); } catch (e) {}
}

/**
 * seedDaily(dapp, o) -> anchor hash, or null if it still isn't ready.
 * o: { slug, day, base, getStorage: async () => sto, _m, tries?, everyMs?, onProgress? }
 * Only marks the intent for a SIGNED-IN player, since an anonymous one can't drive the calls anyway —
 * they simply wait for somebody else to seed the day, which is why an already-seeded day returns
 * immediately here regardless of sign-in state.
 */
export async function seedDaily(dapp, o) {
  const { slug, day, base, getStorage, _m: m, tries = 20, everyMs = 3000, onProgress } = o;
  if (day == null) return null;                  // see todayIdx: nothing to seed before the first clock read
  let sto = await getStorage();
  let anch = sto ? await ensureAnchor(dapp, base, sto, m, day).catch(() => null) : null;
  if (anch) { markDaily(slug, 0); return anch; }
  if (!dapp.me) return null;                     // nothing to drive; the caller prompts a sign-in
  markDaily(slug, day);
  for (let i = 0; !anch && i < tries; i++) {
    if (onProgress) { try { onProgress(i + 1, tries); } catch (e) {} }
    await new Promise((r) => setTimeout(r, everyMs));
    sto = await getStorage();
    if (sto) anch = await ensureAnchor(dapp, base, sto, m, day).catch(() => null);
  }
  markDaily(slug, anch ? 0 : day);               // still pending -> resume after the next load/return
  return anch || null;
}

// ---- the canonical per-player daily seed ----------------------------------------------------------------
// CONSENSUS for claims: every verifier derives the same string from on-chain data (day + anchor) plus the
// poster's address (from the entry itself). Do not restyle.
export const provableSeed = (slug, day, anchorHash, addr) =>
  "daily2-" + slug + "-" + day + "-" + String(anchorHash).slice(0, 16) + "-" + addr;

// ---- generic k-bit move codec ---------------------------------------------------------------------------
// Packs a move list into field words that survive the JSON view (each word < 2^50): floor(50/bits)
// symbols per word. Scrapline's 5-bit/10-per-word layout is the bits=5 case of this codec.
export const symsPerWord = (bits) => Math.floor(50 / bits);
export function packMoves(moves, bits) {
  const per = symsPerWord(bits), words = [];
  for (let w = 0; w * per < moves.length; w++) {
    let v = 0n;
    for (let i = Math.min(moves.length, (w + 1) * per) - 1; i >= w * per; i--)
      v = v * BigInt(1 << bits) + BigInt(moves[i] & ((1 << bits) - 1));
    words.push(Number(v));
  }
  return words;
}
export function unpackMoves(words, bits, n) {
  const per = symsPerWord(bits), out = [];
  for (let i = 0; i < n; i++) {
    const w = Math.floor(i / per);
    let v = BigInt(Math.round(words[w] || 0));
    for (let k = 0; k < i % per; k++) v /= BigInt(1 << bits);
    out.push(Number(v % BigInt(1 << bits)));
  }
  return out;
}

// ---- claim verification pipeline ------------------------------------------------------------------------
// verifyEntries(entries, replayFn): entries = [{e, day, addr, score, n, words}]; replayFn(seedArgs, moves)
// must return the TRUE score (or -1). Results cached per claim — a claim's verdict never changes.
// Returns the verified best-per-address rows, sorted, ready for renderTopScores.
const _claimCache = new Map();
export async function verifyEntries(entries, replay) {
  const best = {};
  for (const en of entries) {
    if (!en.addr || !(en.score > 0)) continue;
    // Keyed by the claim's CONTENT, not its slot: the entry id is a provisional append-log counter, and
    // a rollback re-issues the same id to a different claim — an id-keyed verdict would then bury an
    // honest score, or (same score, different moves) admit one whose move list was never replayed.
    const ck = en.e + ":" + en.addr + ":" + en.score + ":" + en.n + ":" + (en.words || []).join(",");
    if (!_claimCache.has(ck)) {
      let v = -1;
      try { v = await replay(en); } catch {}
      _claimCache.set(ck, v);
    }
    if (_claimCache.get(ck) !== en.score) continue;               // bogus/unverifiable — never renders
    // Keep the whole verified entry, not just {addr, score}: the board needs `ts`/`day` to stamp WHEN a
    // score was set, and `n`/`words`/`day` to REPLAY the claim on click. Best-per-address still wins.
    if (!best[en.addr] || best[en.addr].score < en.score) best[en.addr] = en;
  }
  return Object.values(best).sort((a, b) => b.score - a.score);
}

// ---- entry reader for the scrapline-style contract layout ----------------------------------------------
// Reads today's claim entries out of a contract view: maps eday/eaddr/escore/en/ets + word maps (ea0..).
// `ts` is the post-time in chain-clock seconds (0 for entries posted before the contract carried it).
export function entriesFrom(sto, _m, day, wordMapNames) {
  const eday = _m(sto, "eday"), eaddr = _m(sto, "eaddr"), escore = _m(sto, "escore"), en = _m(sto, "en");
  const ets = _m(sto, "ets");
  const wm = wordMapNames.map((nm) => _m(sto, nm));
  const out = [];
  for (const e of Object.keys(eday)) {
    if (eday[e] !== day) continue;
    out.push({ e, day, addr: eaddr[e], score: escore[e] || 0, n: en[e] || 0,
               ts: Number(ets[e] || 0), words: wm.map((m) => m[e] || 0) });
  }
  return out;
}

export const H = (v) => blake2bHash(v);

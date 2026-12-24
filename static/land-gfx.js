// land-gfx.js — GRAPHICS PRESETS AND THE BENCHMARK'S DECISION (#166, operator 2026-11-10: "performance benchmark that
// sets graphical settings. also make graphical settings more configurable"). Pure: no page, no renderer — the page
// (land.js) applies a preset, measures its frames and asks here which preset this device holds; a test asks the same
// with frame times it makes up.

/** What each preset sets (land.js SET keys): render resolution %, shadows 0-3, view distance in chunks, grass, effects. */
export const GFX_PRESETS = {
  low: { res: 60, shadows: 0, view: 3, grass: 0, effects: 0 },
  medium: { res: 80, shadows: 1, view: 4, grass: 1, effects: 0 },
  high: { res: 100, shadows: 2, view: 6, grass: 1, effects: 1 },
  ultra: { res: 100, shadows: 3, view: 8, grass: 1, effects: 1 },
};
/** Tried from the top: the first that holds the target is kept, so a fast device measures one preset, not four. */
export const BENCH_ORDER = ["ultra", "high", "medium", "low"];
/** Frames a second a preset must hold: a phone 30, anything else 60. */
export const benchTarget = (phone) => (phone ? 30 : 60);

/** p50 and p95 of frame intervals (ms), and the frames a second the median gives. Empty -> null. */
export function frameStats(ms) {
  const s = (ms || []).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const q = (f) => s[Math.min(s.length - 1, Math.floor(f * s.length))];
  const p50 = q(0.5), p95 = q(0.95);
  return { p50, p95, fps: 1000 / p50, n: s.length };
}

/** A preset holds the target when its median frame is within the frame budget — with 15% for a screen's own refresh (a
 *  60 Hz screen paces a 60 fps target at exactly its budget) — and its slow frames (p95) within 1.8 budgets: a few
 *  hitches are allowed, a stutter every few frames is not. */
export function holds(stats, target) {
  if (!stats || stats.n < 5) return false;
  const budget = 1000 / target;
  return stats.p50 <= budget * 1.15 && stats.p95 <= budget * 1.8;
}

/** The preset to keep: the first in BENCH_ORDER whose measured frames hold the target; Low when none does (a device too
 *  slow for Low still plays best on it). `measured` maps a preset name to its frame intervals (ms). */
export function pickPreset(measured, target) {
  for (const name of BENCH_ORDER) if (measured[name] && holds(frameStats(measured[name]), target)) return name;
  return "low";
}

// ---- THE GOVERNOR (#166: "then an automatic governor while playing", after True Wind's GfxAuto): between frames it
// watches the frame intervals and moves one preset down when frames have been slow for downS seconds, one up when they
// have been fast for upS — slow and fast far enough apart (slowK, fastK) that it does not hunt between two. After a step
// it judges nothing for holdS seconds: a step rebuilds every chunk, and the rebuild's own slow frames are not the preset's.
// SOURCED (#170): True Wind's js/gfx.js (github.com/hclivess/truewind) AUTO = { slow: 26, fast: 15.5, down: 3, up: 12 } at
// its 60 fps target — 26 and 15.5 ms are 1.56 and 0.93 of a 16.7 ms frame, which slowK and fastK carry as shares of this
// device's own budget; downS and upS are its down and up. Every other number here is this game's rule.
// A STEP DOWN STANDS (2026-12-23, #150 "fps very bad", real players' traces). It used to be taken back when the frames had not
// become 10 % faster, "the device is not slow for graphics": a player's page went Ultra → High → Ultra ten seconds apart again
// and again, each switch a stall of 0.3-0.95 s, and a phone at 14 fps on Low was sent back up to Medium and drew 4. Never
// return to a heavier preset because the lighter one is slow as well; a page still slow goes on down, three steps at most.
// A PRESET LEFT FOR BEING SLOW IS NOT CLIMBED BACK TO AT ONCE (2026-11-29, two real players' traces: High <-> Medium six times
// in five minutes; Ultra again 12 fast seconds after it was left at 13-18 fps): leaving one blocks a step up to it for noUpS,
// doubling each time it is left again (upBlock, upLeft; capped at 2^futileMax). The page keeps upLeft between visits.
// THE WAIT RUNS ON THE CLOCK, NOT ON THE VISIT (2026-12-24, a real player's trace: a desktop lowered to Low on 12-02 was still on Low
// on 12-24 at 118 fps and 60 % resolution, because every visit began the wait again and none was longer than it). What is kept
// is WHEN a preset may be tried again; never restart that wait on arrival. futileMax reaches 17 h for the same reason: with
// the clock running between visits, a device that fails a preset time after time must not meet it on every visit.
// ONE STALL IS NOT THREE SECONDS OF SLOW FRAMES (same trace: the step down came on a single 3.3 s frame just after the
// arrival). A frame counts toward the downS seconds with at most 1/slowN of them; a 1 fps device still gets there, in five frames.
// STUTTER IS SLOW TOO: the most active player's Ultra held a 45 fps median with 79-213 frames a minute over 50 ms, which a
// median alone calls fine. longN frames longer than longK budgets within longS seconds is slow whatever the median says, and
// a page is only fast, or steady, with at most calmN of them.
// THE WAY BACK UP ON A 60 Hz SCREEN: its frames never come faster than 16.7 ms, so "fast" (15.5) cannot happen there and a
// page lowered once stayed low for good. On time for steadyS (five minutes: a try costs a rebuild), it steps back up — but only as far as `home`, the preset the
// player or the benchmark chose; above that only a page with frames to spare is raised.
export const GOV = { win: 30, slowK: 1.55, fastK: 0.93, onTimeK: 1.15, downS: 3, slowN: 5, upS: 12, steadyS: 300, holdS: 10, noUpS: 120, futileMax: 9,
  longK: 3, longN: 20, longS: 10, calmN: 5 };
/** The ladder the governor walks, lightest first. */
export const LADDER = BENCH_ORDER.slice().reverse();
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
/** `kept` is what an earlier visit remembered (govKeep): its waits go on where the clock (`wall`, ms since 1970) has brought
 *  them. A memory from before 2026-12-24 says no time: its wait starts now, once, and is kept with its time (rev). */
export function governor(target, kept = null, now = 0, wall = Date.now()) {
  const g = { budget: 1000 / target, ms: [], long: [], slowMs: null, fastSince: null, steadySince: null, holdUntil: 0, upBlock: {}, upLeft: {}, home: null, expect: null, rev: 0 };
  const idx = (x) => Number.isInteger(x) && x >= 0 && x < LADDER.length;
  if (kept && idx(kept.at) && idx(kept.home)) {
    g.expect = kept.at; g.home = kept.home;
    for (const [p, k] of Object.entries(kept.upLeft || {})) if (idx(+p) && Number.isInteger(k) && k > 0) {
      const until = kept.upAt && kept.upAt[p];
      g.upLeft[p] = k;
      // (never longer than the wait itself: a clock set back must not lock a preset away)
      g.upBlock[p] = now + (Number.isFinite(until) ? Math.min(upWait(k), Math.max(0, until - wall)) : upWait(k));
      if (!Number.isFinite(until)) g.rev++;
    }
  }
  return g;
}
/** How long a preset left `k` times is not climbed back to (ms). */
const upWait = (k) => GOV.noUpS * 1000 * 2 ** Math.min(GOV.futileMax, k - 1);
/** What to remember between visits; it has changed when g.rev has. */
export const govKeep = (g, now = 0, wall = Date.now()) => ({ at: g.expect, home: g.home, upLeft: g.upLeft,
  upAt: Object.fromEntries(Object.entries(g.upBlock).map(([p, t]) => [p, Math.round(wall + t - now)])) });
/** Forget the frames in hand, not what was learned: a hidden tab, a benchmark, a preset just changed. */
export function govRest(g) { g.ms = []; g.long = []; g.slowMs = g.fastSince = g.steadySince = null; }
/** One frame: `dt` its interval (ms), `now` the time (ms), `at` the preset's index in LADDER. Returns the index to be at
 *  (the same one when nothing changes). */
export function govStep(g, dt, now, at) {
  if (at !== g.expect) {                                    // not where the governor left it: the player or the benchmark chose
    if (g.expect !== null) { govRest(g); g.holdUntil = now + GOV.holdS * 1000; }
    for (const p of Object.keys(g.upLeft)) if (+p <= at) { delete g.upLeft[p]; delete g.upBlock[p]; }
    g.expect = g.home = at; g.rev++;
  }
  // a stall says nothing of the graphics (a pause, a tab coming back): 5 s, not 1 — a 1 fps device is the one to help
  if (!(dt > 0) || dt > 5000) return at;
  g.ms.push(dt); if (g.ms.length > GOV.win) g.ms.shift();
  if (now < g.holdUntil) return at;
  if (dt > g.budget * GOV.longK) g.long.push(now);
  while (g.long.length && now - g.long[0] > GOV.longS * 1000) g.long.shift();
  if (g.ms.length < 10) return at;
  const step = (to) => {
    if (to < at) { const k = g.upLeft[at] = (g.upLeft[at] || 0) + 1; g.upBlock[at] = now + upWait(k); }
    govRest(g); g.holdUntil = now + GOV.holdS * 1000; g.expect = to; g.rev++;
    return to;
  };
  const med = median(g.ms), calm = g.long.length <= GOV.calmN;
  const since = (on, was) => (on ? was ?? now : null);
  const slow = med > g.budget * GOV.slowK || g.long.length >= GOV.longN;
  g.slowMs = !slow ? null : g.slowMs === null ? 0 : g.slowMs + Math.min(dt, GOV.downS * 1000 / GOV.slowN);   // (never dt alone: one stall is not three seconds)
  g.fastSince = since(calm && med < g.budget * GOV.fastK, g.fastSince);
  g.steadySince = since(calm && med <= g.budget * GOV.onTimeK, g.steadySince);
  const for_ = (t, s) => t !== null && now - t >= s * 1000;
  if (at > 0 && g.slowMs !== null && g.slowMs >= GOV.downS * 1000) return step(at - 1);
  if (at < LADDER.length - 1 && now >= (g.upBlock[at + 1] || 0)
      && (for_(g.fastSince, GOV.upS) || (at < g.home && for_(g.steadySince, GOV.steadyS)))) return step(at + 1);
  return at;
}

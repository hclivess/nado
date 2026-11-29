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
// it holds holdS seconds and judges it: a step down that did not make frames at least (1 - helpK) faster is taken back
// (the device is not slow for graphics — a busy main thread, a page in the background) and no step down is tried again
// for noDownS; a step up that came out slow is taken back and no step up is tried for noUpS.
// SOURCED (#170): True Wind's js/gfx.js (github.com/hclivess/truewind) AUTO = { slow: 26, fast: 15.5, down: 3, up: 12,
// hold: 4, gain: 0.9, futile: 60 } at its 60 fps target — 26 and 15.5 ms are 1.56 and 0.93 of a 16.7 ms frame, which slowK
// and fastK carry as shares of this device's own budget; downS, upS, helpK and noDownS are its down, up, gain and futile.
// win, noUpS and holdS are this game's rules (holdS 10 s, not its hold 4 s: a step here rebuilds every chunk, and judged at
// 4 s the rebuild's stall read as a step that did not help — real players' traces, 2026-11-29, below).
// A FUTILE STEP WAITS TWICE AS LONG EACH TIME (2026-11-24, a real player's perf trace): a page slow for something other
// than graphics stepped High → Medium, was taken back, and tried again every minute for twenty minutes — and every step
// rebuilds the shadows, the post pipeline and the chunks, so each futile try was itself a stall of the frames it was
// meant to speed up. The wait after a step taken back doubles with each one in a row (noDownS, noUpS × 2, 4, … up to
// 2^futileMax), and a step that stands starts the count again. futileMax is this game's rule.
// A STEP IS JUDGED AFTER ITS REBUILD, AND A PRESET LEFT FOR BEING SLOW IS NOT RETURNED TO AT ONCE (2026-11-29, two real players'
// traces on the 2026-11-26 builds): one walked High <-> Medium six times in five minutes, each switch followed by stalls up
// to 970 ms — a step rebuilds the shadows, the post pipeline and every chunk at the new view, and judged after 4 s the
// rebuild's own slow frames read as "the step did not help", so it was taken back (a second rebuild). And a step down from
// Ultra after 25 minutes there was followed, 12 fast seconds later at High, by Ultra again (13-18 fps): the wait on a step up
// only followed a step up judged slow. Now a step is judged holdS 10 s after it, and every step down from a preset blocks a
// step back up to it for noUpS, doubling each time that preset is left again (upBlock, upLeft; capped at futileMax).
export const GOV = { win: 30, slowK: 1.55, fastK: 0.93, downS: 3, upS: 12, holdS: 10, helpK: 0.9, noDownS: 60, noUpS: 120, futileMax: 4 };
/** The ladder the governor walks, lightest first. */
export const LADDER = BENCH_ORDER.slice().reverse();
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
export function governor(target) {
  return { budget: 1000 / target, ms: [], slowSince: null, fastSince: null, holdUntil: 0, tried: null, noDownUntil: 0, noUpUntil: 0, futileDown: 0, futileUp: 0, upBlock: {}, upLeft: {} };
}
/** One frame: `dt` its interval (ms), `now` the time (ms), `at` the preset's index in LADDER. Returns the index to be at
 *  (the same one when nothing changes). */
export function govStep(g, dt, now, at) {
  // a stall says nothing of the graphics (a pause, a tab coming back): 5 s, not 1 — a 1 fps device is the one to help
  if (!(dt > 0) || dt > 5000) return at;
  g.ms.push(dt); if (g.ms.length > GOV.win) g.ms.shift();
  if (now < g.holdUntil || g.ms.length < 10) return at;
  // leaving preset `p` for being slow blocks stepping back up to it, longer each time it is left (GOV.futileMax)
  const leave = (p) => { const k = g.upLeft[p] || 0; g.upBlock[p] = now + GOV.noUpS * 1000 * 2 ** Math.min(GOV.futileMax, k); g.upLeft[p] = k + 1; };
  const med = median(g.ms), step = (to, dir) => {
    g.tried = { dir, from: at, before: med }; g.holdUntil = now + GOV.holdS * 1000; g.ms = []; g.slowSince = g.fastSince = null;
    if (dir < 0) leave(at);
    return to;
  };
  if (g.tried) {                                            // the hold is over: did the last step do what it was for?
    const t = g.tried; g.tried = null;
    // (a futile step's wait doubles each time in a row: each try is itself a stall — GOV.futileMax)
    if (t.dir < 0 && med > t.before * GOV.helpK) {
      // (taken back: the step down was not for that preset's graphics, so it does not block a return to it)
      delete g.upBlock[t.from]; g.upLeft[t.from] = Math.max(0, (g.upLeft[t.from] || 1) - 1);
      g.noDownUntil = now + GOV.noDownS * 1000 * 2 ** Math.min(GOV.futileMax, g.futileDown++); g.ms = []; return t.from;
    }
    if (t.dir > 0 && med > g.budget * GOV.slowK) {
      g.noUpUntil = now + GOV.noUpS * 1000 * 2 ** Math.min(GOV.futileMax, g.futileUp++); leave(at); g.ms = []; return t.from;
    }
    if (t.dir < 0) g.futileDown = 0; else g.futileUp = 0;     // the step stood: the next futile one waits the base time
  }
  if (med > g.budget * GOV.slowK) {
    g.fastSince = null; if (g.slowSince === null) g.slowSince = now;
    if (now - g.slowSince >= GOV.downS * 1000 && at > 0 && now >= g.noDownUntil) return step(at - 1, -1);
  } else if (med < g.budget * GOV.fastK) {
    g.slowSince = null; if (g.fastSince === null) g.fastSince = now;
    if (now - g.fastSince >= GOV.upS * 1000 && at < LADDER.length - 1 && now >= g.noUpUntil && now >= (g.upBlock[at + 1] || 0)) return step(at + 1, 1);
  } else g.slowSince = g.fastSince = null;
  return at;
}

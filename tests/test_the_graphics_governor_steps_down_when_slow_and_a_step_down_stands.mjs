/*
 * test_the_graphics_governor_steps_down_when_slow_and_a_step_down_stands.mjs — THE
 * GOVERNOR (#166: "an automatic governor while playing", operator 2026-11-10; static/land-gfx.js govStep), driven with
 * simulated frames — each preset given its own frame time, as a device would draw it:
 *   1. frames slow for 3 s move it one preset down — not sooner; frames on time move nothing;
 *   2. frames fast for 12 s move it one up — not sooner;
 *   3. a device slow at every preset, each step lighter helping, falls to Low and stays there;
 *   4. a step down stands (2026-12-23, #150 "fps very bad": it used to be taken back when frames stayed as slow, and players'
 *      traces showed Ultra > High > Ultra ten seconds apart, again and again, every switch a stall of 0.3-0.95 s);
 *   5. a step up that comes out slow is taken back, and no step up is tried for two minutes (no hunting);
 *   6. a 1 fps device is governed too (a frame of a second is not a stall), a 6 s gap is ignored;
 *   7. the page walks this ladder only on a preset, on by default with an opt-out, and not in headless browsers;
 *   8. a page that stutters is slow even when its median frame is not; on a 60 Hz screen, where no frame is ever "fast", a
 *      device left on time five minutes climbs back, to the preset its player chose and no further; a preset picked by hand
 *      is taken as the player's; and what was learned is kept for the next visit.
 *  10. one stall is not three seconds of slow frames; and the wait before a preset is tried again runs on the clock between
 *      visits, so short visits do not leave a fast device on Low for good.
 *
 * Run: node tests/test_the_graphics_governor_steps_down_when_slow_and_a_step_down_stands.mjs
 */
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const G = await import(join(ROOT, "static", "land-gfx.js"));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS  " : "FAIL  ") + m); if (!c) fails++; };
const L = G.LADDER, at = (n) => L.indexOf(n);

/** Play `secs` seconds from preset `start`, each frame taking frameMs(presetName, t) ms; returns [{t, to}] changes and
 *  where it ended. */
function play(start, frameMs, secs, target = 60, t0 = 0, g = G.governor(target)) {
  let i = at(start), t = t0; const changes = [];
  while (t < t0 + secs * 1000) {
    const dt = frameMs(L[i], t);
    t += dt;
    const to = G.govStep(g, dt, t, i);
    if (to !== i) { changes.push({ t: Math.round(t), from: L[i], to: L[to] }); i = to; }
  }
  return { end: L[i], changes, g, t };
}

ok(L.join() === "low,medium,high,ultra", "the governor walks Low → Ultra");

// 1. slow
const cost = { low: 12, medium: 20, high: 40, ultra: 60 };            // a device that holds Medium, not High
let r = play("high", (p) => cost[p], 2.5);
ok(r.changes.length === 0, "2.5 s of slow frames move nothing yet");
r = play("high", (p) => cost[p], 8);
ok(r.changes[0] && r.changes[0].to === "medium" && r.changes[0].t >= 3000 && r.changes[0].t < 4500, `slow for 3 s, it steps down to Medium (at ${r.changes[0] && r.changes[0].t} ms)`);
ok(r.end === "medium", "…and Medium, on time, is kept");
r = play("medium", () => 17, 60);
ok(r.changes.length === 0, "a minute of frames on time (17 ms) moves nothing");

// 2. fast
r = play("low", (p) => cost[p], 11);
ok(r.changes.length === 0, "11 s of fast frames move nothing yet");
r = play("low", (p) => cost[p], 40);
ok(r.changes[0] && r.changes[0].to === "medium" && r.changes[0].t >= 12000, `fast for 12 s, it steps up to Medium (at ${r.changes[0] && r.changes[0].t} ms)`);
ok(r.end === "medium", "…and never up to High, which it cannot hold: " + JSON.stringify(r.changes));

// 3. slow everywhere
r = play("ultra", (p) => ({ ultra: 120, high: 90, medium: 60, low: 40 }[p]), 60);
ok(r.end === "low" && r.changes.map((c) => c.to).join() === "high,medium,low", "a device slow at every preset, each step lighter helping, falls step by step to Low: " + JSON.stringify(r.changes.map((c) => c.to)));

// 4. a step down stands, whether it helped or not
r = play("high", () => 45, 50);
ok(r.changes.map((c) => c.to).join() === "medium,low" && r.end === "low", "frames as slow at every preset: down to Low, no step taken back: " + JSON.stringify(r.changes));
r = play("ultra", () => 45, 3 * 3600);
ok(r.changes.length === 3 && r.end === "low", `…and in three hours not one return to a heavier preset (${r.changes.length} switches)`);

// 5. a step up that came out slow
const tight = { low: 12, medium: 14, high: 40, ultra: 60 };
r = play("medium", (p) => tight[p], 130);
const ups = r.changes.filter((c) => c.to === "high");
ok(ups.length === 1, "a step up to High that came out slow is tried once in two minutes, not again and again: " + JSON.stringify(r.changes));
ok(r.end === "medium", "…and it ends back at Medium");

// 6. slow devices and stalls
r = play("medium", (p) => ({ low: 400, medium: 1200 }[p] || 2000), 60, 30);
ok(r.changes.some((c) => c.to === "low"), "a 1 fps device is governed too (a 1.2 s frame is slow, not a stall)");
const g = G.governor(60);
ok(G.govStep(g, 6000, 6000, 2) === 2 && g.ms.length === 0, "a 6 s gap (a pause, a tab coming back) is not counted");

// 8. stutter, the way back on a 60 Hz screen, the player's own choice, and the next visit
{
  // one frame in eight takes 120 ms, the rest 16.7: the median is perfect, the picture is not
  let n = 0;
  r = play("high", (p) => (p === "high" && ++n % 8 === 0 ? 120 : 16.7), 60);
  ok(r.changes.length === 1 && r.end === "medium", "8. a stuttering preset is stepped down from though its median frame is on time: " + JSON.stringify(r.changes));
  n = 0;
  r = play("high", () => (++n % 600 === 0 ? 300 : 16.7), 600);
  ok(r.changes.length === 0, "…and one long frame every ten seconds is not a stutter");
  // slow for the first 20 s only (the arrival), then a steady 60 Hz
  r = play("high", (p, t) => (t < 20000 ? 45 : 16.7), 1200);
  const back = r.changes.filter((c) => c.t > 20000);
  ok(r.end === "high" && back.every((c) => at(c.to) > at(c.from)) && back[0].t >= 20000 + G.GOV.steadyS * 1000 - 1000, "…on a 60 Hz screen a device on time for five minutes climbs back: " + JSON.stringify(r.changes));
  r = play("medium", () => 16.7, 3600);
  ok(r.changes.length === 0, "…but never past the preset it was started on");
  // the player picks High again after the governor left it
  r = play("high", (p) => (p === "high" ? 45 : 16.7), 30);
  ok(r.end === "medium" && r.g.upLeft[at("high")] === 1, "a preset left for being slow is remembered");
  G.govStep(r.g, 16.7, r.t + 17, at("high"));
  ok(!r.g.upLeft[at("high")] && r.g.home === at("high"), "…until the player picks it by hand: their choice clears it and becomes the one to climb back to");
  // the next visit
  const a = play("high", (p) => (p === "high" ? 45 : 14), 30), kept = JSON.parse(JSON.stringify(G.govKeep(a.g)));
  const b = play("medium", (p) => (p === "high" ? 45 : 14), 100, 60, 0, G.governor(60, kept, 0));
  ok(b.changes.length === 0 && b.g.home === at("high"), "what was learned is kept: the next visit does not try the slow preset again at once, and knows the player's choice");
  ok(G.governor(60, { at: 99, home: "x" }, 0).home === null && G.governor(60, null).home === null, "…and a memory that is broken or absent is none");
}

// 9. THE REBUILD IS NOT THE VERDICT, AND A PRESET LEFT FOR BEING SLOW IS NOT CLIMBED BACK TO AT ONCE (2026-11-29, real traces on
// the 2026-11-26 builds: High <-> Medium six times in five minutes, each with stalls up to 970 ms; Ultra left after 25 minutes
// and taken again 12 fast seconds later, at 13-18 fps)
{
  // every switch costs a rebuild: 6 s of 60 ms frames, then the new preset's own pace
  const settle = (cost) => { let last = 0, was = null; return (p, t) => { if (p !== was) { was = p; last = t; } return t - last < 6000 ? 60 : cost[p]; }; };
  r = play("high", settle({ low: 12, medium: 16, high: 40, ultra: 60 }), 300);
  ok(r.end === "medium" && r.changes.length === 1, `9. a step down is judged after its rebuild: High -> Medium once in five minutes, kept (${JSON.stringify(r.changes.map((c) => c.from + ">" + c.to))})`);
  // Ultra fine for 25 minutes, then slow; High fine all along
  const relapse = (p, t) => (p === "ultra" ? (t < 25 * 60000 ? 15 : 60) : p === "high" ? 15 : 12);
  r = play("ultra", relapse, 40 * 60);
  const ultraAgain = r.changes.filter((c) => c.to === "ultra");
  const firstDown = r.changes.find((c) => c.from === "ultra");
  ok(firstDown && firstDown.t > 25 * 60000, `…Ultra slowing after 25 minutes is stepped down from (at ${firstDown && Math.round(firstDown.t / 60000)} min)`);
  ok(ultraAgain.length >= 1 && ultraAgain[0].t - firstDown.t >= G.GOV.noUpS * 1000,
     `…and not climbed back to after 12 fast seconds: the first return waits ${ultraAgain[0] && Math.round((ultraAgain[0].t - firstDown.t) / 1000)} s (at least ${G.GOV.noUpS} s)`);
  const ups = ultraAgain.map((c) => c.t), waits = ups.slice(1).map((x, i) => x - ups[i]);
  ok(ultraAgain.length <= 4 && waits.every((w, i) => i === 0 || w > waits[i - 1] * 1.7),
     `…each later return waits about twice as long (${ultraAgain.length} returns in 15 minutes, waits ${waits.map((w) => Math.round(w / 1000))} s)`);
}

// 10. ONE STALL, AND SHORT VISITS (2026-12-24, a real player's trace: one 3.3 s frame lowered a desktop to Low on 12-02; on
// 12-24 it was still there at 118 fps, each visit about two minutes long and each beginning the two-minute wait again)
{
  let n = 0;
  // 30 frames at 8 ms, 16 slow ones (the median turns), one of 3.3 s, then fast again
  r = play("medium", () => (++n <= 30 ? 8 : n <= 46 ? 40 : n === 47 ? 3300 : 16), 20);
  ok(r.changes.length === 0, "10. one 3.3 s stall among a few slow frames lowers nothing: " + JSON.stringify(r.changes));
  const MIN = 60000, day0 = 1.7e12;
  const kept = JSON.parse(JSON.stringify(G.govKeep({ expect: at("low"), home: at("medium"), upLeft: { [at("medium")]: 1 }, upBlock: { [at("medium")]: 120000 } }, 0, day0)));
  r = play("low", () => 8.4, 60, 60, 0, G.governor(60, kept, 0, day0 + 30000));
  ok(r.changes.length === 0, "…a visit half a minute later still waits");
  r = play("low", () => 8.4, 60, 60, 0, G.governor(60, kept, 0, day0 + 60 * MIN));
  ok(r.changes[0] && r.changes[0].to === "medium" && r.changes[0].t < 20000, "…a visit an hour later is raised within its first seconds of fast frames, however short the visits are");
  const old = { at: at("low"), home: at("medium"), upLeft: { [at("medium")]: 1 } }, g1 = G.governor(60, old, 0, day0);
  const again = G.governor(60, JSON.parse(JSON.stringify(G.govKeep(g1, 0, day0))), 0, day0 + 5 * MIN);
  ok(g1.rev > 0 && g1.upBlock[at("medium")] === 120000 && again.upBlock[at("medium")] === 0, "…a memory from before this rule waits once more, and that wait is kept with its time");
  const ahead = G.governor(60, { ...kept, upAt: { [at("medium")]: day0 + 1e10 } }, 0, day0);
  ok(ahead.upBlock[at("medium")] === 120000, "…and a clock set back locks no preset away: never more than the wait itself");
}

// 7. the page
const page = readFileSync(join(ROOT, "static", "land.js"), "utf8");
ok(page.includes("const at = LADDER.indexOf(gfxPreset());\n  if (at < 0) { gov = null; return; }"), "the page governs only a preset (a player's Custom mix is left alone)");
ok(/\bauto: 1[,} ]/.test(page.slice(page.indexOf("const SET_DEF ="), page.indexOf("const SET_DEF =") + 300)) && page.includes('sel("auto",'), "…on by default, with an opt-out in the panel");   // (SET_DEF gained keys after auto: the clouds, #183)
ok(page.includes("!/HeadlessChrome/.test(navigator.userAgent) || new URLSearchParams(location.search).has(\"gov\")"), "…not in a headless browser unless asked (?gov)");
ok(/governor\([^;]*localStorage\.getItem\(LS_GOV\)|LS_GOV/.test(page) && /localStorage\.setItem\(LS_GOV, JSON\.stringify\(govKeep\(gov, now\)\)\)/.test(page), "…keeps what it learned in this browser");
ok(page.includes("govTick(now, gap);"), "…and decided in every frame, before it is drawn");

console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);

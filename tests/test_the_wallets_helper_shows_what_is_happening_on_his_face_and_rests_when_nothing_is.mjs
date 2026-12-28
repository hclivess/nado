// The wallet's helper answers with his face (static/guide-face.js, driven by guideFeel in static/interface.js):
//   - every mood is a whole face: it runs into any other without a value left over;
//   - thinking while the answer loads, happy when it comes, sorry when it fails, eyes on the thing the tour points at;
//   - at rest there is no animation frame at all, only a timer for the next blink, and none in a hidden tab or asleep;
//   - with reduced motion the mood still changes, without gestures, blinking or eye tracking;
//   - a result line makes him react once, only shortly after the person did something, never an old line redrawn;
//   - with no face (hidden) every call is a no-op, and hiding him stops his listeners.
// Run: node tests/test_the_wallets_helper_shows_what_is_happening_on_his_face_and_rests_when_nothing_is.mjs
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
const ST = join(dirname(fileURLToPath(import.meta.url)), "..", "static");
const { makeFace, MOODS, GESTURES, eyeShape, mouthShape } = await import(join(ST, "guide-face.js"));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };

function world({ still = false } = {}) {
  let t = 1000, frames = [], timers = [], id = 0; const on = {};
  const doc = { hidden: false, addEventListener: (n, f) => (on[n] ||= []).push(f), removeEventListener: (n, f) => { on[n] = (on[n] || []).filter((x) => x !== f); } };
  const win = { document: doc, performance: { now: () => t }, matchMedia: () => ({ matches: still }),
    requestAnimationFrame: (f) => { frames.push([++id, f]); return id; }, cancelAnimationFrame: (n) => { frames = frames.filter((x) => x[0] !== n); },
    setTimeout: (f, ms) => { timers.push([++id, t + ms, f]); return id; }, clearTimeout: (n) => { timers = timers.filter((x) => x[0] !== n); } };
  const parts = {};
  const svg = { getBoundingClientRect: () => ({ left: 300, top: 700, width: 56, height: 56 }),
    set innerHTML(h) { for (const m of h.matchAll(/data-p="(\w+)"/g)) { const at = {}; parts[m[1]] = { getAttribute: () => m[1], setAttribute: (k, v) => { at[k] = String(v); }, at }; } },
    querySelectorAll: () => Object.values(parts) };
  const run = (ms) => { let n = 0; for (const end = t + ms; t < end;) { t += 16; const f = frames; frames = []; f.forEach((x) => { n++; x[1](t); }); const due = timers.filter((x) => x[1] <= t); timers = timers.filter((x) => x[1] > t); due.forEach((x) => x[2]()); } return n; };
  return { win, svg, parts, run, doc, fire: (n, e = {}) => (on[n] || []).forEach((f) => f(e)), waiting: () => frames.length, timers: () => timers.length, listeners: () => Object.values(on).flat().length };
}
const picture = (w) => JSON.stringify(Object.values(w.parts).map((p) => p.at));

let w = world({ still: true }), f = makeFace(w.svg, w.win); w.run(50);
const seen = {}; for (const m of Object.keys(MOODS)) { f.mood(m); w.run(50); seen[m] = picture(w); f.mood("calm"); w.run(50); ok(picture(w) === seen.calm || m === "calm" && !!(seen.calm = picture(w)), `calm after "${m}" is the same calm`); }
ok(new Set(Object.values(seen)).size === Object.keys(MOODS).length, "every mood looks different from every other");
ok(!/NaN|undefined|Infinity/.test(Object.values(seen).join("")), "every mood draws real numbers");
f.gesture("wave"); w.fire("pointermove", { clientX: 0, clientY: 0 }); w.run(200);
ok(picture(w) === seen.calm && w.timers() === 0 && w.waiting() === 0, "reduced motion: no gesture, no eye tracking, no blink, nothing scheduled");

w = world(); f = makeFace(w.svg, w.win); w.run(1500);
ok(w.waiting() === 0 && w.timers() === 1, "at rest: no frames, one timer for the next blink");
const n = w.run(20000); ok(n > 0 && n < 20000 / 16 * 0.12, `an idle minute is mostly still (${n} frames in 20 s)`);
for (const g of Object.keys(GESTURES)) { f.gesture(g); w.run(120); ok(!/NaN|undefined/.test(picture(w)) && f.state().gestures.includes(g), `"${g}" draws`); w.run(5000); ok(!f.state().gestures.length, `"${g}" ends by itself`); }
f.mood("happy", 1000); w.run(400); ok(f.state().mood === "happy", "a passing mood shows"); w.run(1200); ok(f.state().mood === "calm", "and passes");
f.mood("think"); w.run(100000); ok(f.state().mood === "think", "he does not doze off while thinking");
f.mood("calm"); w.run(90000); ok(f.state().mood === "sleepy" && w.run(3000) === 0 && w.timers() === 0, "left alone he sleeps, with nothing scheduled");
w.fire("keydown"); w.run(200); ok(f.state().mood === "surprised", "a key wakes him"); w.run(1500);
f.look({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 20, height: 20 }) }); w.run(800);
const px = (s) => +/translate\((-?[\d.]+)/.exec(s.at.transform)[1]; ok(px(w.parts.pupilL) < -0.5, "his eyes go to the thing he points at");
w.doc.hidden = true; w.run(9000); ok(w.waiting() === 0 && w.timers() === 0, "a hidden tab has no frames and no timers");
f.stop(); w.doc.hidden = false; f.mood("happy"); ok(w.listeners() === 0 && w.waiting() === 0, "stopped: no listeners, and a late mood does nothing");
ok(eyeShape(24, 37, 4, 5, 0, 1).line && eyeShape(24, 37, 4, 5, 1, 0).line && !eyeShape(24, 37, 4, 5, 0, 0).line, "a laughing or shut eye is a line, an open one is not");
ok(mouthShape(32, 46, 4, 3, 0) !== mouthShape(32, 46, 4, -3, 0), "a smile and a frown differ");

// the wallet's side, with the page's own functions
const js = readFileSync(join(ST, "interface.js"), "utf8");
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };
let now = 1e6; const said = [];
const face = { mood: (m) => said.push(m), gesture: () => {}, look: (e) => said.push(e ? "look" : "ahead"), say: () => {} };
const mk = new Function("guideInit", "_gdChat", "$", "Date", cut("function guideFeel(", "\nfunction _gdSpot(") + "\nreturn { guideFeel, guideHeard };");
const init = { _face: face }, chat = { busy: false }, W = mk(init, chat, () => null, { now: () => now });
const last = (fn) => { said.length = 0; fn(); return said.filter((x) => MOODS[x]).pop() || null; };
for (const [what, arg, want] of [["think", 0, "think"], ["answer", "x", "happy"], ["sorry", 0, "sorry"], ["listen", 0, "listen"], ["hello", "x", "hello"], ["bye", 0, "bye"], ["calm", 0, "calm"]])
  ok(last(() => W.guideFeel(what, arg)) === want, `"${what}" shows as ${want}`);
ok(last(() => W.guideHeard("err", "refused")) === null, "a line nobody caused leaves him alone");
init._did = now; ok(last(() => W.guideHeard("err", "refused")) === "sorry", "a refusal after a tap: sorry");
ok(last(() => W.guideHeard("err", "refused")) === null, "the same line drawn again: nothing");
ok(last(() => W.guideHeard("ok", "sent")) === "happy", "a success: glad");
ok(last(() => W.guideHeard("faint", "loading")) === null, "a plain status line: nothing");
chat.busy = true; ok(last(() => W.guideHeard("ok", "other")) === null, "he keeps thinking while an answer loads"); chat.busy = false;
now += 91000; ok(last(() => W.guideHeard("ok", "later")) === null, "long after the last tap: nothing");
init._face = null; init._did = now; W.guideFeel("hello", "x"); W.guideHeard("ok", "z"); ok(true, "with no face every call is a no-op");
const ask = cut("async function guideAsk(", "\n/* He waves goodbye");
ok(ask.lastIndexOf("guideFeel(turn.sorry") > ask.lastIndexOf("guideChat()"), "the answer's mood comes after the chat is redrawn, which sets listening");
ok((ask.match(/sorry: true/g) || []).length === 2, "a refusal and a lost connection both count as sorry");
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

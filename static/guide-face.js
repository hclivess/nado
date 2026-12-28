/* THE HELPER'S FACE. Nado (the wallet's helper, static/interface.js "THE GUIDE") is one small drawing whose brows, lids,
 * eyes, mouth, body and hand are numbers. A MOOD is a set of those numbers, a GESTURE is a short movement on top of it
 * (a nod, a wave, talking), and every frame eases the drawing towards where it should be. So any mood runs into any other
 * without a cut, and nothing here knows about the wallet: it says mood(), gesture(), look().
 *
 * INVARIANTS
 *  - The loop stops as soon as the face is at rest. A wallet tab stays open for days; it must cost nothing while idle.
 *  - Reduced motion: moods still change (they carry meaning), at once and without gestures, blinking or eye tracking.
 */
const REST = { browL: 0, browR: 0, frown: 0, lid: 0, smile: 0.1, curve: 2.6, open: 0, width: 3.6, blush: 0.5, tilt: 0, lift: 0, squash: 0, hand: 0, eyeX: 0, eyeY: 0 };
/* browL/browR: raised (+) or lowered (-). frown: inner brow ends down (+, stern) or up (-, worried). lid: 0 open .. 1 shut.
 * smile: the lower lid pushed up by the cheeks. curve: mouth corners up (+) or down (-). hand: 0 hidden .. 1 raised. */
export const MOODS = {
  calm: {},
  hello: { browL: 1.6, browR: 1.6, smile: 0.2, curve: 4, open: 2.4, width: 4.6, blush: 0.8, hand: 1 },
  listen: { browL: 1.6, browR: 0.6, curve: 2, width: 3, tilt: 5 },
  think: { browL: 2.2, browR: -0.8, frown: 0.5, lid: 0.15, curve: 0.2, width: 2.4, tilt: -5, eyeX: 0.7, eyeY: -1 },
  happy: { browL: 1.4, browR: 1.4, smile: 0.95, curve: 4.6, open: 2.8, width: 5, blush: 0.95 },
  sorry: { browL: 0.6, browR: 0.6, frown: -2, lid: 0.18, smile: 0, curve: -2.6, width: 3.2, blush: 0.35, tilt: -4, squash: 0.05, eyeY: 0.6 },
  surprised: { browL: 3, browR: 3, smile: 0, lid: -0.18, curve: 0.4, open: 3.2, width: 2.2, squash: -0.05 },
  point: { browL: 1.2, browR: 1.2, smile: 0.2, curve: 3.4, open: 0.8, width: 4 },
  bye: { browL: 1, browR: 1, frown: -1, smile: 0.2, curve: 3, width: 4, hand: 1 },
  sleepy: { browL: -0.6, browR: -0.6, lid: 0.93, smile: 0, curve: 1, width: 2.4, blush: 0.6, tilt: 4, squash: 0.05 },
};
const S = Math.sin, TAU = Math.PI * 2;
/* What a gesture adds t seconds in; `k` fades it in and out, so it ends where it began. */
export const GESTURES = {
  nod: { secs: 0.9, add: (t, k) => ({ lift: -2.4 * k * S(t * 14), eyeY: 0.5 * k * S(t * 14) }) },
  shake: { secs: 0.9, add: (t, k) => ({ turn: 2.6 * k * S(t * 16) }) },
  wave: { secs: 2.2, add: (t, k) => ({ swing: 24 * k * S(t * 11), tilt: 3 * k * S(t * 5.5) }) },
  hop: { secs: 0.7, add: (t, k) => ({ lift: 7 * Math.max(0, S(Math.min(1, t / 0.5) * Math.PI)), squash: t > 0.5 ? 0.1 * S((t - 0.5) / 0.2 * Math.PI) : -0.05 * k }) },
  poke: { secs: 0.45, add: (t) => ({ squash: 0.13 * Math.exp(-t * 7) * Math.cos(t * 26) }) },
  wink: { secs: 0.5, add: (t) => ({ wink: S(Math.min(1, t / 0.5) * Math.PI) }) },
  notice: { secs: 0.35, add: (t, k) => ({ browL: 1.2 * k, browR: 1.2 * k }) },
  talk: { secs: 2, add: (t, k) => ({ open: k * (1.3 + 1.1 * S(t * 17) + 0.8 * S(t * 27 + 1)), width: 0.6 * k * S(t * 11), lift: 0.7 * k * S(t * 6), browL: 0.7 * k * S(t * 3.1), browR: 0.7 * k * S(t * 3.1 + 0.5) }) },
};
const r = (n) => Math.round(n * 100) / 100;
/** The opening between the two lids: an ellipse when open, a line when shut, an upward crescent when the cheeks push up. */
export function eyeShape(cx, cy, rx, ry, lid, smile) {
  const shut = Math.min(1, Math.max(-0.3, lid)), low = ry * (1 - 1.55 * smile) * (1 - shut), up = Math.max(ry * (1 - shut), -low + 0.6), base = cy + shut * ry * 0.45;
  return { path: `M${r(cx - rx)} ${r(base)}C${r(cx - rx)} ${r(base - up * 1.33)} ${r(cx + rx)} ${r(base - up * 1.33)} ${r(cx + rx)} ${r(base)}C${r(cx + rx)} ${r(base + low * 1.33)} ${r(cx - rx)} ${r(base + low * 1.33)} ${r(cx - rx)} ${r(base)}Z`,
    gap: up + low, line: shut > 0.7 || smile > 0.7 };
}
export function mouthShape(cx, cy, width, curve, open) {
  const o = Math.max(0, open), top = cy - curve * 0.35 + (curve > 0 ? 0 : -o * 0.5), mid = top + curve - o * 0.25;
  return `M${r(cx - width)} ${r(top)}Q${r(cx)} ${r(mid)} ${r(cx + width)} ${r(top)}Q${r(cx)} ${r(mid + o * 2.2)} ${r(cx - width)} ${r(top)}Z`;
}
const FACE = `<g data-p="body"><g data-p="hand"><path d="M50 43c5-1 8-5 9-9" fill="none" stroke="#00ad93" stroke-width="4" stroke-linecap="round"/><circle cx="59.5" cy="31.5" r="4.4" fill="#35d6b4"/></g>
<path d="M32 6c11 10 20 19 20 31a20 20 0 0 1-40 0c0-12 9-21 20-31z" fill="#35d6b4"/><path d="M32 6c11 10 20 19 20 31a20 20 0 0 1-9 16.7C49 48 47 30 32 6z" fill="#00ad93"/>
<g data-p="face"><g data-p="blush" fill="#ff9fb2"><ellipse cx="18.8" cy="45" rx="3" ry="1.8"/><ellipse cx="45.2" cy="45" rx="3" ry="1.8"/></g>
<clipPath id="gdEyeL"><path data-p="clipL"/></clipPath><clipPath id="gdEyeR"><path data-p="clipR"/></clipPath>
<path data-p="eyeL" fill="#fff" stroke="#0b2a26" stroke-linejoin="round"/><path data-p="eyeR" fill="#fff" stroke="#0b2a26" stroke-linejoin="round"/>
<g clip-path="url(#gdEyeL)"><g data-p="pupilL"><circle cx="24.5" cy="37.5" r="2.5" fill="#0b2a26"/><circle cx="25.4" cy="36.5" r=".85" fill="#fff"/></g></g>
<g clip-path="url(#gdEyeR)"><g data-p="pupilR"><circle cx="39.5" cy="37.5" r="2.5" fill="#0b2a26"/><circle cx="40.4" cy="36.5" r=".85" fill="#fff"/></g></g>
<path data-p="browL" fill="none" stroke="#0b5a4e" stroke-width="1.7" stroke-linecap="round"/><path data-p="browR" fill="none" stroke="#0b5a4e" stroke-width="1.7" stroke-linecap="round"/>
<path data-p="mouth" fill="#7a2338" stroke="#0b2a26" stroke-width="1.8" stroke-linejoin="round"/></g></g>`;

let faces = 0;
export function makeFace(svg, win = window) {
  const doc = win.document, still = win.matchMedia ? win.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  svg.innerHTML = FACE.replace(/gdEye/g, "gdEye" + ++faces);   // ids are page-wide: two faces with one id would wear each other's eyelids
  const p = {}; svg.querySelectorAll("[data-p]").forEach((e) => { p[e.getAttribute("data-p")] = e; });
  const now = { ...REST, turn: 0 };
  let mood = "calm", base = "calm", until = 0, target = null, aim = [0, 0], acts = [], last = 0, frame = 0, wake = 0, blinkAt = 0, seen = 0, gone = false;
  const clock = () => win.performance.now();

  function draw(v) {
    const lx = v.eyeX * 1.7, ly = v.eyeY * 1.9;
    p.body.setAttribute("transform", `translate(0 ${r(-v.lift)}) rotate(${r(v.tilt)} 32 57) translate(${r(-32 * v.squash)} ${r(57 * v.squash)}) scale(${r(1 + v.squash)} ${r(1 - v.squash)})`);
    p.face.setAttribute("transform", `translate(${r(v.eyeX * 1.1 + v.turn)} ${r(v.eyeY * 0.9)})`);   // the whole face leads a little: that is what reads as turning the head
    p.blush.setAttribute("opacity", r(v.blush));
    for (const [k, cx, wink] of [["L", 24.5, 0], ["R", 39.5, v.wink || 0]]) {
      const e = eyeShape(cx, 37, 4, 5, v.lid + (1 - v.lid) * Math.max(wink, v.blink || 0), v.smile);
      p["eye" + k].setAttribute("d", e.path); p["clip" + k].setAttribute("d", e.path);
      p["eye" + k].setAttribute("stroke-width", e.line || e.gap < 3.4 ? 1.6 : 0);
      p["eye" + k].setAttribute("fill", e.line ? "#0b2a26" : "#fff"); p["pupil" + k].setAttribute("opacity", e.line ? 0 : 1);
      p["pupil" + k].setAttribute("transform", `translate(${r(lx)} ${r(ly)})`);
      const s = k === "L" ? 1 : -1, y = 29.6 - v["brow" + k];
      p["brow" + k].setAttribute("d", `M${r(cx - 3.4 * s)} ${r(y + 0.5 - v.frown * 0.4)}Q${cx} ${r(y - 1.3)} ${r(cx + 3.4 * s)} ${r(y + 0.5 + v.frown * 0.8)}`);
    }
    p.mouth.setAttribute("d", mouthShape(32, 46.3, v.width, v.curve, v.open));
    p.hand.setAttribute("opacity", r(Math.min(1, v.hand * 2)));
    p.hand.setAttribute("transform", `rotate(${r((v.swing || 0) + (1 - v.hand) * 70)} 49 43)`);
  }
  function wanted(t) {
    if (until && t >= until) { until = 0; mood = base; }
    const w = { ...REST, ...MOODS[mood], turn: 0 };
    if (target && !still.matches) {
      const b = svg.getBoundingClientRect(), a = target.getBoundingClientRect ? target.getBoundingClientRect() : null;
      aim = a && a.width ? [a.left + a.width / 2 - b.left - b.width / 2, a.top + a.height / 2 - b.top - b.height / 2] : target.x !== undefined ? [target.x - b.left - b.width / 2, target.y - b.top - b.height / 2] : [0, 0];
      const d = Math.hypot(aim[0], aim[1]), g = d ? Math.min(1, d / 90) / d : 0;
      if (mood !== "think" && mood !== "sleepy") { w.eyeX = aim[0] * g; w.eyeY = aim[1] * g; }
    }
    return w;
  }
  function step(t) {
    frame = 0; if (gone) return;
    const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016); last = t;
    const w = wanted(t), e = still.matches ? 1 : 1 - Math.exp(-dt * 13); let moving = false;
    for (const k in w) { now[k] += (w[k] - now[k]) * e; if (Math.abs(w[k] - now[k]) > 0.012) moving = true; else now[k] = w[k]; }
    const v = { ...now };
    if (still.matches) acts = [];
    acts = acts.filter((a) => (t - a.at) / 1000 < a.secs);
    for (const a of acts) {
      const s = (t - a.at) / 1000, k = Math.min(1, s / 0.12, (a.secs - s) / 0.2), add = GESTURES[a.name].add(Math.max(0, s), Math.max(0, k));
      for (const n in add) v[n] = (v[n] || 0) + add[n];
    }
    const b = (t - blinkAt) / 150; if (!still.matches && b >= 0 && b < 1) { v.blink = S(b * Math.PI); moving = true; }
    draw(v);
    if (moving || acts.length) run(); else rest(t);
  }
  const run = () => { if (!frame && !gone) { if (wake) { win.clearTimeout(wake); wake = 0; } frame = win.requestAnimationFrame(step); } };
  /* At rest: no frames. One timer, for whichever comes first of the next blink, the end of a passing mood, or dozing off. */
  function rest(t) {
    last = 0; if (wake || doc.hidden) return;
    const asleep = mood === "sleepy", due = [];
    if (until) due.push(until - t);
    if (!still.matches && !asleep) { if (blinkAt <= t) blinkAt = t + 2400 + Math.random() * 3600; due.push(blinkAt - t); if (base === "calm" && !until) due.push(seen + 75000 - t); }
    if (!due.length) return;
    wake = win.setTimeout(() => { wake = 0; const c = clock(); if (base === "calm" && !until && !asleep && !still.matches && c - seen >= 75000) mood = "sleepy"; run(); }, Math.max(16, Math.min(...due)));
  }
  function stir(ev) {
    if (gone) return;
    seen = clock();
    if (mood === "sleepy") { set("surprised", 700); }
    if (still.matches) return;
    if (ev && ev.clientX !== undefined && !(target && target.getBoundingClientRect)) { target = { x: ev.clientX, y: ev.clientY }; run(); }
  }
  /** A mood for `ms`, or until the next one when no time is given. */
  function set(name, ms = 0) {
    if (!MOODS[name]) return;
    mood = name; if (ms) until = clock() + ms; else { base = name; until = 0; }
    seen = clock(); run();
  }
  function gesture(name, secs) { const g = GESTURES[name]; if (!g || still.matches || gone) return; acts = acts.filter((a) => a.name !== name); acts.push({ name, at: clock(), secs: secs || g.secs }); run(); }
  const onShow = () => { if (!doc.hidden) { seen = clock(); run(); } };
  doc.addEventListener("pointermove", stir, { passive: true });
  doc.addEventListener("pointerdown", stir, { passive: true });
  doc.addEventListener("keydown", stir, { passive: true });
  doc.addEventListener("visibilitychange", onShow);
  seen = clock(); blinkAt = seen + 1800; draw({ ...now }); run();
  return { mood: set, gesture,
    /** Keep the eyes on an element; look(null) goes back to following the pointer. */
    look(el) { target = el || null; run(); },
    /** As long as it takes to say this much, within reason. */
    say(text) { gesture("talk", Math.min(4.5, Math.max(0.9, String(text || "").length / 45))); },
    state: () => ({ mood, base, awake: !!frame, gestures: acts.map((a) => a.name) }),
    stop() { gone = true; if (frame) win.cancelAnimationFrame(frame); if (wake) win.clearTimeout(wake); for (const [n, f] of [["pointermove", stir], ["pointerdown", stir], ["keydown", stir], ["visibilitychange", onShow]]) doc.removeEventListener(n, f); } };
}

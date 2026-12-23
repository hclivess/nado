// playtable.js — how a board FEELS (#260): pieces that travel, turn and land, a quiet sound for each, a score that
// counts up, stars. The nine sealed games redraw their whole board from the plan on every tap; before this file that was
// a cut from one still picture to the next, and the operator called them "very boring". Nothing here knows any rules.
//
//   flip(el, draw)   run draw() (which refills el) and move every piece from where it was to where it is now:
//     data-k="…"       which piece this is. The same key before and after = the same piece, so it travels
//     data-s="…"       which side is up. Changed = the piece turns over, showing the old face until it is edge-on
//     data-in="x,y"    where a piece that was not on the board comes from, in % of its own size (default: it pops in)
// Import-safe outside a browser (the page tests load the games in node).

const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const box = (e) => e.getBoundingClientRect();

export function flip(el, draw) {
  const was = new Map(), had = typeof el.querySelectorAll === "function" && typeof el.animate === "function" && !calm();
  if (had) for (const e of el.querySelectorAll("[data-k]")) was.set(e.dataset.k, { r: box(e), s: e.dataset.s, bg: getComputedStyle(e).background });
  // INVARIANT: a redraw gives the keyboard its place back, or every tap with Enter would throw the player to the page top
  const f = typeof document !== "undefined" && document.activeElement, held = f && el.contains && el.contains(f) ? f.dataset.f || f.dataset.k : null;
  draw();
  if (!had) return;
  const now = [...el.querySelectorAll("[data-k]")];
  if (held != null) { const e = now.concat(...el.querySelectorAll("[data-f]")).find((x) => (x.dataset.f || x.dataset.k) === held); if (e) e.focus({ preventScroll: true }); }
  const rects = now.map(box);           // read everything first, then animate: no layout between two pieces
  let turned = 0, fresh = 0;
  now.forEach((e, i) => {
    const a = was.get(e.dataset.k), r = rects[i];
    if (!r.width) return;
    if (!a) {
      const [x, y] = (e.dataset.in || "").split(",").map(Number);
      const from = e.dataset.in ? `translate(${x}%, ${y}%)` : "scale(.5)";
      e.animate([{ transform: from, opacity: e.dataset.in ? 1 : 0 }, { transform: "none", opacity: 1 }],
        { duration: e.dataset.in ? 420 : 240, delay: was.size ? 0 : Math.min(fresh++ * 14, 420), easing: "cubic-bezier(.2,.9,.3,1.15)", fill: "backwards" });
      return;
    }
    if (a.s !== e.dataset.s) {
      const bg = getComputedStyle(e).background;
      e.animate([{ transform: "scaleX(1)", background: a.bg }, { transform: "scaleX(0)", background: a.bg, offset: .5, easing: "ease-out" },
        { transform: "scaleX(0)", background: bg, offset: .501 }, { transform: "scaleX(1)", background: bg }], { duration: 340, delay: turned++ * 38, easing: "ease-in", fill: "backwards" });
      return;
    }
    const dx = a.r.left - r.left, dy = a.r.top - r.top;
    if (Math.abs(dx) + Math.abs(dy) < 2 || !a.r.width) return;
    e.style.zIndex = "3";
    e.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${a.r.width / r.width})` }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(.3,.8,.3,1)" })
      .onfinish = () => { e.style.zIndex = ""; };
  });
}

// ---- sound: a few soft notes, made here (nothing to download). On by default, and the choice is kept -----------------
const KEY = "nado_table_sound";
let ac = null;
export const soundOn = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };
export const setSound = (on) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch {} };
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];          // five notes to the octave: any two of them agree
const NOTES = {
  place: [[180, 0, .07, "triangle", .22]], lift: [[240, 0, .05, "sine", .12]],
  finish: [[392, 0, .5, "sine", .12], [494, .06, .5, "sine", .11], [587, .12, .7, "sine", .11]],
};
export function sfx(name, n = 0) {
  if (!soundOn() || typeof AudioContext === "undefined") return;
  try {
    ac = ac || new AudioContext(); if (ac.state === "suspended") ac.resume();
    const up = (k) => 392 * 2 ** (SCALE[Math.min(k, SCALE.length - 1)] / 12);
    const notes = name === "score" ? [[180, 0, .06, "triangle", .2], [up(n), .04, .28, "sine", .14]] : name === "star" ? [[up(4 + n * 2), 0, .45, "sine", .14]] : NOTES[name] || NOTES.place;
    for (const [hz, at, len, type, vol] of notes) {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
      o.type = type; o.frequency.value = hz; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + len);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len + .02);
    }
  } catch {}
}
export const buzz = () => { try { navigator.vibrate && navigator.vibrate(8); } catch {} };

// ---- the score ------------------------------------------------------------------------------------------------------
// counts from what stands there to n, and lets the difference float up beside it
export function countTo(el, n, quiet) {
  const from = Number(el.dataset.n || 0); el.dataset.n = n;
  if (from === n || quiet || calm() || typeof requestAnimationFrame !== "function") { el.textContent = n; return; }
  const t0 = performance.now(), my = (el._c = (el._c || 0) + 1);
  const step = (t) => { if (el._c !== my) return; const p = Math.min(1, Math.max(0, (t - t0) / 350)); el.textContent = Math.round(from + (n - from) * (1 - (1 - p) ** 3)); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
  if (n > from && el.parentElement) {
    const f = document.createElement("i"); f.className = "gain"; f.textContent = "+" + (n - from); el.parentElement.append(f);
    f.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-26px)", opacity: 0 }], { duration: 900, easing: "ease-out" }).onfinish = () => f.remove();
  }
}
// three stars, by how near a run comes to the computer's. The computer searches; it is not always the best there is.
export const STAR_AT = [0.6, 0.8, 0.95];
export const starsFor = (score, best) => !best || best <= 0 ? 0 : STAR_AT.filter((s) => score >= best * s).length;
const STAR = '<path d="M12 2.6l2.9 6 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.5l6.5-.9z"/>';
export const starSvg = (on) => `<svg class="st${on ? " on" : ""}" viewBox="0 0 24 24" aria-hidden="true">${STAR}</svg>`;

// a small handful of coins, once, when a run earns its third star
export function coins(el) {
  if (calm() || !el.animate) return;
  for (let i = 0; i < 22; i++) {
    const c = document.createElement("i"), a = (i / 22) * Math.PI * 2, d = 70 + (i * 37) % 60; c.className = "coin"; el.append(c);
    c.animate([{ transform: "translate(-50%,-50%) rotateY(0)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 40}px) rotateY(540deg)`, opacity: 1, offset: .5 },
      { transform: `translate(${Math.cos(a) * d * 1.25}px, ${Math.sin(a) * d + 70}px) rotateY(900deg)`, opacity: 0 }], { duration: 1100 + (i % 5) * 90, easing: "cubic-bezier(.2,.7,.5,1)" }).onfinish = () => c.remove();
  }
}

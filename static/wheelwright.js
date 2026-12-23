// wheelwright.js — Wheelwright (#249, the roulette's successor): the same wheel of numbers and the same twelve steps for
// both players, choose the order and the direction. The rules live in wheelwrightrules.js, the table and the seal in
// sealedduel.js, the contract in execnode/games/wheelwright.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { TAG, RUN_BITS, POCKETS, STEPS, deal, landing, pays, emptyPlan, evaluate, planOf, score, best } from "./wheelwrightrules.js";

const CID = "7c0d31b953c7b5fa4bb83c0efa795c67";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("wheelwright." + k, d, v) : d;
const at = (i, r) => { const a = i / POCKETS * 2 * Math.PI - Math.PI / 2; return [(200 + r * Math.cos(a)).toFixed(1), (200 + r * Math.sin(a)).toFixed(1)]; };
const COLOUR = () => [T("c0", "teal"), T("c1", "amber"), T("c2", "violet")];
const turn = (back) => '<svg class="way" viewBox="0 0 24 24" aria-hidden="true"' + (back ? ' style="transform:scaleX(-1)"' : "") + '><path d="M5 13a7 7 0 1 1 2.5 5.4M19.5 5.5 19 10l-4.5-.6"/></svg>';

// THE WHEEL IS THE BOARD: every pocket the marker can reach now carries what stopping there would bring, and is tapped.
// (Until #260 the choices were 24 buttons under the wheel.) No two free steps of different length reach the same pocket:
// lengths stop at 11 of 24 pockets, so forwards and backwards never meet. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const d = deal(g), { stops, seen, at: here } = evaluate(g, plan), colour = COLOUR(), used = new Set(stops.map((s) => s.c - 1 >> 1));
  const set = (list) => onEdit({ v: [...list, ...Array(STEPS).fill(0)].slice(0, STEPS), sel: 0 }), route = stops.map((s) => s.c);
  const reach = new Map();                                  // pocket -> {c, len, back, pts}
  if (onEdit) d.steps.forEach((len, j) => { if (!used.has(j)) for (const back of [0, 1]) { const c = 1 + 2 * j + back, to = landing(d, here, c); if (!reach.has(to)) reach.set(to, { c, len, back, pts: pays(d, here, to, seen) }); } });
  const [mx, my] = at(here, 164), rack = d.steps.map((len, j) => [len, used.has(j)]).sort((x, y) => x[0] - y[0]);
  el.innerHTML = (onEdit && reach.size ? '<p class="hint">' + T("hint", "Tap a lit pocket to send the marker there. The gold number is what the stop brings: double when both pockets share a colour.") + "</p>" : "")
    + '<div class="board wheelbox"><svg class="wheel" viewBox="0 0 400 400" role="group" aria-label="' + T("wheel", "The wheel. The marker stands on pocket {n}.", { n: here + 1 }) + '">'
    + '<defs><radialGradient id="ww-hub"><stop offset="0" stop-color="#7a5430"/><stop offset=".55" stop-color="#4b3220"/><stop offset="1" stop-color="#2b1c11"/></radialGradient></defs>'
    + '<circle class="rim" cx="200" cy="200" r="194"/><circle class="hub" cx="200" cy="200" r="139" fill="url(#ww-hub)"/>'
    + stops.map((s, i) => { const [x1, y1] = at(s.from, 139), [x2, y2] = at(s.to, 139); return '<path class="path' + (s.points ? "" : " none") + (i === stops.length - 1 ? " last" : "") + '" d="M' + x1 + " " + y1 + "Q200 200 " + x2 + " " + y2 + '"/>'; }).join("")
    + d.pockets.map(([num, c], i) => {
      const [x, y] = at(i, 166), [bx, by] = at(i, 121), r = reach.get(i);
      return '<g class="pocket c' + c + (seen.has(i) ? " paid" : "") + (r ? " can" : "") + '"' + (r ? ' role="button" tabindex="0" data-f="p' + i + '" data-c="' + r.c + '" data-len="' + r.len + '" aria-label="' + colour[c] + " " + num + ": +" + r.pts + ", " + (r.back ? T("back", "{n} backwards", { n: r.len }) : T("fwd", "{n} forwards", { n: r.len })) + '"' : "") + ">"
        + '<circle cx="' + x + '" cy="' + y + '" r="20"/><text x="' + x + '" y="' + y + '">' + num + "</text>"
        + (r ? '<g class="pay' + (r.pts > num ? " twice" : r.pts ? "" : " nil") + '"><circle cx="' + bx + '" cy="' + by + '" r="15"/><text x="' + bx + '" y="' + by + '">' + r.pts + "</text></g>" : "") + "</g>";
    }).join("")
    + '<circle class="plate" cx="200" cy="200" r="50"/><text class="mid" x="200" y="198">' + stops.length + "/" + STEPS + '</text><text class="midsub" x="200" y="220">' + T("steps", "steps") + "</text></svg>"
    + '<i class="marker" data-k="marker" style="left:' + mx / 4 + "%;top:" + my / 4 + '%"></i></div>'
    + (onEdit ? '<div class="rack" dir="ltr">' + rack.map(([len, gone]) => '<span class="chipstep' + (gone ? " gone" : "") + '" data-len="' + len + '">' + len + "</span>").join("") + "</div>" : "")
    + (stops.length ? '<div class="route"><span class="lbl">' + T("route", "Route") + "</span>" + stops.map((s, i) => '<button type="button" class="stop c' + d.pockets[s.to][1] + '" data-i="' + i + '"' + (onEdit ? "" : " disabled") + ' aria-label="' + (i + 1) + ": +" + s.points + '">' + turn(s.c - 1 & 1) + d.steps[s.c - 1 >> 1] + "<b>+" + s.points + "</b>" + (s.twice ? "<small>×2</small>" : "") + "</button>").join("") + "</div>"
      + (onEdit ? '<p class="small dim">' + T("undo", "Tap a stop to go back to where the marker stood before it.") + "</p>" : "") : "");
  if (!onEdit) return;
  el.querySelectorAll(".can").forEach((b) => {
    const chips = [...el.querySelectorAll('.chipstep[data-len="' + b.dataset.len + '"]:not(.gone)')].slice(0, 1), aim = (on) => () => chips.forEach((x) => x.classList.toggle("aim", on));
    b.onclick = () => set([...route, +b.dataset.c]);
    b.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.onclick(); } };
    b.onmouseenter = b.onfocus = aim(true); b.onmouseleave = b.onblur = aim(false);
  });
  el.querySelectorAll(".stop").forEach((b) => { b.onclick = () => set(route.slice(0, +b.dataset.i)); });
}

const dapp = new NadoDapp({ cid: CID, app: "Wheelwright" });
const duel = new SealedDuel(dapp, {
  game: "wheelwright", icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Wheelwright duel"),
  inviteBody: (gm) => T("inviteBody", "The same wheel and the same twelve steps for both of you. The better route takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same wheel, same twelve steps for both of us. Can you find a better route than mine? Wheelwright on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "walletcard", "bankroll"]);

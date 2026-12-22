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

// the wheel with the route so far, the steps still in the box, then the route. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const d = deal(g), { stops, seen, at: here } = evaluate(g, plan), colour = COLOUR(), used = new Set(stops.map((s) => s.c - 1 >> 1));
  const free = d.steps.map((len, j) => [len, j]).filter(([, j]) => !used.has(j)).sort((a, b) => a[0] - b[0]);
  const set = (list) => onEdit({ v: [...list, ...Array(STEPS).fill(0)].slice(0, STEPS), sel: 0 }), route = stops.map((s) => s.c);
  el.className = "table" + (onEdit ? "" : " done");
  el.innerHTML = '<svg class="wheel" viewBox="0 0 400 400" role="img" aria-label="' + T("wheel", "The wheel. The marker stands on pocket {n}.", { n: here + 1 }) + '">'
    + '<circle class="rim" cx="200" cy="200" r="194"/><circle class="hub" cx="200" cy="200" r="132"/>'
    + stops.map((s, i) => { const [x1, y1] = at(s.from, 126), [x2, y2] = at(s.to, 126); return '<path class="path' + (s.points ? "" : " none") + (i === stops.length - 1 ? " last" : "") + '" d="M' + x1 + " " + y1 + "Q200 200 " + x2 + " " + y2 + '"/>'; }).join("")
    + d.pockets.map(([num, c], i) => { const [x, y] = at(i, 164); return '<g class="pocket c' + c + (seen.has(i) ? " paid" : "") + (i === here ? " here" : "") + '" data-p="' + i + '"><circle cx="' + x + '" cy="' + y + '" r="19"/><text x="' + x + '" y="' + y + '">' + num + "</text></g>"; }).join("")
    + '<circle class="plate" cx="200" cy="203" r="54"/><text class="mid" x="200" y="196">' + stops.length + "/" + STEPS + '</text><text class="midsub" x="200" y="222">' + T("steps", "steps") + "</text></svg>"
    + (onEdit && free.length ? '<p class="hint">' + T("hint", "Each step moves the marker forwards or backwards by its length. The number beside it is what the stop would bring.") + "</p>"
      + '<div class="steps">' + free.map(([len, j]) => '<div class="step">' + [1, 0].map((back) => {
        const c = 1 + 2 * j + back, to = landing(d, here, c), pts = pays(d, here, to, seen);
        return '<button type="button" class="go c' + d.pockets[to][1] + (pts ? "" : " nil") + '" data-c="' + c + '" data-to="' + to + '" aria-label="' + (back ? T("back", "{n} backwards", { n: len }) : T("fwd", "{n} forwards", { n: len })) + ": +" + pts + ", " + colour[d.pockets[to][1]] + '">' + turn(back) + "<b>" + len + "</b><span>+" + pts + "</span></button>";
      }).join("") + "</div>").join("") + "</div>" : "")
    + (stops.length ? '<div class="route"><span class="lbl">' + T("route", "Route") + "</span>" + stops.map((s, i) => '<button type="button" class="stop c' + d.pockets[s.to][1] + '" data-i="' + i + '"' + (onEdit ? "" : " disabled") + ' aria-label="' + (i + 1) + ": +" + s.points + '">' + turn(s.c - 1 & 1) + d.steps[s.c - 1 >> 1] + "<b>+" + s.points + "</b>" + (s.twice ? "<small>×2</small>" : "") + "</button>").join("") + "</div>"
      + (onEdit ? '<p class="hint">' + T("undo", "Tap a stop to go back to where the marker stood before it.") + "</p>" : "") : "");
  if (!onEdit) return;
  el.querySelectorAll(".go").forEach((b) => {
    const p = el.querySelector('.pocket[data-p="' + b.dataset.to + '"]');
    b.onclick = () => set([...route, +b.dataset.c]);
    b.onmouseenter = b.onfocus = () => p.classList.add("aim");
    b.onmouseleave = b.onblur = () => p.classList.remove("aim");
  });
  el.querySelectorAll(".stop").forEach((b) => { b.onclick = () => set(route.slice(0, +b.dataset.i)); });
}

const dapp = new NadoDapp({ cid: CID, app: "Wheelwright" });
const duel = new SealedDuel(dapp, {
  icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Wheelwright duel"),
  inviteBody: (gm) => T("inviteBody", "The same wheel and the same twelve steps for both of you. The better route takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same wheel, same twelve steps for both of us. Can you find a better route than mine? Wheelwright on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "practice", "walletcard", "bankroll"]);

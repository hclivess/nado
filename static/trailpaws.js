// trailpaws.js — Trailpaws (#249, the hamster races' successor): the same team and the same trail for both players, train
// the six and choose who runs which leg. The rules live in trailpawsrules.js, the table and the seal in sealedduel.js,
// the contract in execnode/games/trailpaws.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { TAG, RUN_BITS, TEAM, TIRED, deal, emptyPlan, evaluate, planOf, score, best } from "./trailpawsrules.js";

const CID = "3d9b9eeb0c7116f1461bc2b6cadcfe7a";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("trailpaws." + k, d, v) : d;
const NAMES = ["Pip", "Moss", "Rue", "Fennel", "Bramble", "Otis"];
const FUR = [["#e8a552", "#fbe6c6"], ["#8d96a3", "#e9edf2"], ["#c8693f", "#f7d7c2"], ["#efe3cf", "#ffffff"], ["#7b5a45", "#dcc3ae"], ["#4d5563", "#c9d1dc"]];
const face = (h) => '<svg class="face" viewBox="0 0 48 48" aria-hidden="true"><g fill="' + FUR[h][0] + '" stroke="#10161d" stroke-width="1.5"><circle cx="11" cy="12" r="7"/><circle cx="37" cy="12" r="7"/><ellipse cx="24" cy="27" rx="20" ry="17"/></g>'
  + '<g fill="#f0a3a0"><circle cx="11" cy="12" r="3.2"/><circle cx="37" cy="12" r="3.2"/></g><ellipse cx="24" cy="34" rx="13" ry="9" fill="' + FUR[h][1] + '"/><g fill="#10161d"><circle cx="15.5" cy="24" r="2.8"/><circle cx="32.5" cy="24" r="2.8"/></g>'
  + '<g fill="#fff"><circle cx="16.4" cy="23" r=".9"/><circle cx="33.4" cy="23" r=".9"/></g><path d="M22 29.5h4l-2 2.4z" fill="#d9706c"/><path d="M24 32v2m0 0c-1 2-3 2-4 1m4-1c1 2 3 2 4 1" fill="none" stroke="#10161d" stroke-width="1.2" stroke-linecap="round"/></svg>';
const ICON = ['<path d="M3 20h18M6 20c0-5-1-8-3-10m5 10c0-7 1-10 3-13m1 13c0-6 1-8 4-11m1 11c0-4 1-6 3-7"/>', '<path d="M2 20 9 6l4 7 3-4 6 11zM7 10l2 2 2-2"/>',
  '<path d="M2 8h20M5 20c0-12 14-12 14 0M9 20c0-6 6-6 6 0"/>', '<path d="M2 9c3-3 5 3 8 0s5 3 8 0 3 0 4 0M2 15c3-3 5 3 8 0s5 3 8 0 3 0 4 0"/>'];
const ground = (k) => '<svg class="ground g' + k + '" viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + "</svg>";
const GROUND = () => [T("g0", "Run"), T("g1", "Climb"), T("g2", "Dig"), T("g3", "Swim")];

// the trail as a map, the team at its foot: pick a hamster and send it to its legs. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const { legs } = deal(g), { skill, ran, rows } = evaluate(g, plan), names = GROUND(), hand = onEdit ? Math.max(0, plan.sel) : -1, off = onEdit ? "" : " disabled";
  const set = (i, x) => { const v = plan.v.slice(); v[i] = v[i] === x ? 0 : x; return v; };       // the same tap again takes it back
  const mine = hand >= 0 ? skill[hand] : null;
  el.innerHTML = (onEdit ? '<p class="hint">' + T("hint", "Pick a hamster and tap the legs it runs: the number is what the leg would bring. Tap one of its skills to train it by 3.") + "</p>" : "")
    + '<div class="board"><div class="trail"><svg class="road" viewBox="0 0 400 300" preserveAspectRatio="none" aria-hidden="true"><path d="M50 50H350V150H50V250H350"/><path class="dash" d="M50 50H350V150H50V250H350"/></svg>'
    + legs.map(([k, len], i) => {
      const who = plan.v[TEAM + i], w = who ? rows[i].points : onEdit ? evaluate(g, { v: set(TEAM + i, hand + 1) }).rows[i].points : 0;
      const row = Math.floor(i / 4), col = row === 1 ? 3 - i % 4 : i % 4;                          // the middle row runs back: a path, not a list
      return '<button type="button" class="leg g' + k + (who ? " taken" : "") + '" style="grid-area:' + (row + 1) + "/" + (col + 1) + '" data-i="' + i + '" data-f="l' + i + '"' + off + ' aria-label="' + (i + 1) + ": " + names[k] + " ×" + len + (who ? ", " + NAMES[who - 1] : "") + '"><span class="spot">' + ground(k)
        + (who ? '<span class="runner" data-k="r' + i + "-" + who + '" data-in="0,70">' + face(who - 1) + "</span>" : "") + '<span class="len">×' + len + "</span></span>"
        + '<span class="got' + (who ? "" : " would") + '">' + (who ? "" : "+") + w + (rows[i].kept ? "<small>↻</small>" : "") + "</span></button>";
    }).join("") + "</div>"
    + '<div class="team">' + skill.map((s, h) => '<button type="button" class="who' + (h === hand ? " hand" : "") + '" data-h="' + h + '" data-f="h' + h + '" aria-pressed="' + (h === hand) + '"' + off + ">" + face(h) + "<span>" + NAMES[h] + '</span><span class="four">'
      + s.map((x, k) => '<i class="g' + k + (plan.v[h] === k + 1 ? " on" : "") + '">' + x + "</i>").join("") + "</span></button>").join("") + "</div>"
    + (mine ? '<div class="skills">' + mine.map((x, k) => { const on = plan.v[hand] === k + 1; return '<button type="button" class="skill g' + k + (on ? " on" : "") + '" data-k2="' + (k + 1) + '" data-f="k' + k + '" aria-pressed="' + on + '" aria-label="' + NAMES[hand] + ", " + names[k] + ": " + x + '">' + ground(k) + "<b>" + x + "</b><span>" + names[k] + "</span></button>"; }).join("") + "</div>"
      + '<p class="state">' + NAMES[hand] + " · " + (ran[hand] ? T("tired", "legs: {n} · −{m}", { n: ran[hand], m: ran[hand] * TIRED }) : T("fresh", "rested")) + "</p>" : "") + "</div>";
  if (!onEdit) return;
  el.querySelectorAll(".who").forEach((b) => { b.onclick = () => onEdit({ v: plan.v.slice(), sel: +b.dataset.h }); });
  el.querySelectorAll(".skill").forEach((b) => { b.onclick = () => onEdit({ v: set(hand, +b.dataset.k2), sel: hand }); });
  el.querySelectorAll(".leg").forEach((b) => { b.onclick = () => onEdit({ v: set(TEAM + +b.dataset.i, hand + 1), sel: hand }); });
}

const dapp = new NadoDapp({ cid: CID, app: "Trailpaws" });
const duel = new SealedDuel(dapp, {
  game: "trailpaws", icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Trailpaws relay"),
  inviteBody: (gm) => T("inviteBody", "The same six hamsters and the same trail for both of you. The better relay takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same six hamsters, same trail for both of us. Can you run a better relay than mine? Trailpaws on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "walletcard", "bankroll"]);

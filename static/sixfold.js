// sixfold.js — Sixfold (#249, Farkle's successor): twelve throws of six dice, all of them on the table from the start,
// the same for both players. Set scoring dice aside, let the set grow, bank it when it is worth it. The rules live in
// sixfoldrules.js, the table and the seal in sealedduel.js, the contract in execnode/games/sixfold.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { TAG, RUN_BITS, THROWS, emptyPlan, evaluate, planOf, score, best } from "./sixfoldrules.js";

const CID = "92d2e33c094528aa4cf13fd531e1bba8";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("sixfold." + k, d, v) : d;
const PIPS = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]] };
const face = (f) => '<svg class="dieface" viewBox="0 0 100 100" aria-hidden="true"><rect x="6" y="6" width="88" height="88" rx="20"/>'
  + PIPS[f].map(([x, y]) => '<circle cx="' + x + '" cy="' + y + '" r="9"/>').join("") + "</svg>";

// the sheet: one row a throw. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const { rows } = evaluate(g, plan);
  el.className = "sheet" + (onEdit ? "" : " done");
  el.innerHTML = rows.map((r, i) => {
    const dice = r.dice.map((f, j) => {
      const inHand = j < r.n, kept = !!(r.mask >> j & 1);
      return '<button type="button" class="die' + (kept ? " kept" : "") + (inHand ? "" : " out") + '" data-i="' + i + '" data-j="' + j + '" aria-pressed="' + kept
        + '" aria-label="' + f + '"' + (onEdit && inHand ? "" : " disabled") + ">" + face(f) + "</button>";
    }).join("");
    const note = !r.valid ? '<span class="bad">' + T("noScore", "These dice score nothing together") + "</span>"
      : !r.mask ? (r.dropped ? '<span class="dim">' + T("dropped", "Set given up") + "</span>" : "")
      : '<span class="sum' + (r.bank ? " banked" : "") + '">' + r.pts + " × " + r.len + (r.bank ? " = <b>" + r.worth + "</b>" : "") + "</span>";
    const bank = r.mask && r.valid && (onEdit ? i < THROWS - 1 : false)
      ? '<button type="button" class="bank' + (r.bank ? " on" : "") + '" data-b="' + i + '" aria-pressed="' + r.bank + '">' + (r.bank ? T("banked", "Banked") : T("bank", "Bank")) + "</button>" : "";
    return '<div class="throw' + (r.bank ? " end" : "") + (r.valid ? "" : " broken") + '"><span class="no">' + (i + 1) + '</span><span class="dicerow">' + dice + '</span><span class="note">' + note + bank + "</span></div>";
  }).join("");
  if (!onEdit) return;
  // an edit writes back the plan as the table reads it now: dice an earlier change took out of the hand are gone from it
  const edit = (fn) => { const p = { m: rows.map((r) => r.mask), b: plan.b.slice() }; fn(p); onEdit(p); };
  el.querySelectorAll(".die:not([disabled])").forEach((b) => { b.onclick = () => edit((p) => { const i = +b.dataset.i; p.m[i] ^= 1 << +b.dataset.j; if (!p.m[i]) p.b[i] = 0; }); });
  el.querySelectorAll(".bank").forEach((b) => { b.onclick = () => edit((p) => { p.b[+b.dataset.b] ^= 1; }); });
}

const dapp = new NadoDapp({ cid: CID, app: "Sixfold" });
const duel = new SealedDuel(dapp, {
  icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Sixfold duel"),
  inviteBody: (gm) => T("inviteBody", "Twelve throws, the same dice for both of you. The better run takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same twelve throws for both of us. Can you find a better run than mine? Sixfold on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "practice", "walletcard", "bankroll"]);

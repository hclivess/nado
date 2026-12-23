// sixfold.js — Sixfold (#249, Farkle's successor): twelve throws of six dice, all of them on the table from the start,
// the same for both players. Set scoring dice aside, let the set grow, bank it when it is worth it. The rules live in
// sixfoldrules.js, the table and the seal in sealedduel.js, the contract in execnode/games/sixfold.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { dieFace } from "./planpieces.js";
import { TAG, RUN_BITS, THROWS, emptyPlan, evaluate, planOf, score, best } from "./sixfoldrules.js";

const CID = "92d2e33c094528aa4cf13fd531e1bba8";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("sixfold." + k, d, v) : d;

// ONE THROW AT A TIME, on the felt with six large dice; the rail below holds all twelve, so what is coming is never hidden.
// plan.at = the throw being looked at: the page's own, evaluate() does not read it. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const { rows } = evaluate(g, plan), last = rows.reduce((a, r, i) => (r.mask ? i : a), 0);
  const i = onEdit ? Math.min(plan.at ?? last, THROWS - 1) : -1, r = rows[i];
  const note = !r ? "" : !r.valid ? '<span class="bad">' + T("noScore", "These dice score nothing together") + "</span>"
    : !r.mask ? (r.dropped ? '<span class="dim">' + T("dropped", "Set given up") + "</span>" : "")
    : "<b>" + r.pts + "</b> × " + r.len + " = <b>" + r.pts * r.len + "</b>";
  el.innerHTML = (onEdit ? '<p class="hint">' + T("hint", "Set aside the dice that score, then go on to the next throw or bank the set. The longer a set runs, the more it multiplies.") + "</p>" : "")
    + '<div class="board">' + (r ? '<div class="felt"><div class="dicerow">' + r.dice.map((f, j) => {
      const inHand = j < r.n, kept = !!(r.mask >> j & 1);
      return '<button type="button" class="die' + (kept ? " kept" : "") + (inHand ? "" : " out") + '" data-j="' + j + '" data-f="d' + j + '" data-k="d' + i + "-" + j + '" data-in="' + (j - 2.5) * 20 + ',-140" aria-pressed="' + kept
        + '" aria-label="' + f + '"' + (inHand ? "" : " disabled") + ">" + dieFace(f) + "</button>";
    }).join("") + '</div><p class="setline' + (r.valid ? "" : " broken") + '" aria-live="polite">' + note + "</p>"
      + '<div class="acts"><button type="button" class="bank' + (r.bank ? " on" : "") + '" data-f="bank" aria-pressed="' + !!r.bank + '"' + (r.mask && r.valid && i < THROWS - 1 ? "" : " disabled") + ">" + (r.bank ? T("banked", "Banked") : T("bank", "Bank")) + (r.mask && r.valid ? " <b>+" + r.pts * r.len + "</b>" : "") + "</button>"
      + '<button type="button" class="go" data-f="go"' + (i < THROWS - 1 ? "" : " disabled") + ">" + T("next", "Next throw") + "</button></div></div>" : "")
    + '<div class="rail">' + rows.map((x, k) => '<button type="button" class="mini' + (k === i ? " now" : "") + (x.bank ? " end" : "") + (x.valid ? "" : " broken") + '" data-i="' + k + '" data-f="m' + k + '"' + (onEdit ? "" : " disabled") + ' aria-label="' + (k + 1) + ": " + x.dice.join(" ") + '"><span class="no">' + (k + 1) + '</span><span class="pips">'
      + x.dice.map((f, j) => '<i class="' + (x.mask >> j & 1 ? "kept" : j < x.n ? "" : "out") + '">' + f + "</i>").join("") + '</span><span class="won">' + (x.bank ? "+" + x.worth : x.mask && x.valid ? "×" + x.len : "") + "</span></button>").join("") + "</div></div>";
  if (!onEdit) return;
  // an edit writes back the plan as the table reads it now: dice an earlier change took out of the hand are gone from it
  const edit = (fn, at = i) => { const p = { m: rows.map((x) => x.mask), b: plan.b.slice(), at }; fn(p); onEdit(p); };
  el.querySelectorAll(".die:not([disabled])").forEach((b) => { b.onclick = () => edit((p) => { p.m[i] ^= 1 << +b.dataset.j; if (!p.m[i]) p.b[i] = 0; }); });
  el.querySelector(".bank").onclick = () => edit((p) => { p.b[i] ^= 1; });
  el.querySelector(".go").onclick = () => edit(() => {}, i + 1);
  el.querySelectorAll(".mini").forEach((b) => { b.onclick = () => edit(() => {}, +b.dataset.i); });
}

const dapp = new NadoDapp({ cid: CID, app: "Sixfold" });
const duel = new SealedDuel(dapp, {
  game: "sixfold", icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Sixfold duel"),
  inviteBody: (gm) => T("inviteBody", "Twelve throws, the same dice for both of you. The better run takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same twelve throws for both of us. Can you find a better run than mine? Sixfold on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "walletcard", "bankroll"]);

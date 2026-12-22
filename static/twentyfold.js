// twentyfold.js — Twentyfold (#249, the banked blackjack's successor): twenty numbered tiles, the same for both players,
// stacked to twenty. The rules live in twentyfoldrules.js, the table and the seal in sealedduel.js, the contract in
// execnode/games/twentyfold.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { tileFace } from "./planpieces.js";
import { TAG, RUN_BITS, TILES, deal, emptyPlan, evaluate, planOf, score, best } from "./twentyfoldrules.js";

const CID = "7d3d1f539b9dc228c359a52efc460c49";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("twentyfold." + k, d, v) : d;

// the tiles in their order, then the five stacks. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const d = deal(g), { stacks } = evaluate(g, plan), hand = onEdit ? Math.min(plan.sel, TILES) : -1;
  const label = (i) => d[i][0] + "/" + (d[i][1] + 1);
  el.className = "table" + (onEdit ? "" : " done");
  el.innerHTML = (onEdit ? '<div class="deal">' + d.map((t, i) => '<button type="button" class="piece' + (i === hand ? " hand" : "") + (plan.v[i] ? " used" : i < hand ? " passed" : "")
      + '" data-t="' + i + '" aria-pressed="' + (i === hand) + '" aria-label="' + label(i) + '">' + tileFace(t) + "</button>").join("") + "</div>"
      + '<p class="hint">' + (hand < TILES ? T("hint", "Tap a stack to put the framed tile on it, or leave it out.") : T("hintDone", "All tiles are dealt with. Tap any tile to change your mind."))
      + ' <button type="button" class="ghost skip"' + (hand < TILES ? "" : " disabled") + ">" + T("skip", "Leave it out") + "</button></p>" : "")
    + '<div class="stacks">' + stacks.map((s, k) => '<button type="button" class="stack' + (s.sum > 20 ? " over" : s.sum === 20 ? " full" : "") + '" data-s="' + (k + 1) + '"' + (onEdit && hand < TILES ? "" : " disabled")
      + ' aria-label="' + (k + 1) + ": " + s.sum + '"><span class="pile">' + s.tiles.map((i) => '<span class="piece">' + tileFace(d[i]) + "</span>").join("") + '</span><span class="sum">' + s.sum
      + "/20</span><b>" + s.points + "</b></button>").join("") + "</div>";
  if (!onEdit) return;
  const put = (s) => { const v = plan.v.slice(); v[hand] = s; onEdit({ v, sel: hand + 1 }); };
  el.querySelectorAll(".deal .piece").forEach((b) => { b.onclick = () => onEdit({ v: plan.v.slice(), sel: +b.dataset.t }); });
  el.querySelectorAll(".stack").forEach((b) => { b.onclick = () => put(+b.dataset.s); });
  el.querySelector(".skip").onclick = () => put(0);
}

const dapp = new NadoDapp({ cid: CID, app: "Twentyfold" });
const duel = new SealedDuel(dapp, {
  icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Twentyfold duel"),
  inviteBody: (gm) => T("inviteBody", "Twenty tiles, the same for both of you. The better stacks take the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same twenty tiles for both of us. Can you stack them better than I did? Twentyfold on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "practice", "walletcard", "bankroll"]);

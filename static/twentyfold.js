// twentyfold.js — Twentyfold (#249, the banked blackjack's successor): twenty numbered tiles, the same for both players,
// stacked to twenty. The rules live in twentyfoldrules.js, the table and the seal in sealedduel.js, the contract in
// execnode/games/twentyfold.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { tileFace, tileColour } from "./planpieces.js";
import { TAG, RUN_BITS, TILES, deal, emptyPlan, evaluate, planOf, score, best } from "./twentyfoldrules.js";

const CID = "7d3d1f539b9dc228c359a52efc460c49";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("twentyfold." + k, d, v) : d;

// THE STACKS ARE BARS: a tile is as tall as its number, so a stack is seen filling to the gold line at 20. The tile in hand
// stands large above, the tiles still to come beside it, all of them known. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const d = deal(g), { stacks } = evaluate(g, plan), hand = onEdit ? Math.min(plan.sel, TILES) : -1, mine = hand >= 0 && hand < TILES;
  const label = (i) => d[i][0] + "/" + (d[i][1] + 1);
  const give = (v) => { let i = hand + 1; while (i < TILES && v[i]) i++; return { v, sel: i }; };
  const put = (s) => { const v = plan.v.slice(); v[hand] = s; return give(v); };
  const lift = (i) => { const v = plan.v.slice(); v[i] = 0; onEdit({ v, sel: i }); };
  const piece = (i, cls) => '<button type="button" class="tile' + cls + '" style="' + tileColour(d[i]) + '" data-k="t' + i + '" data-t="' + i + '" aria-label="' + label(i) + '">' + tileFace(d[i]) + "</button>";
  const out = onEdit ? d.map((_, i) => i).filter((i) => i < hand && !plan.v[i]) : [];
  el.innerHTML = (onEdit ? '<p class="hint">' + (mine ? T("hint", "Tap a stack to put the large tile on it. Fill a stack to exactly 20 for the bonus.") : T("hintDone", "Every tile is dealt with. Tap a tile to take it back.")) + "</p>" : "")
    + '<div class="board">' + (onEdit ? '<div class="hand queue">' + (mine ? piece(hand, " now") + '<div class="next">' + d.map((_, i) => i).filter((i) => i > hand && !plan.v[i]).map((i) => piece(i, "")).join("") + "</div>" : "") + "</div>" : "")
    + '<div class="stacks">' + stacks.map((s, k) => {
      const after = mine ? evaluate(g, { v: put(k + 1).v }).stacks[k] : null, tall = Math.max(20, s.sum);
      return '<div class="stack' + (s.sum > 20 ? " over" : s.sum === 20 ? " full" : "") + (after ? after.sum === 20 ? " fits" : after.sum > 20 ? " bursts" : "" : "") + '"' + (mine ? ' role="button" tabindex="0" data-f="s' + k + '"' : "") + ' data-s-to="' + (k + 1) + '" aria-label="' + (k + 1) + ": " + s.sum + '">'
        + '<div class="tube"><i class="line" style="bottom:' + 2000 / tall + '%"></i>' + s.tiles.map((i) => '<span class="slab" data-k="t' + i + '" data-t="' + i + '" style="' + tileColour(d[i]) + ";height:" + 100 * d[i][0] / tall + '%">' + tileFace(d[i]) + "</span>").join("") + "</div>"
        + '<span class="sum">' + s.sum + "<small>/20</small></span><b>" + (s.points ? "+" : "") + s.points + "</b></div>";
    }).join("") + "</div>"
    + (onEdit ? '<div class="left"><button type="button" class="skip"' + (mine ? "" : " disabled") + ">" + T("skip", "Leave it out") + "</button>" + out.map((i) => piece(i, " out")).join("") + "</div>" : "") + "</div>";
  if (!onEdit) return;
  el.querySelectorAll(".next .tile, .left .tile, .slab").forEach((b) => { b.onclick = (e) => { e.stopPropagation(); lift(+b.dataset.t); }; });
  if (!mine) return;
  el.querySelectorAll(".stack").forEach((b) => {
    b.onclick = () => onEdit(put(+b.dataset.sTo));
    b.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.onclick(); } };
  });
  el.querySelector(".skip").onclick = () => onEdit(put(0));
}

const dapp = new NadoDapp({ cid: CID, app: "Twentyfold" });
const duel = new SealedDuel(dapp, {
  game: "twentyfold", icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Twentyfold duel"),
  inviteBody: (gm) => T("inviteBody", "Twenty tiles, the same for both of you. The better stacks take the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same twenty tiles for both of us. Can you stack them better than I did? Twentyfold on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "walletcard", "bankroll"]);

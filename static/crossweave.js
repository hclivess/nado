// crossweave.js — Crossweave (#249, the hold'em tables' successor): the same twenty tiles for both players, laid into a
// 4x4 grid where every row and column scores. The rules live in crossweaverules.js, the table and the seal in
// sealedduel.js, the contract in execnode/games/crossweave.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { tileFace, tileColour, inHand, tapSlot } from "./planpieces.js";
import { TAG, RUN_BITS, TILES, SIDE, deal, emptyPlan, evaluate, planOf, score, best } from "./crossweaverules.js";

const CID = "52aa9beb6dc0a187a0ae3ee59de9f3e1";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("crossweave." + k, d, v) : d;

// the tile in hand and the ones left, then the loom: a finished line lights up with what it scores.
// onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const d = deal(g), { lines } = evaluate(g, plan), hand = onEdit ? inHand(plan, TILES) : -1;
  const label = (i) => d[i][0] + "/" + (d[i][1] + 1), pts = (l) => '<span class="line' + (l < SIDE ? " row" : " col") + (lines[l] ? " on" : lines[l] === 0 ? " nil" : "") + '">' + (lines[l] == null ? "" : lines[l]) + "</span>";
  const piece = (i, cls) => 'class="tile' + cls + '" style="' + tileColour(d[i]) + '" data-k="t' + i + '" aria-label="' + label(i) + '">' + tileFace(d[i]) + "</button>";
  const lit = (c) => [Math.floor(c / SIDE), SIDE + c % SIDE].some((l) => lines[l]);
  let grid = "";
  plan.v.forEach((t, c) => {
    const head = '<button type="button" data-c="' + c + '" data-f="c' + c + '"' + (onEdit && (t || hand >= 0) ? "" : " disabled") + " ";
    grid += '<span class="slot">' + head + (t ? piece(t - 1, " cell" + (lit(c) ? " lit" : "")) : 'class="cell" aria-label="' + (Math.floor(c / SIDE) + 1) + "·" + (c % SIDE + 1) + '"></button>') + "</span>";
    if (c % SIDE === SIDE - 1) grid += pts(Math.floor(c / SIDE));
  });
  const free = d.map((_, i) => i).filter((i) => i !== hand && !plan.v.includes(i + 1));
  el.innerHTML = (onEdit ? '<p class="hint">' + T("hint", "Pick a tile, then tap a cell. Tap a laid tile to take it back.") + "</p>" : "")
    + '<div class="board">' + (onEdit ? '<div class="hand queue">' + (hand >= 0 ? '<button type="button" data-t="' + hand + '" ' + piece(hand, " now") : "") + '<div class="next">' + free.map((i) => '<button type="button" data-t="' + i + '" ' + piece(i, "")).join("") + "</div></div>" : "")
    + '<div class="grid">' + grid + [4, 5, 6, 7].map(pts).join("") + "</div></div>";
  if (!onEdit) return;
  el.querySelectorAll(".next .tile").forEach((b) => { b.onclick = () => onEdit({ v: plan.v.slice(), sel: +b.dataset.t }); });
  el.querySelectorAll(".cell:not([disabled])").forEach((b) => { b.onclick = () => onEdit(tapSlot(plan, +b.dataset.c, TILES)); });
}

const dapp = new NadoDapp({ cid: CID, app: "Crossweave" });
const duel = new SealedDuel(dapp, {
  game: "crossweave", icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Crossweave duel"),
  inviteBody: (gm) => T("inviteBody", "The same twenty tiles for both of you. The better grid takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same twenty tiles for both of us. Can you weave a better grid than mine? Crossweave on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "walletcard", "bankroll"]);

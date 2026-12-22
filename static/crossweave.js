// crossweave.js — Crossweave (#249, the hold'em tables' successor): the same twenty tiles for both players, laid into a
// 4x4 grid where every row and column scores. The rules live in crossweaverules.js, the table and the seal in
// sealedduel.js, the contract in execnode/games/crossweave.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { tileFace, inHand, tapSlot } from "./planpieces.js";
import { TAG, RUN_BITS, TILES, SIDE, deal, emptyPlan, evaluate, planOf, score, best } from "./crossweaverules.js";

const CID = "52aa9beb6dc0a187a0ae3ee59de9f3e1";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("crossweave." + k, d, v) : d;

// the tiles, then the grid with what each line scores. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const d = deal(g), { lines } = evaluate(g, plan), hand = onEdit ? inHand(plan, TILES) : -1;
  const label = (i) => d[i][0] + "/" + (d[i][1] + 1), pts = (l) => '<span class="line' + (lines[l] ? " on" : "") + '">' + (lines[l] == null ? "·" : lines[l]) + "</span>";
  let grid = "";
  plan.v.forEach((t, c) => {
    grid += '<button type="button" class="cell' + (t ? " piece" : "") + '" data-c="' + c + '"' + (onEdit && (t || hand >= 0) ? "" : " disabled") + ' aria-label="' + (t ? label(t - 1) : (Math.floor(c / SIDE) + 1) + "·" + (c % SIDE + 1)) + '">' + (t ? tileFace(d[t - 1]) : "") + "</button>";
    if (c % SIDE === SIDE - 1) grid += pts(Math.floor(c / SIDE));
  });
  el.className = "table" + (onEdit ? "" : " done");
  el.innerHTML = (onEdit ? '<div class="deal">' + d.map((t, i) => { const used = plan.v.includes(i + 1); return '<button type="button" class="piece' + (i === hand ? " hand" : "") + (used ? " used" : "") + '" data-t="' + i + '"' + (used ? " disabled" : "")
      + ' aria-pressed="' + (i === hand) + '" aria-label="' + label(i) + '">' + tileFace(t) + "</button>"; }).join("") + "</div>"
      + '<p class="hint">' + T("hint", "Pick a tile, then tap a cell. Tap a laid tile to take it back.") + "</p>" : "")
    + '<div class="grid">' + grid + [4, 5, 6, 7].map(pts).join("") + "</div>";
  if (!onEdit) return;
  el.querySelectorAll(".deal .piece:not([disabled])").forEach((b) => { b.onclick = () => onEdit({ v: plan.v.slice(), sel: +b.dataset.t }); });
  el.querySelectorAll(".cell:not([disabled])").forEach((b) => { b.onclick = () => onEdit(tapSlot(plan, +b.dataset.c, TILES)); });
}

const dapp = new NadoDapp({ cid: CID, app: "Crossweave" });
const duel = new SealedDuel(dapp, {
  icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Crossweave duel"),
  inviteBody: (gm) => T("inviteBody", "The same twenty tiles for both of you. The better grid takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same twenty tiles for both of us. Can you weave a better grid than mine? Crossweave on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "practice", "walletcard", "bankroll"]);

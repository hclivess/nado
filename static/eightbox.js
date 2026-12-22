// eightbox.js — Eightbox (#249, the banked dice game's successor): the same ten throws for both players, eight boxes to put
// them in. The rules live in eightboxrules.js, the table and the seal in sealedduel.js, the contract in
// execnode/games/eightbox.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { dieFace, inHand, tapSlot } from "./planpieces.js";
import { TAG, RUN_BITS, THROWS, deal, boxPoints, emptyPlan, evaluate, planOf, score, best } from "./eightboxrules.js";

const CID = "28da34f204923d91f6486edfa4504427";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("eightbox." + k, d, v) : d;
const BOX = () => [[T("box0", "Everything"), T("box0h", "the sum of the dice")], [T("box1", "Evens"), T("box1h", "6 for each even die")],
  [T("box2", "Odds"), T("box2h", "6 for each odd die")], [T("box3", "Low"), T("box3h", "8 for each 1 or 2")], [T("box4", "High"), T("box4h", "8 for each 5 or 6")],
  [T("box5", "Twins"), T("box5h", "10 for each pair of equal dice")], [T("box6", "Stairs"), T("box6h", "12 for each step of the longest run")], [T("box7", "Spread"), T("box7h", "8 for each different number")]];
const dice = (t) => '<span class="five">' + t.map(dieFace).join("") + "</span>";

// the ten throws, then the sheet of boxes. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const d = deal(g), { boxes } = evaluate(g, plan), hand = onEdit ? inHand(plan, THROWS) : -1;
  el.className = "table" + (onEdit ? "" : " done");
  el.innerHTML = (onEdit ? '<div class="throws">' + d.map((t, i) => { const used = plan.v.includes(i + 1); return '<button type="button" class="throw' + (i === hand ? " hand" : "") + (used ? " used" : "") + '" data-t="' + i + '"' + (used ? " disabled" : "")
      + ' aria-pressed="' + (i === hand) + '" aria-label="' + (i + 1) + ": " + t.join(" ") + '"><span class="no">' + (i + 1) + "</span>" + dice(t) + "</button>"; }).join("") + "</div>"
      + '<p class="hint">' + T("hint", "Pick a throw, then tap a box. The grey number is what the picked throw would score there. Tap a filled box to empty it.") + "</p>" : "")
    + '<div class="boxes">' + BOX().map(([name, how], b) => {
      const t = plan.v[b], would = !t && hand >= 0 ? boxPoints(b, d[hand]) * (b && plan.v[b - 1] && plan.v[b - 1] === hand ? 2 : 1) : null;
      return '<button type="button" class="box' + (t ? " filled" : "") + '" data-b="' + b + '"' + (onEdit && (t || hand >= 0) ? "" : " disabled") + '><span class="name">' + name + "<small>" + how + "</small></span>"
        + (t ? '<span class="put"><span class="no">' + t + "</span>" + dice(d[t - 1]) + "</span>" : '<span class="put"></span>')
        + '<span class="pts">' + (t ? (boxes[b].twice ? "<small>×2</small> " : "") + "<b>" + boxes[b].points + "</b>" : would != null ? '<span class="would">' + would + "</span>" : "0") + "</span></button>";
    }).join("") + "</div>";
  if (!onEdit) return;
  el.querySelectorAll(".throw:not([disabled])").forEach((b) => { b.onclick = () => onEdit({ v: plan.v.slice(), sel: +b.dataset.t }); });
  el.querySelectorAll(".box:not([disabled])").forEach((b) => { b.onclick = () => onEdit(tapSlot(plan, +b.dataset.b, THROWS)); });
}

const dapp = new NadoDapp({ cid: CID, app: "Eightbox" });
const duel = new SealedDuel(dapp, {
  icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to an Eightbox duel"),
  inviteBody: (gm) => T("inviteBody", "Ten throws, the same dice for both of you. The better sheet takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same ten throws for both of us. Can you fill a better sheet than mine? Eightbox on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "practice", "walletcard", "bankroll"]);

// flipside.js — Flipside (#249, the coin flip's successor): the same 25 discs for both players, up to eight turns to bring
// the gold sides together. The rules live in flipsiderules.js, the table and the seal in sealedduel.js, the contract in
// execnode/games/flipside.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { TAG, RUN_BITS, TURNS, deal, swept, emptyPlan, evaluate, planOf, score, best } from "./flipsiderules.js";

const CID = "dd84238f53bcefcc69f965fced5ea856";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("flipside." + k, d, v) : d;
const arrow = (a) => '<svg viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(' + a * 90 + 'deg)"><path d="M12 19V6m-6 6 6-6 6 6"/></svg>';
const WAY = () => [T("up", "up"), T("right", "right"), T("down", "down"), T("left", "left")];

// the board as it lies after the turns so far. onEdit null = a finished run to look at.
function drawPlan(el, g, plan, onEdit) {
  const { arrows } = deal(g), { gold, sizes } = evaluate(g, plan), way = WAY(), used = plan.v.filter((d) => d), full = used.length === TURNS;
  el.className = "table" + (onEdit ? "" : " done");
  el.innerHTML = (onEdit ? '<p class="hint">' + T("hint", "Tap a disc to turn it over, together with every disc its arrow points at. Tap it again to take the turn back.") + "</p>" : "")
    + '<div class="board">' + arrows.map((a, i) => {
      const on = used.includes(i + 1), up = gold >> i & 1;
      return '<button type="button" class="disc' + (up ? " gold" : "") + (on ? " turned" : "") + '" data-i="' + i + '" aria-pressed="' + on + '" aria-label="' + (Math.floor(i / 5) + 1) + "–" + (i % 5 + 1) + ": "
        + (up ? T("gold", "gold") : T("blue", "blue")) + ", " + way[a] + '"' + (onEdit && (on || !full) ? "" : " disabled") + ">" + arrow(a) + "</button>";
    }).join("") + "</div>"
    + '<div class="tally"><span>' + T("turns", "Turns: {n} of {m}", { n: used.length, m: TURNS }) + '</span><span class="mono" dir="ltr">' + sizes.slice().sort((a, b) => b - a).map((n) => n + "×" + n).join(" + ") + "</span></div>";
  if (!onEdit) return;
  el.querySelectorAll(".disc").forEach((b) => {
    const i = +b.dataset.i, line = swept(i, arrows[i]).map((j) => el.querySelector('.disc[data-i="' + j + '"]'));
    b.onclick = () => { const v = plan.v.filter((d) => d && d !== i + 1); if (v.length === used.length) v.push(i + 1); onEdit({ v: [...v, ...Array(TURNS).fill(0)].slice(0, TURNS) }); };
    b.onmouseenter = b.onfocus = () => { if (!b.disabled) line.forEach((x) => x.classList.add("aim")); };
    b.onmouseleave = b.onblur = () => line.forEach((x) => x.classList.remove("aim"));
  });
}

const dapp = new NadoDapp({ cid: CID, app: "Flipside" });
const duel = new SealedDuel(dapp, {
  icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Flipside duel"),
  inviteBody: (gm) => T("inviteBody", "The same 25 discs and eight turns for both of you. The bigger gold groups take the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same 25 discs, eight turns each. Can you bring more gold together than I did? Flipside on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "practice", "walletcard", "bankroll"]);

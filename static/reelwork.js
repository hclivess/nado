// reelwork.js — Reelwork (#249, the slot machine's successor): five picture reels both players can read from end to end,
// ten pulls to line the pictures up. The rules live in reelworkrules.js, the table and the seal in sealedduel.js, the
// contract in execnode/games/reelwork.py.
import { NadoDapp } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { TAG, RUN_BITS, REELS, LENGTH, ROWS, PULLS, deal, pulled, emptyPlan, evaluate, planOf, score, best } from "./reelworkrules.js";

const CID = "13b82a08e3278cc56f50c14b092804d4";
const T = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("reelwork." + k, d, v) : d;
const PIC = ['<path d="M5 19C4 9 10 4 20 4c0 10-5 16-15 15zM5 19 14 10"/>', '<path d="m12 2.5 2.9 6.1 6.6.9-4.8 4.6 1.2 6.6-5.9-3.2-5.9 3.2 1.2-6.6L2.5 9.5l6.6-.9z"/>',
  '<path d="M12 2.5c4 5 6.500 8.200 6.500 11.700a6.500 6.500 0 0 1-13 0C5.500 10.700 8 7.500 12 2.5z"/>', '<circle cx="12" cy="12" r="5"/><path d="M12 2v2.5M12 19.500V22M2 12h2.5M19.500 12H22M5 5l1.700 1.700M17.300 17.300 19 19M19 5l-1.700 1.700M6.700 17.300 5 19"/>',
  '<path d="M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z"/>'];
const pic = (k) => '<svg class="pic p' + k + '" viewBox="0 0 24 24" aria-hidden="true">' + PIC[k] + "</svg>";
const NAME = () => [T("p0", "leaf"), T("p1", "star"), T("p2", "drop"), T("p3", "sun"), T("p4", "moon")];

// the five reels: the pictures still to come above the window, the window, then the pulls. onEdit null = a finished run.
function drawPlan(el, g, plan, onEdit) {
  const reels = deal(g), { at, pulls } = evaluate(g, plan), last = pulls[pulls.length - 1], names = NAME(), route = pulls.map((p) => p.reel + 1), left = PULLS - pulls.length;
  const set = (list) => onEdit({ v: [...list, ...Array(PULLS).fill(0)].slice(0, PULLS) });
  const lit = new Set((last ? last.lines : []).flatMap(([row, a, b]) => Array.from({ length: b - a + 1 }, (_, i) => row + "," + (a + i))));
  // a picture keeps its key all the way down the reel, so a pull rolls it (playtable.js flip)
  const strip = (r, i) => ((at[r] + i) % LENGTH + LENGTH) % LENGTH, roll = (r, i) => ' data-k="r' + r + "i" + strip(r, i) + '" data-in="0,-110"';
  el.innerHTML = (onEdit ? '<p class="hint">' + T("hint", "Pull a reel and it moves down by one picture. The number on the button is what that pull would bring now. The small pictures above come next, the lowest first.") + "</p>" : "")
    + '<div class="board"><div class="reels">' + reels.map((reel, r) => {
      const up = at.slice(); up[r]++;
      return '<div class="reel">' + '<div class="next">' + Array.from({ length: LENGTH - ROWS }, (_, i) => '<span' + roll(r, LENGTH - 1 - i) + ">" + pic(reel[strip(r, LENGTH - 1 - i)]) + "</span>").join("") + "</div>"
        + '<div class="window" role="img" aria-label="' + Array.from({ length: ROWS }, (_, i) => names[reel[(at[r] + ROWS - 1 - i) % LENGTH]]).join(", ") + '">'
        + Array.from({ length: ROWS }, (_, i) => { const row = ROWS - 1 - i; return '<span class="cell' + (lit.has(row + "," + r) ? " lit" : "") + '"' + roll(r, row) + ">" + pic(reel[(at[r] + row) % LENGTH]) + "</span>"; }).join("") + "</div>"
        + (onEdit ? '<button type="button" class="pull" data-r="' + r + '"' + (left ? "" : " disabled") + ' aria-label="' + T("pullReel", "Pull reel {n}", { n: r + 1 }) + (left ? ": +" + pulled(reels, up, r).points : "") + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v13m-6-6 6 6 6-6"/></svg><b>' + (left ? "+" + pulled(reels, up, r).points : "·") + "</b></button>" : "") + "</div>";
    }).join("") + "</div></div>"
    + '<div class="route"><span class="lbl">' + T("pulls", "Pulls: {n} of {m}", { n: pulls.length, m: PULLS }) + "</span>" + pulls.map((p, i) => '<button type="button" class="stop" data-i="' + i + '"' + (onEdit ? "" : " disabled") + ' aria-label="' + (i + 1) + ": " + T("reel", "reel {n}", { n: p.reel + 1 }) + ", +" + p.points + '">' + (p.reel + 1) + "<b>+" + p.points + "</b></button>").join("") + "</div>"
    + (onEdit && pulls.length ? '<p class="hint">' + T("undo", "Tap a pull to go back to how the reels stood before it.") + "</p>" : "");
  if (!onEdit) return;
  el.querySelectorAll(".pull").forEach((b) => { b.onclick = () => set([...route, +b.dataset.r + 1]); });
  el.querySelectorAll(".stop").forEach((b) => { b.onclick = () => set(route.slice(0, +b.dataset.i)); });
}

const dapp = new NadoDapp({ cid: CID, app: "Reelwork" });
const duel = new SealedDuel(dapp, {
  game: "reelwork", icon: "", rules: { TAG, RUN_BITS, score, best }, emptyPlan, evaluate, planOf, drawPlan,
  inviteTitle: T("inviteTitle", "You're invited to a Reelwork duel"),
  inviteBody: (gm) => T("inviteBody", "The same five reels and ten pulls for both of you. The better lines take the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => T("shareText", "Same five reels, ten pulls each. Can you line up more than I did? Reelwork on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "walletcard", "bankroll"]);

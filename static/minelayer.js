// minelayer.js — Minelayer (#249, Mines reworked): each player lays the field the other one clears, so every number on
// the board is the opponent's own choice and nothing is drawn. The rules live in minelayerrules.js, the contract in
// execnode/games/minelayer.py, the seal store and the table shell in sealedduel.js.
//
// BOTH players hold a seal here. INVARIANT: a seal is stored before the call that commits to it is signed, under the
// table and the seat, and an older one is never overwritten: a retried open or join may still land with the earlier one,
// and a player who cannot open the field that landed loses the pot at the clock.
import { NadoDapp, nadoToRaw, randId, canPay, alertBar, notify, confirmingLabel, disp, share, wireWallet, stickyInputs, blocksToTime,
         base, _m, $ } from "./nadodapp.js";
import { SealedDuel } from "./sealedduel.js";
import { sfx, buzz, countTo, STAR_AT, starsFor, starSvg, coins } from "./playtable.js";
import * as R from "./minelayerrules.js";

const TOP = R.TURNS * R.MAX_PICKS;                       // the most a field can bring: every cell asked for is safe
const CID = "31691dd8ff6ed950aab4440278d38351";
const M = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("minelayer." + k, d, v) : d;
const BIG = (v) => { try { return BigInt(v || 0); } catch { return 0n; } };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nameOf = (i) => "ABCDEF"[i % R.SIZE] + (Math.floor(i / R.SIZE) + 1);
const rand = (n) => { const b = new Uint32Array(1), top = Math.floor(2 ** 32 / n) * n; do crypto.getRandomValues(b); while (b[0] >= top); return b[0] % n; };
const scatter = () => { const out = []; while (out.length < R.MINES) { const i = rand(R.CELLS); if (!out.includes(i)) out.push(i); } return out; };
const toggle = (list, i, max) => list.includes(i) ? list.filter((x) => x !== i) : list.length < max ? list.concat(i) : list;

const MINE_SVG = '<svg class="ship" viewBox="0 0 40 40" aria-hidden="true"><g stroke="#20262b" stroke-width="3.4" stroke-linecap="round"><path d="M20 3.5v7M20 29.5v7M3.5 20h7M29.5 20h7M8.3 8.3l5 5M26.7 26.7l5 5M31.7 8.3l-5 5M13.3 26.7l-5 5"/></g><circle cx="20" cy="20" r="11" fill="#343d44"/><path d="M9.6 23.5a11 11 0 0 0 20.800 0z" fill="#20262b"/><circle cx="16" cy="15.5" r="3" fill="#8b99a3"/><circle cx="20" cy="20" r="2.6" fill="#e2573a"/></svg>';
const BUOY_SVG = '<svg class="ship" viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="31" rx="13" ry="3.5" fill="#0b3850" opacity=".5"/><path d="M12 30l4.5-17h7L28 30z" fill="#f3efe4"/><path d="M14.6 20h10.800l1.400 5H13.3z" fill="#e2573a"/><circle cx="20" cy="9.5" r="4" fill="#f0c14b"/></svg>';

// one stretch of sea. cells[i] = {a: answer 0..10, mine, on: picked now, wait: asked and not answered}; tap(i) or null.
// data-s turns a cell over when what it shows changes, so four answers read as four discoveries (static/playtable.js flip)
function drawField(el, cells, tap) {
  el.innerHTML = '<div class="board"><div class="sea">' + cells.map((c, i) => {
    const hit = c.a === R.MINE, safe = c.a && !hit;
    const cls = "sq" + (hit ? " hit" : safe ? " safe n" + (c.a - 1) : "") + (c.mine ? " mine" : "") + (c.on ? " on" : "") + (c.wait ? " wait" : "");
    const say = nameOf(i) + (c.mine || hit ? " ✹" : "") + (safe ? " " + (c.a - 1) : "");
    return '<button type="button" class="' + cls + '" data-i="' + i + '" data-k="c' + i + '" data-s="' + (hit ? "h" : safe ? "s" : c.mine ? "m" : "w") + '" aria-label="' + say + '" aria-pressed="' + !!(c.on || c.mine) + '"' + (tap && !c.a && !c.wait ? "" : " disabled") + ">"
      + (c.mine || hit ? MINE_SVG : c.on || c.wait ? BUOY_SVG : "") + (safe ? "<b>" + (c.a - 1) + "</b>" : "") + "</button>";
  }).join("") + "</div></div>";
  if (tap) el.querySelectorAll(".sq:not([disabled])").forEach((b) => { b.onclick = () => tap(+b.dataset.i); });
}
const field = (answers, layout, picked, waiting) => [...Array(R.CELLS).keys()].map((i) => ({
  a: R.nib(answers, i), mine: layout != null && !!((layout >> BigInt(i)) & 1n), on: picked.includes(i), wait: !!R.nib(waiting, i) }));

class Minelayer extends SealedDuel {
  constructor(dapp, cfg) {
    super(dapp, Object.assign({ closesAtOnce: true, appendMaps: ["c1", "c2", "b1", "b2", "x1", "x2", "rv", "a1", "a2", "q"],
      rules: { TAG: R.TAG, RUN_BITS: R.CELLS }, emptyPlan: () => ({ l: [], p: [] }) }, cfg));
    this.picks = [];                                    // cells chosen for the next step; dropped when the table moves on
    this.pickKey = "";
  }
  // ---- seals: "g:seat" -> every x this browser sealed for that seat ----------------------------------
  seals(g, seat) { const v = this._ls(this.LS_SEAL)[g + ":" + seat]; return Array.isArray(v) ? v.map(BigInt) : []; }
  addSeal(g, seat, x) {
    if (this.seals(g, seat).includes(x)) return true;
    const s = this._ls(this.LS_SEAL); s[g + ":" + seat] = this.seals(g, seat).concat(x).map(String);
    return this._put(this.LS_SEAL, s) && this.seals(g, seat).includes(x);
  }
  newSeal(g, seat, cells) {
    let salt = 0n; for (const b of crypto.getRandomValues(new Uint8Array(16))) salt = salt * 256n + BigInt(b);
    const x = R.layoutOf(cells) + (salt << BigInt(R.CELLS));
    return this.addSeal(g, seat, x) ? x : (alertBar(M("noStore", "This browser stores nothing for this page, so your sealed field would be lost. Allow storage and try again.")), null);
  }
  mySeal(gm) {
    const me = this.myIdx(gm); if (me == null) return null;
    return this.seals(gm.id, me).find((x) => this.sealHash(gm.id, x) === (me ? gm.c2 : gm.c1)) || null;
  }
  // ---- reads -----------------------------------------------------------------------------------------
  gameHead(sto, g) {
    const h = super.gameHead(sto, g);
    if (!h.exists) return h;
    for (const k of ["c2", "a1", "a2", "q"]) h[k] = BIG(_m(sto, k)[g]);
    // INVARIANT: nothing is asked any more once the challenger has opened (mc past LAST). The contract zeroes q there, but
    // storage() holds a vanished key for its anti-flicker grace: the opener then answered the old question again in the
    // reveal and the contract refused it. A slot a contract clears must be read through the step it is cleared at.
    if (h.mc > R.LAST) h.q = 0n;
    return h;
  }
  gameFrom(sto, g) { return this.gameHead(sto, g); }    // no move log: the whole position is in the table's own fields

  // ---- actions ---------------------------------------------------------------------------------------
  resetLocal() { super.resetLocal(); this.picks = []; this.pickKey = ""; }
  // a field of one's own to clear is open as soon as the page is: no wallet, no wait for the chain
  openFirst() {
    const d = Number(this._ls(this.LS_PLAN).draft || 0);
    if (new URLSearchParams(location.search).get("game")) return;
    if (d) this.draft = d; else this.startSolo(true);
  }
  wireBoard() {
    const on = (id, fn) => { $(id).onclick = fn; };
    on("btnSend", () => this.send()); on("btnScatter", () => this.layAll()); on("btnSoloNew", () => this.startSolo()); this.wireSound();
  }
  startSolo(quiet) { this.leave(); this.active = null; this.last = null; this.solo = { g: randId(), lay: R.layoutOf(scatter()), a: 0n, turn: 1 }; if (quiet) this.render(); else this.show(); }
  send() {
    if (this.solo) return this.askSolo();
    if (this.draft) return this.openTable();
    return this.last && this.last.nn === 2 ? this.ask() : this.takeSeat();
  }
  askSolo() {
    const s = this.solo;
    if (!R.isPick(this.picks) || s.turn > R.TURNS) return;
    const got = R.answersWord(s.lay, R.picksWord(this.picks)), hits = this.picks.filter((i) => R.nib(got, i) === R.MINE).length;
    s.a |= got; s.turn++; this.picks = []; this.render();
    buzz(); if (hits) sfx("undo"); else sfx("score", R.score(got));
    if (s.turn > R.TURNS) { const n = starsFor(R.score(s.a), TOP); sfx("finish"); if (n === 3) coins($("finBox")); $("finBox").scrollIntoView({ behavior: "smooth", block: "nearest" }); }
  }
  openTable() {
    const T = this.T, dapp = this.dapp, g = this.draft, lay = this.plan(g).l;
    if (!dapp.me) return dapp.signIn();
    if (dapp.busy("open")) return notify(confirmingLabel());
    const raw = this.freeMode() ? 0n : nadoToRaw($("stakeAmt").value);
    if (raw == null) return alertBar(T("enterStake", "Enter a stake (NADO)."));
    if (!R.isField(lay) || !canPay(dapp, raw, T("whatOpen", "Opening this game"))) return;
    const x = this.newSeal(g, 0, lay); if (x == null) return;
    const G = this.lsLoad(); G[g] = { role: "p1", stake: raw.toString(), ts: Date.now() }; this.lsSave(G);
    this.setDraft(null); this.active = g; this.last = null;
    dapp.call("open", [g, this.sealHash(g, x)], raw, "open " + dapp.app + " game #" + g + " · " + this.amt(raw), { game: g, phase: "open" });
    this.render();
  }
  async takeSeat() {
    const T = this.T, dapp = this.dapp, g = this.active;
    if (!dapp.me) return dapp.signIn();
    if (dapp.busy("join", "game", g)) return notify(confirmingLabel());
    const sto = await dapp.storage({ append: this.MAPS }), gm = sto ? this.gameHead(sto, g) : null, plan = this.plan(g);
    if (!gm || !gm.exists) return alertBar(dapp.whereIs(T("gameWord", "game"), g));
    if (gm.nn >= 2 || gm.settled) return alertBar(T("fullOrFinished", "That game is full or finished."));
    if (!R.isField(plan.l) || !R.isPick(plan.p)) return;
    await dapp.refresh();
    const stake = BigInt(gm.stake);
    if (!canPay(dapp, stake, T("whatJoin", "Joining this game"))) return this.render();
    const x = this.newSeal(g, 1, plan.l); if (x == null) return;
    const G = this.lsLoad(); G[g] = { role: "p2", stake: stake.toString(), ts: Date.now() }; this.lsSave(G);
    dapp.call("join", [g, this.sealHash(g, x), R.picksWord(plan.p)], stake, "join " + dapp.app + " game #" + g + " · " + this.amt(stake), { game: g, phase: "join" });
    this.render();
  }
  // answer what was asked on my field and ask for cells on theirs, in one call. The answers come from the seal only.
  ask() {
    const gm = this.last, me = gm && this.myIdx(gm), x = gm && this.mySeal(gm);
    if (!x || R.dueAt(gm.mc) !== me || gm.mc >= R.LAST || !R.isPick(this.picks)) return;
    if (this.dapp.busy("move", "game", gm.id)) return notify(confirmingLabel());
    this.dapp.call("move", [gm.id, R.answersWord(this.runOfSeal(x), gm.q), R.picksWord(this.picks), gm.mc], null,
      "ask for " + this.picks.length + " cells · game #" + gm.id, { game: gm.id, phase: "move", ply: gm.mc });
    this.render();
  }
  // phase "move": the challenger's opening does not settle the table, it moves mc on
  reveal() {
    const gm = this.last, me = gm && this.myIdx(gm), x = gm && this.mySeal(gm);
    if (!x || gm.mc < R.LAST || R.dueAt(gm.mc) !== me) return;
    if (this.dapp.busy("move", "game", gm.id)) return notify(confirmingLabel());
    this.dapp.call("reveal", [gm.id, x, R.answersWord(this.runOfSeal(x), gm.q)], null, "open my field · game #" + gm.id, { game: gm.id, phase: "move", ply: gm.mc });
    this.render();
  }
  async copyCode(code) {
    try { await navigator.clipboard.writeText(code); notify(M("codeCopied", "Copied. Keep it to yourself until your field is open.")); }
    catch { $("sealOut").value = code; $("sealOut").classList.remove("hidden"); $("sealOut").select(); }
  }
  useCode() {
    const gm = this.last, me = gm && this.myIdx(gm), v = $("sealIn").value.trim();
    const x = /^[0-9a-f]{1,64}$/i.test(v) ? BigInt("0x" + v) : null;
    if (x == null || me == null || this.sealHash(gm.id, x) !== (me ? gm.c2 : gm.c1)) return alertBar(this.T("codeWrong", "This code does not open game #{id}.", { id: gm ? gm.id : "" }));
    this.addSeal(gm.id, me, x); this.render();
  }

  // ---- the table card --------------------------------------------------------------------------------
  drawBox(id, on, title, points, cells, tap) {
    $(id).classList.toggle("hidden", !on);
    if (!on) return;
    $(id + "Name").textContent = title; $(id + "Score").textContent = points == null ? "" : points;
    this.paint(id + "View", JSON.stringify(cells) + !!tap, (el) => drawField(el, cells, tap));
  }
  renderActive() {
    if (this.active != null) this.solo = null;           // INVARIANT: a table that was opened puts the practice field away (sealedduel.js renderActive)
    const dapp = this.dapp, T = this.T, solo = this.solo;
    const gm = !solo && !this.draft && this.last && this.last.exists && this.last.id === this.active ? this.last : null;
    const g = solo ? solo.g : this.draft || this.active;
    $("activeGame").classList.toggle("hidden", g == null);
    if (g == null) return;
    const me = gm ? this.myIdx(gm) : null, local = this.lsLoad()[g] || {}, onchain = !solo && !this.draft;
    const open = !!gm && gm.nn === 1 && !gm.settled, live = !!gm && gm.nn === 2 && !gm.settled, done = !!gm && gm.settled;
    const due = live ? R.dueAt(gm.mc) : null, late = live && dapp.cursor != null && dapp.cursor > gm.dl;
    const joining = open && me !== 0, sent = !!gm && !!(dapp.busy("move", "game", g) || (joining && dapp.busy("join", "game", g)));
    const laying = !!this.draft || joining, myTurn = live && due === me && me != null;
    const x = gm ? this.mySeal(gm) : null, lay = x ? this.runOfSeal(x) : null;
    const asking = solo ? solo.turn <= R.TURNS : joining || (myTurn && gm.mc < R.LAST && !!x);
    const show = (id, on) => $(id).classList.toggle("hidden", !on);
    const left = live ? blocksToTime(Math.max(0, gm.dl - (dapp.cursor || 0))) : "";

    const key = g + ":" + (gm ? gm.mc : 0); if (this.pickKey !== key) { this.pickKey = key; if (!solo) this.picks = []; }
    const plan = laying ? this.plan(g) : { l: [], p: [] }, picks = joining ? plan.p : this.picks;

    $("gTitle").textContent = solo ? T("board", "Board") : T("gameLabel", "Game"); $("gameId").textContent = "#" + g;
    show("potRow", !solo); show("hud", !!solo); show("finBox", !!solo && !asking); show("tableRow", !solo);
    if (solo) {
      const pts = R.score(solo.a), stars = starsFor(pts, TOP);
      countTo($("soloPts"), pts, false); $("goalFill").style.width = Math.max(0, Math.round(pts / TOP * 100)) + "%";
      const row = STAR_AT.map((at, i) => '<i style="inset-inline-start:' + at * 100 + '%">' + starSvg(i < stars) + "</i>").join("");
      if ($("goalStars").dataset.key !== String(stars)) { $("goalStars").dataset.key = stars; $("goalStars").innerHTML = row; }
      $("turns").innerHTML = Array.from({ length: R.TURNS }, (_, i) => '<i class="' + (i < solo.turn - 1 ? "gone" : i === solo.turn - 1 ? "now" : "") + '"></i>').join("");
      if (!asking && $("finStars").dataset.key !== g + "") {
        $("finStars").dataset.key = g; $("finStars").innerHTML = STAR_AT.map((_, i) => starSvg(i < stars)).join("");
        $("finHead").textContent = [M("fin0", "A start. Every number tells you where to ask next."), M("fin1", "One star. A steady hand."), M("fin2", "Two stars. You read the numbers well."), T("fin3", "Three stars. Beautiful run!")][stars];
      }
    }
    $("gPot").textContent = this.draft ? T("yourStake", "your stake decides") : gm ? this.amt(done ? BIG(gm.stake) * BigInt(gm.nn) : BIG(gm.pot)) : local.stake ? this.amt(BIG(local.stake) * 2n) : "—";
    const who = (a) => a ? esc(disp(a)) + (a === dapp.me ? T("youSuffix", " (you)") : "") : T("waitingDots", "waiting…");
    $("players").innerHTML = gm ? '<span class="chip' + (due === 0 ? " due" : "") + '">' + who(gm.p1) + '</span> <span class="chip' + (due === 1 ? " due" : "") + '">' + who(gm.p2) + "</span>" : "";

    const turn = solo ? solo.turn : live ? Math.floor(gm.mc / 2) + 1 : 1;
    const soloPts = solo ? R.score(solo.a) : 0, won = done && me != null && gm.wr === me + 1;
    $("gStatus").textContent = solo ? (asking ? M("stSolo", "Turn {n} of 4: pick 1 to 7 cells, then ask for them together.", { n: turn }) : M("stSoloDone", "Done. The whole field is open: you made {n} of 28 points.", { n: soloPts }))
      : this.draft ? M("stLay", "Place 7 mines. Your opponent clears this field, so choose spots whose numbers are hard to read.")
      : !gm ? dapp.whereIs(T("gameWord", "game"), g, local.ts)
      : done ? (gm.wr === 3 ? T("stTie", "A tie — both stakes went back.") : won ? T("stWon", "You won the pot!") : me != null && gm.wr ? M("stLost", "The other player takes the pot this time.") : gm.wr ? T("stEnded", "Finished — the pot is paid.") : T("stCancelled", "Cancelled — the stake went back."))
      : open ? (me === 0 ? M("stOpenMine", "Your field is sealed. Invite someone to clear it.") : M("stJoin", "Place your own 7 mines, then pick the first cells you want from the opener's field."))
      : me == null ? M("stWatch", "Two players are clearing each other's fields.")
      : myTurn ? (late ? M("stLate", "The day is over: the pot goes to the other player once claimed. Until then you can still play on.")
        : gm.mc < R.LAST ? M("stMine", "Your turn {n} of 4: pick 1 to 7 cells within {t}. What you were asked is answered for you.", { n: turn, t: left })
        : M("stOpen", "All cells are asked for. Open your field within {t}.", { t: left }))
      : late ? M("stClaim", "The other player stayed away. The pot is yours to claim.")
      : M("stWait", "The other player has {t} to answer. After that the pot is yours.", { t: left });

    // their field first: that is where the points are made. In a watched game: the challenger's, then the opener's.
    const seat = me == null ? 0 : me, mineAns = gm ? (seat ? gm.a2 : gm.a1) : 0n, foeAns = gm ? (seat ? gm.a1 : gm.a2) : 0n;
    const wait = (field) => live && due === field ? gm.q : 0n;      // whoever is due still owes the answers on their own field
    const openedBy = (s) => { const w = gm && (s ? gm.x2 : gm.x1); return w ? this.runOfSeal(w) : null; };
    const watcher = gm && me == null && gm.nn === 2;
    if (solo) this.drawBox("foe", true, M("theField", "The field"), null, field(solo.a, asking ? null : solo.lay, picks, 0n), asking ? (i) => this.pick(i) : null);
    else this.drawBox("foe", !!gm && (joining || gm.nn === 2), watcher ? M("fieldOf", "Field of {who}", { who: disp(gm.p2) }) : M("theirField", "Their field"), gm && gm.nn === 2 ? R.score(foeAns) : 0,
      field(joining ? 0n : foeAns, openedBy(joining ? 0 : 1 - seat), picks, wait(1 - seat)), asking && !sent ? (i) => this.pick(i) : null);
    const draftLay = R.layoutOf(plan.l);
    this.drawBox("own", laying || (!!gm && (gm.nn === 2 || !!lay)), watcher ? M("fieldOf", "Field of {who}", { who: disp(gm.p1) }) : M("yourField", "Your field"),
      gm && gm.nn === 2 ? R.score(mineAns) : null, field(laying ? 0n : mineAns, laying ? draftLay : lay != null ? lay : openedBy(seat), [], wait(seat)),
      laying && !sent ? (i) => this.layMine(i) : null);
    $("foeLabel").textContent = solo ? "" : watcher ? T("host", "the host") : T("yourScore", "Your score");
    $("ownLabel").textContent = laying ? M("placed", "{n} of 7 mines placed", { n: plan.l.length }) : gm && gm.nn === 2 ? (watcher ? T("challenger", "the challenger") : M("theirScore", "Their score")) : "";
    show("btnScatter", laying && !sent);

    // the one main button: seal, take the seat, or ask
    const b = $("btnSend"), okPick = R.isPick(picks), okLay = R.isField(plan.l), opening = !!this.draft && !!dapp.busy("open");
    show("btnSend", laying || asking);
    b.disabled = opening || sent || (laying && !okLay) || (asking && !okPick);
    b.textContent = opening || sent ? confirmingLabel()
      : laying && !okLay ? M("placeFirst", "Place exactly 7 mines first")
      : asking && !okPick ? M("pickFirst", "Pick 1 to 7 cells")
      : laying && !dapp.me ? T("btnSignFirst", "Sign in to play")
      : this.draft ? M("btnSeal", "Seal my field and open the game")
      : joining ? M("btnTake", "Take the seat and ask — {amt}", { amt: this.amt(gm.stake) })
      : M("btnAsk", "Ask for {n} {n|one:cell|other:cells}", { n: picks.length });
    show("stakeNote", !!this.draft);

    show("sealKeep", !!x && !done);
    show("sealLost", !!gm && me != null && !x && !done);
    show("btnReveal", myTurn && gm.mc >= R.LAST && !!x); show("btnTimeout", late && me != null && !myTurn);
    show("btnCancel", open && me === 0); show("btnResign", live && me != null); show("btnRematch", done && me != null && gm.nn === 2);
    show("btnClose", !solo);
    const label = (id, busy, text) => { const e = $(id); e.disabled = !!busy; e.textContent = busy ? confirmingLabel() : text; };
    label("btnReveal", sent, M("btnOpenField", "Open my field"));
    label("btnTimeout", dapp.busy("timeout", "game", g), T("btnTimeout", "Claim the pot"));
    label("btnCancel", dapp.busy("cancel", "game", g), T("btnCancel", "Cancel — stake back"));
    const armed = this.armed && this.armed.key === "resign" && Date.now() - this.armed.ts < 6000;
    label("btnResign", dapp.busy("resign", "game", g), armed ? M("resignSure", "Tap again: the pot goes to the other player") : T("resign", "Resign"));
    show("inviteBox", onchain && (open ? me === 0 : !gm));
    $("shareLink").value = base() + "/?game=" + g;
  }
  // The parent's resign is one a sealed duel has no button for (SealedDuel hides it); this duel has turns, so it has one.
  resign() {
    const g = this.active;
    if (this.dapp.busy("resign", "game", g)) return;
    this.dapp.call("resign", [g], null, "resign Minelayer #" + g, { game: g, phase: "resign" });
  }
  pick(i) {
    if (this.last && this.active && !this.solo && this.last.nn === 1) { const p = this.plan(this.active); this.keepPlan(this.active, { l: p.l, p: toggle(p.p, i, R.MAX_PICKS) }); }
    else this.picks = toggle(this.picks, i, R.MAX_PICKS);
    this.render();
  }
  layMine(i) { const g = this.draft || this.active, p = this.plan(g); this.keepPlan(g, { l: toggle(p.l, i, R.MINES), p: p.p }); this.render(); }
  layAll() { const g = this.draft || this.active; this.keepPlan(g, { l: scatter(), p: this.plan(g).p }); this.render(); }

  wire() {
    const dapp = this.dapp, on = (id, fn) => { $(id).onclick = fn; };
    wireWallet(dapp);
    stickyInputs(dapp, ["stakeAmt", "bankAmt"]);
    on("btnNew", () => this.newGame()); on("btnJoin", () => this.joinGame()); 
    on("btnReveal", () => this.reveal()); on("btnTimeout", () => this.timeout());
    on("btnCancel", () => this.cancel()); on("btnRematch", () => this.rematch()); on("btnUseCode", () => this.useCode());
    on("btnResign", () => this.arm("resign", "", () => this.resign()));
    on("btnClose", () => this.startSolo());
    on("btnCopySeal", () => { const x = this.last && this.mySeal(this.last); if (x) this.copyCode(x.toString(16)); });
    on("btnShare", () => share(base() + "/?game=" + this.active, this.cfg.shareText(), $("btnShare")));
  }
}

const dapp = new NadoDapp({ cid: CID, app: "Minelayer" });
const duel = new Minelayer(dapp, {
  icon: "",
  inviteTitle: M("inviteTitle", "You're invited to a Minelayer duel"),
  inviteBody: (gm) => M("inviteBody", "Lay 7 mines for me and clear the 7 I laid for you. The better score takes the pot. Stake: {amt}.", { amt: duel.amt(gm.stake) }),
  shareText: () => M("shareText", "I laid a minefield for you. Lay one for me and see who clears more. Minelayer on NADO:"),
});
duel.boot(["activeGame", "lobby", "play", "walletcard", "bankroll"]);

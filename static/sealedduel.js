// sealedduel.js — the page half of execnode/games/_sealed.py (#249): two players get the same fixed deal, each plays it
// once, the better score takes the pot. The deal follows from the table's number, so the page shows all of it before a
// stake. A game on it supplies its rules and its plan view and nothing else:
//
//   new SealedDuel(dapp, { icon, marks, game: "sixfold",
//     rules: { TAG, RUN_BITS, score(g, run) -> number|null, best(g) -> {score, run} },
//     emptyPlan(), evaluate(g, plan) -> {total, run|null}, planOf(run),
//     drawPlan(el, g, plan, onEdit|null),        // onEdit null = read only
//     shareText(gm) }).boot([...])
//
// THE SEAL IS THE STAKE. {run, salt} exists only in this browser until the reveal, and an opener who cannot reveal loses
// the pot at the timeout. So: it is stored BEFORE the open is signed, in its own store that no cleanup touches; the page
// offers it as a code to keep, and takes that code back on another device. INVARIANT: a run is sealed or sent only after
// rules.score() — the contract's own rules — accepted it, and only for the table number it was planned on.
import { DuelGame } from "./duelgame.js";
import { rawToNado, nadoToRaw, randId, rematchId, algHashn, _m, $, base, canPay, alertBar, notify, confirmingLabel, disp,
         share, wireWallet, stickyInputs, blocksToTime } from "./nadodapp.js";

const BIG = (v) => { try { return BigInt(v || 0); } catch { return 0n; } };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export class SealedDuel extends DuelGame {
  constructor(dapp, cfg) {
    super(dapp, Object.assign({
      prefix: "sealed",
      freeOk: true, appendMaps: ["c1", "s1", "s2", "x1", "x2", "rv"], rebuild: () => null,
    }, cfg));
    this.LS_SEAL = this.LS_G + "_seals";                // g -> x (decimal). Never swept by age: see the header.
    this.LS_PLAN = this.LS_G + "_plans";                // g -> plan; "draft" -> the table number being planned
    const T = this.T;
    this.cfg.done = { reveal: T("doneReveal", "Your run is open — the pot is paid."), timeout: T("doneTimeout", "The pot is yours.") };
    this.cfg.sent = { reveal: T("cfReveal", "Opening your run — confirming…"), timeout: T("cfTimeout", "Claiming the pot — confirming…") };
    this.draft = null;                                  // table number planned for a NEW table (nothing on chain yet)
    this.solo = null;                                   // {g, done} — practice on a random deal, nothing on chain
  }
  _ls(k) { try { return JSON.parse(localStorage.getItem(k) || "{}"); } catch { return {}; } }
  _put(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }

  // ---- seals and plans -------------------------------------------------------------------------------
  sealHash(g, x) { return algHashn([this.cfg.rules.TAG, g, x]); }
  seal(g) { const v = this._ls(this.LS_SEAL)[g]; return v ? BigInt(v) : null; }
  keepSeal(g, x) { const s = this._ls(this.LS_SEAL); s[g] = String(x); return this._put(this.LS_SEAL, s) && this.seal(g) === x; }
  runOfSeal(x) { return x & ((1n << BigInt(this.cfg.rules.RUN_BITS)) - 1n); }
  plan(g) { return this._ls(this.LS_PLAN)[g] || this.cfg.emptyPlan(); }
  keepPlan(g, p) {
    const s = this._ls(this.LS_PLAN), keep = Object.keys(s).filter((k) => k !== "draft" && k !== String(g)).slice(-20);
    const o = {}; for (const k of keep) o[k] = s[k];
    if (s.draft) o.draft = s.draft;
    o[g] = p; this._put(this.LS_PLAN, o);
  }
  setDraft(g) { this.draft = g; const s = this._ls(this.LS_PLAN); if (g) s.draft = g; else delete s.draft; this._put(this.LS_PLAN, s); }
  // the run a plan makes, checked by the same rules the contract runs; null while the plan breaks one
  readyRun(g) {
    const e = this.cfg.evaluate(g, this.plan(g));
    return e.run != null && this.cfg.rules.score(g, e.run) === e.total ? e.run : null;
  }

  // ---- reads -----------------------------------------------------------------------------------------
  gameHead(sto, g) {
    const h = super.gameHead(sto, g);
    // INVARIANT (#249): a sealed table always carries rv (open writes 2). A record without it was left by the game this
    // contract replaced in place (a banker or a race start read as the player count): no table, or old numbers become
    // phantom tables in the lobby.
    if (!h.exists || !h.rv) return { exists: false, id: h.id };
    // runs and seals are 256-bit words: strings in the view, never through Number
    return Object.assign(h, { c1: BIG(_m(sto, "c1")[g]), x1: BIG(_m(sto, "x1")[g]), x2: BIG(_m(sto, "x2")[g]),
      s1: Number(_m(sto, "s1")[g] || 0), s2: Number(_m(sto, "s2")[g] || 0) });
  }
  mySeal(gm) { const x = this.seal(gm.id); return x != null && this.sealHash(gm.id, x) === gm.c1 ? x : null; }

  // ---- actions ---------------------------------------------------------------------------------------
  leave() { this.setDraft(null); this.resetLocal(); }
  // picking another table (a chip, a lobby row) leaves the draft and the practice run: the card shows one table
  resetLocal() { super.resetLocal(); this.solo = null; this.draft = null; }
  show() { this.render(); try { $("activeGame").scrollIntoView({ behavior: "smooth", block: "start" }); } catch {} }
  newGame() { this.leave(); this.active = null; this.last = null; this.setDraft(randId()); this.show(); }
  startSolo() { this.leave(); this.active = null; this.last = null; this.solo = { g: randId(), done: false }; this.show(); }
  // an invite, the join box and a lobby chip all lead to the table; the seat is taken by the button under the plan
  async joinGame() {
    const g = parseInt($("joinId").value, 10);
    if (!g) return alertBar(this.T("enterGameId", "Enter a game ID (or pick one from the lobby)."));
    this.leave(); this.active = g; this.last = null; this.dapp.clearInvite();
    await this.refreshActive(); this.show();
  }
  send() { if (this.solo) { this.solo.done = true; return this.render(); } return this.draft ? this.openTable() : this.takeSeat(); }
  openTable() {
    const T = this.T, dapp = this.dapp, g = this.draft;
    if (!dapp.me) return dapp.signIn();
    if (dapp.busy("open")) return notify(confirmingLabel());
    const raw = this.freeMode() ? 0n : nadoToRaw($("stakeAmt").value);
    if (raw == null) return alertBar(T("enterStake", "Enter a stake (NADO)."));
    const run = this.readyRun(g);
    if (run == null) return alertBar(T("planBroken", "One row breaks the rules. Fix it first."));
    if (!canPay(dapp, raw, T("whatOpen", "Opening this game"))) return;
    let salt = 0n; for (const b of crypto.getRandomValues(new Uint8Array(16))) salt = salt * 256n + BigInt(b);
    const x = run + (salt << BigInt(this.cfg.rules.RUN_BITS));
    if (!this.keepSeal(g, x)) return alertBar(T("noStore", "This browser stores nothing for this page, so your sealed run would be lost. Allow storage and try again."));
    const G = this.lsLoad(); G[g] = { role: "p1", stake: raw.toString(), ts: Date.now() }; this.lsSave(G);
    this.setDraft(null); this.active = g; this.last = null;
    dapp.call("open", [g, this.sealHash(g, x)], raw, "open " + dapp.app + " game #" + g + " · " + this.amt(raw), { game: g, phase: "open" });
    this.render();
  }
  async takeSeat() {
    const T = this.T, dapp = this.dapp, g = this.active;
    if (!dapp.me) return dapp.signIn();
    if (dapp.busy("join", "game", g)) return notify(confirmingLabel());
    const sto = await dapp.storage({ append: this.MAPS }), gm = sto ? this.gameHead(sto, g) : null;
    if (!gm || !gm.exists) return alertBar(dapp.whereIs(T("gameWord", "game"), g));
    if (gm.nn >= 2 || gm.settled) return alertBar(T("fullOrFinished", "That game is full or finished."));
    const run = this.readyRun(g);
    if (run == null) return alertBar(T("planBroken", "One row breaks the rules. Fix it first."));
    await dapp.refresh();
    const stake = BigInt(gm.stake);
    if (!canPay(dapp, stake, T("whatJoin", "Joining this game"))) return this.render();
    const G = this.lsLoad(); G[g] = { role: "p2", stake: stake.toString(), ts: Date.now() }; this.lsSave(G);
    dapp.call("join", [g, run], stake, "join " + dapp.app + " game #" + g + " · " + this.amt(stake), { game: g, phase: "join" });
    this.render();
  }
  reveal() {
    const gm = this.last, x = gm && this.mySeal(gm);
    if (!x) return;
    if (this.dapp.busy("reveal", "game", gm.id)) return notify(confirmingLabel());
    this.dapp.call("reveal", [gm.id, x], null, "open my run · game #" + gm.id, { game: gm.id, phase: "reveal" });
    this.render();
  }
  timeout() {
    const g = this.active;
    if (this.dapp.busy("timeout", "game", g)) return notify(confirmingLabel());
    this.dapp.call("timeout", [g], null, "claim the pot · game #" + g, { game: g, phase: "timeout" });
    this.render();
  }
  // both players of a finished table derive the same next number, so they meet there: whoever comes second joins it
  async rematch() {
    const id = rematchId(this.active) || 1, sto = await this.dapp.storage({ append: this.MAPS });
    const there = sto && this.gameHead(sto, id).exists, stake = this.last && this.last.stake;
    this.leave(); this.last = null; $("joinId").value = String(id);
    if (there) { this.active = id; await this.refreshActive(); }
    else { this.active = null; this.setDraft(id); if (stake != null) $("stakeAmt").value = rawToNado(stake); }
    this.show();
  }
  // the clipboard only, never share(): the code opens the run, so it goes to its owner and not through a share sheet
  async copyCode(code) {
    try { await navigator.clipboard.writeText(code); notify(this.T("codeCopied", "Copied. Keep it to yourself until your run is open.")); }
    catch { $("sealOut").value = code; $("sealOut").classList.remove("hidden"); $("sealOut").select(); }
  }
  useCode() {
    const gm = this.last, v = $("sealIn").value.trim();
    const x = /^[0-9a-f]{1,64}$/i.test(v) ? BigInt("0x" + v) : null;
    if (x == null || !gm || this.sealHash(gm.id, x) !== gm.c1) return alertBar(this.T("codeWrong", "This code does not open game #{id}.", { id: gm ? gm.id : "" }));
    this.keepSeal(gm.id, x); this.render();
  }

  // ---- the table card --------------------------------------------------------------------------------
  // el is redrawn only when what it shows changed, so the 3 s poll never takes a die from under a finger
  paint(id, key, draw) { const el = $(id); if (el.dataset.key === key) return; el.dataset.key = key; el.innerHTML = ""; draw(el); }
  showRun(id, label, g, run, score) {
    const el = $(id); el.classList.toggle("hidden", run == null);
    if (run == null) { el.dataset.key = ""; return; }
    this.paint(id, [g, run, score, label].join(":"), (e) => {
      const h = document.createElement("div"); h.className = "runhead"; h.innerHTML = "<span>" + esc(label) + "</span><b>" + score + "</b>";
      const v = document.createElement("div"); e.append(h, v);
      this.cfg.drawPlan(v, g, this.cfg.planOf(run), null);
    });
  }
  renderActive() {
    const dapp = this.dapp, T = this.T, gm = this.last && this.last.exists && this.last.id === this.active ? this.last : null;
    const g = this.solo ? this.solo.g : this.draft || this.active;
    $("activeGame").classList.toggle("hidden", g == null);
    if (g == null) return;
    const me = gm ? this.myIdx(gm) : null, local = this.lsLoad()[g] || {}, onchain = !this.solo && !this.draft;
    const open = !!gm && gm.nn === 1 && !gm.settled, live = !!gm && gm.nn === 2 && !gm.settled, done = !!gm && gm.settled;
    const late = live && dapp.cursor != null && dapp.cursor > gm.dl;
    const planning = (this.solo && !this.solo.done) || !!this.draft || (open && me !== 0 && !dapp.busy("join", "game", g));
    const mine = gm && me === 0 ? this.mySeal(gm) : null, x = mine || (onchain && !gm ? this.seal(g) : null);
    const show = (id, on) => $(id).classList.toggle("hidden", !on);
    const score = (r) => this.cfg.rules.score(g, r);

    $("gameId").textContent = "#" + g;
    $("gPot").textContent = this.solo ? T("solo", "Practice — nothing on chain")
      : this.draft ? T("yourStake", "your stake decides") : gm ? this.amt(done ? BIG(gm.stake) * 2n : BIG(gm.pot)) : local.stake ? this.amt(BIG(local.stake) * 2n) : "—";
    const who = (a) => a ? esc(disp(a)) + (a === dapp.me ? T("youSuffix", " (you)") : "") : T("waitingDots", "waiting…");
    $("players").innerHTML = gm ? '<span class="chip">' + who(gm.p1) + '</span> <span class="chip">' + who(gm.p2) + "</span>" : "";

    // one line that says where the table stands and what comes next
    const won = done && ((gm.wr === 1 && me === 0) || (gm.wr === 2 && me === 1));
    $("gStatus").textContent = this.solo ? (this.solo.done ? T("soloDone", "Done — compare your run with the computer's below.") : T("stPlan", "Plan your run. Everything you will get is on the table already."))
      : this.draft ? T("stPlan", "Plan your run. Everything you will get is on the table already.")
      : !gm ? dapp.whereIs(T("gameWord", "game"), g, local.ts)
      : done ? (gm.wr === 3 ? T("stTie", "A tie — both stakes went back.") : won ? T("stWon", "You won the pot!") : me != null && gm.wr ? T("stLost", "The other run was better this time.") : gm.wr ? T("stEnded", "Finished — the pot is paid.") : T("stCancelled", "Cancelled — the stake went back."))
      : open ? (me === 0 ? T("stOpenMine", "Your run is sealed. Invite someone to beat it.") : T("stJoin", "Same deal, your turn: plan a better run and take the seat."))
      : me === 0 ? (late ? T("stLate", "The day is over: the pot goes to the challenger once claimed. Until then you can still open your run.")
                         : T("stReveal", "Your challenger has played. Open your run within {t}.", { t: blocksToTime(Math.max(0, gm.dl - (dapp.cursor || 0))) }))
      : me === 1 ? (late ? T("stClaim", "The opener stayed away. The pot is yours to claim.")
                         : T("stWait", "Your run stands. The opener has {t} to open theirs; after that the pot is yours.", { t: blocksToTime(Math.max(0, gm.dl - (dapp.cursor || 0))) }))
      : T("stWatch", "Waiting for the opener's run.");

    // the plan being made
    show("planBox", planning);
    if (planning) {
      const plan = this.plan(g), e = this.cfg.evaluate(g, plan), ok = !!e.run && e.total > 0 && this.readyRun(g) != null;   // an untouched sheet is not a run anyone means to stake on (Flipside's board scores before the first turn)
      this.paint("planView", g + JSON.stringify(plan), (el) => this.cfg.drawPlan(el, g, plan, (p) => { this.keepPlan(g, p); this.render(); }));
      $("planTotal").textContent = String(e.total);
      const b = $("btnSend"), busy = this.draft ? dapp.busy("open") : onchain && dapp.busy("join", "game", g);
      b.disabled = !ok || !!busy;
      b.textContent = busy ? confirmingLabel() : this.solo ? T("btnScore", "Compare with the computer's run")
        : !dapp.me ? T("btnSignFirst", "Sign in to play")
        : this.draft ? T("btnSeal", "Seal my run and open the game") : T("btnJoinRun", "Take the seat with this run — {amt}", { amt: this.amt(gm.stake) });
      show("btnOther", !!this.draft || !!this.solo);
    }
    show("stakeNote", !!this.draft);

    // finished runs, side by side; the computer's run only when nothing is left to play for
    const soloRun = this.solo && this.solo.done ? this.readyRun(g) : null;
    const r1 = gm && gm.settled && gm.x1 ? this.runOfSeal(gm.x1) : null, r2 = gm && gm.nn === 2 ? gm.x2 : null;
    const ownRun = soloRun != null ? soloRun : r1 == null && x ? this.runOfSeal(x) : null;
    this.showRun("runMine", T("yourRun", "Your run"), g, ownRun, ownRun == null ? 0 : score(ownRun));
    this.showRun("runOne", gm && gm.p1 ? disp(gm.p1) : "", g, r1, gm ? gm.s1 : 0);
    this.showRun("runTwo", gm && gm.p2 ? disp(gm.p2) : "", g, r2, gm ? gm.s2 : 0);
    const over = soloRun != null || (done && gm.nn === 2);
    if (over && (!this._best || this._best.g !== g)) this._best = Object.assign({ g }, this.cfg.rules.best(g));
    this.showRun("runBest", T("bestRun", "The computer's run"), g, over ? this._best.run : null, over ? this._best.score : 0);

    // the seal: a copy to keep, or the way back in when this browser does not hold it
    show("sealKeep", !!x && !done);
    show("sealLost", !!gm && me === 0 && !mine && !done);

    show("btnReveal", live && me === 0 && !!mine); show("btnTimeout", late && me != null);
    show("btnCancel", open && me === 0); show("btnRematch", done && me != null && gm.nn === 2);
    show("btnSoloNew", !!this.solo && this.solo.done); show("btnClose", true);
    for (const [id, ph] of [["btnReveal", "reveal"], ["btnTimeout", "timeout"], ["btnCancel", "cancel"]]) {
      const b = $(id), busy = !!dapp.busy(ph, "game", g);
      if (!b.dataset.lbl0) b.dataset.lbl0 = b.textContent;
      b.disabled = busy; b.textContent = busy ? confirmingLabel() : T(id, b.dataset.lbl0);
    }
    show("inviteBox", onchain && (open || !gm));
    $("shareLink").value = base() + "/?game=" + g;
  }

  // ---- boot ------------------------------------------------------------------------------------------
  wire() {
    const dapp = this.dapp, on = (id, fn) => { $(id).onclick = fn; };
    wireWallet(dapp);
    dapp.wirePctSlider("stake", { slider: "stakeSlider", input: "stakeAmt" }, () => dapp.exec, () => this.render());
    stickyInputs(dapp, ["stakeAmt", "bankAmt"]);
    on("btnNew", () => this.newGame()); on("btnJoin", () => this.joinGame()); on("btnSolo", () => this.startSolo());
    on("btnSend", () => this.send()); on("btnReveal", () => this.reveal()); on("btnTimeout", () => this.timeout());
    on("btnCancel", () => this.cancel()); on("btnRematch", () => this.rematch()); on("btnSoloNew", () => this.startSolo());
    on("btnOther", () => { if (this.solo) this.startSolo(); else { this.setDraft(randId()); this.render(); } });
    on("btnClose", () => { this.leave(); this.active = null; this.last = null; this.render(); });
    on("btnUseCode", () => this.useCode());
    on("btnCopySeal", () => { const x = this.seal(this.active); if (x) this.copyCode(x.toString(16)); });
    on("btnShare", () => share(base() + "/?game=" + this.active, this.cfg.shareText(this.last, this.active), $("btnShare")));
    const d = Number(this._ls(this.LS_PLAN).draft || 0);
    if (d && this.active == null && !new URLSearchParams(location.search).get("game")) this.draft = d;
  }
}

// bet.js — NADO Bet: call the result of real events for points, on the execution layer (zkVM contract,
// execnode/games/bet.py), built on the shared game SDK (nadodapp.js).
//
// FREE PLAY (#249): a pick takes no NADO and wins no NADO. Each player gets one final pick per match, before it locks;
// a right pick is worth 10 points, and the page counts the points and the ranking from the contract's own public pick
// list and posted results, so anyone can recount them.
// INVARIANT: no call on this page carries value — staking on an outcome nobody controls is betting in most countries.
//
// The real-world result is the one thing the chain can't derive, so each market names its own RESOLVER set
// at creation (up to 3 addresses, M-of-N threshold; naming nobody makes the creator the resolver). A resolver can
// void() a postponed match and, past a per-market deadline, ANYONE can: a called-off match scores for nobody.
// Outcomes are integers 0..nout-1 everywhere.
import { NadoDapp, randId, _m, $, base, gate, wireWallet, stickyInputs, renderWallet, resolveAliases, disp, alertBar, notify, confirmingLabel, loadQR, share, shareInvite, esc } from "./nadodapp.js";

const CID = "dc4849b08430c6c9c27061f02d2bef71";   // execnode/games/bet.py (zkVM), deployed by the node key (nonce "a5")
const dapp = new NadoDapp({ cid: CID, app: "Bet" });
// Markets close/void by WALL-CLOCK time (the contract's TIME opcode = L1 block timestamp), never block height —
// block rate drifts, so a height deadline fires at an unpredictable real moment (that bug called off live matches a
// day early). lk/dl are epoch seconds. VOID_GRACE_SEC is UI wiggle room: the chain clock is only precise to tens
// of seconds (±30s producer drift + ~1 block of staleness), so we only hint "past deadline — anyone can void"
// once we're comfortably past it, never right on the boundary.
const VOID_GRACE_SEC = 300;
const fmtLeft = (s) => { s = Math.max(0, Math.round(s)); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m ${ss}s` : `${ss}s`; };
let lastSto = null, activeMarket = null, selOutcome = null;
// Matches list scales to thousands: filter (settled markets accumulate forever, so hide them by default) +
// text search + a DOM cap so we never inject thousands of cards at once. shownN grows via "show more".
const PAGE_SIZE = 12;   // a screenful; "Show more" fetches the rest — 60 cards was a 12,000px page
let searchQ = "", mktFilter = "live", shownN = PAGE_SIZE;
const isSettled = (m) => m.status === "resolved" || m.status === "void";
function visibleMarkets(mkts) {
  const q = searchQ.trim().toLowerCase();
  return mkts.filter((m) => {
    if (mktFilter === "live" && isSettled(m)) return false;
    if (mktFilter === "settled" && !isSettled(m)) return false;
    return !q || m.title.toLowerCase().includes(q) || String(m.id).includes(q);
  });
}
// optimistic-status labels (SDK owns the lifecycle via showReturn/settleInflight/doneLabels)
const CONFIRMING = { pick: window.t("bet.btnConfirming", "Pick sent — confirming…"),
  create: window.t("bet.cfCreate", "Listing your match — confirming…"), resolve: window.t("bet.cfResolve", "Posting the result — confirming…"),
  void: window.t("bet.cfVoid", "Calling the match off — confirming…") };
const DONE = { pick: window.t("bet.dnPick", "✓ Pick recorded"), create: window.t("bet.dnCreate", "✓ Match listed"),
  resolve: window.t("bet.dnResolve", "✓ Result posted"), void: window.t("bet.dnVoid", "✓ Match called off") };
// game-specific "did the in-flight action land on-chain?" check for dapp.settleInflight
function actionLanded(f) {
  const sto = lastSto, me = dapp.me, m = f.market;
  if (!sto || !me) return false;
  if (f.phase === "pick") return myPicks(sto).has(Number(m));
  if (f.phase === "create") return !!_m(sto, "mk")[m];
  if (f.phase === "resolve") return !!_m(sto, "dn")[m] || !!_m(sto, "vd")[m] || Number((myCache[m] || {}).vote || 0) > 0;
  if (f.phase === "void") return !!_m(sto, "vd")[m];
  return false;
}

// ---- reads (bet-specific storage schema) ----------------------------------------------------------
// pl[m*8+i] = picks per outcome, tot[m] = picks on the match. The pick list is pm/pp/po keyed 0..n-1: match, player,
// outcome+1. Titles, labels, source and event id (ds/so/ev) arrive as the original strings. Whether I may resolve a
// match lives in a hash-keyed slot, so it is read through a view (myCache), for the selected match only.
const POINTS = 10;    // one right pick
const myCache = {};   // id -> {resolver, vote}
function* allPicks(sto) {
  const pm = _m(sto, "pm"), pp = _m(sto, "pp"), po = _m(sto, "po");
  for (const n of Object.keys(pm)) if (po[n]) yield { m: Number(pm[n]), who: String(pp[n] || ""), out: Number(po[n]) - 1 };
}
const myPicks = (sto) => new Map(dapp.me ? [...allPicks(sto)].filter((p) => p.who === dapp.me).map((p) => [p.m, p.out]) : []);
// The ranking: POINTS for each right pick on a match with a posted result; a called-off match counts for nobody.
// Equal points rank the player who needed fewer picks first, then by address, so every browser shows one order.
function ranking(sto) {
  const dn = _m(sto, "dn"), vd = _m(sto, "vd"), rs = _m(sto, "rs"), by = new Map();
  for (const p of allPicks(sto)) {
    if (!dn[p.m] || vd[p.m]) continue;
    const r = by.get(p.who) || { who: p.who, right: 0, played: 0 };
    r.played++; if (Number(rs[p.m]) - 1 === p.out) r.right++;
    by.set(p.who, r);
  }
  return [...by.values()].map((r) => ({ ...r, points: r.right * POINTS }))
    .sort((a, b) => b.points - a.points || a.played - b.played || (a.who < b.who ? -1 : 1));
}
// ---- the public sources a market can name -------------------------------------------------------
// A market's `source` is the free public feed its resolver reads. Naming one used to mean typing a source
// name and a numeric event id you had no way to find — so in practice nobody could list a real fixture, and
// the "sources" were decoration. Each source here is BROWSABLE from the browser instead: pick a competition,
// see what's coming up, tap it, and the whole market (title, outcomes, event id, kickoff) fills itself in.
//
// Both are free, keyless and send CORS headers, which is the entire bar for being usable here. The old
// `football-data` entry met neither (403 without a paid token, and no CORS at all — the browser could never
// read it, and the resolver bot never implemented it), so it is replaced by ESPN, which is genuinely open.
const ESPN_API = "https://site.web.api.espn.com/apis/site/v2/sports/soccer";
const SOURCES = {
  thesportsdb: {
    label: "TheSportsDB", site: "thesportsdb.com",
    leagues: [["4429", "World Cup"], ["4480", "Champions League"], ["4481", "Europa League"], ["4328", "Premier League"],
              ["4335", "La Liga"], ["4332", "Serie A"], ["4331", "Bundesliga"], ["4334", "Ligue 1"],
              ["4337", "Eredivisie"], ["4344", "Primeira Liga"], ["4346", "MLS"], ["4351", "Brasileirão"],
              ["4356", "Primera División (ARG)"], ["4499", "Allsvenskan"], ["4406", "A-League"]],
    async fixtures(lg) {
      const d = await (await fetch("https://www.thesportsdb.com/api/v1/json/123/eventsnextleague.php?id=" + encodeURIComponent(lg))).json();
      return ((d && d.events) || []).filter((e) => (e.strSport || "Soccer") === "Soccer").map((e) => ({
        ev: String(e.idEvent || ""), home: (e.strHomeTeam || "").trim(), away: (e.strAwayTeam || "").trim(),
        title: (e.strEvent || "").trim(), league: e.strLeague || "", kickoff: _tsOf(e.strTimestamp || (e.dateEvent && e.strTime ? e.dateEvent + "T" + e.strTime : "")),
      })).filter((f) => f.ev && f.home && f.away && f.kickoff);
    },
    async detail(ev) {
      const d = await (await fetch("https://www.thesportsdb.com/api/v1/json/123/lookupevent.php?id=" + encodeURIComponent(ev))).json();
      const e = (d && d.events && d.events[0]) || null;
      if (!e) return null;
      const hs = e.intHomeScore, as = e.intAwayScore;
      return { title: e.strEvent || "", kickoff: _tsOf(e.strTimestamp || ""), league: e.strLeague || "",
               sport: e.strSport || "", status: (e.strStatus || "").trim(),
               hs: hs === "" || hs == null ? null : Number(hs), as: as === "" || as == null ? null : Number(as) };
    },
  },
  espn: {
    label: "ESPN", site: "espn.com",
    leagues: [["fifa.world", "World Cup"], ["uefa.champions", "Champions League"], ["uefa.europa", "Europa League"],
              ["eng.1", "Premier League"], ["esp.1", "La Liga"], ["ita.1", "Serie A"], ["ger.1", "Bundesliga"],
              ["fra.1", "Ligue 1"], ["ned.1", "Eredivisie"], ["por.1", "Primeira Liga"], ["usa.1", "MLS"],
              ["bra.1", "Brasileirão"], ["arg.1", "Primera División (ARG)"], ["mex.1", "Liga MX"]],
    async fixtures(lg) {
      // the scoreboard defaults to TODAY, which is empty most days — ask for this month and the next. A MONTH
      // (dates=YYYYMM), on site.web.api.espn.com: site.api.espn.com answers 403 to whole networks and a date RANGE
      // returns nothing on the web host (2026-12-19, the board sat empty on both). Same host and shape as
      // scripts/bet_oracle.py ESPN_API — keep them together.
      const ym = (x) => x.getUTCFullYear() + String(x.getUTCMonth() + 1).padStart(2, "0");
      const t0 = new Date(), t1 = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth() + 1, 1));
      const pages = await Promise.all([ym(t0), ym(t1)].map((m) => fetch(ESPN_API + "/" + encodeURIComponent(lg)
        + "/scoreboard?dates=" + m).then((r) => r.json()).catch(() => null)));
      const d = pages.find((p) => p && p.leagues) || {};
      return pages.flatMap((p) => (p && p.events) || []).map((e) => {
        const cs = ((e.competitions || [])[0] || {}).competitors || [];
        const home = (cs.find((c) => c.homeAway === "home") || {}).team || {};
        const away = (cs.find((c) => c.homeAway === "away") || {}).team || {};
        return { ev: String(e.id || ""), home: home.displayName || "", away: away.displayName || "",
                 title: (home.displayName && away.displayName) ? home.displayName + " vs " + away.displayName : (e.name || ""),
                 league: (d.leagues && d.leagues[0] && d.leagues[0].name) || "", kickoff: _tsOf(e.date) };
      }).filter((f) => f.ev && f.home && f.away && f.kickoff);
    },
    async detail(ev) {
      const d = await (await fetch(ESPN_API + "/all/summary?event=" + encodeURIComponent(ev))).json();
      const c = (d && d.header && (d.header.competitions || [])[0]) || null;
      if (!c) return null;
      const cs = c.competitors || [];
      const home = cs.find((x) => x.homeAway === "home") || {}, away = cs.find((x) => x.homeAway === "away") || {};
      const nm = (t) => ((t || {}).team || {}).displayName || "";
      return { title: nm(home) && nm(away) ? nm(home) + " vs " + nm(away) : "", kickoff: _tsOf(c.date),
               league: (d.header && d.header.league && d.header.league.name) || "", sport: "Soccer",
               status: ((c.status || {}).type || {}).description || "",
               hs: home.score == null ? null : Number(home.score), as: away.score == null ? null : Number(away.score) };
    },
  },
};
const KNOWN_SOURCES = Object.keys(SOURCES);
// epoch seconds from an ISO-ish timestamp; the feeds are UTC but only sometimes say so
function _tsOf(s) {
  if (!s) return 0;
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(" ", "T") + "Z");
  return isNaN(t) ? 0 : Math.floor(t / 1000);
}
const canResolveMkt = (_sto, m) => !!((myCache[m] || {}).resolver);
// Who posts the result of a match with no named source: its creator, but only when the contract says the creator is a
// resolver (a creator may name other people instead). Asked once per match.
const creatorPosts = {};
async function refreshPoster(mk) {
  if (!mk || mk.source || !mk.creator || creatorPosts[mk.id] !== undefined) return;
  const r = await dapp.view("resolver_of", [mk.id, mk.creator]);
  if (r != null) creatorPosts[mk.id] = !!Number(r);
}
async function refreshMy(mk) {
  if (!dapp.me || !mk) return;
  const c = myCache[mk.id] || (myCache[mk.id] = {});
  const [resolver, vote] = await Promise.all([dapp.view("resolver_of", [mk.id, dapp.me]), dapp.view("vote_of", [mk.id, dapp.me])]);
  if (resolver != null) c.resolver = resolver;
  if (vote != null) c.vote = vote;
}

function parseMarket(sto, id) {
  const G = (m) => _m(sto, m)[id];
  if (!G("mk")) return null;
  const nout = Number(G("no") || 0);
  const lines = String(G("ds") || "").split("\n");
  const title = lines[0] || ("Match #" + id);
  const labels = []; for (let i = 0; i < nout; i++) labels.push(lines[i + 1] || ("Outcome " + i));
  const total = Number(_m(sto, "tot")[id] || 0);
  const picks = []; for (let i = 0; i < nout; i++) picks.push(Number(_m(sto, "pl")[id * 8 + i] || 0));
  const resolved = !!G("dn"), voided = !!G("vd");
  const winner = resolved ? Number(G("rs")) - 1 : null;
  // lk/dl are epoch seconds; cur is the chain's wall-clock now (the same TIME the contract gates on).
  const lock = Number(G("lk") || 0), deadline = Number(G("dl") || 0), cur = dapp.chainNow();
  const locked = cur != null && cur >= lock;
  const status = voided ? "void" : resolved ? "resolved" : locked ? "locked" : "open";
  return { id: Number(id), nout, title, labels, total, picks, resolved, voided, winner, lock, deadline, cur, locked, status,
           source: String(G("so") || ""), ev: String(G("ev") || ""), creator: String(G("mcr") || "") };
}
const allMarkets = (sto) => Object.keys(_m(sto, "mk")).map((id) => parseMarket(sto, id)).filter(Boolean);
const statusTag = (s) => ({ open: '<span class="b ok">' + window.t("bet.tagOpen", "🟢 open") + '</span>', locked: '<span class="b pend">' + window.t("bet.tagLocked", "🔒 locked") + '</span>',
  resolved: '<span class="b ok">' + window.t("bet.tagResolved", "✅ resolved") + '</span>', void: '<span class="b void">' + window.t("bet.calledOff", "called off") + '</span>' }[s]);
function statusText(mk) {
  if (mk.voided) return window.t("bet.stVoided", "called off — scores for nobody");
  if (mk.resolved) return window.t("bet.stResolved", "resolved — {label} won", { label: mk.labels[mk.winner] });
  if (mk.locked) return window.t("bet.stLocked", "locked — awaiting the result") + (mk.cur >= mk.deadline + VOID_GRACE_SEC ? window.t("bet.stPastDeadline", " (past the deadline — anyone can call it off)") : "");
  const left = mk.cur != null ? fmtLeft(dapp.realSecs(mk.lock - mk.cur)) : "…";
  return window.t("bet.stOpen", "open — picks close in {left}", { left });
}

// ---- actions -------------------------------------------------------------------------------------
async function placePick() {
  if (activeMarket == null || selOutcome == null) return alertBar(window.t("bet.pickFirst", "Pick a match and an outcome first."));
  if (dapp.busy("pick", "market", activeMarket)) return notify(confirmingLabel());
  const mk = lastSto && parseMarket(lastSto, activeMarket);
  if (!mk || mk.status !== "open") { alertBar(window.t("bet.notOpen", "Picks for this match are closed.")); render(); return; }
  if (myPicks(lastSto).has(mk.id)) return;      // one final pick each: the contract refuses a second
  dapp.call("pick", [mk.id, selOutcome], null, window.t("bet.callPick", "pick {lab} · match #{id}", { lab: mk.labels[selOutcome], id: mk.id }),
            { market: mk.id, phase: "pick" });
}
const voidMarket  = (m) => { if (dapp.busy("void", "market", m)) return notify(confirmingLabel()); dapp.call("void", [m], null, window.t("bet.callVoid", "call off match #{id}", { id: m }), { market: m, phase: "void" }); };
const resolveMarket = (m, out, lab) => { if (dapp.busy("resolve", "market", m)) return notify(confirmingLabel()); dapp.call("resolve", [m, out], null, window.t("bet.callResolve", "post result: {lab} won · match #{id}", { lab, id: m }), { market: m, phase: "resolve" }); };

// ---- fixture picker: list a real match without knowing any ids -----------------------------------
let _fixtures = [], _fixBusy = false;
async function loadFixtures() {
  const src = $("cmSource").value, lg = $("cmLeague").value;
  const box = $("fixList");
  if (!src || !SOURCES[src]) { box.innerHTML = '<span class="dim">' + window.t("bet.pickSourceFirst", "Pick a source above to browse its fixtures.") + "</span>"; return; }
  if (_fixBusy) return;
  _fixBusy = true;
  box.innerHTML = '<span class="dim">' + window.t("bet.loadingFixtures", "Loading fixtures from {src}…", { src: SOURCES[src].label }) + "</span>";
  try {
    // REAL time: a feed's kickoff is a wall-clock instant, and the contract's TIME runs ahead of it (see toLockMinutes)
    const now = Math.floor(Date.now() / 1000);
    _fixtures = (await SOURCES[src].fixtures(lg)).filter((f) => f.kickoff > now + 300);
    _fixtures.sort((a, b) => a.kickoff - b.kickoff);
  } catch (e) { _fixtures = []; }
  _fixBusy = false;
  if (!_fixtures.length) {
    // an empty list is normal (off-season, or the free tier only returns the very next fixture) — say which
    box.innerHTML = '<span class="dim">' + window.t("bet.noFixtures", "No upcoming fixtures from {src} for this competition — try another, or fill the form in by hand.", { src: SOURCES[src].label }) + "</span>";
    return;
  }
  box.innerHTML = _fixtures.map((f, i) => {
    const when = new Date(f.kickoff * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    return '<div class="fix" data-f="' + i + '"><span class="ttl">' + esc(f.title || (f.home + " vs " + f.away)) + "</span>"
      + '<span class="dim small">' + esc(f.league || "") + " · " + esc(when) + "</span></div>";
  }).join("");
  box.querySelectorAll(".fix").forEach((el) => el.onclick = () => useFixture(_fixtures[Number(el.dataset.f)]));
}
// Fill the create form from a fixture: 1X2 outcomes in the order the resolver bot expects (HOME/DRAW/AWAY),
// picks closing at kickoff, and the source+event id wired so the market resolves itself.
// THE CONTRACT'S CLOCK IS NOT THE WALL CLOCK (2026-12-19): TIME = chain_clock(height) runs as fast as blocks land, and
// was ~73 h ahead of real time when every fixture vanished from this picker for being "already past". "Closes in N
// minutes" is REAL minutes; createMarket turns them into TIME through the clock itself (dapp.chainSecs), so a change of
// pace before kickoff is in the answer. The real lead shortened by 2 % closes picks a little before kickoff. INVARIANT: never compare a feed
// timestamp with chainNow(); the oracle maps the same way (scripts/bet_oracle.py to_chain_time).
function toLockMinutes(kickoff) {
  return Math.max(1, Math.floor((kickoff - Date.now() / 1000) * 0.98 / 60));
}
function useFixture(f) {
  if (!f) return;
  $("cmTitle").value = f.title || (f.home + " vs " + f.away);
  $("cmLabels").value = [f.home, window.t("bet.draw", "Draw"), f.away].join(", ");
  $("cmEvent").value = f.ev;
  const mins = toLockMinutes(f.kickoff);
  $("cmCloseMin").value = String(mins);
  $("fixList").querySelectorAll(".fix").forEach((el) => el.classList.toggle("sel", _fixtures[Number(el.dataset.f)] === f));
  notify(window.t("bet.fixturePicked", "“{t}” loaded — picks close at kickoff. List it below.", { t: $("cmTitle").value }));
}
function fillLeagues() {
  const src = $("cmSource").value, sel = $("cmLeague");
  const s = SOURCES[src];
  gate({ fixtureBrowser: !!s });
  if (!s) return;
  sel.innerHTML = s.leagues.map(([id, name]) => '<option value="' + esc(id) + '">' + esc(name) + "</option>").join("");
  $("fixList").innerHTML = '<span class="dim">' + window.t("bet.tapBrowse", "Tap Browse to see what {src} has coming up.", { src: s.label }) + "</span>";
}

function createMarket() {
  if (dapp.busy("create")) return notify(confirmingLabel());
  const title = ($("cmTitle").value || "").trim();
  const labels = ($("cmLabels").value || "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  const source = $("cmSource").value || "";
  const ev = ($("cmEvent").value || "").trim();
  const closeMin = parseFloat($("cmCloseMin").value) || 0, voidHrs = parseFloat($("cmVoidHrs").value) || 0;
  // resolver set: up to 3 addresses (comma/space/line separated); blank -> you resolve it yourself
  const resolvers = ($("cmResolvers").value || "").split(/[\n,\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const thr = parseInt($("cmThreshold").value, 10) || 0;
  if (!title) return alertBar(window.t("bet.needTitle", "Give the match a title."));
  if (labels.length < 2) return alertBar(window.t("bet.needOutcomes", "List at least two outcomes (comma- or line-separated)."));
  if (closeMin <= 0) return alertBar(window.t("bet.needClose", "Picks must close in a positive number of minutes."));
  if (thr && resolvers.length && thr > resolvers.length) return alertBar(window.t("bet.thrTooHigh", "Threshold can't exceed the number of resolvers."));
  const now = dapp.chainNow();
  if (now == null) return alertBar(window.t("sdk.chainTimeWait", "Reading the chain's clock. Try again in a moment."));   // the browser's clock would list a match that is already closed
  const lock = now + dapp.chainSecs(closeMin * 60);          // picks close closeMin real minutes from now, stored in TIME
  const deadline = now + dapp.chainSecs(closeMin * 60 + Math.max(voidHrs, 0.5) * 3600);   // anyone may call it off this long after close
  const id = marketIdFor([title, labels.join("\n"), source, ev, closeMin, voidHrs, resolvers.join(","), thr].join("|"));
  const desc = [title].concat(labels).join("\n");
  const r = resolvers.concat([0, 0, 0]);                    // 0 = empty resolver slot (zkVM: ints, not "")
  dapp.call("create_market", [id, labels.length, lock, deadline, desc, source, ev, thr, r[0], r[1], r[2]], null,
            window.t("bet.callCreate", "list “{title}”", { title }), { market: id, phase: "create" });
}
const LS_MKID = "nado_bet_pending_mktid";
// A market id is minted here, not by the chain, so a re-click while the first create is still in the pool
// must reuse it: a fresh randId() lists a SECOND market for a fixture that exists once (the
// picks split between the two), whereas the same id simply reverts as a duplicate. Keyed
// by the form itself so a genuinely different listing still gets its own id, and dropped after 15 minutes —
// far longer than a transaction stays unresolved, short enough to never surprise a later listing.
function marketIdFor(sig) {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(LS_MKID) || "null"); } catch (e) {}
  if (p && p.sig === sig && Date.now() - (p.ts || 0) < 900000) return p.id;
  const id = randId();
  try { localStorage.setItem(LS_MKID, JSON.stringify({ sig, id, ts: Date.now() })); } catch (e) {}
  return id;
}
// ---- refresh + render ----------------------------------------------------------------------------
async function refreshAll() {
  await dapp.refresh();
  const sto = await dapp.storage();
  if (sto) lastSto = sto;
  if (lastSto) {
    await resolveAliases([dapp.me, ...ranking(lastSto).slice(0, TOP).map((r) => r.who)].filter(Boolean));
    if (activeMarket != null) await refreshPoster(parseMarket(lastSto, activeMarket));
    if (dapp.me && activeMarket != null) await refreshMy(parseMarket(lastSto, activeMarket));
  }
  render();
  dapp.settleInflight(actionLanded);   // SDK retires the optimistic "confirming…" line once the action lands
}
function selectMarket(id) {
  activeMarket = Number(id); selOutcome = null;
  notify(window.t("bet.pickOutcome", "Pick an outcome"));
  render();
  try { $("activeMarket").scrollIntoView({ behavior: "smooth", block: "start" }); } catch {}
}

function marketCard(mk) {
  const oddsRow = mk.outsHTML;
  const meta = [];
  if (mk.myPick != null) meta.push('<span class="b ok" style="margin-left:0">' + window.t("bet.yourPick", "your pick: {lab}", { lab: esc(mk.labels[mk.myPick]) }) + "</span>");
  // statusText is PLAIN text carrying a market's outcome label, which its creator chose (audit 2026-09-25: a label of
  // <img onerror=…> ran script on a page that shares its origin with a plaintext wallet key). Escape at every HTML sink.
  meta.push(esc(statusText(mk)));
  return '<div class="mkt' + (mk.id === activeMarket ? " sel" : "") + '" data-m="' + mk.id + '">' +
    '<div class="top"><span class="ttl">' + esc(mk.title) + "</span>" + statusTag(mk.status) + "</div>" +
    '<div class="meta">' + meta.join(" · ") + "</div>" + oddsRow + "</div>";
}
function outcomesHTML(mk, opts) {
  opts = opts || {};
  return '<div class="outs">' + mk.labels.map((lab, i) => {
    const n = mk.picks[i], pct = mk.total > 0 ? Math.round(n * 100 / mk.total) : 0;
    const cls = ["out"];
    if (i === mk.myPick || (opts.select && i === selOutcome)) cls.push("sel");
    if (mk.resolved && i === mk.winner) cls.push("win");
    return '<div class="' + cls.join(" ") + '" data-o="' + i + '"' + (opts.click ? ' data-click="1"' : "") + '>' +
      '<div class="lab">' + esc(lab) + "</div>" +
      '<div class="odds">' + pct + "%</div>" +
      '<div class="pool">' + window.t("bet.picksN", "{n} {n|one:pick|other:picks}", { n }) + "</div>" +
      '<div class="oddsbar"><i style="width:' + pct + '%"></i></div></div>';
  }).join("") + "</div>";
}


// Live match details from the source named on the market (transparency: the same free public feed the
// oracle resolves from). TheSportsDB allows browser CORS. Cached per (source,event) for the session; a
// completed fetch re-renders the open market. Best-effort — a missing/failed lookup just shows nothing.
const _evCache = {};
async function loadEventDetails(mk) {
  const el = $("mDetails");
  if (!el) return;
  if (!SOURCES[mk.source] || !mk.ev) { el.innerHTML = ""; return; }
  const key = mk.source + ":" + mk.ev;
  if (!(key in _evCache)) {
    _evCache[key] = null;   // in-flight: don't refetch on the next 4s tick
    try {
      _evCache[key] = (await SOURCES[mk.source].detail(mk.ev)) || false;
    } catch (e) { _evCache[key] = false; }
    if (activeMarket === mk.id && lastSto) renderActive(lastSto);   // re-render once details arrive
    return;
  }
  const e = _evCache[key];
  if (e == null) return;                     // still loading
  if (e === false) { el.innerHTML = '<span class="dim">match details unavailable from ' + esc(mk.source) + "</span>"; return; }
  const bits = [];
  if (e.title) bits.push("<b>" + esc(e.title) + "</b>");
  if (e.kickoff) bits.push("🗓 " + new Date(e.kickoff * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }));
  if (e.league) bits.push("🏆 " + esc(e.league) + (e.sport ? " (" + esc(e.sport) + ")" : ""));
  const st = e.status || "";
  if (e.hs != null && e.as != null) bits.push('<b class="under">' + esc(String(e.hs)) + "–" + esc(String(e.as)) + "</b>" + (st && !/finished|ft|final/i.test(st) ? " " + esc(st) : ""));
  else if (st && !/not started|ns|scheduled/i.test(st)) bits.push(esc(st));
  el.innerHTML = bits.join(" · ");
}

function render() {
  const sto = lastSto;
  const signedIn = renderWallet(dapp);
  if (!sto) { $("marketsList").innerHTML = '<span class="dim">' + window.t("bet.connecting", "Connecting to the chain…") + '</span>'; return; }
  dapp.reflectUrl("market", activeMarket);

  // markets list — open first (by soonest close), then locked, then settled. Filtered + capped so a board of
  // thousands never builds thousands of DOM nodes: we sort, apply the search/filter, then render only a slice.
  const mkts = allMarkets(sto);
  const rank = { open: 0, locked: 1, resolved: 2, void: 3 };
  mkts.sort((a, b) => (rank[a.status] - rank[b.status]) || (a.lock - b.lock) || (b.id - a.id));
  const visible = visibleMarkets(mkts);
  const slice = visible.slice(0, shownN);
  const mineOf = myPicks(sto);
  for (const mk of mkts) if (mineOf.has(mk.id)) mk.myPick = mineOf.get(mk.id);
  for (const mk of slice) mk.outsHTML = outcomesHTML(mk);   // only for the cards we actually render
  const ml = $("marketsList");
  if (!visible.length) {
    ml.innerHTML = '<span class="dim">' + (mkts.length
      ? window.t("bet.noMatchZero", "No matches match your search/filter.")
      : window.t("bet.noMatches", "No matches listed yet") + (signedIn ? window.t("bet.noMatchesCreate", " — create one below.") : window.t("bet.noMatchesSoon", ", check back soon."))) + "</span>";
  } else {
    let html = slice.map(marketCard).join("");
    if (visible.length > slice.length)
      html += '<button id="mktMore" class="ghost" style="width:100%;margin-top:8px">'
        + window.t("bet.showMore", "Show more ({n} more)", { n: visible.length - slice.length }) + "</button>";
    ml.innerHTML = html;
  }
  $("mktCount").textContent = mkts.length
    ? window.t("bet.countShown", "Showing {shown} of {total} matches", { shown: slice.length, total: visible.length })
      + (visible.length !== mkts.length ? window.t("bet.countFiltered", " (filtered from {all})", { all: mkts.length }) : "")
    : "";

  // my picks: right, wrong, called off, or still waiting (then the match's own status)
  const mine = mkts.filter((m) => m.myPick != null);
  gate({ mybets: signedIn && mine.length > 0 });
  if (mine.length) $("myBetsList").innerHTML = mine.map((mk) => {
    let tag = esc(statusText(mk));            // plain text into innerHTML: escaped (see marketCard)
    if (mk.voided) tag = '<span class="b dimb">' + window.t("bet.calledOff", "called off") + "</span>";
    else if (mk.resolved) tag = mk.winner === mk.myPick
      ? '<span class="b ok">' + window.t("bet.right", "✓ right · +{n}", { n: POINTS }) + "</span>"
      : '<span class="b dimb">' + window.t("bet.outcomeWon", "{lab} won", { lab: esc(mk.labels[mk.winner]) }) + "</span>";
    return '<div class="pos" data-m="' + mk.id + '" style="cursor:pointer"><span>' + esc(mk.title) +
      ' <span class="dim">· ' + esc(mk.labels[mk.myPick]) + "</span></span><span>" + tag + "</span></div>";
  }).join("");
  $("myBetsList").querySelectorAll(".pos").forEach((el) => el.onclick = () => selectMarket(el.dataset.m));

  renderRanking(sto);

  // sources panel — the well-known free public feeds a resolver bot can read (no on-chain registry in the
  // zkVM port: each market simply names its source as free text, resolved back from its digest)
  $("sourcesList").innerHTML = KNOWN_SOURCES.map((k) => '<span class="b dimb" style="margin:0 4px 4px 0;display:inline-block">'
    + esc(SOURCES[k].label) + ' <span class="dim">' + esc(SOURCES[k].site) + "</span></span>").join("");
  gate({ oraclePanel: signedIn });   // creating a market is PERMISSIONLESS — anyone signed in can list one
  if (signedIn) {
    // source is optional: pick a known public source (auto-resolvable) or leave it self-resolved
    // keep the user's choice across re-renders (this runs every poll) and drive the fixture browser from it
    const cur = $("cmSource").value;
    const want = '<option value="">' + esc(window.t("bet.sourceNone", "— none / I'll resolve it —")) + '</option>'
      + KNOWN_SOURCES.map((k) => '<option value="' + esc(k) + '">' + esc(SOURCES[k].label) + " · " + esc(SOURCES[k].site) + "</option>").join("");
    if ($("cmSource").innerHTML !== want) { $("cmSource").innerHTML = want; $("cmSource").value = cur; fillLeagues(); }
  }
  renderActive(sto);
}

// the ranking: the first TOP players, plus my own row when I stand below them
const TOP = 10;
function renderRanking(sto) {
  const all = ranking(sto), at = all.findIndex((r) => r.who === dapp.me);
  const rows = all.slice(0, TOP).map((r, i) => [r, i]);
  if (at >= TOP) rows.push([all[at], at]);
  $("rankList").innerHTML = !rows.length
    ? '<span class="dim">' + window.t("bet.rankEmpty", "The first posted result with a right pick opens the ranking.") + "</span>"
    : rows.map(([r, i]) => '<div class="pos' + (i === at ? " me" : "") + '"><span><b>' + (i + 1) + ".</b> " + esc(disp(r.who))
        + ' <span class="dim">· ' + window.t("bet.rightOf", "{right} of {played} right", { right: r.right, played: r.played }) + "</span></span><b>"
        + window.t("bet.pointsN", "{n} {n|one:point|other:points}", { n: r.points }) + "</b></div>").join("");
}

function renderActive(sto) {
  const shown = activeMarket != null && parseMarket(sto, activeMarket);
  gate({ activeMarket: !!shown });
  if (!shown) return;
  const mk = shown, mine = myPicks(sto).get(mk.id);
  if (mine != null) mk.myPick = mine;
  $("mId").textContent = "#" + mk.id;
  $("mTitle").textContent = mk.title;
  $("mStatus").textContent = statusText(mk);
  $("mPool").textContent = String(mk.total);
  $("mSource").textContent = mk.source ? (mk.source + (mk.ev ? window.t("bet.eventTag", " · event {ev}", { ev: mk.ev }) : "")) : creatorPosts[mk.id] ? disp(mk.creator) : "—";
  loadEventDetails(mk);   // pull kickoff / league / status / score from the source (best-effort)
  shareInvite("market", mk.id, window.t("bet.shareMatch", "Pick the result of {title} on NADO:", { title: mk.title }), 180);

  // outcome picker (clickable while open, until my one pick is made)
  const canPick = mk.status === "open" && mine == null;
  $("mOutcomes").outerHTML = outcomesHTML(mk, { select: canPick, click: canPick }).replace('class="outs"', 'class="outs" id="mOutcomes"');
  $("mOutcomes").querySelectorAll(".out[data-click]").forEach((el) => el.onclick = () => { selOutcome = Number(el.dataset.o); render(); });
  gate({ betBuilder: canPick });
  if (canPick) {
    const confirming = dapp.busy("pick", "market", mk.id), ok = selOutcome != null && dapp.me && !confirming;
    $("btnBet").disabled = !ok;
    $("btnBet").classList.toggle("pulse", !!ok);
    $("btnBet").textContent = confirming ? window.t("bet.btnConfirming", "Pick sent — confirming…")
      : selOutcome != null ? window.t("bet.btnPickOn", "Pick {lab}", { lab: mk.labels[selOutcome] }) : window.t("bet.pickOutcome", "Pick an outcome");
    $("betHint").textContent = !dapp.me ? window.t("bet.signInToPick", "Sign in to pick.")
      : window.t("bet.pickRule", "One pick per match, and it is final. A right pick earns {n} points.", { n: POINTS });
  }
  $("myPositions").innerHTML = mine == null ? ""
    : '<div class="pos"><span>' + window.t("bet.yourPick", "your pick: {lab}", { lab: esc(mk.labels[mine]) }) + "</span><span>"
      + (mk.voided ? '<span class="b dimb">' + window.t("bet.calledOff", "called off") + "</span>"
        : !mk.resolved ? "" : mine === mk.winner ? '<span class="b ok">' + window.t("bet.right", "✓ right · +{n}", { n: POINTS }) + "</span>"
        : '<span class="b dimb">' + window.t("bet.outcomeWon", "{lab} won", { lab: esc(mk.labels[mk.winner]) }) + "</span>") + "</span></div>";

  // resolve/void controls — shown to anyone who may resolve THIS market (its named resolvers, or the
  // admin for a legacy market)
  const canRes = canResolveMkt(sto, mk.id);
  gate({ oracleControls: canRes && (mk.status === "locked" || mk.status === "open") });
  if (canRes && (mk.status === "locked" || mk.status === "open")) {
    const canResolve = mk.status === "locked";
    $("resolveOutcomes").innerHTML = mk.labels.map((lab, i) =>
      '<button class="out" data-o="' + i + '"' + (canResolve ? "" : " disabled") + '><div class="lab">' + window.t("bet.outcomeWon", "{lab} won", { lab: esc(lab) }) + "</div></button>").join("");
    $("resolveOutcomes").querySelectorAll("button[data-o]").forEach((el) => el.onclick = () => resolveMarket(mk.id, Number(el.dataset.o), mk.labels[el.dataset.o]));
    $("btnVoid").onclick = () => voidMarket(mk.id);
  }
}

// ---- boot ----------------------------------------------------------------------------------------
function wireUI() {
  wireWallet(dapp);
  stickyInputs(dapp, ["cmTitle", "cmLabels", "cmEvent", "cmCloseMin", "cmVoidHrs"]);
  // the fixture browser: source picks the competition list, Browse pulls what's actually coming up
  $("cmSource").onchange = () => { fillLeagues(); $("fixList").innerHTML = ""; };
  $("btnBrowse").onclick = () => loadFixtures().catch(() => {});
  $("cmLeague").onchange = () => loadFixtures().catch(() => {});
  $("btnBet").onclick = placePick;
  $("btnCreate").onclick = createMarket;
  $("btnShare").onclick = () => share(base() + "/?market=" + activeMarket, window.t("bet.shareMatch", "Pick the result of {title} on NADO:", { title: (lastSto && parseMarket(lastSto, activeMarket) || {}).title || "#" + activeMarket }), $("btnShare"));
  // ONE delegated handler for the whole (capped) list — a card click selects, "Show more" grows the slice.
  // Delegation means we don't (re)bind a listener per card, so cost stays flat as the board grows.
  $("marketsList").addEventListener("click", (e) => {
    if (e.target.closest("#mktMore")) { shownN += PAGE_SIZE; render(); return; }
    const card = e.target.closest(".mkt");
    if (card) selectMarket(card.dataset.m);
  });
  // search + filter reset the slice and re-render off the last-known storage (no chain round-trip)
  const relist = () => { shownN = PAGE_SIZE; if (lastSto) render(); };
  $("mktSearch").addEventListener("input", (e) => { searchQ = e.target.value; relist(); });
  $("mktFilter").addEventListener("change", (e) => { mktFilter = e.target.value; relist(); });
}
dapp.doneLabels(DONE);
dapp.onReturn((pend, ok, err) => {
  if (pend && pend.market != null) activeMarket = pend.market;
  dapp.showReturn(pend, ok, err, CONFIRMING);   // SDK sets #status + tracks the optimistic phase
});
async function boot() {
  try { await dapp.init(); } catch (e) { alertBar(window.t("bet.cryptoFail", "Crypto bundle failed to load — reload.")); return; }
  wireUI(); loadQR();
  const q = new URLSearchParams(location.search).get("market");
  if (q && activeMarket == null) activeMarket = parseInt(q, 10);
  render(); refreshAll();
  setInterval(refreshAll, 4000);
}
boot();

/* NADO forum SPA (doc/forum.md). Vanilla ES module. Wallet-native login via the interface SSO handoff.
 * All user-supplied content is HTML-escaped before any formatting is applied — the node's verifier is the
 * only trust boundary for identity; the client never renders raw markup. */

const app = document.getElementById("app");
const who = document.getElementById("who");
let ME = null;                     // {address, alias, balance, role, can_post} or null
let INTERFACE = "https://get.nadochain.com";   // wallet/explorer origin (server-provided via /api/me)
let TREASURY = null;               // cached /treasury_status

// ---- helpers -------------------------------------------------------------------------------------
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a) => (a && a.length > 16) ? a.slice(0, 10) + "…" + a.slice(-4) : (a || "");
// raw units -> "NADO" string (DENOM 1e10). BigInt end-to-end — balances arrive as strings. `dp` caps decimals.
const DENOM = 10n ** 10n;
function fmtNado(raw, dp) {
  let v; try { v = BigInt(raw || 0); } catch (e) { return "?"; }
  let frac = (v % DENOM).toString().padStart(10, "0");
  if (dp != null) frac = frac.slice(0, dp);
  frac = frac.replace(/0+$/, "");
  return (v / DENOM).toString() + (frac ? "." + frac : "");
}
// display name for an author: on-chain alias when the view's authors map has one, else the short address
const uname = (a, authors) => {
  const m = authors && authors[a];
  return m && m.alias ? "@" + m.alias : short(a);
};
// clickable author -> in-forum profile (#/u/<addr>), which links onward to the explorer
const userLink = (a, authors) => {
  const m = authors && authors[a];
  return '<a class="addr ulink" href="#/u/' + esc(a) + '">' + esc(uname(a, authors)) + "</a>" +
    (m && m.role === "mod" ? ' <span class="pill mod">' + tr("mod") + '</span>' : "");
};
// ---- the reader's language ------------------------------------------------------------------------
// tr(English text, {values}): the English text IS the key, so a missing translation shows English, never a code. The other
// sixteen languages are /static/lang/<code>.json, and only the reader's own is fetched. INVARIANT: every tr() in this file,
// every refusal in server.py and every first board is in all sixteen (tests/test_the_forum_speaks_every_language.py).
// Never build a text out of tr() pieces: word order differs. {n|one:reply|other:replies} picks the language's plural form.
const LANGS = { en: "English", cs: "Čeština", es: "Español", pt: "Português", fr: "Français", de: "Deutsch", it: "Italiano", ru: "Русский",
  zh: "中文", ja: "日本語", ko: "한국어", ar: "العربية", hi: "हिन्दी", tr: "Türkçe", id: "Indonesia", vi: "Tiếng Việt", pl: "Polski" };
let LANG = "en", WORDS = {};
function tr(en, v) {
  return (WORDS[en] || en).replace(/\{(\w+)\|([^{}]*)\}/g, (m, k, forms) => {
    const f = Object.fromEntries(forms.split("|").map((x) => [x.slice(0, x.indexOf(":")), x.slice(x.indexOf(":") + 1)]));
    const form = f[new Intl.PluralRules(LANG).select(Number(v[k]))];
    return form == null ? f.other : form;
  }).replace(/\{(\w+)\}/g, (m, k) => v && v[k] != null ? v[k] : m);
}
async function speak(code) {                // a language that cannot be fetched leaves the page in English
  let words = {};
  if (code !== "en") try { words = await (await fetch("/static/lang/" + code + ".json", { cache: "no-cache" })).json(); } catch (e) { code = "en"; }
  LANG = code; WORDS = words;
  document.documentElement.lang = code; document.documentElement.dir = code === "ar" ? "rtl" : "ltr";
  document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = tr(el.dataset.t); });
}
function wanted() {                         // chosen here before, else the first of the browser's own languages we speak
  for (const l of [load("forumLang"), ...(navigator.languages || [])]) { const c = String(l || "").slice(0, 2).toLowerCase(); if (Object.hasOwn(LANGS, c)) return c; }
  return "en";
}
function langPicker() {
  const el = document.getElementById("lang");
  if (!el) return;
  el.innerHTML = Object.entries(LANGS).map(([c, name]) => '<option value="' + c + '"' + (c === LANG ? " selected" : "") + ">" + name + "</option>").join("");
  el.onchange = async () => { store("forumLang", el.value); await speak(el.value); el.value = LANG; renderWho(); route(); };
}
const replies = (n) => tr("{n} {n|one:reply|other:replies}", { n });
const topics = (n) => tr("{n} {n|one:topic|other:topics}", { n });
const posts = (n) => tr("{n} {n|one:post|other:posts}", { n });
const when = (ts) => new Date((ts || 0) * 1000).toLocaleDateString(LANG === "en" ? "en-US" : LANG, { year: "numeric", month: "short", day: "numeric" });
const ago = (ts) => {                       // recent things by their age, older ones by their date
  const s = Math.max(0, Math.floor(Date.now() / 1000) - (ts || 0)), back = new Intl.RelativeTimeFormat(LANG, { style: "short" });
  if (s < 60) return tr("just now");
  if (s < 3600) return back.format(-Math.floor(s / 60), "minute");
  if (s < 86400) return back.format(-Math.floor(s / 3600), "hour");
  if (s < 30 * 86400) return back.format(-Math.floor(s / 86400), "day");
  return when(ts);
};
const time = (ts) => '<time title="' + esc(new Date((ts || 0) * 1000).toLocaleString(LANG === "en" ? "en-US" : LANG)) + '">' + ago(ts) + "</time>";

// Every address has its own engraved rosette, drawn from the address itself: people are told apart at a glance, nothing
// is uploaded and nothing is asked of another site. SVG attributes only: the page's CSP allows no inline style.
const FACES = {};
function face(addr, cls) {
  if (!FACES[addr]) {
    let h = 2166136261;
    for (const c of String(addr)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    const pick = (n) => { h = Math.imul(h ^ (h >>> 13), 1540483477) >>> 0; return (h >>> 8) % n; };
    const hue = pick(360), k = 5 + pick(6), turns = 2 + pick(2), deep = 5 + pick(5);
    const ring = (r, d, off) => {
      let path = "";
      for (let i = 0; i <= 90; i++) {
        const a = i / 90 * 2 * Math.PI, q = r + d * Math.cos(k * a + off);
        path += (i ? "L" : "M") + (20 + q * Math.cos(a)).toFixed(1) + " " + (20 + q * Math.sin(a)).toFixed(1);
      }
      return path + "Z";
    };
    let rings = "";
    for (let i = 0; i < turns * 2; i++) rings += ring(11, deep / 1.6, i * Math.PI / turns);
    FACES[addr] = '<rect width="40" height="40" rx="20" fill="hsl(' + hue + ' 45% 15%)"/><path d="' + rings +
      '" fill="none" stroke="hsl(' + hue + ' 70% 66%)" stroke-width="1"/><circle cx="20" cy="20" r="2.6" fill="hsl(' + hue + ' 75% 72%)"/>';
  }
  return '<svg class="face ' + (cls || "") + '" viewBox="0 0 40 40" aria-hidden="true">' + FACES[addr] + "</svg>";
}

// one line drawing per board; a board the mods add later gets the speech bubble
const ICONS = {
  announcements: "M4 10v4h3l8 4V6l-8 4H4M18 9a4 4 0 0 1 0 6M8 14l1 5h2",
  governance: "M12 4v16M7 20h10M5 7h14M5 7l-2.5 6h5L5 7M19 7l-2.5 6h5L19 7",
  proposals: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.5.4.5 1.1.5 1.6h6c0-.5 0-1.2.5-1.6A6 6 0 0 0 12 3",
  mining: "M4 5h16v5H4zM4 14h16v5H4zM7 7.5h2M7 16.5h2",
  dev: "M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14",
  general: "M4 5h16v11H11l-5 4v-4H4z",
};
const icon = (slug) => '<svg class="bicon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + (ICONS[slug] || ICONS.general) + '"/></svg>';

// minimal, SAFE markdown: applied to ALREADY-ESCAPED text, so no tag can be injected. INVARIANT: esc() runs first, on the
// whole text; everything below only wraps pieces of its output in tags written here.
function inline(t) {
  t = t.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  return t.replace(/(^|[\s(])(https?:\/\/[^\s<>"']+)/g, (m, p, url) =>
    p + '<a href="' + url + '" rel="noopener nofollow" target="_blank">' + url + "</a>");
}
function lines(t) {                       // "> " lines are a quote, "- " lines a list; every other line stays as typed
  const out = [], rows = t.split("\n");
  for (let i = 0; i < rows.length;) {
    const mark = rows[i].startsWith("&gt; ") ? "&gt; " : rows[i].startsWith("- ") ? "- " : null;
    let j = i + 1;
    while (j < rows.length && (mark ? rows[j].startsWith(mark) : !/^(&gt; |- )/.test(rows[j]))) j++;
    const part = rows.slice(i, j);
    if (!mark) {                          // a quote or a list has its own margin: the empty lines beside it would double the gap
      while (i && part[0] === "") part.shift();
      while (j < rows.length && part[part.length - 1] === "") part.pop();
    }
    if (!mark) out.push(inline(part.join("\n")));
    else {
      const bare = part.map((r) => r.slice(mark.length));
      out.push(mark === "- " ? "<ul>" + bare.map((r) => "<li>" + inline(r) + "</li>").join("") + "</ul>"
        : "<blockquote>" + inline(bare.join("\n")) + "</blockquote>");
    }
    i = j;
  }
  return out.join("");
}
function fmt(bodyRaw) {
  return esc(bodyRaw).split(/```(?:\w*\n)?/).map((part, i, all) =>
    i % 2 && i < all.length - 1 ? "<pre>" + part.replace(/\n$/, "") + "</pre>" : (i % 2 ? "```" : "") + lines(part)).join("");
}
// a post's words without its marks: the line under a topic's title
const plain = (md) => esc(String(md || "").replace(/```|\*\*|`|^> .*$|^- /gm, "").replace(/\s+/g, " ").trim());
async function getJSON(url) { const r = await fetch(url, { credentials: "same-origin" }); return r.json(); }
async function postJSON(url, body) {
  const r = await fetch(url, { method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}
// one mod action -> refresh the current view; failures surface as an alert (mod-only path).
async function modAction(payload, confirmMsg) {
  if (confirmMsg && !confirm(confirmMsg)) return;
  const res = await postJSON("/api/mod", payload);
  if (!res.ok) alert(tr(res.error || "It did not go through."));
  route();
}
// wire every element carrying data-mod='{"action":...}' (+ optional data-confirm) to modAction.
function bindModButtons() {
  app.querySelectorAll("[data-mod]").forEach((el) => {
    el.onclick = () => modAction(JSON.parse(el.dataset.mod), el.dataset.confirm || null);
  });
  app.querySelectorAll("[data-edit]").forEach((el) => {   // Edit buttons, same delegation as mod buttons
    el.onclick = () => startEdit(+el.dataset.edit);
  });
}
const modBtn = (payload, label, confirmMsg) =>
  '<button class="btn ghost sm" data-mod="' + esc(JSON.stringify(payload)) + '"' +
  (confirmMsg ? ' data-confirm="' + esc(confirmMsg) + '"' : "") + ">" + esc(label) + "</button>";

// ---- header (who am I) ---------------------------------------------------------------------------
function renderWho() {
  who.textContent = "";
  if (ME) {
    const badge = ME.role === "mod" ? ' <span class="pill mod">' + tr("mod") + '</span>' : "";
    const gate = ME.can_post ? "" : ' <span class="pill">' + tr("read-only: register to post") + '</span>';
    const bal = ME.balance != null ? ' <span class="pill bal">' + esc(fmtNado(ME.balance, 2)) + " NADO</span>" : "";
    const name = ME.alias ? "@" + ME.alias : short(ME.address);
    who.innerHTML = face(ME.address) + '<a class="addr ulink" href="#/u/' + esc(ME.address) + '">' + esc(name) + "</a>" + badge + bal + gate +
      ' <button class="btn ghost sm" id="logout">' + tr("Sign out") + '</button>';
    document.getElementById("logout").onclick = async () => { await postJSON("/api/logout", {}); ME = null; renderWho(); route(); };
  } else {
    who.innerHTML = '<button class="btn primary sm" id="login">' + tr("Sign in with NADO wallet") + '</button>';
    document.getElementById("login").onclick = signIn;
  }
}

// ---- a draft brought by a link ------------------------------------------------------------------
// The MCP's nado_propose hands a person #/b/proposals?title=…&body=… (the operator, 2026-12-15: proposals go to our forum).
// The text rides in the FRAGMENT, which no server sees or logs, and is kept in this browser until it is posted: signing in
// leaves for the wallet and comes back to "/", so the draft and the page it was on must outlive that round trip.
const DRAFT_KEY = "forumDraft", RETURN_KEY = "forumReturn", DRAFT_TTL = 7 * 86400e3;
function store(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function load(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
function draftFor(slug) {
  const d = load(DRAFT_KEY);
  return d && d.board === slug && Date.now() - (d.at || 0) < DRAFT_TTL ? d : null;
}

// sign-in comes back to "/": remember the page, so a person returns to the draft they were posting
function bindSignIn() { for (const id of ["draftLogin", "askLogin"]) { const el = document.getElementById(id); if (el) el.onclick = signIn; } }
function signIn() { store(RETURN_KEY, { hash: location.hash, at: Date.now() }); location.href = "/api/sso_start"; }

// ---- writing ---------------------------------------------------------------------------------------
// The same box for a topic, a reply and an edit: buttons that put in the marks fmt() reads, and a preview drawn by fmt()
// itself, so what is shown is what will be posted.
const TOOLS = [["bold", "<b>B</b>", "Bold"], ["code", "&lt;/&gt;", "Code"], ["quote", "&ldquo;&rdquo;", "Quote"], ["list", "&bull;&bull;&bull;", "List"], ["link", "Link", "Link"]];
const writer = (id, placeholder, text) => '<div class="writer"><div class="tools">' +
  TOOLS.map(([k, face_, name]) => '<button type="button" class="tool" data-tool="' + k + '" data-for="' + id + '" title="' + tr(name) + '" aria-label="' + tr(name) + '">' + face_ + "</button>").join("") +
  '<button type="button" class="tool see" data-see="' + id + '">' + tr("Preview") + '</button></div>' +
  '<textarea id="' + id + '" placeholder="' + esc(placeholder) + '">' + esc(text || "") + '</textarea><div class="body preview" id="' + id + 'See" hidden></div></div>';
function mark(ta, kind) {
  const a = ta.selectionStart, b = ta.selectionEnd, sel = ta.value.slice(a, b);
  const each = (m) => (sel || "").split("\n").map((l) => m + l).join("\n");
  const lead = a && ta.value[a - 1] !== "\n" ? "\n" : "";
  const put = kind === "bold" ? "**" + (sel || "bold") + "**"
    : kind === "code" ? (sel.includes("\n") ? "```\n" + sel + "\n```" : "`" + (sel || "code") + "`")
    : kind === "quote" ? lead + each("> ") : kind === "list" ? lead + each("- ") : sel || "https://";
  ta.setRangeText(put, a, b, "end"); ta.focus();
}
function bindWriters() {
  app.querySelectorAll("[data-tool]").forEach((el) => { el.onclick = () => mark(document.getElementById(el.dataset.for), el.dataset.tool); });
  app.querySelectorAll("[data-see]").forEach((el) => {
    el.onclick = () => {
      const ta = document.getElementById(el.dataset.see), see = document.getElementById(el.dataset.see + "See");
      see.hidden = !see.hidden; ta.hidden = !see.hidden;
      el.textContent = see.hidden ? tr("Preview") : tr("Write");
      if (!see.hidden) see.innerHTML = ta.value.trim() ? fmt(ta.value) : '<span class="faint">' + tr("Nothing written yet.") + '</span>';
    };
  });
}

// ---- views ---------------------------------------------------------------------------------------
// INVARIANT: a view asks the server, then paints only while it is still the page the person is on. Without it, a slow
// answer to the page before replaces the page they went to.
let TURN = 0;
const pills = (t) => (t.deleted ? ' <span class="pill del">' + tr("deleted") + '</span>' : "") +
  (t.pinned ? ' <span class="pill">' + tr("pinned") + '</span>' : "") + (t.locked ? ' <span class="pill">' + tr("locked") + '</span>' : "") +
  (t.pid ? ' <span class="pill pid">' + tr("proposal") + '</span>' : "") +
  (t.reward && t.reward !== "0" ? ' <span class="pill reward">' + tr("asks {amount}", { amount: esc(nadoText(t.reward)) }) + "</span>" : "");
const topicList = (threads, authors, { board, empty }) => '<div class="card topics">' + (threads.length ? threads.map((t) =>
  '<div class="topic">' + face(t.author) +
  '<div class="what"><a class="title" href="#/t/' + t.id + '">' + esc(t.title) + "</a>" + pills(t) +
  (t.excerpt ? '<p class="excerpt">' + plain(t.excerpt) + "</p>" : "") +
  '<div class="meta">' + (board && t.board_title ? '<a class="tag" href="#/b/' + esc(t.board) + '">' + esc(tr(t.board_title)) + "</a>" : "") +
  "<span>" + userLink(t.author, authors) + "</span><span>" +
  (t.replies && t.last_author ? tr("last reply by {name}", { name: userLink(t.last_author, authors) }) + " " : "") + time(t.bumped_at) + "</span></div></div>" +
  '<a class="replies" href="#/t/' + t.id + '">' + replies(t.replies).replace(String(t.replies), "<b>$&</b>") + "</a></div>").join("")
  : '<div class="empty">' + empty + "</div>") + "</div>";
const boardNav = (boards, here) => '<nav class="card boards" aria-label="' + tr("Boards") + '"><h2>' + tr("Boards") + '</h2>' + (boards || []).map((b) =>
  '<a class="board" href="#/b/' + esc(b.slug) + '"' + (b.slug === here ? ' aria-current="page"' : "") + ">" + icon(b.slug) +
  "<span><b>" + esc(tr(b.title)) + "</b><small>" + esc(tr(b.description || "")) + "</small></span><i>" + b.threads + "</i></a>").join("") + "</nav>";

async function viewHome(turn, q) {
  const [d, b] = await Promise.all([getJSON("/api/latest" + (q ? "?q=" + encodeURIComponent(q) : "")), getJSON("/api/boards")]);
  if (turn !== TURN) return;
  if (!d.ok || !b.ok) return app.innerHTML = '<div class="err">' + esc(tr(d.error || b.error || "The forum could not be loaded. Try again in a moment.")) + "</div>";
  app.innerHTML = '<div class="top"><div><h1>' + (q ? tr("Search") : tr("What people are talking about")) + "</h1><p>" +
    (q ? tr("{topics} with “{q}”", { topics: topics(d.threads.length), q: esc(q) }) : tr("Questions, ideas and decisions about NADO. Your wallet is your account.")) +
    '</p></div><a class="btn primary" href="#/new">' + tr("New topic") + '</a></div>' +
    '<div class="cols"><section><form id="find" class="find" role="search"><input id="findQ" type="search" maxlength="80" placeholder="' + tr("Search topics and posts") + '" aria-label="' + tr("Search topics and posts") + '" value="' + esc(q || "") + '"></form>' +
    topicList(d.threads, d.authors || {}, { board: true, empty: q ? tr("Nothing found.") + ' <a href="#/">' + tr("See every topic") + "</a>" : tr("No topics yet.") + ' <a href="#/new">' + tr("Start the first one") + "</a>" }) +
    "</section>" + boardNav(b.boards) + "</div>";
  const f = document.getElementById("find");
  if (f) f.onsubmit = (e) => { e.preventDefault(); const v = document.getElementById("findQ").value.trim(); location.hash = v ? "#/s/" + encodeURIComponent(v) : "#/"; };
}

async function viewNew(turn) {                 // which board does it belong to? each opens with its form ready
  const b = await getJSON("/api/boards");
  if (turn !== TURN) return;
  app.innerHTML = '<div class="crumb"><a href="#/">' + tr("Forum") + '</a> › ' + tr("New topic") + '</div><h1>' + tr("Where does it belong?") + '</h1><div class="pickboard">' +
    (b.boards || []).filter((x) => x.post_min_role !== "mod" || (ME && ME.role === "mod")).map((x) =>
      '<a class="card board" href="#/b/' + esc(x.slug) + '/new">' + icon(x.slug) + "<span><b>" + esc(tr(x.title)) + "</b><small>" + esc(tr(x.description || "")) + "</small></span></a>").join("") + "</div>";
}

async function viewBoard(turn, slug, open) {
  const [d, b] = await Promise.all([getJSON("/api/threads?board=" + encodeURIComponent(slug)), getJSON("/api/boards")]);
  if (turn !== TURN) return;
  if (!d.ok) return app.innerHTML = '<div class="err">' + esc(tr(d.error || "no such board")) + "</div>";
  let html = '<div class="crumb"><a href="#/">' + tr("Forum") + '</a> › ' + esc(tr(d.board.title)) + '</div><div class="top"><div><h1>' + icon(slug) + esc(tr(d.board.title)) + "</h1><p>" +
    esc(tr(d.board.description || "")) + '</p></div></div><div class="cols"><section>';
  // compose
  const draft = draftFor(slug);
  // the Proposals board takes a proposal, not a chat line (forum/proposal_rules.py, enforced by the server): say what
  // it needs and start the form from its skeleton, so the person fills sections in rather than guessing them
  const rules = slug === "proposals" ? await getJSON("/api/proposal_rules").catch(() => null) : null;
  if (turn !== TURN) return;
  const need = rules && rules.ok ? '<div class="note">' + tr("A proposal needs a title of {min} to {max} characters and these lines in the text:", { min: rules.title.min, max: rules.title.max }) + "<ul><li>" +
    tr("{line}: the part of NADO it is about", { line: "<b>Area</b>" }) + "</li><li>" +
    tr("{line}: the NADO you ask from the treasury if it is built. 0 asks nothing. The bonded stakers vote to pay it.", { line: "<b>Reward</b>" }) + "</li>" +
    rules.sections.map((x) => "<li>" + (x.required ? tr("{line}: at least {n} characters", { line: "<b>" + esc(x.name) + "</b>", n: x.min }) : tr("{line}: only if you like", { line: "<b>" + esc(x.name) + "</b>" })) + "</li>").join("") + "</ul></div>" : "";
  if (ME && ME.can_post && (d.board.post_min_role !== "mod" || ME.role === "mod")) {
    html += '<details class="card composer"' + (open || draft ? " open" : "") + '><summary class="btn primary">' + tr("New topic") + '</summary>' + need +
      (draft ? '<div class="note">' + tr("Your draft is filled in below. Read it over, then post it.") + '</div>' : "") +
      '<input id="ntTitle" maxlength="200" placeholder="' + tr("Title") + '" value="' + esc(draft ? draft.title : "") + '">' +
      writer("ntBody", tr("Write your post…"), draft ? draft.body : rules && rules.ok ? rules.skeleton : "") +
      '<div class="row mt"><input id="ntPid" placeholder="' + tr("Treasury proposal id (optional)") + '" class="grow">' +
      '<button class="btn primary" id="ntPost">' + tr("Post topic") + '</button></div><div class="err" id="ntErr"></div></details>';
  } else if (!ME) {
    html += draft
      ? '<div class="card draft"><h2>' + esc(draft.title) + '</h2><div class="body">' + fmt(draft.body) + '</div></div>' +
        '<div class="note">' + tr("Your draft is kept in this browser. Sign in to post it.") + ' <button class="btn primary sm" id="draftLogin">' + tr("Sign in with NADO wallet") + '</button></div>'
      : '<div class="note ask"><button class="btn' + (open ? " primary" : "") + ' sm" id="askLogin">' + tr("Sign in with NADO wallet") + '</button> ' + tr("Sign in to start a topic. It proves the address is yours and can move no funds.") + '</div>';
  } else if (!ME.can_post) {
    html += '<div class="note">' + tr("Posting needs a registered NADO address. Register once in the wallet, then reload.") + '' +
      (draft ? " " + tr("Your draft is kept in this browser until then.") : "") + '</div>';
  }
  html += topicList(d.threads, d.authors || {}, { empty: tr("No topics yet.") }) + "</section>" + boardNav(b.boards, slug) + "</div>";
  app.innerHTML = html;
  bindWriters(); bindSignIn();
  const btn = document.getElementById("ntPost");
  if (btn) btn.onclick = async () => {
    btn.disabled = true;
    const res = await postJSON("/api/thread", { board: slug,
      title: document.getElementById("ntTitle").value, body: document.getElementById("ntBody").value,
      pid: document.getElementById("ntPid").value });
    if (res.ok) { if (draftFor(slug)) store(DRAFT_KEY, null); location.hash = "#/t/" + res.thread_id; }
    else {           // a refused proposal names each thing it lacks; show them one per line
      document.getElementById("ntErr").innerHTML = (res.problems || [tr(res.error || "It did not go through.")]).map(esc).join("<br>");
      btn.disabled = false;
    }
  };
}

async function viewThread(turn, id, post) {
  const d = await getJSON("/api/thread?id=" + encodeURIComponent(id));
  if (turn !== TURN) return;
  if (!d.ok) return app.innerHTML = '<div class="err">' + esc(tr(d.error || "no such thread")) + "</div>";
  const isMod = ME && ME.role === "mod";
  let html = '<div class="crumb"><a href="#/">' + tr("Forum") + '</a> › <a href="#/b/' + esc(d.board.slug) + '">' + esc(tr(d.board.title)) +
    "</a></div><h1 class=\"tt\">" + esc(d.thread.title) +
    (d.thread.deleted ? ' <span class="pill del">' + tr("deleted") + '</span>' : "") +
    (d.thread.locked ? ' <span class="pill">' + tr("locked") + '</span>' : "") + '</h1><div class="meta about">' +
    replies(Math.max(0, d.posts.filter((p) => !p.deleted).length - 1)) + " · " + tr("started {when}", { when: time(d.thread.created_at) }) + "</div>";
  if (isMod) {
    const t = d.thread;
    html += '<div class="modbar">' +
      modBtn({ action: t.locked ? "unlock" : "lock", thread_id: t.id }, t.locked ? tr("Unlock") : tr("Lock")) +
      modBtn({ action: t.pinned ? "unpin" : "pin", thread_id: t.id }, t.pinned ? tr("Unpin") : tr("Pin")) +
      (t.deleted
        ? modBtn({ action: "restore_thread", thread_id: t.id }, tr("Restore topic"))
        : modBtn({ action: "delete_thread", thread_id: t.id }, tr("Delete topic"), tr("Delete this whole topic? You can restore it later."))) +
      '<button class="btn ghost sm" id="modMove">' + tr("Move…") + '</button>' +
      "</div>";
  }
  if (d.thread.reward != null) html += rewardCard(d.thread, d.authors);
  if (d.thread.pid) html += '<div class="card" id="pidBox"><span class="pill pid">' + tr("treasury proposal") + '</span> ' +
    '<span class="addr">' + esc(d.thread.pid.slice(0, 18)) + '…</span><div class="tally" id="tally">' + tr("Loading…") + '</div></div>';
  const mayReply = ME && ME.can_post && !d.thread.locked;
  html += d.posts.map((p, n) => {
    (window.__MD || (window.__MD = {}))[p.id] = p.body_md;   // raw markdown source for the inline editor
    let mod = "";
    if (isMod) {
      mod = '<span class="pmod">' +
        (p.deleted
          ? modBtn({ action: "restore_post", post_id: p.id }, tr("Restore"))
          : modBtn({ action: "delete_post", post_id: p.id }, tr("Delete"), tr("Delete this post? You can restore it later."))) +
        (ME.address !== p.author
          ? modBtn({ action: "ban_user", address: p.author }, tr("Ban author"),
                   tr("Ban {name} from posting and sign them out?", { name: short(p.author) })) +
            modBtn({ action: "unban_user", address: p.author }, tr("Unban"))
          : "") +
        "</span>";
    }
    // your own posts (and, for convenience, a mod on any) get an Edit button — SAME style + wiring as the
    // mod buttons (btn ghost sm + data-edit bound in bindModButtons), so it matches Delete.
    const editBtn = (!p.deleted && ME && (ME.address === p.author || isMod))
      ? ' <button class="btn ghost sm" data-edit="' + p.id + '">' + tr("Edit") + '</button>' : "";
    const editedTag = p.edited_at ? ' <span class="pill">' + tr("edited {when}", { when: ago(p.edited_at) }) + "</span>" : "";
    const quoteBtn = mayReply && !p.deleted ? '<button class="btn ghost sm" data-quote="' + p.id + '">' + tr("Quote") + '</button>' : "";
    return '<article class="post' + (p.deleted ? " deleted" : "") + (String(p.id) === post ? " here" : "") + '" id="post-' + p.id + '">' + face(p.author, "big") +
      '<div class="said"><div class="phead">' + userLink(p.author, d.authors) + (p.author === d.thread.author && n ? '<span class="pill">' + tr("author") + "</span>" : "") +
      (p.deleted ? '<span class="pill del">' + tr("deleted") + '</span>' : "") + "<span>" + time(p.created_at) + "</span>" + editedTag +
      '<a class="nr" href="#/t/' + d.thread.id + "/" + p.id + '" title="' + tr("Link to this post") + '">#' + (n + 1) + '</a></div><div class="body" id="body-' + p.id + '">' +
      fmt(p.body_md) + '</div><div class="acts">' + quoteBtn + editBtn + mod + "</div></div></article>";
  }).join("");
  if (ME && ME.can_post && !d.thread.locked) {
    html += '<div class="card"><h2>' + tr("Reply") + '</h2>' + writer("rBody", tr("Write a reply…")) +
      '<div class="row mt"><button class="btn primary" id="rPost">' + tr("Reply") + '</button></div><div class="err" id="rErr"></div></div>';
  } else if (d.thread.locked) {
    html += '<div class="note locked">' + tr("This topic is locked.") + '</div>';
  } else if (!ME) {
    html += '<div class="note ask"><button class="btn primary sm" id="askLogin">' + tr("Sign in with NADO wallet") + '</button> ' + tr("Sign in to reply.") + '</div>';
  } else html += '<div class="note">' + tr("Posting needs a registered NADO address. Register once in the wallet, then reload.") + '</div>';
  app.innerHTML = html;
  bindModButtons(); bindWriters(); bindSignIn();
  app.querySelectorAll("[data-quote]").forEach((el) => {
    el.onclick = () => {
      const p = d.posts.find((x) => x.id === +el.dataset.quote), ta = document.getElementById("rBody");
      const said = p.body_md.split("\n").filter((l) => !l.startsWith("> ")).join("\n").trim();
      ta.value += (ta.value.trim() ? "\n\n" : "") + "**" + uname(p.author, d.authors) + "**\n" + said.split("\n").map((l) => "> " + l).join("\n") + "\n\n";
      ta.focus(); ta.scrollIntoView({ block: "center" });
    };
  });
  const at = post && document.getElementById("post-" + post);
  if (at) at.scrollIntoView({ block: "center" });
  const mv = document.getElementById("modMove");
  if (mv) mv.onclick = async () => {
    const bl = await getJSON("/api/boards");
    const slugs = (bl.boards || []).map((b) => b.slug).join(", ");
    const slug = prompt(tr("Move the topic to which board? ({boards})", { boards: slugs }));
    if (slug) modAction({ action: "move_thread", thread_id: d.thread.id, board: slug.trim() });
  };
  if (d.thread.pid) renderTally(d.thread.pid);
  if (d.thread.reward && d.thread.reward !== "0") renderRewardSpend(d.thread);
  const rb = document.getElementById("rPost");
  if (rb) rb.onclick = async () => {
    rb.disabled = true;
    const res = await postJSON("/api/reply", { thread_id: id, body: document.getElementById("rBody").value });
    if (res.ok) route();
    else { document.getElementById("rErr").textContent = tr(res.error || "It did not go through."); rb.disabled = false; }
  };
}

// ---- inline post editing (same button + event-delegation pattern as the mod buttons) -------------
function startEdit(id) {
  const body = document.getElementById("body-" + id);
  if (!body || document.getElementById("edit-" + id)) return;
  const md = (window.__MD || {})[id] || "";
  body.dataset.prev = body.innerHTML;                       // stash the rendered body to restore on cancel
  const ta = document.createElement("textarea");
  ta.id = "edit-" + id; ta.value = md; ta.style.cssText = "width:100%;min-height:120px";
  const row = document.createElement("div");
  row.className = "row"; row.style.marginTop = "8px";
  const save = document.createElement("button"); save.className = "btn ghost sm"; save.textContent = tr("Save");
  const cancel = document.createElement("button"); cancel.className = "btn ghost sm"; cancel.textContent = tr("Cancel");
  const err = document.createElement("span"); err.className = "err"; err.id = "editerr-" + id;
  save.onclick = () => saveEdit(id);
  cancel.onclick = () => cancelEdit(id);
  row.append(save, cancel, err);
  body.innerHTML = "";
  body.append(ta, row); ta.focus();
}

function cancelEdit(id) {
  const body = document.getElementById("body-" + id);
  if (body && body.dataset.prev !== undefined) { body.innerHTML = body.dataset.prev; delete body.dataset.prev; }
}

async function saveEdit(id) {
  const ta = document.getElementById("edit-" + id);
  const errEl = document.getElementById("editerr-" + id);
  if (!ta) return;
  const body = (ta.value || "").trim();
  if (!body) { if (errEl) errEl.textContent = tr("empty body"); return; }
  const r = await postJSON("/api/edit_post", { post_id: id, body });
  if (r.ok) route();                                        // re-render the thread (shows the "edited" tag)
  else if (errEl) errEl.textContent = tr(r.error || "It did not go through.");
}

// ---- a proposal's reward -------------------------------------------------------------------------
// The author asks a reward in NADO (forum/proposal_rules.py, the "**Reward:**" line); the treasury pays it only if the
// bonded stakers vote that spend (doc/treasury.md). The forum moves nothing: it links the wallet's Quorum form filled in
// with exactly that spend — to the author, the asked amount, a memo naming this thread — and shows the open vote for it.
function nadoText(raw) {                                    // raw units (a string) -> "500 NADO"; BigInt, never a float
  const r = BigInt(raw), w = r / 10000000000n, f = r % 10000000000n;
  return w.toString() + (f ? "." + f.toString().padStart(10, "0").replace(/0+$/, "") : "") + " NADO";
}
function rewardMemo(t) { return "forum proposal: " + location.origin + "/#/t/" + t.id; }
function rewardCard(t, authors) {
  if (t.reward === "0") return '<div class="note">' + tr("This proposal asks no reward.") + '</div>';
  const q = new URLSearchParams({ to: t.author, amount: nadoText(t.reward).replace(/ NADO$/, ""), memo: rewardMemo(t) });
  return '<div class="card" id="rewardBox"><span class="pill reward">' + tr("reward") + "</span> " + tr("The author asks {amount} from the treasury, paid to {name} if the bonded stakers approve it.",
    { amount: "<b>" + esc(nadoText(t.reward)) + "</b>", name: esc(uname(t.author, authors)) }) +
    '<div class="row mt"><a class="btn primary" id="rewardPropose" target="_blank" rel="noopener" href="' +
    esc(INTERFACE + "/quorum#treasury?" + q.toString()) + '">' + tr("Propose this payout in the wallet") + '</a></div>' +
    '<div class="tally" id="rewardTally"></div></div>';
}
const tally = (p) => tr("Voters: {n}", { n: p.voters }) + " · " + tr(p.status) + " · " + tr("Vote in the wallet, under Quorum.");
async function renderRewardSpend(t) {
  try {
    if (!TREASURY) TREASURY = await getJSON("/api/treasury");
    const el = document.getElementById("rewardTally");
    if (!el) return;
    const want = BigInt(t.reward), memo = rewardMemo(t);
    const open = (TREASURY.proposals || []).filter((p) => p.recipient === t.author && BigInt(p.amount) === want && p.memo === memo);
    const cap = TREASURY.max_spend != null ? BigInt(TREASURY.max_spend) : null;
    el.textContent = open.length
      ? open.map((p) => tr("Treasury vote: {have} of the {need} shares needed", { have: p.approving_shares, need: TREASURY.quorum_shares }) + " · " + tally(p)).join(" | ")
      : cap != null && want > cap
      ? tr("The treasury pays at most {amount} in one proposal today, so this reward needs to be split.", { amount: nadoText(String(cap)) })
      : tr("No treasury vote for it yet. Anyone can propose it with the button.");
  } catch (e) { /* non-fatal: the card still shows the ask and the button */ }
}

async function renderTally(pid) {
  try {
    if (!TREASURY) TREASURY = await getJSON("/api/treasury");
    const p = (TREASURY.proposals || []).find((x) => x.pid === pid);
    const el = document.getElementById("tally");
    if (!el) return;
    if (!p) { el.textContent = tr("This proposal is not open now: it was paid, it expired, or it has not arrived yet."); return; }
    el.textContent = tr("Shares in favour: {n}", { n: p.approving_shares }) + " · " + tally(p);
  } catch (e) { /* non-fatal */ }
}

// ---- profile -------------------------------------------------------------------------------------
async function viewProfile(turn, addr) {
  const [d, own] = await Promise.all([getJSON("/api/profile?address=" + encodeURIComponent(addr)), getJSON("/api/latest?author=" + encodeURIComponent(addr))]);
  if (turn !== TURN) return;
  if (!d.ok) return app.innerHTML = '<div class="err">' + esc(tr(d.error || "It did not go through.")) + "</div>";
  const p = d.profile;
  if (d.interface) INTERFACE = d.interface;
  const name = p.alias ? "@" + p.alias : short(p.address);
  const exUrl = INTERFACE + "/explore?q=" + encodeURIComponent(p.address);
  let html = '<div class="crumb"><a href="#/">' + tr("Forum") + '</a> › ' + tr("Profile") + '</div>' +
    '<h1 class="pname">' + face(p.address, "big") + esc(name) +
    (p.role === "mod" ? ' <span class="pill mod">' + tr("mod") + '</span>' : "") +
    (p.role === "banned" ? ' <span class="pill del">' + tr("banned") + '</span>' : "") +
    (p.registered ? ' <span class="pill">' + tr("registered") + '</span>' : ' <span class="pill del">' + tr("unregistered") + '</span>') + "</h1>";
  html += '<div class="card profile">' +
    '<div class="prow"><span class="plabel">' + tr("Address") + '</span><span class="addr full">' + esc(p.address) + "</span></div>" +
    (p.aliases && p.aliases.length
      ? '<div class="prow"><span class="plabel">' + tr("On-chain alias") + "</span><span>" +
        p.aliases.map((n) => "@" + esc(n)).join(", ") + "</span></div>"
      : '<div class="prow"><span class="plabel">' + tr("On-chain alias") + '</span><span class="faint">' + tr("none yet: register one in the wallet, under Aliases") + '</span></div>') +
    '<div class="prow"><span class="plabel">' + tr("Balance") + '</span><span class="balnum">' + esc(fmtNado(p.balance)) + " NADO</span></div>" +
    '<div class="prow"><span class="plabel">' + tr("Bonded") + '</span><span class="balnum">' + esc(fmtNado(p.bonded)) + " NADO</span></div>" +
    '<div class="prow"><span class="plabel">' + tr("Forum activity") + '</span><span>' + topics(p.threads) + " · " + posts(p.posts) + "</span></div>" +
    (p.first_seen
      ? '<div class="prow"><span class="plabel">' + tr("Joined") + '</span><span>' + ago(p.first_seen) + " · " + tr("last seen {when}", { when: ago(p.last_seen) }) + "</span></div>"
      : '<div class="prow"><span class="plabel">' + tr("Joined") + '</span><span class="faint">' + tr("has not signed in to the forum yet") + '</span></div>') +
    '<div class="row mt"><a class="btn sm" href="' + esc(exUrl) + '" target="_blank" rel="noopener">' + tr("Open in the explorer") + ' ↗</a></div>' +
    "</div>";
  if (own.ok && own.threads.length) html += "<h2>" + tr("Topics") + "</h2>" + topicList(own.threads, own.authors || {}, { board: true });
  // own profile: pick which owned on-chain alias the forum displays (or force the plain address)
  if (ME && ME.address === p.address) {
    if (p.aliases && p.aliases.length) {
      const opts = ['<option value=""' + (!p.alias_pref ? " selected" : "") + ">" + tr("automatic: the first alias") + "</option>"]
        .concat(p.aliases.map((n) =>
          '<option value="' + esc(n) + '"' + (p.alias_pref === n ? " selected" : "") + ">@" + esc(n) + "</option>"))
        .concat(['<option value="-"' + (p.alias_pref === "-" ? " selected" : "") + ">" + tr("show my address") + "</option>"]);
      html += '<div class="card"><h2>' + tr("Display name") + '</h2>' +
        '<div class="row"><select id="aliasPick">' + opts.join("") + "</select>" +
        '<button class="btn sm" id="aliasSave">' + tr("Save") + '</button></div><div class="err" id="aliasErr"></div></div>';
    } else {
      html += '<div class="card"><h2>' + tr("Display name") + '</h2><div class="note">' + tr("You own no on-chain alias yet. {link} in the wallet, then come back and pick it here.",
        { link: '<a href="' + esc(INTERFACE + "/aliases") + '" target="_blank" rel="noopener">' + tr("Register one") + "</a>" }) + "</div></div>";
    }
  }
  // mod tools live here too — profile is the natural place to manage a user
  if (ME && ME.role === "mod" && ME.address !== p.address && !p.admin) {
    html += '<div class="modbar">' +
      (p.role === "banned"
        ? modBtn({ action: "unban_user", address: p.address }, tr("Unban"))
        : modBtn({ action: "ban_user", address: p.address }, tr("Ban user"),
                 tr("Ban {name} from posting and sign them out?", { name }))) +
      (ME.admin
        ? (p.role === "mod"
            ? modBtn({ action: "remove_mod", address: p.address }, tr("Remove mod"))
            : modBtn({ action: "add_mod", address: p.address }, tr("Make mod"), tr("Make {name} a moderator?", { name })))
        : "") +
      "</div>";
  }
  app.innerHTML = html;
  bindModButtons();
  const asv = document.getElementById("aliasSave");
  if (asv) asv.onclick = async () => {
    asv.disabled = true;
    const res = await postJSON("/api/set_alias", { alias: document.getElementById("aliasPick").value });
    if (res.ok) {
      try { const m = await getJSON("/api/me"); ME = m.user; } catch (e) {}   // header shows the new name
      renderWho(); route();
    } else {
      document.getElementById("aliasErr").textContent = tr(res.error || "It did not go through.");
      asv.disabled = false;
    }
  };
}

// ---- router --------------------------------------------------------------------------------------
let SHOWN = null;
function route() {
  let h = location.hash || "#/";
  const qi = h.indexOf("?");
  if (qi >= 0) {                     // a draft in the link: keep it, and show the board under a short, clean address
    const q = new URLSearchParams(h.slice(qi + 1));
    h = h.slice(0, qi);
    if (h.startsWith("#/b/") && (q.get("title") || q.get("body")))
      store(DRAFT_KEY, { board: decodeURIComponent(h.slice(4)), title: (q.get("title") || "").slice(0, 200),
                         body: (q.get("body") || "").slice(0, 20000), at: Date.now() });
    history.replaceState(null, "", location.pathname + location.search + h);
  }
  const turn = ++TURN, parts = h.slice(2).split("/").map((x) => { try { return decodeURIComponent(x); } catch (e) { return x; } });
  const [page, id, more] = parts;
  if (h !== SHOWN) { window.scrollTo(0, 0); SHOWN = h; }      // a new page starts at its top; a refresh after posting stays
  const view = page === "b" ? viewBoard(turn, id, more === "new") : page === "t" ? viewThread(turn, id, more) : page === "u" ? viewProfile(turn, id)
    : page === "s" ? viewHome(turn, id) : page === "new" ? viewNew(turn) : viewHome(turn);
  return view.catch(() => { if (turn === TURN) app.innerHTML = '<div class="err">' + tr("The forum could not be reached. Check your connection and reload.") + '</div>'; });
}

async function init() {
  await speak(wanted()); langPicker();
  try { const m = await getJSON("/api/me"); ME = m.user; if (m.interface) INTERFACE = m.interface; } catch (e) { ME = null; }
  renderWho();
  const back = load(RETURN_KEY);     // back from signing in: return to the page it started on (a draft, usually)
  if (back) {
    store(RETURN_KEY, null);
    if ((!location.hash || location.hash === "#/") && back.hash && Date.now() - (back.at || 0) < 3600e3)
      history.replaceState(null, "", location.pathname + location.search + back.hash);
  }
  window.addEventListener("hashchange", route);
  route();
}
init();

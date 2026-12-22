// nadodapp.js — the NADO game SDK. Everything a game needs that ISN'T game-specific, in one place, so a new
// game (or another dev) writes ONLY its own contract-storage readers, UI, and actions. Covers: the delegated
// wallet session (exec_sign redirect signing — the key never touches the game origin), sign-in, deposit,
// withdraw, generic contract `call`s with VALUE escrow, contract-storage reads, exec + L1 balances, the L1
// cursor, amounts, commit-reveal secrets, QR, alias resolution, and Share. See roulette.js.
//
// Usage:
//   import { NadoDapp, rawToNado, nadoToRaw, randId, randSecret, algHashn, _m, $ } from "./nadodapp.js";
//   const dapp = new NadoDapp({ cid: "…", app: "Roulette" });
//   dapp.onReturn((pend, ok, err) => { /* update your #status, mark local pending state */ });
//   await dapp.init();                       // loads crypto + processes any wallet return
//   dapp.signIn(); dapp.deposit(raw); dapp.withdraw(raw);
//   dapp.call("bet", [g, t, ...args], stakeRaw, "human label", { table: t, phase: "bet" });
//   await dapp.refresh();                    // dapp.me, dapp.exec, dapp.l1, dapp.cursor
//   const sto = await dapp.storage();        // the contract's storage maps
import { loadCrypto, blake2bHash } from "./nadotx.js";
// PROTOCOL CONSTANTS come from the serving relay's /protocol.js (protocol.CLIENT_EXPORTS rendered by nado.py from the
// protocol.py it runs) — never copied here. Every game page is served by a relay, so this adds no trust the page did
// not already place in it. Re-exported so a game imports them from the SDK like everything else (BLOCK_TIME for its
// countdowns, EPOCH_LENGTH for beacon seats); tests/test_constant_mirrors.py refuses a literal copy anywhere in static/.
import { EPOCH_LENGTH, BLOCK_TIME, DENOMINATION, ADDRESS_PREFIX, ADDRESS_BODY, ADDRESS_CHECKSUM, CHAIN_ID } from "/protocol.js";
import { hashWords } from "./blake2s.js";
import { icon } from "./icons.js";   // the drawn icons every game shares — never emoji (#233)
export { loadCrypto, blake2bHash, EPOCH_LENGTH, BLOCK_TIME };

export const RAW = BigInt(DENOMINATION);       // 1 NADO = 1e10 raw units (protocol.DENOMINATION)
const WALLET = "https://get.nadochain.com";
const STICKY_GRACE_MS = 20000;   // how long a provisional state REGRESSION is treated as flicker (ignored) before it's accepted as a real reorg — see dapp.accept()
const PEND_TTL_MS = 120000;      // how long a CLICKED action stays "pending" with no on-chain confirmation before its gate self-expires (a lost tx must re-enable retry — never brick a button); matches the proven pets hatch stamp
// A VALUE-FREE pend also expires by TIP AGE: on this chain a submitted tx lands within a block or two, so
// one that hasn't landed after this many tips is a pool casualty — waiting out the 2-minute wall clock was
// most of the "queued forever" stall in autogame. Tip age is the honest clock for "did it land": wall time
// says nothing while blocks fly or crawl. STAKED calls keep the wall-clock TTL only — a premature retry
// there re-signs an escrowing action, which is exactly what the guard exists to prevent.
const PEND_TIP_TTL = 4;
const STALL_MS = 45000;          // exec cursor frozen this long = the chain isn't advancing (node catching up / partition), not "your tx is slow" — see chainStalled()
// ---- address format (ONE constant — see the rebrand-proofing rule) --------------------------------
// An address is a 42-hex hash of the pubkey (format 2, gen 28) + an 8-hex blake2b checksum over it. No prefix (betanet-14).
export const ADDR_PREFIX = ADDRESS_PREFIX;    // "" since betanet-14; NO backwards compatibility
// A format-2 address cannot be derived from a format-1 one (it hashes the whole key), so the signed-in session is kept
// under a key of its own (LS_ME below): the pre-format-2 session is simply not read, and the next sign-in returns the
// new address.
// a 4-byte checksum (protocol.ADDRESS_CHECKSUM; format 1 had 2): an old 46-char address is not an address here
const ADDR_CK = ADDRESS_CHECKSUM;
const ADDR_BODY = ADDRESS_BODY;
export const ADDR_LEN = ADDR_PREFIX.length + ADDR_BODY + ADDR_CK * 2;
const ADDR_RE = new RegExp("^" + ADDR_PREFIX + "[0-9a-f]{" + (ADDR_BODY + ADDR_CK * 2) + "}$");
export const isAddress = (a) => typeof a === "string" && ADDR_RE.test(a);

/**
 * NORMALISE a persisted session address. Games persist only the ADDRESS from the wallet handshake, so a session
 * established before an address-format change keeps the OLD string in localStorage forever — the game then reads
 * balances/state for an address that owns nothing and shows the player an empty account while their funds sit under
 * the new-format address for the very same key. A hard refresh can't fix it.
 *
 * The prefix-change debrands (ndo… → mldsa44… → prefixless) were healed here from the old string alone, because the
 * body was the key's leading hex. A FORMAT-2 ADDRESS (gen 28) CANNOT BE HEALED FROM A FORMAT-1 ONE — it hashes the
 * whole key — so that heal is gone: anything that is not a current address is dropped (null), forcing a clean sign-in.
 */
export function healAddress(a) {
  if (!a || typeof a !== "string") return null;
  a = a.trim().toLowerCase();
  return ADDR_RE.test(a) ? a : null;
}

export const base = () => location.origin.replace(/\/+$/, "");
export const $ = (id) => document.getElementById(id);
export const _m = (sto, name) => (sto && sto[name]) || {};
// shared-SDK i18n: every user-facing string the SDK itself emits goes through this, so it translates like the
// games do. The `sdk.*` keys live in static/i18n_games/sdk.json (merged into i18n.js by merge_games.py). Falls
// back to the English default when the i18n runtime or a language table is missing.
const _t = (k, d, v) => (typeof window !== "undefined" && window.t) ? window.t("sdk." + k, d, v) : d;
// gate(map): show/hide a set of elements by id in ONE call — map is { elementId: shouldShow }. Every game uses
// it to keep "signed-in only" panels AND the in-game STAGE (the board / wheel / felt / bet layout) hidden until
// they apply, so a player never sees a playing field for a game they haven't opened. Missing ids are ignored.
export const gate = (map) => { for (const id in map) { const el = document.getElementById(id); if (el) el.classList.toggle("hidden", !map[id]); } };
// hoist(id): move an element to the TOP of the page (right after #status) so the actual game/board is the first
// thing a player sees when they're in a game. Call once at boot; the element stays hidden (via gate) until active.
export const hoist = (id, refId = "status") => { const el = document.getElementById(id), ref = document.getElementById(refId); if (el && ref && ref.parentNode) ref.parentNode.insertBefore(el, ref.nextSibling); };
// orderCards(ids): arrange the page's cards right after #status in the given order — the GAME DISPLAY first,
// the public lobby directly under it, wallet/plumbing demoted below. So the moment a player opens/joins a
// game, the board/felt/wheel is the first thing on screen. Ids missing on a page are skipped.
export function orderCards(ids) {
  let anchor = document.getElementById("status");
  if (!anchor || !anchor.parentNode) return;
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) { anchor.parentNode.insertBefore(el, anchor.nextSibling); anchor = el; }
  }
}
// enableClickFeedback(): a teal press/ripple on EVERY button click. Vital now that BACKGROUND signing means a
// click no longer navigates away — without it a submitted bet/spin/buy-in feels like nothing happened. Injected
// once (dapp.init calls it); a capturing document listener flashes the clicked button, forcing a reflow so rapid
// re-clicks re-trigger the animation. Purely cosmetic; ignores disabled buttons.
/* THEME, on every dapp page. Game pages carry inline <style> and load no shared stylesheet, so the SDK
 * brings the palette with it: link static/theme.css (the generated single source of truth) and mirror the
 * wallet's stored choice onto <html>. Without this the SDK's own chrome — toggles, mode tabs, modals,
 * toasts — rendered its hardcoded fallbacks, so the wallet themed and every game stayed brand teal.
 *
 * Runs before first paint where it can (the SDK is loaded in <head> by the game pages) and is idempotent,
 * so a page that loads the SDK twice does not stack link elements. The stored value is validated rather
 * than trusted: an unknown id leaves the :root defaults in charge instead of half-styling the page. */
let _themeOn = false;
function applyDappTheme() {
  if (_themeOn || typeof document === "undefined") return; _themeOn = true;
  try {
    if (!document.getElementById("nadoThemeCSS")) {
      const l = document.createElement("link");
      l.id = "nadoThemeCSS"; l.rel = "stylesheet"; l.href = "/static/theme.css";
      document.head.appendChild(l);
    }
    const t = localStorage.getItem("nado_theme");
    if (t && /^[a-z]{3,10}$/.test(t) && t !== "teal") document.documentElement.setAttribute("data-theme", t);
    else document.documentElement.removeAttribute("data-theme");
  } catch (e) { /* storage disabled — the default palette is correct */ }
}
try { applyDappTheme(); } catch (e) {}

/* POLISH, on every dapp page — the parts of a page's chrome that should read the same everywhere:
 *  - the intro paragraph keeps ONE lead sentence; the rest opens under "How this works ›"
 *  - emoji glyphs leave headings, labels, the hub link and the mode bar (they are not icons, and they
 *    render as boxes wherever the system has no emoji font)
 *  - the wallet card's balances and bank controls are hidden until someone is signed in
 * Idempotent, and re-run on "nado-lang" because i18n rewrites the very nodes it touches. */
const _EMO = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]+\s*/gu;
function _stripEmoji(el) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (_EMO.test(n.nodeValue)) { _EMO.lastIndex = 0; n.nodeValue = n.nodeValue.replace(_EMO, ""); }
  _EMO.lastIndex = 0;
}
// The facts a fairness card may state (data-fair), each a few words: the page names only those true of its game.
// each fact's icon is a 24x24 line drawing (stroke = currentColor), not an emoji: platform emoji differ per OS, are
// colourful clip-art beside the page's own palette, and the operator rejected them (2026-12-13, "do proper graphics")
const FAIR_FACTS = {
  future: ['<path d="M6 3h12M6 21h12M7 3v2a5 5 0 0 0 10 0V3M7 21v-2a5 5 0 0 1 10 0v2"/><path d="M10 18.5h4"/>', "fairFuture", "Decided by a block that doesn't exist yet"],
  recompute: ['<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>', "fairRecompute", "Every node recomputes the result"],
  referee: ['<path d="M12 3v18M7 21h10M4 7h16M4 7l-3 7a3.5 3.5 0 0 0 6 0L4 7zM20 7l-3 7a3.5 3.5 0 0 0 6 0l-3-7z"/>', "fairReferee", "The contract referees every move"],
  commit: ['<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2"/>', "fairCommit", "Each side commits before seeing the other"],
  noHouse: ['<path d="M3 10l9-6 9 6M5 10v9h14v-9M3 21h18"/><path d="M4 4l16 16"/>', "fairNoHouse", "No house — players bank it"],
  cover: ['<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>', "fairCover", "Every win is covered up front"],
  autopay: ['<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>', "fairAutopay", "Wins pay out automatically"],
  stall: ['<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6M12 2v3"/>', "fairStall", "Stalling never wins — it refunds"],
  burn: ['<path d="M12 22c4 0 7-3 7-7 0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 5-5 8 0 4 3 7 7 7z"/>', "fairBurn", "Fees are burned — no house wallet"],
  private: ['<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/>', "fairPrivate", "Your secret never leaves your browser"],
  pool: ['<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M14 15c.9-.6 1.9-1 3-1 2.8 0 4 2 4 5"/>', "fairPool", "Winners split the whole pool"],
  free: ['<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/>', "fairFree", "Free to play, for points"],
  onePick: ['<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>', "fairOnePick", "One final pick each, before the start"],
};
// _foldAfterLead(p, label): keep a long paragraph's first sentence, move the rest into a "label ›" fold right after it.
// i18n rewrites the paragraph's innerHTML on every language apply, which puts the folded text back; a long paragraph
// next to an existing fold means exactly that — the fold is redone from scratch. Idempotent.
function _foldAfterLead(p, label) {
  const long = (p.textContent || "").trim().length > 170;
  if (long && p.nextElementSibling?.classList?.contains("more")) p.nextElementSibling.remove();
  if (!long || p.nextElementSibling?.classList?.contains("more")) return;
  const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let seen = 0, cut = null;
  for (let n = w.nextNode(); n && !cut; n = w.nextNode()) {
    const m = /[.!?。](\s|$)/.exec(n.nodeValue);
    if (m && seen + m.index > 50) cut = [n, m.index + 1];
    seen += n.nodeValue.length;
  }
  if (!cut) return;
  const r = document.createRange(); r.setStart(cut[0], cut[1]); r.setEndAfter(p.lastChild);
  const rest = r.extractContents();
  if ((rest.textContent || "").trim().length > 40) {
    const d = document.createElement("details"); d.className = "more";
    d.innerHTML = "<summary></summary><div></div>"; d.firstChild.textContent = label;
    d.lastChild.appendChild(rest);
    p.after(d);
  } else p.append(rest);
}
let _polishCssOn = false;
export function polishPage() {
  if (typeof document === "undefined") return;
  if (!_polishCssOn) {
    _polishCssOn = true;
    const st = document.createElement("style");
    st.textContent = "details.more{margin:0 0 6px}details.more summary{cursor:pointer;list-style:none;color:var(--accent2,#00c9a7);font-size:12px;font-weight:600;display:inline-block;padding:2px 0}"
      + "details.more summary::-webkit-details-marker{display:none}details.more summary::after{content:' ›';color:var(--faint,#5d6b7a)}details.more[open] summary::after{content:' ‹'}"
      + "details.more>div{margin-top:6px;color:var(--dim,#93a1b0);font-size:12.5px}"
      + "#walletcard:not(.signed) .needsig{display:none}"
      + ":is(button,a,input,select,summary):focus-visible{outline:2px solid var(--accent2,#00c9a7);outline-offset:2px}"
      + ".fair-facts{list-style:none;margin:8px 0 6px;padding:0;display:grid;gap:7px}"
      + ".fair-facts li{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;color:var(--txt,#e6edf3)}"
      + "svg.ic{display:inline-block;vertical-align:-.18em;flex:none}"   // a drawn icon inside a line of text (#233)
      + "i[data-ic]{font-style:normal}"
      // a table open for bets: a drawn green dot, where a 🟢 emoji used to stand (#233)
      + "i.live{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--accent2,#00c9a7);box-shadow:0 0 0 3px rgba(0,201,167,.2);vertical-align:.06em;margin:0 3px}"
      + ".fair-facts .ic{flex:none;width:30px;height:30px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;color:var(--accent2,#00c9a7);background:rgba(var(--accent-rgb,0,173,147),.14)}"
      + "[data-fair] details.more{margin-top:4px}";
    document.head.appendChild(st);
  }
  try {
    // API · MCP ON EVERY APP (#229, operator: "make sure that the api/mcp is documented everywhere just like in the dex
    // app"): beside the header's "All apps", a link to the one API & MCP page, opened at this app's own entry (its
    // subdomain is the anchor, chess.nadochain.com -> #chess). A page with its own API link (the DEX's .apihub) keeps it.
    const hub = document.querySelector('header a.hub[href*="nadochain.com/apps"]');
    if (hub && !document.querySelector("a.apihub")) {
      const host = (typeof location !== "undefined" && location.hostname) || "";
      const app = /\.nadochain\.com$/.test(host) ? host.split(".")[0] : "";
      const a = document.createElement("a");
      a.className = "hub apihub"; a.href = "https://get.nadochain.com/static/api.html" + (app ? "#" + app : "");
      a.setAttribute("data-i18n", "sdk.apiHdr"); a.textContent = _t("apiHdr", "API · MCP");
      hub.insertAdjacentElement("afterend", a);
    }
  } catch (e) {}
  try {
    // intro: one sentence stays, the rest folds — and so does any card paragraph marked data-fold (2026-12-18, a user:
    // "way too much text"). The lead sentence says what the card is for; the rules open under "More ›" for whoever asks.
    const sub = document.querySelector("header + p.sub, header ~ p.sub, p.sub");
    if (sub) _foldAfterLead(sub, _t("howThisWorks", "How this works"));
    document.querySelectorAll("p[data-fold]").forEach((p) => _foldAfterLead(p, _t("more", "More")));
    // FAIRNESS IN THREE LINES (operator 2026-12-12: "nobody is interested in these walls of text: How it's provably
    // fair"). A card marked data-fair="future,cover,noHouse" says those facts as short lines with an icon each, and its
    // technical paragraph — the formula, the windows, the edge cases — folds under "The details ›" for whoever wants it.
    // Re-run on every language apply (i18n rewrites the paragraph in place, which stays inside the fold).
    document.querySelectorAll("[data-fair]").forEach((card) => {
      const h = card.querySelector(":scope > h2"); if (!h) return;
      let ul = card.querySelector(":scope > .fair-facts");
      if (!ul) { ul = document.createElement("ul"); ul.className = "fair-facts"; h.after(ul); }
      ul.replaceChildren(...card.dataset.fair.split(",").map((k) => FAIR_FACTS[k.trim()]).filter(Boolean).map(([ic, key, en]) => {
        const li = document.createElement("li"), i = document.createElement("span"), t = document.createElement("span");
        i.className = "ic"; i.setAttribute("aria-hidden", "true");
        i.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ic + "</svg>";
        t.textContent = _t(key, en);
        li.append(i, t); return li;
      }));
      let fold = card.querySelector(":scope > details.more");
      if (!fold) {
        fold = document.createElement("details"); fold.className = "more";
        fold.innerHTML = "<summary></summary><div></div>";
        const rest = [...card.children].filter((c) => c !== h && c !== ul);
        fold.lastChild.append(...rest);
        ul.after(fold);
      }
      fold.firstChild.textContent = _t("fairMore", "The details");
    });
    // glyphs out of chrome text
    document.querySelectorAll(".hub, #walletcard .k, .card h2, #modeBar, .seg button, #walletcard button").forEach(_stripEmoji);
    // A DRAWN MARK INSIDE A TRANSLATED STRING (#233): where a string once wrote an emoji it now writes <i data-ic="coin"></i>,
    // and this fills it with the wallet's icon. i18n rewrites the node on every language apply, so this runs again then.
    document.querySelectorAll("i[data-ic]:empty").forEach((e) => { e.innerHTML = icon(e.dataset.ic, 14); });
    // the wallet card: rows that only mean something once signed in
    for (const id of ["l1bal", "bal"]) { const e = document.getElementById(id); const row = e && e.closest(".kv"); if (row) row.classList.add("needsig"); }
    for (const id of ["buyAmt", "cashAmt"]) { const e = document.getElementById(id); const box = e && e.parentElement && e.parentElement.parentElement; if (box) box.classList.add("needsig"); }
    const ba = document.getElementById("bankAmt"); const brow = ba && ba.closest(".row"); if (brow) brow.classList.add("needsig");
  } catch (e) { /* cosmetic — never let the polish pass break a page */ }
}
if (typeof window !== "undefined") window.addEventListener("nado-lang", () => setTimeout(polishPage, 0));
// ...and in what a game renders AFTER load (#233): pets builds its homestead, bag and fuse buttons from strings carrying
// marks long after polishPage ran, and an empty <i data-ic> there is a missing picture beside a number. Filling one
// mutates the page again, so the observer runs once more, finds nothing empty and stops.
if (typeof window !== "undefined" && typeof MutationObserver !== "undefined") try {
  new MutationObserver((muts) => {
    if (!muts.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1))) return;
    document.querySelectorAll("i[data-ic]:empty").forEach((e) => { e.innerHTML = icon(e.dataset.ic, 14); });
  }).observe(document.documentElement, { childList: true, subtree: true });
} catch (e) {}

let _clickFxOn = false;
function enableClickFeedback() {
  if (_clickFxOn || typeof document === "undefined") return; _clickFxOn = true;
  const s = document.createElement("style");
  s.textContent = "@keyframes nadoClickFx{0%{box-shadow:0 0 0 0 rgba(var(--accent-rgb),.6);transform:scale(.96)}100%{box-shadow:0 0 0 16px rgba(var(--accent-rgb),0);transform:scale(1)}}button.nado-fx{animation:nadoClickFx .5s ease-out}"
    + ".nd-spin{display:inline-block;width:12px;height:12px;border:2px solid var(--accent,#00ad93);border-right-color:transparent;border-radius:50%;vertical-align:-1px;animation:ndSpin .8s linear infinite}@keyframes ndSpin{to{transform:rotate(360deg)}}"
    + ".nd-flash{animation:ndFlash 2.4s ease-out}@keyframes ndFlash{0%,40%{color:var(--accent2,#00c9a7);text-shadow:0 0 12px rgba(0,201,167,.6)}100%{}}";
  document.head.appendChild(s);
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest && e.target.closest("button");
    if (!b || b.disabled) return;
    b.classList.remove("nado-fx"); void b.offsetWidth; b.classList.add("nado-fx");
    setTimeout(() => b.classList.remove("nado-fx"), 550);
  }, true);
}

// ---- amounts -------------------------------------------------------------------------------------
export function nadoToRaw(s) {
  // Same decimal-separator rules as the wallet (interface.js nadoToRaw) — the two MUST agree, or an amount
  // a game accepts is one the wallet then rejects at signing. Spaces/apostrophes are grouping; with BOTH
  // separators present the LAST is the decimal; a lone separator is the decimal (under-states rather than
  // over-sends). The old `replace(",", ".")` only replaced the FIRST comma, so "1.234,56" fell through.
  s = String(s || "").trim().replace(/[\s  ']/g, "");
  const lastDot = s.lastIndexOf("."), lastCom = s.lastIndexOf(",");
  if (lastDot >= 0 && lastCom >= 0) {
    const dec = Math.max(lastDot, lastCom);
    s = s.slice(0, dec).replace(/[.,]/g, "") + "." + s.slice(dec + 1);
  } else {
    s = s.replace(",", ".");
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [w, f = ""] = s.split("."); const raw = BigInt(w) * RAW + BigInt((f + "0000000000").slice(0, 10));
  return raw > 0n ? raw : null;
}
export const rawToNado = (raw) => { raw = BigInt(raw ?? 0); const w = raw / RAW, f = (raw % RAW).toString().padStart(10, "0").replace(/0+$/, ""); return f ? `${w}.${f}` : `${w}`; };   // null/undefined -> 0 (a stray undefined must never crash a whole render)
// recursively wrap BigInt as {$big:"…"} so 256-bit args survive the URL to the wallet (JS can't JSON BigInt)
export const encBig = (v) => typeof v === "bigint" ? { $big: v.toString() }
  : Array.isArray(v) ? v.map(encBig)
  : (v && typeof v === "object") ? Object.fromEntries(Object.keys(v).map((k) => [k, encBig(v[k])])) : v;

// ---- commit-reveal secrets -----------------------------------------------------------------------
export const randId = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0] % 1000000000 + 1;   // 1..1e9
// deterministic rematch id: every player at oldId who taps "Play again" derives the SAME fresh id, so they
// reconvene at one new game/table instead of scattering to random ids. (LCG mix -> uniform over 0..1e9)
export const rematchId = (oldId) => Number((BigInt(oldId) * 6364136223846793005n + 1442695040888963407n) % 1000000000n);
export const randSecret = () => { let h = "0x"; for (const b of globalThis.crypto.getRandomValues(new Uint8Array(32))) h += b.toString(16).padStart(2, "0"); return BigInt(h); };
// No blake2b "chain result" / commit helper lives here any more (chainResult, commitHashOf — deleted 2026-10-10):
// both were commented "== VM HASH" but hashed with blake2b, which the zkVM contracts do not use, so any page that
// picked them up previewed a result the contract would not pay. The contract-matching forms are chainResultAlg
// (beacon / block-hash results) and algHashn (commits, structures hashed in the VM word). Do not reintroduce a blake2b one.
// EPOCH_LENGTH (imported from /protocol.js and re-exported above): the beacon epoch. A beacon seat bound to epoch gb
// settles once the exec cursor reaches gb * EPOCH_LENGTH (its gh is that height minus one).
// chainResultAlg (the name is gen 28's; it is BLAKE2s now): the beacon result, byte-matching the contracts' in-VM HASH + LO32 window: the contract computes
// ws = HASH([(BLOCKHASH(sh)+BLOCKHASH(sh+1)+salt) mod 2^256])'s low 32 bits % mod.
// THE GENERATION'S VM (Goldilocks retirement G3). The gen-29 contracts run on the 256-bit zkvm2: their HASH is a BLAKE2s
// word chain (static/blake2s.js hashWords == execnode/zkvm2.hash_words), their word wraps at 2^256, and a block hash
// enters the VM whole, at every height (BLAKE_EXEC_HEIGHT, gen 28's gate, inlined in G9; the assembler's field-VM ISA
// went in slice 3b — the gen-28 alghash branches here went with them; a game page that reintroduces one
// previews a roll the chain will not settle). INVARIANT: a game page never hashes on its own — only through these
// helpers. The last Goldilocks hash in the browser (alghash.js, behind a gen-28-pinned algHashnV1 for the Daily
// Gauntlet's road) was deleted with G9: nothing on gen 29 had ever been scored with it (measured 2026-10-28, see
// static/autogame-daily.js). Do not bring back a pinned second hash — every structure follows the VM's.
const WORD = 1n << 256n;
export function chainResultAlg(shHex, sh1Hex, salt, mod) {
  if (!shHex || !sh1Hex) return null;
  const seed = (BigInt("0x" + shHex) + BigInt("0x" + sh1Hex) + BigInt(salt)) % WORD;
  return Number((hashWords([seed]) & 0xFFFFFFFFn) % BigInt(mod));   // LO32 window, then % mod (DIVMOD in the contract)
}
// algHashn(elements): the raw in-VM HASH (the BLAKE2s word hash, despite the gen-28 name) for games that build their
// own structures (e.g. battleship's merkle-sum board). Accepts BigInt/Number/string, reduces into the generation's word, matches the contract's `hash` exactly.
export function algHashn(elements) {
  return hashWords(elements.map((x) => ((BigInt(x) % WORD) + WORD) % WORD));
}
// ALG_P: the modulus a page reduces by — 2^256, the gen-29 VM's wrapping word, despite the name (the Goldilocks prime
// was gen 28's; G9)
export const ALG_P = () => WORD;
// blocksToTime(blocks): a block count as elapsed time at the given block time (default 6s). A few minutes
// reads best as m:ss, but a swap window of two days does NOT read as "3809:18" — above an hour it switches
// to the units people actually use. Short game countdowns are unchanged.
export const blocksToTime = (blocks, secs = 6) => {
  const t = Math.max(0, blocks) * secs;
  if (t >= 86400) { const d = Math.floor(t / 86400), h = Math.round((t % 86400) / 3600); return h ? `${d}d ${h}h` : `${d}d`; }
  if (t >= 3600) { const h = Math.floor(t / 3600), m = Math.round((t % 3600) / 60); return m ? `${h}h ${m}m` : `${h}h`; }
  const m = Math.floor(t / 60), sec = t % 60;
  return m + ":" + String(sec).padStart(2, "0");
};
// fmtWhen(ts, day): the shared "when was this scored" stamp for a leaderboard entry. `ts` is chain-minted
// UTC seconds (0 = the entry predates the timestamp field); `day` is the UTC day index (floor(unix/86400)).
// A real ts renders day + HH:MM UTC ("Jul 22 · 14:30"); with only a day we can show the date but not the
// clock ("Jul 22"). Everything is UTC on purpose — the day anchor a claim binds is UTC, so the stamp must
// agree with the day it is filed under, not the viewer's local midnight.
const _MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fmtWhen(ts, day) {
  const t = Number(ts) || 0, d = Number(day) || 0;
  if (t > 0) { const x = new Date(t * 1000);
    return _MON[x.getUTCMonth()] + " " + x.getUTCDate() + " · "
      + String(x.getUTCHours()).padStart(2, "0") + ":" + String(x.getUTCMinutes()).padStart(2, "0"); }
  if (d > 0) { const x = new Date(d * 86400000); return _MON[x.getUTCMonth()] + " " + x.getUTCDate(); }
  return "";
}

// ---- can't-miss feedback (a quiet status line reads as "nothing happened" — a real bug to users) ---
// alertBar(msg, actionLabel?, actionFn?): a fixed toast at the bottom of the viewport, visible no matter
// where the user is on the page. Call with no msg to dismiss. One at a time — a new call replaces it.
// modalDialog({title, body, okLabel, cancelLabel, onOk}): a centered blocking dialog (games have no wallet
// modal of their own). Returns nothing; onOk fires on confirm. Used by inviteGate below.
export function modalDialog({ title, body, okLabel = _t("ok", "OK"), cancelLabel = _t("cancel2", "Cancel"), onOk }) {
  document.getElementById("nadoModal")?.remove();
  const ov = document.createElement("div");
  ov.id = "nadoModal";
  ov.style.cssText = "position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;background:rgba(4,8,12,.72);padding:16px";
  const card = document.createElement("div");
  card.style.cssText = "background:var(--bg-elev);border:1px solid var(--border);border-radius:16px;max-width:420px;width:100%;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.6)";
  card.innerHTML = '<div style="font-size:17px;font-weight:800;color:var(--txt);margin-bottom:8px">' + title + "</div>"
    + '<div style="font-size:13.5px;color:var(--txt-dim);line-height:1.55;margin-bottom:16px">' + body + "</div>";
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:10px";
  const mk = (txt, primary) => { const b = document.createElement("button"); b.textContent = txt;
    b.style.cssText = "flex:1;font:inherit;font-weight:800;border-radius:11px;padding:12px;cursor:pointer;border:1px solid var(--border);"
      + (primary ? "background:linear-gradient(135deg,var(--accent),var(--accent-2));color:var(--bg);border-color:transparent" : "background:var(--bg-elev2);color:var(--txt)"); return b; };
  const cancel = mk(cancelLabel, false), ok = mk(okLabel, true);
  cancel.onclick = () => ov.remove();
  ok.onclick = () => { ov.remove(); onOk && onOk(); };
  row.appendChild(cancel); row.appendChild(ok);
  card.appendChild(row); ov.appendChild(card);
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}
// inviteGate(dapp, {kind, id, title, body, joinLabel, onJoin}): a signed-OUT visitor who followed a share
// link gets a clear FOREGROUND dialog (not a background option). "Sign in & join" records the intent and
// redirects to the wallet; after sign-in the game replays onJoin(id). Call once on boot when a deep-link
// id is present and the user isn't signed in; call dapp.consumeInvite(onJoin) from onReturn on connect.
export function inviteGate(dapp, { kind, id, title, body, joinLabel, onJoin }) {
  if (dapp.me || id == null) return;
  modalDialog({
    title: title || _t("invited", "You're invited"),
    body, okLabel: joinLabel || _t("signJoin", "Sign in & join"), cancelLabel: _t("justBrowse", "Just browse"),
    onOk: () => { try { localStorage.setItem(dapp.LS_INVITE, String(id)); } catch (e) {} dapp.signIn(); },
  });
}

// alertBar(msg, actionLabel?, actionFn?, opts?): the shared FOREGROUND notification — one fixed banner at the
// bottom, prominent enough that feedback is never missed (unlike the easily-overlooked #status line). Tones:
//   "warn" (default) — red ⚠, PERSISTENT: validation failures / errors the user must act on.
//   "info"           — teal, AUTO-DISMISSES: a selection prompt or neutral heads-up ("Table #X — set your stake").
//   "ok"             — green ✓, AUTO-DISMISSES: a positive confirmation.
// Auto-dismiss is suppressed whenever there's an action button (the user must decide) or opts.sticky. Games
// should send anything a player needs to NOTICE here instead of #status; #status stays for the in-place
// "confirming…" lifecycle. `notify`/`toast`/`ok` below are thin helpers over this.
const _ALERT_TONES = {
  warn: { bg: "#2a1214", bd: "rgba(248,81,73,.65)", fg: "#ffb4ae", icon: "" },
  info: { bg: "#0e2027", bd: "rgba(var(--accent-rgb),.5)", fg: "#7fe9d3", icon: "" },
  ok:   { bg: "#0f2417", bd: "rgba(var(--accent-rgb),.55)", fg: "#8ff0c6", icon: "" },   // messages carry their own ✓
};
// ---- SDK modal dialogs (uiConfirm / uiPrompt / uiAlert) -------------------------------------------------
// A self-contained replacement for the browser's blocking alert()/confirm()/prompt() — themed, i18n-aware,
// Promise-based. Injects its own CSS once (var() with fallbacks so it looks right in any game's palette), so
// ANY game gets styled dialogs by importing these. spec: {title, body, rows:[{k,v}], warn, note, danger,
// confirmText, cancelText}; uiPrompt adds {placeholder, password}. Resolves: confirm→bool, prompt→string|null.
let _modalEl = null, _modalResolve = null, _modalKind = "confirm";
function _modalCSS() {
  if (document.getElementById("sdkModalCSS")) return;
  const s = document.createElement("style"); s.id = "sdkModalCSS";
  s.textContent =
    ".sdk-modal-bg{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(3,6,10,.66);backdrop-filter:blur(3px);animation:sdkFade .14s ease}"
    + ".sdk-modal-bg.hidden{display:none}"
    + ".sdk-modal{max-width:400px;width:100%;background:var(--card,var(--bg-elev,#141a24));color:var(--txt,#e8eef6);border:1px solid var(--border,rgba(255,255,255,.12));border-radius:14px;padding:20px;box-shadow:0 18px 50px rgba(0,0,0,.5);animation:sdkPop .16s cubic-bezier(.2,.9,.3,1.15)}"
    + ".sdk-modal h3{margin:0 0 12px;font-size:16px;font-weight:700}"
    + ".sdk-modal-body{color:var(--txt-dim);font-size:14px;margin-bottom:14px;white-space:pre-line}.sdk-modal-body.hidden{display:none}"
    + ".sdk-modal-warn{color:var(--warn,#e3b341);font-size:13px;font-weight:600;margin-bottom:14px}.sdk-modal-warn.hidden{display:none}"
    + ".sdk-modal-input{width:100%;box-sizing:border-box;margin-bottom:16px;padding:10px 12px;font-size:15px;border-radius:9px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg,#0b0f16);color:inherit}.sdk-modal-input.hidden{display:none}"
    + ".sdk-modal-actions{display:flex;gap:10px}.sdk-modal-actions button{flex:1;padding:11px;font-size:14px;font-weight:600;border-radius:9px;cursor:pointer;border:1px solid var(--border,rgba(255,255,255,.14))}"
    + ".sdk-modal-actions .ok{background:linear-gradient(135deg,var(--accent),var(--accent-2));color:var(--bg);border-color:transparent}"
    + ".sdk-modal-actions .ok.danger{background:var(--danger,#e5484d);color:#fff}"
    + ".sdk-modal-actions .cancel{background:transparent;color:inherit}.sdk-modal-actions .cancel.hidden{display:none}"
    + "@keyframes sdkFade{from{opacity:0}to{opacity:1}}@keyframes sdkPop{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:none}}";
  document.head.appendChild(s);
}
function _closeModal(result) {
  if (!_modalEl || !_modalResolve) return;
  _modalEl.classList.add("hidden");
  document.removeEventListener("keydown", _modalKey, true);
  const r = _modalResolve; _modalResolve = null; r(result);
}
function _modalKey(e) {
  if (e.key === "Escape") { e.preventDefault(); _closeModal(_modalKind === "prompt" ? null : false); }
  else if (e.key === "Enter" && _modalKind !== "prompt") { e.preventDefault(); _closeModal(_modalKind === "alert" ? true : true); }
}
function _openModal(spec) {
  _modalCSS();
  if (!_modalEl) {
    _modalEl = document.createElement("div"); _modalEl.className = "sdk-modal-bg hidden";
    _modalEl.innerHTML = '<div class="sdk-modal" role="dialog" aria-modal="true"><h3></h3>'
      + '<div class="sdk-modal-body hidden"></div><div class="sdk-modal-warn hidden"></div>'
      + '<input class="sdk-modal-input hidden" autocomplete="off" />'
      + '<div class="sdk-modal-actions"><button type="button" class="cancel"></button><button type="button" class="ok"></button></div></div>';
    document.body.appendChild(_modalEl);
  }
  const el = _modalEl, q = (sel) => el.querySelector(sel);
  _modalKind = spec.kind || "confirm";
  q("h3").textContent = spec.title || "";
  const body = q(".sdk-modal-body"), rowsHtml = (spec.rows || []).map((r) => r.k + ": " + r.v).join("\n");
  const bodyTxt = [spec.body, rowsHtml].filter(Boolean).join("\n");
  body.textContent = bodyTxt; body.classList.toggle("hidden", !bodyTxt);
  const warn = q(".sdk-modal-warn"); warn.textContent = spec.warn || ""; warn.classList.toggle("hidden", !spec.warn);
  const inp = q(".sdk-modal-input"), isPrompt = _modalKind === "prompt";
  inp.classList.toggle("hidden", !isPrompt);
  if (isPrompt) { inp.type = spec.password ? "password" : "text"; inp.value = spec.value != null ? String(spec.value) : ""; inp.placeholder = spec.placeholder || "";
    inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); _closeModal(inp.value); } }; }
  const ok = q(".ok"), cancel = q(".cancel");
  ok.textContent = spec.confirmText || _t("dlg.confirm", "OK"); ok.className = "ok" + (spec.danger ? " danger" : "");
  cancel.textContent = spec.cancelText || _t("dlg.cancel", "Cancel");
  cancel.classList.toggle("hidden", _modalKind === "alert");
  ok.onclick = () => _closeModal(isPrompt ? inp.value : true);
  cancel.onclick = () => _closeModal(isPrompt ? null : false);
  el.onclick = (e) => { if (e.target === el) _closeModal(isPrompt ? null : false); };
  el.classList.remove("hidden");
  document.addEventListener("keydown", _modalKey, true);
  setTimeout(() => { (isPrompt ? inp : ok).focus(); }, 30);
  return new Promise((res) => { _modalResolve = res; });
}
// NOTHING FAILS SILENTLY: an error that escapes a click handler or a background task lands in the alert bar
// with its message, instead of dying in the console where the user cannot see it.
try {
  window.addEventListener("unhandledrejection", (ev) => {
    const e = ev && ev.reason; const m = (e && e.message) || (typeof e === "string" ? e : "");
    if (m) { try { alertBar(m); } catch (_) {} }
  });
} catch (_) {}
export function uiConfirm(spec) { return _openModal(Object.assign({}, spec, { kind: "confirm" })); }
export function uiPrompt(spec) { return _openModal(Object.assign({}, spec, { kind: "prompt" })); }
export function uiAlert(spec) { return _openModal(Object.assign({}, typeof spec === "string" ? { title: spec } : spec, { kind: "alert" })); }

export function alertBar(msg, actionLabel, actionFn, opts) {
  opts = opts || {};
  clearTimeout(alertBar._t);
  let el = document.getElementById("alertBar");
  if (el) el.remove();
  if (!msg) return;
  const t = _ALERT_TONES[opts.tone] || _ALERT_TONES.warn;
  el = document.createElement("div");
  el.id = "alertBar";
  el.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:999;max-width:600px;margin:0 auto;"
    + "background:" + t.bg + ";border:1px solid " + t.bd + ";color:" + t.fg + ";font-weight:700;font-size:13.5px;"
    + "border-radius:14px;padding:13px 40px 13px 14px;line-height:1.5;box-shadow:0 10px 34px rgba(0,0,0,.6)";
  // a translated message may carry a drawn mark where it once wrote an emoji ("{t} <i data-ic="log"></i>", #233). The text
  // stays TEXT — vars can hold a player's name — and only the exact mark becomes the icon, so no markup ever reaches the page.
  el.textContent = t.icon + msg + " ";
  if (/<i data-ic="[a-zA-Z]+"><\/i>/.test(msg)) {
    el.textContent = "";
    String(t.icon + msg + " ").split(/<i data-ic="([a-zA-Z]+)"><\/i>/).forEach((part, i) => {
      if (i % 2) { const m = document.createElement("i"); m.dataset.ic = part; m.innerHTML = icon(part, 14); el.appendChild(m); }
      else if (part) el.appendChild(document.createTextNode(part));
    });
  }
  if (actionLabel && actionFn) {
    const b = document.createElement("button");
    b.textContent = actionLabel;
    b.style.cssText = "display:block;margin-top:9px;font:inherit;font-weight:800;border:0;border-radius:9px;"
      + "padding:9px 14px;background:linear-gradient(135deg,var(--accent),var(--accent-2));color:var(--bg);cursor:pointer";
    b.onclick = () => { el.remove(); actionFn(); };
    el.appendChild(b);
  }
  const x = document.createElement("span");
  x.textContent = "✕";
  x.style.cssText = "position:absolute;top:10px;right:13px;cursor:pointer;color:#ff8d85;font-weight:800";
  x.onclick = () => el.remove();
  el.appendChild(x);
  document.body.appendChild(el);
  // transient tones (info/ok) fade themselves so neutral prompts don't linger; warns and actionable bars stay.
  if (opts.tone && opts.tone !== "warn" && !actionFn && !opts.sticky)
    alertBar._t = setTimeout(() => { if (document.getElementById("alertBar") === el) el.remove(); }, opts.ms || 4500);
}
// convenience wrappers so call sites read intent: notify()=neutral prompt, ok()=success, warn()=alertBar default.
export const notify = (msg, ms) => alertBar(msg, null, null, { tone: "info", ms });
export const okBar = (msg, ms) => alertBar(msg, null, null, { tone: "ok", ms });
// canPay(dapp, raw, what): the ONE affordability gate before any join/bet/open. True if payable; otherwise
// shows the toast with the exact shortfall + a "Go to Deposit" shortcut (scrolls to the bankroll box and
// pulses Deposit). Signed-out users get a sign-in prompt instead. NO game may fail a stake check silently.
/**
 * relocalize(root): re-apply i18n to markup a game built AFTER i18n.js's DOMContentLoaded pass.
 * Any control rendered from JS (a segmented picker, a table of rows) is invisible to that pass and stays in
 * English until the user toggles the language — which looks like broken translations, not late ones.
 */
export function relocalize(root) {
  try {
    if (window.NADO_i18n && window.NADO_i18n.apply) window.NADO_i18n.apply(root || document);
  } catch (e) { /* i18n is optional; never let it break a render */ }
}

/**
 * guardedAction(dapp, phase, what, fn, keyName, keyVal): the two guards EVERY game action needs, in the
 * one order that is correct.
 *   1. canPay(dapp, 0n, what) — no wallet? raise the shared sign-in bar and stop. (0 because the guard is
 *      the sign-in check; pass a real amount when the action actually escrows.)
 *   2. dapp.busy(phase, …) — already clicked? stop. Armed from the TAP, not the receipt, so a double-tap
 *      cannot submit twice while the first is in flight.
 * Hand-rolling this per game is how a game ends up with a button that is clickable while signed out and
 * silently does nothing — which is exactly what shipped in autogame before this existed.
 * Returns true if `fn` ran.
 */
export function guardedAction(dapp, phase, what, fn, keyName, keyVal) {
  if (!canPay(dapp, 0n, what)) return false;
  if (dapp.busy(phase, keyName, keyVal)) return false;
  fn();
  return true;
}

export function canPay(dapp, raw, what) {
  if (!dapp.me) {
    alertBar(_t("payNeedWallet", "{what} needs a wallet — sign in first.", { what }), _t("paySignIn", "Sign in with NADO wallet"), () => dapp.signIn());
    return false;
  }
  if (dapp.exec >= raw) return true;
  alertBar(_t("payShort", "{what} costs {cost} NADO in tokens — you only have {have}. Buy at least {need} NADO of tokens (Buy in), then try again.",
    { what, cost: rawToNado(raw), have: rawToNado(dapp.exec), need: rawToNado(raw - dapp.exec) }),
    _t("payGoBuy", "Go to Buy in"), () => {
      const bk = document.getElementById("bankroll"), bd = document.getElementById("btnDeposit");
      if (bd) bd.classList.add("pulse");
      if (bk) { bk.classList.remove("hidden"); try { bk.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {} }
    });
  return false;
}

// ---- localStorage records (per-game "my tables/seats" that survive the signing redirect) ----------
export const lsLoad = (k) => { try { return JSON.parse(localStorage.getItem(k) || "{}"); } catch { return {}; } };
export const lsSave = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
// prune LS records that no longer exist on-chain (after a grace window so slow confirmations survive);
// returns the Set of on-chain keys so render can mark ⏳ pending vs live.
export function lsPrune(lsKey, chainKeys, graceMs = 600000) {
  const known = new Set(chainKeys), R = lsLoad(lsKey); let c = false;
  for (const k of Object.keys(R)) if (!known.has(k) && Date.now() - (R[k].ts || 0) > graceMs) { delete R[k]; c = true; }
  if (c) lsSave(lsKey, R);
  return known;
}

// ---- QR (vendored, best-effort — same generator as the wallet) -----------------------------------
let qrEncode = null;
export async function loadQR() { try { const m = await import("./vendor/qrcode.js"); qrEncode = m.qrMatrix || null; } catch { qrEncode = null; } }
export function drawQR(canvas, note, text, targetPx) {
  if (!qrEncode || !canvas) { if (canvas) canvas.classList.add("hidden"); if (note) note.classList.remove("hidden"); return; }
  try {
    let m; try { m = qrEncode(text, "M"); } catch { m = qrEncode(text, "L"); }
    const n = m.length, quiet = 4, dim = n + quiet * 2, px = Math.max(2, Math.floor((targetPx || 200) / dim)), size = dim * px;
    canvas.width = size; canvas.height = size; canvas.style.width = size + "px"; canvas.style.height = size + "px";
    const ctx = canvas.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, size, size); ctx.fillStyle = "#000";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) ctx.fillRect((c + quiet) * px, (r + quiet) * px, px, px);
    canvas.classList.remove("hidden"); if (note) note.classList.add("hidden");
  } catch { canvas.classList.add("hidden"); if (note) note.classList.remove("hidden"); }
}

// ---- aliases (shared @name registry the wallet/forum use) ----------------------------------------
const _aliasCache = {};
export async function resolveAliases(addrs) {
  await Promise.all([...new Set(addrs)].filter((a) => a && !(a in _aliasCache)).map(async (a) => {
    try { const r = await (await fetch(base() + "/get_aliases_of?address=" + encodeURIComponent(a), { cache: "no-store" })).json(); _aliasCache[a] = (r.aliases && r.aliases[0]) || null; }
    catch { _aliasCache[a] = null; }
  }));
}
// esc(s): minimal HTML-escaper for user-influenced strings interpolated into innerHTML
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// shortAddr(addr): a truncation that actually distinguishes addresses.
//
// EVERY address begins with the same 7-character key-type discriminator (protocol.ADDRESS_PREFIX =
// ""), so a head-slice spends almost all of its budget on characters that are identical for every
// account on the chain. The old `addr.slice(0, 8)` showed "e" — SEVEN constant characters and ONE
// distinguishing one — and in any list of players, seats or leaderboard rows the entries looked the same.
// A user reported exactly that, and they were right.
//
// Dropping the prefix costs no information (it is constant, therefore it carries none) and buys back the
// whole budget: "ebd276…afd34" distinguishes on 10 characters instead of 5. The ellipsis still marks the
// value as truncated, and aliases are unaffected — they render as "@name" and never reach this path.
// NO BACKWARDS COMPATIBILITY on the prefix. Every address on this chain carries it, there is no legacy
// format, and there will not be one — so the prefix is stripped unconditionally and no "maybe it's an older
// address" branch exists to rot.
//
// The one check below is NOT that branch: game UIs pass non-address sentinels through disp() — hexholm
// renders `disp(seats[n] || "?")` and pool seats a literal "cpu" for practice — and those are returned
// verbatim. That also removes a workaround: pool.js carried a comment explaining that disp() mangles "cpu"
// into "cpu…cpu", which no longer happens.
export const shortAddr = (addr, head = 6, tail = 5) => {
  if (!addr) return "—";
  const s = String(addr);
  // Length is the discriminator now that there is no prefix. Game UIs render sentinels through disp()
  // (hexholm passes "?", pool passes "cpu"), and those must come back verbatim rather than truncated.
  if (s.length !== ADDR_LEN) return s;
  return s.slice(0, head) + "…" + s.slice(-tail);
};
export const disp = (addr) => !addr ? "—" : (_aliasCache[addr] ? "@" + _aliasCache[addr] : shortAddr(addr));

// ---- shared UI blocks (every game has these exact elements — keep them in ONE place) --------------
// wireWallet(dapp): the sign-in / deposit / withdraw buttons ("bankAmt" input) — identical in every game.
const _L1_FEE_RESERVE = RAW / 1000n;
const BANK_WATCH_MS = 5 * 60 * 1000;   // how long a buy-in / cash-out line waits for the balance before saying it has not arrived   // leave ~0.001 NADO of L1 for the deposit tx fee when buying in 100%
// The header wallet button every exchange has, top-right: "Connect wallet" until you sign in, then your
// address and usable balance (a click goes to the wallet card). Mounted into the page's <header> by the
// SDK so every dApp gets the same one; renderWallet keeps it current.
function mountHeaderWallet(dapp) {
  const hdr = document.querySelector("header");
  if (!hdr || document.getElementById("hdrWallet")) return;
  if (!document.getElementById("hdrWalletCss")) {
    const css = document.createElement("style"); css.id = "hdrWalletCss";
    css.textContent = `#hdrWallet{margin-left:8px;font:inherit;font-size:12px;font-weight:800;white-space:nowrap;border-radius:999px;padding:7px 13px;cursor:pointer;
      border:1px solid var(--accent,#00ad93);background:linear-gradient(135deg,var(--accent,#00ad93),var(--accent2,#00c9a7));color:#04110a}
      #hdrWallet.in{background:var(--elev,#111823);color:var(--txt,#e6edf3);border-color:var(--border,#1c2530);font-family:var(--mono,monospace);font-weight:700}
      #hdrWallet.in:hover{border-color:var(--accent2,#00c9a7)} #hdrWallet .dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--accent2,#00c9a7);margin-right:6px;vertical-align:1px}
      header:has(#hdrWallet) .hub{margin-left:auto} @media (max-width:620px){#hdrWallet{padding:7px 10px} #hdrWallet .bal{display:none}}`;
    document.head.appendChild(css);
  }
  const b = document.createElement("button"); b.id = "hdrWallet"; b.type = "button";
  if (!hdr.querySelector(".hub")) b.style.marginLeft = "auto";
  b.onclick = () => {
    if (!dapp.me) return dapp.signIn();
    const wc = $("walletcard"); if (wc) { wc.scrollIntoView({ behavior: "smooth", block: "start" }); wc.classList.add("flash"); setTimeout(() => wc.classList.remove("flash"), 1200); }
  };
  hdr.appendChild(b);
  // i18n only rewrites the nodes it tagged, and this button is drawn here, so a language change left it in the
  // language the page loaded in ("ربط المحفظة" beside a page switched to Czech, #202). Redraw it on every change.
  if (typeof window !== "undefined") window.addEventListener("nado-lang", () => { try { renderWallet(dapp); } catch (e) {} });
}
export function wireWallet(dapp) {
  const st = (m) => alertBar(m);   // deposit/withdraw input errors → the prominent toast, not the quiet #status
  try { mountHeaderWallet(dapp); } catch (e) {}
  if ($("btnSignIn")) $("btnSignIn").onclick = () => dapp.signIn();
  if ($("btnDeposit")) $("btnDeposit").onclick = () => { const raw = nadoToRaw($("bankAmt").value); if (!raw) return st(_t("depositEnter", "Enter an amount to deposit.")); if (raw + 1000n > dapp.l1) return st(_t("depositShort", "Not enough in your L1 wallet ({bal} NADO).", { bal: rawToNado(dapp.l1) })); dapp.deposit(raw); };
  if ($("btnWithdraw")) $("btnWithdraw").onclick = () => { const raw = nadoToRaw($("bankAmt").value); if (!raw) return st(_t("withdrawEnter", "Enter an amount to withdraw.")); if (dapp.exec < raw) return st(_t("withdrawShort", "You only have {bal} NADO in the exec layer.", { bal: rawToNado(dapp.exec) })); dapp.withdraw(raw); };
  // BUY-IN / CASH-OUT BY AMOUNT. Until 2026-12-18 these were two % sliders ("60% · 3.2 NADO"): a player picked a fraction
  // of a balance they could not see and read the price second, and a user reported "tokens are represented in
  // percentages". Each action is now an AMOUNT in NADO (1 NADO = 1 token) with quick picks, beside its own button.
  // INVARIANT: no percentage anywhere on this surface — the number typed is the number sent.
  const bankInput = $("bankAmt");
  if (bankInput && !document.getElementById("buyAmt")) {
    const dep = $("btnDeposit"), wd = $("btnWithdraw");
    const oldRow = bankInput.closest(".row") || bankInput;
    const buyMax = () => dapp.l1 > _L1_FEE_RESERVE ? dapp.l1 - _L1_FEE_RESERVE : 0n;
    const WL = walletWords(dapp);
    if (dep) dep.textContent = WL.buyIn; if (wd) wd.textContent = WL.cashOut;
    // no row heading: the button beside the field already says what it does (a user called the card "way too much text")
    const mkRow = (inId, btn, picks) => {
      const box = document.createElement("div"); box.className = "needsig"; box.style.margin = "14px 0 0";   // bank controls: signed-in only
      // the amount + its unit + its button on ONE line (the field flexes, the button never wraps below it)
      const r = document.createElement("div"); r.style.cssText = "display:flex;gap:8px;align-items:center";
      const inp = document.createElement("input"); inp.id = inId; inp.inputMode = "decimal"; inp.autocomplete = "off"; inp.placeholder = "0";
      inp.style.cssText = "flex:1 1 auto;width:auto;min-width:0;margin:0";
      const unit = document.createElement("span"); unit.className = "mono dim"; unit.textContent = "NADO";
      r.appendChild(inp); r.appendChild(unit); if (btn) { btn.style.cssText = "flex:0 0 auto"; r.appendChild(btn); }
      const chips = document.createElement("div"); chips.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-top:6px";
      for (const [lab, val] of picks) {
        const c = document.createElement("button"); c.type = "button"; c.className = "ghost"; c.dataset.pick = lab;
        c.style.cssText = "padding:4px 12px;font-size:12px;min-height:0"; c.textContent = lab;
        c.onclick = () => { inp.value = val(); inp.focus(); };
        chips.appendChild(c);
      }
      const hint = document.createElement("div"); hint.className = "small dim"; hint.style.marginTop = "4px"; hint.id = inId + "M";
      box.appendChild(r); box.appendChild(chips); box.appendChild(hint);
      return box;
    };
    const bi = mkRow("buyAmt", dep, [["1", () => "1"], ["5", () => "5"], ["10", () => "10"], [_t("pickMax", "Max"), () => rawToNado(buyMax())]]);
    const co = mkRow("cashAmt", wd, [[_t("pickAll", "All"), () => rawToNado(dapp.exec)]]);
    // what is on its way: ONE line that stays until the balance shows it (the toast that used to say "submitted" faded in
    // seconds, and a user saw "nothing happens"). renderWallet draws it from dapp._balWatch.
    const pendEl = document.createElement("div"); pendEl.id = "bankPend"; pendEl.className = "hidden"; pendEl.setAttribute("role", "status");
    pendEl.style.cssText = "margin:12px 0 0;padding:10px 12px;border-radius:10px;border:1px solid var(--accent,#00ad93);font-weight:700;font-size:13px;color:var(--txt,#e6edf3);background:rgba(0,173,147,.08)";
    oldRow.insertAdjacentElement("afterend", co);
    oldRow.insertAdjacentElement("afterend", bi);
    oldRow.insertAdjacentElement("afterend", pendEl);
    oldRow.classList.add("hidden");   // the old amount+buttons row (its buttons moved into the rows above)
    // ...and its "Amount (NADO)" label, which now labels nothing (each field carries its own NADO unit)
    const oldLab = oldRow.previousElementSibling; if (oldLab && oldLab.tagName === "LABEL") oldLab.classList.add("hidden");
    const amtOf = (id) => nadoToRaw(document.getElementById(id).value || "");
    if (dep) dep.onclick = () => { const raw = amtOf("buyAmt"); if (!raw) return st(_t("depositEnter", "Enter an amount to deposit.")); if (raw + 1000n > dapp.l1) return st(_t("depositShort", "Not enough in your L1 wallet ({bal} NADO).", { bal: rawToNado(dapp.l1) })); dapp.deposit(raw); };
    if (wd) wd.onclick = () => { const raw = amtOf("cashAmt"); if (!raw) return st(_t("withdrawEnter", "Enter an amount to withdraw.")); if (dapp.exec < raw) return st(_t("cashOutShort", "You only have {bal} NADO playable.", { bal: rawToNado(dapp.exec) })); dapp.withdraw(raw); };
    try { renderWallet(dapp); } catch (e) {}
  }
}
// walletWords(dapp): the bank surface's words. Games buy in / cash out a PLAYABLE balance; an exchange deposits / withdraws a
// USABLE one (financeLabels). A page sets dapp.walletLabels before wireWallet; anything it leaves out is the game wording.
function walletWords(dapp) {
  return Object.assign({ buyIn: _t("buyIn", "Buy in"), cashOut: _t("cashOut", "Cash out"),
    buyHint: (n) => _t("buyHint", "{n} NADO in your wallet · 1 NADO buys 1 token", { n }),
    cashHint: (n) => _t("cashHint", "{n} NADO in tokens", { n }),
    pendIn: (n) => _t("pendBuy", "Buying {n} NADO of tokens… this usually takes under a minute.", { n }),
    pendOut: (n) => _t("pendCash", "Cashing out {n} NADO… this usually takes under a minute.", { n }),
    doneIn: (n, b) => _t("boughtN", "✓ Done: {n} NADO of tokens added. You now have {b}.", { n, b }) }, dapp.walletLabels || {});
}
// financeLabels(): the wallet row's words for an app that is NOT a game (DEX, Lend, NFT). "Buy in" / "Cash out" / "playable"
// tell a trader or a lender they are at a casino; these deposit to and withdraw from a USABLE balance. One translated set
// for every finance page (the DEX carried English-only literals until 2026-11-02). Set before wireWallet:
//   dapp.walletLabels = financeLabels();
export const financeLabels = () => ({ buyIn: _t("depositBtn", "Deposit"), cashOut: _t("withdrawBtn", "Withdraw"),
  buyHint: (n) => _t("depositHint", "{n} NADO in your wallet", { n }), cashHint: (n) => _t("usableHint", "{n} NADO usable here", { n }),
  pendIn: (n) => _t("pendDeposit", "Depositing {n} NADO… this usually takes under a minute.", { n }),
  pendOut: (n) => _t("pendWithdraw", "Withdrawing {n} NADO… this usually takes under a minute.", { n }),
  doneIn: (n, b) => _t("depositedN", "✓ Done: {n} NADO deposited. You now have {b} to use.", { n, b }) });
// renderWallet(dapp): the who/bal/l1bal header row; returns signedIn so render() can gate on it.
export function renderWallet(dapp) {
  const signedIn = !!dapp.me;
  const wc = $("walletcard"); if (wc) wc.classList.toggle("signed", signedIn);   // balances and bank controls show only once they mean something
  if ($("btnSignIn")) $("btnSignIn").classList.toggle("hidden", signedIn);
  if ($("who")) $("who").textContent = signedIn ? disp(dapp.me) : _t("notSignedIn", "not signed in");   // every game page shows this: English-only here is English in 17 languages
  const hw = document.getElementById("hdrWallet");
  if (hw) {
    hw.classList.toggle("in", signedIn);
    hw.innerHTML = signedIn ? `<span class="dot"></span>${esc(disp(dapp.me))}<span class="bal"> · ${esc(rawToNado(dapp.exec))} NADO</span>` : esc(_t("connectWallet", "Connect wallet"));
    hw.title = signedIn ? _t("hdrWalletIn", "Your wallet — click for balances, buy in and cash out") : _t("hdrWalletOut", "Sign in with your NADO wallet");
    hw.setAttribute("aria-label", hw.title);
  }
  if ($("bal")) $("bal").textContent = rawToNado(dapp.exec) + " NADO";
  if ($("l1bal")) $("l1bal").textContent = rawToNado(dapp.l1) + " NADO";
  const WL = walletWords(dapp);
  const bm = document.getElementById("buyAmtM"); if (bm) bm.textContent = WL.buyHint(rawToNado(dapp.l1));
  const cm = document.getElementById("cashAmtM"); if (cm) cm.textContent = WL.cashHint(rawToNado(dapp.exec));
  // the line that says a buy-in / cash-out is ON ITS WAY, from the click's return until the balance shows it
  // (INVARIANT: it is drawn from dapp._balWatch and nothing else, so it can never outlive the watch or contradict it)
  const pe = document.getElementById("bankPend"), w = dapp._balWatch;
  if (pe) {
    const on = !!(signedIn && w && w.amt);
    pe.classList.toggle("hidden", !on);
    if (on) { const n = rawToNado(BigInt(w.amt)); pe.innerHTML = '<span class="nd-spin" aria-hidden="true"></span> ' + esc(w.phase === "deposit" ? WL.pendIn(n) : WL.pendOut(n)); }
  }
  return signedIn;
}
// The faucet PRIZE TAPER — rank 1..5 shares of a game's daily faucet budget. MIRRORS scripts/operator/_faucet_rewards.py
// (SHARES + BUDGET); keep the two in sync so the displayed prize equals what the distributor actually pays.
export const FAUCET_TAPER = [0.40, 0.25, 0.15, 0.12, 0.08];
export const FAUCET_DAILY_RAW = 1_000_000_000;                       // per-game daily prize pool, raw (0.1 NADO)
export const faucetPrizeRaw = (rank) => (rank >= 1 && rank <= FAUCET_TAPER.length) ? Math.floor(FAUCET_DAILY_RAW * FAUCET_TAPER[rank - 1]) : 0;
const _prizeCell = (i) => { const raw = faucetPrizeRaw(i + 1);
  return raw ? '<td class="pos" style="color:var(--gold,#e3b341);white-space:nowrap">' + icon("trophy", 14) + " " + rawToNado(raw) + "</td>" : '<td class="dim">—</td>'; };
const _prizeHead = (prize) => prize ? "<th>" + _t("prizeCol", "Daily prize") + "</th>" : "";
const _prizeNote = (prize) => prize ? '<div class="small" style="margin-top:8px;color:var(--gold,#e3b341)">' + icon("trophy", 14) + " " + _t("prizeNote", "Top {k} each day win NADO from the faucet prize pool — paid automatically to the leaders.", { k: FAUCET_TAPER.length }) + "</div>" : "";
/* ---- ONE play-mode picker + ONE daily-challenge frame -------------------------------------------
 * Every game offers roughly the same three things — play for stakes, practise free against a bot, and
 * the free provable Daily Challenge that the faucet pays out on — but each one used to present them
 * differently: hamster had "Bet | Daily" tabs, battleship "Play | Daily", hexholm and scrapline a lone
 * button somewhere in the page, and the trio had no entry point at all. Same concepts, four shapes, so
 * a player who learned one game had to relearn the next. These two helpers own that surface instead.
 *
 * modeBar renders the picker; dailyFrame renders EVERYTHING around a daily challenge (the signed-out
 * pitch, the anchor-seeding wait, the score/post/replay footer, the verified board and the prize note),
 * leaving the game to supply only the part that is genuinely its own: the play area.
 * -------------------------------------------------------------------------------------------- */

/**
 * modeBar(el, modes, active, onChange) — the shared mode picker.
 * modes: [{key, label, icon?, hint?, badge?}]. Renders nothing for a single mode (no picker needed).
 */
// The picker/daily styling ships WITH the component. Each game page carries its own inline <style>, so
// shipping the CSS from here is what actually makes the surface identical everywhere — otherwise every
// game would re-declare it and drift again, which is the problem this is meant to end. Uses each page's
// own theme variables (with literal fallbacks) so it inherits the game's palette rather than fighting it.
let _modeCssDone = false;
function _modeCss() {
  if (_modeCssDone || typeof document === "undefined") return;
  _modeCssDone = true;
  const s = document.createElement("style");
  s.textContent = `
.modebar{display:flex;gap:8px;margin:0 0 12px;flex-wrap:wrap}
.modebar .modetab{flex:1 1 0;min-width:118px;background:var(--bg-elev);border:1px solid var(--border);
  border-radius:11px;padding:10px;font-weight:800;color:var(--txt-dim);font-family:inherit;font-size:14px;
  cursor:pointer;line-height:1.25;transition:background .15s ease,color .15s ease,border-color .15s ease}
.modebar .modetab:hover{color:var(--txt)}
/* the tab you are already on is not a button that does nothing — say so with the cursor too, or it reads
   as broken ("clicking Play for stakes does nothing") */
.modebar .modetab.on{cursor:default}
.modebar .modetab.on{background:linear-gradient(135deg,var(--accent),var(--accent-2));
  color:#04110a;border-color:transparent}
.modebar .mbadge{display:inline-block;margin-left:4px;padding:0 6px;border-radius:999px;font-size:10px;
  font-weight:800;background:rgba(0,0,0,.18);vertical-align:middle}
.dailyFoot{margin-top:12px}
.dailyScore b{font-size:15px;color:var(--gold,#e3b341)}
@media (max-width:420px){.modebar .modetab{min-width:0;font-size:13px;padding:9px 6px}}`;
  document.head.appendChild(s);
}

export function modeBar(el, modes, active, onChange) {
  if (!el) return;
  _modeCss();
  const list = (modes || []).filter(Boolean);
  if (list.length < 2) { el.innerHTML = ""; el.classList.add("hidden"); return; }
  el.classList.remove("hidden");
  el.className = (el.className.replace(/\bhidden\b/g, "") + " modebar").trim();
  el.innerHTML = list.map((m) =>
    '<button type="button" class="modetab' + (m.key === active ? " on" : "") + '" data-mode="' + esc(m.key) + '"'
    + ' aria-pressed="' + (m.key === active ? "true" : "false") + '"'
    + (m.hint ? ' title="' + esc(m.hint) + '"' : "") + ">"
    + esc(m.label)                                    // labels only: emoji icons render as boxes without an emoji font
    + (m.badge ? ' <span class="mbadge">' + esc(m.badge) + "</span>" : "") + "</button>").join("");
  el.querySelectorAll("[data-mode]").forEach((b) => {
    b.onclick = () => { if (b.dataset.mode !== active) onChange(b.dataset.mode); };
  });
}

/**
 * playModes({icon, play, practice, keep, extra}) — the mode set nearly every staked game wants:
 * "Play for stakes" plus a free "Practice" against the computer. Twelve games declared this by hand,
 * four of them byte-identical, and the same i18n key carried two different English fallbacks depending
 * on which game you read. Worse, each copy repeated the `keep: ["activeGame"]` decision — and when that
 * was wrong (it used to be `cards`, which force-shows) every one of the twelve displayed an empty board.
 * Building the shape here makes that class of mistake impossible to make per-game.
 *
 *   modes: playModes({ icon: "🃏", play: ["lobby", "play", "bankcard", "scoreboard"] })
 *
 * `extra` appends game-specific modes (scrapline's solo gauntlet, hexholm's daily island).
 */
export function playModes({ icon = "", play = [], practice = ["practice"],
                            keep = ["activeGame"], extra = [] } = {}) {
  const t = (k, d) => (typeof window !== "undefined" && window.t) ? window.t("sdk." + k, d) : d;
  return [
    { key: "play", icon, label: t("modePlay", "Play for stakes"),
      hint: t("modePlayHint", "Head-to-head for real NADO on the execution layer."),
      cards: play, keep },
    { key: "practice", icon: "", label: t("modePractice", "Practice"),
      badge: t("free", "free"),
      hint: t("modePracticeHint", "Play the computer in your browser — nothing on-chain."),
      cards: practice, keep },
    ...extra,
  ];
}

/**
 * installModes(dapp, o) — the WHOLE mode surface for a game in one call: the picker, which cards each
 * mode owns, the remembered choice, and ?mode= deep links.
 *
 * Every game had been doing this by hand (or not at all): a "practice" card parked below the staked one
 * with no way to switch, different tab markup per game, and no way to link someone straight to the free
 * mode. o.modes lists the modes with the card ids each one OWNS; a card no mode claims is always visible
 * (wallet, help, and so on), so a game only has to name the cards that actually differ.
 *
 * o: { slug?, modes: [{ key, icon?, label, badge?, hint?, cards: [elementId] }], onChange?(key) }
 * Returns { get(), set(key), apply() }. Call apply() at the end of your render so mode gating lands on
 * top of whatever the game just gated.
 */
export function installModes(dapp, o) {
  const slug = o.slug || String(dapp && dapp.app || "game").replace(/\W+/g, "").toLowerCase();
  const LS = "nado_" + slug + "_mode";
  const modes = (o.modes || []).filter(Boolean);
  const keys = modes.map((m) => m.key);
  let cur = (() => {
    try {
      const q = new URLSearchParams(location.search).get("mode");
      if (keys.includes(q)) return q;
      const v = localStorage.getItem(LS);
      return keys.includes(v) ? v : keys[0];
    } catch (e) { return keys[0]; }
  })();
  // The container lives directly under #status. It is re-seated on every apply() because games call
  // orderCards() after boot, which lifts the cards above anything already sitting there — without this
  // the picker silently sinks below the cards it switches between.
  function host() {
    let e = document.getElementById("modeBar");
    if (!e) { e = document.createElement("div"); e.id = "modeBar"; }
    // o.host: an element id to seat the bar in instead (the DEX puts its views in the header as nav tabs, #234); every
    // other app keeps the default spot under #status
    const h = o.host && document.getElementById(o.host);
    if (h) { if (e.parentNode !== h) h.appendChild(e); return e; }
    const ref = document.getElementById("status");
    if (ref && ref.parentNode && ref.nextSibling !== e) ref.parentNode.insertBefore(e, ref.nextSibling);
    else if (!e.parentNode) document.body.insertBefore(e, document.body.firstChild);
    return e;
  }
  // A mode declares two kinds of card:
  //   cards — the mode owns visibility outright: shown here, hidden in every other mode.
  //   keep  — the GAME owns visibility (an active-game panel exists only while a game is running); the
  //           mode hides it when you are somewhere else, but never forces it back on.
  // Without that second kind, gating force-SHOWS the panel, and because it runs after the game's own
  // render it overrides the game's decision to hide it — so twelve games displayed an empty board ("Pot —,
  // Status …, Your gear —") before any game had started, which reads as a broken page.
  const owned = new Set();
  modes.forEach((m) => {
    (m.cards || []).forEach((c) => owned.add(c));
    (m.keep || []).forEach((c) => owned.add(c));
  });
  function apply() {
    const pick = (k) => { cur = k; try { localStorage.setItem(LS, k); } catch (e) {} apply(); if (o.onChange) o.onChange(k); };
    modeBar(host(), modes, cur, pick);
    const g = {};
    owned.forEach((c) => { g[c] = false; });
    const m = modes.find((x) => x.key === cur);
    (m && m.cards || []).forEach((c) => { g[c] = true; });
    (m && m.keep || []).forEach((c) => { delete g[c]; });   // leave whatever the game decided
    gate(g);
  }
  // wrap(render): re-apply the mode gating after every render, and paint once now. Nine games each carried
  // the identical three lines to do this by hand —
  //     const _render0 = render;
  //     render = function () { _render0.apply(this, arguments); modes.apply(); };
  //     modes.apply();
  // — which is boilerplate a caller can only get wrong. `render = modes.wrap(render);` says the same thing.
  function wrap(renderFn) {
    const wrapped = function () { renderFn.apply(this, arguments); apply(); };
    apply();
    return wrapped;
  }
  return { get: () => cur, set: (k) => { if (keys.includes(k)) { cur = k; apply(); o.onChange && o.onChange(k); } }, apply, wrap };
}


/**
 * dailyFrame(dapp, o) — the shared Daily Challenge frame. The game passes its own play area as `body`
 * (an HTML string) and wires it in `wire`; everything else is identical across games so it lives here.
 *
 * o: { el, name, signedOut?, seeding?, loading?, ready, done, score, posted, body, wire?,
 *      onPost, onReplay, postLabel?, scoreLabel? }
 *   ready   — the day's anchor is resolved and the challenge is playable
 *   done    — the player has finished today's run (show the post/replay footer)
 *   posted  — the score already on-chain for today (null if not posted), so we never offer a re-post
 * Returns nothing; it owns el's innerHTML.
 */
export function dailyFrame(dapp, o) {
  const el = o.el; if (!el) return;
  _modeCss();
  const pitch = o.signedOut || _t("dailyPitch",
    "Sign in to play today's free {name} — no stake, provably fair, and the faucet pays the daily leaders automatically.",
    { name: o.name || _t("dailyName", "Daily Challenge") });
  if (!dapp.me) { el.innerHTML = '<div class="dim">' + pitch + "</div>"; return; }
  if (!o.ready) {
    el.innerHTML = '<div class="dim">' + (o.seeding || _t("dailySeeding",
      "Seeding today's challenge from the chain — this takes a moment the first time each day.")) + "</div>";
    return;
  }
  let h = String(o.body || "");
  if (o.done) {
    h += '<div class="dailyFoot">';
    h += '<div class="dailyScore"><b>' + (o.scoreLabel
      || _t("dailyScore", "Final score: {s}", { s: o.score })) + "</b></div>";
    if (o.posted != null) {
      h += '<div class="b ok mt" style="display:inline-block">'
        + _t("dailyPosted", "Posted to the board: {s}", { s: o.posted }) + "</div>";
    } else {
      h += '<button class="primary mt" id="sdkDailyPost" style="width:100%">'
        + (dapp.busy("post") ? confirmingLabel()
           : (o.postLabel || icon("trophy", 15) + " " + _t("dailyPost", "Post my score to the board"))) + "</button>";
    }
    h += '<button class="ghost mt" id="sdkDailyReplay" style="width:100%">'
      + _t("dailyReplay", "↺ Replay today (won't repost)") + "</button></div>";
  }
  el.innerHTML = h;
  if (typeof o.wire === "function") { try { o.wire(el); } catch (e) {} }
  const p = el.querySelector("#sdkDailyPost"); if (p && o.onPost) p.onclick = o.onPost;
  const r = el.querySelector("#sdkDailyReplay"); if (r && o.onReplay) r.onclick = o.onReplay;
}

// renderScore(el, board, me, empty): the shared win/loss leaderboard table.
export async function renderScore(el, board, me, empty, prize) {
  if (!el) return;
  if (!board.length) { el.innerHTML = '<span class="dim">' + (empty || "No settled games yet — be the first on the board.") + "</span>"; return; }
  const top = board.slice(0, 10); await resolveAliases(top.map((r) => r.addr));
  el.innerHTML = '<table class="score"><thead><tr><th>#</th><th>Player</th><th>W–L</th><th>Net</th>' + _prizeHead(prize) + '</tr></thead><tbody>'
    + top.map((r, i) => { const net = (r.net < 0 ? "-" : "+") + rawToNado(Math.abs(r.net)) + " NADO", you = r.addr === me;
        return '<tr' + (you ? ' class="me"' : "") + '><td>' + (i + 1) + '</td><td>' + disp(r.addr) + (you ? " (you)" : "") + '</td><td>W' + r.wins + "–L" + r.losses + '</td><td class="' + (r.net >= 0 ? "pos" : "neg") + '">' + net + "</td>" + (prize ? _prizeCell(i) : "") + "</tr>"; }).join("") + "</tbody></table>" + _prizeNote(prize);
}
// renderTopScores(el, rows, me, empty, scoreHead, prize, onPick): the shared HIGH-SCORE table template —
// rank/player/score, plus an optional WHEN column and click-to-REPLAY (renderScore is the win-loss/net-NADO
// sibling). rows: [{addr, score, tag?, ts?, day?, replay?}] already sorted best-first.
//   - a WHEN column appears when any row carries a ts or day (fmtWhen); boards without either look unchanged.
//   - onPick(row, i): if given, every row whose `replay` is not false becomes a clickable "▶ replay this run"
//     button. `replay` may be any handle the caller wants back (the entry, an id, …) — the SDK just returns
//     the row. Boards that can't reconstruct a given run set replay:false on that row and it stays inert.
export async function renderTopScores(el, rows, me, empty, scoreHead, prize, onPick) {
  if (!el) return;
  if (!rows.length) { el.innerHTML = '<span class="dim">' + (empty || _t("noScores", "No scores yet — be the first on the board.")) + "</span>"; return; }
  const top = rows.slice(0, 10); await resolveAliases(top.map((r) => r.addr));
  const showWhen = top.some((r) => (Number(r.ts) || 0) > 0 || (Number(r.day) || 0) > 0);
  const canPick = (r) => !!onPick && r.replay !== false;
  el.innerHTML = '<table class="score"><thead><tr><th>#</th><th>' + _t("player", "Player") + "</th><th>"
    + (scoreHead || _t("score", "Score")) + "</th>" + (showWhen ? "<th>" + _t("when", "When") + "</th>" : "")
    + _prizeHead(prize) + "</tr></thead><tbody>"
    + top.map((r, i) => { const you = r.addr === me, pick = canPick(r);
        const cls = [you ? "me" : "", pick ? "pick" : ""].filter(Boolean).join(" ");
        return "<tr" + (cls ? ' class="' + cls + '"' : "")
          + (pick ? ' data-pick="' + i + '" title="' + esc(_t("replayThis", "Replay this run")) + '"' : "")
          + '><td>' + (i + 1) + "</td><td>" + disp(r.addr) + (you ? " (you)" : "")
          + (pick ? ' <span class="dim">▶</span>' : "")
          + (r.tag ? ' <span class="dim">' + r.tag + "</span>" : "") + '</td><td class="pos">' + r.score + "</td>"
          + (showWhen ? '<td class="dim mono">' + esc(fmtWhen(r.ts, r.day)) + "</td>" : "")
          + (prize ? _prizeCell(i) : "") + "</tr>"; }).join("")
    + "</tbody></table>" + _prizeNote(prize);
  if (onPick) el.querySelectorAll("tr[data-pick]").forEach((tr) => { tr.style.cursor = "pointer";
    tr.onclick = () => { try { onPick(top[parseInt(tr.dataset.pick, 10)], parseInt(tr.dataset.pick, 10)); } catch (e) {} }; });
}
// scoreBump(stats, addr, net): accumulate one settled result into a leaderboard stats map.
export function scoreBump(stats, addr, net) {
  const x = stats[addr] || (stats[addr] = { addr, wins: 0, losses: 0, games: 0, net: 0 });
  x.games++; x.net += net; net >= 0 ? x.wins++ : x.losses++;
}
export const scoreSort = (stats) => Object.values(stats).sort((a, b) => (b.net - a.net) || (b.wins - a.wins));
// recentChips(el, items, icon, onSelect): "your tables/games" chips — never hides a placed bet; ⏳ until it lands.
// items: [{id, live, title?}] newest-first.
export function recentChips(el, items, onSelect, emptyMsg) {
  if (!el) return;
  el.innerHTML = items.length ? items.map((x) => '<button class="chip' + (x.live ? "" : " pending") + '" data-t="' + x.id + '"'
      + (x.live ? "" : ' title="' + _t("chipConfirmingTitle", "still confirming on-chain — your entry hasn't vanished") + '"') + ">" + (x.icon ? x.icon + " " : "") + "#" + x.id
      + (x.live ? (x.tag ? " · " + x.tag : "") : " · " + _t("chipConfirming", "confirming…")) + "</button>").join(" ")
    : '<span class="dim">' + (emptyMsg || _t("noGamesYet", "No games yet.")) + "</span>";
  el.querySelectorAll(".chip").forEach((b) => b.onclick = () => onSelect(parseInt(b.dataset.t, 10)));
}
// statusLabel(pend, ok, err, extra): the shared post-redirect status line. Games pass extra phase labels.
export function statusLabel(pend, ok, err, extra) {
  const labels = Object.assign({ connect: _t("connect", "Signed in."), deposit: _t("deposit", "Buy-in submitted — confirming…"),
    open: _t("open", "Table opening — confirming…"), bet: _t("bet", "Bet placed — confirming…"), join: _t("join", "Joining — confirming…"),
    settle: _t("settle", "Collecting — confirming on-chain (~1 min)…"), fund: _t("fund", "Topping up…"), close: _t("close", "Closing…"),
    resolve: _t("resolve", "Rolling out — confirming…"), cancel: _t("cancel", "Cancelling…"), withdraw: _t("withdraw", "Cash-out submitted."),
    bridge_claim: _t("cashClaimSent", "Cash-out claim sent — confirming…") }, extra || {});
  return ok ? (labels[pend && pend.phase] || _t("submitted", "Submitted.")) : _t("rejected", "Rejected") + (err ? ": " + err : ".");
}
// confirmingLabel(): the ONE ⏳ label for a button whose action is click-pending/confirming on-chain, so
// every game's disabled state reads identically. Pattern: btn.disabled = dapp.busy(phase, k, v); if so,
// btn.textContent = confirmingLabel() (optionally confirmingLabel(origLabel) to keep the verb visible).
export const confirmingLabel = (verb) => (verb ? verb + " — " : "") + _t("confirmingBtn", "confirming on-chain…");

// ---- the shared auto-rolling table schema (roulette / video-table games) -------------------
// NOTE: the banked-table reader lives in ONE place — BankedGame (static/bankedgame.js): `bg.read(sto, t)` and
// `bg.ids(sto)`. Every house game (roulette, slots) uses it; there is no second
// table reader here.

// ---- sticky inputs: what the player typed survives the wallet round-trip and the next turn --------
// stickyInputs(dapp, ids): per-game localStorage memory for bet/stake/amount fields — a 0.001-NADO bet
// typed once stays there for every following turn. The static value="1" defaults only apply until the
// player first types; an emptied field clears the memory (back to the default next load).
export function stickyInputs(dapp, ids) {
  const key = "nado_" + dapp.app.replace(/\W+/g, "").toLowerCase() + "_inputs";
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(key) || "{}"); } catch {}
  for (const id of ids) {
    const el = $(id); if (!el) continue;
    if (saved[id] != null && saved[id] !== "") el.value = saved[id];
    el.addEventListener("input", () => {
      if (el.value === "") delete saved[id]; else saved[id] = el.value;
      try { localStorage.setItem(key, JSON.stringify(saved)); } catch (e) { /* quota */ }
    });
  }
}

// ---- Share (Web Share API -> clipboard fallback), with button feedback ---------------------------
// THE one share implementation (user directive: every share goes through this — never hand-roll
// navigator.share/clipboard). Native share sheet where available; else copy the url + button feedback.
export async function share(url, text, btn, title) {
  if (navigator.share) { try { await navigator.share({ title: title || "NADO", text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
  let ok = false; try { await navigator.clipboard.writeText(url); ok = true; } catch {}
  if (btn) {
    if (!btn.dataset.shareLabel) btn.dataset.shareLabel = btn.textContent;
    btn.textContent = ok ? _t("copied", "Copied ✓") : _t("copyFailed", "copy failed — use the link above");
    setTimeout(() => (btn.textContent = btn.dataset.shareLabel), 1400);
  }
}
// shareInvite(kind, id, text, qrpx): the ONE invite block every game shows — populate #shareLink, render
// #shareQR, and wire #btnShare, all from the active game/table id. Guards the empty-field case: a null id
// clears the link + hides the QR instead of leaving a stale/blank input. kind is "game" or "table".
export function shareInvite(kind, id, text, qrpx = 200) {
  const link = $("shareLink"), btn = $("btnShare");
  if (id == null) { if (link) link.value = ""; drawQR($("shareQR"), $("shareQRNote"), "", qrpx); return ""; }
  const url = base() + "/?" + kind + "=" + id;
  if (link) link.value = url;
  drawQR($("shareQR"), $("shareQRNote"), url, qrpx);
  if (btn) btn.onclick = () => share(url, text || ("Join me on NADO: " + url), btn);
  return url;
}

// ---- the wallet-backed dApp session --------------------------------------------------------------
// ---- searchable picker: a modern token/market selector that ENHANCES a native <select> ----------------
// The <select> stays in the DOM and remains the single source of truth (every existing .value read and
// .onchange keeps working, and with no JS the page still functions). It is hidden visually and driven by a
// button + panel with type-to-search, arrow-key navigation and click-away — what a trader expects, and
// what a bare dropdown cannot do once there are more than a handful of tokens.
const _pickers = [];
let _pickCssDone = false;
// Injected at module load, not on first use: the point is to be in place BEFORE the first paint, so a
// select never flashes as an operating-system control while the page is still starting up.
if (typeof document !== "undefined") queueMicrotask(() => { try { _pickCss(); } catch (e) {} });
export function enhanceSelect(sel, { searchPlaceholder = "Search", icon = true } = {}) {
  if (!sel || sel.dataset.enhanced || sel.classList.contains("plain")) return null;
  _pickCss();
  if (!sel.options.length) return null;
  sel.dataset.enhanced = "1";
  sel.classList.add("enhanced");
  const wrap = document.createElement("div");
  wrap.className = "pick";
  // inherit only the LAYOUT the page gave the select (width, flex, margins) — never its border, background,
  // padding or radius: the .pickbtn inside draws those, and copying them drew a second outline around it
  for (const k of ["width", "maxWidth", "minWidth", "flex", "flexBasis", "flexGrow", "flexShrink", "margin", "marginTop", "marginBottom", "marginLeft", "marginRight", "alignSelf"])
    if (sel.style[k]) wrap.style[k] = sel.style[k];
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(sel);
  const btn = document.createElement("button");
  btn.className = "pickbtn"; btn.type = "button";
  btn.innerHTML = `<span class="lab"></span><span class="car">▼</span>`;
  const panel = document.createElement("div");
  panel.className = "pickpanel pickhidden";
  panel.innerHTML = `<input type="text" placeholder="${esc(searchPlaceholder)}" autocomplete="off"><div class="picklist"></div>`;
  wrap.appendChild(btn); wrap.appendChild(panel);
  const search = panel.querySelector("input"), list = panel.querySelector(".picklist");
  let cursor = -1;
  const label = () => { const o = sel.options[sel.selectedIndex];
    btn.querySelector(".lab").textContent = o ? o.text : "—"; };
  const rows = () => [...list.querySelectorAll(".pickrow")];
  function draw() {
    const q = search.value.trim().toLowerCase();
    const opts = [...sel.options].filter((o) => !q || o.text.toLowerCase().includes(q) || String(o.value).toLowerCase().includes(q));
    list.innerHTML = opts.length ? opts.map((o) => {
      const [head, ...rest] = o.text.split(" — ");
      // initials are UNICODE letters: "Čeština" is "ČE", not "ET" (the old ASCII-only strip dropped the Č)
      const badge = icon ? `<span class="dot">${esc([...(head || "?")].filter((c) => /[\p{L}\p{M}\p{N}]/u.test(c)).slice(0, 2).join("").toUpperCase() || "?")}</span>` : "";
      return `<div class="pickrow${o.value === sel.value ? " sel" : ""}" data-v="${esc(o.value)}">${badge}
        <span class="txt"><span class="t1">${esc(head)}</span>${rest.length ? `<span class="t2">${esc(rest.join(" — "))}</span>` : ""}</span>
        ${o.value === sel.value ? '<span class="tick">✓</span>' : ""}</div>`;
    }).join("") : `<div class="pickempty">nothing matches “${esc(search.value)}”</div>`;
    cursor = rows().findIndex((r) => r.classList.contains("sel"));
    rows().forEach((r) => { r.onclick = () => choose(r.getAttribute("data-v")); });
  }
  function choose(v) { sel.value = v; label(); close(); sel.dispatchEvent(new Event("change", { bubbles: true })); }
  function open() {
    _pickers.forEach((p) => p !== api && p.close());
    // open toward the side that has room: a picker at the right edge of a header must not run off-screen
    // and drag the whole page into a horizontal scroll
    const rw = wrap.getBoundingClientRect(), pw = Math.min(320, window.innerWidth * 0.86);
    if (rw.left + pw > window.innerWidth - 8) { panel.style.left = "auto"; panel.style.right = "0"; } else { panel.style.left = "0"; panel.style.right = "auto"; }
    panel.classList.remove("pickhidden"); search.value = ""; draw();
    setTimeout(() => search.focus(), 0);
  }
  function close() { panel.classList.add("pickhidden"); }
  function move(d) {
    const rs = rows(); if (!rs.length) return;
    cursor = (cursor + d + rs.length) % rs.length;
    rs.forEach((r, i) => r.classList.toggle("on", i === cursor));
    rs[cursor].scrollIntoView({ block: "nearest" });
  }
  btn.onclick = (e) => { e.preventDefault(); panel.classList.contains("pickhidden") ? open() : close(); };
  search.oninput = draw;
  search.onkeydown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter") { e.preventDefault(); const r = rows()[cursor] || rows()[0]; if (r) choose(r.getAttribute("data-v")); }
    else if (e.key === "Escape") { e.preventDefault(); close(); btn.focus(); }
  };
  const api = { refresh: label, close, el: wrap };
  _pickers.push(api); label();
  return api;
}
// INVARIANT: the SDK imports without a DOM (node tests import it), so page-only wiring is guarded like _pickCss
if (typeof document !== "undefined") document.addEventListener("click", (e) => {   // click-away closes whichever panel is open
  _pickers.forEach((p) => { if (!p.el.contains(e.target)) p.close(); });
});

// The picker's own stylesheet, injected once per page. It lives here rather than in every game's inline
// <style> for the same reason the theme does: one definition, and a page gets it by loading the SDK.
function _pickCss() {
  if (_pickCssDone || typeof document === "undefined") return;
  _pickCssDone = true;
  const s = document.createElement("style");
  s.id = "nadoPickCSS";
  s.textContent = `
  .pick{position:relative;display:inline-block;min-width:0;max-width:100%}
  /* A PHONE-WIDTH HEADER WRAPS (2026-09-29 page walk: 8 game pages 7-66 px wider than a 412 px screen). Every game
     docks the language picker and the wallet button into one non-wrapping flex header beside the logo, title and
     "All apps"; at phone width they ran off the right edge. They take a second row instead. */
  header:has(.pick),header:has(#hdrWallet){flex-wrap:wrap;row-gap:8px}
  .seg{position:relative}
  select.enhanced{position:absolute!important;opacity:0!important;pointer-events:none!important;
    width:100%;height:100%;left:0;top:0;margin:0;padding:0;border:0}
  .pickbtn{display:flex;align-items:center;gap:8px;width:100%;justify-content:space-between;font:inherit;
    background:var(--bg,#0b0f14);border:1px solid var(--border,#243140);color:var(--txt,#e6edf3);
    border-radius:11px;padding:10px 12px;font-weight:700;font-size:13.5px;cursor:pointer;text-align:left}
  .pickbtn:hover{border-color:var(--accent,#00ad93)}
  .pickbtn .car{color:var(--faint,#5d6b7a);font-size:10px;flex:0 0 auto}
  .pickbtn .lab{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
  .pickpanel{position:absolute;z-index:60;top:calc(100% + 6px);left:0;min-width:min(320px,86vw);max-width:calc(100vw - 24px);
    background:var(--elev2,#1a232e);border:1px solid var(--border,#243140);border-radius:12px;
    box-shadow:0 16px 40px rgba(0,0,0,.55);padding:8px}
  .pickpanel input{width:100%;font:inherit;font-size:13px;padding:9px 10px;margin-bottom:6px;border-radius:9px;
    background:var(--bg,#0b0f14);color:var(--txt,#e6edf3);border:1px solid var(--border,#243140)}
  .pickpanel input:focus{outline:none;border-color:var(--accent2,#00c9a7)}
  .picklist{max-height:290px;overflow:auto}
  .pickrow{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:9px;cursor:pointer;font-size:13.5px}
  .pickrow{position:relative;transition:background .1s}
  .pickrow:hover{background:rgba(255,255,255,.05)}
  .pickrow.on{background:rgba(0,173,147,.16);box-shadow:inset 0 0 0 1px rgba(0,201,167,.45)}
  .pickrow.sel{background:rgba(0,173,147,.22)}
  .pickrow.sel .t1{color:var(--accent2,#00c9a7)}
  .pickrow.sel::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:3px;
    background:var(--accent2,#00c9a7)}
  .pickrow.sel .dot{border-color:var(--accent,#00ad93);color:var(--accent2,#00c9a7)}
  .pickrow .tick{margin-left:auto;color:var(--accent2,#00c9a7);font-weight:800;flex:0 0 auto}
  .pickrow .dot{width:26px;height:26px;border-radius:50%;flex:0 0 auto;display:grid;place-items:center;
    background:var(--elev,#131a23);border:1px solid var(--border,#243140);font-size:11px;font-weight:800;color:var(--accent2,#00c9a7)}
  .pickrow .txt{min-width:0;flex:1 1 auto}
  .pickrow .t1{display:block;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .pickrow .t2{display:block;margin-top:1px;font-size:11.5px;color:var(--faint,#5d6b7a);overflow:hidden;
    text-overflow:ellipsis;white-space:nowrap}
  .pickempty{padding:14px 10px;color:var(--faint,#5d6b7a);font-size:12.5px;text-align:center}
  .seg{display:flex;border:1px solid var(--border,#243140);border-radius:11px;overflow:hidden}
  .seg button{flex:1 1 0;border:0;border-radius:0;font:inherit;background:var(--bg,#0b0f14);
    color:var(--dim,#93a1b0);font-size:13px;padding:10px 12px;cursor:pointer}
  .seg button.on{background:linear-gradient(135deg,var(--accent,#00ad93),var(--accent2,#00c9a7));color:#04110a;font-weight:800}
  .pickhidden{display:none!important}
  /* Until a select is enhanced (and if JS never runs at all) it should still look like the rest of the
     app rather than an OS control — same surface, same border, same caret. */
  select:not(.enhanced):not(.plain){-webkit-appearance:none;appearance:none;font:inherit;font-size:13.5px;
    font-weight:700;color:var(--txt,#e6edf3);background-color:var(--bg,#0b0f14);
    border:1px solid var(--border,#243140);border-radius:11px;padding:10px 34px 10px 12px;cursor:pointer;
    background-image:linear-gradient(45deg,transparent 50%,var(--faint,#5d6b7a) 50%),
      linear-gradient(135deg,var(--faint,#5d6b7a) 50%,transparent 50%);
    background-position:calc(100% - 18px) 50%,calc(100% - 12px) 50%;
    background-size:6px 6px,6px 6px;background-repeat:no-repeat}
  select:not(.enhanced):not(.plain) option{background:var(--elev2,#1a232e);color:var(--txt,#e6edf3)}`;
  document.head.appendChild(s);
}

// enhanceSelects(root): upgrade every <select> under `root`. A two-option select becomes a segmented
// switch, anything longer becomes a searchable panel; add class="plain" to opt a select out. Idempotent,
// so it is safe to call again after a render adds more.
export function enhanceSelects(root = document) {
  if (typeof document === "undefined") return;
  root.querySelectorAll("select:not([data-enhanced])").forEach((sel) => {
    if (sel.multiple || sel.size > 1) return;
    if (sel.options.length === 2 && !sel.classList.contains("searchable")) enhanceToggle(sel);
    else enhanceSelect(sel);
  });
  refreshPickers();
}
// Keep every picker's button label in step with its select, including lists that are refilled by a poll.
export function refreshPickers() { _pickers.forEach((p) => { try { p.refresh(); } catch (e) {} }); }
// Most option lists on these pages arrive from a fetch, so one pass at load would miss them. The sweep is
// idempotent (each select is marked once) and only touches selects that are still unenhanced.
let _pickSweep = null;
export function autoEnhanceSelects() {
  if (typeof document === "undefined" || _pickSweep) return;
  _pickCss();
  const run = () => { try { enhanceSelects(); } catch (e) {} };
  run();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  // NO NATIVE FLASH (operator 2026-09-29: the wallet's account selector "switching basic to advanced style, very
  // distracting"). A select built after load showed its operating-system look until the 1.2 s sweep below caught it —
  // and the account bar is rebuilt on every wallet refresh, so it flickered basic -> styled each time. A
  // MutationObserver callback runs before the next paint, so a select (or the options a fetch fills in) is enhanced
  // before anyone sees it. The sweep stays as the fallback for anything the observer cannot see.
  try {
    const touchesSelect = (n) => n && n.nodeType === 1 && (n.tagName === "SELECT" || n.tagName === "OPTION" || (n.querySelector && n.querySelector("select")));
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.target && (m.target.tagName === "SELECT" || [...m.addedNodes].some(touchesSelect))) { run(); return; }
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  _pickSweep = setInterval(run, 1200);
}

// a two-choice dropdown reads better as a segmented switch
export function enhanceToggle(sel) {
  if (!sel || sel.dataset.enhanced || sel.classList.contains("plain") || sel.options.length !== 2) return;
  _pickCss();
  sel.dataset.enhanced = "1"; sel.classList.add("enhanced");
  const wrap = document.createElement("div");
  wrap.className = "seg"; wrap.style.cssText = sel.style.cssText;
  sel.parentNode.insertBefore(wrap, sel); wrap.appendChild(sel);
  const btns = [...sel.options].map((o) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = o.text;
    b.onclick = (e) => { e.preventDefault(); sel.value = o.value; sync(); sel.dispatchEvent(new Event("change", { bubbles: true })); };
    wrap.appendChild(b); return b;
  });
  function sync() { btns.forEach((b, i) => b.classList.toggle("on", sel.options[i].value === sel.value)); }
  sync();
}

// ---- file drop: an upload zone that ENHANCES a native <input type="file"> ----------------------------
// The operating-system file button ("Choose file · No file chosen", in the OS language, not the page's) is
// what the NFT page first shipped, and an objkt-style mint page needs a drop target with a preview instead
// (operator 2026-11-01: "did you really have to use a system default picker?"). Same shape as enhanceSelect:
// the input stays in the DOM, hidden, so a page with no JS still has a working control. Click, Enter/Space,
// drag-and-drop and paste all end in onFile(file, api). A drop or a paste bypasses the input's `accept`, so
// the zone re-checks accept itself.
// api: busy(pct, text) shows progress (pct null = indeterminate), done(html, name) shows the result with
// Replace/Remove, reset() returns to the empty zone. opts.onRemove runs when the user removes the file.
export function enhanceFile(input, { onFile, onRemove, hint = "" } = {}) {
  if (!input || input.dataset.enhanced) return null;
  _fileCss();
  input.dataset.enhanced = "1";
  input.classList.add("enhanced");
  const wrap = document.createElement("div");
  wrap.className = "fdrop"; wrap.tabIndex = 0; wrap.setAttribute("role", "button");
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  const box = document.createElement("div");
  wrap.appendChild(box);
  const empty = () => `<div class="fdicon">${icon("arrowUp", 20)}</div>
    <div class="fdt1">${esc(_t("fileDrop", "Drag and drop a file here, or click to browse"))}</div>
    ${hint ? `<div class="fdt2">${esc(hint)}</div>` : ""}`;
  let state = "empty";
  const api = {
    el: wrap,
    reset() { state = "empty"; wrap.classList.remove("busy", "has"); box.innerHTML = empty(); input.value = ""; },
    busy(pct, text) {
      state = "busy"; wrap.classList.add("busy"); wrap.classList.remove("has");
      const w = pct == null ? "" : `style="width:${Math.max(2, Math.min(100, Math.round(pct)))}%"`;
      box.innerHTML = `<div class="fdt1">${esc(text || "")}</div>
        <div class="fdbar${pct == null ? " ind" : ""}"><i ${w}></i></div>`;
    },
    done(html, name) {
      state = "done"; wrap.classList.remove("busy"); wrap.classList.add("has");
      box.innerHTML = `<div class="fdprev">${html || ""}</div>
        <div class="fdrow"><span class="fdname">${esc(name || "")}</span>
        <button type="button" class="fdbtn" data-fd="replace">${esc(_t("fileReplace", "Replace"))}</button>
        <button type="button" class="fdbtn" data-fd="remove">${esc(_t("fileRemove", "Remove"))}</button></div>`;
    },
  };
  // a drop or a paste skips the browser's accept filter: "image/*", "image/png" and ".glb" forms all count
  const accepted = (f) => {
    const acc = (input.accept || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!acc.length) return true;
    const type = (f.type || "").toLowerCase(), name = (f.name || "").toLowerCase();
    return acc.some((a) => a.startsWith(".") ? name.endsWith(a) : a.endsWith("/*") ? type.startsWith(a.slice(0, -1)) : type === a);
  };
  const take = (f) => {
    if (!f || state === "busy") return;
    if (!accepted(f)) return notify(_t("fileType", "This kind of file is not accepted here."));
    if (onFile) onFile(f, api);
  };
  input.onchange = () => { take(input.files && input.files[0]); input.value = ""; };
  wrap.onclick = (e) => {
    const b = e.target.closest && e.target.closest("[data-fd]");
    if (b) { e.preventDefault(); e.stopPropagation();
      if (b.dataset.fd === "remove") { api.reset(); if (onRemove) onRemove(); return; } }
    // with a result showing, only Replace opens the browser: a click on the preview (a video's controls) must not
    if (state === "done" && !b) return;
    if (state !== "busy" && e.target !== input) input.click();
  };
  wrap.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === wrap) { e.preventDefault(); if (state !== "busy") input.click(); } };
  // dragleave fires when the pointer crosses into a child, so the highlight counts enters and leaves
  let depth = 0;
  wrap.ondragenter = (e) => { e.preventDefault(); depth++; wrap.classList.add("over"); };
  wrap.ondragover = (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "copy"; };
  wrap.ondragleave = () => { if (--depth <= 0) { depth = 0; wrap.classList.remove("over"); } };
  wrap.ondrop = (e) => { e.preventDefault(); depth = 0; wrap.classList.remove("over");
    take(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]); };
  // paste anywhere on the page while the zone is on screen (a screenshot straight from the clipboard); the
  // listener removes itself once a re-render has detached the zone
  const onPaste = (e) => {
    if (!wrap.isConnected) return document.removeEventListener("paste", onPaste);
    const f = e.clipboardData && e.clipboardData.files && e.clipboardData.files[0];
    if (f) { e.preventDefault(); take(f); }
  };
  document.addEventListener("paste", onPaste);
  api.reset();
  return api;
}
let _fileCssDone = false;
function _fileCss() {
  if (_fileCssDone || typeof document === "undefined") return;
  _fileCssDone = true;
  const s = document.createElement("style");
  s.id = "nadoFileCSS";
  s.textContent = `
  input.enhanced[type=file]{position:absolute!important;width:1px!important;height:1px!important;opacity:0!important;pointer-events:none!important}
  .fdrop{position:relative;border:1.5px dashed var(--border,#243140);border-radius:14px;background:var(--bg,#0b0f14);
    padding:26px 16px;text-align:center;cursor:pointer;transition:border-color .15s,background .15s;outline:none}
  .fdrop:hover,.fdrop:focus-visible{border-color:var(--accent,#00ad93)}
  .fdrop.over{border-color:var(--accent2,#00c9a7);background:rgba(0,173,147,.10)}
  .fdrop.busy{cursor:progress}
  .fdrop.has{border-style:solid;padding:12px;cursor:default}
  .fdicon{width:44px;height:44px;margin:0 auto 10px;border-radius:50%;display:grid;place-items:center;font-size:20px;
    color:var(--accent2,#00c9a7);background:var(--elev2,#1a232e);border:1px solid var(--border,#243140)}
  .fdt1{font-weight:700;font-size:14px;color:var(--txt,#e6edf3)}
  .fdt2{margin-top:4px;font-size:12px;color:var(--faint,#5d6b7a)}
  .fdbar{height:6px;margin:12px auto 0;max-width:320px;border-radius:6px;background:var(--elev2,#1a232e);overflow:hidden}
  .fdbar i{display:block;height:100%;width:2%;border-radius:6px;transition:width .2s;
    background:linear-gradient(90deg,var(--accent,#00ad93),var(--accent2,#00c9a7))}
  .fdbar.ind i{width:35%;animation:fdInd 1.1s ease-in-out infinite}
  @keyframes fdInd{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}
  .fdprev img,.fdprev video{display:block;max-width:100%;max-height:360px;margin:0 auto;border-radius:10px;background:var(--elev2,#1a232e)}
  .fdprev audio{width:100%}
  .fdrow{display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap}
  .fdname{flex:1 1 auto;min-width:0;text-align:left;font-size:12.5px;color:var(--dim,#93a1b0);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .fdbtn{font:inherit;font-size:12.5px;font-weight:700;padding:6px 12px;border-radius:9px;cursor:pointer;
    background:var(--elev2,#1a232e);color:var(--txt,#e6edf3);border:1px solid var(--border,#243140)}
  .fdbtn:hover{border-color:var(--accent2,#00c9a7)}`;
  document.head.appendChild(s);
}


// The sweep starts as soon as this module runs. dapp.init() also calls it, but init awaits the crypto
// bundle first, which is long after the user can see (and click) the page.
if (typeof document !== "undefined") queueMicrotask(() => { try { autoEnhanceSelects(); } catch (e) {} });

export class NadoDapp {
  constructor({ cid, app, ns = "default" }) {
    this.cid = cid; this.app = app; this.ns = ns;
    const slug = app.replace(/\W+/g, "").toLowerCase();
    // "_v2": the format-2 session key (gen 28). A LITERAL now that the format is not a switch — changing it signs every
    // player out of every game. INVARIANT: keep it byte-identical.
    this.LS_ME = "nado_" + slug + "_me_v2"; this.LS_P = "nado_" + slug + "_pending"; this.LS_INVITE = "nado_" + slug + "_invite";
    this.LS_CLICK = "nado_" + slug + "_clickpend";   // the click-time pending registry (see busy/pending)
    this.LS_AUTOCOLLECT = "nado_" + slug + "_autocollect";   // opt-out flag for auto-collect (default ON)
    this._autoTried = new Map();   // settle key -> last attempt ms (stops a rejected settle machine-gunning,
                                   // but lets a DROPPED one retry — fire-once-per-session stalled flows for
                                   // minutes until a manual reload)
    this._bgOff = false;      // learned this session: the wallet can't background-sign at all (locked / bg off / untrusted) → always redirect
    this._bgValueUI = false;  // learned: staked calls need a manual confirm here → redirect them directly (value-free still backgrounds)
    this._stakeMode = "amount";   // bet slider: "amount" = user typed a NADO figure; "pct" = user set a % of the table max
    this.me = this._healMe();
    this.exec = 0n; this.l1 = 0n; this.cursor = null; this.now = null;
    this.LS_BW = "nado_" + slug + "_balwatch";   // a buy-in / cash-out on its way survives a reload (the line stays until it lands)
    this._balWatch = null; try { const w = JSON.parse(localStorage.getItem(this.LS_BW) || "null"); if (w && w.amt && Date.now() - (w.ts || 0) < BANK_WATCH_MS) this._balWatch = w; } catch (e) {}
    this._healedMe = false;   // whether the stored session address has been checked against the current format
    // Capture a wallet return (?ok=1&addr=…) SYNCHRONOUSLY at construction — before any early render() can
    // canonicalise the URL via reflectUrl() and wipe these params. _handleReturn() (in init, after the game has
    // wired onReturn) then applies the stashed result. Games that render before init (e.g. for an instant grid)
    // used to lose the sign-in this way. Only consumes a REAL return (ok present) — a plain ?game= invite is left intact.
    this._ret = this._captureReturn();
    this._inviteFn = null;   // a followed share-link's join intent — sticky until the join actually commits
    this._inviteExec = null; // exec balance at last invite attempt, so a landed deposit can re-fire the join
    // online: null = never reached the chain API yet (first load), true = last read OK, false = last read
    // FAILED (node restarting / network). Games must consult this before claiming something "isn't on-chain" —
    // a chain hiccup must never be misreported as a vanished table/bet (that's exactly what a rug feels like).
    this.online = null;
    this._onReturn = null;
    this._bh = {};        // height -> block hash hex (BLOCKHASH randomness cache; provisional or finalized)
    this._bhFinal = {};   // height -> 1 once its FINALIZED hash is cached (a frozen value; provisional stays re-checkable)
    this._bc = {};        // epoch -> exec BEACON hex (finalized only; frozen once cached)
    this.inflight = null;   // a submitted-but-not-yet-confirmed action (see busy())
    // Sign-in must work the INSTANT the page shows the button — it's a pure wallet redirect, no crypto
    // needed. Games wire the rest post-init(); if this ran only there, the button is dead for the whole
    // module-load + crypto window (seconds on a loaded node) and users read the silence as "stuck".
    const sb = document.getElementById("btnSignIn");
    if (sb) sb.onclick = () => this.signIn();
  }
  // blockHashes(heights, {fast}): fetch + CACHE L1 block hashes for these heights (from /exec/blockhash),
  // so a beacon game can compute the same result the contract will. bh(h) reads the cache (hex|null|undefined).
  // DEFAULT = FINALIZED hashes (immutable) — required for HIDDEN info (a hand only its player may see): a pre-finality
  // hash that reorged would silently show a different hand at showdown. fast:true opts into the PROVISIONAL
  // (pre-finality) tail — only for PUBLIC, on-chain-VALIDATED randomness (wheel spins): a reorg there just
  // reverts the settling tx (a visible retry), never silent unfairness. fast cuts the reveal wait from
  // ~FINALITY_DEPTH (~90s) to ~one block (~6-18s). A fast (unfinal) hash is cached but re-checked (it can
  // still change), so we never freeze a provisional value.
  async blockHashes(heights, opts) {
    const fast = !!(opts && opts.fast);
    const need = [...new Set(heights)].filter((h) => this._bh[h] === undefined || (fast && !this._bhFinal[h]));
    if (need.length) {
      try {
        const url = base() + "/exec/blockhash?ns=" + this.ns + (fast ? "&provisional=1" : "") + "&heights=" + need.join(",");
        const j = await (await fetch(url, { cache: "no-store" })).json();
        for (const h of need) {
          const v = j.hashes && j.hashes[String(h)];
          if (v) { this._bh[h] = v; if (!fast) this._bhFinal[h] = 1; }   // mark finalized values as frozen
        }
      } catch {}
    }
    return this._bh;
  }
  bh(h) { return this._bh[h]; }
  // beacons(epochs): fetch + CACHE the exec BEACON of these epochs (from /exec/beacon, finalized only — a beacon
  // never changes once final), so a banked game derives the outcome its contract will: a seat bound to beacon epoch
  // gb resolves from chainResultAlg(dapp.bc(gb), "0", salt, mod) == the VM's HASH(BEACON(gb) + salt). bc(e) reads
  // the cache (hex|undefined).
  async beacons(epochs) {
    const need = [...new Set(epochs)].filter((e) => e && this._bc[e] === undefined);
    if (need.length) {
      try {
        const url = base() + "/exec/beacon?ns=" + this.ns + "&epochs=" + need.slice(0, 64).join(",");
        const j = await (await fetch(url, { cache: "no-store" })).json();
        for (const e of need) { const v = j.beacons && j.beacons[String(e)]; if (v) this._bc[e] = v; }
      } catch {}
    }
    return this._bc;
  }
  bc(e) { return this._bc[e]; }
  /**
   * horizonVerdict(pin, horizon) -> "settle" | "refund" | "wait" — for a stake whose outcome is pinned to
   * block `pin`, in a contract that accepts a permissionless refund once `pin + horizon < cursor`.
   *
   * WHY THIS IS SHARED. The outcome resolves from BHASH(pin), and the node keeps only the most recent
   * ~20000 finalized hashes. Once `pin` falls out of that ring the outcome can never be derived again and
   * the stake would be locked forever — which is why every banked contract carries a refund op
   * (reclaim / claim / reap), legal at `pin + horizon`.
   *
   * THE TRAP THIS EXISTS TO CLOSE: the contract's horizon (18000) is SMALLER than the node's retention
   * (~20000). For those ~2000 blocks — about three hours — the refund is already legal while the hash is
   * still readable and the bet still SETTLES NORMALLY. A client that decides on "the contract would accept
   * a refund" therefore converts a WINNING bet into a stake refund, and does it automatically wherever
   * auto-collect is on. Four games hand-rolled this rule and all four got it wrong the same way, so it is
   * not a per-game decision any more.
   *
   * The only safe question is "can this still be settled?" — never "is the refund legal yet?":
   *   hash readable                              -> "settle", ALWAYS, however far past the horizon
   *   hash provably gone AND past the horizon    -> "refund"
   *   anything else, including a failed lookup   -> "wait"
   *
   * A lookup that fails, or a node that is merely behind, is NOT evidence of pruning — those return
   * "wait", so no transient condition can ever produce a refund. Callers must treat "wait" as "leave it
   * alone", never as a reason to hide the settle path.
   */
  async horizonVerdict(pin, horizon) {
    pin = Number(pin || 0);
    if (!pin || this.cursor == null || this.cursor < pin) return "wait";   // pin not mined: nothing to say
    if (this._bh[pin]) return "settle";                                    // cached hash: still derivable
    let answered = false;
    try {
      const url = base() + "/exec/blockhash?ns=" + this.ns + "&heights=" + pin;
      const j = await (await fetch(url, { cache: "no-store" })).json();
      const v = j && j.hashes && j.hashes[String(pin)];
      if (v) { this._bh[pin] = v; return "settle"; }
      answered = true;                              // the node replied, and it does not hold this height
    } catch { return "wait"; }                      // network failure proves nothing about the ring
    // The miss is deliberately NOT cached. A node that is behind, restarting, or rebuilding its provisional
    // tail answers "no hash" for a height it will serve again a minute later, and remembering that as
    // "pruned forever" is exactly how a settleable stake gets refunded. Only stakes already past the
    // horizon reach this line, so re-asking costs one small request on a rare seat.
    return (answered && this.cursor - pin > horizon) ? "refund" : "wait";
  }
  /**
   * Read the persisted session address, migrating it if it predates an address-format change (see
   * healAddress). Runs at construction AND again in init() after loadCrypto(), because the checksum needs
   * blake2b — if the binding wasn't ready at construction the heal is simply retried once crypto is up.
   * A stored address that can't be healed is REMOVED, so the game shows a clean signed-out state instead
   * of an address that owns nothing.
   */
  _healMe() {
    const raw = localStorage.getItem(this.LS_ME) || null;
    if (!raw) { this._healedMe = true; return null; }
    const fixed = healAddress(raw);
    if (fixed === null) {
      // couldn't verify: either junk, or crypto isn't bound yet. Only DROP it once we know crypto works.
      let cryptoUp = false;
      try { cryptoUp = typeof blake2bHash("00", 2) === "string"; } catch (e) {}
      if (!cryptoUp) return raw;                    // keep as-is; init() retries the heal after loadCrypto()
      this._healedMe = true;
      localStorage.removeItem(this.LS_ME);
      return null;
    }
    this._healedMe = true;
    if (fixed !== raw) localStorage.setItem(this.LS_ME, fixed);
    return fixed;
  }

  async init() {
    enableClickFeedback(); autoEnhanceSelects(); polishPage(); await loadCrypto();
    if (!this._healedMe) this.me = this._healMe();   // crypto is bound now — finish any deferred session heal
    this._handleReturn(); if (this.me) await this.refresh();
  }
  onReturn(fn) { this._onReturn = fn; }        // fn(pend, ok, err, err2) — game marks its own local state + status; err2 = a failed `then` step (signBlob opts.then)

  // --- delegated signing (the wallet holds the key; the game NEVER sees it) -------------------------
  // Two transports. (1) REDIRECT: navigate the whole tab to the wallet, which signs + submits + bounces
  // back. Needed whenever the wallet must show UI (sign-in, deposit, a manual bet confirm) or unlock.
  // (2) BACKGROUND: for value-free autosign-eligible calls (game moves, auto-collect settles), load the
  // wallet in a HIDDEN IFRAME and let it sign + submit + postMessage the result — NO navigation, so
  // auto-collect doesn't yank the tab to the wallet and back. The iframe falls back to the redirect the
  // instant the wallet says it needs UI (locked / not autosigned / untrusted) or doesn't answer in time,
  // so the worst case is exactly today's behaviour.
  // EVERY SIGNING REQUEST NAMES THE CHAIN THIS PAGE'S /protocol.js IS FOR (G6): the wallet refuses one built for another
  // chain — a tab kept open across a reroll hashes its commitments with the old VM's hash (interface.js PAGE_CHAIN).
  // INVARIANT: both transports (redirect and the background frame) encode through _payloadOf.
  _payloadOf(obj) { return btoa(unescape(encodeURIComponent(JSON.stringify({ ...obj, chain: CHAIN_ID })))); }
  _goRedirect(obj, pend) {
    const payload = this._payloadOf(obj);
    this._redirecting = true;   // a navigation is committed — a later bg-flush must not clobber it (see _bgFlushToRedirect)
    localStorage.setItem(this.LS_P, JSON.stringify(pend || {}));
    // preserve the CURRENT url (path + query) as the return target, so a share-link's ?game=/?table= survives the
    // sign-in round-trip instead of being dropped — the invitee lands back on the invited game, not a blank slate.
    location.href = WALLET + "/?exec_sign=" + encodeURIComponent(payload) + "&ret=" + encodeURIComponent(base() + location.pathname + location.search) + "&app=" + encodeURIComponent(this.app);
  }
  // ONE persistent hidden iframe holds a loaded wallet that signs every background request over postMessage —
  // so we pay the ~1s wallet boot ONCE, not per call. Requests are serialised (one in flight; the rest queue).
  // Every failure path (service never readies, request times out, wallet says needui) falls back to the proven
  // per-call redirect, and the learned _bgOff/_bgValueUI flags stop pointless attempts.
  _ensureBgSvc() {
    if (this._bgSvc) return this._bgSvc;
    let walletOrigin; try { walletOrigin = new URL(WALLET).origin; } catch (e) { return null; }
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
    frame.src = WALLET + "/?bgsvc=1";
    const svc = { frame, walletOrigin, ready: false, dead: false, cur: null, timer: 0, queue: [] };
    this._bgSvc = svc;
    svc.onMsg = (e) => {
      if (e.origin !== svc.walletOrigin) return;
      const d = e.data; if (!d) return;
      if (d.nadoBgReady) { svc.ready = true; clearTimeout(svc.readyTimer); this._bgPump(); return; }
      if (d.nadoExecSign != null && svc.cur) { const cb = svc.cur; svc.cur = null; clearTimeout(svc.timer); cb(d); }
    };
    window.addEventListener("message", svc.onMsg);
    svc.readyTimer = setTimeout(() => { if (!svc.ready) { svc.dead = true; this._bgFlushToRedirect(); } }, 12000);   // never readied (framing blocked?) → redirect everything
    (document.body || document.documentElement).appendChild(frame);
    return svc;
  }
  _bgFlushToRedirect() {
    const svc = this._bgSvc; if (!svc) return;
    const all = svc.queue.splice(0); if (svc.cur) { svc.cur = null; }
    this._bgBusy(false);
    // an AUTOMATIC request (onNeedUI set — the cash-out claim) never navigates the tab away from the game: it is told
    // the background path failed and offers its own button. Only what the player clicked can redirect.
    for (const j of all) if (j.onNeedUI) { try { j.onNeedUI("off"); } catch (e) {} }
    const jobs = all.filter((j) => !j.onNeedUI);
    // ONE navigation only. location.href assignments don't stack — the old per-job loop overwrote LS_P and
    // the nav target once per job, so with N queued actions the LAST one silently replaced every earlier one
    // (the user's FIRST click was the one that died, unretried and unreported). Redirect the first job in
    // submission order; later ones can't survive a full-page handoff anyway and are dropped — games' own
    // busy/pending guards keep this queue shallow. Skip entirely if a redirect is already committed (the
    // _bgPump timeout path redirects its timed-out job right before flushing the rest).
    if (jobs.length && !this._redirecting) this._goRedirect(jobs[0].obj, jobs[0].pend);
  }
  _goBackground(obj, pend, isValue, onNeedUI, onResult) {
    const svc = this._ensureBgSvc();
    if (!svc || svc.dead) return onNeedUI ? onNeedUI("off") : this._goRedirect(obj, pend);
    // sub-second SPECIFIC feedback: name the action the instant it's queued (the 🔏 pill only says
    // "Signing…"). Auto-dismisses; showReturn's "…confirming…" replaces it — a readable progression.
    if (obj.label) notify(_t("submitting", "Submitting: {label}…", { label: obj.label }), 2500);
    svc.queue.push({ obj, pend, isValue, onNeedUI, onResult });
    this._bgPump();
    this._bgSyncBusy();
  }
  // a small "🔏 Signing…" pill while any background sign is in flight — the only visible cue during the ~1s the
  // hidden signer takes, since a background action no longer navigates the tab. Auto-hides when the queue drains.
  _bgSyncBusy() { const s = this._bgSvc; this._bgBusy(!!(s && !s.dead && (s.cur || s.queue.length))); }
  _bgBusy(on) {
    let el = (typeof document !== "undefined") && document.getElementById("nadoBgBusy");
    if (on) {
      if (!el) { el = document.createElement("div"); el.id = "nadoBgBusy";
        el.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:9998;background:var(--bg-elev);border:1px solid var(--accent-2);color:var(--accent-2);font:600 12px/1.4 system-ui,sans-serif;padding:7px 14px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,.5);pointer-events:none";
        el.textContent = _t("signing", "Signing…"); (document.body || document.documentElement).appendChild(el); }
    } else if (el) el.remove();
  }
  _bgPump() {
    const svc = this._bgSvc;
    if (!svc || svc.dead || !svc.ready || svc.cur || !svc.queue.length) return;
    const job = svc.queue.shift();
    svc.cur = (d) => {
      if (d.needui) {
        if (d.reason === "off" || d.reason === "locked" || d.reason === "untrusted") this._bgOff = true;   // global block
        else if (job.isValue) this._bgValueUI = true;                                                      // staked call needs a confirm
        if (job.onNeedUI) job.onNeedUI(d.reason || "confirm");                                            // automatic: never navigate
        else this._goRedirect(job.obj, job.pend);
      } else if (job.onResult) {
        job.onResult(d.ok === 1 || d.ok === true || d.ok === "1", d);
      } else {
        const ok = d.ok === 1 || d.ok === true || d.ok === "1";   // the "ok=1" param rides as a STRING
        this._applyReturn(job.pend, ok, d.addr || null, d.err ? String(d.err) : "", d.err2 ? String(d.err2) : "");
        try { this.refresh(); } catch (e) {}                      // pull the freshly-landed state, no reload
      }
      this._bgPump();                                             // serve the next queued request
      this._bgSyncBusy();
    };
    svc.timer = setTimeout(() => {                                // the loaded wallet went silent → treat service as dead, redirect
      if (!svc.cur) return; svc.cur = null; svc.dead = true;
      if (job.onNeedUI) job.onNeedUI("timeout"); else this._goRedirect(job.obj, job.pend);
      this._bgFlushToRedirect();
    }, 9000);
    const payload = this._payloadOf(job.obj);
    try { svc.frame.contentWindow.postMessage({ nadoExecSignReq: 1, payload, ret: base() + "/", app: this.app }, svc.walletOrigin); }
    catch (e) { svc.cur = null; clearTimeout(svc.timer); if (job.onNeedUI) job.onNeedUI("post"); else this._goRedirect(job.obj, job.pend); }
  }
  _go(obj, pend, bg, isValue) {
    if (bg && !obj.confirm) this._goBackground(obj, pend, isValue);
    else this._goRedirect(obj, pend);
  }
  signIn() { this._goRedirect({ connect: true, label: "sign in" }, { phase: "connect" }); }
  // A buy-in / cash-out carries its AMOUNT and the balances it started from across the wallet round-trip, so the page can
  // say what is on its way and recognise it ARRIVING (exec grew by the amount), not merely "something moved" (_balances).
  _bankPend(phase, raw) { return { phase, amt: BigInt(raw).toString(), exec0: this.exec.toString(), l10: this.l1.toString() }; }
  deposit(raw) { this._goRedirect({ deposit: { amount: raw.toString() }, label: "buy in " + rawToNado(raw) + " NADO" }, this._bankPend("deposit", raw)); }
  withdraw(raw, pend) { this.signBlob({ op: "bridge_withdraw", amount: raw }, "cash out " + rawToNado(raw) + " NADO", pend || this._bankPend("withdraw", raw)); }
  // htlcLock: the NADO leg of a cross-chain atomic swap — an L1 escrow under a SHA-256 hashlock that only
  // the named claimant can take, and only with the secret, before `blocks` have passed. It is an L1 tx (not
  // a contract call) because L1 verifies SHA-256 natively, so this lock and the foreign chain's lock share
  // ONE hashlock. Always shown for explicit confirmation by the wallet; never auto-signed.
  htlcLock({ claimant, hashlock, amount, blocks }, pend) {
    this._goRedirect({ htlc_lock: { claimant, hashlock, amount: amount.toString(), blocks },
                       label: "lock " + rawToNado(amount) + " NADO for an atomic swap" },
                     pend || { phase: "htlc_lock" });
  }
  // htlcClaim: take the NADO leg of a swap with the secret. The L1 tx is fee-exempt, so a claimant holding
  // no NADO at all can still claim. Publishing the preimage is what lets the counterparty claim the
  // mirrored lock on the other chain — the wallet shows it before signing.
  htlcClaim({ htlcId, preimage }, pend) {
    // BACKGROUND first: a claim can only ever pay the wallet that signs it (the wallet checks claimant ==
    // itself and the preimage against the lock's hashlock), so a wallet with auto-sign on signs it silently
    // and the swap completes without a tap. A wallet that wants a confirm answers needui → redirect.
    this._go({ htlc_claim: { htlc_id: htlcId, preimage }, label: "claim the NADO of an atomic swap" },
             pend || { phase: "htlc_claim" }, true, false);
  }
  // htlcRefund: take back an expired L1 swap lock. Visible confirm in the wallet — it is the user's own
  // money coming home, but a refund is still a signature that moves funds.
  htlcRefund({ htlcId }, pend) {
    this._goRedirect({ htlc_refund: { htlc_id: htlcId }, label: "reclaim an expired atomic-swap lock" }, pend || { phase: "htlc_refund" });
  }
  signBlob(blob, label, pend, opts) {
    // CLICK-TIME: gates/panels flip NOW — before any signing, submitting or landing
    this._pendAdd(pend, !!(opts && opts.stakes), !!(opts && opts.tipExpire));
    // opts.then: ONE value-free contract call the wallet signs and submits right after `blob`, under the SAME confirm —
    // one approval for a two-step action (the NFT mint + its royalty, as objkt/fxhash configure everything before the
    // mint; a second popup minutes later lost royalties, 2026-11-04). The WALLET decides whether it confirms: it autosigns a
    // two-step request only where the first step autosigns alone and a value-free call would too (interface.js thenAuto).
    // INVARIANT: the SDK adds no `confirm` of its own to a two-step request and does not keep it out of the hidden frame —
    // it did until 2026-12-19, and Pets' adopt+hatch then asked for a tap with auto-sign-all on ("the auto sign toggle
    // doesn't seem to do anything"). A caller that wants the visible confirm passes opts.confirm, as for any call.
    // opts.thenAfter: land the follow-up that many blocks after the first (the wallet caps it at 20) — Pets' hatch must
    // land after the gene blocks its mint names, or it reverts in the mint's own block
    const then = opts && opts.then ? Object.assign({ then: encBig(opts.then) }, opts.thenAfter ? { then_after: opts.thenAfter | 0 } : {}) : {};
    this._go(Object.assign({ blob: encBig(blob), label }, (opts && opts.confirm) ? { confirm: 1 } : {}, then), pend,
             !!(opts && opts.bg), !!(opts && opts.isValue));
  }
  // generic contract call; valueRaw (raw NADO) is ESCROWED from the caller's bridge balance into the contract.
  // opts.confirm forces the wallet's manual confirm (e.g. a move with chips you already escrowed) —
  // autosign must never place a bet for you. EVERY non-confirm call is BACKGROUND-able: it's attempted in a
  // hidden iframe, and the WALLET decides whether it can sign silently (value-free auto-sign, or a bet within
  // the cap / auto-sign-all for a staked call like a slot Spin) or must open for a confirm (→ needui → redirect).
  // Learned flags (_bgOff / _bgValueUI) route straight to the redirect once the wallet says it can't autosign,
  // so a non-autosign wallet never eats the iframe→redirect double-load twice.
  call(method, args, valueRaw, label, pend, opts) {
    // opts.cid: call a DIFFERENT contract with this dapp's session (e.g. the shared faucet system
    // contract from any game page) — everything else (signing, lifecycle, invites) stays identical.
    const p = { op: "call", contract: (opts && opts.cid) || this.cid, method, args };
    const isValue = valueRaw != null;
    if (isValue) p.value = valueRaw;
    // ASSET-DENOMINATED CALL VALUE (doc/assets.md): `value` is an amount, `asset` names WHAT it is — 0 or
    // absent is native NADO. A call carries exactly one asset, which is why this is a single field and not
    // a list. Without it the SDK could only ever escrow NADO, so no page could deposit a token into a
    // contract (the DEX's fundt/swapt, and every asset dApp after it). The exec layer reads the same field
    // name off the blob, so this is the whole plumbing.
    if (opts && opts.asset) p.asset = opts.asset;
    // "carries a value field" is NOT "moves value". Games pass 0n for their FREE calls, and 0n != null is
    // true in JS — so isValue is true for them, and any policy keyed on it silently treats a free call as a
    // staked one. That is exactly how the tip-based pend expiry below ended up excluding autogame (its nine
    // call sites all pass 0n) — the one game it was written for. isValue still drives wallet routing (the
    // value field and the _bgValueUI confirm path) unchanged; `stakes` is the honest "this escrows money".
    let stakes = false;
    try { stakes = isValue && BigInt(valueRaw) > 0n; } catch (e) { stakes = isValue; }
    let bg = !(opts && opts.confirm) && !this._bgOff;
    if (bg && isValue && this._bgValueUI) bg = false;   // this wallet confirms staked calls → redirect it directly
    this.signBlob(p, label, pend, Object.assign({}, opts, { bg, isValue, stakes }));
  }
  // apply a signing RESULT (from either transport) — set the address / inflight / balance-watch and fire onReturn
  _applyReturn(pend, ok, addr, err, err2 = "") {
    // heal here too: an older wallet build (or a stale wallet tab) can hand back a pre-debrand address,
    // which would re-poison the session we just cleaned up at load.
    if (ok && addr) { const a = healAddress(addr) || addr; this.me = a; localStorage.setItem(this.LS_ME, a); }
    // A REJECTED action (ok=0 with a reason) must be shown LOUDLY — never left to masquerade as the
    // optimistic "confirming…" placeholder. The err is the node's real reason (e.g. a chain_id mismatch).
    if (!ok && err) { try { alertBar(_t("rejected", "Rejected") + ": " + err + (/chain id/i.test(err) ? _t("rejectedChainId", " — hard-refresh this page and your wallet to update to the current network.") : "")); } catch (e) {} }
    if (!ok && pend) this._pendSettle(pend);   // rejected → release the click-guard immediately (no TTL lockout)
    // remember a just-submitted action so games can show "confirming…" and NEVER re-offer the button the
    // user already clicked (e.g. coinflip "Join this game" reappearing before the join confirms on-chain).
    if (ok && pend && pend.phase && !["connect", "deposit", "withdraw", "bridge_claim"].includes(pend.phase)) {
      this.inflight = Object.assign({ ts: Date.now(), cur0: this.cursor }, pend);   // cur0: tip at submit (settleInflight fallback)
    }
    // deposit/withdraw confirmations are watched by the SDK itself: their optimistic status line clears the
    // moment the balances MOVE (or after 3 min).
    if (pend && (pend.phase === "deposit" || pend.phase === "withdraw")) {
      if (ok) this._setBalWatch({ phase: pend.phase, amt: pend.amt || null, exec0: pend.exec0 || null, l10: pend.l10 || null, exec: null, ts: Date.now() });
      // closed or declined in the wallet: say so — a return that shows nothing reads as "nothing happens"
      else if (!err) { try { notify(_t("bankCancelled", "Cancelled in the wallet — nothing was sent.")); } catch (e) {} }
    }
    if (this._onReturn) this._onReturn(pend, ok, err, err2);
  }
  // Read + STRIP the wallet return params right now (constructor time), so a later reflectUrl() can't clobber
  // them. Returns {ok, addr, err} or null. The hash is preserved (only the query is canonicalised away).
  _captureReturn() {
    try {
      const p = new URLSearchParams(location.search);
      if (!p.has("ok")) return null;   // not a return — leave ?game=/?table= invite links untouched
      const r = { ok: p.get("ok") === "1", addr: p.get("addr") || null, err: p.get("err") ? decodeURIComponent(p.get("err")) : "",
                  err2: p.get("err2") ? decodeURIComponent(p.get("err2")) : "" };
      // strip ONLY the wallet-return params; KEEP any app params (?game=/?table=/?market=) so a signed-in-from-invite
      // visitor still lands on the shared game rather than a blank slate.
      p.delete("ok"); p.delete("addr"); p.delete("err"); p.delete("err2"); p.delete("txid2");
      const qs = p.toString();
      try { history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash); } catch (e) {}
      return r;
    } catch (e) { return null; }
  }
  _handleReturn() {
    const r = this._ret; this._ret = null;
    if (!r) return;
    let pend = null; try { pend = JSON.parse(localStorage.getItem(this.LS_P) || "null"); } catch {}
    localStorage.removeItem(this.LS_P);
    this._applyReturn(pend, r.ok, r.addr, r.err, r.err2);
  }
  // ── CLICK-TIME PENDING (the instant-feedback registry) ──────────────────────────────────────────
  // The gap this closes: between CLICKING an action and its effect being visible on-chain there are three
  // silent windows — the ~1-2s background sign, the mempool wait after the tip-advance fallback retires
  // `inflight`, and (for redirect wallets) the whole wallet round-trip — during which on-chain state can't
  // gate anything yet. Un-gated buttons in that window invite re-clicks that each sign + submit a
  // guaranteed-revert duplicate with zero feedback ("I click and nothing happens; my txs get stuck").
  // Every call()/signBlob registers its pend HERE, SYNCHRONOUSLY at submit time, in localStorage (so it
  // survives the redirect round-trip). busy()/pending() consult it — which upgrades every existing busy()
  // gate in every game to click-instant with no per-game change. An entry is released the moment the game
  // SEES the effect on-chain (settleInflight's landedFn, or clearInflight/clearPending), on a REJECTED
  // sign, or by the TTL (a lost tx must re-enable retry — never brick a button).
  _pendLoad() {
    let a = []; try { a = JSON.parse(localStorage.getItem(this.LS_CLICK) || "[]"); } catch (e) {}
    if (!Array.isArray(a)) a = [];
    const now = Date.now(), fresh = a.filter((e) => e && e.p && e.p.phase && now - (e.ts || 0) < PEND_TTL_MS
      && !(e.nv && e.cur0 != null && this.cursor != null && this.cursor - e.cur0 >= PEND_TIP_TTL));
    if (fresh.length !== a.length) this._pendSave(fresh);
    return fresh;
  }
  _pendSave(a) { try { localStorage.setItem(this.LS_CLICK, JSON.stringify(a)); } catch (e) {} }
  _pendAdd(pend, stakes, tipExpire) {
    if (!pend || !pend.phase || ["connect", "deposit", "withdraw", "bridge_claim"].includes(pend.phase)) return;
    const j = JSON.stringify(pend);
    const a = this._pendLoad().filter((e) => JSON.stringify(e.p) !== j);   // a re-submit refreshes its entry, never duplicates
    // cur0/nv ride on the ENTRY, not the pend — pend identity (the JSON above) must not change per submit
    // nv ("expire by tip age") is OPT-IN per call, never a fleet default. Releasing a click guard early is
    // only safe where a duplicate submission is harmless — the caller has an auto-pump that re-sends, and
    // the on-chain op is idempotent-by-guard so the loser reverts. That is true of autogame's march, and
    // NOT true of several others: the daily board's post() appends unconditionally (a retry double-posts a
    // score), pets' hatch/collect sweeps re-sign every eligible item, and a board move re-submitted while
    // the first is still in the pool is a second real move. Shipping this fleet-wide turned a fix for one
    // game into a duplicate-submission hazard for twenty; a caller that wants it now asks for it.
    a.push({ ts: Date.now(), cur0: this.cursor, nv: (!stakes && tipExpire) ? 1 : 0, p: pend });
    this._pendSave(a);
  }
  _pendDrop(fn) { const a = this._pendLoad(), keep = a.filter((e) => !fn(e.p)); if (keep.length !== a.length) this._pendSave(keep); }
  // release every registry entry the action `f` covers: all of the ENTRY's own fields match f (f may carry
  // extra bookkeeping like ts/cur0). Used when an action is confirmed landed, cleared, or rejected.
  _pendSettle(f) { if (f) this._pendDrop((p) => Object.keys(p).every((k) => String(f[k]) === String(p[k]))); }
  // clearPending(phase, keyName?, keyVal?): a game's explicit release — e.g. its render saw the effect via a
  // path settleInflight doesn't cover, or the action became moot (table closed under it).
  clearPending(phase, keyName, keyVal) { this._pendDrop((p) => p.phase === phase && (keyName == null || String(p[keyName]) === String(keyVal))); }
  // pending(phase, keyName, keyVal): the pend of a matching in-flight OR just-clicked action, else null.
  // Its fields are exactly what the game passed to call(), so render can show the pending state AT CLICK
  // TIME — the ⏳ button, or a panel built from the pend's own data (e.g. pets "Training STR…").
  pending(phase, keyName, keyVal) {
    const f = this.inflight;
    if (f && Date.now() - f.ts <= 180000 && f.phase === phase
        && (keyName == null || String(f[keyName]) === String(keyVal))) return f;
    const e = this._pendLoad().find((x) => x.p.phase === phase && (keyName == null || String(x.p[keyName]) === String(keyVal)));
    return e ? e.p : null;
  }
  // busy(phase, keyName, keyVal): is there an in-flight OR just-clicked action of this phase for this
  // game/table/seat? TRUE from the instant of the click (see the registry above) until the game sees the
  // effect on-chain — with self-expiry (inflight 3 min, click registry 2 min) so a lost tx can't hide a
  // button forever. Games call dapp.clearInflight() once they SEE the effect (the definitive "it landed").
  busy(phase, keyName, keyVal) {
    const f = this.inflight;
    if (f && Date.now() - f.ts > 180000) this.inflight = null;   // expire FIRST, whatever the phase asked about
    return !!this.pending(phase, keyName, keyVal);
  }
  // accepted(phase,…): the MEMPOOL rung (doc/game-finality.md) — the action's sign returned ok and the tx
  // was submitted to the pool. This is the EARLIEST a game may optimistically progress ("sent"), one rung
  // below provisional (which is the game's own settleInflight/state check). Distinct from busy(), which is
  // armed from the click BEFORE the tx is submitted. inflight is only set on an accepted submit.
  accepted(phase, keyName, keyVal) {
    const f = this.inflight;
    return !!(f && Date.now() - f.ts <= 180000 && f.phase === phase
      && (keyName == null || String(f[keyName]) === String(keyVal)));
  }
  clearInflight() { if (this.inflight) this._pendSettle(this.inflight); this.inflight = null; }

  // ── OPTIMISTIC STATUS LIFECYCLE (shared, so games don't each reimplement it) ──────────────────────
  // A value/game action submits -> we show "…confirming…" in #status; once it LANDS (or times out) we
  // retire the line to a "✓ done" label. Games: call doneLabels() once, showReturn() from onReturn(),
  // and settleInflight(landedFn) each refresh. landedFn is the game's own on-chain "did it land?" check;
  // without one, the line clears ~2 tips after submit (or after 3 min) so it can never stick forever.
  doneLabels(map) { this._stDone = map || {}; return this; }
  // showReturn(pend, ok, err, labels): surface an accepted action's "…confirming…" as a transient info toast.
  // Rejections already popped a warn toast in _applyReturn, so we don't re-show them here; settleInflight /
  // _balWatch raise the "✓ done" toast once the action lands on-chain. ALL feedback flows through the shared
  // toast (alertBar/notify/okBar) — nothing writes the easily-missed #status line anymore.
  showReturn(pend, ok, err, labels) {
    if (!ok || !pend || !pend.phase) { this._stActive = null; return; }
    this._stActive = pend.phase;
    const msg = statusLabel(pend, ok, err, labels);
    if (pend.phase === "connect") okBar(msg);   // one-off success, no pending on-chain effect to confirm
    else notify(msg);                           // "…confirming…" — auto-dismisses; the ✓ toast follows on land
  }
  settleInflight(landedFn) {
    // RELOAD-SAFE: the click registry outlives the page and `inflight` does not — after a reload (or a return
    // from the wallet that restored nothing) inflight is null, and this function used to return right here, so
    // a click whose effect had ALREADY landed kept its button busy until the registry's 2-min TTL. The same
    // landed check now runs over every registry entry (each carries the pend the game passed to call(), plus
    // ts/cur0 as inflight does) and releases the ones it sees. It only ever RELEASES on the game's own
    // on-chain check; the tip-moved fallback below stays inflight-only.
    if (typeof landedFn === "function") {
      for (const e of this._pendLoad()) {
        let hit = false;
        try { hit = !!landedFn(Object.assign({ ts: e.ts, cur0: e.cur0 }, e.p)); } catch (err) {}
        if (hit) this._pendSettle(e.p);
      }
    }
    const f = this.inflight;
    if (!f) return;
    const expired = Date.now() - (f.ts || 0) > 180000;                               // hard timeout (lost tx)
    let seen = false;
    if (typeof landedFn === "function") { try { seen = !!landedFn(f); } catch (e) {} }
    // tip-advance fallback: retires the STATUS-LINE lifecycle optimistically ~2 tips after submit — but a
    // moved tip is NOT proof the tx mined, so it does NOT release the click-pending guard. Only the game's
    // own on-chain check (`seen`) or the timeouts do: buttons stay honestly ⏳ while a tx sits in the
    // mempool instead of re-enabling into guaranteed-revert re-clicks (the pets hatch/train bug, everywhere).
    const tipMoved = f.cur0 != null && this.cursor != null && this.cursor >= f.cur0 + 2;
    if (!expired && !seen && !tipMoved) return;
    if (seen || expired) this._pendSettle(f);
    const phase = f.phase;
    this.inflight = null;   // NOT clearInflight(): a tipMoved-only retire keeps the click registry gating
    // The "✓ done" toast is a CLAIM ABOUT THE CHAIN, so only the game's own on-chain check may raise it.
    // It used to fire on this line unconditionally — including on the tipMoved fallback, which is two
    // blocks of elapsed time and no evidence at all. Any action that took longer than two tips, or was
    // dropped from the pool outright, still announced "✓ Recorded on-chain" to a player whose order had
    // not happened; under the churn this chain has seen, that was the common case rather than the edge.
    // A tipMoved/expired retire now just closes the optimistic line silently: the status goes away, and
    // the game's own render keeps telling the truth about what is actually on-chain.
    if (this._stActive === phase) {
      if (seen) { const d = this._stDone && this._stDone[phase]; if (d) okBar(d); }
      this._stActive = null;
    }
  }
  // ── ANTI-ROLLBACK (good-faith real-time state) ────────────────────────────────────────────────────
  // The client reads PROVISIONAL (pre-finality) state, which the exec node rebuilds every poll — so a poll
  // can momentarily return LESS than a previous one (the unfinalized tail hasn't re-applied a tx yet), making a
  // board/table flicker BACKWARD. accept(key, progress) is the good-faith guard: `progress` is a monotonic count
  // for the active game/table (moves played, seats, round…). It returns TRUE to apply the new state, or FALSE to
  // IGNORE a transient regression (keep showing the higher state we already have — the tx will re-land). A drop
  // that PERSISTS past STICKY_GRACE_MS is a genuine reorg and is accepted. Switching key (new game) resets it.
  // So a signed turn stays on screen the moment it's made and never blinks away; true finality is just the end
  // state. Games: gate their state-apply on this instead of reinventing per-game de-flicker.
  accept(key, progress) {
    const s = this._sticky;
    if (!s || s.key !== key) { this._sticky = { key, max: progress, ts: Date.now() }; return true; }
    if (progress >= s.max) { s.max = progress; s.ts = Date.now(); return true; }        // progressed → apply
    if (Date.now() - s.ts > STICKY_GRACE_MS) { s.max = progress; s.ts = Date.now(); return true; }   // sustained → real reorg
    return false;                                                                       // transient flicker → ignore
  }
  // reflectUrl(key, id): keep the address bar pointing at the selected table/game/pet, so it's the exact
  // shareable link (?<key>=<id>) and Back/refresh return here. replaceState (no history spam); only when it
  // actually changes. Pass null/"" to clear the param. Call from render().
  reflectUrl(key, id) {
    try {
      // MERGE, don't replace. This used to overwrite the entire query string, which quietly destroyed any
      // other param the page was carrying — notably ?mode=, so a link straight to a game's free mode died
      // on the first render. Only `key` is ours to set or clear; everything else is left alone.
      const u = new URLSearchParams(location.search);
      if (id != null && id !== "") u.set(key, id); else u.delete(key);
      const q = u.toString();
      const want = q ? "?" + q : "";
      if (location.search !== want) history.replaceState(null, "", location.pathname + want + location.hash);
    } catch (e) {}
  }

  // ── AUTO-COLLECT ────────────────────────────────────────────────────────────────────────────────
  // The shared "settle my winnings for me" tick every beacon game had copy-pasted. Call once per refresh
  // AFTER state is derived, passing the ALREADY-FILTERED list of settleable items (my ready wins, etc.) and
  // a settle(item) that fires the value-free settle (which auto-signs → a quick bounce, not a tap). One per
  // tick — the wallet redirect serialises it; on return the next fires until the board is clean. Opt-out via
  // nado_<slug>_autocollect. `autoTried` (per session) stops a rejected settle from looping. opts.blocked lets
  // a game pass its own "already waiting on a tx" flag (e.g. a confirmation `watch`). opts.key ids an item
  // (default it.g). Returns true if it fired a settle.
  // _settleBlocked(opts): is a settle blocked by work that could actually collide with IT? A settle is
  // permissionless and its input is already fixed on-chain, so the ONLY things that should hold it are an
  // inflight redirect (the tab is mid-handoff) or a click-pending action of the SAME phase (don't fire a
  // second settle of a settle already in flight). The old rule blocked a settle whenever ANY action was
  // pending — so a settle that provisional state says is READY got starved by an unrelated in-flight tx
  // (autogame: settling the previous leg waited behind the NEXT leg's queued commit, the "queued 5 minutes"
  // stall). Scope to opts.phase when the caller opts in; without it, keep the conservative all-pends block
  // so callers that haven't been audited are unchanged. See doc/game-finality.md.
  _settleBlocked(opts = {}) {
    if (!this.me || opts.blocked) return true;
    const pends = this._pendLoad();
    if (opts.phase) {
      // Phase-scoped, INCLUDING `inflight`: the old code phase-scoped the click registry but still let ANY
      // accepted-but-unconfirmed action (a plan, a daily post, the very commit the settle would unblock)
      // hold every settle for up to two tips — the residual half of the "queued 5 minutes" starvation.
      // A settle's input is fixed on-chain; the only thing that can collide with it is a settle of the
      // same phase, so that is the only thing that holds it.
      return (this.inflight && this.inflight.phase === opts.phase) || pends.some((e) => e.p.phase === opts.phase);
    }
    return !!this.inflight || pends.length > 0;
  }
  autoCollect(candidates, settle, opts = {}) {
    if (this._settleBlocked(opts)) return false;
    try { if (localStorage.getItem(this.LS_AUTOCOLLECT) === "0") return false; } catch (e) {}
    const keyOf = opts.key || ((x) => x.g);
    // One attempt per key per RETRY WINDOW, not per page load. The caller keeps offering a candidate
    // precisely BECAUSE it is still unsettled on chain — so an attempt whose transaction visibly went
    // nowhere (pool wipe, node hiccup, dismissed signature) earns another try instead of stalling the
    // whole flow until an F5. No double-fire is possible: while an attempt is genuinely pending, the
    // inflight/_pendLoad guards above block this entirely, and a landed settle drops out of candidates.
    const RETRY_MS = opts.retryMs || 45000;
    const now = Date.now();
    const t = (candidates || []).find((x) => {
      const at = this._autoTried.get(keyOf(x));
      return at == null || now - at > RETRY_MS;
    });
    if (!t) return false;
    this._autoTried.set(keyOf(t), now);
    settle(t);
    return true;
  }
  // settleNow(candidates, settle, opts): the USER-TRIGGERED counterpart to autoCollect — the manual escape
  // for when auto-collect is opted out, or its tx dropped, or the player just wants to push it. Same
  // collision guard (never double-submits an in-flight settle of the same phase), but it IGNORES the retry
  // timer AND the auto-collect opt-out: the player asked for it, now. Because a settle's input is already
  // fixed on-chain (permissionless, provisional-ready), this is always safe. Returns true if it fired.
  settleNow(candidates, settle, opts = {}) {
    if (this._settleBlocked(opts)) return false;
    const keyOf = opts.key || ((x) => x.g);
    const t = (candidates || [])[0];
    if (!t) return false;
    this._autoTried.set(keyOf(t), Date.now());
    settle(t);
    return true;
  }
  // wireAutoCollect(el): bind the standard "Auto-collect my winnings" slider (#autoCollect by default) to the
  // opt-out flag. Default ON. Call once from wireUI.
  wireAutoCollect(el) {
    el = el || document.getElementById("autoCollect"); if (!el) return;
    try { el.checked = localStorage.getItem(this.LS_AUTOCOLLECT) !== "0"; } catch (e) { el.checked = true; }
    el.onchange = () => { try { localStorage.setItem(this.LS_AUTOCOLLECT, el.checked ? "1" : "0"); } catch (e) {} };
  }

  // ── MAX-BET STAKE SLIDER ───────────────────────────────────────────────────────────────────────
  // ── the ONE percent-slider primitive: a fixed 0..100% slider bound to a number input, resolving to a % of
  // some live max (a bet's coverable max, your L1 wallet, your playable balance…). In "pct" mode the AMOUNT is
  // DERIVED from the live max (100% is always exactly the current max, no chasing a moving value); typing an
  // amount switches to "amount" mode and the thumb reflects the implied %. State is per `name` so many can
  // coexist. wirePctSlider() binds the slider+input+Max once; syncPctSlider() refreshes it from render().
  // ids: { slider, input, wrap?, max?, maxLabel?, pctLabel? } are element ids.
  wirePctSlider(name, ids, maxRawFn, onChange) {
    if (!this._pct) this._pct = {};
    this._pct[name] = "amount";
    const inp = ids.input && document.getElementById(ids.input);
    let sl = ids.slider && document.getElementById(ids.slider);
    if (!sl && inp && ids.slider && ids.inject !== false) {   // no slider in the HTML → inject one right after the input
      sl = document.createElement("input");
      sl.type = "range"; sl.id = ids.slider; sl.min = "0"; sl.max = "100"; sl.value = "0"; sl.step = "1"; sl.className = "mt";
      const lbl = document.createElement("div");
      lbl.className = "small dim"; lbl.style.cssText = "display:flex;justify-content:space-between;gap:8px";
      lbl.innerHTML = '<span id="' + ids.slider + '_p"></span><span id="' + ids.slider + '_m" class="mono"></span>';
      const anchor = inp.closest(".row") || inp;
      anchor.insertAdjacentElement("afterend", sl);
      sl.insertAdjacentElement("afterend", lbl);
    }
    const maxBtn = ids.max && document.getElementById(ids.max);
    if (sl) sl.oninput = () => { this._pct[name] = "pct"; onChange && onChange(); };
    if (inp) inp.oninput = () => { this._pct[name] = "amount"; onChange && onChange(); };
    if (maxBtn) maxBtn.onclick = () => { this._pct[name] = "pct"; if (sl) sl.value = "100"; onChange && onChange(); };
  }
  syncPctSlider(name, ids, maxRaw) {
    const sl = ids.slider && document.getElementById(ids.slider);
    const inp = ids.input && document.getElementById(ids.input);
    const wrap = ids.wrap ? document.getElementById(ids.wrap) : sl;
    if (!sl || !inp) return;
    if (maxRaw == null || maxRaw <= 0n) { if (wrap) wrap.classList.add("hidden"); return; }
    if (wrap) wrap.classList.remove("hidden");
    sl.min = "0"; sl.max = "100"; sl.step = "1";
    const maxN = parseFloat(rawToNado(maxRaw)) || 0;
    const mode = (this._pct && this._pct[name]) || "amount";
    if (mode === "pct") {
      const pct = Math.max(0, Math.min(100, parseFloat(sl.value) || 0));
      inp.value = rawToNado(pct >= 100 ? maxRaw : (BigInt(Math.round(pct * 100)) * maxRaw) / 10000n);   // % of the LIVE max; 100% = exact max
    } else if (document.activeElement !== sl) {
      let a = parseFloat(inp.value) || 0;
      // HARD CAP: the typed amount can never exceed the LIVE max (e.g. raising the leverage shrinks the
      // coverable stake). Clamp the value itself — not just the slider — so a stale over-amount can't be
      // submitted. Not while the user is actively typing in the field (activeElement === inp), so keystrokes
      // aren't yanked mid-entry; the button's own cover-gate handles that transient, and this snaps it on the
      // next refresh / max-change.
      if (a > maxN && document.activeElement !== inp) { inp.value = rawToNado(maxRaw); a = maxN; }
      sl.value = String(maxN > 0 ? Math.max(0, Math.min(100, Math.round(a / maxN * 100))) : 0);          // reflect the typed amount as a %
    }
    const pctNow = Math.round(parseFloat(sl.value) || 0);
    const setT = (elid, txt) => { if (elid) { const e = document.getElementById(elid); if (e) e.textContent = txt; } };
    setT(ids.maxLabel || (ids.slider + "_m"), rawToNado(maxRaw) + " NADO");
    setT(ids.pctLabel || (ids.slider + "_p"), pctNow + "% · " + (inp.value || "0") + " NADO");
  }
  // the bet slider is just the primitive bound to the stake input (kept as named helpers so games don't change)
  syncStakeSlider(maxRaw, ids = {}) {
    this.syncPctSlider("stake", { slider: ids.slider || "stakeSlider", input: ids.stake || "stakeAmt", wrap: ids.wrap || "stakeSliderWrap", maxLabel: ids.maxVal || "maxBetVal", pctLabel: ids.sliderVal || "stakeSliderVal" }, maxRaw);
  }
  wireStakeSlider(maxRawFn, onChange, ids = {}) {
    this.wirePctSlider("stake", { slider: ids.slider || "stakeSlider", input: ids.stake || "stakeAmt", max: ids.maxBtn || "btnMaxBet" }, maxRawFn, onChange);
  }

  // consumeInvite(fn): after a share-link visitor signs in (inviteGate), replay the join they asked for.
  // The intent is STICKY: it is NOT dropped on the first attempt, because joining a staked table usually
  // needs a deposit first (a wallet round-trip whose funds land a few seconds LATER). We keep the invite
  // in localStorage and re-fire fn(id) on every return AND the moment a deposit lands (exec balance rises),
  // so the seat is taken automatically instead of the player having to hunt for the table again. The game
  // MUST call dapp.clearInvite() the instant it actually commits the join (right before submitting), and
  // for terminal cases (table gone / seating closed / already seated). Pass no fn to just retry the stored
  // intent (used by the deposit-landed hook). fn(id) may be async; its return value is not required.
  consumeInvite(fn) {
    if (fn) this._inviteFn = fn;
    const f = this._inviteFn; if (!f || !this.me) return;
    let id = null; try { id = localStorage.getItem(this.LS_INVITE); } catch (e) {}
    if (id == null || id === "") { this._inviteFn = null; return; }
    this._inviteExec = this.exec;
    try { f(id); } catch (e) {}
  }
  clearInvite() { try { localStorage.removeItem(this.LS_INVITE); } catch (e) {} this._inviteFn = null; this._inviteExec = null; }

  // --- reads ---
  async refresh() { await Promise.all([this._balances(), this._cursor()]); this._cashOuts().catch(() => {}); }
  _setBalWatch(w) { this._balWatch = w; try { if (w) localStorage.setItem(this.LS_BW, JSON.stringify(w)); else localStorage.removeItem(this.LS_BW); } catch (e) {} }
  async _balances() {
    if (!this.me) { this.exec = 0n; this.l1 = 0n; return; }
    let read = true;   // a failed read is shown as 0 but must never be judged as a balance that MOVED (a cash-out "landing" on a timeout)
    try { const b = await (await fetch(base() + "/exec/bridge?ns=" + this.ns + "&provisional=1", { cache: "no-store" })).json(); this.exec = BigInt((b.balances || {})[this.me] || 0); } catch { this.exec = 0n; read = false; }
    try { const a = await (await fetch(base() + "/get_account?address=" + encodeURIComponent(this.me), { cache: "no-store" })).json(); this.l1 = BigInt(a.balance || 0); } catch { this.l1 = 0n; read = false; }
    // deposit landed while a share-link join is still pending → replay it now that funds are here, so the
    // seat is taken automatically. Fire only on an INCREASE (never every poll) so it can't spam the toast.
    if (this._inviteFn && this._inviteExec != null && this.exec > this._inviteExec) this.consumeInvite();
    const w = this._balWatch;
    if (w && read) {
      // a watch a page made itself carries no start time: start the clock at its FIRST read. Without this its age read as
      // "since 1970" and the 5-minute "not here yet" fired on the baseline read, before anything could arrive.
      if (!w.ts) w.ts = Date.now();
      // ARRIVED = the balance shows THIS action: a buy-in grew the playable balance by its amount (or left the wallet and
      // the playable balance grew), a cash-out shrank it by its amount. Judged against the balances at the CLICK, not the
      // first read after the return, which may already include it — that is how a landed buy-in used to raise nothing.
      // A watch without an amount (a page that passed its own pend) keeps the old "something moved" rule.
      let landed = false;
      if (w.amt && w.exec0 != null) {
        const amt = BigInt(w.amt), e0 = BigInt(w.exec0), l0 = BigInt(w.l10 || 0);
        landed = w.phase === "deposit" ? (this.exec >= e0 + amt || (this.l1 + amt <= l0 && this.exec > e0)) : this.exec + amt <= e0;
      } else {
        if (w.exec == null) { w.exec = this.exec; w.l1 = this.l1; }
        else landed = this.exec !== w.exec || this.l1 !== w.l1;
      }
      if (landed) {
        this._setBalWatch(null);
        // A cash-out moving the PLAYABLE balance is only its first half: the exec layer recorded a withdrawal, and the
        // coins are not in the main-chain wallet until the L1 claim lands (_cashOuts). This used to say "✓ Cashed out —
        // back in your main-chain wallet" right here, while nothing ever claimed it (four cash-outs stuck, 2026-10-10).
        // INVARIANT: "cashedOk" is raised only by _cashOuts, when the record is gone after its claim finalized.
        if (w.phase === "deposit") {
          const WL = walletWords(this);
          okBar(w.amt ? WL.doneIn(rawToNado(BigInt(w.amt)), rawToNado(this.exec) + " NADO") : _t("boughtOk", "✓ Tokens bought — your playable balance is updated."), 7000);
          for (const id of ["bal", "hdrWallet"]) { const e = document.getElementById(id); if (e) { e.classList.remove("nd-flash"); void e.offsetWidth; e.classList.add("nd-flash"); } }
        }
        else { this._cashAt = 0; notify(_t("cashRecorded", "Cash-out recorded — it reaches your main-chain wallet after the next settlement (a few minutes). This page finishes it automatically."), 9000); }
      } else if (Date.now() - (w.ts || 0) > BANK_WATCH_MS) {
        // NOT SEEN: say so. The old timeout announced "✓ Tokens bought" after 3 minutes whether or not anything arrived.
        this._setBalWatch(null);
        alertBar(_t("bankSlow", "Not here yet after 5 minutes. Your wallet's activity list shows whether it was sent; if it is not there, try again."));
      }
    }
  }
  // CASH-OUT, SECOND HALF (static/interface.js "CASH-OUT CLAIM" is the other end). withdraw() only records a withdrawal on
  // the exec layer; the coins reach the main-chain wallet when an L1 claim proves that record against a SETTLED root.
  // Nothing built that claim, so every cash-out from every game stopped halfway. The game cannot sign it (the key never
  // touches this origin), so once /exec/withdrawals shows a record as provable this asks the WALLET to claim it, through
  // the hidden background signer — the wallet reads the record and proof itself and signs a fee-exempt, self-paying claim
  // with no confirm. AUTOMATIC, so it never navigates the tab: a wallet that cannot sign in the background (locked,
  // background signing off) gets ONE bar with a "Finish in wallet" button instead. Received = the record is gone (the exec
  // node drops it only when the claim finalizes on L1), and only that raises "✓ Cashed out".
  async _cashOuts() {
    if (!this.me || typeof fetch === "undefined") return;
    const now = this._nowMs ? this._nowMs() : Date.now();
    if (this._cashAt && now - this._cashAt < (this._cashSeen && this._cashSeen.size ? 10000 : 60000)) return;
    this._cashAt = now;
    let d = null;
    try { const r = await fetch(base() + "/exec/withdrawals?address=" + encodeURIComponent(this.me), { cache: "no-store" }); if (r.ok) d = await r.json(); } catch (e) {}
    if (!d || !Array.isArray(d.pending)) return;               // exec blip / an exec node without the route: try later
    if (!this._cashSeen) this._cashSeen = new Map();
    if (!this._cashGate) this._cashGate = {};
    const listed = new Map(d.pending.map((p) => [String(p.nonce), String(p.amount)]));
    for (const [n, amt] of this._cashSeen) {
      if (listed.has(n)) continue;
      okBar(_t("cashedOk", "✓ Cashed out — back in your main-chain wallet.") + " (+" + rawToNado(BigInt(amt || 0)) + " NADO)");
      delete this._cashGate[n];
    }
    this._cashSeen = listed;
    for (const p of d.pending) {
      const n = String(p.nonce);
      if (!p.proof) continue;                                   // not covered by a settled root yet — next settle
      const g = this._cashGate[n];
      if (g && now < g.until) continue;                         // a claim for it is on its way
      const amt = rawToNado(BigInt(p.amount || 0));
      const label = _t("cashClaimLabel", "receive your cash-out of {a} NADO", { a: amt });
      const finish = () => alertBar(_t("cashFinish", "Your cash-out of {a} NADO is ready — finish it in your wallet.", { a: amt }),
        _t("cashFinishBtn", "Finish in wallet"), () => this._goRedirect({ bridge_claim: { nonce: n }, label }, { phase: "bridge_claim" }));
      this._cashGate[n] = { until: now + 120000 };
      if (this._bgOff) { this._cashGate[n].until = now + 600000; finish(); break; }   // known: no silent signing here
      this._goBackground({ bridge_claim: { nonce: n }, label }, null, false,
        () => { this._cashGate[n] = { until: now + 600000 }; finish(); },
        (ok) => { if (!ok) this._cashGate[n] = { until: now + 30000 }; });   // refused (e.g. relay blip): retry soon
      break;                                                    // one claim per pass — the queue stays shallow
    }
  }
  async _cursor() {
    try {
      const s = await (await fetch(base() + "/exec/root?ns=" + this.ns + "&provisional=1", { cache: "no-store" })).json();
      const c = s.cursor != null ? Number(s.cursor) : this.cursor;
      // STALL CLOCK: remember when the cursor last MOVED. A node that has fallen behind the network (or a
      // partition that stopped producing) still answers every request perfectly — it just never advances —
      // so "confirming on-chain (~1 min)…" would sit there forever while the truth is "no blocks are being
      // made". Nothing a player submits can land until this moves, and saying so is the difference between
      // "the game ate my egg" and "the chain is catching up". Only the FIRST observation seeds the clock.
      if (this._cursorAt == null || c !== this.cursor) this._cursorAt = this._nowMs();
      this.cursor = c;
      if (s.block_ts != null) this.now = Number(s.block_ts);
    } catch {}
  }
  // chainStalled(): ms the exec cursor has been frozen, or 0 while blocks are flowing. STALL_MS is ~7 block
  // times, so ordinary jitter (a slow block, one missed poll) never trips it — only a real halt does.
  chainStalled() { return this._cursorAt != null && this._nowMs() - this._cursorAt > STALL_MS ? this._nowMs() - this._cursorAt : 0; }
  // chainNow(): the L1 wall-clock the contracts see (the TIME opcode), in epoch seconds. Prefer the chain's
  // clock over the browser's so a skewed local clock can't misjudge a deadline; fall back to Date.now() until
  // the first root poll lands.
  chainNow() { return this.now != null ? this.now : Math.floor(Date.now() / 1000); }
  // storage(opts): fetch the contract's PROVISIONAL storage. opts.append = list of APPEND-ONLY map names
  // (settled flags, moves, results, hit-counts — state that only ever GROWS and never legitimately reverts).
  // The provisional read tracks the L1 tip, so a shallow reorg can momentarily drop a just-included tx and make
  // a signed action "blip" out for a poll. We STICKY-MERGE those append-only maps: any key present a moment ago
  // but missing now is held for STICKY_GRACE_MS (a real deep-reorg removal still clears after the grace). So a
  // move/shot/result you've seen never flickers away; the chain stays a background confirmer, not a flicker source.
  //
  // The table-EXISTENCE map `ta` (banker) — what bg.read keys {exists:true} on — is ALWAYS sticky-
  // merged, even when a game passes no opts.append: a table you just opened is the freshest, therefore most
  // reorg-vulnerable, write, and a table blinking out of the list for a poll is exactly the "I don't see my
  // table / confirming forever" symptom. `ta` is append-only until an explicit `close` (which sets tz, keeping
  // ta), so a real removal still clears after the grace. The MUTABLE per-table maps (bankroll/pot/committed) are
  // deliberately NOT held so live figures stay live. This makes every banked game's table list flicker-proof
  // from one place — no per-game opt-in — and games with a per-user existence map still add it via opts.append.
  async storage(opts) {
    try {
      const sto = (await (await fetch(base() + "/exec/contract?ns=" + this.ns + "&cid=" + this.cid + "&provisional=1", { cache: "no-store" })).json()).storage || {};
      this.online = true;
      // CENTRAL anti-flicker: protect EVERY map from provisional-read blips (a key that momentarily vanishes is
      // held for the grace window), so nothing jitters — egg↔pet, tables/games appearing+vanishing, etc. Games
      // no longer need to hand-list sticky maps; opts.append is still honoured (useful before a map first appears).
      const names = new Set(["ta", ...((opts && opts.append) || [])]);
      for (const k in sto) if (sto[k] && typeof sto[k] === "object") names.add(k);
      const prev = this._stickyPrev; if (prev) for (const k in prev) if (prev[k] && typeof prev[k] === "object") names.add(k);
      return this._stickMerge(sto, [...names]);
    } catch { this.online = false; return null; }
  }
  // Read-only contract call via GET /exec/view — how a game reads hash-keyed (per-user) zkVM slots that
  // decode_view can't enumerate (e.g. bet's claimable_of/stake_of). Returns the method's RET value as a
  // BigInt (the server sends it as a STRING so amounts/hashes over 2^53 survive JSON.parse), or null on
  // error. A non-numeric RET falls back to the raw value. Args may be ints or address strings.
  async view(method, args) {
    try {
      // a BUSY exec node answers 429 (its view slots are full: execnode.h_view) — retry briefly, never read a busy
      // answer as "no value" (a claimable amount would show as nothing)
      const url = base() + "/exec/view?ns=" + this.ns + "&cid=" + this.cid
        + "&method=" + encodeURIComponent(method) + "&args=" + encodeURIComponent(JSON.stringify(args || []));
      let res = await fetch(url, { cache: "no-store" });
      for (let i = 0; res.status === 429 && i < 2; i++) { await new Promise((ok) => setTimeout(ok, 300 * (i + 1))); res = await fetch(url, { cache: "no-store" }); }
      if (res.status === 429) return null;
      const r = await res.json();
      const v = r && (r.result !== undefined ? r.result : r.ret);
      if (v == null) return null;
      try { return BigInt(v); } catch { return v; }
    } catch { return null; }
  }
  _stickMerge(sto, append) {
    if (!append || !append.length) return sto;
    const now = this._nowMs(), prev = this._stickyPrev || {}, held = this._stickyHeld || (this._stickyHeld = {});
    for (const m of append) {
      const pv = prev[m];
      if (!pv || typeof pv !== "object") continue;             // only object MAPS are sticky (skip scalar slots)
      if (sto[m] != null && typeof sto[m] !== "object") continue;
      const cur = sto[m] || (sto[m] = {});
      for (const k in pv) {
        const hk = m + "\x00" + k;
        if (k in cur) { delete held[hk]; continue; }          // still there → clear any grace timer
        if (held[hk] == null) held[hk] = now;                 // just vanished → start the grace clock
        if (now - held[hk] < STICKY_GRACE_MS) cur[k] = pv[k]; // within grace → keep showing it (rollback flicker)
        else delete held[hk];                                 // grace expired → accept the removal
      }
    }
    this._stickyPrev = sto;
    return sto;
  }
  _nowMs() { try { return Date.now(); } catch (e) { return (this._mono = (this._mono || 0) + 3000); } }
  // whereIs(kind, id, openedTs): the ONE "why can't I see my table/game" message. Tri-state on this.online so
  // an unreachable/restarting exec node is reported as exactly that — never as a missing table. openedTs (ms,
  // optional) is when the player submitted the open, for confirming-vs-rejected wording.
  whereIs(kind, id, openedTs) {
    if (this.online === null) return _t("whereLoading", "Loading {kind} #{id} from the chain…", { kind, id });
    if (this.online === false) return _t("whereOffline", "Can't reach the chain right now — reconnecting… your {kind} and funds are safe on-chain.", { kind });
    // The node answers but produces nothing: no submission can land until blocks resume, so never blame the
    // player's tx for it. Say what is actually happening and that waiting is the whole remedy.
    const stalled = this.chainStalled();
    if (stalled) return _t("whereStalled", "The chain isn't advancing right now (this node is catching up — {mins} min). Nothing is lost: your {kind} appears as soon as blocks resume.",
                           { kind, mins: Math.max(1, Math.round(stalled / 60000)) });
    // We ALWAYS check the exec balance BEFORE submitting (canPay), so a "didn't confirm" is never a funds
    // problem — it's the network not landing it in time. Say that plainly and point to the retry; never ask
    // the user a question they can't answer, and never touch their money to find out.
    if (openedTs) return Date.now() - openedTs > 150000
      ? _t("whereFailed", "{kind} #{id} didn't confirm — the network was busy. Your funds weren't touched; tap Re-open to try again.", { kind, id })
      : _t("whereConfirming", "{kind} #{id} is confirming on-chain (~1 min)…", { kind, id });
    return _t("whereMissing", "{kind} #{id} isn't on-chain yet — if you just opened it, give it ~1 min; otherwise check the ID.", { kind, id });
  }
}

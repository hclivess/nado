// dex.js — NADO DEX: a constant-product AMM (x·y=k) for NADO ↔ asset pairs on the execution layer.
// Built on the shared dApp SDK (nadodapp.js): the wallet round-trip, the confirming→confirmed lifecycle,
// balances and i18n are the SDK's, not this page's.
//
// WHAT THE CONTRACT IMPOSES ON THIS UI (execnode/games/dex.py):
//  * A call carries exactly ONE asset, so adding liquidity is TWO transactions into a POSITION you own —
//    fundn (NADO side) then fundt (token side) — and join() mints the shares. The UI walks that instead of
//    pretending it is one click, and refund() takes a half-finished deposit back at any time.
//  * Reserves are held in UNITs of 1e8 raw (0.01 NADO). Everything user-facing is NADO; the conversion is
//    in ONE place here (toUnits/fromUnits) so no other line has to remember the scale.
//  * The quote recomputes out = RT·dxf/(RN+dxf), dxf = dx·9970/10000, EXACTLY as the contract does, in
//    BigInt. A float quote would drift from the chain and mis-set minOut, turning a good swap into a revert.
import { htlcScript, p2wshAddress } from "./btcleg.js";
import { blake2s, personOf, bytesWord, hashWords } from "./blake2s.js";
import { claimTx, refundTx, addressToScript, genKeypair } from "./btcsign.js";
import { htlcAbi, htlcErc20Abi, erc20Abi, erc20Meta, toUnitsDec, fromUnitsDec, ethKeypair, ethAddress, ethBalance, tokenBalance, pageLeg, sweepAll } from "./ethsign.js";
import { NadoDapp, rawToNado, nadoToRaw, _m, $, gate, wireWallet, financeLabels, stickyInputs, alertBar, loadQR, isAddress,
         orderCards, disp, share, installModes, algHashn, base, esc, randId, enhanceSelect, refreshPickers,
         renderWallet,
         uiConfirm, uiPrompt, enhanceFile,
         blocksToTime } from "./nadodapp.js";

const CID = "08b256c6278ef1f6eed766c08095b460";
const dapp = new NadoDapp({ cid: CID, app: "Dex" });

const UNIT = 100000000n;              // 1e8 raw = 0.01 NADO — must match dex.UNIT
const FEE_NUM = 9970n, FEE_DEN = 10000n;
const ID_MAX = 4294967296;            // 2^32 — ids are slot keys (see the contract's slot model)

const LS_POS = "nado_dex_pos";
function posFor(poolId) {                            // your LP slot for this pool — created once, invisibly
  let m = {}; try { m = JSON.parse(localStorage.getItem(LS_POS) || "{}"); } catch (e) {}
  // a slot belongs to the first wallet that deposits into it (dex.py fundn). A second wallet in the same browser was handed
  // the first one's slot and the contract refused its every deposit; it gets its own (posTaken, 2026-12-23)
  const own = poolId + ":" + dapp.me, k = m[own] ? own : poolId;
  if (!m[k]) { m[k] = randId(); try { localStorage.setItem(LS_POS, JSON.stringify(m)); } catch (e) {} }
  return m[k];
}
function posTaken(poolId) {                          // that slot is another wallet's: this wallet gets one of its own
  let m = {}; try { m = JSON.parse(localStorage.getItem(LS_POS) || "{}"); } catch (e) {}
  m[poolId + ":" + dapp.me] = randId(); try { localStorage.setItem(LS_POS, JSON.stringify(m)); } catch (e) {}
}
const toUnits = (nado) => { try { return BigInt(nadoToRaw(nado)) / UNIT; } catch (e) { return 0n; } };
const fromUnits = (u) => rawToNado((BigInt(u) * UNIT).toString());
// A pool counts a token in the same UNIT-sized steps as NADO, but the token's own decimals decide what a
// raw unit MEANS — a 0-decimal token's pool unit is 10^10 whole tokens. These two are the only place that
// scale lives; NADO keeps toUnits/fromUnits.
const tokDec = (assetId) => { const m = tokMeta(assetId); return m ? Number(m.dec) || 0 : 10; };
function tokToUnits(str, assetId) {                    // "12.5" of a d-decimal token -> pool units (floored)
  const [i, f = ""] = String(str || "").trim().replace(",", ".").split(".");
  if (!/^\d*$/.test(i) || !/^\d*$/.test(f)) return 0n;
  const d = tokDec(assetId);
  const raw = BigInt((i || "0") + (f + "0".repeat(d)).slice(0, d));
  return raw / UNIT;
}
function tokFromUnits(u, assetId) {                    // pool units -> a decimal string in the token's own decimals
  const d = tokDec(assetId), raw = (BigInt(u) * UNIT).toString().padStart(d + 1, "0");
  const ip = raw.slice(0, raw.length - d), fp = d ? raw.slice(raw.length - d).replace(/0+$/, "") : "";
  return fp ? ip + "." + fp : ip;
}

let lastSto = null;
let assetReg = {};
const _pickerApi = {};             // id -> the picker wrapping that <select>, so labels follow dynamic options                                   // key: String(Number(id)) -> {sym, name, dec, id}
const akey = (id) => String(Number(id));
const tokMeta = (id) => assetReg[akey(id)] || null;
const tokSym = (id) => (tokMeta(id) || {}).sym || "token";
const tokName = (id) => { const m = tokMeta(id); return m ? (m.name || m.sym) : LT("unknownTok", "unknown token"); };
async function refreshAssets() {
  try {
    // TWO requests on purpose: ?holder= filters the registry down to assets you already hold (the node
    // skips zero balances), so asking with it was hiding every token from the pickers. The unfiltered
    // registry is what a trader needs to SEE; the holder pass only adds what you own.
    const [reg, mine] = await Promise.all([
      (await fetch(base() + "/exec/assets?ns=" + dapp.ns, { cache: "no-store" })).json(),
      dapp.me ? (await fetch(base() + "/exec/assets?ns=" + dapp.ns + "&holder=" + encodeURIComponent(dapp.me),
                             { cache: "no-store" })).json() : Promise.resolve({ assets: [] }),
    ]);
    const map = {};
    for (const a of (reg.assets || [])) map[akey(a.id)] = { sym: a.sym, name: a.name, dec: Number(a.dec) || 0,
      id: String(a.id), bal: null, supply: String(a.supply || "0"), mint: !!a.mintable, holders: Number(a.holders) || 0 };
    for (const a of ((mine && mine.assets) || []))
      if (map[akey(a.id)]) map[akey(a.id)].bal = a.balance != null ? String(a.balance) : null;
    if (Object.keys(map).length || !Object.keys(assetReg).length) assetReg = map;
  } catch (e) { /* keep the last good registry */ }
}
let sel = null;                       // selected pool id
let render = () => {};

// ---- reads (dex storage schema: ast/rn/rt/sup keyed by pool id) -------------------------------------
const poolIds = (sto) => Object.keys(_m(sto, "ast") || {}).filter((id) => !curveRunning(sto, id));   // curves: Launch tab
const poolOf = (sto, id) => ({
  id: Number(id),
  asset: String((_m(sto, "ast") || {})[id] || ""),
  rn: BigInt((_m(sto, "rn") || {})[id] || 0),
  rt: BigInt((_m(sto, "rt") || {})[id] || 0),
  sup: BigInt((_m(sto, "sup") || {})[id] || 0),
  kind: Number((_m(sto, "kind") || {})[id] || 0),       // 0 pool · 1 a launch's curve · 2 a graduated launch
});
// LIVE: reserves on both sides and either LP shares or a graduated launch's locked liquidity (no shares by design —
// doc/launchpad.md: nobody can ever withdraw it). A curve still on its bonding curve trades in the Launch tab.
const livePool = (p) => p.rn > 0n && p.rt > 0n && (p.sup > 0n || p.kind === 2);
const curveRunning = (sto, id) => Number((_m(sto, "kind") || {})[id] || 0) === 1;

// The EXACT contract formula, in BigInt. Drift here shows up as a swap that reverts on minOut.
function quoteOut(inUnits, resIn, resOut) {
  if (inUnits <= 0n || resIn <= 0n || resOut <= 0n) return 0n;
  const dxf = (inUnits * FEE_NUM) / FEE_DEN;
  if (dxf <= 0n) return 0n;
  return (resOut * dxf) / (resIn + dxf);
}

function execUnits() {                                 // your spendable NADO on the exchange, in pool units
  try { return dapp.me ? BigInt(dapp.exec || 0n) / UNIT : null; } catch (e) { return null; }
}
function tokenUnits(assetId) {                        // your balance of the pool's token, in pool units
  const m = tokMeta(assetId);
  if (!dapp.me || !m || m.bal == null) return null;
  try { return BigInt(m.bal) / UNIT; } catch (e) { return null; }
}
// Price = tokens per NADO in the token's OWN decimals. The pool counts both sides in UNIT-sized steps, so
// the unit ratio rt/rn must be scaled by 10^(10-dec) — a 0-decimal token's pool unit is 10^10 tokens.
const pScale = (assetId) => 10 ** (10 - tokDec(assetId));
const midPrice = (p) => (p.rn > 0n ? Number(p.rt) / Number(p.rn) * pScale(p.asset) : 0);   // display only, never minOut

// ---- rendering ---------------------------------------------------------------------------------------
function renderPools() {
  const box = $("pools");
  if (!box) return;
  const ids = lastSto ? poolIds(lastSto) : [];
  if (!lastSto) { box.innerHTML = `<p class="small dim"><span class="spin"></span> ${esc(LT("mtLoading", "Loading markets…"))}</p>`; return; }
  if (!ids.length) {
    box.innerHTML = `<p class="small dim">${esc(LT("plNone", "No pools yet — open one below and seed it."))}</p>`;
    return;
  }
  box.innerHTML = ids.map((id) => {
    const p = poolOf(lastSto, id);
    const on = String(p.id) === String(sel) ? " sel" : "";
    const sym = tokSym(p.asset), live = livePool(p);
    const price = live ? nadoPerTok(p) : 0;            // NADO per coin, as the header says (it showed tokens per NADO)
    const st = live ? stats24(p.id, midPrice(p)) : null;
    const pc = live ? (ixChange(p.id, "h24", price, p.asset) ?? (st ? (1 / (1 + st.pct / 100) - 1) * 100 : null)) : null;
    const chg = pc != null ? (pc >= 0 ? "+" : "") + pc.toFixed(2) + "%" : "—";
    const cls = pc != null ? (Math.abs(pc) < 0.005 ? "" : pc > 0 ? "up" : "dn") : "";
    return `<div class="poolrow${on}" data-pool="${p.id}" style="cursor:pointer">
      <div class="pmain"><span class="tok" aria-hidden="true">${tokMark(sym)}</span><div><b>${esc(sym)} / NADO</b><div class="small dim">${esc(live ? LT("plLiq", "{n} NADO liquidity", { n: fromUnits(p.rn) }) : LT("plEmpty", "empty — needs liquidity"))}</div></div></div>
      <div class="num">${live ? fmtShort(price) + " NADO" : ""}</div>
      <div class="chgc ${cls}">${live ? chg : ""}</div>
    </div>`;
  }).join("");
  box.querySelectorAll(".poolrow").forEach((el) => {
    el.onclick = () => { sel = el.getAttribute("data-pool"); syncUrl(true); render(); };
  });
}

// ---- SUPPLYING LIQUIDITY (#258): one form, one button. A transaction carries one currency, so supplying takes a NADO deposit,
// a token deposit and a join; the page used to show those as three numbered buttons to press in the right order, never said
// which had landed, and let a deposit be sent twice. Now the button is always the NEXT step, and what has landed is read from
// the contract (/exec/amm/position), so a reload or another tab continues where the chain is. Pinned by
// tests/test_supplying_liquidity_is_one_button_that_follows_the_chain.py.
const LQ_MIN = 1000n;                                 // dex.py MIN_SEED: what each side of an empty pool needs
// The next step for these amounts. pos = what the chain holds for you: pn/pt deposited and not yet in the pool, sh your shares.
// In a pool with a price the token side is what join() asks for that NADO (the same floors as the contract), whatever was
// typed; in an empty one both sides are the person's own, and set the price.
function lqPlan(p, pos, wantN, wantT) {
  const n = wantN > pos.pn ? wantN : pos.pn, live = p.rn > 0n && p.sup > 0n;
  const sh = live ? n * p.sup / p.rn : n;
  const t = live ? sh * p.rt / p.sup : wantT > pos.pt ? wantT : pos.pt;
  const out = { n, t, sh, units: 0n };
  if (n <= 0n || (!live && t <= 0n)) return { ...out, step: "" };
  if (live ? t <= 0n : n < LQ_MIN || t < LQ_MIN) return { ...out, step: "small" };
  if (n > pos.pn) return { ...out, step: "n", units: n - pos.pn };
  if (t > pos.pt) return { ...out, step: "t", units: t - pos.pt };
  return { ...out, step: "join" };
}
let lqPos = null, lqBusy = false, lqPct = 100;
const LQ_WAIT = "nado_dex_lqwait", LQ_WAIT_MS = 180000;    // a sent step is waited for this long, then offered again
const vmDigest = (addr) => bytesWord(blake2s(new TextEncoder().encode(JSON.stringify(["zkvmaddr", String(addr)])), LP_PERSON));
async function readLq(pid) {
  if (!dapp.me) { lqPos = { pid, id: 0, pn: 0n, pt: 0n, sh: 0n }; return; }
  const id = posFor(pid);
  try {
    const r = await fetch(base() + "/exec/amm/position?ns=" + dapp.ns + "&provisional=1&id=" + id, { cache: "no-store" }), j = await r.json();
    // only the node's own "no such position" means nothing is there; any other failed read keeps the last reading
    if (!j.position && !(r.status === 404 && j.error === "no such position")) return;
    const v = j.position || {}, own = BigInt(v.owner_digest || 0), pn = BigInt(v.pending_nado_units || 0), pt = BigInt(v.pending_coin_units || 0), sh = BigInt(v.shares || 0);
    if (own !== 0n && own !== BigInt(vmDigest(dapp.me))) return posTaken(pid);
    lqPos = { pid, id, pn, pt, sh };
    const w = lpRead(LQ_WAIT, null);
    if (w && w.id === id && (w.was !== [pn, pt, sh].join() || Date.now() - w.at > LQ_WAIT_MS)) {
      lpWrite(LQ_WAIT, null);
      if (w.step === "join" && sh > BigInt(w.was.split(",")[2])) lqType("", "");     // it is in the pool: the form is empty again
    }
  } catch (e) {}
}
const lqMine = () => (lqPos && String(lqPos.pid) === String(sel) && (!dapp.me || lqPos.id === posFor(sel)) ? lqPos : null);
const lqSent = (pos, step) => lpWrite(LQ_WAIT, { id: pos.id, step, was: [pos.pn, pos.pt, pos.sh].join(), at: Date.now() });
let lqTyping = false;                                  // stickyInputs listens for "input", and so does lqPair: not for our own
function lqType(n, t) {                                // write both boxes, and let stickyInputs remember them
  lqTyping = true;
  try { for (const [id, v] of [["addN", n], ["addT", t]]) { const e = $(id); if (e) { e.value = v; e.dispatchEvent(new Event("input")); } } }
  finally { lqTyping = false; }
}
// in a pool with a price, either amount gives the other
function lqPair(from) {
  if (lqTyping || !sel || !lastSto) return;
  const p = poolOf(lastSto, sel);
  if (p.rn > 0n && p.sup > 0n) {
    const raw = ($(from).value || "").trim();
    if (!raw) lqType("", "");
    else if (from === "addN") { const u = toUnits(raw), t = u * p.sup / p.rn * p.rt / p.sup; lqType($("addN").value, t > 0n ? tokFromUnits(t, p.asset) : ""); }
    else { const u = tokToUnits(raw, p.asset), n = (u * p.rn + p.rt - 1n) / p.rt; lqType(n > 0n && u > 0n ? fromUnits(n) : "", $("addT").value); }
  }
  paintLiq();
}
async function renderLiq() {
  if (!$("btnLq") || curMode !== "pool" || !sel || !lastSto) return;
  paintLiq();
  if (lqBusy) return;
  lqBusy = true;
  try { await readLq(sel); } finally { lqBusy = false; }
  paintLiq();
}
const lqNow = () => {
  const p = poolOf(lastSto, sel), pos = lqMine();
  return { p, pos, sym: tokSym(p.asset), plan: pos && lqPlan(p, pos, toUnits(($("addN").value || "").trim()), tokToUnits($("addT").value, p.asset)) };
};
function paintLiq() {
  const btn = $("btnLq"); if (!btn || !sel || !lastSto) return;
  const { p, pos, sym, plan } = lqNow(), live = p.rn > 0n && p.sup > 0n, tok = (u) => tokFromUnits(u, p.asset);
  const set = (id, v) => { const e = $(id); if (e && e.textContent !== v) e.textContent = v; };
  const show = (id, on) => $(id).classList.toggle("hidden", !on);
  set("lqSym", sym); $("lqPosId").innerHTML = LT("lqPosId", "Your position in this pool has the number {id}. The chain keeps it under your wallet's address, so you see it on every device where you use this wallet.", { id: `<span class="mono">${esc(String(posFor(p.id)))}</span>` });
  const bn = execUnits(), bt = tokenUnits(p.asset);
  set("lqBalN", bn == null ? "" : LT("swBal", "Balance {v}", { v: fromUnits(bn) })); set("lqBalT", bt == null ? "" : LT("swBal", "Balance {v}", { v: tok(bt) }));
  // the price these amounts go in at
  const px = live ? nadoPerTok(p) : plan && plan.n > 0n && plan.t > 0n ? nadoPerTok({ ...p, rn: plan.n, rt: plan.t }) : 0;
  set("lqPx", !px ? "" : live ? LT("lqPriceAt", "Pool price: 1 {s} = {p} NADO", { s: sym, p: fmtPrice(px) }).replace("= <", "<") : LT("lqPriceSet", "You set the opening price: 1 {s} = {p} NADO", { s: sym, p: fmtPrice(px) }).replace("= <", "<"));
  const w = lpRead(LQ_WAIT, null), wait = !!(w && pos && w.id === pos.id), typed = (id) => Number($(id).value) > 0;
  // amounts typed and too small to count (the contract counts in whole units) get the minimum named, not "enter an amount"
  const k = !plan ? "" : plan.step || (typed("addN") && (live || typed("addT")) ? "small" : "");
  const no = plan && dapp.me && (k === "n" ? bn != null && plan.units > bn : k === "t" ? bt != null && plan.units > bt : false);
  const label = !pos ? LT("lqReading", "Reading your position…") : wait ? LT("lqWait", "Confirming on the chain…")
    : k === "" ? LT("otcEnterAmt", "Enter an amount")
    : k === "small" ? LT("lqSmall", "Start with at least {a} NADO and {b} {s}", { a: fromUnits(live ? p.rn / (p.rt < p.rn ? p.rt : p.rn) + 1n : LQ_MIN), b: tok(live ? 1n : LQ_MIN), s: sym })
    : no ? LT("lqShort", "Not enough {s}", { s: k === "n" ? "NADO" : sym })
    : k === "n" ? LT("lqDep", "Deposit {a} {s}", { a: fromUnits(plan.units), s: "NADO" })
    : k === "t" ? LT("lqDep", "Deposit {a} {s}", { a: tok(plan.units), s: sym }) : LT("lqAdd", "Add liquidity");
  if (!btn.dataset.busy) { set("btnLq", label); btn.disabled = !pos || wait || !k || k === "small" || no; }
  const at = { n: 1, t: 2, join: 3 }[k];
  set("lqStep", at && !wait ? LT("lqStepOf", "Step {n} of 3. Each step is one approval, and deposits stay yours until the last.", { n: at }) : "");
  // what is deposited and not in the pool yet, and what is in it
  const held = !!pos && (pos.pn > 0n || pos.pt > 0n);
  show("lqHeld", held); show("exitRow", !!pos && pos.sh > 0n && p.sup > 0n);
  if (held) set("lqHeldV", LT("lqHeldV", "Deposited, not in the pool yet: {a} NADO + {b} {s}", { a: fromUnits(pos.pn), b: tok(pos.pt), s: sym }));
  if (pos && pos.sh > 0n && p.sup > 0n) {
    const pc = Number(pos.sh * 10000n / p.sup) / 100;
    set("lqMineV", LT("lqMineV", "{a} NADO + {b} {s}, {p}% of the pool", { a: fromUnits(p.rn * pos.sh / p.sup), b: tok(p.rt * pos.sh / p.sup), s: sym, p: pc < 0.01 ? "<0.01" : pc }));
    document.querySelectorAll("#lqPcts button").forEach((b) => { const on = Number(b.dataset.p) === lqPct; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  }
}
// BUY / SELL (operator 2026-12-13: "there are no buy/sell buttons anywhere and that's very unfamiliar to users").
// A pool market is TOKEN / NADO, so Buy = pay NADO for the token (n2t) and Sell = the token for NADO (t2n) — the side
// tabs, the green or red trade button and the market header's two buttons all say it in those words. `#dir` stays the one
// value every quote reads; these only set and show it.
function paintSwapSide(dir, sym) {
  const tabs = $("swapSide");
  // the toggle says Buy / Sell (Launchy, Uniswap); the ONE main action names the token, in the DEX's own colour (#232)
  if (tabs) tabs.querySelectorAll("button[data-dir]").forEach((b) => {
    const on = b.dataset.dir === dir;
    b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on));
    b.textContent = b.dataset.dir === "n2t" ? LT("bsBuy", "Buy") : LT("bsSell", "Sell");
  });
  const btn = $("btnSwap");
  if (btn && !btn.disabled) btn.textContent = dir === "n2t" ? LT("bsBuyS", "Buy {s}", { s: sym }) : LT("bsSellS", "Sell {s}", { s: sym });
}
// a token's mark: NADO's own, or a disc in a colour fixed by the symbol with its initials — drawn, never an emoji (#232)
const nadoMarkSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#0f2a26"/><path d="M7 16.5V7.5l10 9V7.5" fill="none" stroke="#35d6b4" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function tokMark(sym) {
  sym = String(sym || "?").toUpperCase();
  if (sym === "NADO") return nadoMarkSvg;
  let h = 0; for (const ch of sym) h = (h * 31 + ch.charCodeAt(0)) % 360;
  // a solid colour fixed by the symbol: a gradient needs an element id, and the same id in several marks on one page
  // (two coins with one symbol, the card and the header) fails to resolve and the disc vanishes
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="hsl(${h},62%,46%)"/><circle cx="12" cy="12" r="11.5" fill="none" stroke="rgba(255,255,255,.18)"/>`
    + `<text x="12" y="15.5" text-anchor="middle" font-size="${sym.length > 2 ? 7.5 : 9.5}" font-weight="800" fill="#fff" font-family="system-ui,sans-serif">${esc(sym.slice(0, 3))}</text></svg>`;
}
const tokPill = (sym) => `<span class="tm">${tokMark(sym)}</span><span>${esc(sym)}</span>`;
// what 1 NADO is worth in dollars now (the price card's figure), or 0 when nothing prices it
const nadoUsdNow = () => { try { const p = nadoPriceNow(); return p && p.usd ? p.usd : 0; } catch (e) { return 0; } };
const usdLine = (nado) => { const u = nadoUsdNow(); return u && nado > 0 ? "≈ " + usdFmt(nado * u) : ""; };
// a NADO amount as dollars when NADO has a dollar price, else in NADO — the header's large figures
const usdOrNado = (nado) => { const u = nadoUsdNow(); return !(nado > 0) ? "—" : u ? usdFmt(nado * u) : fmtShort(nado) + " NADO"; };
function setFigs(rows) {
  const el = $("mktFigs"); if (!el) return;
  el.innerHTML = rows.map(([l, v]) => `<div class="fig"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div></div>`).join("");
}
function setSwapSide(dir) {
  const d = $("dir"); if (!d || d.value === dir) return renderSwap();
  d.value = dir; const a = $("swapAmt"); if (a) a.value = ""; renderSwap();
}
function setOtcSide(kind) {
  const k = $("otcKind"); if (k) k.value = String(kind);
  const tabs = $("otcSide");
  if (tabs) tabs.querySelectorAll("button[data-kind]").forEach((b) => {
    const on = b.dataset.kind === String(kind); b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
  // the boxes say which way the coins go: selling NADO you pay NADO and receive the coin, buying the other way round
  const sell = String(kind) !== "2", nl = $("otcNadoLbl"), cl = $("otcCoinLbl");
  if (nl) nl.textContent = sell ? LT("swPay", "You pay") : LT("swGet", "You receive");
  if (cl) cl.textContent = sell ? LT("swGet", "You receive") : LT("swPay", "You pay");
  // the box you pay from comes first, as on every swap panel (#234: buying NADO read "You receive NADO" above "You pay")
  const nb = $("otcNadoBox"), cb = $("otcCoinBox"), px = $("otcPxRow");
  if (nb && cb && px) { const [a, z] = sell ? [nb, cb] : [cb, nb]; a.after(px); px.after(z); }
  kindHint();
  otcBtn();
}
// THE FORM TAKES THE BOOK FIRST (#234, operator 2026-12-14: "You pay 10 NADO - is there no automatching?"). An amount at a
// price that crosses open orders takes them, best price first, as an exchange's order does; only what is left is posted.
// One secret per swap still holds: a part of an order (#236, fill_part) is a child order of its own that the maker arms
// with a FRESH secret, so revealing one part's secret opens no other part and not the order. Each taken order or part is
// its own swap, one at a time; when nothing at the price can be taken, the best order is named with what is left of it.
function otcMatch() {
  const buy = (($("otcKind") || {}).value) === "2", px = otcPxNado(), want = otcNum("otcNado");
  if (!(want > 0) || !(px > 0)) return { take: [], n: 0, f: 0, best: null };
  // buying NADO takes asks that give at least px NADO per coin; selling takes bids that ask at most px
  const side = otcOrders().filter((x) => x.st === 1 && x.kind !== OTC_INTRA && mktKeyOf(x) === xsel && otcLeft(x) > 0
      && otcRem(x) > 0n && !(dapp.me && x.maker === dapp.me) && (x.kind === OTC_ASK) === buy && otcPrice(x) > 0
      // the shown price is rounded to six figures (1492.54 for 1492.5373…), so "at this price" allows that rounding
      && (buy ? otcPrice(x) >= px * (1 - 5e-6) : otcPrice(x) <= px * (1 + 5e-6)))
    .sort((a, b) => buy ? otcPrice(b) - otcPrice(a) : otcPrice(a) - otcPrice(b));
  // #236: an order is taken in part like on any exchange — the amount typed is taken order by order, best price first,
  // and the last order only in part (otcPartSize keeps every part and every remainder at least PART_MIN)
  const wantRaw = (() => { try { return BigInt(nadoToRaw(String(($("otcNado") || {}).value || "").trim().replace(/[\s']/g, "").replace(",", "."))); } catch (e) { return 0n; } })();
  const take = []; let got = 0n, f = 0;
  for (const x of side) {
    if (got >= wantRaw) break;
    const a = otcPartSize(x, wantRaw - got);
    if (a <= 0n) continue;
    take.push(Object.assign({}, x, { takeRaw: a })); got += a; f += Number(otcPartF(x, a)) || 0;
  }
  return { take, n: Number(got) / 1e10, f, best: take.length ? null : side[0] || null };
}
const otcNice = (v) => otcFmt(v, v >= 1 ? 4 : 8) || "0";
function otcMatchLine(m) {
  const el = $("otcMatch"); if (!el) return;
  const c = (NETS[(($("otcNet") || {}).value)] || {}).coin || "";
  if (m.take.length) {
    const rest = otcNum("otcNado") - m.n;
    el.innerHTML = esc(LT("mtTakes", "Takes {k} {k|one:order|other:orders} from the book: {n} NADO for {f} {c}.", { k: m.take.length, n: otcNice(m.n), f: otcNice(m.f), c }))
      + (m.take.length > 1 ? " " + esc(LT("mtOneByOne", "Each is its own swap, taken one after another.")) : "")
      + (rest > 1e-9 ? " " + esc(LT("mtRest", "Then post the other {r} NADO as your order.", { r: otcNice(rest) })) : "");
  } else if (m.best) {
    el.innerHTML = esc(LT("mtBest", "The best order at this price is {n} NADO for {f} {c} — a part of it is at least 0.1 NADO.",
      { n: otcNice(Number(otcRem(m.best)) / 1e10), f: otcNice(Number(otcPartF(m.best, otcRem(m.best))) || 0), c }))
      + ` <button type="button" class="linkish" id="otcTakeBest" data-o="${m.best.o}">${esc(LT("pTake", "Take this order"))}</button>`;
    const tb = $("otcTakeBest"); if (tb) tb.onclick = (e) => otcTakeFromForm(e.currentTarget, m.best.o);
  } else el.innerHTML = "";
  el.classList.toggle("hidden", !el.innerHTML);
}
// taking from the form is the book's own Take: no wallet open starts at the wallet
function otcTakeFromForm(btn, o, takeRaw) {
  if (!dapp.me && $("hdrWallet")) return $("hdrWallet").click();
  otcTakeN = takeRaw ? BigInt(takeRaw) : 0n;        // #236: the form already says how much — the take does not ask again
  return runAction(btn, () => otcAction("fillask", o, btn));
}
// THE POST BUTTON NAMES THE SIDE THAT IS SELECTED, ALWAYS (#234: a disabled button kept "Post sell order" under the
// Buy tab, because the label was only rewritten while enabled) — and, like Uniswap's, says what is missing instead
let otcAddrOk = false;
let otcTakeN = 0n;                                   // the amount the form's take carries into fillask (0 = ask)
function otcBtn() {
  const pb = $("btnOtcPost"); if (!pb) return;
  const buy = (($("otcKind") || {}).value) === "2", n = NETS[($("otcNet") || {}).value] || {};
  const amt = Number((($("otcNado") || {}).value || "").replace(",", ".")) > 0 && Number((($("otcFAmt") || {}).value || "").replace(",", ".")) > 0;
  const m = amt ? otcMatch() : { take: [], n: 0, f: 0, best: null };
  otcMatchLine(m);
  pb.dataset.take = m.take.length ? String(m.take[0].o) : "";
  pb.dataset.takeRaw = m.take.length ? String(m.take[0].takeRaw) : "";     // #236: the part of it the form takes
  // taking needs no address here: the take asks for it (or connects the wallet) the way the book's Take does
  pb.textContent = !amt ? LT("otcEnterAmt", "Enter an amount")
    // the button names the ONE swap a click starts (the first order); the line under it counts the rest
    : m.take.length ? (n1 => buy ? LT("bBuyN", "Buy {n} NADO…", { n: n1 }) : LT("bSellN", "Sell {n} NADO…", { n: n1 }))(otcNice(Number(m.take[0].takeRaw) / 1e10))
    : !otcAddrOk ? LT("otcEnterAddr", "Enter your {c} address", { c: n.coin || "" })
    : buy ? LT("bsPostBuy", "Post buy order") : LT("bsPostSell", "Post sell order");
  if (!pb.title) pb.disabled = !(amt && (m.take.length || otcAddrOk));    // a market-level block (title set) wins
}
// ---- the order's price, opened at the market; either amount fills the other at it ----
// INVARIANT (#258): the field reads as every other price on the page does, "1 NADO = 0.0006476 ETH". It asked for NADO per
// coin (1544.07) beside a chart, a book and a header in coin per NADO, so a price read off the chart could not be typed in.
// The book itself is held in NADO per coin (otcPrice), so the turn happens here and in otcPxMarket, nowhere else.
const otcPxNado = () => { const v = otcNum("otcPx"); return v > 0 ? 1 / v : 0; };
const otcNum = (id) => Number(((($(id) || {}).value) || "").trim().replace(/[\s']/g, "").replace(",", "."));
const otcFmt = (v, dp) => { if (!(v > 0) || !isFinite(v)) return "";
  const s = v >= 1 ? v.toFixed(Math.min(dp, 6)) : v.toFixed(Math.min(dp, Math.max(2, 5 - Math.floor(Math.log10(v)))));
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s; };
function otcMarketPx() {
  const b = bookOf(xsel); if (b.mid) return b.mid;
  const t = xTrades(xsel)[0]; return t ? otcPrice(t) : 0;
}
// A LONG AMOUNT SHRINKS TO FIT ITS BOX (#234: "0.0066999" cut mid-digit), as Uniswap's input does — never truncated
// (measured with a canvas: an input's scrollWidth does not follow its font size in Chromium, so a loop on it ran to 16 px)
let _fitCtx = null;
const fitAmt = (el) => { if (!el) return; el.style.fontSize = "";
  const cs = getComputedStyle(el), w = el.clientWidth, base = parseFloat(cs.fontSize) || 32;
  if (!w || !el.value) return;
  _fitCtx = _fitCtx || document.createElement("canvas").getContext("2d");
  _fitCtx.font = `${cs.fontWeight} ${base}px ${cs.fontFamily}`;
  const tw = _fitCtx.measureText(el.value).width;
  if (tw > w) el.style.fontSize = Math.max(16, Math.floor(base * w / tw)) + "px"; };
function otcPxSync(from) {
  const px = otcPxNado(), n = $("otcNado"), c = $("otcFAmt");
  if (px > 0 && n && c) {
    if (from === "coin") n.value = otcFmt(otcNum("otcFAmt") * px, 10);
    else c.value = otcFmt(otcNum("otcNado") / px, 18);
  }
  fitAmt(n); fitAmt(c);
  const mk = $("otcPxMkt"), m = otcMarketPx(); if (mk) mk.classList.toggle("on", m > 0 && Math.abs(px - m) <= m * 5e-6);   // the shown price is rounded to six figures
  otcBtn();
}
function otcPxMarket(force) {
  const el = $("otcPx"), m = otcMarketPx(); if (!el) return;
  // a price belongs to the market it was typed on: carried over, an ETH price stood as the BTC one (#258)
  if (el.dataset.mk !== xsel) { el.dataset.mk = xsel; delete el.dataset.touched; el.value = ""; }
  const sig = (x) => otcFmt(x, Math.max(0, 6 - Math.floor(Math.log10(x)) - 1));   // ~6 significant digits: 0.000647607
  if (m > 0 && (force || !el.dataset.touched)) { el.value = sig(1 / m); if (force) delete el.dataset.touched; otcPxSync("nado"); }
}
// the market header's Buy / Sell: this market's trade form, on that side, in view and ready to type
function tradeSide(buy) {
  if (curMode === "cross") {
    setOtcSide(buy ? 2 : 1);
    const book = $("otcBookCard"), post = $("otcPostCard");
    const hasRow = book && book.querySelector(buy ? "button.bs-row.buy" : "button.bs-row.sell");
    (hasRow ? book : post || book)?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!hasRow) setTimeout(() => { const n = $("otcNado"); if (n) n.focus({ preventScroll: true }); }, 350);
    return;
  }
  setSwapSide(buy ? "n2t" : "t2n");
  const c = $("swapCard"); if (c) c.scrollIntoView({ behavior: "smooth", block: "start" });
  setTimeout(() => { const a = $("swapAmt"); if (a) a.focus({ preventScroll: true }); }, 350);
}
function renderSwap() {
  const card = $("swapCard");
  if (!card) return;
  // a graduated launch's pool takes no liquidity (its seeding is refused on chain): no add/remove card for it
  // the liquidity card belongs to the POOL view (#234): typing an amount re-renders the swap without re-applying the
  // view gating, and it used to pop the liquidity form up under the trade panel
  gate({ swapCard: !!sel, liqCard: curMode === "pool" && !!sel && !(lastSto && poolOf(lastSto, sel).kind === 2) });
  if (!sel || !lastSto) return;
  const p = poolOf(lastSto, sel);
  const sym = tokSym(p.asset);
  const dsel = $("dir");
  if (dsel && dsel.dataset.sym !== sym) {              // keep the picker named after the ACTUAL token
    const keep = dsel.value || "n2t";
    dsel.innerHTML = `<option value="n2t">NADO → ${esc(sym)}</option><option value="t2n">${esc(sym)} → NADO</option>`;
    dsel.value = keep; dsel.dataset.sym = sym;
  }
  const dir = (dsel || {}).value || "n2t";     // n2t = sell NADO, t2n = sell token
  paintSwapSide(dir, sym);
  const inU = dir === "n2t" ? toUnits((($("swapAmt") || {}).value || "").trim()) : tokToUnits(($("swapAmt") || {}).value, p.asset);
  const out = dir === "n2t" ? quoteOut(inU, p.rn, p.rt) : quoteOut(inU, p.rt, p.rn);
  const fmtOut = (u) => dir === "n2t" ? tokFromUnits(u, p.asset) : fromUnits(u);
  // A comma decimal ("0,5") or any junk used to throw here — BEFORE the dataset below was written — so
  // the button kept signing the PREVIOUS amount while the box showed something else (audit).
  const slipPct = slipPctNow();
  // minOut = the quote reduced by the tolerance, rounded DOWN (the contract compares UNITs as integers).
  const minOut = lessSlip(out, slipPct);
  $("quote").textContent = out > 0n
    ? `${fmtOut(out)} ${dir === "n2t" ? sym : "NADO"}   (${LT("swAtWorst", "at worst {v}", { v: fmtOut(minOut) })})`
    : "—";
  card.dataset.worst = out > 0n ? fmtOut(minOut) : "";      // doSwap's warning quotes it (the label above is translated)
  const amtIn = $("swapAmt"); if (amtIn) amtIn.placeholder = "0";   // the leaders' "0": the token's name is on the pill beside it (#234)
  card.dataset.minout = String(minOut);
  card.dataset.inunits = String(inU);
  // ticket chrome: which side is which, what you hold, the rate and what the trade itself moves the price by
  const paySym = dir === "n2t" ? "NADO" : sym, getSym = dir === "n2t" ? sym : "NADO";
  const setTxt = (id, v) => { const e = $(id); if (e) e.textContent = v; };
  const pill = (id, v) => { const e = $(id); if (e && e.dataset.sym !== v) { e.innerHTML = tokPill(v); e.dataset.sym = v; } };
  pill("paySym", paySym); pill("getSym", getSym);
  const unitRate = inU > 0n && out > 0n ? Number(out) / Number(inU) : 0;
  const execRate = unitRate ? (dir === "n2t" ? unitRate * pScale(p.asset) : unitRate / pScale(p.asset)) : (dir === "n2t" ? midPrice(p) : (midPrice(p) ? 1 / midPrice(p) : 0));
  setTxt("sumRate", execRate ? `1 ${paySym} ≈ ${fmtPrice(execRate)} ${getSym}` : "—");
  const spot = dir === "n2t" ? midPrice(p) : (midPrice(p) ? 1 / midPrice(p) : 0);
  const impact = spot > 0 && execRate > 0 ? (1 - execRate / spot) * 100 : 0;
  const imp = $("sumImpact");
  card.dataset.impact = String(inU > 0n && out > 0n ? impact : 0);
  if (imp) { imp.textContent = inU > 0n && out > 0n ? impact.toFixed(2) + "%" + (impact >= 5 ? " (" + LT("swImpVHigh", "very high") + ")" : impact >= 1 ? " (" + LT("swImpHigh", "high") + ")" : "") : "—";
    imp.style.color = impact >= 5 ? "var(--danger)" : impact >= 1 ? "var(--warn)" : "var(--dim)"; }
  const qa = $("quoteAmt"); if (qa) qa.value = out > 0n ? fmtOut(out) : "";
  // the dollar value under each amount (Uniswap): the NADO side exactly, the token side at the pool's spot
  const spotNado = midPrice(p) ? 1 / midPrice(p) : 0;                   // NADO per token
  const nIn = inU > 0n ? (dir === "n2t" ? Number(fromUnits(inU)) : Number(tokFromUnits(inU, p.asset)) * spotNado) : 0;
  const nOut = out > 0n ? (dir === "n2t" ? Number(tokFromUnits(out, p.asset)) * spotNado : Number(fromUnits(out))) : 0;
  setTxt("payUsd", usdLine(nIn)); setTxt("getUsd", usdLine(nOut));
  const sc = $("slipChipV"); if (sc) sc.textContent = slipPct + "%";
  const payBalU = dir === "n2t" ? execUnits() : tokenUnits(p.asset);
  setTxt("payBal", payBalU === null ? "—" : LT("swBal", "Balance {v}", { v: (dir === "n2t" ? fromUnits(payBalU) : tokFromUnits(payBalU, p.asset)) + " " + paySym }));
  const getBalU = dir === "n2t" ? tokenUnits(p.asset) : execUnits();
  setTxt("getBal", getBalU === null ? "" : LT("swBal", "Balance {v}", { v: (dir === "n2t" ? tokFromUnits(getBalU, p.asset) : fromUnits(getBalU)) + " " + getSym }));
}

// A pool opens only when each side holds dex.py MIN_SEED units, so a token whose whole supply is less than that can
// never fill one. "Open a pool" offers the ones that can: 114 of its 115 choices were single Land plots and artworks.
const canPool = (a) => a.mint || BigInt(a.supply || 0) >= LQ_MIN * UNIT;
function fillAssetPicker(el, { withNado = true, keepValue = true, search = "", only = null } = {}) {
  if (!el) return;
  const prev = keepValue ? el.value : "";
  const q = String(search || "").trim().toLowerCase();
  const toks = Object.values(assetReg).filter((a) => (!only || only(a)) && (!q
    || (a.sym || "").toLowerCase().includes(q) || (a.name || "").toLowerCase().includes(q) || String(a.id).includes(q)));
  toks.sort((a, b) => (b.bal ? 1 : 0) - (a.bal ? 1 : 0) || String(a.sym).localeCompare(String(b.sym)));
  const opts = (withNado && (!q || "nado".includes(q)) ? [`<option value="0">NADO</option>`] : [])
    .concat(toks.map((a) => `<option value="${a.id}">${esc(a.sym)} — ${esc(a.name || a.sym)}${a.bal ? " ·" : ""}</option>`));
  const sig = opts.join("");
  if (el.dataset.sig === sig) { return; }
  el.dataset.sig = sig;
  el.innerHTML = opts.length ? opts.join("") : `<option value="">${esc(q ? LT("pickNoMatch", "no token matches that") : LT("pickNone", "no tokens yet"))}</option>`;
  if (prev && [...el.options].some((o) => o.value === prev)) el.value = prev;
}
function doRender() {
  const wc = $("walletcard"); if (wc) wc.classList.toggle("signed", !!dapp.me);
  renderWallet(dapp);                                 // who you are + both balances; without this a
                                                      // completed sign-in never showed up on the page
  fillAssetPicker($("newAsset"), { withNado: false, only: canPool });
  $("btnOpen").disabled = !$("newAsset").value;
  fillAssetPicker($("limGiveAsset"));
  fillTokenPicker();
  fillAssetPicker($("limWantAsset"));
  renderMarket();
  renderMarkets();
  renderPools();
  renderSwap();
  renderLiq();
  renderOtc();
  renderLimits();
  renderLaunch();
  refreshPickers();                                   // option lists change every poll — keep the labels honest
}

// ---- actions -------------------------------------------------------------------------------------------
function openPool() {
  const asset = (($("newAsset") || {}).value || "").trim();
  if (!asset) return alertBar(LT("opNoTok", "No tokens exist yet to pair with NADO."));
  let aidB; try { aidB = BigInt(asset); } catch (e) { return alertBar(LT("opBadId", "That token id isn't valid.")); }
  if (aidB <= 0n) return alertBar(LT("opBadId", "That token id isn't valid."));
  if (lastSto) for (const id of poolIds(lastSto))                       // don't open a duplicate market
    if (akey(poolOf(lastSto, id).asset) === akey(asset)) { sel = String(id); render();
      return alertBar(LT("opExists", "A {s} / NADO pool already exists — selected it for you.", { s: tokSym(asset) })); }
  const pid = randId();
  dapp.call("open", [pid, aidB], null, LT("opCall", "Opening the {s} / NADO pool…", { s: tokSym(asset) }), { poolId: pid });
}

async function lqGo() {                                 // the form's one button: whatever step is next
  if (!sel || !lastSto) return alertBar(LT("selPool", "Select a pool first."));
  const { p, pos, sym, plan } = lqNow();
  if (!pos || !["n", "t", "join"].includes(plan.step)) return;
  const id = posFor(p.id), meta = { posId: id, poolId: p.id };
  if (plan.n >= 1n << 31n || plan.t >= 1n << 31n) return alertBar(LT("swCap", "Trades are capped at {n} NADO-units per swap — split it into smaller swaps.", { n: fromUnits((1n << 31n) - 1n) }));
  if (plan.step === "n") dapp.call("fundn", [id, p.id, Number(plan.units)], plan.units * UNIT, LT("lqCallN", "Staging NADO…"), meta);
  // opts.asset makes this an ASSET-denominated call (value = amount, asset = which token).
  else if (plan.step === "t") dapp.call("fundt", [id, p.id, Number(plan.units)], plan.units * UNIT, LT("lqCallT", "Depositing token…"), meta, { asset: p.asset });
  else if (!await joinPool(p, pos, sym, id, meta)) return;
  if (dapp.me) lqSent(pos, plan.step);                 // from here until the chain shows it, the button says so and sends nothing twice
}

async function joinPool(p, pos, sym, id, meta) {
  const live = p.sup > 0n && p.rn > 0n;
  // value-free calls sign without a wallet dialog, so the page itself states what this does before it goes
  if (!await uiConfirm({ title: LT("lqAdd", "Add liquidity"),
    body: live ? LT("lqAddLive", "Both deposits go into the {s} / NADO pool at its current price and become pool shares. Anything that does not fit the ratio stays deposited and refundable.", { s: sym })
               : LT("lqAddFirst", "You are the first to supply {s} / NADO, so your two deposits SET its opening price. Check both amounts — a wrong ratio is free money for the first trader.", { s: sym }),
    rows: live ? [{ k: LT("lqPoolPrice", "Pool price"), v: `1 NADO = ${fmtPrice(midPrice(p))} ${sym}` }] : [],
    confirmText: LT("lqAdd", "Add liquidity") })) return false;
  // the least shares this deposit accepts: what the pool gives it now less the slippage. A first deposit gets exactly its
  // NADO units, so a stranger who seeds the pool in between cannot take it in at a price nobody saw.
  const byN = live ? pos.pn * p.sup / p.rn : pos.pn, byT = live ? pos.pt * p.sup / p.rt : pos.pn;
  const least = live ? lessSlip(byN < byT ? byN : byT, slipPctNow()) : pos.pn;
  dapp.call("join", [id, p.id, Number(least)], null, LT("lqCallJoin", "Adding your liquidity…"), meta);
  return true;
}

function refundPos() {
  if (!sel) return alertBar(LT("selPool", "Select a pool first."));
  const p = poolOf(lastSto, sel);
  dapp.call("refund", [posFor(p.id), p.id, BigInt(p.asset)], null, LT("lqCallRefund", "Returning your deposits…"), { posId: posFor(p.id) });
}

async function exitPos() {
  if (!sel) return alertBar(LT("selPool", "Select a pool first."));
  const p = poolOf(lastSto, sel), sym = tokSym(p.asset), pos = lqMine();
  if (!pos || pos.sh <= 0n) return;
  const all = pos.sh * BigInt(lqPct) / 100n, sh = Number(all > 0n ? all : 1n);
  const outN = p.sup > 0n ? p.rn * BigInt(sh) / p.sup : 0n, outT = p.sup > 0n ? p.rt * BigInt(sh) / p.sup : 0n;
  if (!await uiConfirm({ title: LT("lqExitTitle", "Withdraw liquidity"),
    body: LT("lqExitBody", "Your shares are burned and both sides come back to your wallet. If you own fewer shares than this, the withdrawal is refused and nothing moves."),
    rows: [{ k: LT("lqShares", "Shares"), v: LT("lqShOf", "{a} of {b}", { a: sh, b: p.sup }) },
           { k: LT("youGet", "You receive"), v: `≈ ${fromUnits(outN)} NADO + ${tokFromUnits(outT, p.asset)} ${sym}` }],
    confirmText: LT("lqExitOk", "Withdraw") })) return;
  dapp.call("exit", [posFor(p.id), p.id, sh, BigInt(p.asset)], null, LT("lqCallExit", "Withdrawing your liquidity…"), { posId: posFor(p.id) });
}

async function doSwap() {
  if (!sel) return alertBar(LT("selPool", "Select a pool first."));
  const p = poolOf(lastSto, sel);
  const card = $("swapCard");
  const inU = BigInt(card.dataset.inunits || "0");
  const minOut = BigInt(card.dataset.minout || "0");
  if (inU <= 0n) return alertBar(LT("swNeedAmt", "Enter an amount to swap."));
  if (inU >= 1n << 31n) return alertBar(LT("swCap", "Trades are capped at {n} NADO-units per swap — split it into smaller swaps.", { n: fromUnits((1n << 31n) - 1n) }));
  if (minOut <= 0n) return alertBar(LT("swNoOut", "This pool cannot fill that amount — nothing would come out."));   // the contract requires out > 0
  const impact = Number(card.dataset.impact || 0);
  if (impact >= 5 && !await uiConfirm({ title: LT("swHighImp", "High price impact"), danger: true,
    body: LT("swHighImpBody", "This trade moves the pool's price by {p}%. You get at worst {w}. A smaller amount, or several swaps, gets a better rate.",
      { p: impact.toFixed(1), w: card.dataset.worst || "" }),
    confirmText: LT("swAnyway", "Swap anyway") })) return;
  // SWAPS ARE BATCHED (execnode/games/dex.py SWAPS): an order in this block's batch, which clears at one price; minOut
  // protects it against the whole batch. The coins are collected by swapClaims once the block has passed.
  const oid = randId(), side = ($("dir").value || "n2t") === "n2t" ? 1 : 2;
  const os = lpRead(LS_SW, []); os.push({ oid, pid: p.id, side, units: String(inU), at: dapp.cursor, asset: p.asset, me: dapp.me }); lpWrite(LS_SW, os);
  if (side === 1) dapp.call("obuy", [p.id, oid, Number(inU), Number(minOut)], inU * UNIT, LT("swPlacing", "Placing your swap in this block's batch…"), { poolId: p.id, id: oid });
  else dapp.call("osell", [p.id, oid, Number(inU), Number(minOut)], inU * UNIT, LT("swPlacing", "Placing your swap in this block's batch…"), { poolId: p.id, id: oid }, { asset: p.asset });
}

// ---- your orders (pool swaps and launchpad orders): each sits in its block's batch and is collected once that block has
// passed. THE CHAIN DECIDES what happened to one: the contract's order() read gives the block of an uncollected order's
// batch, 0 if there is none. A claim carries no value, so a wallet with auto-sign collects silently.
// INVARIANTS (2026-12-30, each cost someone the sight of their own coins):
//  * only a number is an answer. A busy or failed read is "unknown" and changes nothing; it is never 0;
//  * asking the wallet is not collecting. A declined or lost claim is offered again; an order is done only once the
//    chain showed it and then no longer shows it;
//  * an order is called refused only after its last possible block (the wallet signs for tip + 300), and is still looked
//    up for a while after: one that turns up, or a "done" one that is still there, comes back;
//  * an order with coins to collect is always on the page, however old it is.
// WHAT IS YOURS IS READ FROM THE CHAIN, on every device. The number of an order or of a liquidity position is chosen by the
// page and was known only to the browser that chose it, so a second device, or a cleared browser, showed its owner nothing
// (until 2026-12-31). The contract writes the owner beside each; /exec/amm/mine finds them by it.
// INVARIANT: this only ever ADDS. An unanswered or failed read changes nothing, and an order the page already knows is left
// to trackOrders; a position takes the place of this browser's number only where that number holds nothing.
let mineAt = 0, mineFor = null;
async function findMine() {
  const me = dapp.me;
  if (!me || (mineFor === me && Date.now() - mineAt < 60000)) return;
  mineAt = Date.now(); mineFor = me;
  let r = null;
  try {
    const q = await fetch(base() + "/exec/amm/mine?ns=" + dapp.ns + "&cid=" + CID + "&provisional=1&address=" + encodeURIComponent(me), { cache: "no-store" });
    if (q.ok) r = await q.json();
  } catch (e) { return; }
  if (!r || dapp.me !== me) return;
  const known = new Set([...lpRead(LS_SW, []), ...lpRead(LS_LPO, [])].map((o) => String(o.oid)));
  for (const o of r.orders || []) if (!known.has(String(o.id))) {
    const key = o.curve ? LS_LPO : LS_SW, os = lpRead(key, []);
    // `asked`: the button offers it, the wallet is not opened by itself (the device that placed it may be asking already).
    // Not `seen`: that is trackOrders' word, and a node a block behind would turn it into "collected"
    os.push({ oid: o.id, pid: o.pool, side: o.side === "buy" ? 1 : 2, units: String(o.amount_units), at: o.batch_block, asset: o.asset, me, asked: true });
    lpWrite(key, os);
  }
  const m = lpRead(LS_POS, {}), was = JSON.stringify(m), byPool = {};
  for (const p of r.positions || []) (byPool[p.pool] = byPool[p.pool] || []).push(p);
  for (const pid of Object.keys(byPool)) {
    const own = pid + ":" + me, now = m[own] || m[pid];
    if (!byPool[pid].some((p) => String(p.id) === String(now)))
      m[own] = byPool[pid].reduce((a, b) => (Number(b.shares) > Number(a.shares) ? b : a)).id;
  }
  if (JSON.stringify(m) !== was) lpWrite(LS_POS, m);
}
const LS_SW = "nado_dex_swaps", SW_GIVEUP = 320, SW_KEEP = 2000, SW_ASK_AGAIN = 30;      // in blocks
const swState = {};                                       // oid -> { k: block of its batch (0 = none), at: when read }
async function swOrder(oid, maxAge = 6000) {
  const c = swState[oid];
  if (c && Date.now() - c.at < maxAge) return c.k;
  try {
    const r = await (await fetch(base() + "/exec/view?ns=" + dapp.ns + "&cid=" + CID + "&method=order&args=" + encodeURIComponent(JSON.stringify([oid])), { cache: "no-store" })).json();
    if (!r || !/^\d+$/.test(String(r.result))) return null;
    swState[oid] = { k: Number(r.result), at: Date.now() };
  } catch (e) { return null; }
  return swState[oid].k;
}
// what one chain reading makes of an order; true if anything about it changed
function orderStep(o, k, cursor) {
  const was = [o.done, o.refused, o.seen].join();
  if (k > 0) { o.seen = true; o.done = o.refused = false; }
  else if (o.seen) { o.done = true; o.refused = false; }                       // it was there and is gone: collected
  else if (cursor - Number(o.at || 0) > SW_GIVEUP) o.done = o.refused = true;
  return was !== [o.done, o.refused, o.seen].join();
}
const orderAsked = (o, cursor) => o.askedAt != null && cursor - Number(o.askedAt) < SW_ASK_AGAIN;   // a claim is on its way
const myOrders = (key) => lpRead(key, []).filter((o) => !o.me || o.me === dapp.me);
function saveOrder(key, oid, patch) {
  lpWrite(key, lpRead(key, []).map((x) => (String(x.oid) === String(oid) ? Object.assign(x, patch) : x)));
}
async function trackOrders(key) {
  const cursor = dapp.cursor, now = {};
  for (const o of myOrders(key)) {
    const k = await swOrder(o.oid, o.done ? 60000 : 6000);                    // a closed one is only re-checked
    if (k != null && orderStep(o, k, cursor)) now[o.oid] = { seen: o.seen, done: o.done, refused: o.refused };
  }
  const old = (x) => x.done && cursor - Number(x.at || 0) > SW_KEEP;
  if (Object.keys(now).length || lpRead(key, []).some(old))                   // read again: the wallet may have answered meanwhile
    lpWrite(key, lpRead(key, []).map((x) => Object.assign(x, now[x.oid] || {})).filter((x) => !old(x)));
}
const swReady = (o) => { const k = (swState[o.oid] || {}).k; return !o.done && k > 0 && dapp.cursor > k; };
function swCollect(o) {
  saveOrder(LS_SW, o.oid, { asked: true, askedAt: dapp.cursor });
  dapp.call("claim", [o.oid, BigInt(o.asset)], null, LT("swCollect", "Collecting your swap…"), { phase: "swclaim", id: o.oid });
}
// the wallet's answer: a claim it did not send is offered again at once; an order it did not send is closed (and comes
// back by itself if the chain shows it after all)
function orderAnswered(pend, ok) {
  if (!pend || ok || pend.id == null) return;
  if (pend.phase === "swclaim") saveOrder(LS_SW, pend.id, { askedAt: null });
  else if (pend.phase === "lpclaim") saveOrder(LS_LPO, pend.id, { askedAt: null });
  else for (const key of [LS_SW, LS_LPO]) saveOrder(key, pend.id, { done: true });
}
let swTracking = false;
async function swapClaims() {
  if (!dapp.me || dapp.cursor == null || swTracking) return;
  swTracking = true;
  try {
    await trackOrders(LS_SW);
    await trackOrders(LS_LPO);
    // the first claim is asked for by itself, one signature at a time; after that the button is there
    const o = myOrders(LS_SW).find((x) => swReady(x) && !x.asked && !x.claimed);
    if (o) swCollect(o);
  } finally { swTracking = false; }
  renderSwPending();
}
function renderSwPending() {
  const box = $("swPending"); if (!box || !lastSto) return;
  const os = myOrders(LS_SW).filter((o) => !o.done || (o.refused && dapp.cursor - Number(o.at || 0) < SW_GIVEUP + 200));
  box.innerHTML = os.length ? `<h3 class="mt">${esc(LT("swYours", "Your swaps"))}</h3>` + os.map((o) => {
    const sym = tokSym(o.asset), amt = o.side === 1 ? fromUnits(BigInt(o.units)) + " NADO" : tokFromUnits(BigInt(o.units), o.asset) + " " + sym;
    const k = (swState[o.oid] || {}).k, ready = swReady(o), asked = orderAsked(o, dapp.cursor);
    const st = o.refused ? LT("swRefused", "not filled — refused for its slippage limit, or never landed; nothing was taken")
      : ready ? (asked ? LT("swCollecting", "collecting…") : LT("swReady", "filled — your coins are ready to collect"))
      : k > 0 ? LT("swInBatch", "in the batch of block {b} — collected once it has passed", { b: k })
      : dapp.cursor - Number(o.at || 0) > 20 ? LT("swNotYet", "not in a block yet. If the price moved past your limit, nothing is taken")
      : LT("swLanding", "landing…");
    return `<div class="row small"><span>${esc((o.side === 1 ? LT("buy", "Buy") : LT("sell", "Sell")) + " · " + amt)} — ${esc(st)}</span>${ready && !asked ? `<button class="ghost" data-swc="${o.oid}">${esc(LT("claim", "Claim"))}</button>` : ""}</div>`;
  }).join("") : "";
  box.querySelectorAll("[data-swc]").forEach((b) => { b.onclick = () => { const o = myOrders(LS_SW).find((x) => String(x.oid) === b.dataset.swc); if (o) { swCollect(o); renderSwPending(); } }; });
}


// ================= LAUNCHPAD (the same contract, upgraded in place — doc/launchpad.md) ===================
// "create it now, i think by upgrading the existing dex contract and updating it in place, then adding functionalities
// to the gui" (operator, 2026-11-07). What the contract imposes on this UI:
//  * a launch is THREE approvals, in the order that strands nothing: issue the coin (asset_create, fixed supply), pay
//    the launch fee (prelaunch — it reserves the id), send the whole supply into the curve (launch). The wallet's
//    one-approval follow-up (opts.then) carries no value by design, and two of these carry value. Progress is read
//    FROM THE CHAIN (coin issued? id reserved? curve live?), never from callbacks, so a reload resumes it.
//  * trades are ORDERS into a batch: everyone in the opening window, then everyone in a block, gets one price; the
//    coins (or NADO) are claimed once the batch has closed. A quote is what the order alone would get — the honest
//    estimate; the batch price is the same for every order in it.
//  * no admin, no curation: the feed is ordered by on-chain facts only.
const LT = (k, en, v) => (typeof window !== "undefined" && window.t ? window.t("dex." + k, en, v || {})
  : String(en).replace(/\{(\w+)\}/g, (_, x) => (v && v[x] != null ? v[x] : "")));
const LP_CREATE_FEE = 1000n, LP_WINDOW = 10, LP_FEE = 100n, LP_MIN_SUPPLY = 1000n, LP_VN0 = 50000n;   // dex.py
const LP_VN_MIN = 100n, LP_VN_MAX = 1n << 26n;                                                       // dex.py VN_MIN/MAX
const LS_LP = "nado_dex_launch", LS_LPO = "nado_dex_orders";
const IPFS_GW = "https://nft.nadochain.com/ipfs/";          // the NFT host's gateway (content-addressed: ipfs://<cid>)
let lpSel = null, lpAssets = {};
const lpRead = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") || d; } catch (e) { return d; } };
const lpWrite = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const curveOf = (sto, id) => {
  const f = (k) => BigInt((_m(sto, k) || {})[id] || 0);
  return Object.assign(poolOf(sto, id), { cn: f("cn"), ct: f("ct"), vn: f("vn"), grad: f("grad"), lblk: Number(f("lblk")),
    open: f("open"), bn: BigInt((_m(sto, "bnin") || {})[String(f("open"))] || 0), bt: BigInt((_m(sto, "btin") || {})[String(f("open"))] || 0), creator: String((_m(sto, "creator") || {})[id] || "") });
};
const curveIds = (sto) => Object.keys(_m(sto, "kind") || {}).filter((id) => Number((_m(sto, "kind") || {})[id]) > 0);
// the curve's spot price, NADO per coin unit (both sides counted in 1e8-raw units, as the contract does)
const lpSpot = (c) => (c.kind === 2 ? (c.rt > 0n ? Number(c.rn) / Number(c.rt) : 0) : (c.ct > 0n ? Number(c.vn + c.cn) / Number(c.ct) : 0));
// NADO per WHOLE coin: the unit ratio over the token's scale (a pool unit is 1e8 raw of each side — pScale, as midPrice)
const lpPrice = (c) => lpSpot(c) / pScale(c.asset);
const lpSupply = (c) => c.grad * 5n;                         // launch supply (GRAD = supply // 5) — display only
const lpSold = (c) => (c.kind === 2 ? 100 : Math.max(0, Math.min(100, Number(lpSupply(c) - c.ct) * 100 / Number(lpSupply(c) || 1n) * 1.25)));
const lpInWindow = (c) => dapp.cursor != null && c.kind === 1 && dapp.cursor - c.lblk < LP_WINDOW && dapp.cursor >= c.lblk;
// dex.py _cquote: a batch of bn NADO and bt coins through the curve → [coins to the buyers, NADO to the sellers]
function lpClear(vn, cn, ct, bn, bt) {
  const x = vn + cn, s = bt * x / ct;
  if (bn >= s) { const d = bn - s; return [bt + ct * d / (x + d), s]; }
  const b = bn * ct / x, d = bt - b, dx = x * d / (ct + d);
  return [b, (dx < cn ? dx : cn) + bn];
}
// What an order gets, net of the 1 % fee, with the orders the chain already shows: beside the others in a launch's opening
// batch, alone in its block's batch afterwards (a closed batch clears first). INVARIANT: exactly the contract's clearing and
// exec node's amm_api.quote; the order's limit is this less the slippage, so drift here is an order refused or filled worse.
function lpQuote(c, side, units, inWindow) {
  const net = units - units / LP_FEE;
  if (net <= 0n || c.ct <= 0n) return 0n;
  let cn = c.cn, ct = c.ct, bn = c.bn || 0n, bt = c.bt || 0n;
  if ((bn || bt) && !inWindow) { const [to, no] = lpClear(c.vn, cn, ct, bn, bt); cn += bn - no; ct += bt - to; bn = bt = 0n; }
  if (side === 1) bn += net; else bt += net;
  const [to, no] = lpClear(c.vn, cn, ct, bn, bt);
  return side === 1 ? net * to / bn : net * no / bt;
}
const slipPctNow = () => { const v = parseFloat(String(($("slip") || {}).value).replace(",", ".")); return Number.isFinite(v) ? Math.min(50, Math.max(0, v)) : 1; };
const lessSlip = (out, pct) => out * BigInt(Math.max(0, Math.round((100 - pct) * 100))) / 10000n;
async function lpAsset(aid) {                                // the coin's ledger row (issuer, supply, mintable, uri)
  const k = akey(aid);
  if (lpAssets[k] && Date.now() - lpAssets[k].at < 30000) return lpAssets[k].a;
  // /exec/asset answers {asset: {id, issuer, mintable, uri, …}, holders} (execnode h_asset) — the row is WRAPPED. Reading
  // the wrapper as the row left a.id undefined, so the launch steps never got past "1. Issue" (issuing again was refused),
  // every coin was called MINTABLE, its issuer was blank and its image never showed. Found by a
  // browser walk; a missing coin is null.
  try { const r = await (await fetch(base() + "/exec/asset?ns=" + dapp.ns + "&id=" + encodeURIComponent(aid), { cache: "no-store" })).json();
        const a = r && r.asset && typeof r.asset === "object" ? r.asset : null;
        // a coin not issued YET is not remembered: step 1's read-back must see it the moment the issue lands, not 30 s later
        if (a) lpAssets[k] = { a, at: Date.now() }; return a; } catch (e) { return null; }
}
const lpImg = (uri) => {
  const u = String(uri || "");
  if (u.startsWith("ipfs://")) { const cid = u.slice(7).replace(/^ipfs\//, ""); return /^[A-Za-z0-9]+$/.test(cid) ? IPFS_GW + cid : ""; }
  return /^https:\/\/[^\s"'<>]+$/.test(u) ? u : "";
};

function renderLaunch() {
  if (curMode !== "launch") return;
  gate({ lpFeedCard: true, lpCreateCard: true, lpCoinCard: !!lpSel });
  const feed = $("lpFeed");
  if (!feed) return;
  if (!lastSto) { feed.innerHTML = `<p class="small dim"><span class="spin"></span> ${esc(LT("loading", "Loading launches…"))}</p>`; return; }
  // on-chain facts only, in Launchy's grid (#226/#232): each coin a card — its mark, market cap (in dollars when NADO
  // has a dollar price), how far to graduation — sorted Trending (how far it sold), Newest (launch block) or Market cap
  wireLpSort();
  const mcap = lpMcap;
  const order = { trend: (a, b) => (a.kind - b.kind) || (lpSold(b) - lpSold(a)), new: (a, b) => b.lblk - a.lblk, mc: (a, b) => mcap(b) - mcap(a) }[lpSortBy] || ((a, b) => 0);
  const cs = curveIds(lastSto).map((id) => curveOf(lastSto, id)).sort((a, b) => order(a, b) || (b.id - a.id));
  const sig = cs.map((c) => [c.id, c.cn, c.ct, c.kind, String(c.id) === String(lpSel)].join(":")).join("|") + lpSortBy + nadoUsdNow();
  if (feed.dataset.sig !== sig) {
    feed.dataset.sig = sig;
    feed.innerHTML = cs.length ? cs.map((c) => {
      const sym = tokSym(c.asset), st = c.kind === 2 ? LT("graduated", "Graduated · locked pool") : lpInWindow(c) ? LT("opening", "Opening batch") : LT("live", "On its curve");
      const img = lpImg((lpAssets[akey(c.asset)] || {}).a?.uri);
      return `<button type="button" class="lpc${String(c.id) === String(lpSel) ? " sel" : ""}" data-lp="${c.id}">
        <span class="mk">${img ? `<img src="${esc(img)}" alt="">` : tokMark(sym)}</span>
        <span class="id"><b>${esc(tokName(c.asset))}</b><small>${esc(sym)} · ${esc(st)}</small></span>
        <span class="mc">${esc(usdOrNado(mcap(c)))}<small>${esc(LT("lpSortMc", "Market cap"))}</small></span>
        <span class="bar"><i style="width:${Math.round(lpSold(c))}%"></i></span>
        <span class="ft">${esc(LT("lpToGrad", "{p}% to graduation", { p: Math.round(lpSold(c)) }))} · ${esc(LT("raised", "{n} NADO raised", { n: fromUnits(c.kind === 2 ? c.rn : c.cn) }))}</span></button>`;
    }).join("") : `<p class="small dim">${esc(LT("none", "No launches yet — be the first."))}</p>`;
    feed.querySelectorAll("[data-lp]").forEach((el) => { el.onclick = () => { lpSel = el.getAttribute("data-lp"); render(); $("lpCoinCard")?.scrollIntoView({ behavior: "smooth", block: "start" }); }; });
    cs.forEach((c) => { if (!lpAssets[akey(c.asset)]) lpAsset(c.asset).then(() => { feed.dataset.sig = ""; }); });   // images, then redraw
  }
  renderLpCoin();
  renderLpCreate();
}

// a coin's market cap in NADO from the curve's own units — spot (NADO-units per coin-unit) × supply (coin-units) × one
// NADO-unit — so the coin's decimals cancel; a new coin opens at exactly its virtual NADO (VN), the create form's preview
const lpMcap = (c) => (lpSpot(c) ? lpSpot(c) * Number(lpSupply(c)) * Number(fromUnits(1n)) : 0);
let lpSortBy = (() => { try { return localStorage.getItem("nado_dex_lpsort") || "trend"; } catch (e) { return "trend"; } })();
function wireLpSort() {
  const box = $("lpSort"); if (!box || box.dataset.w) return;
  box.dataset.w = "1";
  box.querySelectorAll("button[data-sort]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.sort === lpSortBy));
    b.onclick = () => { lpSortBy = b.dataset.sort; try { localStorage.setItem("nado_dex_lpsort", lpSortBy); } catch (e) {}
      box.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); render(); };
  });
}
// a fact about a coin, with a drawn mark (never ✓ / ⚠ characters)
const lpFact = (ok, text) => `<div class="lp-fact${ok ? "" : " caution"}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ok
  ? '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>' : '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>'}</svg><span>${esc(text)}</span></div>`;

// the create form's live preview and review (Launchy: a card of the coin as it will open, and the whole cost before signing)
function renderLpPreview() {
  const name = ($("lpName").value || "").trim(), sym = ($("lpSym").value || "").trim().toUpperCase(), img = lpImg(($("lpUri").value || "").trim());
  const units = Number(String(($("lpSupply").value || "").replace(/[\s_,]/g, "")) || 0);
  // THE PREVIEW CHECKS WHAT THE LAUNCH BUTTON CHECKS (operator 2026-12-14: an out-of-range target previewed a
  // "5e+36 NADO" market cap at "≈ $4 896 460 500 000 000 500 …"): a target outside dex.py VN_MIN..VN_MAX, or a supply
  // outside MIN_SUPPLY..2^31, can never launch, so it previews no figure — it names the range instead (createLaunch's rule)
  const tu = toUnits(String(($("lpTarget").value || "").trim())), vnU = tu / 4n;
  const targetOk = vnU >= LP_VN_MIN && vnU < LP_VN_MAX, supplyOk = units >= Number(LP_MIN_SUPPLY) && units < 2 ** 31;
  const target = targetOk ? Number(fromUnits(tu)) : 0;
  const start = target / 4;                                  // the curve's virtual NADO: the opening market cap (dex.py VN)
  const tHint = !targetOk && tu > 0n ? LT("needTarget", "The graduation target is between {a} and {b} NADO.", { a: fromUnits(LP_VN_MIN * 4n), b: fromUnits((LP_VN_MAX - 1n) * 4n) }) : "";
  const sHint = !supplyOk && units > 0 ? LT("needSupply", "Supply is between {a} and {b} coins.", { a: LP_MIN_SUPPLY, b: (1n << 31n) - 1n }) : "";
  const mark = img ? `<img src="${esc(img)}" alt="">` : tokMark(sym || "?");
  const logo = $("lpLogo"); if (logo && logo.dataset.k !== (img || sym)) { logo.innerHTML = mark; logo.dataset.k = img || sym; }
  const prev = $("lpPrev");
  if (prev) prev.innerHTML = `<div class="top"><span class="mk">${mark}</span><span><div class="nm">${esc(name || LT("lpYourCoin", "Your coin"))}</div>`
    + `<div class="pr">${esc(sym || "SYMBOL")} / NADO</div></span></div>`
    + `<div class="big">${esc(LT("lpStartMc", "Starting market cap"))}<b>${esc(start > 0 ? sig3(start) + " NADO" : "—")}</b><small>${esc(start > 0 ? usdLine(start) : tHint)}</small></div>`
    + `<div class="big">${esc(LT("lpStartPx", "Starting price"))}<b>${esc(start > 0 && supplyOk ? sig3(start / units) + " NADO" : "—")}</b><small>${esc(sHint)}</small></div>`;
  const fee = Number(fromUnits(LP_CREATE_FEE));
  const rev = $("lpReview");
  if (rev) rev.innerHTML = [
    [LT("lpRevLiq", "Into its curve"), LT("lpRevLiqV", "100 % of the supply")],
    [LT("lpRevAlloc", "Your allocation"), LT("lpRevAllocV", "none — you buy in the opening batch like everyone")],
    [LT("lpRevGrad", "Graduates at"), target > 0 ? sig3(target) + " NADO" : "—"],
    [LT("lpRevSign", "Approvals"), "3"],
  ].map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span>${esc(v)}</span></div>`).join("")
    + `<div class="kv tot"><span>${esc(LT("lpRevFee", "Launch fee (sealed — nobody receives it)"))}</span><span>${esc(fee + " NADO")}${usdLine(fee) ? ` <small class="dim">${esc(usdLine(fee))}</small>` : ""}</span></div>`;
  document.querySelectorAll(".lp-chips").forEach((g) => { const v = ($(g.dataset.for) || {}).value;
    g.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(String(v).replace(/[\s_,]/g, "") === b.dataset.v))); });
}
// the coin's image, uploaded from this page (#106): the file goes to this host's IPFS node (nginx routes /upload and
// /ipfs/ on dex.nadochain.com to the same sandboxed media service as the NFT host) and its ipfs:// link fills lpUri.
// The service re-checks size, type and rate; these checks only save a pointless upload.
const LP_MAX_UPLOAD = 5 * 1024 * 1024;   // scripts/operator/nft_upload.py MAX_BYTES
function lpPostFile(file, onPct) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(), fd = new FormData();
    fd.append("file", file, "media");
    x.open("POST", base() + "/upload");
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(100 * e.loaded / e.total); };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch (e) {}
      x.status >= 200 && x.status < 300 && j.cid ? resolve(j) : reject(new Error(j.error || ("HTTP " + x.status))); };
    x.onerror = () => reject(new Error(LT("netErr", "network error")));
    x.send(fd);
  });
}
async function lpUpload(file, zone) {
  if (!file) return;
  if (file.size > LP_MAX_UPLOAD) { zone.reset(); return alertBar(LT("lpTooBig", "The image is larger than 5 MB.")); }
  const up = (pct) => zone.busy(pct, LT("lpUploading", "Uploading {n}…", { n: file.name }) + (pct == null ? "" : " " + Math.round(pct) + " %"));
  up(0);
  const go = $("lpCreate"); if (go) go.disabled = true;
  try {
    const j = await lpPostFile(file, up);
    $("lpUri").value = "ipfs://" + j.cid;
    zone.done(`<img src="${URL.createObjectURL(file)}" alt="">`, `${file.name} · ${LT("lpUploaded", "Stored on IPFS · {c}", { c: j.cid })}`   /* done() escapes the name */);
    renderLpPreview();
  } catch (e) {
    zone.reset();
    alertBar(LT("lpUploadFail", "Upload failed: {e}", { e: String(e.message || e) }));
  } finally { if (go) go.disabled = false; }
}
function wireLpCreate() {
  const f = $("lpForm"); if (!f || f.dataset.w) return;
  f.dataset.w = "1";
  enhanceFile($("lpFile"), {
    hint: LT("lpFileHint", "The coin's image · PNG, JPG, GIF, WEBP or AVIF · at most 5 MB"),
    onFile: (file, z) => lpUpload(file, z),
    onRemove: () => { if ($("lpUri").value.startsWith("ipfs://")) { $("lpUri").value = ""; renderLpPreview(); } },
  });
  ["lpName", "lpSym", "lpUri", "lpSupply", "lpTarget"].forEach((id) => { const e = $(id); if (e) e.addEventListener("input", renderLpPreview); });
  document.querySelectorAll(".lp-chips").forEach((g) => g.querySelectorAll("button").forEach((b) => {
    b.onclick = () => { const e = $(g.dataset.for); if (e) { e.value = b.dataset.v; renderLpPreview(); } }; }));
}

function renderLpCoin() {
  const box = $("lpCoin");
  if (!box || !lpSel || !lastSto) return;
  const c = curveOf(lastSto, lpSel), sym = tokSym(c.asset);
  const mine = myOrders(LS_LPO).filter((o) => String(o.pid) === String(c.id) && !o.done);
  const side = Number(($("lpSide") || {}).value || 1);
  const inputs = box.dataset.for === String(c.id);
  if (!inputs) {
    box.dataset.for = String(c.id);
    // Launchy's coin page: the coin, its progress, chart and trades on the left; the trade panel and your orders beside it
    box.innerHTML = `<div id="lpHead"></div>
      <div class="lp-cgrid"><div class="lp-cmain">
      <div class="bar mt" style="height:8px;border-radius:6px;background:var(--elev2);overflow:hidden"><i id="lpBar" style="display:block;height:100%;background:linear-gradient(90deg,var(--accent),#7dd3fc);width:0"></i></div>
      <div class="small dim mt" id="lpProg"></div>
      <div id="lpFair" class="small mt"></div>
      <div class="rangebtns mt" id="lpTf" role="group" aria-label="${esc(LT("tf", "Timeframe"))}"></div>
      <div class="chartwrap"><svg id="lpChart" preserveAspectRatio="none"></svg><div class="tt" id="lpTt"></div><div class="chart-empty hidden" id="lpEmpty"></div></div>
      <h3 class="mt">${esc(LT("tTitle", "Recent trades"))}</h3><div id="lpTrades"></div>
      </div><aside class="lp-cside">
      <div id="lpTrade" class="lp-trade">
        <div class="bs-tabs" id="lpSideTabs" role="tablist"><button type="button" class="buy on" data-side="1">${esc(LT("buy", "Buy"))}</button><button type="button" class="sell" data-side="2">${esc(LT("sell", "Sell"))}</button></div>
        <select id="lpSide" class="hidden" data-enhanced="1" aria-label="${esc(LT("side", "Buy or sell"))}"><option value="1">${esc(LT("buy", "Buy"))}</option><option value="2">${esc(LT("sell", "Sell"))}</option></select>
        <div class="amtbox"><div class="top"><span>${esc(LT("swPay", "You pay"))}</span></div>
          <div class="row tp-amt"><input id="lpAmt" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="${esc(LT("amount", "Amount"))}"><span class="tokpill" id="lpPill"></span></div>
          <div class="tp-usd" id="lpUsd"></div></div>
        <div class="small dim mt" id="lpQuote"></div>
        <button id="lpGo" class="primary mt lp-go">${esc(LT("place", "Place order"))}</button></div>
      <h3 class="mt">${esc(LT("yourOrders", "Your orders"))}</h3><div id="lpMine"></div>
      </aside></div>`;
    $("lpSide").onchange = () => renderLpCoin(); $("lpAmt").oninput = () => renderLpCoin();
    box.querySelectorAll("#lpSideTabs button").forEach((b) => { b.onclick = () => { $("lpSide").value = b.dataset.side; $("lpAmt").value = ""; renderLpCoin(); }; });
    $("lpGo").onclick = () => lpOrder();
  }
  const set = (id, h) => { const e = $(id); if (e) e.innerHTML = h; };
  set("lpHead", `<div class="lp-ch"><span class="mk">${tokMark(sym)}</span><div><div class="nm">${esc(tokName(c.asset))}</div><div class="pr">${esc(sym)} / NADO</div></div>`
    + `<div class="lp-chp"><b>${esc(usdOrNado(lpMcap(c)))}</b><small>${esc(LT("lpSortMc", "Market cap"))} · ${esc(lpSpot(c) ? "1 " + sym + " = " + sig3(lpPrice(c)) + " NADO" : "—")}</small></div></div>`);
  { const buy = side === 1;
    box.querySelectorAll("#lpSideTabs button").forEach((b) => { const on = Number(b.dataset.side) === side; b.classList.toggle("on", on); });
    const pill = $("lpPill"), ps = buy ? "NADO" : sym; if (pill && pill.dataset.sym !== ps) { pill.innerHTML = tokPill(ps); pill.dataset.sym = ps; }
    const go = $("lpGo"); if (go && !go.disabled) go.textContent = buy ? LT("bsBuyS", "Buy {s}", { s: sym }) : LT("bsSellS", "Sell {s}", { s: sym }); }
  const bar = $("lpBar"); if (bar) bar.style.width = Math.round(lpSold(c)) + "%";
  set("lpProg", c.kind === 2 ? esc(LT("gradNote", "Graduated: trades on its own pool, whose liquidity nobody can withdraw. Swap it in the Swap tab."))
    : esc(LT("prog", "{p}% of the way to graduation · {n} NADO raised{w}", { p: Math.round(lpSold(c)), n: fromUnits(c.cn),
      w: lpInWindow(c) ? " · " + LT("window", "opening batch: every order until block {b} gets one price", { b: c.lblk + LP_WINDOW }) : "" })));
  gate({ lpTrade: c.kind === 1 });
  // fairness, as the settled root states it: never mintable, and the creator's own holding
  lpAsset(c.asset).then((a) => {
    if (!a || String(lpSel) !== String(c.id)) return;
    const img = lpImg(a.uri);
    set("lpFair", `${img ? `<img src="${esc(img)}" alt="" style="max-width:96px;max-height:96px;border-radius:10px;float:right;margin-left:8px">` : ""}
      ${a.mintable === false ? lpFact(true, LT("fixed", "Fixed supply — it can never be minted again")) : lpFact(false, LT("mintable", "This coin is MINTABLE — its supply can grow"))}
      <div class="small dim mt">${esc(LT("issuer", "Issued by {a}", { a: String(a.issuer || "").slice(0, 16) + "…" }))}</div>`);
  });
  const amtEl = $("lpAmt");
  if (amtEl) amtEl.placeholder = side === 1 ? LT("inNado", "NADO to spend") : LT("inCoin", "{s} to sell", { s: sym });
  const u = side === 1 ? toUnits((amtEl && amtEl.value || "").trim()) : tokToUnits(amtEl && amtEl.value, c.asset);
  set("lpUsd", esc(u > 0n ? usdLine(side === 1 ? Number(fromUnits(u)) : Number(tokFromUnits(u, c.asset)) * (lpSpot(c) ? lpPrice(c) : 0)) : ""));
  const open = lpInWindow(c), q = c.kind === 1 && u > 0n ? lpQuote(c, side, u, open) : 0n;
  // the opening batch takes orders for LP_WINDOW blocks and keeps no order's limit (dex.py _climits), so the page promises a
  // least amount only where the contract keeps it
  const fmtOut = (v) => (side === 1 ? tokFromUnits(v, c.asset) + " " + sym : fromUnits(v) + " NADO");
  const qv = { q: fmtOut(q), m: fmtOut(lessSlip(q, slipPctNow())), f: side === 1 ? LT("feeSealed", "sealed NADO") : LT("feeBurned", "burned coins") };
  set("lpQuote", u <= 0n ? "" : esc(open
    ? LT("lpQuoteOpen", "With the orders so far you get ≈ {q}. The opening batch gives everyone one price, so each new order moves it; 1 % fee ({f}).", qv)
    : LT("lpQuoteLeast", "You get ≈ {q}, and at least {m}: if the price moves further, the order does not trade and you keep what you put in. 1 % fee ({f}).", qv)));
  set("lpMine", mine.length ? mine.map((o) => `<div class="row small"><span>${esc(o.side === 1 ? LT("buy", "Buy") : LT("sell", "Sell"))} ·
      ${esc(o.side === 1 ? fromUnits(BigInt(o.units)) + " NADO" : tokFromUnits(BigInt(o.units), c.asset) + " " + sym)} · ${esc(LT("block", "block {b}", { b: o.at }))}</span>
      ${orderAsked(o, dapp.cursor) ? `<span class="dim">${esc(LT("swCollecting", "collecting…"))}</span>` : `<button class="ghost" data-claim="${o.oid}">${esc(LT("claim", "Claim"))}</button>`}</div>`).join("")
    : `<p class="small dim">${esc(LT("noOrders", "No open orders on this coin."))}</p>`);
  box.querySelectorAll("[data-claim]").forEach((b) => { b.onclick = () => lpClaim(Number(b.getAttribute("data-claim")), c); });
  // its chart and trades: a curve's fills land at the block its batch cleared, at that batch's one price
  renderPairBoard(c.id, c.asset, lpSpot(c) ? lpPrice(c) : 0, c.kind, { tf: "lpTf", svg: "lpChart", tt: "lpTt", empty: "lpEmpty", trades: "lpTrades" });
}

async function lpOrder() {
  if (!dapp.me) return alertBar(LT("signIn", "Sign in with your NADO wallet first."));
  const c = curveOf(lastSto, lpSel), side = Number($("lpSide").value || 1), sym = tokSym(c.asset);
  const u = side === 1 ? toUnits(($("lpAmt").value || "").trim()) : tokToUnits($("lpAmt").value, c.asset);
  if (u < LP_FEE) return alertBar(LT("tooSmall", "An order is at least {n}.", { n: side === 1 ? fromUnits(LP_FEE) + " NADO" : tokFromUnits(LP_FEE, c.asset) + " " + sym }));
  if (u >= 1n << 31n) return alertBar(LT("tooBig", "That order is too large for one batch — split it."));
  // INVARIANT: every order names the least it accepts, and it is the least the page has shown (set("lpQuote")). Until 2026-12-30
  // a launch order had none, so another order in its block could move its price as far as it liked.
  const q = lpQuote(c, side, u, lpInWindow(c)), least = lessSlip(q, slipPctNow());
  if (q <= 0n) return alertBar(LT("lpNothing", "At this price that order would get nothing. Enter a larger amount."));
  const oid = randId();
  const os = lpRead(LS_LPO, []); os.push({ oid, pid: c.id, side, units: String(u), at: dapp.cursor, asset: c.asset, me: dapp.me }); lpWrite(LS_LPO, os);
  if (side === 1) dapp.call("buy", [c.id, oid, Number(u), Number(least)], u * UNIT, LT("callBuy", "buy {s} with {n} NADO", { s: sym, n: fromUnits(u) }), { phase: "lpbuy", id: oid });
  else dapp.call("sell", [c.id, oid, Number(u), Number(least)], u * UNIT, LT("callSell", "sell {n} {s}", { s: sym, n: tokFromUnits(u, c.asset) }), { phase: "lpsell", id: oid }, { asset: c.asset });
}

function lpClaim(oid, c) {
  const os = lpRead(LS_LPO, []), o = os.find((x) => Number(x.oid) === oid);
  if (o && dapp.cursor != null && Number(o.at) === dapp.cursor) return alertBar(LT("notYet", "Its batch is still open — claim from the next block on."));
  if (o && c.kind === 1 && lpInWindow(c) && Number(o.at) >= c.lblk && Number(o.at) < c.lblk + LP_WINDOW)
    return alertBar(LT("notYetWin", "The opening batch is still open — claim after block {b}.", { b: c.lblk + LP_WINDOW }));
  dapp.call("claim", [oid, BigInt(c.asset)], null, LT("callClaim", "claim order {o}", { o: oid }), { phase: "lpclaim", id: oid });
  saveOrder(LS_LPO, oid, { askedAt: dapp.cursor });      // asked, not collected: the chain says when it is (orderStep)
}

// ---- create: three steps, each read back from the chain ----
// the coin's id before it exists: execnode/state.asset_id = the VM hash over (the issuer's address digest, seed) — the
// same function as static/nft.js assetId, pinned against the Python by tests/test_an_nft_mints_with_its_royalty_in_one_approval.py
const LP_PERSON = personOf("NADOvmA1");
function lpAssetId(addr, seed) {
  const digest = bytesWord(blake2s(new TextEncoder().encode(JSON.stringify(["zkvmaddr", String(addr)])), LP_PERSON));
  return hashWords([digest, BigInt(seed)]);
}
// Is the launch id reserved (step 2 landed)? dex.py's prelaunch writes CREATOR but does NOT add the id to the pools index,
// so the contract's view (decode_view enumerates the index) never shows a reservation until launch — the page sat on
// "Continue: step 2", and paying again was refused, with the fee already sealed. The read-back asks the contract itself:
// open(pid, 1) as a read-only view refuses exactly when the id is taken (AST or CREATOR set), and AST is 0 until launch.
// A failed read is "not yet" (the next poll asks again), never a guess.
const lpRes = {};
async function lpReserved(pid) {
  if (lpRes[pid]) return true;                              // a reservation is never undone
  try {
    const r = await fetch(base() + "/exec/view?ns=" + dapp.ns + "&cid=" + CID + "&method=open&args=" + encodeURIComponent(JSON.stringify([Number(pid), 1])), { cache: "no-store" });
    if (!r.ok) return false;
    const j = await r.json();
    return (lpRes[pid] = !!j && "result" in j && j.result == null && !j.error);
  } catch (e) { return false; }
}
let lpStepAt = 0;
async function renderLpCreate() {
  const st = $("lpSteps");
  if (!st) return;
  wireLpCreate(); renderLpPreview();
  const job = lpRead(LS_LP, null);
  if (!job || !dapp.me || job.me !== dapp.me) { st.innerHTML = ""; gate({ lpForm: true }); return; }
  gate({ lpForm: false });
  if (Date.now() - lpStepAt < 2500 && st.dataset.done) return;
  lpStepAt = Date.now();
  const aid = String(lpAssetId(dapp.me, job.seed)), a = await lpAsset(aid);
  const live = lastSto && curveRunning(lastSto, job.pid);
  const reserved = live || (lastSto && String((_m(lastSto, "creator") || {})[job.pid] || "") !== "") || (a && a.id && await lpReserved(job.pid));
  const step = live ? 4 : reserved ? 3 : a && a.id ? 2 : 1;
  const row = (n, txt) => `<div class="small">${step > n ? "✓" : step === n ? "▶" : "·"} ${esc(txt)}</div>`;
  st.dataset.done = "1";
  st.innerHTML = row(1, LT("step1", "1. Issue {s}: {n} coins, fixed supply", { s: job.sym, n: job.units }))
    + row(2, LT("step2", "2. Pay the launch fee ({f} NADO, sealed) — reserves the launch"))
    + row(3, LT("step3", "3. Send the whole supply into its curve"))
    + (step === 4 ? `<p class="small mt">${esc(LT("launched", "Launched! It is in the list above."))}</p><button class="ghost" id="lpDone">${esc(LT("another", "Launch another"))}</button>`
                  : `<button class="btn mt" id="lpNext">${esc(LT("continue", "Continue: step {n}", { n: step }))}</button> <button class="ghost mt" id="lpForget">${esc(LT("forget", "Start over"))}</button>`);
  if (step === 4 && job.pid) lpSel = String(job.pid);
  const nx = $("lpNext"); if (nx) nx.onclick = () => lpStep(step, job, aid);
  const dn = $("lpDone"); if (dn) dn.onclick = () => { lpWrite(LS_LP, null); render(); };
  const fg = $("lpForget"); if (fg) fg.onclick = () => { lpWrite(LS_LP, null); render(); };
}
function lpStep(step, job, aid) {
  if (step === 1)
    dapp.signBlob({ op: "asset_create", seed: job.seed, name: job.name, sym: job.sym, dec: 8, supply: BigInt(job.units) * UNIT, mintable: false, ...(job.uri ? { uri: job.uri } : {}) },
      LT("callIssue", "issue {s} · {n} coins · fixed supply", { s: job.sym, n: job.units }), { phase: "lpissue", id: job.seed }, { confirm: true });
  else if (step === 2)
    dapp.call("prelaunch", [job.pid], LP_CREATE_FEE * UNIT, LT("callFee", "launch fee for {s} ({f} NADO, sealed)", { s: job.sym, f: fromUnits(LP_CREATE_FEE) }), { phase: "lpfee", id: job.pid });
  else if (step === 3)
    dapp.call("launch", [job.pid, Number(job.units), Number(job.vn || LP_VN0)], BigInt(job.units) * UNIT, LT("callLaunch", "send all {n} {s} into its curve", { n: job.units, s: job.sym }),
              { phase: "lplaunch", id: job.pid }, { asset: aid });
}
function lpCreate() {
  if (!dapp.me) return alertBar(LT("signIn", "Sign in with your NADO wallet first."));
  const name = ($("lpName").value || "").trim(), sym = ($("lpSym").value || "").trim().toUpperCase(), uri = ($("lpUri").value || "").trim();
  const units = BigInt(String(($("lpSupply").value || "").replace(/[\s_,]/g, "")) || "0");
  if (!name || name.length > 32) return alertBar(LT("needName", "Name the coin (at most 32 characters)."));
  if (!/^[A-Z0-9]{2,10}$/.test(sym)) return alertBar(LT("needSym", "A symbol is 2 to 10 letters or digits."));
  if (units < LP_MIN_SUPPLY || units >= 1n << 31n) return alertBar(LT("needSupply", "Supply is between {a} and {b} coins.", { a: LP_MIN_SUPPLY, b: (1n << 31n) - 1n }));
  if (uri && (!lpImg(uri) || uri.length > 128)) return alertBar(LT("needUri", "The image is an ipfs:// or https:// link (at most 128 characters)."));
  // the curve's scale: VN (virtual NADO, in units) = the graduation target / 4 — dex.py VN_MIN..VN_MAX
  const target = toUnits(String(($("lpTarget").value || "").trim())), vn = target / 4n;
  if (vn < LP_VN_MIN || vn >= LP_VN_MAX) return alertBar(LT("needTarget", "The graduation target is between {a} and {b} NADO.", { a: fromUnits(LP_VN_MIN * 4n), b: fromUnits((LP_VN_MAX - 1n) * 4n) }));
  lpWrite(LS_LP, { me: dapp.me, seed: randId(), pid: randId(), name, sym, units: String(units), uri, vn: String(vn) });
  render();
}

// ================= CROSS-CHAIN ORDER BOOK (otc contract — doc/dex-bridge.md §4) =========================
// Same page, DIFFERENT contract: the book is its own tiny escrow contract beside the AMM (no shared state,
// no shared upgrade surface), called through this dapp session via opts.cid. One venue, two contracts.
const OTC_CID = "83562ce0cf5ee023d98b366bfcbc6e57";
let otcState = "loading";                    // loading | ok | missing | down — never a spinner forever
const otcEmpty = (msg) => otcState === "ok" || otcSto ? `<p class="small dim">${msg}</p>`
  : otcState === "missing" ? `<p class="small warn">${esc(LT("otcMissing", "Order-book contract {c}… is not deployed on this chain — the page needs rewiring (execnode.games.redeploy).", { c: OTC_CID.slice(0, 10) }))}</p>`
  : otcState === "down" ? `<p class="small dim">${esc(LT("otcDown", "Order book unreachable right now — retrying."))}</p>`
  : `<p class="small dim"><span class="spin"></span> ${esc(LT("otcLoading", "Loading orders…"))}</p>`;
const OTC_ASK = 1, OTC_BID = 2, OTC_INTRA = 3;                       // kind: maker SELLS NADO / maker BUYS NADO
const OTC_ST = () => ({ 1: LT("stOpen", "open"), 2: LT("stFilled", "filled"), 3: LT("stSettled", "settled"), 4: LT("stRefunded", "refunded"), 5: LT("stCancelled", "cancelled") });
const LIMB_BITS = 52n, LIMBS = 5;                     // must match otc.preimage_limbs
const LS_OTC_SECRETS = "nado_otc_secrets";            // {orderId: 64-hex swap secret} — maker-side only
let otcSto = null;

// ---- the dual hashlock, client side (see the contract docstring) --------------------------------------
const otcLimbs = (sHex) => {                          // 32-byte secret -> five 52-bit limbs (JS-exact ints)
  const v = BigInt("0x" + sHex), m = (1n << LIMB_BITS) - 1n;
  return Array.from({ length: LIMBS }, (_, i) => Number((v >> (LIMB_BITS * BigInt(i))) & m));
};
const otcSecretFromLimbs = (ls) =>                    // s0..s4 back to the 64-hex secret (after a settle)
  ls.reduce((v, l, i) => v | (BigInt(l) << (LIMB_BITS * BigInt(i))), 0n).toString(16).padStart(64, "0");
const otcVmParts = (sHex) => {                        // the hashlock as the eight 32-bit pieces post() takes
  const L = otcLimbs(sHex).map(BigInt);
  // ONE 256-bit BLAKE2s digest of the five limbs, as eight pieces most significant first — otc.py vm_hashlock_parts
  // v2, so the contract recombines it into the one hashlock its settle() checks. The gen-28 form (four 64-bit alghash
  // digests offset by otc.py HDOM) went with BLAKE_EXEC_HEIGHT in G9; never reintroduce it, the contract checks v2.
  const h = algHashn(L);
  return Array.from({ length: 8 }, (_, i) => Number((h >> (32n * BigInt(7 - i))) & 0xFFFFFFFFn));
};
async function sha256Hex(hex) {                       // H_sha — the FOREIGN chain's native hashlock of the same s
  const b = new Uint8Array(hex.match(/../g).map((x) => parseInt(x, 16)));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
}
const otcSecrets = () => { try { return JSON.parse(localStorage.getItem(LS_OTC_SECRETS) || "{}"); } catch (e) { return {}; } };
const otcRec = (o) => { const v = otcSecrets()[o]; return typeof v === "string" ? { s: v } : (v || {}); };
const otcSaveRec = (o, patch) => { const m = otcSecrets(); const cur = typeof m[o] === "string" ? { s: m[o] } : (m[o] || {});
  m[o] = Object.assign(cur, patch); localStorage.setItem(LS_OTC_SECRETS, JSON.stringify(m)); };
const otcForget = (o) => { const m = otcSecrets(); delete m[o]; try { localStorage.setItem(LS_OTC_SECRETS, JSON.stringify(m)); } catch (e) {} };
// a wallet extension's error, in the user's terms — what happened and what to do, never its internals
function walletErr(e) {
  const m = String((e && e.message) || e || ""), code = e && e.code;
  if (code === 4001 || /user (rejected|denied)|rejected the request/i.test(m)) return LT("weCancel", "You cancelled it in your wallet — nothing was sent.");
  if (/insufficient funds/i.test(m)) return LT("weFunds", "Not enough coin in that account to pay the network fee.");
  if (/chain|network/i.test(m) && /switch|unsupported|mismatch/i.test(m)) return LT("weNet", "Your wallet is on a different network — switch it and try again.");
  return LT("weRefused", "Your wallet refused the transaction: {m}", { m: m.slice(0, 120) });
}

// ---- the AUTOMATIC Bitcoin leg (no builder, no pubkey pasting — see btcsign.js) -----------------------
// NETWORKS: an order's `wch` names the exact NETWORK, not just the coin — so both sides build the same
// address and nobody sends coins to another network's script. Adding a network is one row here.
// MAINNETS ONLY: every order here locks real NADO, so a test network has no place on this page
// (tests/test_the_dex_trades_real_networks_only.mjs). An order naming a network this table lacks has netOf() null.
const NETS = {
  btc:  { chain: "btc", coin: "BTC", label: "Bitcoin",          hrp: "bc",  explorer: "https://mempool.space" },
  // 2026-08-29: contracts record the revealed preimage (revealed(key)) — every address below verified against the build by eth_getCode
  eth:  { chain: "eth", coin: "ETH", label: "Ethereum", evm: "0x1", rpc: "https://ethereum-rpc.publicnode.com",     htlc: "0x16a2714026cf9ace31cf4fd9b20fcedc3721e71b", erc20: "0x3a6ed3d17cc00feeb5dd53b69341d42b09ed9e14" },
  // Solana needs a deployed PROGRAM (unlike Bitcoin, whose HTLC is just a script). `program: ""` means
  // nothing is deployed on that cluster yet and the row says so rather than letting anyone fund a lock
  // into thin air. Filling one in is the only change a new cluster needs.
  sol:  { chain: "sol", coin: "SOL", label: "Solana", rpc: "https://api.mainnet-beta.solana.com", cluster: "", program: "", explorer: "https://explorer.solana.com" },
};
// An ERC-20 swap names its token inside the network field: wch = "<network>|<token address>". Everything
// below reads the network through netKeyOf, so a token order behaves exactly like a native one.
const netKeyOf = (od) => String(od.wch || "").split("|")[0];
// a token rides in the order's network field: "eth|0x…" (ERC-20) or "sol|<mint>" (SPL). EVM addresses
// are case-insensitive and stored lowercase; Solana mints are base58 and case-SENSITIVE — never lowercase them.
const isB58Addr = (a) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a || "");
const tokNorm = (t) => (/^0x/i.test(t) ? t.toLowerCase() : t);
const tokAddrOf = (od) => { const t = String(od.wch || "").split("|")[1] || ""; return /^0x[0-9a-fA-F]{40}$/.test(t) || isB58Addr(t) ? t : ""; };
const mktKeyOf = (od) => netKeyOf(od) + (tokAddrOf(od) ? "|" + tokNorm(tokAddrOf(od)) : "");   // the MARKET an order trades in
const netSupportsTokens = (k) => ["eth", "sol"].includes((NETS[k] || {}).chain);   // ERC-20 / SPL; a missing contract is said at lock time
const netOf = (od) => NETS[netKeyOf(od)] || null;
const chainOf = (od) => (NETS[netKeyOf(od)] || {}).chain || netKeyOf(od);
const erc20Names = {};                               // "0xtoken" -> {symbol, decimals}, read from the chain
const coinOf = (od) => { const t = tokAddrOf(od);
  if (t) {
    // INVARIANT: a token names itself, and any contract may call itself USDC. Only an address on the checked list goes by its
    // name alone; every other one always shows the address beside it (audit 2026-12-30).
    const k = tokNorm(t), known = (SEED_TOKENS[netKeyOf(od)] || {})[k];
    if (known) return known.sym;
    const said = (erc20Names[k] || {}).symbol || (tokensFor(netKeyOf(od))[k] || {}).sym || "TOKEN";
    return String(said).slice(0, 12) + " (" + t.slice(0, 6) + "…" + t.slice(-4) + ")";
  }
  return (NETS[netKeyOf(od)] || {}).coin || netKeyOf(od).toUpperCase(); };
const explorerOf = (od) => (NETS[netKeyOf(od)] || {}).explorer || "https://mempool.space";
// your address per NETWORK — typed once, reused forever (a swap always pays you on the same network)
const LS_FADDR = "nado_otc_faddr";
// KNOWN ERC-20s. Deliberately NOT a hardcoded address list: a wrong address here would send someone's
// money to the wrong contract. Tokens become known by being VERIFIED against the chain (symbol/decimals
// read from the contract itself) or by appearing on a live order, and are remembered per network.
const LS_TOKENS = "nado_otc_tokens";
// A short seed list so the picker is not empty on a fresh browser. Every entry was verified against the
// chain before being written here — the contract itself answered with this symbol and this many decimals
// (2026-08-27). Nothing is taken on trust: the address is always shown next to the symbol,
// because any contract can claim any name and only the address is identity.
// KNOWN TOKENS, every address VERIFIED against its chain before it went in here (symbol() and decimals()
// read over JSON-RPC on 2026-08-28). A wrong address would send someone's money to the wrong contract.
const SEED_TOKENS = {
  eth: {
    "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": { sym: "USDC", dec: 6 },
    "0xdac17f958d2ee523a2206206994597c13d831ec7": { sym: "USDT", dec: 6 },
    "0x6b175474e89094c44da98b954eedeac495271d0f": { sym: "DAI", dec: 18 },
    "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599": { sym: "WBTC", dec: 8 },
    "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": { sym: "WETH", dec: 18 },
    "0x514910771af9ca656af840dff83e8264ecf986ca": { sym: "LINK", dec: 18 },
    "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984": { sym: "UNI", dec: 18 },
    "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9": { sym: "AAVE", dec: 18 },
    // INVARIANT: no token whose balances change by themselves (stETH) or that takes a fee on transfer: less arrives in the
    // lock than was sent, so the lock can never meet the agreed amount and only its refund is left (audit 2026-12-30).
    "0x6982508145454ce325ddbe47a25d4ec3d2311933": { sym: "PEPE", dec: 18 },
    "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce": { sym: "SHIB", dec: 18 },
    "0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2": { sym: "MKR", dec: 18 },
    "0xb50721bcf8d664c30412cfbc6cf7a15145234ad1": { sym: "ARB", dec: 18 },
    "0xfaba6f8e4a5e8ab82f62fe7c39859fa577269be3": { sym: "ONDO", dec: 18 },
  },
};
const tokensAll = () => { try { return JSON.parse(localStorage.getItem(LS_TOKENS) || "{}"); } catch (e) { return {}; } };
const tokensFor = (net) => Object.assign({}, SEED_TOKENS[net] || {}, tokensAll()[net] || {});
function tokenRemember(net, addr, meta) {
  const all = tokensAll(); const m = all[net] || (all[net] = {});
  m[addr.toLowerCase()] = { sym: meta.symbol, dec: meta.decimals };
  try { localStorage.setItem(LS_TOKENS, JSON.stringify(all)); } catch (e) {}
}
const faddrAll = () => { try { return JSON.parse(localStorage.getItem(LS_FADDR) || "{}"); } catch (e) { return {}; } };
const faddrGet = (net) => faddrAll()[net] || "";
const faddrSet = (net, a) => { const m = faddrAll(); m[net] = a; try { localStorage.setItem(LS_FADDR, JSON.stringify(m)); } catch (e) {} };
const btcCache = {};                                   // orderId -> { script, addr } once computed
function btcParts(od) {
  // both parties' swap pubkeys ride the order itself (packed behind "|" in their address fields)
  if (chainOf(od) !== "btc") return null;
  const okp = (p) => /^0[23][0-9a-f]{64}$/.test(p || "");
  const mp = (od.wadr.split("|")[1] || "").toLowerCase();
  const tp = ((od.tadr || "").split("|").pop() || "").toLowerCase();
  if (!okp(mp) || !okp(tp)) return null;
  const sells = od.kind === OTC_ASK;                   // ASK: the maker RECEIVES the BTC -> claimant
  return { claimPub: sells ? mp : tp, refundPub: sells ? tp : mp, lock: Math.floor(Number(od.expf) || 0) };
}
function btcInfo(od) {
  if (od.st < 2) return null;                          // the address exists once BOTH keys are known (filled)
  if (btcCache[od.o]) return btcCache[od.o] === "pending" ? null : btcCache[od.o];
  const p = btcParts(od);
  if (!p || !/^[0-9a-f]{64}$/.test(od.hsha) || !(p.lock > 0)) return null;
  btcCache[od.o] = "pending";
  const script = htlcScript(od.hsha, p.claimPub, p.refundPub, p.lock);
  p2wshAddress(script, (netOf(od) || {}).hrp || "bc").then((addr) => { btcCache[od.o] = { script, addr }; render(); });
  return null;
}
async function btcVerifyInto(od, elId) {
  const el = document.getElementById(elId), b = btcInfo(od);
  if (!el || !b) return;
  el.textContent = LT("checking", "checking…");
  try {
    const a = await (await fetch(`${explorerOf(od)}/api/address/${b.addr}`, { cache: "no-store" })).json();
    const conf = Number(a.chain_stats.funded_txo_sum || 0), pend = Number(a.mempool_stats.funded_txo_sum || 0);
    const need = Math.round(Number(od.wamt) * 1e8);     // the AGREED amount — a dust lock must never read green
    el.innerHTML = conf >= need && need > 0
      ? `<span style="color:var(--accent2)">${esc(LT("btcConf", "CONFIRMED: {n} BTC locked", { n: conf / 1e8 }))}</span>${pend ? ` (${esc(LT("btcPlusUnconf", "+{n} unconfirmed", { n: pend / 1e8 }))})` : ""}`
      : conf > 0 ? `<span style="color:var(--danger)">${esc(LT("btcUnderNoReveal", "UNDERFUNDED: only {n} of the agreed {a} BTC — do NOT reveal your secret", { n: conf / 1e8, a: od.wamt }))}</span>`
      : pend > 0 ? esc(LT("btcUnconf", "UNCONFIRMED: {n} BTC in the mempool — wait for confirmations", { n: pend / 1e8 }))
      : esc(LT("btcNothing", "nothing sent to this address yet"));
  } catch (e) { el.textContent = LT("explDown", "explorer unreachable — try again"); }
}
async function btcSpendFlow(od, mode) {
  // ONE button: find the funded coin, ask where to send it, sign in-page, broadcast via the explorer.
  const b = btcInfo(od);
  if (!b) return alertBar(LT("btcDeriving", "Still deriving the Bitcoin address — try again in a second."));
  let utxos;
  try { utxos = await (await fetch(`${explorerOf(od)}/api/address/${b.addr}/utxo`, { cache: "no-store" })).json(); }
  catch (e) { return alertBar(LT("explDown2", "Explorer unreachable — try again.")); }
  const need = Math.round(Number(od.wamt) * 1e8);
  // Spend the coin that pays the AGREED amount, not merely the first one listed: claiming a dust output
  // publishes the swap secret while the real coin sits untouched (audit).
  // A reclaim takes back whatever is there, largest first: a payment in two halves, or a short one, is still the payer's.
  const utxo = mode === "claim" ? (utxos || []).filter((u) => u.value >= need).sort((a, c) => (c.status.confirmed - a.status.confirmed) || a.value - c.value)[0]
    : (utxos || []).slice().sort((a, c) => c.value - a.value)[0];
  if (!utxo) {
    const most = Math.max(0, ...(utxos || []).map((u) => u.value));
    return alertBar(mode === "claim"
      ? LT("btcNoCoin", "No coin here pays the agreed {a} {c} (largest: {m}). Claiming a smaller one would publish your secret for nothing.", { a: od.wamt, c: coinOf(od), m: most / 1e8 })
      : LT("btcNoReclaim", "Nothing here to reclaim (largest: {m}).", { m: most / 1e8 }));
  }
  const early = mode === "claim" ? await claimTooEarly(od) : ""; if (early) return alertBar(early);
  if (!utxo.status.confirmed && !await uiConfirm({ title: LT("btcUnconfTitle", "That coin is still unconfirmed"),
    body: LT("btcUnconfBody", "It has not been confirmed yet, so this spend may not be accepted. Continue anyway?"), danger: true })) return;
  const rec = otcRec(od.o);
  if (!rec.k) return alertBar(LT("btcNoKey", "This browser doesn't hold the swap key for this order (use the device you posted/filled from, or scripts/otc_btc_leg.py)."));
  const payout = ((await uiPrompt({ title: LT("btcWhere", "Where should the coins go?"),
    body: LT("btcWhereBody", "Your {c} address — this spend pays it directly.", { c: coinOf(od) }), placeholder: LT("addrPh", "address"), value: rec.pay || "" })) || "").trim();
  if (!payout) return;
  let outScriptHex;
  try { outScriptHex = await addressToScript(payout, (netOf(od) || {}).hrp || "bc"); } catch (e) { return alertBar(String(e.message || e)); }
  otcSaveRec(od.o, { pay: payout });                     // a second try starts with the address already filled in
  let feeRate = 0;
  try { feeRate = Math.max(1, Number((await (await fetch(`${explorerOf(od)}/api/v1/fees/recommended`)).json()).fastestFee)) || 0; } catch (e) {}
  // a claim races its deadline with the secret on show, so it never goes out on a guessed fee; a reclaim has all the time it needs
  if (!feeRate && mode === "claim") return alertBar(LT("explDown2", "Explorer unreachable — try again."));
  if (!feeRate) feeRate = 10;
  // The fee estimate comes from an explorer we do not control, so cap it: unbounded, a bad (or hostile)
  // estimate could burn most of the coin, and the only prior guard was "output > 0" (audit).
  // INVARIANT (2026-12-31): the cap was 2 %, which on a small coin is less than the network takes. The claim then sat
  // unconfirmed with the secret already public. The full fee is paid up to a quarter of the coin, and a high one is said plainly.
  const want = Math.ceil(feeRate * 160), feeSat = Math.min(want, Math.floor(utxo.value * 0.25), 200000), feePct = (feeSat / utxo.value * 100).toFixed(2);
  const feeNote = feeSat < want ? LT("btcFeeLow", "The network asks about {w} sat right now and this pays {n} sat, so it may take long to confirm. If it misses the deadline, the coins can go back to the other side.", { w: want, n: feeSat })
    : feeSat > utxo.value * 0.02 ? LT("btcFeeHigh", "The network fee takes {p}% of this coin. The fee does not depend on the amount, so small amounts pay a larger share.", { p: feePct }) : "";
  if (utxo.value - feeSat < 546) return alertBar(LT("btcDust", "This coin is too small to spend after fees."));
  if (!await uiConfirm({ title: mode === "claim" ? LT("btcClaimT", "Claim these coins") : LT("btcReclaimT", "Reclaim these coins"),
    rows: [{ k: LT("youGet", "You receive"), v: (utxo.value - feeSat) / 1e8 + " " + coinOf(od) },
           { k: LT("rowTo", "To"), v: payout.slice(0, 22) + (payout.length > 22 ? "…" : "") },
           { k: LT("rowNetFee", "Network fee"), v: `${feeSat} sat (${feePct}%)` }],
    warn: feeNote, danger: !!feeNote,
    confirmText: LT("send", "Send") })) return;
  const sHex = mode === "claim" ? await otcKnownSecret(od) : null;
  if (mode === "claim" && !sHex) return alertBar(LT("noSecretYet", "The swap secret isn't available yet."));
  // A claim that lands after the deadline still publishes the secret; Bitcoin's CLTV clock is median-time-
  // past, which lags wall time by up to ~1h, so keep a wider margin than the other chains.
  if (mode === "claim" && Math.floor(Date.now() / 1000) > await claimUntil(od, Math.floor(Number(od.expf)), 3600 + 900))
    return alertBar(LT("tooLate", "Too close to this lock's deadline — a claim that lands late would publish your secret and pay nothing."));
  try {
    const hex = mode === "claim"
      ? await claimTx({ scriptHex: b.script, secretHex: sHex, privHex: rec.k, fundTxid: utxo.txid,
                        vout: utxo.vout, amountSat: utxo.value, outScriptHex, feeSat })
      : await refundTx({ scriptHex: b.script, locktime: Math.floor(Number(od.expf)), privHex: rec.k,
                         fundTxid: utxo.txid, vout: utxo.vout, amountSat: utxo.value, outScriptHex, feeSat });
    const r = await fetch(`${explorerOf(od)}/api/tx`, { method: "POST", body: hex });
    const t = (await r.text()).trim();
    if (!r.ok) return alertBar(/non-final|non-BIP68/.test(t) ? LT("btcNotYet", "The Bitcoin deadline hasn't passed yet — try again after it.") : LT("btcRejected", "Bitcoin rejected it: {m}", { m: t.slice(0, 120) }));
    const tv = { t: t.slice(0, 24), a: payout.slice(0, 16) };
    alertBar(mode === "claim" ? LT("btcClaimed", "Claimed! Bitcoin txid: {t}… — coins on the way to {a}…", tv) : LT("btcReclaimed", "Reclaimed! Bitcoin txid: {t}… — coins on the way to {a}…", tv));
  } catch (e) { alertBar(String(e.message || e)); }
}
async function btcFoundSecret(od) {
  // the taker's shortcut: the maker's claim already published the secret ON BITCOIN — read it back.
  const b = btcInfo(od);
  if (!b) return null;
  try {
    for (const tx of await (await fetch(`${explorerOf(od)}/api/address/${b.addr}/txs`, { cache: "no-store" })).json())
      for (const vin of tx.vin || [])
        if (vin.prevout && vin.prevout.scriptpubkey_address === b.addr)
          for (const w of vin.witness || [])
            if (typeof w === "string" && w.length === 64 && (await sha256Hex(w)) === od.hsha) return w;
  } catch (e) {}
  return null;
}

// ---- reads --------------------------------------------------------------------------------------------
async function otcRefresh() {
  try {
    const r = await (await fetch(base() + "/exec/contract?ns=" + dapp.ns + "&cid=" + OTC_CID + "&provisional=1", { cache: "no-store" })).json();
    if (r && r.storage) { otcSto = r.storage; otcState = "ok"; }
    else if (r && r.error) otcState = "missing";       // the contract id this page carries is not on this chain
  } catch (e) { if (otcState !== "ok") otcState = "down"; /* keep the last good view */ }
}
// ONE LIST PER READ of the contract: a redraw asks for it a dozen times and more (the book, the trades, every price in
// USD), and each ask rebuilt every order ever placed. Same storage object, same list; callers filter, never write to it.
let _ordFor = null, _ordList = [];
function otcOrders() {
  if (!otcSto) return [];
  if (_ordFor !== otcSto) { _ordList = otcOrdersOf(otcSto); _ordFor = otcSto; }
  return _ordList.slice();
}
function otcOrdersOf(otcSto) {
  const g = (m, o) => (_m(otcSto, m) || {})[o];
  return Object.keys(_m(otcSto, "mk") || {}).map((o) => ({
    o: Number(o), kind: Number(g("kind", o) || 0), maker: String(g("maker", o) || ""),
    escRaw: BigInt(g("esc", o) || 0), namtRaw: BigInt(g("namt", o) || 0),
    wch: String(g("wch", o) || ""), wamt: String(g("wamt", o) || ""), wadr: String(g("wadr", o) || ""),
    hsha: String(g("hsha", o) || ""), expn: Number(g("expn", o) || 0), expf: String(g("expf", o) || ""),
    st: Number(g("st", o) || 0), taker: String(g("taker", o) || ""), tadr: String(g("tadr", o) || ""),
    fref: String(g("fref", o) || ""), hid: String(g("hid", o) || ""), fillh: Number(g("fillh", o) || 0), tb: BigInt(g("tb", o) || 0), limbs: [0, 1, 2, 3, 4].map((i) => g("s" + i, o) || 0),
    gast: String(g("gast", o) || "0"), wast: String(g("wast", o) || "0"), want: BigInt(g("want", o) || 0),
    bnty: BigInt(g("bnty", o) || 0), prem: BigInt(g("prem", o) || 0), pheld: BigInt(g("pheld", o) || 0),
    parent: Number(g("parent", o) || 0), taken: BigInt(g("taken", o) || 0), hvm: String(g("hvm", o) || "0"),
  })).filter((x) => x.kind);
}
// --- the two deadlines of an order -------------------------------------------------------------------------------------
// The contract (otc.py post/fill) judges expf by the CHAIN's clock, which counts blocks and was 82 h ahead of real time on
// 2026-12-25; the counterparty's page (otcTimely, below) and the foreign chain judge it by REAL time. Until that day this
// page placed expf by the chain's clock alone, so every sell order posted here was refused by its own take button. The same
// rule as scripts/otc_mm.py ask_window/bid_window. Returns { expn, expf }, "clock" (no chain time yet) or "long".
const OTC_FOREIGN_MIN = 3600, OTC_MARGIN = 7200, OTC_FOREIGN_MAX = 29 * 86400;   // HtlcEth and the Solana program cap a lock at 30 days
/** May a taker fill by REAL time? The leg the secret's holder claims must end first (otc.py §6.3). */
const otcTimely = (ask, expf, left, wall) => ask ? expf > wall + 1800 && expf < wall + left * 4.5 : expf > wall + left * 8 + OTC_MARGIN;
function otcWindow(kind, blocks, cursor, chain, wall) {
  if (chain == null || cursor == null) return "clock";
  if (kind === OTC_ASK) {
    const open = Math.max(3600, Math.floor(blocks * 1.5));            // how long it stays fillable
    const expf = Math.max(chain + OTC_FOREIGN_MIN, wall + 1800) + open + 7200;
    if (expf > wall + OTC_FOREIGN_MAX) return "long";
    const n = Math.max(blocks, Math.ceil((expf + OTC_MARGIN - chain) / 6), Math.ceil((expf - wall + open) / 4.5)) + 600;   // the order lands some blocks later
    return { expn: cursor + n, expf };
  }
  const expf = Math.max(chain + blocks * 6 + OTC_MARGIN + 3600 + blocks, wall + blocks * 8 + OTC_MARGIN + 3600);   // + blocks: the chain's clock gains up to 1 s a block
  return expf > wall + OTC_FOREIGN_MAX ? "long" : { expn: cursor + blocks, expf };
}
/** The longest buy order both clocks allow, in blocks. */
const otcLongestBid = (chain, wall) => Math.max(0, Math.floor(Math.min((wall + OTC_FOREIGN_MAX - chain - OTC_MARGIN - 3600) / 7, (OTC_FOREIGN_MAX - OTC_MARGIN - 3600) / 8)));

const otcLeft = (od) => od.expn - (dapp.cursor || 0);          // blocks until the refund window opens

// ---- PARTIAL FILLS (#236, otc.py fill_part / arm): an order is taken in parts, each part a child order of its own with
// its own secret. The contract checks a part's SIZE; its PRICE it cannot check (the foreign amount is a string the VM only
// digests), so the taker's page states the part's foreign amount at the order's posted price, rounded in the maker's
// favour, and the maker's page arms a part only when that amount holds the price (otcPartFair) — a part that does not is
// never armed and returns to its order after the fill window. A part's secret lives under the PART's id, like any swap's.
const PART_MIN = 1000000000n;                                    // otc.py PART_MIN: 0.1 NADO, the smallest part and remainder
const otcRem = (od) => od.namtRaw - od.taken;                     // what is left of an order taken in parts
const otcArmed = (od) => !od.parent || (od.hvm !== "0" && od.hvm !== "");
// the most of `want` raw NADO one part of an order can take: the whole rest, or a part that leaves at least PART_MIN
function otcPartSize(od, want) {
  const rem = otcRem(od);
  if (want >= rem) return rem;
  if (want < PART_MIN) return 0n;
  if (rem - want >= PART_MIN) return want;
  return rem - PART_MIN >= PART_MIN ? rem - PART_MIN : 0n;
}
// the decimals a part's foreign amount is stated in: the coin's own, at most 8 (a token's when known, else 6 — every
// stablecoin's — so the lock amount is always representable on its chain), and never fewer than the order itself used
const otcPartDec = (od) => {
  const tok = tokAddrOf(od), meta = tok ? erc20Names[tok.toLowerCase()] : null;
  const coin = tok ? Math.min(8, meta && Number.isFinite(meta.dec) ? meta.dec : 6) : 8;
  return Math.max(coin, (String(od.wamt).split(".")[1] || "").length);
};
// the foreign amount for `n` raw NADO of an order at its posted price, rounded in the MAKER's favour: an ASK's taker pays
// it (round up), a BID's maker pays it (round down)
function otcPartF(od, n) {
  if (n === od.namtRaw) return od.wamt;
  const d = otcPartDec(od), w = toUnitsDec(od.wamt, d), num = w * n;
  return fromUnitsDec(od.kind === OTC_ASK ? (num + od.namtRaw - 1n) / od.namtRaw : num / od.namtRaw, d);
}
// a part's stated foreign amount holds its order's price (the maker's check before arming it)
function otcPartFair(part, parent) {
  if (!parent) return false;
  const d = Math.max((String(part.wamt).split(".")[1] || "").length, (String(parent.wamt).split(".")[1] || "").length);
  const cw = toUnitsDec(part.wamt, d), pw = toUnitsDec(parent.wamt, d);
  if (cw <= 0n) return false;
  return part.kind === OTC_ASK ? cw * parent.namtRaw >= pw * part.namtRaw : cw * parent.namtRaw <= pw * part.namtRaw;
}

// ---- the ETHEREUM leg (injected wallet: the page builds calldata, MetaMask signs and pays the gas) ----
// One shared ownerless HtlcEth per EVM chain (doc/dex-bridge.md §6.5). Filled once deployed; until then an
// ETH order's row shows the exact scripts/otc_eth_leg.mjs command instead of a dead button.

const ethProv = () => (typeof window !== "undefined" ? window.ethereum : null);
async function ethReq(method, params) { return ethProv().request({ method, params: params || [] }); }
async function ethConnect() {
  if (!ethProv()) throw new Error(LT("ethNoWallet", "No Ethereum wallet in this browser — install MetaMask, or open this page in a wallet browser."));
  const [addr] = await ethReq("eth_requestAccounts");
  const chain = await ethReq("eth_chainId");
  return { addr, chain };
}
function ethHtlcFor(od) { return (netOf(od) || {}).htlc || ""; }
function ethDeadline(od) { return Number(od.expf) || 0; }
// the maker's/taker's EVM address for an order rides in the same "|"-packed field the BTC pubkey uses
const ethAddrOf = (field) => { const p = (field || "").split("|").pop(); return /^0x[0-9a-fA-F]{40}$/.test(p) ? p : ""; };
// One in-page summary before any foreign-chain wallet popup (the BTC leg has its own with the fee):
// what this does, how much, on which network, until when. A wallet popup shows calldata, not meaning.
async function legConfirm(od, mode, netLabel) {
  const coin = coinOf(od), when = utcMinute(ethDeadline(od));
  const amt = `${od.wamt} ${coin}`;
  const spec = mode === "fund"
    ? { title: LT("legLockT", "Lock {a}", { a: amt }), body: LT("legLockB", "Only the counterparty can take it, and only with the swap secret. If they never do, you reclaim it after {w}.", { w: when }), confirmText: LT("lock", "Lock") }
    : mode === "claim"
    ? { title: LT("legClaimT", "Claim {a}", { a: amt }), body: (await secretIsPublic(od)) ? LT("legClaimLast", "The other side already has its part. This pays you your {a} and finishes the swap.", { a: amt })
        : LT("legClaimB", "Claiming publishes the swap secret on that chain — after this the counterparty can take the NADO side. This is what completes the swap."), confirmText: LT("claim", "Claim") }
    : { title: LT("legReclaimT", "Reclaim {a}", { a: amt }), body: LT("legReclaimB", "Returns your locked coins to the account that funded them. Only possible after the deadline."), confirmText: LT("reclaim", "Reclaim") };
  return uiConfirm(Object.assign(spec, { rows: [{ k: LT("amount", "Amount"), v: amt }, { k: LT("rowNetwork", "Network"), v: netLabel || coin }, { k: LT("rowDeadline", "Deadline"), v: when }] }));
}
async function ethLeg(od, mode) {
  if (!ethProv()) return ethLegPage(od, mode);         // #235: no extension needed — the swap's own key signs
  // mode: fund (the ETH/token sender locks) · claim (reveal s, get paid) · refund (after the deadline)
  try {
    const { addr, chain } = await ethConnect();
    const net = netOf(od) || {}, token = tokAddrOf(od);
    const htlc = token ? (net.erc20 || "") : ethHtlcFor(od);
    if (!htlc) { alertBar(token ? LT("ethNoTokCtr", "No token swap contract is deployed on {n} yet — use the command shown on this row.", { n: net.label || LT("thatNet", "that network") })
                                : LT("ethNoCtr", "No swap contract is deployed on {n} yet — use the command shown on this row.", { n: net.label || LT("thatNet", "that network") })); return; }
    if (chain !== net.evm) { alertBar(LT("ethSwitch", "Switch your wallet to {n} — this order is on that network.", { n: net.label })); return; }
    const sells = od.kind === OTC_ASK;                  // ASK: taker sends the coin, maker claims
    const senderAddr = sells ? ethAddrOf(od.tadr) : ethAddrOf(od.wadr);   // who funded the lock (the refundee)
    const claimAddr = sells ? ethAddrOf(od.wadr) : ethAddrOf(od.tadr);    // who claims with the secret
    const dl = ethDeadline(od);
    if ((mode === "fund" || mode === "refund") && senderAddr && addr.toLowerCase() !== senderAddr.toLowerCase())
      return alertBar(LT("ethWrongAcct", "This swap's Ethereum side belongs to {a}… — switch your wallet to that account.", { a: senderAddr.slice(0, 10) }));
    const meta0 = token ? await ethTokenMeta(token) : { decimals: 18 };
    if (meta0.unread) return alertBar(LT("tokUnread", "Couldn't read this token's details just now. Try again in a moment."));   // never size a lock from a guess
    const amtWei = toUnitsDec(od.wamt, meta0.decimals);   // the AGREED amount is part of the lock key
    const key = token ? htlcErc20Abi.lockKey(token, od.hsha, claimAddr, senderAddr, dl, amtWei)
                      : htlcAbi.lockKey(od.hsha, claimAddr, senderAddr, dl, amtWei);
    let data, valueHex;
    if (mode === "fund") {
      if (token) {
        const amt = amtWei;
        if (amt <= 0n) return alertBar(LT("ethBadAmt", "That order's token amount is not a number."));
        // ERC-20 needs an allowance first — top it up only when it is short, so a second swap costs one tx.
        const cur = BigInt(await ethReq("eth_call", [{ to: token, data: erc20Abi.allowance(addr, htlc) }, "latest"]) || "0x0");
        if (cur < amt) {
          alertBar(LT("ethApproving", "Approving {s}… confirm the first transaction, then the lock.", { s: meta0.symbol || LT("theToken", "the token") }));
          await ethReq("eth_sendTransaction", [{ from: addr, to: token, data: erc20Abi.approve(htlc, amt) }]);
        }
        data = htlcErc20Abi.fund(token, claimAddr, addr, od.hsha, dl, amt);
      } else {
        data = htlcAbi.fund(claimAddr, addr, od.hsha, dl);
        valueHex = "0x" + amtWei.toString(16);
      }
    } else if (mode === "claim") {
      const sHex = await otcKnownSecret(od);
      if (!sHex) return alertBar(LT("noSecretYet", "The swap secret isn't available yet."));
      const nowS2 = Math.floor(Date.now() / 1000);
      if (nowS2 > await claimUntil(od, dl, 900))                              // a claim that misses the deadline still leaks s
        return alertBar(LT("tooLate", "Too close to this lock's deadline — a claim that lands late would publish your secret and pay nothing."));
      const early = await claimTooEarly(od); if (early) return alertBar(early);
      // Read the lock back before revealing: an underfunded or mis-parameterised lock must NOT buy the secret.
      const raw = await ethReq("eth_call", [{ to: htlc, data: (token ? htlcErc20Abi : htlcAbi).locks(key) }, "latest"]);
      const words = (raw || "0x").replace(/^0x/, "").match(/.{64}/g) || [];
      const held = words.length ? BigInt("0x" + words[token ? 3 : 2]) : 0n;
      if (held < amtWei)
        return alertBar(LT("ethShort", "That lock holds less than the agreed amount — claiming it would publish your secret for nothing."));
      data = token ? htlcErc20Abi.claim(key, sHex) : htlcAbi.claim(key, sHex);
    } else data = token ? htlcErc20Abi.refund(key) : htlcAbi.refund(key);
    if (!await legConfirm(od, mode, net.label)) return;
    if (mode !== "fund") {                                // the coin pays out whole, so the fee must already be in the wallet
      const [gas, price, bal] = (await Promise.all([ethReq("eth_estimateGas", [{ from: addr, to: htlc, data }]), ethReq("eth_gasPrice", []), ethReq("eth_getBalance", [addr, "latest"])])).map(BigInt);
      const need = gas * price * 5n / 4n;
      if (bal < need) return alertBar(LT("ethFeeLow", "The network fee is about {e} ETH and this wallet holds {b} ETH. Send it a little ETH, then press the button again.", { e: ethUp6(need), b: fromUnitsDec(bal, 18) }));
    }
    const txid = await ethReq("eth_sendTransaction", [{ from: addr, to: htlc, data, value: valueHex }]);
    alertBar(LT("legDone", "{w} — tx {t}…", { w: mode === "fund" ? LT("wLocked", "Locked") : mode === "claim" ? LT("wClaimed", "Claimed") : LT("wReclaimed", "Reclaimed"), t: String(txid).slice(0, 20) }), null, null, { tone: "ok" });
  } catch (e) { alertBar(walletErr(e)); }
}
// ---- the Ethereum leg WITHOUT an extension (#235) -----------------------------------------------------
// As the Bitcoin leg does, the page makes a key for the swap (kept with the swap's secret, in the backup). The
// person funds that address from any wallet or exchange and the page signs each step itself over the network's
// public RPC. The key only PAYS: the order names the person's own address as claimant/refundee, so a claim pays
// their wallet directly and a reclaim returns to it. ethsign.pageLeg reads the lock and the balances first and
// answers what to send instead of signing anything it could not complete (tests/test_an_eth_swap_completes_
// without_a_wallet_extension.mjs runs it on a real EVM).
function ethPageKey(od) {
  const rec = otcRec(od.o) || {};
  if (rec.k && /^[0-9a-f]{64}$/i.test(rec.k)) return rec.k;
  const ek = ethKeypair(); otcSaveRec(od.o, { k: ek.k }); return ek.k;
}
const ethUp6 = (wei) => fromUnitsDec(((wei + 999999999999n) / 1000000000000n) * 1000000000000n, 18);   // a quote, rounded UP to 6 decimals
async function ethLegPage(od, mode) {
  try {
    const net = netOf(od) || {}, token = tokAddrOf(od);
    const htlc = token ? (net.erc20 || "") : ethHtlcFor(od);
    if (!htlc || !net.rpc) return alertBar(token ? LT("ethNoTokCtr", "No token swap contract is deployed on {n} yet — use the command shown on this row.", { n: net.label || LT("thatNet", "that network") })
                                                 : LT("ethNoCtr", "No swap contract is deployed on {n} yet — use the command shown on this row.", { n: net.label || LT("thatNet", "that network") }));
    const sells = od.kind === OTC_ASK;
    const senderAddr = sells ? ethAddrOf(od.tadr) : ethAddrOf(od.wadr), claimAddr = sells ? ethAddrOf(od.wadr) : ethAddrOf(od.tadr);
    if (!senderAddr || !claimAddr) return alertBar(LT("flNoAddrs", "addresses not both published yet"));
    const dl = ethDeadline(od), meta = token ? await ethTokenMeta(token, net.rpc) : { decimals: 18, symbol: "ETH" };
    if (meta.unread) return alertBar(LT("tokUnread", "Couldn't read this token's details just now. Try again in a moment."));   // never size a lock from a guess
    const amount = toUnitsDec(od.wamt, meta.decimals);
    if (amount <= 0n) return alertBar(LT("ethBadAmt", "That order's token amount is not a number."));
    let secret;
    if (mode === "claim") {
      secret = await otcKnownSecret(od);
      if (!secret) return alertBar(LT("noSecretYet", "The swap secret isn't available yet."));
      if (Math.floor(Date.now() / 1000) > await claimUntil(od, dl, 900))     // a claim that misses the deadline still leaks s
        return alertBar(LT("tooLate", "Too close to this lock's deadline — a claim that lands late would publish your secret and pay nothing."));
      const early = await claimTooEarly(od); if (early) return alertBar(early);
    }
    const k = ethPageKey(od);
    const step = (dryRun) => pageLeg({ url: net.rpc, htlc, token, privHex: k, mode, claimant: claimAddr, refundee: senderAddr, H: od.hsha, deadline: dl, amount, secret, dryRun });
    let r = await step(true);
    if (r.already) return alertBar(LT("ethAlreadyLocked", "This swap's lock is already in place — nothing more to send."), null, null, { tone: "info" });
    if (r.error) return alertBar(r.error === "short" ? LT("ethShort", "That lock holds less than the agreed amount — claiming it would publish your secret for nothing.")
                                                     : LT("flNoLockTerms", "nothing locked under these terms yet"));
    if (r.need) return ethDepositAsk(od, mode, r, meta, net);
    if (!await legConfirm(od, mode, net.label)) return;
    r = await step(false);
    if (r.need) return ethDepositAsk(od, mode, r, meta, net);   // the fee rose between the check and the send
    alertBar(LT("legDone", "{w} — tx {t}…", { w: mode === "fund" ? LT("wLocked", "Locked") : mode === "claim" ? LT("wClaimed", "Claimed") : LT("wReclaimed", "Reclaimed"), t: String(r.txid).slice(0, 20) }), null, null, { tone: "ok" });
    render();
  } catch (e) { alertBar(walletErr(e)); }
}
// "send this much to this address": the one thing the person does for an extension-free step
async function ethDepositAsk(od, mode, r, meta, net) {
  const e = ethUp6(r.need.eth), to = mode === "fund" ? "" : ethAddrOf(od.kind === OTC_ASK ? (mode === "claim" ? od.wadr : od.tadr) : (mode === "claim" ? od.tadr : od.wadr));
  const body = r.need.token > 0n
    ? LT("ethDepTokB", "Send {t} {s} and {e} ETH (the network fee) to this swap's address, from any wallet or exchange on {n}. When both have arrived, press the button again — the page then locks them.", { t: fromUnitsDec(r.need.token, meta.decimals), s: meta.symbol || "", e, n: net.label || "" })
    : mode === "fund"
    ? LT("ethDepLockB", "Send {e} ETH to this swap's address, from any wallet or exchange on {n}: the {a} to lock plus the network fee. When it has arrived, press Lock again — the page then locks it. Fee left over stays at the address; \"Send what's left\" on the row returns it.", { e, n: net.label || "", a: od.wamt + " " + coinOf(od) })
    : LT("ethDepFeeB", "Send {e} ETH to this swap's address for the network fee, from any wallet or exchange on {n}. The {a} itself goes straight to {to}. When it has arrived, press the button again.", { e, n: net.label || "", a: od.wamt + " " + coinOf(od), to: to.slice(0, 10) + "…" });
  const ok = await uiPrompt({ title: LT("ethDepT", "Send {e} ETH to this swap's address", { e }), body, value: r.address, confirmText: LT("aCopy", "copy") });
  if (ok != null) navigator.clipboard.writeText(r.address).then(() => alertBar(LT("ethDepOk", "Address copied. Press the button again once the deposit has arrived.")), () => {});
  render();
}
function ethPagePanel(od) {
  const k = (otcRec(od.o) || {}).k, a = k && /^[0-9a-f]{64}$/i.test(k) ? ethAddress(k) : "";
  if (a) setTimeout(() => ethPanelBal(od, a), 0);
  return `<div class="small mt">${a ? `${esc(LT("ethPanel", "This swap's own address — it pays the network fees, and you fund it from any wallet or exchange:"))} <span class="mono" style="word-break:break-all">${a}</span>
    <a href="#" data-otc="ethcopy" data-o="${od.o}">${esc(LT("aCopy", "copy"))}</a> <span id="ethb${od.o}" class="dim"></span>
    · <a href="#" data-otc="ethsweep" data-o="${od.o}">${esc(LT("ethSweepBtn", "Send what's left to my address"))}</a>` : ""}${ethCliHint(od)}</div>`;
}
async function ethPanelBal(od, a) {
  try {
    const net = netOf(od) || {}, token = tokAddrOf(od), el = document.getElementById("ethb" + od.o);
    if (!el || !net.rpc) return;
    const e = await ethBalance(net.rpc, a), meta = token ? await ethTokenMeta(token, net.rpc) : null;
    const t = token ? await tokenBalance(net.rpc, token, a) : 0n;
    el.textContent = "· " + LT("ethPanelBal", "holds {v}", { v: fromUnitsDec(e, 18) + " ETH" + (token ? " + " + fromUnitsDec(t, meta.decimals) + " " + (meta.symbol || "") : "") });
  } catch (e) {}
}
async function ethSweep(od) {
  try {
    const net = netOf(od) || {}, token = tokAddrOf(od), rec = otcRec(od.o) || {};
    if (!rec.k || !net.rpc) return;
    const from = ethAddress(rec.k), e = await ethBalance(net.rpc, from), t = token ? await tokenBalance(net.rpc, token, from) : 0n;
    if (e === 0n && t === 0n) return alertBar(LT("ethSweepNothing", "This swap's address is already empty."));
    const isMaker = od.maker === dapp.me;
    const mine = ethAddrOf(isMaker ? od.wadr : od.tadr), def = faddrGet(netKeyOf(od)) || (mine.toLowerCase() !== from.toLowerCase() ? mine : "");
    const to = ((await uiPrompt({ title: LT("ethSweepT", "Send what's left at this swap's address"),
      body: LT("ethSweepB", "Everything at {a} goes to the address below — the token first, then the ETH less its fee. Do this once the swap is finished or reclaimed.", { a: from.slice(0, 10) + "…" }),
      value: def, placeholder: LT("fillAddrPh", "0x… address") })) || "").trim();
    if (!to) return;
    if (!/^0x[0-9a-fA-F]{40}$/.test(to)) return alertBar(LT("badEthAddr", "An Ethereum address is 0x followed by 40 hex characters."));
    const txs = await sweepAll(net.rpc, rec.k, to, token || undefined);
    alertBar(txs.length ? LT("legDone", "{w} — tx {t}…", { w: LT("wSent", "Sent"), t: String(txs[txs.length - 1]).slice(0, 20) }) : LT("ethSweepNothing", "This swap's address is already empty."), null, null, { tone: txs.length ? "ok" : "info" });
    render();
  } catch (e) { alertBar(walletErr(e)); }
}
// a token's symbol/decimals, read once from the chain and cached (the row shows the symbol, the lock needs the decimals).
// Without an extension it reads over the network's public RPC: answering 18 from a failed ethReq once made a
// 6-decimal token's lock key wrong for every extension-free visitor.
async function ethTokenMeta(token, rpcUrl) {
  const k = token.toLowerCase();
  if (erc20Names[k]) return erc20Names[k];
  if (!ethProv()) {
    if (!rpcUrl) return { symbol: "TOKEN", decimals: 18 };   // not cached: a later call with the RPC reads the truth
    try { erc20Names[k] = await erc20Meta(rpcUrl, token); render(); return erc20Names[k]; } catch (e) { return { symbol: "TOKEN", decimals: 18, unread: true }; }
  }
  try {
    const dec = await ethReq("eth_call", [{ to: token, data: erc20Abi.decimals() }, "latest"]);
    const raw = await ethReq("eth_call", [{ to: token, data: erc20Abi.symbol() }, "latest"]);
    const b = raw.replace(/^0x/, "");
    let sym = "TOKEN";
    if (b.length === 64) sym = (decodeURIComponent(b.replace(/(..)/g, "%$1")) || "").replace(/\u0000+$/, "").trim() || "TOKEN";
    else if (b.length > 128) { const len = Number(BigInt("0x" + b.slice(64, 128)));
      sym = decodeURIComponent(b.slice(128, 128 + len * 2).replace(/(..)/g, "%$1")) || "TOKEN"; }
    erc20Names[k] = { symbol: sym, decimals: Number(BigInt(dec)) };
    // A FAILED READ IS NOT REMEMBERED: 18 is a guess, and a token with 6 decimals would be sized a trillion times wrong for
    // the rest of the visit. No render() here either: a render asks again, and a failing read would loop.
  } catch (e) { return { symbol: "TOKEN", decimals: 18, unread: true }; }
  render();
  return erc20Names[k];
}
async function ethFoundSecret(od) {
  // the taker (ASK) reads s out of the maker's claim calldata on the EVM to settle the NADO side
  try {
    const htlc = ethHtlcFor(od);
    if (!htlc) return null;
    if (!ethProv()) return (netOf(od) || {}).rpc ? ethFoundSecretRpc(od, netOf(od).rpc, htlc) : null;   // #235: no extension, the public RPC
    const logs = await ethReq("eth_getLogs", [{ address: htlc, fromBlock: "earliest", toBlock: "latest",
      topics: ["0x" + (await (async () => { const { keccak_256 } = await import("./vendor/noble-sha3.js");
        return Array.from(keccak_256(new TextEncoder().encode("Claimed(bytes32,bytes32)")), (x) => x.toString(16).padStart(2, "0")).join(""); })())] }]);
    for (const lg of logs) { const s = (lg.data || "").slice(-64); if (/^[0-9a-f]{64}$/.test(s) && (await sha256Hex(s)) === od.hsha) return s; }
  } catch (e) {}
  // A WALLET'S PROVIDER REFUSES A WHOLE-CHAIN LOG QUERY ("earliest".."latest" is past every hosted node's range cap), and
  // the refusal used to end the lookup: fall back to the public RPC, scanned in chunks (ethFoundSecretRpc).
  try { const htlc = ethHtlcFor(od), rpc = (netOf(od) || {}).rpc; if (htlc && rpc) return await ethFoundSecretRpc(od, rpc, htlc); } catch (e) {}
  return null;
}
function ethCliHint(od) {
  return `<div class="small dim mt"><details class="more"><summary>${esc(LT("cliAdv", "Advanced: finish it from a terminal"))}</summary><span class="mono" style="word-break:break-all">node scripts/otc_eth_leg.mjs claim --rpc &lt;rpc&gt; --htlc ${esc((netOf(od) || {}).htlc || "&lt;deploy first&gt;")} --key &lt;your-eth-key&gt; --hash ${esc(od.hsha)} --claimant &lt;addr&gt; --refundee &lt;addr&gt; --deadline ${ethDeadline(od)} --secret &lt;s&gt;</span></details></div>`;
}

// ---- the Solana leg (scripts/solana-htlc, via static/solsign.js) -------------------------------------
// The escrow is a program-derived address whose SEEDS ARE THE SWAP'S TERMS, so both sides compute the same
// address from public data and an underfunded lock simply lands somewhere else — a claimant can never be
// tricked into publishing the secret for dust. Solana is an account model, so whoever submits pays the
// fee: the browser path uses the visitor's own wallet (as the Ethereum leg uses MetaMask) and falls back
// to the headless CLI on the row when no wallet is installed.
let SOL = null;
const solMod = async () => (SOL || (SOL = await import("./solsign.js")));
const solProgramOf = (od) => (netOf(od) || {}).program || "";
const solRpcOf = (od) => (netOf(od) || {}).rpc || "";
const solAddrOf = (field) => { const a = String(field || "").split("|")[0]; return isB58Addr(a) ? a : ""; };
function solHas() { try { const w = window; return !!(w.phantom?.solana || w.solflare || w.backpack?.solana || w.solana); } catch (e) { return false; } }
const solLamports = (amt) => { const [i, f = ""] = String(amt).split("."); return BigInt(i || 0) * 1000000000n + BigInt(((f + "000000000").slice(0, 9)) || 0); };

const solMintMeta = {};                               // mint -> {decimals}, read from the chain once
async function solMintDecimals(rpc, mint) {
  if (solMintMeta[mint]) return solMintMeta[mint].decimals;
  const S = await solMod();
  const v = (await S.solRpc(rpc, "getAccountInfo", [mint, { encoding: "jsonParsed" }])).value;
  const info = v && v.data && v.data.parsed && v.data.parsed.type === "mint" ? v.data.parsed.info : null;
  if (!info) throw new Error(LT("solNotSpl", "That mint address is not an SPL token."));
  solMintMeta[mint] = { decimals: Number(info.decimals) };
  return solMintMeta[mint].decimals;
}
const solTokUnits = (amt, dec) => { const [i, f = ""] = String(amt).trim().replace(",", ".").split("."); return BigInt((i || "0") + (f + "0".repeat(dec)).slice(0, dec)); };
async function solTerms(od) {
  const S = await solMod();
  const sells = od.kind === OTC_ASK;                     // ASK: the taker sends the coin, the maker claims
  const funder = solAddrOf(sells ? od.tadr : od.wadr);
  const claimant = solAddrOf(sells ? od.wadr : od.tadr);
  const deadline = Number(od.expf) || 0, rpc = solRpcOf(od);
  const mint = chainOf(od) === "sol" && isB58Addr(tokAddrOf(od)) ? tokAddrOf(od) : "";   // an SPL order names its mint
  const lamports = mint ? solTokUnits(od.wamt, await solMintDecimals(rpc, mint)) : solLamports(od.wamt);   // "lamports" = the lock's amount units
  const program = solProgramOf(od);
  if (!program) throw new Error(LT("solNoProg", "No swap program is deployed on {n} yet.", { n: (netOf(od) || {}).label }));
  if (!funder || !claimant) throw new Error(LT("solNoAddrs", "This swap's Solana addresses aren't both published yet."));
  if (!/^[0-9a-f]{64}$/.test(od.hsha || "")) throw new Error(LT("solNoHash", "This order has no usable hashlock."));
  if (!(deadline > 0) || lamports <= 0n) throw new Error(LT("solNoAmt", "This order's Solana amount or deadline is missing."));
  const { address } = mint ? await S.htlcPdaTok(program, od.hsha, claimant, funder, deadline, Number(lamports), mint)
                           : await S.htlcPda(program, od.hsha, claimant, funder, deadline, Number(lamports));
  const lockAta = mint ? await S.ataOf(address, mint) : "";
  return { S, sells, funder, claimant, deadline, lamports, program, address, rpc, mint, lockAta };
}
async function solLeg(od, mode) {
  try {
    const t = await solTerms(od);
    const { provider, address: me } = await t.S.solWalletConnect();
    const want = mode === "claim" ? t.claimant : t.funder;
    if (me !== want)
      return alertBar(LT("solWrongAcct", "This swap's Solana side belongs to {a}… — switch your wallet to that account.", { a: want.slice(0, 8) }));
    let ix;
    const ata = async (owner) => t.mint ? await t.S.ataOf(owner, t.mint) : "";
    if (mode === "fund") {
      const already = await t.S.solLockInfo(t.rpc, t.program, t.address);
      if (already) return alertBar(LT("solFunded", "That lock is already funded — nothing more to send."));
      ix = t.mint ? t.S.ixFundToken(t.program, me, t.address, od.hsha, t.claimant, t.deadline, Number(t.lamports), t.mint, await ata(me), t.lockAta)
                  : t.S.ixFund(t.program, me, t.address, od.hsha, t.claimant, t.deadline, Number(t.lamports));
    } else if (mode === "claim") {
      const sHex = await otcKnownSecret(od);
      if (!sHex) return alertBar(LT("noSecretYet", "The swap secret isn't available yet."));
      if (Math.floor(Date.now() / 1000) > await claimUntil(od, t.deadline, 900))
        return alertBar(LT("tooLate", "Too close to this lock's deadline — a claim that lands late would publish your secret and pay nothing."));
      const early = await claimTooEarly(od); if (early) return alertBar(early);
      // Read the escrow back before revealing anything: the secret buys nothing from an empty account.
      const info = await t.S.solLockInfo(t.rpc, t.program, t.address);
      if (!info) return alertBar(LT("solNoLock", "No lock exists at this swap's address yet — nothing to claim."));
      if (info.owner !== t.program) return alertBar(LT("solNotOwned", "That account is not owned by the swap program — do not reveal your secret."));
      if (info.hashlock !== od.hsha || info.claimant !== t.claimant || info.amount < t.lamports || (info.mint || "") !== t.mint)
        return alertBar(LT("solMismatch", "The lock on chain does not match this order's terms — claiming it would publish your secret for nothing."));
      ix = t.mint ? t.S.ixClaimToken(t.program, me, t.address, t.claimant, sHex, t.mint, t.lockAta, await ata(t.claimant))
                  : t.S.ixClaim(t.program, me, t.address, t.claimant, sHex);
    } else {
      ix = t.mint ? t.S.ixRefundToken(t.program, me, t.address, t.funder, t.mint, t.lockAta, await ata(t.funder))
                  : t.S.ixRefund(t.program, me, t.address, t.funder);
    }
    if (!await legConfirm(od, mode, (netOf(od) || {}).label)) return;
    const sig = await t.S.solWalletSend(t.rpc, provider, me, [ix]);
    alertBar(LT("legDone", "{w} — tx {t}…", { w: mode === "fund" ? LT("wLocked", "Locked") : mode === "claim" ? LT("wClaimed", "Claimed") : LT("wReclaimed", "Reclaimed"), t: sig.slice(0, 20) }), null, null, { tone: "ok" });
  } catch (e) { alertBar(walletErr(e)); }
}
async function solFoundSecret(od) {
  try { const t = await solTerms(od); return await t.S.solFoundSecret(t.rpc, t.address, od.hsha); }
  catch (e) { return null; }
}
function solCliHint(od) {
  const net = netOf(od) || {};
  return `<div class="small dim mt">${esc(LT("solCli", "No Solana wallet in this browser. Install Phantom (or open this page in a wallet browser) to finish this step here."))}
    <details class="more"><summary>${esc(LT("cliAdv", "Advanced: finish it from a terminal"))}</summary><span class="mono" style="word-break:break-all">node scripts/otc_sol_leg.mjs claim --rpc ${esc(net.rpc || "&lt;rpc&gt;")} --program ${esc(net.program || "&lt;not deployed&gt;")} --key &lt;your-key&gt; --hash ${esc(od.hsha)} --claimant &lt;addr&gt; --funder &lt;addr&gt; --deadline ${Number(od.expf) || 0} --amount ${tokAddrOf(od) ? "&lt;units&gt;" : String(solLamports(od.wamt))}${tokAddrOf(od) ? " --mint " + esc(tokAddrOf(od)) : ""} --secret &lt;s&gt;</span></details></div>`;
}

// ---- cross-chain markets: a BTC/NADO book IS a market, so it gets the same header, chart and stats ----
let xsel = "btc";                                    // selected cross-chain MARKET: a network key, or "net|token"
let xChosen = false;                                 // the person (or a link) chose a market — until then: the deepest book
const XKEY = (key) => "x:" + key;
// NADO IS THE BASE OF A CROSS-CHAIN MARKET (2026-12-20, a tester: "it should be NADO/ETH not ETH/NADO — when the NADO
// price is rising, on the chart it looks like it's dropping"). The book stores NADO per coin (otcPrice, the contract's
// ratio); every cross-chain figure a person reads — pair, header, chart, book, trades, board row — is the coin per 1 NADO,
// so NADO gaining value draws a rising line. INVARIANT: a cross-chain price shown on the page goes through xpx.
const xpx = (npc) => (npc > 0 ? 1 / npc : 0);
function xStats24(key, npcNow) {                        // stats24 of the NADO-per-coin series, read as coin per NADO
  const s = stats24(key, npcNow); if (!s) return null;
  const now = npcNow || 0;
  return { pct: now > 0 && s.first > 0 ? (s.first / now - 1) * 100 : 0, hi: xpx(s.lo), lo: xpx(s.hi) };
}
/** Every cross-chain market: each network's coin, plus every token known on it (seeded, verified, or seen on a live order). */
function xMarkets() {
  const out = [];
  for (const k of Object.keys(NETS)) {
    const n = NETS[k];
    out.push({ key: k, net: k, token: "", coin: n.coin, label: n.label, chain: n.chain });
    if (!netSupportsTokens(k)) continue;
    const toks = tokensFor(k);
    for (const od of otcOrders()) {
      const t = tokAddrOf(od);
      if (t && netKeyOf(od) === k && !toks[tokNorm(t)]) toks[tokNorm(t)] = { sym: (erc20Names[tokNorm(t)] || {}).symbol || "TOKEN", dec: 18 };
    }
    for (const a of Object.keys(toks)) out.push({ key: k + "|" + a, net: k, token: a, coin: toks[a].sym, label: LT("xTokOn", "{s} on {n}", { s: toks[a].sym, n: n.label }), chain: n.chain });
  }
  return out;
}
const xMarket = (key) => xMarkets().find((m) => m.key === key) || null;
/** Why a market cannot be traded yet, or "" — Bitcoin needs nothing deployed; EVM and Solana need their swap contract. */
function xMarketBlocker(m) {
  if (!m) return "";
  const n = NETS[m.net] || {};
  if (n.chain === "eth" && !(m.token ? n.erc20 : n.htlc)) return m.token ? LT("xBlkTok", "The token swap contract is not deployed on {n} yet — trading here opens when it is.", { n: n.label })
                                                                       : LT("xBlkEth", "The ETH swap contract is not deployed on {n} yet — trading here opens when it is.", { n: n.label });
  if (n.chain === "sol" && !n.program) return LT("xBlkSol", "The swap program is not deployed on {n} yet — trading here opens when it is.", { n: n.label });
  return "";
}
const otcPrice = (od) => {                           // NADO per 1 foreign coin
  const f = Number(od.wamt); const nado = Number(od.namtRaw) / 1e10;
  return f > 0 && nado > 0 ? nado / f : 0;
};
function bookOf(net) {
  const bids = [], asks = [];                        // bid = someone paying NADO for the coin (ASK_NADO)
  for (const od of otcOrders()) {
    if (mktKeyOf(od) !== net || od.st !== 1 || od.kind === OTC_INTRA || otcLeft(od) <= 0 || otcRem(od) <= 0n) continue;   // a token is its own market
    const px = otcPrice(od);
    if (!px) continue;
    (od.kind === OTC_ASK ? bids : asks).push({ px, size: Number(otcPartF(od, otcRem(od))), o: od.o, od });   // #236: what is left
  }
  bids.sort((a, b) => b.px - a.px); asks.sort((a, b) => a.px - b.px);
  const bb = bids[0] ? bids[0].px : 0, ba = asks[0] ? asks[0].px : 0;
  return { bids, asks, bb, ba, mid: bb && ba ? (bb + ba) / 2 : (bb || ba) };
}
// ---- the cross-chain market's trades (operator 2026-11-22: "there is no trade history"): the trades table was the AMM
// pools' alone, so a settled ETH or BTC swap showed nowhere but as a price on the chart. A trade here is an order the swap
// contract holds SETTLED (st 3) in this market — the contract is the record, as for the book — newest first: when it was
// filled (its fill height, at ~6 s a block), who bought NADO and who sold it (the taker of an ask bought it), the price in
// NADO per coin as the book shows it, both amounts, and the taker.
function xTrades(key) {
  return otcOrders().filter((od) => od.st === 3 && mktKeyOf(od) === key && od.kind !== OTC_INTRA)
    .sort((a, b) => (b.fillh || 0) - (a.fillh || 0)).slice(0, 40);
}
function renderXTrades(boxId, key, coin) {
  const box = $(boxId); if (!box) return;
  const list = xTrades(key);
  if (!list.length) { box.innerHTML = `<p class="small dim">${esc(LT("tNoneX", "No swap has settled in this market yet."))}</p>`; return; }
  const ago = (od) => (dapp.cursor && od.fillh ? fmtAgo(Date.now() - Math.max(0, dapp.cursor - od.fillh) * 6000) : "—");
  box.innerHTML = `<div class="mtwrap"><table class="mt-table trades"><thead><tr><th>${esc(LT("tTime", "Time"))}</th><th>${esc(LT("tType", "Type"))}</th><th>${esc(LT("mtPriceIn", "Price ({c})", { c: coin }))}</th><th>NADO</th><th>${esc(coin)}</th><th>${esc(LT("tTaker", "Taker"))}</th></tr></thead><tbody>`
    + list.map((od) => { const buy = od.kind === OTC_ASK;     // the taker of an ask bought the NADO
      return `<tr><td class="dim">${esc(ago(od))}</td><td class="${buy ? "up" : "dn"}">${esc(buy ? LT("tBuy", "Buy") : LT("tSell", "Sell"))}</td>`
        + `<td>${fmtPrice(xpx(otcPrice(od)))}</td><td>${esc(rawToNado(String(od.namtRaw)))}</td><td>${esc(od.wamt)}</td>`
        + `<td class="dim" title="${esc(od.taker || "")}">${esc(shortAddr(od.taker))}</td></tr>`; }).join("") + `</tbody></table></div>`;
}
function renderXMarket() {
  if (wantMarket) { const hit = xMarkets().find((m) => m.coin.toUpperCase() === wantMarket);
    if (hit) { xsel = hit.key; xChosen = true; wantMarket = null; } }
  boardFor(false);
  const mkts = xMarkets(), keys = mkts.map((m) => m.key);
  // OPEN ON A LIVE MARKET (#232): Launchy and Uniswap never land on an empty book — the deepest one (NADO on offer,
  // then trades) until the person or a link picks one
  if (!xChosen && !wantMarket) {
    let best = null;
    for (const m of mkts) { const b = bookOf(m.key), d = b.bids.concat(b.asks).reduce((a, x) => a + x.size * x.px, 0) + xTrades(m.key).length * 1e-9;
      if (d > 0 && (!best || d > best.d)) best = { k: m.key, d }; }
    if (best) xsel = best.k;
  }
  const pick = $("mktPick");
  if (pick) {
    const opts = mkts.map((m) => `<option value="${esc(m.key)}">NADO / ${esc(m.coin)}${xMarketBlocker(m) ? " · " + esc(LT("vSoon", "soon")) : ""} — ${esc(m.label)}</option>`).join("");
    if (pick.dataset.sig !== opts) { pick.dataset.sig = opts; pick.innerHTML = opts; }
    if (!keys.includes(xsel)) xsel = keys[0];
    pick.value = xsel;
  }
  if (!keys.includes(xsel)) xsel = keys[0];
  const m = xMarket(xsel) || mkts[0];
  // a market that cannot trade yet SHOWS it: "soon" in the picker and the pill, no post form, and a book
  // that points at where trading is live — nothing to read, nothing to click that will not work
  const blk = xMarketBlocker(m);
  const pc = $("otcPostCard"); if (pc) pc.classList.toggle("offmarket", !!blk);   // its own class: the mode switcher re-shows gated cards after every render
  const pb = $("btnOtcPost"); if (pb) { pb.title = blk; if (blk) pb.disabled = true; else { pb.disabled = false; const ai = $("otcFAddr"); if (ai && ai.oninput) ai.oninput(); else otcBtn(); } }
  otcPxMarket(false);                                    // the price opens at this market's until the person sets one
  const netSel0 = $("otcNet"), tp0 = $("otcTokenPick");
  if (netSel0 && !netSel0.dataset.touched && [...netSel0.options].some((o) => o.value === m.net)) {
    if (netSel0.value !== m.net) { netSel0.value = m.net; netSel0.dispatchEvent(new Event("change", { bubbles: true })); }
    fillTokenPicker();                                 // the picker must already list the token before it can be selected
    if (tp0 && tp0.value !== m.token && [...tp0.options].some((o) => o.value === m.token)) {   // the form follows the market you are looking at
      tp0.value = m.token; tp0.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  const net = Object.assign({}, NETS[m.net] || {}, { coin: m.coin, label: m.label }), b = bookOf(xsel);
  $("mktPair").textContent = `NADO / ${net.coin}`;
  // with its unit, and a lone side named as such: a one-sided book has no mid (#226: the header read a bare "1492.54")
  $("mktPrice").textContent = b.mid ? fmtPrice(xpx(b.mid)) + " " + net.coin : "";   // no book price: the header says so in its chip, not a dash (#234)
  { const av = $("mktAv"); if (av && av.dataset.sym !== net.coin) { av.innerHTML = tokMark(net.coin); av.dataset.sym = net.coin; } }
  { const u = $("mktUsd"); if (u) u.textContent = b.mid && coinUsd(net.coin) ? "≈ " + usdFmt(xpx(b.mid) * coinUsd(net.coin)) : ""; }
  // ^ INVARIANT: the dollars beside a price are THAT price in dollars. They came from the last trade while the price came
  //   from the book, so 0.0006 ETH stood next to "$0.148" (2026-12-22)
  $("mktPrice").title = b.mid ? "1 NADO = " + sig3(xpx(b.mid)) + " " + net.coin + " · 1 " + net.coin + " = " + fmtPrice(b.mid) + " NADO"
    + (b.bb && b.ba ? "" : " · " + LT("xOneSide", "one side quoted")) : "";
  const st24 = xStats24(XKEY(xsel), b.mid);
  const chgEl = $("mktChg");
  // INVARIANT: a change needs trades. The book's middle moves when an order is placed or taken back, and that read as
  // "+547.64% 24h" on a market where nothing had changed hands (2026-12-22)
  const moved = !!st24 && !!b.mid && trades24(XKEY(xsel)) > 0;
  if (moved) {
    chgEl.textContent = (st24.pct >= 0 ? "+" : "") + st24.pct.toFixed(2) + "%  24h";
    chgEl.className = "chg " + (Math.abs(st24.pct) < 0.005 ? "flat" : st24.pct > 0 ? "up" : "dn");
  } else { chgEl.textContent = blk ? LT("xSoon", "coming soon") : b.bb && b.ba ? "" : b.bids.length || b.asks.length ? LT("xOneSide", "one side quoted") : LT("xNoOrders", "no open orders"); chgEl.className = "chg flat"; }
  chgEl.title = blk;
  const mine = otcOrders().filter((x) => mktKeyOf(x) === xsel && dapp.me && (x.maker === dapp.me || x.taker === dapp.me)).length;
  // a figure with nothing behind it is left out, not drawn as a dash (#258): a quiet market showed four of them
  setFigs([[LT("st24Vol", "24h volume"), vol24(XKEY(xsel)) > 0 ? usdOrNado(vol24(XKEY(xsel))) : ""], [LT("stSpread", "Spread"), b.bb && b.ba ? ((b.ba - b.bb) / b.ba * 100).toFixed(2) + "%" : ""],
           [LT("stOrders", "Open orders"), String(b.bids.length + b.asks.length)]].filter((r) => r[1]));
  // THE STATS ADD TO THE HEADER, NEVER REPEAT IT (#234): 24h volume, spread and open orders are the header's figures (setFigs)
  $("mktStats").innerHTML = [
    [LT("stBestBid", "Best bid"), b.ba ? fmtPrice(xpx(b.ba)) : ""],   // most coin offered for 1 NADO
    [LT("stBestAsk", "Best ask"), b.bb ? fmtPrice(xpx(b.bb)) : ""],   // the cheapest NADO on offer
    [LT("st24Hi", "24h high"), moved ? fmtShort(st24.hi) : ""],
    [LT("st24Lo", "24h low"), moved ? fmtShort(st24.lo) : ""],
    [LT("st24Swaps", "24h swaps"), String(trades24(XKEY(xsel)) || "")],
    // READ AS NADO / coin (d6e28d51 flipped the prices but not these): an order SELLING NADO (book.bids, OTC_ASK) is a
    // sell order on this market, one buying NADO (book.asks) a buy order — the same sides the depth view draws (xb)
    [LT("stBuyOrders", "Buy orders"), String(b.asks.length)],
    [LT("stSellOrders", "Sell orders"), String(b.bids.length)],
    [LT("yourOrders", "Your orders"), String(mine || "")],
  ].filter((r) => r[1]).map(([l, v]) => `<div class="stat"><div class="l">${esc(l)}</div><div class="v">${v}</div></div>`).join("");
  noMarket(false);   // a cross-chain market always has a book to show
  const cap = $("depthCap"); if (cap) cap.textContent = LT("depthBook", "Live order book — how much is offered at each price:");
  // …and how far back the record goes: a range button that reaches behind it draws what there is, and says so here
  const since = seriesStart(XKEY(xsel));
  const mc = $("mktCap"); if (mc) mc.textContent = LT("capBook", "Prices come from open orders on this book. Nothing is back-filled — a gap means nothing was offered.")
    + (since ? " " + LT("capFrom", "The price record starts {ago}.", { ago: fmtAgo(since) }) : "");
  // WHAT YOU NEED, said up front — the other chain's side is signed by that chain's wallet, and a page that
  // only reveals this at the lock step has already let someone post an order they cannot finish here
  const rq = $("xReq");
  if (rq) {
    rq.classList.remove("hidden");
    const ch = net.chain, has = ch === "eth" ? !!ethProv() : ch === "sol" ? solHas() : true;
    rq.className = "small mt " + (has || ch === "eth" ? "dim" : "reqnote");   // ETH needs nothing extra since #235   // a calm info box, not bold red (#232)
    const c = { c: esc(net.coin) };
    const need = ch === "eth"
      ? (has ? LT("reqEthOk", "Ethereum wallet connected — the {c} side is signed by it.", c)
             // #235: with no extension the swap's own key signs (ethLegPage) — never say an extension is required here
             : `<details class="more"><summary>${esc(LT("reqEthShort", "No wallet extension needed"))}</summary>` + LT("reqEthPage", "No wallet extension needed: this page makes a key for the swap, shows you its address to fund with {c} from any wallet or exchange, and signs the lock, claim and reclaim itself. With MetaMask or similar installed, that wallet signs instead.", c) + "</details>")
      : ch === "sol"
      ? (has ? LT("reqSolOk", "Solana wallet detected — the {c} side is signed by it.", c)
             : LT("reqSolNo", "<b>A Solana wallet extension (Phantom or similar) is required to trade {c} here.</b> None is detected in this browser.", c))
      : LT("reqBtc", "No extra wallet needed: this page builds and signs the Bitcoin side itself and shows you the address to fund.");
    // INVARIANT: written only when it changed — the 3-second refresh would close the details under the reader
    if (rq.dataset.sig !== need) { rq.dataset.sig = need; rq.innerHTML = need; }
  }
  renderChart(XKEY(xsel));
  renderXTrades("mktTrades", xsel, net.coin);
  const xb = { bids: b.asks.map((x) => ({ px: xpx(x.px), size: x.size * x.px })).sort((p, q) => q.px - p.px),   // buying NADO
                asks: b.bids.map((x) => ({ px: xpx(x.px), size: x.size * x.px })).sort((p, q) => p.px - q.px), mid: xpx(b.mid) };
  renderBookDepth(xb, "NADO", blk ? LT("depthSoonMain", "trading opens when the swap contract is live") : "");
  syncUrl(false);
}
// VOLUME ON A CROSS-CHAIN CHART (operator 2026-12-20: "add display of volume to the chart"): the book's price series has
// no volume, so its candles drew no bars. Every swap the contract holds SETTLED in this market is folded in as a point at
// its fill (fill height, ~6 s a block back from the cursor, as the trades table dates it): its price, its NADO as volume,
// a buy when the taker bought NADO (an ask taken). Only inside the drawn range — a trade older than the first point would
// stretch a 1H chart back to the day of the swap. INVARIANT: a trade's price goes through xpx like every other point.
// `all` = every swap ever settled here: what a market draws when its own samples never moved (renderChart).
function xFills(mkt, data, all = false) {
  if ((!data.length && !all) || !dapp.cursor) return data;
  const from = all ? 0 : data[0][0], now = Date.now();
  const pts = otcOrders().filter((od) => od.st === 3 && od.fillh && mktKeyOf(od) === mkt && od.kind !== OTC_INTRA && otcPrice(od) > 0)
    .map((od) => [now - Math.max(0, dapp.cursor - od.fillh) * 6000, xpx(otcPrice(od)), Number(od.namtRaw) / 1e10, od.kind === OTC_ASK])
    .filter((p) => p[0] >= from && p[0] <= now);
  return pts.length ? data.concat(pts).sort((a, b) => a[0] - b[0]) : data;
}
// the order book as cumulative depth — the classic book view, drawn from live open orders
function renderBookDepth(b, coin, emptyText = "") {
  const svg = $("mktDepth");
  if (!svg) return;
  if (!b.bids.length && !b.asks.length) {
    svg.innerHTML = `<text x="${DW / 2}" y="${DH / 2}" fill="var(--faint)" font-size="11" text-anchor="middle">${esc(emptyText || LT("depthNone", "no open orders — post one below"))}</text>`;
    svg.setAttribute("viewBox", `0 0 ${DW} ${DH}`); return;
  }
  const cum = (arr) => { let t = 0; return arr.map((x) => ({ px: x.px, t: (t += x.size) })); };
  const B = cum(b.bids), A = cum(b.asks);
  const pxs = B.concat(A).map((x) => x.px), maxT = Math.max(...B.concat(A).map((x) => x.t), 1e-12);
  const lo = Math.min(...pxs), hi = Math.max(...pxs);
  const mid = b.mid || (lo + hi) / 2;
  // one order, or several at one price, means hi === lo — without a floor the whole scale collapses to a
  // point and the chart renders empty, which reads as "no orders" when there certainly are some.
  const span = Math.max(hi - lo, mid * 0.05, 1e-9);
  const X = (px) => 8 + (px - (mid - span)) / (2 * span) * (DW - 16);
  const Y = (t) => 6 + (1 - t / maxT) * (DH - 20);
  // A depth chart is a STEP: the cumulative total rises at each price and HOLDS until the next one,
  // running outward from mid to the edge of the panel. Plotting only the data points meant a book with a
  // single order — whose price IS the mid — collapsed to a zero-width sliver and rendered blank, which
  // reads as "no orders" on a market that has one.
  const side = (arr, col, dir) => {
    if (!arr.length) return "";
    const edge = dir > 0 ? DW - 8 : 8;                 // bids run left of mid, asks run right
    const base = DH - 14;
    const pts = arr.map((x) => [X(x.px), Y(x.t)]);
    const last = pts[pts.length - 1];
    let line = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) line += ` L${pts[i][0].toFixed(1)} ${pts[i - 1][1].toFixed(1)} L${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)}`;
    line += ` L${edge.toFixed(1)} ${last[1].toFixed(1)}`;
    const area = `M${pts[0][0].toFixed(1)} ${base} L` + line.slice(1).replace(/^M/, "") + ` L${edge.toFixed(1)} ${base} Z`;
    return `<path d="${area}" fill="${col}" opacity="0.16"/>` +
           `<path d="${line}" fill="none" stroke="${col}" stroke-width="1.5" stroke-linejoin="round"/>`;
  };
  svg.setAttribute("viewBox", `0 0 ${DW} ${DH}`);
  svg.innerHTML = `<line x1="${X(mid).toFixed(1)}" y1="4" x2="${X(mid).toFixed(1)}" y2="${DH - 14}" stroke="var(--border)"/>` +
    side(B, "var(--accent2)", -1) + side(A, "var(--danger)", 1) +   // bids run LEFT of mid, asks RIGHT
    `<text x="${X(mid).toFixed(1)}" y="${DH - 2}" fill="var(--faint)" font-size="9" text-anchor="middle" font-family="ui-monospace,monospace">${fmtPrice(mid)}</text>` +
    `<text x="8" y="${DH - 2}" fill="var(--accent2)" font-size="9.5" font-family="ui-monospace,monospace">${esc(LT("depthBuying", "buying {c}", { c: coin }))} ←</text>` +
    `<text x="${DW - 8}" y="${DH - 2}" fill="var(--danger)" font-size="9.5" text-anchor="end" font-family="ui-monospace,monospace">→ ${esc(LT("depthSelling", "selling {c}", { c: coin }))}</text>`;
}

// ---- the NADO leg on L1 -------------------------------------------------------------------------------
// The site proxies the L1 API at its root, so the page can read the bound HTLC back: its terms (before
// anyone funds the other side) and, once claimed, the PREIMAGE — which is how a BID taker learns the
// secret the maker revealed by taking their NADO, whether or not the maker ever calls settle.
async function nadoHtlc(od) {
  if (!od.hid) return null;
  try { return (await (await fetch(base() + "/get_htlc?id=" + encodeURIComponent(od.hid), { cache: "no-store" })).json()).htlc || null; }
  catch (e) { return null; }
}
/** This viewer's own NADO lock that the order does not name yet: null = none, "sent" = on its way into a block, else its
 *  status on L1. The wallet hands back the lock's txid (onReturn) and the page keeps it with the order.
 *  INVARIANT: while this is not null the page never offers the lock again. Nothing on the order showed a lock in flight, so
 *  the button came back and a second press escrowed the same NADO twice (code review 2026-12-24). */
const nadoTo = (od) => od.kind === OTC_ASK ? od.taker : od.maker;   // who claims the NADO
const nadoFrom = (od) => od.kind === OTC_ASK ? od.maker : od.taker; // who locks it
/** The kept lock, if it is for the order as it stands: a released order can be filled again by somebody else. */
const keptLock = (od) => { const r = otcRec(od.o); return !od.hid && r.hid && r.hidFor === nadoTo(od) ? r : null; };
async function ownLock(od) {
  const r = keptLock(od);
  if (!r) return null;
  let doc;
  try { doc = (await (await fetch(base() + "/get_htlc?id=" + encodeURIComponent(r.hid), { cache: "no-store" })).json()).htlc; } catch (e) { return { status: "sent" }; }
  if (doc) return doc;
  if ((dapp.cursor || 0) <= Number(r.hidBy || 0)) return { status: "sent" };
  otcSaveRec(od.o, { hid: "" });                        // past the last block that could take it: that lock never happened
  return null;
}
const otcKeepLock = (o, txid, to) => { delete LOCK_ASKED[o]; otcSaveRec(o, { hid: txid, hidFor: to, hidAt: 0, hidBy: (dapp.cursor || 0) + 360 }); };   // 360 > TX_TARGET_MARGIN 300
/** A lock this account already made for the order whose txid never came back (the wallet tab was closed): found by the
 *  order's hashlock, in the mempool first (a lock lands exactly at its target block, up to half an hour away) and then on the
 *  chain. true = found and kept, false = there is none, null = could not be asked. */
async function findOwnLock(od) {
  const to = nadoTo(od), from = Math.max(0, Number(od.fillh || 0) || (dapp.cursor || 0) - 20000);
  const mine = (x) => x && x.recipient === "htlc_lock" && x.sender === dapp.me && x.data && x.data.claimant === to
    && String(x.data.hashlock).toLowerCase() === String(od.hsha).toLowerCase();
  try {
    for (const [path, name] of [["/transaction_pool", "transaction_pool"], ["/get_transactions_of_account?address=" + encodeURIComponent(dapp.me) + "&min_block=" + from, "transactions"]]) {
      const r = await fetch(base() + path, { cache: "no-store" });
      if (r.status === 404) continue;                   // an account with no transactions in the range
      if (!r.ok) return null;
      const t = Object.values((await r.json())[name] || {}).find(mine);
      if (t) { otcKeepLock(od.o, t.txid, to); if (t.max_block) otcSaveRec(od.o, { hidAt: Number(t.max_block) }); return true; }
    }
    return false;
  } catch (e) { return null; }
}
/** Has this swap's secret already been shown on a chain? Then a claim gives nothing away, and the only limit is the lock's own
 *  deadline. INVARIANT: the safety margin below protects a secret that is still private. Applied to a public one it told the
 *  side being paid "too late" while their money was still there to take (audit 2026-12-30). */
async function secretIsPublic(od) {
  if (od.limbs.some((x) => Number(x) > 0)) return true;
  const h = await nadoHtlc(od);
  return !!h && h.status === "claimed" && /^[0-9a-f]{64}$/.test(h.preimage || "");
}
/** The last second a claim is sent: `margin` before the deadline, or right up to it once the secret is public. */
const claimUntil = async (od, deadline, margin, open = 60) => deadline - ((await secretIsPublic(od)) ? open : margin);
const LOCK_ASKED = {};                                  // order -> when findOwnLock was last asked, Infinity once there is no more to learn
/** A lock made from another browser, or whose tab was closed, is found without anybody pressing anything, and a lock on its
 *  way is looked up in the mempool for the block that takes it. At most once a minute per order, until answered. */
async function lookForOwnLock(od) {
  if (Date.now() - (LOCK_ASKED[od.o] || 0) < 60000) return;
  LOCK_ASKED[od.o] = Date.now();
  const found = await findOwnLock(od), kept = keptLock(od);
  if (found !== null && (!kept || kept.hidAt)) LOCK_ASKED[od.o] = Infinity;
}
/** The swap secret from wherever it is known — checked against the order's hashlock before it is used. */
async function otcKnownSecret(od) {
  const cands = [otcRec(od.o).s];
  if (od.limbs.some((x) => Number(x) > 0)) cands.push(otcSecretFromLimbs(od.limbs));
  for (const c of cands) if (/^[0-9a-f]{64}$/.test(c || "") && (await sha256Hex(c)) === od.hsha) return c;
  const h = await nadoHtlc(od);
  if (h && h.status === "claimed" && /^[0-9a-f]{64}$/.test(h.preimage || "") && (await sha256Hex(h.preimage)) === od.hsha) return h.preimage;
  return null;
}
// How deep a coin must lie before anybody acts on it: a block or two at the tip can still be replaced, and a payment with it.
// INVARIANT (2026-12-31): "funded" means SETTLED. Read at the tip, a payment that is later undone had already bought the NADO
// lock or the secret. A coin that is there but not deep enough is "pending", and so is one whose depth could not be read.
const SETTLED = { btc: 2, eth: 12 };
/** Why a claim must wait, or "" when it may go. A secret still private is shown only against a settled coin; one that is
 *  already public gives nothing more away, so then the claim goes at once. */
async function claimTooEarly(od) {
  if (await secretIsPublic(od)) return "";
  const st = (await foreignLockState(od)).state;
  return st === "pending" ? LT("claimEarly", "This lock is still being confirmed. Claiming now would publish your secret too early. Try again in a few minutes.")
    : st === "error" ? LT("explDown2", "Explorer unreachable — try again.") : "";
}
/** The FOREIGN lock as data: {state: none|funded|pending|short|claimed|refunded|error, html} — read from the chain, never from the order. */
async function foreignLockState(od) {
  const ch = chainOf(od), net = netOf(od) || {};
  try {
    if (ch === "btc") {
      const b = btcInfo(od); if (!b) return { state: "error", html: "— " + esc(LT("flDeriving", "deriving the address")) };
      const need = Math.round(Number(od.wamt) * 1e8);
      const a = await (await fetch(`${explorerOf(od)}/api/address/${b.addr}`, { cache: "no-store" })).json();
      const coins = await (await fetch(`${explorerOf(od)}/api/address/${b.addr}/utxo`, { cache: "no-store" })).json();
      const held = coins.filter((u) => u.status && u.status.confirmed), conf = held.reduce((n, u) => n + u.value, 0), pend = Number(a.mempool_stats.funded_txo_sum || 0);
      const spent = Number(a.chain_stats.spent_txo_sum || 0) + Number(a.mempool_stats.spent_txo_sum || 0);
      // INVARIANT (2026-12-30): spent is not claimed. The payer's own reclaim spends it too; only the secret on Bitcoin says claimed.
      // And one coin pays the order: a claim spends a single coin, so two halves are "short", not "funded".
      const secret = spent > 0 ? await btcFoundSecret(od) : null, big = held.filter((u) => need > 0 && u.value >= need);
      const tip = big.length ? Number(await (await fetch(`${explorerOf(od)}/api/blocks/tip/height`, { cache: "no-store" })).text().catch(() => "")) || 0 : 0;
      const whole = big.some((u) => Number(u.status.block_height) > 0 && tip - Number(u.status.block_height) + 1 >= SETTLED.btc);
      if (whole) return { state: "funded", secret, html: `<span style="color:var(--accent2)">${esc(LT("btcConf", "CONFIRMED: {n} BTC locked", { n: conf / 1e8 }))}</span>` };
      if (secret) return { state: "claimed", secret, html: `<span style="color:var(--accent2)">${esc(LT("flSpent", "spent — claimed or reclaimed"))}</span>` };
      if (big.length) return { state: "pending", html: esc(settlingText(od)) };
      if (need > 0 && coins.some((u) => u.value >= need)) return { state: "pending", html: esc(LT("btcUnconf", "UNCONFIRMED: {n} BTC in the mempool — wait for confirmations", { n: pend / 1e8 })) };
      if (conf > 0) return { state: "short", html: `<span style="color:var(--danger)">${esc(LT("btcUnder", "UNDERFUNDED: only {n} of the agreed {a} BTC", { n: conf / 1e8, a: od.wamt }))}</span>` };
      if (spent > 0) return { state: "refunded", html: esc(LT("flSpent", "spent — claimed or reclaimed")) };
      return { state: "none", html: pend > 0 ? esc(LT("btcUnconf", "UNCONFIRMED: {n} BTC in the mempool — wait for confirmations", { n: pend / 1e8 })) : "— " + esc(LT("flNothingYet", "nothing sent yet")) };
    }
    if (ch === "sol") {
      const t = await solTerms(od);
      const info = await t.S.solLockInfo(t.rpc, t.program, t.address);
      if (!info) { const sec = await t.S.solFoundSecret(t.rpc, t.address, od.hsha); return sec ? { state: "claimed", html: `<span style="color:var(--accent2)">${esc(LT("flClaimed", "claimed"))}</span>` } : { state: "none", html: "— " + esc(LT("flNoLock", "nothing locked yet")) }; }
      const bad = [];
      if (info.owner !== t.program) bad.push(LT("badOwner", "not owned by the swap program"));
      if (info.hashlock !== od.hsha) bad.push(LT("badHash", "hashlock differs"));
      if (info.claimant !== t.claimant) bad.push(LT("badClaimant", "claimant is not the counterparty"));
      if (info.amount < t.lamports) bad.push(LT("badAmt", "amount short"));
      if ((info.mint || "") !== t.mint) bad.push(t.mint ? LT("badTok", "not this token") : LT("badNotSol", "a token lock, not SOL"));
      return bad.length ? { state: "short", html: `<span style="color:var(--danger)">${esc(LT("flMismatch", "DOES NOT MATCH: {m}", { m: bad.join("; ") }))}</span>` }
        : { state: "funded", html: `<span style="color:var(--accent2)">${esc(LT("flVerified", "verified: {a} locked until {d}", { a: od.wamt + " " + coinOf(od), d: utcMinute(t.deadline) }))}</span>` };
    }
    if (ch === "eth") {
      const token = tokAddrOf(od), htlc = token ? (net.erc20 || "") : ethHtlcFor(od);
      if (!htlc || !net.rpc) return { state: "none", html: "" };
      const sells = od.kind === OTC_ASK;
      const senderAddr = sells ? ethAddrOf(od.tadr) : ethAddrOf(od.wadr), claimAddr = sells ? ethAddrOf(od.wadr) : ethAddrOf(od.tadr);
      if (!senderAddr || !claimAddr) return { state: "none", html: "— " + esc(LT("flNoAddrs", "addresses not both published yet")) };
      const dec = token ? (await ethTokenMeta(token, net.rpc) || {}).decimals : 18;
      const amtWei = toUnitsDec(od.wamt, dec == null ? 18 : dec), dl = ethDeadline(od);
      const key = token ? htlcErc20Abi.lockKey(token, od.hsha, claimAddr, senderAddr, dl, amtWei) : htlcAbi.lockKey(od.hsha, claimAddr, senderAddr, dl, amtWei);
      const heldAt = async (block) => {
        const r = await (await fetch(net.rpc, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: htlc, data: (token ? htlcErc20Abi : htlcAbi).locks(key) }, block] }) })).json();
        if (!r.result) throw new Error((r.error && r.error.message) || "no answer");   // no answer is not "nothing locked"
        const words = String(r.result).replace(/^0x/, "").match(/.{64}/g) || [];
        return words.length ? BigInt("0x" + words[token ? 3 : 2]) : 0n;
      };
      const held = await heldAt("latest");
      if (held >= amtWei && amtWei > 0n) {
        let deep = 0n;
        try { const tip = await ethBlockNumber(net.rpc); if (tip > SETTLED.eth) deep = await heldAt("0x" + (tip - SETTLED.eth).toString(16)); } catch (e) {}
        if (deep < amtWei) return { state: "pending", html: esc(settlingText(od)) };
      }
      if (held >= amtWei && amtWei > 0n) return { state: "funded", html: `<span style="color:var(--accent2)">${esc(LT("flVerifiedEth", "verified: {a} locked under this order's exact terms until {d}", { a: od.wamt + " " + coinOf(od), d: utcMinute(dl) }))}</span>` };
      if (held > 0n) return { state: "short", html: `<span style="color:var(--danger)">${esc(LT("flUnderEth", "UNDERFUNDED: holds less than the agreed amount — do not lock your side"))}</span>` };
      const sec = await ethRevealed(od, net.rpc, htlc, key, token);
      return sec ? { state: "claimed", html: `<span style="color:var(--accent2)">${esc(LT("flClaimed", "claimed"))}</span>`, secret: sec } : { state: "none", html: "— " + esc(LT("flNoLockTerms", "nothing locked under these terms yet")) };
    }
    return { state: "none", html: "" };
  } catch (e) { return { state: "error", html: "— " + esc(LT("flErr", "could not read the lock: {m}", { m: String(e.message || e).slice(0, 80) })) }; }
}
/** The preimage the contract recorded when the lock under this key was claimed — one eth_call, served by any RPC. */
async function ethRevealed(od, rpc, htlc, key, token) {
  try {
    const r = await (await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: htlc, data: (token ? htlcErc20Abi : htlcAbi).revealed(key) }, "latest"] }) })).json();
    const s = String(r.result || "").replace(/^0x/, "").slice(-64);
    if (/^[0-9a-f]{64}$/.test(s) && /[1-9a-f]/.test(s) && (await sha256Hex(s)) === od.hsha) return s;
  } catch (e) {}
  return null;
}
/** Claimed(key, s) logs over a plain RPC (no wallet needed) — the secret, if the lock under this order was claimed. */
async function ethFoundSecretRpc(od, rpc, htlc) {
  // Public RPCs cap eth_getLogs at ~100 blocks, so walk back from the tip in chunks — a swap's whole
  // window is a few thousand blocks, and the scan stops at the first match.
  try {
    const { keccak_256 } = await import("./vendor/noble-sha3.js");
    const topic = "0x" + Array.from(keccak_256(new TextEncoder().encode("Claimed(bytes32,bytes32)")), (x) => x.toString(16).padStart(2, "0")).join("");
    const tip = Number(await ethBlockNumber(rpc)), CH = 100, MAX = 2500;
    for (let hi = tip; hi > tip - MAX; hi -= CH) {
      const lo = Math.max(0, hi - CH + 1);
      const r = await (await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ address: htlc, fromBlock: "0x" + lo.toString(16), toBlock: "0x" + hi.toString(16), topics: [topic] }] }) })).json();
      if (r.error) break;
      for (const lg of r.result || []) { const s = (lg.data || "").slice(-64); if (/^[0-9a-f]{64}$/.test(s) && (await sha256Hex(s)) === od.hsha) return s; }
    }
  } catch (e) {}
  return null;
}
async function ethBlockNumber(rpc) {
  const r = await (await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) })).json();
  return parseInt(r.result || "0x0", 16);
}
/** Fill #fchk<o> with the foreign lock's verdict. */
async function foreignLockCheck(od) {
  const el = $("fchk" + od.o); if (!el) return;
  const r = await foreignLockState(od); el.innerHTML = r.html;
}
// the node reports an L1 lock's status as an English word; say the ones we know in the page's language
const htlcStatus = (st) => ({ open: LT("stOpen", "open"), claimed: LT("flClaimed", "claimed"), refunded: LT("stRefunded", "refunded") })[st] || st;
/** Fill #hchk<o> with a verdict on the bound L1 lock: amount, hashlock, claimant, expiry, status. */
const HEX64 = /^[0-9a-f]{64}$/;
const nadoClaimantOf = (od) => (od.kind === OTC_ASK ? od.taker : od.maker);
/** Another order of the SAME maker under the same secret. Made by the maker alone (nobody else can post as them), and one
 *  lock would then stand for two orders, so nobody takes, locks or pays on such an order. */
const hashReused = (od) => HEX64.test(od.hsha || "") && otcOrders().some((x) => x.o !== od.o && x.st !== 5 && x.maker === od.maker && x.hsha === od.hsha);
/** Why the NADO lock `h` is not the one order `od` agreed on; empty = it is.
 *  INVARIANT (2026-12-30): "the order names a lock and it is open" says nothing. The counterparty writes that name, and the
 *  contract cannot read L1. Every place that shows, pays, claims or calls a swap finished goes through THIS list.
 *  The hashes are compared exactly, never lowercased: L1 compares a claim with lowercase, so another spelling never opens. */
const LOCK_SLACK = 60;   // blocks a lock may end before its order: the locker's tip may be a little behind ours
function nadoLockFaults(od, h) {
  const bad = [];
  if (BigInt(h.amount || 0) < od.namtRaw) bad.push(LT("hBadAmt", "amount {a} < {b}", { a: rawToNado(String(h.amount || 0)), b: rawToNado(od.namtRaw.toString()) }));
  if (!HEX64.test(od.hsha || "") || String(h.hashlock || "") !== od.hsha) bad.push(LT("hBadHash", "locked under a different secret"));
  if (String(h.claimant || "") !== String(nadoClaimantOf(od))) bad.push(LT("hBadClaimant", "not claimable by the counterparty"));
  if (h.status !== "claimed" && Number(h.expiry || 0) + LOCK_SLACK < od.expn) bad.push(LT("hBadExp", "unlocks {t} before this order expires", { t: blocksToTime(Math.max(0, od.expn - Number(h.expiry || 0))) }));
  if (od.hid && otcOrders().some((x) => x.o !== od.o && x.hid === od.hid && nadoClaimantOf(x) === nadoClaimantOf(od))) bad.push(LT("hReused", "already used by another order"));
  return bad;
}
/** Read the NADO lock again, now, before a coin or a secret leaves. True = go on; otherwise the person has been told why.
 *  INVARIANT: every action that pays the other side's chain, or is the FIRST to publish the secret, awaits this. The row's
 *  own picture can be minutes old, and an unreadable lock is a reason to stop, never to go on. */
async function nadoLockReady(od, paying) {
  if (hashReused(od)) { alertBar(LT("hashTwice", "This order shares its secret with another order of the same person, so it is not safe to use. Your coins stay with you.")); return false; }
  const h = await nadoHtlc(od), left = h ? Number(h.expiry || 0) - (dapp.cursor || 0) : 0;
  if (!h) { alertBar(LT("lockUnread", "The NADO lock could not be read right now. Nothing was sent. Try again in a minute.")); return false; }
  const bad = nadoLockFaults(od, h);
  if (h.status !== "open") bad.push(LT("hAlready", "already {s}", { s: htlcStatus(h.status) }));
  if (bad.length) { alertBar(LT("lockBad", "The NADO lock on this order is not the one agreed: {m}. Nothing was sent.", { m: bad.join("; ") })); return false; }
  if (paying ? !otcTimely(true, Number(od.expf), left, Date.now() / 1000) : left < 60) {
    alertBar(LT("lockLate", "Too little time is left on the NADO lock to finish this safely. Nothing was sent.")); return false; }
  return true;
}
async function nadoHtlcCheck(od) {
  const el = $("hchk" + od.o); if (!el) return;
  const h = await nadoHtlc(od);
  if (!h) { el.textContent = "— " + LT("hNotFound", "not found on L1 yet"); return; }
  const bad = nadoLockFaults(od, h);
  if (h.status !== "open") bad.push(LT("hAlready", "already {s}", { s: htlcStatus(h.status) }));
  el.innerHTML = bad.length
    ? `<span style="color:var(--danger)">${esc(LT("hMismatch", "DOES NOT MATCH: {m} — do not fund your side", { m: bad.join("; ") }))}</span>`
    : `<span style="color:var(--accent2)">${esc(LT("hVerified", "verified: {n} NADO, this hashlock, claimable by the counterparty for ≈ {t}", { n: rawToNado(String(h.amount)), t: blocksToTime(Math.max(0, Number(h.expiry) - (dapp.cursor || 0))) }))}</span>`;
}

// ---- the swap engine ---------------------------------------------------------------------------------
// A swap is two locks and two claims. The page reads BOTH chains for every swap you are part of, shows
// exactly one next step (or "waiting for the other side"), and performs the claims and the settle itself
// the moment they become possible — a claim can only pay you, so there is nothing to decide. The two
// LOCKS stay yours to confirm: they are the only moments money leaves you.
const SWAP = {};                                      // o -> { nado, foreign, secret, at }
const AUTO_LS = "nado_otc_auto";
const autoLog = () => { try { return JSON.parse(localStorage.getItem(AUTO_LS) || "{}"); } catch (e) { return {}; } };
const autoMark = (k) => { const m = autoLog(); m[k] = Date.now(); try { localStorage.setItem(AUTO_LS, JSON.stringify(m)); } catch (e) {} };
const autoRecently = (k, ms) => (Date.now() - (autoLog()[k] || 0)) < ms;
// settle() writes the secret's limbs on NADO, so it may only REPEAT a reveal, never be the first one: until a lock has
// been claimed (the NADO HTLC or the foreign one), the secret is the maker's only protection. A filled order with no
// NADO lock bound probes as nado "none", and "anything but open" once read that as done — a BID maker's page would
// have published s at the fill, before the taker locked anything (walk of 2026-12-15; no live order was hit).
const secretPublic = (S) => !!S && (S.nado === "claimed" || S.foreign === "claimed" || !!S.secretOut);
/** Is there anything to ask the two chains about this swap now? Only a swap that is running has locks (st 2 filled, 3 settled);
 *  a posted, cancelled or refunded order has none, and a finished one says nothing new. */
function swapDue(od) {
  if (od.st < 2 || od.st > 4 || (od.st === 4 && !od.taker)) return false;
  const S = SWAP[od.o];
  return !S || (!S.busy && Date.now() - S.at > 8000 && !(od.st >= 3 && swapPlan(od, S).done));
}
const swapSays = (S) => S ? [S.nado, S.foreign, S.foreignHtml || "", !!S.secret, S.own || ""].join("|") : "";
let _swapDraw = null;
/** Ask, and redraw ONCE for however many answers arrive together, and only when one of them changed. Every order of the
 *  viewer, closed ones too, was asked again after 8 s and redrew the whole page on each answer: a wallet with 201 orders
 *  spent longer redrawing than those 8 s, so the page never stopped and the tab froze (2026-12-23). */
async function swapRefresh(od) {
  const was = swapSays(SWAP[od.o]);
  if (swapSays(await probeSwap(od)) === was || _swapDraw) return;
  _swapDraw = setTimeout(() => { _swapDraw = null; render(); }, 250);
}
async function probeSwap(od) {
  const cur = SWAP[od.o];
  if (cur && (Date.now() - cur.at < 8000 || (cur.busy && Date.now() - cur.at < 60000))) return cur;
  const st = { nado: "none", foreign: "error", secret: null, at: Date.now(), busy: true };   // "none" is an answer from the chain; unread is not
  SWAP[od.o] = Object.assign({}, st, cur || {}, { at: st.at, busy: true });   // the last answer stands while the next is on its way, never "none"
  try {
    if (od.hid) { const h = await nadoHtlc(od); st.nado = h ? h.status : "none"; st.nadoDoc = h; }
    else {
      if (Number(od.st) === 2 && nadoFrom(od) === dapp.me) await lookForOwnLock(od);
      const h = await ownLock(od); st.own = h ? h.status : ""; if (h && h.status !== "sent") { st.nado = h.status; st.nadoDoc = h; } }
    // INVARIANT (2026-12-30): an open lock counts only when it is the agreed one. The page trusted the word "open" alone and
    // offered to pay for a lock that was short or payable to somebody else. "bad" is a lock the plan never builds on.
    if (st.nadoDoc && (st.nado === "open" || st.nado === "claimed")) {
      st.nadoBad = nadoLockFaults(od, st.nadoDoc);
      if (st.nadoBad.length) st.nado = "bad";
    }
    st.secret = await otcKnownSecret(od);
    if (od.st >= 2) { const f = await foreignLockState(od); st.foreign = f.state; st.foreignHtml = f.html; st.fsecret = f.secret || null; if (!st.secret && f.secret) st.secret = f.secret; }
    st.secretOut = !!st.fsecret || st.foreign === "claimed";
    if (!st.secret && (st.foreign === "claimed" || od.st === 3)) {   // the reveal happened on the foreign chain
      const ch = chainOf(od);
      st.secret = ch === "btc" ? await btcFoundSecret(od) : ch === "eth" ? st.fsecret || null : ch === "sol" ? await solFoundSecret(od) : null;
    }
  } catch (e) {}
  st.busy = false; st.at = Date.now();
  SWAP[od.o] = st;
  return st;
}
/** A deadline as text. An order can carry any number there, and a date out of range must never stop the page from drawing. */
/** Which block takes a lock that was sent, and about when: half an hour of silence read as a lost payment (report 2026-12-30). */
function lockOnItsWay(od, nado) {
  const at = Number(otcRec(od.o).hidAt || 0), left = at - (dapp.cursor || 0);
  if (!at || left <= 0) return LT("pLockSent", "Your {a} lock is on its way into a block", { a: nado });
  return LT("pLockSentAt", "Your {a} lock is on its way: it lands in block {b}, in about {m} min", { a: nado, b: at, m: Math.max(1, Math.round(left * 6 / 60)) });
}
const utcMinute = (sec) => { const d = new Date(Number(sec || 0) * 1000); return isNaN(d) ? "—" : d.toISOString().slice(0, 16).replace("T", " ") + "Z"; };
const SETTLE_MIN = { btc: 20, eth: 3, sol: 1 };          // about how long that takes, said on the row
const settlingText = (od) => LT("pSettling", "{a} is on its way. The network is still confirming it, usually about {t} min.", { a: od.wamt + " " + coinOf(od), t: SETTLE_MIN[chainOf(od)] || 3 });
/** The one thing to do now for this swap, from the viewer's seat. */
function swapPlan(od, S) {
  const me = dapp.me, isMaker = od.maker === me, isTaker = od.taker === me, sells = od.kind === OTC_ASK;
  const coin = coinOf(od), nado = rawToNado(od.namtRaw.toString()) + " NADO", fam = `${od.wamt} ${coin}`;
  const expired = otcLeft(od) <= 0, fexp = Number(od.expf) && Date.now() / 1000 >= Number(od.expf);
  const ch = chainOf(od), fundAct = ch === "btc" ? "btcsend" : ch === "eth" ? "ethfund" : "solfund";
  // INVARIANT (2026-12-31): a Bitcoin claim asks where the coins go, so a person starts it. Started by the page, its open question
  // held up every other swap's claim until somebody answered.
  const selfClaims = ch !== "btc", collectBy = (secs) => ch === "btc" ? { note: LT("pCollectBy", "Your {a} is waiting for you. Collect it by {d}.", { a: fam, d: utcMinute(Number(od.expf) - secs) }) } : {};
  const claimF = ch === "btc" ? "btcclaim" : ch === "eth" ? "ethclaim" : "solclaim";
  const refundF = ch === "btc" ? "btcrefund" : ch === "eth" ? "ethrefund" : "solrefund";
  const owesNado = sells ? isMaker : isTaker, owesF = !owesNado;
  const P = (o) => Object.assign({ step: 0 }, o);
  // the lock is sent, then recorded on the order by itself, and only an order with neither is offered it (see ownLock)
  const lockNado = (step) => S.own === "sent" ? P({ wait: lockOnItsWay(od, nado), step })
    : S.own ? (Date.now() - Number(otcRec(od.o).bindAt || 0) < 600000 ? P({ wait: LT("callBind", "Recording the NADO lock…"), step })
      : P({ act: "nadobind", label: LT("pRecordLock", "Record your lock"), auto: true, step }))
    : P({ act: "nadolock", label: LT("pLock", "Lock {a}", { a: nado }), step });
  if (od.st === 5) return P({ done: LT("pCancelled", "Cancelled"), step: 6 });
  // INVARIANT (2026-12-30): "refunded" on the order closes the ORDER; anyone may do that, and it moves neither lock. Each side's
  // own coin is asked for below first, and only a viewer with nothing left in either lock reads "Refunded".
  if (od.st === 4 && !od.taker) return P({ done: LT("pRefunded", "Refunded"), step: 6 });
  if (od.st === 1) {
    if (expired) return isMaker ? P({ act: "cancel", label: LT("pCloseExpired", "Close this expired order"), step: 1 }) : P({ done: LT("pExpired", "Expired"), step: 1 });
    if (od.taken > 0n && otcRem(od) <= 0n) return P({ wait: LT("pAllTaken", "Every part is taken — each runs as its own swap"), step: 1 });
    return isMaker ? P({ wait: LT("pWaitTaker", "Waiting for someone to take it"), step: 1 }) : P({ act: "fillask", label: LT("pTake", "Take this order"), step: 1 });
  }
  // S.nado is "bad" for a lock that is not the one agreed (nadoLockFaults): never open, never claimed, never complete
  const doc = S.nadoDoc, faultText = { m: (S.nadoBad || []).join("; ") }, lockHint = S.nado !== "bad" || !faultText.m ? ""
    : owesNado ? LT("pLockBadYours", "Your NADO lock is not the one agreed: {m}. You can take it back when it ends.", faultText)
      : LT("pLockBad", "Their NADO lock is not the one agreed: {m}. Your coins stay with you.", faultText);
  const nadoOpen = S.nado === "open", nadoClaimed = S.nado === "claimed", fFunded = S.foreign === "funded", fClaimed = S.foreign === "claimed";
  // finished?
  if ((owesNado && fClaimed) || (owesF && nadoClaimed) || (od.st === 3 && !owesNado && nadoClaimed)) return P({ done: LT("pComplete", "Swap complete"), step: 6 });
  // INVARIANT (2026-12-30): whoever gave the NADO is done only when THEIR coin has been collected on its own chain. "Settled" and a
  // public secret say the buyer has the NADO, nothing more: read as "complete", that hid the claim button from a seller whose ETH was
  // still locked and would have gone back to the buyer at the deadline. The NADO deadline does not matter here, only the coin's own.
  if (owesNado && (od.st === 3 || (nadoClaimed && S.secret))) {
    const by = utcMinute(od.expf);
    if (!S.at || S.foreign === "error" || (S.foreign !== "none" && S.foreign !== "refunded" && !S.secret)) return P({ wait: LT("pChecking", "Checking your {a}…", { a: fam }), step: 5 });
    if (S.foreign === "none" || S.foreign === "refunded") return P({ done: LT("pNotHeld", "{a} is no longer in the swap", { a: fam }), step: 5 });
    if (fexp) return P({ done: LT("pClaimLate", "The time to collect {a} ended on {d}", { a: fam, d: by }), step: 5 });
    return P({ act: claimF, label: LT("pClaim", "Claim {a}", { a: fam }), auto: selfClaims, step: 5,
      note: ch === "btc" ? LT("pCollectBy", "Your {a} is waiting for you. Collect it by {d}.", { a: fam, d: by })
        : LT("pCollectFee", "Your {a} is waiting for you. Collect it by {d}. The network fee is small and paid in {g}, so keep a little {g} in your wallet.", { a: fam, d: by, g: ch === "eth" ? "ETH" : "SOL" }) });
  }
  // deadlines: reclaim what is yours
  // the buyer of NADO collects while the lock is open, whatever the order or the other chain's clock says: with the secret out,
  // waiting only gives the NADO back to the seller (2026-12-30: a buyer who came back late was told "Expired")
  const collectable = doc ? doc.status === "open" && doc.hashlock === od.hsha && doc.claimant === me && (dapp.cursor || 0) < Number(doc.expiry || 0) : nadoOpen && !expired;
  if (sells && isTaker && S.secret && collectable) return P({ act: "nadoclaim", label: LT("pClaim", "Claim {a}", { a: nado }), auto: true, step: 5 });
  if (owesNado && (doc ? doc.status === "open" && (dapp.cursor || 0) >= Number(doc.expiry || 0) : expired && nadoOpen)) return P({ act: "nadorefund", label: LT("pReclaimYour", "Reclaim your {a}", { a: nado }), step: 5 });
  if (owesF && fexp && (fFunded || S.foreign === "pending" || (ch === "btc" && S.foreign === "short"))) return P({ act: refundF, label: LT("pReclaimYour", "Reclaim your {a}", { a: fam }), step: 5 });
  if (od.st === 4) {
    if (!S.at || S.foreign === "error") return P({ wait: LT("pChecking", "Checking your {a}…", { a: owesNado ? nado : fam }), step: 5 });
    if (!(owesNado ? doc && doc.status === "open" : fFunded || S.foreign === "short" || S.foreign === "pending")) return P({ done: LT("pRefunded", "Refunded"), step: 6 });
  }
  if (expired || fexp) return P({ hint: lockHint, wait: LT("pExpiredEach", "Expired — each side reclaims its own lock"), step: 5 });
  // #236: a part has no hashlock until the maker's page arms it, so nobody locks anything against it before that
  if (od.parent && !otcArmed(od)) {
    const left = Number(od.fillh || 0) + 600 - (dapp.cursor || 0);
    if (isMaker && od.fillh && left <= 0) return P({ act: "release", label: LT("pReleasePart", "Return this part to your order"), step: 2 });
    if (isMaker) return otcPartFair(od, otcOrders().find((x) => x.o === od.parent))
      ? P({ wait: LT("pArming", "Accepting this part — your page gives it a secret of its own"), step: 2 })
      : P({ wait: LT("pPartLow", "This part's {c} amount is under your price, so it stays unaccepted and returns to your order in ~{t}", { c: coin, t: blocksToTime(Math.max(0, left)) }), step: 2 });
    return P({ wait: LT("pWaitArm", "Waiting for the maker's page to accept this part and give it a secret of its own"), step: 2 });
  }
  // a fill costs nothing: if the taker never bound the NADO leg within the fill window, the maker may
  // release it (contract: release): a sell order goes back to open, a buy order closes. Before that, say how long is left.
  if (isMaker && !od.hid) {
    const fillh = Number(od.fillh || 0), left = fillh ? fillh + 600 - (dapp.cursor || 0) : 600;
    const takerOwesNado = !sells;
    // INVARIANT (2026-12-30): an order goes back on the book under the SAME secret, so it is released only while no lock of
    // either side exists under it. A buyer whose coin is already locked waits for its deadline instead.
    if (fillh && left <= 0 && S.at && S.foreign === "none" && !S.own) return P({ act: "release", label: LT("pRelease", "Release this order — the taker never locked"), step: 2 });
    if (takerOwesNado && fillh && left <= 0 && fFunded) return P({ wait: LT("pTakerLate", "The other side has not locked in time. Your {a} is yours to reclaim from {d}.", { a: fam, d: utcMinute(od.expf) }), step: 3 });
    if (takerOwesNado && fFunded && !nadoOpen) return P({ wait: LT("pWaitTakerLockLeft", "Waiting for the taker to lock {a} (they have ~{t} left, then you can release)", { a: nado, t: blocksToTime(Math.max(0, left)) }), step: 3 });
  }
  const confirming = P({ wait: S.foreign === "pending" ? settlingText(od) : "", step: sells ? 3 : 2 });   // both sides read the same
  // the secret-holder (the maker) funds FIRST: ASK = maker's NADO, BID = maker's foreign coin
  if (sells) {
    if (isMaker) {
      if (!od.hid) return lockNado(2);
      if (S.foreign === "pending") return confirming;
      if (!fFunded) return P({ wait: LT("pWaitTakerLock", "Waiting for the taker to lock {a}", { a: fam }), step: 3, hint: S.foreign === "short" ? LT("hShortNoClaim", "their lock is short — do not claim") : "" });
      if (S.secret) return P(Object.assign({ act: claimF, label: LT("pClaim", "Claim {a}", { a: fam }), auto: selfClaims, step: 4 }, collectBy(4500)));
      return P({ wait: LT("pNoSecret", "Your swap secret is not in this browser — restore it from your backup"), step: 4 });
    }
    if (isTaker) {
      if (!od.hid || !nadoOpen) return P({ wait: LT("pWaitMakerLock", "Waiting for the maker to lock {a}", { a: nado }), step: 2, hint: lockHint });
      if (S.foreign === "pending") return confirming;
      if (!fFunded && !fClaimed) return P({ act: fundAct, label: LT("pLock", "Lock {a}", { a: fam }), step: 3, hint: S.foreign === "short" ? LT("hShortYours", "your lock is short of the agreed amount") : "" });
      if (!S.secret) return P({ wait: LT("pWaitOther", "Waiting for the other side to collect their {c}. Then your {a} comes to you by itself — keep this page open.", { c: coin, a: nado }), step: 4 });
      return P({ act: "nadoclaim", label: LT("pClaim", "Claim {a}", { a: nado }), auto: true, step: 5 });
    }
  } else {
    if (isMaker) {
      if (S.foreign === "pending") return confirming;
      if (!fFunded && !fClaimed) return P({ act: fundAct, label: LT("pLock", "Lock {a}", { a: fam }), step: 2 });
      if (!od.hid || !nadoOpen) return P({ wait: LT("pWaitTakerLock", "Waiting for the taker to lock {a}", { a: nado }), step: 3, hint: lockHint });
      if (S.secret) return P({ act: "nadoclaim", label: LT("pClaim", "Claim {a}", { a: nado }), auto: true, step: 4 });
      return P({ wait: LT("pNoSecret", "Your swap secret is not in this browser — restore it from your backup"), step: 4 });
    }
    if (isTaker) {
      if (S.foreign === "pending") return confirming;
      if (!fFunded) return P({ wait: LT("pWaitMakerLock", "Waiting for the maker to lock {a}", { a: fam }), step: 2, hint: S.foreign === "short" ? LT("hShortNoLock", "their lock is short — do not lock yours") : "" });
      if (!od.hid) return Object.assign(lockNado(3), ch === "btc" ? {} : { note: LT("pFeeAhead", "To collect your {a} at the end, keep a little {g} in your wallet for the network fee.", { a: fam, g: ch === "eth" ? "ETH" : "SOL" }) });
      if (!S.secret) return P({ wait: LT("pWaitOther", "Waiting for the other side to collect their {c}. Then your {a} comes to you by itself — keep this page open.", { c: "NADO", a: fam }), step: 4 });
      return P(Object.assign({ act: claimF, label: LT("pClaim", "Claim {a}", { a: fam }), auto: selfClaims, step: 5 }, collectBy(60)));
    }
  }
  return P({ wait: "…", step: 0 });
}
const STEPS = (od) => [LT("sPosted", "Posted"), LT("sTaken", "Taken"), LT("sLocked", "{c} locked", { c: od.kind === OTC_ASK ? "NADO" : coinOf(od) }),
  LT("sLocked", "{c} locked", { c: od.kind === OTC_ASK ? coinOf(od) : "NADO" }), LT("sClaimed", "Claimed"), LT("sDone", "Done")];
function stepperHtml(od, plan) {
  const names = STEPS(od), cur = Math.max(1, Math.min(6, plan.step || 1));
  return `<div class="steps">${names.map((n, i) => `<span class="stp${i + 1 < cur ? " done" : i + 1 === cur ? " cur" : ""}"${i + 1 === cur ? ' aria-current="step"' : ""}>${i + 1 < cur ? "✓ " : i + 1 === cur ? "▸ " : ""}${esc(n)}</span>`).join("")}</div>`;
}
// #236: the maker's page ARMS a part taken from their order — a fresh secret of its own, stored under the part's id before
// the call goes out (the BTC / page key of the order rides along: the part pays and is paid at the order's addresses).
// Only a part whose stated foreign amount holds the order's price is armed; any other is left unarmed, so nobody can
// lock against it, and it returns to its order after the fill window (release).
async function otcArm(od) {
  if (!otcPartFair(od, otcOrders().find((x) => x.o === od.parent))) return false;
  if (autoRecently("arm:" + od.o, 180000)) return true;
  autoMark("arm:" + od.o);
  if (!otcRec(od.o).s) {
    const pr = otcRec(od.parent);
    const sHex = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0")).join("");
    otcSaveRec(od.o, Object.assign({ s: sHex }, pr.k ? { k: pr.k } : {}, pr.pub ? { pub: pr.pub } : {}));
  }
  const sHex = otcRec(od.o).s;
  dapp.call("arm", [od.o, await sha256Hex(sHex), ...otcVmParts(sHex)], null,
            LT("callArm", "Giving part #{o} a secret of its own…", { o: od.o }), { otc: od.o }, { cid: OTC_CID });
  return true;
}
let _autoBusy = false;
async function swapAutopilot() {
  // claims and settles fire themselves — once, retried after two minutes, only while the tab is visible
  if (_autoBusy || !dapp.me || document.visibilityState !== "visible") return;
  _autoBusy = true;
  try {
    for (const od of otcOrders())                       // a part taken from one of my orders: accept it (#236)
      if (od.parent && od.maker === dapp.me && od.st === 2 && !otcArmed(od) && otcLeft(od) > 0) await otcArm(od);
    for (const od of otcOrders()) {
      if (od.kind === OTC_INTRA || !(od.maker === dapp.me || od.taker === dapp.me) || od.st < 2 || od.st > 4 || (od.st === 4 && !od.taker)) continue;
      if (od.st === 4 && SWAP[od.o] && swapPlan(od, SWAP[od.o]).done) continue;
      const S = await probeSwap(od);
      const plan = swapPlan(od, S);
      if (plan.auto && plan.act && !autoRecently(plan.act + ":" + od.o, 120000)) {
        autoMark(plan.act + ":" + od.o);
        alertBar(LT("autoSigning", "{l} — signing…", { l: plan.label }));
        try { await otcAction(plan.act, od.o, null); } catch (e) {}
      }
      // settle is bookkeeping (publishes the secret on NADO, returns tips): value-free, so a wallet with
      // auto-sign on signs it silently; either party may send it
      if (od.st === 2 && S.secret && secretPublic(S) && !autoRecently("settle:" + od.o, 180000)) {   // never the first reveal (secretPublic)
        autoMark("settle:" + od.o);
        dapp.call("settle", [od.o, ...otcLimbs(S.secret)], null, LT("callSettle", "Settling #{o}…", { o: od.o }), { otc: od.o }, { cid: OTC_CID });
      }
    }
  } finally { _autoBusy = false; }
}

// ---- rendering ----------------------------------------------------------------------------------------
function otcRow(od, mine) {
  const me = dapp.me, isMaker = od.maker === me, isTaker = od.taker === me;
  const sells = od.kind === OTC_ASK;
  const left = otcLeft(od), expired = left <= 0;
  const chain = esc(coinOf(od));
  const hv = { n: `<b>${rawToNado(od.namtRaw.toString())} NADO</b>`, f: `<b>${esc(od.wamt)} ${chain}</b>` };
  let head = sells ? LT("rowSells", "sells {n} for {f}", hv) : LT("rowBuys", "buys {n} for {f}", hv);
  if (od.taken > 0n && od.st === 1) head += " · " + esc(LT("rowLeft", "{n} NADO left", { n: rawToNado(otcRem(od).toString()) }));
  if (od.parent) head += " · " + esc(LT("rowPartOf", "a part of #{o}", { o: od.parent }));
  const pill = od.st === 1
    ? (expired ? `<span class="pill warn">${esc(LT("stExpired", "expired"))}</span>` : `<span class="pill">${esc(LT("stOpen", "open"))}</span>`)
    : `<span class="pill${od.st === 2 ? " warn" : ""}">${OTC_ST()[od.st] || od.st}</span>`;
  const party = isMaker || isTaker;
  const acts = [];
  const settler = sells ? isTaker : isMaker;            // settle pays ASK->taker, BID->maker (otc.py)
  // offered only once the secret is already out (secretPublic): before that, settling is what would reveal it
  if (od.st === 2 && !expired && settler && secretPublic(SWAP[od.o])) acts.push(`<button class="primary" data-otc="settle" data-o="${od.o}">${esc(LT("bSettle", "Settle…"))}</button>`);
  // the taker's side in exchange words: a row that SELLS NADO is one you BUY from (green), one that buys NADO you SELL to (red)
  if (od.st === 1 && !expired && !isMaker && me && !mine && otcRem(od) > 0n) acts.push(sells
    ? `<button class="bs-row buy" data-otc="fillask" data-o="${od.o}">${esc(LT("bBuyN", "Buy {n} NADO…", { n: rawToNado(otcRem(od).toString()) }))}</button>`
    : `<button class="bs-row sell" data-otc="fillask" data-o="${od.o}">${esc(LT("bSellN", "Sell {n} NADO…", { n: rawToNado(otcRem(od).toString()) }))}</button>`);
  if (od.st === 1 && !expired && isMaker) acts.push(`<button class="ghost" data-otc="cancel" data-o="${od.o}">${esc(LT("bCancel", "Cancel"))}</button>`);
  if ((od.st === 1 || od.st === 2) && expired && party) acts.push(`<button class="ghost" data-otc="expire" data-o="${od.o}">${esc(LT("pCloseExpired", "Close this expired order"))}</button>`);
  if ((od.st === 1 || od.st === 2) && !expired && party) acts.push(`<button class="ghost" data-otc="boost" data-o="${od.o}">${esc(LT("bTip", "Tip…"))}</button>`);
  const owesNado = od.st === 2 && (sells ? isMaker : isTaker);   // who provides the NADO side of this swap
  const getsNado = (sells ? isTaker : isMaker);                   // ... and who takes it with the secret
  if (od.st >= 2 && od.st !== 4 && od.hid && getsNado && !expired) acts.unshift(`<button class="primary" data-otc="nadoclaim" data-o="${od.o}">${esc(LT("bClaimThe", "Claim the {c}…", { c: "NADO" }))}</button>`);
  // the counterparty's foreign claim needs the secret: a BID taker can have it as soon as the NADO lock
  // is claimed on L1 (the row reads the preimage back), not only after the maker also calls settle
  const secretMayExist = od.st === 3 || (od.st === 2 && !!od.hid);
  if (owesNado && !expired && !od.hid) {
    if (!keptLock(od)) acts.unshift(`<button class="primary" data-otc="nadolock" data-o="${od.o}">${esc(LT("bLockThe", "Lock the {c}…", { c: "NADO" }))}</button>`);
    acts.push(`<button class="ghost" data-otc="nadobind" data-o="${od.o}">${esc(LT("bBound", "I already locked it"))}</button>`);
  }
  const isEth = chainOf(od) === "eth";
  if (isEth && tokAddrOf(od) && !erc20Names[tokAddrOf(od).toLowerCase()] && ethProv()) ethTokenMeta(tokAddrOf(od));
  const ethSender = isEth && (sells ? isTaker : isMaker), ethClaimer = isEth && (sells ? isMaker : isTaker);
  if (isEth && od.st === 2 && ethSender) acts.push(`<button class="primary" data-otc="ethfund" data-o="${od.o}">${esc(LT("bLockThe", "Lock the {c}…", { c: "ETH" }))}</button>`);
  if (isEth && ((sells && od.st === 2) || (!sells && secretMayExist)) && ethClaimer) acts.unshift(`<button class="primary" data-otc="ethclaim" data-o="${od.o}">${esc(LT("bClaimThe", "Claim the {c}…", { c: "ETH" }))}</button>`);
  if (isEth && od.st >= 2 && ethSender && Date.now() / 1000 >= Number(od.expf)) acts.push(`<button class="ghost" data-otc="ethrefund" data-o="${od.o}">${esc(LT("reclaim", "Reclaim"))} ${esc(od.wamt)} ${chain}</button>`);
  const isSol = chainOf(od) === "sol";
  const solSender = isSol && (sells ? isTaker : isMaker), solClaimer = isSol && (sells ? isMaker : isTaker);
  if (isSol && od.st === 2 && solSender) acts.push(`<button class="primary" data-otc="solfund" data-o="${od.o}">${LT("bLockThe", "Lock the {c}…", { c: chain })}</button>`);
  if (isSol && ((sells && od.st === 2) || (!sells && secretMayExist)) && solClaimer) acts.unshift(`<button class="primary" data-otc="solclaim" data-o="${od.o}">${LT("bClaimThe", "Claim the {c}…", { c: chain })}</button>`);
  if (isSol && od.st >= 2 && solSender && Date.now() / 1000 >= Number(od.expf)) acts.push(`<button class="ghost" data-otc="solrefund" data-o="${od.o}">${esc(LT("reclaim", "Reclaim"))} ${esc(od.wamt)} ${chain}</button>`);
  const btc = chainOf(od) === "btc" ? btcInfo(od) : null;
  const btcFunder = chainOf(od) === "btc" && (sells ? isTaker : isMaker);
  const btcClaimer = chainOf(od) === "btc" && (sells ? isMaker : isTaker);
  if (btc && od.st === 2 && btcClaimer && sells && otcRec(od.o).s) acts.unshift(`<button class="primary" data-otc="btcclaim" data-o="${od.o}">${esc(LT("bClaimThe", "Claim the {c}…", { c: "BTC" }))}</button>`);
  if (btc && secretMayExist && btcClaimer && !sells) acts.unshift(`<button class="primary" data-otc="btcclaim" data-o="${od.o}">${esc(LT("bClaimYour", "Claim your {c}…", { c: "BTC" }))}</button>`);
  if (btc && od.st >= 2 && btcFunder && Date.now() / 1000 >= Number(od.expf)) acts.push(`<button class="ghost" data-otc="btcrefund" data-o="${od.o}">${esc(LT("reclaim", "Reclaim"))} BTC</button>`);
  const unarmed = od.parent && !otcArmed(od);         // #236: nothing locks against a part before it has its hashlock
  if (unarmed) acts.splice(0, acts.length, ...acts.filter((a) => /data-otc="(expire|boost|release)"/.test(a)));
  let detail = "";
  if (mine && !unarmed) {
    let hint = "";
    if (od.st === 1 && !expired && isMaker) hint = esc(LT("hintWaitTaker", "Waiting for a taker — your funds stay reclaimable. Cancel any time."));
    else if (od.st === 2 && !expired) {
      const foreign = chain;
      const isBtc = chainOf(od) === "btc";
      const fv = { c: foreign };
      const lockF = isBtc ? LT("hLockFBtc", "send the {c} to the address below", fv) : LT("hLockF", "press Lock the {c} (your wallet pays it into the swap)", fv);
      const claimF = isBtc ? LT("hClaimFBtc", "press Claim the {c}", fv) : LT("hClaimF", "press Claim the {c} — your wallet signs it", fv);
      if (sells && isMaker && !od.hid) hint = LT("hAskMaker0", "Next: press Lock the NADO — it escrows your NADO on the main chain under this swap's hashlock, takeable only by the taker and only with the secret.");
      else if (sells && isMaker) hint = LT("hAskMaker1", "Next: once the taker's {c} lock is CONFIRMED and holds the agreed amount, {claim}. Claiming reveals the secret, and that completes your side.", { c: foreign, claim: claimF });
      else if (sells && isTaker && !od.hid) hint = LT("hAskTaker0", "Next: wait — the maker must lock their NADO on the main chain first. Do not send any {c} until that lock shows as verified below.", fv);
      else if (sells && isTaker) hint = LT("hAskTaker1", "Next: once the NADO lock below reads \"verified\", {lock}. When the maker claims it the secret becomes public — then press Claim the NADO.", { lock: lockF });
      else if (!sells && isMaker && !od.hid) hint = LT("hBidMaker0", "Next: {lock} FIRST — you hold the secret, so your lock goes in before the taker's. The taker locks the NADO once they have checked yours.", { lock: lockF });
      else if (!sells && isMaker) hint = LT("hBidMaker1", "Next: once the NADO lock below reads \"verified\", press Claim the NADO — that reveals the secret, and the taker claims your {c} with it.", fv);
      else if (!sells && isTaker && !od.hid) hint = LT("hBidTaker0", "Next: wait for the maker's {c} lock and CHECK it (the agreed amount, this hashlock, a deadline past this order's NADO expiry). Only then press Lock the NADO.", fv);
      else if (!sells && isTaker) hint = LT("hBidTaker1", "Next: wait. When the maker claims your NADO the secret becomes public, and Claim the {c} works here.", fv);
    } else if ((od.st === 1 || od.st === 2) && expired) hint = esc(LT("hExpired", "Expired — press Reclaim to take back whatever you locked; the other chain's lock is reclaimed with its own button."));
    if (hint) detail += `<div class="small mt" style="color:var(--accent2)">${hint}</div>`;
    if (chainOf(od) === "btc" && od.st >= 2 && (isMaker || isTaker)) {
      const b = btcInfo(od);
      if (b) detail += `<div class="small mt">${btcFunder && od.st === 2 ? `<b>${esc(LT("btcSendTo", "Send exactly {a} BTC to:", { a: od.wamt }))}</b><br>` : esc(LT("btcSwapAddr", "Swap address:")) + " "}<span class="mono" style="word-break:break-all">${b.addr}</span>
        <a href="#" data-otc="btccopy" data-o="${od.o}">${esc(LT("aCopy", "copy"))}</a> · <a href="#" data-otc="btcverify" data-o="${od.o}">${esc(LT("aVerify", "verify"))}</a>
        <span id="btcv${od.o}" class="dim"></span></div>`;
      else if (!btcParts(od)) detail += `<div class="small dim mt">${esc(LT("btcNoPub", "The counterparty's client did not publish a Bitcoin key, so this page cannot build the Bitcoin side."))} <details class="more"><summary>${esc(LT("advanced", "Advanced"))}</summary>${esc(LT("btcFinishCli", "Finish it with {s}.", { s: "scripts/otc_btc_leg.py" }))}</details></div>`;
    }
    if ((chainOf(od) === "eth" || chainOf(od) === "sol") && od.st === 2 && (isMaker || isTaker)) {
      detail += `<div class="small mt">${esc(LT("fLockLbl", "{c} lock:", { c: coinOf(od) }))} <span id="fchk${od.o}" class="dim">${esc(LT("checking", "checking…"))}</span></div>`;
      setTimeout(() => foreignLockCheck(od), 0);
    }
    if (chainOf(od) === "eth" && od.st >= 2 && (isMaker || isTaker) && !ethProv()) detail += ethPagePanel(od);
    if (chainOf(od) === "sol" && od.st >= 2 && (isMaker || isTaker)) {
      if (!solProgramOf(od)) detail += `<div class="small dim mt">${esc(LT("solNoProgRow", "No swap program is deployed on {n} yet — this order cannot be completed here.", { n: (netOf(od) || {}).label }))}</div>`;
      else if (!solHas()) detail += solCliHint(od);
    }
    const rec0 = otcRec(od.o);
    if ((rec0.k || rec0.s) && (od.st === 1 || od.st === 2))
      detail += `<div class="small dim mt"><a href="#" data-otc="showsecret" data-o="${od.o}">${esc(LT("backupLink", "Back up this swap"))}</a> — ${esc(LT("backupWhy", "without it a lost browser means lost funds."))}</div>`;
    const secret = rec0.s;
    if (secret && (od.st === 1 || od.st === 2))
      detail += `<div class="small dim mt">${esc(LT("secretLbl", "Your swap secret:"))} <span class="mono">${secret.slice(0, 16)}…</span>
        <a href="#" data-otc="showsecret" data-o="${od.o}">${esc(LT("backupShort", "back up"))}</a> — ${esc(LT("secretKeep", "keep a copy: it is all this swap needs on any device (never share it before the counterparty's lock is CONFIRMED)."))}</div>`;
    if (od.st === 2 && od.hid) {
      detail += `<div class="small mt">${esc(LT("nadoLockedLbl", "NADO locked — lock"))} <span class="mono">${esc(String(od.hid)).slice(0, 16)}…</span> <span id="hchk${od.o}" class="dim">${esc(LT("checking", "checking…"))}</span></div>`;
      setTimeout(() => nadoHtlcCheck(od), 0);
    }
    if (od.st === 2 && od.fref && od.fref !== "pending") detail += `<div class="small dim mt">${LT("theirTx", "Their {c} transaction:", { c: chain })} <span class="mono">${esc(od.fref).slice(0, 40)}</span>
      · ${esc(LT("counterparty", "counterparty"))} ${esc(disp(isMaker ? od.taker : od.maker))}</div>`;
  }
  let main = "", more = "";
  if (mine && party && od.kind !== OTC_INTRA) {
    const S = SWAP[od.o] || { nado: "none", foreign: "error", secret: null };
    if (swapDue(od)) swapRefresh(od);
    const plan = swapPlan(od, S);
    const primary = plan.done ? `<span class="pill">${esc(plan.done)}</span>`
      : plan.act ? `<button class="primary" data-otc="${plan.act}" data-o="${od.o}">${esc(plan.label)}${plan.auto ? " (" + esc(LT("automatic", "automatic")) + ")" : ""}</button>`
      : `<span class="waiting"><span class="spin"></span>${esc(plan.wait || "")}</span>`;
    main = stepperHtml(od, plan) + `<div class="nextact">${primary}${plan.hint ? `<div class="small" style="color:var(--danger)">${esc(plan.hint)}</div>` : ""}${plan.note ? `<div class="small dim" style="margin-top:8px">${esc(plan.note)}</div>` : ""}</div>`;
    // INVARIANT (2026-12-20, "the dex is a user interface not a robot interface"): the step buttons (claim, settle, lock)
    // live in the ONE button above, chosen by swapPlan; More holds only reclaim / tip / release / "I already locked it"
    const spare = acts.filter((a) => /data-otc="(expire|boost|release|cancel|nadobind|ethrefund|solrefund|btcrefund)"/.test(a));
    more = `<details class="more"><summary>${esc(LT("more", "More"))}</summary><div>${detail}<div class="loanacts" style="flex-direction:row;flex-wrap:wrap;margin-top:8px">${spare.join("")}</div></div></details>`;
    acts.length = 0; detail = "";
  }
  return `<div class="loan"><div class="loanmain">
      <div class="loantop">${pill} <b>#${od.o}</b> ${esc(disp(od.maker))} ${head}</div>
      ${main}
      <div class="loanterms">${od.prem > 0n ? esc(LT("rowStake", "maker has {n} NADO at stake", { n: rawToNado(od.prem.toString()) })) + " · " : ""}${od.bnty > 0n ? `<span class="pill">${esc(LT("rowTip", "+{n} NADO tip", { n: rawToNado(od.bnty.toString()) }))}</span> · ` : ""}${od.st <= 2 ? esc(expired ? LT("rowRefundable", "refundable now") : LT("rowExpires", "expires in {n} {n|one:block|other:blocks} (~{t})", { n: left, t: blocksToTime(left) })) : ""}
        ${od.expf ? `· ${esc(LT("rowDeadlineF", "{c} deadline {d}", { c: coinOf(od), d: utcMinute(od.expf) }))}` : ""}</div>
      <div class="loanwho dim small">${LT("rowOn", "on {n}", { n: `<b>${esc((netOf(od) || {}).label || od.wch)}</b>` })} · ${esc(sells ? LT("rowMakerGets", "maker receives {c} at", { c: coinOf(od) }) : LT("rowTakerGets", "taker receives {c} at", { c: coinOf(od) }))} ${esc((sells ? od.wadr : od.tadr || od.wadr).split("|")[0]) || esc("(" + LT("rowKeyPub", "swap key published") + ")")}</div>
      ${detail}${more}
    </div><div class="loanacts">${acts.join("")}</div></div>`;
}
// THE OPEN BOOK IS AN EXCHANGE'S BOOK (#234, operator 2026-12-14: "focus on general ux, make it better than uniswap").
// Each order was eight lines of prose (expiry in blocks, a 42-character address, a UTC deadline): 50 NADO orders filled
// 1,500 px of a phone and no two prices could be compared. A row is now price · NADO · coin · time left · one button,
// each side best price first; the prose (otcRow) is one tap away in the row's details. "My swaps" keeps otcRow and its
// stepper, because a swap in flight needs every line of it.
function otcBookRow(od, maxN = 0) {
  const me = dapp.me, sells = od.kind === OTC_ASK, left = otcLeft(od), px = otcPrice(od);
  const sz = maxN > 0 ? Math.max(1, Math.round(Number(otcRem(od)) / 1e10 / maxN * 100)) : 0;   // this row's NADO, % of the book's largest
  const nado = rawToNado(otcRem(od).toString());                     // #236: what is left to take
  const fAll = otcPartF(od, otcRem(od));                             // shown to four figures so the column lines up; exact on hover and in the row
  const act = od.maker === me
    ? `<button class="ghost bk-act" data-otc="cancel" data-o="${od.o}">${esc(LT("bCancel", "Cancel"))}</button>`
    : `<button class="bs-row bk-act ${sells ? "buy" : "sell"}" data-otc="fillask" data-o="${od.o}">${esc(sells ? LT("buy", "Buy") : LT("sell", "Sell"))}</button>`;
  return `<details class="bk-row ${sells ? "bk-s" : "bk-b"}"><summary style="--sz:${sz}%"><span class="bk-px ${sells ? "dn" : "up"}">${px ? esc(fmtPrice(xpx(px))) : "—"}</span>`
    + `<span>${esc(nado)}</span><span title="${esc(fAll)}">${esc(fmtPrice(Number(fAll)))}</span><span class="bk-exp">${esc(blocksToTime(left))}</span>${act}</summary>`
    + `<div class="bk-det">${otcRow(od, false)}</div></details>`;
}
function otcBookHtml(open) {
  const coin = esc(coinOf(open[0]));                 // every row here is one market (xsel), so one coin
  const head = `<div class="bk-head"><span>${esc(LT("mtPriceIn", "Price ({c})", { c: coinOf(open[0]) }))}</span><span>NADO</span><span>${coin}</span>`
    + `<span class="bk-exp">${esc(LT("rowExpiresIn", "Expires in"))}</span><span></span></div>`;
  // asks sell NADO: you buy, best = most NADO per coin; bids buy NADO: you sell, best = fewest NADO per coin
  const asks = open.filter((x) => x.kind === OTC_ASK).sort((a, b) => otcPrice(b) - otcPrice(a));
  const bids = open.filter((x) => x.kind !== OTC_ASK).sort((a, b) => otcPrice(a) - otcPrice(b));
  // EACH SIDE WITH ITS SIZES (operator 2026-12-20: "visualize sell bid and ask sides with their sizes"): every row carries
  // a bar as wide as its NADO against the book's largest order (--sz, drawn by #otcBook .bk-row>summary::before), green
  // where you buy NADO and red where you sell it, and each side's title says how much NADO it holds in all. The depth
  // curve stays hidden (#marketCard .depthwrap, "this looks very stupid"): the sizes live in the rows a person reads.
  const nOf = (od) => Number(otcRem(od)) / 1e10, maxN = Math.max(0, ...open.map(nOf));
  const side = (rows, title) => rows.length ? `<div class="bk-side"><div class="bk-title">${esc(title)} <span class="dim">${rows.length} · ${esc(otcNice(rows.reduce((a, x) => a + nOf(x), 0)))} NADO</span></div>${head}${rows.map((x) => otcBookRow(x, maxN)).join("")}</div>` : "";
  // COLOURED AND NAMED BY THE ORDER, NOT BY THE VISITOR (operator 2026-12-21: "why did you make the sell wall on dex
  // green?"): an order selling NADO is a sell order, red, as on every exchange; the rows were green because they were
  // labelled "Buy NADO", what a visitor does to them. Keep the price colour, the size bar and the title on the same side.
  return side(asks, LT("stSellOrders", "Sell orders")) + side(bids, LT("stBuyOrders", "Buy orders"));
}
function renderOtc() {
  const book = $("otcBook"), mine = $("otcMine");
  if (!book || !mine) return;
  const all = otcOrders(), me = dapp.me;
  const open = all.filter((x) => x.st === 1 && x.kind !== OTC_INTRA && mktKeyOf(x) === xsel && otcLeft(x) > 0 && otcRem(x) > 0n);
  book.innerHTML = open.length ? otcBookHtml(open)
    : otcEmpty(esc(LT("bookNone", "No open orders. Post one — the book is permissionless.")));
  otcBtn();                                            // the form's match follows the book as orders come and go
  const my = all.filter((x) => me && x.kind !== OTC_INTRA && (x.maker === me || x.taker === me));
  mine.innerHTML = my.length ? my.map((x) => otcRow(x, true)).join("")
    : `<p class="small dim">${esc(LT("mineNone", "Nothing yet — post or take an order."))}</p>`;
  [book, mine].forEach((box) => box.querySelectorAll("[data-otc]").forEach((el) => {
    el.onclick = (ev) => { ev.preventDefault();
      // taking an order with no wallet open starts at the wallet, not at a refusal (the row shows Buy / Sell to everyone)
      if (!dapp.me && el.getAttribute("data-otc") === "fillask" && $("hdrWallet")) return $("hdrWallet").click();
      runAction(el.tagName === "BUTTON" ? el : null, () => otcAction(el.getAttribute("data-otc"), Number(el.getAttribute("data-o")), el)); };
  }));
}

// ---- actions ------------------------------------------------------------------------------------------
// Fill the ERC-20 picker from what is actually known on this network, and say what a pasted address is.
function fillTokenPicker() {
  const netSel = $("otcNet"), tp = $("otcTokenPick");
  if (!tp || !netSel) return;
  const net = netSel.value, known = tokensFor(net);
  for (const od of otcOrders()) {                      // tokens seen on live orders count as discovered
    const t = tokAddrOf(od);
    if (t && netKeyOf(od) === net && !known[t.toLowerCase()]) {
      const m = erc20Names[t.toLowerCase()];
      known[t.toLowerCase()] = { sym: (m && m.symbol) || LT("tokWord", "token"), dec: (m && m.decimals) || 18 };
    }
  }
  const opts = [`<option value="">${esc(LT("tpNoTok", "{c} itself — no token", { c: (NETS[net] || {}).coin || LT("theCoin", "the coin") }))}</option>`]
    .concat(Object.keys(known).map((a) => `<option value="${a}">${esc(known[a].sym)} · ${a.slice(0, 10)}…</option>`))
    .concat([`<option value="?">${esc(LT("tpOther", "another token — paste its address"))}</option>`]);
  const sig = opts.join("");
  if (tp.dataset.sig !== sig) { tp.dataset.sig = sig; tp.innerHTML = sig; }
}
function showTokenInfo(text, bad) {
  const el = $("otcTokenInfo");
  if (el) { el.innerHTML = text ? `<span style="color:var(--${bad ? "danger" : "accent2"})">${esc(text)}</span>` : ""; }
}
async function verifyPastedToken() {
  const a = (($("otcToken") || {}).value || "").trim(), net = ($("otcNet") || {}).value;
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return showTokenInfo(LT("tiBadAddr", "A token address is 0x followed by 40 hex characters."), true);
  if (!ethProv()) return showTokenInfo(LT("tiNoWallet", "Connect an Ethereum wallet to check this token against the chain."), true);
  showTokenInfo(LT("tiChecking", "checking the contract…"));
  try {
    const { chain } = await ethConnect();
    if (chain !== (NETS[net] || {}).evm) return showTokenInfo(LT("tiSwitch", "Switch your wallet to {n} to check a token there.", { n: (NETS[net] || {}).label }), true);
    const meta = await ethTokenMeta(a);
    if (!meta || meta.symbol === "TOKEN") return showTokenInfo(LT("tiNotErc20", "That address did not answer as an ERC-20 — check it on a block explorer."), true);
    tokenRemember(net, a, meta);
    fillTokenPicker();
    // A symbol is whatever the contract SAYS it is; the address is the only identity that matters.
    showTokenInfo(LT("tiOk", "{s} · {d} decimals · {a} — any contract can claim any symbol, so check the address.", { s: meta.symbol, d: meta.decimals, a }));
  } catch (e) { showTokenInfo(String((e && e.message) || e).slice(0, 120), true); }
}

// the coin the form's price is in, named from the network and token picked
function kindHint() {
  const netK = ($("otcNet") || {}).value, tp = $("otcTokenPick");
  const tokSel = tp && tp.value && tp.value !== "?" ? (tokensFor(netK)[tp.value] || {}).sym || LT("theToken", "the token") : "";
  const coin = tokSel || (NETS[netK] || {}).coin || LT("theCoin", "the coin");
  const pc = $("otcPxCoin"); if (pc) pc.textContent = coin;
}

async function otcPost() {
  const kind = Number($("otcKind").value);
  const raw = (() => { try { return BigInt(nadoToRaw(($("otcNado").value || "").trim())); } catch (e) { return 0n; } })();
  const netSelV = $("otcNet").value, chain = (NETS[netSelV] || {}).chain;
  const tp2 = $("otcTokenPick");
  const tokenV = (tp2 && tp2.value && tp2.value !== "?") ? tp2.value : ((($("otcToken") || {}).value) || "").trim();
  if (tokenV && chain === "eth" && !/^0x[0-9a-fA-F]{40}$/.test(tokenV)) return alertBar(LT("postBadTok", "A token address looks like 0x followed by 40 hex characters."));
  if (tokenV && chain === "sol" && !isB58Addr(tokenV)) return alertBar(LT("postBadMint", "A Solana token is named by its mint address (32–44 base58 characters)."));
  if (tokenV && !netSupportsTokens(netSelV)) return alertBar(LT("postNoTokNet", "Token swaps are not available on {n} yet.", { n: (NETS[netSelV] || {}).label }));
  const net = tokenV ? netSelV + "|" + tokNorm(tokenV) : netSelV;   // the token rides in the network field
  const famt = ($("otcFAmt").value || "").trim(), faddr = ($("otcFAddr").value || "").trim();
  const blocks = Math.floor(Number($("otcExpiry").value || 0));
  if (raw <= 0n) return alertBar(LT("postNeedNado", "Enter the NADO amount."));
  if (!famt || !(Number(famt) > 0)) return alertBar(LT("postNeedF", "Enter the foreign amount."));
  if (!faddr) return alertBar(LT("postNeedAddr", "Enter your {n} address.", { n: (NETS[netSelV] || {}).label }));
  // Validate the receiving address by chain NOW: a bad one is otherwise discovered only when the other
  // side locks to it (an EVM lock to a malformed address pads to 0x000…0 — unclaimable by anyone).
  if (chain === "eth" && !/^0x[0-9a-fA-F]{40}$/.test(faddr)) return alertBar(LT("badEthAddr", "An Ethereum address is 0x followed by 40 hex characters."));
  if (chain === "sol" && !isB58Addr(faddr)) return alertBar(LT("badSolAddr", "That is not a Solana address (32–44 base58 characters)."));
  if (chain === "btc") { try { await addressToScript(faddr, (NETS[netSelV] || {}).hrp || "bc"); } catch (e) { return alertBar(LT("badBtcAddr", "That is not a valid {n} address: {m}", { n: (NETS[netSelV] || {}).label, m: String(e.message || e) })); } }
  faddrSet(netSelV, faddr);                                // typed once — reused for every future swap on this network
  if (!(blocks >= 20 && blocks <= 900000)) return alertBar(LT("expRange", "Expiry must be between 20 blocks (≈ {a}) and 900,000 blocks (≈ {b}).", { a: blocksToTime(20), b: blocksToTime(900000) }));
  const o = randId();
  const sHex = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0")).join("");
  let kp = null, packed = faddr;
  if (chain === "btc") { kp = genKeypair(); packed = faddr + "|" + kp.pub; }
  // #235: the order names the maker's OWN address either way; without an extension the page also makes the swap's
  // key, which only pays (the lock, the fees) — publishing it in place of faddr made a claim pay the page key
  else if (chain === "eth" && !ethProv()) { const ek = ethKeypair(); kp = { k: ek.k }; }
  otcSaveRec(o, Object.assign({ s: sHex }, kp || {})); // BEFORE the wallet redirect can navigate away
  const hsha = await sha256Hex(sHex);
  const vmParts = otcVmParts(sHex);            // the four hashlocks, eight 32-bit halves
  // expn/expf: both deadlines the parties sign. otcWindow makes them hold on the chain's clock AND on real time.
  const win = otcWindow(kind, blocks, dapp.cursor, dapp.chainNow(), Math.floor(Date.now() / 1000));
  if (win === "clock") return alertBar(window.t("sdk.chainTimeWait", "Reading the chain's clock. Try again in a moment."));
  if (win === "long")
    return alertBar(LT("expLong", "A buy order's {c} lock must outlast its NADO expiry, and that chain allows at most 30 days — use at most {n} blocks.", { c: (NETS[$("otcNet").value] || {}).coin || LT("foreignWord", "foreign"), n: otcLongestBid(dapp.chainNow(), Math.floor(Date.now() / 1000)) }));
  const { expn, expf } = win, openFor = expn - dapp.cursor;       // an ASK may need more blocks than the form asked for
  {
    const coinName = tokenV ? (tokensFor(netSelV)[tokenV] || {}).sym || LT("tokensWord", "tokens") : (NETS[netSelV] || {}).coin || LT("coinsWord", "coins");
    const nadoF = Number(rawToNado(raw.toString())), price = nadoF > 0 ? Number(famt) / nadoF : 0;
    const give = kind === OTC_ASK ? `${rawToNado(raw.toString())} NADO` : `${famt} ${coinName}`;
    const get = kind === OTC_ASK ? `${famt} ${coinName}` : `${rawToNado(raw.toString())} NADO`;
    if (!await uiConfirm({ title: kind === OTC_ASK ? LT("otcSellNado", "Sell NADO") : LT("otcBuyNado", "Buy NADO"),
      body: LT("postBody", "Posting locks nothing. Once someone takes it, both sides are committed and your row walks you through the locks."),
      rows: [{ k: LT("youGive", "You give"), v: give }, { k: LT("youGet", "You receive"), v: get },
             { k: LT("rowPrice", "Price"), v: `1 NADO = ${fmtPrice(price)} ${coinName}` },
             { k: LT("rowPaidTo", "Paid to"), v: faddr.slice(0, 14) + "…" + faddr.slice(-6) },
             { k: LT("rowOpenFor", "Open for"), v: `≈ ${blocksToTime(openFor)}` }],
      confirmText: LT("otcPostBtn", "Post order") })) { otcForget(o); return; }
  }
  const box = $("otcSecretBox"); if (box) { box.classList.remove("hidden"); $("otcSecretHex").textContent = sHex + (kp ? "  ·  " + LT("btcKeyLbl", "BTC key:") + " " + kp.k : ""); }
  // No VALUE: the NADO leg of a cross-chain swap is escrowed in an L1 HTLC under the SAME SHA-256
  // hashlock as the foreign leg, never in this contract (see otc.py WHERE THE MONEY SITS).
  dapp.call("post", [o, kind, raw, net, famt, packed, hsha, ...vmParts, expn, expf],
            null, LT("callPost", "Posting order #{o}…", { o }), { otc: o }, { cid: OTC_CID });
}
async function runAction(btn, fn) {
  if (!btn) return fn();
  if (btn.dataset.busy) return;                        // ignore the double-click instead of firing twice
  const was = btn.textContent;
  btn.dataset.busy = "1"; btn.disabled = true; btn.textContent = LT("working", "working…");
  try { return await fn(); }
  catch (e) { alertBar((e && e.message) || String(e)); }   // a click must never end in silence
  finally { delete btn.dataset.busy; btn.disabled = false; btn.textContent = was; }
}
async function otcAction(what, o, btn) {
  const od = otcOrders().find((x) => x.o === o);
  if (!od) { render(); return alertBar(LT("aGone", "That order is no longer on the book — the list has been refreshed.")); }
  if (what === "showsecret") {
    const r = otcRec(o);
    // Everything needed to rebuild the swap on another device — the key alone is not enough, because the
    // witness script also needs the counterparty's pubkey, the hashlock and the deadline (audit).
    const b = chainOf(od) === "btc" ? btcInfo(od) : null;
    const blob = JSON.stringify(Object.assign({ order: o, network: netKeyOf(od), kind: od.kind,
      hashlock: od.hsha, deadline: od.expf, amount: od.wamt },
      r.s ? { secret: r.s } : {}, r.k ? { key: r.k } : {}, r.pub ? { pubkey: r.pub } : {},
      b ? { script: b.script, address: b.addr } : {}));
    if (r.s || r.k) await uiPrompt({ title: LT("bkTitle", "Back up swap #{o}", { o }),
      body: LT("bkBody", "Copy this somewhere safe — it is everything this swap needs to be finished or reclaimed from another device."),
      value: blob, confirmText: LT("sDone", "Done") });
    return;
  }
  // INVARIANT: a value-free call is signed in the background with NO wallet dialog, so this confirm is the only thing
  // between one click and an order gone for good (2026-11-05: two open ETH asks were cancelled a minute after posting
  // by a click their owner never meant). Every branch here that ends an order or a fill confirms first.
  const terms = od.kind === OTC_INTRA ? LT("termsFor", "{a} for {b}", { a: limText(od.gast, od.escRaw), b: limText(od.wast, od.want) })
                                      : LT("termsFor", "{a} for {b}", { a: `${rawToNado(od.namtRaw.toString())} NADO`, b: `${od.wamt} ${coinOf(od)}` });
  if (what === "cancel") {
    if (!await uiConfirm({ title: LT("cxTitle", "Cancel order #{o}?", { o }),
      body: LT("cxBody", "It leaves the book for good and whatever it escrowed comes back to you. To trade again you post a new order."),
      rows: [{ k: LT("rowOrder", "Order"), v: terms }], confirmText: LT("cxOk", "Cancel the order"), cancelText: LT("cxKeep", "Keep it"), danger: true })) return;
    return dapp.call("cancel", [o], null, LT("callCancel", "Cancelling #{o}…", { o }), { otc: o }, { cid: OTC_CID });
  }
  if (what === "boost") {
    if (od.st !== 1 && od.st !== 2) return alertBar(LT("tipDone", "This order is finished — nothing left to tip."));
    // §8: attach a NADO bounty ANYONE can win by finishing this order (settle / expire / atomic fill).
    // It makes watchtowers work for you; cancel returns it to the maker.
    const typed = ((await uiPrompt({ title: LT("tipTitle", "Tip whoever finishes this swap"),
      body: LT("tipBody", "Paid to whoever completes or reclaims this order — you, the counterparty, or any watchtower running unattended."),
      placeholder: LT("swAmtPh", "amount in {s}", { s: "NADO" }) })) || "").trim();
    if (typed === "") return;                          // dismissed
    const amt = (() => { try { return BigInt(nadoToRaw(typed.replace(",", "."))); } catch (e) { return 0n; } })();
    if (amt <= 0n) return alertBar(LT("tipNeed", "Enter a tip in NADO, e.g. 0.5."));
    return dapp.call("boost", [o], amt, LT("callBoost", "Boosting #{o}…", { o }), { otc: o }, { cid: OTC_CID });
  }
  if (what === "expire") return dapp.call("expire", [o], null, LT("callExpire", "Reclaiming #{o}…", { o }), { otc: o }, { cid: OTC_CID });
  if (what === "fillask") {
    // §6.3 from the TAKER's side (the contract enforces the same rule; this is the plain-language refusal).
    // ASK: the taker funds the foreign leg, so its deadline must sit safely INSIDE the NADO window.
    // BID: the taker funds the NADO leg, so the maker's foreign deadline must sit safely PAST it.
    // C3 (security review 2026-09-23): the chain clock (GENESIS + h*6) runs HOURS behind wall time and the gap
    // grows ~2.5 h/day, while the foreign deadline is a wall-clock timestamp. Judged in chain time, a BID whose
    // foreign deadline was already in the wall-clock PAST looked fine: the taker locked NADO, the maker refunded
    // the foreign leg at once and claimed the NADO with the secret. So the taker's own wall clock is the
    // authority here, and the NADO window is sized with a cadence BOUND in the direction that is unsafe for the
    // taker: the latest the NADO expiry can arrive (8 s/block) for a BID, the earliest (6 s/block) for an ASK.
    // INVARIANT: one secret, one order. A second order under a secret already used can be collected with no payment for it,
    // and a hash that is not 64 lowercase hex characters is one no secret opens.
    if (!HEX64.test(od.hsha || "") || hashReused(od)) return alertBar(LT("hashTwice", "This order shares its secret with another order of the same person, so it is not safe to use. Your coins stay with you."));
    const nowS = Math.floor(Date.now() / 1000);
    const blocksLeft = Math.max(0, (od.expn - (dapp.cursor || 0)));
    const fdl = Number(od.expf) || 0;
    if (!otcTimely(od.kind === OTC_ASK, fdl, blocksLeft, nowS)) {
      return alertBar(LT("fillUnsafe",
        "This order's foreign deadline does not line up with its NADO expiry — filling it could let the maker reclaim their own lock and still take yours. Not safe to fill."));
    }
    const coin = coinOf(od);                             // the symbol the taker is paid in ("ETH", "USDC", "SOL", …)
    // #236: HOW MUCH — the whole rest of the order, or a part of it (otc.py fill_part). The form's take already says how
    // much (otcTakeN); a take from the book asks, the whole rest filled in. A part is a child order with an id of its own,
    // and everything this take stores (a BTC key, a page key) is stored under THAT id, the one its row will carry.
    const rem = otcRem(od), fromForm = otcTakeN > 0n;
    let n = fromForm ? otcPartSize(od, otcTakeN) : rem;
    otcTakeN = 0n;
    if (rem <= 0n) return alertBar(LT("partNone", "Every part of this order is taken."));
    if (rem >= 2n * PART_MIN && !fromForm) {
      const typed = await uiPrompt({ title: od.kind === OTC_ASK ? LT("partBuyT", "How much NADO do you buy?") : LT("partSellT", "How much NADO do you sell?"),
        body: LT("partB", "Take all {n} NADO, or any part of it from 0.1 NADO up, at this order's price. A part must leave at least 0.1 NADO on the order.", { n: rawToNado(rem.toString()) }),
        value: rawToNado(rem.toString()), placeholder: LT("swAmtPh", "amount in {s}", { s: "NADO" }) });
      if (typed == null || String(typed).trim() === "") return;
      const want = (() => { try { return BigInt(nadoToRaw(String(typed).trim().replace(",", "."))); } catch (e) { return 0n; } })();
      n = otcPartSize(od, want);
      if (want <= 0n || want > rem || n !== want)
        return alertBar(LT("partBad", "Choose from 0.1 NADO up to {n} NADO, leaving either nothing or at least 0.1 NADO on the order.", { n: rawToNado(rem.toString()) }));
    }
    if (n <= 0n) return alertBar(LT("partBad", "Choose from 0.1 NADO up to {n} NADO, leaving either nothing or at least 0.1 NADO on the order.", { n: rawToNado(rem.toString()) }));
    const partial = od.taken > 0n || n < od.namtRaw;      // a whole fill only for an order nobody has taken a part of
    const k = partial ? randId() : o;                     // the id this swap's row (and its stored keys) will carry
    const fam = otcPartF(od, n);                          // the foreign amount at the order's price, in the maker's favour
    let myf, fref = "pending";
    const ch = chainOf(od);
    if (ch === "btc") {
      const kp = genKeypair();                          // the swap's own key; the address to fund appears on the row after the fill lands
      otcSaveRec(k, { k: kp.k, pub: kp.pub });
      myf = kp.pub;
    } else if (ch === "eth") {
      if (ethProv()) {                                  // the taker's own EVM account
        try { const { addr } = await ethConnect(); myf = addr; }
        catch (e) { return alertBar(LT("fillEthConn", "Your Ethereum wallet did not connect ({m}). Approve the connection in the wallet and click Take again.", { m: (e && e.message) || e })); }
      } else {
        // No wallet extension: ASK where the coin should go. Never silently invent a receive key —
        // a taker who did not know a key was generated for them cannot back it up, and the coin it
        // receives is only as safe as this browser's storage.
        const typed = ((await uiPrompt({ title: LT("fillWhereT", "Where should the {c} be paid?", { c: coin }),
          body: LT("fillWhereB", "Enter an {n} address you control — it receives the {a} {c} when the swap completes. Leave it empty to let this page keep a fresh key for you (you must then back it up from the row).", { n: (netOf(od) || {}).label, a: fam, c: coin }),
          value: faddrGet(netKeyOf(od)) || "", placeholder: LT("fillAddrPh", "0x… address") })) || "").trim();
        if (typed && !/^0x[0-9a-fA-F]{40}$/.test(typed)) return alertBar(LT("badEthAddr", "An Ethereum address is 0x followed by 40 hex characters."));
        if (typed) { myf = typed; faddrSet(netKeyOf(od), typed); otcSaveRec(k, { k: ethKeypair().k }); }   // the swap's key pays; the typed address is paid
        else { const ek = ethKeypair(); otcSaveRec(k, { k: ek.k }); myf = ek.addr;
          // show the key NOW — the row it will later live on does not exist until the fill lands
          await uiPrompt({ title: LT("fillKeyT", "Your {c} receive key for swap #{o}", { c: coin, o: k }),
            body: LT("fillKeyB", "This page made a fresh Ethereum key to receive your {a} {c} at {addr}. It is stored only in this browser — copy it somewhere safe now. Later it is also under My swaps → #{o} → More → Back up this swap.", { a: fam, c: coin, addr: ek.addr, o: k }),
            value: JSON.stringify({ order: k, address: ek.addr, key: ek.k }), confirmText: LT("fillKeySaved", "I saved it") }); }
      }
    } else if (ch === "sol" && solHas()) {
      try { myf = (await (await solMod()).solWalletConnect()).address; }   // the taker's own Solana account
      catch (e) { myf = ""; }
      if (!myf) return alertBar(LT("fillSolConn", "Connect your Solana wallet to fill this order — it is the account the swap pays."));
    } else {
      myf = faddrGet(netKeyOf(od));                    // typed once per network, then never again
      if (!myf) {
        myf = await uiPrompt({ title: LT("fillAddrT", "Your {n} address", { n: (netOf(od) || {}).label || coin }),
          body: LT("fillAddrB", "Where this swap pays you on that chain. Saved for next time."), placeholder: LT("addrPh", "address") });
        if (!myf) return;
        faddrSet(netKeyOf(od), myf);
      }
    }
    // a BID fill carries the taker bond (1% of the NADO, min 0.01) — back the moment you lock the NADO,
    // to the maker if you never do. This is what makes a fill cost something.
    // a BID part's bond is the same rule on the PART's amount (otc.py fill_part)
    const bondRaw = od.kind === OTC_BID ? (n * 100n / 10000n > 100000000n ? n * 100n / 10000n : 100000000n) : 0n;
    if (bondRaw > 0n && !await uiConfirm({ title: LT("pTake", "Take this order"),
      body: LT("bondBody", "A {b} NADO bond is held while you complete your side. It comes back in full when you lock the {n} NADO; if you never do, it goes to the maker.", { b: rawToNado(bondRaw.toString()), n: rawToNado(n.toString()) }),
      rows: [{ k: LT("rowBond", "Bond"), v: rawToNado(bondRaw.toString()) + " NADO" }], confirmText: LT("take", "Take") })) { if (partial) otcForget(k); return; }
    if (!partial) {
      dapp.call("fill", [o, myf, fref], bondRaw > 0n ? bondRaw : null, LT("callFill", "Filling #{o}…", { o }), { otc: o }, { cid: OTC_CID });
      return;
    }
    // the part's foreign amount rides in the fill: the maker's page arms the part only if it holds the order's price
    dapp.call("fill_part", [o, k, n, myf, fref, fam], bondRaw > 0n ? bondRaw : null,
              LT("callFillPart", "Taking {n} NADO of #{o}…", { n: rawToNado(n.toString()), o }), { otc: k }, { cid: OTC_CID });
    return;
  }
  if (what === "fillintra") {
    if (!await uiConfirm({ title: LT("limFillT", "Fill limit order #{o}", { o }),
      body: LT("limFillB", "Both sides swap in one transaction — no partial fills."),
      rows: [{ k: LT("youGive", "You give"), v: limText(od.wast, od.want) }, { k: LT("youGet", "You receive"), v: limText(od.gast, od.escRaw) }],
      confirmText: LT("fill", "Fill") })) return;
    dapp.call("fill_intra", [o], od.want, LT("callLimFill", "Filling limit order #{o}…", { o }), { otc: o },
              od.wast !== "0" ? { cid: OTC_CID, asset: od.wast } : { cid: OTC_CID });
    return;
  }
  // #236: a part takes no lock and no claim until the maker's page has armed it with its own hashlock — the guard is here
  // as well as on the rows, so no path (the autopilot, a stale row, a button) locks money under an empty hashlock
  if (od.parent && !otcArmed(od) && /^(nadolock|nadobind|ethfund|solfund|btcsend|ethclaim|solclaim|btcclaim|nadoclaim|settle)$/.test(what))
    return alertBar(LT("partUnarmed", "This part is not accepted yet — its own secret comes from the maker's page first."));
  if (what === "nadolock") {
    // The NADO leg of the swap: an L1 HTLC under the order's OWN SHA-256 hashlock, so the same secret
    // opens it and the foreign lock. The order-book contract never holds this money.
    const sells = od.kind === OTC_ASK;
    const owes = sells ? od.maker : od.taker;            // ASK: the maker sells NADO; BID: the taker provides it
    const to = sells ? od.taker : od.maker;
    if (dapp.me !== owes) return alertBar(LT("lkNotYours", "The NADO side of this swap is not yours to lock."));
    if (!isAddress(String(to))) return alertBar(LT("lkNoAddr", "The counterparty's NADO address isn't visible yet — wait for their fill to land."));
    if (!HEX64.test(od.hsha || "") || hashReused(od)) return alertBar(LT("hashTwice", "This order shares its secret with another order of the same person, so it is not safe to use. Your coins stay with you."));
    // the coin goes first on a buy order: no NADO is locked against one that is missing, short or still settling
    if (!sells) {
      const theirs = (await foreignLockState(od)).state;
      if (theirs !== "funded") return alertBar(theirs === "pending" ? settlingText(od) : theirs === "error" ? LT("explDown2", "Explorer unreachable — try again.") : LT("pWaitMakerLock", "Waiting for the maker to lock {a}", { a: `${od.wamt} ${coinOf(od)}` }));
    }
    // one lock per order: the page's own record first, then the chain (see ownLock, findOwnLock)
    const known = (await ownLock(od)) || (await findOwnLock(od));
    if (known === null) return alertBar(LT("lkCheck", "Couldn't check for an earlier lock just now. Try again in a moment."));
    if (known) { SWAP[o] = null; swapRefresh(od); return alertBar(LT("lkFound", "You already locked the NADO for this swap. It is being recorded on the order.")); }
    const blocks = Math.max(1, od.expn - (dapp.cursor || 0));
    if (!sells && !otcTimely(false, Number(od.expf) || 0, blocks, Math.floor(Date.now() / 1000))) {   // C3, at lock time
      return alertBar(LT("lkUnsafe",
        "The maker's foreign deadline no longer sits safely past this order's NADO expiry (judged by your clock, not the chain's). Locking now could let the maker reclaim their lock and still take yours."));
    }
    if (!await uiConfirm({ title: LT("lkTitle", "Lock the NADO side"),
      body: sells ? LT("lkBodyAsk", "They can only take it with the swap secret, and only before it expires — after that you reclaim it yourself.")
                  : LT("lkBodyBid", "Lock ONLY after you have checked the maker's {c} lock: the agreed amount, this order's hashlock, and a deadline past this order's NADO expiry. The maker holds the secret — if their lock is missing or short, they can take your NADO and give nothing.", { c: coinOf(od) }),
      rows: [{ k: LT("amount", "Amount"), v: rawToNado(od.namtRaw.toString()) + " NADO" },
             { k: LT("rowClaimable", "Claimable by"), v: String(to).slice(0, 16) + "…" },
             { k: LT("rowReclaimAfter", "You can reclaim after"), v: LT("nBlocks", "{n} {n|one:block|other:blocks}", { n: blocks }) }],
      confirmText: LT("lock", "Lock") })) return;
    dapp.htlcLock({ claimant: to, hashlock: od.hsha, amount: od.namtRaw, blocks }, { otc: o, phase: "htlc_lock", to });
    return;
  }
  if (what === "btcsend") {                             // Bitcoin has no wallet extension to call: show where to send
    if (od.kind === OTC_ASK && !await nadoLockReady(od, true)) return;
    const b = btcInfo(od); if (!b) return alertBar(LT("btcDeriving", "Still deriving the Bitcoin address — try again in a second."));
    await uiPrompt({ title: LT("btcSendT", "Send exactly {a} to", { a: `${od.wamt} ${coinOf(od)}` }), body: LT("btcSendB", "From any Bitcoin wallet. The row updates itself once the coin confirms."), value: b.addr, confirmText: LT("sDone", "Done") });
    return;
  }
  if (what === "nadorefund") {                          // the L1 HTLC refund: an L1 tx signed by the wallet
    const hid = od.hid || (keptLock(od) || {}).hid;
    if (!hid) return alertBar(LT("rfNoLock", "No NADO lock is recorded on this order."));
    if (dapp.htlcRefund) return dapp.htlcRefund({ htlcId: hid }, { otc: o, phase: "htlc_refund" });
    return alertBar(LT("rfWallet", "Reclaim the NADO lock from your wallet's Swap tab (lock {h}…).", { h: hid.slice(0, 12) }));
  }
  if (what === "release") {
    // INVARIANT: a released order goes back on the book under the same secret, so read both chains again first
    SWAP[o] = null;
    const now = await probeSwap(od), mine = (await ownLock(od)) || (await findOwnLock(od));
    if (now.foreign !== "none" || od.hid || mine || mine === null) return alertBar(LT("relLocked", "A lock may still exist for this order, so it stays as it is. Take your coins back first, then release it."));
    if (!await uiConfirm({ title: LT("relTitle", "Release order #{o}?", { o }),
      // INVARIANT: a buy order closes when it is released (contract: release), because its coin lock would share the secret
      body: od.kind === OTC_BID ? LT("relBodyBuy", "The taker never locked, so their fill ends and this order closes. Post a new one whenever you like: it gets a secret of its own.") : LT("relBody", "The taker never locked, so their fill ends and the order goes back on the book for anyone to take."),
      rows: [{ k: LT("rowOrder", "Order"), v: terms }], confirmText: LT("relOk", "Release"), cancelText: LT("notNow", "Not now") })) return;
    return dapp.call("release", [o], null, LT("callRelease", "Releasing #{o}…", { o }), { otc: o }, { cid: OTC_CID });
  }
  if (what === "nadoclaim") {
    // The NADO leg pays out through an L1 htlc_claim, not through this contract. ASK: the taker claims once
    // the maker revealed the secret on the foreign chain. BID: the maker claims with their own secret — and
    // that reveal is what lets the taker claim the foreign leg.
    const sells = od.kind === OTC_ASK;
    if (dapp.me !== (sells ? od.taker : od.maker)) return alertBar(LT("ncNotYours", "The NADO side of this swap is not yours to claim."));
    let s = await otcKnownSecret(od);
    if (!s && sells) {
      alertBar(LT("lookup", "Looking up the revealed secret on {c}…", { c: coinOf(od) }));
      const ch = chainOf(od);
      s = ch === "btc" ? await btcFoundSecret(od) : ch === "eth" ? await ethFoundSecret(od) : ch === "sol" ? await solFoundSecret(od) : null;
    }
    // A DEX IS FOR PEOPLE (2026-12-20, a real buyer was asked to "Paste the swap secret"; the operator: "plain and simple").
    // INVARIANT: nobody is ever asked to type a secret. The page finds it on chain or says plainly that it is not time yet.
    if (!s) return alertBar(sells ? LT("swapNotYet", "Not yet — the other side has not collected their {c}. This finishes by itself; keep this page open.", { c: coinOf(od) })
                                  : LT("pNoSecret", "Your swap secret is not in this browser — restore it from your backup"));
    if ((await sha256Hex(s)) !== od.hsha) return;
    const h = await nadoHtlc(od);
    if (!h) return alertBar(LT("lockUnread", "The NADO lock could not be read right now. Nothing was sent. Try again in a minute."));
    if (!sells && !await nadoLockReady(od, false)) return;   // the first time this secret is shown to anyone
    if (h.status !== "open") return alertBar(LT("ncAlready", "That NADO lock is already {s}.", { s: htlcStatus(h.status) }));
    if (!sells && Number(od.expf) && Math.floor(Date.now() / 1000) > Number(od.expf) - 7200)
      return alertBar(LT("ncTooLate", "Too close to your own foreign deadline — claiming now reveals the secret while the taker may no longer have time to claim your lock."));
    dapp.htlcClaim({ htlcId: od.hid, preimage: s, minAmount: sells ? null : od.namtRaw.toString() }, { otc: o, phase: "htlc_claim" });
    return;
  }
  if (what === "nadobind") {
    const id = (keptLock(od) || {}).hid || ((await uiPrompt({ title: LT("bindTitle", "Record your NADO lock"),
      body: LT("bindBody", "Paste the transaction id of the NADO lock you created, so the counterparty can find and check it."),
      placeholder: LT("txidPh", "transaction id") })) || "").trim();
    if (!/^[0-9a-f]{16,}$/.test(id)) return alertBar(LT("bindBad", "That doesn't look like a transaction id."));
    otcSaveRec(o, { bindAt: Date.now() });
    return dapp.call("bind", [o, id], null, LT("callBind", "Recording the NADO lock…"), { otc: o, phase: "bind" }, { cid: OTC_CID });
  }
  if (what === "btccopy") { const b = btcInfo(od); if (b) navigator.clipboard.writeText(b.addr).then(() => alertBar(LT("copied", "Address copied."))); return; }
  if (what === "btcverify") { btcVerifyInto(od, "btcv" + o); return; }
  if (what === "btcclaim") { btcSpendFlow(od, "claim"); return; }
  if (what === "btcrefund") { btcSpendFlow(od, "refund"); return; }
  if (what === "solfund") { if (sellsNado && !await nadoLockReady(od, true)) return; solLeg(od, "fund"); return; }
  if (what === "solclaim") { solLeg(od, "claim"); return; }
  if (what === "solrefund") { solLeg(od, "refund"); return; }
  if (what === "ethcopy") { const k = (otcRec(od.o) || {}).k; if (k) navigator.clipboard.writeText(ethAddress(k)).then(() => alertBar(LT("copied", "Address copied."))); return; }
  if (what === "ethsweep") { ethSweep(od); return; }
  if (what === "ethfund") { if (sellsNado && !await nadoLockReady(od, true)) return; ethLeg(od, "fund"); return; }
  if (what === "ethclaim") { ethLeg(od, "claim"); return; }
  if (what === "ethrefund") { ethLeg(od, "refund"); return; }
  if (what === "settle") {
    (async () => {
      let s = await otcKnownSecret(od);                 // own secret, published limbs, or the L1 claim
      if (!s && chainOf(od) === "btc") { alertBar(LT("lookup", "Looking up the revealed secret on {c}…", { c: "Bitcoin" })); s = await btcFoundSecret(od); }
      if (!s && chainOf(od) === "eth") { alertBar(LT("lookup", "Looking up the revealed secret on {c}…", { c: "Ethereum" })); s = await ethFoundSecret(od); }
      if (!s && chainOf(od) === "sol") { alertBar(LT("lookup", "Looking up the revealed secret on {c}…", { c: "Solana" })); s = await solFoundSecret(od); }
      // INVARIANT (2026-12-20): nobody is asked to paste a secret — see nadoclaim
      if (!s) return alertBar(LT("swapNotYet", "Not yet — the other side has not collected their {c}. This finishes by itself; keep this page open.", { c: coinOf(od) }));
      SWAP[o] = null;                                   // a fresh look, not an 8-second-old one (secretPublic)
      if (!secretPublic(await probeSwap(od))) return alertBar(LT("settleEarly", "Settle comes after a lock has been claimed: settling now would publish the swap secret while the other side can still take your lock without paying."));
      dapp.call("settle", [o, ...otcLimbs(s)], null, LT("callSettle", "Settling #{o}…", { o }), { otc: o }, { cid: OTC_CID });
    })();
  }
}

// ---- SWAP_INTRA limit orders (same otc contract, rendered beside the AMM) -----------------------------
// a token amount in its OWN decimals (raw = units of 10^-dec), NADO in NADO — never a raw integer on screen
const tokRawText = (asset, raw) => { const d = tokDec(asset), s = BigInt(raw).toString().padStart(d + 1, "0");
  const ip = s.slice(0, s.length - d), fp = d ? s.slice(s.length - d).replace(/0+$/, "") : ""; return fp ? ip + "." + fp : ip; };
const tokTextRaw = (asset, str) => { const [i, f = ""] = String(str || "").trim().replace(",", ".").split(".");
  if (!/^\d+$/.test(i || "0") || !/^\d*$/.test(f)) return 0n; const d = tokDec(asset);
  if (f.length > d) return -1n; return BigInt((i || "0") + f.padEnd(d, "0")); };
const limText = (asset, amtRaw) => asset !== "0" ? `${tokRawText(asset, amtRaw)} ${tokSym(asset)}` : `${rawToNado(amtRaw.toString())} NADO`;
const limSide = (asset, amtRaw) => asset !== "0"
  ? `<b>${tokRawText(asset, amtRaw)}</b> ${esc(tokSym(asset))}`
  : `<b>${rawToNado(amtRaw.toString())} NADO</b>`;
function limRow(od) {
  const me = dapp.me, mine = od.maker === me;
  const left = otcLeft(od), expired = left <= 0;
  const acts = [];
  if (od.st === 1 && !expired && mine) acts.push(`<button class="ghost" data-otc="cancel" data-o="${od.o}">${esc(LT("bCancel", "Cancel"))}</button>`);
  if (od.st === 1 && !expired && mine) acts.push(`<button class="ghost" data-otc="boost" data-o="${od.o}">${esc(LT("bTip", "Tip…"))}</button>`);
  if (od.st === 1 && !expired && !mine && me) acts.push(`<button class="primary" data-otc="fillintra" data-o="${od.o}">${esc(LT("fill", "Fill"))}</button>`);
  if (od.st === 1 && expired && mine) acts.push(`<button class="ghost" data-otc="expire" data-o="${od.o}">${esc(LT("reclaim", "Reclaim"))}</button>`);
  const pill = od.st === 1 ? (expired ? `<span class="pill warn">${esc(LT("stExpired", "expired"))}</span>` : `<span class="pill">${esc(LT("stOpen", "open"))}</span>`)
                           : `<span class="pill">${OTC_ST()[od.st] || od.st}</span>`;
  return `<div class="loan"><div class="loanmain">
      <div class="loantop">${pill} <b>#${od.o}</b> ${esc(disp(od.maker))} ${LT("limGives", "gives {a} for {b}", { a: limSide(od.gast, od.escRaw), b: limSide(od.wast, od.want) })}</div>
      <div class="loanterms small dim">${od.bnty > 0n ? esc(LT("rowTip", "+{n} NADO tip", { n: rawToNado(od.bnty.toString()) })) + " · " : ""}${od.st === 1 && !expired ? esc(LT("rowExpires", "expires in {n} {n|one:block|other:blocks} (~{t})", { n: left, t: blocksToTime(left) })) : ""}</div>
    </div><div class="loanacts">${acts.join("")}</div></div>`;
}
function renderLimits() {
  const box = $("otcLimits");
  if (!box) return;
  const me = dapp.me;
  const rows = otcOrders().filter((x) => x.kind === OTC_INTRA)
    .filter((x) => x.st === 1 || (me && x.maker === me && x.st !== 1))
    .sort((a, b) => (a.st - b.st) || (b.o - a.o)).slice(0, 40);
  box.innerHTML = rows.length ? rows.map(limRow).join("")
    : otcEmpty(esc(LT("limNone", "No limit orders yet — post one below.")));
  box.querySelectorAll("[data-otc]").forEach((el) => {
    el.onclick = (ev) => { ev.preventDefault();
      // taking an order with no wallet open starts at the wallet, not at a refusal (the row shows Buy / Sell to everyone)
      if (!dapp.me && el.getAttribute("data-otc") === "fillask" && $("hdrWallet")) return $("hdrWallet").click();
      runAction(el.tagName === "BUTTON" ? el : null, () => otcAction(el.getAttribute("data-otc"), Number(el.getAttribute("data-o")), el)); };
  });
}
async function limPost() {
  const ga = ($("limGiveAsset").value || "0").trim() || "0";
  const wa = ($("limWantAsset").value || "0").trim() || "0";
  const blocks = Math.floor(Number($("limExpiry").value || 0));
  const amt = (v, asset) => { try { return asset !== "0" ? tokTextRaw(asset, v) : BigInt(nadoToRaw((v || "").trim())); } catch (e) { return 0n; } };
  const gv = amt($("limGiveAmt").value, ga), wv = amt($("limWantAmt").value, wa);
  if (gv < 0n || wv < 0n) return alertBar(LT("limDec", "That token counts at most {n} decimal places.", { n: tokDec(gv < 0n ? ga : wa) }));
  if (gv <= 0n || wv <= 0n) return alertBar(LT("limBoth", "Enter both amounts."));
  if (ga === "0" && wa === "0") return alertBar(LT("limNadoNado", "Pick a token on one side — NADO for NADO is not a swap."));
  if (ga === wa) return alertBar(LT("limSame", "Pick two different assets."));
  if (!(blocks >= 20 && blocks <= 900000)) return alertBar(LT("expRange", "Expiry must be between 20 blocks (≈ {a}) and 900,000 blocks (≈ {b}).", { a: blocksToTime(20), b: blocksToTime(900000) }));
  const o = randId();
  let gaB, waB; try { gaB = BigInt(ga); waB = BigInt(wa); } catch (e) { return alertBar(LT("limPick", "Pick a token from the list.")); }
  if (!await uiConfirm({ title: LT("limPostT", "Post limit order"),
    body: LT("limPostB", "Your side is escrowed now and comes back if you cancel or the order expires. The first taker swaps both sides in one go."),
    rows: [{ k: LT("youGive", "You give"), v: limText(ga, gv) }, { k: LT("youGet", "You receive"), v: limText(wa, wv) }, { k: LT("rowExpiresIn", "Expires in"), v: `≈ ${blocksToTime(blocks)}` }],
    confirmText: LT("post", "Post") })) return;
  dapp.call("post_intra", [o, gaB, gv, waB, wv, (dapp.cursor || 0) + blocks],
            gv, LT("callLimPost", "Posting limit order #{o}…", { o }), { otc: o },
            gaB !== 0n ? { cid: OTC_CID, asset: ga } : { cid: OTC_CID });
}

// ===== MARKET: live price sampling + the exchange chart (dataviz: single price series, up/down color) =====
const LS_PRICES = "nado_dex_prices";
// SHARED history: a node-side sampler publishes the pool's price series, so a first-time visitor sees the
// real chart immediately instead of an empty box that only fills while their own tab stays open. The local
// samples below still add fine-grained recent points on top.
let sharedPrices = {}, sharedTrades = {};
async function refreshSharedPrices() {
  try {
    const r = await (await fetch("/static/market/prices.json", { cache: "no-store" })).json();
    if (r && r.pools) sharedPrices = r.pools;
    if (r && r.trades) sharedTrades = r.trades;
    if (r && r.ref && r.ref.usd) refUsd = r.ref;                       // the coins' dollar prices (renderNadoPrice)
  } catch (e) { /* sampler not running — the local series still works */ }
}
// THE LONG HISTORY (#185, operator 2026-11-11: "can you add at least some market history? last 24 hours is kinda
// weak"). The samples above are capped a market — a day, for a market that moves at every sample — so 1W and ALL drew one
// day. The node also keeps HOURLY CANDLES [hour, open, high, low, close, NADO] for the life of the chain
// (ops/dex_prices.py, static/market/history.json). INVARIANT: it is its own file, asked for every ten minutes — never
// folded into prices.json, which every open page fetches at every refresh and must not grow with the chain's age.
let sharedHistory = { tf: 3600, pools: {} }, histAt = 0;
async function refreshSharedHistory() {
  if (Date.now() - histAt < 600000) return;          // an hour closes once an hour
  histAt = Date.now();
  try {
    const r = await (await fetch("/static/market/history.json", { cache: "no-store" })).json();
    if (r && r.pools) sharedHistory = { tf: Number(r.tf) || 3600, pools: r.pools };
  } catch (e) { histAt = Date.now() - 540000; }       // none yet (a node that has not updated): asked again in a minute
}
let mktRange = 3600;                                 // seconds; 0 = all
let wantMarket = null;                               // a symbol from the URL, resolved once assets load
let curMode = "swap";
let modesRef = null;                                 // the mode switch, so a Markets row can open its venue
const symOfPool = (p) => tokSym(p.asset).toUpperCase();
function marketUrl(includeOrigin = true) {
  let q = "";
  if (curMode === "markets") return (includeOrigin ? location.origin + location.pathname : location.pathname) + "?mode=markets";
  if (curMode === "cross") return (includeOrigin ? location.origin + location.pathname : location.pathname)
    + "?market=" + encodeURIComponent((xMarket(xsel) || {}).coin || xsel) + "&mode=cross";
  if (sel && lastSto) { const p = poolOf(lastSto, sel); const sym = symOfPool(p);
    q = "?market=" + encodeURIComponent(sym && sym !== "TOKEN" ? sym : String(p.id)); }
  if (curMode && curMode !== "swap") q += (q ? "&" : "?") + "mode=" + curMode;
  return (includeOrigin ? location.origin + location.pathname : location.pathname) + q;
}
function syncUrl(push) {
  const url = marketUrl(false);
  if (url === location.pathname + location.search) return;
  try { history[push ? "pushState" : "replaceState"]({ m: sel, mode: curMode }, "", url); } catch (e) {}
}
function readUrl() {                                 // "?market=DEMO" (symbol) or a raw pool id; legacy ?pool=
  const q = new URLSearchParams(location.search);
  const side = q.get("side");                          // ?side=buy|sell — a "Buy NADO" link lands on that side
  if (side === "buy" || side === "sell") { setOtcSide(side === "buy" ? 2 : 1); const d = $("dir"); if (d) d.value = side === "buy" ? "n2t" : "t2n"; }
  const m = (q.get("market") || q.get("pool") || "").trim();
  if (!m) return;
  if (/^\d+$/.test(m)) sel = m; else wantMarket = m.toUpperCase();
  if (wantMarket) { const hit = xMarkets().find((m) => m.coin.toUpperCase() === wantMarket);   // a coin or token symbol names a cross-chain market
    if (hit) { xsel = hit.key; xChosen = true; if (!hit.token) wantMarket = null; } }
}
const priceStore = () => { try { return JSON.parse(localStorage.getItem(LS_PRICES) || "{}"); } catch (e) { return {}; } };
function samplePrices(sto) {
  if (!sto) return;
  const store = priceStore(), now = Date.now();
  let changed = false;
  for (const id of poolIds(sto)) {
    const p = poolOf(sto, id);
    if (p.rn <= 0n || p.rt <= 0n || p.sup <= 0n) continue;
    const price = Number(p.rt) / Number(p.rn);         // stored in pool units (the server sampler does the same); scaled on read
    const arr = store[id] || (store[id] = []);
    const last = arr[arr.length - 1];
    if (!last || last[1] !== price || now - last[0] > 30000) {       // on a move, or a 30s heartbeat
      arr.push([now, price]); changed = true;
      if (arr.length > 2000) arr.splice(0, arr.length - 2000);
    }
  }
  if (changed) { try { localStorage.setItem(LS_PRICES, JSON.stringify(store)); } catch (e) {} }
}
const unitScale = (id) => lastSto && /^\d+$/.test(String(id)) ? pScale(poolOf(lastSto, id).asset) : 1;   // pool series: units -> the token's decimals
function priceSeriesAll(id) {                          // the merged FINE series (the samples), ignoring the range buttons
  const shared = (sharedPrices[id] || []).map((x) => [x[0] * 1000, x[1]]);
  const local = priceStore()[id] || [];
  const seen = new Set(), all = [];
  const sc = unitScale(id);
  for (const pt of shared.concat(local).sort((a, b) => a[0] - b[0])) {
    const k = Math.round(pt[0] / 1000);
    if (seen.has(k)) continue;
    seen.add(k); all.push([pt[0], pt[1] * sc]);
  }
  return all;
}
/** The hours of the long history that ended before `before` (ms): each one its closing price, at the hour's end. */
function priceHistory(id, before) {
  const tf = sharedHistory.tf * 1000, sc = unitScale(id), out = [];
  for (const c of sharedHistory.pools[id] || []) {
    const t = c[0] * 1000 + tf;
    if (t >= before) break;                            // the samples take over where they begin
    out.push([t, c[4] * sc]);
  }
  return out;
}
/** When this market's record begins (ms), 0 when there is none: the oldest hour of the history or the oldest sample. */
function seriesStart(id) {
  const h = (sharedHistory.pools[id] || [])[0], f = priceSeriesAll(id)[0];
  const t = Math.min(h ? h[0] * 1000 : Infinity, f ? f[0] : Infinity);
  return Number.isFinite(t) ? t : 0;
}
function priceSeries(id) {
  const fine = priceSeriesAll(id), cut = mktRange > 0 ? Date.now() - mktRange * 1000 : 0;
  // INVARIANT (#185): a range that reaches behind the oldest sample is drawn from the hourly history — without this
  // 1W, 1M and ALL end where the samples do, a day back on a market that moves at every sample.
  const all = !fine.length || fine[0][0] > cut ? priceHistory(id, fine.length ? fine[0][0] : Infinity).concat(fine) : fine;
  return mktRange > 0 ? all.filter((x) => x[0] >= cut) : all;
}
function stats24(id, priceNow) {
  const cut = Date.now() - 86400000;
  const pts = priceSeriesAll(id).filter((x) => x[0] >= cut).map((x) => x[1]);
  if (!pts.length) return null;
  const first = pts[0], hi = Math.max(...pts, priceNow || -Infinity), lo = Math.min(...pts, priceNow || Infinity);
  return { first, hi, lo, pct: first > 0 ? ((priceNow || pts[pts.length - 1]) - first) / first * 100 : 0 };
}
const group = (s) => String(s).replace(/^(-?)(\d+)/, (m, sg, d) => sg + d.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
// Compact for tight cells (axis labels, stat tiles): 668.27B reads; 668,269,230,769.23 does not fit.
const fmtShort = (v) => { const a = Math.abs(v); if (!(a >= 1e5)) return fmtPrice(v);
  const u = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]].find(([k]) => a >= k); return (v / u[0]).toFixed(2) + u[1]; };
const fmtPrice = (v) => v > 0 && v < 1e-6 ? "< 0.000001" : group(v >= 1e15 ? v.toExponential(3) : v >= 1000 ? v.toFixed(2) : v >= 1 ? v.toFixed(4) : v.toPrecision(4));
const fmtAgo = (ts) => { const s = Math.max(0, (Date.now() - ts) / 1000); return s < 90 ? LT("agoS", "{n}s ago", { n: Math.round(s) }) : s < 5400 ? LT("agoM", "{n}m ago", { n: Math.round(s / 60) }) : s < 172800 ? LT("agoH", "{n}h ago", { n: Math.round(s / 3600) }) : LT("agoD", "{n}d ago", { n: Math.round(s / 86400) }); };

// ===== WHAT 1 NADO COSTS (#226; a user: "my brain looks at the DEX too and still can't figure out what NADO actually costs
// right now ... it would be cool if the DEX showed the price per NADO and the USD equivalent"). Every price on this page is
// "NADO per coin" — the convention of a market quoted in NADO — and nowhere did the page say the inverse, the number people
// come for. One card on top says it: 1 NADO = x COIN (≈ $y), from the deepest live main-net market, with what the figure
// is (the last trade, or the cheapest offer when nothing has traded) and how thin the market behind it is (trades, NADO on
// offer) — a price on three trades must look like a price on three trades. The dollar figure is that coin's price on public
// exchanges (median of the sources that answered), fetched by the node's price sampler (ops/dex_prices.py doc.ref), with
// its sources and age: a label, never consensus. INVARIANT: no "mid" of a one-sided book is ever called the price.
let refUsd = null;                                  // {usd: {BTC, ETH, SOL}, src: [...], at}
const STABLE = new Set(["USDC", "USDT", "DAI"]);
let npFlip = (() => { try { return localStorage.getItem("nado_dex_npflip") === "1"; } catch (e) { return false; } })();
// dollars for one unit of a coin: a stablecoin is one, the others come from the reference feed; 0 = not known
const coinUsd = (coin) => { const c = String(coin || "").toUpperCase(); return STABLE.has(c) ? 1 : refUsd && refUsd.usd ? Number(refUsd.usd[c]) || 0 : 0; };
function nadoPriceNow() {
  let best = null;
  for (const m of xMarkets()) {
    const b = bookOf(m.key), tr = xTrades(m.key);
    const depth = b.bids.concat(b.asks).reduce((a, x) => a + x.size * x.px, 0);   // NADO on offer (coin size × NADO a coin)
    if (!depth && !tr.length) continue;
    if (!best || depth + tr.length * 1e-9 > best.depth) best = { m, b, depth, tr };
  }
  if (!best) return null;
  const last = best.tr[0] ? otcPrice(best.tr[0]) : 0;                          // NADO per coin, the last settled swap
  // the middle of a TWO-SIDED book first: it is the price the market header shows, so every dollar on the page agrees with
  // it. The last trade can be days old, and it priced the page at a sixth of the book beside it (2026-12-22).
  // INVARIANT: a one-sided book has no middle — then the last swap, else the cheapest offer, else the best bid
  const mid = best.b.bb && best.b.ba ? best.b.mid : 0;
  const npc = mid || last || best.b.ba || best.b.bb;
  if (!(npc > 0)) return null;
  const coin = String(best.m.coin || "").toUpperCase();
  const cUsd = coinUsd(coin);
  return { m: best.m, coin, perNado: 1 / npc, npc, usd: cUsd ? cUsd / npc : 0, cUsd, basis: mid ? "mid" : last ? "trade" : best.b.ba ? "ask" : "bid",
           trades: best.tr.length, depth: best.depth };
}
// ONE NOTATION FOR EVERY AMOUNT: a point before the decimals, commas between thousands, whatever the browser's language —
// the coin amounts beside these are written that way, and a Polish browser showed "0.0006476 ETH ≈ $0,992" (operator 2026-12-24).
// INVARIANT: a price or an amount is never formatted with the browser's own locale.
const sig3 = (x) => x >= 1000 ? group(x.toFixed(0)) : Number(x.toPrecision(3)).toLocaleString("en-US", { maximumSignificantDigits: 3, maximumFractionDigits: 12 });
const usdFmt = (x) => x >= 1 ? "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "$" + Number(x.toPrecision(3)).toLocaleString("en-US", { maximumSignificantDigits: 3, maximumFractionDigits: 8 });
function renderNadoPrice() {
  const el = $("nadoPrice"); if (!el) return;
  const p = nadoPriceNow();
  if (!p) { el.hidden = true; return; }
  const main = npFlip ? `1 ${esc(p.coin)} = ${esc(sig3(p.npc))} NADO` : `1 NADO = ${esc(sig3(p.perNado))} ${esc(p.coin)}`;
  const usd = p.usd ? `≈ ${esc(usdFmt(npFlip ? p.cUsd : p.usd))}` : "";
  const basis = p.basis === "mid" ? LT("npMid", "middle of the order book") : p.basis === "trade" ? LT("npLast", "last trade") : p.basis === "ask" ? LT("npAsk", "no trade yet — cheapest offer") : LT("npBid", "no trade yet — best bid");
  const sub = [basis, LT("npTrades", "{n} {n|one:trade|other:trades}", { n: p.trades }),
               LT("npDepth", "{n} NADO on offer", { n: group(Math.round(p.depth)) }), LT("npMkt", "{c} market", { c: p.coin })].join(" · ");
  let ref = "";
  if (p.usd && !STABLE.has(p.coin) && refUsd) {
    const ageMin = Math.max(0, Math.round((Date.now() / 1000 - Number(refUsd.at || 0)) / 60));
    ref = LT("npRef", "$ figure: {c} ≈ {u} on {src}, {m} min ago — a label, not a NADO market", { c: p.coin, u: usdFmt(p.cUsd), src: (refUsd.src || []).join(", "), m: ageMin });
  }
  el.innerHTML = `<div class="np-top"><span class="np-main">${main}</span>${usd ? `<span class="np-usd">${usd}</span>` : ""}`
    + `<button class="ghost np-flip" id="npFlip" title="${esc(LT("npFlipT", "Show the price the other way round"))}">⇄</button></div>`
    + `<div class="np-sub">${esc(sub)}</div>${ref ? `<div class="np-ref">${esc(ref)}</div>` : ""}`;
  $("npFlip").onclick = () => { npFlip = !npFlip; try { localStorage.setItem("nado_dex_npflip", npFlip ? "1" : "0"); } catch (e) {} renderNadoPrice(); };
  el.hidden = false;
}
// ---- the Markets tab: one table, both venues, sortable, click-through -------------------------------
const vol24 = (key) => (sharedTrades[key] || []).filter((t) => t[0] * 1000 >= Date.now() - 86400000).reduce((a, t) => a + Number(t[1] || 0), 0);
const trades24 = (key) => (sharedTrades[key] || []).filter((t) => t[0] * 1000 >= Date.now() - 86400000).length;
let mtSort = (() => { try { return JSON.parse(localStorage.getItem("nado_dex_mtsort") || "null") || { k: "liq", d: -1 }; } catch (e) { return { k: "liq", d: -1 }; } })();
const tokIni = (n) => String(n || "").split("/")[0].trim().replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "?";
// the stats strip under the app bar: every market on both venues, summed
function renderTicker() {
  const el = $("dexTicker"); if (!el) return;
  let rows = [];
  try { rows = marketRows(); } catch (e) { return; }
  const live = rows.filter((r) => r.price > 0).length;
  const liq = rows.reduce((a, r) => a + (Number(r.liq) || 0), 0), vol = rows.reduce((a, r) => a + (Number(r.vol) || 0), 0);
  const f = (x) => x >= 1e6 ? (x / 1e6).toFixed(2) + "M" : x >= 1e3 ? (x / 1e3).toFixed(1) + "k" : x.toFixed(x >= 100 ? 0 : 2);
  const money = (x) => { const u = nadoUsdNow(); return u ? esc(usdFmt(x * u)) : `${f(x)}<small>NADO</small>`; };
  el.innerHTML = [[LT("st24Vol", "24h volume"), money(vol)], [LT("tkLiq", "Total liquidity"), money(liq)],
                  [LT("mtsTitle", "Markets"), `${rows.length}<small>${esc(LT("tkLive", "{n} live", { n: live }))}</small>`], [LT("stFee", "Swap fee"), `0.30%<small>${esc(LT("tkToLps", "to LPs"))}</small>`]]
    .map(([l, v]) => `<div><div class="l">${esc(l)}</div><div class="v">${v}</div></div>`).join("");
  el.hidden = false;
}
// ================= THE BOARD: every market, its candles and its trades (Dexscreener-style) ====================
// "a DEX price/chart dashboard like Dexscreener" (operator, 2026-11-07). The numbers come from the exec node's trade
// index (execnode/dex_trades.py: /exec/dex_stats, /exec/dex_candles, /exec/dex_trades) — EXACT trades from the
// contract's own state, finalized blocks only, so a trade shows there ~5 minutes after it lands; the live spot (read
// from the pool every 3 s) closes the newest candle meanwhile. Before the index existed, the node's 30-s price samples
// (prices.json) are all there is: they draw price-only candles and the estimated volume, and the note says so.
// PRICES ARE NADO PER COIN everywhere on the board — the AMM used to read "tokens per NADO" while the cross-chain book
// read NADO per coin, under one "Price (NADO)" header.
const IX = { on: null, stats: {}, statsAt: 0, now: 0, candles: {}, trades: {} };
const TFS = [[60, "1m"], [300, "5m"], [900, "15m"], [3600, "1h"], [14400, "4h"], [86400, "1D"]];
let ixTf = (() => { const v = Number(lpRead("nado_dex_tf", 300)); return TFS.some(([t]) => t === v) ? v : 300; })();
async function ixGet(path) {
  const r = await fetch(base() + "/exec/" + path + (path.includes("?") ? "&" : "?") + "ns=" + dapp.ns + "&cid=" + CID, { cache: "no-store" });
  return r.ok ? r.json() : null;
}
async function ixStats() {
  if (Date.now() - IX.statsAt < 15000) return;
  IX.statsAt = Date.now();
  // an exec node without the index (older, or opted out) answers 404 or enabled:false — both read "no index here"
  try { const r = await ixGet("dex_stats"); IX.on = !!(r && r.enabled); IX.stats = (r && r.pools) || {}; IX.now = (r && r.now) || 0; } catch (e) {}
}
async function ixFetch(kind, pid, q) {               // candles / trades of one pool, cached 15 s per (pool, query)
  const key = kind + ":" + pid + ":" + q, c = IX[kind][key];
  if (c && Date.now() - c.at < 15000) return c.rows;
  IX[kind][key] = { at: Date.now(), rows: c ? c.rows : null };
  try {
    const r = await ixGet(kind === "candles" ? `dex_candles?pid=${pid}&tf=${q}&limit=300` : `dex_trades?pid=${pid}&limit=${q}`);
    IX[kind][key].rows = !r ? [] : kind === "candles" ? r.candles || [] : r.trades || [];   // never a spinner forever
  } catch (e) {}
  return IX[kind][key].rows;
}
// a coin's price from a (pn, pt) spot: NADO-units per coin-unit over the coin's scale = NADO per whole coin
const pxOf = (pn, pt, asset) => (pt ? Number(pn) / Number(pt) / pScale(asset) : 0);
const nadoPerTok = (p) => (p.rt > 0n ? Number(p.rn) / Number(p.rt) / pScale(p.asset) : 0);
const tokSupply = (asset) => { const m = tokMeta(asset); return m ? Number(m.supply || 0) / 10 ** (m.dec || 0) : 0; };
const unitsNado = (u) => Number(u) / 100;                            // contract UNITs -> NADO (display)
const unitsTok = (u, asset) => Number(u) * 1e8 / 10 ** tokDec(asset);
function ixChange(pid, w, now, asset) {                              // % over a window, from the index; null = unknown
  const s = IX.stats[String(pid)], then = s && s[w] && s[w].then;
  if (!then || !now) return null;
  const p0 = pxOf(then[0], then[1], asset);
  return p0 > 0 ? (now / p0 - 1) * 100 : null;
}
const fmtAge = (ts) => { const s = Math.max(0, Date.now() / 1000 - ts);
  return s < 3600 ? Math.max(1, Math.round(s / 60)) + LT("ageM", "m") : s < 172800 ? Math.round(s / 3600) + LT("ageH", "h") : Math.round(s / 86400) + LT("ageD", "d"); };
const shortAddr = (a) => (a ? String(a).slice(0, 6) + "…" + String(a).slice(-4) : "—");

// ---- the Markets tab: one table, both venues and the launches, sortable, click-through -------------------------
// EXPLORE'S COLUMNS (#234 — Uniswap's token table: # · token · price · 1H · 1D · FDV · volume · 1D chart): the
// counts a trader scans, money in dollars when NADO has a dollar price, and a 24-hour sparkline. "#" and the chart do not sort.
// "ALL COLUMNS" (Uniswap's column control) brings back the Dexscreener board the operator asked for on 2026-11-07 — age,
// txns (buys / sells), makers, 5M · 1H · 6H · 24H — remembered per browser.
let mtAll = (() => { try { return localStorage.getItem("nado_dex_mtall") === "1"; } catch (e) { return false; } })();
const MT_COLS = () => mtAll ? [
  ["idx", "#"], ["name", LT("exToken", "Token")], ["price", LT("exPrice", "Price")], ["age", LT("mtAge", "Age")], ["txns", LT("mtTxns", "Txns")],
  ["vol", LT("mtVol", "Volume")], ["makers", LT("mtMakers", "Makers")], ["m5", "5M"], ["h1", "1H"], ["h6", "6H"], ["h24", "24H"],
  ["liq", LT("mtLiq", "Liquidity")], ["fdv", "FDV"], ["spark", LT("exChart", "1D chart")],
] : [
  ["idx", "#"], ["name", LT("exToken", "Token")], ["price", LT("exPrice", "Price")], ["h1", "1H"], ["h24", "1D"],
  ["fdv", "FDV"], ["vol", LT("mtVol", "Volume")], ["liq", LT("mtLiq", "Liquidity")], ["spark", LT("exChart", "1D chart")],
];
const MT_NOSORT = new Set(["idx", "spark"]);
// a market's last 24 h as NADO per coin, from the samples (AMM pools; the launch curves and the cross-chain book have none)
function spark24(r) {
  if (r.venue !== "swap") return [];
  const since = Date.now() - 86400000;
  return priceSeriesAll(r.key).filter((x) => x[0] >= since && x[1] > 0).map((x) => 1 / x[1]);
}
function sparkSvg(pts, w = 96, h = 30) {
  if (pts.length < 2) return "";
  const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || hi || 1, n = pts.length - 1;
  const d = pts.map((v, i) => (i ? "L" : "M") + (i / n * w).toFixed(1) + "," + (h - 2 - (v - lo) / span * (h - 4)).toFixed(1)).join("");
  const up = pts[pts.length - 1] >= pts[0];
  return `<svg class="spark ${up ? "up" : "dn"}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
// a row's coin, drawn as every other coin on the page is (tokMark): a cross-chain row is named by the other coin
const rowMark = (r) => tokMark(r.unit || String(r.name).split(" / ")[0]);
const pxCell = (r) => { const u = r.unit ? r.price * coinUsd(r.unit) : nadoUsdNow();   // a cross-chain row: ITS price in dollars
  if (!(r.price > 0)) return `<td class="dim">—</td>`;
  // a cross-chain row is 1 NADO in the coin (xpx): its dollar line is what 1 NADO is worth
  if (r.unit) return `<td>${u ? esc(usdFmt(u)) + `<div class="small dim">` : ""}${esc(fmtShort(r.price))} ${esc(r.unit)}${u ? "</div>" : ""}</td>`;
  return u ? `<td>${esc(usdFmt(r.price * u))}<div class="small dim">${esc(fmtShort(r.price))} NADO</div></td>` : `<td>${esc(fmtShort(r.price))} NADO</td>`; };
const moneyCell = (v) => (v > 0 ? `<td>${esc(usdOrNado(v))}</td>` : `<td class="dim">—</td>`);
// TRENDING (Uniswap's four cards): the markets with the most 24-h volume, each with its sparkline. INVARIANT: a market
// nobody traded in 24 hours is not trending; with none the row hides
function renderTrending(rows) {
  const el = $("mtTrending"); if (!el) return;
  const live = rows.filter((r) => r.price > 0 && (Number(r.vol) > 0 || Number(r.txns) > 0));
  const pick = live.slice().sort((a, b) => (Number(b.vol) || 0) - (Number(a.vol) || 0) || Math.abs(b.h24 || 0) - Math.abs(a.h24 || 0)).slice(0, 4);
  el.innerHTML = pick.map((r) => {
    const ch = r.h24 == null || Number.isNaN(r.h24) ? "" : `<span class="${r.h24 >= 0 ? "up" : "dn"}">${r.h24 >= 0 ? "▲" : "▼"} ${Math.abs(r.h24).toFixed(2)}%</span>`;
    return `<button type="button" class="tcard" data-venue="${r.venue}" data-key="${esc(r.key)}">
      <span class="tok" aria-hidden="true">${rowMark(r)}</span><span class="tid"><b>${esc(r.sub || r.name)}</b><small>${esc(r.name.split(" / ")[0])} ${ch}</small></span>
      ${sparkSvg(spark24(r), 80, 30)}</button>`; }).join("");
  el.querySelectorAll(".tcard").forEach((b) => { b.onclick = () => mtGo(b); });
  el.hidden = !pick.length;
  const h = el.previousElementSibling; if (h && h.classList.contains("ex-h")) h.hidden = !pick.length;
}
function mtGo(tr) {
  const v = tr.dataset.venue, k = tr.dataset.key;
  if (v === "swap") sel = k; else if (v === "launch") lpSel = k; else { xsel = k; xChosen = true; }
  modesRef && modesRef.set(v);                     // onChange → curMode, URL, render
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function marketRows() {
  const rows = [];
  const ids = lastSto ? Object.keys(_m(lastSto, "ast") || {}) : [];
  for (const id of ids) {
    const kind = Number((_m(lastSto, "kind") || {})[id] || 0), c = curveOf(lastSto, id);
    const live = kind === 1 ? c.ct > 0n : livePool(c);
    if (!live) continue;
    const price = kind === 1 ? lpPrice(c) : nadoPerTok(c), s = IX.stats[String(id)];
    let vol = s ? unitsNado(s.h24.volume) : null, txns = s ? s.h24.buys + s.h24.sells : null, h24 = ixChange(id, "h24", price, c.asset);
    if (!s && kind !== 1) {                                         // no index yet: the samples' estimate (tokens/NADO, inverted)
      const st = stats24(c.id, midPrice(c)); h24 = st ? (1 / (1 + st.pct / 100) - 1) * 100 : null;
      vol = vol24(String(c.id)) || null; txns = trades24(String(c.id)) || null;
    }
    rows.push({ venue: kind === 1 ? "launch" : "swap", key: String(id), kind, name: `${tokSym(c.asset)} / NADO`, sub: tokName(c.asset),
      price, age: s && s.created ? s.created : null, txns, buys: s ? s.h24.buys : null, sells: s ? s.h24.sells : null, vol,
      makers: s ? s.makers : null, m5: ixChange(id, "m5", price, c.asset), h1: ixChange(id, "h1", price, c.asset),
      h6: ixChange(id, "h6", price, c.asset), h24,
      liq: kind === 1 ? unitsNado(c.cn) : unitsNado(c.rn * 2n), fdv: price * tokSupply(c.asset) || null });
  }
  for (const m of xMarkets()) {
    const b = bookOf(m.key), st = xStats24(XKEY(m.key), b.mid);
    const open = b.bids.concat(b.asks);
    const liq = open.reduce((a, x) => a + Number(x.od.namtRaw) / 1e10, 0);
    if (!open.length && !vol24(XKEY(m.key)) && m.token) continue;          // a token book nobody has used yet
    rows.push({ venue: "cross", key: m.key, name: `NADO / ${m.coin}`, sub: m.label, unit: m.coin, blocked: !!xMarketBlocker(m),
      // txns are SETTLED swaps (the sampler counts each order once at SETTLED) — an open order is not a trade
      price: xpx(b.mid), age: null, txns: trades24(XKEY(m.key)) || null, vol: vol24(XKEY(m.key)) || null, makers: null,
      m5: null, h1: null, h6: null, h24: st && b.mid && trades24(XKEY(m.key)) ? st.pct : null, liq, fdv: null });
  }
  return rows;
}
const pctCell = (v) => (v == null || Number.isNaN(v) ? `<td class="dim">—</td>`
  : Math.abs(v) < 0.005 ? `<td>0.00%</td>`                                     // flat: never "-0.00%"
  : `<td class="${v > 0 ? "up" : "dn"}">${(v >= 0 ? "+" : "") + (Math.abs(v) >= 1000 ? fmtShort(v) : v.toFixed(2))}%</td>`);
function renderMarkets() {
  const head = $("mtHead"), body = $("mtBody");
  if (!head || !body || curMode !== "markets") return;
  const cols = MT_COLS();
  if (!cols.some(([k]) => k === mtSort.k) || MT_NOSORT.has(mtSort.k)) mtSort = { k: "liq", d: -1 };   // a remembered column that left
  const allB = $("mtAll"); if (allB) { allB.setAttribute("aria-pressed", String(mtAll)); allB.onclick = () => { mtAll = !mtAll; try { localStorage.setItem("nado_dex_mtall", mtAll ? "1" : "0"); } catch (e) {} renderMarkets(); }; }
  head.innerHTML = `<tr>${cols.map(([k, l]) => `<th data-k="${k}" class="c-${k}${mtSort.k === k ? " on" : ""}${MT_NOSORT.has(k) ? " ns" : ""}" aria-sort="${mtSort.k === k ? (mtSort.d > 0 ? "ascending" : "descending") : "none"}">${mtSort.k === k ? (mtSort.d > 0 ? "↑ " : "↓ ") : ""}${esc(l)}</th>`).join("")}</tr>`;
  head.querySelectorAll("th:not(.ns)").forEach((th) => { th.onclick = () => {
    const k = th.dataset.k; mtSort = { k, d: mtSort.k === k ? -mtSort.d : (k === "name" ? 1 : -1) };
    try { localStorage.setItem("nado_dex_mtsort", JSON.stringify(mtSort)); } catch (e) {}
    renderMarkets(); }; });
  const q = (($("mtSearch") || {}).value || "").trim().toLowerCase();
  let rows = marketRows().filter((r) => !q || r.name.toLowerCase().includes(q) || (r.sub || "").toLowerCase().includes(q));
  const nul = (v) => v == null || Number.isNaN(v);
  const later = (r) => (r.blocked ? 1 : 0);     // markets not open yet stay below the ones you can use
  rows.sort((a, b) => { if (later(a) !== later(b)) return later(a) - later(b);
    const k = mtSort.k, av = k === "age" && a.age ? -a.age : a[k], bv = k === "age" && b.age ? -b.age : b[k];
    if (k === "name") return mtSort.d * String(av).localeCompare(String(bv));
    if (nul(av) && nul(bv)) return 0; if (nul(av)) return 1; if (nul(bv)) return -1;          // "—" always sinks
    return mtSort.d * (Number(av) - Number(bv)) || String(a.name).localeCompare(String(b.name)); });
  if (!lastSto && !otcSto) { body.innerHTML = `<tr><td colspan="${cols.length}" class="dim"><span class="spin"></span> ${esc(LT("mtLoading", "Loading markets…"))}</td></tr>`; return; }
  const venue = (r) => r.venue === "swap" ? (r.kind === 2 ? LT("vGrad", "graduated") : "AMM") : r.venue === "launch" ? LT("vLaunch", "launch") : LT("vCross", "cross-chain");
  renderTrending(rows);
  // one cell per column, by key: the same row reads right in either column set, and the phone keys its list on c-<key>
  const cell = (k, r, i) => {
    switch (k) {
      case "idx": return `<td>${i + 1}</td>`;
      case "name": return `<td><span class="tok" aria-hidden="true">${rowMark(r)}</span><span><span class="mname">${esc(r.sub || r.name)}</span><span class="venue">${esc(venue(r))}</span>${r.blocked ? `<span class="venue">${esc(LT("vSoon", "soon"))}</span>` : ""}<div class="small dim" style="font-weight:400">${esc(r.name)}</div></span></td>`;
      case "price": return pxCell(r);
      case "age": return r.age ? `<td>${esc(fmtAge(r.age))}</td>` : `<td class="dim">—</td>`;
      case "txns": return r.txns ? `<td>${r.txns}${r.buys != null ? `<div class="small"><span class="up">${r.buys}</span>/<span class="dn">${r.sells}</span></div>` : ""}</td>` : `<td class="dim">—</td>`;
      case "makers": return r.makers ? `<td>${r.makers}</td>` : `<td class="dim">—</td>`;
      case "vol": case "liq": case "fdv": return moneyCell(r[k]);
      case "spark": return `<td>${sparkSvg(spark24(r))}</td>`;
      default: return pctCell(r[k]);                                  // m5 · h1 · h6 · h24
    }
  };
  body.innerHTML = rows.length ? rows.map((r, i) => `<tr class="mrow" data-venue="${r.venue}" data-key="${esc(r.key)}" tabindex="0" role="link" aria-label="${esc(LT("mtOpen", "Open {m}", { m: r.name }))}">
      ${cols.map(([k]) => cell(k, r, i).replace(/^<td( class="([^"]*)")?/, (_, __, c) => `<td class="c-${k}${c ? " " + c : ""}"`)).join("")}</tr>`).join("")
    : `<tr><td colspan="${cols.length}" class="dim">${esc(q ? LT("mtNoMatch", "No market matches that.") : LT("mtNone", "No markets yet."))}</td></tr>`;
  const go = mtGo;
  body.querySelectorAll("tr.mrow").forEach((tr) => { tr.onclick = () => go(tr); tr.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(tr); } }; });
  const note = $("mtNote");
  if (note) note.textContent = IX.on
    ? LT("mtNoteIx", "Prices are NADO per coin. Txns, volume, makers and the % changes are exact, from every trade this node indexed (finalized blocks: the newest trades appear about 5 minutes after they land). Liquidity = pool value, or NADO raised on a launch curve. FDV = price × supply.")
    : LT("mtNoteEst", "Prices are NADO per coin. This node keeps no trade index, so volume is estimated from reserve moves sampled every 30 s. Liquidity = pool value, or NADO raised on a launch curve. FDV = price × supply.");
}

// ---- candles: OHLC bodies, wicks and a volume band, crosshair + tooltip ------------------------------------------
// The index's candles (NADO-units per coin-unit) scaled to NADO per coin; the live spot closes the newest candle; with
// no index history, the 30-s samples (tokens per NADO, inverted) make price-only candles.
function candlesFor(pid, asset, spot, kind) {
  const tf = ixTf, now = Math.floor(Date.now() / 1000), sc = pScale(asset);
  const rows = IX.candles["candles:" + pid + ":" + tf];
  let cs = (rows && rows.rows || []).map((c) => [c[0], c[1] / sc, c[2] / sc, c[3] / sc, c[4] / sc, unitsNado(c[5]), c[6], c[7]]);
  if (cs.length < 2 && kind !== 1) {                                   // the samples, before the index existed
    const pts = priceSeriesAll(pid).filter((x) => x[1] > 0).map((x) => [Math.floor(x[0] / 1000), 1 / x[1]]);
    const byT = new Map();
    for (const [t, v] of pts) { const b = t - t % tf, c = byT.get(b);
      if (!c) byT.set(b, [b, v, v, v, v, 0, 0, 0]); else { c[2] = Math.max(c[2], v); c[3] = Math.min(c[3], v); c[4] = v; } }
    const sam = [...byT.values()].sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sam.length; i++) { sam[i][1] = sam[i - 1][4]; sam[i][2] = Math.max(sam[i][2], sam[i][1]); sam[i][3] = Math.min(sam[i][3], sam[i][1]); }
    if (sam.length > cs.length) cs = sam.slice(-300);
  }
  if (spot > 0) {
    const b = now - now % tf, last = cs[cs.length - 1];
    if (last && last[0] === b) { last[2] = Math.max(last[2], spot); last[3] = Math.min(last[3], spot); last[4] = spot; }
    else if (!last || Math.abs(last[4] - spot) / spot > 1e-9 || cs.length < 2) {
      const o = last ? last[4] : spot; cs.push([b, o, Math.max(o, spot), Math.min(o, spot), spot, 0, 0, 0]);
    }
  }
  return cs;
}
// THE CHART IS TRADINGVIEW'S OPEN-SOURCE LIGHTWEIGHT CHARTS (Apache-2.0, static/vendor/lightweight-charts.mjs, 5.3.0) —
// operator 2026-12-13: "no candles? this is still extremely laughable … start with some opensource trading platform
// template". The hand-drawn SVG had no time axis, no zoom, no pan and a fixed width; this is the chart most DEXs ship.
// Loaded on first draw only, so the page's first paint does not wait on it.
let _lwc = null;
const lwcLib = () => _lwc || (_lwc = import("./vendor/lightweight-charts.mjs"));
const cssVar = (n, d) => { try { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d; } catch (e) { return d; } };
function renderCandles(svgId, ttId, emptyId, cs) {
  const svg = $(svgId), empty = $(emptyId);
  if (!svg) return;
  const wrap = svg.parentElement;
  wrap.classList.toggle("empty", cs.length < 2);
  svg.style.display = "none"; svg._cs = null;
  if (cs.length < 2) {
    if (wrap._lwc) wrap._lwc.host.style.display = "none";
    if (empty) { empty.classList.remove("hidden"); empty.textContent = LT("cEmpty", "No trades to chart yet — candles appear as this market trades."); }
    return;
  }
  if (empty) empty.classList.add("hidden");
  lwcLib().then((L) => lwcDraw(L, wrap, cs)).catch((e) => console.warn("chart:", e));
}
function lwcDraw(L, wrap, cs) {
  const up = cssVar("--up", "#22c58b"), dn = cssVar("--dn", "#ff5c5c"), a35 = (c) => /^#[0-9a-f]{6}$/i.test(c) ? c + "59" : c;
  let v = wrap._lwc;
  if (!v) {
    const host = document.createElement("div"), leg = document.createElement("div");
    host.className = "lwc"; leg.className = "lwc-leg"; wrap.append(host, leg);
    // THE AXIS READS LIKE LAUNCHY'S ($410.0K, not 17,500.00) and labels nothing below zero (#234: "-2,500" under a market
    // whose every price is positive — the scale's bottom margin, not a price). The library's ONE formatter, so it rules.
    const axis = (x) => { const a = Math.abs(x); return x < 0 ? "" : a >= 1e9 ? (x / 1e9).toFixed(1) + "B" : a >= 1e6 ? (x / 1e6).toFixed(1) + "M"
      : a >= 1e4 ? (x / 1e3).toFixed(1) + "K" : fmtPrice(x).replace(/\.0+$/, ""); };   // the price tag keeps 1,492.54
    const chart = L.createChart(host, { autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, textColor: cssVar("--faint", "#8b949e"), fontSize: 11,
                fontFamily: cssVar("--sans", "system-ui, sans-serif"), attributionLogo: true },
      grid: { vertLines: { color: "rgba(139,148,158,.08)" }, horzLines: { color: "rgba(139,148,158,.08)" } },
      rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      crosshair: { mode: 0 }, localization: { priceFormatter: axis } });
    const candle = chart.addSeries(L.CandlestickSeries, { upColor: up, downColor: dn, wickUpColor: up, wickDownColor: dn,
      borderVisible: false, priceFormat: { type: "custom", formatter: axis, minMove: 1e-12 },
      autoscaleInfoProvider: (orig) => { const r = orig(); if (r && r.priceRange) r.priceRange.minValue = Math.max(0, r.priceRange.minValue); return r; } });
    candle.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });
    const vol = chart.addSeries(L.HistogramSeries, { priceScaleId: "", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    v = wrap._lwc = { host, leg, chart, candle, vol, key: "", byT: new Map() };
    // the legend, as on TradingView: the hovered candle's O H L C and volume, the newest one otherwise
    chart.subscribeCrosshairMove((p) => lwcLegend(v, p && p.time != null ? v.byT.get(p.time) : null));
  }
  v.host.style.display = "";
  const seen = new Set(), rows = cs.filter((c) => !seen.has(c[0]) && seen.add(c[0]));   // one candle a period, ascending
  v.byT = new Map(rows.map((c) => [c[0], c]));
  v.candle.setData(rows.map((c) => ({ time: c[0], open: c[1], high: c[2], low: c[3], close: c[4] })));
  v.vol.setData(rows.some((c) => c[5] > 0) ? rows.map((c) => ({ time: c[0], value: c[5] || 0,
    color: a35(c[4] >= c[1] ? up : dn) })) : []);
  // a new market or a new period refits; the 3-second refresh of the same one keeps where the person zoomed to
  const key = rows[0][0] + ":" + (rows[1][0] - rows[0][0]);
  if (v.key !== key) { v.key = key; v.chart.timeScale().fitContent(); }
  lwcLegend(v, null);
}
function lwcLegend(v, c) {
  c = c || v.byT.get([...v.byT.keys()].pop());
  if (!c) { v.leg.textContent = ""; return; }
  const cl = c[4] >= c[1] ? "up" : "dn", f = (x) => `<b class="${cl}">${esc(fmtPrice(x))}</b>`;
  v.leg.innerHTML = `<span class="ohl">O ${f(c[1])} H ${f(c[2])} L ${f(c[3])} </span>C ${f(c[4])}`
    + (c[5] ? ` <span class="dim">${esc(LT("cVol", "Vol {v} NADO · {b} buys / {s} sells", { v: fmtShort(c[5]), b: c[6], s: c[7] }))}</span>` : "");
}
function tfButtons(id, onPick) {
  const el = $(id); if (!el) return;
  const sig = TFS.map(([t]) => t).join() + ":" + ixTf;
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  el.innerHTML = TFS.map(([t, l]) => `<button data-tf="${t}" class="${t === ixTf ? "on" : ""}" aria-pressed="${t === ixTf}">${l}</button>`).join("");
  el.querySelectorAll("button").forEach((b) => { b.onclick = () => { ixTf = Number(b.dataset.tf); lpWrite("nado_dex_tf", ixTf); onPick(); }; });
}
// ---- recent trades: the newest the index holds, with who and at what price -------------------------------------
function renderTrades(boxId, pid, asset, sym) {
  const box = $(boxId); if (!box) return;
  const rows = IX.trades["trades:" + pid + ":40"];
  const list = rows && rows.rows;
  if (IX.on === false) { box.innerHTML = `<p class="small dim">${esc(LT("tOff", "This node keeps no trade index, so it cannot list trades."))}</p>`; return; }
  if (!list) { box.innerHTML = `<p class="small dim"><span class="spin"></span></p>`; return; }
  if (!list.length) { box.innerHTML = `<p class="small dim">${esc(LT("tNone", "No trades indexed yet."))}</p>`; return; }
  const lbl = { buy: LT("tBuy", "Buy"), sell: LT("tSell", "Sell"), add: LT("tAdd", "Add"), remove: LT("tRemove", "Remove"), launch: LT("tLaunch", "Launch"), graduate: LT("tGrad", "Graduated") };
  box.innerHTML = `<div class="mtwrap"><table class="mt-table trades"><thead><tr><th>${esc(LT("tTime", "Time"))}</th><th>${esc(LT("tType", "Type"))}</th><th>${esc(LT("mtPrice", "Price (NADO)"))}</th><th>NADO</th><th>${esc(sym)}</th><th>${esc(LT("tMaker", "Maker"))}</th></tr></thead><tbody>`
    + list.map((t) => { const cl = t.side === "buy" || t.side === "add" ? "up" : t.side === "sell" || t.side === "remove" ? "dn" : "";
      return `<tr><td class="dim">${esc(fmtAgo(t.ts * 1000))}</td><td class="${cl}">${esc(lbl[t.side] || t.side)}</td><td>${t.pt ? fmtPrice(pxOf(t.pn, t.pt, asset)) : "—"}</td>
        <td>${t.nado ? fmtShort(unitsNado(t.nado)) : "—"}</td><td>${t.tokens ? fmtShort(unitsTok(t.tokens, asset)) : "—"}</td>
        <td class="dim" title="${esc(t.trader || "")}">${esc(shortAddr(t.trader))}</td></tr>`; }).join("") + `</tbody></table></div>`;
}
// the pair's chart + trades, fetched then drawn (used by the Swap tab's market card and the Launch tab's coin card)
function renderPairBoard(pid, asset, spot, kind, ids) {
  tfButtons(ids.tf, () => renderPairBoard(pid, asset, spot, kind, ids));
  const draw = () => { renderCandles(ids.svg, ids.tt, ids.empty, candlesFor(pid, asset, spot, kind)); renderTrades(ids.trades, pid, asset, tokSym(asset)); };
  draw();
  Promise.all([ixFetch("candles", pid, ixTf), ixFetch("trades", pid, 40)]).then(draw).catch(() => {});
}

function renderMarket() {
  const card = $("marketCard");
  if (!card) return;
  if (curMode === "cross") { gate({ marketCard: true }); return renderXMarket(); }
  // Land on a live market instead of an empty page: pick the deepest pool until the user chooses one.
  const ids = lastSto ? poolIds(lastSto) : [];
  if (wantMarket && lastSto) {                       // a permalink names the market by its token symbol
    const hit = ids.find((id) => symOfPool(poolOf(lastSto, id)) === wantMarket);
    if (hit) { sel = String(hit); wantMarket = null; }
    else if (Object.keys(assetReg).length) wantMarket = null;   // unknown symbol — fall through to the default
  }
  if (lastSto && (!sel || !ids.includes(String(sel)))) {
    let best = null;
    for (const id of ids) { const q = poolOf(lastSto, id); if (!best || q.rn > best.rn) best = q; }
    if (best) sel = String(best.id);
  }
  const pick = $("mktPick");
  if (pick && lastSto) {
    const opts = ids.map((id) => { const q = poolOf(lastSto, id);
      return `<option value="${q.id}">${esc(tokSym(q.asset))} / NADO — ${esc(tokName(q.asset))}</option>`; }).join("");
    if (pick.dataset.sig !== opts) { pick.dataset.sig = opts; pick.innerHTML = opts || `<option>${esc(LT("mtNone", "No markets yet."))}</option>`; }
    if (sel) pick.value = String(sel);
  }
  gate({ marketCard: !!sel });
  // empty state instead of a blank chart and a row of dashes: no pool at all, or one with nothing in it (AMM only)
  if (curMode !== "cross") noMarket(!sel || !lastSto || !livePool(poolOf(lastSto, sel)), sel && lastSto ? symOfPool(poolOf(lastSto, sel)) : "");
  const rq0 = $("xReq"); if (rq0) rq0.classList.add("hidden");     // the wallet-requirement line belongs to cross-chain markets only
  if (!sel || !lastSto) return;
  const p = poolOf(lastSto, sel);
  const live = livePool(p);
  const price = live ? midPrice(p) : 0;               // tokens per NADO, in the token's own decimals ("1 NADO buys")
  const px = live ? nadoPerTok(p) : 0;                // the headline: NADO per coin, as on the board and the book
  const sym = tokSym(p.asset);
  boardFor(true);
  $("mktPair").textContent = `${sym} / NADO`;
  $("mktPrice").textContent = live ? fmtShort(px) + " NADO" : "";      // no price yet: the chip says "no trades yet" (#234)
  { const av = $("mktAv"); if (av && av.dataset.sym !== sym) { av.innerHTML = tokMark(sym); av.dataset.sym = sym; } }
  { const u = $("mktUsd"); if (u) u.textContent = live ? usdLine(px) : ""; }
  $("mktPrice").title = live ? LT("pxTitle", "1 {s} = {p} NADO", { s: sym, p: fmtPrice(px) }) : "";
  // 24h change: exact from the trade index; before it, from the samples (tokens per NADO, so inverted)
  const st24 = live ? stats24(p.id, price) : null, ix = IX.stats[String(p.id)];
  const pct = live ? (ixChange(p.id, "h24", px, p.asset) ?? (st24 ? (1 / (1 + st24.pct / 100) - 1) * 100 : null)) : null;
  const chgEl = $("mktChg");
  if (pct != null) {
    chgEl.textContent = (pct >= 0 ? "+" : "") + pct.toFixed(2) + "%  24h";
    chgEl.className = "chg " + (Math.abs(pct) < 0.005 ? "flat" : pct > 0 ? "up" : "dn");
  } else { chgEl.textContent = LT("noTrades", "no trades yet"); chgEl.className = "chg flat"; }
  // stats
  const tvlNado = live ? fromUnits(p.rn * 2n) : "0";       // NADO-side ×2 ≈ total value in NADO
  const vol24n = ix ? Number(unitsNado(ix.h24.volume)) : vol24(String(p.id));
  setFigs([["FDV", live && tokSupply(p.asset) ? usdOrNado(px * tokSupply(p.asset)) : "—"], [LT("st24Vol", "24h volume"), usdOrNado(vol24n)],
           [LT("stPoolVal", "Pool value"), usdOrNado(Number(tvlNado))]]);
  // the header's figures (FDV, 24h volume, pool value) are not repeated here (#234)
  $("mktStats").innerHTML = [
    [esc(LT("stBuys", "1 {s} buys", { s: "NADO" })), live ? fmtShort(price) + " " + esc(sym) : "—"],
    [esc(LT("stBuys", "1 {s} buys", { s: sym })), live ? fmtShort(1 / price) + " NADO" : "—"],
    [esc(LT("st24Hi", "24h high")), st24 ? fmtShort(st24.hi) : "—"],
    [esc(LT("st24Lo", "24h low")), st24 ? fmtShort(st24.lo) : "—"],
    [esc(LT("stInPool", "{s} in pool", { s: "NADO" })), group(fromUnits(p.rn))],
    [esc(LT("stInPool", "{s} in pool", { s: sym })), fmtShort(Number(tokFromUnits(p.rt, p.asset)))],
    [esc(LT("st24Trades", "24h trades")), ix ? `<span class="up">${ix.h24.buys}</span> / <span class="dn">${ix.h24.sells}</span>` : String(trades24(String(p.id)))],
    [esc(LT("mtMakers", "Makers")) + " 24h", ix ? String(ix.makers) : "—"],
    [esc(LT("pairAge", "Pair age")), ix && ix.created ? fmtAge(ix.created) : "—"],
    [esc(LT("stLpShares", "LP shares")), p.sup.toString()],
    [esc(LT("stFee", "Swap fee")), "0.30%"],
  ].map(([l, v]) => `<div class="stat"><div class="l">${l}</div><div class="v">${v}</div></div>`).join("");
  const cap = $("depthCap"); if (cap) cap.textContent = LT("depthAmm", "How much the rate moves as your trade gets bigger:");
  const mc = $("mktCap"); if (mc) mc.textContent = IX.on
    ? LT("capIx", "Candles and trades from every trade this node indexed (finalized blocks, ~5 minutes behind); the live pool price closes the newest candle.")
    : LT("capSamples", "Price-only candles from the node's 30-s samples — this node keeps no trade index.");
  renderPairBoard(p.id, p.asset, px, p.kind, { tf: "mktTf", svg: "mktChart", tt: "mktTt", empty: "mktEmpty", trades: "mktTrades" });
  renderDepth(p, price);
  syncUrl(false);
}

// the market card serves both venues: candles, timeframes and trades for an AMM pool; the line chart and its ranges for
// the cross-chain book (whose prices are order-book mids, not trades)
function boardFor(amm) {
  const show = (id, on) => { const e = $(id); if (e) e.classList.toggle("hidden", !on); };
  show("mktTf", amm); show("mktTradesWrap", true); show("mktRanges", !amm);   // trades in both venues (the cross-chain ones: xTrades)
  const svg = $("mktChart"); if (svg && svg._amm !== amm) { svg._amm = amm; svg.innerHTML = ""; svg._cs = null; }
}
// --- the cross-chain chart: CANDLES (operator 2026-12-13, "no candles? this is still extremely laughable" — every
// leader charts a market in candles; this one drew a filled line) from the same record the line drew from: the book's
// price, sampled, and its hourly history. A candle's period follows the range so a range is ~60-90 candles. ---
const CW = 600, CH = 220, CML = 6, CMR = 54, CMT = 12, CMB = 20;
const XTF = [60, 300, 900, 3600, 4 * 3600, 86400, 7 * 86400];
// A point is [ms, price] or, for a trade, [ms, price, NADO traded, a buy?]: the trade's NADO is the candle's volume and it
// counts as a buy or a sell (c[5..7], what lwcDraw's bars and lwcLegend's "Vol … · b buys / s sells" read)
function seriesCandles(data) {
  const t0 = data[0][0] / 1000, span = Math.max(60, data[data.length - 1][0] / 1000 - t0);
  const tf = XTF.find((x) => span / x <= 90) || Math.ceil(span / 90 / 86400) * 86400, byT = new Map();
  for (const [ms, v, vol, buy] of data) { const t = Math.floor(ms / 1000), k = t - t % tf; let c = byT.get(k);
    if (!c) byT.set(k, c = [k, v, v, v, v, 0, 0, 0]); else { c[2] = Math.max(c[2], v); c[3] = Math.min(c[3], v); c[4] = v; }
    if (vol > 0) { c[5] += vol; c[buy ? 6 : 7]++; } }
  const cs = [...byT.values()].sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < cs.length; i++) { cs[i][1] = cs[i - 1][4]; cs[i][2] = Math.max(cs[i][2], cs[i][1]); cs[i][3] = Math.min(cs[i][3], cs[i][1]); }
  return cs;
}
function renderChart(key) {
  const svg = $("mktChart"), empty = $("mktEmpty");
  const isFlat = (d) => d.length >= 2 && d.every((x) => Math.abs(x[1] - d[0][1]) <= Math.abs(d[0][1]) * 1e-9);
  let data = priceSeries(key).filter((d) => d[1] > 0), whole = false;
  // A RANGE WITH NOTHING IN IT SHOWS THE WHOLE RECORD (#234: the page opened on 1H, and a book that did not move in the
  // last hour read "Collecting live prices" over an empty card while a month of candles existed one click away)
  if (data.length < 2 || isFlat(data)) { const all = priceHistory(key, Infinity).concat(priceSeriesAll(key)).filter((d) => d[1] > 0)
    .sort((a, b) => a[0] - b[0]); if (all.length >= 2 && !isFlat(all)) { data = all; whole = true; } }
  if (String(key).startsWith("x:")) data = xFills(String(key).slice(2), data.map(([t, v]) => [t, xpx(v)]));   // NADO / coin, rising with NADO (xpx)
  // A MARKET WHOSE BOOK STOOD STILL DRAWS ITS SWAPS (#258): "One price point so far" stood over a table of four settled trades
  if (String(key).startsWith("x:") && (data.length < 2 || isFlat(data))) {
    const all = xFills(String(key).slice(2), data, true); if (all.length >= 2 && !isFlat(all)) { data = all; whole = true; } }
  // the buttons say what is drawn: a fallback to the whole record lights ALL, not the 1H that had nothing in it
  for (const b of document.querySelectorAll("#mktRanges button")) { const on = whole ? b.getAttribute("data-range") === "0" : Number(b.getAttribute("data-range")) === mktRange; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
  // A PRICE THAT NEVER MOVED IS NOT A CHART (operator 2026-12-13, a flat line over a filled band: "this looks very
  // stupid"): it says so in words, as Launchy's empty market does
  const flat = isFlat(data);
  if (data.length < 2 || flat) {
    svg.parentElement.classList.add("empty"); svg.innerHTML = ""; svg._cs = null;
    empty.classList.remove("hidden");
    empty.textContent = flat ? LT("chFlat", "No trade has moved the price yet — the chart draws from the first one.")
      : data.length ? LT("chOnePt", "One price point so far — the line draws once the pool ticks again.") : LT("chCollecting", "Collecting live prices — the chart fills in as this pool trades and time passes.");
    return;
  }
  renderCandles("mktChart", "mktTt", "mktEmpty", seriesCandles(data));
}

// --- depth: execution price vs trade size, both directions (always meaningful, no history needed) ---
const DW = 600, DH = 110;
function renderDepth(p, price) {
  const svg = $("mktDepth");
  if (!(p.rn > 0n && p.rt > 0n) || !price) { svg.innerHTML = ""; return; }
  const RN = Number(p.rn), RT = Number(p.rt), F = 0.997, N = 40, maxFrac = 0.35, sc = pScale(p.asset);
  const buy = [], sell = [];                          // [sizeFrac, execPrice(TKN/NADO)] in the token's decimals
  for (let i = 1; i <= N; i++) {
    const f = i / N * maxFrac;
    const dxn = RN * f, outT = RT * (dxn * F) / (RN + dxn * F); buy.push([f, outT / dxn * sc]);
    const dxt = RT * f, outN = RN * (dxt * F) / (RT + dxt * F); sell.push([f, dxt / outN * sc]);
  }
  let lo = price, hi = price;
  for (const a of buy.concat(sell)) { lo = Math.min(lo, a[1]); hi = Math.max(hi, a[1]); }
  const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const midX = DW / 2, X = (f, side) => midX + side * (f / maxFrac) * (DW / 2 - 8);
  const Y = (v) => 6 + (1 - (v - lo) / (hi - lo || 1)) * (DH - 18);
  const path = (arr, side) => "M" + [[0, price]].concat(arr).map(([f, v]) => X(f, side).toFixed(1) + " " + Y(v).toFixed(1)).join(" L");
  const areaOf = (arr, side, col) => `<path d="${path(arr, side)} L${X(arr[arr.length - 1][0], side).toFixed(1)} ${DH - 12} L${midX} ${DH - 12} Z" fill="${col}" opacity="0.13"/>` +
    `<path d="${path(arr, side)}" fill="none" stroke="${col}" stroke-width="1.5"/>`;
  svg.setAttribute("viewBox", `0 0 ${DW} ${DH}`);
  svg.innerHTML =
    `<line x1="${midX}" y1="4" x2="${midX}" y2="${DH - 12}" stroke="var(--border)" stroke-width="1"/>` +
    areaOf(sell, -1, "var(--danger)") + areaOf(buy, 1, "var(--accent2)") +
    `<text x="8" y="${DH - 2}" fill="var(--danger)" font-size="9.5" font-family="ui-monospace,monospace">← ${esc(LT("dpSells", "bigger sells get a worse rate"))}</text>` +
    `<text x="${DW - 8}" y="${DH - 2}" fill="var(--accent2)" font-size="9.5" text-anchor="end" font-family="ui-monospace,monospace">${esc(LT("dpBuys", "bigger buys get a worse rate"))} →</text>`;
}


// THE EMPTY STATE of the market view. INVARIANT: an empty pool says so and offers the two things to do next — it never
// draws a chart frame, eleven dashes and an empty trades list (2026-12-22: the page a first visitor landed on)
function noMarket(on, sym) {
  for (const id of ["marketCard", "mktHead"]) { const e = $(id); if (e) e.classList.toggle("nomarket", on); }
  const el = $("mktNone");
  if (!on || !sym || !el) return;
  const html = `<b>${esc(sym)} / NADO</b>${esc(LT("plEmpty", "empty — needs liquidity"))}<div class="none-go">`
    + `<button type="button" class="ghost" data-go="pool">${esc(LT("lqAdd", "Add liquidity"))}</button>`
    + `<button type="button" class="primary" data-go="cross">${esc(LT("modeCross", "Cross-chain"))}</button></div>`;
  if (el.dataset.sig === html) return;
  el.dataset.sig = html; el.removeAttribute("data-i18n-html"); el.innerHTML = html;
  el.querySelectorAll("[data-go]").forEach((b) => { b.onclick = () => modesRef && modesRef.set(b.dataset.go); });
}
// THE BARE ADDRESS OPENS ON A MARKET THAT TRADES. INVARIANT: once per load, only when no pool holds anything and a
// cross-chain book does; a link that names a market or a view, or a tap made while loading, always wins.
let landing = !/[?&](market|pool|mode)=/.test(location.search), landingNow = false;
function landOnLive() {
  if (!landing || !modesRef || !lastSto || !otcSto) return;
  landing = false;
  if (curMode !== "swap" || poolIds(lastSto).some((id) => livePool(poolOf(lastSto, id)))) return;
  if (!xMarkets().some((m) => { const b = bookOf(m.key); return b.bids.length || b.asks.length; })) return;
  landingNow = true; try { modesRef.set("cross"); } finally { landingNow = false; }
}

// ---- wiring / boot ---------------------------------------------------------------------------------------
let refreshing = false;
async function refresh() {
  if (refreshing) return;                                // a slow node must not stack overlapping refreshes
  refreshing = true;
  try {
    try {
      const sto = await dapp.storage();
      if (sto) lastSto = sto;
    } catch (e) { /* transient relay blip — keep the last good view rather than blanking the page */ }
    await findMine();
    await refreshAssets();
    await refreshSharedPrices();
    await refreshSharedHistory();
    await ixStats();
    samplePrices(lastSto);
    await otcRefresh();
    // the chain's height for a visitor too: it came only with a signed-in wallet's refresh, so a signed-out page measured
    // nothing against it — every swap's "when" read "—" (2026-11-22) and every countdown waited on a cursor it never got
    await dapp._cursor().catch(() => {});
    landOnLive();
    render();
    renderTicker();
    renderNadoPrice();
    swapAutopilot().catch(() => {});
    swapClaims().catch(() => {});
  } finally { refreshing = false; }
}

function wireUI() {
  dapp.walletLabels = financeLabels();   // an exchange, not a game
  wireWallet(dapp, render);
  stickyInputs(dapp, ["addN", "addT", "slip", "otcNado", "otcFAmt", "otcExpiry", "limGiveAsset", "limGiveAmt", "limWantAsset", "limWantAmt", "limExpiry"]);
  $("btnOpen").onclick = (e) => runAction(e.currentTarget, openPool);
  $("lpCreate").onclick = (e) => runAction(e.currentTarget, lpCreate);
  $("btnLq").onclick = (e) => runAction(e.currentTarget, lqGo).then(paintLiq);
  for (const id of ["addN", "addT"]) $(id).addEventListener("input", () => lqPair(id));
  $("lqBalN").onclick = () => { const b = execUnits(); if (b > 0n) { $("addN").value = fromUnits(b); lqPair("addN"); } };
  $("lqBalT").onclick = () => { const p = poolOf(lastSto, sel), b = tokenUnits(p.asset); if (b > 0n) { $("addT").value = tokFromUnits(b, p.asset); lqPair("addT"); } };
  document.querySelectorAll("#lqPcts button").forEach((b) => { b.onclick = () => { lqPct = Number(b.dataset.p); paintLiq(); }; });
  $("btnRefund").onclick = (e) => runAction(e.currentTarget, refundPos);
  $("btnExit").onclick = (e) => runAction(e.currentTarget, exitPos);
  $("btnSwap").onclick = (e) => runAction(e.currentTarget, doSwap);
  // the button takes the best crossing order first (otcMatch), and posts only when nothing on the book crosses
  const bp = $("btnOtcPost"); if (bp) bp.onclick = (e) => { const t = Number(e.currentTarget.dataset.take || 0);
    return t ? otcTakeFromForm(e.currentTarget, t, e.currentTarget.dataset.takeRaw) : runAction(e.currentTarget, otcPost); };
  { const n = $("otcNado"), c = $("otcFAmt"), px = $("otcPx"), mk = $("otcPxMkt");
    if (n) n.addEventListener("input", () => otcPxSync("nado"));
    if (c) c.addEventListener("input", () => otcPxSync("coin"));
    if (px) px.addEventListener("input", () => { px.dataset.touched = "1"; otcPxSync("nado"); });
    if (mk) mk.onclick = () => otcPxMarket(true); }
  const lp = $("btnLimPost"); if (lp) lp.onclick = (e) => runAction(e.currentTarget, limPost);
  const netSel = $("otcNet"), addrIn = $("otcFAddr");
  if (netSel) {
    // ONE control, not two: a separate "chain" dropdown said nothing the network did not already say.
    const fillNets = () => {
      const list = Object.keys(NETS);
      const sig = list.join(",");
      if (netSel.dataset.sig === sig) return;
      netSel.dataset.sig = sig; delete netSel.dataset.touched;
      netSel.innerHTML = list.map((k) => `<option value="${k}">${NETS[k].coin}</option>`).join("");
      loadAddr();
    };
    const showTok = () => {
      const row = $("otcTokenRow"), on = netSupportsTokens(netSel.value);
      if (row) row.classList.toggle("hidden", !on);
      if (!on && $("otcToken")) $("otcToken").value = "";
    };
    const loadAddr = () => { showTok(); if (addrIn) { addrIn.value = faddrGet(netSel.value); 
      addrIn.placeholder = LT("otcEnterAddr", "Enter your {c} address", { c: (NETS[netSel.value] || {}).coin || "" }); } };   // short: the long form was cut off mid-word
    netSel.onchange = () => { netSel.dataset.touched = "1"; loadAddr(); kindHint(); };
    // LIVE address feedback: the field says what it thinks as you type — empty, wrong shape for this
    // network, or valid — and Post stays disabled until it is valid. Nobody should learn their address
    // was wrong from a refused button.
    const addrHint = $("otcFAddrHint");
    async function checkAddr() {
      const v = (addrIn.value || "").trim(), n = NETS[netSel.value] || {}, ch = n.chain;
      let ok = false, msg = "";
      if (!v) msg = "";                                 // the button asks for it; the field only speaks to what was typed
      else if (ch === "eth") { ok = /^0x[0-9a-fA-F]{40}$/.test(v); msg = ok ? LT("adValid", "Valid {n} address", { n: "Ethereum" }) : LT("adEthBad", "An Ethereum address is 0x followed by 40 hex characters"); }
      else if (ch === "sol") { ok = isB58Addr(v); msg = ok ? LT("adValid", "Valid {n} address", { n: "Solana" }) : LT("adSolBad", "A Solana address is 32–44 base58 characters"); }
      else if (ch === "btc") { try { await addressToScript(v, n.hrp || "bc"); ok = true; msg = LT("adValid", "Valid {n} address", { n: n.label }); } catch (e) { msg = LT("adNot", "Not a {n} address: {m}", { n: n.label, m: String(e.message || e).slice(0, 60) }); } }
      else { ok = v.length > 8; msg = ok ? "" : LT("adShort", "Address looks too short"); }
      if (addrHint) { addrHint.textContent = msg; addrHint.style.color = !v ? "var(--dim)" : ok ? "var(--accent2)" : "var(--danger)"; }
      addrIn.style.borderColor = !v ? "" : ok ? "var(--accent2)" : "var(--danger)";
      otcAddrOk = ok; otcBtn();
      return ok;
    }
    if (addrIn) {
      addrIn.oninput = () => { checkAddr(); };
      addrIn.onchange = () => { if (addrIn.value.trim()) faddrSet(netSel.value, addrIn.value.trim()); checkAddr(); };
      netSel.addEventListener("change", () => setTimeout(checkAddr, 0));
      setTimeout(checkAddr, 0);
    }
    fillNets();
  }
  const amt = $("swapAmt");
  document.querySelectorAll(".pcts button[data-pct]").forEach((b) => {
    b.onclick = () => {
      if (!sel || !lastSto || !amt) return;
      const p = poolOf(lastSto, sel), d = ($("dir") || {}).value || "n2t";
      const bal = d === "n2t" ? execUnits() : tokenUnits(p.asset);
      if (bal == null) return alertBar(LT("signInBal", "Sign in to use your balance."));
      const pct = BigInt(b.getAttribute("data-pct"));
      amt.value = d === "n2t" ? fromUnits(bal * pct / 100n) : tokFromUnits(bal * pct / 100n, p.asset);
      renderSwap();
    };
  });
  const chip = $("slipChip");
  if (chip) chip.onclick = () => { const row = $("slipRow"); row.classList.toggle("hidden"); if (!row.classList.contains("hidden")) $("slip").focus(); };
  const ss = $("swapSide");
  if (ss) ss.querySelectorAll("button[data-dir]").forEach((b) => { b.onclick = () => setSwapSide(b.dataset.dir); });
  const os = $("otcSide");
  if (os) os.querySelectorAll("button[data-kind]").forEach((b) => { b.onclick = () => setOtcSide(b.dataset.kind); });
  const mb = $("mktBuy"), msl = $("mktSell");
  if (mb) mb.onclick = () => tradeSide(true);
  if (msl) msl.onclick = () => tradeSide(false);
  const fl = $("btnFlip");
  if (fl) fl.onclick = () => { const d = $("dir"); if (!d) return;
    d.value = d.value === "n2t" ? "t2n" : "n2t"; if (amt) amt.value = ""; renderSwap(); };
  const ms = $("mtSearch"); if (ms) ms.oninput = () => renderMarkets();
  const mp = $("mktPick");
  if (mp) mp.onchange = () => { if (curMode === "cross") { xsel = mp.value; xChosen = true; } else sel = mp.value; syncUrl(true); render(); };
  // the SDK sweeps every select on the page (including lists filled by a later poll); these two only
  // need their search wording set, so they are enhanced eagerly with a better placeholder
  enhanceSelect($("mktPick"), { searchPlaceholder: LT("mtSearch", "Search markets") });
  ["newAsset", "limGiveAsset", "limWantAsset", "otcTokenPick"].forEach((id) =>
    enhanceSelect($(id), { searchPlaceholder: LT("searchTok", "Search tokens by name, symbol or id") }));
  // ONE token control: pick a known token, or pick "another token" and paste it — the paste box checks
  // itself as you type, so no separate button repeats the job.
  const kindSel = $("otcKind");
  if (kindSel) kindSel.onchange = kindHint;
  setOtcSide((kindSel || {}).value || "2");
  const tp = $("otcTokenPick"), ti = $("otcToken");
  if (tp) tp.onchange = () => {
    const other = tp.value === "?";
    if (ti) { ti.classList.toggle("hidden", !other); if (!other) ti.value = tp.value; else ti.focus(); }
    showTokenInfo();
  };
  if (ti) ti.oninput = () => {
    clearTimeout(ti._t);
    if (/^0x[0-9a-fA-F]{40}$/.test(ti.value.trim())) ti._t = setTimeout(verifyPastedToken, 350);
    else showTokenInfo();
  };
  const rb = $("mktRanges");
  if (rb) rb.querySelectorAll("button").forEach((b) => { b.onclick = () => {
    mktRange = Number(b.getAttribute("data-range"));
    rb.querySelectorAll("button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); });
    render();
  }; });
  ["swapAmt", "slip", "dir"].forEach((id) => {
    const el = $(id);
    if (el) { el.oninput = renderSwap; el.onchange = renderSwap; }
  });
  const sh = $("btnShare");
  if (sh) sh.onclick = () => {
    const url = marketUrl(true);
    const pair = sel && lastSto ? symOfPool(poolOf(lastSto, sel)) + "/NADO" : "NADO DEX";
    share(url, LT("shareText", "Trade {p} on a post-quantum chain — no listing, no admin, no rake.", { p: pair }), sh, LT("shareTitle", "{p} on NADO DEX", { p: pair }));
  };
}

dapp.onReturn((pend, ok, err, err2, txid) => {
  if (pend && pend.phase === "htlc_lock" && pend.otc && ok && /^[0-9a-f]{16,}$/.test(txid || "")) { otcKeepLock(pend.otc, txid, pend.to); SWAP[pend.otc] = null; }
  if (pend && pend.phase === "bind" && pend.otc && !ok) otcSaveRec(pend.otc, { bindAt: 0 });   // not signed: offer it again
  if (pend && pend.poolId != null) sel = String(pend.poolId);
  orderAnswered(pend, ok);
  if (pend && !ok && pend.posId != null) lpWrite(LQ_WAIT, null);     // a declined step is offered again at once
  dapp.showReturn(pend, ok, err, {
    open: LT("rtOpen", "Pool opened — confirming…"),
    fundn: LT("rtFundN", "NADO deposited — confirming…"),
    fundt: LT("rtFundT", "Token deposited — confirming…"),
    join: LT("rtJoin", "Liquidity added — confirming…"),
    obuy: LT("swSent", "Swap placed in this block's batch — your coins are collected once it has passed"),
    osell: LT("swSent", "Swap placed in this block's batch — your coins are collected once it has passed"),
    exit: LT("rtExit", "Withdrawal sent — confirming…"),
    refund: LT("rtRefund", "Refund sent — confirming…"),
    post: LT("rtPost", "Order posted — confirming…"),
    post_intra: LT("rtPostIntra", "Limit order posted — confirming…"),
    fill_intra: LT("rtFillIntra", "Limit order filled — confirming…"),
    fill: LT("rtFill", "Order taken — confirming…"),
    htlc_lock: LT("rtLock", "NADO locked — confirming…"),
    bind: LT("callBind", "Recording the NADO lock…"),
    settle: LT("rtSettle", "Settle sent — confirming…"),
    expire: LT("rtExpire", "Reclaim sent — confirming…"),
    boost: LT("rtBoost", "Tip attached — confirming…"),
    cancel: LT("rtCancel", "Cancel sent — confirming…"),
    release: LT("rtRelease", "Order released — confirming…"),
  });
  refresh();
});

// SWAP | LIMIT (#234, Uniswap's panel tabs): one column in the trade view holds either the swap panel or the limit-order
// card; the tradeRow's class says which (CSS), remembered per browser
const LS_TPM = "nado_dex_tpm";
function setTpMode(m) {
  const row = $("tradeRow"); if (!row) return;
  row.classList.toggle("lim", m === "limit");
  document.querySelectorAll(".tp-mode [data-tpm]").forEach((b) => { const on = b.dataset.tpm === m; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
  try { localStorage.setItem(LS_TPM, m); } catch (e) {}
}
// the phone's sticky Buy / Sell bar shows only while the trade panel is off screen (#234): it duplicated the panel's own
// buttons — and covered them — while the panel was the first thing on the page
function watchPanel() {
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((es) => { const on = es.some((e) => e.isIntersecting); document.body.classList.toggle("panel-in-view", on); }, { threshold: 0.15 });
  for (const id of ["swapCard", "otcLimitCard", "otcPostCard"]) { const c = $(id); if (c) io.observe(c); }
}
// THE WALLET AS A DROPDOWN (#234 — the operator: "this takes so much fucking space"): once signed in, the header
// button opens the wallet card under itself (balances, deposit, withdraw) instead of scrolling to a card that took half
// the page; a click outside or Escape closes it. Signed out it still signs in (the SDK's own handler).
function wireWalletDrop() {
  const hw = $("hdrWallet"), wc = $("walletcard"); if (!hw || !wc) return;
  const sdk = hw.onclick;
  hw.onclick = (e) => {
    if (!wc.classList.contains("signed")) return sdk && sdk.call(hw, e);
    e.stopPropagation(); document.body.classList.toggle("wallet-open");
  };
  document.addEventListener("click", (e) => { if (document.body.classList.contains("wallet-open") && !wc.contains(e.target) && e.target !== hw) document.body.classList.remove("wallet-open"); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.body.classList.remove("wallet-open"); });
}
// THE MARKET'S PAGE HEADER (#234, Launchy's token page): the market's mark, name and figures move out of the chart card
// into a header above both columns — the same nodes (their ids and handlers go with them), so nothing re-wires
function mountMarketHeader() {
  const mc = $("marketCard"), row = $("tradeRow"); if (!mc || !row || $("mktHead")) return;
  const head = document.createElement("div"); head.id = "mktHead";
  const mkt = mc.querySelector(".mkt");
  if (mkt) head.appendChild(mkt);
  row.parentNode.insertBefore(head, row);
}
function wireTpMode() {
  document.querySelectorAll(".tp-mode [data-tpm]").forEach((b) => { b.onclick = () => setTpMode(b.dataset.tpm); });
  let m = "swap"; try { m = localStorage.getItem(LS_TPM) === "limit" ? "limit" : "swap"; } catch (e) {}
  setTpMode(m);
}
// THE HEADER SEARCH (Uniswap's "Search tokens"): typing opens Explore filtered to it
function wireHdSearch() {
  const hs = $("hdSearch"); if (!hs) return;
  hs.oninput = () => {
    const ms = $("mtSearch"); if (ms) ms.value = hs.value;
    if (modesRef && curMode !== "markets") modesRef.set("markets"); else renderMarkets();
  };
  hs.onkeydown = (e) => { if (e.key === "Escape") { hs.value = ""; hs.oninput(); hs.blur(); } };
}

async function boot() {
  try { await dapp.init(); } catch (e) {
    alertBar(LT("bootFail", "Crypto bundle failed to load — reload."));
    return;
  }
  wireUI(); loadQR();
  // blocks -> a duration a person can read, live under both expiry fields
  const human = (id, out) => { const el = $(id), o = $(out); if (!el || !o) return;
    const f = () => { const b = Math.floor(Number(el.value || 0)); o.textContent = b > 0 ? "≈ " + blocksToTime(b) : ""; };
    el.oninput = f; f(); };
  // otcPostCard and otcLimitCard live IN tradeRow, beside the chart (#232, #234) — listing either here moved it back out
  human("otcExpiry", "otcExpiryHuman"); human("limExpiry", "limExpiryHuman"); orderCards(["tradeRow", "poolsCard", "liqCard", "openCard", "otcBookCard", "otcMyCard", "walletcard"]);   // Pool: the pools first (Uniswap's), then the chosen one's liquidity
  mountMarketHeader(); wireTpMode(); wireHdSearch(); watchPanel(); wireWalletDrop();
  window.addEventListener("popstate", () => { wantMarket = null; readUrl(); render(); });
  // THE VIEWS, AS THE LEADERS NAME THEM (#234 — Uniswap's Trade · Explore · Pool): Trade first and by default, the chart
  // beside ONE trade panel (Swap | Limit); Explore = every market; Pool = supplying liquidity, out of the trade view.
  // The keys stay (swap / markets / …): they are the ?mode= URLs people already share.
  const modes = installModes(dapp, { host: "dexNav", modes: [
    { key: "swap", icon: "", label: LT("navTrade", "Trade"), hint: LT("modeSwapHint", "Trade NADO and tokens on the on-chain AMM — live price, depth, and pools."),
      cards: ["mktHead", "marketCard", "swapCard", "otcLimitCard"] },
    { key: "markets", icon: "", label: LT("navExplore", "Explore"), hint: LT("modeMarketsHint", "Every pair on both venues — price, 24h change, volume, liquidity. Tap a row to trade it."),
      cards: ["marketsCard"] },
    // liqCard is the PAGE's to show (keep): a graduated launch's pool takes no liquidity, and a mode that owned the
    // card force-showed it after every render
    { key: "pool", icon: "", label: LT("navPool", "Pool"), hint: LT("modePoolHint", "Supply liquidity to a market and earn its 0.3% fee, or open a new market."),
      cards: ["poolsCard", "openCard"], keep: ["liqCard"] },
    { key: "cross", icon: "", label: LT("modeCross", "Cross-chain"), hint: LT("modeCrossHint", "Atomic BTC / ETH / SOL ↔ NADO swaps — no custodian, no wrapped coins."),
      cards: ["mktHead", "marketCard", "otcBookCard", "otcPostCard", "otcMyCard"] },
    { key: "launch", icon: "", label: LT("modeLaunch", "Launch"), hint: LT("modeLaunchHint", "Launch a coin with a market from its first block — one price per batch for everyone, no platform or creator fee, liquidity nobody can pull."),
      cards: ["lpFeedCard", "lpCreateCard"], keep: ["lpCoinCard"] },   // the coin card only with a coin selected
  ], onChange: (k) => { landing = false; curMode = k; syncUrl(!landingNow); render(); } });   // redraw NOW: the market card, its picker, chart and stats belong to the new mode
  modesRef = modes;
  curMode = modes.get();                                 // the SDK restores a remembered mode when the URL names none
  render = modes.wrap(doRender);
  // a language switch rewrites the data-i18n nodes at once; the strings this script writes follow on the same beat
  // instead of waiting for the next 3-s poll (the who line, the stats, the order rows, the network hint)
  window.addEventListener("nado-lang", () => { setOtcSide((($("otcKind") || {}).value) || "1"); render(); });   // re-says the side buttons too
  window.addEventListener("popstate", () => {
    const qm = new URLSearchParams(location.search).get("mode"), m = ["cross", "markets", "launch", "pool"].includes(qm) ? qm : "swap";
    if (m !== modes.get()) modes.set(m);
  });
  readUrl();
  refresh();
  setInterval(refresh, 3000);
}
boot();

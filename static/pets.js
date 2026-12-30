// pets.js — NADO Pets: tamagotchi NFTs on the execution layer, built on the shared game SDK (nadodapp.js).
// Every pet is an on-chain asset. Since #249 nothing in it is a draw: an egg's species/rarity/stats are H(egg id),
// shown in the shop before it is bought (pets-genes.js, byte-identical to the contract and differentially verified);
// it eats real NADO to stay alive, trains on a known progress meter, battles other pets for stakes in an open duel
// whose result both owners see before staking (battles issued earlier still settle by their own commit-reveal or
// block-hash rules), and transfers between wallets like any NFT. Gear finds and re-rolls follow public counters,
// shown before the collect or the payment. All money moves happen in the
// contract (execnode/contracts/pets.json); this file is reads + UI + the wallet-signed calls.
import { NadoDapp, rawToNado, nadoToRaw, randId, EPOCH_LENGTH, _m, $, base, gate, canPay, orderCards, alertBar, notify, blocksToTime, lsLoad, lsSave, wireWallet, stickyInputs, renderWallet, loadQR, drawQR, resolveAliases, disp, shortAddr, shareInvite, confirmingLabel, esc, BLOCK_TIME } from "./nadodapp.js";
import * as G from "./pets-genes.js";
import { icon } from "./icons.js";   // drawn marks — a resource, a trade, power and gear, never emoji (#233)
import { HAND_ART } from "./pets-art-hand.js";   // one drawing per animal
import { lit, litAlone, gradientOf, seenOnDark } from "./pets-light.js";   // the one light they all stand in
import { loadCrypto, ADDR_PREFIX, ADDR_LEN } from "./nadotx.js";

const CID = "46490de9bfb9db59e0124fbdbef3c152";   // execnode/games/pets.py (zkVM, nonce "a5")
const dapp = new NadoDapp({ cid: CID, app: "Pets" });

const petSlug = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, "");
const AN = (a) => a ? window.t("pets.an_" + petSlug(a.n), a.n) : "";     // translated animal name
const CN = (c) => c ? window.t("pets.coat_" + petSlug(c.name), c.name) : "";  // translated coat name
// BLOCK_TIME: protocol.BLOCK_TIME from the relay's /protocol.js via the SDK — never a literal copy (tests/test_constant_mirrors.py)
const BLOCK_SECS = BLOCK_TIME, BLOCKS_PER_DAY = 86400 / BLOCK_SECS;
const LS_B = "nado_pets_bsec";                    // {bid: {side, ts, pa, pb}} — a challenge's two pets, staged while it lands (no secret since #249)
const LS_P = "nado_pets_mine";                    // {pid: {ts, hatchPending?, trainPending?}} local flags


let active = null, activeBattle = null;
let USED = new Set(), PETS = {}, BATTLES = {}, OFFERS = {}, hatchPlaying = false, battlePlaying = null;

// ---- SVG art -----------------------------------------------------------------------------------------
// Every animal has its own drawing (pets-art/*.js, merged by pets-art-hand.js), a function of its coat. The moving
// parts sit in their own <g class="…">; the CSS in pets.html animates transform/opacity only (GPU-cheap) with
// transform-box:fill-box, so origins are geometry-proof. `node tools/pets_sheet.mjs` renders them to look at.
const FLOATERS = new Set(["fishy", "whale", "octo", "jelly", "butterfly"]);   // these drift; land pets bob
const wrap = (cls, inner, floats) => `<svg viewBox="0 0 120 120">
  <ellipse class="gshadow" cx="60" cy="107" rx="${floats ? 17 : 25}" ry="4.2" fill="#000" opacity="${floats ? ".1" : ".2"}"/>
  <g class="${cls}">${inner}</g></svg>`;

function eggSvg(cls, cracks) {
  return `<svg viewBox="0 0 120 120"><ellipse class="gshadow" cx="60" cy="107" rx="25" ry="4.2" fill="#000" opacity=".2"/><g class="${cls}">
    <g class="shellwrap${cracks >= 4 ? " popped" : ""}">
      <g class="shellL"><path d="M60 16 C38 16 26 44 26 70 C26 88 36 102 48 106 L60 104 L60 16 Z" fill="#f5e9d0" stroke="#c8a96a" stroke-width="2.5"/></g>
      <g class="shellR"><path d="M60 16 C82 16 94 44 94 70 C94 88 84 102 72 106 L60 104 L60 16 Z" fill="#efe0c0" stroke="#c8a96a" stroke-width="2.5"/></g>
      <circle cx="48" cy="46" r="4" fill="#d9c49a"/><circle cx="70" cy="66" r="5" fill="#d9c49a"/><circle cx="56" cy="84" r="3.4" fill="#d9c49a"/><circle cx="72" cy="34" r="3" fill="#d9c49a"/>
      <path class="crack${cracks >= 1 ? " show" : ""}" d="M52 40 l7 8 -6 7 8 9" stroke="#8a6f42" stroke-width="2.2" fill="none"/>
      <path class="crack${cracks >= 2 ? " show" : ""}" d="M72 52 l-6 9 7 6 -5 10" stroke="#8a6f42" stroke-width="2.2" fill="none"/>
      <path class="crack${cracks >= 3 ? " show" : ""}" d="M44 68 l9 6 -4 9 10 7" stroke="#8a6f42" stroke-width="2.2" fill="none"/>
    </g></g></svg>`;
}
function graveSvg() {
  return `<svg viewBox="0 0 120 120"><g>
    <ellipse cx="60" cy="104" rx="34" ry="8" fill="#1c2733"/>
    <path d="M38 104 L38 56 Q38 34 60 34 Q82 34 82 56 L82 104 Z" fill="#67788a" stroke="#43525f" stroke-width="2.5"/>
    <text x="60" y="62" text-anchor="middle" font-size="13" font-weight="800" fill="#2c3944" font-family="system-ui">RIP</text>
    <path d="M52 74 h16 M60 66 v16" stroke="#2c3944" stroke-width="3"/>
    <g class="ghostup"><path d="M53 34v-10a7 7 0 0 1 14 0v10l-2.3-2.2-2.4 2.2-2.3-2.2-2.3 2.2-2.4-2.2z" fill="#e8eef5" opacity=".9"/><circle cx="57.5" cy="24" r="1.3" fill="#2c3944"/><circle cx="62.5" cy="24" r="1.3" fill="#2c3944"/></g></g></svg>`;
}
// An animal's drawing goes by its name; the first 24 kinds are drawn under their body kind ("Pekin Duck" wears `duck`).
// INVARIANT: every animal has one (tests/test_every_pet_has_its_own_drawing_inside_its_frame.mjs), so there is no fallback.
const drawOf = (a) => HAND_ART[petSlug(a.n)] || HAND_ART[a.a];
// The page's pets share one sheet of gradients, a colour drawn once however many pets wear it. It sits in the body, at no
// size: a gradient inside a pet's own svg would vanish for the others with that same colour when that pet is hidden.
let sheet = null; const onSheet = new Set();
function litInPage(draw, coat) {
  const { inner, colours } = lit(draw, coat);
  if (!sheet) { document.body.insertAdjacentHTML("beforeend", '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs></defs></svg>');
    sheet = document.body.lastElementChild.firstElementChild; }
  for (const c of colours) if (!onSheet.has(c)) { onSheet.add(c); sheet.insertAdjacentHTML("beforeend", gradientOf(c)); }
  return inner;
}
function petBody(p, cls = "pet-idle") {
  const a = p.animal, coat = G.coatOf(p.gene, a, p.rolls);
  const aura = G.auraOf(p.sp, coat.shiny);
  const floats = a.float || FLOATERS.has(a.a);
  return `<span class="aura ${aura}">${wrap(cls + (floats && cls ? " swim" : ""), litInPage(drawOf(a), coat), floats)}</span>`;
}
// a pet's name in a line of text wears a small copy of its own drawing — where it once wore its species emoji (#233)
const petMini = (p, s = 18) => p.hatched && !p.dead && p.animal
  ? `<svg class="petmini" viewBox="4 4 112 112" width="${s}" height="${s}" aria-hidden="true">${drawOf(p.animal)(seenOnDark(G.coatOf(p.gene, p.animal, p.rolls)))}</svg>`
  : icon(p.dead ? "dot" : "egg", s - 4);
const petArt = (p, cls = "pet-idle") => p.dead ? graveSvg() : (p.hatched ? petBody(p, cls) : eggSvg(p.hatchReady ? "egg-ready egg-glow" : "egg-idle", 0));

// ---- CHALLENGER CARD: a downloadable PNG — the pet's portrait, name, power and a QR to its page ---
const rr = (x, y, w, h, r) => { const p = new Path2D(); p.roundRect(x, y, w, h, r); return p; };
async function challengerCanvas(p) {
  const an = p.animal, coat = G.coatOf(p.gene, an, p.rolls), tier = p.tier;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4 112 112">${litAlone(drawOf(an), coat)}</svg>`;
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try { await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; }); }
  catch { URL.revokeObjectURL(url); return alertBar(window.t("pets.cardRenderFail", "Couldn't render the card image — try again.")); }
  const W = 640, H = 900, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const x = cv.getContext("2d");
  // background: night gradient + a menacing tier-colored arena glow
  const bg = x.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0b0f14"); bg.addColorStop(0.55, "#12080d"); bg.addColorStop(1, "#1a0708");
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const glow = x.createRadialGradient(W / 2, 400, 40, W / 2, 400, 330);
  glow.addColorStop(0, tier.color + "55"); glow.addColorStop(0.6, tier.color + "18"); glow.addColorStop(1, "transparent");
  x.fillStyle = glow; x.fillRect(0, 0, W, H);
  // flame licks around the pet
  x.save(); x.globalAlpha = 0.5;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, R = 235 + (i % 3) * 22;
    const fx = W / 2 + Math.cos(a) * R, fy = 400 + Math.sin(a) * R * 0.78;
    const fl = x.createRadialGradient(fx, fy, 2, fx, fy, 26 + (i % 4) * 9);
    fl.addColorStop(0, "#ff8d3a"); fl.addColorStop(0.5, "#d0362b44"); fl.addColorStop(1, "transparent");
    x.fillStyle = fl; x.beginPath(); x.arc(fx, fy, 26 + (i % 4) * 9, 0, 7); x.fill();
  }
  x.restore();
  // frame
  x.strokeStyle = tier.color; x.lineWidth = 6; x.stroke(rr(14, 14, W - 28, H - 28, 24));
  x.strokeStyle = "#e3b34188"; x.lineWidth = 2; x.stroke(rr(26, 26, W - 52, H - 52, 16));
  // header
  x.textAlign = "center"; x.fillStyle = "#e3b341"; x.font = "800 26px system-ui";
  x.fillText(window.t("pets.cardHeader", "C H A L L E N G E R"), W / 2, 78);
  const name = p.label;
  x.fillStyle = "#f2f4f6"; x.font = `900 ${name.length > 14 ? 40 : 52}px system-ui`;
  x.shadowColor = tier.color; x.shadowBlur = 18;
  x.fillText(name, W / 2, name.length > 14 ? 130 : 138, W - 90);
  x.shadowBlur = 0;
  x.fillStyle = tier.color; x.font = "700 24px system-ui";
  x.fillText(`${CN(coat)} ${AN(an)} · ${tier.rarity}${coat.shiny ? " · " + window.t("pets.shiny", "shiny") : ""}`, W / 2, 176, W - 80);
  // the pet
  x.drawImage(img, W / 2 - 190, 192, 380, 380);
  URL.revokeObjectURL(url);
  // power plate
  x.fillStyle = "#0b0f14cc"; x.fill(rr(W / 2 - 190, 586, 380, 72, 16));
  x.strokeStyle = "#e3b341"; x.lineWidth = 2.5; x.stroke(rr(W / 2 - 190, 586, 380, 72, 16));
  x.fillStyle = "#ffd35a"; x.font = "900 38px system-ui";
  x.fillText(window.t("pets.cardPower", "POWER {pw}", { pw: p.pw }), W / 2, 636);
  x.fillStyle = "#93a1b0"; x.font = "700 20px system-ui";
  x.fillText(window.t("pets.cardRecord", "Lv {lv} · record {rec}", { lv: p.level, rec: recordOf(p) }), W / 2, 688);
  // QR to this pet (scan -> its page, Challenge button and all)
  const qcv = document.createElement("canvas");
  drawQR(qcv, null, base() + "/?pet=" + p.id, 150);
  if (qcv.width > 2) {
    x.fillStyle = "#fff"; x.fill(rr(W - 182, 722, 144, 144, 10));
    x.drawImage(qcv, W - 175, 729, 130, 130);
  }
  // CHALLENGE ME + the scan invitation (left column, clear of the QR tile)
  x.textAlign = "left";
  x.fillStyle = "#f85149"; x.font = "900 42px system-ui";
  x.shadowColor = "#f85149"; x.shadowBlur = 20;
  x.fillText(window.t("pets.cardChallengeMe", "CHALLENGE ME"), 46, 764);
  x.shadowBlur = 0;
  x.fillStyle = "#93a1b0"; x.font = "600 17px system-ui";
  x.fillText(window.t("pets.cardScan", "scan to face me on-chain:"), 46, 798);
  x.fillStyle = "#35d6b4"; x.font = "700 19px system-ui";
  x.fillText("pets.nadochain.com", 46, 826);
  x.fillStyle = "#5d6b7a"; x.font = "600 14px system-ui";
  x.fillText(window.t("pets.cardFooter", "NADO PETS · every fight is decided by the chain"), 46, 854);
  return cv;
}
async function challengerCard(p) {
  const cv = await challengerCanvas(p);
  if (!cv) return;
  cv.toBlob((b) => {
    if (!b) return alertBar(window.t("pets.cardExportFail", "Couldn't export the card PNG."));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = "challenger-" + String(p.nm || p.animal.n).replace(/\W+/g, "-").toLowerCase() + "-" + p.id + ".png";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });
}

// ---- reads: everything derives from the contract's storage maps -----------------------------------
// A pet's gene string (gs) is immutable once set (rebirth mints a NEW gs), so the heavy decode —
// BigInt parse + species lookup + base-stat decode — is memoized by pid|gs. petsFrom runs over the WHOLE
// global roster twice per poll and every 3s; without this cache that gene-decode dominates the main thread
// at thousands of pets. Cache size tracks the roster (one small entry per distinct gene), never re-decodes.
const _geneCache = {};
function petsFrom(sto) {
  const ow = _m(sto, "ow"), cur = dapp.cursor, out = {};
  // every id ever adopted, a released or merged pet's too: the contract adopts an id once (pets.py MINT)
  USED = new Set([...Object.keys(ow), ...Object.keys(_m(sto, "bh")), ...Object.keys(_m(sto, "gn"))].map(String));
  for (const pid of Object.keys(ow)) {
    const gl = _m(sto, "gl")[pid], gh = _m(sto, "gh")[pid], gn = _m(sto, "gn")[pid];
    // THE WHOLE GENE WHEN THE VIEW HAS IT (G6, pets.py _view "gn"): on gen 29 the gene is a 256-bit word and gl/gh are
    // its low 64 bits, so combine's preview (combineStatOf) needs gn; a view without it (gen 28: gl|gh is the whole gene)
    // reads the halves. A value >= 2^53 arrives as a decimal string (execnode/state.py), so it is read through BigInt.
    const gs = gn != null && gn !== 0 ? BigInt(gn).toString()
      : gl != null || gh != null ? G.geneFromHalves(gl || 0, gh || 0).toString() : null;
    const p = { id: pid, owner: ow[pid], bh: _m(sto, "bh")[pid] || 0, gs, sp: _m(sto, "sp")[pid] || 0,
      si: _m(sto, "si")[pid] || 0, ex: _m(sto, "ex")[pid] || 0,
      ap: _m(sto, "ap")[pid] || 0, pw: _m(sto, "pw")[pid] || 0, fu: _m(sto, "fu")[pid] || 0,
      tf: _m(sto, "tf")[pid] || 0, nm: _m(sto, "nm")[pid] || "", th: _m(sto, "th")[pid] || 0,
      ti: _m(sto, "ti")[pid] || 0, tr: _m(sto, "tr")[pid] || 0, price: _m(sto, "mp")[pid] || 0,
      gearOff: Number(_m(sto, "gc")[pid] || 0),       // how often gear came off: buy and offer name it (pets.py GC)
      wins: _m(sto, "wins")[pid] || 0, loss: _m(sto, "loss")[pid] || 0 };
    p.hatched = !!gs;
    p.rolls = G.rollsFrom(sto, pid);    // gen 29: the contract's stored trait rolls (the roll table); null on gen 28
    if (gs) {   // memoized immutable decode (gene / species / base stats) — keyed by the immutable gene and its rolls
      const k = pid + "|" + gs + (p.rolls ? "|r" : "");
      let d = _geneCache[k];
      // species is re-derived from the IMMUTABLE gene (not the stored si) so the 1007-animal roster remap
      // applies to every pet with zero on-chain writes — stored si is legacy/ignored. sp is unchanged (TIER_CUM).
      if (!d) { const gene = BigInt(gs); d = _geneCache[k] = { gene, animal: G.animalOf(G.speciesIdOf(gene, p.sp, p.rolls), p.sp), base: G.baseStats(gene, p.sp, p.rolls) }; }
      p.gene = d.gene; p.animal = d.animal; p.base = d.base;
    } else { p.gene = null; p.animal = null; p.base = null; }
    p.dead = cur != null && cur > p.fu;
    p.tier = G.TIERS[p.sp] || null;
    p.resting = !p.dead && cur != null && cur < p.ex;       // post-battle exhaustion (no new fights)
    p.restBlocks = p.resting ? p.ex - cur : 0;
    p.mine = dapp.me && p.owner === dapp.me;
    // #249: the gene is H(pid) — no block hash — so an egg is hatchable from block bh+1 and never goes stale.
    // INVARIANT: nothing here waits on a block hash; the egg's animal was public before it was bought (eggAnimalOf).
    p.hatchReady = !p.hatched && cur != null && cur >= p.bh + 1;
    p.stale = false;
    // Board maps are keyed `id * stride + cell` by the exec node's view decoder — the same convention every
    // other game reads. This used to concatenate `pid + "|" + i`, a key the decoder never emits, so EVERY
    // trained stat point silently rendered as zero while the chain was paying on the real number.
    p.bonus = p.gene ? G.STAT_NAMES.map((_n, i) => Number(_m(sto, "tb")[pid * 10 + i] || 0)) : null;
    // gear points, from equipment worn right now — the contract folds these into the same effective stat
    p.gear = p.gene ? G.STAT_NAMES.map((_n, i) => Number(_m(sto, "gb")[pid * 10 + i] || 0)) : null;
    // training progress toward the next +1 (#249 meter, pets.py _train_resolve): tp[pid*10+i] in 1/TRAIN_STEP of a point
    p.tp = p.gene ? G.STAT_NAMES.map((_n, i) => Number(_m(sto, "tp")[pid * G.TP_ROW + i] || 0)) : null;
    p.trade = p.si ? Number(p.si) % NJOBS : null;
    p.level = G.levelOf(p.tf || 0);
    p.label = p.nm ? p.nm : (p.hatched ? AN(p.animal) : window.t("pets.egg", "Egg")) + " #" + String(pid).slice(-4);
    out[pid] = p;
  }
  return out;
}
function offersFrom(sto) {
  const os = _m(sto, "os"), out = {};
  for (const oid of Object.keys(os)) {
    out[oid] = { id: oid, buyer: String(_m(sto, "ob")[oid] || ""), pet: String(_m(sto, "op")[oid] || ""),
      value: _m(sto, "ov")[oid] || 0, state: _m(sto, "os")[oid] || 0, seen: Number(_m(sto, "ogc")[oid] || 0) };
  }
  return out;
}
function battlesFrom(sto) {
  const wa = _m(sto, "wa"), out = {};
  for (const bid of Object.keys(wa)) {
    out[bid] = { id: bid, by: String(_m(sto, "wo")[bid] || ""), a: String(wa[bid]), b: String(_m(sto, "wb")[bid]), ws: _m(sto, "ws")[bid] || 0,
      wp: _m(sto, "wp")[bid] || 0, wh: _m(sto, "wh")[bid] || 0, wn: _m(sto, "wn")[bid] || 0,
      ww: String(_m(sto, "ww")[bid] || ""), wd: _m(sto, "wd")[bid] || 0,
      // commit-reveal (wm == 1): commitments + revealed secrets ride as strings (256-bit words > 2^53)
      wm: Number(_m(sto, "wm")[bid] || 0), wrd: Number(_m(sto, "wrd")[bid] || 0),
      wc1: String(_m(sto, "wc1")[bid] || ""), wc2: String(_m(sto, "wc2")[bid] || ""),
      wr1: Number(_m(sto, "wr1")[bid] || 0), wr2: Number(_m(sto, "wr2")[bid] || 0),
      wx1: String(_m(sto, "wx1")[bid] || "0"), wx2: String(_m(sto, "wx2")[bid] || "0") };
  }
  return out;
}
// ---- HOMESTEAD: trades, bases, resources and gear -------------------------------------------------
// A pet is born to a TRADE (its species decides it, so every Beagle is the same kind of worker) and a base
// of that trade can be staffed with it. Production accrues lazily against the block cursor: nothing runs on
// a timer, so the numbers below are computed the same way the contract will when you collect.
// MIRRORS execnode/games/pets.py — tests/test_pets_homestead.py asserts these match, because they silently
// drifted once (RATE_DIV and FODDER_BLOCKS were left at their pre-tuning values and RARITY_RATE was never
// declared at all, which threw on every refresh and froze the whole page — nothing rendered, nothing hatched).
const NJOBS = 5, GEAR_SLOTS = 4, RATE_DIV = 9000, ACCRUE_CAP = 20000, MAX_LEVEL = 5;
const RARITY_RATE = 6;
// one unit of fodder buys this many blocks of life. Unlike bought food it does NOT scale with appetite —
// a farm's harvest feeds a glutton and a sparrow the same, which is the whole reward for farming.
const FODDER_BLOCKS = 200;
// endgame prices, also mirrored. Costs are SYMMETRIC across the four materials because every trade produces
// at the same rate — a simulated year showed any under-demanded resource piling into six figures.
const REROLL_ESSENCE = 10, REROLL_TIMBER = 10, REROLL_STONE = 10, REROLL_ORE = 10;
const FUSE_TIMBER = 20, FUSE_STONE = 20, FUSE_ORE = 20, FUSE_ESSENCE = 25;
const FUSE_MAX_TIER = 4;
const REROLL_FEE = 500000000n, FUSE_FEE = 1000000000n;   // burned — the sink that replaces the food burn
// = pets.py REROLL_STALE_EPOCHS: a pin this old may be re-pinned by a PAID reroll (the contract refuses to resolve it)
const REROLL_STALE_EPOCHS = 3900;
const BUILD_FEE = 5000000000n;                 // 0.5 NADO per level — mirrors the contract
const RES = [
  { k: "fodder", ic: "grain", name: () => window.t("pets.resFodder", "Fodder") },
  { k: "timber", ic: "log", name: () => window.t("pets.resTimber", "Timber") },
  { k: "stone",  ic: "rock", name: () => window.t("pets.resStone", "Stone") },
  { k: "ore",    ic: "pick", name: () => window.t("pets.resOre", "Ore") },
  { k: "essence", ic: "spark", name: () => window.t("pets.resEssence", "Essence") },
];
const TRADES = [
  { ic: "grain", name: () => window.t("pets.tradeFarmer", "Farmhand"), build: () => window.t("pets.bldFarm", "Farm") },
  { ic: "log", name: () => window.t("pets.tradeForester", "Forester"), build: () => window.t("pets.bldMill", "Sawmill") },
  { ic: "rock", name: () => window.t("pets.tradeMason", "Mason"), build: () => window.t("pets.bldQuarry", "Quarry") },
  { ic: "pick", name: () => window.t("pets.tradeMiner", "Miner"), build: () => window.t("pets.bldMine", "Mine") },
  { ic: "spark", name: () => window.t("pets.tradeSeeker", "Seeker"), build: () => window.t("pets.bldShrine", "Shrine") },
];
const GEAR_KIND = [
  { ic: "sword", name: () => window.t("pets.slotTool", "Tool") },
  { ic: "shield", name: () => window.t("pets.slotBarding", "Barding") },
  { ic: "heart", name: () => window.t("pets.slotCharm", "Charm") },
  { ic: "gem", name: () => window.t("pets.slotRelic", "Relic") },
];
let BASES = {}, ITEMS = {}, RESOURCES = [0, 0, 0, 0, 0], GEARED = {};   // GEARED: pid -> [iid per slot]

function basesFrom(sto) {
  const bo = _m(sto, "bo"), out = {};
  for (const bid of Object.keys(bo)) {
    const b = { id: bid, owner: String(bo[bid] || ""), trade: Number(_m(sto, "bt")[bid] || 0),
      level: Number(_m(sto, "bl")[bid] || 0), op: String(_m(sto, "bp")[bid] || "0"),
      since: Number(_m(sto, "bsi")[bid] || 0),
      pin: Number(_m(sto, "bdp")[bid] || 0),                  // the epoch the next find is ready at (0 = none yet)
      // #249: the next find follows the PUBLIC counter bdn at the rarity recorded at pin time (bdr) — findOf shows it
      n: Number(_m(sto, "bdn")[bid] || 0), rar: Number(_m(sto, "bdr")[bid] || 0) };
    b.mine = dapp.me && b.owner === dapp.me;
    // INVARIANT (pets.py _one_job): one pet, one workplace. A building whose worker is recorded at another building has
    // nobody working in it, whatever bp still says.
    const at = String(_m(sto, "wk")[b.op] || "0");
    if (at !== "0" && at !== bid) b.op = "0";
    b.staffed = b.op !== "0" && b.op !== "";
    const pet = b.staffed ? PETS[b.op] : null;
    // the contract's own rate: level x (10 + the operator's trade stat) x rarity, over RATE_DIV
    // mirrors the contract exactly: rarity is ADDITIVE, not a third multiplier (see _accrue)
    // INVARIANT (pets.py _accrue): only a living pet of the building's owner works. The clock stops when its belly ran
    // out, and a pet sold or given away earns nothing for its old owner.
    const own = pet && pet.owner === b.owner;
    b.works = !!(own && !pet.dead);
    b.rate = (own && pet.hatched)
      ? b.level * (10 + ((effOf(pet) || [])[b.trade] || 0) + RARITY_RATE * ((pet.sp || 1) - 1)) : 0;
    const elapsed = dapp.cursor == null ? 0 : Math.max(0, Math.min((own ? Math.min(dapp.cursor, pet.fu) : dapp.cursor) - b.since, ACCRUE_CAP));
    b.pending = Math.floor(elapsed * b.rate / RATE_DIV);
    b.capped = dapp.cursor != null && elapsed >= ACCRUE_CAP;
    out[bid] = b;
  }
  return out;
}
function itemsFrom(sto) {
  const io = _m(sto, "io"), out = {}, geared = {};
  for (const iid of Object.keys(io)) {
    const rec = String(io[iid] || "");
    if (!rec || rec === "0") continue;                        // scrapped
    const worn = String(_m(sto, "ie")[iid] || "0");
    // INVARIANT (pets.py UNEQUIP): worn gear goes with the pet, so its owner is the pet's owner; the recorded owner
    // counts only when the item is off, or the pet has no owner any more (released, merged away).
    const wearer = worn !== "0" ? PETS[worn] : null, owner = (wearer && wearer.owner && wearer.owner !== "0") ? wearer.owner : rec;
    const it = { id: iid, owner, kind: Number(_m(sto, "it")[iid] || 0),
      rarity: Number(_m(sto, "ir")[iid] || 1), worn: worn !== "0" ? worn : null,
      mine: dapp.me && owner === dapp.me, affixes: [],
      pin: Number(_m(sto, "irp")[iid] || 0),                     // a paid re-roll ready from this epoch
      n: Number(_m(sto, "irn")[iid] || 0) };                     // #249: rerolls resolved — the next one's salt (rerollOf)
    for (let k = 0; k < 3; k++) {
      const packed = Number(_m(sto, "ia")[iid * 3 + k] || 0);
      if (packed > 0) it.affixes.push({ stat: Math.floor(packed / 256), points: packed % 256 });
    }
    if (it.worn) (geared[it.worn] = geared[it.worn] || [])[it.kind] = it.id;
    out[iid] = it;
  }
  GEARED = geared;
  return out;
}
const myItems = () => Object.values(ITEMS).filter((i) => i.mine);
const tradeOf = (p) => (p && p.si) ? Number(p.si) % NJOBS : null;
const canWork = (p, trade) => p && p.hatched && !p.dead && tradeOf(p) === trade;

const myPets = () => Object.values(PETS).filter((p) => p.mine);
// the trades the player's own living, hatched pets can build, in TRADES order
const buildableTrades = () => TRADES.map((_T, i) => i).filter((i) => myPets().some((p) => canWork(p, i)));
let buildPicked = false;   // the player chose a building themselves: never move their choice
// effective stats: gene base + training + GEAR — the exact sum the contract fights and produces with
const effOf = (p) => (p.base && p.bonus) ? p.base.map((b, i) => b + p.bonus[i] + ((p.gear || [])[i] || 0)) : null;
const recordOf = (p) => (p.wins || 0) + "W–" + (p.loss || 0) + "L";
const lifeBlocks = (p) => dapp.cursor == null ? null : p.fu - dapp.cursor;
const dhm = (b) => { const d = Math.floor(b / BLOCKS_PER_DAY), h = Math.floor((b % BLOCKS_PER_DAY) * BLOCK_SECS / 3600);
  return d > 0 ? d + "d " + h + "h" : h > 0 ? h + "h " + Math.floor((b * BLOCK_SECS % 3600) / 60) + "m" : blocksToTime(b) + " min"; };
const lifeText = (p) => { const b = lifeBlocks(p); return b == null ? "…" : b <= 0 ? window.t("pets.lifeNone", "none") : dhm(b); };
// hunger moods drive the CSS animations: hungry under 3 days of belly, starving under 12 hours.
// Only HATCHED pets get them — an egg can't be fed, so nagging for food would be a lie.
const moodOf = (p) => { if (p.dead) return "dead"; if (!p.hatched) return ""; const b = lifeBlocks(p);
  return b == null ? "" : b < BLOCKS_PER_DAY / 2 ? "starving" : b < 3 * BLOCKS_PER_DAY ? "hungry" : ""; };

// ---- actions ---------------------------------------------------------------------------------------
const L = () => lsLoad(LS_P), Lsave = (v) => lsSave(LS_P, v);
// ADOPT HATCHES TOO (2026-12-18, "egg hatching takes too long"): the hatch rides the mint's own approval as its `then`,
// landing HATCH_THEN_AFTER blocks after the mint's earliest block. Measured on a real egg: mint in 735959, hatch signed by
// a second approval ~55 s later and landing at 735973 (each tx waits TX_INCLUSION_DELAY, 8 blocks, before any producer
// may include it), so the animal came ~90 s after the mint. Now one approval and one inclusion delay.
// INVARIANT: the hatch is valid from block mint + HATCH_DELAY + 1 (the gene blocks bh, bh+1 with bh = mint block +
// HATCH_DELAY), so THEN_AFTER = HATCH_DELAY + 1 + 2 blocks of slack for a mint that lands late. A later mint makes the
// hatch revert harmlessly (value-free) and selfHatching() below hands the egg back to the Hatch button.
const HATCH_THEN_AFTER = G.HATCH_DELAY + 3;
const SELF_HATCH_GRACE = 6;   // blocks past the hatch's earliest landing before the page offers the button again
// ---- EGG SHOP (#249) -------------------------------------------------------------------------------------------
// An egg's gene is H(pid) (pets.py MINT/_hatch), so its animal, stats and price are public before the call: the shop
// picks ids of the chosen rarity, shows each animal, and the mint buys exactly those ids at EGG_PRICE[tier].
// INVARIANT: the ids previewed are the ids minted (mintNext pops the stored list); a buyer never pays for a draw.
let shopSp = 1, shopPids = [];
const _tierOf = new Map();
const eggTier = (pid) => { let t = _tierOf.get(pid); if (t == null) { t = G.eggTierOf(pid); _tierOf.set(pid, t); } return t; };
function shopEggs(n) {
  shopPids = shopPids.filter((pid) => !USED.has(String(pid)) && eggTier(pid) === shopSp);
  for (let guard = 0; shopPids.length < n && guard < 3 * n; guard++) {
    const pid = G.eggOfTier(shopSp, randId());
    if (pid != null && !USED.has(String(pid)) && !shopPids.includes(pid)) { _tierOf.set(pid, shopSp); shopPids.push(pid); }
  }
  return shopPids.slice(0, n);
}
const eggPreview = (pid) => { const e = G.eggAnimalOf(pid), animal = G.animalOf(e.si, e.sp);
  return { id: pid, gene: e.gene, sp: e.sp, animal, rolls: null, base: G.baseStats(e.gene, e.sp) }; };
function renderShop(qty) {
  const box = $("eggShop"); if (!box) return [];
  const pids = shopEggs(qty);
  box.innerHTML = pids.map((pid) => { const e = eggPreview(pid);
    return `<div class="card" style="flex:0 0 120px;padding:6px;text-align:center"><div style="height:72px">${petBody(e, "pet-idle")}</div>
      <div class="small"><b>${esc(AN(e.animal))}</b></div><div class="small dim">${esc(G.TIERS[e.sp].rarity)} · ${icon("bolt", 11)} ${e.base.reduce((a, b) => a + b, 0)}</div>
      <div class="small">${rawToNado(G.EGG_PRICE[e.sp])} NADO</div></div>`; }).join("");
  return pids;
}
function mint(pid) {
  const price = G.eggPriceOf(pid);
  if (!canPay(dapp, price, "Adopting an egg")) return;
  const l = L(); l[pid] = { ts: Date.now(), selfHatch: 1, hatchPending: Date.now() }; Lsave(l); active = pid;
  dapp.call("mint", [pid], price, "adopt egg #" + pid + " · " + AN(G.animalOf(G.eggAnimalOf(pid).si, G.eggAnimalOf(pid).sp)) + " · " + rawToNado(price) + " NADO", { pid, phase: "mint" },
            { then: { op: "call", contract: CID, method: "hatch", args: [Number(pid)] }, thenAfter: HATCH_THEN_AFTER });
}
// the adopt's own hatch is still on its way: keep the egg out of the Hatch button (a second hatch would only revert)
const selfHatching = (p) => { const e = L()[p.id]; return !!(e && e.selfHatch) && !p.hatched && dapp.cursor != null && dapp.cursor < p.bh + 1 + HATCH_THEN_AFTER + SELF_HATCH_GRACE; };
// BUY MULTIPLE: adopt the N eggs on show. Each mint takes a wallet round-trip, so they're chained — mint one, and on
// return maybeAutoMint() fires the next until the list is empty. The list of ids lives in localStorage so it survives
// the redirects. A shortfall stops the batch (canPay guards each).
const MINTQ = "nado_pets_mintl";
const mintQueue = () => { try { const q = JSON.parse(localStorage.getItem(MINTQ) || "[]"); return Array.isArray(q) ? q : []; } catch (e) { return []; } };
const setMintQueue = (q) => { try { q.length ? localStorage.setItem(MINTQ, JSON.stringify(q)) : localStorage.removeItem(MINTQ); } catch (e) {} };
function mintMany() {
  const n = Math.max(1, Math.min(20, parseInt($("mintQty").value, 10) || 1));
  const pids = shopEggs(n);
  if (!pids.length) return;
  if (pids.length === 1) return mint(pids[0]);
  const total = pids.reduce((a, pid) => a + G.eggPriceOf(pid), 0n);
  if (!canPay(dapp, total, "Adopting " + pids.length + " eggs")) return;
  setMintQueue(pids);
  mintNext();
}
function mintNext() {
  const q = mintQueue();
  if (!q.length) return;
  const pid = q.shift(); setMintQueue(q);   // pop BEFORE the redirect so the list is right when we come back
  if (USED.has(String(pid))) return mintNext();          // taken meanwhile: skip it rather than revert
  mint(pid);
}
function maybeAutoMint() {
  const q = mintQueue();
  if (!q.length || !dapp.me || dapp.inflight || dapp.busy("mint")) return;   // wait for the current mint to confirm first (incl. the click→sign gap)
  if (dapp.exec < G.eggPriceOf(q[0])) { setMintQueue([]); return; }        // out of funds — stop
  mintNext();
}
function hatch(pid) {
  if (dapp.busy("hatch", "pid", pid)) return;   // click-time SDK gate (button gating is also busy()-driven in render)
  const l = L(); (l[pid] = l[pid] || { ts: Date.now() }).hatchPending = Date.now(); Lsave(l);   // stamp: marks "I hatched this one" so maybePlayHatch plays the crack animation for MY egg only
  dapp.call("hatch", [Number(pid)], null, "hatch egg #" + pid, { pid, phase: "hatch" });   // pid MUST be an int: the contract computes gene = HASH(bh0+bh1+pid); a string pid reverts on the ADD
}
// HATCH ALL: spam-adopting leaves several ready eggs; hatching them one card at a time feels stuck. This
// hatches EVERY ready egg — the wallet redirect serialises each (value-free hatch → auto-signs, a quick
// bounce), and on return maybeAutoHatch() fires the next until none remain. Flag survives the round-trips.
const readyEggs = () => myPets().filter((p) => !p.hatched && !p.dead && p.hatchReady && !selfHatching(p));
function hatchAll() {
  const eggs = readyEggs();
  if (!eggs.length) return;
  try { localStorage.setItem("nado_pets_hatchall", "1"); } catch (e) {}
  active = eggs[0].id; hatch(eggs[0].id);
}
function maybeAutoHatch() {
  if (localStorage.getItem("nado_pets_hatchall") !== "1") return;
  if (!dapp.me || dapp.inflight || dapp.busy("hatch")) return;   // wait for the current hatch to confirm first (busy() covers the click→sign gap the 3s tick could race into)
  const eggs = readyEggs();
  if (!eggs.length) { try { localStorage.removeItem("nado_pets_hatchall"); } catch (e) {} return; }
  hatch(eggs[0].id);
}
// #249: no rebirth — an egg's animal is H(its id), so an egg left any length of time still hatches as itself. The
// contract keeps the method for safety; the page never sends it (the live contract held no unhatched egg at the upgrade).
function feed(pid, raw) {
  const p = PETS[pid]; if (!p) return;
  const blocks = G.feedBlocks(raw, p.ap);
  if (blocks < 1) return alertBar(window.t("pets.mealTooSmall", "That meal is too small — it wouldn't buy a single block of life (this pet's appetite costs {cost} NADO per block).", { cost: rawToNado(G.feedCost(1, p.ap)) }));
  if (lifeBlocks(p) + blocks > G.BELLY_CAP) return alertBar(window.t("pets.tooMuchFood", "Too much food — the belly holds at most 30 days ahead. Use the fill-belly preset instead."));
  if (!canPay(dapp, raw, "This meal")) return;
  dapp.call("feed", [Number(pid)], raw, "feed " + PETS[pid].label + " · " + rawToNado(raw) + " NADO (+" + (blocks / BLOCKS_PER_DAY).toFixed(1) + "d)", { pid, phase: "feed", fu0: p.fu });
}
// ---- HOMESTEAD actions ----------------------------------------------------------------------------
function buildBase(trade, builderPid) {
  if (dapp.busy("build")) return notify(confirmingLabel());
  const p = PETS[builderPid];
  if (!canWork(p, trade)) {
    // NEVER A DEAD BUTTON (2026-12-19, a player: "raising a farm does nothing"). The Raise button used to be DISABLED
    // while no pet of the player's had the chosen trade, and a disabled button swallows the click without a word: the
    // only explanation was a dim line under it. The button now stays live, and the click says what is missing and
    // offers the building the player's own pets CAN raise. INVARIANT: btnBuild is disabled only while a build is in flight.
    const can = buildableTrades();
    if (!myPets().some((x) => canWork(x, trade))) {
      const alt = can.length ? can[0] : -1;
      return alertBar(window.t("pets.buildNoHint", "None of your pets is a {trade}. Every species has one trade — adopt or buy one that does.",
          { trade: TRADES[trade].name() }),
        alt >= 0 ? window.t("pets.buildInstead", "Raise a {bld} instead", { bld: TRADES[alt].build() }) : undefined,
        alt >= 0 ? () => { buildPicked = true; $("buildTrade").value = String(alt); renderHomestead(); } : undefined);
    }
    return alertBar(window.t("pets.needTrade", "A {trade} has to raise a {bld} — pick a pet born to that trade.",
      { trade: TRADES[trade].name(), bld: TRADES[trade].build() }));
  }
  if (!canPay(dapp, BUILD_FEE, window.t("pets.thisBuild", "This building"))) return;
  const bid = randId();
  dapp.call("build", [bid, trade, Number(builderPid)], BUILD_FEE,
    window.t("pets.callBuild", "raise a {bld}", { bld: TRADES[trade].build() }), { bid, phase: "build" });
}
function upgradeBase(bid, builderPid) {
  const b = BASES[bid];
  if (!b || dapp.busy("upgb", "bid", bid)) return notify(confirmingLabel());
  const cost = BUILD_FEE * BigInt(b.level + 1);
  if (!canPay(dapp, cost, window.t("pets.thisUpgrade", "This upgrade"))) return;
  dapp.call("upgrade", [Number(bid), Number(builderPid)], cost,
    window.t("pets.callUpgrade", "upgrade {bld} to level {n}", { bld: TRADES[b.trade].build(), n: b.level + 1 }),
    { bid, phase: "upgb", lvl0: b.level });
}
function staffBase(bid, pid) {
  if (dapp.busy("staff", "bid", bid)) return notify(confirmingLabel());
  dapp.call("staff", [Number(bid), Number(pid) || 0], null,
    Number(pid) ? window.t("pets.callStaff", "put {pet} to work", { pet: (PETS[pid] || {}).label || pid })
                : window.t("pets.callUnstaff", "clock off"), { bid, phase: "staff", op0: (BASES[bid] || {}).op, pid: String(Number(pid) || 0) });
}
const collectBase = (bid) => { if (dapp.busy("collect", "bid", bid)) return; dapp.call("collect", [Number(bid)], null,
  window.t("pets.callCollect", "collect the harvest"), { bid, phase: "collect", since0: (BASES[bid] || {}).since }); };
// COLLECT ALL: a base per call (the contract settles one at a time), serialised the same way Hatch all is.
function collectAll() {
  const due = Object.values(BASES).filter((b) => b.mine && b.pending > 0);
  if (!due.length) return alertBar(window.t("pets.nothingDue", "Nothing to collect yet — your bases need time to work."));
  try { localStorage.setItem("nado_pets_collectall", "1"); } catch (e) {}
  collectBase(due[0].id);
}
function maybeAutoCollect() {
  if (localStorage.getItem("nado_pets_collectall") !== "1") return;
  if (!dapp.me || dapp.inflight || dapp.busy("collect")) return;
  const due = Object.values(BASES).filter((b) => b.mine && b.pending > 0);
  if (!due.length) { try { localStorage.removeItem("nado_pets_collectall"); } catch (e) {} return; }
  collectBase(due[0].id);
}
function provision(pid, units) {
  if (dapp.busy("provision", "pid", pid)) return notify(confirmingLabel());
  if (units <= 0) return alertBar(window.t("pets.noFodder", "No fodder in store — staff a Farm to grow some."));
  dapp.call("provision", [Number(pid), Number(units)], null,
    window.t("pets.callProvision", "feed {pet} from the barn", { pet: (PETS[pid] || {}).label || pid }),
    { pid, phase: "provision", fu0: (PETS[pid] || {}).fu });
}
const equipItem = (iid, pid) => { if (dapp.busy("equip", "iid", iid)) return notify(confirmingLabel());
  dapp.call("equip", [Number(iid), Number(pid)], null, window.t("pets.callEquip", "equip item #{id}", { id: iid }), { iid, phase: "equip" }); };
// the guard must ask about the phase the call actually registers: busy("equip") can never see an
// unequip pend, and an ungated Take-off signs a duplicate on every re-tap (the second one reverts).
const unequipItem = (iid) => { if (dapp.busy("unequip", "iid", iid)) return notify(confirmingLabel());
  dapp.call("unequip", [Number(iid)], null, window.t("pets.callUnequip", "unequip item #{id}", { id: iid }), { iid, phase: "unequip" }); };
// FUSE: feed one item to another of the same slot to lift its tier. This is what a bag full of junk is FOR —
// item supply grows forever while a pet only has four slots, so without a permanent use the flood becomes
// worthless and the chase ends. It stops below the top tiers on purpose: the best gear stays findable-only.
function fuseItems(targetId, foodId) {
  const t = ITEMS[targetId], f = ITEMS[foodId];
  if (!t || !f || dapp.busy("fuse", "iid", targetId)) return notify(confirmingLabel());
  const nt = t.rarity + 1;
  if (RESOURCES[1] < nt * FUSE_TIMBER || RESOURCES[2] < nt * FUSE_STONE
      || RESOURCES[3] < nt * FUSE_ORE || RESOURCES[4] < nt * FUSE_ESSENCE)
    return alertBar(window.t("pets.needFuse", "Fusing costs {t} <i data-ic=\"log\"></i>, {s} <i data-ic=\"rock\"></i>, {o} <i data-ic=\"pick\"></i>, {e} <i data-ic=\"spark\"></i> and {f} NADO.",
      { t: nt * FUSE_TIMBER, s: nt * FUSE_STONE, o: nt * FUSE_ORE, e: nt * FUSE_ESSENCE, f: rawToNado(FUSE_FEE) }));
  if (!canPay(dapp, FUSE_FEE, window.t("pets.thisFuse", "This fusion"))) return;
  dapp.call("fuse", [Number(targetId), Number(foodId)], FUSE_FEE,
    window.t("pets.callFuse", "fuse #{f} into #{t}", { f: foodId, t: targetId }),
    { iid: targetId, phase: "fuse", r0: t.rarity });
}
const scrapItem = (iid) => { if (dapp.busy("scrap", "iid", iid)) return notify(confirmingLabel());
  dapp.call("scrap", [Number(iid)], null, window.t("pets.callScrap", "scrap item #{id} for essence", { id: iid }), { iid, phase: "scrap" }); };
// A pin is ready once the exec cursor enters its epoch (the contract's own gate). Pins only PACE finds and rerolls
// since #249; the result comes from a public counter (bdn / irn), never a beacon.
const pinReady = (pin) => !!pin && dapp.cursor != null && dapp.cursor >= pin * EPOCH_LENGTH;
const pinWait = (pin) => blocksToTime(Math.max(0, pin * EPOCH_LENGTH - (dapp.cursor || 0)));
// INVARIANT: pinStale matches the contract's re-pin gate (cursor >= (irp + REROLL_STALE_EPOCHS) * EPOCH_LENGTH),
// because the reroll button only offers the paid re-pin when the contract would accept it.
const pinStale = (pin) => !!pin && dapp.cursor != null && dapp.cursor >= (pin + REROLL_STALE_EPOCHS) * EPOCH_LENGTH;
// RE-ROLL is two calls: this one PAYS and pins a later epoch (the affixes do not change yet); once that epoch is
// reached, resolveReroll (value-free, anyone may send it) applies the affixes the page showed (G.rerollOf).
function rerollItem(iid) {
  const it = ITEMS[iid];
  if (!it || dapp.busy("reroll", "iid", iid)) return notify(confirmingLabel());
  // a STALE pin (the contract no longer resolves it) is re-pinned by a fresh, fully paid reroll below
  if (it.pin && !pinStale(it.pin)) return pinReady(it.pin) ? resolveReroll(iid) : notify(window.t("pets.rerollAt", "Re-roll paid — it applies from epoch {e} (~{time})", { e: it.pin, time: pinWait(it.pin) }));
  const cost = it.rarity * REROLL_ESSENCE;
  const mt = it.rarity * REROLL_TIMBER, ms = it.rarity * REROLL_STONE, mo = it.rarity * REROLL_ORE;
  if (RESOURCES[4] < cost || RESOURCES[1] < mt || RESOURCES[2] < ms || RESOURCES[3] < mo)
    return alertBar(window.t("pets.needReroll2", "Rerolling this costs {e} <i data-ic=\"spark\"></i>, {t} <i data-ic=\"log\"></i>, {s} <i data-ic=\"rock\"></i>, {o} <i data-ic=\"pick\"></i> and {f} NADO.",
      { e: cost, t: mt, s: ms, o: mo, f: rawToNado(REROLL_FEE) }));
  if (!canPay(dapp, REROLL_FEE, window.t("pets.thisReroll", "This re-roll"))) return;
  dapp.call("reroll", [Number(iid)], REROLL_FEE,
    window.t("pets.callReroll", "re-roll item #{id}", { id: iid }), { iid, phase: "reroll", pin0: it.pin || 0 });
}
const resolveReroll = (iid) => { if (dapp.busy("rerollres", "iid", iid)) return;
  dapp.call("reroll", [Number(iid)], null, window.t("pets.callRerollApply", "apply the re-roll of item #{id}", { id: iid }), { iid, phase: "rerollres" }); };
// a re-roll whose epoch is reached applies itself (value-free -> signs in the background), one per tick
function maybeAutoRerollResolve() {
  // a stale pin is left to its owner's paid re-roll: phase 2 would only revert
  const ready = myItems().filter((it) => it.pin && pinReady(it.pin) && !pinStale(it.pin));
  dapp.autoCollect(ready, (it) => resolveReroll(it.id), { phase: "rerollres", key: (it) => "rr:" + it.id + ":" + it.pin });
}

// trainBusy(pid): a train call is between click and its session appearing on-chain. The contract allows ONE
// session per pet (a second `train` while p.th is set just REVERTS, fee refunded) — so during the whole
// submit→land window (sign ~1s + mine + poll, easily 10-20s) every extra click would burn a wallet round-trip
// on a guaranteed no-op with zero feedback ("I clicked and nothing happened"). The SDK's click-time pending
// registry (dapp.busy is TRUE from the click until the session is seen on-chain) carries the whole window.
const trainBusy = (pid) => {
  const p = PETS[pid];
  return !!(p && p.th) || dapp.busy("train", "pid", pid);   // session open on-chain, or clicked/confirming
};
function train(pid, i) {
  if (trainBusy(pid)) return notify(window.t("pets.trainBusy", "One training session at a time — this one is still confirming on-chain…"));
  if (!canPay(dapp, G.TRAIN_FEE, "Training")) return;
  const l = L(); const r = (l[pid] = l[pid] || { ts: Date.now() }); r.trainPending = 1; r.trainStat = G.STAT_NAMES[i]; Lsave(l);
  dapp.call("train", [Number(pid), i], G.TRAIN_FEE, "train " + PETS[pid].label + " · " + G.STAT_NAMES[i] + " · 0.5 NADO", { pid, phase: "train" });
}
const trainResolve = (pid) => dapp.call("train_resolve", [Number(pid)], null, "record training progress for " + PETS[pid].label, { pid, phase: "trainres" });
// AUTO-RECORD: a finished training session records its progress the block after it was booked (value-free →
// signs silently in the background; #249 adds a known step, no roll), so there is nothing to tap. One per refresh tick.
function maybeAutoReveal() {
  const ready = myPets().filter((p) => p.th && dapp.cursor != null && dapp.cursor >= p.th + 1);   // #249: no block hash
  // phase-scoped: a record's input is already fixed on-chain, so only another in-flight record may hold it.
  // Without the phase, ANY pend starves it — and a staked pend (feed/train/build/fuse…) holds the full
  // 2-minute TTL, which is two minutes of finished trainings sitting unrevealed behind an unrelated tx.
  dapp.autoCollect(ready, (p) => trainResolve(p.id), { phase: "trainres", key: (p) => "reveal:" + p.id });
}
function challenge(theirPid) {
  const myPid = parseInt($("myPetSel").value, 10);
  if (!myPid) return alertBar(window.t("pets.pickFighter", "Pick which of your pets fights — you need a living, hatched pet (adopt one below)."));
  const mine = PETS[myPid], theirs = PETS[theirPid];
  if (mine && mine.resting) return alertBar(window.t("pets.mineExhausted", "{label} is exhausted from its last battle — rested again in {time}.", { label: mine.label, time: dhm(mine.restBlocks) }));
  if (theirs && theirs.resting) return alertBar(window.t("pets.theirsExhausted", "{label} is exhausted from its last battle — challenge it again in {time}.", { label: theirs.label, time: dhm(theirs.restBlocks) }));
  const stake = $("stakeAmt").value.trim() === "" || $("stakeAmt").value.trim() === "0" ? 0n : nadoToRaw($("stakeAmt").value);
  if (stake == null) return alertBar(window.t("pets.enterStake", "Enter a stake in NADO (0 for a friendly-but-deadly match)."));
  if (stake > 0n && !canPay(dapp, stake, "This challenge")) return;
  const bid = randId();
  // #249 OPEN BATTLE: the duel is a function of (bid, both pets' stats), public before either side stakes, so no secret
  // exists. The two pets are remembered only so the arena can
  // stage the fight while the challenge is on its way (renderArena). INVARIANT: no secret, no draw.
  const all = lsLoad(LS_B); all[bid] = { side: "a", ts: Date.now(), pa: String(myPid), pb: String(theirPid) }; lsSave(LS_B, all);
  // INVARIANT (pets.py CHALLENGE): the challenge names the result its owner sees now; accept settles only that result.
  const effA = mine && effOf(mine), effB = theirs && effOf(theirs);
  if (!effA || !effB) return alertBar(window.t("pets.battlePetGone", "A pet in this battle is no longer on the chain."));
  dapp.call("challenge", [bid, myPid, Number(theirPid), G.battleExpect(G.battleOpenOf(bid, effA, effB))], stake > 0n ? stake : null,
    "challenge " + PETS[theirPid].label + " with " + PETS[myPid].label + (stake > 0n ? " · stake " + rawToNado(stake) + " NADO" : ""),
    { bid, phase: "challenge" });   // no forced confirm — the WALLET decides (like chess joins): default wallets still get the visible confirm via needui→redirect, auto-sign-all plays uninterrupted
}
function acceptBattle(bid) {
  const b = BATTLES[bid]; if (!b) return;
  const stake = BigInt(b.ws || 0);
  if (stake > 0n && !canPay(dapp, stake, "Accepting this battle")) return;
  let commit = 0n;
  if (b.wm === 2) {
    // #249: pass the result this page SHOWED (battleExpect of the open duel over the pets' effective stats now). The
    // contract settles in the same call if it computes the same; if a pet's stats moved in between it refunds both
    // stakes instead, so nobody is ever settled on a result they did not see. INVARIANT: same stats as renderArena.
    const pa = PETS[b.a], pb = PETS[b.b], effA = pa && effOf(pa), effB = pb && effOf(pb);
    if (!effA || !effB) return alertBar(window.t("pets.battlePetGone", "A pet in this battle is no longer on the chain."));
    commit = BigInt(G.battleExpect(G.battleOpenOf(Number(bid), effA, effB)));
    if (challengeMoved(b)) return alertBar(movedText());
  } else return alertBar(window.t("pets.battleOldRules", "This battle was issued under the earlier rules; it can be withdrawn by its challenger."));
  dapp.call("accept", [Number(bid), commit], stake > 0n ? stake : null, "accept battle #" + bid + (stake > 0n ? " · stake " + rawToNado(stake) + " NADO" : ""), { bid, phase: "accept" });   // wallet-policy confirm (see challenge)
}
// #249: battles are OPEN (wm 2): accept settles them inline, so this page sends no reveal, settle or reclaim. Battles of
// the older rules (wm 0 block-hash, wm 1 commit-reveal) can no longer be issued, and the live contract held none at the
// upgrade; the contract keeps reveal_battle / resolve_battle / refund_battle for safety.
const cancelBattle = (bid) => dapp.call("cancel_battle", [Number(bid)], null, "withdraw challenge #" + bid, { bid, phase: "cancelb" });
function nameIt(pid) {
  const name = $("nameInput").value.trim().slice(0, 24);
  if (!name) return alertBar(window.t("pets.pickName", "Pick a name — it's permanent, like a real pet's."));
  dapp.call("name", [Number(pid), name], null, 'name pet #' + pid + ' "' + name + '" (permanent)', { pid, phase: "rename" }, { confirm: 1 });
}
function listPet(pid) {
  const raw = nadoToRaw($("listPrice").value);
  if (!raw) return alertBar(window.t("pets.enterAsk", "Enter your ask price in NADO."));
  dapp.call("list", [Number(pid), raw], null, "sell " + PETS[pid].label + " · ask " + rawToNado(raw) + " NADO", { pid, phase: "market", mp0: PETS[pid].price }, { confirm: 1 });
}
const unlistPet = (pid) => dapp.call("unlist", [Number(pid)], null, "remove " + PETS[pid].label + " from the market", { pid, phase: "market", mp0: PETS[pid].price });
function buyPet(pid) {
  const p = PETS[pid]; if (!p || !p.price) return;
  const price = BigInt(p.price);
  if (!canPay(dapp, price, "Buying this pet")) return;
  dapp.call("buy", [Number(pid), p.gearOff], price, "buy " + p.label + " · " + rawToNado(price) + " NADO", { pid, phase: "buy" }, { confirm: 1 });
}
function makeOffer(pid) {
  const p = PETS[pid]; if (!p) return;
  const raw = nadoToRaw($("offerAmt").value);
  if (!raw) return alertBar(window.t("pets.enterOffer", "Enter your offer in NADO."));
  if (!canPay(dapp, raw, "This offer")) return;
  const oid = randId();
  dapp.call("offer", [oid, Number(pid), p.gearOff], raw, "offer " + rawToNado(raw) + " NADO for " + p.label, { pid, oid, phase: "offer" }, { confirm: 1 });
}
const acceptOffer = (oid, label) => dapp.call("accept_offer", [Number(oid)], null, "accept offer #" + oid + (label ? " for " + label : ""), { oid, phase: "offeract" }, { confirm: 1 });
const cancelOffer = (oid) => dapp.call("cancel_offer", [Number(oid)], null, "withdraw offer #" + oid, { oid, phase: "offeract" });
async function transfer(pid) {
  let to = $("xferTo").value.trim();
  if (to.startsWith("@")) {
    try { const r = await (await fetch(base() + "/resolve_alias?name=" + encodeURIComponent(to.slice(1)), { cache: "no-store" })).json(); to = r.address || r.owner || ""; }
    catch { to = ""; }
    if (!to) return alertBar(window.t("pets.aliasNoResolve", "That @alias doesn't resolve to an address."));
  }
  if (!to || to.length !== ADDR_LEN) return alertBar(window.t("pets.enterRecipient", "Enter the receiving NADO address or a registered @alias."));
  if (to === dapp.me) return alertBar(window.t("pets.thatsYou", "That's you — pick another wallet."));
  dapp.call("transfer", [Number(pid), to], null, "transfer " + PETS[pid].label + " to " + shortAddr(to), { pid, phase: "xfer" }, { confirm: 1 });
}
// same-species duplicates you own that could be MERGED INTO p (hatched + rested; dead ones count — they're
// cleanup fodder). `q.animal === p.animal` is exact-species (animalOf returns the one roster object per si).
function combineDups(p) {
  if (!p || !p.hatched || !p.animal) return [];
  const cur = dapp.cursor;
  return myPets().filter((q) => q.id !== p.id && q.hatched && q.animal === p.animal && cur != null && cur >= q.ex);
}
function combine(keepPid) {
  const p = PETS[keepPid]; if (!p || !p.mine || p.dead) return;
  const dups = combineDups(p);
  if (!dups.length) return alertBar(window.t("pets.noDup", "You need a second pet of the same species — hatched and not in a battle — to combine into this one."));
  dups.sort((a, b) => (a.dead ? 0 : 1) - (b.dead ? 0 : 1) || a.pw - b.pw);   // spend a dead dupe first, else the weakest
  const fodder = dups[0], i = G.combineStatOf(p.gene, fodder.gene);
  dapp.call("combine", [Number(keepPid), Number(fodder.id)], null,
    window.t("pets.combineDesc", "combine {c} into {k} → +1 {stat} (the merged pet is gone)", { c: fodder.label, k: p.label, stat: G.STAT_NAMES[i] }),
    { pid: keepPid, phase: "combine" }, { confirm: 1 });
}
function release(pid) {
  const p = PETS[pid]; if (!p || !p.mine) return;
  dapp.call("release", [Number(pid)], null,
    window.t("pets.releaseDesc", "release {n} into the wild — gone forever, frees your roster (no reward)", { n: p.label }),
    { pid, phase: "release" }, { confirm: 1 });
}

// ---- refresh loop ----------------------------------------------------------------------------------
let BURNED = 0n;
async function refreshAll() {
  await dapp.refresh();
  try { BURNED = BigInt((await (await fetch(base() + "/exec/bridge?ns=default&provisional=1", { cache: "no-store" })).json()).balances.burn || 0); } catch {}
  const sto = await dapp.storage();
  if (sto) {
    BATTLES = battlesFrom(sto); OFFERS = offersFrom(sto);
    // hashes we need: the active egg's gene blocks, pending trainings, accepted battles
    const want = [];
    const pre = petsFrom(sto);
    for (const p of Object.values(pre)) {
      if (!p.hatched && dapp.cursor != null && dapp.cursor >= p.bh + 1 && dapp.cursor < p.bh + G.STALE) want.push(p.bh, p.bh + 1);
      if (p.th && dapp.cursor != null && dapp.cursor >= p.th + 1) want.push(p.th, p.th + 1);
    }
    for (const b of Object.values(BATTLES)) if (b.wn === 2 && !b.wm && dapp.cursor != null && dapp.cursor >= b.wh + 1) want.push(b.wh, b.wh + 1);
    // FAST provisional: genes/training/battles are PUBLIC randomness the contract re-validates at
    // hatch/resolve — a pre-finality reorg just reverts that tx visibly, never a silent unfairness
    if (want.length) await dapp.blockHashes(want.slice(0, 40), { fast: true });
    PETS = petsFrom(sto);                       // re-derive with hashes cached (hatchReady)
    BASES = basesFrom(sto);                     // homestead: bases derive their pending yield from PETS
    ITEMS = itemsFrom(sto);
    // resource balances live in hash-keyed slots the storage view can't enumerate, so they come from the
    // contract's own res_of view — one call per resource, only while signed in
    if (dapp.me) {
      const got = await Promise.all(RES.map((_r, k) => dapp.view("res_of", [dapp.me, k])));
      RESOURCES = got.map((v) => Number(v || 0));
    }
    // prune local records that never landed
    const l = L(); let ch = false;
    for (const pid of Object.keys(l)) if (!PETS[pid] && Date.now() - (l[pid].ts || 0) > 600000) { delete l[pid]; ch = true; }
    if (ch) Lsave(l);
    await resolveAliases(Object.values(PETS).map((p) => p.owner).concat([dapp.me]).filter(Boolean).slice(0, 60));
    // retire the optimistic "confirming…" line once the action's effect is visible on-chain (SDK also
    // covers the 3-min expiry + tip-advance fallback). EVERY phase must be covered by this predicate.
    dapp.settleInflight((f) => {
      const p = PETS[f.pid], b = BATTLES[f.bid], o = OFFERS[f.oid];
      return (f.phase === "mint" && p) || (f.phase === "hatch" && p && p.hatched)
        || (f.phase === "buy" && p && p.mine) || (f.phase === "feed" && p && p.fu > (f.fu0 || 0))
        || (f.phase === "train" && p && p.th) || (f.phase === "trainres" && p && !p.th)
        || (f.phase === "rename" && p && p.nm) || (f.phase === "xfer" && p && !p.mine)
        || (f.phase === "market" && p && String(p.price) !== String(f.mp0))
        || (f.phase === "offer" && o) || (f.phase === "offeract" && o && o.state === 2)
        || (f.phase === "challenge" && b) || (f.phase === "accept" && b && b.wn >= 2)
        || ((f.phase === "resolveb" || f.phase === "cancelb") && b && b.wn === 3)
        // homestead
        || (f.phase === "build" && !!BASES[f.bid])
        || (f.phase === "upgb" && BASES[f.bid] && BASES[f.bid].level > (f.lvl0 || 0))
        || (f.phase === "staff" && BASES[f.bid] && String(BASES[f.bid].op) !== String(f.op0))
        || (f.phase === "collect" && BASES[f.bid] && BASES[f.bid].since > (f.since0 || 0))
        || (f.phase === "provision" && p && p.fu > (f.fu0 || 0))
        || (f.phase === "equip" && ITEMS[f.iid] && ITEMS[f.iid].worn)
        || (f.phase === "unequip" && ITEMS[f.iid] && !ITEMS[f.iid].worn)
        || (f.phase === "scrap" && !ITEMS[f.iid])
        // pin0 = the pin the call replaced (a stale re-pin): the call landed once the pin is a different one
        || (f.phase === "reroll" && ITEMS[f.iid] && !!ITEMS[f.iid].pin && ITEMS[f.iid].pin !== (f.pin0 || 0))
        || (f.phase === "rerollres" && (!ITEMS[f.iid] || !ITEMS[f.iid].pin))
        || (f.phase === "revealb" && b && (f.side === "a" ? !!b.wr1 : !!b.wr2))
        || (f.phase === "fuse" && ITEMS[f.iid] && ITEMS[f.iid].rarity > (f.r0 || 0));
    });
    maybeAutoCollect(); // continue a "Collect all" sweep once the previous base has settled
    maybeAutoHatch();   // continue a "Hatch all" run once the previous hatch has confirmed
    maybeAutoMint();    // continue a "Adopt N eggs" batch once the previous mint has confirmed
    maybeAutoReveal();  // auto-reveal any finished training the moment its result blocks finalize
    maybeAutoRerollResolve();  // apply a paid re-roll once its epoch is reached
  }
  render();
}

// ---- render ----------------------------------------------------------------------------------------
function statRow(p, i, busy) {
  const base = p.base[i], bonus = p.bonus[i], val = base + bonus;
  // #249: a session adds a KNOWN step of progress (trainStep over the EFFECTIVE stat, gear included, as pets.py
  // _train_resolve reads it); a full TRAIN_STEP is +1. INVARIANT: the row shows the step and sessions left, never odds.
  const eff = (effOf(p) || [])[i] ?? val, prog = (p.tp || [])[i] || 0, step = G.trainStep(p.sp, eff);
  const left = G.sessionsToPoint(prog, p.sp, eff), pct = Math.floor(100 * prog / G.TRAIN_STEP);
  const canTrain = p.mine && !p.dead && !p.th && !busy;
  // two-segment bar: teal = base (locked at hatch), gold = trained bonus you added
  const baseW = Math.min(100, base), bonusW = Math.min(100 - baseW, bonus);
  const bar = `<div class="bar sbar"><i style="width:${baseW}%"></i>${bonusW > 0 ? `<b style="width:${bonusW}%" title="+${bonus} from training"></b>` : ""}</div>`;
  return `<div class="statrow"><span title="${G.STAT_ROLES[i]}">${G.STAT_ICONS[i]}</span><span title="In battle: ${G.STAT_ROLES[i]}">${G.STAT_NAMES[i]}</span>
    <span class="sv">${val}${bonus ? ` <span class="up" title="+${bonus} from training${i === 9 ? " — battle bonus only; the food bill stays at the hatched appetite" : ""}">+${bonus}</span>` : ""}</span>
    ${bar}
    ${canTrain ? `<button class="mini train" data-train="${i}" title="${esc(window.t("pets.trainBtnTitle", "Train {stat} — 0.5 NADO adds {step}% of a point; +1 in {n} {n|one:session|other:sessions}", { stat: G.STAT_NAMES[i], step: (100 * step / G.TRAIN_STEP).toFixed(1), n: left }))}">${icon("up", 12)} ${window.t("pets.trainBtnPct", "Train · {pct}%", { pct })}</button>` : `<span class="small dim" title="${esc(window.t("pets.trainProgTitle", "progress toward the next +1"))}">${busy && !p.th ? icon("hourglass", 12) : pct + "%"}</span>`}
  </div>`;
}
function renderActive() {
  dapp.reflectUrl("pet", active);   // address bar = the shareable link to the selected pet
  const p = PETS[active];
  gate({ activePet: active != null });
  if (active == null) return;
  const local = L()[active] || {};
  if (!p) {                                        // not on-chain (yet)
    $("petId").textContent = "#" + active; $("petRar").innerHTML = "";
    $("petStage").innerHTML = eggSvg("egg-idle", 0);
    $("petName").textContent = "Egg #" + String(active).slice(-4);
    $("petSpecies").textContent = "";
    $("petMsg").textContent = dapp.whereIs("pet", active, local.ts);
    gate({ lifeWrap: false, restWrap: false, hatchRow: false, feedRow: false, statsWrap: false, challengeRow: false, ownRow: false });
    $("btnCard").classList.add("hidden");
    shareInvite("pet", null); return;
  }
  const an = p.animal, tier = p.tier;
  $("petId").textContent = "#" + p.id;
  $("petRar").innerHTML = p.hatched ? `<span class="rar r${p.sp}">${tier.rarity}</span>` : `<span class="rar r1">${window.t("pets.egg", "Egg")}</span>`;
  if (!hatchPlaying) {
    $("activePet").className = "card " + moodOf(p);
    $("petStage").innerHTML = petArt(p);
  }
  $("petName").textContent = p.label + (p.dead ? " †" : "");
  const coat = p.gene && an ? G.coatOf(p.gene, an, p.rolls) : null;
  $("petSpecies").innerHTML = p.hatched
    ? petMini(p, 18) + " " + esc(CN(coat)) + " " + esc(AN(an)) + (coat.shiny ? ' <span style="color:#ffd35a">' + icon("star", 12) + " " + window.t("pets.shiny", "shiny") + '</span>' : "") + ' · <span class="dim">' + window.t("pets.oneOfN", "1 of {n} animals", { n: G.ANIMALS.length }) + '</span>' + (p.nm ? ' · <span class="dim">#' + p.id + "</span>" : "")
    : window.t("pets.unhatchedEgg", "Unhatched egg");
  $("petOwner").innerHTML = esc(disp(p.owner)) + (p.mine ? ' <span class="b ok">' + window.t("pets.yours", "yours") + '</span>' : "");
  $("petLp").innerHTML = p.hatched ? "Lv " + p.level + " · " + icon("bolt", 12) + " " + p.pw + " · " + esc(recordOf(p)) : "—";
  $("petUpkeep").textContent = p.hatched ? window.t("pets.upkeepLine", "{ap} (locked at hatch) · {perday} NADO/day", { ap: p.ap, perday: rawToNado(G.feedCost(BLOCKS_PER_DAY, p.ap)) }) : window.t("pets.decidedAtHatch", "decided at hatch");
  if ($("petInvested")) $("petInvested").textContent = p.hatched || p.tf ? rawToNado(p.tf) + " NADO" : "—";
  renderTradeAndGear(p);
  if ($("petGene")) { $("petGene").textContent = p.gs ? "0x" + p.gene.toString(16) : "—"; $("petGene").title = p.gs || ""; }
  // life bar
  const lb = lifeBlocks(p), pct = lb == null ? 0 : Math.max(0, Math.min(100, 100 * lb / G.BELLY_CAP));
  $("lifeBar").className = "bar" + (p.dead ? " crit" : lb < BLOCKS_PER_DAY / 2 ? " crit" : lb < 3 * BLOCKS_PER_DAY ? " low" : "");
  $("lifeBar").firstElementChild.style.width = pct + "%";
  $("lifeLabel").textContent = p.dead ? window.t("pets.starvedFallen", "starved / fallen") : lifeText(p) + (lb != null && lb < 3 * BLOCKS_PER_DAY && !p.dead ? window.t("pets.feedSoon", " — FEED SOON") : "");
  // exhaustion (post-battle rest): recovery bar counts UP to ready
  if (p.resting) {
    $("restLabel").textContent = dhm(p.restBlocks);
    $("restBar").firstElementChild.style.width = Math.max(2, Math.min(100, 100 * (1 - p.restBlocks / G.EXHAUST))) + "%";
  }
  $("petMsg").textContent = p.dead ? (p.hatched ? window.t("pets.petDied", "This pet has died. Its record stays on-chain forever.") : window.t("pets.eggExpired", "This egg expired unhatched."))
    : !p.hatched ? (selfHatching(p) ? window.t("pets.rtHatch", "Hatching — confirming on-chain…") : p.hatchReady ? window.t("pets.readyToHatch", "Ready — hatch it!") : window.t("pets.incubating2", "Incubating… ready to hatch in a few blocks (~30 s).")) : "";
  // sections
  const canOffer = p.hatched && !p.dead && !p.mine && dapp.me;
  const incoming = Object.values(OFFERS).filter((o) => o.state === 1 && o.pet === p.id && o.seen === p.gearOff + 1);   // pets.py GC: a bid ends when gear comes off
  gate({ lifeWrap: true, restWrap: p.hatched && !p.dead && p.resting,
         hatchRow: !p.hatched && !p.dead, feedRow: p.hatched && !p.dead,
         statsWrap: p.hatched, challengeRow: p.hatched && !p.dead && !p.mine && dapp.me,
         ownRow: p.mine && !p.dead, buyRow: !!p.price && !p.mine && !p.dead && dapp.me,
         releaseRow: p.mine,
         offerRow: canOffer, offersInRow: p.mine && !p.dead && incoming.length > 0 });
  if (canOffer) {
    const mine = Object.values(OFFERS).filter((o) => o.state === 1 && o.pet === p.id && o.buyer === dapp.me);
    $("myOffersOut").innerHTML = mine.length
      ? window.t("pets.yourOpenOffer", "Your open offer:") + " " + mine.map((o) => rawToNado(o.value) + " NADO <button class='mini ghost' data-canceloffer='" + o.id + "'>" + window.t("pets.withdrawLc", "withdraw") + "</button>").join(" ")
      : window.t("pets.bidAny", "Bid any amount; it's escrowed and refunded if you withdraw or it's never accepted.");
    $("myOffersOut").querySelectorAll("[data-canceloffer]").forEach((b) => b.onclick = () => cancelOffer(b.dataset.canceloffer));
  }
  if (p.mine && !p.dead && incoming.length) {
    incoming.sort((a, b) => b.value - a.value);
    $("offersInList").innerHTML = incoming.map((o) => '<div class="btl">' + icon("chat", 12) + ' <b>' + rawToNado(o.value) + " NADO</b> from " + esc(disp(o.buyer))
      + ' <div class="act"><button class="mini primary" data-acceptoffer="' + o.id + '">' + window.t("pets.acceptSell", "Accept &amp; sell") + '</button></div></div>').join("");
    $("offersInList").querySelectorAll("[data-acceptoffer]").forEach((b) => b.onclick = () => acceptOffer(b.dataset.acceptoffer, p.label));
  }
  if (p.price && !p.mine && !p.dead) {
    const busyBuy = dapp.busy("buy", "pid", p.id);
    $("btnBuy").textContent = busyBuy ? window.t("pets.buyingConfirm", "Buying — confirming on-chain…") : window.t("pets.buyBtn", "Buy {label} · {price} NADO", { label: p.label, price: rawToNado(p.price) });
    $("btnBuy").disabled = busyBuy;
  }
  if (p.mine && !p.dead) {
    $("gearGoes").classList.toggle("hidden", !(GEARED[p.id] || []).some(Boolean));
    $("btnList").classList.toggle("hidden", !!p.price);
    $("listPrice").classList.toggle("hidden", !!p.price);
    $("btnUnlist").classList.toggle("hidden", !p.price);
    if (p.price) $("btnUnlist").textContent = window.t("pets.removeListingPrice", "Remove listing (ask {price} NADO)", { price: rawToNado(p.price) });
  }
  if (p.mine) {
    const cur = dapp.cursor, rested = cur != null && cur >= p.ex;
    const dups = !p.dead ? combineDups(p) : [];
    const cb = dapp.busy("combine", "pid", p.id);
    $("btnCombine").classList.toggle("hidden", !dups.length && !cb);
    $("mergeHint").classList.toggle("hidden", !dups.length);
    $("btnCombine").disabled = cb || dapp.inflight;
    $("btnCombine").textContent = cb ? window.t("pets.combiningConfirm", "Combining — confirming on-chain…")
      : window.t("pets.combineN", "⊕ Combine a duplicate → +1 random stat · {n} spare", { n: dups.length });
    if (dups.length) $("mergeHint").innerHTML = window.t("pets.mergeHintDup", "You own <b>{n}</b> spare <b>{sp}</b> — combine one in for a permanent <b>+1 to a random stat</b>. The spare is consumed (a dead one is spent first).", { n: dups.length, sp: esc(AN(p.animal)) });
    const rb = dapp.busy("release", "pid", p.id);
    $("btnRelease").disabled = rb || dapp.inflight || !rested;
    $("btnRelease").textContent = rb ? window.t("pets.releasingConfirm", "Releasing — confirming on-chain…")
      : (!rested ? window.t("pets.releaseResting", "Release — resting until the battle cooldown ends")
                 : window.t("pets.release", "Release into the wild — free your roster"));
  }
  if (!p.hatched && !p.dead) {
    // busy() is click-instant AND mempool-covering now (SDK click-time pending registry): true from the
    // click until refreshAll's landedFn sees p.hatched, self-expiring so a lost tx can still be retried.
    const _hatchBusy = dapp.busy("hatch", "pid", p.id) || selfHatching(p);
    $("btnHatch").disabled = !p.hatchReady || _hatchBusy;
    $("btnHatch").classList.toggle("pulse", p.hatchReady && !_hatchBusy);
    $("btnHatch").textContent = _hatchBusy ? window.t("pets.hatchingConfirm", "Hatching — confirming on-chain…") : window.t("pets.hatchEgg", "Hatch the egg");
    // #249: the animal is H(egg id) — the one the shop showed before it was bought; no block decides it
    const ea = G.eggAnimalOf(p.id);
    $("hatchHint").textContent = (p.hatchReady ? window.t("pets.hatchReadyHint2", "Anyone may hatch it.")
      : window.t("pets.hatchWaitHint2", "Hatchable from block {a}", { a: p.bh + 1 }) + (dapp.cursor ? window.t("pets.hatchWaitNow2", " (now at {cur}, ~{time})", { cur: dapp.cursor, time: blocksToTime(Math.max(0, p.bh + 1 - dapp.cursor)) }) : "") + ".")
      + " " + window.t("pets.eggHolds", "Inside: a {rarity} {animal}.", { rarity: G.TIERS[ea.sp] ? G.TIERS[ea.sp].rarity : "", animal: AN(G.animalOf(ea.si, ea.sp)) });
  }
  if (p.hatched && !p.dead) {
    $("feed1d").textContent = window.t("pets.feed1d", "+7 days · {cost} N", { cost: rawToNado(G.feedCost(7 * BLOCKS_PER_DAY, p.ap)) });
    $("feed3d").textContent = window.t("pets.feed3d", "+14 days · {cost} N", { cost: rawToNado(G.feedCost(14 * BLOCKS_PER_DAY, p.ap)) });
    const fillB = Math.max(0, G.BELLY_CAP - (lb || 0) - 60);
    $("feedFull").textContent = window.t("pets.feedFull", "fill belly (30d) · {cost} N", { cost: rawToNado(G.feedCost(fillB, p.ap)) });
    $("feedFull").dataset.blocks = fillB;
    $("feedHint").textContent = window.t("pets.feedHint1", "Hatched appetite {ap}: 1 NADO buys {days} days", { ap: p.ap, days: (G.feedBlocks(10n ** 10n, p.ap) / BLOCKS_PER_DAY).toFixed(1) })
      + (p.bonus && p.bonus[9] ? window.t("pets.feedHintTrained", " (trained Appetite +{b} is battle muscle only — the food bill never changes)", { b: p.bonus[9] }) : "")
      + window.t("pets.feedHint2", ". Anyone may feed any pet — a gift (the belly still tops out 30 days ahead).");
    dapp.syncPctSlider("feed", { slider: "feedSlider", input: "feedAmt" }, dapp.exec);   // feed: % of playable balance
  }
  if (p.hatched) {
    const tb = trainBusy(p.id);   // ONE session per pet — computed once, drives all 10 stat rows + the panel
    $("statList").innerHTML = G.STAT_NAMES.map((_n, i) => statRow(p, i, tb)).join("");
    $("statList").querySelectorAll("[data-train]").forEach((b) => b.onclick = () => train(p.id, parseInt(b.dataset.train, 10)));
    const tp = $("trainPending");
    if (p.th && local.trainPending === 1) { const l = L(); l[p.id].trainPending = 2; Lsave(l); local.trainPending = 2; }   // session seen on-chain
    if (!p.th && tb) {
      // the session was CLICKED but hasn't landed yet — show the panel NOW, so the very first click has an
      // immediate, in-place answer (the old p.th-only gate left this window silent: the exact "I click and
      // nothing happens" report). The stamp self-expires (trainBusy) so a lost tx re-opens the buttons.
      tp.classList.remove("hidden");
      tp.innerHTML = window.t("pets.trainingStat", "Training <b>{stat}</b>… ", { stat: local.trainStat || "" })
        + '<span class="waitpulse">' + window.t("pets.trainBooking", "session confirming on-chain…") + "</span>";
    } else if (p.th) {
      const ready = dapp.cursor != null && dapp.cursor >= p.th + 1;   // #249: no block hash decides it
      const i = p.ti - 1;
      tp.classList.remove("hidden");
      tp.innerHTML = window.t("pets.trainingStat", "Training <b>{stat}</b>… ", { stat: G.STAT_NAMES[i] }) + (ready
        ? '<button class="mini primary" id="btnTrainRes">' + window.t("pets.trainRecord", "Record the progress") + '</button>'
        : '<span class="waitpulse">' + window.t("pets.trainLanding", "the session completes at block {a} (~{time})…", { a: p.th + 1, time: blocksToTime(Math.max(0, p.th + 1 - (dapp.cursor || p.th))) }) + '</span>');
      if (ready) $("btnTrainRes").onclick = () => trainResolve(p.id);
    } else {
      tp.classList.add("hidden");
      if (local.trainPending === 2 && p.tr) {     // its resolve just landed — announce it once
        const ok = p.tr === 1;
        const si = G.STAT_NAMES.indexOf(local.trainStat), pr = si >= 0 && p.tp ? Math.floor(100 * p.tp[si] / G.TRAIN_STEP) : null;
        alertBar(ok ? window.t("pets.trainWin", "Training paid off — {label} got +1 {stat}!", { label: p.label, stat: local.trainStat || window.t("pets.aStat", "to a stat") })
          : window.t("pets.trainProgress", "Progress recorded — {label} is {pct}% of the way to +1 {stat}.", { label: p.label, pct: pr == null ? "…" : pr, stat: local.trainStat || "" }));
        const l = L(); delete l[p.id].trainPending; delete l[p.id].trainStat; Lsave(l);
      }
    }
    $("trainHint").innerHTML = '<span style="color:var(--accent2)">' + window.t("pets.legBase", "▮ base") + '</span> ' + window.t("pets.legBaseNote", "(locked at hatch)") + ' · <span style="color:var(--gold)">' + window.t("pets.legTrained", "▮ trained") + '</span> ' + window.t("pets.legTrainedNote", "(your gains).") + ' '
      + window.t("pets.trainMeter", "Each session costs 0.5 NADO and adds a known step of progress: K/(K+stat) of a point, K={k} for a {rarity}. A full point is +1 and the rest carries over — the better the stat, the smaller the step (no cap, ever). Rarer animals train faster.", { k: G.trainK(p.sp), rarity: (tier ? esc(tier.rarity.toLowerCase()) : "") });
  }
  if (p.hatched && !p.dead && !p.mine && dapp.me) {
    const mine = myPets().filter((x) => x.hatched && !x.dead);
    $("myPetSel").innerHTML = mine.length
      ? mine.map((x) => `<option value="${x.id}"${x.resting ? " disabled" : ""}>${esc(x.label)} · ${esc(window.t("pets.cardPower", "POWER {pw}", { pw: x.pw }))}${x.resting ? " · " + window.t("pets.restingLc", "resting") : ""}</option>`).join("")
      : '<option value="">' + window.t("pets.noLivingPet", "no living pet — adopt below") + '</option>';
    $("btnChallenge").disabled = p.resting;
    $("btnChallenge").textContent = p.resting ? window.t("pets.restingReady", "Resting · ready in {time}", { time: dhm(p.restBlocks) }) : window.t("pets.challenge", "Challenge");
  }
  if (p.mine && !p.dead) {
    const named = !!p.nm;
    $("nameInput").classList.toggle("hidden", named);
    $("btnRename").classList.toggle("hidden", named);
  }
  shareInvite("pet", p.id, (p.hatched ? window.t("pets.shareMeet", "Meet {label}, my {rarity} {animal} on NADO Pets:", { label: p.label, rarity: tier.rarity, animal: AN(an) }) : window.t("pets.shareEgg", "My NADO Pets egg is incubating:")));
  $("btnCard").classList.toggle("hidden", !(p.hatched && !p.dead));
  maybePlayHatch(p);
}
function petCard(p, sel) {
  const cls = "pcard" + (p.dead ? " dead" : "") + (!p.hatched ? " egg" : "") + (sel ? " sel" : "") + " " + moodOf(p);
  const flags = (p.resting ? " " + icon("hourglass", 12) : "") + (!p.dead && moodOf(p) === "hungry" ? " " + icon("meat", 12) : "") + (!p.dead && moodOf(p) === "starving" ? ' <span class="warn">' + icon("meat", 12) + "!</span>" : "");
  return `<div class="${cls}" data-pet="${p.id}">${petArt(p, "")}
    <div class="pn">${esc(p.label)}</div>
    <div class="po">${p.hatched ? `<span style="color:${p.tier.color}">${p.tier.rarity}</span> · ${icon("bolt", 11)}${p.pw}` : window.t("pets.incubatingShort", "incubating")}${p.dead ? " · †" : ""}${flags}</div>
    <div class="po">${p.price && !p.dead ? `${icon("coin", 12)} ${rawToNado(p.price)} NADO` : esc(disp(p.owner))}</div></div>`;
}
// grid view state: search + sort + how many are shown (pagination keeps 10k pets browsable)
const VIEW = { g: { q: "", sort: "new", n: 24 }, m: { q: "", sort: "priceAsc", n: 24 }, me: { n: 24 } };
const SORTS = {
  new: (a, b) => b.bh - a.bh,                                        // mint block = age
  rarity: (a, b) => b.sp - a.sp || b.pw - a.pw,
  power: (a, b) => b.pw - a.pw,
  level: (a, b) => b.level - a.level || b.pw - a.pw,
  priceAsc: (a, b) => a.price - b.price,
  priceDesc: (a, b) => b.price - a.price,
};
function matches(p, q) {
  if (!q) return true;
  q = q.toLowerCase().replace(/^[@#]/, "");
  return (p.nm && p.nm.toLowerCase().includes(q)) || p.id.includes(q)
    || (p.hatched && (p.animal.n.toLowerCase().includes(q) || AN(p.animal).toLowerCase().includes(q)))
    || (p.hatched && p.tier.rarity.toLowerCase().includes(q))
    || p.owner.toLowerCase().startsWith(q) || disp(p.owner).toLowerCase().replace(/^@/, "").includes(q);
}
function grid(el, moreBtn, list, v, empty) {
  const shown = list.slice(0, v.n);
  el.innerHTML = shown.map((p) => petCard(p, String(active) === p.id)).join("") || `<span class="dim small">${empty}</span>`;
  moreBtn.classList.toggle("hidden", list.length <= v.n);
  if (list.length > v.n) moreBtn.textContent = window.t("pets.showMoreN", "Show more ({n} more)", { n: list.length - v.n });
}
function renderGrids() {
  const all = Object.values(PETS);
  const mine = myPets();
  const pendings = Object.keys(L()).filter((pid) => !PETS[pid]);
  // Cap owned pets like the gallery — each card is an animated SVG, so a whale holding thousands would
  // otherwise inject thousands of simultaneously-animating SVGs every poll. Pending eggs (in-flight adoptions)
  // are inherently few, so they always show.
  const mineShown = mine.slice(0, VIEW.me.n);
  $("myPetGrid").innerHTML = (mineShown.map((p) => petCard(p, String(active) === p.id)).join("")
    + pendings.map((pid) => `<div class="pcard egg pending" data-pet="${pid}">${eggSvg("egg-idle", 0)}<div class="pn">#${String(pid).slice(-4)}</div><div class="po">${window.t("pets.confirming", "confirming")}</div></div>`).join(""))
    || '<span class="dim small">' + window.t("pets.noPetsYet", "No pets yet — adopt your first egg below.") + '</span>';
  const bmm = $("btnMoreMine");
  if (bmm) {
    bmm.classList.toggle("hidden", mine.length <= VIEW.me.n);
    if (mine.length > VIEW.me.n) bmm.textContent = window.t("pets.showMoreN", "Show more ({n} more)", { n: mine.length - VIEW.me.n });
  }
  const nReady = readyEggs().length, running = localStorage.getItem("nado_pets_hatchall") === "1";
  const bha = $("btnHatchAll");
  if (bha) {
    bha.classList.toggle("hidden", nReady === 0 && !running);
    bha.disabled = !!dapp.inflight || nReady === 0;
    bha.textContent = running ? window.t("pets.hatchingAll", "Hatching all… ({n} left)", { n: nReady }) : window.t("pets.hatchAllN", "Hatch all ready eggs ({n})", { n: nReady });
  }
  $("petCount").textContent = all.length ? "— " + all.length : "";
  grid($("gallery"), $("btnMoreGallery"),
    all.filter((p) => matches(p, VIEW.g.q)).sort(SORTS[VIEW.g.sort] || SORTS.new),
    VIEW.g, window.t("pets.galleryEmpty", "No pets exist yet. Yours could be the very first."));
  grid($("marketGrid"), $("btnMoreMarket"),
    all.filter((p) => p.price && !p.dead && matches(p, VIEW.m.q)).sort(SORTS[VIEW.m.sort] || SORTS.priceAsc),
    VIEW.m, VIEW.m.q ? window.t("pets.marketNoMatch", "No listed pet matches your search.") : window.t("pets.marketEmpty", "Nothing for sale right now — list one of yours from its pet card."));
  // pet-card selection uses ONE delegated listener (wired once in wireUI), not a per-card rebind every poll.
  // hall of fame
  const top = Object.values(PETS).filter((p) => p.hatched && !p.dead).sort((a, b) => b.pw - a.pw).slice(0, 10);
  $("fameList").innerHTML = top.length ? '<table class="score"><thead><tr><th>#</th><th>' + window.t("pets.thPet", "Pet") + '</th><th>' + window.t("pets.thAnimal", "Animal") + '</th><th>' + window.t("pets.thPower", "Power") + '</th><th>' + window.t("pets.thOwner", "Owner") + '</th></tr></thead><tbody>'
    + top.map((p, i) => `<tr${p.mine ? ' class="me"' : ""}><td>${i + 1}</td><td>${petMini(p, 18)} ${esc(p.label)}</td><td style="color:${p.tier.color}">${esc(AN(p.animal))}</td><td class="mono">${icon("bolt", 11)}${p.pw} · Lv${p.level}</td><td>${esc(disp(p.owner))}</td></tr>`).join("") + "</tbody></table>"
    : '<span class="dim small">' + window.t("pets.noLivingPets", "No living pets yet.") + '</span>';
}
// The account that issued a challenge (wo) is the one it binds: the pet may be sold or released while it stands. From then
// on nobody can accept it (pets.py _accept) and only the challenger can take the stake back (CANCEL_BATTLE). A challenge
// from before wo was recorded belongs to the pet's owner.
const challengeMine = (b) => !!dapp.me && (b.by ? b.by === dapp.me : !!(PETS[b.a] && PETS[b.a].mine));
const challengeClosed = (b) => b.wn === 1 && !!b.by && !(PETS[b.a] && PETS[b.a].owner === b.by);
// the pets have changed since it was issued, so the fight would end differently from what the challenger staked on: the
// contract refuses it (pets.py CHALLENGE r3) and the challenger takes the stake back
const challengeMoved = (b) => { if (b.wn !== 1 || b.wm !== 2) return false;
  const a = PETS[b.a] && effOf(PETS[b.a]), c = PETS[b.b] && effOf(PETS[b.b]);
  return !!(a && c) && String(G.battleExpect(G.battleOpenOf(Number(b.id), a, c))) !== b.wc1; };
const movedText = () => window.t("pets.challengeMoved", "These pets have changed since the challenge was made, so it is closed. The challenger can take the stake back and issue a new one.");
const closedText = (b) => window.t("pets.challengeClosed", "{label} left its challenger, so this challenge is closed and the pet is safe from it. The stake goes back to the challenger.",
  { label: (PETS[b.a] || { label: "#" + String(b.a).slice(-4) }).label });
function renderBattles() {
  const rows = [];
  const mineIds = new Set(myPets().map((p) => p.id));
  // Only battles I'm in (or the one I'm actively viewing) ever render, so filter to those BEFORE sorting —
  // otherwise we'd sort the entire unbounded battle history every 3s just to drop almost all of it. The scan
  // itself is cheap boolean checks; the sort + row-building then run on a handful, not thousands.
  const bs = Object.values(BATTLES)
    .filter((b) => mineIds.has(b.a) || mineIds.has(b.b) || String(activeBattle) === b.id || (b.wn === 1 && challengeMine(b)))
    .sort((a, b) => Number(b.id) - Number(a.id));
  for (const b of bs) {
    if (rows.length >= 60) break;   // hard safety cap on rendered rows
    const pa = PETS[b.a], pb = PETS[b.b];
    if (challengeClosed(b)) {        // before the "both pets exist" test: a released pet leaves no entry, its stake is still owed
      if (challengeMine(b) || String(activeBattle) === b.id) rows.push(`<div class="btl">${esc(closedText(b))}
        ${challengeMine(b) ? `<div class="act"><button class="mini ghost" data-cxl="${b.id}">${window.t("pets.withdraw", "Withdraw")}</button></div>` : ""}</div>`);
      continue;
    }
    if (!pa || !pb) continue;
    const inc = mineIds.has(b.b), out = mineIds.has(b.a), involved = inc || out;
    const stakeTxt = b.ws ? window.t("pets.stakeEach", "{price} NADO each", { price: rawToNado(b.ws) }) : window.t("pets.noStake", "no stake (still deadly)");
    if (b.wn === 1 && (involved || String(activeBattle) === b.id)) {
      const tired = pa.resting || pb.resting;   // accept would revert until both fighters are rested
      rows.push(`<div class="btl"><span class="who">${esc(pa.label)}</span>${window.t("pets.challengesMid", " challenges ")}<span class="who">${esc(pb.label)}</span> · ${stakeTxt}
        <div class="act">${inc && challengeMoved(b) ? `<span class="small dim">${movedText()}</span>` : inc ? (tired ? `<span class="small dim">${window.t("pets.isResting", "{label} is resting — acceptable in {time}", { label: esc((pa.resting ? pa : pb).label), time: dhm(Math.max(pa.restBlocks, pb.restBlocks)) })}</span>`
          : `<button class="mini primary" data-acc="${b.id}">${window.t("pets.acceptBattle", "Accept the battle")}</button>`) : ""}
        ${out ? `<button class="mini ghost" data-cxl="${b.id}">${window.t("pets.withdraw", "Withdraw")}</button>` : ""}
        <button class="mini ghost" data-view="${b.id}">${window.t("pets.view", "View")}</button></div></div>`);
    } else if (b.wn === 2 && (involved || String(activeBattle) === b.id)) {
      const sealed = b.wm === 1 && !(b.wr1 && b.wr2)
        ? " · " + window.t("pets.secretsN", "{n}/2 secrets revealed", { n: (b.wr1 ? 1 : 0) + (b.wr2 ? 1 : 0) }) : "";
      rows.push(`<div class="btl">${icon("bolt", 12)} <span class="who">${esc(pa.label)}</span> ${window.t("pets.vsLc", "vs")} <span class="who">${esc(pb.label)}</span> ${window.t("pets.fighting", "— fighting!")} · ${stakeTxt}${sealed}
        <div class="act"><button class="mini primary" data-view="${b.id}">${window.t("pets.watchBattle", "Watch the battle")}</button></div></div>`);
    } else if (b.wn === 3 && involved && rows.length < 14 && !b.ww && b.wm === 1) {
      rows.push(`<div class="btl">↩ <span class="who">${esc(pa.label)}</span> ${window.t("pets.vsLc", "vs")} <span class="who">${esc(pb.label)}</span> · ${window.t("pets.voidRow", "void — nobody revealed, stakes returned")}</div>`);
    } else if (b.wn === 3 && involved && rows.length < 14 && b.ww) {
      const w = PETS[b.ww];
      rows.push(`<div class="btl">✓ <span class="who">${esc(w ? w.label : "#" + b.ww)}</span> ${window.t("pets.wonResult", "won {a} vs {b}", { a: esc(pa.label), b: esc(pb.label) })}${b.wd ? window.t("pets.diedSuffix", " · {d} died", { d: esc((PETS[b.wd] || {}).label || "#" + b.wd) }) : ""}
        <div class="act"><button class="mini ghost" data-view="${b.id}">${window.t("pets.replay", "Replay")}</button></div></div>`);
    }
  }
  $("battleList").innerHTML = rows.join("") || '<span class="dim small">' + window.t("pets.noChallenges", "No challenges. Pick a pet in the gallery and challenge it.") + '</span>';
  // button clicks are handled by ONE delegated listener on #battleList (wired once in wireUI), not per-row.
}
function renderArena() {
  gate({ arenaCard: activeBattle != null });
  if (activeBattle == null) return;
  const b = BATTLES[activeBattle], hint = $("arenaHint");
  $("arenaId").textContent = "#" + activeBattle;
  $("btnCloseArena").onclick = () => { activeBattle = null; battlePlaying = null; render(); };
  // INVARIANT: every exit below says what is happening — an arena with only its number and "VS" is the bug of 2026-12-19
  // (a challenge that never landed). A battle not on-chain yet stages the two pets this browser challenged with, if it did.
  if (!b) {
    gate({ btnCancelBattle: false });
    battlePlaying = null;
    const rec = lsLoad(LS_B)[activeBattle], qa = rec && PETS[rec.pa], qb = rec && PETS[rec.pb];
    $("arenaL").innerHTML = qa ? (qa.hatched ? petBody(qa, "pet-idle") : eggSvg("egg-idle", 0)) : "";
    $("arenaR").innerHTML = qb ? (qb.hatched ? petBody(qb, "pet-idle") : eggSvg("egg-idle", 0)) : "";
    $("arenaLName").textContent = qa ? qa.label : ""; $("arenaRName").textContent = qb ? qb.label : "";
    $("arenaLPow").textContent = ""; $("arenaRPow").textContent = ""; $("arenaLog").textContent = "";
    const landing = rec && (dapp.busy("challenge", "bid", activeBattle) || Date.now() - rec.ts < 150000);
    $("arenaVerdict").textContent = !rec ? "" : landing
      ? window.t("pets.challengeSending", "Your challenge is on its way — the fight appears here as soon as a block carries it (~1 min).")
      : window.t("pets.challengeNotLanded", "This challenge did not reach the chain, so nothing was staked and no pet moved. Close this and challenge again.");
    hint.textContent = rec ? "" : dapp.whereIs("battle", activeBattle);
    return;
  }
  const pa = PETS[b.a], pb = PETS[b.b];
  gate({ btnCancelBattle: b.wn === 1 && challengeMine(b) });
  $("btnCancelBattle").onclick = () => cancelBattle(b.id);
  if (challengeClosed(b) && !(pa && pb)) { $("arenaVerdict").textContent = ""; hint.textContent = closedText(b); return; }
  if (!pa || !pb) { $("arenaVerdict").textContent = ""; hint.textContent = window.t("pets.battlePetGone", "A pet in this battle is no longer on the chain."); return; }
  if (battlePlaying !== activeBattle) {           // (re)stage the fighters, idle
    $("arenaL").innerHTML = pa.hatched ? petBody(pa, "pet-idle") : eggSvg("egg-idle", 0);
    $("arenaR").innerHTML = pb.hatched ? petBody(pb, "pet-idle") : eggSvg("egg-idle", 0);
  }
  $("arenaLName").textContent = pa.label; $("arenaRName").textContent = pb.label;
  $("arenaLPow").innerHTML = icon("bolt", 12) + " " + pa.pw + " · " + esc(recordOf(pa)); $("arenaRPow").innerHTML = icon("bolt", 12) + " " + pb.pw + " · " + esc(recordOf(pb));
  const effA = effOf(pa), effB = effOf(pb), bid = Number(b.id);
  // wm == 1: the duel runs over HASH(s1 + s2 + bid) once BOTH secrets are revealed; a battle issued before the
  // commit-reveal upgrade (wm == 0) still runs over the block-hash pair bh(wh), bh(wh+1).
  const cr = b.wm === 1, open = b.wm === 2;
  // wm == 2 (#249): the open duel — HASH(0 + 0 + bid) over the stats — is known from the moment it is issued
  const res0 = !(effA && effB) ? null
    : open ? G.battleOpenOf(bid, effA, effB)
    : cr ? (b.wr1 && b.wr2 ? G.battleOfSeed(G.battleSeedOf(b.wx1, b.wx2, bid), bid, effA, effB) : null)
    : (b.wh ? G.battleOf(dapp.bh(b.wh), dapp.bh(b.wh + 1), bid, effA, effB) : null);
  // A SETTLED BATTLE IS REPLAYED ONLY WHEN THE REPLAY IS ITS BATTLE (G6). The turns come from the VM hash over its seed
  // (or block hashes) and the pets' CURRENT stats: a battle carried across the reroll was fought under gen 28's hash
  // (and a legacy one's blocks were re-pinned to this chain's block 2), and a pet trained since has other stats, so a
  // replay could show the loser winning. The stored winner (ww) is what the contract paid: a replay that does not reach
  // it is dropped for the plain flourish (playBattle with no log).
  const res = b.wn === 3 && res0 && res0.aWins !== (b.ww === b.a) ? null : res0;
  const nRev = (b.wr1 ? 1 : 0) + (b.wr2 ? 1 : 0);
  const past = cr && dapp.cursor != null && dapp.cursor > b.wrd;
  const forfeit = cr && nRev === 1 && (past || (b.wn === 3 && !!b.ww));
  const voided = cr && nRev === 0 && (past || b.wn === 3);
  if (challengeClosed(b)) { $("arenaVerdict").textContent = ""; hint.textContent = closedText(b); }
  else if (challengeMoved(b)) { $("arenaVerdict").textContent = ""; hint.textContent = movedText(); }
  else if (b.wn === 1 && open && res) {
    // INVARIANT (#249): the challenged owner sees the whole result BEFORE accepting — accept settles exactly this
    const w = res.aWins ? pa : pb, l = res.aWins ? pb : pa;
    $("arenaVerdict").innerHTML = window.t("pets.openVerdict", "If accepted: <b>{w}</b> beats <b>{l}</b>", { w: esc(w.label), l: esc(l.label) })
      + (res.dies ? " — " + window.t("pets.openDies", "{l} would not survive", { l: esc(l.label) }) : "");
    hint.textContent = window.t("pets.openHint", "This fight is decided by the two pets' stats, and it is shown here before anyone stakes. Accepting settles it in the same step; if either pet's stats change first, both stakes go back.");
  }
  else if (b.wn === 1) { $("arenaVerdict").textContent = window.t("pets.awaitingConsent", "Awaiting consent…"); hint.textContent = window.t("pets.awaitConsentHint", "The challenged pet's owner must accept (matching the stake) before the chain schedules the fight."); }
  else if (cr && forfeit) {
    const winP = b.wr1 ? pa : pb, loseP = b.wr1 ? pb : pa;
    $("arenaVerdict").innerHTML = window.t("pets.forfeitWin", "<b>{w}</b> wins by forfeit — <b>{l}</b>'s owner did not reveal in time.", { w: esc(winP.label), l: esc(loseP.label) });
    hint.textContent = b.wn === 3 ? window.t("pets.settledOnchain", "Settled on-chain.")
      : window.t("pets.forfeitHint", "Settling hands the pot and the silent side's pet to the side that revealed. Anyone may settle.");
  }
  else if (cr && voided) {
    $("arenaVerdict").textContent = window.t("pets.voidVerdict", "↩ Neither side revealed — the battle is void.");
    hint.textContent = b.wn === 3 ? window.t("pets.voidDone", "Each side got its own stake back; no pet changed hands.")
      : window.t("pets.voidHint", "Reclaiming returns each side's own stake; no pet changes hands. Anyone may send it.");
  }
  else if (cr && b.wn === 2 && !res) {
    $("arenaVerdict").textContent = window.t("pets.sealedVerdict", "Sealed secrets — {n}/2 revealed", { n: nRev });
    hint.textContent = window.t("pets.sealedHint", "Each owner's browser reveals its secret automatically. {time} left to reveal — a side that has not revealed by then forfeits the battle (the side that revealed wins); if neither reveals, both stakes go back.", { time: blocksToTime(Math.max(0, b.wrd - (dapp.cursor || 0))) })
      + (mine ? "" : " " + window.t("pets.sealedNoSecret", "Your secret isn't in this browser — open this battle where you issued or accepted it."));
  }
  else if (b.wn === 2 && !res) { $("arenaVerdict").textContent = window.t("pets.fightLocked", "Fight locked to blocks {a}–{b}", { a: b.wh, b: b.wh + 1 }); hint.textContent = window.t("pets.fightLockedHint", "Nobody can know the outcome until those blocks are finalized (~{time} + finality).", { time: blocksToTime(Math.max(0, b.wh + 1 - (dapp.cursor || b.wh))) }); }
  else if ((b.wn === 2 && res) || (b.wn === 3 && res)) {
    const aWins = b.wn === 3 ? b.ww === b.a : res.aWins;
    const died = b.wn === 3 ? b.wd : (res.dies ? (aWins ? b.b : b.a) : 0);
    playBattle(b, pa, pb, aWins, died, res);
    hint.textContent = b.wn === 3 ? window.t("pets.settledOnchain", "Settled on-chain.") + (b.ws ? "" : window.t("pets.friendlyNoStake", " (friendly match — no stakes moved)")) : window.t("pets.chainDecided1", "The chain has decided — settling records it and pays the pot") + (b.ws ? window.t("pets.potAmount", " ({amt} NADO) ", { amt: rawToNado(2 * b.ws) }) : " ") + window.t("pets.chainDecided2", "to the winner's owner. Anyone may settle.");
  }
  else if (b.wn === 3) {
    const aWins = b.ww === b.a;
    playBattle(b, pa, pb, aWins, b.wd, null);
    hint.textContent = window.t("pets.settledOnchain", "Settled on-chain.");
  }
}
function playBattle(b, pa, pb, aWins, died, res) {
  if (battlePlaying === b.id) return;
  battlePlaying = b.id;
  const L_ = $("arenaL"), R_ = $("arenaR"), V = $("arenaVerdict"), LOG = $("arenaLog");
  const hpL = $("arenaLHP"), hpR = $("arenaRHP");
  const step = (el, cls, other, hurt) => { el.classList.remove("lungeL", "lungeR", "hitshake"); void el.offsetWidth; el.classList.add(cls); if (hurt) { other.classList.add("hitshake"); setTimeout(() => other.classList.remove("hitshake"), 380); } };
  // if we have the real turn log, play it out; otherwise fall back to a short flourish
  const log = res && res.log ? res.log.filter((e) => e.dmg > 0 || e.hit) : null;
  const hp0max = res ? res.hpA : 100, hp1max = res ? res.hpB : 100;
  if (hpL) hpL.style.width = "100%"; if (hpR) hpR.style.width = "100%";
  V.textContent = window.t("pets.fight", "FIGHT!"); if (LOG) LOG.textContent = "";
  let t = 300;
  const turns = log && log.length ? log.slice(0, 14) : [{ atk: aWins ? 0 : 1, dmg: 1, hit: 1 }];
  turns.forEach((e) => {
    setTimeout(() => {
      if (e.atk === 0) step(L_, "lungeL", R_, e.hit); else step(R_, "lungeR", L_, e.hit);
      if (res) {
        if (hpL) hpL.style.width = Math.max(0, 100 * e.h0 / hp0max) + "%";
        if (hpR) hpR.style.width = Math.max(0, 100 * e.h1 / hp1max) + "%";
      }
      if (LOG) LOG.textContent = (e.atk === 0 ? pa.label : pb.label) + (e.hit ? window.t(e.crit ? "pets.critsFor" : "pets.hitsFor", e.crit ? " CRITS for " : " hits for ") + e.dmg : window.t("pets.misses", " misses"));
    }, t);
    t += 560;
  });
  setTimeout(() => {
    const w = aWins ? L_ : R_, l = aWins ? R_ : L_;
    w.classList.add("winglow");
    if (died) l.innerHTML = graveSvg(); else l.classList.add("faint");
    const wp2 = aWins ? pa : pb, lp = aWins ? pb : pa;
    if (LOG) LOG.textContent = "";
    V.innerHTML = window.t("pets.wins", "<b>{w}</b> wins!", { w: esc(wp2.label) }) + (died
      ? window.t("pets.fell", " <b>{l}</b> fell in battle.", { l: esc(lp.label) })
      : window.t("pets.claims", " <b>{w}</b>'s owner claims <b>{l}</b>.", { w: esc(wp2.label), l: esc(lp.label) }));
  }, t + 300);
}
let hatchDone = {};
function maybePlayHatch(p) {
  if (!p.hatched || hatchPlaying || hatchDone[p.id]) return;
  const l = L();
  if (!(l[p.id] && l[p.id].hatchPending)) return;
  delete l[p.id].hatchPending; Lsave(l);
  hatchDone[p.id] = 1; hatchPlaying = true;
  const stage = $("petStage");
  stage.innerHTML = eggSvg("egg-shake", 0);
  let t = 900;
  [1, 2, 3].forEach((c, i) => setTimeout(() => { stage.innerHTML = eggSvg("egg-shake", c); }, t + i * 450));
  t += 3 * 450 + 250;
  setTimeout(() => { stage.innerHTML = eggSvg("", 4); }, t);          // shells fly
  setTimeout(() => {
    stage.innerHTML = petBody(p, "pet-idle pet-pop flash");
    for (let s = 0; s < 8; s++) {
      const sp = document.createElement("span"); sp.className = "spark"; sp.innerHTML = icon(s % 2 ? "star" : "spark", 18);
      sp.style.setProperty("--dx", (Math.cos(s * 0.785) * 70) + "px"); sp.style.setProperty("--dy", (Math.sin(s * 0.785) * 70 - 20) + "px");
      stage.style.position = "relative"; sp.style.left = "50%"; sp.style.top = "45%"; stage.appendChild(sp);
      setTimeout(() => sp.remove(), 1100);
    }
    const an = p.animal, coat = G.coatOf(p.gene, an, p.rolls);
    alertBar(window.t("pets.hatchReveal", "It's a {rarity} — {coat} {animal}{shiny}! One of {total} possible animals across six rarity tiers — its species, coat and 10 abilities are all written into its gene, locked forever. Name it, feed it, train it.",
      { rarity: p.tier.rarity.toUpperCase(), coat: CN(coat), animal: AN(an), total: G.ANIMALS.length, shiny: coat.shiny ? window.t("pets.shinySuffix", " SHINY") : "" }), null, null, { tone: "ok" });
  }, t + 600);
  setTimeout(() => { hatchPlaying = false; render(); }, t + 2400);
}
// The pet card's homestead half: what this animal is born to do, and what it is carrying. The gear slots
// are tappable — an empty one jumps to the bag, a full one takes the item off — so equipment is managed
// from the pet you are looking at, not only from the bag.
function renderTradeAndGear(p) {
  const wrap = $("tradeWrap");
  if (!wrap) return;
  gate({ tradeWrap: !!p.hatched });
  if (!p.hatched) return;
  const t = tradeOf(p), T = TRADES[t];
  const gearPts = (p.gear || []).reduce((a, b) => a + b, 0);
  $("tradeLine").innerHTML = icon(T.ic, 14) + " <b>" + esc(T.name()) + "</b> "
    + '<span class="dim">' + window.t("pets.canWork", "can raise and work a {bld}", { bld: T.build() }) + "</span>"
    + (gearPts ? ' · <span class="under">' + window.t("pets.gearPts", "+{n} from gear", { n: gearPts }) + "</span>" : "");
  const worn = GEARED[p.id] || [];
  $("gearRow").innerHTML = GEAR_KIND.map((k, i) => {
    const iid = worn[i], it = iid ? ITEMS[iid] : null;
    return '<div class="gslot' + (it ? " filled q" + it.rarity : "") + '" data-g="' + i + '"'
      + (iid ? ' data-i="' + iid + '"' : "") + ' title="' + esc(it ? itemTitle(it) : k.name()) + '">'
      + (it ? icon(k.ic, 20) : '<span style="opacity:.4">' + icon(k.ic, 20) + "</span>")
      + '<span class="lbl">' + esc(k.name()) + "</span></div>";
  }).join("");
  $("gearRow").querySelectorAll(".gslot").forEach((el) => el.onclick = () => {
    if (el.dataset.i) { bagSel = el.dataset.i; renderBag(); }
    else { bagSel = null; renderBag(); }
    try { $("inventory").scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
  });
}

// FEED THE BARN: spend fodder on the hungriest pet first, one call per tap. The contract feeds one pet per
// call, so this is deliberately a nudge rather than a loop — you can see each meal land.
function feedBarn() {
  const store = RESOURCES[0];
  if (!store) return alertBar(window.t("pets.noFodder", "No fodder in store — staff a Farm to grow some."));
  const hungry = myPets().filter((p) => p.hatched && !p.dead)
    .sort((a, b) => lifeBlocks(a) - lifeBlocks(b))[0];
  if (!hungry) return alertBar(window.t("pets.noPetsToFeed", "No living pets to feed."));
  // never overfill: the contract caps the belly, so spend only what the pet can actually hold
  const room = Math.max(0, G.BELLY_CAP - lifeBlocks(hungry));
  const units = Math.max(1, Math.min(store, Math.floor(room / FODDER_BLOCKS)));
  provision(hungry.id, units);
}

// ---- HOMESTEAD render ------------------------------------------------------------------------------
function renderHomestead() {
  const store = $("resBar");
  if (store) store.innerHTML = RES.map((r, k) =>
    '<div class="res" title="' + esc(r.name()) + '">' + icon(r.ic, 16) + "<b>" + RESOURCES[k] + "</b></div>").join("");

  const mine = Object.values(BASES).filter((b) => b.mine)
    .sort((a, b) => a.trade - b.trade || Number(a.id) - Number(b.id));
  const workers = myPets().filter((p) => p.hatched && !p.dead);
  const list = $("baseList");
  if (!mine.length) {
    list.dataset.html = "";
    list.innerHTML = '<span class="dim small">' + window.t("pets.noBases",
      "No buildings yet. Raise one below with a pet born to its trade — that's the whole gate: the right animal for the job.") + "</span>";
  } else {
    const html = mine.map((b) => {
      const T = TRADES[b.trade], op = b.staffed ? PETS[b.op] : null;
      // NEVER SNAP BACK (2026-12-19, a player: "switching this fights back"): the list shows the worker the
      // player CHOSE while that staff call is on its way, not the chain's old answer, which every refresh
      // used to re-select — so the choice jumped back to "— nobody —" until a block carried it.
      const pendS = dapp.pending("staff", "bid", b.id), shownOp = pendS && pendS.pid != null ? String(pendS.pid) : b.op;
      // a pet works in one place: picking one that works elsewhere MOVES it, and the list says so before the pick
      const movesFrom = (p) => { const o = mine.find((x) => x.id !== b.id && x.op === String(p.id));
        return o ? " · " + window.t("pets.movesFrom", "moves here from {bld} lv{n}", { bld: TRADES[o.trade].build(), n: o.level }) : ""; };
      const staffOpts = ['<option value="0">' + esc(window.t("pets.nobody", "— nobody —")) + "</option>"]
        .concat(workers.filter((p) => tradeOf(p) === b.trade)
          .map((p) => '<option value="' + p.id + '"' + (shownOp === String(p.id) ? " selected" : "") + ">"
            + esc(p.label) + " · " + esc(p.tier ? p.tier.rarity : "") + esc(movesFrom(p)) + "</option>")).join("");
      const bldOpts = workers.filter((p) => tradeOf(p) === b.trade)
        .map((p) => '<option value="' + p.id + '">' + esc(p.label) + "</option>").join("");
      const busyC = dapp.busy("collect", "bid", b.id), busyS = dapp.busy("staff", "bid", b.id),
            busyU = dapp.busy("upgb", "bid", b.id);
      let yieldLine;
      if (!b.works && !b.pending) yieldLine = '<span class="dim">' + window.t("pets.idleBase", "idle — nobody working") + "</span>";
      // INVARIANT: "collect to keep earning" and "worked by" only while a living pet of the owner works here (b.works).
      // A mine whose worker had died said both, and collecting it earns nothing more until a pet is staffed.
      else if (!b.works) yieldLine = b.pending + " " + RES[b.trade].name() + ' <span class="dim">· '
        + window.t("pets.idleBase", "idle — nobody working") + "</span>";
      else if (b.capped) yieldLine = '<span style="color:var(--gold)">' + window.t("pets.baseFull",
        "{n} {res} — full, collect to keep earning", { n: b.pending, res: RES[b.trade].name() }) + "</span>";
      else yieldLine = window.t("pets.basePending", "{n} {res} ready · {rate}/1k blocks",
        { n: b.pending, res: RES[b.trade].name(), rate: Math.floor(b.rate * 1000 / RATE_DIV) });
      // #249: finds are paced two-phase (a collect pins an epoch ~2 ahead, a collect after it resolves) and DECIDED by
      // the building's public find counter — so the next find is shown here before anyone collects (G.findOf).
      // INVARIANT: the rarity is the one the contract uses — bdr once pinned, the operator's tier before that.
      const rar = b.pin ? b.rar : (b.works && op.hatched ? op.sp || 0 : 0), nf = G.findOf(b.n, Number(b.id), rar);
      const what = nf ? window.t("pets.findNext", "Next find: {rarity} {slot} ({aff})", { rarity: esc(RAR_NAME(nf.rarity)), slot: esc((GEAR_KIND[nf.slot] || GEAR_KIND[0]).name()),
          aff: nf.affixes.map((a) => "+" + a.points + " " + esc(G.STAT_NAMES[a.stat] || "?")).join(", ") })
        : window.t("pets.findNothing", "Next collect finds nothing; the one after may.");
      // with nobody at work the contract records tier 0, which never finds: say nothing about finds then
      const findLine = !b.works && !rar ? "" : !b.pin ? window.t("pets.findStart", "Collect to start the next find.") + " " + what
        : pinReady(b.pin) ? what + " " + window.t("pets.findReadyNow", "Ready — collect to take it.")
        : what + " " + window.t("pets.findAt", "Ready from epoch {e} (~{time}).", { e: b.pin, time: pinWait(b.pin) });
      return '<div class="base" data-b="' + b.id + '">'
        + '<div class="top"><span class="ttl">' + icon(T.ic, 16) + " " + esc(T.build())
        + ' <span class="dim small">' + window.t("pets.lvl", "lv{n}", { n: b.level }) + "</span></span>"
        + "<span class='small'>" + yieldLine + "</span></div>"
        + '<div class="rowb"><select class="bStaff" data-b="' + b.id + '">' + staffOpts + "</select>"
        + '<button class="ghost bColl" data-b="' + b.id + '">' + (busyC ? confirmingLabel() : window.t("pets.collect", "Collect")) + "</button>"
        + (b.level < MAX_LEVEL && bldOpts
            ? '<button class="ghost bUp" data-b="' + b.id + '" data-p="' + workers.filter((p) => tradeOf(p) === b.trade)[0].id + '">'
              + (busyU ? confirmingLabel() : window.t("pets.upgradeTo", "lv{n} · {cost} NADO",
                  { n: b.level + 1, cost: rawToNado(BUILD_FEE * BigInt(b.level + 1)) })) + "</button>"
            : "")
        + "</div>"
        + (b.works || busyS ? '<div class="small dim" style="margin-top:5px">' + [b.works ? window.t("pets.workedBy", "worked by {pet}", { pet: esc(op.label) }) : "",
            busyS ? confirmingLabel() : ""].filter(Boolean).join(" · ") + "</div>" : "")
        + (findLine ? '<div class="small dim" style="margin-top:3px">' + findLine + "</div>" : "")
        + "</div>";
    }).join("");
  // ...and an unchanged list is not rebuilt, nor one whose worker picker is open: a rebuild closes the
  // dropdown under the player's finger (same incident as above)
  // (focus alone can linger after a pick, so it only holds the list for a few seconds; a pick blurs it at once)
  const open = list.contains(document.activeElement) && document.activeElement.tagName === "SELECT"
    && Date.now() - (Number(list.dataset.focusAt) || 0) < 15000;
  if (!list.dataset.focusWired) { list.dataset.focusWired = "1"; list.addEventListener("focusin", () => { list.dataset.focusAt = String(Date.now()); }); }
  if (!open && list.dataset.html !== html) { list.innerHTML = html; list.dataset.html = html; }
    list.querySelectorAll(".bColl").forEach((el) => el.onclick = () => collectBase(el.dataset.b));
    list.querySelectorAll(".bUp").forEach((el) => el.onclick = () => upgradeBase(el.dataset.b, el.dataset.p));
    list.querySelectorAll(".bStaff").forEach((el) => el.onchange = () => { el.blur(); staffBase(el.dataset.b, el.value); renderHomestead(); });
  }

  // raise-a-building form: the builder list is filtered to the trade, so the gate is visible before you pay
  const tSel = $("buildTrade"), pSel = $("buildPet");
  let want = tSel.value === "" ? 0 : Number(tSel.value);
  // open on a building the player CAN raise (the form used to open on Farm whatever pets they had, with the button
  // disabled — "raising a farm does nothing"), unless they picked one themselves
  if (!buildPicked && !workers.some((p) => tradeOf(p) === want)) { const can = buildableTrades(); if (can.length) want = can[0]; }
  const opts = TRADES.map((T, i) => '<option value="' + i + '"' + (i === want ? " selected" : "") + ">"
    + esc(T.build()) + "</option>").join("");
  if (tSel.innerHTML !== opts) tSel.innerHTML = opts;
  const able = workers.filter((p) => tradeOf(p) === want);
  pSel.innerHTML = able.map((p) => '<option value="' + p.id + '">' + esc(p.label) + " · "
    + esc(TRADES[want].name()) + "</option>").join("");
  pSel.parentElement.classList.toggle("hidden", !able.length);   // an empty list is not a choice; the hint says what is missing
  $("btnBuild").disabled = dapp.busy("build");   // INVARIANT: never disabled for a missing builder — buildBase explains that
  $("btnBuild").textContent = dapp.busy("build") ? confirmingLabel()
    : window.t("pets.raiseFor", "Raise a {bld} · {cost} NADO", { bld: TRADES[want].build(), cost: rawToNado(BUILD_FEE) });
  $("buildHint").textContent = able.length
    ? window.t("pets.buildOkHint", "{n} of your pets can build this.", { n: able.length })
    : window.t("pets.buildNoHint", "None of your pets is a {trade}. Every species has one trade — adopt or buy one that does.",
        { trade: TRADES[want].name() });
  const due = Object.values(BASES).filter((b) => b.mine && b.pending > 0).length;
  $("btnCollectAll").disabled = !due || dapp.busy("collect");
  $("btnCollectAll").textContent = due
    ? window.t("pets.collectAllN", "Collect everything ({n} ready)", { n: due })
    : window.t("pets.collectAll", "Collect everything");
  const hungry = myPets().filter((p) => p.hatched && !p.dead && lifeBlocks(p) < G.BELLY_CAP / 2).length;
  $("btnFeedAll").disabled = !RESOURCES[0] || !hungry;
  $("btnFeedAll").textContent = RESOURCES[0]
    ? window.t("pets.feedAllN", "Feed the barn ({n} hungry)", { n: hungry })
    : window.t("pets.feedAllNone", "No fodder yet");
}

// ---- BAG render (Diablo-style) ----------------------------------------------------------------------
let bagSel = null;
const RAR_NAME = (r) => (G.TIERS[r] || {}).rarity || "?";
function itemTitle(it) {
  const k = GEAR_KIND[it.kind] || GEAR_KIND[0];
  return RAR_NAME(it.rarity) + " " + k.name();
}
// The fuse control, only shown when this item can actually be lifted and you own something legal to feed
// it — the rules (same slot, food at least as good, below the cap, not worn) are visible up front rather
// than discovered as a revert.
function fuseRow(it) {
  if (it.worn || it.pin) return "";
  if (it.rarity >= FUSE_MAX_TIER) return '<div class="small dim mt">'
    + window.t("pets.fuseCapped", "At the fusing cap — better than this has to be FOUND by a rarer pet.") + "</div>";
  const food = myItems().filter((x) => x.id !== it.id && !x.worn && !x.pin && x.kind === it.kind && x.rarity >= it.rarity);
  if (!food.length) return '<div class="small dim mt">'
    + window.t("pets.fuseNoFood", "To fuse this up a tier, feed it another {kind} of the same tier or better.",
        { kind: (GEAR_KIND[it.kind] || GEAR_KIND[0]).name() }) + "</div>";
  const nt = it.rarity + 1;
  return '<div class="rowb"><select id="fuseFood">' + food.map((x) =>
      '<option value="' + x.id + '">' + esc(itemTitle(x)) + " #" + x.id + "</option>").join("") + "</select>"
    + '<button class="ghost" id="btnFuse">' 
    + (dapp.busy("fuse", "iid", it.id) ? confirmingLabel()
       : window.t("pets.fuseFor2", "Fuse → {r}", { r: RAR_NAME(nt) })) + "</button></div>";
}

function renderBag() {
  const bag = myItems().sort((a, b) => b.rarity - a.rarity || Number(a.id) - Number(b.id));
  const grid = $("bagGrid");
  const CELLS = Math.max(12, Math.ceil((bag.length + 1) / 6) * 6);
  let html = "";
  for (let i = 0; i < CELLS; i++) {
    const it = bag[i];
    if (!it) { html += '<div class="slot empty"></div>'; continue; }
    const k = GEAR_KIND[it.kind] || GEAR_KIND[0];
    html += '<div class="slot q' + it.rarity + (bagSel === it.id ? " sel" : "") + '" data-i="' + it.id
      + '" title="' + esc(itemTitle(it)) + '">' + icon(k.ic, 22)
      + (it.worn ? '<span class="wear">' + icon("link", 11) + "</span>" : "") + "</div>";
  }
  grid.innerHTML = html;
  grid.querySelectorAll(".slot[data-i]").forEach((el) => el.onclick = () => {
    bagSel = bagSel === el.dataset.i ? null : el.dataset.i; renderBag();
  });

  const det = $("bagDetail"), it = bagSel ? ITEMS[bagSel] : null;
  if (!it) {
    det.innerHTML = bag.length
      ? '<span class="dim small">' + window.t("pets.bagPick", "Tap an item to see its rolls.") + "</span>"
      : '<span class="dim small">' + window.t("pets.bagEmpty", "Empty. Staff a building — working pets turn things up.") + "</span>";
    return;
  }
  const worn = it.worn ? PETS[it.worn] : null;
  const wearers = myPets().filter((p) => p.hatched && !p.dead);
  det.innerHTML = '<div class="base"><div class="top"><span class="ttl">'
    + icon((GEAR_KIND[it.kind] || GEAR_KIND[0]).ic, 16) + " " + esc(itemTitle(it))
    + '</span><span class="rar r' + it.rarity + '">' + esc(RAR_NAME(it.rarity)) + "</span></div>"
    + '<div class="mt">' + it.affixes.map((a) =>
        '<div class="aff">+' + a.points + " " + esc(G.STAT_NAMES[a.stat] || "?") + "</div>").join("")
    + "</div>"
    + (worn ? '<div class="small dim mt">' + window.t("pets.wornBy", "worn by {pet}", { pet: esc(worn.label) }) + "</div>" : "")
    // #249: a reroll's result follows the item's public reroll counter (irn), so it is shown before it is paid for
    + '<div class="small dim mt">' + window.t("pets.rerollGives", "A re-roll gives: {aff}", { aff: G.rerollOf(it.n, Number(it.id), it.rarity)
        .map((a) => "+" + a.points + " " + esc(G.STAT_NAMES[a.stat] || "?")).join(", ") }) + "</div>"
    + (it.pin ? '<div class="small mt" style="color:var(--gold)">' + (pinStale(it.pin)
        ? window.t("pets.rerollExpired2", "This re-roll waited too long to be applied — re-roll again (full cost) to free the item.")
        : pinReady(it.pin)
        ? window.t("pets.rerollReady2", "Applying the re-roll…")
        : window.t("pets.rerollAt", "Re-roll paid — it applies from epoch {e} (~{time})", { e: it.pin, time: pinWait(it.pin) }))
        + " " + window.t("pets.rerollPendingNote", "It can't be worn or fused until then.") + "</div>" : "")
    + '<div class="rowb">'
    + (it.pin && pinStale(it.pin)
        ? '<button class="ghost" id="btnReroll"' + (RESOURCES[4] >= it.rarity * REROLL_ESSENCE ? "" : " disabled") + ">"
          + (dapp.busy("reroll", "iid", it.id) ? confirmingLabel()
             : window.t("pets.rerollAgain", "Re-roll again (the pending roll expired) · {n} <i data-ic=\"spark\"></i>", { n: it.rarity * REROLL_ESSENCE })) + "</button>"
          + '<button class="ghost" id="btnScrap">' + (dapp.busy("scrap", "iid", it.id) ? confirmingLabel() : window.t("pets.scrap", "Scrap")) + "</button>"
        : it.pin
        ? '<button class="ghost" id="btnReroll"' + (pinReady(it.pin) ? "" : " disabled") + ">"
          + (dapp.busy("rerollres", "iid", it.id) ? confirmingLabel() : window.t("pets.rerollApply", "Apply the re-roll")) + "</button>"
          + '<button class="ghost" id="btnScrap">' + (dapp.busy("scrap", "iid", it.id) ? confirmingLabel() : window.t("pets.scrap", "Scrap")) + "</button>"
        : it.worn
        ? '<button class="ghost" id="btnUnequip">' + (dapp.busy("unequip", "iid", it.id) ? confirmingLabel() : window.t("pets.unequip", "Take off")) + "</button>"
        : '<select id="equipTo">' + wearers.map((p) => '<option value="' + p.id + '">' + esc(p.label) + "</option>").join("") + "</select>"
          + '<button class="primary" id="btnEquip"' + (wearers.length ? "" : " disabled") + ">"
          + (dapp.busy("equip", "iid", it.id) ? confirmingLabel() : window.t("pets.equip", "Equip")) + "</button>"
          + '<button class="ghost" id="btnScrap">' + (dapp.busy("scrap", "iid", it.id) ? confirmingLabel() : window.t("pets.scrap", "Scrap")) + "</button>"
          + '<button class="ghost" id="btnReroll"' + (RESOURCES[4] >= it.rarity * REROLL_ESSENCE ? "" : " disabled") + ">"
          + (dapp.busy("reroll", "iid", it.id) ? confirmingLabel()
             : window.t("pets.rerollFor", "Re-roll · {n} <i data-ic=\"spark\"></i>", { n: it.rarity * REROLL_ESSENCE })) + "</button>")
    + "</div>"
    + fuseRow(it)
    + "</div>";
  if ($("btnEquip")) $("btnEquip").onclick = () => equipItem(it.id, $("equipTo").value);
  if ($("btnUnequip")) $("btnUnequip").onclick = () => unequipItem(it.id);
  if ($("btnScrap")) $("btnScrap").onclick = () => scrapItem(it.id);
  if ($("btnReroll")) $("btnReroll").onclick = () => rerollItem(it.id);
  if ($("btnFuse")) $("btnFuse").onclick = () => fuseItems(it.id, $("fuseFood").value);
}

function render() {
  const signedIn = renderWallet(dapp);
  gate({ bankroll: signedIn, myPets: signedIn, adopt: signedIn, battlesCard: signedIn,
         homestead: signedIn, inventory: signedIn });
  if (signedIn) { renderHomestead(); renderBag(); }
  const mintLeft = mintQueue().length;
  const qty = Math.max(1, Math.min(20, parseInt(($("mintQty") || {}).value, 10) || 1));
  const shown = signedIn ? renderShop(qty) : [], cost = rawToNado(shown.reduce((a, pid) => a + G.eggPriceOf(pid), 0n));
  $("btnMint").disabled = dapp.busy("mint") || mintLeft > 0 || !shown.length;
  $("btnMint").textContent = mintLeft > 0 ? window.t("pets.adoptingN", "Adopting… ({n} left)", { n: mintLeft }) : dapp.busy("mint") ? window.t("pets.eggConfirming", "Egg confirming on-chain…")
    : shown.length > 1 ? window.t("pets.adoptTheseBtn", "Adopt these {n} eggs · burn {amt} NADO", { n: shown.length, amt: cost }) : window.t("pets.adoptThisBtn", "Adopt this egg · burn {amt} NADO", { amt: cost });
  if ($("burnTally")) $("burnTally").textContent = BURNED > 0n ? window.t("pets.burnTally", "{amt} NADO burned by pets so far — adoption, food and training all destroy supply.", { amt: rawToNado(BURNED) }) : "";
  renderActive(); renderGrids(); renderBattles(); renderArena();
}

// ---- wire + boot -----------------------------------------------------------------------------------
function wireUI() {
  wireWallet(dapp);
  stickyInputs(dapp, ['feedAmt', 'bankAmt', 'offerAmt', 'listPrice', 'stakeAmt']);   // typed amounts persist across turns
  $("btnMint").onclick = mintMany;
  if ($("mintQty")) $("mintQty").oninput = () => render();
  if ($("eggTier")) {
    $("eggTier").innerHTML = Object.keys(G.EGG_PRICE).map((t) => `<option value="${t}">${esc(G.TIERS[t].rarity)} · ${rawToNado(G.EGG_PRICE[t])} NADO</option>`).join("");
    $("eggTier").onchange = () => { shopSp = parseInt($("eggTier").value, 10) || 1; shopPids = []; render(); };
  }
  if ($("btnOtherEggs")) $("btnOtherEggs").onclick = () => { shopPids = []; render(); };
  $("btnHatch").onclick = () => hatch(active);
  if ($("btnHatchAll")) $("btnHatchAll").onclick = hatchAll;
  // homestead
  if ($("btnBuild")) $("btnBuild").onclick = () => buildBase(Number($("buildTrade").value || 0), $("buildPet").value);
  if ($("buildTrade")) $("buildTrade").onchange = () => { buildPicked = true; renderHomestead(); };
  if ($("btnCollectAll")) $("btnCollectAll").onclick = collectAll;
  if ($("btnFeedAll")) $("btnFeedAll").onclick = feedBarn;
  $("btnFeed").onclick = () => { const raw = nadoToRaw($("feedAmt").value); if (!raw) return alertBar(window.t("pets.enterFeed", "Enter how much NADO to feed.")); feed(active, raw); };
  dapp.wirePctSlider("feed", { slider: "feedSlider", input: "feedAmt" }, () => dapp.exec, render);   // feed: % of your playable balance
  const preset = (blocks) => { const p = PETS[active]; if (p) feed(active, G.feedCost(blocks, p.ap)); };
  $("feed1d").onclick = () => preset(7 * BLOCKS_PER_DAY);
  $("feed3d").onclick = () => preset(14 * BLOCKS_PER_DAY);
  $("feedFull").onclick = () => preset(parseInt($("feedFull").dataset.blocks || "0", 10));
  $("btnChallenge").onclick = () => challenge(active);
  $("btnRename").onclick = () => nameIt(active);
  $("btnTransfer").onclick = () => transfer(active);
  $("btnList").onclick = () => listPet(active);
  $("btnUnlist").onclick = () => unlistPet(active);
  $("btnCombine").onclick = () => combine(active);
  $("btnRelease").onclick = () => release(active);
  $("btnBuy").onclick = () => buyPet(active);
  $("btnOffer").onclick = () => makeOffer(active);
  $("btnCard").onclick = () => { const p = PETS[active]; if (p && p.hatched && !p.dead) challengerCard(p); };
  const wireView = (v, q, s, more) => {
    $(q).oninput = () => { v.q = $(q).value.trim(); v.n = 24; renderGrids(); };
    $(s).onchange = () => { v.sort = $(s).value; v.n = 24; renderGrids(); };
    $(more).onclick = () => { v.n += 48; renderGrids(); };
  };
  wireView(VIEW.g, "galleryQ", "gallerySort", "btnMoreGallery");
  wireView(VIEW.m, "marketQ", "marketSort", "btnMoreMarket");
  if ($("btnMoreMine")) $("btnMoreMine").onclick = () => { VIEW.me.n += 48; renderGrids(); };
  // ONE delegated listener for all battle-row buttons (accept / withdraw / view), not one per row per poll.
  $("battleList").addEventListener("click", (e) => {
    const acc = e.target.closest("[data-acc]"), cxl = e.target.closest("[data-cxl]"), view = e.target.closest("[data-view]");
    if (acc) return acceptBattle(acc.dataset.acc);
    if (cxl) return cancelBattle(cxl.dataset.cxl);
    if (view) { activeBattle = view.dataset.view; battlePlaying = null; render(); try { $("arenaCard").scrollIntoView({ behavior: "smooth", block: "start" }); } catch {} }
  });
  // ONE delegated click handler for every pet card across all grids (my pets, gallery, market, pendings) —
  // survives re-renders and stays flat-cost no matter how many cards exist, replacing the per-card rebind.
  document.addEventListener("click", (e) => {
    const card = e.target.closest("[data-pet]");
    if (!card) return;
    active = card.dataset.pet; render();
    try { $("activePet").scrollIntoView({ behavior: "smooth", block: "start" }); } catch {}
  });
}
dapp.onReturn((pend, ok, err, err2) => {
  if (pend && pend.pid != null) active = pend.pid;
  // the adopt's `then` hatch was not sent (refused, or an older wallet): the egg goes back to the Hatch button
  if (pend && pend.phase === "mint" && (!ok || err2)) { const l = L(); if (l[pend.pid]) { delete l[pend.pid].selfHatch; delete l[pend.pid].hatchPending; Lsave(l); } }
  // NEVER AN EMPTY ARENA (2026-12-19, a player: "wtf is this it is empty Battle #991608533 VS"): a challenge the wallet
  // did not sign never exists on-chain, so opening its arena showed only the number and "VS". Open the arena only for a
  // signed request; a refused challenge also drops its secret, so nothing in this browser points at a battle that is not.
  if (pend && pend.bid != null && ok) activeBattle = pend.bid;
  if (pend && pend.phase === "challenge" && !ok) { const all = lsLoad(LS_B); delete all[pend.bid]; lsSave(LS_B, all); }
  if (pend && pend.phase === "train") {
    const l = L();
    if (l[pend.pid]) {
      if (ok) l[pend.pid].trainPending = 1;
      else { delete l[pend.pid].trainPending; delete l[pend.pid].trainStat; }   // rejected sign → clear the announce markers (the SDK releases the click-guard itself)
      Lsave(l);
    }
  }
  dapp.showReturn(pend, ok, err, {
    mint: window.t("pets.rtMint", "Egg adopted — confirming on-chain (~1 min)…"), hatch: window.t("pets.rtHatch", "Hatching — confirming on-chain…"),
    feed: window.t("pets.rtFeed", "Nom nom — the meal is confirming…"), train: window.t("pets.rtTrain", "Training session booked — confirming…"),
    trainres: window.t("pets.rtTrainres2", "Recording the progress — confirming…"), challenge: window.t("pets.rtChallenge", "Challenge sent — the owner must accept it."),
    accept: window.t("pets.rtAccept3", "Battle accepted — the result you saw settles as it confirms…"), resolveb: window.t("pets.rtResolveb", "Settling the battle…"),
    revealb: window.t("pets.rtRevealb", "Revealing your secret — confirming…"), reroll: window.t("pets.rtReroll2", "Re-roll paid — it applies in about two epochs."),
    rerollres: window.t("pets.rtRerollApply", "Applying the re-roll — confirming…"),
    cancelb: window.t("pets.rtCancelb", "Withdrawing…"), rename: window.t("pets.rtRename", "Naming — it's for life; confirming…"), xfer: window.t("pets.rtXfer", "Transferring your pet — confirming…"),
    market: window.t("pets.rtMarket", "Updating the listing — confirming…"), buy: window.t("pets.rtBuy", "Buying — confirming on-chain (~1 min)…"),
    offer: window.t("pets.rtOffer", "Offer sent — escrowed until the owner accepts."), offeract: window.t("pets.rtOfferact", "Confirming…") });
});
async function boot() {
  try { await dapp.init(); } catch (e) { alertBar(window.t("pets.cryptoFail", "Crypto bundle failed to load — reload.")); return; }
  wireUI(); loadQR();
  // the wallet and its tokens come right after the pet in play: a newcomer needs tokens before anything else works, and
  // with them at the bottom of a long page a user could not find where to buy them (2026-12-18)
  orderCards(["activePet", "walletcard", "bankroll", "arenaCard", "battlesCard", "myPets", "homestead", "inventory", "adopt",
              "marketCard", "galleryCard", "fameCard"]);
  const q = new URLSearchParams(location.search);
  if (q.get("pet")) active = q.get("pet");
  if (q.get("battle")) activeBattle = q.get("battle");
  render(); refreshAll();
  setInterval(refreshAll, 3000);
}
if ($("btnMint")) boot();   // only boot on the real page

/* The wallet's funded-invite flow keeps the chain's rules (static/interface.js "FUNDED INVITE LINKS + REFERRALS";
 * consensus half: ops/transaction_ops.validate_invite / validate_register_referrer, protocol.py "REFERRALS").
 *
 * Each rule below has a failure a user pays for:
 *   - a register names the referrer ONLY while an invite is pending and confirmed by the chain, and NEVER this wallet
 *     itself — consensus refuses a self-referral outright, so naming self would cost the newcomer their registration;
 *     every register the wallet builds goes through buildRegisterTx, so the rule is pinned there;
 *   - opening #invite=<seed> stores the invite (so it survives wallet creation, a registration and reloads) and takes
 *     the seed out of the address bar;
 *   - the claim is sent only once this identity is registered AND present (anything else is refused by consensus),
 *     and only one at a time: never again while the last one's landing block is still ahead;
 *   - a claim that landed (claimed by me) clears the invite; a permanent refusal clears it, but only once a re-read of
 *     the chain agrees it is not ours (a second tab hears "no OPEN invite" after the first tab's claim landed);
 *     a transient refusal keeps it and retries;
 *   - an invite claimed by someone else, refunded, expired or our own is dropped and never claimed; one not yet on
 *     chain is kept for a grace period (a link opened a minute after it was made is read before its lock lands);
 *   - the invite-creation UI is hidden while the tip is below active_from (protocol.REFERRAL_HEIGHT): the wallet never
 *     offers what the chain refuses.
 *
 * The code is LIFTED from interface.js and run against stubs, not restated — a copy here would keep passing after the
 * real one was edited. The cryptography is real (the vendored bundle), and its agreement with the node is pinned by
 * tests/test_invite_link_js_matches_python.py.
 * Run: node tests/test_wallet_invite_flow.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { webcrypto } from "node:crypto";
import * as nc from "../static/vendor/nado-crypto.js";
// the protocol constants the wallet imports from the relay's /protocol.js, rendered from protocol.py (tests/protocol_hook.mjs)
import { P } from "./protocol_hook.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const check = (name, cond, detail = "") => { console.log((cond ? "PASS  " : "FAIL  ") + name + (cond ? "" : ": " + detail)); if (!cond) fails++; };

const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i + 1); return i >= 0 && j > i ? js.slice(i, j) : null; };
const parts = [
  cut("function jsonEscapeAscii(", "function blake2bHashLink("),
  cut("function buildRegisterTx(", "// ON-CHAIN messaging key"),
  cut("function mldsaSignHex(", "function authPop("),
  // the scheme helpers: a gift's link key is SLH-DSA-128f from SLH_EVERYWHERE_HEIGHT (inviteKeyOf / inviteClaimSig)
  cut("const SIG_ML44 =", "function schemeOf("),
  cut("/* ==== FUNDED INVITE LINKS + REFERRALS", "/* ==== end FUNDED INVITE LINKS + REFERRALS ==== */"),
];
check("the register builder and the invite block are found in interface.js", parts.every(Boolean));
const body = parts.join("\n");

const CHAIN = "betanet-9";
const ME = "ndo" + "a".repeat(46), REF = "ndo" + "b".repeat(46), OTHER = "ndo" + "c".repeat(46);
const SEED = "1f".repeat(32);

function fakeEl(id) {
  const cls = new Set(["hidden"]);
  return { id, textContent: "", innerHTML: "", value: "", open: false, dataset: {},
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); }, contains: (c) => cls.has(c) },
    querySelectorAll: () => [], hidden: () => cls.has("hidden") };
}

function harness(opts = {}) {
  const events = [];
  const ls = new Map(opts.ls || []);
  const els = new Map();
  const relay = { invite: opts.invite === undefined ? null : opts.invite, tip: opts.tip ?? 1000, submit: opts.submit || (() => ({ result: true })),
                  gotThis: opts.gotThis, giftUsed: opts.giftUsed };
  const env = {
    events, ls, els, relay,
    CHAIN_ID: CHAIN, netAdopted: true, P: opts.P || P, EPOCH_LENGTH: P.EPOCH_LENGTH,
    INVITE_MIN_TIMELOCK: P.INVITE_MIN_TIMELOCK, INVITE_MAX_TIMELOCK: P.INVITE_MAX_TIMELOCK,
    blake2b: nc.blake2b, bytesToHex: nc.bytesToHex, hexToBytes: nc.hexToBytes, ml_dsa44: nc.ml_dsa44, TextEncoder,
    ml_dsa65: nc.ml_dsa65, ml_dsa87: nc.ml_dsa87, slh_dsa_sha2_128s: nc.slh_dsa_sha2_128s, slh_dsa_sha2_128f: nc.slh_dsa_sha2_128f,
    shake256: nc.shake256, _enc: new TextEncoder(),
    crypto: webcrypto,
    state: { wallet: { address: ME, publicKey: "pk", privateKey: "sk" }, locked: false, latest: relay.tip, mining: false,
             lastMs: { registered_present: opts.present ?? true }, activeTab: "wallet" },
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => { ls.set(k, String(v)); },
      removeItem: (k) => { ls.delete(k); },
    },
    location: { hash: opts.hash || "", pathname: "/wallet", origin: "https://wallet.example" },
    history: { replaceState: (a, b, url) => events.push(["replace", url]) },
    validateAddress: (a) => typeof a === "string" && /^ndo[0-9a-f]{46}$/.test(a),
    randNonce: () => "nonce",
    finalizeTransaction: (draft, priv, fee) => ({ ...draft, fee, txid: "reg" }),
    relayBase: () => "http://relay",
    fetch: async (url) => {
      events.push(["fetch", url]);
      if (url.startsWith("http://relay/invite?id=")) {
        // the query is parsed, not split on "=": the wallet also sends &me=<its address> (the one-gift answer)
        const q = new URL(url).searchParams, id = q.get("id");
        const inv = typeof relay.invite === "function" ? relay.invite() : relay.invite;
        const you = q.get("me") ? { got_this: !!relay.gotThis, gift_used: !!(relay.giftUsed || relay.gotThis) } : {};
        return { ok: true, json: async () => ({ id, invite: inv, tip: relay.tip, ...you }) };
      }
      if (url.startsWith("http://relay/invites?address=")) {   // everything an address ever funded (nado.py /invites)
        const a = new URL(url).searchParams.get("address");
        return { ok: true, json: async () => ({ invites: (opts.invites || {})[a] || {}, tip: relay.tip }) };
      }
      return { ok: false, json: async () => ({}) };
    },
    getAccount: async () => (opts.acc === undefined ? { registered: 1, public_key: "pk" } : opts.acc),
    pubkeyEstablished: (a) => !!(a && a.public_key),
    nowSeconds: () => 1,
    buildTransferTx: (wallet, recipient, amount, fee, maxBlock, data, ts, inclPk) =>
      ({ txid: "t" + events.length, sender: wallet.address, recipient, amount, fee, max_block: maxBlock, data }),
    submitTransaction: async (tx) => { events.push(["submit", tx]); return { data: relay.submit(tx) }; },
    isTransient: () => false,
    log: (kind, msg) => events.push(["log", kind, msg]),
    toast: (msg, kind) => events.push(["toast", kind, msg]),
    i18: (k, fb, vars) => String(fb).replace(/\{(\w+)\}/g, (m, n) => (vars && vars[n] != null ? String(vars[n]) : m)),
    $: (id) => { if (!els.has(id)) els.set(id, fakeEl(id)); return els.get(id); },
    show: (id, on = true) => { events.push(["show", id, on]); env.$(id).classList.toggle("hidden", !on); },
    rawToNado: (r) => String(r), bnum: (x) => { try { return BigInt(x || 0); } catch { return 0n; } }, num: (x) => (Number.isFinite(+x) ? +x : 0),
    escapeHtml: (s) => String(s), exEsc: (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";"), exShort: (s) => String(s).slice(0, 8), exLink: (k, v, l) => String(l),
    blocksToEta: (b) => b + " blocks", _abAlias: {}, _abShort: (a) => String(a).slice(0, 8), abResolveAliases: async () => {},
    showTab: () => {}, copyToClipboard: async () => true, sdkShare: () => {},
    setMsg: (id, m, kind) => events.push(["msg", id, m, kind]),
    // the sticker / refill paths (protocol.py "THE REFERRAL TREE")
    uiConfirm: async (spec) => { events.push(["confirm", spec]); return opts.confirm ?? true; },
    uiPrompt: async () => opts.prompt ?? null,
    currentFeeRaw: async () => 1000, getLatestBlock: async () => ({ block_number: relay.tip }), refreshNetIdentity: async () => {},
    submitAndReport: async (tx) => { events.push(["submit", tx]); return true; },
    nadoToRaw: (v) => BigInt(String(v).trim() || "0"), setTimeout: () => 0, qrEncode: opts.qr || null,
    // INVITE & EARN shares the card (static/interface.js): the payer's answer (none here) and the referral-link key
    icon: () => "", medalIcon: (n) => "#" + n,   // static/icons.js (#233), not under test here
    _earnInfo: null, LS_PENDING_REF: "nado_pending_ref", POSTS_BASE: "https://posts.nadochain.com", earnRender: () => {},
  };
  const make = new Function("env", `with (env) { ${body}\n return { buildRegisterTx, registerData, consumeInviteRequest,
    maybeInviteClaim, inviteVerdict, inviteUiState, referralStatus, renderInviteCard, inviteKeyOf, inviteIdOf,
    pendingInviteLoad, pendingInviteSave, LS_PENDING_INVITE, INVITE_NULL_GRACE,
    giftSeed, giftSeedOf, giftIdOf, inviteFromRef, inviteClaimSig, blake2bHash, parseInviteHash, seedToB64u, b64uToSeed, inviteStickerSvg, STICKER_DESIGNS, createInvite, inviteRefill, inviteRefund,
    inviteSeedsLoad, inviteSeedsSave, inviteTick,
    _setInv: (r, l, a) => { _invRef = r; _invList = l; _invAddr = a; } }; }`);
  return { env, events, ls, ...make(env) };
}
const submits = (ev) => ev.filter((e) => e[0] === "submit").map((e) => e[1]);
const open = (extra = {}) => ({ sender: REF, amount: 50_000_000_000, expiry: 5000, status: "open", claimant: "", ...extra });

// ---- 1. the register names the referrer only with a confirmed pending invite, and never this wallet ---------------
{
  const h = harness();
  const reg = () => h.buildRegisterTx(h.env.state.wallet, 1008, null, 1, null);
  check("no pending invite: register data is \"\"", reg().data === "");
  h.pendingInviteSave({ seed: SEED, at: 1 });
  check("a pending invite the chain has not confirmed yet (no sender) names nobody", reg().data === "");
  h.pendingInviteSave({ seed: SEED, at: 1, sender: REF, status: "open" });
  const d = reg().data;
  check("a confirmed pending invite: register data is exactly {referrer: <the invite's sender>}",
    d && typeof d === "object" && Object.keys(d).join() === "referrer" && d.referrer === REF, JSON.stringify(d));
  h.pendingInviteSave({ seed: SEED, at: 1, sender: ME, status: "open" });
  check("NEVER NAMES ITSELF: a pending invite sent by this wallet gives data \"\"", reg().data === "");
  h.pendingInviteSave({ seed: SEED, at: 1, sender: "not-an-address", status: "open" });
  check("a sender that is not a valid address is never named", reg().data === "");
  h.pendingInviteSave(null);
  check("after the invite is cleared the register names nobody again", reg().data === "");
}

// ---- 2. opening the link stores it and clears the fragment -----------------------------------------------------------
{
  const h = harness({ hash: "#invite=" + SEED.toUpperCase(), invite: open() });
  const took = h.consumeInviteRequest();
  check("#invite=<seed> is consumed", took === true);
  check("the seed is stored (lower-case) in localStorage, where it survives wallet setup and reloads",
    JSON.parse(h.ls.get(h.LS_PENDING_INVITE) || "{}").seed === SEED);
  check("the fragment is removed from the address bar", h.events.some((e) => e[0] === "replace" && e[1] === "/wallet"));
  const h2 = harness({ hash: "#invite=1234" });
  check("a malformed invite fragment is ignored and nothing is stored", h2.consumeInviteRequest() === false && !h2.ls.has(h2.LS_PENDING_INVITE));
}

// ---- 3. the claim: only registered + present, one at a time --------------------------------------------------------
{
  const h = harness({ invite: open(), acc: { registered: 0, public_key: "pk" } });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await h.maybeInviteClaim();
  check("NOT REGISTERED: no claim is sent", submits(h.events).length === 0);
  check("...but the chain's answer is kept, so the coming registration names the referrer",
    JSON.stringify(h.registerData(ME)) === JSON.stringify({ referrer: REF }));
}
{
  const h = harness({ invite: open(), present: false });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await h.maybeInviteClaim();
  check("REGISTERED BUT NOT PRESENT: no claim is sent", submits(h.events).length === 0);
}
{
  const h = harness({ invite: open() });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await Promise.all([h.maybeInviteClaim(), h.maybeInviteClaim()]);
  const s = submits(h.events);
  check("registered + present: the claim is sent, once even when two polls overlap", s.length === 1, String(s.length));
  const tx = s[0];
  const key = h.inviteKeyOf(SEED), id = h.inviteIdOf(key);
  check("the claim is invite_claim, zero amount, zero fee, data exactly {id, key, sig}",
    tx && tx.recipient === "invite_claim" && tx.amount === 0n && tx.fee === 0 && Object.keys(tx.data).sort().join() === "id,key,sig"
    && tx.data.id === id && tx.data.key === key);
  const claimMsg = nc.hexToBytes(new Function("env", `with (env) { ${parts[0]}\n return blake2bHash; }`)({ blake2b: nc.blake2b, bytesToHex: nc.bytesToHex, TextEncoder })(["invite-claim-v1", CHAIN, id, ME]));
  check("the signature is the LINK key's, over (chain, id, THIS claimant)", tx && nc.ml_dsa44.verify(nc.hexToBytes(key), claimMsg, nc.hexToBytes(tx.data.sig)));
  check("the claim is not signed with the wallet's key (the link key is a throwaway, never the wallet's)", tx && tx.data.key !== h.env.state.wallet.publicKey);
  h.events.length = 0;
  h.env.relay.tip = 1005; h.env.state.latest = 1005;
  await h.maybeInviteClaim();
  check("IN FLIGHT: no second claim while the first one's landing block is ahead", submits(h.events).length === 0);
  h.env.relay.tip = 1009; h.env.state.latest = 1009;
  await h.maybeInviteClaim();
  check("its landing block passed and the invite is still open: the claim is sent again", submits(h.events).length === 1);
  h.events.length = 0;
  h.env.relay.invite = open({ status: "claimed", claimant: ME });
  await h.maybeInviteClaim();
  check("LANDED (claimed by me): the pending invite is cleared and nothing is sent",
    h.pendingInviteLoad() === null && submits(h.events).length === 0);
  check("...and the arrival is reported", h.events.some((e) => e[0] === "log" && e[1] === "ok" && /has arrived/.test(e[2])));
}

// ---- 4. refusals: permanent clears (after the chain agrees), transient retries ------------------------------------
{
  const h = harness({ invite: open(), submit: () => ({ result: false, message: "Could not merge remote transaction: no OPEN invite with that id" }) });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await h.maybeInviteClaim();
  check("PERMANENT REFUSAL, and a re-read does not show it as ours: the pending invite is cleared",
    h.pendingInviteLoad() === null);
  check("...and the reason is logged", h.events.some((e) => e[0] === "log" && e[1] === "err" && /cannot be claimed/.test(e[2])));
}
{
  let reads = 0;
  const h = harness({ invite: () => (++reads === 1 ? open() : open({ status: "claimed", claimant: ME })),
                      submit: () => ({ result: false, message: "no OPEN invite with that id" }) });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await h.maybeInviteClaim();
  check("\"no OPEN invite\" after ANOTHER TAB's claim landed: re-read, reported as arrived, not as an error",
    h.pendingInviteLoad() === null && h.events.some((e) => e[0] === "log" && e[1] === "ok") && !h.events.some((e) => e[0] === "log" && e[1] === "err"));
}
{
  const h = harness({ invite: open(), submit: () => ({ result: false, message: "only a registered device identity can claim an invite — register this wallet first" }) });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await h.maybeInviteClaim();
  check("TRANSIENT REFUSAL: the pending invite is kept", h.pendingInviteLoad() !== null);
  h.events.length = 0;
  await h.maybeInviteClaim();
  check("...and the claim is retried on the next pass", submits(h.events).length === 1);
  check("...the refusal is logged once, not once per poll", h.events.filter((e) => e[0] === "log").length === 0);
}

// ---- 5. invites that must be dropped and never claimed -------------------------------------------------------------
for (const [name, inv, tip] of [
  ["claimed by someone else", open({ status: "claimed", claimant: OTHER }), 1000],
  ["taken back by its sender", open({ status: "refunded" }), 1000],
  ["past its expiry", open({ expiry: 1000 }), 1000],
  ["sent by this wallet itself", open({ sender: ME }), 1000],
]) {
  const h = harness({ invite: inv, tip });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await h.maybeInviteClaim();
  check(`an invite ${name} is dropped, never claimed, and the user is told`,
    h.pendingInviteLoad() === null && submits(h.events).length === 0 && h.events.some((e) => e[0] === "toast" && e[1] === "err"));
}
{
  const h = harness({ invite: null, tip: 1000 });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await h.maybeInviteClaim();
  check("NOT ON CHAIN YET (a link opened before its lock landed): kept, nothing sent",
    h.pendingInviteLoad() !== null && submits(h.events).length === 0);
  h.env.relay.tip = 1000 + h.INVITE_NULL_GRACE; h.env.state.latest = h.env.relay.tip;
  await h.maybeInviteClaim();
  check("...still kept within the grace period", h.pendingInviteLoad() !== null);
  h.env.relay.tip = 1001 + h.INVITE_NULL_GRACE; h.env.state.latest = h.env.relay.tip;
  await h.maybeInviteClaim();
  check("...dropped once it stays absent past the grace period", h.pendingInviteLoad() === null);
}

// ---- 6. the creation UI is hidden before active_from -----------------------------------------------------------------
{
  const h = harness();
  const PLACEHOLDER = JSON.parse('{"active_from": 4611686018427387904, "tip": 300000}');   // 1 << 62 through JSON
  let ui = h.inviteUiState({ ...PLACEHOLDER, referrer: null, referred: [] }, null);
  check("BEFORE active_from (placeholder 2^62): creation is not offered and the card is hidden", !ui.canCreate && !ui.showCard);
  ui = h.inviteUiState({ active_from: 300000, tip: 300000, referrer: null, referred: [] }, {});
  check("FROM active_from: creation is offered, and an empty list stays hidden", ui.canCreate && ui.showCard && !ui.showList);
  ui = h.inviteUiState(null, null);
  check("a relay without /referrals: nothing is offered", !ui.canCreate && !ui.showCard);
  ui = h.inviteUiState({ active_from: 10, tip: 20, referrer: { address: REF }, referred: [] }, null);
  check("someone referred me: the list is shown", ui.showList && ui.showCard);

  h._setInv({ ...PLACEHOLDER, referrer: null, referred: [] }, null, ME);
  h.renderInviteCard();
  check("rendered before active_from: the invite card and the creation form stay hidden",
    h.env.els.get("inviteCard").hidden() && h.env.els.get("inviteCreate").hidden());
  h._setInv({ active_from: 300000, tip: 300001, referrer: null, referred: [], share: [1, 10], window_epochs: 7200 }, {}, ME);
  h.renderInviteCard();
  check("rendered from active_from: the card is shown — the gift form only once the chain takes reusable gifts",
    !h.env.els.get("inviteCard").hidden() && h.env.els.get("inviteCreate").hidden());
  const hT = harness();
  hT._setInv({ active_from: 300000, tip: 300001, referrer: null, referred: [], share: [1, 10], window_epochs: 7200,
    tree: { active: true, from_height: 1, depth: 11, first: 1024, scale: 10240 } }, {}, ME);
  hT.renderInviteCard();
  check("...and with the tree active, the gift form is shown", !hT.env.els.get("inviteCreate").hidden());
  check("the deal line states 10 % for 30 days, 90 % kept (from the chain's share and window)",
    /10 %/.test(h.env.els.get("inviteDeal").textContent) && /30 days/.test(h.env.els.get("inviteDeal").textContent) && /90 %/.test(h.env.els.get("inviteDeal").textContent),
    h.env.els.get("inviteDeal").textContent);
}

// ---- 7. why a referral is (not) earning -------------------------------------------------------------------------------
{
  const h = harness();
  check("in window, friend present, me present: earning", h.referralStatus({ in_window: true, present: true }, true) === "earning");
  check("window over: says so", h.referralStatus({ in_window: false, present: true }, true) === "window");
  check("friend absent: says so", h.referralStatus({ in_window: true, present: false }, true) === "absent");
  check("I am absent: says so", h.referralStatus({ in_window: true, present: true }, false) === "selfAbsent");
  check("verdict: an open, unexpired invite from someone else is claimable", h.inviteVerdict(open(), 1000, ME, {}) === "open");
}

// ---- 8. STICKERS (protocol.py "THE REFERRAL TREE"): reusable, never expiring, one gift an identity, with an id ----------
const sticker = (extra = {}) => ({ sender: REF, amount: 7, gift: 7, expiry: 0, status: "open", remaining: 3, claimed: 2,
  reusable: true, short_id: "abcd1234", ...extra });
{
  const h = harness();
  // THE GIFT NEEDS NO SECRET (operator 2026-12-08: "what are the plus 43 characters? why are they needed?"): its key comes
  // from its owner's address and a counter, so the link is the number alone
  check("a gift's seed is fixed by its owner and counter: a valid 32-byte seed, different for each",
    /^[0-9a-f]{64}$/.test(h.giftSeedOf(REF, 0)) && h.giftSeedOf(REF, 0) === h.giftSeedOf(REF, 0)
    && new Set([h.giftSeedOf(REF, 0), h.giftSeedOf(REF, 1), h.giftSeedOf(ME, 0)]).size === 3);
  const LS_REF = [["nado_pending_ref", REF]], NEW = null;   // a brand-new wallet: no account on chain at all
  const shelf = { [REF]: { [h.giftIdOf(REF, 0)]: sticker({ status: "withdrawn" }), [h.giftIdOf(REF, 1)]: sticker() } };
  const f = harness({ ls: LS_REF, acc: NEW, invites: shelf, invite: sticker() });
  await f.inviteFromRef();
  check("a newcomer who came through a link picks up that person's OPEN gift (past a withdrawn one), with no secret in the link",
    f.pendingInviteLoad() && f.pendingInviteLoad().seed === h.giftSeedOf(REF, 1), JSON.stringify(f.pendingInviteLoad()));
  const f2 = harness({ ls: LS_REF, acc: { registered: 1 }, invites: shelf, invite: sticker() });
  await f2.inviteFromRef();
  check("...a wallet that is already a registered identity does not (the gift is for newcomers)", f2.pendingInviteLoad() === null);
  const f3 = harness({ ls: LS_REF, acc: NEW, invites: { [REF]: { [h.giftIdOf(REF, 0)]: sticker({ status: "spent", remaining: 0 }) } } });
  await f3.inviteFromRef();
  check("...nor when the person has no gift left (the link still names them as referrer)", f3.pendingInviteLoad() === null);
  const f4 = harness({ ls: [["nado_pending_ref", ME]], acc: NEW, invites: { [ME]: shelf[REF] } });
  await f4.inviteFromRef();
  check("...nor from your own link", f4.pendingInviteLoad() === null && !f4.events.some((e) => e[0] === "fetch"));
  // UNTIL THE NEXT REROLL: a gift made earlier on 2026-12-08 carries a 16-character code, #g=<code>
  const code = "Qm3xT9_pLk2vB7nR";
  const hg = harness({ hash: "#g=" + code, invite: sticker() });
  check("opening an older #g=<code> link still stores the gift's seed", hg.consumeInviteRequest() && hg.pendingInviteLoad().seed === h.giftSeed(code));
  check("a malformed code is ignored", harness({ hash: "#g=" + code.slice(1) }).parseInviteHash() === null);
  // UNTIL THE NEXT REROLL: a gift made before codes carries its whole seed, #i=<43 base64url characters>
  const b = h.seedToB64u(SEED);
  check("an older gift's link carries the same seed in 43 base64url characters", b.length === 43 && h.b64uToSeed(b) === SEED, b);
  const h2 = harness({ hash: "#i=" + b, invite: sticker() });
  check("opening an older gift's #i= link still stores the invite", h2.consumeInviteRequest() && h2.pendingInviteLoad().seed === SEED);
  check("a malformed #i= link is ignored", harness({ hash: "#i=" + b.slice(1) }).parseInviteHash() === null);
  const v = h.inviteVerdict;
  check("verdict: an open sticker never expires, whatever the tip", v(sticker(), 10_000_000, ME, {}) === "open");
  check("verdict: a spent sticker is empty (refillable), not gone", v(sticker({ status: "spent", remaining: 0 }), 1000, ME, {}) === "empty");
  check("verdict: a withdrawn sticker was taken back", v(sticker({ status: "withdrawn" }), 1000, ME, {}) === "refunded");
  check("verdict: a landed sticker claim is recognised by got_this", v(sticker(), 1000, ME, {}, { got_this: true, gift_used: true }) === "mine");
  check("verdict: an identity that took its gift elsewhere is told, not left retrying", v(sticker(), 1000, ME, {}, { gift_used: true }) === "used");
  check("verdict: the one-gift rule reads on a single-use link too", v(open(), 1000, ME, {}, { gift_used: true }) === "used");
  check("verdict: the owner's own sticker is never claimed", v(sticker({ sender: ME }), 1000, ME, {}) === "own");
}
{
  const h = harness({ invite: sticker(), gotThis: true });
  h.pendingInviteSave({ seed: SEED, at: 1 });
  await h.maybeInviteClaim();
  check("a sticker claim that landed: the invite is cleared, nothing more is sent, the arrival is reported",
    h.pendingInviteLoad() === null && submits(h.events).length === 0 && h.events.some((e) => e[0] === "toast" && e[1] === "ok"));
  const u = harness({ invite: sticker(), giftUsed: true });
  u.pendingInviteSave({ seed: SEED, at: 1 });
  await u.maybeInviteClaim();
  check("an identity whose one gift is used: dropped, never claimed, and told why",
    u.pendingInviteLoad() === null && submits(u.events).length === 0
    && u.events.some((e) => e[0] === "toast" && /already received an invite gift/.test(e[2])));
}
{
  const ref = { active_from: 1, tip: 1000, tree: { active: true, first: 1024, scale: 10240, depth: 11 }, referred: [] };
  const RICH = { registered: 1, public_key: "pk", balance: "1000000" };
  const h = harness({ acc: RICH });
  check("stickers are offered only while the chain takes them (tree.active)", h.inviteUiState(ref, null).canSticker === true
    && h.inviteUiState({ ...ref, tree: { active: false } }, null).canSticker === false && h.inviteUiState({ active_from: 1, tip: 1000 }, null).canSticker === false);
  h._setInv(ref, {}, ME);
  h.env.$("inviteAmount").value = "2"; h.env.$("inviteClaims").value = "5";
  await h.createInvite();
  const tx = submits(h.events)[0] || {};
  const d = tx.data || {};
  check("creating a sticker escrows gift x people in one invite_lock {key, gift, claims}",
    tx.recipient === "invite_lock" && tx.amount === 10n && d.gift === 2 && d.claims === 5 && Object.keys(d).sort().join() === "claims,gift,key"
    && d.key.length === 2624, JSON.stringify({ r: tx.recipient, a: String(tx.amount), k: Object.keys(d) }));
  const id = h.inviteIdOf(d.key || "");
  const seeds = h.inviteSeedsLoad(ME);
  check("...its seed is stored (as a sticker) before it is sent", seeds[id] && seeds[id].sticker === true && seeds[id].claims === 5);
  check("...its key is its owner's first counter (no secret in the link)", seeds[id] && seeds[id].k === 0 && seeds[id].seed === h.giftSeedOf(ME, 0),
    JSON.stringify(seeds[id] || {}));
  {
    const h2 = harness({ acc: RICH, invites: { [ME]: { [h.giftIdOf(ME, 0)]: sticker({ sender: ME, status: "withdrawn" }) } } });
    h2._setInv(ref, {}, ME);
    h2.env.$("inviteAmount").value = "2"; h2.env.$("inviteClaims").value = "5";
    await h2.createInvite();
    const d2 = (submits(h2.events)[0] || {}).data || {};
    check("...and the next gift takes the next counter: a used one (even withdrawn) is never reused", d2.key && h.inviteIdOf(d2.key) === h.giftIdOf(ME, 1));
  }
  {
    // FROM SLH_EVERYWHERE_HEIGHT A GIFT'S KEY IS SLH-DSA-128f (operator 2026-12-09: "ML-DSA-44 by design - change it")
    {
      const hf = harness({ acc: RICH, P: { ...P, SLH_EVERYWHERE_HEIGHT: 1 } });   // the page's tip (1000) is past the gate
      hf._setInv(ref, {}, ME);
      hf.env.$("inviteAmount").value = "2"; hf.env.$("inviteClaims").value = "5";
      await hf.createInvite();
      const df = (submits(hf.events)[0] || {}).data || {}, idf = hf.inviteIdOf(df.key || "");
      const sf = hf.inviteSeedsLoad(ME)[idf] || {};
      check("from the gate a new gift's link key is SLH-DSA-128f (64 hex), its seed kept with alg and counter",
        (df.key || "").length === 64 && sf.alg === "slhdsa128f" && sf.k === 0 && hf.inviteKeyOf(sf.seed, "slhdsa128f") === df.key,
        JSON.stringify({ len: (df.key || "").length, alg: sf.alg, k: sf.k }));
      // the newcomer's wallet finds it by the owner's address, and claims with a 128f signature over (chain, invite, claimant)
      const NEWB = null;
      const nf = harness({ ls: [["nado_pending_ref", REF]], acc: NEWB, invites: { [REF]: { [hf.giftIdOf(REF, 0, "slhdsa128f")]: sticker() } }, invite: sticker() });
      await nf.inviteFromRef();
      const pf = nf.pendingInviteLoad();
      check("...and a newcomer who came through the link picks up the 128f gift", pf && pf.alg === "slhdsa128f" && pf.seed === hf.giftSeedOf(REF, 0),
        JSON.stringify(pf));
      const key = hf.inviteKeyOf(hf.giftSeedOf(REF, 0), "slhdsa128f"), iid = hf.inviteIdOf(key);
      const sig = hf.inviteClaimSig(hf.giftSeedOf(REF, 0), iid, ME, "slhdsa128f");
      const msg = nc.hexToBytes(hf.blake2bHash(["invite-claim-v1", CHAIN, iid, ME]));
      check("...its claim signature is a 17,088-byte SLH-DSA-128f signature over (chain, invite, claimant)",
        sig.length === 2 * 17088 && nc.slh_dsa_sha2_128f.verify(nc.hexToBytes(key), msg, nc.hexToBytes(sig)));
      check("...while an older gift (no alg) keeps its ML-DSA-44 key", hf.inviteKeyOf(hf.giftSeedOf(REF, 0)).length === 2624);
    }
  }
  check("...and no second link is shown: the one link above carries the gift once it lands",
    !h.env.els.has("inviteLinkText") && h.events.some((e) => e[0] === "msg" && e[1] === "inviteMsg" && /your link/.test(e[2])));
  h.env.$("inviteAmount").value = "2"; h.env.$("inviteClaims").value = "0";     // (a sent invite clears the amount)
  await h.createInvite();
  check("a sticker for 0 people is refused before anything is sent", submits(h.events).length === 1
    && h.events.some((e) => e[0] === "msg" && /how many people/.test(e[2])));
  // the list: the id, the count, refill / withdraw; a spent sticker keeps its seed; a FINISHED gift is not listed (operator
  // 2026-12-08: "do we want to list withdrawn referrals under Your invite links?" — no)
  const list = { [id]: sticker({ sender: ME, short_id: id.slice(0, 8) }), ["e".repeat(64)]: sticker({ sender: ME, status: "withdrawn", short_id: "eeeeeeee" }),
    ["f".repeat(64)]: open({ sender: ME, status: "claimed", claimant: OTHER }), ["9".repeat(64)]: open({ sender: ME, status: "refunded" }) };
  h._setInv({ ...ref, referred: [{ address: OTHER, in_window: true, present: true, invite: id.slice(0, 8) }], self_present: true }, list, ME);
  h.renderInviteCard();
  const html = h.env.$("inviteList").innerHTML;
  check("the list shows each sticker's printed id and what is left on it", html.includes("sticker " + id.slice(0, 8) + " · gifts left: 3 / 5"), html.slice(0, 400));
  check("...with refill and withdraw — and no Copy / Print of its own: the one link above is the link (INVITE & EARN)",
    html.includes("data-invrefill") && html.includes("data-invrefund") && !html.includes("data-invprint") && !html.includes("data-invcopy"));
  check("...a withdrawn sticker, a claimed link and a taken-back one are not listed (one row, counted as one with the friend)",
    !html.includes("eeeeeeee") && (html.match(/class="mono small"/g) || []).length === 1 && h.env.$("inviteListCount").textContent === "(2)",
    h.env.$("inviteListCount").textContent);
  check("only finished gifts and no referrals: the list stays hidden", !h.inviteUiState(ref, { e: sticker({ status: "withdrawn" }), f: open({ status: "claimed" }) }).showList);
  check("a spent sticker (refillable) and an expired link (reclaimable) are still listed",
    h.inviteUiState(ref, { e: sticker({ status: "spent" }) }).showList && h.inviteUiState(ref, { f: open({ expiry: 1 }) }).showList);
  check("each referral names the sticker that brought it", html.includes("via sticker " + id.slice(0, 8)));
  check("the deal line describes the halving tree", /10 % of each friend's dividend .* 5 % of their friends'/.test(h.env.$("inviteDeal").textContent));
  // refill
  const r = harness({ prompt: "3", acc: RICH });
  r._setInv(ref, { [id]: sticker({ sender: ME, status: "spent", remaining: 0, claimed: 5 }) }, ME);
  await r.inviteRefill(id);
  const rt = submits(r.events)[0] || {};
  check("a refill is an invite_lock {id, claims} escrowing gift x claims more (no new recipient name)",
    rt.recipient === "invite_lock" && rt.amount === 21n && JSON.stringify(rt.data) === JSON.stringify({ id, claims: 3 }), JSON.stringify({ r: rt.recipient, a: String(rt.amount), d: rt.data }));
  const w = harness();
  w._setInv(ref, { [id]: sticker({ sender: ME }) }, ME);
  await w.inviteRefund(id);
  const conf = (w.events.find((e) => e[0] === "confirm") || [])[1] || {};
  check("withdrawing says what comes back: gift x what is left", (conf.rows || []).some((x) => x.v === "21 NADO"), JSON.stringify(conf.rows));
}
{
  const h = harness();
  const svg = h.inviteStickerSvg({ qr: [[1, 0], [0, 1]], logo: "<path d='M0 0'/>", link: "https://w/#i=abc", tagline: "t",
    headline: "Scan for 7 NADO", how: "h", idLabel: "Invite abcd1234" });
  check("the printed sticker carries the QR, the logo, the gift, the short link and the sticker's id",
    /<path d="M[^"]+" fill="#000" shape-rendering="crispEdges"\/>/.test(svg) && (svg.match(/h\d+v\d+h-\d+z/g) || []).length === 2 && svg.includes("<path d='M0 0'/>") && svg.includes("Scan for 7 NADO")
    && svg.includes(">https://w/<") && svg.includes(">#i=abc<") && svg.includes("Invite abcd1234") && svg.startsWith("<svg"));
  // every line fits the card: the instruction wrapped (38 characters a line), the link split at its # into two lines
  const long = h.inviteStickerSvg({ qr: [[1]], logo: "", link: "https://get.nadochain.com/wallet#i=" + "x".repeat(43), tagline: "t", headline: "h",
    how: "For one person: open it, register your device, receive the gift.", idLabel: "Invite 12345678" });
  const lines = [...long.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((x) => x[1]);
  check("the printed card wraps its lines to fit: none longer than the card holds, the link on two lines",
    lines.every((l) => l.length <= 46) && lines.includes("https://get.nadochain.com/wallet") && lines.some((l) => l.startsWith("#i=")), JSON.stringify(lines));
  check("...and escapes what it prints", !h.inviteStickerSvg({ qr: [], link: "<x>", tagline: "", headline: "", how: "", idLabel: "" }).includes("<x>"));
}
// ---- 8b. THE DESIGNS (operator 2026-12-03: "make some nice, real graphic for the referral printouts", "create several
// graphical designs and let users pick", "with real graphics", "NO LAND GRAPHICS FOR THE STICKERS"): each design draws its
// illustration in vector, inline, with the same QR, logo, gift, id and link as the plain card, and draws it the same every time
{
  const h = harness();
  const o = { qr: [[1, 0], [0, 1]], logo: "<path d='M0 0'/>", link: "https://get.nadochain.com/wallet#i=" + "x".repeat(43), tagline: "t",
    headline: "Scan for 7 NADO", how: "For one person: open it, register your device, receive the gift.", idLabel: "Invite abcd1234" };
  const art = h.STICKER_DESIGNS.filter((d) => d.art);
  check("several illustrated designs to pick from, and the plain one kept", art.length >= 4 && h.STICKER_DESIGNS.some((d) => d.id === "plain")
    && new Set(h.STICKER_DESIGNS.map((d) => d.id)).size === h.STICKER_DESIGNS.length);
  for (const d of art) {
    const svg = h.inviteStickerSvg({ ...o, design: d.id });
    const lines = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((x) => x[1]);
    check(`design ${d.id}: its illustration drawn in vector (no image fetched), the QR one crisp path, the logo, gift, id and the link on two lines`,
      svg.startsWith("<svg") && svg.includes(`data-art="${d.id}"`) && !/<image|href="http/.test(svg) && (svg.match(/<(path|circle|rect) /g) || []).length > 20
      && /<path d="M[^"]+" fill="#000" shape-rendering="crispEdges"\/>/.test(svg)
      && svg.includes("<path d='M0 0'/>") && svg.includes("Scan for 7 NADO") && svg.includes("Invite abcd1234")
      && lines.includes("https://get.nadochain.com/wallet") && lines.some((l) => l.startsWith("#i=")) && lines.every((l) => l.length <= 46), JSON.stringify(lines));
    // the card's outline is its first rect (the walks measure text against it) and its ids are its own (thumbnails share a page)
    check(`design ${d.id}: the first rect is the whole card, and every id carries the design's name`,
      /^<svg[^>]*><rect x="0" y="0" width="320"/.test(svg) && [...svg.matchAll(/ id="([^"]+)"/g)].every((x) => x[1].startsWith("ndcard-" + d.id + "-")));
    check(`design ${d.id} draws the same card every time`, svg === h.inviteStickerSvg({ ...o, design: d.id }));
  }
  check("an unknown design is the plain card", !h.inviteStickerSvg({ ...o, design: "nope" }).includes("data-art"));
  // RIGHT-TO-LEFT (operator 2026-12-04: "i hope the stickers are localized"): an Arabic line is drawn rtl with its Latin and
  // number runs isolated — the id "3f9a01c2" printed as "3 دعوةf9a01c2" before (its leading digit joined the Arabic run)
  const ar = h.inviteStickerSvg({ ...o, design: "guilloche", headline: "امسح لتحصل على 25 NADO", idLabel: "دعوة 3f9a01c2" });
  check("an Arabic line is drawn right-to-left, its id and gift isolated as left-to-right runs",
    /direction="rtl"[^>]*>دعوة \u20663f9a01c2\u2069</.test(ar) && ar.includes("\u206625\u2069 \u2066NADO\u2069") && !h.inviteStickerSvg(o).includes("\u2066"));
}

// THE ONE LINK (operator 2026-12-08: "it still shows two distinct features, share link and create a referral — very
// confusing"): with the chain not yet taking reusable gifts, no gift is offered at all — never a one-person link instead
{
  const RICH = { registered: 1, public_key: "pk", balance: "1000000" };
  const before = { active_from: 1, tip: 1000, tree: { active: false }, referred: [] };
  const h = harness({ acc: RICH });
  h._setInv(before, {}, ME);
  h.renderInviteCard();
  check("before the tree gate no gift is offered (the chain would refuse a reusable one; a one-person link is gone)",
    h.inviteUiState(before, null).canSticker === false && h.events.some((e) => e[0] === "show" && e[1] === "inviteCreate" && e[2] === false));
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

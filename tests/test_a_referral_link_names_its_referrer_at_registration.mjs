/* A referral link names its referrer at registration (doc/referrals.md "Invite & earn"; static/interface.js consumeRefParam,
 * registerData, earnLink).
 *
 * Operator 2026-12-07: "when a user clicks the link, it should go back to the node and the node knows that someone
 * clicked". The link nadochain.com/r/<n> lands in the wallet as ?ref=<referrer>; the wallet must remember it
 * and name it in the first registration's data — the ONLY thing that makes the chain record the referral (and so the
 * faucet pay both halves). Runs the wallet's real functions with the page's helpers stubbed:
 *
 *   - ?ref=<valid address> is remembered and scrubbed from the URL (the hash — a sticker's gift — kept);
 *   - a malformed ?ref is scrubbed and NOT remembered;
 *   - registerData names the remembered referrer; an invite's sender wins over it; never the wallet itself;
 *   - your link is nadochain.com/r/<your number> (operator 2026-12-08: "the length is not acceptable"), nothing more: an
 *     open gift is found by your address; before the number arrives, and for older gifts, the long forms (until the
 *     next reroll).
 *
 * Run: node tests/test_a_referral_link_names_its_referrer_at_registration.mjs
 */
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../static/interface.js", import.meta.url), "utf8");
function fn(name) {
  const a = src.indexOf("function " + name + "(");
  if (a < 0) throw new Error("no function " + name);
  let i = src.indexOf("{", a), d = 0;
  for (; i < src.length; i++) { if (src[i] === "{") d++; else if (src[i] === "}" && --d === 0) break; }
  return src.slice(a, i + 1);
}
let fails = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  [" + detail + "]")); if (!ok) fails++; };

const ME = "a".repeat(46) + "1234", R = "b".repeat(46) + "5678", INV = "c".repeat(46) + "9abc";
function page(href, opts = {}) {
  const store = {}, hist = [];
  const env = {
    LS_PENDING_REF: "nado_pending_ref", POSTS_BASE: "https://posts.nadochain.com",
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    location: new URL(href), history: { replaceState: (_s, _t, u) => hist.push(u) },
    validateAddress: (a) => /^[0-9a-f]{50}$/.test(a) && !a.startsWith("d"), ADDR_RE: /^[0-9a-f]{50}$/, pendingInviteLoad: () => opts.invite || null,
    state: { wallet: { address: ME } }, _earnInfo: opts.info || null, _earnStats: opts.stats || null, _invList: opts.list || null,
    inviteSeedsLoad: () => opts.seeds || {}, inviteSeedOk: () => true, seedToB64u: (s) => "B64(" + s + ")",
    URL, URLSearchParams,
  };
  const body = [fn("consumeRefParam"), fn("registerData"), fn("earnLink")].join("\n") + "\nreturn { consumeRefParam, registerData, earnLink };";
  const f = new Function(...Object.keys(env), body)(...Object.values(env));
  return { f, store, hist };
}

let p = page(`https://get.nadochain.com/?ref=${R}#i=SECRET`);
p.f.consumeRefParam();
check("?ref=<address> is remembered", p.store.nado_pending_ref === R, JSON.stringify(p.store));
check("...and scrubbed from the URL, the #fragment (a sticker's gift) kept", p.hist[0] === "/#i=SECRET", p.hist[0]);
check("registerData names the remembered referrer", JSON.stringify(p.f.registerData(ME)) === JSON.stringify({ referrer: R }));
check("...but never the wallet itself (consensus refuses a self-referral)", p.f.registerData(R) === "");

p = page(`https://get.nadochain.com/wallet?ref=not-an-address&x=1`);
p.f.consumeRefParam();
check("a malformed ?ref is not remembered, but is scrubbed (other parameters kept)", !("nado_pending_ref" in p.store) && p.hist[0] === "/wallet?x=1", p.hist[0]);
check("with nothing remembered and no invite, registration names nobody", p.f.registerData(ME) === "");
p = page(`https://get.nadochain.com/?ref=${"d".repeat(50)}`);
p.f.consumeRefParam();
check("a ?ref of the right shape but a bad checksum is remembered, yet never named (registerData checks the checksum)",
      p.store.nado_pending_ref === "d".repeat(50) && p.f.registerData(ME) === "");

p = page(`https://get.nadochain.com/?ref=${R}`, { invite: { sender: INV } });
p.f.consumeRefParam();
check("an invite's sender wins over a referral link", JSON.stringify(p.f.registerData(ME)) === JSON.stringify({ referrer: INV }));

const INFO = { link_base: "https://nadochain.com/r/" }, STICKER = { id1: { reusable: true, status: "open" } };
p = page("https://get.nadochain.com/", { info: INFO, stats: { code: 7 } });
check("your link is nadochain.com/r/<your number>", p.f.earnLink() === "https://nadochain.com/r/7", p.f.earnLink());
p = page("https://get.nadochain.com/", { info: INFO, stats: { code: 7 }, list: STICKER, seeds: { id1: { seed: "SEED", code: "Qm3xT9_pLk2vB7nR" } } });
check("an open gift adds NOTHING to it — the reader's wallet finds it by your address (operator: \"why are they needed?\")",
      page("https://get.nadochain.com/", { info: INFO, stats: { code: 7 }, list: STICKER, seeds: { id1: { seed: "SEED", k: 0 } } }).f.earnLink() === "https://nadochain.com/r/7");
check("an older gift's #g=<code> rides along until the next reroll", p.f.earnLink() === "https://nadochain.com/r/7#g=Qm3xT9_pLk2vB7nR", p.f.earnLink());
p = page("https://get.nadochain.com/", { info: INFO, stats: { code: 7 }, list: STICKER, seeds: { id1: { seed: "SEED" } } });
check("a gift made before codes carries its whole seed as #i= (until the next reroll)", p.f.earnLink() === "https://nadochain.com/r/7#i=B64(SEED)", p.f.earnLink());
p = page("https://get.nadochain.com/", { info: INFO, stats: { code: null } });
check("no number yet (a registration still landing): the long form, which still counts", p.f.earnLink() === "https://posts.nadochain.com/r/" + ME, p.f.earnLink());

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

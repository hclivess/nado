/*
 * An agent's proposal opens filled in on the forum and survives the sign-in (the operator, 2026-12-15: "MCP could open
 * issues on our forum actually … that would be a better idea"). nado_propose (ops/mcp_api.py) hands a person
 * https://forum.nadochain.com/#/b/proposals?title=…&body=…; the forum page (forum/static/app.js) is run here as the
 * browser runs it, with the forum's API stubbed. Pinned:
 *   - the forum has a Proposals board, and a forum seeded before it gains it on its next start (INSERT OR IGNORE);
 *   - signed out, the link shows the draft (escaped, never raw markup) and a sign-in button, and keeps the draft;
 *   - the address bar is cleaned to #/b/proposals (the draft is not left in it);
 *   - signing in remembers the page; back from the wallet at "/", the page returns to the board;
 *   - signed in, the new-thread form is filled with the draft; posting it sends exactly the draft and clears it;
 *   - a proposal's reward (the operator: "there should also be like a reward a user asks for it in NADO"): the board lists
 *     it, and the thread offers the treasury spend for it — a link that opens the wallet's Quorum form filled in for the
 *     author, never anything that moves a coin — and shows the open vote for it.
 * Run: node tests/test_an_agents_proposal_opens_filled_in_on_the_forum_and_survives_the_sign_in.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "forum", "static", "app.js"), "utf8"), srv = readFileSync(join(root, "forum", "server.py"), "utf8");
// the forum's own rules, read from forum/proposal_rules.py (pure: no node module, no database)
const RULES = JSON.parse(execFileSync("python3", ["-I", "-c", "import sys, json; sys.path.insert(0, sys.argv[1]); from forum.proposal_rules import rules; print(json.dumps({'ok': True, **rules()}))", root]));
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

ok(/PROPOSALS_BOARD = \("proposals", /.test(srv) && /INSERT OR IGNORE INTO boards\(slug,title,description,position,post_min_role\) VALUES\(\?,\?,\?,\?,\?\)",\s*PROPOSALS_BOARD\)/.test(srv)
  && srv.indexOf("INSERT OR IGNORE INTO boards") > srv.indexOf('if not con.execute("SELECT 1 FROM boards LIMIT 1")'),
  "the forum has a Proposals board, added on start to a forum seeded before it (outside the first-seed branch)");

const disk = {};
let p_refuse = false, LIST = [], THREAD = null, TREAS = { proposals: [], quorum_shares: 3, max_spend: "2817645441974" };                              // the server refuses the next post, naming its problems                                   // localStorage, kept across "page loads" like the browser's
function load(hash, me) {
  const els = {}, posted = [];
  const el = (id) => (els[id] = els[id] || { id, innerHTML: "", textContent: "", value: "", disabled: false, onclick: null, querySelectorAll: () => [], querySelector: () => null, addEventListener: () => {}, style: {} });
  const loc = { hash, pathname: "/", search: "", origin: "https://forum.nadochain.com", href: "https://forum.nadochain.com/" + hash };
  const ctx = {
    document: { documentElement: {}, querySelectorAll: () => [], getElementById: (id) => {
      if (["app", "who"].includes(id)) return el(id);
      const html = els.app ? els.app.innerHTML + (els.who ? els.who.innerHTML : "") : "";
      if (!new RegExp(`id="${id}"`).test(html)) return null;
      const e = el(id);                            // an input's value is the one the markup set
      const m = html.match(new RegExp(`id="${id}"[^>]*value="([^"]*)"`)) || html.match(new RegExp(`id="${id}"[^>]*>([^<]*)</textarea>`));
      if (m && !e._set) { e.value = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&"); e._set = 1; }
      return e;
    } },
    location: loc, URLSearchParams, Date, JSON, String, Math, Promise, setTimeout, console,
    navigator: { languages: ["en"] },
    history: { replaceState: (_s, _t, url) => { loc.hash = url.slice(url.indexOf("#")) || ""; } },
    localStorage: { getItem: (k) => (k in disk ? disk[k] : null), setItem: (k, v) => { disk[k] = String(v); }, removeItem: (k) => { delete disk[k]; } },
    window: { addEventListener: () => {}, scrollTo: () => {} },
    fetch: async (url, o) => ({ json: async () => {
      if (url === "/api/me") return { user: me };
      if (url.startsWith("/api/threads")) return { ok: true, board: { slug: "proposals", title: "Improvement proposals", post_min_role: "user" }, threads: LIST, authors: {} };
      if (url.startsWith("/api/thread?id=")) return THREAD;
      if (url === "/api/treasury") return TREAS;
      if (url === "/api/proposal_rules") return RULES;
      if (url === "/api/thread" && o && o.method === "POST") {
        posted.push(JSON.parse(o.body));
        return p_refuse ? { ok: false, error: "a b", problems: ["Add a section \"**Motivation**\"", "x <b>y</b>"] } : { ok: true, thread_id: 41 };
      }
      return { ok: true };
    } }),
  };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  return { ctx, els, posted, loc, tick: () => new Promise((r) => setTimeout(r, 20)) };
}

const title = 'Dark mode for "Land"', body = "**Summary**\nNights <script>x</script> & days.";
const link = "#/b/proposals?" + new URLSearchParams({ title, body }).toString().replace(/\+/g, "%20");

// 1. signed out: the draft is shown, kept, and the address is clean
let p = load(link, null); await p.tick();
ok(p.loc.hash === "#/b/proposals", `the address bar is cleaned to the board (${p.loc.hash})`);
ok(p.els.app.innerHTML.includes("Dark mode for &quot;Land&quot;") && p.els.app.innerHTML.includes("&lt;script&gt;") && !p.els.app.innerHTML.includes("<script>"),
  "signed out, the draft is shown, escaped — never as raw markup");
ok(/id="draftLogin"/.test(p.els.app.innerHTML) && /kept in this browser/.test(p.els.app.innerHTML), "...with a sign-in button, and says the draft is kept");
const kept = JSON.parse(disk.forumDraft || "{}");
ok(kept.board === "proposals" && kept.title === title && kept.body === body, "the draft is kept in the browser, exactly");

// 2. sign in: the page is remembered; the wallet sends the person back to "/"
p.ctx.document.getElementById("draftLogin").onclick();
ok(p.loc.href === "/api/sso_start" && JSON.parse(disk.forumReturn).hash === "#/b/proposals", "signing in remembers the board it started from");
p = load("", { address: "ndoabc", can_post: true, role: "user" }); await p.tick();
ok(p.loc.hash === "#/b/proposals" && !("forumReturn" in disk), "back from the wallet at \"/\", the page returns to the board");

// 3. signed in: the form is filled; posting sends the draft and clears it
ok(p.ctx.document.getElementById("ntTitle").value === title && p.ctx.document.getElementById("ntBody").value === body,
  "signed in, the new-thread form holds the draft, exactly");
ok(/Your draft is filled in below/.test(p.els.app.innerHTML), "...and says so");
await p.ctx.document.getElementById("ntPost").onclick(); await p.tick();
ok(p.posted.length === 1 && p.posted[0].board === "proposals" && p.posted[0].title === title && p.posted[0].body === body, "posting sends exactly the draft to the Proposals board");
ok(!("forumDraft" in disk) && p.loc.hash === "#/t/41", "the posted draft is cleared, and the page opens the new thread");

// 3b. it reads as it will once posted: the forum keeps a post's line breaks, and the draft's preview keeps them too
const css = readFileSync(join(root, "forum", "static", "style.css"), "utf8"), mcp = readFileSync(join(root, "ops", "mcp_api.py"), "utf8");
ok(/\.draft \.body\s*\{\s*white-space:\s*pre-wrap/.test(css) && /class="card draft"/.test(src), "the draft's preview keeps its line breaks, as a posted thread does");
ok(!/_Drafted/.test(mcp) && /Drafted with the NADO MCP \(nado_propose\)\."/.test(mcp), "the MCP's draft uses only what the forum renders (no _italics_ showing underscores)");

// 4. an ordinary visit to a board stays an empty form
p = load("#/b/proposals", { address: "ndoabc", can_post: true, role: "user" }); await p.tick();
ok(p.ctx.document.getElementById("ntTitle").value === "" && !/Your draft/.test(p.els.app.innerHTML), "with no draft, the title is empty");
ok(p.ctx.document.getElementById("ntBody").value === RULES.skeleton, "...and the body starts from the proposal skeleton: every heading, the areas, what each holds");
ok(/A proposal needs a title of 10 to 120 characters.*<b>Area<\/b>: .*<b>Reward<\/b>: the NADO you ask from the treasury.*<b>Summary<\/b>: at least 20 characters.*<b>Motivation<\/b>: at least 60 characters.*<b>Proposal<\/b>: at least 100 characters/.test(p.els.app.innerHTML),
  "the board says what a proposal needs, from the forum's own rules — its Reward line too");
p_refuse = true; p.ctx.document.getElementById("ntTitle").value = "x";
await p.ctx.document.getElementById("ntPost").onclick(); await p.tick();
ok(p.els.ntErr && p.els.ntErr.innerHTML === 'Add a section &quot;**Motivation**&quot;<br>x &lt;b&gt;y&lt;/b&gt;', "a refused proposal lists each problem on its own line, escaped");
p_refuse = false;

// 5. other boards are as they were: no rules, no skeleton
p = load("#/b/general", { address: "ndoabc", can_post: true, role: "user" }); await p.tick();
ok(p.ctx.document.getElementById("ntBody").value === "" && !/A proposal needs/.test(p.els.app.innerHTML), "other boards start empty, with no proposal rules");

// 6. the reward a proposal asks
LIST = [{ id: 7, title: "Dark mode for Land", author: "ndoauthor", replies: 0, reward: "5000000000000" },
        { id: 8, title: "Free idea for Land", author: "ndoauthor", replies: 0, reward: "0" }];
p = load("#/b/proposals", null); await p.tick();
ok(/<span class="pill reward">asks 500 NADO<\/span>/.test(p.els.app.innerHTML) && (p.els.app.innerHTML.match(/pill reward/g) || []).length === 1,
  "the board lists the reward a proposal asks, and nothing for one that asks none");
const memo = "forum proposal: https://forum.nadochain.com/#/t/7";
THREAD = { ok: true, board: { slug: "proposals", title: "Improvement proposals" }, authors: { ndoauthor: { alias: "ann" } },
  thread: { id: 7, title: "Dark mode for Land", author: "ndoauthor", reward: "2500000000" }, posts: [] };
p = load("#/t/7", null); await p.tick();
const card = p.els.app.innerHTML;
const href = (card.match(/id="rewardPropose"[^>]*href="([^"]+)"/) || [])[1] || "";
const q = new URLSearchParams(href.replace(/&amp;/g, "&").split("#treasury?")[1] || "");
ok(/asks <b>0\.25 NADO<\/b> from the treasury, paid to @ann if the bonded stakers approve/.test(card), "the thread says what is asked, exactly (BigInt, 0.25 NADO), of whom, and who decides");
ok(href.startsWith("https://get.nadochain.com/quorum#treasury?") && q.get("to") === "ndoauthor" && q.get("amount") === "0.25" && q.get("memo") === memo,
  `...and links the wallet's Quorum form filled in: to the author, the amount, a memo naming the thread (${href})`);
ok(/No treasury vote for it yet/.test(p.els.rewardTally && p.els.rewardTally.textContent), "with no open vote it says so");
TREAS = { ...TREAS, proposals: [{ recipient: "ndoauthor", amount: "2500000000", memo, approving_shares: 1, voters: 1, status: "open" },
                                 { recipient: "ndoother", amount: "2500000000", memo, approving_shares: 9, voters: 9, status: "open" }] };
p = load("#/t/7", null); await p.tick();
ok(/Treasury vote: 1 of the 3 shares needed · Voters: 1 · open/.test(p.els.rewardTally.textContent) && !/9 of/.test(p.els.rewardTally.textContent),
  "an open treasury vote for exactly this spend is found and its tally shown; one to someone else is not");
THREAD.thread.reward = "9000000000000"; TREAS.proposals = [];
p = load("#/t/7", null); await p.tick();
ok(/at most 281\.7645441974 NADO in one proposal/.test(p.els.rewardTally.textContent), "a reward over one proposal's cap says it needs to be split");
THREAD.thread.reward = "0";
p = load("#/t/7", null); await p.tick();
ok(/asks no reward/.test(p.els.app.innerHTML) && !/rewardPropose/.test(p.els.app.innerHTML), "a proposal asking 0 says so and offers no payout");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

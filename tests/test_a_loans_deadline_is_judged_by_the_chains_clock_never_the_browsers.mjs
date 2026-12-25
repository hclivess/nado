/* A contract deadline is chain TIME; a page judges it by the chain's clock and tells a person real time.
 *
 * TIME counts blocks at an assumed cadence and was 82 h AHEAD of real time on 2026-12-25. static/lend.js compared the
 * deadline with Date.now(): a borrower would have read "3 days left" on a loan anybody could already close, and lost the
 * collateral. The SDK's chainNow() fell back to the browser's clock too, until its first read.
 *
 * Run: node tests/test_a_loans_deadline_is_judged_by_the_chains_clock_never_the_browsers.mjs
 */
import { P } from "./protocol_hook.mjs";
import { readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL("../static/" + f, import.meta.url), "utf8");
const { NadoDapp } = await import("../static/nadodapp.js");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  " + d)); if (!ok) fails++; };

const H = 3600, DAY = 24 * H;
const wall = P.GENESIS_TIMESTAMP + 1000 * H;                       // 1000 real hours after genesis...
const dapp = Object.create(NadoDapp.prototype);
dapp._nowMs = () => wall * 1000; dapp.now = null;
check("before the first read there is no chain time, not the browser's", dapp.chainNow() === null, String(dapp.chainNow()));
check("and a length of time converts one to one", dapp.realSecs(100) === 100 && dapp.chainSecs(100) === 100);
dapp.now = P.GENESIS_TIMESTAMP + 1060 * H;                         // ...TIME has counted 1060
dapp.cursor = 1060 * H / 6.5;                                      // at 6.5 s of TIME a block
check("6 % fast: 7 real days are stored as 7.42 TIME days", dapp.chainSecs(7 * DAY) === Math.round(7.42 * DAY), dapp.chainSecs(7 * DAY) / DAY);
check("and read back as 7", Math.abs(dapp.realSecs(dapp.chainSecs(7 * DAY)) - 7 * DAY) < 2);
const off = Object.create(dapp); off._nowMs = () => 0;
check("a browser clock that is years off is ignored", off.realSecs(100) === 100 && off.chainSecs(100) === 100);

// the page's own loan reader, lifted from its source, against a browser clock that is 60 h behind TIME
const src = read("lend.js"), i = src.indexOf("function loanFrom("), body = src.slice(i, src.indexOf("\n}\n", i) + 2);
const loanFrom = new Function("dapp", "_m", "ST_TAKEN", body + "; return loanFrom;")(dapp, (s, k) => s[k] || {}, 2);
const loan = (due) => loanFrom({ ln: { 5: 1 }, st: { 5: 2 }, dl: { 5: due } }, 5);
let l = loan(dapp.now - 10);
check("a loan ten seconds past its deadline is overdue, though the browser's clock is 60 h short of it", l.expired && l.secsLeft === 0, JSON.stringify(l));
l = loan(dapp.now + Math.round(10.6 * H));
check("10.6 h of TIME left is 10 real hours", !l.expired && Math.abs(l.secsLeft - 10 * H) < 2, String(l.secsLeft / H));
l = loan(dapp.now);
check("at the deadline itself it is overdue, as in the contract", l.expired);
const t = dapp.now; dapp.now = null; l = loan(t - 10); dapp.now = t;
check("with no chain time read yet it claims nothing", !l.expired && l.secsLeft === null);
// fmtWhen takes SECONDS: milliseconds would print a due date tens of thousands of years away
const { fmtWhen } = await import("../static/nadodapp.js");
const due = src.match(/fmtWhen\((Date\.now\(\)[^\n]*?chainNow\(\)\))\)/);
check("the due date a borrower reads is the real one", due && Math.abs(new Function("dapp", "l", "Date", "return " + due[1])(
  dapp, { due: dapp.now + dapp.chainSecs(7 * DAY) }, { now: () => wall * 1000 }) - wall - 7 * DAY) < 2
  && fmtWhen(wall + 7 * DAY).length > 0, due && due[1]);
check("the lend page reads the chain's clock on every poll", /async function refresh\(\) \{[\s\S]{0,300}dapp\.refresh\(\)/.test(src));
check("an offer stores its length in TIME", src.includes("dapp.chainSecs(days * DAY)"));
check("the bet board counts down in real time", read("bet.js").includes("fmtLeft(dapp.realSecs(mk.lock - mk.cur))"));
// After a push the new SDK is served for up to ~90 s beside the old process's /protocol.js. A named import of an export
// that is not there yet is a SyntaxError, and every app page is blank until the restart.
const sdk = read("nadodapp.js"), named = [...sdk.matchAll(/import \{([^}]*)\} from "\/protocol\.js"/g)].map((m) => m[1]).join();
check("the SDK still loads beside a node that does not export the genesis time yet", named.includes("CHAIN_ID") && !named.includes("GENESIS_TIMESTAMP"));
console.log(fails ? `\nFAILED: ${fails}` : "\nall checks passed");
process.exit(fails ? 1 : 0);

// A REGISTRATION ALREADY ON ITS WAY IS WAITED FOR, NEVER CALLED EXPIRED OR REJECTED (#261, sign-up reports 2026-12-23/24).
// The app's hand-back lands at the block its statement names, up to POSW_TARGET_MARGIN ahead. The wallet armed no wait for it,
// answered a second Allow with a red rejection, and timed a waiting one by its own nearer block. On the wallet's own code:
//   1. a join through the app arms the wait for the app's block; a move of a present identity arms none;
//   2. a second Allow is an answer, not an error, and waits as long as the first one may take;
//   3. any other refusal is still an error, reported.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "static", "interface.js"), "utf8");
const fn = (head) => { const a = src.indexOf(head), b = src.indexOf("\n}\n", a); if (a < 0) throw new Error("not found: " + head); return src.slice(a, b + 3); };
const line = (head) => { const a = src.indexOf(head); if (a < 0) throw new Error("not found: " + head); return src.slice(a, src.indexOf("\n", a) + 1); };
let fails = 0;
const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail))); };

async function allow({ fresh, answer }) {
  const seen = { logs: [], reports: [] };
  const state = { latest: 990, wallet: {}, renewOffer: { fresh }, regSubmitted: null };
  const run = new Function("state", "seen", "POSW_TARGET_MARGIN", "getLatestBlock", "nowSeconds", "buildRegisterTx", "submitTransaction", "reportSignup", "log", "i18",
    line("const REG_PENDING_RE") + line("function pendingLandsBy(") + fn("async function renewPhoneBind(") + "return renewPhoneBind;")(
    state, seen, 90, async () => ({ block_number: 1000 }), () => 0, async () => ({ txid: "t1" }),
    async () => ({ data: answer ? { result: false, message: answer } : { result: true } }),
    (s, m) => seen.reports.push(s + ": " + m), (k, m) => seen.logs.push(k), (k, d) => d);
  return { ok: await run({ mb: 1080, att: "a", cdj: "c", rp: "r" }), state, seen };
}
const PENDING = "registration already pending — the earlier attempt is still waiting to land";
let r = await allow({ fresh: true });
check("a join waits for the block the app's statement names", r.ok && r.state.regSubmitted?.targetBlock === 1080 && r.state.regSubmitted.txid === "t1", r.state);
r = await allow({ fresh: false });
check("an identity that moves to the app waits for nothing", r.ok && r.state.regSubmitted === null, r.state);
r = await allow({ fresh: true, answer: PENDING });
check("a second Allow is an answer, not an error", r.ok && !r.seen.logs.includes("err") && r.seen.reports.length === 0, r.seen);
check("... and waits as long as the waiting one may take", r.state.regSubmitted?.targetBlock === 1090, r.state);
r = await allow({ fresh: true, answer: "register: this phone's bootloader is unlocked" });
check("another refusal is still an error, reported", !r.ok && r.seen.logs.includes("err") && r.seen.reports.length === 1 && r.state.regSubmitted === null, r.seen);
console.log(fails ? `${fails} failed` : "ALL PASS");
process.exit(fails ? 1 : 0);

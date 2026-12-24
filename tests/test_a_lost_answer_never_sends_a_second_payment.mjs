/*
 * A lost answer never sends a second payment. When the relay's reply to a submit is lost (dropped connection, a proxy's
 * error page) the node may hold the transaction already, so the wallet repeats the SAME signed bytes; it signs a new
 * transaction only when the node itself refused the signature, and only if no earlier answer was lost.
 * Until 2026-12-24 every repeat built a fresh transaction with a fresh nonce: each one the node had taken was paid.
 * Run: node tests/test_a_lost_answer_never_sends_a_second_payment.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (name) => { const i = js.indexOf(`async function ${name}(`); return i < 0 ? "" : js.slice(i, js.indexOf("\n}\n", i) + 2); };

/** One relay: `answers` = what the caller gets per attempt; "lost" = taken, but the answer never arrives. */
async function run(answers, { mined = false } = {}) {
  const taken = new Set(), sent = []; let built = 0, n = 0;
  const submitTransaction = async (tx) => {
    sent.push(tx.txid);
    const a = answers[Math.min(n++, answers.length - 1)];
    if (a === "lost") { taken.add(tx.txid); throw new TypeError("Failed to fetch"); }
    if (a === "page") { taken.add(tx.txid); return { ok: false, status: 502, unsure: true, data: { result: false, message: "The relay is unreachable right now (HTTP 502)." } }; }
    if (a === "ok") { taken.add(tx.txid); return { ok: true, data: { result: true, message: "Already present" } }; }
    return { ok: false, status: 403, data: { result: false, message: a } };
  };
  const make = new Function("submitTransaction", "setTimeout", "fetch", "relayBase", "i18",
    cut("submitSame") + "\n" + cut("submitResilient") + "\nreturn submitResilient;");
  const go = make(submitTransaction, (f) => { f(); }, async () => ({ ok: mined }), () => "", (k, d) => d);
  const { res } = await go(async () => ({ txid: "tx" + (++built) }));
  return { taken: taken.size, built, sent, done: !!(res && res.data && res.data.result), msg: res && res.data && res.data.message };
}
let r = await run(["lost", "ok"]);
ok(r.taken === 1 && r.done, `a dropped answer, then a yes: one payment (${r.taken})`);
r = await run(["page", "page", "ok"]);
ok(r.taken === 1 && r.done, `a proxy's error page twice, then a yes: one payment (${r.taken})`);
r = await run(["lost"]);
ok(r.taken === 1 && !r.done && /may still arrive/.test(r.msg), "no answer at all: one payment, and the wallet says it may still arrive");
r = await run(["lost"], { mined: true });
ok(r.taken === 1 && r.done, "no answer, but the chain has it: a success");
r = await run(["lost", "Already mined"]);
ok(r.taken === 1 && r.done, "\"Already mined\" for the same transaction is a success");
r = await run(["lost", "Invalid signature"]);
ok(r.built === 1, "a signature refusal after a lost answer signs nothing new: another relay may hold the first");
r = await run(["Invalid signature", "ok"]);
ok(r.built === 2 && r.taken === 1 && r.done, "the node's own signature refusal is signed again, once");
r = await run(["Insufficient balance"]);
ok(r.built === 1 && r.sent.length === 1 && !r.done, "a definite refusal is returned at once");

// the wallet's own buttons that move coins ask with the same bytes too: a failed press is what makes a person press again
ok(/catch \{ unsure = true; data = \{ result: false/.test(js), "a reply that is not the node's JSON is marked as no answer");
ok(/await submitSame\(tx, 4\)/.test(cut("submitAndReport")), "Send repeats the same transaction");
for (const [unsure, want] of [[true, "No answer"], [false, "Transfer rejected: No answer"]]) {   // an unknown outcome is never called a refusal
  const said = [];
  await new Function("submitSame", "setMsg", "log", "refreshDashboard", cut("submitAndReport") + "\nreturn submitAndReport;")(
    async () => ({ unsure, data: { result: false, message: "No answer" } }), (id, t) => said.push(t), (k, t) => said.push(t), async () => {})({ txid: "t" }, "Transfer", "sendMsg");
  ok(said.length === 2 && said.every((t) => t === want), `${unsure ? "no answer" : "a refusal"} reads "${want}"`);
}
for (const at of ['"htlc_lock", amtRaw', '"shield", rawAmount', '"bond", toBond']) {
  const i = js.indexOf(at);
  ok(i > 0 && /await submitSame\(tx, 4\)/.test(js.slice(i, i + 400)), `the button that builds ${at} repeats the same transaction`);
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

// A browser freezes a background tab with a /wallet_view request open and wakes it minutes later. The old answer must not
// pass as a fresh tip, and a "Target block too low" refusal must make the next attempt ask the relay (reports 2027-01-01).
import fs from "node:fs";
import assert from "node:assert";
const src = fs.readFileSync(new URL("../static/interface.js", import.meta.url), "utf8");
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert(a >= 0 && b > a, from); return src.slice(a, b); };
const code = cut("const VIEW_FRESH_MS", "/* AN OPEN WALLET FOLLOWS") + cut("function viewFresh(", "async function getAccount(")
  + cut("async function submitTransaction(", "async function _submitTransactionRaw(");

function wallet() {
  const w = { now: 1e12, tip: 1000, sleep: 0, asked: [], answer: { result: true } };
  const rpcJSON = async (path) => {
    w.asked.push(path.split("?")[0]);
    const latest = { block_number: w.tip };
    w.now += w.sleep; w.tip += Math.round(w.sleep / 6000); w.sleep = 0;      // asleep while the answer waits
    return { ok: true, status: 200, data: path.startsWith("/wallet_view") ? { latest } : latest };
  };
  const api = new Function("rpcJSON", "Date", "msgCursor", "isTransient", "_submitTransactionRaw", "outboxAdd",
    code + "\nreturn { fetchWalletView, getLatestBlock, submitTransaction };")(
    rpcJSON, { now: () => w.now }, () => 0, () => false, async () => ({ data: w.answer }), () => {});
  return Object.assign(w, api);
}

let w = wallet();
await w.fetchWalletView("a");
assert.equal((await w.getLatestBlock()).block_number, 1000);
assert.deepEqual(w.asked, ["/wallet_view"], "a fresh view answers without a second request");

w = wallet(); w.sleep = 12000;                                                // a slow link, not a sleep
await w.fetchWalletView("a"); await w.getLatestBlock();
assert.deepEqual(w.asked, ["/wallet_view"], "a slow link still pays one round trip");

w = wallet(); w.sleep = 7 * 60000;
await w.fetchWalletView("a");
assert.equal((await w.getLatestBlock()).block_number, w.tip, "after a sleep the tip is asked for again");

w = wallet();
await w.fetchWalletView("a"); w.tip += 70;
w.answer = { result: false, message: "Target block too low" };
await w.submitTransaction({});
assert.equal((await w.getLatestBlock()).block_number, w.tip, "the attempt after 'too low' uses the relay's tip");
console.log("PASS a tab that slept asks for the tip again");

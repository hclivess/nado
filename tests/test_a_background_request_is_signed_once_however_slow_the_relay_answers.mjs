// A BACKGROUND REQUEST IS SIGNED ONCE, HOWEVER SLOW THE RELAY ANSWERS (code review 2026-12-24). The SDK gave the hidden wallet
// 9 seconds and then opened the same request in the visible wallet, while the hidden one was still submitting it: with
// auto-sign on, both were signed and a stake was paid twice. On the SDK's own code, with a hand-moved clock:
//   1. a wallet that said it is signing is waited for, and its late answer is taken;
//   2. if it never answers, nothing is asked a second time;
//   3. a wallet that never started is removed first, and only then the visible one is opened;
//   4. the wallet says so before it builds anything, on every path that signs in the background.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sdk = readFileSync(join(root, "static", "nadodapp.js"), "utf8"), wallet = readFileSync(join(root, "static", "interface.js"), "utf8");
let fails = 0;
const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail ?? null))); };
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error("not found: " + a); return s.slice(i, j); };

function page() {
  const seen = { redirects: 0, frameUp: true, atRedirect: null, answers: [], notes: 0 };
  let now = 0, id = 0, onMsg = null; const timers = new Map();
  const env = {
    WALLET: "https://w.example", base: () => "https://g.example", _t: (k, d) => d, notify: () => { seen.notes++; },
    setTimeout: (f, ms) => { timers.set(++id, { f, at: now + ms }); return id; }, clearTimeout: (i) => timers.delete(i),
    window: { addEventListener: (t, f) => { onMsg = f; } },
    document: { createElement: () => ({ style: {}, setAttribute() {}, remove() { seen.frameUp = false; }, contentWindow: { postMessage() {} } }), body: { appendChild() {} } },
  };
  const C = new Function(...Object.keys(env), "return class {" + cut(sdk, "  _ensureBgSvc() {", "  _bgSyncBusy() {") + cut(sdk, "  _bgPump() {", "  _go(obj, pend, bg, isValue) {") + "}")(...Object.values(env));
  const s = new C();
  Object.assign(s, { app: "t", refresh() {}, _bgBusy() {}, _bgSyncBusy() {}, _payloadOf: () => "p", _applyReturn: (p, ok) => seen.answers.push(ok),
    _goRedirect() { seen.redirects++; seen.atRedirect = seen.frameUp; } });
  const say = (d) => onMsg({ origin: "https://w.example", data: d });
  const pass = (ms) => { now += ms; for (const [i, t] of [...timers]) if (t.at <= now && timers.delete(i)) t.f(); };
  s._goBackground({ blob: 1 }, {}, true); say({ nadoBgReady: 1 });
  return { seen, say, pass };
}
let p = page();
p.say({ nadoExecSigning: 1 }); p.pass(30000);
check("a wallet that is signing is waited for past the first 9 seconds", p.seen.redirects === 0, p.seen);
p.say({ nadoExecSign: 1, ok: "1", txid: "t" });
check("... and its late answer is taken", p.seen.answers.length === 1 && p.seen.answers[0] === true, p.seen);
p = page();
p.say({ nadoExecSigning: 1 }); p.pass(30000); p.pass(200000); p.pass(200000);
check("one that never answers is not asked a second time", p.seen.redirects === 0 && p.seen.notes === 1, p.seen);
p = page();
p.pass(9500);
check("a wallet that never started hands over to the visible one", p.seen.redirects === 1, p.seen);
check("... and is removed before it could still start", p.seen.atRedirect === false, p.seen);

const resume = cut(wallet, "async function resumePendingExecSign() {", "\nfunction wireAutosignToggle() {");
for (const [name, head, work] of [["a contract call", "const submitBlob = async () => {", "submitResilient("], ["a swap claim", "if (call.htlc_claim) {", "submitResilient("],
  ["a cash-out claim", "if (call.bridge_claim) {", "claimCashOuts("]]) {
  const body = resume.slice(resume.indexOf(head)), s = body.indexOf("signing();"), w = body.indexOf(work);
  check(`the wallet says it signs before ${name} is built`, resume.includes(head) && s > 0 && s < w, { s, w });
}
console.log(fails ? `${fails} failed` : "ALL PASS");
process.exit(fails ? 1 : 0);

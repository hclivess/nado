/* Switching accounts never lends one account's chip binding to another, a registration already on its way is not an
 * error, and the account in use survives a refresh (static/interface.js).
 *
 * 2026-12-18, a tester's successful first chip enrolment, reported afterwards as confusing:
 *   - "Switching between accounts initially resulted in registration errors" and the log showed "Missing device
 *     attestation" a few seconds before "Registered — collecting in progress": state.devbind (the "bound for life"
 *     answer) was kept across switchAccount, so the next account sent a register with no statement and the relay
 *     refused it as an unbound one;
 *   - "another was rejected because registration was already pending": the relay's one-register-per-sender answer was
 *     logged as a rejection though it means an earlier attempt for the same account is on its way;
 *   - "Refreshing the page automatically switched back" to Main, mid-way through registering another account.
 * Pinned on the wallet's own functions:
 *   1. bindIsPermanent never trusts a binding read for another address, and trusts this address's own;
 *   2. switchAccount clears the binding and remembers the account; hdSync restores it on a reload, per wallet, and
 *      ignores an index the wallet no longer has;
 *   3. "registration already pending" is answered as an accepted registration (true, an info line, the wait armed).
 * Run: node tests/test_switching_accounts_never_lends_one_accounts_chip_binding_to_another.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };
function fn(name) {
  const a = js.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (a < 0) throw new Error("no function " + name);
  let i = js.indexOf("{", js.indexOf(")", a)), d = 0;
  for (; i < js.length; i++) { if (js[i] === "{") d++; else if (js[i] === "}" && --d === 0) break; }
  return js.slice(a + 1, i + 1);
}

// ---- 1. bindIsPermanent: the kept answer is one address's ----------------------------------------------------------
{
  const perm = { mode: "perm", live: true, cls: "tpm" };
  const mk = new Function("state", "getAccount", fn("bindIsPermanent") + "\nreturn bindIsPermanent;");
  // the read fails (relay blip): the kept answer belongs to the PREVIOUS account
  let state = { wallet: { address: "B" }, devbind: perm, devbindFor: "A" };
  check("a binding kept from account A does not make account B 'bound for life'",
    (await mk(state, async () => { throw new Error("down"); })()) === false);
  state = { wallet: { address: "B" }, devbind: perm, devbindFor: undefined };
  check("a binding of unknown owner does not count either",
    (await mk(state, async () => ({ address: "B" }))()) === false, "a read without the field must not adopt the old answer");
  state = { wallet: { address: "B" }, devbind: null, devbindFor: null };
  check("B's own read that says perm/live counts",
    (await mk(state, async () => ({ address: "B", devbind: perm }))()) === true && state.devbindFor === "B");
  check("and a later failed read keeps B's own answer",
    (await mk(state, async () => { throw new Error("down"); })()) === true);
}

// ---- 2. switchAccount clears and remembers; hdSync restores ---------------------------------------------------------
{
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const lsHd = js.match(/const LS_HD_ACTIVE = [^\n]+/);
  check("the saved account has its own storage key", !!lsHd);
  const body = (lsHd ? lsHd[0] : "") + "\n" + fn("hdActiveSaved") + "\n" + fn("hdActiveSave") + "\n" + fn("hdSync") + "\n" + fn("switchAccount") +
    "\nreturn { hdSync, switchAccount, hdActiveSaved };";
  const make = new Function("state", "localStorage", "hdCount", "accountKeypair", "masterSeedOf", "pauseMining", "showWalletUI",
    "refreshDashboard", "startMining", "startPollLoop", "LS_MINING", body);
  const kpOf = (m, i) => ({ privateKey: m + ":" + i, address: i === 0 ? m.toUpperCase() : m.toUpperCase() + "#" + i });
  const boot = (master, count) => {
    const state = { wallet: { privateKey: master, address: master.toUpperCase() }, masterSeed: null, mining: false, pollTimer: 1 };
    const f = make(state, localStorage, () => count, kpOf, () => state.masterSeed || state.wallet.privateKey, () => {},
      () => f.hdSync(), async () => {}, () => {}, () => {}, "mine");
    f.hdSync();
    return { state, f };
  };
  let { state, f } = boot("m1", 3);
  check("a first load opens Main", state.activeIdx === 0 && state.wallet.address === "M1");
  state.devbind = { mode: "perm", live: true }; state.devbindFor = "M1";
  f.switchAccount(2);
  check("switching clears the old account's binding", state.devbind === null && state.devbindFor === null, JSON.stringify([state.devbind, state.devbindFor]));
  check("switching opens the chosen account", state.activeIdx === 2 && state.wallet.address === "M1#2");
  ({ state, f } = boot("m1", 3));
  check("a refresh reopens the account in use, not Main", state.activeIdx === 2 && state.wallet.address === "M1#2",
    JSON.stringify([state.activeIdx, state.wallet.address]));
  check("the master seed is still the master's after the restore (one phrase restores every account)", state.masterSeed === "m1");
  ({ state } = boot("m2", 3));
  check("another wallet in the same browser starts on its own Main", state.activeIdx === 0 && state.wallet.address === "M2");
  ({ state } = boot("m1", 1));
  check("an index the wallet no longer has falls back to Main", state.activeIdx === 0 && state.wallet.address === "M1");
  ({ state, f } = boot("m1", 3));
  f.switchAccount(0);
  ({ state } = boot("m1", 3));
  check("switching back to Main is remembered too", state.activeIdx === 0 && state.wallet.address === "M1");
}

// ---- 3. "registration already pending" is a registration on its way --------------------------------------------------
{
  const sub = fn("submitRegisterTx");
  const at = sub.indexOf("REG_PENDING_RE.test");
  check("the relay's already-pending answer has its own branch", at > 0);
  const branch = sub.slice(at, sub.indexOf("\n    }\n", at));
  check("it returns true (the wait continues), never false", /return true;/.test(branch));
  check("it is an info line, never an error", /log\("info"/.test(branch) && !/log\("err"/.test(branch));
  check("it arms the wait for the block like an accepted one", /state\.regSubmitted = \{ targetBlock/.test(branch));
  check("... for the block the waiting one can land at, not this attempt's own", branch.indexOf("targetBlock = pendingLandsBy();") > 0
    && branch.indexOf("targetBlock = pendingLandsBy();") < branch.indexOf("state.regSubmitted"));
  check("it comes before the generic failure return", at < sub.lastIndexOf("return false;"));
}

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

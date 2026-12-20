// The lease line says a renewer renews with the wallet closed — and says "only while open" only when nothing else can.
//
// 2026-12-20, the operator, on a TPM-chip identity: "Bound for life to a TPM chip — renews without a prompt ...
// Renews only while this wallet is open and unlocked. — is this still true? the renewal key doesnt need open wallet".
// It was not: the line was written once at boot (initNetTag) and never looked at the account, so an identity the NADO
// app renews by itself (a renew-only key, doc/renewal.md) was told to keep the wallet open. This runs the REAL
// functions from static/interface.js:
//   1. a for-life binding (ek / ledger / trezor) with an installed renewer: the line names the app, not the wallet;
//   2. a phone (android-key) with a renewer (the NADO phone app): the same;
//   3. no renewer, or a Windows Hello lease (a renewer cannot answer Hello), or a lapsed for-life row: "only while open";
//   4. a renewer still PENDING is not counted until its change matures; once matured it is;
//   5. a key in the sign policy is not a renewer (renew-only keys only);
//   6. the ⓘ tooltip follows the line and does not grow on every refresh;
//   7. refreshLeasePanel writes the line from the account, and boot no longer writes the fixed sentence.
// Run: node tests/test_the_lease_line_says_a_renewer_renews_with_the_wallet_closed.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(ROOT, "static", "interface.js"), "utf8");
let fails = 0;
const check = (name, ok, detail = "") => {
  console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + JSON.stringify(detail)));
  if (!ok) fails++;
};
function grab(name) {
  const at = src.indexOf("function " + name + "(");
  if (at < 0) throw new Error("no function " + name);
  let i = src.indexOf("{", at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error("unbalanced " + name);
}

const els = { leaseWarn: { textContent: "" } };
const hint = { title: "PRESENCE LEASE base" };
const state = { latest: 1000 };
const W = new Function("$", "document", "i18", "state",
  "let _leaseHintBase = null;\n" +
  ["policyKeys", "authEffective", "authRenewOnly", "authRenewers", "renewedByRenewer", "leaseWarnLine"].map(grab).join("\n") +
  "\nreturn { renewedByRenewer, leaseWarnLine };")(
  (id) => els[id] || null, { querySelector: () => hint }, (key) => key, state);

const RK = ["slhdsa128f", "ab"], HOT = "cd";
const withRenewer = { v: 1, keys: [HOT, RK], sign: ["ID", 0], reconf: ["ID", 0], renew: ["ID", 1] };
const noRenewer = { v: 1, keys: [HOT], sign: ["ID", 0], reconf: ["ID", 0] };
const signerToo = { v: 1, keys: [HOT, RK], sign: ["THRESHOLD", 1, [["ID", 0], ["ID", 1]]], reconf: ["ID", 0], renew: ["ID", 1] };
const acct = (auth, devbind, pend) => ({ auth, devbind, auth_pending: pend });
const line = (acc) => { W.leaseWarnLine(acc); return els.leaseWarn.textContent; };

for (const cls of ["ek", "ledger", "trezor"])
  check(`1. a for-life ${cls} binding with a renewer: the app renews it, the wallet may stay closed`,
    line(acct(withRenewer, { mode: "perm", live: true, cls })) === "lease.byRenewer");
check("2. a phone with a renewer (the NADO phone app): the app renews it",
  line(acct(withRenewer, { mode: "lease", cls: "android-key" })) === "lease.byRenewer");
check("3. no renewer: renews only while the wallet is open",
  line(acct(noRenewer, { mode: "perm", live: true, cls: "ek" })) === "lease.short");
check("3. a Windows Hello lease with a renewer: still only while the wallet is open (Hello needs the wallet)",
  line(acct(withRenewer, { mode: "lease", cls: "tpm" })) === "lease.short");
check("3. a lapsed for-life row with a renewer: only while open",
  line(acct(withRenewer, { mode: "perm", live: false, cls: "ek" })) === "lease.short");
check("3. no account yet (boot): only while open", line(null) === "lease.short");
check("4. a renewer still pending is not counted",
  line(acct(noRenewer, { mode: "perm", live: true, cls: "ek" }, { eff: 2000, cfg: withRenewer })) === "lease.short");
check("4. a matured pending renewer is counted",
  line(acct(noRenewer, { mode: "perm", live: true, cls: "ek" }, { eff: 900, cfg: withRenewer })) === "lease.byRenewer");
check("5. a key that may also sign is not a renew-only renewer",
  line(acct(signerToo, { mode: "perm", live: true, cls: "ek" })) === "lease.short");
line(acct(withRenewer, { mode: "perm", live: true, cls: "ek" }));
const t1 = hint.title;
line(acct(withRenewer, { mode: "perm", live: true, cls: "ek" }));
check("6. the tooltip carries the renewer wording and does not grow on refresh",
  t1 === "PRESENCE LEASE base\n\nlease.byRenewerWarn" && hint.title === t1, hint.title);
line(acct(noRenewer, { mode: "perm", live: true, cls: "ek" }));
check("6. the tooltip switches back to the open-wallet wording", hint.title === "PRESENCE LEASE base\n\nlease.warn", hint.title);

const panel = grab("refreshLeasePanel"), boot = grab("initNetTag");
check("7. refreshLeasePanel writes the line from the account", /leaseWarnLine\(acc\)/.test(panel));
check("7. boot does not write the fixed 'only while open' sentence", !/lease\.short/.test(boot));
process.exit(fails ? 1 : 0);

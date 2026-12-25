// reimburse-page.mjs — the claim page's behaviour (static/reimburse.html; issue #215). Its own file, not an inline script:
// the static stamper versions src= and relative imports, and an inline absolute import was left unversioned
// (tests/test_static_versions.py).
import { readKey, derive, signClaim } from "./reimburse.mjs";
const $ = (id) => document.getElementById(id);
const t = (k, fb, v) => (window.t ? window.t(k, fb, v) : fb.replace(/\{(\w+)\}/g, (_, n) => (v && v[n]) ?? ""));
const show = (el, text, cls) => { el.textContent = text; el.className = "msg " + (cls || ""); el.classList.toggle("hide", !text); };
// a NADO address: hex, the format the wallet shows (the server checks its checksum exactly — ops/address_ops.validate_address)
const looksNado = (a) => /^[0-9a-f]{46,64}$/.test(a);
let priv = null, old = null, inSnapshot = false;

async function onKey() {
  priv = readKey($("key").value); old = null; inSnapshot = false;
  $("found").classList.add("hide"); $("go").disabled = true;
  if (!$("key").value.trim()) return show($("keyMsg"), "");
  if (!priv) return show($("keyMsg"), t("reimb.badKey", "That is not a NADO 2022 private key."), "bad");
  show($("keyMsg"), "");
  old = (await derive(priv)).address;
  $("old").textContent = old; $("found").classList.remove("hide");
  const r = await fetch("/reimburse/lookup?old=" + encodeURIComponent(old)).then((x) => x.json()).catch(() => null);
  if (!r || !r.result) { $("bal").textContent = "0"; show($("prev"), t("reimb.notIn", "This address is not in the 2022 snapshot, or held nothing at its end."), "bad"); return; }
  inSnapshot = true; $("bal").textContent = r.balance; $("max").textContent = r.max_claimable ?? "—";
  show($("prev"), r.claim ? t("reimb.claimed", "Already claimed — to be repaid to {a}. Sign again to change the address.", { a: r.claim.new }) : "", "dim");
  onNew();
}
function onNew() {
  const a = $("new").value.trim();
  $("go").disabled = !(priv && inSnapshot && looksNado(a));
  if (a && !looksNado(a)) show($("out"), t("reimb.badNew", "That is not a NADO address."), "bad"); else show($("out"), "");
}
$("key").addEventListener("input", onKey);
$("new").addEventListener("input", onNew);
// THE PUBLIC LIST (operator 2026-11-29: "the page should show how many people claimed and what their address was + is", and
// "what is their payout / max claimable"): the ratio now, the count, and each claim — 2022 address, NADO address, its 2022
// balance and the most it can be repaid at today's rate. Built as text nodes: nothing from the server is read as HTML.
async function loadList() {
  const r = await fetch("/reimburse/claims").then((x) => x.json()).catch(() => null);
  if (!r) return;
  $("rate").textContent = r.ratio == null ? "" : t("reimb.rateLine", "Payout ratio now {r}: NADO issued a minute today ({a}) against the 2022 network's ({b}). It moves with how much NADO is bonded.",
    { r: r.ratio, a: r.rate_today_per_min, b: r.rate_2022_per_min });
  $("count").textContent = r.count ? t("reimb.count", "{n} {n|one:person has|other:people have} claimed {b} of {t} NADO.", { n: r.count, b: r.claimed, t: r.snapshot_total })
    : t("reimb.none", "No claims yet.");
  const list = $("list"); list.replaceChildren();
  for (const c of r.claims) {
    const row = document.createElement("div"); row.className = "row";
    const line = (label, value) => { const d = document.createElement("div"); const k = document.createElement("span"); k.className = "k"; k.textContent = label + " "; d.append(k, document.createTextNode(value)); return d; };
    row.append(line(t("reimb.colOld", "2022 address"), c.old), line("→ " + t("reimb.colNew", "NADO address"), c.new));
    const amt = document.createElement("div"); amt.className = "amt";
    amt.textContent = `${c.balance} ${t("reimb.colBal", "NADO")}` + (c.max_claimable == null ? "" : ` · ${t("reimb.colMax", "Max claimable")} ${c.max_claimable} NADO`);
    row.append(amt); list.append(row);
  }
}
loadList();

// A KEY PASTED BEFORE THIS MODULE RAN IS READ NOW (2026-11-29, a Polish browser walking the public page): a module runs only
// after i18n.js (10 MB) is loaded, so a key pasted while the page was still loading fired no listener and the page sat
// silent — it read in English only because English loaded first
if ($("key").value.trim()) onKey().then(() => { if ($("new").value.trim()) onNew(); });
$("go").addEventListener("click", async () => {
  $("go").disabled = true;
  show($("out"), t("reimb.signing", "Signing in this page…"), "dim");
  const claim = await signClaim(priv, $("new").value.trim());     // signed HERE; the key is not in what is sent
  $("key").value = ""; priv = null;                                // and it leaves the page's memory as soon as it is used
  const r = await fetch("/reimburse/claim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(claim) })
    .then((x) => x.json()).catch((e) => ({ result: false, reason: String(e) }));
  if (r.result) { show($("out"), t("reimb.done", "Claim recorded: {b} NADO of the 2022 network, to be repaid to {a}.", { b: r.claim.balance, a: r.claim.new }), "ok"); loadList(); }
  else {
    // the refusal in the reader's language: the server's code, translated (its English reason only for an unknown code)
    const why = { notIn: t("reimb.notIn", "This address is not in the 2022 snapshot, or held nothing at its end."),
      badNew: t("reimb.badNew", "That is not a NADO address."), key: t("reimb.eKey", "The key does not belong to that 2022 address."),
      sig: t("reimb.eSig", "The signature does not verify."), form: t("reimb.eForm", "The claim is malformed."),
      stale: t("reimb.eStale", "This claim was signed too long ago, or a newer one is already recorded. Check your device's clock and sign again.") }[r.code] || r.reason || "?";
    show($("out"), t("reimb.fail", "Claim refused: {m}", { m: why }), "bad");
  }
});

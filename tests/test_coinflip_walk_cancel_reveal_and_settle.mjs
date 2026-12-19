// Two coin flippers, one in a browser, against the real coinflip contract: open a game and cancel it while nobody has
// joined; open another, let an opponent join and reveal (w.apply — the other party), reveal our own secret from the
// page, and settle the flip. Real clicks only for our side; the contract judges each signed call (tests/_dapp_walk.mjs).
// reclaim is not walked: it voids only a game opened by the pre-commit-reveal code (open now refuses a zero
// commitment), and no such game can be made any more — see GAPS in test_every_dapp_action_is_walked_in_a_browser.py.
import { startWalk } from "./_dapp_walk.mjs";
import { autoCollectOff } from "./_banked_walk.mjs";
const w = await startWalk({ page: "coinflip", game: "coinflip", name: import.meta.url });
if (!w) process.exit(0);
// open is still clicked and checked below (signedOk), but not declared: coinflip.js sends open/join through
// dapp.call(method, …), which the guard cannot read as an action, so declaring it reads as a typo there.
w.covers("cancel", "reveal", "settle");
const OPP = "ndoOPPONENTcoinflipwalk", SECRET = "777";
const signedOk = async (m, what) => { const r = await w.signed(m); w.check(what, r.ok, r.result); return r; };
const shown = (id) => `(() => { const b = document.getElementById(${JSON.stringify(id)}); return !!b && !b.classList.contains("hidden") && !b.disabled; })()`;
try {
  await w.signIn();
  await w.load(`!document.getElementById("btnNew").disabled`);
  await autoCollectOff(w);
  await w.set("stakeAmt", "1");
  await w.click("btnNew");
  await signedOk("open", "New game opens one");
  await w.until("Cancel (nobody has joined)", shown("btnCancel"), 30000);
  await w.click("btnCancel");
  await signedOk("cancel", "Cancel refunds an unjoined game");
  await w.until("New game is live", `!document.getElementById("btnNew").disabled`);
  await w.click("btnNew");
  const o = await signedOk("open", "a second game opens");
  const gid = Number(o.args[0]);
  // the opponent commits from their own browser: the commitment is the page's own algHashn([secret])
  const commit = await w.evl(`import([...document.scripts].map((s) => s.src).find((u) => /nadodapp/.test(u)) || new URL("/static/nadodapp.js", location.href).href).then((m) => m.algHashn([${SECRET}n]).toString())`);
  await w.fund(OPP, 10n * 10n ** 10n);
  const j = await w.apply({ method: "join", args: [gid, BigInt(commit)], value: 10 ** 10 }, OPP);
  w.check("the opponent joins (other party)", /-> ok$/.test(j.result), j.result);
  // our reveal: the button, or the page's own auto-reveal (it fires unprompted once both are in — a missed reveal forfeits)
  await w.until("Reveal", `${shown("btnReveal")} || [...document.querySelectorAll("#revealNote, #myReveal")].some((e) => /revealed/i.test(e.textContent))`, 40000).catch(() => null);
  if (await w.evl(shown("btnReveal"))) await w.click("btnReveal").catch(() => {});
  await signedOk("reveal", "our secret is revealed and opens our commitment");
  const r2 = await w.apply({ method: "reveal", args: [gid, Number(SECRET)] }, OPP);
  w.check("the opponent reveals (other party)", /-> ok$/.test(r2.result), r2.result);
  await w.advance(2);
  await w.until("Collect / Pay out the winner", shown("btnSettle"), 40000);
  await w.click("btnSettle");
  await signedOk("settle", "settle pays the flip");
} catch (e) { await w.abort(e); }
await w.finish();

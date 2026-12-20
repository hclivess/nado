// A Farkle player, in a browser, against the real farkle contract: open a table and cancel it while alone; open a
// second one and roll on it straight away (the felt must be the NEW table's — a Roll tapped before the poll used to
// roll the cancelled table's seat); sit down at a table an opponent opened (w.apply — the other party), leave the
// seat idle past the horizon and reclaim its ante. Real clicks for our side; the contract judges each signed call.
// HOLD is walked past a seat's FIRST roll: the contract seeds every roll with the seat's roll count (grn), which _view
// did not expose until 2026-12-20 — the page then showed dice the contract never rolled from the second roll on and an
// honest keep was refused. NOT walked, see GAPS: settle needs a seat banked to 4000 through honest holds. fund/close —
// farkle.js imports bankedgame.js as a reader only; the contract has no such methods.
import { startWalk } from "./_dapp_walk.mjs";
import { byText, HORIZON } from "./_banked_walk.mjs";
const w = await startWalk({ page: "farkle", game: "farkle", name: import.meta.url });
if (!w) process.exit(0);
w.covers("open", "cancel", "roll", "hold", "join", "reclaim");
const OPP = "ndoOPPONENTfarklewalk";
const signedOk = async (m, what) => { const r = await w.signed(m); w.check(what, r.ok, r.result); return r; };
const shown = (id) => `(() => { const b = document.getElementById(${JSON.stringify(id)}); return !!b && !b.classList.contains("hidden") && !b.disabled; })()`;
const onFelt = (t, re) => `document.getElementById("gameId").textContent === "#${t}" && ${re}.test(document.getElementById("myActions").textContent + document.getElementById("gStatus").textContent)`;
try {
  await w.signIn();
  await w.load(`!document.getElementById("btnNewTable").disabled`);
  await w.set("anteAmt", "1");
  await w.click("btnNewTable");
  const t1 = (await signedOk("open", "Open a table seats the host")).args[0];
  await w.until("Cancel (alone at the table)", shown("btnCancel"), 30000);
  await w.click("btnCancel");
  await signedOk("cancel", "Cancel refunds a table nobody joined");
  await w.until("the table reads settled", onFelt(t1, /settled/), 40000);

  await w.click("btnNewTable");
  const t2 = (await signedOk("open", "a second table opens")).args[0];
  w.check("the table opens straight into play (no join window the contract does not have)",
    await w.until("Roll on the new table", onFelt(t2, /Roll/), 40000).then(() => true, () => false));
  await byText(w, "Roll", "#myActions", /Roll/);
  await w.click("walkPick");
  const r = await signedOk("roll", "Roll sends the dice to the next block");
  const g2 = (await w.state()).storage.gg;
  w.check("the roll is for my seat at the NEW table", String(g2[String(r.args[0])]) === String(t2), JSON.stringify({ seat: r.args[0], gg: g2, t2 }));
  await w.advance(3);                                       // the dice are the hashes of the roll block and the next
  await w.until("the dice to land", `document.querySelectorAll("#feature .die").length > 0`, 40000);

  // ---- hold, as the player: tap a scoring die (a 1, a 5, or a face rolled three times) and set it aside to roll on,
  // or end a farkled turn; then the same on the NEXT roll. The contract re-derives the dice and refuses a keep they do
  // not hold, so a hold accepted at grn >= 1 proves the page showed the contract's own dice past the first roll.
  const seat = String(r.args[0]);
  w.check("the contract's view carries the seat's roll count (grn), which the page seeds the dice with",
    Number(((await w.state()).storage.grn || {})[seat] || 0) >= 1, JSON.stringify((await w.state()).storage.grn));
  const pickScoring = `(() => { const ds = [...document.querySelectorAll("#feature .die:not(.kept)")], n = {};
    ds.forEach((e) => n[e.dataset.f] = (n[e.dataset.f] || 0) + 1);
    const f = n["1"] ? "1" : n["5"] ? "5" : Object.keys(n).find((k) => n[k] >= 3);
    if (!f) return "farkle"; ds.find((e) => e.dataset.f === f).click(); return "kept " + f; })()`;
  let laterHold = null;
  for (let turn = 0; turn < 6 && !laterHold; turn++) {
    const grn = Number(((await w.state()).storage.grn || {})[seat] || 0);
    const picked = await w.evl(pickScoring);
    if (picked === "farkle") await byText(w, "End turn (farkled)", "#myActions", /farkled/);
    else await byText(w, turn === 0 ? "Set aside & roll on" : "Bank", "#myActions", turn === 0 ? /Set aside/ : /Bank/);
    await w.click("walkPick");
    const h = await signedOk("hold", `hold (${picked}) at roll count ${grn} is accepted`);
    if (grn >= 1 && h.ok) laterHold = { grn, picked };
    if (laterHold) break;
    await w.advance(3);
    if (picked === "farkle" || turn > 0) {           // the turn ended: roll again
      await byText(w, "Roll", "#myActions", /Roll/, 40000);
      await w.click("walkPick");
      await signedOk("roll", "the next roll is sent");
      await w.advance(3);
    }
    await w.until("the next dice to land", `document.querySelectorAll("#feature .die:not(.kept)").length > 0`, 40000);
  }
  w.check("a hold past the seat's first roll is accepted — the page shows the dice the contract rolled (grn in _view)",
    !!laterHold, JSON.stringify(laterHold));

  // an opponent's table: open it as them, find it by id, sit down, then leave the seat idle past the horizon
  await w.fund(OPP, 10n * 10n ** 10n);
  const T = 424242, G = 515151;
  const o = await w.apply({ method: "open", args: [T, G], value: 10 ** 10 }, OPP);
  w.check("the opponent opens a table (other party)", /-> ok$/.test(o.result), o.result);
  await w.set("joinId", String(T));
  await w.click("btnGoTable");
  await w.until("Sit down", shown("btnJoin"), 40000);
  await w.click("btnJoin");
  const j = await signedOk("join", "Sit down antes into the opponent's table");
  await w.until("my seat at the table", `/you/.test(document.getElementById("seats").textContent) && !(${shown("btnJoin")})`, 40000);
  await w.advance(HORIZON + 200);
  await byText(w, "Reclaim seat", "#myActions", /Reclaim/, 40000);
  await w.click("walkPick");
  const rc = await signedOk("reclaim", "Reclaim returns an idle seat's ante");
  w.check("reclaim names MY seat (the one I sat down with)", String(rc.args[0]) === String(j.args[1]), JSON.stringify([rc.args, j.args]));
} catch (e) { await w.abort(e); }
await w.finish();

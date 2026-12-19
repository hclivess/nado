/* The DEX's launchpad, walked against the REAL contract (execnode/games/dex.py, doc/launchpad.md): a person names a coin,
 * then walks the three approvals the page reads back from the chain — issue it (asset_create), pay the launch fee
 * (prelaunch), send the whole supply into its curve (launch) — and the coin trades: a buy in the opening batch, claimed
 * from its Claim button once the batch has closed, then a sell. tests/_dapp_walk.mjs runs the page in Chromium with
 * tests/_dapp_node.py executing every click.
 * Run: node tests/test_dex_walk_a_coin_launches_through_three_steps_and_trades_on_its_curve.mjs
 */
import { startWalk } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "dex", game: "dex", name: import.meta.url });
if (!w) process.exit(0);
const step = (n) => `(() => { const b = document.getElementById("lpNext"); return b && /${n}/.test(b.textContent) ? true : null; })()`;
try {
  w.covers("prelaunch", "launch", "buy", "sell", "claim");
  await w.signIn();
  await w.load(`!!document.querySelector('[data-mode="launch"]')`);
  await w.click('[data-mode="launch"]');
  await w.until("the launch form", `!!document.getElementById("lpName") && !document.getElementById("lpCreateCard").classList.contains("hidden")`);
  await w.set("lpName", "Walk Coin");
  await w.set("lpSym", "WLK");
  await w.set("lpSupply", "1000000");
  await w.click("lpCreate");
  await w.until("step 1 offered", step(1));
  await w.click("lpNext");
  const a = await w.signed("asset_create");
  w.check("Step 1 issues the coin (asset_create accepted)", a.ok, a.result);
  await w.until("step 2 offered, read back from the chain", step(2), 30000);
  await w.click("lpNext");
  const p = await w.signed("prelaunch");
  w.check("Step 2 pays the launch fee (prelaunch accepted)", p.ok, p.result);
  await w.until("step 3 offered, read back from the chain", step(3), 30000);
  await w.click("lpNext");
  const l = await w.signed("launch");
  w.check("Step 3 sends the supply into its curve (launch accepted)", l.ok, l.result);
  await w.until("the launch reads back as done", `!!document.getElementById("lpDone")`, 30000);

  // a buy in the opening batch, from the coin's own card
  await w.until("the coin in the feed", `!!document.querySelector("[data-lp]")`, 30000);
  await w.click("[data-lp]");
  await w.until("the coin's order ticket", `!!document.getElementById("lpGo") && !document.getElementById("lpCoinCard").classList.contains("hidden")`);
  await w.set("lpAmt", "10");
  await w.click("lpGo");
  const b = await w.signed("buy").catch(async (e) => { throw new Error(e.message + " | alert: " + await w.alert()); });
  w.check("Buy places an order the contract accepts", b.ok, b.result);

  // the opening batch closes after its window; the order's Claim button collects it
  await w.advance(12);
  await w.until("the order's Claim button", `!!document.querySelector("[data-claim]")`, 30000);
  // the page refuses a claim until ITS OWN tip (the next poll after the advance) is past the batch — the honest
  // "claim after block N" a player would also see for a few seconds; click again until the wallet is asked
  // (one click raced that poll and the walk failed one run in two, 2026-12-19)
  for (let i = 0; i < 15 && !w.signs.some((r) => r.method === "claim"); i++) {
    await w.click("[data-claim]");
    await new Promise((r) => setTimeout(r, 2000));
  }
  const c = await w.signed("claim").catch(async (e) => { throw new Error(e.message + " | alert: " + await w.alert()); });
  w.check("Claim collects the bought coins (claim accepted)", c.ok, c.result);
  const st = await w.state();
  const held = Object.entries(st.abal).some(([, h]) => BigInt(h[w.ADDR] || 0) > 0n);
  w.check("...and the walker now holds the coin", held, JSON.stringify(st.abal).slice(0, 300));

  // and sells some back
  await w.click('#lpSideTabs [data-side="2"]');
  await w.set("lpAmt", "500");
  await w.click("lpGo");
  const s = await w.signed("sell").catch(async (e) => { throw new Error(e.message + " | alert: " + await w.alert()); });
  w.check("Sell places an order the contract accepts", s.ok, s.result);
} catch (e) { await w.abort(e); }
await w.finish();

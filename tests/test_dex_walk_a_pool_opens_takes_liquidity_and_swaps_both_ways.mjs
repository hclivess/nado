/* The DEX's AMM, walked against the REAL contract (execnode/games/dex.py): open a TOKEN / NADO pool, deposit both sides,
 * confirm the liquidity, swap NADO -> token and token -> NADO (each a batched order the page collects once its block has
 * passed), withdraw shares, and take a staged deposit back. tests/_dapp_walk.mjs runs the page in Chromium with
 * tests/_dapp_node.py executing every click.
 * Run: node tests/test_dex_walk_a_pool_opens_takes_liquidity_and_swaps_both_ways.mjs
 */
import { startWalk } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "dex", game: "dex", name: import.meta.url });
if (!w) process.exit(0);
const UNIT = 10n ** 8n;
try {
  w.covers("open", "fundn", "fundt", "join", "obuy", "osell", "claim", "exit", "refund");
  // setup, not a dex action: the walker holds a token to pair (issued on the asset ledger, as any issuer would)
  const iss = await w.apply({ op: "asset_create", seed: 4242, name: "Walk Token", sym: "WALK", dec: 8, supply: { $big: String(100000n * UNIT) }, mintable: false });
  w.check("setup: the walker issued a token", !/error|refus/i.test(JSON.stringify(iss)), JSON.stringify(iss));
  await w.fund(w.ADDR, 10n ** 16n);                    // and enough NADO on the exchange for both sides of a seed
  await w.signIn();
  await w.load(`!!document.querySelector('[data-mode="pool"]')`);
  await w.click('[data-mode="pool"]');
  const aid = await w.until("the token offered to pair", `(() => { const s = document.getElementById("newAsset"); return s && s.value && s.value !== "0" ? s.value : null; })()`);
  await w.click("btnOpen");
  const o = await w.signed("open");
  w.check("Open pool sends an open the contract accepts", o.ok, o.result);

  await w.until("the new pool listed", `!!document.querySelector("[data-pool]")`, 30000);
  await w.click("[data-pool]");
  await w.until("the liquidity card", `!document.getElementById("liqCard").classList.contains("hidden")`);
  await w.set("addN", "200");                          // 20,000 units a side: the contract's MIN_SEED is 1,000
  await w.click("btnFundN");
  const fn = await w.signed("fundn");
  w.check("Deposit NADO sends a fundn the contract accepts", fn.ok, fn.result);
  await w.set("addT", "20000");
  await w.click("btnFundT");
  const ft = await w.signed("fundt");
  w.check("Deposit token sends a fundt the contract accepts", ft.ok, ft.result);
  await w.click("btnJoin");
  await w.until("the page's own confirm", `(() => { const m = document.querySelector(".sdk-modal-bg:not(.hidden) .ok"); return !!m; })()`);
  await w.click(".sdk-modal-bg .ok");
  const j = await w.signed("join");
  w.check("Confirm liquidity sends a join the contract accepts", j.ok, j.result);

  // swap NADO -> token: an order in this block's batch, collected by the page once the block has passed
  await w.click('[data-mode="swap"]');
  await w.until("the swap ticket", `!!document.getElementById("swapAmt") && !document.getElementById("swapCard").classList.contains("hidden")`);
  await w.set("dir", "n2t");
  await w.set("swapAmt", "0.5");
  await w.until("a quote", `Number(document.getElementById("swapCard").dataset.minout || 0) > 0`);
  const tokBefore = BigInt(((await w.state()).abal[aid] || {})[w.ADDR] || 0);
  await w.click("btnSwap");
  const b = await w.signed("obuy").catch(async (e) => { throw new Error(e.message + " | alert: " + await w.alert() + " | modal: " + await w.evl(`(document.querySelector(".sdk-modal-bg:not(.hidden)")||{}).textContent||""`)); });
  w.check("Swap NADO -> token sends an obuy the contract accepts", b.ok, b.result);
  await w.advance(2);
  const c1 = await w.signed("claim", 40000);
  w.check("...and the page collects it once its block has passed (claim accepted)", c1.ok, c1.result);
  const tokAfter = BigInt(((await w.state()).abal[aid] || {})[w.ADDR] || 0);
  w.check("...and the bought tokens are in the walker's balance", tokAfter > tokBefore, `${tokBefore} -> ${tokAfter}`);

  await w.set("dir", "t2n");
  await w.set("swapAmt", "100");
  await w.until("a quote", `Number(document.getElementById("swapCard").dataset.minout || 0) > 0`);
  await w.click("btnSwap");
  const s = await w.signed("osell").catch(async (e) => { throw new Error(e.message + " | alert: " + await w.alert() + " | modal: " + await w.evl(`(document.querySelector(".sdk-modal-bg:not(.hidden)")||{}).textContent||""`)); });
  w.check("Swap token -> NADO sends an osell the contract accepts", s.ok, s.result);
  await w.advance(2);
  const c2 = await w.signed("claim", 40000);
  w.check("...and that one is collected too", c2.ok, c2.result);

  // withdraw some shares
  await w.click('[data-mode="pool"]');
  await w.until("the liquidity card", `!document.getElementById("liqCard").classList.contains("hidden")`);
  await w.set("exitSh", "100");
  await w.click("btnExit");
  await w.until("the page's own confirm", `!!document.querySelector(".sdk-modal-bg:not(.hidden) .ok")`);
  await w.click(".sdk-modal-bg .ok");
  const x = await w.signed("exit");
  w.check("Withdraw liquidity sends an exit the contract accepts", x.ok, x.result);

  // stage a deposit, then take it back
  await w.set("addN", "5");
  await w.click("btnFundN");
  const fn2 = await w.signed("fundn");
  w.check("a second NADO deposit is staged", fn2.ok, fn2.result);
  await w.click("btnRefund");
  const r = await w.signed("refund");
  w.check("Take deposits back sends a refund the contract accepts", r.ok, r.result);
} catch (e) { await w.abort(e); }
await w.finish();

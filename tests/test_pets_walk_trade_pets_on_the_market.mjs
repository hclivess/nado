/* Pets, walked against the REAL contract: the market journey — list a pet and take it down again, give one to a friend,
 * buy a rival's listed pet, bid on one and withdraw the bid, and accept a rival's offer for one of mine.
 * tests/_dapp_walk.mjs runs the page in Chromium with tests/_dapp_node.py executing every click; the RIVAL's moves (their
 * pets, their listing, their offer) are w.apply setup, because another player makes them, not this one.
 * Run: node tests/test_pets_walk_trade_pets_on_the_market.mjs
 */
import { startWalk, realAddress, eggPrice } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
if (!w) process.exit(0);
const NADO = 10 ** 10;
const ok = (r) => !/^(revert|skip|error)/i.test(r.result || "");
const RIVAL = realAddress("cd");
try {
  w.covers("list", "unlist", "transfer", "buy", "offer", "cancel_offer", "accept_offer");
  await w.fund(RIVAL, 100 * NADO);
  for (const pid of [201, 202]) w.check(`setup: my egg #${pid}`, ok(await w.apply({ method: "mint", args: [pid], value: eggPrice(pid) })));
  for (const pid of [301, 302]) w.check(`setup: the rival's egg #${pid}`, ok(await w.apply({ method: "mint", args: [pid], value: eggPrice(pid) }, RIVAL)));
  await w.advance(3);
  for (const pid of [201, 202, 301, 302]) w.check(`setup: #${pid} hatched`, ok(await w.apply({ method: "hatch", args: [pid] })));
  w.check("setup: the rival lists #301 at 3 NADO", ok(await w.apply({ method: "list", args: [301, 3 * NADO] }, RIVAL)));
  await w.signIn();

  // ---- list mine, then take it down
  await w.load(`!!document.getElementById("btnList")`, 30000, "/?pet=201");
  await w.until("the sell row", `(() => { const e = document.getElementById("listPrice"); return e && e.offsetParent !== null; })()`);
  await w.set("listPrice", "5");
  await w.press("btnList");
  const ls = await w.signed("list");
  w.check("Sell lists the pet at the asked price, accepted", ls.ok && JSON.stringify(ls.args[1]).includes(String(5 * NADO)), ls.result + " " + JSON.stringify(ls.args));
  await w.load(`!!document.getElementById("btnUnlist")`, 30000, "/?pet=201");
  await w.press("btnUnlist");
  const ul = await w.signed("unlist");
  w.check("Remove listing takes it off the market, accepted", ul.ok, ul.result);

  // ---- give #202 to a friend
  await w.load(`!!document.getElementById("btnTransfer")`, 30000, "/?pet=202");
  await w.until("the transfer field", `(() => { const e = document.getElementById("xferTo"); return e && e.offsetParent !== null; })()`);
  await w.set("xferTo", RIVAL);
  await w.press("btnTransfer");
  const tx = await w.signed("transfer");
  w.check("Transfer hands the pet to the address typed, accepted", tx.ok && tx.args[1] === RIVAL, tx.result);

  // ---- buy the rival's listed #301
  await w.load(`!!document.getElementById("btnBuy")`, 30000, "/?pet=301");
  await w.press("btnBuy");
  const by = await w.signed("buy");
  w.check("Buy pays the exact ask and the contract hands the pet over", by.ok && JSON.stringify(by.value).includes(String(3 * NADO)), by.result + " " + JSON.stringify(by.value));

  // ---- bid on the rival's #302, then withdraw the bid
  await w.load(`!!document.getElementById("btnOffer")`, 30000, "/?pet=302");
  await w.until("the offer row", `(() => { const e = document.getElementById("offerAmt"); return e && e.offsetParent !== null; })()`);
  await w.set("offerAmt", "2");
  await w.press("btnOffer");
  const of = await w.signed("offer");
  w.check("Offer escrows the bid, accepted", of.ok, of.result);
  await w.load(`!!document.getElementById("btnOffer")`, 30000, "/?pet=302");
  await w.press(`#myOffersOut [data-canceloffer]`);
  const co = await w.signed("cancel_offer");
  w.check("Withdraw returns the escrowed bid, accepted", co.ok, co.result);

  // ---- the rival bids on my #201; I accept and sell
  w.check("setup: the rival offers 2 NADO for #201", ok(await w.apply({ method: "offer", args: [9001, 201], value: 2 * NADO }, RIVAL)));
  await w.load(`!!document.getElementById("btnMint")`, 30000, "/?pet=201");
  await w.press(`#offersInList [data-acceptoffer]`);
  const ao = await w.signed("accept_offer");
  w.check("Accept & sell takes the rival's offer, accepted", ao.ok && Number(ao.args[0]) === 9001, ao.result);
} catch (e) { await w.abort(e); }
await w.finish();

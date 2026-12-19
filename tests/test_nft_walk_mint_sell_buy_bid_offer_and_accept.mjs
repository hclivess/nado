// Every NFT market action, clicked as a person would and judged by the REAL nft contract (tests/_dapp_walk.mjs): a creator
// makes a collection and a profile, mints an NFT whose royalty registration rides the same approval, lists it, puts it up
// at an English and a Dutch auction and sells an edition into a collector's offer; then, as a collector, buys another
// creator's listing, bids on their auction, buys from their Dutch auction and makes them an offer.
//
// Why (2026-12-19): the market's actions had never been clicked by a test against the contract that judges them — only
// the live e2e (test_nft_market_live_e2e.mjs, real funds) exercised them, and a page bug there costs real money.
import { startWalk, realAddress } from "./_dapp_walk.mjs";

const w = await startWalk({ page: "nft", game: "nft", name: import.meta.url });
if (!w) process.exit(0);
const NADO = 10n ** 10n;
const SELLER = realAddress("5e");
const sto = async () => (await w.state()).storage;
const btn = (act, id) => `button[data-act="${act}"][data-id="${id}"]`;
const has = (sel) => `!!document.querySelector(${JSON.stringify(sel)})`;
const assetsOf = async (q) => (await (await fetch(w.ORIGIN + "/exec/assets?" + q)).json()).assets || [];
// a token page is reached as a person reaches it: by its card on the Explore page
const openCard = async (id, ready) => {
  await w.until("the card of " + id.slice(0, 12), has(`a.nft[href="#token/${id}"]`));
  await w.click(`a.nft[href="#token/${id}"]`);
  await w.until("the token page of " + id.slice(0, 12), ready);
};
try {
  w.covers("create_collection", "set_profile", "register", "list", "auction", "dutch", "accept", "buy", "bid", "dbuy", "offer");
  await w.fund(w.ADDR, 1000n * NADO);
  await w.fund(SELLER, 1000n * NADO);
  await w.signIn("nft");
  await w.load(`!!document.querySelector("#view h2")`);

  // ---- CREATOR: a collection, a profile, and a mint with its royalty in one approval ----
  await w.click('nav a[data-r="create"]');
  await w.until("the Create page", has("#btnColl"));
  await w.set("cName", "Walk collection"); await w.set("cDesc", "made by a click");
  await w.click("btnColl");
  const coll = await w.signed("create_collection");
  w.check("Create collection is accepted by the contract", coll.ok, coll.result);
  const collId = Number(coll.args[0]);
  await w.until("the new collection in the mint form's picker", has(`#mColl option[value="${collId}"]`));

  await w.set("pName", "Walker"); await w.set("pBio", "walks pages");
  await w.click("btnProfile");
  const prof = await w.signed("set_profile");
  w.check("Save profile is accepted by the contract", prof.ok, prof.result);

  await w.set("mName", "Walk art"); await w.set("mUri", "https://example.com/walk.png");
  await w.set("mEditions", "4"); await w.set("mRoyalty", "10"); await w.set("mColl", String(collId));
  await w.click("btnMint");
  const reg = await w.signed("register");
  const mintRec = w.signs.find((s) => s.raw && s.raw.blob && s.raw.blob.op === "asset_create");
  w.check("Mint creates the NFT", !!mintRec && mintRec.ok, mintRec && mintRec.result);
  w.check("...and its royalty registration rides the same approval", reg.ok && reg.followUp && Number(reg.args[3]) === 1000
    && Number(reg.args[4]) === collId, reg.result);
  const aid = String(reg.args[1]);
  w.check("...for the asset the mint created", (await assetsOf("holder=" + w.ADDR)).some((a) => a.id === aid && a.balance === "4"), aid);

  // ---- SELLING MINE: fixed price, English auction, Dutch auction ----
  await openCard(aid, has(`button[data-act="list"][data-aid="${aid}"]`));
  await w.until("the page knows I hold 4", `document.querySelector("#view").textContent.includes("4")`);
  await w.set("sUnits", "1"); await w.set("sPrice", "5");
  await w.click(`button[data-act="list"][data-aid="${aid}"]`);
  const ls = await w.signed("list");
  w.check("List at fixed price escrows one edition at 5 NADO", ls.ok && ls.value === 1n && ls.args[2] === 5n * NADO
    && String(ls.raw.blob.asset) === aid, ls.result);
  await w.until("my listing with its Take down button", has(btn("unlist", Number(ls.args[0]))));

  await w.set("sUnits", "1"); await w.set("sPrice", "2"); await w.set("sHours", "1");
  await w.click(`button[data-act="auction"][data-aid="${aid}"]`);
  const au = await w.signed("auction");
  w.check("English auction escrows one edition with its reserve", au.ok && au.value === 1n && au.args[2] === 2n * NADO, au.result);

  await w.set("sUnits", "1"); await w.set("sPrice", "4"); await w.set("sEnd", "1"); await w.set("sHours", "1");
  await w.click(`button[data-act="dutch"][data-aid="${aid}"]`);
  const du = await w.signed("dutch");
  w.check("Dutch auction escrows one edition, falling 4 → 1 NADO", du.ok && du.args[2] === 4n * NADO && du.args[3] === NADO, du.result);

  // a collector (SELLER's key) offers 3 NADO for one of mine; I accept from the token page
  const ro = await w.apply({ method: "offer", args: [9001, BigInt(aid), 0, 1, 3n * NADO, 0], value: 3n * NADO }, SELLER);
  w.check("(setup) a collector's offer on my NFT", !/^(revert|skip|error)/.test(ro.result), ro.result);
  await w.until("Accept on that offer", has(btn("accept", 9001)));
  await w.click(btn("accept", 9001));
  const ac = await w.signed("accept");
  w.check("Accept sells one edition into the offer", ac.ok && ac.value === 1n && String(ac.raw.blob.asset) === aid, ac.result);

  // ---- BUYING THEIRS: another creator's NFT, listed, auctioned and Dutch-auctioned ----
  const mk = await w.apply({ op: "asset_create", seed: 777, name: "Seller art", sym: "NFT", dec: 0, supply: 5, mintable: false,
    uri: "https://example.com/seller.png" }, SELLER);
  w.check("(setup) another creator mints", !/^(revert|skip|error)/.test(mk.result), mk.result);
  const said = String(((await assetsOf("issuer=" + SELLER))[0] || {}).id);
  for (const [blob, what] of [
    [{ method: "register", args: [8000, BigInt(said), 777, 500, 0] }, "registers"],
    [{ method: "list", args: [8001, BigInt(said), 3n * NADO], value: 1n, asset: said }, "lists one at 3 NADO"],
    [{ method: "auction", args: [8002, BigInt(said), 2n * NADO, 600], value: 1n, asset: said }, "auctions one, reserve 2"],
    [{ method: "dutch", args: [8003, BigInt(said), 4n * NADO, NADO, 600], value: 1n, asset: said }, "Dutch-auctions one"],
  ]) { const r = await w.apply(blob, SELLER); w.check("(setup) the other creator " + what, !/^(revert|skip|error)/.test(r.result), r.result); }

  await w.click('nav a[data-r="explore"]');
  await openCard(said, has(btn("buy", 8001)));
  await w.click(btn("buy", 8001));
  const by = await w.signed("buy");
  w.check("Buy pays the listing's price for one edition", by.ok && by.value === 3n * NADO, by.result);

  await w.until("a bid box on their auction", has("#bidAmt8002"));
  await w.set("bidAmt8002", "2");
  await w.click(btn("bid", 8002));
  const bd = await w.signed("bid");
  w.check("Bid at the reserve is accepted", bd.ok && bd.value === 2n * NADO, bd.result);

  await w.click(btn("dbuy", 8003));
  const db = await w.signed("dbuy");
  w.check("Buy from the Dutch auction pays at most today's price", db.ok && db.value <= 4n * NADO && db.value >= NADO, db.result);

  await w.until("the offer form", has(`button[data-act="offer"][data-aid="${said}"]`));
  await w.set("oPrice", "1"); await w.set("oUnits", "1"); await w.set("oDays", "7");
  await w.click(`button[data-act="offer"][data-aid="${said}"]`);
  const of = await w.signed("offer");
  w.check("Offer escrows 1 NADO for one edition", of.ok && of.value === NADO, of.result);

  const s = await sto();
  w.check("the contract holds my top bid and my open offer", JSON.stringify(s.a_bidder || {}).includes(w.ADDR)
    && JSON.stringify(s.o_bidder || {}).includes(w.ADDR), JSON.stringify(s).slice(0, 400));
} catch (e) { w.check("harness: " + (e.message || e), false); }
await w.finish();

// The plot-holder's chain actions on the Land page, clicked from the HUD of the plot they stand on and judged by the REAL
// contracts (tests/_dapp_walk.mjs): "Invite a builder" grants a friend through the land contract, "Sell" lists the title
// on the NFT market (a second contract, deployed beside it), "Change price" reprices that listing and "Take off sale"
// brings the title home — after which the plot is the holder's again.
//
// Why (2026-12-19): none of these had been clicked by a test against the contracts that judge them; the sale path
// crosses two contracts and a market read (holderOf -> listingsOf), each a hop that can drop the button silently.
import { startWalk, realAddress } from "./_dapp_walk.mjs";
import { readFileSync } from "node:fs";

const w = await startWalk({ page: "land", game: "land", name: import.meta.url, width: 1024, height: 700, also: ["nft:nft"], flags: ["--use-angle=swiftshader"] });
if (!w) process.exit(0);
const ISSUER = "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f";   // execnode/games/land.py ISSUER: who issues titles
const FRIEND = realAddress("f1");
const NADO = 10n ** 10n, FACE_N = 8192, ROW = 5001, COL = 3441;      // a plot beside the landing town
const PLOT = (0 * FACE_N + ROW) * FACE_N + COL;
const SEED = (0x4C414E44n << 48n) | BigInt(PLOT);                    // land.plot_seed(plot, planet 0)
const has = (id) => `!!document.getElementById(${JSON.stringify(id)})`;
const SLOW = 180000;                                                 // the planet renders in software here (~1 frame a second)
// the title refresh never leaves `mine` empty across its await: a click in that gap was told to sign in (2026-12-19)
const refresh = readFileSync(new URL("../static/land.js", import.meta.url), "utf8").split("async function refreshTitles()")[1].split("\nasync function ")[0];
w.check("refreshTitles empties `mine` only after the holder's titles are in (no await between clear and refill)",
  refresh.indexOf("mine.clear()") > refresh.lastIndexOf("await "), refresh.slice(0, 300));
try {
  w.covers("allow", "list", "reprice", "unlist");
  // the operator's wallet issued this plot's title and it was bought: the walker holds it
  const mk = await w.apply({ op: "asset_create", seed: SEED, name: `Land plot 0·${ROW}·${COL}`, sym: "PLOT", dec: 0, supply: 1,
    mintable: false, uri: "https://land.nadochain.com/?plot=" + PLOT }, ISSUER);
  w.check("(setup) the title is issued", !/^(revert|skip|error)/.test(mk.result), mk.result);
  const aid = String(((await (await fetch(w.ORIGIN + "/exec/assets?issuer=" + ISSUER)).json()).assets || [])[0].id);
  const tr = await w.apply({ op: "asset_transfer", asset: aid, to: w.ADDR, amount: 1 }, ISSUER);
  w.check("(setup) ...and is the walker's", !/^(revert|skip|error)/.test(tr.result), tr.result);

  // standing on that plot, signed in
  await w.signIn("land");
  // the lightest graphics a player can choose (Settings): software rendering here is ~1 frame a second, and every
  // fetch's answer waits behind the frame — the page's own choices, not a test-only switch
  await w.evl(`localStorage.setItem("nado_land_settings", JSON.stringify({ sv: 2, grass: 0, shadows: 0, effects: 0, res: 50, view: 2,
    clouds: 0, leaves: 0, sound: 0, auto: 0, fps: 10 })); true`);
  await w.evl(`localStorage.setItem("nado_land_v1", JSON.stringify({ p: [0, ${COL * 16 + 8}, ${ROW * 16 + 8}, 140, 0, 0], at: 9e12 })); true`);
  await w.load(has("btnInvite"), SLOW, "assets");

  // 1. Invite a builder
  await w.click("btnInvite");
  await w.modal(true, FRIEND, SLOW);
  const al = await w.signed("allow", SLOW);
  w.check("Invite a builder grants the friend, showing the title", al.ok && al.args[0] === PLOT && al.args[1] === FRIEND
    && String(al.raw.blob.asset) === aid && al.value === 1n, al.result);

  // 2. Sell: a price, a confirm, and the title is listed on the market
  await w.until("Sell", has("btnSell"), SLOW);
  await w.click("btnSell");
  await w.modal(true, "7", SLOW);                       // the price
  await w.modal(true, null, SLOW);                          // "List plot … for sale?"
  const ls = await w.signed("list", SLOW);
  w.check("Sell lists the title on the NFT market at 7 NADO", ls.ok && ls.args[2] === 7n * NADO && String(ls.raw.blob.asset) === aid
    && ls.raw.blob.contract !== w.CID, ls.result);

  // 3. the HUD now says it is my sale: Change price
  await w.until("Change price on my listed plot", has("btnReprice"), SLOW);
  await w.click("btnReprice");
  await w.modal(true, "9", SLOW);
  const rp = await w.signed("reprice", SLOW);
  w.check("Change price reprices the listing to 9 NADO", rp.ok && rp.args[1] === 9n * NADO, rp.result);

  // 4. Take off sale: the title comes home
  await w.until("Take off sale", has("btnUnlist"), SLOW);
  await w.click("btnUnlist");
  await w.modal(true, null, SLOW);
  const ul = await w.signed("unlist", SLOW);
  w.check("Take off sale ends the listing", ul.ok, ul.result);
  const back = (await (await fetch(w.ORIGIN + "/exec/assets?holder=" + w.ADDR)).json()).assets || [];
  w.check("...and the title is back in the walker's wallet", back.some((a) => a.id === aid && a.balance === "1"), JSON.stringify(back));
  await w.until("the plot reads as mine again (Invite is back)", has("btnInvite"), SLOW);
} catch (e) {
  w.check("harness: " + (e.message || e), false,
    await w.evl(`(document.getElementById("hudPlot") || {}).textContent + " | " + (document.getElementById("hudPos") || {}).textContent + " | " + ((document.getElementById("alertBar") || {}).textContent || "")`).catch(() => ""));
}
await w.finish();

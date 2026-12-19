// Every action on the lend page, clicked as a person would and executed by the REAL lend contract (tests/_dapp_walk.mjs):
// a lender posts an offer, withdraws it and collects the principal back; a borrower takes someone's offer, repays it and
// collects the collateral; and a loan left past its deadline is closed by the "Close overdue loan" button.
//
// Why (2026-12-19): the lend page once had no working button for eight weeks (a swapped stickyInputs call threw at boot),
// and until this walk none of its six actions had been clicked by a test against the contract that judges them.
import { startWalk, realAddress } from "./_dapp_walk.mjs";

const w = await startWalk({ page: "lend", game: "lend", name: import.meta.url });
if (!w) process.exit(0);
const UNIT = 10_000n, DAY = 86400;
const LENDER = realAddress("cd");
const row = (id, act) => `#mine button[data-act="${act}"][data-id="${id}"], #market button[data-act="${act}"][data-id="${id}"]`;
const hasRow = (id, act) => `!!document.querySelector(${JSON.stringify(row(id, act))})`;
const sto = async () => (await w.state()).storage;
try {
  w.covers("offer", "cancel", "claim", "take", "repay", "default");
  await w.fund(LENDER, 1000n * 10n ** 10n);
  await w.signIn("lend");
  await w.load(`!!document.getElementById("btnOffer") && !document.getElementById("offerCard").classList.contains("hidden")`);

  // 1. LENDER: post an offer (100 lent for 20 interest against 150 collateral, 7 days)
  await w.set("oPrincipal", "100"); await w.set("oInterest", "20"); await w.set("oCollateral", "150"); await w.set("oDays", "7");
  await w.click("btnOffer");
  const off = await w.signed("offer");
  w.check("Post offer sends an offer the contract accepts", off.ok, off.result);
  const myId = Number(off.args[0]);
  w.check("...with the form's terms, in the contract's units", off.args[1] === 100 * 10 ** 6 && off.args[2] === 20 * 10 ** 6
    && off.args[3] === 150 * 10 ** 6 && off.args[4] === 7 * DAY && BigInt(off.value) === 100n * 10n ** 10n, JSON.stringify(off.args));

  // 2. ...withdraw it, and collect the principal back
  await w.until("the withdraw button on my own offer", hasRow(myId, "cancel"));
  await w.click(row(myId, "cancel"));
  const can = await w.signed("cancel");
  w.check("Withdraw offer cancels it", can.ok, can.result);
  await w.until("a Collect button for the returned principal", hasRow(myId, "claim"));
  await w.click(row(myId, "claim"));
  const cl1 = await w.signed("claim");
  w.check("Collect pays the withdrawn principal back", cl1.ok, cl1.result);
  w.check("...and nothing is left to collect", (await w.until("the Collect button to go (after the SDK's 20 s anti-flicker hold)", `!document.querySelector(${JSON.stringify(row(myId, "claim"))})`, 30000)) === true);

  // 3. BORROWER: someone else's offer, taken, repaid, and the collateral collected
  const offerBy = (id) => w.apply({ method: "offer", args: [id, 50 * 10 ** 6, 5 * 10 ** 6, 80 * 10 ** 6, DAY], value: 50n * 10n ** 6n * UNIT }, LENDER);
  const r2 = await offerBy(7001);
  w.check("(setup) another lender's offer is on the market", !/^(revert|skip)/.test(r2.result), r2.result);
  await w.until("Borrow this on that offer", hasRow(7001, "take"));
  await w.click(row(7001, "take"));
  const tk = await w.signed("take");
  w.check("Borrow this takes the offer, escrowing exactly the collateral", tk.ok && BigInt(tk.value) === 80n * 10n ** 6n * UNIT, tk.result);
  await w.until("Repay on my loan", hasRow(7001, "repay"));
  await w.click(row(7001, "repay"));
  await w.modal(true);
  const rp = await w.signed("repay");
  w.check("Repay (after the confirm) pays principal + interest", rp.ok && BigInt(rp.value) === 55n * 10n ** 6n * UNIT, rp.result);
  await w.until("Collect my collateral", hasRow(7001, "claim"));
  await w.click(row(7001, "claim"));
  const cl2 = await w.signed("claim");
  w.check("Collect returns the collateral to the borrower", cl2.ok, cl2.result);

  // 4. OVERDUE: a loan nobody repaid is closed by the button, after its deadline and not before
  await offerBy(7002);
  await w.until("Borrow this on the second offer", hasRow(7002, "take"));
  await w.click(row(7002, "take"));
  w.check("a second loan is taken", (await w.signed("take")).ok);
  await w.until("the loan shows as live", hasRow(7002, "repay"));
  w.check("no Close button while the loan is still running", !(await w.evl(hasRow(7002, "default"))));
  await w.advanceTime(DAY + 60);
  await w.until("Close overdue loan once its deadline has passed", hasRow(7002, "default"));
  w.check("...and Repay is gone (the contract refuses it from the deadline)", !(await w.evl(hasRow(7002, "repay"))));
  await w.click(row(7002, "default"));
  const df = await w.signed("default");
  w.check("Close overdue loan defaults it", df.ok, df.result);
  const s = await sto();
  w.check("the contract records loan 7002 as defaulted with the collateral owed to the lender",
    s.st && s.st["7002"] === 4 && s.lc && s.lc["7002"] === 80 * 10 ** 6, JSON.stringify(s).slice(0, 300));
} catch (e) { await w.abort(e); }
await w.finish();

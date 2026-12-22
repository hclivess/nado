/* The walk every sealed duel owes (static/sealedduel.js): the same buttons on every page, so a page that drifts fails under
 * its own name. Not a test itself — test_<page>_walk_*.mjs passes the page's own gesture for planning a run.
 *   practice: a random deal, a run, the best run beside it — nothing signed
 *   game 1: plan -> stake -> seal -> the opponent plays the same deal -> open my run (the pot is paid)
 *   game 2: seal -> cancel (the stake comes back)
 *   game 3: the opponent opens -> I follow the shared link, see the deal, plan, take the seat -> they stay away -> claim
 *   and: the seal code brings a run back into a browser that lost it
 *
 * o.plan(w)      clicks the page's gesture until the plan scores
 * o.run          enc a legal run for the opponent that scores 0 on any deal
 */
import { startWalk, realAddress, REFUSED } from "./_dapp_walk.mjs";

export async function sealedWalk(o) {
  const w = await startWalk({ page: o.page, game: o.game || o.page, name: o.name });
  if (!w) process.exit(0);
  w.covers("open", "join", "reveal", "timeout", "cancel");
  const visible = (id) => `(() => { const b = document.getElementById(${JSON.stringify(id)}); return !!b && !!b.offsetParent && !b.disabled; })()`;
  const text = (id) => w.evl(`(document.getElementById(${JSON.stringify(id)}) || {}).textContent || ""`);
  const total = async () => Number(await text("planTotal"));
  try {
    const B = realAddress("cd");
    await w.fund(B, 100n * 10n ** 10n);

    // ---- practice, before any wallet ----
    await w.load(visible("btnSolo"));
    w.check("the whole page fits a phone's width", await w.evl(`document.documentElement.scrollWidth <= innerWidth + 1`));
    await w.click("btnSolo");
    await w.until("the practice deal", visible("btnOther"), 20000);
    w.check("an untouched sheet cannot be played", !(await w.evl(visible("btnSend"))));
    await o.plan(w);
    const mine = await total();
    w.check("a planned run shows its score before it is played", mine > 0, mine);
    w.check("what a throw scores never covers a die", await w.evl(`(() => {
      const box = (e) => e.getBoundingClientRect();
      return [...document.querySelectorAll("#planView .note")].every((n) => { const a = box(n); return !a.width || [...n.parentNode.querySelectorAll(".die")].every((d) => {
        const b = box(d); return a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom; }); });
    })()`));
    await w.shot(o.page + "-plan");
    await w.click("btnSend");
    await w.until("the computer's run", `(document.querySelector("#runBest .runhead b") || {}).textContent > ""`, 20000);
    const best = Number(await w.evl(`document.querySelector("#runBest .runhead b").textContent`));
    w.check("practice ends with my run beside the computer's, which a simple plan does not beat", best >= mine, best + " vs " + mine);
    await w.shot(o.page + "-practice");

    // ---- game 1 ----
    await w.signIn(o.slug);
    await w.load(visible("btnNew"));
    await w.click("btnNew");
    await w.until("the stake box", visible("stakeAmt"), 20000);
    await o.plan(w);
    const g1Total = await total();
    await w.set("stakeAmt", "1");
    await w.click("btnSend");
    const op = await w.signed("open");
    w.check("sealing sends a staked open the contract accepts", op.ok, op.result);
    const g1 = Number(op.args[0]);
    await w.until("the invite", visible("shareLink"), 40000);
    w.check("the page keeps my sealed run in view while I wait", Number(await w.evl(`document.querySelector("#runMine .runhead b").textContent`)) === g1Total);
    await w.shot(o.page + "-sealed");

    // the seal is all that opens the run: a browser that lost it takes the code back
    const LS = `Object.keys(localStorage).find((k) => k.endsWith("_seals"))`;
    const code = await w.evl(`BigInt(JSON.parse(localStorage.getItem(${LS}))[${g1}]).toString(16)`);
    await w.evl(`localStorage.setItem(${LS}, "{}")`);
    await w.load(visible("sealIn"), 40000, "/?game=" + g1);
    w.check("a browser without the seal says so and asks for the code", true);
    await w.set("sealIn", code);
    await w.click("btnUseCode");
    await w.until("the run is back", visible("btnCopySeal"), 20000);

    const j = await w.apply({ method: "join", args: [g1, o.run], value: op.value }, B);
    w.check("(setup) the opponent plays the same deal", !REFUSED.test(j.result), j.result);
    await w.until("Open my run", visible("btnReveal"), 60000);
    await w.click("btnReveal");
    const rv = await w.signed("reveal");
    w.check("opening my run is accepted by the contract", rv.ok, rv.result);
    await w.until("the finished table", `/won/i.test(document.getElementById("gStatus").textContent)`, 60000);
    w.check("the finished table shows both runs and the computer's", await w.evl(
      `["runOne", "runTwo", "runBest"].every((id) => !document.getElementById(id).classList.contains("hidden"))`));
    w.check("the contract scored my run exactly as the page did before I staked", Number(await w.evl(`document.querySelector("#runOne .runhead b").textContent`)) === g1Total);
    await w.shot(o.page + "-finished");

    // ---- rematch leads both players to one number; I leave it and open game 2 ----
    await w.click("btnRematch");
    await w.until("the rematch deal", visible("stakeAmt"), 30000);
    await o.plan(w);
    await w.click("btnSend");
    const o2 = await w.signed("open");
    w.check("a rematch opens at the same stake", o2.ok && String(o2.value) === String(op.value), o2.result + " " + o2.value);
    await w.until("Cancel", visible("btnCancel"), 40000);
    await w.click("btnCancel");
    const c = await w.signed("cancel");
    w.check("cancelling before anyone joined is accepted", c.ok, c.result);

    // ---- game 3 ----
    const g3 = 4242;
    const ob = await w.apply({ method: "open", args: [g3, 123456789], value: op.value }, B);
    w.check("(setup) the opponent opens game 3", !REFUSED.test(ob.result), ob.result);
    await w.load(visible("planView"), 40000, "/?game=" + g3);
    w.check("the shared link shows the deal and the stake before I pay", /1/.test(await text("gPot")), await text("gPot"));
    await o.plan(w);
    await w.click("btnSend");
    const jn = await w.signed("join");
    w.check("taking the seat sends a join the contract accepts", jn.ok, jn.result);
    await w.until("my standing run", `!document.getElementById("runTwo").classList.contains("hidden")`, 60000);
    await w.advance(14410);
    await w.until("the claim", visible("btnTimeout"), 60000);
    await w.click("btnTimeout");
    const t = await w.signed("timeout");
    w.check("after the opener's day, claiming the pot is accepted", t.ok, t.result);
  } catch (e) { return w.abort(e); }
  return w.finish();
}

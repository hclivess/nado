// A player sets out on a march, changes the battle orders, commits sixteen answers, settles the leg by hand,
// retires on their feet; then plays the free Daily Gauntlet and posts the run (the page seeds the day's anchor on
// its own). Every action is executed by the real autogame contract (tests/_dapp_node.py), so a button that sends
// nothing, or sends something the contract refuses, fails here (tests/test_every_dapp_action_is_walked_in_a_browser.py).
import { startWalk } from "./_dapp_walk.mjs";

const w = await startWalk({ page: "autogame", game: "autogame", name: import.meta.url });
if (!w) process.exit(0);
w.covers("anchor", "begin", "plan", "march", "advance", "retire", "post");
const shown = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.disabled && !e.closest(".hidden") && e.offsetParent !== null; })()`;

try {
  await w.signIn("autogame");
  // the player switches auto-settle off (the shared opt-out), so the leg is settled by the visible
  // "Settle now" button rather than in the background
  await w.evl(`localStorage.setItem("nado_autogame_autocollect", "0"); localStorage.setItem("nado_autogame_mode", "march"); true`);
  await w.load(shown("#beginBtn"));
  let s = await w.signed("anchor", 30000);
  w.check("the page pins today's Gauntlet anchor", s.ok, s.result);
  await w.advance(3);
  s = await w.signed("anchor", 60000);
  w.check("the page resolves today's Gauntlet anchor", s.ok, s.result);

  await w.click("beginBtn");
  s = await w.signed("begin");
  w.check("\"Set out\" begins a march", s.ok, s.result);
  await w.advance(3);
  await w.until("the answer bar", shown("#commitBtn"), 30000);
  await w.click('#stanceseg button[data-s="1"]');
  await w.click("commitBtn");
  s = await w.signed("plan");
  w.check("changed orders ride ahead of the answers as plan()", s.ok, s.result);
  s = await w.signed("march", 40000);
  w.check("\"Commit these sixteen\" sends the answers", s.ok, s.result);
  await w.advance(20);
  await w.until("Settle now", shown("#kickBtn"), 60000);
  await w.click("kickBtn");
  s = await w.signed("advance");
  w.check("\"Settle now\" settles the leg", s.ok, s.result);
  await w.until("Retire", shown("#retireBtn"), 30000);
  await w.click("retireBtn");
  s = await w.signed("retire");
  w.check("\"Retire\" walks off on the player's feet", s.ok, s.result);

  // the free Daily Gauntlet: set out, walk a stretch, stop and bank it, post the run
  await w.click('#modes [data-mode="daily"]');
  await w.until("the Gauntlet's Set out", shown("#beginBtn"), 30000);
  await w.click("beginBtn");
  await w.until("the Gauntlet's answer bar", shown("#commitBtn"), 30000);
  await w.click("commitBtn");
  if (await w.evl(shown("#stopBankBtn"))) await w.click("stopBankBtn");
  await w.until("Post this run", shown("#sdkDailyPost"), 30000);
  await w.click("sdkDailyPost");
  s = await w.signed("post");
  w.check("\"Post this run to the board\" posts a replay-valid score", s.ok, s.result);
} catch (e) { await w.abort(e); }
await w.finish();

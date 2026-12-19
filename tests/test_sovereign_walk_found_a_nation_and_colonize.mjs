// A player founds a nation on the live Sovereign world and colonizes land from the build tab. Both are act()
// calls bound to the log length, executed by the real fixed-name "sovereign" contract (tests/_dapp_node.py), so a
// button that sends nothing, or an act carrying a stale ply the contract refuses, fails here
// (tests/test_every_dapp_action_is_walked_in_a_browser.py).
import { startWalk } from "./_dapp_walk.mjs";

const w = await startWalk({ page: "sovereign", game: "sovereign", name: import.meta.url });
if (!w) process.exit(0);
w.covers("act");
const shown = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.disabled && !e.closest(".hidden"); })()`;

try {
  await w.signIn("sovereign");
  await w.load(shown("#btnFound"));
  await w.click("btnFound");
  let s = await w.signed("act");
  w.check("\"Found my nation\" is accepted at the current ply", s.ok && s.args[2] === 0, JSON.stringify(s.args) + " " + s.result);
  await w.advance(2);
  await w.until("the colonize tile", `!!document.querySelector("[data-colonize]")`, 30000);
  await w.click("[data-colonize]");
  s = await w.signed("act");
  w.check("\"Colonize\" is accepted at the NEXT ply (the founding is counted)", s.ok && s.args[2] === 1, JSON.stringify(s.args) + " " + s.result);
} catch (e) { await w.abort(e); }
await w.finish();

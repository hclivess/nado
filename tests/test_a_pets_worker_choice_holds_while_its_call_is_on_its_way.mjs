/* A worker picked for a building stays picked while its staff call is on its way — the list never snaps back.
 *
 * Why (2026-12-19, a player: "switching this fights back and feels very angrying"): the homestead list was rebuilt
 * from the chain every 3 s refresh, and until a block carried the staff call the chain still said nobody, so each
 * refresh re-selected "— nobody —" under the player (and closed the picker if it was open).
 * Run: node tests/test_a_pets_worker_choice_holds_while_its_call_is_on_its_way.mjs
 */
import { startWalk, eggPrice } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
if (!w) process.exit(0);
const FEE = 10 ** 10, BFEE = 5 * 10 ** 9, BID = 777;
const sel = () => w.evl(`(() => { const s = document.querySelector('.bStaff[data-b="${BID}"]'); return s ? { v: s.value, opts: [...s.options].map((o) => o.value) } : null; })()`);
try {
  const pids = [101, 102, 103, 104, 105, 106, 107, 108];
  for (const pid of pids) await w.apply({ method: "mint", args: [pid], value: eggPrice(pid) });
  await w.advance(4);
  for (const pid of pids) await w.apply({ method: "hatch", args: [pid] });
  let built = null;
  for (const pid of pids) { for (let t = 0; t < 5 && !built; t++) {
    const r = await w.apply({ method: "build", args: [BID, t, pid], value: BFEE }); if (/-> ok/.test(r.result || "")) built = { pid, t }; } if (built) break; }
  if (!built) throw new Error("no pet could raise a building");
  await w.advance(1);
  await w.signIn();
  await w.load(`!!document.querySelector('.bStaff[data-b="${BID}"]')`);
  const s0 = await sel();
  const want = s0.opts.find((v) => v !== s0.v);
  w.check("the building offers another choice of worker", !!want, JSON.stringify(s0));
  w.hold = true;
  await w.evl(`(() => { const s = document.querySelector('.bStaff[data-b="${BID}"]'); s.focus(); s.value = ${JSON.stringify(want)}; s.dispatchEvent(new Event("change")); return true; })()`);
  for (let i = 0; i < 50 && !w.signs.some((x) => x.method === "staff"); i++) await new Promise((r) => setTimeout(r, 300));
  const st = w.signs.find((x) => x.method === "staff");
  w.check("the pick sends a staff call", !!st && st.held, JSON.stringify(st && st.args));
  await new Promise((r) => setTimeout(r, 10000));   // three refreshes while no block has carried it
  const s1 = await sel();
  w.check("the picked worker is still shown after three refreshes", s1 && s1.v === want, JSON.stringify({ want, s1 }));
  w.hold = false;
  await w.apply({ method: "staff", args: [BID, Number(want)] });
  await w.advance(1);
  await new Promise((r) => setTimeout(r, 7000));
  const s2 = await sel();
  w.check("...and stays on it once a block carries the call", s2 && s2.v === want, JSON.stringify({ want, s2 }));
} catch (e) { await w.abort(e); }
await w.finish();

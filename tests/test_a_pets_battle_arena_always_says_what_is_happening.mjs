/* A pets battle arena always says what is happening — never just its number and "VS".
 *
 * Why (2026-12-19, a player: "wtf is this it is empty Battle #991608533 VS"): the chain had no such battle. The page
 * opened the arena on the wallet's return whether or not the challenge was signed, and an arena for a battle not on-chain
 * showed only its number. Now a declined challenge opens no arena, one still landing stages its two pets and says it is
 * on its way, one that never landed says so (nothing staked, nothing moved) and offers Close.
 * Run: node tests/test_a_pets_battle_arena_always_says_what_is_happening.mjs
 */
import { startWalk, realAddress, eggPrice } from "./_dapp_walk.mjs";
const w = await startWalk({ page: "pets", game: "pets", name: import.meta.url });
if (!w) process.exit(0);
const MINE = 111111, THEIRS = 222222, FEE = 10 ** 10;
const arena = () => w.evl(`(() => { const c = document.getElementById("arenaCard"); const g = (i) => (document.getElementById(i) || {}).textContent || "";
  return { shown: !!c && !c.classList.contains("hidden"), id: g("arenaId"), l: g("arenaLName"), r: g("arenaRName"), verdict: g("arenaVerdict"), hint: g("arenaHint"),
           close: !!document.getElementById("btnCloseArena") }; })()`);
try {
  for (const pid of [MINE, THEIRS]) { const r = await w.apply({ method: "mint", args: [pid], value: eggPrice(pid) }); if (!/-> ok/.test(r.result || "")) throw new Error("mint " + r.result); }
  await w.advance(4);
  for (const pid of [MINE, THEIRS]) await w.apply({ method: "hatch", args: [pid] });
  await w.apply({ method: "transfer", args: [THEIRS, realAddress("cd")] });   // the rival's pet
  await w.advance(1);
  await w.signIn();
  await w.load(`!!document.querySelector('[data-pet="${THEIRS}"]')`);

  // 1. the player declines the challenge in the wallet: no arena opens for a battle that will never exist
  await w.evl(`document.querySelector('[data-pet="${THEIRS}"]').click(); true`);
  await w.until("the fight panel", `!!document.getElementById("btnChallenge") && document.getElementById("btnChallenge").offsetParent !== null`);
  await w.set("myPetSel", String(MINE)); await w.set("stakeAmt", "0");
  w.decline = true;
  await w.click("btnChallenge");
  const s = await w.until("the challenge request", `true`).then(async () => { for (let i = 0; i < 50 && !w.signs.some((x) => x.method === "challenge"); i++) await new Promise((r) => setTimeout(r, 300)); return w.signs.find((x) => x.method === "challenge"); });
  w.check("the challenge reached the wallet, which declined it", !!s && s.declined, JSON.stringify(s));
  await new Promise((r) => setTimeout(r, 4000));
  if (!(await w.evl(`!!document.getElementById("btnMint")`))) await w.load(`!!document.getElementById("btnMint")`);
  const a1 = await arena();
  w.check("a declined challenge opens no arena", !a1.shown, JSON.stringify(a1));
  w.check("...and leaves no battle secret behind", await w.evl(`Object.keys(JSON.parse(localStorage.getItem("nado_pets_bsec") || "{}")).length === 0`));
  w.decline = false;

  // 2. a challenge still landing: its two pets are staged and the arena says it is on its way
  const open = async (bid, ts) => {
    await w.evl(`localStorage.setItem("nado_pets_bsec", JSON.stringify({ "${bid}": { s: "7", side: "a", ts: ${ts}, pa: "${MINE}", pb: "${THEIRS}" } })); location.href = "/?battle=${bid}"; true`);
    await new Promise((r) => setTimeout(r, 1500));
    await w.until("the arena", `(() => { const c = document.getElementById("arenaCard"); return !!c && !c.classList.contains("hidden") && !!document.getElementById("arenaVerdict").textContent; })()`, 30000).catch(() => null);
    await w.until("the pets loaded", `!!document.querySelector('[data-pet="${THEIRS}"]')`, 30000).catch(() => null);
    await new Promise((r) => setTimeout(r, 1000));
    return arena();
  };
  const a2 = await open(424242, Date.now());
  w.check("a challenge on its way stages both pets", a2.shown && !!a2.l && !!a2.r, JSON.stringify(a2));
  w.check("...and says it is on its way", /on its way/.test(a2.verdict), a2.verdict);

  // 3. one that never landed says so, and the arena can be closed
  const a3 = await open(434343, Date.now() - 10 * 60 * 1000);
  w.check("a challenge that never landed says nothing was staked", /did not reach the chain/.test(a3.verdict), a3.verdict);
  await w.click("btnCloseArena");
  w.check("Close puts the arena away", !(await arena()).shown);

  // 4. a battle id this browser knows nothing about still explains itself
  await w.evl(`localStorage.removeItem("nado_pets_bsec"); location.href = "/?battle=991608533"; true`);
  await new Promise((r) => setTimeout(r, 1500));
  await w.until("the arena hint", `!!document.getElementById("arenaHint").textContent`, 30000).catch(() => null);
  const a4 = await arena();
  w.check("an unknown battle id says where it is, not just its number and VS", a4.shown && !!(a4.hint || a4.verdict), JSON.stringify(a4));
} catch (e) { await w.abort(e); }
await w.finish();

/*
 * autociv_cup_verify.mjs: who won yesterday's place in the AutoCiv cup, for the faucet distributor.
 *
 * Nothing of AutoCiv is on the chain: its server plays every match itself (the players only send orders), so it is the
 * judge, and this asks the one that runs on this host. It counts a match for the cup only when everybody in it was signed
 * in with a wallet of their own and registered with a device, and answers this question only to its own host.
 * INVARIANT: registration is asked again here. It is what keeps one person with many free addresses from filling the table.
 *
 * Prints ONE JSON line: [[address, rating], …], best first.
 * Usage: node tests/autociv_cup_verify.mjs <ignored> <utcDay> [nodeUrl]      env AUTOCIV_URL = the game's server
 */
const [, dayArg, l1 = "http://127.0.0.1:9173"] = process.argv.slice(2), game = process.env.AUTOCIV_URL || "http://127.0.0.1:8793", PLACES = 5;
const get = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };

const rows = [];
for (const { address, rating } of await get(`${game}/api/cup?day=${Number(dayArg)}`)) {
  if (rows.length === PLACES) break;
  if ((await get(`${l1}/mining_status?address=${encodeURIComponent(address)}`)).registered_present) rows.push([address, rating]);
}
console.log(JSON.stringify(rows));

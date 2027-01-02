/*
 * mathsword_daily_verify.mjs — the faucet distributor's replay oracle for Math Sword's battle of the day.
 *
 * The game has its own repository, so the rules are read from the page as it is published on this host: the day is judged by
 * exactly the code its players used. Each battle belongs to one address (the day's luck is drawn from day AND address), so
 * moves copied from someone else end elsewhere and do not rank.
 * INVARIANT: only accounts registered with a device rank. An entry costs a network fee and nothing else, so without this one
 * person could fill all five places from five fresh addresses.
 *
 * Prints ONE JSON line: [[address, experience], …], best first.
 * Usage: node tests/mathsword_daily_verify.mjs <cid> <utcDay> [execUrl] [nodeUrl]      env MATHSWORD_PAGE = the published page
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";

const [cid, dayArg, exec = "http://127.0.0.1:9273", l1 = "http://127.0.0.1:9173"] = process.argv.slice(2);
const page = process.env.MATHSWORD_PAGE || "/var/www/mathsword", PLACES = 5;
const version = /src="(src[^"/]*)\/main\.js"/.exec(readFileSync(path.join(page, "index.html"), "utf8"))[1];
const { honest } = await import(pathToFileURL(path.join(page, version, "chain.js")));
const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };

const day = new Date(Number(dayArg) * 864e5).toISOString().slice(0, 10), rows = [];
for (const { who, exp } of honest((await get(`${exec}/exec/contract?ns=default&cid=${cid}&provisional=1`)).storage || {}, day)) {
  if (rows.length === PLACES) break;
  if ((await get(`${l1}/mining_status?address=${encodeURIComponent(who)}`)).registered_present) rows.push([who, exp]);
}
console.log(JSON.stringify(rows));

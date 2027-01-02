/* The oracle of AutoCiv's daily prize keeps the game server's order, leaves out accounts without a live registration, stops at
   five, and fails (so nobody is paid) when either server does not answer. Fake servers; no chain and no real game. */
import assert from "node:assert";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const serve = (answer) => new Promise((ok) => {
  const s = createServer((q, r) => { const a = answer(new URL(q.url, "http://x")); r.statusCode = a === null ? 500 : 200; r.end(JSON.stringify(a)); });
  s.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
});
const run = (game, node) => new Promise((ok) => execFile(process.execPath, [join(here, "autociv_cup_verify.mjs"), "autociv", "20455", node],
  { env: { ...process.env, AUTOCIV_URL: game } }, (e, out) => ok({ failed: !!e, out: out.trim() })));

const people = ["a", "b", "gone", "c", "d", "e", "f"].map((address, i) => ({ address, name: "n", rating: 40 - i }));
let asked = "", up = true;
const game = await serve((u) => { asked = u.pathname + u.search; return people; });
const node = await serve((u) => (up ? { registered_present: u.searchParams.get("address") !== "gone" } : null));
try {
  const r = await run(game.url, node.url);
  assert.equal(asked, "/api/cup?day=20455");
  assert.deepEqual(JSON.parse(r.out), [["a", 40], ["b", 39], ["c", 37], ["d", 36], ["e", 35]]);
  console.log("PASS five best registered players, in the server's order");
  up = false; assert.ok((await run(game.url, node.url)).failed);
  assert.ok((await run("http://127.0.0.1:1", node.url)).failed);
  console.log("PASS nobody is named when a server does not answer");
  const job = readFileSync(join(here, "../scripts/operator/_faucet_rewards.py"), "utf8");
  assert.match(job, /\(15, "autociv", "autociv-cup"\)/); assert.match(job, /"autociv-cup": \["tests\/autociv_cup_verify\.mjs"\]/);
  console.log("PASS the payout job runs the oracle for number 15");
} finally { game.close(); node.close(); }

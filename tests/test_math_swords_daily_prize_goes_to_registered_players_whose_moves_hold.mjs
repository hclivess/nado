/* The prize oracle of Math Sword: it judges with the published page's own rules, ranks best first, pays no address without a
 * registered device, no more than five, and answers with an error (so nobody is paid) when a source is missing. */
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

let bad = 0; const check = (name, ok, more = "") => { console.log((ok ? "PASS  " : "FAIL  ") + name + (ok ? "" : "  " + more)); if (!ok) bad++; };
const page = mkdtempSync(path.join(tmpdir(), "nado-test-mathsword-"));
process.on("exit", () => rmSync(page, { recursive: true, force: true }));
mkdirSync(path.join(page, "src-new")); mkdirSync(path.join(page, "src-old"));
writeFileSync(path.join(page, "package.json"), '{"type":"module"}');
writeFileSync(path.join(page, "index.html"), '<link href="src-new/style.css"><script type="module" src="src-new/main.js"></script>');
// A stand-in for the game's rules: an entry holds when its moves say what it claims. Older versions must not be asked.
writeFileSync(path.join(page, "src-new", "chain.js"), `export const honest = (sto, day) => day !== "2027-01-02" ? [] : Object.keys(sto.escore)
  .filter((i) => sto.escore[i] === sto.ew0[i]).map((i) => ({ who: sto.eaddr[i], exp: sto.escore[i] })).sort((a, b) => b.exp - a.exp);`);
writeFileSync(path.join(page, "src-old", "chain.js"), "export const honest = () => [{ who: 'old', exp: 1 }];");

const claims = [["a", 50, 50], ["nodevice", 90, 90], ["liar", 999, 3], ["b", 70, 70], ["c", 60, 60], ["d", 40, 40], ["e", 30, 30], ["f", 20, 20]];
const col = (k) => Object.fromEntries(claims.map((c, i) => [i, c[k]]));
let down = false;
const server = createServer((q, r) => {
  const u = new URL(q.url, "http://x"), who = u.searchParams.get("address");
  if (who && down) { r.statusCode = 503; return r.end(); }
  r.end(JSON.stringify(who ? { registered_present: who !== "nodevice" } : { storage: { eaddr: col(0), escore: col(1), ew0: col(2) } }));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const at = `http://127.0.0.1:${server.address().port}`, oracle = new URL("./mathsword_daily_verify.mjs", import.meta.url).pathname;
const run = (day, env = {}) => new Promise((done) => execFile("node", [oracle, "cid", String(day), at, at], { env: { ...process.env, MATHSWORD_PAGE: page, ...env } },
  (e, out) => done({ code: e ? 1 : 0, rows: e ? null : JSON.parse(out.trim().split("\n").at(-1)) })));
const day = Date.parse("2027-01-02T00:00:00Z") / 864e5;

const got = await run(day);
check("the five best registered players rank, best first; a false claim and an address without a device do not",
  JSON.stringify(got.rows) === JSON.stringify([["b", 70], ["c", 60], ["a", 50], ["d", 40], ["e", 30]]), JSON.stringify(got));
check("another day's board is its own", JSON.stringify((await run(day + 1)).rows) === "[]");
down = true;
check("a node that does not answer stops the payout, it does not pay unchecked addresses", (await run(day)).code === 1);
check("without the published page nobody is paid", (await run(day, { MATHSWORD_PAGE: path.join(page, "none") })).code === 1);
server.close();
process.exitCode = bad ? 1 : 0;

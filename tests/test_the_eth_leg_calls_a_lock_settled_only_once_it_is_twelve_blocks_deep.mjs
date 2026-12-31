// scripts/otc_eth_leg.mjs `show` is what the market maker reads before it publishes its secret. A lock in the newest block
// can still be reorged out, so `settled` must mean "was already there 12 blocks ago", and an unreadable past is NOT settled.
import http from "node:http";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
const LEG = fileURLToPath(new URL("../scripts/otc_eth_leg.mjs", import.meta.url));
const TIP = 1000, VALUE = 5000n;
let since = 0, held = VALUE, pastFails = false;
const w = (n) => BigInt(n).toString(16).padStart(64, "0");
const srv = http.createServer((q, r) => {
  let b = ""; q.on("data", (d) => b += d).on("end", () => {
    const { id, method, params } = JSON.parse(b), out = { jsonrpc: "2.0", id };
    if (method === "eth_blockNumber") out.result = "0x" + TIP.toString(16);
    else {
      const past = params[1] !== "latest", at = past ? Number(params[1]) : TIP;
      if (past && pastFails) out.error = { code: -1, message: "no archive" };
      else out.result = "0x" + w(1) + w(2) + w(at >= since ? held : 0) + w(4) + w(0);
    }
    r.setHeader("content-type", "application/json"); r.end(JSON.stringify(out));
  });
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const show = () => new Promise((ok, no) => execFile("node", [LEG, "show", "--rpc", `http://127.0.0.1:${srv.address().port}`,
  "--htlc", "0x" + "11".repeat(20), "--hash", "ab".repeat(32), "--claimant", "0x" + "22".repeat(20), "--refundee", "0x" + "33".repeat(20),
  "--deadline", "2000000000", "--value", String(VALUE)], { timeout: 30000 }, (e, out) => e ? no(e) : ok(JSON.parse(out))));
let bad = 0;
const check = async (name, matches, settled) => {
  const s = await show(), good = s.matchesTerms === matches && s.settled === settled;
  console.log(`${good ? "ok  " : "FAIL"} ${name}`, good ? "" : JSON.stringify(s)); if (!good) bad++;
};
since = TIP; await check("a lock in the newest block matches but is not settled", true, false);
since = TIP - 11; await check("eleven blocks deep: not yet", true, false);
since = TIP - 12; await check("twelve blocks deep: settled", true, true);
pastFails = true; await check("a past that cannot be read is not settled", true, false);
pastFails = false; held = VALUE - 1n; await check("a lock that holds too little is neither", false, false);
srv.close();
if (bad) process.exit(1);
console.log("ALL PASS");

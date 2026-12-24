// A swap's amount is turned into token units with the token's own decimals. One failed read used to be remembered as
// "18 decimals" for the rest of the visit, so a 6-decimal token would have been sized wrong afterwards.
// Run: node tests/test_a_token_whose_details_could_not_be_read_is_asked_again_never_guessed.mjs
import { readFileSync } from "fs";
const src = readFileSync(new URL("../static/dex.js", import.meta.url), "utf8");
let bad = 0;
const ok = (n, c, d) => { if (!c) bad++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(d)); };
const a = src.indexOf("async function ethTokenMeta("), b = src.indexOf("\n}", a) + 2;
let up = false, renders = 0;
const word = (n) => "0x" + n.toString(16).padStart(64, "0");
const env = { erc20Names: {}, render: () => renders++, ethProv: () => true, erc20Abi: { decimals: () => "d", symbol: () => "s" },
  ethReq: async (m, [c]) => { if (!up) throw new Error("rpc down"); return c.data === "d" ? word(6) : "0x" + Buffer.from("USDC").toString("hex").padEnd(64, "0"); },
  erc20Meta: async () => { if (!up) throw new Error("rpc down"); return { symbol: "USDC", decimals: 6 }; } };
const make = () => new Function(...Object.keys(env), src.slice(a, b) + "\nreturn ethTokenMeta;")(...Object.values(env));
for (const rpc of [undefined, "http://node"]) {
  for (const k of Object.keys(env.erc20Names)) delete env.erc20Names[k];
  const f = make(), t = "0x" + "ab".repeat(20);
  up = false; renders = 0;
  const m = await f(t, rpc);
  ok("a failed read says so, and is not remembered", m.unread === true && !Object.keys(env.erc20Names).length && !renders, [m, renders]);
  up = true;
  const n = await f(t, rpc);
  ok("the next call reads the real decimals", n.decimals === 6 && n.symbol === "USDC" && !n.unread, n);
}
ok("both places that size a lock refuse an unread token", (src.match(/\.unread\) return alertBar\(LT\("tokUnread"/g) || []).length === 2);
console.log(bad ? `${bad} FAILURES` : "ALL PASS"); process.exit(bad ? 1 : 0);

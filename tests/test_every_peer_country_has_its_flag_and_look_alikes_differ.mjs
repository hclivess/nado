/*
 * Every country the explorer shows a peer in has its drawn flag, and flags that share their stripes differ (operator
 * 2026-12-15: "slovenia has no flag in the explorer" — three peers there, and SI was not in the table, so it fell back to
 * a two-letter badge). Pinned:
 *   - SI is drawn, and every country a relay has recorded peers in (the codes below, measured 2026-12-15) is drawn;
 *   - Slovenia, Slovakia and Russia share white-blue-red stripes, so SI and SK carry their coats of arms and none of the
 *     three draws the same picture.
 * Run: node tests/test_every_peer_country_has_its_flag_and_look_alikes_differ.mjs
 */
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { flagSvg } = await import(pathToFileURL(join(root, "static", "flags.js")).href);
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const seen = ["NL", "IT", "US", "SI", "FR", "DE", "CZ", "SK", "GB"];
const undrawn = seen.filter((cc) => !flagSvg(cc));
ok(!undrawn.length, `every country with peers is drawn, not a letter badge ${undrawn}`);
ok(/#FFDD00/.test(flagSvg("SI")) && /fill="#0000FF" stroke="#F00"/.test(flagSvg("SI")), "Slovenia carries its shield: blue edged red, three gold stars");
const [si, sk, ru] = ["SI", "SK", "RU"].map(flagSvg);
ok(si !== ru && sk !== ru && si !== sk, "Slovenia, Slovakia and Russia — one set of stripes — draw three different flags");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

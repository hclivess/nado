// Land learns who owns every plot in view from the ONE title list, not from one request per plot (#150). The page's own
// holderOf is lifted out of static/land.js and run against a counting stand-in for the exec node.
import { readFileSync } from "node:fs";
let bad = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  " + d)); if (!ok) bad++; };
const src = readFileSync(new URL("../static/land.js", import.meta.url), "utf8");
const a = src.indexOf("async function holderOf(plot) {"), b = src.indexOf("\nconst listingCache", a);
check("holderOf is found in land.js", a > 0 && b > a);
const MARKET = "b".repeat(32), OWNER = "a".repeat(49);
const titles = new Map(), reads = [];
const getJSON = async (p) => { reads.push(p); return { holders: { zero: "0", [OWNER]: "1" } }; };
const listingsOf = async () => ({ l_asset: { 7: "aid3" }, l_left: { 7: 1 }, l_price: { 7: 500 }, l_seller: { 7: OWNER } });
const holderOf = new Function("titles", "getJSON", "listingsOf", src.slice(a, b) + "\nreturn holderOf;")(titles, getJSON, listingsOf);
for (let i = 0; i < 98; i++) titles.set(i, { aid: "x" + i, holder: null, owner: OWNER });
const got = await Promise.all([...titles.keys()].map(holderOf));
check("98 plots in view know their owners", got.every((h) => h === OWNER));
check("and not one request was made for them", reads.length === 0, reads.length);
titles.set(200, { aid: "aid3", holder: null, owner: MARKET });
await holderOf(200);
check("a plot held by the market is still shown for sale", titles.get(200).sale && titles.get(200).sale.price === 500n);
titles.set(201, { aid: "aid4", holder: "old", owner: null });
check("a title nobody holds has no owner, and is not asked for again", (await holderOf(201)) === null && reads.length === 0);
titles.set(202, { aid: "aid5", holder: null });
check("an exec node that leaves the owner out is still asked", (await holderOf(202)) === OWNER && reads.length === 1);
// every refresh must carry the new owner over, or a sold plot keeps its old name for as long as the page is open
const refresh = src.slice(src.indexOf("async function refreshTitles() {"), a);
check("a refresh replaces the owner of a title already known", /t\.owner = a\.owner/.test(refresh) && /owner: a\.owner/.test(refresh));
process.exit(bad ? 1 : 0);

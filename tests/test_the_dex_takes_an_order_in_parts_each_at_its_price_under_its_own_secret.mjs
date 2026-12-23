/*
 * The DEX takes a cross-chain order in parts, each part at the order's price and under a secret of its own (#236 — an order
 * was taken whole only: "You pay 10 NADO" against a 50 NADO ask matched nothing). The contract (execnode/games/otc.py
 * fill_part / arm) checks a part's SIZE and nothing can lock against a part until its maker arms it with a fresh secret;
 * the part's PRICE it cannot check (the foreign amount is a string the VM only digests), so the pages carry it:
 *   - a part is at least PART_MIN (0.1 NADO, the contract's own constant) and leaves nothing or at least PART_MIN;
 *   - the taker's page states the part's foreign amount at the order's price, rounded in the MAKER's favour (an ASK's taker
 *     pays it: up; a BID's maker pays it: down), exact in BigInt, never a float;
 *   - the maker's page arms a part only when that amount holds the price (otcPartFair) — one unit under is refused;
 *   - the trade form takes the book order by order, best price first, and the last order only in part;
 *   - the calls: a whole take stays `fill`, a part is `fill_part` under a fresh id, `arm` sends the part's own SHA-256 and
 *     VM image, and every money step of an unarmed part is refused on the page.
 * Run: node tests/test_the_dex_takes_an_order_in_parts_each_at_its_price_under_its_own_secret.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "static", "dex.js"), "utf8"), py = readFileSync(join(root, "execnode", "games", "otc.py"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };
const { toUnitsDec, fromUnitsDec } = await import(pathToFileURL(join(root, "static", "ethsign.js")).href);

const OTC_ASK = 1, OTC_BID = 2, OTC_INTRA = 3, R = 10000000000n;
const env = { OTC_ASK, toUnitsDec, fromUnitsDec, tokAddrOf: (od) => od.tok || null, erc20Names: { "0xusdc": { dec: 6 } } };
const H = new Function(...Object.keys(env), cut("const PART_MIN = ", "// ---- the ETHEREUM leg")
  + "return { PART_MIN, otcRem, otcArmed, otcPartSize, otcPartF, otcPartFair };")(...Object.values(env));
const ord = (o, kind, nadoRaw, wamt, x = {}) => Object.assign({ o, kind, namtRaw: nadoRaw, wamt: String(wamt), taken: 0n, parent: 0, hvm: "0", st: 1 }, x);

// 1. the size rule is the contract's
const pyMin = 10n ** BigInt((py.match(/^PART_MIN = 10 \*\* (\d+)/m) || [])[1] || 99);
ok(H.PART_MIN === pyMin && H.PART_MIN === R / 10n, `the page's PART_MIN is the contract's: 0.1 NADO (${H.PART_MIN} raw, otc.py ${pyMin})`);
const A = ord(1, OTC_ASK, 50n * R, "0.0335", { taken: 20n * R });
ok(H.otcRem(A) === 30n * R, "what is left of an order taken in parts is namt - taken");
ok(H.otcPartSize(A, 40n * R) === 30n * R && H.otcPartSize(A, 10n * R) === 10n * R, "a want over the rest takes the rest; a want inside it is taken as asked");
ok(H.otcPartSize(A, R / 20n) === 0n, "a want under 0.1 NADO takes nothing");
ok(H.otcPartSize(A, 30n * R - R / 20n) === 30n * R - H.PART_MIN, "a want that would leave under 0.1 NADO is trimmed to leave exactly 0.1");
ok(H.otcPartSize(ord(2, OTC_ASK, R / 10n + R / 20n, "1"), R / 10n) === 0n, "an order of 0.15 NADO is taken whole or not at all (no part leaves 0.1 behind)");

// 2. the price, exact and in the maker's favour
ok(H.otcPartF(A, 50n * R) === "0.0335", "the whole order is its posted amount, untouched");
ok(H.otcPartF(A, 10n * R) === "0.0067", "10 of 50 NADO at 0.0335 ETH is 0.0067 ETH exactly");
const odd = ord(3, OTC_ASK, 3n * R, "0.00000001");
ok(H.otcPartF(odd, R) === "0.00000001", "an ASK part that does not divide rounds UP: the taker pays the maker's last unit (1/3 of 1e-8 -> 1e-8)");
ok(H.otcPartF(Object.assign({}, odd, { kind: OTC_BID }), R) === "0", "a BID part that does not divide rounds DOWN: the maker never pays over the price");
ok(H.otcPartF(ord(4, OTC_ASK, 3n * R, "10", { tok: "0xUSDC" }), R) === "3.333334", "a token part is stated in the token's own decimals (USDC: 6), rounded up for an ask");
ok(!/Number\(|parseFloat|\*\s*1e/.test(cut("function otcPartF(", "// a part's stated")), "the part's amount is BigInt arithmetic, no float on the way");

// 3. the maker's check before arming
const P = (x, wamt, n) => ord(9, x.kind, n, wamt, { parent: x.o, st: 2 });
ok(H.otcPartFair(P(A, "0.0067", 10n * R), A), "a part at exactly the price is fair");
ok(!H.otcPartFair(P(A, "0.00669999", 10n * R), A), "an ASK part 1e-8 ETH under the price is refused");
ok(H.otcPartFair(P(A, "0.007", 10n * R), A), "an ASK part over the price is fair (the maker gets more)");
const B = ord(5, OTC_BID, 50n * R, "0.0335");
ok(H.otcPartFair(P(B, "0.0067", 10n * R), B) && !H.otcPartFair(P(B, "0.00670001", 10n * R), B), "a BID part over the price is refused (the maker would pay more)");
ok(!H.otcPartFair(P(A, "0", 10n * R), A) && !H.otcPartFair(P(A, "1", 10n * R), null), "a zero amount, or a part whose order is unknown, is never armed");
ok(H.otcPartFair(P(A, H.otcPartF(A, 7n * R + 3n), 7n * R + 3n), A), "whatever the taker's page states, the maker's page accepts (rounding agrees)");
ok(!H.otcArmed(ord(6, OTC_ASK, R, "1", { parent: 1, hvm: "0" })) && H.otcArmed(ord(6, OTC_ASK, R, "1", { parent: 1, hvm: "77" }))
  && H.otcArmed(ord(7, OTC_ASK, R, "1")), "a part is armed once its VM hashlock is set; an order posted whole always is");

// 4. the trade form takes the book best price first, the last order in part
const book = [ord(10, OTC_ASK, 10n * R, "0.01"), ord(11, OTC_ASK, 10n * R, "0.01", { taken: 2n * R }), ord(12, OTC_ASK, 10n * R, "0.02")];
const vals = { otcKind: "2", otcNado: "15", otcPx: "0.001" };   // the field reads coin per NADO (#258)
const menv = { $: (id) => (id in vals ? { value: vals[id] } : null), otcNum: (id) => Number(vals[id]), otcPxNado: () => 1 / Number(vals.otcPx), otcOrders: () => book, OTC_INTRA, OTC_ASK,
  mktKeyOf: () => "eth", xsel: "eth", otcLeft: () => 100, dapp: { me: null }, otcRem: H.otcRem, otcPartSize: H.otcPartSize, otcPartF: H.otcPartF,
  otcPrice: (od) => Number(od.namtRaw) / 1e10 / Number(od.wamt), nadoToRaw: (s) => String(BigInt(Math.round(Number(s) * 1e10))) };
const otcMatch = new Function(...Object.keys(menv), cut("function otcMatch(", "const otcNice") + "return otcMatch;")(...Object.values(menv));
const m = otcMatch();
ok(m.take.map((x) => [x.o, x.takeRaw]).join() === [[10, 10n * R], [11, 5n * R]].join() && m.n === 15 && Math.abs(m.f - 0.015) < 1e-12,
  `15 NADO at 1000 a coin takes #10 whole and 5 of the 8 left on #11, and not #12 (500 a coin): ${m.take.map((x) => x.o + ":" + x.takeRaw)}`);
vals.otcNado = "0.05";
ok(otcMatch().take.length === 0, "a want under 0.1 NADO takes nothing from the book");

// 5. the calls and the guard, as the page makes them
const fa = cut('data-otc="fillask"', "confirmText: LT(\"fill\"");
ok(/const partial = od\.taken > 0n \|\| n < od\.namtRaw;/.test(js) && /const k = partial \? randId\(\) : o;/.test(js),
  "a part gets a fresh id; only the whole of an untouched order keeps the order's");
ok(/dapp\.call\("fill", \[o, myf, fref\]/.test(js) && /dapp\.call\("fill_part", \[o, k, n, myf, fref, fam\]/.test(js),
  "a whole take is still fill; a part is fill_part(order, part, NADO, address, foreign ref, foreign amount)");
const arm = cut("async function otcArm(", "let _autoBusy");
ok(/if \(!otcPartFair\(od, /.test(arm) && arm.indexOf("otcSaveRec(od.o") < arm.indexOf('dapp.call("arm"')
  && /dapp\.call\("arm", \[od\.o, await sha256Hex\(sHex\), \.\.\.otcVmParts\(sHex\)\]/.test(arm),
  "arm: only a fair part, its fresh secret saved under the PART's id before the call, then its own SHA-256 and VM image");
ok(/if \(od\.parent && od\.maker === dapp\.me && od\.st === 2 && !otcArmed\(od\) && otcLeft\(od\) > 0\) await otcArm\(od\);/.test(js),
  "the maker's page arms the parts taken from its orders by itself, as it claims and settles");
const guard = (js.match(/if \(od\.parent && !otcArmed\(od\) && \/\^\(([a-z|]+)\)\$\/\.test\(what\)\)\n\s*return alertBar\(LT\("partUnarmed"/) || [])[1] || "";
ok(["nadolock", "nadobind", "ethfund", "solfund", "btcsend", "ethclaim", "solclaim", "btcclaim", "nadoclaim", "settle"].every((a) => guard.split("|").includes(a)),
  "every money step on an unarmed part is refused on the page (nothing locks under a hashlock that does not exist yet)");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

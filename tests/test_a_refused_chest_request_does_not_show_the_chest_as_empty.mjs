// A chest the world server refuses to open or to move items in (out of reach, not your plot) answers with an error and no
// items. The page drew that as an EMPTY chest: the owner of a full one read that their things were gone (2026-12-23). The
// page's own handler runs here, cut from static/land.js, on the answers the server gives.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../static/land.js", import.meta.url), "utf8");
const from = src.indexOf('} else if (m.t === "chest") {'), to = src.indexOf("} else if (m.t ===", from + 10);
let fails = 0;
const ok = (c, what) => { console.log((c ? "ok   " : "FAIL ") + what); if (!c) fails++; };
ok(from > 0 && to > from, "the page has a chest handler");
const body = src.slice(from + '} else if (m.t === "chest") {'.length, to);
const run = (items, m) => {
  const chest = { plot: 7, box: [1, 2, 3], items }, said = [];
  let drawn = 0;
  new Function("chest", "m", "renderChest", "notify", body)(chest, { t: "chest", plot: 7, box: [1, 2, 3], ...m }, () => drawn++, (e) => said.push(e));
  return { items: chest.items, drawn, said };
};
const refused = { items: null, error: "out of reach" };
let r = run({ ironore: 4 }, refused);
ok(r.items?.ironore === 4, "a refused move leaves the four iron ore on show");
ok(r.said[0] === "out of reach", "…and says why it was refused");
r = run(null, refused);
ok(r.items === null, "a chest that was never read is not called empty");
r = run({ ironore: 4 }, { items: { coal: 1 }, error: null });
ok(r.items.coal === 1 && !r.items.ironore && r.drawn === 1, "an answer with items is drawn");
r = run(null, { items: {}, error: null });
ok(r.items && !Object.keys(r.items).length && r.drawn === 1, "a chest that is empty is drawn empty");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

/* CONTRACT BOOK — what the wallet's Contracts tab knows about a contract before anyone types a hex id (#257).
 *
 * The chain records a contract as an id, a publisher, its code and its field names; it has no title. This file gives the
 * contracts behind NADO's own apps their app's name, picture and one-line description (all already written in every
 * language in app-ads.js), and turns any contract's code into the plain facts a page can show: which of its actions only
 * read, which take money, which can pay out, and what each field expects. No DOM here, so tests/ can run it.
 *
 * THE IDS ARE A SECOND COPY of each app's own `CID` constant. tests/test_the_contract_book_names_the_contract_each_app_uses.mjs
 * compares every line with the app's file, so an app that moves to a new contract cannot leave its old one named here.
 */

// contract id -> the app's slug in app-ads.js
export const APP_CONTRACTS = {
  "00cc28b5073fe6f26ced661dc5347c6e": "hexholm",
  "08b256c6278ef1f6eed766c08095b460": "dex",
  "13b82a08e3278cc56f50c14b092804d4": "reelwork",
  "1751614b80de7257db8821c611fc5d40": "battleship",
  "28da34f204923d91f6486edfa4504427": "eightbox",
  "31691dd8ff6ed950aab4440278d38351": "minelayer",
  "3d9b9eeb0c7116f1461bc2b6cadcfe7a": "trailpaws",
  "46490de9bfb9db59e0124fbdbef3c152": "pets",
  "52aa9beb6dc0a187a0ae3ee59de9f3e1": "crossweave",
  "532ca2459a8685d614e9a2af5754bb7f": "ttt",
  "7c0d31b953c7b5fa4bb83c0efa795c67": "wheelwright",
  "7d3d1f539b9dc228c359a52efc460c49": "twentyfold",
  "92d2e33c094528aa4cf13fd531e1bba8": "sixfold",
  "9fcfa11f570cb3b2d720e3db71c602d8": "stormhold",
  "b0162edacd9f4c6c6a27391c692d90c5": "nft",
  "bd455ca1756f1fdfb37675b3abb0e6c5": "connect4",
  "c3e4ec9b40aa6784fcfeac6aa26eb75f": "reversi",
  "d5eabb6f20093a6cae83041fc6d6d43c": "pool",
  "d624fe09b631773a607ddfaecb9e5191": "scrapline",
  "dc4849b08430c6c9c27061f02d2bef71": "bet",
  "dd84238f53bcefcc69f965fced5ea856": "flipside",
  "e7dfe9aa3cbb4b0c9293caeaf992a041": "land",
  "f6ccb08e979e1989516f35c4bfb7dea1": "autogame",
  "f9959fa0a054b5972e9c35caf24d9e03": "lend",
  "ff2a566ed08b580d7bb83006b00f88d9": "chess",
  "sovereign": "sovereign",
};
// contracts that serve the wallet or the DEX without a page of their own: their name and line are strings (rollup.<key>)
export const SERVICE_CONTRACTS = {
  "83562ce0cf5ee023d98b366bfcbc6e57": "otc",
  "0ce22fd93ec4c803bd38cecf799a5aed": "vault",
  "1ddc97b89bc990dbc87bf2191285efa1": "drop",
  "faucet": "prize",
};

// "cancel_battle" -> "Cancel battle", "petId" -> "Pet ID": a contract's own names, readable
export function words(id) {
  const s = String(id).replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().replace(/\bid\b/g, "ID").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// the field names most contracts share -> the string that names them in the reader's language (rollup.f.<key>)
export const FIELD_KEYS = {
  amount: "amount", price: "price", addr: "addr", address: "addr", takerAddr: "addr", to: "to", name: "name", desc: "desc",
  duration: "duration", asset: "asset", assetId: "asset", gameId: "gameId", orderId: "orderId", petId: "petId", poolId: "poolId",
};
const ADDRESS_FIELDS = new Set(["addr", "address", "takerAddr", "to"]);
export const isAddressField = (name) => ADDRESS_FIELDS.has(name);

// The instructions that change something. A method without any of them can only answer, whatever its author declared
// (four of the live contracts' readers are marked `view`, several more are not).
const WRITES = new Set(["SSTORE", "PAY", "ABURN", "AMINT", "ARENOUNCE"]);
const PAYS = new Set(["PAY"]);

/* The contract's methods as the page shows them: [{name, args, takes, pays, reads, doc}].
 * `code` may be missing (still loading): then a method counts as an action unless its author marked it a view. */
export function methodsOf(names, abi, code) {
  return (names || []).filter((n) => n !== "_view").map((name) => {
    const a = (abi || {})[name], body = (code || {})[name];
    let args = a && Array.isArray(a.args) ? a.args.slice() : null;
    if (!args && body) {                     // no description: count the fields the code reads
      let max = -1; const held = {};       // ["ARG", into, reg]: WHICH field is the number in reg, put there by a MOVI
      for (const i of body) {
        if (i[0] === "ARG" && Number.isInteger(held[i[2]])) max = Math.max(max, held[i[2]]);
        if (i[0] === "MOVI") held[i[1]] = i[3]; else if (i[0] === "ARG") delete held[i[1]];
      }
      args = Array.from({ length: max + 1 }, (_, i) => "field" + (i + 1));
    }
    const ops = body ? body.map((i) => i[0]) : null;
    return { name, args, doc: (a && a.doc) || "", takes: !!(a && a.value), pays: !!ops && ops.some((o) => PAYS.has(o)),
      reads: !!(a && a.view) || (!!ops && !(a && a.value) && !ops.some((o) => WRITES.has(o))) };
  });
}

/* What was typed -> the value the contract receives. A whole number becomes a number (a BigInt past 2^53: JSON.parse
 * would round it silently and the call would carry a number nobody typed); everything else is text. null = empty. */
export function fieldValue(raw) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return null;
  if (/^(0|[1-9]\d*)$/.test(s)) { const n = Number(s); return Number.isSafeInteger(n) ? n : BigInt(s); }
  return s;
}
// JSON with BigInts written as the plain numbers they are
export function plainJson(v) { return JSON.stringify(v, (k, x) => typeof x === "bigint" ? "\u0001" + x + "\u0001" : x).replace(/"\\u0001(\d+)\\u0001"/g, "$1"); }

/* The stored maps turned the way a person asks: one entry per number with everything kept about it,
 * {map: {id: value}} -> [{id, fields: [[map, value], ...]}], newest (largest number) first; loose values under id null. */
export function entriesOf(storage) {
  const by = new Map(), loose = [];
  for (const [k, v] of Object.entries(storage || {})) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [id, x] of Object.entries(v)) { if (!by.has(id)) by.set(id, []); by.get(id).push([k, x]); }
    } else if (!(Array.isArray(v) && !v.length)) loose.push([k, v]);
  }
  const num = (a) => /^\d+$/.test(a) ? BigInt(a) : null;
  const ids = [...by.keys()].sort((a, b) => {
    const x = num(a), y = num(b);
    if (x !== null && y !== null) return x < y ? 1 : x > y ? -1 : 0;
    return x !== null ? -1 : y !== null ? 1 : a < b ? -1 : 1;
  });
  const out = ids.map((id) => ({ id, fields: by.get(id) }));
  return loose.length ? [{ id: null, fields: loose }, ...out] : out;
}

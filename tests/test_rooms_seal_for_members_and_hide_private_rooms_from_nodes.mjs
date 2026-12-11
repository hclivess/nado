/* Rooms seal for their members and hide private rooms from the nodes (static/messaging.js "v4 — ROOMS").
 *
 * Operator 2026-12-11: "we have in wallet messaging but we dont have public and private chat rooms, add them". Rooms ride
 * the same blind pool as direct messages, with no node change. Pinned here, on the wallet's own module:
 *   1. an envelope is the pool's shape (every field, signed by its sender, its PoW met) — a node admits it unchanged;
 *   2. a PUBLIC room: anyone with the id derives the key and reads it; its tag is constant, so a newcomer finds the
 *      room's history from /tags alone; the directory is a public room with a well-known id;
 *   3. a PRIVATE room: only the key opens it; its tag is unlinkable (two messages of one room share nothing a node sees),
 *      and a node cannot tell it from noise; a removed member's old key opens nothing sealed under the new one;
 *   4. a message names its room and its author: one replayed into another room, or claiming another sender, is refused.
 * Run: node tests/test_rooms_seal_for_members_and_hide_private_rooms_from_nodes.mjs
 */
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { webcrypto } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const M = await import(join(ROOT, "static", "messaging.js"));
const C = await import(join(ROOT, "static", "vendor", "nado-crypto.js"));
let fails = 0;
const check = (n, ok, d = "") => { console.log((ok ? "PASS  " : "FAIL  ") + n + (ok ? "" : "  [" + d + "]")); if (!ok) fails++; };

const seed = (b) => b.repeat(32);
const A = M.identity(seed("a1")), B = M.identity(seed("b2"));
const addrA = "a".repeat(50), addrB = "b".repeat(50);
const ts = Math.floor(Date.now() / 1000);

// 1. the pool's envelope, signed and PoW'd
const pubId = M.newRoomId(), pubKey = M.roomPublicKey(pubId);
const e1 = M.roomSeal(A, addrA, pubId, pubKey, true, { t: "msg", room: pubId, from: addrA, body: "hello room", ts }, ts);
const FIELDS = ["v", "sender", "public_key", "tag", "hdr", "nonce", "ct", "ts", "pow", "sig"];
const digest = M.b2hash([e1.v, e1.sender, e1.public_key, e1.tag, e1.hdr, e1.nonce, e1.ct, e1.ts, e1.pow]);
const powHash = M.b2hash(["msg-pow-v1", e1.sender, e1.tag, e1.ct, e1.ts, e1.pow]);
check("a room envelope is the pool's shape: every field, v 4, signed by its sender, its PoW met",
  FIELDS.every((f) => f in e1) && Object.keys(e1).length === FIELDS.length && e1.v === 4
  && C.ml_dsa44.verify(C.hexToBytes(e1.public_key), C.hexToBytes(digest), C.hexToBytes(e1.sig)) && /^000/.test(powHash),
  JSON.stringify({ keys: Object.keys(e1), pow: powHash.slice(0, 6) }));
// the largest message the budget allows fits the node's 16 KiB cap — in a 3-byte script too — and one byte more is refused
const fill = (s, n) => { let o = ""; while (new TextEncoder().encode(JSON.stringify({ t: "msg", room: pubId, from: addrA, body: o + s, ts })).length <= n) o += s; return o; };
const big = { ascii: fill("a", M.roomBudgetBytes()), cjk: fill("語", M.roomBudgetBytes()) };
const sizes = Object.fromEntries(Object.entries(big).map(([k, b]) => [k, JSON.stringify(M.roomSeal(A, addrA, pubId, pubKey, true, { t: "msg", room: pubId, from: addrA, body: b, ts }, ts)).length]));
let over = false; try { M.roomSeal(A, addrA, pubId, pubKey, true, { t: "msg", room: pubId, from: addrA, body: big.ascii + "aa", ts }, ts); } catch (e) { over = /too long/.test(e.message); }
check("the largest message the budget allows fits the pool's 16 KiB cap (Latin and CJK alike), and a longer one is refused before it is sent",
  sizes.ascii <= 16384 && sizes.cjk <= 16384 && over && big.cjk.length > 1000, JSON.stringify({ ...sizes, chars: { ascii: big.ascii.length, cjk: big.cjk.length }, over }));

// ...and the NODE's own pool admits them unchanged (ops/message_pool.MessagePool.add_message: fields, exact wire size, ts,
// PoW and the sender's signature over the signing digest), in a throwaway HOME (CLAUDE.md rule 4)
{
  const home = mkdtempSync(join(tmpdir(), "nado-test-rooms-"));
  const pk = M.roomSeal(A, addrA, M.newRoomId(), M.newRoomKey(), false, { t: "msg", room: "x", from: addrA, body: "p", ts }, ts);
  const maxed = M.roomSeal(A, addrA, pubId, pubKey, true, { t: "msg", room: pubId, from: addrA, body: "語".repeat(Math.floor((M.roomBudgetBytes() - 300) / 3)), ts }, ts);
  writeFileSync(join(home, "envs.json"), JSON.stringify([e1, pk, maxed]));
  try {
    const out = execFileSync("python3", ["-c", `import os, sys, json
sys.path.insert(0, ${JSON.stringify(ROOT)})
from ops.message_pool import MessagePool, signing_digest
from signatures import verify, unhex
pool = MessagePool()
envs = json.load(open(os.path.join(os.environ["HOME"], "envs.json")))
vs = lambda pk, sender, env: verify(signed=env["sig"], public_key=pk, message=unhex(signing_digest(env)))
print(json.dumps([pool.add_message(e, e["ts"] + 5, lambda a: True, vs)[:2] for e in envs]))`],
      { env: { ...process.env, HOME: home, NADO_EXEC_STATE: join(home, "x.json"), NADO_EXEC_DA: join(home, "da") }, cwd: home }).toString().trim().split("\n").pop();
    const r = JSON.parse(out);
    check("...and the node's own message pool admits them unchanged: a public, a private and a full-size message",
      r.length === 3 && r.every(([ok, why]) => ok && why === "ok"), out);
  } finally { rmSync(home, { recursive: true, force: true }); }
}

// 2. public rooms
const read = M.roomOpen(pubId, M.roomPublicKey(pubId), true, e1);
check("a public room: anyone with its id derives the key and reads it", read && read.body === "hello room" && read.from === addrA, JSON.stringify(read));
const e2 = M.roomSeal(B, addrB, pubId, pubKey, true, { t: "msg", room: pubId, from: addrB, body: "hi", ts }, ts);
check("...its tag is constant (a newcomer finds its history from /tags alone) and names nothing else",
  e1.tag === e2.tag && e1.tag === M.roomPublicTag(pubId) && e1.tag !== M.roomPublicTag(M.newRoomId()), e1.tag + " " + e2.tag);
check("the directory is a public room with a well-known id", /^[0-9a-f]{32}$/.test(M.DIRECTORY_ROOM_ID)
  && M.roomPublicKey(M.DIRECTORY_ROOM_ID) === M.roomPublicKey(M.DIRECTORY_ROOM_ID));

// 3. private rooms
const privId = M.newRoomId(), k1 = M.newRoomKey(), k2 = M.newRoomKey();
const p1 = M.roomSeal(A, addrA, privId, k1, false, { t: "msg", room: privId, from: addrA, body: "secret", ts }, ts);
const p2 = M.roomSeal(A, addrA, privId, k1, false, { t: "msg", room: privId, from: addrA, body: "secret 2", ts }, ts);
check("a private room: its key opens it", (M.roomOpen(privId, k1, false, p1) || {}).body === "secret");
check("...no other key does, and reading it as public (the id alone) fails",
  M.roomOpen(privId, k2, false, p1) === null && M.roomOpen(privId, M.roomPublicKey(privId), true, p1) === null
  && M.roomOpen(privId, M.roomPublicKey(privId), false, p1) === null);
check("...its tags are unlinkable: two messages of one room share no tag, and neither is the room's public tag",
  p1.tag !== p2.tag && p1.tag !== M.roomPublicTag(privId) && p1.hdr === "" && p2.hdr === "", p1.tag + " " + p2.tag);
const p3 = M.roomSeal(A, addrA, privId, k2, false, { t: "msg", room: privId, from: addrA, body: "after removal", ts }, ts);
check("a removed member's old key opens nothing sealed under the new one (a new epoch)",
  M.roomOpen(privId, k1, false, p3) === null && (M.roomOpen(privId, k2, false, p3) || {}).body === "after removal");

// 4. bound to its room and author
const otherId = M.newRoomId();
const moved = { ...p1 };
check("a message replayed into another room under the same key is refused (the room id is bound in)",
  M.roomOpen(otherId, k1, false, moved) === null);
const liar = M.roomSeal(B, addrB, pubId, pubKey, true, { t: "msg", room: pubId, from: addrA, body: "I am A", ts }, ts);
check("a message claiming an author other than its envelope's sender is refused", M.roomOpen(pubId, pubKey, true, liar) === null);
const wrongRoom = M.roomSeal(A, addrA, pubId, pubKey, true, { t: "msg", room: otherId, from: addrA, body: "x", ts }, ts);
check("...and one whose plaintext names another room", M.roomOpen(pubId, pubKey, true, wrongRoom) === null);
check("a direct message (v 2/3) is never read as a room message", M.roomOpen(pubId, pubKey, true, { ...e1, v: 2 }) === null);

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);

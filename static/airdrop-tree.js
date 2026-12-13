// The airdrop contract's Merkle tree, in the browser (execnode/games/airdrop.py; the index's twin is
// execnode/airdrop_index.py tree/proof). The wallet builds a campaign's root from its list with this, so what the creator
// signs is exactly what the contract will check each claim against. tests/test_airdrops_*.py pins it against the Python.
//   leaf = hash(K_LEAF, campaign, digest(recipient), amount)      node = hash(K_NODE, min(a, b), max(a, b))
// An odd node rises unpaired (a zero sibling — the contract skips it); a proof is always DEPTH siblings, zero-padded.
import { blake2s, personOf, bytesWord, hashWords } from "./blake2s.js";

export const K_LEAF = 0x4144524Cn, K_NODE = 0x4144524En, DEPTH = 20;
const ADDR_PERSON = personOf("NADOvmA1");

// execnode/runtimes.zkvm_addr_digest: BLAKE2s, person "NADOvmA1", over canonical_bytes(["zkvmaddr", addr]) (as nft.js)
export function addrDigest(addr) {
  return bytesWord(blake2s(new TextEncoder().encode(JSON.stringify(["zkvmaddr", String(addr)])), ADDR_PERSON));
}

export const leaf = (c, addr, amount) => hashWords([K_LEAF, BigInt(c), addrDigest(addr), BigInt(amount)]);

// rows: [[addr, amount], ...] in list order -> layers (layers.at(-1)[0] is the root)
export function tree(c, rows) {
  const layers = [rows.map(([a, n]) => leaf(c, a, n))];
  while (layers.at(-1).length > 1) {
    const cur = layers.at(-1), nxt = [];
    for (let i = 0; i < cur.length; i += 2) {
      if (i + 1 < cur.length) { const [x, y] = cur[i] < cur[i + 1] ? [cur[i], cur[i + 1]] : [cur[i + 1], cur[i]]; nxt.push(hashWords([K_NODE, x, y])); }
      else nxt.push(cur[i]);
    }
    layers.push(nxt);
  }
  return layers;
}

export const root = (c, rows) => tree(c, rows).at(-1)[0];

export function proof(layers, i) {
  const out = [];
  for (const cur of layers.slice(0, -1)) { const j = i ^ 1; out.push(j < cur.length ? cur[j] : 0n); i = Math.floor(i / 2); }
  while (out.length < DEPTH) out.push(0n);
  return out;
}

// the list as the create blob carries it (its `list` field, never a call arg — so it never enters exec state):
// "addr:amount,addr:amount,…"; create's arg 3 is listHash(text), BLAKE2s-256 as a word (airdrop_index.list_hash)
export const listText = (rows) => rows.map(([a, n]) => `${a}:${BigInt(n)}`).join(",");
export const listHash = (text) => bytesWord(blake2s(new TextEncoder().encode(text)));

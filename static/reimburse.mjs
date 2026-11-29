// reimburse.mjs — the NADO 2022 reimbursement claim, IN THE BROWSER (issue #215; reimburse.py is the server's half).
//
// THE KEY NEVER LEAVES THIS PAGE (operator 2026-11-29: "it should be available to sign from the browser with the private key
// pasted locally into the website"; CLAUDE.md §8). The 2022 key is read here, its public key and address derived here, and
// the claim signed here; what is sent is the public key, the two addresses and the signature. The 2022 software is defunct,
// so the page does the 2022 signing itself.
//
// The 2022 formats (git 3a5dd344: Curve25519.py, address.py, hashing.py): a key is a raw Ed25519 seed (32 bytes, hex); an
// address is "ndo" + the public key's first 42 hex chars + a 2-byte BLAKE2b checksum of that string's PYTHON REPR — the 2022
// code hashed repr(data), so the quotes are hashed too. Pinned against vectors made by the 2022 code itself
// (tests/test_a_2022_holder_claims_by_a_signature_made_in_the_browser.py).
import * as ed from "./vendor/noble-ed25519.js";
import { blake2b } from "./vendor/nado-crypto.js";

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));

/** The 2022 private key (64 hex) out of what a holder pastes: the key itself, or the whole keys.dat the 2022 wallet saved
 *  ({"private_key": …, "public_key": …, "address": …}). Null when it holds neither. */
export function readKey(text) {
  const s = String(text || "").trim();
  if (/^[0-9a-fA-F]{64}$/.test(s)) return s.toLowerCase();
  try {
    const k = JSON.parse(s);
    if (k && /^[0-9a-fA-F]{64}$/.test(String(k.private_key || ""))) return String(k.private_key).toLowerCase();
  } catch {}
  return null;
}

/** The 2022 address of an Ed25519 public key (hex): "ndo" + its first 42 hex chars + BLAKE2b-2 of repr("ndo…"). */
export function address2022(publicHex) {
  const body = "ndo" + publicHex.slice(0, 42);
  return body + hex(blake2b(new TextEncoder().encode(`'${body}'`), { dkLen: 2 }));
}

/** { publicKey, address } of a 2022 private key (64 hex). */
export async function derive(privateHex) {
  const publicKey = hex(await ed.getPublicKeyAsync(unhex(privateHex)));
  return { publicKey, address: address2022(publicKey) };
}

/** What the holder signs, word for word — reimburse.py MESSAGE. `at` (unix seconds) is when it was signed: the server takes a
 *  claim only near that time and only if newer than the one it replaces, so a published signature cannot be replayed. */
export const claimMessage = (oldAddress, newAddress, at) => `NADO 2022 reimbursement claim\nold: ${oldAddress}\nnew: ${newAddress}\nat: ${at}`;

/** The claim to send: the 2022 address, the new one, when it was signed, the public key and the signature — never the key. */
export async function signClaim(privateHex, newAddress, at = Math.floor(Date.now() / 1000)) {
  const { publicKey, address } = await derive(privateHex);
  const sig = await ed.signAsync(new TextEncoder().encode(claimMessage(address, newAddress, at)), unhex(privateHex));
  return { old: address, new: newAddress, at, public_key: publicKey, signature: hex(sig) };
}

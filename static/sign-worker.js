/* The wallet's transaction signer, off the page's main thread (static/interface.js finalizeTransaction).
 *
 * WHY (operator 2026-12-10: "the animations are all freezing heavily"): an SLH-DSA-128f signature is ~0.3 s of
 * uninterrupted hashing on a desktop core (measured, this library) and 1.5-2 s on a phone, and the wallet signs on its
 * own every few minutes — the epoch duty, dividend claims, auto-save. On the main thread every animation and every tap
 * froze for that long. Here the page stays live while the worker signs.
 *
 * The key stays inside this wallet: the page hands its own worker the key's expansion input for one signature, nothing
 * is stored but the last expanded key (so a run of signatures does not re-expand it), and nothing leaves the browser.
 * Sign + self-verify, up to 8 times: ML-DSA signing is hedged and a rare signature does not verify (see finalizeTransaction).
 */
import { ml_dsa44, ml_dsa65, ml_dsa87, slh_dsa_sha2_128s, slh_dsa_sha2_128f } from "./vendor/nado-crypto.js";

const LIBS = { mldsa44: ml_dsa44, mldsa65: ml_dsa65, mldsa87: ml_dsa87, slhdsa128s: slh_dsa_sha2_128s, slhdsa128f: slh_dsa_sha2_128f };
const SLH = new Set(["slhdsa128s", "slhdsa128f"]);
let last = { tag: "", kp: null };
const tagOf = (alg, kin) => alg + ":" + Array.from(kin, (b) => b.toString(16).padStart(2, "0")).join("");

self.onmessage = (e) => {
  const { id, alg, kin, m } = e.data || {};
  try {
    const lib = LIBS[alg];
    if (!lib) throw new Error("unknown scheme " + alg);
    const tag = tagOf(alg, kin);
    // .slice(): noble's SLH-DSA keygen ZEROES the buffer it is given (interface.js schemeKeygen)
    if (last.tag !== tag) last = { tag, kp: lib.keygen(kin.slice()) };
    const { publicKey, secretKey } = last.kp;
    for (let i = 0; i < 8; i++) {
      const sig = SLH.has(alg) ? lib.sign(secretKey, m, crypto.getRandomValues(new Uint8Array(16))) : lib.sign(secretKey, m);
      let ok = false;
      try { ok = lib.verify(publicKey, m, sig) === true; } catch (x) { ok = false; }
      if (ok) { self.postMessage({ id, sig }); return; }
    }
    self.postMessage({ id, err: "could not produce a verifying signature — please retry" });
  } catch (x) {
    self.postMessage({ id, err: String((x && x.message) || x), broken: true });
  }
};

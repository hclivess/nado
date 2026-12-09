# Signature proofs — a STARK that SLH-DSA-SHA2-128f signatures verify (shadow)

**Status: SHADOW, 2026-12-09.** `research/sigproof` (under `research/`, not `native/`: no node builds or loads it, and every `native/` crate is one the updater builds on every node — tests/test_every_required_native_crate_is_tracked.py) proves, in one Stwo STARK, that SLH-DSA-SHA2-128f signatures
verify. Nothing in consensus reads a proof, no node builds the crate (`ops/self_update._CRATES` does not list it), and
no transaction or block format changed. It exists to measure what it would cost to let a proof stand in for the
signatures our wallets already make — the operator's choice after Starknet L1's design notes (section 8, "Fast
sync"): our own circuit for our own scheme, **no new signature scheme**.

Read [zk-signature-aggregation.md](zk-signature-aggregation.md) first. It is the post-mortem of the same idea for
ML-DSA-44 in July, and its rule still decides the verdict here: *prove what is expensive to REDO; do not prove what
is cheap to CHECK.* What is different this time is the reason to want it: a 128f signature is 17,088 bytes, seven
times an ML-DSA-44 one, so the bytes a node keeps forever are now the cost, not the verification time.

## What is proven

For each signature, the statement is `(PK.seed, PK.root, digest)` and the proof shows that FIPS 205
`slh_verify_internal` accepts **some** signature with that digest:

- every F, H and T call of `fors_pkFromSig` (Algorithm 17), `wots_pkFromSig` (8), `xmss_pkFromSig` (11) and
  `ht_verify` (13) is a SHA-256 compression constrained bit by bit, under the SHA2 instantiation of section 11.2.1
  (`SHA-256(PK.seed || 0^48 || ADRSc || M)`: the PK.seed block is one fixed midstate per key);
- each layer's WOTS+ digits are the base-16 digits and checksum of the node the layer below computed, decomposed in
  the circuit, and each chain starts at its digit;
- the last XMSS root equals PK.root.

**Outside the circuit, bound by the statement:** the digest `H_msg(R, PK.seed, PK.root, M)` (MGF1-SHA-256 over the
whole message). The verifier computes it itself from `(pk, message, R)`, so a proof record carries R (16 bytes) beside
the proof. Everything the digest decides — the FORS indices, `idx_tree`, `idx_leaf`, hence every ADRS and every
Merkle direction — enters as public input. The other 17,072 bytes of the signature are witness. `PRF_msg` is a
signer-side function and never appears in verification.

The message is what `native/pqsig` verifies for id 5 (`slh_verify_internal`, no context string), so a proof is about
the same bytes a node checks today.

## How the circuit is built

- **SHA-256, one round per row, every word as 32 bit columns.** A compression is 68 rows: 4 holding the input state,
  then rounds 0..63; round t reads a..d and e..h at row offsets -1..-4 and the schedule reads W at -2, -7, -15, -16.
  XOR is `x + y - 2xy`, `Ch = g + e(f - g)`, `Maj = ab + c(a + b - 2ab)` with `ab` a column, rotations are re-indexing,
  and every 16-bit packing of boolean columns is range-checked by construction. 301 columns.
- **Every constraint has degree ≤ 2**, so blowup 2 is enough. The round additions have degree-2 terms, so a selector
  would make them degree 3; instead each addition has a FIX column that is free where the row is not a round and
  constrained to zero where it is (`selector · fix = 0`).
- **Wiring is one LogUp relation of `(address, 16-bit limb)`.** Output limb k of compression c is address `16c + k`;
  a reader adds `+1/(z − (addr, value))`, the writer `−m/(z − ...)` for its m readers; public limbs (the midstate,
  every ADRS, every Merkle direction, PK.root) are added by the verifier. The sum is zero only when every value read
  is the value written. The whole statement is mixed into the transcript before anything is committed.
- **WOTS+ chains have a fixed shape.** A chain runs a number of steps its digit chooses; the circuit gives every chain
  15 compressions at hash addresses 0..14, and position p takes the signature value when `p ≤ digit` (checked
  against the digit with a 4-bit difference) and the previous output otherwise. A digit of 15 means no step at all:
  the chain's last position then hands its readers the signature value instead of its output, under the same check
  at position 15. (This is the case Starknet L1's `slh_circuit.rs` handles with a one-hot selector.)
- **The layout is statement-independent**, so its preprocessed columns are one commitment per (number of
  signatures, PCS configuration), which a verifier pins.

Per signature: **12,076 compressions** (FORS 33 × 7 + 9 blocks of T_k; per layer 35 × 15 chain steps + 10 blocks of
T_len + 3 H, × 22 layers), 821,168 rows, padded to 2^20.

## Measured (this host: 12 cores, `--features parallel`, nightly-2026-01-15)

Each run under a hard 18 GB memory cap (`systemd-run --scope -p MemoryMax=18G`), proving real signatures made by the
slh-dsa crate, then verifying; `sigproof_measure <n> <log_blowup> <queries> <pow>`. Peak is the process's VmHWM.

| signatures | PCS (log blowup, queries, pow) | rows | prove | peak memory | proof | verify |
|---|---|---|---|---|---|---|
| 1 | 1, 80, 20 (100 bits) | 2^20 | 28.5 s | 4.8 GB | 651,656 B (38× the signature) | 39 ms |
| 1 | 2, 40, 20 (100 bits) | 2^20 | 41.3 s | 9.1 GB | 392,072 B (23×) | 32 ms |
| 1 | 3, 27, 20 (101 bits) | 2^20 | 73.5 s | 18.1 GB | 290,968 B (17×) | 16 ms |
| 2 | 1, 80, 20 (100 bits) | 2^21 | 47.8 s | 9.7 GB | 692,680 B (20× the two) | 41 ms |
| 3 | 1, 80, 20 (100 bits) | 2^22 | **killed at the 18 GB cap** | > 18 GB | — | — |

Three signatures need 2,463,504 rows, which pad to 2^22: the step from two to three doubles the trace. The witness
(evaluating the layout natively) takes 10 ms per signature; building the trace 3.5 s per signature; the rest is
Stwo's commitment and proving. The preprocessed commitment (1.6–7.8 s) is computed once per layout and configuration
and pinned.

Security is Stwo's conjectured figure (`n_queries · log_blowup + pow_bits`). Starknet L1 states theirs in the
Johnson-radius regime (0.5 bit per query at blowup 2: 153 queries for 103.5 bits); the same regime here would roughly
double the queries and add about 80% to the proof.

## Against Starknet L1 (design notes 8.1)

| | Starknet L1 | here |
|---|---|---|
| scheme | SLH-BLAKE2s-128s (their own instantiation, no official vectors) | SLH-DSA-SHA2-128f (FIPS 205, the wallets' default) |
| compressions per signature | ~4,000 BLAKE2s | 12,076 SHA-256 |
| proof | 1,185,676 bytes whatever it covers (recursive folding) | 651,656 B for one, 692,680 B for two (no recursion: grows with the trace's log size) |
| prove | 3 signatures 17.7 s, 6 in 23.8 s, 32 cores, ~29 GB peak | 1 in 28.5 s, 2 in 47.8 s, 12 cores, 4.8 / 9.7 GB; 3 do not fit 18 GB |
| verify | ~314 ms | 16–41 ms |
| break-even on bytes | 151 signatures (7,856 B each) | about 40 signatures (17,088 B each), a 2^26-row trace: out of reach |

The parameter set is most of the gap. 128f has **22** hypertree layers where 128s has 7, so a 128f signature runs
22 × 35 × 15 = 11,550 chain compressions where 128s runs 3,675; that is the price of signing in 0.3 s in a browser
instead of 8 s (doc/signature-schemes.md, "Why 128f and not 128s"). The hash is the rest: SHA-256 in bit columns is
far wider than a native BLAKE2s gadget, which is why Starknet instantiated SLH-DSA with BLAKE2s at all.

## Verdict, and the rollout it would need

**It works, and it does not pay yet.** A whole 128f signature proves in half a minute and verifies in tens of
milliseconds, and every forgery the tests try is refused. But a proof of one signature is **17 to 38 times the
signature's size**, and without recursion no batch this host can prove breaks even: the proof grows only with the
log of the trace (+41 KB from one signature to two), while the prover's memory grows linearly (about 5 GB per
signature at blowup 2) and three signatures already exceed 18 GB. Breaking even on bytes needs about 40 signatures
in one proof. That is the shape of the July verdict, with much better numbers: then half of one ML-DSA signature
took 7 minutes and a 1.87 MB proof.

What would move it, in order:

1. **Recursion** — a fold of per-signature proofs into one of constant size, as Starknet L1 does and as
   `execnode/settlement_proofs.py` already does for execution. Proving is then per signature and parallel, and only
   the folded proof is kept: the break-even becomes `proof / 17,088 B`.
2. **A narrower SHA-256** — lookup tables for XOR and the additions instead of 301 bit columns per row.
3. **A variable chain shape** — on average a chain needs 7.5 of its 15 compressions; packing chains by their real
   length halves the rows.

Only then the path Starknet L1 describes, each step its own decision:

1. **shadow** (now): proofs made and verified off the consensus path, numbers published;
2. **optional detached evidence**: a node may serve `(R, proof)` for a range of blocks; a node that verifies it may
   keep the range's signatures or drop them, and a node that does not still checks signatures as today;
3. **pruning**: below a depth, nodes keep the proof and drop the signatures it covers. A joining node verifies the
   proof instead of the signatures — and that is a consensus-visible change, with a gate, a reroll branch and its
   own review.

## Running it

```bash
python3 tests/test_a_stark_proves_sha256_compressions_and_refuses_a_tampered_trace.py   # minutes
python3 tests/test_a_stark_proves_an_slh_dsa_128f_signature_and_refuses_forgeries.py    # full proofs, ~10 GB
# measuring: cargo +nightly-2026-01-15 run --release --features parallel --bin sigproof_measure -- <n> <log_blowup> <queries> <pow>
```

Both tests build the crate in a temp copy with the pinned lock (`tests/_sigproof_build.py`) and skip without the
toolchains; both are in `tests/ci_exclude.txt`.

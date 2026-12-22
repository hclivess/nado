"""A folded Stwo settle proof verifies as one shared stark, and every forgery of it is refused (#247).

native/stwo_settle/src/blake/{chain,fold,bridge,record}.rs prove an inner stwo proof's WHOLE verification — its
Fiat-Shamir transcript (chain), its DEEP quotients, the bridge from the opened Merkle leaves to the DEEP cells, and the
FRI folds — as ONE stark, verified through the one entry point L1 will call, record::verify_folded_merged, against the
statement digest L1 computes itself. The fold_check binary (src/bin/fold_check.rs) proves an honest bundle and then:
  1. the honest bundle verifies;
  2. every dishonest fold (a flipped position bit, a forged twiddle, a forged fold output, butterfly and point rows laid
     out as padding, duplicated, renumbered or spliced, constants not the shape's) is refused by the prover or the
     verifier;
  3. every moved sum (between the fold's two sums, from the fold to the bridge, the fold's sums dropped) and every
     substituted statement (an opened FRI value changed after proving, a merged proof with no fold in it) is refused,
     and so are opened values a FRI layer's commitment does not hold, one case per layer, and another root for the
     preprocessed tree;
  4. every draw proven as Bits (the AIR leaves a Bits draw free) is refused by the stark, because the verifier writes the
     roles itself and checks the proof against those, and a prefix group ending in a rejected draw is not one stwo's verifier makes;
  5. an honest bundle asked about another statement, a bundle whose entry names another statement, and L1's shape
     differing are all refused with Digest, before any proof is checked;
  6. the preprocessed root the verifier checks, computed on stable Rust by blake/pre_root.rs (no prover backend), equals
     the prover backend's root and the root the prover committed, bit for bit (#247 step 2: the verifier leaves the
     prover feature); the standalone fold and DEEP verifiers accept an honest proof on pre_root's empty-tree root
     (#247 step 2b: the root an empty preprocessed tree commits is the lone empty leaf);
  7. (the bytes L1 receives, its entry point and the node's binding are checked on a real VM settle proof:
     test_a_stwo_proof_of_contract_execution_proves_its_io_log_and_refuses_forgeries.py, 2e-2h);
  8. the chain proves the rounds of its real compressions only (its padding rows use none), and a chain row that publishes
     a compression whose rounds nobody proved is refused, as are its shape forgeries.
The binary asserts each of these and prints "ALL REFUSED, HONEST VERIFIES" only when all hold.

Dormant in consensus (protocol.STWO_FOLD_HEIGHT); this pins the folding stark before L1 calls it.
Needs the nightly toolchain to build the crate; skips with the reason when it is not installed.
Run: python3 tests/test_a_folded_stwo_settle_verifies_one_shared_stark_and_refuses_every_forgery.py
"""
import os
_REAL_HOME = os.path.expanduser("~")      # BEFORE isolate: the toolchain lives under the real HOME
import _harness
HOME = _harness.isolate("nado-test-stwo-fold-")
import subprocess

from tests._stwo_settle_build import NIGHTLY, build

T = _harness.Report()

binp, build_log = build(_REAL_HOME, "fold_check")
T.check("the crate builds when its toolchain is present", binp is not None or not build_log, build_log)
if binp is None:
    print(f"SKIP  no {NIGHTLY} toolchain: the Stwo prover cannot be run here")
else:
    r = subprocess.run([binp], capture_output=True, text=True, timeout=3600)
    out = r.stdout
    tail = (out + r.stderr)[-3000:]
    T.check("the fold check runs to the end", r.returncode == 0, tail)
    T.check("1. the honest shared bundle verifies through verify_folded_merged",
            "verify_folded_merged, honest: Ok(())" in out, tail)
    lines = out.splitlines()
    fold_lines = [l for l in lines if l.startswith(("a flipped position bit", "a forged twiddle", "a forged fold output",
                                                     "a real butterfly", "a butterfly ", "one butterfly", "a point ",
                                                     "a padding row spliced"))]
    T.check(f"2. every dishonest fold is refused ({len(fold_lines)} cases)",
            len(fold_lines) == 11 and all("prover refuses" in l or ": Err(" in l for l in fold_lines), "\n".join(fold_lines))
    moved = [l for l in lines if l.startswith(("one unit moved", "the fold's sums dropped", "an opened FRI value changed",
                                               "stage 8c's merged proof alone"))]
    T.check(f"3. every moved sum and substituted statement is refused ({len(moved)} cases)",
            len(moved) == 5 and all(": Err(" in l for l in moved), "\n".join(moved))
    layers = [l for l in lines if l.startswith("FRI layer ")]
    T.check(f"3b. opened values a FRI layer's commitment does not hold are refused ({len(layers)} layers)",
            len(layers) >= 2 and all("(the fold alone: Ok(()))" in l and ": Err(Chain(" in l for l in layers), "\n".join(layers))
    # The bundle carries no opened leaves, so only a prover could open one the commitment does not hold. The moved row
    # keeps the DEEP answer (DEEP alone says Ok), which leaves the leaf's Merkle path as the one check that refuses it.
    leaf = [l for l in lines if l.startswith("an opened trace leaf its commitment does not hold (DEEP alone: Ok(()))")]
    T.check("3d. an opened trace leaf its commitment does not hold is refused, though DEEP alone accepts it",
            len(leaf) == 1 and ": Err(Chain(" in leaf[0], "\n".join(leaf))
    roles = [l for l in lines if "relabelled Bits" in l]
    T.check(f"4. every relabelled draw is refused by the stark ({len(roles)} cases)",
            len(roles) == 4 and all(": Err(Chain(" in l for l in roles), "\n".join(roles))
    T.check("4. a prefix group ending in a rejected draw is refused",
            any(l.startswith("a prefix group ending in a rejected draw: Err(") for l in lines))
    digest = [l for l in lines if l.startswith(("an honest bundle, but L1 asked", "a bundle whose entry names",
                                                "the right statement, but L1's shape"))]
    T.check(f"5. another statement digest is refused ({len(digest)} cases)",
            len(digest) == 3 and all(l.endswith("Err(Digest)") for l in digest), "\n".join(digest))
    T.check("6. the stable preprocessed root equals the prover's, bit for bit",
            any(l.startswith("the stable preprocessed root = the prover's: true") for l in lines), tail)
    T.check("6b. the standalone fold and DEEP proofs verify on the stable empty preprocessed root",
            any(l == "standalone honest fold / DEEP proofs on pre_root's empty root: Ok(()) / Ok(())" for l in lines), tail)
    T.check("3c. another root for the preprocessed tree is refused",
            any(l.startswith("another root for the preprocessed tree: Err(Chain(") for l in lines), tail)
    chains = [l for l in lines if l.startswith(("a compression published without its rounds", "a real chain row laid out",
                                                "a padding chain row marked", "a mix that starts from an older"))]
    T.check(f"8. a compression without its rounds and every other forged chain is refused ({len(chains)} cases)",
            len(chains) == 4 and all("prover refuses" in l or ": Err(" in l for l in chains)
            and "every forged chain is refused: true" in lines, "\n".join(chains))
    T.check("the binary's own verdict", "ALL REFUSED, HONEST VERIFIES" in out, tail)
    for l in lines:
        if l.startswith(("one shared stark:", "verify_folded_merged, honest", "the stable preprocessed root")):
            print("  " + l)
T.done("ALL PASS — a folded Stwo settle proof verifies as one shared stark and refuses every forgery")

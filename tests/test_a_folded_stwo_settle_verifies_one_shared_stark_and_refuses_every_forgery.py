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
     substituted statement (the fold's last layer changed after proving, a merged proof with no fold in it) is refused,
     and so are opened values a FRI layer's commitment does not hold, one case per layer;
  4. every draw relabelled Bits (the AIR leaves a Bits draw free, so only the verifier's derived roles refuse it) is
     refused with Roles, and a prefix group ending in a rejected draw is not one stwo's verifier makes;
  5. an honest bundle asked about another statement, a bundle whose entry names another statement, and L1's shape
     differing are all refused with Digest, before any proof is checked;
  6. the preprocessed root the verifier checks, computed on stable Rust by blake/pre_root.rs (no prover backend), equals
     the prover backend's root and the root the prover committed, bit for bit (#247 step 2: the verifier leaves the
     prover feature); the standalone fold and DEEP verifiers accept an honest proof on pre_root's empty-tree root
     (#247 step 2b: the root an empty preprocessed tree commits is the lone empty leaf);
  7. the bundle L1 receives is bytes (blake/folded_wire.rs, #247 step 3): the honest bundle round-trips to the same bytes
     and verifies after decoding; a trailing byte, a short read, an oversize input, an op tag out of range, a Draw
     carrying words and a non-canonical M31 are each refused by the decode;
  8. the node's entry point, ffi::verify_folded_bytes (exported as nado_stwo_settle_verify_folded, #247 step 4), takes
     only bytes — L1's inner shape (folded_wire::encode_shape, one encoding), L1's digest, the bundle — verifies the
     honest bundle (rc 0), refuses another digest, a short or empty bundle and another shape (rc 1), and answers rc 2
     (L1's own input unusable, not a verdict) for a 31-byte digest and a shape with a trailing byte;
  9. the node's Python binding, execnode/stwo_settle_native.verify_folded (#247 step 5), over the NODE'S build of the
     library (stable Rust, no prover — tests/_stwo_settle_build.build_verifier) verifies the honest bytes the prover
     wrote, refuses another digest and a short bundle as verdicts (False, why), and raises NativeStatementRefused —
     never a verdict — for a 31-byte digest.
 10. the chain proves the rounds of its real compressions only (its padding rows use none), and a chain row that publishes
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

from tests._stwo_settle_build import NIGHTLY, build, build_verifier

T = _harness.Report()

binp, build_log = build(_REAL_HOME, "fold_check")
T.check("the crate builds when its toolchain is present", binp is not None or not build_log, build_log)
if binp is None:
    print(f"SKIP  no {NIGHTLY} toolchain: the Stwo prover cannot be run here")
else:
    dump = os.path.join(HOME, "fold-dump"); os.makedirs(dump, exist_ok=True)
    r = subprocess.run([binp], capture_output=True, text=True, timeout=3600, env=dict(os.environ, NADO_FOLD_DUMP=dump))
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
    moved = [l for l in lines if l.startswith(("one unit moved", "the fold's sums dropped", "the fold statement's last",
                                               "stage 8c's merged proof alone"))]
    T.check(f"3. every moved sum and substituted statement is refused ({len(moved)} cases)",
            len(moved) == 5 and all(": Err(" in l for l in moved), "\n".join(moved))
    layers = [l for l in lines if l.startswith("FRI layer ")]
    T.check(f"3b. opened values a FRI layer's commitment does not hold are refused ({len(layers)} layers)",
            len(layers) >= 2 and all("(the fold alone: Ok(()))" in l and ": Err(Chain(" in l for l in layers), "\n".join(layers))
    roles = [l for l in lines if "relabelled Bits" in l]
    T.check(f"4. every relabelled draw is refused with Roles ({len(roles)} cases)",
            len(roles) == 4 and all(l.endswith("Err(Roles)") for l in roles), "\n".join(roles))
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
    T.check("7a. the honest bundle round-trips through its wire format to the same bytes",
            any(l.startswith("the folded bundle on the wire:") and l.endswith("same bytes: true") for l in lines), tail)
    wire = [l for l in lines if l.startswith("wire: ")]
    T.check(f"7b. every forged encoding is refused by the decode ({len(wire)} cases)",
            len(wire) == 6 and all(": Err(" in l for l in wire), "\n".join(wire))
    ffi = [l for l in lines if l.startswith("ffi: ")]
    rc = {l.split(": rc ")[0][5:]: l.split(": rc ")[1].split()[0] for l in ffi if ": rc " in l}
    want_rc = {"honest": "0", "another statement digest": "1", "a bundle one byte short": "1", "an empty bundle": "1",
               "a digest of 31 bytes": "2", "a shape with a trailing byte": "2", "another inner shape (lifting log)": "1",
               # the shape names the VM transcript's grinds (2271173c): a shape naming other grinds re-derives another
               # digest, so a bundle proven for one shape can never be verified against a shape that skips a grind
               "another inner shape (grinds named)": "1"}
    T.check("8. the FFI entry point verifies the honest bundle from bytes and answers every other case with its rc",
            rc == want_rc and any(l.startswith("ffi: the inner shape on the wire:") and l.endswith("Ok(true)") for l in ffi),
            "\n".join(ffi))
    chains = [l for l in lines if l.startswith(("a compression published without its rounds", "a real chain row laid out",
                                                "a padding chain row marked", "a mix that starts from an older"))]
    T.check(f"10. a compression without its rounds and every other forged chain is refused ({len(chains)} cases)",
            len(chains) == 4 and all("prover refuses" in l or ": Err(" in l for l in chains)
            and "every forged chain is refused: true" in lines, "\n".join(chains))
    T.check("the binary's own verdict", "ALL REFUSED, HONEST VERIFIES" in out, tail)
    so, vlog = build_verifier(_REAL_HOME)
    if so is None and not vlog:
        print("SKIP  9. no stable toolchain: the node's build of the library cannot be checked here")
    else:
        T.check("9. the node's build of the library (stable, no prover) builds", so is not None, vlog)
    if so is not None and os.path.exists(os.path.join(dump, "bundle.bin")):
        os.environ["NADO_STWO_SETTLE_LIB"] = so
        from execnode import stwo_settle_native as ssn
        from execnode.native_guard import NativeStatementRefused
        rd = lambda n: open(os.path.join(dump, n), "rb").read()
        shape, dig, bun = rd("shape.bin"), rd("digest.bin"), rd("bundle.bin")
        honest = ssn.verify_folded(shape, dig, bun)
        other = ssn.verify_folded(shape, bytes([dig[0] ^ 1]) + dig[1:], bun)
        short = ssn.verify_folded(shape, dig, bun[:-1])
        try:
            ssn.verify_folded(shape, dig[:31], bun); bad = "answered"
        except NativeStatementRefused:
            bad = "NativeStatementRefused"
        T.check("9. the Python binding verifies the honest bytes on the node's build, refuses another digest and a short "
                "bundle, and raises (not a verdict) for a 31-byte digest",
                honest == (True, "") and other[0] is False and short[0] is False and bad == "NativeStatementRefused",
                f"honest {honest} other {other} short {short} bad {bad}")
        print(f"  binding: honest {honest}; another digest {other[0]}; short bundle {short[0]}; 31-byte digest {bad}")
    elif so is not None:
        T.check("9. the fold check wrote the honest bytes for the binding", False, "no bundle.bin in NADO_FOLD_DUMP")
    for l in lines:
        if l.startswith(("one shared stark:", "the folded bundle on the wire:", "verify_folded_merged, honest", "the stable preprocessed root", "ffi: honest", "ffi: the inner shape")):
            print("  " + l)
T.done("ALL PASS — a folded Stwo settle proof verifies as one shared stark and refuses every forgery")

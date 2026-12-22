//! #247 FOLD CHECK: an inner stwo proof's verification (a small chain proof, A, standing in for a settle proof: folding
//! the VM settle proof itself is the next step) proven as ONE shared stark (the chain, the DEEP quotients, the
//! leaf bridge and the FRI fold), verified through the one entry point L1 will call, record::verify_folded_merged, and
//! every forgery refused: dishonest folds, moved sums, swapped statements, relabelled draws, another statement digest.
//! Prints "ALL REFUSED, HONEST VERIFIES" and exits 0 only when all of it holds (an assert fails otherwise); the test
//! tests/test_a_folded_stwo_settle_verifies_one_shared_stark_and_refuses_every_forgery.py runs it.
//! Every draw's role is derived by the verifier. The chain AIR proves
//! a Felt draw accepted and a Retry draw rejected but leaves a Bits draw free, so a statement that relabels a field-
//! element draw Bits is PROVABLE; only the verifier's derivation of the roles refuses it. Measures the honest verify,
//! then proves and refuses each relabelling, in the prefix and in the tail.
use nado_stwo_settle::blake::bridge::BridgeTamper;
use nado_stwo_settle::blake::chain::{PathTree, Role, TOp, Tamper, capture_deep, entry_ops, prove_chain, verify_chain, prove_merged, record_verify};
use stwo::core::fields::m31::BaseField;
use stwo::core::fields::qm31::SecureField;
use nado_stwo_settle::blake::fold::{DeepTamper, FoldStatement, RowTamper, Tamper as FoldTamper, deep_statement, fri_layers, fri_opens, prove_deep, prove_fold, verify_deep, verify_fold};
use nado_stwo_settle::blake::folded_wire;
use nado_stwo_settle::blake::fri_ref::{fold_subset, fri_trees, opened_from_proof};
use nado_stwo_settle::blake::record::{FoldedError, MergedFolded, InnerShape, entry_digest, prefix_roles, prove_folded, shifts, statement_digest, verifier_tail, verify_folded_merged, with_fri_opens};
use nado_stwo_settle::blake::settle::node_config;

fn main() {
    let cfg = node_config();
    let ops = vec![TOp::Mix(vec![1, 2, 3]), TOp::Draw, TOp::Mix(vec![7; 8]), TOp::Draw, TOp::Draw];
    let (ast, apf) = prove_chain(&ops, &[], cfg, Tamper::None).expect("A proves");
    // #247 selective rounds: a chain row that publishes a compression whose rounds nobody yields, beside the chain's own
    // shape forgeries. An honest proof verifying (record_verify below) is the control.
    let mut chain_ok = true;
    for (name, t) in [("a compression published without its rounds", Tamper::UnprovenRounds), ("a real chain row laid out as padding", Tamper::RealAsPad),
        ("a padding chain row marked real", Tamper::PadAsReal), ("a mix that starts from an older digest", Tamper::StaleDigest)] {
        match prove_chain(&ops, &[], cfg, t) {
            Err(e) => println!("{name}: the prover refuses ({})", &e[..e.len().min(60)]),
            Ok((st, pf)) => {
                let r = verify_chain(&st, pf, cfg);
                println!("{name}: {r:?}");
                chain_ok &= r.is_err();
            }
        }
    }
    println!("every forged chain is refused: {chain_ok}");
    assert!(chain_ok);
    let rec = record_verify(&ast, apf.clone(), cfg).expect("A verifies on the recording channel");
    let inp = capture_deep(&ast, apf.clone(), cfg).expect("capture");
    let pts: Vec<PathTree> = inp.trees.iter().map(|t| PathTree::from_open(t).expect("stwo accepts A's openings")).collect();
    let roots: Vec<usize> = inp.trees.iter()
        .map(|t| rec.ops.iter().position(|o| matches!(o, TOp::Mix(w) if w[..] == t.root[..])).expect("root mixed"))
        .collect();
    let column_log = inp.lifting_log;
    let nq = cfg.fri_config.n_queries;
    let tail = verifier_tail(&rec.ops, &rec.draws, column_log, fri_layers(&cfg.fri_config, column_log), nq).expect("tail");
    let pre = prefix_roles(&rec.ops, &rec.draws, tail.first_draw).expect("prefix roles");
    println!("draws: {} ({} before the tail, {} Felt / {} Retry there); the recording's roles = the derived ones: {}",
        rec.draws.len(), tail.first_draw, pre.iter().filter(|r| **r == Role::Felt).count(), pre.iter().filter(|r| **r == Role::Retry).count(),
        rec.roles[..tail.first_draw] == pre[..] && rec.roles[tail.first_draw..] == tail.roles[..]);
    let ds = deep_statement(&inp).expect("deep statement");
    let (opened, last) = opened_from_proof(cfg.fri_config, column_log, &tail.fri.alphas, &tail.fri.queries, &inp.stwo, &apf.stark.0.fri_proof).expect("opened");
    let fst = FoldStatement { column_log, alphas: tail.fri.alphas.clone(), queries: tail.fri.queries.clone(), opened, last };
    // the stage-8c form, for the size comparison only: the fold as a second proof beside the merged one
    let sep = prove_fold(&fst, cfg.fri_config, cfg, FoldTamper::None).expect("fold proves");
    let sep_fold = sep.stark.size_estimate();
    // #247 step 2b: the standalone fold and DEEP verifiers check commitments[0] against pre_root's empty-tree root
    // (the lone empty leaf); an honest proof verifying is the measurement that it is the root the prover commits
    let fold_ok = verify_fold(&fst, cfg.fri_config, sep, cfg);
    let deep_ok = verify_deep(&ds, prove_deep(&ds, cfg, DeepTamper::None).expect("deep proves"), cfg);
    println!("standalone honest fold / DEEP proofs on pre_root's empty root: {fold_ok:?} / {deep_ok:?}");
    assert!(fold_ok.is_ok() && deep_ok.is_ok(), "the empty preprocessed root is the prover's");
    let inner = InnerShape {
        lifting_log: column_log,
        heights: inp.trees.iter().map(|t| t.height).collect(),
        column_log_sizes: inp.column_log_sizes.clone(),
        shifts: shifts(&inp).expect("shifts"),
        root_ops: roots.clone(),
        grinds: None,                    // the outer Blake chain proof grinds only before its queries
    };
    let (entry, entry_d) = entry_ops(&ast, cfg);
    // L1's side: the digest of the settlement it was asked about, from the statement and the shape, never the bundle
    let want = statement_digest(&entry_d, &inner);
    println!("the verifier's replay of the entry ops = the prover's channel digest: {}", entry_digest(&entry) == entry_d);
    assert!(entry_digest(&entry) == entry_d);
    let fri = fri_trees(&fst, cfg.fri_config, &apf.stark.0.fri_proof).expect("stwo accepts A's FRI openings");
    let bundle_t = |roles: &[Role], ft: FoldTamper| -> Result<MergedFolded, String> {
        prove_folded(entry.clone(), &rec.ops, roles, &pts, &fri, &tail.fri.root_ops, ds.clone(), fst.clone(), &inner, cfg, ft)
    };
    let bundle = |roles: &[Role]| bundle_t(roles, FoldTamper::None);

    let t0 = std::time::Instant::now();
    let honest = bundle(&rec.roles).expect("the shared trace proves");
    let t_p = t0.elapsed();
    let sep_merged = prove_merged(&rec.ops, &rec.roles, &pts, &roots, &ds, &inner, cfg, BridgeTamper::None).expect("merged proves").1.stark.size_estimate();
    println!("one shared stark: {} bytes; stage 8c's merged + fold proofs: {} + {} = {} bytes",
        honest.merged_proof.stark.size_estimate(), sep_merged, sep_fold, sep_merged + sep_fold);
    // #247 step 2: the verifier's stable preprocessed root (blake::pre_root) equals the prover backend's, bit for bit
    {
        use nado_stwo_settle::blake::chain::{merged_preprocessed_root, merged_preprocessed_root_prover};
        // the bundle carries the PCS trees; the statement proven has the FRI layer trees after them
        let proven = with_fri_opens(honest.chain.clone(), &fst, &tail.fri.root_ops, cfg).expect("the fold statement has a shape");
        let lens = proven.shape().expect("chain shape");
        let dshape = ds.shape().expect("deep shape");
        let bshape = nado_stwo_settle::blake::bridge::bridge_shape(&proven, &inner, &ds).expect("bridge shape");
        let fshape = fst.shape(cfg.fri_config).expect("fold shape");
        let t0 = std::time::Instant::now();
        let stable = merged_preprocessed_root(&lens, &dshape, &bshape, Some(&fshape), cfg);
        let t_s = t0.elapsed();
        let t0 = std::time::Instant::now();
        let reference = merged_preprocessed_root_prover(&lens, &dshape, &bshape, Some(&fshape), cfg);
        println!("the stable preprocessed root = the prover's: {} (stable {t_s:?}, prover {:?})", stable == reference, t0.elapsed());
        assert!(stable == reference, "pre_root equals the prover's preprocessed root");
        assert!(stable == honest.merged_proof.stark.commitments[0], "and the root the prover committed");
    }
    // #247 step 3: the bundle L1 receives is BYTES (blake::folded_wire). The honest bundle verifies after a round trip,
    // and every second or broken encoding is refused by the decode, before any proof is checked.
    let bytes = folded_wire::encode(&honest);
    drop(honest);
    let honest = folded_wire::decode(&bytes).expect("the honest encoding decodes");
    println!("the folded bundle on the wire: {} bytes; it re-encodes to the same bytes: {}", bytes.len(), folded_wire::encode(&honest) == bytes);
    let mut wire_ok = true;
    {
        let mut forged = |name: &str, b: Vec<u8>| {
            let r = folded_wire::decode(&b).map(|_| ());
            println!("wire: {name}: {r:?}");
            wire_ok &= r.is_err();
        };
        forged("a trailing byte", [&bytes[..], &[0]].concat());
        forged("one byte short", bytes[..bytes.len() - 1].to_vec());
        forged("over the size cap", vec![0; folded_wire::MAX_BYTES + 1]);
        // the first entry op is the config's Mix: its tag is the byte after the list length
        let mut b = bytes.clone(); b[8] = 3; forged("an op tag out of range", b);
        let mut b = bytes.clone(); b[8] = 1; forged("a Draw carrying the Mix's words", b);
        // the last field is the fold's last-layer constant: P is a second encoding of 0
        let mut b = bytes.clone(); let n = b.len(); b[n - 4..].copy_from_slice(&((1u32 << 31) - 1).to_le_bytes());
        forged("a non-canonical M31 in the fold's constant", b);
    }
    println!("every forged encoding is refused: {wire_ok}");
    assert!(wire_ok, "every forged encoding is refused");
    let t0 = std::time::Instant::now();
    let r = verify_folded_merged(honest, &inner, &want, cfg);
    println!("verify_folded_merged, honest: {r:?} (shared prove {t_p:?}, verify {:?})", t0.elapsed());
    assert!(r.is_ok(), "the honest shared bundle verifies");

    // #247 step 4: the node's entry point, ffi::verify_folded_bytes, on bytes only: L1's shape and digest, the bundle
    {
        use nado_stwo_settle::ffi::{RC_BAD_ARGS, RC_OK, RC_REFUSED, verify_folded_bytes};
        let shape = folded_wire::encode_shape(&inner);
        let back = folded_wire::decode_shape(&shape).map(|s| folded_wire::encode_shape(&s) == shape);
        println!("ffi: the inner shape on the wire: {} bytes; it re-encodes to the same bytes: {back:?}", shape.len());
        assert!(matches!(back, Ok(true)));
        let (rc, why) = verify_folded_bytes(&shape, &want, &bytes);
        println!("ffi: honest: rc {rc} {why}");
        let mut ffi_ok = rc == RC_OK;
        let mut case = |name: &str, want_rc: i32, (rc, why): (i32, String)| {
            println!("ffi: {name}: rc {rc} {why}");
            ffi_ok &= rc == want_rc;
        };
        let mut other = want; other[0] ^= 1;
        case("another statement digest", RC_REFUSED, verify_folded_bytes(&shape, &other, &bytes));
        case("a bundle one byte short", RC_REFUSED, verify_folded_bytes(&shape, &want, &bytes[..bytes.len() - 1]));
        case("an empty bundle", RC_REFUSED, verify_folded_bytes(&shape, &want, &[]));
        case("a digest of 31 bytes", RC_BAD_ARGS, verify_folded_bytes(&shape, &want[..31], &bytes));
        case("a shape with a trailing byte", RC_BAD_ARGS, verify_folded_bytes(&[&shape[..], &[0]].concat(), &want, &bytes));
        let mut s2 = shape.clone(); s2[0] ^= 1;
        case("another inner shape (lifting log)", RC_REFUSED, verify_folded_bytes(&s2, &want, &bytes));
        let mut i4 = inner.clone();
        i4.grinds = Some((16, 24));
        case("another inner shape (grinds named)", RC_REFUSED, verify_folded_bytes(&folded_wire::encode_shape(&i4), &want, &bytes));
        println!("ffi: the entry point verifies the honest bundle and refuses every other case: {ffi_ok}");
        assert!(ffi_ok, "the FFI entry point's verdicts");
        // #247 step 5: the honest bytes for the Python binding's check (execnode/stwo_settle_native.verify_folded), run
        // against the node's STABLE build of the library — the prover only runs here, under nightly
        if let Ok(dir) = std::env::var("NADO_FOLD_DUMP") {
            for (name, b) in [("shape.bin", &shape[..]), ("digest.bin", &want[..]), ("bundle.bin", &bytes[..])] {
                std::fs::write(std::path::Path::new(&dir).join(name), b).expect("write the honest bytes");
            }
            println!("ffi: the honest shape, digest and bundle were written to NADO_FOLD_DUMP");
        }
    }

    // stage 11: the fold now lives in the shared trace; every dishonest fold, and every way of moving its sums or
    // swapping its statement, must be refused by the ONE verifier
    let mut shared_ok = true;
    let mut refuse = |name: &str, r: Result<(), FoldedError>| {
        println!("{name}: {r:?}");
        shared_ok &= r.is_err();
    };
    for (name, tm) in [("a flipped position bit in the fold", FoldTamper::FlipBit), ("a forged twiddle in the fold", FoldTamper::WrongTwiddle),
        ("a forged fold output", FoldTamper::WrongFold),
        // stage 12: the butterflies' shape is witness in the shared trace too
        ("a real butterfly laid out as padding", FoldTamper::Bfly(RowTamper::Pad(1))),
        ("a butterfly marked padding that still links", FoldTamper::Bfly(RowTamper::Free(1))),
        ("one butterfly's row twice", FoldTamper::Bfly(RowTamper::Dup(2))), ("a butterfly claiming another row's id", FoldTamper::Bfly(RowTamper::Id(2))),
        ("a point row claiming another row's id", FoldTamper::Point(RowTamper::Id(2))),
        ("a padding row spliced into a point chain", FoldTamper::Point(RowTamper::Splice(2))),
        ("a point constant not the shape's", FoldTamper::Point(RowTamper::Shape(1))),
        ("a butterfly constant not the shape's", FoldTamper::BShape(3))] {
        match bundle_t(&rec.roles, tm) {
            Err(e) => println!("{name}: the prover refuses ({})", &e[..e.len().min(60)]),
            Ok(b) => refuse(name, verify_folded_merged(b, &inner, &want, cfg)),
        }
    }
    let one = SecureField::from(BaseField::from(1));
    let mut b = bundle(&rec.roles).unwrap();
    b.merged_proof.fold_sums[0] += one;
    b.merged_proof.fold_sums[1] -= one;
    refuse("one unit moved between the fold's two claimed sums", verify_folded_merged(b, &inner, &want, cfg));
    let mut b = bundle(&rec.roles).unwrap();
    b.merged_proof.fold_sums[0] += one;
    b.merged_proof.bridge_sum -= one;
    refuse("one unit moved from the fold's sums to the bridge's", verify_folded_merged(b, &inner, &want, cfg));
    let mut b = bundle(&rec.roles).unwrap();
    b.merged_proof.fold_sums.clear();
    refuse("the fold's sums dropped (a proof without the fold)", verify_folded_merged(b, &inner, &want, cfg));
    let mut b = bundle(&rec.roles).unwrap();
    b.fold.last += one;
    refuse("the fold statement's last layer changed after proving", verify_folded_merged(b, &inner, &want, cfg));
    let (chain, merged_proof) = prove_merged(&rec.ops, &rec.roles, &pts, &roots, &ds, &inner, cfg, BridgeTamper::None).unwrap();
    refuse("stage 8c's merged proof alone (no fold in it)",
        verify_folded_merged(MergedFolded { entry: entry.clone(), chain, deep: ds.clone(), merged_proof, fold: fst.clone() }, &inner, &want, cfg));
    // #247: a FRI layer's opened values, tied to the layer's commitment. Two values of one subset, neither the query's
    // own, move so that the subset still folds to the same value: every link the fold makes still holds, so the fold
    // alone accepts the statement (shown first), and only the layer's Merkle path can refuse it. The prover climbs the
    // moved leaves with the honest siblings, so its statement is exactly the one the verifier writes.
    for layer in 0..tail.fri.alphas.len() {
        let mut moved = fst.clone();
        let steps: Vec<u32> = fst.opened[0].iter().map(|v| v.len().ilog2()).collect();
        let below: u32 = steps[..layer].iter().sum();
        let at = fst.queries[0] >> below;
        let step = steps[layer];
        if step < 2 {
            continue; // two values: nothing but the query's own and one other
        }
        let own = at & ((1 << step) - 1);
        let (i, j) = ((own + 1) % (1 << step), (own + 2) % (1 << step));
        let weight = |x: usize| {
            let mut unit = vec![one - one; 1 << step];
            unit[x] = one;
            fold_subset(layer, column_log - below, step, at - own, &unit, tail.fri.alphas[layer])
        };
        let (wi, wj) = (weight(i), weight(j));
        moved.opened[0][layer][i] += wj;
        moved.opened[0][layer][j] -= wi;
        let alone = prove_fold(&moved, cfg.fri_config, cfg, FoldTamper::None).expect("the moved fold proves");
        let alone = verify_fold(&moved, cfg.fri_config, alone, cfg);
        let mut trees = fri.clone();
        for (t, o) in trees.iter_mut().zip(fri_opens(&moved, cfg.fri_config).expect("the moved statement has a shape")) {
            for (p, (_, leaf)) in t.queries.iter_mut().zip(o.queries) {
                p.leaf = leaf;
            }
        }
        let name = format!("FRI layer {layer}: opened values its commitment does not hold (the fold alone: {alone:?})");
        assert!(alone.is_ok(), "the fold alone accepts the moved values, or this case shows nothing");
        match prove_folded(entry.clone(), &rec.ops, &rec.roles, &pts, &trees, &tail.fri.root_ops, ds.clone(), moved, &inner, cfg, FoldTamper::None) {
            Err(e) => panic!("{name}: the prover refused ({e}), so the case is not shown"),
            Ok(b) => refuse(&name, verify_folded_merged(b, &inner, &want, cfg)),
        }
    }
    assert!(shared_ok, "every shared-trace forgery is refused");

    let mut refused_all = true;
    let mut relabel = |name: &str, at: usize| {
        let mut roles = rec.roles.clone();
        roles[at] = Role::Bits;
        // the AIR leaves a Bits draw free: the relabelled statement must PROVE, or this case shows nothing
        let r = match bundle(&roles) {
            Err(e) => { println!("{name}: the prover refused ({e}), so the case is not shown"); refused_all = false; return; }
            Ok(b) => verify_folded_merged(b, &inner, &want, cfg),
        };
        println!("{name}: {r:?}");
        refused_all &= r == Err(FoldedError::Roles);
    };
    let first_felt = pre.iter().position(|r| *r == Role::Felt).expect("a prefix felt draw");
    relabel("an interaction-element draw (prefix) relabelled Bits", first_felt);
    relabel("the last prefix draw relabelled Bits", tail.first_draw - 1);
    relabel("the composition coefficient's draw (tail) relabelled Bits", tail.first_draw + tail.roles.iter().position(|r| *r == Role::Felt).unwrap());
    let alpha0 = tail.first_draw + tail.roles.len() - tail.fri.roles.len() + tail.fri.roles.iter().position(|r| *r == Role::Felt).unwrap();
    relabel("the first FRI alpha's draw relabelled Bits", alpha0);
    // and the derivation itself: a rejected draw mid-group is stwo's retry (Retry, then the next draw); a group ENDING
    // in a rejected draw is not stwo's
    let mut d = rec.draws.clone();
    d[first_felt] = [u32::MAX; 8];
    let r = prefix_roles(&rec.ops, &d, tail.first_draw);
    println!("a rejected draw mid-group (stwo retries): {r:?}");
    refused_all &= r.as_ref().map(|v| v[first_felt] == Role::Retry).unwrap_or(false);
    let mut d = rec.draws.clone();
    d[tail.first_draw - 1] = [u32::MAX; 8];
    let r = prefix_roles(&rec.ops, &d, tail.first_draw);
    println!("a prefix group ending in a rejected draw: {r:?}");
    refused_all &= r.is_err();
    // the statement digest: an honest bundle asked about ANOTHER settlement, and a bundle whose entry is changed
    let r = verify_folded_merged(bundle(&rec.roles).unwrap(), &inner, &statement_digest(&[0; 8], &inner), cfg);
    println!("an honest bundle, but L1 asked about another statement: {r:?}");
    refused_all &= r == Err(FoldedError::Digest);
    let mut b = bundle(&rec.roles).unwrap();
    b.entry[0] = TOp::Mix(vec![0xdead]);
    let r = verify_folded_merged(b, &inner, &want, cfg);
    println!("a bundle whose entry names another statement: {r:?}");
    refused_all &= r == Err(FoldedError::Digest);
    let mut i2 = inner.clone();
    i2.lifting_log += 1;
    let r = verify_folded_merged(bundle(&rec.roles).unwrap(), &inner, &statement_digest(&entry_d, &i2), cfg);
    println!("the right statement, but L1's shape differs: {r:?}");
    refused_all &= r == Err(FoldedError::Digest);
    // #247: the shape names whether the inner proof grinds. Naming grinds this inner proof never made is another
    // statement (another digest), and even under its own digest the tail reader finds no such grinds and refuses.
    let mut i3 = inner.clone();
    i3.grinds = Some((nado_stwo_settle::blake::grind::COMPOSITION_POW_BITS, nado_stwo_settle::blake::grind::OODS_POW_BITS));
    let d3 = statement_digest(&entry_d, &i3);
    let r = verify_folded_merged(bundle(&rec.roles).unwrap(), &i3, &d3, cfg);
    println!("a shape naming grinds the inner proof never made: digest differs {}, verdict {r:?}", d3 != statement_digest(&entry_d, &inner));
    refused_all &= d3 != statement_digest(&entry_d, &inner) && matches!(r, Err(FoldedError::Tail(_)));
    assert!(refused_all, "every relabelling is refused");
    println!("ALL REFUSED, HONEST VERIFIES");
}

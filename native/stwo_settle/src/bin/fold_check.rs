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
use nado_stwo_settle::blake::deep_ref::{answer, batches};
use nado_stwo_settle::blake::fri_ref::{fold_subset, fri_trees, opened_from_proof};
use nado_stwo_settle::blake::record::{FoldedError, MergedFolded, InnerShape, entry_digest, prefix_roles, prove_folded, shifts, statement_digest, verifier_tail, verify_folded_merged, with_fri_opens};
use nado_stwo_settle::blake::settle::node_config;

/// A non-zero vector d with sum_j d_j * w[j] = 0 (five vectors in four dimensions always have one).
fn kernel(w: &[[BaseField; 4]]) -> Vec<BaseField> {
    let (zero, one) = (BaseField::from(0), BaseField::from(1));
    let mut m: Vec<Vec<BaseField>> = (0..4).map(|r| w.iter().map(|c| c[r]).collect()).collect();
    let mut pivots: Vec<usize> = vec![];
    for col in 0..w.len() {
        let row = pivots.len();
        let Some(p) = (row..m.len()).find(|&r| m[r][col] != zero) else {
            // the free column: its own coefficient is one, each pivot's cancels it
            let mut d = vec![zero; w.len()];
            d[col] = one;
            pivots.iter().enumerate().for_each(|(r, &c)| d[c] = -m[r][col]);
            return d;
        };
        m.swap(row, p);
        let inv = m[row][col].inverse();
        m[row].iter_mut().for_each(|x| *x *= inv);
        let pivot = m[row].clone();
        for (_, line) in m.iter_mut().enumerate().filter(|(r, _)| *r != row) {
            let f = line[col];
            line.iter_mut().zip(&pivot).for_each(|(x, y)| *x -= f * *y);
        }
        pivots.push(col);
    }
    unreachable!("more vectors than dimensions")
}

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
        prove_folded(entry.clone(), &rec.ops, roles, &pts, &fri, &tail.fri.root_ops, &ds, fst.clone(), &inner, cfg, ft)
    };
    let bundle = |roles: &[Role]| bundle_t(roles, FoldTamper::None);

    let t0 = std::time::Instant::now();
    let honest = bundle(&rec.roles).expect("the shared trace proves");
    let t_p = t0.elapsed();
    let (pcs_chain, sep_merged) = prove_merged(&rec.ops, &rec.roles, &pts, &roots, &ds, &inner, cfg, BridgeTamper::None).expect("merged proves");
    let sep_merged = sep_merged.stark.size_estimate();
    println!("one shared stark: {} bytes; stage 8c's merged + fold proofs: {} + {} = {} bytes",
        honest.merged_proof.stark.size_estimate(), sep_merged, sep_fold, sep_merged + sep_fold);
    // #247 step 2: the verifier's stable preprocessed root (blake::pre_root) equals the prover backend's, bit for bit
    {
        use nado_stwo_settle::blake::chain::{merged_preprocessed_root, merged_preprocessed_root_prover};
        let proven = with_fri_opens(pcs_chain, &fst, &tail.fri.root_ops, cfg).expect("the fold has a shape");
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
    let t0 = std::time::Instant::now();
    let r = verify_folded_merged(honest, &inner, &want, cfg);
    println!("verify_folded_merged, honest: {r:?} (shared prove {t_p:?}, verify {:?})", t0.elapsed());
    assert!(r.is_ok(), "the honest shared bundle verifies");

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
    b.opened[0][0][0] += one;
    refuse("an opened FRI value changed after proving", verify_folded_merged(b, &inner, &want, cfg));
    // the preprocessed tree's root is the verifier's own constant (chain::public_root): its words are public terms
    let mut b = bundle(&rec.roles).unwrap();
    let TOp::Mix(w) = &mut b.ops[roots[0]] else { panic!("a root is mixed") };
    w[0] ^= 1;
    refuse("another root for the preprocessed tree", verify_folded_merged(b, &inner, &want, cfg));
    let (chain, merged_proof) = prove_merged(&rec.ops, &rec.roles, &pts, &roots, &ds, &inner, cfg, BridgeTamper::None).unwrap();
    refuse("stage 8c's merged proof alone (no fold in it)",
        verify_folded_merged(MergedFolded { entry: entry.clone(), ops: chain.ops, draws: chain.draws, fin: chain.fin, opened: fst.opened.clone(), merged_proof }, &inner, &want, cfg));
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
        match prove_folded(entry.clone(), &rec.ops, &rec.roles, &pts, &trees, &tail.fri.root_ops, &ds, moved, &inner, cfg, FoldTamper::None) {
            Err(e) => panic!("{name}: the prover refused ({e}), so the case is not shown"),
            Ok(b) => refuse(&name, verify_folded_merged(b, &inner, &want, cfg)),
        }
    }
    // #247: the opened PCS leaves are private to the shared trace, so no bundle can show a changed one: only a prover can
    // open a leaf the commitment does not hold. Five cells of query 0's trace leaf move along the kernel of their DEEP
    // weights: the answer is unchanged, DEEP alone accepts the moved row (shown first), the bridge carries the same
    // moved words to both sides, and only the leaf's Merkle path can refuse it.
    {
        let bs = batches(&inp);
        let (q, off, zero) = (ds.queries[0], inner.column_log_sizes[0].len(), BaseField::from(0));
        let at = |row: &[BaseField]| answer(&bs, column_log, q, row);
        let base = at(&vec![zero; ds.rows[0].len()]);
        let weights: Vec<[BaseField; 4]> = (0..5).map(|j| {
            let mut unit = vec![zero; ds.rows[0].len()];
            unit[off + j] = BaseField::from(1);
            (at(&unit) - base).to_m31_array()
        }).collect();
        let delta = kernel(&weights);
        let (mut moved, mut trees) = (ds.clone(), pts.clone());
        for (j, d) in delta.iter().enumerate() {
            moved.rows[0][off + j] += *d;
            trees[1].queries[0].leaf[j] = moved.rows[0][off + j].0;
        }
        assert!(moved.rows[0] != ds.rows[0], "the row moved");
        let alone = verify_deep(&moved, prove_deep(&moved, cfg, DeepTamper::None).expect("the moved row proves"), cfg);
        let name = format!("an opened trace leaf its commitment does not hold (DEEP alone: {alone:?})");
        assert!(alone.is_ok(), "DEEP alone accepts the moved row, or this case shows nothing");
        match prove_folded(entry.clone(), &rec.ops, &rec.roles, &trees, &fri, &tail.fri.root_ops, &moved, fst.clone(), &inner, cfg, FoldTamper::None) {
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
        // the verifier writes the roles itself, so what was proven under others is a proof of another statement
        refused_all &= matches!(r, Err(FoldedError::Chain(_)));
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

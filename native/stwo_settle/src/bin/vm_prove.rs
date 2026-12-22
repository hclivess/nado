//! Prove + verify the execution of a list of zkvm2 calls (blake/vm_air.rs), then try forged statements against the
//! honest proof. Input (stdin), 256-bit values as 64 hex digits, big-endian:
//!   PROG <n>                       a method; then n lines   I <op id> <d> <s> <imm>
//!   CALL <prog index> <n_steps>    a call; then             ARGS <v>...   CTX <4 v>   ACTX <4 v>   IO <kind> <a> <b> (each)
//! Output (one line per item):
//!   HONEST ok|<error>|prover_refused <error>   (with VM_TAMPER=<name> the witness is a dishonest one, vm_air::Tamper,
//!                                              and nothing else runs)
//!   FORGE <name> refused|ACCEPTED              each forged statement against the honest proof
//!   TIME calls=<..> steps=<..> prove_ms=<..> verify_ms=<..> proof_bytes=<..>
use std::io::{self, Read};
use std::time::Instant;

use nado_stwo_settle::blake::vm_air::{self, Tamper, debug_cpu_constraints, node_config, probe_free_cells, prove_vm, verify_vm};
use nado_stwo_settle::vm::{self, VmStatement, W};

fn parse() -> (VmStatement, String) {
    let mut text = String::new();
    io::stdin().read_to_string(&mut text).expect("stdin");
    (vm::parse_statement(&text).expect("statement"), text)
}

fn main() {
    if std::env::var("VM_PREROOT").is_ok() {
        // the preprocessed commitment at the node config, for vm_air::PREPROCESSED_ROOT (no statement needed)
        let r = nado_stwo_settle::blake::vm_air::preprocessed_root(node_config());
        println!("PREROOT {}", r.0.iter().map(|b| format!("{b:02x}")).collect::<String>());
        return;
    }
    let (st, st_text) = parse();
    if std::env::var("VM_DEBUG").is_ok() {
        match debug_cpu_constraints(&st) {
            Ok(()) => println!("DEBUG every CPU constraint holds on every row"),
            Err(e) => println!("DEBUG {e}"),
        }
        return;
    }
    if let Ok(n) = std::env::var("VM_PROBE") {
        let rep = probe_free_cells(&st, n.parse().unwrap()).expect("probe");
        let mut by: std::collections::BTreeMap<String, usize> = Default::default();
        for h in &rep.harmless {
            let (o, cell) = h.split_once(':').unwrap();
            let col: String = cell.chars().take_while(|c| c.is_ascii_alphabetic() || *c == '_').collect();
            *by.entry(format!("{o}:{col}")).or_default() += 1;
        }
        for (k, v) in &by {
            println!("HARMLESS {k} x{v}");
        }
        for h in &rep.harmful {
            println!("HARMFUL {h}");
        }
        println!("PROBE probed={} accepted_harmless={} accepted_harmful={}", rep.probed, rep.harmless.len(), rep.harmful.len());
        return;
    }
    let tamper = match std::env::var("VM_TAMPER").as_deref() {
        Ok("mul_result") => Tamper::MulResult,
        Ok("jnz_not_taken") => Tamper::JnzNotTaken,
        Ok("stray_write") => Tamper::StrayWrite,
        Ok("hash_state") => Tamper::HashState,
        Ok("lt_flipped") => Tamper::LtFlipped,
        Ok("force_revert") => Tamper::ForceRevert,
        Ok(x) => panic!("unknown tamper {x}"),
        Err(_) => Tamper::None,
    };
    let cfg = node_config();
    let t = Instant::now();
    let proof = match prove_vm(&st, cfg, tamper) {
        Ok(p) => p,
        Err(e) => {
            println!("HONEST prover_refused {e}");
            return;
        }
    };
    let prove_ms = t.elapsed().as_secs_f64() * 1e3;
    let size = proof.stark.size_estimate();
    let t = Instant::now();
    let honest = verify_vm(&st, proof.clone(), cfg);
    let verify_ms = t.elapsed().as_secs_f64() * 1e3;
    println!("HONEST {}", match &honest { Ok(()) => "ok".to_string(), Err(e) => format!("{e:?}") });
    // #247: the same verifier, replayed on the recording channel, reaches the same verdict, and its transcript begins
    // with exactly the statement's entry ops (the part L1 recomputes from the statement it holds).
    let recorded = nado_stwo_settle::blake::vm_air::record_verify_vm(&st, proof.clone(), cfg);
    let (entry, _) = nado_stwo_settle::blake::vm_air::vm_entry_ops(&st, cfg);
    match &recorded {
        Ok(r) => println!("RECORDED ok ops={} draws={} pow={} entry_prefix={}", r.ops.len(), r.draws.len(),
                          r.pow.len(), r.ops.len() >= entry.len() && r.ops[..entry.len()] == entry[..]),
        Err(e) => println!("RECORDED {e:?}"),
    }
    // #247: the DEEP inputs of THIS proof (vm_air::capture_deep_vm, grind-aware), held to the AIR's model: the model's
    // answer equals stwo's fri_answers at every query, every opened path climbs to its tree's root, and every root is
    // one the recorded transcript mixed (so the openings are the committed trees, not trees beside them).
    match (vm_air::capture_deep_vm(&st, proof.clone(), cfg), &recorded) {
        (Ok(inp), Ok(r)) => {
            use nado_stwo_settle::blake::{chain::TOp, deep_ref, merkle_ref};
            let bs = deep_ref::batches(&inp);
            let answers = inp.positions.iter().zip(&inp.rows).zip(&inp.stwo)
                .filter(|((q, row), want)| deep_ref::answer(&bs, inp.lifting_log, **q, row) == **want).count();
            let paths = inp.trees.iter()
                .filter(|t| merkle_ref::paths(t).is_ok_and(|ps| ps.iter().all(|p| merkle_ref::root_of(t.height, p) == t.root)))
                .count();
            let mixed = inp.trees.iter()
                .filter(|t| r.ops.iter().any(|o| matches!(o, TOp::Mix(w) if w[..] == t.root[..])))
                .count();
            println!("CAPTURED ok queries={} answers={} trees={} paths={} roots_mixed={}", inp.positions.len(), answers,
                     inp.trees.len(), paths, mixed);
            // #247: the GRINDING tail read back out of the recording determines exactly what the capture used: the
            // OODS point (every sample point's base), the query positions, the DEEP coefficient's sampled values. And a
            // transcript whose grind is missing, at other bits, or checks one nonce and mixes another is refused.
            use nado_stwo_settle::blake::{fold::fri_layers, record};
            let (cl, nl, nq) = (inp.lifting_log, fri_layers(&cfg.fri_config, inp.lifting_log), cfg.fri_config.n_queries);
            match record::verifier_tail_grinding(&r.ops, &r.draws, cl, nl, nq) {
                Ok(tail) => {
                    let oods = inp.samples.last().and_then(|t| t.first()).and_then(|c| c.first()).map(|s| s.point);
                    let flat: Vec<u32> = deep_ref::flat_values(&inp).iter()
                        .flat_map(|v| v.to_m31_array().map(|m| m.0)).collect();
                    let mut refused = 0;
                    let tries: Vec<Vec<TOp>> = {
                        let pows: Vec<usize> = r.ops.iter().enumerate().filter(|(_, o)| matches!(o, TOp::Pow(..))).map(|(i, _)| i).collect();
                        let mut v = vec![];
                        for &p in pows.iter().rev().skip(1).take(2) {      // the OODS and composition grinds (not FRI's, not interaction's)
                            let mut a = r.ops.clone(); if let TOp::Pow(b, n) = a[p].clone() { a[p] = TOp::Pow(b - 1, n); } v.push(a);
                            let mut a = r.ops.clone(); if let TOp::Pow(b, n) = a[p].clone() { a[p] = TOp::Pow(b, n ^ 1); } v.push(a);
                            let mut a = r.ops.clone(); a.drain(p..p + 2); v.push(a);
                        }
                        v
                    };
                    for t in &tries { if record::verifier_tail_grinding(t, &r.draws, cl, nl, nq).is_err() { refused += 1; } }
                    let plain = record::verifier_tail(&r.ops, &r.draws, cl, nl, nq).is_err();
                    println!("TAIL ok oods={} queries={} sampled={} nonces={} forged_refused={}/{} no_grind_tail_refused={}",
                             Some(tail.oods) == oods, tail.fri.queries == inp.positions, tail.sampled == flat,
                             tail.nonces.is_some(), refused, tries.len(), plain);
                    // #247 step 3: the shape L1 computes from the statement (and the bundle's range-checked blake_log)
                    // equals the shape read off THIS proof, field for field, and a blake_log outside the verifier's
                    // range names no shape at all.
                    {
                        use nado_stwo_settle::blake::{chain::TOp, grind, record::{InnerShape, shifts}};
                        let from_proof = (|| -> Option<InnerShape> {
                            Some(InnerShape {
                                lifting_log: cl,
                                heights: inp.trees.iter().map(|t| t.height).collect(),
                                column_log_sizes: inp.column_log_sizes.clone(),
                                shifts: shifts(&inp)?,
                                root_ops: inp.trees.iter()
                                    .map(|t| r.ops.iter().position(|o| matches!(o, TOp::Mix(w) if w[..] == t.root[..])))
                                    .collect::<Option<_>>()?,
                                grinds: Some((grind::COMPOSITION_POW_BITS, grind::OODS_POW_BITS)),
                            })
                        })();
                        let from_statement = vm_air::vm_inner_shape(&st, proof.blake_log, cfg);
                        let same = match (&from_proof, &from_statement) {
                            (Some(a), Ok(b)) => (a.lifting_log, &a.heights, &a.column_log_sizes.0, &a.shifts, &a.root_ops, a.grinds)
                                == (b.lifting_log, &b.heights, &b.column_log_sizes.0, &b.shifts, &b.root_ops, b.grinds),
                            _ => false,
                        };
                        let low = vm_air::vm_inner_shape(&st, 3, cfg).is_err();
                        let high = vm_air::vm_inner_shape(&st, vm_air::MAX_BLAKE_LOG + 1, cfg).is_err();
                        // the largest size in range would look one XOR table up more than p times; the next smaller does not
                        let over = vm_air::vm_inner_shape(&st, vm_air::MAX_BLAKE_LOG, cfg).is_err()
                            && vm_air::vm_inner_shape(&st, vm_air::MAX_BLAKE_LOG - 1, cfg).is_ok();
                        println!("SHAPE from_statement_equals_proof={same} blake_log={} out_of_range_refused={} uses_past_the_field_refused={}",
                                 proof.blake_log, low && high, over);
                    }
                    // #247: fold THIS proof end to end (vm_air::fold_vm): its whole verifier transcript, its DEEP quotients,
                    // its Merkle openings and its FRI folding proven as ONE shared stark, then verified the way L1 will:
                    // from the statement TEXT and the prover's blake_log alone (ffi::verify_folded_statement_bytes).
                    // Opt-in (VM_FOLD=1): the shared prove is minutes, and check 2d must stay cheap.
                    if std::env::var("VM_FOLD").is_ok() {
                        let fold = || -> Result<String, String> {
                            let t0 = Instant::now();
                            let (blog, bytes) = vm_air::fold_vm(&st, proof.clone(), cfg)?;
                            let prove_ms = t0.elapsed().as_millis();
                            use nado_stwo_settle::ffi::{RC_OK, verify_folded_statement_bytes};
                            let l1 = |blog: u32, b: &[u8]| verify_folded_statement_bytes(st_text.as_bytes(), blog, b);
                            let t0 = Instant::now();
                            let ok = l1(blog, &bytes);
                            let verify_ms = t0.elapsed().as_millis();
                            // another in-range blake_log names another shape, and the bundle must be refused under it
                            let other = l1(blog + 1, &bytes).0 != RC_OK;
                            let oor = l1(vm_air::MAX_BLAKE_LOG + 1, &bytes).0 != RC_OK;
                            let (refused, tried) = forged_bundles(&bytes, |b| l1(blog, b));
                            // VM_FOLD_DUMP=<dir>: the bundle and its blake_log, for the node's Python binding over the
                            // node's own (stable, prover-free) build of the library
                            if let Ok(d) = std::env::var("VM_FOLD_DUMP") {
                                std::fs::write(format!("{d}/bundle.bin"), &bytes).map_err(|e| e.to_string())?;
                                std::fs::write(format!("{d}/blake_log.txt"), blog.to_string()).map_err(|e| e.to_string())?;
                            }
                            let (_, b) = nado_stwo_settle::blake::folded_wire::decode(&bytes).map_err(|e| format!("{e:?}"))?;
                            Ok(format!("verify_rc={} shared_stark={} wire={} prove_ms={prove_ms} verify_ms={verify_ms} \
                                        other_blake_log_refused={other} out_of_range_blake_log_refused={oor} forged_refused={refused}/{tried}",
                                       ok.0, b.merged_proof.stark.size_estimate(), bytes.len()))
                        };
                        match fold() { Ok(s) => println!("FOLDED {s}"), Err(e) => println!("FOLDED err {e}") }
                    }
                }
                Err(e) => println!("TAIL {e:?}"),
            }
        }
        (Err(e), _) => println!("CAPTURED {e}"),
        (_, Err(_)) => println!("CAPTURED no recording"),
    }
    if tamper != Tamper::None {
        return;
    }

    let edit = |f: &dyn Fn(&mut VmStatement)| { let mut s = st.clone(); f(&mut s); s };
    let bump = |x: &W| vm::add(x, &vm::from_u64(1)).0;
    let mut forged: Vec<(String, VmStatement)> = vec![];
    let last = st.calls.len() - 1;
    for (tag, ci) in [("first", 0), ("last", last)] {
        let c = &st.calls[ci];
        // every io entry: its value, its key, its kind; and the log with one dropped, one added, two swapped
        for (j, e) in c.io.iter().enumerate() {
            forged.push((format!("{tag}.io{j}.b"), edit(&|s| s.calls[ci].io[j].b = bump(&s.calls[ci].io[j].b))));
            forged.push((format!("{tag}.io{j}.a"), edit(&|s| s.calls[ci].io[j].a = bump(&s.calls[ci].io[j].a))));
            let other = if e.kind == vm::io::SSTORE { vm::io::PAY } else { vm::io::SSTORE };
            forged.push((format!("{tag}.io{j}.kind"), edit(&|s| s.calls[ci].io[j].kind = other)));
        }
        let n = c.io.len();
        if n >= 2 {
            forged.push((format!("{tag}.io_dropped"), edit(&|s| { s.calls[ci].io.remove(0); })));
            forged.push((format!("{tag}.io_swapped"), edit(&|s| s.calls[ci].io.swap(0, 1))));
        }
        forged.push((format!("{tag}.io_added"), edit(&|s| {
            // a copy of the first entry, or (an empty log: a call that reverts before any io) an SSTORE of 0 to 0
            let e = s.calls[ci].io.first().copied().unwrap_or(vm::IoEntry { kind: vm::io::SSTORE, a: vm::ZERO, b: vm::ZERO });
            s.calls[ci].io.insert(0, e);
        })));
        for i in 0..c.args.len() {
            forged.push((format!("{tag}.arg{i}"), edit(&|s| s.calls[ci].args[i] = bump(&s.calls[ci].args[i]))));
        }
        forged.push((format!("{tag}.arg_appended"), edit(&|s| s.calls[ci].args.push(vm::ZERO))));
        for i in 0..4 {
            forged.push((format!("{tag}.ctx{i}"), edit(&|s| s.calls[ci].ctx[i] = bump(&s.calls[ci].ctx[i]))));
            forged.push((format!("{tag}.actx{i}"), edit(&|s| s.calls[ci].actx[i] = bump(&s.calls[ci].actx[i]))));
        }
        forged.push((format!("{tag}.n_steps+1"), edit(&|s| s.calls[ci].n_steps += 1)));
        forged.push((format!("{tag}.n_steps-1"), edit(&|s| s.calls[ci].n_steps -= 1)));
        if st.progs.len() > 1 {
            forged.push((format!("{tag}.other_program"), edit(&|s| s.calls[ci].prog = (s.calls[ci].prog + 1) % s.progs.len())));
        }
    }
    // the code: every MOVI immediate and every instruction's register of the first program the first call runs
    let p0 = st.calls[0].prog;
    for (pc, ins) in st.progs[p0].iter().enumerate() {
        if ins.op == vm::op::MOVI {
            forged.push((format!("code.movi{pc}"), edit(&|s| s.progs[p0][pc].imm = bump(&s.progs[p0][pc].imm))));
        }
        if !matches!(ins.op, vm::op::DIVMOD | vm::op::DIVMODW) {
            forged.push((format!("code.dreg{pc}"), edit(&|s| s.progs[p0][pc].d = (s.progs[p0][pc].d + 1) % 7)));
        }
    }
    if st.calls.len() >= 2 {
        forged.push(("calls_swapped".into(), edit(&|s| s.calls.swap(0, 1))));
        forged.push(("io_moved_between_calls".into(), edit(&|s| {
            let (a, b) = (s.calls[0].io.clone(), s.calls[1].io.clone());
            s.calls[0].io = b;
            s.calls[1].io = a;
        })));
        forged.push(("call_dropped".into(), edit(&|s| { s.calls.pop(); })));
    }
    for (ci, c) in st.calls.iter().enumerate() {
        if let Some(kd) = c.revert {
            forged.push((format!("call{ci}.revert_kind"), edit(&|s| s.calls[ci].revert = Some((kd + 1) % 13))));
            forged.push((format!("call{ci}.revert_to_return"), edit(&|s| s.calls[ci].revert = None)));
            forged.push((format!("call{ci}.revert_n_steps+1"), edit(&|s| s.calls[ci].n_steps += 1)));
            if !c.io.is_empty() {
                forged.push((format!("call{ci}.revert_io_dropped"), edit(&|s| { s.calls[ci].io.pop(); })));
            }
        } else {
            forged.push((format!("call{ci}.return_to_revert"), edit(&|s| s.calls[ci].revert = Some(vm::revert::REQUIRE))));
        }
    }
    // the PROOF's own data that is not a STARK: the table multiplicities (fixed in the transcript before the lookup
    // challenges). Each mutation of the honest proof must be refused.
    let mut mutants: Vec<(String, vm_air::VmProof)> = vec![];
    if let Some(i) = proof.tab_mult.iter().position(|&m| m > 0) {
        let mut p1 = proof.clone();
        p1.tab_mult[i] += 1;
        mutants.push(("tab_mult+1".into(), p1));
        let mut p2 = proof.clone();
        p2.tab_mult[i] -= 1;
        mutants.push(("tab_mult-1".into(), p2));
        if let Some(j) = proof.tab_mult.iter().position(|&m| m == 0) {
            let mut p3 = proof.clone();
            p3.tab_mult.swap(i, j);
            mutants.push(("tab_mult_moved".into(), p3));
        }
        let mut p4 = proof.clone();
        p4.tab_mult.push(0);
        mutants.push(("tab_mult_extra".into(), p4));
    }
    for (name, mp) in mutants {
        let r = verify_vm(&st, mp, cfg);
        println!("MUTATE {name} {}", if r.is_ok() { "ACCEPTED".to_string() } else { format!("refused {}", short(&format!("{:?}", r.unwrap_err()))) });
    }
    let mut accepted = 0;
    for (name, fst) in &forged {
        if fst == &st {
            continue; // an edit that changes nothing (e.g. a register already that value) is no forgery
        }
        let r = verify_vm(fst, proof.clone(), cfg);
        if r.is_ok() {
            accepted += 1;
        }
        println!("FORGE {name} {}", match r { Err(e) => format!("refused {}", short(&format!("{e:?}"))), Ok(()) => "ACCEPTED".into() });
    }
    let steps: usize = st.calls.iter().map(|c| c.n_steps).sum();
    println!("FORGED total={} accepted={accepted}", forged.len());
    println!("TIME calls={} steps={steps} prove_ms={prove_ms:.0} verify_ms={verify_ms:.1} proof_bytes={size}", st.calls.len());
}

fn short(s: &str) -> String {
    s.chars().take(60).collect()
}

/// #247: every bundle that says something else than the honest one, handed to L1's verdict `l1`. (refused, tried), one
/// FORGED line each: a changed public part must fail the REPLAY (the verifier's own arithmetic), a changed trace part the
/// shared stark, a changed encoding the decode.
fn forged_bundles(bytes: &[u8], l1: impl Fn(&[u8]) -> (i32, String)) -> (usize, usize) {
    use nado_stwo_settle::blake::{folded_wire::{MAX_BYTES, decode, encode}, record::MergedFolded, vm_air::VmPublic};
    use stwo::core::fields::m31::BaseField;
    use stwo::core::fields::qm31::SecureField;
    let one = SecureField::from(BaseField::from(1));
    type Forge = Box<dyn Fn(&mut VmPublic, &mut MergedFolded)>;
    let cases: Vec<(&str, Forge)> = vec![
        ("a claimed sum moved", Box::new(move |p, _| p.sums[0] += one)),
        ("two claimed sums moved, their total kept", Box::new(move |p, _| { p.sums[0] += one; p.sums[1] -= one })),
        ("a claimed sum missing", Box::new(|p, _| { p.sums.pop(); })),
        ("a table multiplicity changed", Box::new(|p, _| p.tab_mult[0] = p.tab_mult[0].wrapping_add(1))),
        ("a table multiplicity missing", Box::new(|p, _| { p.tab_mult.pop(); })),
        ("another interaction nonce", Box::new(|p, _| p.interaction_nonce ^= 1)),
        ("another composition nonce", Box::new(|p, _| p.tail.composition ^= 1)),
        ("another OODS nonce", Box::new(|p, _| p.tail.oods ^= 1)),
        ("another query nonce", Box::new(|p, _| p.proof_of_work ^= 1)),
        ("a sampled value changed", Box::new(move |p, _| p.sampled[0] += one)),
        ("a sampled value of the composition changed", Box::new(move |p, _| *p.sampled.last_mut().unwrap() += one)),
        ("a sampled value missing", Box::new(|p, _| { p.sampled.pop(); })),
        ("no sampled values", Box::new(|p, _| p.sampled.clear())),
        ("the last FRI constant changed", Box::new(move |p, _| p.last += one)),
        ("a draw changed", Box::new(|_, b| b.draws[0][0] ^= 1)),
        ("the last draw changed", Box::new(|_, b| b.draws.last_mut().unwrap()[0] ^= 1)),
        ("a draw turned into a rejected one", Box::new(|_, b| b.draws[0][0] = u32::MAX)),
        ("a draw missing", Box::new(|_, b| { b.draws.pop(); })),
        ("a draw too many", Box::new(|_, b| b.draws.push([0; 8]))),
        ("no draws", Box::new(|_, b| b.draws.clear())),
        ("another final digest", Box::new(|_, b| b.fin[0] ^= 1)),
        ("a FRI layer's opened value changed", Box::new(move |_, b| b.opened[0][0][0] += one)),
        ("a FRI layer's opened value missing", Box::new(|_, b| { b.opened[0][0].pop(); })),
        ("a FRI layer missing", Box::new(|_, b| { b.opened[0].pop(); })),
        ("a query's opened values missing", Box::new(|_, b| { b.opened.pop(); })),
        ("two queries' opened values swapped", Box::new(|_, b| b.opened.swap(0, 1))),
        ("no opened values", Box::new(|_, b| b.opened.clear())),
        ("a claimed sum of the shared stark moved", Box::new(move |_, b| b.merged_proof.bridge_sum += one)),
    ];
    let mut encodings = vec![
        ("a trailing byte", [bytes, &[0]].concat()),
        ("one byte short", bytes[..bytes.len() - 1].to_vec()),
        ("an empty bundle", vec![]),
        ("over the size cap", vec![0; MAX_BYTES + 1]),
    ];
    // P is a second encoding of 0 in M31
    let mut b = bytes.to_vec();
    let (p, _) = decode(bytes).expect("the honest bundle decodes");
    let raw = p.last.to_m31_array().iter().flat_map(|m| m.0.to_le_bytes()).collect::<Vec<u8>>();
    let at = b.windows(raw.len()).position(|w| w == raw).expect("the last constant is in the bytes");
    b[at..at + 4].copy_from_slice(&((1u32 << 31) - 1).to_le_bytes());
    encodings.push(("a non-canonical M31 in the last FRI constant", b));
    let (mut refused, mut tried) = (0, 0);
    for (name, change) in cases {
        let (mut p, mut b) = decode(bytes).expect("the honest bundle decodes");
        change(&mut p, &mut b);
        encodings.push((name, encode(&p, &b)));
    }
    for (name, b) in encodings {
        let (rc, why) = l1(&b);
        println!("FORGED {name}: rc {rc} {}", why.chars().take(90).collect::<String>());
        tried += 1;
        // INVARIANT: a refusal, never a caller error (rc 2): the statement is the honest one
        refused += (rc == nado_stwo_settle::ffi::RC_REFUSED) as usize;
    }
    (refused, tried)
}

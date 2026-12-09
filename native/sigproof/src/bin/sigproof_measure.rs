//! Measure one SLH-DSA-SHA2-128f signature proof: trace size, prove and verify time, proof size, peak memory.
//! Usage: sigproof_measure [log_blowup n_queries pow_bits]   (default 1 80 20: 100 conjectured bits)
//! Peak memory is the process's VmHWM from /proc/self/status (Linux).

use nado_sigproof::layout::Layout;
use nado_sigproof::*;
use std::time::Instant;

fn vm_hwm_mb() -> f64 {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| s.lines().find(|l| l.starts_with("VmHWM:")).map(|l| l.split_whitespace().nth(1).unwrap_or("0").parse::<f64>().unwrap_or(0.0)))
        .unwrap_or(0.0)
        / 1024.0
}

fn main() {
    let a: Vec<u32> = std::env::args().skip(1).map(|x| x.parse().expect("numbers")).collect();
    let (lb, q, pow) = if a.len() == 3 { (a[0], a[1] as usize, a[2]) } else { (1, 80, 20) };
    let cfg = config(lb, q, pow);
    let lay = Layout::slh(1);
    println!("layout: {} compressions, {} rows (2^{}), digits rows {}", lay.comps.len(), lay.n_rows(), lay.log_rows(), lay.digits.len());
    println!("config: log_blowup {lb}, {q} queries, {pow} pow bits ({} conjectured bits)", cfg.security_bits());
    let t = Instant::now();
    let root = prover::preprocessed_root(&lay, cfg);
    println!("preprocessed root: {:.1} s (pinned once per layout and config)", t.elapsed().as_secs_f64());

    // a deterministic key and signature through the native reference (the slh-dsa crate is a dev-dependency only,
    // so the signature comes from the layout's own test vectors file when present)
    let path = std::env::var("SIGPROOF_VECTOR").expect("SIGPROOF_VECTOR=<file: pk hex, msg hex, sig hex, one per line>");
    let text = std::fs::read_to_string(path).expect("vector file");
    let mut lines = text.lines();
    let hex = |s: &str| (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect::<Vec<u8>>();
    let pk: [u8; PK_BYTES] = hex(lines.next().unwrap()).try_into().unwrap();
    let msg = hex(lines.next().unwrap());
    let sig = hex(lines.next().unwrap());
    let base = vm_hwm_mb();
    let t = Instant::now();
    let (r, proof, tm) = prover::prove_signature(&lay, &pk, &msg, &sig, cfg).expect("the signature verifies");
    let total = t.elapsed().as_secs_f64();
    let peak = vm_hwm_mb();
    let size = proof.size_bytes();
    let t = Instant::now();
    verify_signature(&lay, &pk, &msg, &r, proof, cfg, root).expect("verifies");
    let vt = t.elapsed().as_secs_f64();
    println!(
        "proved: {:.1} s total (witness {:.2} s, trace {:.1} s, commit+prove {:.1} s); peak RSS {:.0} MB (before proving {:.0} MB)",
        total, tm.witness_s, tm.trace_s, tm.prove_s, peak, base
    );
    println!("proof: {size} bytes (+16 bytes of R) against {SIG_BYTES} bytes of signature");
    println!("verified: {:.3} s", vt);
}

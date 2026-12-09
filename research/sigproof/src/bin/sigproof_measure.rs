//! Measure one SLH-DSA-SHA2-128f signature proof: trace size, prove and verify time, proof size, peak memory.
//! Usage: sigproof_measure [n_signatures [log_blowup n_queries pow_bits]]   (default 1, then 1 80 20: 100 conjectured bits)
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
    let n = a.first().copied().unwrap_or(1) as usize;
    let (lb, q, pow) = if a.len() == 4 { (a[1], a[2] as usize, a[3]) } else { (1, 80, 20) };
    let cfg = config(lb, q, pow);
    let lay = Layout::slh(n);
    println!("layout: {} compressions, {} rows (2^{}), digits rows {}", lay.comps.len(), lay.n_rows(), lay.log_rows(), lay.digits.len());
    println!("config: log_blowup {lb}, {q} queries, {pow} pow bits ({} conjectured bits)", cfg.security_bits());
    let t = Instant::now();
    let root = prover::preprocessed_root(&lay, cfg);
    println!("preprocessed root: {:.1} s (pinned once per layout and config)", t.elapsed().as_secs_f64());

    // deterministic keys and signatures (slh_keygen_internal / slh_sign_internal, the convention of native/pqsig id 5)
    use slh_dsa::signature::Keypair as _;
    let mut items = vec![];
    for j in 0..n as u8 {
        let seeds: Vec<u8> = (0..48u8).map(|i| i.wrapping_mul(29).wrapping_add(7 + j)).collect();
        let sk = slh_dsa::SigningKey::<slh_dsa::Sha2_128f>::slh_keygen_internal(&seeds[..16], &seeds[16..32], &seeds[32..]);
        let pk: [u8; PK_BYTES] = sk.verifying_key().to_vec().try_into().unwrap();
        let msg: Vec<u8> = (0..32u8).map(|i| i ^ 0xa5 ^ j).collect();
        let sig = sk.slh_sign_internal(&msg, Some(&[3u8 + j; 16])).to_vec();
        items.push((pk, msg, sig));
    }
    let refs: Vec<(&[u8; PK_BYTES], &[u8], &[u8])> = items.iter().map(|(p, m, s)| (p, &m[..], &s[..])).collect();
    let base = vm_hwm_mb();
    let t = Instant::now();
    let (rs, proof, tm) = prover::prove_signatures(&lay, &refs, cfg).expect("the signatures verify");
    let total = t.elapsed().as_secs_f64();
    let peak = vm_hwm_mb();
    let size = proof.size_bytes();
    let t = Instant::now();
    let vitems: Vec<(&[u8; PK_BYTES], &[u8], [u8; N])> = items.iter().zip(&rs).map(|((p, m, _), r)| (p, &m[..], *r)).collect();
    verify_signatures(&lay, &vitems, proof, cfg, root).expect("verifies");
    let vt = t.elapsed().as_secs_f64();
    println!(
        "proved: {:.1} s total (witness {:.2} s, trace {:.1} s, commit+prove {:.1} s); peak RSS {:.0} MB (before proving {:.0} MB)",
        total, tm.witness_s, tm.trace_s, tm.prove_s, peak, base
    );
    println!("proof: {size} bytes (+16 bytes of R each) against {} bytes of signatures", n * SIG_BYTES);
    println!("verified: {:.3} s", vt);
}

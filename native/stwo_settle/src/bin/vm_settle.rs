//! The settlement VM proof as files (G4; execnode/settle_b2.py calls this):
//!   vm_settle prove  STATEMENT PROOF_OUT    prove the statement (vm::parse_statement's text), write the proof bytes
//!   vm_settle verify STATEMENT PROOF        verify; prints `OK` or `REFUSED <reason>`, exit 0 either way
//!   vm_settle fold   STATEMENT BUNDLE_OUT   prove and fold (#247); writes the folded bundle, prints `FOLDED blake_log=<n> ...`
//! Any other outcome (a missing file, a statement that does not parse) prints `ERROR <reason>` and exits 2, so a
//! caller can tell a refusal from a broken invocation.
use std::time::Instant;

use nado_stwo_settle::blake::vm_air::{Tamper, fold_vm, node_config, prove_vm, verify_vm};
use nado_stwo_settle::{vm, wire};

fn fail(msg: String) -> ! {
    println!("ERROR {msg}");
    std::process::exit(2)
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() != 4 || !(a[1] == "prove" || a[1] == "verify" || a[1] == "fold") {
        fail("usage: vm_settle prove|verify|fold STATEMENT PROOF".into());
    }
    let text = std::fs::read_to_string(&a[2]).unwrap_or_else(|e| fail(format!("statement: {e}")));
    let st = vm::parse_statement(&text).unwrap_or_else(|e| fail(format!("statement: {e}")));
    let cfg = node_config();
    if a[1] == "fold" {
        // #247: prove, then fold into one shared stark (vm_air::fold_vm); writes the folded_wire bytes and prints the
        // blake_log the bundle carries beside them (the one size L1 takes from the prover, range-checked there)
        let t = Instant::now();
        let proof = prove_vm(&st, cfg, Tamper::None).unwrap_or_else(|e| fail(format!("prover refused: {e}")));
        let (blog, bytes) = fold_vm(&st, proof, cfg).unwrap_or_else(|e| fail(format!("fold: {e}")));
        std::fs::write(&a[3], &bytes).unwrap_or_else(|e| fail(format!("write: {e}")));
        println!("FOLDED blake_log={blog} bytes={} prove_ms={:.0}", bytes.len(), t.elapsed().as_secs_f64() * 1e3);
        return;
    }
    if a[1] == "prove" {
        let t = Instant::now();
        let proof = prove_vm(&st, cfg, Tamper::None).unwrap_or_else(|e| fail(format!("prover refused: {e}")));
        let bytes = wire::encode(&proof);
        std::fs::write(&a[3], &bytes).unwrap_or_else(|e| fail(format!("write: {e}")));
        println!("PROVED bytes={} prove_ms={:.0}", bytes.len(), t.elapsed().as_secs_f64() * 1e3);
        return;
    }
    let bytes = std::fs::read(&a[3]).unwrap_or_else(|e| fail(format!("proof: {e}")));
    let proof = match wire::decode(&bytes) {
        Ok(p) => p,
        Err(e) => {
            println!("REFUSED decode {e:?}");
            return;
        }
    };
    match verify_vm(&st, proof, cfg) {
        Ok(()) => println!("OK"),
        Err(e) => println!("REFUSED {e:?}"),
    }
}

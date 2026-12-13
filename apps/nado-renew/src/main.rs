//! `nado-renew` — keep a NADO identity present, headless (doc/renewal.md). The same core as the tray app (apps/nado-tray),
//! for a server, a systemd unit, a Raspberry Pi, anything without a desktop:
//!
//!   nado-renew <address>          renew it whenever due, forever (prints one line per change)
//!   nado-renew --once [address]   one look (and one renewal if due), then exit — for cron or a check
//!   nado-renew --offer [address]  print the wallet link that installs this renewer's key (the one-time Allow)
//!
//! The address is remembered after the first run. This program's own key lives in its config directory
//! (~/.config/nado-renew/renew-key on Linux) and can renew that identity's bound device and nothing else.
use nado_renew::*;
use std::{thread, time::Duration};

fn describe(v: &Option<View>) -> String {
    let Some(v) = v else { return "the network is out of reach — retrying".into() };
    let t = v.secs.map(|s| format!("{}d {}h", s / 86400, (s % 86400) / 3600)).unwrap_or_else(|| "lapsed".into());
    let mut s = match v.kind {
        Kind::Auto => format!("renews by itself · {t} left{}", v.next.map(|n| format!(" · next renewal in {}d {}h", n / 86400, (n % 86400) / 3600)).unwrap_or_default()),
        Kind::NotAllowed => "waiting for the wallet to allow this renewer — run with --offer and open the link".into(),
        Kind::AllowPending(b) => format!("allowed — the change takes effect at block {b} ({t} left)"),
        Kind::Hello => format!("a Windows Hello binding ({t} left): enrol the chip once with the TPM helper and it renews by itself"),
        Kind::Phone => format!("a phone's identity ({t} left): it renews on the phone"),
        Kind::Other => format!("{t} left"),
    };
    if v.renewed { s.push_str(" · renewed"); }
    if let Some(r) = &v.refused { s.push_str(&format!(" · the relay refused the renewal, retrying in 5 min: {r}")); }
    s
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let flag = args.iter().find(|a| a.starts_with("--")).cloned();
    let addr = args.iter().find(|a| valid(a)).cloned().or_else(load_addr);
    let Some(addr) = addr else {
        eprintln!("usage: nado-renew <address> | --once [address] | --offer [address]   (doc/renewal.md)");
        std::process::exit(2);
    };
    save_addr(&addr);
    let keys = renew_keys().unwrap_or_else(|e| { eprintln!("cannot keep this renewer's key: {e}"); std::process::exit(1) });
    let mut r = Renewer::new(keys);
    match flag.as_deref() {
        Some("--offer") => {
            let cid = get("/status").and_then(|s| s["chain_id"].as_str().map(String::from));
            match cid.map(|c| offer_url(&addr, &c, &r.keys)) {
                Some(Ok(u)) => println!("{u}"),
                _ => { eprintln!("the network is out of reach"); std::process::exit(1) }
            }
        }
        Some("--once") => println!("{}", describe(&r.tick(&addr))),
        Some(f) => { eprintln!("unknown option {f}"); std::process::exit(2) }
        None => {
            let mut last = String::new();
            loop {
                let line = describe(&r.tick(&addr));
                if line != last { println!("{line}"); last = line; }
                thread::sleep(Duration::from_secs(60));
            }
        }
    }
}

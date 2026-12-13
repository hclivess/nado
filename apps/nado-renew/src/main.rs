//! `nado-renew` — the headless renewer, for building and testing the core on its own (doc/renewal.md). The one app users
//! download is the tray binary (apps/nado-tray), which serves this same command line: `nado-tray --headless <address>`.
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    std::process::exit(nado_renew::cli(&args));
}

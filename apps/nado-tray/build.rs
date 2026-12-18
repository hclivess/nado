// The Windows binary carries NADO's drop as its icon — the same drawing and resource as the headless renewer.
include!("../nado-renew/res/drop.rs");
include!("../nado-renew/res/win_icon.rs");
fn main() {
    // IMPORTS FROM SYSTEM32 ONLY (2026-12-19 review of 2.3.21): the exe runs from its download folder and a copy of it runs
    // as administrator, so a crypt32/secur32/bcryptprimitives.dll planted there would load before main. 0x800 =
    // LOAD_LIBRARY_SEARCH_SYSTEM32 for the static imports; elevate::child_main pins later loads. INVARIANT: both exes.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") { println!("cargo:rustc-link-arg-bins=/DEPENDENTLOADFLAG:0x800"); }
    println!("cargo:rerun-if-changed=../nado-renew/res/drop.rs");
    println!("cargo:rerun-if-changed=../nado-renew/res/win_icon.rs");
    link_icon();
}

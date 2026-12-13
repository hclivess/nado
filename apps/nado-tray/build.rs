// The Windows binary carries NADO's drop as its icon — the same resource as the headless renewer (one drawing).
include!("../nado-renew/res/win_icon.rs");
fn main() {
    println!("cargo:rerun-if-changed=../nado-renew/res/win_icon.rs");
    link_icon();
}

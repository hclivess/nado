// The Windows binary carries NADO's drop as its icon — the same drawing and resource as the headless renewer.
include!("../nado-renew/res/drop.rs");
include!("../nado-renew/res/win_icon.rs");
fn main() {
    println!("cargo:rerun-if-changed=../nado-renew/res/drop.rs");
    println!("cargo:rerun-if-changed=../nado-renew/res/win_icon.rs");
    link_icon();
}

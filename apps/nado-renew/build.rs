// The Windows binaries carry NADO's drop as their icon (res/drop.rs draws it, res/win_icon.rs makes the resource).
include!("res/drop.rs");
include!("res/win_icon.rs");
fn main() {
    println!("cargo:rerun-if-changed=res/drop.rs");
    println!("cargo:rerun-if-changed=res/win_icon.rs");
    link_icon();
}

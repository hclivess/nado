// The Windows binaries carry NADO's drop as their icon (res/win_icon.rs).
include!("res/win_icon.rs");
fn main() {
    println!("cargo:rerun-if-changed=res/win_icon.rs");
    link_icon();
}

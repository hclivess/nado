// The Windows icon resource, written by hand so no resource compiler is needed on the build host (rc.exe / windres are
// not installed; lld-link, which cargo-xwin links with, takes a compiled .res directly). Included by the build.rs of every
// Windows binary (apps/nado-renew, apps/nado-tray) — the operator, 2026-12-13: "why no icons on those execs".
//
// The picture (res/drop.rs) is NADO's drop (as in the tray, the wallet's guide and the Android launcher): a teal drop with two eyes,
// drawn here at every size Explorer asks for, antialiased by 4x4 supersampling, 32-bit BGRA with alpha.

fn res_entry(out: &mut Vec<u8>, typ: u16, name: u16, flags: u16, data: &[u8]) {
    for v in [data.len() as u32, 32u32] { out.extend_from_slice(&v.to_le_bytes()); }
    for v in [0xFFFFu16, typ, 0xFFFF, name] { out.extend_from_slice(&v.to_le_bytes()); }
    out.extend_from_slice(&0u32.to_le_bytes());                // DataVersion
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&0x0409u16.to_le_bytes());           // LanguageId
    out.extend_from_slice(&0u32.to_le_bytes());                // Version
    out.extend_from_slice(&0u32.to_le_bytes());                // Characteristics
    out.extend_from_slice(data);
    while out.len() % 4 != 0 { out.push(0); }
}

/// The whole .res: the empty leading entry, one RT_ICON per size, and the RT_GROUP_ICON (id 1, so Explorer uses it).
pub fn icon_res() -> Vec<u8> {
    const SIZES: [u32; 7] = [16, 24, 32, 48, 64, 128, 256];
    let mut out = Vec::new();
    res_entry(&mut out, 0, 0, 0, &[]);
    let mut group = Vec::new();
    for v in [0u16, 1, SIZES.len() as u16] { group.extend_from_slice(&v.to_le_bytes()); }
    for (k, &n) in SIZES.iter().enumerate() {
        let img = dib(n);
        res_entry(&mut out, 3, (k + 1) as u16, 0x1010, &img);   // RT_ICON, MOVEABLE | DISCARDABLE
        let b = if n >= 256 { 0u8 } else { n as u8 };
        group.extend_from_slice(&[b, b, 0, 0]);
        group.extend_from_slice(&1u16.to_le_bytes());
        group.extend_from_slice(&32u16.to_le_bytes());
        group.extend_from_slice(&(img.len() as u32).to_le_bytes());
        group.extend_from_slice(&((k + 1) as u16).to_le_bytes());
    }
    res_entry(&mut out, 14, 1, 0x1030, &group);                 // RT_GROUP_ICON
    out
}

/// Called from build.rs: on a Windows target, write the .res and link it into every binary of the crate.
pub fn link_icon() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") { return; }
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("nado-icon.res");
    std::fs::write(&out, icon_res()).expect("write icon .res");
    println!("cargo:rustc-link-arg-bins={}", out.display());
}

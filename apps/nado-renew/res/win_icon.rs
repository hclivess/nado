// The Windows icon resource, written by hand so no resource compiler is needed on the build host (rc.exe / windres are
// not installed; lld-link, which cargo-xwin links with, takes a compiled .res directly). Included by the build.rs of every
// Windows binary (apps/nado-renew, apps/nado-tray) — the operator, 2026-12-13: "why no icons on those execs".
//
// The picture is NADO's drop (as in the tray, the wallet's guide and the Android launcher): a teal drop with two eyes,
// drawn here at every size Explorer asks for, antialiased by 4x4 supersampling, 32-bit BGRA with alpha.

fn drop_rgba(n: u32) -> Vec<u8> {
    let mut px = vec![0u8; (n * n * 4) as usize];
    let s = n as f32 / 32.0;                                  // drawn on a 32-unit canvas, scaled
    let (cx, cy, r) = (16.0f32, 19.5f32, 10.5f32);
    let inside = |x: f32, y: f32| -> bool {
        let d = ((x - cx).powi(2) + (y - cy).powi(2)).sqrt();
        // a drop: the circle, and the cone from the tip (16, 2) whose sides are TANGENT to it — tip-to-centre 17.5,
        // radius 10.5, so the sides run at 0.75 (= r / sqrt(17.5² - r²)) and meet the circle at y = 13.2; no kink
        d <= r || (y > 2.0 && y <= 13.2 && (x - cx).abs() <= (y - 2.0) * 0.75)
    };
    let eye = |x: f32, y: f32| ((x - 12.0).powi(2) + (y - 20.0).powi(2) < 4.0) || ((x - 20.0).powi(2) + (y - 20.0).powi(2) < 4.0);
    for py in 0..n { for pxl in 0..n {
        let (mut cov, mut eyes) = (0u32, 0u32);
        for sy in 0..4 { for sx in 0..4 {
            let x = (pxl as f32 + (sx as f32 + 0.5) / 4.0) / s;
            let y = (py as f32 + (sy as f32 + 0.5) / 4.0) / s;
            if inside(x, y) { cov += 1; if eye(x, y) { eyes += 1; } }
        }}
        if cov == 0 { continue; }
        let t = eyes as f32 / cov as f32;                     // the eyes' share of the covered part
        let mix = |a: u8, b: u8| (a as f32 * (1.0 - t) + b as f32 * t).round() as u8;
        let i = ((py * n + pxl) * 4) as usize;
        px[i..i + 4].copy_from_slice(&[mix(0x00, 0x0b), mix(0xc9, 0x2a), mix(0xa7, 0x26), (cov * 255 / 16) as u8]);   // RGBA
    }}
    px
}

/// One RT_ICON image: BITMAPINFOHEADER (height doubled for the mask), BGRA rows bottom-up, an all-zero AND mask.
fn dib(n: u32) -> Vec<u8> {
    let rgba = drop_rgba(n);
    let mask_row = ((n + 31) / 32 * 4) as usize;
    let mut out = Vec::new();
    for v in [40u32, n, n * 2] { out.extend_from_slice(&v.to_le_bytes()); }
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    for _ in 0..6 { out.extend_from_slice(&0u32.to_le_bytes()); }
    for y in (0..n).rev() { for x in 0..n {
        let i = ((y * n + x) * 4) as usize;
        out.extend_from_slice(&[rgba[i + 2], rgba[i + 1], rgba[i], rgba[i + 3]]);
    }}
    out.extend(std::iter::repeat(0u8).take(mask_row * n as usize));
    out
}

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

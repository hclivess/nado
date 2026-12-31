// NADO's drop, drawn — ONE drawing for every place it appears outside the browser: the Windows binaries' icon resource
// (res/win_icon.rs, via each build.rs), the tray icon, and the icon Windows shows on the tray's notifications
// (apps/nado-tray). A teal drop with two eyes on a 32-unit canvas, scaled, antialiased by 4x4 supersampling.

/// The site's accent (static/theme.css --accent). INVARIANT: site, Android app and tray wear ONE teal and ONE drop;
/// tests/test_every_app_wears_the_sites_drop_and_teal.py compares them.
#[allow(dead_code)]
pub const DROP_TEAL: [u8; 3] = [0x00, 0xad, 0x93];
/// The same drop at rest: the site's quiet text colour (--txt-dim).
#[allow(dead_code)]
pub const DROP_QUIET: [u8; 3] = [0x9b, 0xaf, 0xa6];

#[allow(dead_code)]
pub fn drop_rgba(n: u32) -> Vec<u8> {
    let mut px = vec![0u8; (n * n * 4) as usize];
    let s = n as f32 / 32.0;                                  // drawn on a 32-unit canvas, scaled
    let (cx, cy, r) = (16.0f32, 19.5f32, 10.5f32);
    // THE SITE'S DROP: the same outline as the Android app's ic_drop.xml — a curve from the tip (16, 2) to the circle's
    // widest point (5.5, 19.5) with control points (16, 2) and (5.5, 14), mirrored, and the circle below it.
    let half_width = |y: f32| -> f32 {
        let (mut lo, mut hi) = (0.0f32, 1.0f32);
        for _ in 0..18 {
            let t = (lo + hi) / 2.0;
            let u = 1.0 - t;
            let at = 2.0 * u * u * u + 6.0 * u * u * t + 42.0 * u * t * t + 19.5 * t * t * t;
            if at < y { lo = t } else { hi = t }
        }
        let u = 1.0 - lo;
        10.5 * (1.0 - u * u * u - 3.0 * u * u * lo)
    };
    let inside = |x: f32, y: f32| -> bool {
        if y >= cy { (x - cx).powi(2) + (y - cy).powi(2) <= r * r } else { y > 2.0 && (x - cx).abs() <= half_width(y) }
    };
    let eye = |x: f32, y: f32| ((x - 12.0).powi(2) + (y - 18.0).powi(2) < 4.0) || ((x - 20.0).powi(2) + (y - 18.0).powi(2) < 4.0);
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
        px[i..i + 4].copy_from_slice(&[mix(DROP_TEAL[0], 0x0b), mix(DROP_TEAL[1], 0x2a), mix(DROP_TEAL[2], 0x26), (cov * 255 / 16) as u8]);   // RGBA
    }}
    px
}

/// One RT_ICON image: BITMAPINFOHEADER (height doubled for the mask), BGRA rows bottom-up, an all-zero AND mask.
#[allow(dead_code)]
pub fn dib(n: u32) -> Vec<u8> {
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

/// The drop as a PNG file, for Windows to show beside the tray's notifications. The pixels are stored uncompressed in one
/// block (at most 65,535 bytes, so n <= 127), which needs no image library.
#[allow(dead_code)]
pub fn png_file(n: u32) -> Vec<u8> {
    let rgba = drop_rgba(n);
    let mut raw = Vec::new();
    for row in rgba.chunks((n * 4) as usize) { raw.push(0u8); raw.extend_from_slice(row); }
    let len = u16::try_from(raw.len()).expect("one stored block");
    let (mut a, mut b) = (1u32, 0u32);
    for &x in &raw { a = (a + x as u32) % 65521; b = (b + a) % 65521; }
    let mut z = vec![0x78u8, 0x01, 0x01];
    z.extend_from_slice(&len.to_le_bytes());
    z.extend_from_slice(&(!len).to_le_bytes());
    z.extend_from_slice(&raw);
    z.extend_from_slice(&(b << 16 | a).to_be_bytes());
    let mut head = Vec::new();
    for v in [n, n] { head.extend_from_slice(&v.to_be_bytes()); }
    head.extend_from_slice(&[8, 6, 0, 0, 0]);
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    for (kind, body) in [(b"IHDR", &head), (b"IDAT", &z), (b"IEND", &Vec::new())] {
        let mut part = kind.to_vec();
        part.extend_from_slice(body);
        let mut crc = !0u32;
        for &x in &part { crc ^= x as u32; for _ in 0..8 { crc = if crc & 1 == 1 { crc >> 1 ^ 0xEDB8_8320 } else { crc >> 1 }; } }
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        out.extend_from_slice(&part);
        out.extend_from_slice(&(!crc).to_be_bytes());
    }
    out
}

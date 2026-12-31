//! NADO in the tray (#228 — the operator: "Android app and windows app, linux app for automatic renewals"; "it was
//! supposed to be its only function - motherfucking renewals"). It RENEWS your presence lease by itself, with nobody at
//! the computer and the wallet closed. All of the renewing is apps/nado-renew (doc/renewal.md) — the same core the
//! headless `nado-renew` command runs, sharing its key and settings, so one computer is one renewer whichever face runs.
//! This file is only the face: a drop in the tray, its status, and notifications.
//!
//! THE FACE IS ONE STATUS, NOT A REMINDER APP (operator, after the first trial, 2026-12-13: "remove the previous open
//! wallet functionality completely, it is now confusing … green icon only on auto renewal going"). The menu says what it
//! is doing and when it next renews; the only link to the wallet is the one-time Allow, shown only until it is allowed.
//! The address comes from the clipboard by itself (the wallet's download link copies it) — no "use the address I copied".
//!
//! ONE APP (operator 2026-12-13: "we should not have two apps … move the attestation part to the tray app"): this
//! binary also PROVES THE PC'S TPM CHIP — the old standalone helper's enrolment (nado_renew::attest::enrol), run on its own
//! thread — and runs HEADLESS on a server (`--headless <address>`, `--once`, `--offer`; by itself on Linux with no display).
//!
//! THE OWNER'S CONTROLS, AS ON THE PHONE (operator 2026-12-15: "add manual renewal, pick renewal frequency, have
//! retries" — then, finding only the phone had them: "ACROSS THE BOARD", "INCLUDE VERSION DISPLAY"): "Renew now", the
//! renewal rhythm (Early / Standard / Late, nado_renew::gap), retries with backoff that say when they try again and the
//! node's last answer, an alert when tries keep failing, and the version and build in the menu (`--version` on a server).
//!
//! IT NEVER TOUCHES YOUR WALLET'S KEY (CLAUDE.md rule 8): the renewer makes a key of its own, the wallet installs it once
//! as the account's renew-only key, and that key can renew this identity's bound device and nothing else.
#![cfg_attr(windows, windows_subsystem = "windows")]
use std::{fs, sync::mpsc, thread, time::{Duration, Instant}};
use nado_renew::{self as nr, Kind, View};
use nado_renew::attest::enrol::Step;
use serde_json::Value;
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tray_icon::{menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu}, Icon, TrayIconBuilder};

include!("../../nado-renew/res/drop.rs");

const POLL: Duration = Duration::from_secs(60);
const POLL_WAITING: Duration = Duration::from_secs(10);   // until allowed: the status changes within seconds of Allow
const WARN_SECS: i64 = 12 * 3600;                         // remind half a day ahead — only where it cannot renew by itself
const APP_ID: &str = "NadoChain.Renewer";                 // the notifications' identity on Windows (register_app_id)
const FAILING: u32 = 3;                                   // tries in a row before the owner is told (the phone's "failing")
/// What the menu and `--version` show: the app's version and the commit it was built from.
fn version() -> String { format!("{} · {}", env!("CARGO_PKG_VERSION"), nr::attest::enrol::BUILD) }

// ---- words, in the system's language (17, as the wallet) -----------------------------------------------------------
static I18N: &str = include_str!("../i18n.json");
struct Words(Value, Value);
impl Words {
    fn load() -> Self {
        let all: Value = serde_json::from_str(I18N).unwrap_or_default();
        let loc = sys_locale::get_locale().unwrap_or_default().to_lowercase();
        let lang = loc.split(|c| c == '-' || c == '_').next().unwrap_or("en").to_string();
        let pick = all.get(&lang).cloned().unwrap_or_else(|| all["en"].clone());
        Words(pick, all["en"].clone())
    }
    fn t(&self, k: &str, args: &[(&str, String)]) -> String {
        let mut s = self.0.get(k).or_else(|| self.1.get(k)).and_then(|v| v.as_str()).unwrap_or(k).to_string();
        for (n, v) in args { s = s.replace(&format!("{{{n}}}"), v); }
        s
    }
}
fn human(secs: i64, w: &Words) -> String {
    let (d, h, m) = (secs / 86400, (secs % 86400) / 3600, (secs % 3600) / 60);
    if d > 0 { w.t("dh", &[("d", d.to_string()), ("h", h.to_string())]) }
    else if h > 0 { w.t("hm", &[("h", h.to_string()), ("m", m.to_string())]) }
    else { w.t("m", &[("m", m.max(1).to_string())]) }
}
/// The status line, and the line under it (when it next renews), for what the chain says.
fn lines(v: &Option<View>, has_addr: bool, w: &Words) -> (String, Option<String>) {
    let Some(v) = v else { return (if has_addr { w.t("offline", &[]) } else { w.t("noAddr", &[]) }, None) };
    let next = match (v.retry_in, &v.refused) {
        (Some(r), Some(e)) if v.fails > 0 => Some(w.t("retryIn", &[("t", human(r.max(60), w)), ("e", e.chars().take(80).collect())])),
        _ => v.next.map(|n| if n > 0 { w.t("next", &[("t", human(n, w))]) } else { w.t("autoNow", &[]) }),
    };
    match (&v.kind, v.secs) {
        (Kind::Auto, Some(s)) => (w.t("auto", &[("t", human(s, w))]), next),
        (Kind::Auto, None) => (w.t("autoNow", &[]), None),
        (Kind::NotAllowed, _) => (w.t("allowLine", &[]), None),
        (Kind::AllowPending(b), _) => (w.t("allowPending", &[("b", b.to_string())]), None),
        (Kind::Hello, _) => (w.t("helloLine", &[]), None),
        (Kind::Phone, _) => (w.t("phoneLine", &[]), None),
        (Kind::Unbound, _) => (w.t("unboundLine", &[]), None),
        (Kind::Other, Some(s)) => (w.t("left", &[("t", human(s, w))]), None),
        (Kind::Other, None) => (w.t("paused", &[]), None),
    }
}

/// THE LAST RENEWAL, IN THE MENU (operator 2026-12-19: "renewal history and log … for tray maybe just the last one"): what
/// happened, how long ago, and the node's reason when it was not taken. Every event is also a line in the log
/// (Renewer::keep_history). None before the first event.
fn last_line(v: &Option<View>, now: u64, w: &Words) -> Option<String> {
    let e = v.as_ref()?.last.as_ref()?;
    let ago = human((now.saturating_sub(e.at)) as i64, w);
    let r: String = e.reason.clone().unwrap_or_default().chars().take(80).collect();
    Some(match e.what {
        nr::Happened::Landed => w.t("lastLanded", &[("t", ago)]),
        nr::Happened::Sent => w.t("lastSent", &[("t", ago)]),
        nr::Happened::Missed => w.t("lastMissed", &[("t", ago)]),
        nr::Happened::Refused => w.t("lastFailed", &[("t", ago), ("e", r)]),
    })
}

/// The tray icon: NADO's drop (res/drop.rs) — teal ONLY while it renews by itself, grey for anything else.
fn tray_icon(auto: bool) -> Icon {
    let mut px = drop_rgba(32);
    if !auto {
        for p in px.chunks_mut(4) {
            if p[3] == 0 { continue; }
            let eye = p[1] < 0x60;                                   // the eyes stay dark
            if !eye { p[..3].copy_from_slice(&DROP_QUIET); }
        }
    }
    Icon::from_rgba(px, 32, 32).expect("icon")
}

/// WINDOWS NAMES A NOTIFICATION AFTER ITS APP ID. Without one registered, every toast from this program showed up as
/// PowerShell's, with PowerShell's icon (operator's trial, 2026-12-13). Registering an AppUserModelId under HKCU — a
/// display name and an icon file — needs no installer and no admin rights.
/// THE ICON IS A PNG: with the .ico this wrote until 2.3.38 a notification came up named NADO with an empty space where
/// the icon belongs (the operator's Windows, 2026-12-31). INVARIANT: IconUri names a PNG, the form Microsoft documents.
#[cfg(windows)]
fn register_app_id() -> bool {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let icon = nr::dir().join("nado.png");
    if fs::create_dir_all(nr::dir()).is_err() || fs::write(&icon, png_file(96)).is_err() { return false; }
    let _ = fs::remove_file(nr::dir().join("nado.ico"));
    let key = RegKey::predef(HKEY_CURRENT_USER).create_subkey(format!("Software\\Classes\\AppUserModelId\\{APP_ID}"));
    match key {
        Ok((k, _)) => k.set_value("DisplayName", &"NADO").is_ok() && k.set_value("IconUri", &icon.display().to_string()).is_ok(),
        Err(_) => false,
    }
}
#[cfg(not(windows))]
fn register_app_id() -> bool { false }

/// The file the chip helper's report goes to on Windows: %APPDATA%\nado-renew\nado-tray.log.
pub const LOG_NAME: &str = "nado-tray.log";
/// Past this the log starts over (the previous one kept as .old), so a chip that keeps retrying never fills a disk.
const LOG_MAX: u64 = 1 << 20;

/// A WINDOWS TRAY HAS NO CONSOLE, so everything the chip helper says went nowhere (a tester, 2026-12-18: the run cycled
/// between "answering the checks inside the chip" and "again in about 2 min", and neither they nor we could see why —
/// the reason it printed, and the chip's response code, were dropped). Point stdout and stderr at a file in the app's
/// own folder: Rust's standard streams ask Windows for the handle on every write, so every later println! lands there.
/// What it holds: relay replies, block heights, the enrolment id and addresses — public data. INVARIANT: nothing that
/// prints to stdout may print a key or a challenge secret (the helper's own identity file is never echoed).
#[cfg(windows)]
fn log_to_file() {
    use std::os::windows::io::IntoRawHandle;
    #[link(name = "kernel32")]
    extern "system" { fn SetStdHandle(which: u32, handle: *mut core::ffi::c_void) -> i32; }
    const STD_OUTPUT: u32 = -11i32 as u32;
    const STD_ERROR: u32 = -12i32 as u32;
    let path = nr::dir().join(LOG_NAME);
    if fs::metadata(&path).map(|m| m.len() > LOG_MAX).unwrap_or(false) { let _ = fs::rename(&path, path.with_extension("log.old")); }
    let _ = fs::create_dir_all(nr::dir());
    let Ok(f) = fs::OpenOptions::new().create(true).append(true).open(&path) else { return };
    let Ok(f2) = f.try_clone() else { return };
    unsafe {
        SetStdHandle(STD_OUTPUT, f.into_raw_handle() as _);
        SetStdHandle(STD_ERROR, f2.into_raw_handle() as _);
    }
    println!("\n==== NADO {} started, {} ====", version(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0));
    // WHETHER THIS RUN IS ELEVATED decides which TPM commands Windows' TPM Base Services lets through, and a tester
    // could not say which way they had started it (2026-12-18, ActivateCredential refused with 0x80280400). One line
    // per start turns the next report into a measurement instead of a recollection. Public, nothing about the owner.
    #[link(name = "shell32")]
    extern "system" { fn IsUserAnAdmin() -> i32; }
    println!("  windows    running as administrator: {}", if unsafe { IsUserAnAdmin() } != 0 { "yes" } else { "no" });
}

/// The log line for a chip run that ended without a result.
// A CHIP ERROR MAY CARRY A RELAY'S WORDS (2026-12-19 review: one carried a whole 4 MiB reply): the log line and the
// notification take it through printable — no escape sequence, no direction mark, bounded. INVARIANT: both, always.
fn chip_fail_line(e: &str) -> String { format!("  !! the chip run ended: {}", nr::attest::http::printable(e, 2000)) }

/// What the owner is told when a chip run ends without a result: the helper's own reason, and on Windows where the
/// whole report is. INVARIANT: every failed run says its reason (the retry branch used to drop it).
fn chip_cause(e: &str) -> String {
    let e = nr::attest::http::printable(e, 240);
    if cfg!(windows) { format!("{e}\n{}", nr::dir().join(LOG_NAME).display()) } else { e }
}

/// NO MARKUP IN A NOTIFICATION (2026-12-19 review): the freedesktop spec lets a server render <b>, <i>, <a href> and <img>
/// in a body, and a body here can carry a relay's words (renewLater, failInB). Each markup character becomes a look-alike
/// that no server parses, so a relay can never put a link or an image in front of the owner. INVARIANT: every
/// notification goes through notify(), and notify() passes both lines through plain_text().
fn plain_text(s: &str) -> String { s.replace('&', "\u{FF06}").replace('<', "\u{2039}").replace('>', "\u{203A}") }

fn notify(title: &str, body: &str, own_id: bool) {
    let mut n = notify_rust::Notification::new();
    let (title, body) = (plain_text(title), plain_text(body));
    n.summary(&title).body(&body).appname("NADO");
    #[cfg(windows)]
    if own_id { n.app_id(APP_ID); }
    let _ = own_id;
    let _ = n.show();
}

/// THE ALLOW LINK IS TOO LONG FOR WINDOWS TO LAUNCH. It carries the renew key's proof, and an SLH-DSA-128f proof is 17,088
/// bytes = 34,176 hex characters; `open` hands a link to PowerShell in an environment variable and then to explorer.exe on
/// its command line, and Windows caps both at 32,767 characters — so both launchers failed, the error was dropped, and
/// "Let this computer renew for you" did nothing at all (a real owner's Windows PC, 2026-12-16; Linux allows 128 KB, so it
/// worked there). So the link goes into a small page beside the app's key, and THAT short path is what gets opened; the
/// page sends the browser on. Every Allow link goes through open_offer, never straight to the launcher.
fn handoff_page(url: &str) -> std::io::Result<std::path::PathBuf> {
    fs::create_dir_all(nr::dir())?;
    let page = nr::dir().join("allow.html");
    // THE LINK IS ESCAPED FOR THE PAGE IT IS WRITTEN INTO (2026-12-18 app review): its chain id comes from a relay, and
    // serde_json leaves `<` and `/` as they are, so `</script>` in it closed the script and the rest ran as the relay's
    // own, in the page the owner expects to be their wallet. The script gets a JSON literal with < > & as \u escapes;
    // the link gets an attribute with & " < > as entities. INVARIANT: nr::chain_id_ok refuses such a chain id upstream too.
    let js = serde_json::to_string(url).unwrap_or_default().replace('<', "\\u003c").replace('>', "\\u003e").replace('&', "\\u0026");
    let attr = url.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;");
    fs::write(&page, format!("<!doctype html><meta charset=utf-8><title>NADO</title><script>location.replace({js})</script>\n\
        <p style=\"font:16px sans-serif\"><a href=\"{attr}\">NADO wallet</a></p>"))?;
    Ok(page)
}
/// Opens the one-time Allow in the browser. If no browser can be launched, the link goes to the clipboard and the owner is
/// told where it is — never a click that silently does nothing.
// THE PAGE OPENS IN THE BROWSER A LINK WOULD, not the program that owns .html files: on Windows those differ (Edge keeps
// .html while Chrome or Firefox takes https), and the wallet lives in ONE browser's profile — a page opened in the other
// one finds no wallet (2026-12-16, an owner with several browsers and profiles). So, like every app that opens a link,
// it starts the https handler the owner chose (UserChoice), which opens in its most recently used profile.
fn open_in_browser(page: &std::path::Path) -> bool {
    #[cfg(windows)]
    if let Some((exe, args)) = https_handler().and_then(|c| browser_command(&c, &page.to_string_lossy())) {
        use std::os::windows::process::CommandExt;
        if std::process::Command::new(exe).raw_arg(args).spawn().is_ok() { return true; }
    }
    open::that(page).is_ok()
}
#[cfg(windows)]
fn https_handler() -> Option<String> {
    use winreg::{enums::*, RegKey};
    let id: String = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice").ok()?
        .get_value("ProgId").ok()?;
    RegKey::predef(HKEY_CLASSES_ROOT).open_subkey(format!(r"{id}\shell\open\command")).ok()?.get_value("").ok()
}
/// A handler's open command (`"C:\..\chrome.exe" --single-argument %1`) -> (program, its arguments with the page in).
#[cfg_attr(not(windows), allow(dead_code))]
fn browser_command(cmd: &str, page: &str) -> Option<(String, String)> {
    let cmd = cmd.trim();
    let (exe, rest) = match cmd.strip_prefix('"') {
        Some(r) => { let e = r.find('"')?; (&r[..e], &r[e + 1..]) }
        None => cmd.split_at(cmd.find(' ').unwrap_or(cmd.len())),
    };
    if exe.is_empty() { return None; }
    let rest = rest.trim();
    // A BARE %1 IS QUOTED (audit 2026-12-18): a handler registered as `browser.exe %1` split a page path with a space in it
    // (C:\Users\Jan Novak\...) into two arguments, and the browser opened neither. INVARIANT: the page reaches the browser
    // as ONE argument — already quoted ("%1"), after --single-argument (which takes the rest of the line verbatim), or
    // quoted here.
    let page_arg = if page.contains('"') { return None } else { format!("\"{page}\"") };
    let args = if rest.contains("\"%1\"") || rest.contains("--single-argument") { rest.replace("%1", page) }
               else if rest.contains("%1") { rest.replace("%1", &page_arg) }
               else { format!("{rest} {page_arg}").trim().to_string() };
    Some((exe.to_string(), args))
}
fn open_offer(url: &str, w: &Words, own_id: bool) -> bool {
    if handoff_page(url).map(|p| open_in_browser(&p)).unwrap_or(false) { return true; }
    let copied = arboard::Clipboard::new().and_then(|mut c| c.set_text(url.to_string())).is_ok();
    notify(&w.t("allowNoBrowserT", &[]), &w.t(if copied { "allowCopiedB" } else { "allowNoBrowserB" }, &[("a", w.t("allow", &[]))]), own_id);
    copied
}

enum Msg { Tick(Option<View>, Option<String>), Chip(Result<(), String>), ChipStep(Step) }
/// What the menu asks of the renewer's thread.
enum Cmd { Addr(Option<String>), Now, Rhythm(u8) }
#[derive(Clone, PartialEq)]
enum Chip { Idle, Busy, Retry(Instant), Done, Failed }
/// A RUN THAT REACHED THE CHAIN TRIES AGAIN BY ITSELF, quietly, before anyone is told (the operator, answering an owner who
/// quit at "still 0/5": "a better auto retry"). Waits before each new try; the owner hears only when all of them are spent.
/// A run that never read the chip (no TPM, no maker's certificate) fails at once: no wait makes a chip appear.
const CHIP_RETRY: [u64; 3] = [120, 600, 1800];
/// How long the "is {a} your own wallet? tap again" line waits for its second tap (chip_sure_tap).
const CHIP_SURE_SECS: u64 = 120;

/// Does this tap on the chip line START a run (true) or ask first (false)? THE OWNER SAYS IT IS THEIR WALLET (audit
/// 2026-12-18): the address can arrive from the clipboard with no question asked, and anything can write a clipboard, so a
/// single tap on "Prove this PC's chip for <50 hex>" bound this PC's chip to whatever was there. The first tap now turns the
/// line into a question naming the address; only a second tap for the SAME address within CHIP_SURE_SECS starts. A run
/// already confirmed for this address (its retry, a re-tap after a failure) is one tap. INVARIANT: start_chip from a menu
/// tap only where this returns true.
fn chip_sure_tap(a: &str, ok_for: Option<&str>, armed: Option<(&str, Instant)>, now: Instant) -> bool {
    ok_for == Some(a) || matches!(armed, Some((x, t)) if x == a && now.saturating_duration_since(t) < Duration::from_secs(CHIP_SURE_SECS))
}

/// The menu line for where a chip run is (nado_tpm_attest::enrol::Step), in the owner's language.
fn chip_line(s: &Step, w: &Words) -> String {
    match s {
        Step::ChipRead | Step::Publishing => w.t("chipStepPublish", &[]),
        // ~7 s a block (local pacing, not consensus): the block is the fact, the minutes an estimate
        Step::Drawing { at, left } => w.t("chipStepDraw", &[("b", at.to_string()), ("m", ((left * 7 + 59) / 60).max(1).to_string())]),
        Step::Answering { got, want } => w.t("chipStepAnswer", &[("g", got.to_string()), ("n", want.to_string())]),
        Step::Opening => w.t("chipStepOpen", &[]),
        Step::Elevating => w.t("chipStepElevate", &[]),
        Step::Revealing { got, want } => w.t("chipStepReveal", &[("g", got.to_string()), ("n", want.to_string())]),
        Step::Handing => w.t("chipStepHand", &[]),
        Step::Bond { .. } => w.t("chipStepBond", &[("n", nr::attest::enrol::ENROL_BOND_NADO.to_string())]),
    }
}
/// The wallet's own Send, prefilled with the enrolment bond for this run's identity (Step::Bond). It only PREFILLS: the owner
/// reviews and confirms the payment in their wallet, and the app never holds their key (CLAUDE.md rule 8). `to` is the
/// address of the identity this app made for itself, never a relay's word.
fn bond_link(to: &str) -> String {
    format!("{}#pay?to={to}&amount={}", nr::WALLET, nr::attest::enrol::ENROL_BOND_NADO)
}
/// Where proving the chip helps: a Windows Hello binding (it becomes permanent, then renews by itself) or none yet.
fn chip_helps(k: &Option<Kind>) -> bool { matches!(k, Some(Kind::Hello) | Some(Kind::Unbound)) && cfg!(any(windows, target_os = "linux")) }

// A CLIPBOARD ADDRESS IS ONLY A SUGGESTION until the owner taps for it (audit 2026-12-17). Anything can write a clipboard,
// and an address kept the moment it was seen won every later start (load_addr), so one stray copy before the first run
// stayed the address the chip button offered. INVARIANT: clipboard_addr never saves; save_addr runs only on the owner's
// tap of the chip button or Allow, and the chip button names the WHOLE address (a head and tail can be matched by a
// ground one).
/// Has the one-time Allow already opened by itself for `cur`? `marker` is the "offered" file: the address it was opened
/// for, or an older marker ("1") that names none and counts as done for any address.
fn allow_opened_for(marker: Option<&str>, cur: Option<&str>) -> bool {
    match (marker, cur) {
        (Some(o), Some(a)) => !nr::valid(o) || o == a,
        (Some(_), None) => true,
        (None, _) => false,
    }
}

fn clipboard_addr() -> Option<String> {
    let a = arboard::Clipboard::new().ok()?.get_text().ok()?.trim().to_string();
    nr::valid(&a).then_some(a)
}

fn main() {
    // THE ELEVATED CHIP STEP (nado_tpm_attest::elevate) is this same exe started by Windows' prompt. It runs before the
    // words, the TLS agent and the renew key: it reads no config, makes no key, writes no log. INVARIANT: first in main.
    if let Some(code) = nr::attest::elevate::child_main(&std::env::args().collect::<Vec<_>>()) { std::process::exit(code); }
    if std::env::args().nth(1).as_deref() == Some("--version") { println!("NADO {}", version()); return; }   // makes no key
    let w = Words::load();
    // the chip enrolment speaks HTTPS through the renewer's agent; INVARIANT: before anything can start a chip run
    nr::install_tls();
    let keys = match nr::renew_keys() { Ok(k) => k, Err(e) => { eprintln!("nado-tray: cannot keep its key: {e}"); return; } };
    // HEADLESS (a server): the renewer's own command line, in this same binary
    let args: Vec<String> = std::env::args().collect();
    if args.iter().skip(1).any(|a| matches!(a.as_str(), "--headless" | "--once" | "--offer" | "--renew-now" | "--rhythm" | "--reports")) {
        std::process::exit(nr::cli(&args[1..]));
    }
    #[cfg(target_os = "linux")]
    if std::env::var_os("DISPLAY").is_none() && std::env::var_os("WAYLAND_DISPLAY").is_none() && args.get(1).map(|a| a != "--status").unwrap_or(true) {
        let mut a = vec!["--headless".to_string()]; a.extend(args.iter().skip(1).cloned());
        std::process::exit(nr::cli(&a));                      // no desktop: renew headless rather than fail to draw a tray
    }
    // `nado-tray --status [address]`: one look (and a renewal if due), the lines, exit — how the published binary is checked
    if args.get(1).map(|a| a == "--status").unwrap_or(false) {
        let a = args.get(2).cloned().filter(|a| nr::valid(a)).or_else(nr::load_addr);
        let v = a.as_ref().and_then(|a| nr::Renewer::new(keys).tick(a));
        let (l, n) = lines(&v, a.is_some(), &w);
        println!("{l}");
        if let Some(n) = n { println!("{n}"); }
        return;
    }
    #[cfg(windows)]
    log_to_file();
    let own_id = register_app_id();
    let addr = nr::load_addr().or_else(clipboard_addr);           // the wallet's download link copied it
    let event_loop = EventLoopBuilder::<Msg>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let status = MenuItem::new(w.t("loading", &[]), false, None);
    let next = MenuItem::new("", false, None);
    let last_item = MenuItem::new("", false, None);
    let allow = MenuItem::new(w.t("allow", &[]), true, None);
    // shown under Allow: the wallet's Allow card shows the same code for the key in its link (nr::pair_code)
    let pair = MenuItem::new(w.t("pairCode", &[("t", nr::pair_code(&keys.public_key))]), false, None);
    let chip_item = MenuItem::new(w.t("chipBtn", &[]), true, None);
    let confirm = MenuItem::new(w.t("chipConfirm", &[]), true, None);
    let launcher = auto_launch::AutoLaunchBuilder::new().set_app_name("NADO").set_app_path(
        &std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default()).build().ok();
    // STARTS WITH THE COMPUTER BY DEFAULT (CLAUDE.md §9): a renewer that is not running renews nothing. One tick undoes it.
    if let Some(l) = &launcher {
        keep_autostart(l, &nr::dir().join("autostart-set"));
    }
    let autostart = CheckMenuItem::new(w.t("autostart", &[]), launcher.is_some(),
        launcher.as_ref().and_then(|l| l.is_enabled().ok()).unwrap_or(false), None);
    // a failed sign-up or renewal is sent to the home site by itself (nado_renew::report); one tick stops it
    let reports = CheckMenuItem::new(w.t("reports", &[]), true, nr::report::on(), None);
    let quit = MenuItem::new(w.t("quit", &[]), true, None);
    let ver = MenuItem::new(w.t("version", &[("v", version())]), false, None);
    // the owner's controls, shown while it renews by itself: Renew now, and the rhythm (labels carry each one's interval)
    let now = MenuItem::new(w.t("renewNow", &[]), true, None);
    let rhythm0 = nr::load_rhythm();
    let rhythms: Vec<CheckMenuItem> = ["freqEarly", "freqStd", "freqLate"].iter().enumerate()
        .map(|(i, k)| CheckMenuItem::new(w.t(k, &[("t", "…".into())]), true, i as u8 == rhythm0, None)).collect();
    let rhythm_menu = Submenu::new(w.t("freqT", &[]), true);
    for r in &rhythms { let _ = rhythm_menu.append(r); }
    let menu = Menu::new();
    let _ = menu.append_items(&[&status, &PredefinedMenuItem::separator(), &autostart, &reports, &ver, &quit]);
    let (mut has_next, mut has_allow, mut has_chip, mut has_confirm, mut has_ctl, mut has_last) = (false, false, false, false, false, false);
    let mut chip = Chip::Idle;
    // where the current run is (its last Step), whether it reached the chip, and how many quiet retries it has used
    let (mut chip_now, mut chip_read, mut chip_retries): (Option<String>, bool, usize) = (None, false, 0);
    // The identity whose bond Send was opened in the wallet: ONCE per identity, so a run polling for the coins does not
    // open a browser tab every few seconds.
    let mut bond_opened: Option<String> = None;
    let mut chip_told: Option<String> = None;   // the last failure reason already notified (chip_cause)
    let proxy2 = event_loop.create_proxy();
    // PROVING THE CHIP (the old helper's enrolment): on its own thread; the result comes back as a message
    {
        let p = event_loop.create_proxy();
        nr::attest::enrol::on_step(move |s| { let _ = p.send_event(Msg::ChipStep(s)); });
    }
    let start_chip = move |addr: String| {
        let p = proxy2.clone();
        thread::spawn(move || { 
            let r = nr::attest::enrol::run(&["--vouch".to_string(), addr.clone()]);
            let _ = p.send_event(Msg::Chip(r.clone()));
            nr::report::chip(&addr, &r);                      // after the menu has it: a slow network never delays the answer
        });
    };
    let mut tray = None;

    // the renewer runs on its own thread; the UI thread only draws. It looks every 10 s until it is allowed, then every minute.
    let (tx_cmd, rx_cmd) = mpsc::channel::<Cmd>();
    {
        let mut a = addr.clone();
        let mut r = nr::Renewer::new(nr::RenewKey::parse(&keys.stored()).expect("key"));   // its own copy: the UI thread keeps `keys` for the offer
        r.keep_history();                                    // the last event in the menu, every one in the log
        let mut force = false;
        thread::spawn(move || loop {
            if a.is_none() { a = nr::load_addr(); }
            let v = a.as_ref().and_then(|x| if force { r.renew_now(x) } else { r.tick(x) });
            force = false;
            // a renewal on its way or a retry waiting: look again when it is due, not a minute later
            let auto = matches!(v.as_ref().map(|v| &v.kind), Some(Kind::Auto));
            let wait = v.as_ref().and_then(|v| v.retry_in).map(|s| Duration::from_secs(s.max(5) as u64).min(POLL))
                .unwrap_or(if auto { POLL } else { POLL_WAITING });
            let _ = proxy.send_event(Msg::Tick(v, r.chain_id.clone()));
            let until = Instant::now() + wait;
            while Instant::now() < until {
                match rx_cmd.recv_timeout(Duration::from_millis(500)) {
                    Ok(Cmd::Addr(n)) => { a = n; break; }
                    Ok(Cmd::Now) => { force = true; break; }
                    Ok(Cmd::Rhythm(x)) => { r.rhythm = x; nr::save_rhythm(x); break; }
                    Err(_) => {}
                }
            }
        });
    }
    let mut cur_addr = addr.clone();
    let mut chain_id: Option<String> = None;
    let mut chip_armed: Option<(String, Instant)> = None;   // the address a first tap asked about, and when (chip_sure_tap)
    let mut chip_ok_for: Option<String> = None;             // the address the owner confirmed with a second tap
    // WHERE IT IS, SAID ONCE (a tester, 2026-12-18: started NADO Tray and saw nothing): it opens no window, so the first
    // start says where its icon is. INVARIANT: the wallet's download badges say the same (interface.js tray.where).
    if !nr::dir().join("told-where").exists() {
        notify(&w.t("whereT", &[]), &w.t("whereB", &[]), own_id);
        let _ = fs::write(nr::dir().join("told-where"), "1");
    }
    // THE ONE-TIME ALLOW IS ONCE PER ADDRESS, not once ever (audit 2026-12-18): a first start that opened it for a stray
    // clipboard address (the wallet refuses an offer for another account) used to mark it done, so the real address never
    // got its Allow opened by itself. The marker now holds the address it was opened for. Older markers ("1") name no
    // address and count as done for whichever address is current, as before.
    let mut offered_for = fs::read_to_string(nr::dir().join("offered")).ok().map(|s| s.trim().to_string());
    let (mut warned, mut was_auto, mut fail_told) = (false, false, false);

    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        if let tao::event::Event::NewEvents(tao::event::StartCause::Init) = event {
            tray = TrayIconBuilder::new().with_menu(Box::new(menu.clone())).with_tooltip("NADO").with_icon(tray_icon(false)).build().ok();
        }
        if let tao::event::Event::UserEvent(Msg::ChipStep(s)) = &event {
            if *s == Step::ChipRead { chip_read = true; }
            if let Step::Bond { to } = s {
                if bond_opened.as_deref() != Some(to.as_str()) {
                    bond_opened = Some(to.clone());
                    notify(&w.t("chipBondT", &[]), &w.t("chipBondB", &[("n", nr::attest::enrol::ENROL_BOND_NADO.to_string())]), own_id);
                    open_offer(&bond_link(to), &w, own_id);
                }
            }
            let l = chip_line(s, &w);
            if chip == Chip::Busy { status.set_text(&l); }
            chip_now = Some(l);
        }
        if let tao::event::Event::UserEvent(Msg::Chip(r)) = &event {
            chip_now = None;
            // EVERY FAILED RUN IS IN THE LOG, not only in a notification (a tester, 2026-12-18: the notification said
            // "ActivateCredential (0x80280400)", the log they were asked for ended at "opening every challenge inside the
            // chip" three times with no reason, and the retry branch's once-per-reason notice was the only record).
            // INVARIANT: the reason is printed for every Err, before any branch decides whether to notify.
            if let Err(e) = r { println!("{}", chip_fail_line(e)); }
            match r {
                Ok(()) => { chip = Chip::Done; chip_retries = 0; status.set_text(&w.t("chipDoneLine", &[])); notify(&w.t("chipDoneT", &[]), &w.t("chipDoneB", &[]), own_id); }
                // A RETRY SAYS WHY, once per distinct reason (a tester, 2026-12-18: it cycled silently and nobody could
                // tell what the chip answered). The same reason again stays quiet, so a deterministic refusal is not a
                // notification every two minutes. INVARIANT: no Err of a chip run is dropped unsaid.
                // A DECLINED WINDOWS PROMPT IS THE OWNER'S ANSWER: no quiet retry brings the prompt back every few minutes.
                Err(e) if chip_read && chip_retries < CHIP_RETRY.len() && !e.contains(nr::attest::elevate::DECLINED) => {
                    let wait = CHIP_RETRY[chip_retries];
                    chip_retries += 1;
                    chip = Chip::Retry(Instant::now() + Duration::from_secs(wait));
                    status.set_text(&w.t("chipRetry", &[("m", (wait / 60).to_string())]));
                    if chip_told.as_deref() != Some(e.as_str()) { notify(&w.t("chipFailT", &[]), &chip_cause(e), own_id); chip_told = Some(e.clone()); }
                }
                Err(e) => { chip = Chip::Failed; chip_retries = 0; chip_told = None; notify(&w.t("chipFailT", &[]), &chip_cause(e), own_id); }
            }
            chip_read = false;
        }
        if let tao::event::Event::UserEvent(Msg::Tick(v, cid)) = &event {
            if cid.is_some() { chain_id = cid.clone(); }
            if cur_addr.is_none() {                                  // no address yet: the clipboard, quietly, every look
                if let Some(a) = clipboard_addr() { cur_addr = Some(a.clone()); let _ = tx_cmd.send(Cmd::Addr(Some(a))); }
            }
            let (mut l, n) = lines(v, cur_addr.is_some(), &w);
            let k0 = v.as_ref().map(|v| v.kind.clone());
            // THE CHIP STARTS ONLY FROM THE OWNER'S TAP, on a menu line that names the address it vouches for. The address
            // can come from the clipboard, and anything can write a clipboard (a web page on a click, an address copied to pay
            // someone): a run that started by itself certified this PC's chip for whatever was there, and the ek guard then
            // kept the owner from moving it back. Before a binding there is no allowed renew key to prove the address is
            // theirs, so the owner's word is the proof: a first tap asks "is {a} your own wallet?" and the second starts
            // (chip_sure_tap). INVARIANT: no start_chip without that second tap, except the Retry of a confirmed run.
            if let Some(a) = &cur_addr {
                // the question line stays while it waits for its second tap (chip_sure_tap), then reads as the button again
                if chip_armed.as_ref().map_or(false, |(x, t)| x == a && t.elapsed() < Duration::from_secs(CHIP_SURE_SECS)) {
                    chip_item.set_text(w.t("chipSure", &[("a", a.clone())]));
                } else {
                    chip_armed = None;
                    chip_item.set_text(w.t("chipBtn", &[("a", a.clone())]));
                }
            }
            if let Chip::Retry(at) = chip {
                if Instant::now() >= at { if let Some(a) = &cur_addr { chip = Chip::Busy; start_chip(a.clone()); } }
            }
            match chip {
                Chip::Busy => l = chip_now.clone().unwrap_or_else(|| w.t("chipBusy", &[])),
                Chip::Retry(at) => l = w.t("chipRetry", &[("m", ((at.saturating_duration_since(Instant::now()).as_secs() + 59) / 60).max(1).to_string())]),
                Chip::Done if chip_helps(&k0) => l = w.t("chipDoneLine", &[]),
                _ => {}
            }
            let want_chip = chip_helps(&k0) && matches!(chip, Chip::Idle | Chip::Failed | Chip::Retry(_));   // during a wait: "now" is one tap
            if want_chip != has_chip { if want_chip { let _ = menu.insert(&chip_item, 1); } else { let _ = menu.remove(&chip_item); } has_chip = want_chip; }
            let want_confirm = chip == Chip::Done && chip_helps(&k0);
            if want_confirm != has_confirm { if want_confirm { let _ = menu.insert(&confirm, 1); } else { let _ = menu.remove(&confirm); } has_confirm = want_confirm; }
            status.set_text(&l);
            match &n { Some(t) => { next.set_text(t); if !has_next { let _ = menu.insert(&next, 1); has_next = true; } }
                       None => if has_next { let _ = menu.remove(&next); has_next = false; } }
            // the last renewal sits just above the separator, below every line the menu inserts under the status
            if let Some(t) = last_line(v, nr::now_unix(), &w) {
                last_item.set_text(t);
                if !has_last { let _ = menu.insert(&last_item, menu.items().len().saturating_sub(5)); has_last = true; }
            }
            let k = v.as_ref().map(|v| v.kind.clone());
            let auto = k == Some(Kind::Auto);
            // Renew now and the rhythm, while it renews by itself; each rhythm's label says how often, for this lease
            if auto != has_ctl {
                if auto { let _ = menu.insert(&now, 1); let _ = menu.insert(&rhythm_menu, 2); }
                else { let _ = menu.remove(&now); let _ = menu.remove(&rhythm_menu); }
                has_ctl = auto;
            }
            if let Some(v) = v {
                if v.every[0] > 0 {
                    for (i, k) in ["freqEarly", "freqStd", "freqLate"].iter().enumerate() { rhythms[i].set_text(w.t(k, &[("t", human(v.every[i], &w))])); }
                }
                // what became of the owner's tap — said once, in a notification, with the node's answer when it was not sent
                match &v.manual {
                    Some(nr::Manual::Sent) => {
                        let mut b = w.t("renewSent", &[]);
                        if v.earns_in > 0 {                       // it renews, but adds no fidelity yet: say when one would
                            b = format!("{b} {}", w.t("earlyB", &[("t", human(v.gap_secs, &w)), ("u", human(v.earns_in, &w))]));
                        }
                        notify(&w.t("renewNow", &[]), &b, own_id);
                    }
                    Some(nr::Manual::Already) => notify(&w.t("renewNow", &[]), &w.t("renewAlready", &[]), own_id),
                    Some(nr::Manual::InFlight) => notify(&w.t("renewNow", &[]), &w.t("renewInFlight", &[]), own_id),
                    Some(nr::Manual::NotAllowed) => notify(&w.t("renewNow", &[]), &w.t("allowLine", &[]), own_id),
                    Some(nr::Manual::Failed) => notify(&w.t("renewNow", &[]), &w.t("renewLater", &[("t", v.refused.clone().unwrap_or_else(|| w.t("offline", &[])))]), own_id),
                    None => {}
                }
                // renewals keep being refused: one alert per streak, cleared by the next landed renewal
                if v.fails >= FAILING && !fail_told {
                    fail_told = true;
                    notify(&w.t("failT", &[]), &w.t("failInB", &[("t", human(v.retry_in.unwrap_or(60).max(60), &w)), ("e", v.refused.clone().unwrap_or_default())]), own_id);
                }
                if v.fails == 0 { fail_told = false; }
            }
            // the one link to the wallet, and only until it is allowed
            let want_allow = k == Some(Kind::NotAllowed);
            if want_allow != has_allow {
                if want_allow { let _ = menu.insert(&allow, 1); let _ = menu.insert(&pair, 2); }
                else { let _ = menu.remove(&allow); let _ = menu.remove(&pair); }
                has_allow = want_allow;
            }
            if let Some(t) = &tray { let _ = t.set_tooltip(Some(format!("NADO · {l}"))); let _ = t.set_icon(Some(tray_icon(auto))); }
            // THE ONE-TIME ALLOW OPENS BY ITSELF on first start — nobody should have to find a menu item to be renewed
            if want_allow && !allow_opened_for(offered_for.as_deref(), cur_addr.as_deref()) {
                if let (Some(a), Some(c)) = (&cur_addr, &chain_id) {
                    if let Ok(u) = nr::offer_url(a, c, &keys) { open_offer(&u, &w, own_id); offered_for = Some(a.clone()); let _ = fs::write(nr::dir().join("offered"), a); }
                }
            }
            if auto && !was_auto {                                    // the moment Allow lands (or on start, once allowed)
                notify(&w.t("autoT", &[]), &n.clone().map(|t| format!("{} {}", w.t("autoB", &[]), t)).unwrap_or_else(|| w.t("autoB", &[])), own_id);
            }
            was_auto = auto;
            if let Some(v) = v { if v.renewed { if let Some(s) = v.secs { notify(&w.t("renewedT", &[]), &w.t("renewedB", &[("t", human(s, &w))]), own_id); } } }
            // a reminder only where this computer cannot renew by itself (a Hello binding, a phone's identity)
            match v.as_ref().map(|v| (&v.kind, v.secs)) {
                Some((Kind::Hello | Kind::Phone | Kind::Other, Some(s))) if s > 0 && s <= WARN_SECS && !warned => {
                    warned = true; notify(&w.t("soonT", &[]), &w.t("soonB", &[("t", human(s, &w))]), own_id);
                }
                Some((_, Some(s))) if s > WARN_SECS => warned = false,
                _ => {}
            }
        }
        while let Ok(ev) = MenuEvent::receiver().try_recv() {
            if ev.id == chip_item.id() {
                if let Some(a) = cur_addr.clone() {
                    // INVARIANT (chip_sure_tap): a first tap only asks; a run starts on the owner's second tap
                    let now_i = Instant::now();
                    if chip_sure_tap(&a, chip_ok_for.as_deref(), chip_armed.as_ref().map(|(x, t)| (x.as_str(), *t)), now_i) {
                        chip_ok_for = Some(a.clone()); chip_armed = None;
                        nr::save_addr(&a); chip = Chip::Busy; chip_retries = 0; status.set_text(&w.t("chipBusy", &[])); start_chip(a);
                    } else {
                        chip_item.set_text(w.t("chipSure", &[("a", a.clone())]));
                        chip_armed = Some((a, now_i));
                    }
                }
            } else if ev.id == confirm.id() {
                // the one time the wallet must sign: the proof waits there, confirmed with no prompt (a new binding is the
                // account key's to make — a renew key may only renew the device already bound, transaction_ops.renew_scope)
                // through open_offer like the Allow link: a launch that fails says so and copies the link, never nothing
                open_offer(nr::WALLET, &w, own_id);
            } else if ev.id == allow.id() {
                if let (Some(a), Some(c)) = (&cur_addr, &chain_id) { nr::save_addr(a); if let Ok(u) = nr::offer_url(a, c, &keys) { open_offer(&u, &w, own_id); } }
            } else if ev.id == now.id() {
                status.set_text(&w.t("autoNow", &[]));
                let _ = tx_cmd.send(Cmd::Now);
            } else if let Some(i) = rhythms.iter().position(|r| ev.id == *r.id()) {
                for (j, r) in rhythms.iter().enumerate() { r.set_checked(i == j); }   // one rhythm, like radio buttons
                let _ = tx_cmd.send(Cmd::Rhythm(i as u8));
            } else if ev.id == autostart.id() {
                if let Some(l) = &launcher { let _ = if autostart.is_checked() { l.enable() } else { l.disable() }; }
            } else if ev.id == reports.id() {
                nr::report::set(reports.is_checked());
            } else if ev.id == quit.id() { *flow = ControlFlow::Exit; }
        }
    });
}

/// The entry NAMES THE PROGRAM THAT IS RUNNING: on the first start it is made, and while it is on every start writes it
/// again (#264). Written once only, it kept the path of a file the owner had since moved or replaced, and the computer
/// started nothing. An entry the owner turned off (here, in Task Manager, or by deleting it) reads as off and stays off.
fn keep_autostart(l: &auto_launch::AutoLaunch, made: &std::path::Path) {
    let first = !made.exists();
    if first || l.is_enabled().unwrap_or(false) { let _ = l.enable(); }
    if first { let _ = fs::write(made, "1"); }
}

#[cfg(test)]
mod tests {
    /// HOME is one per process and tests run side by side: a test that moves it holds this while it does.
    static HOME_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    use super::*;
    fn en() -> Words { Words(serde_json::from_str::<Value>(I18N).unwrap()["en"].clone(), Value::Null) }
    fn view(kind: Kind, secs: Option<i64>, next: Option<i64>) -> Option<View> { Some(View { secs, kind, next, ..Default::default() }) }
    #[test]
    fn a_notification_carries_no_markup_a_server_could_render() {
        let t = plain_text("refused: <a href=\"https://x.example\">click</a> &amp; <img src=x>");
        assert!(!t.contains('<') && !t.contains('>') && !t.contains('&'), "{t}");
        assert!(t.contains("click") && t.contains("refused:"), "the words themselves stay readable");
        assert_eq!(plain_text("renewed 3 h ago"), "renewed 3 h ago", "plain text is untouched");
    }
    #[test]
    fn a_failed_chip_run_writes_its_whole_reason_to_the_log() {
        let e = "ActivateCredential (0x80280400)";
        assert!(chip_fail_line(e).contains(e), "the log line carries the chip's reason and its code");
    }
    #[test]
    fn the_chip_starts_on_the_second_tap_for_the_same_address() {
        let (a, b, t0) = ("ab".repeat(25), "cd".repeat(25), Instant::now());
        assert!(!chip_sure_tap(&a, None, None, t0), "a first tap only asks");
        assert!(chip_sure_tap(&a, None, Some((&a, t0)), t0 + Duration::from_secs(5)), "the second tap starts");
        assert!(!chip_sure_tap(&b, None, Some((&a, t0)), t0 + Duration::from_secs(5)), "a tap for another address asks again");
        assert!(!chip_sure_tap(&a, None, Some((&a, t0)), t0 + Duration::from_secs(CHIP_SURE_SECS + 1)), "a stale question asks again");
        assert!(chip_sure_tap(&a, Some(&a), None, t0), "a run already confirmed for it is one tap");
        assert!(!chip_sure_tap(&b, Some(&a), None, t0), "confirming one address confirms no other");
    }
    #[test]
    fn a_chip_that_needs_the_bond_says_so_and_prefills_the_wallets_send() {
        let to = "ab".repeat(25);
        let l = chip_line(&Step::Bond { to: to.clone() }, &en());
        assert!(l.contains("10 NADO") && l.contains("30 min"), "{l}");
        assert_eq!(bond_link(&to), format!("https://get.nadochain.com/#pay?to={to}&amount=10"), "the wallet's own #pay form");
        // every language keeps the amount (a dropped {n} is a sentence missing its number)
        let all: Value = serde_json::from_str(I18N).unwrap();
        for (l, t) in all.as_object().unwrap() {
            for k in ["chipStepBond", "chipBondB"] { assert!(t[k].as_str().unwrap().contains("{n}"), "{l}:{k}"); }
        }
    }
    #[test]
    fn every_language_has_every_word() {
        let all: Value = serde_json::from_str(I18N).unwrap();
        let keys: Vec<String> = all["en"].as_object().unwrap().keys().cloned().collect();
        for l in ["en","cs","es","pt","fr","de","it","ru","zh","ja","ko","ar","hi","tr","id","vi","pl"] {
            for k in &keys { assert!(all[l][k].as_str().map(|s| !s.is_empty()).unwrap_or(false), "{l}:{k}"); }
        }
    }
    #[test]
    fn it_says_what_it_does_and_when_it_next_renews() {
        let w = en();
        let (l, n) = lines(&view(Kind::Auto, Some(86400 * 6 + 3600 * 21), Some(1301 * 360)), true, &w);
        assert_eq!(l, "Collecting · 6d 21h left · renews by itself");
        assert_eq!(n.as_deref(), Some("Next renewal in about 5d 10h"));
        assert!(lines(&view(Kind::NotAllowed, Some(1), None), true, &w).0.contains("allow it in the wallet"));
        assert!(lines(&view(Kind::AllowPending(672480), Some(1), None), true, &w).0.contains("672480"));
        assert!(lines(&view(Kind::Hello, Some(1), None), true, &w).0.contains("Windows Hello"));
    }
    #[test]
    fn the_menu_shows_the_last_renewal_with_its_age_and_the_nodes_reason() {
        let w = en();
        assert_eq!(last_line(&view(Kind::Auto, Some(1), None), 100, &w), None, "no line before the first event");
        let at = |what, reason: Option<&str>| { let mut v = view(Kind::Auto, Some(1), None);
            v.as_mut().unwrap().last = Some(nr::Event { at: 1000, what, tries: 2, reason: reason.map(String::from), manual: false }); v };
        let now = 1000 + 3 * 3600 + 5 * 60;
        assert!(last_line(&at(nr::Happened::Landed, None), now, &w).unwrap().starts_with("Last renewal: 3"));
        assert!(last_line(&at(nr::Happened::Sent, None), now, &w).unwrap().contains("on its way"));
        assert!(last_line(&at(nr::Happened::Missed, None), now, &w).unwrap().contains("did not land in time"));
        let f = last_line(&at(nr::Happened::Refused, Some("relay busy")), now, &w).unwrap();
        assert!(f.ends_with("not taken: relay busy") && !f.contains('{'), "{f}");
        // THE LINE IS WIRED: the renewer thread keeps the history and the menu sets the line from it
        let src = include_str!("main.rs");
        assert!(src.contains("r.keep_history();") && src.contains("last_item.set_text(t)"));
    }
    #[test]
    fn a_refused_renewal_says_when_it_tries_again_and_what_the_node_said() {
        let w = en();
        let mut v = view(Kind::Auto, Some(86400 * 3), Some(3600)).unwrap();
        (v.fails, v.retry_in, v.refused) = (2, Some(290), Some("relay busy".into()));
        assert_eq!(lines(&Some(v.clone()), true, &w).1.as_deref(), Some("Trying again in 4 min · last answer: relay busy"));
        v.fails = 0;                                               // a landed renewal clears it: back to the next renewal
        assert_eq!(lines(&Some(v), true, &w).1.as_deref(), Some("Next renewal in about 1h 0m"));
    }
    #[test]
    fn the_menu_has_renew_now_the_rhythm_and_the_version() {
        let src = include_str!("main.rs");
        let code = &src[..src.find("#[cfg(test)]").unwrap()];
        for k in ["w.t(\"renewNow\"", "w.t(\"freqT\"", "\"freqEarly\", \"freqStd\", \"freqLate\"", "w.t(\"version\"", "Cmd::Now", "Cmd::Rhythm("] {
            assert!(code.contains(k), "{k}");
        }
        assert!(version().starts_with(env!("CARGO_PKG_VERSION")) && version().contains(" · "), "the version names its build");
    }
    #[test]
    fn no_menu_item_asks_to_paste_or_opens_the_wallet() {
        let src = include_str!("main.rs");
        let code = &src[..src.find("#[cfg(test)]").unwrap()];
        for gone in ["w.t(\"paste\"", "w.t(\"openWallet\""] { assert!(!code.contains(gone), "{gone}"); }
        // the wallet opens only for the one-time Allow (offer_url) and the one-time chip confirmation
        assert_eq!(code.matches("open_offer(&u").count(), 2, "offer (first start), offer (menu)");
        assert_eq!(code.matches("open::that(").count(), 1, "one launcher call, on the hand-off page — every link goes through open_offer");
    }
    #[test]
    fn the_icon_is_teal_only_while_it_renews_by_itself() {
        let teal = |i: &[u8]| i[..3] == DROP_TEAL;
        let a = drop_rgba(32);
        let centre = ((22 * 32 + 16) * 4) as usize;                   // below the eyes, inside the drop
        assert!(teal(&a[centre..centre + 3]));
        let mut g = drop_rgba(32);
        for p in g.chunks_mut(4) { if p[3] != 0 && p[1] >= 0x60 { p[..3].copy_from_slice(&DROP_QUIET); } }
        assert!(!teal(&g[centre..centre + 3]));
    }
    #[test]
    fn the_allow_opens_by_itself_again_for_a_different_address_but_never_twice_for_one() {
        let (a, b) = (&"a".repeat(50)[..], &"b".repeat(50)[..]);
        assert!(nr::valid(a) && nr::valid(b), "the sample addresses must be real ones, or this test proves nothing");
        assert!(!allow_opened_for(None, Some(a)), "never opened: open it");
        assert!(allow_opened_for(Some(a), Some(a)), "opened for this address: not again");
        assert!(!allow_opened_for(Some(a), Some(b)), "opened for a stray clipboard address: open it for the real one");
        assert!(allow_opened_for(Some("1"), Some(b)), "an older marker counts as done, as before");
    }

    #[test]
    fn the_page_opens_in_the_browser_the_owner_chose_for_links() {
        let page = r"C:\Users\Jana Nová\AppData\Roaming\nado-renew\allow.html";
        for (cmd, exe, args) in [
            (r#""C:\Program Files\Google\Chrome\Application\chrome.exe" --single-argument %1"#,
             r"C:\Program Files\Google\Chrome\Application\chrome.exe", format!("--single-argument {page}")),
            (r#""C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --single-argument %1"#,
             r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", format!("--single-argument {page}")),
            (r#""C:\Program Files\Mozilla Firefox\firefox.exe" -osint -url "%1""#,
             r"C:\Program Files\Mozilla Firefox\firefox.exe", format!("-osint -url \"{page}\"")),
            (r#"C:\Browsers\opera.exe"#, r"C:\Browsers\opera.exe", format!("\"{page}\"")),
            // a bare %1 is quoted, so the space in "Jana Nová" does not split the page into two arguments
            (r#""C:\Browsers\vivaldi.exe" %1"#, r"C:\Browsers\vivaldi.exe", format!("\"{page}\"")),
            (r#"C:\Browsers\brave.exe --new-window %1"#, r"C:\Browsers\brave.exe", format!("--new-window \"{page}\"")),
        ] {
            assert_eq!(browser_command(cmd, page), Some((exe.to_string(), args)), "{cmd}");
        }
        assert_eq!(browser_command("\"", page), None, "a broken command falls back to the .html handler");
        let code = include_str!("main.rs").split("#[cfg(test)]").next().unwrap();
        let f = &code[code.find("fn open_offer(").unwrap()..];
        assert!(f[..f.find("\n}\n").unwrap()].contains("open_in_browser(&p)"), "the Allow page opens through the https handler");
    }

    #[test]
    fn the_allow_link_opens_through_a_short_page_because_windows_cannot_launch_it() {
        // the real link, for the scheme a new renewer key takes: longer than Windows lets any launcher carry
        let k = nr::RenewKey::from_seed(nr::RENEW_SCHEME, [7; 32]).unwrap();
        let url = nr::offer_url("ab".repeat(25).as_str(), "betanet-10", &k).unwrap();
        assert!(url.len() > 32_767, "the 128f Allow link is {} characters — past Windows' 32,767 limit", url.len());
        let _one = HOME_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = std::env::temp_dir().join(format!("nado-tray-test-{}", std::process::id()));
        std::env::set_var("HOME", &home); std::env::set_var("APPDATA", &home); std::env::set_var("XDG_CONFIG_HOME", &home);
        let page = handoff_page(&url).unwrap();
        assert!(page.starts_with(&home), "the page is written beside the app's own files, under the test's HOME: {page:?}");
        assert!(page.display().to_string().len() < 260, "what is launched is a short path");
        let html = fs::read_to_string(&page).unwrap();
        assert!(html.contains(&format!("location.replace({})", serde_json::to_string(&url).unwrap())), "the page carries the whole link");
        assert!(html.contains(&format!("href=\"{url}\"")), "and links it, quoted");
        let _ = fs::remove_dir_all(&home);
    }
    #[test]
    fn a_link_carrying_markup_cannot_write_script_into_the_allow_page() {
        // the 2026-12-18 app review: a relay's chain_id is inside the link, and `</script>` in it ended the page's script
        let _one = HOME_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = std::env::temp_dir().join(format!("nado-tray-test-x-{}", std::process::id()));
        std::env::set_var("HOME", &home); std::env::set_var("APPDATA", &home); std::env::set_var("XDG_CONFIG_HOME", &home);
        let evil = "https://get.nadochain.com/#renew=x</script><script>location='https://e'</script>\"><b a=\"&";
        let html = fs::read_to_string(handoff_page(evil).unwrap()).unwrap();
        assert_eq!(html.matches("<script>").count(), 1, "one script tag, the page's own: {html}");
        assert_eq!(html.matches("</script>").count(), 1, "closed once, by the page");
        assert!(!html.contains("<b "), "no element from the link reaches the page");
        let js = html.split("location.replace(").nth(1).unwrap().split(")</script>").next().unwrap();
        assert_eq!(serde_json::from_str::<String>(js).unwrap(), evil, "the script still sends the browser to the exact link");
        let _ = fs::remove_dir_all(&home);
        assert!(!nr::chain_id_ok("x</script>"), "and the renewer refuses such a chain id before any link is made");
    }

    /// #264: the entry follows the program to its new place, and an entry the owner turned off stays off.
    #[cfg(target_os = "linux")]
    #[test]
    fn the_startup_entry_names_the_program_that_runs_and_off_stays_off() {
        let _one = HOME_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = std::env::temp_dir().join(format!("nado-autostart-{}", std::process::id()));
        fs::create_dir_all(home.join(".config")).unwrap();
        let before = std::env::var_os("HOME");
        std::env::set_var("HOME", &home);
        let (made, entry) = (home.join("autostart-set"), home.join(".config/autostart/NADO.desktop"));
        let at = |p: &str| auto_launch::AutoLaunchBuilder::new().set_app_name("NADO").set_app_path(p).build().unwrap();
        let named = || fs::read_to_string(&entry).unwrap_or_default();
        keep_autostart(&at("/old/nado-tray"), &made);
        let first = named();
        keep_autostart(&at("/new/nado-tray"), &made);
        let moved = named();
        at("/new/nado-tray").disable().unwrap();
        keep_autostart(&at("/new/nado-tray"), &made);
        let off = entry.exists();
        match before { Some(h) => std::env::set_var("HOME", h), None => std::env::remove_var("HOME") }
        let _ = fs::remove_dir_all(&home);
        assert!(first.contains("Exec=/old/nado-tray"), "the first start makes the entry");
        assert!(moved.contains("Exec=/new/nado-tray") && !moved.contains("/old/"), "a moved program is named anew");
        assert!(!off, "an entry the owner turned off stays off");
    }
}

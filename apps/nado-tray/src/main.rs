//! NADO in the tray (#228 — the operator: "Android app and windows app, linux app for automatic renewals … simple app
//! with tray infos"). Your presence lease at a glance, a reminder before it runs out, and one click to renew in the
//! wallet.
//!
//! NO KEY EVER TOUCHES THIS PROGRAM (CLAUDE.md rule 8). A renewal is a transaction signed by the wallet's key, which lives
//! in the wallet page — so this app never signs: it READS the public chain for one address (/get_account and
//! /mining_status, the figures the wallet's own lease line uses), tells you how long your lease has left, and opens the
//! wallet when it is time to renew. The address comes from your clipboard ("Use the address I copied" — the wallet's Copy
//! button) and is the only thing it stores.
#![cfg_attr(windows, windows_subsystem = "windows")]
use std::{fs, path::PathBuf, sync::mpsc, thread, time::{Duration, Instant}};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tray_icon::{menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem}, Icon, TrayIconBuilder};

const RELAY: &str = "https://get.nadochain.com";
const WALLET: &str = "https://get.nadochain.com/";
const POLL: Duration = Duration::from_secs(60);
const WARN_SECS: i64 = 12 * 3600;               // remind half a day before the lease ends

// ---- words, in the system's language (17, as the wallet) -----------------------------------------------------------
static I18N: &str = include_str!("../i18n.json");
struct Words(serde_json::Value, serde_json::Value);
impl Words {
    fn load() -> Self {
        let all: serde_json::Value = serde_json::from_str(I18N).unwrap_or_default();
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

// ---- the address, the only thing stored ------------------------------------------------------------------------------
fn cfg_path() -> PathBuf { dirs::config_dir().unwrap_or_else(std::env::temp_dir).join("nado-tray").join("address") }
fn load_addr() -> Option<String> { fs::read_to_string(cfg_path()).ok().map(|s| s.trim().to_string()).filter(|a| valid(a)) }
fn save_addr(a: &str) { let p = cfg_path(); let _ = fs::create_dir_all(p.parent().unwrap()); let _ = fs::write(p, a); }
/// A NADO address: "ndo" + 45 base-58-ish characters, or the 50-hex legacy form the relay still answers for.
fn valid(a: &str) -> bool {
    (a.len() == 48 && a.starts_with("ndo") && a[3..].chars().all(|c| c.is_ascii_alphanumeric()))
        || (a.len() == 50 && a.chars().all(|c| c.is_ascii_hexdigit()))
}

// ---- the lease, from the public chain --------------------------------------------------------------------------------
#[derive(Clone, Debug, PartialEq)]
enum Lease { NoAddress, Unknown, Paused, Left { secs: i64, reg_epoch: i64 } }

fn agent() -> ureq::Agent {
    #[cfg(windows)]
    { ureq::AgentBuilder::new().tls_connector(std::sync::Arc::new(native_tls::TlsConnector::new().expect("tls"))).timeout(Duration::from_secs(20)).build() }
    #[cfg(not(windows))]
    { ureq::AgentBuilder::new().timeout(Duration::from_secs(20)).build() }
}
fn get(path: &str) -> Option<serde_json::Value> {
    agent().get(&format!("{RELAY}{path}")).call().ok()?.into_json().ok()
}
/// Time left exactly as the wallet computes it (static/interface.js refreshUnlockLease):
/// (reg_epoch + lease_epochs - epoch) * EPOCH_LENGTH(60) * block_time.
fn lease_from(acc: &serde_json::Value, ms: &serde_json::Value) -> Lease {
    let present = ms["registered_present"].as_bool().unwrap_or(false);
    let reg = acc["reg_epoch"].as_i64().unwrap_or(-1);
    let (Some(epoch), true) = (ms["epoch"].as_i64(), present && reg >= 0) else { return Lease::Paused };
    let lease = acc["devbind"]["lease_epochs"].as_i64().filter(|n| *n > 0).unwrap_or(360);
    let bt = ms["block_time"].as_i64().filter(|n| *n > 0).unwrap_or(6);
    Lease::Left { secs: ((reg + lease - epoch) * 60 * bt).max(0), reg_epoch: reg }
}
fn read_lease(addr: &Option<String>) -> Lease {
    let Some(a) = addr else { return Lease::NoAddress };
    match (get(&format!("/get_account?address={a}")), get(&format!("/mining_status?address={a}"))) {
        (Some(acc), Some(ms)) => lease_from(&acc, &ms),
        _ => Lease::Unknown,
    }
}
fn human(secs: i64, w: &Words) -> String {
    let (d, h, m) = (secs / 86400, (secs % 86400) / 3600, (secs % 3600) / 60);
    if d > 0 { w.t("dh", &[("d", d.to_string()), ("h", h.to_string())]) }
    else if h > 0 { w.t("hm", &[("h", h.to_string()), ("m", m.to_string())]) }
    else { w.t("m", &[("m", m.max(1).to_string())]) }
}

// ---- the icon: NADO's drop, teal while collecting, grey while paused — drawn, 32×32 ----------------------------------
fn drop_icon(live: bool) -> Icon {
    let (w, h) = (32u32, 32u32);
    let mut px = vec![0u8; (w * h * 4) as usize];
    let col = if live { [0x00, 0xc9, 0xa7] } else { [0x8a, 0x96, 0xa3] };
    for y in 0..h { for x in 0..w {
        let (fx, fy) = (x as f32 + 0.5, y as f32 + 0.5);
        // a drop: a circle at the bottom joined to a point at the top
        let (cx, cy, r) = (16.0f32, 19.5f32, 10.5f32);
        let d = ((fx - cx).powi(2) + (fy - cy).powi(2)).sqrt();
        let top = fy < cy && (fx - cx).abs() < (fy - 2.0).max(0.0) * (r / (cy - 2.0));
        let inside = d <= r || top;
        if !inside { continue; }
        let i = ((y * w + x) * 4) as usize;
        let eye = ((fx - 12.0).powi(2) + (fy - 20.0).powi(2) < 4.0) || ((fx - 20.0).powi(2) + (fy - 20.0).powi(2) < 4.0);
        let c = if eye { [0x0b, 0x2a, 0x26] } else { col };
        px[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
    }}
    Icon::from_rgba(px, w, h).expect("icon")
}

fn notify(title: &str, body: &str) { let _ = notify_rust::Notification::new().summary(title).body(body).appname("NADO").show(); }

enum Msg { Lease(Lease) }

fn main() {
    let w = Words::load();
    // `nado-tray --status [address]` prints the lease line and exits — the same reading the tray shows, for a terminal
    // or a script, and how the published binary is checked against the live relay.
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|a| a == "--status").unwrap_or(false) {
        let a = args.get(2).cloned().filter(|a| valid(a)).or_else(load_addr);
        let line = match read_lease(&a) {
            Lease::NoAddress => w.t("noAddr", &[]), Lease::Unknown => w.t("offline", &[]), Lease::Paused => w.t("paused", &[]),
            Lease::Left { secs, .. } => w.t("left", &[("t", human(secs, &w))]),
        };
        println!("{line}");
        return;
    }
    let event_loop = EventLoopBuilder::<Msg>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    // FIRST START: the wallet's download link copied this wallet's address, so a valid one on the clipboard is taken
    // without asking (static/interface.js renderTrayApps). Only ever an address — anything else is left alone.
    let addr = load_addr().or_else(|| {
        let a = arboard::Clipboard::new().ok()?.get_text().ok()?.trim().to_string();
        valid(&a).then(|| { save_addr(&a); a })
    });

    let status = MenuItem::new(w.t("loading", &[]), false, None);
    let open_w = MenuItem::new(w.t("open", &[]), true, None);
    let paste = MenuItem::new(w.t("paste", &[]), true, None);
    let launcher = auto_launch::AutoLaunchBuilder::new().set_app_name("NADO").set_app_path(
        &std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default()).build().ok();
    let autostart = CheckMenuItem::new(w.t("autostart", &[]), launcher.is_some(),
        launcher.as_ref().and_then(|l| l.is_enabled().ok()).unwrap_or(false), None);
    let quit = MenuItem::new(w.t("quit", &[]), true, None);
    let menu = Menu::new();
    let _ = menu.append_items(&[&status, &PredefinedMenuItem::separator(), &open_w, &paste, &autostart, &PredefinedMenuItem::separator(), &quit]);
    let mut tray = None;

    // poll the chain on its own thread; the UI thread only draws
    let (tx_addr, rx_addr) = mpsc::channel::<Option<String>>();
    {
        let mut a = addr.clone();
        thread::spawn(move || loop {
            let _ = proxy.send_event(Msg::Lease(read_lease(&a)));
            let until = Instant::now() + POLL;
            while Instant::now() < until {
                if let Ok(n) = rx_addr.recv_timeout(Duration::from_millis(500)) { a = n; break; }
            }
        });
    }
    let mut warned_for: Option<i64> = None;     // the lease (by its registration epoch) a reminder was shown for
    let mut was_live = true;

    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        if let tao::event::Event::NewEvents(tao::event::StartCause::Init) = event {
            tray = TrayIconBuilder::new().with_menu(Box::new(menu.clone())).with_tooltip("NADO").with_icon(drop_icon(true)).build().ok();
        }
        if let tao::event::Event::UserEvent(Msg::Lease(l)) = &event {
            let (line, live) = match l {
                Lease::NoAddress => (w.t("noAddr", &[]), false),
                Lease::Unknown => (w.t("offline", &[]), was_live),
                Lease::Paused => (w.t("paused", &[]), false),
                Lease::Left { secs, .. } => (w.t("left", &[("t", human(*secs, &w))]), *secs > 0),
            };
            status.set_text(&line);
            if let Some(t) = &tray { let _ = t.set_tooltip(Some(format!("NADO · {line}"))); let _ = t.set_icon(Some(drop_icon(live))); }
            match l {
                Lease::Left { secs, reg_epoch } if *secs > 0 && *secs <= WARN_SECS && warned_for != Some(*reg_epoch) => {
                    warned_for = Some(*reg_epoch);
                    notify(&w.t("soonT", &[]), &w.t("soonB", &[("t", human(*secs, &w))]));
                }
                Lease::Paused if was_live => notify(&w.t("pausedT", &[]), &w.t("pausedB", &[])),
                _ => {}
            }
            if !matches!(l, Lease::Unknown) { was_live = live; }
        }
        while let Ok(ev) = MenuEvent::receiver().try_recv() {
            if ev.id == open_w.id() { let _ = open::that(WALLET); }
            else if ev.id == paste.id() {
                let got = arboard::Clipboard::new().ok().and_then(|mut c| c.get_text().ok()).map(|s| s.trim().to_string());
                match got.filter(|a| valid(a)) {
                    Some(a) => { save_addr(&a); let _ = tx_addr.send(Some(a)); status.set_text(&w.t("loading", &[])); }
                    None => notify(&w.t("pasteT", &[]), &w.t("pasteB", &[])),
                }
            } else if ev.id == autostart.id() {
                if let Some(l) = &launcher { let _ = if autostart.is_checked() { l.enable() } else { l.disable() }; }
            } else if ev.id == quit.id() { *flow = ControlFlow::Exit; }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn time_left_is_the_wallets() {
        // reg 100, lease 360 epochs, now 400 -> 60 epochs x 60 slots x 6 s = 21,600 s (6 h)
        let l = lease_from(&json!({"reg_epoch": 100, "devbind": {"lease_epochs": 360}}), &json!({"registered_present": true, "epoch": 400, "block_time": 6}));
        assert_eq!(l, Lease::Left { secs: 21_600, reg_epoch: 100 });
    }
    #[test]
    fn a_device_class_lease_and_the_default() {
        let l = lease_from(&json!({"reg_epoch": 10, "devbind": {"lease_epochs": 1680}}), &json!({"registered_present": true, "epoch": 10, "block_time": 6}));
        assert_eq!(l, Lease::Left { secs: 1680 * 360, reg_epoch: 10 });
        let d = lease_from(&json!({"reg_epoch": 10}), &json!({"registered_present": true, "epoch": 10, "block_time": 6}));
        assert_eq!(d, Lease::Left { secs: 360 * 360, reg_epoch: 10 });
    }
    #[test]
    fn not_present_is_paused_and_past_the_end_is_zero() {
        assert_eq!(lease_from(&json!({"reg_epoch": 10}), &json!({"registered_present": false, "epoch": 10})), Lease::Paused);
        let l = lease_from(&json!({"reg_epoch": 10, "devbind": {"lease_epochs": 5}}), &json!({"registered_present": true, "epoch": 99, "block_time": 6}));
        assert_eq!(l, Lease::Left { secs: 0, reg_epoch: 10 });
    }
    #[test]
    fn addresses() {
        assert!(valid(&("ndo".to_string() + &"a".repeat(45))));
        assert!(valid("3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f"));
        assert!(!valid("hello") && !valid(&("ndo".to_string() + &"a".repeat(44))));
    }
    #[test]
    fn every_language_has_every_word() {
        let all: serde_json::Value = serde_json::from_str(I18N).unwrap();
        let keys: Vec<String> = all["en"].as_object().unwrap().keys().cloned().collect();
        for l in ["en","cs","es","pt","fr","de","it","ru","zh","ja","ko","ar","hi","tr","id","vi","pl"] {
            for k in &keys { assert!(all[l][k].as_str().map(|s| !s.is_empty()).unwrap_or(false), "{l}:{k}"); }
        }
    }
}

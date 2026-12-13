//! NADO in the tray (#228 — the operator: "Android app and windows app, linux app for automatic renewals"; "it was
//! supposed to be its only function - motherfucking renewals"). It RENEWS your presence lease by itself, with nobody at
//! the computer and the wallet closed. All of the renewing is apps/nado-renew (doc/renewal.md) — the same core the
//! headless `nado-renew` command runs, sharing its key and settings, so one computer is one renewer whichever face runs.
//! This file is only the face: a drop in the tray, its menu, and notifications.
//!
//! IT NEVER TOUCHES YOUR WALLET'S KEY (CLAUDE.md rule 8): the renewer makes a key of its own, the wallet installs it once
//! as the account's renew-only key, and that key can renew this identity's bound device and nothing else.
#![cfg_attr(windows, windows_subsystem = "windows")]
use std::{fs, sync::mpsc, thread, time::{Duration, Instant}};
use nado_renew::{self as nr, Kind, View};
use serde_json::Value;
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tray_icon::{menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem}, Icon, TrayIconBuilder};

const POLL: Duration = Duration::from_secs(60);
const WARN_SECS: i64 = 12 * 3600;               // remind half a day ahead — only where it cannot renew by itself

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
fn line(v: &Option<View>, has_addr: bool, w: &Words) -> String {
    let Some(v) = v else { return if has_addr { w.t("offline", &[]) } else { w.t("noAddr", &[]) } };
    match (&v.kind, v.secs) {
        (Kind::Auto, Some(s)) => w.t("auto", &[("t", human(s, w))]),
        (Kind::Auto, None) => w.t("autoNow", &[]),
        (Kind::NotAllowed, _) => w.t("allowLine", &[]),
        (Kind::Hello, _) => w.t("helloLine", &[]),
        (Kind::Phone, _) => w.t("phoneLine", &[]),
        (Kind::Other, Some(s)) => w.t("left", &[("t", human(s, w))]),
        (Kind::Other, None) => w.t("paused", &[]),
    }
}

// ---- the icon: NADO's drop, teal while collecting, grey while paused — drawn, 32×32 ----------------------------------
fn drop_icon(live: bool) -> Icon {
    let (w, h) = (32u32, 32u32);
    let mut px = vec![0u8; (w * h * 4) as usize];
    let col = if live { [0x00, 0xc9, 0xa7] } else { [0x8a, 0x96, 0xa3] };
    for y in 0..h { for x in 0..w {
        let (fx, fy) = (x as f32 + 0.5, y as f32 + 0.5);
        let (cx, cy, r) = (16.0f32, 19.5f32, 10.5f32);
        let d = ((fx - cx).powi(2) + (fy - cy).powi(2)).sqrt();
        // the cone's sides are tangent to the circle (slope 0.75, meeting it at y = 13.2): a drop, not a circle with a hat
        let top = fy > 2.0 && fy <= 13.2 && (fx - cx).abs() <= (fy - 2.0) * 0.75;
        if !(d <= r || top) { continue; }
        let i = ((y * w + x) * 4) as usize;
        let eye = ((fx - 12.0).powi(2) + (fy - 20.0).powi(2) < 4.0) || ((fx - 20.0).powi(2) + (fy - 20.0).powi(2) < 4.0);
        let c = if eye { [0x0b, 0x2a, 0x26] } else { col };
        px[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
    }}
    Icon::from_rgba(px, w, h).expect("icon")
}
fn notify(title: &str, body: &str) { let _ = notify_rust::Notification::new().summary(title).body(body).appname("NADO").show(); }

enum Msg { Tick(Option<View>, Option<String>) }

fn main() {
    let w = Words::load();
    let keys = match nr::renew_keys() { Ok(k) => k, Err(e) => { eprintln!("nado-tray: cannot keep its key: {e}"); return; } };
    // `nado-tray --status [address]`: one look (and a renewal if due), the line, exit — how the published binary is checked
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|a| a == "--status").unwrap_or(false) {
        let a = args.get(2).cloned().filter(|a| nr::valid(a)).or_else(nr::load_addr);
        let v = a.as_ref().and_then(|a| nr::Renewer::new(keys).tick(a));
        println!("{}", line(&v, a.is_some(), &w));
        return;
    }
    // FIRST START: the wallet's download link copied this wallet's address (static/interface.js renderTrayApps)
    let addr = nr::load_addr().or_else(|| {
        let a = arboard::Clipboard::new().ok()?.get_text().ok()?.trim().to_string();
        nr::valid(&a).then(|| { nr::save_addr(&a); a })
    });
    let event_loop = EventLoopBuilder::<Msg>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let status = MenuItem::new(w.t("loading", &[]), false, None);
    let allow = MenuItem::new(w.t("allow", &[]), false, None);
    let open_w = MenuItem::new(w.t("openWallet", &[]), true, None);
    let paste = MenuItem::new(w.t("paste", &[]), true, None);
    let launcher = auto_launch::AutoLaunchBuilder::new().set_app_name("NADO").set_app_path(
        &std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default()).build().ok();
    // STARTS WITH THE COMPUTER BY DEFAULT (CLAUDE.md §9): a renewer that is not running renews nothing. One tick undoes it.
    if let Some(l) = &launcher {
        if !nr::dir().join("autostart-set").exists() { let _ = l.enable(); let _ = fs::write(nr::dir().join("autostart-set"), "1"); }
    }
    let autostart = CheckMenuItem::new(w.t("autostart", &[]), launcher.is_some(),
        launcher.as_ref().and_then(|l| l.is_enabled().ok()).unwrap_or(false), None);
    let quit = MenuItem::new(w.t("quit", &[]), true, None);
    let menu = Menu::new();
    let _ = menu.append_items(&[&status, &allow, &PredefinedMenuItem::separator(), &open_w, &paste, &autostart,
                                &PredefinedMenuItem::separator(), &quit]);
    let mut tray = None;

    // the renewer runs on its own thread; the UI thread only draws
    let (tx_addr, rx_addr) = mpsc::channel::<Option<String>>();
    {
        let mut a = addr.clone();
        let mut r = nr::Renewer::new(nr::tx::Keys::from_seed_hex(&nr::tx::hex(&keys.seed)).expect("key"));
        thread::spawn(move || loop {
            let v = a.as_ref().and_then(|x| r.tick(x));
            let _ = proxy.send_event(Msg::Tick(v, r.chain_id.clone()));
            let until = Instant::now() + POLL;
            while Instant::now() < until {
                if let Ok(n) = rx_addr.recv_timeout(Duration::from_millis(500)) { a = n; break; }
            }
        });
    }
    let mut cur_addr = addr.clone();
    let mut chain_id: Option<String> = None;
    let mut offered = nr::dir().join("offered").exists();
    let (mut warned, mut was_auto) = (false, false);

    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        if let tao::event::Event::NewEvents(tao::event::StartCause::Init) = event {
            tray = TrayIconBuilder::new().with_menu(Box::new(menu.clone())).with_tooltip("NADO").with_icon(drop_icon(true)).build().ok();
        }
        if let tao::event::Event::UserEvent(Msg::Tick(v, cid)) = &event {
            if cid.is_some() { chain_id = cid.clone(); }
            let l = line(v, cur_addr.is_some(), &w);
            status.set_text(&l);
            let live = v.as_ref().and_then(|v| v.secs).map(|s| s > 0).unwrap_or(false);
            if let Some(t) = &tray { let _ = t.set_tooltip(Some(format!("NADO · {l}"))); let _ = t.set_icon(Some(drop_icon(live))); }
            let k = v.as_ref().map(|v| v.kind.clone());
            allow.set_enabled(k == Some(Kind::NotAllowed));
            // THE ONE-TIME ALLOW OPENS BY ITSELF on first start — nobody should have to find a menu item to be renewed
            if k == Some(Kind::NotAllowed) && !offered {
                if let (Some(a), Some(c)) = (&cur_addr, &chain_id) {
                    if let Ok(u) = nr::offer_url(a, c, &keys) { let _ = open::that(u); offered = true; let _ = fs::write(nr::dir().join("offered"), "1"); }
                }
            }
            if k == Some(Kind::Auto) && !was_auto { notify(&w.t("autoT", &[]), &w.t("autoB", &[])); }
            was_auto = k == Some(Kind::Auto);
            if let Some(v) = v { if v.renewed { if let Some(s) = v.secs { notify(&w.t("renewedT", &[]), &w.t("renewedB", &[("t", human(s, &w))])); } } }
            // a reminder only where this computer cannot renew by itself (a Hello binding, a phone's identity)
            match v.as_ref().map(|v| (&v.kind, v.secs)) {
                Some((Kind::Hello | Kind::Phone | Kind::Other, Some(s))) if s > 0 && s <= WARN_SECS && !warned => {
                    warned = true; notify(&w.t("soonT", &[]), &w.t("soonB", &[("t", human(s, &w))]));
                }
                Some((_, Some(s))) if s > WARN_SECS => warned = false,
                _ => {}
            }
        }
        while let Ok(ev) = MenuEvent::receiver().try_recv() {
            if ev.id == open_w.id() { let _ = open::that(nr::WALLET); }
            else if ev.id == allow.id() {
                if let (Some(a), Some(c)) = (&cur_addr, &chain_id) { if let Ok(u) = nr::offer_url(a, c, &keys) { let _ = open::that(u); } }
            } else if ev.id == paste.id() {
                let got = arboard::Clipboard::new().ok().and_then(|mut c| c.get_text().ok()).map(|s| s.trim().to_string());
                match got.filter(|a| nr::valid(a)) {
                    Some(a) => { nr::save_addr(&a); cur_addr = Some(a.clone()); offered = false; let _ = tx_addr.send(Some(a)); status.set_text(&w.t("loading", &[])); }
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
    #[test]
    fn every_language_has_every_word() {
        let all: Value = serde_json::from_str(I18N).unwrap();
        let keys: Vec<String> = all["en"].as_object().unwrap().keys().cloned().collect();
        for l in ["en","cs","es","pt","fr","de","it","ru","zh","ja","ko","ar","hi","tr","id","vi","pl"] {
            for k in &keys { assert!(all[l][k].as_str().map(|s| !s.is_empty()).unwrap_or(false), "{l}:{k}"); }
        }
    }
    #[test]
    fn every_state_has_its_line() {
        let w = Words(serde_json::from_str::<Value>(I18N).unwrap()["en"].clone(), Value::Null);
        let v = |kind, secs| Some(View { secs, kind, renewed: false, refused: None });
        assert_eq!(line(&v(Kind::Auto, Some(86400 * 6 + 3600 * 21)), true, &w), "Collecting · 6d 21h left · renews by itself");
        assert!(line(&v(Kind::NotAllowed, Some(1)), true, &w).contains("allow it in the wallet"));
        assert!(line(&v(Kind::Hello, Some(1)), true, &w).contains("Windows Hello"));
        assert!(line(&None, false, &w).contains("Copy your address"));
    }
}

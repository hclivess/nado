//! A FAILED SIGN-UP OR RENEWAL REPORTS ITSELF, from the desktop app as from the wallet (#256; operator 2026-12-23: "we
//! need to send data on its own, no manual intervention"). The address, the step, the reason and the system go to the
//! home site's POST /signup_report (ops/signup_reports.py), and the next success goes too, so a tester is not asked for a
//! log. On by default; the menu's tick or `--reports off` stops it and drops what was waiting.
//! INVARIANTS (tests below and tests/test_the_desktop_app_reports_a_failed_sign_up_by_itself.py): never a key, a proof or
//! the owner's home folder; HTTPS to the home site only; a report that cannot be sent waits, in order, at most KEEP of
//! them; nothing here fails or changes a renewal.
use serde_json::{json, Value};
use std::{fs, path::Path, sync::Mutex};

const QUEUE: &str = "reports.json";
const FAILED: &str = "reports-failed";
const OFF: &str = "reports-off";
const KEEP: usize = 20;
static FILE: Mutex<()> = Mutex::new(());      // the queue file: the renewer and a chip run write from their own threads
static SENDING: Mutex<()> = Mutex::new(());   // one sender at a time, so a report never goes twice

/// What the site said to one report.
pub enum Answer { Taken, Refused, Later }

pub fn on() -> bool { on_at(&crate::dir()) }
fn on_at(d: &Path) -> bool { !d.join(OFF).exists() }
pub fn set(on: bool) { set_at(&crate::dir(), on) }
fn set_at(d: &Path, on: bool) {
    let _f = FILE.lock().unwrap_or_else(|e| e.into_inner());
    let _ = fs::create_dir_all(d);
    if on { let _ = fs::remove_file(d.join(OFF)); } else { let _ = fs::write(d.join(OFF), "1"); let _ = fs::remove_file(d.join(QUEUE)); }
}
fn queue(d: &Path) -> Vec<Value> {
    fs::read_to_string(d.join(QUEUE)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}
fn write(d: &Path, q: &[Value]) {
    if q.is_empty() { let _ = fs::remove_file(d.join(QUEUE)); } else { let _ = fs::write(d.join(QUEUE), json!(q).to_string()); }
}
/// One line, and the home folder (it names the person) as ~.
fn tidy(reason: &str, home: Option<&str>) -> String {
    let r = match home { Some(h) if h.len() > 3 => reason.replace(h, "~"), _ => reason.to_string() };
    r.chars().map(|c| if c.is_control() { ' ' } else { c }).filter(|c| !crate::bidi(c)).take(400).collect()
}
/// Keep one report. `stage` is one of ops/signup_reports.STAGES; "accepted" is kept only after a failure of this address.
pub fn push(d: &Path, addr: &str, stage: &str, reason: &str, fmt: &str) {
    let _f = FILE.lock().unwrap_or_else(|e| e.into_inner());
    if !on_at(d) || !crate::valid(addr) { return; }
    let failed = d.join(FAILED);
    if stage == "accepted" {
        if fs::read_to_string(&failed).ok().as_deref() != Some(addr) { return; }
        let _ = fs::remove_file(&failed);
    } else { let _ = fs::create_dir_all(d); let _ = fs::write(&failed, addr); }
    let home = std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).ok();
    let mut q = queue(d);
    q.push(json!({"address": addr, "stage": stage, "reason": tidy(reason, home.as_deref()), "fmt": fmt, "at": crate::now_unix() * 1000,
                  "os": format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
                  "browser": "NADO desktop app", "wallet": crate::attest::enrol::BUILD}));
    let cut = q.len().saturating_sub(KEEP);
    write(d, &q[cut..]);
}
/// Send what waits, oldest first; stops at the first one that must wait.
pub fn flush_with(d: &Path, send: impl Fn(&Value) -> Answer) {
    let Ok(_one) = SENDING.try_lock() else { return };
    for _ in 0..KEEP {
        if !on_at(d) { return; }
        let Some(first) = queue(d).into_iter().next() else { return };
        let mut body = first.clone();
        body["ago"] = json!(crate::now_unix().saturating_sub(first["at"].as_u64().unwrap_or(0) / 1000));
        if let Answer::Later = send(&body) { return; }
        let _f = FILE.lock().unwrap_or_else(|e| e.into_inner());
        let mut q = queue(d);
        if let Some(i) = q.iter().position(|x| *x == first) { q.remove(i); }
        write(d, &q);
    }
}
/// To the home site, over its HTTPS, and to no other relay: the line carries the owner's address.
pub fn flush(d: &Path) {
    if !d.join(QUEUE).exists() { return; }
    flush_with(d, |b| match crate::agent().post(&format!("{}signup_report", crate::WALLET)).send_json(b.clone()) {
        Ok(_) => Answer::Taken,
        Err(ureq::Error::Status(400, _)) => Answer::Refused,      // it will never be taken: do not hold the others up
        Err(_) => Answer::Later,
    });
}
/// How a chip run ended. The owner's own "no" to Windows' prompt is an answer, not a failure.
pub fn chip(addr: &str, r: &Result<(), String>) {
    let d = crate::dir();
    match r {
        Ok(()) => push(&d, addr, "accepted", "", "tpm"),
        Err(e) if e.contains(crate::attest::elevate::DECLINED) => return,
        Err(e) => push(&d, addr, "device", e, "tpm"),
    }
    flush(&d);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    static LOCK: Mutex<()> = Mutex::new(());      // SENDING is one per process, so the tests take turns
    fn addr() -> String { "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f".into() }
    fn folder(n: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("nado-renew-report-{n}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }
    #[test]
    fn a_failure_is_sent_then_the_success_after_it_and_a_quiet_success_never() {
        let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (d, a, sent) = (folder("order"), addr(), RefCell::new(Vec::<Value>::new()));
        let take = |b: &Value| { sent.borrow_mut().push(b.clone()); Answer::Taken };
        push(&d, &a, "accepted", "", "renew");
        flush_with(&d, take);
        assert!(sent.borrow().is_empty(), "an ordinary renewal sends nothing");
        push(&d, &a, "renew", "first", "renew");
        flush_with(&d, |_| Answer::Later);                                    // offline
        push(&d, &a, "expired", "second", "renew");
        push(&d, &a, "accepted", "", "renew");
        push(&d, &a, "accepted", "", "renew");
        flush_with(&d, take);
        let s: Vec<String> = sent.borrow().iter().map(|b| format!("{}:{}", b["stage"].as_str().unwrap(), b["reason"].as_str().unwrap())).collect();
        assert_eq!(s, ["renew:first", "expired:second", "accepted:"], "they wait offline and go later, in order, the success once");
        assert!(queue(&d).is_empty() && !d.join(QUEUE).exists(), "nothing is left behind");
        let _ = fs::remove_dir_all(&d);
    }
    #[test]
    fn switched_off_nothing_waits_and_nothing_is_sent() {
        let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (d, a) = (folder("off"), addr());
        push(&d, &a, "device", "x", "tpm");
        set_at(&d, false);
        assert!(queue(&d).is_empty(), "what waited is dropped");
        push(&d, &a, "device", "y", "tpm");
        flush_with(&d, |_| panic!("sent while off"));
        set_at(&d, true);
        assert!(on_at(&d) && queue(&d).is_empty());
        let _ = fs::remove_dir_all(&d);
    }
    #[test]
    fn a_refused_report_is_let_go_and_the_list_is_bounded() {
        let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (d, a) = (folder("bound"), addr());
        for i in 0..KEEP + 5 { push(&d, &a, "renew", &format!("n{i}"), "renew"); }
        let q = queue(&d);
        assert_eq!((q.len(), q[0]["reason"].as_str()), (KEEP, Some("n5")), "the newest stay");
        flush_with(&d, |_| Answer::Refused);
        assert!(queue(&d).is_empty());
        let _ = fs::remove_dir_all(&d);
    }
    #[test]
    fn a_reason_is_one_line_and_never_names_the_owners_home() {
        assert_eq!(tidy("cannot open C:\\Users\\Ann\\x\r\nnow\u{202e}", Some("C:\\Users\\Ann")), "cannot open ~\\x  now");
        assert_eq!(tidy(&"x".repeat(999), None).len(), 400);
    }
}

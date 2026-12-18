//! THE ONE CHIP STEP WINDOWS KEEPS FOR ADMINISTRATORS, run in a short elevated copy of this program.
//!
//! Windows' TPM Base Services refuses TPM2_ActivateCredential to a process that is not elevated
//! (TPM_E_COMMAND_BLOCKED, 0x80280400) on a default install. Measured on a tester's PC, 2026-12-18: the same build
//! failed unelevated three times and finished the whole enrolment when started as administrator. Every other chip
//! command (reading the endorsement chain, deriving the attestation key, the certify) works unelevated, so only this
//! step is lifted, and only when the chip has refused it:
//!
//!   parent (the tray, unelevated)              child (this same exe, after ONE Windows prompt)
//!   creates a pipe with a random name   --->   `--chip-open <attempt> <pipe> <blob:seed>...`
//!                                              re-derives the endorsement and attestation keys from their fixed
//!                                              templates, opens each challenge, writes the secrets to the pipe, exits
//!
//! WHAT THE ELEVATED CHILD MAY DO, and every line of `child_main` keeps to it (INVARIANT):
//!   * no network, no key, no config, no log, no file: it writes ONLY to the pipe its parent created;
//!   * its arguments are refused unless every one is well-formed and small (parse_child_args), and nothing in them
//!     names a path: the pipe name is a fixed prefix plus 32 hex digits;
//!   * it opens the pipe for identification only (SECURITY_IDENTIFICATION), so the unelevated end can never act
//!     with the elevated token;
//!   * it opens only credentials made for THIS program's attestation key (the TPM checks the key's name inside the
//!     credential), which is exactly the step the enrolment needs and nothing wider.
//! Why not a file for the answer: an elevated process writing to a path in the user's folder can be pointed at a
//! system file through a link the user's own processes planted. The pipe is created by the parent and named at random.

/// The hidden argument that starts the elevated child. Every binary that embeds the enrolment checks for it FIRST,
/// before it reads a config or makes a key (nado-tray main, nado-tpm-attest main).
pub const CHILD_ARG: &str = "--chip-open";
/// What a refused Windows prompt ends a run with. The tray does not retry a run that ends this way: the owner said no.
pub const DECLINED: &str = "Windows did not allow the chip step";
const PIPE_PREFIX: &str = "nado-chip-";
const MAX_ROWS: usize = 32;
const MAX_FIELD: usize = 1024;

/// Is `e` the chip refusing ActivateCredential to an unelevated process (TBS TPM_E_COMMAND_BLOCKED)?
pub fn blocked_for_user(e: &str) -> bool { e.contains("0x80280400") }

/// The child's arguments, after CHILD_ARG: attempt, pipe name, one `blobhex:seedhex` per challenge (already in the
/// consensus order; the child does not reorder). Everything is checked; anything else is refused.
pub fn parse_child_args(a: &[String]) -> Result<(u32, String, Vec<(Vec<u8>, Vec<u8>)>), String> {
    if a.len() < 3 || a.len() > 2 + MAX_ROWS { return Err("wrong number of arguments".into()); }
    let attempt: u32 = a[0].parse().map_err(|_| "bad attempt")?;
    if attempt > 1000 { return Err("bad attempt".into()); }
    if !pipe_name_ok(&a[1]) { return Err("bad pipe name".into()); }
    let mut rows = Vec::new();
    for r in &a[2..] {
        let (b, s) = r.split_once(':').ok_or("bad row")?;
        let (b, s) = (unhex(b).ok_or("bad row")?, unhex(s).ok_or("bad row")?);
        if b.is_empty() || s.is_empty() || b.len() > MAX_FIELD || s.len() > MAX_FIELD { return Err("bad row".into()); }
        rows.push((b, s));
    }
    Ok((attempt, a[1].clone(), rows))
}

/// The arguments the parent passes (the inverse of parse_child_args).
pub fn child_args(attempt: u32, pipe: &str, rows: &[(Vec<u8>, Vec<u8>)]) -> Vec<String> {
    let mut v = vec![CHILD_ARG.to_string(), attempt.to_string(), pipe.to_string()];
    v.extend(rows.iter().map(|(b, s)| format!("{}:{}", hex(b), hex(s))));
    v
}

pub fn pipe_name_ok(p: &str) -> bool {
    p.strip_prefix(PIPE_PREFIX).map(|h| h.len() == 32 && h.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'))).unwrap_or(false)
}

pub fn new_pipe_name() -> String {
    let mut r = [0u8; 16];
    crate::rand_bytes(&mut r);
    format!("{PIPE_PREFIX}{}", hex(&r))
}

/// What the child writes: `ok <hex>` or `err <reason>`, one line.
pub fn reply(r: &Result<Vec<u8>, String>) -> String {
    match r { Ok(s) => format!("ok {}\n", hex(s)), Err(e) => format!("err {}\n", e.replace('\n', " ")) }
}
/// What the parent reads back. Silence (a child that ended without writing) is an error, never an empty secret.
pub fn parse_reply(s: &str) -> Result<Vec<u8>, String> {
    let s = s.trim_end();
    if let Some(h) = s.strip_prefix("ok ") { return unhex(h).filter(|v| !v.is_empty()).ok_or_else(|| "the administrator step sent a malformed answer".into()); }
    if let Some(e) = s.strip_prefix("err ") { return Err(e.chars().take(300).collect()); }
    Err("the administrator step ended without an answer".into())
}

fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 || !s.bytes().all(|c| c.is_ascii_hexdigit()) { return None; }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok()).collect()
}

/// Call first in main(). `Some(code)` = this process was the elevated child and has finished; exit with it.
pub fn child_main(args: &[String]) -> Option<i32> {
    // SYSTEM32 ONLY, FOR EVERY START OF EITHER EXE (2026-12-19 review of 2.3.21): this exe runs from wherever it was
    // downloaded, and since 2.3.21 a copy of it runs as administrator. A DLL planted beside it in Downloads would load
    // into that copy. The static imports are pinned by /DEPENDENTLOADFLAG:0x800 (build.rs); this pins every load after.
    // INVARIANT: child_main is the first line of both mains, so this runs before anything can load a library.
    #[cfg(windows)]
    sys::system32_only();
    if args.get(1).map(String::as_str) != Some(CHILD_ARG) { return None; }
    #[cfg(windows)]
    {
        let (attempt, pipe, rows) = match parse_child_args(&args[2..]) { Ok(v) => v, Err(_) => return Some(2) };
        let r = (|| -> Result<Vec<u8>, String> {
            let mut chip = crate::chip::open()?;
            let mut out = Vec::new();
            for (b, s) in &rows { out.extend_from_slice(&chip.activate_credential_for(attempt, b, s)?); }
            Ok(out)
        })();
        Some(if sys::write_pipe(&pipe, reply(&r).as_bytes()) { 0 } else { 3 })
    }
    #[cfg(not(windows))]
    Some(2)
}

/// Open the challenges in an elevated copy of this program (one Windows prompt). Rows in the consensus order.
#[cfg(windows)]
pub fn activate_elevated(attempt: u32, rows: &[(Vec<u8>, Vec<u8>)]) -> Result<Vec<u8>, String> {
    let pipe = new_pipe_name();
    let args = child_args(attempt, &pipe, rows);
    let text = sys::run_elevated(&pipe, &args[..])?;
    parse_reply(&text)
}

#[cfg(windows)]
mod sys {
    #![allow(non_snake_case, non_camel_case_types)]
    use std::ffi::c_void;
    type HANDLE = *mut c_void;
    const INVALID: isize = -1;
    const PIPE_ACCESS_INBOUND: u32 = 0x1;
    const FILE_FLAG_FIRST_PIPE_INSTANCE: u32 = 0x0008_0000;
    const PIPE_REJECT_REMOTE_CLIENTS: u32 = 0x8;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const OPEN_EXISTING: u32 = 3;
    const SECURITY_SQOS_PRESENT: u32 = 0x0010_0000;
    const SECURITY_IDENTIFICATION: u32 = 0x0001_0000;
    const SEE_MASK_NOCLOSEPROCESS: u32 = 0x40;
    const SEE_MASK_NOASYNC: u32 = 0x100;
    const INFINITE: u32 = 0xFFFF_FFFF;
    const ERROR_CANCELLED: u32 = 1223;

    #[repr(C)]
    struct SHELLEXECUTEINFOW {
        cbSize: u32, fMask: u32, hwnd: HANDLE, lpVerb: *const u16, lpFile: *const u16, lpParameters: *const u16,
        lpDirectory: *const u16, nShow: i32, hInstApp: HANDLE, lpIDList: *mut c_void, lpClass: *const u16,
        hkeyClass: HANDLE, dwHotKey: u32, hIconOrMonitor: HANDLE, hProcess: HANDLE,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateNamedPipeW(name: *const u16, open: u32, mode: u32, max: u32, out: u32, inb: u32, timeout: u32, sa: *const c_void) -> HANDLE;
        fn ConnectNamedPipe(h: HANDLE, ov: *mut c_void) -> i32;
        fn CreateFileW(name: *const u16, access: u32, share: u32, sa: *const c_void, disp: u32, flags: u32, tmpl: HANDLE) -> HANDLE;
        fn ReadFile(h: HANDLE, buf: *mut u8, n: u32, got: *mut u32, ov: *mut c_void) -> i32;
        fn WriteFile(h: HANDLE, buf: *const u8, n: u32, put: *mut u32, ov: *mut c_void) -> i32;
        fn CloseHandle(h: HANDLE) -> i32;
        fn WaitForSingleObject(h: HANDLE, ms: u32) -> u32;
        fn GetLastError() -> u32;
    }
    #[link(name = "shell32")]
    extern "system" { fn ShellExecuteExW(i: *mut SHELLEXECUTEINFOW) -> i32; }
    #[link(name = "kernel32")]
    extern "system" { fn SetDefaultDllDirectories(flags: u32) -> i32; }

    /// Every later LoadLibrary searches System32 and nowhere else (LOAD_LIBRARY_SEARCH_SYSTEM32), so a DLL beside the
    /// download is never picked up. See child_main for why this is first.
    pub fn system32_only() { unsafe { SetDefaultDllDirectories(crate::win::LOAD_LIBRARY_SEARCH_SYSTEM32); } }

    fn w(s: &str) -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() }
    fn path(pipe: &str) -> Vec<u16> { w(&format!(r"\\.\pipe\{pipe}")) }
    fn bad(h: HANDLE) -> bool { h.is_null() || h as isize == INVALID }

    /// The child's only output. Identification-level: the pipe's owner cannot impersonate the elevated token.
    pub fn write_pipe(pipe: &str, data: &[u8]) -> bool {
        unsafe {
            let h = CreateFileW(path(pipe).as_ptr(), GENERIC_WRITE, 0, std::ptr::null(), OPEN_EXISTING,
                                SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, std::ptr::null_mut());
            if bad(h) { return false; }
            let mut put = 0u32;
            let ok = WriteFile(h, data.as_ptr(), data.len() as u32, &mut put, std::ptr::null_mut()) != 0 && put as usize == data.len();
            CloseHandle(h);
            ok
        }
    }

    /// Start this exe elevated with `args`, wait for it, and return what it wrote to `pipe`.
    pub fn run_elevated(pipe: &str, args: &[String]) -> Result<String, String> {
        let exe = std::env::current_exe().map_err(|e| format!("cannot find this program: {e}"))?;
        unsafe {
            // FIRST_PIPE_INSTANCE + one instance: no other process can own this name, and the first writer is the only one
            let h = CreateNamedPipeW(path(pipe).as_ptr(), PIPE_ACCESS_INBOUND | FILE_FLAG_FIRST_PIPE_INSTANCE,
                                     PIPE_REJECT_REMOTE_CLIENTS, 1, 0, 65536, 0, std::ptr::null());
            if bad(h) { return Err(format!("could not prepare the administrator step ({})", GetLastError())); }
            let hv = h as usize;
            let reader = std::thread::spawn(move || {
                let h = hv as HANDLE;
                ConnectNamedPipe(h, std::ptr::null_mut());          // returns at once if the child is already connected
                let mut out = Vec::new();
                let mut buf = [0u8; 4096];
                loop {
                    let mut got = 0u32;
                    if ReadFile(h, buf.as_mut_ptr(), buf.len() as u32, &mut got, std::ptr::null_mut()) == 0 || got == 0 { break; }
                    out.extend_from_slice(&buf[..got as usize]);
                    if out.len() > 1 << 20 { break; }
                }
                out
            });
            let (verb, file) = (w("runas"), w(&exe.to_string_lossy()));
            let params = w(&args.join(" "));                         // hex and fixed words only: nothing to quote
            let mut i: SHELLEXECUTEINFOW = std::mem::zeroed();
            i.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
            i.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
            i.lpVerb = verb.as_ptr();
            i.lpFile = file.as_ptr();
            i.lpParameters = params.as_ptr();
            i.nShow = 0;                                             // SW_HIDE: the child has no window
            let started = ShellExecuteExW(&mut i) != 0;
            let err = if started { 0 } else { GetLastError() };
            if started && !i.hProcess.is_null() {
                WaitForSingleObject(i.hProcess, INFINITE);
                CloseHandle(i.hProcess);
            }
            // A CHILD THAT NEVER CONNECTED leaves the reader waiting for a client: connect and close to release it.
            // If the child did connect, this one is refused (one instance) and changes nothing.
            let c = CreateFileW(path(pipe).as_ptr(), GENERIC_WRITE, 0, std::ptr::null(), OPEN_EXISTING,
                                SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, std::ptr::null_mut());
            if !bad(c) { CloseHandle(c); }
            let out = reader.join().unwrap_or_default();
            CloseHandle(h);
            if !started {
                return Err(if err == ERROR_CANCELLED { format!("{}: the prompt was declined.", super::DECLINED) }
                           else { format!("{} (error {err}).", super::DECLINED) });
            }
            Ok(String::from_utf8_lossy(&out).into_owned())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(v: &[&str]) -> Vec<String> { v.iter().map(|x| x.to_string()).collect() }

    #[test]
    fn the_childs_arguments_round_trip_and_anything_else_is_refused() {
        let rows = vec![(vec![1u8, 2, 3], vec![9u8; 256]), (vec![7u8; 70], vec![8u8; 256])];
        let p = new_pipe_name();
        let a = child_args(4, &p, &rows);
        assert_eq!(a[0], CHILD_ARG);
        assert_eq!(parse_child_args(&a[1..]).unwrap(), (4, p.clone(), rows));
        for bad in [
            s(&["4", &p]),                                             // no challenge
            s(&["x", &p, "01:02"]),                                    // attempt not a number
            s(&["4", "nado-chip-..\\..\\x", "01:02"]),                // a path in the pipe name
            s(&["4", r"\\.\pipe\nado-chip-00", "01:02"]),             // a full pipe path
            s(&["4", &format!("{p}0"), "01:02"]),                      // wrong length
            s(&["4", &p.to_uppercase(), "01:02"]),                     // not the canonical name
            s(&["4", &p, "0102"]),                                     // no separator
            s(&["4", &p, "01:0"]),                                     // odd hex
            s(&["4", &p, ":02"]),                                      // empty blob
            s(&["4", &p, &format!("01:{}", "00".repeat(MAX_FIELD + 1))]),
        ] { assert!(parse_child_args(&bad).is_err(), "{bad:?}"); }
        let many: Vec<String> = ["4".to_string(), p.clone()].into_iter().chain((0..MAX_ROWS + 1).map(|_| "01:02".to_string())).collect();
        assert!(parse_child_args(&many).is_err());
    }

    #[test]
    fn a_silent_or_failed_child_is_an_error_never_an_empty_secret() {
        assert_eq!(parse_reply(&reply(&Ok(vec![0xab; 64]))).unwrap(), vec![0xab; 64]);
        assert_eq!(parse_reply(&reply(&Err("ActivateCredential (0x1)\nmore".into()))).unwrap_err(), "ActivateCredential (0x1) more");
        assert!(parse_reply("").is_err());
        assert!(parse_reply("ok \n").is_err());
        assert!(parse_reply("ok zz\n").is_err());
        assert!(parse_reply("anything").is_err());
    }

    #[test]
    fn only_the_blocked_command_code_asks_for_administrator() {
        assert!(blocked_for_user("ActivateCredential (0x80280400)"));
        assert!(!blocked_for_user("ActivateCredential (0x00000922)"));
    }

    #[test]
    fn a_process_without_the_hidden_argument_is_not_the_child() {
        assert_eq!(child_main(&s(&["nado-tray"])), None);
        assert_eq!(child_main(&s(&["nado-tray", "--status"])), None);
    }
}

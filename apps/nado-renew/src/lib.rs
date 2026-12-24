//! THE RENEWER — one core for everything that keeps a NADO identity present on someone's behalf (doc/renewal.md).
//!
//! A lease ends unless the identity renews it. A NODE renews itself because it holds its own identity's key
//! (ops/node_attest). A person's identity lives in their wallet, whose key no other program may hold (CLAUDE.md rule 8),
//! so a renewer makes a key of its OWN and the wallet installs it once as the account's RENEW-ONLY key (protocol.py
//! "A RENEW-ONLY KEY", RENEW_KEY_HEIGHT). The chain lets that key sign one thing: this account's `register` renewing the
//! device it is already bound to, naming no referrer (transaction_ops.renew_scope). It cannot spend, change the account's
//! keys, or move the identity to another device.
//!
//! This crate is the whole client side of that, used by the headless `nado-renew` command and the tray app
//! (apps/nado-tray); the Android app ports it (apps/nado-android, pinned to the same rules by its own tests):
//!   - `Renewer::tick` reads the chain for one address and renews when due and allowed;
//!   - `kind` says which way the identity renews — by itself, after the wallet allows it, with a Hello confirmation, on a phone;
//!   - `renewal` builds and signs the statement-free `register` a permanent binding renews with;
//!   - `offer_url` is the one-time hand-off: the wallet opens with this key and its proof of possession.
use std::{fs, path::PathBuf, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
pub use nado_tpm_attest::tx;
/// The TPM chip enrolment (the old standalone helper), for the one app that proves a PC's chip too (apps/nado-tray).
pub use nado_tpm_attest as attest;
use serde_json::{json, Map, Value};
/// A failed sign-up or renewal is sent to the home site by itself, with an off switch.
pub mod report;

pub const WALLET: &str = "https://get.nadochain.com/";
pub const MARGIN: i64 = 30;           // static/interface.js REG_TARGET_MARGIN (<= POSW_ANCHOR_OFFSET, 150)
/// Tries again after a refused or unreachable renewal: 2, 5, 15, 30 minutes, then hourly — the Android app's
/// Plan.BACKOFF_MIN (#248), so every face of the renewer waits the same way and none spins.
pub const BACKOFF_MIN: [u64; 5] = [2, 5, 15, 30, 60];
pub fn backoff_secs(fails: u32) -> u64 { BACKOFF_MIN[(fails.max(1).min(BACKOFF_MIN.len() as u32) - 1) as usize] * 60 }

// ---- THE RHYTHM: WHEN IT RENEWS (the operator, 2026-12-15: "add manual renewal, pick renewal frequency, have retries" —
// "ACROSS THE BOARD": the Android app had them in 1.1.0 and the desktop app did not). The same plan as the phone's
// Plan.java, over the node's own fidelity rule (protocol.fidelity_step): a renewal earns fidelity once per
// FIDELITY_MIN_GAP_EPOCHS since the last, so EARLY renews at the first multiple of that gap at or past half the lease —
// fidelity at the fastest rate the rule allows, and the most time for retries. STANDARD is the wallet's 80 %, LATE 90 %.
/// protocol.FIDELITY_MIN_GAP_EPOCHS — tests/test_every_renewer_renews_on_a_tap_on_its_rhythm_and_tries_again.py pins it.
pub const MIN_GAP: i64 = 192;
pub const EARLY: u8 = 0;
pub const STANDARD: u8 = 1;
pub const LATE: u8 = 2;
pub const RHYTHMS: [&str; 3] = ["early", "standard", "late"];
pub fn load_rhythm() -> u8 {
    fs::read_to_string(dir().join("rhythm")).ok().and_then(|s| RHYTHMS.iter().position(|r| *r == s.trim())).map(|i| i as u8).unwrap_or(EARLY)
}
pub fn save_rhythm(r: u8) { let _ = fs::create_dir_all(dir()); let _ = fs::write(dir().join("rhythm"), RHYTHMS[(r as usize).min(2)]); }
/// Epochs after the last renewal at which `rhythm` renews a lease of `lease` epochs. Always inside the lease.
pub fn gap(rhythm: u8, lease: i64) -> i64 {
    let g = match rhythm { LATE => lease * 9 / 10, STANDARD => lease * 8 / 10, _ => MIN_GAP.max((lease / 2) / MIN_GAP * MIN_GAP) };
    g.max(MIN_GAP.min(lease - 1)).min(lease - 1)
}
fn lease_of(acc: &Value) -> i64 { acc["devbind"]["lease_epochs"].as_i64().filter(|n| *n > 0).unwrap_or(360) }
fn block_time(ms: &Value) -> i64 { ms["block_time"].as_i64().filter(|n| *n > 0).unwrap_or(6) }
/// Epochs since the last renewal, None when unknown.
fn since(acc: &Value, ms: &Value) -> Option<i64> {
    let reg = acc["reg_epoch"].as_i64().filter(|r| *r >= 0)?;
    Some(ms["epoch"].as_i64()? - reg)
}

// ---- what is stored: the address, and this renewer's own key -----------------------------------------------------------
// NEVER THE TEMP DIRECTORY. With no config dir this fell back to temp_dir, which on Linux is /tmp: shared by every
// account, so another user could create /tmp/nado-renew first and hand this renewer an address or a key of their choosing.
// INVARIANT: the key directory is under the user's own home (config dir, else home), else the working directory.
pub fn dir() -> PathBuf {
    dirs::config_dir().or_else(dirs::home_dir).unwrap_or_else(|| PathBuf::from(".")).join("nado-renew")
}
pub fn load_addr() -> Option<String> { fs::read_to_string(dir().join("address")).ok().map(|s| s.trim().to_string()).filter(|a| valid(a)) }
pub fn save_addr(a: &str) { let _ = fs::create_dir_all(dir()); let _ = fs::write(dir().join("address"), a); }
// ---- THIS RENEWER'S KEY, OF ANY OFFERED SCHEME ------------------------------------------------------------------------
// The operator, 2026-12-14: "ML-DSA-44 is nice but we need to support all schemes, and will be probably stepping away from
// ML-DSA-44". A renew-only key is an auth key like any other ([alg, pubkey] in the config from SIG_SCHEME_KEYS_HEIGHT; its
// renewal a `register` from SIG_EVERYWHERE_HEIGHT), so every scheme the chain offers works here: ML-DSA-44 through this
// crate's tx::Keys, the others through the node's own native/pqsig (the same keygen from the same 32-byte seed, so a
// seed is one key everywhere). tests/test_a_renew_key_renews_its_own_device_and_nothing_else.py runs one of each scheme
// through the node's validation; renew_key_vectors.json pins this crate's output against the node's verify.
/// The scheme a NEW renewer key is made with — the one new wallets are made with (the hash-based SLH-DSA-128f). A key
/// already stored keeps its scheme: installed renewers never need a second Allow.
pub const RENEW_SCHEME: &str = "slhdsa128f";
/// The schemes a renewer key may be (protocol.py SIG_SCHEMES_OFFERED).
pub const SCHEMES: [&str; 5] = ["mldsa44", "mldsa65", "mldsa87", "slhdsa128s", "slhdsa128f"];
fn pqsig_id(alg: &str) -> Option<u32> {
    match alg {
        "mldsa65" => Some(nado_pqsig::ALG_MLDSA65), "mldsa87" => Some(nado_pqsig::ALG_MLDSA87),
        "slhdsa128s" => Some(nado_pqsig::ALG_SLHDSA128S), "slhdsa128f" => Some(nado_pqsig::ALG_SLHDSA128F), _ => None,
    }
}
pub struct RenewKey { pub alg: String, pub seed: [u8; 32], pub public_key: String, sk: Vec<u8> }
impl RenewKey {
    pub fn from_seed(alg: &str, seed: [u8; 32]) -> Result<Self, String> {
        if alg == "mldsa44" {
            let k = tx::Keys::from_seed_hex(&tx::hex(&seed))?;
            return Ok(RenewKey { alg: alg.into(), seed, public_key: k.public_key, sk: vec![] });
        }
        let id = pqsig_id(alg).ok_or_else(|| format!("unknown scheme {alg}"))?;
        let (pk, sk) = nado_pqsig::keygen(id, &seed).ok_or("keygen")?;
        Ok(RenewKey { alg: alg.into(), seed, public_key: tx::hex(&pk), sk })
    }
    /// What is stored: `<alg>:<seed hex>`; a bare seed (every renewer made before 2026-12-14) is ML-DSA-44.
    pub fn parse(stored: &str) -> Result<Self, String> {
        let (alg, hex) = stored.trim().split_once(':').unwrap_or(("mldsa44", stored.trim()));
        let b = tx::unhex(hex)?;
        let seed: [u8; 32] = b.as_slice().try_into().map_err(|_| "a renewer seed is 32 bytes".to_string())?;
        Self::from_seed(alg, seed)
    }
    pub fn stored(&self) -> String { format!("{}:{}", self.alg, tx::hex(&self.seed)) }
    /// A signature over raw bytes, as the chain verifies it (FIPS 204 / 205 internal mode, hedged).
    pub fn sign(&self, msg: &[u8]) -> Result<String, String> {
        if self.alg == "mldsa44" { return tx::Keys::from_seed_hex(&tx::hex(&self.seed))?.sign_txid(&tx::hex(msg)); }
        let mut rnd = [0u8; 32];
        nado_tpm_attest::rand_bytes(&mut rnd);
        nado_pqsig::sign(pqsig_id(&self.alg).ok_or("scheme")?, &self.sk, msg, &rnd).map(|s| tx::hex(&s)).ok_or_else(|| "sign".into())
    }
    /// How an auth config names this key (ops/auth_ops.key_pair): a bare pubkey for ML-DSA-44, [alg, pubkey] otherwise.
    pub fn cfg_key(&self) -> Value { if self.alg == "mldsa44" { json!(self.public_key) } else { json!([self.alg, self.public_key]) } }
    /// One signature entry over a txid (transaction_ops._signature_entry): `alg` only for a scheme other than ML-DSA-44.
    pub fn entry(&self, txid: &str) -> Result<Value, String> {
        let mut e = json!({"public_key": self.public_key, "signature": self.sign(&tx::unhex(txid)?)?});
        if self.alg != "mldsa44" { e["alg"] = json!(self.alg); }
        Ok(e)
    }
}
/// THIS RENEWER'S OWN KEY — made here, never the wallet's, readable by this user only. Installed by a wallet, it renews
/// that account's bound device and nothing else. A key already stored is kept, whatever its scheme.
/// THE ALLOWED KEY IS NEVER QUIETLY REPLACED (2026-12-17 third review): a key file that could not be READ (locked, a
/// permission, a busy disk) used to be overwritten with a new key, and the renewer then signed with a key the chain had
/// never allowed until the owner allowed it again. Now a read failure other than "not there" is an error (the next look
/// tries again), and only a file that is there but is not a key is moved aside, kept, before a new one is made.
/// INVARIANT: here and in the phone's Auto.key (Vault.Gone or an unparseable seed only).
pub fn renew_keys() -> Result<RenewKey, String> {
    renew_keys_at(&dir())
}
fn renew_keys_at(d: &std::path::Path) -> Result<RenewKey, String> {
    let p = d.join("renew-key");
    match fs::read_to_string(&p) {
        Ok(s) => match RenewKey::parse(&s) {
            Ok(k) => return Ok(k),
            Err(_) => {
                let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
                fs::rename(&p, d.join(format!("renew-key.unreadable-{t}"))).map_err(|e| format!("renew key unreadable and kept: {e}"))?;
            }
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(format!("the renew key could not be read ({e}); it is kept and read again next time")),
    }
    let mut seed = [0u8; 32];
    nado_tpm_attest::rand_bytes(&mut seed);
    let k = RenewKey::from_seed(RENEW_SCHEME, seed)?;
    fs::create_dir_all(d).map_err(|e| e.to_string())?;
    write_private(&p, &k.stored())?;
    Ok(k)
}
/// Written beside, made owner-only, then renamed over: a crash mid-write leaves the old file whole, and the file is 0600
/// even when one with looser bits was there before (mode() applies only to a file it CREATES — 2026-12-17 third review).
fn write_private(p: &std::path::Path, s: &str) -> Result<(), String> {
    let tmp = p.with_extension("new");
    let _ = fs::remove_file(&tmp);
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let mut f = fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&tmp).map_err(|e| e.to_string())?;
        f.set_permissions(fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
        f.write_all(s.as_bytes()).and_then(|_| f.sync_all()).map_err(|e| e.to_string())?;
    }
    #[cfg(not(unix))]
    fs::write(&tmp, s).map_err(|e| e.to_string())?;
    fs::rename(&tmp, p).map_err(|e| e.to_string())
}
/// An address is 50 hex characters (protocol.ADDRESS_LENGTH). ONLY THAT FORM (a tester, 2026-12-18): the "ndo" + 45 form
/// retired at alphanet-14 was still accepted here, so one typed in was taken, never found on the chain, and the renewer
/// waited on it for ever. INVARIANT: the phone's Lease.valid is the twin; tests/test_every_page_accepts_the_address_the_wallet_shows.py
/// pins both.
pub fn valid(a: &str) -> bool {
    a.len() == 50 && a.chars().all(|c| c.is_ascii_hexdigit())
}

// ---- the chain, through more than one door ---------------------------------------------------------------------------
// ONE ADDRESS WAS ONE POINT OF FAILURE (the operator, 2026-12-16: "the apps are bound to the website or are they sending
// data to nodes globally? something to think about in terms of resilience"). Up to 2.1.2 every read and every renewal
// went to get.nadochain.com alone: that name out of reach (DNS, Cloudflare, the one relay behind it) and every desktop
// and phone renewer stopped together while the leases ran out on schedule. Now:
//   - each look reads /status from the first TWO seeds that answer on one chain and reads the rest of that look from
//     the one further along, because a relay frozen at an old tip is the other way a single door fails;
//   - a relay that goes quiet mid-look hands the call to the next one that answers;
//   - a renewal is posted to both, so one relay that drops it does not cost the epoch;
//   - the nodes a relay lists at /relays are remembered on disk and asked ONLY WHEN NO SEED ANSWERS: a node nobody
//     vetted can stand in for a fleet that is out of reach, but it never outvotes the fleet's own answer.
// The plain-HTTP seeds carry nothing secret. The reads are public, the renewal is signed, and the renew-only key can
// sign nothing but this account's renewal (protocol.py "A RENEW-ONLY KEY"). The Android app keeps the same list and
// rule (apps/nado-android Relays.java); tests/test_the_renewers_reach_the_chain_through_more_than_one_relay.py pins both.
pub const SEEDS: [&str; 6] = [
    "https://get.nadochain.com",
    "http://185.184.192.210:9173",
    "http://89.143.197.26:9173",
    "http://89.143.197.28:9173",
    "http://185.100.232.131:9173",
    "http://38.242.201.206:9173",   // the node behind get.nadochain.com: last, so the second opinion is another node
];
const FOUND_MAX: usize = 16;
const FOUND_TTL: Duration = Duration::from_secs(6 * 3600);
fn agent() -> ureq::Agent {
    #[cfg(windows)]
    { ureq::AgentBuilder::new().tls_connector(std::sync::Arc::new(native_tls::TlsConnector::new().expect("tls"))).timeout_connect(Duration::from_secs(8)).timeout(Duration::from_secs(20)).redirects(0).resolver(resolve_public).build() }
    // NO REDIRECTS (2026-12-17 third review): a relay's 30x could hand a read on to an address of its choosing, an
    // HTTPS look among them to plain HTTP. INVARIANT: redirects(0) in both arms; the phone's Relays turns them off too.
    #[cfg(not(windows))]
    { ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(8)).timeout(Duration::from_secs(20)).redirects(0).resolver(resolve_public).build() }
}
/// THE PUBLIC-ADDRESS CHECK HAPPENS AT CONNECT, NOT ONLY AT LEARN (2026-12-19 review): public_relay judged a learned
/// relay's name once, when /relays listed it, and every later request resolved the name again, so a name answering a
/// public address then and 192.168.x.x now (DNS rebinding) sent this renewer into its owner's own network. This is the
/// agent's ONLY resolution, so the addresses judged here are the addresses connected to: a host that is not a seed keeps
/// its public addresses and nothing else. INVARIANT: both agent() arms install it; the phone's Relays.found re-checks.
fn resolve_public(netloc: &str) -> std::io::Result<Vec<std::net::SocketAddr>> {
    use std::net::ToSocketAddrs;
    let all: Vec<std::net::SocketAddr> = netloc.to_socket_addrs()?.collect();
    // a seed is matched by host AND port: one host may serve a seed on one port and anything at all on another
    let (host, port) = netloc.rsplit_once(':').unwrap_or((netloc, ""));
    let host = host.trim_start_matches('[').trim_end_matches(']');
    let seed = seeds().iter().any(|s| {
        let Some((scheme, rest)) = s.split_once("://") else { return false };
        let auth = rest.split(['/', '?', '#']).next().unwrap_or("");
        let dflt = if scheme == "https" { "443" } else { "80" };
        let (h, p) = if let Some(r) = auth.strip_prefix('[') {
            let (h, t) = r.split_once(']').unwrap_or((r, ""));
            (h, t.strip_prefix(':').unwrap_or(dflt))
        } else { auth.rsplit_once(':').unwrap_or((auth, dflt)) };
        h.eq_ignore_ascii_case(host) && p == port
    });
    if seed { return Ok(all); }
    #[cfg(test)]
    let loop_ok = TEST_LOOPBACK_RELAYS.with(|c| c.get());
    #[cfg(not(test))]
    let loop_ok = false;
    let ok: Vec<_> = all.into_iter().filter(|a| crate::attest::http::is_public(a.ip()) || (loop_ok && a.ip().is_loopback())).collect();
    if ok.is_empty() { return Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, "not a public address")); }
    Ok(ok)
}
/// THE CHIP ENROLMENT'S TLS (2026-12-18 app review): attest has no TLS stack, so its run spoke plain HTTP to every relay.
/// This lends it the renewals' own agent (redirects off, so an https read is never handed on to plain HTTP), body capped
/// at attest's MAX_REPLY. The tray installs it before any chip run. INVARIANT: only an https:// URL goes through here.
fn tls_request(method: &str, url: &str, body: Option<&str>) -> Result<(u16, Vec<u8>), String> {
    use std::io::Read;
    if !url.starts_with("https://") {
        return Err("only an https address goes through TLS".into());
    }
    let req = agent().request(method, url).set("User-Agent", "nado-tpm-attest");
    let sent = match body {
        Some(b) => req.set("Content-Type", "application/json").send_string(b),
        None => req.call(),
    };
    let resp = match sent {
        Ok(r) | Err(ureq::Error::Status(_, r)) => r,
        Err(e) => return Err(format!("{}: {e}", attest::http::printable(url, 120))),
    };
    let status = resp.status();
    let mut out = Vec::new();
    resp.into_reader().take(attest::http::MAX_REPLY + 1).read_to_end(&mut out).map_err(|e| format!("read: {e}"))?;
    Ok((status, out))
}

/// Give the chip enrolment (attest::enrol) HTTPS. Call once at start; later calls change nothing.
pub fn install_tls() {
    attest::http::set_tls_transport(tls_request);
}

/// The relay this look reads from, and the second one that answered (a renewal goes to both).
struct Doors { at: Option<String>, also: Option<String>, tls: bool, also_tip: Option<i64> }
static DOORS: std::sync::Mutex<Doors> = std::sync::Mutex::new(Doors { at: None, also: None, tls: false, also_tip: None });
/// The last tip read over HTTPS, and when (a monotonic Instant: nobody on the network can move it). Kept in memory only:
/// a fresh start has none, and signs against no plain relay until one HTTPS read has been made.
static ANCHOR: std::sync::Mutex<Option<(i64, std::time::Instant)>> = std::sync::Mutex::new(None);
/// The fastest the chain can make blocks (it keeps ~6.8 s), and how long an HTTPS reading stays good.
const FAST_BLOCK: Duration = Duration::from_secs(5);
const ANCHOR_MAX: Duration = Duration::from_secs(6 * 3600);
#[cfg(test)]
static TEST_SEEDS: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
fn seeds() -> Vec<String> {
    #[cfg(test)]
    { return TEST_SEEDS.lock().unwrap().clone(); }
    #[allow(unreachable_code)]
    SEEDS.iter().map(|s| s.to_string()).collect()
}
fn found_path() -> PathBuf {
    #[cfg(test)]
    { return std::env::temp_dir().join(format!("nado-renew-test-{}", std::process::id())).join("relays"); }
    #[allow(unreachable_code)]
    dir().join("relays")
}
/// AN HTTPS RELAY IS TRUSTED ONLY WHEN IT IS ONE OF THE SEEDS (2026-12-18 app review): /relays lists every node that
/// advertises a relay_url, so anyone can be learned, and a learned `https://` stranger counted as TLS. With the seeds out
/// of reach it then skipped the ceiling, set the anchor and handed out the fallback list. TLS proves who answered; only the
/// seed list says that party is ours. INVARIANT: every TLS decision here (best_of, pick, learn, get) asks trusted(), and
/// the phone's Relays.trusted is the twin.
/// A CHAIN ID IS A NAME, NOT TEXT (2026-12-18 app review): the relay's chain_id reaches the Allow link, and the tray writes
/// that link into a local page it opens in the browser, so a relay answering `x</script><script>...` ran its script in
/// the page the owner expects to be their wallet. A status whose chain_id is not lowercase letters, digits and hyphens
/// is read like a relay that did not answer. INVARIANT: pick() and the --offer read both ask this; the phone's
/// Relays.chainOk is the twin, and the tray's handoff_page escapes the link besides.
pub fn chain_id_ok(c: &str) -> bool { (1..=40).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') }
fn trusted(u: &str) -> bool { u.starts_with("https://") && seeds().iter().any(|s| s == u) }
fn usable(u: &str) -> bool {
    (u.starts_with("https://") || u.starts_with("http://")) && u.len() < 200 && !u.chars().any(|c| c.is_whitespace())
}
/// A LEARNED RELAY IS A PUBLIC HOST (2026-12-19 review): any node may advertise a relay_url, and one naming
/// 192.168.x.x, 127.0.0.1 or a name resolving there would have this renewer send requests into its owner's own network
/// once the seeds were out of reach. Every address the host resolves to must be public (the chip helper's is_public);
/// userinfo ("a@b") is refused outright. INVARIANT: learn() keeps nothing that fails this.
#[cfg(test)]
thread_local! { static TEST_LOOPBACK_RELAYS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
fn public_relay(u: &str) -> bool {
    use std::net::ToSocketAddrs;
    let Some((scheme, rest)) = u.split_once("://") else { return false };
    let auth = rest.split(['/', '?', '#']).next().unwrap_or("");
    if auth.is_empty() || auth.contains('@') { return false; }
    let dflt = if scheme == "https" { 443 } else { 80 };
    let (host, port) = if let Some(r) = auth.strip_prefix('[') {
        let Some((h, p)) = r.split_once(']') else { return false };
        (h, p.strip_prefix(':').map(|p| p.parse::<u16>().ok()).unwrap_or(Some(dflt)))
    } else {
        match auth.rsplit_once(':') { Some((h, p)) => (h, p.parse::<u16>().ok()), None => (auth, Some(dflt)) }
    };
    let Some(port) = port else { return false };
    #[cfg(test)]
    let loop_ok = TEST_LOOPBACK_RELAYS.with(|c| c.get());   // test builds only: a mock fleet on 127.0.0.1, one thread
    #[cfg(not(test))]
    let loop_ok = false;
    match (host, port).to_socket_addrs() {
        Ok(a) => { let a: Vec<_> = a.collect(); !a.is_empty() && a.iter().all(|s| crate::attest::http::is_public(s.ip()) || (loop_ok && s.ip().is_loopback())) }
        Err(_) => false,
    }
}
/// The nodes the fleet listed at /relays, remembered from the last time one answered.
fn found() -> Vec<String> {
    let seeds = seeds();
    fs::read_to_string(found_path()).unwrap_or_default().lines().map(|l| l.trim().trim_end_matches('/').to_string())
        .filter(|u| usable(u) && !seeds.contains(u)).take(FOUND_MAX).collect()
}
fn learn(at: &str, st: &Value) {
    let p = found_path();
    let fresh = fs::metadata(&p).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map(|a| a < FOUND_TTL);
    if fresh == Some(true) { return; }
    // the list of fallback nodes is learned over TLS only, while an HTTPS seed exists: a plain answer could plant a
    // stranger's node in it (2026-12-17 review). With home out of reach the list learned earlier is kept as it is.
    if !trusted(at) && seeds().iter().any(|s| s.starts_with("https://")) { return; }
    let Some(r) = get_at(at, "/relays") else { return };
    let seeds = seeds();
    let mut out: Vec<String> = vec![];
    for e in r["relays"].as_array().into_iter().flatten() {
        if e["chain_id"] != st["chain_id"] { continue; }
        let u = e["url"].as_str().filter(|u| usable(u)).or_else(|| e["api"].as_str().filter(|u| usable(u)));
        if let Some(u) = u.map(|u| u.trim_end_matches('/').to_string()) {
            if !seeds.contains(&u) && !out.contains(&u) && out.len() < FOUND_MAX && public_relay(&u) { out.push(u); }
        }
    }
    if let Some(d) = p.parent() { let _ = fs::create_dir_all(d); }
    let _ = fs::write(&p, out.join("\n"));
}
/// A reply is read up to REPLY_MAX and no further (the 2026-12-17 review): ureq's `into_json` reads without a bound, and a
/// plain seed is asked on every look, so anyone on that path could stream a reply until the renewer ran out of memory —
/// and a renewer that is not running renews nothing. INVARIANT: every reply this app parses goes through `json_of`.
pub const REPLY_MAX: u64 = 1 << 20;
pub fn json_of(r: impl std::io::Read) -> Result<Value, String> {
    use std::io::Read;
    let mut b = Vec::new();
    r.take(REPLY_MAX + 1).read_to_end(&mut b).map_err(|e| e.to_string())?;
    if b.len() as u64 > REPLY_MAX { return Err("the node's reply was too large".into()); }
    serde_json::from_slice(&b).map_err(|e| e.to_string())
}
/// A node's reason, as the owner sees it: one line, at most 160 characters — a relay writes this text, and it appears
/// under the NADO name in a notification.
// DIRECTION MARKS GO TOO (2026-12-17 third review): an RLO in a relay's reason reverses the rest of the line, so the
// words shown are not the words sent. INVARIANT: here, in tpm-attest's printable, and in the phone's Auto.reason.
pub fn reason_of(m: &str) -> String { m.chars().filter(|c| !c.is_control() && !bidi(c)).take(160).collect() }
pub fn bidi(c: &char) -> bool { matches!(*c, '\u{200e}' | '\u{200f}' | '\u{061c}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}') }
fn get_at(base: &str, path: &str) -> Option<Value> { json_of(agent().get(&format!("{base}{path}")).call().ok()?.into_reader()).ok() }
/// The answer, and whether the relay answered at all (a refusal is an answer; a dropped connection is not).
fn post_heard(base: &str, path: &str, body: &Value) -> (bool, Result<Value, String>) {
    match agent().post(&format!("{base}{path}")).send_json(body.clone()) {
        Ok(r) => (true, json_of(r.into_reader())),
        Err(ureq::Error::Status(_, r)) => (true, Err(reason_of(&r.into_string().unwrap_or_default()))),
        Err(e) => (false, Err(e.to_string())),
    }
}
/// Which of the answers a look reads by: an HTTPS relay over any plain-HTTP one, then the further along, then the earlier.
/// A PLAIN ANSWER NEVER OUTRANKS AN HTTPS ONE (the 2026-12-17 review): anyone on the path to a plain seed could claim a
/// higher tip, and "the further along wins" then handed that stranger every read of the look: the lease it reports, the
/// renewal it says already landed. A renewal is signed, so a liar cannot forge one; it could only talk the renewer out
/// of sending it until the lease ran out. The plain seeds still receive the renewal and still carry the look when HTTPS
/// is out of reach. INVARIANT: TLS is the FIRST key here (and in Relays.best); never compare a height ahead of it.
fn best_of(seen: &[(String, Value)]) -> Option<usize> {
    (0..seen.len()).max_by_key(|&i| (trusted(&seen[i].0), seen[i].1["latest_block_height"].as_i64(), std::cmp::Reverse(i)))
}
/// The status one look reads by: the first two seeds that answer on one chain, and of them the HTTPS one, else the
/// further along (best_of). The remembered nodes are asked only when no seed answers.
pub fn pick() -> Option<Value> {
    let mut seen: Vec<(String, Value)> = vec![];
    for group in [seeds(), found()] {
        for r in group {
            let Some(st) = get_at(&r, "/status") else { continue };
            if st["latest_block_height"].as_i64().is_none() || !st["chain_id"].as_str().is_some_and(chain_id_ok) { continue; }
            if seen.first().is_some_and(|(_, f)| f["chain_id"] != st["chain_id"]) { continue; }
            seen.push((r, st));
            if seen.len() == 2 { break; }
        }
        if !seen.is_empty() { break; }
    }
    let best = best_of(&seen)?;
    let other = seen.iter().enumerate().find(|(i, _)| *i != best).map(|(_, (r, st))| (r.clone(), st["latest_block_height"].as_i64()));
    let (also, also_tip) = other.map_or((None, None), |(r, h)| (Some(r), h));
    let (at, st) = seen.swap_remove(best);
    if trusted(&at) {
        if let Some(h) = st["latest_block_height"].as_i64() { *ANCHOR.lock().unwrap() = Some((h, std::time::Instant::now())); }
    }
    *DOORS.lock().unwrap() = Doors { tls: trusted(&at), at: Some(at.clone()), also, also_tip };
    learn(&at, &st);
    Some(st)
}
/// A TIP IS SIGNED AGAINST ONLY WHEN TLS OR A SECOND RELAY VOUCHES FOR IT (2026-12-17 second review): a renewal lands
/// exactly at its max_block (tip + MARGIN), and this renewer's renewals carry no statement, so a lone plain relay claiming a
/// far-ahead tip collected renewals for blocks of its choosing, to land after the machine is gone. The tip counts when the
/// look's status came over HTTPS, or when the look's second relay stands within MARGIN of it. INVARIANT: here and in the
/// phone's Relays.tipAgreed; look() signs nothing when this is false.
/// THE PLAIN RELAYS ARE HELD TO THE LAST TIP SEEN OVER HTTPS (2026-12-17 third review): with TLS to the one HTTPS seed
/// blocked, whoever sits on the path answers as EVERY plain seed at once, so two of them agreeing proved nothing. Without
/// TLS a tip now also has to stand under ceiling(): the last HTTPS height plus the blocks the chain can have made since at
/// its fastest, for ANCHOR_MAX after that read. INVARIANT: here and in the phone's Relays.ceiling; never a wall clock.
pub fn tip_agreed(tip: i64) -> bool {
    let d = DOORS.lock().unwrap();
    d.tls || d.also_tip.is_some_and(|h| (h - tip).abs() <= MARGIN) && ceiling().is_some_and(|c| tip <= c)
}
fn ceiling() -> Option<i64> {
    let (h, at) = (*ANCHOR.lock().unwrap())?;
    let age = at.elapsed();
    (age <= ANCHOR_MAX).then(|| h + (age.as_millis() / FAST_BLOCK.as_millis()) as i64 + MARGIN)
}
/// A read from this look's relay, or, when it has gone quiet, from the next one that answers (which then carries on).
/// A LOOK THAT BEGAN OVER HTTPS STAYS ON HTTPS (2026-12-17 second review): one dropped TLS read used to hand the rest of
/// the look to the first plain seed that answered, undoing best_of's rule through the side door. INVARIANT: here and in
/// the phone's Relays.get, the fallback never leaves TLS once the look is on it.
pub fn get(path: &str) -> Option<Value> {
    let at = DOORS.lock().unwrap().at.clone();
    if let Some(v) = at.as_deref().and_then(|a| get_at(a, path)) { return Some(v); }
    let tls = at.as_deref().is_some_and(trusted);
    for r in seeds().into_iter().chain(found()) {
        if at.as_ref() == Some(&r) || tls && !trusted(&r) { continue; }
        if let Some(v) = get_at(&r, path) { DOORS.lock().unwrap().at = Some(r); return Some(v); }
    }
    None
}
/// The account, or an empty one when the relay this look reads from says the chain has none yet.
/// A NEW ADDRESS IS NOT A NETWORK FAULT (a tester's second PC, 2026-12-18): the node answers 404 {"address": "Not found"}
/// for an address no transaction has touched yet, and `get` read that like a dropped connection, so a newcomer whose
/// device registration had not landed saw "the network is out of reach" with every relay answering — and with no view
/// there was no kind, so the tray never offered the chip enrolment that would have registered them (chip_helps needs
/// Unbound). Only the look's own relay's exact 404 counts; a relay that lies here gains nothing it could not already say
/// with an account lacking a binding, and nothing is signed for an Unbound identity. INVARIANT: here and in the phone's
/// Chain/Relays: "not on the chain yet" is an empty account, never "out of reach".
fn account(addr: &str) -> Option<Value> {
    if let Some(a) = get(&format!("/get_account?address={addr}")) { return Some(a); }
    let at = DOORS.lock().unwrap().at.clone()?;
    match agent().get(&format!("{at}/get_account?address={addr}")).call() {
        Err(ureq::Error::Status(404, r)) => json_of(r.into_reader()).ok().filter(|v| v["address"] == "Not found").map(|_| json!({})),
        _ => None,
    }
}
/// A transaction, posted to both relays this look found: the first that takes it answers for both.
fn post(path: &str, body: &Value) -> Result<Value, String> {
    let d = DOORS.lock().unwrap();
    let doors: Vec<String> = d.at.iter().chain(d.also.iter()).cloned().collect();
    drop(d);
    let both: Vec<(bool, Result<Value, String>)> = doors.iter().map(|r| post_heard(r, path, body)).collect();
    post_answer(&doors, both)
}

/// The answer a post reports, from every door's (answered at all, answer).
// A PLAIN ANSWER NEVER OUTVOTES A TRUSTED ONE (2026-12-19 review): the first result:true won, so with a seed over TLS
// refusing and a plain-HTTP second relay, anyone on the path could answer "taken" and the owner was told a refused
// renewal was sent. When a trusted door answered at all, only trusted answers count. INVARIANT: here and Relays.post.
fn post_answer(doors: &[String], both: Vec<(bool, Result<Value, String>)>) -> Result<Value, String> {
    let tls_heard = doors.iter().zip(&both).any(|(d, (h, _))| trusted(d) && *h);
    let heard: Vec<Result<Value, String>> = doors.iter().zip(both).filter(|(d, _)| !tls_heard || trusted(d)).map(|(_, (_, r))| r).collect();
    heard.iter().find(|r| matches!(r, Ok(v) if v["result"].as_bool() == Some(true))).or(heard.first()).cloned()
        .unwrap_or_else(|| Err("the network is out of reach".into()))
}

/// Which way this identity renews (doc/renewal.md "Every identity, how it renews").
#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// bound for life (TPM chip enrolled by the helper, Ledger, Trezor) and this renewer's key is installed: renews by itself
    Auto,
    /// bound for life, but the wallet has not installed this renewer's key yet: one Allow in the wallet
    NotAllowed,
    /// allowed, but the change is still pending (a protected account's hot key alone waits a day): live at block `0`
    AllowPending(i64),
    /// a Windows Hello binding: renews with a Hello confirmation until the TPM helper enrols the chip (then Auto)
    Hello,
    /// a phone's binding: a fresh statement from the phone at each renewal
    Phone,
    /// not bound to any device yet: a PC proves its TPM chip (attest::enrol) and the wallet confirms it once
    Unbound,
    /// bound to a class this renewer does not know
    Other,
}
/// What became of the owner's "Renew now".
#[derive(Clone, Debug, PartialEq)]
pub enum Manual { Sent, Already, InFlight, NotAllowed, Failed }
#[derive(Clone, Debug, PartialEq, Default)]
pub struct View {
    pub secs: Option<i64>, pub kind: Kind, pub renewed: bool, pub refused: Option<String>, pub next: Option<i64>,
    /// failures in a row, and seconds until the next try (the backoff) — shown with the node's last answer (`refused`)
    pub fails: u32, pub retry_in: Option<i64>,
    /// seconds between renewals under each rhythm, and until a renewal would earn fidelity again
    pub every: [i64; 3], pub earns_in: i64,
    /// how far apart renewals must be to grow fidelity (MIN_GAP epochs at this chain's block time)
    pub gap_secs: i64,
    pub manual: Option<Manual>,
    /// the last thing that happened to a renewal (Renewer::keep_history), shown by the tray and written to its log
    pub last: Option<Event>,
}
/// What happened to a renewal.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Happened { Sent, Landed, Missed, Refused }
const HAPPENED: [(Happened, &str); 4] = [(Happened::Sent, "sent"), (Happened::Landed, "landed"), (Happened::Missed, "missed"), (Happened::Refused, "refused")];
/// RENEWAL HISTORY, VISIBLE IN THE APP (operator 2026-12-19: "add renewal history and log … visible from within the app.
/// retries, failures, reasons. for tray maybe just the last one"). One event: when (unix seconds), what, the try it was in
/// a failing streak, the node's reason (reason_of: one line, no direction marks), and whether the owner asked (Renew now).
/// The phone keeps a list (apps/nado-android History.java); the desktop keeps the last one and logs every one.
#[derive(Clone, Debug, PartialEq)]
pub struct Event { pub at: u64, pub what: Happened, pub tries: u32, pub reason: Option<String>, pub manual: bool }
impl Event {
    pub fn to_json(&self) -> Value {
        let w = HAPPENED.iter().find(|(h, _)| *h == self.what).map(|(_, n)| *n).unwrap_or("refused");
        json!({"at": self.at, "what": w, "tries": self.tries, "reason": self.reason, "manual": self.manual})
    }
    /// A stored event, or None. The file is the owner's own, but its reason is shown under the NADO name, so it is held to
    /// the same one short line as a relay's answer.
    pub fn from_json(v: &Value) -> Option<Event> {
        let w = v["what"].as_str()?;
        let what = HAPPENED.iter().find(|(_, n)| *n == w)?.0;
        Some(Event { at: v["at"].as_u64()?, what, tries: v["tries"].as_u64().unwrap_or(0).min(u32::MAX as u64) as u32,
                     reason: v["reason"].as_str().map(reason_of), manual: v["manual"].as_bool().unwrap_or(false) })
    }
    /// The log's line for it, in UTC (the log is for reading back, beside a tester's report).
    pub fn line(&self) -> String {
        let mut s = format!("{} renewal {}", utc(self.at), HAPPENED.iter().find(|(h, _)| *h == self.what).map(|(_, n)| *n).unwrap_or("?"));
        if self.manual { s.push_str(" (Renew now)"); }
        if self.tries > 0 && self.what != Happened::Sent && self.what != Happened::Landed { s.push_str(&format!(", try {}", self.tries)); }
        if let Some(r) = &self.reason { s.push_str(&format!(": {r}")); }
        s
    }
}
pub fn now_unix() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }
/// `YYYY-MM-DD HH:MM UTC` for unix seconds (civil-from-days; no clock crate for one log line).
pub fn utc(t: u64) -> String {
    let (days, rem) = ((t / 86400) as i64, t % 86400);
    let z = days + 719468; let era = z.div_euclid(146097); let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153; let d = doy - (153 * mp + 2) / 5 + 1; let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02} {:02}:{:02} UTC", rem / 3600, (rem % 3600) / 60)
}
impl Default for Kind { fn default() -> Self { Kind::Other } }

/// Time left, exactly as the wallet computes it: (reg_epoch + lease_epochs - epoch) * EPOCH_LENGTH(60) * block_time.
/// None when the identity is not present.
pub fn secs_left(acc: &Value, ms: &Value) -> Option<i64> {
    let present = ms["registered_present"].as_bool().unwrap_or(false);
    let reg = acc["reg_epoch"].as_i64().unwrap_or(-1);
    let epoch = ms["epoch"].as_i64()?;
    if !present || reg < 0 { return None; }
    let lease = acc["devbind"]["lease_epochs"].as_i64().filter(|n| *n > 0).unwrap_or(360);
    let bt = ms["block_time"].as_i64().filter(|n| *n > 0).unwrap_or(6);
    Some(((reg + lease - epoch) * 60 * bt).max(0))
}
/// The account's effective auth config at `tip` (ops/auth_ops.effective_config): a matured pending one, else the installed.
pub fn effective_cfg(acc: &Value, tip: i64) -> Option<Value> {
    if let Some(p) = acc.get("auth_pending").filter(|p| p.is_object()) {
        if p["eff"].as_i64().map(|e| e <= tip).unwrap_or(false) { return Some(p["cfg"].clone()); }
    }
    acc.get("auth").filter(|c| c.is_object()).cloned()
}
fn policy_keys(p: &Value, out: &mut Vec<i64>) {
    match p.get(0).and_then(|x| x.as_str()) {
        Some("ID") => if let Some(i) = p.get(1).and_then(|x| x.as_i64()) { out.push(i) },
        Some("THRESHOLD") => if let Some(subs) = p.get(2).and_then(|x| x.as_array()) { for s in subs { policy_keys(s, out) } },
        _ => {}
    }
}
/// Has the account installed THIS key (as the config names it, RenewKey::cfg_key) in its renew policy?
pub fn allowed(cfg: &Option<Value>, key: &Value) -> bool {
    let Some(c) = cfg else { return false };
    let Some(i) = c["keys"].as_array().and_then(|ks| ks.iter().position(|k| k == key)) else { return false };
    let mut ids = vec![];
    policy_keys(&c["renew"], &mut ids);
    ids.contains(&(i as i64))
}
pub fn kind(acc: &Value, cfg: &Option<Value>, key: &Value) -> Kind {
    let db = &acc["devbind"];
    if db["mode"].as_str() == Some("perm") {
        return if allowed(cfg, key) { Kind::Auto } else { Kind::NotAllowed };
    }
    match db["cls"].as_str().unwrap_or("") { "tpm" => Kind::Hello, "android-key" => Kind::Phone, "" => Kind::Unbound, _ => Kind::Other }
}
/// Seconds until `rhythm` renews, 0 when it is due now; None when the identity is not present.
pub fn next_secs(rhythm: u8, acc: &Value, ms: &Value) -> Option<i64> {
    let s = since(acc, ms)?;
    if !ms["registered_present"].as_bool().unwrap_or(false) { return None; }
    Some(((gap(rhythm, lease_of(acc)) - s) * 60 * block_time(ms)).max(0))
}
/// Due under `rhythm`, or already lapsed.
pub fn due(rhythm: u8, acc: &Value, ms: &Value) -> bool {
    let Some(s) = since(acc, ms) else { return false };
    !ms["registered_present"].as_bool().unwrap_or(false) || s >= gap(rhythm, lease_of(acc))
}
/// Seconds between renewals under each rhythm, for this account's lease and the chain's block time.
pub fn every_secs(acc: &Value, ms: &Value) -> [i64; 3] {
    let (l, bt) = (lease_of(acc), block_time(ms));
    [EARLY, STANDARD, LATE].map(|r| gap(r, l) * 60 * bt)
}
/// Seconds until a renewal would earn fidelity again (0 = now, or lapsed: any renewal starts it again).
pub fn earns_in_secs(acc: &Value, ms: &Value) -> i64 {
    match since(acc, ms) {
        Some(s) if ms["registered_present"].as_bool().unwrap_or(false) => ((MIN_GAP - s) * 60 * block_time(ms)).max(0),
        _ => 0,
    }
}
/// Already renewed in this epoch: the node takes one register per epoch, so a second would be refused.
pub fn renewed_this_epoch(acc: &Value, ms: &Value) -> bool { since(acc, ms) == Some(0) }
/// The renewal: a statement-free `register` for the account (a permanent binding's renewal), signed by this renewer's key
/// as the one signature entry — the shape transaction_ops.sign_entries builds; no top-level public_key.
pub fn renewal(addr: &str, chain_id: &str, tip: i64, keys: &RenewKey) -> Result<Value, String> {
    let mut nonce = [0u8; 16];
    nado_tpm_attest::rand_bytes(&mut nonce);
    let mut t = Map::new();
    t.insert("sender".into(), json!(addr));
    t.insert("recipient".into(), json!("register"));
    t.insert("amount".into(), json!(0));
    t.insert("timestamp".into(), json!(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)));
    t.insert("data".into(), json!(""));
    t.insert("nonce".into(), json!(u128::from_be_bytes(nonce) % 1_000_000_000));
    t.insert("max_block".into(), json!(tip + MARGIN));
    t.insert("chain_id".into(), json!(chain_id));
    t.insert("fee".into(), json!(0));
    let txid = tx::create_txid(&t);
    let entry = keys.entry(&txid)?;
    t.insert("txid".into(), json!(txid));
    t.insert("signature".into(), json!([entry]));
    Ok(Value::Object(t))
}
/// The proof of possession a renew-only key gives (ops/auth_ops.renew_pop_message =
/// blake2b(["auth-renew-pop-v1", CHAIN_ID, account])) — bound to the account, so it can be made before any config exists.
pub fn renew_pop(addr: &str, chain_id: &str, keys: &RenewKey) -> Result<String, String> {
    keys.sign(&tx::unhex(&tx::blake2b_hex(&tx::canonical_bytes(&json!(["auth-renew-pop-v1", chain_id, addr])), 32))?)
}
/// The one-time hand-off: the wallet opens with `#renew=<account>.<scheme>.<this key>.<proof>` and asks its owner to allow
/// it. An ML-DSA-44 key keeps the three-part form every wallet already reads (`#renew=<account>.<key>.<proof>`); the two
/// SLH-DSA sets share a key length, so any other key names its scheme.
pub fn offer_url(addr: &str, chain_id: &str, keys: &RenewKey) -> Result<String, String> {
    let pop = renew_pop(addr, chain_id, keys)?;
    Ok(if keys.alg == "mldsa44" { format!("{WALLET}#renew={addr}.{}.{pop}", keys.public_key) }
       else { format!("{WALLET}#renew={addr}.{}.{}.{pop}", keys.alg, keys.public_key) })
}

/// THE PAIRING CODE (2026-12-17 review of the attestation apps): anyone can make a `#renew` link for any address — its
/// proof is the sender's own key over a public message — so the wallet's Allow card shows this code for the key in the
/// link, and the renewer shows it for its own key; the owner allows when the two match. blake2b(["renew-pair-v1", key hex])
/// as XXXX-XXXX-XXXX-XXXX, byte for byte the wallet's renewPairCode and the phone app's Renew.pairCode.
pub fn pair_code(public_key_hex: &str) -> String {
    // 64 bits as XXXX-XXXX-XXXX-XXXX: 32 could be ground to a match (interface.js renewPairCode says why). Never shorten.
    let h = tx::blake2b_hex(&tx::canonical_bytes(&json!(["renew-pair-v1", public_key_hex])), 32).to_uppercase();
    format!("{}-{}-{}-{}", &h[..4], &h[4..8], &h[8..12], &h[12..16])
}

/// One look at the chain for one address, and a renewal when it is due under the owner's rhythm and this renewer may sign it.
pub struct Renewer {
    pub keys: RenewKey, pub chain_id: Option<String>, pub rhythm: u8,
    pending: Option<(i64, i64)>, retry_at: Option<Instant>, fails: u32, last_err: Option<String>,
    last: Option<Event>, store: Option<PathBuf>, addr: String,
}
pub const LAST_RENEWAL: &str = "last-renewal.json";
impl Renewer {
    pub fn new(keys: RenewKey) -> Self { Renewer { keys, chain_id: None, rhythm: load_rhythm(), pending: None, retry_at: None, fails: 0, last_err: None, last: None, store: None, addr: String::new() } }
    /// Keep the last event across restarts (in the app's own folder) and print every one to stderr — the tray's log on
    /// Windows, the journal or terminal for the headless renewer. Only the apps call it: a test's Renewer writes nothing.
    pub fn keep_history(&mut self) { self.keep_history_at(dir().join(LAST_RENEWAL)); }
    pub fn keep_history_at(&mut self, p: PathBuf) {
        self.last = fs::read_to_string(&p).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()).and_then(|v| Event::from_json(&v));
        self.store = Some(p);
    }
    pub fn last(&self) -> Option<&Event> { self.last.as_ref() }
    fn note(&mut self, what: Happened, reason: Option<String>, manual: bool) {
        let e = Event { at: now_unix(), what, tries: if matches!(what, Happened::Missed | Happened::Refused) { self.fails } else { 0 }, reason, manual };
        if let Some(p) = &self.store {
            eprintln!("  {}", e.line());
            if let Some(d) = p.parent() { let _ = fs::create_dir_all(d); }
            let _ = fs::write(p, e.to_json().to_string());
        }
        // REPORTED BY ITSELF (report.rs), from the apps only: a Renewer with no history kept writes and sends nothing
        if let Some(d) = self.store.as_ref().and_then(|p| p.parent()) {
            let (stage, why) = match e.what {
                Happened::Refused => ("renew", e.reason.as_deref().unwrap_or("")),
                Happened::Missed => ("expired", "the renewal did not land by its block"),
                Happened::Landed => ("accepted", ""),
                Happened::Sent => ("", ""),
            };
            if !stage.is_empty() { report::push(d, &self.addr, stage, why, "renew"); }
        }
        self.last = Some(e);
    }
    pub fn tick(&mut self, addr: &str) -> Option<View> { self.looked(addr, false) }
    /// The owner's "Renew now": skips the rhythm and the backoff — never the node's one renewal per epoch, never a second
    /// renewal while one is on its way.
    pub fn renew_now(&mut self, addr: &str) -> Option<View> { self.looked(addr, true) }
    /// A look, then whatever reports wait: also after a look that found no network, so an old report goes once it is back.
    fn looked(&mut self, addr: &str, force: bool) -> Option<View> {
        self.addr = addr.to_string();
        let v = self.look(addr, force);
        if let Some(d) = self.store.as_ref().and_then(|p| p.parent()) { report::flush(d); }
        v
    }
    fn look(&mut self, addr: &str, force: bool) -> Option<View> {
        let st = pick()?;
        let tip = st["latest_block_height"].as_i64()?;
        let chain_id = st["chain_id"].as_str()?.to_string();
        self.chain_id = Some(chain_id.clone());
        let acc = account(addr)?;
        let ms = get(&format!("/mining_status?address={addr}"))?;
        let cfg = effective_cfg(&acc, tip);
        let mut k = kind(&acc, &cfg, &self.keys.cfg_key());
        if k == Kind::NotAllowed {                                  // allowed, but still pending: say when it goes live
            if let Some(p) = acc.get("auth_pending").filter(|p| p.is_object()) {
                if allowed(&Some(p["cfg"].clone()), &self.keys.cfg_key()) { k = Kind::AllowPending(p["eff"].as_i64().unwrap_or(0)); }
            }
        }
        let reg = acc["reg_epoch"].as_i64().unwrap_or(-1);
        let (mut renewed, mut refused) = (false, None);
        if let Some((target, at_reg)) = self.pending {             // landed, or missed its block (then tries again)
            if reg > at_reg { self.pending = None; renewed = true; }
            else if tip > target {
                // A RENEWAL THAT DID NOT LAND COUNTS AS A FAILED TRY (the 2026-12-17 review): it used to be forgotten
                // with no backoff, so a node that said "taken" every time and reported a far-ahead tip had this app sign
                // a fresh renewal every minute, each one valid at a block of the node's choosing. INVARIANT: a renewal is
                // signed again only after the backoff, whatever the node answered.
                self.pending = None; self.fails += 1;
                self.retry_at = Some(Instant::now() + Duration::from_secs(backoff_secs(self.fails)));
                self.note(Happened::Missed, None, false);
            }
        }
        // EVERY OUTCOME IS NOTED (renewal history): sent, landed, did not land in time, not taken with the node's reason.
        // INVARIANT: each branch that changes `fails` or `pending` calls note(), so the history never skips a try.
        if renewed { self.fails = 0; self.last_err = None; self.retry_at = None; self.note(Happened::Landed, None, false); }
        let waited = self.retry_at.map(|t| Instant::now() >= t).unwrap_or(true);
        let mut manual = None;
        if force {
            manual = Some(if k != Kind::Auto { Manual::NotAllowed } else if self.pending.is_some() { Manual::InFlight }
                          else if renewed_this_epoch(&acc, &ms) { Manual::Already } else { Manual::Failed });
        }
        // a tap never sends a second renewal in one epoch, nor one while another is on its way
        let go = k == Kind::Auto && self.pending.is_none() && !renewed_this_epoch(&acc, &ms)
            && (force || (waited && due(self.rhythm, &acc, &ms)));
        if go && !tip_agreed(tip) {
            // one plain relay's word for the tip: not signed, counted, and tried again after the backoff (tip_agreed)
            refused = Some("the relays disagree on the chain's height".to_string());
            self.fails += 1; self.last_err = refused.clone();
            self.retry_at = Some(Instant::now() + Duration::from_secs(backoff_secs(self.fails)));
            self.note(Happened::Refused, refused.clone(), force);
        } else if go {
            match renewal(addr, &chain_id, tip, &self.keys).and_then(|t| post("/submit_transaction", &t)) {
                Ok(r) if r["result"].as_bool() == Some(true) => {
                    self.pending = Some((tip + MARGIN, reg)); self.retry_at = None;
                    if force { manual = Some(Manual::Sent); }
                    self.note(Happened::Sent, None, force);
                }
                Ok(r) => refused = Some(reason_of(&r["message"].as_str().map(String::from).unwrap_or_else(|| r.to_string()))),
                Err(e) => refused = Some(reason_of(&e)),
            }
            if let Some(e) = &refused {
                // counted, its reason kept, and tried again after the backoff — not on the next look
                self.fails += 1; self.last_err = Some(e.clone());
                self.retry_at = Some(Instant::now() + Duration::from_secs(backoff_secs(self.fails)));
                self.note(Happened::Refused, Some(e.clone()), force);
            }
        }
        let retry_in = self.retry_at.filter(|_| self.fails > 0).map(|t| t.saturating_duration_since(Instant::now()).as_secs() as i64);
        Some(View { secs: secs_left(&acc, &ms), kind: k, renewed, refused: refused.or_else(|| self.last_err.clone().filter(|_| self.fails > 0)),
                    next: next_secs(self.rhythm, &acc, &ms), fails: self.fails, retry_in,
                    every: every_secs(&acc, &ms), earns_in: earns_in_secs(&acc, &ms),
                    gap_secs: MIN_GAP * 60 * block_time(&ms), manual, last: self.last.clone() })
    }
}

fn describe(v: &Option<View>, rhythm: u8) -> String {
    let Some(v) = v else { return "the network is out of reach — retrying".into() };
    let t = v.secs.map(|s| format!("{}d {}h", s / 86400, (s % 86400) / 3600)).unwrap_or_else(|| "lapsed".into());
    let mut s = match v.kind {
        Kind::Auto => format!("renews by itself, {} rhythm · {t} left{}", RHYTHMS[rhythm as usize], v.next.map(|n| format!(" · next renewal in {}d {}h", n / 86400, (n % 86400) / 3600)).unwrap_or_default()),
        Kind::NotAllowed => "waiting for the wallet to allow this renewer — run with --offer and open the link".into(),
        Kind::AllowPending(b) => format!("allowed — the change takes effect at block {b} ({t} left)"),
        Kind::Hello => format!("a Windows Hello binding ({t} left): enrol the chip once with the TPM helper and it renews by itself"),
        Kind::Phone => format!("a phone's identity ({t} left): it renews on the phone"),
        Kind::Unbound => "not bound to a device yet: run the app on a PC with a TPM chip to prove it, then confirm once in the wallet".into(),
        Kind::Other => format!("{t} left"),
    };
    if v.renewed { s.push_str(" · renewed"); }
    if let (Some(r), Some(w)) = (&v.refused, v.retry_in) {
        s.push_str(&format!(" · try {} was not taken, trying again in {} min: {r}", v.fails, (w + 59) / 60));
    }
    match v.manual {
        Some(Manual::Sent) => s.push_str(" · renewal sent, it lands within a few minutes"),
        Some(Manual::Already) => s.push_str(" · renewed moments ago: the chain takes one renewal per epoch"),
        Some(Manual::InFlight) => s.push_str(" · a renewal is already on its way"),
        Some(Manual::NotAllowed) => s.push_str(" · not sent: this renewer is not allowed yet"),
        Some(Manual::Failed) | None => {}
    }
    if let Some(e) = &v.last { s.push_str(&format!(" · last: {}", e.line())); }
    s
}

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const USAGE: &str = "usage: nado-tray --headless <address> | --once [address] | --renew-now [address] | --offer [address] | --rhythm early|standard|late | --reports on|off | --version   (doc/renewal.md)";
/// The headless renewer: `<address>` forever, `--once`, `--renew-now`, `--offer`, `--rhythm <r>`, `--version`. Returns the
/// process exit code. The one app (the tray binary) serves this too, for a server with no desktop — so a server gets the
/// same Renew now, rhythm and retries as the tray and the phone.
pub fn cli(args: &[String]) -> i32 {
    let flag = args.iter().find(|a| a.starts_with("--")).cloned();
    if flag.as_deref() == Some("--version") { println!("nado-renew {VERSION} · {}", attest::enrol::BUILD); return 0; }
    if flag.as_deref() == Some("--rhythm") {
        let want = args.iter().skip_while(|a| *a != "--rhythm").nth(1).cloned().unwrap_or_default();
        let Some(i) = RHYTHMS.iter().position(|r| *r == want) else { eprintln!("{USAGE}"); return 2; };
        save_rhythm(i as u8);
        println!("renews on the {} rhythm", RHYTHMS[i]);
        return 0;
    }
    if flag.as_deref() == Some("--reports") {
        match args.iter().skip_while(|a| *a != "--reports").nth(1).map(String::as_str) {
            Some("on") => report::set(true),
            Some("off") => report::set(false),
            _ => { eprintln!("{USAGE}"); return 2; }
        }
        println!("reporting sign-up and renewal problems by itself: {}", if report::on() { "on" } else { "off" });
        return 0;
    }
    let addr = args.iter().find(|a| valid(a)).cloned().or_else(load_addr);
    let Some(addr) = addr else {
        eprintln!("{USAGE}");
        return 2;
    };
    save_addr(&addr);
    let keys = match renew_keys() { Ok(k) => k, Err(e) => { eprintln!("cannot keep this renewer's key: {e}"); return 1; } };
    let mut r = Renewer::new(keys);
    r.keep_history();
    match flag.as_deref() {
        Some("--offer") => {
            // THE CHAIN ID IS READ THROUGH pick(), NOT get() (2026-12-18 app review): get() took the first seed that
            // answered, plain HTTP included, while pick() lets an HTTPS answer outrank every plain one, as each renewal
            // look already does. INVARIANT: the Allow link's chain id comes from the same choice a renewal reads by.
            let cid = pick().and_then(|s| s["chain_id"].as_str().filter(|c| chain_id_ok(c)).map(String::from));
            match cid.map(|c| offer_url(&addr, &c, &r.keys)) {
                // the link on stdout (it is piped), the code the wallet's Allow card must show on stderr
                Some(Ok(u)) => { println!("{u}"); eprintln!("pairing code (the wallet's Allow card shows the same): {}", pair_code(&r.keys.public_key)); }
                _ => { eprintln!("the network is out of reach"); return 1; }
            }
            0
        }
        Some("--once") => { println!("{}", describe(&r.tick(&addr), r.rhythm)); 0 }
        Some("--renew-now") => {
            let v = r.renew_now(&addr);
            println!("{}", describe(&v, r.rhythm));
            if v.as_ref().and_then(|v| v.manual.clone()) == Some(Manual::Sent) { 0 } else { 1 }
        }
        Some("--headless") | None => loop {
            r.rhythm = load_rhythm();                         // `--rhythm` from another shell takes effect on the next look
            let line = describe(&r.tick(&addr), r.rhythm);
            if line != last_line(&line) { println!("{line}"); }
            std::thread::sleep(Duration::from_secs(60));
        },
        Some(f) => { eprintln!("unknown option {f}"); 2 }
    }
}
/// The headless loop prints a line only when it changes.
fn last_line(line: &str) -> String {
    use std::sync::Mutex;
    static LAST: Mutex<String> = Mutex::new(String::new());
    let mut l = LAST.lock().unwrap();
    let prev = l.clone();
    *l = line.to_string();
    prev
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_chip_enrolment_gets_https_from_this_agent_and_nothing_plain_goes_through_it() {
        assert!(tls_request("GET", "http://get.nadochain.com/status", None).unwrap_err().contains("only an https"));
        install_tls();
        assert!(attest::http::has_tls());
        assert!(attest::enrol::DEFAULT_RELAYS[0] == "https://get.nadochain.com" && SEEDS[0] == attest::enrol::DEFAULT_RELAYS[0],
                "the https seed leads both lists");
    }
    /// The relay statics (DOORS, ANCHOR, TEST_SEEDS) are shared: a test that sets them holds this for its whole run.
    static NET: std::sync::Mutex<()> = std::sync::Mutex::new(());
    fn net() -> std::sync::MutexGuard<'static, ()> { NET.lock().unwrap_or_else(|e| e.into_inner()) }
    fn keys() -> RenewKey { RenewKey::from_seed("mldsa44", [0x11; 32]).unwrap() }
    /// A stand-in relay on loopback: answers like a node at `height` on chain "t", records every request, and drops
    /// every connection while `down` is set.
    fn relay(height: i64, lists: Vec<Value>) -> (String, std::sync::Arc<std::sync::Mutex<Vec<String>>>, std::sync::Arc<std::sync::atomic::AtomicBool>) {
        relay_with(height, lists, "t")
    }
    fn relay_with(height: i64, lists: Vec<Value>, cid: &str) -> (String, std::sync::Arc<std::sync::Mutex<Vec<String>>>, std::sync::Arc<std::sync::atomic::AtomicBool>) {
        let cid = cid.to_string();
        use std::io::{Read, Write};
        use std::sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex};
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        let (hits, down) = (Arc::new(Mutex::new(vec![])), Arc::new(AtomicBool::new(false)));
        let (h2, d2) = (hits.clone(), down.clone());
        std::thread::spawn(move || for c in l.incoming() {
            let Ok(mut c) = c else { continue };
            if d2.load(Ordering::SeqCst) { continue; }                     // dropped: the client sees the door shut
            let mut buf = vec![0u8; 1 << 16];
            let mut got = 0;
            loop {
                let n = c.read(&mut buf[got..]).unwrap_or(0);
                if n == 0 { break; }
                got += n;
                let t = String::from_utf8_lossy(&buf[..got]).to_string();
                if let Some(e) = t.find("\r\n\r\n") {
                    let len = t.lines().find_map(|x| x.to_ascii_lowercase().strip_prefix("content-length: ").map(|v| v.trim().parse::<usize>().unwrap_or(0))).unwrap_or(0);
                    if got >= e + 4 + len { break; }
                }
            }
            let t = String::from_utf8_lossy(&buf[..got]).to_string();
            let mut w = t.split_whitespace();
            let (m, p) = (w.next().unwrap_or("").to_string(), w.next().unwrap_or("").to_string());
            h2.lock().unwrap().push(format!("{m} {p}"));
            let (code, body) = match p.as_str() {
                "/status" => ("200 OK", json!({"latest_block_height": height, "chain_id": cid})),
                "/relays" => ("200 OK", json!({"relays": lists})),
                "/submit_transaction" => ("200 OK", json!({"result": true})),
                "/get_account?address=new" => ("404 Not Found", json!({"address": "Not found"})),   // as the node answers
                "/get_account?address=gone" => ("404 Not Found", json!({"error": "something else"})),
                _ => ("200 OK", json!({"from": height})),
            };
            let body = body.to_string();
            let _ = c.write_all(format!("HTTP/1.1 {code}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes());
        });
        (base, hits, down)
    }
    #[test]
    fn a_relay_learned_from_the_fleet_is_never_a_host_in_the_owners_own_network() {
        for u in ["http://192.168.1.1:9173", "http://127.0.0.1", "https://10.0.0.5", "http://[::1]:9173", "http://[fd00::1]",
                  "http://169.254.1.1", "http://100.64.0.1", "http://localhost:9173", "http://a@8.8.8.8", "http://8.8.8.8:x", "garbage"] {
            assert!(!public_relay(u), "{u}");
        }
        for u in ["http://8.8.8.8:9173", "https://1.1.1.1", "http://[2606:4700:4700::1111]:9173/"] { assert!(public_relay(u), "{u}"); }
    }
    #[test]
    fn every_renewal_outcome_is_kept_with_its_reason_and_read_back_after_a_restart() {
        let d = std::env::temp_dir().join(format!("nado-renew-hist-{}", std::process::id()));
        let p = d.join(LAST_RENEWAL);
        let _ = fs::remove_dir_all(&d);
        let mut r = Renewer::new(keys());
        assert!(r.last().is_none() && r.store.is_none(), "a Renewer that did not ask keeps nothing on disk (tests write nothing)");
        r.keep_history_at(p.clone());
        r.fails = 2;
        r.note(Happened::Refused, Some("relay busy".into()), true);
        let e = r.last().unwrap().clone();
        assert_eq!((e.what, e.tries, e.reason.as_deref(), e.manual), (Happened::Refused, 2, Some("relay busy"), true));
        assert!(e.line().ends_with("renewal refused (Renew now), try 2: relay busy"), "{}", e.line());
        let mut again = Renewer::new(keys());
        again.keep_history_at(p.clone());
        assert_eq!(again.last(), Some(&e), "the last event survives a restart of the app");
        again.note(Happened::Landed, None, false);
        assert_eq!(again.last().unwrap().tries, 0, "a landed renewal is not a try in a failing streak");
        // a stored reason is held to one short line with no direction marks, like a relay's answer
        let evil = json!({"at": 1, "what": "refused", "tries": 1, "reason": format!("\u{202e}abc{}", "x".repeat(400))});
        let back = Event::from_json(&evil).unwrap();
        assert!(!back.reason.as_ref().unwrap().contains('\u{202e}') && back.reason.unwrap().chars().count() <= 160);
        assert!(Event::from_json(&json!({"at": 1, "what": "anything"})).is_none());
        assert_eq!(utc(1766102400), "2025-12-19 00:00 UTC");
        assert_eq!(utc(1766102400 + 13 * 3600 + 7 * 60), "2025-12-19 13:07 UTC");
        // EVERY TRY IS NOTED: each place a failing streak grows, and the sent and landed branches, write the history
        let look = &include_str!("lib.rs")[include_str!("lib.rs").find("fn look(&mut self").unwrap()..];
        let look = &look[..look.find("\nfn describe(").unwrap()];
        assert_eq!(look.matches("self.fails += 1").count(), 3);
        assert_eq!(look.matches("self.note(Happened::Missed").count() + look.matches("self.note(Happened::Refused").count(), 3);
        assert_eq!((look.matches("self.note(Happened::Sent").count(), look.matches("self.note(Happened::Landed").count()), (1, 1));
        let _ = fs::remove_dir_all(&d);
    }
    #[test]
    fn a_reply_is_read_only_up_to_its_bound_and_a_relay_reason_is_one_short_line() {
        assert_eq!(json_of(&b"{\"a\":1}"[..]).unwrap()["a"], 1);
        let big = vec![b' '; (REPLY_MAX + 1) as usize];
        assert!(json_of(&big[..]).unwrap_err().contains("too large"));
        let endless = std::io::repeat(b'[');                       // a reply that never ends is cut at the bound
        assert!(json_of(endless).is_err());
        assert_eq!(reason_of("a\nb\u{1b}[31m"), "ab[31m");
        assert_eq!(reason_of("refused\u{202e}deneweR\u{2066}x\u{200f}"), "refuseddeneweRx", "no direction mark survives");
        assert_eq!(reason_of(&"x".repeat(5000)).len(), 160);
    }
    #[test]
    fn the_pairing_code_is_the_wallets_and_the_apps() {
        // the vector tests/test_a_renewer_offer_shows_a_pairing_code.py computes with the node's own hash
        assert_eq!(pair_code(&"ab".repeat(32)), "094D-EA6F-E73B-3176");
    }
    #[test]
    fn the_renewer_reaches_the_chain_with_its_home_relay_out_of_reach() {
        let _net = net();
        TEST_LOOPBACK_RELAYS.with(|c| c.set(true));   // this mock fleet lives on 127.0.0.1; refused everywhere else
        use std::sync::atomic::Ordering;
        let shut = { let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); format!("http://{}", l.local_addr().unwrap()) };
        let (c, c_hits, _) = relay(999, vec![]);                          // a node only /relays knows about, far "ahead"
        let lists = vec![json!({"api": c.clone(), "chain_id": "t"}), json!({"api": "http://10.255.255.1:9173", "chain_id": "other"})];
        let (a, a_hits, a_down) = relay(100, lists.clone());
        let (b, b_hits, b_down) = relay(105, lists);
        let _ = fs::remove_file(found_path());
        *TEST_SEEDS.lock().unwrap() = vec![shut.clone(), a.clone(), b.clone()];   // home first, and home is shut

        let st = pick().expect("two seeds answer");
        assert_eq!(st["latest_block_height"], 105, "the look reads by the seed further along");
        assert_eq!(get("/get_account?address=x").unwrap()["from"], 105, "and reads the rest of the look from it");
        let r = post("/submit_transaction", &json!({"txid": "r"})).unwrap();
        assert_eq!(r["result"], true);
        let posted = |h: &std::sync::Arc<std::sync::Mutex<Vec<String>>>| h.lock().unwrap().iter().filter(|x| *x == "POST /submit_transaction").count();
        assert_eq!((posted(&a_hits), posted(&b_hits)), (1, 1), "the renewal goes to both relays that answered");
        assert_eq!(found(), vec![c.clone()], "the nodes /relays lists on this chain are remembered");

        b_down.store(true, Ordering::SeqCst);                            // the relay of this look goes quiet mid-look
        assert_eq!(get("/get_account?address=x").unwrap()["from"], 100, "the next seed that answers carries the call");
        assert!(c_hits.lock().unwrap().is_empty(), "a remembered node never outvotes a seed that answers");

        a_down.store(true, Ordering::SeqCst);                            // every seed out of reach
        assert_eq!(pick().unwrap()["latest_block_height"], 999, "with no seed answering, a remembered node stands in");

        // A LOOK THAT BEGAN OVER HTTPS STAYS ON HTTPS: its TLS relay goes quiet and a plain seed answers — the read fails
        // rather than come from the plain one; a look on a plain relay still hands on as before
        a_down.store(false, Ordering::SeqCst);
        let tls_shut = shut.replacen("http://", "https://", 1);
        *TEST_SEEDS.lock().unwrap() = vec![tls_shut.clone(), a.clone()];
        DOORS.lock().unwrap().at = Some(tls_shut);
        let before = a_hits.lock().unwrap().len();
        assert!(get("/get_account?address=x").is_none(), "a look on HTTPS whose relay goes quiet never reads from a plain seed");
        assert_eq!(a_hits.lock().unwrap().len(), before, "...and never even asks one");
        *TEST_SEEDS.lock().unwrap() = vec![shut.clone(), a.clone()];
        DOORS.lock().unwrap().at = Some(shut);
        assert_eq!(get("/get_account?address=x").unwrap()["from"], 100, "...while a plain look still hands on");
        let _ = fs::remove_file(found_path());
    }
    #[test]
    fn an_address_the_chain_has_not_seen_yet_is_unbound_not_out_of_reach() {
        // a tester's second PC (2026-12-18): a newcomer's address answers 404 until its device registration lands; the
        // tray said "the network is out of reach" and never offered the chip enrolment that registers it
        let _net = net();
        let (a, _, _) = relay(100, vec![]);
        let _ = fs::remove_file(found_path());
        *TEST_SEEDS.lock().unwrap() = vec![a.clone()];
        *DOORS.lock().unwrap() = Doors { at: None, also: None, tls: false, also_tip: None };
        let mut r = Renewer::new(keys());
        let v = r.tick("new").expect("a relay that answers is never 'out of reach'");
        assert_eq!(v.kind, Kind::Unbound, "an address with no account yet is one the chip can start (chip_helps)");
        assert_eq!((v.secs, v.next), (None, None), "...with no lease to count down");
        assert!(r.tick("gone").is_none(), "any other 404 is still no answer");
        assert!(r.tick("x").is_some(), "an account the relay has reads as before");
        let _ = fs::remove_file(found_path());
    }
    #[test]
    fn a_tip_is_signed_against_only_over_tls_or_with_a_second_relay_beside_it() {
        let _net = net();
        let set = |tls: bool, also_tip: Option<i64>| *DOORS.lock().unwrap() = Doors { at: None, also: None, tls, also_tip };
        set(true, None);
        assert!(tip_agreed(1_000), "a status that came over HTTPS stands alone");
        set(false, None);
        assert!(!tip_agreed(1_000), "one plain relay's word for the tip is not signed against");
        *ANCHOR.lock().unwrap() = Some((1_000, std::time::Instant::now()));
        set(false, Some(1_000 - MARGIN));
        assert!(tip_agreed(1_000), "a second relay within the margin vouches for it");
        set(false, Some(100));
        assert!(!tip_agreed(1_000), "a far-ahead tip beside a second relay that disagrees is not signed against");
        set(false, None);
    }
    #[test]
    fn the_allowed_key_is_kept_unless_its_file_is_not_a_key() {
        let d = std::env::temp_dir().join(format!("nado-renew-key-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        let k1 = renew_keys_at(&d).unwrap();
        assert_eq!(renew_keys_at(&d).unwrap().public_key, k1.public_key, "a stored key is read back, not replaced");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let p = d.join("renew-key");
            fs::set_permissions(&p, fs::Permissions::from_mode(0o644)).unwrap();
            write_private(&p, &k1.stored()).unwrap();
            assert_eq!(fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600, "rewriting a loose file leaves it owner-only");
            fs::set_permissions(&p, fs::Permissions::from_mode(0o000)).unwrap();
            if fs::read_to_string(&p).is_err() {   // root reads a 000 file anyway; the case runs where the bits bite
                assert!(renew_keys_at(&d).is_err(), "an unreadable key file is an error, not a new key");
            }
            fs::set_permissions(&p, fs::Permissions::from_mode(0o600)).unwrap();
            assert_eq!(renew_keys_at(&d).unwrap().public_key, k1.public_key, "...and the key is still there afterwards");
        }
        fs::write(d.join("renew-key"), "not a key").unwrap();
        let k2 = renew_keys_at(&d).unwrap();
        assert_ne!(k2.public_key, k1.public_key);
        let kept: Vec<_> = fs::read_dir(&d).unwrap().filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with("renew-key.unreadable-")).collect();
        assert_eq!(kept.len(), 1, "a file that is not a key is moved aside, never deleted");
        fs::remove_dir_all(&d).unwrap();
    }
    #[test]
    fn without_tls_a_tip_is_held_to_the_last_one_read_over_https() {
        let _net = net();
        let set = |also_tip: i64| *DOORS.lock().unwrap() = Doors { at: None, also: None, tls: false, also_tip: Some(also_tip) };
        let ago = |s: u64| std::time::Instant::now().checked_sub(Duration::from_secs(s)).unwrap();
        *ANCHOR.lock().unwrap() = None;
        set(1_000);
        assert!(!tip_agreed(1_000), "no HTTPS read yet: two plain relays agreeing are not enough (one path can be both)");
        *ANCHOR.lock().unwrap() = Some((1_000, ago(600)));   // ten minutes ago: at most 120 blocks since, plus the margin
        set(1_100);
        assert!(tip_agreed(1_100), "a tip the chain can have reached since the HTTPS read is signed against");
        set(1_000_000);
        assert!(!tip_agreed(1_000_000), "two plain relays agreeing on a far-ahead tip are refused");
        set(1_151);
        assert!(!tip_agreed(1_151), "...even one block past what the chain can have made");
        *ANCHOR.lock().unwrap() = Some((1_000, ago(7 * 3600)));
        set(1_000);
        assert!(!tip_agreed(1_000), "an HTTPS reading older than six hours holds nothing up");
        *ANCHOR.lock().unwrap() = None;
        *DOORS.lock().unwrap() = Doors { at: None, also: None, tls: false, also_tip: None };
    }
    #[test]
    fn a_plain_http_answer_never_outranks_the_https_relay() {
        let _net = net();
        *TEST_SEEDS.lock().unwrap() = vec!["https://get.nadochain.com".into(), "http://1.2.3.4:9173".into(), "http://5.6.7.8:9173".into()];
        let s = |u: &str, h: i64| (u.to_string(), json!({"latest_block_height": h}));
        assert_eq!(best_of(&[s("https://get.nadochain.com", 100), s("http://1.2.3.4:9173", 9_999_999)]), Some(0),
            "a plain seed claiming a far higher tip does not take the look from HTTPS");
        assert_eq!(best_of(&[s("http://1.2.3.4:9173", 9_999_999), s("https://get.nadochain.com", 100)]), Some(1), "in either order");
        assert_eq!(best_of(&[s("http://1.2.3.4:9173", 100), s("http://5.6.7.8:9173", 105)]), Some(1), "between plain seeds, the further along");
        assert_eq!(best_of(&[s("http://1.2.3.4:9173", 105), s("http://5.6.7.8:9173", 105)]), Some(0), "on a tie, the earlier");
    }
    #[test]
    fn a_relay_whose_chain_id_is_not_a_name_is_not_read() {
        let _net = net();
        assert!(chain_id_ok("betanet-10") && chain_id_ok("t"), "real chain ids pass");
        for bad in ["", "x</script><script>location='https://e'</script>", "Betanet-10", "a\"b", "a b", &"a".repeat(41)] {
            assert!(!chain_id_ok(bad), "{bad:?} is refused");
        }
        let (a, _, _) = relay(100, vec![]);
        let _ = fs::remove_file(found_path());
        *TEST_SEEDS.lock().unwrap() = vec![a.clone()];
        assert!(pick().is_some(), "a relay on a named chain is read");
        let (evil, _, _) = relay_with(100, vec![], "x</script><script>alert(1)</script>");
        *TEST_SEEDS.lock().unwrap() = vec![evil];
        assert!(pick().is_none(), "a status whose chain_id is markup is read like no answer at all");
        *DOORS.lock().unwrap() = Doors { at: None, also: None, tls: false, also_tip: None };
    }
    #[test]
    fn a_plain_relays_yes_never_outvotes_a_trusted_relays_no() {
        let _net = net();
        *TEST_SEEDS.lock().unwrap() = vec!["https://get.nadochain.com".into(), "http://1.2.3.4:9173".into()];
        let d = vec!["https://get.nadochain.com".to_string(), "http://5.6.7.8:9173".to_string()];
        let yes = || Ok(json!({"result": true}));
        assert_eq!(post_answer(&d, vec![(true, Err("refused: lease too early".into())), (true, yes())]),
                   Err("refused: lease too early".into()), "the trusted refusal is what the owner is told");
        assert_eq!(post_answer(&d, vec![(true, yes()), (true, Err("x".into()))]), yes(), "a trusted yes is a yes");
        assert_eq!(post_answer(&d, vec![(false, Err("timed out".into())), (true, yes())]), yes(),
                   "with the trusted door unreachable, the plain one is all there is");
        let p = vec!["http://1.2.3.4:9173".to_string(), "http://5.6.7.8:9173".to_string()];
        assert_eq!(post_answer(&p, vec![(true, Err("no".into())), (true, yes())]), yes(), "between plain doors, any yes");
    }
    #[test]
    fn a_learned_relays_name_is_judged_again_at_every_connect() {
        // DNS rebinding (2026-12-19 review): public_relay judged the name once, at learn time
        let _net = net();
        TEST_LOOPBACK_RELAYS.with(|c| c.set(false));
        let (seed, _, _) = relay(10, vec![]);
        *TEST_SEEDS.lock().unwrap() = vec![seed.clone()];
        let seed_loc = seed.trim_start_matches("http://").to_string();
        assert!(resolve_public(&seed_loc).is_ok(), "a seed resolves to whatever its name says");
        assert!(resolve_public("10.1.2.3:80").is_err() && resolve_public("192.168.1.1:9173").is_err()
                && resolve_public("[::1]:80").is_err(), "any other host never resolves to a private address");
        assert!(resolve_public("1.1.1.1:80").map(|a| a.len() == 1).unwrap_or(false), "a public address passes");
        let (other, hits, _) = relay(10, vec![]);           // a non-seed on loopback: what a rebound name looks like
        assert!(get_at(&other, "/status").is_none() && hits.lock().unwrap().is_empty(), "and nothing is sent to it");
        assert!(get_at(&seed, "/status").is_some(), "while the seed is reached");
    }
    #[test]
    fn a_learned_https_relay_is_held_like_a_plain_one() {
        // the 2026-12-18 app review: /relays lists any node that advertises a relay_url, and a learned https:// stranger
        // counted as TLS, so with the seeds out of reach it skipped the ceiling, set the anchor and fed the relay list
        let _net = net();
        *TEST_SEEDS.lock().unwrap() = vec!["https://get.nadochain.com".into(), "http://1.2.3.4:9173".into()];
        assert!(trusted("https://get.nadochain.com"), "the HTTPS seed is trusted");
        assert!(!trusted("https://stranger.example"), "an HTTPS relay that is not a seed is not");
        assert!(!trusted("http://1.2.3.4:9173"), "nor is a plain seed");
        let s = |u: &str, h: i64| (u.to_string(), json!({"latest_block_height": h}));
        assert_eq!(best_of(&[s("http://1.2.3.4:9173", 100), s("https://stranger.example", 105)]), Some(1),
            "a stranger's HTTPS earns no rank over a plain seed: only the height decides between untrusted relays");
        assert_eq!(best_of(&[s("https://stranger.example", 9_999_999), s("https://get.nadochain.com", 100)]), Some(1),
            "and never outranks the HTTPS seed");

        // a whole look over a learned relay: seeds out of reach, the stranger is the only one answering, far ahead
        let (c, _, _) = relay(5_000_000, vec![]);
        let stranger = c.replacen("http://", "https://", 1);
        let (shut, _, _) = relay(1, vec![]);
        *TEST_SEEDS.lock().unwrap() = vec![shut.replacen("http://", "https://", 1)];
        *ANCHOR.lock().unwrap() = None;
        *DOORS.lock().unwrap() = Doors { tls: trusted(&stranger), at: Some(stranger.clone()), also: None, also_tip: None };
        assert!(!DOORS.lock().unwrap().tls, "a look on a learned HTTPS relay is not a TLS look");
        assert!(!tip_agreed(5_000_000), "so its far-ahead tip is not signed against");
        *DOORS.lock().unwrap() = Doors { at: None, also: None, tls: false, also_tip: None };
        let _ = fs::remove_file(found_path());
    }
    #[test]
    fn time_left_is_the_wallets() {
        let s = secs_left(&json!({"reg_epoch": 100, "devbind": {"lease_epochs": 360}}), &json!({"registered_present": true, "epoch": 400, "block_time": 6}));
        assert_eq!(s, Some(21_600));
        assert_eq!(secs_left(&json!({"reg_epoch": 10}), &json!({"registered_present": false, "epoch": 10})), None);
    }
    #[test]
    fn it_renews_only_a_permanent_binding_that_installed_its_key() {
        let k = keys();
        let ck = k.cfg_key();
        let cfg = Some(json!({"v": 1, "keys": ["aa", k.public_key], "sign": ["ID", 0], "reconf": ["ID", 0], "renew": ["ID", 1]}));
        let perm = json!({"devbind": {"mode": "perm", "cls": "ek"}});
        assert_eq!(kind(&perm, &cfg, &ck), Kind::Auto);
        assert_eq!(kind(&perm, &None, &ck), Kind::NotAllowed);
        let sign = Some(json!({"v": 1, "keys": ["aa", k.public_key], "sign": ["THRESHOLD", 1, [["ID", 0], ["ID", 1]]], "reconf": ["ID", 0]}));
        assert_eq!(kind(&perm, &sign, &ck), Kind::NotAllowed, "the signing policy is not the renew policy");
        assert_eq!(kind(&json!({"devbind": {"mode": "lease", "cls": "tpm"}}), &cfg, &ck), Kind::Hello);
        assert_eq!(kind(&json!({"devbind": {"mode": "lease", "cls": "android-key"}}), &cfg, &ck), Kind::Phone);
        // a key of another scheme is named [alg, pubkey]: the bare pubkey of it is not this renewer
        let f = RenewKey::from_seed("slhdsa128f", [0x11; 32]).unwrap();
        let cf = Some(json!({"v": 1, "keys": ["aa", ["slhdsa128f", f.public_key]], "sign": ["ID", 0], "reconf": ["ID", 0], "renew": ["ID", 1]}));
        assert_eq!(kind(&perm, &cf, &f.cfg_key()), Kind::Auto);
        let bare = Some(json!({"v": 1, "keys": ["aa", f.public_key], "sign": ["ID", 0], "reconf": ["ID", 0], "renew": ["ID", 1]}));
        assert_eq!(kind(&perm, &bare, &f.cfg_key()), Kind::NotAllowed);
    }
    #[test]
    fn a_matured_pending_config_is_the_live_one() {
        let acc = json!({"auth": {"v": 1}, "auth_pending": {"eff": 100, "cfg": {"v": 2}}});
        assert_eq!(effective_cfg(&acc, 99).unwrap()["v"], 1);
        assert_eq!(effective_cfg(&acc, 100).unwrap()["v"], 2);
    }
    #[test]
    fn the_standard_rhythm_renews_at_eighty_percent_like_the_wallet() {
        // the trial account of 2026-12-13: reg 11142, a 1680-epoch lease, now 11185 -> due at 12486, 1301 epochs away
        let acc = json!({"reg_epoch": 11142, "devbind": {"lease_epochs": 1680}});
        assert_eq!(next_secs(STANDARD, &acc, &json!({"registered_present": true, "epoch": 11185, "block_time": 6})), Some(1301 * 360));
        assert_eq!(next_secs(STANDARD, &acc, &json!({"registered_present": true, "epoch": 13000, "block_time": 6})), Some(0));
        assert_eq!(next_secs(STANDARD, &acc, &json!({"registered_present": false, "epoch": 11185})), None);
    }
    #[test]
    fn each_rhythm_is_due_at_its_own_point_or_lapsed() {
        let acc = json!({"reg_epoch": 100, "devbind": {"lease_epochs": 1680}});
        let at = |e: i64| json!({"registered_present": true, "epoch": 100 + e});
        assert!(!due(STANDARD, &acc, &at(1343)) && due(STANDARD, &acc, &at(1344)));
        assert!(!due(LATE, &acc, &at(1511)) && due(LATE, &acc, &at(1512)));
        // EARLY: the first multiple of the fidelity gap at or past half the lease (840 -> 768)
        assert!(!due(EARLY, &acc, &at(767)) && due(EARLY, &acc, &at(768)));
        for r in [EARLY, STANDARD, LATE] { assert!(due(r, &acc, &json!({"registered_present": false, "epoch": 101}))); }
    }
    #[test]
    fn every_rhythm_renews_inside_the_lease_and_never_short_of_the_fidelity_gap() {
        for lease in [360, 1680, 2160, 10080] {
            for r in [EARLY, STANDARD, LATE] {
                let g = gap(r, lease);
                assert!(g < lease && g >= MIN_GAP, "lease {lease} rhythm {r}: {g}");
            }
            assert_eq!(gap(EARLY, lease) % MIN_GAP, 0, "early earns fidelity at every renewal");
        }
        assert_eq!(gap(EARLY, 2160), 960);
        assert_eq!(every_secs(&json!({"devbind": {"lease_epochs": 1680}}), &json!({"block_time": 6})), [768 * 360, 1344 * 360, 1512 * 360]);
    }
    #[test]
    fn a_failed_try_waits_longer_each_time_then_hourly() {
        assert_eq!([1, 2, 3, 4, 5, 9].map(backoff_secs), [120, 300, 900, 1800, 3600, 3600]);
        assert_eq!(backoff_secs(0), 120);
    }
    #[test]
    fn one_renewal_per_epoch_and_fidelity_only_past_the_gap() {
        let acc = json!({"reg_epoch": 100});
        assert!(renewed_this_epoch(&acc, &json!({"epoch": 100})) && !renewed_this_epoch(&acc, &json!({"epoch": 101})));
        assert_eq!(earns_in_secs(&acc, &json!({"registered_present": true, "epoch": 100 + 190, "block_time": 6})), 2 * 360);
        assert_eq!(earns_in_secs(&acc, &json!({"registered_present": true, "epoch": 100 + 192, "block_time": 6})), 0);
        assert_eq!(earns_in_secs(&acc, &json!({"registered_present": false, "epoch": 101})), 0);
    }
    #[test]
    fn the_renewal_is_a_statement_free_register_signed_by_its_own_key() {
        let k = keys();
        let t = renewal("3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f", "betanet-10", 1000, &k).unwrap();
        assert_eq!((t["recipient"].as_str(), t["data"].as_str(), t["max_block"].as_i64(), t["fee"].as_i64()),
                   (Some("register"), Some(""), Some(1030), Some(0)));
        assert!(t.get("device").is_none() && t.get("public_key").is_none());
        assert_eq!(t["signature"][0]["public_key"], k.public_key.as_str());
        let mut body = t.as_object().unwrap().clone();
        body.remove("txid"); body.remove("signature");
        assert_eq!(tx::create_txid(&body), t["txid"].as_str().unwrap(), "the txid commits the body as the chain hashes it");
    }
    #[test]
    fn the_offer_carries_the_address_key_and_proof() {
        let k = keys();
        let u = offer_url("3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f", "betanet-10", &k).unwrap();
        let parts: Vec<&str> = u.split("#renew=").nth(1).unwrap().split('.').collect();
        assert_eq!((parts.len(), parts[1], parts[1].len()), (3, k.public_key.as_str(), 2624));
        let f = RenewKey::from_seed("slhdsa128f", [0x11; 32]).unwrap();
        let u = offer_url("3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f", "betanet-10", &f).unwrap();
        let parts: Vec<&str> = u.split("#renew=").nth(1).unwrap().split('.').collect();
        assert_eq!((parts.len(), parts[1], parts[2].len(), parts[3].len()), (4, "slhdsa128f", 64, 2 * 17088), "another scheme names itself");
    }
    #[test]
    fn a_stored_key_keeps_its_scheme_and_a_new_one_is_slh_dsa_128f() {
        let old = RenewKey::parse(&"11".repeat(32)).unwrap();
        assert_eq!((old.alg.as_str(), old.public_key.len()), ("mldsa44", 2624), "a renewer made before keeps its ML-DSA-44 key");
        for alg in SCHEMES {
            let k = RenewKey::from_seed(alg, [0x22; 32]).unwrap();
            let back = RenewKey::parse(&k.stored()).unwrap();
            assert_eq!((back.alg.as_str(), back.public_key.as_str()), (alg, k.public_key.as_str()));
            let e = k.entry(&"ab".repeat(32)).unwrap();
            assert_eq!(e.get("alg").is_some(), alg != "mldsa44", "only another scheme names itself in the entry");
        }
        assert_eq!(RENEW_SCHEME, "slhdsa128f");
        assert!(RenewKey::parse("rsa:00").is_err() && RenewKey::parse("slhdsa128f:00").is_err());
    }
    /// Writes tests/vectors/renew_key_vectors.json — what this crate produces, which
    /// tests/test_a_renew_key_renews_its_own_device_and_nothing_else.py verifies with the NODE's own code (the proof of
    /// possession under auth_ops.renew_pop_message, the txid under create_txid, the signature entry under verify_entries).
    /// Regenerate after a change here: cargo test --release -- --ignored write_vectors
    #[test]
    #[ignore]
    fn write_vectors() {
        let addr = "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f";
        let one = |k: &RenewKey| json!({"alg": k.alg, "seed": tx::hex(&k.seed), "public_key": k.public_key, "chain_id": "betanet-10",
            "address": addr, "pop": renew_pop(addr, "betanet-10", k).unwrap(), "renewal": renewal(addr, "betanet-10", 670000, k).unwrap()});
        let mut v = one(&keys());
        v["schemes"] = json!(SCHEMES.iter().map(|a| one(&RenewKey::from_seed(a, [0x33; 32]).unwrap())).collect::<Vec<_>>());
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/vectors/renew_key_vectors.json");
        std::fs::write(p, serde_json::to_string_pretty(&v).unwrap() + "\n").unwrap();
    }
    #[test]
    fn addresses() {
        assert!(valid("3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f") && !valid("hello"));
        assert!(!valid(&("ndo".to_string() + &"a".repeat(45))), "the retired ndo form is not an address");
    }
}

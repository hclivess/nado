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
use std::{fs, path::PathBuf, time::{Duration, Instant}};
pub use nado_tpm_attest::tx;
/// The TPM chip enrolment (the old standalone helper), for the one app that proves a PC's chip too (apps/nado-tray).
pub use nado_tpm_attest as attest;
use serde_json::{json, Map, Value};

pub const RELAY: &str = "https://get.nadochain.com";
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
pub fn dir() -> PathBuf { dirs::config_dir().unwrap_or_else(std::env::temp_dir).join("nado-renew") }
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
pub fn renew_keys() -> Result<RenewKey, String> {
    let p = dir().join("renew-key");
    if let Ok(s) = fs::read_to_string(&p) {
        if let Ok(k) = RenewKey::parse(&s) { return Ok(k); }
    }
    let mut seed = [0u8; 32];
    nado_tpm_attest::rand_bytes(&mut seed);
    let k = RenewKey::from_seed(RENEW_SCHEME, seed)?;
    fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    write_private(&p, &k.stored())?;
    Ok(k)
}
fn write_private(p: &std::path::Path, s: &str) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(p).map_err(|e| e.to_string())?;
        f.write_all(s.as_bytes()).map_err(|e| e.to_string())
    }
    #[cfg(not(unix))]
    { fs::write(p, s).map_err(|e| e.to_string()) }
}
/// "ndo" + 45 alphanumerics, or the 50-hex form the relay answers for.
pub fn valid(a: &str) -> bool {
    (a.len() == 48 && a.starts_with("ndo") && a[3..].chars().all(|c| c.is_ascii_alphanumeric()))
        || (a.len() == 50 && a.chars().all(|c| c.is_ascii_hexdigit()))
}

// ---- the chain ---------------------------------------------------------------------------------------------------------
fn agent() -> ureq::Agent {
    #[cfg(windows)]
    { ureq::AgentBuilder::new().tls_connector(std::sync::Arc::new(native_tls::TlsConnector::new().expect("tls"))).timeout(Duration::from_secs(20)).build() }
    #[cfg(not(windows))]
    { ureq::AgentBuilder::new().timeout(Duration::from_secs(20)).build() }
}
pub fn get(path: &str) -> Option<Value> { agent().get(&format!("{RELAY}{path}")).call().ok()?.into_json().ok() }
fn post(path: &str, body: &Value) -> Result<Value, String> {
    match agent().post(&format!("{RELAY}{path}")).send_json(body.clone()) {
        Ok(r) => r.into_json().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(_, r)) => Err(r.into_string().unwrap_or_default()),
        Err(e) => Err(e.to_string()),
    }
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

/// One look at the chain for one address, and a renewal when it is due under the owner's rhythm and this renewer may sign it.
pub struct Renewer {
    pub keys: RenewKey, pub chain_id: Option<String>, pub rhythm: u8,
    pending: Option<(i64, i64)>, retry_at: Option<Instant>, fails: u32, last_err: Option<String>,
}
impl Renewer {
    pub fn new(keys: RenewKey) -> Self { Renewer { keys, chain_id: None, rhythm: load_rhythm(), pending: None, retry_at: None, fails: 0, last_err: None } }
    pub fn tick(&mut self, addr: &str) -> Option<View> { self.look(addr, false) }
    /// The owner's "Renew now": skips the rhythm and the backoff — never the node's one renewal per epoch, never a second
    /// renewal while one is on its way.
    pub fn renew_now(&mut self, addr: &str) -> Option<View> { self.look(addr, true) }
    fn look(&mut self, addr: &str, force: bool) -> Option<View> {
        let st = get("/status")?;
        let tip = st["latest_block_height"].as_i64()?;
        let chain_id = st["chain_id"].as_str()?.to_string();
        self.chain_id = Some(chain_id.clone());
        let acc = get(&format!("/get_account?address={addr}"))?;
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
            if reg > at_reg { self.pending = None; renewed = true; } else if tip > target { self.pending = None; }
        }
        if renewed { self.fails = 0; self.last_err = None; self.retry_at = None; }
        let waited = self.retry_at.map(|t| Instant::now() >= t).unwrap_or(true);
        let mut manual = None;
        if force {
            manual = Some(if k != Kind::Auto { Manual::NotAllowed } else if self.pending.is_some() { Manual::InFlight }
                          else if renewed_this_epoch(&acc, &ms) { Manual::Already } else { Manual::Failed });
        }
        // a tap never sends a second renewal in one epoch, nor one while another is on its way
        let go = k == Kind::Auto && self.pending.is_none() && !renewed_this_epoch(&acc, &ms)
            && (force || (waited && due(self.rhythm, &acc, &ms)));
        if go {
            match renewal(addr, &chain_id, tip, &self.keys).and_then(|t| post("/submit_transaction", &t)) {
                Ok(r) if r["result"].as_bool() == Some(true) => {
                    self.pending = Some((tip + MARGIN, reg)); self.retry_at = None;
                    if force { manual = Some(Manual::Sent); }
                }
                Ok(r) => refused = Some(r["message"].as_str().map(String::from).unwrap_or_else(|| r.to_string())),
                Err(e) => refused = Some(e),
            }
            if let Some(e) = &refused {
                // counted, its reason kept, and tried again after the backoff — not on the next look
                self.fails += 1; self.last_err = Some(e.clone());
                self.retry_at = Some(Instant::now() + Duration::from_secs(backoff_secs(self.fails)));
            }
        }
        let retry_in = self.retry_at.filter(|_| self.fails > 0).map(|t| t.saturating_duration_since(Instant::now()).as_secs() as i64);
        Some(View { secs: secs_left(&acc, &ms), kind: k, renewed, refused: refused.or_else(|| self.last_err.clone().filter(|_| self.fails > 0)),
                    next: next_secs(self.rhythm, &acc, &ms), fails: self.fails, retry_in,
                    every: every_secs(&acc, &ms), earns_in: earns_in_secs(&acc, &ms),
                    gap_secs: MIN_GAP * 60 * block_time(&ms), manual })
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
    s
}

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const USAGE: &str = "usage: nado-tray --headless <address> | --once [address] | --renew-now [address] | --offer [address] | --rhythm early|standard|late | --version   (doc/renewal.md)";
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
    let addr = args.iter().find(|a| valid(a)).cloned().or_else(load_addr);
    let Some(addr) = addr else {
        eprintln!("{USAGE}");
        return 2;
    };
    save_addr(&addr);
    let keys = match renew_keys() { Ok(k) => k, Err(e) => { eprintln!("cannot keep this renewer's key: {e}"); return 1; } };
    let mut r = Renewer::new(keys);
    match flag.as_deref() {
        Some("--offer") => {
            let cid = get("/status").and_then(|s| s["chain_id"].as_str().map(String::from));
            match cid.map(|c| offer_url(&addr, &c, &r.keys)) {
                Some(Ok(u)) => println!("{u}"),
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
    fn keys() -> RenewKey { RenewKey::from_seed("mldsa44", [0x11; 32]).unwrap() }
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
        assert!(valid(&("ndo".to_string() + &"a".repeat(45))) && valid("3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f") && !valid("hello"));
    }
}

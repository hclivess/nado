//! The four-message enrolment, from the machine that owns the chip.
//!
//! WHAT THIS DOES THAT A BROWSER CANNOT. A WebAuthn ceremony asks the platform for an attestation and
//! the platform decides. For a large share of machines it decides "no" — the vendor's attestation
//! service has no authority registered for the chip — and there is no client-side appeal. This talks
//! to the TPM directly, so the platform is not in the loop at all.
//!
//! THE CLIENT CANNOT HURRY THE EXCHANGE, and that is the whole design rather than a limitation. Each
//! message must be published strictly later than the one it answers, so the client sends one, waits
//! for it to land, waits for the drawn challengers to answer, and only then continues. A client that
//! sent everything at once would be describing a proof rather than producing one.

use crate::colour::{bad, dim, head, id, ok, warn};
use crate::http::{printable, Relay};
use crate::chip::{self, Chip};
use crate::tx;
use serde_json::{json, Map, Value};
use std::sync::Mutex;
use std::thread::sleep;
use std::time::{Duration, Instant};

/// Identifies the binary in its own output — see run_interactive.
pub const BUILD: &str = env!("NADO_BUILD");

/// Relays to try, in order, when none was given.
///
/// PORT 80 FIRST, because the node's own port is the thing most likely to be blocked. A home or office
/// network that filters outbound traffic, and a host firewall deciding what an unsigned download may do,
/// both let 80 through and both stop 9173 — a real machine failed here with nothing but "connection
/// attempt failed", on a network where the relay was up and answering everyone else. The hostname is
/// served over plain HTTP by the same relay, so this needs no TLS in a program people download and run.
///
/// The numeric address stays as the fallback: it needs no DNS, which is the other thing that breaks.
/// A seed that stops answering is DROPPED here, not left in: these are the ONLY relays the run relay and the registration
/// check may come from (pick_relay, present_on_chain), so a dead entry is a seed that can never vouch, and every
/// unreachable one narrows the set a person's enrolment depends on (208.87.242.141 refused connections and
/// 173.242.56.148 stopped answering; both removed 2026-12-17, on the operator's word). Check every entry's /status when a release is cut.
///
/// HTTPS FIRST (2026-12-18 app review): the enrolment ran over plain HTTP end to end, so anyone on the path could block or
/// rewrite it. `https://get.nadochain.com` is tried first whenever the program carries TLS (the tray lends nado-renew's,
/// http::set_tls_transport), and choose_relay keeps it whenever it is current. The plain entries stay for a network that
/// filters 443, which is no worse than before. INVARIANT: the https seed stays first here and in nado-renew's SEEDS.
pub const DEFAULT_RELAYS: [&str; 5] = [
    "https://get.nadochain.com",
    "get.nadochain.com:80",       // port 80: the one a filtered network lets through
    "38.242.201.206:9173",
    "185.100.232.131:9173",
    "89.143.197.28:9173",
];
pub const DEFAULT_RELAY: &str = DEFAULT_RELAYS[0];

/// The refundable enrolment bond, in raw units (protocol.py TPM_ENROL_BOND, 10 NADO; "A COPIED CERTIFICATE BLOCKS NOBODY
/// WHO BONDS"). A chip's first enrolment is free; while another enrolment of the same chip is open — a copied certificate
/// can open one — a tpm_enrol carrying exactly this amount opens beside it, and the chain pays it back to `data.refund`
/// (the wallet this run vouches for) when the window ends. INVARIANT: equal to protocol.TPM_ENROL_BOND
/// (tests/test_a_bonded_enrolment_opens_beside_a_copied_one_and_its_bond_returns.py reads this line).
pub const ENROL_BOND: u64 = 100_000_000_000;
/// The same amount as the wallet's #pay link writes it (NADO, not raw units).
pub const ENROL_BOND_NADO: &str = "10";
/// How many fresh attestation keys a run may take when a copier opened its exact enrolment id first. Each copy costs the
/// copier a bond of its own (only the first open enrolment of a chip is free), so this bounds the run, not the defence.
const MAX_ATTEMPT: u32 = 3;
/// While waiting for the bond, how many polls (POLL each) between tries of the FREE form — ~3 minutes.
const BOND_RECHECK: u32 = 18;
/// The node's refusal of a FREE tpm_enrol while another enrolment of the chip is open (ops/transaction_ops), and the clause
/// it appends only once the bond rule is live. The run offers the bond ONLY when both are present, so before
/// TPM_ENROL_BOND_HEIGHT (or against a relay that does not take bonds) nobody is asked to send coins the chain would refuse.
/// INVARIANT: if either message changes on the node, change it here and in bond_offered's test.
const CHIP_BUSY: &str = "this chip already has an enrolment in progress";
const BOND_CLAUSE: &str = "enrolment bond";

/// The node's refusal of ANY amount on a tpm_enrol before TPM_ENROL_BOND_HEIGHT (ops/transaction_ops "fee-exempt and
/// carries no amount"). INVARIANT: if the node's words change, change these and their test.
const BOND_REFUSED: &str = "carries no amount";

enum Corroborated { Busy, Accepted, Unconfirmed }

/// The machine a seed reaches, for the "another host" rule. get.nadochain.com (https and port 80) IS the relay at
/// 38.242.201.206 behind a proxy (bond-flow review 2026-12-19): comparing host strings let that one machine
/// corroborate its own refusal. INVARIANT: every name or address that reaches the same node maps to one key here; a seed
/// added to DEFAULT_RELAYS that fronts another seed's machine must be added to this list.
fn machine(host: &str) -> &str {
    match host {
        "get.nadochain.com" | "38.242.201.206" | "nadochain.com" | "www.nadochain.com" => "relay-206",
        h => h,
    }
}

/// Ask up to three relays on hosts other than `relay`'s whether the free enrolment is really refused with the bond
/// offered: the first that answers decides. A relay can lie about a refusal, never about an acceptance it then has to
/// land — and an accepted enrolment is awaited on chain like any other (submit_built).
fn corroborate_busy(relay: &Relay, keys: &tx::Keys, signer: &str, data: &Value) -> Corroborated {
    for r in seeds().iter().filter_map(|c| Relay::parse(c).ok()).filter(|r| machine(&r.host) != machine(&relay.host)).take(3) {
        match submit_amount(&r, keys, signer, "tpm_enrol", 0, data.clone()) {
            Ok(()) => return Corroborated::Accepted,
            Err(e) if bond_offered(&e) => return Corroborated::Busy,
            Err(_) => continue,
        }
    }
    Corroborated::Unconfirmed
}

/// Whether a refusal says another enrolment of this chip is open AND that the bond would open this one beside it.
fn bond_offered(refusal: &str) -> bool {
    refusal.contains(CHIP_BUSY) && refusal.contains(BOND_CLAUSE)
}

/// The seeds this process can reach: an https one only when a TLS transport is registered, so a build without one does
/// not spend a probe (and a "did not answer" line) on an address it can never dial.
fn seeds() -> Vec<&'static str> {
    DEFAULT_RELAYS.iter().copied().filter(|c| !c.starts_with("https://") || crate::http::has_tls()).collect()
}

/// The first relay that answers, then everything that relay knows about.
///
/// ONE RELAY IS A SINGLE POINT OF FAILURE for something that takes twenty minutes. The enrolment is
/// entirely on chain — any node can serve it — so there is no reason to bind a run to the host that
/// happened to be compiled in. The list below is a STARTING POINT, not the network: whichever of them
/// answers is asked for its peers, so the client ends up choosing among every relay that node can see,
/// and a host that goes down mid-enrolment is not the end of the attempt.
fn relay_candidates() -> Vec<String> {
    let mut out: Vec<String> = seeds().iter().map(|s| s.to_string()).collect();
    for cand in seeds() {
        let r = match Relay::parse(cand) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let text = match r.get("/peers") {
            Ok(t) => t,
            Err(_) => continue,
        };
        if let Ok(Value::Array(peers)) = serde_json::from_str::<Value>(&text) {
            for p in peers {
                if let Some(ip) = p.as_str() {
                    // IPv6 needs brackets before a port can be appended, and a client on an IPv4-only
                    // network cannot use one anyway — skip rather than build an address that hangs.
                    if ip.contains(':') {
                        continue;
                    }
                    // A LISTED PEER IS ANOTHER RELAY'S WORD, so it is used only if it is a public IPv4 address: a relay
                    // that listed 192.168.1.1 would otherwise have this program probe the owner's own network.
                    match ip.parse::<std::net::Ipv4Addr>() {
                        Ok(a) if crate::http::is_public(a.into()) => {}
                        _ => continue,
                    }
                    let hp = format!("{ip}:9173");
                    if !out.contains(&hp) {
                        out.push(hp);
                    }
                }
            }
        }
        break;                                  // one relay's view is enough to learn the rest
    }
    out
}

/// How far a relay may trail the best height seen and still be used. An enrolment spans many blocks,
/// so a few blocks of propagation lag is normal and irrelevant; hundreds mean the node is not
/// participating in the chain this enrolment has to land on.
const RELAY_STALE_BLOCKS: i64 = 120;

/// Height a relay reports, or None when it does not answer or does not say.
fn relay_height(r: &Relay) -> Option<i64> {
    let text = r.get("/status").ok()?;
    let v: Value = serde_json::from_str(&text).ok()?;
    crate::tx::set_address_format(&v);          // before any key is derived: every relay of a chain reports the same
    v.get("latest_block_height").and_then(|x| x.as_i64())
}

/// The most CURRENT relay that answers — not merely the first one that does.
///
/// ANSWERING IS NOT THE SAME AS PARTICIPATING (2026-09-13). This took the first relay to answer
/// `/status`, and a wedged node answers that instantly, correctly-shaped, forever. On the day this was
/// written get.nadochain.com — DEFAULT_RELAYS[0], the first thing every run tries — sat 5,200 blocks
/// behind the chain for eleven hours while answering every request in milliseconds. Every enrolment
/// started that day picked it, and the enrolment is a four-message exchange in which each message must
/// LAND before the next is sent: against a relay whose mempool never produces, the run cannot progress
/// and cannot say why.
///
/// So probe the candidates and read what height each is actually at.
///
/// THE MIDDLE, NOT THE TOP (2026-12-17 review). Taking the highest claim let any relay in a /peers list that said
/// "block 9223372036854775807" become the one this run trusted for its records, its chain id and its last line.
/// The run's relay is now the most current of those that sit with the rest: at most RELAY_AHEAD_BLOCKS above the
/// median claim (lower median, so a liar is never half of the middle) and no more than RELAY_STALE_BLOCKS below it.
/// Relays outside that band are named and skipped. INVARIANT: no single relay's claim can move the band.
/// ONLY THE COMPILED-IN SEEDS ARE CANDIDATES HERE (2026-12-17 third review). /peers is one seed's word, and a seed that
/// listed twenty addresses of its own, all claiming one height, outvoted every other relay in the median and made one
/// of them the run's relay. A peer is still used where nothing rests on its word (the proof broadcast, which every
/// relay re-verifies); the relay this run trusts, and the one confirming a registration, is always a seed.
/// INVARIANT: pick_relay and present_on_chain read seeds() (the compiled-in DEFAULT_RELAYS), never relay_candidates().
fn pick_relay() -> String {
    let cands: Vec<String> = seeds().iter().map(|s| s.to_string()).collect();
    let mut seen: Vec<(String, i64)> = Vec::new();
    for cand in &cands {
        let r = match Relay::parse(cand) {
            Ok(r) => r,
            Err(_) => continue,
        };
        match relay_height(&r) {
            Some(h) => seen.push((cand.clone(), h)),
            None => println!("  {} {}", warn(".."),
                             dim(&format!("{} did not answer; trying the next relay", printable(cand, 80)))),
        }
    }
    // Nothing answered at all. Keep the compiled-in default so the caller's own error path reports the real failure
    // (no network / everything blocked) rather than this function inventing one.
    let Some((chosen, top, skipped)) = choose_relay(&seen) else { return seeds()[0].to_string() };
    for (cand, h) in skipped {
        let why = if h > top { format!("claims block {h}, ahead of every other relay") }
                  else { format!("is {} blocks behind the chain", top - h) };
        println!("  {} {}", warn(".."), dim(&format!("{} {why} — skipping it", printable(&cand, 80))));
    }
    println!("  {} {}", ok(".."), dim(&format!("using {chosen} at block {top}")));
    chosen
}

/// How far above the median claim a relay may be and still be the one used: honest relays sit within a block or two.
const RELAY_AHEAD_BLOCKS: i64 = 3;

/// (the relay to use, its height, the relays skipped with their claims) from the answers in `seen`, in candidate order;
/// ties keep the earlier candidate. None when nothing answered. Pure, so the choice is tested without a network.
fn choose_relay(seen: &[(String, i64)]) -> Option<(String, i64, Vec<(String, i64)>)> {
    let mut hs: Vec<i64> = seen.iter().map(|s| s.1).collect();
    if hs.is_empty() {
        return None;
    }
    hs.sort_unstable();
    let mid = hs[(hs.len() - 1) / 2];
    let fits = |h: i64| h <= mid.saturating_add(RELAY_AHEAD_BLOCKS) && h >= mid.saturating_sub(RELAY_STALE_BLOCKS);
    let mut best: Option<(String, i64)> = None;
    for (c, h) in seen {
        if fits(*h) && best.as_ref().map_or(true, |b| *h > b.1) {
            best = Some((c.clone(), *h));
        }
    }
    // AN HTTPS SEED THAT ANSWERED IS THE RELAY USED, WHATEVER THE PLAIN ONES CLAIM (2026-12-19 review): this used to keep
    // it only while it was within 2 blocks of the best plain claim, and every plain reply can be rewritten on the path —
    // four plain seeds saying "tip + 3" (or "+ 200", moving the median off it) walked the run off HTTPS. Plain claims
    // now never outrank or exclude an authenticated one; a seed that truly lags only slows this run.
    // INVARIANT: no plain-HTTP reply can make the run leave an HTTPS seed that answered.
    let tls = seen.iter().filter(|(c, _)| c.starts_with("https://")).max_by_key(|(_, h)| *h).cloned();
    let (chosen, top) = tls.or(best)?;
    let skipped = seen.iter().filter(|s| !fits(s.1)).cloned().collect();
    Some((chosen, top, skipped))
}

const POLL: Duration = Duration::from_secs(10);

/// WHERE A RUN IS, for a face that has no console. The tray proves the chip on a thread of a windowed program, where every
/// line this file prints goes nowhere: an owner watched one unchanging "Proving this PC's chip…" for the ~10 minutes of a
/// four-message exchange and could not tell a delayed draw from a dead run (operator 2026-12-16, "make it a nice user
/// experience"). Each state the console names is also handed to `on_step`, so the tray's menu line can say it.
#[derive(Clone, Debug, PartialEq)]
pub enum Step {
    /// the chip answered and its maker's certificate chain was read
    ChipRead,
    /// the enrolment is being published (or re-published over an expired one)
    Publishing,
    /// on chain; the checkers are drawn at block `at`, `left` blocks from the tip
    Drawing { at: i64, left: i64 },
    /// drawn; `got` of `want` challenges have arrived
    Answering { got: usize, want: usize },
    /// every challenge is in; the chip is opening them
    Opening,
    /// Windows refused that step to a user who is not an administrator; it is asking once to run it elevated
    Elevating,
    /// committed; `got` of `want` checkers have revealed
    Revealing { got: usize, want: usize },
    /// proven; registering and handing the proof to the wallet
    Handing,
    /// another enrolment of this chip is open, so this one needs the refundable bond (ENROL_BOND): `to` is this run's
    /// own enrolment identity, which the owner pays from their wallet; the bond returns to that wallet when the window ends
    Bond { to: String },
}
type Sink = Box<dyn Fn(Step) + Send>;
static SINK: Mutex<Option<Sink>> = Mutex::new(None);
/// Hand every later Step of every run to `f` (one sink per process: the tray sets it once at start).
pub fn on_step(f: impl Fn(Step) + Send + 'static) {
    if let Ok(mut g) = SINK.lock() { *g = Some(Box::new(f)); }
}
fn step(s: Step) {
    if let Ok(g) = SINK.lock() { if let Some(f) = g.as_ref() { f(s) } }
}

/// How long to wait for a submitted message to be included before sending another.
///
/// A MESSAGE TAKES BLOCKS TO LAND, AND THE CLIENT MUST NOT KEEP SENDING WHILE IT WAITS. Publishing on
/// every poll produced a pool full of duplicates twice: once when the transaction could never be
/// included at all, and again when it could — each duplicate of an enrolment supersedes the last and
/// re-draws its challengers, so a client racing itself would reset the very set it is waiting on. The
/// chain refuses the duplicates, but only after they have cost a round trip each.
const AWAIT_INCLUSION: Duration = Duration::from_secs(90);

/// How long to watch for an auto-signing wallet to collect a handed-back proof before telling the owner
/// to do it by hand. Long enough for a couple of blocks plus the wallet's own poll interval, short
/// enough that someone whose wallet is closed is not left staring at a spinner.
const WALLET_PICKUP_WAIT: Duration = Duration::from_secs(60);

/// HOW OFTEN TO SAY SOMETHING WHILE WAITING ON A DRAW. There is deliberately no "give up and rotate the
/// attestation key" path any more; see the waiting branch below for why rotating cannot work.
const REPORT_EVERY: u32 = 18;
const GIVE_UP: Duration = Duration::from_secs(60 * 90);

/// Enrol with an identity this machine resolves for itself. No prompting and nothing pasted: the
/// enrolment proves a CHIP, not an owner, so it needs no secret from a person — and a program that
/// asks a user to paste a private key teaches a habit that is otherwise the definition of a scam.
pub fn run_auto(relay_arg: &str, vouch_override: Option<String>) -> Result<(), String> {
    crate::colour::enable();
    // A --vouch THAT IS NOT AN ADDRESS STOPS HERE, before any relay, identity file or chip is touched. INVARIANT: first.
    let vouch_override = vouch_override.map(|a| a.trim().to_ascii_lowercase());   // the chain's form is lowercase hex
    if let Some(a) = vouch_override.as_deref().filter(|a| !tx::address_ok(a)) {
        return Err(format!("--vouch needs a NADO address (as the wallet copies it); {} is not one", printable(a, 80)));
    }
    let relay = Relay::parse(relay_arg)?;
    let _ = relay_height(&relay);   // the chain's address format, before the identity's address is derived (see run())
    // The signing identity and the identity being VOUCHED FOR are different things, and separating
    // them is what removes every prompt. Enrolment messages are signed by a key this machine owns;
    // the chip's certify then names whichever address the wallet asked for.
    let (keys, path) = load_or_create_identity()?;
    let own_address = keys.address.clone();
    // SAY WHOSE IDENTITY THIS BINDS, ALWAYS, INCLUDING THE FALLBACK. An earlier build printed this
    // line only when an address had been found, so when a rename dropped the address out of the
    // filename the program said nothing at all and proceeded to enrol its own throwaway identity.
    // Silence read as "fine". The whole value of an enrolment is WHICH identity gains the weight, so
    // the fallback is the case that most needs announcing, not the one to stay quiet about.
    let (vouch_for, source) = match vouch_override {
        Some(a) => (a.trim().to_string(), "from --vouch on the command line"),
        None => (own_address.clone(), "NO ADDRESS GIVEN — this enrols the throwaway identity \
                                        beside this program, which has no stake and no weight. \
                                        Use the NADO app (get.nadochain.com), or pass --vouch."),
    };
    let target = if vouch_for == own_address { None } else { Some(vouch_for.clone()) };
    let _ = &path;
    println!("  vouching for {}", id(&vouch_for));
    println!("               ({source})");
    println!("  relay      {}", dim(&format!("{}:{}", relay.host, relay.port)));
    let out = enrol_with(&relay, &keys, &own_address, &vouch_for);
    if out.is_ok() && target.is_none() {
        println!("  Import {} into your wallet to use this identity.", path.display());
    }
    out
}

pub fn run(args: &[String]) -> Result<(), String> {
    crate::colour::enable();
    let mut relay_arg = String::new();
    let mut vouch_arg = String::new();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--relay" => {
                relay_arg = args.get(i + 1).cloned().unwrap_or_default();
                i += 2;
            }
            // NO --keys (deleted 2026-12-18, CLAUDE.md rule 8: "an existing wallet key is never read"). It read
            // `private_key` from any keyfile, or took a raw seed on the command line where every local user's process
            // list shows it. The helper signs only as the identity it makes for itself and vouches for --vouch; a node
            // enrols its own chip through ops/tpm_linux.py. INVARIANT: no argument of this program names a key.
            "--keys" => return Err("--keys is gone: this program never reads a wallet key. Run it with --vouch \
                                    <your address>; it signs with an identity it makes for itself, and the wallet \
                                    finishes the registration".into()),
            // AN EXPLICIT ADDRESS TO VOUCH FOR — the ONLY one this helper takes (the filename channel is
            // deleted: a renamed genuine binary vouched for whoever named it; see "NO ADDRESS FROM THE
            // FILENAME" below).
            "--vouch" => {
                vouch_arg = args.get(i + 1).cloned().unwrap_or_default();
                i += 2;
            }
            "--auto" => {
                i += 1;
            }
            other => return Err(format!("unknown argument {other}")),
        }
    }
    let picked = if relay_arg.is_empty() { pick_relay() } else { relay_arg };
    run_auto(&picked, if vouch_arg.is_empty() { None } else { Some(vouch_arg) })
}

/// `signer` sends the enrolment messages; `vouch_for` is the identity the chip's certify names. They
/// are the same account when a node enrols itself, and different when a wallet user runs the helper.
fn enrol_with(relay: &Relay, keys: &tx::Keys, signer: &str, vouch_for: &str) -> Result<(), String> {
    let r = enrol_once(relay, keys, signer, vouch_for);
    // A RUN THAT ENDS IN AN ERROR RETURNS WHAT ITS IDENTITY HOLDS TOO (bond-flow review 2026-12-19). The identity file
    // is shared by every run on this account, so coins left there were spent as the bond — refunded to the NEXT run's
    // wallet, which a changed address or a shared PC makes somebody else's. INVARIANT: every exit of enrol_once, Ok or
    // Err, passes through return_unneeded (the Ok path inside, after its late-payment watch; this one without a watch).
    if r.is_err() {
        return_unneeded(relay, keys, signer, vouch_for, false);
    }
    r
}

fn enrol_once(relay: &Relay, keys: &tx::Keys, signer: &str, vouch_for: &str) -> Result<(), String> {
    let relay = relay;
    let mut chip = chip::open()?;
    let chain = chip.ek_chain()?;
    if chain.is_empty() {
        return Err("this TPM holds no endorsement certificate, so no silicon vendor vouches for it. \
                    Without that signature the proof would only say \"some TPM somewhere\", which a \
                    software TPM says just as convincingly."
            .into());
    }
    // The endorsement PUBLIC key is not sent: it is inside the certificate, and the node lifts it from
    // there with the lenient parser it has to use for that certificate anyway. Deriving it here would
    // cost an RSA primary — seconds on a real firmware TPM — to produce a value nobody reads.
    println!("  chip       endorsement chain: {} certificate(s), {} bytes",
             chain.len(), chain.iter().map(|c| c.len()).sum::<usize>());
    step(Step::ChipRead);

    // ONE ATTESTATION KEY PER CHIP, FIXED FOR THE LIFE OF THE PROCESS. The attempt number still selects
    // the key (and so the enrolment id, and so the draw), but it never advances: the chain bounds a chip
    // to one open enrolment, so deriving a second key while a record is live produces an enrolment the
    // relay must refuse — HTTP 403, "this chip already has an enrolment in progress". An earlier build
    // advanced it to escape a slow draw and threw away a two-thirds-answered set doing so. A fresh draw
    // comes from superseding an EXPIRED record instead, which re-publishes at a new height and is drawn
    // against the duty senders and beacon as of THAT height. Kept as a parameter because the chip helpers
    // are keyed on it and a future reroll may need more than one.
    //
    // A BOND IS THE ONE EXCEPTION (TPM_ENROL_BOND_HEIGHT): when a copier opened THIS exact enrolment id first (its id is
    // derived from public content), the run takes the next attestation key — a new id — and opens it with the bond,
    // which the chain admits beside a live enrolment. Only then does `attempt` advance, at most to MAX_ATTEMPT.
    // From TPM_ENROL_OPENER_HEIGHT the id also binds this run's identity (enrol_id sends it as "opener"), so a copier can no
    // longer hold our id at all: its copy is its own enrolment, and ours meets only the chip-busy refusal the bond opens.
    let mut attempt: u32 = 0;
    let mut aik_pub = chip.aik_public_for(attempt)?;
    // MEASUREMENT ONLY: a second (high-range) vendor-certified RSA-2048 EK, if the chip has one. It never enters the
    // enrolment; the relay counts whether it chains to a pinned root and keeps nothing (nado.py _note_ek_h1).
    let h1 = crate::tpm::ek_h1_cert(chip.t.as_ref());
    let ek_chain = chain;
    let (mut id, mut alt, mut chain) = enrol_id(relay, &ek_chain, &aik_pub, h1.as_deref(), signer)?;
    // Set once the chain has said another enrolment of this chip is open: from then on this run publishes with the bond as
    // soon as it arrives. Every BOND_RECHECK polls it tries the free form once more (the other enrolment may have ended);
    // a bond that then arrives unneeded is sent back to the owner's wallet when the run finishes (return_unneeded).
    let mut need_bond = false;
    let mut bond_told = false;
    // set once a bonded enrolment was accepted: the coins the run asked for went into the escrow, so nothing is owed back
    // and nothing is late. INVARIANT: return_unneeded watches for a late payment only when asked && !bond_spent — it
    // printed "no bond arrived" after the bond had been spent (bond-flow review 2026-12-19).
    let mut bond_spent = false;
    let mut bond_polls: u32 = 0;
    // set when the chain refused a bonded enrolment as carrying an amount (before TPM_ENROL_BOND_HEIGHT)
    let mut bond_refused = false;
    // What to say if a copier holds our id and the chain does NOT offer the bond (before TPM_ENROL_BOND_HEIGHT): the old,
    // true answer — when that enrolment ends — rather than the bare refusal of the rotated key.
    let mut foreign: Option<String> = None;
    println!("  enrolment  {}", crate::colour::id(&id));
    let mut stalled_polls: u32 = 0;

    let started = Instant::now();
    // What we last sent and when, so a message in flight is waited for rather than sent again.
    let mut in_flight: Option<(&'static str, Instant)> = None;
    loop {
        if started.elapsed() > GIVE_UP {
            return Err("gave up waiting: the drawn challengers did not answer in time. \
                        Re-run to start a fresh enrolment."
                .into());
        }
        // A SLOW ANSWER MUST NOT END AN EIGHT-MINUTE RUN. One read timeout killed a run at poll 38 while
        // the relay was demonstrably up and serving — a busy node can simply take longer than the socket
        // timeout on one request, and the enrolment is a multi-minute exchange by design. Transient
        // network failures are retried; only a protocol answer ends the loop.
        let rec = match fetch(relay, &id) {
            Ok(v) => v,
            Err(e) => {
                println!("  .. relay did not answer ({e}); retrying");
                sleep(POLL);
                continue;
            }
        };
        // OUR RECORD MAY SIT UNDER THE OTHER FORM OF ITS ID (TPM_ENROL_OPENER_HEIGHT puts the opener in the id): an
        // enrolment published just below the height lands under the old form, one just above under the new. Take the
        // other form only when the record there is one THIS identity opened — never adopt a copier's record this way.
        // INVARIANT: `id` changes to `alt` only through adopt_alt.
        let rec = match (rec, alt.clone()) {
            (None, Some(a)) => match fetch(relay, &a) {
                Ok(Some(r)) if adopt_alt(&r, signer) => {
                    alt = Some(std::mem::replace(&mut id, a));
                    println!("  enrolment  {}", crate::colour::id(&id));
                    Some(r)
                }
                _ => None,
            },
            (r, _) => r,
        };
        // A DEAD RECORD IS NOT A RECORD. An expired, unproven enrolment has a challenger set drawn under
        // whatever rule applied when it opened, and waiting on it waits forever — the two that never
        // answered are not coming back. Re-publishing supersedes it with a fresh draw. Without this a
        // chip could never escape one bad attempt, because the enrolment id is derived and identical
        // every time.
        let rec = match rec {
            // A FAILED RECORD THAT HAS EXPIRED IS NOT "EXPIRED" TO ITS OWNER, it is a failure: say which, then try
            // again. If the chain's retry spacing has not run out yet the relay refuses the fresh enrolment and
            // names the block (submit_built, retry_refusal) — the program stops there instead of looping.
            Some(ref r) if r.get("expired").and_then(|v| v.as_bool()) == Some(true)
                && r.get("state").and_then(|v| v.as_str()) == Some("failed") => {
                println!("  {}", warn(".. the previous attempt failed (its answer did not match its \
                                       challengers); starting a fresh one"));
                None
            }
            Some(ref r) if r.get("expired").and_then(|v| v.as_bool()) == Some(true) => {
                println!("  {}", warn(".. the previous attempt expired; starting a fresh one"));
                None
            }
            other => other,
        };

        // WAIT OUT A SLOW DRAW; NEVER ROTATE THE ATTESTATION KEY TO ESCAPE ONE. An earlier build gave up
        // after 18 polls and derived the next attestation key, on the theory that a new enrolment id
        // draws a fresh challenger set. That can never work, and it actively destroys good draws:
        //
        //   * a new attestation key means a new enrolment id, which is a NEW enrolment — and the chain
        //     bounds this chip to one open enrolment at a time. While the current record is live the
        //     relay refuses it outright: HTTP 403, "this chip already has an enrolment in progress".
        //     The rotation therefore cannot succeed by construction, and it cost a real draw that was
        //     two-thirds answered before anyone noticed.
        //   * it was never needed anyway. Superseding an EXPIRED record (the branch above) re-publishes
        //     at a new height, and the challenger set is drawn from the duty senders and beacon AS OF
        //     THAT HEIGHT — so the supersede already yields a completely different set without touching
        //     the attestation key. Observed on mainnet: one supersede replaced the whole drawn set.
        //
        // So the only legal escape from an unanswered draw is the enrolment window elapsing, and the
        // expired branch above then supersedes it. Until then the right thing is to say so and wait:
        // the challengers answer ON CHAIN, not to this process, so waiting costs nothing but patience.
        // (The ONE rotation that exists is not an escape from a draw: foreign_owner_line's branch takes the next key only
        // when another identity opened THIS id, and that new id opens with the bond, which the chain admits beside a
        // live enrolment. INVARIANT: never rotate for a slow draw of our own.)
        if let Some(ref r) = rec {
            let got = r.get("blobs").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
            let want = r.get("challengers").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
            let waiting = r.get("state").and_then(|v| v.as_str()) == Some("open") && got < want;
            // A DELAYED DRAW IS NOT A STALL (ops/tpm_enrol "COMMIT, THEN DRAW"): nobody is drawn until block draw_at,
            // ~7 minutes after the enrolment lands. Printing "0/5 answered" and "still 0/5, waiting for the window
            // to elapse" over that wait made owners quit a run whose five challengers then answered within two
            // minutes of the draw (measured 2026-12-15, enrolment 0808db47). Say when the draw is, not a count.
            if let Some(line) = draw_wait_line(r) {
                stalled_polls = 0;
                println!("{line}");
                if let Some((at, left)) = draw_wait(r) { step(Step::Drawing { at, left }); }
            } else if waiting {
                stalled_polls += 1;
                if stalled_polls % REPORT_EVERY == 0 {
                    println!("  .. still {got}/{want} after {}s. Waiting for the enrolment window to \
                              elapse; it then re-publishes with a freshly drawn set.",
                             stalled_polls * POLL.as_secs() as u32);
                }
            } else {
                stalled_polls = 0;
            }
        }
        if let Some((what, at)) = in_flight {
            if at.elapsed() < AWAIT_INCLUSION {
                println!("  .. waiting for {what} to be included ({}s)", at.elapsed().as_secs());
                sleep(POLL);
                continue;
            }
            println!("  .. {what} did not land within {}s; sending again",
                     AWAIT_INCLUSION.as_secs());
            in_flight = None;
        }
        match rec {
            None => {
                let mut data = json!({"ek": hexed(&chain), "pub": tx::hex(&aik_pub)});
                let mut amount = 0u64;
                // COINS AT THIS IDENTITY ARE ALWAYS SPENT AS THE BOND, which the chain pays back to the owner's wallet: an
                // owner whose payment arrives after the chip opened free (the BOND_RECHECK retry), or on a later run, would
                // otherwise leave 10 NADO with an identity they cannot easily reach. A bond is admitted with or without a
                // live enrolment beside it; only before TPM_ENROL_BOND_HEIGHT is it refused (BOND_REFUSED), and then the
                // free form is used. INVARIANT: never publish free while this identity holds the bond and the rule is live.
                // A BOND ONLY WHEN THE CHAIN ASKED FOR ONE (need_bond). An identity that merely HOLDS 10 NADO — one its owner
                // imported and funded — used to bond on every run, and return_unneeded then sent up to another bond on top,
                // so a run moved up to twice ENROL_BOND out of it (review 2026-12-19). INVARIANT: funded implies need_bond.
                let funded = need_bond && !bond_refused && balance(relay, signer) >= ENROL_BOND;
                if need_bond && !funded && !bond_refused {
                    // THE OWNER PAYS THE BOND FROM THEIR WALLET, to this run's own identity; nothing here touches their key
                    // (CLAUDE.md rule 8). The tray opens the wallet's #pay link, which only prefills a Send for them to
                    // confirm. The chain pays it back to `refund` — the wallet this run vouches for — when the window ends.
                    if balance(relay, signer) < ENROL_BOND {
                        if !bond_told {
                            for l in bond_lines(signer, vouch_for) { println!("{l}"); }
                            bond_told = true;
                        }
                        step(Step::Bond { to: signer.to_string() });
                        // THE OTHER ENROLMENT ENDS ON ITS OWN within ~30 minutes, and then this one opens FREE: every
                        // BOND_RECHECK polls the free form is tried again, so an owner who does not pay is never stuck
                        // waiting for coins the chain no longer asks for. A refusal that still offers the bond comes
                        // straight back here (bond_told keeps the request from printing twice).
                        bond_polls += 1;
                        if bond_polls % BOND_RECHECK == 0 { need_bond = false; }
                        sleep(POLL);
                        continue;
                    }
                }
                if funded {
                    amount = ENROL_BOND;
                    if vouch_for != signer { data["refund"] = json!(vouch_for); }
                    println!("  -> publishing this chip's endorsement chain with the {ENROL_BOND_NADO} NADO bond");
                } else {
                    println!("  -> publishing this chip's endorsement chain");
                }
                step(Step::Publishing);
                match submit_amount(relay, keys, signer, "tpm_enrol", amount, data.clone()) {
                    Ok(()) => {
                        if amount > 0 { bond_spent = true; }
                        in_flight = Some(("the enrolment", Instant::now()));
                    }
                    Err(e) if amount > 0 && e.contains(BOND_REFUSED) => {
                        bond_refused = true;
                        continue;
                    }
                    // ANOTHER ENROLMENT OF THIS CHIP IS OPEN — a copied certificate can open one. That is not the end of
                    // the run any more: from TPM_ENROL_BOND_HEIGHT the bond opens this one beside it.
                    //
                    // ONE RELAY'S REFUSAL NEVER ASKS FOR COINS (app review 2026-12-19). The refusal is a relay's word, and a
                    // relay that invented it would have the owner send 10 NADO to this identity for nothing. The same free
                    // enrolment goes to a relay on ANOTHER host: its own refusal with the bond clause corroborates; its
                    // acceptance means the chip was never busy, and the run goes on free. INVARIANT: Step::Bond is reached
                    // only after two hosts said so; with no second host answering, the refusal ends the run as before.
                    Err(e) if amount == 0 && !need_bond && bond_offered(&e) => {
                        match corroborate_busy(relay, keys, signer, &data) {
                            Corroborated::Busy => { need_bond = true; continue; }
                            Corroborated::Accepted => in_flight = Some(("the enrolment", Instant::now())),
                            Corroborated::Unconfirmed => return Err(foreign.take().unwrap_or(e)),
                        }
                    }
                    Err(e) if e.contains(CHIP_BUSY) => return Err(foreign.take().unwrap_or(e)),
                    Err(e) => return Err(e),
                }
            }
            Some(rec) => {
                let state = rec.get("state").and_then(|v| v.as_str()).unwrap_or("");
                // A RECORD ANOTHER IDENTITY OPENED IS NOT OURS TO ANSWER (2026-12-17 review). Its id is derived from
                // public content — the chip's certificate and this attestation key — so anyone who saw them can open
                // it first, and the chain takes the commitment only from its opener. Going on would end at the commit
                // with a refusal that names neither cause; say it, and when the chip may try again.
                if let Some(line) = foreign_owner_line(&rec, signer) {
                    // THE COPIER HOLDS THIS ID, NOT THE CHIP: a fresh attestation key is a fresh id, and the bond opens it
                    // beside the copy. INVARIANT: never answer a record another identity opened.
                    if attempt >= MAX_ATTEMPT {
                        return Err(line);
                    }
                    // THE CHAIN DECIDES WHETHER THE BOND IS OFFERED, not this branch: the rotated key is published FREE
                    // first, and only a refusal carrying the bond clause (bond_offered) asks the owner for coins. Below
                    // the gate that refusal has no clause, and the run ends on `line`, exactly as before.
                    attempt += 1;
                    println!("  {}", warn(&format!(".. another identity opened this enrolment first; taking a fresh \
                                                    attestation key (attempt {attempt})")));
                    aik_pub = chip.aik_public_for(attempt)?;
                    (id, alt, chain) = enrol_id(relay, &ek_chain, &aik_pub, h1.as_deref(), signer)?;
                    println!("  enrolment  {}", crate::colour::id(&id));
                    foreign = Some(line);
                    in_flight = None;
                    continue;
                }
                match state {
                    "open" => {
                        let blobs = rec.get("blobs").and_then(|v| v.as_array()).cloned().unwrap_or_default();
                        let drawn = rec
                            .get("challengers")
                            .and_then(|v| v.as_array())
                            .map(|a| a.len())
                            .unwrap_or(0);
                        if draw_wait_line(&rec).is_some() {
                            // said above, with the block the draw opens at; a count of placeholders means nothing yet
                        } else if blobs.len() < drawn {
                            println!("  .. {}/{} challengers have answered", blobs.len(), drawn);
                            step(Step::Answering { got: blobs.len(), want: drawn });
                        } else {
                            // THE BLOBS THE CHIP OPENS ARE READ OVER TLS (2026-12-19 review). A plain relay could hand
                            // the chip blobs it made itself from the public EK and attestation key: the chip opens them,
                            // commits to the wrong secrets, and the reveals mark the enrolment FAILED — charged to this
                            // chip and identity as a retry cooldown. Blocking 443 forces exactly that fallback, so when
                            // this build carries TLS the record is read again from the https seed and only its blobs
                            // are opened; if that seed cannot be read, the run waits rather than open plain ones.
                            // INVARIANT: activate_all only ever sees blobs from a TLS read when has_tls() (needs_tls_reread).
                            let blobs = if !needs_tls_reread(relay.tls, crate::http::has_tls()) { blobs } else {
                                match Relay::parse(DEFAULT_RELAY).and_then(|r| fetch(&r, &id)) {
                                    Ok(Some(t)) if t.get("state").and_then(|v| v.as_str()) == Some("open")
                                        && foreign_owner_line(&t, signer).is_none() => {
                                        let b = t.get("blobs").and_then(|v| v.as_array()).cloned().unwrap_or_default();
                                        let k = t.get("challengers").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
                                        if b.len() < k || k == 0 {
                                            sleep(POLL);
                                            continue;
                                        }
                                        b
                                    }
                                    _ => {
                                        println!("  {}", warn(".. waiting to read the challenges over HTTPS before the chip opens them"));
                                        sleep(POLL);
                                        continue;
                                    }
                                }
                            };
                            println!("  {} opening every challenge inside the chip", head("->"));
                            step(Step::Opening);
                            let secret = activate_all(&mut chip, attempt, &blobs)?;
                            let commit = crate::sha::sha256_hex(&secret);
                            submit(relay, keys, signer, "tpm_commit",
                                   json!({"id": id, "commit": commit}))?;
                            in_flight = Some(("the commitment", Instant::now()));
                        }
                    }
                    "commit" => {
                        let n = rec.get("reveals").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
                        println!("  .. committed; {n} challenger(s) have revealed");
                        let want = rec.get("challengers").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
                        step(Step::Revealing { got: n, want });
                    }
                    "proven" => {
                        println!("  {} Registering with a fresh certify.", head("-> proven."));
                        step(Step::Handing);
                        register(relay, keys, signer, vouch_for, &id, &rec, &mut chip, attempt)?;
                        // SAY WHICH OF THE TWO THINGS ACTUALLY HAPPENED. This printed "the identity is
                        // registered" unconditionally — including directly after telling the owner to go
                        // and confirm the registration themselves, which is the opposite claim. A person
                        // read DONE and went looking for a registration that by construction could not
                        // have happened yet, because only the wallet holding the address can sign it.
                        // A BOND THIS RUN ASKED FOR AND DID NOT SPEND GOES BACK (review 2026-12-19, L1): the free retry can
                        // open the chip before the owner's payment lands, and nothing here would publish again.
                        // INVARIANT: every Ok return of this loop passes through return_unneeded first.
                        return_unneeded(relay, keys, signer, vouch_for, bond_told && !bond_spent);
                        if vouch_for == signer {
                            println!("\n  DONE: this chip is enrolled and the registration is submitted.\n");
                        } else {
                            println!("\n  The chip's part is DONE. The registration is NOT submitted yet —");
                            println!("  it is waiting for the wallet that owns {vouch_for}");
                            println!("  to confirm it, because only that wallet can sign it.\n");
                        }
                        return Ok(());
                    }
                    // ops/tpm_enrol.STATE_FAILED (live from TPM_ENROL_V3_HEIGHT): every challenger revealed, and
                    // the commitment this program sent did not match the secrets they had sealed. The chain
                    // will never prove this record, so waiting on it waits forever — and SAYING NOTHING TRUE
                    // IS NOT AN OPTION: an earlier build printed `unexpected enrolment state "failed"`, which
                    // tells the owner neither that nothing was registered nor when the chip may try again.
                    // INVARIANT: never print a success line on this branch, and always exit non-zero.
                    "failed" => {
                        let lines = failed_lines(&rec);
                        println!();
                        for (i, l) in lines.iter().enumerate() {
                            if i == 0 { println!("{}", bad(l)); } else { println!("{l}"); }
                        }
                        return Err("this enrolment failed; nothing was registered. Run this program \
                                    again after the waiting period described above.".into());
                    }
                    other => return Err(format!("unexpected enrolment state {:?}", crate::http::printable(&other.to_string(), 80))),
                }
            }
        }
        sleep(POLL);
    }
}

/// Accept EITHER a keyfile path or a bare seed (`<hex>` = ML-DSA-44, `<alg>:<hex>` = that scheme, the form the DEX
/// SDK and the renewer print). A keyfile's own "alg" names its scheme (CLAUDE.md rule 12).
///
/// THE SCHEME IS READ, NEVER ASSUMED, AND A MISMATCH IS AN ERROR. Until 2026-12-14 this derived every seed as ML-DSA-44
/// and, when that disagreed with the keyfile's address, quietly SWAPPED IN the derived one — so a node key of any other
/// scheme enrolled an address nobody owned, with no message. An absent address is still derived (an older keyfile).
pub(crate) fn read_keys(arg: &str) -> Result<tx::Keys, String> {
    let bare = arg.trim();
    let (alg, hex) = bare.split_once(':').filter(|(a, _)| tx::SCHEMES.contains(a)).unwrap_or(("mldsa44", bare));
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return tx::Keys::from_seed_alg(&hex.to_ascii_lowercase(), Some(alg));
    }
    let path = bare.trim_matches('"');
    let text = std::fs::read_to_string(path).map_err(|e| format!("cannot read {path}: {e}"))?;
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("{path} is not JSON: {e}"))?;
    let seed = v.get("private_key").and_then(|x| x.as_str()).ok_or("keyfile has no private_key")?;
    let keys = tx::Keys::from_seed_alg(seed, v.get("alg").and_then(|x| x.as_str()))?;
    if let Some(a) = v.get("address").and_then(|x| x.as_str()) {
        if a != keys.address {
            return Err(format!("{path} names address {a}, but its key ({}) is {} — refusing to enrol a different \
                                account than the file says", keys.alg, keys.address));
        }
    }
    Ok(keys)
}

/// The enrolment id is DERIVED from public content, so the relay computes it the same way we do. We
/// ask it rather than reimplementing the chain's hash here: one fewer encoding to keep in step.
fn hexed(chain: &[Vec<u8>]) -> Vec<String> {
    chain.iter().map(|c| tx::hex(c)).collect()
}

/// The enrolment id, AND the chain the relay actually verified.
///
/// TAKE THE RELAY'S CHAIN BACK. The relay finishes the AIA walk when this machine could not — a platform
/// that stores only a leaf, or a network that blocks the vendor's PKI, otherwise presents a short path and
/// is refused for something that is not about its hardware. If we then published OUR copy, consensus would
/// refuse the enrolment for the very reason the relay just repaired. The returned chain is not trusted
/// blindly: every node re-verifies it offline to a pinned root, so the worst a lying relay achieves is an
/// enrolment nobody accepts.
/// Whether a record found under the other form of our id is ours to continue: opened by this run's identity and still
/// live. A copier's record, or an ended one, is never adopted.
fn adopt_alt(rec: &Map<String, Value>, signer: &str) -> bool {
    rec.get("owner").and_then(|v| v.as_str()) == Some(signer)
        && rec.get("expired").and_then(|v| v.as_bool()) != Some(true)
}

fn enrol_id(relay: &Relay, chain: &[Vec<u8>], aik_pub: &[u8], h1: Option<&[u8]>, signer: &str)
            -> Result<(String, Option<String>, Vec<Vec<u8>>), String> {
    // "ek_h1" is ALWAYS present (null = this chip has none), so the relay tells "measured, no second key" from an
    // older client that never looked. Measurement only: the relay keeps counts, never the certificate.
    // "opener" is the identity that signs our tpm_enrol: from TPM_ENROL_OPENER_HEIGHT it is part of the id, so a copy of
    // our pending enrolment is the copier's own and never holds ours (protocol.py "A COPIED ENROLMENT IS ITS COPIER'S OWN").
    let body = json!({"ek": hexed(chain), "pub": tx::hex(aik_pub), "ek_h1": h1.map(tx::hex),
                      "opener": signer}).to_string();
    let text = relay.post_json("/tpm_enrol_id", &body)?;
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("bad relay reply: {e}"))?;
    let id = v.get("id").and_then(|x| x.as_str()).map(String::from)
        .ok_or_else(|| format!("relay could not derive the enrolment id: {}", printable(&text, 300)))?;
    // THE ID GOES INTO A URL AND A SIGNED TRANSACTION, and it is the relay's text. The chain's id is 32 lowercase hex
    // (ops/tpm_enrol.enrol_id); anything else is refused here rather than carried. INVARIANT: valid_id before any use.
    if !valid_id(&id) {
        return Err(format!("the relay answered an enrolment id that is not one: {}", printable(&id, 80)));
    }
    let mut verified: Vec<Vec<u8>> = Vec::new();
    if let Some(arr) = v.get("chain").and_then(|x| x.as_array()) {
        for h in arr {
            if let Some(hs) = h.as_str() {
                if let Ok(der) = tx::unhex(hs) {
                    verified.push(der);
                }
            }
        }
    }
    let out = relay_chain_or_own(chain, verified);
    if out.len() > chain.len() {
        println!("  chip       the relay completed the chain to {} certificate(s)", out.len());
    }
    // the other form of the id, held to the same shape as `id` (valid_id) or dropped
    let alt = v.get("alt_id").and_then(|x| x.as_str()).filter(|a| valid_id(a) && *a != id).map(String::from);
    Ok((id, alt, out))
}

/// The chain this run enrols with: the relay's completed path when it LEADS WITH ONE OF THIS CHIP'S OWN certificates, byte
/// for byte, and the chip's own bag otherwise. The relay may add intermediates (every node re-verifies them to a pinned
/// root), but the leaf is the chip's identity: a relay that put another chip's certificate first would have this run open
/// an enrolment its own TPM can never answer, and lock up a bond on it (attestation audit 2026-12-19). This checks that the
/// first certificate came from THIS chip's bag, not that it is the leaf: a relay that put one of the chip's own CA
/// certificates first gets the enrolment refused at admission (the kernel refuses a CA as an EK leaf), and no bond moves.
/// INVARIANT: the relay's chain is used only when its first certificate is in `own`.
fn relay_chain_or_own(own: &[Vec<u8>], relay: Vec<Vec<u8>>) -> Vec<Vec<u8>> {
    match relay.first() {
        Some(leaf) if own.iter().any(|c| c == leaf) => relay,
        Some(_) => {
            println!("  chip       the relay's completed chain does not start with this chip's certificate; \
                      enrolling with the chip's own");
            own.to_vec()
        }
        None => own.to_vec(),
    }
}

/// What to print while an open record's challengers are not drawn yet, or None once they are (or for a record from a
/// node that does not serve the draw fields). The node states "draw_pending", "draw_at" and "tip" on every open record
/// with an unwritten set (transaction_ops.tpm_challengers_view), so nothing here re-derives the epoch rule.
fn draw_wait_line(rec: &Map<String, Value>) -> Option<String> {
    let (at, left) = draw_wait(rec)?;
    // ~7 s a block is the live cadence (block time is local pacing, not consensus), so the minutes are an estimate
    // and the block number is the fact.
    let mins = (left * 7 + 59) / 60;
    Some(if left > 0 {
        format!("  .. enrolment on chain; its challengers are drawn at block {at} ({left} blocks, about {mins} min). \
                 Keep this window open.")
    } else {
        format!("  .. the challengers are being drawn now (block {at}); their challenges follow within a few blocks")
    })
}

/// (the block the draw opens at, blocks left until it) while an open record's challengers are not drawn yet.
fn draw_wait(rec: &Map<String, Value>) -> Option<(i64, i64)> {
    if rec.get("state").and_then(|v| v.as_str()) != Some("open")
        || rec.get("draw_pending").and_then(|v| v.as_bool()) != Some(true)
    {
        return None;
    }
    let at = rec.get("draw_at").and_then(|v| v.as_i64())?;
    let tip = rec.get("tip").and_then(|v| v.as_i64())?;
    Some((at, (at - tip).max(0)))
}

/// What to say when the live record for this chip and key was opened by an identity other than `signer`, or None.
fn foreign_owner_line(rec: &Map<String, Value>, signer: &str) -> Option<String> {
    let state = rec.get("state").and_then(|v| v.as_str()).unwrap_or("");
    let owner = rec.get("owner").and_then(|v| v.as_str())?;
    if !matches!(state, "open" | "commit") || owner == signer {
        return None;
    }
    let when = rec.get("expires_at").and_then(|v| v.as_i64())
        .map(|b| format!(" It ends at block {b}; run this program again after that."))
        .unwrap_or_else(|| " Run this program again once it has ended.".into());
    Some(format!("this chip's current enrolment was opened by another identity ({}), and only its opener can \
                  answer it. Nothing was registered.{when}", printable(owner, 80)))
}

/// What the owner reads when this run needs the bond: where to send it, how much, and that it comes back.
fn bond_lines(signer: &str, vouch_for: &str) -> Vec<String> {
    let back = if vouch_for != signer { format!("to your wallet {}", printable(vouch_for, 80)) } else { "here".into() };
    vec![
        format!("  {}", warn(".. another enrolment of this chip is open (a copied certificate can open one).")),
        format!("     To open yours beside it now, send {ENROL_BOND_NADO} NADO from your wallet to this enrolment's identity:"),
        format!("     {}", printable(signer, 80)),
        format!("     {DEFAULT_RELAY}/#pay?to={}&amount={ENROL_BOND_NADO}", printable(signer, 80)),
        format!("     The chain locks it while this enrolment runs and pays it back {back} about 30 minutes later."),
        "     Waiting for it to arrive; keep this window open.".into(),
    ]
}

/// protocol.MIN_TX_FEE: the floor a plain transfer pays, times its signature scheme's multiple (transfer_fee).
const MIN_TX_FEE: u64 = 1000;
/// How long a finished run that asked for the bond watches for a payment still on its way, to send it back.
const BOND_LATE_WATCH: Duration = Duration::from_secs(180);

/// What a plain transfer signed by a key of `alg` pays: protocol.SIG_SCHEME_SIZES's fee multiple of MIN_TX_FEE. A
/// scheme this build does not know pays the largest multiple, so the transfer is never refused as under-paid.
fn transfer_fee(alg: &str) -> u64 {
    MIN_TX_FEE * match alg {
        "mldsa44" => 1,
        "mldsa65" | "mldsa87" => 2,
        "slhdsa128s" => 3,
        _ => 7,
    }
}

/// The coins a finished run sends back, and the fee it keeps for that: at most the BOND, less the fee, or nothing.
/// CAPPED AT ENROL_BOND (review 2026-12-19): the identity file is shared by every run on this account, and a run with no
/// --vouch enrols that identity itself and tells the owner to import it into their wallet — so it can hold coins the
/// owner put there on purpose. An uncapped refund swept ALL of them to whatever address a later run vouched for (a
/// clipboard address confirmed by mistake). The only coins this program ever asks for are one bond, so that is the most
/// it ever moves. INVARIANT: no path sends more than ENROL_BOND out of this identity.
fn returnable(balance: u64, fee: u64) -> Option<u64> {
    balance.min(ENROL_BOND).checked_sub(fee).filter(|a| *a > 0)
}

/// Send what this run's own identity holds back to the wallet it enrolled for, once the chip is done. The identity is
/// the one this program made for itself (CLAUDE.md rule 8): it signs a plain transfer to `vouch_for` and nothing else.
/// Coins reach it only as a bond the owner sent on request, so a run that asked for the bond also watches a few minutes
/// for a payment still in flight. A self-vouching run (`vouch_for == signer`) already holds its own coins.
fn return_unneeded(relay: &Relay, keys: &tx::Keys, signer: &str, vouch_for: &str, asked: bool) {
    if vouch_for == signer {
        return;
    }
    let fee = transfer_fee(&keys.alg);
    let until = Instant::now() + if asked { BOND_LATE_WATCH } else { Duration::ZERO };
    loop {
        if let Some(amount) = returnable(balance(relay, signer), fee) {
            match send_back(relay, keys, signer, vouch_for, amount, fee) {
                // ACCEPTED IS NOT LANDED: the line says "sent" only when a block CARRIED the transfer (await_inclusion's
                // answer). It read the balance afterwards before, and balance() answers 0 for a relay that times out or
                // lies — so "sent" printed for a transfer still in a mempool or never landed (review 2026-12-19).
                // INVARIANT: every success line is true of the chain.
                Ok(true) => println!(
                    "  -> sent the {} NADO this run did not need back to your wallet {}",
                    nado_amount(amount), printable(vouch_for, 80)),
                Ok(false) => println!("  .. the {} NADO this run did not need is not back in your wallet yet; the next run \
                                    sends it again", nado_amount(amount)),
                Err(e) => println!("  .. could not send this identity's {} NADO back yet ({e}); the next run tries again",
                                   nado_amount(amount)),
            }
            return;
        }
        if Instant::now() >= until {
            if asked {
                println!("  .. no bond arrived; if you send it later, the next run of this program returns it.");
            }
            return;
        }
        sleep(POLL);
    }
}

/// Ok(true) when a block carried the transfer, Ok(false) when the relay accepted it and no block has (yet).
fn send_back(relay: &Relay, keys: &tx::Keys, signer: &str, to: &str, amount: u64, fee: u64) -> Result<bool, String> {
    let text = relay.get("/get_latest_block")?;
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("bad relay reply: {e}"))?;
    let tip = v.get("block_number").and_then(|x| x.as_i64()).ok_or("relay gave no tip")?;
    let mut t = Map::new();
    t.insert("sender".into(), json!(signer));
    t.insert("recipient".into(), json!(to));
    t.insert("amount".into(), json!(amount));
    t.insert("data".into(), json!(""));
    // EVERY TX THIS PROGRAM SENDS NAMES ITS EARLIEST BLOCK (tip + TX_INCLUSION_DELAY, as tpm_enrol does). A transfer
    // with no min_block is eligible the instant it lands, which the node's one-slot hold covers today; naming the
    // block makes every node agree on it without relying on that.
    t.insert("min_block".into(), json!(tip + 8));
    submit_fee(relay, keys, t, tip + 60, fee)
}

/// Raw units as NADO for a printed line (10 decimals, trailing zeros dropped).
fn nado_amount(raw: u64) -> String {
    let s = format!("{}.{:010}", raw / 10_000_000_000, raw % 10_000_000_000);
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

/// The raw balance of `address` by the relay, 0 when it has no account or the relay does not answer (the run then keeps
/// waiting; a relay that overstates it only gets a bonded enrolment refused for overspend, never moves a coin).
fn balance(relay: &Relay, address: &str) -> u64 {
    relay.get(&format!("/get_account?address={address}"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("balance").and_then(|b| b.as_u64()))
        .unwrap_or(0)
}

/// The chain's enrolment id: blake2b(...)[:32], 32 lowercase hex characters.
fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// True when the record just read must be read again over TLS before the chip opens its blobs: it came over plain HTTP
/// and this build can speak TLS. A build without TLS has no better source and keeps the record it read.
fn needs_tls_reread(read_over_tls: bool, have_tls: bool) -> bool { have_tls && !read_over_tls }

fn fetch(relay: &Relay, id: &str) -> Result<Option<Map<String, Value>>, String> {
    let text = relay.get(&format!("/tpm_enrolment?id={id}"))?;
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("bad relay reply: {e}"))?;
    if v.get("found").and_then(|x| x.as_bool()) != Some(true) {
        return Ok(None);
    }
    Ok(v.as_object().cloned())
}

fn activate_all(chip: &mut Chip, attempt: u32, blobs: &[Value]) -> Result<Vec<u8>, String> {
    // THE CONCATENATION ORDER IS CONSENSUS, not a local choice: the commitment is checked against the
    // secrets sorted by challenger, so any other order fails at the very last reveal — after every
    // other check has passed, which is the most confusing possible place to fail.
    let mut rows: Vec<(String, Vec<u8>, Vec<u8>)> = Vec::new();
    for b in blobs {
        let a = b.as_array().ok_or("malformed blob row")?;
        let who = a.first().and_then(|x| x.as_str()).ok_or("blob row has no challenger")?;
        let blob = tx::unhex(a.get(1).and_then(|x| x.as_str()).ok_or("blob row has no blob")?)?;
        let enc = tx::unhex(a.get(2).and_then(|x| x.as_str()).ok_or("blob row has no seed")?)?;
        rows.push((who.to_string(), blob, enc));
    }
    rows.sort_by(|x, y| x.0.cmp(&y.0));
    let mut out = Vec::new();
    for (_who, blob, enc) in &rows {
        match chip.activate_credential_for(attempt, blob, enc) {
            Ok(s) => out.extend_from_slice(&s),
            // WINDOWS KEEPS THIS ONE COMMAND FOR ADMINISTRATORS (0x80280400 on a default install; a tester's PC finished
            // only when the whole tray ran as administrator, 2026-12-18). So the challenges are opened in an elevated
            // copy of this program after one Windows prompt, and nothing else is elevated (crate::elevate says what that
            // copy may do). INVARIANT: the rows go over in the SAME sorted order; the child does not reorder.
            #[cfg(windows)]
            Err(e) if crate::elevate::blocked_for_user(&e) => {
                println!("  {} Windows asks once to let this step open the chip's challenges as administrator", head("->"));
                step(Step::Elevating);
                let rows: Vec<(Vec<u8>, Vec<u8>)> = rows.into_iter().map(|(_, b, s)| (b, s)).collect();
                return crate::elevate::activate_elevated(attempt, &rows);
            }
            Err(e) => return Err(e),
        }
    }
    Ok(out)
}

fn register(relay: &Relay, keys: &tx::Keys, signer: &str, vouch_for: &str, id: &str,
            rec: &Map<String, Value>, chip: &mut Chip, attempt: u32) -> Result<(), String> {
    let ek = rec.get("ek").and_then(|x| x.as_str()).ok_or("record has no endorsement identity")?;
    let text = relay.get("/get_latest_block")?;
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("bad relay reply: {e}"))?;
    let tip = v.get("block_number").and_then(|x| x.as_i64()).ok_or("relay gave no tip")?;
    // HOW LONG THE FINISHED PROOF STAYS USABLE, and it depends on WHO submits it. A `register` lands at
    // EXACTLY max_block, and the certify is bound to that height, so max_block is the proof's entire
    // shelf life.
    //
    //   self-submit: this program sends the transaction itself, seconds from now. A short window is right.
    //   HAND-BACK  : the proof goes to a wallet for a PERSON to confirm. tip + 12 gave them about eighty
    //                seconds, which is not a confirmation window, it is a race. The first proof this
    //                program ever produced on real silicon expired unsubmitted for exactly that reason:
    //                max_block 57017 against a tip of 57034 by the time anyone looked at it.
    //
    // The ceiling is the RELAY DROP STORE's, not the mempool's: ops/node_attest.drop refuses anything past
    // tip + POSW_TARGET_MARGIN + 30 = tip + 120, because that store was built for the wallet's old proving
    // budget. 110 sits inside it and buys about twelve minutes. If it does lapse, re-running this program
    // is cheap: the enrolment is already PROVEN on chain, so it skips the whole four-message ceremony and
    // only produces a fresh certify.
    let max_block = if vouch_for != signer { tip + 110 } else { tip + 12 };
    // A RELAY THAT LIES ABOUT THE TIP BUYS MINUTES, NEVER AN ADDRESS (app audit 2026-12-18). The tip above is one relay's
    // word, but the node takes the anchor from ITS OWN chain at max_block - POSW_ANCHOR_OFFSET (150): an inflated tip can
    // push the landing at most 150 - 110 = 40 blocks out, and any further the anchor block does not exist yet, so its hash
    // is unknowable and the proof can never land. INVARIANT: both margins here stay below POSW_ANCHOR_OFFSET
    // (tests/test_a_lying_relay_can_delay_a_chip_registration_by_minutes_at_most_and_never_redirect_it.py).

    // The challenge is what makes this registration fresh rather than a replay: it binds this sender,
    // this anchor block and this landing height. THE CHIP CERTIFIES ONLY BYTES COMPUTED HERE FROM
    // `vouch_for` (2026-12-16 review): a relay is chosen by the height it claims and spoken to over plain
    // HTTP, so the challenge it returns could name any address, and a chip that certified it would be bound
    // to that address for life. The relay supplies only the anchor hash and chain id; a wrong one of those
    // makes a proof the chain refuses, never a proof for another address. A relay whose own challenge
    // differs from ours is refused before the chip is touched.
    let body = json!({"sender": vouch_for, "max_block": max_block}).to_string();
    let ch_text = relay.post_json("/register_challenge", &body)?;
    let ch: Value = serde_json::from_str(&ch_text).map_err(|e| format!("bad relay reply: {e}"))?;
    let anchor = ch.get("anchor").and_then(|x| x.as_str())
        // a relay's reply, so only through printable (2026-12-19 review: this one error carried the raw 4 MiB reply, escape
        // sequences and direction marks included, to the console, the tray's notification and its log)
        .ok_or_else(|| format!("relay gave no anchor: {}", crate::http::printable(&ch_text, 300)))?;
    let challenge = tx::register_challenge(&chain_id(relay)?, vouch_for, anchor, max_block);
    if ch.get("challenge").and_then(|x| x.as_str()) != Some(tx::hex(&challenge).as_str()) {
        return Err(format!("the relay {}:{} answered with a challenge that is not for {vouch_for}; nothing was \
                            certified (the next try picks a relay again)", relay.host, relay.port));
    }

    let (cert_info, sig) = chip.certify_for(attempt, &challenge)?;
    let device = json!({
        "ek": ek, "id": id,
        "certinfo": tx::hex(&cert_info),
        "sig": tx::hex(&sig),
    });
    // ONLY THE OWNER OF AN ADDRESS CAN REGISTER IT, and that is the correct limit rather than an
    // obstacle: a registration is signed by its sender, so naming someone else's address here produces
    // a transaction nobody can sign. When the helper is vouching for a wallet's address it therefore
    // hands the finished proof back for the wallet to submit, and only self-registers its own identity.
    if vouch_for != signer {
        return hand_back(relay, vouch_for, id, &device, max_block);
    }
    let mut t = Map::new();
    t.insert("sender".into(), json!(signer));
    t.insert("recipient".into(), json!("register"));
    t.insert("amount".into(), json!(0));
    t.insert("data".into(), json!(""));
    t.insert("device".into(), device);
    submit_built(relay, keys, t, max_block)
}

fn submit(relay: &Relay, keys: &tx::Keys, address: &str, recipient: &str,
          data: Value) -> Result<(), String> {
    submit_amount(relay, keys, address, recipient, 0, data)
}

/// `submit` with an amount: 0 for every enrolment message but a bonded tpm_enrol, which carries exactly ENROL_BOND.
fn submit_amount(relay: &Relay, keys: &tx::Keys, address: &str, recipient: &str, amount: u64,
                 data: Value) -> Result<(), String> {
    let text = relay.get("/get_latest_block")?;
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("bad relay reply: {e}"))?;
    let tip = v.get("block_number").and_then(|x| x.as_i64()).ok_or("relay gave no tip")?;
    let mut t = Map::new();
    t.insert("sender".into(), json!(address));
    t.insert("recipient".into(), json!(recipient));
    t.insert("amount".into(), json!(amount));
    t.insert("data".into(), data);
    t.insert("min_block".into(), json!(tip + 8));
    submit_built(relay, keys, t, tip + 60)
}

fn submit_built(relay: &Relay, keys: &tx::Keys, t: Map<String, Value>,
                max_block: i64) -> Result<(), String> {
    submit_fee(relay, keys, t, max_block, 0).map(|_| ())
}

/// Ok(landed): the relay accepted it, and `landed` says whether a block carried it before the wait ended.
fn submit_fee(relay: &Relay, keys: &tx::Keys, mut t: Map<String, Value>,
              max_block: i64, fee: u64) -> Result<bool, String> {
    let mut nonce = [0u8; 16];
    crate::rand_bytes(&mut nonce);
    t.insert("timestamp".into(), json!(now_secs()));
    t.insert("nonce".into(), json!(u128::from_be_bytes(nonce) % 1_000_000_000));
    t.insert("max_block".into(), json!(max_block));
    t.insert("fee".into(), json!(fee));
    t.insert("chain_id".into(), json!(chain_id(relay)?));
    t.insert("public_key".into(), json!(keys.public_key));
    // a key of any scheme but ML-DSA-44 NAMES it, inside the txid preimage, or its signature verifies under no address
    // (CLAUDE.md rule 12). An enrolment message is fee-exempt in every scheme (fee 0); only send_back pays one.
    if keys.alg != "mldsa44" { t.insert("alg".into(), json!(keys.alg)); }
    let txid = tx::create_txid(&t);
    let signature = keys.sign_txid(&txid)?;
    t.insert("txid".into(), json!(txid));
    t.insert("signature".into(), json!(signature));

    let body = serde_json::to_string(&Value::Object(t)).map_err(|e| e.to_string())?;
    // THE CHAIN'S RETRY SPACING IS AN ANSWER, NOT AN ERROR TO RETRY. A chip whose last enrolment its client did not
    // complete must wait (ops/transaction_ops, ops/tpm_enrol.retry_ready_at), and the relay refuses with HTTP 403
    // and the exact block. Say that block and the rough wait, then STOP: resubmitting is refused identically until
    // then, so a loop would only spend the relay's rate limit. Every other refusal is passed through unchanged.
    let reply = match relay.post_json("/submit_transaction", &body) {
        Ok(r) => r,
        Err(e) => match retry_block(&e) {
            Some(n) => return Err(retry_refusal(relay, n)),
            None => return Err(e),
        },
    };
    if let Some(n) = retry_block(&reply) {
        println!("  !! the relay refused it: {}", printable(reply.trim(), 300));
        return Err(retry_refusal(relay, n));
    }
    if reply.contains("\"result\": true") || reply.contains("\"result\":true") {
        // ACCEPTED IS NOT LANDED. `result: true` means one relay put it in its MEMPOOL — it says nothing
        // about whether any block ever carried it. A relay that is not producing (wedged, or far behind)
        // accepts happily and the transaction simply evaporates at max_block, which is how this program
        // could print a success line for a registration that never existed. The chain is the only
        // authority on whether a transaction happened, so ask it.
        Ok(await_inclusion(relay, &txid, max_block))
    } else {
        // PRINT THE REFUSAL, DO NOT ONLY RETURN IT. Two separate bugs presented to a remote tester as a
        // silent line repeating with an empty stderr, because the loop's error path was reached on a
        // later iteration or not at all. The relay always says why; the client should always show it.
        println!("  !! the relay refused it: {}", printable(reply.trim(), 300));
        Err(format!("the relay refused the transaction: {}", printable(reply.trim(), 300)))
    }
}

/// The block a retry-spacing refusal names, if `text` is one. The node's message is "this chip's last enrolment was
/// not completed by its client — it can enrol again from block N" (ops/transaction_ops); the dash arrives JSON-escaped,
/// so this keys on the words after it. INVARIANT: if that message changes on the node, change this and its test.
pub fn retry_block(text: &str) -> Option<i64> {
    const MARK: &str = "can enrol again from block ";
    let at = text.find(MARK)? + MARK.len();
    let digits: String = text[at..].chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse().ok()
}

/// A rough duration for `blocks` blocks. ROUGH ON PURPOSE: block pacing is each node's local choice and not
/// consensus (CLAUDE.md "How a block gets made"), so this says "about" and uses the measured ~6.5 s cadence.
pub fn approx_wait(blocks: i64) -> String {
    if blocks <= 0 {
        return "now".into();
    }
    let secs = blocks * 13 / 2;
    let mins = (secs + 59) / 60;
    if mins < 2 {
        "about a minute".into()
    } else if mins < 120 {
        format!("about {mins} minutes")
    } else if mins < 48 * 60 {
        format!("about {} hours", (mins + 30) / 60)
    } else {
        format!("about {} days", (mins + 12 * 60) / (24 * 60))
    }
}

/// What to tell the owner when the relay refuses a fresh enrolment because the chip must still wait. Prints the
/// explanation and returns the one-line error main() shows on exit.
fn retry_refusal(relay: &Relay, ready: i64) -> String {
    let tip = relay.get("/status").ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("latest_block_height").and_then(|x| x.as_i64()));
    for (i, l) in retry_lines(ready, tip).iter().enumerate() {
        if i == 0 { println!("{}", bad(l)); } else { println!("{l}"); }
    }
    format!("this chip can enrol again from block {ready}; run this program again after that")
}

/// The text of retry_refusal, separated so it can be tested without a relay.
pub fn retry_lines(ready: i64, tip: Option<i64>) -> Vec<String> {
    let mut out = vec![
        "  !! This chip has to wait before it can enrol again.".to_string(),
        "     Its last enrolment was not completed by its client, so the chain spaces out the next try.".to_string(),
    ];
    match tip {
        Some(t) if t < ready => out.push(format!(
            "     It can enrol again from block {ready}. The chain is at block {t}: {} blocks to go, {}.",
            ready - t, approx_wait(ready - t))),
        _ => out.push(format!("     It can enrol again from block {ready}.")),
    }
    out.push("     Nothing was registered by this run. Run this program again once that block is reached.".to_string());
    out
}

/// What to tell the owner about a FAILED enrolment record (ops/tpm_enrol.STATE_FAILED).
///
/// THE EXACT RETRY BLOCK COMES FROM THE RELAY, never from a copy of the rule: a relay that serves `retry_ready_at`
/// (transaction_ops.tpm_retry_view — the block validation accepts the next enrolment at) is quoted exactly. An older
/// relay serves only `expires_at`, a true lower bound, so then say "not before" that; the relay names the exact block
/// when asked too early either way. Copying the node's constants here would be a second copy of a consensus rule.
pub fn failed_lines(rec: &Map<String, Value>) -> Vec<String> {
    let ready = rec.get("retry_ready_at").and_then(|v| v.as_i64());
    let expires = rec.get("expires_at").and_then(|v| v.as_i64());
    let tip = rec.get("tip").and_then(|v| v.as_i64());
    let mut out = vec![
        "  !! This enrolment did NOT complete.".to_string(),
        "     The answer this machine sent its challengers did not match the secrets they had sealed to".to_string(),
        "     this chip, so the chain marked the enrolment failed. Nothing was registered, and no".to_string(),
        "     identity gained anything from this attempt.".to_string(),
    ];
    match (expires, tip) {
        _ if ready.is_some() => {
            let r = ready.unwrap_or(0);
            match tip {
                Some(t) if t < r => out.push(format!(
                    "     This chip can start a new enrolment from block {r} (the chain is at block {t}, so {});\n     \
                     each failed attempt makes the wait longer.", approx_wait(r - t))),
                _ => out.push(format!("     This chip can start a new enrolment now (from block {r}).")),
            }
        }
        (Some(e), Some(t)) if t < e => out.push(format!(
            "     This chip can start a new enrolment after a waiting period that ends no earlier than\n     \
             block {e} (the chain is at block {t}, so at least {}); each failed attempt makes the\n     \
             wait longer.", approx_wait(e - t))),
        (Some(e), _) => out.push(format!(
            "     This chip can start a new enrolment after a waiting period that ends no earlier than\n     \
             block {e}; each failed attempt makes the wait longer.")),
        _ => out.push("     This chip can start a new enrolment after a waiting period; each failed attempt \
                       makes the wait longer.".to_string()),
    }
    out.push("     To retry, run this program again later. If it is still too early, the relay refuses and".to_string());
    out.push("     this program prints the exact block it can enrol from.".to_string());
    out
}

/// Leave the finished device proof where the wallet will find it. The wallet signs the registration,
/// because only it can — see the comment at the call site.
fn hand_back(relay: &Relay, address: &str, id: &str, device: &Value,
             max_block: i64) -> Result<(), String> {
    let body = json!({"address": address, "id": id, "device": device, "max_block": max_block})
        .to_string();
    // LEAVE IT ON EVERY RELAY, NOT JUST OURS. The drop store is a per-node IN-MEMORY dict — never
    // persisted, never gossiped (ops/node_attest.py) — and the wallet looks for the proof on whichever
    // relay IT is using. Those are not the same host: this helper now picks the most CURRENT relay while
    // a browser defaults to get.nadochain.com and rotates on its own when that one stalls. So a proof
    // dropped on one node was invisible to a wallet on another, and the owner pressed Renew against a
    // relay that had never heard of their chip. Reported within the hour of shipping the relay choice.
    //
    // Broadcasting is cheap and safe: a statement is 1-8 KB, the store is bounded and expiring, and a drop
    // is not a credential — consensus re-verifies the certify and the register is still signed by the
    // wallet alone. One relay accepting is enough; we only fail if none did.
    let mut accepted = 0usize;
    let mut seeds_kept = 0usize;
    // (answered, kept) of the HTTPS seed: while it answers, only ITS word counts for "any wallet can find it" — a plain
    // seed's {"ok": true} can be written by whoever sits on the path (2026-12-19 review). INVARIANT: see seeds_ok below.
    let mut tls_said: Option<bool> = None;
    let mut tried = 0usize;
    for cand in relay_candidates() {
        let r = match Relay::parse(&cand) {
            Ok(r) => r,
            Err(_) => continue,
        };
        tried += 1;
        // COUNT WHAT THE RELAY SAID, NOT THAT IT SPOKE. post_json succeeds on any HTTP reply, and a
        // refusal is a perfectly good reply — {"ok": false, "reason": ...}. Counting those as accepted
        // would print "left on 6 of 6 relays, so any wallet can find it" over a proof that no relay
        // kept, which is the exact class of false success line this program has already burned an owner
        // with once.
        // A REPLY IS COUNTED BY ITS JSON, AND ONLY A SEED'S COUNTS FOR "ANY WALLET CAN FIND IT" (audit 2026-12-18): a
        // listed peer is another relay's word, spoken over plain HTTP, and a substring test counted any body that merely
        // CONTAINED `"ok": true` (a reason string quoting it, an injected page). INVARIANT: drop_kept parses the reply;
        // the run succeeds only if a DEFAULT_RELAYS seed kept the proof — wallets read the seeds.
        if let Ok(reply) = r.post_json("/tpm_proof_drop", &body) {
            if cand.starts_with("https://") && DEFAULT_RELAYS.contains(&cand.as_str()) {
                tls_said = Some(tls_said.unwrap_or(false) || drop_kept(&reply));
            }
            if drop_kept(&reply) {
                accepted += 1;
                if DEFAULT_RELAYS.contains(&cand.as_str()) { seeds_kept += 1; }
            }
        }
    }
    let seeds_ok = seeds_kept_ok(tls_said, seeds_kept);
    if !seeds_ok {
        // NO SEED KEPT IT. Try the relay this run used one more time and report what it actually says —
        // a proof no relay holds is a failed hand-back, and saying so is the whole point of counting.
        let reply = relay.post_json("/tpm_proof_drop", &body)?;
        if !drop_kept(&reply) {
            println!("  {} {}", bad("!!"), format!("no relay kept the proof: {}", printable(reply.trim(), 300)));
            return Err(format!("no relay accepted the device proof: {}", printable(reply.trim(), 300)));
        }
        accepted = accepted.max(1);
    }
    println!("  {} {}", ok(".."),
             dim(&format!("proof left on {accepted} of {tried} relays, so any wallet can find it")));
    println!();
    println!("  {} {}", ok("This PC's chip has vouched for"), crate::colour::id(address));
    // SAY WHETHER THERE IS ANYTHING TO CONFIRM. A wallet only collects a proof when it actually needs to
    // register — first registration, an expired lease, or a presence mismatch. An address that is ALREADY
    // registered and present has nothing to do, so telling its owner to "open your wallet and confirm"
    // sends them looking for a control that will never appear, which is exactly what happened to the first
    // owner to complete this flow: they registered successfully, ran the helper again, and were told to
    // confirm something the wallet had no reason to show.
    if present_on_chain(relay, address) {
        println!("  That address is ALREADY registered with a device and collecting, so there is nothing to");
        println!("  confirm right now. The proof has been left on the relay anyway: your wallet will pick");
        println!("  it up by itself if the registration ever lapses and needs renewing.");
        return Ok(());
    }
    // SOME WALLETS SIGN IT THEMSELVES (operator 2026-09-13). A wallet that is open and set to sign
    // automatically collects this proof and registers within a block or two — so sending its owner off to
    // "open your wallet and confirm" is an instruction that was already carried out, for a control that
    // will have disappeared by the time they look. Watch the chain for a short while first and let it
    // answer the question; only ask the person to act if nobody did.
    println!("  The proof is on the relay. Watching for your wallet to pick it up…");
    let started = Instant::now();
    let mut registered = false;
    while started.elapsed() < WALLET_PICKUP_WAIT {
        sleep(POLL);
        if present_on_chain(relay, address) {
            registered = true;
            break;
        }
        println!("  {} {}", dim(".."), dim(&format!("waiting ({}s)", started.elapsed().as_secs())));
    }
    if registered {
        println!();
        println!("  {} {}", ok("Your wallet signed it and the registration is on chain."),
                 dim("Nothing further to do."));
    } else {
        println!();
        println!("  Open your wallet and confirm the registration — it must sign that itself, because a");
        println!("  registration is signed by the identity it registers. The proof is waiting for it.");
    }
    Ok(())
}

/// Did this /tpm_proof_drop reply say the relay KEPT the proof? Only a JSON object whose "ok" is the boolean true.
/// Did a seed keep the proof, so the success line may say any wallet can find it? An HTTPS seed that answered decides;
/// only when none answered do the plain seeds' replies count.
fn seeds_kept_ok(tls_said: Option<bool>, plain_or_any_seeds_kept: usize) -> bool {
    match tls_said { Some(kept) => kept, None => plain_or_any_seeds_kept > 0 }
}

fn drop_kept(reply: &str) -> bool {
    serde_json::from_str::<Value>(reply.trim()).ok()
        .and_then(|v| v.get("ok").and_then(|o| o.as_bool()))
        .unwrap_or(false)
}

/// What one relay says about `address`: registered with a device and present.
fn registered_present(relay: &Relay, address: &str) -> bool {
    relay.get(&format!("/mining_status?address={address}"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("registered_present").and_then(|x| x.as_bool()))
        .unwrap_or(false)
}

/// Whether `address` is registered and present, by the run's relay AND a second relay (2026-12-17 review). A success
/// line — "ALREADY registered", "the registration is on chain" — sends the owner away, so one relay's word is not
/// enough: a relay that lied here ended the run over a registration that did not exist (CLAUDE.md rule 6).
/// INVARIANT: neither line is printed on a single relay's answer; with no second relay answering, the owner is asked
/// to confirm, which is true either way.
fn present_on_chain(relay: &Relay, address: &str) -> bool {
    if !registered_present(relay, address) {
        return false;
    }
    // the second relay is another HOST: the same one over https and over port 80 is one relay's word twice
    seeds().iter().filter_map(|c| Relay::parse(c).ok()).filter(|r| r.host != relay.host).take(3)
        .any(|r| registered_present(&r, address))
}

/// Watch the chain until `txid` is in a block, or until `max_block` passes and it never can be.
///
/// Reports rather than fails: by the time this runs the transaction is signed and accepted, and the
/// caller's next step is usually to keep waiting anyway. What it removes is the SILENCE — an owner who
/// is told "submitted" and then watches nothing happen has no way to tell a slow chain from a dead
/// relay, and neither did this program.
fn await_inclusion(relay: &Relay, txid: &str, max_block: i64) -> bool {
    let started = Instant::now();
    loop {
        if let Ok(text) = relay.get(&format!("/get_transaction?txid={txid}")) {
            if let Ok(v) = serde_json::from_str::<Value>(&text) {
                // EXISTENCE IS THE CONFIRMATION. /get_transaction reads the MINED-tx index, so a hit
                // means a block carried it; there is no block_number in the reply to test (checked
                // against the live node — the keys are the transaction's own fields). A miss answers
                // {"txid": "Not found"}, so the discriminator is whether `sender` came back, not
                // whether the request succeeded.
                let landed = v.get("sender").and_then(|x| x.as_str()).is_some()
                    && v.get("txid").and_then(|x| x.as_str()) == Some(txid);
                if landed {
                    println!("  {} {}", ok(".."), dim("confirmed on chain"));
                    return true;
                }
            }
        }
        let tip = relay.get("/status").ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .and_then(|v| v.get("latest_block_height").and_then(|x| x.as_i64()))
            .unwrap_or(0);
        if tip > max_block {
            // PAST ITS DEADLINE AND NOT IN A BLOCK. `register` lands exactly at max_block, so once the
            // tip is beyond it the transaction can never be included by anyone. Say so plainly; the
            // alternative is an owner waiting on something the chain has already discarded.
            println!("  {} {}", bad("!!"),
                     format!("the transaction was accepted by the relay but never reached a block \
                              (deadline {max_block}, chain is at {tip})"));
            return false;
        }
        if started.elapsed() > AWAIT_INCLUSION {
            println!("  {} {}", warn(".."),
                     dim(&format!("not in a block yet after {}s (deadline {max_block}, chain at {tip}) \
                                   — still waiting", started.elapsed().as_secs())));
            return false;
        }
        sleep(POLL);
    }
}

fn chain_id(relay: &Relay) -> Result<String, String> {
    let text = relay.get("/status")?;
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("bad relay reply: {e}"))?;
    crate::tx::set_address_format(&v);
    v.get("chain_id").and_then(|x| x.as_str()).map(String::from)
        .ok_or_else(|| "relay did not report a chain id".into())
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Keep a double-clicked window open long enough to be read. Without this the process exits, the
/// console host closes, and whatever it printed — including the reason it failed — is gone.
pub fn pause() {
    use std::io::{BufRead, Write};
    print!("\n  Press Enter to close this window.");
    std::io::stdout().flush().ok();
    let mut line = String::new();
    std::io::stdin().lock().read_line(&mut line).ok();
}

// NO ADDRESS FROM THE FILENAME (2026-12-18 audit). This helper used to vouch for whatever hex address its own
// filename carried (`nado-tpm-enrol-<addr>.exe`), on a double-click, with no prompt — so the genuine, signed binary,
// renamed by someone else, made a stranger's chip certify THEIR identity, and the chip then stayed with it while it
// was live (TPM_EK_GUARD_HEIGHT), locking the owner out of their own. INVARIANT: the vouch address comes only from
// --vouch on the command line (or the tray's tap that names the full address), never from anything a sender of the
// file controls. tests/test_the_tpm_helper_never_vouches_for_an_address_in_its_filename.py pins this.

/// The identity file: the helper's OWN, in the user's own config folder — the renewer's folder
/// (%APPDATA%\nado-renew on Windows, $XDG_CONFIG_HOME or ~/.config/nado-renew elsewhere; nado-renew's dir()).
///
/// IT USED TO FALL BACK TO THE NODE'S OWN KEYFILE, and that was a bad idea that a test on a machine
/// running a node exposed immediately: it silently signed as the production node's address. A program
/// someone downloads and double-clicks must not reach into `~/nado/private/keys.dat` and use an
/// operator's live signing key because it happens to be on the same disk.
///
/// NOT BESIDE THE PROGRAM ANY MORE (audit 2026-12-18): a program run from a shared, served or synced folder
/// (C:\Users\Public, a network share, a web root) wrote its signing key there for anyone who can read the folder — one
/// such file once sat in this node's own served static/ for 16 days.
/// AND NOTHING BESIDE THE PROGRAM IS READ EITHER (2026-12-18 app review): a file found next to the exe used to be adopted
/// as the signer and moved into the config folder. Whoever can drop a file into the download folder could then choose the
/// signing key (and so race the enrolment's own messages), and a wallet keyfile that happened to carry this name would
/// have been read and moved, which rule 8 forbids outright. The identity is throwaway by design, so a run that finds none
/// here simply makes a new one. INVARIANT: an identity is only ever read from, and written to, the user's own config
/// folder; never next to the executable, never in a shared temp directory.
fn config_identity_path() -> Option<std::path::PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(std::path::PathBuf::from)
    } else {
        std::env::var_os("XDG_CONFIG_HOME").map(std::path::PathBuf::from).filter(|p| p.is_absolute())
            .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".config")))
    };
    base.filter(|p| p.is_absolute()).map(|b| b.join("nado-renew").join("nado-identity.json"))
}


/// The identity in `path` only when it is the file this helper writes: a seed whose derived address is the "address" it
/// names. Anything else (a wallet export, a truncated or foreign file) is not this helper's and is never used as a signer.
fn own_identity(path: &std::path::Path) -> Option<crate::tx::Keys> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()?;
    let seed = v.get("private_key")?.as_str()?;
    // an identity keeps the scheme it was made in ("alg"; absent = ML-DSA-44, every one made before 2026-12-14)
    let keys = crate::tx::Keys::from_seed_alg(seed, v.get("alg").and_then(|x| x.as_str())).ok()?;
    (v.get("address").and_then(|x| x.as_str()) == Some(keys.address.as_str())).then_some(keys)
}

/// Find an identity, or make one. NO PROMPTING, EVER: this asks a person for nothing, least of all a
/// private key — a program that asks a user to paste their key teaches a habit that is otherwise the
/// definition of a scam, and there is no reason to, because the key never needs to leave this machine
/// and this machine can make its own.
fn load_or_create_identity() -> Result<(crate::tx::Keys, std::path::PathBuf), String> {
    if let Some(path) = config_identity_path().filter(|p| p.exists()) {
        return match own_identity(&path) {
            Some(keys) => {
                println!("  signing as {} (from {})", keys.address, path.display());
                Ok((keys, path))
            }
            // never overwritten and never used: it is not a file this app wrote, so it may be someone's key
            None => Err(format!("{} is not this app's own identity file, so it is left exactly as it is. Move it \
                                 somewhere else and run again; the app then makes a new one.", path.display())),
        };
    }
    // Nothing found: mint one. An attested identity starts from zero by design — the open lane exists
    // so that a participant with no capital can produce blocks from ordinary hardware.
    let mut seed = [0u8; 32];
    crate::rand_bytes(&mut seed);
    let seed_hex = crate::tx::hex(&seed);
    // a NEW identity is made in the scheme new wallets use (CLAUDE.md rule 12), and the file names it
    let keys = crate::tx::Keys::from_seed_alg(&seed_hex, Some(crate::tx::NEW_SCHEME))?;
    let path = config_identity_path().ok_or("cannot find this user's config folder (APPDATA or HOME) to keep \
                                              the enrolment's own signing key in")?;
    if let Some(d) = path.parent() { let _ = std::fs::create_dir_all(d); }
    let doc = json!({
        "private_key": seed_hex,
        "public_key": keys.public_key,
        "address": keys.address,
        "alg": keys.alg,
    });
    // A KEY THAT CANNOT BE SAVED MUST BE A HARD FAILURE, not a shrug. An ephemeral signing key changes
    // the account between runs, and the exchange requires the commitment to come from the same account
    // that opened the enrolment — so a silently unwritten identity breaks message 3 and looks like a
    // consensus rule rejecting a legitimate prover.
    write_private(&path, &serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?)
        .map_err(|e| format!("{e}. The enrolment needs a signing key it can keep: without one the \
                              account changes between runs and the exchange cannot complete. Check that \
                              this account can write to {}.", path.parent().map(|d| d.display().to_string())
                                  .unwrap_or_default()))?;
    println!("  signing as {} (new, saved to {})", keys.address, path.display());
    Ok((keys, path))
}

/// Write a file only the owner can read. THE FILE IS THE IDENTITY — the 32-byte seed alone can spend
/// and can sign as this machine — so a default-permissions write on a shared box hands it away.
fn write_private(path: &std::path::Path, contents: &str) -> Result<(), String> {
    // WHOLE OR ABSENT (2026-12-19 review): the identity was written in place, so a crash mid-write left a truncated file
    // that every later run refused as "not this app's own identity" until the owner moved it by hand. It is now written
    // to `<name>.new`, flushed, and hard-linked into place — a link, not a rename, because a link refuses an existing
    // target exactly as create_new did, so an existing identity is still never overwritten. INVARIANT: never a bare
    // in-place write of the identity file.
    use std::io::Write;
    let tmp = path.with_extension("new");
    let _ = std::fs::remove_file(&tmp);                  // a .new left by a crash holds nothing worth keeping
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);                                   // owner-only before the first byte lands
    }
    // Windows inherits the parent directory's ACL; a per-user folder is already owner-only.
    let done = o.open(&tmp)
        .and_then(|mut f| { f.write_all(contents.as_bytes())?; f.sync_all() })
        .and_then(|_| put_in_place(&tmp, path, |a, b| std::fs::hard_link(a, b)))
        .map_err(|e| format!("cannot create {}: {e}", path.display()));
    let _ = std::fs::remove_file(&tmp);
    done
}

/// Move a finished file to its name, never over an existing one. A hard link refuses an existing target by itself, but not
/// every drive has hard links: exFAT, some network and redirected AppData folders answer "Incorrect function" (os error 1),
/// and the enrolment stopped there for good (sign-up reports, 2026-12-27). There the file is renamed instead, after
/// looking that the name is free. INVARIANT: "no hard links here" is never the end of an enrolment, and neither way
/// replaces an identity that exists or leaves a half-written one.
fn put_in_place(tmp: &std::path::Path, path: &std::path::Path,
                link: impl Fn(&std::path::Path, &std::path::Path) -> std::io::Result<()>) -> std::io::Result<()> {
    match link(tmp, path) {
        Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => {
            // symlink_metadata, not exists(): a name that cannot be read is taken, not free
            match std::fs::symlink_metadata(path) {
                Err(gone) if gone.kind() == std::io::ErrorKind::NotFound => std::fs::rename(tmp, path),
                _ => Err(std::io::ErrorKind::AlreadyExists.into()),
            }
        }
        done => done,
    }
}

/// What happens when someone double-clicks the exe: everything, with no questions.
pub fn run_interactive() -> Result<(), String> {
    println!();
    println!("  NADO — enrolling this PC's security chip");
    // SELF-IDENTIFYING OUTPUT. Three builds of this program were in circulation on one test machine at
    // once, and a pasted transcript could not be attributed to any of them. A report that does not say
    // which binary produced it costs a round trip to find out.
    println!("  build {}", BUILD);
    println!();
    println!("  Your PC has a TPM whose maker (AMD, Intel, Infineon, Nuvoton) signed a certificate");
    println!("  saying it is genuine. This proves a key lives inside that chip, so an identity is");
    println!("  anchored to real hardware. It does not ask Microsoft anything — that service is the");
    println!("  part that fails on a quarter of otherwise healthy machines.");
    println!();
    println!("  Nothing is asked of you and nothing leaves this PC except the proof itself.");
    println!("  It takes a few minutes: the chain carries four messages, each in a later block than");
    println!("  the one before it, and that ordering is what makes the proof a proof.");
    println!();
    run_auto(&pick_relay(), None)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_drive_without_hard_links_still_keeps_the_identity_and_never_overwrites_one() {
        let d = std::env::temp_dir().join(format!("nado-link-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let (tmp, path) = (d.join("id.new"), d.join("id.json"));
        let unsupported = |_: &std::path::Path, _: &std::path::Path| Err(std::io::Error::from_raw_os_error(1));
        std::fs::write(&tmp, "first").unwrap();
        super::put_in_place(&tmp, &path, unsupported).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "first");
        std::fs::write(&tmp, "second").unwrap();
        for links in [false, true] {
            let r = super::put_in_place(&tmp, &path, |a, b| if links { std::fs::hard_link(a, b) } else { unsupported(a, b) });
            assert_eq!(r.unwrap_err().kind(), std::io::ErrorKind::AlreadyExists);
            assert_eq!(std::fs::read_to_string(&path).unwrap(), "first");
        }
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn the_relays_chain_is_used_only_when_it_leads_with_the_chips_own_certificate() {
        let (rom, leaf, inter, other) = (vec![1u8], vec![2u8], vec![3u8], vec![4u8]);
        let own = vec![rom.clone(), leaf.clone()];                     // platform order: ROM first, leaf second
        // a completed path that leads with the chip's leaf is taken, intermediates and all
        assert_eq!(relay_chain_or_own(&own, vec![leaf.clone(), inter.clone(), rom.clone()]),
                   vec![leaf.clone(), inter.clone(), rom.clone()]);
        // another chip's certificate first: the chip's own bag, never the relay's
        assert_eq!(relay_chain_or_own(&own, vec![other.clone(), inter.clone()]), own);
        // the chip's leaf present but not first is still refused
        assert_eq!(relay_chain_or_own(&own, vec![inter.clone(), leaf.clone()]), own);
        // no chain from the relay: the chip's own
        assert_eq!(relay_chain_or_own(&own, vec![]), own);
    }

    #[test]
    fn the_second_relay_that_confirms_a_busy_chip_is_another_machine_never_the_first_under_another_name() {
        use crate::http::Relay;
        let seeds: Vec<Relay> = super::DEFAULT_RELAYS.iter().filter_map(|c| Relay::parse(c).ok()).collect();
        let others = |first: &str| -> Vec<String> {
            seeds.iter().filter(|r| super::machine(&r.host) != super::machine(first)).map(|r| r.host.clone()).collect()
        };
        // get.nadochain.com is the .206 relay behind a proxy: neither may confirm the other
        for first in ["get.nadochain.com", "38.242.201.206"] {
            let o = others(first);
            assert!(!o.iter().any(|h| h == "get.nadochain.com" || h == "38.242.201.206"), "{first} -> {o:?}");
            assert!(!o.is_empty(), "another machine is always left to ask");
        }
        assert!(others("185.100.232.131").iter().any(|h| h == "38.242.201.206"));
    }

    #[test]
    fn the_bond_is_offered_only_when_the_chain_says_it_would_open_this_enrolment() {
        // the node's two refusals (ops/transaction_ops, "ONE OPEN ENROLMENT PER CHIP"), word for word
        let below = "this chip already has an enrolment in progress — finish it or wait for it to expire";
        let at = "this chip already has an enrolment in progress — finish it or wait for it to expire, \
                  or open yours beside it with the 10 NADO enrolment bond";
        assert!(!super::bond_offered(below), "before TPM_ENROL_BOND_HEIGHT nobody is asked for coins");
        assert!(super::bond_offered(&format!("the relay refused the transaction: {{\"result\": false, \"message\": \"{at}\"}}")));
        assert!(!super::bond_offered("this attestation key already has an enrolment in progress"));
        assert!(!super::bond_offered("this tpm_enrol holds less than the 10 NADO enrolment bond — send it the bond first"));
        assert_eq!(super::ENROL_BOND, 10 * 10u64.pow(10), "protocol.TPM_ENROL_BOND, raw units");
        // before the gate a bonded enrolment is refused as carrying an amount, and the run falls back to free
        let pre = "tpm_enrol tx is fee-exempt and carries no amount";
        assert!(pre.contains(super::BOND_REFUSED) && !super::bond_offered(pre));
    }

    #[test]
    fn an_unneeded_bond_goes_back_above_the_transfer_fee_of_its_scheme() {
        assert_eq!(super::transfer_fee("mldsa44"), 1000);
        assert_eq!(super::transfer_fee("slhdsa128f"), 7000);
        assert_eq!(super::transfer_fee("unknown"), 7000, "an unknown scheme pays the largest multiple");
        assert_eq!(super::returnable(super::ENROL_BOND, 7000), Some(super::ENROL_BOND - 7000));
        // capped at the bond: coins the owner put in a self-enrolled identity are never swept (review 2026-12-19)
        assert_eq!(super::returnable(5 * super::ENROL_BOND, 7000), Some(super::ENROL_BOND - 7000));
        assert_eq!(super::returnable(u64::MAX, 7000), Some(super::ENROL_BOND - 7000));
        // "sent" is printed on the chain's own answer (a block carried it), never on a balance read that a dead or
        // lying relay answers with 0 (review 2026-12-19)
        let src = include_str!("enrol.rs");
        let body = &src[src.find("fn return_unneeded").unwrap()..src.find("fn send_back").unwrap()];
        assert!(body.contains("Ok(true) => println!") && !body.contains("if balance(relay, signer) < amount"));
        assert_eq!(super::returnable(7000, 7000), None, "nothing to send once the fee is paid");
        assert_eq!(super::returnable(0, 1000), None);
        assert_eq!(super::nado_amount(super::ENROL_BOND - 7000), "9.9999993");
        assert_eq!(super::nado_amount(super::ENROL_BOND), "10");
    }

    #[test]
    fn a_record_under_the_other_form_of_the_id_is_continued_only_if_this_identity_opened_it() {
        let r = |owner: &str, expired: bool| {
            json!({"state": "open", "owner": owner, "expired": expired}).as_object().unwrap().clone()
        };
        assert!(super::adopt_alt(&r("ndo_me", false), "ndo_me"));
        assert!(!super::adopt_alt(&r("ndo_them", false), "ndo_me"), "a copier's record is never adopted");
        assert!(!super::adopt_alt(&r("ndo_me", true), "ndo_me"), "an ended record is never adopted");
        assert!(!super::adopt_alt(&json!({"state": "open"}).as_object().unwrap().clone(), "ndo_me"));
    }

    #[test]
    fn the_bond_request_names_the_identity_to_pay_the_amount_and_where_it_returns() {
        let (signer, wallet) = ("ab".repeat(25), "cd".repeat(25));
        let t = super::bond_lines(&signer, &wallet).join("\n");
        assert!(t.contains(&format!("#pay?to={signer}&amount=10")), "{t}");
        assert!(t.contains(&format!("back to your wallet {wallet}")), "{t}");
        assert!(!super::bond_lines(&signer, &signer).join("\n").contains("back to your wallet"), "a self-vouching run is refunded here");
    }

    #[test]
    fn a_relay_claiming_a_height_far_ahead_of_the_rest_is_never_the_one_used() {
        let s = |v: &[(&str, i64)]| v.iter().map(|(c, h)| (c.to_string(), *h)).collect::<Vec<_>>();
        let (c, h, skipped) = super::choose_relay(&s(&[("a", 1000), ("liar", i64::MAX), ("b", 1001), ("c", 999)])).unwrap();
        assert_eq!((c.as_str(), h), ("b", 1001));
        assert_eq!(skipped, s(&[("liar", i64::MAX)]));
        // two liars out of five still do not move the middle
        let (c, _, _) = super::choose_relay(&s(&[("x", 5000), ("a", 1000), ("y", 5000), ("b", 1000), ("c", 1002)])).unwrap();
        assert_eq!(c, "c");
        // a stale relay is skipped, a lone relay is used, nothing answering is None
        let (_, _, skipped) = super::choose_relay(&s(&[("a", 1000), ("b", 1000), ("old", 500)])).unwrap();
        assert_eq!(skipped, s(&[("old", 500)]));
        assert_eq!(super::choose_relay(&s(&[("a", 7)])).unwrap().0, "a");
        assert!(super::choose_relay(&[]).is_none());
    }

    #[test]
    fn a_vouch_address_must_be_a_checksummed_address() {
        let k = tx::Keys::from_seed_alg(&"22".repeat(32), Some(tx::NEW_SCHEME)).unwrap();
        assert!(tx::address_ok(&k.address), "{}", k.address);
        // two senders read from live blocks (738100s): what the chain itself holds must pass
        for live in ["5322ac583b84e02a9cc381515a576c53b4944345aaa45674ff", "7c5ebd5981baa9609d293b90588bf2b963d2b1f0fbff972aa8"] {
            assert!(tx::address_ok(live), "{live}");
        }
        let mut bad = k.address.clone().into_bytes();
        bad[3] = if bad[3] == b'0' { b'1' } else { b'0' };
        for a in [String::from_utf8(bad).unwrap(), k.address.to_uppercase(), format!("ndo{}", k.address), "".into(),
                  k.address[..48].into(), format!("{}\x1b[2J", &k.address[..46])] {
            assert!(!tx::address_ok(&a), "{a:?}");
        }
        // refused before any relay, identity file or chip (a relay that cannot exist proves nothing was dialled first)
        let e = run_auto("relay.invalid:1", Some("not-an-address".into())).unwrap_err();
        assert!(e.contains("--vouch needs a NADO address"), "{e}");
    }

    #[test]
    fn a_plain_seeds_ok_never_stands_in_for_an_https_seed_that_refused() {
        assert!(!super::seeds_kept_ok(Some(false), 4));
        assert!(super::seeds_kept_ok(Some(true), 1));
        assert!(super::seeds_kept_ok(None, 1));
        assert!(!super::seeds_kept_ok(None, 0));
    }

    #[test]
    fn an_https_seed_at_the_current_height_is_the_relay_used() {
        let s = |v: &[(&str, i64)]| v.iter().map(|(c, h)| (c.to_string(), *h)).collect::<Vec<_>>();
        let tls = "https://get.nadochain.com";
        assert_eq!(super::choose_relay(&s(&[(tls, 1000), ("a", 1001), ("b", 1002)])).unwrap().0, tls);
        // plain seeds rewritten on the path cannot walk the run off it: not by claiming a few blocks more, nor by
        // moving the median so far that the https seed looks stale or ahead (2026-12-19 review)
        let lie = |d: i64| s(&[(tls, 1000), ("a", 1000 + d), ("b", 1000 + d), ("c", 1000 + d), ("d", 1000 + d)]);
        for d in [3, 50, 200, -200, i64::MAX / 2] { assert_eq!(super::choose_relay(&lie(d)).unwrap().0, tls, "{d}"); }
        // with no https seed answering, the plain choice is unchanged
        assert_eq!(super::choose_relay(&s(&[("a", 1001), ("b", 1002)])).unwrap().0, "b");
        // the https seed is first in the compiled-in list, and a plain build never probes it
        assert_eq!(DEFAULT_RELAYS[0], tls);
        assert!(crate::http::has_tls() || !super::seeds().contains(&tls));
    }

    #[test]
    fn an_enrolment_id_is_the_chains_32_hex_form_or_it_is_refused() {
        assert!(super::valid_id(&"0a".repeat(16)));
        for bad in ["", "0A0A0A0A0A0A0A0A0A0A0A0A0A0A0A0A", &"0".repeat(33), "0000000000000000000000000000000&", "x"] {
            assert!(!super::valid_id(bad), "{bad:?}");
        }
    }

    #[test]
    fn a_record_another_identity_opened_stops_the_run_and_says_when_to_retry() {
        let rec = |state: &str, owner: &str| serde_json::json!({"state": state, "owner": owner, "expires_at": 720900})
            .as_object().unwrap().clone();
        let line = super::foreign_owner_line(&rec("open", "ndo_them\u{1b}[2K"), "ndo_me").unwrap();
        assert!(line.contains("another identity") && line.contains("720900") && line.contains("Nothing was registered"));
        assert!(!line.contains('\u{1b}'));
        assert!(super::foreign_owner_line(&rec("commit", "ndo_them"), "ndo_me").is_some());
        assert!(super::foreign_owner_line(&rec("open", "ndo_me"), "ndo_me").is_none());
        assert!(super::foreign_owner_line(&rec("proven", "ndo_them"), "ndo_me").is_none());
    }

    use super::*;

    #[test]
    fn a_proof_counts_as_kept_only_when_the_reply_says_ok_true_as_json() {
        assert!(drop_kept(r#"{"ok": true}"#));
        assert!(drop_kept(" {\"ok\":true,\"id\":\"ab\"}\n"));
        for no in [r#"{"ok": false, "reason": "said \"ok\": true"}"#, r#"<html>"ok": true</html>"#,
                   r#"{"ok": "true"}"#, r#"{"result": {"ok": true}}"#, "", "ok"] {
            assert!(!drop_kept(no), "{no}");
        }
    }

    #[test]
    fn the_helper_never_takes_a_wallet_key_and_keeps_its_own_in_the_config_folder() {
        let err = run(&["--keys".into(), "keys.dat".into()]).unwrap_err();
        assert!(err.contains("never reads a wallet key"), "{err}");
        let p = config_identity_path().expect("HOME or APPDATA is set in tests");
        assert!(p.ends_with("nado-renew/nado-identity.json") || p.ends_with(r"nado-renew\nado-identity.json"), "{p:?}");
        if let Some(exe_dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.to_path_buf())) {
            assert!(!p.starts_with(&exe_dir), "the identity must not live beside the program: {p:?}");
        }
    }

    #[test]
    fn only_the_apps_own_identity_file_is_ever_used_as_a_signer() {
        let dir = std::env::temp_dir().join(format!("nado-own-identity-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let seed = "11".repeat(32);
        let keys = crate::tx::Keys::from_seed_alg(&seed, Some(crate::tx::NEW_SCHEME)).unwrap();
        let put = |name: &str, v: Value| { let p = dir.join(name); std::fs::write(&p, v.to_string()).unwrap(); p };
        // the file this app writes: a seed and the address it derives
        let own = put("own.json", json!({"private_key": seed, "public_key": keys.public_key, "address": keys.address, "alg": keys.alg}));
        assert_eq!(own_identity(&own).map(|k| k.address), Some(keys.address.clone()));
        // a wallet export or any other key file: no address, another address, or an unreadable seed is never adopted
        for (name, v) in [("bare.json", json!({"private_key": seed})),
                          ("other.json", json!({"private_key": seed, "address": "ndo".to_string() + &"a".repeat(45), "alg": keys.alg})),
                          ("junk.json", json!({"private_key": "zz", "address": keys.address}))] {
            assert!(own_identity(&put(name, v)).is_none(), "{name} must not be used as a signer");
        }
        let _ = std::fs::remove_dir_all(&dir);
        // and nothing beside the program is a candidate at all: the loader names one path, the config folder's
        let src = include_str!("enrol.rs");
        let body = &src[src.find("fn load_or_create_identity").unwrap()..];
        let body = &body[..body.find("\n}\n").unwrap()];
        assert!(!body.contains("current_exe") && !body.contains("legacy"), "the identity is read from the config folder only");
    }

    fn rec(v: Value) -> Map<String, Value> {
        v.as_object().cloned().unwrap()
    }

    #[test]
    fn a_delayed_draw_names_its_block_and_never_reads_as_unanswered_challengers() {
        // the record /tpm_enrolment served for 0808db47 before its draw: five placeholders, draw at 699720
        let r = rec(json!({"state": "open", "draw_pending": true, "draw_at": 699720, "tip": 699680, "blobs": [],
                           "challengers": vec!["(drawn at block 699720)"; 5]}));
        let line = draw_wait_line(&r).expect("a pending draw is said");
        assert!(line.contains("block 699720") && line.contains("40 blocks") && line.contains("about 5 min"), "{line}");
        assert!(!line.contains("answered"), "nobody is drawn yet, so nobody can have failed to answer: {line}");
        let now = draw_wait_line(&rec(json!({"state": "open", "draw_pending": true, "draw_at": 699720, "tip": 699721})));
        assert!(now.unwrap().contains("being drawn now"));
        // once drawn (or from a node that does not serve the fields) the count of answers is the right report
        assert!(draw_wait_line(&rec(json!({"state": "open", "draw_pending": false, "draw_at": 699720, "tip": 699730}))).is_none());
        assert!(draw_wait_line(&rec(json!({"state": "open", "blobs": [], "challengers": ["a", "b", "c"]}))).is_none());
        assert!(draw_wait_line(&rec(json!({"state": "commit", "draw_pending": true, "draw_at": 1, "tip": 0}))).is_none());

        // the tray's menu line reads the same two numbers, never a re-derived epoch rule
        assert_eq!(draw_wait(&r), Some((699720, 40)));
        assert_eq!(draw_wait(&rec(json!({"state": "open", "draw_pending": true, "draw_at": 699720, "tip": 699730}))), Some((699720, 0)));
    }

    #[test]
    fn a_failed_enrolment_says_nothing_was_registered_and_never_claims_success() {
        let lines = failed_lines(&rec(json!({"state": "failed", "expires_at": 132500, "tip": 132400})));
        let all = lines.join("\n");
        assert!(all.contains("did NOT complete"));
        assert!(all.contains("Nothing was registered"));
        assert!(all.contains("no earlier than\n     block 132500"));
        assert!(all.contains("run this program again"));
        assert!(!all.contains("DONE"), "a failed enrolment must never print a success line");
    }

    #[test]
    fn a_failed_enrolment_quotes_the_relays_exact_retry_block() {
        let all = failed_lines(&rec(json!({"state": "failed", "expires_at": 132500, "retry_ready_at": 133100,
                                           "tip": 132400}))).join("\n");
        assert!(all.contains("from block 133100"), "{all}");
        assert!(!all.contains("no earlier than"), "an exact block is not a lower bound: {all}");
        assert!(!all.contains("DONE"));
    }

    #[test]
    fn a_failed_enrolment_without_an_expiry_gives_no_invented_block() {
        let all = failed_lines(&rec(json!({"state": "failed"}))).join("\n");
        assert!(all.contains("after a waiting period"));
        assert!(!all.contains("block 0"));
    }

    #[test]
    fn the_retry_block_is_read_from_the_relays_refusal_as_it_arrives() {
        // as main() sees it: post_json's HTTP-403 error, with the dash JSON-escaped by aiohttp
        let e = "relay returned HTTP 403: {\"result\": false, \"message\": \"this chip's last enrolment was not \
                 completed by its client \\u2014 it can enrol again from block 133100\"}";
        assert_eq!(retry_block(e), Some(133100));
        assert_eq!(retry_block("it can enrol again from block 42"), Some(42));
        assert_eq!(retry_block("this chip already has an enrolment in progress"), None);
        assert_eq!(retry_block("can enrol again from block x"), None);
    }

    #[test]
    fn the_retry_refusal_names_the_block_and_a_rough_wait() {
        let all = retry_lines(133100, Some(132800)).join("\n");
        assert!(all.contains("from block 133100"));
        assert!(all.contains("300 blocks to go, about 33 minutes"));
        assert!(!retry_lines(133100, None).join("\n").contains("to go"));
    }

    #[test]
    fn rough_waits_read_naturally() {
        assert_eq!(approx_wait(0), "now");
        assert_eq!(approx_wait(5), "about a minute");
        assert_eq!(approx_wait(300), "about 33 minutes");
        assert_eq!(approx_wait(76800), "about 6 days");
    }

    #[test]
    fn the_chip_opens_only_blobs_read_over_tls_when_it_can() {
        assert!(needs_tls_reread(false, true), "a plain read is re-read over TLS");
        assert!(!needs_tls_reread(true, true), "a TLS read stands");
        assert!(!needs_tls_reread(false, false), "a build without TLS has nothing better");
        let src = include_str!("enrol.rs");
        let at = src.find("let secret = activate_all(").unwrap();
        assert!(src[..at].rfind("needs_tls_reread(relay.tls, crate::http::has_tls())").map_or(false, |g| at - g < 2500),
                "the TLS re-read guards the activation");
    }

    #[test]
    fn the_identity_file_is_written_whole_and_never_over_an_existing_one() {
        let d = std::env::temp_dir().join(format!("nado-wp-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&d);
        let p = d.join("nado-identity.json");
        let _ = std::fs::remove_file(&p);
        std::fs::write(p.with_extension("new"), "trunc").unwrap();   // a crash's leftover
        write_private(&p, "{\"a\":1}").unwrap();
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "{\"a\":1}");
        assert!(!p.with_extension("new").exists(), "no temp file is left behind");
        assert!(write_private(&p, "{\"b\":2}").is_err(), "an existing identity is never overwritten");
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "{\"a\":1}");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600);
        }
        let _ = std::fs::remove_dir_all(&d);
    }
}

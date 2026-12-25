"""THE CHIP HELPER TRUSTS NO SINGLE RELAY AND DIALS ONLY PUBLIC HOSTS (2026-12-17 review of the attestation apps).

The chip helper (apps/nado-tpm-attest, inside the tray) reads relays it found in other relays' /peers lists and fetches
certificate issuers a chip's certificate names. Neither is ours, so pinned from the source:
  1. the run's relay is the most current one inside a band around the MEDIAN claimed height — a relay claiming a height
     far ahead of the rest is skipped, never chosen;
  2. "already registered" / "the registration is on chain" are printed only when the run's relay AND a second relay say
     so, because both lines send the owner away;
  3. a host or address someone else named (a /peers entry, a certificate's issuer URL) is dialled only at a public
     address, and no request is written from a host or path holding a space or a control character;
  4. relay text reaches the console without control characters; a chunk size, a hex string or an enrolment id that is
     not well formed is an error, never a panic or a value carried on;
  5. a record another identity opened stops the run with an honest line naming when to try again.
The Rust half is pinned by `cargo test` in apps/nado-tpm-attest (the tests named below); the tray that ships it is 2.3.6.
Run: python3 tests/test_the_chip_helper_trusts_no_single_relay_and_dials_only_public_hosts.py
"""
import os
import _harness
_harness.isolate("nado-test-chip-helper-relays-")
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
_report = _harness.Report()
check = _report.check


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


H = "apps/nado-tpm-attest/src/"
enrol, http, chip, tx = src(H + "enrol.rs"), src(H + "http.rs"), src(H + "chip.rs"), src(H + "tx.rs")

# 1. the median, not the top
c = enrol[enrol.index("fn choose_relay("):]
c = c[:c.index("\n}\n")]
check("the relay is chosen around the lower median claim, inside a band either side",
      "hs[(hs.len() - 1) / 2]" in c and "mid.saturating_add(RELAY_AHEAD_BLOCKS)" in c
      and "mid.saturating_sub(RELAY_STALE_BLOCKS)" in c)
check("pick_relay goes through choose_relay and names what it skipped",
      "choose_relay(&seen)" in enrol and "— skipping it" in enrol)
check("...and a cargo test pins a far-ahead liar never being used",
      "fn a_relay_claiming_a_height_far_ahead_of_the_rest_is_never_the_one_used()" in enrol)

# 2. two relays before a success line
check("no success line reads one relay's registered_present directly",
      enrol.count('registered_present").and_then') == 1 and enrol.count("present_on_chain(relay, address)") == 2)
p = enrol[enrol.index("fn present_on_chain("):]
p = p[:p.index("\n}\n")]
check("present_on_chain needs the run's relay and another one", "registered_present(relay, address)" in p
      # another HOST, not another URL (2026-12-18): the seed over https and over :80 is one relay's word twice
      and "r.host != relay.host" in p and ".any(|r| registered_present(&r, address))" in p)

# 3. public hosts only, no request smuggling
rc = enrol[enrol.index("fn relay_candidates("):]
rc = rc[:rc.index("\n}\n")]
check("a relay listed by another relay is used only at a public IPv4 address", "is_public(" in rc and "Ipv4Addr" in rc)
check("a certificate's issuer URL is fetched only at a public address", "Relay::outside(" in chip)
check("an outside relay filters its socket addresses to public ones",
      "pub fn outside(" in http and "r.public_only = true;" in http
      and ".filter(|sa| !self.public_only || is_public(sa.ip()))" in http)
for net in ("is_private()", "is_loopback()", "is_link_local()", "0xfe00) == 0xfc00", "0xffc0) == 0xfe80", "to_ipv4_mapped()"):
    check(f"is_public refuses {net}", net in http)
check("no request is written from a host or path holding a control character or a space",
      "pub fn request_safe(" in http and "is_ascii_graphic" in http
      and "fn a_request_is_never_written_from_a_host_or_path_holding_a_line_break()" in http)

# 4. well-formed or refused
check("relay text reaches the console through printable", "pub fn printable(" in http
      and enrol.count("printable(reply.trim(), 300)") >= 3 and "printable(String::from_utf8_lossy(&body).trim(), 300)" in http)
check("a chunk size that is not a number is an error, not a panic",
      "fn dechunk(" in http and "checked_add" in http
      and "fn a_chunk_size_inside_an_invalid_byte_is_an_answer_not_a_panic()" in http)
check("text and binary replies are read by the one framing function, so a certificate's status and chunks are honoured",
      http.count("reply_body(") >= 3 and "reply_body(&self.request_raw(" in http and "Ok(raw[pos + 4..].to_vec())" not in http)
check("unhex refuses what is not hex before slicing", "is_ascii_hexdigit" in tx
      and "fn unhex_refuses_what_is_not_hex_and_never_panics()" in tx)
check("an enrolment id is the chain's 32 lowercase hex or refused",
      "if !valid_id(&id)" in enrol and "id.len() == 32" in enrol)

# 5. a record someone else opened
f = enrol[enrol.index("fn foreign_owner_line("):]
f = f[:f.index("\n}\n")]
check("a record another identity opened stops the run, naming its end block",
      "foreign_owner_line(&rec, signer)" in enrol and 'matches!(state, "open" | "commit")' in f
      and "expires_at" in f and "Nothing was registered" in f)

check("the tray that carries these is 2.3.6 or later",
      re.search(r'^version = "2\.3\.([6-9]|\d\d)"', src("apps/nado-tray/Cargo.toml"), re.M) is not None)
_report.done()

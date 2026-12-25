//! A minimal HTTP/1.1 client over std::net.
//!
//! WHY NOT A CRATE. The relay speaks plain http on its own port, so the only thing an HTTP crate would
//! add here is TLS — and TLS is what turns a Windows cross-build from one command into a project
//! (vendored OpenSSL, or rustls plus a certificate store). This is sixty lines, has no build
//! requirements on any target, and its failure modes are visible.
//!
//! It is NOT a general-purpose client: no redirects, no chunked-encoding edge cases beyond the one the
//! node emits, no connection reuse. It talks to one relay.

use std::io::{Read, Write};
use std::net::{IpAddr, TcpStream, ToSocketAddrs};

/// The most a reply may carry (see the read in `request`).
pub const MAX_REPLY: u64 = 4 << 20;
use std::time::Duration;

pub struct Relay {
    pub host: String,
    pub port: u16,
    /// Dial only public addresses (see `outside`).
    pub public_only: bool,
    /// Reached over HTTPS, through the TLS transport the program registered (set_tls_transport), never over plain TCP.
    pub tls: bool,
}

/// A request over HTTPS: (method, full https URL, JSON body) -> (status, body). Returns the body capped at MAX_REPLY.
pub type TlsTransport = fn(&str, &str, Option<&str>) -> Result<(u16, Vec<u8>), String>;
static TLS: std::sync::OnceLock<TlsTransport> = std::sync::OnceLock::new();

/// THE ENROLMENT SPEAKS TLS THROUGH THE PROGRAM THAT CARRIES IT (2026-12-18 app review). This crate has no TLS stack of
/// its own, so a chip enrolment ran over plain HTTP to every relay, where anyone on the path could block or rewrite it.
/// The tray registers nado-renew's (the same ureq agent its renewals use, redirects off) before a run, and an
/// `https://` relay then goes through it. INVARIANT: an https relay is never dialled over plain TCP; without a transport
/// it fails loudly, so a TLS address can never quietly become a plain one.
pub fn set_tls_transport(f: TlsTransport) {
    let _ = TLS.set(f);
}

/// Whether this process can reach an `https://` relay.
pub fn has_tls() -> bool {
    TLS.get().is_some()
}

/// Whether `ip` is an address on the public internet. A URL read out of a certificate, or a relay address another relay
/// listed, is chosen by someone else, and this program runs inside the owner's own network: a loopback, private,
/// link-local, shared (CGNAT) or reserved address is where their router, printer and NAS answer. The node refuses the
/// same set for its own certificate fetches (ops/outbound_guard). INVARIANT: an IPv4-mapped IPv6 address is judged as
/// the IPv4 address it carries.
pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let o = v.octets();
            !(v.is_unspecified() || v.is_loopback() || v.is_private() || v.is_link_local() || v.is_broadcast()
                || v.is_documentation() || v.is_multicast()
                || o[0] == 0                                    // "this network"
                || (o[0] == 100 && (o[1] & 0xc0) == 64)        // 100.64/10, carrier-grade NAT
                || (o[0] == 192 && o[1] == 0 && o[2] == 0)     // 192.0.0/24, protocol assignments
                || (o[0] == 198 && (o[1] & 0xfe) == 18)        // 198.18/15, benchmarking
                || o[0] >= 240)                                 // reserved
        }
        IpAddr::V6(v) => {
            if let Some(m) = v.to_ipv4_mapped() {
                return is_public(IpAddr::V4(m));
            }
            let s = v.segments();
            !(v.is_unspecified() || v.is_loopback() || v.is_multicast()
                || (s[0] & 0xfe00) == 0xfc00                    // fc00::/7, unique local
                || (s[0] & 0xffc0) == 0xfe80                    // fe80::/10, link local
                || (s[0] == 0x2001 && s[1] == 0x0db8))          // documentation
        }
    }
}

/// Whether `s` may go into a request line or a Host header as it is. A certificate's URL is a length-prefixed string
/// that is decoded as UTF-8, so it can carry CR/LF: written into "GET {path} HTTP/1.1\r\nHost: {host}" those end the
/// line and add headers, or a whole second request, that the certificate's author chose. INVARIANT: no request is
/// written from a host or path holding a control character, a space or a non-ASCII byte.
pub fn request_safe(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_graphic())
}

impl Relay {
    /// Parse `host`, `host:port`, or `http://host:port`, defaulting to the node port.
    pub fn parse(s: &str) -> Result<Relay, String> {
        Relay::parse_with_default(s, 9173)
    }

    /// THE DEFAULT PORT IS NOT UNIVERSAL. A relay lives on 9173 and an arbitrary http:// URL lives on
    /// 80, and defaulting a vendor's certificate host to 9173 does not fail — it HANGS, connecting to a
    /// port nothing answers on, which presents as the program freezing rather than as a wrong address.
    pub fn parse_with_default(s: &str, default_port: u16) -> Result<Relay, String> {
        let s = s.trim();
        let (s, tls, default_port) = match s.strip_prefix("https://") {
            Some(rest) => (rest, true, 443),
            None => (s.trim_start_matches("http://"), false, default_port),
        };
        let s = s.trim_end_matches('/');
        let (host, port) = match s.rsplit_once(':') {
            Some((h, p)) => (h.to_string(), p.parse::<u16>().map_err(|_| "bad port")?),
            None => (s.to_string(), default_port),
        };
        if host.is_empty() {
            return Err("relay host is empty".into());
        }
        Ok(Relay { host, port, public_only: false, tls })
    }

    /// A host SOMEONE ELSE named — a certificate's issuer URL, a relay another relay listed — which is dialled only at a
    /// public address. The address is checked as it is dialled, after resolution, so a name that resolves to the
    /// owner's own network is refused however it is spelled. A relay the owner named themselves (--relay) is theirs to
    /// choose and is parsed with `parse`.
    pub fn outside(s: &str, default_port: u16) -> Result<Relay, String> {
        let mut r = Relay::parse_with_default(s, default_port)?;
        // the public-address check runs on the address this file dials itself; a TLS request is dialled by the transport,
        // which cannot be held to it, so a host someone else named is never reached that way
        if r.tls {
            return Err("an https address someone else named is not followed".into());
        }
        r.public_only = true;
        Ok(r)
    }

    pub fn get(&self, path: &str) -> Result<String, String> {
        self.request("GET", path, None)
    }

    /// A GET whose body is BINARY. Certificates are DER, and routing them through the text path
    /// replaces every invalid UTF-8 byte with U+FFFD — which corrupts the certificate silently and
    /// presents as a parse failure somewhere far away.
    pub fn get_bytes(&self, path: &str) -> Result<Vec<u8>, String> {
        reply_body(&self.request_raw("GET", path, None)?)
    }

    pub fn post_json(&self, path: &str, body: &str) -> Result<String, String> {
        self.request("POST", path, Some(body))
    }

    fn request(&self, method: &str, path: &str, body: Option<&str>) -> Result<String, String> {
        let raw = self.request_raw(method, path, body)?;
        self.finish_text(&raw)
    }

    fn request_raw(&self, method: &str, path: &str, body: Option<&str>) -> Result<Vec<u8>, String> {
        if !request_safe(&self.host) || !request_safe(path) {
            return Err("refusing a request whose host or path holds a control character or a space".into());
        }
        if self.tls {
            let send = TLS.get().ok_or_else(|| format!("https://{} needs TLS, which this program was built without",
                                                       self.host))?;
            let port = if self.port == 443 { String::new() } else { format!(":{}", self.port) };
            let (status, reply) = send(method, &format!("https://{}{port}{path}", self.host), body)?;
            if reply.len() as u64 > MAX_REPLY {
                return Err(format!("reply larger than {MAX_REPLY} bytes"));
            }
            // framed as the plain path frames a reply, so finish_text and get_bytes read both the same way
            let mut raw = format!("HTTP/1.1 {status} -\r\n\r\n").into_bytes();
            raw.extend_from_slice(&reply);
            return Ok(raw);
        }
        let addr = format!("{}:{}", self.host, self.port);
        // CONNECT WITH A DEADLINE. A plain TcpStream::connect to a host that drops packets waits for
        // the OS default, which is minutes — long enough that a user reasonably concludes the program
        // has hung, and a vendor endpoint that is merely unreachable should not look like a crash.
        let deadline = Duration::from_secs(10);
        let mut stream = addr
            .to_socket_addrs()
            .map_err(|e| format!("resolve {addr}: {e}"))?
            .filter(|sa| !self.public_only || is_public(sa.ip()))
            .find_map(|sa| TcpStream::connect_timeout(&sa, deadline).ok())
            .ok_or_else(|| format!("connect {addr}: unreachable{}",
                                   if self.public_only { " at a public address" } else { "" }))?;
        stream.set_read_timeout(Some(Duration::from_secs(20))).ok();
        stream.set_write_timeout(Some(Duration::from_secs(20))).ok();

        let mut req = format!(
            "{method} {path} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nUser-Agent: nado-tpm-attest\r\n",
            self.host
        );
        if let Some(b) = body {
            req.push_str("Content-Type: application/json\r\n");
            req.push_str(&format!("Content-Length: {}\r\n", b.len()));
        }
        req.push_str("\r\n");
        if let Some(b) = body {
            req.push_str(b);
        }
        stream.write_all(req.as_bytes()).map_err(|e| format!("write: {e}"))?;

        // A REPLY IS CAPPED. The certificate walk (chip.rs) follows URLs from inside certificates, so the far end is
        // anyone's server, and an endless body grew this buffer until the machine ran out of memory. The largest real
        // reply (a challenger list, a DER certificate) is a few KB. INVARIANT: no read here is unbounded.
        read_reply(&mut stream, MAX_REPLY, REPLY_DEADLINE)
    }

    fn finish_text(&self, raw: &[u8]) -> Result<String, String> {
        Ok(String::from_utf8_lossy(&reply_body(raw)?).into_owned())
    }
}

/// The body of a whole reply, or why there is none. HEADERS AND CHUNKS ARE FRAMED IN BYTES, so they are taken apart as
/// bytes and only the finished body becomes text. De-chunking the lossily decoded text counted chunk sizes in bytes over
/// a string in which every invalid byte had become the three-byte U+FFFD, so a size landing inside one panicked on a char
/// boundary and took the tray's proving thread with it. INVARIANT: no slice of a reply is taken on a str, and text and
/// binary replies are both read HERE: the binary path once skipped the status and the chunks, so a vendor's server that
/// answered in chunks, or with an error page, came back as a certificate that does not parse (2026-12-25).
fn reply_body(raw: &[u8]) -> Result<Vec<u8>, String> {
    let pos = raw.windows(4).position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| "malformed response (no header terminator)".to_string())?;
    let head = String::from_utf8_lossy(&raw[..pos]).into_owned();
    let rest = &raw[pos + 4..];

    let status: u16 = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|c| c.parse().ok())
        .ok_or_else(|| "malformed status line".to_string())?;

    // The node closes the connection, so a chunked body still arrives whole; de-chunk it when the
    // header says so rather than handing the caller size markers it would parse as JSON.
    let body = if head.to_ascii_lowercase().contains("transfer-encoding: chunked") {
        dechunk(rest)?
    } else {
        rest.to_vec()
    };

    if !(200..300).contains(&status) {
        return Err(format!("relay returned HTTP {status}: {}",
                           printable(String::from_utf8_lossy(&body).trim(), 300)));
    }
    Ok(body)
}

/// How long a whole reply may take to arrive.
const REPLY_DEADLINE: Duration = Duration::from_secs(60);

/// A REPLY HAS A DEADLINE, NOT ONLY EACH READ (the 2026-12-17 fourth review): the 20 s read timeout bounds one read, so a
/// relay or a certificate's server that sent a byte every 19 s kept a 4 MiB reply coming for most of a day while the
/// enrolment, or the tray's proving thread, waited on it. Each read now waits at most what is left of `total`, and a reply
/// still arriving at the deadline is refused. INVARIANT: every reply this program reads goes through here, capped in
/// size AND in time (the phone's Relays.getAt and the desktop renewer's ureq timeout are the twins).
fn read_reply(stream: &mut TcpStream, cap: u64, total: Duration) -> Result<Vec<u8>, String> {
    let until = std::time::Instant::now() + total;
    let mut raw = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        let left = until.saturating_duration_since(std::time::Instant::now());
        if left.is_zero() {
            return Err(format!("reply still arriving after {} s", total.as_secs()));
        }
        let per_read = Duration::from_secs(20);
        stream.set_read_timeout(Some(left.min(per_read))).map_err(|e| format!("read: {e}"))?;
        // a read cut short by the deadline's own timeout is the deadline, said as such (decided by which timeout was set:
        // the OS can wake a hair before `until`, so comparing clocks here made the message flip)
        let n = stream.read(&mut buf).map_err(|e| if left < per_read
            && matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) {
            format!("reply still arriving after {} s", total.as_secs())
        } else {
            format!("read: {e}")
        })?;
        if n == 0 {
            return Ok(raw);
        }
        raw.extend_from_slice(&buf[..n]);
        if raw.len() as u64 > cap {
            return Err(format!("reply larger than {cap} bytes"));
        }
    }
}

fn dechunk(mut s: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    loop {
        let k = s.windows(2).position(|w| w == b"\r\n").ok_or("truncated chunk header")?;
        let size_line = std::str::from_utf8(&s[..k]).map_err(|_| "bad chunk size")?;
        let n = usize::from_str_radix(size_line.trim().split(';').next().unwrap_or("0"), 16)
            .map_err(|_| "bad chunk size")?;
        let rest = &s[k + 2..];
        if n == 0 {
            return Ok(out);
        }
        if rest.len() < n {
            return Err("truncated chunk body".into());
        }
        out.extend_from_slice(&rest[..n]);
        s = rest.get(n.checked_add(2).ok_or("bad chunk size")?..).ok_or("truncated chunk terminator")?;
    }
}

/// `s` as one line of at most `max` characters with every control character dropped. Text a relay or a certificate
/// supplied reaches a console, and an escape sequence in it can move the cursor, recolour or overwrite the lines this
/// program printed — a refusal could be made to look like a success line. INVARIANT: text from outside this program is
/// printed only through this (or `crate::enrol::shown`, which calls it).
pub fn printable(s: &str, max: usize) -> String {
    // and every direction mark: an RLO reverses the rest of the line, so the words shown are not the words sent
    s.chars().filter(|c| !c.is_control() && !matches!(*c, '\u{200e}' | '\u{200f}' | '\u{061c}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')).take(max).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_chunk_size_inside_an_invalid_byte_is_an_answer_not_a_panic() {
        // 3 bytes declared, the body is one invalid byte then "ab": the old str slice fell inside U+FFFD
        let mut raw = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\n\xffa\r\n1\r\nb\r\n0\r\n\r\n".to_vec();
        let r = Relay::parse("x:1").unwrap();
        assert_eq!(r.finish_text(&raw).unwrap(), "\u{fffd}ab");
        raw.truncate(raw.len() - 9);
        assert!(r.finish_text(&raw).is_err());
        let huge = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nffffffffffffffff\r\nab".to_vec();
        assert!(r.finish_text(&huge).is_err());
    }

    #[test]
    fn a_certificate_sent_in_chunks_arrives_whole_and_an_error_page_is_an_error() {
        let chunked = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\n\x30\x82\r\n1\r\n\xff\r\n0\r\n\r\n";
        assert_eq!(reply_body(chunked).unwrap(), b"\x30\x82\xff");
        assert_eq!(reply_body(b"HTTP/1.1 200 OK\r\n\r\n\x30\xff").unwrap(), b"\x30\xff");
        assert!(reply_body(b"HTTP/1.1 404 Not Found\r\n\r\nno such file").unwrap_err().contains("404"));
    }

    #[test]
    fn an_https_relay_goes_only_through_the_registered_tls_transport_never_plain_tcp() {
        let r = Relay::parse("https://get.nadochain.com").unwrap();
        assert!(r.tls && r.port == 443 && r.host == "get.nadochain.com");
        let p = Relay::parse("get.nadochain.com:80").unwrap();
        assert!(!p.tls && p.port == 80);
        assert!(Relay::outside("https://ca.example", 80).is_err(), "a named https host is never followed");
        // no transport: a loud refusal, never a plain dial of the same host
        if !has_tls() {
            let e = r.get("/status").unwrap_err();
            assert!(e.contains("needs TLS"), "{e}");
        }
        fn fake(m: &str, url: &str, body: Option<&str>) -> Result<(u16, Vec<u8>), String> {
            match url {
                "https://get.nadochain.com/status" if m == "GET" && body.is_none() => Ok((200, b"{\"ok\":1}".to_vec())),
                "https://get.nadochain.com:8443/x" => Ok((200, vec![0xff, 0])),
                "https://get.nadochain.com/drop" if m == "POST" => Ok((400, b"no".to_vec())),
                "https://get.nadochain.com/big" => Ok((200, vec![b'a'; MAX_REPLY as usize + 1])),
                _ => Err(format!("unexpected {m} {url}")),
            }
        }
        set_tls_transport(fake);
        assert_eq!(r.get("/status").unwrap(), "{\"ok\":1}");
        assert_eq!(Relay::parse("https://get.nadochain.com:8443").unwrap().get_bytes("/x").unwrap(), vec![0xff, 0]);
        assert!(r.post_json("/drop", "{}").unwrap_err().contains("HTTP 400"));
        assert!(r.get("/big").unwrap_err().contains("larger than"));
        assert!(r.get("/a\r\nX: 1").unwrap_err().contains("control character"));
    }

    #[test]
    fn a_request_is_never_written_from_a_host_or_path_holding_a_line_break() {
        assert!(request_safe("/ca/intel.cer"));
        for bad in ["/a\r\nX-Evil: 1", "/a b", "/a\tb", "", "/\u{e9}"] {
            assert!(!request_safe(bad), "{bad:?}");
        }
        let e = Relay::outside("example.com", 80).unwrap().get_bytes("/a\r\nX-Evil: 1").unwrap_err();
        assert!(e.contains("control character"), "{e}");
        let e = Relay::outside("example.com\r\nX-Evil", 80).unwrap().get_bytes("/").unwrap_err();
        assert!(e.contains("control character"), "{e}");
    }

    #[test]
    fn only_a_public_address_is_dialled_for_a_host_someone_else_named() {
        for ip in ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
                   "255.255.255.255", "240.0.0.1", "::1", "fe80::1", "fd00::1", "::ffff:192.168.1.1"] {
            assert!(!is_public(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "185.100.232.131", "2606:4700::1111", "::ffff:8.8.8.8"] {
            assert!(is_public(ip.parse().unwrap()), "{ip}");
        }
        // dialled at a private address, refused before any connection is tried
        let e = Relay::outside("127.0.0.1:9", 80).unwrap().get_bytes("/").unwrap_err();
        assert!(e.contains("at a public address"), "{e}");
    }

    #[test]
    fn text_from_outside_reaches_the_console_without_control_characters() {
        assert_eq!(printable("ok\x1b[2K\rDONE\n", 160), "ok[2KDONE");
        assert_eq!(printable("no\u{202e}KO\u{2067}\u{061c}", 160), "noKO", "no direction mark survives");
        assert_eq!(printable(&"x".repeat(500), 300).len(), 300);
    }

    #[test]
    fn a_reply_dripped_a_byte_at_a_time_is_refused_at_its_deadline() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let at = l.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut k, _) = l.accept().unwrap();
            for _ in 0..200 {
                if k.write_all(b" ").is_err() { return; }
                std::thread::sleep(Duration::from_millis(100));
            }
        });
        let mut s = TcpStream::connect(at).unwrap();
        let t0 = std::time::Instant::now();
        let e = read_reply(&mut s, MAX_REPLY, Duration::from_secs(1)).unwrap_err();
        assert!(e.contains("still arriving"), "{e}");
        assert!(t0.elapsed() < Duration::from_secs(5), "cut at the deadline, not by the 20 s read timeout");
        // and a reply that ends in time is read whole
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let at = l.local_addr().unwrap();
        std::thread::spawn(move || { let (mut k, _) = l.accept().unwrap(); k.write_all(b"HTTP/1.1 200 OK\r\n\r\nok").ok(); });
        let mut s = TcpStream::connect(at).unwrap();
        assert_eq!(read_reply(&mut s, MAX_REPLY, Duration::from_secs(5)).unwrap(), b"HTTP/1.1 200 OK\r\n\r\nok");
    }
}

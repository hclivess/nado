package com.nadochain.lease;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** The chain through more than one door — the desktop renewer's rule (apps/nado-renew/src/lib.rs "the chain, through more
 *  than one door"), kept free of Android classes so build.sh tests it on the build host.
 *
 *  ONE ADDRESS WAS ONE POINT OF FAILURE (the operator, 2026-12-16): up to 1.1.2 every read and every renewal went to
 *  get.nadochain.com alone, so that name out of reach stopped every phone together while the leases ran out. Each look now
 *  reads /status from the first TWO seeds that answer on one chain and reads the rest of the look from the one further
 *  along; a relay that goes quiet hands the call to the next; a renewal is posted to both; and the nodes /relays lists are
 *  remembered and asked ONLY WHEN NO SEED ANSWERS, so a node nobody vetted can stand in but never outvote the fleet.
 *  The plain-HTTP seeds carry nothing secret: the reads are public and the renewal is signed by a renew-only key
 *  (res/xml/network_security_config.xml keeps nadochain.com itself HTTPS-only). */
public final class Relays {
    public static final String[] SEEDS = {
        "https://get.nadochain.com",
        "http://185.184.192.210:9173",
        "http://89.143.197.26:9173",
        "http://89.143.197.28:9173",
        "http://185.100.232.131:9173",
        "http://38.242.201.206:9173",   // the node behind get.nadochain.com: last, so the second opinion is another node
    };
    static final int FOUND_MAX = 16;
    static final long FOUND_TTL_MS = 6L * 3600 * 1000;
    /** The seeds asked (the host test points them at loopback stand-ins). */
    public static String[] seeds = SEEDS;
    /** Where the remembered nodes live: the app's own files (Chain sets it); null = none remembered. */
    public static File file;
    /** This look's relay and its second opinion (pick sets them; public so the host test can start a look on TLS). */
    public static String at, also;

    /** AN HTTPS RELAY IS TRUSTED ONLY WHEN IT IS ONE OF THE SEEDS (2026-12-18 app review): /relays lists every node that
     *  advertises a relay_url, so anyone can be learned, and a learned https:// stranger counted as TLS: with the seeds out
     *  of reach it skipped the ceiling, set the anchor and handed out the fallback list. TLS proves who answered; only the
     *  seed list says that party is ours. INVARIANT: every TLS decision here (best, pick, learn, get) asks trusted(), and
     *  the desktop renewer's trusted() is the twin. */
    public static boolean trusted(String u) { return u != null && u.startsWith("https://") && Arrays.asList(seeds).contains(u); }
    /** A CHAIN ID IS A NAME (2026-12-18 app review; the desktop renewer's chain_id_ok is the twin): a status whose chain_id
     *  is not lowercase letters, digits and hyphens is read like a relay that did not answer. */
    public static boolean chainOk(String c) { return c != null && c.matches("[a-z0-9-]{1,40}"); }
    static boolean usable(String u) {
        return u != null && (u.startsWith("https://") || u.startsWith("http://")) && u.length() < 200 && !u.matches("(?s).*\\s.*");
    }
    /** A LEARNED RELAY IS A PUBLIC HOST (2026-12-19 review): any node may advertise a relay_url, and one naming
     *  192.168.x.x, 127.0.0.1 or a name resolving there would have this app send requests into its owner's own network
     *  once the seeds were out of reach. Every address the host resolves to must be public; "a@b" is refused.
     *  INVARIANT: learn() keeps nothing that fails this (nado-renew's public_relay is the twin). Blocking (DNS). */
    public static boolean publicHost(String u) {
        try {
            java.net.URI x = new java.net.URI(u);
            if (x.getHost() == null || x.getRawUserInfo() != null) return false;
            // NO NAME OVER PLAIN HTTP (2026-12-19 review, rebinding): a name judged public here is resolved AGAIN when the
            // request connects, and a TTL-0 name can answer public now and 192.168.x.x a moment later. A plain-http relay
            // must therefore be an address literal (no lookup at all); an https name stays, because TLS checks the
            // certificate against that name, so a rebound internal address cannot finish the handshake and is sent no
            // request. Every relay /relays lists today is an http IP literal. INVARIANT: learn() and found() both pass here.
            if ("http".equalsIgnoreCase(x.getScheme()) && !literal(x.getHost())) return false;
            java.net.InetAddress[] as = java.net.InetAddress.getAllByName(x.getHost());
            if (as.length == 0) return false;
            for (java.net.InetAddress a : as) if (!publicIp(a) && !(testLoopback && a.isLoopbackAddress())) return false;
            return true;
        } catch (Exception e) { return false; }
    }
    /** An IPv4 dotted quad or a bracketed IPv6 literal: getAllByName returns it without a DNS lookup. */
    public static boolean literal(String h) {
        return h != null && (h.matches("\\d{1,3}(\\.\\d{1,3}){3}") || (h.startsWith("[") && h.endsWith("]") && h.matches("\\[[0-9A-Fa-f:.]+\\]")));
    }
    /** Set ONLY by test/LeaseTest, whose mock fleet listens on 127.0.0.1; the app never sets it
     *  (tests/test_a_relays_words_... pins that no app source assigns it). */
    public static boolean testLoopback;
    static boolean publicIp(java.net.InetAddress a) {
        if (a.isAnyLocalAddress() || a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress()) return false;
        byte[] b = a.getAddress();
        if (b.length == 4) {
            int o0 = b[0] & 255, o1 = b[1] & 255, o2 = b[2] & 255;
            return !(o0 == 0 || o0 >= 240 || (o0 == 100 && (o1 & 0xc0) == 64) || (o0 == 192 && o1 == 0 && (o2 == 0 || o2 == 2))
                     || (o0 == 198 && (o1 & 0xfe) == 18) || (o0 == 198 && o1 == 51 && o2 == 100) || (o0 == 203 && o1 == 0 && o2 == 113)
                     || (o0 == 169 && o1 == 254));
        }
        return (b[0] & 0xfe) != 0xfc && !((b[0] & 255) == 0x20 && (b[1] & 255) == 0x01 && (b[2] & 255) == 0x0d && (b[3] & 255) == 0xb8);
    }
    public static List<String> found() {
        List<String> out = new ArrayList<>();
        if (file == null || !file.isFile()) return out;
        try {
            for (String l : new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8).split("\n")) {
                String u = l.trim().replaceAll("/+$", "");
                // RE-CHECKED AT USE (2026-12-19 review): learn() judged the name once; a name that resolves to a private
                // address now (DNS rebinding) is dropped here, just before the request resolves it again.
                // INVARIANT: found() keeps nothing publicHost refuses (nado-renew's resolve_public is the twin).
                if (usable(u) && !Arrays.asList(seeds).contains(u) && out.size() < FOUND_MAX && publicHost(u)) out.add(u);
            }
        } catch (Exception e) { }
        return out;
    }
    static void learn(String from, JSONObject st) {
        if (file == null || (file.isFile() && System.currentTimeMillis() - file.lastModified() < FOUND_TTL_MS)) return;
        // learned over TLS only while an HTTPS seed exists: a plain answer could plant a stranger's node (2026-12-17 review)
        boolean tls = false; for (String s : seeds) tls |= s.startsWith("https://");
        if (tls && !trusted(from)) return;
        JSONObject r = getAt(from, "/relays");
        JSONArray rs = r == null ? null : r.optJSONArray("relays");
        if (rs == null) return;
        List<String> out = new ArrayList<>();
        for (int i = 0; i < rs.length(); i++) {
            JSONObject e = rs.optJSONObject(i);
            if (e == null || !e.optString("chain_id", "").equals(st.optString("chain_id", "\u0000"))) continue;
            String u = usable(e.optString("url", null)) ? e.optString("url") : e.optString("api", null);
            if (!usable(u)) continue;
            u = u.replaceAll("/+$", "");
            if (!publicHost(u)) continue;
            if (!Arrays.asList(seeds).contains(u) && !out.contains(u) && out.size() < FOUND_MAX) out.add(u);
        }
        try { Files.write(file.toPath(), String.join("\n", out).getBytes(StandardCharsets.UTF_8)); } catch (Exception e) { }
    }
    /** A WHOLE REQUEST HAS A DEADLINE, NOT EACH READ (2026-12-17 fourth review): the timeouts below bound one read, so a
     *  relay answering a byte every 19 s kept a reply (headers or body) going for days, while pick/get/post held this class's
     *  lock and Auto's, and the job, Renew now and Allow all waited behind it until the lease ran out. The watchdog
     *  disconnects the request at its deadline wherever it is blocked, and body() refuses a reply still arriving after it.
     *  INVARIANT: every request this app makes goes through getAt/postAt (the desktop renewer's ureq timeout is the twin). */
    public static long GET_DEADLINE_MS = 30000, POST_DEADLINE_MS = 75000;
    private static final java.util.Timer WATCHDOG = new java.util.Timer("relay-deadline", true);
    private static java.util.TimerTask cutAt(final HttpURLConnection h, long ms) {
        java.util.TimerTask t = new java.util.TimerTask() { public void run() { h.disconnect(); } };
        WATCHDOG.schedule(t, ms);
        return t;
    }
    static JSONObject getAt(String base, String path) {
        java.util.TimerTask cut = null;
        try {
            long until = System.currentTimeMillis() + GET_DEADLINE_MS;
            HttpURLConnection h = (HttpURLConnection) new URL(base + path).openConnection();
            h.setInstanceFollowRedirects(false);   // a relay's 30x never hands the read on (2026-12-17 third review; lib.rs agent too)
            h.setConnectTimeout(8000); h.setReadTimeout(20000);
            cut = cutAt(h, GET_DEADLINE_MS);
            if (h.getResponseCode() != 200) return null;
            try (InputStream in = h.getInputStream()) { return new JSONObject(body(in, until)); }
        } catch (Exception e) { return null; }
        finally { if (cut != null) cut.cancel(); }
    }
    /** The node's reply, read on a refusal too (a 4xx carries the reason); null when out of reach. */
    static JSONObject postAt(String base, String path, byte[] tx) {
        java.util.TimerTask cut = null;
        try {
            long until = System.currentTimeMillis() + POST_DEADLINE_MS;
            HttpURLConnection h = (HttpURLConnection) new URL(base + path).openConnection();
            h.setInstanceFollowRedirects(false);   // a relay's 30x never hands the read on (2026-12-17 third review; lib.rs agent too)
            h.setConnectTimeout(8000); h.setReadTimeout(60000);
            cut = cutAt(h, POST_DEADLINE_MS);      // the deadline covers the whole post (getAt's comment)
            h.setDoOutput(true); h.setRequestMethod("POST"); h.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = h.getOutputStream()) { o.write(tx); }
            InputStream in = h.getResponseCode() < 400 ? h.getInputStream() : h.getErrorStream();
            if (in == null) return null;
            try (InputStream i = in) { return new JSONObject(body(i, until)); }
        } catch (Exception e) { return null; }
        finally { if (cut != null) cut.cancel(); }
    }
    /** A reply is read up to REPLY_MAX and no further (the 2026-12-17 review): a plain seed is asked on every look, so
     *  anyone on that path could stream a reply until the app ran out of memory, and a renewer that is not running renews
     *  nothing. INVARIANT: every reply this app parses is read here (the desktop renewer's json_of is the twin). */
    public static final int REPLY_MAX = 1 << 20;
    static String body(InputStream in, long until) throws java.io.IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) > 0) {
            b.write(buf, 0, n);
            if (b.size() > REPLY_MAX) throw new java.io.IOException("the node's reply was too large");
            if (System.currentTimeMillis() > until) throw new java.io.IOException("the node's reply was too slow");
        }
        return b.toString("UTF-8");
    }
    /** Which of two answers a look reads by: an HTTPS relay over a plain-HTTP one, then the further along, then the
     *  earlier. A PLAIN ANSWER NEVER OUTRANKS AN HTTPS ONE (2026-12-17 review): anyone on the path to a plain seed could
     *  claim a higher tip and take every read of the look (the lease it reports, a renewal it says landed). A renewal is
     *  signed, so a liar cannot forge one, only talk the phone out of sending it. INVARIANT: TLS is the first key here
     *  (and in the desktop renewer's best_of); never compare a height ahead of it. */
    public static int best(List<String> urls, List<JSONObject> sts) {
        int b = 0;
        for (int i = 1; i < urls.size(); i++) {
            boolean ti = trusted(urls.get(i)), tb = trusted(urls.get(b));
            if (ti != tb ? ti : sts.get(i).optLong("latest_block_height") > sts.get(b).optLong("latest_block_height")) b = i;
        }
        return b;
    }
    /** The status one look reads by: the first two seeds that answer on one chain and of them the HTTPS one, else the
     *  further along (best); the remembered nodes only when no seed answers. null when nothing answers. */
    public static synchronized JSONObject pick() {
        List<String> urls = new ArrayList<>();
        List<JSONObject> sts = new ArrayList<>();
        for (List<String> group : Arrays.asList(Arrays.asList(seeds), found())) {
            for (String r : group) {
                JSONObject st = getAt(r, "/status");
                if (st == null || !st.has("latest_block_height") || !chainOk(st.optString("chain_id", null))) continue;
                if (!sts.isEmpty() && !sts.get(0).optString("chain_id").equals(st.optString("chain_id"))) continue;
                urls.add(r); sts.add(st);
                if (sts.size() == 2) break;
            }
            if (!sts.isEmpty()) break;
        }
        if (sts.isEmpty()) return null;
        int best = best(urls, sts);
        at = urls.get(best);
        also = sts.size() == 2 ? urls.get(1 - best) : null;
        tls = trusted(at);
        alsoTip = also == null ? null : sts.get(1 - best).optLong("latest_block_height", Long.MIN_VALUE / 2);
        if (tls) anchor(sts.get(best).optLong("latest_block_height", -1));
        learn(at, sts.get(best));
        return sts.get(best);
    }
    /** Whether this look's status came over HTTPS, and its second relay's tip (public so the host test can set a look). */
    public static boolean tls; public static Long alsoTip;
    /** A TIP IS SIGNED AGAINST ONLY WHEN TLS OR A SECOND RELAY VOUCHES FOR IT (2026-12-17 second review): a renewal lands
     *  exactly at its max_block (tip + MARGIN), and a chip's or a Ledger's renewal carries no statement, so a lone plain
     *  relay claiming a far-ahead tip collected renewals for blocks of its choosing, to land after the device is gone. The
     *  tip counts when the look's status came over HTTPS, or when the look's second relay stands within MARGIN of it.
     *  INVARIANT: here and in the desktop renewer's tip_agreed; Auto.tick signs nothing when this is false. */
    public static synchronized boolean tipAgreed(long tip) {
        return tls || alsoTip != null && Math.abs(alsoTip - tip) <= Renew.MARGIN && tip <= ceiling();
    }
    /** THE PLAIN RELAYS ARE HELD TO THE LAST TIP SEEN OVER HTTPS (2026-12-17 third review): with TLS to the one HTTPS seed
     *  blocked, everyone on the path answers as EVERY plain seed at once, so two of them agreeing proved nothing, and a
     *  far-ahead tip was signed against again. Without TLS a tip now counts only up to the last height read over HTTPS
     *  plus the blocks the chain can have made since at its fastest (FAST_BLOCK_MS, under the ~6.8 s it keeps), and only
     *  for ANCHOR_MAX_MS after that read; no HTTPS read yet, or one too old, and nothing is signed until one comes. The
     *  time is the phone's MONOTONIC clock (Chain sets elapsedRealtime), which nobody on the network can move.
     *  INVARIANT: here and in the desktop renewer's ceiling(); never widen it to a wall clock or a relay's word. */
    public static final long FAST_BLOCK_MS = 5000, ANCHOR_MAX_MS = 6L * 3600 * 1000;
    public static java.util.function.LongSupplier clock = () -> System.nanoTime() / 1000000;
    /** Where the anchor lives between runs (Chain sets it next to the remembered relays); null = this process only. */
    public static File anchorFile;
    public static long anchorTip = -1, anchorMs;
    public static synchronized void anchor(long tip) {
        if (tip < 0) return;
        anchorTip = tip; anchorMs = clock.getAsLong();
        if (anchorFile != null) try { Files.write(anchorFile.toPath(), (tip + " " + anchorMs).getBytes(StandardCharsets.UTF_8)); } catch (Exception e) { }
    }
    static synchronized long ceiling() {
        if (anchorTip < 0 && anchorFile != null && anchorFile.isFile()) try {
            String[] w = new String(Files.readAllBytes(anchorFile.toPath()), StandardCharsets.UTF_8).trim().split(" ");
            anchorTip = Long.parseLong(w[0]); anchorMs = Long.parseLong(w[1]);
        } catch (Exception e) { anchorTip = -1; }
        long age = clock.getAsLong() - anchorMs;
        // a clock BEFORE the anchor is a reboot (elapsedRealtime restarts): the anchor's age is unknown, so it is not used
        if (anchorTip < 0 || age < 0 || age > ANCHOR_MAX_MS) return Long.MIN_VALUE;
        return anchorTip + age / FAST_BLOCK_MS + Renew.MARGIN;
    }
    /** A read from this look's relay, or, when it has gone quiet, from the next one that answers (which carries on).
     *  A LOOK THAT BEGAN OVER HTTPS STAYS ON HTTPS (2026-12-17 second review): one dropped TLS read used to hand the rest
     *  of the look (the account, the lease, the anchor) to the first plain seed that answered, which undid best()'s rule
     *  through the side door. INVARIANT: here and in the desktop renewer's get(), the fallback never leaves TLS once on it. */
    public static synchronized JSONObject get(String path) {
        if (at != null) { JSONObject v = getAt(at, path); if (v != null) return v; }
        boolean tls = trusted(at);
        List<String> all = new ArrayList<>(Arrays.asList(seeds)); all.addAll(found());
        for (String r : all) {
            if (r.equals(at) || tls && !trusted(r)) continue;
            JSONObject v = getAt(r, path);
            if (v != null) { at = r; return v; }
        }
        return null;
    }
    /** An account, or {} for an address the chain has not seen yet; null only when no relay answers. A NEW ADDRESS IS NOT A
     *  NETWORK FAULT (a tester's second PC, 2026-12-18): the node answers an unknown address with 404 {"address": "Not
     *  found"}, getAt read every non-200 as out of reach, and a newcomer was told the network was unreachable — with no way
     *  to start, since "start" is offered only to an address the app could read. INVARIANT: the desktop renewer's
     *  account() is the twin; LeaseTest and nado-renew's cargo test run a relay that does not know the address. */
    public static synchronized JSONObject account(String addr) {
        String path = "/get_account?address=" + addr;
        JSONObject v = get(path);
        if (v != null || at == null) return v;
        return unknownAt(at, path) ? new JSONObject() : null;
    }
    /** True when `base` answers 404 with the node's own "Not found" for this address — and nothing else (a 404 from a
     *  proxy, or any other body, stays out of reach). Read under getAt's deadline and size bound. */
    static boolean unknownAt(String base, String path) {
        java.util.TimerTask cut = null;
        try {
            long until = System.currentTimeMillis() + GET_DEADLINE_MS;
            HttpURLConnection h = (HttpURLConnection) new URL(base + path).openConnection();
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(8000); h.setReadTimeout(20000);
            cut = cutAt(h, GET_DEADLINE_MS);
            if (h.getResponseCode() != 404) return false;
            InputStream in = h.getErrorStream();
            if (in == null) return false;
            try (InputStream i = in) { return "Not found".equals(new JSONObject(body(i, until)).optString("address")); }
        } catch (Exception e) { return false; }
        finally { if (cut != null) cut.cancel(); }
    }
    /** A transaction, posted to both relays this look found: the first that takes it answers for both. */
    // A PLAIN ANSWER NEVER OUTVOTES A TRUSTED ONE (2026-12-19 review): the first result:true won, so with a seed over TLS
    // refusing and a plain-HTTP second relay, anyone on the path could answer "taken" and the owner was told a refused
    // renewal was sent. When a trusted relay answered at all, only trusted answers count. INVARIANT: here and nado-renew's post.
    public static synchronized JSONObject post(String path, byte[] tx) {
        String[] doors = {at, also};
        JSONObject[] got = new JSONObject[2];
        for (int i = 0; i < 2; i++) if (doors[i] != null) got[i] = postAt(doors[i], path, tx);
        return answer(doors, got);
    }
    /** The answer a post reports: a null answer is a relay that did not answer at all (postAt parses a refusal's body). */
    public static JSONObject answer(String[] doors, JSONObject[] got) {
        JSONObject first = null, took = null, tFirst = null, tTook = null;
        for (int i = 0; i < doors.length; i++) {
            if (doors[i] == null) continue;
            JSONObject v = got[i];
            boolean ok = v != null && v.optBoolean("result", false);
            if (ok && took == null) took = v;
            if (first == null) first = v;
            if (trusted(doors[i]) && v != null) { if (ok && tTook == null) tTook = v; if (tFirst == null) tFirst = v; }
        }
        if (tFirst != null) return tTook != null ? tTook : tFirst;
        return took != null ? took : first;
    }
    private Relays() {}
}

import com.nadochain.lease.Lease;
import com.nadochain.lease.Plan;
import com.nadochain.lease.LeaseJob;
import com.nadochain.lease.Auto;
import org.json.JSONObject;

/** Runs on the build host (build.sh): the app's lease arithmetic is the wallet's. */
public class LeaseTest {
    static int fails = 0;
    static void ok(boolean c, String what) { System.out.println((c ? "PASS  " : "FAIL  ") + what); if (!c) fails++; }
    static com.nadochain.lease.Auto.View view(long secs, int kind, int fails) {
        com.nadochain.lease.Auto.View v = new com.nadochain.lease.Auto.View();
        v.secs = secs; v.kind = kind; v.fails = fails;
        return v;
    }
    /** A stand-in relay on loopback at `height` on chain "t": records every request; `down[0]` shuts it. */
    static final java.util.List<com.sun.net.httpserver.HttpServer> servers = new java.util.ArrayList<>();
    static String relay(long height, String lists, java.util.List<String> hits, boolean[] down) throws Exception {
        com.sun.net.httpserver.HttpServer h = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        h.createContext("/", x -> {
            if (down[0]) { x.close(); return; }
            String p = x.getRequestURI().getPath(), q = String.valueOf(x.getRequestURI().getRawQuery());
            hits.add(x.getRequestMethod() + " " + p);
            if (p.equals("/get_account") && (q.equals("address=new") || q.equals("address=gone"))) {   // the node's 404s
                byte[] o = (q.equals("address=new") ? "{\"address\":\"Not found\"}" : "{\"error\":\"x\"}").getBytes("UTF-8");
                x.sendResponseHeaders(404, o.length); x.getResponseBody().write(o); x.close(); return;
            }
            String b = p.equals("/status") ? "{\"latest_block_height\":" + height + ",\"chain_id\":\"t\"}"
                     : p.equals("/relays") ? "{\"relays\":" + lists + "}"
                     : p.equals("/submit_transaction") ? "{\"result\":true}" : "{\"from\":" + height + "}";
            byte[] o = b.getBytes("UTF-8");
            x.sendResponseHeaders(200, o.length); x.getResponseBody().write(o); x.close();
        });
        h.start(); servers.add(h);
        return "http://127.0.0.1:" + h.getAddress().getPort();
    }
    public static void main(String[] a) throws Exception {
        JSONObject ms = new JSONObject("{\"registered_present\":true,\"epoch\":400,\"block_time\":6}");
        ok(Auto.old("this NADO app is older than the chain's phone rule — update it from get.nadochain.com")
           && !Auto.old("sender already recerted this epoch") && !Auto.old(null), "the chain's request for a newer app is recognised, and only that");
        ok(Lease.secondsLeft(new JSONObject("{\"reg_epoch\":100,\"devbind\":{\"lease_epochs\":360}}"), ms) == 21600,
           "time left is the wallet's: 60 epochs x 60 slots x 6 s");
        ok(Lease.wholeSecs(new JSONObject("{\"devbind\":{\"lease_epochs\":100}}"), ms) == 36000 && Lease.wholeSecs(new JSONObject(), ms) == 129600
           && Lease.wholeSecs(null, ms) == 0, "the ring is measured against the whole lease, and an unread account has none");
        ok(Lease.secondsLeft(new JSONObject("{\"reg_epoch\":400}"), ms) == 360L * 360, "no device class -> the 360-epoch default");
        ok(Lease.secondsLeft(new JSONObject("{\"reg_epoch\":10}"), new JSONObject("{\"registered_present\":false,\"epoch\":10}")) == Lease.PAUSED,
           "not present -> paused");
        ok(Lease.secondsLeft(new JSONObject("{\"reg_epoch\":1,\"devbind\":{\"lease_epochs\":5}}"), ms) == 0, "past the end -> 0");
        ok(Lease.secondsLeft(null, ms) == Lease.UNKNOWN, "unreachable -> unknown, never a false 'paused'");
        ok(Lease.valid("3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f") && !Lease.valid("ndo" + "a".repeat(45))
           && !Lease.valid("hello") && !Lease.valid("ndo" + "a".repeat(44)), "addresses: 50 hex only, never the retired ndo form");

        // #248: the renewal rhythm, over the node's fidelity rule (FIDELITY_MIN_GAP_EPOCHS 192, gap // 192 per step)
        ok(Plan.gap(Plan.EARLY, 360) == 192 && Plan.gap(Plan.STANDARD, 360) == 288 && Plan.gap(Plan.LATE, 360) == 324,
           "a phone's 360-epoch lease: early at 192 (the first that earns fidelity), standard at 80 %, late at 90 %");
        ok(Plan.gap(Plan.EARLY, 1680) == 768 && Plan.gap(Plan.STANDARD, 1680) == 1344 && Plan.gap(Plan.LATE, 1680) == 1512,
           "a chip's 1680-epoch lease: early at the last multiple of 192 inside its first half, each one earning fidelity");
        boolean inside = true, earns = true;
        for (long L = 2; L <= 5000; L++) for (int f = 0; f < 3; f++) {
            long g = Plan.gap(f, L);
            inside &= g >= 1 && g < L;
            if (L > Plan.MIN_GAP) earns &= g >= Plan.MIN_GAP;
        }
        ok(inside, "every rhythm renews inside the lease, for any lease length");
        ok(earns, "every rhythm earns fidelity whenever the lease is long enough to allow it");
        JSONObject acc = new JSONObject("{\"reg_epoch\":100,\"devbind\":{\"lease_epochs\":360}}");
        JSONObject at291 = new JSONObject("{\"registered_present\":true,\"epoch\":291,\"block_time\":6}");
        JSONObject at292 = new JSONObject("{\"registered_present\":true,\"epoch\":292,\"block_time\":6}");
        ok(!Plan.due(Plan.EARLY, acc, at291) && Plan.due(Plan.EARLY, acc, at292) && !Plan.due(Plan.STANDARD, acc, at292),
           "early is due at 192 epochs after the last renewal; standard is not yet");
        ok(Plan.everySecs(Plan.EARLY, acc, at291) == 192L * 60 * 6 && Plan.nextSecs(Plan.EARLY, acc, at291) == 360
           && Plan.nextSecs(Plan.EARLY, acc, at292) == 0, "the intervals and countdown are the chain's: epochs x 60 slots x block time");
        JSONObject at200 = new JSONObject("{\"registered_present\":true,\"epoch\":200,\"block_time\":6}");
        ok(!Plan.earns(acc, at200) && Plan.earnsInSecs(acc, at200) == 92L * 360 && Plan.earns(acc, at292),
           "a renewal 100 epochs after the last renews without fidelity, and the screen says when it counts again");
        ok(Plan.due(Plan.LATE, acc, new JSONObject("{\"registered_present\":false,\"epoch\":120}")), "a lapsed lease is due under every rhythm");
        ok(Plan.renewedThisEpoch(acc, new JSONObject("{\"epoch\":100}")) && !Plan.renewedThisEpoch(acc, at200),
           "the node takes one renewal per epoch, and the button knows");
        // A PHONE SIGNS UP WITH THE NADO APP: the Allow's link carries a renewing statement for a newcomer and when due
        JSONObject fresh = new JSONObject("{\"address\":\"Not found\"}");
        ok(Plan.offerRenews(Plan.EARLY, fresh, at200) && Auto.fresh(fresh) && !Auto.fresh(acc),
           "a never-registered address's Allow is its join");
        ok(Plan.offerRenews(Plan.EARLY, acc, at292) && !Plan.offerRenews(Plan.EARLY, acc, at291)
           && Plan.offerRenews(Plan.LATE, acc, new JSONObject("{\"registered_present\":false,\"epoch\":120}")),
           "a due or lapsed lease renews through the Allow; one not due yet leaves the Allow bare");
        ok(!Plan.offerRenews(Plan.EARLY, acc, new JSONObject("{\"registered_present\":false,\"epoch\":100}")),
           "never a second register in the epoch it renewed (the node refuses it, and the Allow would stop there)");
        ok(Plan.backoffMs(1) == 120_000 && Plan.backoffMs(2) == 300_000 && Plan.backoffMs(3) == 900_000
           && Plan.backoffMs(4) == 1_800_000 && Plan.backoffMs(5) == 3_600_000 && Plan.backoffMs(40) == 3_600_000,
           "a failed renewal tries again after 2, 5, 15, 30 minutes, then hourly");

        // #248: what raises the heads-up alert, and the count its badge carries (LeaseJob.conditions; android.jar's stubs
        // are on the classpath only so the class loads — conditions() touches nothing of Android's)
        ok(LeaseJob.conditions(view(com.nadochain.lease.Lease.PAUSED, Auto.AUTO, 0), true).equals(java.util.Arrays.asList("paused")),
           "a paused lease is one alert");
        ok(LeaseJob.conditions(view(3 * 3600, Auto.AUTO, 0), true).isEmpty() && LeaseJob.conditions(view(3600, Auto.AUTO, 0), true).equals(java.util.Arrays.asList("soon")),
           "renewing by itself, it says nothing at 3 h left and speaks at 1 h (renewals not landing)");
        ok(LeaseJob.conditions(view(11 * 3600, Auto.ALLOW, 0), false).equals(java.util.Arrays.asList("soon")), "not yet allowed: the 12 h reminder");
        ok(LeaseJob.conditions(view(20 * 3600, Auto.ALLOW, 0), true).equals(java.util.Arrays.asList("reallow"))
           && LeaseJob.conditions(view(20 * 3600, Auto.ALLOW, 0), false).isEmpty(), "a phone that WAS renewing and no longer may asks to be allowed once more; a new one does not nag");
        ok(LeaseJob.conditions(view(20 * 3600, Auto.AUTO, 2), true).isEmpty() && LeaseJob.conditions(view(3000, Auto.AUTO, 3), true).equals(java.util.Arrays.asList("soon", "failing")),
           "failing renewals alert from the third in a row, beside an ending lease: badge 2");

        // 2026-12-27: the alert said "time to renew" while the screen behind it said the renewal was on its way
        com.nadochain.lease.Auto.View fly = view(360, Auto.AUTO, 0), off = view(com.nadochain.lease.Lease.PAUSED, Auto.AUTO, 0);
        fly.inFlight = off.inFlight = true;
        ok(LeaseJob.conditions(fly, true).isEmpty() && LeaseJob.conditions(off, true).isEmpty(), "a renewal on its way raises no alert to renew");
        fly.inFlight = false;
        ok(LeaseJob.conditions(fly, true).equals(java.util.Arrays.asList("soon")), "...and one that missed its block does");

        // A PAUSE IS NOTICED (Wake): the phone that gave the app no turn for 21 h 40 min, and one that was only switched off
        long hr = 3600_000L;
        ok(com.nadochain.lease.Wake.gap(5 * hr, 5 * hr + 1300 * 60_000L) >= com.nadochain.lease.Wake.TELL, "21 h 40 min with no turn is told");
        ok(com.nadochain.lease.Wake.gap(5 * hr, 9 * hr) < com.nadochain.lease.Wake.PAUSE, "a night's 4 h batch is not");
        ok(com.nadochain.lease.Wake.gap(90 * hr, hr) == hr, "a phone switched off for days is not blamed: only the time since it started counts");
        ok(com.nadochain.lease.Wake.gap(-1, 90 * hr) == -1, "the first turn after an install or update has no gap before it");

        // MORE THAN ONE DOOR (Relays.java): the phone reaches the chain with get.nadochain.com out of reach
        { java.net.ServerSocket z = new java.net.ServerSocket(0); String shut = "http://127.0.0.1:" + z.getLocalPort(); z.close();
          java.util.List<String> ah = new java.util.concurrent.CopyOnWriteArrayList<>(), bh = new java.util.concurrent.CopyOnWriteArrayList<>(),
                                 ch = new java.util.concurrent.CopyOnWriteArrayList<>();
          boolean[] ad = {false}, bd = {false}, cd = {false};
          String c = relay(999, "[]", ch, cd);
          String lists = "[{\"api\":\"" + c + "\",\"chain_id\":\"t\"},{\"api\":\"http://10.255.255.1:9173\",\"chain_id\":\"other\"}]";
          String ra = relay(100, lists, ah, ad), rb = relay(105, lists, bh, bd);
          java.io.File f = java.io.File.createTempFile("relays", ""); f.delete();
          com.nadochain.lease.Relays.file = f;
          com.nadochain.lease.Relays.testLoopback = true;   // this mock fleet is on 127.0.0.1
          com.nadochain.lease.Relays.seeds = new String[] {shut, ra, rb};
          JSONObject st = com.nadochain.lease.Relays.pick();
          ok(st != null && st.optLong("latest_block_height") == 105, "home out of reach: the look reads by the seed further along");
          ok(com.nadochain.lease.Relays.get("/get_account?address=x").optLong("from") == 105, "...and reads the rest of the look from it");
          JSONObject r = com.nadochain.lease.Relays.post("/submit_transaction", "{}".getBytes("UTF-8"));
          ok(r != null && r.optBoolean("result") && ah.contains("POST /submit_transaction") && bh.contains("POST /submit_transaction"),
             "the renewal goes to both relays that answered");
          ok(com.nadochain.lease.Relays.found().equals(java.util.Arrays.asList(c)), "the nodes /relays lists on this chain are remembered");
          bd[0] = true;
          ok(com.nadochain.lease.Relays.get("/get_account?address=x").optLong("from") == 100, "a relay gone quiet mid-look hands the call on");
          ok(ch.isEmpty(), "a remembered node never outvotes a seed that answers");
          JSONObject nw = com.nadochain.lease.Relays.account("new");
          ok(nw != null && nw.length() == 0 && Auto.fresh(nw) && Lease.secondsLeft(nw, new JSONObject()) == Lease.PAUSED,
             "an address the chain has not seen yet is a fresh account, not an unreachable network");
          ok(com.nadochain.lease.Relays.account("gone") == null, "...while any other 404 is still out of reach");
          ad[0] = true;
          st = com.nadochain.lease.Relays.pick();
          ok(st != null && st.optLong("latest_block_height") == 999, "with no seed answering, a remembered node stands in");
          // A LOOK THAT BEGAN OVER HTTPS STAYS ON HTTPS: its TLS relay goes quiet and a plain seed answers — the read
          // fails rather than come from the plain one; a look on a plain relay still hands on as before
          ad[0] = false; java.util.List<String> aBefore = new java.util.ArrayList<>(ah);
          String tlsShut = "https://" + shut.substring("http://".length());
          com.nadochain.lease.Relays.seeds = new String[] {tlsShut, ra};
          com.nadochain.lease.Relays.at = tlsShut;
          ok(com.nadochain.lease.Relays.get("/get_account?address=x") == null && ah.equals(aBefore),
             "a look on HTTPS whose relay goes quiet never reads from a plain seed");
          com.nadochain.lease.Relays.at = shut; com.nadochain.lease.Relays.seeds = new String[] {shut, ra};
          ok(com.nadochain.lease.Relays.get("/get_account?address=x").optLong("from") == 100, "...while a plain look still hands on");
          f.delete(); com.nadochain.lease.Relays.seeds = com.nadochain.lease.Relays.SEEDS; com.nadochain.lease.Relays.file = null;
          for (com.sun.net.httpserver.HttpServer h : servers) h.stop(0); }   // or their threads keep the JVM up
        // A WHOLE REQUEST HAS A DEADLINE (Relays.getAt): a relay that drips its reply a byte at a time, in the body or
        // still in the headers, is cut off at the deadline instead of holding the look (and both locks) for days
        for (final boolean inHeaders : new boolean[] {false, true}) {
          final java.net.ServerSocket drip = new java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1"));
          Thread t = new Thread(() -> {
              try { while (true) { final java.net.Socket k = drip.accept(); new Thread(() -> {
                  try { java.io.OutputStream o = k.getOutputStream();
                        String head = "HTTP/1.1 200 OK\r\nContent-Length: 1000000\r\n\r\n{";
                        if (!inHeaders) { o.write(head.getBytes("UTF-8")); o.flush(); }
                        for (int i = 0; i < 1000; i++) { o.write(inHeaders && i < head.length() ? head.charAt(i) : ' '); o.flush(); Thread.sleep(150); }
                  } catch (Exception e) { } }).start(); } } catch (Exception e) { } });
          t.setDaemon(true); t.start();
          long was = com.nadochain.lease.Relays.GET_DEADLINE_MS;
          com.nadochain.lease.Relays.GET_DEADLINE_MS = 2000;
          com.nadochain.lease.Relays.seeds = new String[] {"http://127.0.0.1:" + drip.getLocalPort()};
          long t0 = System.currentTimeMillis();
          JSONObject st = com.nadochain.lease.Relays.pick();
          long took = System.currentTimeMillis() - t0;
          ok(st == null && took < 6000, "a relay dripping its reply " + (inHeaders ? "headers" : "body") + " is cut off at the deadline (" + took + " ms)");
          com.nadochain.lease.Relays.GET_DEADLINE_MS = was; com.nadochain.lease.Relays.seeds = com.nadochain.lease.Relays.SEEDS;
          drip.close();
        }
        { java.util.List<JSONObject> two = java.util.Arrays.asList(new JSONObject("{\"latest_block_height\":100}"), new JSONObject("{\"latest_block_height\":9999999}"));
          ok(com.nadochain.lease.Relays.best(java.util.Arrays.asList("https://get.nadochain.com", "http://1.2.3.4:9173"), two) == 0
             && com.nadochain.lease.Relays.best(java.util.Arrays.asList("http://1.2.3.4:9173", "https://get.nadochain.com"),
                java.util.Arrays.asList(two.get(1), two.get(0))) == 1,
             "a plain seed claiming a far higher tip never takes the look from HTTPS");
          ok(com.nadochain.lease.Relays.best(java.util.Arrays.asList("http://1.2.3.4:9173", "http://5.6.7.8:9173"), two) == 1,
             "between plain seeds, the further along"); }
        // A LEARNED HTTPS RELAY IS HELD LIKE A PLAIN ONE (2026-12-18 app review): /relays lists any node, so TLS to a
        // stranger proves nothing about it; only the HTTPS seed skips the ceiling, sets the anchor and feeds the list
        { com.nadochain.lease.Relays.seeds = com.nadochain.lease.Relays.SEEDS;
          java.util.List<JSONObject> two = java.util.Arrays.asList(new JSONObject("{\"latest_block_height\":100}"), new JSONObject("{\"latest_block_height\":9999999}"));
          ok(com.nadochain.lease.Relays.trusted("https://get.nadochain.com") && !com.nadochain.lease.Relays.trusted("https://stranger.example")
             && !com.nadochain.lease.Relays.trusted("http://185.184.192.210:9173"), "only an HTTPS seed is trusted");
          ok(com.nadochain.lease.Relays.best(java.util.Arrays.asList("https://get.nadochain.com", "https://stranger.example"), two) == 0,
             "a learned HTTPS relay claiming a far higher tip never takes the look from the HTTPS seed");
          ok(com.nadochain.lease.Relays.best(java.util.Arrays.asList("http://1.2.3.4:9173", "https://stranger.example"),
             java.util.Arrays.asList(two.get(1), two.get(0))) == 0, "and earns no rank over a plain relay for its TLS");
          ok(com.nadochain.lease.Relays.chainOk("betanet-10") && !com.nadochain.lease.Relays.chainOk("x</script>")
             && !com.nadochain.lease.Relays.chainOk("") && !com.nadochain.lease.Relays.chainOk(null), "a chain id is a name, not text"); }
        { com.nadochain.lease.Relays.tls = true; com.nadochain.lease.Relays.alsoTip = null;
          ok(com.nadochain.lease.Relays.tipAgreed(1000), "a tip read over HTTPS stands alone");
          com.nadochain.lease.Relays.tls = false;
          ok(!com.nadochain.lease.Relays.tipAgreed(1000), "one plain relay's word for the tip is not signed against");
          com.nadochain.lease.Relays.anchorTip = 1000; com.nadochain.lease.Relays.anchorMs = com.nadochain.lease.Relays.clock.getAsLong();
          com.nadochain.lease.Relays.alsoTip = 1000L - com.nadochain.lease.Renew.MARGIN;
          ok(com.nadochain.lease.Relays.tipAgreed(1000), "a second relay within the margin vouches for it");
          com.nadochain.lease.Relays.alsoTip = 100L;
          ok(!com.nadochain.lease.Relays.tipAgreed(1000), "a far-ahead tip beside a second relay that disagrees is not signed against");
          com.nadochain.lease.Relays.alsoTip = null; }
        // WITHOUT TLS A TIP IS HELD TO THE LAST ONE READ OVER HTTPS (one path can answer as every plain seed at once)
        { final long[] now = { 50_000_000L };
          com.nadochain.lease.Relays.clock = () -> now[0]; com.nadochain.lease.Relays.tls = false;
          java.io.File af = new java.io.File(System.getProperty("java.io.tmpdir"), "lease-anchor-" + System.nanoTime());
          com.nadochain.lease.Relays.anchorFile = af; com.nadochain.lease.Relays.anchorTip = -1;
          com.nadochain.lease.Relays.alsoTip = 1000L;
          ok(!com.nadochain.lease.Relays.tipAgreed(1000), "no HTTPS read yet: two plain relays agreeing are not enough");
          com.nadochain.lease.Relays.anchor(1000);
          now[0] += 600_000;   // ten minutes: at most 120 blocks, plus the margin
          com.nadochain.lease.Relays.alsoTip = 1100L;
          ok(com.nadochain.lease.Relays.tipAgreed(1100), "a tip the chain can have reached since the HTTPS read is signed against");
          com.nadochain.lease.Relays.alsoTip = 1151L;
          ok(!com.nadochain.lease.Relays.tipAgreed(1151), "...and not one block past it");
          com.nadochain.lease.Relays.alsoTip = 1_000_000L;
          ok(!com.nadochain.lease.Relays.tipAgreed(1_000_000), "two plain relays agreeing on a far-ahead tip are refused");
          com.nadochain.lease.Relays.anchorTip = -1;   // a new process: the anchor comes back from its file
          com.nadochain.lease.Relays.alsoTip = 1100L;
          ok(com.nadochain.lease.Relays.tipAgreed(1100), "the HTTPS reading survives the app being restarted");
          com.nadochain.lease.Relays.anchorTip = -1; now[0] = 1000;   // elapsedRealtime restarted: the phone rebooted
          ok(!com.nadochain.lease.Relays.tipAgreed(1100), "after a reboot the old reading's age is unknown, so it holds nothing up");
          com.nadochain.lease.Relays.anchor(1000); now[0] += 7L * 3600 * 1000; com.nadochain.lease.Relays.alsoTip = 1000L;
          ok(!com.nadochain.lease.Relays.tipAgreed(1000), "an HTTPS reading older than six hours holds nothing up");
          af.delete(); com.nadochain.lease.Relays.anchorFile = null; com.nadochain.lease.Relays.anchorTip = -1; com.nadochain.lease.Relays.alsoTip = null; }
        ok("refuseddeneweRx".equals(com.nadochain.lease.Auto.reason("refused\u202edeneweR\u2066x\u200f\n")),
           "a relay's reason keeps no direction mark (an RLO would reverse the words shown)");
        com.nadochain.lease.Relays.testLoopback = false;
        for (String u : new String[]{"http://192.168.1.1:9173", "http://127.0.0.1", "https://10.0.0.5", "http://[::1]:9173", "http://[fd00::1]",
                                     "http://169.254.1.1", "http://100.64.0.1", "http://a@8.8.8.8", "garbage"})
            ok(!com.nadochain.lease.Relays.publicHost(u), "a relay learned from the fleet is never in the owner's own network: " + u);
        ok(com.nadochain.lease.Relays.publicHost("http://8.8.8.8:9173") && com.nadochain.lease.Relays.publicHost("http://[2606:4700:4700::1111]:9173"),
           "a public relay is still learned");
        // NO NAME OVER PLAIN HTTP (rebinding): a name is resolved again at connect, so plain http takes literals only; an
        // https name stays (TLS binds the request to that name). dns.google resolves public, and is still refused over http.
        ok(!com.nadochain.lease.Relays.publicHost("http://dns.google:9173"), "a plain-http relay given by name is never learned");
        ok(com.nadochain.lease.Relays.literal("8.8.8.8") && com.nadochain.lease.Relays.literal("[2606:4700::1]")
           && !com.nadochain.lease.Relays.literal("dns.google") && !com.nadochain.lease.Relays.literal("8.8.8.8.nip.io"),
           "only an address literal counts as needing no lookup");
        { // DNS REBINDING (2026-12-19 review): a remembered relay is judged again when it is read, not only when it was learned
          java.io.File rf = java.io.File.createTempFile("relays", ".txt");
          java.nio.file.Files.write(rf.toPath(), "http://192.168.1.1:9173\nhttp://127.0.0.1:9173\nhttp://8.8.8.8:9173".getBytes("UTF-8"));
          com.nadochain.lease.Relays.file = rf;
          ok(com.nadochain.lease.Relays.found().equals(java.util.Arrays.asList("http://8.8.8.8:9173")),
             "a remembered relay whose name now resolves into the owner's network is dropped before any request");
          com.nadochain.lease.Relays.file = null; rf.delete(); }
        { // A PLAIN YES NEVER OUTVOTES A TRUSTED NO (2026-12-19 review)
          String tls = com.nadochain.lease.Relays.SEEDS[0], plain = "http://8.8.8.8:9173";
          org.json.JSONObject no = new org.json.JSONObject().put("error", "lease too early"), yes = new org.json.JSONObject().put("result", true);
          ok(tls.startsWith("https://") && com.nadochain.lease.Relays.answer(new String[]{tls, plain}, new org.json.JSONObject[]{no, yes}) == no,
             "the trusted relay's refusal is what the owner is told, whatever a plain relay says");
          ok(com.nadochain.lease.Relays.answer(new String[]{tls, plain}, new org.json.JSONObject[]{null, yes}) == yes,
             "with the trusted relay unreachable, the plain answer is all there is");
          ok(com.nadochain.lease.Relays.answer(new String[]{plain, "http://1.1.1.1"}, new org.json.JSONObject[]{no, yes}) == yes,
             "between plain relays, any yes"); }
        { // RENEWAL HISTORY (operator 2026-12-19): newest first, capped, the node's reason held to one clean line
          org.json.JSONArray h = com.nadochain.lease.History.read(null);
          for (int i = 0; i < 60; i++) h = com.nadochain.lease.History.push(h, com.nadochain.lease.History.entry(i, "refused", i, "busy " + i, false, 0, 0));
          ok(h.length() == 50 && h.getJSONObject(0).getInt("n") == 59 && h.getJSONObject(49).getInt("n") == 10,
             "the history keeps the newest 50 tries, newest first");
          org.json.JSONObject e = com.nadochain.lease.History.entry(5, "refused", 2, "a\u202eb\n" + new String(new char[400]).replace('\0', 'x'), true, 99, 0);
          ok(e.getString("r").length() <= 160 && !e.getString("r").contains("\u202e") && e.getBoolean("m") && e.getLong("next") == 99,
             "a stored reason is one short line with no direction mark; manual and the next try are kept");
          ok(com.nadochain.lease.History.read("not json").length() == 0, "a damaged history reads as empty, never a crash");
        }
        { // A FAILURE REPORTS ITSELF (#256): in order, bounded, a success only after a failure of the same address
          org.json.JSONArray q = new org.json.JSONArray();
          for (int i = 0; i < 25; i++) q = com.nadochain.lease.Report.push(q, new org.json.JSONObject().put("n", i));
          ok(q.length() == 20 && q.getJSONObject(0).getInt("n") == 5 && q.getJSONObject(19).getInt("n") == 24, "the newest 20 reports wait, oldest first");
          ok(!com.nadochain.lease.Report.told("accepted", "a", null) && !com.nadochain.lease.Report.told("accepted", "a", "b")
             && com.nadochain.lease.Report.told("accepted", "a", "a") && com.nadochain.lease.Report.told("renew", "a", null),
             "an ordinary renewal is not reported; a failure is, and the success after it");
          String t = com.nadochain.lease.Report.tidy("a\u202eb\nc" + new String(new char[500]).replace('\0', 'x'));
          ok(t.startsWith("ab cx") && t.length() == 400 && com.nadochain.lease.Report.tidy(null).isEmpty(), "a reported reason is one bounded line");
          ok(com.nadochain.lease.Report.answer(null) == com.nadochain.lease.Report.LATER
             && com.nadochain.lease.Report.answer(new org.json.JSONObject().put("error", "rate limited")) == com.nadochain.lease.Report.LATER
             && com.nadochain.lease.Report.answer(new org.json.JSONObject().put("ok", false)) == com.nadochain.lease.Report.REFUSED
             && com.nadochain.lease.Report.answer(new org.json.JSONObject().put("ok", true)) == com.nadochain.lease.Report.TAKEN,
             "offline or busy waits; a refused report is let go"); }
        if (fails > 0) System.exit(1);
        System.out.println("all passed");
    }
}

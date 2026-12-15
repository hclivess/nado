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
    public static void main(String[] a) throws Exception {
        JSONObject ms = new JSONObject("{\"registered_present\":true,\"epoch\":400,\"block_time\":6}");
        ok(Lease.secondsLeft(new JSONObject("{\"reg_epoch\":100,\"devbind\":{\"lease_epochs\":360}}"), ms) == 21600,
           "time left is the wallet's: 60 epochs x 60 slots x 6 s");
        ok(Lease.secondsLeft(new JSONObject("{\"reg_epoch\":400}"), ms) == 360L * 360, "no device class -> the 360-epoch default");
        ok(Lease.secondsLeft(new JSONObject("{\"reg_epoch\":10}"), new JSONObject("{\"registered_present\":false,\"epoch\":10}")) == Lease.PAUSED,
           "not present -> paused");
        ok(Lease.secondsLeft(new JSONObject("{\"reg_epoch\":1,\"devbind\":{\"lease_epochs\":5}}"), ms) == 0, "past the end -> 0");
        ok(Lease.secondsLeft(null, ms) == Lease.UNKNOWN, "unreachable -> unknown, never a false 'paused'");
        ok(Lease.valid("3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f") && Lease.valid("ndo" + "a".repeat(45))
           && !Lease.valid("hello") && !Lease.valid("ndo" + "a".repeat(44)), "addresses");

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
        if (fails > 0) System.exit(1);
        System.out.println("all passed");
    }
}

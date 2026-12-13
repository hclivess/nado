import com.nadochain.lease.Lease;
import org.json.JSONObject;

/** Runs on the build host (build.sh): the app's lease arithmetic is the wallet's. */
public class LeaseTest {
    static int fails = 0;
    static void ok(boolean c, String what) { System.out.println((c ? "PASS  " : "FAIL  ") + what); if (!c) fails++; }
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
        if (fails > 0) System.exit(1);
        System.out.println("all passed");
    }
}

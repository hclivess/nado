package com.nadochain.lease;

import org.json.JSONObject;

/** WHEN the app renews and when it tries again (#248). Pure — no Android types — so test/LeaseTest.java runs it on the
 *  build host's JVM.
 *
 *  THE FREQUENCY IS A CHOICE OVER THE NODE'S OWN FIDELITY RULE (protocol.fidelity_step): a renewal earns fidelity
 *  gap // FIDELITY_MIN_GAP_EPOCHS (192) times, and a renewal closer than 192 epochs renews the lease and earns nothing.
 *  So EARLY renews at the first multiple of 192 at or past half the lease — for a phone's 36 h lease that is epoch 192,
 *  about 19 h — which earns fidelity at the fastest rate the rule allows AND leaves the most time for retries before the
 *  lease ends. STANDARD is the wallet's 80 % (maybeRenewLease), LATE is 90 %. Never earlier than the gap. */
public final class Plan {
    public static final int EARLY = 0, STANDARD = 1, LATE = 2;
    public static final int DEFAULT = EARLY;
    /** protocol.FIDELITY_MIN_GAP_EPOCHS — keep equal (tests/test_the_android_app_plans_its_renewals.py pins it). */
    public static final long MIN_GAP = 192;
    public static final long EPOCH_SLOTS = 60;
    /** Tries again after a refused or unreachable renewal: 2, 5, 15, 30 minutes, then hourly. */
    static final long[] BACKOFF_MIN = {2, 5, 15, 30, 60};

    public static long lease(JSONObject acc) {
        JSONObject db = acc == null ? null : acc.optJSONObject("devbind");
        return db != null && db.optLong("lease_epochs", 0) > 0 ? db.optLong("lease_epochs") : 360;
    }
    public static long blockTime(JSONObject ms) {
        return ms != null && ms.optLong("block_time", 0) > 0 ? ms.optLong("block_time") : 6;
    }
    /** Epochs after the last renewal at which `choice` renews, for a lease of `lease` epochs. Always inside the lease. */
    public static long gap(int choice, long lease) {
        long g;
        if (choice == LATE) g = lease * 9 / 10;
        else if (choice == STANDARD) g = lease * 8 / 10;
        else g = Math.max(MIN_GAP, (lease / 2) / MIN_GAP * MIN_GAP);
        return Math.min(Math.max(g, Math.min(MIN_GAP, lease - 1)), lease - 1);
    }
    /** Seconds between renewals for `choice`, as the account's lease and the chain's block time make it. */
    public static long everySecs(int choice, JSONObject acc, JSONObject ms) {
        return gap(choice, lease(acc)) * EPOCH_SLOTS * blockTime(ms);
    }
    /** Epochs since the last renewal, or -1 when unknown. */
    static long since(JSONObject acc, JSONObject ms) {
        long reg = acc == null ? -1 : acc.optLong("reg_epoch", -1);
        return reg < 0 || ms == null || !ms.has("epoch") ? -1 : ms.optLong("epoch") - reg;
    }
    /** Due under `choice`, or already lapsed. */
    public static boolean due(int choice, JSONObject acc, JSONObject ms) {
        long s = since(acc, ms);
        if (s < 0) return false;
        return !ms.optBoolean("registered_present", false) || s >= gap(choice, lease(acc));
    }
    /** Seconds until `choice` renews (0 = now), or -1 when unknown. */
    public static long nextSecs(int choice, JSONObject acc, JSONObject ms) {
        long s = since(acc, ms);
        if (s < 0) return -1;
        return Math.max(0, (gap(choice, lease(acc)) - s) * EPOCH_SLOTS * blockTime(ms));
    }
    /** A renewal now would earn fidelity (or the lease has lapsed, where any renewal starts it again). */
    public static boolean earns(JSONObject acc, JSONObject ms) {
        long s = since(acc, ms);
        return s < 0 || s >= MIN_GAP || !ms.optBoolean("registered_present", false);
    }
    /** Seconds until a renewal would earn fidelity again (0 = now). */
    public static long earnsInSecs(JSONObject acc, JSONObject ms) {
        long s = since(acc, ms);
        return s < 0 ? 0 : Math.max(0, (MIN_GAP - s) * EPOCH_SLOTS * blockTime(ms));
    }
    /** Already renewed in this epoch: the node takes one register per epoch, so a second would be refused. */
    /** The app's Allow carries a statement that renews: never registered, or due (or lapsed) and not renewed this epoch. */
    public static boolean offerRenews(int choice, JSONObject acc, JSONObject ms) {
        long s = since(acc, ms);
        return acc != null && acc.optLong("reg_epoch", -1) < 0 || s > 0 && due(choice, acc, ms);
    }
    public static boolean renewedThisEpoch(JSONObject acc, JSONObject ms) { return since(acc, ms) == 0; }
    /** Milliseconds before try number `fails` + 1, after `fails` failures in a row (fails >= 1). */
    public static long backoffMs(int fails) {
        return BACKOFF_MIN[Math.max(0, Math.min(fails, BACKOFF_MIN.length) - 1)] * 60_000L;
    }
    private Plan() {}
}

package com.nadochain.lease;

import org.json.JSONObject;

/** Time left on the presence lease, exactly as the wallet computes it (static/interface.js refreshUnlockLease) and as
 *  the desktop tray does (apps/nado-tray): (reg_epoch + lease_epochs - epoch) * EPOCH_LENGTH(60) * block_time.
 *  Pure — no Android types — so test/LeaseTest.java runs it on the build host's JVM. */
public final class Lease {
    public static final long PAUSED = -1, UNKNOWN = -2, NO_ADDRESS = -3;
    public static final long WARN_SECS = 12 * 3600;           // remind half a day before the lease ends

    public static long secondsLeft(JSONObject acc, JSONObject ms) {
        if (acc == null || ms == null) return UNKNOWN;
        long reg = acc.optLong("reg_epoch", -1);
        if (!ms.optBoolean("registered_present", false) || reg < 0 || !ms.has("epoch")) return PAUSED;
        return Math.max(0, (reg + epochs(acc) - ms.optLong("epoch")) * 60 * blockTime(ms));
    }
    /** The whole lease in seconds, on the same clock as secondsLeft; 0 while the node has not answered. */
    public static long wholeSecs(JSONObject acc, JSONObject ms) { return acc == null || ms == null ? 0 : epochs(acc) * 60 * blockTime(ms); }
    private static long epochs(JSONObject acc) {
        JSONObject db = acc.optJSONObject("devbind");
        return db != null && db.optLong("lease_epochs", 0) > 0 ? db.optLong("lease_epochs") : 360;
    }
    private static long blockTime(JSONObject ms) { return ms.optLong("block_time", 0) > 0 ? ms.optLong("block_time") : 6; }

    /** An address is 50 hex characters (protocol.ADDRESS_LENGTH). ONLY THAT FORM (a tester, 2026-12-18): the "ndo" + 45
     *  form retired at alphanet-14 was still accepted, so one typed in was taken, never found, and waited on for ever.
     *  INVARIANT: the desktop renewer's valid() is the twin; tests/test_every_page_accepts_the_address_the_wallet_shows.py
     *  pins both. */
    public static boolean valid(String a) {
        if (a == null || a.length() != 50) return false;
        for (char c : a.toCharArray()) if (c > 127 || Character.digit(c, 16) < 0) return false;
        return true;
    }
    private Lease() {}
}

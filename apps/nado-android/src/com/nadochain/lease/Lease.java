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
        JSONObject db = acc.optJSONObject("devbind");
        long lease = db != null && db.optLong("lease_epochs", 0) > 0 ? db.optLong("lease_epochs") : 360;
        long bt = ms.optLong("block_time", 0) > 0 ? ms.optLong("block_time") : 6;
        return Math.max(0, (reg + lease - ms.optLong("epoch")) * 60 * bt);
    }

    /** "ndo" + 45 alphanumerics, or the 50-hex legacy form the relay still answers for. */
    public static boolean valid(String a) {
        if (a == null) return false;
        if (a.length() == 48 && a.startsWith("ndo")) { for (char c : a.substring(3).toCharArray()) if (!Character.isLetterOrDigit(c) || c > 127) return false; return true; }
        if (a.length() == 50) { for (char c : a.toCharArray()) if (Character.digit(c, 16) < 0) return false; return true; }
        return false;
    }
    private Lease() {}
}

package com.nadochain.lease;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** THE HOURLY JOB COMES BACK BY ITSELF (#228, 2026-12-17): the operator's phone stopped asking the chain at 23:55 one
 *  night and its lease lapsed a day later with nobody told. A persisted job is meant to survive a reboot and an update,
 *  and some phones' own task managers drop it anyway — so both re-schedule it here. LeaseJob.schedule is idempotent. */
public class Rearm extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String a = i == null ? null : i.getAction();
        // A NEW VERSION HAS NOT BEEN REFUSED AS TOO OLD: the kept reason would go on showing "update" on the updated app, and
        // its backoff would hold the first renewal the update makes possible
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(a) && Auto.old(Chain.prefs(c).getString("last_error", null)))
            Chain.prefs(c).edit().putInt("fails", 0).remove("last_error").remove("retry_at").apply();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) LeaseJob.schedule(c);
    }
}

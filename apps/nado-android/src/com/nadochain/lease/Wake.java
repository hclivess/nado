package com.nadochain.lease;

import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.job.JobScheduler;
import android.app.usage.UsageStatsManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;

/** A SECOND WAY TO BE WOKEN, AND A PAUSE THAT IS NOTICED (2026-12-27). The operator's phone ran the hourly job all day,
 *  then gave the app no turn for 21 h 40 min, until it was opened with 6 minutes of lease left; nothing on the phone or on
 *  the site said so. Android holds an idle app's jobs back to as little as one a day, and gives alarms marked "while idle"
 *  turns of their own, so an hourly alarm runs beside the job (LeaseJob). And every turn is timed: a gap no healthy phone
 *  leaves is put in the history, brings the background switches back on the screen, and is reported with what Android
 *  says about it. INVARIANT: every way this app gets a turn (job, alarm, screen, the alert's action) calls mark().
 *  A phone whose maker stops the app outright cancels the alarm too: then only its Autostart switch helps, and the
 *  screen says that on the next open. */
public class Wake extends BroadcastReceiver {
    static final long HOUR = 60 * 60 * 1000L, FRESH = 50 * 60 * 1000L;
    /** A sleeping phone batches turns for a few hours at night; a renewal has at least 12 h of slack (Plan). */
    public static final long PAUSE = 6 * HOUR, TELL = 12 * HOUR;
    static final int N_SLEPT = 231;
    private static final String LAST = "woke_at", LOOKED = "looked_at", SLEPT = "slept_secs";

    /** Time without a turn, on the clock that counts since the phone started (deep sleep included; the owner and the network
     *  cannot move it). After a restart only the time since it counts, so a phone that was switched off is never blamed.
     *  -1 before the first turn. Pure. */
    public static long gap(long last, long now) { return last < 0 ? -1 : now >= last ? now - last : now; }

    /** The next turn in about an hour. One alarm: arming again replaces it. No permission needed (it is inexact). */
    static void arm(Context c) {
        try {
            c.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + HOUR,
                    PendingIntent.getBroadcast(c, 0, new Intent(c, Wake.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        } catch (RuntimeException e) { android.util.Log.w("nado", "alarm not set", e); }   // the hourly job still comes
    }

    /** This app has a turn now: time the gap before it, and arm the next one. `by`: job, alarm, screen or notice. */
    static synchronized void mark(Context c, String by) {
        SharedPreferences p = Chain.prefs(c);
        long now = SystemClock.elapsedRealtime(), g = gap(p.getLong(LAST, -1), now);
        p.edit().putLong(LAST, now).apply();
        arm(c);
        if ("screen".equals(by)) LeaseJob.nm(c).cancel(N_SLEPT);        // the open screen says it itself
        if (g < PAUSE || Chain.address(c) == null || !p.getBoolean("was_auto", false)) return;
        // the maker's switch is offered again: it was never on, or an update of the phone turned it off
        p.edit().putLong(SLEPT, g / 1000).remove("miOpened").apply();
        History.add(c, History.SLEPT, 0, why(c, g, by), false, 0, g / 1000);
        // a job the phone sits on is replaced by a new one (schedule() alone would leave it) — never by the job itself, whose
        // own cancel would stop it before it looks at the chain
        if (!"job".equals(by)) try { c.getSystemService(JobScheduler.class).cancel(LeaseJob.ID); } catch (RuntimeException e) { /* schedule() logs */ }
        LeaseJob.schedule(c);
        if (g >= TELL && !"screen".equals(by))
            LeaseJob.notify(c, N_SLEPT, LeaseJob.CH_ALERT, c.getString(R.string.bgT), c.getString(R.string.sleptB, Chain.human(c, g / 1000)),
                            1, true, false, true);
    }
    /** How long the last pause was, in seconds, until the owner opens a switch; 0 when there is none to tell. */
    static long slept(Context c) { return Chain.prefs(c).getLong(SLEPT, 0); }
    static void seen(Context c) { Chain.prefs(c).edit().remove(SLEPT).apply(); }
    /** The chain answered a look: the alarm need not ask again within the hour the job just covered. */
    static void looked(Context c) { Chain.prefs(c).edit().putLong(LOOKED, SystemClock.elapsedRealtime()).apply(); }

    /** What Android says about the pause, for Report: how the app last ended, how idle it is held to be, whether it is
     *  exempt from battery saving, and whether its job survived. Each is optional; none is about the owner. */
    private static String why(Context c, long g, String by) {
        StringBuilder b = new StringBuilder("the phone gave the app no turn for " + g / 60000 + " min; woken by " + by);
        try {
            if (Build.VERSION.SDK_INT >= 30) for (android.app.ApplicationExitInfo x :
                    c.getSystemService(ActivityManager.class).getHistoricalProcessExitReasons(null, 0, 1))
                b.append("; exit ").append(x.getReason()).append(' ').append((System.currentTimeMillis() - x.getTimestamp()) / 60000).append(" min ago");
            if (Build.VERSION.SDK_INT >= 28) b.append("; bucket ").append(c.getSystemService(UsageStatsManager.class).getAppStandbyBucket());
            b.append("; battery exempt ").append(c.getSystemService(android.os.PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()));
            b.append("; job kept ").append(c.getSystemService(JobScheduler.class).getPendingJob(LeaseJob.ID) != null);
        } catch (RuntimeException e) { b.append("; ").append(e); }
        return b.toString();
    }

    @Override public void onReceive(Context c, Intent i) {
        PendingResult done = goAsync();
        Context app = c.getApplicationContext();
        new Thread(() -> {
            try {
                mark(app, "alarm");
                LeaseJob.schedule(app);
                long g = gap(Chain.prefs(app).getLong(LOOKED, -1), SystemClock.elapsedRealtime());
                if (g < 0 || g >= FRESH) { LeaseJob.check(app); Report.flush(app); }
            } finally { done.finish(); }
        }).start();
    }
}

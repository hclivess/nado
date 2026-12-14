package com.nadochain.lease;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

/** Every hour (Android batches it): renew when this app is allowed and the lease is due (Auto.tick), and otherwise remind
 *  once per lease when under 12 h are left, and once when it has ended. Persisted across reboots. */
public class LeaseJob extends JobService {
    static final int ID = 228;
    static final String CH = "lease";

    // NEVER CRASHES THE SCREEN (2026-12-14: a missing ACCESS_NETWORK_STATE made schedule() throw inside
    // MainActivity.onCreate, so the app closed on start): a refused job loses only the background work, and the
    // screen still reads the lease every time it opens.
    static void schedule(Context c) {
        try {
            JobScheduler js = c.getSystemService(JobScheduler.class);
            if (js.getPendingJob(ID) != null) return;
            js.schedule(new JobInfo.Builder(ID, new ComponentName(c, LeaseJob.class))
                    .setPeriodic(60 * 60 * 1000L).setPersisted(true)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        } catch (RuntimeException e) {
            android.util.Log.w("nado", "lease job not scheduled", e);
        }
    }

    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> { check(this); jobFinished(p, false); }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }

    static Auto.View check(Context c) {
        Auto.View v = Auto.tick(c);
        long s = v.secs;
        android.content.SharedPreferences pr = Chain.prefs(c);
        boolean wasLive = pr.getBoolean("was_live", true);
        if (v.renewed) notify(c, c.getString(R.string.renewedT), c.getString(R.string.renewedB, Chain.human(c, s)), false);
        // renewing by itself, it renews at 80 % — hours before this line — so it speaks only when renewals are failing
        long warn = v.kind == Auto.AUTO ? Lease.WARN_SECS / 6 : Lease.WARN_SECS;
        if (s > 0 && s <= warn) {
            // one reminder per lease: a renewal pushes the end out past 12 h, which clears the flag below
            if (!pr.getBoolean("warned", false)) {
                if (v.kind == Auto.ALLOW) notify(c, c.getString(R.string.allowT), c.getString(R.string.allowB), true);
                else notify(c, c.getString(R.string.soonT), c.getString(R.string.soonB, Chain.human(c, s)), false);
                pr.edit().putBoolean("warned", true).apply();
            }
        } else if (s > Lease.WARN_SECS) pr.edit().putBoolean("warned", false).apply();
        if ((s == Lease.PAUSED || s == 0) && wasLive) notify(c, c.getString(R.string.pausedT), c.getString(R.string.pausedB), false);
        if (s != Lease.UNKNOWN && s != Lease.NO_ADDRESS) pr.edit().putBoolean("was_live", s > 0).apply();
        return v;
    }

    /** toApp: the tap opens this app (its Allow builds a fresh link — a statement lives ~11 minutes), else the wallet. */
    static void notify(Context c, String title, String body, boolean toApp) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CH, c.getString(R.string.soonT), NotificationManager.IMPORTANCE_DEFAULT));
        Intent to = toApp ? new Intent(c, MainActivity.class) : new Intent(Intent.ACTION_VIEW, Uri.parse(Chain.WALLET));
        PendingIntent open = PendingIntent.getActivity(c, 0, to, PendingIntent.FLAG_IMMUTABLE);
        nm.notify(ID, new Notification.Builder(c, CH).setSmallIcon(R.drawable.ic_note).setContentTitle(title)
                .setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(open).setAutoCancel(true).build());
    }
}

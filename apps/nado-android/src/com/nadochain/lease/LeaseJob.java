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

/** Every hour (Android batches it), read the lease and remind once per lease when under 12 h are left, and once when
 *  it has ended. Persisted across reboots. */
public class LeaseJob extends JobService {
    static final int ID = 228;
    static final String CH = "lease";

    // NEVER CRASHES THE SCREEN (2026-12-14: a missing ACCESS_NETWORK_STATE made schedule() throw inside
    // MainActivity.onCreate, so the app closed on start): a refused job loses only the background reminder, and the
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

    static void check(Context c) {
        long s = Chain.read(c);
        android.content.SharedPreferences pr = Chain.prefs(c);
        boolean wasLive = pr.getBoolean("was_live", true);
        if (s > 0 && s <= Lease.WARN_SECS) {
            // one reminder per lease: a renewal pushes the end out past 12 h, which clears the flag below
            if (!pr.getBoolean("warned", false)) {
                notify(c, c.getString(R.string.soonT), c.getString(R.string.soonB, Chain.human(c, s)));
                pr.edit().putBoolean("warned", true).apply();
            }
        } else if (s > Lease.WARN_SECS) pr.edit().putBoolean("warned", false).apply();
        if ((s == Lease.PAUSED || s == 0) && wasLive) notify(c, c.getString(R.string.pausedT), c.getString(R.string.pausedB));
        if (s != Lease.UNKNOWN && s != Lease.NO_ADDRESS) pr.edit().putBoolean("was_live", s > 0).apply();
    }

    static void notify(Context c, String title, String body) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CH, c.getString(R.string.soonT), NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(Intent.ACTION_VIEW, Uri.parse(Chain.WALLET)),
                PendingIntent.FLAG_IMMUTABLE);
        nm.notify(ID, new Notification.Builder(c, CH).setSmallIcon(R.drawable.ic_note).setContentTitle(title)
                .setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(open).setAutoCancel(true).build());
    }
}

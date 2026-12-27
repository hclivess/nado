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
import android.content.SharedPreferences;
import android.net.Uri;
import java.util.List;

/** Every hour (Android batches it): renew when this app is allowed and the lease is due under the owner's rhythm
 *  (Auto.tick, Plan), plus a one-shot job sooner when a renewal is in flight or a try is waiting out its backoff (#248).
 *  What needs the owner is ONE alert that stays while it holds: heads-up when a condition appears, the count of
 *  conditions on the launcher's badge, gone when they clear. Persisted across reboots. */
public class LeaseJob extends JobService {
    static final int ID = 228, SOON_ID = 229;
    static final int N_ALERT = 228, N_DONE = 230;
    // HEADS-UP NEEDS NEW CHANNELS (#248): Android fixes a channel's importance when it is created, so 1.0.2's "lease"
    // channel (IMPORTANCE_DEFAULT) could never pop up; it is deleted and these two replace it
    static final String CH_ALERT = "alerts", CH_DONE = "renewals", CH_OLD = "lease";

    // NEVER CRASHES THE SCREEN (2026-12-14: a missing ACCESS_NETWORK_STATE made schedule() throw inside
    // MainActivity.onCreate, so the app closed on start): a refused job loses only the background work, and the
    // screen still reads the lease every time it opens.
    static void schedule(Context c) {
        Wake.arm(c);            // the hourly alarm beside it (Wake): a phone that holds jobs back still gives alarms a turn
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
    /** One look at the chain `ms` from now at the earliest: a retry after its backoff, or the landing of a sent renewal.
     *  Replaces the one before it — there is only ever one next look. */
    static void retryIn(Context c, long ms) {
        try {
            c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(SOON_ID, new ComponentName(c, LeaseJob.class))
                    .setMinimumLatency(ms).setOverrideDeadline(ms + 15 * 60 * 1000L).setPersisted(true)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        } catch (RuntimeException e) {
            android.util.Log.w("nado", "retry not scheduled", e);   // the hourly job still comes
        }
    }
    static final long LANDING_MS = 4 * 60 * 1000L;     // Renew.MARGIN blocks at ~7 s, and a little over

    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> { Wake.mark(this, "job"); check(this); Report.flush(this); jobFinished(p, false); }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }

    static Auto.View check(Context c) { return check(c, false); }
    /** force: the owner asked to renew now (the screen's button, or the alert's action). */
    static Auto.View check(Context c, boolean force) {
        Auto.View v = Auto.tick(c, force);
        if (v.inFlight) retryIn(c, LANDING_MS);        // read the landing back without waiting for the hourly job
        long s = v.secs;
        if (s == Lease.UNKNOWN || s == Lease.NO_ADDRESS) return v;          // nothing known: change no alert
        Wake.looked(c);
        SharedPreferences pr = Chain.prefs(c);
        if (v.kind == Auto.AUTO) pr.edit().putBoolean("was_auto", true).apply();
        if (v.renewed) notify(c, N_DONE, CH_DONE, c.getString(R.string.renewedT),
                              c.getString(R.string.renewedB, Chain.human(c, s)), 0, false, false, false);
        alert(c, v);
        return v;
    }

    /** What needs the owner now, most pressing first. Their count is the launcher's badge. */
    public static List<String> conditions(Auto.View v, boolean wasAuto) {
        List<String> l = new java.util.ArrayList<>();
        long s = v.secs;
        // A RENEWAL ON ITS WAY IS NOT "TIME TO RENEW" (2026-12-27: the alert said so while the screen behind it said the
        // renewal had been sent). If it misses its block the next look finds it no longer in flight, and speaks then
        if (v.inFlight) { /* neither line */ }
        else if (s == Lease.PAUSED || s == 0) l.add("paused");
        // renewing by itself, it renews long before this line — so it speaks only when renewals are not landing
        else if (s > 0 && s <= (v.kind == Auto.AUTO ? Lease.WARN_SECS / 6 : Lease.WARN_SECS)) l.add("soon");
        // was renewing by itself and no longer may: the attestation certificate rotated (about every two weeks)
        if (v.kind == Auto.ALLOW && wasAuto) l.add("reallow");
        if (v.kind == Auto.AUTO && v.fails >= 3) l.add("failing");
        return l;
    }

    static void alert(Context c, Auto.View v) {
        SharedPreferences pr = Chain.prefs(c);
        List<String> l = conditions(v, pr.getBoolean("was_auto", false));
        // a refused phone (Auto.refusedHere) is never called back to tap Join or Allow: that tap can never work.
        // Decided before the key, so a reminder posted before the refusal is taken down
        boolean refused = v.kind == Auto.ALLOW && Auto.refusedHere(c) && !Auto.mayGetCertificate(c);
        if (refused && v.fresh) l.clear();
        String key = String.join(",", l), was = pr.getString("alert", "");
        if (key.equals(was)) return;                    // unchanged: no repost, so an alert swiped away stays away
        pr.edit().putString("alert", key).apply();
        if (l.isEmpty()) { nm(c).cancel(N_ALERT); return; }
        boolean grew = false;                           // pops up for a NEW condition; quietly updates for a cleared one
        for (String k : l) if (!("," + was + ",").contains("," + k + ",")) grew = true;
        boolean toApp = v.kind == Auto.ALLOW, auto = v.kind == Auto.AUTO;
        String t, b;
        switch (l.get(0)) {
            // NOT YET ALLOWED, THE APP'S ALLOW IS THE WAY BACK (A PHONE SIGNS UP WITH THE NADO APP): its link carries the
            // statement that renews or joins (Auto.offer); the wallet's Start would prompt a passkey the chain refuses
            case "paused":  if (toApp) { t = c.getString(v.fresh ? R.string.joinPhone : R.string.pausedT);
                                         b = c.getString(v.fresh ? R.string.joinLine : refused ? R.string.noAttest : R.string.pausedAllowB); }
                            else { t = c.getString(R.string.pausedT); b = c.getString(auto ? R.string.pausedAutoB : R.string.pausedB); } break;
            case "soon":    t = c.getString(toApp ? R.string.allowT : R.string.soonT);
                            b = toApp ? c.getString(refused ? R.string.noAttest : R.string.allowB) : c.getString(auto ? R.string.soonAutoB : R.string.soonB, Chain.human(c, v.secs)); break;
            case "reallow": t = c.getString(R.string.reallowT); b = c.getString(R.string.reallowB); toApp = true; break;
            default:        t = c.getString(R.string.failT);
                            b = c.getString(R.string.failB, clock(c, v.retryAt), v.err == null ? "?" : Auto.say(c, v.err)); toApp = true;
        }
        notify(c, N_ALERT, CH_ALERT, t, b, l.size(), toApp, auto, grew);
    }
    static String clock(Context c, long ms) { return android.text.format.DateFormat.getTimeFormat(c).format(new java.util.Date(ms)); }

    static NotificationManager nm(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel a = new NotificationChannel(CH_ALERT, c.getString(R.string.chAlerts), NotificationManager.IMPORTANCE_HIGH);
        a.setShowBadge(true);
        NotificationChannel d = new NotificationChannel(CH_DONE, c.getString(R.string.chRenewals), NotificationManager.IMPORTANCE_LOW);
        d.setShowBadge(false);
        nm.createNotificationChannel(a);
        nm.createNotificationChannel(d);
        nm.deleteNotificationChannel(CH_OLD);
        return nm;
    }

    /** toApp: the tap opens this app (its Allow builds a fresh link — a statement lives ~11 minutes), else the wallet.
     *  renew: a "Renew now" action on the notification itself (RenewNow). loud: pop up, rather than update in place. */
    static void notify(Context c, int id, String ch, String title, String body, int count, boolean toApp, boolean renew, boolean loud) {
        NotificationManager nm = nm(c);
        Intent to = toApp ? new Intent(c, MainActivity.class) : new Intent(Intent.ACTION_VIEW, Uri.parse(Chain.WALLET));
        PendingIntent open = PendingIntent.getActivity(c, id, to, PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder n = new Notification.Builder(c, ch).setSmallIcon(R.drawable.ic_note).setContentTitle(title)
                .setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(!loud)
                .setCategory(count > 0 ? Notification.CATEGORY_REMINDER : Notification.CATEGORY_STATUS);
        if (count > 0) n.setNumber(count);
        if (renew) {
            PendingIntent r = PendingIntent.getBroadcast(c, id, new Intent(c, RenewNow.class), PendingIntent.FLAG_IMMUTABLE);
            n.addAction(new Notification.Action.Builder(null, c.getString(R.string.renewNow), r).build());
        }
        nm.notify(id, n.build());
    }
}

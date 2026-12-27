package com.nadochain.lease;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The alert's "Renew now" action (#248): renews from the notification, without opening the app. Not exported — only this
 *  app's own notification can send it. */
public class RenewNow extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        PendingResult done = goAsync();
        Context app = c.getApplicationContext();
        new Thread(() -> {
            try { Wake.mark(app, "notice"); LeaseJob.check(app, true); Report.flush(app); } finally { done.finish(); }
        }).start();
    }
}

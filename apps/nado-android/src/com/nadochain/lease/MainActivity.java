package com.nadochain.lease;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.TextView;
import android.widget.Toast;

/** One screen: the lease line, "Let this phone renew for you" until it may, "Open the wallet", and "Use the address I
 *  copied". The only key it holds is its own renew-only one (Auto.key) — never a wallet's. */
public class MainActivity extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.main);
        if (android.os.Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
        LeaseJob.schedule(this);
        findViewById(R.id.open).setOnClickListener(v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Chain.WALLET))));
        findViewById(R.id.allow).setOnClickListener(v -> {
            v.setEnabled(false);
            new Thread(() -> {
                String u = Auto.offer(this);
                runOnUiThread(() -> {
                    v.setEnabled(true);
                    if (u == null) Toast.makeText(this, getString(R.string.noAttest), Toast.LENGTH_LONG).show();
                    else startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u)));
                });
            }).start();
        });
        findViewById(R.id.paste).setOnClickListener(v -> {
            String a = clip();
            if (!Lease.valid(a)) { Toast.makeText(this, getString(R.string.pasteB), Toast.LENGTH_LONG).show(); return; }
            Chain.prefs(this).edit().putString("address", a).putBoolean("warned", false).apply();
            refresh();
        });
    }
    @Override protected void onResume() { super.onResume(); refresh(); }

    // FIRST START: the wallet's download link copied this wallet's address (static/interface.js renderTrayApps); Android
    // lets an app read the clipboard only while it has focus, so it is taken here. Only ever an address.
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (!focus || Chain.address(this) != null) return;
        String a = clip();
        if (Lease.valid(a)) { Chain.prefs(this).edit().putString("address", a).apply(); refresh(); }
    }
    String clip() {
        ClipData cd = getSystemService(ClipboardManager.class).getPrimaryClip();
        return cd != null && cd.getItemCount() > 0 && cd.getItemAt(0).getText() != null ? cd.getItemAt(0).getText().toString().trim() : "";
    }

    void refresh() {
        TextView st = findViewById(R.id.status), ad = findViewById(R.id.addr);
        String a = Chain.address(this);
        ad.setText(a == null ? "" : a);
        st.setText(R.string.loading);
        new Thread(() -> {
            Auto.View v = LeaseJob.check(this);
            runOnUiThread(() -> {
                findViewById(R.id.allow).setVisibility(v.kind == Auto.ALLOW ? View.VISIBLE : View.GONE);
                if (v.kind == Auto.AUTO && v.secs > 0) st.setText(getString(R.string.auto, Chain.human(this, v.secs)));
                else if (v.kind == Auto.PENDING) st.setText(getString(R.string.allowPending, v.eff));
                else st.setText(Chain.line(this, v.secs));
            });
        }).start();
    }
}

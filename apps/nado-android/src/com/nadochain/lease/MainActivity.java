package com.nadochain.lease;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;

/** One screen: the lease line; once this phone renews by itself, when it renews next (or when it tries again, and the
 *  node's last answer), "Renew now", and the renewal rhythm (#248); "Let this phone renew for you" until it may, "Open the
 *  wallet", and "Use the address I copied". The only key it holds is its own renew-only one (Auto.key) — never a wallet's. */
public class MainActivity extends Activity {
    static final int[] FREQ = {R.id.f0, R.id.f1, R.id.f2};
    Auto.View last;
    String pair;                                   // this app's pairing code (Renew.pairCode), read off the UI thread

    /** The renewal history (History), newest first: every renewal sent and landed, every try that missed or was not
     *  taken, with the node's reason and when it tries again. */
    void history() {
        org.json.JSONArray h = History.all(this);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < h.length(); i++) {
            org.json.JSONObject e = h.optJSONObject(i);
            if (e != null) b.append(b.length() > 0 ? "\n\n" : "").append(History.text(this, e));
        }
        new AlertDialog.Builder(this).setTitle(R.string.histBtn)
                .setMessage(b.length() > 0 ? b.toString() : getString(R.string.histNone))
                .setPositiveButton(R.string.histClose, null).show();
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.main);
        edges(findViewById(android.R.id.content));
        // THE VERSION IS ON THE SCREEN (#248, "INCLUDE VERSION DISPLAY"): read from the installed package, never a literal
        try { ((TextView) findViewById(R.id.ver)).setText(getString(R.string.version,
                getPackageManager().getPackageInfo(getPackageName(), 0).versionName)); }
        catch (Exception e) { android.util.Log.w("nado", "no version", e); }
        if (android.os.Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
        LeaseJob.schedule(this);
        findViewById(R.id.open).setOnClickListener(v -> view(Chain.WALLET));
        findViewById(R.id.history).setOnClickListener(v -> history());
        findViewById(R.id.bgBattery).setOnClickListener(v -> {
            Wake.seen(this);
            // already exempt and paused all the same: the switch left is on Android's own page for this app
            // the Play Store build may not raise Android's own dialog (AndroidManifest.xml): the app's page, and what to press there
            boolean ask = !free() && asks();
            if (!free() && !ask) Toast.makeText(this, getString(R.string.batteryHint), Toast.LENGTH_LONG).show();
            settings(!ask ? new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))
                            : new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())),
                     new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        });
        findViewById(R.id.bgMi).setOnClickListener(v -> {
            Wake.seen(this);
            Chain.prefs(this).edit().putBoolean("miOpened", true).apply();
            settings(new Intent().setClassName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
                     new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        });
        findViewById(R.id.allow).setOnClickListener(v -> {
            v.setEnabled(false);
            new Thread(() -> {
                String u = Auto.offer(this);
                runOnUiThread(() -> {
                    v.setEnabled(true);
                    if (u == null) Toast.makeText(this, getString(!Device.mainUser(this) ? R.string.mainProfile
                            : Auto.refusedHere(this) ? Auto.why(this, last != null && last.fresh)
                            : R.string.errAttest), Toast.LENGTH_LONG).show();
                    else view(u);
                    if (last != null) show(last);   // the refusal stays on the screen after the toast is gone
                });
                Report.flush(this);
            }).start();
        });
        findViewById(R.id.renew).setOnClickListener(v -> {
            if (outdated(last)) { view(Auto.moved(last.err) ? Auto.NEW_APP : update()); return; }        // the button says so (show)
            // RENEWS NOW, AND SAYS WHAT IT EARNS: closer than Plan.MIN_GAP epochs to the last renewal the node renews the
            // lease and leaves fidelity as it is (protocol.fidelity_step) — the owner hears that once, before it is sent
            if (last != null && last.earnsIn > 0 && last.secs > 0)
                new AlertDialog.Builder(this).setTitle(R.string.earlyT)
                        .setMessage(getString(R.string.earlyB, Chain.human(this, last.gapSecs), Chain.human(this, last.earnsIn)))
                        .setPositiveButton(R.string.renewNow, (d, w) -> renewNow()).setNegativeButton(R.string.notNow, null).show();
            else renewNow();
        });
        ((RadioGroup) findViewById(R.id.freq)).setOnCheckedChangeListener((g, id) -> {
            for (int i = 0; i < FREQ.length; i++)
                if (FREQ[i] == id && i != Auto.freq(this)) {
                    // a new rhythm moves the next renewal at once, and a renewal it makes due now is made now
                    Chain.prefs(this).edit().putInt("freq", i).apply();
                    refresh();
                }
        });
        android.widget.Switch rep = findViewById(R.id.reports);
        rep.setChecked(Report.on(this));
        rep.setOnCheckedChangeListener((b1, on) -> Report.set(this, on));
        findViewById(R.id.privacy).setOnClickListener(v -> view("https://nadochain.com/privacy"));   // Google Play asks for it in the app too
        findViewById(R.id.paste).setOnClickListener(v -> {
            String a = clip();
            if (!Lease.valid(a)) { Toast.makeText(this, getString(R.string.pasteB), Toast.LENGTH_LONG).show(); return; }
            adopt(a);
        });
    }
    @Override protected void onResume() { super.onResume(); refresh(); }

    // FIRST START: the wallet's download link copied this wallet's address (static/interface.js renderTrayApps); Android
    // lets an app read the clipboard only while it has focus, so it is offered here. Only ever an address.
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (!focus || Chain.address(this) != null || asking) return;
        String a = clip();
        if (Lease.valid(a) && !a.equals(declined)) adopt(a);
    }
    boolean asking;
    String declined;
    // THE OWNER SEES THE ADDRESS BEFORE IT IS KEPT (2026-12-17 review of the attestation apps): an address copied from a
    // page or a chat was adopted unseen, and every renewal and the phone's join then named it. INVARIANT: no path stores
    // "address" without this dialog, and one the owner turned down is not offered again on the next focus.
    void adopt(String a) {
        asking = true;
        new AlertDialog.Builder(this).setTitle(R.string.adoptT).setMessage(getString(R.string.adoptB, a))
                .setPositiveButton(R.string.adoptYes, (d, w) -> {
                    Chain.prefs(this).edit().putString("address", a).putBoolean("warned", false).apply();
                    refresh();
                })
                .setNegativeButton(R.string.notNow, (d, w) -> declined = a)
                .setOnDismissListener(d -> asking = false).show();
    }
    /** The last try was refused because this app is too old: the main button is the download until one is on its way. */
    static boolean outdated(Auto.View v) { return v != null && !v.inFlight && (Auto.old(v.err) || Auto.moved(v.err)); }
    // EVERY LINK OPENS THROUGH HERE: a phone with no browser (or one disabled) throws ActivityNotFoundException, which
    // crashed the Allow button. The tray's Allow click once did nothing at all on Windows (2026-12-16); a launch that
    // cannot happen copies the link and says so, never a crash and never a click with no answer.
    void view(String u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))); }
        catch (android.content.ActivityNotFoundException e) {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("NADO", u));
            Toast.makeText(this, getString(R.string.allowCopiedB), Toast.LENGTH_LONG).show();
        }
    }

    /** A settings page, or the fallback when this phone has no such page; never a crash (as `view`). */
    void settings(Intent first, Intent fallback) {
        try { startActivity(first); }
        catch (RuntimeException e) {
            try { startActivity(fallback); } catch (RuntimeException e2) { android.util.Log.w("nado", "no settings page", e2); }
        }
    }

    // KEEPS THE HOURLY JOB RUNNING (#228, 2026-12-17): the operator's Xiaomi stopped running it at 23:55 one night and the
    // lease lapsed a day later — a renewer the phone pauses renews nothing. While Android still battery-optimises the app
    // the screen offers its exemption; on a Xiaomi/Redmi/POCO (whose Autostart switch no app can read) it offers that
    // page until the owner has opened it once. Shown only once there is an address to renew.
    // A PAUSE BRINGS IT BACK (2026-12-27, Wake): the page opened once is no proof the switch is on, so after a pause of 6 h
    // the card returns and says how long the phone paused the app, until the owner opens a switch.
    boolean free() {
        android.os.PowerManager pm = getSystemService(android.os.PowerManager.class);
        return pm == null || pm.isIgnoringBatteryOptimizations(getPackageName());
    }
    void keepAlive() {
        boolean free = free();
        long slept = Wake.slept(this);
        String m = (android.os.Build.MANUFACTURER + " " + android.os.Build.BRAND).toLowerCase(java.util.Locale.ROOT);
        boolean mi = (m.contains("xiaomi") || m.contains("redmi") || m.contains("poco")) && !Chain.prefs(this).getBoolean("miOpened", false);
        findViewById(R.id.bgBattery).setVisibility(free && (slept == 0 || mi) ? View.GONE : View.VISIBLE);
        findViewById(R.id.bgMi).setVisibility(mi ? View.VISIBLE : View.GONE);
        findViewById(R.id.bgBox).setVisibility(Chain.address(this) != null && (!free || mi || slept > 0) ? View.VISIBLE : View.GONE);
        ((TextView) findViewById(R.id.bgB)).setText(slept > 0 ? getString(R.string.sleptB, Chain.human(this, slept)) : getString(R.string.bgB));
    }

    /** Whether this build declares the permission to raise Android's battery dialog (the Play Store build does not). */
    boolean asks() {
        try {
            String[] p = getPackageManager().getPackageInfo(getPackageName(), android.content.pm.PackageManager.GET_PERMISSIONS).requestedPermissions;
            return p != null && java.util.Arrays.asList(p).contains("android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS");
        } catch (android.content.pm.PackageManager.NameNotFoundException e) { return false; }
    }

    /** Where this build's next version comes from: the manifest says it (build.sh), because the website carries one file
     *  per signing key and the Play Store its own, and Android installs no other over this one. */
    String update() {
        try {
            Bundle m = getPackageManager().getApplicationInfo(getPackageName(), android.content.pm.PackageManager.GET_META_DATA).metaData;
            String u = m == null ? null : m.getString("com.nadochain.update");
            if (u != null) return u;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) { android.util.Log.w("nado", "no update address", e); }
        return Chain.WALLET;
    }

    /** FROM ANDROID 15 THE SCREEN REACHES UNDER THE STATUS AND NAVIGATION BARS (target API 35+): without this padding the
     *  heading sits under the clock and the last line under the gesture bar. The bars keep the window's own background. */
    static void edges(View root) {
        if (android.os.Build.VERSION.SDK_INT < 35) return;
        root.setOnApplyWindowInsetsListener((v, in) -> {
            android.graphics.Insets i = in.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return android.view.WindowInsets.CONSUMED;
        });
    }

    String clip() {
        ClipData cd = getSystemService(ClipboardManager.class).getPrimaryClip();
        return cd != null && cd.getItemCount() > 0 && cd.getItemAt(0).getText() != null ? cd.getItemAt(0).getText().toString().trim() : "";
    }

    void refresh() {
        TextView st = findViewById(R.id.status), ad = findViewById(R.id.addr);
        String a = Chain.address(this);
        ad.setText(a == null ? "" : a);
        ad.setVisibility(a == null ? View.GONE : View.VISIBLE);
        st.setText(R.string.loading);
        findViewById(R.id.sub).setVisibility(View.GONE);
        Wake.mark(this, "screen");
        keepAlive();
        new Thread(() -> {
            Auto.View v = LeaseJob.check(this);
            Sig k = pair != null ? null : Auto.key(this);          // null while the keystore is busy: no code yet
            String pc = pair != null ? pair : k == null ? null : Renew.pairCode(k.publicKey());
            runOnUiThread(() -> { pair = pc; show(v); });
            Report.flush(this);
        }).start();
    }

    void renewNow() {
        View b = findViewById(R.id.renew);
        b.setEnabled(false);
        new Thread(() -> {
            Auto.View v = LeaseJob.check(this, true);
            runOnUiThread(() -> {
                b.setEnabled(true);
                int say = v.manual == Auto.SENT ? R.string.renewSent : v.manual == Auto.ALREADY ? R.string.renewAlready
                        : v.manual == Auto.IN_FLIGHT ? R.string.renewInFlight : v.manual == Auto.NOT_ALLOWED ? R.string.allowB
                        : 0;
                // the node's own answer when it refused, never a promise of a retry the app will not make (Auto.failed)
                String text = say != 0 ? getString(say) : getString(R.string.renewLater, v.err != null ? Auto.say(this, v.err) : getString(R.string.offline));
                Toast.makeText(this, text, Toast.LENGTH_LONG).show();
                show(v);
            });
            Report.flush(this);
        }).start();
    }

    /** One idea in the big type: "Collecting · 1d 4h left · renews by itself" shows its first part large and the rest under
     *  it. Every language writes these lines with the same marks (tests/test_the_phone_app_wears_the_shared_look.py). */
    void headline(TextView st) {
        String s = st.getText().toString();
        int dot = s.indexOf(" \u00b7 "), dash = s.indexOf(" \u2014 "), at = dot >= 0 ? dot : dash;
        TextView sub = findViewById(R.id.sub);
        sub.setVisibility(at > 0 ? View.VISIBLE : View.GONE);
        if (at > 0 && at + 3 < s.length()) { String r = s.substring(at + 3);   // cut from mid-sentence, so it gets its capital back
            sub.setText(r.substring(0, 1).toUpperCase(getResources().getConfiguration().getLocales().get(0)) + r.substring(1)); st.setText(s.substring(0, at)); }
        // a state is a word or two; an instruction is a sentence, and at 25 sp a French one filled four lines
        st.setTextSize(st.length() > 24 ? 19 : 25);
    }

    void show(Auto.View v) {
        last = v;
        TextView st = findViewById(R.id.status), dt = findViewById(R.id.detail);
        boolean auto = v.kind == Auto.AUTO;
        // a refused phone reads why, and is not asked to tap what can never work (Auto.refusedHere)
        boolean refused = v.kind == Auto.ALLOW && Auto.refusedHere(this), offer = v.kind == Auto.ALLOW && (!refused || Auto.mayGetCertificate(this));
        findViewById(R.id.allow).setVisibility(offer ? View.VISIBLE : View.GONE);
        ((android.widget.Button) findViewById(R.id.allow)).setText(v.fresh ? R.string.joinPhone : R.string.allowPhone);
        TextView pc = findViewById(R.id.pair);
        pc.setVisibility(offer && pair != null ? View.VISIBLE : View.GONE);
        if (pair != null) pc.setText(getString(R.string.pairCode, pair));
        findViewById(R.id.renew).setVisibility(auto ? View.VISIBLE : View.GONE);
        ((TextView) findViewById(R.id.renew)).setText(outdated(v) ? R.string.updateApp : R.string.renewNow);
        findViewById(R.id.freqBox).setVisibility(auto ? View.VISIBLE : View.GONE);
        if (auto && v.secs > 0) st.setText(getString(R.string.auto, Chain.human(this, v.secs)));
        else if (v.kind == Auto.PENDING) st.setText(getString(R.string.allowPending, v.eff));
        else if (v.kind == Auto.ALLOW && v.fresh) st.setText(refused ? Auto.why(this, true) : R.string.joinLine);
        // THE APP RENEWS A LAPSED LEASE ITSELF (operator's phone, 2026-12-17: "Ready to collect — open the wallet" sat
        // beside "A renewal is on its way", and Renew now was what brought it back). INVARIANT: with the renew key held,
        // a paused lease points at Renew now, never at the wallet.
        else if (auto && (v.secs == Lease.PAUSED || v.secs == 0)) st.setText(v.inFlight ? R.string.resuming : R.string.pausedAuto);
        else st.setText(Chain.line(this, v.secs));
        String d = refused && !v.fresh ? getString(Auto.why(this, false))
                : v.kind == Auto.ALLOW && v.fresh && !refused ? getString(R.string.joinNeeds) : null;   // read before the tap, not after
        if (auto) {
            if (v.inFlight) d = getString(R.string.renewInFlight);
            else if (v.fails > 0 && v.err != null) d = getString(R.string.retryLine, LeaseJob.clock(this, v.retryAt), Auto.say(this, v.err));
            else if (v.next > 0) d = getString(R.string.next, Chain.human(this, v.next));
            else if (v.next == 0) d = getString(R.string.autoNow);
            int[] label = {R.string.freqEarly, R.string.freqStd, R.string.freqLate};
            for (int i = 0; i < FREQ.length; i++) {
                RadioButton r = findViewById(FREQ[i]);
                r.setText(v.every[i] > 0 ? getString(label[i], Chain.human(this, v.every[i])) : "");
            }
            RadioGroup g = findViewById(R.id.freq);
            if (g.getCheckedRadioButtonId() != FREQ[Auto.freq(this)]) g.check(FREQ[Auto.freq(this)]);
        }
        headline(st);
        ((Gauge) findViewById(R.id.gauge)).level(v.full > 0 && v.secs > 0 ? (float) v.secs / v.full : 0f);
        dt.setText(d == null ? "" : d);
        dt.setVisibility(d == null ? View.GONE : View.VISIBLE);
    }
}

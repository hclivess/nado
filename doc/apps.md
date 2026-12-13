# The renewer apps (#228)

The operator: "Android app and windows app, linux app for automatic renewals" — "it was supposed to be its only
function". **How renewal works, what a renewer may sign and why it never holds a wallet key: doc/renewal.md.** This
page is only what is built where and served from where.

| app | source | build | served at |
|---|---|---|---|
| headless renewer | `apps/nado-renew` (the core every face uses) | `cargo build --release`; Windows: `cargo xwin build --release --target x86_64-pc-windows-msvc` with `RUSTFLAGS="-C target-feature=+crt-static"` | `static/nado-renew-linux`, `static/nado-renew.exe` |
| tray (Windows, Linux) | `apps/nado-tray` (a face over nado-renew) | the same two commands; Linux needs GTK 3 dev + AppIndicator | `static/nado-tray.exe`, `static/nado-tray-linux` |
| Android (reminders for a phone's own identity) | `apps/nado-android` | `./build.sh` — SDK tools only, no Gradle, Android 8+ | `static/nado-lease.apk` |

`static/nado-apps.sha256` lists every binary. The binaries are untracked files in the relay's checkout, like the TPM
helper, so the wallet links name `https://get.nadochain.com/static/` rather than `homeRelay()`.

**Where users find them:** the wallet's lease notes under Start collecting (`#trayApps`, `renderTrayApps`), this
device's platform first. Clicking a link copies the wallet's address; each app takes a valid address from the
clipboard on its first start. The tray then opens the wallet's one-time Allow by itself.

**Words:** `apps/nado-tray/i18n.json`, 17 languages, one table for the tray and the Android app (Android's
`strings.xml` is generated from it by `apps/nado-android/strings.py` at build time).

**The Android release key** is `~/.nado-android/release.jks` (+ `.pass`) on the build host, created by the first build.
It signs the APP, not a wallet — every later version must be signed with it or phones refuse the update. Keep it;
never commit it.

**Checking a published binary against the relay:** `nado-renew --once <address>` / `nado-tray --status <address>`.

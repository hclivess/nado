# The renewer apps (#228)

The operator: "Android app and windows app, linux app for automatic renewals" — "it was supposed to be its only
function". **How renewal works, what a renewer may sign and why it never holds a wallet key: doc/renewal.md.** This
page is only what is built where and served from where.

**ONE APP** (operator 2026-12-13: "we should not have two apps … move the attestation part to the tray app"): the tray
binary renews, proves a PC's TPM chip (the old standalone helper's enrolment, `nado_renew::attest::enrol`, run on its own
thread), and runs headless on a server (`--headless <address>`, `--once`, `--offer`; by itself on Linux with no display).

| app | source | build | served at |
|---|---|---|---|
| NADO app (Windows, Linux) | `apps/nado-tray` over `apps/nado-renew` (the core) and `apps/nado-tpm-attest` (the chip) | `cargo build --release`; Windows: `cargo xwin build --release --target x86_64-pc-windows-msvc` with `RUSTFLAGS="-C target-feature=+crt-static"`; Linux needs GTK 3 dev + AppIndicator | `static/nado-tray.exe`, `static/nado-tray-linux` |
| Android (renews a phone's own identity by itself from 1.0.2; doc/renewal.md "Phones") | `apps/nado-android` | `./build.sh` — SDK tools only, no Gradle, Android 8+ | `static/nado-app.apk` (new phones), `static/nado-lease.apk` (updates of apps signed with the first key) |

`apps/nado-renew` still builds a `nado-renew` binary for testing the core on its own; it is not published. The separate
TPM helper (`nado-tpm-enrol`) is retired: no page offers it, nothing publishes it, and `/download_enrol` (kept for links
already out) serves the NADO app.

`static/nado-apps.sha256` lists every binary. The binaries are untracked files in the relay's checkout, so the wallet links name `https://get.nadochain.com/static/` rather than `homeRelay()`.

**Where users find them:** the wallet's lease notes under Start collecting (`#trayApps`, `renderTrayApps`), this
device's platform first. Clicking a link copies the wallet's address; each app takes a valid address from the
clipboard on its first start. The tray then opens the wallet's one-time Allow by itself.

**Words:** `apps/nado-tray/i18n.json`, 17 languages, one table for the tray and the Android app (Android's
`strings.xml` is generated from it by `apps/nado-android/strings.py` at build time).

**The Android release key** is `~/.nado-android/release.jks` (+ `.pass`) on the build host, created by the first build.
It signs the APP, not a wallet — every later version must be signed with it or phones refuse the update. Keep it;
never commit it.

**Checking a published binary against the relay:** `nado-renew --once <address>` / `nado-tray --status <address>`.

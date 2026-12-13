# The reminder apps (#228)

The operator asked for "Android app and windows app, linux app for automatic renewals … simple app with tray infos".

**They remind; they do not renew.** A renewal is a transaction signed by the wallet's key, and no app outside the
wallet ever holds one (CLAUDE.md rule 8). Each app reads ONE address's lease from the public chain (`/get_account`,
`/mining_status` on get.nadochain.com), shows the time left, reminds half a day before it ends and once when it has
ended, and opens the wallet to renew. The address is the only thing stored.

| app | source | served at |
|---|---|---|
| Windows tray | `apps/nado-tray` (Rust; `cargo xwin build --release --target x86_64-pc-windows-msvc`, static CRT) | `static/nado-tray.exe` |
| Linux tray | `apps/nado-tray` (`cargo build --release`; needs GTK 3 + an AppIndicator host) | `static/nado-tray-linux` |
| Android | `apps/nado-android` (`./build.sh` — SDK tools only, no Gradle; min Android 8) | `static/nado-lease.apk` |

`static/nado-apps.sha256` lists all three. The binaries are untracked files in the relay's checkout, like the TPM helper,
so the wallet links name `https://get.nadochain.com/static/` rather than `homeRelay()`.

**Where users find them:** the wallet's lease notes, under the Start collecting button (`#trayApps`,
`renderTrayApps`), this device's platform first. Clicking a link copies the wallet's address; each app takes a valid
address from the clipboard on its first start, so there is nothing to type. "Use the address I copied" changes it later.

**Words:** `apps/nado-tray/i18n.json`, 17 languages, one table for both apps — Android's `strings.xml` files are generated
from it by `apps/nado-android/strings.py` at build time.

**The Android release key** is `~/.nado-android/release.jks` (+ `.pass`) on the build host, created by the first build.
It signs the APP, not a wallet — but every later version must be signed with it or phones refuse the update. Keep it;
never commit it.

`nado-tray --status [address]` prints the lease line and exits — how the published binary is checked against the relay.

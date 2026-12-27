# Renewal: how an identity stays present

One page for the whole of it (#228). If you change anything that renews, read this first and keep it true.

**One device, one identity.** An identity is present while its *lease* runs. The lease is granted by a `register`
transaction that proves the device, and it ends unless the identity renews it. Renewing is not a test of the
person; it only keeps a bound device's identity present. So **a renewal should happen by itself**, the way a node
renews itself, and the only question is *who may sign it*.

## Every identity, how it renews

| bound to | class | binding | what a renewal carries | who renews it, with nobody at the device |
|---|---|---|---|---|
| a chip enrolled by the TPM helper | `ek` | for life | nothing (statement-free) | **a renewer** (below), or the wallet when open |
| a Ledger | `ledger` | for life | nothing (statement-free) | **a renewer**, or the wallet when open |
| a Trezor | `trezor` | for life | nothing (statement-free) | **a renewer**, or the wallet when open |
| a Windows Hello PC | `tpm` | 7-day lease | a signature by its Hello credential | the wallet when open, with a Hello confirmation. **Enrol the chip once with the TPM helper** and it becomes `ek` (for life), then a renewer renews it |
| an Android phone | `android-key` | 36-hour lease | a fresh attestation from the phone | the NADO app on the phone, by itself after one Allow (see "Phones"); or the wallet, with a tap |
| a node | `ek` (self-enrolled) | for life | a fresh certify / nothing | the node itself (`ops/node_attest`), with its own key |

Every class the chain binds is one device per identity: `device_binding_key` refuses FIDO2 batch keys (`packed`),
Apple statements and batch-attested Android. So renewing with nobody present does not make an identity cheaper
for a farm. It still costs one real device each.

When: the wallet starts at **80 % of the lease** (`maybeRenewLease`) and retries 5 minutes after a refusal. The NADO
app (desktop tray, headless) and the Android app renew on a rhythm their owner picks — Early by default, Standard (the
wallet's 80 %) or Late — with Renew now, and retries after 2, 5, 15, 30 minutes then hourly (see "The owner's controls"
below; `nado_renew::due`, `Plan.due`). A lapsed lease is renewed as soon as it is seen. A renewal lands exactly at its
`max_block`, one per epoch.

## The renew-only key (consensus: `protocol.py` "A RENEW-ONLY KEY", `RENEW_KEY_HEIGHT`)

A node renews itself because it holds its identity's key. A person's identity lives in their wallet, and **no
other program ever holds that key** (CLAUDE.md rule 8). So a renewer makes a key of **its own**, and the account
installs it once.

- **Where it lives:** the account's auth config (`doc/key-rotation.md`) gets an optional `renew` policy over its
  keys. A key named only by `renew` is a *renewer*.
- **What it may sign:** exactly one thing. This account's `register`, which names no referrer and renews the device
  the account is **already** bound to: the same `devkey`, still pointing back at the account, or a permanent
  binding's statement-free renewal (`transaction_ops.renew_scope`).
- **What it cannot do:** spend, change the account's keys, cancel or unhold, register an alias or a messaging key,
  bind a new device, or move the identity anywhere. Every other recipient still needs the signing policy
  (`validate_origin`).
- **Proof of possession:** a key named only by `renew` signs `auth_ops.renew_pop_message(account)` =
  `blake2b(["auth-renew-pop-v1", CHAIN_ID, account])`. That message is bound to the account, not to a config, so
  the renewer can make it before the wallet builds the config around it. Every other new key still proves over
  the whole config (`pop_message`).
- **Installing and removing:** only the account's own reconfig policy can do it. On a protected account (hot key
  plus recovery phrase), the hot key alone makes the change *pending* for a day, as with any key change.
- **The worst case:** someone who steals a renewer's key file can keep your identity present. That is all.
- **Below the gate:** a config carrying `renew` is refused like any unknown field, so history replays unchanged.

Tests:
- `tests/test_a_renew_key_renews_its_own_device_and_nothing_else.py`: both rule sets, every refusal, an exact
  revert, and the Rust renewer's own output verified by the node's code.
- `tests/test_the_wallet_allows_a_renewer_the_chain_accepts.py`: the wallet's real functions against the real
  node.

## Renewers: one core, any face (`apps/nado-renew`)

`apps/nado-renew` is the whole client side: read the chain for one address, decide how it renews (`Kind`), decide
when it is due, build and sign the statement-free `register`, and make the one-time offer. Keys, hashing and
signing come from `apps/nado-tpm-attest`'s `tx` module, which is pinned against the node's own vectors.

| face | what it is | where |
|---|---|---|
| the NADO app | ONE binary: the tray on a desktop; proves the PC's TPM chip where the binding is Windows Hello or none (the old helper's enrolment), the wallet confirming the proof once; headless on a server (`--headless <address>`, `--once`, `--offer`; by itself on Linux with no display) | `static/nado-tray.exe`, `static/nado-tray-linux` |
| the Android app | a phone's own identity, by itself (see "Phones") | `static/nado-lease.apk` |

The app keeps its config directory (`~/.config/nado-renew/` on Linux,
`%APPDATA%\nado-renew\` on Windows), so they are one renewer with one key. The directory holds only `address` and
`renew-key`, this renewer's own seed, readable by its user only, and `rhythm` (early, standard or late).

### The owner's controls, on every face (NADO app 2.1, nado-renew 1.1, Android 1.1.1; #248)

The phone got these first, in 1.1.0; the operator: "ACROSSS THE BOARD", "INCLUDE VERSION DISPLAY". One rule set in
`apps/nado-renew` (`gap`, `due`, `backoff_secs`) mirrors the phone's `Plan.java`, and
`tests/test_every_renewer_renews_on_a_tap_on_its_rhythm_and_tries_again.py` holds them equal:

| control | tray (Windows, Linux) | headless | Android |
|---|---|---|---|
| Renew now (skips the rhythm and the backoff, never one-per-epoch or a renewal in flight) | menu item | `--renew-now [address]` (exit 0 only when sent) | button, and the alert's action |
| rhythm: Early / Standard / Late, each labelled with its real interval | submenu | `--rhythm early\|standard\|late` (read again on every look) | radio buttons |
| retries 2, 5, 15, 30 min then hourly, with the node's last answer shown | the status line says when, and why | printed | screen line and alert |
| renewal history: sent, landed, missed, not taken — try number and the node's reason (2026-12-19) | the last one as a menu line; every one in the log (`%APPDATA%\nado-renew\nado-tray.log` on Windows), kept in `last-renewal.json` | each one printed; the last one ends the status line | "Renewal history" button: the last 50, newest first, local time, next try |
| alert after three failed tries in a row, once per streak | notification | — | heads-up alert with badge |
| reports a failed sign-up or renewal, and the success after it, to the home site by itself (`apps/nado-renew/src/report.rs`, `Report.java`; read with `python3 -m ops.signup_reports`); on by default (2026-12-24) | a tick in the menu | `--reports on\|off` | a switch at the foot of the screen, from 1.3.16 |
| version | menu line, `--version` (`2.1.0 · <build>`) | `--version` | bottom of the screen (from the package) |

### Reaching the chain: more than one relay (NADO app 2.2, nado-renew 1.2, Android 1.2; 2026-12-16)

Up to tray 2.1.2 and Android 1.1.2, every read and every renewal went to `get.nadochain.com` alone, so one name out of
reach stopped every renewer at once. Both apps now carry the same seed list (`SEEDS` in `apps/nado-renew/src/lib.rs`
and `Relays.java`): home over HTTPS first, then the fleet's own nodes on their plain-HTTP port. The node behind home
comes last, so the second opinion is a different node.

- **Each look** reads `/status` from the first two seeds that answer on one chain. The rest of that look is read from
  whichever of the two is further along, because a relay frozen at an old tip is the other way a single door fails.
- **A relay that goes quiet** mid-look hands the call to the next one that answers.
- **A renewal** is posted to both relays, so one relay that drops it does not cost the epoch.
- **Nodes listed at `/relays`** are remembered (`relays` beside the renewer's files, refreshed every 6 h). They are
  asked only when no seed answers: a node nobody vetted can stand in for a fleet that is out of reach, but it never
  outvotes the fleet's own answer.

Plain HTTP carries nothing secret here. The reads are public, the renewal is signed, and the renew-only key signs
nothing else. Android allows cleartext for the fleet's nodes and keeps `nadochain.com` HTTPS-only
(`res/xml/network_security_config.xml`). `tests/test_the_renewers_reach_the_chain_through_more_than_one_relay.py`
pins both apps to this rule and runs it with home shut.

## The renewer's key, in any scheme

A renewer's key can be any scheme the chain offers: ML-DSA-44, -65, -87, SLH-DSA-128s or -128f. A new renewer key is
**SLH-DSA-128f**, the scheme new wallets use. The config names it as `[alg, pubkey]`, and its renewal's signature entry
carries `alg`. The `renew-key` file holds `<scheme>:<seed hex>`. A file with only a seed is an ML-DSA-44 key, which is
what every renewer made before 2026-12-14 holds. That key keeps working, so an installed renewer never needs a second
Allow. An ML-DSA-44 offer keeps the three-part form `#renew=<account>.<key>.<proof>`.

The chain needs no new rule for this: auth keys of every scheme are live from `SIG_SCHEME_KEYS_HEIGHT`, and a
`register` signed in any scheme from `SIG_EVERYWHERE_HEIGHT`. A renewal is fee 0, so the scheme's fee floor, which binds
only a paying transaction, does not apply. Pinned by `tests/test_a_renew_key_renews_its_own_device_and_nothing_else.py`
(the node and the app's vectors, every scheme) and `tests/test_the_wallet_allows_a_renewer_the_chain_accepts.py` (the
wallet's offer, Allow and Remove, every scheme).

## The one-time Allow

1. The renewer opens `https://get.nadochain.com/#renew=<account>.<scheme>.<its public key>.<its proof>`. The tray
   does this by itself on first start; headless, `nado-renew --offer` prints the link. A fragment never reaches a
   server, and the wallet scrubs it from the address bar at once (`renewOfferTake`).
2. The wallet checks the offer: it is for the open account, the key has the length of the scheme it names, its proof
   verifies under that scheme (`renewOfferValid`), and the gate has passed. Then it shows **"Let this computer renew for you?"**, which says what the key can and cannot do.
3. **Allow** sends one `auth` tx signed by the account's own key (`renewersSet`). It adds the renewer to the `renew`
   policy and keeps every other key. An account keeps at most three renewers, newest first: a computer replaced or
   reinstalled offers a new key, and the oldest renewer makes room for it.
4. From then on the renewer renews by itself. The wallet's Settings → Account keys lists "N renewers keep this
   identity present" with **Remove**.

**How the link reaches the browser.** With an SLH-DSA-128f key the link is ~34,300 characters, past the 32,767 a
Windows launcher can carry, so handing it to the OS straight did nothing at all (2026-12-16, tray ≤ 2.1.0). The tray
writes it into a short local page (`allow.html` beside its key) and opens that page with the **https handler the owner
chose** (Windows `UserChoice`), the browser a clicked link would open, in its most recent profile, because the wallet lives
in one browser profile and the `.html` file handler is often another browser. If nothing opens, the link is copied
and the owner is told. Android opens links through `view()`, which copies and says so when no browser can take it.
`tests/test_the_renewer_apps_are_linked_from_the_lease_and_never_hold_a_wallet_key.py` fails on any launch in any app
outside those two helpers, and on any launch whose failure is dropped.

**Invariant:** every config the wallet builds goes through `authWithRenewers` (Protect, rotate, the safety hold),
so no other key change silently drops a renewer. "Protected" and "single key" are judged with renewers set aside
(`authCore`).

Finding it: the wallet's lease notes (under Start collecting) link the apps, this platform's one first. Clicking a
download copies the address, and the app takes it from the clipboard on first start.

## Phones

A phone's binding (`android-key`) renews with a fresh attestation from the phone's secure element every 36 hours.
The Android app (1.0.2 on) makes that attestation itself with no tap — the operator's decision of 2026-12-14:

- **The statement.** `Device.java` asks the Android Keystore for a new P-256 key whose attestation challenge is
  sha256 of the client data, and `Phone.java` builds the `android-key` statement from the chain. The challenge is
  the register's own, so the statement vouches for that one register. The key signs once and is deleted.
- **The renew key.** As on the desktop, the app makes its own renew-only key (SLH-DSA-128f; a stored key keeps its
  scheme) and the wallet's Allow installs it. A renewal is a `register` signed by that key alone, carrying the fresh
  statement; `renew_scope` accepts it only when the statement names the device the identity is already bound to.
- **The one tap.** That device is the attestation certificate, `x5c[1]`. If the account is bound elsewhere — the
  browser's WebAuthn chain, or nothing yet — the app's Allow link also carries a statement (`&phone=<block>.<att>.<cdj>`)
  that the wallet submits as the owner's register, binding the identity to this phone; the same tap installs the key.
  The link's register lands 100 blocks out (~11 minutes) with its anchor 50 blocks deep, so the app makes the link
  when tapped, never ahead of time.
- **Rotation.** Remotely provisioned phones get a new `x5c[1]` about every two weeks. After a rotation the app sees a
  binding key that is no longer the account's, stops, and asks for the Allow again — one tap re-binds it. A phone whose
  `x5c[1]` is a long-lived factory batch certificate (valid over `DEVICE_BIND_MAX_CERT_SECS`) cannot vouch for itself;
  the app says so and the wallet renews it with a tap.
- **Bound for life.** An identity bound to a TPM, a Ledger or a Trezor renews without a statement, and the app renews
  it like the desktop app does; its Allow link carries no statement and never re-binds such an identity to the phone.
- **The build.** BouncyCastle (pinned SHA-1 in `build.sh`) signs ML-DSA and SLH-DSA. R8 shrinks it into one dex with
  `-dontoptimize`, because R8 8.2's optimizer miscompiled its BLAKE2b. The build re-runs the shrunk code on the JVM and
  refuses to pack it unless it matches the source. `tests/test_the_android_app_renews_its_phone_in_every_scheme.py`
  runs the app's own Java against the node's validation in every scheme (`NADO_ANDROID_CLS` points it at shrunk classes).

### The phone's rhythm, retries and alerts (1.1.0, #248)

The operator asked for manual renewal, a chosen frequency, retries, heads-up notifications and badges.

- **Rhythm** (`Plan.java`). The node's fidelity rule (`protocol.fidelity_step`) gives a continuous renewal
  `gap // FIDELITY_MIN_GAP_EPOCHS` (192) fidelity steps. A renewal under 192 epochs after the last renews the lease and
  earns nothing. The app offers three rhythms, each labelled with the real interval from the account's lease and the
  chain's block time:
  - **Early** (the default) renews at the last multiple of 192 inside the lease's first half: epoch 192, about 19 h, on
    a phone's 360-epoch lease. That earns fidelity at the fastest rate the rule allows and leaves the most time for
    retries.
  - **Standard** renews at 80 %, the wallet's rhythm.
  - **Late** renews at 90 %.
  - No rhythm renews under 192 epochs when the lease is longer than that.
- **Renew now.** A button on the screen, and an action on the alert (the `RenewNow` receiver, not exported). It skips
  the rhythm and the backoff, but never the node's one renewal per epoch. Before 192 epochs it first says the renewal
  keeps the lease full and when the next fidelity-earning one opens.
- **Retries.** A refused or unreachable renewal is counted and the node's `message` is kept. It is tried again on a
  one-shot job after 2, 5, 15 and 30 minutes, then hourly, instead of waiting for the hourly job. A sent renewal is read
  back after 4 minutes; one that missed its block is sent again. The screen shows the next try and the last answer.
- **Alerts.** One alert stays while something needs the owner:
  - the lease ended;
  - under 2 h are left while renewing by itself (12 h before the Allow);
  - Allow again after a certificate rotation;
  - three failed tries in a row.

  The alert is on the `alerts` channel at `IMPORTANCE_HIGH`, so it pops up when a condition appears. It carries the
  number of conditions for the launcher badge and is cancelled when they clear. "Renewed" goes on a quiet channel and
  never badges. Android fixes a channel's importance when it is created, so 1.0.2's `lease` channel is deleted rather
  than raised. `tests/test_the_android_app_plans_its_renewals.py` runs `test/LeaseTest.java` against the node's
  constants.

**When the phone pauses the app (1.3.19, 2026-12-27).** A Xiaomi on Android 16 gave the app a turn every hour for five
hours and then none for 21 h 40 min, until the owner opened it; nothing said so. The app now sets an hourly alarm beside
its job (`Wake.java`), times the gap between its turns, and after 6 h without one keeps it in the history, reports it
(`renew`, "paused", with Android's standby bucket and last exit reason) and brings the background-activity card back; after
12 h it also notifies. What the app cannot do is run while the phone withholds every turn (Autostart off, force stop):
the switches in that card are the owner's.

## Changing any of this

- A new class: add its row above, its `Kind` in `apps/nado-renew`, and its branch in `renew_scope`.
- The 80 % trigger and the 30-block margin exist in three places: `static/interface.js` (`maybeRenewLease`,
  `REG_TARGET_MARGIN`; its retry is `RENEW_RETRY_MS`), `apps/nado-renew` (`gap(STANDARD, …)`, `MARGIN`) and the Android
  app (`Plan.STANDARD`, `Renew.MARGIN`). The rhythms and the backoff (`gap`, `BACKOFF_MIN`) are in `apps/nado-renew` and
  `Plan.java`. Change them together. `Plan.MIN_GAP` is `FIDELITY_MIN_GAP_EPOCHS`, and a test holds them equal.
- Regenerate the renewer's vectors after changing what it signs:
  `cd apps/nado-renew && cargo test --release -- --ignored write_vectors`.

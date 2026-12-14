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

When: the wallet and every renewer start at **80 % of the lease** (`maybeRenewLease`, `nado_renew::due`) and retry
5 minutes after a refusal. A lapsed lease is renewed as soon as it is seen. A renewal lands exactly at its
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
`renew-key`, this renewer's own seed, readable by its user only.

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

## Changing any of this

- A new class: add its row above, its `Kind` in `apps/nado-renew`, and its branch in `renew_scope`.
- The 80 % trigger, the 30-block margin and the 5-minute retry exist in three places: `static/interface.js`
  (`maybeRenewLease`, `REG_TARGET_MARGIN`, `RENEW_RETRY_MS`), `apps/nado-renew` (`due`, `MARGIN`, `RETRY_SECS`)
  and the Android app. Change them together.
- Regenerate the renewer's vectors after changing what it signs:
  `cd apps/nado-renew && cargo test --release -- --ignored write_vectors`.

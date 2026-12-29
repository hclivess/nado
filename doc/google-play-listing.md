# Google Play listing text (#263)

The text for the store entry of `com.nadochain.lease`. It says what the app does and what a phone can earn, in the same
words as the README and the website, so a reviewer who follows a link reads the same thing. Not submitted yet.

## Short description

Keep your phone registered with NADO. A registered phone can win block rewards.

## Full description

NADO is a phone-validated blockchain: the devices people already own take part in it, one identity per real device.

This app does one job. It asks your phone's security chip to prove that the phone is a genuine device, and it repeats that proof before the registration runs out, so your phone stays registered without you having to remember it.

WHAT YOUR PHONE EARNS
A registered phone can win block rewards. The winner of each block is drawn at random by the network, and a registered phone also receives a share of the network's presence dividend. Rewards are paid in NADO, a cryptocurrency, to the wallet address you choose. Amounts vary and are not guaranteed. NADO has a market price that can rise or fall.

WHAT YOUR PHONE DOES NOT DO
The app does not mine cryptocurrency. It computes no proof of work, on the phone or anywhere else, and it does not rent out your processor. A renewal takes a moment and then the app is idle until the next one.

YOUR WALLET KEYS STAY IN YOUR WALLET
The app holds a separate key that can only renew this phone's registration. It cannot send, spend or withdraw your coins. You give it that permission once from your NADO wallet, and you can take it back there.

WHAT YOU NEED
- A phone that shipped with Android 13 or later, with a locked bootloader. Some phones that shipped with Android 12 also work. Updating an older phone is not enough. The app tells you if your phone can join.
- A NADO address. Your wallet at get.nadochain.com creates one.

Open source: github.com/hclivess/nado

## The other languages

`apps/nado-android/store/listing.json` holds both texts in the app's 17 languages, under Google's language codes. Change the
English here and there together, then the other sixteen.

## Declarations to make in the Play Console

- Financial features: the app concerns a cryptocurrency, and the phone's owner can earn tokens. Declare both.
- Mining on the device: no. The app computes no proof of work.
- Privacy policy: https://nadochain.com/privacy (website/privacy.html).
- Data safety. Collected, tied to the wallet address, none of it sold or used for advertising:
  - the wallet address and the renewal key's public half (required);
  - a device identifier: SHA-256 of the ANDROID_ID Android gives this app, with the user number (required);
  - the phone's hardware attestation certificate chain (required);
  - failure reports: model, Android and app version, the step and the reason (optional: a switch in the app).
- Shared: a registration, with its certificates and the device identifier, is public on the chain, permanently.
- Deletion: failure reports on request; the chain's record cannot be deleted, by anyone. Say so where the form asks.
- Encrypted in transit: NOT everything. get.nadochain.com is HTTPS; the other nodes the app asks (Relays.java) are plain
  HTTP. What goes there is public data and signed registrations. Answer the form's question with "no".
- No ads, no analytics, no location, no contacts, no health data, not a government app. Audience: adults.
- Sign-in details for the reviewer: no account in the app; it needs a NADO address, which get.nadochain.com makes.

This wording states the facts; Google decides whether they fit its policy.

## Building and uploading

One package name, two signing keys: the first key's phones keep renewing with the website's build, and new phones sign up
with the second key's from block protocol.ANDROID_STORE_KEY_HEIGHT on. apps/nado-android/build.sh makes all three:

| `NADO_APK_FLAVOUR` | file | signed with | updates from |
|---|---|---|---|
| `first` (default) | nado-lease.apk | the first key | get.nadochain.com |
| `site` | nado-app.apk | the store's app signing key | get.nadochain.com |
| `store` | nado-app.aab | the upload key | Google Play |

1. Choose "use your own app signing key" in the console and hand over the store's app signing key with Google's own tool.
   A key Google makes is one the network does not know, and no phone could sign up with it.
2. Turn the console's automatic integrity protection off: it changes the app after the build was checked.
3. Upload the .aab to a closed test. A new personal account needs 12 testers opted in for 14 days before production.
4. Do not open the store version to new phones before the network accepts its key: a sign-up before that block is refused.

## Pictures

`apps/nado-android/store/icon.png` (512x512) and `feature.png` (1024x500) are drawn by `apps/nado-android/store_art.py` from the
launcher icon; run it again after a change to `icon.py`. Phone screenshots are pictures of the real app.

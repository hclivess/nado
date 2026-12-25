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
- Android 8 or newer, on a phone whose security chip carries a certificate the network can check. Some phones do not have one; the app tells you if yours is among them.
- A NADO address. Your wallet at get.nadochain.com creates one.

Open source: github.com/hclivess/nado

## Declarations to make in the Play Console

- Financial features: the app concerns a cryptocurrency, and the phone's owner can earn tokens. Declare both.
- Mining on the device: no. The app computes no proof of work.
- Data safety: the app sends the address, the phone's attestation certificate chain and failure reports (model, Android
  version, the reason) to the network. A registration, with its certificates, is public on the chain.

This wording states the facts; Google decides whether they fit its policy.

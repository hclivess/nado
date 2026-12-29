# PoSEA — Proof of Secure Element Attestation (pronounced "posee"): a registered identity is a real device

Status: DESIGN + phase 0 (2026-09-07). Operator decision: the open lane keeps free entry, no capital
gate, and Sybil resistance must not be automatable. Every per-identity rule so far (sequential work,
probation, per-IP budgets, the ingress identity cap) is linear in identity count, so a farm pays it
1,000 times the same way 1,000 phones would. Measured 2026-09-06: ~1,000 of 1,191 registered identities
belong to two or three operators running browser farms on Linux/Windows servers.

> **Status on betanet-8 (gen 27, 2026-09-25/26).** Every gate named in this document has been removed from the code.
> The rules they switched ON are unconditional from block 1 (cleanup slice 2, 9c6bf717). The savings-lane cap, the
> bond curve, staking pools and the open-lane exclusion never ran on betanet-8 and their code is deleted (slice 1,
> e7a17f00): the savings lane is plain stake, and `pool` / `delegate` / `undelegate` are refused. Sections about
> those mechanisms are kept as the record of what was built and why it was retired. **Status on betanet-9 (gen 28):** no
> gate named in this document remains. `EK_ENROL_ROOTS_AT_HEIGHT` (gen 27, 1400) was deleted after the betanet-9
> reroll: from block 1 a TPM enrolment is judged by the same endorsement roots the kernel verified against, so Intel
> chips whose EK certificate walks to the V2 root can enrol.

The one thing a server cannot fake is genuine hardware's secure element. Four device classes expose it
to a web page through WebAuthn *attestation* — the device creates a non-exportable key in hardware and
returns a statement, signed inside that hardware, that chains to a vendor attestation root:

| class | statement format | hardware | pinned root(s) | one identity per device? |
|---|---|---|---|---|
| Android phone | `android-key` | TEE / StrongBox (locked bootloader) | Google Hardware Attestation roots, Key Attestation CA1 | YES on remotely-provisioned devices (RKP is mandatory for phones that SHIPPED with Android 13+; an update never adds it — measured 2026-12-17: 255 of 323 refused batch samples already ran 12+): x5c[1] is a per-device attestation certificate (≈2-week validity, see below) |
| Windows PC | `tpm` | a physical TPM 2.0 (Windows Hello) | Microsoft TPM Root Certificate Authority 2014 | YES: the AIK certificate is per (TPM, Windows account) |
| (refused) | `packed` | a FIDO2 security key with full attestation (USB, NFC) | that authenticator's own root from the FIDO metadata snapshot | NO: one batch certificate per ≥100k units, so REFUSED since 2026-12-13 (`device_binding_key`) |
| iPhone / iPad / Mac | `apple` | Secure Enclave | Apple WebAuthn Root CA | the format is pinned but **passkeys return no attestation** (`fmt: none`, iOS 16+ / macOS 13+), so Apple devices cannot attest through a web page today — confirmed live 2026-09-07. NOT a FIDO2 key either: `packed` is refused since 2026-12-13 (batch certificate). An Apple user attests with a Ledger/Trezor genuineness key from Chrome on a Mac, or from another device they own (RKP Android, a TPM PC) |

A cloud VM, a desktop browser without hardware, an emulator, a software authenticator, a virtual TPM or a
rooted/unlocked phone cannot produce a valid chain.

**What "one identity per device" can and cannot mean.** Vendors expose no device serial (privacy), so the only
per-device handle is what the chain itself carries: on Android with remote key provisioning the attestation key
certificate `x5c[1]` (subject `O=TEE, CN=<device id>`, issued by `Droid CA3`, ~13-day validity in the live
sample) is unique to the device and reused for every credential it creates until it rotates; on Windows the AIK
certificate is unique to (TPM, account). Apple gives nothing (and gives no attestation at all through passkeys);
FIDO2 keys give a batch certificate shared by ≥100k units. So "no double attestation" is enforceable at the lease
scale for Android-RKP and TPM — bind the device certificate hash to the sender for POSW_LEASE_EPOCHS — and NOT
enforceable for FIDO2 keys or batch-attested (pre-RKP) Android, where the only limit is one physical touch per
identity per lease. That policy line (which classes are accepted at all) is the operator's decision.

**A factory certificate is not always the phone's last word (measured 2026-12-23, 2,917 phone probes on the relay).** A
phone that Google provisions remotely answers with its factory certificate while it holds no provisioned one, and with a
provisioned one again minutes later: six phones refused with the factory certificate were accepted 0.3 to 23 minutes
afterwards. The chain is right to refuse the factory one; the owner only has to wait. The statement says which phones can do
this: attestation version 100 (KeyMint) and up had 2,480 accepted and 213 refused, below 100 (Keymaster) none of 224 was ever
accepted. So the wallet (`androidKeyVersion`) tells the first kind to try again and only the second that it cannot join, and
the NADO app keeps retrying by itself. Some phones at 100 and up were never seen to succeed, so nothing promises that they will.

**Since then (measured 2026-12-13):** the operator drew that line at "bindable only". `device_binding_key` refuses
`packed` (FIDO2 batch keys), Apple statements and batch-attested Android outright, so every class the chain accepts —
TPM (ek / AIK), RKP Android, Ledger, Trezor — is one device per identity, and the "one tap per lease" below no longer
limits anything a binding does not already limit. That is why a renewal may happen with nobody present (doc/renewal.md).

## Why identity at all (operator's argument, 2026-09-08)

Identity management is the only useful weapon against centralisation of rewards. Every per-identity rule — work proof,
waiting time, per-address cap, per-IP budget, probation — is linear in identities, so it binds an honest participant and
a farm equally *per identity*, and a farm makes identities for free. It has been the holy grail of every project that
paid people rather than capital (NANO, Idena, Nyzo, NADO's own earlier per-IP rewards), and each was gamed by identity farming:
NADO's free lane lost ~42 % of emission to ~1,000 farmed identities. Only what a farm cannot copy discriminates:
capital, and a real identity. NADO's identity is a physical secure element bound to one wallet at a time. Without a
real identity, identity farming is what opens the attack vector; with one, the attack costs a device per identity.

## What it proves, and what it does not

- PROVES: this registration was created on a genuine iOS or Android device (model class visible), by a
  key that lives in that device's hardware, over a challenge the chain chose (fresh, unpredictable).
- PROVES on renewal: the same device key signed the new beacon-derived challenge — the phone was present.
- ROOTING IS NOT THE LOOPHOLE. Android key attestation reports the boot state from the secure element
  (bootloader locked, verified boot); the kernel requires TEE/StrongBox security levels, and from
  `ANDROID_KEY_ORIGIN_HEIGHT` consensus also requires `deviceLocked` + `verifiedBootState == Verified` from
  the RootOfTrust field, so unlocked phones are refused (until that height it did NOT read them, and two
  unlocked phones' statements were among the stored samples). From the same height the key description's
  attestationApplicationId must name Google's passkey service or the NADO app, each with its own signing
  certificate: before it, any app on a phone could mint a statement without a tap. A rooted phone is exactly what would automate the tap, and it
  cannot attest.
- DOES NOT prove one identity per device: vendors expose no per-device identifier (privacy). A genuine,
  locked phone can create as many credentials as a HUMAN taps — one tap per identity per lease, since
  WebAuthn requires user activation for every signature and a rooted device cannot attest. That is the
  operator's criterion: the cost is non-automatable human work on genuine hardware, not CPU or capital.
  (History: this held while unbindable classes were accepted. They are refused now — see the note above and
  doc/renewal.md — so the per-device binding, not the tap, is what an identity costs.)

## The classical cryptography attestation depends on (2026-12-09)

Attestation is the one consensus surface that is NOT post-quantum, and it cannot be made so from our side. Written down
after Starknet announced an L1 "secured *only* by hash-based cryptography" (operator 2026-12-09: say it accurately).

**What is classical.** Every attestation format is a chain of signatures made by the device and its maker, in the
algorithms the maker's hardware implements:

| format | device key | maker's chain |
|---|---|---|
| Apple App Attest / passkeys | ECDSA P-256 | ECDSA P-256 / P-384 to Apple's root |
| Android key attestation | ECDSA P-256 or RSA | ECDSA / RSA to Google's roots |
| TPM 2.0 (Windows, Linux) | RSA or ECC (the EK and the AK) | RSA / ECDSA to the TPM vendor's root |
| Trezor | ECDSA P-256 | P-256 root key per model |
| Ledger | secp256k1 | Ledger's issuer key (secp256k1) |

The chain verifies these exactly as the hardware produced them (`native/attest`); it has no choice of algorithm.

**What a break would buy, and what it would not.** An attacker who can forge these signatures (a quantum computer
running Shor's algorithm, or a classical break of ECDSA or RSA) can make the chain believe a device exists. That buys:

- **identities without devices**: device-gated registrations, so presence dividends and referral rewards could be
  diluted by fake identities, exactly the sybil the device gate exists to price;
- **validator seats**, as far as registration gates them (bonding still costs stake).

It does NOT buy anyone's coins. An account's coins move only by its own signature — ML-DSA or SLH-DSA, both
post-quantum — and attestation never signs a transfer. A forged attestation cannot spend, unbond or rotate an existing
account.

**Why we cannot change it.** The keys live in secure elements and TPMs that sign only in what their makers built.
A post-quantum attestation exists only when the hardware vendors ship one. When they do, it is a new format with its own
pinned roots (§"Roots are consensus constants"), gated like any other. Until then the honest statement is the site's:
the device makers' certificates are classical, checked once when a device registers, and a break could fake a device
but never move coins (tests/test_site_claims_match_code.py pins that every language says so).

## Roots are consensus constants

`protocol_roots/*.pem` carry the vendor roots and `protocol.DEVICE_ATTEST_ROOT_FINGERPRINTS` pins their
SHA-256 over DER: Apple WebAuthn Root CA, four Google hardware-attestation roots (2034/2036/2042 and Key
Attestation CA1), Microsoft TPM Root Certificate Authority 2014. `protocol_roots/fido_mds_roots.json` is
a SNAPSHOT of the FIDO Alliance metadata (blob no. 279): the 240 attestation roots of the 332 FIDO2
authenticators with full attestation and no compromise/revocation status, and — the part that matters —
each AAGUID mapped to ITS OWN roots (`DEVICE_ATTEST_FIDO_AAGUID_ROOTS`), so a key from vendor A can never
claim vendor B's identity.

A chain is valid only if it ends at a pinned root; roots are never fetched, never learned from a peer, and
change only through a gated protocol commit (refresh the metadata snapshot the same way). Revocation
lists are not consulted at validation time (non-deterministic); a compromised intermediate or vendor is
handled like a root change, by a commit.

## Transaction shape

`register` gains an optional `device` field:

```
"device": {
  "fmt": "apple" | "android-key",
  "att": <base64 CBOR attestationObject>,        # authData + attStmt (x5c chain, sig)
  "cdj": <base64 clientDataJSON>,                 # type, challenge, origin
  "rp": <relying-party id the wallet was served from>
}
```
(`fmt` is read from the CBOR; the credential id is inside `att`.)

The challenge inside `cdj` MUST equal `blake2b(chain_id || sender || anchor_block_hash || max_block)`,
the same anchor the PoSW already binds, so an attestation cannot be replayed for another identity or
another lease. `origin` must be one of the protocol's accepted wallet origins OR any origin when the
relay is reached over plain http (the relay recipe), because origin is a phishing control, not a Sybil
control — the secure-element chain is the Sybil control.

## Validation (native kernel `native/attest`)

`nado_attest_verify(att, cdj, challenge, roots, rp_ids, now) -> {ok, fmt, aaguid, cred_id, reason, chain,
security_level, root_sha256, tpm_manufacturer}`. Layout: `chain.rs` (chain + signatures), `authdata.rs`
(authenticator data + COSE keys), `tpm.rs` (TPM 2.0 structures), `formats/{apple,android_key,packed,tpm}.rs`.

Common: CBOR shape; authData flags user-present + attested credential; `rpIdHash` ∈ accepted rp ids;
`clientDataJSON.type == webauthn.create` and its `challenge` == the chain's challenge; `x5c` walked to a
pinned root with every link's signature verified using the hash the signed certificate names (ECDSA
P-256 / P-384, RSA PKCS#1 v1.5; SHA-1/256/384/512 — real Google chains mix P-256/SHA-256 leaves with
P-384/SHA-384 intermediates), validity against `now` (the ANCHOR block's timestamp, never wall time),
CA constraints on every non-leaf. The root reached is reported as `root_sha256`.

- `apple`: nonce extension 1.2.840.113635.100.8.2 == sha256(authData || sha256(cdj)); leaf key == credential key.
- `android-key`: attStmt.sig by the leaf key over authData || sha256(cdj); key-description extension
  1.3.6.1.4.1.11129.2.1.17 carries clientDataHash and TrustedEnvironment/StrongBox for both levels
  (from `ANDROID_KEY_ORIGIN_HEIGHT`, read by `ops/device_attest.android_statement_origin`: RootOfTrust
  `deviceLocked` + `verifiedBootState == Verified`, and the attesting app is one of `ANDROID_KEY_APPS`;
  from `ANDROID_STORE_KEY_HEIGHT` also the NADO app under its second, RSA signing key, `ANDROID_STORE_APP`, which signs
  phones up while the app's first key only renews the live binding that already names the sender. The first key stays
  for good: phones that run that version keep renewing without reinstalling).
- `packed`: attStmt.sig by the leaf key (alg from attStmt); leaf X.509 v3, subject OU "Authenticator
  Attestation", not a CA; AAGUID extension 1.3.6.1.4.1.45724.1.1.4 (when present) == authData AAGUID.
  Self-attestation (no x5c) is refused up front.
- `tpm` (ver 2.0): pubArea (TPMT_PUBLIC, RSA or ECC) key == credential key; certInfo is a TPMS_ATTEST of
  type TPM_ST_ATTEST_CERTIFY whose extraData == hash_alg(authData || sha256(cdj)) and whose attested name
  == nameAlg(pubArea); sig over certInfo by the AIK certificate; AIK certificate v3, empty subject, not a
  CA, EKU tcg-kp-AIKCertificate (2.23.133.8.3), SAN directoryName with tcg-at-tpmManufacturer
  (2.23.133.2.1), returned as `tpm_manufacturer`.

Consensus constraints on top of the verdict (`transaction_ops.verify_register_device`): `tpm` only for chains
ending at Microsoft's TPM root and only physical TPM manufacturers (`DEVICE_ATTEST_TPM_MANUFACTURERS`;
Microsoft's own id 4D534654 is the Hyper-V/Azure virtual TPM and is refused); `packed` only for an AAGUID in
the metadata snapshot AND a chain ending at that AAGUID's own root; `apple`/`android-key` a chain ending at a
pinned vendor root.

### Windows Hello is retired (2026-12-16)

The `tpm` class binds on the AIK certificate, and Windows issues one AIK per **Windows account** on a chip, so one PC
with N accounts could hold N identities (and one more through the NADO app's `ek` enrolment of the same chip). From
`TPM_HELLO_SIGNUP_CLOSED_HEIGHT` (701700) a Windows Hello statement is accepted only from a sender already bound to a
Windows Hello device — the same AIK, or a re-issued AIK replacing its own — so the identities that exist keep renewing
and no new one is made; the wallet sends a Windows PC that is not already one to the NADO app (`ek`: one per chip, bound
for life). At the next reroll (`TPM_HELLO_RETIRED_HEIGHT`, dormant on gen 29) the class is refused outright, signature
renewals included. Measured when this shipped: 18 live `tpm` identities, 34 live `ek`. Test:
tests/test_windows_hello_makes_no_new_identity_and_retires_at_the_reroll.py. The sections below describe the class as
it ran, for history and for the identities still renewing with it.

### Windows: the TPM proof decides, not the AAGUID

Below `DEVICE_ATTEST_TPM_ANY_AAGUID_HEIGHT` a `tpm` statement ALSO had to carry the Windows Hello *hardware*
authenticator AAGUID 08987058-cadc-4b81-b6e1-30de50dcbe96, on the belief that the other two Windows Hello
AAGUIDs (9ddd1817… "VBS", 6028b017… "software") mean the key is not in a TPM. **That belief is false.** The
AAGUID names the Hello *flavour*; it says nothing about where the private key lives. `index/device_attest`
holds four statements from one Intel-PTT PC under AAGUID 9ddd1817 that the kernel verifies end to end —
chain to Microsoft TPM Root CA 2014, manufacturer 494E5443 (INTC), a `TPM_ST_ATTEST_CERTIFY` over the
credential's own pubArea — and every one was refused with "not the Windows Hello hardware authenticator"
while the wallet told the owner to disable Credential Guard.

What actually proves hardware is the certify: `TPM2_Certify` only signs the *name* of an object loaded in
that TPM, the kernel checks `attested.name == name(pubArea)` and `pubArea ==` the credential key, and the AIK
that signed it was issued by Microsoft's AIK CA only after a real endorsement key. A Hello key that is
genuinely software-only cannot produce this at all — Windows returns fmt `none`, which the format check
refuses anyway. Binding is unaffected: `device_binding_key` hashes the AIK certificate (one per physical TPM
per Windows account) whatever AAGUID the credential carries.

### A password manager, not the device, answers the ceremony

`fmt: "none"` does not always mean the device failed to attest — often nothing on the device was asked. Chrome on
Windows routes a `authenticatorAttachment: "platform"` request to **Google Password Manager**, which syncs its
passkeys and attests nothing. Every sample we hold from a passkey manager is `none`, without exception:

| AAGUID | provider | samples | with attestation |
|---|---|---|---|
| `ea9b8d66…` | Google Password Manager | 38 | 0 |
| `fbfc3007…` | Apple Passwords | 53 | 0 |
| `d3452668…` | Microsoft Password Manager | 24 | 0 |
| `d548826e…` | Bitwarden | 10 | 0 |

WebAuthn gives a site **no** way to say "not the password manager": `residentKey: "discouraged"` does not stop a
manager that only makes discoverable credentials, and `hints: ["client-device"]` only biases away from hybrid and
roaming keys. So the wallet cannot prevent this — it detects it (`PASSKEY_MANAGERS` in interface.js) and tells the
owner to use Edge, or to pick "Save another way" → Windows Hello in Chrome's own dialog. Getting this wrong is
expensive: the owner is otherwise sent to the AIK guide below and runs `certreq` forever on a TPM that was never
asked. Route on the AAGUID — all three Windows Hello ids mean the AIK guide, anything else means the manager guide.

**A Windows PC that answers with fmt `none` almost never has a BIOS or VBS problem** — it has no AIK
certificate. Windows fetches one from Microsoft's AIK CA silently when the Hello PIN is created, so a PC that
was offline, proxied or on a filtered network at that moment answers without attestation forever. The fix is
`certreq -enrollaik -config ""` in a Command Prompt (look for `EnrollStatus(1): Enrolled` / `EnrollDone`),
then removing and re-creating the Hello PIN while online. The wallet's `device.guide.winAik` says exactly
this; VBS is step 4, not step 1.

If `certreq` returns **404**, that is Microsoft's AIK CA saying it has no authority for this TPM. Read
`Get-TpmEndorsementKeyInfo -Hash Sha256` before concluding anything:

- `ManufacturerCertificates` **empty** — the chip never got an endorsement certificate; that PC cannot attest.
- `ManufacturerCertificates` **present** and still 404 — the case actually observed (2026-09-10): an Intel PTT on
  Alder Lake with a factory EK certificate (`TPMManufacturer=id:494E5443`, `TPMModel=ADL`, issuer
  `CN=CSME ADL PTT 01SVN`, valid 2021→2050) and **`AdditionalCertificates : {}`** — the issuing chain above the
  EK certificate is not on the machine. Microsoft names its AIK CAs after the *Intel issuing CA's* key id (the
  working machine in the same household enrolled through `INTC-KeyId-ea950d98…`, i.e.
  `CN=www.intel.com, OU=ODCA 2 CSME P_ADL 00002983 Issuing CA`), so without that chain there is no CA to enrol
  against. The OEM's BIOS + Intel ME/CSME firmware package is what re-provisions it.

Never clear the TPM to chase either case: it destroys BitLocker recovery material and restores no chain.

Pure Rust (`ciborium`, `x509-parser`, `p256`, `p384`, `rsa`, `sha1`/`sha2`), no network, deterministic,
bound through ctypes (`ops/attest_native.py`, no Python fallback). Tests: openssl-built chains for all
four formats with negatives for every constraint (tests/test_device_attest_kernel.py,
test_device_attest_formats_pc.py), the consensus rule (test_device_attest_rule.py), and a REAL Android
phone's statement as a vector (tests/vectors/, test_device_attest_real_vector.py).

## Consensus rule (gated: `DEVICE_ATTEST_HEIGHT`)

From the gate height (`transaction_ops.verify_register_device`, called from the register branch):
- EVERY register tx — entry or renewal — must carry a valid `device` attestation over the anchor-bound
  challenge, or it is invalid. Presence (a recert within the lease) therefore implies attestation, and
  the dividend weight derivation needs no new state.
- Identities registered before the gate keep their lease until it expires; their next renewal must attest.
- Same-credential binding across renewals (`cid`) is phase 2: phase 1 accepts any genuine device per
  renewal, so a user who changes phones is never locked out.

## Wallet

`navigator.credentials.create({publicKey: {challenge, rp, user, pubKeyCredParams: [ES256, RS256],
authenticatorSelection: {residentKey: "discouraged", userVerification: "preferred"}, attestation: "direct"}})`
at every registration/renewal — no attachment restriction, so the browser offers the platform
authenticator (phone secure element, Windows Hello TPM) or a plugged-in security key. One tap per lease
(36 h). The setup step attests right after the key is stored, the Wallet page shows what the device
proved.

**A failed sign-up or renewal reports itself.** The wallet posts the address, the step, the reason, the device model and
the name of the kept statement to `POST /signup_report` on the node that serves it, and posts again when a later attempt is
accepted; a report made offline waits and is sent later. `ops/signup_reports.py` holds the kept fields and the size bound.
Settings has the switch (on by default). To see one user's history:
`python3 -m ops.signup_reports /srv/nado-home/nado/index/signup_reports <address>`.

## What the reroll retires (operator decision 2026-09-07: "remove any other redundant measures")

Every one of these existed to make identities expensive without a device proof; with one, they are
redundant, and each is a barrier or a cap on honest newcomers:

- the sequential-work registration proof (PoSW) and its difficulty machinery (flood multiplier, entry
  multiplier, the 14-day baseline): the attestation challenge already binds the anchor block;
- the per-IP entry budget and the per-IP identity cap at ingress (`allow_registration`, `allow_identity`):
  identities now cost devices, not IPs, and IP keys penalise CGNAT households;
- probation (no dividend before the first timely renewal): it existed against mint-and-discard identities,
  which now each cost a device tap. The dividend curve is therefore ONE clean line over every fidelity level,
  `min(fidelity, 15)` (`DIVIDEND_WEIGHT_CAP_V2`): the first lease pays weight 1, no level is skipped, and the open-lane draw weight is the
  plain 2..10 floor+bonus curve from the first lease (`protocol.dividend_weight`, `mining_ops.open_shares`;
  pinned by tests/test_sybil_rules.py and tests/test_dividend_rules.py);
- the generation-24 gate constants (`POSW_ENTRY_COUNT_HEIGHT`, `DIV_CARRY_METER_EPOCH`) — gate hygiene.

Kept: the fidelity ramp (a continuity reward, not a Sybil brake), the bond unlock delay, the lease itself,
the lane split.

## Account state

Nothing is written to the account: from the gate every register tx is attested, so "present at epoch E"
(a recert within the lease, from the recert history) already implies "attested", and the epoch weight
derivation stays replayable from the recert index alone. The wallet shows the attestation from the tx.

## One device, one identity (`DEVICE_BIND_HEIGHT`, 2026-09-07)

The point of attestation: "using one device to attest 100,000 wallets must be impossible". A tap alone does not
give that — on a genuine, unrooted Android `adb input tap` automates the tap. The device CERTIFICATE does:

- `ops/device_attest.device_binding_key(device)` → `android-key:sha256(x5c[1])` (the device's remotely-provisioned
  attestation-key certificate; a certificate valid longer than `DEVICE_BIND_MAX_CERT_SECS` = 90 days is a shared
  batch certificate and the statement is REFUSED) or `tpm:sha256(x5c[0])` (the AIK certificate). `packed`, `apple`
  and anything else are refused: they carry no per-device certificate, so the property cannot be enforced for them.
- From `ANDROID_APP_DEVICE_HEIGHT` a statement made by the NADO app binds on the PHONE, not on x5c[1]:
  `android-key:sha256("nado/android-device/v1\0" ‖ dev)`, where `dev` (64 hex) is sha256 of the app's Android ID, which
  the app writes into its client data beside `"user": 0`. The client data's sha256 is the attestation challenge the
  hardware signs, and the app is pinned (package and signer) on a locked, verified-boot phone, so both fields are the
  app's own word. The Android ID is one per phone in the main user and survives a reinstall; an attestation certificate
  is assigned per app user (work profile, secure folder, second space), so it was never one per phone. The app vouches
  from the main user only and says so in the others (`mainProfile`). Google's passkey service keeps the certificate key
  — it signs nobody up. A bound identity moves onto the phone key on its next renewal with no tap (`renew_scope` takes
  the first such statement while its certificate is still the bound one).
- Consensus table `devbind` (kv_ops): key → (address, recert epoch). Written by `apply_register` from the gate,
  journaled in `devbind_revert` and restored exactly on rollback; snapshot-carried and in the state root.
- Rule (`transaction_ops`, register branch, after the kernel verdict, at the block's own height): if the key is
  bound to a DIFFERENT sender and `epoch < bound_epoch + POSW_LEASE_EPOCHS`, the tx is invalid — "this device already
  vouches for another identity until epoch N". The same sender renews freely; after the lease the device may move.
- Gate hygiene: `DEVICE_BIND_HEIGHT` is a height ahead of the fleet's adoption on the live betanet-7 chain
  (registrations below it carry no binding and replay unchanged); it becomes 1 at the next reroll.
- `DEVICE_BIND_STRICT_HEIGHT` (review 2026-09-07, two confirmed holes): the kernel's CBOR keeps the FIRST of
  duplicate map keys and the consensus Python parser kept the LAST, so one statement could verify as chain A and
  bind as chain B — from this height the consensus parser refuses duplicate keys (`cbor_decode(strict=True)`, used
  identically by validation and apply). And because the binding is checked against parent state, N senders could
  bind one device inside one block — from this height a register tx also occupies the in-block uniqueness key
  `("devbind", key)` (`reserved_uniqueness_keys`, consumed by assembly and verification alike; the gate is the tx's
  `max_block`, which is the landing height of a register). Both become 1 at the next reroll.

What this bounds: one Android device (per ~2-week certificate rotation, which is far longer than a lease) or one
Windows account on one TPM holds ONE open-lane identity at a time. Tests: tests/test_device_binding.py (real
Android chain binds on x5c[1]; batch/packed/apple refused; apply/revert symmetry; the rule's arithmetic).

### The binding key is the certificate's SIGNED part (`DEVICE_BIND_CANONICAL_HEIGHT` = 19800, 2026-09-27)

Until this gate the binding key was `sha256` of the certificate's **raw bytes**, but the native kernel parses the DER
and ignores anything after it. So the same chip's certificate with different junk appended verified every time and
hashed to a new key every time: **one device, unlimited identities**. Reported by the 2026-09-25 audit and fixed
2026-09-27. A scan of every register statement on betanet-8 before the gate found none that used it.

From the gate:
- The key is `sha256(TBSCertificate)` (`ops/device_attest.cert_signed_part`): exactly the bytes the issuer signed.
  They can't change without breaking the signature, and nothing outside them (junk, a re-encoded outer length, the
  signature's own encoding) changes the key.
- A certificate with any byte after its DER structure is refused.
- **Switch-over:** a device bound before the gate sits in the table under its raw-bytes key, which the canonical key
  doesn't match. Apply therefore also looks up that legacy key; if it backs another identity, that identity is evicted
  and the legacy row removed, exactly as an instant move would. The switch gives no device a second identity. The
  legacy row has its own rollback journal record (`<address>|legacy`) and is restored exactly.

Validation, the one-device-per-block key and apply derive the key at the same height with the same flag.
Test: `tests/test_one_device_one_identity.py`.

## Hardware wallets: `trezor` and `ledger` (2026-09-07)

A hardware wallet's FIDO2 mode is refused (batch certificate), but both vendors also expose a PER-DEVICE key
certified at the factory through their own genuineness protocol — exactly what one-device-one-identity binds. The
wallet speaks those protocols directly from the browser (`static/hwattest.js`, Chrome / Edge / Brave on a
computer) and packs the result into the same `{att, cdj, rp}` envelope: a CBOR attestationObject with `fmt`
`trezor` or `ledger`, `clientDataJSON.type = "nado.hw"`, the usual anchor-bound challenge. The hardware wallet
vouches for the wallet address; it never holds the NADO key.

| | Trezor Safe 3 / 5 / 7 | Ledger Nano S / S Plus / X, Stax, Flex |
|---|---|---|
| transport | WebUSB, protocol v1 (`?##` framing) | WebHID, channel 0x0101 / tag 0x05 |
| protocol | `AuthenticateDevice{challenge}` → `AuthenticityProof` (trezorlib.authentication) | secure-channel genuineness handshake (ledgerblue.checkGenuine): E0 04 / 50 / 51 / 52 |
| what is signed | `compact_size(19) ‖ "AuthenticateDevice:" ‖ compact_size(32) ‖ challenge`, ECDSA P-256/SHA-256 by the secure element's per-device key | cert0: issuer over `0x02 ‖ header ‖ devicePub`; cert1: device key over `0x12 ‖ deviceNonce ‖ hostNonce ‖ ephemeralPub`, secp256k1/SHA-256, with `hostNonce = challenge[0..8]` |
| chain / root | X.509 device cert (CN `<model> …`; a subject serialNumber is NOT guaranteed — the first real Safe statement had none, `DEVICE_ATTEST_TREZOR_SERIAL_OPTIONAL_HEIGHT`) → Trezor CA → signed by a bare P-256 ROOT KEY per model, pinned in `DEVICE_ATTEST_TREZOR_ROOTS` | device key certified by Ledger's ISSUER key, pinned in `DEVICE_ATTEST_LEDGER_ISSUER_KEYS` |
| the tap | the device asks for confirmation on screen | the device asks to allow the "unsafe manager" (our self-signed host certificate) |
| binding key | `trezor:sha256(device certificate)` | `ledger:sha256(device public key)` |
| refused | Trezor One / Model T (no secure element: no chain, kernel refuses the CN) | firmware without secure channel v2 |

Kernel: `formats/trezor.rs`, `formats/ledger.rs`; the vendor keys travel in the roots blob as tagged entries
(`0x01‖SEC1` P-256, `0x02‖SEC1` secp256k1) and certificate walks skip them. Consensus (`verify_register_device`):
a `trezor` root must be one of the pinned keys of the model the certificate names; a `ledger` root must be the
pinned issuer. Tests: tests/test_device_attest_hw.py (synthetic devices with negatives for every check). The
first REAL statements from a Nano S and a Safe are captured through the wallet pre-flight (`/device_attest_probe`)
and become vectors before either is called supported.

## Attesting a node (`ops/node_attest`, 2026-09-07)

A headless node has no secure element and nobody to tap, so from gen 25 it never auto-registers; a node with no
bond earned nothing. Its OPERATOR attests it instead, at the same price every participant pays: one tap per lease.

Why the statement travels through a relay: WebAuthn runs only on an HTTPS page, a fresh node has no TLS, so the
phone can neither open the node's wallet nor post to it (mixed content). The challenge binds only (chain id,
sender, anchor block hash, max_block) — nothing node-specific — so the wallet on ANY HTTPS relay attests for the
node's address and drops the statement there:

1. Wallet, Wallet page, *Attest a node you run*: paste the node's address; the wallet picks `max_block = tip +
   margin`, fetches the anchor block, calls `attestDevice(nodeAddress, anchorHash, maxBlock)` (the same function
   and challenge derivation as its own registration) and `POST /node_attest_drop {sender, max_block, device}`.
2. Relay: shape-checks and keeps the drop in memory until `max_block` passes the tip (bounded, rate-limited),
   forwards it ONE hop to its peers (`hop: 1` is never re-forwarded).
3. Node (peer loop, every 20 s, only while it wants a lease — no lease, or `FIDELITY_MIN_GAP_EPOCHS` since the
   last recert): `GET /node_attest_pickup?sender=<own address>` on its peers, then `construct_register_tx(keydict,
   max_block, device=...)`, signs, merges through the normal mempool validation (kernel included) and gossips.
   `GET /node_attest_status` shows the lease state and whether a drop is waiting.

Nobody else can use a drop: the register tx must be signed by the sender's key, and the attestation is bound to
that sender, anchor and max_block. A stranger dropping a valid statement for someone else's node only spends
their own device's lease on that node's behalf. The node's own registrations land in the identity log with ip `self`.

The same path serves ANY wallet without a bindable device of its own (Linux, Mac, iPhone): the wallet sets
`attestVia = "remote"`, the poll loop reads `/node_attest_pickup?sender=<own address>` on its relay, and the first
statement whose `max_block` is still ahead is wrapped in the wallet's own signed register tx and submitted through the
kept-tx path. The attesting device is the one bound (`devbind`), so it still holds one identity per lease; the wallet
that receives the statement is the sender the kernel verified the challenge for.

## Binding modes: leased and permanent (`DEVICE_BIND_PERMANENT_HEIGHT`, 2026-09-07)

Operator decision (2026-09-07): a hardware wallet attests ONCE and stays bound; a phone or a TPM keeps renewing
with a statement; the wallet shows which of the two it is before the tap; a permanently bound device can be moved
to another account without the old account's key.

### Why two modes

The binding key is only as durable as the certificate behind it, and that differs per class:

| class | binding key | the key changes when |
|---|---|---|
| `ledger` | sha256(factory device public key) | never — provisioned in the secure element at the factory |
| `trezor` | sha256(per-device certificate) | never — issued at the factory |
| `tpm` | sha256(AIK certificate) | a new Windows account is created, or the TPM is cleared |
| `android-key` | sha256(remotely-provisioned attestation certificate) | the OS rotates it (≈ 2 weeks in the live sample, ≤ 90 days by rule), or a factory reset |
| `ek` | the chip's vendor-certified endorsement identity (helper enrolment, doc/tpm-attestation-without-a-ca.md) | never — burned in at manufacture; a TPM clear keeps it |

A binding that outlives its key is worthless: after every rotation the same phone looks like a new device and
could bind a fresh identity while the old binding still stands. That is why the leased classes must
RE-ATTEST: a lease shorter than the fastest rotation means one device holds at most one identity at any moment,
and the renewal statement is the proof that the same key is still the one bound. For a factory-fixed key the
lease adds nothing — the device cannot become another device — so it binds once, for life.

`DEVICE_BIND_PERMANENT_CLASSES = {ledger, trezor}`; every other bindable class is leased. Height-gated
(`DEVICE_BIND_PERMANENT_HEIGHT`) on the live chain; becomes 1 at the next reroll.

**`ek` joins the permanent classes at `DEVICE_BIND_PERMANENT_EK_HEIGHT` (operator decision 2026-09-14).** The helper
enrolment binds on the endorsement key, which is as factory-fixed as a Ledger's device key, yet the class was leased:
every helper-enrolled identity had to run the helper again each lease to produce a fresh certify, and a browser wallet
that could not reach the chip fell back to a Windows Hello prompt the chip could never answer. From the gate a register
carrying an `ek` statement binds for life (`permanent_classes_at(height)` is what validation and apply consult, so
earlier blocks replay under the old set) and the identity renews without a statement exactly like a hardware wallet;
the wallet hides the helper download for it and the node poller renews it on its own. An identity bound before the
gate stays leased until its next statement, because only a statement writes the account's `devkey` reverse index that
a statement-free renewal is checked against — one more helper run after the gate, then never again. The WebAuthn `tpm`
class stays leased: its AIK is per Windows account and a binding that outlived that key would let one PC bind an
identity per account.

What this does not weaken: the binding is to the chip, and a rebind by anyone who holds the chip evicts the old
identity instantly, as for every class. What it changes: an enrolled chip in a drawer keeps its identity alive without
the helper, which is the same trade the operator accepted for a Ledger in a drawer.

### Consensus state

- `devbind` rows gain a third element: `[address, epoch, mode]`, `mode ∈ {"lease", "perm"}`. Rows written before
  the gate are two elements and decode as `lease`. `epoch` is the epoch of the LAST STATEMENT that bound the
  device — statement-free renewals never touch it (see rebinding).
- The account doc of a permanently bound identity carries `devkey` (the device key string). It is the reverse
  index a statement-free renewal needs (given the sender, which row must point back at it) and is consensus
  state like every other account field: deterministic, in the root, snapshot-carried.
- `devbind_revert` records grow to `[key, prev_address, prev_epoch, prev_mode, prev_sender_devkey]`; legacy
  three-element records decode with `prev_mode = lease`, `prev_sender_devkey = None`. Rollback restores the row
  (or deletes it) AND the sender's `devkey` (or deletes it) — the exact inverse, as always.

### The register rule from the gate

A `register` tx is one of two shapes:

1. **With a statement** (`device` present) — verified by the kernel as before, then bound:
   - leased class: the existing rule (a different sender is refused while `epoch_now < bound_epoch + POSW_LEASE_EPOCHS`).
   - permanent class: the same cooldown rule decides whether the device may MOVE (below), and on success the
     row is written with `mode = perm` and the sender's `devkey` is set. An identity that already has a live
     permanent device (its `devkey` row points back at it) is refused a SECOND permanent device: one hardware
     wallet per identity; a replaced or lost hardware wallet means a new account (or the old device rebinding).
   - the in-block uniqueness key `("devbind", key)` is occupied as before.
2. **Without a statement** (`device` absent) — accepted ONLY when the sender's account has `devkey` and
   `devbind[devkey] == (sender, *, perm)`. This is the hardware identity's presence renewal: it records the
   recert, moves the lease and earns fidelity exactly like a statement renewal, and writes NOTHING to `devbind`.
   The wallet signs it with the account key alone — no cable, no tap; the presence loop sends it while the page
   is open. Before the gate, or for any other sender, a statement-free register is invalid ("Missing device
   attestation").

### Rebinding: instant, by eviction (`DEVICE_REBIND_INSTANT_HEIGHT`, 2026-09-07 evening)

A rebind is shape 1 from a NEW sender with a statement from an already-bound device. It needs no signature from the
old account — a lost key, a sold Ledger and a wallet migration all look the same to the chain. From
`DEVICE_REBIND_INSTANT_HEIGHT` it is legal in ANY block, because the move EVICTS the identity the device leaves:

- apply writes an eviction row for the old address (`devbind` key `evict:<address>`, a list of
  `[evict_epoch, voided_recert_epoch]`) naming the recert epoch it voids; the row is consensus state in the existing
  `devbind` DB (no new DB, so pre-gate roots are untouched) and is journaled/restored on rollback like every write;
- presence, in BOTH readers — `get_open_registry` (live) and `dividend_ops.present_at_epoch` (the epoch-weight
  reconstruction a fraud proof replays) — requires a recert strictly newer than the newest voided one at or before the
  epoch being computed. The evicted identity is out of the producer draw and out of the epoch's weights from the block
  of the move, and back the moment it registers again (with any device).
- so at every instant exactly one identity is backed by the device; hopping A→B→C earns nothing — each hop kills the
  previous identity and the new one starts at fidelity 1. Whoever holds the device wins immediately: a borrowed Ledger
  evicts its owner's wallet the moment it is rebound. The device is the identity.

Before the gate the old rule stands and replays unchanged: a different sender was refused for `POSW_LEASE_EPOCHS`
after the device's last statement (the "cooldown"), because without eviction a move left the old lease running.
Leased classes (phone, TPM) get the same instant move: their old identity is evicted the same way.

### Wallet and node

- `/get_account` returns `devbind: {mode, cls, live}` next to `devkey`, so the wallet knows before any prompt
  whether this identity renews for free. The identity card shows the mode as its own line ("Bound for life to
  this Ledger" / "Leased — renews every 36 h with a statement from this phone").
- A wallet whose identity is live-permanent renews without opening any prompt (automatic and manual path alike).
- Before submitting a hardware statement the wallet asks the relay (`POST /devbind_lookup {att}`) what the
  device currently vouches for; if it is another account it says so and asks for an explicit confirmation
  ("this Ledger vouches for another account — rebind it here? The other account stops collecting"), or reports the
  cooldown end when the device moved less than a lease ago.
- A node attested by a hardware wallet (the drop path) becomes permanent too: the operator attests once; the
  node's poller renews statement-free while its `devbind` row is live. `/node_attest_status` reports `bind_mode`.
- The identity log records `bind: lease|perm|renew` per register so the audit tool can tell the three apart.

### What this does NOT change

Presence semantics (the 36 h lease, `FIDELITY_MIN_GAP_EPOCHS`, `dividend_weight = min(fidelity, 15)`), the
open-lane draw, the one-register-per-epoch rule, the strict CBOR parse and the in-block uniqueness key. A
permanent identity that stops renewing lapses like any other; the binding stays, so when it returns it renews
without a statement.

## Leases per class, signature renewals, fidelity by time (`LEASE_V2_EPOCH`, 2026-09-14)

Operator decision (2026-09-14): renewals were too frequent for the classes whose device key never rotates. One epoch
gate, `LEASE_V2_EPOCH` (epoch 1600 = block 96 000 on gen 25; epoch 0 on a reroll), keyed on the recert's epoch.

### Why per class

| class | lease | renewal | why |
|---|---|---|---|
| `android-key` | 36 h | a statement (tap + attestation) | the attestation certificate rotates (~13 days measured, ≤ 90 by rule); after a rotation the phone is a new device key and the old binding stays live until its lease ends, so one phone holds two identities for `lease / rotation` of the time — 12 % at 36 h, 54 % at 7 days. No stable identifier survives the rotation from a browser. |
| `tpm` (Windows Hello) | 7 days | a **signature** by the bound credential (Hello confirmation, no attestation) | the AIK is per Windows account and does not rotate |
| `ledger`, `trezor`, `ek` | 7 days | a bare register (no prompt) | permanent bindings, unchanged renewal path |

`protocol.LEASE_EPOCHS_BY_CLASS`, `LEASE_EPOCHS_MAX = 1680`, `LEASE_ASSERT_CLASSES = {tpm}`.

### Consensus state

- **The grant is written down.** A recert at epoch E writes `lease:<address>:<E>` → `[lease_epochs]` in the `devbind`
  DB (no new sub-DB; the eviction/enrolment trick). Presence at any epoch is `E − last_recert < lease_of(last_recert)`;
  a recert with no row (pre-gate) reads as `POSW_LEASE_EPOCHS`, which is exactly the old rule, so every historical epoch
  reconstructs unchanged. Both readers — `get_open_registry` (live) and `dividend_ops.present_at_epoch` (the fraud-proof
  replay) — use `kv_ops.lease_of`; `tests/test_lease_v2.py` drives a history across the gate through both.
- **Continuity** for the fidelity ramp is judged by the previous recert's own grant (a 6-day gap is continuous under a
  7-day grant, a lapse under a 36-hour one).
- **Fidelity measures time, not taps.** From the gate `fidelity_step` pays `FIDELITY_GAIN × (gap // FIDELITY_MIN_GAP_EPOCHS)`
  per continuous recert: a weekly renewal earns 8, a 36-hour one still earns 1 — the same rate per day of presence for
  every class. A lapse still halves. Live apply and the replay call the one function with the recert's epoch.
- **`devkey` for every class, `devcred` for WebAuthn statements.** A statement at/after the gate stamps the account with
  the device handle (every class) and the credential's COSE public key (from the statement's own authenticator data, so
  every node derives the identical bytes). The previous values ride in the recert journal (`hb_revert` fields) and a
  rollback restores or deletes both. This is what the retired `DEVICE_BIND_DEVKEY_ALL` gate wanted, at a height the
  fleet was uniform for.
- **Signature renewal** (`transaction_ops.verify_register_assertion`): a `register` whose `device` is `{ad, cdj, sig,
  rp}` — a WebAuthn assertion (`navigator.credentials.get`) over the same anchor-bound challenge as a statement. Valid
  iff the sender's `devkey` class is in `LEASE_ASSERT_CLASSES`, `devbind[devkey]` still points at the sender, the account
  holds `devcred`, and the kernel (`nado_attest_assert`: rpIdHash, user presence, `webauthn.get`, challenge, ES256 /
  RS256 over `authData ‖ sha256(clientDataJSON)`) verifies. Binds nothing, refreshes no statement epoch, occupies no
  device key in a block. Not for `android-key`: an assertion window longer than its lease would hold the old binding
  alive past the rotation.
- **Retention and lookback** grow with the longest lease: `recert_history_epochs(epoch)` (15 000 → 55 000 at the gate)
  and `saturation_lookback_at(epoch)`, which reaches `(FIDELITY_CAP + 1) × LEASE_EPOCHS_MAX` only once that much post-gate
  history can exist, so the exec node's "history pruned?" guard refuses nothing the day the leases lengthen.

### Wallet

`/status` carries `lease_epochs_by_class`; `/get_account` carries `devbind.lease_epochs` (the grant of this identity's
latest recert), `lease_epochs_next` and `assert_ok`. Every countdown, renewal trigger and sentence reads the identity's
own grant (`leaseEpochsOf(acc)`); no screen names a fixed number except as a per-class fact. A Windows Hello identity
whose statement landed after the gate renews with a Hello confirmation and no attestation prompt (`assertCredential`,
the credential id kept beside the wallet at `create()`); any failure falls back to a full statement. An identity bound
before the gate has no grant, no `devkey` and no `devcred` until its next statement: one more tap, then the new terms.

## Savings-lane cap per attested device (`BOND_DEVICE_CAP_HEIGHT`, 2026-09-07) — attested-only until block 16150

> Superseded in part on 2026-09-08 evening: from `BOND_ATTEST_OPTIONAL_HEIGHT` the device lease is no longer required
> for the bonded draw (next section). The curve stays.

Operator decision: "cap the PoS acceleration at 1,000 NADO per attested device; if savings-lane nodes are online, one
attestation should be enough for them (has to be a unique device)."

The old bond cap (1,000 NADO per KEY, removed 2026-08-25) never bound a whale — a second key restored linear weight.
A cap per DEVICE is different in kind: the device is the one thing a farm cannot mint, and `devbind` already holds
one identity per device. So from `BOND_DEVICE_CAP_HEIGHT` the bonded PRODUCER draw runs over
`mining_ops.bonded_producer_registry`:

- an identity is in it only while ATTESTED — present in the open registry as of the same parent state, i.e. it holds
  a live device lease (every lease is a statement, or a statement-free renewal of a permanent binding);
- its stake counts at most `BOND_DEVICE_CAP` (1,000 NADO → 100 shares at `B_MIN`);
- unattested stake weighs ZERO in the draw. Anything softer is dodged by splitting keys.
- LIVENESS: if no attested bonded identity exists at all, the draw falls back to the whole registry, uncapped —
  the same rule as the tenure ramp's fallback. The cap protects an attested set; it must never stall a bonded slot.

**The curve (`BOND_WEIGHT_CURVE_HEIGHT`, 2026-09-08, chosen by simulation).** The cliff `min(stake, 1,000)` became a knee
and a bounded tail: knee = max(1,000 NADO, 5 % of the OTHER attested devices' stake) — a device's own stake never lifts
its own knee — and above it weight = K·(1.5 − 0.5·K/stake), continuous with slope 1 at the knee, saturating at 1.5·K.
Simulated with the chain's own draw over the live lane plus a single 50,000 NADO device, the same split over 20
devices, a 40-phone farm and a 100-device lane: caps relative to the lane's TOTAL let a whale lift its own cap (53 % of
blocks), median-relative caps handed the farm 60 %, the hybrid holds the single whale at ~24 %, keeps the farm at its
stake share, moves the honest lane by ~2 points, and at scale holds the biggest device to ~7 % of blocks while 85 % of
stake still counts. Pools are no longer bounded by 1,000: a pool's `max` is its operator's choice (up to
`POOL_MAX_TOTAL`), its weight is the curve of own + delegated stake, so a full pool pays each delegator less per coin
and capital spreads to emptier pools by itself. `/mining_status` reports `my_bonded_effective` and `bond_knee`.

What it does NOT touch: `total_bonded_shares` (fork-choice weight), the FFG/settlement quorum and the duty committee
stay uncapped and attestation-free — finality never depends on how many devices exist. The tenure ramp applies on top
of the capped shares. `/mining_status` mirrors the draw (`bond_cap_active`, `bonded_producing`, `my_bonded_raw`,
`bond_device_cap`), and the wallet's Wallet page says whether the stake counts.

Consequence at the gate on betanet-7: every bonded identity without an open-lane lease (the relay fleet included)
stops being drawn for bonded slots until its operator attests it (Wallet → *Attest another wallet or node*; a Ledger
or Trezor does it once for life, a phone or TPM every 36 h). With a hardware wallet: bond, attest once, and the node
keeps producing on its own with up to 1,000 NADO counting.

## Bonded lane without a device (`BOND_ATTEST_OPTIONAL_HEIGHT` = 16150, 2026-09-08 evening)

Operator decision after users asked to reconsider the requirement: "lets drop the requirement for the bonded lane, we
have the knee rule. gate it close, make sure it is autodeployed on reroll." The numbers that decided it, on the live
lane at block 15,669 (46 bonded keys, 6,385 NADO, producing weight 3,887 after the curve):

| | keys | NADO |
|---|---|---|
| producing on an attested device | 15 | 2,097 own |
| delegated to a pool | 18 | 3,057 |
| idle (no device, not delegated) | 13 | 1,231 (19 %) |

Dropping the requirement: a solo device owner 11.6 % → 7.0 % of bonded blocks, a delegator 4.6 % → 5.5 % (pooled
stake stops being curved), an idle key 0 → 5.8 %. Against one holder joining the lane (share of bonded blocks):

| stake | attested-only, 1 device | 5 devices | 20 devices | no requirement |
|---|---|---|---|---|
| 10,000 | 27 % | 62 % | 72 % | 61 % |
| 50,000 | 22 % | 75 % | 91 % | 89 % |
| 500,000 | 22 % | 97 % | 99 % | 99 % |

Two to three devices reached 50 % at any stake above 10,000 NADO — the requirement stopped a one-phone whale and
nothing else, because every per-device rule is linear in devices and the "5 % of the others" knee let a whale's own
second device lift the first one's knee. Capital is the Sybil resistance of a bonded lane; the device does its work on
the free lane and the dividend, which this decision does not touch.

- **Rule**: from the gate `bonded_producer_registry` no longer filters by the open registry; every non-delegating
  bonded identity is a candidate on the knee/tail curve (`bond_knee` now reads "the other producing identities").
  Delegators still ride their pool. The liveness fallback is moot. Leases, statement-free renewals, evictions, the
  open-lane exclusion for stakers and the dividend are untouched — an attested staker earns both.
- **Gate**: `BOND_ATTEST_OPTIONAL_HEIGHT = 16150 if CHAIN_GENERATION == 25 else 1` — keyed on the generation, so the
  next reroll ships it from genesis with no edit. Blocks before the gate replay the attested-only draw.
- **Wallet**: `/mining_status.bond_attest_required` (False from the gate); the Wallet page's savings line says "no
  device needed", the Overview's Savings cartouche and the pool panel likewise; the pool panel shows the solo yield
  next to each pool's "≈ per 100 NADO" so delegating is a visible comparison, not a requirement.
- **Pools** stay as a feature; above the knee a pool pays each coin at most what solo pays.
- **Tests**: `tests/test_bond_device_cap.py` (deleted with the code, e7a17f00) pinned the slot before the gate (attested-only) and the slot at it.

## The knee removed (`BOND_CURVE_RETIRE_HEIGHT` = 19400, 2026-09-09)

Operator decision: "just remove the knee now... no gating." With free keys every per-wallet curve is undone by splitting
at the knee (marginal weight falls below 1 exactly there, a fresh wallet's first coin counts 1), so the curve shaped
nobody's weight — no identity was above 1,000 NADO — and only taxed the uninformed while inviting wallet sprawl. A
taper from 10 NADO would make 10-NADO wallets the optimal size and grow the registry with every serious holder's
script. From the gate `bonded_producer_registry` returns the raw registry: weight = stake. The height is *now* rather
than a window because nobody was above the knee, so nodes updating minutes apart draw identically; the constant exists
only so blocks 11800-16900, drawn with the curve while pools sat above the knee, still replay. Keyed on the
generation: plain stake from genesis at the next reroll. `/mining_status`: `bond_plain` True, `bond_knee` 0,
`bond_cap_active` False. Tests: `tests/test_bond_device_cap.py` §5 (deleted with the code, e7a17f00).

## Apple devices

Not an accepted class (decision 2026-09-07). Passkeys carry no attestation. Apple's App Attest bridge was built,
verified end to end against a real iPad statement (a Swift Playgrounds build — Apple attests without a paid team) and
withdrawn the same evening: its statement carries no per-device certificate (one CA for every iPhone), so one-key-per-
device would rest on app code, and a jailbroken checkm8-class iPhone would farm identities the chain cannot see. No block
ever carried one; everything was removed from the tree (git history: `apps/nado-attest-ios`, `doc/apple-app-attest.md`).
Apple users take part via a hardware wallet on a Mac, or attest from another device.

## Staking pools (`POOL_HEIGHT`, 2026-09-07 night) — RETIRED at `POOL_RETIRE_HEIGHT` = 16900 (2026-09-08 night)

> Operator decision: "retire delegation, we can revive it if we ever need to, we have git." With the bonded lane
> device-free, a pool paid a delegator at most solo yield minus a fee (nadochain.com's delegators at 51 % of solo, ninja
> pool's at 79 %). From the gate `bonded_producer_registry` ignores `pool_to`/`pooled` (everyone solo, no action needed),
> `_pool_split` returns the whole producer cut, and the three pool transactions are refused. Account fields stay as dead
> state. Gate keyed on the generation: never live at the next reroll. Tests: `tests/test_pool_retire.py` (deleted with the code, e7a17f00). The section
> below is kept as the record of the feature.


Operator decision after the Mac complaints ("no way to continue collecting"): capital without a device may RENT a device.
A holder points their bonded stake at an attested identity; the pool produces with own + delegated stake under the
same per-device cap, and the chain splits every win at apply. Nothing about the Sybil surface changes — every unit of
producing weight still sits on one real attested device with the 1,000 NADO cap; a whale still needs one device per
1,000 NADO, only now it may be someone else's, for a fee, and that trade-off was accepted knowingly.

- **Transactions** (fee-exempt, zero amount, one per sender per block): `pool` — the sender's terms
  `{fee_bps 0..10000, open 0|1, min >= B_MIN, max <= POOL_MAX_TOTAL (100 M NADO; the cap of 1,000 went with the curve
  at BOND_WEIGHT_CURVE_HEIGHT), label <= 32 ASCII}`; `delegate {to}` — the sender's stake produces through `to` (must be
  an open pool with bonded stake, not itself delegating, with room under `max` and fewer than `POOL_MAX_MEMBERS` = 1,000
  members; the sender must hold >= `min`); `undelegate`. A delegator cannot run a pool.
- **Closing**: `pool {close: 1}` removes the terms and releases every delegator (their `pool_to` cleared) in that block,
  journaled and reverted exactly; the operator's own stake keeps producing alone. Terms change with another `pool` tx.
- **State**: schemaless account fields — the pool's `pool_fee_bps/pool_open/pool_min/pool_max/pool_label/pool_members`
  (sorted list), the delegator's `pool_to`. Consensus (in the root); every change journals its exact previous values
  by txid in the node-local `pool_revert` DB and rollback restores them.
- **Registry**: `bonded_pool_map` reads `bonded` and `pool_to` from the account bytes in one pass; each entry carries
  `pooled` (stake delegated into it). `total_bonded_shares` (fork weight, FFG) keeps reading each account's OWN
  `bonded` — pooling moves producer weight only. `bonded_producer_registry`: a delegator has no weight of its own; a
  pool weighs `bond_weight(own + pooled, knee)` (the cliff `min(·, BOND_DEVICE_CAP)` before the curve gate), attested only.
- **Reward**: when a pool wins a bonded block, `reward_ops._pool_split` pays the delegators
  `producer_cut * pooled // total` minus the pool's fee, pro rata by stake in sorted-address order (deterministic
  rounding), IN THAT BLOCK; the pool keeps its own share + fee + dust. The split is journaled per height and reverted
  integer-for-integer. Below the gate, or with nothing delegated, the whole cut is the producer's (byte-identical).
- **Wallet**: the Stake card's "Staking pools" panel — my status, the picker (open, attested pools, cheapest first, room,
  member count), Delegate / Undelegate, and "Run a pool" with fee, name, min, max, open. `GET /pools` lists them.

## Lanes per device, dividend per device (`OPEN_LANE_EXCLUDE_BONDED_HEIGHT`, 2026-09-08) — exclusion RETIRED at 29900

> Operator decision 2026-09-09 ("ok let stakers back in"): `OPEN_LANE_EXCLUDE_RETIRE_HEIGHT` = 29900 (no exclusion at
> all at the next reroll). The rule was per ACCOUNT and free keys void it — a staker keeps the device wallet under the
> threshold and parks the surplus in a second, device-less account; raising the threshold only changes how much surplus
> moves. It also punished saving: an attested device with no stake earned ~1.38 NADO/day from the open lane, and its
> **first** 10 NADO bonded cut that to ~0.14 (break-even ~100 NADO). The dilution it protected against (the open
> draw's total weight roughly doubling, 22 → 46 at the time) arrives anyway once splitting is understood, so the rule
> only taxed the users who did not think of it. From the gate the open draw is the whole attested set again: one
> device, one slot, capital-free 2..10 by fidelity, `devbind` still one identity per device, `OPEN_BPS` untouched.
> `OPEN_LANE_EXCLUDE_BONDED_EPOCH` keeps its separate meaning (the fidelity gradient). Tests: the retirement pins in
> `tests/test_open_lane_exclusion.py` (deleted with the code, e7a17f00). The section below is the record of the original rule.


Operator decisions: (1) "exclude >10 NADO participants from the free lane" — an attested identity with `bonded >= B_MIN` is
not drawn for OPEN slots from the gate (`mining_ops.open_lane_draw_registry`); it produces in the bonded lane. Per
device, so no second free-lane wallet without a second device. The attested set (`get_open_registry`) is unchanged and
still gates the bonded producer cap and statement-free renewals; the registry entries carry `bonded` for the draw
filter. (2) "the dividend remains clickable", "available for everyone" — the presence dividend's membership, accrual
and claim are untouched: every attested device is weighted by fidelity. (3) "improve the gradient" —
`dividend_weight = min(fidelity, 15)` from `DIVIDEND_WEIGHT_CAP_V2_EPOCH` (30 before), gated inside the one function
both the live commit and the fraud-proof replay call.

## No kind of device takes more than two thirds (`DEVICE_KIND_CAP_HEIGHT`, 2026-12-25, #270)

One device is one identity, so a farm of ten thousand phones is ten thousand honest identities. From epoch 13970 the
heaviest **kind** of device (phone, computer, hardware wallet, anything else) holds at most two thirds of an epoch's
dividend weight and of the open-lane draw, once fifty identities of other kinds take part (a little more below that). `mining_ops.share_limited` is the only reading of the rule.

- **It names nobody.** One formula over whatever kinds are present; swapping the labels swaps the answer. A kind is what
  the device is, never whose certificate vouches for it.
- **A maximum, not a quota.** A kind under the limit is paid the same integers as before. No registration is refused, and
  a member of the limited kind still earns its part of the two thirds.
- **The kept part grows with the others.** With `n` identities of the other kinds, `min(n, 50) / 150` of the weight is
  kept for them: a third from fifty on. One rare device is never handed more than 1/150 by the rule.
- **One kind alone is not cut**, so a network of one kind keeps working.

On 2026-12-25 it cut nobody: computers held 60 % of the dividend, phones 28 %, hardware wallets 12 %.

**What it does not do.** A farm that buys several kinds passes under it. When one kind is farmed, honest owners of that
kind are squeezed into the two thirds with the farm, and whoever holds the other kinds is paid better. It says nothing
about finality, settlement or the bonded lane: those are stake.

The weights now depend on the device an identity held when the epoch closed, so a finished epoch is read from the row
its boundary block committed (`epochw:`) and never rebuilt. `/device_stats` → `kinds` gives each kind's share as paid;
`/daily_stats` keeps the live devices per kind for every day.

## No certificate group takes more than a third (`DEVICE_GROUP_CAP_HEIGHT`, 2026-12-26, #270)

The limit per kind still let ten thousand phones of one maker hold the phones' whole two thirds. From epoch 14050 the
devices one maker's key vouches for hold about a third at most of the same two weights. `mining_ops.share_limited` applies
it first, then the limit per kind.

| device | its group |
|---|---|
| phone | the hash of its maker's boot key, out of the verified key certificate (`boot:…`) |
| computer | the manufacturer its chip's certificate names (`tpm:494E5443` is Intel), the same for Windows Hello and the app |
| Ledger, Trezor | the vendor |

- **The issuer is no use as a group.** Every admitted phone's chain ends in the same Google authority, so grouping by issuer
  would make one group of all Android phones. The boot key tells the makers apart.
- **The group is stamped by the statement** (the account field `devgrp`, from the gate). A phone's fills in at its next renewal,
  within about 36 hours. A chip enrolled before the gate keeps no record of its maker and has none until it is enrolled again.
- **Unknown is a group of its own.** Such an identity is never cut by this rule and counts among the others.
- **At most two groups can be over a third**, so at most two are cut. With fewer than fifty others the ceiling eases, as
  for kinds, and one group alone is not cut.

Measured on the registrations of 2026-12-26 it cuts nobody: the largest phone maker held 16 % of the dividend, Intel chips
18 % and Infineon 11 % (24 % came from chips whose maker is not on record). Ten thousand phones of one maker added to them would hold 99 % without a rule, 67 %
under the limit per kind, 33 % under this one.

**What it does not do.** A farm that buys from three makers passes under it. One maker may use several boot keys, one per
model line, and then counts as several groups. `/device_stats` → `groups` gives each known group's share as paid.

## Gates and the next reroll

Every gate in this document was written `<live height> if CHAIN_GENERATION == 25 else <1|0>` (protocol.py, "GATE
LEDGER"), so the betanet-8 reroll carried them without an edit: the device rules landed at block 1, and the retired
ones (`BOND_DEVICE_CAP_HEIGHT`, `BOND_WEIGHT_CURVE_HEIGHT`, `POOL_HEIGHT`, `OPEN_LANE_EXCLUDE_BONDED_HEIGHT`) at 0 —
never on. The follow-up cleanup is DONE: the never-on code is deleted (e7a17f00) and every block-1 gate is inlined
(9c6bf717). New gates on this chain are keyed `== 28`; the gen-27 gates, `EK_ENROL_ROOTS_AT_HEIGHT` included, were deleted after the betanet-9 reroll. Procedure and the full ledger: [doc/reroll.md](reroll.md);
pinned by `tests/test_gate_reroll_transfer.py`.

## Phases

0. (this commit) Design; wallet "Verify device" capture; relay `/device_attest_probe` that parses the
   statement and logs fmt / AAGUID / chain subjects, so real phone samples exist before anything is
   gated. No consensus change.
1. (shipped, gate at 0) `native/attest` kernel with pinned roots (apple + android-key, ECDSA P-256 and
   RSA links, Apple nonce, Android key description + security levels), `device` field validation behind
   `DEVICE_ATTEST_HEIGHT` at the anchor block's timestamp, wallet attaches the attestation to every
   registration where a platform authenticator exists, fleet updater builds the crate.
2. Renewal re-attestation over the beacon challenge (reachability), device class in /mining_status
   and the network panel ("phones", not "participants").

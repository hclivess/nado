# Attesting a TPM without a certificate authority

**Status: LIVE. The core was proven end to end against a real TPM 2.0 (2026-09-10); the enrolment transactions,
the challenger draw (pool v2 from block 100000), `/tpm_enrolment`, `/tpm_duty` and the pinned vendor roots
(`protocol_roots/ek/`) are in consensus (`ops/tpm_enrol.py`, `ops/transaction_ops.py`, `ops/account_ops.py`).**

This is how a machine proves it holds a genuine, vendor-certified TPM — without Microsoft, and without anyone
holding a signing key that could mint identities.

## The problem it solves

26.8% of every device-attestation attempt on this chain is a Windows PC whose TPM is healthy and whose Windows
Hello returns nothing. Measured over 664 samples:

| | share |
|---|---|
| works today (phone / hardware wallet) | 47.9% |
| **Windows Hello refuses to attest** | **26.8%** |
| user-fixable (a password manager took the ceremony) | 18.8% |
| works today (Windows Hello attests) | 6.5% |

The dominant cause is that Microsoft's AIK service has no certificate authority registered for the chip's
KeyId and answers HTTP 404 — `The authority "<vendor>-keyid-….microsoftaik.azure.net" does not exist`.
Microsoft has confirmed this as service-side, with KeyIds unregisterable by end users and no supported way to
change their trust database. No client-side change fixes it. On Linux the situation is simpler and worse:
there is no Windows Hello and no AIK service at all, so there has never been a path.

Those machines are not short of evidence. They carry a **vendor-signed endorsement certificate** — AMD's
chains to `CN=AMDTPM`, Intel's through the CSME EICAs the chip keeps in its own NV. The hardware proof exists
and is verifiable without Microsoft. What is missing is one statement: *this attestation key lives in that
certified chip*.

## Why the obvious shortcuts do not work

**"Create the attestation key as a child of the endorsement key and have it certify its own creation."**
Tried and retracted 2026-09-11, in a single day, for two independent reasons. It is forgeable: nothing
vendor-signed reaches the key doing the signing, so `parentName` is a claim inside a blob signed by the
claimant, and a software RSA key passes every check with no TPM at all
(`tests/test_certify_creation_is_forgeable.py`). And the hardware refuses it: an AMD firmware TPM
answers `TPM2_Create` under the endorsement key with `TPM_RC_HANDLE`, rejecting the parent handle before
authorisation is even evaluated. See `doc/tpm-attestation-architecture-review.md`.

**"Just send the EK certificate."** It is public data — anyone who has seen a machine's certificate can copy
it. And the endorsement key **cannot sign**: `Key Usage: critical, Key Encipherment`, no `digitalSignature`.
TCG defines it as a restricted decryption key. A WebAuthn `tpm` statement requires `certInfo` to be signed by
the key in `x5c[0]`, so an EK certificate can never occupy that slot.

**"Derive the challenge from chain data, so it needs no round trip."** Anything every node can recompute, the
client can recompute too. The proof would prove nothing.

Proving possession of a decrypt-only key has exactly one shape: send it something only it can decrypt and see
it come back. That is `TPM2_ActivateCredential`, and it is inherently interactive — which is why TCG invented
the AIK-plus-Privacy-CA model, and why Microsoft runs the service that is failing.

## The construction

A CA turns the interactive proof into a durable artifact by signing it. That works, and it is expensive: a
long-lived key able to assert any endorsement identity is a key able to mint identities, guarded forever.

There is a cheaper way, using machinery this chain already runs for RANDAO. **`TPM2_MakeCredential`'s
credentialBlob is deterministic in (seed, name, secret)** — only the OAEP-wrapped seed is randomised, and no
verifier needs that half. Measured: two calls with the same seed produce an identical blob and different
encrypted seeds. So a challenge issued once can be **replayed by everyone afterwards**.

```
1. challenger  seals secret S under seed R:  blob = make_credential(EKpub, aikName, S, seed=R)
2. client      TPM2_ActivateCredential -> recovers S          (only possible inside the chip)
               publishes H(S)                                  <- commitment
3. challenger  reveals (S, R)
4. every node  recomputes the blob from (S, R), checks it equals the published blob,
               and checks the commitment is to that S          <- verify_credential_reveal()
```

The client can only learn `S` by holding the chip, and must commit **before** the reveal, so it cannot read
the answer off the chain. **Nothing is signed and no key persists** — nothing to steal, rotate or guard, and
no node holds minting power.

### The residual attack, and the shape of the fix

A challenger could privately leak `S` so a client commits without a TPM. Therefore there must be **several
independent challengers**, with the client required to recover every one of their secrets. Forgery then needs
all of them to collude — a property consensus can observe, rather than a key someone promises to protect.

## What binds an identity

**The endorsement key, never an attestation key we accept.** A chip holds unlimited AIKs; binding to one would
hand a single machine an identity per enrolment. The endorsement identity (`ek_identity`, returned by `native/attest`'s `ek::verify_ek` through
`ops/attest_native.verify_ek`) derives from the endorsement key's own
SubjectPublicKeyInfo. Enrol ten AIKs and they collapse to one identity.

Regenerating the endorsement seed to fake a new chip changes the EK, and the vendor's certificate no longer
matches it — so it cannot enrol at all.

## What is checked, and why each check is load-bearing

`ek::verify_ek` (`native/attest/src/ek.rs`, called through `ops/attest_native.verify_ek`) — the vendor signature is the entire basis for trusting hardware. Refuses a certificate
that is not `tcg-kp-EKCertificate`, that is a CA, or that claims signing capability. Client-supplied
intermediates are a routing hint; only pinned roots are trust input.

`validate_aik_pub_area()` — we are about to vouch for a public area the client chose. Certify an
**unrestricted** signing key and that chip can afterwards sign anything the host asks, including a forged
`TPMS_ATTEST` for a key that never lived in the TPM. Required: `restricted`, `sign`, not `decrypt`,
`fixedTPM`/`fixedParent` (else duplicable to another chip), `sensitiveDataOrigin` (else the private half could
have been imported), and a real signing scheme rather than `TPM_ALG_NULL`.

## Verified end to end

Against swtpm, driving our own command bytes and our own challenger:

```
EK        pubArea 314 B          TCG EK Credential Profile L-1 template derives
AIK       pubArea 280 B          restricted RSASSA/SHA-256 signing key derives
challenge credentialBlob 70 B    our MakeCredential, accepted by a real TPM
activate  recovered the sealed secret — EK and AIK proven to share a chip
replay    an independent node re-derived the challenge: VERIFIED
certify   extraData carries our challenge — the binding the verifier checks
```

**What this does not prove:** that particular silicon behaves the same. swtpm accepts templates a vendor fTPM
may reject and carries no endorsement certificate at all.

## Honest limits

- **Automation removes an ongoing cost.** WebAuthn needs a human tap per lease; this needs none, which is
  required for headless nodes and also means a farm's chips cost nothing to keep running. Identity *count* is
  unchanged — one chip, one identity — but the Sybil question collapses onto the price of a chip.
- **Which roots we pin is the real dial.** Discrete TPM modules are ~£15; a CPU-vendor fTPM implies a whole
  machine at ~£150. Pinning CPU vendors only is reversible in the widening direction and not the other way.
- **We inherit AMD's and Intel's factories.** Mis-issuance or a leaked vendor CA lands on us. The same trust
  already extended to the Google and Apple roots we pin.
- **Attestation proves authorisation, not presence.** The chip authorises an identity at registration and
  renewal; collecting happens wherever the wallet is. True of the phone path too.

## Real vendor certificates are not strict DER — so EK parsing is in Rust

Python `cryptography` **refuses to parse a real AMD endorsement certificate**:
`ParseError { kind: EncodedDefault, ["Certificate::tbs_cert", "TbsCertificate::raw_extensions", 1,
"Extension::critical"] }` — AMD encodes `critical: FALSE` explicitly where strict DER requires it omitted.
openssl accepts it. Real vendor certificates are not strictly DER, so EK parsing runs in a lenient parser:
`x509-parser` in `native/attest` (`ek::verify_ek`), never in Python.

## Where the code is

| | |
|---|---|
| `ops/tpm_aik.py` | KDFa, MakeCredential, commit-reveal, AIK attribute validation, TPM2_Certify verification |
| `native/attest/src/ek.rs`, `ops/attest_native.py` | the EK certificate chain to the pinned roots, the endorsement identity |
| `ops/tpm_enrol.py` | enrolment records, the commit-then-draw challenger set, faults |
| `apps/nado-tpm-attest/src/tpm.rs` | TPM 2.0 commands, platform-independent |
| `apps/nado-tpm-attest/src/tbs.rs` | Windows transport |
| `apps/nado-tpm-attest/src/devtpm.rs` | Linux transport (`/dev/tpmrm0`) |
| `protocol_roots/ek/` | vendor endorsement roots |
| `tests/test_tpm_aik.py`, `apps/nado-tpm-attest/tests/` | including the swtpm end-to-end |

## The challenger draw is resampleable, and that is the weak point (2026-09-11)

"Forgery needs all the drawn challengers to collude" is only half the property. The other half is **being
drawn**, and an attacker can retry that.

An unproven record can be superseded once its window elapses (`ops/transaction_ops.py`), and a supersede
re-publishes at a new height, so the challenger set is redrawn against the duty senders and beacon as of
THAT height. There is no cap on how many times. An attacker who controls some bonded nodes therefore does
not need to be lucky once — they resample every 180 blocks, about 20 minutes, until a draw seats only
their own nodes, and then forge.

Simulated against the live weights (13 candidates, duty-tx counts, weighted draw without replacement,
k = 3), with the attacker running extra nodes at the median participant's weight:

| attacker nodes | share of draw weight | P(forge) per window | expected time to forge |
|---|---|---|---|
| 3 | 25.5 % | 0.53 % | ~64 h |
| 4 | 31.4 % | 1.54 % | ~22 h |
| 5 | 36.4 % | 2.91 % | ~12 h |
| 7 | 44.4 % | 6.59 % | ~5 h |

The bond is not burned, so this is a rental cost rather than a loss. Each success mints one identity per
endorsement certificate held — and endorsement certificates are public and copyable, which the
one-open-enrolment-per-chip bound limits but does not prevent, so a harvested set of certificates becomes a
slow identity faucet at roughly one per grind.

**The tension is that resampling is also the liveness fix.** Superseding an expired record is exactly how a
chip escapes a draw containing nodes on old code — the thing that blocked every enrolment on 2026-09-11.
Removing the redraw restores grinding resistance and reintroduces the wedge. Any fix has to buy one without
selling the other. Candidates, none analysed and none shipped:

- keep the FIRST draw for an enrol_id across supersedes, and re-draw only the slots that did not answer;
- make each supersede cost an escalating fee, so grinding pays super-linearly while one honest retry is cheap;
- raise k, or draw from a set that grows with the network (the table above is dominated by n = 13);
- require the set to be fixed at a height the publisher cannot choose.

The numbers shrink fast as the candidate set grows: the same attacker share against a few hundred bonded
nodes is a different problem. This is a small-network weakness, which is precisely when it is cheapest to
exploit and least likely to be noticed.

## The draw was also grindable offline, and that was worse (2026-09-27)

The table above prices an attacker who takes one draw per window. The draw allowed far more than that. It
was `challenger_set(enrol_id, pool, epoch_beacon(epoch of the enrol))`, and both non-pool inputs were in the
client's hands when it built the enrol:

- `enrol_id = H(chain, ek_identity, aik_name)`, and `aik_name = H(public area)`. The public area is the
  client's own bytes — `authPolicy` is free (validate_aik_pub_area reads only its length) and the modulus is
  any key — so with one software key every candidate costs one SHA-256 and a few blake2b. No keygen, no TPM: once all three
  challengers collude they hand over `S`, and the attacker certifies later under a software key whose
  public area it chose.
- `epoch_beacon(E)` is anchored on block `(E-1)*60` plus RANDAO reveals that close at `E*60 - 46`, so it is
  fixed ~45 blocks BEFORE epoch E starts and stays fixed for all 60 of its blocks: ~105 blocks (~12 min) of
  lead in which the whole draw is computable offline.

So an attacker with pool share `p` spread over >= 3 bonded accounts tries ~`1/P` public areas, where
`P ~= p^3` (exactly, successive weighted sampling), and lands the winner in the same epoch. At the table's
3-node row (P = 0.53 %) that is ~190 hashes; with three weight-1 accounts against a pool of total weight
700 it is ~6 x 10^7 — seconds to minutes in native code, well inside the lead. The grind turns "all k
collude with probability P" into "all k collude whenever the attacker has k accounts in the pool", on the
first attempt, for every endorsement certificate it holds.

**Commit, then draw** (gen 27's `TPM_DRAW_UNGRINDABLE_HEIGHT`; the gate was deleted and the rule holds from block 1;
`ops/tpm_enrol.py`). An
enrolment opened at `h` in epoch `E` is drawn from:

| input | value | why the client cannot aim it |
|---|---|---|
| key | the endorsement identity | fixed per chip by manufacture; the enrolment id, the AIK and every tx field are out |
| weights | `_tpm_pool(h)` — the pool as of the enrol block | frozen before the dice exist, so joining the pool after seeing them buys nothing |
| dice | `epoch_beacon(E + 2)` | its anchor `(E+1)*60` is strictly after `h`, so it did not exist when the enrol was signed |

The record is written with an empty set; `/tpm_enrolment` serves the set the chain will enforce (or k
placeholders before the draw epoch, which is what keeps the shipped helper waiting instead of committing to
nothing); the first `tpm_challenge` from block `(E+2)*60` on materialises the set into the record, and
commit, reveal and register read a written set exactly as before. Exact weighted sampling without replacement
means a pool with k weighted members always seats k, so the enrol is checked against the pool up front.

**Retries still work, and still resample.** A record lives the draw wait (61..120 blocks) plus the usual 180,
and a supersede after that lands in a later draw epoch with fresh dice and a re-read pool. That keeps the
liveness escape of 2026-09-11 and leaves exactly the per-window rates in the table above — the offline
grind is gone, the resampling weakness is not, and the candidates listed there still apply to it.

What the dice still depend on: the anchor block's hash (every node assembles it from the mempool, so a
participant can try to steer it with its own transactions and its effect on the state root, as it could for
producer selection) and RANDAO reveals (one bit of withholding per revealer). That is the chain's standard
beacon quality, and far from the free, offline, unbounded grind it replaces.

## Challenger pool v2: online stake, k = 5, misses excluded (2026-10-06)

Every enrolment is a **v2 record** (`tpm_enrol.is_v2`: it carries `k`) — from block 100000 on gen 28 (`TPM_POOL_V2_HEIGHT`),
from block 1 since gen 29 (the gate was inlined in G9). The legacy draw above answers only mempool admission on a genesis tip.

| | v2 rule | where |
|---|---|---|
| eligible | bonded >= `B_MIN` at the enrol block, AND an FFG duty tx in >= `TPM_POOL_PRESENCE_MIN` (50) DISTINCT epochs of the 100 the proven window covers, AND not excluded | `transaction_ops.tpm_pool_v2`, `_duty_presence` |
| weight | `bonded // B_MIN` — a seat costs the stake it stands for, not a duty count a thin account can accrue | same |
| snapshot | the record stores `pool` (sorted `[address, weight]`), `k` = `DEVICE_ATTEST_EK_CHALLENGERS_V2` (5) and `missed`; the draw reads them and never recomputes | `account_ops.apply_tpm_enrol_tx`, `tpm_drawn_challengers` |
| refusal | the enrol is refused unless that pool seats 5 | validation, `pool_can_seat` |
| exclusion | a drawn challenger that left a v2 record `open` without its challenge, or `commit` without its reveal, is out of every v2 pool for `TPM_MISS_EXCLUDE_BLOCKS` (one day) from that record's expiry | `_tpm_excluded`, `tpm_enrol.faults` |

**Who is NOT at fault.** A record whose challengers all challenged and whose client never committed faults nobody
(the client walked away). Neither does a commit that landed within `TPM_REVEAL_GRACE` blocks of expiry: the commit is
the client's message, and a client holding a copied certificate could otherwise collect five honest challenges, commit
in the last block, and get five honest validators excluded for a day at no cost. A snapshot that could not seat k
(stake moved inside the enrol block between validation and apply) was never anyone's duty either.

**The retry carries the miss.** A chip retries with the same attestation key, so its retry has the same enrolment
id and overwrites the expired record in place — exactly when the miss matters. Apply therefore copies the faults
of the superseded record into the new one (`missed`, `[expiry, address]`, pruned to the exclusion window), and the
exclusion scan reads both. This also keeps validation (parent state) and apply (mid-block, after a supersede in the
same block) in agreement.

**Wallets can be drawn.** Online stake includes a wallet that bonds and lands its duties, and a drawn wallet that
does not answer is excluded like a node. `GET /tpm_duty?address=` lists what an address owes — `{"tip", "duties":
[{"id", "action": "challenge"|"reveal", "ekpub", "name", "min_block", "max_block"}]}` — with the node loop's own
bounds (`transaction_ops.tpm_duty_bounds`). `/tpm_enrolment` states `k` and `v2` for every record.

**A fresh chain waits 50 epochs** (~5.4 h at 6.5 s) before anyone has the presence to be eligible, so no v2
enrolment can open in that time. It self-heals without any enrolment happening (duties alone earn presence); there
is no fallback pool, by design — a fallback is the cheap seat this rule removes.

## The two proof shapes are not symmetric

There is ONE consensus entry point for granting an attested identity — `verify_register_device`, called
unconditionally in `ops/transaction_ops.py` from the `register` branch of `validate_transaction`, which
runs in mempool admission AND in `validate_transactions_in_block`. Everything funnels through it, including
`ops/node_attest.py`.

Inside, `is_ek_device` dispatches into two shapes that differ in WHEN the vendor chain is proved:

- **WebAuthn family** (android-key, tpm, packed, apple, trezor, ledger): the full certificate chain is
  re-walked to a pinned root on every node at every register. The proof is self-contained in the
  transaction.
- **CA-free EK**: the EK cannot sign, so the vendor chain is verified during enrolment
  (in `ops/transaction_ops.py`, and again in the apply path, `account_ops.apply_tpm_enrol_tx`) and the verdict is
  CERTIFIED INTO CONSENSUS STATE as the enrolment record. Register then asserts `state == "proven"` and
  checks a fresh `TPM2_Certify` against the stored `rec["pub"]`.

So the EK path is only as strong as the rules that wrote the record — which is why the draw weakness above
is load-bearing in a way it is not for the phone path.

Advisory call sites verify chains and grant nothing: the enrolment pre-flight in `nado.py` (two
`attest_native.verify_ek` calls) and the challenger loop in `loops/tpm_duties.py`. They stamp `now` from the local
tip's `block_timestamp` (falling back to `time.time()`), where consensus uses agreed time at the anchor height
(`transaction_ops`'s certificate clock) — deliberate for a pre-flight check, but it means an advisory verdict can disagree with consensus
near a certificate's expiry, which reads to a user as "the wallet said yes and the chain said no".

## Why every EK enrolment stalled at 1/3 (2026-09-11)

Every EK enrolment attempted on mainnet stalled at 1/3 answered challengers. The chip, the client, the
four-message protocol and the challenger loop were all correct: a drawn challenger on current code
sealed a credential to real AMD silicon within minutes of the landing-window clamp shipping.

**A first diagnosis of this was wrong and is recorded here so it is not repeated.** Measuring which
duty senders answered `/status` on port 9173 showed 4 of 14 reachable, and that was read as "the other
ten are phone wallets with no HTTP surface". Both halves were false:

- A challenger answers by **publishing a transaction**, not by serving HTTP. Unreachable on :9173 says
  nothing about whether an address can answer a challenge. Reachability was never the property.
- All 14 duty senders carry a bond (12.7 to 400 NADO, `registered: 1`). The comment on
  `_recent_producers` was right: a browser wallet cannot produce a `duty` transaction, so the candidate
  set contains no phones at all. Our own node simply knows only 5 peers, and peer reachability was
  mistaken for network composition.

The candidate pool is therefore sound. What differs between the 14 is **code version**: the two
challengers drawn for the stalled record land duty transactions every window but have never posted a
`tpm_challenge`, while every node confirmed on the current commit answers when drawn. That makes the
observed failure a rollout state, not a defect in the draw.

The real design weakness the episode exposes is narrower: **the draw has no tolerance for a drawn
candidate that does not answer.** All `DEVICE_ATTEST_EK_CHALLENGERS` must respond or the enrolment
expires, so any node on older code that gets drawn kills that attempt outright. Over-drawing (select
n > k and accept the first k answers) would remove the dependency on fleet uniformity, but it weakens
the security argument in a way that must be quantified before it is proposed: forgery currently
requires every drawn challenger to collude, whereas under over-draw it requires only k of n, and an
attacker's nodes answer instantly while honest ones lag. That trade is not yet analysed and nothing
should ship on it.

Two facts worth keeping regardless:

- **AK rotation and the per-chip bound contradict each other.** Rotating the attestation key to escape a
  stalled draw mints a new `enrol_id`, which the one-open-enrolment-per-chip bound refuses while a live
  record stands (HTTP 403, "this chip already has an enrolment in progress"). Retry cadence is the
  enrolment window (~180 blocks), not `STALL_POLLS`.
- **Measure the property, not a proxy for it.** The draw's evolution (bonded stake, then block
  producers, then duty senders) was each scored by address coverage; the first diagnosis above scored
  HTTP reachability. Neither is "can this node answer a challenge".

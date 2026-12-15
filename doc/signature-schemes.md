# User-selectable signature schemes

Status: **built 2026-10-25, dormant on generation 28, live from block 1 on generation 29** (`SIG_SCHEMES_HEIGHT`,
inlined in G9: the rule holds from block 1). The operator asked for it on 2026-10-25: *"i would like multiple (pluggable) scheme options for NADO ...
let users pick"*. It supersedes the design in ROADMAP.md Track G (2026-08-10), which predates format-2 addresses.

## What a user gets

Every account can sign with one of these schemes, all post-quantum and all final NIST standards:

| scheme | standard | public key | signature | fee floor | why pick it |
|---|---|---|---|---|---|
| **ML-DSA-44** (absent `alg`) | FIPS 204 | 1,312 B | 2,420 B | x1 | smallest (before `SIG_EVERYWHERE_HEIGHT` also the only scheme for mining and messaging) |
| ML-DSA-65 | FIPS 204 | 1,952 B | 3,309 B | x2 | NIST category 3 instead of 2 |
| ML-DSA-87 | FIPS 204 | 2,592 B | 4,627 B | x2 | NIST category 5 |
| SLH-DSA-SHA2-128s | FIPS 205 | 32 B | 7,856 B | x3 | hash-based: it survives a break of lattice cryptography, which ML-DSA does not — but signing takes ~8 s in the browser |
| SLH-DSA-SHA2-128f | FIPS 205 | 32 B | 17,088 B | x7 | hash-based like 128s, signing in ~0.3 s; from `SLHDSA128F_HEIGHT` (see below) |

**FN-DSA-512 (Falcon)** is built and tested (native/pqsig, id 4) but **not offered**. FIPS 206 is still a draft, and its
key encodings, message pre-hashing and domain separation may change. The operator chose on 2026-10-25 to build the plugin
now and switch it on once FIPS 206 is final. No user should hold a key in a pre-standard format.

Turning it on means three things:
1. Add `"fndsa512"` to `SIG_SCHEMES_OFFERED`. This is a consensus change, so it ships as a gated release.
2. Check `fn-dsa` against NIST's FIPS 206 test vectors.
3. Give the browser the same crate compiled to wasm. noble's `falcon.js` implements round-3 Falcon, not FN-DSA, so the
   two would not cross-verify.

In the wallet, **Main** (the account the wallet creates, which mines) is made with **SLH-DSA-128f** for a wallet created
from 2026-12-09 (operator: hash-based signatures by default), and with ML-DSA-44 for every wallet made before — one seed
is two different addresses, so the persisted wallet carries `alg` (absent = ML-DSA-44) and every path that re-derives Main
reads it (`mainAlg`; unlock, encryption, the key file's `main_alg`, the address self-heal, account index 0). A recovery
phrase names no scheme: restoring one asks the chain which Main exists — the 128f one, else the ML-DSA-44 one, else (a
phrase never used) the default (`mainKeypairForSeed`); a key file or an encrypted backup names it exactly. The node's CLI
still restores a phrase as ML-DSA-44 — use the key file for a 128f wallet there
(tests/test_a_new_wallet_is_hash_based_and_an_old_one_restores_as_it_was.mjs). A scheme is chosen when an
account is added: **Account → + Add** opens a picker once the gate is live. The address keeps the scheme it was made
with. The key that signs for it can be moved to another scheme at any time: see "Changing an account's scheme" below.

## SLH-DSA-SHA2-128f, the fast hash-based set

Status: **built 2026-12-09, live from `SLHDSA128F_HEIGHT` = 609480** (1 on the next generation). The operator asked for hash-based
signatures by default after Starknet's announcement that its L1 will be "secured *only* by hash-based cryptography", and
chose this route: *"Add SLH-DSA-128f first"*.

**Why 128f and not 128s.** Both sets rest only on the hash function (SHA-256 here). They differ in time and size. Measured
2026-12-09 in the wallet's own library (noble 0.2.0, on the relay's CPU):

| | sign | verify | signature |
|---|---|---|---|
| SLH-DSA-128s | 7.8–8.5 s | 9 ms | 7,856 B |
| SLH-DSA-128f | 0.28–0.34 s | 16 ms | 17,088 B |
| ML-DSA-44 | 7 ms | — | 2,420 B |

The wallet signs on the page's main thread, so a 128s signature freezes the page for its whole length, and a bonded
validator seated on the duty committee signs a duty every epoch (6 minutes). 128f is the set a default can use. Its fee
floor is x7: 17,088 bytes is 7.06 times ML-DSA-44's 2,420, the same rule that set 128s at x3 (3.25).

**One key length, two schemes.** Both sets have 32-byte public keys, so a bare key no longer names one scheme. Every place
that judged a scheme from a key's length now handles that:

- **Binding a key to an account** (`auth_ops.key_authorized`, `key_valid_at`, `_key_algs`): a 32-byte key is tried under
  each SLH-DSA set live at the height. The address commits to exactly one set, so at most one matches. An auth config
  names its key `[alg, pubkey]`, so it matches one too.
- **Verifying a signature off a transaction** (`signatures.verify_with_key`, `alg_of_key`): the signature's length names
  the set, because every scheme's signature has its own size. This cannot let one set pass for the other: a 128f
  signature verifies against a key only under that key's own 128f hash-tree root, and a 128s key's root is not one. The
  cross-stack test signs with both sets from one seed and checks each refuses the other's signature.
- **Slashing evidence** (`block_ops.verify_equivocation_proof`): the offender is the address the key derives under the
  set its signatures were made in (`auth_ops.key_alg_signed`).
- **Message size caps** (`message_pool.witness_extra`): a 32-byte key gets room for the larger, 128f, signature.
- **The wallet's multisig fee estimate**: a member's SLH-DSA set is found from its address.

A transaction is unaffected: it names its scheme in `alg`, which its txid hashes.

**Keys.** The seed expands as 128s's does, under its own domain: `SHAKE256("NADO/sig/slh-dsa-sha2-128f/keygen" || seed)`.
One seed therefore makes two different keys and addresses, one per set. native/pqsig id 5; signatures.py pins its
known-answer key, and the browser derives the same one (tests/test_every_signature_scheme_derives_one_key_in_every_stack.py).
The browser bundle adds the `slh_dsa_sha2_128f` export; the old recipe reproduced the shipped bundle byte for byte before it was rebuilt.

**Below the height** the chain refuses `slhdsa128f` everywhere — a transaction's `alg`, a multisig entry, an auth key,
an attestation — and a 32-byte key binds as 128s only, so history replays
(tests/test_slh_dsa_128f_signs_from_its_gate_and_never_as_128s.py, both rule sets). The wallet offers it once its tip
passes the height (`schemeLive`).

## Where ML-DSA-44 was hard-wired (`SLH_EVERYWHERE_HEIGHT`)

Operator 2026-12-09, of the invite key: *"ML-DSA-44 by design - change it"*. From this height:

- **An invite's throwaway link key may be SLH-DSA-128f** (`INVITE_KEY_HEX_SLH`, 64 hex), its claim signature verified
  under 128f; the wallet makes every new gift so (`inviteSlhLive`, `inviteKeyOf(seed, alg)`), and keeps `alg` with the
  seed. A 2624-hex key is an invite made before, claimed under ML-DSA-44 as it always was.
- **A transaction's byte cap grows with its signatures' schemes** (`transaction_ops._scheme_extra_bytes`): by what its own
  signature, each entry, and an invite claim's inner signature carry beyond an ML-DSA-44 one. The fixed cap (64 KB, +8 KB
  per extra entry) refused a 128f account claiming a 128f invite (two 34,176-hex signatures) and any multisig of three
  128f members.

tests/test_an_invite_and_every_signature_size_follow_slh_dsa_from_the_gate.py pins both rule sets. What remains
ML-DSA-44 after it is only what an existing account or invite was made with; SCHEDULED_CLEANUPS.md lists what the next
reroll deletes.

## Changing an account's scheme (#216)

Issue #216 (operator, 2026-11-29) asked that choosing a scheme be *"easy and understandable for users … The account system
should help."* **Settings → Account keys** shows which scheme signs for the active account. **Change signature scheme**
moves the account to another one:

- **What stays the same.** The address, balance, stake and history are unchanged. Only the key that signs for the
  account changes.
- **How it works.** It is the account-key rotation of doc/key-rotation.md, to a signer child of the chosen scheme. The
  child's seed is `[DOMAIN_HD_AUTH, master, index, k, alg]`, or `[…, k]` for ML-DSA-44, so the recovery phrase restores
  it. The `auth` config names the child `[alg, key]`, with its proof of possession. No consensus change was needed:
  `SIG_SCHEME_KEYS_HEIGHT` already lets an auth key be of any offered scheme.
- **When it takes effect.** A single-key account switches as soon as the change lands. A protected account switches at
  once with its recovery phrase, or after `AUTH_DELAY` (a day) without it; the recovery phrase keeps its own scheme.
- **What the choice says first.** Each scheme states its fee multiple and why one would pick it. The confirm dialog
  then says what a key of another scheme cannot do (`SIG_ML44_ONLY_RECIPIENTS`: mining, the savings stake, messaging,
  forum sign-in). It adds when this is Main, which mines; when the account holds a stake it cannot add to or unbond;
  and when its device registration cannot be renewed, which would end its presence dividend when it lapses.
- **Switching back** is the same button.
- **One wallet, accounts of different schemes.** The scheme is per account (sub-address), not per wallet: Main stays on
  ML-DSA-44 for mining and messaging, and long-term savings can sit on SLH-DSA, all under one recovery phrase. Both
  pickers say so. The account bar labels each account by the scheme that signs for it: the active one from its live
  signer, the others from a chain-scoped cache (`LS_HD_SIGN_ALGS`) that `authSync` updates. `LS_HD_ALGS` keeps the
  scheme each account was made with, which derives the address, and is never rewritten.
- **A wiped device re-finds the signer.** `authSync` scans the schemes the on-chain config names, the account's own
  first. It stores `{k, alg}` when the signer's scheme is not the account's own.

Tests:
- `tests/test_the_wallets_multisig_and_auth_txs_of_every_scheme_validate_in_the_node.py` runs the wallet's own
  `authRotateGo`, `authSync` and `schemeSwitchLosses` against the node:
  - the switch from ML-DSA-44 to SLH-DSA is accepted and installed;
  - a transfer signed with the new key is accepted, and a register is refused;
  - the signer is re-found with its binding wiped;
  - the switch back is accepted.
- `tests/scheme_switch_ui_e2e.mjs` walks the switch in headless Chromium, with the chain reads and the submit
  intercepted.

## How it works

**One field, absent by default.** A transaction may carry a top-level `alg` (`protocol.TX_TOP_KEYS`):
- **Absent means ML-DSA-44**, and absence is the only way to say it. `"alg": "mldsa44"` is refused, so one transaction
  has one byte string (the rule `excluded_witness_check` exists for).
- **No existing transaction, txid or block hash changes.**
- **The txid hashes `alg`**, so the signature binds it.

**The address commits to the scheme.** Format-2 addresses (`ops/address_ops.address_body_v2`) are built two ways:
- An ML-DSA-44 key gives `blake2b([DOMAIN_ADDRESS_V2, pubkey])`, as before.
- Any other scheme gives `blake2b([DOMAIN_ADDRESS_V2, alg, pubkey])`. A three-element canonical list never encodes like a
  two-element one, so no address moves.

This binding is why no account record grows a field:
- `proof_sender(sender, key, alg)` already recomputes the address from the key, so it binds address, scheme and key in
  one check.
- A key presented under the wrong `alg` derives a different address.
- So does a later key-less transaction that names the wrong scheme: its stored key derives the sender's address only
  under the scheme it was made with.
- **There is no new state.** Nothing enters the state root, there is no revert path to write, and the carry has nothing
  to move.

**Validation order** (`ops/transaction_ops.validate_transaction`):
1. `tx_shape_check`.
2. `sig_scheme_check`, which refuses `alg` if:
   - the gate is not live;
   - the scheme is not offered, or is the default;
   - the signature is an entry list or a multisig (an entry names its own scheme instead — see below);
   - the kind is one the chain verifies off the transaction with ML-DSA-44 only (`SIG_ML44_ONLY_RECIPIENTS`).
3. `excluded_witness_check`, now sized by the transaction's scheme (`SIG_SCHEME_SIZES`).
4. The fee floor. A paying transaction pays `MIN_TX_FEE` times the scheme's multiplier. A fee-exempt kind stays exempt:
   those are once-only claims from escrow.
5. `validate_origin`, which runs `proof_sender` and `verify` under the transaction's scheme.

**ML-DSA-44-only kinds** (`SIG_ML44_ONLY_RECIPIENTS`), refused for every other scheme. These are the transactions whose
key the chain later checks with ML-DSA-44:
- `register`, `bond` and the duty family (`duty`, `attest`, `commit`, `reveal`), because a validator signs blocks and
  status attestations;
- the TPM ceremony (`tpm_*`), which enrols a validator;
- `msgkey`, because messaging verifies through `key_authorized`;
- `legacy_claim`, because a format-1 address is a slice of an ML-DSA-44 key.

`auth` was on this list until `SIG_SCHEME_KEYS_HEIGHT`; from it an account of any scheme configures its own keys.

## Multisig members and auth keys of every scheme

From `SIG_SCHEME_KEYS_HEIGHT` (L1 123000 on generation 29, block 1 after a reroll; operator 2026-11-04: *"extend it to
multisig and auth"*), the two entry-list surfaces take every offered scheme. Below it every entry and key is ML-DSA-44,
exactly as before. `tests/test_a_multisig_member_and_an_auth_key_sign_with_their_own_scheme.py` pins both rule sets.

- **A signature entry may carry `alg`.** Absent means ML-DSA-44, its only spelling; `"alg": "mldsa44"` is refused.
  `excluded_witness_check` sizes each entry by its own `alg`, and a top-level `alg` beside an entry list is still
  refused, because each entry names its own.
- **Multisig.** A member's entry derives `make_address(public_key, alg)`. The member address already commits to its
  scheme, so a key shown under another `alg` is "a non-member key", and the entry's `alg` needs no other binding.
- **Auth configs.** A key is a bare pubkey string (ML-DSA-44) or `[alg, pubkey]` for another scheme, one spelling each.
  Matching is always on the pair. The pop map stays keyed by the pubkey hex, since every scheme's key has its own
  length. An account of another scheme reads its implicit config as `[[alg, its key]]`.
- **What stays ML-DSA-44.** `key_authorized` and `key_valid_at` ask about a bare key string, so an `[alg, pubkey]`
  authenticator never signs a block, an attestation or a messaging login. Every `SIG_ML44_ONLY_RECIPIENTS` kind also
  refuses an entry that carries `alg`.
- **Fees.** Each entry counts at its scheme's multiplier:
  - a multisig spend pays `MIN_TX_FEE` times the sum;
  - a configured account's list pays the sum minus its first entry's;
  - when that list pays at all and any entry is of another scheme, it pays at least the whole sum. That is what the
    same keys pay signing one at a time.
  ML-DSA-44 lists pay exactly what they did.
- **The wallet.** Each account protects itself in its own scheme (`static/interface.js`, `authKey`):
  - an SLH-DSA account's signer children and recovery key are SLH-DSA keys, so a hash-based account is never guarded
    by a lattice key;
  - a signer child of another scheme takes its seed from `[DOMAIN_HD_AUTH, master, index, k, alg]`, while an ML-DSA-44
    signer keeps the seed it always had;
  - a multisig member of any scheme co-signs in it;
  - the proposal's fee counts each member at the multiple of the key it published, or at the largest multiple if it
    has none yet.

  `tests/test_the_wallets_multisig_and_auth_txs_of_every_scheme_validate_in_the_node.py` runs that code against the
  node, and `scripts/testnet/test_scheme_wallet.py` walks it in a browser once the rule holds from block 1.
- **A protected member signs with its current key** (`MSIG_MEMBER_AUTH_HEIGHT`, L1 124500 on generation 29). A member
  whose account has an auth config signs with a key that alone satisfies its signing policy (`multisig_ops.member_signs`,
  under the entry's scheme). Its entry names it in `member` whenever that key does not derive the member's address, and
  never when it does: one spelling. Its rotated-away keys, including the possibly stolen key it rotated away from, no
  longer sign for it. An unprotected member is unchanged. Below the height a member was only the address its key
  derives. The wallet signs with its signer child and `member` from the height, and with the account's base key before
  it. The CLI's `msig-sign` / `msig-propose` take `--member`.
  `tests/test_a_protected_multisig_member_signs_with_its_current_key.py` pins both rule sets.
Widening any of these is a feature per surface, never a one-line change.

**The block auth leaf** (`ops/mldsa_block_auth.py`) declares the scheme in its `kind` (3 to 6). An untagged
transaction keeps kind 1, so no existing leaf, `auth_root` or block hash moves. Raw evidence verifies each signature
under its own transaction's scheme.

## Keys: one 32-byte seed for every scheme

A recovery phrase is a 32-byte seed, for every scheme. Each scheme expands it its own way
(`native/pqsig/src/lib.rs`, mirrored in `static/interface.js schemeKeygen`):

- **ML-DSA-44/65/87:** the seed is FIPS 204's ξ.
- **SLH-DSA-128s:** `(SK.seed, SK.prf, PK.seed)` = `SHAKE256("NADO/sig/slh-dsa-sha2-128s/keygen" ‖ seed)[0..48]`.
- **FN-DSA-512:** the keygen RNG is `SHAKE256("NADO/sig/fn-dsa-512/keygen" ‖ seed)`.

**Derived accounts.** A derived wallet account of another scheme takes its seed from
`blake2b([DOMAIN_HD_ACCOUNT, master, index, alg])`. So no seed serves two schemes, and an ML-DSA-44 child keeps exactly
the seed it always had. The wallet keeps the scheme of each index in `localStorage` (`nado_hd_algs`), and the key file
carries it (`hd_algs`). A user restoring from the phrase alone adds each account again with the same scheme, which the
picker tells them.

**Signing is hedged and in internal mode** (FIPS 204/205 `*_internal`, no context), the convention ML-DSA-44 already
signs in:
- ML-DSA draws its own randomness;
- SLH-DSA's `opt_rand` is 16 fresh bytes;
- FN-DSA's sampler is seeded from 32 fresh bytes.

Consensus checks `verify() == true`, never signature bytes.

## Implementations, and what checks them

| stack | ML-DSA-44 | the others |
|---|---|---|
| node | native/mldsa44 (unchanged) | **native/pqsig**: RustCrypto `ml-dsa` 0.1 and `slh-dsa` 0.1, pornin's `fn-dsa` 0.4, one C ABI keyed by id (`nado_pqsig.py`) |
| browser | noble 0.2.0 `ml_dsa44` | noble 0.2.0 `ml_dsa65`, `ml_dsa87`, `slh_dsa_sha2_128s` (+ `shake256`), in the rebuilt `static/vendor/nado-crypto.js` |

- **`Cargo.lock` must stay committed.** `slh-dsa` 0.1.0 compiles only against `signature 2.3.0-pre.4`, which the lock
  pins, and a fresh resolve takes pre.7 and fails.
- **The browser bundle must stay on noble 0.2.0.** Newer noble signs in external (context) mode, which would not verify
  on the node, so the bundle header says never to upgrade it without the interop test.
- **The bundle rebuilds byte-identically from its recipe.** This was checked before the extension.

**What checks the implementations:**
- **`signatures._scheme_selftest`**, the first time a non-default scheme is used. It checks a known-answer public-key
  digest per scheme, the FIPS 204 reference (dilithium-py) for ML-DSA-65/87, a round trip, and the five forgeries the
  ML-DSA-44 self-test rejects. A library that fails is never trusted: `verify()` returns False.
- **`tests/test_an_account_signs_with_the_scheme_its_address_commits_to.py`**: consensus under both rule sets.
- **`tests/test_every_signature_scheme_derives_one_key_in_every_stack.py`** runs the wallet's own code and checks that:
  - each scheme's key and address are identical in the browser and the node;
  - a wallet transaction validates in the node;
  - a node signature verifies in the browser;
  - the wallet refuses an ML-DSA-44-only kind;
  - the derived-account seeds are as described above.
- **`native/pqsig` `cargo test`**: round trip and forgery refusal per scheme, including verifying under the wrong scheme.

## Deployment

1. **This commit (gen 28):** everything is dormant, and `native/pqsig` is an optional crate (`ops/self_update`). Every
   node builds it on update and needs it for nothing.
2. **The gen-29 reroll commit:** `SIG_SCHEMES_HEIGHT` becomes 1 through the `else 1` branch, and that commit moves
   `native/pqsig` into `_CRATES`. After that, a node without the library would refuse a valid tagged transaction, which
   is a fork, so it must be required. Whole-fleet adoption comes before the first tagged transaction, because the reroll
   restarts every node on one commit.
3. **The user walk** (add an account of each scheme, send from it, restore it from the key file and from the phrase)
   belongs to the G7 rehearsal on the gen-29 tree, where the gate is 1. A gen-28 loopback testnet never reaches 2^62.

## Every scheme for every surface (issue #219)

Status: **built 2026-12-06, live from `SIG_EVERYWHERE_HEIGHT`** (an epoch boundary on generation 29; 1 on the next). The
operator, 2026-12-06: *"you added multiple schemes into the system and have not pulled them through the system?"* — until
this height the schemes reached transfers, multisig and auth, but every identity surface stayed ML-DSA-44, and the #216
switch warned a user that their account would stop mining.

**Why now.** On 2026-12-01 Anthropic published a quantum algorithm asymptotically faster against the structured-lattice
problems under ML-KEM and ML-DSA. It is theoretical: it only pays at key sizes far beyond those in use, and an independent
review puts ML-DSA-44 / ML-KEM-512 at well over 2^1000 quantum operations — no practical threat to any NADO key. Anthropic
said it lowers long-term confidence in structured lattices; SLH-DSA (hash-based) and X25519 (classical) are untouched by it.
A chain whose validators, stake and messaging could only be lattice-backed had no way to act on that. Now:

- **An account of any offered scheme does everything an ML-DSA-44 one does**: register, bond, its duties (FFG attestation,
  RANDAO commit and reveal), the TPM ceremony, a messaging key, forum and Land sign-in. Only `legacy_claim` stays ML-DSA-44
  (a format-1 address *is* a slice of an ML-DSA-44 key). `protocol.sig_ml44_only_recipients(height)`.
- **A stored key names its scheme.** Every offered scheme's public key has its own length, so `signatures.alg_of_key`
  reads the scheme off the key, and every check the chain makes *off* a transaction against a key it already holds verifies
  under that scheme (`signatures.verify_with_key`): a block signature, slashing evidence (a double-signed slot, two
  conflicting attestations), a peer's hash attestation, a message or prekey login, the forum. A transaction is never
  verified that way — its `alg` rides in its txid and is what `verify()` is given.
- **The key is bound to its account under its own scheme**: `auth_ops.key_authorized` / `key_valid_at` derive the address
  with the key's alg, or match an auth config's `[alg, pubkey]` (a #216 switch). Evidence follows the *judging* block, so a
  double-sign by an SLH-DSA validator convicts its own address from the height; judged below it, the old verdict stands.
- **Messaging fits every scheme.** The node's envelope and prekey caps grow by exactly what the sender's key and signature
  carry beyond ML-DSA-44's (`message_pool.witness_extra`), so an SLH-DSA account (a 15.7 KB signature) has the same room for
  its message. The wallet signs envelopes with the account's current signer, not the seed's ML-DSA-44 key.
- **Hybrid messaging encryption.** The messaging key becomes ML-KEM-768 ‖ X25519 (2,432 hex); a message to it (`v: 3`,
  doc/messaging.md §3.4) needs both broken. Upgrading a bound key to its own hybrid form is fee-exempt once per account,
  since every wallet does it at the height.
- **A validator node** may run on a key of any scheme: it signs blocks and hash attestations with it (`sign_block(…, alg)`),
  and its duty transactions are tagged by `_seal` as every user transaction is.

Below the height every one of these surfaces is ML-DSA-44 only, exactly as before, so history replays.
`tests/test_every_offered_scheme_signs_for_every_surface.py` (both rule sets, every surface);
`scripts/testnet/test_every_scheme_validates.py` (validators of all four schemes producing, voting and finalising on one
loopback testnet — run from a copy of the tree at the next generation, where the height is 1).

## Not done, deliberately

- **SLH-DSA-SHA2-256s** (NIST category 5, 29,792 B signatures, fees about x10) is not offered: 128s is category 1 against
  a quantum adversary and rests on SHA-256 alone. Adding it is one row in `SIG_SCHEME_SIZES` plus a gated release.

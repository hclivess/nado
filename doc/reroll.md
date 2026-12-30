# Reroll runbook and the gate ledger

A **reroll** restarts the chain from a fresh genesis (new `CHAIN_ID`, `GENESIS_TIMESTAMP` and
`CHAIN_GENERATION`), carrying balances forward. This document is the procedure, the failure modes that have actually
happened, and — since 2026-09-09 — the rule that makes the *code* cleanup mechanical instead of archaeological.

**What a reroll still does not carry**: notes in the legacy, field, wide or app-note pools (the carry refuses unless
they are empty) and open HTLC locks (refunded to their funders). Contracts, the fidelity of every carried identity and
open invites carry ("What crosses a reroll" below); the permanent carry is `doc/stwo-migration.md` §6. The Stwo
shielded pool carries (§5.1 "The carry").

## What names a chain's rules

Two values name the rules in force at any height, and both are published by every node:

- **the genesis block** (`genesis_hash`): a generation starts from a carried genesis, which has no parent and is subject
  to no parent rule. A proof of the chain's history, if one is ever built, starts from this block as its named genesis;
- **the gate table** (`/status` `gates.digest`, `ops/ruleset.py`): every `*_HEIGHT` set for this generation, sorted and
  hashed. A rule changes only at a gate, so two nodes with one genesis and one digest judge every block alike.
  `tests/test_gate_reroll_transfer.py` pins each live gate's value.

## The gate rule

**Every consensus gate is written `<live height> if CHAIN_GENERATION == <gen> else <x>`.** Never a bare height.

A bare height silently survives a reroll: `POOL_HEIGHT = 6000` on a fresh chain means the rule is off for the first
6,000 blocks of a chain that was supposed to start with it. Writing the branch instead means a reroll needs no edit at
all — bump `CHAIN_GENERATION` and every rule lands where a fresh chain wants it:

| `else` value | meaning on the fresh chain | what the cleanup does |
|---|---|---|
| `1` | live from block 1 (or epoch 0) | delete the branch, inline the rule as unconditional |
| `0` | the feature never turns on | delete the gate **and its code path** |

`tests/test_gate_reroll_transfer.py` pins both halves of every live line: that the live value still equals what the
chain uses (a reroll edit must never change live consensus) and that the reroll value is the documented one. A new
gate added without a branch fails that test, and so does a cleaned-up gate that comes back.

**Inlining an `else 1` gate is not deleting the comparison.** A rule "live from block 1" is still OFF at height 0, and
height 0 is reachable: genesis, mempool admission while the tip is genesis, the exec state at cursor -1/0, a tx whose
own `max_block` is 0. Wherever such a caller can reach the check, the cleanup keeps `>= 1` (the gate's own value) so
no verdict moves; only where the height is provably >= 1 does the comparison go.

### The ledger (gen 29, betanet-10)

**Every gen-28 gate is inlined (G9 slice 3, 2026-10-27, on the live gen-29 chain, replayed IDENTICAL through block 7608 — L1 and exec roots).** The rules they switched on are unconditional, each from block 1: the TPM challenger pool counts only challengers' own acts (`TPM_POOL_CHALLENGER_ACTS_HEIGHT`) and is drawn from online stake, k = 5 (`TPM_POOL_V2_HEIGHT`); a wrong client commitment fails the enrolment and client-failed retries cool down, counted per (chip, opener) (`TPM_ENROL_V3_HEIGHT`, `TPM_RETRY_OWNER_HEIGHT`); a device move voids through the epoch (`EVICT_VOIDS_EPOCH_HEIGHT`); the dividend replay starts an identity absent at the reroll from its carried fidelity (`CARRY_FIDELITY_ALL_HEIGHT`); a reveal-less epoch's exec BEACON waits for the next reveals (`BEACON_EXTEND_HEIGHT`); a reveal-only duty needs no seat (`REVEAL_SEATLESS_HEIGHT`); an unrevealed commitment leaves that epoch's TPM pool (`RANDAO_MISS_POOL_HEIGHT`); draws read the registry frozen at the epoch's anchor (`REGISTRY_SNAPSHOT_HEIGHT`); the certificate clock weighs committee seats (`AGREED_TIME_SEATS_HEIGHT`); the Stwo pool takes every deposit, the wide pool none, a spend may name its fee's payee and proves at the 128-bit config (`STWO_POOL_HEIGHT`, `WIDE_DEPOSIT_CLOSE_HEIGHT`, `STWO_FEE_TO_HEIGHT`, `STWO_JS_128_HEIGHT`); referrals and funded invites (`REFERRAL_HEIGHT`); a block carries at most `MAX_BLOCK_TXS` / `MAX_BLOCK_TX_BYTES` (`BLOCK_BUDGET_HEIGHT`); reverting exec calls pay into the block's exec budget (`EXEC_BUDGET_V2_HEIGHT`); an account may sign with another offered scheme (`SIG_SCHEMES_HEIGHT`); the exec root is BLAKE2s and contracts run on the 256-bit VM (`BLAKE_EXEC_HEIGHT`, at every height including genesis). `>= 1` survives only where height 0, cursor -1 or no height reaches the check; protocol.py's GATE LEDGER names each site, and tests/test_gate_reroll_transfer.py keeps every name in DELETED. Not a gate: `STWO_PAUSE_HEIGHT` is an emergency switch, `1 << 62` (never) on every generation; an emergency release sets it to a height the update wave reaches first, and from it every Stwo spend is refused by the exec layer and every relay while deposits still land.

**Gen-29 gates retired (G9 slice 5c, 2026-10-28).** `LEGACY_SHIELD_CLOSE_HEIGHT` (10000: L1 refused a legacy shield — `out_commitments`, no `field` — and the exec layer skipped it) and `LEGACY_TRANSFER_CLOSE_HEIGHT` (14000: the exec layer skipped the legacy pool's transparent `shielded_transfer`, which a no-input zero-value transfer kept live) both fired. The chain carries no legacy shield in 0..12411 and no `shielded_transfer` in 0..13999 (measured), so both refusals are unconditional at every height (mempool admission included), execnode/shielded.py is deleted, and its two root records are the constants `exec_root_b2.RETIRED_SHIELD_ROOT` / `RETIRED_SHIELD_NFSET`. tests/test_gate_reroll_transfer.py keeps both names in DELETED. `CODE_COMMIT_WIDE_HEIGHT` (19000, exec cursor, retired 2026-10-28): below it a code event's leaf committed the code digest's residue mod the Goldilocks prime, a ~64-bit commitment. No deploy / upgrade / lock / transfer_contract exists in blocks 0..19004 (measured), so `execnode/calls_commit.code_commitment` is the whole 256-bit digest at every cursor and the Goldilocks prime is gone from the tree; tests/test_gate_reroll_transfer.py keeps the name in DELETED.

Live gates, keyed `== 29` — live from block 1 at the next reroll: `HTLC_EXACT_FORM_HEIGHT` (913800, a swap secret is exactly 32 bytes and a hashlock lowercase), `ANDROID_STORE_KEY_HEIGHT` (891660, the app's store signing key signs phones up and its first key only renews), `DEVICE_KIND_CAP_HEIGHT` (838200, no kind of device holds more than two thirds of the dividend or open-lane weight), `DEVICE_GROUP_CAP_HEIGHT` (843000, no certificate group holds more than a third of either; stamps `devgrp`, which the carry takes along), `CLOCK_SLEW_HEIGHT` (880000, exec block, 2026-12-25: contract TIME, ~88 h ahead of real time by then, adds 3.0 s a block for `CLOCK_SLEW_BLOCKS` and then the measured 6.1 s; a fresh chain runs at the last pace of `CHAIN_CLOCK_PACE` from block 1, so set that pace from the finished generation), `BUNDLE_NESTING_HEIGHT` (830100, exec block, 2026-12-25: a private transfer's bundle nests at most 64 deep, a fixed number instead of the Python version's own limit), `BLOCK_LEDGER_HEIGHT` (827400, L1 height and exec cursor, 2026-12-24: stake, treasury, names and VM steps are counted over the whole block), `EXEC_ADDR_ROOT_HEIGHT` (8500, exec cursor, 2026-10-27: the zkvm digest registry `ExecState.zk_addrs` is committed in the exec root as `exec_root_b2.T_ADDR` records, so a settlement proof resolves a payee exactly as the chain does; the first root at the gate inserts the whole registry, and a span crossing it settles by the quorum; doc/stwo/g4-settlement-statement.md section 5). `EXEC_CARRY_ROOT_HEIGHT` (30000, exec cursor, 2026-10-28: `ExecState.div_carry` is committed in the exec root as the `exec_root_b2.T_COUNTER` record `"div_carry"`, so a Stwo settlement reads a span's starting dividend carry from its pre root instead of L1's exec summaries — the summaries' carry chain broke for good at boundary 10860, a `collect_dividend`; L1 refuses a span starting below the gate, a span crossing it is unprovable, and `block_apply.close` touches the exec state at the gate so a memoised root moves there. Must stay at or below `STWO_SETTLE_HEIGHT` on every generation (tests/test_gate_reroll_transfer.py); doc/stwo/g4-settlement-statement.md section 5). `EXEC_ASSET_ID_ROOT_HEIGHT` (115000, exec cursor, 2026-11-03: every asset in `ExecState.assets` also commits `exec_root_b2.T_ASSET_ID` positioned by its id alone, so a Stwo settlement can show an asset ABSENT — the `T_ASSET_META` record is positioned by the metadata digest, and the shadow run found four live spans (85500, 86040, 86220, 93240) unprovable for that alone; a span crossing the gate is unprovable and `block_apply.close` touches the exec state at the gate. Must stay at or below `STWO_SETTLE_HEIGHT` on every generation (tests/test_gate_reroll_transfer.py); tests/test_a_settlement_proves_an_asset_absent_from_the_asset_id_gate.py). `STWO_SETTLE_HEIGHT` (809400, L1 height, built 2026-10-28 and set 2026-12-23: a `settle` may carry `stwo`, the DA commitment of an `execnode/settle_b2` bundle proving its span from the justified settled tip; L1 verifies it from its own blocks and chain inputs (`ops/settle_chain.py`) and marks the root proven, no quorum needed; below the gate the field is ignored (validated and applied bare, as before G8). The operator sets the height after two weeks of shadow proofs, at the fleet's adoption block — doc/stwo/g4-settlement-statement.md section 5). `STWO_FOLD_HEIGHT` (DORMANT, `1 << 62` on gen 29, 2026-12-17, #247: a settle's `stwo` may be a folded proof — one outer Stwo proof that the settlement's VM proof verifies — accepted only when its statement digest (`native/stwo_settle` `blake/record.statement_digest`) equals the one L1 derives from its own blocks; below the gate a folded proof is refused as an unknown format. Must stay at or above `STWO_SETTLE_HEIGHT` on every generation (tests/test_gate_reroll_transfer.py)). `SETTLE_FIELDS_HEIGHT` (86400, L1 height, 2026-11-02: a `settle` carrying either retired proof field name, `proof` or `proof_da`, is refused by key whatever its value, and apply marks a root proven from `stwo` alone; below the height both keep their old reading so history replays). `MSIG_MEMBER_AUTH_HEIGHT` (124500, L1 height, 2026-11-04: a multisig member whose account has an auth config signs with a key that alone satisfies its signing policy, its entry naming the `member` when that key does not derive the address; its rotated-away keys no longer sign for it — before, a member was only the address its key derives, so its current key could not sign and its old one still could; tests/test_a_protected_multisig_member_signs_with_its_current_key.py). `MSIG_PAY_FLEXIBLE_HEIGHT` (123000, L1 height, 2026-11-04: a transfer to a multisig account lands anywhere in its `[min_block, max_block]` window like any value transfer — `is_address` refuses the multisig prefix, so before the height `_lands_flexibly` sent it down the exact-landing branch and a shared account could not be funded by an ordinary send; tests/test_a_payment_to_a_multisig_account_lands_in_its_window.py). `SIG_SCHEME_KEYS_HEIGHT` (123000, L1 height, 2026-11-04: a multisig member's or an auth-configured account's signature entry may name its scheme in `alg`, an auth config's key may be `[alg, pubkey]`, and `auth` leaves `SIG_ML44_ONLY_RECIPIENTS`; below the height every entry, key and `auth` tx is ML-DSA-44 — doc/signature-schemes.md "Multisig members and auth keys of every scheme"). `STWO_JS_GRIND_HEIGHT` (DORMANT, `1 << 62` on gen 29, 2026-11-02: a Stwo spend proves at `NODE_CFG_128G` — NODE_CFG_128 plus a 16-bit grind before the LogUp elements and a 12-bit one before the composition coefficient, FRI grinding 21 bits, the nonces after the proof, the FRI last-layer size field canonical; the node and the wallet pick the config from the height; ships with a rebuilt `static/vendor/stwo_js.wasm`). `REFERRAL_TREE_HEIGHT` (487500, L1 height = the start of epoch 8125, 2026-11-30, issue #214 — moved up from 510000 once the fleet ran its code: a newcomer inside its 30-day window pays 10 % of its own dividend weight to its referrer, 5 % to that referrer's referrer and so on halving for 11 levels, every weight scaled ×10,240 from the gate epoch; `invite_lock` may be `{key, gift, claims}` — a reusable invite with no expiry, `invite_lock` `{id, claims}` refills it (no new recipient name: `invite_refill` is a legal alias today) and `invite_refund` withdraws what is left at any time; an identity claims one invite gift ever; below the height every verdict and every epoch's weights are exactly the old ones; the carry keeps stickers (open and spent) and the one-gift markers — tests/test_the_referral_tree_halves_up_the_chain_and_a_sticker_pays_once_per_identity.py). `SIG_EVERYWHERE_HEIGHT` (570420, L1 height = an epoch boundary, 2026-12-06, issue #219: an account of any offered scheme registers, bonds, does its duties and attestations, runs the TPM ceremony and keeps a messaging key — only `legacy_claim` stays ML-DSA-44 — and every off-transaction key check (block signatures, slashing evidence, peer hash attestations, message logins) verifies under the scheme the key names (`signatures.alg_of_key`), `auth_ops.key_authorized` / `key_valid_at` binding the key by its own scheme; below the height every such surface is ML-DSA-44 only — tests/test_every_offered_scheme_signs_for_every_surface.py). `ALIAS_MARKET_HEIGHT` (585780, L1 height = the start of epoch 9763, 2026-12-07, issue #221: three more alias ops — the owner `list`s a name at a price or `delist`s it, and anyone `buy`s a listed name by sending exactly that price, paid to the seller in the tx that hands over the name; a name keeps resolving while listed and any change of owner ends its listing (`kv_ops` `alias_listings`, consensus state; its journal `alias_list_revert` is node-local); and registering a name needs a registered identity and `ALIAS_REGISTRATION_FEE_V2` (1 NADO); below the height the three ops do not exist and registration is as before. The carry takes listings with their names — tests/test_the_alias_market_sells_a_name_once_at_its_price_and_rolls_back_exactly.py). `SLHDSA128F_HEIGHT` (609480, L1 height = the start of epoch 10158, 2026-12-09: an account may sign with SLH-DSA-SHA2-128f — `alg: "slhdsa128f"`, the fast hash-based FIPS 205 set, x7 fee floor — in a transaction, a multisig entry and an auth key; a 32-byte key is bound to an address under each SLH-DSA set (`auth_ops._key_algs`; the address commits to one) and an off-transaction signature is verified under the set its length names (`signatures.alg_of_key`); below the height 128f is refused everywhere — tests/test_slh_dsa_128f_signs_from_its_gate_and_never_as_128s.py). `SLH_EVERYWHERE_HEIGHT` (610740, L1 height = the start of epoch 10179, 2026-12-09, operator "ML-DSA-44 by design - change it": an invite's throwaway key may be an SLH-DSA-128f key (64 hex), its claim verified under 128f, and a transaction's byte cap grows by what each of its signatures — its own, every entry's, an invite claim's inner one — carries beyond an ML-DSA-44 one; below the height both are as before — tests/test_an_invite_and_every_signature_size_follow_slh_dsa_from_the_gate.py). `TRANSFER_HOLD_HEIGHT` (613080, L1 height = the start of epoch 10218, 2026-12-09, after Starknet L1's delayed transfers: an auth config may carry `hold`, and a protected account's payments signed below its reconfig policy wait that many blocks in `HOLD_ESCROW`, cancellable by `auth` `unhold`; nothing else moves its value below reconfig; below the height a `hold` is refused and nothing is held. The carry takes held rows with their release rebased — doc/key-rotation.md section 5b; tests/test_a_held_transfer_waits_and_the_owner_cancels_it.py). `DEVICE_ATTEST_EK_ROOTS_V3_HEIGHT` (640080, L1 height = the start of epoch 10668, 2026-12-11: a `tpm_enrol` endorsement chain may walk to `DEVICE_ATTEST_EK_ROOTS_V3` — Infineon's OPTIGA RSA Root CA 2, which its newer chips (SLB 9672, CA 064) issue from, and ST's self-signed STSAFE RSA Root CA 02 (ST33KTPM2X); both found as real refused chips in the relay's `refused_ek/`; below the height the set is exactly the old one, so history replays — `protocol.ek_roots_at`; tests/test_infineon_root_ca2_and_stsafe_chips_enrol_from_their_gate.py). `DEVICE_ATTEST_EK_ROOTS_V4_HEIGHT` (725400, L1 height = the start of epoch 12090, 2026-12-17, #223: a `tpm_enrol` endorsement chain may walk to `DEVICE_ATTEST_EK_ROOTS_V4` — Nuvoton TPM Root CA 2210, ST's "STM TPM EK Root CA" pinned as ST's own key (GlobalSign cross-signed it; GlobalSign's root stays unpinned, so it vouches for nothing) and Infineon's OPTIGA RSA Root CA 3; the first two found as real refused chips in `refused_ek/`; ECC-only roots stay unpinned because `tpm_enrol` takes RSA endorsement keys only; below the height the set is exactly the old one — tests/test_st_nuvoton_and_infineon_ca3_chips_enrol_from_their_gate.py). `RENEW_KEY_HEIGHT` (671040, L1 height = the start of epoch 11184, 2026-12-13, issue #228: an auth config may carry `renew`, a policy whose keys may sign only the account's `register`, naming no referrer and renewing the device the account is already bound to; a key only `renew` names proves possession over `auth_ops.renew_pop_message(account)`; the reminder apps hold such a key and renew unattended (apps/nado-tray); below the height a `renew` field is refused like any unknown one. The carry takes auth configs as they are — tests/test_a_renew_key_renews_its_own_device_and_nothing_else.py). `TPM_HELLO_SIGNUP_CLOSED_HEIGHT` (701700, L1 height = the start of epoch 11695, 2026-12-16, operator "stop the new signups": a Windows Hello (`tpm`) statement is accepted only from a sender already bound to a Windows Hello device — the same AIK, or a re-issued one replacing its own — because the AIK is per Windows account and one PC held an identity per account; new Windows PCs sign up with the NADO app (`ek`, one per chip); below the height a Hello statement binds as before). `TPM_HELLO_RETIRED_HEIGHT` (DORMANT, `1 << 62` on gen 29, 2026-12-16, operator "retire with the next reroll": no Windows Hello statement and no Windows Hello signature renewal at all. **Before the reroll, every carried `tpm` identity must have moved to the NADO app** — count them (`/device_stats` → `classes.tpm.live`) and tell their owners; a `tpm` identity carried as it is stops renewing on the new chain, its coins untouched — tests/test_windows_hello_makes_no_new_identity_and_retires_at_the_reroll.py). `ANDROID_KEY_ORIGIN_HEIGHT` (706680, L1 height = the start of epoch 11778, 2026-12-16: an `android-key` statement's hardware-signed key description must show a locked bootloader with verified boot, and name Google's passkey service or the NADO app with that app's own signing certificate (`ANDROID_KEY_APPS`); the NADO app only renews the device the sender already holds; below the height every statement binds as before — tests/test_an_android_identity_needs_a_locked_phone_and_a_pinned_app.py). `TPM_EK_GUARD_HEIGHT` (706800, L1 height = the start of epoch 11780, 2026-12-16: a chip (`ek`) binding moves to another sender only once the identity it backs is no longer live — its lease ended or it was evicted — so a record proven for a copied certificate cannot take a live identity's chip; and a `tpm_enrol` endorsement key must be rsaEncryption with a modulus of at least 2048 bits; below the height both are as before — tests/test_a_chip_stays_with_its_live_identity_and_enrols_only_an_rsa_key.py). `DEVICE_SUPERSEDED_GUARD_HEIGHT` (717300, L1 height = the start of epoch 11955, 2026-12-17: a device key whose identity has since registered with ANOTHER key — the NADO app taking over a passkey binding leaves both on one phone — moves to no other sender while that identity is live, because the move's eviction never bites an identity that renews with its new key; below the height every verdict is as before — tests/test_a_replaced_device_key_backs_no_second_identity.py). `ANDROID_APP_SIGNUP_HEIGHT` (720000, L1 height = the start of epoch 12000, 2026-12-17, operator "App is the one path": one app makes phone identities, the NADO app — a newcomer joins with the app's Allow, its statement signed into a fee-free register by the wallet — and Google's passkey service only renews the very key whose row names the sender, never signing up, moving or re-keying an identity, because on one phone the two attest under different certificates and each could hold an identity; below the height every verdict is as before (`ANDROID_KEY_RENEW_ONLY_APPS`) — tests/test_a_phone_signs_up_with_the_nado_app_and_the_passkey_only_renews.py). `ANDROID_RKP_CHAIN_HEIGHT` (720600, L1 height = the start of epoch 12010, 2026-12-17: an `android-key` statement must be exactly the remote-provisioning chain — five certificates, the root `ANDROID_RKP_ROOT` (Key Attestation CA1) and the fourth one of `ANDROID_RKP_CA2` (Droid CA2) — so the certificate it binds is one Google's provisioning service issued; measured over 2,374 stored statements, every bindable one has that shape. A new Droid CA2 is a gated addition; below the height every verdict is as before — tests/test_a_phone_key_is_bound_only_under_the_remote_provisioning_chain.py). `ANDROID_APP_DEVICE_HEIGHT` (729000, L1 height = the start of epoch 12150, 2026-12-18: a NADO-app `android-key` statement binds on the phone id its hardware-signed client data carries — `dev`, the app's Android ID hashed, one per phone in the main user and kept across a reinstall — under `"android-key:" + sha256("nado/android-device/v1\0" ‖ dev)`, not on its attestation certificate, which is per app user and profile; its client data must name `user` 0 and `dev` (an older app, another profile, a repeated field are refused), and a renew key takes the first such statement while its certificate is still the bound one; Google's passkey service keeps its certificate key; below the height every verdict and key is as before — tests/test_one_phone_backs_one_identity_in_every_profile.py). `ANDROID_KEY_EXT_UNIQUE_HEIGHT` (733080, L1 height = the start of epoch 12218, 2026-12-18: an `android-key` statement whose credential certificate names any extension twice is refused — the kernel reads the first KeyDescription and `device_attest.android_key_origin` the last, so a repeated one would be judged on two descriptions; below the height every verdict is as before — tests/test_a_phone_key_certificate_repeating_an_extension_is_refused.py). `ANDROID_ROT_DER_HEIGHT` (756000, L1 height = the start of epoch 12600, 2026-12-19: an `android-key` statement whose hardware root of trust carries a `deviceLocked` or `verifiedBootState` that is not exactly one byte is refused — `device_attest.android_key_origin` read an empty or zero-padded boolean as locked and an empty boot state as verified; all 2,551 stored phone statements have one byte each; below the height every verdict is as before — tests/test_a_phone_boot_state_is_read_from_one_byte_from_its_gate.py). `PHONE_KEY_SEASON_HEIGHT` (733800, L1 height = the start of epoch 12230, 2026-12-18: a phone (`android-key`) key new to an identity — its first registration, a move, a factory-reset phone's new Android ID — SEASONS: the identity stays present with its fidelity but weighs 0 in the open draw and the dividend until that same key renews it `FIDELITY_MIN_GAP_EPOCHS` (~22 h) after it started (`protocol.key_seasoning`, the account field `keystarts`); a statement proving it is the bound phone (its certificate or raw-bytes key is the current device) starts nothing; if every open identity is seasoning the draw falls back to plain open shares so the chain never stalls; below the height no start is written and every weight is as before — tests/test_a_reset_phone_earns_nothing_until_its_key_has_lasted.py). `PHONE_KEY_RETURN_HEIGHT` (765600, L1 height = the start of epoch 12760, 2026-12-20: a phone key whose devbind row already names the sender, bound `FIDELITY_MIN_GAP_EPOCHS` or more before the statement, starts no new season — one phone switching between Google's passkey in the browser and the NADO app attests under two keys, and each switch restarted ~22 h at zero; a factory reset's key and a key moved from another identity still season; below the height every start is as before — tests/test_a_phone_key_coming_back_to_its_identity_starts_no_new_season.py). `TPM_AIK_FLOOR_HEIGHT` (735180, L1 height = the start of epoch 12253, 2026-12-18: a `tpm_enrol` attestation key must be RSA with a modulus of at least 2048 bits and an odd exponent >= 3 (`ops/tpm_aik.aik_rsa_ok`) — its certify signatures are the chip's renewal evidence for the life of the enrolment; all 45 enrolments on chain before the gate are RSA-2048; below the height every verdict is as before — tests/test_an_attestation_key_is_rsa_2048_or_larger_from_its_gate.py). `TPM_EXPIRY_INDEX_HEIGHT` (750600, L1 height = the start of epoch 12510, 2026-12-19: an enrolment record written at or after the height also keeps a devbind row `tpmx:<reach>:<enrol id>`, its reach being the later of its expiry and the newest miss it carries, moved and removed with the record (so rollback and snapshots keep it exact); once no older record can reach the one-day exclusion window, `transaction_ops._tpm_excluded` reads the index instead of every enrolment row. The excluded set is identical at every height; only the stored rows change. The carry takes no enrolment rows — tests/test_the_enrolment_exclusion_reads_one_day_of_records_from_its_gate.py). `ATTEST_CHAIN_STRICT_HEIGHT` (751200, L1 height = the start of epoch 12520, 2026-12-19: the kernel's certificate-chain walk — the TPM endorsement chain of `tpm_enrol` and the chip-renewal check, and the WebAuthn/phone statement chain of `register` — also refuses an issuer whose keyUsage leaves out keyCertSign or repeats a constraint, an issuer whose pathLenConstraint is below the number of CAs under it, and a pinned root reached by signature that is outside its validity or may not issue at that depth (RFC 5280 6.1.4); every pinned certificate, every stored intermediate and all 2,668 stored device statements pass; below the height every verdict is as before — tests/test_an_attestation_chain_is_refused_where_its_issuers_may_not_vouch_from_its_gate.py). `TPM_ENROL_BOND_HEIGHT` (751080, L1 height = the start of epoch 12518, 2026-12-19: a `tpm_enrol` may carry `amount` = `TPM_ENROL_BOND` (10 NADO) and then opens even while another enrolment of its chip is live; the bond waits in `HOLD_ESCROW` as a hold row from the reserved name `tpm_enrol` to `data.refund` (or the sender) and is paid back at the new record's expiry, proven or not; an `auth` unhold cannot reach it; below the height a `tpm_enrol` carries amount 0, as before. The carry takes a bond row like any held transfer, its release rebased, so the bond is always paid back — tests/test_a_bonded_enrolment_opens_beside_a_copied_one_and_its_bond_returns.py). `TPM_ENROL_OPENER_HEIGHT` (751800, L1 height = the start of epoch 12530, 2026-12-19: the id of an enrolment opened at or after the height also binds the identity that opened it (`ops/tpm_enrol.enrol_id_for`), so a copy of a pending `tpm_enrol` is its copier's own enrolment and never holds the owner's id — the owner's meets only the chip-busy refusal that the bond opens beside; records opened below the height keep their ids, and `/tpm_enrol_id` takes the caller's `opener` and answers both forms; below the height every id is as before. The carry takes no enrolment rows — tests/test_a_copied_pending_enrolment_is_its_copiers_own_from_its_gate.py). `TPM_ENROL_BOND_KEY_HEIGHT` (755400, the tx's own `max_block` = the start of epoch 12590, 2026-12-19: a bonded `tpm_enrol` is keyed on (chip, sender) in a block instead of on the chip, and an unbonded one on the chip and on (chip, sender), so `dedupe_reserved`'s lowest-txid rule can never let another opener's ground txid push a bonded enrolment out of a block; one opener still lands one enrolment of a chip per block; below the height every key is as before. Nothing to carry — tests/test_a_bonded_enrolment_is_never_outbid_by_a_ground_txid_from_its_gate.py). `UNBOND_STOPS_EARNING_HEIGHT` (777000, L1 height = the start of epoch 12950, 2026-12-21, operator "the rewards should stop coming the second you press unbond. and users should be able to cancel it": a bonded-lane producer cut is paid only on the creator's bonded stake minus its pending unbond, the rest going to the presence dividend, from the block the unbond lands in; each anchor's registry snapshot counts bonded minus pending (below `B_MIN` the validator leaves it), so the leaving stake is out of the draw, the duty committee and the FFG weight from the next frozen epoch; and `unbond` with data `{op: "cancel", amount, release_block}` — amount 0, paying `MIN_TX_FEE` times the scheme multiplier — deletes the pending request; slashing, fork-choice weight, the settlement quorum and the treasury quorum read the whole bonded amount as before; below the height every reward, snapshot and verdict is as before. — tests/test_an_unbond_stops_earning_at_once_and_the_owner_can_take_it_back.py); `SNAPSHOT_REGSNAP_WINDOW_HEIGHT` (809000, a checkpoint height, 2026-12-23, #259: a snapshot of a checkpoint at or above it carries only the registry snapshots (`regsnap:<epoch>`) of the last `REGSNAP_RETENTION_EPOCHS` = 400 epochs, and every node, archives too, deletes older ones once its finalized height is there; the state root is unchanged, `snapshot_hash` is not; nothing to carry — tests/test_old_registry_snapshots_leave_the_disk_and_the_snapshot_payload_together.py).

ZK hardening (`ZK_HARDEN_HEIGHT`, zk audit 2026-09-26: ARG-bus tags, settle pre_contracts shape, NOP provable, wide pool depth 48, asset instructions settle by proof, the 4-element settle calldata binding — execnode/calls_commit.py "THE BINDING IS WIDE") is unconditional from block 1; the narrow binding answers only at cursor 0.

**Every gen-27 gate is gone** (slice 3 below). The rules they switched on are unconditional; what each one is for:
the device binding keys on the certificate's signed part (`DEVICE_BIND_CANONICAL_HEIGHT`); no free repeatable
transaction — key allowlist + size caps, msgkey first bind only, tpm_ready bonded, one enrolment per chip per block,
settle/xmsg paid outside the duty, one device move per epoch (`SPAM_HARDEN_HEIGHT`, doc/security-review-2026-09-27.md);
the TPM enrolment's challengers are drawn from the endorsement identity and the beacon two epochs after the enrol
(`TPM_DRAW_UNGRINDABLE_HEIGHT`, ops/tpm_enrol "COMMIT, THEN DRAW"); an EK certificate is judged against the roots in
force at its height (`EK_ENROL_ROOTS_AT_HEIGHT`); a DA-carried op whose proof never arrives is refused once finality
passes its block + `EXEC_DA_WAIT_BLOCKS` (`EXEC_DA_DEADLINE_HEIGHT`, audit "exec stall"); certificate validity is judged
at `agreed_time(anchor height)`, never an uncommitted `block_timestamp` (`CERT_CLOCK_HEIGHT`, audit HIGH); an account
carried at its old address because no chain saw its key is claimed by that key (`legacy_claim`; ACCEPTED RISK: a forger
sharing the address's 21 bytes can claim first); every txid-excluded witness is exact-length lowercase hex and a
list-signed tx carries no top-level `public_key` (`TX_HEX_CANONICAL_HEIGHT`, audit MED — signer re-signing,
public_key strip/add and entry reorder/drop stay open: they need a witness-free block hash); the winner's block
signature names `CHAIN_GENERATION` and the genesis hash, so another chain's signature is no slash evidence
(`BLOCK_SIG_CHAIN_BIND_HEIGHT`); carried identities earn the dividend from their carried fidelity
(`DIVIDEND_CARRY_EPOCH`); addresses are format 2 (`ADDRESS_FORMAT`).
**The settle stake floor** (`SETTLE_STAKE_FLOOR_HEIGHT`, audit HIGH "lone-settler drain": a quorum-settled exec root
also needs attesting shares above `SETTLE_FLOOR_NUM/SETTLE_FLOOR_DEN` = 1/16 of ALL bonded shares) is unconditional —
**at every reroll, measure** settling stake against `total_bonded_shares` (`/mining_status` and the settle txs of the
last few hundred blocks): 125 of 952 shares on 2026-09-28, ~127 of 966 at the betanet-9 reroll; the floor freezes
settlement if non-settling bonded stake outgrows the settlers 16:1.
`DEVICE_ATTEST_HEIGHT` is a plain `1`, not generation-keyed.

**Every gen-25 gate is gone** (both cleanup slices below). Inlined as unconditional rules after the betanet-8 reroll
(slice 2), with `>= 1` kept only where height 0 can reach the check: `DEVICE_BIND_HEIGHT`, `DEVICE_BIND_STRICT_HEIGHT`,
`DEVICE_BIND_PERMANENT_HEIGHT`, `DEVICE_REBIND_INSTANT_HEIGHT`, `DEVICE_BIND_PERMANENT_EK_HEIGHT`,
`DEVICE_ATTEST_TPM_ANY_AAGUID_HEIGHT`, `DEVICE_ATTEST_TREZOR_SERIAL_OPTIONAL_HEIGHT`, `DEVICE_ATTEST_EK_HEIGHT`,
`DEVICE_ATTEST_EK_SHORT_HEIGHT`, `DEVICE_ATTEST_EK_ROOTS_V2_HEIGHT`, `DEVICE_ATTEST_EK_PROVEN_HEIGHT`,
`DEVICE_ATTEST_EK_READY_HEIGHT`, `TX_AT_MOST_ONCE_STRICT_HEIGHT`, `PROOF_BIND_HEIGHT`, `EXEC_RULES_V2_HEIGHT`,
`PROOF_BLOCK_SELECTOR_HEIGHT`, `REVIEW_R2_HEIGHT`, `PROOF_TRACE_LDT_HEIGHT`, `PROOF_FIXED_CID_HEIGHT`,
`PRIVACY_PAUSE_HEIGHT`, `PROOF_QUERY_FULL_HEIGHT`, `ADDRESS_KEY_BIND_HEIGHT`, `SETTLE_ANCHOR_HEIGHT`,
`SLASH_DEDUP_HEIGHT`, `EXEC_CTX_CURRENT_HEIGHT`, `EXEC_ROOT_V2_HEIGHT`, `SHIELD_WIDE_HEIGHT`; and the from-epoch-0
gates `LEASE_V2_EPOCH` (with `protocol.lease_v2_at`), `DIVIDEND_ATTESTED_EPOCH`, `DIVIDEND_WEIGHT_CAP_V2_EPOCH`,
`DIV_CARRY_METER_EPOCH`.

Re-measured at every reroll: the last pace in `CHAIN_CLOCK_PACE` (`/status` -> `chain_clock.lag_s` says how far it drifted). Its first pace is `CHAIN_CLOCK_CADENCE_DS` (60 on gen 25 = exactly `h*6`; 64 on gen 27; 65 since the betanet-9
reroll, a plain value). At every reroll
**measure** the outgoing chain's cadence from its own block timestamps (`(ts[tip] - ts[1]) / (tip - 1)`, and the
last ~10,000 blocks separately) and set the next value to the recent figure in deciseconds; the accumulated
lag resets with the new `GENESIS_TIMESTAMP`. Gen 25 ran 6.69 s overall and 6.5 s recently against a clock that
assumed 6, which is where the 40 h TIME lag came from.

Never, delete the path (`else 0`): none left. `BOND_DEVICE_CAP_HEIGHT`, `BOND_WEIGHT_CURVE_HEIGHT`, `POOL_HEIGHT` and
`OPEN_LANE_EXCLUDE_BONDED_HEIGHT` (with the derived `OPEN_LANE_EXCLUDE_BONDED_EPOCH`) and their `else 1` retire twins
`BOND_ATTEST_OPTIONAL_HEIGHT`, `POOL_RETIRE_HEIGHT`, `BOND_CURVE_RETIRE_HEIGHT`, `OPEN_LANE_EXCLUDE_RETIRE_HEIGHT` were
deleted with their code after the betanet-8 reroll (below); `tests/test_gate_reroll_transfer.py` pins them as deleted.

### What the cleanup deletes

**Done for the savings-lane gates after the betanet-8 reroll (gen 27).** With the four "never" gates at 0 the savings
lane is plain stake with no device, no pools and no exclusion, so:

- `mining_ops.bonded_producer_registry` collapses to `return bonded_registry`;
- `mining_ops.open_lane_draw_registry` collapses to `return open_registry`;
- `mining_ops.bond_weight` and `bond_knee` lose their last caller;
- `reward_ops._pool_split`, the `pool` / `delegate` / `undelegate` transactions, the `pool_*` account fields, the
  `pool_revert` DB and `/pools` all go;
- the retire gates themselves become vacuous and go with them.

Three things deliberately stayed, because deleting them would have changed gen-27 behaviour: `pool`, `delegate` and
`undelegate` remain in `RESERVED_RECIPIENTS` with their per-block uniqueness key, and `validate_transaction` still
refuses them with the message the gen-25 branch raised at `POOL_HEIGHT = 0` ("staking pools are not enabled yet") —
falling through to the generic path would turn a refused tx into an accepted one. `/mining_status` keeps the fields
wallets read, at their fixed gen-27 values (`bond_attest_required: false`, `bond_plain: true`,
`open_excluded_bonded`); `bond_cap_active`, `pools_retired`, `bond_device_cap`, `bond_knee` and the delegation view
went. `tests/test_savings_lane_is_plain_stake.py` pins all of it.

**Slice 2, done after the betanet-8 reroll (gen 27): the `else 1` and from-epoch-0 gates.** Each constant and its gen-25
branch went; the rule is unconditional. What was kept, and why:

- `>= 1` (the gate's own value) where height 0 reaches the check: `validate_transaction` also runs at mempool
  admission with the tip's height, which is 0 on a genesis tip; a tx's own `max_block` may be 0; the exec node applies
  genesis from cursor -1, so `ExecState.rules_*`, `exec_state_bind.root_v2` (the exec root layout, which reaches
  the exec summaries in L1 `meta`) and the F3 call context keep `>= 1`; a settle cursor or a namespace's top attested
  cursor may be 0. Where the height is provably >= 1 — apply paths (genesis carries no transactions), a remote block
  (rebuilt at tip + 1), the challenger draw (behind the enrolment rule), enrolment records — the guard is gone.
- `stark.Rules` / `rules_at` / `with_rules` plumbing stays; `rules_for_height` returns `RULES_STRICT` for None or
  height >= 1 and `RULES_LEGACY` for height 0, exactly what the six gates computed.
- `epoch is None` stays in the lease helpers (`lease_epochs_for`, `recert_history_epochs`, `fidelity_step`), whose
  signatures still admit a legacy caller with no epoch. `records_bind.dividend_accrual_effects` lost its unmetered
  `epoch is None` branch with `DIV_CARRY_METER_EPOCH` (the SCHEDULED_CLEANUPS.md entry): every production caller passes
  an epoch >= 0.
- `/status` still serves `proof_rules` (every height 1) and `lease_v2_epoch` (0): the wallet reads them.
- `CHAIN_CLOCK_PACE` ends in the block time measured over the finished generation.

Proven by replaying the live betanet-8 chain from genesis through both trees (same state root as the live blocks at
every height) — see the slice-2 commit messages.

**Slice 3, done after the betanet-9 reroll (gen 28): the gen-27 gates.** Four parallel slices (the transaction rules;
the address format and the legacy claim; the settle floor, exec DA deadline, block-signature binding and dividend carry;
the ZK hardening: the asset-io refusal, the landing-height guards on the pinned asset binding, `records_bind._asset_escrow_derivable`, `stark.RULES_PRE_HARDEN`), each proven by replaying the live betanet-9 chain (blocks 1..5810) through
`CoreClient.produce_block(remote=True)` with the slice's tree and with main: every block accepted, the rebuilt hash, the
L1 state root and the L2 settled commitment identical at every height. Deleted paths: the `block_timestamp` certificate
clock and `cert_verdict`'s single check, the enrol-time TPM draw, the base-set EK root check, the raw device key as the
consensus key, the tpm_ready transfer fall-through, the pre-gate free-tx rules, the chain-less block-signature form at
heights >= 1, the pre-carry dividend branch, the format-1 derivation of KEY addresses (Python and every JS copy).
Kept: `>= 1` wherever height 0 reaches (see the protocol.py GATE LEDGER); the raw-bytes `device_binding_key` form and
the legacy-row eviction while devbind rows carried from betanet-8 exist; `legacy_address()` for `legacy_claim`; the
multisig address body; `/status` `address_format: 2` for the published TPM helper (whose Rust copy still carries a
format switch until its next release); `tools/rekey_v2.py` / `recover_keys.py`, which the carry runs only for a
gen-27 source (a gen-28 carry re-keys nothing and needs no `--known-keys`).
Proof tool: `tools/replay_chain.py` (fetch the chain once, replay main and the candidate from worktrees, compare) —
its docstring is the procedure.

Do this in a **follow-up commit after** the reroll is live and verified, never in the same one — the reroll commit
must be reviewable as "new genesis, same rules".

## What crosses a reroll (the carry, since 2026-10-10) — and how to see it before the day

Carried: L1 balances and bonded stake; identities (keys, registration, fidelity for EVERY carried identity, device
bindings, aliases, auth history); uncollected dividends and pending exits (folded into L1 balances); **every contract
by its id, with ALL of its storage and its pot** (execnode/exec_genesis.py, `tools/carry.py`; operator rule 2026-10-20:
"everything should be carried" — there is no reset and no pot refund in place of a carry), re-encoded into the new
generation's VM formats (doc/stwo/g5-carry.md: at gen 29, every owner digest, hash-keyed slot, asset id and the code
itself), with `carry_rebase` moving stored heights for the games that keep them (pets, autogame, the daily boards);
**exec assets** (records, holdings, allowances); the exec layer's **digest→address
registry** (`zk_addrs`), without which a carried contract's payout to a stored player reverts until that player calls
again. Every carried slot is an int (a string slot is a KVX record in the root, and no settle proof could extend the
genesis root). **Open invites carry** (since 2026-10-25): each under its id on the new chain (the id binds `CHAIN_ID`, so the carry recovers the link key and genesis re-derives the id), with the blocks it had left; `INVITE_ESCROW` must hold exactly their coins. Refunded to whoever funded them: open HTLC locks (a lock's expiry races a foreign-chain lock that keeps running during the reroll). **A contract with something in flight refuses
the carry** (since 2026-10-11): the carry names each blocker — "table N has open bets", "race N is not settled", "run N
has a leg in flight", "game N is open", and for pets every roll whose outcome is already visible at the tip ("hatch(N)",
"train_resolve(N)", "collect(N)", ... — all permissionless), and for autogame "run N is in the mists" (a live run
whose terrain aged past HORIZON at the tip: `advance(N)`, permissionless, concludes it) — settle, void, advance or
resolve them on the old chain and run the carry again. **One documented exception** (operator decision 2026-10-11): a
parked autogame run whose next terrain is already visible at the tip is still carried, its sixteen UNANSWERED tiles
redrawn once from a new-chain block. A parked run always sits on a visible terrain and only its owner can commit, so a
blocker would make autogame uncarryable whenever anyone has a run (and a reset loses every run); nothing committed is
redrawn, and a run the mists ended is never rescued (autogame.carry_rebase). There is no override: the old
`--allow-blockers` (reset that contract, refund its pot by attribution) was removed with the reset path on 2026-10-25.
The same refusal covers a slot the carry cannot re-encode (an unexplained hash key, an undeclared large value, a
module with no carry rule holding storage): `python3 tools/carry.py <copy of exec_state.json>` names every one, and
the module gains the hook it lacks before the reroll.
**The Stwo shielded pool carries** (since 2026-10-12, doc/stwo-migration.md §5.1 "The carry"): its commitments in
order, its nullifier set and `stwo_value` go into `genesis_data/exec_genesis.json`, so the new exec layer has the same
`stwo_root` and spent set, old notes spend against the carried root, and no holder unshields. Its block marks restart
empty (they name old-chain heights). SHIELD_ESCROW stays put. After the pending unshield exits are folded out, it must
hold at least `stwo_value` + in-pool fees, or the carry refuses. The surplus is carried as `pool_fees`, and L1 genesis
refuses unless SHIELD_ESCROW == `stwo_value + pool_fees`. Read the `carried Stwo pool` line of the dry run. Measured 2026-10-12
(exec cursor 176850, before the pool's gate): 0 notes, 1,123,000 raw carried as `pool_fees`, Δ = 0.
**Carried deposit notes stay restorable**: the same file keeps `stwo_deposits`, the public (depositor, amount, owner,
rho) of every carried note that came from a deposit — from the old chain's shield transactions and from the old exec
genesis's own records — because a wallet re-derives a deposit note's owner from its key and that rho, and the
transactions stay on the old chain. The exec node serves them at `/exec/stwo_carried_deposits?addr=`; the dry run prints
how many it kept. **L1 genesis refuses** a non-empty SHIELD_ESCROW that no exec genesis of the new generation accounts for
(file missing, wrong generation, no shielded section) — the only exception is gen 28's own uncarried 1,123,000 raw
(`genesis.UNCARRIED_SHIELD_ESCROW`, delete it in the gen-28 cleanup).
**Refused** (the carry will not run): notes in the other shielded pools (`shielded`, `field_pool`, `wide_pool`,
`app_state`), or any `pool_value` the Stwo pool's `stwo_value` does not explain. A carried wide pool would sit at depth 48
where the exec layer insists on 12 at genesis. Holders of those notes unshield first. Also refused: exec assets held by a
contract that would reset (the ledger of whose they are would be lost).
**One-time exception, gen 29 -> 30 only** (operator 2026-11-04): two e2e test NFTs in the deleted test wallet 5bc8d5… are
dropped (`tools/carry.DEAD_E2E_ASSETS`). The dry run's asset count is two lower for that reason. Delete the rule in the
reroll commit (SCHEDULED_CLEANUPS.md; a test fails until you do).

**Dry run, any day, read-only** — what the carry would do right now:

```bash
D=$(mktemp -d); mkdir -p $D/home/nado/index/state $D/home/nado/private
nado_venv/bin/python -c "import lmdb; e=lmdb.open('index/state', readonly=True, max_dbs=256); e.copy('$D/home/nado/index/state', compact=True)"
cp -a blocks $D/home/nado/                       # the carry reads invite_lock BODIES from the block files: without them
                                                 # every open invite's link key is "nowhere" and the carry refuses
cp exec_state.json $D/exec_state.json            # then, in a scratch worktree of this commit:
cp $D/exec_state.json ./exec_state.json && HOME=$D/home NADO_EXEC_STATE=$D/x.json NADO_EXEC_DA=$D/da \
  nado_venv/bin/python tools/alphanet6_carryforward.py --l1-tip <exec cursor> ; rm ./exec_state.json
```

`env.copy` takes a consistent snapshot under one read transaction; nothing is imported against the live database.
Read `CONSERVATION: OK (Δ=0)`, the carried pot lines, the `carried: N open invites` line and every `NOT CARRIED`
or `REFUSING` line. With `--l1-tip` the dry run runs every refusal `--write` would (since 2026-10-25; before that the
invite check ran only under `--write`, after it had written `genesis_alloc.dat`). `--help` prints this usage and opens
nothing. **Never run the tool without assigning HOME and the exec paths** to the copy: it opens `get_home()`'s database. Measured 2026-10-10 (tip
155141): Δ = 0, 27 contracts by id, 112.53 of 112.67 NADO of contract pots stay with their contracts; blockers: one
open dice bet, three unsettled hamster races. A rehearsal from that carry (generation bumped, loopback testnet, 6 s
blocks) built the genesis exactly — supply 166,418,297,612,303 raw = the carry total, BRIDGE_ESCROW = the carried pots,
carried fidelity intact — and finalized 16 blocks on 4 nodes.

## Runbook (as executed for gen 22, 23 and 24)

1. Audit exec state read-only over HTTP (`/exec/contracts`, `/exec/bridge`, `/exec/assets`).
2. Dry-run `tools/alphanet6_carryforward.py` against a **read-only LMDB copy**; it folds balances, bonded, dividends,
   pending withdrawals and the bridge, carries the Stwo pool (refusing if SHIELD_ESCROW does not back it), hard-asserts
   every OTHER shielded pool is empty, and refuses unless supply conserves exactly (Δ = 0).
3. Rehearse the source edit on a throwaway worktree (symlink `native/` in).
4. Back up the data directory.
5. **Stop the timers FIRST**, then the services: `systemctl stop nado-exec-keeper.timer nado-restart.path
   nado-bet-oracle.timer nado-faucet-rewards.timer && systemctl stop nado-watchtower nado-exec nado` (a fixed-point
   snapshot), and confirm both stay inactive past one keeper cycle (> 2 min). At the gen-29 reroll the services alone were
   stopped: `nado-exec-keeper.timer` (every 2 min, "start nado-exec if an update left it stopped") restarted `nado-exec` —
   and `nado` with it — 30 s later, the drain ran against a live node and the carry refused the cursor mismatch (failure
   mode 11). Back up AFTER the stop (a hot copy of LMDB is not a consistent one). Restart the timers after step 11.
6. **Drain the exec tail**: `python3 tools/exec_drain.py /root/nado/exec_state.json /root`. The exec node applies only
   finalized blocks, so at any stop it is ~45 blocks behind the tip, and those blocks hold real exec ops (dividend
   claims, deposits). The drain replays them with the exec node's own apply path and prints the tip.
7. Run the carry-forward tool `--write --l1-tip <that tip>`; confirm Δ = 0. It also records the identities PRESENT at
   the tip (a live lease); genesis leases exactly those, never every registered identity (see failure 6).
   **Into address format 2 (gen 27 → 28)** every address changes and the tool re-keys the carry (`tools/rekey_v2.py`).
   First recover the keys older generations recorded, from the backups' `index/state` (never the live one; the tool
   refuses it): `python3 tools/recover_keys.py /root/known_keys.json <backup>/index/state ...`, then pass
   `--known-keys /root/known_keys.json` to the carry, which refuses to run without it. Measured at gen 27: 871 accounts
   had never sent on gen 27, and older generations held the key of 535 of them (674 NADO); every such owner's wallet
   derives the new address from the key it already holds. The rest (~142 NADO, 332 accounts on 2026-09-28) stay at their old
   address until their owner's wallet claims them automatically with the key it holds (`legacy_claim`,
   `LEGACY_CLAIM_HEIGHT`; the operator accepted that a forger sharing an old address's 21 bytes could claim first).
8. Edit: `CHAIN_ID`, `GENESIS_TIMESTAMP`, **`CHAIN_GENERATION`** — the last is THE purge trigger; forgetting it means
   nothing purges. `CHAIN_ID` and `GENESIS_TIMESTAMP` must both be NEW values, never an earlier generation's: an FFG
   double-vote proof is bound to its chain only by the tx `chain_id`, so a reused `CHAIN_ID` makes an old
   generation's attestations slash evidence on the new chain (gens 26 and 27 shared both; no block was built on 26).
   `tests/test_slash_evidence_is_this_chain_only.py` refuses a pair it has seen before — add the new pair to its table.
   Delete `private/genesis_alloc.dat`. No gate edits are needed (see above).
9. `tests/test_genesis_alloc_format.py`, `tests/test_gate_reroll_transfer.py` (update its generation), commit.
10. `systemctl start nado` — the node self-purges on the generation mismatch. Check `/get_supply` equals the carry
   total and the node's `open:N` log line equals the tip's live collector count, then push and kick the wave **from a
   fleet node** (`http://<fleet-ip>:9173/update?wave=true`, failure 7) so the fleet purges too. Confirm unification by
   one block hash at a common height across every node.
11. Start exec and watchtower. **Contracts are carried, not redeployed** (since 2026-10-10, execnode/exec_genesis.py):
    the carry wrote `genesis_data/exec_genesis.json` — commit it with the other genesis files — and every exec node
    starts from it, so every contract keeps its id and no frontend needs rewiring. Every contract keeps all of its
    storage and its pot — the carry refuses rather than reset one ("What crosses a reroll" above). Confirm with
    `python3 -m execnode.games.redeploy` (with a carried genesis it only verifies that every frontend `CID` resolves to a
    live contract, and refuses to deploy). Nothing is refunded by hand. The Stwo pool carries in the same file: confirm
    `/exec/field_shielded` serves the old pool's `root`, `notes` and `nullifiers` (`"pool": "stwo"`), that
    `/exec/stwo_carried_deposits` serves as many records as the dry run kept, and that
    `/invariants` shows the `shielded` domain `ok` with delta 0.
12. Check `/status` → `jobs.problems` is empty (doc/jobs.md). The DEX price history resets itself on the new chain id.
13. Walk every page headless (every `static/*.html`, script errors and failed requests) — the betanet-8 walk found the
    wallet's reserve panel on a dead contract and the lend page broken since it was written.
14. Follow-up commits: the gate cleanup (done for gen 25 in two slices: e7a17f00, 9c6bf717 — replay the live chain
    through old and new code and require the same state root, as those did).

## Failure modes that have actually happened

1. **`CHAIN_GENERATION` not bumped** → nothing purges (fixed c3b5fb84).
2. **Generation marker absent** on a hand-installed layout → the node stamps instead of purging.
3. **Block-0 genesis checks are mute** on rolling/snapshot-booted nodes — they have no block 0 on disk.
4. **Snapshot re-infection**: purged nodes rebooted into the un-purged majority and adopted the old chain through
   quorum snapshots, which carry no genesis-descent proof — 7 of 10 nodes were back on the dead chain within minutes,
   and the old chain's weight froze the new chain's depth floor. The durable defence is the **height-vs-wallclock
   bound**: no chain of this genesis can be taller than about `2 × (now − GENESIS_TIMESTAMP) / BLOCK_TIME + 600`.
   Boot purges on-disk data over the bound, and status admission refuses peers advertising impossible heights or a
   mismatched `genesis_hash`.
5. **A splice edit can produce valid-but-wrong Python** (`f# comment` parses as a bare name): `py_compile` *and*
   import-smoke every edited module before restarting anything.
6. **Every registered identity leased at genesis** (betanet-8, gen 26): the open lane showed 79 collectors against 46
   live, because lapsed identities got a fresh lease and would have been drawn for slots they never fill. Caught before
   block 1 and re-rolled as gen 27. Before starting, check the node's `open:N` log line equals the tip's live count.
7. **The `/update` wave never leaves the push host**: the checkout you push from is already current, answers
   `up_to_date`, and only a node that actually UPDATED forwards the wave — and after a reroll its peer pool is empty
   anyway (every old-chain peer is refused). Kick two fleet nodes directly (`http://<ip>:9173/update?wave=true`).

8. **Non-device rows carried as device bindings** (found by the gen-28 rehearsal): `kv_ops.devbind_rows` returned the
   open-enrolment marker `tpmek:<identity>` — a packed string, indexed character by character — as a binding of address
   `"3"`. The gen-27 carry seeded 7 of them into genesis; the gen-28 re-key refused on them. The table also holds
   `evict:`, `lease:` and `tpm:<enrol id>` rows; devbind_rows now skips all of them by name or shape
   (`tests/test_carry_devices_only.py`).
9. **An address hard-coded from a 42-hex BODY survives a format switch unnoticed** (gen-28 rehearsal):
   `protocol.GENESIS_ADDRESS` (built from `_GENESIS_BODY`) and the faucet contract's `OPERATOR`
   (`make_address(<body>)`, which under format 2 hashes the body into an address nobody holds — every prize payout would
   have reverted on the operator check) were missed by a sweep for full 46-char literals.
   `tests/test_operator_addresses_follow_the_format.py` pins every hard-coded operator address to the live format and
   fails on any unlisted 42/46-hex literal.
10. **"Below the gate" tests at a reroll.** Every gen-27 gate becomes 1, so a test that reproduces the old rule at a real
    gen-27 height finds no "below" left and fails. The fix keeps the property: the test sets the gate it probes to the
    gen-27 value for its below-gate half (`GEN27_GATE`, `NARROW_GATE`) and restores the live one — never delete the check.

11. **The exec keeper restarts a stopped node** (gen-29 reroll, 2026-10-27): stopping `nado-exec`/`nado` alone is undone
    within two minutes by `nado-exec-keeper.timer`, which starts `nado-exec` (and so `nado`). The drain then raced a live
    exec node, whose own save overwrote the drained state; the carry refused ("exec cursor … is behind the L1 tip") and
    nothing was lost. Step 5 now stops the timers and the restart bridge first and confirms the services stay down.

## Gen 29 (betanet-10): the Stwo reroll

EXECUTED 2026-10-27 ~06:00 CET (commit 23b2aa00 on main; genesis block hash 328a2f12…, GENESIS_TIMESTAMP 1793077097).
Carried at L1 tip 380389 (exec drained 380344..380389): 208,232,765,104,524 raw, Δ = 0; 1,099 accounts (1,285 alloc
rows), identity fields for 953, 269 device bindings, 130 aliases, 3 auth histories, 54 present identities (the open lane
held exactly 54 at block 0), 2 open invites; 27 contracts carried by id into the BLAKE2s/M31 exec layer with every slot
and pot (1,112,315,207,119 raw escrowed); the Stwo pool empty. All six fleet nodes on 23b2aa00 within ~3 min of the push,
one block-11 hash (5bbb8085…) on every node; finality engaged (finalized 16 at tip 61); /invariants all five domains ok
(supply, bridge, shielded Δ = 0); the first settle (exec cursor 0, the carried genesis root ab3a99f4…) landed on L1;
every frontend CID resolves to a live contract; a headless walk of all 26 public sites found no script error and no
failed request. Backup: /root/reroll-backup-gen28-final-1793076975.
Pre-reroll pass: the full suite on the release and on the gen-29 tree, the toolchain Stwo set and the free-cell probe,
the loopback testnet on both trees, both wallet walks on gen 29, a 60,000-block replay IDENTICAL, the carry dry run.
The one incident was failure mode 11 (the exec keeper restarted the stopped node; caught by the carry's refusal, step 5
now stops the timers first).

## Gen 28 (betanet-9): address format 2

Every address changes (`tools/rekey_v2.py`, `tools/recover_keys.py`). Carried 2026-09-29 at L1 tip 45872 (exec drained
45827..45872): 137,077,938,764,879 raw, Δ = 0; 1,249 accounts, 913 re-keyed (535 with a key recovered from an older
generation's backup), 332 keyless kept at their old address for `legacy_claim`, 4 relay seeds dropped (never produced,
no key on any chain; their coins carry), 135 device bindings, 8 aliases, 47 present identities; 99.2 NADO of contract
pots refunded to the operator (the faucet bank). The operator's addresses: `ebd27698…` → `3cc4c44a…` (settle anchor,
faucet/sovereign fixed cids, faucet operator), `27f2870b…` → `b7a08de8…` (genesis address, the wallet's auto-vote
default; the gen-27 default list follows forward). Chain clock re-anchored to 6.50 s (65 ds).
A node whose keyfile carries `account` (written by `scripts/auth_cli.py` after a rotation) names its OLD address and must
be re-pointed after the reroll; at the rehearsal the only rotated account (`c677679c…` → `f02d7729…`) was no fleet node.
Wallets need nothing: an account address is always derived from the base HD key, and the signer child is re-found by
scanning against the carried auth config.

Verify unification by comparing a block hash at a **common height**, never by comparing tips.

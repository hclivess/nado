"""EVERY CONSENSUS GATE TRANSFERS AT A REROLL (protocol.py "GATE LEDGER", 2026-09-09).

A gate written as a bare height (`POOL_HEIGHT = 6000`) silently survives a reroll: the fresh chain would leave the
rule off for its first 6,000 blocks. Every gate is therefore `<live height> if CHAIN_GENERATION == <gen> else <x>`,
and this test pins BOTH halves:
  1. the live value still equals what the running chain uses (a reroll edit must never change live consensus);
  2. the reroll value is the one the ledger documents — 1 = live from block 1 / epoch 0, 0 = never (dead code to
     delete in the cleanup pass);
  3. no gate constant is left unkeyed (a new one added without a reroll branch fails here);
  4. the gates already cleaned up after a reroll stay DELETED — every gen-25 gate, since the betanet-8 cleanup, and the
     gen-27 gates cleaned up after the betanet-9 reroll.
Run: python3 tests/test_gate_reroll_transfer.py
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import _harness
_harness.isolate("nado-gates-")
_fails = []

# gate -> value on a fresh chain. 1 = live from genesis, 0 = never (its code path is cleanup fodder).
REROLL = {
    # DEVICE_ATTEST_HEIGHT is a plain 1 (not generation-keyed). Every gen-27 and gen-28 gate is gone (see DELETED).
    "DEVICE_ATTEST_HEIGHT": 1,
    "EXEC_ADDR_ROOT_HEIGHT": 1,                # gen 29: the zkvm digest registry is committed in the exec root (G4)
    "EXEC_CARRY_ROOT_HEIGHT": 1,               # gen 29: the dividend carry is committed in the exec root (G8 prerequisite)
    "EXEC_ASSET_ID_ROOT_HEIGHT": 1,            # gen 29 (115000): every asset's id is committed in the exec root (G8 prerequisite)
    "STWO_SETTLE_HEIGHT": 1,                   # gen 29 (809400): a settle carries a Stwo proof of its span (G8)
    "STWO_FOLD_HEIGHT": 1,                     # gen 29 DORMANT (1 << 62): a settle's Stwo proof may be folded (#247)
    "SETTLE_FIELDS_HEIGHT": 1,                 # gen 29 (86400): a settle's retired proof fields are refused by key
    "STWO_JS_GRIND_HEIGHT": 1,                 # gen 29 DORMANT (1 << 62): a Stwo spend grinds before LogUp and composition
    "SIG_SCHEME_KEYS_HEIGHT": 1,               # gen 29 (123000): multisig members and auth keys sign with any offered scheme
    "MSIG_PAY_FLEXIBLE_HEIGHT": 1,             # gen 29 (123000): a payment to a multisig account lands in its window
    "MSIG_MEMBER_AUTH_HEIGHT": 1,              # gen 29 (124500): a protected multisig member signs with its current key
    "REFERRAL_TREE_HEIGHT": 1,                 # gen 29 (487500): halving referral tree, reusable invites, one gift an identity
    "SIG_EVERYWHERE_HEIGHT": 1,                # gen 29 (570420): every offered scheme registers, bonds, attests and logs in
    "ALIAS_MARKET_HEIGHT": 1,                  # gen 29 (585780): names are listed / bought on L1; registering needs an identity + 1 NADO
    "SLHDSA128F_HEIGHT": 1,                    # gen 29 (609480): SLH-DSA-SHA2-128f, the fast hash-based set
    "SLH_EVERYWHERE_HEIGHT": 1,                # gen 29 (610740): SLH-DSA-128f invite keys, a scheme-sized byte cap
    "TRANSFER_HOLD_HEIGHT": 1,                 # gen 29 (613080): a protected account's payments wait, cancellable
    "DEVICE_ATTEST_EK_ROOTS_V3_HEIGHT": 1,     # gen 29 (640080): Infineon OPTIGA RSA Root CA 2 + ST's STSAFE RSA Root CA 02
    "DEVICE_ATTEST_EK_ROOTS_V4_HEIGHT": 1,     # gen 29 (725400): Nuvoton 2210 + ST's EK root key + Infineon RSA Root CA 3
    "RENEW_KEY_HEIGHT": 1,                     # gen 29: an auth config's renew-only key renews the bound device (#228)
    "TPM_HELLO_SIGNUP_CLOSED_HEIGHT": 1,       # gen 29 (701700): a Windows Hello statement renews, never binds a new identity
    "TPM_HELLO_RETIRED_HEIGHT": 1,             # gen 29 DORMANT (1 << 62): the next chain accepts no Windows Hello at all
    "ANDROID_KEY_ORIGIN_HEIGHT": 1,            # gen 29 (706680): a phone statement needs a locked phone and a pinned app
    "TPM_EK_GUARD_HEIGHT": 1,                  # gen 29 (706800): a chip stays with its live identity; its key is RSA
    "DEVICE_SUPERSEDED_GUARD_HEIGHT": 1,       # gen 29 (717300): a device key an identity replaced backs no second identity
    "ANDROID_APP_SIGNUP_HEIGHT": 1,            # gen 29 (720000): phones sign up with the NADO app; the passkey only renews
    "ANDROID_RKP_CHAIN_HEIGHT": 1,             # gen 29 (720600): a phone key binds only under the remote-provisioning chain
    "ANDROID_APP_DEVICE_HEIGHT": 1,            # gen 29 (729000): a NADO-app statement binds on its attested phone id
    "ANDROID_KEY_EXT_UNIQUE_HEIGHT": 1,        # gen 29 (733080): an android-key leaf repeating an extension is refused
    "ANDROID_ROT_DER_HEIGHT": 1,               # gen 29 (756000): a root of trust's lock and boot fields are one byte each
    "PHONE_KEY_RETURN_HEIGHT": 1,              # gen 29 (765600): a key back at its own identity after a season starts none
    "PHONE_KEY_SEASON_HEIGHT": 1,              # gen 29 (733800): a phone key new to an identity earns after it has lasted
    "TPM_AIK_FLOOR_HEIGHT": 1,                 # gen 29 (735180): a tpm_enrol attestation key is RSA >= 2048
    "TPM_EXPIRY_INDEX_HEIGHT": 1,              # gen 29 (750600): enrolment records keep an expiry index row
    "ATTEST_CHAIN_STRICT_HEIGHT": 1,           # gen 29 (751200): every chain issuer must be allowed to vouch
    "TPM_ENROL_OPENER_HEIGHT": 1,              # gen 29 (751800): an enrolment's id binds its opener
    "TPM_ENROL_BOND_KEY_HEIGHT": 1,            # gen 29 (755400): a bonded enrolment is one per (chip, sender) per block
    "TPM_ENROL_BOND_HEIGHT": 1,                # gen 29 (751080): a bonded tpm_enrol opens beside a live one of its chip
    "SNAPSHOT_REGSNAP_WINDOW_HEIGHT": 1,       # gen 29 (809000): a snapshot carries 400 epochs of registry snapshots
    "HTLC_EXACT_FORM_HEIGHT": 1,               # gen 29 (913800): swap secrets are 32 bytes, hashlocks lowercase
    "ANDROID_STORE_KEY_HEIGHT": 1,             # gen 29 live 891660: the app's second signing key (#263)
    "DEVICE_KIND_CAP_HEIGHT": 1,               # gen 29 (838200): no kind of device holds over two thirds (#270)
    "DEVICE_GROUP_CAP_HEIGHT": 1,              # gen 29 (843000): no certificate group holds over a third (#270)
    "CLOCK_SLEW_HEIGHT": 1,                    # gen 29 (880000): contract TIME slows until it meets real time (#267)
    "BUNDLE_NESTING_HEIGHT": 1,                # gen 29 (830100): a private transfer's bundle nests at most 64 deep
    "BLOCK_LEDGER_HEIGHT": 1,                  # gen 29 (827400): one block's draws are counted over the whole block
    "UNBOND_STOPS_EARNING_HEIGHT": 1,          # gen 29 (777000): a pending unbond earns nothing and can be cancelled
    # (every gen-25 gate is gone: slice 1 deleted the "never" gates with their code, slice 2 inlined the "from block 1"
    #  and "from epoch 0" gates as unconditional rules — see DELETED below)
}
# Gates cleaned up after the betanet-8 reroll (doc/reroll.md §"What the cleanup deletes"). They must stay gone: a
# re-added constant with the old name would read as a live switch for code that no longer branches on it.
DELETED = (
    # slice 1: reroll value 0 (never) and their retire twins — deleted with their code paths
    "BOND_DEVICE_CAP_HEIGHT", "BOND_WEIGHT_CURVE_HEIGHT", "POOL_HEIGHT", "OPEN_LANE_EXCLUDE_BONDED_HEIGHT",
    "OPEN_LANE_EXCLUDE_BONDED_EPOCH", "BOND_ATTEST_OPTIONAL_HEIGHT", "POOL_RETIRE_HEIGHT",
    "BOND_CURVE_RETIRE_HEIGHT", "OPEN_LANE_EXCLUDE_RETIRE_HEIGHT",
    # slice 2: reroll value 1 (from block 1) — the rule is unconditional (a `>= 1` survives only where height 0 reaches)
    "DEVICE_BIND_HEIGHT", "DEVICE_BIND_STRICT_HEIGHT", "DEVICE_BIND_PERMANENT_HEIGHT", "DEVICE_REBIND_INSTANT_HEIGHT",
    "DEVICE_BIND_PERMANENT_EK_HEIGHT", "DEVICE_ATTEST_TPM_ANY_AAGUID_HEIGHT", "DEVICE_ATTEST_TREZOR_SERIAL_OPTIONAL_HEIGHT",
    "DEVICE_ATTEST_EK_HEIGHT", "DEVICE_ATTEST_EK_SHORT_HEIGHT", "DEVICE_ATTEST_EK_ROOTS_V2_HEIGHT",
    "DEVICE_ATTEST_EK_PROVEN_HEIGHT", "DEVICE_ATTEST_EK_READY_HEIGHT", "TX_AT_MOST_ONCE_STRICT_HEIGHT",
    "PROOF_BIND_HEIGHT", "EXEC_RULES_V2_HEIGHT", "PROOF_BLOCK_SELECTOR_HEIGHT", "REVIEW_R2_HEIGHT",
    "PROOF_TRACE_LDT_HEIGHT", "PROOF_FIXED_CID_HEIGHT", "PRIVACY_PAUSE_HEIGHT", "PROOF_QUERY_FULL_HEIGHT",
    "ADDRESS_KEY_BIND_HEIGHT", "SETTLE_ANCHOR_HEIGHT", "SLASH_DEDUP_HEIGHT", "EXEC_CTX_CURRENT_HEIGHT",
    "EXEC_ROOT_V2_HEIGHT", "SHIELD_WIDE_HEIGHT",
    # slice 2: reroll value 0 on an epoch comparison (from epoch 0 = always)
    "LEASE_V2_EPOCH", "DIVIDEND_ATTESTED_EPOCH", "DIVIDEND_WEIGHT_CAP_V2_EPOCH", "DIV_CARRY_METER_EPOCH",
    "lease_v2_at",
    # after the betanet-9 reroll (gen 28): gen-27 gates whose reroll value was 1 — the rule is unconditional, `>= 1`
    # surviving only where height 0 reaches the check (mempool admission on a genesis tip, a tx's own max_block, the exec
    # DA deadline at genesis, height-0 block-signature messages and slash evidence)
    "SPAM_HARDEN_HEIGHT", "TX_HEX_CANONICAL_HEIGHT", "DEVICE_BIND_CANONICAL_HEIGHT", "EK_ENROL_ROOTS_AT_HEIGHT",
    "TPM_DRAW_UNGRINDABLE_HEIGHT", "CERT_CLOCK_HEIGHT",
    "SETTLE_STAKE_FLOOR_HEIGHT", "EXEC_DA_DEADLINE_HEIGHT", "BLOCK_SIG_CHAIN_BIND_HEIGHT", "DIVIDEND_CARRY_EPOCH",
    "ADDRESS_FORMAT",        # `1 if == 27 else 2`: format 2 is unconditional (ADDRESS_CHECKSUM 4 / ADDRESS_LENGTH 50 are plain)
    "LEGACY_CLAIM_HEIGHT",   # the legacy claim is valid from block 1; `>= 1` kept at validation (mempool on a genesis tip)
    "ZK_HARDEN_HEIGHT",      # no `>= 1` site left: calls_commit._leaf_value's cursor-0 narrow leaf went 2026-10-28
                             # (unreachable), shielded_wide.depth_at and stark.rules_for_height in G9 slices 5 and 4
    # G9 slice 3 (gen 29): every gen-28 gate, reroll value 1 — the rule is unconditional. `>= 1` survives only where
    # height 0 (or no height) reaches the check; protocol.py's GATE LEDGER names each site.
    "TPM_POOL_CHALLENGER_ACTS_HEIGHT", "TPM_POOL_V2_HEIGHT", "TPM_ENROL_V3_HEIGHT", "TPM_RETRY_OWNER_HEIGHT",
    "EVICT_VOIDS_EPOCH_HEIGHT", "CARRY_FIDELITY_ALL_HEIGHT",
    "BEACON_EXTEND_HEIGHT", "REVEAL_SEATLESS_HEIGHT", "RANDAO_MISS_POOL_HEIGHT", "REGISTRY_SNAPSHOT_HEIGHT",
    "AGREED_TIME_SEATS_HEIGHT",
    "STWO_POOL_HEIGHT", "WIDE_DEPOSIT_CLOSE_HEIGHT", "STWO_FEE_TO_HEIGHT", "STWO_JS_128_HEIGHT",
    "REFERRAL_HEIGHT", "BLOCK_BUDGET_HEIGHT", "EXEC_BUDGET_V2_HEIGHT", "SIG_SCHEMES_HEIGHT",
    "BLAKE_EXEC_HEIGHT",
    # G9 slice 5c (gen 29): the legacy BLAKE2b pool's two closing gates FIRED (10000, 14000) and the chain carries no legacy
    # shield / shielded_transfer below them (measured) — both refusals are unconditional and execnode/shielded.py is gone
    "LEGACY_SHIELD_CLOSE_HEIGHT", "LEGACY_TRANSFER_CLOSE_HEIGHT",
    # gen 29, retired 2026-10-28: no code event below exec cursor 19000, so a code leaf is the whole digest everywhere
    "CODE_COMMIT_WIDE_HEIGHT",
)


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f": {detail}"))
    if not cond:
        _fails.append(name)


def main():
    import protocol as P
    src = open(os.path.join(ROOT, "protocol.py")).read()
    check("this test tracks the live generation (gen 29 since the betanet-10 reroll)", P.CHAIN_GENERATION == 29, P.CHAIN_GENERATION)

    for name, want in sorted(REROLL.items()):
        m = re.search(r"^" + name + r" = ([^#\n]+)", src, re.M)
        if not m:
            check(f"{name}: found in protocol.py", False)
            continue
        expr = m.group(1).strip()
        # evaluated at the LIVE generation and the next one: a gen-25 gate already runs its reroll value on gen 27
        # (its gen-25 branch is history), a gate added on gen 27 runs its live height now and `want` at the next reroll
        live = eval(expr, {"CHAIN_GENERATION": P.CHAIN_GENERATION})   # noqa: S307 - our own constant expression
        nxt = eval(expr, {"CHAIN_GENERATION": P.CHAIN_GENERATION + 1})
        check(f"{name}: live value unchanged", live == getattr(P, name), f"{live} != {getattr(P, name)}")
        check(f"{name}: reroll value {want}", nxt == want, f"got {nxt}")
        if live not in (0, 1):                                # a real live height MUST carry the branch
            check(f"{name}: keyed on CHAIN_GENERATION", f"CHAIN_GENERATION == {P.CHAIN_GENERATION}" in expr, expr)

    # 3. nothing new slipped in unkeyed: every *_HEIGHT / *_EPOCH gate is either in the ledger or a plain parameter
    declared = set(re.findall(r"^([A-Z][A-Z0-9_]*(?:HEIGHT|EPOCH)) = ", src, re.M))
    unkeyed = {n for n in declared - set(REROLL)
               if isinstance(getattr(P, n, None), int) and getattr(P, n) > 1}
    not_gates = {"GENESIS_TIMESTAMP",          # a timestamp, not a switch
                 "GC_MAX_PER_EPOCH",           # a per-boundary work bound
                 "STWO_PAUSE_HEIGHT"}          # an emergency switch, never on every generation until a release sets it
    check("no gate constant is missing from the ledger", not (unkeyed - not_gates), sorted(unkeyed - not_gates))
    check("the cleaned-up gates stay deleted", not any(hasattr(P, n) or re.search(r"^" + n + r" = ", src, re.M) for n in DELETED),
          [n for n in DELETED if hasattr(P, n) or re.search(r"^" + n + r" = ", src, re.M)])
    check("no gen-25 branch is left in protocol.py", "CHAIN_GENERATION == 25" not in src)
    # the address format's dependants are plain constants now (format 2: a 4-byte checksum, 50 characters)
    check("ADDRESS_CHECKSUM / ADDRESS_LENGTH are format 2's plain values",
          P.ADDRESS_CHECKSUM == 4 and P.ADDRESS_LENGTH == 50
          and re.search(r"^ADDRESS_CHECKSUM = 4\b", src, re.M) is not None, (P.ADDRESS_CHECKSUM, P.ADDRESS_LENGTH))

    # 3a. the EXEC_ROOT_V2 layout stamps the prover's call context with the block being applied, which only holds
    #     once the F3 context (the cursor advanced BEFORE the block's blobs run) is in force — so the layout switch
    #     can never precede the context switch. Both gates are inlined as `>= 1` (genesis, h = 0, below both):
    #     pin that the two sites still switch at the same height. Read as SOURCE — importing execnode.execnode would
    #     open the exec state relative to the working directory (CLAUDE.md rule 4).
    #     The F3 site lives in execnode/block_apply.py since 2026-10-27 (the exec node and the gen-29 span verifier share
    #     it), so it is read there, and execnode.py must still open every block through it.
    #     The layout switch is block_calls' inlined `v2 = h >= 1` since G9 slice 4 (exec_state_bind.root_v2 went with
    #     execnode/stark).
    esb = open(os.path.join(ROOT, "execnode", "calls_commit.py")).read()
    exn = open(os.path.join(ROOT, "execnode", "block_apply.py")).read()
    rv = re.search(r"^    v2 = h >= (\d+)$", esb, re.M)
    cv = re.search(r"_st\._applying = h.*?if int\(h\) >= (\d+):\n\s+# F3", exn, re.S)
    en = open(os.path.join(ROOT, "execnode", "execnode.py")).read()
    sb = open(os.path.join(ROOT, "execnode", "settle_b2.py")).read()
    check("the exec node and the span verifier both open each block through block_apply.begin",
          "_BA.begin(states_map, h)" in en and "block_apply.begin(states, h)" in sb)
    check("the exec root v2 layout switches at height 1", bool(rv) and rv.group(1) == "1", rv and rv.group(1))
    check("the F3 call context switches at height 1", bool(cv) and cv.group(1) == "1", cv and cv.group(1))
    check("the root layout never precedes the call context", bool(rv and cv) and int(rv.group(1)) >= int(cv.group(1)))

    # 3b. the chain clock cadence is re-anchored at every reroll (C3, 2026-09-23): gen 25 ran 60 ds, gen 27 64 ds; the
    #     betanet-9 reroll set gen 27's measured 6.50 s over its last 10,000 blocks
    check("CHAIN_CLOCK_CADENCE_DS: the measured 6.50 s (65 ds)", P.CHAIN_CLOCK_CADENCE_DS == 65)
    check("chain_clock runs at 6.5 s up to CLOCK_SLEW_HEIGHT", all(P.chain_clock(h) == P.GENESIS_TIMESTAMP + h * 65 // 10 for h in (0, 1, 7, 209400, P.CLOCK_SLEW_HEIGHT)))

    # 3c. a Stwo settle needs the carry committed in its span's pre root (ops/settle_chain.carry_refusal): the settle gate
    #     may never fire before the carry gate, or every Stwo settle between them is refused (live AND at a reroll)
    for g in (P.CHAIN_GENERATION, P.CHAIN_GENERATION + 1):
        _v = {n: eval(re.search(r"^" + n + r" = ([^#\n]+)", src, re.M).group(1).strip(), {"CHAIN_GENERATION": g})  # noqa: S307
              for n in ("STWO_SETTLE_HEIGHT", "STWO_FOLD_HEIGHT", "EXEC_CARRY_ROOT_HEIGHT", "EXEC_ASSET_ID_ROOT_HEIGHT")}
        # a folded settlement proves what an unfolded one does: it may never be accepted before the unfolded one is
        check(f"generation {g}: STWO_FOLD_HEIGHT >= STWO_SETTLE_HEIGHT", _v["STWO_FOLD_HEIGHT"] >= _v["STWO_SETTLE_HEIGHT"] >= 1, _v)
        check(f"generation {g}: STWO_SETTLE_HEIGHT >= EXEC_CARRY_ROOT_HEIGHT",
              _v["STWO_SETTLE_HEIGHT"] >= _v["EXEC_CARRY_ROOT_HEIGHT"] >= 1, _v)
        # ...and the asset ids: below EXEC_ASSET_ID_ROOT_HEIGHT a span that asks for a missing asset is unprovable, so a
        # Stwo settle gate firing first would stall settlement at the first asset_create (measured: 4 shadow spans)
        check(f"generation {g}: STWO_SETTLE_HEIGHT >= EXEC_ASSET_ID_ROOT_HEIGHT",
              _v["STWO_SETTLE_HEIGHT"] >= _v["EXEC_ASSET_ID_ROOT_HEIGHT"] >= 1, _v)
    # ...and the exec node's memoised root moves at the carry gate (block_apply.close touches the state there)
    check("block_apply.close touches the state at a root-shape gate", "_B2.projection_gate_at(h)" in exn
          and "_st._touch()" in exn)

    # 4. the ledger comment exists and names the cleanup
    check("protocol.py carries the GATE LEDGER", "GATE LEDGER" in src and "THE SAVINGS LANE IS PLAIN STAKE" in src)
    return 0 if not _fails else 1


if __name__ == "__main__":
    sys.exit(main())

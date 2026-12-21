"""Every contract builds byte-identical code for the 256-bit VM — the code generation 29 deployed.

A contract's code is part of its cid, of its code leaf in every settled exec root, and of what the carry matches a
contract against (tools/carry.module_of: the module whose build() IS the contract's code). G9 slice 3b deleted the field
VM (execnode/zkvm.py) and with it the assembler's v1 ISA, every builder's `isa=` switch, the v1 branches of the pets,
otc, faucet, hexholm, stormhold and scrapline builders and the field digest the faucet's source baked in. None of that
may move a single instruction of what build() emits, so:
  1. every game module's build() hashes to the value build() (= build("v2")) gave on deployed main 2cb36e73, before the
     deletion — all 27 of them (and the contracts deployed since: PINS says which and when); and the zkvm_examples
     library likewise;
  2. every build passes zkvm2's deploy gate and carries no alghash round opcode;
  3. the builders and the assembler take no instruction-set argument (a second ISA cannot come back unnoticed): a
     builder takes no argument at all, except the deployment values DEPLOY_ARGS names — each with a default, so the
     pinned build() is the deployed one.
A pin that moves is a contract that would no longer match its deployed code: fix the builder, never the pin, unless the
change is a deliberate, gated contract upgrade.

Run: python3 tests/test_every_contract_builds_byte_identical_for_the_256_bit_vm.py
"""
import _harness
HOME = _harness.isolate("nado-test-build-pins-")
import hashlib
import importlib
import inspect
import json
import os

from execnode import zkvm2, zkvmasm, zkvm_examples

T = _harness.Report()

# sha256(canonical JSON)[:32] of build() on 2cb36e73 (deployed main), recorded before G9 slice 3b touched a builder.
# EXCEPT reversi, re-pinned DELIBERATELY on 2026-10-28: the pin had frozen a bug. reversi wrote a negative direction as
# the Goldilocks literal `d % P` (the field VM's -|d|); on the 256-bit word that is a huge positive offset, so the four
# negative directions never flipped and a move legal only through one of them was refused. The fix (reversi._word:
# d % 2^256) changes those immediates and nothing else; the deployed contract c3e4ec9b... takes it as an in-place
# upgrade (execnode/games/deploy.py --upgrade). Old pin bd299b5cea3592aec21e71b70481b7b4. Pinned behaviourally by
# tests/test_reversi_flips_in_every_direction_on_the_256_bit_vm.py.
PINS = {
    "autogame": "a944aa98febeaa4506033e917d151194", "battleship": "ea71027c6c935d8e11ad157c58449680",
    "bet": "ef898a89e973b4c1fd2dfe088c727a38", "blackjack": "cb5455a3532f7919f5dfe8b96b65f4b9",
    "chess": "0596155c4dd08f436cca88ba815407ce", "coinflip": "137d008be69ab3a2357e4c5836cbbc5c",
    "connect4": "dbfd066125cdc68d799d6e5974ab719c",
    # dex, re-pinned DELIBERATELY on 2026-11-11 (old pin 4c0d493a50642aec6df80b08185c17ba): the launchpad (9c8ebea8) and
    # the per-block batches (65aeeb81), both 2026-11-07, were in-place upgrades of the deployed contract and neither
    # moved the pin, so this test was red for four days (#189). MEASURED before re-pinning, not assumed: the code the
    # exec node holds for 08b256c6278ef1f6... (/exec/contract) hashes to this value.
    "dex": "9169e5f83b91006c5ff3b2e74b2b5ba3",
    "dice": "4c0c7edabfba8e1611723a6fa91fe093", "farkle": "d4d09e98decb5b90b3e9d601d17aac46",
    # faucet, re-pinned DELIBERATELY on 2026-12-07 (old pin a7727680bfb43efbb27029d72519b9da — MEASURED first: the code the
    # exec node held for cid "faucet" hashed to it): pay-per-post pays from the faucet (#218, operator "replace it with
    # faucet, one point of management", "upgrade contract in place") — post_reward / post_paid added, fund / reward /
    # defund byte-identical. Behaviour: tests/test_the_faucet_pays_a_post_once_to_its_judge_within_its_cap.py.
    # AND AGAIN the same day (old pin 871cf7745d9ae703b38caefa7013826c — the settled code on chain, measured): post_reward
    # made operator-only, the separate judge address removed (operator: "judge doesnt have to be a separate contract address").
    "faucet": "9314560bd6f58cedbe8958ace8e551b3", "hamster": "c3fa475444686ec0e07e3d860603e6c8",
    "hexholm": "fb2beedd7d9512612bedf6b66d48aadb", "holdem": "33a9aa64ca61443425855809ec5b2d03",
    # land, 2026-11-11: the Land contract (new; no earlier build to match) — it shipped without a pin (#189). Measured
    # the same way: the exec node's code for e7dfe9aa3cbb4b0c... hashes to this value.
    "land": "29247a8ec984c6b3497de7eb0cd597ae",
    # airdrop, 2026-12-13 (#224): new — no earlier build to match; open campaigns (create_open / grant) added before its
    # first deploy. Its cid is fixed by this code: the relay's deployer + nonce a5 -> 1ddc97b89bc990dbc87bf2191285efa1
    # (static/interface.js AIRDROP_CID); a change here moves that cid.
    "airdrop": "ce956191d8ff975d4717b0d7f91f2587",
    "lend": "578d7a1f2cd7a53396f073f69921dade", "mines": "3da1aee0859528f17e6bd36caed7ea2c",
    "nft": "418822929912f013fe3cb5292f5091e4",   # 2026-11-01: the NFT marketplace (new; no earlier build to match)
    # pets, re-pinned DELIBERATELY on 2026-12-20 (old pin 18f3cf11760a07b9709292abbf678550 — MEASURED first: the code the
    # exec node held for 46490de9bfb9db59... hashed to it): fuse charges the essence it was always priced in (FUSE_ESSENCE,
    # the page's "Fusing costs"), upgraded in place; tests/test_pets_homestead.py pins all four materials exactly.
    # otc, re-pinned DELIBERATELY on 2026-12-15 (old pin e560afe7f1165ef6384049cccec09cd9 — MEASURED first: the code the exec
    # node held for 83562ce0cf5ee023... hashed to it): an order is taken in parts (#236) — fill_part / arm added, a part
    # releasing back to its order, fill / bind / settle refusing what a part changes; a whole swap byte-identical, and an
    # in-place upgrade mid-swap changes nothing (tests/test_an_order_fills_in_parts_each_under_its_own_secret.py).
    "otc": "2229337cd6693fb4c9c22e86cf4a8bab",
    # pets, re-pinned DELIBERATELY on 2026-12-21 (old pin 25fc06c764e9425ed2038e323bf31570): #249 deterministic rules —
    # the gene is H(egg id) and the price follows its tier, training is a progress meter, battles are open and settle on
    # accept, finds and rerolls follow public counters. In-place upgrade of cid 46490de9...
    "pets": "9266b3efc8034bff4701ab37d4c1740a",
    "pool": "c963f9f838439b87dc2db2d6996a98ac", "reserve": "eab74c5320347bc2e5134e90eac510f3",
    "reversi": "ab009904c8260c41b37b97f174c4799e", "roulette": "46ea1f569de58b423cead372ee448617",
    "scrapline": "b1691cb688a429020bfd2ccf9974999c", "slots": "6524fab380bdf95a2aaa06c0aec6cd17",
    "sovereign": "5679201159937d06742117e164d2c2c2", "stormhold": "cfb003d37775201200fe1e89ea0d348c",
    "tictactoe": "c7d3b61a51537a07c35e7dd8a9330cfb",
}
EXAMPLE_PINS = {"commit_box": "e614388f12a6b5c7105dd3c3f57ca1bf", "counter": "f6f94cddd27ea718cf4a9d0d11486c86",
                "tip_jar": "16e5516fa26cc7ef74d048f6c7196640"}


def h(code):
    return hashlib.sha256(json.dumps(code, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:32]


GAMES = sorted(f[:-3] for f in os.listdir(os.path.join(_harness.ROOT, "execnode", "games"))
               if f.endswith(".py") and not f.startswith("_") and f not in ("deploy.py", "redeploy.py"))
T.check("1. the %d contracts are the pinned ones" % len(PINS), GAMES == sorted(PINS), sorted(set(GAMES) ^ set(PINS)))
builds = {g: json.loads(json.dumps(importlib.import_module("execnode.games." + g).build())) for g in GAMES}
moved = {g: h(c) for g, c in builds.items() if h(c) != PINS.get(g)}
T.check("1. every build() is byte-identical to the deployed code (2cb36e73; reversi, dex, nft, land: as PINS says)", not moved, moved)
ex = {k: h(v["code"]) for k, v in zkvm_examples.LIBRARY.items()}
T.check("1. ...and so is every zkvm_examples contract", ex == EXAMPLE_PINS, ex)

bad, rounds = [], []
for g, code in builds.items():
    try:
        zkvm2.validate_code(code)
    except zkvm2.ZkVMError as e:
        bad.append((g, str(e)))
    if any(i[0].startswith("HR") for prog in code.values() for i in prog):
        rounds.append(g)
T.check("2. every build passes zkvm2's deploy gate and carries no alghash round opcode", not bad and not rounds,
        (bad, rounds))

# land's build(issuer, planet) names WHO issues its plots and WHICH planet — deployment values, not an instruction set;
# both default to the deployed contract's, so build() above is the pinned code. Any other parameter is refused by name.
DEPLOY_ARGS = {"land": ["issuer", "planet"]}
sigs = {g: inspect.signature(importlib.import_module("execnode.games." + g).build).parameters for g in GAMES}
with_isa = [g for g in GAMES if list(sigs[g]) != DEPLOY_ARGS.get(g, [])]
T.check("3. no builder takes an instruction-set argument", not with_isa, with_isa)
T.check("3. ...and a deployment value has a default (build() is the deployed code)",
        all(p.default is not inspect.Parameter.empty for g in DEPLOY_ARGS for p in sigs[g].values()))
T.check("3. ...nor does the assembler", list(inspect.signature(zkvmasm.assemble).parameters) == ["text"]
        and list(inspect.signature(zkvmasm.assemble_contract).parameters) == ["methods"])
T.done("ALL PASS — every contract builds byte-identical code for the 256-bit VM")

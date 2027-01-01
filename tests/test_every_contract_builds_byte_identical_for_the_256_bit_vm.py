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
    # value_free (#249), re-pinned DELIBERATELY on 2026-12-21: every game method its ABI does not mark payable now refuses
    # NADO sent with it (the revert refunds the escrow) instead of keeping it where no method can pay it out — the 21
    # game contracts in tests/test_nado_sent_to_a_game_method_that_takes_none_comes_back.py, each upgraded in place on
    # its cid. Payable methods are byte-identical; the old pins are in git history (4ea4f960).
    # autogame re-pinned 2026-12-25: retire() plays out a committed leg whose dice are down before it retires the run.
    # 2026-12-31 (#283): autogame, dex, nft, otc and sovereign re-pinned: coins sent to a method that takes none come back
    "autogame": "349310ff9c3fa694dec0ae069d1f00f2", "battleship": "b6bb31ad2a6cb9e4fd9364230fa96ad6",
    # battleship re-pinned DELIBERATELY on 2026-12-25: join refuses a cancelled table; again on 2026-12-30: bounded ids,
    # an unplayed game refunds, a day to collect
    # (tests/test_a_cancelled_table_takes_no_new_stake_in_any_two_player_game.py); was 0a7a160cec08433a663e27b3e7e4a2b0
    # bet re-pinned DELIBERATELY on 2026-12-22 (#249): free picks for points instead of a stake pool and a fixed-odds
    # book; the old pin was 2550a8265890d7c39477b2e5e85e29ff
    "bet": "f1384c009193e5c553c519ecd7ea8bfd",
    "chess": "d7d95ba1c1020ca8633a6a3e7bce14ac",
    # connect4, reversi, tictactoe, 2026-12-30: a table nobody has moved at sends both stakes home when its clock runs out.
    "connect4": "0d9eb0046e6d8b8b2459a3a0e954fa7f",
    # dex, re-pinned DELIBERATELY on 2026-11-11 (old pin 4c0d493a50642aec6df80b08185c17ba): the launchpad (9c8ebea8) and
    # the per-block batches (65aeeb81), both 2026-11-07, were in-place upgrades of the deployed contract and neither
    # moved the pin, so this test was red for four days (#189). MEASURED before re-pinning, not assumed: the code the
    # exec node holds for 08b256c6278ef1f6... (/exec/contract) hashes to this value.
    # 2026-12-24: a clearing is capped instead of refused, so an open batch can always be cleared (_clear, sell); upgraded in place
    # 2026-12-30: every launch order carries the least it accepts, and a pool deposit names its least shares and keeps the rest pending
    "dex": "483d5da0c266f2515dd937aaa15aae20",
    # The eight sealed duels (sixfold, twentyfold, crossweave, eightbox, trailpaws, flipside, wheelwright, reelwork),
    # 2026-12-30: an opener takes a table back in two calls, so a run already sent still meets the seal (_sealed.py).
    # sixfold, 2026-12-22 (#249): replaced farkle IN PLACE on farkle's cid (farkle's storage was empty; its last pin was
    # 4562a23cf9e87e02a60c454082717f76). Rules: tests/test_a_sealed_duel_scores_both_runs_by_the_rules_and_pays_every_ending.py.
    "sixfold": "6f4ca5010f2ca2b8cb7c0a6ba6258d7c",
    # faucet, re-pinned DELIBERATELY on 2026-12-07 (old pin a7727680bfb43efbb27029d72519b9da — MEASURED first: the code the
    # exec node held for cid "faucet" hashed to it): pay-per-post pays from the faucet (#218, operator "replace it with
    # faucet, one point of management", "upgrade contract in place") — post_reward / post_paid added, fund / reward /
    # defund byte-identical. Behaviour: tests/test_the_faucet_pays_a_post_once_to_its_judge_within_its_cap.py.
    # AND AGAIN the same day (old pin 871cf7745d9ae703b38caefa7013826c — the settled code on chain, measured): post_reward
    # made operator-only, the separate judge address removed (operator: "judge doesnt have to be a separate contract address").
    "faucet": "9314560bd6f58cedbe8958ace8e551b3",
    # hexholm re-pinned DELIBERATELY 2026-12-21 (#249, in-place upgrade): open() writes rv = 2, the open rules
    # (island, rolls and scrolls from the table id). Old pin 73c3c007... is in git history (d1bbbfc0).
    "hexholm": "86f161edfe72f6b8c5999d3a89ef7480",
    # airdrop, 2026-12-13 (#224): new — no earlier build to match; open campaigns (create_open / grant) added before its
    # first deploy. Its cid is fixed by this code: the relay's deployer + nonce a5 -> 1ddc97b89bc990dbc87bf2191285efa1
    # (static/interface.js AIRDROP_CID); a change here moves that cid.
    "airdrop": "ce956191d8ff975d4717b0d7f91f2587",
    # mathsword, 2027-01-01: new, the settlement of the daily battle; its page names the cid of this code.
    "mathsword": "796b2642c97fa6f3358698a824513528",
    # lend, reserve, 2026-12-30: a loan lasts at least an hour; an announced release lapses a day after its notice, a share
    # worth nothing is refused instead of burned, and NADO sent to a method that takes none comes back.
    "lend": "c8a009460bb913be64e40b54504051c6", 
    # minelayer, 2026-12-22 (#249): replaced mines IN PLACE on its cid (mines' storage was empty; its last pin was
    # 9ba713d172c824f5ca12c71137131261). Rules: tests/test_a_minelayer_field_is_answered_truly_or_loses_the_pot.py.
    "minelayer": "50de7c237500710e036d3af91a7ada4f",
    # twentyfold, crossweave, eightbox, 2026-12-22 (#249): replaced blackjack, holdem and dice IN PLACE on their cids; the
    # last pins were 32d05d1dfbd681480245e3200aaebc39, 7ffea58e17b6f151e13db6220441ea2d, cdcda66bf748e5f2b73164b115407526.
    # Rules: tests/test_the_sealed_duel_pages_and_contracts_score_every_run_alike.py. eightbox also
    # returns the one bank dice still held (_lib.return_bank).
    "twentyfold": "ab4189ed7b38a9ae9f94ac0014617f1a",
    "crossweave": "a062e2c3e28f9842d143042709e476ba",
    "eightbox": "ed61cb80b778a720432657fe1b396fb7",
    # trailpaws, 2026-12-22 (#249): replaced hamster IN PLACE on its cid (nothing was owed there); hamster's last pin was
    # e45d4f0af73898daa68605778a3d790a. Rules: the same sealed-duel test.
    "trailpaws": "753545316d860feb6d761a11f0de189b",
    # 2026-12-30: a collection offer buys only what was in the collection when it was made, and a sale keeps the royalty
    # rate it was put up under
    "nft": "3f9766e5a81ee0d91ad09bfd8aad4b82",   # 2026-11-01: the NFT marketplace (new; no earlier build to match)
    # pets, re-pinned DELIBERATELY on 2026-12-20 (old pin 18f3cf11760a07b9709292abbf678550 — MEASURED first: the code the
    # exec node held for 46490de9bfb9db59... hashed to it): fuse charges the essence it was always priced in (FUSE_ESSENCE,
    # the page's "Fusing costs"), upgraded in place; tests/test_pets_homestead.py pins all four materials exactly.
    # otc, re-pinned DELIBERATELY on 2026-12-15 (old pin e560afe7f1165ef6384049cccec09cd9 — MEASURED first: the code the exec
    # node held for 83562ce0cf5ee023... hashed to it): an order is taken in parts (#236) — fill_part / arm added, a part
    # releasing back to its order, fill / bind / settle refusing what a part changes; a whole swap byte-identical, and an
    # in-place upgrade mid-swap changes nothing (tests/test_an_order_fills_in_parts_each_under_its_own_secret.py).
    # otc, re-pinned DELIBERATELY on 2026-12-31 (old pin 2229337cd6693fb4c9c22e86cf4a8bab): a released buy order closes and
    # pays its maker instead of going back on the book under the same secret (tests/test_otc_order_book_contract.py, C2).
    "otc": "a9f0739bd37e615ab08a04d9ac5a60b1",
    # pets, re-pinned DELIBERATELY on 2026-12-21 (old pin 25fc06c764e9425ed2038e323bf31570): #249 deterministic rules —
    # the gene is H(egg id) and the price follows its tier, training is a progress meter, battles are open and settle on
    # accept, finds and rerolls follow public counters. In-place upgrade of cid 46490de9...
    # pets, re-pinned DELIBERATELY on 2026-12-25 (old pin 1fc89ea5c2939cbffae0637846ca6d5b): a challenge records its issuer
    # (wo), binds only that account, and returns the stake to it. In-place upgrade of 46490de9..., which had held no battle.
    # pets, re-pinned DELIBERATELY on 2026-12-25 again (old pin 81f612ba78b75171b958c68a8989a268, live that afternoon):
    # fodder feeds only a living pet, only a living pet of the building's owner works, worn gear goes with the pet.
    # pets, re-pinned DELIBERATELY on 2026-12-27 (old pin 1a620dc9f63db5b9423f3703df6748bd): one pet, one workplace — a pet
    # records the building it works at (field 66) and staffing it elsewhere moves it; upgraded in place.
    # pets, re-pinned DELIBERATELY on 2026-12-30 (old pin 9f284cdaf3c7206f6471a0d1de7dc0ae): a sale names the gear count its
    # buyer saw, a challenge settles only the result it was made on, an egg does no work, an id is adopted once.
    "pets": "1fe479239dcb8ca471093c03a6b90d45",
    # pool, re-pinned DELIBERATELY on 2026-12-22 (old pin 457ab138b08da1c5f69971a95c1077bb): #249 — open() marks the frame
    # rv = 2, whose rack is the table id's; a frame without the mark keeps its join block's rack. In-place upgrade of d5eabb6f...
    "pool": "2a0bd8d7486aeb8bac9ed99b0b43c7aa", "reserve": "c2dbe7e7f9ea6ad2bc1f10e71927f2de",
    # 2026-12-30, re-pinned DELIBERATELY: a reversi pass needs a position without a legal move; in hexholm, stormhold, pool
    # and scrapline a seat that moved last does not restart the clock; the chess scratch field lies past its move log.
    "reversi": "9bc41df27e12f08a20e6febbae68761e",
    # scrapline and stormhold re-pinned DELIBERATELY 2026-12-21 (#249, in-place upgrades): the shared open() writes
    # rv = 2, the open rules (every shuffle / offer from the table id). Old pins e7b0c9fe... and dcee0897... (b68d8153).
    "scrapline": "862144de92d1f2ae7ebde0d36b88cbed",
    # chess, stormhold, pool, scrapline re-pinned DELIBERATELY 2026-12-25 (old pins 77d33dd7, 3eebd57c, 122d51e2, f9e293ee): a move
    # withdraws a standing draw offer, and chess's first move has chess's clock (test_a_draw_offer_lapses_when_the_game_moves_on).
    # flipside, wheelwright, reelwork, 2026-12-22 (#249): replaced coinflip, roulette and slots IN PLACE on their cids,
    # each once no game was in flight there. The old sources (and trailpaws' hamster) were deleted 2026-12-25 (#260).
    # Rules: the same sealed-duel test.
    "flipside": "ae3f820eed8d380e08dbe69adee748a0", "wheelwright": "8535b718ced1bd91f41636044050bbee",
    "reelwork": "c45b854a17ff6bf7f7a16d00d4a34d2e",
    "sovereign": "1bf7e8bfed0fad2a85fb9ba12e106dd4", "stormhold": "0d20e965adce4e35db6e3500879969fa",
    "tictactoe": "75d495e336e6d77583525a1fe377646f",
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
T.check("1. every build() is byte-identical to the deployed code (2cb36e73; reversi, dex, nft: as PINS says)", not moved, moved)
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

# A builder's parameter is a deployment value (who issues, which planet: Land's contract, now in Land's own repository, has
# two), never an instruction set. No contract here has one today; a new one is named here with its reason.
DEPLOY_ARGS = {}
sigs = {g: inspect.signature(importlib.import_module("execnode.games." + g).build).parameters for g in GAMES}
with_isa = [g for g in GAMES if list(sigs[g]) != DEPLOY_ARGS.get(g, [])]
T.check("3. no builder takes an instruction-set argument", not with_isa, with_isa)
T.check("3. ...and a deployment value has a default (build() is the deployed code)",
        all(p.default is not inspect.Parameter.empty for g in DEPLOY_ARGS for p in sigs[g].values()))
T.check("3. ...nor does the assembler", list(inspect.signature(zkvmasm.assemble).parameters) == ["text"]
        and list(inspect.signature(zkvmasm.assemble_contract).parameters) == ["methods"])
T.done("ALL PASS — every contract builds byte-identical code for the 256-bit VM")

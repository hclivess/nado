"""Every user journey names the end-to-end walk that proves it, and the journeys nobody walks yet are a list that can
only get shorter.

Why (the operator, 2026-12-18: "you must have e2e tests for onboarding and all parts of the system"): a tester found
in one evening that the renewer called a brand-new address "Network unreachable", that a failed Start told its reason
below the fold, that the airdrop refused every address the wallet shows, and that the DEX offered asks nobody could
fill. Every piece had a test; no test walked the journey. A first visit (scripts/testnet/test_onboarding_walk.py) had no
walk at all.

What this pins:
  1. every page a user can open (static/*.html, website/*.html) belongs to a journey below, so a new page cannot ship
     without saying how it is walked;
  2. every walk named exists, and every browser scenario in scripts/testnet is named by a journey (an unlisted scenario
     is one nobody knows to run before a release);
  3. a journey either names a walk or is in GAPS with the reason, and GAPS may only shrink: MAX_GAPS is today's count.
     Closing a gap = write the walk, move the journey out of GAPS, lower MAX_GAPS. Opening one is refused.

A "walk" here is a test that drives the REAL page (a browser) or the REAL binary, as the user would; a fixture unit test
of the same code is not one. The testnet walks (scripts/testnet/test_*_walk.py, test_*_wallet.py) launch real nodes and
take minutes, so scripts/run_tests.sh does not run them: doc/testnet.md lists them for every release.
Run: python3 tests/test_every_user_journey_has_an_end_to_end_walk.py
"""
import os
import tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-journeys-")   # assigned, never setdefault (CLAUDE.md rule 4)
import glob                                                            # noqa: E402
import sys                                                             # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T_ = "tests/"
TN = "scripts/testnet/"

# journey -> (pages it lives on, walks that prove it). Paths are repo-relative.
JOURNEYS = {
    "first visit: a wallet is made, backed up, funded, sends, keeps itself, starts collecting, names the referrer": (
        ["static/interface.html"],
        [TN + "test_onboarding_walk.py", TN + "wallet_onboarding.mjs", T_ + "test_the_guide_shows_a_newcomer_around.mjs"]),
    "accounts in every signature scheme, send with the scheme's fee": (
        ["static/interface.html"], [TN + "test_scheme_wallet.py", TN + "wallet_schemes.mjs", T_ + "scheme_switch_ui_e2e.mjs"]),
    "protect an account with auth keys, rotate them": (
        ["static/interface.html"], [TN + "test_auth_wallet.py", TN + "wallet_auth.mjs"]),
    "shield and unshield": (
        ["static/interface.html"], [TN + "test_shield_wallet.py", TN + "wallet_shield.mjs"]),
    "a failed Start shows its reason in view": (
        ["static/interface.html"], [T_ + "test_a_failed_start_brings_its_reason_into_view_and_the_tray_says_where_it_lives.mjs",
                                    TN + "wallet_onboarding.mjs"]),
    "aliases: buy, sell, resolve": (["static/interface.html"], [T_ + "alias_market_ui_e2e.mjs"]),
    "assets: issue and send a token": (["static/interface.html"], [T_ + "assets_ui_e2e.mjs"]),
    "invite and earn": (["static/interface.html"], [T_ + "invite_earn_ui_e2e.mjs"]),
    "messages: rooms, contacts, a private conversation": (
        ["static/interface.html"], [T_ + "msg_ratchet_e2e.mjs", T_ + "test_messages_has_public_and_private_rooms_and_an_organised_list.mjs"]),
    "savings": (["static/interface.html"], [T_ + "test_savings_shows_its_apy_and_a_chart_without_a_button.mjs"]),
    "a held payment can be cancelled": (
        ["static/interface.html"], [T_ + "test_the_safety_hold_is_offered_and_held_payments_show_with_their_cancel.mjs"]),
    "network stats": (["static/interface.html"], [T_ + "test_stats_show_the_network_over_any_range.mjs"]),
    "the official sites reach each other": (
        ["static/interface.html", "website/index.html", "website/apps.html", "website/emission.html", "website/production.html"],
        [T_ + "test_every_official_page_links_the_other_official_sites.py"]),
    "the apps page offers the desktop and phone apps": (
        ["website/apps.html"], [T_ + "test_the_wallet_advertises_its_apps_in_pictures_with_an_off_switch.mjs"]),
    "DEX: read the price, place, take and cancel an order": (
        ["static/dex.html", "static/dex-api.html"],
        [TN + "otc_ui_smoke.mjs", T_ + "test_the_dex_and_wallet_have_buy_and_sell_buttons.mjs",
         T_ + "test_cancelling_an_order_asks_first_and_keeping_it_signs_nothing.mjs", T_ + "test_the_dex_says_what_one_nado_costs.mjs"]),
    "airdrop: prove a foreign wallet, claim once": (
        ["static/airdrop.html"], [T_ + "test_the_airdrop_claim_page_proves_a_wallet_with_one_signature.mjs",
                                  T_ + "test_the_wallet_sends_and_claims_airdrops.mjs",
                                  T_ + "test_every_airdrop_network_proves_its_wallet_and_counts_once.py"]),
    "the 2022 claim": (["static/reimburse.html"], [T_ + "test_the_2022_claim_page_signs_in_the_browser_and_sends_no_key.mjs"]),
    "NFT: mint, list, buy": (["static/nft.html"], [T_ + "test_a_file_drop_replaces_the_os_file_picker.mjs"]),
    "buy tokens in an app by amount, see them on the way and arriving, cash out": (
        ["static/pets.html"], [T_ + "test_buying_tokens_takes_an_amount_and_shows_it_arriving.mjs"]),
    "pets: adopt an egg and it hatches in the same approval": (
        ["static/pets.html"], [T_ + "test_adopting_an_egg_hatches_it_in_the_same_approval.mjs"]),
    "pool": (["static/pool.html"], [T_ + "pool_ui_e2e.mjs"]),
    "stormhold": (["static/stormhold.html"], [T_ + "stormhold_ui_e2e.mjs"]),
    "autogame": (["static/autogame.html"], [T_ + "autogame_ui_test.py", T_ + "autogame_daily_play.mjs"]),
    "Land: walk, build, farm, fly, trade, quest": (
        ["static/land.html", "static/api.html"],
        [T_ + "test_a_field_is_tilled_sown_and_harvested_in_the_page.mjs", T_ + "test_a_pilot_takes_off_flies_lands_and_docks_a_craft_in_the_page.mjs",
         T_ + "test_a_quest_is_taken_from_the_elder_and_handed_in_in_the_page.mjs", T_ + "test_an_offer_is_posted_at_a_trading_stand_in_the_page.mjs"]),
    "desktop app: a new address reads as not started, renewals run": (
        [], [T_ + "test_a_renewer_shows_a_new_address_as_not_started_not_as_offline.py",
             T_ + "test_every_renewer_renews_on_a_tap_on_its_rhythm_and_tries_again.py"]),
    "phone app: renews its phone in every scheme": ([], [T_ + "test_the_android_app_renews_its_phone_in_every_scheme.py"]),
    "every page loads under its security policy": (
        sorted(os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, "static", "*.html"))),
        [T_ + "test_every_page_runs_under_its_content_security_policy.py"]),
}

# Journeys with no walk that PLAYS them (the page loads — the policy walk above — but nobody plays a round). The reason
# says what a walk needs. MAX_GAPS only goes down.
GAPS = {
    "play a round of each table game (battleship, bet, chess, connect4, crossweave, eightbox, flipside, "
    "hexholm, minelayer, pets, reelwork, reversi, scrapline, sixfold, sovereign, tictactoe, trailpaws, twentyfold, wheelwright)":
        "a testnet with an exec node and the games deployed (test_shield_wallet.py launches the exec node; "
        "tests/test_games_e2e.py plays every game's CONTRACT without the page)",
    "lend: borrow against collateral and repay in the page":
        "a testnet exec node with the lend contract; tests/test_lend_every_escrow_state_has_an_exit.py covers the contract",
    "the front page reads its numbers from the chain in a browser":
        "tests/test_the_front_page_reads_its_numbers_from_the_chain_and_dates_the_ones_it_cannot.py checks the source only",
    "a device registration the chain ACCEPTS, from the browser":
        "no browser authenticator is vendor-certified and a test root in consensus is a backdoor; "
        "tests/test_every_identity_class_can_renew.py covers it offline over recorded real statements",
    "the desktop app's window-less tray, run as the user runs it":
        "no Windows machine and no desktop session here; the app's logic is unit tested and its strings are walked",
}
MAX_GAPS = 5

GAME_PAGES = ["battleship", "bet", "chess", "connect4", "crossweave", "eightbox", "flipside", "hexholm", "lend",
              "minelayer", "pets", "reelwork", "reversi", "scrapline", "sixfold", "sovereign",
              "tictactoe", "trailpaws", "twentyfold", "wheelwright"]

fails = []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else "  " + str(detail)[:600]))
    if not ok:
        fails.append(name)


pages = sorted(os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, "static", "*.html")) + glob.glob(os.path.join(ROOT, "website", "*.html")))
named = {p for surf, _ in JOURNEYS.values() for p in surf}
# a game page is covered by the policy walk (it loads) and its play is the listed gap
gapped = {f"static/{g}.html" for g in GAME_PAGES}
check("1. every page a user can open belongs to a journey or a listed gap",
      not [p for p in pages if p not in named and p not in gapped], [p for p in pages if p not in named and p not in gapped])
check("1b. every page a journey names exists", not [p for p in named if not os.path.exists(os.path.join(ROOT, p))],
      [p for p in named if not os.path.exists(os.path.join(ROOT, p))])
walks = {w for _, ws in JOURNEYS.values() for w in ws}
check("2. every walk a journey names exists", not [w for w in walks if not os.path.exists(os.path.join(ROOT, w))],
      [w for w in walks if not os.path.exists(os.path.join(ROOT, w))])
scen = sorted(os.path.relpath(p, ROOT) for p in glob.glob(os.path.join(ROOT, "scripts", "testnet", "*.mjs")))
check("2b. every browser scenario in scripts/testnet is named by a journey", not [s for s in scen if s not in walks],
      [s for s in scen if s not in walks])
check("3. every journey names at least one walk", all(ws for _, ws in JOURNEYS.values()))
check(f"3b. the gaps only shrink ({len(GAPS)} listed, at most {MAX_GAPS})", len(GAPS) <= MAX_GAPS, sorted(GAPS))
check("3c. every gap says what its walk needs", all(len(r) > 40 for r in GAPS.values()))
# the onboarding walk is the one the operator asked for by name: pin its steps, so it cannot quietly lose one
src = open(os.path.join(ROOT, TN, "wallet_onboarding.mjs")).read()
want = ["?ref=", "nado_pending_ref", "#autoWalletBackup", "#walMnemonic", '{ fund: addr }', "#btnSend", ".modal-ok",
        "a reload opens the same wallet", "#btnMine", "WebAuthn.addVirtualAuthenticator", "reg.data.referrer",
        "logCard", ".dl-where", "#nadoSiteBar"]
check("4. the onboarding walk still walks every step of a first visit", all(w in src for w in want), [w for w in want if w not in src])
harness = open(os.path.join(ROOT, TN, "test_onboarding_walk.py")).read()
check("4b. ...and the harness checks the shown address with the node's own validate_address and confirms on every node",
      "validate_address(shown" in harness and "for i in range(n)" in harness)
check("5. doc/testnet.md lists the onboarding walk for releases",
      "test_onboarding_walk.py" in open(os.path.join(ROOT, "doc", "testnet.md")).read())

print(f"\n{len(fails)} FAILURES" if fails else "\nALL PASS")
sys.exit(1 if fails else 0)

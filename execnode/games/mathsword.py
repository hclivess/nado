"""Math Sword: the settlement of the daily battle, and nothing else.

The whole battle runs on the player's own device (https://mathsword.nadochain.com). When it is over the player may enter
it here with ONE call: the day, the result and the moves, packed into eight words. The day and the
player's address decide the enemies and the luck, so any page plays the moves again (src/rules.js `replay`) and shows an entry only when it
ends at the result it claims. The contract therefore checks no rules of the game: INVARIANT, a result read from it is a
claim until the moves have been replayed.

No coins: the entry pays only the network fee, holds nothing and pays nothing. The day's best are paid from the faucet
(tests/mathsword_daily_verify.mjs). INVARIANT: a prize may hang on this board only while the luck is drawn from the day AND
the entrant's address; with one luck for all, the best moves could be copied from the chain.
"""
from execnode import zkvmasm
from execnode.games import _lib

ECNT_SLOT = 1
E_DAY, E_ADDR, E_SCORE, E_N, E_TS, ELIST = 2, 3, 4, 5, 6, 7
EW_BASE = 16
WORDS = 8                  # 8 x 255 bits = 2,040; fifty turns of fighting and every forging fit
MAX_MOVES = 1000
MAX_SCORE = 10 ** 15
LATE = 8                   # the page plays by the calendar, the chain's clock has run days ahead of it (#267)

SRC = {
    "constructor": "movi r0 1\nret r0",
    "post": _lib.daily_post(ECNT_SLOT, E_DAY, E_ADDR, E_SCORE, E_N, ELIST, EW_BASE, WORDS,
                            max_n=MAX_MOVES, max_score=MAX_SCORE, e_ts=E_TS, late=LATE),
}

ABI = {
    "constructor": {"args": []},
    "post": {"args": _lib.daily_post_abi(WORDS)},
    "_view": {
        "index": {"cnt": ECNT_SLOT, "list": ELIST, "name": "entries"},
        "maps": {"eday": E_DAY, "eaddr": E_ADDR, "escore": E_SCORE, "en": E_N, "ets": E_TS,
                 **{f"ew{k}": EW_BASE + k for k in range(WORDS)}},
        "addr": ["eaddr"],
    },
}


def build():
    return zkvmasm.assemble_contract(_lib.value_free(SRC, ABI))   # coins sent along go back to the sender


def carry_in_flight(storage, tip=None):
    """An entry is finished the moment it is written, so nothing ever waits here."""
    return []

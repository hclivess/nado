// Tic-tac-toe, every action clicked as a player against the real contract: open, join from a shared link, a move from a
// board tap, resign, cancel, the timeout claim, and the free daily's anchor + post (tests/_pvp_walk.mjs has the journey).
// Why: tests/test_every_dapp_action_is_walked_in_a_browser.py — a page counted as walked while most of its buttons were
// never clicked by any test, which is how "raising a farm does nothing" reached a player (2026-12-19).
import { pvpWalk } from "./_pvp_walk.mjs";
await pvpWalk({ page: "tictactoe", game: "tictactoe", slug: "tictactoe", name: import.meta.url,
                myCell: '#board .cell[data-c="4"]', theirMove: 0, moveClock: 300 });

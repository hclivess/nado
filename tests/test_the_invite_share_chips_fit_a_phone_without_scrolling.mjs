/*
 * The invite card's share chips fit a phone without scrolling (operator 2026-12-14: "the referral line with social networks
 * is too wide for a phone - the end of reddit is outside and requires scrolling"). Measured at 390 px before: a nowrap row
 * that scrolled sideways under a fade, Reddit past the edge. After: one row of five at 390 and 360 px, nothing outside.
 * Pinned in the CSS that does it: the chips wrap (never a sideways scroll or fade), compact enough for five in a row.
 * Run: node tests/test_the_invite_share_chips_fit_a_phone_without_scrolling.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "static", "interface.css"), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const rules = [...css.matchAll(/\.ie-chips(?: button)?[^{]*\{[^}]*\}/g)].map((m) => m[0]);
ok(rules.length > 0 && !rules.some((r) => /nowrap|overflow-x|mask/.test(r)), "no chip rule scrolls sideways or fades the last network out");
ok(/\.ie-chips \{ flex-wrap: wrap; gap: 4px; \}/.test(css), "the share chips wrap onto the screen");
ok(/\.ie-chips button \{ flex: 1 1 auto; min-width: 0; border-radius: var\(--radius-s\); padding: 7px 3px; font-size: 12px; \}/.test(css),
  "chips compact enough for five in a 390-px row");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

/* The renewal re-broadcast guard + work-sized target margin (static/interface.js).
 * OBSERVED on betanet-3 the day POSW_TARGET_MARGIN went 30 -> 90: 552 stuck registers from 37 senders,
 * ~27 attempts each, every one rejected "sender already recerted this epoch". The first renewal LANDED;
 * the rest were the wallet re-broadcasting because acc.reg_epoch cannot move until the tx is mined, and
 * `register` lands EXACTLY at max_block so the in-flight window is the whole margin. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { P } from './protocol_hook.mjs';
import { dirname, join } from 'node:path';
// THIS tree, never the live checkout's absolute path: read from /srv/nado-home/nado, a test run in a worktree
// checked the deployed file instead of the one under review, and three tests went stale unnoticed (2026-09-27).
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const js = readFileSync(join(ROOT, 'static', 'interface.js'), 'utf8');
let fails = 0;
const check = (n, c) => { console.log((c ? 'PASS  ' : 'FAIL  ') + n); if (!c) fails++; };

check('an in-flight renewal is tracked (_renewSubmitted)', /let _renewSubmitted = null;/.test(js));
check('...and blocks a re-broadcast until it lands or its target passes',
  /if \(_renewSubmitted\)[\s\S]{0,420}state\.latest <= _renewSubmitted\.targetBlock\) return;/.test(js));
check('...cleared when the chain\'s recert epoch moves past the broadcast epoch',
  /regEpoch > _renewSubmitted\.atEpoch/.test(js));
check('...and set only on an ACCEPTED submit',
  /result\)\s*\{[\s\S]{0,200}_renewSubmitted = \{ targetBlock: tb, atEpoch: regEpoch \}/.test(js));
// A registration's only wait is the device prompt, so the margin is fixed (REG_TARGET_MARGIN). What must hold: both register paths build at tip + that margin, and that it stays inside what the nodes accept (POSW_TARGET_MARGIN).
const _m = js.match(/const REG_TARGET_MARGIN = (\d+);/);   // POSW_TARGET_MARGIN: the relay's /protocol.js (tests/protocol_hook.mjs)
check('the register target margin is fixed and inside the protocol ceiling',
  !!_m && Number(_m[1]) >= 12 && Number(_m[1]) <= P.POSW_TARGET_MARGIN);
check('both register paths build at tip + REG_TARGET_MARGIN', (js.match(/\+ REG_TARGET_MARGIN;/g) || []).length >= 2);
console.log('\n' + (fails ? `${fails} FAILURE(S)` : 'ALL RENEWAL-GUARD CHECKS PASSED'));
process.exit(fails ? 1 : 0);

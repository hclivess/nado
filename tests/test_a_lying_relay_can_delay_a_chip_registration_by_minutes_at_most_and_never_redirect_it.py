"""A LYING RELAY CAN DELAY A CHIP REGISTRATION BY MINUTES AT MOST, AND NEVER REDIRECT IT.

The chip enrolment (apps/nado-tpm-attest/src/enrol.rs register) reads the tip, the anchor and the chain id from a relay
it may reach over plain HTTP. The app audit of 2026-12-18 asked what a relay on the path gains by lying about each, and
the answer rests on facts in four files that nothing tied together. Pinned here, by reading the sources (no node import):
  1. the node takes a registration's anchor from ITS OWN chain at max_block - POSW_ANCHOR_OFFSET, never from the tx;
  2. both register margins in enrol.rs stay below POSW_ANCHOR_OFFSET, so an inflated tip can push the landing at most
     (offset - margin) blocks out; beyond that the anchor block does not exist yet and the proof can never land;
  3. the challenge the chip certifies binds CHAIN_ID, the sender, the anchor and the landing height, and enrol.rs computes
     it itself from vouch_for and refuses a relay whose challenge differs, before the chip is touched;
  4. every transaction must carry this chain's id, so a chain id lied by a relay only makes a tx the chain refuses.
Run: python3 tests/test_a_lying_relay_can_delay_a_chip_registration_by_minutes_at_most_and_never_redirect_it.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-lying-relay-")
import atexit, shutil; atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
import re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = failed = 0


def ok(c, m):
    global passed, failed
    passed, failed = passed + bool(c), failed + (not c)
    print(("  ok   " if c else "  FAIL ") + m)


def src(p):
    return open(os.path.join(ROOT, p), encoding="utf-8").read()


proto, txo, enrol = src("protocol.py"), src("ops/transaction_ops.py"), src("apps/nado-tpm-attest/src/enrol.rs")
offset = int(re.search(r"^POSW_ANCHOR_OFFSET\s*=\s*(\d+)", proto, re.M).group(1))

# (1) the anchor is the node's own block at max_block - offset
ok(re.search(r'anchor = get_block_hash_by_number\(max\(0, transaction\["max_block"\] - POSW_ANCHOR_OFFSET\)\)', txo),
   "(1) a registration's anchor is the node's own block at max_block - POSW_ANCHOR_OFFSET")
ok(re.search(r"verify_register_device\(transaction, anchor\)", txo), "(1) and that anchor is what the device proof is checked against")

# (2) the margins stay below the offset
m = re.search(r"let max_block = if vouch_for != signer \{ tip \+ (\d+) \} else \{ tip \+ (\d+) \};", enrol)
ok(m is not None, "(2) enrol.rs states its two register margins")
if m:
    hand, own = int(m.group(1)), int(m.group(2))
    ok(hand < offset and own < offset, f"(2) both margins ({hand}, {own}) are below POSW_ANCHOR_OFFSET ({offset})")
    print(f"       a lying tip delays a hand-back registration by at most {offset - hand} blocks")
ok("A RELAY THAT LIES ABOUT THE TIP BUYS MINUTES, NEVER AN ADDRESS" in enrol, "(2) the invariant is stated where the margin is set")

# (3) the challenge binds the chain and the address, and is computed locally
body = txo[txo.index("def register_device_challenge"):]
body = body[:body.index("\ndef ")]
ok("CHAIN_ID" in body and "sender" in body and "anchor_hash" in body and "max_block" in body,
   "(3) the node's challenge binds the chain id, sender, anchor and landing height")
reg = enrol[enrol.index("fn register("):]
reg = reg[:reg.index("\nfn ")]
local = reg.find("tx::register_challenge(")
refuse = reg.find("answered with a challenge that is not for")
certify = reg.find("chip.certify_for(")
ok(0 < local < refuse < certify and "vouch_for" in reg[local:local + 120],
   "(3) enrol.rs computes the challenge from vouch_for and refuses a different one before the chip certifies")

# (4) a lied chain id only makes a tx the chain refuses
ok('assert transaction.get("chain_id") == CHAIN_ID' in txo, "(4) every transaction must carry this chain's id")

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)

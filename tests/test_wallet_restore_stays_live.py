"""A wallet restored in-page is live: its dashboard keeps refreshing and the person lands on it (static/interface.js
walletAdopted).

WHY (measured 2026-09-28, the gen-28 legacy-claim walk in headless chromium). Restoring a wallet means Settings ->
Forget -> Import. Forget stops mining and with it the poll loop, and nothing restarted it: the restored wallet's claim
landed, and the balance card read "0 NADO" for five minutes — until a page reload — while the log told the person their
coins were on the way. They were also left on the Settings tab, under a "created for you on this device" backup hint
that is false for an imported wallet.

Pins (source, as the wallet ships): both in-page paths (Import, the fresh wallet after Forget) call walletAdopted,
which starts the poll loop when it is stopped and shows the wallet tab; an import clears the auto-created flag.

Run: python3 tests/test_wallet_restore_stays_live.py
"""
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
js = open(os.path.join(ROOT, "static", "interface.js")).read()
fails = 0


def check(name, ok):
    global fails
    print(("PASS  " if ok else "FAIL  ") + name)
    fails += 0 if ok else 1


fn = re.search(r"\nfunction walletAdopted\(\) \{(.*?)\n\}", js, re.S)
check("walletAdopted exists", bool(fn))
body = fn.group(1) if fn else ""
check("...and restarts the poll loop when it is stopped", "if (!state.pollTimer) startPollLoop();" in body)
check("...and shows the wallet tab", 'showTab("wallet")' in body)
imp = js[js.index("function adoptWallet(w) {"):js.index("function createWalletInBackground()")]
check("an Import adopts through walletAdopted", "walletAdopted();" in imp)
check("...and clears the auto-created flag (no false 'created for you' backup hint)", "localStorage.removeItem(LS_AUTO_WALLET)" in imp)
check("...and ends the lock when it restored from the lock screen", "state.locked = false" in imp)
forget = js[js.index('$("btnForget").onclick'):]
forget = forget[:forget.index("};")]
check("(Forget still stops mining — which is why adoption must restart the loop)", "stopMining();" in forget)
check("Forget lands on a fresh wallet, live", "createWalletInBackground();" in forget and "walletAdopted();" in forget)

# NO KEY CEREMONY (operator 2026-09-13 and 2026-12-23): a wallet is made in the background; saving its key is the
# owner's choice, later. The Generate / save / acknowledge / Continue screens must not come back on any path.
html = open(os.path.join(ROOT, "static", "interface.html"), encoding="utf-8").read()
for gone in ("savePrompt", "btnConfirmSave", "ackSave", "btnGenerate", 'id="onboard"', "enterOnboarding", "pendingWallet"):
    check(f"no {gone}: nothing stands between a newcomer and their wallet", gone not in js and gone not in html)
make = js[js.index("function createWalletInBackground()"):js.index("function walletAdopted()")]
check("a background wallet is stored and shown at once", "persistWallet(fresh);" in make and "showWalletUI();" in make)
check("...and a new wallet is offered its own backup, whatever was saved before it", "removeItem(LS_BACKUP_DONE)" in make)
check("a first visit makes it that way", js.count("createWalletInBackground();") == 2)

print("ALL PASS — a restored wallet is live" if not fails else f"{fails} FAILURES")
sys.exit(1 if fails else 0)

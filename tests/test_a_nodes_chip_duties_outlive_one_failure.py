"""One failure in a node's TPM duties costs that one thing and one pass: not the other enrolments it was drawn for, not
its chip until a restart, not the secrets it still owes a reveal for, and not a second announcement (review 2026-12-25)."""
import json
import logging
import os
import time

import _harness
os.environ["HOME"] = HOME = _harness.isolate("nado-test-tpmduty-")
for d in ("index", "blocks", "logs", "peers", "private"):
    os.makedirs(f"{HOME}/nado/{d}", exist_ok=True)
from genesis import create_indexers                                      # noqa: E402
create_indexers()

import protocol as P                                                     # noqa: E402
from ops import account_ops, kv_ops, transaction_ops                     # noqa: E402
from ops.key_ops import generate_keys                                    # noqa: E402
from loops.core_loop import CoreClient                                   # noqa: E402

T = _harness.Report()
KEYS = generate_keys()
ME, TIP = KEYS["address"], 5000


class Mem:
    def __init__(self):
        self.keydict, self.address, self.config = KEYS, ME, {}
        self.latest_block = {"block_number": TIP, "block_timestamp": int(time.time())}
        self.transaction_pool, self.sent, self.tpm_duty = [], [], ""

    def merge_transaction(self, tx, user_origin=False):
        self.sent.append(tx)
        self.transaction_pool.append(tx)
        return {"result": True}


def node():
    n = CoreClient.__new__(CoreClient)          # a node just started: nothing in memory yet
    n.memserver, n.logger = Mem(), logging.getLogger("tpmduty")
    n.logger.disabled = True
    return n


def record(ekpub):
    return {"state": "open", "ekpub": ekpub, "name": "000b" + "11" * 32, "h": TIP - 10, "owner": "x",
            "challengers": [ME], "blobs": [], "reveals": []}


def good_key():
    from cryptography.hazmat.primitives import serialization as S
    from cryptography.hazmat.primitives.asymmetric import rsa
    return rsa.generate_private_key(public_exponent=65537, key_size=2048).public_key().public_bytes(
        S.Encoding.DER, S.PublicFormat.SubjectPublicKeyInfo).hex()


def one_bad_enrolment():
    n = node()
    kv_ops.tpm_enrols_live = lambda limit=None, tip=None: [("aa" * 16, record("30")), ("bb" * 16, record(good_key()))]
    transaction_ops.tpm_drawn_challengers = lambda rec, tip: [ME]
    n.maybe_tpm_challenge()
    T.check("an enrolment that cannot be answered leaves the next one answered",
            [t["data"]["id"] for t in n.memserver.sent] == ["bb" * 16], [t["data"]["id"][:4] for t in n.memserver.sent])


def unreadable_secrets():
    n = node()
    path = n._tpm_secrets_path()
    owed = {"cc" * 16: {"secret": "01" * 32, "seed": "02" * 32}}
    n._tpm_secrets_save(owed)
    real = n._tpm_secrets_path
    n._tpm_secrets_path = lambda: "/proc/self/mem" if n.reading else real()      # reading it is an I/O error, as root too
    n.reading = True
    save = n._tpm_secrets_save

    def saving(store):
        n.reading = False
        save(store)
    n._tpm_secrets_save = saving
    n.maybe_tpm_challenge()
    with open(path) as f:
        T.check("a secrets file that cannot be read for a moment keeps what is in it", json.load(f) == owed)
    n.reading = False
    os.remove(path)
    T.check("no file yet is simply no secrets", n._tpm_secrets_load() == {})


def busy_chip():
    n = node()
    calls = []

    class Busy:
        def ek_certificate(self):
            calls.append(1)
            raise OSError(16, "Device or resource busy")

        def close(self):
            pass
    n._tpm_open = Busy
    T.check("a busy chip gives no identity now", n._tpm_identity() is None and len(calls) == 1)
    n._tpm_identity()
    T.check("it is not asked again straight away", len(calls) == 1, len(calls))
    now = time.monotonic
    try:
        time.monotonic = lambda: now() + 700
        n._tpm_identity()
        T.check("it is asked again after a pause, without a restart", len(calls) == 2, len(calls))
        n._tpm_identity()
        time.monotonic = lambda: now() + 1500
        n._tpm_identity()
        T.check("and the pause grows while it keeps failing", len(calls) == 2, len(calls))
    finally:
        time.monotonic = now
    m, opened = node(), []
    m._tpm_open = lambda: opened.append(1)
    m._tpm_identity()
    m._tpm_identity()
    T.check("a machine without a chip is asked once", len(opened) == 1, len(opened))


def one_announcement():
    account_ops.get_account = lambda a, create_on_error=True: {"bonded": P.B_MIN}
    n = node()
    n.maybe_tpm_ready()
    T.check("a bonded node announces itself", [t["recipient"] for t in n.memserver.sent] == ["tpm_ready"])
    again = node()                               # restarted, its announcement still waiting in the pool
    again.memserver.transaction_pool = list(n.memserver.transaction_pool)
    again.maybe_tpm_ready()
    T.check("a restart does not announce twice while the first still waits", again.memserver.sent == [])
    again.memserver.transaction_pool = []
    again.maybe_tpm_ready()
    T.check("and does announce when none waits", len(again.memserver.sent) == 1)


for t in (one_bad_enrolment, unreadable_secrets, busy_chip, one_announcement):
    T.run(t.__name__.replace("_", " "), t)
T.done()

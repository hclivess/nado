"""Only an endorsement key on a SHA-256 template can activate the relay's credential, so a high-range RSA-3072 key
(SHA-384 / AES-256, TCG H-3) can never complete an enrolment.

An identity is named per endorsement KEY, and a chip may carry several. Enrolment ends in TPM2_ActivateCredential, and
the chip unwraps the relay's credential (ops/tpm_aik.make_credential: OAEP-SHA-256, KDFa-SHA-256, AES-128) with the
EK's OWN nameAlg and symmetric scheme. On a real TPM 2.0 implementation (swtpm), this drives that ceremony:

  1. an RSA-2048 SHA-256/AES-128 EK (L-1, H-1) activates the relay's credential (the honest path works)
  2. an RSA-3072 SHA-256 EK activates it too (key size is not what refuses; the template is)
  3. an RSA-3072 SHA-384/AES-256 EK (H-3) gets NO secret from the relay's credential
  4. ...while that same key DOES activate a credential made for SHA-384 (tpm2_makecredential), so 3 is the template
     refusing, not the software TPM failing at SHA-384

If make_credential ever learns another hash, 3 turns into an activation and this fails.

Requires swtpm and tpm2-tools; skips without them.
Run: python3 tests/test_only_a_sha256_endorsement_template_activates_the_relays_credential.py
"""
import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-ek-template-")
import atexit, shutil, socket, struct, subprocess, sys, time
atexit.register(shutil.rmtree, os.environ["HOME"], ignore_errors=True)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from ops import tpm_aik

_fails = []
SECRET = b"nado-secret-0123456789abcdef0123"


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        _fails.append(name)


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def ceremony(ek_alg, ek_hash, tool_credential=False):
    """ceremony_once, retried: a free port can be taken between the probe and swtpm's bind, and a loaded host (the
    pre-push runs tests in parallel) starts swtpm slowly. None only if it never came up."""
    for _ in range(4):
        r = ceremony_once(ek_alg, ek_hash, tool_credential)
        if r is not None:
            return r
    return None


def ceremony_once(ek_alg, ek_hash, tool_credential=False):
    """Start a fresh swtpm, make an AIK and an EK on the given template, seal SECRET to them, activate.
    Returns the activated bytes, or b"" when the chip released nothing."""
    d = tempfile.mkdtemp(dir=os.environ["HOME"])
    port = free_port()
    ctrl = port + 1                # the swtpm TCTI always talks to its control channel on port + 1
    proc = subprocess.Popen(["swtpm", "socket", "--tpm2", "--tpmstate", f"dir={d}",
                             "--server", f"type=tcp,port={port}", "--ctrl", f"type=tcp,port={ctrl}",
                             "--flags", "not-need-init,startup-clear"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    env = dict(os.environ, TPM2TOOLS_TCTI=f"swtpm:host=127.0.0.1,port={port}")

    def run(*a):
        return subprocess.run(list(a), cwd=d, env=env, capture_output=True, timeout=120)
    try:
        for _ in range(100):
            if proc.poll() is not None:
                return None
            if run("tpm2_getcap", "properties-fixed").returncode == 0:
                break
            time.sleep(0.2)
        else:
            return None
        run("tpm2_createprimary", "-Q", "-C", "o", "-G", "rsa2048:rsassa-sha256:null", "-g", "sha256", "-a",
            "fixedtpm|fixedparent|sensitivedataorigin|userwithauth|restricted|sign", "-c", "aik.ctx")
        run("tpm2_readpublic", "-Q", "-c", "aik.ctx", "-n", "aik.name")
        run("tpm2_flushcontext", "-t")
        run("tpm2_createprimary", "-Q", "-C", "e", "-G", ek_alg, "-g", ek_hash, "-a",
            "fixedtpm|fixedparent|sensitivedataorigin|userwithauth|restricted|decrypt", "-c", "ek.ctx")
        run("tpm2_readpublic", "-Q", "-c", "ek.ctx", "-f", "der", "-o", "ek.der")
        run("tpm2_readpublic", "-Q", "-c", "ek.ctx", "-o", "ek.pub")
        run("tpm2_flushcontext", "-t")
        name = open(os.path.join(d, "aik.name"), "rb").read()
        if tool_credential:
            open(os.path.join(d, "sec"), "wb").write(SECRET)
            run("tpm2_makecredential", "-Q", "-T", "none", "-u", "ek.pub", "-s", "sec", "-n", name.hex(), "-o", "cred")
        else:
            blob, seed = tpm_aik.make_credential(open(os.path.join(d, "ek.der"), "rb").read(), name, SECRET)
            open(os.path.join(d, "cred"), "wb").write(struct.pack(">II", 0xBADCC0DE, 1) + blob + seed)
        run("tpm2_activatecredential", "-Q", "-c", "aik.ctx", "-C", "ek.ctx", "-i", "cred", "-o", "out")
        out = os.path.join(d, "out")
        return open(out, "rb").read() if os.path.exists(out) else b""
    finally:
        proc.kill()
        proc.wait()


if not (shutil.which("swtpm") and shutil.which("tpm2_activatecredential")):
    print("SKIP  swtpm / tpm2-tools are not installed")
    sys.exit(0)

r = ceremony("rsa2048:aes128cfb", "sha256")
if r is None:
    print("SKIP  swtpm did not come up")
    sys.exit(0)
check("1. an RSA-2048 SHA-256/AES-128 EK (L-1, H-1) activates the relay's credential", r == SECRET, r)
r = ceremony("rsa3072:aes128cfb", "sha256")
check("2. an RSA-3072 SHA-256 EK activates it too: key size is not what refuses", r == SECRET, r)
r = ceremony("rsa3072:aes256cfb", "sha384")
# b"" and not merely "not SECRET": None means the TPM never ran, which must not pass as a refusal.
check("3. an RSA-3072 SHA-384/AES-256 EK (H-3) gets no secret from the relay's credential", r == b"", r)
r = ceremony("rsa3072:aes256cfb", "sha384", tool_credential=True)
check("4. ...while it does activate a credential made for SHA-384, so 3 is the template refusing", r == SECRET, r)

print("ALL PASS" if not _fails else f"FAILED: {_fails}")
sys.exit(1 if _fails else 0)

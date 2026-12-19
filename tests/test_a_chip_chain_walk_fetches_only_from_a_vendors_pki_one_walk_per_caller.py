import os, tempfile
os.environ["HOME"] = tempfile.mkdtemp(prefix="nado-test-")   # BEFORE anything else (CLAUDE.md rule 4); nado is not imported
"""The chain walk /tpm_enrol_id runs follows URLs printed in a certificate the CALLER made. Two holes (2026-12-19
review): any public host:port was fetched, so one address posting ~7 junk chains a minute, each naming a host that
drips one byte every 5 s, held all four walk slots and every honest chain that needed completing was refused; and
each post made this node send twelve GETs to any third party. Pinned here: only port 80 of a TPM vendor's own domain
is fetched, and a caller network (/24, /48) has at most one walk in flight."""
import ast, re, sys
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(R, "nado.py"), encoding="utf-8").read()
fails = 0
def ok(c, what):
    global fails
    print(("PASS  " if c else "FAIL  ") + what); fails += 0 if c else 1

tree = ast.parse(src)
want = {"_aia_host_ok", "_AIA_HOSTS"}
nodes = [n for n in tree.body if (isinstance(n, ast.FunctionDef) and n.name in want)
         or (isinstance(n, ast.Assign) and any(getattr(t, "id", None) in want for t in n.targets))]
ok(len(nodes) == len(want), "nado.py has the vendor allowlist and its check")
ns = {}
exec(compile(ast.Module(body=nodes, type_ignores=[]), "nado.py", "exec"), ns)
f = ns["_aia_host_ok"]
for u in ("http://tsci.intel.com/content/OnDieCA/certs/x.cer", "https://pki.infineon.com/OptigaRsaRootCA3/x.crt",
          "http://ftpm.amd.com/pki/aia/x", "http://sw-center.st.com/STSAFE/x.crt", "http://secure.globalsign.com/x.crt",
          "https://www.nuvoton.com/security/x.cer", "http://www.microsoft.com/pkiops/certs/x.crt", "http://tsci.intel.com:80/x"):
    ok(f(u), "a vendor's own PKI is fetched: " + u)
for u in ("http://attacker.example/x", "http://intel.com.attacker.example/x", "http://evilintel.com/x",
          "http://tsci.intel.com:9173/x", "http://tsci.intel.com:8080/x", "http://u@tsci.intel.com/x",
          "http://8.8.8.8/x", "ftp://tsci.intel.com/x", "http://[::1]/x", "not a url"):
    ok(not f(u), "anything else is never fetched: " + u)

fd = re.search(r"\ndef _fetch_der\(.*?\n(?=\ndef )", src, re.S).group(0)
ok("if not _aia_host_ok(url):" in fd and fd.index("if not _aia_host_ok(url):") < fd.index("public_only_opener().open"),
   "_fetch_der checks the vendor allowlist before it connects")
h = re.search(r"\nasync def tpm_enrol_id\(.*?\n(?=\nasync def |\ndef )", src, re.S).group(0)
ok("_who not in _aia_callers" in h and "_aia_callers.add(_who)" in h and "_aia_callers.discard(_who)" in h
   and h.index("_aia_callers.discard(_who)") > h.index("finally:"),
   "a caller network has one walk in flight, released however the walk ends")
ok("_who = _refused_ek_caller(_ip(request))" in h, "the caller is counted by its /24 or /48, not one address")
print("\nall passed" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)

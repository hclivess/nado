# TPM vendor intermediate certificates

Every certificate here is a CA certificate that the node's own kernel (`ops.attest_native.verify_ek`) verified,
link by link, to one of the pinned vendor endorsement roots in `../ek/`. One file per certificate, named by the
SHA-256 of its DER; the `subject:` line above each PEM block is for the reader only.

**What it is for.** A machine hands the relay the certificates its platform holds, which is often the
endorsement certificate and nothing else. `/tpm_enrol_id` completes the path from this store first and follows the
certificates' AIA addresses only for an issuer that is not here, so enrolment does not depend on a vendor's website
being up (or reachable from the relay).

**What it is not.** Nothing here is trusted. A certificate in this directory grants nothing on its own: the completed
chain must still verify to a pinned root, consensus verifies the chain the transaction carries, and validation reads
no file from this directory. Adding or removing a file changes no consensus rule.

**Sources (2026-12-19).** Microsoft's TrustedTpm.cab (the vendors' published RootCA/IntermediateCA sets, Microsoft's
own vTPM folder excluded), every CA Issuers address printed in those certificates, Infineon's numbered OPTIGA
manufacturing CAs at `pki.infineon.com`, and intermediates carried by endorsement chains real machines sent this relay.

**Refreshing.** Fetch the same sources into an empty directory, keep each CA certificate whose chain to a pinned root
`verify_ek` accepts up to the leaf checks (a verdict of "not marked tcg-kp-EKCertificate" or "must not be a CA" means
the path verified; an `x5c[i] ...` verdict means it did not), and write it here as `<sha256>.pem`.
`tests/test_an_endorsement_chain_completes_from_the_repos_intermediate_store_without_the_network.py` re-verifies every
file, so a certificate that does not chain to a pinned root cannot be committed.

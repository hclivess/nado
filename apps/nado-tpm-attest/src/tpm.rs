//! TPM 2.0 commands — the documented path, and deliberately platform-independent.
//!
//! WHY RAW, AFTER ALL THE NCRYPT WORK. `NCryptCreateClaim` mints a FRESH signing key per call: measured on a
//! real chip, the RSASSA pubArea inside the claim is not the AIK we hold, its modulus differs on every call,
//! and qualifiedSigner changes with it. A WebAuthn `tpm` statement requires certInfo to be signed by the key
//! in x5c[0], so a claim-derived statement can never verify against any certificate we issue. That route is
//! closed, and no amount of nonce work reopens it.
//!
//! Raw TPM2_Certify closes it properly: WE choose the signing key, so certInfo is signed by exactly the key
//! whose certificate goes in x5c, and we choose qualifyingData, so the challenge binds where the verifier
//! looks for it. It also drops Microsoft out of the design entirely rather than working around one of their
//! services — the same code path then serves every TPM 2.0 carrying a vendor endorsement certificate.
//!
//! And unlike Microsoft's KAST/KADS container, every byte here is specified: TCG TPM 2.0 Library Part 2
//! (structures) and Part 3 (commands). Command codes below are taken from tpm2-tss's tss2_tpm2_types.h rather
//! than from memory — TPM2_CC_MakeCredential is 0x168, which is exactly the kind of value that is easy to
//! misremember and impossible to debug afterwards.
//!
//! THE COMMAND BYTES ARE THE SAME EVERYWHERE. A TPM speaks TCG Part 3 whether it is reached through Windows'
//! TBS or through /dev/tpmrm0 on Linux, so only the transport differs — that is the `Tpm` trait below, and it
//! is the whole of the platform-specific surface. Keeping the commands here rather than inside the Windows
//! transport is what makes Linux support a new file instead of a second implementation, and it lets the exact
//! command framing be unit-tested on a host with no TPM at all.
#![allow(dead_code)]

/// A way to hand a command to a chip and get its response. Implemented by the TBS transport on Windows and by
/// the character device on Linux; nothing else in this module knows which it is talking to.
pub trait Tpm {
    fn transmit(&self, cmd: &[u8]) -> Result<Vec<u8>, u32>;
}

// TPM2_CC_* — verified against tpm2-tss/include/tss2/tss2_tpm2_types.h
pub const CC_CREATE_PRIMARY: u32 = 0x0000_0131;
pub const CC_ACTIVATE_CREDENTIAL: u32 = 0x0000_0147;
pub const CC_CERTIFY: u32 = 0x0000_0148;
pub const CC_POLICY_SECRET: u32 = 0x0000_0151;
pub const CC_CREATE: u32 = 0x0000_0153;
pub const CC_LOAD: u32 = 0x0000_0157;
pub const CC_FLUSH_CONTEXT: u32 = 0x0000_0165;
pub const CC_MAKE_CREDENTIAL: u32 = 0x0000_0168;
pub const CC_READ_PUBLIC: u32 = 0x0000_0173;
pub const CC_START_AUTH_SESSION: u32 = 0x0000_0176;
pub const CC_GET_CAPABILITY: u32 = 0x0000_017a;

pub const ST_NO_SESSIONS: u16 = 0x8001;
pub const ST_SESSIONS: u16 = 0x8002;

pub const RH_OWNER: u32 = 0x4000_0001;
pub const RH_NULL: u32 = 0x4000_0007;
pub const RH_ENDORSEMENT: u32 = 0x4000_000B;
pub const RS_PW: u32 = 0x4000_0009; // the password "session" used for empty auth

pub const ALG_RSA: u16 = 0x0001;
pub const ALG_SHA1: u16 = 0x0004;
pub const ALG_SHA256: u16 = 0x000B;
pub const ALG_NULL: u16 = 0x0010;
pub const ALG_RSASSA: u16 = 0x0014;

/// A command being assembled. The header's size field can only be filled in once the body is complete, so it
/// is patched in `finish()` rather than guessed at.
pub struct Cmd {
    buf: Vec<u8>,
    tag: u16,
}

impl Cmd {
    pub fn new(tag: u16, code: u32) -> Self {
        let mut buf = Vec::with_capacity(64);
        buf.extend_from_slice(&tag.to_be_bytes());
        buf.extend_from_slice(&0u32.to_be_bytes()); // commandSize, patched by finish()
        buf.extend_from_slice(&code.to_be_bytes());
        Cmd { buf, tag }
    }
    pub fn u16(&mut self, v: u16) -> &mut Self { self.buf.extend_from_slice(&v.to_be_bytes()); self }
    pub fn u32(&mut self, v: u32) -> &mut Self { self.buf.extend_from_slice(&v.to_be_bytes()); self }
    pub fn raw(&mut self, b: &[u8]) -> &mut Self { self.buf.extend_from_slice(b); self }
    /// A TPM2B_*: 16-bit size then the bytes.
    pub fn tpm2b(&mut self, b: &[u8]) -> &mut Self {
        self.u16(b.len() as u16);
        self.raw(b)
    }
    /// One password authorization for empty auth: handle, nonce(0), attributes(0), hmac(0).
    pub fn pw_auth(&mut self) -> &mut Self {
        let area = {
            let mut a = Vec::new();
            a.extend_from_slice(&RS_PW.to_be_bytes());
            a.extend_from_slice(&0u16.to_be_bytes()); // nonce
            a.push(0);                                // sessionAttributes
            a.extend_from_slice(&0u16.to_be_bytes()); // hmac
            a
        };
        self.u32(area.len() as u32);
        self.raw(&area)
    }
    pub fn finish(mut self) -> Vec<u8> {
        let n = self.buf.len() as u32;
        self.buf[2..6].copy_from_slice(&n.to_be_bytes());
        let _ = self.tag;
        self.buf
    }
}

/// A response, read positionally. Every accessor is bounds-checked and returns None rather than panicking:
/// this parses bytes from a device, and a truncated or unexpected reply must surface as a clean error.
pub struct Rsp<'a> {
    pub tag: u16,
    pub code: u32,
    body: &'a [u8],
    pos: usize,
}

impl<'a> Rsp<'a> {
    pub fn parse(b: &'a [u8]) -> Option<Rsp<'a>> {
        if b.len() < 10 { return None; }
        let tag = u16::from_be_bytes([b[0], b[1]]);
        let size = u32::from_be_bytes([b[2], b[3], b[4], b[5]]) as usize;
        let code = u32::from_be_bytes([b[6], b[7], b[8], b[9]]);
        // A SIZE BELOW THE 10-BYTE HEADER IS MALFORMED, not a panic: `&b[10..size]` with size < 10 aborted the chip
        // thread, and the tray, which never heard back, showed "busy" forever (audit 2026-12-18). INVARIANT: every
        // slice of a chip reply is bounds-checked here or through get().
        if size < 10 || size > b.len() { return None; }
        Some(Rsp { tag, code, body: &b[10..size], pos: 0 })
    }
    pub fn ok(&self) -> bool { self.code == 0 }
    pub fn u8(&mut self) -> Option<u8> {
        let v = *self.body.get(self.pos)?;
        self.pos += 1;
        Some(v)
    }
    pub fn u16(&mut self) -> Option<u16> {
        let v = u16::from_be_bytes([*self.body.get(self.pos)?, *self.body.get(self.pos + 1)?]);
        self.pos += 2;
        Some(v)
    }
    pub fn u32(&mut self) -> Option<u32> {
        let s = self.body.get(self.pos..self.pos + 4)?;
        self.pos += 4;
        Some(u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
    }
    pub fn tpm2b(&mut self) -> Option<&'a [u8]> {
        let n = self.u16()? as usize;
        let s = self.body.get(self.pos..self.pos + n)?;
        self.pos += n;
        Some(s)
    }
    pub fn rest(&self) -> &'a [u8] { &self.body[self.pos.min(self.body.len())..] }
}

/// TPM2_ReadPublic — the public area, name and qualified name of a loaded object. This is how we learn a key's
/// Name for the credential binding without trusting anything the host tells us.
pub fn read_public(t: &dyn Tpm, handle: u32) -> Result<(Vec<u8>, Vec<u8>), u32> {
    let mut c = Cmd::new(ST_NO_SESSIONS, CC_READ_PUBLIC);
    c.u32(handle);
    let r = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&r).ok_or(0xFFFF_FFFEu32)?;
    if !r.ok() { return Err(r.code); }
    let pub_area = r.tpm2b().ok_or(0xFFFF_FFFEu32)?.to_vec();
    let name = r.tpm2b().ok_or(0xFFFF_FFFEu32)?.to_vec();
    Ok((pub_area, name))
}

/// TPM2_Certify — the whole point. `qualifying_data` lands in certInfo.extraData, which is where the verifier
/// looks for hash(authData || clientDataHash), and the signature is made by `sign_handle`, which is the key
/// whose certificate we put in x5c. Both facts are ours to choose here, and neither was on the NCrypt path.
pub fn certify(t: &dyn Tpm, object: u32, sign_handle: u32, qualifying_data: &[u8]) -> Result<(Vec<u8>, Vec<u8>), u32> {
    let mut c = Cmd::new(ST_SESSIONS, CC_CERTIFY);
    c.u32(object).u32(sign_handle);
    // two authorizations: one per handle, both empty-password
    let area = {
        let mut a = Vec::new();
        for _ in 0..2 {
            a.extend_from_slice(&RS_PW.to_be_bytes());
            a.extend_from_slice(&0u16.to_be_bytes());
            a.push(0);
            a.extend_from_slice(&0u16.to_be_bytes());
        }
        a
    };
    c.u32(area.len() as u32).raw(&area);
    c.tpm2b(qualifying_data);
    c.u16(ALG_RSASSA).u16(ALG_SHA256);          // inScheme: RSASSA over SHA-256
    let r = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&r).ok_or(0xFFFF_FFFEu32)?;
    if !r.ok() { return Err(r.code); }
    let _param_size = r.u32();
    let cert_info = r.tpm2b().ok_or(0xFFFF_FFFEu32)?.to_vec();
    // TPMT_SIGNATURE: sigAlg(2) hashAlg(2) then the TPM2B signature
    let _sig_alg = r.u16().ok_or(0xFFFF_FFFEu32)?;
    let _hash_alg = r.u16().ok_or(0xFFFF_FFFEu32)?;
    let sig = r.tpm2b().ok_or(0xFFFF_FFFEu32)?.to_vec();
    Ok((cert_info, sig))
}

// --- object templates ----------------------------------------------------------------------------------
//
// objectAttributes bits (TCG Part 2 §8.3): fixedTPM 0x2, fixedParent 0x10, sensitiveDataOrigin 0x20,
// userWithAuth 0x40, adminWithPolicy 0x80, noDA 0x400, restricted 0x10000, decrypt 0x20000, sign 0x40000.

/// The TCG EK Credential Profile L-1 template (RSA 2048). Its attributes and authPolicy are fixed by that
/// profile, not chosen by us: reproduce them byte for byte or the primary derives to a DIFFERENT key than the
/// one the vendor certified, and the endorsement certificate then belongs to a key we do not hold.
pub const EK_ATTRS: u32 = 0x0003_00B2; // fixedTPM|fixedParent|sensitiveDataOrigin|adminWithPolicy|restricted|decrypt

/// The well-known EK authPolicy: PolicySecret(TPM_RH_ENDORSEMENT) under SHA-256. Because the EK is
/// adminWithPolicy, using it at all requires a policy session that satisfies exactly this.
pub const EK_POLICY_SHA256: [u8; 32] = [
    0x83, 0x71, 0x97, 0x67, 0x44, 0x84, 0xb3, 0xf8, 0x1a, 0x90, 0xcc, 0x8d, 0x46, 0xa5, 0xd7, 0x24,
    0xfd, 0x52, 0xd7, 0x6e, 0x06, 0x52, 0x0b, 0x64, 0xf2, 0xa1, 0xda, 0x1b, 0x33, 0x14, 0x69, 0xaa];

/// A restricted RSA-2048 signing key — an attestation key. Restricted is what makes TPM2_Certify meaningful:
/// such a key will only ever sign TPM-generated structures, so a signature from it cannot be an arbitrary
/// message the host chose. noDA matches what Windows uses for its own AIKs.
pub const AIK_ATTRS: u32 = 0x0005_0472; // fixedTPM|fixedParent|sensitiveDataOrigin|userWithAuth|noDA|restricted|sign

pub fn ek_template() -> Vec<u8> {
    let mut t = Vec::new();
    t.extend_from_slice(&ALG_RSA.to_be_bytes());
    t.extend_from_slice(&ALG_SHA256.to_be_bytes());
    t.extend_from_slice(&EK_ATTRS.to_be_bytes());
    t.extend_from_slice(&(EK_POLICY_SHA256.len() as u16).to_be_bytes());
    t.extend_from_slice(&EK_POLICY_SHA256);
    // parameters: symmetric AES-128-CFB, scheme NULL, keyBits 2048, exponent default
    t.extend_from_slice(&0x0006u16.to_be_bytes());  // TPM_ALG_AES
    t.extend_from_slice(&128u16.to_be_bytes());
    t.extend_from_slice(&0x0043u16.to_be_bytes());  // TPM_ALG_CFB
    t.extend_from_slice(&ALG_NULL.to_be_bytes());
    t.extend_from_slice(&2048u16.to_be_bytes());
    t.extend_from_slice(&0u32.to_be_bytes());
    // unique: the profile's 256 zero bytes
    t.extend_from_slice(&256u16.to_be_bytes());
    t.extend_from_slice(&[0u8; 256]);
    t
}

/// The attestation key template for a given ATTEMPT.
///
/// THE ATTEMPT NUMBER IS THE RETRY MECHANISM, and it costs nothing. An enrolment id is derived from
/// (chain, endorsement identity, attestation key name), so a different key is a different enrolment
/// with a freshly drawn challenger set — available immediately, with no waiting for the previous
/// record to expire and no consensus rule involved. A primary is derived from its whole template, so
/// varying `unique` yields a different key while leaving every attribute the security argument rests
/// on exactly as it was.
///
/// This matters because the thing that stalls an enrolment is not the chip and not the chain: it is a
/// drawn challenger that cannot answer. Waiting out an expiry to get a new draw made that cost over an
/// hour. Deriving a new key costs one TPM2_CreatePrimary.
pub fn aik_template_for(attempt: u32) -> Vec<u8> {
    let mut t = aik_template();
    // Replace the empty `unique` with the attempt number, so attempt 0 is byte-identical to the
    // original template and every later attempt derives a distinct key.
    if attempt > 0 {
        let n = t.len();
        t.truncate(n - 2);                       // drop the empty TPM2B unique
        let mut u = vec![0u8; 256];
        u[..4].copy_from_slice(&attempt.to_be_bytes());
        t.extend_from_slice(&(u.len() as u16).to_be_bytes());
        t.extend_from_slice(&u);
    }
    t
}

pub fn aik_template() -> Vec<u8> {
    let mut t = Vec::new();
    t.extend_from_slice(&ALG_RSA.to_be_bytes());
    t.extend_from_slice(&ALG_SHA256.to_be_bytes());
    t.extend_from_slice(&AIK_ATTRS.to_be_bytes());
    t.extend_from_slice(&0u16.to_be_bytes());       // authPolicy: none
    t.extend_from_slice(&ALG_NULL.to_be_bytes());   // symmetric: none (a signing key)
    t.extend_from_slice(&ALG_RSASSA.to_be_bytes()); // scheme RSASSA...
    t.extend_from_slice(&ALG_SHA256.to_be_bytes()); // ...over SHA-256, so certInfo is COSE -257, not RS1
    t.extend_from_slice(&2048u16.to_be_bytes());
    t.extend_from_slice(&0u32.to_be_bytes());
    t.extend_from_slice(&0u16.to_be_bytes());       // unique: empty
    t
}

/// TPM2_CreatePrimary. Returns (handle, pubArea, name).
pub fn create_primary(t: &dyn Tpm, hierarchy: u32, template: &[u8]) -> Result<(u32, Vec<u8>, Vec<u8>), u32> {
    let mut c = Cmd::new(ST_SESSIONS, CC_CREATE_PRIMARY);
    c.u32(hierarchy);
    c.pw_auth();
    // inSensitive: TPM2B_SENSITIVE_CREATE { userAuth: empty, data: empty }
    c.u16(4).u16(0).u16(0);
    c.tpm2b(template);                              // inPublic
    c.u16(0);                                       // outsideInfo
    c.u32(0);                                       // creationPCR: no selections
    let r = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&r).ok_or(0xFFFF_FFFEu32)?;
    if !r.ok() { return Err(r.code); }
    let handle = r.u32().ok_or(0xFFFF_FFFEu32)?;
    let _param_size = r.u32();
    let pub_area = r.tpm2b().ok_or(0xFFFF_FFFEu32)?.to_vec();
    // creationData, creationHash, then the ticket, then the name
    let _creation_data = r.tpm2b().ok_or(0xFFFF_FFFEu32)?;
    let _creation_hash = r.tpm2b().ok_or(0xFFFF_FFFEu32)?;
    let _tk_tag = r.u16().ok_or(0xFFFF_FFFEu32)?;
    let _tk_hierarchy = r.u32().ok_or(0xFFFF_FFFEu32)?;
    let _tk_digest = r.tpm2b().ok_or(0xFFFF_FFFEu32)?;
    let name = r.tpm2b().ok_or(0xFFFF_FFFEu32)?.to_vec();
    Ok((handle, pub_area, name))
}

/// TPM2_StartAuthSession for a policy session (SHA-256, no salt, no bind). Returns the session handle.
pub fn start_policy_session(t: &dyn Tpm) -> Result<u32, u32> {
    let mut c = Cmd::new(ST_NO_SESSIONS, CC_START_AUTH_SESSION);
    c.u32(RH_NULL).u32(RH_NULL);
    c.tpm2b(&[0u8; 16]);                            // nonceCaller: at least the hash size/2, 16 is safe
    c.u16(0);                                       // encryptedSalt: none
    c.raw(&[0x01]);                                 // sessionType: TPM_SE_POLICY
    c.u16(ALG_NULL);                                // symmetric: none
    c.u16(ALG_SHA256);                              // authHash
    let r = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&r).ok_or(0xFFFF_FFFEu32)?;
    if !r.ok() { return Err(r.code); }
    r.u32().ok_or(0xFFFF_FFFEu32)
}

/// TPM2_PolicySecret against the endorsement hierarchy — what satisfies the EK's authPolicy. With empty
/// endorsement auth this needs no password, but the session is still mandatory: the EK is adminWithPolicy, so
/// a plain password authorization is refused however empty the hierarchy auth happens to be.
pub fn policy_secret_endorsement(t: &dyn Tpm, session: u32) -> Result<(), u32> {
    let mut c = Cmd::new(ST_SESSIONS, CC_POLICY_SECRET);
    c.u32(RH_ENDORSEMENT).u32(session);
    c.pw_auth();
    c.u16(0);                                       // nonceTPM
    c.u16(0);                                       // cpHashA
    c.u16(0);                                       // policyRef
    c.u32(0);                                       // expiration
    let r = t.transmit(&c.finish())?;
    let r = Rsp::parse(&r).ok_or(0xFFFF_FFFEu32)?;
    if !r.ok() { return Err(r.code); }
    Ok(())
}

/// TPM2_ActivateCredential — the proof. The chip returns the sealed secret ONLY if `activate` (our AIK) and
/// `key` (the endorsement key) are objects in the SAME TPM, which is precisely the statement the issuer needs
/// signed and the reason the handshake cannot be made non-interactive.
///
/// Two authorizations: the AIK by password (empty), and the EK by the policy session that PolicySecret has
/// already satisfied.
pub fn activate_credential(t: &dyn Tpm, activate: u32, key: u32, session: u32,
                           credential_blob: &[u8], secret: &[u8]) -> Result<Vec<u8>, u32> {
    let mut c = Cmd::new(ST_SESSIONS, CC_ACTIVATE_CREDENTIAL);
    c.u32(activate).u32(key);
    let area = {
        let mut a = Vec::new();
        // activateHandle: empty password
        a.extend_from_slice(&RS_PW.to_be_bytes());
        a.extend_from_slice(&0u16.to_be_bytes());
        a.push(0);
        a.extend_from_slice(&0u16.to_be_bytes());
        // keyHandle: the policy session, continueSession so it survives for a retry
        a.extend_from_slice(&session.to_be_bytes());
        a.extend_from_slice(&0u16.to_be_bytes());
        a.push(0x01);
        a.extend_from_slice(&0u16.to_be_bytes());
        a
    };
    c.u32(area.len() as u32).raw(&area);
    // Both arrive already TPM2B-wrapped from the issuer, so they are written raw rather than re-wrapped.
    c.raw(credential_blob);
    c.raw(secret);
    let r = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&r).ok_or(0xFFFF_FFFEu32)?;
    if !r.ok() { return Err(r.code); }
    let _param_size = r.u32();
    Ok(r.tpm2b().ok_or(0xFFFF_FFFEu32)?.to_vec())
}

/// TPM2_FlushContext — transient handles are a scarce resource; leaking them wedges the chip for other
/// software until reboot.
pub fn flush(t: &dyn Tpm, handle: u32) -> Result<(), u32> {
    let mut c = Cmd::new(ST_NO_SESSIONS, CC_FLUSH_CONTEXT);
    c.u32(handle);
    let r = t.transmit(&c.finish())?;
    let r = Rsp::parse(&r).ok_or(0xFFFF_FFFEu32)?;
    if !r.ok() { return Err(r.code); }
    Ok(())
}

/// Transient object handles currently loaded. TPM_CAP_HANDLES over the 0x80000000 range.
pub fn transient_handles(t: &dyn Tpm) -> Result<Vec<u32>, u32> {
    let mut c = Cmd::new(ST_NO_SESSIONS, CC_GET_CAPABILITY);
    c.u32(1).u32(0x8000_0000).u32(32);          // TPM_CAP_HANDLES, first transient, up to 32
    let r = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&r).ok_or(0xFFFF_FFFEu32)?;
    if !r.ok() { return Err(r.code); }
    // TPMS_CAPABILITY_DATA: moreData is ONE byte (TPMI_YES_NO), then the capability word, then TPML_HANDLE's
    // count. Reading moreData as two bytes misaligns everything after it and the handle list comes back empty
    // — which looks exactly like "nothing to flush" rather than like a parse bug.
    let _more = r.u8();
    let _capability = r.u32();
    let mut out = Vec::new();
    if let Some(n) = r.u32() {
        for _ in 0..n.min(32) {
            match r.u32() { Some(h) => out.push(h), None => break }
        }
    }
    Ok(out)
}

/// Flush every loaded transient object. A crashed or failed run leaves its primaries behind, and a TPM has
/// only a handful of object slots — the next run then dies with TPM_RC_OBJECT_MEMORY (0x902) for reasons that
/// have nothing to do with what it is testing. Production must flush on every exit path; this is the broom for
/// when something did not.
pub fn flush_all_transient(t: &dyn Tpm) -> usize {
    let handles = transient_handles(t).unwrap_or_default();
    handles.iter().filter(|h| flush(t, **h).is_ok()).count()
}

// --- THE ENDORSEMENT CERTIFICATE, OUT OF THE CHIP'S OWN NV -------------------------------------------
//
// The vendor's signature over the endorsement key is what the whole vendor-endorsed path rests on, and
// there is no service to fetch it from — the chip carries it, at the indices TCG reserves (EK Credential
// Profile 2.2.1.4).
//
// THE CHUNKING IS THE PART THAT MATTERS. TPM_PT_NV_BUFFER_MAX is 512 on some parts and 1024 on others,
// and real endorsement certificates are 1-2 KiB, so a reader that issues one NV_Read gets a TRUNCATED
// certificate and no error at all — which then fails chain verification later, pointing at the wrong
// thing entirely.

pub const NV_EK_CERT_RSA: u32 = 0x01C0_0002;
pub const NV_EK_CERT_ECC: u32 = 0x01C0_000A;
/// The HIGH-RANGE RSA-2048 EK certificate (TCG EK Credential Profile H-1). It is NEVER part of an enrolment: it is
/// read only so the relay can count, without keeping it, which chips carry one and whether it is the same key as the
/// low-range one (newer chips are moving to the high range; ops/ek_h1_seen). INVARIANT: ek_chain never reads it.
pub const NV_EK_CERT_RSA_H1: u32 = 0x01C0_0012;

/// The H-1 certificate bytes, or None when the chip has none (or will not hand it over). Measurement only.
pub fn ek_h1_cert(t: &dyn Tpm) -> Option<Vec<u8>> {
    let size = nv_size(t, NV_EK_CERT_RSA_H1)?;
    if size == 0 {
        return None;
    }
    let bytes = nv_read(t, NV_EK_CERT_RSA_H1, size).ok()?;
    split_der_certs(&bytes).into_iter().next()
}
const CC_NV_READ: u32 = 0x0000_014E;
const CC_NV_READ_PUBLIC: u32 = 0x0000_0169;
const NV_CHUNK: u16 = 512;

/// The declared data size of an NV index, or None when it is not defined.
pub fn nv_size(t: &dyn Tpm, index: u32) -> Option<u16> {
    let mut c = Cmd::new(ST_NO_SESSIONS, CC_NV_READ_PUBLIC);
    c.u32(index);
    let raw = t.transmit(&c.finish()).ok()?;
    let mut r = Rsp::parse(&raw)?;
    if !r.ok() {
        return None;
    }
    let pub_area = r.tpm2b()?;
    // TPMS_NV_PUBLIC: nvIndex(4) nameAlg(2) attributes(4) authPolicy(TPM2B) dataSize(2)
    let policy_len = u16::from_be_bytes([*pub_area.get(10)?, *pub_area.get(11)?]) as usize;
    let o = 12 + policy_len;
    Some(u16::from_be_bytes([*pub_area.get(o)?, *pub_area.get(o + 1)?]))
}

/// Read `size` bytes from an NV index, in chunks the chip will accept. Authorised as the OWNER, which
/// is what the endorsement certificate indices expect and what `tpm2_nvread -C o` does.
pub fn nv_read(t: &dyn Tpm, index: u32, size: u16) -> Result<Vec<u8>, u32> {
    let mut out: Vec<u8> = Vec::with_capacity(size as usize);
    while out.len() < size as usize {
        let want = NV_CHUNK.min(size - out.len() as u16);
        let mut c = Cmd::new(ST_SESSIONS, CC_NV_READ);
        c.u32(RH_OWNER).u32(index).pw_auth().u16(want).u16(out.len() as u16);
        let raw = t.transmit(&c.finish())?;
        let mut r = Rsp::parse(&raw).ok_or(1u32)?;
        if !r.ok() {
            return Err(r.code);
        }
        r.u32();                                  // parameterSize
        let chunk = r.tpm2b().ok_or(1u32)?;
        if chunk.is_empty() {
            return Err(1);
        }
        out.extend_from_slice(chunk);
    }
    Ok(out)
}

/// Indices where vendors keep the ISSUING certificates above the leaf. AMD's endorsement key does not
/// chain straight to its root — it goes through an intermediate — so a client that sends only the leaf
/// hands the verifier a chain it cannot complete, and the machine is refused for a reason that has
/// nothing to do with its hardware.
const NV_EK_CHAIN: [u32; 4] = [0x01C0_0100, 0x01C0_0101, 0x01C0_0102, 0x01C0_0103];
const NV_EK_CHAIN_FIRST: u32 = 0x01C0_0100;
const NV_EK_CHAIN_LAST: u32 = 0x01C0_01FF;

/// Every DEFINED index in the EK certificate chain range, asked of the chip (TPM_CAP_HANDLES), plus the four
/// fixed indices whatever it answers.
///
/// THE RANGE IS 256 HANDLES, NOT FOUR. Reading only 0x01C00100-103 is a guess about where a vendor put its
/// intermediates, and a Meteor Lake PTT was refused (2026-11-13) holding its ROM and Kernel CAs while the PTT
/// CA that issued its leaf was nowhere in what the helper read. That CA is generated on the die and published
/// nowhere, so if the chip does not hand it over no relay can find it. Reading more costs nothing in trust:
/// every certificate is checked link by link up to a pinned vendor root, so an extra one is only a hint.
pub fn ek_chain_indices(t: &dyn Tpm) -> Vec<u32> {
    let mut c = Cmd::new(ST_NO_SESSIONS, CC_GET_CAPABILITY);
    c.u32(1).u32(NV_EK_CHAIN_FIRST).u32(256);            // TPM_CAP_HANDLES from the first chain index
    let listed = (|| {
        let raw = t.transmit(&c.finish()).ok()?;
        let mut r = Rsp::parse(&raw)?;
        if !r.ok() {
            return None;
        }
        let _more = r.u8()?;                             // TPMI_YES_NO is ONE byte (see transient_handles)
        let _capability = r.u32()?;
        let n = r.u32()?;
        let mut v = Vec::new();
        for _ in 0..n.min(256) {
            let h = r.u32()?;
            // the list runs on past the range into whatever NV the platform defined next; only the chain range
            if (NV_EK_CHAIN_FIRST..=NV_EK_CHAIN_LAST).contains(&h) {
                v.push(h);
            }
        }
        Some(v)
    })();
    // the fixed four are always read, so a firmware that enumerates wrongly never reads LESS than before
    let mut v = listed.unwrap_or_default();
    for h in NV_EK_CHAIN {
        if !v.contains(&h) {
            v.push(h);
        }
    }
    v.sort_unstable();
    v
}

/// The chip's endorsement certificate chain (DER), leaf first, or an empty vec if it holds none.
///
/// Intermediates are a ROUTING HINT and nothing more: the verifier checks every link and trusts only
/// pinned roots, so sending whatever the chip happens to store costs nothing and rescues the common
/// case. RSA leaf first — that is the index populated on the firmware TPMs this path exists for.
pub fn ek_chain(t: &dyn Tpm) -> Vec<Vec<u8>> {
    let mut chain = Vec::new();
    for index in [NV_EK_CERT_RSA, NV_EK_CERT_ECC] {
        if let Some(size) = nv_size(t, index) {
            if size > 0 {
                if let Ok(bytes) = nv_read(t, index, size) {
                    // Split here too: an NV index is a byte range, and nothing stops a platform putting
                    // the leaf and its issuers in one. Treating the range as a single certificate is the
                    // same mistake that hid an Intel machine's intermediates inside its own chip.
                    chain.extend(split_der_certs(&bytes));
                    break;
                }
            }
        }
    }
    // READ THE CHAIN RANGE EVEN WITH NO LEAF IN NV. This returned early when the endorsement CERTIFICATE
    // was not in NV, which is the normal case on the machines that need the chain most: an Intel CSME
    // part keeps its leaf in an operating-system store while the ROM / Kernel / PTT intermediates sit in
    // the NV chain range, so bailing out here threw away the only copy of the intermediates in existence.
    // A machine was refused holding a genuine Intel-signed leaf whose issuer was sitting in its own chip.
    chain.extend(ek_chain_extra(t));
    chain
}

/// The certificates in the EK CERTIFICATE CHAIN NV range (TCG EK Credential Profile §2.2.1.5.2,
/// "Handle Values for EK Certificate Chains"), flattened.
///
/// EACH INDEX MAY HOLD SEVERAL CERTIFICATES, concatenated with nothing between them: Intel's ODCA stores
/// the ROM, Kernel and PTT intermediates this way. Pushing the blob whole gives the verifier one object
/// that is not a certificate, so it must be split on the DER structure itself.
pub fn ek_chain_extra(t: &dyn Tpm) -> Vec<Vec<u8>> {
    let mut out = Vec::new();
    for index in ek_chain_indices(t) {
        if let Some(size) = nv_size(t, index) {
            if size > 0 {
                if let Ok(bytes) = nv_read(t, index, size) {
                    out.extend(split_der_certs(&bytes));
                }
            }
        }
    }
    out
}

/// Split concatenated DER certificates. Each is SEQUENCE (0x30) with a long-form length, so the length
/// says where the next one starts; anything that does not parse ends the walk rather than being guessed at.
pub fn split_der_certs(buf: &[u8]) -> Vec<Vec<u8>> {
    let mut out = Vec::new();
    let mut o = 0usize;
    while o + 4 <= buf.len() {
        if buf[o] != 0x30 || buf[o + 1] & 0x80 == 0 {
            break;
        }
        let n = (buf[o + 1] & 0x7f) as usize;
        if n == 0 || n > 4 || o + 2 + n > buf.len() {
            break;
        }
        let mut len = 0usize;
        for i in 0..n {
            len = (len << 8) | buf[o + 2 + i] as usize;
        }
        let end = o + 2 + n + len;
        if len == 0 || end > buf.len() {
            break;
        }
        out.push(buf[o..end].to_vec());
        o = end;
    }
    out
}


// --- CREATING A KEY UNDER THE ENDORSEMENT KEY (a hardware capability probe, NOT a proof) -------------
//
// WHAT THIS IS FOR, AND WHAT IT IS NOT. An architecture that replaced the four-message exchange with a
// single self-certifying message was proposed and RETRACTED the same day: it is forgeable in software,
// because nothing vendor-signed reaches the key doing the signing (see
// tests/test_certify_creation_is_forgeable.py). These commands are still worth running on real silicon
// as a capability question — can a firmware TPM use its endorsement key as a storage parent at all —
// but a passing result proves a chip can do something, not that a design is sound.

pub const CC_CERTIFY_CREATION: u32 = 0x0000_014A;

/// TPM2_Create under `parent` using a policy session. Returns (outPrivate, outPublic, creationData,
/// creationHash, creationTicket).
pub fn create_under(t: &dyn Tpm, parent: u32, session: u32, template: &[u8])
        -> Result<(Vec<u8>, Vec<u8>, Vec<u8>, Vec<u8>, Vec<u8>), u32> {
    let mut c = Cmd::new(ST_SESSIONS, CC_CREATE);
    c.u32(parent);
    c.u32(9 + 4).u32(session).u16(0).raw(&[1]).u16(0);   // policy session, continueSession
    c.tpm2b(&[&tpm2b_of(&[])[..], &tpm2b_of(&[])[..]].concat());
    c.tpm2b(template);
    c.tpm2b(&[]);
    c.u32(0);
    let raw = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&raw).ok_or(1u32)?;
    if !r.ok() {
        return Err(r.code);
    }
    r.u32();
    let priv_ = r.tpm2b().ok_or(1u32)?.to_vec();
    let pub_ = r.tpm2b().ok_or(1u32)?.to_vec();
    let cdata = r.tpm2b().ok_or(1u32)?.to_vec();
    let chash = r.tpm2b().ok_or(1u32)?.to_vec();
    let tag = r.u16().ok_or(1u32)?;
    let hier = r.u32().ok_or(1u32)?;
    let tkd = r.tpm2b().ok_or(1u32)?.to_vec();
    let mut ticket = Vec::new();
    ticket.extend_from_slice(&tag.to_be_bytes());
    ticket.extend_from_slice(&hier.to_be_bytes());
    ticket.extend_from_slice(&tpm2b_of(&tkd));
    Ok((priv_, pub_, cdata, chash, ticket))
}

pub fn load_under(t: &dyn Tpm, parent: u32, session: u32, priv_: &[u8], pub_: &[u8]) -> Result<u32, u32> {
    let mut c = Cmd::new(ST_SESSIONS, CC_LOAD);
    c.u32(parent);
    c.u32(9 + 4).u32(session).u16(0).raw(&[1]).u16(0);
    c.tpm2b(priv_).tpm2b(pub_);
    let raw = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&raw).ok_or(1u32)?;
    if !r.ok() {
        return Err(r.code);
    }
    r.u32().ok_or(1u32)
}

/// TPM2_CertifyCreation. NOTE: the second handle takes NO authorization — supplying two sessions
/// returns 0x0a8b, which reads as a session-2 handle error and sends you looking in the wrong place.
pub fn certify_creation(t: &dyn Tpm, sign: u32, object: u32, qualifying: &[u8], creation_hash: &[u8],
                        ticket: &[u8]) -> Result<(Vec<u8>, Vec<u8>), u32> {
    let mut c = Cmd::new(ST_SESSIONS, CC_CERTIFY_CREATION);
    c.u32(sign).u32(object).pw_auth();
    c.tpm2b(qualifying).tpm2b(creation_hash);
    c.u16(ALG_RSASSA).u16(ALG_SHA256);
    c.raw(ticket);
    let raw = t.transmit(&c.finish())?;
    let mut r = Rsp::parse(&raw).ok_or(1u32)?;
    if !r.ok() {
        return Err(r.code);
    }
    r.u32();
    let info = r.tpm2b().ok_or(1u32)?.to_vec();
    r.u16();
    r.u16();
    let sig = r.tpm2b().ok_or(1u32)?.to_vec();
    Ok((info, sig))
}

fn tpm2b_of(b: &[u8]) -> Vec<u8> {
    let mut v = (b.len() as u16).to_be_bytes().to_vec();
    v.extend_from_slice(b);
    v
}

#[cfg(test)]
mod chain_range_tests {
    use super::*;

    #[test]
    fn a_chip_reply_whose_size_field_is_below_its_header_is_refused_not_a_panic() {
        for size in [0u32, 1, 9] {
            let mut b = vec![0x80, 0x01];
            b.extend_from_slice(&size.to_be_bytes());
            b.extend_from_slice(&[0, 0, 0, 0, 0, 0]);
            assert!(Rsp::parse(&b).is_none(), "size {size}");
        }
        let mut b = vec![0x80, 0x01];
        b.extend_from_slice(&64u32.to_be_bytes());
        b.extend_from_slice(&[0, 0, 0, 0]);
        assert!(Rsp::parse(&b).is_none(), "a size past the reply is refused too");
        let mut b = vec![0x80, 0x01];
        b.extend_from_slice(&10u32.to_be_bytes());
        b.extend_from_slice(&[0, 0, 0, 0]);
        assert!(Rsp::parse(&b).map(|r| r.ok()).unwrap_or(false), "an empty success still parses");
    }

    /// A chip that answers TPM_CAP_HANDLES with `handles` (or refuses it), and nothing else.
    struct Lists(Option<Vec<u32>>);
    impl Tpm for Lists {
        fn transmit(&self, cmd: &[u8]) -> Result<Vec<u8>, u32> {
            assert_eq!(u32::from_be_bytes([cmd[6], cmd[7], cmd[8], cmd[9]]), CC_GET_CAPABILITY);
            let mut body = Vec::new();
            let code: u32 = match &self.0 {
                Some(hs) => {
                    body.push(0u8);                                   // moreData: one byte
                    body.extend_from_slice(&1u32.to_be_bytes());      // TPM_CAP_HANDLES
                    body.extend_from_slice(&(hs.len() as u32).to_be_bytes());
                    for h in hs {
                        body.extend_from_slice(&h.to_be_bytes());
                    }
                    0
                }
                None => 0x0000_0143,                                  // a failure code: no listing
            };
            let mut r = 0x8001u16.to_be_bytes().to_vec();
            r.extend_from_slice(&((10 + body.len()) as u32).to_be_bytes());
            r.extend_from_slice(&code.to_be_bytes());
            r.extend_from_slice(&body);
            Ok(r)
        }
    }

    #[test]
    fn an_intermediate_past_the_first_four_indices_is_read() {
        let v = ek_chain_indices(&Lists(Some(vec![0x01C0_0100, 0x01C0_0105, 0x01C0_01FF, 0x01C0_0200, 0x0150_0000])));
        assert_eq!(v, vec![0x01C0_0100, 0x01C0_0101, 0x01C0_0102, 0x01C0_0103, 0x01C0_0105, 0x01C0_01FF]);
    }

    /// A chip holding DER blobs at given NV indices; it lists no chain range and records every index it was asked for.
    struct NvChip(Vec<(u32, Vec<u8>)>, std::cell::RefCell<Vec<u32>>);
    impl Tpm for NvChip {
        fn transmit(&self, cmd: &[u8]) -> Result<Vec<u8>, u32> {
            let be = |o: usize| u32::from_be_bytes([cmd[o], cmd[o + 1], cmd[o + 2], cmd[o + 3]]);
            let reply = |tag: u16, code: u32, body: Vec<u8>| {
                let mut r = tag.to_be_bytes().to_vec();
                r.extend_from_slice(&((10 + body.len()) as u32).to_be_bytes());
                r.extend_from_slice(&code.to_be_bytes());
                r.extend_from_slice(&body);
                r
            };
            let find = |i: u32| self.0.iter().find(|(h, _)| *h == i).map(|(_, b)| b.clone());
            match be(6) {
                CC_GET_CAPABILITY => {
                    let mut b = vec![0u8];
                    b.extend_from_slice(&1u32.to_be_bytes());
                    b.extend_from_slice(&0u32.to_be_bytes());
                    Ok(reply(0x8001, 0, b))
                }
                CC_NV_READ_PUBLIC => {
                    let i = be(10);
                    self.1.borrow_mut().push(i);
                    let Some(data) = find(i) else { return Ok(reply(0x8001, 0x018B, vec![])) };
                    let mut area = i.to_be_bytes().to_vec();              // nvIndex
                    area.extend_from_slice(&0x000Bu16.to_be_bytes());     // nameAlg
                    area.extend_from_slice(&0u32.to_be_bytes());          // attributes
                    area.extend_from_slice(&0u16.to_be_bytes());          // empty authPolicy
                    area.extend_from_slice(&(data.len() as u16).to_be_bytes());
                    let mut b = (area.len() as u16).to_be_bytes().to_vec();
                    b.extend_from_slice(&area);
                    Ok(reply(0x8001, 0, b))
                }
                CC_NV_READ => {
                    let i = be(14);
                    self.1.borrow_mut().push(i);
                    let n = cmd.len();
                    let want = u16::from_be_bytes([cmd[n - 4], cmd[n - 3]]) as usize;
                    let off = u16::from_be_bytes([cmd[n - 2], cmd[n - 1]]) as usize;
                    let data = find(i).ok_or(0x018Bu32)?;
                    let chunk = &data[off..off + want];
                    let mut b = ((2 + chunk.len()) as u32).to_be_bytes().to_vec();   // parameterSize
                    b.extend_from_slice(&(chunk.len() as u16).to_be_bytes());
                    b.extend_from_slice(chunk);
                    Ok(reply(0x8002, 0, b))
                }
                _ => Err(0x0143),
            }
        }
    }

    // Measurement (2026-12-18): the H-1 certificate is read for the relay's count and NEVER joins the enrolment chain.
    #[test]
    fn the_high_range_certificate_is_measured_but_never_enrolled() {
        // long-form lengths, as every real certificate has (split_der_certs reads only those)
        let l1 = vec![0x30, 0x81, 0x03, 0x02, 0x01, 0x01];
        let h1 = vec![0x30, 0x81, 0x03, 0x02, 0x01, 0x12];
        let chip = NvChip(vec![(NV_EK_CERT_RSA, l1.clone()), (NV_EK_CERT_RSA_H1, h1.clone())], Default::default());
        let chain = ek_chain(&chip);
        assert_eq!(chain, vec![l1.clone()]);
        assert!(!chip.1.borrow().contains(&NV_EK_CERT_RSA_H1), "the enrolment chain read touched the H-1 index");
        assert_eq!(ek_h1_cert(&chip), Some(h1));
        let none = NvChip(vec![(NV_EK_CERT_RSA, l1)], Default::default());
        assert_eq!(ek_h1_cert(&none), None);
    }

    #[test]
    fn a_chip_that_will_not_list_still_has_the_fixed_four_read() {
        assert_eq!(ek_chain_indices(&Lists(None)), NV_EK_CHAIN.to_vec());
        assert_eq!(ek_chain_indices(&Lists(Some(vec![]))), NV_EK_CHAIN.to_vec());
    }
}

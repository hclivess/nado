// THE 2022 CLAIM PAGE SIGNS IN THE BROWSER AND SENDS NO KEY (issue #215; static/reimburse.html, static/reimburse.mjs).
// Operator 2026-11-29: the 2022 key is pasted into the page and signs there; the 2022 software is defunct. Pinned:
//   1. the page derives the 2022 public key and address, and signs the claim, exactly as the 2022 code did — byte for byte
//      on the vectors the 2022 code made (tests/fixtures/nado2022_vectors.json), from a bare key or a whole keys.dat;
//   2. what it sends is the public key, the two addresses and the signature — no private key in the claim;
//   3. every script on the page is this site's own, loaded by src= (no inline script; the stamper versions src=) (a pasted key is only as safe as every script beside it), the key field
//      carries no name, no autocomplete and no spellcheck, and is emptied once the claim is signed;
//   4. a refusal is shown in the reader's language: each of the server's codes has its own translated line.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const P = await import(join(ROOT, "static", "reimburse.mjs"));
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const V = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "nado2022_vectors.json"), "utf8")).vectors;
const NEW = "3cc4c44a94a900f79716dc6d3822a81603b1ce7862ce03572f";
let same = 0;
for (const v of V) {
  const d = await P.derive(v.private_key), c = await P.signClaim(v.private_key, NEW, v.at);
  if (d.publicKey === v.public_key && d.address === v.address && P.claimMessage(v.address, NEW, v.at) === v.message && c.signature === v.signature && c.at === v.at) same++;
}
ok(same === V.length, `1. the page derives and signs as the 2022 code did, byte for byte (${same} of ${V.length} vectors)`);
const kd = JSON.stringify({ private_key: V[0].private_key, public_key: V[0].public_key, address: V[0].address });
ok(P.readKey(V[0].private_key) === V[0].private_key && P.readKey(kd) === V[0].private_key && P.readKey("not a key") === null && P.readKey(V[0].private_key.slice(2)) === null,
   "…from a bare key or the whole keys.dat the 2022 wallet saved; anything else is refused");
const t0 = Math.floor(Date.now() / 1000), claim = await P.signClaim(V[0].private_key, NEW), sent = JSON.stringify(claim);
ok(Object.keys(claim).sort().join() === "at,new,old,public_key,signature" && !sent.includes(V[0].private_key) && Math.abs(claim.at - t0) <= 2,
   "2. the claim sent is the public key, the two addresses, when it was signed (now) and the signature — the private key is not in it");

const page = readFileSync(join(ROOT, "static", "reimburse.html"), "utf8"), code = readFileSync(join(ROOT, "static", "reimburse-page.mjs"), "utf8");
const srcs = [...page.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]), imports = [...code.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
const mjs = readFileSync(join(ROOT, "static", "reimburse.mjs"), "utf8"), mjsImports = [...mjs.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
ok(srcs.every((s) => s.startsWith("/static/")) && imports.every((s) => s === "./reimburse.mjs") && mjsImports.every((s) => s.startsWith("./vendor/")) && !/<script[^>]*>[^<]*\S[^<]*<\/script>/.test(page) && !/https?:\/\/[^"]*\.js/.test(page + code),
   `3. every script on the page is this site's own (${[...srcs, ...imports, ...mjsImports].join(", ")})`);
const keyTag = (page.match(/<textarea id="key"[^>]*>/) || [""])[0];
ok(!/\bname=/.test(keyTag) && /autocomplete="off"/.test(keyTag) && /spellcheck="false"/.test(keyTag), "…the key field has no name, no autocomplete, no spellcheck");
ok(/const claim = await signClaim\(priv, \$\("new"\)\.value\.trim\(\)\);[^\n]*\n\s*\$\("key"\)\.value = ""; priv = null;/.test(code), "…and is emptied as soon as the claim is signed, before anything is sent");
const codes = ["notIn", "badNew", "key", "sig", "form", "stale"], srv = readFileSync(join(ROOT, "reimburse.py"), "utf8");
ok(codes.every((c) => srv.includes(`("${c}", `)) && codes.every((c) => new RegExp(`\\b${c}: t\\("reimb\\.`).test(code)),
   `4. each refusal code the server sends (${codes.join(", ")}) is shown as its own translated line`);
// 5. a key pasted while the page was still loading is read when the page script starts (a Polish browser, 2026-11-29: the
// module runs after the 10 MB i18n.js, and a key pasted before it fired no listener)
ok(/if \(\$\("key"\)\.value\.trim\(\)\) onKey\(\)/.test(code), "5. a key pasted before the page script ran is read as soon as it runs");
// 6. the public list (operator: how many claimed, their address was + is, and their max claimable): built from the server's
// list as text nodes only — no innerHTML anywhere on the page — the count in the language's plural forms
ok(/async function loadList\(\)/.test(code) && /fetch\("\/reimburse\/claims"\)/.test(code) && !/innerHTML/.test(code)
   && /t\("reimb\.count", "\{n\} \{n\|one:person has\|other:people have\}/.test(code) && /c\.old\)/.test(code) && /c\.new\)/.test(code) && /c\.max_claimable/.test(code),
   "6. the page lists every claim — the count in plural forms, 2022 address, NADO address, max claimable — as text, never HTML");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

/*
 * A coin's image uploads from the DEX launch form (#106). Before, the form took only a pasted ipfs:// link: a person
 * with an image file had no way to get one from the DEX. Now the form has the SDK drop zone; the file goes to THIS
 * host's /upload (nginx on dex.nadochain.com routes /upload and /ipfs/ to the same sandboxed media service as the NFT
 * host — doc/launchpad.md §8) and the returned ipfs:// link fills the image field, so the preview and the issue step
 * use it with nothing to type.
 * Pinned:
 *   - the form carries an image file input, wired through enhanceFile (never the bare OS button);
 *   - the upload POSTs to the page's own origin /upload, refuses a file over the service's 5 MB before sending, and
 *     puts "ipfs://<cid>" into lpUri, then redraws the preview; Remove clears a link it filled;
 *   - the create button waits while an upload runs;
 *   - every string the drop zone shows exists in all 17 languages.
 * Run: node tests/test_a_coin_image_uploads_from_the_dex_launch_form.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => readFileSync(join(ROOT, p), "utf8");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const html = rd("static/dex.html"), js = rd("static/dex.js");
ok(/<input type="file" id="lpFile"[^>]*accept="image\/png,image\/jpeg,image\/gif,image\/webp,image\/avif"/.test(html), "the launch form has an image file input, images only");
ok(/enhanceFile\(\$\("lpFile"\), \{[\s\S]{0,300}onFile: \(file, z\) => lpUpload\(file, z\)/.test(js) && /uiConfirm, uiPrompt, enhanceFile,/.test(js), "the input is the SDK drop zone, wired to the upload");
ok(/x\.open\("POST", base\(\) \+ "\/upload"\)/.test(js), "the file goes to this host's own /upload");
ok(/const LP_MAX_UPLOAD = 5 \* 1024 \* 1024;/.test(js) && /if \(file\.size > LP_MAX_UPLOAD\)/.test(js), "a file over 5 MB is refused before it is sent");
ok(/\$\("lpUri"\)\.value = "ipfs:\/\/" \+ j\.cid;\n[^\n]*\n\s*renderLpPreview\(\);/.test(js), "the returned cid fills the image field as ipfs://<cid> and the preview redraws");
ok(/onRemove: \(\) => \{ if \(\$\("lpUri"\)\.value\.startsWith\("ipfs:\/\/"\)\) \{ \$\("lpUri"\)\.value = ""; renderLpPreview\(\); \} \}/.test(js), "Remove clears the link the upload filled");
ok(/const go = \$\("lpCreate"\); if \(go\) go\.disabled = true;[\s\S]{0,700}finally \{ if \(go\) go\.disabled = false; \}/.test(js), "the create button waits while an upload runs");

const T = JSON.parse(rd("static/i18n_games/dex.json"));
const keys = ["dex.lpFileHint", "dex.lpTooBig", "dex.lpUploading", "dex.lpUploaded", "dex.lpUploadFail", "dex.netErr"];
const miss = Object.entries(T).flatMap(([l, t]) => keys.filter((k) => !t[k]).map((k) => l + ":" + k));
ok(Object.keys(T).length === 17 && !miss.length, `every drop-zone string exists in all 17 languages ${miss.slice(0, 6)}`);
const ph = Object.entries(T).flatMap(([l, t]) => [["dex.lpUploading", "{n}"], ["dex.lpUploaded", "{c}"], ["dex.lpUploadFail", "{e}"]].filter(([k, p]) => !t[k].includes(p)).map(([k]) => l + ":" + k));
ok(!ph.length, `no language dropped a placeholder ${ph}`);

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);

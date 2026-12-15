// The wallet's guide draws a model's answer as TEXT (#240, static/interface.js gdMd): whatever the model writes, only three
// things become markup — a link to NADO's own domain or repository, **bold**, and a line break. Pinned with the page's own
// gdMd, GD_LINK and escapeHtml:
//   - a <script>, an <img onerror>, or any tag in the answer is shown as text, never run;
//   - a markdown link to nadochain.com, a subdomain, or github.com/hclivess/nado opens in a new tab; a link anywhere else,
//     a look-alike host (nadochain.com.evil…), javascript: or http: is plain text;
//   - a quote in a URL cannot leave the href attribute;
//   - the question the person typed is drawn through escapeHtml too, and the Ask button exists in all 17 languages.
// Run: node tests/test_the_wallet_guide_draws_an_answer_as_text_and_only_nados_links.mjs
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
const HERE = dirname(fileURLToPath(import.meta.url));
const js = readFileSync(join(HERE, "..", "static", "interface.js"), "utf8");
const cut = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); if (i < 0 || j < 0) throw new Error("slice " + a); return js.slice(i, j); };
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "  ok   " : "  FAIL ") + m); };

const G = new Function(cut("function escapeHtml(s)", "\n}\n") + "\n}\n" + cut("const GD_LINK = ", "\nconst GD_GO") + "\n"
  + cut("function gdMd(text)", "\nfunction gdGo(") + "\nreturn { gdMd, escapeHtml };")();
const md = G.gdMd;

const evil = md('Hi <script>alert(1)</script> <img src=x onerror=alert(2)> <a href="javascript:alert(3)">x</a>');
ok(!/<script|<img|<a /i.test(evil) && evil.includes("&lt;script&gt;"), "tags in an answer are shown as text, never run");
const own = md("See [collecting](https://nadochain.com/collect), [the DEX](https://dex.nadochain.com/) and [the doc](https://github.com/hclivess/nado/blob/main/doc/renewal.md).");
ok((own.match(/<a href="https:\/\/[^"]+" target="_blank" rel="noopener">/g) || []).length === 3, "links to NADO's own domain, a subdomain and the repository open in a new tab");
for (const [u, what] of [["https://evil.example/", "another site"], ["https://nadochain.com.evil.example/", "a look-alike host"],
                         ["http://nadochain.com/", "plain http"], ["javascript:alert(1)", "javascript:"], ["https://github.com/someone/nado", "another repository"]]) {
  ok(!/<a /.test(md(`[click](${u})`)), `a link to ${what} is plain text`);
}
const q = md('[x](https://nadochain.com/"onmouseover="alert(1))');
ok(q.includes('href="https://nadochain.com/&quot;onmouseover=&quot;alert(1"') && !/<a [^>]*" onmouseover=/i.test(q),
   "a quote in a URL is escaped and stays inside the href attribute");
ok(md("**locked** bootloader\nnext") === "<b>locked</b> bootloader<br>next", "bold and line breaks are the only other markup");

// the person's own question is escaped where it is drawn
const chat = cut("function guideChat()", "\nasync function guideAsk(");
ok(/t\.role === "user" \? `<div class="gq">\$\{escapeHtml\(t\.text\)\}<\/div>`/.test(chat), "the question the person typed is drawn through escapeHtml");
ok(/data-go="\$\{escapeHtml\(p\)\}"/.test(chat) && /filter\(\(p\) => GD_GO\[p\]\)/.test(cut("async function guideAsk(", "\nfunction guideHide")),
   "a place button is drawn only for a place the wallet knows");
const send = cut("async function guideAsk(", "\nfunction guideHide");
ok(/question: q, lang, address: \(state\.wallet && state\.wallet\.address\) \|\| "", history/.test(send) && !/priv|seed|mnemonic|secret/i.test(send),
   "the request carries the question, the language, the public address and the history — nothing secret");

const T = JSON.parse(readFileSync(join(HERE, "..", "static", "i18n", "gd.json"), "utf8"));
const keys = ["gd.ask", "gd.askHi", "gd.thinking", "gd.askPh", "gd.send", "gd.note", "gd.busyHour", "gd.busyDay", "gd.full", "gd.busy", "gd.failed"];
ok(Object.keys(T).length === 17 && Object.values(T).every((t) => keys.every((k) => t[k] && t[k] !== "")) && Object.values(T).every((t) => t["gd.failed"].includes("{forum}")),
   "every word of the chat is in all 17 languages, the forum placeholder kept");
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

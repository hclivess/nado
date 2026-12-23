// A Trezor Model One or Model T has no secure element. Asked to prove itself it answers "Unknown message", and that was
// all its owner was told (sign-up report, 2026-12-23). The wallet reads the model when the device connects and says it.
import "./protocol_hook.mjs";
import { readFileSync } from "node:fs";
let fails = 0;
const check = (name, ok) => { console.log((ok ? "PASS " : "FAIL ") + name); if (!ok) fails++; };

const hw = await import("../static/hwattest.js");
const enc = (t) => new TextEncoder().encode(t);

// a device that speaks the wire format: it answers Initialize with Features and AuthenticateDevice as legacy firmware does
function trezor(model) {
  const asked = []; let out = null, closed = false;
  const reply = (type, body) => {
    const p = new Uint8Array(64); p.set([0x3f, 0x23, 0x23, type >> 8, type & 255, 0, 0, 0, body.length]); p.set(body, 9); return p;
  };
  return { asked, get closed() { return closed; }, productName: "TREZOR", configuration: {},
    async open() {}, async claimInterface() {}, async close() { closed = true; },
    async transferOut(_ep, p) {
      const type = (p[3] << 8) | p[4]; asked.push(type);
      const text = type === 0 ? enc(model) : enc("Unknown message");
      // Features.model = field 21, wire type 2 -> key 170 (0xaa 0x01); Failure.message = field 2 -> key 0x12
      out = type === 0 ? reply(17, Uint8Array.of(0x10, 2, 0xaa, 0x01, text.length, ...text)) : reply(3, Uint8Array.of(0x12, text.length, ...text));
    },
    async transferIn() { return { data: new DataView(out.buffer) }; } };
}
async function connect(dev) {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { usb: { requestDevice: async () => dev } } });
  try { return { handle: await hw.connect("trezor") }; } catch (e) { return { err: e }; }
}
for (const model of ["1", "T"]) {
  const dev = trezor(model), r = await connect(dev);
  check(`model ${model}: connecting names the missing chip`, r.err && r.err.code === "noChip");
  check(`model ${model}: it is never asked to vouch, and is let go`, !dev.asked.includes(97) && dev.closed);
}
for (const model of ["Safe 3", "Safe 5", "Safe 7", "a later one"]) {
  const dev = trezor(model), r = await connect(dev);
  check(`${model}: connects`, r.handle && r.handle.kind === "trezor" && !dev.closed);
}
const ui = readFileSync(new URL("../static/interface.js", import.meta.url), "utf8");
check("the wallet says it in its own words", /e\.code === "noChip" \? i18\("hw\.noChip"/.test(ui));
console.log(fails ? `${fails} FAILED` : "ALL PASS"); process.exit(fails ? 1 : 0);

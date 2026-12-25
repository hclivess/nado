// Driven by tests/test_exec_beacon_reaches_the_game_client.py: feeds the REAL /exec/beacon reply (argv[2]) through the
// shipped client code — NadoDapp.prototype.beacons / bc — and prints one JSON
// line of what they did. Not run on its own (its name is not tests/test_*).
const _el = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : _el, apply: () => _el });
for (const k of ["document", "window", "localStorage", "sessionStorage", "history"]) if (!(k in globalThis)) globalThis[k] = _el;
globalThis.location = { origin: "https://example.test/" };
const reply = JSON.parse(process.argv[2]);
const urls = [];
globalThis.fetch = async (url) => { urls.push(String(url)); return { json: async () => reply }; };

// static/ modules import the relay's /protocol.js (protocol.CLIENT_EXPORTS); tests/protocol_hook.mjs serves it
// rendered from protocol.py, and the static/ modules are loaded AFTER it (dynamic import) so they resolve through it.
import "./protocol_hook.mjs";
const { NadoDapp, chainResultAlg } = await import("../static/nadodapp.js");

const fake = { ns: "default", _bc: {} };
await NadoDapp.prototype.beacons.call(fake, [5, 6, 0, 5, 7]);
const firstUrls = urls.slice();
await NadoDapp.prototype.beacons.call(fake, [5]);              // cached: no second request
const bc5 = NadoDapp.prototype.bc.call(fake, 5);

console.log(JSON.stringify({
  urls: firstUrls, afterCache: urls.length, bc5, bc6: fake._bc[6] ?? null, bc7: fake._bc[7] ?? null,
  roll: chainResultAlg(bc5, "0", 10, 37),
}));
process.exit(0);                                                 // the SDK's own timers would keep node alive

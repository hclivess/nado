// sealed-best.js — the computer's run, worked out off the page's thread: up to two seconds of search on this server for
// Crossweave, several on a phone, during which a page would not answer a tap. One entry per game, written out so the
// node can stamp each file's version into it.
const RULES = {
  flipside: () => import("./flipsiderules.js"), wheelwright: () => import("./wheelwrightrules.js"),
  reelwork: () => import("./reelworkrules.js"), twentyfold: () => import("./twentyfoldrules.js"),
  crossweave: () => import("./crossweaverules.js"), eightbox: () => import("./eightboxrules.js"),
  sixfold: () => import("./sixfoldrules.js"), trailpaws: () => import("./trailpawsrules.js"),
};
self.onmessage = async ({ data: { game, g } }) => {
  try { self.postMessage(Object.assign({ g }, (await RULES[game]()).best(g))); }
  catch (e) { self.postMessage({ g, error: String(e) }); }
};

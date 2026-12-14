// The claim page's dApp chrome: the same kit every app loads (theme, the styled language picker, the API · MCP pill).
// A module file, not an inline import, so nadodapp.js is fetched under the one stamped URL every other page uses
// (tests/test_static_versions.py: an inline import loaded it a second time, unstamped).
import { polishPage } from "./nadodapp.js";
polishPage();

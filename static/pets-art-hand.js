// pets-art-hand.js — merges every batch of drawings (static/pets-art/*.js) into one map: name-slug -> drawing.
//
// A batch exports `ART_<THEME> = { slug: (coat) => "<svg inner markup>" }`; the slug is the animal's name in lower case
// with everything but [a-z0-9] stripped (pets.js petSlug), or its body kind. A drawing is a pure function of its coat
// ({body, shade, line}), uses the 120×120 box of which the page shows 4..116, and marks its moving parts with the
// classes pets.html animates: breathe, head-tilt, tail-wag, blink — never on an element that has its own `transform`.
// Look at a batch with `node tools/pets_sheet.mjs <outdir> <batch>`; the contract is
// tests/test_every_pet_has_its_own_drawing_inside_its_frame.mjs.
import { ART_FARM } from "./pets-art/farm.js";
import { ART_WOODLAND } from "./pets-art/woodland.js";
import { ART_SAVANNA } from "./pets-art/savanna.js";
import { ART_SEA } from "./pets-art/sea.js";
import { ART_BIRDS } from "./pets-art/birds.js";
import { ART_MYTHICAL } from "./pets-art/mythical.js";
import { ART_REPTILES } from "./pets-art/reptiles.js";
import { ART_BUGS } from "./pets-art/bugs.js";
import { ART_DINOS } from "./pets-art/dinos.js";
import { ART_PRIMATES } from "./pets-art/primates.js";
import { ART_WILDCATS } from "./pets-art/wildcats.js";
import { ART_HOOFED } from "./pets-art/hoofed.js";
import { ART_REEF } from "./pets-art/reef.js";
import { ART_EXOTICBIRDS } from "./pets-art/exoticbirds.js";
import { ART_RODENTS } from "./pets-art/rodents.js";
import { ART_POLAR } from "./pets-art/polar.js";
import { ART_ODDBALLS } from "./pets-art/oddballs.js";
import { ART_DOGBREEDS } from "./pets-art/dogbreeds.js";
import { ART_CATBREEDS } from "./pets-art/catbreeds.js";
import { ART_UNDEAD } from "./pets-art/undead.js";
import { ART_ELEMENTALS } from "./pets-art/elementals.js";
import { ART_CRYPTIDS } from "./pets-art/cryptids.js";
import { ART_ROBOTS } from "./pets-art/robots.js";
import { ART_FANTASYBEASTS } from "./pets-art/fantasybeasts.js";
import { ART_SEAMONSTERS } from "./pets-art/seamonsters.js";
import { ART_SONGBIRDS } from "./pets-art/songbirds.js";
import { ART_FRESHWATERFISH } from "./pets-art/freshwaterfish.js";
import { ART_DEEPSEA } from "./pets-art/deepsea.js";
import { ART_MINIBEASTS } from "./pets-art/minibeasts.js";
import { ART_CRUSTACEANS } from "./pets-art/crustaceans.js";
import { ART_CELESTIAL } from "./pets-art/celestial.js";
import { ART_DINOS2 } from "./pets-art/dinos2.js";
import { ART_PREHISTORICMAMMALS } from "./pets-art/prehistoricmammals.js";
import { ART_WATERFOWL } from "./pets-art/waterfowl.js";
import { ART_RAPTORS } from "./pets-art/raptors.js";
import { ART_REPTILES2 } from "./pets-art/reptiles2.js";
import { ART_DRAGONS } from "./pets-art/dragons.js";
import { ART_YOKAI } from "./pets-art/yokai.js";
import { ART_GEMSTONE } from "./pets-art/gemstone.js";
import { ART_PLANTS } from "./pets-art/plants.js";
import { ART_CANDY } from "./pets-art/candy.js";
import { ART_MARINEMAMMALS } from "./pets-art/marinemammals.js";
import { ART_PARROTS2 } from "./pets-art/parrots2.js";
import { ART_FROGS2 } from "./pets-art/frogs2.js";
import { ART_SHARKSRAYS } from "./pets-art/sharksrays.js";
import { ART_PRIMATES2 } from "./pets-art/primates2.js";
import { ART_HOOFED2 } from "./pets-art/hoofed2.js";
import { ART_SNAKES2 } from "./pets-art/snakes2.js";
import { ART_KAIJU } from "./pets-art/kaiju.js";
import { ART_ALIENS } from "./pets-art/aliens.js";

export const HAND_ART = {
  ...ART_FARM,
  ...ART_WOODLAND,
  ...ART_SAVANNA,
  ...ART_SEA,
  ...ART_BIRDS,
  ...ART_MYTHICAL,
  ...ART_REPTILES,
  ...ART_BUGS,
  ...ART_DINOS,
  ...ART_PRIMATES,
  ...ART_WILDCATS,
  ...ART_HOOFED,
  ...ART_REEF,
  ...ART_EXOTICBIRDS,
  ...ART_RODENTS,
  ...ART_POLAR,
  ...ART_ODDBALLS,
  ...ART_DOGBREEDS,
  ...ART_CATBREEDS,
  ...ART_UNDEAD,
  ...ART_ELEMENTALS,
  ...ART_CRYPTIDS,
  ...ART_ROBOTS,
  ...ART_FANTASYBEASTS,
  ...ART_SEAMONSTERS,
  ...ART_SONGBIRDS,
  ...ART_FRESHWATERFISH,
  ...ART_DEEPSEA,
  ...ART_MINIBEASTS,
  ...ART_CRUSTACEANS,
  ...ART_CELESTIAL,
  ...ART_DINOS2,
  ...ART_PREHISTORICMAMMALS,
  ...ART_WATERFOWL,
  ...ART_RAPTORS,
  ...ART_REPTILES2,
  ...ART_DRAGONS,
  ...ART_YOKAI,
  ...ART_GEMSTONE,
  ...ART_PLANTS,
  ...ART_CANDY,
  ...ART_MARINEMAMMALS,
  ...ART_PARROTS2,
  ...ART_FROGS2,
  ...ART_SHARKSRAYS,
  ...ART_PRIMATES2,
  ...ART_HOOFED2,
  ...ART_SNAKES2,
  ...ART_KAIJU,
  ...ART_ALIENS,
};

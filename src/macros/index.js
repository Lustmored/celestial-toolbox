// Lista makr. Kolejność = kolejność w panelu (grupowane po `group`).
// Nowe makro: plik w src/macros/, eksport obiektu, dopisanie tutaj.
import { cbClaimAll, goldenCookies, dotKnight, fragmentation, singularityPets } from "./checkback.js";
import { moonstone } from "./grids.js";
import { hexVexes, dreamRealm } from "./hex.js";
import { casinoKiller, punchcardLevelUp, hiveUnpause, spaceLoop, eclipseRun, darkGrassPicker, funifyLoop, grassJumpLoop, ckLayoutPicker } from "./darkness.js";
import { coreFragmentFarm } from "./corefrags.js";
import { spaceDust } from "./space.js";
import { petShop, fragmentShop } from "./shops.js";
import { rocketPassengers } from "./rocket.js";
import { bhSkillButtons, labAutoEnter } from "./tweaks.js";
import { shipHunter } from "./ship.js";
import { starExplore } from "./exploration.js";
import { pollenLoop, nectarLoop, flowerPicker, hiveResearch, twigCollector, flowerGilding, nestFarm } from "./hive.js";
import { numbnessLoop } from "./numbness.js";
import { coinFlipper, cardsHelper, zarBlackjack } from "./zar.js";
import { rocketFuelXp } from "./rocketfuel.js";
import { bhSkills, skipBulletHell } from "./bhskills.js";
import { coreFragmentSpend } from "./corefragspend.js";
import { lightRiftDeposit } from "./lightrift.js";
import { radiationCollector, aniciffoBuyables, ad1RadiationBuyables } from "./ad1.js";
import { tavAltSplit } from "./tav.js";
import { instantResources, ritualAutoEnter, spaceZoneFarm } from "./instant.js";
import { stableSoftcaps, claimAchievements, hideCardParticles, hideSlotParticles, ritualTwoShards, fixM26, perfTweak, perfBar, arenaFollowScroll, bgNoFlash, hideRadiationText, fixEclipseAscend, fixWellPour } from "./tweaks.js";

export default [
  cbClaimAll, goldenCookies, dotKnight, fragmentation, singularityPets, petShop, fragmentShop,
  moonstone,
  hexVexes, dreamRealm,
  casinoKiller, punchcardLevelUp, hiveUnpause, spaceLoop, eclipseRun, darkGrassPicker, funifyLoop, grassJumpLoop, ckLayoutPicker, radiationCollector, aniciffoBuyables, ad1RadiationBuyables, coreFragmentFarm,
  spaceDust, starExplore, shipHunter, spaceZoneFarm, instantResources,
  rocketPassengers, ritualAutoEnter,
  flowerPicker, pollenLoop, nectarLoop, hiveResearch, twigCollector, flowerGilding, nestFarm, rocketFuelXp,
  numbnessLoop, tavAltSplit,
  coinFlipper, cardsHelper, zarBlackjack, stableSoftcaps, claimAchievements, hideCardParticles, hideSlotParticles, arenaFollowScroll, bgNoFlash, hideRadiationText, ritualTwoShards, fixM26, fixEclipseAscend, fixWellPour,
  bhSkillButtons, labAutoEnter, bhSkills, skipBulletHell, coreFragmentSpend, lightRiftDeposit, perfTweak, perfBar,
];

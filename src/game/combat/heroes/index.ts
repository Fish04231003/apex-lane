import { HeroId } from '../../types/HeroTypes';
import { HeroSkillUpdater } from '../CombatContext';
import { updateBlaze } from './blaze';
import { updateDawnlight } from './dawnlight';
import { updateFrostfang } from './frostfang';
import { updateHawkeye } from './hawkeye';
import { updateIronwall } from './ironwall';
import { updatePulse } from './pulse';
import { updateShadowblade } from './shadowblade';
import { updateStarwhisper } from './starwhisper';
import { updateTitan } from './titan';
import { updateVolt } from './volt';

/**
 * 英雄技能插件註冊表：未來擴充第 11、20、30 名新英雄時，只需在同目錄新增檔案並加一行進來！
 */
export const HERO_SKILL_UPDATERS: Record<HeroId, HeroSkillUpdater> = {
  hawkeye: updateHawkeye,
  blaze: updateBlaze,
  ironwall: updateIronwall,
  titan: updateTitan,
  starwhisper: updateStarwhisper,
  volt: updateVolt,
  shadowblade: updateShadowblade,
  frostfang: updateFrostfang,
  dawnlight: updateDawnlight,
  pulse: updatePulse,
};

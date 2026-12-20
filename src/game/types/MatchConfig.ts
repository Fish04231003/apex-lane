import { HERO_ORDER, HeroId } from './HeroTypes';
import { Team } from './Team';

export type GameMode = 'push_3lane' | 'team_deathmatch' | 'elimination' | 'payload_escort';

export type LobbySlotKind = 'player' | 'ai' | 'empty';

export interface LobbySlot {
  slotIndex: number;
  team: Team;
  kind: LobbySlotKind;
  heroId: HeroId;
  playerId?: string | null;
  playerName?: string | null;
}

export interface MatchConfig {
  mode: GameMode;
  playerTeam: Team;
  playerHero: HeroId;
  slots: LobbySlot[];
  tdmKillGoal: number;
  tdmTimeLimitSec: number;
  elimRoundGoal: number;
  localPlayerId?: string;
  isOnline?: boolean;
  isHost?: boolean;
}

export function createDefaultMatchConfig(mode: GameMode = 'push_3lane'): MatchConfig {
  const slots: LobbySlot[] = [];

  // 藍隊 5 格（0 號位為玩家，1~4 號位補齊其餘 4 定位原版英雄）
  HERO_ORDER.slice(0, 5).forEach((heroId, idx) => {
    slots.push({
      slotIndex: idx,
      team: 'blue',
      kind: idx === 0 ? 'player' : 'ai',
      heroId,
    });
  });

  // 紅隊 5 格（預設派出 5 位全新擴充英雄迎戰！在大廳仍可任意更換全 10 英雄）
  HERO_ORDER.slice(5, 10).forEach((heroId, idx) => {
    slots.push({
      slotIndex: idx,
      team: 'red',
      kind: 'ai',
      heroId,
    });
  });

  return {
    mode,
    playerTeam: 'blue',
    playerHero: 'hawkeye',
    slots,
    tdmKillGoal: 25,
    tdmTimeLimitSec: 300,
    elimRoundGoal: 3,
  };
}

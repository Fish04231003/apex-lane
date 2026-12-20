import { AudioManager } from '../../engine/AudioManager';
import { VfxManager } from '../../engine/VfxManager';
import { Hero } from '../../entities/Hero';
import { Projectile } from '../../entities/Projectile';
import { NetFeedbackEvent } from '../../net/MultiplayerClient';
import { ArenaDefinition } from '../map/ArenaData';
import { CollisionWorld } from '../physics/CollisionWorld';
import { UnitCommand } from '../types/Command';
import {
  CombatTarget,
  EnergyShieldVolume,
  FloatingTextEvent,
} from '../types/HeroTypes';
import { Team, Vec3 } from '../types/Team';

export interface AimRay {
  origin: Vec3;
  direction: Vec3;
}

export interface HeroStepInput {
  hero: Hero;
  cmd: UnitCommand;
  aimRay: AimRay;
  isLocalPlayer: boolean;
}

export interface DelayedExplosionZone {
  kind: 'starburst';
  ownerId: string;
  team: Team;
  center: Vec3;
  radius: number;
  damage: number;
  timer: number;
}

export interface FrostFieldZone {
  kind: 'frost_field';
  ownerId: string;
  team: Team;
  center: Vec3;
  radius: number;
  remaining: number;
  tickTimer: number;
}

export interface StarfallStormZone {
  kind: 'starfall_storm';
  ownerId: string;
  team: Team;
  center: Vec3;
  radius: number;
  remaining: number;
  waveTimer: number;
}

export interface SanctuaryZone {
  kind: 'sanctuary';
  ownerId: string;
  team: Team;
  center: Vec3;
  radius: number;
  remaining: number;
  tickTimer: number;
}

export interface FirePoolZone {
  kind: 'fire_pool';
  ownerId: string;
  team: Team;
  center: Vec3;
  radius: number;
  remaining: number;
  tickTimer: number;
}

export interface DelayedFrostZone {
  kind: 'delayed_frost';
  ownerId: string;
  team: Team;
  center: Vec3;
  radius: number;
  timer: number;
}

export interface DelayedStarfallZone {
  kind: 'delayed_starfall';
  ownerId: string;
  team: Team;
  center: Vec3;
  radius: number;
  timer: number;
}

export type ActiveZone =
  | DelayedExplosionZone
  | DelayedFrostZone
  | DelayedStarfallZone
  | FrostFieldZone
  | StarfallStormZone
  | SanctuaryZone
  | FirePoolZone;

export interface HitscanOptions {
  damage: number;
  piercing: boolean;
  falloffStart: number;
  maxRange: number;
  beamColor: number;
  beamRadius: number;
  beamDuration: number;
  isCrit: boolean;
  useChainBolt?: boolean;
}

export type ProjectileSpawnConfig = Omit<ConstructorParameters<typeof Projectile>[0], 'id'>;

/**
 * 每個獨立英雄技能模組收到的統一戰鬥上下文（新增英雄只需新增一支檔案並掛進 registry！）
 */
export interface HeroSkillContext {
  readonly dt: number;
  readonly hero: Hero;
  readonly cmd: UnitCommand;
  readonly aimRay: AimRay;
  readonly isLocal: boolean;
  readonly targets: CombatTarget[];
  readonly shields: EnergyShieldVolume[];
  readonly arena: ArenaDefinition;
  readonly world: CollisionWorld;
  readonly vfx: VfxManager;
  readonly audio: AudioManager;
  readonly playerId: string;
  readonly allHeroes: Hero[];

  applyDamage(
    target: CombatTarget,
    damage: number,
    hitPoint: Vec3,
    isCrit: boolean,
    vfxColor: number,
    extraSuffix?: string,
    damageSourcePos?: Vec3
  ): number;

  fireHitscan(ray: AimRay, opts: HitscanOptions): void;

  spawnProjectile(cfg: ProjectileSpawnConfig): void;

  addZone(zone: ActiveZone): void;

  spawnStoneWall(center: Vec3, yaw: number): void;

  findHomingTarget(
    maxRange: number,
    maxAngleDeg: number,
    includeInjuredAllies: boolean
  ): CombatTarget | null;

  computeGroundTargetPoint(maxRange: number): Vec3;

  isMeleeTargetHit(target: CombatTarget, range: number, arcDeg: number): boolean;

  pushFloatingText(event: FloatingTextEvent): void;

  pushNetFeedback(event: NetFeedbackEvent): void;

  triggerLocalHitMarker(duration: number): void;

  /**
   * 播放戰鬥音效：本地玩家全音量播放，其他英雄依 3D 距離空間衰減播放環境戰場音效！
   */
  playSound(playFn: () => void, maxDist?: number): void;
}

export type HeroSkillUpdater = (ctx: HeroSkillContext) => void;

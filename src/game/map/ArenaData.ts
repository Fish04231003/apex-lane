import { GameMode } from '../types/MatchConfig';
import { Team, Vec3 } from '../types/Team';

export type LaneId = 'top' | 'mid' | 'bot';

export type ColliderKind =
  | 'boundary'
  | 'high_ground'
  | 'cover'
  | 'crate'
  | 'jungle_wall'
  | 'tunnel_roof'
  | 'tower'
  | 'core';

export interface BoxCollider {
  id: string;
  min: Vec3;
  max: Vec3;
  kind: ColliderKind;
  team?: Team;
  blocksMovement: boolean;
  blocksCamera: boolean;
}

export interface RampCollider {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  lowY: number;
  highY: number;
  highEnd: 'minZ' | 'maxZ';
}

export interface JumpPadSpec {
  id: string;
  position: Vec3;
  radius: number;
  launchVelocity: Vec3;
}

export interface FountainSpec {
  team: Team;
  position: Vec3;
  radius: number;
}

export interface TowerSpec {
  id: string;
  lane: LaneId;
  tier: 'outer' | 'inner';
  team: Team;
  position: Vec3;
  radius: number;
  height: number;
  attackRange: number;
}

export interface CoreSpec {
  id: string;
  team: Team;
  position: Vec3;
  radius: number;
  height: number;
}

export interface HealthPackSpec {
  id: string;
  position: Vec3;
  radius: number;
}

export interface ArenaDefinition {
  mode: GameMode;
  length: number;
  width: number;
  highGroundY: number;
  boxes: BoxCollider[];
  ramps: RampCollider[];
  jumpPads: JumpPadSpec[];
  healthPacks: HealthPackSpec[];
  fountains: FountainSpec[];
  towers: TowerSpec[];
  cores: CoreSpec[];
  spawnPoints: Record<Team, Vec3>;
  laneWaypoints: Record<LaneId, Vec3[]>;
  payloadTrack?: Vec3[];
  payloadCheckpointRatio?: number;
}

/**
 * 220 × 220 經典三路對角峽谷 MOBA 地圖（清爽版：僅保留外圍高牆與四大野區高牆，移除所有零碎障礙物）
 * - 藍方基地：西南角 (-80, +80)，溫泉 (-95, +95)
 * - 紅方基地：東北角 (+80, -80)，溫泉 (+95, -95)
 * - 上／中／下三路寬敞平坦，共 12 座防禦塔＋雙主堡＋斜向河道
 */
export function createArenaDefinition(): ArenaDefinition {
  const size = 220;
  const half = size / 2; // 110
  const highGroundY = 4.0;

  const boxes: BoxCollider[] = [];
  const ramps: RampCollider[] = [];
  const jumpPads: JumpPadSpec[] = [];

  // 1. 地圖四週外圍高牆
  const wallT = 2.2;
  const wallH = 22.0;
  boxes.push(
    {
      id: 'wall-north',
      min: { x: -half - wallT, y: 0, z: -half - wallT },
      max: { x: half + wallT, y: wallH, z: -half },
      kind: 'boundary',
      team: 'red',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'wall-south',
      min: { x: -half - wallT, y: 0, z: half },
      max: { x: half + wallT, y: wallH, z: half + wallT },
      kind: 'boundary',
      team: 'blue',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'wall-west',
      min: { x: -half - wallT, y: 0, z: -half },
      max: { x: -half, y: wallH, z: half },
      kind: 'boundary',
      team: 'blue',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'wall-east',
      min: { x: half, y: 0, z: -half },
      max: { x: half + wallT, y: wallH, z: half },
      kind: 'boundary',
      team: 'red',
      blocksMovement: true,
      blocksCamera: true,
    }
  );

  const addSymmetricBox = (
    idBase: string,
    cx: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    kind: BoxCollider['kind']
  ) => {
    boxes.push(
      {
        id: `${idBase}-blue`,
        min: { x: cx - sx / 2, y: 0, z: cz - sz / 2 },
        max: { x: cx + sx / 2, y: sy, z: cz + sz / 2 },
        kind,
        blocksMovement: true,
        blocksCamera: true,
      },
      {
        id: `${idBase}-red`,
        min: { x: -cx - sx / 2, y: 0, z: -cz - sz / 2 },
        max: { x: -cx + sx / 2, y: sy, z: -cz + sz / 2 },
        kind,
        blocksMovement: true,
        blocksCamera: true,
      }
    );
  };

  // 2. 僅保留四大野區高牆與基地高牆（切分經典上／中／下三路與野區通道，移除所有雜物與小障礙）
  addSymmetricBox('jungle-top-outer', -64, 16, 10, 12.5, 28, 'jungle_wall');
  addSymmetricBox('jungle-top-inner', -54, -22, 22, 12.5, 10, 'jungle_wall');
  addSymmetricBox('jungle-top-midwall', -38, 10, 10, 11.5, 18, 'jungle_wall');
  addSymmetricBox('jungle-top-corner', -60, -52, 16, 12.5, 14, 'jungle_wall');

  addSymmetricBox('jungle-bot-outer', -16, 64, 28, 12.5, 10, 'jungle_wall');
  addSymmetricBox('jungle-bot-inner', 22, 54, 10, 12.5, 22, 'jungle_wall');
  addSymmetricBox('jungle-bot-midwall', -10, 38, 18, 11.5, 10, 'jungle_wall');
  addSymmetricBox('jungle-bot-corner', 52, 60, 14, 12.5, 16, 'jungle_wall');

  // 基地高牆（分隔主堡與野區，留出寬敞上／中／下三路大門）
  addSymmetricBox('base-wall-north', -66, 54, 14, 10.0, 4.5, 'jungle_wall');
  addSymmetricBox('base-wall-east', -54, 66, 4.5, 10.0, 14, 'jungle_wall');

  // 3. 三路 12 座防禦塔（每路雙方各 1 座外塔 + 1 座內塔）
  const towers: TowerSpec[] = [
    // 上路
    { id: 'tower-blue-top-inner', lane: 'top', tier: 'inner', team: 'blue', position: { x: -88, y: 0, z: 34 }, radius: 2.0, height: 8.0, attackRange: 13.0 },
    { id: 'tower-blue-top-outer', lane: 'top', tier: 'outer', team: 'blue', position: { x: -88, y: 0, z: -24 }, radius: 1.9, height: 7.4, attackRange: 12.5 },
    { id: 'tower-red-top-outer', lane: 'top', tier: 'outer', team: 'red', position: { x: -24, y: 0, z: -88 }, radius: 1.9, height: 7.4, attackRange: 12.5 },
    { id: 'tower-red-top-inner', lane: 'top', tier: 'inner', team: 'red', position: { x: 34, y: 0, z: -88 }, radius: 2.0, height: 8.0, attackRange: 13.0 },

    // 中路
    { id: 'tower-blue-mid-inner', lane: 'mid', tier: 'inner', team: 'blue', position: { x: -50, y: 0, z: 50 }, radius: 2.0, height: 8.0, attackRange: 13.0 },
    { id: 'tower-blue-mid-outer', lane: 'mid', tier: 'outer', team: 'blue', position: { x: -22, y: 0, z: 22 }, radius: 1.9, height: 7.4, attackRange: 12.5 },
    { id: 'tower-red-mid-outer', lane: 'mid', tier: 'outer', team: 'red', position: { x: 22, y: 0, z: -22 }, radius: 1.9, height: 7.4, attackRange: 12.5 },
    { id: 'tower-red-mid-inner', lane: 'mid', tier: 'inner', team: 'red', position: { x: 50, y: 0, z: -50 }, radius: 2.0, height: 8.0, attackRange: 13.0 },

    // 下路
    { id: 'tower-blue-bot-inner', lane: 'bot', tier: 'inner', team: 'blue', position: { x: -34, y: 0, z: 88 }, radius: 2.0, height: 8.0, attackRange: 13.0 },
    { id: 'tower-blue-bot-outer', lane: 'bot', tier: 'outer', team: 'blue', position: { x: 24, y: 0, z: 88 }, radius: 1.9, height: 7.4, attackRange: 12.5 },
    { id: 'tower-red-bot-outer', lane: 'bot', tier: 'outer', team: 'red', position: { x: 88, y: 0, z: 24 }, radius: 1.9, height: 7.4, attackRange: 12.5 },
    { id: 'tower-red-bot-inner', lane: 'bot', tier: 'inner', team: 'red', position: { x: 88, y: 0, z: -34 }, radius: 2.0, height: 8.0, attackRange: 13.0 },
  ];

  for (const tower of towers) {
    boxes.push({
      id: `collider-${tower.id}`,
      min: { x: tower.position.x - tower.radius, y: 0, z: tower.position.z - tower.radius },
      max: { x: tower.position.x + tower.radius, y: tower.height, z: tower.position.z + tower.radius },
      kind: 'tower',
      team: tower.team,
      blocksMovement: true,
      blocksCamera: true,
    });
  }

  // 4. 藍紅雙方主堡與基地溫泉
  const cores: CoreSpec[] = [
    { id: 'core-blue', team: 'blue', position: { x: -80, y: 0, z: 80 }, radius: 3.4, height: 8.8 },
    { id: 'core-red', team: 'red', position: { x: 80, y: 0, z: -80 }, radius: 3.4, height: 8.8 },
  ];

  for (const core of cores) {
    boxes.push({
      id: `collider-${core.id}`,
      min: { x: core.position.x - core.radius, y: 0, z: core.position.z - core.radius },
      max: { x: core.position.x + core.radius, y: core.height, z: core.position.z + core.radius },
      kind: 'core',
      team: core.team,
      blocksMovement: true,
      blocksCamera: true,
    });
  }

  const fountains: FountainSpec[] = [
    { team: 'blue', position: { x: -95, y: 0, z: 95 }, radius: 7.2 },
    { team: 'red', position: { x: 95, y: 0, z: -95 }, radius: 7.2 },
  ];

  // 5. 三路流暢巡航路徑（刻意略微側偏防禦塔中心軸，配合繞塔避障力確保小兵與 AI 絕不卡塔！）
  const laneWaypoints: Record<LaneId, Vec3[]> = {
    top: [
      { x: -93, y: 0, z: 74 },
      { x: -93, y: 0, z: 0 },
      { x: -92, y: 0, z: -92 },
      { x: 0, y: 0, z: -93 },
      { x: 74, y: 0, z: -93 },
    ],
    mid: [
      { x: -72, y: 0, z: 64 },
      { x: -34, y: 0, z: 26 },
      { x: 0, y: 0, z: 0 },
      { x: 26, y: 0, z: -34 },
      { x: 64, y: 0, z: -72 },
    ],
    bot: [
      { x: -74, y: 0, z: 93 },
      { x: 0, y: 0, z: 93 },
      { x: 92, y: 0, z: 92 },
      { x: 93, y: 0, z: 0 },
      { x: 93, y: 0, z: -74 },
    ],
  };

  return {
    mode: 'push_3lane',
    length: size,
    width: size,
    highGroundY,
    boxes,
    ramps,
    jumpPads,
    healthPacks: [],
    fountains,
    towers,
    cores,
    spawnPoints: {
      // 開局與復活皆在己方基地溫泉內（略偏溫泉前緣避免直撞主堡）
      blue: { x: -93, y: 0, z: 93 },
      red: { x: 93, y: 0, z: -93 },
    },
    laneWaypoints,
  };
}

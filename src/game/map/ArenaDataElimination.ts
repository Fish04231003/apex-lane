import {
  ArenaDefinition,
  BoxCollider,
  FountainSpec,
  HealthPackSpec,
  LaneId,
  RampCollider,
} from './ArenaData';
import { Vec3 } from '../types/Team';

/**
 * 136 × 104 大型立體戰術「殲滅模式 (Elimination)」競技場
 * - 面積近「團隊戰鬥 (96×76)」的 1.9 倍，專為「每回合單命不復活」的戰術包夾與殘局拉扯打造！
 * - 南側 (+Z)：藍隊出生廣場；北側 (-Z)：紅隊出生廣場（南北對稱公平）
 * - 西區（狙擊高台走廊）：真實 3.2m 立體二樓平台＋雙向斜坡，視野開闊
 * - 中區（中央廢墟廣場＋左右連接道）：多角高牆掩體＋中央方尖碑
 * - 東區（大型貨櫃倉庫群）：近戰轉角密布、雙層通道繞後切入
 * - 全圖配置 6 處定時醫療包（18s 重生），殘局控圖關鍵！
 */
export function createEliminationArenaDefinition(): ArenaDefinition {
  const width = 136;  // x: -68 .. +68
  const length = 104; // z: -52 .. +52
  const halfW = width / 2;
  const halfL = length / 2;
  const highGroundY = 3.2;

  const boxes: BoxCollider[] = [];
  const ramps: RampCollider[] = [];
  const wallT = 2.0;
  const wallH = 15.0;

  // 1. 四週競技場外牆
  boxes.push(
    {
      id: 'elim-wall-north',
      min: { x: -halfW - wallT, y: 0, z: -halfL - wallT },
      max: { x: halfW + wallT, y: wallH, z: -halfL },
      kind: 'boundary',
      team: 'red',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'elim-wall-south',
      min: { x: -halfW - wallT, y: 0, z: halfL },
      max: { x: halfW + wallT, y: wallH, z: halfL + wallT },
      kind: 'boundary',
      team: 'blue',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'elim-wall-west',
      min: { x: -halfW - wallT, y: 0, z: -halfL },
      max: { x: -halfW, y: wallH, z: halfL },
      kind: 'boundary',
      team: 'blue',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'elim-wall-east',
      min: { x: halfW, y: 0, z: -halfL },
      max: { x: halfW + wallT, y: wallH, z: halfL },
      kind: 'boundary',
      team: 'red',
      blocksMovement: true,
      blocksCamera: true,
    }
  );

  // 南北對稱新增結構（確保藍紅雙方點位完全對稱公平）
  const addSymZ = (
    idBase: string,
    cx: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    kind: BoxCollider['kind'],
    baseY = 0
  ) => {
    boxes.push({
      id: `${idBase}-s`,
      min: { x: cx - sx / 2, y: baseY, z: cz - sz / 2 },
      max: { x: cx + sx / 2, y: baseY + sy, z: cz + sz / 2 },
      kind,
      blocksMovement: true,
      blocksCamera: true,
    });
    if (Math.abs(cz) > 0.1 || Math.abs(cx) > 0.1) {
      boxes.push({
        id: `${idBase}-n`,
        min: { x: -cx - sx / 2, y: baseY, z: -cz - sz / 2 },
        max: { x: -cx + sx / 2, y: baseY + sy, z: -cz + sz / 2 },
        kind,
        blocksMovement: true,
        blocksCamera: true,
      });
    }
  };

  // 2. 雙方出生廣場防偷襲牆（三條寬闊出擊動線：西高台 / 中路廣場 / 東倉庫）
  addSymZ('elim-spawn-wall-w', -34, 34, 22, 7.8, 2.5, 'jungle_wall');
  addSymZ('elim-spawn-wall-e', 34, 34, 22, 7.8, 2.5, 'jungle_wall');
  addSymZ('elim-spawn-mid-baffle', 0, 32, 11, 5.8, 2.4, 'jungle_wall');

  // 3. 隔開「西區 / 中區 / 東區」的兩條大型戰術主牆（中段與前後皆留寬大連接走廊！）
  addSymZ('elim-div-w-outer', -28, 17, 2.8, 8.2, 14, 'jungle_wall');
  addSymZ('elim-div-e-outer', 28, 17, 2.8, 8.2, 14, 'jungle_wall');

  // 4. 西區（x = -62 .. -36）：立體 3.2m 狙擊高台＋南北對稱雙向斜坡！
  boxes.push({
    id: 'elim-west-highground',
    min: { x: -58, y: 0, z: -12 },
    max: { x: -42, y: highGroundY, z: 12 },
    kind: 'high_ground',
    blocksMovement: true,
    blocksCamera: true,
  });
  // 高台兩側低矮胸牆掩體（可蹲點探頭對槍）
  boxes.push(
    {
      id: 'elim-west-parapet-1',
      min: { x: -44, y: highGroundY, z: -9 },
      max: { x: -42.4, y: highGroundY + 1.45, z: -2.5 },
      kind: 'cover',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'elim-west-parapet-2',
      min: { x: -44, y: highGroundY, z: 2.5 },
      max: { x: -42.4, y: highGroundY + 1.45, z: 9 },
      kind: 'cover',
      blocksMovement: true,
      blocksCamera: true,
    }
  );
  // 南北兩條寬敞斜坡直通西區高台！
  ramps.push(
    {
      id: 'elim-west-ramp-s',
      minX: -56,
      maxX: -44,
      minZ: 12,
      maxZ: 24,
      lowY: 0,
      highY: highGroundY,
      highEnd: 'minZ',
    },
    {
      id: 'elim-west-ramp-n',
      minX: -56,
      maxX: -44,
      minZ: -24,
      maxZ: -12,
      lowY: 0,
      highY: highGroundY,
      highEnd: 'maxZ',
    }
  );

  // 5. 中區（x = -24 .. +24）：中央大型廢墟方尖碑＋四角掩體貨櫃
  boxes.push({
    id: 'elim-mid-monument',
    min: { x: -4.2, y: 0, z: -4.2 },
    max: { x: 4.2, y: 6.4, z: 4.2 },
    kind: 'cover',
    blocksMovement: true,
    blocksCamera: true,
  });
  addSymZ('elim-mid-crate-a', -14, 10, 5.2, 2.7, 3.2, 'crate');
  addSymZ('elim-mid-crate-b', 14, 10, 5.2, 2.7, 3.2, 'crate');
  addSymZ('elim-mid-bunker', 0, 19, 8.0, 2.5, 2.4, 'cover');

  // 6. 東區（x = +34 .. +64）：大型貨櫃倉庫迷宮（多轉角近戰繞後天堂）
  boxes.push({
    id: 'elim-east-center-stack',
    min: { x: 44, y: 0, z: -6 },
    max: { x: 54, y: 4.6, z: 6 },
    kind: 'crate',
    blocksMovement: true,
    blocksCamera: true,
  });
  addSymZ('elim-east-wall-a', 42, 20, 12, 5.5, 2.4, 'jungle_wall');
  addSymZ('elim-east-crate-b', 58, 14, 5.5, 3.0, 4.5, 'crate');
  addSymZ('elim-east-crate-c', 36, 7, 3.4, 2.6, 5.5, 'crate');

  const fountains: FountainSpec[] = [
    { team: 'blue', position: { x: 0, y: 0, z: 44 }, radius: 8.5 },
    { team: 'red', position: { x: 0, y: 0, z: -44 }, radius: 8.5 },
  ];

  // 6 處戰略醫療包（西高台頂、中西連道×2、中東連道×2、東倉庫深處）
  const healthPacks: HealthPackSpec[] = [
    { id: 'hp-elim-west-top', position: { x: -50, y: highGroundY, z: 0 }, radius: 1.5 },
    { id: 'hp-elim-east-deep', position: { x: 61, y: 0, z: 0 }, radius: 1.5 },
    { id: 'hp-elim-mid-sw', position: { x: -20, y: 0, z: 16 }, radius: 1.5 },
    { id: 'hp-elim-mid-ne', position: { x: 20, y: 0, z: -16 }, radius: 1.5 },
    { id: 'hp-elim-mid-se', position: { x: 20, y: 0, z: 16 }, radius: 1.5 },
    { id: 'hp-elim-mid-nw', position: { x: -20, y: 0, z: -16 }, radius: 1.5 },
  ];

  // 3 條 AI 戰術巡邏與包抄路線（西高台 / 中路廣場 / 東倉庫）
  const laneWaypoints: Record<LaneId, Vec3[]> = {
    top: [
      { x: -16, y: 0, z: 41 },
      { x: -50, y: 0, z: 30 },
      { x: -50, y: highGroundY, z: 0 },
      { x: -50, y: 0, z: -30 },
      { x: -16, y: 0, z: -41 },
    ],
    mid: [
      { x: 0, y: 0, z: 39 },
      { x: -11, y: 0, z: 24 },
      { x: -11, y: 0, z: 0 },
      { x: 11, y: 0, z: -24 },
      { x: 0, y: 0, z: -39 },
    ],
    bot: [
      { x: 16, y: 0, z: 41 },
      { x: 52, y: 0, z: 28 },
      { x: 60, y: 0, z: 0 },
      { x: 52, y: 0, z: -28 },
      { x: 16, y: 0, z: -41 },
    ],
  };

  return {
    mode: 'elimination',
    width,
    length,
    highGroundY,
    boxes,
    ramps,
    jumpPads: [],
    fountains,
    healthPacks,
    towers: [],
    cores: [],
    laneWaypoints,
    spawnPoints: {
      blue: { x: 0, y: 0, z: 44 },
      red: { x: 0, y: 0, z: -44 },
    },
  };
}

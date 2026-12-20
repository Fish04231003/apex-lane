import {
  ArenaDefinition,
  BoxCollider,
  FountainSpec,
  HealthPackSpec,
  LaneId,
} from './ArenaData';
import { Vec3 } from '../types/Team';

/**
 * 96 × 76 CS:GO／特戰英豪風格「團隊殲滅戰」戰術對槍競技場
 * - 南側 (+Z)：藍方出生安全區（具 A 區入口、中門、B 區入口三條出擊動線）
 * - 北側 (-Z)：紅方出生安全區（南北完全對稱）
 * - A 區（西側）：長程對槍長廊＋雙層貨櫃箱
 * - 中路廣場（Mid）：十字高箱掩體＋左右連接道（Connectors）貫穿 A / Mid / B
 * - B 區（東側）：近戰轉角與戰術箱卡點
 * - 場內配置 4 個定時重生治療包，強化團戰拉扯節奏！
 */
export function createTDMArenaDefinition(): ArenaDefinition {
  const width = 96;   // x: -48 .. +48
  const length = 76;  // z: -38 .. +38
  const halfW = width / 2;
  const halfL = length / 2;

  const boxes: BoxCollider[] = [];
  const wallT = 2.0;
  const wallH = 14.0;

  // 1. 四週競技場外牆
  boxes.push(
    {
      id: 'tdm-wall-north',
      min: { x: -halfW - wallT, y: 0, z: -halfL - wallT },
      max: { x: halfW + wallT, y: wallH, z: -halfL },
      kind: 'boundary',
      team: 'red',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'tdm-wall-south',
      min: { x: -halfW - wallT, y: 0, z: halfL },
      max: { x: halfW + wallT, y: wallH, z: halfL + wallT },
      kind: 'boundary',
      team: 'blue',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'tdm-wall-west',
      min: { x: -halfW - wallT, y: 0, z: -halfL },
      max: { x: -halfW, y: wallH, z: halfL },
      kind: 'boundary',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'tdm-wall-east',
      min: { x: halfW, y: 0, z: -halfL },
      max: { x: halfW + wallT, y: wallH, z: halfL },
      kind: 'boundary',
      blocksMovement: true,
      blocksCamera: true,
    }
  );

  // 南北對稱新增建築牆與戰術箱（確保藍紅雙方點位絕對公平）
  const addSymmetricZ = (
    idBase: string,
    cx: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    kind: BoxCollider['kind']
  ) => {
    boxes.push({
      id: `${idBase}-s`,
      min: { x: cx - sx / 2, y: 0, z: cz - sz / 2 },
      max: { x: cx + sx / 2, y: sy, z: cz + sz / 2 },
      kind,
      blocksMovement: true,
      blocksCamera: true,
    });
    if (Math.abs(cz) > 0.1) {
      boxes.push({
        id: `${idBase}-n`,
        min: { x: -cx - sx / 2, y: 0, z: -cz - sz / 2 },
        max: { x: -cx + sx / 2, y: sy, z: -cz + sz / 2 },
        kind,
        blocksMovement: true,
        blocksCamera: true,
      });
    }
  };

  // 2. 出生防堵門高牆（形成經典 CS/Valorant 三口出門：左 A 門、中門、右 B 門）
  addSymmetricZ('tdm-spawn-wall-l', -24, 24, 16, 7.5, 2.4, 'jungle_wall');
  addSymmetricZ('tdm-spawn-wall-r', 24, 24, 16, 7.5, 2.4, 'jungle_wall');
  addSymmetricZ('tdm-spawn-mid-baffle', 0, 22, 8, 5.5, 2.2, 'jungle_wall');

  // 3. 分隔 A 區 / 中路 / B 區的主體高牆（中段 z ∈ [-6, +6] 留出寬敞「左右連接道 Connectors」）
  addSymmetricZ('tdm-divider-west', -19, 13, 3.0, 8.5, 13.5, 'jungle_wall');
  addSymmetricZ('tdm-divider-east', 19, 13, 3.0, 8.5, 13.5, 'jungle_wall');

  // 4. CS:GO / Valorant 經典戰術箱掩體（Crate：高箱 3.0m 斷視野、半身箱 1.35m 探頭對槍）
  // 中央廣場十字戰術雙層箱（z = 0）
  boxes.push(
    {
      id: 'tdm-mid-center-crate',
      min: { x: -3.2, y: 0, z: -3.2 },
      max: { x: 3.2, y: 3.1, z: 3.2 },
      kind: 'crate',
      blocksMovement: true,
      blocksCamera: true,
    },
    // 中央兩側半身探頭箱
    {
      id: 'tdm-mid-half-w',
      min: { x: -11.5, y: 0, z: -1.6 },
      max: { x: -7.5, y: 1.4, z: 1.6 },
      kind: 'crate',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'tdm-mid-half-e',
      min: { x: 7.5, y: 0, z: -1.6 },
      max: { x: 11.5, y: 1.4, z: 1.6 },
      kind: 'crate',
      blocksMovement: true,
      blocksCamera: true,
    }
  );

  // A 區長廊戰術貨櫃箱（西側 x ≈ -33）
  addSymmetricZ('tdm-a-crate-tall', -34, 9, 4.5, 3.2, 4.5, 'crate');
  addSymmetricZ('tdm-a-crate-low', -29, 0, 3.2, 1.4, 3.2, 'crate');

  // B 區近戰轉角高箱與掩體牆（東側 x ≈ +33）
  addSymmetricZ('tdm-b-wall-corner', 35, 10, 7.0, 6.2, 2.4, 'jungle_wall');
  addSymmetricZ('tdm-b-crate-mid', 32, 0, 4.2, 2.9, 4.2, 'crate');

  // 連接道旁小掩體箱
  addSymmetricZ('tdm-conn-crate', -10, 12, 3.0, 2.4, 3.0, 'crate');
  addSymmetricZ('tdm-conn-crate-e', 10, 12, 3.0, 2.4, 3.0, 'crate');

  // 5. 雙方基地補血安全區
  const fountains: FountainSpec[] = [
    { team: 'blue', position: { x: 0, y: 0, z: 32 }, radius: 6.2 },
    { team: 'red', position: { x: 0, y: 0, z: -32 }, radius: 6.2 },
  ];

  // 6. 4 座定時重生戰術治療包（A 區、B 區、中路兩翼）
  const healthPacks: HealthPackSpec[] = [
    { id: 'hp-pack-a', position: { x: -41, y: 0, z: 0 }, radius: 1.6 },
    { id: 'hp-pack-b', position: { x: 41, y: 0, z: 0 }, radius: 1.6 },
    { id: 'hp-pack-mid-s', position: { x: 0, y: 0, z: 11.5 }, radius: 1.5 },
    { id: 'hp-pack-mid-n', position: { x: 0, y: 0, z: -11.5 }, radius: 1.5 },
  ];

  // 7. A / Mid / B 三線戰術巡航路徑（供 5v5 AI 英雄在殲滅戰中多線包抄、繞後與搶點！）
  const laneWaypoints: Record<LaneId, Vec3[]> = {
    top: [
      // A 區長廊路線
      { x: -34, y: 0, z: 26 },
      { x: -38, y: 0, z: 10 },
      { x: -38, y: 0, z: 0 },
      { x: -38, y: 0, z: -10 },
      { x: -34, y: 0, z: -26 },
    ],
    mid: [
      // 中路廣場路線
      { x: -8, y: 0, z: 24 },
      { x: -9, y: 0, z: 7 },
      { x: 0, y: 0, z: 0 },
      { x: 9, y: 0, z: -7 },
      { x: 8, y: 0, z: -24 },
    ],
    bot: [
      // B 區近戰路線
      { x: 34, y: 0, z: 26 },
      { x: 26, y: 0, z: 10 },
      { x: 38, y: 0, z: 0 },
      { x: 26, y: 0, z: -10 },
      { x: 34, y: 0, z: -26 },
    ],
  };

  return {
    mode: 'team_deathmatch',
    length,
    width,
    highGroundY: 4.0,
    boxes,
    ramps: [],
    jumpPads: [],
    healthPacks,
    fountains,
    towers: [],
    cores: [],
    spawnPoints: {
      blue: { x: 0, y: 0, z: 32 },
      red: { x: 0, y: 0, z: -32 },
    },
    laneWaypoints,
  };
}

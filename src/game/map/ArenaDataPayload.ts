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
 * 144 × 120 多拐多繞＋立體上下坡「護送推進模式 (Payload Escort)」工業峽谷地圖
 * - 攻方出生區（西南低地）：x=-56, z=+46, y=0
 * - 守方終點要塞（東北高台）：x=+32, z=-48, y=1.8
 * - 蜿蜒軌道全長約 224 公尺，涵蓋：
 *   1) 第一街區急彎（側翼繞後巷道）
 *   2) 22m 長上坡斜坡（Y: 0 → 3.6m）直登高架檢查點橋面（50% 檢查點！）
 *   3) 22m 長下坡斜坡俯衝回低地峽谷（Y: 3.6m → 0）
 *   4) 下沉工業長廊 U 型急彎（多掩體箱＋中央連接捷徑）
 *   5) 終點要塞微上坡斜坡（Y: 0 → 1.8m）衝刺抵達核心艙（100%）！
 * - 第 2 回合中場自動互換攻守：雙方互換出發基地，比推進距離或完成時間！
 */
export function createPayloadArenaDefinition(): ArenaDefinition {
  const width = 144;  // x: -72 .. +72
  const length = 120; // z: -60 .. +60
  const halfW = width / 2;
  const halfL = length / 2;
  const overpassY = 3.6;
  const fortressY = 1.8;

  const boxes: BoxCollider[] = [];
  const ramps: RampCollider[] = [];
  const wallT = 2.0;
  const wallH = 15.0;

  // 1. 四週外牆
  boxes.push(
    {
      id: 'pl-wall-north',
      min: { x: -halfW - wallT, y: 0, z: -halfL - wallT },
      max: { x: halfW + wallT, y: wallH, z: -halfL },
      kind: 'boundary',
      team: 'red',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'pl-wall-south',
      min: { x: -halfW - wallT, y: 0, z: halfL },
      max: { x: halfW + wallT, y: wallH, z: halfL + wallT },
      kind: 'boundary',
      team: 'blue',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'pl-wall-west',
      min: { x: -halfW - wallT, y: 0, z: -halfL },
      max: { x: -halfW, y: wallH, z: halfL },
      kind: 'boundary',
      team: 'blue',
      blocksMovement: true,
      blocksCamera: true,
    },
    {
      id: 'pl-wall-east',
      min: { x: halfW, y: 0, z: -halfL },
      max: { x: halfW + wallT, y: wallH, z: halfL },
      kind: 'boundary',
      team: 'red',
      blocksMovement: true,
      blocksCamera: true,
    }
  );

  const addBox = (
    id: string,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    kind: BoxCollider['kind']
  ) => {
    boxes.push({
      id,
      min: { x: minX, y: minY, z: minZ },
      max: { x: maxX, y: maxY, z: maxZ },
      kind,
      blocksMovement: true,
      blocksCamera: true,
    });
  };

  // 2. 中央高架橋平台（Y = 3.6m，涵蓋上坡頂端、50% 檢查點與下坡起點！）
  addBox('pl-overpass-deck', -22, 0, -12, 34, overpassY, 4, 'high_ground');

  // 2a. 上坡主斜坡 #1（南 -> 北，從 z=26 爬升至 z=4，Y: 0 -> 3.6m）
  ramps.push({
    id: 'pl-ramp-up-main',
    minX: -20,
    maxX: -4,
    minZ: 4,
    maxZ: 26,
    lowY: 0,
    highY: overpassY,
    highEnd: 'minZ',
  });

  // 2b. 下坡主斜坡 #2（北 -> 南，從 z=4 俯衝至 z=26，Y: 3.6m -> 0）
  ramps.push({
    id: 'pl-ramp-down-main',
    minX: 16,
    maxX: 32,
    minZ: 4,
    maxZ: 26,
    lowY: 0,
    highY: overpassY,
    highEnd: 'minZ',
  });

  // 2c. 北側高架側翼小斜坡（方便守方與刺客從北側繞上高架橋突襲！）
  ramps.push({
    id: 'pl-ramp-flank-north',
    minX: -6,
    maxX: 8,
    minZ: -28,
    maxZ: -12,
    lowY: 0,
    highY: overpassY,
    highEnd: 'maxZ',
  });

  // 3. 東北終點要塞平台（Y = 1.8m）＋ 終點微上坡斜坡 #3
  addBox('pl-fortress-deck', 20, 0, -58, 68, fortressY, -32, 'high_ground');
  ramps.push({
    id: 'pl-ramp-fortress-main',
    minX: 40,
    maxX: 60,
    minZ: -32,
    maxZ: -18,
    lowY: 0,
    highY: fortressY,
    highEnd: 'minZ',
  });
  // 西側進要塞側翼小斜坡（攻方刺客／法師繞後專用！）
  ramps.push({
    id: 'pl-ramp-fortress-flank',
    minX: 22,
    maxX: 32,
    minZ: -32,
    maxZ: -20,
    lowY: 0,
    highY: fortressY,
    highEnd: 'minZ',
  });

  // 4. 塑造「多拐多繞」立體街道的高牆隔間與掩體箱（處處留繞後側道！）
  // 攻方出發廣場防堵牆（留東出口與北側翼繞道）
  addBox('pl-spawn-baffle-a', -46, 0, 22, -32, 7.2, 25, 'jungle_wall');
  addBox('pl-spawn-crate-1', -32, 0, 47, -26, 2.8, 52, 'crate');
  addBox('pl-corner1-pillar', -26, 0, 30, -21, 5.2, 35, 'cover');

  // 上坡與下坡之間的中央峽谷隔牆（逼出明確的 U 型轉折，中段留一條橫向穿行門洞！）
  addBox('pl-canyon-divider-a', 2, 0, 10, 8, 6.8, 22, 'jungle_wall');
  addBox('pl-canyon-divider-b', 2, 0, 32, 8, 6.8, 48, 'jungle_wall');

  // 高架橋上的掩體胸牆（橋面 Y=3.6 之上，提供中程卡點對槍！）
  addBox('pl-bridge-cover-1', -4, overpassY, -9, 2, overpassY + 1.8, -6, 'crate');
  addBox('pl-bridge-cover-2', 12, overpassY, -10, 18, overpassY + 2.2, -7.5, 'cover');
  addBox('pl-bridge-cover-3', -18, overpassY, -10, -14, overpassY + 2.0, -4, 'crate');

  // 西北繞後大道掩體（連接攻方側翼與高架北坡）
  addBox('pl-nw-wall', -52, 0, -18, -36, 7.2, -15, 'jungle_wall');
  addBox('pl-nw-crate', -40, 0, -34, -34, 3.0, -28, 'crate');
  addBox('pl-nw-cover', -20, 0, -38, -12, 4.2, -34, 'cover');

  // 東側下沉工業長廊隔牆與貨櫃掩體（多轉角近戰熱區！）
  addBox('pl-east-baffle-1', 35, 0, -14, 38, 7.5, 4, 'jungle_wall');
  addBox('pl-east-baffle-2', 35, 0, 34, 58, 7.0, 37, 'jungle_wall');
  addBox('pl-east-crate-1', 56, 0, 8, 62, 3.2, 14, 'crate');
  addBox('pl-east-crate-2', 42, 0, -10, 47, 2.8, -5, 'crate');
  addBox('pl-east-crate-3', 59, 0, -16, 65, 3.4, -10, 'crate');

  // 終點要塞平台上的守方掩體與出生點護牆
  addBox('pl-fort-cover-1', 42, fortressY, -44, 46, fortressY + 2.0, -41, 'cover');
  addBox('pl-fort-cover-2', 56, fortressY, -42, 62, fortressY + 2.4, -38, 'crate');
  addBox('pl-fort-spawn-wall', 24, fortressY, -42, 36, fortressY + 4.8, -39.5, 'jungle_wall');

  // 5. 運載車完整蜿蜒軌道（起點 0% -> 多處急彎 -> 上坡 -> 50% 高架檢查點 -> 下坡 -> 工業長廊 -> 微上坡終點 100%）
  const payloadTrack: Vec3[] = [
    { x: -46, y: 0, z: 42 },          // P0: 0% 攻方出發廣場
    { x: -12, y: 0, z: 42 },          // P1: 第 1 處 90° 急彎
    { x: -12, y: 0, z: 26 },          // P2: 上坡起點
    { x: -12, y: overpassY, z: 4 },   // P3: 爬完 22m 上坡抵達高架橋角（第 2 處急彎）
    { x: -12, y: overpassY, z: -2 },  // P4: 高架橋西側
    { x: 24, y: overpassY, z: -2 },   // P5: 高架橋東側（約 50% 中繼檢查點！）
    { x: 24, y: overpassY, z: 4 },    // P6: 下坡起點（第 3 處急彎）
    { x: 24, y: 0, z: 26 },           // P7: 俯衝完 22m 下坡回低地峽谷（第 4 處急彎）
    { x: 50, y: 0, z: 26 },           // P8: 工業長廊南角（第 5 處急彎）
    { x: 50, y: 0, z: -18 },          // P9: 終點上坡起點
    { x: 50, y: fortressY, z: -32 },  // P10: 爬上終點要塞平台
    { x: 50, y: fortressY, z: -38 },  // P11: 100% 終點核心艙！
  ];

  // 預設藍隊為第 1 回合攻方（西南）、紅隊為第 1 回合守方（東北）；第 2 回合互換！
  const fountains: FountainSpec[] = [
    { team: 'blue', position: { x: -58, y: 0, z: 46 }, radius: 8.5 },
    { team: 'red', position: { x: 30, y: fortressY, z: -50 }, radius: 8.5 },
  ];

  // 6 處戰略定時醫療包（起點側巷、中央高架橋頂、下沉峽谷底、西北繞道、東側長廊、終點要塞旁）
  const healthPacks: HealthPackSpec[] = [
    { id: 'hp-pl-start-flank', position: { x: -38, y: 0, z: 14 }, radius: 1.5 },
    { id: 'hp-pl-bridge-top', position: { x: 6, y: overpassY, z: -8 }, radius: 1.5 },
    { id: 'hp-pl-canyon-low', position: { x: 6, y: 0, z: 27 }, radius: 1.5 },
    { id: 'hp-pl-nw-alley', position: { x: -24, y: 0, z: -26 }, radius: 1.5 },
    { id: 'hp-pl-east-hall', position: { x: 62, y: 0, z: 2 }, radius: 1.5 },
    { id: 'hp-pl-fort-side', position: { x: 27, y: fortressY, z: -36 }, radius: 1.5 },
  ];

  // 3 條巡邏／側翼路線（AI 主要會圍繞運載車推車與攔截，路點作為備用繞路網）
  const laneWaypoints: Record<LaneId, Vec3[]> = {
    top: [
      { x: -54, y: 0, z: 36 },
      { x: -54, y: 0, z: 0 },
      { x: -24, y: 0, z: -28 },
      { x: 26, y: 0, z: -24 },
      { x: 28, y: fortressY, z: -36 },
    ],
    mid: payloadTrack,
    bot: [
      { x: -42, y: 0, z: 48 },
      { x: 0, y: 0, z: 48 },
      { x: 48, y: 0, z: 46 },
      { x: 60, y: 0, z: 10 },
      { x: 50, y: fortressY, z: -36 },
    ],
  };

  return {
    mode: 'payload_escort',
    width,
    length,
    highGroundY: overpassY,
    boxes,
    ramps,
    jumpPads: [],
    fountains,
    healthPacks,
    towers: [],
    cores: [],
    laneWaypoints,
    payloadTrack,
    payloadCheckpointRatio: 0.48,
    spawnPoints: {
      blue: { x: -58, y: 0, z: 46 },
      red: { x: 30, y: fortressY, z: -50 },
    },
  };
}
